//! Painting of layout boxes into pixels.
//!
//! The painter reads a [`Layout`] from `zip-layout` and writes an image. It
//! needs no document, no cascade and no page: a box carries its geometry, its
//! background, its border, its corner radius and its gradient. That keeps the
//! paint step testable on its own.
//!
//! Composite steps that paint styles, text and images, and the display list
//! that orders them, arrive with later milestones. This slice paints the
//! background, the background gradient and the border of each block box, with
//! the corner radius of the box clipping all three.
//!
//! What layout fills decides what a box paints: a zero radius is square, no
//! gradient keeps the color, and a border style of `none` paints nothing. A
//! border style the painter does not draw yet, such as `double` or `inset`,
//! paints solid.

#![forbid(unsafe_code)]

mod border;
mod gradient;
mod image;
mod rect;

pub use image::RgbaImage;

use rect::Rect;
use zip_base::ViewportSize;
use zip_layout::Layout;

/// Paints one laid-out page into a new canvas.
///
/// The canvas is white, then takes the background of the root box over the
/// whole canvas, or the body background when the root box has none, which is
/// what CSS propagates. Each box then paints its background color, its
/// `linear-gradient`, and its border frame, in that order, in `border_width`
/// pixels, and a translucent color blends over what is below it.
///
/// A corner radius clips the background, the gradient and the border of its
/// box. A `dashed` or a `dotted` border paints its pattern along each side; a
/// solid one fills its four bands. Text and images are not painted. Returns
/// `None` when the viewport has a zero side or the buffer does not fit in
/// memory.
#[must_use]
pub fn paint(layout: &Layout, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), RgbaImage::WHITE)?;

    let canvas = Rect {
        x: 0,
        y: 0,
        width: image.width(),
        height: image.height(),
    };

    // CSS paints the background of the root element over the whole canvas.
    // With no root background, the body one reaches the canvas, and the body
    // box does not paint it a second time. The color and the gradient of the
    // same box propagate together.
    let root_background = visible(layout.root().and_then(|root| root.background));
    let body_background = visible(layout.body().and_then(|body| body.background));
    if let Some(background) = root_background.or(body_background) {
        rect::paint(&mut image, canvas, background);
    }
    let root_gradient = layout
        .root()
        .and_then(|root| root.gradient.map(|image| (image, root)));
    let body_gradient = layout
        .body()
        .and_then(|body| body.gradient.map(|image| (image, body)));
    if let Some((gradient, source)) = root_gradient.or(body_gradient) {
        gradient::paint_canvas(&mut image, canvas, Rect::of_box(&source), &gradient);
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

/// Paints one block box: its background, its gradient, then its border.
///
/// A transparent background paints nothing, so what is below shows through. The
/// initial value of `background-color` is transparent. The background and the
/// gradient cover the whole border box, which is what `background-clip:
/// border-box` means, and the border frame paints over them.
fn paint_box(image: &mut RgbaImage, block: &zip_layout::BlockBox) {
    let frame = Rect::of_box(block);
    if frame.is_empty() {
        return;
    }
    let radius = frame.radius(block.border_radius);

    if let Some(background) = visible(block.background) {
        rect::fill(image, frame, frame, background, radius);
    }
    if let Some(gradient) = block.gradient {
        gradient::paint(image, frame, &gradient, radius);
    }
    let Some(color) = visible(block.border_color) else {
        return;
    };
    border::paint(
        image,
        frame,
        block.border_width,
        color,
        block.border_style,
        radius,
    );
}
