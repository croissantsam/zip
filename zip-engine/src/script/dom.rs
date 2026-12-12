//! DOM reads and writes used by the scripting bindings.

use zip_dom::{Document, DomError, NodeData, NodeId};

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
