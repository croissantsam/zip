//! Node data types stored by a [`Document`](crate::Document).

use crate::NodeId;

/// Document type metadata from a doctype token.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Doctype {
    name: Box<str>,
    /// Both identifiers in one box, because most doctypes have neither and the
    /// two options would cost sixteen bytes on every node in the tree.
    ids: Option<Box<DoctypeIds>>,
}

/// The public and system identifiers of a doctype.
#[derive(Clone, Debug, PartialEq, Eq)]
struct DoctypeIds {
    public_id: Option<Box<str>>,
    system_id: Option<Box<str>>,
}

impl Doctype {
    /// Creates a doctype with a name and no identifiers.
    pub fn new(name: impl Into<Box<str>>) -> Self {
        Self {
            name: name.into(),
            ids: None,
        }
    }

    /// Creates a doctype with optional public and system identifiers.
    pub fn with_ids(
        name: impl Into<Box<str>>,
        public_id: Option<Box<str>>,
        system_id: Option<Box<str>>,
    ) -> Self {
        Self {
            name: name.into(),
            ids: if public_id.is_none() && system_id.is_none() {
                None
            } else {
                Some(Box::new(DoctypeIds {
                    public_id,
                    system_id,
                }))
            },
        }
    }

    /// Returns the doctype name.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the public identifier, when present.
    pub fn public_id(&self) -> Option<&str> {
        self.ids.as_ref()?.public_id.as_deref()
    }

    /// Returns the system identifier, when present.
    pub fn system_id(&self) -> Option<&str> {
        self.ids.as_ref()?.system_id.as_deref()
    }
}

/// One element attribute. Attribute names are stored lowercase.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Attribute {
    pub(crate) name: Box<str>,
    pub(crate) prefix: Option<Box<str>>,
    pub(crate) value: String,
}

impl Attribute {
    /// Creates an attribute with a name and value and no namespace prefix.
    ///
    /// The name keeps the case that the caller gives. HTML attributes are
    /// lowercase, so callers lower the name as [`Document::set_attribute`](crate::Document::set_attribute)
    /// does.
    pub fn new(name: impl Into<Box<str>>, value: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            prefix: None,
            value: value.into(),
        }
    }

    pub(crate) fn with_prefix(mut self, prefix: Box<str>) -> Self {
        self.prefix = Some(prefix);
        self
    }

    /// Returns the lowercase local attribute name, without its prefix.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the namespace prefix, such as `xlink`, when the attribute has
    /// one.
    ///
    /// A foreign attribute keeps its prefix apart from its local name, so
    /// `xlink:href` is the prefix `xlink` and the name `href`. An HTML
    /// attribute such as `xlink:href` in an HTML element has no prefix: its
    /// whole name stays as written.
    pub fn prefix(&self) -> Option<&str> {
        self.prefix.as_deref()
    }

    /// Replaces the attribute value.
    pub(crate) fn set_value(&mut self, value: &str) {
        self.value.clear();
        self.value.push_str(value);
    }

    /// Returns the attribute value.
    pub fn value(&self) -> &str {
        &self.value
    }
}

/// The namespace of an element.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Namespace {
    /// The HTML namespace.
    Html,
    /// The SVG namespace.
    Svg,
    /// The MathML namespace.
    MathMl,
}

/// An element with ordered attributes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Element {
    pub(crate) name: Box<str>,
    pub(crate) namespace: Namespace,
    /// The attributes, or `None` when the element has none.
    ///
    /// An option keeps the common case at eight bytes instead of a vector's
    /// twenty-four, which matters because a page holds many elements and few
    /// attributes.
    pub(crate) attributes: Option<Box<[Attribute]>>,
}

impl Element {
    /// Returns the local element name. HTML names are lowercase; SVG names keep
    /// their required capitalization, such as `foreignObject`.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the element namespace.
    pub fn namespace(&self) -> Namespace {
        self.namespace
    }

    /// Returns attributes in insertion order.
    pub fn attributes(&self) -> &[Attribute] {
        self.attributes.as_deref().unwrap_or_default()
    }

    /// Returns the attribute with `name` and `prefix`, to change in place.
    pub(crate) fn attribute_mut(
        &mut self,
        name: &str,
        prefix: Option<&str>,
    ) -> Option<&mut Attribute> {
        self.attributes
            .as_deref_mut()?
            .iter_mut()
            .find(|attribute| {
                attribute.name.eq_ignore_ascii_case(name) && attribute.prefix() == prefix
            })
    }

    /// Adds `attribute`, or replaces the one with the same name and prefix.
    pub(crate) fn insert_attribute(&mut self, attribute: Attribute) {
        let existing = self.attributes.as_deref().unwrap_or_default();
        let position = existing.iter().position(|candidate| {
            candidate.name.eq_ignore_ascii_case(attribute.name())
                && candidate.prefix() == attribute.prefix()
        });
        match position {
            Some(position) => {
                if let Some(attributes) = self.attributes.as_deref_mut() {
                    attributes[position] = attribute;
                }
            }
            // Copying into a vector and then boxing it would allocate twice.
            // Most elements carry no attribute or one, so a box built straight
            // from the items is both smaller and faster.
            None => {
                self.attributes = Some(match existing {
                    [] => Box::new([attribute]),
                    [one] => Box::new([one.clone(), attribute]),
                    [one, two] => Box::new([one.clone(), two.clone(), attribute]),
                    _ => {
                        let mut attributes = existing.to_vec();
                        attributes.push(attribute);
                        attributes.into_boxed_slice()
                    }
                });
            }
        }
    }

    /// Removes the attribute named `name`, and changes nothing when it is absent.
    pub(crate) fn remove_attribute(&mut self, name: &str) {
        let Some(attributes) = self.attributes.as_deref() else {
            return;
        };
        if !attributes
            .iter()
            .any(|attribute| attribute.name.eq_ignore_ascii_case(name))
        {
            return;
        }
        let kept: Vec<Attribute> = attributes
            .iter()
            .filter(|attribute| !attribute.name.eq_ignore_ascii_case(name))
            .cloned()
            .collect();
        self.attributes = if kept.is_empty() {
            None
        } else {
            Some(kept.into_boxed_slice())
        };
    }

    /// Returns an attribute value by local name, without its prefix.
    ///
    /// Comparison ignores ASCII case.
    pub fn attribute(&self, name: &str) -> Option<&str> {
        self.attributes()
            .iter()
            .find(|attribute| attribute.name.eq_ignore_ascii_case(name))
            .map(Attribute::value)
    }
}

/// A processing instruction kept for the html5lib tree dump.
///
/// An HTML document has no processing instructions; the html5lib tree
/// construction cases show `<?target data?>` nodes, so the tree builder keeps
/// them as their own node kind. A processing instruction never has children.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProcessingInstruction {
    target: Box<str>,
    data: Box<str>,
}

impl ProcessingInstruction {
    /// Creates a processing instruction with a target and its data.
    pub fn new(target: impl Into<Box<str>>, data: impl Into<Box<str>>) -> Self {
        Self {
            target: target.into(),
            data: data.into(),
        }
    }

    /// Returns the target name, with its original case.
    pub fn target(&self) -> &str {
        &self.target
    }

    /// Returns the data after the target. It can be empty.
    pub fn data(&self) -> &str {
        &self.data
    }

    /// Replaces the data after the target.
    pub fn set_data(&mut self, data: &str) {
        self.data = data.into();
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
    /// A processing instruction node.
    ProcessingInstruction(ProcessingInstruction),
    /// The contents of a template element.
    TemplateContents,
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

    /// Returns the processing instruction, when this node is one.
    pub fn as_processing_instruction(&self) -> Option<&ProcessingInstruction> {
        match self {
            Self::ProcessingInstruction(instruction) => Some(instruction),
            _ => None,
        }
    }

    /// Returns `true` for the contents of a template element.
    pub fn is_template_contents(&self) -> bool {
        matches!(self, Self::TemplateContents)
    }

    /// Returns `true` for a document fragment node.
    ///
    /// A document fragment and a template's contents node share this container
    /// kind, because the DOM defines `template.content` as a document
    /// fragment.
    pub fn is_document_fragment(&self) -> bool {
        matches!(self, Self::TemplateContents)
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
