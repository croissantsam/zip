//! Comparison of a suite run against its versioned expectations.
//!
//! The rules come from the test infrastructure policy: an unexpected failure
//! fails the run, an unexpected pass is reported, a recorded skip is matched
//! only when the runner really skipped the test, and a recorded failure without
//! a result fails only a complete run. A fast pull request subset is therefore
//! not penalized for the tests it leaves out, while the nightly full run is.

use crate::expectations::{ExpectationFile, ExpectedStatus};
use crate::results::{ObservedStatus, ResultFile};
use std::error::Error;
use std::fmt;

/// A run and its expectations that cannot be compared.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum CompareError {
    /// The results come from a different suite than the expectations.
    SuiteMismatch {
        /// Suite named by the expectation file.
        expected: String,
        /// Suite named by the results file.
        observed: String,
    },
    /// The results come from a different suite revision than the expectations.
    RevisionMismatch {
        /// Pinned revision in the expectation file.
        expected: String,
        /// Revision in the results file.
        observed: String,
    },
}

impl fmt::Display for CompareError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::SuiteMismatch { expected, observed } => write!(
                formatter,
                "suite mismatch: expectations name {expected}, results name {observed}"
            ),
            Self::RevisionMismatch { expected, observed } => write!(
                formatter,
                "revision mismatch: expectations pin {expected}, results pin {observed}"
            ),
        }
    }
}

impl Error for CompareError {}

/// The outcome of comparing one run with one expectation file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Comparison {
    /// Expected outcomes that matched the run.
    pub matched: usize,
    /// Tests that failed without an expectation. These fail the run.
    pub unexpected_failures: Vec<String>,
    /// Tests that passed although they are recorded as failures.
    pub unexpected_passes: Vec<String>,
    /// Recorded expectations with no result in this run.
    pub not_run: Vec<String>,
    /// Recorded failures that the runner skipped instead of running them.
    pub skipped_by_runner: usize,
    /// Recorded skips that the runner executed, so the entry is stale.
    pub stale_skips: usize,
    /// Whether the run was expected to cover every expectation.
    pub complete: bool,
}

impl Comparison {
    /// Reports whether the run fails the conformance check.
    #[must_use]
    pub fn failed(&self) -> bool {
        !self.unexpected_failures.is_empty() || (self.complete && !self.not_run.is_empty())
    }
}

/// Compares one run with one expectation file.
///
/// Set `complete` for a full suite run. A complete run must produce a result for
/// every recorded expectation.
pub fn compare(
    expected: &ExpectationFile,
    observed: &ResultFile,
    complete: bool,
) -> Result<Comparison, CompareError> {
    if expected.suite != observed.suite {
        return Err(CompareError::SuiteMismatch {
            expected: expected.suite.clone(),
            observed: observed.suite.clone(),
        });
    }
    if expected.revision != observed.revision {
        return Err(CompareError::RevisionMismatch {
            expected: expected.revision.clone(),
            observed: observed.revision.clone(),
        });
    }

    let statuses = observed.status_map();
    let mut matched = 0;
    let mut unexpected_passes = Vec::new();
    let mut not_run = Vec::new();
    let mut skipped_by_runner = 0;
    let mut stale_skips = 0;

    for expectation in &expected.entries {
        let path = expectation.path.as_str();
        match (expectation.status, statuses.get(path)) {
            (ExpectedStatus::Fail, Some(ObservedStatus::Fail))
            | (ExpectedStatus::Skip, Some(ObservedStatus::Skip)) => matched += 1,
            (ExpectedStatus::Fail, Some(ObservedStatus::Pass)) => {
                unexpected_passes.push(expectation.path.clone());
            }
            (ExpectedStatus::Fail, Some(ObservedStatus::Skip)) => skipped_by_runner += 1,
            (ExpectedStatus::Skip, Some(_)) => stale_skips += 1,
            (_, None) => not_run.push(expectation.path.clone()),
        }
    }

    let unexpected_failures = observed
        .observations
        .iter()
        .filter(|observation| observation.status == ObservedStatus::Fail)
        .filter(|observation| {
            !expected
                .entries
                .iter()
                .any(|expectation| expectation.path == observation.path)
        })
        .map(|observation| observation.path.clone())
        .collect();

    Ok(Comparison {
        matched,
        unexpected_failures,
        unexpected_passes,
        not_run,
        skipped_by_runner,
        stale_skips,
        complete,
    })
}

#[cfg(test)]
mod tests {
    use super::{compare, CompareError, Comparison};
    use crate::expectations::{parse_expectations, Expectation, ExpectationFile, ExpectedStatus};
    use crate::results::{parse_results, Observation, ObservedStatus, ResultFile};

    const PIN: &str = "8f2a1c0d9e4b3a2f1c0d9e4b3a2f1c0d9e4b3a2f";

    fn expectations() -> ExpectationFile {
        ExpectationFile {
            suite: "wpt".to_owned(),
            revision: PIN.to_owned(),
            entries: vec![
                Expectation {
                    path: "html/a.html".to_owned(),
                    status: ExpectedStatus::Fail,
                    owner: "@html".to_owned(),
                    reason: "known".to_owned(),
                },
                Expectation {
                    path: "css/b.html".to_owned(),
                    status: ExpectedStatus::Skip,
                    owner: "@css".to_owned(),
                    reason: "not run".to_owned(),
                },
            ],
        }
    }

    fn results(entries: &[(&str, ObservedStatus)]) -> ResultFile {
        ResultFile {
            suite: "wpt".to_owned(),
            revision: PIN.to_owned(),
            observations: entries
                .iter()
                .map(|(path, status)| Observation {
                    path: (*path).to_owned(),
                    status: *status,
                })
                .collect(),
        }
    }

    fn empty() -> (ExpectationFile, ResultFile) {
        (
            ExpectationFile {
                suite: "wpt".to_owned(),
                revision: PIN.to_owned(),
                entries: Vec::new(),
            },
            results(&[]),
        )
    }

    #[test]
    fn matched_known_failure_and_recorded_skip_pass() {
        let comparison = compare(
            &expectations(),
            &results(&[
                ("html/a.html", ObservedStatus::Fail),
                ("css/b.html", ObservedStatus::Skip),
            ]),
            true,
        )
        .unwrap();
        assert_eq!(comparison.matched, 2);
        assert!(!comparison.failed());
    }

    #[test]
    fn unexpected_failure_fails_the_run() {
        let comparison = compare(
            &expectations(),
            &results(&[
                ("html/a.html", ObservedStatus::Fail),
                ("css/b.html", ObservedStatus::Skip),
                ("html/c.html", ObservedStatus::Fail),
            ]),
            false,
        )
        .unwrap();
        assert_eq!(comparison.unexpected_failures, ["html/c.html"]);
        assert!(comparison.failed());
    }

    #[test]
    fn unexpected_pass_is_reported_but_does_not_fail() {
        let comparison = compare(
            &expectations(),
            &results(&[
                ("html/a.html", ObservedStatus::Pass),
                ("css/b.html", ObservedStatus::Skip),
            ]),
            true,
        )
        .unwrap();
        assert_eq!(comparison.unexpected_passes, ["html/a.html"]);
        assert!(!comparison.failed());
    }

    #[test]
    fn missing_results_fail_only_a_complete_run() {
        let (expected, observed) = empty();
        let partial = compare(
            &ExpectationFile {
                entries: vec![Expectation {
                    path: "html/a.html".to_owned(),
                    status: ExpectedStatus::Fail,
                    owner: "@html".to_owned(),
                    reason: "known".to_owned(),
                }],
                ..expected.clone()
            },
            &observed,
            false,
        )
        .unwrap();
        assert_eq!(partial.not_run, ["html/a.html"]);
        assert!(!partial.failed());

        let full = compare(&expected, &observed, true).unwrap();
        assert!(full.not_run.is_empty());
        assert!(!full.failed());
    }

    #[test]
    fn recorded_skip_that_ran_is_counted() {
        let comparison = compare(
            &expectations(),
            &results(&[
                ("html/a.html", ObservedStatus::Fail),
                ("css/b.html", ObservedStatus::Pass),
            ]),
            true,
        )
        .unwrap();
        assert_eq!(comparison.stale_skips, 1);
        assert_eq!(comparison.matched, 1);
        assert!(!comparison.failed());
    }

    #[test]
    fn suite_and_revision_pins_must_match() {
        let expected = expectations();
        let mut observed = results(&[]);
        observed.suite = "test262".to_owned();
        assert!(matches!(
            compare(&expected, &observed, false),
            Err(CompareError::SuiteMismatch { .. })
        ));
        let mut observed = results(&[]);
        observed.revision = "0".repeat(40);
        assert!(matches!(
            compare(&expected, &observed, false),
            Err(CompareError::RevisionMismatch { .. })
        ));
    }

    #[test]
    fn parses_end_to_end_files() {
        let expected = parse_expectations(&format!(
            "suite wpt\nrevision {PIN}\nfail html/a.html @html known\n"
        ))
        .unwrap();
        let observed = parse_results(&format!(
            "suite wpt\nrevision {PIN}\npass html/a.html\nfail html/b.html\n"
        ))
        .unwrap();
        let comparison: Comparison = compare(&expected, &observed, true).unwrap();
        assert_eq!(comparison.unexpected_passes, ["html/a.html"]);
        assert_eq!(comparison.unexpected_failures, ["html/b.html"]);
        assert!(comparison.failed());
    }
}
