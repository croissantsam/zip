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

/// The `white-space` values the text pass can honour.
const WHITE_SPACES: [&str; 6] = [
    "normal",
    "nowrap",
    "pre",
    "pre-wrap",
    "pre-line",
    "break-spaces",
];

/// The `text-align` values, in the physical or logical form.
const TEXT_ALIGNS: [&str; 6] = ["start", "end", "left", "right", "center", "justify"];

/// The `font-weight` keywords of the simple `font` shorthand.
const FONT_WEIGHTS: [&str; 3] = ["bold", "bolder", "lighter"];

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

/// Reads a `line-height` value.
///
/// The text pass can resolve `normal`, a number without a unit (a multiple of
/// the font size), a pixel length and a percentage. A negative value is not a
/// length, and a form the text pass does not read stays out.
pub(crate) fn line_height(value: &str) -> Option<&str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("normal") {
        return Some(word);
    }
    let readable = is_pixel(word) || is_percentage(word) || word.parse::<f32>().is_ok();
    (readable && length_number(word).is_some_and(|number| number >= 0.0)).then_some(word)
}

/// Reads a `letter-spacing` or `word-spacing` value.
///
/// Only `normal` and a pixel length are read, and a negative length is legal:
/// it moves the glyphs closer together.
pub(crate) fn spacing(value: &str) -> Option<&str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("normal") {
        return Some(word);
    }
    (is_pixel(word) && length_number(word).is_some()).then_some(word)
}

/// Reads a `white-space` value: the six keywords the text pass knows.
pub(crate) fn white_space(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    WHITE_SPACES
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// Reads a `text-align` value.
///
/// `start` and `end` need the writing mode, which is horizontal left to right
/// here, so the layout maps them to `left` and `right`.
pub(crate) fn text_align(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    TEXT_ALIGNS
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// The longhands that a simple `font` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Font<'a> {
    /// Size part, in a form the text pass can resolve.
    pub(crate) size: Option<&'a str>,
    /// Line height part, after the `/`.
    pub(crate) line_height: Option<&'a str>,
    /// Weight part, from a keyword.
    pub(crate) weight: Option<&'a str>,
    /// Style part, from `italic` or `oblique`.
    pub(crate) style: Option<&'a str>,
}

/// Reads the parts of a `font` value in its simple form.
///
/// The form is `[style] [weight] size[/line-height] family`, which is what a
/// reftest writes when it names the Ahem font. The family is read but kept
/// nowhere: the engine draws Ahem and has no other font. A value that starts
/// with a system font keyword, or that names no size, returns nothing, so an
/// unreadable value never sets a part by accident.
pub(crate) fn font(value: &str) -> Font<'_> {
    let (head, tail) = value
        .split_once('/')
        .map_or((value, None), |(head, tail)| (head, Some(tail)));
    let mut font = Font::default();
    for word in words(head) {
        if word.eq_ignore_ascii_case("italic") || word.eq_ignore_ascii_case("oblique") {
            font.style = Some(word);
        } else if is_font_weight(word) {
            font.weight = Some(word);
        } else if font.size.is_none() && (is_pixel(word) || is_percentage(word)) {
            font.size = Some(word);
        } else if font.size.is_some() {
            // The family starts here, and the crate keeps no font family.
            break;
        } else {
            return Font::default();
        }
    }
    if font.size.is_none() {
        return Font::default();
    }
    if let Some(tail) = tail {
        let Some(line) = words(tail).next().and_then(line_height) else {
            return Font::default();
        };
        font.line_height = Some(line);
    }
    font
}

/// Reports whether a word of a `font` value is a weight.
fn is_font_weight(word: &str) -> bool {
    FONT_WEIGHTS
        .iter()
        .any(|weight| weight.eq_ignore_ascii_case(word))
        || word
            .parse::<u16>()
            .is_ok_and(|weight| (1..=1000).contains(&weight))
}

/// Returns the number of a length, with its `px` or `%` suffix removed.
fn length_number(word: &str) -> Option<f32> {
    let number = word
        .strip_suffix("px")
        .or_else(|| word.strip_suffix("PX"))
        .or_else(|| word.strip_suffix('%'))
        .unwrap_or(word);
    number
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite())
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
