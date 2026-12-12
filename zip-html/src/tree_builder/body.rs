//! The in-body insertion mode.
//!
//! Start tags close the elements that the supported optional end tag rules
//! close, then append the new element. Formatting elements are recorded in the
//! list of active formatting elements so they can be reconstructed, and their
//! end tags run the adoption agency algorithm.

use super::rules::{closes_paragraph, is_block_start, is_formatting, is_heading, is_void};
use super::TreeBuilder;
use crate::token::Token;

impl TreeBuilder {
    pub(super) fn process_in_body(&mut self, token: Token) {
        match token {
            Token::Text(text) => {
                self.reconstruct_formatting();
                self.append_text(&text);
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.current(), comment);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name, attributes, ..
            } => {
                self.start_in_body(&name, attributes);
            }
            Token::EndTag { name } => self.end_in_body(&name),
            Token::Eof => {}
        }
    }

    fn start_in_body(&mut self, name: &str, attributes: Vec<(String, String)>) {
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
            _ => {}
        }

        if is_formatting(name) {
            self.start_formatting(name, attributes);
            return;
        }

        if closes_paragraph(name) && self.paragraph_in_button_scope() {
            self.close_element("p");
        }
        if name == "li" {
            self.close_openings(&["li"]);
        }
        if name == "dt" || name == "dd" {
            self.close_openings(&["dt", "dd"]);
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
        if is_void(name) {
            self.open.pop();
        }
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
            "body" | "html" | "head" => {}
            "br" => self.start_in_body("br", Vec::new()),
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
