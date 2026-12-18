//! The small readers of one text style: a size, a height, a spacing, a tab
//! stop, a decoration, the paint of an inline element.

use super::Inset;
use crate::types::{BorderStyle, InlinePaint};
use crate::{Decoration, color, pixel};
use zip_style::{ComputedStyle, PropertyId};

/// Font size of `medium`, the initial value, in CSS pixels.
pub(super) const MEDIUM: f32 = 16.0;
/// Multiplier of `line-height: normal`.
pub(super) const NORMAL_LINE_HEIGHT: f32 = 1.2;

/// Reads a font size, relative to the parent size when it has no pixel unit.
pub(super) fn font_size(text: &str, parent: f32) -> f32 {
    let text = text.trim();
    if let Some(pixels) = pixel(text) {
        return pixels.max(0.0);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return (parent * value / 100.0).max(0.0);
        }
    }
    if let Some(em) = text.strip_suffix("em") {
        if let Ok(value) = em.trim().parse::<f32>() {
            return (parent * value).max(0.0);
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
    } else if text.eq_ignore_ascii_case("smaller") {
        parent * 0.8
    } else if text.eq_ignore_ascii_case("larger") {
        parent * 1.2
    } else if text.eq_ignore_ascii_case("medium") || text.is_empty() {
        MEDIUM
    } else {
        parent
    }
}

/// Reads a `line-height` against the font size of its element.
pub(super) fn line_height(text: &str, font_size: f32) -> f32 {
    let text = text.trim();
    if text.eq_ignore_ascii_case("normal") || text.is_empty() {
        return font_size * NORMAL_LINE_HEIGHT;
    }
    if let Some(pixels) = pixel(text) {
        return pixels.max(0.0);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return (font_size * value / 100.0).max(0.0);
        }
    }
    if let Some(em) = text.strip_suffix("em") {
        // An `em` height is one font size per unit, which `line-height: 1em`
        // asks for: the line box then equals the text box, with no leading.
        if let Ok(value) = em.trim().parse::<f32>() {
            return (font_size * value).max(0.0);
        }
    }
    if let Ok(factor) = text.parse::<f32>() {
        // A number without a unit multiplies the font size, as CSS says.
        return (font_size * factor).max(0.0);
    }
    font_size * NORMAL_LINE_HEIGHT
}

/// Reads `letter-spacing` or `word-spacing`: a pixel length or an `em`.
///
/// An `em` resolves against the font size of the element, as CSS says, and
/// `normal` is zero.
pub(super) fn spacing(text: &str, font_size: f32) -> f32 {
    let text = text.trim();
    if text.eq_ignore_ascii_case("normal") || text.is_empty() {
        return 0.0;
    }
    if text
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("calc("))
    {
        return crate::color::calc::eval_px(
            text,
            f64::from(font_size),
            f64::from(font_size),
            f64::from(font_size),
        )
        .map_or(0.0, |value| value as f32);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return font_size * value / 100.0;
        }
    }
    for (suffix, unit) in [("rem", 16.0), ("em", font_size), ("ch", font_size)] {
        if let Some(number) = text.strip_suffix(suffix) {
            if let Ok(value) = number.trim().parse::<f32>() {
                return value * unit;
            }
        }
    }
    crate::Length::read(text, font_size)
        .and_then(|length| length.resolve(font_size))
        .unwrap_or(0.0)
}

/// Reports whether a property holds one of the given keywords.
pub(super) fn breaks(text: &str, keywords: &[&str]) -> bool {
    text.split_whitespace().any(|word| {
        keywords
            .iter()
            .any(|keyword| word.eq_ignore_ascii_case(keyword))
    })
}

/// Reads the decoration lines of one stretch of text.
///
/// A `currentcolor` decoration takes the color of the text itself, which is
/// close to CSS: the declaring element owns the color, and an inherited
/// decoration on a child uses the child color.
pub(super) fn decoration(
    style: &ComputedStyle<'_>,
    color: [u8; 4],
    font_size: f32,
) -> Option<Decoration> {
    let line = style.get(PropertyId::TextDecorationLine);
    let underline = breaks(line, &["underline"]);
    let overline = breaks(line, &["overline"]);
    let line_through = breaks(line, &["line-through"]);
    if !(underline || overline || line_through) {
        return None;
    }
    let declared = style.get(PropertyId::TextDecorationColor).trim();
    let color = if declared.eq_ignore_ascii_case("currentcolor") {
        color
    } else {
        color::parse(declared).unwrap_or(color)
    };
    let automatic = (font_size / 10.0).ceil().max(1.0);
    let thickness = match style.get(PropertyId::TextDecorationThickness).trim() {
        text if text.eq_ignore_ascii_case("auto") || text.eq_ignore_ascii_case("from-font") => {
            automatic
        }
        text => {
            let value = spacing(text, font_size);
            if value > 0.0 { value } else { automatic }
        }
    };
    Some(Decoration {
        underline,
        overline,
        line_through,
        color,
        thickness,
        offset: 0.0,
        inset: [0.0, 0.0],
    })
}

/// Reads `text-underline-offset`: `auto` or a length, never below zero.
pub(super) fn underline_offset(text: &str, font_size: f32) -> f32 {
    let text = text.trim();
    if text.eq_ignore_ascii_case("auto") || text.is_empty() {
        return 0.0;
    }
    spacing(text, font_size).max(0.0)
}

/// Reads a `tab-size`: a number of character cells or a pixel length.
///
/// A pixel length becomes a number of cells against the font size, because a
/// cell of Ahem is the font size wide.
pub(super) fn tab_size(text: &str, font_size: f32) -> f32 {
    let text = text.trim();
    if let Ok(cells) = text.parse::<f32>() {
        return cells.max(1.0);
    }
    let pixels = spacing(text, font_size);
    if pixels > 0.0 && font_size > 0.0 {
        return (pixels / font_size).max(1.0);
    }
    8.0
}

/// Reads `text-decoration-inset`: one or two values, start then end.
pub(super) fn inset(text: &str) -> [Inset; 2] {
    let mut parts = text.split_whitespace();
    let first = parts.next().map_or(Inset::Px(0.0), inset_value);
    let second = parts.next().map_or(first, inset_value);
    [first, second]
}

/// Reads one `text-decoration-inset` value.
pub(super) fn inset_value(text: &str) -> Inset {
    let text = text.trim();
    if text.eq_ignore_ascii_case("auto") || text.is_empty() {
        return Inset::Px(0.0);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return Inset::Percent(value / 100.0);
        }
    }
    Inset::Px(pixel(text).unwrap_or(0.0))
}

/// Reads what an inline element paints behind its text.
///
/// Only the forms the painter draws are read: a color and a uniform border.
/// `currentcolor` takes the text color, as CSS says. A transparent background
/// and a border of zero width leave `None`, so a plain inline element costs the
/// painter nothing.
pub(super) fn inline_paint(
    style: &ComputedStyle<'_>,
    text: [u8; 4],
    font_size: f32,
) -> Option<InlinePaint> {
    let background =
        color::parse(style.get(PropertyId::BackgroundColor)).filter(|color| color[3] > 0);
    let border_width = pixel(style.get(PropertyId::BorderWidth)).unwrap_or(0.0);
    let border_style = border_style(style.get(PropertyId::BorderStyle));
    let declared = style.get(PropertyId::BorderColor).trim();
    let border_color = if declared.eq_ignore_ascii_case("currentcolor") {
        Some(text)
    } else {
        color::parse(declared)
    };
    let padding = [
        spacing(style.get(PropertyId::PaddingTop), font_size).max(0.0),
        spacing(style.get(PropertyId::PaddingRight), font_size).max(0.0),
        spacing(style.get(PropertyId::PaddingBottom), font_size).max(0.0),
        spacing(style.get(PropertyId::PaddingLeft), font_size).max(0.0),
    ];
    let paint = InlinePaint {
        background,
        border_width: border_width.max(0.0),
        border_color,
        border_style,
        padding,
    };
    (paint.is_visible() || padding.iter().any(|value| *value > 0.0)).then_some(paint)
}

/// Reads a `border-style` value into the style the painter draws.
///
/// A style the reader does not know stays `None`, because guessing a solid
/// frame over a `hidden` border would paint a pixel the page did not ask for.
fn border_style(text: &str) -> BorderStyle {
    let text = text.trim();
    if text.eq_ignore_ascii_case("solid") {
        BorderStyle::Solid
    } else if text.eq_ignore_ascii_case("dashed") {
        BorderStyle::Dashed
    } else if text.eq_ignore_ascii_case("dotted") {
        BorderStyle::Dotted
    } else if text.eq_ignore_ascii_case("double") {
        BorderStyle::Double
    } else if text.eq_ignore_ascii_case("groove") {
        BorderStyle::Groove
    } else if text.eq_ignore_ascii_case("ridge") {
        BorderStyle::Ridge
    } else if text.eq_ignore_ascii_case("inset") {
        BorderStyle::Inset
    } else if text.eq_ignore_ascii_case("outset") {
        BorderStyle::Outset
    } else {
        BorderStyle::None
    }
}
