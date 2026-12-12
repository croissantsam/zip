//! CSS tokenizer and parser.
//!
//! This crate turns CSS text into tokens and rule structures, and matches a
//! parsed selector against element facts the caller supplies. The cascade and
//! computed styles belong to `zip-style`. Layout and painting belong to later
//! crates. Nothing here reads or writes the DOM.
//!
//! Parsing and style computation stay separate: this crate answers only "what
//! does the text say", never "which declaration wins".
//!
//! # Scope (start of M2)
//!
//! - Tokens follow CSS Syntax Level 3 section 4 and keep exact source slices.
//!   Escapes decide token boundaries but are only decoded on request with
//!   [`decode_escapes`].
//! - [`parse_stylesheet`] builds qualified rules with declaration lists and
//!   keeps at-rules raw for a later milestone.
//! - [`parse_selector_list`] parses the selector prelude into compound
//!   selectors and combinators. [`ElementFacts`] lets a caller match them
//!   against its own tree without this crate seeing a document.
//! - No value is computed and nothing is fetched. `@import` and `url()` stay
//!   text.

#![forbid(unsafe_code)]

mod parser;
mod selector;
mod token;
mod tokenizer;

#[cfg(test)]
mod tests;

pub use parser::{parse_stylesheet, AtRule, Declaration, ParseError, QualifiedRule, Stylesheet};
pub use selector::{
    parse_selector_list, AttributeOperator, AttributeSelector, Combinator, CompoundSelector,
    ElementFacts, Selector, SelectorError, SelectorList, SimpleSelector, Specificity,
    MAX_COMPOUNDS,
};
pub use token::{Token, TokenKind, Tokens};
pub use tokenizer::{decode_escapes, tokenize};
