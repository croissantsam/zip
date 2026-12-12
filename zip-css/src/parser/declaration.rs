//! Declaration parsing inside one block.

use super::{is_trivia, trimmed_span};
use crate::token::{Token, TokenKind};

/// One `property: value` declaration.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Declaration<'a> {
    name: &'a str,
    value: &'a str,
    important: bool,
}

impl<'a> Declaration<'a> {
    pub(crate) fn new(name: &'a str, value: &'a str, important: bool) -> Self {
        Self {
            name,
            value,
            important,
        }
    }

    /// Returns the property name exactly as written.
    ///
    /// Compare it with `eq_ignore_ascii_case`; this crate never lowercases.
    pub fn name(&self) -> &'a str {
        self.name
    }

    /// Returns the value text, trimmed and without a trailing `!important`.
    pub fn value(&self) -> &'a str {
        self.value
    }

    /// Returns true when the declaration ended with `!important`.
    pub fn is_important(&self) -> bool {
        self.important
    }
}

/// Parses the declarations between the braces of one rule.
///
/// A segment without a top-level colon, with whitespace in its name, or with an
/// empty value is skipped. Nested at-rules inside the block are skipped too,
/// because they need their own parser.
pub(crate) fn parse_declarations<'a>(
    input: &'a str,
    items: &[Token<'a>],
    from: usize,
    to: usize,
) -> Vec<Declaration<'a>> {
    let mut declarations = Vec::new();
    let mut segment_start = from;
    let mut depth = 0usize;
    let mut index = from;
    while index < to {
        match items[index].kind {
            TokenKind::Function
            | TokenKind::LeftParen
            | TokenKind::LeftBracket
            | TokenKind::LeftBrace => depth += 1,
            TokenKind::RightParen | TokenKind::RightBracket | TokenKind::RightBrace => {
                depth = depth.saturating_sub(1);
            }
            TokenKind::Semicolon if depth == 0 => {
                push_segment(input, items, segment_start, index, &mut declarations);
                segment_start = index + 1;
            }
            _ => {}
        }
        index += 1;
    }
    push_segment(input, items, segment_start, to, &mut declarations);
    declarations
}

/// Adds one declaration when the segment is well formed.
fn push_segment<'a>(
    input: &'a str,
    items: &[Token<'a>],
    from: usize,
    to: usize,
    out: &mut Vec<Declaration<'a>>,
) {
    let Some(colon) = find_colon(items, from, to) else {
        return;
    };
    let name = trimmed_span(input, items, from, colon);
    if name.is_empty() || name.chars().any(char::is_whitespace) {
        return;
    }
    let value_end = strip_important(items, colon + 1, to);
    let important = value_end < to;
    let value = trimmed_span(input, items, colon + 1, value_end);
    if value.is_empty() {
        return;
    }
    out.push(Declaration::new(name, value, important));
}

/// Returns the index of the first top-level colon in the token range.
fn find_colon(items: &[Token<'_>], from: usize, to: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut index = from;
    while index < to {
        match items[index].kind {
            TokenKind::Function | TokenKind::LeftParen | TokenKind::LeftBracket => depth += 1,
            TokenKind::RightParen | TokenKind::RightBracket => depth = depth.saturating_sub(1),
            TokenKind::Colon if depth == 0 => return Some(index),
            _ => {}
        }
        index += 1;
    }
    None
}

/// Returns the end index of the value, without a trailing `!important`.
fn strip_important(items: &[Token<'_>], from: usize, to: usize) -> usize {
    let mut last = to;
    while last > from && is_trivia(items[last - 1].kind) {
        last -= 1;
    }
    if last == from {
        return to;
    }
    let flag = &items[last - 1];
    if flag.kind != TokenKind::Ident || !flag.text.eq_ignore_ascii_case("important") {
        return to;
    }
    let mut bang = last - 1;
    while bang > from && is_trivia(items[bang - 1].kind) {
        bang -= 1;
    }
    if bang == from || items[bang - 1].kind != TokenKind::Delim('!') {
        return to;
    }
    bang - 1
}
