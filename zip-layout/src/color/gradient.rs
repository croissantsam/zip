//! Readers for the `linear-gradient`, `radial-gradient` and `conic-gradient` functions.

use super::prelude::{direction, interpolation_prelude, line_length};
use super::radial::{radial_ray, radial_shape};
use super::stops::{
    conic_position, read_stops, resolve_stops, split_stop, stop_offset, stop_position,
};
use super::syntax::{function_call, image_part, split_once_keyword, top_level_parts};
use super::{Gradient, GradientContext, GradientStop, Hue, MAX_GRADIENT_STOPS, Space, parse_with};

/// Reads one gradient for a box of the given size.
///
/// The box size turns a stop position in pixels, and the shape of a radial
/// gradient, into fractions, so the painter never parses again. The first
/// layer of a list wins, because a later one stays hidden below it. Returns
/// `None` for a form this slice does not read.
#[must_use]
pub fn parse_gradient(text: &str, width: f32, height: f32) -> Option<Gradient> {
    parse_gradient_with(text, width, height, GradientContext::default())
}

/// Reads one gradient with the font, line height and color of its element.
///
/// `context` resolves `em`, `ch`, `lh` and `currentcolor` in the stops and in
/// the geometry. The first layer of a list wins, because a later one stays
/// hidden below it. Returns `None` for a form this slice does not read.
pub(crate) fn parse_gradient_with(
    text: &str,
    width: f32,
    height: f32,
    context: GradientContext,
) -> Option<Gradient> {
    let layer = first_layer(text)?;
    let (name, args) = function_call(layer)?;
    let lower = name.trim().to_ascii_lowercase();
    let repeating = lower.starts_with("repeating-");
    let kind = lower.strip_prefix("repeating-").unwrap_or(lower.as_str());
    match kind {
        "linear-gradient" => parse_linear(args, width, height, repeating, context),
        "radial-gradient" => parse_radial(args, width, height, repeating, context),
        "conic-gradient" => parse_conic(args, repeating, context),
        "image" => image_color(args, context),
        // `cross-fade()` mixes two images; with solid gradients the first one
        // already fills the box, so it stands for the whole layer.
        "cross-fade" => {
            let first = top_level_parts(args).into_iter().next()?;
            let image = image_part(first)?;
            parse_gradient_with(image, width, height, context)
        }
        // `image-set()` picks one image by resolution or type; the first one is
        // the default, so it stands for the whole layer.
        "image-set" => top_level_parts(args)
            .first()
            .and_then(|image| image_part(image))
            .and_then(|image| parse_gradient_with(image, width, height, context)),
        _ => None,
    }
}

/// Reads `image(<color>)` as a gradient of one solid color.
fn image_color(args: &str, context: GradientContext) -> Option<Gradient> {
    let color = parse_with(args.trim(), context.current)?;
    Some(Gradient::new(
        180.0,
        &[
            GradientStop {
                position: 0.0,
                color,
            },
            GradientStop {
                position: 1.0,
                color,
            },
        ],
    ))
}

/// Returns the first layer of a `background-image` list.
///
/// Only a top level comma separates layers, so the commas of a color function
/// or of a gradient stay inside their layer.
fn first_layer(text: &str) -> Option<&str> {
    top_level_parts(text).into_iter().next()
}

/// Reads a `linear-gradient` for a box of the given size.
///
/// The box size turns a stop position in pixels into a fraction of the
/// gradient line. A direction is optional: `to bottom` is the default, as CSS
/// says, and the angle is kept clockwise from `to top`.
fn parse_linear(
    args: &str,
    width: f32,
    height: f32,
    repeating: bool,
    context: GradientContext,
) -> Option<Gradient> {
    let parts = top_level_parts(args);
    let first = parts.first().copied()?;
    let (prelude, space, hue, has_in) = match interpolation_prelude(first) {
        Some((before, space, hue)) => (before, space, hue, true),
        None => (first, Space::Srgb, Hue::Shorter, false),
    };
    let (angle, first_stop) = if prelude.trim().is_empty() {
        (180.0, usize::from(has_in))
    } else if let Some(angle) = direction(prelude, width, height) {
        (angle, 1)
    } else if has_in {
        return None;
    } else {
        (180.0, 0)
    };
    if parts.len() <= first_stop {
        return None;
    }

    let line = line_length(angle, width, height);
    let mut colors = [None; MAX_GRADIENT_STOPS];
    let mut positions = [None; MAX_GRADIENT_STOPS];
    let count = read_stops(
        &parts,
        first_stop,
        &mut colors,
        &mut positions,
        context,
        |text| stop_position(text, line, context),
    )?;
    if count == 0 {
        return None;
    }
    let stops = resolve_stops(&colors[..count], &positions[..count])?;
    let gradient = Gradient::new(angle, &stops).with_interpolation(space, hue);
    Some(if repeating {
        gradient.repeating()
    } else {
        gradient
    })
}

/// Reads a `conic-gradient`.
///
/// `from <angle>` turns the start of the cone, and a stop position is a
/// fraction of the turn: a percentage, an angle or a math function. `at
/// <position>` would move the centre of the cone, which the painter keeps at
/// the centre of the box, so a gradient that names it is not read.
fn parse_conic(args: &str, repeating: bool, context: GradientContext) -> Option<Gradient> {
    let parts = top_level_parts(args);
    let first = parts.first().copied()?;
    let (prelude, space, hue, has_in) = match interpolation_prelude(first) {
        Some((before, space, hue)) => (before, space, hue, true),
        None => (first, Space::Srgb, Hue::Shorter, false),
    };
    let mut from = 0.0;
    let mut first_stop = usize::from(has_in);
    let prelude = prelude.trim();
    if !prelude.is_empty() {
        if split_once_keyword(prelude, "at").is_some() {
            return None;
        }
        if let Some((_, angle)) = split_once_keyword(prelude, "from") {
            from = direction(angle, 1.0, 1.0)?;
            first_stop = 1;
        } else if has_in {
            return None;
        }
    }
    if parts.len() <= first_stop {
        return None;
    }

    let mut colors = [None; MAX_GRADIENT_STOPS];
    let mut positions = [None; MAX_GRADIENT_STOPS];
    let count = read_stops(
        &parts,
        first_stop,
        &mut colors,
        &mut positions,
        context,
        conic_position,
    )?;
    if count == 0 {
        return None;
    }
    let stops = resolve_stops(&colors[..count], &positions[..count])?;
    let gradient = Gradient::conic(from, &stops).with_interpolation(space, hue);
    Some(if repeating {
        gradient.repeating()
    } else {
        gradient
    })
}

/// Reads a `radial-gradient` for a box of the given size.
///
/// A stop position on a radial gradient is a fraction of the ray: a percentage
/// always, and a pixel length only when the ending shape is a circle.
fn parse_radial(
    args: &str,
    width: f32,
    height: f32,
    repeating: bool,
    context: GradientContext,
) -> Option<Gradient> {
    let parts = top_level_parts(args);
    let first = parts.first().copied()?;
    let (prelude, space, hue, first_stop) = match interpolation_prelude(first) {
        Some((before, space, hue)) => (Some(before), space, hue, 1),
        None => {
            let prelude = match split_stop(first) {
                Some((color, _)) if parse_with(color, context.current).is_some() => None,
                _ => Some(first),
            };
            let stop = usize::from(prelude.is_some());
            (prelude, Space::Srgb, Hue::Shorter, stop)
        }
    };
    let shape = radial_shape(prelude.unwrap_or(""), width, height, context)?;
    let ray = radial_ray(shape, width, height);
    if parts.len() <= first_stop {
        return None;
    }

    let mut colors = [None; MAX_GRADIENT_STOPS];
    let mut positions = [None; MAX_GRADIENT_STOPS];
    let count = read_stops(
        &parts,
        first_stop,
        &mut colors,
        &mut positions,
        context,
        |text| stop_offset(text, ray, context),
    )?;
    if count == 0 {
        return None;
    }
    let stops = resolve_stops(&colors[..count], &positions[..count])?;
    let gradient = Gradient::radial(shape, &stops).with_interpolation(space, hue);
    Some(if repeating {
        gradient.repeating()
    } else {
        gradient
    })
}
