//! The flow of block boxes: the body, its children and the positioned boxes.
//!
//! `layout_children` stacks the block children of one node, `layout_block` lays
//! out one of them with its descendants, and `layout_absolute` places a box out
//! of the flow.

use crate::text;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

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
    let mut top = content.y;
    let mut pending_bottom: f32 = 0.0;
    let mut first = true;
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    for child in node.children() {
        if !is_block_child(document, *child, styles) {
            continue;
        }
        let style = styles.get(*child);
        let margin_top = if first && collapse_first {
            0.0
        } else {
            outer_top_margin(document, *child, styles, content.width)
        };
        let child_top = if first {
            top + margin_top
        } else {
            top + pending_bottom.max(margin_top)
        };
        if scheme(style) == Scheme::Absolute {
            // Out of the flow: it gives no height to the parent and no place
            // to its siblings, and it does not collapse a margin with them.
            layout_absolute(
                document, *child, styles, child_top, content, containing, flow,
            );
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let height = layout_block(
            document, *child, styles, child_top, content, containing, flow,
        );
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
        top = child_top + height;
        pending_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
        first = false;
    }
    top - content.y + pending_bottom
}

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
pub(crate) fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    border_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(node);
    let metrics = horizontal(style, parent.width, 0.0);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width
        + metrics.padding_left
        + metrics.padding_right
        + 2.0 * metrics.border_width;
    let index = flow.boxes.len();
    flow.boxes.push(BlockBox {
        x,
        y: border_top,
        width,
        height: 0.0,
        background: background(style),
        border_width: metrics.border_width,
        border_color: metrics.border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        gradient: None,
        layer: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        transform: None,
    });

    let collapse_first = metrics.border_width == 0.0 && metrics.padding_top == 0.0;
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is not known yet, so a `bottom` offset against it
    // counts as `auto`.
    let inside = match scheme(style) {
        Scheme::Flow => containing,
        Scheme::Relative | Scheme::Absolute => Containing {
            x: x + metrics.border_width,
            y: border_top + metrics.border_width,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
        },
    };
    let content = ContentRect {
        x: x + metrics.border_width + metrics.padding_left,
        y: border_top + metrics.border_width + metrics.padding_top,
        width: metrics.content_width,
        height: used_height(style, parent.height),
    };
    let children_height = layout_children(
        document,
        node,
        styles,
        content,
        collapse_first,
        inside,
        flow,
    );
    let text_height = text::layout_inline(
        document,
        styles,
        node,
        content.x,
        content.y + children_height,
        content.width,
        flow.runs,
    );
    let content_height = content.height.unwrap_or(children_height + text_height);
    let height =
        content_height + metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.gradient = gradient(style, width, height);
        block.border_radius = radius(style, width, height);
        block.layer = layer(style, x, border_top, width, height);
        // A relative box moves after this pass, but its offset path is measured
        // from where the box ends up, so the shift counts here.
        let (dx, dy) = match scheme(style) {
            Scheme::Relative => relative_delta(&offsets(style, parent.width, parent.height)),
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
    height
}

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// the box. The box takes no place in the flow: the caller does not advance.
pub(crate) fn layout_absolute(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
    let base = containing.width;
    let (border_width, border_color) = border(style);
    let padding_left = length_px(style, PropertyId::PaddingLeft, base).unwrap_or(0.0);
    let padding_right = length_px(style, PropertyId::PaddingRight, base).unwrap_or(0.0);
    let padding_top = length_px(style, PropertyId::PaddingTop, base).unwrap_or(0.0);
    let padding_bottom = length_px(style, PropertyId::PaddingBottom, base).unwrap_or(0.0);
    let margin_left = margin_px(style, PropertyId::MarginLeft, base);
    let margin_right = margin_px(style, PropertyId::MarginRight, base);
    let margin_top = margin_px(style, PropertyId::MarginTop, base);
    let margin_bottom = margin_px(style, PropertyId::MarginBottom, base);
    let edges_x = padding_left + padding_right + 2.0 * border_width;
    let edges_y = padding_top + padding_bottom + 2.0 * border_width;
    let offsets = offsets(style, base, containing.height);

    // `width: auto` fills the containing block, except between a `left` and a
    // `right` that leave less room than that.
    let content_width = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => match (offsets.left, offsets.right) {
            (Some(left), Some(right)) => {
                (containing.width - left - right - edges_x - margin_left - margin_right).max(0.0)
            }
            _ => (containing.width - edges_x - margin_left - margin_right).max(0.0),
        },
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    };
    let box_width = content_width + edges_x;
    let declared_height = used_height(style, containing.height);

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    flow.boxes.push(BlockBox {
        x: parent.x + margin_left,
        y: static_top,
        width: box_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        gradient: None,
        layer: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        transform: None,
    });

    let inside = Containing {
        x: parent.x + margin_left + border_width,
        y: static_top + border_width,
        width: content_width + padding_left + padding_right,
        height: None,
    };
    let content = ContentRect {
        x: inside.x + padding_left,
        y: inside.y + padding_top,
        width: content_width,
        height: declared_height,
    };
    let children_height = layout_children(document, node, styles, content, false, inside, flow);
    let text_height = text::layout_inline(
        document,
        styles,
        node,
        content.x,
        content.y + children_height,
        content.width,
        flow.runs,
    );
    let height = match declared_height {
        Some(value) => value,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => children_height + text_height + edges_y,
        },
    };

    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => containing.x + left + margin_left,
        (None, Some(right)) => containing.x + containing.width - right - margin_right - box_width,
        (None, None) => parent.x + margin_left,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => containing.y + top + margin_top,
        (None, Some(bottom)) => match containing.height {
            Some(base) => containing.y + base - bottom - margin_bottom - height,
            None => static_top,
        },
        (None, None) => static_top,
    };

    let provisional = flow
        .boxes
        .get(index)
        .map_or((x, y), |block| (block.x, block.y));
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.border_radius = radius(style, box_width, height);
        block.layer = layer(style, x, y, box_width, height);
        block.transform = transform(
            style,
            Place {
                x,
                y,
                width: box_width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: containing
                    .height
                    .map(|h| [containing.x, containing.y, containing.width, h]),
            },
        );
    }
    shift(
        &mut flow.boxes[index + 1..],
        x - provisional.0,
        y - provisional.1,
    );
    shift_runs(
        &mut flow.runs[run_start..],
        x - provisional.0,
        y - provisional.1,
    );
}

/// The shift of a `position: relative` box.
///
/// `top` wins over `bottom`, and `left` over `right`, as CSS resolves the pair.
/// A negative offset is a shift to the other side.
pub(crate) fn relative_delta(offsets: &Offsets) -> (f32, f32) {
    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => left,
        (None, Some(right)) => -right,
        (None, None) => 0.0,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => top,
        (None, Some(bottom)) => -bottom,
        (None, None) => 0.0,
    };
    (x, y)
}

/// Moves a run of boxes by the same shift.
pub(crate) fn shift(boxes: &mut [BlockBox], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for block in boxes {
        block.x += dx;
        block.y += dy;
    }
}

/// Moves a run of text runs by the same shift, so text follows its box.
pub(crate) fn shift_runs(runs: &mut [TextRun], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for run in runs {
        run.x += dx;
        run.y += dy;
    }
}
