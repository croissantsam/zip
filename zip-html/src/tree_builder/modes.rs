//! Insertion modes that run before the body.
//!
//! The handlers keep the implied `html`, `head` and `body` elements correct and
//! move to the next mode when the token does not belong to the current one.

use super::rules::{doctype_is_quirks, is_head_content, is_whitespace};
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
                    self.quirks = doctype_is_quirks(public_id.as_deref(), system_id.as_deref());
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
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                let parent = if self.html.is_some() {
                    self.current()
                } else {
                    self.document.root()
                };
                self.attach(parent, instruction);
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
                    self.merge_attributes(html, attributes);
                }
                "head" => {
                    let html = self.ensure_html();
                    let head = self.ensure_head();
                    self.apply_attributes(head, attributes);
                    self.open = vec![html, head];
                    self.mode = Mode::InHead;
                }
                // A template counts as head content here, but it is not in the
                // `is_head_content` list because the body mode handles it itself.
                "template" => {
                    self.open_head();
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing: false,
                    });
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
            // At end of input the implied `head` and `body` are created, as
            // the specification's end-of-input rules do.
            Token::Eof => self.enter_body(),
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
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                self.attach(self.current(), instruction);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.merge_attributes(html, attributes);
                }
                "base" | "basefont" | "bgsound" | "link" | "meta" => {
                    let element = self.create_element(&name, attributes);
                    self.attach(self.current(), element);
                }
                // `noframes` belongs in the head and holds raw text like the
                // other raw text elements there.
                "title" | "style" | "script" | "noframes" => {
                    self.append_element(&name, attributes);
                }
                "noscript" => {
                    self.append_element(&name, attributes);
                    // With scripting on the element holds raw text, so the
                    // tokenizer closes it and no separate mode is needed.
                    if !self.scripting {
                        self.mode = Mode::InHeadNoscript;
                    }
                }
                "template" => self.start_template(attributes),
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
                "template" => self.end_template(),
                "title" | "style" | "script" | "noframes" | "noscript" => {
                    self.close_element(&name);
                }
                "body" | "html" | "br" => {
                    self.leave_head();
                    self.process(Token::EndTag { name });
                }
                _ => {}
            },
            Token::Eof => self.enter_body(),
        }
    }

    /// The template content mode: the next token picks the mode for the content.
    pub(super) fn process_in_template(&mut self, token: Token) {
        match token {
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "base" | "basefont" | "bgsound" | "link" | "meta" | "noframes" | "script"
                | "style" | "template" | "title" => self.process_in_head(Token::StartTag {
                    name,
                    attributes,
                    self_closing,
                }),
                "caption" | "colgroup" | "tbody" | "tfoot" | "thead" => {
                    self.switch_template_mode(Mode::InTable);
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
                "col" => {
                    self.switch_template_mode(Mode::InColumnGroup);
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
                "tr" => {
                    self.switch_template_mode(Mode::InTableBody);
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
                "td" | "th" => {
                    self.switch_template_mode(Mode::InRow);
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
                _ => {
                    self.switch_template_mode(Mode::InBody);
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
            },
            Token::EndTag { name } => {
                if name == "template" {
                    self.end_template();
                }
            }
            Token::Eof => {
                if self.named_in_scope("template") {
                    self.end_template();
                    self.process(Token::Eof);
                }
            }
            other => self.process_in_body(other),
        }
    }

    /// Replaces the mode that belongs to the current template element.
    fn switch_template_mode(&mut self, mode: Mode) {
        if let Some(last) = self.template_modes.last_mut() {
            *last = mode;
        }
        self.mode = mode;
    }

    /// Inside a `noscript` element in the head, with scripting off.
    ///
    /// A `noscript` start tag is dropped, and content that does not belong in the
    /// head leaves the element again.
    pub(super) fn process_in_head_noscript(&mut self, token: Token) {
        let at_noscript = self
            .element_name(self.current())
            .is_some_and(|name| name == "noscript");
        match token {
            Token::Text(text) => {
                if is_whitespace(&text) || !at_noscript {
                    self.append_text(&text);
                } else {
                    self.leave_noscript();
                    self.process(Token::Text(text));
                }
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.current(), comment);
            }
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                self.attach(self.current(), instruction);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.merge_attributes(html, attributes);
                }
                "base" | "basefont" | "bgsound" | "link" | "meta" => {
                    let element = self.create_element(&name, attributes);
                    self.attach(self.current(), element);
                }
                "noframes" | "style" => {
                    self.append_element(&name, attributes);
                }
                "head" | "noscript" => {}
                _ => {
                    self.leave_noscript();
                    self.process(Token::StartTag {
                        name,
                        attributes,
                        self_closing,
                    });
                }
            },
            Token::EndTag { name } => match name.as_str() {
                "noscript" => self.leave_noscript(),
                "br" => {
                    self.leave_noscript();
                    self.process(Token::EndTag { name });
                }
                _ => {}
            },
            Token::Eof => {}
        }
    }

    /// Pops the `noscript` element and returns to the head.
    fn leave_noscript(&mut self) {
        self.close_element("noscript");
        self.mode = Mode::InHead;
    }

    /// The frameset mode: only frames, nested framesets and `noframes` are kept.
    pub(super) fn process_in_frameset(&mut self, token: Token) {
        match token {
            Token::Text(text) => {
                let text = text.replace('\0', "");
                if is_whitespace(&text) {
                    self.append_text(&text);
                }
            }
            Token::Comment(text) => {
                let comment = self.document.create_comment(&text);
                self.attach(self.current(), comment);
            }
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                self.attach(self.current(), instruction);
            }
            Token::Doctype { .. } | Token::Eof => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.merge_attributes(html, attributes);
                }
                "frameset" => {
                    self.append_element("frameset", attributes);
                }
                "frame" => {
                    let frame = self.create_element("frame", attributes);
                    self.attach(self.current(), frame);
                }
                "noframes" => {
                    self.append_element("noframes", attributes);
                }
                _ => {
                    let _ = self_closing;
                }
            },
            Token::EndTag { name } => {
                if name == "frameset" && self.open.len() > 1 {
                    self.open.pop();
                }
            }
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
            Token::ProcessingInstruction { target, data } => {
                let instruction = self.document.create_processing_instruction(&target, &data);
                self.attach(self.current(), instruction);
            }
            Token::Doctype { .. } => {}
            Token::StartTag {
                name,
                attributes,
                self_closing,
            } => match name.as_str() {
                "html" => {
                    let html = self.ensure_html();
                    self.merge_attributes(html, attributes);
                }
                "body" => {
                    let html = self.ensure_html();
                    let body = self.ensure_body();
                    self.merge_attributes(body, attributes);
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
            Token::Eof => self.enter_body(),
        }
    }
}
