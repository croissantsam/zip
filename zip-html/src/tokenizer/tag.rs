//! Start tag, end tag and attribute scanning.
//!
//! Tag and attribute names are ASCII-lowercased. The first duplicate attribute
//! wins. Unquoted values end at whitespace or `>`.

use super::Tokenizer;
use crate::character_references::decode_attribute_references;
use crate::token::Token;

impl<'a> Tokenizer<'a> {
    pub(super) fn start_tag(&mut self) -> Token {
        self.position += 1;
        let name = self
            .take_until(&[' ', '\t', '\n', '\r', '\x0c', '/', '>'])
            .to_ascii_lowercase();
        let mut attributes: Vec<(String, String)> = Vec::new();
        let mut self_closing = false;

        loop {
            self.skip_whitespace();
            let rest = &self.input[self.position..];
            if rest.is_empty() {
                break;
            }
            if rest.starts_with('>') {
                self.position += 1;
                break;
            }
            if rest.starts_with("/>") {
                self.position += 2;
                self_closing = true;
                break;
            }
            if rest.starts_with('/') {
                self.position += 1;
                continue;
            }

            let attribute_name = self
                .take_until(&[' ', '\t', '\n', '\r', '\x0c', '=', '/', '>'])
                .to_ascii_lowercase();
            self.skip_whitespace();
            let mut value = String::new();
            if self.input[self.position..].starts_with('=') {
                self.position += 1;
                self.skip_whitespace();
                value = self.attribute_value();
            }
            if !attribute_name.is_empty()
                && !attributes
                    .iter()
                    .any(|(existing, _)| existing == &attribute_name)
            {
                attributes.push((attribute_name, value));
            }
        }

        // A foreign `title` is not raw text, so the tree builder cancels this
        // state when the element turns out to be in a foreign namespace.
        self.begin_raw_text(&name);
        Token::StartTag {
            name,
            attributes,
            self_closing,
        }
    }

    fn attribute_value(&mut self) -> String {
        let rest = &self.input[self.position..];
        let Some(first) = rest.chars().next() else {
            return String::new();
        };
        if first == '"' || first == '\'' {
            self.position += first.len_utf8();
            let rest = &self.input[self.position..];
            let end = rest.find(first).unwrap_or(rest.len());
            let value = decode_attribute_references(&rest[..end]);
            self.position += end;
            if self.input[self.position..].starts_with(first) {
                self.position += first.len_utf8();
            }
            return value;
        }

        let value = self.take_until(&[' ', '\t', '\n', '\r', '\x0c', '>']);
        decode_attribute_references(value)
    }

    pub(super) fn end_tag(&mut self) -> Token {
        self.position += 2;
        let name = self
            .take_until(&[' ', '\t', '\n', '\r', '\x0c', '/', '>'])
            .to_ascii_lowercase();
        if let Some(end) = self.input[self.position..].find('>') {
            self.position += end + 1;
        } else {
            self.position = self.input.len();
        }
        Token::EndTag { name }
    }
}
