//! Text layout in Ahem metrics.
//!
//! Ahem is the test font of WPT: every glyph is a filled square of the font
//! size, and a space is empty and one `em` wide. No font file is read, so the
//! geometry is exact for every character, and the painter fills the boxes this
//! module produces.
//!
//! The slice lays out the inline content of one block. White space is collapsed
//! as `white-space` says, a word that does not fit starts a new line, and the
//! lines stack in line boxes of their `line-height`. A glyph sits in the middle
//! of its line box, with half the leading above it, so a line box taller than
//! the font keeps its square in the middle.
//!
//! Only the inline content of a block is laid out here. A block child, and an
//! absolutely positioned one, is laid out by its own pass, so this module skips
//! it and its subtree. The style of the text itself is in `style.rs`.

mod emit;
mod style;

use crate::{TextRun, is_block_child};
use emit::{Frame, emit};
use style::{TextStyle, alignment, block_style, last_alignment, resolve, text_indent};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Elements whose text content is not text of the page.
const SILENT: [&str; 6] = ["script", "style", "template", "noscript", "title", "head"];

/// One piece of the inline content, after white space collapsing.
#[derive(Clone, Debug)]
enum Token {
    /// A run of characters without a space, the unit a line breaks between.
    Word(Vec<(char, TextStyle)>),
    /// One space.
    Space {
        /// Style of the space.
        style: TextStyle,
        /// True when the space survives the start of a line.
        keep: bool,
    },
    /// One tab, which advances to the next tab stop of its line.
    Tab {
        /// Style of the tab.
        style: TextStyle,
    },
    /// A line feed that starts a new line.
    Break,
}

/// One glyph placed on a line, in line coordinates.
#[derive(Clone, Copy, Debug)]
struct Placed {
    /// Left edge of the glyph, from the left edge of the line box.
    x: f32,
    /// Advance of the glyph.
    width: f32,
    /// Style of the glyph.
    style: TextStyle,
    /// False for a space, which advances but paints nothing.
    glyph: bool,
}

/// One line box.
#[derive(Clone, Debug, Default)]
struct Line {
    /// Glyphs and spaces of the line, in writing order.
    placed: Vec<Placed>,
    /// Width of the line content, in CSS pixels.
    width: f32,
    /// Height of the line box, in CSS pixels.
    height: f32,
}

/// Lays out the inline content of one block and appends its text runs.
///
/// `x`, `y` and `width` are the top left corner and the width of the content
/// box. Returns the height the lines add to the content box.
pub(crate) fn layout_inline(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    runs: &mut Vec<TextRun>,
) -> f32 {
    let (style, text) = block_style(document, styles, node);
    let mut tokens = Vec::new();
    let mut pending = false;
    let children = document.node(node).map(|node| node.children());
    for child in children.unwrap_or(&[]) {
        collect(
            document,
            styles,
            *child,
            &style,
            &text,
            &mut tokens,
            &mut pending,
        );
    }
    if tokens.is_empty() {
        return 0.0;
    }
    let content_width = width.max(0.0);
    let indent = text_indent(styles.get(node), content_width, style.font_size);
    let lines = build(&tokens, content_width, indent);
    let align = alignment(styles.get(node));
    let last_align = last_alignment(styles.get(node)).unwrap_or(align);
    let frame = Frame {
        x,
        y,
        width: content_width,
        align,
        last_align,
        line_height: style.line_height,
    };
    emit(&lines, &frame, runs)
}

/// Walks the inline content of one node and appends its pieces to `tokens`.
///
/// `pending` carries the collapsed white space across nodes, so a space written
/// before an inline element and one written after it collapse into one. Only
/// the runs this block owns are pushed, so a page keeps its text in document
/// order.
fn collect(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: &TextStyle,
    size_text: &str,
    tokens: &mut Vec<Token>,
    pending: &mut bool,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(text) = current.data().as_text() {
        append(text, style, tokens, pending);
        return;
    }
    let Some(element) = current.as_element() else {
        return;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") {
        // A `<br>` is a forced line break, and it carries no text itself.
        flush(tokens);
        *pending = false;
        tokens.push(Token::Break);
        return;
    }
    if SILENT
        .iter()
        .any(|silent| name.eq_ignore_ascii_case(silent))
    {
        return;
    }
    if is_block_child(document, node, styles) {
        return;
    }
    let computed = styles.get(node);
    if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none")) {
        return;
    }
    let (child_style, child_text) = resolve(computed, style, size_text);
    for child in current.children() {
        collect(
            document,
            styles,
            *child,
            &child_style,
            &child_text,
            tokens,
            pending,
        );
    }
}

/// Reports whether a character is white space the text pass collapses.
///
/// CSS names a fixed set: space, tab, line feed, carriage return and form
/// feed. `char::is_whitespace` is wider than that, and it includes the
/// ideographic space `U+3000`, which CSS does not collapse: a page that writes
/// it expects a glyph as wide as a glyph.
fn is_white_space(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r' | '\u{0C}')
}

/// Appends the characters of one text node, applying white space rules.
fn append(text: &str, style: &TextStyle, tokens: &mut Vec<Token>, pending: &mut bool) {
    let white_space = style.white_space;
    for character in text.chars() {
        if is_white_space(character) {
            if character == '\n' && white_space.keeps_newlines() {
                flush(tokens);
                *pending = false;
                tokens.push(Token::Break);
            } else if white_space.keeps_spaces() {
                flush(tokens);
                // A tab reaches the next tab stop of its line, which the line
                // builder measures, so its width depends on where it starts.
                if character == '\t' {
                    tokens.push(Token::Tab { style: *style });
                } else {
                    tokens.push(Token::Space {
                        style: *style,
                        keep: true,
                    });
                }
                *pending = false;
            } else {
                *pending = true;
            }
            continue;
        }
        if *pending {
            *pending = false;
            flush(tokens);
            tokens.push(Token::Space {
                style: *style,
                keep: false,
            });
        }
        match tokens.last_mut() {
            Some(Token::Word(word)) => word.push((character, *style)),
            _ => tokens.push(Token::Word(vec![(character, *style)])),
        }
    }
}

/// Closes the word being written, so the next piece starts its own token.
fn flush(tokens: &mut Vec<Token>) {
    if let Some(Token::Word(word)) = tokens.last() {
        if word.is_empty() {
            tokens.pop();
        }
    }
}

/// Builds the line boxes of one block content width.
///
/// `indent` moves the first line to the right, or to the left when it is
/// negative, and counts in the width that line may use.
fn build(tokens: &[Token], width: f32, indent: f32) -> Vec<Line> {
    let mut lines = Vec::new();
    let mut line = Line {
        width: indent,
        ..Line::default()
    };
    for token in tokens {
        match token {
            Token::Break => finish(&mut lines, &mut line),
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
                }
                // A word that does not fit breaks between two characters.
                // That is what `overflow-wrap: break-word` asks for, and it is
                // also how a reference page reads that wraps its word with a
                // `<br>`, which this slice has no line box for.
                for (_, style) in word {
                    let advance = style.glyph_width();
                    if wraps && !line.placed.is_empty() && line.width + advance > width {
                        finish(&mut lines, &mut line);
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
    let end = line
        .placed
        .iter()
        .rposition(|placed| placed.glyph)
        .map_or(0, |index| index + 1);
    line.width = line.placed[..end]
        .iter()
        .map(|placed| placed.x + placed.width)
        .fold(0.0, f32::max);
    lines.push(std::mem::take(line));
}
