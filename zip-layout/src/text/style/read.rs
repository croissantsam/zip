//! The text style of one stretch of inline text.

use super::value::{
    NORMAL_LINE_HEIGHT, decoration, inline_paint, inset, line_height, spacing, tab_size,
    underline_offset,
};
use super::{FaceKind, Inset, TextTransform, WhiteSpace};
use crate::font::FontSet;
use crate::types::InlinePaint;
use crate::{Decoration, color};
use zip_style::{ComputedStyle, PropertyId};

/// The style of one stretch of inline text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct TextStyle {
    /// Font size in CSS pixels, which is the width and the height of a glyph.
    pub(crate) font_size: f32,
    /// The face the text draws with.
    pub(crate) face: FaceKind,
    /// Height of the line box this text asks for, in CSS pixels.
    pub(crate) line_height: f32,
    /// Extra space after every character, in CSS pixels.
    letter_spacing: f32,
    /// Extra space of a space, in CSS pixels.
    word_spacing: f32,
    /// Text color as 8-bit sRGB with straight alpha.
    pub(crate) color: [u8; 4],
    /// False when `visibility` is `hidden` or `collapse`.
    pub(crate) visible: bool,
    /// How the text treats white space.
    pub(crate) white_space: WhiteSpace,
    /// True when a word may break between two glyphs to avoid overflow, from
    /// `overflow-wrap` or `word-break`.
    pub(crate) break_words: bool,
    /// True when a break is allowed between any two glyphs, as `word-break:
    /// break-all` or `line-break: anywhere` asks.
    pub(crate) break_anywhere: bool,
    /// True when a break is allowed before a preserved space, as
    /// `overflow-wrap: break-word` or `line-break: anywhere` asks.
    pub(crate) break_space: bool,
    /// True when a break between two glyphs lowers the min-content width.
    pub(crate) breaks_min_content: bool,
    /// Character case and width transform.
    pub(crate) transform: TextTransform,
    /// True when `unicode-bidi: bidi-override` forces the base direction.
    pub(crate) bidi_override: bool,
    /// Decoration lines of this text, from `text-decoration-*`.
    pub(crate) decoration: Option<Decoration>,
    /// Number of character cells between two tab stops, from `tab-size`.
    tab_size: f32,
    /// Vertical offset of the underline and the overline, in CSS pixels.
    underline_offset: f32,
    /// `[start, end]` shortening of the decoration lines.
    inset: [Inset; 2],
    /// What the inline element paints behind this text, when it declares a
    /// background or a border.
    pub(crate) paint: Option<InlinePaint>,
    /// Left padding of the inline element, in CSS pixels.
    pub(crate) left_padding: f32,
    /// Right padding of the inline element, in CSS pixels.
    pub(crate) right_padding: f32,
    /// Left margin of the inline element, in CSS pixels; negative pulls in.
    pub(crate) left_margin: f32,
    /// Right margin of the inline element, in CSS pixels; negative pulls in.
    pub(crate) right_margin: f32,
    /// Left border width of the inline element, in CSS pixels.
    pub(crate) left_border: f32,
    /// Right border width of the inline element, in CSS pixels.
    pub(crate) right_border: f32,
}

/// Returns the width of one side of an inline border, in CSS pixels.
fn side_border(
    style: &ComputedStyle<'_>,
    width: PropertyId,
    kind: PropertyId,
    font_size: f32,
) -> f32 {
    let side_style = style.get(kind);
    if !side_style.eq_ignore_ascii_case("none")
        && !side_style.eq_ignore_ascii_case("hidden")
        && !side_style.trim().is_empty()
    {
        return spacing(style.get(width), font_size).max(0.0);
    }
    if border_none(style) {
        0.0
    } else {
        spacing(style.get(PropertyId::BorderWidth), font_size).max(0.0)
    }
}

/// Reports whether a box border has no width or a style that paints nothing.
fn border_none(style: &ComputedStyle<'_>) -> bool {
    let border_style = style.get(PropertyId::BorderStyle);
    border_style.eq_ignore_ascii_case("none")
        || border_style.eq_ignore_ascii_case("hidden")
        || border_style.trim().is_empty()
}

/// Reads `text-transform` into the forms the text pass applies.
fn transform(text: &str) -> TextTransform {
    let text = text.trim();
    if text.eq_ignore_ascii_case("uppercase") {
        TextTransform::Uppercase
    } else if text.eq_ignore_ascii_case("lowercase") {
        TextTransform::Lowercase
    } else if text.eq_ignore_ascii_case("capitalize") {
        TextTransform::Capitalize
    } else if text.eq_ignore_ascii_case("full-width") {
        TextTransform::FullWidth
    } else if text.eq_ignore_ascii_case("math-auto") {
        TextTransform::MathAuto
    } else {
        TextTransform::None
    }
}

/// Picks the face of a text style from its `font-family` list.
///
/// The list is tried in order: `Ahem` picks the synthetic test font, a generic
/// family picks the default font of the page, and a family the page has no
/// font for is skipped. When no family matches, the page default is used, or
/// Ahem when the page has no default font.
fn choose_face(families: &str, fonts: &FontSet) -> FaceKind {
    let default = fonts.default_font();
    for family in families.split(',') {
        let family = family.trim().trim_matches(['"', '\'']).trim();
        if family.eq_ignore_ascii_case("ahem") {
            return FaceKind::Ahem;
        }
        if let Some(id) = fonts.face_for_family(family) {
            return FaceKind::Face(id);
        }
        let generic = family.is_empty()
            || matches!(
                family.to_ascii_lowercase().as_str(),
                "serif"
                    | "sans-serif"
                    | "monospace"
                    | "cursive"
                    | "fantasy"
                    | "system-ui"
                    | "ui-serif"
                    | "ui-sans-serif"
                    | "ui-monospace"
                    | "ui-rounded"
                    | "math"
                    | "emoji"
                    | "fangsong"
                    | "initial"
                    | "inherit"
            );
        if generic && let Some(id) = default {
            return FaceKind::Face(id);
        }
    }
    match default {
        Some(id) => FaceKind::Face(id),
        None => FaceKind::Ahem,
    }
}

impl TextStyle {
    /// Reads the text properties of one element whose font size is resolved.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>, font_size: f32, fonts: &FontSet) -> Self {
        let Some(style) = style else {
            let face = match fonts.default_font() {
                Some(id) => FaceKind::Face(id),
                None => FaceKind::Ahem,
            };
            return Self {
                font_size,
                face,
                line_height: font_size * NORMAL_LINE_HEIGHT,
                letter_spacing: 0.0,
                word_spacing: 0.0,
                color: [0, 0, 0, 255],
                visible: true,
                white_space: WhiteSpace::Normal,
                break_words: false,
                break_anywhere: false,
                break_space: false,
                breaks_min_content: false,
                transform: TextTransform::None,
                bidi_override: false,
                decoration: None,
                tab_size: 8.0,
                underline_offset: 0.0,
                inset: [Inset::Px(0.0), Inset::Px(0.0)],
                paint: None,
                left_padding: 0.0,
                right_padding: 0.0,
                left_margin: 0.0,
                right_margin: 0.0,
                left_border: 0.0,
                right_border: 0.0,
            };
        };
        let color = color::parse(style.get(PropertyId::Color)).unwrap_or([0, 0, 0, 255]);
        let visibility = style.get(PropertyId::Visibility).trim();
        let visible = !visibility.eq_ignore_ascii_case("hidden")
            && !visibility.eq_ignore_ascii_case("collapse");
        let decoration = decoration(style, color, font_size).map(|mut decoration| {
            decoration.offset =
                underline_offset(style.get(PropertyId::TextUnderlineOffset), font_size);
            decoration
        });
        let overflow_wrap = style.get(PropertyId::OverflowWrap);
        let word_break = style.get(PropertyId::WordBreak);
        let break_words = overflow_wrap.eq_ignore_ascii_case("break-word")
            || overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-all")
            || word_break.eq_ignore_ascii_case("break-word");
        let line_break = style.get(PropertyId::LineBreak);
        let break_anywhere = word_break.eq_ignore_ascii_case("break-all")
            || line_break.eq_ignore_ascii_case("anywhere");
        let break_space = overflow_wrap.eq_ignore_ascii_case("break-word")
            || overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-word")
            || line_break.eq_ignore_ascii_case("anywhere");
        let breaks_min_content = overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-all")
            || word_break.eq_ignore_ascii_case("break-word");
        Self {
            font_size,
            face: choose_face(style.get(PropertyId::FontFamily), fonts),
            line_height: line_height(style.get(PropertyId::LineHeight), font_size),
            letter_spacing: spacing(style.get(PropertyId::LetterSpacing), font_size),
            word_spacing: spacing(style.get(PropertyId::WordSpacing), font_size),
            color,
            visible,
            white_space: WhiteSpace::read(style.get(PropertyId::WhiteSpace)),
            break_words,
            break_anywhere,
            break_space,
            breaks_min_content,
            transform: transform(style.get(PropertyId::TextTransform)),
            bidi_override: style
                .get(PropertyId::UnicodeBidi)
                .trim()
                .eq_ignore_ascii_case("bidi-override"),
            decoration,
            tab_size: tab_size(style.get(PropertyId::TabSize), font_size),
            underline_offset: underline_offset(
                style.get(PropertyId::TextUnderlineOffset),
                font_size,
            ),
            inset: inset(style.get(PropertyId::TextDecorationInset)),
            paint: inline_paint(style, color, font_size),
            left_padding: spacing(style.get(PropertyId::PaddingLeft), font_size).max(0.0),
            right_padding: spacing(style.get(PropertyId::PaddingRight), font_size).max(0.0),
            left_margin: spacing(style.get(PropertyId::MarginLeft), font_size),
            right_margin: spacing(style.get(PropertyId::MarginRight), font_size),
            left_border: side_border(
                style,
                PropertyId::BorderLeftWidth,
                PropertyId::BorderLeftStyle,
                font_size,
            ),
            right_border: side_border(
                style,
                PropertyId::BorderRightWidth,
                PropertyId::BorderRightStyle,
                font_size,
            ),
        }
    }

    /// The advance of a tab written at `position` of its line box.
    ///
    /// A tab reaches the next tab stop, and the stops sit every `tab_size`
    /// character cells from the start of the line box, as CSS says. The
    /// position includes the `text-indent` of the line.
    pub(crate) fn tab_advance(self, position: f32) -> f32 {
        let stop = (self.tab_size * self.font_size).max(1.0);
        let next = ((position / stop).floor() + 1.0) * stop;
        (next - position).max(0.0)
    }

    /// Resolves the shortening of the decoration lines against a line width.
    pub(crate) fn resolved_inset(self, width: f32) -> [f32; 2] {
        self.inset.map(|value| match value {
            Inset::Px(pixels) => pixels.max(0.0),
            Inset::Percent(share) => (width * share).max(0.0),
        })
    }

    /// The advance of one glyph of `character`, spacing included.
    pub(crate) fn glyph_width(self, character: char, fonts: &FontSet) -> f32 {
        let body = match self.face {
            FaceKind::Ahem => self.font_size,
            FaceKind::Face(id) => fonts.advance(id, character, self.font_size),
        };
        (body + self.letter_spacing).max(0.0)
    }

    /// The letter spacing this style adds after a character.
    ///
    /// CSS does not add it at the end of a line, so a line drops it from its
    /// last glyph.
    pub(crate) fn spacing_after(self) -> f32 {
        self.letter_spacing.max(0.0)
    }

    /// The width of the glyph itself, without the letter spacing that follows
    /// it. A line can end after this width: its spacing falls off the end.
    pub(crate) fn glyph_body(self, character: char, fonts: &FontSet) -> f32 {
        self.glyph_width(character, fonts) - self.spacing_after()
    }

    /// The width of a space without the letter spacing that follows it.
    pub(crate) fn space_body(self, fonts: &FontSet) -> f32 {
        (self.space_width(fonts) - self.spacing_after()).max(0.0)
    }

    /// The advance of one space, which paints nothing in Ahem.
    pub(crate) fn space_width(self, fonts: &FontSet) -> f32 {
        let body = match self.face {
            FaceKind::Ahem => self.font_size,
            FaceKind::Face(id) => fonts.advance(id, ' ', self.font_size),
        };
        (body + self.letter_spacing + self.word_spacing).max(0.0)
    }

    /// The real face of the style, or `None` for synthetic Ahem glyphs.
    pub(crate) fn face_id(self) -> Option<u16> {
        match self.face {
            FaceKind::Ahem => None,
            FaceKind::Face(id) => Some(id),
        }
    }
}
