//! The text style of one element, in Ahem metrics.
//!
//! A style holds what the text pass needs: the font size, which is also the
//! width and the height of a glyph, the line height, the two spacing values,
//! the color and the `white-space` mode.
//!
//! `font-size` inherits as computed text, so a child whose text equals its
//! parent's inherits the parent size. Resolving the same declaration a second
//! time would multiply a relative size, as `body { font-size: 2em }` shows.

use crate::{Decoration, color, pixel};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Font size of `medium`, the initial value, in CSS pixels.
const MEDIUM: f32 = 16.0;

/// Multiplier of `line-height: normal`.
const NORMAL_LINE_HEIGHT: f32 = 1.2;

/// How `white-space` treats spaces, line feeds and wrapping.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum WhiteSpace {
    /// Collapse white space, wrap at a space.
    Normal,
    /// Collapse white space, never wrap.
    NoWrap,
    /// Keep spaces and line feeds, never wrap.
    Pre,
    /// Keep spaces and line feeds, wrap at a space.
    PreWrap,
    /// Collapse spaces, keep line feeds, wrap at a space.
    PreLine,
    /// Keep everything, wrap at a space.
    BreakSpaces,
}

impl WhiteSpace {
    /// Reads a `white-space` value; an unknown one is `normal`.
    fn read(text: &str) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("nowrap") {
            Self::NoWrap
        } else if text.eq_ignore_ascii_case("pre") {
            Self::Pre
        } else if text.eq_ignore_ascii_case("pre-wrap") {
            Self::PreWrap
        } else if text.eq_ignore_ascii_case("pre-line") {
            Self::PreLine
        } else if text.eq_ignore_ascii_case("break-spaces") {
            Self::BreakSpaces
        } else {
            Self::Normal
        }
    }

    /// True when a space keeps its place, even at the start of a line.
    pub(super) fn keeps_spaces(self) -> bool {
        matches!(self, Self::Pre | Self::PreWrap | Self::BreakSpaces)
    }

    /// True when a line feed starts a new line.
    pub(super) fn keeps_newlines(self) -> bool {
        !matches!(self, Self::Normal | Self::NoWrap)
    }

    /// True when a line breaks at the content width.
    pub(super) fn wraps(self) -> bool {
        !matches!(self, Self::Pre | Self::NoWrap)
    }
}

/// The style of one stretch of inline text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct TextStyle {
    /// Font size in CSS pixels, which is the width and the height of a glyph.
    pub(super) font_size: f32,
    /// Height of the line box this text asks for, in CSS pixels.
    pub(super) line_height: f32,
    /// Extra space after every character, in CSS pixels.
    letter_spacing: f32,
    /// Extra space of a space, in CSS pixels.
    word_spacing: f32,
    /// Text color as 8-bit sRGB with straight alpha.
    pub(super) color: [u8; 4],
    /// How the text treats white space.
    pub(super) white_space: WhiteSpace,
    /// True when a word wider than its line breaks inside a word, from
    /// `overflow-wrap: break-word` or `anywhere`.
    pub(super) break_words: bool,
    /// True when any word breaks between two characters, from
    /// `word-break: break-all`.
    pub(super) break_all: bool,
    /// Decoration lines of this text, from `text-decoration-*`.
    pub(super) decoration: Option<Decoration>,
}

impl TextStyle {
    /// Reads the text properties of one element whose font size is resolved.
    fn read(style: Option<&ComputedStyle<'_>>, font_size: f32) -> Self {
        let Some(style) = style else {
            return Self {
                font_size,
                line_height: font_size * NORMAL_LINE_HEIGHT,
                letter_spacing: 0.0,
                word_spacing: 0.0,
                color: [0, 0, 0, 255],
                white_space: WhiteSpace::Normal,
                break_words: false,
                break_all: false,
                decoration: None,
            };
        };
        let color = color::parse(style.get(PropertyId::Color)).unwrap_or([0, 0, 0, 255]);
        Self {
            font_size,
            line_height: line_height(style.get(PropertyId::LineHeight), font_size),
            letter_spacing: spacing(style.get(PropertyId::LetterSpacing)),
            word_spacing: spacing(style.get(PropertyId::WordSpacing)),
            color,
            white_space: WhiteSpace::read(style.get(PropertyId::WhiteSpace)),
            break_words: breaks(style.get(PropertyId::OverflowWrap), &["break-word", "anywhere"]),
            break_all: breaks(style.get(PropertyId::WordBreak), &["break-all"]),
            decoration: decoration(style, color, font_size),
        }
    }

    /// The advance of one glyph: the font size plus the letter spacing.
    pub(super) fn glyph_width(self) -> f32 {
        (self.font_size + self.letter_spacing).max(0.0)
    }

    /// The letter spacing this style adds after a character.
    ///
    /// CSS does not add it at the end of a line, so a line drops it from its
    /// last glyph.
    pub(super) fn spacing_after(self) -> f32 {
        self.letter_spacing.max(0.0)
    }

    /// The advance of one space, which paints nothing in Ahem.
    pub(super) fn space_width(self) -> f32 {
        (self.font_size + self.letter_spacing + self.word_spacing).max(0.0)
    }
}

/// Returns the text style of a block, with its font size resolved.
///
/// The chain of ancestors is walked from the root, because a `font-size` in
/// `em` or `%` needs the size of its parent.
pub(super) fn block_style(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> (TextStyle, String) {
    let mut chain = Vec::new();
    let mut current = Some(node);
    while let Some(node) = current {
        chain.push(node);
        current = document.node(node).and_then(|node| node.parent());
    }
    chain.reverse();
    let mut size = MEDIUM;
    let mut text = String::from("medium");
    for node in chain {
        let (next, next_text) = resolve_size(styles.get(node), size, &text);
        size = next;
        text = next_text;
    }
    (TextStyle::read(styles.get(node), size), text)
}

/// Resolves the text style of one inline element against its parent.
pub(super) fn resolve(
    style: Option<&ComputedStyle<'_>>,
    parent: &TextStyle,
    parent_text: &str,
) -> (TextStyle, String) {
    let (size, text) = resolve_size(style, parent.font_size, parent_text);
    (TextStyle::read(style, size), text)
}

/// Resolves a `font-size` against the size of the parent, with its text.
fn resolve_size(
    style: Option<&ComputedStyle<'_>>,
    parent: f32,
    parent_text: &str,
) -> (f32, String) {
    let Some(style) = style else {
        return (parent, parent_text.to_owned());
    };
    let text = style.get(PropertyId::FontSize).trim().to_owned();
    if text == parent_text {
        return (parent, text);
    }
    (font_size(&text, parent), text)
}

/// Reads a font size, relative to the parent size when it has no pixel unit.
fn font_size(text: &str, parent: f32) -> f32 {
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
fn line_height(text: &str, font_size: f32) -> f32 {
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
    if let Ok(factor) = text.parse::<f32>() {
        // A number without a unit multiplies the font size, as CSS says.
        return (font_size * factor).max(0.0);
    }
    font_size * NORMAL_LINE_HEIGHT
}

/// Reads `letter-spacing` or `word-spacing`: a pixel length or nothing.
fn spacing(text: &str) -> f32 {
    pixel(text.trim()).unwrap_or(0.0)
}

/// Reports whether a property holds one of the given keywords.
fn breaks(text: &str, keywords: &[&str]) -> bool {
    text.split_whitespace()
        .any(|word| keywords.iter().any(|keyword| word.eq_ignore_ascii_case(keyword)))
}

/// Reads the decoration lines of one stretch of text.
///
/// A `currentcolor` decoration takes the color of the text itself, which is
/// close to CSS: the declaring element owns the color, and an inherited
/// decoration on a child uses the child color.
fn decoration(style: &ComputedStyle<'_>, color: [u8; 4], font_size: f32) -> Option<Decoration> {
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
        text => pixel(text).map_or(automatic, |value| value.max(1.0)),
    };
    Some(Decoration {
        underline,
        overline,
        line_through,
        color,
        thickness,
    })
}

/// How a line is placed in the content box of its block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Alignment {
    /// Lines start at the left edge.
    Left,
    /// Lines are centred.
    Center,
    /// Lines end at the right edge.
    Right,
    /// Lines fill the content box, except the last one.
    Justify,
}

/// Reads `text-align`.
pub(super) fn alignment(style: Option<&ComputedStyle<'_>>) -> Alignment {
    let Some(style) = style else {
        return Alignment::Left;
    };
    let text = style.get(PropertyId::TextAlign);
    if text.eq_ignore_ascii_case("center") {
        Alignment::Center
    } else if text.eq_ignore_ascii_case("right") || text.eq_ignore_ascii_case("end") {
        Alignment::Right
    } else if text.eq_ignore_ascii_case("justify") {
        Alignment::Justify
    } else {
        Alignment::Left
    }
}

/// Reads `text-indent` of the first line of a block of the given width.
///
/// A pixel length and a percentage of the content width are read, and a
/// negative value moves the line to the left, as CSS allows. An `em` value
/// needs the font size of the block and stays zero for now.
pub(super) fn text_indent(style: Option<&ComputedStyle<'_>>, width: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let text = style.get(PropertyId::TextIndent);
    let first = text.split_whitespace().next().unwrap_or("0px");
    if let Some(percent) = first.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return width * value / 100.0;
        }
    }
    pixel(first).unwrap_or(0.0)
}
