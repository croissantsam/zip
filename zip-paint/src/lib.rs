//! Painting of layout boxes into pixels.
//!
//! The painter reads a [`Layout`] from `zip-layout` and writes an image. It
//! needs no document, no cascade and no page: a box carries its geometry, its
//! background, its border and its gradient. That keeps the paint step testable
//! on its own.
//!
//! Composite steps that paint styles, text and images, and the display list
//! that orders them, arrive with later milestones. This slice paints the
//! background and the border of each block box.

#![forbid(unsafe_code)]

mod image;

pub use image::RgbaImage;

use zip_base::ViewportSize;
use zip_layout::Layout;

/// Paints one laid-out page into a new canvas.
///
/// The canvas is white, then takes the background of the root box over the
/// whole canvas, or the body background when the root box has none, which is
/// what CSS propagates. Each box then paints its background and its border
/// frame in `border_width` pixels, and a translucent color blends over what is
/// below it.
///
/// Every border paints solid, whatever the box says: `Dashed`, `Dotted`, a
/// corner radius and a gradient are not painted yet. Text and images are not
/// painted. Returns `None` when the viewport has a zero side or the buffer does
/// not fit in memory.
#[must_use]
pub fn paint(layout: &Layout, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), RgbaImage::WHITE)?;

    // CSS paints the background of the root element over the whole canvas.
    // With no root background, the body one reaches the canvas, and the body
    // box does not paint it a second time.
    let root_background = visible(layout.root().and_then(|root| root.background));
    let body_background = visible(layout.body().and_then(|body| body.background));
    if let Some(background) = root_background.or(body_background) {
        fill_canvas(&mut image, background);
    }
    if root_background.is_some()
        && let Some(body) = layout.body()
    {
        paint_box(&mut image, &body);
    }
    for child in layout.children() {
        paint_box(&mut image, child);
    }
    Some(image)
}

/// Returns the color when it paints something, so a transparent one is absent.
fn visible(color: Option<[u8; 4]>) -> Option<[u8; 4]> {
    color.filter(|color| color[3] > 0)
}

/// Paints one block box: its background, then its border frame.
///
/// A transparent background paints nothing, so what is below shows through.
/// The initial value of `background-color` is transparent. An opaque color
/// copies its bytes, and a translucent one blends over the pixels already
/// there, source over, in 8-bit sRGB.
///
/// The background covers the whole border box, which is what `background-clip:
/// border-box` means. The border frame then paints over it, inside the border
/// box, on the four sides, in `border_width` pixels. A box with a zero width or
/// no border color paints the background alone.
///
/// The box carries no border style yet, so every border paints solid. A dashed
/// or dotted border therefore paints as a solid frame until the painter reads
/// `border_style`.
fn paint_box(image: &mut RgbaImage, block: &zip_layout::BlockBox) {
    let x = block.x.round() as i32;
    let y = block.y.round() as i32;
    let width = block.width.max(0.0).round() as u32;
    let height = block.height.max(0.0).round() as u32;

    if let Some(background) = visible(block.background) {
        paint_rect(image, x, y, width, height, background);
    }
    let Some(color) = visible(block.border_color) else {
        return;
    };
    let border = block.border_width.round().max(0.0) as u32;
    if border == 0 || width == 0 || height == 0 {
        return;
    }

    // The top and bottom bands span the whole box, the left and right bands
    // fill the middle. A box thinner than two borders is fully covered.
    let band = border.min(height);
    paint_rect(image, x, y, width, band, color);
    paint_rect(image, x, y + (height - band) as i32, width, band, color);
    let middle = height.saturating_sub(band.saturating_mul(2));
    if middle > 0 {
        let side = border.min(width);
        paint_rect(image, x, y + band as i32, side, middle, color);
        paint_rect(
            image,
            x + (width - side) as i32,
            y + band as i32,
            side,
            middle,
            color,
        );
    }
}

/// Paints one rectangle in one color, opaque or translucent.
fn paint_rect(image: &mut RgbaImage, x: i32, y: i32, width: u32, height: u32, color: [u8; 4]) {
    if width == 0 || height == 0 {
        return;
    }
    if color[3] == 255 {
        image.fill_rect(x, y, width, height, color);
        return;
    }
    blend_rect(image, x, y, width, height, color);
}

/// Fills the whole canvas with one background color.
///
/// An opaque color replaces every pixel; a translucent one blends over the
/// white canvas, which is the initial background of the viewport.
fn fill_canvas(image: &mut RgbaImage, color: [u8; 4]) {
    paint_rect(image, 0, 0, image.width(), image.height(), color);
}

/// Paints one rectangle with a translucent color over the pixels below it.
///
/// The rectangle is clipped to the image, as [`RgbaImage::fill_rect`] clips, so
/// a negative origin or a size past the edge paints only the part inside it.
fn blend_rect(image: &mut RgbaImage, x: i32, y: i32, width: u32, height: u32, source: [u8; 4]) {
    let image_width = i64::from(image.width());
    let image_height = i64::from(image.height());
    let left = i64::from(x).max(0);
    let top = i64::from(y).max(0);
    let right = (i64::from(x) + i64::from(width)).min(image_width);
    let bottom = (i64::from(y) + i64::from(height)).min(image_height);
    for row in top..bottom {
        for column in left..right {
            let (Ok(px), Ok(py)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            let Some(under) = image.pixel(px, py) else {
                continue;
            };
            let composed = blend(source, under);
            image.fill_rect(column as i32, row as i32, 1, 1, composed);
        }
    }
}

/// Composes one source pixel over one destination pixel.
///
/// Both sides are straight alpha. The result rounds once per channel, which
/// keeps the value within one step of the exact composition.
fn blend(source: [u8; 4], under: [u8; 4]) -> [u8; 4] {
    let source_alpha = u32::from(source[3]);
    let under_alpha = u32::from(under[3]);
    let kept = under_alpha * (255 - source_alpha) / 255;
    let alpha = source_alpha + kept;
    if alpha == 0 {
        return [0, 0, 0, 0];
    }
    let mut composed = [0_u8; 4];
    for (index, channel) in composed.iter_mut().take(3).enumerate() {
        let value = u32::from(source[index]) * source_alpha + u32::from(under[index]) * kept;
        *channel = ((value + alpha / 2) / alpha) as u8;
    }
    composed[3] = alpha as u8;
    composed
}
