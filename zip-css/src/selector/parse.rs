//! Parsing selectors from a rule prelude.

mod arguments;
mod attribute;

use crate::selector::error::SelectorError;
use crate::selector::simple::{
    CompoundSelector, Namespace, PseudoClass, PseudoElement, SimpleSelector, TypeSelector,
};
use crate::selector::{Combinator, MAX_COMPOUNDS, Selector, SelectorList};
use crate::token::{Token, TokenKind};
use crate::tokenize;

use arguments::{
    decode_ident, parse_an_plus_b, parse_arguments, parse_dir, parse_has, parse_language, parse_nth,
};

/// A namespace prefix that nobody declares, a pseudo-element the matcher does
/// not know and a malformed term make the list invalid.
pub fn parse_selector_list(input: &str) -> Result<SelectorList, SelectorError> {
    // CSS preprocessing turns a NUL into U+FFFD before tokenizing.
    let cleaned;
    let source = if input.contains('\0') {
        cleaned = input.replace('\0', "\u{fffd}");
        &cleaned
    } else {
        input
    };
    let tokens = tokenize(source);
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
                // `>>` is the legacy spelling of the descendant combinator, and
                // a suite case still uses it.
                Some(TokenKind::Delim('>')) => {
                    let next = self.skip_trivia(after_trivia + 1).0;
                    if self
                        .items
                        .get(next)
                        .is_some_and(|token| token.kind == TokenKind::Delim('>'))
                    {
                        (Combinator::Descendant, self.skip_trivia(next + 1).0)
                    } else {
                        (Combinator::Child, after_trivia + 1)
                    }
                }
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
        let mut pseudo_element = false;
        let (mut index, _) = self.skip_trivia(start);
        loop {
            index = self.skip_comments(index);
            let Some(token) = self.items.get(index) else {
                break;
            };
            match token.kind {
                TokenKind::Ident | TokenKind::Delim('*') | TokenKind::Delim('|') if first => {
                    let (selector, next) = self.parse_type(index)?;
                    simples.push(SimpleSelector::Type(selector));
                    index = next;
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
                TokenKind::Colon => {
                    let (pseudo, next) = self.parse_pseudo(index)?;
                    if pseudo_element {
                        return Err(SelectorError::UnexpectedToken);
                    }
                    if matches!(pseudo, PseudoClass::PseudoElement(_)) {
                        pseudo_element = true;
                    }
                    simples.push(SimpleSelector::Pseudo(pseudo));
                    index = next;
                }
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

    /// Parses a type selector that starts at `start`, with its namespace.
    ///
    /// The three bare forms are `div`, `*|div` and `|div`. A prefix that looks
    /// like a declared namespace is rejected, because Zip declares none.
    fn parse_type(&self, start: usize) -> Result<(TypeSelector, usize), SelectorError> {
        let (namespace, index) = self.parse_namespace(start)?;
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let (local_name, next) = match token.kind {
            TokenKind::Ident => (Some(decode_ident(token.text)), index + 1),
            TokenKind::Delim('*') => (None, index + 1),
            _ => return Err(SelectorError::UnexpectedToken),
        };
        Ok((TypeSelector::new(namespace, local_name), next))
    }

    /// Parses an optional namespace prefix before a type or attribute name.
    ///
    /// The forms are `*|name` (any namespace), `|name` (no namespace) and
    /// `prefix|name` (a declared namespace, which stays an error because Zip
    /// declares none). A pipe that starts an operator (`|=`) names no
    /// namespace. Each form needs an identifier or `*` as its name.
    fn parse_namespace(&self, start: usize) -> Result<(Namespace, usize), SelectorError> {
        let Some(token) = self.items.get(start) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let pipe = self.items.get(start + 1).map(|token| token.kind);
        let name_after_pipe = matches!(pipe, Some(TokenKind::Ident | TokenKind::Delim('*')));
        let after_pipe = self.items.get(start + 2).map(|token| token.kind);
        let name_after_two = matches!(after_pipe, Some(TokenKind::Ident | TokenKind::Delim('*')));
        match token.kind {
            // `*|name`: the name sits two tokens after the `*`.
            TokenKind::Delim('*') if pipe == Some(TokenKind::Delim('|')) && name_after_two => {
                Ok((Namespace::Any, start + 2))
            }
            // `|name`: the name sits right after the pipe.
            TokenKind::Delim('|') if name_after_pipe => Ok((Namespace::None, start + 1)),
            // `prefix|name`: the prefix is a name, so nobody declares it.
            TokenKind::Ident if pipe == Some(TokenKind::Delim('|')) && name_after_two => {
                Err(SelectorError::UnsupportedNamespace)
            }
            _ => Ok((Namespace::Default, start)),
        }
    }

    /// Parses a pseudo-class after its `:`.
    ///
    /// The bare forms are `:first-child`, `:last-child`, `:empty` and the three
    /// state classes that never match yet. The functional forms are `:is()`,
    /// `:not()`, `:where()`, `:nth-child()` and `:nth-of-type()`. Anything else
    /// stays an error.
    fn parse_pseudo(&self, colon: usize) -> Result<(PseudoClass, usize), SelectorError> {
        let Some(token) = self.items.get(colon + 1) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        // `::before` and its companions select no element, so they parse and
        // never match. A functional pseudo-element such as `::slotted(foo)`
        // selects no element of the light tree either, and an unclosed one ends
        // at end of input, as a CSS block does. Any other two-colon name stays
        // an error.
        if token.kind == TokenKind::Colon {
            let Some(name) = self.items.get(colon + 2) else {
                return Err(SelectorError::UnexpectedEnd);
            };
            if name.kind == TokenKind::Ident {
                let kind = match decode_ident(name.text).to_ascii_lowercase().as_str() {
                    "before" => Some(PseudoElement::Before),
                    "after" => Some(PseudoElement::After),
                    "first-line" => Some(PseudoElement::FirstLine),
                    "first-letter" => Some(PseudoElement::FirstLetter),
                    "selection" => Some(PseudoElement::Selection),
                    _ => None,
                };
                if let Some(kind) = kind {
                    return Ok((PseudoClass::PseudoElement(kind), colon + 3));
                }
            }
            if name.kind == TokenKind::Function
                && matches!(
                    name.function_name()
                        .unwrap_or_default()
                        .to_ascii_lowercase()
                        .as_str(),
                    "slotted" | "part" | "cue" | "highlight" | "picker"
                )
            {
                let next = match self.function_body(colon + 2) {
                    Ok((_, closing)) => closing + 1,
                    Err(_) => self.items.len(),
                };
                return Ok((PseudoClass::PseudoElement(PseudoElement::Other), next));
            }
            return Err(SelectorError::UnsupportedPseudo);
        }
        if token.kind == TokenKind::Ident {
            let name = decode_ident(token.text).to_ascii_lowercase();
            let pseudo = match name.as_str() {
                "first-child" => PseudoClass::FirstChild,
                "last-child" => PseudoClass::LastChild,
                "first-of-type" => PseudoClass::FirstOfType,
                "last-of-type" => PseudoClass::LastOfType,
                "only-child" => PseudoClass::OnlyChild,
                "only-of-type" => PseudoClass::OnlyOfType,
                "empty" => PseudoClass::Empty,
                "invalid" => PseudoClass::Invalid,
                "scope" => PseudoClass::Scope,
                "root" => PseudoClass::Root,
                "host" => PseudoClass::Host,
                "link" | "any-link" => PseudoClass::Link,
                "visited" => PseudoClass::Visited,
                "target" => PseudoClass::Target,
                "enabled" => PseudoClass::Enabled,
                "disabled" => PseudoClass::Disabled,
                "checked" => PseudoClass::Checked,
                "hover" | "active" | "focus" => PseudoClass::Never,
                // The one-colon spelling of a pseudo-element.
                "before" => PseudoClass::PseudoElement(PseudoElement::Before),
                "after" => PseudoClass::PseudoElement(PseudoElement::After),
                "first-line" => PseudoClass::PseudoElement(PseudoElement::FirstLine),
                "first-letter" => PseudoClass::PseudoElement(PseudoElement::FirstLetter),
                _ => return Err(SelectorError::UnsupportedPseudo),
            };
            return Ok((pseudo, colon + 2));
        }
        let Some(name) = token.function_name() else {
            return Err(SelectorError::UnsupportedPseudo);
        };
        let (start, closing) = self.function_body(colon + 1)?;
        let arguments = &self.items[start..closing];
        let pseudo = match name.to_ascii_lowercase().as_str() {
            "is" => PseudoClass::Is(parse_arguments(arguments, true)?),
            "where" => PseudoClass::Where(parse_arguments(arguments, true)?),
            "not" => PseudoClass::Not(parse_arguments(arguments, false)?),
            "lang" => PseudoClass::Lang(parse_language(arguments)?),
            "dir" => PseudoClass::Dir(parse_dir(arguments)?),
            "has" => PseudoClass::Has(parse_has(arguments)?),
            "nth-child" => {
                let (an_plus_b, of) = parse_nth(arguments)?;
                PseudoClass::NthChild(an_plus_b, of)
            }
            "nth-of-type" => PseudoClass::NthOfType(parse_an_plus_b(arguments)?),
            "nth-last-child" => {
                let (an_plus_b, of) = parse_nth(arguments)?;
                PseudoClass::NthLastChild(an_plus_b, of)
            }
            "nth-last-of-type" => PseudoClass::NthLastOfType(parse_an_plus_b(arguments)?),
            _ => return Err(SelectorError::UnsupportedPseudo),
        };
        Ok((pseudo, closing + 1))
    }

    /// Returns the token range inside the function that opens at `open`.
    ///
    /// The range excludes both parentheses. A function token opens a
    /// parenthesis, so nesting is counted on `Function` and `(` alike.
    fn function_body(&self, open: usize) -> Result<(usize, usize), SelectorError> {
        let mut depth = 1_usize;
        let mut index = open + 1;
        while let Some(token) = self.items.get(index) {
            match token.kind {
                TokenKind::Function | TokenKind::LeftParen => depth += 1,
                TokenKind::RightParen => {
                    depth -= 1;
                    if depth == 0 {
                        return Ok((open + 1, index));
                    }
                }
                _ => {}
            }
            index += 1;
        }
        Err(SelectorError::UnexpectedEnd)
    }

    /// Reads the combinator that opens a relative selector.
    ///
    /// No combinator means the descendant one, which is what `:has(.a)` asks
    /// for.
    fn leading_combinator(&self) -> Result<(Combinator, usize), SelectorError> {
        let (index, _) = self.skip_trivia(0);
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::EmptySelector);
        };
        let combinator = match token.kind {
            TokenKind::Delim('>') => Combinator::Child,
            TokenKind::Delim('+') => Combinator::NextSibling,
            TokenKind::Delim('~') => Combinator::SubsequentSibling,
            _ => return Ok((Combinator::Descendant, index)),
        };
        Ok((combinator, index + 1))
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
