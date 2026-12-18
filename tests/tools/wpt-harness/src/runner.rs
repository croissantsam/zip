//! Suite runner over the WPT document test files.
//!
//! One record is written per test file, as `zip-conformance` expects. A file
//! passes when every test it declares passes and no script threw. A file that
//! the harness cannot run yet is recorded as a skip with a reason.

use crate::discover::Candidate;
use crate::discover::{Kind, discover};
use crate::http::Server;
use crate::scripts::{Extraction, PageScript, extract, extract_xml, wrap_script_test};
use std::error::Error;
use std::fmt;
use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};
use zip_conformance::ObservedStatus;
use zip_engine::{
    FrameRequest, FrameSource, HttpNetwork, Page, ScriptRealm, ScriptRequest, ScriptSource,
    SharedNetwork, ViewportSize,
};
use zip_net::Client;

/// The outcome of one test file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path of the test file.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of tests the file declared.
    pub tests: usize,
    /// Number of tests that passed.
    pub passed: usize,
    /// Number of tests that failed.
    pub failed: usize,
    /// Number of tests that timed out.
    pub timeouts: usize,
    /// Why the file was skipped or how it failed.
    pub detail: Option<String>,
    /// Name and message of the first test, script or timer that failed.
    pub first_failure: Option<String>,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per test file, in path order.
    pub outcomes: Vec<FileOutcome>,
}

impl RunSummary {
    /// Returns the number of files that passed.
    #[must_use]
    pub fn passed_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Pass)
            .count()
    }

    /// Returns the number of files that failed.
    #[must_use]
    pub fn failed_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Fail)
            .count()
    }

    /// Returns the number of files that were skipped.
    #[must_use]
    pub fn skipped_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Skip)
            .count()
    }

    /// Returns the number of tests that ran and passed.
    #[must_use]
    pub fn passed_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.passed).sum()
    }

    /// Returns the number of tests that ran and failed.
    #[must_use]
    pub fn failed_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.failed).sum()
    }

    /// Returns the number of tests that timed out.
    #[must_use]
    pub fn timed_out_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.timeouts).sum()
    }

    /// Builds one line per file with its test counts.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            text.push_str(&format!(
                "{status} {}: {} tests, {} passed, {} failed, {} timed out",
                outcome.path, outcome.tests, outcome.passed, outcome.failed, outcome.timeouts
            ));
            if let Some(detail) = &outcome.detail {
                text.push_str(&format!(" ({detail})"));
            }
            if let Some(failure) = &outcome.first_failure {
                text.push_str(&format!("; first failure: {failure}"));
            }
            text.push('\n');
        }
        text
    }

    /// Builds one line per failed file with its first failure message.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            if outcome.status != ObservedStatus::Fail {
                continue;
            }
            let reason = outcome
                .first_failure
                .as_deref()
                .or(outcome.detail.as_deref())
                .unwrap_or("no detail");
            text.push_str(&format!("fail {}: {reason}\n", outcome.path));
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        text.push_str("suite wpt\n");
        text.push_str(&format!("revision {}\n", self.revision));
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            match (outcome.status, &outcome.detail) {
                (ObservedStatus::Skip, Some(reason)) => {
                    text.push_str(&format!("skip {} {reason}\n", outcome.path));
                }
                _ => text.push_str(&format!("{status} {}\n", outcome.path)),
            }
        }
        text
    }
}

/// A run that could not start or finish.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// The directory has no test file.
    NoTests {
        /// Directory that was searched.
        directory: PathBuf,
    },
    /// A directory could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// The loopback server could not start.
    Server(String),
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoTests { directory } => {
                write!(formatter, "no test files in {}", directory.display())
            }
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Server(message) => formatter.write_str(message),
        }
    }
}

impl Error for RunError {}

/// Options for one suite run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunOptions {
    /// Run only files whose path contains one of these parts.
    ///
    /// An empty list runs every file.
    pub filters: Vec<String>,
    /// Number of files to run at the same time.
    ///
    /// One runs the files in path order. More uses one worker thread per
    /// slot, each with its own page, while they share the loopback server.
    pub jobs: usize,
    /// Wall-clock limit for one file, in seconds.
    pub file_time_limit: u64,
}

impl Default for RunOptions {
    fn default() -> Self {
        Self {
            filters: Vec::new(),
            jobs: 1,
            file_time_limit: DEFAULT_FILE_TIME_LIMIT,
        }
    }
}

/// Runs every document test of one WPT directory.
///
/// `directory` is relative to `suite`, such as `dom`. `revision` is written to
/// the results file.
pub fn run_suite(suite: &Path, directory: &str, revision: &str) -> Result<RunSummary, RunError> {
    run_suite_with(suite, directory, revision, &RunOptions::default())
}

/// Runs the document tests of one WPT directory whose path contains `filter`.
///
/// `None` runs every file, as [`run_suite`] does. A filter such as
/// `xhr/event-progress` runs one file or one group of files while iterating.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the directory cannot be read, [`RunError::NoTests`]
/// when no file matches, and [`RunError::Server`] when the loopback server fails.
pub fn run_suite_matching(
    suite: &Path,
    directory: &str,
    revision: &str,
    filter: Option<&str>,
) -> Result<RunSummary, RunError> {
    let options = RunOptions {
        filters: filter.map(str::to_owned).into_iter().collect(),
        ..RunOptions::default()
    };
    run_suite_with(suite, directory, revision, &options)
}

/// Runs the document tests of one WPT directory with the given options.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the directory cannot be read, [`RunError::NoTests`]
/// when no file matches, and [`RunError::Server`] when the loopback server fails.
pub fn run_suite_with(
    suite: &Path,
    directory: &str,
    revision: &str,
    options: &RunOptions,
) -> Result<RunSummary, RunError> {
    let mut candidates = discover(suite, directory).map_err(|message| RunError::Io {
        path: suite.join(directory),
        message,
    })?;
    if !options.filters.is_empty() {
        candidates.retain(|candidate| {
            options
                .filters
                .iter()
                .any(|filter| candidate.path.contains(filter))
        });
    }
    if candidates.is_empty() {
        return Err(RunError::NoTests {
            directory: suite.join(directory),
        });
    }
    FILE_TIME_LIMIT_SECS.store(options.file_time_limit.max(1), Ordering::Relaxed);
    let server = Server::start(suite.to_path_buf()).map_err(RunError::Server)?;
    let mut outcomes = Vec::with_capacity(candidates.len());
    let jobs = options.jobs.clamp(1, candidates.len());
    if jobs == 1 {
        for candidate in &candidates {
            let started = Instant::now();
            let outcome = run_candidate(&server, candidate);
            report_progress(&outcome, started);
            outcomes.push(outcome);
        }
    } else {
        let next = AtomicUsize::new(0);
        let (sender, receiver) = channel();
        thread::scope(|scope| {
            for _ in 0..jobs {
                let sender = sender.clone();
                let next = &next;
                let candidates = &candidates;
                let server = &server;
                scope.spawn(move || {
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(candidate) = candidates.get(index) else {
                            break;
                        };
                        let started = Instant::now();
                        let outcome = run_candidate(server, candidate);
                        report_progress(&outcome, started);
                        if sender.send((index, outcome)).is_err() {
                            break;
                        }
                    }
                });
            }
            drop(sender);
        });
        let mut slots: Vec<Option<FileOutcome>> = candidates.iter().map(|_| None).collect();
        for (index, outcome) in receiver {
            if let Some(slot) = slots.get_mut(index) {
                *slot = Some(outcome);
            }
        }
        outcomes.extend(slots.into_iter().flatten());
    }
    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
    })
}

/// Runs one discovered file.
fn run_candidate(server: &Server, candidate: &Candidate) -> FileOutcome {
    match &candidate.kind {
        Kind::Skip(reason) => skipped(&candidate.path, reason),
        Kind::Document => run_document(server, &candidate.path),
        Kind::XmlDocument => run_xml_document(server, &candidate.path),
        Kind::ScriptTest => run_script_test(server, &candidate.path),
    }
}

/// Prints one progress line for a finished file.
fn report_progress(outcome: &FileOutcome, started: Instant) {
    // One line per file as it finishes, so a long run shows its progress
    // instead of staying silent until the summary.
    let status = match outcome.status {
        ObservedStatus::Pass => "pass",
        ObservedStatus::Fail => "fail",
        ObservedStatus::Skip => "skip",
    };
    eprintln!(
        "runner: {status} {}: {} tests, {} passed, {} failed, {} timed out, {:.1}s",
        outcome.path,
        outcome.tests,
        outcome.passed,
        outcome.failed,
        outcome.timeouts,
        started.elapsed().as_secs_f64()
    );
}

/// Builds a skip record.
fn skipped(path: &str, reason: &str) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Skip,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: Some(reason.to_owned()),
        first_failure: None,
    }
}

/// Builds a failure record.
fn failure(path: &str, detail: String) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Fail,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: Some(detail),
        first_failure: None,
    }
}

/// The counts of the report that the prelude returns.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Report {
    harness: bool,
    total: usize,
    passed: usize,
    failed: usize,
    timeouts: usize,
    notrun: usize,
    script_errors: usize,
    harness_status: isize,
}

/// Parses the prelude report.
fn parse_report(text: &str) -> Option<Report> {
    let fields: Vec<&str> = text.trim().split(',').collect();
    if fields.len() != 8 {
        return None;
    }
    let mut numbers = [0usize; 7];
    for (index, field) in fields[..7].iter().enumerate() {
        numbers[index] = field.parse().ok()?;
    }
    let harness_status: isize = fields[7].parse().ok()?;
    Some(Report {
        harness: numbers[0] == 1,
        total: numbers[1],
        passed: numbers[2],
        failed: numbers[3],
        timeouts: numbers[4],
        notrun: numbers[5],
        script_errors: numbers[6],
        harness_status,
    })
}

/// Returns the charset label of a document response, if it has one.
fn response_charset(headers: &[(String, String)]) -> Option<String> {
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-type") {
            continue;
        }
        let lower = value.to_ascii_lowercase();
        let Some(at) = lower.find("charset=") else {
            continue;
        };
        let mut label = lower[at + "charset=".len()..].trim();
        if let Some(end) = label.find(';') {
            label = label[..end].trim();
        }
        let label = label.trim_matches(|ch| ch == '"' || ch == '\'');
        if !label.is_empty() {
            return Some(label.to_owned());
        }
    }
    None
}

fn decode_single_byte_table(bytes: &[u8], table: &[u32; 256]) -> String {
    bytes
        .iter()
        .map(|byte| char::from_u32(table[*byte as usize]).unwrap_or('\u{FFFD}'))
        .collect()
}

/// Decodes an HTML response body with the charset of its Content-Type field.
fn decode_document(bytes: &[u8], headers: &[(String, String)]) -> String {
    match response_charset(headers).as_deref() {
        Some("iso-8859-3") => decode_single_byte_table(bytes, &ISO_8859_3),
        Some("iso-8859-7") => decode_single_byte_table(bytes, &ISO_8859_7),
        Some("iso-8859-9") => decode_single_byte_table(bytes, &ISO_8859_9),
        Some("iso-8859-1" | "latin1" | "windows-1252" | "cp1252" | "us-ascii" | "ascii") => {
            decode_single_byte_table(bytes, &WINDOWS_1252)
        }
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

/// The response fields of one test file that its page inherits.
#[derive(Clone, Copy)]
struct PageFields<'a> {
    /// The `Referrer-Policy` value of the response.
    referrer_policy: Option<&'a str>,
    /// True when the response asks for insecure requests to be upgraded.
    upgrade_insecure: bool,
    /// The joined `Content-Security-Policy` value.
    csp_header: Option<&'a str>,
    /// The `Set-Cookie` values of the response.
    set_cookies: &'a [String],
    /// The `Content-Language` value of the response.
    content_language: Option<&'a str>,
    /// The `Reporting-Endpoints` value of the response.
    reporting_endpoints: Option<&'a str>,
    /// The `Report-To` value of the response.
    report_to: Option<&'a str>,
}

/// One test file running in a script realm.
struct RealmJob<'a> {
    /// The path of the test file, relative to the suite root.
    path: &'a str,
    /// The origin the harness serves the test file from.
    origin: &'a str,
    /// The source text of `testharness.js`.
    harness: &'a str,
    /// The source text of the driver scripts.
    drivers: &'a [String],
    /// The parsed markup of the test document.
    input: &'a LiveInput,
    /// The network that serves the requests of the page.
    network: &'a SharedNetwork,
    /// The preloaded image resources of the test file.
    images: &'a [(String, Option<Vec<u8>>)],
    /// The time after which the watchdog stops the file.
    deadline: Instant,
}

/// Loads one test file over the server, runs its scripts and records it.
///
/// A frame inside the file asks for its `src` through the host loader, which
/// requests it from the server, as a browser does.
fn run_document(server: &Server, path: &str) -> FileOutcome {
    let (bytes, headers) = match server.get_with_headers(path) {
        Ok(response) => response,
        Err(error) => return failure(path, format!("cannot load the test file: {error}")),
    };
    let html = decode_document(&bytes, &headers);
    // Every `Referrer-Policy` field joins the list, as the WPT server sends
    // each duplicate field line and the standard reads the combined value.
    let policies: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("referrer-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_policy = policies.join(", ");
    let referrer_policy = (!combined_policy.is_empty()).then_some(combined_policy.as_str());
    let csp_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_csp = csp_values.join(", ");
    let report_only_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_report_only = report_only_values.join(", ");
    let upgrade_insecure = combined_csp
        .to_ascii_lowercase()
        .contains("upgrade-insecure-requests");
    let mut csp_joined = combined_csp.clone();
    if !combined_report_only.is_empty() {
        csp_joined.push('\u{1f}');
        csp_joined.push_str(&combined_report_only);
    }
    let csp_header = (!csp_joined.is_empty()).then_some(csp_joined.as_str());
    let set_cookie_values: Vec<String> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_language = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-language"))
        .map(|(_, value)| value.trim())
        .filter(|value| !value.is_empty());
    let reporting_endpoints = combined_header(&headers, "reporting-endpoints");
    let report_to = combined_header(&headers, "report-to");
    let fields = PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies: &set_cookie_values,
        content_language,
        reporting_endpoints: reporting_endpoints.as_deref(),
        report_to: report_to.as_deref(),
    };
    let variants = html_variants(&html);
    if variants.is_empty() {
        return run_html(server, path, &html, &fields);
    }
    let mut combined = FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Pass,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: None,
        first_failure: None,
    };
    let mut all_skipped = true;
    let mut skip_detail = None;
    for variant in variants {
        let variant_path = format!("{path}{variant}");
        let outcome = run_html(server, &variant_path, &html, &fields);
        combined.tests += outcome.tests;
        combined.passed += outcome.passed;
        combined.failed += outcome.failed;
        combined.timeouts += outcome.timeouts;
        if outcome.status != ObservedStatus::Skip {
            all_skipped = false;
        } else if skip_detail.is_none() {
            skip_detail = outcome.detail.clone();
        }
        if outcome.status == ObservedStatus::Fail {
            combined.status = ObservedStatus::Fail;
            if combined.detail.is_none() {
                combined.detail = outcome.detail;
            }
            if combined.first_failure.is_none() {
                combined.first_failure = outcome.first_failure;
            }
        } else if outcome.status == ObservedStatus::Skip && combined.status != ObservedStatus::Fail
        {
            combined.detail = skip_detail.clone();
        }
    }
    if all_skipped {
        combined.status = ObservedStatus::Skip;
        combined.detail = skip_detail;
    }
    combined
}

/// Returns the query variants a document declares with `<meta name="variant">`.
fn html_variants(html: &str) -> Vec<String> {
    let lower = html.to_ascii_lowercase();
    let mut variants = Vec::new();
    let mut at = 0;
    while let Some(found) = lower[at..].find("<meta") {
        let start = at + found;
        let Some(end_offset) = lower[start..].find('>') else {
            break;
        };
        let end = start + end_offset;
        let tag = &html[start..end];
        let lower_tag = &lower[start..end];
        let mut name = None;
        let mut content = None;
        let mut cursor = 0;
        while cursor < lower_tag.len() {
            let Some(eq) = lower_tag[cursor..].find('=') else {
                break;
            };
            let key_end = cursor + eq;
            let key = lower_tag[cursor..key_end]
                .trim()
                .trim_start_matches(|c: char| {
                    c.is_whitespace() || c == '<' || c == 'm' || c == 'e' || c == 't' || c == 'a'
                });
            let mut value_start = key_end + 1;
            while value_start < tag.len() && tag.as_bytes()[value_start].is_ascii_whitespace() {
                value_start += 1;
            }
            if value_start >= tag.len() {
                break;
            }
            let quote = tag.as_bytes()[value_start];
            let (value, next) = if quote == b'"' || quote == b'\'' {
                let rest = &tag[value_start + 1..];
                match rest.find(quote as char) {
                    Some(close) => (&rest[..close], value_start + 1 + close + 1),
                    None => (rest, tag.len()),
                }
            } else {
                let rest = &tag[value_start..];
                let close = rest
                    .find(|c: char| c.is_ascii_whitespace())
                    .unwrap_or(rest.len());
                (&rest[..close], value_start + close)
            };
            if key.eq_ignore_ascii_case("name") {
                name = Some(value);
            } else if key.eq_ignore_ascii_case("content") {
                content = Some(value);
            }
            cursor = next;
        }
        if name.is_some_and(|value| value.eq_ignore_ascii_case("variant"))
            && let Some(content) = content
            && content.starts_with('?')
        {
            variants.push(content.to_owned());
        }
        at = end + 1;
    }
    variants
}

/// Runs one `.any.js` or `.window.js` test as the document the WPT server
/// builds for it.
///
/// The wrapper loads `testharness.js`, the scripts the `META: script=` lines
/// name and then the test itself, so a skipped script-only file becomes a real
/// result with its own test count.
fn run_script_test(server: &Server, path: &str) -> FileOutcome {
    let (bytes, headers) = match server.get_with_headers(path) {
        Ok(response) => response,
        Err(error) => return failure(path, format!("cannot load the test script: {error}")),
    };
    let source = String::from_utf8_lossy(&bytes).into_owned();
    let wrapper = wrap_script_test(path, &source);
    if let Some(reason) = wrapper.skip {
        return skipped(path, reason);
    }
    let policies: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("referrer-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_policy = policies.join(", ");
    let referrer_policy = (!combined_policy.is_empty()).then_some(combined_policy.as_str());
    let csp_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_csp = csp_values.join(", ");
    let report_only_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_report_only = report_only_values.join(", ");
    let upgrade_insecure = combined_csp
        .to_ascii_lowercase()
        .contains("upgrade-insecure-requests");
    let mut csp_joined = combined_csp.clone();
    if !combined_report_only.is_empty() {
        csp_joined.push('\u{1f}');
        csp_joined.push_str(&combined_report_only);
    }
    let csp_header = (!csp_joined.is_empty()).then_some(csp_joined.as_str());
    let set_cookie_values: Vec<String> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_language = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-language"))
        .map(|(_, value)| value.trim())
        .filter(|value| !value.is_empty());
    let reporting_endpoints = combined_header(&headers, "reporting-endpoints");
    let report_to = combined_header(&headers, "report-to");
    let fields = PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies: &set_cookie_values,
        content_language,
        reporting_endpoints: reporting_endpoints.as_deref(),
        report_to: report_to.as_deref(),
    };
    run_html(server, path, &wrapper.html, &fields)
}

/// The markup that a live parse reads into the document of the page.
enum LiveInput {
    /// HTML source.
    Html(String),
    /// XML source of an XHTML, SVG or XML document.
    Xml(String),
}

/// Loads one XML test file, parses it with the XML entry point and records it.
///
/// An `.xhtml`, `.svg` or `.xml` test is a document in its own namespace, so it
/// needs the XML parser and not the HTML one: a prefixed `script` element and a
/// CDATA body only read as the test intends after an XML parse.
fn run_xml_document(server: &Server, path: &str) -> FileOutcome {
    let text = match server.get(path) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) => return failure(path, format!("cannot load the test file: {error}")),
    };
    // A support document of a test has no harness, and it may be intentionally
    // malformed, so the harness asks for the harness before it parses anything.
    if !text.contains("testharness") {
        return skipped(path, "not a testharness test");
    }
    let Some(document) = zip_dom::xml::parse_xml(&text) else {
        return failure(path, "the test document is not well-formed XML".to_owned());
    };
    let extraction = extract_xml(&document, path);
    let page = Page::from_document(zip_dom::Document::new_xml(), ViewportSize::new(1024, 768));
    run_scripts(
        server,
        path,
        page,
        extraction,
        LiveInput::Xml(text),
        &PageFields {
            referrer_policy: None,
            upgrade_insecure: false,
            csp_header: None,
            set_cookies: &[],
            content_language: None,
            reporting_endpoints: None,
            report_to: None,
        },
    )
}

/// Runs the scripts of one HTML test document and records the result.
///
/// The page carries the address of its test file, because a form action, a
/// relative `fetch` and `document.URL` resolve against it, as they do in a
/// browser. A page without that address reads an empty document URL, and a
/// relative action becomes an invalid URL.
fn run_html(server: &Server, path: &str, html: &str, fields: &PageFields<'_>) -> FileOutcome {
    let url = format!("{}/{path}", page_origin(server, path));
    let viewport = ViewportSize::new(1024, 768);
    let page = Page::from_html_at_url("", viewport, &url)
        .unwrap_or_else(|_| Page::from_html("", viewport));
    run_scripts(
        server,
        path,
        page,
        extract(html, path),
        LiveInput::Html(html.to_owned()),
        fields,
    )
}

/// Returns the origin the harness serves one test file from.
///
/// A file whose name carries `.https.` runs from the HTTPS listener, with the
/// secure scheme that its tests read from `self.location.protocol` and from
/// `get_host_info()`.
fn page_origin(server: &Server, path: &str) -> String {
    if path.contains(".https.") {
        server.https_origin()
    } else {
        server.origin()
    }
}

/// Runs the scripts of one parsed test document in a realm over `page`.
fn run_scripts(
    server: &Server,
    path: &str,
    mut page: Page,
    extraction: Extraction,
    input: LiveInput,
    fields: &PageFields<'_>,
) -> FileOutcome {
    let PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies,
        content_language,
        reporting_endpoints,
        report_to,
    } = *fields;
    let mut harness = None;
    // The driver script of the suite must run before `collect()`: the harness
    // fills its commands there, and a test body calls them at once.
    let mut drivers = Vec::new();
    for script in extraction.scripts {
        match script {
            PageScript::Inline(_) => {}
            PageScript::External(source) => {
                if source.ends_with("resources/testharnessreport.js") {
                    continue;
                }
                if source.ends_with("resources/testharness.js") || source.contains("testdriver") {
                    let text = match server.get(&source) {
                        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
                        Err(error) => {
                            return failure(
                                path,
                                format!("cannot load the script {source}: {error}"),
                            );
                        }
                    };
                    if source.ends_with("resources/testharness.js") {
                        harness = Some(text);
                    } else {
                        drivers.push(text);
                    }
                }
            }
            // A script the harness does not preload is left to the page: the
            // engine tries its own load and reports a load error, as a browser
            // does. A `data:` URL is such a script too.
            PageScript::Unresolved(_) => {}
        }
    }
    let Some(harness) = harness else {
        return skipped(path, "not a testharness test");
    };

    let base = Path::new(path)
        .parent()
        .map_or_else(PathBuf::new, Path::to_path_buf);
    let origin = page_origin(server, path);
    // A page reaches the suite server through the HTTP client of the engine.
    // The base URL is the directory of the test file, so a relative `fetch`
    // resolves as it does against the URL of the document in a browser.
    let directory = base.to_string_lossy();
    let directory = directory.trim_matches('/');
    let base_url = if directory.is_empty() {
        format!("{origin}/")
    } else {
        format!("{origin}/{directory}/")
    };
    let loopback = IpAddr::V4(Ipv4Addr::LOCALHOST);
    let client = match Client::new().with_root_certificate(server.root_certificate()) {
        Ok(client) => client
            .with_host_suffix("web-platform.test", loopback)
            .with_host_suffix("not-web-platform.test", loopback),
        Err(error) => return failure(path, format!("cannot trust the test root: {error}")),
    };
    let network = match HttpNetwork::with_base_and_client(&base_url, client) {
        Ok(network) => SharedNetwork::new(network),
        Err(error) => return failure(path, format!("cannot set the page network: {error}")),
    };
    page.set_network(Some(Box::new(network.clone())));
    let frame_origin = origin.clone();
    // A frame navigation is a request of the page, so it goes through the
    // client of the page: the jar reads the cookies it sends and keeps the
    // ones the reply sets.
    let frame_network = network.clone();
    let frame_base = base.clone();
    page.set_frame_loader(Some(Box::new(move |request: &FrameRequest| {
        frame_source(&frame_origin, &frame_base, request, &frame_network)
    })));
    // A worker loads its script and `importScripts` as requests of the page,
    // including `testharness.js`, which the page parser skips because the
    // harness already ran it.
    let worker_origin = origin.clone();
    let worker_network = network.clone();
    let worker_base = base.clone();
    page.set_worker_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        script_source(&worker_origin, &worker_base, request, &worker_network)
    })));
    // An external script is also a request of the page, and its response type
    // decides whether the MIME type blocks its execution.
    let script_origin = origin.clone();
    let script_network = network.clone();
    // The main page already ran the harness and driver scripts, so its own
    // script tags for them get no source. A frame later loads its own copy of
    // the harness or a driver, so the same URL loaded a second time is served.
    let mut skipped_main_support = std::collections::HashSet::new();
    page.set_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        let url = request.url.as_str();
        let path = url.split(['?', '#']).next().unwrap_or(url);
        let basename = path.rsplit('/').next().unwrap_or(path);
        let is_support = basename == "testharness.js"
            || basename == "testharnessreport.js"
            || basename.starts_with("testdriver");
        if is_support && skipped_main_support.insert(basename.to_owned()) {
            return Some(ScriptSource {
                text: String::new(),
                content_type: Some("text/javascript".to_owned()),
                nosniff: false,
                referrer_policy: None,
                url: url.to_owned(),
                csp: None,
            });
        }
        script_source(&script_origin, &base, request, &script_network)
    })));
    let mut realm = match page.open_script_realm() {
        Ok(realm) => realm,
        Err(error) => return failure(path, format!("cannot open a script realm: {error}")),
    };
    if let Some(language) = content_language {
        let source = format!("document.__zipContentLanguage = {language:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot set the document language: {error}"));
        }
    }
    for cookie in set_cookies {
        let source = format!("document.cookie = {cookie:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot set the document cookie: {error}"));
        }
    }
    if let Some(policy) = referrer_policy {
        let source = format!("document.__zipReferrerPolicy = {policy:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document referrer policy: {error}"),
            );
        }
    }
    if let Some(endpoints) = reporting_endpoints {
        let source = format!("document.__zipReportingEndpoints = {endpoints:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document reporting endpoints: {error}"),
            );
        }
    }
    if let Some(report_to) = report_to {
        let source = format!("document.__zipReportTo = {report_to:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document report-to header: {error}"),
            );
        }
    }
    if upgrade_insecure
        && let Err(error) = realm.eval("document.__zipUpgradeInsecureRequests = true;")
    {
        return failure(path, format!("cannot set the document CSP flag: {error}"));
    }
    if let Some(csp) = csp_header {
        let mut parts = csp.splitn(2, '\u{1f}');
        let enforce = parts.next().unwrap_or("");
        let report_only = parts.next();
        if !enforce.is_empty() {
            let source = format!("__zipCSPAddPolicy(document, {enforce:?}, 'enforce', 'header');");
            if let Err(error) = realm.eval(&source) {
                return failure(path, format!("cannot add the document CSP: {error}"));
            }
        }
        if let Some(report_only) = report_only
            && !report_only.is_empty()
        {
            let source =
                format!("__zipCSPAddPolicy(document, {report_only:?}, 'report-only', 'header');");
            if let Err(error) = realm.eval(&source) {
                return failure(path, format!("cannot add the report-only CSP: {error}"));
            }
        }
    }
    if let LiveInput::Html(ref html) = input {
        let source = format!("document.__zipSourceHTML = {html:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot note the document source: {error}"));
        }
    }
    // A script can loop forever, such as a custom element constructor that
    // rebuilds the tree it walks. A watchdog thread stops the script when the
    // file runs past the limit, so one file cannot hold the whole run.
    let abort = realm.abort_handle();
    let done = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let expired = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop = done.clone();
    let fired = expired.clone();
    let limit = file_time_limit();
    let watchdog = thread::spawn(move || {
        let step = Duration::from_millis(100);
        let mut waited = Duration::ZERO;
        while waited < limit {
            if stop.load(std::sync::atomic::Ordering::Relaxed) {
                return;
            }
            std::thread::sleep(step);
            waited += step;
        }
        fired.store(true, std::sync::atomic::Ordering::Relaxed);
        abort.terminate();
    });
    let images = preload_images(server, path, &extraction.images);
    let deadline = Instant::now() + limit;
    let result = run_realm(
        &mut realm,
        RealmJob {
            path,
            origin: &origin,
            harness: &harness,
            drivers: &drivers,
            input: &input,
            network: &network,
            images: &images,
            deadline,
        },
    );
    done.store(true, std::sync::atomic::Ordering::Relaxed);
    let _ = watchdog.join();
    if expired.load(std::sync::atomic::Ordering::Relaxed) {
        drop(realm);
        return failure(
            path,
            format!("the file ran longer than {} seconds", limit.as_secs()),
        );
    }
    drop(realm);
    // A realm makes its window writes when it closes, so the form submissions
    // of the file arrive here. A GET to a named frame already navigated that
    // frame inside the realm. A submission that would replace this page cannot
    // run: the harness has one page and the report of its tests. Note it for
    // the debug log, and keep the report.
    let submissions = page.take_form_submissions();
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        for submission in submissions {
            eprintln!(
                "form {path}: {} {} target {:?} ({} bytes)",
                submission.method,
                submission.url,
                submission.target,
                submission.body.len()
            );
        }
    }
    match result {
        Ok((report, first_failure)) => classify(path, report, first_failure),
        Err(detail) => failure(path, detail),
    }
}

/// The absolute URL and path of a suite resource the runner loads.
struct ResourceTarget {
    /// The absolute URL, with the query string.
    url: String,
    /// The path on the suite server, without the query string.
    path: String,
}

/// Resolves a suite URL or a path relative to the test file.
///
/// A path that leaves the suite, an empty path and a path with a backslash
/// give `None`. Only loopback origins are accepted.
fn resolve_resource(origin: &str, base: &Path, url: &str) -> Option<ResourceTarget> {
    let origin_scheme = origin
        .split_once("://")
        .map(|(scheme, _)| scheme)
        .unwrap_or("");
    let origin_authority = origin
        .split_once("://")
        .map(|(_, rest)| rest.split('/').next().unwrap_or(""))
        .unwrap_or("");
    let origin_port = origin_authority
        .rsplit_once(':')
        .map(|(_, port)| port)
        .unwrap_or("");
    let (request_origin, rest) = if let Some((scheme, rest)) = url.split_once("://") {
        if scheme != "http" && scheme != "https" {
            return None;
        }
        let (authority, path) = rest.split_once('/')?;
        if !is_loopback_authority(authority) {
            return None;
        }
        let authority =
            if !authority.contains(':') && !origin_port.is_empty() && scheme == origin_scheme {
                format!("{authority}:{origin_port}")
            } else {
                authority.to_owned()
            };
        (format!("{scheme}://{authority}"), format!("/{path}"))
    } else {
        (origin.to_owned(), url.to_owned())
    };
    let (path, query) = match rest.split_once('?') {
        Some((path, query)) => (path, Some(query.split('#').next().unwrap_or(""))),
        None => (rest.split('#').next().unwrap_or(""), None),
    };
    if path.contains('\\') {
        return None;
    }
    let trailing_slash = path.ends_with('/');
    let mut segments: Vec<&str> = Vec::new();
    if !path.starts_with('/') {
        segments.extend(base.iter().filter_map(|segment| segment.to_str()));
    }
    for segment in path.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            name => segments.push(name),
        }
    }
    if segments.is_empty() {
        return None;
    }
    // A directory URL keeps its trailing slash: a frame at `/path/` asks for
    // the directory, and its cookies have the `/path/` path.
    let mut path = format!("/{}", segments.join("/"));
    if trailing_slash {
        path.push('/');
    }
    let mut url = format!("{request_origin}{path}");
    if let Some(query) = query {
        url.push('?');
        url.push_str(query);
    }
    Some(ResourceTarget { url, path })
}

/// Loads the document of a frame over the suite server, or returns `None`.
///
/// A frame is a second document, so a browser sends a request for it. The old
/// path read the file from disk and handed its bytes to the frame as HTML: the
/// status line and the field lines became text, so `contentDocument` was never
/// `null`. A frame URL is either absolute on the suite server or relative to
/// the test file; a path that leaves the suite, a reply that is not `2xx`, a
/// malformed reply, and `X-Frame-Options: DENY` all give no document.
fn frame_source(
    origin: &str,
    base: &Path,
    request: &FrameRequest,
    network: &SharedNetwork,
) -> Option<FrameSource> {
    let url = request.url.trim();
    // A `srcdoc` frame or an empty source is not a request: zip-js builds that
    // document from its own text.
    if url.is_empty() || url.starts_with("about:") || url.starts_with("data:") {
        return None;
    }
    if url.to_ascii_lowercase().starts_with("javascript:") {
        return None;
    }
    let target = resolve_resource(origin, base, url)?;
    let response = if request.method.eq_ignore_ascii_case("POST") {
        network.fetch_frame_submission(
            &target.url,
            request.referrer.as_deref(),
            &request.referrer_policy,
            request.content_type.as_deref(),
            &request.body,
        )?
    } else {
        network.fetch_frame_required_csp(
            &target.url,
            request.referrer.as_deref(),
            &request.referrer_policy,
            request.required_csp.as_deref(),
        )?
    };
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        eprintln!("frame {}: status {}", target.url, response.status);
    }
    let header = |name: &str| combined_header(&response.headers, name);
    if !(200..300).contains(&response.status) {
        // A browser shows an error document for a 4xx or 5xx reply: the frame
        // navigates, fires `load`, and its location keeps the address it asked
        // for. A reply the client rejects still gives no document.
        if (400..600).contains(&response.status) {
            return Some(FrameSource {
                text: error_document(),
                content_type: None,
                referrer_policy: None,
                refresh: None,
                content_security_policy: Vec::new(),
                content_security_policy_report_only: Vec::new(),
                allow_csp_from: None,
                reporting_endpoints: None,
                report_to: None,
                url: target.url.clone(),
                url_list: vec![target.url],
            });
        }
        return None;
    }
    let has_frame_ancestors_csp = response.headers.iter().any(|(name, value)| {
        (name.eq_ignore_ascii_case("content-security-policy")
            || name.eq_ignore_ascii_case("content-security-policy-report-only"))
            && value.to_ascii_lowercase().contains("frame-ancestors")
    });
    if !has_frame_ancestors_csp
        && let Some(field) = header("x-frame-options")
        && field
            .split(',')
            .any(|part| part.trim().eq_ignore_ascii_case("deny"))
    {
        return None;
    }
    // The driver is a script in the document of a frame. A script, a style
    // sheet or any other resource is served byte for byte: a marker added to a
    // `.js` file makes it start with `<script>`, so the frame runs nothing at
    // all, and its own copy of `testdriver.js` never installs the driver.
    let content_type = header("content-type").and_then(|value| zip_net::extract_mime_type(&value));
    let document = match content_type.as_deref() {
        Some(field) => field
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .eq_ignore_ascii_case("text/html"),
        None => {
            let name = target.path.rsplit('/').next().unwrap_or("");
            !name.contains('.') || name.ends_with(".html") || name.ends_with(".htm")
        }
    };
    let html = String::from_utf8_lossy(&response.body).into_owned();
    // The driver is for the cookie cases, whose frames load `testdriver.js` or
    // the cookie helper. Adding it to every frame leaves its script text in the
    // `textContent` of the frame body, which a case that reads the body sees.
    let needs_driver = [
        "testdriver",
        "test_driver",
        "setTestContextUsingRootWindow",
        "cookie-test.js",
    ]
    .iter()
    .any(|needle| html.contains(needle));
    let text = if document && needs_driver {
        with_frame_driver(&html, &target.path)
    } else {
        html
    };
    let content_security_policy = response
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_security_policy_report_only = response
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.clone())
        .collect();
    Some(FrameSource {
        text,
        content_type,
        referrer_policy: header("referrer-policy"),
        refresh: header("refresh"),
        content_security_policy,
        content_security_policy_report_only,
        allow_csp_from: header("allow-csp-from"),
        reporting_endpoints: header("reporting-endpoints"),
        report_to: header("report-to"),
        url: response.url,
        url_list: response.url_list,
    })
}

/// Loads an external script with its response type, or returns `None`.
///
/// The script gets the bytes of an `ok` reply and the fields that decide
/// whether a MIME type blocks it. A reply that is not `2xx` gives no script.
fn script_source(
    origin: &str,
    base: &Path,
    request: &ScriptRequest,
    network: &SharedNetwork,
) -> Option<ScriptSource> {
    let url = request.url.trim();
    if url.is_empty() || url.starts_with("about:") || url.starts_with("data:") {
        return None;
    }
    let target = resolve_resource(origin, base, url)?;
    let response = network.fetch_frame_referring(
        &target.url,
        request.referrer.as_deref(),
        &request.referrer_policy,
    )?;
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        eprintln!("script {}: status {}", target.url, response.status);
    }
    if !(200..300).contains(&response.status) {
        return None;
    }
    let header = |name: &str| combined_header(&response.headers, name);
    Some(ScriptSource {
        text: String::from_utf8_lossy(&response.body).into_owned(),
        content_type: header("content-type").and_then(|value| zip_net::extract_mime_type(&value)),
        referrer_policy: header("referrer-policy"),
        nosniff: determine_nosniff(&response.headers),
        url: response.url,
        csp: header("content-security-policy"),
    })
}

/// Adds the driver commands of the harness to a frame document.
///
/// A cookie case calls `test_driver.delete_all_cookies()` from inside a frame.
/// The page realm gets those commands from `harness.js`, but a frame runs its
/// own realm, and `testdriver-vendor.js` is empty in the pinned checkout, so
/// every command of `testdriver.js` throws there. The script runs at the end
/// of the frame document, after the driver script of the page itself.
fn with_frame_driver(html: &str, path: &str) -> String {
    let script = FRAME_DRIVER.replace("__ZIP_FRAME_PATH__", path);
    let tag = format!("<script>{script}</script>");
    for anchor in ["</body>", "</html>"] {
        if let Some(at) = last_ignore_case(html, anchor) {
            let mut out = String::with_capacity(html.len() + tag.len());
            out.push_str(&html[..at]);
            out.push_str(&tag);
            out.push_str(&html[at..]);
            return out;
        }
    }
    let mut out = html.to_owned();
    out.push_str(&tag);
    out
}

/// Builds the document a browser shows for a 4xx reply to a frame.
///
/// The frame still navigates and fires `load`, and its location is the address
/// it asked for; only a 5xx or a reply the client rejects gives no document.
fn error_document() -> String {
    String::from(
        "<!doctype html><meta charset=utf-8><title>404 Not Found</title>\
         <body><p>The server cannot find this document.</p></body>",
    )
}

/// Returns the byte offset of the last `needle` in `haystack`, ignoring case.
fn last_ignore_case(haystack: &str, needle: &str) -> Option<usize> {
    haystack
        .to_ascii_lowercase()
        .rfind(&needle.to_ascii_lowercase())
}

/// Fills the driver of a frame realm with the cookie commands the suite needs.
///
/// `__ZIP_FRAME_PATH__` becomes the path of the frame document, so a cookie
/// set with `path=/cookies` is cleared from the paths above it too.
const FRAME_DRIVER: &str = r#"(function () {
  // `cookie-test.js` walks `window.top` to reach the root window before it
  // talks to the driver. A frame that reports itself as its own top window
  // skips that walk.
  if (globalThis.top === undefined) globalThis.top = globalThis;
  var path = '__ZIP_FRAME_PATH__';
  function cookieString() {
    var doc = globalThis.document;
    if (doc === null || typeof doc !== 'object') return '';
    return String(doc.cookie || '');
  }
  function paths() {
    var out = [path, '/'];
    var rest = path;
    while (rest.length > 1) {
      var cut = rest.lastIndexOf('/');
      rest = cut <= 0 ? '' : rest.slice(0, cut);
      out.push(rest === '' ? '/' : rest);
      out.push(rest === '' ? '/' : rest + '/');
    }
    return out;
  }
  function entries() {
    var visible = cookieString();
    var parts = visible === '' ? [] : visible.split('; ');
    var out = [];
    for (var index = 0; index < parts.length; index += 1) {
      var at = parts[index].indexOf('=');
      out.push({
        name: at < 0 ? parts[index] : parts[index].slice(0, at),
        value: at < 0 ? '' : parts[index].slice(at + 1)
      });
    }
    return out;
  }
  // `testdriver.js` builds `test_driver` from `test_driver_internal`, and a
  // frame document is a realm of its own: the driver script does not always
  // run there, so the object is absent. Make one when it is, and fill the
  // commands the cookie cases call: a command outside this list still throws,
  // as it did when the driver was missing.
  var driver = globalThis.test_driver_internal;
  if (driver === null || typeof driver !== 'object') {
    driver = {};
    try {
      Object.defineProperty(globalThis, 'test_driver_internal',
                            {value: driver, configurable: true,
                             writable: true});
    } catch (error) {}
  }
  driver.set_test_context = function () { return Promise.resolve(); };
  driver.delete_all_cookies = function () {
    var all = entries();
    var places = paths();
    for (var p = 0; p < places.length; p += 1) {
      for (var n = 0; n < all.length; n += 1) {
        globalThis.document.cookie = all[n].name + '=; Max-Age=0; path=' + places[p];
      }
    }
    return Promise.resolve();
  };
  driver.get_all_cookies = function () {
    var all = entries();
    var out = [];
    for (var index = 0; index < all.length; index += 1) {
      out.push({
        name: all[index].name,
        value: all[index].value,
        path: '/',
        domain: '',
        secure: false,
        httpOnly: false,
        sameSite: 'None',
        expiry: null
      });
    }
    return Promise.resolve(out);
  };
  driver.get_named_cookie = function (name) {
    return driver.get_all_cookies().then(function (cookies) {
      for (var index = 0; index < cookies.length; index += 1) {
        if (cookies[index].name === name) return cookies[index];
      }
      return Promise.reject(new Error('no cookie named ' + name));
    });
  };
  // A frame whose driver script did not run reads `test_driver` directly, so
  // give it the same four commands.
  if (globalThis.test_driver === null ||
      typeof globalThis.test_driver !== 'object') {
    globalThis.test_driver = {
      set_test_context: driver.set_test_context,
      delete_all_cookies: driver.delete_all_cookies,
      get_all_cookies: driver.get_all_cookies,
      get_named_cookie: driver.get_named_cookie
    };
  }
  // `cookie-test.js` defines this helper, and its script does not always run in
  // a frame, so a case that calls it from one throws.
  if (typeof globalThis.setTestContextUsingRootWindow !== 'function') {
    globalThis.setTestContextUsingRootWindow = function () {
      globalThis.test_driver.set_test_context(globalThis.top);
    };
  }
})();"#;

/// Returns every value of one header, joined as the Fetch standard joins a
/// header list: with a comma and a space, in wire order.
fn combined_header(headers: &[(String, String)], name: &str) -> Option<String> {
    let values: Vec<&str> = headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
        .collect();
    (!values.is_empty()).then(|| values.join(", "))
}

/// Reports whether a response asks for `nosniff`, as "determine nosniff"
/// does: only the first item of the comma-separated value counts.
fn determine_nosniff(headers: &[(String, String)]) -> bool {
    combined_header(headers, "x-content-type-options").is_some_and(|value| {
        value
            .split(',')
            .next()
            .unwrap_or("")
            .trim_matches(['\t', '\n', '\r', ' '])
            .eq_ignore_ascii_case("nosniff")
    })
}

/// Reports whether `authority` names this machine, with or without a port.
fn is_loopback_authority(authority: &str) -> bool {
    let host = authority.split(':').next().unwrap_or("");
    matches!(
        host,
        "127.0.0.1" | "localhost" | "web-platform.test" | "not-web-platform.test"
    ) || host.ends_with(".web-platform.test")
        || host.ends_with(".not-web-platform.test")
}

/// The longest time one test file may run before the harness stops it.
///
/// A slow script file can take about three minutes alone and longer while
/// other builds share the machine, so the limit leaves room above that.
/// Default limit for one file, in seconds.
const DEFAULT_FILE_TIME_LIMIT: u64 = 300;

/// Wall-clock limit for one file, in seconds. The run sets it from its options
/// before a worker thread reads it.
static FILE_TIME_LIMIT_SECS: AtomicU64 = AtomicU64::new(DEFAULT_FILE_TIME_LIMIT);

/// Returns the wall-clock limit for one file.
fn file_time_limit() -> Duration {
    Duration::from_secs(FILE_TIME_LIMIT_SECS.load(Ordering::Relaxed))
}

/// Reads the image files that the `img` elements of a document name.
///
/// The canvas tests draw images from the page into a canvas at once, with no
/// wait for a load event. A browser has the bytes before the document is
/// complete, so the runner fetches them from the suite server and hands them
/// to the realm before `load` runs. A `data:` source and an absolute URL are
/// not files of the server and are left out.
fn preload_images(
    server: &Server,
    path: &str,
    sources: &[String],
) -> Vec<(String, Option<Vec<u8>>)> {
    let mut images = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for source in sources {
        if !seen.insert(source) {
            continue;
        }
        if source.trim_start().starts_with("data:") {
            continue;
        }
        let Some(resolved) = crate::scripts::resolve(path, source) else {
            continue;
        };
        images.push((source.clone(), server.get(&resolved).ok()));
    }
    images
}

/// Runs one test file in an open realm and returns its report.
fn run_realm(
    realm: &mut ScriptRealm<'_>,
    job: RealmJob<'_>,
) -> Result<(Report, Option<String>), String> {
    let RealmJob {
        path,
        origin,
        harness,
        drivers,
        input,
        network,
        images,
        deadline,
    } = job;
    evaluate(realm, include_str!("harness.js"))?;
    evaluate(
        realm,
        &format!(
            "__zipHarness.start({}, {});",
            js_string(path),
            js_string(origin)
        ),
    )?;
    evaluate(realm, harness)?;
    // The driver scripts run first, then the harness fills their commands, and
    // only then does `collect()` call `setup()`, which starts the tests.
    for script in drivers {
        realm.eval(script).map_err(|error| error.to_string())?;
    }
    evaluate(realm, "__zipHarness.driver();")?;
    evaluate(realm, "__zipHarness.collect();")?;
    match input {
        LiveInput::Html(html) => realm.parse_html(html),
        LiveInput::Xml(xml) => {
            if !realm.parse_xml(xml) {
                evaluate(
                    realm,
                    "__zipHarness.scriptError(\"the test document is not well-formed XML\");",
                )?;
            }
        }
    }
    if !images.is_empty() {
        let mut script = String::from("globalThis.__zipPreloadedImages = Object.create(null);");
        for (source, bytes) in images {
            match bytes {
                Some(bytes) => {
                    let list: Vec<String> = bytes.iter().map(u8::to_string).collect();
                    script.push_str(&format!(
                        "globalThis.__zipPreloadedImages[{}] = new Uint8Array([{}]);",
                        js_string(source),
                        list.join(",")
                    ));
                }
                None => script.push_str(&format!(
                    "globalThis.__zipPreloadedImages[{}] = null;",
                    js_string(source)
                )),
            }
        }
        evaluate(realm, &script)?;
    }
    evaluate(realm, "__zipHarness.load();")?;

    const MAX_STEPS: usize = 50_000;
    // Turns with no timer, no response and no change in the test counts. A
    // promise chain that never settles costs this many turns and then the file
    // ends with its pending tests counted as timeouts.
    const STALL_TURNS: usize = 400;
    // Turns to wait before a delayed timer runs. A queue whose only entry is the
    // 10 second global timeout of testharness must not stop a promise that can
    // still finish the test, so a delay costs a few turns of real work first.
    const DELAYED_AFTER: usize = 5;
    let debug = std::env::var_os("ZIP_HARNESS_DEBUG").is_some();
    let mut stall = 0;
    let mut last = String::new();
    // Steps spent with no test declared, waiting for a queued zero-delay
    // callback to declare one. A loop that declares nothing ends here.
    const IDLE_STEPS: usize = 2_000;
    let mut idle = 0usize;
    // Tests left when the loop gave up on a promise that never settles.
    let mut stalled = 0;
    let mut exhausted = true;
    for _ in 0..MAX_STEPS {
        // The watchdog terminates a script that runs long; the loop also stops
        // here at the deadline, so a file that only waits ends near its limit.
        if Instant::now() >= deadline {
            return Err(format!(
                "the file ran longer than {} seconds",
                file_time_limit().as_secs()
            ));
        }
        // Network work of the page runs on its own thread; this step takes the
        // responses that arrived and settles their promises, so a `fetch` test
        // sees them between timer steps.
        let settled = realm.pump();
        // Ensure microtasks run so promise state changes (e.g., AudioContext
        // statechange events) are processed even without a platform task.
        realm.run_microtasks();
        drain_console(realm);
        // Only a timer with no delay runs now; a delayed one waits, because a
        // browser would wait too. Every turn still evaluates, so V8 runs the
        // microtask queue of a promise chain that can finish the test.
        let delay = evaluate(realm, "__zipHarness.nextDelay();")?
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(-1);
        let stepped = if delay == 0 {
            evaluate(realm, "__zipHarness.step();")?
        } else {
            evaluate(realm, "0;")?
        };
        realm.run_microtasks();
        drain_console(realm);
        let state =
            evaluate(realm, "__zipHarness.debug();")?.unwrap_or_else(|| "0,0,0,0,-1".to_owned());
        let pending = evaluate(realm, "__zipHarness.pending();")?
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(0);
        if debug && (stall == 0 || stall % 100 == 0) {
            eprintln!(
                "debug {path}: settled={settled} step={stepped:?} state={state} pending={pending}"
            );
        }
        // The file is done when no test is left to finish. An empty timer queue
        // does not say that: a test can wait on a promise. A page that declared
        // no test yet may still declare one from a queued zero-delay callback,
        // as a test that awaits an animation frame before `promise_test` does.
        if pending == 0 {
            let waiting = evaluate(realm, "__zipHarness.waiting();")?
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(0);
            let declared = evaluate(realm, "__zipHarness.declared();")?
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(0);
            // A file that has declared no test yet may still get its first test
            // from the answer of a pending request.
            let waiting_for_first_test = declared == 0 && network.pending();
            if (waiting == 0 && !waiting_for_first_test) || idle >= IDLE_STEPS {
                exhausted = false;
                break;
            }
            idle += 1;
        } else {
            idle = 0;
        }
        // A request on the wire, a timer that ran, or a change in the counts is
        // progress: the next test can start, so the stall budget resets.
        let moved = settled > 0 || stepped.as_deref() == Some("1") || state != last;
        last = state;
        if network.pending() {
            // A delayed timer whose compressed delay has passed still runs,
            // so an `XMLHttpRequest` timeout fires before a slow response.
            let due = evaluate(realm, "__zipHarness.due();")?.is_some_and(|value| value == "1");
            if due {
                let _ = evaluate(realm, "__zipHarness.stepDue();")?;
                realm.run_microtasks();
                drain_console(realm);
            } else {
                std::thread::sleep(Duration::from_millis(1));
            }
            stall = 0;
            continue;
        }
        if moved {
            stall = 0;
            continue;
        }
        // Nothing else can progress, so the earliest delayed timer runs. Its
        // delay is compressed, because a test file must not cost its wall-clock
        // time; the order between timers stays the order of their delays.
        if delay > 0 && stall >= DELAYED_AFTER {
            let _ = evaluate(realm, "__zipHarness.step();")?;
            realm.run_microtasks();
            drain_console(realm);
            stall = 0;
            continue;
        }
        if stall < STALL_TURNS {
            stall += 1;
            // A turn is a few evaluations, so 400 of them can pass in less
            // wall-clock time than a V8 background task (a WebAssembly
            // compilation, for one) needs to finish and post its task.
            // Sleep briefly so quiet turns still give real time to pass.
            std::thread::sleep(Duration::from_millis(1));
            continue;
        }
        // A test that never settles ends the file. Its pending tests stay
        // pending, and the report counts them as timeouts.
        stalled = pending;
        exhausted = false;
        break;
    }
    if exhausted {
        return Err(format!(
            "the test scripts used more than {MAX_STEPS} timer steps"
        ));
    }
    let report = evaluate(realm, "__zipHarness.report();")?
        .as_deref()
        .and_then(parse_report)
        .ok_or_else(|| "the test scripts returned no report".to_owned())?;
    if std::env::var_os("ZIP_HARNESS_ALL_FAILURES").is_some() {
        if let Some(text) = evaluate(realm, "__zipHarness.failures();")? {
            for line in text.lines() {
                eprintln!("failure {path}: {line}");
            }
        }
    }
    let mut first_failure = evaluate(realm, "__zipHarness.error();")?
        .filter(|text| !text.trim().is_empty())
        .map(|text| one_line(&text));
    if stalled > 0 {
        let note = format!("{stalled} tests never finished");
        first_failure = Some(match first_failure {
            Some(message) => format!("{note}; {message}"),
            None => note,
        });
    }
    Ok((report, first_failure))
}

/// Prints the console lines a page script wrote since the last call.
///
/// An empty log prints nothing, because the event loop calls this on every
/// turn and the line would flood the log of a full run.
fn drain_console(realm: &mut ScriptRealm<'_>) {
    if let Ok(Some(logs)) = evaluate(realm, "__zipGetLog()")
        && !logs.is_empty()
    {
        eprintln!("[CONSOLE] {logs}");
    }
}

/// Evaluates one source in the realm and returns its completion text.
fn evaluate(realm: &mut ScriptRealm<'_>, source: &str) -> Result<Option<String>, String> {
    realm
        .eval(source)
        .map(|evaluation| evaluation.completion)
        .map_err(|error| format!("the test scripts failed: {error}"))
}

/// Classifies a file from its report.
fn classify(path: &str, report: Report, first_failure: Option<String>) -> FileOutcome {
    let harness_error = report.harness_status == 1 || report.harness_status == 2;
    let detail = if !report.harness {
        Some("testharness.js did not load".to_owned())
    } else if report.script_errors > 0 {
        Some(format!(
            "{} failed, {} timed out, {} script errors",
            report.failed, report.timeouts, report.script_errors
        ))
    } else if report.total == 0 && harness_error {
        Some("the testharness reported an error".to_owned())
    } else if report.total == 0 {
        Some("the file declared no tests".to_owned())
    } else if report.failed > 0 || report.timeouts > 0 || harness_error {
        Some(format!(
            "{} failed, {} timed out, harness status {}",
            report.failed, report.timeouts, report.harness_status
        ))
    } else {
        None
    };
    let status = if detail.is_none() {
        ObservedStatus::Pass
    } else {
        ObservedStatus::Fail
    };
    FileOutcome {
        path: path.to_owned(),
        status,
        tests: report.total,
        passed: report.passed,
        failed: report.failed,
        timeouts: report.timeouts,
        detail,
        first_failure,
    }
}

/// Returns `text` as one short line for a log.
fn one_line(text: &str) -> String {
    const LIMIT: usize = 300;
    let mut out = String::with_capacity(text.len().min(LIMIT));
    for character in text.chars() {
        if out.len() >= LIMIT {
            out.push_str("...");
            break;
        }
        out.push(if character.is_control() {
            ' '
        } else {
            character
        });
    }
    out
}

/// Escapes `value` as one JavaScript string literal.
fn js_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            character if (character as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", character as u32));
            }
            character => out.push(character),
        }
    }
    out.push('"');
    out
}

const WINDOWS_1252: [u32; 256] = [
    0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0008, 0x0009, 0x000A, 0x000B,
    0x000C, 0x000D, 0x000E, 0x000F, 0x0010, 0x0011, 0x0012, 0x0013, 0x0014, 0x0015, 0x0016, 0x0017,
    0x0018, 0x0019, 0x001A, 0x001B, 0x001C, 0x001D, 0x001E, 0x001F, 0x0020, 0x0021, 0x0022, 0x0023,
    0x0024, 0x0025, 0x0026, 0x0027, 0x0028, 0x0029, 0x002A, 0x002B, 0x002C, 0x002D, 0x002E, 0x002F,
    0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037, 0x0038, 0x0039, 0x003A, 0x003B,
    0x003C, 0x003D, 0x003E, 0x003F, 0x0040, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047,
    0x0048, 0x0049, 0x004A, 0x004B, 0x004C, 0x004D, 0x004E, 0x004F, 0x0050, 0x0051, 0x0052, 0x0053,
    0x0054, 0x0055, 0x0056, 0x0057, 0x0058, 0x0059, 0x005A, 0x005B, 0x005C, 0x005D, 0x005E, 0x005F,
    0x0060, 0x0061, 0x0062, 0x0063, 0x0064, 0x0065, 0x0066, 0x0067, 0x0068, 0x0069, 0x006A, 0x006B,
    0x006C, 0x006D, 0x006E, 0x006F, 0x0070, 0x0071, 0x0072, 0x0073, 0x0074, 0x0075, 0x0076, 0x0077,
    0x0078, 0x0079, 0x007A, 0x007B, 0x007C, 0x007D, 0x007E, 0x007F, 0x20AC, 0xFFFD, 0x201A, 0x0192,
    0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0xFFFD, 0x017D, 0xFFFD,
    0xFFFD, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A,
    0x0153, 0xFFFD, 0x017E, 0x0178, 0x00A0, 0x00A1, 0x00A2, 0x00A3, 0x00A4, 0x00A5, 0x00A6, 0x00A7,
    0x00A8, 0x00A9, 0x00AA, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x00AF, 0x00B0, 0x00B1, 0x00B2, 0x00B3,
    0x00B4, 0x00B5, 0x00B6, 0x00B7, 0x00B8, 0x00B9, 0x00BA, 0x00BB, 0x00BC, 0x00BD, 0x00BE, 0x00BF,
    0x00C0, 0x00C1, 0x00C2, 0x00C3, 0x00C4, 0x00C5, 0x00C6, 0x00C7, 0x00C8, 0x00C9, 0x00CA, 0x00CB,
    0x00CC, 0x00CD, 0x00CE, 0x00CF, 0x00D0, 0x00D1, 0x00D2, 0x00D3, 0x00D4, 0x00D5, 0x00D6, 0x00D7,
    0x00D8, 0x00D9, 0x00DA, 0x00DB, 0x00DC, 0x00DD, 0x00DE, 0x00DF, 0x00E0, 0x00E1, 0x00E2, 0x00E3,
    0x00E4, 0x00E5, 0x00E6, 0x00E7, 0x00E8, 0x00E9, 0x00EA, 0x00EB, 0x00EC, 0x00ED, 0x00EE, 0x00EF,
    0x00F0, 0x00F1, 0x00F2, 0x00F3, 0x00F4, 0x00F5, 0x00F6, 0x00F7, 0x00F8, 0x00F9, 0x00FA, 0x00FB,
    0x00FC, 0x00FD, 0x00FE, 0x00FF,
];
const ISO_8859_3: [u32; 256] = [
    0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0008, 0x0009, 0x000A, 0x000B,
    0x000C, 0x000D, 0x000E, 0x000F, 0x0010, 0x0011, 0x0012, 0x0013, 0x0014, 0x0015, 0x0016, 0x0017,
    0x0018, 0x0019, 0x001A, 0x001B, 0x001C, 0x001D, 0x001E, 0x001F, 0x0020, 0x0021, 0x0022, 0x0023,
    0x0024, 0x0025, 0x0026, 0x0027, 0x0028, 0x0029, 0x002A, 0x002B, 0x002C, 0x002D, 0x002E, 0x002F,
    0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037, 0x0038, 0x0039, 0x003A, 0x003B,
    0x003C, 0x003D, 0x003E, 0x003F, 0x0040, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047,
    0x0048, 0x0049, 0x004A, 0x004B, 0x004C, 0x004D, 0x004E, 0x004F, 0x0050, 0x0051, 0x0052, 0x0053,
    0x0054, 0x0055, 0x0056, 0x0057, 0x0058, 0x0059, 0x005A, 0x005B, 0x005C, 0x005D, 0x005E, 0x005F,
    0x0060, 0x0061, 0x0062, 0x0063, 0x0064, 0x0065, 0x0066, 0x0067, 0x0068, 0x0069, 0x006A, 0x006B,
    0x006C, 0x006D, 0x006E, 0x006F, 0x0070, 0x0071, 0x0072, 0x0073, 0x0074, 0x0075, 0x0076, 0x0077,
    0x0078, 0x0079, 0x007A, 0x007B, 0x007C, 0x007D, 0x007E, 0x007F, 0x0080, 0x0081, 0x0082, 0x0083,
    0x0084, 0x0085, 0x0086, 0x0087, 0x0088, 0x0089, 0x008A, 0x008B, 0x008C, 0x008D, 0x008E, 0x008F,
    0x0090, 0x0091, 0x0092, 0x0093, 0x0094, 0x0095, 0x0096, 0x0097, 0x0098, 0x0099, 0x009A, 0x009B,
    0x009C, 0x009D, 0x009E, 0x009F, 0x00A0, 0x0126, 0x02D8, 0x00A3, 0x00A4, 0xFFFD, 0x0124, 0x00A7,
    0x00A8, 0x0130, 0x015E, 0x011E, 0x0134, 0x00AD, 0xFFFD, 0x017B, 0x00B0, 0x0127, 0x00B2, 0x00B3,
    0x00B4, 0x00B5, 0x0125, 0x00B7, 0x00B8, 0x0131, 0x015F, 0x011F, 0x0135, 0x00BD, 0xFFFD, 0x017C,
    0x00C0, 0x00C1, 0x00C2, 0xFFFD, 0x00C4, 0x010A, 0x0108, 0x00C7, 0x00C8, 0x00C9, 0x00CA, 0x00CB,
    0x00CC, 0x00CD, 0x00CE, 0x00CF, 0xFFFD, 0x00D1, 0x00D2, 0x00D3, 0x00D4, 0x0120, 0x00D6, 0x00D7,
    0x011C, 0x00D9, 0x00DA, 0x00DB, 0x00DC, 0x016C, 0x015C, 0x00DF, 0x00E0, 0x00E1, 0x00E2, 0xFFFD,
    0x00E4, 0x010B, 0x0109, 0x00E7, 0x00E8, 0x00E9, 0x00EA, 0x00EB, 0x00EC, 0x00ED, 0x00EE, 0x00EF,
    0xFFFD, 0x00F1, 0x00F2, 0x00F3, 0x00F4, 0x0121, 0x00F6, 0x00F7, 0x011D, 0x00F9, 0x00FA, 0x00FB,
    0x00FC, 0x016D, 0x015D, 0x02D9,
];
const ISO_8859_7: [u32; 256] = [
    0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0008, 0x0009, 0x000A, 0x000B,
    0x000C, 0x000D, 0x000E, 0x000F, 0x0010, 0x0011, 0x0012, 0x0013, 0x0014, 0x0015, 0x0016, 0x0017,
    0x0018, 0x0019, 0x001A, 0x001B, 0x001C, 0x001D, 0x001E, 0x001F, 0x0020, 0x0021, 0x0022, 0x0023,
    0x0024, 0x0025, 0x0026, 0x0027, 0x0028, 0x0029, 0x002A, 0x002B, 0x002C, 0x002D, 0x002E, 0x002F,
    0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037, 0x0038, 0x0039, 0x003A, 0x003B,
    0x003C, 0x003D, 0x003E, 0x003F, 0x0040, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047,
    0x0048, 0x0049, 0x004A, 0x004B, 0x004C, 0x004D, 0x004E, 0x004F, 0x0050, 0x0051, 0x0052, 0x0053,
    0x0054, 0x0055, 0x0056, 0x0057, 0x0058, 0x0059, 0x005A, 0x005B, 0x005C, 0x005D, 0x005E, 0x005F,
    0x0060, 0x0061, 0x0062, 0x0063, 0x0064, 0x0065, 0x0066, 0x0067, 0x0068, 0x0069, 0x006A, 0x006B,
    0x006C, 0x006D, 0x006E, 0x006F, 0x0070, 0x0071, 0x0072, 0x0073, 0x0074, 0x0075, 0x0076, 0x0077,
    0x0078, 0x0079, 0x007A, 0x007B, 0x007C, 0x007D, 0x007E, 0x007F, 0x0080, 0x0081, 0x0082, 0x0083,
    0x0084, 0x0085, 0x0086, 0x0087, 0x0088, 0x0089, 0x008A, 0x008B, 0x008C, 0x008D, 0x008E, 0x008F,
    0x0090, 0x0091, 0x0092, 0x0093, 0x0094, 0x0095, 0x0096, 0x0097, 0x0098, 0x0099, 0x009A, 0x009B,
    0x009C, 0x009D, 0x009E, 0x009F, 0x00A0, 0x2018, 0x2019, 0x00A3, 0x20AC, 0x20AF, 0x00A6, 0x00A7,
    0x00A8, 0x00A9, 0x037A, 0x00AB, 0x00AC, 0x00AD, 0xFFFD, 0x2015, 0x00B0, 0x00B1, 0x00B2, 0x00B3,
    0x0384, 0x0385, 0x0386, 0x00B7, 0x0388, 0x0389, 0x038A, 0x00BB, 0x038C, 0x00BD, 0x038E, 0x038F,
    0x0390, 0x0391, 0x0392, 0x0393, 0x0394, 0x0395, 0x0396, 0x0397, 0x0398, 0x0399, 0x039A, 0x039B,
    0x039C, 0x039D, 0x039E, 0x039F, 0x03A0, 0x03A1, 0xFFFD, 0x03A3, 0x03A4, 0x03A5, 0x03A6, 0x03A7,
    0x03A8, 0x03A9, 0x03AA, 0x03AB, 0x03AC, 0x03AD, 0x03AE, 0x03AF, 0x03B0, 0x03B1, 0x03B2, 0x03B3,
    0x03B4, 0x03B5, 0x03B6, 0x03B7, 0x03B8, 0x03B9, 0x03BA, 0x03BB, 0x03BC, 0x03BD, 0x03BE, 0x03BF,
    0x03C0, 0x03C1, 0x03C2, 0x03C3, 0x03C4, 0x03C5, 0x03C6, 0x03C7, 0x03C8, 0x03C9, 0x03CA, 0x03CB,
    0x03CC, 0x03CD, 0x03CE, 0xFFFD,
];
const ISO_8859_9: [u32; 256] = [
    0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0008, 0x0009, 0x000A, 0x000B,
    0x000C, 0x000D, 0x000E, 0x000F, 0x0010, 0x0011, 0x0012, 0x0013, 0x0014, 0x0015, 0x0016, 0x0017,
    0x0018, 0x0019, 0x001A, 0x001B, 0x001C, 0x001D, 0x001E, 0x001F, 0x0020, 0x0021, 0x0022, 0x0023,
    0x0024, 0x0025, 0x0026, 0x0027, 0x0028, 0x0029, 0x002A, 0x002B, 0x002C, 0x002D, 0x002E, 0x002F,
    0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037, 0x0038, 0x0039, 0x003A, 0x003B,
    0x003C, 0x003D, 0x003E, 0x003F, 0x0040, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047,
    0x0048, 0x0049, 0x004A, 0x004B, 0x004C, 0x004D, 0x004E, 0x004F, 0x0050, 0x0051, 0x0052, 0x0053,
    0x0054, 0x0055, 0x0056, 0x0057, 0x0058, 0x0059, 0x005A, 0x005B, 0x005C, 0x005D, 0x005E, 0x005F,
    0x0060, 0x0061, 0x0062, 0x0063, 0x0064, 0x0065, 0x0066, 0x0067, 0x0068, 0x0069, 0x006A, 0x006B,
    0x006C, 0x006D, 0x006E, 0x006F, 0x0070, 0x0071, 0x0072, 0x0073, 0x0074, 0x0075, 0x0076, 0x0077,
    0x0078, 0x0079, 0x007A, 0x007B, 0x007C, 0x007D, 0x007E, 0x007F, 0x0080, 0x0081, 0x0082, 0x0083,
    0x0084, 0x0085, 0x0086, 0x0087, 0x0088, 0x0089, 0x008A, 0x008B, 0x008C, 0x008D, 0x008E, 0x008F,
    0x0090, 0x0091, 0x0092, 0x0093, 0x0094, 0x0095, 0x0096, 0x0097, 0x0098, 0x0099, 0x009A, 0x009B,
    0x009C, 0x009D, 0x009E, 0x009F, 0x00A0, 0x00A1, 0x00A2, 0x00A3, 0x00A4, 0x00A5, 0x00A6, 0x00A7,
    0x00A8, 0x00A9, 0x00AA, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x00AF, 0x00B0, 0x00B1, 0x00B2, 0x00B3,
    0x00B4, 0x00B5, 0x00B6, 0x00B7, 0x00B8, 0x00B9, 0x00BA, 0x00BB, 0x00BC, 0x00BD, 0x00BE, 0x00BF,
    0x00C0, 0x00C1, 0x00C2, 0x00C3, 0x00C4, 0x00C5, 0x00C6, 0x00C7, 0x00C8, 0x00C9, 0x00CA, 0x00CB,
    0x00CC, 0x00CD, 0x00CE, 0x00CF, 0x011E, 0x00D1, 0x00D2, 0x00D3, 0x00D4, 0x00D5, 0x00D6, 0x00D7,
    0x00D8, 0x00D9, 0x00DA, 0x00DB, 0x00DC, 0x0130, 0x015E, 0x00DF, 0x00E0, 0x00E1, 0x00E2, 0x00E3,
    0x00E4, 0x00E5, 0x00E6, 0x00E7, 0x00E8, 0x00E9, 0x00EA, 0x00EB, 0x00EC, 0x00ED, 0x00EE, 0x00EF,
    0x011F, 0x00F1, 0x00F2, 0x00F3, 0x00F4, 0x00F5, 0x00F6, 0x00F7, 0x00F8, 0x00F9, 0x00FA, 0x00FB,
    0x00FC, 0x0131, 0x015F, 0x00FF,
];
