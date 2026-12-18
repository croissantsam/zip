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
use block::{last_block_margin_bottom, overflow_visible};
use block_sizing::BlockSizing;
use block_sizing::resolve_block_size;
use children::layout_children_floating;
use relative::relative_offsets;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

mod block;
mod block_sizing;
mod children;
mod floats;
pub(crate) mod inline_blocks;
mod relative;
mod size;
mod stacking;
mod types;

pub(crate) use block::relative_shift;
pub(crate) use block::{layout_block, layout_block_bounded, layout_block_sized};
pub(crate) use children::layout_children;
pub(crate) use size::{clamp_height, clamp_width};
pub(crate) use stacking::stacking_info;
pub(crate) use types::{BlockPlace, BlockSize, Containing, Flow};

/// The body of [`layout_block`], with the floats that line boxes must keep
/// clear of.
fn layout_block_inner(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
) -> f32 {
    let BlockPlace {
        border_top,
        parent,
        containing,
    } = place;
    let BlockSize { height, .. } = size;
    let style = styles.get(node);
    let BlockSizing {
        metrics,
        is_image,
        is_svg,
        ratio_height,
        replaced_height,
    } = resolve_block_size(document, node, styles, style, parent, size, flow);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width + metrics.horizontal_edges();
    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = stacking_info(document, styles, node);
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let sides = border_sides(style);
    let side_slot = |index: usize| {
        if uniform.is_some() {
            return None;
        }
        let side = sides[index];
        if side.width <= 0.0 {
            return None;
        }
        side.color.map(|color| (side.width, color))
    };
    let border_left = side_slot(3);
    let border_right = side_slot(1);
    let border_top_side = side_slot(0);
    let border_bottom = side_slot(2);
    flow.boxes.push(BlockBox {
        x,
        y: border_top,
        width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style,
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
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left,
        border_right,
        border_top: border_top_side,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let collapse_first = metrics.border_top == 0.0 && metrics.padding_top == 0.0;
    let content_height = height
        .map(|outer| (outer - metrics.vertical_edges()).max(0.0))
        .or(replaced_height)
        .or(ratio_height)
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)));
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is known when the box has one, otherwise it is
    // not yet, so a `bottom` offset against it counts as `auto`.
    let inside = match scheme(style) {
        Scheme::Flow => containing,
        Scheme::Relative | Scheme::Absolute => Containing {
            x: x + metrics.border_left,
            y: border_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: content_height
                .map(|value| value + metrics.padding_top + metrics.padding_bottom),
            owner: ContainingBlock::Box(index),
        },
    };
    let content = ContentRect {
        x: x + metrics.border_left + metrics.padding_left,
        y: border_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: content_height,
    };
    let before_only = !is_svg
        && styles
            .before_text(node)
            .is_some_and(|text| !text.is_empty())
        && !styles.after_text(node).is_some_and(|text| !text.is_empty());
    let mut before_height = 0.0;
    let mut child_content = content;
    if before_only {
        let inline = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        before_height =
            text::layout_inline_in(inline, inside, &float::Floats::new(), outside, None, flow);
        child_content.y += before_height;
    }
    let (children_height, floats) = if is_svg {
        (0.0, float::Floats::new())
    } else {
        layout_children_floating(
            document,
            node,
            styles,
            child_content,
            collapse_first,
            inside,
            flow,
        )
    };
    // The text of the block starts below its block children and keeps clear of
    // the floats of the first band.
    let text_top = content.y + before_height + children_height;
    let (text_x, text_width) = floats.free(text_top, content);
    let clip_x = clips(style);
    let clip_y = clips_y(style);
    let provisional_height = content
        .height
        .map_or(1.0e7, |height| height + metrics.vertical_edges());
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height: provisional_height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    let clip = (clip_x || clip_y).then(|| {
        [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ]
    });
    let text_height = if is_svg {
        0.0
    } else if before_only {
        before_height
    } else {
        let content = text::InlineContent {
            document,
            styles,
            node,
            x: text_x,
            y: text_top,
            width: text_width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        text::layout_inline_in(content, inside, &floats, outside, clip, flow)
    };
    let self_collapsing = content.height.is_none()
        && crate::margin::through_margin(document, node, styles, parent.width).is_some();
    let natural_height = if self_collapsing {
        0.0
    } else {
        contain_intrinsic_size(style)
            .map(|(_, height)| height)
            .unwrap_or(children_height + text_height)
    };
    let automatic_minimum_height = style.is_none_or(|computed| {
        let text = computed.get(PropertyId::MinHeight).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    });
    let auto_height = match content.height {
        Some(height)
            if ratio_height.is_some() && overflow_visible(style) && automatic_minimum_height =>
        {
            let bottom_margin = last_block_margin_bottom(document, styles, node, content.width);
            height.max((natural_height - bottom_margin).max(0.0))
        }
        Some(height) => height,
        None => natural_height,
    };
    let content_height = clamp_height(style, parent.height, parent.width, auto_height);
    let height = content_height + metrics.vertical_edges();
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    if clip_x || clip_y {
        let block_clip = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip_runs(&mut flow.runs[run_start..], block_clip);
    }
    let block_radius = radius(style, width, height);
    let block_shape = corner_shape(style);
    let frame = [x, border_top, x + width, border_top + height];
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = flow.image_sizes.get(&url)?;
            content_layer(
                style,
                crate::image::ContentImage {
                    content: [content.x, content.y, metrics.content_width, content_height],
                    intrinsic: (intrinsic.width, intrinsic.height),
                    url,
                    frame,
                    radius: block_radius,
                    corner_shape: block_shape,
                },
                flow.image_urls,
            )
        })
    } else {
        None
    };
    if is_svg {
        let shapes = crate::svg::layout_inline_svg(
            document,
            node,
            [content.x, content.y],
            content.width,
            content_height,
        );
        flow.svg.extend(shapes);
    }
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.overflow_clip = Some(clip_rect);
        block.gradient = gradient(style, width, height);
        block.gradient2 = gradient2(style, width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.clip_path = clip_path(style, width, height);
        block.layer = layer(style, x, border_top, width, height);
        block.layer2 = layer2(style, x, border_top, width, height);
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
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
    if clip_x || clip_y {
        let area = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip::restrict(
            area,
            Some(index),
            &mut flow.boxes[index + 1..],
            &mut flow.runs[run_start..],
        );
    }
    height
}
