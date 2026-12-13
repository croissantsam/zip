//! Arena-based document object model.
//!
//! Nodes live in one [`Document`] and are referenced by [`NodeId`] from
//! `zip-base`. Parent and child links are explicit vectors; the DOM uses no
//! `Rc<RefCell>` and no shared mutable state. Mutations go through `Document`,
//! which keeps the tree consistent.
//!
//! This milestone supports the HTML node types: document, doctype, element,
//! text and comment. DOM scripting bindings, events and selectors arrive in
//! later milestones. The document also implements the `html5lib_parser::TreeSink`
//! trait, so the HTML parser fills it, and [`parse_document`] and
//! [`parse_fragment`] run that parser into a new document.

#![forbid(unsafe_code)]

mod document;
mod error;
mod node;
mod parse;
mod sink;

pub use document::Document;
pub use error::DomError;
pub use node::{Attribute, Doctype, Element, Namespace, Node, NodeData, ProcessingInstruction};
pub use parse::{parse_document, parse_document_with, parse_document_with_scripts, parse_fragment};
pub use zip_base::NodeId;
