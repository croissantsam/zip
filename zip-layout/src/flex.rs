//! A flex container: its items on one line, along the main axis.
//!
//! The slice reads `flex-direction`, `justify-content`, `align-items`,
//! `row-gap`, `column-gap`, `flex-grow` and `flex-basis`. A row places the items
//! left to right and a column top to bottom, with the gaps between them;
//! `justify-content` shares the free space of the main axis and `align-items`
//! places each item on the cross axis.
//!
//! `flex-wrap` and `align-content` are not read: a container that wraps is laid
//! out on one line, which is what every case here draws. An item without a
//! declared size takes an equal share of the free space, because the engine has
//! no content-based size. A percentage width of an item resolves against the
//! content box of the container, as CSS says.

pub(crate) use crate::flex_style::is_flex;
use crate::flex_style::{Align, Axis, align, gap, justify, number, right_margin, share};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// One item of the line, with what the placement needs.
#[derive(Clone, Copy, Debug)]
struct Item {
    /// The element.
    node: NodeId,
    /// Its horizontal metrics against the container content width.
    metrics: Horizontal,
    /// Content width the item takes on the main axis.
    main: f32,
    /// Content height the item declares, when it declares one.
    declared_height: Option<Length>,
    /// The extra content width that `flex-grow` shares.
    grow: f32,
    /// True when the item declares no width, so it takes a share of the space.
    automatic: bool,
    /// Box numbers this item owns, for a later shift.
    start: usize,
    /// First run of this item, for a later shift.
    run: usize,
    /// Height the item used.
    height: f32,
}

/// Lays out the flex children of one node and returns the used content height.
pub(crate) fn layout_flex(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    let style = styles.get(parent);
    let axis = Axis::read(style);
    let justify = justify(style);
    let align = align(style);
    let main_gap = gap(style, axis.is_row(), content.width, content.height);
    let cross_gap = gap(style, !axis.is_row(), content.width, content.height);

    let mut items = items(document, node, styles, &content);
    if items.is_empty() {
        return 0.0;
    }
    // A reverse direction packs the items from the end of the main axis.
    let reversed = axis.reversed();
    if reversed {
        items.reverse();
    }
    let fixed: f32 = items.iter().map(|item| outer(item, axis)).sum::<f32>()
        + main_gap * (items.len() - 1) as f32;
    // Only a row container knows the main size of its items before they are
    // laid out; a column shares no free space until item heights are measured.
    let available = main_size(content, axis);
    let free = if axis.is_row() {
        (available - fixed).max(0.0)
    } else {
        0.0
    };
    let total_grow: f32 = items.iter().map(|item| item.grow).sum();
    let automatic = items.iter().filter(|item| item.automatic).count();
    for item in &mut items {
        let share = if total_grow > 0.0 {
            free * item.grow / total_grow
        } else if automatic > 0 {
            free / automatic as f32
        } else {
            0.0
        };
        item.main += share;
    }
    let used: f32 = items.iter().map(|item| outer(item, axis)).sum::<f32>()
        + main_gap * (items.len() - 1) as f32;
    let leftover = if axis.is_row() {
        (available - used).max(0.0)
    } else {
        0.0
    };
    let (mut start, between) = share(justify, leftover, items.len());
    if reversed {
        start += leftover;
    }
    place(
        document, styles, content, containing, flow, &mut items, axis, start, between, main_gap,
        cross_gap, align,
    )
}

/// Collects the items of the line, in the order they are laid out.
fn items(
    document: &Document,
    node: &zip_dom::Node,
    styles: &ComputedStyles<'_>,
    content: &ContentRect,
) -> Vec<Item> {
    let mut items = Vec::new();
    for child in node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let style = styles.get(*child);
        if scheme(style) == Scheme::Absolute {
            continue;
        }
        let metrics = horizontal(style, content.width, 0.0);
        let declared_width = length(style, PropertyId::Width);
        let basis = length(style, PropertyId::FlexBasis).and_then(|length| match length {
            Length::Auto => None,
            declared => declared.resolve(content.width),
        });
        // A declared width wins over `flex-basis` here, because the block pass
        // reads `width`; an item without one fills the share it is given.
        let main = match (declared_width, basis) {
            (Some(Length::Auto) | None, Some(basis)) => basis,
            (Some(_), _) => metrics.content_width,
            (None, None) => 0.0,
        };
        let automatic = matches!(declared_width, Some(Length::Auto) | None);
        items.push(Item {
            node: *child,
            metrics,
            main: if automatic { 0.0 } else { main },
            declared_height: length(style, PropertyId::Height),
            grow: number(style, PropertyId::FlexGrow),
            automatic,
            start: 0,
            run: 0,
            height: 0.0,
        });
        if automatic {
            // An automatic item joins the equal share of the free space.
            if let Some(last) = items.last_mut() {
                last.main = 0.0;
            }
        }
    }
    items
}

/// Reports whether a child of a flex container is an item.
///
/// CSS blockifies every child of a flex container, so an element needs no
/// `display: block` here, unlike a block child. Text is not an item: the text of
/// the container is laid out by its own pass, after the items.
fn is_item(document: &Document, node: NodeId) -> bool {
    const SILENT: [&str; 8] = [
        "script", "style", "template", "noscript", "title", "head", "link", "meta",
    ];
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let name = element.qualified_name();
    !SILENT.iter().any(|tag| tag.eq_ignore_ascii_case(&name))
}

/// Lays out the items at their places and returns the container content height.
#[allow(clippy::too_many_arguments)]
fn place(
    document: &Document,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    axis: Axis,
    start: f32,
    between: f32,
    main_gap: f32,
    cross_gap: f32,
    align: Align,
) -> f32 {
    let mut cursor = start;
    let mut first = true;
    for item in items.iter_mut() {
        if !first {
            cursor += main_gap + between;
        }
        first = false;
        let style = styles.get(item.node);
        let (parent, top) = if axis.is_row() {
            (
                ContentRect {
                    x: content.x + cursor,
                    y: content.y,
                    width: if item.automatic {
                        item.main
                    } else {
                        content.width
                    },
                    height: content.height,
                },
                content.y,
            )
        } else {
            (
                ContentRect {
                    x: content.x,
                    y: content.y + cursor,
                    width: content.width,
                    height: content.height,
                },
                content.y + cursor,
            )
        };
        item.start = flow.boxes.len();
        item.run = flow.runs.len();
        item.height = layout_block(document, item.node, styles, top, parent, containing, flow);
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[item.start..], dx, dy);
            shift_runs(&mut flow.runs[item.run..], dx, dy);
        }
        cursor += if axis.is_row() {
            outer(item, axis)
        } else {
            vertical_outer(styles.get(item.node), item, content.width)
        };
    }

    let line = if axis.is_row() {
        let tallest = items
            .iter()
            .map(|item| {
                item.metrics.padding_top
                    + item.metrics.padding_bottom
                    + 2.0 * item.metrics.border_width
                    + item.height
                    + vertical_margin(styles.get(item.node), PropertyId::MarginTop, content.width)
                    + vertical_margin(
                        styles.get(item.node),
                        PropertyId::MarginBottom,
                        content.width,
                    )
            })
            .fold(0.0f32, f32::max);
        content.height.unwrap_or(tallest)
    } else {
        cursor - start
    };
    align_items(
        document, styles, content, flow, items, axis, line, align, cross_gap,
    );
    line
}

/// Places every item on the cross axis.
#[allow(clippy::too_many_arguments)]
fn align_items(
    document: &Document,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    flow: &mut Flow<'_>,
    items: &[Item],
    axis: Axis,
    line: f32,
    align: Align,
    cross_gap: f32,
) {
    let _ = (document, cross_gap);
    for (index, item) in items.iter().enumerate() {
        let boxes_end = items
            .get(index + 1)
            .map_or(flow.boxes.len(), |next| next.start);
        let runs_end = items
            .get(index + 1)
            .map_or(flow.runs.len(), |next| next.run);
        let end = (boxes_end.max(item.start), runs_end.max(item.run));
        let style = styles.get(item.node);
        let margin_x = item.metrics.margin_left + right_margin(style, content.width);
        let box_height = item.height;
        let outer_height = item.metrics.padding_top
            + item.metrics.padding_bottom
            + 2.0 * item.metrics.border_width
            + box_height
            + vertical_margin(style, PropertyId::MarginTop, content.width)
            + vertical_margin(style, PropertyId::MarginBottom, content.width);
        if axis.is_row() {
            match align {
                Align::Start => {}
                Align::Center => move_item(flow, item, end, 0.0, (line - outer_height) / 2.0),
                Align::End => move_item(flow, item, end, 0.0, line - outer_height),
                Align::Stretch => {
                    if matches!(item.declared_height, Some(Length::Auto) | None)
                        && line > outer_height
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.height += line - outer_height;
                    }
                }
            }
        } else {
            let outer_width = margin_x
                + item.metrics.padding_left
                + item.metrics.padding_right
                + 2.0 * item.metrics.border_width
                + item.metrics.content_width;
            let space = (content.width - outer_width).max(0.0);
            match align {
                Align::Start => {}
                Align::Center => move_item(flow, item, end, space / 2.0, 0.0),
                Align::End => move_item(flow, item, end, space, 0.0),
                Align::Stretch => {
                    if matches!(item.declared_height, Some(Length::Auto) | None)
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.width += space;
                    }
                }
            }
        }
    }
}

/// Moves the boxes and the runs of one item, and nothing after them.
///
/// The boxes of an item are contiguous, from its own box to the last box of its
/// descendants; the item after it starts at `boxes_end`. Shifting to the end of
/// the vector would move every later item too.
fn move_item(flow: &mut Flow<'_>, item: &Item, end: (usize, usize), dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    shift(&mut flow.boxes[item.start..end.0], dx, dy);
    shift_runs(&mut flow.runs[item.run..end.1], dx, dy);
}

/// Returns the outer main size of one item.
fn outer(item: &Item, axis: Axis) -> f32 {
    let margins = if axis.is_row() {
        item.metrics.margin_left
    } else {
        0.0
    };
    let edges =
        item.metrics.padding_left + item.metrics.padding_right + 2.0 * item.metrics.border_width;
    let content = if axis.is_row() {
        item.main
    } else {
        item.metrics.content_width.max(item.main)
    };
    margins + edges + content
}

/// Returns the outer main size of one item in a column container.
///
/// The main axis is vertical there, so the height of the item counts, not its
/// width. A column item has no measured height before it is laid out, which is
/// why a column shares no free space.
fn vertical_outer(style: Option<&ComputedStyle<'_>>, item: &Item, base: f32) -> f32 {
    item.metrics.padding_top
        + item.metrics.padding_bottom
        + 2.0 * item.metrics.border_width
        + item.height
        + vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base)
}

/// Returns the content size of the container on the main axis.
///
/// A column container whose height is `auto` has no main size to share, so it
/// offers no free space: its items keep their own heights.
fn main_size(content: ContentRect, axis: Axis) -> f32 {
    if axis.is_row() {
        content.width.max(0.0)
    } else {
        content.height.unwrap_or(0.0).max(0.0)
    }
}
