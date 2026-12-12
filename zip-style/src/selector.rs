//! Element facts for a `zip-dom` document.

use zip_css::ElementFacts;
use zip_dom::{Document, NodeId};

/// Reads the facts that selector matching needs from a document.
pub(crate) struct DomFacts<'a> {
    document: &'a Document,
}

impl<'a> DomFacts<'a> {
    /// Creates a view of one document.
    pub(crate) fn new(document: &'a Document) -> Self {
        Self { document }
    }
}

impl ElementFacts for DomFacts<'_> {
    type Node = NodeId;

    fn local_name(&self, node: Self::Node) -> Option<&str> {
        self.document.element_name(node)
    }

    fn id(&self, node: Self::Node) -> Option<&str> {
        self.document.attribute(node, "id")
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.document.attribute(node, name)
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        self.document.element_name(parent).map(|_| parent)
    }

    fn previous_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        let children = self.document.node(parent)?.children();
        let position = children.iter().position(|child| *child == node)?;
        children[..position]
            .iter()
            .rev()
            .copied()
            .find(|sibling| self.document.element_name(*sibling).is_some())
    }
}
