//! Painting of layout boxes into pixels.
//!
//! The painter reads a [`Layout`] from `zip-layout` and writes an image. It
//! needs no document, no cascade and no page: a box carries its geometry, its
//! background, its border, its corner radius and its gradient. That keeps the
//! paint step testable on its own.
//!
//! Composite steps that paint styles, images and a real font, and the display
//! list that orders them, arrive with later milestones. This slice paints the
//! background, the background gradient, the border and the text of each box,
//! with the corner radius of the box clipping the three box layers. The text is
//! Ahem, the test font of WPT, whose glyphs are filled squares.
//!
//! What layout fills decides what a box paints: a zero radius is square, no
//! gradient keeps the color, and a border style of `none` paints nothing. A
//! border style the painter does not draw yet, such as `double` or `inset`,
//! paints solid.

#![forbid(unsafe_code)]

mod border;
mod clip;
mod corner;
mod decor;
mod gap;
mod gradient;
mod image;
mod outline;
mod rect;
mod shadow;
mod text;
mod tile;
mod transform;

pub use image::RgbaImage;

use rect::Rect;
use zip_base::ViewportSize;
use zip_layout::Layout;

/// Paints one laid-out page into a new canvas.
///
/// The canvas is white, then takes the background of the root box over the
/// whole canvas, or the body background when the root box has none, which is
/// what CSS propagates. Each box then paints its background color, its
/// gradient, linear or radial, and its border frame, in that order, in
/// `border_width` pixels, and a translucent color blends over what is below
/// it.
///
/// A corner radius clips the background, the gradient and the border of its
/// box. A `dashed` or a `dotted` border paints its pattern along each side; a
/// solid one fills its four bands. The text runs of the page paint last, after
/// every box: Ahem, the test font, draws each glyph as a filled square. Images
/// are not painted. Returns `None` when the viewport has a zero side or the
/// buffer does not fit in memory.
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
    } else if let Some(body) = layout.body() {
        // The body background reached the canvas, so its box does not paint a
        // second time; its shadow still belongs to the page.
        paint_shadow(&mut image, &body);
    }
    if let Some(root) = layout.root() {
        // The root background reached the canvas too, so only its shadow paints.
        paint_shadow(&mut image, &root);
    }
    for child in layout.children() {
        paint_box(&mut image, child);
    }
    // Text paints over the boxes, because a box paints its background before
    // its own text and a later sibling does not overlap an earlier one. A run
    // of a transformed box moves with that box.
    let mut boxes = Vec::new();
    if let Some(body) = layout.body() {
        boxes.push(body);
    }
    boxes.extend_from_slice(layout.children());
    let runs = transform::runs(layout.text(), &boxes);
    text::paint(&mut image, &runs);
    gap::paint(&mut image, layout);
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
    // A box inside a clipping ancestor paints only the part of itself that the
    // clip keeps; a box that clips its own content is not clipped by itself.
    let frame = Rect::of_box(block).clip(block.clip);
    if frame.is_empty() {
        return;
    }
    if let Some(matrix) = block.transform {
        match transform::mapped(frame, &matrix) {
            Some(mapped) if !mapped.is_empty() => paint_layers(image, block, mapped),
            Some(_) => {}
            None => transform::paint(image, block, frame, &matrix),
        }
        return;
    }
    paint_layers(image, block, frame);
}

/// Paints the background, the gradient, the border and the outline of a box in
/// the rectangle it occupies.
fn paint_layers(image: &mut RgbaImage, block: &zip_layout::BlockBox, frame: Rect) {
    let radius = frame.radius(block.border_radius);
    // A `clip-path` keeps the layers of this box inside its polygon: the pixels
    // of the frame are saved first, and the ones the path rejects come back
    // after the box paints. A shadow or an outline that reaches past the frame
    // is not masked.
    let mask = clip::Polygon::of(block);
    let saved = mask.as_ref().map(|_| clip::save(image, frame));

    if let Some(shadow) = block.shadow {
        shadow::paint(image, frame, radius, &shadow, block.corner_shape);
    }
    if let Some(background) = visible(block.background) {
        rect::fill_shaped(image, frame, frame, background, radius, block.corner_shape);
    }
    if let Some(gradient) = block.gradient {
        // A layer repeats one tile across the area `background-clip` keeps; a
        // box with no layer paints its gradient once over the border box.
        match block.layer {
            Some(layer) => tile::paint(image, &layer, &gradient),
            None => gradient::paint(image, frame, &gradient, radius, block.corner_shape),
        }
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
    if let Some(outline) = block.outline {
        outline::paint(image, frame, &outline);
    }
    if let (Some(polygon), Some(saved)) = (&mask, saved) {
        clip::restore(image, frame, polygon, &saved);
    }
}

/// Paints only the shadow of one box, for a box whose background reached the
/// canvas and therefore does not paint itself.
fn paint_shadow(image: &mut RgbaImage, block: &zip_layout::BlockBox) {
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
