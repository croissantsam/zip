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
use relative::relative_offsets;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

pub(crate) mod inline_blocks;
mod relative;
mod size;

pub(crate) use size::{clamp_height, clamp_width};

/// Returns the pixel shift of a `position: relative` box.
pub(crate) fn relative_shift(
    style: Option<&zip_style::ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> (f32, f32) {
    relative_delta(&relative_offsets(style, width, height))
}

/// Returns the effective paint layer of a box and whether an ancestor creates
/// a stacking context.
///
/// `z-index` applies to positioned boxes and to flex and grid items. A positive
/// layer carries its descendants with it, so a child stays inside the stacking
/// context of its parent. A stacking-context ancestor traps positive layers
/// below it unless an outer positive layer contains that ancestor.
pub(crate) fn stacking_info(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> (i32, bool) {
    let effective_self = effective_z_index(document, styles, node);
    let mut trapped = false;
    let mut layer = 0;
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(parent) = current {
        if creates_stacking_context(document, styles, parent) {
            trapped = true;
            layer = 0;
        }
        let z = effective_z_index(document, styles, parent);
        if z != 0 {
            layer = z;
        }
        current = document.node(parent).and_then(|node| node.parent());
    }
    if layer != 0 {
        (layer, trapped)
    } else if effective_self > 0 && trapped {
        (0, trapped)
    } else {
        (effective_self, trapped)
    }
}

/// Reports whether `z-index` applies to this element.
fn z_index_applies(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(style) = styles.get(node) else {
        return false;
    };
    let position = style.get(zip_style::PropertyId::Position).trim();
    if position.eq_ignore_ascii_case("relative")
        || position.eq_ignore_ascii_case("absolute")
        || position.eq_ignore_ascii_case("fixed")
        || position.eq_ignore_ascii_case("sticky")
    {
        return true;
    }
    let parent_style = document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| styles.get(parent));
    parent_style.is_some_and(|parent| {
        crate::flex_style::is_flex(Some(parent)) || crate::grid::is_grid(Some(parent))
    })
}

/// Reads `z-index` when it applies to this element, and zero otherwise.
fn effective_z_index(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> i32 {
    let Some(style) = styles.get(node) else {
        return 0;
    };
    if z_index_applies(document, styles, node) {
        z_index(Some(style))
    } else {
        0
    }
}

/// Reports whether an element creates a stacking context that traps positive
/// layers below it.
fn creates_stacking_context(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    let Some(style) = styles.get(node) else {
        return false;
    };
    if crate::transform::of(Some(style), 0.0, 0.0).is_some() {
        return true;
    }
    if style
        .get(PropertyId::TransformStyle)
        .trim()
        .eq_ignore_ascii_case("preserve-3d")
    {
        return true;
    }
    let clip = style.get(PropertyId::ClipPath).trim();
    if !clip.is_empty() && !clip.eq_ignore_ascii_case("none") {
        return true;
    }
    let contain = style.get(PropertyId::Contain);
    if contain.split_whitespace().any(|word| {
        word.eq_ignore_ascii_case("paint")
            || word.eq_ignore_ascii_case("layout")
            || word.eq_ignore_ascii_case("strict")
            || word.eq_ignore_ascii_case("content")
    }) {
        return true;
    }
    let will_change = style.get(PropertyId::WillChange);
    for word in will_change.split([',', ' ', '\t', '\n']) {
        let word = word.trim();
        if word.is_empty() {
            continue;
        }
        if word.eq_ignore_ascii_case("z-index") {
            if z_index_applies(document, styles, node) {
                return true;
            }
        } else if [
            "transform",
            "opacity",
            "filter",
            "backdrop-filter",
            "perspective",
            "clip-path",
            "mask",
            "mask-image",
            "mix-blend-mode",
            "isolation",
            "contain",
        ]
        .iter()
        .any(|name| word.eq_ignore_ascii_case(name))
        {
            return true;
        }
    }
    if z_index_applies(document, styles, node) {
        let declared = style.get(PropertyId::ZIndex).trim();
        return !declared.is_empty()
            && !declared.eq_ignore_ascii_case("auto")
            && declared.parse::<i32>().is_ok();
    }
    false
}

/// The rectangle that an absolutely positioned box places itself against.
///
/// It is the padding box of the nearest positioned ancestor, or the viewport
/// when there is none. The height is `None` while the box below is still being
/// laid out, so a `bottom` offset against it counts as `auto`.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Containing {
    /// Left edge of the containing block, in viewport coordinates.
    pub(crate) x: f32,
    /// Top edge of the containing block, in viewport coordinates.
    pub(crate) y: f32,
    /// Width of the containing block, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the containing block, when it is definite.
    pub(crate) height: Option<f32>,
    /// The box that owns the containing block.
    pub(crate) owner: ContainingBlock,
}

/// The boxes and the text runs of the page being laid out.
///
/// The two travel together because one shift moves both: a relative box
/// displaces its text with it, and so does an absolutely positioned one.
pub(crate) struct Flow<'a> {
    /// Block boxes, in paint order.
    pub(crate) boxes: &'a mut Vec<BlockBox>,
    /// Text runs, in paint order.
    pub(crate) runs: &'a mut Vec<TextRun>,
    /// Gap rules to paint, in paint order. The flex pass adds to it.
    pub(crate) rules: &'a mut Vec<Rule>,
    /// True when side borders of positioned boxes paint, which is off while
    /// grid and multicol gap rules are not painted yet.
    pub(crate) side_borders: bool,
    /// True when positioned boxes with no negative `z-index` paint after the
    /// in-flow boxes. Multicol pages keep their DOM paint order because their
    /// layout is not painted yet.
    pub(crate) defer_absolute: bool,
    /// Size of the viewport, which `vw`, `vh`, `vmin` and `vmax` resolve
    /// against.
    pub(crate) viewport: zip_base::ViewportSize,
    /// Fonts the page draws text with.
    pub(crate) fonts: &'a FontSet,
    /// Decoded size of every image resource of the page, by URL.
    pub(crate) image_sizes: &'a std::collections::HashMap<String, crate::ImageSize>,
    /// URLs of the images the layout placed, in index order.
    pub(crate) image_urls: &'a mut Vec<String>,
    /// Painted SVG shapes of the page, in paint order.
    pub(crate) svg: &'a mut Vec<SvgShape>,
}

/// Lays out the block children of one node, one below the other.
///
/// Pushes each child box, then the boxes of its descendants, into `boxes`. The
/// boxes start at `content_x` and `content_y`, the top left corner of the
/// parent content box, and a child is at most `content_width` wide. Returns the
/// used content height, margins included.
///
/// Adjacent margins collapse: the gap between two children is the larger of the
/// bottom margin of the first and the top margin of the second. With
/// `collapse_first`, the top margin of the first child collapsed with the
/// parent margin, so it adds nothing here.
pub(crate) fn layout_children(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_children_floating(
        document,
        parent,
        styles,
        content,
        collapse_first,
        containing,
        flow,
    )
    .0
}

/// Lays out the block children of one node and keeps its floats.
///
/// The floats are returned so the caller can keep the inline content of the
/// block clear of them.
fn layout_children_floating(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> (f32, float::Floats) {
    // A grid container places its children in tracks, a flex container on one
    // line, and a block stacks them; every other box keeps the block path.
    if multicol::is_multicol(styles.get(parent)) {
        let height = multicol::layout_multicol(document, parent, styles, content, containing, flow);
        return (height, float::Floats::new());
    }
    if grid::is_grid(styles.get(parent)) {
        let height = grid::layout_grid(document, parent, styles, content, containing, flow);
        return (height, float::Floats::new());
    }
    if flex::is_flex(styles.get(parent)) {
        let height = flex::layout_flex(document, parent, styles, content, containing, flow);
        return (height, float::Floats::new());
    }
    let container_writing = styles.get(parent).map_or(String::new(), |style| {
        style
            .get(PropertyId::WritingMode)
            .trim()
            .to_ascii_lowercase()
    });
    let container_vertical = matches!(
        container_writing.as_str(),
        "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
    );
    let container_block_right =
        container_vertical && matches!(container_writing.as_str(), "vertical-rl" | "sideways-rl");
    let container_rtl = styles.get(parent).is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });
    let parent_style = styles.get(parent);
    let definite_width = matches!(
        length(parent_style, PropertyId::Width),
        Some(value) if !matches!(value, Length::Auto)
    );
    let definite_height = matches!(
        length(parent_style, PropertyId::Height),
        Some(value) if !matches!(value, Length::Auto)
    );
    let mut top = content.y;
    let mut pending_bottom: f32 = 0.0;
    let mut first = true;
    let mut floats = float::Floats::new();
    let mut deferred: Vec<(NodeId, f32)> = Vec::new();
    if document.node(parent).is_none() {
        return (0.0, floats);
    }
    // A block held by an inline wrapper takes the wrapper's place when the
    // wrapper carries no content before it; `inline_blocks` explains when.
    for child in inline_blocks::children(document, styles, parent) {
        let style = styles.get(child);
        // A flex container is block-level in the flow even when its `display`
        // is `flex`, which `is_block_child` does not accept.
        // `display: flow-root` is a block box too, and `is_block_child` does not
        // read it.
        if !is_block_child(document, child, styles)
            && !flex::is_flex(style)
            && !float::block_level(style)
            && float::side(style).is_none()
            && scheme(style) != Scheme::Absolute
        {
            continue;
        }
        // A float leaves the flow: it gives no height to this block and no
        // place to the boxes after it, and it collapses no margin.
        if let Some(side) = float::side(style) {
            layout_float(
                document,
                child,
                styles,
                FloatPlace {
                    side,
                    line_top: top + pending_bottom,
                    content,
                    containing,
                },
                &mut floats,
                flow,
            );
            continue;
        }
        let margin_top = if first && collapse_first {
            0.0
        } else {
            outer_top_margin(document, child, styles, content.width)
        };
        let child_top = if first {
            top + margin_top
        } else {
            top + collapse(pending_bottom, margin_top)
        };
        // `clear` moves the box below the floats it names before its own
        // layout starts, so its top margin is kept and its content follows.
        let clear = float::clear(style);
        let clearance = floats.clearance(clear, child_top);
        let child_top = clearance.unwrap_or(child_top);
        if scheme(style) == Scheme::Absolute {
            // Out of the flow: it gives no height to the parent and no place
            // to its siblings, and it does not collapse a margin with them.
            // A positioned box with a negative `z-index` paints below the
            // in-flow boxes; the others paint after the in-flow siblings of
            // their stacking context, so they wait until those are laid out.
            if flow.defer_absolute && effective_z_index(document, styles, child) >= 0 {
                deferred.push((child, child_top));
            } else {
                layout_absolute(
                    document, child, styles, child_top, content, containing, flow,
                );
            }
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let mut child_parent = content;
        let mut child_top = child_top;
        if container_vertical || container_rtl {
            let metrics = horizontal_in(style, content.width, 0.0, Some(flow.viewport));
            let border_width = metrics.content_width + metrics.horizontal_edges();
            if (container_block_right || (!container_vertical && container_rtl)) && definite_width {
                let margin_right = float::margin(style, PropertyId::MarginRight, content.width);
                let desired_x = content.x + content.width - margin_right - border_width;
                child_parent.x = desired_x - metrics.margin_left;
            }
            if container_vertical && container_rtl && definite_height && content.height.is_some() {
                if let Some(height) = used_height_in(style, content.height, Some(flow.viewport)) {
                    let margin_bottom =
                        float::margin(style, PropertyId::MarginBottom, content.width);
                    let border_height = height + metrics.vertical_edges();
                    child_top =
                        content.y + content.height.unwrap_or(0.0) - margin_bottom - border_height;
                }
            }
        }
        let height = layout_block_beside(
            document,
            child,
            styles,
            BlockPlace {
                border_top: child_top,
                parent: child_parent,
                containing,
            },
            &floats,
            flow,
        );
        let mut bottom = child_top + height;
        if height == 0.0 && clearance.is_none() {
            // A box of zero height with no border and no padding lets its top
            // and bottom margins collapse with each other and with the margins
            // around it: nothing advances, and the largest margin survives.
            let margin_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
            pending_bottom = collapse(collapse(pending_bottom, margin_top), margin_bottom);
            first = false;
            continue;
        }
        // A box that establishes its own block formatting context starts below
        // the floats it would overlap. A zero-width box also takes the inline
        // position the floats leave free.
        if float::establishes(style) {
            let mut dx = 0.0;
            let mut dy = 0.0;
            if let Some(block) = flow.boxes.get(start) {
                if block.width <= 0.0 {
                    if let Some([left, top]) =
                        floats.place_zero_width(block.y, block.height, content)
                    {
                        dx = left - block.x;
                        dy = top - block.y;
                    }
                } else if let Some(edge) =
                    floats.avoid(block.x, block.x + block.width, block.y, block.height)
                {
                    dy = edge - block.y;
                }
            }
            if dx != 0.0 || dy != 0.0 {
                shift(&mut flow.boxes[start..], dx, dy);
                shift_runs(&mut flow.runs[run_start..], dx, dy);
                bottom += dy;
            }
        }
        if scheme(style) == Scheme::Relative {
            let offsets = relative_offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
        top = bottom;
        pending_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
        first = false;
    }
    for (child, child_top) in deferred {
        layout_absolute(
            document, child, styles, child_top, content, containing, flow,
        );
    }
    (top - content.y + pending_bottom, floats)
}

/// The box and place of one block layout pass.
#[derive(Clone, Copy)]
pub(crate) struct BlockPlace {
    /// Top edge of the border box.
    pub(crate) border_top: f32,
    /// The content box of the parent.
    pub(crate) parent: ContentRect,
    /// The box that owns the containing block.
    pub(crate) containing: Containing,
}

/// Imposed content width and border-box height of a block box.
#[derive(Clone, Copy)]
pub(crate) struct BlockSize {
    /// Imposed content width, when some.
    pub(crate) width: Option<f32>,
    /// Imposed border-box height, when some.
    pub(crate) height: Option<f32>,
}

/// The place and floats of one floating box.
struct FloatPlace {
    /// Side of the float.
    side: float::Side,
    /// Top edge of the line the float starts on.
    line_top: f32,
    /// The content box of the parent.
    content: ContentRect,
    /// The box that owns the containing block.
    containing: Containing,
}

/// Lays out one floating box and places its margin box in a line of floats.
///
/// The box is laid out first at the band the flow stands on, then the whole
/// subtree moves by the shift that puts its margin box where the floats allow.
/// The caller does not advance, so the float gives the parent no height.
fn layout_float(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: FloatPlace,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    let FloatPlace {
        side,
        line_top,
        content,
        containing,
    } = place;
    let style = styles.get(node);
    let base = content.width;
    let margin_left = float::margin(style, PropertyId::MarginLeft, base);
    let margin_right = float::margin(style, PropertyId::MarginRight, base);
    let margin_top = float::margin(style, PropertyId::MarginTop, base);
    let margin_bottom = float::margin(style, PropertyId::MarginBottom, base);
    // A float carries `clear` too: it starts below the floats on the side it
    // names before it looks for room of its own.
    let line_top = floats
        .clearance(float::clear(style), line_top)
        .unwrap_or(line_top);
    let start = flow.boxes.len();
    let run_start = flow.runs.len();
    let border_top = line_top + margin_top;
    // A float with an automatic width shrinks to fit its content, bounded by
    // the width of the containing block.
    let mut imposed = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => {
            let available = content.width.max(0.0);
            let preferred = text::max_content_width(document, styles, node, available, flow.fonts);
            let minimum = text::min_content_width(document, styles, node, available, flow.fonts);
            Some(minimum.max(available).min(preferred))
        }
        Some(_) => None,
    };
    if let (Some(aspect), Some(width)) = (crate::aspect::read(style), imposed) {
        let metrics = horizontal_in(style, content.width, 0.0, Some(flow.viewport));
        let edges_x = metrics.horizontal_edges();
        let edges_y = metrics.vertical_edges();
        if let Some(height) = used_height_in(style, content.height, Some(flow.viewport)) {
            let height = clamp_height(style, content.height, content.width, height);
            imposed = Some(aspect.width_for_height(height, edges_x, edges_y, border_box(style)));
        } else {
            let height = aspect.height_for_width(width, edges_x, edges_y, border_box(style));
            let clamped = clamp_height(style, content.height, content.width, height);
            if clamped != height {
                imposed =
                    Some(aspect.width_for_height(clamped, edges_x, edges_y, border_box(style)));
            }
        }
    }
    let height = layout_block_sized(
        document,
        node,
        styles,
        BlockPlace {
            border_top,
            parent: content,
            containing,
        },
        imposed,
        flow,
    );
    let Some((width, x)) = flow.boxes.get(start).map(|block| (block.width, block.x)) else {
        return;
    };
    let outer = float::Outer {
        width: width + margin_left + margin_right,
        height: height + margin_top + margin_bottom,
    };
    let [left, top] = floats.place(side, outer, line_top, content);
    let dx = left + margin_left - x;
    let dy = top + margin_top - border_top;
    shift(&mut flow.boxes[start..], dx, dy);
    shift_runs(&mut flow.runs[run_start..], dx, dy);
}

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
pub(crate) fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_sized(document, node, styles, place, None, flow)
}

/// Reports whether a box lets its content overflow visually, so its automatic
/// minimum size is content based.
fn overflow_visible(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|computed| {
        computed
            .get(PropertyId::Overflow)
            .trim()
            .eq_ignore_ascii_case("visible")
            && computed
                .get(PropertyId::OverflowY)
                .trim()
                .eq_ignore_ascii_case("visible")
    })
}

/// Recomputes the horizontal `auto` margins of a box after its content width
/// changed.
fn horizontal_auto_margins(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
    metrics: &mut Horizontal,
) {
    let left = margin(style, PropertyId::MarginLeft, base, 0.0);
    let right = margin(style, PropertyId::MarginRight, base, 0.0);
    let free = (base - metrics.content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0))
        .max(0.0);
    metrics.margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
}

/// Returns the bottom margin of the last block child in flow, if any.
fn last_block_margin_bottom(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
) -> f32 {
    inline_blocks::children(document, styles, node)
        .into_iter()
        .rev()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
        .map_or(0.0, |child| {
            vertical_margin(styles.get(child), PropertyId::MarginBottom, base)
        })
}

/// Lays out one block box whose line boxes keep clear of the floats of its
/// parent container.
pub(crate) fn layout_block_beside(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        BlockSize {
            width: None,
            height: None,
        },
        outside,
        flow,
    )
}

/// Lays out one block box with an imposed content width.
///
/// `Some(width)` takes the place of the `width` read from the style, which a
/// `flex-shrink` factor and a `min-content` size both need. `None` is the
/// normal block flow.
pub(crate) fn layout_block_sized(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    width: Option<f32>,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_bounded(
        document,
        node,
        styles,
        place,
        BlockSize {
            width,
            height: None,
        },
        flow,
    )
}

/// Lays out a block box with imposed content width and border-box height.
pub(crate) fn layout_block_bounded(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        size,
        &float::Floats::new(),
        flow,
    )
}

/// The body of [`layout_block`], with the floats that line boxes must keep
/// clear of.
fn layout_block_inner(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
) -> f32 {
    let BlockPlace {
        border_top,
        parent,
        containing,
    } = place;
    let BlockSize { width, height } = size;
    let style = styles.get(node);
    let is_image = is_image_element(document, node);
    let is_svg = is_svg_element(document, node);
    let mut metrics = horizontal_in(style, parent.width, 0.0, Some(flow.viewport));
    let aspect = crate::aspect::read(style);
    let width_auto =
        width.is_none() && matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    let width_keyword_used = width_keyword(style).is_some();
    if let Some(imposed) = width {
        metrics.content_width = imposed.max(0.0);
    }
    let vertical = style.is_some_and(|style| {
        let mode = style.get(PropertyId::WritingMode).trim();
        mode.eq_ignore_ascii_case("vertical-rl")
            || mode.eq_ignore_ascii_case("vertical-lr")
            || mode.eq_ignore_ascii_case("sideways-rl")
            || mode.eq_ignore_ascii_case("sideways-lr")
    });
    if !vertical
        && !grid::is_subgrid(style)
        && let Some(keyword) = width_keyword(style)
    {
        let intrinsic = if keyword.eq_ignore_ascii_case("min-content") {
            text::min_content_width(document, styles, node, parent.width, flow.fonts)
        } else {
            let maximum = text::max_content_width(document, styles, node, parent.width, flow.fonts);
            if keyword.eq_ignore_ascii_case("fit-content") {
                let minimum =
                    text::min_content_width(document, styles, node, parent.width, flow.fonts);
                minimum.max(maximum.min(parent.width.max(0.0)))
            } else {
                maximum
            }
        };
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    if !vertical
        && width.is_none()
        && grid::is_grid(style)
        && grid::is_inline_grid(style)
        && matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
        && let Some(intrinsic) = grid_style::intrinsic_width(style, parent.width)
            .or_else(|| contain_intrinsic_size(style).map(|(width, _)| width))
            .or_else(|| contain_inline_width(style))
    {
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    // In a vertical writing mode the block axis runs across, so an automatic
    // width takes the contained intrinsic block size.
    if vertical
        && width.is_none()
        && width_auto
        && let Some((intrinsic, _)) = contain_intrinsic_size(style)
    {
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    // An inline flex container with size containment takes its intrinsic width
    // when it declares none, like any other inline-level box that shrinks to fit.
    if !vertical
        && width.is_none()
        && flex::is_flex(style)
        && style.is_some_and(|style| {
            style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("inline-flex")
        })
        && width_auto
        && let Some((intrinsic, _)) = contain_intrinsic_size(style)
    {
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    let edges_x = metrics.horizontal_edges();
    let edges_y = metrics.vertical_edges();
    let specified_height = height
        .map(|outer| (outer - edges_y).max(0.0))
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)));
    let derive_from_height = (width_auto || width_keyword_used) && !is_image && !is_svg;
    if let (Some(aspect), Some(declared_height), true) =
        (aspect, specified_height, derive_from_height)
    {
        let declared_height = clamp_height(style, parent.height, parent.width, declared_height);
        let mut derived =
            aspect.width_for_height(declared_height, edges_x, edges_y, border_box(style));
        let automatic_minimum = style.is_none_or(|computed| {
            let text = computed.get(PropertyId::MinWidth).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if automatic_minimum && overflow_visible(style) {
            let minimum = text::min_content_width(document, styles, node, parent.width, flow.fonts);
            derived = derived.max(minimum.max(0.0));
        }
        metrics.content_width = derived;
        horizontal_auto_margins(style, parent.width, edges_x, &mut metrics);
    }
    clamp_width(style, parent.width, &mut metrics);
    let mut ratio_height = None;
    if let Some(aspect) = aspect
        && !is_image
        && !is_svg
        && specified_height.is_none()
    {
        let derived =
            aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style));
        let mut used = clamp_height(style, parent.height, parent.width, derived);
        if used != derived && width_auto {
            metrics.content_width =
                aspect.width_for_height(used, edges_x, edges_y, border_box(style));
            horizontal_auto_margins(style, parent.width, edges_x, &mut metrics);
            clamp_width(style, parent.width, &mut metrics);
            used = clamp_height(
                style,
                parent.height,
                parent.width,
                aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style)),
            );
        }
        ratio_height = Some(used);
    }
    let mut replaced_height = None;
    if is_image {
        let edges = metrics.horizontal_edges();
        let (used_width, used_height) = replaced_size(
            document,
            node,
            style,
            crate::image::ReplacedBox {
                base_width: parent.width,
                base_height: parent.height,
                viewport: flow.viewport,
                edges,
            },
            flow.image_sizes,
        )
        .unwrap_or((metrics.content_width, 0.0));
        metrics.content_width = width.map_or(used_width, |imposed| imposed.max(0.0));
        let left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
        let right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        if left_auto || right_auto {
            let left = if left_auto { 0.0 } else { metrics.margin_left };
            let right = if right_auto {
                0.0
            } else {
                length_px(style, PropertyId::MarginRight, parent.width).unwrap_or(0.0)
            };
            let free = (parent.width - metrics.content_width - edges - left - right).max(0.0);
            metrics.margin_left = match (left_auto, right_auto) {
                (true, true) => free / 2.0,
                (true, false) => free,
                _ => metrics.margin_left,
            };
        }
        let before_clamp = metrics.content_width;
        clamp_width(style, parent.width, &mut metrics);
        let mut used_height = if used_width > 0.0 && metrics.content_width != before_clamp {
            used_height * metrics.content_width / used_width
        } else {
            used_height
        };
        let height_auto = matches!(length(style, PropertyId::Height), Some(Length::Auto) | None);
        if height_auto
            && let Some(aspect) = crate::aspect::read(style)
            && !aspect.auto
        {
            let edges_y = metrics.vertical_edges();
            let height =
                aspect.height_for_width(metrics.content_width, edges, edges_y, border_box(style));
            used_height = clamp_height(style, parent.height, parent.width, height);
        }
        replaced_height = Some(used_height);
    }
    if is_svg {
        let edges = metrics.horizontal_edges();
        let (used_width, used_height) = crate::svg::inline_svg_size(
            document,
            node,
            style,
            parent.width,
            parent.height,
            flow.viewport,
            edges,
        );
        metrics.content_width = width.map_or(used_width, |imposed| imposed.max(0.0));
        let left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
        let right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        if left_auto || right_auto {
            let left = if left_auto { 0.0 } else { metrics.margin_left };
            let right = if right_auto {
                0.0
            } else {
                length_px(style, PropertyId::MarginRight, parent.width).unwrap_or(0.0)
            };
            let free = (parent.width - metrics.content_width - edges - left - right).max(0.0);
            metrics.margin_left = match (left_auto, right_auto) {
                (true, true) => free / 2.0,
                (true, false) => free,
                _ => metrics.margin_left,
            };
        }
        clamp_width(style, parent.width, &mut metrics);
        let mut used_height = used_height;
        if used_width > 0.0 && metrics.content_width != used_width {
            used_height *= metrics.content_width / used_width;
        }
        replaced_height = Some(used_height);
    }
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width + metrics.horizontal_edges();
    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = stacking_info(document, styles, node);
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
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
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

    let collapse_first = metrics.border_top == 0.0 && metrics.padding_top == 0.0;
    let content_height = height
        .map(|outer| (outer - metrics.vertical_edges()).max(0.0))
        .or(replaced_height)
        .or(ratio_height)
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)));
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is known when the box has one, otherwise it is
    // not yet, so a `bottom` offset against it counts as `auto`.
    let inside = match scheme(style) {
        Scheme::Flow => containing,
        Scheme::Relative | Scheme::Absolute => Containing {
            x: x + metrics.border_left,
            y: border_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: content_height
                .map(|value| value + metrics.padding_top + metrics.padding_bottom),
            owner: ContainingBlock::Box(index),
        },
    };
    let content = ContentRect {
        x: x + metrics.border_left + metrics.padding_left,
        y: border_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: content_height,
    };
    let (children_height, floats) = if is_svg {
        (0.0, float::Floats::new())
    } else {
        layout_children_floating(
            document,
            node,
            styles,
            content,
            collapse_first,
            inside,
            flow,
        )
    };
    // The text of the block starts below its block children and keeps clear of
    // the floats of the first band.
    let text_top = content.y + children_height;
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
    let text_height = if is_svg {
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
        text::layout_inline_in(content, inside, &floats, outside, clip, flow)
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
    let block_radius = radius(style, width, height);
    let block_shape = corner_shape(style);
    let frame = [x, border_top, x + width, border_top + height];
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = flow.image_sizes.get(&url)?;
            content_layer(
                style,
                crate::image::ContentImage {
                    content: [content.x, content.y, metrics.content_width, content_height],
                    intrinsic: (intrinsic.width, intrinsic.height),
                    url,
                    frame,
                    radius: block_radius,
                    corner_shape: block_shape,
                },
                flow.image_urls,
            )
        })
    } else {
        None
    };
    if is_svg {
        let shapes = crate::svg::layout_inline_svg(
            document,
            node,
            [content.x, content.y],
            content.width,
            content_height,
        );
        flow.svg.extend(shapes);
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
