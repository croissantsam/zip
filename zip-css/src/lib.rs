//! CSS tokenizer and parser.
//!
//! This crate turns CSS text into tokens and rule structures. Selector
//! matching, the cascade and computed styles belong to `zip-style`. Layout and
//! painting belong to later crates. Nothing here reads or writes the DOM.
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
//! - Selectors are not parsed, no value is computed, and nothing is fetched.
//!   `@import` and `url()` stay text.

#![forbid(unsafe_code)]

mod parser;
mod token;
mod tokenizer;

#[cfg(test)]
mod tests;

pub use parser::{parse_stylesheet, AtRule, Declaration, ParseError, QualifiedRule, Stylesheet};
pub use token::{Token, TokenKind, Tokens};
pub use tokenizer::{decode_escapes, tokenize};
