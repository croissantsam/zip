//! The flow of block boxes: the body, its children and the positioned boxes.
//!
//! `layout_children` stacks the block children of one node, `layout_block` lays
//! out one of them with its descendants, and the modules `absolute` and `float`
//! place a box out of the flow.
//!
//! A floating child is laid out at the band the flow stands on, then placed at
//! the inline start or end of the room the floats of that band leave. It gives
//! the parent no height and the boxes after it no place. A block that
//! establishes its own formatting context starts below the floats it would
//! overlap, and the text of a block starts beside them, on its first band.

use crate::text;
use crate::*;
use block::{last_block_margin_bottom, overflow_visible};
use block_sizing::BlockSizing;
use block_sizing::resolve_block_size;
use children::{layout_children_floating, layout_children_range_floating};
use relative::relative_offsets;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

mod backgrounds;
mod block;
mod block_sizing;
mod children;
mod floats;
pub(crate) mod inline_blocks;
mod relative;
mod size;
mod stacking;
mod types;

pub(crate) use block::relative_shift;
pub(crate) use block::{
    layout_block, layout_block_bounded, layout_block_item, layout_block_item_bounded,
    layout_block_sized, layout_part,
};
pub(crate) use children::layout_children;
pub(crate) use floats::{FloatPlace, layout_float};

/// Lays out the block children of a box that establishes a formatting context.
///
/// Floats belong to the box itself here, so its automatic height reaches the
/// bottom of the lowest float margin box.
pub(crate) fn layout_children_contained(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let (height, floats) = layout_children_floating(
        document,
        parent,
        styles,
        content,
        collapse_first,
        containing,
        flow,
        true,
        &float::Floats::new(),
    );
    height.max(
        floats
            .extent()
            .map_or(0.0, |bottom| (bottom - content.y).max(0.0)),
    )
}
pub(crate) use size::{clamp_height, clamp_width};
pub(crate) use stacking::{creates_stacking_context, stacking_info};
pub(crate) use types::{BlockPlace, BlockSize, ClampFlow, ClampMode, Containing, Flow};

/// Sets the owning box index of every run added from `start` onward.
fn mark_runs(runs: &mut [TextRun], start: usize, index: usize) {
    for run in &mut runs[start..] {
        run.owner = Some(index as u32);
    }
}

/// The entries of the flow that one layout pass can append to.
///
/// A clamped block lays its subtree out once to count its lines, and again to
/// apply the clamp when it overflows. The snapshot removes what the first
/// pass appended before the second one runs.
struct FlowSnapshot {
    boxes: usize,
    runs: usize,
    rules: usize,
    image_urls: usize,
    svg: usize,
}

impl FlowSnapshot {
    /// Records the current lengths of the append-only outputs of the flow.
    fn capture(flow: &Flow<'_>) -> Self {
        Self {
            boxes: flow.boxes.len(),
            runs: flow.runs.len(),
            rules: flow.rules.len(),
            image_urls: flow.image_urls.len(),
            svg: flow.svg.len(),
        }
    }

    /// Drops every output added after the snapshot.
    fn restore(self, flow: &mut Flow<'_>) {
        flow.boxes.truncate(self.boxes);
        flow.runs.truncate(self.runs);
        flow.rules.truncate(self.rules);
        flow.image_urls.truncate(self.image_urls);
        flow.svg.truncate(self.svg);
    }
}

/// Lays out one block box inside or outside a `line-clamp` scope.
///
/// A block with its own `line-clamp` counts the lines of its subtree first.
/// When the count stays within the clamp, that pass is the result. When it
/// overflows, the pass is dropped and the subtree is laid out again with a
/// line budget shared by its block children and inline content.
#[allow(clippy::too_many_arguments)]
fn layout_block_inner(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
    independent: bool,
) -> f32 {
    if flow.clamp.exhausted() {
        return 0.0;
    }
    if !matches!(flow.clamp.mode, ClampMode::None) {
        let style = styles.get(node);
        let boundary = float::establishes(style)
            || flex::is_flex(style)
            || grid::is_grid(style)
            || table::is_table(style)
            || multicol::is_multicol(style)
            || children::is_fieldset(document, node);
        if boundary {
            let saved = std::mem::replace(&mut flow.clamp.mode, ClampMode::Suspended);
            let height = layout_block_body(
                document,
                node,
                styles,
                place,
                size,
                outside,
                flow,
                independent,
            );
            flow.clamp.mode = saved;
            return height;
        }
        return layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
    }
    let clamp = if text::clamp_requested(styles.get(node)) {
        text::clamp_for_block(document, styles, node, flow.fonts, place.parent.width)
    } else {
        None
    };
    let Some((lines, ellipsis)) = clamp else {
        return layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
    };
    let snapshot = FlowSnapshot::capture(flow);
    flow.clamp.mode = ClampMode::Count;
    flow.clamp.counted = 0;
    let height = layout_block_body(
        document,
        node,
        styles,
        place,
        size,
        outside,
        flow,
        independent,
    );
    let total = flow.clamp.counted;
    flow.clamp.mode = ClampMode::None;
    if total > lines {
        snapshot.restore(flow);
        flow.clamp.mode = ClampMode::Apply {
            remaining: lines,
            ellipsis,
        };
        let height = layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
        flow.clamp.mode = ClampMode::None;
        return height;
    }
    height
}

/// The body of [`layout_block`], with the floats that line boxes must keep
/// clear of.
#[allow(clippy::too_many_arguments)]
fn layout_block_body(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
    independent: bool,
) -> f32 {
    let BlockPlace {
        border_top,
        parent,
        containing,
    } = place;
    let BlockSize { height, .. } = size;
    let style = styles.get(node);
    let BlockSizing {
        metrics,
        is_image,
        is_svg,
        ratio_height,
        replaced_height,
    } = resolve_block_size(document, node, styles, style, parent, size, flow);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width + metrics.horizontal_edges();
    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = stacking_info(document, styles, node);
    let positioned = !matches!(scheme(style), Scheme::Flow);
    let stacking_context = creates_stacking_context(document, styles, node);
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let sides = border_sides(style);
    let side_slot = |index: usize| {
        if uniform.is_some() {
            return None;
        }
        let side = sides[index];
        if side.width <= 0.0 {
            return None;
        }
        side.color.map(|color| (side.width, color))
    };
    let border_left = side_slot(3);
    let border_right = side_slot(1);
    let border_top_side = side_slot(0);
    let border_bottom = side_slot(2);
    flow.boxes.push(BlockBox {
        x,
        y: border_top,
        width,
        height: 0.0,
        floating: false,
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
        border_radii: [[0.0; 2]; 4],
        filter: [FilterOp::None; 4],
        backdrop_filter: [FilterOp::None; 4],
        blend_mode: BlendMode::Normal,
        opacity: 1.0,
        transform_box: TransformBox::ViewBox,
        mask_gradient: None,
        mask_layer: None,
        mask_luminance: false,
        clip_path: None,
        gradient: None,
        gradient2: None,
        layer: None,
        layer2: None,
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: None,
        z_index: paint_z,
        transformed_ancestor,
        positioned,
        stacking_context,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left,
        border_right,
        border_top: border_top_side,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let collapse_first = !independent
        && metrics.border_top == 0.0
        && metrics.padding_top == 0.0
        && !float::establishes(style)
        && !has_leading_inline_content(document, styles, node);
    let content_height = height
        .map(|outer| (outer - metrics.vertical_edges()).max(0.0))
        .or(replaced_height)
        .or(ratio_height)
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)))
        .map(|resolved| clamp_height(style, parent.height, parent.width, resolved));
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is known when the box has one, otherwise it is
    // not yet, so a `bottom` offset against it counts as `auto`.
    let contained = style.is_some_and(|computed| {
        let display = computed.get(PropertyId::Display).trim();
        let inline = display.eq_ignore_ascii_case("inline")
            || display.eq_ignore_ascii_case("contents")
            || display.eq_ignore_ascii_case("none");
        !inline
            && computed
                .get(PropertyId::Contain)
                .split_whitespace()
                .any(|word| {
                    word.eq_ignore_ascii_case("layout")
                        || word.eq_ignore_ascii_case("paint")
                        || word.eq_ignore_ascii_case("strict")
                        || word.eq_ignore_ascii_case("content")
                })
    });
    let inside = if matches!(scheme(style), Scheme::Relative | Scheme::Absolute) || contained {
        Containing {
            x: x + metrics.border_left,
            y: border_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: content_height
                .map(|value| value + metrics.padding_top + metrics.padding_bottom),
            owner: ContainingBlock::Box(index),
        }
    } else {
        containing
    };
    let content = ContentRect {
        x: x + metrics.border_left + metrics.padding_left,
        y: border_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: content_height,
    };
    // A block whose inline content sits around lifted block children lays out
    // each anonymous inline segment in its place: before the first block,
    // between the blocks and after the last one.
    let block_children = inline_blocks::children(document, styles, node);
    // A block whose only block children are out of flow places those boxes
    // against the inline content it will lay out later. A scratch inline pass
    // records where each inline-level box would stand, before the children
    // pass places the absolute boxes in document order.
    let only_absolute = !block_children.is_empty()
        && block_children
            .iter()
            .all(|child| scheme(styles.get(*child)) == Scheme::Absolute);
    if only_absolute {
        let mut boxes = Vec::new();
        let mut runs = Vec::new();
        let mut rules = Vec::new();
        let mut urls = Vec::new();
        let mut svg = Vec::new();
        let mut scratch = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: false,
            defer_absolute: false,
            viewport: flow.viewport,
            fonts: flow.fonts,
            image_sizes: flow.image_sizes,
            image_urls: &mut urls,
            svg: &mut svg,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        let inline_content = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        text::layout_inline_in(
            inline_content,
            inside,
            &float::Floats::new(),
            &float::Floats::new(),
            None,
            &mut scratch,
        );
        flow.static_positions = scratch.static_positions.clone();
    }
    let segment_count =
        if is_svg || table::is_table(style) || multicol::handles_inline(document, node, styles) {
            1
        } else {
            text::inline_segment_count(document, styles, node, flow.fonts, Some(flow.image_sizes))
        };
    let direct_blocks = document
        .node(node)
        .map(|current| {
            current
                .children()
                .iter()
                .filter(|child| {
                    document
                        .node(**child)
                        .is_some_and(|inner| inner.as_element().is_some())
                        && is_block_child(document, **child, styles)
                })
                .count()
        })
        .unwrap_or(0);
    let general = !is_svg
        && !table::is_table(style)
        && !multicol::handles_inline(document, node, styles)
        && !block_children.is_empty()
        && direct_blocks != block_children.len()
        && segment_count == block_children.len() + 1;
    let before_only = !general
        && !is_svg
        && !table::is_table(style)
        && has_leading_inline_content(document, styles, node)
        && !crate::margin::has_trailing_inline_content(document, styles, node);
    let mut before_height = 0.0;
    let mut child_content = content;
    if before_only {
        let inline = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let before_start = flow.runs.len();
        before_height =
            text::layout_inline_in(inline, inside, &float::Floats::new(), outside, None, flow);
        mark_runs(flow.runs, before_start, index);
        child_content.y += before_height;
    }
    let middle_split = if general
        || before_only
        || is_svg
        || table::is_table(style)
        || multicol::handles_inline(document, node, styles)
    {
        None
    } else {
        inline_segment_split(document, styles, node)
    };
    let mut middle_inline_height = 0.0;
    let (children_height, floats) = if general {
        let empty_segments =
            text::inline_segments_empty(document, styles, node, flow.fonts, Some(flow.image_sizes));
        let mut top = content.y;
        let mut pending_margin = 0.0f32;
        let mut placed_floats = float::Floats::new();
        for segment in 0..=block_children.len() {
            let empty = empty_segments.get(segment).copied().unwrap_or(true);
            if empty {
                if segment == block_children.len() && pending_margin != 0.0 {
                    top += pending_margin;
                }
            } else {
                if pending_margin != 0.0 {
                    top += pending_margin;
                }
                pending_margin = 0.0;
                let inline_content = text::InlineContent {
                    document,
                    styles,
                    node,
                    x: content.x,
                    y: top,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                };
                let segment_start = flow.runs.len();
                let height = text::layout_inline_segment_in(
                    inline_content,
                    segment,
                    inside,
                    &placed_floats,
                    outside,
                    None,
                    flow,
                );
                mark_runs(flow.runs, segment_start, index);
                top += height;
            }
            if segment < block_children.len() {
                let child_content = ContentRect { y: top, ..content };
                let (block_height, block_pending, block_floats) = layout_children_range_floating(
                    document,
                    node,
                    styles,
                    child_content,
                    collapse_first && top == content.y && pending_margin == 0.0,
                    inside,
                    flow,
                    independent,
                    pending_margin,
                    Some((segment, segment + 1)),
                    outside,
                );
                top += block_height;
                pending_margin = block_pending;
                placed_floats = placed_floats.merged(&block_floats);
            }
        }
        (top - content.y, placed_floats)
    } else if is_svg {
        (0.0, float::Floats::new())
    } else if let Some(split) = middle_split {
        let block_count = inline_blocks::children(document, styles, node).len();
        let (before_height_blocks, _, before_floats) = layout_children_range_floating(
            document,
            node,
            styles,
            child_content,
            collapse_first && !before_only,
            inside,
            flow,
            independent,
            0.0,
            Some((0, split)),
            outside,
        );
        let inline_content = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y + before_height + before_height_blocks,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let middle_start = flow.runs.len();
        middle_inline_height =
            text::layout_inline_in(inline_content, inside, &before_floats, outside, None, flow);
        mark_runs(flow.runs, middle_start, index);
        let after_content = ContentRect {
            y: child_content.y + before_height_blocks + middle_inline_height,
            ..child_content
        };
        let (after_height, _, after_floats) = if split < block_count {
            layout_children_range_floating(
                document,
                node,
                styles,
                after_content,
                false,
                inside,
                flow,
                independent,
                0.0,
                Some((split, block_count)),
                outside,
            )
        } else {
            (0.0, 0.0, before_floats)
        };
        (
            before_height_blocks + middle_inline_height + after_height,
            after_floats,
        )
    } else {
        layout_children_floating(
            document,
            node,
            styles,
            child_content,
            collapse_first && !before_only,
            inside,
            flow,
            independent,
            outside,
        )
    };
    // The text of the block starts below its block children and keeps clear of
    // the floats of the first band.
    let text_top = content.y + before_height + children_height;
    let (text_x, text_width) = floats.free(text_top, content);
    let clip_x = clips(style);
    let clip_y = clips_y(style);
    let provisional_height = content
        .height
        .map_or(1.0e7, |height| height + metrics.vertical_edges());
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height: provisional_height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    let clip = (clip_x || clip_y).then(|| {
        [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ]
    });
    let text_height = if general {
        // Every anonymous inline segment is already laid out between the blocks.
        0.0
    } else if is_svg || table::is_table(style) {
        // The inline content of a table is wrapped in anonymous cells, which
        // the table pass lays out.
        0.0
    } else if before_only {
        before_height
    } else if middle_split.is_some() {
        middle_inline_height
    } else if multicol::handles_inline(document, node, styles) {
        // A multi-column container of inline content lays that content out in
        // `multicol`, so this pass does not lay it out a second time.
        0.0
    } else {
        let content = text::InlineContent {
            document,
            styles,
            node,
            x: text_x,
            y: text_top,
            width: text_width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let text_start = flow.runs.len();
        let height = text::layout_inline_in(content, inside, &floats, outside, clip, flow);
        mark_runs(flow.runs, text_start, index);
        height
    };
    let self_collapsing = content.height.is_none()
        && crate::margin::through_margin(document, node, styles, parent.width).is_some();
    let natural_height = if self_collapsing {
        0.0
    } else {
        contain_intrinsic_size(style)
            .map(|(_, height)| height)
            .unwrap_or(children_height + text_height)
    };
    let automatic_minimum_height = style.is_none_or(|computed| {
        let text = computed.get(PropertyId::MinHeight).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    });
    let auto_height = match content.height {
        Some(height)
            if ratio_height.is_some() && overflow_visible(style) && automatic_minimum_height =>
        {
            let bottom_margin = last_block_margin_bottom(document, styles, node, content.width);
            height.max((natural_height - bottom_margin).max(0.0))
        }
        // A table height is a minimum for its rows; the caption adds height
        // outside it, so the table box is at least the height the table pass
        // returns and at least the declared height.
        Some(height) if table::is_table(style) => height.max(natural_height),
        Some(height) => height,
        None => natural_height,
    };
    let content_height = clamp_height(style, parent.height, parent.width, auto_height);
    let height = content_height + metrics.vertical_edges();
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    if clip_x || clip_y {
        let block_clip = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip_runs(&mut flow.runs[run_start..], block_clip);
    }
    let layers = backgrounds::block_layers(
        document,
        node,
        style,
        is_image,
        flow.image_sizes,
        flow.image_urls,
        backgrounds::Geometry {
            x,
            border_top,
            width,
            height,
            content,
            content_width: metrics.content_width,
            content_height,
        },
    );
    let block_radius = layers.radius;
    let block_shape = layers.shape;
    let background_image = layers.background_image;
    let background_image2 = layers.background_image2;
    let content_image = layers.content_image;
    let mask_layer = layers.mask_layer;
    let mask_luminance = layers.mask_luminance;
    let mut svg_paint: Option<(usize, usize, bool)> = None;
    if is_svg {
        let (shapes, foreign, grouped) = crate::svg::layout_inline_svg(
            document,
            node,
            [content.x, content.y],
            content.width,
            content_height,
            style.map(|style| style.get(zip_style::PropertyId::Color)),
        );
        let viewport = flow.viewport;
        let fonts = flow.fonts;
        let image_sizes = flow.image_sizes;
        let start = flow.svg.len();
        flow.svg.extend(shapes);
        let count = flow.svg.len() - start;
        crate::svg::fill_foreign(
            document,
            styles,
            &mut flow.svg[start..],
            &foreign,
            viewport,
            fonts,
            image_sizes,
            flow.image_urls,
        );
        svg_paint = Some((start, count, grouped));
    }
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.overflow_clip = Some(clip_rect);
        block.gradient = gradient(style, width, height);
        block.gradient2 = gradient2(style, width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.clip_path = clip_path(style, width, height);
        block.layer = layer(style, x, border_top, width, height);
        block.layer2 = layer2(style, x, border_top, width, height);
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
        block.mask_layer = mask_layer;
        block.mask_luminance = mask_luminance;
        set_paint_fields(block, style, width, height);
        if let Some((start, count, grouped)) = svg_paint {
            block.svg_range = (start as u32, count as u32);
            if grouped {
                block.stacking_context = true;
            }
        }
        // A relative box moves after this pass, but its offset path is measured
        // from where the box ends up, so the shift counts here.
        let (dx, dy) = match scheme(style) {
            Scheme::Relative => {
                relative_delta(&relative_offsets(style, parent.width, parent.height))
            }
            _ => (0.0, 0.0),
        };
        block.transform = transform(
            style,
            Place {
                x: x + dx,
                y: border_top + dy,
                width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: parent.height.map(|h| [parent.x, parent.y, parent.width, h]),
            },
        );
    }
    if clip_x || clip_y {
        let area = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip::restrict(
            area,
            Some(index),
            &mut flow.boxes[index + 1..],
            &mut flow.runs[run_start..],
        );
    }
    height
}

/// Returns how many block children come before one inline run that sits
/// strictly between two blocks, when that run is the only inline content of
/// the box. `None` leaves the usual leading, trailing and single-pass layout.
fn inline_segment_split(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> Option<usize> {
    let current = document.node(node)?;
    let blocks = inline_blocks::children(document, styles, node);
    if blocks.is_empty() {
        return None;
    }
    let mut block_index = 0usize;
    let mut split = None;
    let mut after_split = false;
    let mut direct_blocks = 0usize;
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if text.trim().is_empty() {
                continue;
            }
            if block_index == 0 || block_index >= blocks.len() {
                return None;
            }
            if after_split {
                return None;
            }
            split.get_or_insert(block_index);
            after_split = true;
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let name = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| name.eq_ignore_ascii_case(silent))
        {
            continue;
        }
        let computed = styles.get(*child);
        if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none"))
            || scheme(computed) == Scheme::Absolute
            || float::side(computed).is_some()
        {
            continue;
        }
        if blocks.contains(child) {
            if after_split {
                after_split = false;
            }
            block_index += 1;
            direct_blocks += 1;
            continue;
        }
        if inline_element_has_content(document, styles, *child) {
            if block_index == 0 || block_index >= blocks.len() || after_split {
                return None;
            }
            split.get_or_insert(block_index);
            after_split = true;
        }
    }
    if direct_blocks != blocks.len() {
        return None;
    }
    split
}

/// Reports whether the inline content of a block comes before its first block
/// child. This covers an inline element with text and generated `::before`
/// text, so the text pass can lay it out ahead of the block children.
fn has_leading_inline_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    if styles
        .before_text(node)
        .is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return true;
            }
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let name = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| name.eq_ignore_ascii_case(silent))
        {
            continue;
        }
        let computed = styles.get(*child);
        if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none"))
            || scheme(computed) == Scheme::Absolute
            || float::side(computed).is_some()
        {
            continue;
        }
        if is_block_child(document, *child, styles)
            || flex::is_flex(computed)
            || grid::is_grid(computed)
            || float::block_level(computed)
        {
            return false;
        }
        if inline_element_has_content(document, styles, *child) {
            return true;
        }
    }
    false
}

/// Reports whether an inline element renders inline content before any block
/// child of its parent.
fn inline_element_has_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    if styles
        .before_text(node)
        .is_some_and(|text| !text.is_empty())
        || styles.after_text(node).is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    let Some(current) = document.node(node) else {
        return false;
    };
    let Some(element) = current.as_element() else {
        return false;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br")
        || name.eq_ignore_ascii_case("textarea")
        || crate::image::is_image_element(document, node)
    {
        return true;
    }
    let computed = styles.get(node);
    if computed.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) || scheme(computed) != Scheme::Flow
    {
        return true;
    }
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return true;
            }
            continue;
        }
        if inner.as_element().is_none() {
            continue;
        }
        if inline_element_has_content(document, styles, *child) {
            return true;
        }
    }
    false
}
