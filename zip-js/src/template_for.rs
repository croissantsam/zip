//! Declarative partial updates: `<template for>`.
//!
//! A `<template for="name">` element patches the first marker that matches its
//! `for` value in its scope. The marker is a processing instruction with the
//! target `marker` or `start` and a `name` pseudo-attribute. A `start` marker
//! extends to its matching `end` marker, or to the end of its parent. The
//! contents of the template replace the marker range and the template leaves
//! the tree. A template with no matching marker stays a regular template.
//!
//! This module holds the shared algorithm. The live document parser calls it
//! when a template closes, and the fragment parser calls it on the finished
//! fragment so every HTML setter applies the same rules.

use std::collections::HashMap;

use zip_dom::{Document, Namespace, NodeData, NodeId};

/// One child-list write that the patch made, for mutation observers.
pub(crate) struct PatchEvent {
    /// The parent whose children changed.
    pub(crate) parent: NodeId,
    /// The child that was inserted, when the event is an insertion.
    pub(crate) added: Option<NodeId>,
    /// The child that was removed, when the event is a removal.
    pub(crate) removed: Option<NodeId>,
    /// The previous sibling at the time of the write.
    pub(crate) previous: Option<NodeId>,
    /// The next sibling at the time of the write.
    pub(crate) next: Option<NodeId>,
}

/// What one template patch did.
pub(crate) struct PatchOutcome {
    /// The script elements that the patch inserted outside a template.
    pub(crate) scripts: Vec<NodeId>,
    /// The mutations the patch made, in write order.
    pub(crate) events: Vec<PatchEvent>,
}

/// Options that depend on the caller.
#[derive(Clone, Copy)]
pub(crate) struct PatchOptions {
    /// Redirect a template directly in the document body to the `html` scope.
    pub(crate) redirect_body: bool,
    /// Let a valid declarative shadow root template keep its shadow root mode.
    pub(crate) shadowrootmode_wins: bool,
    /// The fragment context is a MathML integration point that refuses patches.
    pub(crate) fragment_target_refuses: bool,
}

/// Marker lookup state for one parse or one set of fragment writes.
#[derive(Default)]
pub(crate) struct PatchIndex {
    scopes: HashMap<NodeId, HashMap<String, Vec<NodeId>>>,
}

impl PatchIndex {
    /// Creates an empty index.
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Drops every cached scope.
    pub(crate) fn clear(&mut self) {
        self.scopes.clear();
    }
}

/// A marker found for a template.
#[derive(Clone, Copy, PartialEq, Eq)]
enum MarkerKind {
    Point,
    Start,
}

/// The template contents fragment of a template element.
fn template_contents(document: &Document, template: NodeId) -> Option<NodeId> {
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
fn template_for_value(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "for")?;
    if value.is_empty() {
        return None;
    }
    Some(value.to_owned())
}

/// Returns the `shadowrootmode` value when it is `open` or `closed`.
fn shadowroot_mode(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "shadowrootmode")?;
    if matches!(value, "open" | "closed") {
        Some(value.to_owned())
    } else {
        None
    }
}

/// Reports whether a template is a defined customized built-in element.
fn customized_builtin_defined(document: &Document, template: NodeId) -> bool {
    let Some(value) = document.attribute(template, "is") else {
        return false;
    };
    !value.is_empty() && crate::custom_elements::builtin_defined(value, "template")
}

/// Reports whether a patch target cannot receive patched content.
///
/// MathML text integration points and `annotation-xml` targets are refused so
/// serializing and reparsing cannot change the namespace of the content.
fn target_refuses_patch(document: &Document, target: NodeId) -> bool {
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

/// Resolves the content namespace of a template from its patch target.
pub(crate) fn template_content_namespace(
    document: &Document,
    template: NodeId,
    index: &mut PatchIndex,
    redirect_body: bool,
) -> Namespace {
    if !is_template(document, template)
        || customized_builtin_defined(document, template)
        || shadowroot_mode(document, template).is_some()
    {
        return Namespace::Html;
    }
    let Some(for_value) = template_for_value(document, template) else {
        return Namespace::Html;
    };
    let Some(scope) = template_scope(document, template, redirect_body) else {
        return Namespace::Html;
    };
    let Some((_, _, target)) = find_marker(document, index, scope, &for_value) else {
        return Namespace::Html;
    };
    if target_refuses_patch(document, target) {
        return Namespace::Html;
    }
    let Some(element) = document
        .node(target)
        .and_then(|node| node.data().as_element())
    else {
        return Namespace::Html;
    };
    match element.namespace() {
        Namespace::Html => Namespace::Html,
        Namespace::Svg => {
            if matches!(element.name(), "foreignObject" | "desc" | "title") {
                Namespace::Html
            } else {
                Namespace::Svg
            }
        }
        Namespace::MathMl => Namespace::MathMl,
    }
}

/// A patch that the parser applies as the template content is parsed.
pub(crate) struct StreamPatch {
    pub target: NodeId,
    pub start: NodeId,
    pub end: Option<NodeId>,
    pub reference: Option<NodeId>,
    pub interior: Vec<NodeId>,
}

/// Finds the markers of a `<template for>` that the parser can patch as it reads.
pub(crate) fn prepare_stream_patch(
    document: &Document,
    template: NodeId,
    index: &mut PatchIndex,
    redirect_body: bool,
) -> Option<StreamPatch> {
    if !is_template(document, template)
        || customized_builtin_defined(document, template)
        || shadowroot_mode(document, template).is_some()
    {
        return None;
    }
    let for_value = template_for_value(document, template)?;
    let scope = template_scope(document, template, redirect_body)?;
    let (kind, marker, marker_parent) = find_marker(document, index, scope, &for_value)?;
    if target_refuses_patch(document, marker_parent) {
        return None;
    }
    match kind {
        MarkerKind::Point => Some(StreamPatch {
            target: marker_parent,
            start: marker,
            end: Some(marker),
            reference: Some(marker),
            interior: Vec::new(),
        }),
        MarkerKind::Start => {
            let end = matching_end(document, marker, marker_parent);
            let siblings = children_of(document, marker_parent);
            let start_position = siblings
                .iter()
                .position(|item| *item == marker)
                .unwrap_or(siblings.len());
            let end_position = end
                .and_then(|end| siblings.iter().position(|item| *item == end))
                .unwrap_or(siblings.len());
            let interior: Vec<NodeId> = siblings
                .into_iter()
                .skip(start_position + 1)
                .take(end_position.saturating_sub(start_position + 1))
                .collect();
            Some(StreamPatch {
                target: marker_parent,
                start: marker,
                end,
                reference: end,
                interior,
            })
        }
    }
}

/// Reports whether an element can host a declarative shadow root.
fn valid_shadow_host(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::Html
                && (matches!(
                    element.name(),
                    "article"
                        | "aside"
                        | "blockquote"
                        | "body"
                        | "div"
                        | "footer"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "h5"
                        | "h6"
                        | "header"
                        | "main"
                        | "nav"
                        | "p"
                        | "section"
                        | "span"
                ) || element.name().contains('-'))
        })
}

/// Finds the templates that attach a declarative shadow root in a fragment.
fn fragment_shadow_winners(document: &Document, root: NodeId) -> Vec<NodeId> {
    let mut winners = Vec::new();
    let mut claimed = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        if is_template(document, node) && shadowroot_mode(document, node).is_some() {
            if let Some(parent) = parent_of(document, node)
                && parent != root
                && valid_shadow_host(document, parent)
                && !claimed.contains(&parent)
            {
                claimed.push(parent);
                winners.push(node);
            }
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    winners
}

/// Returns the parent of a node.
fn parent_of(document: &Document, node: NodeId) -> Option<NodeId> {
    document.node(node).and_then(|node| node.parent())
}

/// Returns the children of a node.
fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Returns the previous and next sibling of a child before a write.
fn siblings_of(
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
fn parse_pseudo_attributes(data: &str) -> Option<Vec<(String, String)>> {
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
fn marker_name(data: &str) -> Option<String> {
    parse_pseudo_attributes(data)?
        .into_iter()
        .find(|(name, _)| name == "name")
        .map(|(_, value)| value)
}

/// Adds every named marker in the subtree of `scope` to `table`.
fn collect_markers(document: &Document, scope: NodeId, table: &mut HashMap<String, Vec<NodeId>>) {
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
fn inside_scope(document: &Document, node: NodeId, scope: NodeId) -> bool {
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
fn template_scope(document: &Document, template: NodeId, redirect_body: bool) -> Option<NodeId> {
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
fn find_marker(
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
fn matching_end(document: &Document, start: NodeId, parent: NodeId) -> Option<NodeId> {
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
fn is_template(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::Html && element.name() == "template"
        })
}

/// Collects the script elements under `nodes`, skipping template contents.
fn collect_scripts(document: &Document, nodes: &[NodeId]) -> Vec<NodeId> {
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
fn contains_marker(document: &Document, nodes: &[NodeId]) -> bool {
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
fn detach(document: &mut Document, node: NodeId) {
    if let Some(parent) = parent_of(document, node) {
        let _ = document.remove_child(parent, node);
    }
}

/// Applies one template, when it has a matching marker.
pub(crate) fn patch_template(
    document: &mut Document,
    template: NodeId,
    index: &mut PatchIndex,
    options: PatchOptions,
) -> Option<PatchOutcome> {
    if !is_template(document, template)
        || parent_of(document, template).is_none()
        || customized_builtin_defined(document, template)
    {
        return None;
    }
    let for_value = template_for_value(document, template)?;
    if options.shadowrootmode_wins && shadowroot_mode(document, template).is_some() {
        return None;
    }
    let scope = template_scope(document, template, options.redirect_body)?;
    let (kind, marker, marker_parent) = find_marker(document, index, scope, &for_value)?;
    if target_refuses_patch(document, marker_parent) {
        return None;
    }
    if options.fragment_target_refuses
        && marker_parent == parent_of(document, template).unwrap_or(template)
        && document
            .node(marker_parent)
            .is_some_and(|node| node.data().as_element().is_none())
    {
        return None;
    }

    let contents = template_contents(document, template);
    let content_children: Vec<NodeId> = contents
        .map(|contents| children_of(document, contents))
        .unwrap_or_default();

    let mut events = Vec::new();
    match kind {
        MarkerKind::Point => {
            for child in &content_children {
                if let Some(contents) = contents {
                    let _ = document.remove_child(contents, *child);
                }
                let reference = Some(marker);
                let prev = {
                    let children = children_of(document, marker_parent);
                    children
                        .iter()
                        .position(|item| *item == marker)
                        .and_then(|index| index.checked_sub(1))
                        .and_then(|index| children.get(index).copied())
                };
                if document
                    .insert_before(marker_parent, *child, reference)
                    .is_ok()
                {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: Some(*child),
                        removed: None,
                        previous: prev,
                        next: reference,
                    });
                }
            }
            let (previous, next) = siblings_of(document, marker_parent, marker);
            if document.remove_child(marker_parent, marker).is_ok() {
                events.push(PatchEvent {
                    parent: marker_parent,
                    added: None,
                    removed: Some(marker),
                    previous,
                    next,
                });
            }
        }
        MarkerKind::Start => {
            let end = matching_end(document, marker, marker_parent);
            let siblings = children_of(document, marker_parent);
            let start_position = siblings
                .iter()
                .position(|item| *item == marker)
                .unwrap_or(siblings.len());
            let end_position = end
                .and_then(|end| siblings.iter().position(|item| *item == end))
                .unwrap_or(siblings.len());
            let interior: Vec<NodeId> = siblings
                .into_iter()
                .skip(start_position + 1)
                .take(end_position.saturating_sub(start_position + 1))
                .collect();
            for child in interior {
                let (previous, next) = siblings_of(document, marker_parent, child);
                if document.remove_child(marker_parent, child).is_ok() {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: None,
                        removed: Some(child),
                        previous,
                        next,
                    });
                }
            }
            let reference = end;
            for child in &content_children {
                if let Some(contents) = contents {
                    let _ = document.remove_child(contents, *child);
                }
                let prev = match reference {
                    Some(reference) => {
                        let children = children_of(document, marker_parent);
                        children
                            .iter()
                            .position(|item| *item == reference)
                            .and_then(|index| index.checked_sub(1))
                            .and_then(|index| children.get(index).copied())
                    }
                    None => children_of(document, marker_parent).last().copied(),
                };
                if document
                    .insert_before(marker_parent, *child, reference)
                    .is_ok()
                {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: Some(*child),
                        removed: None,
                        previous: prev,
                        next: reference,
                    });
                }
            }
            let (previous, next) = siblings_of(document, marker_parent, marker);
            if document.remove_child(marker_parent, marker).is_ok() {
                events.push(PatchEvent {
                    parent: marker_parent,
                    added: None,
                    removed: Some(marker),
                    previous,
                    next,
                });
            }
            if let Some(end) = end {
                let (previous, next) = siblings_of(document, marker_parent, end);
                if document.remove_child(marker_parent, end).is_ok() {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: None,
                        removed: Some(end),
                        previous,
                        next,
                    });
                }
            }
        }
    }
    detach(document, template);
    let scripts = collect_scripts(document, &content_children);
    if contains_marker(document, &content_children) {
        index.clear();
    }
    Some(PatchOutcome { scripts, events })
}

/// Applies every template in a finished fragment, in tree order.
pub(crate) fn apply_to_fragment(
    document: &mut Document,
    root: NodeId,
    options: PatchOptions,
) -> Vec<NodeId> {
    let mut templates = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if is_template(document, node) {
            templates.push(node);
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    let mut index = PatchIndex::new();
    let mut scripts = Vec::new();
    let winners = if options.shadowrootmode_wins {
        fragment_shadow_winners(document, root)
    } else {
        Vec::new()
    };
    let options = PatchOptions {
        shadowrootmode_wins: false,
        ..options
    };
    for template in templates {
        if parent_of(document, template).is_none() || winners.contains(&template) {
            continue;
        }
        if let Some(outcome) = patch_template(document, template, &mut index, options) {
            scripts.extend(outcome.scripts);
        }
    }
    scripts
}

/// Applies templates in a freshly parsed document that is copied into a store.
///
/// The copy has a document root, so the body-to-parent redirection applies
/// exactly as it does for a page document.
pub(crate) fn apply_to_document(document: &mut Document, root: NodeId) -> Vec<NodeId> {
    let mut templates = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if is_template(document, node) {
            templates.push(node);
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    let mut index = PatchIndex::new();
    let mut scripts = Vec::new();
    for template in templates {
        if parent_of(document, template).is_none() {
            continue;
        }
        if let Some(outcome) = patch_template(
            document,
            template,
            &mut index,
            PatchOptions {
                redirect_body: true,
                shadowrootmode_wins: false,
                fragment_target_refuses: false,
            },
        ) {
            scripts.extend(outcome.scripts);
        }
    }
    scripts
}
