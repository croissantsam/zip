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
mod items;
mod line;
mod rules;
mod wrap;

pub(crate) use crate::flex_style::is_flex;
use crate::flex_style::{Axis, Wrap, align, gap, justify, lines};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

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
                document, *child, styles, content.y, content, containing, flow,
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
    let main_gap = gap(style, axis.is_row(), content.width, content.height);
    let cross_gap = gap(style, !axis.is_row(), content.width, content.height);

    let mut items = items::collect(document, node, styles, &content);
    if items.is_empty() {
        return 0.0;
    }
    // A reverse direction packs the items from the end of the main axis.
    if axis.reversed() {
        items.reverse();
    }
    let wrap = Wrap::read(style);
    if !axis.is_row() && wrap.wraps() {
        return column::layout(
            document,
            style,
            styles,
            content,
            containing,
            flow,
            &mut items,
            axis,
            justify,
            align,
            wrap,
            lines(style),
            main_gap,
            cross_gap,
        );
    }
    if axis.is_row() && wrap.wraps() {
        return wrap::layout(
            document,
            style,
            styles,
            content,
            containing,
            flow,
            &mut items,
            axis,
            justify,
            align,
            wrap,
            lines(style),
            main_gap,
            cross_gap,
        );
    }
    line::layout(
        document, style, styles, content, containing, flow, &mut items, axis, justify, align,
        main_gap, cross_gap,
    )
}
