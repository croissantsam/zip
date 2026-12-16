//! A small XML parser for XHTML documents.
//!
//! It reads well-formed XML into a `dom-tree` document and keeps the namespace
//! of the document element, its attributes, text, comments and CDATA sections.
//! It is not a validating parser: it reports the first well-formedness problem
//! as a message and stops.

use dom_tree::{Document, Namespace, NodeId};

/// The result of parsing one XML document.
pub(crate) struct XmlParse {
    /// The parsed document.
    pub document: Document,
    /// The first well-formedness error, when the input is not well formed.
    pub error: Option<String>,
}

/// Parses `source` as XML into a new document.
pub(crate) fn parse_xml(source: &str) -> XmlParse {
    let mut document = Document::new_xml();
    let root = document.root();
    let bytes = source.as_bytes();
    let mut position = 0usize;
    let mut stack: Vec<(NodeId, String)> = Vec::new();
    let mut default_namespace = String::new();
    let mut error = None;
    let mut saw_root = false;

    while position < bytes.len() {
        if bytes[position] != b'<' {
            let start = position;
            while position < bytes.len() && bytes[position] != b'<' {
                position += 1;
            }
            let text = decode_entities(&source[start..position]);
            if let Some(parent) = stack.last().map(|(parent, _)| *parent) {
                if let Some(text) = text {
                    if let Ok(node) = append_text(&mut document, parent, &text) {
                        let _ = node;
                    }
                }
            }
            continue;
        }
        if source[position..].starts_with("<!--") {
            let Some(end) = source[position + 4..].find("-->") else {
                error = Some("Unclosed XML comment.".to_owned());
                break;
            };
            position += 4 + end + 3;
            continue;
        }
        if source[position..].starts_with("<![CDATA[") {
            let Some(end) = source[position + 9..].find("]]>") else {
                error = Some("Unclosed CDATA section.".to_owned());
                break;
            };
            let text = &source[position + 9..position + 9 + end];
            if let Some(parent) = stack.last().map(|(parent, _)| *parent) {
                if let Ok(node) = document.append_text(parent, text) {
                    let _ = node;
                }
            }
            position += 9 + end + 3;
            continue;
        }
        if source[position..].starts_with("<?") {
            let Some(end) = source[position + 2..].find("?>") else {
                error = Some("Unclosed processing instruction.".to_owned());
                break;
            };
            position += 2 + end + 2;
            continue;
        }
        if source[position..].starts_with("<!") {
            let Some(end) = source[position..].find('>') else {
                error = Some("Unclosed declaration.".to_owned());
                break;
            };
            position += end + 1;
            continue;
        }
        if source[position..].starts_with("</") {
            let start = position + 2;
            let mut end = start;
            while end < bytes.len() && !bytes[end].is_ascii_whitespace() && bytes[end] != b'>' {
                end += 1;
            }
            let name = &source[start..end];
            match source[end..].find('>') {
                Some(offset) => position = end + offset + 1,
                None => {
                    error = Some("Unclosed end tag.".to_owned());
                    break;
                }
            }
            match stack.pop() {
                Some((_, open)) if open == name => {}
                Some((_, open)) => {
                    error = Some(format!("End tag “{name}” does not match “{open}”."));
                    break;
                }
                None => {
                    error = Some(format!("Unexpected end tag “{name}”."));
                    break;
                }
            }
            continue;
        }
        // A start tag.
        let start = position + 1;
        let mut end = start;
        while end < bytes.len()
            && !bytes[end].is_ascii_whitespace()
            && !matches!(bytes[end], b'/' | b'>')
        {
            end += 1;
        }
        if end == start {
            error = Some("Invalid start tag.".to_owned());
            break;
        }
        let raw_name = &source[start..end];
        let local_name = raw_name.rsplit(':').next().unwrap_or(raw_name);
        let mut attributes: Vec<(String, String)> = Vec::new();
        let mut self_closing = false;
        position = end;
        loop {
            while position < bytes.len() && bytes[position].is_ascii_whitespace() {
                position += 1;
            }
            if position >= bytes.len() {
                error = Some("Unclosed start tag.".to_owned());
                break;
            }
            if bytes[position] == b'>' {
                position += 1;
                break;
            }
            if bytes[position] == b'/' {
                if bytes.get(position + 1) == Some(&b'>') {
                    self_closing = true;
                    position += 2;
                    break;
                }
                position += 1;
                continue;
            }
            let name_start = position;
            while position < bytes.len()
                && !bytes[position].is_ascii_whitespace()
                && !matches!(bytes[position], b'=' | b'/' | b'>')
            {
                position += 1;
            }
            let attribute_name = &source[name_start..position];
            while position < bytes.len() && bytes[position].is_ascii_whitespace() {
                position += 1;
            }
            if bytes.get(position) != Some(&b'=') || attribute_name.is_empty() {
                error = Some(format!("Bad attribute in “{raw_name}”."));
                break;
            }
            position += 1;
            while position < bytes.len() && bytes[position].is_ascii_whitespace() {
                position += 1;
            }
            let quote = match bytes.get(position) {
                Some(b'"') | Some(b'\'') => bytes[position],
                _ => {
                    error = Some(format!("Unquoted attribute in “{raw_name}”."));
                    break;
                }
            };
            position += 1;
            let value_start = position;
            while position < bytes.len() && bytes[position] != quote {
                position += 1;
            }
            if position >= bytes.len() {
                error = Some(format!("Unclosed attribute in “{raw_name}”."));
                break;
            }
            let raw_value = &source[value_start..position];
            position += 1;
            let Some(value) = decode_entities(raw_value) else {
                error = Some(format!("Bad character reference in “{raw_name}”."));
                break;
            };
            if attribute_name == "xmlns" {
                default_namespace = value.clone();
            }
            attributes.push((attribute_name.to_owned(), value));
        }
        if error.is_some() {
            break;
        }
        let namespace = if default_namespace == "http://www.w3.org/1999/xhtml" {
            Namespace::Html
        } else {
            Namespace::from_uri(&default_namespace)
        };
        let element = document.create_element_in(namespace, local_name);
        for (name, value) in &attributes {
            let _ = document.set_attribute_preserving_case(element, name, value);
        }
        let parent = if let Some(parent) = stack.last().map(|(parent, _)| *parent) {
            parent
        } else if saw_root {
            root
        } else {
            saw_root = true;
            root
        };
        let _ = document.append_child(parent, element);
        if !self_closing {
            stack.push((element, raw_name.to_owned()));
        }
    }
    if error.is_none() && !stack.is_empty() {
        error = Some("Unclosed element at the end of the document.".to_owned());
    }
    if error.is_none() && !saw_root {
        error = Some("The document has no root element.".to_owned());
    }
    XmlParse { document, error }
}

/// Appends decoded text and merges it with a preceding text node.
fn append_text(document: &mut Document, parent: NodeId, text: &str) -> Result<NodeId, ()> {
    let last = document
        .node(parent)
        .and_then(|node| node.children().last().copied());
    if let Some(last) = last {
        if let Some(existing) = document.node(last).and_then(|node| node.data().as_text()) {
            let combined = format!("{existing}{text}");
            document
                .set_character_data(last, &combined)
                .map_err(|_| ())?;
            return Ok(last);
        }
    }
    document.append_text(parent, text).map_err(|_| ())
}

/// Decodes the predefined entities and numeric character references.
fn decode_entities(value: &str) -> Option<String> {
    if !value.contains('&') {
        return Some(value.to_owned());
    }
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        out.push_str(&rest[..index]);
        let after = &rest[index + 1..];
        let Some(semicolon) = after.find(';') else {
            return None;
        };
        let name = &after[..semicolon];
        let decoded = match name {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "quot" => '"',
            "apos" => '\'',
            _ => {
                let number = if let Some(hex) = name.strip_prefix("#x") {
                    u32::from_str_radix(hex, 16).ok()
                } else if let Some(decimal) = name.strip_prefix('#') {
                    decimal.parse::<u32>().ok()
                } else {
                    None
                };
                char::from_u32(number?)?
            }
        };
        out.push(decoded);
        rest = &after[semicolon + 1..];
    }
    out.push_str(rest);
    Some(out)
}
