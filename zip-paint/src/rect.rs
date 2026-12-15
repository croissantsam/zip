//! Rectangles, rounded corners and the source-over blend.
//!
//! A [`Rect`] is in device pixels, with the origin at the top left of the
//! canvas. A fill is either a whole box or one part of it, such as the band of
//! a border, and the corner radius of the box clips both.

use crate::RgbaImage;
use zip_layout::CornerShape;

/// A rectangle of the canvas, in device pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Rect {
    /// Left edge, in device pixels.
    pub(crate) x: i32,
    /// Top edge, in device pixels.
    pub(crate) y: i32,
    /// Width in device pixels.
    pub(crate) width: u32,
    /// Height in device pixels.
    pub(crate) height: u32,
}

impl Rect {
    /// Reads the border box of a layout box, rounded to whole pixels.
    ///
    /// A negative size counts as zero, so a box that layout gave no size paints
    /// nothing.
    pub(crate) fn of_box(block: &zip_layout::BlockBox) -> Self {
        Self {
            x: block.x.round() as i32,
            y: block.y.round() as i32,
            width: block.width.max(0.0).round() as u32,
            height: block.height.max(0.0).round() as u32,
        }
    }

    /// Intersects the rectangle with a clip rectangle from layout.
    ///
    /// The clip is `left`, `top`, `right`, `bottom` in viewport pixels. A clip
    /// that leaves nothing gives an empty rectangle, which paints nothing.
    pub(crate) fn clip(self, clip: Option<[f32; 4]>) -> Self {
        let Some([left, top, right, bottom]) = clip else {
            return self;
        };
        let x0 = self.x.max(left.round() as i32);
        let y0 = self.y.max(top.round() as i32);
        let x1 = (self.x + self.width as i32).min(right.round() as i32);
        let y1 = (self.y + self.height as i32).min(bottom.round() as i32);
        Self {
            x: x0,
            y: y0,
            width: (x1 - x0).max(0) as u32,
            height: (y1 - y0).max(0) as u32,
        }
    }

    /// Reports whether the rectangle covers no pixel.
    pub(crate) fn is_empty(self) -> bool {
        self.width == 0 || self.height == 0
    }

    /// Returns the corner radius to paint, from the declared one.
    ///
    /// A radius past half the smaller side is not paintable: two corners would
    /// overlap, so it is bounded there, which is what one `border-radius` value
    /// means. A negative or unknown radius gives square corners.
    pub(crate) fn radius(self, declared: f32) -> f32 {
        let largest = self.width.min(self.height) as f32 / 2.0;
        if declared.is_finite() {
            declared.max(0.0).min(largest)
        } else {
            0.0
        }
    }
}

/// Reports whether a pixel is inside a rectangle with rounded corners.
///
/// The corner is a quarter disc: a pixel counts when its centre is no farther
/// than `radius` from the corner centre. A pixel outside the rectangle never
/// counts, and a zero radius gives the rectangle itself.
pub(crate) fn inside(frame: Rect, radius: f32, x: i64, y: i64) -> bool {
    crate::corner::inside(frame, radius, CornerShape::Round, 0.0, x, y)
}

/// Reports whether a pixel is inside a box with the given corner shape.
pub(crate) fn inside_shaped(frame: Rect, radius: f32, shape: CornerShape, x: i64, y: i64) -> bool {
    crate::corner::inside(frame, radius, shape, 0.0, x, y)
}

/// Fills one rectangle of a box, clipped by the shaped corners of the box.
pub(crate) fn fill_shaped(
    image: &mut RgbaImage,
    frame: Rect,
    area: Rect,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
) {
    if frame.is_empty() || area.is_empty() {
        return;
    }
    if radius <= 0.0 && shape == CornerShape::Round {
        paint(image, area, color);
        return;
    }
    let image_width = i64::from(image.width());
    let image_height = i64::from(image.height());
    let left = i64::from(area.x).max(i64::from(frame.x)).max(0);
    let top = i64::from(area.y).max(i64::from(frame.y)).max(0);
    let right = (i64::from(area.x) + i64::from(area.width))
        .min(i64::from(frame.x) + i64::from(frame.width))
        .min(image_width);
    let bottom = (i64::from(area.y) + i64::from(area.height))
        .min(i64::from(frame.y) + i64::from(frame.height))
        .min(image_height);
    if left >= right || top >= bottom {
        return;
    }
    for row in top..bottom {
        for column in left..right {
            if !inside_shaped(frame, radius, shape, column, row) {
                continue;
            }
            let (Ok(x), Ok(y)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            set(image, x, y, color);
        }
    }
}

/// Paints the band of a solid border: inside the shaped box and outside its
/// inner shape, which the border width strips.
pub(crate) fn paint_band(
    image: &mut RgbaImage,
    frame: Rect,
    width: f32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
) {
    if frame.is_empty() || width <= 0.0 {
        return;
    }
    let image_width = i64::from(image.width());
    let image_height = i64::from(image.height());
    let left = i64::from(frame.x).max(0);
    let top = i64::from(frame.y).max(0);
    let right = (i64::from(frame.x) + i64::from(frame.width)).min(image_width);
    let bottom = (i64::from(frame.y) + i64::from(frame.height)).min(image_height);
    for row in top..bottom {
        for column in left..right {
            let outer = crate::corner::inside(frame, radius, shape, 0.0, column, row);
            let inner = crate::corner::inside(frame, radius, shape, width, column, row);
            if !outer || inner {
                continue;
            }
            let (Ok(x), Ok(y)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            set(image, x, y, color);
        }
    }
}

/// Fills one rectangle of a box, clipped by the rounded corners of the box.
///
/// `frame` is the whole border box and carries the radius, `area` is the part
/// to fill. A square box takes the plain [`RgbaImage::fill_rect`] path, so a
/// box without a radius paints exactly what it painted before.
pub(crate) fn fill(image: &mut RgbaImage, frame: Rect, area: Rect, color: [u8; 4], radius: f32) {
    fill_shaped(image, frame, area, color, radius, CornerShape::Round);
}

/// Paints one rectangle in one color, opaque or translucent.
///
/// The rectangle is clipped to the image, so a negative origin or a size past
/// the edge paints only the part inside it.
pub(crate) fn paint(image: &mut RgbaImage, area: Rect, color: [u8; 4]) {
    if area.is_empty() {
        return;
    }
    if color[3] == 255 {
        image.fill_rect(area.x, area.y, area.width, area.height, color);
        return;
    }
    blend_rect(image, area, color);
}

/// Paints one rectangle with a translucent color over the pixels below it.
fn blend_rect(image: &mut RgbaImage, area: Rect, source: [u8; 4]) {
    let image_width = i64::from(image.width());
    let image_height = i64::from(image.height());
    let left = i64::from(area.x).max(0);
    let top = i64::from(area.y).max(0);
    let right = (i64::from(area.x) + i64::from(area.width)).min(image_width);
    let bottom = (i64::from(area.y) + i64::from(area.height)).min(image_height);
    for row in top..bottom {
        for column in left..right {
            let (Ok(x), Ok(y)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            set(image, x, y, source);
        }
    }
}

/// Paints one pixel, blending a translucent color over the pixel below it.
pub(crate) fn set(image: &mut RgbaImage, x: u32, y: u32, color: [u8; 4]) {
    if color[3] == 255 {
        image.fill_rect(x as i32, y as i32, 1, 1, color);
        return;
    }
    let Some(under) = image.pixel(x, y) else {
        return;
    };
    let composed = blend(color, under);
    image.fill_rect(x as i32, y as i32, 1, 1, composed);
}

/// Composes one source pixel over one destination pixel.
///
/// Both sides are straight alpha. The result rounds once per channel, which
/// keeps the value within one step of the exact composition.
pub(crate) fn blend(source: [u8; 4], under: [u8; 4]) -> [u8; 4] {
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
