//! One line of a flex container: the main-axis sharing and the cross placement.

use super::items::{Item, main_size, outer_height, row_outer, vertical_outer};
use super::rules;
use crate::flex_style::{Align, Axis, align_self, right_margin, rtl, share};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// The inputs of one item placement pass on a line.
struct Placement {
    /// The axis that the line runs along.
    axis: Axis,
    /// The container content box.
    content: ContentRect,
    /// The box that owns the containing block.
    containing: Containing,
    /// Start of the first item along the main axis.
    start: f32,
    /// Extra space between adjacent items.
    between: f32,
    /// Gap between adjacent items along the main axis.
    main_gap: f32,
    /// Gap between adjacent lines along the cross axis.
    cross_gap: f32,
    /// Cross-axis alignment of the items.
    align: Align,
    /// Share of the free space that each auto margin takes.
    each_auto: f32,
}

/// Lays out every item on one line and returns the container content height.
pub(super) fn layout(
    document: &Document,
    box_style: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    options: super::FlexLayout,
) -> f32 {
    let super::FlexLayout {
        content,
        containing,
        axis,
        justify,
        align,
        main_gap,
        cross_gap,
        ..
    } = options;
    let reversed = axis.reversed();
    if reversed {
        items.reverse();
    }
    let visible = items.iter().filter(|item| !item.collapsed).count();
    let fixed: f32 = items
        .iter()
        .filter(|item| !item.collapsed)
        .map(|item| {
            if axis.is_row() {
                row_outer(item, styles.get(item.node), content.width)
            } else {
                vertical_outer(styles.get(item.node), item, content.width)
            }
        })
        .sum::<f32>()
        + main_gap * visible.saturating_sub(1) as f32;
    // Only a row container knows the main size of its items before they are
    // laid out; a column shares no free space until item heights are measured.
    let available = main_size(content, axis);
    let free = if axis.is_row() {
        (available - fixed).max(0.0)
    } else {
        0.0
    };
    let total_grow: f32 = items
        .iter()
        .filter(|item| !item.collapsed)
        .map(|item| item.grow)
        .sum();
    let automatic = items
        .iter()
        .filter(|item| item.automatic && !item.collapsed)
        .count();
    for item in &mut items[..] {
        if item.collapsed {
            continue;
        }
        let share = if total_grow > 0.0 {
            free * item.grow / total_grow
        } else if automatic > 0 {
            free / automatic as f32
        } else {
            0.0
        };
        item.main = (item.main + share).max(item.minimum);
    }
    let used: f32 = items
        .iter()
        .filter(|item| !item.collapsed)
        .map(|item| {
            if axis.is_row() {
                row_outer(item, styles.get(item.node), content.width)
            } else {
                vertical_outer(styles.get(item.node), item, content.width)
            }
        })
        .sum::<f32>()
        + main_gap * visible.saturating_sub(1) as f32;
    let leftover = if axis.is_row() {
        (available - used).max(0.0)
    } else {
        0.0
    };
    // An `auto` margin on the main axis takes the free space, and then
    // `justify-content` has nothing left to share.
    let autos = if axis.is_row() {
        items
            .iter()
            .filter(|item| !item.collapsed && (item.auto_left || item.auto_right))
            .count() as f32
    } else {
        0.0
    };
    let (mut start, between) = if autos > 0.0 {
        (0.0, 0.0)
    } else {
        share(justify, leftover, visible)
    };
    let each = if autos > 0.0 { leftover / autos } else { 0.0 };
    if reversed {
        start += leftover;
    }
    place(
        document,
        box_style,
        styles,
        flow,
        items,
        Placement {
            axis,
            content,
            containing,
            start,
            between,
            main_gap,
            cross_gap,
            align,
            each_auto: each,
        },
    )
}

/// Lays out the items at their places and returns the container content height.
fn place(
    document: &Document,
    box_style: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    placement: Placement,
) -> f32 {
    let Placement {
        axis,
        content,
        containing,
        start,
        between,
        main_gap,
        cross_gap,
        align,
        each_auto,
    } = placement;
    let mut cursor = start;
    let mut first = true;
    for item in items.iter_mut() {
        if item.collapsed {
            item.start = flow.boxes.len();
            item.run = flow.runs.len();
            let parent = ContentRect {
                x: content.x + cursor,
                y: content.y,
                width: content.width,
                height: content.height,
            };
            item.height = layout_block(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                flow,
            );
            flow.boxes.truncate(item.start);
            flow.runs.truncate(item.run);
            continue;
        }
        if !first {
            cursor += main_gap + between;
        }
        first = false;
        if axis.is_row() && item.auto_left {
            cursor += each_auto;
        }
        let style = styles.get(item.node);
        let (parent, top) = if axis.is_row() {
            (
                ContentRect {
                    x: content.x + cursor,
                    y: content.y,
                    width: item.main,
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
        let imposed = if axis.is_row() { Some(item.main) } else { None };
        item.height = if let Some(height) = item.main_height {
            layout_block_bounded(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: top,
                    parent,
                    containing,
                },
                BlockSize {
                    width: None,
                    height: Some(height),
                },
                flow,
            )
        } else {
            layout_block_sized(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: top,
                    parent,
                    containing,
                },
                imposed,
                flow,
            )
        };
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[item.start..], dx, dy);
            shift_runs(&mut flow.runs[item.run..], dx, dy);
        }
        cursor += if axis.is_row() {
            row_outer(item, styles.get(item.node), content.width)
        } else {
            vertical_outer(styles.get(item.node), item, content.width)
        };
        if axis.is_row() && item.auto_right {
            cursor += each_auto;
        }
    }

    let (line, stretch_line) = if axis.is_row() {
        let tallest = items
            .iter()
            .map(|item| outer_height(item, styles.get(item.node), content.width))
            .fold(0.0f32, f32::max);
        let stretch = content.height.unwrap_or(tallest);
        (stretch.max(tallest), stretch)
    } else {
        (cursor - start, cursor - start)
    };
    align_items(styles, content, flow, items, axis, stretch_line, align);
    let indices: Vec<usize> = (0..items.len()).collect();
    let total = items
        .iter()
        .filter(|item| !item.collapsed)
        .count()
        .saturating_sub(1);
    let mut next = 0;
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    if axis.is_row() {
        let reverse = axis.reversed() ^ rtl(box_style);
        rules::row_line(
            flow,
            box_style,
            line_items,
            &indices,
            rules::RowLine {
                top: content.y,
                height: line,
                first: true,
                last: true,
                cross_gap,
                cross_top: 0.0,
                cross_bottom: 0.0,
                reverse,
                total,
            },
            &mut next,
        );
    } else {
        rules::column_line(
            flow,
            box_style,
            line_items,
            &indices,
            rules::ColumnLine {
                start: content.x,
                width: content.width,
                reverse: axis.reversed(),
                total,
            },
            &mut next,
        );
    }
    line
}

/// Places every item on the cross axis.
fn align_items(
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    flow: &mut Flow<'_>,
    items: &[Item],
    axis: Axis,
    line: f32,
    align: Align,
) {
    for (index, item) in items.iter().enumerate() {
        let end = item_end(flow, items, index);
        let style = styles.get(item.node);
        let outer = outer_height(item, style, content.width);
        let end = (end.0.max(item.start), end.1.max(item.run));
        if axis.is_row() {
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            match align_self(style, align) {
                Align::Start => move_item(flow, item, end, 0.0, margin_top),
                Align::Center => move_item(flow, item, end, 0.0, (line - outer) / 2.0 + margin_top),
                Align::End => move_item(flow, item, end, 0.0, line - outer + margin_top),
                Align::Stretch => {
                    if !item.collapsed
                        && matches!(item.declared_height, Some(Length::Auto) | None)
                        && !item.auto_top
                        && !item.auto_bottom
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        if crate::aspect::read(style).is_some() {
                            let margins = outer - item.height;
                            block.height = (line - margins).max(0.0);
                        } else if line > outer {
                            block.height += line - outer;
                        }
                    }
                    move_item(flow, item, end, 0.0, margin_top);
                }
            }
        } else {
            let margin_x = item.metrics.margin_left + right_margin(style, content.width);
            let outer_width =
                margin_x + item.metrics.horizontal_edges() + item.metrics.content_width;
            let space = (content.width - outer_width).max(0.0);
            match align_self(style, align) {
                Align::Start => {}
                Align::Center => move_item(flow, item, end, space / 2.0, 0.0),
                Align::End => move_item(flow, item, end, space, 0.0),
                Align::Stretch => {
                    if matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.width += space;
                    }
                }
            }
        }
    }
}

/// Returns the end of the boxes and runs of one item.
///
/// The boxes of an item are contiguous, from its own box to the last box of its
/// descendants; the item after it starts at `boxes_end`. Shifting to the end of
/// the vector would move every later item too.
pub(super) fn item_end(flow: &Flow<'_>, items: &[Item], index: usize) -> (usize, usize) {
    let start = items.get(index).map_or(0, |item| item.start);
    let run = items.get(index).map_or(0, |item| item.run);
    let boxes_end = items
        .iter()
        .map(|item| item.start)
        .filter(|&next| next > start)
        .min()
        .unwrap_or(flow.boxes.len());
    // An item that produced no runs leaves the run index where it was, so a
    // later item in the layout order can start at the same index. Only the
    // last item with that index owns the runs up to the next index or the end
    // of the flow.
    let shares_run = items
        .iter()
        .enumerate()
        .any(|(other, item)| other > index && item.run == run);
    let runs_end = if shares_run {
        run
    } else {
        items
            .iter()
            .map(|item| item.run)
            .filter(|&next| next > run)
            .min()
            .unwrap_or(flow.runs.len())
    };
    (boxes_end.max(start), runs_end.max(run))
}

/// Moves the boxes and the runs of one item, and nothing after them.
pub(super) fn move_item(flow: &mut Flow<'_>, item: &Item, end: (usize, usize), dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    shift(&mut flow.boxes[item.start..end.0], dx, dy);
    shift_runs(&mut flow.runs[item.run..end.1], dx, dy);
}
