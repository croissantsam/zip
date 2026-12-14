//! The background gradient of one box, and of the canvas it propagates to.
//!
//! A gradient is painted over the background color of its box, inside the
//! border box, before the border frame. The geometry and the color stops come
//! from layout, which reads them; this module only turns them into pixels.
//!
//! A linear gradient follows a line through the center of the box, and a radial
//! one a ray from its center to its ending shape. A stop position is a fraction
//! of that line or ray. A repeating gradient wraps the position into the span
//! of its stops, so the pattern covers the whole box.
//!
//! Colors interpolate in premultiplied sRGB, which is what CSS asks for: a
//! fully transparent stop never darkens the color next to it.
//!
//! CSS also propagates the background of the root, or of the body when the root
//! has none, to the whole canvas. The propagated gradient keeps the geometry of
//! the box it comes from and covers the canvas, without the corner radius of
//! that box. A box smaller than the viewport does not repeat its image yet,
//! which a background repeat rule will need.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::Gradient;

/// Paints the gradient of a box over its background, inside its border box.
///
/// No stop paints nothing, so a box with no gradient keeps its background, and
/// one stop paints that color, as a gradient with two equal stops does.
pub(crate) fn paint(image: &mut RgbaImage, frame: Rect, gradient: &Gradient, radius: f32) {
    let stops = gradient.stops();
    match stops {
        [] => {}
        [only] => rect::fill(image, frame, frame, only.color, radius),
        _ => raster(image, frame, frame, gradient, radius),
    }
}

/// Paints the gradient of the root or body background over the whole canvas.
///
/// `line` is the box that declares the gradient: it gives the geometry of the
/// line or the ray. `area` is what to cover, which is the canvas.
pub(crate) fn paint_canvas(image: &mut RgbaImage, area: Rect, line: Rect, gradient: &Gradient) {
    let stops = gradient.stops();
    match stops {
        [] => {}
        [only] => rect::paint(image, area, only.color),
        _ => raster(image, area, line, gradient, 0.0),
    }
}

/// Paints one gradient, linear or radial, pixel by pixel.
///
/// `area` is the region to cover and `line` the box whose geometry the stops
/// follow. A positive `radius` clips the result to the rounded corners of
/// `line`, which is what a box with a corner radius needs.
fn raster(image: &mut RgbaImage, area: Rect, line: Rect, gradient: &Gradient, radius: f32) {
    if gradient.radial_geometry().is_some() {
        radial(image, area, line, gradient, radius);
    } else {
        linear(image, area, line, gradient, radius);
    }
}

/// Paints a linear gradient along its line, through the center of the box.
fn linear(image: &mut RgbaImage, area: Rect, line: Rect, gradient: &Gradient, radius: f32) {
    if just a placeholder {}
}
