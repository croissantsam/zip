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
//!
//! An `inline-block` box may hold block children. Its own pass lays them out in
//! its content box when the layout flow is in reach; before the line that holds
//! the box is built, a measure pass lays them out in a scratch flow so the box
//! takes the height they give it.

mod bidi;
mod collect;
mod control;
mod emit;
mod inline_box;
mod intrinsic;
mod lines;
mod mathvariant;
mod style;

use crate::font::FontSet;
use crate::{Containing, ContainingBlock, ContentRect, Flow, TextRun};
use collect::{Pending, Token};
use emit::{Frame, Sink, emit};
use inline_box::InlineBox;
use style::{
    Alignment, alignment, block_style, is_rtl, justifies_all, last_alignment, text_box_trim,
    text_indent,
};
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Lays out the inline content of one block and appends its text runs.
///
/// `x`, `y` and `width` are the top left corner and the width of the content
/// box. Returns the height the lines add to the content box, which
/// `text-box-trim` may reduce. This form has no layout flow: an inline box that
/// holds block children keeps the layout of its inline content alone, because
/// there is no box list to lay the blocks into. A caller that has the flow
/// calls [`layout_inline_in`] instead.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_inline(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    fonts: &FontSet,
    runs: &mut Vec<TextRun>,
) -> f32 {
    let mut sink = Sink::Runs(runs);
    layout(
        document, styles, node, x, y, width, fonts, None, None, None, None, &mut sink,
    )
}

/// Lays out the inline content of one block into the layout flow.
///
/// The sibling of [`layout_inline`] for a caller that has the flow: the block
/// children of an `inline-block` are laid out in its content box, into
/// `flow.boxes`, and counted in its height. `containing` is the containing
/// block that positioned descendants of the content resolve against.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_inline_in<'f>(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    containing: Containing,
    own: &crate::float::Floats,
    outside: &crate::float::Floats,
    clip: Option<[f32; 4]>,
    flow: &mut Flow<'f>,
) -> f32 {
    let fonts = flow.fonts;
    let mut sink = Sink::Flow(flow);
    layout(
        document,
        styles,
        node,
        x,
        y,
        width,
        fonts,
        Some(containing),
        Some(own),
        Some(outside),
        clip,
        &mut sink,
    )
}

/// The body of both entry points: collects the tokens, measures the inline
/// boxes, builds the lines and emits them into the sink.
#[allow(clippy::too_many_arguments)]
fn layout<'f>(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    fonts: &FontSet,
    containing: Option<Containing>,
    own: Option<&crate::float::Floats>,
    outside: Option<&crate::float::Floats>,
    clip: Option<[f32; 4]>,
    sink: &mut Sink<'_, 'f>,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let children = document.node(node).map(|node| node.children());
    for child in children.unwrap_or(&[]) {
        collect::collect(
            document,
            styles,
            *child,
            &style,
            &text,
            width.max(0.0),
            fonts,
            &mut tokens,
            &mut pending,
        );
    }
    if tokens.is_empty() {
        return 0.0;
    }
    // An inline box with block children takes the height of those blocks, which
    // is known only after they are laid out. The measure pass lays them out in
    // a scratch flow, so the box has its height before the line is built.
    if let Sink::Flow(flow) = sink {
        let viewport = flow.viewport;
        measure(document, styles, &mut tokens, viewport, fonts);
    }
    let content_width = width.max(0.0);
    let indent = text_indent(styles.get(node), content_width, style.font_size);
    let balance = styles.get(node).is_some_and(|computed| {
        computed
            .get(PropertyId::TextWrap)
            .trim()
            .eq_ignore_ascii_case("balance")
    });
    let lines = if balance {
        lines::build_balanced(&tokens, content_width, indent, fonts)
    } else {
        lines::build(&tokens, content_width, indent, fonts)
    };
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
    let mut obstacles = Vec::new();
    for floats in [own, outside].into_iter().flatten() {
        for (from_left, left, top, right, bottom) in floats.rects() {
            obstacles.push(lines::Obstacle {
                from_left,
                left,
                right,
                top,
                bottom,
            });
        }
    }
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
        containing: containing.unwrap_or(Containing {
            x,
            y,
            width: content_width,
            height: None,
            owner: ContainingBlock::Flow,
        }),
        z_index: crate::flow::stacking_info(document, styles, node).0,
        clip,
        obstacles,
    };
    emit(&lines, &frame, document, styles, fonts, sink)
}

/// The preferred width of the content of a block, for a float that shrinks
/// to fit its content.
///
/// The inline content is measured on one line without wrapping, and the block
/// children add their own preferred widths, margins included.
pub(crate) fn max_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    if let Some((intrinsic, _)) = crate::contain_intrinsic_size(styles.get(node)) {
        return intrinsic;
    }
    if let Some(width) = crate::contain_inline_width(styles.get(node)) {
        return width;
    }
    if crate::grid::is_grid(styles.get(node))
        && let Some(width) =
            crate::grid_style::intrinsic_width(styles.get(node), available.max(0.0))
    {
        return width;
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                document,
                styles,
                *child,
                &style,
                &text,
                available.max(0.0),
                fonts,
                &mut tokens,
                &mut pending,
            );
        }
    }
    let mut widest = 0.0f32;
    if !tokens.is_empty() {
        // The first line of the max-content measure carries the text indent.
        let indent = text_indent(styles.get(node), available.max(0.0), style.font_size);
        let preferred = if indent.hang_first || indent.hang_last {
            intrinsic::hanging_width(&tokens, indent.hang_first, indent.hang_last, fonts)
        } else {
            intrinsic::preferred_width(&tokens, fonts)
        };
        widest = (preferred + indent.first).max(0.0);
    }
    let base = available.max(0.0);
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let computed = styles.get(child);
        if crate::scheme(computed) == crate::Scheme::Absolute {
            continue;
        }
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
        let width = match crate::length(computed, PropertyId::Width) {
            Some(crate::Length::Auto) | None => {
                max_content_width(document, styles, child, base, fonts) + edges
            }
            Some(_) => metrics.content_width + edges,
        };
        widest = widest.max(width + margins);
    }
    let computed = styles.get(node);
    if let Some(aspect) = crate::aspect::read(computed)
        && let Some(height) = crate::used_height_in(computed, None, None)
    {
        let height = crate::flow::clamp_height(computed, None, base, height);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges_x = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
        let edges_y = metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
        let derived =
            aspect.width_for_height(height, edges_x, edges_y, crate::border_box(computed));
        widest = widest.max(derived);
    }
    widest.max(0.0)
}

/// The preferred minimum width of the content of a block, for a float that
/// shrinks to fit its content and for `width: min-content`.
///
/// The inline content is measured on the narrowest lines it can wrap into,
/// and the block children add their own preferred minimum widths.
pub(crate) fn min_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    if let Some((intrinsic, _)) = crate::contain_intrinsic_size(styles.get(node)) {
        return intrinsic;
    }
    if let Some(width) = crate::contain_inline_width(styles.get(node)) {
        return width;
    }
    if crate::grid::is_grid(styles.get(node))
        && let Some(width) =
            crate::grid_style::intrinsic_width(styles.get(node), available.max(0.0))
    {
        return width;
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                document,
                styles,
                *child,
                &style,
                &text,
                available.max(0.0),
                fonts,
                &mut tokens,
                &mut pending,
            );
        }
    }
    let mut narrowest = 0.0f32;
    if !tokens.is_empty() {
        narrowest = intrinsic::min_content_width(&tokens, fonts);
    }
    let base = available.max(0.0);
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let computed = styles.get(child);
        if crate::scheme(computed) == crate::Scheme::Absolute {
            continue;
        }
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
        let width = match crate::length(computed, PropertyId::Width) {
            Some(crate::Length::Auto) | None => {
                min_content_width(document, styles, child, base, fonts) + edges
            }
            Some(_) => metrics.content_width + edges,
        };
        narrowest = narrowest.max(width + margins);
    }
    let computed = styles.get(node);
    if let Some(aspect) = crate::aspect::read(computed)
        && let Some(height) = crate::used_height_in(computed, None, None)
    {
        let height = crate::flow::clamp_height(computed, None, base, height);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges_x = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
        let edges_y = metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
        let derived =
            aspect.width_for_height(height, edges_x, edges_y, crate::border_box(computed));
        narrowest = narrowest.max(derived);
    }
    narrowest.max(0.0)
}

/// Measures the block children of every inline box of a block, before the lines
/// are built.
///
/// An inline box may itself hold inline boxes, whose lines count their own block
/// children, so the walk goes into the tokens of each box first.
fn measure(
    document: &Document,
    styles: &ComputedStyles<'_>,
    tokens: &mut [Token],
    viewport: ViewportSize,
    fonts: &FontSet,
) {
    for token in tokens {
        let Token::Inline(inside) = token else {
            continue;
        };
        measure(document, styles, &mut inside.tokens, viewport, fonts);
        if inside.has_blocks() {
            let height = measure_blocks(document, styles, inside, viewport, fonts);
            inside.set_blocks_height(height);
        }
    }
}

/// Lays the block children of one inline box out in a scratch flow, to get the
/// height they take in its content box.
///
/// The scratch flow has its own box and run lists, so nothing of the measure
/// reaches the page. The width is the width of the inline box, and the boxes
/// start at the origin: only the height matters here.
fn measure_blocks(
    document: &Document,
    styles: &ComputedStyles<'_>,
    inside: &InlineBox,
    viewport: ViewportSize,
    fonts: &FontSet,
) -> f32 {
    let width = inside.width(fonts).max(0.0);
    let padding = inside.padding();
    let border = inside.border();
    let content = ContentRect {
        x: 0.0,
        y: 0.0,
        width,
        height: inside.declared_height(),
    };
    let containing = Containing {
        x: 0.0,
        y: 0.0,
        width: width + padding[1] + padding[3] + 2.0 * border,
        height: None,
        owner: ContainingBlock::Flow,
    };
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let image_sizes = std::collections::HashMap::new();
    let mut image_urls = Vec::new();
    let mut svg_shapes = Vec::new();
    let mut scratch = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: false,
        defer_absolute: true,
        viewport,
        fonts,
        image_sizes: &image_sizes,
        image_urls: &mut image_urls,
        svg: &mut svg_shapes,
    };
    crate::layout_children(
        document,
        inside.node(),
        styles,
        content,
        false,
        containing,
        &mut scratch,
    )
}
