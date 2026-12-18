//! Reader for `color-mix()`.

use super::parse_with;
use super::syntax::top_level_parts;

/// Reads `color-mix(in srgb, color [p%], color [p%])` as 8-bit sRGB.
///
/// Only the `srgb` space is read. A missing percentage takes the rest of 100%,
/// a total over 100% scales both weights down, and a total below 100% keeps
/// the weights and scales the alpha, as CSS Color 5 says. Neither color can be
/// `currentcolor`: a color function is read without its element.
pub(super) fn parse_color_mix(args: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    let parts = top_level_parts(args);
    if parts.len() != 3 {
        return None;
    }
    let space: Vec<&str> = parts[0].split_whitespace().collect();
    if space.len() != 2
        || !space[0].eq_ignore_ascii_case("in")
        || !space[1].eq_ignore_ascii_case("srgb")
    {
        return None;
    }
    let (first, first_percent) = mix_part(parts[1], current)?;
    let (second, second_percent) = mix_part(parts[2], current)?;
    let (mut first_weight, mut second_weight) = match (first_percent, second_percent) {
        (None, None) => (50.0, 50.0),
        (Some(weight), None) => (weight, 100.0 - weight),
        (None, Some(weight)) => (100.0 - weight, weight),
        (Some(one), Some(two)) => (one, two),
    };
    if first_weight < 0.0 || second_weight < 0.0 {
        return None;
    }
    let total = first_weight + second_weight;
    if total <= 0.0 {
        return None;
    }
    let alpha_scale = if total < 100.0 { total / 100.0 } else { 1.0 };
    first_weight /= total;
    second_weight /= total;
    let first_alpha = f32::from(first[3]) / 255.0;
    let second_alpha = f32::from(second[3]) / 255.0;
    let alpha = first_weight * first_alpha + second_weight * second_alpha;
    if alpha <= 0.0 {
        return Some([0, 0, 0, 0]);
    }
    let mut mixed = [0_u8, 0, 0, 0];
    for index in 0..3 {
        let value = (first_weight * first_alpha * f32::from(first[index])
            + second_weight * second_alpha * f32::from(second[index]))
            / alpha;
        mixed[index] = value.round().clamp(0.0, 255.0) as u8;
    }
    mixed[3] = (alpha * alpha_scale * 255.0).round().clamp(0.0, 255.0) as u8;
    Some(mixed)
}

/// Splits one part of a `color-mix()`: a color and an optional percentage.
fn mix_part(text: &str, current: Option<[u8; 4]>) -> Option<([u8; 4], Option<f32>)> {
    let text = text.trim();
    let (color_text, percent) = match text.rsplit_once(char::is_whitespace) {
        Some((head, tail)) if tail.ends_with('%') => {
            let value: f32 = tail.trim_end_matches('%').trim().parse().ok()?;
            (head.trim(), Some(value))
        }
        _ => (text, None),
    };
    if percent.is_some_and(|value| !(0.0..=100.0).contains(&value)) {
        return None;
    }
    Some((parse_with(color_text, current)?, percent))
}
