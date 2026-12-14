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

mod style;

use crate::{TextRun, is_block_child};
use style::{Alignment, TextStyle, alignment, block_style, resolve, text_indent};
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
    let indent = text_indent(styles.get(node), content_width);
    let lines = build(&tokens, content_width, indent);
    let align = alignment(styles.get(node));
    if std::env::var_os("ZIP_DEBUG_TEXT").is_some() {
        eprintln!("width {content_width} indent {indent} align {align:?}");
        for line in &lines {
            eprintln!(
                "  line width {} height {} glyphs {:?}",
                line.width,
                line.height,
                line.placed
                    .iter()
                    .map(|placed| (placed.x, placed.width, placed.glyph))
                    .collect::<Vec<_>>()
            );
        }
    }
    emit(&lines, x, y, content_width, align, style.line_height, runs)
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

/// Appends the characters of one text node, applying white space rules.
fn append(text: &str, style: &TextStyle, tokens: &mut Vec<Token>, pending: &mut bool) {
    let white_space = style.white_space;
    for character in text.chars() {
        if character.is_whitespace() {
            if character == '\n' && white_space.keeps_newlines() {
                flush(tokens);
                *pending = false;
                tokens.push(Token::Break);
            } else if white_space.keeps_spaces() {
                flush(tokens);
                // A tab advances to the next multiple of eight characters in
                // Ahem, and a space is one character wide.
                let count = if character == '\t' { 8 } else { 1 };
                for _ in 0..count {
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
    let mut line = Line::default();
    line.width = indent;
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
                    finish(&mut lines, &mut line);
                    if !keep {
                        continue;
                    }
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
                // A word breaks between two characters only when the cascade
                // allows it. Without `overflow-wrap` or `word-break`, a word
                // that does not fit overflows the line, as CSS says.
                let breakable = word
                    .first()
                    .is_some_and(|(_, style)| style.break_words || style.break_all);
                for (_, style) in word {
                    let advance = style.glyph_width();
                    if wraps
                        && breakable
                        && !line.placed.is_empty()
                        && line.width + advance > width
                    {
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
    line.width = line
        .placed
        .iter()
        .map(|placed| placed.x + placed.width)
        .fold(0.0, f32::max);
    lines.push(std::mem::take(line));
}

/// Turns the lines into text runs, appends them and returns their total height.
fn emit(
    lines: &[Line],
    x: f32,
    y: f32,
    width: f32,
    align: Alignment,
    default_height: f32,
    runs: &mut Vec<TextRun>,
) -> f32 {
    let mut top = y;
    let last = lines.len().saturating_sub(1);
    for (index, line) in lines.iter().enumerate() {
        let height = if line.height > 0.0 {
            line.height
        } else {
            default_height
        };
        let free = (width - line.width).max(0.0);
        let offset = match align {
            Alignment::Left | Alignment::Justify => 0.0,
            Alignment::Center => free / 2.0,
            Alignment::Right => free,
        };
        // `justify` fills every line but the last one, as CSS says, and a line
        // of Ahem spreads its free space over the spaces it holds.
        let spaces = line
            .placed
            .iter()
            .filter(|placed| !placed.glyph && placed.width > 0.0)
            .count();
        let extra = if align == Alignment::Justify && index < last && spaces > 0 {
            free / spaces as f32
        } else {
            0.0
        };
        let mut shift = 0.0;
        for placed in &line.placed {
            if !placed.glyph || placed.width <= 0.0 {
                shift += extra;
                continue;
            }
            let leading = ((height - placed.style.font_size) / 2.0).max(0.0);
            let run = TextRun {
                x: x + offset + placed.x + shift,
                y: top + leading,
                width: placed.width,
                height: placed.style.font_size,
                color: placed.style.color,
                decoration: placed.style.decoration,
            };
            match runs.last_mut() {
                Some(previous)
                    if previous.color == run.color
                        && previous.decoration == run.decoration
                        && (previous.height - run.height).abs() < 0.5
                        && (previous.y - run.y).abs() < 0.5
                        && (previous.x + previous.width - run.x).abs() < 0.5 =>
                {
                    previous.width += run.width;
                }
                _ => runs.push(run),
            }
        }
        top += height;
    }
    top - y
}
