//! Parsing selectors from a rule prelude.

use crate::decode_escapes;
use crate::selector::error::SelectorError;
use crate::selector::simple::{
    AnPlusB, AttributeOperator, AttributeSelector, CompoundSelector, HasSelector, Namespace,
    PseudoClass, SimpleSelector, Specificity, TypeSelector,
};
use crate::selector::{Combinator, MAX_COMPOUNDS, Selector, SelectorList};
use crate::token::{Token, TokenKind};
use crate::tokenize;

/// Parses a comma separated selector list.
///
/// The input is the prelude of a qualified rule, for example `p.note > a`.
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
            if name.kind == TokenKind::Ident
                && matches!(
                    decode_ident(name.text).to_ascii_lowercase().as_str(),
                    "before" | "after" | "first-line" | "first-letter" | "selection"
                )
            {
                return Ok((PseudoClass::PseudoElement, colon + 3));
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
                return Ok((PseudoClass::PseudoElement, next));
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
                "before" | "after" | "first-line" | "first-letter" => PseudoClass::PseudoElement,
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

    /// Parses an attribute selector after the `[`.
    fn parse_attribute(&self, start: usize) -> Result<(AttributeSelector, usize), SelectorError> {
        // A `[` always opens a bracket token, so the name follows directly.
        let (index, _) = self.skip_trivia(start);
        let (namespace, index) = self.parse_namespace(index)?;
        let Some(name) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        if name.kind != TokenKind::Ident {
            return Err(SelectorError::UnexpectedToken);
        }
        let name = decode_ident(name.text);
        let (index, _) = self.skip_trivia(index + 1);
        let Some(token) = self.items.get(index) else {
            // End of input closes the block, so `[align` is `[align]`.
            return Ok((
                AttributeSelector::with_case(
                    namespace,
                    name,
                    AttributeOperator::Exists,
                    String::new(),
                    false,
                ),
                index,
            ));
        };
        if token.kind == TokenKind::RightBracket {
            return Ok((
                AttributeSelector::with_case(
                    namespace,
                    name,
                    AttributeOperator::Exists,
                    String::new(),
                    false,
                ),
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
        let (after_value, _) = self.skip_trivia(value_index + 1);
        let (ignore_case, after_flag) = self.parse_attribute_flag(after_value)?;
        let (closing, _) = self.skip_trivia(after_flag);
        let attribute = AttributeSelector::with_case(namespace, name, operator, value, ignore_case);
        match self.items.get(closing) {
            Some(token) if token.kind == TokenKind::RightBracket => Ok((attribute, closing + 1)),
            // End of input closes the block, so `[align="center"` is valid.
            None => Ok((attribute, closing)),
            Some(_) => Err(SelectorError::UnexpectedToken),
        }
    }

    /// Parses the optional `i` or `s` flag that follows the value.
    ///
    /// `i` asks for a comparison that ignores ASCII case, `s` spells the
    /// default out. Anything else is left where it is, for the caller to
    /// reject.
    fn parse_attribute_flag(&self, index: usize) -> Result<(bool, usize), SelectorError> {
        let Some(token) = self.items.get(index) else {
            return Ok((false, index));
        };
        if token.kind != TokenKind::Ident {
            return Ok((false, index));
        }
        match decode_ident(token.text).to_ascii_lowercase().as_str() {
            "i" => Ok((true, index + 1)),
            "s" => Ok((false, index + 1)),
            _ => Ok((false, index)),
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

/// Parses the `An+B` argument of `:nth-child()` or `:nth-of-type()`.
fn parse_an_plus_b(items: &[Token<'_>]) -> Result<AnPlusB, SelectorError> {
    let mut text = String::new();
    for token in items {
        text.push_str(token.text);
    }
    AnPlusB::parse(&text).ok_or(SelectorError::UnexpectedToken)
}

/// Parses `An+B [of S]` for `:nth-child()` and `:nth-last-child()`.
fn parse_nth(items: &[Token<'_>]) -> Result<(AnPlusB, Option<SelectorList>), SelectorError> {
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
fn parse_arguments(items: &[Token<'_>], forgiving: bool) -> Result<SelectorList, SelectorError> {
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
fn parse_language(items: &[Token<'_>]) -> Result<Vec<String>, SelectorError> {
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
fn parse_dir(items: &[Token<'_>]) -> Result<String, SelectorError> {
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
fn parse_has(items: &[Token<'_>]) -> Result<HasSelector, SelectorError> {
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
fn anchor(combinator: Combinator, selector: Selector) -> Selector {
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
fn split_arguments<'t, 'a>(items: &'t [Token<'a>]) -> Vec<&'t [Token<'a>]> {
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
fn decode_ident(text: &str) -> String {
    if text.contains('\\') {
        decode_escapes(text)
    } else {
        text.to_owned()
    }
}
