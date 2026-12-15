//! Lengths, margins and the horizontal metrics of a box.
//!
//! A length is a pixel value, a percentage, `auto` or a font-relative unit, and
//! this module resolves each against a base or the font size of its element.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

mod calc;
mod function;

use calc::{Sum, calc_inside, expression, function as function_name};
pub(crate) use function::Function;
use function::{read as read_function, resolve as resolve_function};

/// Font size of the root element, which `rem` resolves against.
pub(crate) const ROOT_FONT: f32 = 16.0;

/// One length as the cascade declares it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Length {
    /// `auto`: the containing block or the box itself decides.
    Auto,
    /// An absolute length, in CSS pixels.
    Px(f32),
    /// A percentage of the containing block, kept as a fraction.
    Percent(f32),
    /// A `calc()` that is a pixel part plus a percentage part.
    Calc {
        /// The pixel part, already resolved.
        px: f32,
        /// The percentage part, kept as a fraction of the base.
        percent: f32,
    },
    /// A `min()`, `max()` or `clamp()` of up to four lengths.
    ///
    /// The arguments are kept apart because a percentage inside them resolves
    /// against the base of the caller, and the comparison needs that base.
    Function {
        /// Which of the three functions it is.
        kind: Function,
        /// How many arguments `args` holds, at most four.
        count: u8,
        /// The arguments, each a pixel part plus a percentage part.
        args: [Sum; 4],
    },
}

impl Length {
    /// Reads a declared length against the font size of its element.
    ///
    /// A font-relative unit resolves here, which CSS does too: `em` is one font
    /// size, and `ch` is the advance of `0`. Ahem gives every glyph one em of
    /// advance, so one `ch` is exactly one `em`, which is why the two share an
    /// arm. `rem` is the root font size, sixteen pixels. Returns `None` for a
    /// form this slice does not read, such as `calc()` or another unit.
    pub(crate) fn read(value: &str, font_size: f32) -> Option<Self> {
        let value = value.trim();
        if value.eq_ignore_ascii_case("auto") {
            return Some(Self::Auto);
        }
        if let Some((kind, inside)) = function_name(value) {
            return read_function(kind, inside, font_size);
        }
        if let Some(inner) = calc_inside(value) {
            let sum = expression(inner, font_size)?;
            let finite = sum.px.is_finite() && sum.percent.is_finite();
            return finite.then_some(Self::Calc {
                px: sum.px,
                percent: sum.percent,
            });
        }
        if let Some(number) = value.strip_suffix('%') {
            let fraction = number.trim().parse::<f32>().ok()? / 100.0;
            return fraction.is_finite().then_some(Self::Percent(fraction));
        }
        for (suffix, unit) in [
            ("px", 1.0),
            ("pt", 96.0 / 72.0),
            ("in", 96.0),
            ("cm", 96.0 / 2.54),
            ("mm", 96.0 / 25.4),
            ("rem", ROOT_FONT),
            ("em", font_size),
            ("ch", font_size),
        ] {
            if let Some(number) = value.strip_suffix(suffix) {
                let multiplier = number.trim().parse::<f32>().ok()?;
                let resolved = unit * multiplier;
                return resolved.is_finite().then_some(Self::Px(resolved));
            }
        }
        if value == "0" || value.eq_ignore_ascii_case("0PX") {
            return Some(Self::Px(0.0));
        }
        None
    }

    /// Returns the length in CSS pixels, or `None` for `auto`.
    pub(crate) fn resolve(self, base: f32) -> Option<f32> {
        match self {
            Self::Auto => None,
            Self::Px(value) => value.is_finite().then_some(value),
            Self::Percent(fraction) => {
                let value = base * fraction;
                value.is_finite().then_some(value)
            }
            Self::Calc { px, percent } => {
                let value = px + base * percent;
                value.is_finite().then_some(value)
            }
            Self::Function { kind, count, args } => resolve_function(kind, count, &args, base),
        }
    }
}

/// The four offsets of one box, in CSS pixels.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Offsets {
    /// `left`, resolved against the containing block width.
    pub(crate) left: Option<f32>,
    /// `right`, resolved against the containing block width.
    pub(crate) right: Option<f32>,
    /// `top`, resolved against the containing block height.
    pub(crate) top: Option<f32>,
    /// `bottom`, resolved against the containing block height.
    pub(crate) bottom: Option<f32>,
}

/// Reads the offsets of a box against a containing block of the given size.
///
/// A percentage of a vertical offset needs a definite height and counts as
/// `auto` without one, as CSS does.
pub(crate) fn offsets(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> Offsets {
    let vertical = |property: PropertyId| match height {
        Some(base) => offset_px(style, property, base),
        None => match length(style, property) {
            Some(Length::Px(value)) => value.is_finite().then_some(value),
            _ => None,
        },
    };
    Offsets {
        left: offset_px(style, PropertyId::Left, width),
        right: offset_px(style, PropertyId::Right, width),
        top: vertical(PropertyId::Top),
        bottom: vertical(PropertyId::Bottom),
    }
}

/// Returns one declared offset in CSS pixels; `None` means `auto`.
pub(crate) fn offset_px(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Option<f32> {
    match length(style, property)? {
        Length::Auto => None,
        declared => declared.resolve(base),
    }
}

/// Returns one margin of an absolutely positioned box in CSS pixels, where
/// `auto` counts as zero.
pub(crate) fn margin_px(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// The horizontal metrics of one block inside a containing block.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Horizontal {
    /// Used left margin, in CSS pixels.
    pub(crate) margin_left: f32,
    /// Left padding, in CSS pixels.
    pub(crate) padding_left: f32,
    /// Right padding, in CSS pixels.
    pub(crate) padding_right: f32,
    /// Top padding, in CSS pixels.
    pub(crate) padding_top: f32,
    /// Bottom padding, in CSS pixels.
    pub(crate) padding_bottom: f32,
    /// Border width on each side, in CSS pixels.
    pub(crate) border_width: f32,
    /// Border color, when the box paints a border.
    pub(crate) border_color: Option<[u8; 4]>,
    /// Used content width, in CSS pixels.
    pub(crate) content_width: f32,
}

/// Resolves the horizontal metrics of one block.
///
/// `base` is the width of the containing block content box: a percentage and
/// the free space of an `auto` margin resolve against it. `default_margin` is
/// the user agent margin of the element, [`BODY_MARGIN`] for the body and zero
/// for a descendant.
pub(crate) fn horizontal(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    default_margin: f32,
) -> Horizontal {
    let (border_width, border_color) = border(style);
    let padding_left = length_px(style, PropertyId::PaddingLeft, base).unwrap_or(0.0);
    let padding_right = length_px(style, PropertyId::PaddingRight, base).unwrap_or(0.0);
    let padding_top = length_px(style, PropertyId::PaddingTop, base).unwrap_or(0.0);
    let padding_bottom = length_px(style, PropertyId::PaddingBottom, base).unwrap_or(0.0);

    let left = margin(style, PropertyId::MarginLeft, base, default_margin);
    let right = margin(style, PropertyId::MarginRight, base, default_margin);
    let edges = padding_left + padding_right + 2.0 * border_width;
    let fill = |left: f32, right: f32| (base - left - right - edges).max(0.0);
    let content_width = match length(style, PropertyId::Width) {
        Some(declared) => declared.resolve(base).map_or_else(
            || fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
            |value| value.max(0.0),
        ),
        None => fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
    };

    // A box whose width is `auto` fills the containing block, so no free space
    // is left and its `auto` margins end up at zero. A box of declared width
    // gives its free space to the `auto` sides, half each when both are `auto`.
    let free = (base - content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0)).max(0.0);
    let margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
    Horizontal {
        margin_left,
        padding_left,
        padding_right,
        padding_top,
        padding_bottom,
        border_width,
        border_color,
        content_width,
    }
}

/// Returns the declared length of a property, when the cascade sets one.
pub(crate) fn length(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> Option<Length> {
    let style = style?;
    Length::read(style.get(property), font_size_px(style))
}

/// Returns the font size of one element in CSS pixels.
///
/// A font-relative form resolves against the root size, which is close enough
/// for a length that needs a font size and cannot ask the parent chain: the
/// text pass owns the exact chain, and this helper only serves a box length.
pub(crate) fn font_size_px(style: &ComputedStyle<'_>) -> f32 {
    let text = style.get(PropertyId::FontSize).trim();
    if let Some(pixels) = pixel(text) {
        return pixels.max(0.0);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return (ROOT_FONT * value / 100.0).max(0.0);
        }
    }
    if let Some(em) = text.strip_suffix("em") {
        if let Ok(value) = em.trim().parse::<f32>() {
            return (ROOT_FONT * value).max(0.0);
        }
    }
    if text.eq_ignore_ascii_case("xx-small") {
        9.0
    } else if text.eq_ignore_ascii_case("x-small") {
        10.0
    } else if text.eq_ignore_ascii_case("small") {
        13.0
    } else if text.eq_ignore_ascii_case("large") {
        18.0
    } else if text.eq_ignore_ascii_case("x-large") {
        24.0
    } else if text.eq_ignore_ascii_case("xx-large") {
        32.0
    } else {
        ROOT_FONT
    }
}

/// Returns a declared length in CSS pixels, never below zero.
pub(crate) fn length_px(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Option<f32> {
    length(style, property)?
        .resolve(base)
        .map(|value| value.max(0.0))
}

/// Returns one horizontal margin in CSS pixels; `None` means `auto`.
///
/// A declared zero counts as undeclared, because `zip-style` cannot tell it
/// from the initial value, so the user agent default applies instead.
pub(crate) fn margin(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    default: f32,
) -> Option<f32> {
    match length(style, property) {
        Some(Length::Auto) => None,
        Some(declared) => match declared.resolve(base) {
            Some(value) if value > 0.0 => Some(value),
            _ => Some(default),
        },
        None => Some(default),
    }
}

/// Returns one vertical margin in CSS pixels. `auto` counts as zero.
pub(crate) fn vertical_margin(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Returns a declared height in CSS pixels, when the containing block has a
/// definite height.
///
/// A percentage height of an indefinite containing block is `auto`, which is
/// what CSS does with it.
pub(crate) fn used_height(style: Option<&ComputedStyle<'_>>, base: Option<f32>) -> Option<f32> {
    let declared = length(style, PropertyId::Height)?;
    match declared {
        Length::Auto => None,
        Length::Px(value) => value.is_finite().then_some(value.max(0.0)),
        Length::Percent(fraction) => base.map(|base| (base * fraction).max(0.0)),
        Length::Calc { px, percent } => match base {
            Some(base) => Some((px + base * percent).max(0.0)),
            None if percent == 0.0 => Some(px.max(0.0)),
            None => None,
        },
        Length::Function { .. } => base
            .and_then(|base| declared.resolve(base))
            .map(|px| px.max(0.0)),
    }
}

/// Reads a CSS pixel length: a number with `px`, or a bare zero.
pub(crate) fn pixel(value: &str) -> Option<f32> {
    let value = value.trim();
    if value == "0" {
        return Some(0.0);
    }
    let number = value
        .strip_suffix("px")
        .or_else(|| value.strip_suffix("PX"))?;
    number.trim().parse::<f32>().ok()
}
