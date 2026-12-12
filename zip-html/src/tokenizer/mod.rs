//! Streaming HTML tokenizer over decoded UTF-8 text.
//!
//! The tokenizer holds a cursor into the input and returns one token per call.
//! Tag and attribute scanning lives in [`tag`]; raw text and RCDATA elements
//! are tracked so their contents are not parsed as markup.

mod tag;

use crate::character_references::decode_character_references;
use crate::raw_text::{find_raw_end, raw_text_for, RawText};
use crate::token::Token;

/// Streaming HTML tokenizer over decoded UTF-8 text.
pub(crate) struct Tokenizer<'a> {
    input: &'a str,
    position: usize,
    raw: Option<RawText>,
}

impl<'a> Tokenizer<'a> {
    pub(crate) fn new(input: &'a str) -> Self {
        Self {
            input,
            position: 0,
            raw: None,
        }
    }

    pub(crate) fn next_token(&mut self) -> Token {
        if self.raw.is_some() {
            return self.raw_text();
        }
        if self.position >= self.input.len() {
            return Token::Eof;
        }

        let remaining = &self.input[self.position..];
        if remaining.starts_with("<!--") {
            return self.comment();
        }
        if remaining
            .get(..9)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("<!doctype"))
        {
            return self.doctype();
        }
        if remaining.starts_with("<!") || remaining.starts_with("<?") {
            return self.bogus_comment();
        }
        if let Some(after_slash) = remaining.strip_prefix("</") {
            let next = after_slash.chars().next();
            if next.is_some_and(|character| character.is_ascii_alphabetic()) {
                return self.end_tag();
            }
        }
        if let Some(after_angle) = remaining.strip_prefix('<') {
            let next = after_angle.chars().next();
            if next.is_some_and(|character| character.is_ascii_alphabetic()) {
                return self.start_tag();
            }
            self.position += 1;
            return Token::Text("<".to_owned());
        }

        self.text_until_tag()
    }

    fn text_until_tag(&mut self) -> Token {
        let rest = &self.input[self.position..];
        let end = rest.find('<').unwrap_or(rest.len());
        let text = &rest[..end];
        self.position += end;
        Token::Text(decode_character_references(text))
    }

    fn comment(&mut self) -> Token {
        self.position += 4;
        let rest = &self.input[self.position..];
        if let Some(end) = rest.find("-->") {
            let content = rest[..end].to_owned();
            self.position += end + 3;
            Token::Comment(content)
        } else {
            let content = rest.to_owned();
            self.position = self.input.len();
            Token::Comment(content)
        }
    }

    fn bogus_comment(&mut self) -> Token {
        self.position += 2;
        let rest = &self.input[self.position..];
        let end = rest.find('>').unwrap_or(rest.len());
        let content = rest[..end].to_owned();
        self.position += end;
        if self.input[self.position..].starts_with('>') {
            self.position += 1;
        }
        Token::Comment(content)
    }

    fn doctype(&mut self) -> Token {
        self.position += 9;
        self.skip_whitespace();
        let name = self.take_until(&[' ', '\t', '\n', '\r', '\x0c', '>']);
        let mut public_id = None;
        let mut system_id = None;
        self.skip_whitespace();

        if self.starts_with_keyword("public") {
            self.position += 6;
            public_id = self.quoted_doctype_id();
            self.skip_whitespace();
            system_id = self.quoted_doctype_id();
        } else if self.starts_with_keyword("system") {
            self.position += 6;
            system_id = self.quoted_doctype_id();
        }

        if let Some(end) = self.input[self.position..].find('>') {
            self.position += end + 1;
        } else {
            self.position = self.input.len();
        }
        Token::Doctype {
            name: name.to_ascii_lowercase(),
            public_id,
            system_id,
        }
    }

    fn starts_with_keyword(&self, keyword: &str) -> bool {
        let rest = &self.input[self.position..];
        match rest.get(..keyword.len()) {
            Some(prefix) if prefix.eq_ignore_ascii_case(keyword) => rest[keyword.len()..]
                .chars()
                .next()
                .map_or(true, |character| {
                    character.is_ascii_whitespace() || character == '>'
                }),
            _ => false,
        }
    }

    fn quoted_doctype_id(&mut self) -> Option<String> {
        self.skip_whitespace();
        let quote = self.input[self.position..].chars().next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        self.position += quote.len_utf8();
        let rest = &self.input[self.position..];
        let end = rest.find(quote)?;
        let value = rest[..end].to_owned();
        self.position += end + quote.len_utf8();
        Some(value)
    }

    fn raw_text(&mut self) -> Token {
        let Some(raw) = self.raw.as_ref() else {
            return Token::Eof;
        };
        let name = raw.name.clone();
        let decode = raw.decode_references;
        let end = find_raw_end(&self.input[self.position..], &name)
            .map(|offset| self.position + offset)
            .unwrap_or(self.input.len());
        let mut text = &self.input[self.position..end];
        if name == "textarea" {
            text = text
                .strip_prefix("\r\n")
                .or_else(|| text.strip_prefix('\n'))
                .unwrap_or(text);
        }
        self.position = end;
        self.raw = None;
        if text.is_empty() {
            return self.next_token();
        }
        if decode {
            Token::Text(decode_character_references(text))
        } else {
            Token::Text(text.to_owned())
        }
    }

    fn skip_whitespace(&mut self) {
        while let Some(character) = self.input[self.position..].chars().next() {
            if !character.is_ascii_whitespace() {
                break;
            }
            self.position += character.len_utf8();
        }
    }

    fn take_until(&mut self, stop: &[char]) -> &'a str {
        let rest = &self.input[self.position..];
        let end = rest
            .char_indices()
            .find(|(_, character)| stop.contains(character))
            .map(|(index, _)| index)
            .unwrap_or(rest.len());
        self.position += end;
        &rest[..end]
    }

    /// Applies raw text state for a just-scanned start tag name.
    pub(super) fn begin_raw_text(&mut self, name: &str) {
        if let Some(raw) = raw_text_for(name) {
            self.raw = Some(raw);
        }
    }
}

#[cfg(test)]
mod tests;
