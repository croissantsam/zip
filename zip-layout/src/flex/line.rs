//! One line of a flex container: the main-axis sharing and the cross placement.

use super::items::{
    Item, aspect_height_floor, baseline_in_box, clamp_item_main, main_size, outer_height,
    row_outer, vertical_outer,
};
use super::rules;

mod geometry;
use crate::flex_style::{Align, Axis, align_self, resolve, right_margin, rtl, share};
use crate::*;
pub(super) use geometry::{item_end, move_item};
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
    /// True when cross alignment falls back to start on overflow.
    align_safe: bool,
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
        align_safe,
        ..
    } = options;
    let rtl_dir = rtl(box_style);
    let main_start_left = axis.reversed() == rtl_dir;
    let reverse_items = if axis.is_row() {
        !main_start_left
    } else {
        axis.reversed()
    };
    if reverse_items {
        items.reverse();
    }
    let visible = items.iter().filter(|item| !item.collapsed).count();
    // Only a row container knows the main size of its items before they are
    // laid out; a column shares no free space until item heights are measured.
    let available = main_size(content, axis);
    if axis.is_row() {
        resolve_row_sizes(items, styles, available, content.width, main_gap, visible);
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
            .filter(|item| !item.collapsed)
            .map(|item| usize::from(item.auto_left) + usize::from(item.auto_right))
            .sum::<usize>() as f32
    } else {
        0.0
    };
    let packing = resolve(justify, axis.is_row(), rtl_dir, axis.reversed());
    let (start, between) = if autos > 0.0 {
        (0.0, 0.0)
    } else {
        share(packing, leftover, visible)
    };
    let each = if autos > 0.0 { leftover / autos } else { 0.0 };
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
            align_safe,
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
        align_safe,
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
        let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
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
                content.y + cursor + margin_top,
            )
        };
        item.start = flow.boxes.len();
        item.run = flow.runs.len();
        let imposed = if axis.is_row() {
            Some(item.main)
        } else {
            column_fit_width(document, styles, item, style, content, flow, align)
        };
        let row_height = if axis.is_row()
            && (content.height.is_none() || align_self(style, align) != Align::Stretch)
        {
            replaced_row_height(document, item, content, style, flow)
        } else {
            None
        };
        // A replaced column item with an automatic height keeps its ratio:
        // a width from column-fit or min/max transfers to the height.
        let column_height = if !axis.is_row()
            && item.main_height.is_none()
            && item.replaced
            && content.height.is_none()
            && matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
        {
            imposed.and_then(|width| {
                replaced_column_height(document, item, style, content, flow, width)
            })
        } else {
            None
        };
        let main_height = item.main_height.map(|height| {
            let mut used = height.max(item.minimum);
            if let Some(maximum) = item.max_main {
                used = used.min(maximum);
            }
            used
        });
        item.height = if let Some(height) = main_height {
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
        } else if let Some(height) = row_height.or(column_height) {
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
                    width: imposed,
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
        if axis.is_row() && (item.auto_left || item.auto_right) {
            // The block pass resolves auto margins inside the item's width;
            // the line already gave that space to the margin, so undo it.
            let resolved = horizontal(style, item.main, 0.0);
            let dx = item.metrics.margin_left - resolved.margin_left;
            if dx != 0.0 {
                shift(&mut flow.boxes[item.start..], dx, 0.0);
                shift_runs(&mut flow.runs[item.run..], dx, 0.0);
            }
        }
        if axis.is_row()
            && (item.keyword_min.is_some() || item.keyword_max.is_some())
            && let Some(block) = flow.boxes.get_mut(item.start)
        {
            let target = item.main + item.metrics.horizontal_edges();
            if (block.width - target).abs() > 0.5 {
                block.width = target;
            }
        }
        if !axis.is_row() {
            if (item.auto_left || item.auto_right)
                && let Some(block) = flow.boxes.get(item.start)
            {
                let dx = block.x - (content.x + item.metrics.margin_left);
                if dx != 0.0 {
                    shift(&mut flow.boxes[item.start..], -dx, 0.0);
                    shift_runs(&mut flow.runs[item.run..], -dx, 0.0);
                }
            }
            if let Some(block) = flow.boxes.get(item.start) {
                let edges = item.metrics.horizontal_edges();
                item.metrics.content_width = (block.width - edges).max(0.0);
            }
        }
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
            .map(|item| {
                let style = styles.get(item.node);
                let outer = outer_height(item, style, content.width);
                let margins = outer - item.height;
                let base = content.height.unwrap_or(0.0);
                let mut clamped = outer;
                if let Some(minimum) = length_px(style, PropertyId::MinHeight, base) {
                    clamped = clamped.max(minimum.max(0.0) + margins);
                }
                if let Some(maximum) = length_px(style, PropertyId::MaxHeight, base) {
                    clamped = clamped.min(maximum.max(0.0) + margins);
                }
                clamped
            })
            .fold(0.0f32, f32::max);
        match content.height {
            Some(height) => {
                let used = if aspect_height_floor(box_style) {
                    height.max(tallest)
                } else {
                    height
                };
                (used, used)
            }
            None => {
                let minimum = length_px(box_style, PropertyId::MinHeight, 0.0)
                    .unwrap_or(0.0)
                    .max(0.0);
                let maximum =
                    length_px(box_style, PropertyId::MaxHeight, 0.0).map(|value| value.max(0.0));
                let mut used = tallest.max(minimum);
                if let Some(maximum) = maximum {
                    used = used.min(maximum);
                }
                (used, used)
            }
        }
    } else {
        (cursor - start, cursor - start)
    };
    let line = align_items(
        document,
        containing,
        styles,
        content,
        flow,
        items,
        axis,
        stretch_line,
        align,
        align_safe,
    )
    .max(line);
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

/// Returns the content height of a replaced column item from its width and
/// aspect ratio, clamped by `min-height` and `max-height`.
fn replaced_column_height(
    document: &Document,
    item: &Item,
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    flow: &Flow<'_>,
    width: f32,
) -> Option<f32> {
    let edges = item.metrics.horizontal_edges();
    let ratio = if let Some(aspect) = crate::aspect::read(style) {
        aspect.ratio
    } else {
        let natural = if crate::image::is_svg_element(document, item.node) {
            crate::svg::inline_svg_size(
                document,
                item.node,
                style,
                content.width,
                content.height,
                flow.viewport,
                edges,
            )
        } else {
            crate::image::replaced_size(
                document,
                item.node,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport: flow.viewport,
                    edges,
                },
                flow.image_sizes,
            )?
        };
        if natural.0 <= 0.0 || natural.1 <= 0.0 {
            return None;
        }
        natural.0 / natural.1
    };
    if !ratio.is_finite() || ratio <= 0.0 {
        return None;
    }
    let aspect = crate::aspect::AspectRatio { ratio, auto: false };
    let raw = aspect.height_for_width(
        width,
        edges,
        item.metrics.vertical_edges(),
        border_box(style),
    );
    Some(clamp_height(style, content.height, content.width, raw))
}

/// Returns the border-box height of a replaced row item, from its final main
/// size and its own ratio, when the item has no declared height.
fn replaced_row_height(
    document: &Document,
    item: &Item,
    content: ContentRect,
    style: Option<&ComputedStyle<'_>>,
    flow: &Flow<'_>,
) -> Option<f32> {
    if !matches!(length(style, PropertyId::Height), Some(Length::Auto) | None) {
        return None;
    }
    let image = crate::image::is_image_element(document, item.node);
    let svg = crate::image::is_svg_element(document, item.node);
    if !image && !svg {
        return None;
    }
    let edges_x = item.metrics.horizontal_edges();
    let edges_y = item.metrics.vertical_edges();
    let (used_width, used_height) = if svg {
        crate::svg::inline_svg_size(
            document,
            item.node,
            style,
            content.width,
            content.height,
            flow.viewport,
            edges_x,
        )
    } else {
        crate::image::replaced_size(
            document,
            item.node,
            style,
            crate::image::ReplacedBox {
                base_width: content.width,
                base_height: content.height,
                viewport: flow.viewport,
                edges: edges_x,
            },
            flow.image_sizes,
        )?
    };
    if used_width <= 0.0 || used_height <= 0.0 {
        return None;
    }
    let content_height = item.main.max(0.0) * used_height / used_width;
    Some(content_height + edges_y)
}

/// Lays out a stretched row item again with its final border-box height.
///
/// The new boxes take the place of the old ones in the paint order, and the
/// start indexes of the later items move by the difference in box count.
#[allow(clippy::too_many_arguments)]
pub(super) fn relayout_stretched(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    index: usize,
    height: f32,
    content: ContentRect,
    containing: Containing,
) -> f32 {
    let item = items[index];
    let (old_end_boxes, old_end_runs) = item_end(flow, items, index);
    let Some(root) = flow.boxes.get(item.start) else {
        return item.height;
    };
    let margin_left = horizontal(styles.get(item.node), item.main, 0.0).margin_left;
    let parent = ContentRect {
        x: root.x - margin_left,
        y: content.y,
        width: item.main,
        height: content.height,
    };
    let old_boxes_len = flow.boxes.len();
    let old_runs_len = flow.runs.len();
    let used = layout_block_bounded(
        document,
        item.node,
        styles,
        BlockPlace {
            border_top: content.y,
            parent,
            containing,
        },
        BlockSize {
            width: Some(item.main),
            height: Some(height),
        },
        flow,
    );
    let new_boxes = flow.boxes.split_off(old_boxes_len);
    let new_runs = flow.runs.split_off(old_runs_len);
    let delta_boxes = new_boxes.len() as isize - (old_end_boxes - item.start) as isize;
    let delta_runs = new_runs.len() as isize - (old_end_runs - item.run) as isize;
    flow.boxes.splice(item.start..old_end_boxes, new_boxes);
    flow.runs.splice(item.run..old_end_runs, new_runs);
    for other in items.iter_mut().skip(index + 1) {
        if other.start >= old_end_boxes {
            other.start = (other.start as isize + delta_boxes).max(0) as usize;
            other.run = (other.run as isize + delta_runs).max(0) as usize;
        }
    }
    items[index].height = used;
    used
}

/// Places every item on the cross axis and returns the line cross size.
#[allow(clippy::too_many_arguments)]
fn align_items(
    document: &Document,
    containing: Containing,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    axis: Axis,
    line: f32,
    align: Align,
    safe: bool,
) -> f32 {
    // Baseline alignment needs every baseline before any item moves.
    let mut baselines: Vec<Option<f32>> = vec![None; items.len()];
    let mut target = f32::NEG_INFINITY;
    if axis.is_row() {
        for (index, item) in items.iter().enumerate() {
            let style = styles.get(item.node);
            if item.collapsed || align_self(style, align) != Align::Baseline {
                continue;
            }
            let end = item_end(flow, items, index);
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            let base = margin_top + baseline_in_box(flow, item, end);
            baselines[index] = Some(base);
            target = target.max(base);
        }
    }
    let mut line = line;
    if target.is_finite() {
        for (index, item) in items.iter().enumerate() {
            if let Some(base) = baselines[index] {
                let style = styles.get(item.node);
                let outer = outer_height(item, style, content.width);
                line = line.max((target - base) + outer);
            }
        }
    }
    for index in 0..items.len() {
        let item = items[index];
        let end = item_end(flow, items, index);
        let style = styles.get(item.node);
        let outer = outer_height(&item, style, content.width);
        let end = (end.0.max(item.start), end.1.max(item.run));
        let mut end = end;
        if axis.is_row() {
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            if item.auto_top || item.auto_bottom {
                let free = (line - outer).max(0.0);
                let shift = match (item.auto_top, item.auto_bottom) {
                    (true, true) => free / 2.0,
                    (true, false) => free,
                    _ => 0.0,
                };
                move_item(flow, &item, end, 0.0, margin_top + shift);
                continue;
            }
            match align_self(style, align) {
                Align::Start => move_item(flow, &item, end, 0.0, margin_top),
                Align::Center => {
                    let offset = if safe && outer > line {
                        0.0
                    } else {
                        (line - outer) / 2.0
                    };
                    move_item(flow, &item, end, 0.0, offset + margin_top);
                }
                Align::End => {
                    let offset = if safe && outer > line {
                        0.0
                    } else {
                        line - outer
                    };
                    move_item(flow, &item, end, 0.0, offset + margin_top);
                }
                Align::Baseline => {
                    let extra = baselines[index].map_or(0.0, |base| target - base);
                    move_item(flow, &item, end, 0.0, margin_top + extra);
                }
                Align::Stretch => {
                    if !item.collapsed
                        && matches!(item.declared_height, Some(Length::Auto) | None)
                        && !item.auto_top
                        && !item.auto_bottom
                    {
                        let margins = outer - item.height;
                        let target = (line - margins).max(0.0);
                        if crate::aspect::read(style).is_some() || item.replaced {
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                block.height = target;
                            }
                            items[index].height = target;
                        } else if line > outer && target > item.height + 0.001 {
                            relayout_stretched(
                                document, styles, flow, items, index, target, content, containing,
                            );
                            // A keyword width limit wins over the block pass's
                            // numeric clamp, so restore the flex main size.
                            let item = items[index];
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                let target = item.main + item.metrics.horizontal_edges();
                                if (block.width - target).abs() > 0.5 {
                                    block.width = target;
                                }
                            }
                            end = item_end(flow, items, index);
                        }
                    }
                    let item = items[index];
                    move_item(flow, &item, end, 0.0, margin_top);
                }
            }
        } else {
            let margin_x = item.metrics.margin_left + right_margin(style, content.width);
            let outer_width =
                margin_x + item.metrics.horizontal_edges() + item.metrics.content_width;
            let space = (content.width - outer_width).max(0.0);
            if item.auto_left || item.auto_right {
                let shift_x = match (item.auto_left, item.auto_right) {
                    (true, true) => space / 2.0,
                    _ => space,
                };
                move_item(flow, &item, end, shift_x, 0.0);
                continue;
            }
            match align_self(style, align) {
                Align::Start | Align::Baseline => {}
                Align::Center => move_item(flow, &item, end, space / 2.0, 0.0),
                Align::End => move_item(flow, &item, end, space, 0.0),
                Align::Stretch => {
                    if matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
                        && item.keyword_max.is_none()
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.width += space;
                    }
                }
            }
        }
    }
    line
}

/// Resolves the main sizes of a row line: distributes free space by
/// `flex-grow` or `flex-shrink`, freezing an item when its min or max size
/// clamps it and sharing the rest among the active items, until no item
/// violates a limit.
fn resolve_row_sizes(
    items: &mut [Item],
    styles: &ComputedStyles<'_>,
    available: f32,
    content_width: f32,
    main_gap: f32,
    visible: usize,
) {
    let count = items.len();
    if count == 0 {
        return;
    }
    let base: Vec<f32> = items.iter().map(|item| item.main).collect();
    let outer_of = |index: usize, size: f32| -> f32 {
        row_outer(&items[index], styles.get(items[index].node), content_width) - items[index].main
            + size
    };
    let outer_sum: f32 = (0..count)
        .filter(|&index| !items[index].collapsed)
        .map(|index| outer_of(index, base[index]))
        .sum::<f32>()
        + main_gap * visible.saturating_sub(1) as f32;
    let free = available - outer_sum;
    let growing = free >= 0.0;
    let mut final_size: Vec<Option<f32>> = vec![None; count];
    let mut active: Vec<bool> = vec![false; count];
    for index in 0..count {
        if items[index].collapsed {
            continue;
        }
        let style = styles.get(items[index].node);
        let flexible = if growing {
            items[index].grow > 0.0
        } else {
            items[index].shrink > 0.0
        };
        if flexible {
            active[index] = true;
        } else {
            let edges = items[index].metrics.horizontal_edges();
            let clamped = clamp_item_main(&items[index], base[index], style, content_width, edges)
                .max(items[index].minimum);
            final_size[index] = Some(clamped);
        }
    }
    let automatic = (0..count)
        .filter(|&index| !items[index].collapsed && items[index].automatic)
        .count();
    for _ in 0..=count {
        let used: f32 = (0..count)
            .filter(|&index| !items[index].collapsed)
            .map(|index| outer_of(index, final_size[index].unwrap_or(base[index])))
            .sum::<f32>()
            + main_gap * visible.saturating_sub(1) as f32;
        let remaining = available - used;
        let any_active = active.iter().any(|flag| *flag);
        if !any_active {
            if growing && automatic > 0 && remaining > 0.0 {
                let share = remaining / automatic as f32;
                for index in 0..count {
                    if !items[index].collapsed && items[index].automatic {
                        let style = styles.get(items[index].node);
                        let edges = items[index].metrics.horizontal_edges();
                        let target = clamp_item_main(
                            &items[index],
                            base[index] + share,
                            style,
                            content_width,
                            edges,
                        )
                        .max(items[index].minimum);
                        final_size[index] = Some(target);
                    }
                }
            }
            break;
        }
        let infinite_grow: Vec<usize> = (0..count)
            .filter(|&index| {
                active[index]
                    && items[index].grow.is_infinite()
                    && !items[index].grow.is_sign_negative()
            })
            .collect();
        let total_grow: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].grow)
            .filter(|grow| grow.is_finite())
            .sum();
        let total_shrink: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].shrink)
            .sum();
        let total_weight: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].shrink * base[index])
            .sum();
        let mut violated = false;
        let mut tentative: Vec<(usize, f32)> = Vec::new();
        for index in 0..count {
            if !active[index] {
                continue;
            }
            let style = styles.get(items[index].node);
            let edges = items[index].metrics.horizontal_edges();
            let target = if growing {
                if !infinite_grow.is_empty() {
                    if items[index].grow.is_infinite() && !items[index].grow.is_sign_negative() {
                        let share = remaining.max(0.0) / infinite_grow.len() as f32;
                        base[index] + share
                    } else {
                        base[index]
                    }
                } else if total_grow <= 0.0 {
                    if automatic > 0 {
                        base[index] + remaining / automatic as f32
                    } else {
                        base[index]
                    }
                } else if total_grow < 1.0 {
                    base[index] + remaining * items[index].grow
                } else {
                    base[index] + remaining * items[index].grow / total_grow
                }
            } else if total_weight <= 0.0 {
                base[index]
            } else {
                let overflow = if total_shrink < 1.0 {
                    remaining * total_shrink
                } else {
                    remaining
                };
                base[index] + overflow * items[index].shrink * base[index] / total_weight
            };
            let clamped = clamp_item_main(&items[index], target, style, content_width, edges)
                .max(items[index].minimum);
            if (clamped - target).abs() > 0.001 {
                violated = true;
                final_size[index] = Some(clamped);
                active[index] = false;
            } else {
                tentative.push((index, clamped));
            }
        }
        if !violated {
            for (index, size) in tentative {
                final_size[index] = Some(size);
            }
            break;
        }
    }
    for index in 0..count {
        if items[index].collapsed {
            continue;
        }
        if let Some(size) = final_size[index] {
            items[index].main = size;
        }
    }
}

/// Returns the content width of a column item whose width is automatic and
/// whose cross alignment is not stretch: its fit-content width, bounded by
/// the container content width and its own min/max width.
fn column_fit_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    item: &Item,
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    flow: &Flow<'_>,
    align: Align,
) -> Option<f32> {
    let auto_width = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    let has_keywords = item.keyword_min.is_some() || item.keyword_max.is_some();
    if !auto_width
        || (align_self(style, align) == Align::Stretch
            && !item.auto_left
            && !item.auto_right
            && !has_keywords)
    {
        return None;
    }
    let edges = item.metrics.horizontal_edges();
    let margins = item.metrics.margin_left + right_margin(style, content.width);
    let image = crate::image::is_image_element(document, item.node);
    let svg = crate::image::is_svg_element(document, item.node);
    let (minimum, maximum) = if image || svg {
        let natural = if svg {
            crate::svg::inline_svg_size(
                document,
                item.node,
                style,
                content.width,
                content.height,
                flow.viewport,
                edges,
            )
            .0
        } else {
            crate::image::replaced_size(
                document,
                item.node,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport: flow.viewport,
                    edges,
                },
                flow.image_sizes,
            )
            .map_or(0.0, |(width, _)| width)
        };
        let outer = (natural.max(0.0) + edges + margins).max(0.0);
        (outer, outer)
    } else {
        let minimum =
            super::intrinsic::min_width(document, styles, item.node, content.width, flow.fonts)
                + edges
                + margins;
        let maximum = super::intrinsic::intrinsic_width(
            document,
            styles,
            item.node,
            content.width,
            flow.fonts,
            true,
        ) + edges
            + margins;
        let minimum = minimum.max(0.0);
        (minimum, maximum.max(minimum))
    };
    let convert = |value: f32| {
        if border_box(style) {
            (value + margins).max(0.0)
        } else {
            (value + edges + margins).max(0.0)
        }
    };
    let mut min_outer = length_px(style, PropertyId::MinWidth, content.width)
        .filter(|value| value.is_finite())
        .map_or(0.0, convert);
    let mut max_outer = length_px(style, PropertyId::MaxWidth, content.width)
        .filter(|value| value.is_finite())
        .map_or(f32::INFINITY, convert);
    if let Some(limit) = item.keyword_min {
        min_outer = min_outer.max((limit + edges + margins).max(0.0));
    }
    if let Some(limit) = item.keyword_max {
        max_outer = max_outer.min((limit + edges + margins).max(0.0));
    }
    let max_outer = max_outer.max(min_outer);
    let outer = maximum
        .min(minimum.max(content.width))
        .max(min_outer)
        .min(max_outer);
    Some((outer - edges - margins).max(0.0))
}
