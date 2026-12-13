//! Suite runner over the WPT url JSON files.
//!
//! One record is written per JSON file, because a file passes only when every
//! case in it passes.

use crate::json::{Json, parse as parse_json};
use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::{Path, PathBuf};
use whatwg_url_parser::{Encoding, Url, domain_to_ascii};
use zip_conformance::ObservedStatus;

/// Directory that holds the url cases inside the WPT checkout.
pub const DATA_DIRECTORY: &str = "url/resources";

/// The outcome of one JSON file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of cases in the file.
    pub cases: usize,
    /// Number of cases that failed.
    pub failed: usize,
    /// Why the file was skipped, when it was.
    pub detail: Option<String>,
}

/// One case whose result differed from its expectation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Failure {
    /// Suite-relative path of the case file.
    pub path: String,
    /// Zero-based index of the case in its file.
    pub index: usize,
    /// Input URL of the case.
    pub input: String,
    /// Base URL of the case, when it has one.
    pub base: Option<String>,
    /// What differed, or why the case failed.
    pub detail: String,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per JSON file, in path order.
    pub outcomes: Vec<FileOutcome>,
    /// Number of cases in the run, including the skipped files.
    pub cases: usize,
    /// Number of cases that failed.
    pub failing_cases: usize,
    /// Number of cases in skipped files.
    pub skipped_cases: usize,
    /// Every case that did not match, in path and case order.
    pub failures: Vec<Failure>,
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

    /// Returns the number of cases that passed.
    #[must_use]
    pub fn passed_cases(&self) -> usize {
        self.cases - self.failing_cases - self.skipped_cases
    }

    /// Builds one line per case file with its case counts.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            let _ = write!(
                text,
                "{status} {}: {} cases, {} failed",
                outcome.path, outcome.cases, outcome.failed
            );
            if let Some(detail) = &outcome.detail {
                let _ = write!(text, ", {detail}");
            }
            text.push('\n');
        }
        text
    }

    /// Builds one line per failed case.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for failure in &self.failures {
            let base = failure.base.as_deref().unwrap_or("<none>");
            let _ = writeln!(
                text,
                "{} case {}: input `{}` base `{}`: {}",
                failure.path, failure.index, failure.input, base, failure.detail
            );
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        let _ = writeln!(text, "suite wpt");
        let _ = writeln!(text, "revision {}", self.revision);
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            let _ = writeln!(text, "{status} {}", outcome.path);
        }
        text
    }
}

/// A case file collection or read that failed.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// A data file could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// A data file is not valid JSON of the expected shape.
    Format {
        /// Path that failed.
        path: PathBuf,
        /// What was wrong.
        message: String,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Format { path, message } => {
                write!(formatter, "invalid {}: {message}", path.display())
            }
        }
    }
}

impl Error for RunError {}

/// Runs every url case file of a WPT checkout.
///
/// `revision` is written to the results file.
pub fn run_suite(suite: &Path, revision: &str) -> Result<RunSummary, RunError> {
    let directory = suite.join(DATA_DIRECTORY);
    let mut outcomes = Vec::new();
    let mut cases = 0;
    let mut failing_cases = 0;
    let mut failures = Vec::new();

    let url_tests = directory.join("urltestdata.json");
    let text = read(&url_tests)?;
    let json = parse_file(&url_tests, &text)?;
    let (total, failed, case_failures) = run_url_cases(&url_tests, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/urltestdata.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let toascii = directory.join("toascii.json");
    let text = read(&toascii)?;
    let json = parse_file(&toascii, &text)?;
    let (total, failed, case_failures) = run_toascii_cases(&toascii, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/toascii.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let setters = directory.join("setters_tests.json");
    let text = read(&setters)?;
    let json = parse_file(&setters, &text)?;
    let (total, failed, case_failures) = run_setter_cases(&setters, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/setters_tests.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let percent = directory.join("percent-encoding.json");
    let text = read(&percent)?;
    let json = parse_file(&percent, &text)?;
    let (total, failed, case_failures) = run_percent_encoding_cases(&percent, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/percent-encoding.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
        cases,
        failing_cases,
        // Every case file runs, so no case is skipped.
        skipped_cases: 0,
        failures,
    })
}

fn read(path: &Path) -> Result<String, RunError> {
    std::fs::read_to_string(path).map_err(|error| RunError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}

fn parse_file(path: &Path, text: &str) -> Result<Json, RunError> {
    parse_json(text).map_err(|error| RunError::Format {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}

/// Runs the cases of `urltestdata.json`.
fn run_url_cases(path: &Path, json: &Json) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        cases += 1;
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_owned();
        let base = match entry.get("base") {
            Some(Json::String(text)) => Some(text.clone()),
            _ => None,
        };
        if let Some(detail) = check_case(entry) {
            failed += 1;
            failures.push(Failure {
                path: "url/urltestdata.json".to_owned(),
                index,
                input,
                base,
                detail,
            });
        }
    }
    Ok((cases, failed, failures))
}

/// Runs the domain to ASCII cases of `toascii.json`.
fn run_toascii_cases(path: &Path, json: &Json) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        cases += 1;
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_owned();
        if let Some(detail) = check_toascii_case(entry) {
            failed += 1;
            failures.push(Failure {
                path: "url/toascii.json".to_owned(),
                index,
                input,
                base: None,
                detail,
            });
        }
    }
    Ok((cases, failed, failures))
}

/// Runs the percent-encoding cases, which encode a query with the encoding
/// of the page that holds the URL. The fragment always uses UTF-8.
fn run_percent_encoding_cases(
    path: &Path,
    json: &Json,
) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default();
        let Some(Json::Object(outputs)) = entry.get("output") else {
            continue;
        };
        let utf8 = outputs
            .iter()
            .find(|(name, _)| name == "utf-8")
            .and_then(|(_, value)| value.as_str());
        for (name, value) in outputs {
            let Some(want) = value.as_str() else {
                continue;
            };
            let Some(encoding) = encoding_by_name(name) else {
                continue;
            };
            cases += 1;
            let reference = format!("?{input}#{input}");
            let detail = match Url::parse_with_base_and_encoding(
                Some("https://example.net/"),
                &reference,
                encoding,
            ) {
                Ok(url) => {
                    let query = url.query().unwrap_or_default();
                    let fragment = url.fragment().unwrap_or_default();
                    if query != want {
                        Some(format!("{name} query: expected `{want}` got `{query}`"))
                    } else if Some(fragment) != utf8 {
                        Some(format!(
                            "{name} fragment: expected `{}` got `{fragment}`",
                            utf8.unwrap_or_default()
                        ))
                    } else {
                        None
                    }
                }
                Err(error) => Some(format!("{name}: unexpected error: {error}")),
            };
            if let Some(detail) = detail {
                failed += 1;
                failures.push(Failure {
                    path: "url/percent-encoding.json".to_owned(),
                    index,
                    input: input.to_owned(),
                    base: Some("https://example.net/".to_owned()),
                    detail,
                });
            }
        }
    }
    Ok((cases, failed, failures))
}

/// Returns the encoding that a name in `percent-encoding.json` means.
fn encoding_by_name(name: &str) -> Option<&'static Encoding> {
    Some(match name {
        "big5" => encoding_rs::BIG5,
        "euc-kr" => encoding_rs::EUC_KR,
        "gb18030" => encoding_rs::GB18030,
        "iso-2022-jp" => encoding_rs::ISO_2022_JP,
        "iso-8859-2" => encoding_rs::ISO_8859_2,
        "shift_jis" => encoding_rs::SHIFT_JIS,
        "utf-8" => encoding_rs::UTF_8,
        "windows-1252" => encoding_rs::WINDOWS_1252,
        _ => return None,
    })
}

/// Runs the setter cases of `setters_tests.json`.
fn run_setter_cases(path: &Path, json: &Json) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Object(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an object".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (setter, group) in entries {
        if setter == "comment" {
            continue;
        }
        for entry in group.as_array() {
            let Json::Object(_) = entry else {
                continue;
            };
            if let Some(detail) = check_setter_case(setter, entry) {
                failed += 1;
                failures.push(Failure {
                    path: "url/setters_tests.json".to_owned(),
                    index: cases,
                    input: entry
                        .get("new_value")
                        .and_then(Json::as_str)
                        .unwrap_or_default()
                        .to_owned(),
                    base: entry.get("href").and_then(Json::as_str).map(str::to_owned),
                    detail,
                });
            }
            cases += 1;
        }
    }
    Ok((cases, failed, failures))
}

/// Applies one setter and returns its first difference.
fn check_setter_case(setter: &str, entry: &Json) -> Option<String> {
    let href = entry.get("href").and_then(Json::as_str)?;
    let new_value = entry.get("new_value").and_then(Json::as_str)?;
    let expected = match entry.get("expected") {
        Some(expected) => expected,
        None => return Some("malformed case: missing expected".to_owned()),
    };
    let mut url = match Url::parse(href) {
        Ok(url) => url,
        Err(error) => return Some(format!("base `{href}` does not parse: {error}")),
    };
    match setter {
        "protocol" => url.set_protocol(new_value),
        "username" => url.set_username(new_value),
        "password" => url.set_password(new_value),
        "host" => url.set_host(new_value),
        "hostname" => url.set_hostname(new_value),
        "port" => url.set_port(new_value),
        "pathname" => url.set_pathname(new_value),
        "search" => url.set_search(new_value),
        "hash" => url.set_hash(new_value),
        "href" => url.set_href(new_value),
        other => return Some(format!("unknown setter `{other}`")),
    }
    let actual = [
        ("href", url.as_str().to_owned()),
        ("protocol", format!("{}:", url.scheme())),
        ("username", url.username().unwrap_or_default().to_owned()),
        ("password", url.password().unwrap_or_default().to_owned()),
        ("host", host(&url)),
        ("hostname", url.host().unwrap_or_default().to_owned()),
        (
            "port",
            url.port().map(|port| port.to_string()).unwrap_or_default(),
        ),
        ("pathname", url.path().to_owned()),
        (
            "search",
            match url.query() {
                Some(query) if !query.is_empty() => format!("?{query}"),
                _ => String::new(),
            },
        ),
        (
            "hash",
            match url.fragment() {
                Some(fragment) if !fragment.is_empty() => format!("#{fragment}"),
                _ => String::new(),
            },
        ),
    ];
    compare_fields(expected, &actual)
}

/// Returns the first difference of one domain to ASCII case.
fn check_toascii_case(entry: &Json) -> Option<String> {
    let input = entry.get("input").and_then(Json::as_str)?;
    let expected = entry.get("output")?;
    match (domain_to_ascii(input), expected) {
        (Ok(value), Json::String(text)) if value == *text => None,
        (Err(_), Json::Null) => None,
        (Ok(value), Json::String(text)) => Some(format!("expected `{text}` got `{value}`")),
        (Ok(value), _) => Some(format!("expected failure, got `{value}`")),
        (Err(error), _) => Some(format!("unexpected error: {error}")),
    }
}

/// Returns the first difference of one case, or `None` when it passes.
fn check_case(entry: &Json) -> Option<String> {
    let input = match entry.get("input").and_then(Json::as_str) {
        Some(input) => input,
        None => return Some("malformed case: missing input".to_owned()),
    };
    let base = entry.get("base").and_then(Json::as_str);
    if entry.get("failure").and_then(Json::as_bool) == Some(true) {
        return match Url::parse_with_base(base, input) {
            Ok(url) => Some(format!("expected failure, parsed as `{url}`")),
            Err(_) => None,
        };
    }
    let url = match Url::parse_with_base(base, input) {
        Ok(url) => url,
        Err(error) => return Some(format!("unexpected error: {error}")),
    };
    let actual = [
        ("href", url.as_str().to_owned()),
        ("origin", url.origin().unwrap_or_else(|| "null".to_owned())),
        ("protocol", format!("{}:", url.scheme())),
        ("username", url.username().unwrap_or_default().to_owned()),
        ("password", url.password().unwrap_or_default().to_owned()),
        ("host", host(&url)),
        ("hostname", url.host().unwrap_or_default().to_owned()),
        (
            "port",
            url.port().map(|port| port.to_string()).unwrap_or_default(),
        ),
        ("pathname", url.path().to_owned()),
        (
            "search",
            match url.query() {
                Some(query) if !query.is_empty() => format!("?{query}"),
                _ => String::new(),
            },
        ),
        (
            "hash",
            match url.fragment() {
                Some(fragment) if !fragment.is_empty() => format!("#{fragment}"),
                _ => String::new(),
            },
        ),
    ];
    compare_fields(entry, &actual)
}

/// Returns the first field that differs from the expected object.
fn compare_fields<const N: usize>(entry: &Json, actual: &[(&str, String); N]) -> Option<String> {
    for (field, value) in actual {
        if let Some(expected) = entry.get(field).and_then(Json::as_str) {
            if expected != value {
                return Some(format!("{field}: expected `{expected}` got `{value}`"));
            }
        }
    }
    None
}

/// The host and the port, as the `host` member reports them.
fn host(url: &Url) -> String {
    let mut host = url.host().unwrap_or_default().to_owned();
    if let Some(port) = url.port() {
        host.push(':');
        host.push_str(&port.to_string());
    }
    host
}

#[cfg(test)]
mod tests {
    use super::{RunError, run_suite};
    use std::path::PathBuf;
    use zip_conformance::{ObservedStatus, parse_results};

    const PIN: &str = "1b2c3d4e5f60718293a4b5c6d7e8f90123456789";

    fn temp_suite(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("zip-wpt-url-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("url/resources")).unwrap();
        std::fs::write(
            root.join("url/resources/urltestdata.json"),
            r#"[
              "a comment string",
              {"input": "https://example.test/a", "base": null,
               "href": "https://example.test/a", "origin": "https://example.test",
               "protocol": "https:", "username": "", "password": "",
               "host": "example.test", "hostname": "example.test", "port": "",
               "pathname": "/a", "search": "", "hash": ""},
              {"input": "../c", "base": "https://example.test/a/b",
               "href": "https://example.test/c", "origin": "https://example.test",
               "protocol": "https:", "username": "", "password": "",
               "host": "example.test", "hostname": "example.test", "port": "",
               "pathname": "/c", "search": "", "hash": ""},
              {"input": "https://example.test/a", "base": null,
               "href": "https://example.test/wrong"},
              {"input": "http://", "base": null, "failure": true}
            ]"#,
        )
        .unwrap();
        std::fs::write(
            root.join("url/resources/setters_tests.json"),
            r#"{"comment": ["text"], "protocol": [
              {"href": "https://a.test/", "new_value": "http",
               "expected": {"href": "http://a.test/"}}
            ]}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("url/resources/toascii.json"),
            r#"["comment", {"input": "a", "output": "a"}, {"input": "b", "output": "c"}]"#,
        )
        .unwrap();
        std::fs::write(
            root.join("url/resources/percent-encoding.json"),
            r#"[{"input": "a", "output": {"utf-8": "a"}}]"#,
        )
        .unwrap();
        root
    }

    #[test]
    fn runs_all_four_case_files() {
        let suite = temp_suite("run");
        let summary = run_suite(&suite, PIN).unwrap();
        assert_eq!(summary.outcomes.len(), 4);
        assert_eq!(summary.outcomes[0].status, ObservedStatus::Fail);
        assert_eq!(summary.outcomes[0].cases, 4);
        assert_eq!(summary.outcomes[0].failed, 1);
        assert_eq!(summary.outcomes[1].status, ObservedStatus::Fail);
        assert_eq!(summary.outcomes[1].cases, 2);
        assert_eq!(summary.outcomes[1].failed, 1);
        assert_eq!(summary.outcomes[2].status, ObservedStatus::Pass);
        assert_eq!(summary.outcomes[2].cases, 1);
        assert_eq!(summary.outcomes[2].failed, 0);
        assert_eq!(summary.outcomes[3].status, ObservedStatus::Pass);
        assert_eq!(summary.outcomes[3].cases, 1);
        assert_eq!(summary.outcomes[3].failed, 0);
        assert_eq!(summary.cases, 8);
        assert_eq!(summary.passed_cases(), 6);
        assert_eq!(summary.failing_cases, 2);
        assert_eq!(summary.skipped_cases, 0);
        assert_eq!(summary.passed_files(), 2);
        assert_eq!(summary.failed_files(), 2);
        assert_eq!(summary.skipped_files(), 0);
        assert_eq!(summary.failures.len(), 2);
        assert!(summary.failures[0].detail.contains("href"));
        assert!(summary.failures[1].detail.contains("expected"));
        let _ = std::fs::remove_dir_all(suite);
    }

    #[test]
    fn writes_results_that_the_checker_reads() {
        let suite = temp_suite("results");
        let summary = run_suite(&suite, PIN).unwrap();
        let text = summary.results_file();
        let results = parse_results(&text).unwrap();
        assert_eq!(results.revision, PIN);
        assert_eq!(results.observations.len(), 4);
        let _ = std::fs::remove_dir_all(suite);
    }

    #[test]
    fn reports_a_missing_file() {
        let suite = temp_suite("missing");
        std::fs::remove_file(suite.join("url/resources/urltestdata.json")).unwrap();
        assert!(matches!(run_suite(&suite, PIN), Err(RunError::Io { .. })));
        let _ = std::fs::remove_dir_all(suite);
    }
}
