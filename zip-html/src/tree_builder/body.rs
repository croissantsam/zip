//! The in-body insertion mode.
//!
//! Start tags close the elements that the supported optional end tag rules
//! close, then append the new element. Formatting elements are recorded in the
//! list of active formatting elements so they can be reconstructed, and their
//! end tags run the adoption agency algorithm.

use super::foreign::{adjusted_attribute, is_breakout, is_mathml_text_integration_point, svg_name};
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
                let text = text.replace('\0', "");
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
    /// Returns `None` when the token belongs to the foreign content, and the
    /// token again when it leaves it: a breakout start tag, `</p>` or `</br>`.
    pub(super) fn foreign_token(&mut self, token: Token) -> Option<Token> {
        if self.open.is_empty() || !self.current_is_foreign() {
            return Some(token);
        }
        match token {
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
                self.frameset_ok = false;
                self.push_foreign(Namespace::Svg, "svg", attributes, self_closing);
                return;
            }
            "math" => {
                self.frameset_ok = false;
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

        // Most content makes the document unsuitable for a frameset. A hidden
        // input does not count as content.
        let keeps_frameset = matches!(name, "form" | "frame" | "iframe" | "noframes" | "template")
            || (name == "input"
                && attributes
                    .iter()
                    .any(|(key, value)| key == "type" && value.eq_ignore_ascii_case("hidden")));
        if !keeps_frameset {
            self.frameset_ok = false;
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
        self.attach(self.current(), element);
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
            if let Some(existing) = self.last_formatting_element("nobr") {
                if self.in_scope(existing) {
                    self.adoption_agency("nobr");
                    self.reconstruct_formatting();
                }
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
