//! Laying out one block box and its variants.

use super::layout_block_inner;
use super::relative::relative_offsets;
use super::types::{BlockPlace, BlockSize, Flow};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
pub(crate) fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_sized(document, node, styles, place, None, flow)
}

/// Lays out one grid or flex item, whose margins never collapse with its
/// children.
pub(crate) fn layout_block_item(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        BlockSize {
            width: None,
            height: None,
        },
        &float::Floats::new(),
        flow,
        true,
    )
}

/// Lays out one grid or flex item with an imposed border-box height.
pub(crate) fn layout_block_item_bounded(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        size,
        &float::Floats::new(),
        flow,
        true,
    )
}

/// Reports whether a box lets its content overflow visually, so its automatic
/// minimum size is content based.
pub(super) fn overflow_visible(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|computed| {
        computed
            .get(PropertyId::Overflow)
            .trim()
            .eq_ignore_ascii_case("visible")
            && computed
                .get(PropertyId::OverflowY)
                .trim()
                .eq_ignore_ascii_case("visible")
    })
}

/// Recomputes the horizontal `auto` margins of a box after its content width
/// changed.
pub(super) fn horizontal_auto_margins(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
    metrics: &mut Horizontal,
) {
    let left = margin(style, PropertyId::MarginLeft, base, 0.0);
    let right = margin(style, PropertyId::MarginRight, base, 0.0);
    let free = (base - metrics.content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0))
        .max(0.0);
    metrics.margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
}

/// Returns the bottom margin of the last block child in flow, if any.
pub(super) fn last_block_margin_bottom(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
) -> f32 {
    inline_blocks::children(document, styles, node)
        .into_iter()
        .rev()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
        .map_or(0.0, |child| {
            vertical_margin(styles.get(child), PropertyId::MarginBottom, base)
        })
}

/// Lays out one block box whose line boxes keep clear of the floats of its
/// parent container.
pub(crate) fn layout_block_beside(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        BlockSize {
            width: None,
            height: None,
        },
        outside,
        flow,
        false,
    )
}

/// Lays out one block box with an imposed content width.
///
/// `Some(width)` takes the place of the `width` read from the style, which a
/// `flex-shrink` factor and a `min-content` size both need. `None` is the
/// normal block flow.
pub(crate) fn layout_block_sized(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    width: Option<f32>,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_bounded(
        document,
        node,
        styles,
        place,
        BlockSize {
            width,
            height: None,
        },
        flow,
    )
}

/// Lays out a block box with imposed content width and border-box height.
pub(crate) fn layout_block_bounded(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        size,
        &float::Floats::new(),
        flow,
        false,
    )
}

/// Returns the pixel shift of a `position: relative` box.
pub(crate) fn relative_shift(
    style: Option<&zip_style::ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> (f32, f32) {
    relative_delta(&relative_offsets(style, width, height))
}
