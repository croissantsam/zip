//! Suite run results.
//!
//! A results file is what a suite runner writes after one run. It pins the same
//! suite revision as the expectation file it is compared with, so a silent
//! suite update cannot weaken the comparison.
//!
//! ```text
//! # zip-conformance results v1
//! suite wpt
//! revision 8f2a1c0d9e4b3a2f1c0d9e4b3a2f1c0d9e4b3a2f
//! pass html/syntax/parsing/ok.html
//! fail html/syntax/parsing/x.html
//! skip css/selectors/has.html runner does not support selectors yet
//! ```

use crate::format::{FormatError, is_relative_path, is_revision, is_suite_name, take_token};
use std::collections::{HashMap, HashSet};

/// The outcome of one test in a suite run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ObservedStatus {
    /// The test ran and passed.
    Pass,
    /// The test ran and failed.
    Fail,
    /// The runner did not run the test.
    Skip,
}

/// One test outcome from a suite run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Observation {
    /// Suite-relative test path.
    pub path: String,
    /// Observed outcome.
    pub status: ObservedStatus,
}

/// A parsed results file with its suite pin.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResultFile {
    /// Suite name, such as `wpt` or `test262`.
    pub suite: String,
    /// Pinned upstream commit of the suite that was run.
    pub revision: String,
    /// Observed outcomes in file order.
    pub observations: Vec<Observation>,
}

/// Parses one results file.
pub fn parse_results(text: &str) -> Result<ResultFile, FormatError> {
    let mut suite: Option<String> = None;
    let mut revision: Option<String> = None;
    let mut observations = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();

    for (index, raw) in text.lines().enumerate() {
        let line = index + 1;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let (directive, rest) = take_token(trimmed);
        let Some(directive) = directive else {
            continue;
        };
        match directive {
            "suite" => {
                if suite.is_some() {
                    return Err(FormatError::DuplicateDirective {
                        line,
                        directive: "suite",
                    });
                }
                let (value, rest) = take_token(rest);
                let value = value.ok_or(FormatError::MissingField {
                    line,
                    field: "suite name",
                })?;
                if !is_suite_name(value) {
                    return Err(FormatError::InvalidSuite(value.to_owned()));
                }
                if !rest.trim().is_empty() {
                    return Err(FormatError::TrailingText { line });
                }
                suite = Some(value.to_owned());
            }
            "revision" => {
                if revision.is_some() {
                    return Err(FormatError::DuplicateDirective {
                        line,
                        directive: "revision",
                    });
                }
                let (value, rest) = take_token(rest);
                let value = value.ok_or(FormatError::MissingField {
                    line,
                    field: "revision",
                })?;
                if !is_revision(value) {
                    return Err(FormatError::InvalidRevision(value.to_owned()));
                }
                if !rest.trim().is_empty() {
                    return Err(FormatError::TrailingText { line });
                }
                revision = Some(value.to_owned());
            }
            "pass" | "fail" | "skip" => {
                let (path, rest) = take_token(rest);
                let path = path.ok_or(FormatError::MissingField {
                    line,
                    field: "path",
                })?;
                if !is_relative_path(path) {
                    return Err(FormatError::InvalidPath {
                        line,
                        path: path.to_owned(),
                    });
                }
                if directive != "skip" && !rest.trim().is_empty() {
                    return Err(FormatError::TrailingText { line });
                }
                if !seen.insert(path) {
                    return Err(FormatError::DuplicatePath {
                        line,
                        path: path.to_owned(),
                    });
                }
                observations.push(Observation {
                    path: path.to_owned(),
                    status: match directive {
                        "pass" => ObservedStatus::Pass,
                        "fail" => ObservedStatus::Fail,
                        _ => ObservedStatus::Skip,
                    },
                });
            }
            _ => {
                return Err(FormatError::UnknownDirective {
                    line,
                    directive: directive.to_owned(),
                });
            }
        }
    }

    let suite = suite.ok_or(FormatError::MissingSuite)?;
    let revision = revision.ok_or(FormatError::MissingRevision)?;
    Ok(ResultFile {
        suite,
        revision,
        observations,
    })
}

impl ResultFile {
    /// Builds a path to outcome map for comparison.
    pub(crate) fn status_map(&self) -> HashMap<&str, ObservedStatus> {
        self.observations
            .iter()
            .map(|observation| (observation.path.as_str(), observation.status))
            .collect()
    }
}
