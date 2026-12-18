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

/// The `line-break` keywords the text pass knows.
const LINE_BREAKS: [&str; 5] = ["auto", "loose", "normal", "strict", "anywhere"];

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

/// Reads a `line-break` value.
pub(crate) fn line_break(value: &str) -> Option<&str> {
    keywords(value, &LINE_BREAKS)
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

/// The `text-wrap` keywords the layout can read.
const TEXT_WRAPS: [&str; 5] = ["wrap", "nowrap", "balance", "pretty", "stable"];

/// Reads `text-wrap`: one of its style keywords.
pub(crate) fn text_wrap(value: &str) -> Option<&str> {
    keywords(value, &TEXT_WRAPS)
}

/// The `unicode-bidi` keywords the text pass knows.
const UNICODE_BIDIS: [&str; 6] = [
    "normal",
    "embed",
    "isolate",
    "bidi-override",
    "isolate-override",
    "plaintext",
];

/// Reads `unicode-bidi`: one of its keywords.
pub(crate) fn unicode_bidi(value: &str) -> Option<&str> {
    keywords(value, &UNICODE_BIDIS)
}

/// Reads `text-align-last`: one of the `text-align` keywords, or `auto`.
pub(crate) fn text_align_last(value: &str) -> Option<&str> {
    let word = single(value)?;
    ALIGNS_LAST
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reports whether a word is a length layout can resolve.
///
/// `px`, `pt`, `in`, `cm`, `mm`, the font units `em`, `ch` and `rem` are read,
/// and so is a `calc()` expression: layout decides whether it can use it, so a
/// form it refuses becomes no value instead of a guess.
fn is_any_length(word: &str) -> bool {
    if word.parse::<f32>().is_ok_and(|value| value == 0.0) {
        return true;
    }
    if let Some(inner) = word
        .strip_prefix("calc(")
        .and_then(|rest| rest.strip_suffix(')'))
    {
        return !inner.trim().is_empty();
    }
    [
        "px", "pt", "in", "cm", "mm", "pc", "rem", "em", "ex", "ch", "q",
    ]
    .iter()
    .any(|unit| {
        word.strip_suffix(unit)
            .and_then(|number| number.trim().parse::<f32>().ok())
            .is_some()
    })
}

/// Reports whether a word is a non-negative length.
///
/// A `calc()` is accepted whatever its sign: layout resolves it and a negative
/// result reaches the caller as one.
fn is_length(word: &str) -> bool {
    if !is_any_length(word) {
        return false;
    }
    let text = word.trim_start();
    if !text.starts_with('-') {
        return true;
    }
    if let Ok(value) = text.parse::<f32>() {
        return value == 0.0;
    }
    [
        "px", "pt", "in", "cm", "mm", "pc", "rem", "em", "ex", "ch", "q",
    ]
    .iter()
    .any(|unit| {
        text.strip_suffix(unit)
            .and_then(|number| number.trim().parse::<f32>().ok())
            .is_some_and(|value| value == 0.0)
    })
}

/// Reports whether a word is a non-negative percentage.
fn is_non_negative_percentage(word: &str) -> bool {
    matches!(
        word.strip_suffix('%')
            .and_then(|number| number.trim().parse::<f32>().ok()),
        Some(value) if value >= 0.0
    )
}

/// Reads an `offset-path`: `none`, or a shape the reader keeps as written.
///
/// The shape may carry a coord-box word after its closing parenthesis, such as
/// `ray(0deg) border-box`, so the test is on the parenthesis and not on the end
/// of the value. A shape this reader does not name is a form the layout cannot
/// use, and the declaration is dropped.
pub(crate) fn offset_path(value: &str) -> Option<&str> {
    let text = value.trim();
    if text.eq_ignore_ascii_case("none") {
        return Some(text);
    }
    let lower = text.to_ascii_lowercase();
    let shapes = [
        "ray(", "path(", "circle(", "ellipse(", "inset(", "xywh(", "polygon(", "rect(", "shape(",
        "url(",
    ];
    (shapes.iter().any(|shape| lower.starts_with(shape)) && lower.contains(')')).then_some(text)
}

/// Reads an `offset-distance`: `auto`, a length or a percentage.
pub(crate) fn offset_distance(value: &str) -> Option<&str> {
    let word = value.trim();
    if word.eq_ignore_ascii_case("auto") {
        return Some(word);
    }
    (is_length(word) || is_percentage(word)).then_some(word)
}

/// Reads an `offset-rotate`: `auto`, `reverse`, an angle, `auto <angle>` or
/// `reverse <angle>`.
pub(crate) fn offset_rotate(value: &str) -> Option<&str> {
    let text = value.trim();
    if text.eq_ignore_ascii_case("auto") || text.eq_ignore_ascii_case("reverse") {
        return Some(text);
    }
    let rest = text
        .strip_prefix("auto")
        .or_else(|| text.strip_prefix("AUTO"))
        .or_else(|| text.strip_prefix("Auto"))
        .or_else(|| text.strip_prefix("reverse"))
        .or_else(|| text.strip_prefix("REVERSE"));
    match rest {
        Some(rest) => is_angle(rest.trim()).then_some(text),
        None => is_angle(text).then_some(text),
    }
}

/// Reports whether a word is an angle: `deg`, `grad`, `turn` or `rad`.
fn is_angle(word: &str) -> bool {
    ["deg", "grad", "turn", "rad"].iter().any(|unit| {
        word.strip_suffix(unit)
            .is_some_and(|number| number.trim().parse::<f32>().is_ok())
    })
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

/// Reads one keyword out of the list the layout knows.
fn keyword(value: &str, known: &[&'static str]) -> Option<&'static str> {
    let word = value.trim();
    known
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// Reads a non-negative number, as a flex grow or shrink factor is.
///
/// Returns the declared text, so the reader of the factor sees the form that
/// was written.
pub(crate) fn number(value: &str) -> Option<&str> {
    let text = value.trim();
    match text.parse::<f32>() {
        Ok(found) if found >= 0.0 => Some(text),
        _ => None,
    }
}

/// Reads a `flex-direction` word, as `flex-flow` splits it.
pub(crate) fn flex_direction(value: &str) -> Option<&'static str> {
    keyword(value, &["row", "row-reverse", "column", "column-reverse"])
}

/// Reads a `flex-wrap` word, as `flex-flow` splits it.
pub(crate) fn flex_wrap(value: &str) -> Option<&'static str> {
    keyword(value, &["nowrap", "wrap", "wrap-reverse"])
}

/// Reads the longhand `flex-wrap`: one wrap word, with or without `balance`.
pub(crate) fn flex_wrap_longhand(value: &str) -> Option<&str> {
    let mut wrap = None;
    let mut balance = false;
    for word in words(value) {
        if word.eq_ignore_ascii_case("balance") {
            if balance {
                return None;
            }
            balance = true;
        } else if wrap.is_none() {
            wrap = Some(keyword(word, &["nowrap", "wrap", "wrap-reverse"])?);
        } else {
            return None;
        }
    }
    (wrap.is_some() || balance).then(|| value.trim())
}

/// Reads an `align-content` value.
///
/// The baseline forms are not read: they need the baseline of an item, which
/// the flex container does not carry.
pub(crate) fn align_content(value: &str) -> Option<&'static str> {
    keyword(
        value,
        &[
            "normal",
            "start",
            "end",
            "center",
            "space-between",
            "space-around",
            "space-evenly",
            "stretch",
            "flex-start",
            "flex-end",
        ],
    )
}

/// Reads a `clear` value: the sides a box keeps clear of floats.
pub(crate) fn clear(value: &str) -> Option<&'static str> {
    keyword(value, &["none", "left", "right", "both"])
}

/// Reads a `direction` value: the inline direction of the text.
pub(crate) fn direction(value: &str) -> Option<&'static str> {
    keyword(value, &["ltr", "rtl"])
}

/// Reads a `corner-shape` value: the shapes the painter draws.
///
/// One keyword per corner is legal; the crate keeps one shape for all four, so
/// the first keyword wins and every other one must still be readable.
pub(crate) fn corner_shape(value: &str) -> Option<&'static str> {
    const SHAPES: [&str; 6] = ["round", "bevel", "scoop", "notch", "square", "squircle"];
    let mut parts = value.split_whitespace();
    let word = parts.next()?;
    let first = SHAPES
        .iter()
        .find(|shape| shape.eq_ignore_ascii_case(word))?;
    for part in parts {
        SHAPES
            .iter()
            .find(|shape| shape.eq_ignore_ascii_case(part))?;
    }
    Some(first)
}

/// Reads a `box-sizing` value: the two box models the layout can honour.
/// Reads `aspect-ratio`: `auto`, or a non-negative ratio, optionally led by
/// `auto`.
///
pub(crate) fn aspect_ratio(value: &str) -> Option<&str> {
    let text = value.trim();
    let lower = text.to_ascii_lowercase();
    let rest = if lower == "auto" {
        return Some(text);
    } else if let Some(rest) = lower.strip_prefix("auto") {
        if !rest.starts_with(char::is_whitespace) {
            return None;
        }
        text.get("auto".len()..)?.trim()
    } else {
        text
    };
    let mut parts = rest.split('/');
    let first = parts.next()?.trim().parse::<f32>().ok()?;
    let valid = |number: f32| number.is_finite() && number >= 0.0;
    if !valid(first) {
        return None;
    }
    if let Some(second) = parts.next() {
        let second = second.trim().parse::<f32>().ok()?;
        if !valid(second) {
            return None;
        }
    }
    if parts.next().is_some() {
        return None;
    }
    Some(text)
}

pub(crate) fn box_sizing(value: &str) -> Option<&str> {
    let word = single(value)?;
    ["content-box", "border-box"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reports whether a word is a length, negative included.
///
/// Every unit layout reads is accepted, because an offset, a line height or a
/// spacing may use `pt`, `mm` or a `calc()` as well as `px`.
pub(crate) fn is_pixel(word: &str) -> bool {
    is_any_length(word)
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

/// Reads every layer of a `background` shorthand, top to bottom.
///
/// A comma inside a function argument stays inside its layer.
pub(crate) fn background_layers(value: &str) -> Vec<Background<'_>> {
    split_layers(value)
        .into_iter()
        .map(background_layer)
        .collect()
}

/// Splits a comma separated value at its top level commas.
fn split_layers(value: &str) -> Vec<&str> {
    let mut layers = Vec::new();
    let mut depth = 0_i32;
    let mut start = 0_usize;
    for (index, character) in value.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                if let Some(layer) = value.get(start..index) {
                    layers.push(layer.trim());
                }
                start = index + 1;
            }
            _ => {}
        }
    }
    if let Some(layer) = value.get(start..) {
        layers.push(layer.trim());
    }
    layers
}

/// Splits a `background` layer at its top-level `/`.
fn split_background_slash(value: &str) -> (&str, &str) {
    let mut depth = 0_i32;
    for (index, character) in value.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            '/' if depth == 0 => {
                return (&value[..index], value.get(index + 1..).unwrap_or(""));
            }
            _ => {}
        }
    }
    (value, "")
}

/// Reads the parts of one layer of a `background` value.
fn background_layer(value: &str) -> Background<'_> {
    let mut background = Background::default();
    // The size comes after a `/`, which joins it to the position. The head
    // therefore holds the image, the color, the repeat and the position, and
    // the tail holds the size and the words that follow it. A slash inside
    // `url(...)` belongs to the image, not to the size.
    let (head, tail) = split_background_slash(value);
    let mut position: Option<(&str, &str)> = None;
    for word in words(head) {
        if is_image(word) {
            background.image.get_or_insert(word);
        } else if is_repeat(word) {
            background.repeat.get_or_insert(word);
        } else if is_position(word) {
            position = Some(match position {
                None => (word, word),
                Some((first, _)) => (first, word),
            });
        } else if is_color_function(word) || (looks_like_color(word) && !is_background_word(word)) {
            background.color.get_or_insert(word);
        } else if is_clip(word) {
            background.clip.get_or_insert(word);
        }
    }
    if let Some((first, last)) = position {
        background.position = span(head, first, last);
    }
    let mut size: Option<(&str, &str)> = None;
    for word in words(tail) {
        if !is_size(word) {
            break;
        }
        size = Some(match size {
            None => (word, word),
            Some((first, _)) => (first, word),
        });
    }
    if let Some((first, last)) = size {
        background.size = span(tail, first, last);
    }
    // The words after the size keep the rest of the layer: a repeat, a clip
    // area or a color, in any order.
    for word in words(tail) {
        if is_size(word) {
            continue;
        }
        if is_repeat(word) {
            background.repeat.get_or_insert(word);
        } else if is_clip(word) {
            background.clip.get_or_insert(word);
        } else if is_color_function(word) || looks_like_color(word) {
            background.color.get_or_insert(word);
        }
    }
    background
}

/// Returns the part of `value` from the start of `first` to the end of `last`.
///
/// Both words come from [`words`], so they point into `value`; the slice keeps
/// the space between them, which the position and the size of a background
/// carry.
fn span<'a>(value: &'a str, first: &'a str, last: &'a str) -> Option<&'a str> {
    let start = (first.as_ptr() as usize).checked_sub(value.as_ptr() as usize)?;
    let end = (last.as_ptr() as usize)
        .checked_sub(value.as_ptr() as usize)?
        .checked_add(last.len())?;
    value.get(start..end)
}

/// Reports whether a word repeats a background.
fn is_repeat(word: &str) -> bool {
    [
        "repeat",
        "repeat-x",
        "repeat-y",
        "no-repeat",
        "space",
        "round",
    ]
    .iter()
    .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word places a background: a keyword, a length or a
/// percentage.
fn is_position(word: &str) -> bool {
    ["left", "right", "top", "bottom", "center"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        || is_any_length(word)
        || is_non_negative_percentage(word)
}

/// Reports whether a word sizes a background.
fn is_size(word: &str) -> bool {
    word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("cover")
        || word.eq_ignore_ascii_case("contain")
        || is_length(word)
        || is_non_negative_percentage(word)
}

/// Reads a `background-repeat` value: one or two of its keywords.
///
/// The two-value form is kept as written, because layout reads the horizontal
/// value first: `repeat space` repeats across and spaces down.
pub(crate) fn background_repeat(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_repeat(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-position` value: one or two keywords, lengths or
/// percentages.
pub(crate) fn background_position(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_position(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-size` value: `auto`, `cover`, `contain`, or one or two
/// lengths and percentages.
pub(crate) fn background_size(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_size(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-clip` value: one or two of its three areas.
pub(crate) fn background_clip(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_clip(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `text-box-trim` value: one or two of its four keywords.
pub(crate) fn text_box_trim(value: &str) -> Option<&str> {
    keywords(value, &["none", "trim-start", "trim-end", "trim-both"])
}

/// Reports whether a word names a background clip area.
fn is_clip(word: &str) -> bool {
    ["border-box", "padding-box", "content-box", "text"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word of a `border` value is a width.
pub(crate) fn is_border_width(word: &str) -> bool {
    if word == "0"
        || word.eq_ignore_ascii_case("thin")
        || word.eq_ignore_ascii_case("medium")
        || word.eq_ignore_ascii_case("thick")
    {
        return true;
    }
    let lower = word.to_ascii_lowercase();
    [
        "px", "em", "rem", "ex", "ch", "in", "cm", "mm", "pt", "pc", "q",
    ]
    .iter()
    .any(|unit| {
        lower
            .strip_suffix(unit)
            .is_some_and(|number| number.trim().parse::<f32>().is_ok_and(|value| value >= 0.0))
    })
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
