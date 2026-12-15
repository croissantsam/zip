//! The text style of one element, in Ahem metrics.
//!
//! A style holds what the text pass needs: the font size, which is also the
//! width and the height of a glyph, the line height, the two spacing values,
//! the color and the `white-space` mode.
//!
//! `font-size` inherits as computed text, so a child whose text equals its
//! parent's inherits the parent size. Resolving the same declaration a second
//! time would multiply a relative size, as `body { font-size: 2em }` shows.

mod rtl;
mod value;

pub(super) use rtl::is_rtl;

use crate::types::InlinePaint;
use crate::{Decoration, color, pixel};
use value::{
    MEDIUM, NORMAL_LINE_HEIGHT, breaks, decoration, font_size, inline_paint, inset, line_height,
    spacing, tab_size, underline_offset,
};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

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

/// One `text-decoration-inset` value: a pixel length or a share of the line.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Inset {
    /// A length in CSS pixels.
    Px(f32),
    /// A fraction of the line width.
    Percent(f32),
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
    /// Decoration lines of this text, from `text-decoration-*`.
    pub(super) decoration: Option<Decoration>,
    /// Number of character cells between two tab stops, from `tab-size`.
    tab_size: f32,
    /// Vertical offset of the underline and the overline, in CSS pixels.
    underline_offset: f32,
    /// `[start, end]` shortening of the decoration lines.
    inset: [Inset; 2],
    /// What the inline element paints behind this text, when it declares a
    /// background or a border.
    pub(super) paint: Option<InlinePaint>,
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
                decoration: None,
                tab_size: 8.0,
                underline_offset: 0.0,
                inset: [Inset::Px(0.0), Inset::Px(0.0)],
                paint: None,
            };
        };
        let color = color::parse(style.get(PropertyId::Color)).unwrap_or([0, 0, 0, 255]);
        let decoration = decoration(style, color, font_size).map(|mut decoration| {
            decoration.offset =
                underline_offset(style.get(PropertyId::TextUnderlineOffset), font_size);
            decoration
        });
        Self {
            font_size,
            line_height: line_height(style.get(PropertyId::LineHeight), font_size),
            letter_spacing: spacing(style.get(PropertyId::LetterSpacing), font_size),
            word_spacing: spacing(style.get(PropertyId::WordSpacing), font_size),
            color,
            white_space: WhiteSpace::read(style.get(PropertyId::WhiteSpace)),
            decoration,
            tab_size: tab_size(style.get(PropertyId::TabSize), font_size),
            underline_offset: underline_offset(
                style.get(PropertyId::TextUnderlineOffset),
                font_size,
            ),
            inset: inset(style.get(PropertyId::TextDecorationInset)),
            paint: inline_paint(style, color),
        }
    }

    /// The advance of a tab written at `position` of its line box.
    ///
    /// A tab reaches the next tab stop, and the stops sit every `tab_size`
    /// character cells from the start of the line box, as CSS says. The
    /// position includes the `text-indent` of the line.
    pub(super) fn tab_advance(self, position: f32) -> f32 {
        let stop = (self.tab_size * self.font_size).max(1.0);
        let next = ((position / stop).floor() + 1.0) * stop;
        (next - position).max(0.0)
    }

    /// Resolves the shortening of the decoration lines against a line width.
    pub(super) fn resolved_inset(self, width: f32) -> [f32; 2] {
        self.inset.map(|value| match value {
            Inset::Px(pixels) => pixels.max(0.0),
            Inset::Percent(share) => (width * share).max(0.0),
        })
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
    // The box of a block paints its own background and border, so its text
    // runs must not paint a second fragment around themselves.
    let mut style = TextStyle::read(styles.get(node), size);
    style.paint = None;
    (style, text)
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

/// How a line is placed in the content box of its block.
///
/// The start and the end follow the direction of the text: the start edge is
/// the left one of a left to right block and the right one of a right to left
/// block. The emitter mirrors the glyphs of a right to left line, so the
/// offsets below are always measured from the start edge.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Alignment {
    /// Lines start at the start edge.
    Start,
    /// Lines are centred.
    Center,
    /// Lines end at the end edge.
    End,
    /// Lines fill the content box, except the last one.
    Justify,
}

/// Reads `text-align-last`, when it names an alignment of its own.
///
/// `auto` and a value the reader does not know keep the alignment of the other
/// lines, which is what `auto` means.
pub(super) fn last_alignment(style: Option<&ComputedStyle<'_>>, rtl: bool) -> Option<Alignment> {
    let style = style?;
    let text = style.get(PropertyId::TextAlignLast);
    if text.eq_ignore_ascii_case("auto") {
        return None;
    }
    Some(Alignment::read(text, rtl))
}

impl Alignment {
    /// Reads an alignment keyword; an unknown one starts at the start edge.
    ///
    /// `left` and `right` name a physical edge, so they swap in a right to
    /// left block, while `start` and `end` name the logical one.
    fn read(text: &str, rtl: bool) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("center") {
            Self::Center
        } else if text.eq_ignore_ascii_case("justify") || text.eq_ignore_ascii_case("justify-all") {
            Self::Justify
        } else if text.eq_ignore_ascii_case("start") {
            Self::Start
        } else if text.eq_ignore_ascii_case("end") {
            Self::End
        } else if text.eq_ignore_ascii_case("left") {
            if rtl { Self::End } else { Self::Start }
        } else if text.eq_ignore_ascii_case("right") {
            if rtl { Self::Start } else { Self::End }
        } else {
            Self::Start
        }
    }
}

/// Reads `text-align` with the direction of the block.
pub(super) fn alignment(style: Option<&ComputedStyle<'_>>, rtl: bool) -> Alignment {
    match style {
        Some(style) => Alignment::read(style.get(PropertyId::TextAlign), rtl),
        None => Alignment::Start,
    }
}

/// How far `text-indent` moves the first line and the lines after it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Indent {
    /// Indent of the first line of the block, in CSS pixels.
    pub(super) first: f32,
    /// Indent of every other line, in CSS pixels.
    pub(super) rest: f32,
}

impl Indent {
    /// No indent, for the content of a control or a nested box.
    pub(super) fn none() -> Self {
        Self {
            first: 0.0,
            rest: 0.0,
        }
    }
}

/// Reads `text-indent` of a block of the given width.
///
/// A pixel length, a percentage of the content width and an `em` length are
/// read, and a negative value moves the line to the left, as CSS allows. The
/// `hanging` keyword moves the value to every line but the first, and
/// `each-line` is read but has no effect until the pass knows where a forced
/// break starts a new block of lines.
pub(super) fn text_indent(style: Option<&ComputedStyle<'_>>, width: f32, font_size: f32) -> Indent {
    let Some(style) = style else {
        return Indent::default();
    };
    let text = style.get(PropertyId::TextIndent);
    let mut value = 0.0;
    let mut hanging = false;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("hanging") {
            hanging = true;
        } else if word.eq_ignore_ascii_case("each-line") {
            continue;
        } else {
            value = indent_value(word, width, font_size);
        }
    }
    if hanging {
        Indent {
            first: 0.0,
            rest: value,
        }
    } else {
        Indent {
            first: value,
            rest: 0.0,
        }
    }
}

/// Reads one `text-indent` length against the content width and the font size.
fn indent_value(word: &str, width: f32, font_size: f32) -> f32 {
    if let Some(percent) = word.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return width * value / 100.0;
        }
    }
    if word.ends_with("em") {
        return spacing(word, font_size);
    }
    pixel(word).unwrap_or(0.0)
}

/// Reads `text-box-trim`: which end of the block drops its half-leading.
///
/// The reader keeps the two keywords it draws. `none`, an empty value and a
/// word it does not know trim nothing, so a page never loses its leading by
/// accident.
pub(super) fn text_box_trim(style: Option<&ComputedStyle<'_>>) -> (bool, bool) {
    let Some(style) = style else {
        return (false, false);
    };
    let text = style.get(PropertyId::TextBoxTrim);
    let start = breaks(text, &["trim-start", "trim-both"]);
    let end = breaks(text, &["trim-end", "trim-both"]);
    (start, end)
}
