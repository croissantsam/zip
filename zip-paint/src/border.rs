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
use zip_layout::BorderStyle;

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
) {
    let width = declared_width.round().max(0.0) as u32;
    if width == 0 || frame.is_empty() || style == BorderStyle::None {
        return;
    }
    paint_frame(image, frame, width, color, style, radius);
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
    paint_frame(image, frame, width, color, style, 0.0);
}

/// Paints the four bands of a frame, clipped by the radius of `frame`.
fn paint_frame(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    style: BorderStyle,
    radius: f32,
) {
    if width == 0 || frame.is_empty() {
        return;
    }
    match style {
        BorderStyle::None => {}
        BorderStyle::Solid => solid(image, frame, width, color, radius),
        BorderStyle::Dashed => pattern(image, frame, width, color, radius, true),
        BorderStyle::Dotted => pattern(image, frame, width, color, radius, false),
        BorderStyle::Double => double(image, frame, width, color, radius),
        BorderStyle::Groove => carved(image, frame, width, color, radius, true),
        BorderStyle::Ridge => carved(image, frame, width, color, radius, false),
        BorderStyle::Inset => bevel(image, frame, width, color, radius, true),
        BorderStyle::Outset => bevel(image, frame, width, color, radius, false),
    }
}

/// Paints a `double` frame: two bands of a third of the width, a gap between.
fn double(image: &mut RgbaImage, frame: Rect, width: u32, color: [u8; 4], radius: f32) {
    let band = (width / 3).max(1);
    solid(image, frame, band, color, radius);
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
    solid(image, inside, inner, color, 0.0);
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
    sides(image, frame, half, radius, outer.0, outer.1);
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
        sides(image, inside, rest, 0.0, inner.0, inner.1);
    }
}

/// Paints an `inset` or an `outset`: one band, two tones by side.
fn bevel(image: &mut RgbaImage, frame: Rect, width: u32, color: [u8; 4], radius: f32, inset: bool) {
    let light = tint(color, 1.2);
    let dark = tint(color, 0.8);
    let (top_left, bottom_right) = if inset { (dark, light) } else { (light, dark) };
    sides(image, frame, width, radius, top_left, bottom_right);
}

/// Fills the four bands of a frame with two colors: `top_left` for the top and
/// the left side, `bottom_right` for the bottom and the right one.
fn sides(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    radius: f32,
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
    rect::fill(image, frame, top, top_left, radius);
    rect::fill(image, frame, bottom, bottom_right, radius);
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
    rect::fill(image, frame, left, top_left, radius);
    rect::fill(image, frame, right, bottom_right, radius);
}

/// Returns a color with each channel scaled and clamped.
fn tint(color: [u8; 4], factor: f32) -> [u8; 4] {
    let scale = |channel: u8| (f32::from(channel) * factor).clamp(0.0, 255.0).round() as u8;
    [scale(color[0]), scale(color[1]), scale(color[2]), color[3]]
}

/// Paints a solid frame: four bands that meet at the corners.
///
/// The top and bottom bands span the whole box, the left and right bands fill
/// the middle. A box thinner than two borders is fully covered.
fn solid(image: &mut RgbaImage, frame: Rect, width: u32, color: [u8; 4], radius: f32) {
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
    rect::fill(image, frame, top, color, radius);
    rect::fill(image, frame, bottom, color, radius);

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
    rect::fill(image, frame, left, color, radius);
    rect::fill(image, frame, right, color, radius);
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
    dashes: bool,
) {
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
        top,
        frame.x,
        frame.width,
        true,
        width,
        dashes,
        color,
        radius,
    );
    run(
        image,
        frame,
        bottom,
        frame.x,
        frame.width,
        true,
        width,
        dashes,
        color,
        radius,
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
        left,
        frame.y + band as i32,
        middle,
        false,
        width,
        dashes,
        color,
        radius,
    );
    run(
        image,
        frame,
        right,
        frame.y + band as i32,
        middle,
        false,
        width,
        dashes,
        color,
        radius,
    );
}

/// Paints the pattern of one side along its length.
///
/// `area` is the band to paint, `start` and `length` are the run along that
/// band, and `horizontal` tells which axis the run follows.
#[allow(clippy::too_many_arguments)]
fn run(
    image: &mut RgbaImage,
    frame: Rect,
    area: Rect,
    start: i32,
    length: u32,
    horizontal: bool,
    unit: u32,
    dashes: bool,
    color: [u8; 4],
    radius: f32,
) {
    let unit = unit.max(1);
    let painted = if dashes {
        unit.saturating_mul(3).min(length)
    } else {
        unit.min(length)
    };
    let period = if dashes {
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
        rect::fill(image, frame, part, color, radius);
        offset += period.max(1);
    }
}
