//! `querySelector`, `querySelectorAll`, `matches` and `closest`.
//!
//! A selector matches against the whole document, as the DOM standard does: a
//! selector such as `table tbody tr` still matches a row inside a subtree whose
//! root is not a table. A query result is limited to the element descendants of
//! the start node, in tree order, and the start node itself is never returned.
//! A text node or a comment never matches, even for a selector such as
//! `:not(svg)` that has no element part.

use crate::selector::DomFacts;
use zip_css::{SelectorError, parse_selector_list};
use zip_dom::{Document, NodeId};

/// Returns the first element under `start` that matches `selector`.
///
/// The elements are tested in tree order, so the first match is the earliest
/// in document order. `None` means no element matched, including when `start`
/// has no descendants in `document`.
pub fn query_selector(
    document: &Document,
    start: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    let selectors = parse_selector_list(selector)?;
    let facts = DomFacts::new(document);
    let scope = scope_of(document, start);
    Ok(descendants(document, start)
        .filter(|node| is_element(document, *node))
        .find(|node| selectors.matches_with_scope(&facts, *node, scope)))
}

/// Returns every element under `start` that matches `selector`.
///
/// The result is in tree order and holds each node once, even when more than
/// one selector of a list matches it. The start node itself is not included.
pub fn query_selector_all(
    document: &Document,
    start: NodeId,
    selector: &str,
) -> Result<Vec<NodeId>, SelectorError> {
    let selectors = parse_selector_list(selector)?;
    let facts = DomFacts::new(document);
    let scope = scope_of(document, start);
    Ok(descendants(document, start)
        .filter(|node| is_element(document, *node))
        .filter(|node| selectors.matches_with_scope(&facts, *node, scope))
        .collect())
}

/// Returns `true` when `selector` matches `node`.
///
/// Matching reads the whole document, so a selector may name an ancestor.
pub fn matches(document: &Document, node: NodeId, selector: &str) -> Result<bool, SelectorError> {
    let selectors = parse_selector_list(selector)?;
    let facts = DomFacts::new(document);
    Ok(selectors.matches_with_scope(&facts, node, Some(node)))
}

/// Returns `node` or its nearest ancestor that matches `selector`.
///
/// The walk starts at the node itself. `None` means no node in the ancestor
/// chain matched.
pub fn closest(
    document: &Document,
    node: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    let selectors = parse_selector_list(selector)?;
    let facts = DomFacts::new(document);
    let mut current = Some(node);
    while let Some(candidate) = current {
        if selectors.matches_with_scope(&facts, candidate, Some(node)) {
            return Ok(Some(candidate));
        }
        current = document.node(candidate).and_then(|node| node.parent());
    }
    Ok(None)
}

/// Returns the element that `:scope` stands for in a query from `start`.
///
/// An element is its own scope. A query from the document scopes to the root
/// element. A fragment has no element scope, so `:scope` matches nothing.
fn scope_of(document: &Document, start: NodeId) -> Option<NodeId> {
    if is_element(document, start) {
        return Some(start);
    }
    if start != document.root() {
        return None;
    }
    document
        .node(start)?
        .children()
        .iter()
        .copied()
        .find(|child| is_element(document, *child))
}

/// Returns true when `node` is an element, the only node a query returns.
fn is_element(document: &Document, node: NodeId) -> bool {
    document.element_name(node).is_some()
}

/// Walks the descendants of `start` in tree order.
fn descendants(document: &Document, start: NodeId) -> Descendants<'_> {
    let mut stack = Vec::new();
    push_children(document, start, &mut stack);
    Descendants { document, stack }
}

/// Pushes the children of `node` in reverse, so the first child is on top.
fn push_children(document: &Document, node: NodeId, stack: &mut Vec<NodeId>) {
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children().iter().rev() {
        stack.push(*child);
    }
}

/// Pre-order walk over one subtree.
struct Descendants<'a> {
    document: &'a Document,
    stack: Vec<NodeId>,
}

impl Iterator for Descendants<'_> {
    type Item = NodeId;

    fn next(&mut self) -> Option<NodeId> {
        let node = self.stack.pop()?;
        push_children(self.document, node, &mut self.stack);
        Some(node)
    }
}
