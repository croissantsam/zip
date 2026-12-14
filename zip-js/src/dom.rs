//! DOM reads and writes used by the scripting bindings.

use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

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
            Self::TemplateContents => "fragment",
            Self::ProcessingInstruction => "processingInstruction",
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

/// Returns the `nodeName` of an element, with the case rule of its document.
///
/// An element of the HTML namespace reports its name in upper case only when
/// its document is an HTML document. A detached element made by an XML
/// document keeps the case of the source, as `createElementNS` wrote it, so
/// `owner_is_html` carries the kind of the document its wrapper recorded.
pub(crate) fn element_node_name(
    document: &Document,
    node: NodeId,
    owner_is_html: Option<bool>,
) -> String {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return String::new();
    };
    let name = element.qualified_name();
    if element.namespace_uri() != Namespace::Html.uri() {
        return name;
    }
    let html = document
        .document_of(node)
        .map(|root| document.is_html_document(root))
        .or(owner_is_html)
        .unwrap_or(true);
    if html {
        name.to_ascii_uppercase()
    } else {
        name
    }
}

/// Returns the DOM `nodeName` of `node`.
pub(crate) fn node_name(document: &Document, node: NodeId) -> String {
    let Some(data) = document.node(node).map(|node| node.data()) else {
        return String::new();
    };
    match data {
        NodeData::Document => "#document".to_owned(),
        NodeData::Doctype(doctype) => doctype.name().to_owned(),
        NodeData::Element(element) => {
            let name = element.qualified_name();
            if element.namespace_uri() == Namespace::Html.uri() {
                name.to_ascii_uppercase()
            } else {
                name.to_owned()
            }
        }
        NodeData::Text(_) => "#text".to_owned(),
        NodeData::Comment(_) => "#comment".to_owned(),
        NodeData::ProcessingInstruction(instruction) => instruction.target().to_owned(),
        NodeData::TemplateContents => "#document-fragment".to_owned(),
    }
}

/// Returns the `data` of a text, comment or processing instruction node.
pub(crate) fn character_data(document: &Document, node: NodeId) -> Option<&str> {
    let data = document.node(node)?.data();
    data.as_text().or_else(|| data.as_comment()).or_else(|| {
        data.as_processing_instruction()
            .map(|instruction| instruction.data())
    })
}

/// Replaces the data of a character node.
pub(crate) fn set_character_data(
    document: &mut Document,
    node: NodeId,
    text: &str,
) -> Result<(), DomError> {
    document.set_character_data(node, text)
}

/// Returns the attribute name to store for `name` on `node`.
///
/// The DOM standard lowercases the name of an attribute set on an element in
/// the HTML namespace. A namespaced attribute keeps its case.
pub(crate) fn attribute_name(document: &Document, node: NodeId, name: &str) -> String {
    let html = document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| element.namespace_uri() == Namespace::Html.uri());
    if html {
        name.to_ascii_lowercase()
    } else {
        name.to_owned()
    }
}

/// Returns the parent of `node`, when it is an element.
pub(crate) fn parent_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    match kind(document, parent) {
        Some(NodeKind::Element) => Some(parent),
        _ => None,
    }
}

/// Returns the previous or next sibling of `node`.
pub(crate) fn sibling(document: &Document, node: NodeId, next: bool) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    let children = document.node(parent)?.children();
    let position = children.iter().position(|child| *child == node)?;
    if next {
        children.get(position.checked_add(1)?).copied()
    } else {
        children.get(position.checked_sub(1)?).copied()
    }
}

/// Returns the doctype child of the document, when it has one.
pub(crate) fn doctype(document: &Document) -> Option<NodeId> {
    document
        .node(document.root())?
        .children()
        .iter()
        .copied()
        .find(|child| matches!(kind(document, *child), Some(NodeKind::Doctype)))
}

/// Returns the root element of the document, when it has one.
pub(crate) fn document_element(document: &Document) -> Option<NodeId> {
    document
        .node(document.root())?
        .children()
        .iter()
        .copied()
        .find(|child| matches!(kind(document, *child), Some(NodeKind::Element)))
}

/// Creates an empty document fragment.
pub(crate) fn create_fragment(document: &mut Document) -> NodeId {
    document.create_template_contents()
}

/// Creates a processing instruction.
pub(crate) fn create_processing_instruction(
    document: &mut Document,
    target: &str,
    data: &str,
) -> NodeId {
    document.create_processing_instruction(target, data)
}

/// Serializes the children of `node` as HTML markup.
pub(crate) fn inner_html(document: &Document, node: NodeId) -> String {
    let mut output = String::new();
    let Some(current) = document.node(node) else {
        return output;
    };
    for child in current.children() {
        serialize(document, *child, &mut output);
    }
    output
}

/// Serializes one node and its descendants.
fn serialize(document: &Document, node: NodeId, output: &mut String) {
    let Some(current) = document.node(node) else {
        return;
    };
    match current.data() {
        NodeData::Text(text) => escape_text(text, output),
        NodeData::Comment(text) => {
            output.push_str("<!--");
            output.push_str(text);
            output.push_str("-->");
        }
        NodeData::Doctype(doctype) => {
            output.push_str("<!DOCTYPE ");
            output.push_str(doctype.name());
            output.push('>');
        }
        NodeData::ProcessingInstruction(instruction) => {
            output.push('<');
            output.push('?');
            output.push_str(instruction.target());
            if !instruction.data().is_empty() {
                output.push(' ');
                output.push_str(instruction.data());
            }
            output.push('>');
        }
        NodeData::Element(element) => {
            output.push('<');
            output.push_str(element.name());
            for attribute in element.attributes() {
                output.push(' ');
                if let Some(prefix) = attribute.prefix() {
                    output.push_str(prefix);
                    output.push(':');
                }
                output.push_str(attribute.name());
                output.push_str("=\"");
                escape_attribute(attribute.value(), output);
                output.push('"');
            }
            output.push('>');
            if is_void(element.name(), element.namespace()) {
                return;
            }
            for child in current.children() {
                serialize(document, *child, output);
            }
            output.push_str("</");
            output.push_str(element.name());
            output.push('>');
        }
        NodeData::TemplateContents | NodeData::Document => {
            for child in current.children() {
                serialize(document, *child, output);
            }
        }
    }
}

/// Returns `true` for an HTML element that has no end tag.
fn is_void(name: &str, namespace: Namespace) -> bool {
    namespace == Namespace::Html
        && matches!(
            name,
            "area"
                | "base"
                | "br"
                | "col"
                | "embed"
                | "hr"
                | "img"
                | "input"
                | "link"
                | "meta"
                | "source"
                | "track"
                | "wbr"
        )
}

/// Escapes text content for HTML markup.
fn escape_text(text: &str, output: &mut String) {
    for character in text.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '>' => output.push_str("&gt;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            character => output.push(character),
        }
    }
}

/// Escapes an attribute value for HTML markup.
fn escape_attribute(value: &str, output: &mut String) {
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '"' => output.push_str("&quot;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            character => output.push(character),
        }
    }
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

/// Returns `true` when `node` is `other` or one of its ancestors.
pub(crate) fn contains(document: &Document, node: NodeId, other: NodeId) -> bool {
    let mut current = Some(other);
    while let Some(id) = current {
        if id == node {
            return true;
        }
        current = document.node(id).and_then(|node| node.parent());
    }
    false
}

/// Returns `true` when `node` is the document root or one of its descendants.
pub(crate) fn is_connected(document: &Document, node: NodeId) -> bool {
    contains(document, document.root(), node)
}

/// Inserts `child` into `parent` before `reference`.
///
/// A `reference` of `None` appends. A document fragment inserts its children
/// and is left empty, as the DOM pre-insert algorithm requires. A child that is
/// already attached is moved. A cycle is rejected before the child moves, so a
/// failed insert leaves the tree unchanged.
pub(crate) fn insert_before(
    document: &mut Document,
    parent: NodeId,
    child: NodeId,
    reference: Option<NodeId>,
) -> Result<(), DomError> {
    if kind(document, child) == Some(NodeKind::TemplateContents) {
        if reference == Some(child) {
            return Ok(());
        }
        if contains(document, child, parent) {
            return Err(DomError::Cycle);
        }
        // The fragment is emptied in one step: removing its children one at a
        // time shifts its list for each of them, which costs the square of the
        // child count on a large fragment.
        for item in document.take_children(child) {
            insert_before(document, parent, item, reference)?;
        }
        return Ok(());
    }
    if reference == Some(child) {
        return Ok(());
    }
    if contains(document, child, parent) {
        return Err(DomError::Cycle);
    }
    if let Some(existing) = document.node(child).and_then(|node| node.parent()) {
        document.remove_child(existing, child)?;
    }
    document.insert_before(parent, child, reference)
}

/// Replaces `old_child` with `new_child` inside `parent`.
///
/// An attached `new_child` is moved first. A cycle is rejected before the tree
/// changes.
pub(crate) fn replace_child(
    document: &mut Document,
    parent: NodeId,
    new_child: NodeId,
    old_child: NodeId,
) -> Result<(), DomError> {
    if new_child == old_child {
        return document.replace_child(parent, new_child, old_child);
    }
    if contains(document, new_child, parent) {
        return Err(DomError::Cycle);
    }
    if let Some(existing) = document.node(new_child).and_then(|node| node.parent()) {
        document.remove_child(existing, new_child)?;
    }
    document.replace_child(parent, new_child, old_child)
}

/// Unlinks `node` from its parent. A detached node is left as it is.
pub(crate) fn remove(document: &mut Document, node: NodeId) -> Result<(), DomError> {
    match document.node(node).and_then(|node| node.parent()) {
        Some(parent) => document.remove_child(parent, node),
        None => Ok(()),
    }
}

/// Copies `node` inside the same document and returns the new node.
///
/// The copy has no parent. `deep` copies the descendants too, and attributes,
/// text, comments, doctype data and processing instructions keep their values.
pub(crate) fn clone_node(
    document: &mut Document,
    node: NodeId,
    deep: bool,
) -> Result<NodeId, DomError> {
    clone_into(document, node, None, deep)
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
    // An empty string leaves no child at all: a write of `""` must not add an
    // empty text node, because the observer of such a node would see a record
    // that a browser never makes.
    if !text.is_empty() {
        document.append_text(node, text)?;
    }
    Ok(())
}

/// Parses `html` as body content and appends it to the document body.
///
/// The fragment is parsed in its own document, so every node is copied into
/// `document` before it is attached. The returned count is the number of source
/// nodes that were copied.
pub(crate) fn write_html(document: &mut Document, html: &str) -> Result<usize, DomError> {
    let fragment = zip_dom::parse_fragment(
        html,
        "body",
        html5lib_parser::ParseOptions { scripting: true },
    );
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

/// Replaces the children of `node` with `html` parsed in its context.
///
/// The context element decides how the markup parses, so `innerHTML` on a
/// `table` keeps a `tr` child. The fragment parses in its own document and
/// every node is then copied into `document`.
pub(crate) fn set_inner_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
) -> Result<(), DomError> {
    let context = fragment_context(document, node);
    let fragment = zip_dom::parse_fragment(
        html,
        &context,
        html5lib_parser::ParseOptions { scripting: true },
    );
    let children: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(node, child)?;
    }
    let mut copied = 0;
    let source_root = fragment.root();
    import_node(&fragment, source_root, document, node, &mut copied)?;
    Ok(())
}

/// Returns the parser context for the children of `node`.
fn fragment_context(document: &Document, node: NodeId) -> String {
    match document
        .node(node)
        .and_then(|node| node.data().as_element())
    {
        Some(element) => match element.namespace() {
            Namespace::Html => element.name().to_owned(),
            Namespace::Svg => format!("svg {}", element.name()),
            Namespace::MathMl => format!("math {}", element.name()),
        },
        None => "div".to_owned(),
    }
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

/// Copies one node into `document`, attaching it to `parent` when given.
fn clone_into(
    document: &mut Document,
    source: NodeId,
    parent: Option<NodeId>,
    deep: bool,
) -> Result<NodeId, DomError> {
    let Some(node) = document.node(source) else {
        return Err(DomError::UnknownNode(source));
    };
    let data = node.data().clone();
    let children: Vec<NodeId> = if deep {
        node.children().to_vec()
    } else {
        Vec::new()
    };

    let cloned = match data {
        NodeData::Document => return Err(DomError::CannotAttachRoot),
        NodeData::Doctype(doctype) => document.create_doctype(doctype),
        NodeData::Element(element) => {
            let cloned = document.create_element_ns(
                element.namespace_uri(),
                element.prefix(),
                element.name(),
            );
            for attribute in element.attributes() {
                match attribute.namespace() {
                    Some(namespace) => document.set_attribute_ns(
                        cloned,
                        namespace,
                        attribute.prefix(),
                        attribute.name(),
                        attribute.value(),
                    )?,
                    None => match attribute.prefix() {
                        Some(prefix) => document.set_attribute_with_prefix(
                            cloned,
                            prefix,
                            attribute.name(),
                            attribute.value(),
                        )?,
                        None => document.set_attribute_preserving_case(
                            cloned,
                            attribute.name(),
                            attribute.value(),
                        )?,
                    },
                }
            }
            cloned
        }
        NodeData::Text(text) => document.create_text(&text),
        NodeData::Comment(text) => document.create_comment(&text),
        NodeData::ProcessingInstruction(instruction) => {
            document.create_processing_instruction(instruction.target(), instruction.data())
        }
        NodeData::TemplateContents => document.create_template_contents(),
    };

    if let Some(parent) = parent {
        document.append_child(parent, cloned)?;
    }
    for child in children {
        clone_into(document, child, Some(cloned), true)?;
    }
    Ok(cloned)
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
