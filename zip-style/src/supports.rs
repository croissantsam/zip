//! Evaluation of `@supports` conditions.
//!
//! Only the conditions a local render can decide are evaluated: a declaration
//! whose syntax this engine accepts, `not`, `and`, `or` and parentheses around
//! them. An unknown function or selector condition is false.

use crate::property::PropertyId;
use zip_css::{Token, TokenKind, decode_escapes, tokenize};

/// Reports whether one `@supports` prelude holds for this engine.
pub(crate) fn condition_applies(prelude: &str) -> bool {
    let tokens = tokenize(prelude);
    let items = tokens.as_slice();
    let mut parser = ConditionParser { items };
    let Some(value) = parser.parse_or(0) else {
        return false;
    };
    let (value, next) = value;
    skip_trivia(items, next) == items.len() && value
}

/// One token block inside a declaration value.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Block {
    Function,
    Paren,
    Bracket,
    Brace,
}

struct ConditionParser<'a> {
    items: &'a [Token<'a>],
}

impl ConditionParser<'_> {
    /// Parses an `or` condition.
    fn parse_or(&mut self, mut index: usize) -> Option<(bool, usize)> {
        let (mut value, mut next) = self.parse_and(index)?;
        index = next;
        loop {
            next = skip_trivia(self.items, index);
            if !self.keyword(next, "or") {
                return Some((value, index));
            }
            let (right, after) = self.parse_and(next + 1)?;
            value = value || right;
            index = after;
        }
    }

    /// Parses an `and` condition.
    fn parse_and(&mut self, mut index: usize) -> Option<(bool, usize)> {
        let (mut value, mut next) = self.parse_unary(index)?;
        index = next;
        loop {
            next = skip_trivia(self.items, index);
            if !self.keyword(next, "and") {
                return Some((value, index));
            }
            let (right, after) = self.parse_unary(next + 1)?;
            value = value && right;
            index = after;
        }
    }

    /// Parses `not <in-parens>` or one `<in-parens>`.
    fn parse_unary(&mut self, index: usize) -> Option<(bool, usize)> {
        let next = skip_trivia(self.items, index);
        if self.keyword(next, "not") {
            let (value, after) = self.parse_in_parens(next + 1)?;
            return Some((!value, after));
        }
        self.parse_in_parens(next)
    }

    /// Parses one parenthesized condition or declaration.
    fn parse_in_parens(&mut self, index: usize) -> Option<(bool, usize)> {
        let next = skip_trivia(self.items, index);
        if self.items.get(next).map(|token| token.kind) != Some(TokenKind::LeftParen) {
            return None;
        }
        let close = matching_close(
            self.items,
            next,
            TokenKind::LeftParen,
            TokenKind::RightParen,
        )?;
        let inner = &self.items[next + 1..close];
        let first = skip_trivia(inner, 0);
        let is_condition = inner.get(first).is_some_and(|token| {
            token.kind == TokenKind::LeftParen
                || (token.kind == TokenKind::Ident && token.text.eq_ignore_ascii_case("not"))
        });
        let value = if is_condition {
            let mut parser = ConditionParser { items: inner };
            let (value, end) = parser.parse_or(0)?;
            if skip_trivia(inner, end) != inner.len() {
                return None;
            }
            value
        } else {
            declaration_supported(inner)?
        };
        Some((value, close + 1))
    }

    /// Reports whether the token at `index` is the given keyword.
    fn keyword(&self, index: usize, keyword: &str) -> bool {
        self.items.get(index).is_some_and(|token| {
            token.kind == TokenKind::Ident && token.text.eq_ignore_ascii_case(keyword)
        })
    }
}

/// Returns the index of the token that closes the block opened at `open`.
fn matching_close(
    items: &[Token<'_>],
    open: usize,
    opener: TokenKind,
    closer: TokenKind,
) -> Option<usize> {
    let mut depth = 0usize;
    let mut index = open;
    while index < items.len() {
        let kind = items[index].kind;
        let matches_open = if opener == TokenKind::LeftParen {
            kind == TokenKind::LeftParen || kind == TokenKind::Function
        } else {
            kind == opener
        };
        if matches_open {
            depth += 1;
        } else if kind == closer {
            depth -= 1;
            if depth == 0 {
                return Some(index);
            }
        }
        index += 1;
    }
    None
}

/// Evaluates one `property: value` condition.
fn declaration_supported(tokens: &[Token<'_>]) -> Option<bool> {
    let start = skip_trivia(tokens, 0);
    let name_token = tokens.get(start)?;
    if name_token.kind != TokenKind::Ident {
        return Some(false);
    }
    let after_name = skip_trivia(tokens, start + 1);
    if tokens.get(after_name).map(|token| token.kind) != Some(TokenKind::Colon) {
        return Some(false);
    }
    let decoded = decode_escapes(name_token.text);
    let custom = decoded.starts_with("--") && decoded.len() > 2;
    if !custom && decoded.starts_with("--") {
        return Some(false);
    }
    let value = &tokens[after_name + 1..];
    if custom {
        let value = strip_important(value);
        if value.is_empty() {
            return Some(true);
        }
        return Some(value_valid(value, true));
    }
    if !known_property(&decoded) {
        return Some(false);
    }
    let value = strip_important(value);
    if value.is_empty() || !value_valid(value, false) {
        return Some(false);
    }
    Some(true)
}

/// Removes one trailing `!important` from a declaration value.
fn strip_important<'a>(tokens: &'a [Token<'a>]) -> &'a [Token<'a>] {
    let mut last = tokens.len();
    while last > 0 && is_trivia(tokens[last - 1].kind) {
        last -= 1;
    }
    if last == 0 {
        return tokens;
    }
    if tokens[last - 1].kind != TokenKind::Ident
        || !tokens[last - 1].text.eq_ignore_ascii_case("important")
    {
        return tokens;
    }
    let mut bang = last - 1;
    while bang > 0 && is_trivia(tokens[bang - 1].kind) {
        bang -= 1;
    }
    if bang == 0 || tokens[bang - 1].kind != TokenKind::Delim('!') {
        return tokens;
    }
    &tokens[..bang - 1]
}

/// Reports whether a declaration value has valid declaration tokens.
fn value_valid(tokens: &[Token<'_>], custom: bool) -> bool {
    let mut stack: Vec<(TokenKind, Block)> = Vec::new();
    let mut has_content = false;
    for token in tokens {
        if !matches!(token.kind, TokenKind::Whitespace | TokenKind::Comment) {
            has_content = true;
        }
        match token.kind {
            TokenKind::BadString | TokenKind::BadUrl => return false,
            TokenKind::Function => stack.push((TokenKind::RightParen, Block::Function)),
            TokenKind::LeftParen => stack.push((TokenKind::RightParen, Block::Paren)),
            TokenKind::LeftBracket => stack.push((TokenKind::RightBracket, Block::Bracket)),
            TokenKind::LeftBrace => stack.push((TokenKind::RightBrace, Block::Brace)),
            TokenKind::Semicolon | TokenKind::Delim('!') => {
                if matches!(stack.last(), None | Some((_, Block::Function))) {
                    return false;
                }
            }
            TokenKind::RightParen | TokenKind::RightBracket | TokenKind::RightBrace => {
                let Some((closer, _)) = stack.pop() else {
                    return false;
                };
                if closer != token.kind {
                    return false;
                }
            }
            _ => {}
        }
    }
    if !stack.is_empty() {
        return false;
    }
    if !custom && !has_content {
        return false;
    }
    true
}

/// Reports whether the engine knows a property name.
fn known_property(name: &str) -> bool {
    if PropertyId::from_name(name).is_some() {
        return true;
    }
    [
        "margin",
        "padding",
        "background",
        "border",
        "border-top",
        "border-right",
        "border-bottom",
        "border-left",
        "border-radius",
        "border-width",
        "border-style",
        "border-color",
        "text-decoration",
        "outline",
        "inset",
        "overflow",
        "font",
        "gap",
        "grid-gap",
        "grid-row-gap",
        "grid-column-gap",
        "grid-column",
        "grid-row",
        "grid-area",
        "grid-template",
        "grid",
        "flex",
        "flex-flow",
        "columns",
        "place-items",
        "place-self",
        "place-content",
        "rule",
        "row-rule",
        "column-rule",
        "rule-inset",
        "row-rule-inset",
        "column-rule-inset",
        "rule-break",
        "row-rule-break",
        "column-rule-break",
        "inline-size",
        "block-size",
        "overflow-x",
        "overflow-y",
    ]
    .iter()
    .any(|property| property.eq_ignore_ascii_case(name))
}

/// Skips whitespace and comment tokens from `index`.
fn skip_trivia(items: &[Token<'_>], mut index: usize) -> usize {
    while items.get(index).is_some_and(|token| is_trivia(token.kind)) {
        index += 1;
    }
    index
}

fn is_trivia(kind: TokenKind) -> bool {
    matches!(kind, TokenKind::Whitespace | TokenKind::Comment)
}
