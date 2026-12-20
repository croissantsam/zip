//! A flex container: its items on one or more lines.
//!
//! The slice reads `flex-direction`, `justify-content`, `align-items`,
//! `flex-wrap`, `align-content`, `row-gap`, `column-gap`, `flex-grow` and
//! `flex-basis`. A row places the items left to right and a column top to
//! bottom, with the gaps between them; `justify-content` shares the free space
//! of the main axis and `align-items` places each item on the cross axis.
//!
//! A wrapping row breaks a new line when the outer main size of the items plus
//! the gaps passes the content width, then `align-content` and the cross gap
//! place the lines. A wrapping column measures every item first, then breaks
//! the items into lines from the heights it measured. An item without a
//! declared size takes an equal share of the free space, because the engine has
//! no content-based size. A percentage width of an item resolves against the
//! content box of the container, as CSS says.

mod column;
mod intrinsic;
mod items;
mod line;
mod rules;
mod wrap;

pub(crate) use crate::flex_style::is_flex;

/// Returns the intrinsic content width of a flex container, for callers that
/// size an inline-level flex box or an `auto`-width flex item.
pub(crate) fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
    maximum: bool,
) -> f32 {
    intrinsic::intrinsic_width(document, styles, node, available, fonts, maximum)
}
use crate::flex_style::{
    Align, Axis, Justify, Lines, Wrap, align, gap, justify, lines, logical_row, safe,
    writing_vertical,
};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// The container inputs of one flex layout pass.
pub(super) struct FlexLayout {
    /// The container content box.
    pub(super) content: ContentRect,
    /// The box that owns the containing block.
    pub(super) containing: Containing,
    /// The axis that the items run along.
    pub(super) axis: Axis,
    /// Main-axis space distribution.
    pub(super) justify: Justify,
    /// Cross-axis alignment of the items.
    pub(super) align: Align,
    /// Wrapping mode of the container.
    pub(super) wrap: Wrap,
    /// Distribution of the free space between lines.
    pub(super) content_align: Lines,
    /// Gap between adjacent items along the main axis.
    pub(super) main_gap: f32,
    /// Gap between adjacent lines along the cross axis.
    pub(super) cross_gap: f32,
    /// True when `align-items` asks for a safe fallback on overflow.
    pub(super) align_safe: bool,
    /// True when `align-content` asks for a safe fallback on overflow.
    pub(super) content_safe: bool,
    /// Main-axis limit of a column container, from `height` or `max-height`.
    pub(super) max_height: Option<f32>,
}

/// Lays out the flex children of one node and returns the used content height.
///
/// Absolutely positioned children take no place in the flex line, but they are
/// still laid out against their containing block after the items, as CSS says.
pub(crate) fn layout_flex(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let height = layout_items(document, parent, styles, content, containing, flow);
    let Some(node) = document.node(parent) else {
        return height;
    };
    for child in node.children() {
        if scheme(styles.get(*child)) == Scheme::Absolute {
            layout_absolute(
                document, *child, parent, styles, content.y, content, containing, flow,
            );
        }
    }
    height
}

/// Lays out the flex items of one node and returns the used content height.
fn layout_items(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    let style = styles.get(parent);
    let axis = Axis::read(style);
    let justify = justify(style);
    let align = align(style);
    let row = logical_row(style);
    // In a vertical writing mode the inline axis is vertical, so a
    // `column-gap` percentage resolves against the height and a `row-gap`
    // percentage against the width.
    let (gap_width, gap_height) = if writing_vertical(style) {
        (content.height.unwrap_or(0.0), content.width)
    } else {
        (content.width, content.height.unwrap_or(0.0))
    };
    let main_gap = gap(style, row, gap_width, Some(gap_height));
    let cross_gap = gap(style, !row, gap_width, Some(gap_height));

    let mut items = items::collect(
        document,
        node,
        styles,
        &content,
        flow.fonts,
        axis,
        align,
        flow.viewport,
        flow.image_sizes,
    );
    if items.is_empty() {
        return 0.0;
    }
    let wrap = Wrap::read(style);
    let clipped = items.iter().any(|item| {
        let style = styles.get(item.node);
        crate::style::clips(style) || crate::style::clips_y(style)
    });
    let max_height = content.height.or_else(|| {
        let value = length_px(style, PropertyId::MaxHeight, content.height.unwrap_or(0.0))?;
        value.is_finite().then_some(value.max(0.0))
    });
    let options = FlexLayout {
        content,
        containing,
        axis,
        justify,
        align,
        wrap,
        content_align: lines(style),
        main_gap,
        cross_gap,
        align_safe: safe(style, PropertyId::AlignItems),
        content_safe: safe(style, PropertyId::AlignContent),
        max_height,
    };
    // Any column with a definite height shares its free space, whether or
    // not an item clips: `column` handles grow, shrink and justify-content.
    if !axis.is_row() && (wrap.wraps() || content.height.is_some()) {
        let _ = clipped;
        return column::layout(document, style, styles, flow, &mut items, options);
    }
    if axis.is_row() && wrap.wraps() {
        return wrap::layout(document, style, styles, flow, &mut items, options);
    }
    line::layout(document, style, styles, flow, &mut items, options)
}
