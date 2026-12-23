//! The box of a `textarea` control in the text pass.
//!
//! A `textarea` is a form control, not inline text: its content is its own
//! text, laid out inside a box of its declared size, or of `cols` columns by
//! `rows` rows when the page declares no size. The box is an inline-level box,
//! so it takes its room in the line it stands in, and it carries its own
//! border, padding and alignment.

use super::collect::{Pending, Token, Walk, append};
use super::style::{Alignment, TextStyle, alignment, is_rtl};
use crate::font::FontSet;
use crate::types::InlinePaint;
use zip_dom::NodeId;
use zip_style::{ComputedStyle, PropertyId};

/// A `textarea` control placed in the inline content of a block.
#[derive(Clone, Debug)]
pub(crate) struct Control {
    /// Style of the text inside the control.
    pub(super) style: TextStyle,
    /// The content of the control, as the page wrote it.
    pub(super) text: String,
    /// Width of the content box, in CSS pixels.
    pub(super) width: f32,
    /// Height of the content box, in CSS pixels.
    pub(super) height: f32,
    /// The border and the padding of the control box, when it paints any.
    pub(super) paint: Option<InlinePaint>,
    /// Alignment of the text inside the control.
    pub(super) align: Alignment,
    /// True when the text inside the control runs right to left.
    pub(super) rtl: bool,
    /// True when the control clips its content to its padding box.
    clips: bool,
}

impl Control {
    /// Reads the box of one control.
    ///
    /// A declared `width` or `height` wins, against `base` for a percentage;
    /// without one the control is `cols` characters wide and `rows` lines tall,
    /// which is what HTML asks for. The declaration sizes the content box, so
    /// the border and the padding grow the box around it.
    pub(super) fn read(
        walk: &Walk<'_, '_, '_>,
        node: NodeId,
        style: TextStyle,
        computed: Option<&ComputedStyle<'_>>,
        cols: f32,
        rows: f32,
        text: String,
    ) -> Self {
        let document = walk.document;
        let styles = walk.styles;
        let base = walk.base;
        let fonts = walk.fonts;
        let width = crate::length_px(computed, PropertyId::Width, base)
            .unwrap_or_else(|| cols.max(1.0) * style.glyph_width('0', fonts));
        let height = crate::length_px(computed, PropertyId::Height, base)
            .unwrap_or_else(|| rows.max(1.0) * style.line_height);
        let rtl = is_rtl(document, styles, node);
        let clips = crate::clips(computed);
        let paint = style.paint;
        let mut inner = style;
        // The control paints its own box; its inner text must not paint a
        // second copy of the border and the background around every run.
        inner.paint = None;
        Self {
            style: inner,
            text,
            width: width.max(0.0),
            height: height.max(0.0),
            paint,
            align: alignment(computed, rtl),
            rtl,
            clips,
        }
    }

    /// True when the control clips its content to its padding box.
    pub(super) fn clips(&self) -> bool {
        self.clips
    }

    /// Width of the border on each side: `top`, `right`, `bottom`, `left`.
    pub(super) fn border(&self) -> [f32; 4] {
        self.paint.map_or([0.0; 4], |paint| paint.border_widths)
    }

    /// Padding of the box: `top`, `right`, `bottom`, `left`.
    pub(super) fn padding(&self) -> [f32; 4] {
        self.paint.map_or([0.0; 4], |paint| paint.padding)
    }

    /// Width of the border box, padding and border included.
    pub(super) fn outer_width(&self) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.width + padding[1] + padding[3] + border[1] + border[3]
    }

    /// Height of the border box, padding and border included.
    pub(super) fn outer_height(&self) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.height + padding[0] + padding[2] + border[0] + border[2]
    }

    /// Offset of the content box from the top left corner of the border box.
    pub(super) fn inner_origin(&self) -> (f32, f32) {
        let padding = self.padding();
        let border = self.border();
        (border[3] + padding[3], border[0] + padding[0])
    }

    /// The tokens of the text inside the control.
    ///
    /// HTML drops one line feed right after `<textarea>`, and the rest is the
    /// content of the control, read with the white space rules of its style.
    pub(super) fn tokens(&self, fonts: &FontSet) -> Vec<Token> {
        let mut tokens = Vec::new();
        let mut pending = Pending::default();
        let text = self.text.strip_prefix('\n').unwrap_or(&self.text);
        append(text, &self.style, fonts, &mut tokens, &mut pending);
        tokens
    }
}
