//! Element facts for a `zip-dom` document.

use zip_css::ElementFacts;
use zip_dom::{Document, NodeData, NodeId};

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

    fn namespace_uri(&self, node: Self::Node) -> Option<&str> {
        self.document
            .node(node)?
            .data()
            .as_element()
            .map(|element| element.namespace_uri())
    }

    fn attribute_in(
        &self,
        node: Self::Node,
        namespace: Option<&str>,
        local_name: &str,
    ) -> Option<&str> {
        self.document
            .node(node)?
            .data()
            .as_element()?
            .attributes()
            .iter()
            .find(|attribute| {
                let same_namespace = match namespace {
                    Some(uri) => attribute.namespace() == Some(uri),
                    None => attribute.namespace().is_none(),
                };
                same_namespace && attribute.name().eq_ignore_ascii_case(local_name)
            })
            .map(|attribute| attribute.value())
    }

    fn attribute_any_namespace(&self, node: Self::Node, local_name: &str) -> Option<&str> {
        self.document
            .node(node)?
            .data()
            .as_element()?
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(local_name))
            .map(|attribute| attribute.value())
    }

    fn first_child(&self, node: Self::Node) -> Option<Self::Node> {
        self.document
            .node(node)?
            .children()
            .iter()
            .copied()
            .find(|child| self.document.element_name(*child).is_some())
    }

    fn is_document_element(&self, node: Self::Node) -> bool {
        let Some(parent) = self.document.node(node).and_then(|node| node.parent()) else {
            return false;
        };
        self.document.is_document_root(parent)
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

    fn next_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        let children = self.document.node(parent)?.children();
        let position = children.iter().position(|child| *child == node)?;
        children[position + 1..]
            .iter()
            .copied()
            .find(|sibling| self.document.element_name(*sibling).is_some())
    }

    fn element_index(&self, node: Self::Node) -> Option<u32> {
        self.document.element_name(node)?;
        let Some(parent) = self.document.node(node)?.parent() else {
            return Some(1);
        };
        let mut index = 0;
        for child in self.document.node(parent)?.children() {
            if self.document.element_name(*child).is_some() {
                index += 1;
                if *child == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn same_type_index(&self, node: Self::Node) -> Option<u32> {
        let name = self.document.element_name(node)?;
        let Some(parent) = self.document.node(node)?.parent() else {
            return Some(1);
        };
        let mut index = 0;
        for child in self.document.node(parent)?.children() {
            if self
                .document
                .element_name(*child)
                .is_some_and(|found| found.eq_ignore_ascii_case(name))
            {
                index += 1;
                if *child == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn is_empty(&self, node: Self::Node) -> bool {
        if self.document.element_name(node).is_none() {
            return false;
        }
        let Some(current) = self.document.node(node) else {
            return false;
        };
        current.children().iter().all(|child| {
            match self.document.node(*child).map(|child| child.data()) {
                Some(NodeData::Comment(_)) | Some(NodeData::ProcessingInstruction(_)) => true,
                Some(NodeData::Text(text)) => text.is_empty(),
                _ => false,
            }
        })
    }
}
