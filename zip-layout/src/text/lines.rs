//! Builds the line boxes of one block from its tokens.
//!
//! A line breaks at the content width of the block, on a space when there is
//! one, and a word that does not fit breaks between two characters, which is
//! what `overflow-wrap: break-word` asks for. A preserved space or a tab that
//! does not fit hangs at the end of its line: it keeps its place but takes no
//! room.

use super::collect::Token;
use super::control::Control;
use super::inline_box::InlineBox;
use super::style::{Indent, TextStyle, WhiteSpace};

/// One glyph placed on a line, in line coordinates.
#[derive(Clone, Debug)]
pub(super) struct Placed {
    /// Left edge of the glyph, from the left edge of the line box.
    pub(super) x: f32,
    /// Advance of the glyph, letter spacing included.
    pub(super) width: f32,
    /// Style of the glyph.
    pub(super) style: TextStyle,
    /// False for a space, which advances but paints nothing.
    pub(super) glyph: bool,
    /// True for a space, false for a tab: `justify` stretches a space and
    /// leaves a tab at its stop.
    pub(super) space: bool,
    /// True when the space survives the end of a line: a preserved space or a
    /// Unicode space separator, which `finish` never drops.
    pub(super) keep: bool,
    /// True when the space hangs at the end of its line: it paints but takes
    /// no room in the line width, so alignment and justification ignore it.
    pub(super) hang: bool,
    /// The control box this piece stands for, when it is a `textarea`.
    pub(super) control: Option<Box<Control>>,
    /// The box this piece stands for, when it is an inline-block element.
    pub(super) inline: Option<Box<InlineBox>>,
    /// Offset of the top of an inline-block box from the top of its line box,
    /// from `vertical-align`. Zero for everything else.
    pub(super) dy: f32,
}

/// One line box.
#[derive(Clone, Debug, Default)]
pub(super) struct Line {
    /// Glyphs and spaces of the line, in writing order.
    pub(super) placed: Vec<Placed>,
    /// True when a `<br>` or a preserved line feed ends the line, so
    /// `text-align: justify` leaves it at the start edge.
    pub(super) forced: bool,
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
    // True when the line ends with a space or a tab that hangs: the next token
    // starts a new line, whatever room the hanging one leaves.
    let mut hung = false;
    // True when a zero width space offered a soft wrap, which the word after
    // it may take even when its own white space would not wrap.
    let mut opportunity = false;
    for token in tokens {
        match token {
            Token::Break => {
                line.forced = true;
                finish(&mut lines, &mut line);
                line.width = indent.after_break;
                hung = false;
            }
            Token::Edge { style, width: edge } => {
                if !line.placed.is_empty() && line.width + edge > width {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                }
                hung = false;
                line.placed.push(Placed {
                    x: line.width,
                    width: *edge,
                    style: *style,
                    glyph: false,
                    space: false,
                    keep: false,
                    hang: false,
                    control: None,
                    inline: None,
                    dy: 0.0,
                });
                line.width += edge;
                line.height = line.height.max(style.line_height);
            }
            Token::ZeroWidth { wraps } => opportunity = *wraps,
            Token::Space { style, keep } => {
                if line.placed.is_empty() && !keep {
                    continue;
                }
                let advance = style.space_width();
                if style.white_space.wraps()
                    && !line.placed.is_empty()
                    && line.width + style.space_body() > width
                {
                    if !keep {
                        finish(&mut lines, &mut line);
                        line.width = indent.rest;
                        hung = false;
                        continue;
                    }
                    // A `break-spaces` space after another space moves to the
                    // next line and keeps its advance there: a break may sit
                    // after the earlier space. A lone space that overflows
                    // stays on its line and hangs.
                    if style.white_space == WhiteSpace::BreakSpaces
                        && line.placed.last().is_some_and(|placed| placed.space)
                    {
                        finish(&mut lines, &mut line);
                        line.width = indent.rest;
                        hung = false;
                        place(&mut line, *style, advance, true, *keep, false);
                        line.width += advance;
                        continue;
                    }
                    // A preserved space that does not fit hangs at the end of
                    // its line: it keeps its advance for its inline background,
                    // but adds no width to the line, so the next token starts a
                    // new line, as CSS says. Every space of a run hangs the
                    // same way.
                    place(&mut line, *style, advance, true, *keep, true);
                    hung = true;
                    continue;
                }
                place(&mut line, *style, advance, true, *keep, false);
                line.width += advance;
                hung = false;
            }
            Token::NoBreakSpace { style } => {
                let advance = style.space_width();
                hung = false;
                let x = line.width;
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
                    glyph: false,
                    space: false,
                    keep: false,
                    hang: false,
                    control: None,
                    inline: None,
                    dy: 0.0,
                });
                line.width += advance;
                line.height = line.height.max(style.line_height);
            }
            Token::Tab { style } => {
                // A `break-spaces` tab after a hanging one starts a new line,
                // because its own space is a break opportunity. A `pre-wrap`
                // tab hangs beside it instead.
                if hung && style.white_space == WhiteSpace::BreakSpaces && !line.placed.is_empty() {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                }
                hung = false;
                let advance = style.tab_advance(line.width);
                let fits = line.width + advance <= width;
                if fits {
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                } else if style.white_space.wraps() {
                    // A tab that does not fit hangs at the end of its line,
                    // and the next token starts a new line, which is what
                    // `pre-wrap` and `break-spaces` ask for.
                    place(&mut line, *style, 0.0, false, false, false);
                    hung = true;
                } else if line.placed.is_empty() {
                    // A tab that never wraps runs past the end of an empty
                    // line instead of hanging, as `pre` asks for.
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                } else {
                    // A tab that never wraps breaks the line at the space
                    // before it, and lands on the next line at its own stop.
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                    hung = false;
                    let advance = style.tab_advance(line.width);
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                }
            }
            Token::Control(control) => {
                // A control is an inline-level box: it takes its room in the
                // line it stands in, and it starts a new line only when it
                // does not fit. The box is taller than the text, so the line
                // grows to its height.
                let advance = control.outer_width();
                if !line.placed.is_empty() && line.width + advance > width {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                }
                hung = false;
                let x = line.width;
                let height = control.outer_height();
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: control.style,
                    glyph: false,
                    space: false,
                    keep: false,
                    hang: false,
                    control: Some(control.clone()),
                    inline: None,
                    dy: 0.0,
                });
                line.width += advance;
                line.height = line.height.max(height);
            }
            Token::Inline(inside) => {
                // An inline-block box takes its room in the line it stands in,
                // and it starts a new line only when it does not fit.
                let advance = inside.outer_width();
                if !line.placed.is_empty() && line.width + advance > width {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                }
                hung = false;
                let x = line.width;
                let height = inside.outer_height();
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: inside.style,
                    glyph: false,
                    space: false,
                    keep: false,
                    hang: false,
                    control: None,
                    inline: Some(inside.clone()),
                    dy: 0.0,
                });
                line.width += advance;
                line.height = line.height.max(height);
            }
            Token::Word(word) => {
                let total: f32 = word
                    .iter()
                    .map(|(_, style)| style.glyph_width())
                    .sum::<f32>()
                    - word.last().map_or(0.0, |(_, style)| style.spacing_after());
                let wraps = word
                    .first()
                    .is_some_and(|(_, style)| style.white_space.wraps());
                if (wraps || opportunity)
                    && !line.placed.is_empty()
                    && (hung || line.width + total > width)
                {
                    finish(&mut lines, &mut line);
                    line.width = indent.rest;
                    hung = false;
                }
                opportunity = false;
                // A word that does not fit breaks between two characters.
                // That is what `overflow-wrap: break-word` asks for, and it is
                // also how a reference page reads that wraps its word with a
                // `<br>`, which this slice has no line box for.
                for (_, style) in word {
                    let advance = style.glyph_width();
                    if wraps && !line.placed.is_empty() && line.width + style.glyph_body() > width {
                        finish(&mut lines, &mut line);
                        line.width = indent.rest;
                    }
                    hung = false;
                    let x = line.width;
                    line.placed.push(Placed {
                        x,
                        width: advance,
                        style: *style,
                        glyph: true,
                        space: false,
                        keep: false,
                        hang: false,
                        control: None,
                        inline: None,
                        dy: 0.0,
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
    // A preserved space at the end of the last line is not a soft wrap: CSS
    // keeps its advance in the width that alignment measures against, so a
    // trailing space of `pre-wrap` does not hang in a box that ends there.
    if let Some(last) = lines.last_mut() {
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
    lines
}

/// Appends one space or tab of one line, and gives it its height.
fn place(line: &mut Line, style: TextStyle, advance: f32, space: bool, keep: bool, hang: bool) {
    let x = line.width;
    line.placed.push(Placed {
        x,
        width: advance,
        style,
        glyph: false,
        space,
        keep,
        hang,
        control: None,
        inline: None,
        dy: 0.0,
    });
    line.height = line.height.max(style.line_height);
}

/// Closes one line box, dropping the spaces it ends with.
fn finish(lines: &mut Vec<Line>, line: &mut Line) {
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
    // An inline-block box keeps its place in the line box that its own height
    // and the text around it settle on, as its `vertical-align` says.
    let line_height = line.height;
    for placed in &mut line.placed {
        if let Some(inside) = &placed.inline {
            placed.dy = inside.vertical().offset(line_height, inside.outer_height());
        }
    }
    lines.push(std::mem::take(line));
}
