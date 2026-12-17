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
use zip_layout::{CornerShape, Gradient};

/// Paints a gradient over `area` with the geometry of the unclipped box `line`.
///
/// No stop paints nothing, so a box with no gradient keeps its background, and
/// one stop paints that color, as a gradient with two equal stops does.
pub(crate) fn paint_in(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    let stops = gradient.stops();
    match stops {
        [] => {}
        [only] => rect::fill_shaped(image, area, area, only.color, radius, shape),
        _ => raster(image, area, line, gradient, radius, shape),
    }
}

/// Paints a gradient over `area`, with the geometry of the `tile` it belongs
/// to, so a tile that a clip cuts keeps its place in the gradient.
pub(crate) fn paint_tile(image: &mut RgbaImage, area: Rect, tile: Rect, gradient: &Gradient) {
    if area.is_empty() || tile.is_empty() {
        return;
    }
    match gradient.stops() {
        [] => {}
        [only] => rect::fill(image, area, area, only.color, 0.0),
        _ => raster(image, area, tile, gradient, 0.0, CornerShape::Round),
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
        _ => raster(image, area, line, gradient, 0.0, CornerShape::Round),
    }
}

/// Paints one gradient, linear or radial, pixel by pixel.
///
/// `area` is the region to cover and `line` the box whose geometry the stops
/// follow. A positive `radius` clips the result to the rounded corners of
/// `line`, which is what a box with a corner radius needs.
fn raster(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    if gradient.is_conic() {
        conic(image, area, line, gradient, radius, shape);
    } else if gradient.radial_geometry().is_some() {
        radial(image, area, line, gradient, radius, shape);
    } else {
        linear(image, area, line, gradient, radius, shape);
    }
}

/// Paints a conic gradient around the centre of its box.
///
/// A position turns clockwise from the top of the box, and `angle_deg` moves
/// the start of the cone the same way. The centre pixel takes the start of the
/// cone, because it has no direction of its own.
fn conic(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    let width = line.width as f32;
    let height = line.height as f32;
    if width.is_nan() || height.is_nan() || width <= 0.0 || height <= 0.0 {
        return;
    }
    let center_x = line.x as f32 + width / 2.0;
    let center_y = line.y as f32 + height / 2.0;
    // `from <angle>` turns the cone clockwise, so a screen angle meets the
    // stop at `turn - from`, not at `turn + from`.
    let start = -gradient.angle_deg / 360.0;
    paint_area(image, area, line, radius, shape, |x, y| {
        let across = x as f32 + 0.5 - center_x;
        let down = y as f32 + 0.5 - center_y;
        if across == 0.0 && down == 0.0 {
            return sample(gradient, start.rem_euclid(1.0));
        }
        let turn = across.atan2(-down) / std::f32::consts::TAU;
        sample(gradient, (turn + start).rem_euclid(1.0))
    });
}

/// Paints a linear gradient along its line, through the center of the box.
fn linear(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    let width = line.width as f32;
    let height = line.height as f32;
    let radians = f64::from(gradient.angle_deg).to_radians();
    let (sin, cos) = radians.sin_cos();
    // The angle grows clockwise from `to top`, and the image grows downwards.
    let across = sin as f32;
    let down = -cos as f32;
    let length = width * across.abs() + height * down.abs();
    if length.is_nan() || length <= 0.0 {
        return;
    }
    let center_x = line.x as f32 + width / 2.0;
    let center_y = line.y as f32 + height / 2.0;

    paint_area(image, area, line, radius, shape, |x, y| {
        let pixel_x = x as f32 + 0.5;
        let pixel_y = y as f32 + 0.5;
        let offset = (pixel_x - center_x) * across + (pixel_y - center_y) * down;
        sample(gradient, 0.5 + offset / length)
    });
}

/// Paints a radial gradient from the center of its box to its ending shape.
///
/// The distance is normalized by the radius of each axis, so a circle in device
/// pixels and an ellipse that keeps the aspect of the box both give a distance
/// of 1 on their ending shape.
fn radial(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    let Some(geometry) = gradient.radial_geometry() else {
        return;
    };
    let width = line.width as f32;
    let height = line.height as f32;
    let center_x = line.x as f32 + geometry.center_x * width;
    let center_y = line.y as f32 + geometry.center_y * height;
    let radius_x = geometry.radius_x * width;
    let radius_y = geometry.radius_y * height;
    if radius_x.is_nan() || radius_y.is_nan() || radius_x <= 0.0 || radius_y <= 0.0 {
        return;
    }

    paint_area(image, area, line, radius, shape, |x, y| {
        let across = (x as f32 + 0.5 - center_x) / radius_x;
        let down = (y as f32 + 0.5 - center_y) / radius_y;
        sample(gradient, across.hypot(down))
    });
}

/// Paints every pixel of `area` that the rounded corners of `line` keep.
#[allow(clippy::too_many_arguments)]
fn paint_area(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    radius: f32,
    shape: CornerShape,
    color: impl Fn(i64, i64) -> [u8; 4],
) {
    for row in 0..area.height {
        for column in 0..area.width {
            let x = i64::from(area.x) + i64::from(column);
            let y = i64::from(area.y) + i64::from(row);
            if !rect::inside(area, 0.0, x, y) {
                continue;
            }
            if radius > 0.0 && !rect::inside_shaped(line, radius, shape, x, y) {
                continue;
            }
            let (Ok(px), Ok(py)) = (u32::try_from(x), u32::try_from(y)) else {
                continue;
            };
            rect::set(image, px, py, color(x, y));
        }
    }
}

/// Returns the color of a gradient at one position, between 0 and 1.
///
/// A position outside the first and last stop takes their color. A repeating
/// gradient first moves the position back into the span of its stops, so the
/// same sequence covers the whole line or ray.
fn sample(gradient: &Gradient, position: f32) -> [u8; 4] {
    let stops = gradient.stops();
    let Some(first) = stops.first() else {
        return [0, 0, 0, 0];
    };
    let last = stops.last().copied().unwrap_or(*first);
    let mut position = if position.is_finite() { position } else { 0.0 };
    if gradient.is_repeating() {
        let span = last.position - first.position;
        if span.is_nan() || span <= 0.0 {
            return last.color;
        }
        position = first.position + (position - first.position).rem_euclid(span);
    } else {
        position = position.clamp(0.0, 1.0);
    }
    if position <= first.position {
        return first.color;
    }
    for pair in stops.windows(2) {
        let (from, to) = (pair[0], pair[1]);
        if position <= to.position {
            let span = to.position - from.position;
            let ratio = if span > 0.0 {
                (position - from.position) / span
            } else {
                1.0
            };
            return mix(
                from.color,
                to.color,
                ratio,
                gradient.interpolation(),
                gradient.hue_method(),
            );
        }
    }
    last.color
}

/// Interpolates two colors in the space and hue method of the gradient.
///
/// Space 0 is premultiplied sRGB, space 1 is premultiplied HSL with its hue
/// interpolated by the hue method. A space this slice does not compute yet
/// falls back to sRGB, never to a wrong mix.
fn mix(from: [u8; 4], to: [u8; 4], ratio: f32, space: u8, hue_method: u8) -> [u8; 4] {
    match space {
        1 => mix_hsl(from, to, ratio, hue_method),
        _ => mix_srgb(from, to, ratio),
    }
}

/// Interpolates two colors in premultiplied HSL, with a hue method.
///
/// The hue follows the method in degrees; saturation and lightness are
/// premultiplied by the alpha before the mix and unpremultiplied after it, as
/// CSS Color 4 asks.
fn mix_hsl(from: [u8; 4], to: [u8; 4], ratio: f32, hue_method: u8) -> [u8; 4] {
    let ratio = if ratio.is_finite() {
        ratio.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let from_alpha = f32::from(from[3]) / 255.0;
    let to_alpha = f32::from(to[3]) / 255.0;
    let alpha = from_alpha + (to_alpha - from_alpha) * ratio;
    if alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let (from_h, from_s, from_l) = rgb_to_hsl(from);
    let (to_h, to_s, to_l) = rgb_to_hsl(to);
    let hue = interpolate_hue(from_h, to_h, ratio, hue_method);
    let mixed_s = (from_s * from_alpha * (1.0 - ratio) + to_s * to_alpha * ratio) / alpha;
    let mixed_l = (from_l * from_alpha * (1.0 - ratio) + to_l * to_alpha * ratio) / alpha;
    let [red, green, blue] = hsl_to_rgb(hue, mixed_s.clamp(0.0, 1.0), mixed_l.clamp(0.0, 1.0));
    [
        red,
        green,
        blue,
        (alpha * 255.0).round().clamp(0.0, 255.0) as u8,
    ]
}

/// Returns the hue at one ratio along the method the gradient names.
///
/// Method 0 is shorter, 1 longer, 2 increasing and 3 decreasing; the two ends
/// are unwrapped as CSS Color 4 describes before the mix.
fn interpolate_hue(from: f32, to: f32, ratio: f32, hue_method: u8) -> f32 {
    let from = from.rem_euclid(360.0);
    let to = to.rem_euclid(360.0);
    let diff = to - from;
    let (from, to) = match hue_method {
        1 => {
            if diff > 0.0 && diff < 180.0 {
                (from + 360.0, to)
            } else if diff > -180.0 && diff <= 0.0 {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
        2 => {
            if to < from {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
        3 => {
            if from < to {
                (from + 360.0, to)
            } else {
                (from, to)
            }
        }
        _ => {
            if diff > 180.0 {
                (from + 360.0, to)
            } else if diff < -180.0 {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
    };
    (from + (to - from) * ratio).rem_euclid(360.0)
}

/// Converts an 8-bit sRGB color into hue, saturation and lightness.
///
/// The hue is in degrees from 0 to 360; saturation and lightness run from 0
/// to 1. A gray color has a hue of zero and a saturation of zero.
fn rgb_to_hsl(color: [u8; 4]) -> (f32, f32, f32) {
    let red = f32::from(color[0]) / 255.0;
    let green = f32::from(color[1]) / 255.0;
    let blue = f32::from(color[2]) / 255.0;
    let max = red.max(green).max(blue);
    let min = red.min(green).min(blue);
    let lightness = (max + min) / 2.0;
    let delta = max - min;
    if delta <= 1e-6 {
        return (0.0, 0.0, lightness);
    }
    let saturation = delta / (1.0 - (2.0 * lightness - 1.0).abs());
    let sector = if max == red {
        ((green - blue) / delta).rem_euclid(6.0)
    } else if max == green {
        (blue - red) / delta + 2.0
    } else {
        (red - green) / delta + 4.0
    };
    ((sector * 60.0).rem_euclid(360.0), saturation, lightness)
}

/// Converts hue, saturation and lightness into three 8-bit sRGB channels.
fn hsl_to_rgb(hue: f32, saturation: f32, lightness: f32) -> [u8; 3] {
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue.rem_euclid(360.0) / 60.0;
    let second = chroma * (1.0 - (sector.rem_euclid(2.0) - 1.0).abs());
    let (red, green, blue) = match sector as u32 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    let base = lightness - chroma / 2.0;
    let channel = |value: f32| ((value + base).clamp(0.0, 1.0) * 255.0).round() as u8;
    [channel(red), channel(green), channel(blue)]
}

/// Interpolates two colors in premultiplied sRGB.
///
/// The result is straight alpha again, rounded once per channel.
fn mix_srgb(from: [u8; 4], to: [u8; 4], ratio: f32) -> [u8; 4] {
    let ratio = if ratio.is_finite() {
        ratio.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let from_alpha = f32::from(from[3]);
    let to_alpha = f32::from(to[3]);
    let alpha = from_alpha + (to_alpha - from_alpha) * ratio;
    if alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let mut color = [0_u8; 4];
    for (index, channel) in color.iter_mut().take(3).enumerate() {
        let value = f32::from(from[index]) * from_alpha * (1.0 - ratio)
            + f32::from(to[index]) * to_alpha * ratio;
        *channel = (value / alpha).round().clamp(0.0, 255.0) as u8;
    }
    color[3] = alpha.round().clamp(0.0, 255.0) as u8;
    color
}
