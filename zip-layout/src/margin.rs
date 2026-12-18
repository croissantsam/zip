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
    if let Some(through) = through_margin(document, node, styles, base) {
        return through;
    }
    let style = styles.get(node);
    let margin = vertical_margin(style, PropertyId::MarginTop, base);
    collapsed_top_margin(document, node, styles, margin, base, 0.0)
}

/// Returns the collapsed margin of a self-collapsing block box.
///
/// A box collapses through when it has no border, padding or height and no
/// rendered content except self-collapsing block children. Its own top and
/// bottom margins then meet, together with the margins of the children that
/// collapse through, and the block adds no height to its parent. `None` means
/// the box is not self-collapsing.
pub(crate) fn through_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> Option<f32> {
    let style = styles.get(node);
    let elements = document.node(node)?.data().as_element()?;
    let tag = elements.qualified_name();
    if is_replaced(&tag) {
        return None;
    }
    let metrics = horizontal(style, base, 0.0);
    if metrics.border_top > 0.0
        || metrics.border_bottom > 0.0
        || metrics.padding_top > 0.0
        || metrics.padding_bottom > 0.0
    {
        return None;
    }
    if scheme(style) != Scheme::Flow || float::side(style).is_some() {
        return None;
    }
    let computed = style?;
    let overflow = computed.get(PropertyId::Overflow);
    let overflow_y = computed.get(PropertyId::OverflowY);
    if (!overflow.is_empty() && !overflow.eq_ignore_ascii_case("visible"))
        || (!overflow_y.is_empty() && !overflow_y.eq_ignore_ascii_case("visible"))
    {
        return None;
    }
    let display = computed.get(PropertyId::Display);
    if display.eq_ignore_ascii_case("none")
        || display.eq_ignore_ascii_case("flow-root")
        || flex::is_flex(style)
        || grid::is_grid(style)
    {
        return None;
    }
    // Size containment gives the box an intrinsic size, and layout or paint
    // containment makes it a formatting context of its own; neither collapses
    // its margins through.
    if computed
        .get(PropertyId::Contain)
        .split(|c: char| c.is_whitespace() || c == ',')
        .any(|word| {
            [
                "size",
                "inline-size",
                "layout",
                "paint",
                "content",
                "strict",
            ]
            .iter()
            .any(|name| word.eq_ignore_ascii_case(name))
        })
    {
        return None;
    }
    if let Some(minimum) = length(style, PropertyId::MinHeight)
        && matches!(minimum, Length::Px(value) if value > 0.0)
    {
        return None;
    }
    let mut margin = collapse(
        vertical_margin(style, PropertyId::MarginTop, base),
        vertical_margin(style, PropertyId::MarginBottom, base),
    );
    let height = length(style, PropertyId::Height);
    let explicit_zero = matches!(height, Some(Length::Px(value)) if value <= 0.0);
    if !explicit_zero {
        if !matches!(height, Some(Length::Auto) | None) {
            return None;
        }
        if has_inline_content(document, styles, node) {
            return None;
        }
    }
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let child_style = styles.get(child);
        if scheme(child_style) == Scheme::Absolute || float::side(child_style).is_some() {
            continue;
        }
        let child_margin = through_margin(document, child, styles, metrics.content_width)?;
        margin = collapse(margin, child_margin);
    }
    Some(margin)
}

/// Reports whether an element is replaced, so it has no in-flow content of its
/// own and never collapses its margins through.
fn is_replaced(tag: &str) -> bool {
    [
        "img", "svg", "canvas", "iframe", "video", "audio", "object", "embed", "input", "textarea",
        "button", "select", "progress", "meter",
    ]
    .iter()
    .any(|name| tag.eq_ignore_ascii_case(name))
}

/// Reports whether a box has inline content that gives it a line box: text that
/// is not only white space, or an inline element that is not a plain inline
/// wrapper around other content.
fn has_inline_content(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    if styles
        .before_text(node)
        .or_else(|| styles.after_text(node))
        .is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return true;
            }
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let tag = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| tag.eq_ignore_ascii_case(silent))
        {
            continue;
        }
        let computed = styles.get(*child);
        if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none"))
            || scheme(computed) == Scheme::Absolute
            || float::side(computed).is_some()
        {
            continue;
        }
        if is_block_child(document, *child, styles)
            || flex::is_flex(computed)
            || grid::is_grid(computed)
        {
            continue;
        }
        if crate::image::is_image_element(document, *child) {
            return true;
        }
        if styles
            .before_text(*child)
            .or_else(|| styles.after_text(*child))
            .is_some_and(|text| !text.is_empty())
        {
            return true;
        }
        let display = computed.map_or("inline", |style| style.get(PropertyId::Display));
        if display.is_empty() || display.eq_ignore_ascii_case("inline") {
            if has_inline_content(document, styles, *child) {
                return true;
            }
            continue;
        }
        return true;
    }
    false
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
    if metrics.border_top > 0.0 || metrics.padding_top > 0.0 {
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
        || display.eq_ignore_ascii_case("table")
        || display.eq_ignore_ascii_case("inline-table")
        || is_internal_table(display)
        || grid::is_grid(styles.get(node))
        || (display.eq_ignore_ascii_case("inline")
            && (block_tag(&tag) || tag.eq_ignore_ascii_case("svg")))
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
    const BLOCK_TAGS: [&str; 43] = [
        "div",
        "table",
        "thead",
        "tbody",
        "tfoot",
        "tr",
        "td",
        "th",
        "caption",
        "col",
        "colgroup",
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
