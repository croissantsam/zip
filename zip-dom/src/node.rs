//! Node data types stored by a [`Document`](crate::Document).

use crate::NodeId;

/// Document type metadata from a doctype token.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Doctype {
    name: String,
    public_id: Option<String>,
    system_id: Option<String>,
}

impl Doctype {
    /// Creates a doctype with a name and no identifiers.
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            public_id: None,
            system_id: None,
        }
    }

    /// Creates a doctype with optional public and system identifiers.
    pub fn with_ids(
        name: impl Into<String>,
        public_id: Option<String>,
        system_id: Option<String>,
    ) -> Self {
        Self {
            name: name.into(),
            public_id,
            system_id,
        }
    }

    /// Returns the doctype name.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the public identifier, when present.
    pub fn public_id(&self) -> Option<&str> {
        self.public_id.as_deref()
    }

    /// Returns the system identifier, when present.
    pub fn system_id(&self) -> Option<&str> {
        self.system_id.as_deref()
    }
}

/// One element attribute. Attribute names are stored lowercase.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Attribute {
    pub(crate) name: Box<str>,
    pub(crate) value: String,
}

impl Attribute {
    pub(crate) fn new(name: Box<str>, value: String) -> Self {
        Self { name, value }
    }

    /// Returns the lowercase attribute name.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the attribute value.
    pub fn value(&self) -> &str {
        &self.value
    }
}

/// An HTML element with ordered attributes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Element {
    pub(crate) name: Box<str>,
    pub(crate) attributes: Vec<Attribute>,
}

impl Element {
    /// Returns the lowercase element name.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns attributes in insertion order.
    pub fn attributes(&self) -> &[Attribute] {
        &self.attributes
    }

    /// Returns an attribute value. Comparison ignores ASCII case.
    pub fn attribute(&self, name: &str) -> Option<&str> {
        self.attributes
            .iter()
            .find(|attribute| attribute.name.eq_ignore_ascii_case(name))
            .map(Attribute::value)
    }
}

/// The data held by one DOM node.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NodeData {
    /// The document root node.
    Document,
    /// A document type declaration.
    Doctype(Doctype),
    /// An HTML element.
    Element(Element),
    /// A text node.
    Text(String),
    /// A comment node.
    Comment(String),
}

impl NodeData {
    /// Returns the element data, when this node is an element.
    pub fn as_element(&self) -> Option<&Element> {
        match self {
            Self::Element(element) => Some(element),
            _ => None,
        }
    }

    /// Returns the doctype data, when this node is a doctype.
    pub fn as_doctype(&self) -> Option<&Doctype> {
        match self {
            Self::Doctype(doctype) => Some(doctype),
            _ => None,
        }
    }

    /// Returns the text, when this node is a text node.
    pub fn as_text(&self) -> Option<&str> {
        match self {
            Self::Text(text) => Some(text),
            _ => None,
        }
    }

    /// Returns the comment text, when this node is a comment.
    pub fn as_comment(&self) -> Option<&str> {
        match self {
            Self::Comment(comment) => Some(comment),
            _ => None,
        }
    }

    /// Returns `true` for the document root node.
    pub fn is_document(&self) -> bool {
        matches!(self, Self::Document)
    }
}

/// One node in a document tree.
#[derive(Debug)]
pub struct Node {
    pub(crate) data: NodeData,
    pub(crate) parent: Option<NodeId>,
    pub(crate) children: Vec<NodeId>,
}

impl Node {
    /// Returns the node data.
    pub fn data(&self) -> &NodeData {
        &self.data
    }

    /// Returns the parent node.
    pub fn parent(&self) -> Option<NodeId> {
        self.parent
    }

    /// Returns child identifiers in tree order.
    pub fn children(&self) -> &[NodeId] {
        &self.children
    }

    /// Returns `true` when this is the document root node.
    pub fn is_document(&self) -> bool {
        self.data.is_document()
    }

    /// Returns the element data, when this node is an element.
    pub fn as_element(&self) -> Option<&Element> {
        self.data.as_element()
    }
}
