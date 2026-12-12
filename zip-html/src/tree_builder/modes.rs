//! Insertion modes that run before the body.
//!
//! The handlers keep the implied `html`, `head` and `body` elements correct and
//! move to the next mode when the token does not belong to the current one.

use super::rules::{is_head_content, is_whitespace};
use super::{Mode, TreeBuilder};
use crate::token::Token;
use zip_dom::Doctype;

impl TreeBuilder {
    pub(super) fn process_before_head(&mut self, token: Token) {
        match token {
            Token::Doctype {
                name,
                public_id,
                system_id,
            } => {
                if self.html.is_none() {
                    let doctype = self
                        .document
                        .create_doctype(Doctype::with_ids(name, public_id, system_id));
                    self.attach(self.document.root(), doctype);
                }
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                let parent = if self.html.is_some() {
                    self.current()
                } else {
                    self.document.root()
                };
                self.attach(parent, comment);
            }
            Token::Text(text) => {
                if is_whitespace(&text) {
                    return;
                }
                self.enter_body();
                self.process(Token::Text(text));
            }
            Token::StartTag {
                name, attributes, ..
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.apply_attributes(html, attributes);
                }
                "head" => {
                    let html = self.ensure_html();
                    let head = self.ensure_head();
                    self.apply_attributes(head, attributes);
                    self.open = vec![html, head];
                    self.mode = Mode::InHead;
                }
                name if is_head_content(name) => {
                    self.open_head();
                    self.process(Token::StartTag {
                        name: name.to_owned(),
                        attributes,
                        self_closing: false,
                    });
                }
                "body" => {
                    let html = self.ensure_html();
                    self.ensure_head();
                    let body = self.ensure_body();
                    self.apply_attributes(body, attributes);
                    self.open = vec![html, body];
                    self.mode = Mode::InBody;
                }
                _ => {
                    self.enter_body();
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing: false,
                    });
                }
            },
            Token::EndTag { name } => match name.as_str() {
                "head" => {
                    self.ensure_html();
                    self.ensure_head();
                    self.leave_head();
                }
                "body" | "html" | "br" => {
                    self.enter_body();
                    self.process(Token::EndTag { name });
                }
                _ => {}
            },
            Token::Eof => {}
        }
    }

    pub(super) fn process_in_head(&mut self, token: Token) {
        match token {
            Token::Text(text) => {
                if self.open.len() > 2 || is_whitespace(&text) {
                    self.append_text(&text);
                } else {
                    self.leave_head();
                    self.process(Token::Text(text));
                }
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.current(), comment);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.apply_attributes(html, attributes);
                }
                "base" | "basefont" | "bgsound" | "link" | "meta" => {
                    let element = self.create_element(&name, attributes);
                    self.attach(self.current(), element);
                }
                "title" | "style" | "script" | "noscript" => {
                    self.append_element(&name, attributes);
                }
                "head" => {}
                _ => {
                    self.leave_head();
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
            },
            Token::EndTag { name } => match name.as_str() {
                "head" => self.leave_head(),
                "title" | "style" | "script" | "noscript" => {
                    self.close_element(&name);
                }
                "body" | "html" | "br" => {
                    self.leave_head();
                    self.process(Token::EndTag { name });
                }
                _ => {}
            },
            Token::Eof => {}
        }
    }

    pub(super) fn process_after_head(&mut self, token: Token) {
        match token {
            Token::Text(text) => {
                self.enter_body();
                self.process(Token::Text(text));
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.current(), comment);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.apply_attributes(html, attributes);
                }
                "body" => {
                    let html = self.ensure_html();
                    let body = self.ensure_body();
                    self.apply_attributes(body, attributes);
                    self.open = vec![html, body];
                    self.mode = Mode::InBody;
                }
                "head" => {}
                _ => {
                    self.enter_body();
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
            },
            Token::EndTag { name } => match name.as_str() {
                "body" | "html" | "br" => {
                    self.enter_body();
                    self.process(Token::EndTag { name });
                }
                _ => {}
            },
            Token::Eof => {}
        }
    }
}
