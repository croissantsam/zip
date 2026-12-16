//! Checks a parsed HTML document and records the diagnostics.

use crate::autocomplete;
use crate::characters;
use crate::datetime;
use crate::diagnostic::{Diagnostic, Report, Severity};
use crate::mime;
use crate::schema;
use crate::sizes;
use crate::srcset;
use crate::syntax;
use crate::time_datetime;
use crate::url::{self, Failure};
use crate::{
    RULE_AUTOCOMPLETE, RULE_CHARACTERS, RULE_DATETIME, RULE_MIME, RULE_REQUIRED_ATTRIBUTES,
    RULE_SIZES, RULE_SRCSET, RULE_TIME_DATETIME, RULE_URL_ATTRIBUTES,
};
use dom_tree::{Document, Element, Namespace, NodeId};

/// The URL rule of one element and attribute pair.
struct UrlAttribute {
    element: &'static str,
    attribute: &'static str,
    /// True when an empty or whitespace-only value passes.
    allow_empty: bool,
    /// The condition under which the attribute takes that URL datatype.
    applies: Applies,
    /// True when the datatype is an absolute URL.
    absolute: bool,
}

/// What an element must have for one attribute rule to apply.
enum Applies {
    Always,
    InputTypeImage,
    InputTypeImageOrSubmit,
    InputTypeUrl,
}

use Applies::{Always, InputTypeImage, InputTypeImageOrSubmit, InputTypeUrl};

/// URL-valued attributes that take a single URL or URL reference.
const URL_ATTRIBUTES: &[UrlAttribute] = &[
    UrlAttribute {
        element: "a",
        attribute: "href",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "area",
        attribute: "href",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "audio",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "base",
        attribute: "href",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "blockquote",
        attribute: "cite",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "button",
        attribute: "formaction",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "del",
        attribute: "cite",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "embed",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "form",
        attribute: "action",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "iframe",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "img",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "input",
        attribute: "src",
        allow_empty: false,
        applies: InputTypeImage,
        absolute: false,
    },
    UrlAttribute {
        element: "input",
        attribute: "formaction",
        allow_empty: false,
        applies: InputTypeImageOrSubmit,
        absolute: false,
    },
    UrlAttribute {
        element: "input",
        attribute: "value",
        allow_empty: true,
        applies: InputTypeUrl,
        absolute: true,
    },
    UrlAttribute {
        element: "ins",
        attribute: "cite",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "link",
        attribute: "href",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "object",
        attribute: "data",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "q",
        attribute: "cite",
        allow_empty: true,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "script",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "source",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "track",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "video",
        attribute: "src",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
    UrlAttribute {
        element: "video",
        attribute: "poster",
        allow_empty: false,
        applies: Always,
        absolute: false,
    },
];

/// Checks one HTML document.
///
/// The document is parsed with the `dom-tree` brick. The report states which
/// elements and attributes were inspected, so a caller can tell the work that
/// was done from a checker that found nothing only because it ran no rule.
#[must_use]
pub fn check_html(source: &str) -> Report {
    let document = dom_tree::parse_document(source);
    let mut report = Report {
        diagnostics: Vec::new(),
        checked_elements: 0,
        checked_attributes: 0,
        rules: vec![
            RULE_CHARACTERS,
            RULE_URL_ATTRIBUTES,
            RULE_REQUIRED_ATTRIBUTES,
            RULE_DATETIME,
            RULE_MIME,
            RULE_SRCSET,
            RULE_SIZES,
            RULE_AUTOCOMPLETE,
            RULE_TIME_DATETIME,
            crate::RULE_SCHEMA,
            crate::RULE_SYNTAX,
        ],
    };
    for c in source.chars() {
        if characters::is_forbidden(c) {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_CHARACTERS,
                message: characters::message(c),
            });
        }
    }
    for _ in 0..characters::zero_references(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message: "Character reference expands to zero.".to_owned(),
        });
    }
    for message in characters::character_reference_messages(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message,
        });
    }
    let chars: Vec<char> = source.chars().collect();
    if chars
        .windows(2)
        .any(|pair| pair[0].is_ascii_alphabetic() && (0x300..=0x36f).contains(&(pair[1] as u32)))
    {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Warning,
            rule: RULE_CHARACTERS,
            message: "Text run is not in Unicode Normalization Form C.".to_owned(),
        });
    }
    let root = document.root();
    schema::check_document(&document, root, &mut report);
    let char_count = report
        .diagnostics
        .iter()
        .take_while(|diagnostic| diagnostic.rule != crate::RULE_SCHEMA)
        .count();
    let schema_diagnostics = report.diagnostics.split_off(char_count);
    walk(&document, root, &mut report);
    let walk_diagnostics = std::mem::take(&mut report.diagnostics);
    let syntax_messages = syntax::check_source(source);
    let is_priority = |message: &str| {
        message.starts_with("Start tag “input” seen in “table”.")
            || message.starts_with("Bad start tag in “picture” in “noscript” in “head”.")
    };
    let is_p_implied =
        |message: &str| message == "End tag “p” implied, but there were open elements.";
    let schema_starts_with_p_child = schema_diagnostics.first().is_some_and(|diagnostic| {
        diagnostic
            .message
            .starts_with("Element “p” not allowed as child of element “")
    });
    let mut prioritized: Vec<String> = Vec::new();
    let mut p_implied: Vec<String> = Vec::new();
    let mut late: Vec<String> = Vec::new();
    for message in syntax_messages {
        if is_priority(&message) {
            prioritized.push(message);
        } else if is_p_implied(&message) {
            if schema_starts_with_p_child {
                prioritized.push(message);
            } else {
                p_implied.push(message);
            }
        } else {
            late.push(message);
        }
    }
    let push_syntax = |report: &mut Report, message: String| {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: crate::RULE_SYNTAX,
            message,
        });
    };
    for message in prioritized {
        push_syntax(&mut report, message);
    }
    report.diagnostics.extend(schema_diagnostics);
    report.diagnostics.extend(walk_diagnostics);
    for message in p_implied.into_iter().chain(late) {
        push_syntax(&mut report, message);
    }
    report
}

/// Walks one node and its children in document order.
fn walk(document: &Document, id: NodeId, report: &mut Report) {
    let Some(node) = document.node(id) else {
        return;
    };
    if let Some(element) = node.as_element() {
        report.checked_elements += 1;
        if element.namespace() == Namespace::Html {
            check_url_attributes(element, report);
            check_microdata(element, report);
            check_required_attributes(element, report);
            check_datetime_attribute(element, report);
            check_time_datetime_attribute(element, report);
            check_mime_type_attribute(element, report);
            check_autocomplete_attribute(element, report);
            check_srcset_sizes(element, report);
            check_media_query(element, report);
        }
        check_svg_path(element, report);
    }
    for &child in node.children() {
        walk(document, child, report);
    }
}

/// Checks the URL-valued attributes of one HTML element.
fn check_url_attributes(element: &Element, report: &mut Report) {
    let name = element.name();
    for rule in URL_ATTRIBUTES {
        if rule.element != name || !applies(&rule.applies, element) {
            continue;
        }
        let Some(value) = element.attribute(rule.attribute) else {
            continue;
        };
        report.checked_attributes += 1;
        let failure = if rule.absolute {
            url::check_absolute(value, rule.allow_empty)
        } else {
            url::check_iri_ref(value, rule.allow_empty)
        };
        if let Some(failure) = failure {
            let label = if rule.absolute {
                "Bad absolute URL"
            } else {
                "Bad URL"
            };
            let message = format!(
                "Bad value “{value}” for attribute “{}” on element “{name}”: {label}: {}",
                rule.attribute, failure.message
            );
            push(report, failure, message);
        }
    }
}

/// Returns true when the condition of one attribute rule applies.
fn applies(condition: &Applies, element: &Element) -> bool {
    let kind = || element.attribute("type").unwrap_or("").trim();
    match condition {
        Applies::Always => true,
        Applies::InputTypeImage => kind().eq_ignore_ascii_case("image"),
        Applies::InputTypeImageOrSubmit => {
            let kind = kind();
            kind.eq_ignore_ascii_case("image") || kind.eq_ignore_ascii_case("submit")
        }
        Applies::InputTypeUrl => kind().eq_ignore_ascii_case("url"),
    }
}

/// Checks the microdata URL attributes of an element with `itemscope`.
fn check_microdata(element: &Element, report: &mut Report) {
    if element.attribute("itemscope").is_none() {
        return;
    }
    let name = element.name();
    if let Some(value) = element.attribute("itemid") {
        report.checked_attributes += 1;
        if let Some(failure) = url::check_iri_ref(value, true) {
            let message = format!(
                "Bad value “{value}” for attribute “itemid” on element “{name}”: Bad URL: {}",
                failure.message
            );
            push(report, failure, message);
        }
    }
    if let Some(value) = element.attribute("itemtype") {
        report.checked_attributes += 1;
        check_itemtype(name, value, report);
    }
}

/// Checks the `itemtype` attribute, a set of absolute URLs.
fn check_itemtype(element: &str, value: &str, report: &mut Report) {
    let mut tokens = value.split([' ', '\t', '\n', '\x0C', '\r']);
    let mut any = false;
    for token in tokens.by_ref() {
        if token.is_empty() {
            continue;
        }
        any = true;
        if let Some(failure) = url::check_absolute(token, false) {
            let message = format!(
                "Bad value “{value}” for attribute “itemtype” on element “{element}”: Bad absolute URL: {}",
                failure.message
            );
            push(report, failure, message);
            return;
        }
    }
    if !any {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_URL_ATTRIBUTES,
            message: format!(
                "Bad value “{value}” for attribute “itemtype” on element “{element}”."
            ),
        });
    }
}

/// Checks the required attributes of the elements that the URL families cover.
fn check_required_attributes(element: &Element, report: &mut Report) {
    let name = element.name();
    let message = match name {
        "base" => {
            if element.attribute("href").is_some() || element.attribute("target").is_some() {
                return;
            }
            "Element “base” is missing one or more of the following attributes: [href, target]."
        }
        "link" => {
            if element.attribute("href").is_some()
                || element.attribute("imagesrcset").is_some()
                || element.attribute("property").is_some()
            {
                return;
            }
            "A “link” element must have an “href” or “imagesrcset” attribute, or both."
        }
        "object" => {
            if element.attribute("data").is_some() || element.attribute("type").is_some() {
                return;
            }
            "Element “object” is missing one or more of the following attributes: [data, type]."
        }
        _ => return,
    };
    report.checked_attributes += 1;
    report.diagnostics.push(Diagnostic {
        severity: Severity::Error,
        rule: RULE_REQUIRED_ATTRIBUTES,
        message: message.to_owned(),
    });
}

/// Checks the `datetime` attribute of `ins` and `del`.
fn check_datetime_attribute(element: &Element, report: &mut Report) {
    let name = element.name();
    if name != "ins" && name != "del" {
        return;
    }
    let Some(value) = element.attribute("datetime") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(failure) = datetime::check_datetime(value) {
        let severity = if failure.warning {
            Severity::Warning
        } else {
            Severity::Error
        };
        report.diagnostics.push(Diagnostic {
            severity,
            rule: RULE_DATETIME,
            message: format!(
                "Bad value “{value}” for attribute “datetime” on element “{name}”: {}",
                failure.message
            ),
        });
    }
}

/// Pushes one diagnostic for a URL failure.
fn push(report: &mut Report, failure: Failure, message: String) {
    let severity = if failure.warning {
        Severity::Warning
    } else {
        Severity::Error
    };
    report.diagnostics.push(Diagnostic {
        severity,
        rule: RULE_URL_ATTRIBUTES,
        message,
    });
}

/// Checks the `datetime` attribute of `time`.
fn check_time_datetime_attribute(element: &Element, report: &mut Report) {
    if element.name() != "time" {
        return;
    }
    let Some(value) = element.attribute("datetime") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(failure) = time_datetime::check_time_datetime(value) {
        let severity = if failure.warning {
            Severity::Warning
        } else {
            Severity::Error
        };
        report.diagnostics.push(Diagnostic {
            severity,
            rule: RULE_TIME_DATETIME,
            message: format!(
                "Bad value “{value}” for attribute “datetime” on element “time”: Bad time-datetime: {}",
                failure.message
            ),
        });
    }
}

/// Checks the MIME type of the `type` attribute of `link`.
fn check_mime_type_attribute(element: &Element, report: &mut Report) {
    if element.name() != "link" {
        return;
    }
    let Some(value) = element.attribute("type") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(message) = mime::check_mime_type(value) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_MIME,
            message: format!(
                "Bad value “{value}” for attribute “type” on element “link”: Bad MIME type: {message}"
            ),
        });
    }
}

/// Checks the `autocomplete` attribute of `input`, `select` and `textarea`.
fn check_autocomplete_attribute(element: &Element, report: &mut Report) {
    let name = element.name();
    if !matches!(name, "input" | "select" | "textarea") {
        return;
    }
    let Some(value) = element.attribute("autocomplete") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(message) = autocomplete::check_autocomplete(value) {
        let detail = if name == "input" {
            message
        } else {
            format!("Bad autocomplete detail tokens (any): {message}")
        };
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_AUTOCOMPLETE,
            message: format!(
                "Bad value “{value}” for attribute “autocomplete” on element “{name}”: {detail}"
            ),
        });
    }
}

/// Checks the `srcset` and `sizes` attributes of `img`, `source` and `link`.
fn check_srcset_sizes(element: &Element, report: &mut Report) {
    let name = element.name();
    if !matches!(name, "img" | "source" | "link") {
        return;
    }
    let (srcset_name, sizes_name) = if name == "link" {
        ("imagesrcset", "imagesizes")
    } else {
        ("srcset", "sizes")
    };
    let sizes = element.attribute(sizes_name);
    if let Some(value) = element.attribute(srcset_name) {
        report.checked_attributes += 1;
        match srcset::check_srcset(value, sizes.is_some()) {
            Ok(valid) => {
                if valid.has_width && sizes.is_none() {
                    report.diagnostics.push(Diagnostic {
                        severity: Severity::Error,
                        rule: RULE_SRCSET,
                        message: format!(
                            "When the “{srcset_name}” attribute has any image candidate string with a width descriptor, the “{sizes_name}” attribute must also be present."
                        ),
                    });
                }
            }
            Err(message) => {
                report.diagnostics.push(Diagnostic {
                    severity: Severity::Error,
                    rule: RULE_SRCSET,
                    message: format!(
                        "Bad value “{value}” for attribute “{srcset_name}” on element “{name}”: {message}"
                    ),
                });
            }
        }
    }
    if let Some(value) = sizes {
        report.checked_attributes += 1;
        if element.attribute(srcset_name).is_none() && name == "img" {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_SIZES,
                message: "The “sizes” attribute may be specified only if the “srcset” attribute is also present."
                    .to_owned(),
            });
        }
        if let Some(message) = sizes::check_sizes(value) {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_SIZES,
                message: format!(
                    "Bad value “{value}” for attribute “{sizes_name}” on element “{name}”: Bad source size list: {message}"
                ),
            });
        }
    }
}

/// Checks the `media` attribute of `link`, `style` and `source`.
fn check_media_query(element: &Element, report: &mut Report) {
    let tag = element.name();
    if !matches!(tag, "link" | "style" | "source") {
        return;
    }
    let Some(value) = element.attribute("media") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(detail) = crate::media_query::check_media_query(value) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: crate::RULE_MEDIA_QUERY,
            message: format!(
                "Bad value “{value}” for attribute “media” on element “{tag}”: Bad media query: {detail}"
            ),
        });
    }
}

/// Checks the `d` attribute of SVG paths for the covered errors.
fn check_svg_path(element: &Element, report: &mut Report) {
    if element.name() != "path" || element.namespace() != Namespace::Svg {
        return;
    }
    let Some(value) = element.attribute("d") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(index) = value.find('#') {
        let context = context_ending_at(value, index);
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: crate::RULE_SYNTAX,
            message: format!(
                "Bad value “{value}” for attribute “d” on element “path”: Bad SVG path data: Expected command but found “#” (context: “{context}”)."
            ),
        });
        return;
    }
    if let Some((position, found)) = bad_arc_flag(value) {
        let context = context_ending_at(value, position);
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: crate::RULE_SYNTAX,
            message: format!(
                "Bad value “{value}” for attribute “d” on element “path”: Bad SVG path data: Expected “0” or “1” for large-arc-flag for “a” command but found “{found}” instead (context: “{context}”)."
            ),
        });
    }
}

/// Returns the last up to 20 characters ending at `index`, inclusive.
fn context_ending_at(value: &str, index: usize) -> &str {
    let end = value[..=index]
        .char_indices()
        .rev()
        .nth(19)
        .map_or(0, |(position, _)| position);
    &value[..=index][end..]
}

/// Finds a bad arc flag in simple whitespace-separated arc commands.
fn bad_arc_flag(value: &str) -> Option<(usize, char)> {
    let chars: Vec<(usize, char)> = value.char_indices().collect();
    let mut index = 0usize;
    while index < chars.len() {
        let (_, c) = chars[index];
        if c == 'a' || c == 'A' {
            let mut cursor = index + 1;
            let mut ok = true;
            for parameter in 0..3 {
                while cursor < chars.len()
                    && (chars[cursor].1.is_whitespace() || chars[cursor].1 == ',')
                {
                    cursor += 1;
                }
                let start = cursor;
                while cursor < chars.len()
                    && (chars[cursor].1.is_ascii_digit()
                        || matches!(chars[cursor].1, '.' | '+' | '-'))
                {
                    cursor += 1;
                }
                if cursor == start {
                    ok = false;
                    break;
                }
                if parameter < 2 {
                    // Continue to the next parameter.
                }
            }
            if ok {
                while cursor < chars.len()
                    && (chars[cursor].1.is_whitespace() || chars[cursor].1 == ',')
                {
                    cursor += 1;
                }
                if cursor < chars.len() {
                    let (position, flag) = chars[cursor];
                    if !matches!(flag, '0' | '1') && flag.is_ascii_digit() {
                        return Some((position, flag));
                    }
                }
            }
            index = cursor.max(index + 1);
            continue;
        }
        index += 1;
    }
    None
}

/// Checks one XHTML document parsed as XML.
pub fn check_xhtml(source: &str) -> Report {
    let parsed = crate::xml::parse_xml(source);
    let document = parsed.document;
    let mut report = Report {
        diagnostics: Vec::new(),
        checked_elements: 0,
        checked_attributes: 0,
        rules: vec![
            RULE_CHARACTERS,
            RULE_URL_ATTRIBUTES,
            RULE_REQUIRED_ATTRIBUTES,
            RULE_DATETIME,
            RULE_MIME,
            crate::RULE_MEDIA_QUERY,
            RULE_SRCSET,
            RULE_SIZES,
            RULE_AUTOCOMPLETE,
            RULE_TIME_DATETIME,
            crate::RULE_SCHEMA,
        ],
    };
    if let Some(error) = parsed.error {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message: error,
        });
    }
    for c in source.chars() {
        if characters::is_forbidden(c) {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_CHARACTERS,
                message: characters::message(c),
            });
        }
    }
    for message in characters::character_reference_messages(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message,
        });
    }
    for _ in 0..characters::zero_references(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message: "Character reference expands to zero.".to_owned(),
        });
    }
    let root = document.root();
    schema::check_document(&document, root, &mut report);
    walk(&document, root, &mut report);
    report
}
