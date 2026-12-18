//! Emission of the boxes that stand inside a line: controls and inline blocks.

use super::super::control::Control;
use super::super::inline_box::InlineBox;
use super::super::lines;
use super::super::style::Indent;
use super::frame::{Frame, Sink};
use super::runs::meet_clip;
use crate::font::FontSet;
use crate::{Containing, ContainingBlock, ContentRect, TextRun};
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Emits one `textarea` control in its line box.
#[allow(clippy::too_many_arguments)]
pub(super) fn emit_control<'f>(
    control: &Control,
    left: f32,
    top: f32,
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) {
    // A control is a box of its own inside the line. Its border
    // box paints first, then its text is laid out inside its
    // content box, with its own width, alignment and direction.
    let outer_width = control.outer_width();
    let outer_height = control.outer_height();
    if let Some(paint) = control.paint {
        let mut paint_frame = paint;
        // The rectangle of a run is its content box, and the
        // fragment grows it by the padding, so the border stands
        // on the edge of the border box.
        paint_frame.padding = [0.0; 4];
        sink.runs().push(TextRun {
            x: left,
            y: top,
            width: outer_width,
            height: outer_height,
            glyph: None,
            color: [0, 0, 0, 0],
            decoration: None,
            clip: frame.clip,
            paint: Some(paint_frame),
            z_index: frame.z_index,
        });
    }
    let (across, down) = control.inner_origin();
    let inner_width = control.width.max(0.0);
    let inner =
        lines::build_hanging_last(&control.tokens(fonts), inner_width, Indent::none(), fonts);
    let clip = if control.clips() {
        let border = control.border();
        Some(meet_clip(
            frame.clip,
            [
                left + border,
                top + border,
                left + outer_width - border,
                top + outer_height - border,
            ],
        ))
    } else {
        frame.clip
    };
    let inner_frame = Frame {
        x: left + across,
        y: top + down,
        width: inner_width,
        align: control.align,
        last_align: control.align,
        rtl: control.rtl,
        line_height: control.style.line_height,
        trim_start: false,
        trim_end: false,
        containing: frame.containing,
        z_index: frame.z_index,
        clip,
        obstacles: Vec::new(),
    };
    super::emit(&inner, &inner_frame, document, styles, fonts, sink);
}

/// Emits one inline-block box in its line box.
#[allow(clippy::too_many_arguments)]
pub(super) fn emit_inline_box<'f>(
    inside: &InlineBox,
    left: f32,
    top: f32,
    vertical_offset: f32,
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) {
    // An inline-block box paints its own border and background,
    // then its content is laid out inside its content box, at its
    // own width, alignment and direction.
    let outer_width = inside.box_width(fonts);
    let outer_height = inside.box_height(fonts);
    let style = styles.get(inside.node());
    let (dx, dy) = if crate::scheme(style) == crate::Scheme::Relative {
        crate::flow::relative_shift(style, frame.width, None)
    } else {
        (0.0, 0.0)
    };
    let box_left = left + inside.margin_left() + dx;
    let box_top = top + vertical_offset + inside.margin_top() + dy;
    if let Some(paint) = inside.paint {
        let mut paint_frame = paint;
        paint_frame.padding = [0.0; 4];
        sink.runs().push(TextRun {
            x: box_left,
            y: box_top,
            width: outer_width,
            height: outer_height,
            glyph: None,
            color: [0, 0, 0, 0],
            decoration: None,
            clip: frame.clip,
            paint: Some(paint_frame),
            z_index: frame.z_index,
        });
    }
    let (across, down) = inside.inner_origin();
    let inner_width = inside.width(fonts).max(0.0);
    let border = inside.border();
    let declared_height = inside.declared_height();
    if let Some((url, intrinsic)) = inside.image() {
        if let Sink::Flow(flow) = sink {
            let style = styles.get(inside.node());
            let content = [
                box_left + across,
                box_top + down,
                inner_width,
                declared_height.unwrap_or(0.0),
            ];
            let layer = crate::image::content_layer(
                style,
                crate::image::ContentImage {
                    content,
                    intrinsic: *intrinsic,
                    url: url.clone(),
                    frame: [
                        box_left,
                        box_top,
                        box_left + outer_width,
                        box_top + outer_height,
                    ],
                    radius: 0.0,
                    corner_shape: crate::CornerShape::Round,
                },
                flow.image_urls,
            );
            flow.boxes.push(crate::BlockBox {
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                background: None,
                border_width: 0.0,
                border_color: None,
                border_style: crate::BorderStyle::None,
                border_radius: 0.0,
                corner_shape: crate::CornerShape::Round,
                clip_path: None,
                gradient: None,
                gradient2: None,
                layer: None,
                layer2: None,
                background_clip_text: false,
                shadow: None,
                outline: None,
                clip: frame.clip,
                clips: false,
                clips_y: false,
                transform: None,
                z_index: frame.z_index,
                transformed_ancestor: false,
                containing_block: ContainingBlock::Flow,
                overflow_clip: None,
                border_left: None,
                border_right: None,
                border_top: None,
                border_bottom: None,
                background_image: None,
                background_image2: None,
                content_image: layer,
            });
        }
        return;
    }
    // A positioned inline-block is the containing block of its
    // positioned descendants; a static one leaves them to the
    // containing block of the block it stands in.
    let inner_containing = if inside.positioned() {
        Containing {
            x: box_left + border,
            y: box_top + border,
            width: (outer_width - 2.0 * border).max(0.0),
            height: None,
            owner: ContainingBlock::Flow,
        }
    } else {
        frame.containing
    };
    // The block children of the element take its content box, at
    // the width of the inline box, and give the box its height.
    let mut blocks_height = 0.0;
    if inside.has_blocks()
        && let Sink::Flow(flow) = sink
    {
        let content = ContentRect {
            x: box_left + across,
            y: box_top + down,
            width: inner_width,
            height: declared_height,
        };
        blocks_height = crate::layout_children(
            document,
            inside.node(),
            styles,
            content,
            false,
            inner_containing,
            flow,
        );
    }
    let inner = inside.lines(fonts);
    let clip = if inside.clips() {
        Some(meet_clip(
            frame.clip,
            [
                box_left + border,
                box_top + border,
                box_left + outer_width - border,
                box_top + outer_height - border,
            ],
        ))
    } else {
        frame.clip
    };
    let inner_frame = Frame {
        x: box_left + across,
        y: box_top + down + blocks_height,
        width: inner_width,
        align: inside.align,
        last_align: inside.align,
        rtl: inside.rtl,
        line_height: inside.style.line_height,
        trim_start: false,
        trim_end: false,
        containing: inner_containing,
        z_index: frame.z_index,
        clip,
        obstacles: Vec::new(),
    };
    super::emit(&inner, &inner_frame, document, styles, fonts, sink);
}
