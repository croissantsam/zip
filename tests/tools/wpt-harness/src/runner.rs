//! Suite runner over the WPT document test files.
//!
//! One record is written per test file, as `zip-conformance` expects. A file
//! passes when every test it declares passes and no script threw. A file that
//! the harness cannot run yet is recorded as a skip with a reason.

use crate::discover::{Kind, discover};
use crate::http::Server;
use crate::scripts::{PageScript, extract};
use std::error::Error;
use std::fmt;
use std::path::{Path, PathBuf};
use zip_conformance::ObservedStatus;
use zip_engine::{Page, ScriptRealm, ViewportSize};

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

/// Runs every document test of one WPT directory.
///
/// `directory` is relative to `suite`, such as `dom`. `revision` is written to
/// the results file.
pub fn run_suite(suite: &Path, directory: &str, revision: &str) -> Result<RunSummary, RunError> {
    let candidates = discover(suite, directory).map_err(|message| RunError::Io {
        path: suite.join(directory),
        message,
    })?;
    if candidates.is_empty() {
        return Err(RunError::NoTests {
            directory: suite.join(directory),
        });
    }
    let server = Server::start(suite.to_path_buf()).map_err(RunError::Server)?;
    let mut outcomes = Vec::with_capacity(candidates.len());
    for candidate in candidates {
        let started = std::time::Instant::now();
        let outcome = match candidate.kind {
            Kind::Skip(reason) => skipped(&candidate.path, reason),
            Kind::Document => run_document(&server, suite, &candidate.path),
        };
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
        outcomes.push(outcome);
    }
    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
    })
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

/// Loads one test file over the server, runs its scripts and records it.
///
/// A frame inside the file asks for its `src` through the host loader, which
/// reads the suite: the engine never opens a file or a socket for it.
fn run_document(server: &Server, suite: &Path, path: &str) -> FileOutcome {
    let html = match server.get(path) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) => return failure(path, format!("cannot load the test file: {error}")),
    };
    let extraction = extract(&html, path);
    if extraction.module {
        return skipped(path, "ES module test needs module loading");
    }

    let mut harness = None;
    let mut sources = Vec::new();
    for script in extraction.scripts {
        match script {
            PageScript::Inline(source) => sources.push(source),
            PageScript::External(source) => {
                if source.ends_with("resources/testharnessreport.js") {
                    continue;
                }
                let text = match server.get(&source) {
                    Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
                    Err(error) => {
                        return failure(path, format!("cannot load the script {source}: {error}"));
                    }
                };
                if source.ends_with("resources/testharness.js") {
                    harness = Some(text);
                } else {
                    sources.push(text);
                }
            }
            PageScript::Unresolved(source) => {
                return failure(path, format!("cannot serve the script {source}"));
            }
        }
    }
    let Some(harness) = harness else {
        return skipped(path, "not a testharness test");
    };

    let mut page = Page::from_html(&html, ViewportSize::new(1024, 768));
    let root = suite.to_path_buf();
    let base = Path::new(path)
        .parent()
        .map_or_else(PathBuf::new, Path::to_path_buf);
    page.set_frame_loader(Some(Box::new(move |url: &str| {
        frame_source(&root, &base, url)
    })));
    let mut realm = match page.open_script_realm() {
        Ok(realm) => realm,
        Err(error) => return failure(path, format!("cannot open a script realm: {error}")),
    };
    let result = run_realm(&mut realm, path, &harness, &sources);
    drop(realm);
    match result {
        Ok((report, first_failure)) => classify(path, report, first_failure),
        Err(detail) => failure(path, detail),
    }
}

/// Reads the document of a frame from the suite, or returns `None`.
///
/// A frame URL is either absolute on the suite server or relative to the test
/// file. The path must stay inside the suite, and the file must exist; nothing
/// here touches the network. A `..` segment is refused, so a frame does not
/// load `../common.js` yet: the wrapper of a frame node belongs to one realm,
/// and a page that reads the frame tree then loops until the timer budget runs
/// out. Resolving `..` comes after the wrapper identity is shared.
fn frame_source(root: &Path, base: &Path, url: &str) -> Option<String> {
    let url = url.trim();
    let path = url
        .strip_prefix("http://127.0.0.1")
        .or_else(|| url.strip_prefix("http://web-platform.test:8000"))
        .map_or(url, |rest| {
            rest.split_once('/').map_or("", |(_, path)| path)
        });
    let path = path.split(['?', '#']).next().unwrap_or("");
    if path.contains('\\') {
        return None;
    }
    let mut file = if path.starts_with('/') {
        root.to_path_buf()
    } else {
        root.join(base)
    };
    for segment in path.trim_start_matches('/').split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return None;
        }
        file.push(segment);
    }
    let bytes = std::fs::read(file).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// Runs one test file in an open realm and returns its report.
fn run_realm(
    realm: &mut ScriptRealm<'_>,
    path: &str,
    harness: &str,
    sources: &[String],
) -> Result<(Report, Option<String>), String> {
    evaluate(realm, include_str!("harness.js"))?;
    evaluate(realm, &format!("__zipHarness.start({});", js_string(path)))?;
    evaluate(realm, harness)?;
    evaluate(realm, "__zipHarness.collect();")?;
    for script in sources {
        // A test script runs as a classic script, so its top-level `var`
        // declarations become globals that the next script can read. An `eval`
        // would keep them in its own scope.
        if let Err(error) = realm.eval(script) {
            let message = error.to_string();
            evaluate(
                realm,
                &format!("__zipHarness.scriptError({});", js_string(&message)),
            )?;
        }
    }
    evaluate(realm, "__zipHarness.load();")?;

    const MAX_STEPS: usize = 10_000;
    for _ in 0..MAX_STEPS {
        if evaluate(realm, "__zipHarness.step();")?.as_deref() != Some("1") {
            let report = evaluate(realm, "__zipHarness.report();")?
                .as_deref()
                .and_then(parse_report)
                .ok_or_else(|| "the test scripts returned no report".to_owned())?;
            let first_failure = evaluate(realm, "__zipHarness.error();")?
                .filter(|text| !text.trim().is_empty())
                .map(|text| one_line(&text));
            return Ok((report, first_failure));
        }
    }
    Err(format!(
        "the test scripts used more than {MAX_STEPS} timer steps"
    ))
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
