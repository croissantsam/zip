//! Reads the value of a shorthand into the longhands this crate keeps.
//!
//! The computed style holds one value per longhand, so a shorthand that names
//! four sides is reduced to one value: the top side wins, which is the rule
//! `zip-layout` states for a border whose four sides differ. A `border-<side>`
//! shorthand other than `border-top` therefore applies nothing, because the
//! uniform value it would have to set is a guess about the other three sides.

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

/// The positions a box can take in the flow, as `position` accepts them.
const POSITIONS: [&str; 5] = ["static", "relative", "absolute", "fixed", "sticky"];

/// The values an `overflow` declaration accepts.
const OVERFLOWS: [&str; 5] = ["visible", "hidden", "clip", "auto", "scroll"];

/// Names of the color functions whose text the crate keeps as a color.
const COLOR_FUNCTIONS: [&str; 10] = [
    "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color",
];

/// The three longhands of a `border` or `border-<side>` shorthand.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Border<'a> {
    /// Width part, when the value names one.
    pub(crate) width: Option<&'a str>,
    /// Style part, when the value names one.
    pub(crate) style: Option<&'a str>,
    /// Color part, when the value names one.
    pub(crate) color: Option<&'a str>,
}

/// The longhands that a `background` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Background<'a> {
    /// Color part, when the value names one.
    pub(crate) color: Option<&'a str>,
    /// Image part, from `url()` or a gradient function.
    pub(crate) image: Option<&'a str>,
}

/// Iterates the words of a value, ignoring the spaces inside a function.
///
/// A word therefore keeps a whole `rgb(255 0 0)` or `linear-gradient(...)`
/// argument list, which a plain split would cut into pieces.
pub(crate) struct Words<'a> {
    rest: &'a str,
}

impl<'a> Iterator for Words<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<&'a str> {
        let start = self
            .rest
            .find(|character: char| !character.is_ascii_whitespace())?;
        self.rest = &self.rest[start..];
        let mut depth = 0_usize;
        let mut end = self.rest.len();
        for (index, character) in self.rest.char_indices() {
            match character {
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                other if other.is_ascii_whitespace() && depth == 0 => {
                    end = index;
                    break;
                }
                _ => {}
            }
        }
        let word = &self.rest[..end];
        self.rest = &self.rest[end..];
        Some(word)
    }
}

/// Returns the words of a value.
pub(crate) fn words(value: &str) -> Words<'_> {
    Words { rest: value }
}

/// Splits a `margin`, `padding`, `border-width`, `border-style` or
/// `border-color` value into the four sides.
///
/// One to four words follow the CSS rule: one value for every side, two for
/// vertical and horizontal, three for top, horizontal and bottom, four for top,
/// right, bottom and left. Five words or a `/` are not a valid value.
pub(crate) fn sides(value: &str) -> Option<[&str; 4]> {
    if value.contains('/') {
        return None;
    }
    let mut parts = words(value);
    let first = parts.next()?;
    let second = parts.next();
    let third = parts.next();
    let fourth = parts.next();
    if parts.next().is_some() {
        return None;
    }
    Some(match (second, third, fourth) {
        (None, _, _) => [first, first, first, first],
        (Some(second), None, _) => [first, second, first, second],
        (Some(second), Some(third), None) => [first, second, third, second],
        (Some(second), Some(third), Some(fourth)) => [first, second, third, fourth],
    })
}

/// Returns the one word of a value, when it holds exactly one.
pub(crate) fn single(value: &str) -> Option<&str> {
    let mut parts = words(value);
    let word = parts.next()?;
    parts.next().is_none().then_some(word)
}

/// Reads a `position` value.
///
/// Returns the declared text when it is one of the five positions, so the
/// caller keeps it as written.
pub(crate) fn position(value: &str) -> Option<&str> {
    let word = single(value)?;
    POSITIONS
        .iter()
        .any(|position| position.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reads a `top`, `right`, `bottom` or `left` value.
///
/// The forms the layout can resolve are `auto`, a pixel length and a
/// percentage. `calc()` and every other unit stay out until the layout reads
/// them, so a value it cannot use never reaches it.
pub(crate) fn offset(value: &str) -> Option<&str> {
    let word = single(value)?;
    let readable = word.eq_ignore_ascii_case("auto") || is_pixel(word) || is_percentage(word);
    readable.then_some(word)
}

/// Reads a `float` value, in the two physical sides the layout can place.
///
/// The logical keywords name a side of the writing mode, which is horizontal
/// here, so `inline-start` is `left` and `inline-end` is `right`.
pub(crate) fn float(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("inline-start") {
        Some("left")
    } else if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("inline-end") {
        Some("right")
    } else if word.eq_ignore_ascii_case("none") {
        Some("none")
    } else {
        None
    }
}

/// Reads an `overflow` value and returns the one value the crate keeps.
///
/// CSS takes one value for both axes, or two: horizontal then vertical. The
/// computed style holds one slot, so the horizontal value is the one kept, and
/// the vertical one must still be readable for the value to be accepted.
pub(crate) fn overflow(value: &str) -> Option<&'static str> {
    let mut parts = words(value);
    let first = overflow_keyword(parts.next()?)?;
    let second = parts.next();
    if parts.next().is_some() {
        return None;
    }
    if let Some(second) = second {
        overflow_keyword(second)?;
    }
    Some(first)
}

/// Returns the keyword an `overflow` value names, in its written form.
fn overflow_keyword(word: &str) -> Option<&'static str> {
    OVERFLOWS
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// Reports whether a word is a pixel length: `0`, `10px` or `-4px`.
fn is_pixel(word: &str) -> bool {
    if word == "0" {
        return true;
    }
    word.strip_suffix("px")
        .or_else(|| word.strip_suffix("PX"))
        .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Reports whether a word is a percentage length.
fn is_percentage(word: &str) -> bool {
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
fn is_border_width(word: &str) -> bool {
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
fn is_image(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    name.eq_ignore_ascii_case("url") || ends_with_ci(name, "gradient")
}

/// Reports whether `text` ends with `suffix`, ignoring ASCII case.
fn ends_with_ci(text: &str, suffix: &str) -> bool {
    match text.len().checked_sub(suffix.len()) {
        Some(start) if text.is_char_boundary(start) => text[start..].eq_ignore_ascii_case(suffix),
        _ => false,
    }
}

/// Reports whether a word is a color function such as `rgb(0 0 0)`.
fn is_color_function(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    COLOR_FUNCTIONS
        .iter()
        .any(|function| function.eq_ignore_ascii_case(name))
}

/// Reports whether a word can name a color.
fn looks_like_color(word: &str) -> bool {
    word.starts_with('#')
        || word.eq_ignore_ascii_case("transparent")
        || word.eq_ignore_ascii_case("currentcolor")
        || (!word.is_empty()
            && word
                .chars()
                .all(|character| character.is_ascii_alphabetic()))
}

/// Reports whether a word of a `background` value names no color and no image.
fn is_background_word(word: &str) -> bool {
    BACKGROUND_WORDS
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}
