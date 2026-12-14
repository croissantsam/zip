//! The smallest tree the HTML parser can fill.
//!
//! The runner needs only the elements and their attributes, so this tree keeps
//! every node in a vector and reads nothing back but a name and an attribute.
//! The parser writes into it through `TreeSink` and never sees the runner.

use html5lib_parser::{Namespace, TreeSink};

/// One node of the probe tree.
#[derive(Debug, Default)]
struct Node {
    name: Option<String>,
    attributes: Vec<(String, String)>,
    parent: Option<usize>,
    children: Vec<usize>,
}

/// A tree with the document at index 0.
#[derive(Debug, Default)]
pub(crate) struct Probe {
    nodes: Vec<Node>,
}

impl Probe {
    /// Creates an empty tree with its document node.
    pub(crate) fn new() -> Self {
        Self {
            nodes: vec![Node::default()],
        }
    }

    /// Returns the element nodes in document order.
    pub(crate) fn elements(&self) -> Vec<usize> {
        let mut order = Vec::new();
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            if self.nodes[node].name.is_some() {
                order.push(node);
            }
            let children = &self.nodes[node].children;
            for &child in children.iter().rev() {
                pending.push(child);
            }
        }
        order
    }

    /// Returns the element name of a node.
    pub(crate) fn name(&self, node: usize) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    /// Returns an attribute value, ignoring ASCII case in the name.
    pub(crate) fn attribute(&self, node: usize, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    fn push(&mut self, node: Node) -> usize {
        self.nodes.push(node);
        self.nodes.len() - 1
    }
}

impl TreeSink for Probe {
    type Node = usize;

    fn root(&self) -> Self::Node {
        0
    }

    fn create_element(&mut self, _namespace: Namespace, name: &str) -> Self::Node {
        self.push(Node {
            name: Some(name.to_owned()),
            ..Node::default()
        })
    }

    fn create_text(&mut self, _text: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_comment(&mut self, _text: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_doctype(
        &mut self,
        _name: &str,
        _public_id: Option<&str>,
        _system_id: Option<&str>,
    ) -> Self::Node {
        self.push(Node::default())
    }

    fn create_processing_instruction(&mut self, _target: &str, _data: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_contents(&mut self) -> Self::Node {
        self.push(Node::default())
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if self.nodes[child].parent.is_some() {
            return false;
        }
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.push(child);
        true
    }

    fn append_text(&mut self, parent: Self::Node, _text: &str) -> Option<Self::Node> {
        let child = self.push(Node::default());
        self.append_child(parent, child).then_some(child)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == reference)
        else {
            return false;
        };
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.insert(position, child);
        true
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == child)
        else {
            return false;
        };
        self.nodes[parent].children.remove(position);
        self.nodes[child].parent = None;
        true
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        _prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let attributes = &mut self.nodes[node].attributes;
        match attributes.iter_mut().find(|attribute| attribute.0 == name) {
            Some(attribute) => attribute.1 = value.to_owned(),
            None => attributes.push((name.to_owned(), value.to_owned())),
        }
        true
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.nodes[node].parent
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.nodes[node].children.clone()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    fn element_namespace(&self, _node: Self::Node) -> Option<Namespace> {
        None
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        self.nodes[node]
            .attributes
            .iter()
            .map(|attribute| (None, attribute.0.as_str(), attribute.1.as_str()))
            .collect()
    }

    fn text(&self, _node: Self::Node) -> Option<&str> {
        None
    }

    fn is_doctype(&self, _node: Self::Node) -> bool {
        false
    }

    fn is_contents(&self, _node: Self::Node) -> bool {
        false
    }
}
