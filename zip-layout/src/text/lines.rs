//! Builds the line boxes of one block from its tokens.
//!
//! A line breaks at the content width of the block, on a space when there is
//! one, and a word that does not fit breaks between two characters, which is
//! what `overflow-wrap: break-word` asks for. A preserved space or a tab that
//! does not fit hangs at the end of its line: it keeps its place but takes no
//! room.

use super::collect::Token;
use super::style::{Indent, TextStyle, WhiteSpace};

/// One glyph placed on a line, in line coordinates.
#[derive(Clone, Copy, Debug)]
pub(super) struct Placed {
    /// Left edge of the glyph, from the left edge of the line box.
    pub(super) x: f32,
    /// Advance of the glyph, letter spacing included.
    pub(super) width: f32,
    /// Style of the glyph.
    pub(super) style: TextStyle,
    /// False for a space, which advances but paints nothing.
    pub(super) glyph: bool,
}

/// One line box.
#[derive(Clone, Debug, Default)]
pub(super) struct Line {
    /// Glyphs and spaces of the line, in writing order.
    pub(super) placed: Vec<Placed>,
    /// Width of the line content, in CSS pixels.
    pub(super) width: f32,
    /// Height of the line box, in CSS pixels.
    pub(super) height: f32,
}

/// Builds the line boxes of one block content width.
///
/// `indent` moves the first line and the lines after it: `text-indent` moves
/// the first one to the right, or to the left when it is negative, and the
/// `hanging` form moves every line but the first. An indent counts in the width
/// that its line may use.
pub(super) fn build(tokens: &[Token], width: f32, indent: Indent) -> Vec<Line> {
    let mut lines = Vec::new();
    let mut line = Line {
        width: indent.first,
        ..Line::default()
    };
    for token in tokens {
        match token {
            Token::Break => {
                finish(&mut lines, &mut line);
                line.width = indent.rest;
            }
            Token::Space { style, keep } => {
                if line.placed.is_empty() && !keep {
                    continue;
                }
                let advance = style.space_width();
                if style.white_space.wraps()
                    && !line.placed.is_empty()
                    && line.width + advance > width
                {
                    if !keep {
                        finish(&mut lines, &mut line);
                        line.width = indent.rest;
                        continue;
                    }
                    // A preserved space that does not fit hangs at the end of
                    // its line: it keeps its place but adds no width, so the
                    // next word starts a new line, as CSS says.
                    let x = line.width;
                    line.placed.push(Placed {
                        x,
                        width: 0.0,
                        style: *style,
                        glyph: false,
                    });
                    line.height = line.height.max(style.line_height);
                    continue;
                }
                let x = line.width;
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
                    glyph: false,
                });
                line.width += advance;
                line.height = line.height.max(style.line_height);
            }
            Token::Tab { style } => {
                let advance = style.tab_advance(line.width);
                if style.white_space.wraps() && line.width + advance > width {
                    // A tab past the end of its line hangs, and the next word
                    // starts a new line, as `pre-wrap` and `break-spaces` say.
                    let x = line.width;
                    line.placed.push(Placed {
                        x,
                        width: 0.0,
                        style: *style,
                        glyph: false,
                    });
                    line.height = line.height.max(style.line_height);
                    continue;
                }
                let x = line.width;
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
                    glyph: false,
                });
                line.width += advance;
                line.height = line.height.max(style.line_height);
            }
            Token::Word(word) => {
                let total: f32 = word.iter().map(|(_, style)| style.glyph_width()).sum();
                let wraps = word
                    .first()
                    .is_some_and(|(_, style)| style.white_space.wraps());
                if wraps && !line.placed.is_empty() && line.width + total > width {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                }
                // A word that does not fit breaks between two characters.
                // That is what `overflow-wrap: break-word` asks for, and it is
                // also how a reference page reads that wraps its word with a
                // `<br>`, which this slice has no line box for.
                for (_, style) in word {
                    let advance = style.glyph_width();
                    if wraps && !line.placed.is_empty() && line.width + advance > width {
                        finish(&mut lines, &mut line);
                        line.width = indent.rest;
                    }
                    let x = line.width;
                    line.placed.push(Placed {
                        x,
                        width: advance,
                        style: *style,
                        glyph: true,
                    });
                    line.width += advance;
                    line.height = line.height.max(style.line_height);
                }
            }
        }
    }
    if !line.placed.is_empty() {
        finish(&mut lines, &mut line);
    }
    lines
}

/// Closes one line box, dropping the spaces it ends with.
fn finish(lines: &mut Vec<Line>, line: &mut Line) {
    while line
        .placed
        .last()
        .is_some_and(|placed| !placed.glyph && !placed.style.white_space.keeps_spaces())
    {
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
    // so the line keeps their advance.
    let breaks = line
        .placed
        .last()
        .is_some_and(|placed| placed.style.white_space == WhiteSpace::BreakSpaces);
    let end = if breaks {
        line.placed.len()
    } else {
        line.placed
            .iter()
            .rposition(|placed| placed.glyph)
            .map_or(0, |index| index + 1)
    };
    line.width = line.placed[..end]
        .iter()
        .map(|placed| placed.x + placed.width)
        .fold(0.0, f32::max);
    lines.push(std::mem::take(line));
}
