//! The style reads that turn a computed style into a box or a border.
//!
//! These helpers only read `zip-style`: a color, a gradient, a border, a corner
//! radius or the positioning scheme.

use crate::*;
use crate::color;
use zip_style::{ComputedStyle, PropertyId};

/// How one box takes part in the flow of its containing block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Scheme {
    /// In the flow, at its static position.
    Flow,
    /// In the flow, then shifted by its offsets.
    Relative,
    /// Out of the flow, placed against its containing block.
    Absolute,
}

/// Reads the positioning scheme of a box.
///
/// `fixed` is absolute against the viewport, and `sticky` behaves as `static`
/// until a scroll moves it, which this slice does not have.
pub(crate) fn scheme(style: Option<&ComputedStyle<'_>>) -> Scheme {
    let Some(style) = style else {
        return Scheme::Flow;
    };
    let position = style.get(PropertyId::Position);
    if position.eq_ignore_ascii_case("relative") {
        Scheme::Relative
    } else if position.eq_ignore_ascii_case("absolute") || position.eq_ignore_ascii_case("fixed") {
        Scheme::Absolute
    } else {
        Scheme::Flow
    }
}

/// Reads the border of a box: a uniform width in CSS pixels and its color.
///
/// The border exists only when `border-style` is neither `none` nor `hidden` and
/// the width is positive. The four sides are not separate in this slice: when
/// they differ, the top side wins. A `currentcolor` border takes the computed
/// `color` of the element.
pub(crate) fn border(style: Option<&ComputedStyle<'_>>) -> (f32, Option<[u8; 4]>) {
    let Some(style) = style else {
        return (0.0, None);
    };
    let border_style = style.get(PropertyId::BorderStyle);
    if border_style.eq_ignore_ascii_case("none") || border_style.eq_ignore_ascii_case("hidden") {
        return (0.0, None);
    }
    let width = border_width(style.get(PropertyId::BorderWidth));
    if width <= 0.0 {
        return (0.0, None);
    }
    let text = style.get(PropertyId::BorderColor);
    let color = if text.trim().eq_ignore_ascii_case("currentcolor") {
        color::parse(style.get(PropertyId::Color))
    } else {
        color::parse(text)
    };
    (width, color)
}

/// Reads the border style of a box, in the three forms the painter draws.
///
/// A style the painter does not draw yet, such as `double`, `groove` or
/// `inset`, keeps painting solid: the border box is right and the frame is an
/// approximation. `none` and `hidden` paint nothing, and `border` gives them a
/// zero width already.
pub(crate) fn clips(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let text = style.get(PropertyId::Overflow);
    !(text.is_empty() || text.eq_ignore_ascii_case("visible"))
}

pub(crate) fn border_kind(style: Option<&ComputedStyle<'_>>) -> BorderStyle {
    let Some(style) = style else {
        return BorderStyle::None;
    };
    let text = style.get(PropertyId::BorderStyle);
    if text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        return BorderStyle::None;
    }
    if text.eq_ignore_ascii_case("dashed") {
        return BorderStyle::Dashed;
    }
    if text.eq_ignore_ascii_case("dotted") {
        return BorderStyle::Dotted;
    }
    if text.eq_ignore_ascii_case("double") {
        return BorderStyle::Double;
    }
    if text.eq_ignore_ascii_case("groove") {
        return BorderStyle::Groove;
    }
    if text.eq_ignore_ascii_case("ridge") {
        return BorderStyle::Ridge;
    }
    if text.eq_ignore_ascii_case("inset") {
        return BorderStyle::Inset;
    }
    if text.eq_ignore_ascii_case("outset") {
        return BorderStyle::Outset;
    }
    BorderStyle::Solid
}

/// Reads the corner radius of a box of `width` by `height` CSS pixels.
///
/// One uniform radius serves all four corners, as `BlockBox` says, and it is
/// clamped to half of the smaller side, which is the limit of a uniform radius
/// in CSS. A percentage radius needs a plot per corner and stays square for
/// now; so does a form the reader does not know.
pub(crate) fn radius(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::BorderRadius);
    let first = value.split_whitespace().next().unwrap_or("0px");
    let Some(pixels) = pixel(first) else {
        return 0.0;
    };
    let limit = width.max(0.0).min(height.max(0.0)) / 2.0;
    pixels.max(0.0).min(limit)
}

/// Reads a border width: a pixel length, or one of the three keywords.
pub(crate) fn border_width(value: &str) -> f32 {
    let value = value.trim();
    if value.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if value.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if value.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    pixel(value).unwrap_or(0.0)
}

/// Reads the declared background color of a box.
pub(crate) fn background(style: Option<&ComputedStyle<'_>>) -> Option<[u8; 4]> {
    style.and_then(|style| color::parse(style.get(PropertyId::BackgroundColor)))
}

/// Reads the background gradient of a box that is `width` by `height` CSS
/// pixels.
pub(crate) fn gradient(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> Option<Gradient> {
    color::parse_gradient(style?.get(PropertyId::BackgroundImage), width, height)
}
