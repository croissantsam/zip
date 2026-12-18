use super::Parser;
use crate::decode_escapes;
use crate::selector::error::SelectorError;
use crate::selector::simple::{
    AnPlusB, CompoundSelector, HasSelector, PseudoClass, SimpleSelector, Specificity,
};
use crate::selector::{Combinator, Selector, SelectorList};
use crate::token::{Token, TokenKind};

/// Parses the `An+B` argument of `:nth-child()` or `:nth-of-type()`.
pub(super) fn parse_an_plus_b(items: &[Token<'_>]) -> Result<AnPlusB, SelectorError> {
    let mut text = String::new();
    for token in items {
        text.push_str(token.text);
    }
    AnPlusB::parse(&text).ok_or(SelectorError::UnexpectedToken)
}

/// Parses `An+B [of S]` for `:nth-child()` and `:nth-last-child()`.
pub(super) fn parse_nth(
    items: &[Token<'_>],
) -> Result<(AnPlusB, Option<SelectorList>), SelectorError> {
    let mut depth = 0_usize;
    let mut of = None;
    for (index, token) in items.iter().enumerate() {
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen => depth += 1,
            TokenKind::RightParen => depth = depth.saturating_sub(1),
            TokenKind::Ident if depth == 0 && token.text.eq_ignore_ascii_case("of") => {
                of = Some(index);
                break;
            }
            _ => {}
        }
    }
    let Some(index) = of else {
        return Ok((parse_an_plus_b(items)?, None));
    };
    let an_plus_b = parse_an_plus_b(&items[..index])?;
    let list = parse_arguments(&items[index + 1..], false)?;
    if list.selectors().is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok((an_plus_b, Some(list)))
}

/// Parses the arguments of a logical pseudo-class.
///
/// A forgiving list drops the argument that fails to parse, as `:is()` and
/// `:where()` require. `:not()` passes `false`, so one bad argument makes the
/// whole list invalid.
pub(super) fn parse_arguments(
    items: &[Token<'_>],
    forgiving: bool,
) -> Result<SelectorList, SelectorError> {
    let mut selectors = Vec::new();
    let mut start = 0;
    let mut depth = 0_usize;
    let mut index = 0;
    while index <= items.len() {
        let boundary = index == items.len();
        let kind = items.get(index).map(|token| token.kind);
        match kind {
            Some(TokenKind::Function | TokenKind::LeftParen) => depth += 1,
            Some(TokenKind::RightParen) => depth = depth.saturating_sub(1),
            _ => {}
        }
        if boundary || (depth == 0 && kind == Some(TokenKind::Comma)) {
            let parsed = Parser {
                items: &items[start..index],
            }
            .parse_list();
            match parsed {
                Ok(list) => selectors.extend(list.selectors().iter().cloned()),
                Err(_) if forgiving => {}
                Err(error) => return Err(error),
            }
            if boundary {
                break;
            }
            start = index + 1;
        }
        index += 1;
    }
    // A forgiving list with no valid argument matches nothing, and is not an
    // error: `:is(ns|div)` with an undeclared prefix selects no element.
    Ok(SelectorList::new(selectors))
}

/// Parses the language list of `:lang()`, lowercased for comparison.
///
/// A language is an identifier or a string, and a comma separates the values.
pub(super) fn parse_language(items: &[Token<'_>]) -> Result<Vec<String>, SelectorError> {
    let mut values = Vec::new();
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment | TokenKind::Comma => {}
            TokenKind::Ident => values.push(decode_ident(token.text).to_ascii_lowercase()),
            TokenKind::String { unclosed: false } => {
                let text = token.text.get(1..token.text.len() - 1).unwrap_or("");
                values.push(decode_escapes(text).to_ascii_lowercase());
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    if values.is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok(values)
}

/// Parses the argument of `:dir()`: one direction keyword.
pub(super) fn parse_dir(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut value = None;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident if value.is_none() => {
                value = Some(decode_ident(token.text).to_ascii_lowercase());
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    value.ok_or(SelectorError::EmptySelector)
}

/// Parses the relative selector list of `:has()`.
///
/// Each argument is anchored to the subject, so `:has(> a)` becomes
/// `:scope > a`. The matcher then runs the usual engine over the subtree and
/// the following siblings of the subject.
pub(super) fn parse_has(items: &[Token<'_>]) -> Result<HasSelector, SelectorError> {
    let mut selectors = Vec::new();
    let mut specificity = Specificity::default();
    for argument in split_arguments(items) {
        if argument.is_empty() {
            return Err(SelectorError::EmptySelector);
        }
        let parser = Parser { items: argument };
        let (combinator, start) = parser.leading_combinator()?;
        let (selector, end) = parser.parse_complex(start)?;
        if parser.skip_trivia(end).0 != argument.len() {
            return Err(SelectorError::UnexpectedToken);
        }
        specificity = specificity.max(selector.specificity());
        selectors.push(anchor(combinator, selector));
    }
    if selectors.is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok(HasSelector::new(selectors, specificity))
}

/// Adds a `:scope` compound in front of `selector`, joined by `combinator`.
pub(super) fn anchor(combinator: Combinator, selector: Selector) -> Selector {
    let scope = CompoundSelector::new(vec![SimpleSelector::Pseudo(PseudoClass::HasAnchor)]);
    let mut compounds = Vec::with_capacity(selector.compounds().len() + 1);
    compounds.push(scope);
    compounds.extend(selector.compounds().iter().cloned());
    let mut combinators = Vec::with_capacity(selector.combinators().len() + 1);
    combinators.push(combinator);
    combinators.extend(selector.combinators().iter().copied());
    Selector::new(compounds, combinators)
}

/// Splits a token slice at the commas that are outside any function.
pub(super) fn split_arguments<'t, 'a>(items: &'t [Token<'a>]) -> Vec<&'t [Token<'a>]> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_usize;
    for (index, token) in items.iter().enumerate() {
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen => depth += 1,
            TokenKind::RightParen => depth = depth.saturating_sub(1),
            TokenKind::Comma if depth == 0 => {
                parts.push(&items[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(&items[start..]);
    parts
}

/// Decodes the escapes of one identifier only when it holds a backslash.
pub(super) fn decode_ident(text: &str) -> String {
    if text.contains('\\') {
        decode_escapes(text)
    } else {
        text.to_owned()
    }
}
