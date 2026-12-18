//! A wrapping column container: its items in lines across the inline axis.
//!
//! The main axis is vertical, so a line ends when the height of its items plus
//! the row gap passes the content height. The height of an item is known only
//! after its own layout, so every item is laid out once at the origin and then
//! moved to its place. A container whose height is `auto` has no main size to
//! break against, so it stays on one line. The cross axis runs across, so
//! `align-content` places the lines from left to right and `align-items` and
//! `align-self` place an item inside its line.

use super::items::{Item, cross_outer, vertical_outer};
use super::line::{item_end, move_item};
use super::rules;
use crate::flex_style::{Align, Lines, align_self, line_share, share};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// Where one line of a wrapping column landed on the inline axis.
struct LineInfo {
    /// Cross size of the line, after `align-content` stretched it.
    cross: f32,
    /// Distance from the left of the container content box to the line.
    left: f32,
}

/// Breaks the items into lines from their measured heights.
///
/// A line takes an item when its height and the row gap still fit the content
/// height. Without a height there is nothing to break against.
fn break_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: Option<f32>,
    gap: f32,
) -> Vec<Vec<usize>> {
    let Some(available) = available else {
        return vec![(0..items.len()).collect()];
    };
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, item) in items.iter().enumerate() {
        let outer = vertical_outer(styles.get(item.node), item, base);
        let overflows = match groups.last() {
            Some(group) => !group.is_empty() && used + gap + outer > available + 0.01,
            None => false,
        };
        if let Some(group) = groups.last_mut() {
            if overflows {
                groups.push(vec![index]);
                used = outer;
            } else {
                if !group.is_empty() {
                    used += gap;
                }
                group.push(index);
                used += outer;
            }
        } else {
            groups.push(vec![index]);
            used = outer;
        }
    }
    groups
}

/// Splits the items into the fewest lines with the smallest maximum height.
///
/// `balance` asks the lines to be similar in height rather than packed full.
/// Every candidate line count gets an even split of the items; the first split
/// whose lines fit the content height wins.
fn balance_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: f32,
    gap: f32,
) -> Vec<Vec<usize>> {
    let count = items.len();
    if count == 0 {
        return Vec::new();
    }
    let height = |index: usize| vertical_outer(styles.get(items[index].node), &items[index], base);
    for lines in 1..=count {
        let share = count.div_ceil(lines);
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut fits = true;
        for group in (0..count).collect::<Vec<_>>().chunks(share) {
            let used: f32 = group.iter().map(|&index| height(index)).sum::<f32>()
                + gap * group.len().saturating_sub(1) as f32;
            if used > available + 0.01 {
                fits = false;
                break;
            }
            groups.push(group.to_vec());
        }
        if fits {
            return groups;
        }
    }
    vec![(0..count).collect()]
}

/// Lays out a wrapping column container and returns the container content height.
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
        wrap,
        content_align,
        main_gap,
        cross_gap,
    } = options;
    // Measure every item first: its height decides where a line ends.
    let base_boxes = flow.boxes.len();
    let base_runs = flow.runs.len();
    for item in items.iter_mut() {
        let parent = ContentRect {
            x: content.x,
            y: content.y,
            width: content.width,
            height: content.height,
        };
        item.start = flow.boxes.len();
        item.run = flow.runs.len();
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
        let style = styles.get(item.node);
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[item.start..], dx, dy);
            shift_runs(&mut flow.runs[item.run..], dx, dy);
        }
    }

    let groups = if !wrap.wraps() {
        vec![(0..items.len()).collect()]
    } else {
        match content.height {
            Some(available) if wrap.balanced() => {
                balance_lines(items, styles, content.width, available, main_gap)
            }
            _ => break_lines(items, styles, content.width, content.height, main_gap),
        }
    };
    // A column line shares its main-axis free space by growing or shrinking
    // its items; a size that changes needs the item laid out again.
    let mut targets: Vec<Option<f32>> = vec![None; items.len()];
    let mut changed = false;
    if let Some(available) = content.height {
        for group in &groups {
            let gaps = main_gap * group.len().saturating_sub(1) as f32;
            let fixed: f32 = group
                .iter()
                .map(|&index| {
                    vertical_outer(styles.get(items[index].node), &items[index], content.width)
                })
                .sum::<f32>()
                + gaps;
            let free = available - fixed;
            if free.abs() <= 0.01 {
                continue;
            }
            if free < 0.0 {
                let total: f32 = group
                    .iter()
                    .map(|&index| {
                        let outer = vertical_outer(
                            styles.get(items[index].node),
                            &items[index],
                            content.width,
                        );
                        items[index].shrink * outer
                    })
                    .sum();
                if total <= 0.0 {
                    continue;
                }
                for &index in group {
                    let outer =
                        vertical_outer(styles.get(items[index].node), &items[index], content.width);
                    let target =
                        (items[index].height + free * items[index].shrink * outer / total).max(0.0);
                    if (target - items[index].height).abs() > 0.01 {
                        targets[index] = Some(target);
                        changed = true;
                    }
                }
            } else {
                let total: f32 = group.iter().map(|&index| items[index].grow).sum();
                if total <= 0.0 {
                    continue;
                }
                for &index in group {
                    let target = items[index].height + free * items[index].grow / total;
                    if (target - items[index].height).abs() > 0.01 {
                        targets[index] = Some(target);
                        changed = true;
                    }
                }
            }
        }
    }
    if changed {
        flow.boxes.truncate(base_boxes);
        flow.runs.truncate(base_runs);
        for (index, item) in items.iter_mut().enumerate() {
            let parent = ContentRect {
                x: content.x,
                y: content.y,
                width: content.width,
                height: content.height,
            };
            item.start = flow.boxes.len();
            item.run = flow.runs.len();
            item.height = match targets[index] {
                Some(target) => layout_block_bounded(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    BlockSize {
                        width: None,
                        height: Some(target),
                    },
                    flow,
                ),
                None => layout_block(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    flow,
                ),
            };
            let style = styles.get(item.node);
            if scheme(style) == Scheme::Relative {
                let offsets = offsets(style, content.width, content.height);
                let (dx, dy) = relative_delta(&offsets);
                shift(&mut flow.boxes[item.start..], dx, dy);
                shift_runs(&mut flow.runs[item.run..], dx, dy);
            }
        }
    }
    let mut infos: Vec<LineInfo> = Vec::with_capacity(groups.len());
    for group in &groups {
        let cross = group
            .iter()
            .map(|&index| cross_outer(&items[index], styles.get(items[index].node), content.width))
            .fold(0.0f32, f32::max);
        infos.push(LineInfo { cross, left: 0.0 });
    }

    // `align-content` shares the inline free space between the lines.
    let count = infos.len();
    let total_cross = infos.iter().map(|line| line.cross).sum::<f32>()
        + cross_gap * count.saturating_sub(1) as f32;
    let free = (content.width - total_cross).max(0.0);
    if content_align == Lines::Stretch && free > 0.0 {
        for line in &mut infos[..] {
            line.cross += free / count as f32;
        }
    }
    let (offset, extra) = line_share(content_align, free, count);
    let mut position = offset;
    for line in &mut infos[..] {
        line.left = if wrap.reversed() {
            (content.width - position - line.cross).max(0.0)
        } else {
            position
        };
        position += line.cross + cross_gap + extra;
    }

    let mut tallest = 0.0f32;
    for (group, info) in groups.iter().zip(infos.iter()) {
        let gaps = main_gap * group.len().saturating_sub(1) as f32;
        let fixed = group
            .iter()
            .map(|&index| {
                vertical_outer(styles.get(items[index].node), &items[index], content.width)
            })
            .sum::<f32>()
            + gaps;
        let available = content.height.unwrap_or(fixed);
        let free_main = (available - fixed).max(0.0);
        // An `auto` margin on the main axis takes the free space first.
        let autos = group
            .iter()
            .filter(|&&index| items[index].auto_top || items[index].auto_bottom)
            .count() as f32;
        let (mut start, between) = if autos > 0.0 {
            (0.0, 0.0)
        } else {
            share(justify, free_main, group.len())
        };
        let each = if autos > 0.0 { free_main / autos } else { 0.0 };
        if axis.reversed() {
            start += free_main;
        }
        let mut cursor = start;
        for position in 0..group.len() {
            let index = if axis.reversed() {
                group[group.len() - 1 - position]
            } else {
                group[position]
            };
            if position > 0 {
                cursor += main_gap + between;
            }
            if items[index].auto_top {
                cursor += each;
            }
            let style = styles.get(items[index].node);
            let end = item_end(flow, items, index);
            let outer = cross_outer(&items[index], style, content.width);
            let span = (info.cross - outer).max(0.0);
            let auto_shift = match (items[index].auto_left, items[index].auto_right) {
                (true, true) => span / 2.0,
                (true, false) => span,
                _ => 0.0,
            };
            let dx = auto_shift
                + match align_self(style, align) {
                    Align::Start => 0.0,
                    Align::Center => (info.cross - outer) / 2.0,
                    Align::End => info.cross - outer,
                    Align::Stretch => {
                        if info.cross > outer {
                            if let Some(block) = flow.boxes.get_mut(items[index].start) {
                                block.width += info.cross - outer;
                            }
                        }
                        0.0
                    }
                };
            move_item(flow, &items[index], end, info.left + dx, cursor);
            cursor += vertical_outer(style, &items[index], content.width);
            if items[index].auto_bottom {
                cursor += each;
            }
        }
        tallest = tallest.max(cursor - start);
    }
    let height = content.height.unwrap_or(tallest);
    let total_main: usize = groups
        .iter()
        .map(|group| {
            group
                .iter()
                .filter(|&&index| !items[index].collapsed)
                .count()
                .saturating_sub(1)
        })
        .sum();
    let reverse_main = axis.reversed();
    let mut next_main = 0;
    let mut extents = Vec::with_capacity(infos.len());
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    for (group, info) in groups.iter().zip(infos.iter()) {
        let left = content.x + info.left;
        rules::column_line(
            flow,
            box_style,
            line_items,
            group,
            rules::ColumnLine {
                start: left,
                width: info.cross,
                reverse: reverse_main,
                total: total_main,
            },
            &mut next_main,
        );
        extents.push((left, info.cross));
    }
    rules::between_columns(flow, box_style, &extents, content.y, height);
    height
}
