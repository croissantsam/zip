//! The box of a `textarea` control in the text pass.
//!
//! A `textarea` is a form control, not inline text: its content is its own
//! text, laid out inside a box of its declared size, or of `cols` columns by
//! `rows` rows when the page declares no size. The slice paints no control box,
//! so the text of the control is laid out at the start edge of that box.

use super::collect::{Token, append};
use super::style::TextStyle;
use zip_style::{ComputedStyle, PropertyId};

/// A `textarea` control placed in the inline content of a block.
#[derive(Clone, Debug)]
pub(super) struct Control {
    /// Style of the text inside the control.
    pub(super) style: TextStyle,
    /// The content of the control, as the page wrote it.
    pub(super) text: String,
    /// Width of the content box, in CSS pixels.
    pub(super) width: f32,
    /// Height of the content box, in CSS pixels.
    pub(super) height: f32,
}

impl Control {
    /// Reads the box of one control.
    ///
    /// A declared `width` or `height` wins, against `base` for a percentage;
    /// without one the control is `cols` characters wide and `rows` lines tall,
    /// which is what HTML asks for.
    pub(super) fn read(
        style: TextStyle,
        computed: Option<&ComputedStyle<'_>>,
        base: f32,
        cols: f32,
        rows: f32,
        text: String,
    ) -> Self {
        let width = crate::length_px(computed, PropertyId::Width, base)
            .unwrap_or_else(|| cols.max(1.0) * style.glyph_width());
        let height = crate::length_px(computed, PropertyId::Height, base)
            .unwrap_or_else(|| rows.max(1.0) * style.line_height);
        Self {
            style,
            text,
            width,
            height,
        }
    }

    /// The tokens of the text inside the control.
    ///
    /// HTML drops one line feed right after `<textarea>`, and the rest is the
    /// content of the control, read with the white space rules of its style.
    pub(super) fn tokens(&self) -> Vec<Token> {
        let mut tokens = Vec::new();
        let mut pending = false;
        let text = self.text.strip_prefix('\n').unwrap_or(&self.text);
        append(text, &self.style, &mut tokens, &mut pending);
        tokens
    }
}
