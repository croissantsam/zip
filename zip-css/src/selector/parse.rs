//! Parsing selectors from a rule prelude.

use crate::decode_escapes;
use crate::selector::error::SelectorError;
use crate::selector::simple::{
    AttributeOperator, AttributeSelector, CompoundSelector, SimpleSelector,
};
use crate::selector::{Combinator, Selector, SelectorList, MAX_COMPOUNDS};
use crate::token::{Token, TokenKind};
use crate::tokenize;

/// Parses a comma separated selector list.
///
/// The input is the prelude of a qualified rule, for example `p.note > a`.
/// Pseudo-classes, pseudo-elements, namespaces and the case-insensitive
/// attribute flag are not supported, and any of them makes the list invalid.
pub fn parse_selector_list(input: &str) -> Result<SelectorList, SelectorError> {
    let tokens = tokenize(input);
    Parser {
        items: tokens.as_slice(),
    }
    .parse_list()
}

/// Token cursor for one selector list.
struct Parser<'t, 'a> {
    items: &'t [Token<'a>],
}

impl<'t, 'a> Parser<'t, 'a> {
    /// Parses the whole list.
    fn parse_list(&self) -> Result<SelectorList, SelectorError> {
        let mut selectors = Vec::new();
        let (mut index, _) = self.skip_trivia(0);
        if index >= self.items.len() {
            return Err(SelectorError::EmptySelector);
        }
        loop {
            let (selector, next) = self.parse_complex(index)?;
            selectors.push(selector);
            index = self.skip_trivia(next).0;
            match self.items.get(index).map(|token| token.kind) {
                None => break,
                Some(TokenKind::Comma) => {
                    index = self.skip_trivia(index + 1).0;
                    if index >= self.items.len() {
                        return Err(SelectorError::EmptySelector);
                    }
                }
                Some(_) => return Err(SelectorError::UnexpectedToken),
            }
        }
        Ok(SelectorList::new(selectors))
    }

    /// Parses one complex selector: compounds joined by combinators.
    fn parse_complex(&self, start: usize) -> Result<(Selector, usize), SelectorError> {
        let mut compounds = Vec::new();
        let mut combinators = Vec::new();
        let (compound, mut index) = self.parse_compound(start)?;
        compounds.push(compound);
        loop {
            let (after_trivia, saw_space) = self.skip_trivia(index);
            let (combinator, next) = match self.items.get(after_trivia).map(|token| token.kind) {
                None | Some(TokenKind::Comma) => break,
                Some(TokenKind::Delim('>')) => (Combinator::Child, after_trivia + 1),
                Some(TokenKind::Delim('+')) => (Combinator::NextSibling, after_trivia + 1),
                Some(TokenKind::Delim('~')) => (Combinator::SubsequentSibling, after_trivia + 1),
                Some(_) if saw_space => (Combinator::Descendant, after_trivia),
                Some(_) => return Err(SelectorError::UnexpectedToken),
            };
            if compounds.len() >= MAX_COMPOUNDS {
                return Err(SelectorError::MaxCompounds {
                    limit: MAX_COMPOUNDS,
                });
            }
            let (compound, after_compound) = self.parse_compound(next)?;
            combinators.push(combinator);
            compounds.push(compound);
            index = after_compound;
        }
        Ok((Selector::new(compounds, combinators), index))
    }

    /// Parses one compound selector that starts at `start`.
    fn parse_compound(&self, start: usize) -> Result<(CompoundSelector, usize), SelectorError> {
        let mut simples = Vec::new();
        let mut first = true;
        let (mut index, _) = self.skip_trivia(start);
        loop {
            index = self.skip_comments(index);
            let Some(token) = self.items.get(index) else {
                break;
            };
            match token.kind {
                TokenKind::Ident if first => {
                    simples.push(SimpleSelector::Type(decode_ident(token.text)));
                    index += 1;
                }
                TokenKind::Delim('*') if first => {
                    simples.push(SimpleSelector::Universal);
                    index += 1;
                }
                TokenKind::Hash { id: true } => {
                    simples.push(SimpleSelector::Id(decode_ident(
                        token.hash_name().unwrap_or(token.text),
                    )));
                    index += 1;
                }
                TokenKind::Delim('.') => {
                    let name_index = self.skip_comments(index + 1);
                    let Some(name) = self.items.get(name_index) else {
                        return Err(SelectorError::UnexpectedEnd);
                    };
                    if name.kind != TokenKind::Ident {
                        return Err(SelectorError::UnexpectedToken);
                    }
                    simples.push(SimpleSelector::Class(decode_ident(name.text)));
                    index = name_index + 1;
                }
                TokenKind::LeftBracket => {
                    let (attribute, next) = self.parse_attribute(index + 1)?;
                    simples.push(SimpleSelector::Attribute(attribute));
                    index = next;
                }
                TokenKind::Colon => return Err(SelectorError::UnsupportedPseudo),
                _ => break,
            }
            first = false;
        }
        if simples.is_empty() {
            return Err(match self.items.get(index) {
                None => SelectorError::UnexpectedEnd,
                Some(_) => SelectorError::UnexpectedToken,
            });
        }
        Ok((CompoundSelector::new(simples), index))
    }

    /// Parses an attribute selector after the `[`.
    fn parse_attribute(&self, start: usize) -> Result<(AttributeSelector, usize), SelectorError> {
        // A `[` always opens a bracket token, so the name follows directly.
        let (index, _) = self.skip_trivia(start);
        let Some(name) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        if name.kind != TokenKind::Ident {
            return Err(SelectorError::UnexpectedToken);
        }
        let name = decode_ident(name.text);
        let (index, _) = self.skip_trivia(index + 1);
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        if token.kind == TokenKind::RightBracket {
            return Ok((
                AttributeSelector::new(name, AttributeOperator::Exists, String::new()),
                index + 1,
            ));
        }
        let (operator, after_operator) = self.parse_operator(index)?;
        let (value_index, _) = self.skip_trivia(after_operator);
        let Some(value) = self.items.get(value_index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let value = match value.kind {
            TokenKind::Ident => decode_ident(value.text),
            TokenKind::String { unclosed: false } => {
                decode_escapes(value.text.get(1..value.text.len() - 1).unwrap_or(""))
            }
            _ => return Err(SelectorError::UnexpectedToken),
        };
        let (closing, _) = self.skip_trivia(value_index + 1);
        match self.items.get(closing) {
            Some(token) if token.kind == TokenKind::RightBracket => {
                Ok((AttributeSelector::new(name, operator, value), closing + 1))
            }
            None => Err(SelectorError::UnexpectedEnd),
            Some(_) => Err(SelectorError::UnexpectedToken),
        }
    }

    /// Parses the comparison operator of an attribute selector.
    fn parse_operator(&self, index: usize) -> Result<(AttributeOperator, usize), SelectorError> {
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let operator = match token.kind {
            TokenKind::Delim('=') => return Ok((AttributeOperator::Equals, index + 1)),
            TokenKind::Delim('~') => AttributeOperator::Includes,
            TokenKind::Delim('|') => AttributeOperator::DashMatch,
            TokenKind::Delim('^') => AttributeOperator::Prefix,
            TokenKind::Delim('$') => AttributeOperator::Suffix,
            TokenKind::Delim('*') => AttributeOperator::Substring,
            _ => return Err(SelectorError::UnexpectedToken),
        };
        match self.items.get(index + 1).map(|token| token.kind) {
            Some(TokenKind::Delim('=')) => Ok((operator, index + 2)),
            None => Err(SelectorError::UnexpectedEnd),
            Some(_) => Err(SelectorError::UnexpectedToken),
        }
    }

    /// Skips comments only.
    fn skip_comments(&self, mut index: usize) -> usize {
        while self
            .items
            .get(index)
            .is_some_and(|token| token.kind == TokenKind::Comment)
        {
            index += 1;
        }
        index
    }

    /// Skips comments and whitespace, and reports whether whitespace was skipped.
    fn skip_trivia(&self, mut index: usize) -> (usize, bool) {
        let mut saw_space = false;
        while let Some(token) = self.items.get(index) {
            match token.kind {
                TokenKind::Comment => {}
                TokenKind::Whitespace => saw_space = true,
                _ => break,
            }
            index += 1;
        }
        (index, saw_space)
    }
}

/// Decodes the escapes of one identifier only when it holds a backslash.
fn decode_ident(text: &str) -> String {
    if text.contains('\\') {
        decode_escapes(text)
    } else {
        text.to_owned()
    }
}
