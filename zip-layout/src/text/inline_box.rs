//! The box of an element whose `display` is `inline-block`.
//!
//! The element takes a box in the line, like a `textarea` control, but its
//! content is the inline content of the element itself: text, inline elements
//! and `<br>`. A declared `width` or `height` sizes the content box; without a
//! width the box is as wide as its content, and without a height it is as tall
//! as its lines. A block child of the box is not laid out here, and the box
//! counts no margin: this slice reads neither.

use super::collect::{Token, collect};
use super::lines;
use super::style::{Alignment, Indent, TextStyle};
use crate::types::InlinePaint;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// The `vertical-align` of an inline box, as far as the slice reads it.
///
/// `baseline`, `top` and `text-top` keep the top of the box at the top of the
/// line box, which is where a box stands today; the true baseline of the
/// glyphs is not separated from the top yet.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Vertical {
    /// The top of the box at the top of the line box.
    Top,
    /// The bottom of the box at the bottom of the line box.
    Bottom,
    /// The box centred in the line box.
    Middle,
    /// Raised by a length in CSS pixels; a negative value lowers the box.
    Raise(f32),
}

impl Vertical {
    /// Reads `vertical-align`; a percentage is a share of the line height.
    pub(super) fn read(style: Option<&ComputedStyle<'_>>, line_height: f32) -> Self {
        let Some(style) = style else {
            return Self::Top;
        };
        let text = style.get(PropertyId::VerticalAlign).trim();
        if text.eq_ignore_ascii_case("bottom") || text.eq_ignore_ascii_case("text-bottom") {
            Self::Bottom
        } else if text.eq_ignore_ascii_case("middle") {
            Self::Middle
        } else if let Some(percent) = text.strip_suffix('%') {
            match percent.trim().parse::<f32>() {
                Ok(value) => Self::Raise(line_height * value / 100.0),
                Err(_) => Self::Top,
            }
        } else if let Some(pixels) = text.strip_suffix("px") {
            match pixels.trim().parse::<f32>() {
                Ok(value) => Self::Raise(value),
                Err(_) => Self::Top,
            }
        } else {
            Self::Top
        }
    }

    /// Offset of the top of a box of height `outer` in a line box of `line`.
    ///
    /// The offset stays inside the line box. A box that is raised past the top
    /// would make the line box grow upward, which this slice does not do, so
    /// the raise stops at the top edge.
    pub(super) fn offset(self, line: f32, outer: f32) -> f32 {
        let room = (line - outer).max(0.0);
        match self {
            Self::Top => 0.0,
            Self::Bottom => room,
            Self::Middle => room / 2.0,
            Self::Raise(value) => (-value).clamp(0.0, room),
        }
    }
}

/// An inline-level box placed in the line of its block.
#[derive(Clone, Debug)]
pub(super) struct InlineBox {
    /// Style of the text inside the box.
    pub(super) style: TextStyle,
    /// The inline content of the box.
    pub(super) tokens: Vec<Token>,
    /// Declared width of the content box, in CSS pixels.
    width: Option<f32>,
    /// Declared height of the content box, in CSS pixels.
    height: Option<f32>,
    /// The border, the padding and the background of the box.
    pub(super) paint: Option<InlinePaint>,
    /// Alignment of the text inside the box.
    pub(super) align: Alignment,
    /// True when the text inside the box runs right to left.
    pub(super) rtl: bool,
    /// Width of the line the box stands in, which bounds an automatic width.
    available: f32,
    /// Where the box stands in its line: its `vertical-align`.
    vertical: Vertical,
}

impl InlineBox {
    /// Reads the box of one inline-block element and collects its content.
    pub(super) fn read(
        document: &Document,
        styles: &ComputedStyles<'_>,
        node: NodeId,
        parent: &TextStyle,
        parent_text: &str,
        available: f32,
    ) -> Self {
        let computed = styles.get(node);
        let (mut style, text) = super::style::resolve(computed, parent, parent_text);
        // The box paints its own border and background, so the glyphs inside
        // must not paint a second fragment around themselves.
        let paint = style.paint.take();
        let mut tokens = Vec::new();
        let mut pending = false;
        if let Some(current) = document.node(node) {
            for child in current.children() {
                collect(
                    document,
                    styles,
                    *child,
                    &style,
                    &text,
                    available,
                    &mut tokens,
                    &mut pending,
                );
            }
        }
        let rtl = super::style::is_rtl(document, styles, node);
        let vertical = Vertical::read(computed, style.line_height);
        Self {
            style,
            tokens,
            width: crate::length_px(computed, PropertyId::Width, available),
            height: crate::length_px(computed, PropertyId::Height, available),
            paint,
            align: super::style::alignment(computed, rtl),
            rtl,
            available: available.max(0.0),
            vertical,
        }
    }

    /// Width of the content box, in CSS pixels.
    ///
    /// An automatic width is the widest line the content wants, bounded by the
    /// line the box stands in, which is the shrink-to-fit rule.
    pub(super) fn width(&self) -> f32 {
        if let Some(width) = self.width {
            return width.max(0.0);
        }
        let mut line = 0.0f32;
        let mut widest = 0.0f32;
        for token in &self.tokens {
            match token {
                Token::Word(word) => {
                    for (_, style) in word {
                        line += style.glyph_width();
                    }
                }
                Token::Space { style, .. } | Token::Tab { style } => {
                    line += style.space_width();
                }
                Token::Break => {
                    widest = widest.max(line);
                    line = 0.0;
                }
                Token::Control(control) => line += control.outer_width(),
                Token::Inline(inside) => line += inside.outer_width(),
            }
        }
        widest.max(line).min(self.available)
    }

    /// Height of the content box, in CSS pixels.
    pub(super) fn height(&self) -> f32 {
        if let Some(height) = self.height {
            return height.max(0.0);
        }
        let lines = self.lines();
        lines
            .iter()
            .map(|line| {
                if line.height > 0.0 {
                    line.height
                } else {
                    self.style.line_height
                }
            })
            .sum()
    }

    /// The lines of the content, at the width of the content box.
    pub(super) fn lines(&self) -> Vec<lines::Line> {
        lines::build(&self.tokens, self.width().max(0.0), Indent::none())
    }

    /// Where the box stands in its line: its `vertical-align`.
    pub(super) fn vertical(&self) -> Vertical {
        self.vertical
    }

    /// Width of the border, in CSS pixels; zero when the box paints none.
    pub(super) fn border(&self) -> f32 {
        self.paint.map_or(0.0, |paint| paint.border_width)
    }

    /// Padding of the box: `top`, `right`, `bottom`, `left`.
    pub(super) fn padding(&self) -> [f32; 4] {
        self.paint.map_or([0.0; 4], |paint| paint.padding)
    }

    /// Width of the border box, padding and border included.
    pub(super) fn outer_width(&self) -> f32 {
        let padding = self.padding();
        self.width() + padding[1] + padding[3] + 2.0 * self.border()
    }

    /// Height of the border box, padding and border included.
    pub(super) fn outer_height(&self) -> f32 {
        let padding = self.padding();
        self.height() + padding[0] + padding[2] + 2.0 * self.border()
    }

    /// Offset of the content box from the top left corner of the border box.
    pub(super) fn inner_origin(&self) -> (f32, f32) {
        let padding = self.padding();
        (self.border() + padding[3], self.border() + padding[0])
    }
}
