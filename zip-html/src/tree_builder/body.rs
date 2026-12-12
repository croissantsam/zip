//! The in-body insertion mode.
//!
//! Start tags close the elements that the supported optional end tag rules
//! close, then append the new element. Formatting elements are recorded in the
//! list of active formatting elements so they can be reconstructed, and their
//! end tags run the adoption agency algorithm.

use super::foreign::{
    adjusted_attribute, is_breakout, is_mathml_text_integration_point, is_svg_switch, svg_name,
};
use super::rules::{
    closes_paragraph, is_block_start, is_formatting, is_heading, is_void, is_whitespace,
};
use super::{Mode, TreeBuilder};
use crate::token::Token;
use zip_dom::Namespace;

impl TreeBuilder {
    pub(super) fn process_in_body(&mut self, token: Token) {
        match token {
            Token::Text(text) => {
                self.after_body = false;
                self.after_html = false;
                // A NUL in body text is a parse error, and its token is dropped.
                let mut text = text.replace('\0', "");
                // A `pre` or `listing` element drops one newline that directly
                // starts its content.
                if self.drops_leading_newline() {
                    if let Some(rest) = text.strip_prefix('\n') {
                        text = rest.to_owned();
                    }
                }
                if text.is_empty() {
                    return;
                }
                if !is_whitespace(&text) {
                    self.frameset_ok = false;
                }
                self.reconstruct_formatting();
                self.append_text(&text);
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.comment_parent(), comment);
            }
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                self.attach(self.comment_parent(), instruction);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => {
                self.start_in_body(&name, attributes, self_closing);
            }
            Token::EndTag { name } => self.end_in_body(&name),
            Token::Eof => {}
        }
    }

    /// Handles a token whose adjusted current node is a foreign element.
    ///
    /// Returns `None` when the token belongs to the foreign content or is
    /// dropped, and the token again when it leaves the foreign content: a
    /// breakout start tag, `</p>` or `</br>`.
    pub(super) fn foreign_token(&mut self, token: Token) -> Option<Token> {
        // A document holds one doctype, so a later doctype token is dropped.
        // The initial mode creates the implied `html` lazily, so it cannot use
        // that element to tell the first doctype from a later one.
        if matches!(token, Token::Doctype { .. }) && self.document_has_doctype() {
            return None;
        }
        // A CDATA section is text when the adjusted current node is not an HTML
        // element, even at an HTML integration point, because the tokenizer's
        // decision uses the same rule. Everywhere else it is a bogus comment,
        // as the tokenizer would make for `<!` that is not a comment.
        let token = match token {
            Token::Comment(text) => match text.strip_prefix('\0') {
                Some(data) => {
                    if self.current_namespace() == Namespace::Html {
                        Token::Comment(format!("[CDATA[{data}]]"))
                    } else {
                        Token::Text(data.to_owned())
                    }
                }
                None => Token::Comment(text),
            },
            other => other,
        };
        if self.open.is_empty() || !self.current_is_foreign() {
            return Some(token);
        }
        match token {
            Token::Text(text) => {
                self.after_body = false;
                self.after_html = false;
                // In foreign content a NUL becomes U+FFFD, and only a
                // character that is neither NUL nor whitespace makes the
                // document unsuitable for a frameset.
                if text
                    .chars()
                    .any(|character| character != '\0' && !character.is_ascii_whitespace())
                {
                    self.frameset_ok = false;
                }
                let text = text.replace('\0', "\u{fffd}");
                if !text.is_empty() {
                    self.append_text(&text);
                }
                None
            }
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => {
                if is_breakout(&name, &attributes) {
                    self.pop_foreign();
                    Some(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    })
                } else if self
                    .current_element()
                    .is_some_and(|element| is_svg_switch(element, &name))
                {
                    self.push_foreign(Namespace::Svg, "svg", attributes, self_closing);
                    None
                } else {
                    let namespace = self.current_namespace();
                    self.push_foreign(namespace, &name, attributes, self_closing);
                    None
                }
            }
            Token::EndTag { name } if matches!(name.as_str(), "p" | "br") => {
                self.pop_foreign();
                Some(Token::EndTag { name })
            }
            Token::EndTag { name } => {
                self.close_foreign(&name);
                None
            }
            other => Some(other),
        }
    }

    /// Returns `true` when the document root already holds a doctype.
    fn document_has_doctype(&self) -> bool {
        self.document
            .node(self.document.root())
            .is_some_and(|root| {
                root.children().iter().any(|&child| {
                    self.document
                        .node(child)
                        .is_some_and(|node| node.data().as_doctype().is_some())
                })
            })
    }

    /// Returns `true` when the current element drops a newline that starts its
    /// content.
    ///
    /// A `pre` or `listing` element ignores one newline directly after its
    /// start tag. While its content has no children, the next character token
    /// is the one that the rule applies to.
    fn drops_leading_newline(&self) -> bool {
        self.current_element().is_some_and(|element| {
            element.namespace() == Namespace::Html
                && matches!(element.name(), "pre" | "listing")
                && self
                    .document
                    .node(self.current())
                    .is_some_and(|node| node.children().is_empty())
        })
    }

    fn start_in_body(&mut self, name: &str, attributes: Vec<(String, String)>, self_closing: bool) {
        self.after_body = false;
        self.after_html = false;
        // `mglyph` and `malignmark` stay in the MathML namespace even inside a
        // MathML text integration point, where other tags are HTML again.
        if matches!(name, "mglyph" | "malignmark")
            && self
                .current_element()
                .is_some_and(is_mathml_text_integration_point)
        {
            self.push_foreign(Namespace::MathMl, name, attributes, self_closing);
            return;
        }
        match name {
            "svg" => {
                self.push_foreign(Namespace::Svg, "svg", attributes, self_closing);
                return;
            }
            "math" => {
                self.push_foreign(Namespace::MathMl, "math", attributes, self_closing);
                return;
            }
            _ => {}
        }
        match name {
            "html" => {
                let html = self.ensure_html();
                self.merge_attributes(html, attributes);
                return;
            }
            "body" => {
                if let Some(body) = self.body {
                    // A repeated body start tag rules out a frameset document.
                    self.frameset_ok = false;
                    self.merge_attributes(body, attributes);
                }
                return;
            }
            "head" => return,
            "template" => {
                self.start_template(attributes);
                return;
            }
            "frameset" => {
                self.replace_body_with_frameset(attributes);
                return;
            }
            "select" => {
                self.start_select(attributes);
                return;
            }
            _ => {}
        }

        // These start tags belong to a table, and the body ignores them.
        if matches!(
            name,
            "caption"
                | "col"
                | "colgroup"
                | "frame"
                | "head"
                | "tbody"
                | "td"
                | "tfoot"
                | "th"
                | "thead"
                | "tr"
        ) {
            return;
        }

        // Only the start tags in the specification's list rule out a frameset.
        // A hidden input does not count as content.
        let hidden_input = name == "input"
            && attributes
                .iter()
                .any(|(key, value)| key == "type" && value.eq_ignore_ascii_case("hidden"));
        let breaks_frameset = matches!(
            name,
            "pre"
                | "listing"
                | "li"
                | "dd"
                | "dt"
                | "button"
                | "applet"
                | "marquee"
                | "object"
                | "table"
                | "area"
                | "br"
                | "embed"
                | "img"
                | "keygen"
                | "wbr"
                | "input"
                | "hr"
                | "textarea"
                | "xmp"
                | "iframe"
                | "select"
        );
        if breaks_frameset && !hidden_input {
            self.frameset_ok = false;
        }

        // These elements push a marker, so formatting is not reconstructed
        // across them.
        if matches!(name, "applet" | "marquee" | "object") {
            self.reconstruct_formatting();
            self.append_element(name, attributes);
            self.push_marker();
            return;
        }

        if is_formatting(name) {
            self.start_formatting(name, attributes);
            return;
        }

        // In quirks mode a table does not close an open paragraph.
        let closes = closes_paragraph(name) && !(self.quirks && name == "table");
        if closes && self.paragraph_in_button_scope() {
            self.close_element("p");
        }
        // `xmp` closes an open paragraph, as the block elements do, but it is
        // not a block for formatting reconstruction.
        if name == "xmp" && self.paragraph_in_button_scope() {
            self.close_element("p");
        }
        if matches!(name, "rb" | "rt" | "rtc" | "rp") && self.named_in_scope("ruby") {
            // Ruby text closes the previous ruby text, except that `rt` and `rp`
            // stay inside an open `rtc`.
            let except = matches!(name, "rt" | "rp").then_some("rtc");
            self.close_implied_end_tags(except);
        }
        if name == "li" {
            self.close_list_item(&["li"]);
        }
        if name == "dt" || name == "dd" {
            self.close_list_item(&["dt", "dd"]);
        }
        if is_heading(name) {
            self.close_openings(&["h1", "h2", "h3", "h4", "h5", "h6"]);
        }
        if name == "option" {
            self.close_openings(&["option"]);
        }
        if !is_block_start(name) {
            self.reconstruct_formatting();
        }

        self.append_element(name, attributes);
        if name == "table" {
            self.mode = Mode::InTable;
        }
        if is_void(name) {
            self.pop_open();
        }
    }

    /// Inserts a template element and its contents node.
    ///
    /// Template children go into the contents node, which the tree dump shows
    /// as `content` below the template.
    pub(super) fn start_template(&mut self, attributes: Vec<(String, String)>) {
        let template = self.append_element("template", attributes);
        let contents = self.document.create_template_contents();
        self.attach(template, contents);
        self.open.push(contents);
        self.push_marker();
        self.template_modes.push(Mode::InBody);
        self.mode = Mode::InTemplate;
    }

    /// Closes the nearest open template element and its contents node.
    pub(super) fn end_template(&mut self) {
        if !self.named_in_scope("template") {
            return;
        }
        self.close_element("template");
        self.clear_to_marker();
        self.template_modes.pop();
        self.reset_insertion_mode();
    }

    /// Inserts an SVG or MathML element, with its adjusted name and attributes.
    fn push_foreign(
        &mut self,
        namespace: Namespace,
        name: &str,
        attributes: Vec<(String, String)>,
        self_closing: bool,
    ) {
        let name = if namespace == Namespace::Svg {
            svg_name(name)
        } else {
            name
        };
        let element = self.document.create_element_in(namespace, name);
        for (key, value) in attributes {
            let key = adjusted_attribute(namespace, &key);
            self.document
                .set_attribute_preserving_case(element, key, &value)
                .expect("tokenizer produces valid attribute names");
        }
        // A foreign element inside a table uses the same insertion location
        // as any other fostered node.
        self.attach_open(element);
        if !self_closing {
            self.open.push(element);
        }
    }

    /// Replaces the body with a frameset, when frames are still allowed.
    ///
    /// A frameset document has no body: the frameset becomes the second child of
    /// `html` and the open element stack holds only `html` and the frameset.
    fn replace_body_with_frameset(&mut self, attributes: Vec<(String, String)>) {
        if !self.frameset_ok {
            return;
        }
        // A fragment of a body has no body element to replace, so the frameset
        // is dropped, as an `innerHTML` setter does.
        let Some(body) = self.body.take() else {
            return;
        };
        let html = self.ensure_html();
        // The body is always a child of `html` here, so removal cannot fail.
        let _ = self.document.remove_child(html, body);
        let frameset = self.create_element("frameset", attributes);
        self.attach(html, frameset);
        self.open = vec![html, frameset];
        self.frameset = Some(frameset);
        self.mode = Mode::InFrameset;
    }

    /// Inserts a formatting element and records it for reconstruction.
    ///
    /// A second `a` closes the first one, and a nested `nobr` closes the outer
    /// one, as the specification requires.
    fn start_formatting(&mut self, name: &str, attributes: Vec<(String, String)>) {
        if name == "a" {
            if let Some(existing) = self.last_formatting_element("a") {
                self.adoption_agency("a");
                self.active.remove(existing);
                self.remove_from_stack(existing);
            }
            self.reconstruct_formatting();
        } else if name == "nobr" {
            self.reconstruct_formatting();
            // A `nobr` looks for the open element, not the active list, so a
            // marker between them does not hide the outer element.
            if self.named_in_scope("nobr") {
                self.adoption_agency("nobr");
                self.reconstruct_formatting();
            }
        } else {
            self.reconstruct_formatting();
        }

        let element = self.append_element(name, attributes);
        self.push_formatting(element);
    }

    fn end_in_body(&mut self, name: &str) {
        if is_formatting(name) {
            self.adoption_agency(name);
            return;
        }
        match name {
            "template" => self.end_template(),
            "body" => self.after_body = true,
            "html" => {
                self.after_body = true;
                self.after_html = true;
            }
            "head" => {}
            "br" => self.start_in_body("br", Vec::new(), false),
            "applet" | "marquee" | "object" => {
                if self.named_in_scope(name) {
                    self.close_implied_end_tags(None);
                    let _ = self.close_element(name);
                    self.clear_to_marker();
                }
            }
            "p" => {
                if !self.close_element("p") {
                    let paragraph = self.document.create_element("p");
                    self.attach(self.current(), paragraph);
                }
            }
            _ => {
                self.close_element(name);
            }
        }
    }
}
