//! Versioned expectation files.
//!
//! An expectation file pins the upstream suite revision and lists the tests
//! that are known to fail or that are not run yet. Every entry carries an owner
//! and a reason, so a failing test is never skipped silently.
//!
//! ```text
//! # zip-conformance expectations v1
//! suite wpt
//! revision 8f2a1c0d9e4b3a2f1c0d9e4b3a2f1c0d9e4b3a2f
//! fail html/syntax/parsing/x.html @html adoption agency furthest block
//! skip css/selectors/has.html @css selectors not implemented
//! ```

use crate::format::{
    FormatError, is_owner, is_relative_path, is_revision, is_suite_name, take_token,
};
use std::collections::HashSet;

/// The recorded outcome for one conformance test.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExpectedStatus {
    /// The test runs and is known to fail.
    Fail,
    /// The test is not run, and the reason says why.
    Skip,
}

/// One recorded expectation for a conformance test.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Expectation {
    /// Suite-relative test path, such as `html/syntax/parsing/x.html`.
    pub path: String,
    /// Recorded outcome.
    pub status: ExpectedStatus,
    /// Owner handle responsible for the entry, such as `@html`.
    pub owner: String,
    /// Short reason for the entry.
    pub reason: String,
}

/// A parsed expectation file with its suite pin.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExpectationFile {
    /// Suite name, such as `wpt` or `test262`.
    pub suite: String,
    /// Pinned upstream commit of the suite.
    pub revision: String,
    /// Recorded expectations in file order.
    pub entries: Vec<Expectation>,
}

/// Parses one expectation file.
pub fn parse_expectations(text: &str) -> Result<ExpectationFile, FormatError> {
    let mut suite: Option<String> = None;
    let mut revision: Option<String> = None;
    let mut entries = Vec::new();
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
            "fail" | "skip" => {
                let expectation = parse_entry(line, directive, rest, &mut seen)?;
                entries.push(expectation);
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
    Ok(ExpectationFile {
        suite,
        revision,
        entries,
    })
}

fn parse_entry<'a>(
    line: usize,
    directive: &str,
    rest: &'a str,
    seen: &mut HashSet<&'a str>,
) -> Result<Expectation, FormatError> {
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
    let (owner, rest) = take_token(rest);
    let owner = owner.ok_or(FormatError::MissingField {
        line,
        field: "owner",
    })?;
    if !is_owner(owner) {
        return Err(FormatError::InvalidOwner {
            line,
            owner: owner.to_owned(),
        });
    }
    let reason = rest.trim();
    if reason.is_empty() {
        return Err(FormatError::MissingField {
            line,
            field: "reason",
        });
    }
    if !seen.insert(path) {
        return Err(FormatError::DuplicatePath {
            line,
            path: path.to_owned(),
        });
    }
    let status = if directive == "fail" {
        ExpectedStatus::Fail
    } else {
        ExpectedStatus::Skip
    };
    Ok(Expectation {
        path: path.to_owned(),
        status,
        owner: owner.to_owned(),
        reason: reason.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::{Expectation, ExpectationFile, ExpectedStatus, parse_expectations};
    use crate::format::FormatError;

    const PIN: &str = "8f2a1c0d9e4b3a2f1c0d9e4b3a2f1c0d9e4b3a2f";

    fn header() -> String {
        format!("# zip-conformance expectations v1\nsuite wpt\nrevision {PIN}\n")
    }

    #[test]
    fn parses_header_and_entries() {
        let mut text = header();
        text.push_str("fail html/a.html @html adoption agency furthest block\n");
        text.push_str("skip css/b.html @css selectors not implemented\n");
        let file = parse_expectations(&text).unwrap();
        assert_eq!(
            file,
            ExpectationFile {
                suite: "wpt".to_owned(),
                revision: PIN.to_owned(),
                entries: vec![
                    Expectation {
                        path: "html/a.html".to_owned(),
                        status: ExpectedStatus::Fail,
                        owner: "@html".to_owned(),
                        reason: "adoption agency furthest block".to_owned(),
                    },
                    Expectation {
                        path: "css/b.html".to_owned(),
                        status: ExpectedStatus::Skip,
                        owner: "@css".to_owned(),
                        reason: "selectors not implemented".to_owned(),
                    },
                ],
            }
        );
    }

    #[test]
    fn accepts_comments_blank_lines_and_no_entries() {
        let file = parse_expectations(&header()).unwrap();
        assert!(file.entries.is_empty());
    }

    #[test]
    fn requires_a_suite_and_a_pin() {
        let text = format!("revision {PIN}\n");
        assert_eq!(parse_expectations(&text), Err(FormatError::MissingSuite));
        let text = "suite wpt\n";
        assert_eq!(parse_expectations(text), Err(FormatError::MissingRevision));
    }

    #[test]
    fn rejects_invalid_headers() {
        let text = format!("suite wpt!\nrevision {PIN}\n");
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::InvalidSuite("wpt!".to_owned()))
        );
        let text = "suite wpt\nrevision main\n";
        assert_eq!(
            parse_expectations(text),
            Err(FormatError::InvalidRevision("main".to_owned()))
        );
        let text = format!("suite wpt\nsuite wpt\nrevision {PIN}\n");
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::DuplicateDirective {
                line: 2,
                directive: "suite",
            })
        );
        let text = format!("suite wpt\nrevision {PIN} extra\n");
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::TrailingText { line: 2 })
        );
    }

    #[test]
    fn rejects_invalid_entries() {
        let text = format!("{}fail html/a.html @html\n", header());
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::MissingField {
                line: 4,
                field: "reason",
            })
        );

        let text = format!("{}fail /html/a.html @html reason\n", header());
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::InvalidPath {
                line: 4,
                path: "/html/a.html".to_owned(),
            })
        );

        let text = format!("{}fail html/a.html html reason\n", header());
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::InvalidOwner {
                line: 4,
                owner: "html".to_owned(),
            })
        );

        let text = format!(
            "{}fail html/a.html @html reason\nfail html/a.html @html other\n",
            header()
        );
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::DuplicatePath {
                line: 5,
                path: "html/a.html".to_owned(),
            })
        );

        let text = format!("{}pass html/a.html\n", header());
        assert_eq!(
            parse_expectations(&text),
            Err(FormatError::UnknownDirective {
                line: 4,
                directive: "pass".to_owned(),
            })
        );
    }
}
