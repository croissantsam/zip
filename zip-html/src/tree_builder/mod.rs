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
mod foreign;
mod formatting;
mod modes;
mod rules;
mod table;

use crate::token::Token;
use crate::tokenizer::Tokenizer;
use formatting::ActiveFormatting;
use rules::is_scope_boundary;
use zip_dom::{Document, Element, Namespace, NodeId};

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
    InHeadNoscript,
    InTemplate,
    AfterHead,
    InBody,
    InFrameset,
    InTable,
    InTableBody,
    InRow,
    InCell,
    InColumnGroup,
    InCaption,
}

struct TreeBuilder {
    document: Document,
    open: Vec<NodeId>,
    active: ActiveFormatting,
    html: Option<NodeId>,
    head: Option<NodeId>,
    body: Option<NodeId>,
    mode: Mode,
    after_body: bool,
    after_html: bool,
    frameset_ok: bool,
    frameset: Option<NodeId>,
    quirks: bool,
    foster: bool,
    /// The insertion mode to return to for each open template element.
    template_modes: Vec<Mode>,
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
            after_body: false,
            after_html: false,
            frameset_ok: true,
            frameset: None,
            quirks: false,
            foster: false,
            template_modes: Vec::new(),
        }
    }

    fn process(&mut self, token: Token) {
        match self.mode {
            Mode::BeforeHead => self.process_before_head(token),
            Mode::InHead => self.process_in_head(token),
            Mode::InHeadNoscript => self.process_in_head_noscript(token),
            Mode::InTemplate => self.process_in_template(token),
            Mode::AfterHead => self.process_after_head(token),
            Mode::InBody => self.process_in_body(token),
            Mode::InFrameset => self.process_in_frameset(token),
            Mode::InTable => self.process_in_table(token),
            Mode::InTableBody => self.process_in_table_body(token),
            Mode::InRow => self.process_in_row(token),
            Mode::InCell => self.process_in_cell(token),
            Mode::InColumnGroup => self.process_in_column_group(token),
            Mode::InCaption => self.process_in_caption(token),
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

    /// Picks the mode that matches the current open element.
    fn reset_insertion_mode(&mut self) {
        for node in self.open.iter().rev() {
            let Some(name) = self.element_name(*node).map(str::to_owned) else {
                // A template contents node holds the node the modes belong to.
                self.mode = self.template_modes.last().copied().unwrap_or(Mode::InBody);
                return;
            };
            self.mode = match name.as_str() {
                "td" | "th" => Mode::InCell,
                "tr" => Mode::InRow,
                "tbody" | "thead" | "tfoot" => Mode::InTableBody,
                "caption" => Mode::InCaption,
                "colgroup" => Mode::InColumnGroup,
                "table" => Mode::InTable,
                "template" => self.template_modes.last().copied().unwrap_or(Mode::InBody),
                "head" => Mode::InHead,
                "body" => Mode::InBody,
                "html" => Mode::BeforeHead,
                _ => continue,
            };
            return;
        }
        self.mode = Mode::InBody;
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
        // A document with a frameset has no body.
        if self.frameset.is_none() {
            self.ensure_body();
        }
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

    /// Returns the current open element, when it is an element.
    fn current_element(&self) -> Option<&Element> {
        self.document.node(self.current())?.as_element()
    }

    /// Returns the namespace of the current element.
    fn current_namespace(&self) -> Namespace {
        self.current_element()
            .map(Element::namespace)
            .unwrap_or(Namespace::Html)
    }

    /// Returns `true` when a tag here belongs to foreign content.
    ///
    /// Children of an SVG or MathML integration point are HTML again, so they
    /// are handled by the body mode.
    fn current_is_foreign(&self) -> bool {
        self.current_element().is_some_and(|element| {
            element.namespace() != Namespace::Html
                && !foreign::is_integration_point(element.namespace(), element.name())
        })
    }

    /// Closes every open foreign element, back to an HTML element.
    fn pop_foreign(&mut self) {
        while self.open.len() > 1 {
            match self.current_element().map(Element::namespace) {
                Some(Namespace::Html) | None => break,
                _ => {
                    self.open.pop();
                }
            }
        }
    }

    /// Closes a foreign element by name, and the elements above it.
    fn close_foreign(&mut self, name: &str) {
        let found = self.open.iter().rposition(|&node| {
            self.document
                .element_name(node)
                .is_some_and(|element| element.eq_ignore_ascii_case(name))
        });
        if let Some(position) = found {
            if position > 1 {
                self.open.truncate(position);
            }
        }
    }

    /// Returns `true` when an open element named `name` is in scope.
    fn named_in_scope(&self, name: &str) -> bool {
        for &candidate in self.open.iter().rev() {
            match self.element_name(candidate) {
                Some(element) if element == name => return true,
                Some(element) if is_scope_boundary(element) => return false,
                _ => {}
            }
        }
        false
    }

    /// Pops the elements that an implied end tag closes.
    ///
    /// The walk stops at the first element that is not in that set, and at an
    /// element named `except` when one is given.
    fn close_implied_end_tags(&mut self, except: Option<&str>) {
        while self.open.len() > 1 {
            let Some(&top) = self.open.last() else {
                break;
            };
            let Some(name) = self.element_name(top).map(str::to_owned) else {
                break;
            };
            if !rules::is_implied_end(&name) || except == Some(name.as_str()) {
                break;
            }
            self.open.pop();
        }
    }

    /// Returns the node that receives a comment or processing instruction.
    ///
    /// After `</body>` those nodes belong to the `html` element, and after
    /// `</html>` they belong to the document.
    fn comment_parent(&self) -> NodeId {
        if self.after_html {
            return self.document.root();
        }
        if self.after_body {
            if let Some(html) = self.html {
                return html;
            }
        }
        self.current()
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
        self.attach_open(element);
        self.open.push(element);
        element
    }

    /// Attaches a node to the current element, or before the open table when
    /// foster parenting is on.
    fn attach_open(&mut self, child: NodeId) {
        let table = self.open_table();
        if self.foster {
            if let Some(parent) = table.and_then(|table| self.document.node(table)?.parent()) {
                if self.document.insert_before(parent, child, table).is_ok() {
                    return;
                }
            }
        }
        self.attach(self.current(), child);
    }

    /// Returns the innermost open `table` element.
    fn open_table(&self) -> Option<NodeId> {
        self.open
            .iter()
            .rev()
            .copied()
            .find(|&node| self.element_name(node) == Some("table"))
    }

    fn append_text(&mut self, text: &str) {
        let table = self.open_table();
        if self.foster {
            if let Some(parent) = table.and_then(|table| self.document.node(table)?.parent()) {
                let node = self.document.create_text(text);
                if self.document.insert_before(parent, node, table).is_ok() {
                    return;
                }
            }
        }
        self.document
            .append_text(self.current(), text)
            .expect("tree builder appends text to a container");
    }

    /// Records a marker in the list of active formatting elements.
    fn push_marker(&mut self) {
        self.active.push_marker();
    }

    /// Drops the active formatting elements above the last marker.
    fn clear_to_marker(&mut self) {
        self.active.clear_to_marker();
    }

    fn attach(&mut self, parent: NodeId, child: NodeId) {
        self.document
            .append_child(parent, child)
            .expect("tree builder creates valid parent and child links");
    }

    /// Closes the nearest open element named `name`, without a special check.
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

    /// Closes an open list item or definition item, and the elements above it.
    ///
    /// A special element other than `address`, `div` or `p` stops the walk, so a
    /// `search` between the list items keeps the first item open.
    fn close_list_item(&mut self, names: &[&str]) {
        for position in (0..self.open.len()).rev() {
            let Some(&node) = self.open.get(position) else {
                break;
            };
            let Some(element) = self.element_name(node).map(str::to_owned) else {
                break;
            };
            if names.contains(&element.as_str()) {
                self.open.truncate(position);
                return;
            }
            if rules::is_special(&element) && !matches!(element.as_str(), "address" | "div" | "p") {
                return;
            }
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
