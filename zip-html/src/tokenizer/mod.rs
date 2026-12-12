//! Streaming HTML tokenizer over decoded UTF-8 text.
//!
//! The tokenizer holds a cursor into the input and returns one token per call.
//! Tag and attribute scanning lives in [`tag`]; raw text and RCDATA elements
//! are tracked so their contents are not parsed as markup.

mod tag;

use crate::character_references::decode_character_references;
use crate::raw_text::{find_raw_end, find_script_end, raw_text_for, RawText};
use crate::token::Token;

/// Streaming HTML tokenizer over decoded UTF-8 text.
pub(crate) struct Tokenizer<'a> {
    input: &'a str,
    position: usize,
    raw: Option<RawText>,
    scripting: bool,
}

impl<'a> Tokenizer<'a> {
    #[cfg(test)]
    pub(crate) fn new(input: &'a str) -> Self {
        Self::with_scripting(input, false)
    }

    pub(crate) fn with_scripting(input: &'a str, scripting: bool) -> Self {
        Self {
            input,
            position: 0,
            raw: None,
            scripting,
        }
    }

    /// Drops a raw text state that a foreign element does not use.
    ///
    /// Raw text belongs to HTML elements: an SVG `title` keeps its markup, so
    /// the tree builder cancels the state once it knows the namespace.
    pub(super) fn cancel_raw_text(&mut self) {
        self.raw = None;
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
        if remaining.starts_with("<!") {
            return self.bogus_comment(2);
        }
        if let Some(body) = remaining.strip_prefix("<?") {
            // An unterminated target is dropped at end of input, as the
            // specification discards a token whose markup never closes. A
            // stray `?` with no target still makes a bogus comment.
            let target_like = body
                .chars()
                .next()
                .is_some_and(|character| character.is_ascii_alphabetic() || character == '_');
            let reserved = body
                .get(..3)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("xml"));
            if !body.contains('>') && (body.is_empty() || (target_like && !reserved)) {
                self.position = self.input.len();
                return Token::Eof;
            }
            if let Some(token) = self.processing_instruction() {
                return token;
            }
            return self.bogus_comment(1);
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
        // `<!-->` and `<!--->` close an empty comment at once.
        if rest.starts_with('>') {
            self.position += 1;
            return Token::Comment(String::new());
        }
        if rest.starts_with("->") {
            self.position += 2;
            return Token::Comment(String::new());
        }
        let end = comment_end(rest);
        let Some((index, length)) = end else {
            let content = rest.to_owned();
            self.position = self.input.len();
            return Token::Comment(content.replace('\0', "\u{fffd}"));
        };
        let content = rest[..index].to_owned();
        self.position += index + length;
        Token::Comment(content.replace('\0', "\u{fffd}"))
    }

    /// Scans a `<?target data?>` sequence.
    ///
    /// Returns `None` when the target is not valid, or starts with `xml`, so
    /// the caller falls back to a bogus comment. The cursor moves only on a
    /// match.
    fn processing_instruction(&mut self) -> Option<Token> {
        let rest = &self.input[self.position + 2..];
        let mut chars = rest.char_indices();
        let (_, first) = chars.next()?;
        if !(first.is_ascii_alphabetic() || first == '_') {
            return None;
        }
        let mut end = first.len_utf8();
        for (index, character) in chars {
            if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
                end = index + character.len_utf8();
            } else {
                break;
            }
        }
        let target = &rest[..end];
        if target
            .get(..3)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("xml"))
        {
            return None;
        }
        let after = &rest[end..];
        let mut after_chars = after.chars();
        let next = after_chars.next()?;
        if !(next.is_ascii_whitespace() || next == '?' || next == '>') {
            return None;
        }

        let data_start = end + after.len() - after.trim_start().len();
        let data_rest = &rest[data_start..];
        let data_end = data_rest.find('>').unwrap_or(data_rest.len());
        let data = data_rest[..data_end]
            .strip_suffix('?')
            .unwrap_or(&data_rest[..data_end]);
        let consumed = 2 + data_start + data_end + usize::from(data_end < data_rest.len());
        self.position += consumed;
        Some(Token::ProcessingInstruction {
            target: target.to_owned(),
            data: data.to_owned(),
        })
    }

    fn bogus_comment(&mut self, marker: usize) -> Token {
        self.position += marker;
        let rest = &self.input[self.position..];
        let end = rest.find('>').unwrap_or(rest.len());
        let content = rest[..end].to_owned();
        self.position += end;
        if self.input[self.position..].starts_with('>') {
            self.position += 1;
        }
        Token::Comment(content.replace('\0', "\u{fffd}"))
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
                    // A quoted identifier may follow the keyword with no space.
                    character.is_ascii_whitespace()
                        || character == '>'
                        || character == '"'
                        || character == '\''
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
        let to_end = raw.to_end;
        let end = if to_end {
            self.input.len()
        } else if name == "script" {
            find_script_end(&self.input[self.position..])
                .map(|offset| self.position + offset)
                .unwrap_or(self.input.len())
        } else {
            find_raw_end(&self.input[self.position..], &name)
                .map(|offset| self.position + offset)
                .unwrap_or(self.input.len())
        };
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
        // A NUL in raw text has no representation, so it becomes U+FFFD.
        let text = text.replace('\0', "\u{fffd}");
        if decode {
            Token::Text(decode_character_references(&text))
        } else {
            Token::Text(text)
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
        if let Some(raw) = raw_text_for(name, self.scripting) {
            self.raw = Some(raw);
        }
    }
}

/// Finds the end of a comment: `-->`, or the `--!>` form that also ends one.
fn comment_end(rest: &str) -> Option<(usize, usize)> {
    let plain = rest.find("-->").map(|index| (index, 3));
    let bang = rest.find("--!>").map(|index| (index, 4));
    match (plain, bang) {
        (Some(left), Some(right)) => Some(if left.0 <= right.0 { left } else { right }),
        (found, None) | (None, found) => found,
    }
}

#[cfg(test)]
mod tests;
