//! Lifting a block held by an inline wrapper into the block flow.
//!
//! CSS breaks an inline box around a block box: the wrapper and its content
//! become anonymous blocks. The text pass already skips a block child of an
//! inline element, so the block is laid out by nobody. When the wrapper holds
//! no inline content before its first block, the wrapper builds nothing above
//! that block: the block can take the wrapper's place among the block children
//! of its parent, which is what the reference pages of `block-in-inline` show.
//! A wrapper with text or a `<br>` before its block is left as it is, because
//! the anonymous block before it needs a line the text pass lays out after the
//! block children.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Elements whose content is not content of the page.
const SILENT: [&str; 6] = ["script", "style", "template", "noscript", "title", "head"];

/// Returns the children of `parent` to lay out in the block flow, in order.
///
/// A block-level child keeps its place. The blocks of an inline wrapper that
/// carries no content before them take the wrapper's place.
pub(super) fn children(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
) -> Vec<NodeId> {
    let Some(node) = document.node(parent) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for child in node.children() {
        let Some(current) = document.node(*child) else {
            continue;
        };
        if current.as_element().is_none() {
            continue;
        }
        if block_level(document, *child, styles) {
            list.push(*child);
        } else {
            let mut lifted = Vec::new();
            if lift(document, styles, *child, &mut lifted) {
                list.extend(lifted);
            }
        }
    }
    list
}

/// Reports whether a node is laid out in the block flow.
fn block_level(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let style = styles.get(node);
    is_block_child(document, node, styles) || flex::is_flex(style) || float::block_level(style)
}

/// Collects the blocks that an inline element holds, and reports whether the
/// element can be replaced by them.
///
/// `blocks` is left as it was when the element cannot be lifted.
fn lift(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    blocks: &mut Vec<NodeId>,
) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    let Some(element) = current.as_element() else {
        return false;
    };
    let name = element.qualified_name();
    // Only an inline wrapper that every browser makes inline is lifted. The
    // engine has no user agent stylesheet, so a `section`, a `fieldset` or a
    // `p` reads as inline although a browser makes it a block box, and lifting
    // a block out of one would change pages that are not about this rule.
    if !name.eq_ignore_ascii_case("span") && !name.eq_ignore_ascii_case("a") {
        return false;
    }
    let computed = styles.get(node);
    let display = computed.map_or("inline", |style| style.get(zip_style::PropertyId::Display));
    if display.eq_ignore_ascii_case("none") {
        return true;
    }
    if scheme(computed) != Scheme::Flow || float::side(computed).is_some() {
        // A floating or positioned wrapper is a box out of the flow, and its
        // block keeps that place with it.
        return false;
    }
    if !display.is_empty() && !display.eq_ignore_ascii_case("inline") {
        // An inline-block, a table cell or any other display the wrapper is
        // not a plain inline box.
        return false;
    }
    let mut local = Vec::new();
    // True once a block has been found: content that follows it is collected by
    // the text pass and laid out after the block children, which is its place.
    let mut after_block = false;
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !visible(text) {
                continue;
            }
            if !after_block {
                return false;
            }
            continue;
        }
        if inner.as_element().is_none() {
            continue;
        }
        if silent_or_none(document, *child, styles) {
            continue;
        }
        if block_level(document, *child, styles) {
            local.push(*child);
            after_block = true;
            continue;
        }
        // Inline content of the wrapper: a `<br>`, a `textarea`, an
        // inline-block or a positioned box. Before a block it needs a line of
        // its own, so the wrapper cannot be lifted; after a block the text
        // pass lays it out in its place.
        if inline_content(document, *child, styles) {
            if !after_block {
                return false;
            }
            continue;
        }
        let before = local.len();
        if !lift(document, styles, *child, &mut local) {
            return false;
        }
        if local.len() > before {
            after_block = true;
        }
    }
    blocks.extend(local);
    true
}

/// Reports whether an element is not content of the page at all.
fn silent_or_none(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
        return false;
    };
    if SILENT
        .iter()
        .any(|silent| element.qualified_name().eq_ignore_ascii_case(silent))
    {
        return true;
    }
    styles.get(node).is_some_and(|style| {
        style
            .get(zip_style::PropertyId::Display)
            .eq_ignore_ascii_case("none")
    })
}

/// Reports whether an element is inline content rather than a wrapper that can
/// hold a block of its own.
fn inline_content(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
        return false;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") || name.eq_ignore_ascii_case("textarea") {
        return true;
    }
    let computed = styles.get(node);
    computed.is_some_and(|style| {
        style
            .get(zip_style::PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) || scheme(computed) != Scheme::Flow
}

/// Reports whether a text node carries a character that takes room.
///
/// White space collapses to nothing before an inline is broken, and a zero
/// width character paints no glyph, so neither builds an anonymous block.
fn visible(text: &str) -> bool {
    !text.chars().all(|character| {
        matches!(
            character,
            ' ' | '\t' | '\n' | '\r' | '\u{0C}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{FEFF}'
        )
    })
}
