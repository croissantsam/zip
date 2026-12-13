//! `querySelector` and `querySelectorAll` over a subtree.
//!
//! The selector matches against the whole document, as the DOM standard does:
//! a selector such as `table tbody tr` still matches a row inside a subtree
//! whose root is not a table. The result is limited to the descendants of the
//! start node, in tree order. The start node itself is never returned.

use crate::selector::DomFacts;
use zip_css::{parse_selector_list, SelectorError};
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
    Ok(descendants(document, start).find(|node| selectors.matches(&facts, *node)))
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
    Ok(descendants(document, start)
        .filter(|node| selectors.matches(&facts, *node))
        .collect())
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
