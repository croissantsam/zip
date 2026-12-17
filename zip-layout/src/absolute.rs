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
    let is_image = is_image_element(document, node);
    let base = containing.width;
    let (border_width, border_color) = border(style);
    let side = |width, kind, color| {
        flow.side_borders
            .then(|| side_border(style, width, kind, color))
            .flatten()
    };
    let border_left = side(
        PropertyId::BorderLeftWidth,
        PropertyId::BorderLeftStyle,
        PropertyId::BorderLeftColor,
    );
    let border_right = side(
        PropertyId::BorderRightWidth,
        PropertyId::BorderRightStyle,
        PropertyId::BorderColor,
    );
    let border_bottom = side(
        PropertyId::BorderBottomWidth,
        PropertyId::BorderBottomStyle,
        PropertyId::BorderBottomColor,
    );
    let left_width = border_left.map_or(0.0, |(width, _)| width);
    let right_width = border_right.map_or(0.0, |(width, _)| width);
    let bottom_width = border_bottom.map_or(0.0, |(width, _)| width);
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
    let edges_x = padding_left + padding_right + 2.0 * border_width + left_width + right_width;
    let edges_y = padding_top + padding_bottom + 2.0 * border_width + bottom_width;
    let offsets = offsets(style, base, containing.height);

    // `width: auto` fills the containing block between a `left` and a `right`;
    // otherwise it shrinks to fit its content, as CSS says for a positioned
    // box with an automatic width.
    let mut content_width = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => match (offsets.left, offsets.right) {
            (Some(left), Some(right)) => {
                (containing.width - left - right - edges_x - margin_left - margin_right).max(0.0)
            }
            _ => {
                let available = (containing.width
                    - edges_x
                    - margin_left
                    - margin_right
                    - offsets.left.unwrap_or(0.0)
                    - offsets.right.unwrap_or(0.0))
                .max(0.0);
                let preferred =
                    text::max_content_width(document, styles, node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, node, available, flow.fonts);
                minimum.max(available).min(preferred)
            }
        },
        Some(declared) => declared
            .resolve_in(base, viewport)
            .map_or(0.0, |value| value.max(0.0)),
    };
    let mut declared_height = used_height_in(style, containing.height, viewport);
    if is_image {
        if let Some((used_width, used_height)) = replaced_size(
            document,
            node,
            style,
            containing.width,
            containing.height,
            flow.viewport,
            edges_x,
            flow.image_sizes,
        ) {
            let fills_width = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
                && (offsets.left.is_some() || offsets.right.is_some());
            if !fills_width {
                content_width = used_width;
            }
            let fills_height =
                matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
                    && (offsets.top.is_some() || offsets.bottom.is_some());
            if !fills_height {
                declared_height = Some(used_height);
            }
        }
    }
    let box_width = content_width + edges_x;

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = crate::flow::stacking_info(document, styles, node);
    flow.boxes.push(BlockBox {
        x: parent.x + margin_left,
        y: static_top,
        width: box_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
        clip_path: None,
        gradient: None,
        gradient2: None,
        layer: None,
        layer2: None,
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: None,
        z_index: paint_z,
        transformed_ancestor,
        containing_block: containing.owner,
        overflow_clip: None,
        border_left,
        border_right,
        border_top: None,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let inside = Containing {
        x: parent.x + margin_left + border_width + left_width,
        y: static_top + border_width,
        width: content_width + padding_left + padding_right,
        height: None,
        owner: ContainingBlock::Box(index),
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
        flow.fonts,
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
    let block_radius = radius(style, box_width, height);
    let block_shape = corner_shape(style);
    let frame = [x, y, x + box_width, y + height];
    let background_image = background_layer(
        style,
        PropertyId::BackgroundImage,
        PropertyId::BackgroundRepeat,
        PropertyId::BackgroundPosition,
        PropertyId::BackgroundSize,
        PropertyId::BackgroundClip,
        x,
        y,
        box_width,
        height,
        frame,
        block_radius,
        block_shape,
        flow.image_sizes,
        flow.image_urls,
    );
    let background_image2 = background_layer(
        style,
        PropertyId::BackgroundImage2,
        PropertyId::BackgroundRepeat2,
        PropertyId::BackgroundPosition2,
        PropertyId::BackgroundSize2,
        PropertyId::BackgroundClip2,
        x,
        y,
        box_width,
        height,
        frame,
        block_radius,
        block_shape,
        flow.image_sizes,
        flow.image_urls,
    );
    let content_height = (height - edges_y).max(0.0);
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = flow.image_sizes.get(&url)?;
            content_layer(
                style,
                [
                    x + border_width + left_width + padding_left,
                    y + border_width + padding_top,
                    content_width,
                    content_height,
                ],
                (intrinsic.width, intrinsic.height),
                url,
                frame,
                block_radius,
                block_shape,
                flow.image_urls,
            )
        })
    } else {
        None
    };
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.gradient2 = gradient2(style, box_width, height);
        block.border_left = border_left;
        block.border_right = border_right;
        block.border_bottom = border_bottom;
        block.border_radius = radius(style, box_width, height);
        block.corner_shape = corner_shape(style);
        block.clip_path = clip_path(style, box_width, height);
        block.layer = layer(style, x, y, box_width, height);
        block.layer2 = layer2(style, x, y, box_width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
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
