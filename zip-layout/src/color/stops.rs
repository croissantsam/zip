//! Readers for the stops of a gradient.

use super::calc;
use super::syntax::split_values;
use super::{GradientContext, GradientStop, MAX_GRADIENT_STOPS, parse_with};

/// Reads one stop position as a fraction of the ray.
fn stop_fraction(text: &str) -> Option<f32> {
    let number = text.trim().strip_suffix('%')?;
    let value: f32 = number.trim().parse().ok()?;
    value.is_finite().then(|| value / 100.0)
}

/// Reads one stop position: a percentage always, and a pixel length only when
/// the ray has one length in pixels.
pub(super) fn stop_offset(text: &str, ray: Option<f32>, context: GradientContext) -> Option<f32> {
    if let Some(fraction) = stop_fraction(text) {
        return Some(fraction);
    }
    let ray = ray?;
    let pixels = calc::eval_px(
        text,
        ray as f64,
        context.font as f64,
        context.line_height as f64,
    )?;
    (ray > 0.0).then_some((pixels / ray as f64) as f32)
}

/// Reads one stop position of a conic gradient, as a fraction of the turn.
pub(super) fn conic_position(text: &str) -> Option<f32> {
    calc::eval_angle(text).map(|degrees| (degrees / 360.0) as f32)
}

/// Splits one color stop into its color and the rest of its text.
///
/// The color may be a function such as `rgb(1, 2, 3)`, so the split happens
/// after the matching parenthesis of that color function, not at the first
/// space. A math function in the stop position (`lime calc(50% + 1px)`) stays
/// in the rest of the text.
pub(super) fn split_stop(text: &str) -> Option<(&str, &str)> {
    let text = text.trim();
    if let Some(open) = text.find('(') {
        let name = text.get(..open)?.trim();
        let function = name.eq_ignore_ascii_case("rgb")
            || name.eq_ignore_ascii_case("rgba")
            || name.eq_ignore_ascii_case("hsl")
            || name.eq_ignore_ascii_case("hsla")
            || name.eq_ignore_ascii_case("hwb")
            || name.eq_ignore_ascii_case("lab")
            || name.eq_ignore_ascii_case("lch")
            || name.eq_ignore_ascii_case("oklab")
            || name.eq_ignore_ascii_case("oklch")
            || name.eq_ignore_ascii_case("color")
            || name.eq_ignore_ascii_case("color-mix");
        if function && !name.contains(char::is_whitespace) {
            let mut depth = 0_usize;
            let mut close = None;
            for (index, character) in text.char_indices().skip(open) {
                match character {
                    '(' => depth += 1,
                    ')' => {
                        depth = depth.saturating_sub(1);
                        if depth == 0 {
                            close = Some(index + 1);
                            break;
                        }
                    }
                    _ => {}
                }
            }
            let close = close?;
            return Some((text.get(..close)?, text.get(close..)?.trim()));
        }
    }
    let split = text.find(char::is_whitespace).unwrap_or(text.len());
    Some((text.get(..split)?, text.get(split..)?.trim()))
}

/// Reads one stop position as a fraction of the gradient line.
pub(super) fn stop_position(text: &str, line: f32, context: GradientContext) -> Option<f32> {
    let pixels = calc::eval_px(
        text,
        line as f64,
        context.font as f64,
        context.line_height as f64,
    )?;
    Some((pixels / line.max(1.0) as f64) as f32)
}

/// Reads the stops of a gradient into the fixed arrays.
///
/// A stop with two positions takes two slots, which is what
/// `blue 0% 50%` means: the first color holds up to the second position and
/// then the next color takes over. Returns the number of slots filled.
pub(super) fn read_stops(
    parts: &[&str],
    first: usize,
    colors: &mut [Option<[u8; 4]>; MAX_GRADIENT_STOPS],
    positions: &mut [Option<f32>; MAX_GRADIENT_STOPS],
    context: GradientContext,
    offset: impl Fn(&str) -> Option<f32>,
) -> Option<usize> {
    let mut count = 0;
    for part in parts.iter().skip(first) {
        let (color_text, rest) = split_stop(part)?;
        let color = parse_with(color_text, context.current)?;
        let words = split_values(rest);
        if words.len() > 2 {
            return None;
        }
        let mut pair = [None, None];
        for (slot, text) in pair.iter_mut().zip(words) {
            *slot = Some(offset(text)?);
        }
        *colors.get_mut(count)? = Some(color);
        *positions.get_mut(count)? = pair[0];
        count += 1;
        if let Some(second) = pair[1] {
            if count == MAX_GRADIENT_STOPS {
                break;
            }
            *colors.get_mut(count)? = Some(color);
            *positions.get_mut(count)? = Some(second);
            count += 1;
        }
        if count == MAX_GRADIENT_STOPS {
            break;
        }
    }
    Some(count)
}

/// Fills the positions a stop leaves out and keeps the sequence ordered.
///
/// The first stop sits at 0 and the last at 1 when the text names no position.
/// A run of unnamed stops in between is spread evenly between its neighbours,
/// and a position never goes below the one before it.
pub(super) fn resolve_stops(
    colors: &[Option<[u8; 4]>],
    positions: &[Option<f32>],
) -> Option<Vec<GradientStop>> {
    let count = colors.len().min(positions.len());
    if count == 0 {
        return None;
    }
    let mut positions = positions.get(..count)?.to_vec();
    if let Some(first) = positions.first_mut() {
        first.get_or_insert(0.0);
    }
    if let Some(last) = positions.last_mut() {
        last.get_or_insert(1.0);
    }
    let mut index = 1;
    while index + 1 < count {
        if positions.get(index).copied().flatten().is_some() {
            index += 1;
            continue;
        }
        let start = index - 1;
        let mut end = index;
        while end + 1 < count && positions.get(end).copied().flatten().is_none() {
            end += 1;
        }
        let from = positions.get(start).copied().flatten().unwrap_or(0.0);
        let to = positions.get(end).copied().flatten().unwrap_or(1.0);
        let steps = (end - start) as f32;
        for (offset, slot) in (start + 1..end).enumerate() {
            positions[slot] = Some(from + (to - from) * (offset as f32 + 1.0) / steps);
        }
        index = end;
    }

    let mut stops = Vec::with_capacity(count);
    let mut floor = f32::NEG_INFINITY;
    for index in 0..count {
        let position = positions
            .get(index)
            .copied()
            .flatten()
            .unwrap_or(0.0)
            .max(floor);
        floor = position;
        stops.push(GradientStop {
            position,
            color: colors.get(index).copied().flatten()?,
        });
    }
    Some(stops)
}
