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
mod relative;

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

/// Splits a prelude at `in <space> [<method> hue]`.
///
/// Returns the text before `in` and the interpolation it names, or `None` when
/// the prelude names no interpolation method.
fn interpolation_prelude(text: &str) -> Option<(&str, Space, Hue)> {
    let lower = text.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut depth = 0_usize;
    let mut found = None;
    let mut index = 0;
    while index + 2 <= bytes.len() {
        match bytes[index] {
            b'(' => depth += 1,
            b')' => depth = depth.saturating_sub(1),
            _ => {}
        }
        if depth == 0
            && bytes.get(index..index + 2) == Some(b"in")
            && (index == 0 || bytes.get(index - 1).is_some_and(u8::is_ascii_whitespace))
            && bytes.get(index + 2).is_none_or(u8::is_ascii_whitespace)
        {
            found = Some(index);
            break;
        }
        index += 1;
    }
    let at = found?;
    let before = text.get(..at)?.trim();
    let mut after = text.get(at + 2..)?.trim();
    let (space_name, rest) = split_word(after)?;
    let space = match space_name.to_ascii_lowercase().as_str() {
        "srgb" | "srgb-linear" | "display-p3" | "a98-rgb" | "prophoto-rgb" | "rec2020" | "xyz"
        | "xyz-d50" | "xyz-d65" => Space::Srgb,
        "hsl" | "hwb" => Space::Hsl,
        "oklab" | "lab" => Space::Oklab,
        "oklch" | "lch" => Space::Oklch,
        _ => return None,
    };
    after = rest.trim_start();
    let mut hue = Hue::Shorter;
    if let Some((method, tail)) = split_word(after) {
        let parsed = match method.to_ascii_lowercase().as_str() {
            "shorter" => Some(Hue::Shorter),
            "longer" => Some(Hue::Longer),
            "increasing" => Some(Hue::Increasing),
            "decreasing" => Some(Hue::Decreasing),
            _ => None,
        };
        if let Some(parsed) = parsed {
            hue = parsed;
            after = tail.trim_start();
            if let Some((word, tail)) = split_word(after) {
                if word.eq_ignore_ascii_case("hue") {
                    after = tail.trim_start();
                }
            }
        }
    }
    // The interpolation method may stand alone, before the direction
    // (`in hsl longer hue 0deg`) or after it (`to right in hsl longer hue`).
    let trailing = after.trim();
    let direction = match (before.is_empty(), trailing.is_empty()) {
        (true, true) => "",
        (false, true) => before,
        (true, false) => trailing,
        (false, false) => return None,
    };
    Some((direction, space, hue))
}

/// Splits one whitespace separated word from the front of the text.
fn split_word(text: &str) -> Option<(&str, &str)> {
    let text = text.trim_start();
    if text.is_empty() {
        return None;
    }
    let split = text.find(char::is_whitespace).unwrap_or(text.len());
    Some((text.get(..split)?, text.get(split..)?))
}

/// Returns the image of an `image-set()` argument, without its resolution or
/// its type: `linear-gradient(a, b) 2x` gives `linear-gradient(a, b)`.
fn image_part(text: &str) -> Option<&str> {
    let text = text.trim();
    let mut depth = 0_usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return text.get(..index + 1);
                }
            }
            _ => {}
        }
    }
    None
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

/// Reads one stop position of a conic gradient, as a fraction of the turn.
fn conic_position(text: &str) -> Option<f32> {
    calc::eval_angle(text).map(|degrees| (degrees / 360.0) as f32)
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

/// Reads one stop position as a fraction of the ray.
fn stop_fraction(text: &str) -> Option<f32> {
    let number = text.trim().strip_suffix('%')?;
    let value: f32 = number.trim().parse().ok()?;
    value.is_finite().then(|| value / 100.0)
}

/// Reads one stop position: a percentage always, and a pixel length only when
/// the ray has one length in pixels.
fn stop_offset(text: &str, ray: Option<f32>, context: GradientContext) -> Option<f32> {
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

/// Returns the length of the ray in pixels when the ending shape is a circle.
///
/// An ellipse has a ray of its own for each direction, so a pixel stop
/// position has no single fraction there and stays unread.
fn radial_ray(shape: Radial, width: f32, height: f32) -> Option<f32> {
    let across = shape.radius_x * width;
    let down = shape.radius_y * height;
    ((across - down).abs() <= 0.5).then_some(across)
}

/// Reads the prelude of a radial gradient: the ending shape and its centre.
///
/// The forms read are an optional `circle` or `ellipse`, an optional size
/// keyword, one pixel radius (which makes a circle), and an optional `at`
/// position in pixels, percentages or `center`. An empty prelude is the CSS
/// default: an ellipse that meets the farthest corner, centred.
fn radial_shape(text: &str, width: f32, height: f32, context: GradientContext) -> Option<Radial> {
    let (shape_text, position_text) = match split_once_keyword(text, "at") {
        Some((shape, position)) => (shape, Some(position)),
        None => (text, None),
    };
    let (center_x, center_y) = radial_center(position_text, width, height, context)?;

    let mut circle = false;
    let mut size = RadialSize::FarthestCorner;
    let mut lengths = [0.0_f32; 2];
    let mut count = 0;
    for token in split_values(shape_text) {
        if token.eq_ignore_ascii_case("circle") {
            circle = true;
        } else if token.eq_ignore_ascii_case("ellipse") {
            circle = false;
        } else if let Some(keyword) = RadialSize::read(token) {
            size = keyword;
        } else {
            if token.contains('%') {
                return None;
            }
            *lengths.get_mut(count)? =
                calc::eval_px(token, 0.0, context.font as f64, context.line_height as f64)? as f32;
            count += 1;
        }
    }

    let (radius_x, radius_y) = match (circle, count) {
        // One radius names a circle, as CSS says.
        (_, 1) => (lengths[0] / width, lengths[0] / height),
        (true, 2) => return None,
        (false, 2) => (lengths[0] / width, lengths[1] / height),
        _ => radial_radii(center_x, center_y, circle, size, width, height)?,
    };
    if !(radius_x.is_finite() && radius_y.is_finite()) || radius_x <= 0.0 || radius_y <= 0.0 {
        return None;
    }
    Some(Radial {
        center_x,
        center_y,
        radius_x,
        radius_y,
    })
}

/// Returns the radii of an ending shape, in fractions of the box.
///
/// A circle has equal radii in device pixels, so its fractions differ with the
/// aspect of the box; an ellipse keeps the aspect of the box.
fn radial_radii(
    center_x: f32,
    center_y: f32,
    circle: bool,
    size: RadialSize,
    width: f32,
    height: f32,
) -> Option<(f32, f32)> {
    let left = center_x * width;
    let top = center_y * height;
    let right = width - left;
    let bottom = height - top;
    if circle {
        let sides = [left, right, top, bottom];
        let corners = [
            left.hypot(top),
            right.hypot(top),
            left.hypot(bottom),
            right.hypot(bottom),
        ];
        let radius = match size {
            RadialSize::FarthestCorner => corners.iter().copied().fold(0.0, f32::max),
            RadialSize::FarthestSide => sides.iter().copied().fold(0.0, f32::max),
            RadialSize::ClosestSide => sides.iter().copied().fold(f32::INFINITY, f32::min),
            RadialSize::ClosestCorner => corners.iter().copied().fold(f32::INFINITY, f32::min),
        };
        return Some((radius / width, radius / height));
    }
    match size {
        RadialSize::FarthestCorner | RadialSize::ClosestCorner => {
            let corners = [
                (left / width).hypot(top / height),
                (right / width).hypot(top / height),
                (left / width).hypot(bottom / height),
                (right / width).hypot(bottom / height),
            ];
            let scale = match size {
                RadialSize::FarthestCorner => corners.iter().copied().fold(0.0, f32::max),
                _ => corners.iter().copied().fold(f32::INFINITY, f32::min),
            };
            Some((scale, scale))
        }
        RadialSize::FarthestSide => Some(((left.max(right)) / width, (top.max(bottom)) / height)),
        RadialSize::ClosestSide => Some(((left.min(right)) / width, (top.min(bottom)) / height)),
    }
}

/// Reads the centre of a radial gradient, as fractions of the box.
///
/// One value names its own axis and leaves the other at the middle, so `left`
/// is `0` across and `0.5` down. Two values may name the vertical axis first,
/// as `top left` does.
fn radial_center(
    text: Option<&str>,
    width: f32,
    height: f32,
    context: GradientContext,
) -> Option<(f32, f32)> {
    let Some(text) = text else {
        return Some((0.5, 0.5));
    };
    let values = split_values(text);
    match values.as_slice() {
        [] => None,
        [only] => {
            if is_vertical(only) {
                Some((0.5, axis_fraction(only, height, context)?))
            } else {
                Some((axis_fraction(only, width, context)?, 0.5))
            }
        }
        [first, second] => {
            if is_vertical(first) && !is_vertical(second) {
                Some((
                    axis_fraction(second, width, context)?,
                    axis_fraction(first, height, context)?,
                ))
            } else {
                Some((
                    axis_fraction(first, width, context)?,
                    axis_fraction(second, height, context)?,
                ))
            }
        }
        _ => None,
    }
}

/// Reports whether a position keyword names the vertical axis.
fn is_vertical(text: &str) -> bool {
    text.eq_ignore_ascii_case("top") || text.eq_ignore_ascii_case("bottom")
}

/// Reads one position of a radial centre: a side keyword, `center`, a
/// percentage or a pixel length along one axis.
fn axis_fraction(text: &str, length: f32, context: GradientContext) -> Option<f32> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("center") {
        return Some(0.5);
    }
    if text.eq_ignore_ascii_case("left") || text.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if text.eq_ignore_ascii_case("right") || text.eq_ignore_ascii_case("bottom") {
        return Some(1.0);
    }
    let pixels = calc::eval_px(
        text,
        length as f64,
        context.font as f64,
        context.line_height as f64,
    )?;
    let value = (pixels / length.max(1.0) as f64) as f32;
    value.is_finite().then_some(value)
}

/// Splits a value list on whitespace that is outside parentheses.
///
/// A math function such as `calc(45deg + 12.5%)` stays one token, so a stop
/// position list and a radial prelude keep their functions whole.
fn split_values(text: &str) -> Vec<&str> {
    let mut values = Vec::new();
    let mut depth = 0_usize;
    let mut start = None;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            c if c.is_whitespace() && depth == 0 => {
                if let Some(begin) = start.take() {
                    if let Some(value) = text.get(begin..index) {
                        values.push(value);
                    }
                }
                continue;
            }
            _ => {}
        }
        start.get_or_insert(index);
    }
    if let Some(begin) = start
        && let Some(value) = text.get(begin..)
    {
        values.push(value);
    }
    values
}

/// Splits a prelude at one keyword, when the keyword starts a later word.
fn split_once_keyword<'a>(text: &'a str, keyword: &str) -> Option<(&'a str, &'a str)> {
    let lower = text.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let needle = keyword.as_bytes();
    if needle.is_empty() || bytes.len() < needle.len() {
        return None;
    }
    let mut index = 0;
    while index + needle.len() <= bytes.len() {
        let window = bytes.get(index..index + needle.len())?;
        let boundary_before =
            index == 0 || bytes.get(index - 1).is_some_and(u8::is_ascii_whitespace);
        let boundary_after = bytes
            .get(index + needle.len())
            .is_none_or(u8::is_ascii_whitespace);
        if window == needle && boundary_before && boundary_after {
            let shape = text.get(..index)?.trim();
            let position = text.get(index + needle.len()..)?.trim();
            return Some((shape, position));
        }
        index += 1;
    }
    None
}

/// Returns the length of the gradient line of a box, in pixels.
///
/// The angle is clockwise from `to top`, so the direction is `(sin, -cos)` in
/// a top-left origin and the line covers the projection of the box on it.
fn line_length(angle_deg: f32, width: f32, height: f32) -> f32 {
    let radians = angle_deg.to_radians();
    let line = width.abs() * radians.sin().abs() + height.abs() * radians.cos().abs();
    line.max(1.0)
}

/// Splits an argument list on the commas that are not inside parentheses.
fn top_level_parts(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_usize;
    let mut start = 0_usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                if let Some(part) = text.get(start..index) {
                    parts.push(part.trim());
                }
                start = index + 1;
            }
            _ => {}
        }
    }
    if let Some(part) = text.get(start..) {
        parts.push(part.trim());
    }
    parts
}

/// Splits `name(args)` into the name and the argument list.
fn function_call(text: &str) -> Option<(&str, &str)> {
    let text = text.trim();
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let args = text.get(open + 1..)?.strip_suffix(')')?;
    Some((name, args))
}

/// Reads the direction of a `linear-gradient`, in degrees clockwise from
/// `to top`; `None` when the text is a color stop.
///
/// A corner keyword is perpendicular to the diagonal of the box, so its angle
/// depends on the width and height of the box, as CSS asks: for a box that is
/// wider than tall, `to bottom right` is steeper than 135 degrees.
fn direction(text: &str, width: f32, height: f32) -> Option<f32> {
    let text = text.trim();
    if text.len() > 3
        && text
            .get(..3)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("to "))
    {
        let rest = text.get(3..)?.trim();
        let side = |name: &str| {
            rest.split_ascii_whitespace()
                .any(|token| token.eq_ignore_ascii_case(name))
        };
        let diagonal = (height.max(0.0) as f64)
            .atan2(width.max(0.0) as f64)
            .to_degrees() as f32;
        return match (side("top"), side("bottom"), side("left"), side("right")) {
            (true, _, true, _) => Some((360.0 - diagonal).rem_euclid(360.0)),
            (true, _, _, true) => Some(diagonal),
            (_, true, true, _) => Some(180.0 + diagonal),
            (_, true, _, true) => Some(180.0 - diagonal),
            (true, _, _, _) => Some(0.0),
            (_, true, _, _) => Some(180.0),
            (_, _, true, _) => Some(270.0),
            (_, _, _, true) => Some(90.0),
            _ => None,
        };
    }
    calc::eval_angle(text).map(|angle| angle.rem_euclid(360.0) as f32)
}

/// Splits one color stop into its color and the rest of its text.
///
/// The color may be a function such as `rgb(1, 2, 3)`, so the split happens
/// after the matching parenthesis of that color function, not at the first
/// space. A math function in the stop position (`lime calc(50% + 1px)`) stays
/// in the rest of the text.
fn split_stop(text: &str) -> Option<(&str, &str)> {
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
fn stop_position(text: &str, line: f32, context: GradientContext) -> Option<f32> {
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
fn read_stops(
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
fn resolve_stops(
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

/// Reads `color-mix(in srgb, color [p%], color [p%])` as 8-bit sRGB.
///
/// Only the `srgb` space is read. A missing percentage takes the rest of 100%,
/// a total over 100% scales both weights down, and a total below 100% keeps
/// the weights and scales the alpha, as CSS Color 5 says. Neither color can be
/// `currentcolor`: a color function is read without its element.
fn parse_color_mix(args: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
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

/// Splits the arguments of a color function into at most four components.
///
/// Both the comma form `rgb(r, g, b, a)` and the space form `rgb(r g b / a)`
/// are read.
fn split_components(args: &str) -> Option<([&str; 4], usize)> {
    let args = args.trim();
    if args.is_empty() {
        return None;
    }
    let (main, alpha) = match args.split_once('/') {
        Some((main, alpha)) => (main, Some(alpha.trim())),
        None => (args, None),
    };
    let mut parts = [""; 4];
    let mut count = 0;
    for part in main
        .split([',', ' '])
        .filter(|part| !part.trim().is_empty())
    {
        *parts.get_mut(count)? = part.trim();
        count += 1;
    }
    if let Some(alpha) = alpha {
        *parts.get_mut(count)? = alpha;
        count += 1;
    }
    Some((parts, count))
}

/// Reads `rgb(r, g, b)` and `rgb(r g b / a)`, with numbers or percentages.
fn parse_rgb(args: &str) -> Option<[u8; 4]> {
    let (parts, count) = split_components(args)?;
    if count != 3 && count != 4 {
        return None;
    }
    let red = channel(parts[0])?;
    let green = channel(parts[1])?;
    let blue = channel(parts[2])?;
    let alpha = match count {
        4 => alpha(parts[3])?,
        _ => 255,
    };
    Some([red, green, blue, alpha])
}

/// Reads `hsl(h, s%, l%)` and `hsl(h s% l% / a)`.
fn parse_hsl(args: &str) -> Option<[u8; 4]> {
    let (parts, count) = split_components(args)?;
    if count != 3 && count != 4 {
        return None;
    }
    let hue = if parts[0].trim().eq_ignore_ascii_case("none") {
        0.0
    } else {
        hue(parts[0])?
    };
    let saturation = fraction_or_zero(parts[1])?;
    let lightness = fraction_or_zero(parts[2])?;
    let alpha = match count {
        4 => alpha(parts[3])?,
        _ => 255,
    };
    let [red, green, blue] = hsl_to_rgb(hue, saturation, lightness);
    Some([red, green, blue, alpha])
}

/// Reads one color channel, as a number in 0 to 255 or a percentage.
///
/// A value past the end of the range clamps, as CSS clamps it.
fn channel(text: &str) -> Option<u8> {
    let text = text.trim();
    let value = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f32>().ok()? * 255.0 / 100.0,
        None => text.parse::<f32>().ok()?,
    };
    value
        .is_finite()
        .then(|| value.clamp(0.0, 255.0).round() as u8)
}

/// Reads one alpha component, as a number in 0 to 1 or a percentage.
fn alpha(text: &str) -> Option<u8> {
    let value = fraction(text)?;
    Some((value * 255.0).round() as u8)
}

/// Reads a saturation or a lightness, as a fraction from 0 to 1.
fn fraction(text: &str) -> Option<f32> {
    let text = text.trim();
    let value = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f32>().ok()? / 100.0,
        None => text.parse::<f32>().ok()?,
    };
    value.is_finite().then(|| value.clamp(0.0, 1.0))
}

/// Reads a saturation or a lightness, where `none` counts as zero.
fn fraction_or_zero(text: &str) -> Option<f32> {
    if text.trim().eq_ignore_ascii_case("none") {
        return Some(0.0);
    }
    fraction(text)
}

/// Reads a hue in degrees, from `120` or `120deg`, wrapped to one turn.
fn hue(text: &str) -> Option<f32> {
    let text = text.trim();
    let number = if text.len() > 3
        && text
            .get(text.len() - 3..)
            .is_some_and(|unit| unit.eq_ignore_ascii_case("deg"))
    {
        text.get(..text.len() - 3)?
    } else {
        text
    };
    let value: f32 = number.trim().parse().ok()?;
    value.is_finite().then(|| value.rem_euclid(360.0))
}

/// Converts one hue, saturation and lightness into three 8-bit channels.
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
    [
        to_channel(red + base),
        to_channel(green + base),
        to_channel(blue + base),
    ]
}

/// Rounds one channel of a fraction from 0 to 1 into 8 bits.
fn to_channel(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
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

/// Reads a named color of CSS Color 4, ignoring ASCII case.
fn parse_name(name: &str) -> Option<[u8; 4]> {
    let lower = name.to_ascii_lowercase();
    let index = NAMED
        .binary_search_by(|(candidate, _)| candidate.cmp(&lower.as_str()))
        .ok()?;
    let (_, [red, green, blue]) = NAMED.get(index)?;
    Some([*red, *green, *blue, 255])
}

/// The 148 named colors of CSS Color 4, sorted by name.
///
/// Sorted so that a lookup is a binary search over the table, not a scan.
const NAMED: [(&str, [u8; 3]); 148] = [
    ("aliceblue", [240, 248, 255]),
    ("antiquewhite", [250, 235, 215]),
    ("aqua", [0, 255, 255]),
    ("aquamarine", [127, 255, 212]),
    ("azure", [240, 255, 255]),
    ("beige", [245, 245, 220]),
    ("bisque", [255, 228, 196]),
    ("black", [0, 0, 0]),
    ("blanchedalmond", [255, 235, 205]),
    ("blue", [0, 0, 255]),
    ("blueviolet", [138, 43, 226]),
    ("brown", [165, 42, 42]),
    ("burlywood", [222, 184, 135]),
    ("cadetblue", [95, 158, 160]),
    ("chartreuse", [127, 255, 0]),
    ("chocolate", [210, 105, 30]),
    ("coral", [255, 127, 80]),
    ("cornflowerblue", [100, 149, 237]),
    ("cornsilk", [255, 248, 220]),
    ("crimson", [220, 20, 60]),
    ("cyan", [0, 255, 255]),
    ("darkblue", [0, 0, 139]),
    ("darkcyan", [0, 139, 139]),
    ("darkgoldenrod", [184, 134, 11]),
    ("darkgray", [169, 169, 169]),
    ("darkgreen", [0, 100, 0]),
    ("darkgrey", [169, 169, 169]),
    ("darkkhaki", [189, 183, 107]),
    ("darkmagenta", [139, 0, 139]),
    ("darkolivegreen", [85, 107, 47]),
    ("darkorange", [255, 140, 0]),
    ("darkorchid", [153, 50, 204]),
    ("darkred", [139, 0, 0]),
    ("darksalmon", [233, 150, 122]),
    ("darkseagreen", [143, 188, 143]),
    ("darkslateblue", [72, 61, 139]),
    ("darkslategray", [47, 79, 79]),
    ("darkslategrey", [47, 79, 79]),
    ("darkturquoise", [0, 206, 209]),
    ("darkviolet", [148, 0, 211]),
    ("deeppink", [255, 20, 147]),
    ("deepskyblue", [0, 191, 255]),
    ("dimgray", [105, 105, 105]),
    ("dimgrey", [105, 105, 105]),
    ("dodgerblue", [30, 144, 255]),
    ("firebrick", [178, 34, 34]),
    ("floralwhite", [255, 250, 240]),
    ("forestgreen", [34, 139, 34]),
    ("fuchsia", [255, 0, 255]),
    ("gainsboro", [220, 220, 220]),
    ("ghostwhite", [248, 248, 255]),
    ("gold", [255, 215, 0]),
    ("goldenrod", [218, 165, 32]),
    ("gray", [128, 128, 128]),
    ("green", [0, 128, 0]),
    ("greenyellow", [173, 255, 47]),
    ("grey", [128, 128, 128]),
    ("honeydew", [240, 255, 240]),
    ("hotpink", [255, 105, 180]),
    ("indianred", [205, 92, 92]),
    ("indigo", [75, 0, 130]),
    ("ivory", [255, 255, 240]),
    ("khaki", [240, 230, 140]),
    ("lavender", [230, 230, 250]),
    ("lavenderblush", [255, 240, 245]),
    ("lawngreen", [124, 252, 0]),
    ("lemonchiffon", [255, 250, 205]),
    ("lightblue", [173, 216, 230]),
    ("lightcoral", [240, 128, 128]),
    ("lightcyan", [224, 255, 255]),
    ("lightgoldenrodyellow", [250, 250, 210]),
    ("lightgray", [211, 211, 211]),
    ("lightgreen", [144, 238, 144]),
    ("lightgrey", [211, 211, 211]),
    ("lightpink", [255, 182, 193]),
    ("lightsalmon", [255, 160, 122]),
    ("lightseagreen", [32, 178, 170]),
    ("lightskyblue", [135, 206, 250]),
    ("lightslategray", [119, 136, 153]),
    ("lightslategrey", [119, 136, 153]),
    ("lightsteelblue", [176, 196, 222]),
    ("lightyellow", [255, 255, 224]),
    ("lime", [0, 255, 0]),
    ("limegreen", [50, 205, 50]),
    ("linen", [250, 240, 230]),
    ("magenta", [255, 0, 255]),
    ("maroon", [128, 0, 0]),
    ("mediumaquamarine", [102, 205, 170]),
    ("mediumblue", [0, 0, 205]),
    ("mediumorchid", [186, 85, 211]),
    ("mediumpurple", [147, 112, 219]),
    ("mediumseagreen", [60, 179, 113]),
    ("mediumslateblue", [123, 104, 238]),
    ("mediumspringgreen", [0, 250, 154]),
    ("mediumturquoise", [72, 209, 204]),
    ("mediumvioletred", [199, 21, 133]),
    ("midnightblue", [25, 25, 112]),
    ("mintcream", [245, 255, 250]),
    ("mistyrose", [255, 228, 225]),
    ("moccasin", [255, 228, 181]),
    ("navajowhite", [255, 222, 173]),
    ("navy", [0, 0, 128]),
    ("oldlace", [253, 245, 230]),
    ("olive", [128, 128, 0]),
    ("olivedrab", [107, 142, 35]),
    ("orange", [255, 165, 0]),
    ("orangered", [255, 69, 0]),
    ("orchid", [218, 112, 214]),
    ("palegoldenrod", [238, 232, 170]),
    ("palegreen", [152, 251, 152]),
    ("paleturquoise", [175, 238, 238]),
    ("palevioletred", [219, 112, 147]),
    ("papayawhip", [255, 239, 213]),
    ("peachpuff", [255, 218, 185]),
    ("peru", [205, 133, 63]),
    ("pink", [255, 192, 203]),
    ("plum", [221, 160, 221]),
    ("powderblue", [176, 224, 230]),
    ("purple", [128, 0, 128]),
    ("rebeccapurple", [102, 51, 153]),
    ("red", [255, 0, 0]),
    ("rosybrown", [188, 143, 143]),
    ("royalblue", [65, 105, 225]),
    ("saddlebrown", [139, 69, 19]),
    ("salmon", [250, 128, 114]),
    ("sandybrown", [244, 164, 96]),
    ("seagreen", [46, 139, 87]),
    ("seashell", [255, 245, 238]),
    ("sienna", [160, 82, 45]),
    ("silver", [192, 192, 192]),
    ("skyblue", [135, 206, 235]),
    ("slateblue", [106, 90, 205]),
    ("slategray", [112, 128, 144]),
    ("slategrey", [112, 128, 144]),
    ("snow", [255, 250, 250]),
    ("springgreen", [0, 255, 127]),
    ("steelblue", [70, 130, 180]),
    ("tan", [210, 180, 140]),
    ("teal", [0, 128, 128]),
    ("thistle", [216, 191, 216]),
    ("tomato", [255, 99, 71]),
    ("turquoise", [64, 224, 208]),
    ("violet", [238, 130, 238]),
    ("wheat", [245, 222, 179]),
    ("white", [255, 255, 255]),
    ("whitesmoke", [245, 245, 245]),
    ("yellow", [255, 255, 0]),
    ("yellowgreen", [154, 205, 50]),
];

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
