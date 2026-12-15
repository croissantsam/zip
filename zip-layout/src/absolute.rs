//! Absolutely positioned boxes: out of the flow, placed against a containing
//! block.
//!
//! The box is laid out first at its static position, then the whole subtree
//! moves to the place its offsets give. A `bottom` offset needs a definite
//! containing block height, so a page that only has `bottom` keeps the static
//! position.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// the box. The box takes no place in the flow: the caller does not advance.
pub(crate) fn layout_absolute(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
    let base = containing.width;
    let border_sides = crate::style::borders(style);
    let border_width = border_sides.iter().map(|side| side.width).fold(0.0, f32::max);
    let border_color = border_sides.iter().find_map(|side| side.color);
    let viewport = Some(flow.viewport);
    let padding_left = length_px_in(style, PropertyId::PaddingLeft, base, viewport).unwrap_or(0.0);
    let padding_right =
        length_px_in(style, PropertyId::PaddingRight, base, viewport).unwrap_or(0.0);
    let padding_top = length_px_in(style, PropertyId::PaddingTop, base, viewport).unwrap_or(0.0);
    let padding_bottom =
        length_px_in(style, PropertyId::PaddingBottom, base, viewport).unwrap_or(0.0);
    let margin_left = margin_px(style, PropertyId::MarginLeft, base);
    let margin_right = margin_px(style, PropertyId::MarginRight, base);
    let margin_top = margin_px(style, PropertyId::MarginTop, base);
    let margin_bottom = margin_px(style, PropertyId::MarginBottom, base);
    let edges_x = padding_left + padding_right + border_sides[3].width + border_sides[1].width;
    let edges_y = padding_top + padding_bottom + border_sides[0].width + border_sides[2].width;
    let offsets = offsets(style, base, containing.height);

    // `width: auto` fills the containing block, except between a `left` and a
    // `right` that leave less room than that.
    let content_width = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => match (offsets.left, offsets.right) {
            (Some(left), Some(right)) => {
                (containing.width - left - right - edges_x - margin_left - margin_right).max(0.0)
            }
            _ => (containing.width - edges_x - margin_left - margin_right).max(0.0),
        },
        Some(declared) => declared
            .resolve_in(base, viewport)
            .map_or(0.0, |value| value.max(0.0)),
    };
    let box_width = content_width + edges_x;
    let declared_height = used_height_in(style, containing.height, viewport);

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    flow.boxes.push(BlockBox {
        x: parent.x + margin_left,
        y: static_top,
        width: box_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_sides,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
        clip_path: None,
        gradient: None,
        layer: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        transform: None,
    });

    let inside = Containing {
        x: parent.x + margin_left + border_sides[3].width,
        y: static_top + border_sides[0].width,
        width: content_width + padding_left + padding_right,
        height: None,
    };
    let content = ContentRect {
        x: inside.x + padding_left,
        y: inside.y + padding_top,
        width: content_width,
        height: declared_height,
    };
    let children_height = layout_children(document, node, styles, content, false, inside, flow);
    let text_height = text::layout_inline(
        document,
        styles,
        node,
        content.x,
        content.y + children_height,
        content.width,
        flow.runs,
    );
    let height = match declared_height {
        Some(value) => value + edges_y,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => children_height + text_height + edges_y,
        },
    };

    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => containing.x + left + margin_left,
        (None, Some(right)) => containing.x + containing.width - right - margin_right - box_width,
        (None, None) => parent.x + margin_left,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => containing.y + top + margin_top,
        (None, Some(bottom)) => match containing.height {
            Some(base) => containing.y + base - bottom - margin_bottom - height,
            None => static_top,
        },
        (None, None) => static_top,
    };

    let provisional = flow
        .boxes
        .get(index)
        .map_or((x, y), |block| (block.x, block.y));
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.border_radius = radius(style, box_width, height);
        block.corner_shape = corner_shape(style);
        block.clip_path = clip_path(style, box_width, height);
        block.layer = layer(style, x, y, box_width, height);
        block.transform = transform(
            style,
            Place {
                x,
                y,
                width: box_width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: containing
                    .height
                    .map(|h| [containing.x, containing.y, containing.width, h]),
            },
        );
    }
    shift(
        &mut flow.boxes[index + 1..],
        x - provisional.0,
        y - provisional.1,
    );
    shift_runs(
        &mut flow.runs[run_start..],
        x - provisional.0,
        y - provisional.1,
    );
}
