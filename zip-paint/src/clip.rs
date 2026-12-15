//! The `clip-path` mask of one box.
//!
//! Layout resolves a `clip-path` into a polygon, a circle, an ellipse or an
//! inset box in CSS pixels from the top left of the border box. The painter
//! turns it into device pixels and keeps the pixels whose centre is inside the
//! shape: the even-odd rule for a polygon, the radius for a circle, the radii
//! for an ellipse, the inner rectangle for an inset. A mask works by saving the
//! pixels of the frame before the box paints, then putting back every pixel the
//! shape rejects: the box layers then show only inside the shape, whatever each
//! layer drew.

use crate::RgbaImage;
use crate::rect::Rect;
use zip_layout::{BlockBox, Clip};

/// One mask shape in device pixels.
enum Shape {
    /// A closed path of points, in path order.
    Polygon(Vec<[f32; 2]>),
    /// A disc, centre and radius in device pixels.
    Circle { center: [f32; 2], radius: f32 },
    /// An ellipse, centre and radii in device pixels.
    Ellipse { center: [f32; 2], radii: [f32; 2] },
    /// An inner rectangle, with absolute device edges.
    Inset {
        left: f32,
        top: f32,
        right: f32,
        bottom: f32,
    },
}

/// A `clip-path` mask in device pixels.
pub(crate) struct Polygon {
    shape: Shape,
}

impl Polygon {
    /// Reads the mask of a box, or `None` when it has no readable shape.
    ///
    /// A shape point counts from the top left of the border box, so the box
    /// origin is added here. A polygon with fewer than three corners masks
    /// nothing; a circle or an ellipse with a zero side masks nothing either,
    /// and never divides by zero.
    pub(crate) fn of(block: &BlockBox) -> Option<Self> {
        let shape = match block.clip_path? {
            Clip::Polygon {
                points: path,
                count,
            } => {
                let count = count.min(path.len());
                if count < 3 {
                    return None;
                }
                let mut points = Vec::with_capacity(count);
                for point in path.iter().take(count) {
                    points.push([block.x + point[0], block.y + point[1]]);
                }
                Shape::Polygon(points)
            }
            Clip::Circle { center, radius } => Shape::Circle {
                center: [block.x + center[0], block.y + center[1]],
                radius,
            },
            Clip::Ellipse { center, radii } => Shape::Ellipse {
                center: [block.x + center[0], block.y + center[1]],
                radii,
            },
            Clip::Inset {
                left,
                top,
                right,
                bottom,
            } => Shape::Inset {
                left: block.x + left,
                top: block.y + top,
                right: block.x + block.width - right,
                bottom: block.y + block.height - bottom,
            },
        };
        Some(Self { shape })
    }

    /// Reports whether the centre of pixel `(x, y)` is inside the shape.
    fn contains(&self, x: i64, y: i64) -> bool {
        let x = x as f32 + 0.5;
        let y = y as f32 + 0.5;
        match &self.shape {
            Shape::Polygon(points) => {
                let mut inside = false;
                let mut previous = points.len() - 1;
                for current in 0..points.len() {
                    let [x0, y0] = points[previous];
                    let [x1, y1] = points[current];
                    let crosses = (y0 > y) != (y1 > y);
                    if crosses {
                        let across = x0 + (y - y0) * (x1 - x0) / (y1 - y0);
                        if x < across {
                            inside = !inside;
                        }
                    }
                    previous = current;
                }
                inside
            }
            Shape::Circle { center, radius } => {
                if *radius <= 0.0 {
                    return false;
                }
                let across = x - center[0];
                let down = y - center[1];
                across * across + down * down <= radius * radius
            }
            Shape::Ellipse { center, radii } => {
                let [across, down] = *radii;
                if across <= 0.0 || down <= 0.0 {
                    return false;
                }
                let dx = (x - center[0]) / across;
                let dy = (y - center[1]) / down;
                dx * dx + dy * dy <= 1.0
            }
            Shape::Inset {
                left,
                top,
                right,
                bottom,
            } => x >= *left && x <= *right && y >= *top && y <= *bottom,
        }
    }
}

/// Saves every pixel of `frame`, so a mask can put the outside back.
///
/// The rows of the frame are copied in order, four bytes per pixel, which is the
/// layout [`RgbaImage::pixels`] returns.
pub(crate) fn save(image: &RgbaImage, frame: Rect) -> Vec<u8> {
    let width = i64::from(image.width());
    let height = i64::from(image.height());
    let left = i64::from(frame.x).max(0);
    let top = i64::from(frame.y).max(0);
    let right = (i64::from(frame.x) + i64::from(frame.width)).min(width);
    let bottom = (i64::from(frame.y) + i64::from(frame.height)).min(height);
    if left >= right || top >= bottom {
        return Vec::new();
    }
    let mut saved = Vec::with_capacity(((right - left) * (bottom - top) * 4) as usize);
    let pixels = image.pixels();
    for row in top..bottom {
        let start = ((row * width + left) * 4) as usize;
        let end = ((row * width + right) * 4) as usize;
        let Some(line) = pixels.get(start..end) else {
            return Vec::new();
        };
        saved.extend_from_slice(line);
    }
    saved
}

/// Puts back every pixel of `frame` that the shape rejects.
///
/// `saved` comes from [`save`], which walked the same rectangle. A buffer of the
/// wrong length restores nothing, so a mask never writes a stale pixel.
pub(crate) fn restore(image: &mut RgbaImage, frame: Rect, polygon: &Polygon, saved: &[u8]) {
    let width = i64::from(image.width());
    let height = i64::from(image.height());
    let left = i64::from(frame.x).max(0);
    let top = i64::from(frame.y).max(0);
    let right = (i64::from(frame.x) + i64::from(frame.width)).min(width);
    let bottom = (i64::from(frame.y) + i64::from(frame.height)).min(height);
    let across = (right - left).max(0);
    let down = (bottom - top).max(0);
    if across * down * 4 != saved.len() as i64 {
        return;
    }
    for row in top..bottom {
        for column in left..right {
            if polygon.contains(column, row) {
                continue;
            }
            let offset = (((row - top) * across + (column - left)) * 4) as usize;
            let Some(pixel) = saved.get(offset..offset + 4) else {
                return;
            };
            let Ok(x) = u32::try_from(column) else {
                continue;
            };
            let Ok(y) = u32::try_from(row) else {
                continue;
            };
            image.set_pixel(x, y, [pixel[0], pixel[1], pixel[2], pixel[3]]);
        }
    }
}
