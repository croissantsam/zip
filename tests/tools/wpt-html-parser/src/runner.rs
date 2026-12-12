//! Suite runner over the WPT parser case files.
//!
//! One record is written per `.dat` file, because WPT runs one variant per
//! file. A file passes when every case inside it passes, and it is skipped when
//! no case in it can run yet.

use crate::dat::{parse_dat, Case, Scripting};
use crate::serialize::serialize_document;
use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::{Path, PathBuf};
use zip_conformance::ObservedStatus;
use zip_html::parse_document;

/// Directory that holds the parser cases inside the WPT checkout.
pub const CASE_DIRECTORY: &str = "html/syntax/parsing/resources";

/// The outcome of one `.dat` file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path without the `.dat` suffix.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of cases in the file.
    pub cases: usize,
    /// Number of cases that failed.
    pub failed: usize,
    /// Number of cases that were not run.
    pub skipped: usize,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per case file, in path order.
    pub outcomes: Vec<FileOutcome>,
    /// Number of cases in the run.
    pub cases: usize,
    /// Number of cases that failed.
    pub failing_cases: usize,
    /// Number of cases that were not run.
    pub skipped_cases: usize,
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
    /// The case directory has no `.dat` file, or none matched the filter.
    NoCases {
        /// Directory that was searched.
        directory: PathBuf,
    },
    /// A file or directory could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoCases { directory } => {
                write!(formatter, "no .dat case files in {}", directory.display())
            }
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
        }
    }
}

impl Error for RunError {}

/// Runs every case file of a WPT checkout.
///
/// `revision` is written to the results file. `filter` keeps only the files
/// whose name contains it, which a pull request uses for a fast subset.
pub fn run_suite(
    suite: &Path,
    filter: Option<&str>,
    revision: &str,
) -> Result<RunSummary, RunError> {
    let directory = suite.join(CASE_DIRECTORY);
    let entries = std::fs::read_dir(&directory).map_err(|error| RunError::Io {
        path: directory.clone(),
        message: error.to_string(),
    })?;

    let mut paths = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| RunError::Io {
            path: directory.clone(),
            message: error.to_string(),
        })?;
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) != Some("dat") {
            continue;
        }
        let keep = match (filter, path.file_stem().and_then(|stem| stem.to_str())) {
            (None, _) => true,
            (Some(filter), Some(stem)) => stem.contains(filter),
            (Some(_), None) => false,
        };
        if keep {
            paths.push(path);
        }
    }
    paths.sort();
    if paths.is_empty() {
        return Err(RunError::NoCases { directory });
    }

    let mut outcomes = Vec::with_capacity(paths.len());
    let mut cases = 0;
    let mut failing_cases = 0;
    let mut skipped_cases = 0;

    for path in &paths {
        let text = std::fs::read_to_string(path).map_err(|error| RunError::Io {
            path: path.clone(),
            message: error.to_string(),
        })?;
        let parsed = parse_dat(&text);
        let mut failed = 0;
        let mut skipped = 0;
        for case in &parsed {
            match run_case(case) {
                CaseOutcome::Pass => {}
                CaseOutcome::Fail => failed += 1,
                CaseOutcome::Skip => skipped += 1,
            }
        }
        let status = if failed > 0 {
            ObservedStatus::Fail
        } else if skipped == parsed.len() {
            ObservedStatus::Skip
        } else {
            ObservedStatus::Pass
        };
        let stem = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("case");
        outcomes.push(FileOutcome {
            path: format!("{CASE_DIRECTORY}/{stem}"),
            status,
            cases: parsed.len(),
            failed,
            skipped,
        });
        cases += parsed.len();
        failing_cases += failed;
        skipped_cases += skipped;
    }

    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
        cases,
        failing_cases,
        skipped_cases,
    })
}

enum CaseOutcome {
    Pass,
    Fail,
    Skip,
}

fn run_case(case: &Case) -> CaseOutcome {
    // Fragment parsing and the scripting flag are not implemented yet, so a
    // case that needs either cannot be judged.
    if case.fragment.is_some() || case.scripting == Scripting::On {
        return CaseOutcome::Skip;
    }
    let document = parse_document(&case.data);
    // WPT compares the dump, which starts with the `#document` marker, against
    // the `#document` section prefixed with that marker.
    let expected = format!("#document\n{}", case.document);
    if serialize_document(&document) == expected {
        CaseOutcome::Pass
    } else {
        CaseOutcome::Fail
    }
}

#[cfg(test)]
mod tests {
    use super::{run_suite, RunError, CASE_DIRECTORY};
    use std::path::PathBuf;
    use zip_conformance::{parse_results, ObservedStatus};

    const PIN: &str = "1b2c3d4e5f60718293a4b5c6d7e8f90123456789";

    const PASSING: &str = "#data\n<p>One<p>Two\n#document\n| <html>\n|   <head>\n|   <body>\n\
                           |     <p>\n|       \"One\"\n|     <p>\n|       \"Two\"\n";

    const FAILING: &str = "#data\n<p>One<p>Two\n#document\n| <html>\n|   <body>\n|     <p>\n";

    const FRAGMENT: &str = "#data\n<b>\n#document-fragment\ndiv\n#document\n| <b>\n";

    fn suite(name: &str) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("zip-wpt-html-parser-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let directory = root.join(CASE_DIRECTORY);
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::write(directory.join("ok.dat"), PASSING).unwrap();
        std::fs::write(directory.join("bad.dat"), FAILING).unwrap();
        std::fs::write(directory.join("fragment.dat"), FRAGMENT).unwrap();
        root
    }

    #[test]
    fn records_one_outcome_per_file() {
        let root = suite("all");
        let summary = run_suite(&root, None, PIN).unwrap();
        assert_eq!(summary.outcomes.len(), 3);
        assert_eq!(summary.cases, 3);
        assert_eq!(summary.passed_files(), 1);
        assert_eq!(summary.failed_files(), 1);
        assert_eq!(summary.skipped_cases, 1);

        let fragment = summary
            .outcomes
            .iter()
            .find(|outcome| outcome.path.ends_with("fragment"))
            .unwrap();
        assert_eq!(fragment.status, ObservedStatus::Skip);
        assert_eq!(fragment.skipped, 1);
    }

    #[test]
    fn results_file_round_trips_through_the_checker() {
        let root = suite("results");
        let summary = run_suite(&root, None, PIN).unwrap();
        let results = parse_results(&summary.results_file()).unwrap();
        assert_eq!(results.suite, "wpt");
        assert_eq!(results.revision, PIN);
        assert_eq!(results.observations.len(), 3);
        assert!(results
            .observations
            .iter()
            .any(|observation| observation.path.ends_with("bad")
                && observation.status == ObservedStatus::Fail));
    }

    #[test]
    fn filter_selects_a_subset() {
        let root = suite("filter");
        let summary = run_suite(&root, Some("ok"), PIN).unwrap();
        assert_eq!(summary.outcomes.len(), 1);
        assert_eq!(summary.outcomes[0].status, ObservedStatus::Pass);
    }

    #[test]
    fn reports_a_missing_case_directory() {
        let root =
            std::env::temp_dir().join(format!("zip-wpt-html-parser-{}-empty", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join(CASE_DIRECTORY)).unwrap();
        let error = run_suite(&root, None, PIN).unwrap_err();
        assert!(matches!(error, RunError::NoCases { .. }));

        let missing = std::env::temp_dir().join("zip-wpt-html-parser-missing-suite");
        let error = run_suite(&missing, None, PIN).unwrap_err();
        assert!(matches!(error, RunError::Io { .. }));
    }
}
