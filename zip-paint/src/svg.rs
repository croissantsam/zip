//! Painting of root SVG documents.
//!
//! The painter fills each subpath with the nonzero winding rule and strokes it
//! with flat caps, at pixel-centre sampling. A shape carries geometry already
//! in viewport pixels and colors with straight alpha, so the painter needs no
//! document and no style.

use crate::RgbaImage;
use crate::rect::blend;
use zip_layout::SvgShape;

/// Paints every SVG shape onto the canvas, in the order given.
pub(crate) fn paint(image: &mut RgbaImage, shapes: &[SvgShape]) {
    for shape in shapes {
        if let Some(color) = shape.fill.filter(|color| color[3] > 0) {
            fill(image, &shape.subpaths, color);
        }
        if let Some(stroke) = shape.stroke.filter(|color| color[3] > 0)
            && shape.stroke_width > 0.0
        {
            stroke_path(image, &shape.subpaths, stroke, shape.stroke_width);
        }
    }
}

/// Fills all subpaths of one shape with the nonzero winding rule.
fn fill(image: &mut RgbaImage, subpaths: &[Vec<[f32; 2]>], color: [u8; 4]) {
    let mut bounds: Option<(f32, f32, f32, f32)> = None;
    for point in subpaths.iter().flatten() {
        bounds = Some(match bounds {
            None => (point[0], point[1], point[0], point[1]),
            Some((min_x, min_y, max_x, max_y)) => (
                min_x.min(point[0]),
                min_y.min(point[1]),
                max_x.max(point[0]),
                max_y.max(point[1]),
            ),
        });
    }
    let Some((min_x, min_y, max_x, max_y)) = bounds else {
        return;
    };
    let left = (min_x.floor() as i64).clamp(0, i64::from(image.width()) - 1) as u32;
    let top = (min_y.floor() as i64).clamp(0, i64::from(image.height()) - 1) as u32;
    let right = (max_x.ceil() as i64).clamp(0, i64::from(image.width())) as u32;
    let bottom = (max_y.ceil() as i64).clamp(0, i64::from(image.height())) as u32;
    for y in top..bottom {
        let sample_y = y as f32 + 0.5;
        for x in left..right {
            let sample_x = x as f32 + 0.5;
            if inside(subpaths, sample_x, sample_y)
                && let Some(under) = image.pixel(x, y)
            {
                let result = blend(color, under);
                image.set_pixel(x, y, result);
            }
        }
    }
}

/// Reports whether a point lies inside the subpaths with the nonzero rule.
fn inside(subpaths: &[Vec<[f32; 2]>], x: f32, y: f32) -> bool {
    let mut winding = 0i32;
    for subpath in subpaths {
        if subpath.len() < 2 {
            continue;
        }
        for index in 0..subpath.len() {
            let from = subpath[index];
            let to = subpath[(index + 1) % subpath.len()];
            let cross = (to[0] - from[0]) * (y - from[1]) - (x - from[0]) * (to[1] - from[1]);
            if from[1] <= y {
                if to[1] > y && cross > 0.0 {
                    winding += 1;
                }
            } else if to[1] <= y && cross < 0.0 {
                winding -= 1;
            }
        }
    }
    winding != 0
}

/// Strokes each segment of each subpath as a quad of the stroke width.
fn stroke_path(image: &mut RgbaImage, subpaths: &[Vec<[f32; 2]>], color: [u8; 4], width: f32) {
    let half = width / 2.0;
    for subpath in subpaths {
        if subpath.len() < 2 {
            continue;
        }
        for pair in subpath.windows(2) {
            let from = pair[0];
            let to = pair[1];
            let dx = to[0] - from[0];
            let dy = to[1] - from[1];
            let length = (dx * dx + dy * dy).sqrt();
            if length <= f32::EPSILON {
                continue;
            }
            let nx = -dy / length * half;
            let ny = dx / length * half;
            let quad = vec![
                [from[0] + nx, from[1] + ny],
                [to[0] + nx, to[1] + ny],
                [to[0] - nx, to[1] - ny],
                [from[0] - nx, from[1] - ny],
                [from[0] + nx, from[1] + ny],
            ];
            fill(image, &[quad], color);
        }
    }
}
