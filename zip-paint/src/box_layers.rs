//! The layers of one block box: its background, its border, its outline and
//! its shadow.

use super::canvas::visible;
use crate::RgbaImage;
use crate::asset;
use crate::rect::{self, Rect};
use crate::{border, clip, gradient, outline, shadow, tile, transform};
use zip_layout::BlockBox;

/// Paints one block box: its background, its gradient, then its border.
///
/// A transparent background paints nothing, so what is below shows through. The
/// initial value of `background-color` is transparent. The background and the
/// gradient cover the whole border box, which is what `background-clip:
/// border-box` means, and the border frame paints over them.
pub(super) fn paint_box(image: &mut RgbaImage, block: &BlockBox, assets: &asset::Assets<'_>) {
    // A box inside a clipping ancestor paints only the part of itself that the
    // clip keeps; a box that clips its own content is not clipped by itself.
    let bounds = Rect::of_box(block);
    let frame = bounds.clip(block.clip);
    if frame.is_empty() && block.outline.is_none() && block.shadow.is_none() {
        return;
    }
    if let Some(matrix) = block.transform {
        match transform::mapped(bounds, &matrix).map(|mapped| mapped.clip(block.clip)) {
            Some(mapped) if !mapped.is_empty() => {
                let mut scaled = *block;
                let factor = matrix.a.abs().min(matrix.d.abs());
                scaled.border_width *= factor;
                scaled.border_radius *= factor;
                scaled.clip = None;
                paint_layers(image, &scaled, mapped, assets);
            }
            Some(_) => {}
            None => transform::paint(image, block, frame, &matrix),
        }
        return;
    }
    paint_layers(image, block, frame, assets);
}

/// Paints the background, the gradient, the border and the outline of a box in
/// the rectangle it occupies.
fn paint_layers(image: &mut RgbaImage, block: &BlockBox, frame: Rect, assets: &asset::Assets<'_>) {
    let radius = frame.radius(block.border_radius);
    // A `clip-path` keeps the layers of this box inside its polygon: the pixels
    // of the frame are saved first, and the ones the path rejects come back
    // after the box paints. A shadow or an outline that reaches past the frame
    // is not masked.
    let mask = clip::Polygon::of(block);
    let mask_area = if mask.is_some() {
        clip::region(block, frame)
    } else {
        frame
    };
    let saved = mask.as_ref().map(|_| clip::save(image, mask_area));

    if let Some(shadow) = block.shadow {
        shadow::paint(image, frame, radius, &shadow, block.corner_shape);
    }
    if !block.background_clip_text {
        paint_background(image, block, frame, radius, assets);
    }
    if let Some(layer) = block.content_image {
        asset::paint(image, &layer, assets, Some(frame));
    }
    if let Some(color) = visible(block.border_color) {
        border::paint(
            image,
            frame,
            block.border_width,
            color,
            block.border_style,
            radius,
            block.corner_shape,
        );
    }
    paint_side_border(image, frame, block.border_left, true);
    paint_side_border(image, frame, block.border_right, false);
    paint_horizontal_border(image, frame, block.border_top, true);
    paint_horizontal_border(image, frame, block.border_bottom, false);
    if let Some(outline) = block.outline {
        outline::paint(image, frame, &outline);
    }
    if let (Some(polygon), Some(saved)) = (&mask, saved) {
        clip::restore(image, mask_area, polygon, &saved);
    }
}

/// Paints a horizontal side border band at the top or bottom edge of a box.
fn paint_horizontal_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    top: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.height as f32) as u32;
    if band == 0 {
        return;
    }
    let y = if top {
        frame.y
    } else {
        frame.y + (frame.height - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            y,
            height: band,
            ..frame
        },
        color,
    );
}

/// Paints a vertical side border band at the left or right edge of a box.
fn paint_side_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    left: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.width as f32) as u32;
    if band == 0 {
        return;
    }
    let x = if left {
        frame.x
    } else {
        frame.x + (frame.width - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            x,
            width: band,
            ..frame
        },
        color,
    );
}

/// Paints the background color and the gradient of a box into `frame`.
pub(super) fn paint_background(
    image: &mut RgbaImage,
    block: &BlockBox,
    frame: Rect,
    radius: f32,
    assets: &asset::Assets<'_>,
) {
    if let Some(background) = visible(block.background) {
        rect::fill_shaped(image, frame, frame, background, radius, block.corner_shape);
    }
    let bounds = Rect::of_box(block);
    if let Some(gradient) = block.gradient2 {
        match block.layer2 {
            Some(layer) => tile::paint(image, &layer, &gradient),
            None => gradient::paint_in(image, frame, bounds, &gradient, radius, block.corner_shape),
        }
    }
    if let Some(gradient) = block.gradient {
        // A layer repeats one tile across the area `background-clip` keeps; a
        // box with no layer paints its gradient once over the border box.
        match block.layer {
            Some(layer) => tile::paint(image, &layer, &gradient),
            None => gradient::paint_in(image, frame, bounds, &gradient, radius, block.corner_shape),
        }
    }
    if let Some(layer) = block.background_image2 {
        asset::paint(image, &layer, assets, Some(frame));
    }
    if let Some(layer) = block.background_image {
        asset::paint(image, &layer, assets, Some(frame));
    }
}

/// Paints only the shadow of one box, for a box whose background reached the
/// canvas and therefore does not paint itself.
pub(super) fn paint_shadow(image: &mut RgbaImage, block: &BlockBox) {
    let frame = Rect::of_box(block).clip(block.clip);
    if let Some(shadow) = block.shadow {
        shadow::paint(
            image,
            frame,
            frame.radius(block.border_radius),
            &shadow,
            block.corner_shape,
        );
    }
}
