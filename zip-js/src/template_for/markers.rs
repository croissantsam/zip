use std::collections::HashMap;

use zip_dom::{Document, Namespace, NodeData, NodeId};

use super::types::*;

/// The template contents fragment of a template element.
pub(crate) fn template_contents(document: &Document, template: NodeId) -> Option<NodeId> {
    match document.node(template)?.data() {
        NodeData::Element(element) => {
            if element.namespace() != Namespace::Html || element.name() != "template" {
                return None;
            }
        }
        _ => return None,
    }
    document
        .node(template)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents))
        })
}

/// Reads the `for` attribute of a template, when it is non-empty.
pub(crate) fn template_for_value(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "for")?;
    if value.is_empty() {
        return None;
    }
    Some(value.to_owned())
}

/// Returns the `shadowrootmode` value when it is `open` or `closed`.
pub(crate) fn shadowroot_mode(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "shadowrootmode")?;
    if matches!(value, "open" | "closed") {
        Some(value.to_owned())
    } else {
        None
    }
}

/// Reports whether a template is a defined customized built-in element.
pub(crate) fn customized_builtin_defined(document: &Document, template: NodeId) -> bool {
    let Some(value) = document.attribute(template, "is") else {
        return false;
    };
    !value.is_empty() && crate::custom_elements::builtin_defined(value, "template")
}

/// Reports whether a patch target cannot receive patched content.
///
/// MathML text integration points and `annotation-xml` targets are refused so
/// serializing and reparsing cannot change the namespace of the content.
pub(crate) fn target_refuses_patch(document: &Document, target: NodeId) -> bool {
    document
        .node(target)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::MathMl
                && matches!(
                    element.name(),
                    "mi" | "mo" | "mn" | "ms" | "mtext" | "annotation-xml"
                )
        })
}

/// Returns the parent of a node.
pub(crate) fn parent_of(document: &Document, node: NodeId) -> Option<NodeId> {
    document.node(node).and_then(|node| node.parent())
}

/// Returns the children of a node.
pub(crate) fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Returns the previous and next sibling of a child before a write.
pub(crate) fn siblings_of(
    document: &Document,
    parent: NodeId,
    child: NodeId,
) -> (Option<NodeId>, Option<NodeId>) {
    let children = document
        .node(parent)
        .map(|node| node.children())
        .unwrap_or(&[]);
    let Some(index) = children.iter().position(|item| *item == child) else {
        return (None, None);
    };
    (
        index
            .checked_sub(1)
            .and_then(|index| children.get(index).copied()),
        children.get(index + 1).copied(),
    )
}

/// Parses XML pseudo-attributes from the data of a processing instruction.
///
/// Returns `None` on any violation of the `PseudoAtts` grammar, including a
/// duplicate name. An empty data gives an empty list.
pub(crate) fn parse_pseudo_attributes(data: &str) -> Option<Vec<(String, String)>> {
    fn is_space(character: char) -> bool {
        matches!(character, ' ' | '\t' | '\n' | '\r')
    }
    fn is_name_start(character: char) -> bool {
        let code = character as u32;
        character == ':'
            || character == '_'
            || character.is_ascii_alphabetic()
            || (0xC0..=0xD6).contains(&code)
            || (0xD8..=0xF6).contains(&code)
            || (0xF8..=0x2FF).contains(&code)
            || (0x370..=0x37D).contains(&code)
            || (0x37F..=0x1FFF).contains(&code)
            || (0x200C..=0x200D).contains(&code)
            || (0x2070..=0x218F).contains(&code)
            || (0x2C00..=0x2FEF).contains(&code)
            || (0x3001..=0xD7FF).contains(&code)
            || (0xF900..=0xFDCF).contains(&code)
            || (0xFDF0..=0xFFFD).contains(&code)
            || (0x10000..=0xEFFFF).contains(&code)
    }
    fn is_name_char(character: char) -> bool {
        let code = character as u32;
        is_name_start(character)
            || character == '-'
            || character == '.'
            || character.is_ascii_digit()
            || code == 0xB7
            || (0x300..=0x36F).contains(&code)
            || (0x203F..=0x2040).contains(&code)
    }
    fn is_char(character: char) -> bool {
        let code = character as u32;
        matches!(code, 0x9 | 0xA | 0xD)
            || (0x20..=0xD7FF).contains(&code)
            || (0xE000..=0xFFFD).contains(&code)
            || (0x10000..=0x10FFFF).contains(&code)
    }

    let mut attributes = Vec::new();
    let mut seen = Vec::new();
    let bytes = data.as_bytes();
    let mut index = 0usize;
    loop {
        while index < bytes.len() && is_space(data[index..].chars().next()?) {
            index += data[index..].chars().next()?.len_utf8();
        }
        if index >= bytes.len() {
            return Some(attributes);
        }
        let mut chars = data[index..].chars();
        let first = chars.next()?;
        if !is_name_start(first) {
            return None;
        }
        let start = index;
        index += first.len_utf8();
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_name_char(next) {
                break;
            }
            index += next.len_utf8();
        }
        let name = data[start..index].to_owned();
        if seen.contains(&name) {
            return None;
        }
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                break;
            }
            index += next.len_utf8();
        }
        if !data[index..].starts_with('=') {
            return None;
        }
        index += 1;
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                break;
            }
            index += next.len_utf8();
        }
        let quote = data[index..].chars().next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        index += quote.len_utf8();
        let mut value = String::new();
        loop {
            if index >= bytes.len() {
                return None;
            }
            let character = data[index..].chars().next()?;
            if character == quote {
                index += character.len_utf8();
                break;
            }
            if character == '<' {
                return None;
            }
            if character == '&' {
                let end = data[index..].find(';')?;
                let body = &data[index + 1..index + end];
                let decoded = match body {
                    "amp" => '&',
                    "lt" => '<',
                    "gt" => '>',
                    "quot" => '"',
                    "apos" => '\'',
                    _ => {
                        let (digits, radix) = if let Some(digits) = body.strip_prefix("#x") {
                            (digits, 16)
                        } else {
                            (body.strip_prefix('#')?, 10)
                        };
                        if digits.is_empty() {
                            return None;
                        }
                        let code = u32::from_str_radix(digits, radix).ok()?;
                        char::from_u32(code).filter(|item| is_char(*item))?
                    }
                };
                value.push(decoded);
                index += end + 1;
                continue;
            }
            if !is_char(character) {
                return None;
            }
            value.push(character);
            index += character.len_utf8();
        }
        seen.push(name.clone());
        attributes.push((name, value));
        if index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                return None;
            }
        }
    }
}

/// Reads the `name` pseudo-attribute of a marker instruction.
pub(crate) fn marker_name(data: &str) -> Option<String> {
    parse_pseudo_attributes(data)?
        .into_iter()
        .find(|(name, _)| name == "name")
        .map(|(_, value)| value)
}

/// Adds every named marker in the subtree of `scope` to `table`.
pub(crate) fn collect_markers(
    document: &Document,
    scope: NodeId,
    table: &mut HashMap<String, Vec<NodeId>>,
) {
    let mut stack = children_of(document, scope);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = current.data() {
            let target = instruction.target();
            if target == "marker" || target == "start" {
                if let Some(name) = marker_name(instruction.data()) {
                    table.entry(name).or_default().push(node);
                }
            }
            continue;
        }
        // Markers inside another template's contents are not in the scope of
        // the document tree. The scope can itself be a template contents node.
        if current.data().as_element().is_some_and(|element| {
            element.namespace() == Namespace::Html && element.name() == "template"
        }) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Reports whether `node` is still a descendant of `scope`.
pub(crate) fn inside_scope(document: &Document, node: NodeId, scope: NodeId) -> bool {
    let mut current = node;
    loop {
        if current == scope {
            return true;
        }
        let Some(parent) = document.node(current).and_then(|node| node.parent()) else {
            return false;
        };
        current = parent;
    }
}

/// Returns the search scope of a template.
pub(crate) fn template_scope(
    document: &Document,
    template: NodeId,
    redirect_body: bool,
) -> Option<NodeId> {
    let parent = parent_of(document, template)?;
    if redirect_body
        && let Some(element) = document
            .node(parent)
            .and_then(|node| node.data().as_element())
        && element.namespace() == Namespace::Html
        && element.name() == "body"
        && let Some(grandparent) = parent_of(document, parent)
        && document
            .node(grandparent)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace() == Namespace::Html && element.name() == "html"
            })
    {
        return Some(grandparent);
    }
    Some(parent)
}

/// Finds the first marker in `scope` with the given name.
pub(crate) fn find_marker(
    document: &Document,
    index: &mut PatchIndex,
    scope: NodeId,
    name: &str,
) -> Option<(MarkerKind, NodeId, NodeId)> {
    index.scopes.entry(scope).or_insert_with(|| {
        let mut table = HashMap::new();
        collect_markers(document, scope, &mut table);
        table
    });
    let candidates = index.scopes.get(&scope)?.get(name)?.clone();
    for node in candidates {
        if !inside_scope(document, node, scope) {
            continue;
        }
        let Some(parent) = parent_of(document, node) else {
            continue;
        };
        let Some(NodeData::ProcessingInstruction(instruction)) =
            document.node(node).map(|node| node.data())
        else {
            continue;
        };
        match instruction.target() {
            "marker" => return Some((MarkerKind::Point, node, parent)),
            "start" => return Some((MarkerKind::Start, node, parent)),
            _ => {}
        }
    }
    None
}

/// Finds the end marker that matches a start marker among its siblings.
pub(crate) fn matching_end(document: &Document, start: NodeId, parent: NodeId) -> Option<NodeId> {
    let siblings = children_of(document, parent);
    let position = siblings.iter().position(|item| *item == start)?;
    let mut level = 0usize;
    for sibling in siblings.into_iter().skip(position + 1) {
        let Some(NodeData::ProcessingInstruction(instruction)) =
            document.node(sibling).map(|node| node.data())
        else {
            continue;
        };
        match instruction.target() {
            "start" => level += 1,
            "end" => {
                if level == 0 {
                    return Some(sibling);
                }
                level -= 1;
            }
            _ => {}
        }
    }
    None
}

/// Reports whether a node is an HTML template element.
pub(crate) fn is_template(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::Html && element.name() == "template"
        })
}

/// Collects the script elements under `nodes`, skipping template contents.
pub(crate) fn collect_scripts(document: &Document, nodes: &[NodeId]) -> Vec<NodeId> {
    let mut scripts = Vec::new();
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current.data().as_element().is_some_and(|element| {
            element.name() == "script"
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
        }) {
            scripts.push(node);
        }
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        if is_template(document, node) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    scripts
}

/// Reports whether a subtree contains a processing instruction marker.
pub(crate) fn contains_marker(document: &Document, nodes: &[NodeId]) -> bool {
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = current.data() {
            if matches!(instruction.target(), "marker" | "start" | "end") {
                return true;
            }
            continue;
        }
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    false
}

/// Removes a node from its parent without recording an event.
pub(crate) fn detach(document: &mut Document, node: NodeId) {
    if let Some(parent) = parent_of(document, node) {
        let _ = document.remove_child(parent, node);
    }
}
