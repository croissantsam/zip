//! Suite runner over the WPT `conformance-checkers` documents.
//!
//! The pass rules follow the reference conformance-checker runner:
//!
//! - A valid file must report no error and no warning.
//! - A file whose path contains `novalid` must report an error, and the first
//!   error must match its `messages.json` text when it has one.
//! - A file whose path contains `haswarn` must report no error, and its first
//!   warning must match its `messages.json` text.
//! - A file whose path contains `hasinfo` must report an info message that
//!   matches its `messages.json` text.
//!
//! Messages are compared after every Unicode category C character becomes `?`,
//! as the reference runner does.

use crate::json::{Json, parse as parse_json};
use markup_validator::{Report, Severity, check_html, check_xhtml};
use std::collections::HashMap;
use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::{Path, PathBuf};
use zip_conformance::ObservedStatus;

/// Directory that holds the conformance-checker files inside the suite.
pub const AREA_DIRECTORY: &str = "conformance-checkers";

/// Rule families that the `markup-validator` brick implements today.
///
/// A file outside these families is a skip, so a checker that runs no rule
/// cannot pass the valid files of the suite.
pub const ENABLED_FAMILIES: &[&str] = &[
    "html-aria",
    "html-aria/_",
    "html-aria/_functional/tree",
    "html-aria/accessible-name-input",
    "html-aria/accessible-name-updates",
    "html-aria/aria-describedby",
    "html-aria/author-requirements",
    "html-aria/button-pressed",
    "html-aria/combobox-autocomplete-list",
    "html-aria/host-language",
    "html-aria/live-events",
    "html-aria/mixed-value",
    "html-aria/name-computation-general",
    "html-aria/name-computation-img",
    "html-aria/name-computation-input",
    "html-aria/namefromauthor-requ",
    "html-aria/presentation-role",
    "html-aria/presentational-children",
    "html-aria/properties-global-norole",
    "html-aria/relevant-state",
    "html-aria/roles-plain-concrete",
    "html-aria/roles-properties-global",
    "html-aria/roles-properties-required",
    "html-aria/roles-properties-required-inherited",
    "html-aria/roles-properties-supported",
    "html-aria/roles-properties-supported-inherited",
    "html-aria/selected-state",
    "html-aria/setsize-posinset-level",
    "html-aria/stability-of-dom",
    "html-aria/testcases-multiselectable",
    "html-rdfa",
    "html-rdfalite",
    "html-svg",
    "html/attributes/accesskey",
    "html/attributes/data",
    "html/attributes/lang",
    "html/attributes/role",
    "html/attributes/spellcheck",
    "html/elements/a",
    "html/elements/a/href",
    "html/elements/abbr",
    "html/elements/address",
    "html/elements/area",
    "html/elements/area/href",
    "html/elements/audio",
    "html/elements/audio/src",
    "html/elements/base",
    "html/elements/base/href",
    "html/elements/bdo",
    "html/elements/blockquote",
    "html/elements/blockquote/cite",
    "html/elements/br",
    "html/elements/button",
    "html/elements/button/formaction",
    "html/elements/canvas",
    "html/elements/cite",
    "html/elements/code",
    "html/elements/dd",
    "html/elements/del",
    "html/elements/del/cite",
    "html/elements/dfn",
    "html/elements/dialog",
    "html/elements/div",
    "html/elements/dl",
    "html/elements/em",
    "html/elements/embed",
    "html/elements/embed/src",
    "html/elements/footer",
    "html/elements/form",
    "html/elements/form/action",
    "html/elements/h1",
    "html/elements/h2",
    "html/elements/h3",
    "html/elements/h4",
    "html/elements/h5",
    "html/elements/h6",
    "html/elements/header",
    "html/elements/hr",
    "html/elements/i",
    "html/elements/iframe",
    "html/elements/iframe/src",
    "html/elements/img",
    "html/elements/img/src",
    "html/elements/input",
    "html/elements/input/type-image-formaction",
    "html/elements/input/type-image-src",
    "html/elements/input/type-submit-formaction",
    "html/elements/input/type-url-value",
    "html/elements/ins",
    "html/elements/ins/cite",
    "html/elements/kbd",
    "html/elements/keygen",
    "html/elements/label",
    "html/elements/link",
    "html/elements/link/href",
    "html/elements/map",
    "html/elements/mark",
    "html/elements/meta",
    "html/elements/noscript",
    "html/elements/object",
    "html/elements/object/data",
    "html/elements/ol",
    "html/elements/option",
    "html/elements/p",
    "html/elements/param",
    "html/elements/picture",
    "html/elements/pre",
    "html/elements/q",
    "html/elements/q/cite",
    "html/elements/ruby",
    "html/elements/s",
    "html/elements/samp",
    "html/elements/script",
    "html/elements/script/src",
    "html/elements/small",
    "html/elements/source",
    "html/elements/source/src",
    "html/elements/span",
    "html/elements/strong",
    "html/elements/style",
    "html/elements/sub",
    "html/elements/sup",
    "html/elements/table",
    "html/elements/table/integrity",
    "html/elements/time",
    "html/elements/title",
    "html/elements/track",
    "html/elements/track/src",
    "html/elements/u",
    "html/elements/ul",
    "html/elements/var",
    "html/elements/video",
    "html/elements/video/poster",
    "html/elements/video/src",
    "html/media-queries",
    "html/microdata",
    "html/microdata/itemid",
    "html/microdata/itemtype",
    "html/mime-types",
    "html/obsolete",
    "html/other",
    "html/parser",
    "select",
    "textarea",
    "xhtml/attributes/accesskey",
    "xhtml/attributes/data",
    "xhtml/attributes/spellcheck",
    "xhtml/elements/a",
    "xhtml/elements/address",
    "xhtml/elements/base",
    "xhtml/elements/blockquote",
    "xhtml/elements/code",
    "xhtml/elements/del",
    "xhtml/elements/dialog",
    "xhtml/elements/dl",
    "xhtml/elements/em",
    "xhtml/elements/embed",
    "xhtml/elements/figure",
    "xhtml/elements/footer",
    "xhtml/elements/header",
    "xhtml/elements/iframe",
    "xhtml/elements/img",
    "xhtml/elements/input",
    "xhtml/elements/ins",
    "xhtml/elements/keygen",
    "xhtml/elements/link",
    "xhtml/elements/map",
    "xhtml/elements/mark",
    "xhtml/elements/menu",
    "xhtml/elements/meter",
    "xhtml/elements/object",
    "xhtml/elements/ol",
    "xhtml/elements/p",
    "xhtml/elements/pre",
    "xhtml/elements/progress",
    "xhtml/elements/q",
    "xhtml/elements/ruby",
    "xhtml/elements/samp",
    "xhtml/elements/script",
    "xhtml/elements/span",
    "xhtml/elements/strong",
    "xhtml/elements/table",
    "xhtml/elements/time",
    "xhtml/elements/ul",
    "xhtml/other",
];

/// The outcome of one document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path, from the WPT root.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Why the file was skipped or failed, when it did.
    pub detail: Option<String>,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per file, in path order.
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

    /// Builds one line per file with its detail.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = status_name(outcome.status);
            let detail = outcome.detail.as_deref().unwrap_or("ok");
            let _ = writeln!(text, "{status} {}: {detail}", outcome.path);
        }
        text
    }

    /// Builds one line per failed file.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            if outcome.status == ObservedStatus::Fail {
                let detail = outcome.detail.as_deref().unwrap_or("no detail");
                let _ = writeln!(text, "fail {}: {detail}", outcome.path);
            }
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        text.push_str("suite wpt\n");
        let _ = writeln!(text, "revision {}", self.revision);
        for outcome in &self.outcomes {
            match (outcome.status, &outcome.detail) {
                (ObservedStatus::Skip, Some(detail)) => {
                    let _ = writeln!(text, "skip {} {}", outcome.path, one_line(detail));
                }
                _ => {
                    let _ = writeln!(text, "{} {}", status_name(outcome.status), outcome.path);
                }
            }
        }
        text
    }
}

/// A run that could not start or finish.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// A directory or file could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// `messages.json` is not the expected object of strings.
    Format {
        /// Path that failed.
        path: PathBuf,
        /// What the reader expected.
        message: String,
    },
    /// No checkable file matched the filter.
    NoFiles {
        /// Directory that was searched.
        directory: PathBuf,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Format { path, message } => {
                write!(formatter, "{}: {message}", path.display())
            }
            Self::NoFiles { directory } => {
                write!(
                    formatter,
                    "no conformance-checker file in {}",
                    directory.display()
                )
            }
        }
    }
}

impl Error for RunError {}

/// Runs every checkable file below `suite/conformance-checkers`.
///
/// `revision` is written to the results file. `filter` keeps only the paths
/// that contain it, on the suite-relative path.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the area or a file cannot be read,
/// [`RunError::Format`] when `messages.json` is malformed, and
/// [`RunError::NoFiles`] when no file matched.
pub fn run_suite(
    suite: &Path,
    revision: &str,
    filter: Option<&str>,
) -> Result<RunSummary, RunError> {
    let area_root = suite.join(AREA_DIRECTORY);
    if !area_root.is_dir() {
        return Err(RunError::Io {
            path: area_root,
            message: "the directory does not exist".to_owned(),
        });
    }
    let messages = load_messages(&area_root.join("messages.json"))?;
    let mut files = Vec::new();
    discover(&area_root, &area_root, &mut files)?;
    files.sort();
    if let Some(filter) = filter {
        files.retain(|rel| format!("{AREA_DIRECTORY}/{rel}").contains(filter));
    }
    if files.is_empty() {
        return Err(RunError::NoFiles {
            directory: area_root,
        });
    }
    let mut outcomes = Vec::with_capacity(files.len());
    for rel in &files {
        let suite_path = format!("{AREA_DIRECTORY}/{rel}");
        let outcome = run_file(&area_root, rel, &suite_path, &messages);
        eprintln!(
            "runner: {} {}: {}",
            status_name(outcome.status),
            outcome.path,
            outcome.detail.as_deref().unwrap_or("ok")
        );
        outcomes.push(outcome);
    }
    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
    })
}

/// Runs one file or records why it is skipped.
fn run_file(
    area_root: &Path,
    rel: &str,
    suite_path: &str,
    messages: &HashMap<String, String>,
) -> FileOutcome {
    if !rel.contains('/') {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("not a test: the upstream runner checks directories only".to_owned()),
        );
    }
    if rel.starts_with("html-its/") {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("ignored by the upstream runner".to_owned()),
        );
    }
    let family = family_of(area_root, rel);
    if !ENABLED_FAMILIES.contains(&family.as_str()) {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("rule family not implemented".to_owned()),
        );
    }
    let source = match std::fs::read_to_string(area_root.join(rel)) {
        Ok(source) => source,
        Err(error) => {
            return outcome(
                suite_path,
                ObservedStatus::Fail,
                Some(format!("cannot read the file: {error}")),
            );
        }
    };
    let report = if rel.starts_with("xhtml/") {
        check_xhtml(&source)
    } else {
        check_html(&source)
    };
    match judge(rel, &report, messages.get(rel).map(String::as_str)) {
        Ok(()) => outcome(suite_path, ObservedStatus::Pass, None),
        Err(reason) => outcome(suite_path, ObservedStatus::Fail, Some(reason)),
    }
}

/// The kind of expectation that a file path declares.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Valid,
    Invalid,
    HasWarn,
    HasInfo,
}

/// Reads the expectation kind of a suite-relative path.
fn kind_of(rel: &str) -> Kind {
    if rel.contains("novalid") {
        Kind::Invalid
    } else if rel.contains("haswarn") {
        Kind::HasWarn
    } else if rel.contains("hasinfo") {
        Kind::HasInfo
    } else {
        Kind::Valid
    }
}

/// Compares one report with the expectation of its path.
fn judge(rel: &str, report: &Report, expected: Option<&str>) -> Result<(), String> {
    if report.checked_elements == 0 {
        return Err("the checker inspected no element".to_owned());
    }
    if report.checked_attributes == 0 && report.diagnostics.is_empty() {
        return Err("the checker inspected no URL attribute".to_owned());
    }
    match kind_of(rel) {
        Kind::Valid => {
            if let Some(diagnostic) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity != Severity::Info)
            {
                return Err(format!(
                    "unexpected {}: {}",
                    severity_name(diagnostic.severity),
                    diagnostic.message
                ));
            }
            Ok(())
        }
        Kind::Invalid => {
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            else {
                return Err("expected an error but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
        Kind::HasWarn => {
            if let Some(error) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            {
                return Err(format!(
                    "expected a warning but saw an error: {}",
                    error.message
                ));
            }
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Warning)
            else {
                return Err("expected a warning but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
        Kind::HasInfo => {
            if let Some(error) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            {
                return Err(format!(
                    "expected an info message but saw an error: {}",
                    error.message
                ));
            }
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Info)
            else {
                return Err("expected an info message but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
    }
}

/// Compares a reported message with the expected text, when there is one.
fn compare_message(reported: &str, expected: Option<&str>) -> Result<(), String> {
    if let Some(expected) = expected {
        if normalize(reported) != normalize(expected) {
            return Err(format!("expected “{expected}” but saw “{reported}”"));
        }
    }
    Ok(())
}

/// Normalizes a message as the reference runner does.
///
/// Every Unicode category C character becomes `?`. The control characters,
/// the private-use code points and the noncharacters are covered; the
/// remaining unassigned code points are not, because the crate has no Unicode
/// table.
fn normalize(text: &str) -> String {
    let text = swap_datetime_parts(text);
    text.chars()
        .map(|c| if is_category_c(c) { '?' } else { c })
        .collect()
}

/// Swaps the timezone and date parts of an `ins` or `del` datetime message,
/// as the reference runner does for a Java ordering difference.
fn swap_datetime_parts(text: &str) -> String {
    const ZONE: &str = "Bad datetime with timezone: ";
    const DATE: &str = " Bad date: ";
    let Some(zone_at) = text.find(ZONE) else {
        return text.to_owned();
    };
    let Some(date_rel) = text[zone_at..].rfind(DATE) else {
        return text.to_owned();
    };
    let date_at = zone_at + date_rel;
    let zone = &text[zone_at..date_at];
    let date = &text[date_at + 1..];
    format!("{}{} {}", &text[..zone_at], date, zone)
}

/// Returns true for control, private-use and noncharacter code points.
fn is_category_c(c: char) -> bool {
    let cp = u32::from(c);
    c.is_control()
        || (0xE000..=0xF8FF).contains(&cp)
        || (0xF0000..=0xFFFFD).contains(&cp)
        || (0x100000..=0x10FFFD).contains(&cp)
        || (0xFDD0..=0xFDEF).contains(&cp)
        || (cp >= 0xFFFE && (cp & 0xFFFE) == 0xFFFE)
}

/// Builds a file outcome.
fn outcome(path: &str, status: ObservedStatus, detail: Option<String>) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status,
        detail: detail.map(|text| one_line(&text)),
    }
}

/// Returns the name of a status.
fn status_name(status: ObservedStatus) -> &'static str {
    match status {
        ObservedStatus::Pass => "pass",
        ObservedStatus::Fail => "fail",
        ObservedStatus::Skip => "skip",
    }
}

/// Returns the name of a severity.
fn severity_name(severity: Severity) -> &'static str {
    match severity {
        Severity::Error => "error",
        Severity::Warning => "warning",
        Severity::Info => "info",
    }
}

/// Returns `text` as one short line.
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

/// The rule family of one file path.
///
/// A file in a subdirectory belongs to that directory. A file named after a
/// sibling directory, such as `html/elements/a/href-isvalid.html`, belongs to
/// that sibling directory.
fn family_of(area_root: &Path, rel: &str) -> String {
    let (dir, name) = rel.rsplit_once('/').unwrap_or(("", rel));
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let base = ["-isvalid", "-novalid", "-haswarn", "-hasinfo"]
        .iter()
        .find_map(|suffix| stem.strip_suffix(suffix))
        .unwrap_or(stem);
    let candidate = if dir.is_empty() {
        base.to_owned()
    } else {
        format!("{dir}/{base}")
    };
    if !base.is_empty() && area_root.join(&candidate).is_dir() {
        return candidate;
    }
    if !base.is_empty() {
        let directory = area_root.join(dir);
        let mut best: Option<String> = None;
        if let Ok(entries) = std::fs::read_dir(&directory) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                    continue;
                };
                let matches = base
                    .strip_prefix(name)
                    .is_some_and(|rest| rest.starts_with('-'));
                if matches
                    && best
                        .as_deref()
                        .is_none_or(|current| name.len() > current.len())
                {
                    best = Some(name.to_owned());
                }
            }
        }
        if let Some(name) = best {
            return format!("{dir}/{name}");
        }
    }
    dir.to_owned()
}

/// Collects the checkable files under `area_root` as area-relative paths.
///
/// The reference runner checks `.html`, `.htm`, `.xhtml` and `.xht` files.
fn discover(area_root: &Path, directory: &Path, out: &mut Vec<String>) -> Result<(), RunError> {
    let entries = std::fs::read_dir(directory).map_err(|error| RunError::Io {
        path: directory.to_path_buf(),
        message: error.to_string(),
    })?;
    for entry in entries {
        let entry = entry.map_err(|error| RunError::Io {
            path: directory.to_path_buf(),
            message: error.to_string(),
        })?;
        let path = entry.path();
        if path.is_dir() {
            discover(area_root, &path, out)?;
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let checkable = [".html", ".htm", ".xhtml", ".xht"]
            .iter()
            .any(|extension| name.ends_with(extension));
        if !checkable {
            continue;
        }
        let relative = path.strip_prefix(area_root).map_err(|_| RunError::Io {
            path: path.clone(),
            message: "the file is outside the area".to_owned(),
        })?;
        let rel = relative
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        out.push(rel);
    }
    Ok(())
}

/// Reads `messages.json` into a path to message map.
fn load_messages(path: &Path) -> Result<HashMap<String, String>, RunError> {
    let text = std::fs::read_to_string(path).map_err(|error| RunError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })?;
    let json = parse_json(&text).map_err(|error| RunError::Format {
        path: path.to_path_buf(),
        message: error.to_string(),
    })?;
    let Json::Object(entries) = json else {
        return Err(RunError::Format {
            path: path.to_path_buf(),
            message: "expected an object".to_owned(),
        });
    };
    let mut messages = HashMap::with_capacity(entries.len());
    for (key, value) in entries {
        let Json::String(message) = value else {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: format!("the message of {key} is not a string"),
            });
        };
        messages.insert(key, message);
    }
    Ok(messages)
}
