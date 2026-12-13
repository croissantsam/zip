//! Parsing XML into a [`Document`].
//!
//! The scripting layer needs a real XML tree for `DOMParser` and for the `xml`
//! resources a page loads. [`parse_xml`] reads the subset of XML 1.0 that a web
//! page uses: the declaration, elements with namespaces, attributes, text with
//! the predefined entities and character references, comments, CDATA sections,
//! processing instructions and a doctype. It is not a validator: it checks well
//! formedness only, and it stops at the first problem.
//!
//! The parser writes into a document root the caller gives, so the engine
//! parses straight into its session store and copies nothing. A CDATA section
//! becomes a text node, because this crate has no CDATA node kind yet.
//!
//! The parser follows the line-end and attribute-value normalization rules of
//! XML 1.0: `\r\n` and `\r` read back as `\n`, and a literal line break or tab
//! of an attribute value reads back as one space. The internal subset of a
//! doctype is read and skipped, but the entities it declares are not expanded,
//! so a reference to one is a parse error here.

use crate::{Doctype, Document, NodeId};

/// The deepest element nesting a document may have.
///
/// The parser walks elements by recursion, so a hostile document must not be
/// able to exhaust the stack.
const DEPTH_LIMIT: usize = 512;

/// The namespace of the `xml` prefix, which needs no declaration.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// Parses `input` into a new document.
///
/// Returns `None` when the text is not well formed. The document keeps the
/// default kind of [`Document::new`], which is HTML: a caller that needs
/// `application/xml` parses into its own root with [`parse_xml_into`].
#[must_use]
pub fn parse_xml(input: &str) -> Option<Document> {
    let mut document = Document::new();
    let root = document.root();
    parse_xml_into(&mut document, root, input)?;
    Some(document)
}

/// Parses `input` as the children of `root`.
///
/// `root` must be an empty document root. Returns `None` when the text is not
/// well formed; the nodes read so far stay in the document, so the caller drops
/// that document or that root.
pub fn parse_xml_into(document: &mut Document, root: NodeId, input: &str) -> Option<()> {
    if !document.is_document_root(root) {
        return None;
    }
    let mut parser = Parser {
        source: input,
        position: 0,
        document,
        root,
        scope: Vec::new(),
    };
    parser.document()
}

/// One `prefix` to `uri` binding; the empty prefix is the default namespace.
type Binding = (String, String);

/// The state of one parse.
struct Parser<'a, 'd> {
    source: &'a str,
    position: usize,
    document: &'d mut Document,
    root: NodeId,
    scope: Vec<Binding>,
}

impl Parser<'_, '_> {
    /// Reads the prolog, the root element and the epilog.
    fn document(&mut self) -> Option<()> {
        self.skip_whitespace();
        if self.starts_with("<?xml") && self.after_xml_declaration() {
            self.skip_declaration()?;
        }
        let mut root_element = None;
        loop {
            self.skip_whitespace();
            if self.at_end() {
                break;
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.document.append_child(self.root, node).ok()?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.document.append_child(self.root, node).ok()?;
            } else if self.starts_with("<!DOCTYPE") {
                if root_element.is_some() {
                    return None;
                }
                let node = self.doctype()?;
                self.document.append_child(self.root, node).ok()?;
            } else if self.starts_with("<") {
                if root_element.is_some() {
                    return None;
                }
                let depth = 0;
                let node = self.element(depth)?;
                self.document.append_child(self.root, node).ok()?;
                root_element = Some(node);
            } else {
                return None;
            }
        }
        root_element.map(|_| ())
    }

    /// Returns whether `source` starts with an XML declaration, and not with a
    /// processing instruction whose target merely begins with `xml`.
    fn after_xml_declaration(&self) -> bool {
        self.source[self.position + 5..]
            .chars()
            .next()
            .is_none_or(char::is_whitespace)
    }

    /// Reads one element, with its attributes, its scope and its content.
    fn element(&mut self, depth: usize) -> Option<NodeId> {
        if depth > DEPTH_LIMIT {
            return None;
        }
        self.expect("<")?;
        let qualified = self.name()?;
        let qualified_name = qualified.as_str();
        let mut attributes: Vec<(String, String)> = Vec::new();
        loop {
            self.skip_whitespace();
            if self.eat("/>") {
                let element = self.build(qualified_name, attributes)?;
                let own = self.own_bindings(element);
                self.scope.truncate(self.scope.len() - own);
                return Some(element);
            }
            if self.eat(">") {
                break;
            }
            if self.at_end() {
                return None;
            }
            let name = self.name()?;
            self.skip_whitespace();
            self.expect("=")?;
            self.skip_whitespace();
            let value = self.attribute_value()?;
            if attributes.iter().any(|(existing, _)| *existing == name) {
                return None;
            }
            attributes.push((name, value));
        }
        let element = self.build(qualified_name, attributes)?;
        loop {
            if self.at_end() {
                return None;
            }
            if self.starts_with("</") {
                self.position += 2;
                let closing = self.name()?;
                if closing.as_str() != qualified_name {
                    return None;
                }
                self.skip_whitespace();
                self.expect(">")?;
                let popped = self.scope.len();
                let own = self.own_bindings(element);
                self.scope.truncate(popped - own);
                return Some(element);
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.document.append_child(element, node).ok()?;
            } else if self.starts_with("<![CDATA[") {
                let node = self.cdata()?;
                self.document.append_child(element, node).ok()?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.document.append_child(element, node).ok()?;
            } else if self.starts_with("<") {
                let node = self.element(depth + 1)?;
                self.document.append_child(element, node).ok()?;
            } else {
                let text = self.text()?;
                let node = self.document.create_text(&text);
                self.document.append_child(element, node).ok()?;
            }
        }
    }

    /// Returns how many bindings the scope of `element` added.
    ///
    /// The `xmlns` attributes stay on the element, so the count reads them back
    /// when the end tag pops the scope.
    fn own_bindings(&self, element: NodeId) -> usize {
        self.document
            .node(element)
            .and_then(|node| node.data().as_element())
            .map_or(0, |element| {
                element
                    .attributes()
                    .iter()
                    .filter(|attribute| {
                        let name = attribute.name();
                        name == "xmlns" || name.starts_with("xmlns:")
                    })
                    .count()
            })
    }

    /// Creates the element with its namespace, its bindings and its attributes.
    fn build(&mut self, qualified: &str, attributes: Vec<(String, String)>) -> Option<NodeId> {
        // The bindings of this element are read before the element exists, so
        // the declarations join the scope first and the prefix is resolved
        // against the widened scope.
        self.push_bindings(&attributes)?;
        let (prefix, local) = split_name(qualified);
        let namespace = self.resolve(prefix)?;
        let element =
            self.document
                .create_element_ns(namespace.as_deref().unwrap_or(""), prefix, local);
        for (name, value) in attributes {
            // A declaration is not a namespaced attribute of its own element:
            // `xmlns:x` has the prefix `xmlns`, which no binding defines.
            if name == "xmlns" || name.starts_with("xmlns:") {
                self.document
                    .set_attribute_preserving_case(element, &name, &value)
                    .ok()?;
                continue;
            }
            let (prefix, local) = split_name(&name);
            match prefix {
                None => {
                    self.document
                        .set_attribute_preserving_case(element, local, &value)
                        .ok()?;
                }
                Some(prefix) => {
                    let namespace = self.resolve(Some(prefix))?;
                    self.document
                        .set_attribute_ns(
                            element,
                            namespace.as_deref().unwrap_or(""),
                            Some(prefix),
                            local,
                            &value,
                        )
                        .ok()?;
                }
            }
        }
        Some(element)
    }

    /// Pushes the `xmlns` bindings of `attributes` on the scope.
    fn push_bindings(&mut self, attributes: &[(String, String)]) -> Option<()> {
        for (name, value) in attributes {
            if name == "xmlns" {
                self.scope.push((String::new(), value.clone()));
            } else if let Some(prefix) = name.strip_prefix("xmlns:") {
                self.scope.push((prefix.to_owned(), value.clone()));
            }
        }
        Some(())
    }

    /// Resolves `prefix` in the current scope.
    fn resolve(&self, prefix: Option<&str>) -> Option<Option<String>> {
        let Some(prefix) = prefix else {
            return Some(self.default_namespace());
        };
        if prefix == "xml" {
            return Some(Some(XML_NAMESPACE.to_owned()));
        }
        self.scope
            .iter()
            .rev()
            .find(|(name, _)| name == prefix)
            .map(|(_, uri)| Some(uri.clone()))
    }

    /// Returns the default namespace in scope, or `None` when it is empty.
    fn default_namespace(&self) -> Option<String> {
        self.scope
            .iter()
            .rev()
            .find(|(name, _)| name.is_empty())
            .and_then(|(_, uri)| (!uri.is_empty()).then(|| uri.clone()))
    }

    /// Reads a text run and decodes its references.
    ///
    /// XML replaces `\r\n` and `\r` with one `\n`, and the sequence `]]>` may
    /// not appear in character data.
    fn text(&mut self) -> Option<String> {
        let mut text = String::new();
        loop {
            if self.starts_with("]]>") {
                return None;
            }
            match self.peek()? {
                '<' => return Some(text),
                '&' => {
                    self.bump();
                    text.push(self.reference()?);
                }
                '\r' => {
                    self.line_end()?;
                    text.push('\n');
                }
                character => {
                    self.bump();
                    text.push(character);
                }
            }
        }
    }

    /// Reads one entity or character reference after its `&`.
    ///
    /// An entity declared in the internal subset is not expanded: a
    /// non-validating parser reads the subset but does not build the entity
    /// table, so the reference is not well formed here.
    fn reference(&mut self) -> Option<char> {
        let end = self.source[self.position..].find(';')? + self.position;
        let name = &self.source[self.position..end];
        self.position = end + 1;
        match name {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => {
                let digits = name.strip_prefix('#')?;
                let code = match digits.strip_prefix('x') {
                    Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                    None => digits.parse().ok()?,
                };
                char::from_u32(code).filter(|character| *character != '\0')
            }
        }
    }

    /// Reads a comment.
    fn comment(&mut self) -> Option<NodeId> {
        self.expect("<!--")?;
        let end = self.source[self.position..].find("-->")? + self.position;
        let text = &self.source[self.position..end];
        if text.contains("--") || text.ends_with('-') {
            return None;
        }
        self.position = end + 3;
        Some(self.document.create_comment(text))
    }

    /// Reads a CDATA section as a text node.
    ///
    /// `Document` has no CDATA node kind, so the section becomes text: the
    /// characters reach the tree, and the node stays a text node.
    fn cdata(&mut self) -> Option<NodeId> {
        self.expect("<![CDATA[")?;
        let end = self.source[self.position..].find("]]>")? + self.position;
        let text = &self.source[self.position..end];
        self.position = end + 3;
        // A CDATA section keeps its markup characters but still follows the
        // line-end rule of XML: `\r\n` and `\r` become one `\n`.
        let text = if text.contains('\r') {
            text.replace("\r\n", "\n").replace('\r', "\n")
        } else {
            text.to_owned()
        };
        Some(self.document.create_text(&text))
    }

    /// Reads a processing instruction.
    fn processing_instruction(&mut self) -> Option<NodeId> {
        self.expect("<?")?;
        let target = self.name()?;
        self.skip_whitespace();
        let end = self.source[self.position..].find("?>")? + self.position;
        // The data runs up to `?>`, and a lone `>` is part of it: only the pair
        // ends the instruction.
        let data = &self.source[self.position..end];
        self.position = end + 2;
        Some(self.document.create_processing_instruction(&target, data))
    }

    /// Reads a doctype with an optional public and system identifier.
    fn doctype(&mut self) -> Option<NodeId> {
        self.expect("<!DOCTYPE")?;
        self.skip_whitespace();
        let name = self.name()?;
        self.skip_whitespace();
        let (mut public_id, mut system_id) = (None, None);
        if self.eat("PUBLIC") {
            self.skip_whitespace();
            public_id = Some(self.quoted()?);
            self.skip_whitespace();
            system_id = Some(self.quoted()?);
        } else if self.eat("SYSTEM") {
            self.skip_whitespace();
            system_id = Some(self.quoted()?);
        }
        self.skip_whitespace();
        // The internal subset is skipped whole: it may declare entities and
        // hold `]` or `>` inside a quoted literal, so a scan counts the
        // brackets and steps over each quoted value.
        if self.eat("[") {
            self.internal_subset()?;
        }
        self.skip_whitespace();
        self.expect(">")?;
        let optional = |value: Option<String>| value.map(String::into_boxed_str);
        let doctype = Doctype::with_ids(
            name.into_boxed_str(),
            optional(public_id),
            optional(system_id),
        );
        Some(self.document.create_doctype(doctype))
    }

    /// Skips an internal subset after its `[`, up to the `]` that closes it.
    fn internal_subset(&mut self) -> Option<()> {
        let mut depth = 1usize;
        while let Some(character) = self.bump() {
            match character {
                '"' | '\'' => self.skip_literal(character)?,
                '[' => depth += 1,
                ']' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some(());
                    }
                }
                _ => {}
            }
        }
        None
    }

    /// Skips the rest of a quoted literal, after its opening quote.
    fn skip_literal(&mut self, quote: char) -> Option<()> {
        while let Some(character) = self.bump() {
            if character == quote {
                return Some(());
            }
        }
        None
    }

    /// Skips the XML declaration up to its `?>`.
    fn skip_declaration(&mut self) -> Option<()> {
        let end = self.source[self.position..].find("?>")? + self.position;
        self.position = end + 2;
        Some(())
    }

    /// Reads a quoted value.
    fn quoted(&mut self) -> Option<String> {
        let quote = self.bump()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let end = self.source[self.position..].find(quote)? + self.position;
        let value = &self.source[self.position..end];
        self.position = end + 1;
        Some(value.to_owned())
    }

    /// Reads an attribute value, which may hold references but not `<`.
    ///
    /// XML normalizes a literal line break and a tab of an attribute value to
    /// one space, so `a="x\ny"` reads back as `x y`.
    fn attribute_value(&mut self) -> Option<String> {
        let quote = self.bump()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let mut value = String::new();
        loop {
            match self.peek()? {
                '<' => return None,
                character if character == quote => {
                    self.bump();
                    return Some(value);
                }
                '&' => {
                    self.bump();
                    value.push(self.reference()?);
                }
                '\r' | '\n' | '\t' => {
                    self.line_end();
                    value.push(' ');
                }
                character => {
                    self.bump();
                    value.push(character);
                }
            }
        }
    }

    /// Reads one line end, as `\r\n`, `\r` or `\n`.
    fn line_end(&mut self) -> Option<()> {
        let character = self.bump()?;
        if character == '\r' && self.peek() == Some('\n') {
            self.bump();
        }
        Some(())
    }

    /// Reads an XML `Name`: a name start character, then name characters.
    fn name(&mut self) -> Option<String> {
        let start = self.position;
        if !self.peek().is_some_and(is_name_start) {
            return None;
        }
        self.bump();
        while self.peek().is_some_and(is_name_char) {
            self.bump();
        }
        Some(self.source[start..self.position].to_owned())
    }

    /// Skips whitespace.
    fn skip_whitespace(&mut self) {
        while let Some(character) = self.peek() {
            if !character.is_whitespace() {
                break;
            }
            self.bump();
        }
    }

    /// Returns the next character without reading it.
    fn peek(&self) -> Option<char> {
        self.source[self.position..].chars().next()
    }

    /// Reads one character and returns it.
    fn bump(&mut self) -> Option<char> {
        let character = self.peek()?;
        self.position += character.len_utf8();
        Some(character)
    }

    /// Returns whether the next characters are `text`.
    fn starts_with(&self, text: &str) -> bool {
        self.source[self.position..].starts_with(text)
    }

    /// Reads `text` when it is next.
    fn eat(&mut self, text: &str) -> bool {
        if self.starts_with(text) {
            self.position += text.len();
            return true;
        }
        false
    }

    /// Reads `text` and fails when it is not next.
    fn expect(&mut self, text: &str) -> Option<()> {
        self.eat(text).then_some(())
    }

    /// Returns whether the input is fully read.
    fn at_end(&self) -> bool {
        self.position >= self.source.len()
    }
}

/// XML's `NameStartChar` production, narrowed to the ranges that a web page
/// uses: letters, `_`, `:` and the non-ASCII ranges of the production.
fn is_name_start(character: char) -> bool {
    character == ':'
        || character == '_'
        || character.is_ascii_alphabetic()
        || matches!(character as u32,
            0xC0..=0xD6 | 0xD8..=0xF6 | 0xF8..=0x2FF | 0x370..=0x37D | 0x37F..=0x1FFF
            | 0x200C..=0x200D | 0x2070..=0x218F | 0x2C00..=0x2FEF | 0x3001..=0xD7FF
            | 0xF900..=0xFDCF | 0xFDF0..=0xFFFD | 0x10000..=0xEFFFF)
}

/// XML's `NameChar` production: a name start character, a digit, `-`, `.`,
/// `\u{B7}` or one of the two combining ranges.
fn is_name_char(character: char) -> bool {
    is_name_start(character)
        || character.is_ascii_digit()
        || character == '-'
        || character == '.'
        || matches!(character as u32, 0xB7 | 0x300..=0x36F | 0x203F..=0x2040)
}

/// Splits a qualified name into its prefix and its local name.
fn split_name(qualified: &str) -> (Option<&str>, &str) {
    match qualified.split_once(':') {
        Some((prefix, local)) => (Some(prefix), local),
        None => (None, qualified),
    }
}
