//! Tree construction for the supported HTML subset.
//!
//! [`parse_document`] drives the tokenizer and sends every token to the active
//! insertion mode. The mode handlers live in [`modes`] and [`body`]; element
//! classification lives in [`rules`]; formatting recovery lives in
//! [`formatting`] and [`adoption`]. This module owns the open element stack,
//! the list of active formatting elements, the document and the implied `html`,
//! `head` and `body` elements.

mod adoption;
mod body;
mod formatting;
mod modes;
mod rules;

use crate::token::Token;
use crate::tokenizer::Tokenizer;
use formatting::ActiveFormatting;
use rules::is_scope_boundary;
use zip_dom::{Document, NodeId};

/// Parses HTML text into a document.
pub fn parse_document(input: &str) -> Document {
    let mut builder = TreeBuilder::new();
    let mut tokenizer = Tokenizer::new(input);
    loop {
        let token = tokenizer.next_token();
        let eof = matches!(token, Token::Eof);
        builder.process(token);
        if eof {
            break;
        }
    }
    builder.finish()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    BeforeHead,
    InHead,
    AfterHead,
    InBody,
}

struct TreeBuilder {
    document: Document,
    open: Vec<NodeId>,
    active: ActiveFormatting,
    html: Option<NodeId>,
    head: Option<NodeId>,
    body: Option<NodeId>,
    mode: Mode,
}

impl TreeBuilder {
    fn new() -> Self {
        Self {
            document: Document::new(),
            open: Vec::new(),
            active: ActiveFormatting::default(),
            html: None,
            head: None,
            body: None,
            mode: Mode::BeforeHead,
        }
    }

    fn process(&mut self, token: Token) {
        match self.mode {
            Mode::BeforeHead => self.process_before_head(token),
            Mode::InHead => self.process_in_head(token),
            Mode::AfterHead => self.process_after_head(token),
            Mode::InBody => self.process_in_body(token),
        }
    }

    fn ensure_html(&mut self) -> NodeId {
        if let Some(html) = self.html {
            return html;
        }
        let html = self.document.create_element("html");
        self.attach(self.document.root(), html);
        self.html = Some(html);
        if self.open.is_empty() {
            self.open.push(html);
        }
        html
    }

    fn ensure_head(&mut self) -> NodeId {
        if let Some(head) = self.head {
            return head;
        }
        let html = self.ensure_html();
        let head = self.document.create_element("head");
        self.attach(html, head);
        self.head = Some(head);
        head
    }

    fn ensure_body(&mut self) -> NodeId {
        if let Some(body) = self.body {
            return body;
        }
        let html = self.ensure_html();
        let body = self.document.create_element("body");
        self.attach(html, body);
        self.body = Some(body);
        body
    }

    fn open_head(&mut self) {
        let html = self.ensure_html();
        let head = self.ensure_head();
        self.open = vec![html, head];
        self.mode = Mode::InHead;
    }

    fn leave_head(&mut self) {
        self.open.truncate(1);
        self.mode = Mode::AfterHead;
    }

    fn enter_body(&mut self) {
        let html = self.ensure_html();
        self.ensure_head();
        let body = self.ensure_body();
        self.open = vec![html, body];
        self.mode = Mode::InBody;
    }

    fn finish(mut self) -> Document {
        self.ensure_html();
        self.ensure_head();
        self.ensure_body();
        self.document
    }

    fn current(&self) -> NodeId {
        *self.open.last().expect("open element stack is never empty")
    }

    fn element_name(&self, node: NodeId) -> Option<&str> {
        self.document.element_name(node)
    }

    fn on_stack(&self, node: NodeId) -> bool {
        self.open.contains(&node)
    }

    fn stack_index(&self, node: NodeId) -> Option<usize> {
        self.open.iter().position(|&candidate| candidate == node)
    }

    fn remove_from_stack(&mut self, node: NodeId) {
        self.open.retain(|&candidate| candidate != node);
    }

    /// Returns `true` when `node` is in scope: no scope boundary sits above it.
    fn in_scope(&self, node: NodeId) -> bool {
        for &candidate in self.open.iter().rev() {
            if candidate == node {
                return true;
            }
            if self.element_name(candidate).is_some_and(is_scope_boundary) {
                return false;
            }
        }
        false
    }

    /// Returns `true` when the open `p` element is in button scope.
    ///
    /// Button scope is the default scope with `button` as an extra boundary, so
    /// a `button` above the `p` keeps it out of scope.
    fn paragraph_in_button_scope(&self) -> bool {
        for &candidate in self.open.iter().rev() {
            match self.element_name(candidate) {
                Some("p") => return true,
                Some("button") => return false,
                Some(name) if is_scope_boundary(name) => return false,
                _ => {}
            }
        }
        false
    }

    /// Copies the name and attributes of `node` for a replacement element.
    fn attributes_of(&self, node: NodeId) -> Vec<(String, String)> {
        self.document
            .node(node)
            .and_then(|node| node.as_element())
            .map(|element| {
                element
                    .attributes()
                    .iter()
                    .map(|attribute| (attribute.name().to_owned(), attribute.value().to_owned()))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn create_element(&mut self, name: &str, attributes: Vec<(String, String)>) -> NodeId {
        let element = self.document.create_element(name);
        self.apply_attributes(element, attributes);
        element
    }

    fn apply_attributes(&mut self, node: NodeId, attributes: Vec<(String, String)>) {
        for (name, value) in attributes {
            self.document
                .set_attribute(node, &name, &value)
                .expect("tokenizer produces valid attribute names");
        }
    }

    /// Applies the attributes of a repeated `html` or `body` start tag.
    ///
    /// The tree construction rules add an attribute only when the element has
    /// no attribute with that name, so the first value wins and a later value
    /// for the same name is ignored.
    fn merge_attributes(&mut self, node: NodeId, attributes: Vec<(String, String)>) {
        for (name, value) in attributes {
            if self.document.attribute(node, &name).is_some() {
                continue;
            }
            self.document
                .set_attribute(node, &name, &value)
                .expect("tokenizer produces valid attribute names");
        }
    }

    fn append_element(&mut self, name: &str, attributes: Vec<(String, String)>) -> NodeId {
        let element = self.create_element(name, attributes);
        self.attach(self.current(), element);
        self.open.push(element);
        element
    }

    fn append_text(&mut self, text: &str) {
        self.document
            .append_text(self.current(), text)
            .expect("tree builder appends text to a container");
    }

    fn attach(&mut self, parent: NodeId, child: NodeId) {
        self.document
            .append_child(parent, child)
            .expect("tree builder creates valid parent and child links");
    }

    fn close_element(&mut self, name: &str) -> bool {
        let found = self.open.iter().rposition(|&node| {
            self.document
                .element_name(node)
                .is_some_and(|element| element == name)
        });
        match found {
            Some(position) if position > 0 => {
                self.open.truncate(position);
                true
            }
            _ => false,
        }
    }

    fn close_openings(&mut self, names: &[&str]) {
        let found = self.open.iter().rposition(|&node| {
            self.document
                .element_name(node)
                .is_some_and(|element| names.contains(&element))
        });
        if let Some(position) = found {
            if position > 0 {
                self.open.truncate(position);
            }
        }
    }
}
