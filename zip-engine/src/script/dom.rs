//! DOM reads and writes used by the scripting bindings.

use zip_dom::{Document, DomError, NodeData, NodeId};

/// The kind of one DOM node, as the script bindings see it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NodeKind {
    Document,
    Doctype,
    Element,
    Text,
    Comment,
    ProcessingInstruction,
    TemplateContents,
}

impl NodeKind {
    /// Returns the DOM `nodeType` number.
    pub(crate) fn number(self) -> i32 {
        match self {
            Self::Document => 9,
            Self::Doctype => 10,
            Self::Element => 1,
            Self::Text => 3,
            Self::Comment => 8,
            Self::ProcessingInstruction => 7,
            Self::TemplateContents => 11,
        }
    }

    /// Returns the name of this kind in the wrapper prototype table.
    pub(crate) fn prototype_name(self) -> &'static str {
        match self {
            Self::Element => "element",
            Self::Text => "text",
            Self::Comment => "comment",
            _ => "node",
        }
    }
}

/// Returns the kind of `node`, or `None` when the identifier is unknown.
pub(crate) fn kind(document: &Document, node: NodeId) -> Option<NodeKind> {
    let data = document.node(node)?.data();
    Some(match data {
        NodeData::Document => NodeKind::Document,
        NodeData::Doctype(_) => NodeKind::Doctype,
        NodeData::Element(_) => NodeKind::Element,
        NodeData::Text(_) => NodeKind::Text,
        NodeData::Comment(_) => NodeKind::Comment,
        NodeData::ProcessingInstruction(_) => NodeKind::ProcessingInstruction,
        NodeData::TemplateContents => NodeKind::TemplateContents,
    })
}

/// Returns the DOM `nodeName` of `node`.
pub(crate) fn node_name(document: &Document, node: NodeId) -> String {
    let Some(data) = document.node(node).map(|node| node.data()) else {
        return String::new();
    };
    match data {
        NodeData::Document => "#document".to_owned(),
        NodeData::Doctype(doctype) => doctype.name().to_owned(),
        NodeData::Element(_) => document
            .element_name(node)
            .unwrap_or_default()
            .to_ascii_uppercase(),
        NodeData::Text(_) => "#text".to_owned(),
        NodeData::Comment(_) => "#comment".to_owned(),
        NodeData::ProcessingInstruction(instruction) => instruction.target().to_owned(),
        NodeData::TemplateContents => "#document-fragment".to_owned(),
    }
}

/// Returns the `data` of a text or comment node.
pub(crate) fn character_data(document: &Document, node: NodeId) -> Option<&str> {
    let data = document.node(node)?.data();
    data.as_text().or_else(|| data.as_comment())
}

/// Finds the first element with `name` in tree order.
pub(crate) fn find_element(document: &Document, name: &str) -> Option<NodeId> {
    visit(document, |document, node| {
        document
            .element_name(node)
            .is_some_and(|found| found.eq_ignore_ascii_case(name))
    })
}

/// Finds the first element whose `id` attribute equals `id`.
pub(crate) fn find_by_id(document: &Document, id: &str) -> Option<NodeId> {
    visit(document, |document, node| {
        document.attribute(node, "id") == Some(id)
    })
}

/// Returns an element's text content.
pub(crate) fn text_content(document: &Document, node: NodeId) -> String {
    document.text_content(node).unwrap_or_default()
}

/// Replaces an element's children with one text node.
pub(crate) fn set_text_content(
    document: &mut Document,
    node: NodeId,
    text: &str,
) -> Result<(), DomError> {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(node, child)?;
    }
    document.append_text(node, text)?;
    Ok(())
}

/// Parses `html` as body content and appends it to the document body.
///
/// The fragment is parsed in its own document, so every node is copied into
/// `document` before it is attached. The returned count is the number of source
/// nodes that were copied.
pub(crate) fn write_html(document: &mut Document, html: &str) -> Result<usize, DomError> {
    let fragment =
        zip_html::parse_fragment(html, "body", zip_html::ParseOptions { scripting: true });
    let target = find_element(document, "body").unwrap_or_else(|| document.root());
    let source_root = fragment.root();
    let children: Vec<NodeId> = fragment
        .node(source_root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();

    let mut copied = 0;
    for child in children {
        import_node(&fragment, child, document, target, &mut copied)?;
    }
    Ok(copied)
}

/// Replaces the document title, creating the `title` element when missing.
pub(crate) fn set_title(document: &mut Document, title: &str) -> Result<(), DomError> {
    if let Some(existing) = find_element(document, "title") {
        return set_text_content(document, existing, title);
    }

    let parent = find_element(document, "head").unwrap_or_else(|| document.root());
    let element = document.create_element("title");
    document.append_child(parent, element)?;
    document.append_text(element, title)?;
    Ok(())
}

/// Walks the tree in document order and returns the first matching element.
fn visit(document: &Document, matches: impl Fn(&Document, NodeId) -> bool) -> Option<NodeId> {
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if matches(document, current) {
            return Some(current);
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    None
}

/// Copies one node and its descendants from `source` into `target`.
fn import_node(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
    copied: &mut usize,
) -> Result<(), DomError> {
    let Some(node) = source.node(source_id) else {
        return Ok(());
    };

    match node.data() {
        NodeData::Text(text) => {
            target.append_text(parent, text)?;
            *copied += 1;
        }
        NodeData::Comment(text) => {
            let child = target.create_comment(text);
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::Doctype(doctype) => {
            let child = target.create_doctype(doctype.clone());
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::ProcessingInstruction(instruction) => {
            let child =
                target.create_processing_instruction(instruction.target(), instruction.data());
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::Element(element) => {
            let child = target.create_element_in(element.namespace(), element.name());
            for attribute in element.attributes() {
                match attribute.prefix() {
                    Some(prefix) => target.set_attribute_with_prefix(
                        child,
                        prefix,
                        attribute.name(),
                        attribute.value(),
                    )?,
                    None => target.set_attribute_preserving_case(
                        child,
                        attribute.name(),
                        attribute.value(),
                    )?,
                }
            }
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::TemplateContents => {
            let child = target.create_template_contents();
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::Document => {
            for grandchild in node.children() {
                import_node(source, *grandchild, target, parent, copied)?;
            }
        }
    }
    Ok(())
}
