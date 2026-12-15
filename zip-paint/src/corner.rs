//! Corner shapes: the pixel test of a box with `corner-shape`.
//!
//! Each corner is the square of side `radius` at the corner of the box. A
//! pixel inside that square is tested against the shape of the corner; outside
//! it, the box keeps it. `inset` is the width of a border already stripped
//! from the box: zero is the outer shape of the box, the border width is the
//! inner shape the border band leaves uncovered. The shapes follow CSS Borders
//! 4: a straight cut for `bevel`, a concave quarter circle centred on the
//! corner for `scoop`, the removed corner square for `notch`, a superellipse
//! of exponent four for `squircle`, and no corner at all for `square`.

use crate::rect::Rect;
use zip_layout::CornerShape;

/// Reports whether a pixel is inside a box with shaped corners.
pub(crate) fn inside(
    frame: Rect,
    radius: f32,
    shape: CornerShape,
    inset: f32,
    x: i64,
    y: i64,
) -> bool {
    let left = x - i64::from(frame.x);
    let top = y - i64::from(frame.y);
    let width = i64::from(frame.width);
    let height = i64::from(frame.height);
    if left < 0 || top < 0 || left >= width || top >= height {
        return false;
    }
    let across = left as f32 + 0.5;
    let down = top as f32 + 0.5;
    let width = width as f32;
    let height = height as f32;
    if inset > 0.0
        && (across < inset || down < inset || across > width - inset || down > height - inset)
    {
        return false;
    }
    if shape == CornerShape::Square {
        return true;
    }
    if radius <= 0.0 {
        return true;
    }
    let u = across.min(width - across);
    let v = down.min(height - down);
    match shape {
        CornerShape::Round | CornerShape::Squircle => {
            if u >= radius || v >= radius {
                return true;
            }
            let (a, b) = (radius - u, radius - v);
            let (a, b, limit) = if shape == CornerShape::Round {
                (a * a, b * b, radius - inset)
            } else {
                (a.powi(4), b.powi(4), radius - inset)
            };
            if shape == CornerShape::Round {
                a + b <= limit * limit
            } else {
                a + b <= limit.powi(4)
            }
        }
        CornerShape::Bevel => {
            if u >= radius || v >= radius {
                return true;
            }
            (radius - u) + (radius - v) <= radius - inset * std::f32::consts::SQRT_2
        }
        CornerShape::Scoop => {
            let limit = radius + inset;
            u * u + v * v >= limit * limit
        }
        CornerShape::Notch => !(u < radius + inset && v < radius + inset),
        CornerShape::Square => true,
    }
}
