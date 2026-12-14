//! The flow of block boxes: the body, its children and the positioned boxes.
//!
//! `layout_children` stacks the block children of one node, `layout_block` lays
//! out one of them with its descendants, and the modules `absolute` and `float`
//! place a box out of the flow.
//!
//! A floating child is laid out at the band the flow stands on, then placed at
//! the inline start or end of the room the floats of that band leave. It gives
//! the parent no height and the boxes after it no place. A block that
//! establishes its own formatting context starts below the floats it would
//! overlap, and the text of a block starts beside them, on its first band.

use crate::text;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// The rectangle that an absolutely positioned box places itself against.
///
/// It is the padding box of the nearest positioned ancestor, or the viewport
/// when there is none. The height is `None` while the box below is still being
/// laid out, so a `bottom` offset against it counts as `auto`.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Containing {
    /// Left edge of the containing block, in viewport coordinates.
    pub(crate) x: f32,
    /// Top edge of the containing block, in viewport coordinates.
    pub(crate) y: f32,
    /// Width of the containing block, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the containing block, when it is definite.
    pub(crate) height: Option<f32>,
}

/// The boxes and the text runs of the page being laid out.
///
/// The two travel together because one shift moves both: a relative box
/// displaces its text with it, and so does an absolutely positioned one.
pub(crate) struct Flow<'a> {
    /// Block boxes, in paint order.
    pub(crate) boxes: &'a mut Vec<BlockBox>,
    /// Text runs, in paint order.
    pub(crate) runs: &'a mut Vec<TextRun>,
}

/// Lays out the block children of one node, one below the other.
///
/// Pushes each child box, then the boxes of its descendants, into `boxes`. The
/// boxes start at `content_x` and `content_y`, the top left corner of the
/// parent content box, and a child is at most `content_width` wide. Returns the
/// used content height, margins included.
///
/// Adjacent margins collapse: the gap between two children is the larger of the
/// bottom margin of the first and the top margin of the second. With
/// `collapse_first`, the top margin of the first child collapsed with the
/// parent margin, so it adds nothing here.
pub(crate) fn layout_children(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_children_floating(
        document,
        parent,
        styles,
        content,
        collapse_first,
        containing,
        flow,
    )
    .0
}

/// Lays out the block children of one node and keeps its floats.
///
/// The floats are returned so the caller can keep the inline content of the
/// block clear of them.
fn layout_children_floating(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> (f32, float::Floats) {
    // A flex container places its children on one line, and a block stacks
    // them; every other box keeps the block path.
    if flex::is_flex(styles.get(parent)) {
        let height = flex::layout_flex(document, parent, styles, content, containing, flow);
        return (height, float::Floats::new());
    }
    let mut top = content.y;
    let mut pending_bottom: f32 = 0.0;
    let mut first = true;
    let mut floats = float::Floats::new();
    let Some(node) = document.node(parent) else {
        return (0.0, floats);
    };
    for child in node.children() {
        // A flex container is block-level in the flow even when its `display`
        // is `flex`, which `is_block_child` does not accept.
        let style = styles.get(*child);
        // `display: flow-root` is a block box too, and `is_block_child` does not
        // read it.
        if !is_block_child(document, *child, styles)
            && !flex::is_flex(style)
            && !float::block_level(style)
        {
            continue;
        }
        // A float leaves the flow: it gives no height to this block and no
        // place to the boxes after it, and it collapses no margin.
        if let Some(side) = float::side(style) {
            layout_float(
                document,
                *child,
                styles,
                side,
                top,
                content,
                containing,
                &mut floats,
                flow,
            );
            continue;
        }
        let margin_top = if first && collapse_first {
            0.0
        } else {
            outer_top_margin(document, *child, styles, content.width)
        };
        let child_top = if first {
            top + margin_top
        } else {
            top + pending_bottom.max(margin_top)
        };
        // `clear` moves the box below the floats it names before its own
        // layout starts, so its top margin is kept and its content follows.
        let clear = float::clear(style);
        let child_top = floats
            .clearance(clear, child_top)
            .map_or(child_top, |edge| edge);
        if std::env::var_os("ZIP_DEBUG_CLEAR").is_some() {
            eprintln!(
                "clear {clear:?} top {child_top} style {:?}",
                style.map(|s| s.get(PropertyId::Clear))
            );
        }
        if scheme(style) == Scheme::Absolute {
            // Out of the flow: it gives no height to the parent and no place
            // to its siblings, and it does not collapse a margin with them.
            layout_absolute(
                document, *child, styles, child_top, content, containing, flow,
            );
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let height = layout_block(
            document, *child, styles, child_top, content, containing, flow,
        );
        let mut bottom = child_top + height;
        // A box that establishes its own block formatting context starts below
        // the floats it would overlap.
        if float::establishes(style) {
            let avoided = flow.boxes.get(start).and_then(|block| {
                floats.avoid(block.x, block.x + block.width, block.y, block.height)
            });
            if let Some(edge) = avoided {
                let dy = edge - child_top;
                shift(&mut flow.boxes[start..], 0.0, dy);
                shift_runs(&mut flow.runs[run_start..], 0.0, dy);
                bottom += dy;
            }
        }
        if scheme(style) == Scheme::Relative {
            let offsets = relative_offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
        top = bottom;
        pending_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
        first = false;
    }
    (top - content.y + pending_bottom, floats)
}

/// Reads the offsets of a `position: relative` box, keeping the pixel part of
/// a `calc()` that has no percentage part.
///
/// A vertical offset needs a definite height to resolve a percentage, and
/// `offsets` then drops every form that carries one. A `calc(50px)` carries a
/// percentage part of zero, so its pixel part is a length on its own, which is
/// the rule `used_height` already follows. Without it a relative box inside a
/// float of indefinite height loses a plain `calc(50px)` offset.
fn relative_offsets(
    style: Option<&zip_style::ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> Offsets {
    let mut offsets = offsets(style, width, height);
    let Some(named) = style else {
        return offsets;
    };
    if height.is_none() {
        let vertical = [
            (PropertyId::Top, &mut offsets.top),
            (PropertyId::Bottom, &mut offsets.bottom),
        ];
        for (property, slot) in vertical {
            // A declaration that names no percentage at all is a length of its
            // own. One that names a percentage stays `auto`, even when the
            // percentages cancel out, because the used value would still
            // depend on a height this box does not have.
            if slot.is_none() && !named.get(property).contains('%') {
                if let Some(Length::Calc { px, .. }) = length(style, property) {
                    *slot = Some(px);
                }
            }
        }
    }
    offsets
}

/// Lays out one floating box and places its margin box in a line of floats.
///
/// The box is laid out first at the band the flow stands on, then the whole
/// subtree moves by the shift that puts its margin box where the floats allow.
/// The caller does not advance, so the float gives the parent no height.
#[allow(clippy::too_many_arguments)]
fn layout_float(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    side: float::Side,
    line_top: f32,
    content: ContentRect,
    containing: Containing,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
    let base = content.width;
    let margin_left = float::margin(style, PropertyId::MarginLeft, base);
    let margin_right = float::margin(style, PropertyId::MarginRight, base);
    let margin_top = float::margin(style, PropertyId::MarginTop, base);
    let margin_bottom = float::margin(style, PropertyId::MarginBottom, base);
    let start = flow.boxes.len();
    let run_start = flow.runs.len();
    let border_top = line_top + margin_top;
    let height = layout_block(
        document, node, styles, border_top, content, containing, flow,
    );
    let Some((width, x)) = flow.boxes.get(start).map(|block| (block.width, block.x)) else {
        return;
    };
    let outer = float::Outer {
        width: width + margin_left + margin_right,
        height: height + margin_top + margin_bottom,
    };
    let [left, top] = floats.place(side, outer, line_top, content);
    let dx = left + margin_left - x;
    let dy = top + margin_top - border_top;
    shift(&mut flow.boxes[start..], dx, dy);
    shift_runs(&mut flow.runs[run_start..], dx, dy);
}

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
pub(crate) fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    border_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(node);
    let metrics = horizontal(style, parent.width, 0.0);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width
        + metrics.padding_left
        + metrics.padding_right
        + 2.0 * metrics.border_width;
    let index = flow.boxes.len();
    flow.boxes.push(BlockBox {
        x,
        y: border_top,
        width,
        height: 0.0,
        background: background(style),
        border_width: metrics.border_width,
        border_color: metrics.border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        gradient: None,
        layer: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        transform: None,
    });

    let collapse_first = metrics.border_width == 0.0 && metrics.padding_top == 0.0;
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is not known yet, so a `bottom` offset against it
    // counts as `auto`.
    let inside = match scheme(style) {
        Scheme::Flow => containing,
        Scheme::Relative | Scheme::Absolute => Containing {
            x: x + metrics.border_width,
            y: border_top + metrics.border_width,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
        },
    };
    let content = ContentRect {
        x: x + metrics.border_width + metrics.padding_left,
        y: border_top + metrics.border_width + metrics.padding_top,
        width: metrics.content_width,
        height: used_height(style, parent.height),
    };
    let (children_height, floats) = layout_children_floating(
        document,
        node,
        styles,
        content,
        collapse_first,
        inside,
        flow,
    );
    // The text of the block starts below its block children and keeps clear of
    // the floats of the first band.
    let text_top = content.y + children_height;
    let (text_x, text_width) = floats.free(text_top, content);
    let text_height = text::layout_inline(
        document, styles, node, text_x, text_top, text_width, flow.runs,
    );
    let content_height = content.height.unwrap_or(children_height + text_height);
    let height =
        content_height + metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.gradient = gradient(style, width, height);
        block.border_radius = radius(style, width, height);
        block.layer = layer(style, x, border_top, width, height);
        // A relative box moves after this pass, but its offset path is measured
        // from where the box ends up, so the shift counts here.
        let (dx, dy) = match scheme(style) {
            Scheme::Relative => {
                relative_delta(&relative_offsets(style, parent.width, parent.height))
            }
            _ => (0.0, 0.0),
        };
        block.transform = transform(
            style,
            Place {
                x: x + dx,
                y: border_top + dy,
                width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: parent.height.map(|h| [parent.x, parent.y, parent.width, h]),
            },
        );
    }
    height
}
