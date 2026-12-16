//! A small XML parser for XHTML documents.
//!
//! It reads well-formed XML into a `dom-tree` document: elements, attributes,
//! default namespaces, text and CDATA. Comments, processing instructions and
//! declarations are ignored. It is not a validating parser: it reports the
//! first well-formedness error and stops.

use dom_tree::{Document, Namespace, NodeId};

/// The result of parsing one XML document.
pub(crate) struct XmlParse {
    /// The parsed document.
    pub document: Document,
    /// The first well-formedness error, when the input is not well formed.
    pub error: Option<String>,
}

/// One open element on the parser stack.
struct OpenElement {
    node: NodeId,
    name: String,
    namespace: Namespace,
}

/// One start tag with the attributes it declares.
struct StartTag {
    attributes: Vec<(String, String)>,
    position: usize,
    self_closing: bool,
    namespace: Namespace,
}

struct Parser<'a> {
    source: &'a str,
    position: usize,
    document: Document,
    stack: Vec<OpenElement>,
    error: Option<String>,
    saw_root: bool,
}

/// Parses `source` as XML into a new document.
pub(crate) fn parse_xml(source: &str) -> XmlParse {
    let mut parser = Parser {
        source,
        position: 0,
        document: Document::new_xml(),
        stack: Vec::new(),
        error: None,
        saw_root: false,
    };
    parser.parse();
    XmlParse {
        document: parser.document,
        error: parser.error,
    }
}

impl Parser<'_> {
    /// Runs the parser until the end of the input or the first error.
    fn parse(&mut self) {
        let bytes = self.source.as_bytes();
        while self.position < bytes.len() && self.error.is_none() {
            if bytes[self.position] != b'<' {
                self.parse_text();
            } else if self.source[self.position..].starts_with("<!--") {
                self.skip("-->", "Unclosed XML comment.");
            } else if self.source[self.position..].starts_with("<![CDATA[") {
                self.parse_cdata();
            } else if self.source[self.position..].starts_with("<?") {
                self.skip("?>", "Unclosed processing instruction.");
            } else if self.source[self.position..].starts_with("<!") {
                self.skip(">", "Unclosed declaration.");
            } else if self.source[self.position..].starts_with("</") {
                self.parse_end_tag();
            } else {
                self.parse_start_tag();
            }
        }
        if self.error.is_none() && !self.stack.is_empty() {
            self.error = Some("Unclosed element at the end of the document.".to_owned());
        }
        if self.error.is_none() && !self.saw_root {
            self.error = Some("The document has no root element.".to_owned());
        }
    }

    /// Advances past the next `marker`, or records the unclosed section.
    fn skip(&mut self, marker: &str, message: &str) {
        let Some(offset) = self.source[self.position..].find(marker) else {
            self.error = Some(message.to_owned());
            return;
        };
        self.position += offset + marker.len();
    }

    /// Reads text up to the next tag.
    fn parse_text(&mut self) {
        let start = self.position;
        let end = self.source[start..]
            .find('<')
            .map_or(self.source.len(), |offset| start + offset);
        let Some(text) = decode_entities(&self.source[start..end]) else {
            self.error = Some("Bad character reference in text.".to_owned());
            return;
        };
        self.position = end;
        self.append_text(&text);
    }

    /// Reads a CDATA section into a text node.
    fn parse_cdata(&mut self) {
        let start = self.position + 9;
        let Some(offset) = self.source[start..].find("]]>") else {
            self.error = Some("Unclosed CDATA section.".to_owned());
            return;
        };
        let text = self.source[start..start + offset].to_owned();
        self.position = start + offset + 3;
        self.append_text(&text);
    }

    /// Appends text to the current element, if there is one.
    fn append_text(&mut self, text: &str) {
        if text.is_empty() {
            return;
        }
        let Some(parent) = self.stack.last().map(|open| open.node) else {
            return;
        };
        if self.document.append_text(parent, text).is_err() {
            self.error = Some("Cannot append XML text.".to_owned());
        }
    }

    /// Reads an end tag and closes the matching element.
    fn parse_end_tag(&mut self) {
        let start = self.position + 2;
        let end = name_end(self.source, start);
        if end == start {
            self.error = Some("Invalid end tag.".to_owned());
            return;
        }
        let name = &self.source[start..end];
        let Some(offset) = self.source[end..].find('>') else {
            self.error = Some("Unclosed end tag.".to_owned());
            return;
        };
        self.position = end + offset + 1;
        match self.stack.pop() {
            Some(open) if open.name == name => {}
            Some(open) => {
                self.error = Some(format!(
                    "End tag “{name}” does not match “{}”.",
                    open.name
                ));
            }
            None => self.error = Some(format!("Unexpected end tag “{name}”.")),
        }
    }

    /// Reads a start tag, its attributes, and opens the element.
    fn parse_start_tag(&mut self) {
        let source = self.source;
        let start = self.position + 1;
        let end = name_end(source, start);
        if end == start {
            self.error = Some("Invalid start tag.".to_owned());
            return;
        }
        let raw_name = &source[start..end];
        let local_name = raw_name.rsplit(':').next().unwrap_or(raw_name);
        let namespace = self
            .stack
            .last()
            .map_or(Namespace::Html, |open| open.namespace);
        let parsed = match parse_attributes(source, end, raw_name, namespace) {
            Ok(parsed) => parsed,
            Err(message) => {
                self.error = Some(message);
                return;
            }
        };
        if self.stack.is_empty() && self.saw_root {
            self.error = Some("The document has multiple root elements.".to_owned());
            return;
        }
        self.position = parsed.position;
        self.saw_root |= self.stack.is_empty();
        let element = self
            .document
            .create_element_in(parsed.namespace, local_name);
        for (name, value) in &parsed.attributes {
            if self
                .document
                .set_attribute_preserving_case(element, name, value)
                .is_err()
            {
                self.error = Some("Cannot set XML attribute.".to_owned());
                return;
            }
        }
        let parent = self
            .stack
            .last()
            .map_or_else(|| self.document.root(), |open| open.node);
        if self.document.append_child(parent, element).is_err() {
            self.error = Some("Cannot attach XML element.".to_owned());
            return;
        }
        if !parsed.self_closing {
            self.stack.push(OpenElement {
                node: element,
                name: raw_name.to_owned(),
                namespace: parsed.namespace,
            });
        }
    }
}

/// Parses the attributes of a start tag and returns its new position.
fn parse_attributes(
    source: &str,
    mut position: usize,
    raw_name: &str,
    mut namespace: Namespace,
) -> Result<StartTag, String> {
    let bytes = source.as_bytes();
    let mut attributes = Vec::new();
    loop {
        skip_whitespace(bytes, &mut position);
        if position >= bytes.len() {
            return Err(format!("Unclosed start tag “{raw_name}”."));
        }
        match bytes[position] {
            b'>' => {
                position += 1;
                return Ok(StartTag {
                    attributes,
                    position,
                    self_closing: false,
                    namespace,
                });
            }
            b'/' if bytes.get(position + 1) == Some(&b'>') => {
                position += 2;
                return Ok(StartTag {
                    attributes,
                    position,
                    self_closing: true,
                    namespace,
                });
            }
            b'/' => {
                position += 1;
                continue;
            }
            _ => {}
        }
        let name_start = position;
        while position < bytes.len()
            && !bytes[position].is_ascii_whitespace()
            && !matches!(bytes[position], b'=' | b'/' | b'>')
        {
            position += 1;
        }
        let attribute_name = &source[name_start..position];
        skip_whitespace(bytes, &mut position);
        if attribute_name.is_empty() || bytes.get(position) != Some(&b'=') {
            return Err(format!("Bad attribute in “{raw_name}”."));
        }
        position += 1;
        skip_whitespace(bytes, &mut position);
        let quote = match bytes.get(position) {
            Some(b'"' | b'\'') => bytes[position],
            _ => return Err(format!("Unquoted attribute in “{raw_name}”.")),
        };
        position += 1;
        let value_start = position;
        while position < bytes.len() && bytes[position] != quote {
            position += 1;
        }
        if position >= bytes.len() {
            return Err(format!("Unclosed attribute in “{raw_name}”."));
        }
        let raw_value = &source[value_start..position];
        position += 1;
        let Some(value) = decode_entities(raw_value) else {
            return Err(format!("Bad character reference in “{raw_name}”."));
        };
        if attribute_name == "xmlns" {
            namespace = Namespace::from_uri(&value);
        }
        attributes.push((attribute_name.to_owned(), value));
    }
}

/// Skips ASCII whitespace at `position`.
fn skip_whitespace(bytes: &[u8], position: &mut usize) {
    while *position < bytes.len() && bytes[*position].is_ascii_whitespace() {
        *position += 1;
    }
}

/// Returns the end of a tag or attribute name starting at `start`.
fn name_end(source: &str, start: usize) -> usize {
    let bytes = source.as_bytes();
    let mut end = start;
    while end < bytes.len()
        && !bytes[end].is_ascii_whitespace()
        && !matches!(bytes[end], b'=' | b'/' | b'>')
    {
        end += 1;
    }
    end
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
        let semicolon = after.find(';')?;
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
