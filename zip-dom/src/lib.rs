//! Arena-based document object model.
//!
//! Nodes live in one [`Document`] and are referenced by [`NodeId`] from
//! `zip-base`. Parent and child links are explicit vectors; the DOM uses no
//! `Rc<RefCell>` and no shared mutable state. Mutations go through `Document`,
//! which keeps the tree consistent.
//!
//! This milestone supports the HTML node types: document, doctype, element,
//! text and comment. DOM scripting bindings, events and selectors arrive in
//! later milestones.

#![forbid(unsafe_code)]

mod document;
mod error;
mod node;

pub use document::Document;
pub use error::DomError;
pub use node::{Attribute, Doctype, Element, Namespace, Node, NodeData, ProcessingInstruction};
pub use zip_base::NodeId;
