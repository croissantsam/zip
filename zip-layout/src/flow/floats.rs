//! Placement of one floating box.

use super::block::layout_block_sized;
use super::types::{BlockPlace, Containing, Flow};
use crate::text;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// The place and floats of one floating box.
pub(super) struct FloatPlace {
    /// Side of the float.
    pub(super) side: float::Side,
    /// Top edge of the line the float starts on.
    pub(super) line_top: f32,
    /// The content box of the parent.
    pub(super) content: ContentRect,
    /// The box that owns the containing block.
    pub(super) containing: Containing,
}

/// Lays out one floating box and places its margin box in a line of floats.
///
/// The box is laid out first at the band the flow stands on, then the whole
/// subtree moves by the shift that puts its margin box where the floats allow.
/// The caller does not advance, so the float gives the parent no height.
pub(super) fn layout_float(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: FloatPlace,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    let FloatPlace {
        side,
        line_top,
        content,
        containing,
    } = place;
    let style = styles.get(node);
    let base = content.width;
    let margin_left = float::margin(style, PropertyId::MarginLeft, base);
    let margin_right = float::margin(style, PropertyId::MarginRight, base);
    let margin_top = float::margin(style, PropertyId::MarginTop, base);
    let margin_bottom = float::margin(style, PropertyId::MarginBottom, base);
    // A float carries `clear` too: it starts below the floats on the side it
    // names before it looks for room of its own.
    let line_top = floats
        .clearance(float::clear(style), line_top)
        .unwrap_or(line_top);
    let start = flow.boxes.len();
    let run_start = flow.runs.len();
    let border_top = line_top + margin_top;
    // A float with an automatic width shrinks to fit its content, bounded by
    // the width of the containing block.
    let mut imposed = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => {
            let available = content.width.max(0.0);
            let preferred = text::max_content_width(document, styles, node, available, flow.fonts);
            let minimum = text::min_content_width(document, styles, node, available, flow.fonts);
            Some(minimum.max(available).min(preferred))
        }
        Some(_) => None,
    };
    if let (Some(aspect), Some(width)) = (crate::aspect::read(style), imposed) {
        let metrics = horizontal_in(style, content.width, 0.0, Some(flow.viewport));
        let edges_x = metrics.horizontal_edges();
        let edges_y = metrics.vertical_edges();
        if let Some(height) = used_height_in(style, content.height, Some(flow.viewport)) {
            let height = clamp_height(style, content.height, content.width, height);
            imposed = Some(aspect.width_for_height(height, edges_x, edges_y, border_box(style)));
        } else {
            let height = aspect.height_for_width(width, edges_x, edges_y, border_box(style));
            let clamped = clamp_height(style, content.height, content.width, height);
            if clamped != height {
                imposed =
                    Some(aspect.width_for_height(clamped, edges_x, edges_y, border_box(style)));
            }
        }
    }
    let height = layout_block_sized(
        document,
        node,
        styles,
        BlockPlace {
            border_top,
            parent: content,
            containing,
        },
        imposed,
        flow,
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
