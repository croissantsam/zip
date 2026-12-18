//! The border frame of one block box.
//!
//! The frame is painted over the background of the box, inside the border box,
//! on the four sides, in `border_width` pixels. A solid border fills its four
//! bands; a dashed or dotted border fills a pattern along each side, which
//! starts at the corner of that side so that two runs of the engine agree.
//!
//! The frame carries one width for all four sides, because layout does, and the
//! corners of the box clip it.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{BorderStyle, CornerShape};

/// Paints the border frame of a box.
///
/// A zero width, a box with no pixel, or a style of `None` paints nothing, which
/// is what a missing border means.
pub(crate) fn paint(
    image: &mut RgbaImage,
    frame: Rect,
    declared_width: f32,
    color: [u8; 4],
    style: BorderStyle,
    radius: f32,
    shape: CornerShape,
) {
    // CSS floors a border width to whole device pixels, but a positive width
    // below one pixel still paints one pixel.
    let width = if declared_width.is_finite() && declared_width > 0.0 {
        (declared_width.floor() as u32).max(1)
    } else {
        0
    };
    if width == 0 || frame.is_empty() || style == BorderStyle::None {
        return;
    }
    paint_frame(image, frame, width, color, style, radius, shape);
}

/// Paints a frame of `width` pixels inside `frame`, with square corners.
///
/// The outline uses this path: its frame lies outside the box, so the corner
/// radius of the box does not clip it.
pub(crate) fn frame(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    style: BorderStyle,
) {
    paint_frame(image, frame, width, color, style, 0.0, CornerShape::Round);
}

/// Paints the four bands of a frame, clipped by the radius of `frame`.
fn paint_frame(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    style: BorderStyle,
    radius: f32,
    shape: CornerShape,
) {
    if width == 0 || frame.is_empty() {
        return;
    }
    match style {
        BorderStyle::None => {}
        BorderStyle::Solid => solid(image, frame, width, color, radius, shape),
        BorderStyle::Dashed => pattern(image, frame, width, color, radius, shape, true),
        BorderStyle::Dotted => pattern(image, frame, width, color, radius, shape, false),
        BorderStyle::Double => double(image, frame, width, color, radius, shape),
        BorderStyle::Groove => carved(image, frame, width, color, radius, shape, true),
        BorderStyle::Ridge => carved(image, frame, width, color, radius, shape, false),
        BorderStyle::Inset => bevel(image, frame, width, color, radius, shape, true),
        BorderStyle::Outset => bevel(image, frame, width, color, radius, shape, false),
    }
}

/// Paints a `double` frame: two bands of a third of the width, a gap between.
fn double(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
) {
    let band = (width / 3).max(1);
    solid(image, frame, band, color, radius, shape);
    let gap = band;
    let inner = width.saturating_sub(2 * band);
    let edge = (2 * band).min(frame.width / 2).min(frame.height / 2);
    if inner == 0 || gap == 0 || edge == 0 {
        return;
    }
    let inside = Rect {
        x: frame.x + edge as i32,
        y: frame.y + edge as i32,
        width: frame.width.saturating_sub(2 * edge),
        height: frame.height.saturating_sub(2 * edge),
    };
    if inside.is_empty() {
        return;
    }
    solid(image, inside, inner, color, 0.0, CornerShape::Round);
}

/// Paints a `groove` or a `ridge`: two bands, one dark and one light.
///
/// A groove looks carved, so its outer band is dark on the top and the left and
/// light on the other two sides; a ridge is the same frame with the tones
/// swapped.
fn carved(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
    groove: bool,
) {
    let light = tint(color, 1.2);
    let dark = tint(color, 0.8);
    let half = (width / 2).max(1);
    let (outer, inner) = if groove {
        ((dark, light), (light, dark))
    } else {
        ((light, dark), (dark, light))
    };
    sides(image, frame, half, radius, shape, outer.0, outer.1);
    let edge = half.min(frame.width / 2).min(frame.height / 2);
    if edge == 0 {
        return;
    }
    let inside = Rect {
        x: frame.x + edge as i32,
        y: frame.y + edge as i32,
        width: frame.width.saturating_sub(2 * edge),
        height: frame.height.saturating_sub(2 * edge),
    };
    let rest = width.saturating_sub(half);
    if rest > 0 && !inside.is_empty() {
        sides(
            image,
            inside,
            rest,
            0.0,
            CornerShape::Round,
            inner.0,
            inner.1,
        );
    }
}

/// Paints an `inset` or an `outset`: one band, two tones by side.
fn bevel(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
    inset: bool,
) {
    let light = tint(color, 1.2);
    let dark = tint(color, 0.8);
    let (top_left, bottom_right) = if inset { (dark, light) } else { (light, dark) };
    sides(image, frame, width, radius, shape, top_left, bottom_right);
}

/// Fills the four bands of a frame with two colors: `top_left` for the top and
/// the left side, `bottom_right` for the bottom and the right one.
fn sides(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    radius: f32,
    shape: CornerShape,
    top_left: [u8; 4],
    bottom_right: [u8; 4],
) {
    let band = width.min(frame.height).min(frame.width);
    if band == 0 || frame.is_empty() {
        return;
    }
    let top = Rect {
        height: band,
        ..frame
    };
    let bottom = Rect {
        y: frame.y + (frame.height - band) as i32,
        height: band,
        ..frame
    };
    rect::fill_shaped(image, frame, top, top_left, radius, shape);
    rect::fill_shaped(image, frame, bottom, bottom_right, radius, shape);
    let middle = frame.height.saturating_sub(band.saturating_mul(2));
    if middle == 0 {
        return;
    }
    let left = Rect {
        x: frame.x,
        y: frame.y + band as i32,
        width: band,
        height: middle,
    };
    let right = Rect {
        x: frame.x + (frame.width - band) as i32,
        y: frame.y + band as i32,
        width: band,
        height: middle,
    };
    rect::fill_shaped(image, frame, left, top_left, radius, shape);
    rect::fill_shaped(image, frame, right, bottom_right, radius, shape);
}

/// Returns a color with each channel scaled and clamped.
fn tint(color: [u8; 4], factor: f32) -> [u8; 4] {
    let scale = |channel: u8| {
        let scaled = (f32::from(channel) * factor).clamp(0.0, 255.0).round() as u8;
        // A light tone must stay lighter than a dark channel: scaling black
        // leaves it black, so blend a share of white into that tone instead.
        if factor > 1.0 && scaled == channel && channel < 255 {
            (f32::from(channel) + 0.2 * (255.0 - f32::from(channel))).round() as u8
        } else {
            scaled
        }
    };
    [scale(color[0]), scale(color[1]), scale(color[2]), color[3]]
}

/// Paints a solid frame: the pixels of the box inside its shaped outline
/// that the inner shape of the box, stripped by the border width, leaves out.
///
/// The band follows the outline at the corners, so a bevel or a scoop corner
/// keeps its thickness the way the reference does, and a square border with no
/// radius paints the same rectangle as before.
fn solid(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
) {
    rect::paint_band(image, frame, width as f32, color, radius, shape);
}

/// The style shared by every side of a dashed or dotted frame.
#[derive(Clone, Copy)]
struct PatternStyle {
    /// The dash unit in pixels, from the border width.
    unit: u32,
    /// True for dashes, false for dots.
    dashes: bool,
    /// The straight-alpha color.
    color: [u8; 4],
    /// The corner radius that clips the frame.
    radius: f32,
    /// The corner shape that clips the frame.
    shape: CornerShape,
}

/// One side of a dashed or dotted frame to paint.
struct SideRun {
    /// The band to paint.
    area: Rect,
    /// The first pixel of the run along the band.
    start: i32,
    /// The length of the run along the band, in pixels.
    length: u32,
    /// True when the run follows the horizontal axis.
    horizontal: bool,
}

/// Paints a dashed or dotted frame.
///
/// The pattern runs along each side in units of the border width: a dash is
/// three units of paint and one of gap, a dot is one unit of paint and one of
/// gap. It starts at the first corner of its side, which keeps two renders of
/// the same box identical.
fn pattern(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
    dashes: bool,
) {
    let style = PatternStyle {
        unit: width,
        dashes,
        color,
        radius,
        shape,
    };
    let band = width.min(frame.height);
    let top = Rect {
        height: band,
        ..frame
    };
    let bottom = Rect {
        y: frame.y + (frame.height - band) as i32,
        height: band,
        ..frame
    };
    run(
        image,
        frame,
        SideRun {
            area: top,
            start: frame.x,
            length: frame.width,
            horizontal: true,
        },
        style,
    );
    run(
        image,
        frame,
        SideRun {
            area: bottom,
            start: frame.x,
            length: frame.width,
            horizontal: true,
        },
        style,
    );

    let middle = frame.height.saturating_sub(band.saturating_mul(2));
    if middle == 0 {
        return;
    }
    let side = width.min(frame.width);
    let left = Rect {
        x: frame.x,
        y: frame.y + band as i32,
        width: side,
        height: middle,
    };
    let right = Rect {
        x: frame.x + (frame.width - side) as i32,
        y: frame.y + band as i32,
        width: side,
        height: middle,
    };
    run(
        image,
        frame,
        SideRun {
            area: left,
            start: frame.y + band as i32,
            length: middle,
            horizontal: false,
        },
        style,
    );
    run(
        image,
        frame,
        SideRun {
            area: right,
            start: frame.y + band as i32,
            length: middle,
            horizontal: false,
        },
        style,
    );
}

/// Paints the pattern of one side along its length.
///
/// `area` is the band to paint, `start` and `length` are the run along that
/// band, and `horizontal` tells which axis the run follows.
fn run(image: &mut RgbaImage, frame: Rect, side: SideRun, style: PatternStyle) {
    let SideRun {
        area,
        start,
        length,
        horizontal,
    } = side;
    let unit = style.unit.max(1);
    let painted = if style.dashes {
        unit.saturating_mul(3).min(length)
    } else {
        unit.min(length)
    };
    let period = if style.dashes {
        unit.saturating_mul(4)
    } else {
        unit.saturating_mul(2)
    };
    let mut offset: u32 = 0;
    while offset < length {
        let segment = painted.min(length - offset);
        let part = if horizontal {
            Rect {
                x: start + offset as i32,
                width: segment,
                ..area
            }
        } else {
            Rect {
                y: start + offset as i32,
                height: segment,
                ..area
            }
        };
        rect::fill_shaped(image, frame, part, style.color, style.radius, style.shape);
        offset += period.max(1);
    }
}
