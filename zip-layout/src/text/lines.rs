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
use crate::font::FontSet;

/// A floating box that line boxes of a block keep clear of, in viewport
/// pixels.
#[derive(Clone, Copy, Debug)]
pub(super) struct Obstacle {
    /// True when the float sits at the inline start, false at the end.
    pub(super) from_left: bool,
    /// Left edge of the margin box of the float.
    pub(super) left: f32,
    /// Right edge of the margin box of the float.
    pub(super) right: f32,
    /// Top edge of the margin box of the float.
    pub(super) top: f32,
    /// Bottom edge of the margin box of the float.
    pub(super) bottom: f32,
}

/// One glyph placed on a line, in line coordinates.
#[derive(Clone, Debug)]
pub(super) struct Placed {
    /// Left edge of the glyph, from the left edge of the line box.
    pub(super) x: f32,
    /// Advance of the glyph, letter spacing included.
    pub(super) width: f32,
    /// Style of the glyph.
    pub(super) style: TextStyle,
    /// The character of a glyph, when it is one.
    pub(super) character: Option<char>,
    /// False for a space, which advances but paints nothing.
    pub(super) glyph: bool,
    /// True for a space, false for a tab: `justify` stretches a space and
    /// leaves a tab at its stop.
    pub(super) space: bool,
    /// True when the space survives the end of a line: a preserved space or a
    /// Unicode space separator, which `finish` never drops.
    pub(super) keep: bool,
    /// True for a glue space (U+2007, U+202F), which forbids a break on both
    /// sides.
    pub(super) glue: bool,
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
    /// True when the line may wrap: a line of `white-space: pre` keeps its
    /// words together and may overflow beside a float instead of moving down.
    pub(super) wraps: bool,
}

/// Builds the line boxes of one block content width.
///
/// `indent` moves the first line and the lines after it: `text-indent` moves
/// the first one to the right, or to the left when it is negative, and the
/// `hanging` form moves every line but the first. An indent counts in the width
/// that its line may use.
pub(super) fn build(tokens: &[Token], width: f32, indent: Indent, fonts: &FontSet) -> Vec<Line> {
    build_with(tokens, width, indent, true, fonts)
}

/// Builds the line boxes of one control, where a preserved space at the end
/// of the content hangs instead of taking room in the last line.
pub(super) fn build_hanging_last(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    fonts: &FontSet,
) -> Vec<Line> {
    build_with(tokens, width, indent, false, fonts)
}

/// Builds balanced line boxes for `text-wrap: balance`.
///
/// The line count of the normal wrap is kept, and the narrowest width that
/// still gives that many lines is used, so the lines even out. A single line
/// has nothing to balance.
pub(super) fn build_balanced(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    fonts: &FontSet,
) -> Vec<Line> {
    let initial = build_with(tokens, width, indent, true, fonts);
    let target = initial.len();
    if target <= 1 || width <= 0.0 {
        return initial;
    }
    let mut low = 0.0_f32;
    let mut high = width;
    for _ in 0..32 {
        let middle = (low + high) / 2.0;
        let lines = build_with(tokens, middle, indent, true, fonts);
        if lines.len() <= target {
            high = middle;
        } else {
            low = middle;
        }
    }
    let mut candidate = high;
    for _ in 0..8 {
        let lines = build_with(tokens, candidate, indent, true, fonts);
        if lines.len() <= target {
            return lines;
        }
        candidate += 0.01;
    }
    initial
}

fn build_with(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    restore_last: bool,
    fonts: &FontSet,
) -> Vec<Line> {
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
    // Index in `line.placed` where the content after the last zero width
    // break opportunity starts; a preserved tab that overflows moves that
    // trailing content to a line of its own.
    let mut break_at: Option<usize> = None;
    // True on the token just after a glue space, which forbids a break there.
    let mut glue = false;
    for (index, token) in tokens.iter().enumerate() {
        let after_glue = glue;
        glue = false;
        match token {
            Token::Break => {
                line.forced = true;
                finish(&mut lines, &mut line, fonts);
                line.width = indent.after_break;
                hung = false;
                opportunity = false;
                break_at = None;
            }
            Token::Edge { style, width: edge } => {
                if !line.placed.is_empty() && line.width + edge > width {
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    break_at = None;
                }
                hung = false;
                line.placed.push(Placed {
                    x: line.width,
                    width: *edge,
                    style: *style,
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
                line.width += edge;
                line.height = line.height.max(style.line_height);
            }
            Token::Avoid(group) => {
                let single = build(group, f32::MAX, Indent::none(), fonts);
                let group_width = single.first().map_or(0.0, |line| line.width);
                if !line.placed.is_empty() && line.width + group_width > width {
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                }
                if group_width <= width {
                    if let Some(first) = single.into_iter().next() {
                        let offset = line.width;
                        for mut placed in first.placed {
                            placed.x += offset;
                            line.placed.push(placed);
                        }
                        line.width = offset + first.width;
                        line.height = line.height.max(first.height);
                    }
                } else {
                    let nested_indent = Indent {
                        first: line.width,
                        rest: indent.rest,
                        after_break: indent.after_break,
                        hang_first: false,
                        hang_last: false,
                    };
                    let mut nested = build(group, width, nested_indent, fonts);
                    if let Some(last) = nested.pop() {
                        lines.extend(nested);
                        line = last;
                    }
                }
                hung = false;
                break_at = None;
            }
            Token::SoftHyphen { style } => {
                let advance = style.glyph_width('-', fonts);
                let next_total = match tokens.get(index + 1) {
                    Some(Token::Word(word)) => {
                        word.iter()
                            .map(|(character, style)| style.glyph_width(*character, fonts))
                            .sum::<f32>()
                            - word.last().map_or(0.0, |(_, style)| style.spacing_after())
                    }
                    _ => 0.0,
                };
                if style.white_space.wraps()
                    && !line.placed.is_empty()
                    && line.width + advance + next_total > width
                {
                    let x = line.width;
                    line.placed.push(Placed {
                        x,
                        width: advance,
                        style: *style,
                        glyph: true,
                        character: Some('-'),
                        space: false,
                        keep: false,
                        glue: false,
                        hang: false,
                        control: None,
                        inline: None,
                        dy: 0.0,
                    });
                    line.width += advance;
                    line.height = line.height.max(style.line_height);
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    hung = false;
                    break_at = None;
                }
            }
            Token::ZeroWidth { wraps } => {
                opportunity = *wraps;
                break_at = if *wraps && !line.placed.is_empty() {
                    Some(line.placed.len())
                } else {
                    None
                };
            }
            Token::Space { style, keep } => {
                if line.placed.is_empty() && !keep {
                    continue;
                }
                let advance = style.space_width(fonts);
                if style.white_space.wraps()
                    && !line.placed.is_empty()
                    && line.width + style.space_body(fonts) > width
                {
                    if !keep {
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        hung = false;
                        break_at = None;
                        continue;
                    }
                    // A `break-spaces` space after another space moves to the
                    // next line and keeps its advance there: a break may sit
                    // after the earlier space.
                    if style.white_space == WhiteSpace::BreakSpaces
                        && line.placed.last().is_some_and(preserved_space)
                    {
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        hung = false;
                        break_at = None;
                        place(&mut line, *style, advance, true, *keep, false);
                        line.width += advance;
                        continue;
                    }
                    // Under `break-spaces` a space that does not fit starts a
                    // new line, but when the last glyph may break from the one
                    // before it, that glyph moves down with the space, so the
                    // line ends at the earlier opportunity.
                    let movable = style.white_space == WhiteSpace::BreakSpaces
                        && line.placed.last().is_some_and(|last| {
                            let Some(character) = last.character else {
                                return false;
                            };
                            line.placed
                                .iter()
                                .rev()
                                .nth(1)
                                .and_then(|placed| placed.character)
                                .is_some_and(|before| breaks_between(before, character))
                        });
                    if movable && let Some(mut last) = line.placed.pop() {
                        let end = line
                            .placed
                            .last()
                            .map_or(0.0, |placed| placed.x + placed.width);
                        line.width = end;
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        hung = false;
                        last.x = line.width;
                        line.width += last.width;
                        line.height = line.height.max(last.style.line_height);
                        line.placed.push(last);
                        place(&mut line, *style, advance, true, *keep, false);
                        line.width += advance;
                        break_at = None;
                        continue;
                    }
                    // A `break-spaces` space that does not fit breaks at the
                    // last break opportunity after an earlier preserved space,
                    // so the content after that space moves to the next line.
                    if style.white_space == WhiteSpace::BreakSpaces
                        && let Some(at) = line.placed.iter().rposition(preserved_space)
                        && at + 1 < line.placed.len()
                    {
                        let carried = line.placed.split_off(at + 1);
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        hung = false;
                        for mut placed in carried {
                            placed.x = line.width;
                            line.width += placed.width;
                            line.height = line.height.max(placed.style.line_height);
                            line.placed.push(placed);
                        }
                        place(&mut line, *style, advance, true, *keep, false);
                        line.width += advance;
                        break_at = None;
                        continue;
                    }
                    // A `break-spaces` space does not hang: it stays on the
                    // line with its advance and the next token starts a new
                    // line, which lets the line overflow as CSS says.
                    if style.white_space == WhiteSpace::BreakSpaces {
                        place(&mut line, *style, advance, true, *keep, false);
                        line.width += advance;
                        hung = true;
                        break_at = None;
                        continue;
                    }
                    // A lone space that overflows stays on its line and hangs.
                    // A preserved space that does not fit hangs at the end of
                    // its line: it keeps its advance for its inline background,
                    // but adds no width to the line, so the next token starts a
                    // new line, as CSS says. Every space of a run hangs the
                    // same way.
                    place(&mut line, *style, advance, true, *keep, true);
                    hung = true;
                    break_at = None;
                    continue;
                }
                place(&mut line, *style, advance, true, *keep, false);
                line.width += advance;
                hung = false;
            }
            Token::NoBreakSpace { style } => {
                let advance = style.space_width(fonts);
                hung = false;
                let x = line.width;
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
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
                line.width += advance;
                line.height = line.height.max(style.line_height);
                // A no-break space forbids a break before the following word.
                glue = true;
            }
            Token::GlueSpace { style } => {
                let advance = style.space_width(fonts);
                hung = false;
                let x = line.width;
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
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
                line.width += advance;
                line.height = line.height.max(style.line_height);
                glue = true;
            }
            Token::Tab { style } => {
                // A `break-spaces` tab after a hanging one starts a new line,
                // because its own space is a break opportunity. A `pre-wrap`
                // tab hangs beside it instead.
                if hung && style.white_space == WhiteSpace::BreakSpaces && !line.placed.is_empty() {
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    break_at = None;
                }
                hung = false;
                let advance = style.tab_advance(line.width);
                let fits = line.width + advance <= width;
                if fits {
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                } else if style.white_space == WhiteSpace::BreakSpaces {
                    // A `break-spaces` tab takes its room on its line and
                    // overflows it, so the next token starts a new line. After
                    // another preserved space it starts that new line itself.
                    if line.placed.last().is_some_and(preserved_space) {
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                    } else if let Some(at) =
                        break_at.filter(|at| *at > 0 && *at <= line.placed.len())
                    {
                        // The tab overflows and a zero width space offered a
                        // break before it: the content after that opportunity
                        // moves to the next line with the tab.
                        let carried = line.placed.split_off(at);
                        line.width = line
                            .placed
                            .iter()
                            .map(|placed| placed.x + placed.width)
                            .fold(0.0, f32::max);
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        for mut placed in carried {
                            placed.x = line.width;
                            line.width += placed.width;
                            line.height = line.height.max(placed.style.line_height);
                            line.placed.push(placed);
                        }
                    }
                    let advance = style.tab_advance(line.width);
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                    hung = true;
                    break_at = None;
                } else if style.white_space.wraps() {
                    // A tab that does not fit hangs at the end of its line,
                    // and the next token starts a new line, which is what
                    // `pre-wrap` and `break-spaces` ask for.
                    place(&mut line, *style, 0.0, false, false, false);
                    hung = true;
                    break_at = None;
                } else if line.placed.is_empty() {
                    // A tab that never wraps runs past the end of an empty
                    // line instead of hanging, as `pre` asks for.
                    place(&mut line, *style, advance, false, false, false);
                    line.width += advance;
                } else {
                    // A tab that never wraps breaks the line at the space
                    // before it, and lands on the next line at its own stop.
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    hung = false;
                    break_at = None;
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
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    break_at = None;
                }
                hung = false;
                let x = line.width;
                let height = control.outer_height();
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: control.style,
                    glyph: false,
                    character: None,
                    space: false,
                    keep: false,
                    glue: false,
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
                let advance = inside.outer_width(fonts);
                if !line.placed.is_empty() && line.width + advance > width {
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    break_at = None;
                }
                hung = false;
                let x = line.width;
                let height = inside.outer_height(fonts);
                line.placed.push(Placed {
                    x,
                    width: advance,
                    style: inside.style,
                    glyph: false,
                    character: None,
                    space: false,
                    keep: false,
                    glue: false,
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
                    .map(|(character, style)| style.glyph_width(*character, fonts))
                    .sum::<f32>()
                    - word.last().map_or(0.0, |(_, style)| style.spacing_after());
                let wraps = word
                    .first()
                    .is_some_and(|(_, style)| style.white_space.wraps());
                let trailing_edge = tokens
                    .get(index + 1)
                    .is_some_and(|next| matches!(next, Token::Edge { width, .. } if *width != 0.0));
                let closing = indent.hang_last
                    && !trailing_edge
                    && word.iter().all(|(character, _)| closes(*character));
                let start_hang = if indent.hang_first {
                    line.placed
                        .first()
                        .filter(|placed| {
                            placed.character.is_some_and(opens) && placed.style.left_border <= 0.0
                        })
                        .map_or(0.0, |placed| placed.width)
                } else {
                    0.0
                };
                let end_hang = if indent.hang_last && !trailing_edge && lines.is_empty() {
                    word.last()
                        .filter(|(character, _)| closes(*character))
                        .map_or(0.0, |(character, style)| {
                            style.glyph_width(*character, fonts)
                        })
                } else {
                    0.0
                };
                if (wraps || opportunity)
                    && !after_glue
                    && !line.placed.is_empty()
                    && (hung || line.width + total - start_hang - end_hang > width)
                    && !closing
                {
                    finish(&mut lines, &mut line, fonts);
                    line.width = indent.rest;
                    hung = false;
                    break_at = None;
                }
                opportunity = false;
                // A word that does not fit breaks between two characters only
                // when `overflow-wrap` or `word-break` asks for it, or between
                // two wide glyphs. After a glue space the first glyph stays
                // with it, and a later break needs an opportunity between the
                // two glyphs.
                for (position, (character, style)) in word.iter().enumerate() {
                    let advance = style.glyph_width(*character, fonts);
                    let wide_break =
                        position > 0 && breaks_between(word[position - 1].0, *character);
                    let may_break = if after_glue {
                        wide_break
                    } else {
                        style.break_words || wide_break
                    };
                    if wraps
                        && may_break
                        && !line.placed.is_empty()
                        && line.width + style.glyph_body(*character, fonts) > width
                        && !(indent.hang_last && !trailing_edge && closes(*character))
                    {
                        finish(&mut lines, &mut line, fonts);
                        line.width = indent.rest;
                        break_at = None;
                    }
                    hung = false;
                    let x = line.width;
                    line.placed.push(Placed {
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
                    line.width += advance;
                    line.height = line.height.max(style.line_height);
                }
            }
        }
    }
    if !line.placed.is_empty() {
        finish(&mut lines, &mut line, fonts);
    }
    // A preserved space at the end of the last line is not a soft wrap: CSS
    // keeps its advance in the width that alignment measures against, unless
    // the box is a control, where the space hangs.
    if restore_last && let Some(last) = lines.last_mut() {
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
    if indent.hang_first
        && let Some(first) = lines.first_mut()
    {
        hang_first(first);
    }
    if indent.hang_last
        && let Some(last) = lines.last_mut()
    {
        hang_last(last);
    }
    lines
}

/// Reports whether a placed item is one preserved `break-spaces` space or tab.
fn preserved_space(placed: &Placed) -> bool {
    !placed.glyph
        && !placed.glue
        && placed.control.is_none()
        && placed.inline.is_none()
        && placed.style.white_space == WhiteSpace::BreakSpaces
}

/// Reports whether a line may break between two adjacent glyphs, as UAX14
/// allows between two East Asian wide characters that are not Hangul.
pub(super) fn breaks_between(before: char, after: char) -> bool {
    fn wide(character: char) -> bool {
        let code = character as u32;
        !matches!(code, 0x1100..=0x11FF | 0x3130..=0x318F | 0xAC00..=0xD7AF)
            && matches!(
                code,
                0x2E80..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFD
            )
    }
    wide(before) && wide(after)
}

/// Reports whether a character is opening punctuation for `hanging-punctuation`.
fn opens(character: char) -> bool {
    matches!(
        character,
        '(' | '['
            | '{'
            | '\u{2018}'
            | '\u{201C}'
            | '\u{00AB}'
            | '\u{2039}'
            | '\u{3008}'
            | '\u{300A}'
            | '\u{300C}'
            | '\u{300E}'
            | '\u{3010}'
            | '\u{3014}'
            | '\u{3016}'
            | '\u{3018}'
            | '\u{FF08}'
            | '\u{FF3B}'
            | '\u{FF5B}'
    )
}

/// Reports whether a character is closing punctuation for `hanging-punctuation`.
fn closes(character: char) -> bool {
    matches!(
        character,
        ')' | ']'
            | '}'
            | '.'
            | ','
            | ':'
            | ';'
            | '!'
            | '?'
            | '"'
            | '\''
            | '\u{2019}'
            | '\u{201D}'
            | '\u{00BB}'
            | '\u{203A}'
            | '\u{3001}'
            | '\u{3002}'
            | '\u{3009}'
            | '\u{300B}'
            | '\u{300D}'
            | '\u{300F}'
            | '\u{3011}'
            | '\u{3015}'
            | '\u{3017}'
            | '\u{3019}'
            | '\u{FF09}'
            | '\u{FF3D}'
            | '\u{FF5D}'
    )
}

/// Hangs opening punctuation at the start of the first line into the margin.
fn hang_first(line: &mut Line) {
    let Some(first) = line.placed.first() else {
        return;
    };
    if !first.character.is_some_and(opens) || first.style.left_border > 0.0 {
        return;
    }
    if line
        .placed
        .iter()
        .take_while(|placed| placed.character.is_none())
        .any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        })
    {
        return;
    }
    let width = first.width;
    for placed in &mut line.placed {
        placed.x -= width;
    }
    line.width = (line.width - width).max(0.0);
}

/// Hangs closing punctuation at the end of the last line into the margin.
fn hang_last(line: &mut Line) {
    let Some(last) = line.placed.iter_mut().rev().find(|placed| placed.glyph) else {
        return;
    };
    if !last.character.is_some_and(closes) || last.style.right_border > 0.0 {
        return;
    }
    let index = line
        .placed
        .iter()
        .rposition(|placed| placed.character.is_some_and(closes));
    if let Some(index) = index {
        let blocked = line.placed[index + 1..].iter().any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        });
        if blocked {
            return;
        }
        let width = line.placed[index].width;
        line.width = (line.width - width).max(0.0);
    }
}

/// Appends one space or tab of one line, and gives it its height.
fn place(line: &mut Line, style: TextStyle, advance: f32, space: bool, keep: bool, hang: bool) {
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
fn finish(lines: &mut Vec<Line>, line: &mut Line, fonts: &FontSet) {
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
