//! Word placement and line breaking inside a word.

use super::super::collect::Token;
use super::Builder;
use super::close::finish;
use super::punct::{breaks_between, closes, opens};
use super::types::Placed;

impl Builder<'_> {
    /// Places one word, which wraps on its own white space or between glyphs.
    pub(super) fn word(
        &mut self,
        word: &[(char, super::super::style::TextStyle)],
        index: usize,
        after_glue: bool,
    ) {
        let total: f32 = word
            .iter()
            .map(|(character, style)| style.glyph_width(*character, self.fonts))
            .sum::<f32>()
            - word.last().map_or(0.0, |(_, style)| style.spacing_after());
        let wraps = word
            .first()
            .is_some_and(|(_, style)| style.white_space.wraps());
        let trailing_edge = self
            .tokens
            .get(index + 1)
            .is_some_and(|next| matches!(next, Token::Edge { width, .. } if *width != 0.0));
        let closing = self.indent.hang_last
            && !trailing_edge
            && word.iter().all(|(character, _)| closes(*character));
        let start_hang = if self.indent.hang_first {
            self.line
                .placed
                .first()
                .filter(|placed| {
                    placed.character.is_some_and(opens) && placed.style.left_border <= 0.0
                })
                .map_or(0.0, |placed| placed.width)
        } else {
            0.0
        };
        let end_hang = if self.indent.hang_last && !trailing_edge && self.lines.is_empty() {
            word.last()
                .filter(|(character, _)| closes(*character))
                .map_or(0.0, |(character, style)| {
                    style.glyph_width(*character, self.fonts)
                })
        } else {
            0.0
        };
        if (wraps || self.opportunity)
            && !after_glue
            && !self.line.placed.is_empty()
            && (self.hung || self.line.width + total - start_hang - end_hang > self.width)
            && !closing
        {
            finish(&mut self.lines, &mut self.line, self.fonts);
            self.line.width = self.indent.rest;
            self.hung = false;
            self.break_at = None;
        }
        self.opportunity = false;
        // A word that does not fit breaks between two characters only
        // when `overflow-wrap` or `word-break` asks for it, or between
        // two wide glyphs. After a glue space the first glyph stays
        // with it, and a later break needs an opportunity between the
        // two glyphs.
        for (position, (character, style)) in word.iter().enumerate() {
            let advance = style.glyph_width(*character, self.fonts);
            let wide_break = position > 0 && breaks_between(word[position - 1].0, *character);
            let may_break = if after_glue {
                wide_break
            } else {
                style.break_words || wide_break
            };
            if wraps
                && may_break
                && !self.line.placed.is_empty()
                && self.line.width + style.glyph_body(*character, self.fonts) > self.width
                && !(self.indent.hang_last && !trailing_edge && closes(*character))
            {
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
                self.break_at = None;
            }
            self.hung = false;
            let x = self.line.width;
            self.line.placed.push(Placed {
                x,
                width: advance,
                style: *style,
                glyph: true,
                character: Some(*character),
                space: false,
                keep: false,
                glue: false,
                hang: false,
                control: None,
                inline: None,
                dy: 0.0,
            });
            self.line.width += advance;
            self.line.height = self.line.height.max(style.line_height);
        }
    }
}
