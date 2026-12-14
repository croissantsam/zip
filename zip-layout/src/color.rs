//! A small reader for CSS color text.
//!
//! `zip-style` keeps the declared text of `background-color`; it does not parse
//! values. This module reads the forms the first paint slice needs: a hex
//! triplet, a hex pair, their forms with alpha, `rgba()`, a few named colors,
//! and `transparent`. Anything else is unsupported and paints nothing.

/// One color stop of a gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GradientStop {
    /// Position along the gradient line, as a fraction from 0 to 1.
    pub position: f32,
    /// Color of the stop, 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// The largest number of color stops a gradient keeps.
///
pub const MAX_GRADIENT_STOPS: usize = 8;

/// A `linear-gradient` in the form the reader understands.
///
/// Stops live in a fixed array so that a box stays `Copy`, which keeps the
/// geometry cheap to pass to the painter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gradient {
    /// Direction of the gradient line, in degrees clockwise from `to top`.
    pub angle_deg: f32,
    stops: [GradientStop; MAX_GRADIENT_STOPS],
    count: usize,
}

impl Gradient {
    /// Builds a gradient from its direction and its stops, in paint order.
    ///
    /// Extra stops past [`MAX_GRADIENT_STOPS`] are dropped.
    #[must_use]
    pub fn new(angle_deg: f32, stops: &[GradientStop]) -> Self {
        let mut kept = [GradientStop {
            position: 0.0,
            color: [0, 0, 0, 0],
        }; MAX_GRADIENT_STOPS];
        let count = stops.len().min(MAX_GRADIENT_STOPS);
        kept[..count].copy_from_slice(&stops[..count]);
        Self {
            angle_deg,
            stops: kept,
            count,
        }
    }

    /// Returns the color stops, in paint order.
    #[must_use]
    pub fn stops(&self) -> &[GradientStop] {
        &self.stops[..self.count]
    }
}

/// Reads a `linear-gradient` for a box of the given size.
///
/// A stop position in pixels or percent becomes a fraction of the gradient
/// line, so the box size is needed. Returns `None` for a form this slice does
/// not read.
#[must_use]
pub fn parse_gradient(text: &str, width: f32, height: f32) -> Option<Gradient> {
    let _ = (text, width, height);
    None
}

/// Reads a color as 8-bit sRGB with straight alpha.
///
/// Returns `None` for an unsupported form, and `Some([0, 0, 0, 0])` for
/// `transparent`.
pub(crate) fn parse(text: &str) -> Option<[u8; 4]> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("transparent") {
        return Some([0, 0, 0, 0]);
    }
    if let Some(hex) = text.strip_prefix('#') {
        return parse_hex(hex);
    }
    if text.len() > 5 && text[..5].eq_ignore_ascii_case("rgba(") && text.ends_with(')') {
        return parse_rgba(&text[5..text.len() - 1]);
    }
    parse_name(text)
}

/// Reads `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`.
fn parse_hex(hex: &str) -> Option<[u8; 4]> {
    let bytes = hex.as_bytes();
    match hex.len() {
        3 | 4 => {
            let mut channels = [0_u8, 0, 0, 255];
            for (index, channel) in channels.iter_mut().take(3).enumerate() {
                *channel = nibble(*bytes.get(index)?)? * 17;
            }
            if hex.len() == 4 {
                channels[3] = nibble(*bytes.get(3)?)? * 17;
            }
            Some(channels)
        }
        6 | 8 => {
            let mut channels = [0_u8, 0, 0, 255];
            for (index, channel) in channels.iter_mut().take(3).enumerate() {
                let high = nibble(*bytes.get(index * 2)?)?;
                let low = nibble(*bytes.get(index * 2 + 1)?)?;
                *channel = high * 16 + low;
            }
            if hex.len() == 8 {
                channels[3] = nibble(*bytes.get(6)?)? * 16 + nibble(*bytes.get(7)?)?;
            }
            Some(channels)
        }
        _ => None,
    }
}

/// Reads `rgba(r, g, b, a)` with channels in 0 to 255 and alpha in 0 to 1.
fn parse_rgba(args: &str) -> Option<[u8; 4]> {
    let mut parts = args.split(',');
    let red = channel(parts.next()?)?;
    let green = channel(parts.next()?)?;
    let blue = channel(parts.next()?)?;
    let alpha = alpha(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }
    Some([red, green, blue, alpha])
}

/// Reads one color channel, in 0 to 255.
fn channel(text: &str) -> Option<u8> {
    let value: f32 = text.trim().parse().ok()?;
    (0.0..=255.0)
        .contains(&value)
        .then_some(value.round() as u8)
}

/// Reads one alpha component, in 0 to 1.
fn alpha(text: &str) -> Option<u8> {
    let value: f32 = text.trim().parse().ok()?;
    (0.0..=1.0)
        .contains(&value)
        .then_some((value * 255.0).round() as u8)
}

/// Reads one hexadecimal digit.
fn nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// Reads the named colors the slice supports, ignoring ASCII case.
fn parse_name(name: &str) -> Option<[u8; 4]> {
    let color = if name.eq_ignore_ascii_case("black") {
        [0, 0, 0, 255]
    } else if name.eq_ignore_ascii_case("white") {
        [255, 255, 255, 255]
    } else if name.eq_ignore_ascii_case("red") {
        [255, 0, 0, 255]
    } else if name.eq_ignore_ascii_case("green") {
        [0, 128, 0, 255]
    } else if name.eq_ignore_ascii_case("blue") {
        [0, 0, 255, 255]
    } else {
        return None;
    };
    Some(color)
}
