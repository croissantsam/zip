//! DOM reads and writes used by the scripting bindings.

use html5lib_parser::{Namespace as ParserNamespace, TreeSink};
use std::collections::HashMap;
use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// The kind of one DOM node, as the script bindings see it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NodeKind {
    Document,
    Doctype,
    Element,
    Text,
    Cdata,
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
            Self::Cdata => 4,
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
            Self::Cdata => "cdata",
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
        NodeData::Cdata(_) => NodeKind::Cdata,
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
        NodeData::Cdata(_) => "#cdata-section".to_owned(),
        NodeData::Comment(_) => "#comment".to_owned(),
        NodeData::ProcessingInstruction(instruction) => instruction.target().to_owned(),
        NodeData::TemplateContents => "#document-fragment".to_owned(),
    }
}

/// Returns the `data` of a text, comment or processing instruction node.
pub(crate) fn character_data(document: &Document, node: NodeId) -> Option<&str> {
    let data = document.node(node)?.data();
    data.as_text()
        .or_else(|| data.as_cdata())
        .or_else(|| data.as_comment())
        .or_else(|| {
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
    if next {
        document.next_sibling(node)
    } else {
        document.previous_sibling(node)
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

/// Serializes `node` and its descendants as HTML markup.
///
/// Only an element has an `outerHTML`; any other node serializes to the empty
/// string, as the DOM Parsing standard says.
pub(crate) fn outer_html(document: &Document, node: NodeId) -> String {
    let mut output = String::new();
    if kind(document, node) != Some(NodeKind::Element) {
        return output;
    }
    serialize(document, node, &mut output);
    output
}

/// Serializes `node` and its descendants as XML markup.
pub(crate) fn outer_html_xml(document: &Document, node: NodeId) -> Option<String> {
    crate::serializer::serialize_xml_outer(document, node)
}

/// Replaces `node` with `html` parsed in the context of its parent.
///
/// Returns the nodes that took its place. Nothing changes when the node has no
/// parent, or when its parent is a document: the caller reports the document
/// case as `NoModificationAllowedError`.
pub(crate) fn set_outer_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
) -> Result<Vec<NodeId>, DomError> {
    let Some(parent) = document.node(node).and_then(|node| node.parent()) else {
        return Ok(Vec::new());
    };
    if kind(document, parent) == Some(NodeKind::Document) {
        return Ok(Vec::new());
    }
    let context = fragment_context(document, parent);
    let next = document.node(parent).and_then(|parent| {
        let children = parent.children();
        let position = children.iter().position(|child| *child == node)?;
        children.get(position + 1).copied()
    });
    document.remove_child(parent, node)?;
    let before = document
        .node(parent)
        .map(|parent| parent.children().to_vec())
        .unwrap_or_default();
    let (holder, _copied) =
        parse_into_fragment_count(document, &context, html, &FragmentSanitizer::none())?;
    insert_before(document, parent, holder, next)?;
    let after = document
        .node(parent)
        .map(|parent| parent.children().to_vec())
        .unwrap_or_default();
    let added: Vec<NodeId> = after
        .iter()
        .copied()
        .filter(|child| !before.contains(child))
        .collect();
    Ok(added)
}

/// Serializes the children of `node` as HTML markup.
pub(crate) fn inner_html(document: &Document, node: NodeId) -> String {
    let mut output = String::new();
    // The children of a template live in its contents fragment.
    let node = template_contents(document, node).unwrap_or(node);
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
        NodeData::Cdata(text) => {
            output.push_str("<![CDATA[");
            output.push_str(text);
            output.push_str("]]>");
        }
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
            output.push(' ');
            output.push_str(instruction.data());
            output.push('?');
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
                | "param"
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

/// Finds the first element called `name` at or below `root`.
pub(crate) fn find_element_in(document: &Document, root: NodeId, name: &str) -> Option<NodeId> {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        if document
            .element_name(current)
            .is_some_and(|found| found.eq_ignore_ascii_case(name))
        {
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

/// Returns `true` when the root of `node` is a document.
///
/// Every document node is connected, also a document a script made or the
/// document of a frame. A template keeps its contents in a fragment, and the
/// nodes of that fragment hang below the template only inside the store, so the
/// walk stops there: the contents of a template are not in a document.
pub(crate) fn is_connected(document: &Document, node: NodeId) -> bool {
    let mut current = node;
    loop {
        if kind(document, current) == Some(NodeKind::TemplateContents) {
            return false;
        }
        match document.node(current).and_then(|node| node.parent()) {
            Some(parent) => current = parent,
            None => return kind(document, current) == Some(NodeKind::Document),
        }
    }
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
    if kind(document, new_child) == Some(NodeKind::TemplateContents) {
        // A fragment is never adopted itself: its children take the place of
        // the old child, in order, and the fragment stays empty.
        let reference = next_sibling(document, old_child);
        for item in document.take_children(new_child) {
            insert_before(document, parent, item, reference)?;
        }
        return document.remove_child(parent, old_child);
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
pub(crate) fn write_html(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let target = find_element_in(document, root, "body").unwrap_or(root);
    let (holder, copied) =
        parse_into_fragment_count(document, "body", html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    Ok(copied)
}

/// Parses `html` as a whole HTML document into the children of `root`.
///
/// A document without a parser (`document.open()` or `createHTMLDocument`)
/// gets its `html`, `head` and `body` from the parser, so a leading `script`
/// lands in the head as it does in a browser. The old children go first.
pub(crate) fn write_document_html(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let children: Vec<NodeId> = document
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(root, child)?;
    }
    // The fragment parser gives the head and the body of the document without
    // the `html` root, so a fresh `html` element holds them.
    let element = document.create_element("html");
    document.append_child(root, element)?;
    let (holder, copied) =
        parse_into_fragment_count(document, "html", html, &FragmentSanitizer::none())?;
    insert_before(document, element, holder, None)?;
    Ok(copied)
}

/// Appends one `document.write` chunk to an already built document body.
///
/// Used after a script changed the document between writes, so the change is
/// kept. Templates can still target markers that are already in the document.
pub(crate) fn write_document_html_incremental(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let target = find_element_in(document, root, "body").unwrap_or(root);
    let (holder, copied) =
        parse_into_fragment_count(document, "body", html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    crate::template_for::apply_to_document(document, root);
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
    // The children of a template live in its contents fragment, so the parse
    // lands there and not under the template element itself. A template that
    // no parser built gets its fragment here.
    let target = match template_contents(document, node) {
        Some(contents) => contents,
        None => {
            let is_template = document
                .node(node)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                });
            if !is_template {
                node
            } else {
                let contents = document.create_template_contents();
                if document.append_child(node, contents).is_err() {
                    node
                } else {
                    contents
                }
            }
        }
    };
    let children: Vec<NodeId> = document
        .node(target)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(target, child)?;
    }
    let (holder, _copied) =
        parse_into_fragment_count(document, &context, html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    Ok(())
}

/// Serializes the children of `node` as a well-formed XML fragment.
///
/// Returns `None` when the tree holds a name or a character that XML rejects,
/// so the caller throws `InvalidStateError`.
pub(crate) fn inner_html_xml(document: &Document, node: NodeId) -> Option<String> {
    let node = template_contents(document, node).unwrap_or(node);
    crate::serializer::serialize_xml_fragment(document, node)
}

/// Replaces the children of `node` with markup parsed as XML.
///
/// Returns `Ok(false)` when the markup is not well-formed XML, so the caller
/// throws `SyntaxError` and leaves the tree unchanged.
pub(crate) fn set_xml_inner_html(
    document: &mut Document,
    node: NodeId,
    markup: &str,
) -> Result<bool, DomError> {
    let bindings = in_scope_namespaces(document, node);
    let Some(parsed) = zip_dom::xml::parse_xml_fragment(markup, &bindings) else {
        return Ok(false);
    };
    let holder = create_fragment(document);
    let source_root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(source_root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        import_xml_node(&parsed, child, document, holder, &mut copied)?;
    }
    let target = template_contents(document, node).unwrap_or(node);
    let existing: Vec<NodeId> = document
        .node(target)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in existing {
        document.remove_child(target, child)?;
    }
    insert_before(document, target, holder, None)?;
    Ok(true)
}

/// Returns the parser context for the children of `node`.
fn fragment_context(document: &Document, node: NodeId) -> String {
    element_context(document, node).unwrap_or_else(|| "div".to_owned())
}

/// Returns `true` when `node` is an element of `namespace` with local `name`.
fn is_element(document: &Document, node: NodeId, namespace: Namespace, name: &str) -> bool {
    document.element_namespace(node) == Some(namespace) && document.element_name(node) == Some(name)
}

/// Returns the first child element of `parent`.
fn first_child_element(document: &Document, parent: NodeId) -> Option<NodeId> {
    document
        .node(parent)?
        .children()
        .iter()
        .copied()
        .find(|child| kind(document, *child) == Some(NodeKind::Element))
}

/// Returns the SVG `title` child of an SVG `svg` root, when it is its first element.
fn svg_title(document: &Document, root: NodeId) -> Option<NodeId> {
    let child = first_child_element(document, root)?;
    is_element(document, child, Namespace::Svg, "title").then_some(child)
}

/// Returns the first HTML `title` element in tree order under `root`.
///
/// A prefixed `title` element is not an HTML title element of a document.
fn find_title(document: &Document, root: NodeId) -> Option<NodeId> {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        if is_element(document, current, Namespace::Html, "title")
            && document.element_qualified_name(current).as_deref() == Some("title")
        {
            return Some(current);
        }
        if kind(document, current) == Some(NodeKind::TemplateContents) {
            continue;
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    None
}

/// Returns the `head` child of an HTML `html` root element.
fn document_head(document: &Document, root: NodeId) -> Option<NodeId> {
    let html = document.document_element_of(root)?;
    if !is_element(document, html, Namespace::Html, "html") {
        return None;
    }
    document
        .node(html)?
        .children()
        .iter()
        .copied()
        .find(|child| is_element(document, *child, Namespace::Html, "head"))
}

/// Replaces the children of `node` with one text node, or none for empty text.
fn set_child_text(document: &mut Document, node: NodeId, text: &str) -> Result<(), DomError> {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(node, child)?;
    }
    if !text.is_empty() {
        document.append_text(node, text)?;
    }
    Ok(())
}

/// Reads `document.title` for the document root `root`.
pub(crate) fn title_of(document: &Document, root: NodeId) -> String {
    let Some(document_element) = document.document_element_of(root) else {
        return String::new();
    };
    if is_element(document, document_element, Namespace::Svg, "svg") {
        return svg_title(document, document_element)
            .and_then(|title| document.text_content(title))
            .unwrap_or_default();
    }
    let Some(title) = find_title(document, root) else {
        return String::new();
    };
    document
        .text_content(title)
        .map(|text| text.split_ascii_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default()
}

/// Replaces the document title, creating the `title` element when missing.
pub(crate) fn set_title(
    document: &mut Document,
    root: NodeId,
    title: &str,
) -> Result<(), DomError> {
    let Some(document_element) = document.document_element_of(root) else {
        return Ok(());
    };
    if is_element(document, document_element, Namespace::Svg, "svg") {
        if let Some(existing) = svg_title(document, document_element) {
            return set_child_text(document, existing, title);
        }
        let element = document.create_element_in(Namespace::Svg, "title");
        let reference = document
            .node(document_element)
            .and_then(|node| node.children().first())
            .copied();
        insert_before(document, document_element, element, reference)?;
        if !title.is_empty() {
            document.append_text(element, title)?;
        }
        return Ok(());
    }
    if let Some(existing) = find_title(document, root) {
        return set_child_text(document, existing, title);
    }
    let Some(head) = document_head(document, root) else {
        return Ok(());
    };
    let element = document.create_element("title");
    document.append_child(head, element)?;
    if !title.is_empty() {
        document.append_text(element, title)?;
    }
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
        NodeData::Cdata(text) => document.create_cdata(&text),
        NodeData::Comment(text) => document.create_comment(&text),
        NodeData::ProcessingInstruction(instruction) => {
            document.create_processing_instruction(instruction.target(), instruction.data())
        }
        NodeData::TemplateContents => document.create_template_contents(),
    };

    if super::connection::script_started(source) {
        super::connection::mark_script_started(cloned);
    }
    if super::connection::script_has_force_async(source) {
        super::connection::mark_script_force_async(cloned);
    }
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
            if matches!(node.data(), NodeData::TemplateContents) {
                continue;
            }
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
    let mut map = HashMap::new();
    import_node_mapped(source, source_id, target, parent, copied, &mut map).map(|_| ())
}

/// Copies one node and its descendants, recording each copied pair of ids.
fn import_node_mapped(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
    copied: &mut usize,
    map: &mut HashMap<NodeId, NodeId>,
) -> Result<NodeId, DomError> {
    let Some(node) = source.node(source_id) else {
        return Err(DomError::UnknownNode(source_id));
    };

    let copied_id = match node.data() {
        NodeData::Text(text) => {
            let child = target.append_text(parent, text)?;
            *copied += 1;
            child
        }
        NodeData::Cdata(text) => {
            let child = target.create_cdata(text);
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::Comment(text) => {
            let child = target.create_comment(text);
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::Doctype(doctype) => {
            let child = target.create_doctype(doctype.clone());
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::ProcessingInstruction(instruction) => {
            let child =
                target.create_processing_instruction(instruction.target(), instruction.data());
            target.append_child(parent, child)?;
            *copied += 1;
            child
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
                import_node_mapped(source, *grandchild, target, child, copied, map)?;
            }
            child
        }
        NodeData::TemplateContents => {
            let child = target.create_template_contents();
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_node_mapped(source, *grandchild, target, child, copied, map)?;
            }
            child
        }
        NodeData::Document => {
            for grandchild in node.children() {
                import_node_mapped(source, *grandchild, target, parent, copied, map)?;
            }
            parent
        }
    };
    map.insert(source_id, copied_id);
    Ok(copied_id)
}

/// Where a partial-update method puts the nodes it parses.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Insertion {
    /// After the children of the receiver.
    Append,
    /// Before the first child of the receiver.
    Prepend,
    /// Before the receiver.
    Before,
    /// After the receiver.
    After,
    /// In the place of the receiver.
    ReplaceWith,
}

impl Insertion {
    /// Reads the position out of a method name such as `replaceWithHTMLUnsafe`.
    pub(crate) fn from_method_name(name: &str) -> Option<Self> {
        let position = name
            .strip_suffix("HTMLUnsafe")
            .or_else(|| name.strip_suffix("HTML"))?;
        match position {
            "append" => Some(Self::Append),
            "prepend" => Some(Self::Prepend),
            "before" => Some(Self::Before),
            "after" => Some(Self::After),
            "replaceWith" => Some(Self::ReplaceWith),
            _ => None,
        }
    }

    /// Returns `true` for the two positions of a node inside itself.
    fn is_inside(self) -> bool {
        matches!(self, Self::Append | Self::Prepend)
    }
}

/// Parses `html` and puts it where `insertion` says, relative to `receiver`.
///
/// The markup parses as HTML in every document, because the standard names the
/// HTML parser for this family of methods. The context is the receiver for the
/// two inside positions and the parent for the three sibling positions, so a
/// `<td>` survives inside a `<tr>` and is dropped inside a `<div>`.
///
/// A `safe` call drops every script from the parsed tree, and `removed` names
/// further elements the caller's sanitizer refuses.
///
/// Returns `Ok(None)` when a sibling position names a node with no parent or a
/// safe call meets a script: the standard returns there without a change and
/// without an exception. Otherwise it returns the inserted top-level nodes, in
/// document order, and whether their scripts may run.
///
/// The caller walks the nodes for a declarative shadow root and runs their
/// scripts. It needs the nodes in both cases, so the rule that keeps a script
/// quiet belongs to `runs_scripts`, not to an empty list.
pub(crate) fn partial_update(
    document: &mut Document,
    receiver: NodeId,
    insertion: Insertion,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<Option<Update>, DomError> {
    let safe = filter.safe;
    let parent = match insertion {
        Insertion::Append | Insertion::Prepend => Some(receiver),
        _ => document.node(receiver).and_then(|node| node.parent()),
    };
    let Some(mut parent) = parent else {
        return Ok(None);
    };
    // A safe call that would write into, or next to a child of, a script element
    // is a silent no-op: the markup of a script is not parsed, so the script
    // never runs (HTML standard, "HTML parsing methods").
    if safe
        && is_script_element(
            document,
            if insertion.is_inside() {
                receiver
            } else {
                parent
            },
        )
    {
        return Ok(None);
    }
    // The children of a template live in its contents fragment, so an append to
    // the template element lands there. A script that lands in that fragment
    // does not run, whether the call inserts inside it or next to one of its
    // children.
    if insertion.is_inside()
        && let Some(contents) = template_contents(document, receiver)
    {
        parent = contents;
    }
    let runs_scripts = !is_template_contents(document, parent);
    reject_partial_parent(document, parent, insertion)?;
    // An inside position parses in the context of the receiver, and a sibling
    // position in the context of the parent: `<td>` survives next to a `<td>`
    // of a `<tr>`, and drops next to one of a `<div>`.
    let context = if insertion.is_inside() {
        context_of(document, receiver).or_else(|| context_of(document, parent))
    } else {
        context_of(document, parent).or_else(|| context_of(document, receiver))
    }
    .unwrap_or_else(|| "div".to_owned());
    let reference = match insertion {
        Insertion::Append => None,
        Insertion::Prepend => document
            .node(parent)
            .and_then(|node| node.children().first().copied()),
        Insertion::Before => Some(receiver),
        Insertion::After => next_sibling(document, receiver),
        Insertion::ReplaceWith => Some(receiver),
    };
    let holder = parse_into_fragment(document, &context, html, filter)?;
    let inserted: Vec<NodeId> = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    insert_before(document, parent, holder, reference)?;
    if insertion == Insertion::ReplaceWith {
        remove(document, receiver)?;
    }
    Ok(Some(Update {
        inserted,
        runs_scripts,
    }))
}

/// What one partial-update call inserted.
///
/// `inserted` holds the top-level nodes in document order, and `runs_scripts`
/// says whether the parser may run their scripts: a script that lands in the
/// contents of a template never runs.
pub(crate) struct Update {
    /// The top-level nodes the call inserted, in document order.
    pub(crate) inserted: Vec<NodeId>,
    /// Whether the caller may run the scripts of `inserted`.
    pub(crate) runs_scripts: bool,
}

/// The result of one `insertAdjacentHTML` call.
pub(crate) enum AdjacentHtml {
    /// The nodes that the call inserted, in document order.
    Done(Vec<NodeId>),
    /// The receiver has no parent, or its parent is a document.
    NoPlace,
    /// The markup is not well-formed XML.
    NotWellFormed,
}

/// Parses `html` in the context of `receiver` and inserts it at `insertion`.
///
/// `insertAdjacentHTML` parses with the receiver as context in all four
/// positions, unlike the partial-update family, which parses a sibling position
/// with the parent as context. A sibling position on a node with no parent, or
/// on a node whose parent is a document, has nowhere to insert: the call
/// returns [`AdjacentHtml::NoPlace`] and the binding throws
/// `NoModificationAllowedError`.
///
/// An XML document parses the markup as XML, and a markup error returns
/// [`AdjacentHtml::NotWellFormed`].
///
/// The fragment goes in as one holder, so each parsed text node stays a node of
/// its own and never merges with the text it lands next to.
pub(crate) fn insert_adjacent_html(
    document: &mut Document,
    receiver: NodeId,
    insertion: Insertion,
    html: &str,
) -> Result<AdjacentHtml, DomError> {
    let parent = match insertion {
        Insertion::Append | Insertion::Prepend => Some(receiver),
        _ => document.node(receiver).and_then(|node| node.parent()),
    };
    let Some(parent) = parent else {
        return Ok(AdjacentHtml::NoPlace);
    };
    let sibling = matches!(insertion, Insertion::Before | Insertion::After);
    if sibling
        && document
            .node(parent)
            .is_some_and(|node| matches!(node.data(), NodeData::Document))
    {
        return Ok(AdjacentHtml::NoPlace);
    }
    let reference = match insertion {
        Insertion::Append => None,
        Insertion::Prepend => document
            .node(receiver)
            .and_then(|node| node.children().first().copied()),
        Insertion::Before => Some(receiver),
        Insertion::After => next_sibling(document, receiver),
        Insertion::ReplaceWith => return Ok(AdjacentHtml::NoPlace),
    };
    let xml = document
        .document_of(receiver)
        .is_some_and(|root| !document.is_html_document(root));
    let holder = if xml {
        let bindings = in_scope_namespaces(document, receiver);
        let Some(parsed) = zip_dom::xml::parse_xml_fragment(html, &bindings) else {
            return Ok(AdjacentHtml::NotWellFormed);
        };
        let holder = create_fragment(document);
        let source_root = parsed.root();
        let children: Vec<NodeId> = parsed
            .node(source_root)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut copied = 0;
        for child in children {
            import_xml_node(&parsed, child, document, holder, &mut copied)?;
        }
        holder
    } else {
        let context = element_context(document, receiver).unwrap_or_else(|| "div".to_owned());
        parse_into_fragment(document, &context, html, &FragmentSanitizer::none())?
    };
    let inserted = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    insert_before(document, parent, holder, reference)?;
    Ok(AdjacentHtml::Done(inserted))
}

/// Parses `html` in the context of `reference` and returns a new fragment of the
/// reference's document.
///
/// `Range.createContextualFragment` uses this: the fragment belongs to the
/// reference node's document, and a node with no parent and no element around it
/// parses as a `<div>`, which is what the cases expect. An XML document parses
/// the markup as XML, with the namespaces in scope at the reference.
pub(crate) fn contextual_fragment(
    document: &mut Document,
    reference: NodeId,
    html: &str,
    xml: bool,
) -> Result<NodeId, DomError> {
    if xml {
        return xml_contextual_fragment(document, reference, html);
    }
    let parent = document.node(reference).and_then(|node| node.parent());
    // A document is the `html` context, and a node with no element around it
    // parses as a `<div>`.
    let document_node = document
        .node(reference)
        .is_some_and(|node| matches!(node.data(), NodeData::Document));
    let context = if document_node {
        "body".to_owned()
    } else {
        element_context(document, reference)
            .or_else(|| parent.and_then(|parent| element_context(document, parent)))
            .unwrap_or_else(|| "div".to_owned())
    };
    parse_into_fragment(document, &context, html, &FragmentSanitizer::none())
}

/// The namespace of a namespace declaration attribute.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// Parses `markup` as XML with the namespaces in scope at `reference`, and
/// returns a fragment of `document` that holds the copied nodes.
///
/// The XML fragment parser keeps the `html`, `head` and `body` elements of the
/// HTML namespace, unlike the HTML one, so the fragment drops them and keeps
/// their children.
fn xml_contextual_fragment(
    document: &mut Document,
    reference: NodeId,
    markup: &str,
) -> Result<NodeId, DomError> {
    let context = document
        .node(reference)
        .filter(|node| node.data().as_element().is_some())
        .map(|_| reference)
        .or_else(|| document.node(reference).and_then(|node| node.parent()));
    let bindings = context
        .map(|context| in_scope_namespaces(document, context))
        .unwrap_or_default();
    let holder = create_fragment(document);
    let Some(parsed) = zip_dom::xml::parse_xml_fragment(markup, &bindings) else {
        return Ok(holder);
    };
    let root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        import_xml_node(&parsed, child, document, holder, &mut copied)?;
    }
    strip_html_wrappers(document, holder)?;
    Ok(holder)
}

/// Returns the namespaces in scope at `element`, nearest binding first.
///
/// The element's own namespace comes first, then its `xmlns` attributes, then
/// the same for each ancestor. A prefix keeps its nearest binding, so an
/// `xmlns=""` on the context hides the namespace of an ancestor.
fn in_scope_namespaces(document: &Document, element: NodeId) -> Vec<(String, String)> {
    let mut bindings: Vec<(String, String)> = Vec::new();
    let mut current = Some(element);
    while let Some(node) = current {
        let Some(element) = document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            break;
        };
        let prefix = element.prefix().unwrap_or_default().to_owned();
        let uri = element.namespace_uri();
        if !uri.is_empty() && !bindings.iter().any(|(bound, _)| *bound == prefix) {
            bindings.push((prefix, uri.to_owned()));
        }
        for attribute in element.attributes() {
            if attribute.namespace() != Some(XMLNS_NAMESPACE) {
                continue;
            }
            let bound = match attribute.prefix() {
                Some("xmlns") => attribute.name().to_owned(),
                _ => String::new(),
            };
            if !bindings.iter().any(|(existing, _)| *existing == bound) {
                bindings.push((bound, attribute.value().to_owned()));
            }
        }
        current = document.node(node).and_then(|node| node.parent());
    }
    bindings
}

/// Copies one node and its descendants from an XML fragment into `target`.
///
/// The copy keeps the namespace URI and the prefix of every element and
/// attribute, which the HTML copy does not need.
fn import_xml_node(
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
        NodeData::Cdata(text) => {
            let child = target.create_cdata(text);
            target.append_child(parent, child)?;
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
            let child =
                target.create_element_ns(element.namespace_uri(), element.prefix(), element.name());
            for attribute in element.attributes() {
                target.set_attribute_ns(
                    child,
                    attribute.namespace().unwrap_or_default(),
                    attribute.prefix(),
                    attribute.name(),
                    attribute.value(),
                )?;
            }
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::TemplateContents => {
            let child = target.create_template_contents();
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::Document => {
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, parent, copied)?;
            }
        }
    }
    Ok(())
}

/// Removes the `html`, `head` and `body` elements of the HTML namespace from
/// `holder`, keeping their children.
///
/// The XML fragment parser returns them as they are, unlike the HTML one, and
/// `createContextualFragment` drops them, also when they nest.
fn strip_html_wrappers(document: &mut Document, holder: NodeId) -> Result<(), DomError> {
    let mut index = 0;
    loop {
        let Some(child) = document
            .node(holder)
            .and_then(|node| node.children().get(index).copied())
        else {
            return Ok(());
        };
        let wrapper = document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace_uri() == Namespace::Html.uri()
                    && matches!(element.name(), "html" | "head" | "body")
            });
        if !wrapper {
            strip_html_wrappers(document, child)?;
            index += 1;
            continue;
        }
        let children: Vec<NodeId> = document
            .node(child)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for grandchild in children {
            insert_before(document, holder, grandchild, Some(child))?;
        }
        remove(document, child)?;
    }
}

/// The element and attribute rules that filter one parsed fragment.
pub(crate) struct FragmentSanitizer {
    pub(crate) safe: bool,
    pub(crate) allowed: Option<Vec<String>>,
    pub(crate) removed: Vec<String>,
    pub(crate) replaced: Vec<String>,
    pub(crate) allowed_attributes: Option<Vec<String>>,
    pub(crate) removed_attributes: Vec<String>,
    pub(crate) allowed_processing_instructions: Option<Vec<String>>,
    pub(crate) removed_processing_instructions: Vec<String>,
    pub(crate) allow_comments: bool,
    pub(crate) allow_declarative_shadow: bool,
}

impl FragmentSanitizer {
    pub(crate) fn none() -> Self {
        Self {
            safe: false,
            allowed: None,
            removed: Vec::new(),
            replaced: Vec::new(),
            allowed_attributes: None,
            removed_attributes: Vec::new(),
            allowed_processing_instructions: None,
            removed_processing_instructions: Vec::new(),
            allow_comments: true,
            allow_declarative_shadow: false,
        }
    }

    fn active(&self) -> bool {
        self.safe
            || self.allowed.is_some()
            || !self.removed.is_empty()
            || !self.replaced.is_empty()
            || self.allowed_attributes.is_some()
            || !self.removed_attributes.is_empty()
            || self.allowed_processing_instructions.is_some()
            || !self.removed_processing_instructions.is_empty()
            || !self.allow_comments
    }
}

/// A fragment document that records the scripts the input left open.
struct FragmentSink {
    document: Document,
    unclosed: Vec<NodeId>,
    patch_index: crate::template_for::PatchIndex,
    template_namespaces: HashMap<NodeId, ParserNamespace>,
}

fn parser_namespace(namespace: ParserNamespace) -> Namespace {
    match namespace {
        ParserNamespace::Html => Namespace::Html,
        ParserNamespace::Svg => Namespace::Svg,
        ParserNamespace::MathMl => Namespace::MathMl,
    }
}

fn sink_namespace(namespace: Namespace) -> ParserNamespace {
    match namespace {
        Namespace::Html => ParserNamespace::Html,
        Namespace::Svg => ParserNamespace::Svg,
        Namespace::MathMl => ParserNamespace::MathMl,
    }
}

impl TreeSink for FragmentSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        self.document.root()
    }

    fn create_element(&mut self, namespace: ParserNamespace, name: &str) -> Self::Node {
        self.document
            .create_element_in(parser_namespace(namespace), name)
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.document.create_text(text)
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        self.document.create_comment(text)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        self.document.create_doctype(doctype)
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        self.document.create_processing_instruction(target, data)
    }

    fn create_contents(&mut self) -> Self::Node {
        self.document.create_template_contents()
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        self.document.append_child(parent, child).is_ok()
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        self.document.append_text(parent, text).ok()
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        self.document
            .insert_before(parent, child, reference)
            .is_ok()
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        self.document.remove_child(parent, child).is_ok()
    }

    fn template_content_namespace(&mut self, template: Self::Node) -> ParserNamespace {
        let namespace = crate::template_for::template_content_namespace(
            &self.document,
            template,
            &mut self.patch_index,
            false,
        );
        sink_namespace(namespace)
    }

    fn set_template_namespace(&mut self, contents: Self::Node, namespace: ParserNamespace) {
        self.template_namespaces.insert(contents, namespace);
    }

    fn template_namespace(&self, contents: Self::Node) -> Option<ParserNamespace> {
        self.template_namespaces.get(&contents).copied()
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let result = match prefix {
            Some(prefix) => self
                .document
                .set_attribute_with_prefix(node, prefix, name, value),
            None => self
                .document
                .set_attribute_preserving_case(node, name, value),
        };
        result.is_ok()
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.document.node(node).and_then(|node| node.parent())
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.document.element_name(node)
    }

    fn element_namespace(&self, node: Self::Node) -> Option<ParserNamespace> {
        self.document.element_namespace(node).map(sink_namespace)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.document.attribute(node, name)
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(element) = self.document.node(node).and_then(|node| node.as_element()) else {
            return Vec::new();
        };
        element
            .attributes()
            .iter()
            .map(|attribute| (attribute.prefix(), attribute.name(), attribute.value()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        match self.document.node(node)?.data() {
            NodeData::Text(text) => Some(text),
            _ => None,
        }
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().as_doctype().is_some())
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().is_template_contents())
    }

    fn script_unclosed(&mut self, script: Self::Node) {
        self.unclosed.push(script);
    }
}

/// Marks the scripts of a parsed fragment with the force async flag.
fn mark_parsed_scripts(document: &Document, root: NodeId) {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            continue;
        };
        if is_script_element(document, current) {
            super::connection::mark_script_force_async(current);
        }
        for child in node.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Marks every script element under `nodes` as already started.
pub(crate) fn mark_scripts_started(document: &Document, nodes: &[NodeId]) {
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            continue;
        };
        if is_script_element(document, current) {
            super::connection::mark_script_started(current);
        }
        for child in node.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Parses `html` with `context` and copies the result into a new holder.
///
/// The result also reports how many source nodes were copied. Every script
/// carries the force async flag of the fragment parser, and an unclosed script
/// is marked as already started.
fn parse_into_fragment_count(
    document: &mut Document,
    context: &str,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<(NodeId, usize), DomError> {
    let sink = html5lib_parser::parse_fragment_into(
        FragmentSink {
            document: Document::new(),
            unclosed: Vec::new(),
            patch_index: crate::template_for::PatchIndex::new(),
            template_namespaces: HashMap::new(),
        },
        html,
        context,
        html5lib_parser::ParseOptions {
            scripting: true,
            ..Default::default()
        },
    );
    let fragment = sink.document;
    let unclosed = sink.unclosed;
    let holder = create_fragment(document);
    let source_root = fragment.root();
    let children: Vec<NodeId> = fragment
        .node(source_root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    let mut map = HashMap::new();
    for child in children {
        import_node_mapped(&fragment, child, document, holder, &mut copied, &mut map)?;
    }
    mark_parsed_scripts(document, holder);
    for source_id in unclosed {
        if let Some(target_id) = map.get(&source_id) {
            super::connection::mark_script_started(*target_id);
        }
    }
    filter_fragment(document, holder, filter);
    let context_refuses = {
        let mut parts = context.split_whitespace();
        let namespace = parts.next();
        let name = parts.next().unwrap_or_default();
        namespace == Some("math")
            && matches!(name, "mi" | "mo" | "mn" | "ms" | "mtext" | "annotation-xml")
    };
    crate::template_for::apply_to_fragment(
        document,
        holder,
        crate::template_for::PatchOptions {
            redirect_body: false,
            shadowrootmode_wins: filter.allow_declarative_shadow,
            fragment_target_refuses: context_refuses,
        },
    );
    Ok((holder, copied))
}

/// Parses `html` with `context` and returns a fragment of `document` that holds
/// the copied nodes.
fn parse_into_fragment(
    document: &mut Document,
    context: &str,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<NodeId, DomError> {
    parse_into_fragment_count(document, context, html, filter).map(|(holder, _)| holder)
}

/// Drops the elements that a safe call and a sanitizer refuse.
fn filter_fragment(document: &mut Document, holder: NodeId, filter: &FragmentSanitizer) {
    if !filter.active() {
        return;
    }
    filter_children(document, holder, filter);
}

fn filter_children(document: &mut Document, parent: NodeId, filter: &FragmentSanitizer) {
    let children = document
        .node(parent)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        let Some(node) = document.node(child) else {
            continue;
        };
        let element = node.data().as_element().map(|element| {
            (
                element.namespace() == Namespace::Html,
                element.name().to_owned(),
            )
        });
        let is_comment = matches!(node.data(), NodeData::Comment(_));
        if is_comment {
            if !filter.allow_comments {
                let _ = remove(document, child);
            }
            continue;
        }
        if let NodeData::ProcessingInstruction(instruction) = node.data() {
            let target = instruction.target();
            let drop = filter
                .removed_processing_instructions
                .iter()
                .any(|item| item.eq_ignore_ascii_case(target))
                || filter
                    .allowed_processing_instructions
                    .as_ref()
                    .is_some_and(|list| !list.iter().any(|item| item.eq_ignore_ascii_case(target)));
            if drop {
                let _ = remove(document, child);
            }
            continue;
        }
        let Some((html, name)) = element else {
            filter_children(document, child, filter);
            continue;
        };
        if !html {
            filter_children(document, child, filter);
            continue;
        }
        let lower = name.to_ascii_lowercase();
        let drop = (filter.safe && lower == "script")
            || filter
                .removed
                .iter()
                .any(|item| item.eq_ignore_ascii_case(&lower))
            || filter
                .allowed
                .as_ref()
                .is_some_and(|list| !list.iter().any(|item| item.eq_ignore_ascii_case(&lower)));
        if drop {
            let _ = remove(document, child);
            continue;
        }
        // Filter the attributes of a kept element.
        if filter.allowed_attributes.is_some() || !filter.removed_attributes.is_empty() {
            let removed_names: Vec<String> = document
                .node(child)
                .and_then(|node| node.data().as_element())
                .map(|element| {
                    element
                        .attributes()
                        .iter()
                        .map(|attribute| attribute.name().to_owned())
                        .filter(|attribute| {
                            filter
                                .removed_attributes
                                .iter()
                                .any(|item| item.eq_ignore_ascii_case(attribute))
                                || filter.allowed_attributes.as_ref().is_some_and(|list| {
                                    !list.iter().any(|item| item.eq_ignore_ascii_case(attribute))
                                })
                        })
                        .collect()
                })
                .unwrap_or_default();
            for attribute in removed_names {
                let _ = document.remove_attribute(child, &attribute);
            }
        }
        let replace = filter
            .replaced
            .iter()
            .any(|item| item.eq_ignore_ascii_case(&lower));
        filter_children(document, child, filter);
        if replace {
            let inner = document
                .node(child)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            for item in inner {
                let _ = insert_before(document, parent, item, Some(child));
            }
            let _ = remove(document, child);
        }
    }
    merge_adjacent_text(document, parent);
}

/// Joins text nodes that became adjacent after filtering.
fn merge_adjacent_text(document: &mut Document, parent: NodeId) {
    loop {
        let children = document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut merged = false;
        for pair in children.windows(2) {
            let (first, second) = (pair[0], pair[1]);
            let first_text = document
                .node(first)
                .and_then(|node| node.data().as_text().map(str::to_owned));
            let second_text = document
                .node(second)
                .and_then(|node| node.data().as_text().map(str::to_owned));
            if let (Some(mut first_text), Some(second_text)) = (first_text, second_text) {
                first_text.push_str(&second_text);
                if document.set_character_data(first, &first_text).is_ok()
                    && document.remove_child(parent, second).is_ok()
                {
                    merged = true;
                    break;
                }
            }
        }
        if !merged {
            return;
        }
    }
}

/// Rejects a parent that the standard refuses for this position.
fn reject_partial_parent(
    document: &Document,
    parent: NodeId,
    insertion: Insertion,
) -> Result<(), DomError> {
    let Some(node) = document.node(parent) else {
        return Ok(());
    };
    let _ = insertion;
    match node.data() {
        NodeData::Document => Err(DomError::Cycle),
        NodeData::Element(element) if is_html_root(element) || is_template_element(element) => {
            Err(DomError::Cycle)
        }
        _ => Ok(()),
    }
}

/// Returns `true` for the `html` element of the HTML namespace.
fn is_html_root(element: &zip_dom::Element) -> bool {
    element.namespace() == Namespace::Html && element.name() == "html"
}

/// Returns `true` for a `template` element of the HTML namespace.
fn is_template_element(element: &zip_dom::Element) -> bool {
    element.name() == "template" && element.namespace_uri() == Namespace::Html.uri()
}

/// Returns `true` for a script element of the HTML or the SVG namespace, with or
/// without a prefix.
fn is_script_element(document: &Document, node: NodeId) -> bool {
    let element = match document.node(node).map(|node| node.data()) {
        Some(NodeData::Element(element)) => element,
        _ => return false,
    };
    let namespace = element.namespace_uri();
    element.name() == "script"
        && (namespace == Namespace::Html.uri() || namespace == Namespace::Svg.uri())
}

/// Returns the parser context that one node gives, or the context of the
/// element that owns it.
///
/// The contents fragment of a template has no name of its own, and the standard
/// parses its markup with the template element as the context.
fn context_of(document: &Document, node: NodeId) -> Option<String> {
    element_context(document, node).or_else(|| {
        if !is_template_contents(document, node) {
            return None;
        }
        element_context(document, document.node(node)?.parent()?)
    })
}

/// Returns the parser context that one node gives.
fn element_context(document: &Document, node: NodeId) -> Option<String> {
    let element = document.node(node)?.data().as_element()?;
    let namespace = element.namespace_uri();
    if namespace == Namespace::Html.uri() {
        Some(element.name().to_owned())
    } else if namespace == Namespace::Svg.uri() {
        Some(format!("svg {}", element.name()))
    } else if namespace == Namespace::MathMl.uri() {
        if element.name() == "annotation-xml"
            && document.attribute(node, "encoding").is_some_and(|value| {
                value.eq_ignore_ascii_case("text/html")
                    || value.eq_ignore_ascii_case("application/xhtml+xml")
            })
        {
            Some("math annotation-xml text/html".to_owned())
        } else {
            Some(format!("math {}", element.name()))
        }
    } else {
        Some("div".to_owned())
    }
}

/// Returns the template contents fragment of a template element.
fn template_contents(document: &Document, node: NodeId) -> Option<NodeId> {
    let element = document.node(node)?.data().as_element()?;
    if element.namespace() != Namespace::Html || element.name() != "template" {
        return None;
    }
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|child| matches!(child.data(), NodeData::TemplateContents))
        })
}

/// Reports whether `node` is the contents fragment of a template element.
///
/// A document fragment and a shadow root use the same node kind, so the test is
/// the parent: only a template's contents sit under its own template element.
fn is_template_contents(document: &Document, node: NodeId) -> bool {
    let Some(node) = document.node(node) else {
        return false;
    };
    if !matches!(node.data(), NodeData::TemplateContents) {
        return false;
    }
    node.parent().is_some_and(|parent| {
        document.node(parent).is_some_and(|parent| {
            parent.data().as_element().is_some_and(|element| {
                element.namespace() == Namespace::Html && element.name() == "template"
            })
        })
    })
}

/// Replaces the children of an `html` element with the head and the body of a
/// parsed document. `setHTML` and `setHTMLUnsafe` use this.
pub(crate) fn set_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<Vec<NodeId>, DomError> {
    let safe = filter.safe;
    // The same rule as the partial-update methods: a safe call on a script
    // element leaves it alone.
    if safe && is_script_element(document, node) {
        return Ok(Vec::new());
    }
    let is_html = document
        .node(node)
        .and_then(|item| item.data().as_element())
        .is_some_and(is_html_root);
    if !is_html {
        let target = template_contents(document, node).unwrap_or(node);
        let context = context_of(document, node)
            .or_else(|| context_of(document, target))
            .unwrap_or_else(|| "div".to_owned());
        let holder = parse_into_fragment(document, &context, html, filter)?;
        let inserted: Vec<NodeId> = document
            .node(holder)
            .map(|item| item.children().to_vec())
            .unwrap_or_default();
        let existing: Vec<NodeId> = document
            .node(target)
            .map(|item| item.children().to_vec())
            .unwrap_or_default();
        for child in existing {
            document.remove_child(target, child)?;
        }
        insert_before(document, target, holder, None)?;
        return Ok(inserted);
    }
    let parsed = zip_dom::parse_document(html);
    let holder = create_fragment(document);
    let root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        // The parsed document holds an `html` element of its own, and its two
        // children are what the receiver keeps.
        let nested = parsed
            .node(child)
            .is_some_and(|child| child.data().as_element().is_some_and(is_html_root));
        if nested {
            let inner: Vec<NodeId> = parsed
                .node(child)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            for grandchild in inner {
                import_node(&parsed, grandchild, document, holder, &mut copied)?;
            }
        } else {
            import_node(&parsed, child, document, holder, &mut copied)?;
        }
    }
    filter_fragment(document, holder, filter);
    let inserted: Vec<NodeId> = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let existing: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in existing {
        document.remove_child(node, child)?;
    }
    insert_before(document, node, holder, None)?;
    Ok(inserted)
}

/// Returns the sibling after `node`.
fn next_sibling(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    let children = document.node(parent)?.children();
    let index = children.iter().position(|child| *child == node)?;
    children.get(index + 1).copied()
}
