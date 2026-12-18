//! Readers for CSS color and gradient text.
//!
//! `zip-style` keeps the declared text of `background-color`, `border-color`
//! and `background-image`; it does not parse values. This module reads the
//! forms the paint slice needs: a hex triplet or pair with or without alpha,
//! `rgb()` and `rgba()` with numbers or percentages, `hsl()` and `hsla()`, the
//! 148 named colors, `transparent`, and a gradient with its geometry.
//!
//! A gradient is `linear-gradient` or `radial-gradient`, each with a
//! `repeating-` form. Only the first layer of a `background-image` list is
//! read: a layer that paints nothing is a fact, and a later layer would paint
//! a color the first one hides.
//!
//! The reader refuses an image layer and a `calc()` value in some forms.
//! Every reader is total: a form it does not support returns `None`, so a box
//! paints nothing rather than a wrong color.

pub(crate) mod calc;
mod gradient;
mod mix;
mod named;
mod prelude;
mod radial;
mod relative;
mod rgb;
mod stops;
mod syntax;

pub use gradient::parse_gradient;
use mix::parse_color_mix;
use named::parse_name;
use rgb::{parse_hex, parse_hsl, parse_rgb};
use syntax::function_call;

/// One color stop of a gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GradientStop {
    /// Position along the gradient line, as a fraction from 0 to 1.
    pub position: f32,
    /// Color of the stop, 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// The largest number of color stops a gradient keeps.
pub const MAX_GRADIENT_STOPS: usize = 16;

/// The color space a gradient interpolates its stops in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Space {
    /// sRGB, the default of the older tests.
    Srgb,
    /// HSL, with a hue interpolation method.
    Hsl,
    /// OKLab.
    Oklab,
    /// OKLCH, with a hue interpolation method.
    Oklch,
}

/// How a gradient travels around the hue wheel between two stops.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Hue {
    /// The shorter arc, the default.
    Shorter,
    /// The longer arc.
    Longer,
    /// The arc that turns clockwise.
    Increasing,
    /// The arc that turns counterclockwise.
    Decreasing,
}

/// The element context a gradient is read in.
#[derive(Clone, Copy, Debug)]
pub(crate) struct GradientContext {
    /// Font size of the element, in CSS pixels, for `em` and `ch`.
    pub(crate) font: f32,
    /// Line height of the element, in CSS pixels, for `lh`.
    pub(crate) line_height: f32,
    /// Computed `color` of the element, for `currentcolor`.
    pub(crate) current: Option<[u8; 4]>,
}

impl Default for GradientContext {
    fn default() -> Self {
        Self {
            font: 16.0,
            line_height: 19.2,
            current: None,
        }
    }
}

/// The ending shape of a radial gradient, in fractions of the box.
///
/// Fractions keep the geometry independent of the box size after the parse, so
/// a box that layout moves or resizes paints the same gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Radial {
    /// Centre across the box, as a fraction of its width from the left.
    pub center_x: f32,
    /// Centre down the box, as a fraction of its height from the top.
    pub center_y: f32,
    /// Horizontal radius, as a fraction of the box width.
    pub radius_x: f32,
    /// Vertical radius, as a fraction of the box height.
    pub radius_y: f32,
}

/// How a radial gradient sizes its ending shape.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RadialSize {
    /// The shape meets the farthest corner of the box, which is the default.
    FarthestCorner,
    /// The shape meets the farthest side of the box.
    FarthestSide,
    /// The shape meets the closest side of the box.
    ClosestSide,
    /// The shape meets the closest corner of the box.
    ClosestCorner,
}

impl RadialSize {
    /// Reads one size keyword, ignoring ASCII case.
    fn read(text: &str) -> Option<Self> {
        match text.to_ascii_lowercase().as_str() {
            "farthest-corner" => Some(Self::FarthestCorner),
            "farthest-side" => Some(Self::FarthestSide),
            "closest-side" => Some(Self::ClosestSide),
            "closest-corner" => Some(Self::ClosestCorner),
            _ => None,
        }
    }
}

/// A gradient in the form the reader understands.
///
/// Stops live in a fixed array so that a box stays `Copy`, which keeps the
/// geometry cheap to pass to the painter. A linear gradient uses `angle_deg`
/// and ignores the radial geometry; a radial one uses its [`Radial`] shape.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gradient {
    /// Direction of a linear gradient line, in degrees clockwise from `to top`.
    pub angle_deg: f32,
    stops: [GradientStop; MAX_GRADIENT_STOPS],
    count: usize,
    radial: Option<Radial>,
    repeating: bool,
    conic: bool,
    space: Space,
    hue: Hue,
}

impl Gradient {
    /// Builds a linear gradient from its direction and its stops, in paint
    /// order.
    ///
    /// Extra stops past [`MAX_GRADIENT_STOPS`] are dropped.
    #[must_use]
    pub fn new(angle_deg: f32, stops: &[GradientStop]) -> Self {
        Self::build(angle_deg, None, false, false, stops)
    }

    /// Builds a conic gradient from its start angle and its stops.
    ///
    /// The angle is degrees clockwise from the top, which is where a turn of
    /// the cone starts. Extra stops past [`MAX_GRADIENT_STOPS`] are dropped.
    #[must_use]
    pub fn conic(angle_deg: f32, stops: &[GradientStop]) -> Self {
        Self::build(angle_deg, None, false, true, stops)
    }

    /// Returns true when the gradient turns around its centre.
    #[must_use]
    pub fn is_conic(&self) -> bool {
        self.conic
    }

    /// Builds a radial gradient from its ending shape and its stops.
    ///
    /// Extra stops past [`MAX_GRADIENT_STOPS`] are dropped.
    #[must_use]
    pub fn radial(shape: Radial, stops: &[GradientStop]) -> Self {
        Self::build(0.0, Some(shape), false, false, stops)
    }

    /// Returns the same gradient with its stops repeated over the line or the
    /// ray, which is what a `repeating-` function asks for.
    #[must_use]
    pub fn repeating(self) -> Self {
        Self {
            repeating: true,
            ..self
        }
    }

    /// Returns the radial geometry, or `None` for a linear gradient.
    #[must_use]
    pub fn radial_geometry(&self) -> Option<Radial> {
        self.radial
    }

    /// Reports whether the stops repeat over the line or the ray.
    #[must_use]
    pub fn is_repeating(&self) -> bool {
        self.repeating
    }

    /// Returns the color stops, in paint order.
    #[must_use]
    pub fn stops(&self) -> &[GradientStop] {
        &self.stops[..self.count]
    }

    /// Returns the interpolation space: 0 sRGB, 1 HSL, 2 OKLab, 3 OKLCH.
    #[must_use]
    pub fn interpolation(&self) -> u8 {
        match self.space {
            Space::Srgb => 0,
            Space::Hsl => 1,
            Space::Oklab => 2,
            Space::Oklch => 3,
        }
    }

    /// Returns the hue method: 0 shorter, 1 longer, 2 increasing, 3 decreasing.
    #[must_use]
    pub fn hue_method(&self) -> u8 {
        match self.hue {
            Hue::Shorter => 0,
            Hue::Longer => 1,
            Hue::Increasing => 2,
            Hue::Decreasing => 3,
        }
    }

    /// Returns the gradient with its interpolation space and hue method.
    fn with_interpolation(mut self, space: Space, hue: Hue) -> Self {
        self.space = space;
        self.hue = hue;
        self
    }

    /// Builds a gradient from its geometry in one place, so the stops are
    /// copied once whatever the kind.
    fn build(
        angle_deg: f32,
        radial: Option<Radial>,
        repeating: bool,
        conic: bool,
        stops: &[GradientStop],
    ) -> Self {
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
            radial,
            repeating,
            conic,
            space: Space::Srgb,
            hue: Hue::Shorter,
        }
    }
}

/// Reads a color as 8-bit sRGB with straight alpha.
///
/// Returns `None` for an unsupported form, and `Some([0, 0, 0, 0])` for
/// `transparent`.
pub(crate) fn parse(text: &str) -> Option<[u8; 4]> {
    parse_with(text, None)
}

/// Reads a color, with `current` standing for `currentcolor`.
///
/// `current` is the computed `color` of the element that carries the property:
/// the cascade keeps declarations as written, so a `color-mix()` or a relative
/// color that names `currentcolor` is resolved here. `None` means the element
/// has no color to give, and `currentcolor` is unreadable.
pub(crate) fn parse_with(text: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("currentcolor") {
        return current;
    }
    if text.eq_ignore_ascii_case("transparent") {
        return Some([0, 0, 0, 0]);
    }
    if let Some(hex) = text.strip_prefix('#') {
        return parse_hex(hex);
    }
    if let Some((name, args)) = function_call(text) {
        if name.eq_ignore_ascii_case("rgb") || name.eq_ignore_ascii_case("rgba") {
            if starts_from(args) {
                return relative::parse("rgb", args, current);
            }
            return parse_rgb(args);
        }
        if name.eq_ignore_ascii_case("hsl") || name.eq_ignore_ascii_case("hsla") {
            if starts_from(args) {
                return relative::parse("hsl", args, current);
            }
            return parse_hsl(args);
        }
        if name.eq_ignore_ascii_case("color-mix") {
            return parse_color_mix(args, current);
        }
        if name.eq_ignore_ascii_case("hwb")
            || name.eq_ignore_ascii_case("lab")
            || name.eq_ignore_ascii_case("lch")
            || name.eq_ignore_ascii_case("oklab")
            || name.eq_ignore_ascii_case("oklch")
            || name.eq_ignore_ascii_case("color")
        {
            return relative::parse(name, args, current);
        }
        return None;
    }
    parse_name(text)
}

/// Reports whether a function argument list opens with `from `.
fn starts_from(args: &str) -> bool {
    let args = args.trim_start();
    args.len() > 5
        && args
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("from "))
}

#[cfg(test)]
mod a4_debug {
    use super::*;
    #[test]
    fn dbg() {
        let g = parse_gradient(
            "linear-gradient(to right, blue 0% 50%, green 50%)",
            100.0,
            100.0,
        );
        eprintln!("mp-linear {:?}", g.as_ref().map(|g| g.stops().to_vec()));
        let g = parse_gradient(
            "conic-gradient(from 90deg, red 0 25%, green 25% 50%, blue 50% 75%, black 75% 100%)",
            200.0,
            200.0,
        );
        eprintln!(
            "conic-angle {:?}",
            g.as_ref()
                .map(|g| (g.stops().to_vec(), g.angle_deg, g.is_conic()))
        );
        let g = parse_gradient(
            "conic-gradient(orange -50% -25%, black -25% 25%, red 25% 50%, green 50% 75%, blue 75% 125%, purple 125% 150%)",
            200.0,
            200.0,
        );
        eprintln!("conic-range {:?}", g.as_ref().map(|g| g.stops().to_vec()));
        let g = parse_gradient("linear-gradient(blue calc(2em), yellow)", 100.0, 100.0);
        eprintln!(
            "calc-em-default {:?}",
            g.as_ref().map(|g| g.stops().to_vec())
        );
    }
}
