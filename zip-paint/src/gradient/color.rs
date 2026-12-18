//! Color interpolation for gradient stops.

/// Interpolates two colors in the space and hue method of the gradient.
///
/// Space 0 is premultiplied sRGB, space 1 is premultiplied HSL with its hue
/// interpolated by the hue method. A space this slice does not compute yet
/// falls back to sRGB, never to a wrong mix.
pub(super) fn mix(from: [u8; 4], to: [u8; 4], ratio: f32, space: u8, hue_method: u8) -> [u8; 4] {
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
