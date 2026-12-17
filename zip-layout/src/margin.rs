//! Margin collapsing and the top margin of the body.
//!
//! Adjacent sibling margins collapse to the larger value, and so do the top
//! margin of a parent and of its first child when no border and no padding
//! separate them.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Returns the top margin of a node, collapsed with the margins of its first
/// block descendants when nothing separates them.
///
/// `base` is the width of the node's containing block, which a percentage
/// margin and the top padding resolve against.
pub(crate) fn outer_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(node);
    let margin = vertical_margin(style, PropertyId::MarginTop, base);
    collapsed_top_margin(document, node, styles, margin, base, 0.0)
}

/// Returns the top margin of the body, from its user agent default and the
/// margins of its first block descendants.
pub(crate) fn body_outer_top_margin(
    document: &Document,
    body: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(body);
    let margin = margin(style, PropertyId::MarginTop, base, BODY_MARGIN).unwrap_or(0.0);
    collapsed_top_margin(document, body, styles, margin, base, BODY_MARGIN)
}

/// Collapses a margin with the top margin of the first block child, when no
/// border and no padding separate them.
///
/// `base` is the width of the containing block of `node`, and `default_margin`
/// its user agent margin. The first child resolves against the content width of
/// `node`, which the horizontal metrics give.
pub(crate) fn collapsed_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    margin: f32,
    base: f32,
    default_margin: f32,
) -> f32 {
    let metrics = horizontal(styles.get(node), base, default_margin);
    if metrics.border_width > 0.0 || metrics.padding_top > 0.0 {
        return margin;
    }
    let Some(first) = first_block_child(document, node, styles) else {
        return margin;
    };
    collapse(
        margin,
        outer_top_margin(document, first, styles, metrics.content_width),
    )
}

/// Returns the collapsed value of two adjacent margins.
///
/// The largest positive value and the most negative value both survive, so a
/// negative margin can pull a box over its previous sibling.
pub(crate) fn collapse(first: f32, second: f32) -> f32 {
    first.max(second).max(0.0) + first.min(second).min(0.0)
}

/// The content rectangle of one parent box, in viewport coordinates.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ContentRect {
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) width: f32,
    /// Height of the content box, when the parent declares one. A percentage
    /// height of a child needs it, and `None` makes that child `auto`.
    pub(crate) height: Option<f32>,
}

/// Returns the first block child of a node, in tree order.
///
/// A block held by an inline wrapper counts as a child of the parent: the
/// block flow lifts it there (`flow::inline_blocks`), so its top margin is the
/// one that collapses with the parent's. A flex container keeps the direct
/// children only, because its items are its children, not the blocks inside
/// them.
pub(crate) fn first_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> Option<NodeId> {
    if flex::is_flex(styles.get(node)) {
        return document
            .node(node)?
            .children()
            .iter()
            .copied()
            .find(|child| {
                (is_block_child(document, *child, styles)
                    || flex::is_flex(styles.get(*child))
                    || grid::is_grid(styles.get(*child)))
                    && scheme(styles.get(*child)) != Scheme::Absolute
                    && float::side(styles.get(*child)).is_none()
            });
    }
    crate::flow::inline_blocks::children(document, styles, node)
        .into_iter()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
}

/// Reports whether a node of a parent content box is a block child, in this
/// slice.
///
/// `zip-style` has no user agent stylesheet, so `display` starts at `inline`.
/// A `div` counts as a block box, because the user agent makes it one; any
/// other element needs a declared `display: block`.
pub(crate) fn is_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> bool {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let display = styles
        .get(node)
        .map_or("inline", |style| style.get(PropertyId::Display));
    let tag = element.qualified_name();
    if tag.eq_ignore_ascii_case("fieldset") && is_internal_table(display) {
        // A fieldset with an internal table display value generates a regular
        // block-level box.
        return true;
    }
    display.eq_ignore_ascii_case("block")
        || grid::is_grid(styles.get(node))
        || (display.eq_ignore_ascii_case("inline")
            && (block_tag(&tag) || tag.eq_ignore_ascii_case("img")))
}

/// Reports whether a display value is internal to a table.
fn is_internal_table(display: &str) -> bool {
    [
        "table-cell",
        "table-caption",
        "table-row",
        "table-row-group",
        "table-header-group",
        "table-footer-group",
        "table-column",
        "table-column-group",
    ]
    .iter()
    .any(|value| display.eq_ignore_ascii_case(value))
}

/// Reports whether an element is block-level by the user agent stylesheet.
///
/// The crate has no user agent origin. A tag of this list therefore counts as
/// a block box while its `display` is the initial `inline`, which is what a
/// browser gives it before any author rule.
fn block_tag(name: &str) -> bool {
    const BLOCK_TAGS: [&str; 33] = [
        "div",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "pre",
        "blockquote",
        "figure",
        "figcaption",
        "section",
        "article",
        "aside",
        "header",
        "footer",
        "nav",
        "main",
        "form",
        "fieldset",
        "hr",
        "address",
        "details",
        "summary",
        "menu",
        "center",
    ];
    BLOCK_TAGS.iter().any(|tag| tag.eq_ignore_ascii_case(name))
}
