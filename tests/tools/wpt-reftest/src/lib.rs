//! Native runner for the WPT reftest cases.
//!
//! A reftest is a document with a `<link rel="match">` or a
//! `<link rel="mismatch">` reference. WPT renders both pages and compares their
//! pixels. The HTML parser of the `html5lib-parser` brick reads the markup, so a
//! tag inside a comment or a script is not a link. Zip has no layout and no paint
//! yet, so this runner finds the cases
//! and records every one as a skip with the reason `no-render`. The rendering
//! step and the comparison arrive with the first paint slice, planned in
//! `docs/first-paint-plan.md`.
//!
//! One result is written per case file, which is WPT's own granularity.

use html5lib_parser::{ParseOptions, parse_into};
use std::fmt;
use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

mod tree;

use tree::Probe;

/// Directory under the suite root that holds the reftest scope.
pub const DEFAULT_SCOPE: &str = "css";

/// Reason recorded while the engine cannot render.
pub const NO_RENDER: &str = "1 case not rendered: the engine has no layout or paint yet";

/// Reason recorded when the reference file does not exist.
const NO_REFERENCE: &str = "1 case not rendered: the reference file is missing";

/// The outcome of one reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Both pages rendered and the comparison matched.
    Pass,
    /// Both pages rendered and the comparison failed. The text names the
    /// first difference.
    Fail(String),
    /// The case did not run. The text names the reason.
    Skip(String),
}

/// One discovered reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Case {
    /// Path relative to the suite root, with `/` separators.
    pub path: String,
    /// Reference path relative to the suite root, when the link resolves.
    pub reference: Option<String>,
    /// Outcome of this run.
    pub outcome: Outcome,
}

/// One completed run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Suite pin that the run belongs to.
    pub revision: String,
    /// Cases in path order.
    pub cases: Vec<Case>,
}

/// A run that cannot start or cannot read the suite.
#[derive(Debug)]
#[non_exhaustive]
pub enum RunError {
    /// The scope directory or file does not exist.
    MissingScope(PathBuf),
    /// A directory cannot be read.
    ReadDirectory {
        /// Directory that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
    /// A case file cannot be read.
    ReadFile {
        /// File that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingScope(path) => {
                write!(formatter, "scope does not exist: {}", path.display())
            }
            Self::ReadDirectory { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::ReadFile { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
        }
    }
}

impl std::error::Error for RunError {}

/// Finds the reftests under `filter` and records one result per case file.
///
/// `filter` is a path relative to the suite root, such as `css` or
/// `css/css-color`, and it may name one file. `revision` is copied into the
/// results file.
pub fn run_suite(suite: &Path, revision: &str, filter: &str) -> Result<RunSummary, RunError> {
    let scope = if filter.is_empty() {
        suite.to_path_buf()
    } else {
        suite.join(filter)
    };
    if !scope.exists() {
        return Err(RunError::MissingScope(scope));
    }

    let mut files = Vec::new();
    if scope.is_dir() {
        collect(&scope, &mut files)?;
    } else {
        files.push(scope);
    }
    files.sort();

    let mut cases = Vec::new();
    for file in files {
        let Some(path) = relative_path(suite, &file) else {
            continue;
        };
        let bytes = fs::read(&file).map_err(|source| RunError::ReadFile {
            path: file.clone(),
            source,
        })?;
        let text = String::from_utf8_lossy(&bytes);
        let Some(href) = reftest_href(&text) else {
            continue;
        };
        let reference = resolve(&path, &href).filter(|reference| suite.join(reference).is_file());
        let outcome = match &reference {
            Some(_) => Outcome::Skip(NO_RENDER.to_owned()),
            None => Outcome::Skip(NO_REFERENCE.to_owned()),
        };
        cases.push(Case {
            path,
            reference,
            outcome,
        });
    }

    Ok(RunSummary {
        revision: revision.to_owned(),
        cases,
    })
}

impl RunSummary {
    /// Number of case files that rendered and passed.
    #[must_use]
    pub fn passed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Pass))
            .count()
    }

    /// Number of case files that rendered and failed.
    #[must_use]
    pub fn failed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Fail(_)))
            .count()
    }

    /// Number of case files that did not run.
    #[must_use]
    pub fn skipped_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Skip(_)))
            .count()
    }

    /// One line per case, for `--details`.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(reason) => writeln!(text, "fail {}: {reason}", case.path),
                Outcome::Skip(reason) => {
                    let reference = case.reference.as_deref().unwrap_or("none");
                    writeln!(text, "skip {} -> {reference}: {reason}", case.path)
                }
            };
        }
        text
    }

    /// The results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\nsuite wpt\n");
        let _ = writeln!(text, "revision {}", self.revision);
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(_) => writeln!(text, "fail {}", case.path),
                Outcome::Skip(reason) => writeln!(text, "skip {} {reason}", case.path),
            };
        }
        text
    }
}

/// Returns the reference href of a case, from its first reftest link.
///
/// The brick's parser builds a tree, so only a real `link` element counts: a
/// tag inside a comment, a style or a script is text, and an unknown element
/// such as the `<line>` of one upstream file is not a link.
fn reftest_href(html: &str) -> Option<String> {
    let probe = parse_into(Probe::new(), html, ParseOptions::default());
    for node in probe.elements() {
        if probe.name(node) != Some("link") {
            continue;
        }
        let Some(rel) = probe.attribute(node, "rel") else {
            continue;
        };
        let is_reference = rel.split_ascii_whitespace().any(|token| {
            token.eq_ignore_ascii_case("match") || token.eq_ignore_ascii_case("mismatch")
        });
        if !is_reference {
            continue;
        }
        if let Some(href) = probe.attribute(node, "href") {
            return Some(href.to_owned());
        }
    }
    None
}

/// Resolves a reference href against a case path, without touching the disk.
fn resolve(case_path: &str, href: &str) -> Option<String> {
    let href = href.split(['#', '?']).next()?;
    if href.is_empty() || href.contains("://") {
        return None;
    }
    let joined = match href.strip_prefix('/') {
        Some(absolute) => PathBuf::from(absolute),
        None => Path::new(case_path).parent()?.join(href),
    };
    normalize(&joined)
}

/// Joins path components and removes `.` and `..` segments.
fn normalize(path: &Path) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

/// Returns a path relative to the suite root, with `/` separators.
fn relative_path(root: &Path, path: &Path) -> Option<String> {
    let stripped = path.strip_prefix(root).ok()?;
    normalize(stripped)
}

/// Collects HTML files under a directory, in no particular order.
fn collect(dir: &Path, files: &mut Vec<PathBuf>) -> Result<(), RunError> {
    let entries = fs::read_dir(dir).map_err(|source| RunError::ReadDirectory {
        path: dir.to_path_buf(),
        source,
    })?;
    for entry in entries {
        let entry = entry.map_err(|source| RunError::ReadDirectory {
            path: dir.to_path_buf(),
            source,
        })?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let kind = entry
            .file_type()
            .map_err(|source| RunError::ReadDirectory {
                path: dir.to_path_buf(),
                source,
            })?;
        if kind.is_dir() {
            collect(&path, files)?;
        } else if kind.is_file() && is_html(&name) {
            files.push(path);
        }
    }
    Ok(())
}

/// Reports whether a file name has an HTML extension.
fn is_html(name: &str) -> bool {
    let Some(extension) = name.rsplit_once('.') else {
        return false;
    };
    extension.1.eq_ignore_ascii_case("html") || extension.1.eq_ignore_ascii_case("htm")
}
