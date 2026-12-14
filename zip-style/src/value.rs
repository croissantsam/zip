//! Reads one property value into the text this crate keeps.
//!
//! These are the longhand values the cascade filters: a keyword list, a
//! decoration line, a style, a length or a color. The parts of a `border` and
//! of a `background` value are read here too, because a value reader and a
//! shorthand reader use the same words. The shorthands that set several
//! longhands are in `shorthand.rs`.

use crate::shorthand::{Background, Border, sides, single, words};

/// The border styles that a `border` shorthand accepts.
const BORDER_STYLES: [&str; 10] = [
    "none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset",
];

/// Words of `background` that never name a color and never name an image.
const BACKGROUND_WORDS: [&str; 24] = [
    "no-repeat",
    "repeat",
    "repeat-x",
    "repeat-y",
    "space",
    "round",
    "scroll",
    "fixed",
    "local",
    "center",
    "top",
    "bottom",
    "left",
    "right",
    "cover",
    "contain",
    "auto",
    "none",
    "border-box",
    "padding-box",
    "content-box",
    "initial",
    "inherit",
    "unset",
];

/// Names of the color functions whose text the crate keeps as a color.
const COLOR_FUNCTIONS: [&str; 10] = [
    "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color",
];

/// The words of `text-decoration-line` that the text pass can draw.
const DECORATION_LINES: [&str; 4] = ["none", "underline", "overline", "line-through"];

/// The `text-decoration-style` keywords.
const DECORATION_STYLES: [&str; 5] = ["solid", "double", "dotted", "dashed", "wavy"];

/// The `outline-style` keywords the painter can draw.
const OUTLINE_STYLES: [&str; 10] = [
    "none", "auto", "solid", "dashed", "dotted", "double", "groove", "ridge", "inset", "outset",
];

/// The `overflow-wrap` keywords the text pass knows.
const OVERFLOW_WRAPS: [&str; 3] = ["normal", "anywhere", "break-word"];

/// The `word-break` keywords the text pass knows.
const WORD_BREAKS: [&str; 4] = ["normal", "break-all", "keep-all", "break-word"];

/// Returns a value when every word of it is one of `allowed`.
///
/// The declared text comes back unchanged, so a property that takes a list of
/// keywords, such as `text-decoration-line: underline overline`, keeps the
/// order the sheet wrote. An empty value, or one word the crate cannot draw,
/// returns nothing and the declaration is dropped.
fn keywords<'a>(value: &'a str, allowed: &[&str]) -> Option<&'a str> {
    let mut count = 0;
    for word in words(value) {
        if !allowed
            .iter()
            .any(|keyword| keyword.eq_ignore_ascii_case(word))
        {
            return None;
        }
        count += 1;
    }
    (count > 0).then(|| value.trim())
}

/// Reads a `text-decoration-line` value: one or more of its four keywords.
pub(crate) fn decoration_line(value: &str) -> Option<&str> {
    keywords(value, &DECORATION_LINES)
}

/// Reads a `text-decoration-style` value.
pub(crate) fn decoration_style(value: &str) -> Option<&str> {
    keywords(value, &DECORATION_STYLES)
}

/// Reads an `outline-style` value.
pub(crate) fn outline_style(value: &str) -> Option<&str> {
    keywords(value, &OUTLINE_STYLES)
}

/// Reads an `overflow-wrap` value.
pub(crate) fn overflow_wrap(value: &str) -> Option<&str> {
    keywords(value, &OVERFLOW_WRAPS)
}

/// Reads a `word-break` value.
pub(crate) fn word_break(value: &str) -> Option<&str> {
    keywords(value, &WORD_BREAKS)
}

/// The `text-align-last` keywords, `auto` included.
const ALIGNS_LAST: [&str; 7] = ["auto", "start", "end", "left", "right", "center", "justify"];

/// Reads `text-underline-offset`: `auto` or one non-negative length.
pub(crate) fn text_underline_offset(value: &str) -> Option<&str> {
    let word = single(value)?;
    (word.eq_ignore_ascii_case("auto") || is_length(word)).then_some(word)
}

/// Reads `text-decoration-inset`: `auto`, or one or two non-negative lengths
/// or percentages.
///
/// Both values of the two-value form stay as declared text, in the order the
/// sheet wrote them: the first shortens the start of the line, the second the
/// end.
pub(crate) fn text_decoration_inset(value: &str) -> Option<&str> {
    if value.trim().eq_ignore_ascii_case("auto") {
        return Some("auto");
    }
    let mut count = 0;
    for word in words(value) {
        if !(is_length(word) || is_non_negative_percentage(word)) {
            return None;
        }
        count += 1;
    }
    (1..=2).contains(&count).then(|| value.trim())
}

/// Reads `tab-size`: one non-negative number or length.
pub(crate) fn tab_size(value: &str) -> Option<&str> {
    let word = single(value)?;
    let unitless = matches!(word.parse::<f32>(), Ok(number) if number >= 0.0);
    (unitless || is_length(word)).then_some(word)
}

/// Reads `text-align-last`: one of the `text-align` keywords, or `auto`.
pub(crate) fn text_align_last(value: &str) -> Option<&str> {
    let word = single(value)?;
    ALIGNS_LAST
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reports whether a word is a non-negative pixel or `em` length.
fn is_length(word: &str) -> bool {
    if word == "0" {
        return true;
    }
    let number = word
        .strip_suffix("px")
        .or_else(|| word.strip_suffix("PX"))
        .or_else(|| word.strip_suffix("em"))
        .or_else(|| word.strip_suffix("EM"));
    matches!(number.and_then(|number| number.trim().parse::<f32>().ok()), Some(value) if value >= 0.0)
}

/// Reports whether a word is a non-negative percentage.
fn is_non_negative_percentage(word: &str) -> bool {
    matches!(
        word.strip_suffix('%')
            .and_then(|number| number.trim().parse::<f32>().ok()),
        Some(value) if value >= 0.0
    )
}

/// The longhands that a `text-decoration` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct TextDecoration<'a> {
    /// Line part: one of its keywords.
    pub(crate) line: Option<&'a str>,
    /// Style part.
    pub(crate) style: Option<&'a str>,
    /// Color part, `currentcolor` included, which the caller keeps as written.
    pub(crate) color: Option<&'a str>,
    /// Thickness part: a length, a percentage, `auto` or `from-font`.
    pub(crate) thickness: Option<&'a str>,
}

/// Reads the parts of a `text-decoration` value, in any order.
///
/// The form holds a line keyword, a style, a color and a thickness. Only the
/// first line keyword is kept, because the computed style holds one word for
/// `text-decoration-line`; `underline overline` therefore keeps `underline`.
/// A word the crate cannot place returns nothing, so a value it does not
/// understand sets no part by accident.
pub(crate) fn text_decoration(value: &str) -> TextDecoration<'_> {
    let mut decoration = TextDecoration::default();
    for word in words(value) {
        if DECORATION_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            decoration.style = Some(word);
        } else if DECORATION_LINES
            .iter()
            .any(|line| line.eq_ignore_ascii_case(word))
        {
            if decoration.line.is_none() {
                decoration.line = Some(word);
            }
        } else if is_thickness(word) {
            decoration.thickness = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            decoration.color = Some(word);
        } else {
            return TextDecoration::default();
        }
    }
    decoration
}

/// Reports whether a word is a `text-decoration-thickness` value.
fn is_thickness(word: &str) -> bool {
    word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("from-font")
        || is_pixel(word)
        || is_percentage(word)
}

/// The longhands that an `outline` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Outline<'a> {
    /// Width part.
    pub(crate) width: Option<&'a str>,
    /// Style part.
    pub(crate) style: Option<&'a str>,
    /// Color part, `currentcolor` included, which the caller keeps as written.
    pub(crate) color: Option<&'a str>,
}

/// Reads the parts of an `outline` value, in any order: a width, a style and a
/// color. A word the crate cannot place returns nothing.
pub(crate) fn outline(value: &str) -> Outline<'_> {
    let mut outline = Outline::default();
    for word in words(value) {
        if OUTLINE_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            outline.style = Some(word);
        } else if is_border_width(word) {
            outline.width = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            outline.color = Some(word);
        } else {
            return Outline::default();
        }
    }
    outline
}

/// Reports whether a word is a pixel length: `0`, `10px` or `-4px`.
pub(crate) fn is_pixel(word: &str) -> bool {
    if word == "0" {
        return true;
    }
    word.strip_suffix("px")
        .or_else(|| word.strip_suffix("PX"))
        .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Reports whether a word is a percentage length.
pub(crate) fn is_percentage(word: &str) -> bool {
    word.strip_suffix('%')
        .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Returns the value of one to four sides that the crate keeps: the top one.
///
/// A shape before a `/` is horizontal radii, so only the part before the slash
/// counts.
pub(crate) fn top_side(value: &str) -> Option<&str> {
    let value = value.split_once('/').map_or(value, |(first, _)| first);
    sides(value).map(|sides| sides[0])
}

/// Reads the parts of a `border` or `border-<side>` value.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits stays `None`, and the caller applies the initial value, as CSS
/// resets it.
pub(crate) fn border(value: &str) -> Border<'_> {
    let mut border = Border::default();
    for word in words(value) {
        if BORDER_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            border.style = Some(word);
        } else if is_border_width(word) {
            border.width = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            border.color = Some(word);
        }
    }
    border
}

/// Reads the parts of a `background` value.
///
/// Only the color lands in `background-color` and only the first image in
/// `background-image`: a position, a repeat mode and a size keep their initial
/// value, which no part of the engine paints yet.
pub(crate) fn background(value: &str) -> Background<'_> {
    let mut background = Background::default();
    for word in words(value) {
        if word.contains('/') {
            continue;
        }
        if is_image(word) {
            background.image.get_or_insert(word);
        } else if is_color_function(word) || (looks_like_color(word) && !is_background_word(word)) {
            background.color.get_or_insert(word);
        }
    }
    background
}

/// Reports whether a word of a `border` value is a width.
pub(crate) fn is_border_width(word: &str) -> bool {
    word == "0"
        || word.eq_ignore_ascii_case("thin")
        || word.eq_ignore_ascii_case("medium")
        || word.eq_ignore_ascii_case("thick")
        || word
            .strip_suffix("px")
            .or_else(|| word.strip_suffix("PX"))
            .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Reports whether a word names a `url()` or a gradient function.
pub(crate) fn is_image(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    name.eq_ignore_ascii_case("url") || ends_with_ci(name, "gradient")
}

/// Reports whether `text` ends with `suffix`, ignoring ASCII case.
pub(crate) fn ends_with_ci(text: &str, suffix: &str) -> bool {
    match text.len().checked_sub(suffix.len()) {
        Some(start) if text.is_char_boundary(start) => text[start..].eq_ignore_ascii_case(suffix),
        _ => false,
    }
}

/// Reports whether a word is a color function such as `rgb(0 0 0)`.
pub(crate) fn is_color_function(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    COLOR_FUNCTIONS
        .iter()
        .any(|function| function.eq_ignore_ascii_case(name))
}

/// Reports whether a word can name a color.
pub(crate) fn looks_like_color(word: &str) -> bool {
    word.starts_with('#')
        || word.eq_ignore_ascii_case("transparent")
        || word.eq_ignore_ascii_case("currentcolor")
        || (!word.is_empty()
            && word
                .chars()
                .all(|character| character.is_ascii_alphabetic()))
}

/// Reports whether a word of a `background` value names no color and no image.
pub(crate) fn is_background_word(word: &str) -> bool {
    BACKGROUND_WORDS
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}
