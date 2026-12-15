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
//! the font keeps its square in the middle. `text-box-trim` takes that leading
//! back at the start and at the end of the block.
//!
//! Only the inline content of a block is laid out here. A block child, and an
//! absolutely positioned one, is laid out by its own pass, so this module skips
//! it and its subtree. The collection of the tokens is in `collect.rs`, the
//! line boxes in `lines.rs`, and the style of the text in `style.rs`.

mod collect;
mod control;
mod emit;
mod inline_box;
mod lines;
mod style;

use crate::TextRun;
use emit::{Frame, emit};
use style::{
    Alignment, alignment, block_style, is_rtl, justifies_all, last_alignment, text_box_trim,
    text_indent,
};
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out the inline content of one block and appends its text runs.
///
/// `x`, `y` and `width` are the top left corner and the width of the content
/// box. Returns the height the lines add to the content box, which
/// `text-box-trim` may reduce.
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
        collect::collect(
            document,
            styles,
            *child,
            &style,
            &text,
            width.max(0.0),
            &mut tokens,
            &mut pending,
        );
    }
    if tokens.is_empty() {
        return 0.0;
    }
    let content_width = width.max(0.0);
    let indent = text_indent(styles.get(node), content_width, style.font_size);
    let lines = lines::build(&tokens, content_width, indent);
    // A right to left block mirrors its lines, so the alignment keeps naming
    // the start and the end, never the left and the right.
    let rtl = is_rtl(document, styles, node);
    let align = alignment(styles.get(node), rtl);
    // `text-align-last: auto` keeps the alignment of the other lines, but the
    // last line of a `justify` block stays at the start edge, as CSS says.
    let last_align = last_alignment(styles.get(node), rtl).unwrap_or_else(|| {
        if justifies_all(styles.get(node)) {
            Alignment::Justify
        } else if align == Alignment::Justify {
            Alignment::Start
        } else {
            align
        }
    });
    let (trim_start, trim_end) = text_box_trim(styles.get(node));
    let frame = Frame {
        x,
        y,
        width: content_width,
        align,
        last_align,
        rtl,
        line_height: style.line_height,
        trim_start,
        trim_end,
    };
    emit(&lines, &frame, runs)
}
