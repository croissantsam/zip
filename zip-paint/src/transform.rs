//! Painting a box through a 2D transform.
//!
//! A box whose `transform` is a translation or a scale keeps a rectangle, so
//! the painter maps the rectangle and draws the box as it always does. A
//! rotation or a skew turns the box into a parallelogram, which no rectangle
//! can hold: this module walks its bounding box and paints one pixel at a time,
//! mapping the pixel back into the box, and draws the border ring and the
//! background there. There is no antialiasing, so an edge lands on the pixel
//! that holds its centre, and a rotated box may differ from a browser by one
//! pixel along its edge.
//!
//! A box with a gradient, a shadow or an outline keeps those layers only when
//! the transform is axis aligned: a rotated gradient would need a per-pixel
//! sample of the gradient in its own space, which the gradient painter of this
//! slice does not offer. A rotated box paints its border and its background
//! colour, and nothing else.
//!
//! The matrix of a box is in the coordinates of the box: a point `(u, v)` of
//! the box paints at `(frame.x + a*u + c*v + e, frame.y + b*u + d*v + f)`. Every
//! function here starts from that frame origin, so a transformed box keeps the
//! place its flow gave it.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{BlockBox, TextRun, Transform};

/// Returns the rectangle of a box after an axis-aligned transform.
///
/// `None` when the matrix rotates or skews, which needs the quad path.
pub(crate) fn mapped(frame: Rect, transform: &Transform) -> Option<Rect> {
    if transform.b.abs() > 1e-6 || transform.c.abs() > 1e-6 {
        return None;
    }
    let (left, top) = point(transform, frame, 0.0, 0.0);
    let (right, bottom) = point(transform, frame, frame.width as f32, frame.height as f32);
    let x0 = left.min(right).round() as i32;
    let y0 = top.min(bottom).round() as i32;
    let x1 = left.max(right).round() as i32;
    let y1 = top.max(bottom).round() as i32;
    Some(Rect {
        x: x0,
        y: y0,
        width: (x1 - x0).max(0) as u32,
        height: (y1 - y0).max(0) as u32,
    })
}

/// Maps one point of a box, in the coordinates of the box, to the canvas.
fn point(transform: &Transform, frame: Rect, x: f32, y: f32) -> (f32, f32) {
    (
        frame.x as f32 + transform.a * x + transform.c * y + transform.e,
        frame.y as f32 + transform.b * x + transform.d * y + transform.f,
    )
}

/// Paints the quad of a rotated or skewed box: its border ring and its
/// background colour, one pixel at a time.
pub(crate) fn paint(image: &mut RgbaImage, block: &BlockBox, frame: Rect, transform: &Transform) {
    let Some(area) = bounds(frame, transform) else {
        return;
    };
    let width = frame.width as f32;
    let height = frame.height as f32;
    let inverse = inverse(transform);
    let border = block.border_width.max(0.0).round();
    let border_color = block.border_color.filter(|color| color[3] > 0);
    let background = block.background.filter(|color| color[3] > 0);
    if border_color.is_none() && background.is_none() {
        return;
    }
    for row in 0..area.height {
        for column in 0..area.width {
            let x = f64::from(area.x) + f64::from(column);
            let y = f64::from(area.y) + f64::from(row);
            let Some((u, v)) =
                inverse.map(x + 0.5 - f64::from(frame.x), y + 0.5 - f64::from(frame.y))
            else {
                continue;
            };
            if u < 0.0 || v < 0.0 || u >= f64::from(width) || v >= f64::from(height) {
                continue;
            }
            let (Ok(px), Ok(py)) = (u32::try_from(x as i64), u32::try_from(y as i64)) else {
                continue;
            };
            let on_border = border > 0.0
                && (u < f64::from(border)
                    || v < f64::from(border)
                    || u >= f64::from(width - border)
                    || v >= f64::from(height - border));
            let color = match (on_border, border_color, background) {
                (true, Some(color), _) => color,
                (false, Some(_), Some(color)) => color,
                (false, None, Some(color)) => color,
                _ => continue,
            };
            rect::set(image, px, py, color);
        }
    }
}

/// Maps the runs of a page through the axis-aligned transform of the box that
/// holds them.
///
/// A run belongs to the innermost transformed box whose untransformed rectangle
/// holds its centre, and boxes are walked in paint order, so a nested transform
/// composes. A rotated or a skewed box leaves its text where it was: a glyph of
/// Ahem is a square, and this slice has no way to rotate one.
pub(crate) fn runs(runs: &[TextRun], boxes: &[BlockBox]) -> Vec<TextRun> {
    let mut mapped = runs.to_vec();
    for block in boxes {
        let Some(transform) = block.transform else {
            continue;
        };
        for run in &mut mapped {
            let centre_x = run.x + run.width / 2.0;
            let centre_y = run.y + run.height / 2.0;
            if centre_x < block.x
                || centre_y < block.y
                || centre_x > block.x + block.width
                || centre_y > block.y + block.height
            {
                continue;
            }
            let frame = Rect::of_box(block);
            let (left, top) = point(&transform, frame, run.x - block.x, run.y - block.y);
            let (right, bottom) = point(
                &transform,
                frame,
                run.x - block.x + run.width,
                run.y - block.y + run.height,
            );
            run.x = left.min(right);
            run.y = top.min(bottom);
            run.width = (right - left).abs();
            run.height = (bottom - top).abs();
        }
    }
    mapped
}

/// Returns the bounding box of the four mapped corners of a box.
pub(crate) fn bounds(frame: Rect, transform: &Transform) -> Option<Rect> {
    let width = frame.width as f32;
    let height = frame.height as f32;
    let corners = [
        point(transform, frame, 0.0, 0.0),
        point(transform, frame, width, 0.0),
        point(transform, frame, width, height),
        point(transform, frame, 0.0, height),
    ];
    let mut x0 = f32::INFINITY;
    let mut y0 = f32::INFINITY;
    let mut x1 = f32::NEG_INFINITY;
    let mut y1 = f32::NEG_INFINITY;
    for (x, y) in corners {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        x0 = x0.min(x);
        y0 = y0.min(y);
        x1 = x1.max(x);
        y1 = y1.max(y);
    }
    let x0 = x0.round() as i32;
    let y0 = y0.round() as i32;
    Some(Rect {
        x: x0,
        y: y0,
        width: (x1.round() as i32 - x0).max(0) as u32,
        height: (y1.round() as i32 - y0).max(0) as u32,
    })
}

/// The inverse of an affine matrix, which maps a canvas pixel back into a box.
///
/// The point given to [`Inverse::map`] is relative to the frame origin of the
/// box.
#[derive(Clone, Copy)]
struct Inverse {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
}

impl Inverse {
    /// Maps one box-relative canvas point into the space of the box.
    fn map(self, x: f64, y: f64) -> Option<(f64, f64)> {
        let dx = x - self.e;
        let dy = y - self.f;
        Some((self.a * dx + self.c * dy, self.b * dx + self.d * dy))
    }
}

/// Returns the inverse of a matrix, or `None` when it is not invertible.
fn inverse(transform: &Transform) -> Inverse {
    let (a, b, c, d) = (
        f64::from(transform.a),
        f64::from(transform.b),
        f64::from(transform.c),
        f64::from(transform.d),
    );
    let determinant = a * d - b * c;
    if !determinant.is_finite() || determinant.abs() < 1e-9 {
        // A degenerate matrix paints nothing, so the box has no pixel.
        return Inverse {
            a: 0.0,
            b: 0.0,
            c: 0.0,
            d: 0.0,
            e: f64::INFINITY,
            f: f64::INFINITY,
        };
    }
    Inverse {
        a: d / determinant,
        b: -b / determinant,
        c: -c / determinant,
        d: a / determinant,
        e: f64::from(transform.e),
        f: f64::from(transform.f),
    }
}
