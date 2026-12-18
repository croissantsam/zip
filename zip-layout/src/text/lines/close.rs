//! Line closing, break opportunities and space placement.

use super::super::style::{TextStyle, WhiteSpace};
use super::punct::breaks_between;
use super::punct::{hang_first, hang_last};
use super::types::{Line, Placed};
use crate::font::FontSet;

/// Returns the index of the last break opportunity in a line, for a
/// `break-spaces` space that does not fit. A boundary sits after a preserved
/// space, or between two glyphs that `word-break` or UAX14 lets break.
pub(super) fn break_before(placed: &[Placed]) -> Option<usize> {
    let len = placed.len();
    if len == 0 {
        return None;
    }
    if preserved_space(&placed[len - 1]) {
        return Some(len);
    }
    for index in (1..len).rev() {
        if preserved_space(&placed[index - 1]) {
            return Some(index);
        }
        let before = &placed[index - 1];
        let after = &placed[index];
        if before.glyph
            && after.glyph
            && (before.style.break_anywhere || after.style.break_anywhere)
        {
            return Some(index);
        }
        if let (Some(a), Some(b)) = (before.character, after.character)
            && breaks_between(a, b)
        {
            return Some(index);
        }
    }
    None
}

/// Reports whether a placed item is one preserved `break-spaces` space or tab.
pub(super) fn preserved_space(placed: &Placed) -> bool {
    !placed.glyph
        && !placed.glue
        && placed.control.is_none()
        && placed.inline.is_none()
        && placed.style.white_space == WhiteSpace::BreakSpaces
}

/// Appends one space or tab of one line, and gives it its height.
pub(super) fn place(
    line: &mut Line,
    style: TextStyle,
    advance: f32,
    space: bool,
    keep: bool,
    hang: bool,
) {
    let x = line.width;
    line.placed.push(Placed {
        x,
        width: advance,
        style,
        glyph: false,
        character: None,
        space,
        keep,
        glue: false,
        hang,
        control: None,
        inline: None,
        dy: 0.0,
    });
    line.height = line.height.max(style.line_height);
}

/// Closes one line box, dropping the spaces it ends with.
pub(super) fn finish(lines: &mut Vec<Line>, line: &mut Line, fonts: &FontSet) {
    while line.placed.last().is_some_and(|placed| {
        !placed.glyph
            && placed.control.is_none()
            && placed.inline.is_none()
            && placed.space
            && !placed.keep
            && !placed.style.white_space.keeps_spaces()
    }) {
        if let Some(placed) = line.placed.pop() {
            line.width -= placed.width;
        }
    }
    // Letter spacing is not added at the end of a line, so the last glyph
    // gives back the spacing its advance counted.
    if let Some(last) = line.placed.last_mut()
        && last.glyph
    {
        let trim = last.style.spacing_after();
        last.width = (last.width - trim).max(0.0);
    }
    // A preserved space at the end of a line hangs: it keeps its place but
    // takes no room, so it never moves the text of its line. The width of the
    // line therefore stops at its last glyph, which is what `text-align`
    // measures against.
    // `break-spaces` is the exception: its spaces wrap like any other space,
    // so the line keeps their advance. `pre` has no soft wrap, so its trailing
    // spaces also stay in the line width.
    let trailing = line.placed.last().map(|placed| placed.style.white_space);
    let breaks = matches!(trailing, Some(WhiteSpace::BreakSpaces | WhiteSpace::Pre));
    let end = if breaks {
        line.placed.len()
    } else {
        line.placed
            .iter()
            .rposition(|placed| {
                placed.glyph || placed.control.is_some() || placed.inline.is_some() || !placed.space
            })
            .map_or(0, |index| index + 1)
    };
    // A preserved space at the end of a line hangs: it paints its inline
    // background, but justification does not stretch it and it takes no room
    // in the line. The block after the loop puts the last line's space back
    // into the width that alignment measures against.
    for placed in &mut line.placed[end..] {
        if placed.space {
            placed.hang = true;
        }
    }
    line.width = line.placed[..end]
        .iter()
        .map(|placed| placed.x + placed.width)
        .fold(0.0, f32::max);
    line.wraps = line
        .placed
        .iter()
        .any(|placed| placed.style.white_space.wraps());
    // An inline-block box keeps its place in the line box that its own height
    // and the text around it settle on, as its `vertical-align` says.
    let line_height = line.height;
    for placed in &mut line.placed {
        if let Some(inside) = &placed.inline {
            placed.dy = inside
                .vertical()
                .offset(line_height, inside.outer_height(fonts));
        }
    }
    lines.push(std::mem::take(line));
}

impl super::Builder<'_> {
    /// Finishes the last line and applies the paragraph-end rules.
    pub(super) fn finish_lines(&mut self, restore_last: bool) -> Vec<Line> {
        if !self.line.placed.is_empty() {
            finish(&mut self.lines, &mut self.line, self.fonts);
        }
        // A preserved space at the end of the last line is not a soft wrap:
        // CSS keeps its advance in the width that alignment measures against,
        // unless the box is a control, where the space hangs.
        if restore_last && let Some(last) = self.lines.last_mut() {
            let preserved = last.placed.last().is_some_and(|placed| {
                !placed.glyph
                    && placed.control.is_none()
                    && placed.inline.is_none()
                    && placed.space
                    && placed.style.white_space.keeps_spaces()
                    && placed.style.white_space != WhiteSpace::BreakSpaces
            });
            if preserved && let Some(end) = last.placed.last() {
                last.width = last.width.max(end.x + end.width);
            }
        }
        if self.indent.hang_first
            && let Some(first) = self.lines.first_mut()
        {
            hang_first(first);
        }
        if self.indent.hang_last
            && let Some(last) = self.lines.last_mut()
        {
            hang_last(last);
        }
        std::mem::take(&mut self.lines)
    }
}
