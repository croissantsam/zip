//! The block children pass and its floats.

use super::block::layout_block_beside;
use super::floats::{FloatPlace, layout_float};
use super::relative::relative_offsets;
use super::stacking::effective_z_index;
use super::types::{BlockPlace, Containing, Flow};
use crate::flex;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out the block children of one node and keeps its floats.
///
/// The floats are returned so the caller can keep the inline content of the
/// block clear of them.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_children_floating(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
    independent: bool,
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
    if table::is_table(styles.get(parent)) {
        let height = table::layout_table(document, parent, styles, content, containing, flow);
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
        let column = style.is_some_and(|computed| {
            let display = computed.get(PropertyId::Display).trim();
            display.eq_ignore_ascii_case("table-column")
                || display.eq_ignore_ascii_case("table-column-group")
        });
        if column && !crate::image::is_image_element(document, child) {
            continue;
        }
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
        let margin_top = if scheme(style) == Scheme::Absolute {
            outer_top_margin(document, child, styles, content.width)
        } else if first && collapse_first {
            0.0
        } else {
            outer_top_margin(document, child, styles, content.width)
        };
        let child_top = if scheme(style) == Scheme::Absolute {
            top + pending_bottom + margin_top
        } else if first {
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
        if scheme(style) == Scheme::Relative {
            // A relative sibling is positioned too: a deferred absolute box
            // that came before it in document order paints below it.
            for (pending, pending_top) in deferred.drain(..) {
                layout_absolute(
                    document,
                    pending,
                    styles,
                    pending_top,
                    content,
                    containing,
                    flow,
                );
            }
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
        pending_bottom = outer_bottom_margin(document, child, styles, content.width);
        first = false;
    }
    for (child, child_top) in deferred {
        layout_absolute(
            document, child, styles, child_top, content, containing, flow,
        );
    }
    let height = top - content.y;
    let height = if !independent
        && collapses_bottom(styles.get(parent), content.width)
        && !has_trailing_inline_content(document, styles, parent)
    {
        height
    } else {
        height + pending_bottom
    };
    (height, floats)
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
        false,
    )
    .0
}
