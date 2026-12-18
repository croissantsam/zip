//! The text style of one element, in Ahem metrics.
//!
//! A style holds what the text pass needs: the font size, which is also the
//! width and the height of a glyph, the line height, the two spacing values,
//! the color and the `white-space` mode.
//!
//! `font-size` inherits as computed text, so a child whose text equals its
//! parent's inherits the parent size. Resolving the same declaration a second
//! time would multiply a relative size, as `body { font-size: 2em }` shows.

mod align;
mod rtl;
mod value;

pub(super) use align::{Alignment, alignment, justifies_all, last_alignment};
pub(super) use rtl::{is_rtl, is_rtl_character};

use crate::font::FontSet;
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

/// How `text-transform` changes the characters of a text run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum TextTransform {
    /// No change.
    None,
    /// Uppercase every letter.
    Uppercase,
    /// Lowercase every letter.
    Lowercase,
    /// Uppercase the first letter of every word.
    Capitalize,
    /// Map ASCII spaces and printable characters to their full-width forms.
    FullWidth,
    /// Map a single MathML identifier character to Mathematical Italic.
    MathAuto,
}

/// Which font a stretch of text draws with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum FaceKind {
    /// Ahem, the test font of WPT: a square of the font size per glyph.
    Ahem,
    /// A real face registered on the page, by its index.
    Face(u16),
}

/// The style of one stretch of inline text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct TextStyle {
    /// Font size in CSS pixels, which is the width and the height of a glyph.
    pub(super) font_size: f32,
    /// The face the text draws with.
    pub(super) face: FaceKind,
    /// Height of the line box this text asks for, in CSS pixels.
    pub(super) line_height: f32,
    /// Extra space after every character, in CSS pixels.
    letter_spacing: f32,
    /// Extra space of a space, in CSS pixels.
    word_spacing: f32,
    /// Text color as 8-bit sRGB with straight alpha.
    pub(super) color: [u8; 4],
    /// False when `visibility` is `hidden` or `collapse`.
    pub(super) visible: bool,
    /// How the text treats white space.
    pub(super) white_space: WhiteSpace,
    /// True when a word may break between two glyphs to avoid overflow, from
    /// `overflow-wrap` or `word-break`.
    pub(super) break_words: bool,
    /// True when a break is allowed between any two glyphs, as `word-break:
    /// break-all` or `line-break: anywhere` asks.
    pub(super) break_anywhere: bool,
    /// True when a break is allowed before a preserved space, as
    /// `overflow-wrap: break-word` or `line-break: anywhere` asks.
    pub(super) break_space: bool,
    /// True when a break between two glyphs lowers the min-content width.
    pub(super) breaks_min_content: bool,
    /// Character case and width transform.
    pub(super) transform: TextTransform,
    /// True when `unicode-bidi: bidi-override` forces the base direction.
    pub(super) bidi_override: bool,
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
    /// Left padding of the inline element, in CSS pixels.
    pub(super) left_padding: f32,
    /// Right padding of the inline element, in CSS pixels.
    pub(super) right_padding: f32,
    /// Left margin of the inline element, in CSS pixels; negative pulls in.
    pub(super) left_margin: f32,
    /// Right margin of the inline element, in CSS pixels; negative pulls in.
    pub(super) right_margin: f32,
    /// Left border width of the inline element, in CSS pixels.
    pub(super) left_border: f32,
    /// Right border width of the inline element, in CSS pixels.
    pub(super) right_border: f32,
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
    fn read(style: Option<&ComputedStyle<'_>>, font_size: f32, fonts: &FontSet) -> Self {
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

    /// The advance of one glyph of `character`, spacing included.
    pub(super) fn glyph_width(self, character: char, fonts: &FontSet) -> f32 {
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
    pub(super) fn spacing_after(self) -> f32 {
        self.letter_spacing.max(0.0)
    }

    /// The width of the glyph itself, without the letter spacing that follows
    /// it. A line can end after this width: its spacing falls off the end.
    pub(super) fn glyph_body(self, character: char, fonts: &FontSet) -> f32 {
        self.glyph_width(character, fonts) - self.spacing_after()
    }

    /// The width of a space without the letter spacing that follows it.
    pub(super) fn space_body(self, fonts: &FontSet) -> f32 {
        (self.space_width(fonts) - self.spacing_after()).max(0.0)
    }

    /// The advance of one space, which paints nothing in Ahem.
    pub(super) fn space_width(self, fonts: &FontSet) -> f32 {
        let body = match self.face {
            FaceKind::Ahem => self.font_size,
            FaceKind::Face(id) => fonts.advance(id, ' ', self.font_size),
        };
        (body + self.letter_spacing + self.word_spacing).max(0.0)
    }

    /// The real face of the style, or `None` for synthetic Ahem glyphs.
    pub(super) fn face_id(self) -> Option<u16> {
        match self.face {
            FaceKind::Ahem => None,
            FaceKind::Face(id) => Some(id),
        }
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
    fonts: &FontSet,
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
    let mut style = TextStyle::read(styles.get(node), size, fonts);
    style.paint = None;
    style.left_padding = 0.0;
    style.right_padding = 0.0;
    style.left_margin = 0.0;
    style.right_margin = 0.0;
    style.left_border = 0.0;
    style.right_border = 0.0;
    // A `pre` element keeps its white space by the user agent stylesheet.
    if style.white_space == WhiteSpace::Normal
        && document
            .node(node)
            .and_then(|node| node.as_element())
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("pre"))
    {
        style.white_space = WhiteSpace::Pre;
    }
    (style, text)
}

/// Resolves the text style of one inline element against its parent.
pub(super) fn resolve(
    style: Option<&ComputedStyle<'_>>,
    parent: &TextStyle,
    parent_text: &str,
    fonts: &FontSet,
) -> (TextStyle, String) {
    let (size, text) = resolve_size(style, parent.font_size, parent_text);
    (TextStyle::read(style, size, fonts), text)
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

/// How far `text-indent` moves the first line and the lines after it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Indent {
    /// Indent of the first line of the block, in CSS pixels.
    pub(super) first: f32,
    /// Indent of a line after a soft wrap, in CSS pixels.
    pub(super) rest: f32,
    /// Indent of a line after a forced break, in CSS pixels.
    pub(super) after_break: f32,
    /// True when `hanging-punctuation: first` is set.
    pub(super) hang_first: bool,
    /// True when `hanging-punctuation: last` is set.
    pub(super) hang_last: bool,
}

impl Indent {
    /// No indent, for the content of a control or a nested box.
    pub(super) fn none() -> Self {
        Self {
            first: 0.0,
            rest: 0.0,
            after_break: 0.0,
            hang_first: false,
            hang_last: false,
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
    let mut each_line = false;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("hanging") {
            hanging = true;
        } else if word.eq_ignore_ascii_case("each-line") {
            each_line = true;
        } else {
            value = indent_value(word, width, font_size);
        }
    }
    let first = if hanging { 0.0 } else { value };
    let rest = if hanging { value } else { 0.0 };
    let after_break = if hanging && each_line {
        0.0
    } else if hanging || each_line {
        value
    } else {
        0.0
    };
    let hanging = style.get(PropertyId::HangingPunctuation);
    let hang_first = hanging
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("first"));
    let hang_last = hanging
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("last"));
    Indent {
        first,
        rest,
        after_break,
        hang_first,
        hang_last,
    }
}

/// Reads one `text-indent` length against the content width and the font size.
fn indent_value(word: &str, width: f32, font_size: f32) -> f32 {
    if let Some(percent) = word.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return width * value / 100.0;
        }
    }
    if word.ends_with("em") || word.ends_with("ch") || word.ends_with("rem") {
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
