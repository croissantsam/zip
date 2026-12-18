//! Spaces, tabs and no-break spaces in the line builder.

use super::super::style::{TextStyle, WhiteSpace};
use super::Builder;
use super::close::{break_before, finish, place, preserved_space};
use super::types::Placed;

impl Builder<'_> {
    /// Places one collapsible or preserved space.
    pub(super) fn space(&mut self, style: TextStyle, keep: bool) {
        if self.line.placed.is_empty() && !keep {
            return;
        }
        let advance = style.space_width(self.fonts);
        if style.white_space.wraps()
            && !self.line.placed.is_empty()
            && self.line.width + style.space_body(self.fonts) > self.width
        {
            if !keep {
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
                self.hung = false;
                self.break_at = None;
                return;
            }
            // A `break-spaces` space that does not fit breaks before
            // itself when `overflow-wrap` or `line-break` allows that,
            // so the space starts the next line.
            if style.white_space == WhiteSpace::BreakSpaces && style.break_space {
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
                self.hung = false;
                place(&mut self.line, style, advance, true, keep, false);
                self.line.width += advance;
                self.break_at = None;
                return;
            }
            // Otherwise the space breaks at the last break opportunity
            // of the line: after a preserved space, or between two
            // glyphs that `word-break` allows to break. The content
            // after that opportunity moves to the next line with the
            // space.
            if style.white_space == WhiteSpace::BreakSpaces
                && let Some(at) = break_before(&self.line.placed)
            {
                let carried = self.line.placed.split_off(at);
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
                self.hung = false;
                for mut placed in carried {
                    placed.x = self.line.width;
                    self.line.width += placed.width;
                    self.line.height = self.line.height.max(placed.style.line_height);
                    self.line.placed.push(placed);
                }
                place(&mut self.line, style, advance, true, keep, false);
                self.line.width += advance;
                self.break_at = None;
                return;
            }
            // A single preserved `break-spaces` space at the end of the
            // line is not wrapped: it stays on the line with its
            // advance and the next token starts a new line.
            if style.white_space == WhiteSpace::BreakSpaces {
                place(&mut self.line, style, advance, true, keep, false);
                self.line.width += advance;
                self.hung = true;
                self.break_at = None;
                return;
            }
            // A lone space that overflows stays on its line and hangs.
            // A preserved space that does not fit hangs at the end of
            // its line: it keeps its advance for its inline background,
            // but adds no width to the line, so the next token starts a
            // new line, as CSS says. Every space of a run hangs the
            // same way.
            place(&mut self.line, style, advance, true, keep, true);
            self.hung = true;
            self.break_at = None;
            return;
        }
        place(&mut self.line, style, advance, true, keep, false);
        self.line.width += advance;
        self.hung = false;
    }

    /// Places a no-break space, which advances but paints nothing.
    pub(super) fn no_break_space(&mut self, style: TextStyle) {
        let advance = style.space_width(self.fonts);
        self.hung = false;
        let x = self.line.width;
        self.line.placed.push(Placed {
            x,
            width: advance,
            style,
            glyph: false,
            character: None,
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
        // A no-break space forbids a break before the following word.
        self.glue = true;
    }

    /// Places a glue space, which forbids a break on both sides.
    pub(super) fn glue_space(&mut self, style: TextStyle) {
        let advance = style.space_width(self.fonts);
        self.hung = false;
        let x = self.line.width;
        self.line.placed.push(Placed {
            x,
            width: advance,
            style,
            glyph: false,
            character: None,
            space: false,
            keep: false,
            glue: true,
            hang: false,
            control: None,
            inline: None,
            dy: 0.0,
        });
        self.line.width += advance;
        self.line.height = self.line.height.max(style.line_height);
        self.glue = true;
    }

    /// Places one tab, which advances to the next tab stop of its line.
    pub(super) fn tab(&mut self, style: TextStyle) {
        // A `break-spaces` tab after a hanging one starts a new line,
        // because its own space is a break opportunity. A `pre-wrap`
        // tab hangs beside it instead.
        if self.hung && style.white_space == WhiteSpace::BreakSpaces && !self.line.placed.is_empty()
        {
            finish(&mut self.lines, &mut self.line, self.fonts);
            self.line.width = self.indent.rest;
            self.break_at = None;
        }
        self.hung = false;
        let advance = style.tab_advance(self.line.width);
        let fits = self.line.width + advance <= self.width;
        if fits {
            place(&mut self.line, style, advance, false, false, false);
            self.line.width += advance;
        } else if style.white_space == WhiteSpace::BreakSpaces {
            // A `break-spaces` tab takes its room on its line and
            // overflows it, so the next token starts a new line. After
            // another preserved space it starts that new line itself.
            if self.line.placed.last().is_some_and(preserved_space) {
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
            } else if let Some(at) = self
                .break_at
                .filter(|at| *at > 0 && *at <= self.line.placed.len())
            {
                // The tab overflows and a zero width space offered a
                // break before it: the content after that opportunity
                // moves to the next line with the tab.
                let carried = self.line.placed.split_off(at);
                self.line.width = self
                    .line
                    .placed
                    .iter()
                    .map(|placed| placed.x + placed.width)
                    .fold(0.0, f32::max);
                finish(&mut self.lines, &mut self.line, self.fonts);
                self.line.width = self.indent.rest;
                for mut placed in carried {
                    placed.x = self.line.width;
                    self.line.width += placed.width;
                    self.line.height = self.line.height.max(placed.style.line_height);
                    self.line.placed.push(placed);
                }
            }
            let advance = style.tab_advance(self.line.width);
            place(&mut self.line, style, advance, false, false, false);
            self.line.width += advance;
            self.hung = true;
            self.break_at = None;
        } else if style.white_space.wraps() {
            // A tab that does not fit hangs at the end of its line,
            // and the next token starts a new line, which is what
            // `pre-wrap` and `break-spaces` ask for.
            place(&mut self.line, style, 0.0, false, false, false);
            self.hung = true;
            self.break_at = None;
        } else if self.line.placed.is_empty() {
            // A tab that never wraps runs past the end of an empty
            // line instead of hanging, as `pre` asks for.
            place(&mut self.line, style, advance, false, false, false);
            self.line.width += advance;
        } else {
            // A tab that never wraps breaks the line at the space
            // before it, and lands on the next line at its own stop.
            finish(&mut self.lines, &mut self.line, self.fonts);
            self.line.width = self.indent.rest;
            self.hung = false;
            self.break_at = None;
            let advance = style.tab_advance(self.line.width);
            place(&mut self.line, style, advance, false, false, false);
            self.line.width += advance;
        }
    }
}
