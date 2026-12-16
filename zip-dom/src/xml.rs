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
//! keeps its own node kind, so the DOM reads it with type 4.
//!
//! The parser follows the line-end and attribute-value normalization rules of
//! XML 1.0: `\r\n` and `\r` read back as `\n`, and a literal line break or tab
//! of an attribute value reads back as one space. A general entity of the
//! internal subset is expanded, and its replacement text goes back into the
//! input, so the markup it may hold is parsed as markup. A parameter entity and
//! an external entity are skipped, as a non-validating parser does.

use std::borrow::Cow;

use crate::{Doctype, Document, NodeId};

/// The deepest element nesting a document may have.
///
/// The parser walks elements by recursion, so a hostile document must not be
/// able to exhaust the stack.
const DEPTH_LIMIT: usize = 512;

/// The namespace of the `xml` prefix, which needs no declaration.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The XHTML namespace, where a `template` element keeps its children in its
/// contents fragment even in an XML document.
const HTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// The SVG namespace, where a `script` element runs like an XHTML one.
const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";

/// The namespace of a namespace declaration attribute.
///
/// `xmlns` and `xmlns:x` are attributes in this namespace, so a lookup of a
/// prefix reads a declaration back from the attribute list of its element.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// How many entity references one parse may expand.
///
/// A recursive declaration such as `<!ENTITY a "&a;">` would otherwise read
/// for ever, because each expansion puts the reference back into the input.
const EXPANSION_LIMIT: usize = 64;

/// Parses `input` into a new XML document.
///
/// Returns `None` when the text is not well formed. The root is the XML kind of
/// [`Document::new_xml`], so the content type is `application/xml` and an
/// element name keeps its case.
#[must_use]
pub fn parse_xml(input: &str) -> Option<Document> {
    let mut document = Document::new_xml();
    let root = document.root();
    parse_xml_into(&mut document, root, input)?;
    Some(document)
}

/// Parses `input` as XML content with `bindings` in scope.
///
/// `createContextualFragment` uses this for an XML document: the markup is a
/// run of nodes, not a whole document, and a prefix resolves against the
/// namespaces in scope at the context element. Returns `None` when the text is
/// not well formed.
#[must_use]
pub fn parse_xml_fragment(input: &str, bindings: &[(String, String)]) -> Option<Document> {
    let mut document = Document::new_xml();
    let root = document.root();
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document: &mut document,
        root,
        scope: bindings.to_vec(),
        entities: Vec::new(),
        expanded: 0,
        hooks: None,
    };
    parser.fragment()?;
    Some(document)
}

/// Receives the tree writes and the scripts of a live XML parse.
///
/// The engine uses it to announce parser insertions to `MutationObserver` and
/// to run an XHTML `script` element when the parser reaches its end tag. A
/// parse without hooks runs the document and writes the tree only.
pub trait XmlParseHooks {
    /// Notes that `child` was appended to `parent` after `previous`.
    fn child_inserted(&mut self, parent: NodeId, child: NodeId, previous: Option<NodeId>);

    /// Runs the script element `element` against `document`.
    fn run_script(&mut self, document: &mut Document, element: NodeId, source: &str);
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
        source: Cow::Borrowed(input),
        position: 0,
        document,
        root,
        scope: Vec::new(),
        entities: Vec::new(),
        expanded: 0,
        hooks: None,
    };
    parser.document()
}

/// Parses `input` as the children of `root` and calls `hooks` for its writes
/// and its XHTML scripts.
///
/// `root` must be an empty document root. Returns `None` when the text is not
/// well formed.
pub fn parse_xml_into_with_hooks(
    document: &mut Document,
    root: NodeId,
    input: &str,
    hooks: &mut dyn XmlParseHooks,
) -> Option<()> {
    if !document.is_document_root(root) {
        return None;
    }
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document,
        root,
        scope: Vec::new(),
        entities: Vec::new(),
        expanded: 0,
        hooks: Some(hooks),
    };
    parser.document()
}

/// One `prefix` to `uri` binding; the empty prefix is the default namespace.
type Binding = (String, String);

/// One decoded reference, read after its `&`.
enum Reference {
    /// The single character that a predefined or numeric reference names.
    Character(char),
    /// The replacement text of a general entity of the internal subset.
    Entity(String),
}

/// The state of one parse.
struct Parser<'a, 'd, 'h> {
    source: Cow<'a, str>,
    position: usize,
    document: &'d mut Document,
    root: NodeId,
    scope: Vec<Binding>,
    /// The general entities of the internal subset, by name.
    entities: Vec<(String, String)>,
    /// How many entity references the parse expanded so far.
    expanded: usize,
    /// The optional hooks of a live parse.
    hooks: Option<&'h mut dyn XmlParseHooks>,
}

impl Parser<'_, '_, '_> {
    /// Appends `child` to `parent` and tells the hooks of the write.
    fn append(&mut self, parent: NodeId, child: NodeId) -> Option<()> {
        let previous = self
            .document
            .node(parent)
            .and_then(|node| node.children().last().copied());
        self.document.append_child(parent, child).ok()?;
        let hooks = self.hooks.take();
        if let Some(hook) = hooks {
            hook.child_inserted(parent, child, previous);
            self.hooks = Some(hook);
        }
        Some(())
    }

    /// Runs the XHTML or SVG script element `node` when it has just connected.
    fn maybe_script(&mut self, node: NodeId) {
        let is_script = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                (element.namespace_uri() == HTML_NAMESPACE
                    || element.namespace_uri() == SVG_NAMESPACE)
                    && element.name() == "script"
            });
        if !is_script {
            return;
        }
        let source = self.document.text_content(node).unwrap_or_default();
        let hooks = self.hooks.take();
        if let Some(hook) = hooks {
            hook.run_script(self.document, node, &source);
            self.hooks = Some(hook);
        }
    }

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
                self.append(self.root, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<!DOCTYPE") {
                if root_element.is_some() {
                    return None;
                }
                let node = self.doctype()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<") {
                if root_element.is_some() {
                    return None;
                }
                let depth = 0;
                let node = self.element_into(self.root, depth)?;
                self.maybe_script(node);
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
    ///
    /// The element joins `parent` right after its start tag, before its content
    /// is read, as a browser inserts it. A script in its content therefore sees
    /// the element in the document, and the hooks of a live parse receive the
    /// writes in document order.
    fn element_into(&mut self, parent: NodeId, depth: usize) -> Option<NodeId> {
        if depth > DEPTH_LIMIT {
            return None;
        }
        self.expect("<")?;
        let qualified = self.qname()?;
        let qualified_name = qualified.as_str();
        let mut attributes: Vec<(String, String)> = Vec::new();
        loop {
            self.skip_whitespace();
            if self.eat("/>") {
                let element = self.build(qualified_name, attributes)?;
                self.append(parent, element)?;
                self.content_target(element)?;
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
            let name = self.qname()?;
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
        self.append(parent, element)?;
        let target = self.content_target(element)?;
        loop {
            if self.at_end() {
                return None;
            }
            if self.starts_with("</") {
                self.position += 2;
                let closing = self.qname()?;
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
                self.append(target, node)?;
            } else if self.starts_with("<![CDATA[") {
                let node = self.cdata()?;
                self.append(target, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(target, node)?;
            } else if self.starts_with("<") {
                let node = self.element_into(target, depth + 1)?;
                self.maybe_script(node);
            } else {
                let text = self.text()?;
                let node = self.document.create_text(&text);
                self.append(target, node)?;
            }
        }
    }

    /// Returns the node that receives the children of `element`: a `template`
    /// in the XHTML namespace has a contents fragment, as in an HTML document.
    fn content_target(&mut self, element: NodeId) -> Option<NodeId> {
        let is_template = self
            .document
            .node(element)
            .and_then(|node| node.data().as_element())
            .is_some_and(|item| {
                item.namespace_uri() == HTML_NAMESPACE && item.name() == "template"
            });
        if !is_template {
            return Some(element);
        }
        let contents = self.document.create_template_contents();
        self.append(element, contents)?;
        Some(contents)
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
            // A declaration lives in the XMLNS namespace: `xmlns` has the
            // local name `xmlns` and no prefix, and `xmlns:x` has the prefix
            // `xmlns` and the local name `x`. Keeping it out of that namespace
            // hides the declaration from `lookupPrefix` and
            // `lookupNamespaceURI`.
            if name == "xmlns" || name.starts_with("xmlns:") {
                match name.split_once(':') {
                    Some((_, local)) => self.document.set_attribute_ns(
                        element,
                        XMLNS_NAMESPACE,
                        Some("xmlns"),
                        local,
                        &value,
                    ),
                    None => self.document.set_attribute_ns(
                        element,
                        XMLNS_NAMESPACE,
                        None,
                        "xmlns",
                        &value,
                    ),
                }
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
                // The `xmlns` prefix is reserved, and `xml` may only name its
                // own namespace.
                if prefix == "xmlns" || (prefix == "xml" && value != XML_NAMESPACE) {
                    return None;
                }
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
                    match self.reference()? {
                        Reference::Character(character) => text.push(character),
                        // The replacement text goes back into the input, so the
                        // markup it may hold is read as markup.
                        Reference::Entity(value) => self.expand(&value)?,
                    }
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
    /// The five predefined entities, a numeric reference and a general entity
    /// of the internal subset are read. A name that none of them declares is a
    /// parse error.
    fn reference(&mut self) -> Option<Reference> {
        let end = self.source[self.position..].find(';')? + self.position;
        let name = self.source[self.position..end].to_owned();
        self.position = end + 1;
        let character = match name.as_str() {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => None,
        };
        if let Some(character) = character {
            return Some(Reference::Character(character));
        }
        if let Some(digits) = name.strip_prefix('#') {
            let code = match digits.strip_prefix('x') {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => digits.parse().ok()?,
            };
            let character = char::from_u32(code).filter(|character| *character != '\0')?;
            return Some(Reference::Character(character));
        }
        let (_, value) = self
            .entities
            .iter()
            .find(|(declared, _)| *declared == name)?;
        Some(Reference::Entity(value.clone()))
    }

    /// Puts `value` back into the input at the read position.
    ///
    /// The parse reads the replacement text next, so markup it holds becomes
    /// part of the tree and a nested reference is resolved in turn.
    fn expand(&mut self, value: &str) -> Option<()> {
        self.expanded += 1;
        if self.expanded > EXPANSION_LIMIT {
            return None;
        }
        self.source
            .to_mut()
            .replace_range(self.position..self.position, value);
        Some(())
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

    /// Reads a CDATA section as its own node.
    ///
    /// The section keeps the node type the DOM gives it, so a script reads
    /// `nodeType` 4 and the name `#cdata-section`, and its characters need no
    /// escape.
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
        Some(self.document.create_cdata(&text))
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

    /// Reads an internal subset after its `[`, up to the `]` that closes it.
    ///
    /// A general entity declaration joins the entity table of this parse.
    /// Every other declaration, and a parameter or external entity, is skipped.
    fn internal_subset(&mut self) -> Option<()> {
        loop {
            self.skip_whitespace();
            if self.eat("]") {
                return Some(());
            }
            if self.at_end() {
                return None;
            }
            if self.starts_with("<!ENTITY") {
                self.entity_declaration()?;
            } else if self.starts_with("<!--") {
                self.skip_comment()?;
            } else if self.eat("%") {
                // A parameter entity reference is not expanded here, so its
                // name and terminator are stepped over.
                self.name()?;
                self.expect(";")?;
            } else if self.starts_with("<!") || self.starts_with("<?") || self.starts_with("<") {
                self.skip_markup_declaration()?;
            } else {
                // A malformed subset still ends at its `]`, so the loop reads
                // one character and tries again.
                self.bump()?;
            }
        }
    }

    /// Skips one comment of the internal subset.
    fn skip_comment(&mut self) -> Option<()> {
        self.expect("<!--")?;
        let end = self.source[self.position..].find("-->")? + self.position;
        self.position = end + 3;
        Some(())
    }

    /// Reads one `<!ENTITY name "value">` declaration of the internal subset.
    ///
    /// An entity with an external identifier, and a parameter entity, are
    /// skipped: this parser reads no other resource and expands no parameter.
    fn entity_declaration(&mut self) -> Option<()> {
        self.expect("<!ENTITY")?;
        self.skip_whitespace();
        if self.peek() == Some('%') {
            return self.skip_markup_declaration();
        }
        let name = self.name()?;
        self.skip_whitespace();
        if self.starts_with("SYSTEM") || self.starts_with("PUBLIC") {
            return self.skip_markup_declaration();
        }
        let value = self.quoted()?;
        self.skip_whitespace();
        self.expect(">")?;
        if !self.entities.iter().any(|(declared, _)| *declared == name) {
            self.entities.push((name, value));
        }
        Some(())
    }

    /// Skips one markup declaration up to its closing `>`, over its literals.
    fn skip_markup_declaration(&mut self) -> Option<()> {
        loop {
            match self.bump()? {
                '"' | '\'' => self.skip_literal_quote()?,
                '>' => return Some(()),
                _ => {}
            }
        }
    }

    /// Skips the literal that starts with the last character read.
    fn skip_literal_quote(&mut self) -> Option<()> {
        let quote = self.source[..self.position].chars().next_back()?;
        self.skip_literal(quote)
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
                    match self.reference()? {
                        Reference::Character(character) => value.push(character),
                        // A replacement text inside an attribute value is
                        // literal: its markup is not read as markup here.
                        Reference::Entity(entity) => value.push_str(&entity),
                    }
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

    /// Reads a run of content, as the children of a fragment root.
    ///
    /// A fragment has no prolog and no end tag of its own, so the loop stops at
    /// the end of the input and a stray end tag is not well formed.
    fn fragment(&mut self) -> Option<()> {
        loop {
            if self.at_end() {
                return Some(());
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<![CDATA[") {
                let node = self.cdata()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(self.root, node)?;
            } else if self.starts_with("</") {
                return None;
            } else if self.starts_with("<") {
                self.element_into(self.root, 0)?;
            } else {
                let text = self.text()?;
                let node = self.document.create_text(&text);
                self.append(self.root, node)?;
            }
        }
    }

    /// Reads an XML `QName`: a `Name` with at most one colon and no empty part.
    ///
    /// Namespaces in XML gives an element or attribute name the `QName`
    /// production, so `:test`, `a:` and `a:b:c` are not well formed.
    fn qname(&mut self) -> Option<String> {
        let name = self.name()?;
        let mut parts = name.split(':');
        let prefix = parts.next()?;
        match parts.next() {
            None => Some(name),
            Some(local) => {
                if prefix.is_empty() || local.is_empty() || parts.next().is_some() {
                    return None;
                }
                Some(name)
            }
        }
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
