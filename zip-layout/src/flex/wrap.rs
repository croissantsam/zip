//! A wrapping row container: the lines, their cross sizes and `align-content`.

use super::items::{Item, outer_height, row_outer};
use super::line::{item_end, move_item};
use crate::flex_style::{Align, Axis, Justify, Lines, Wrap, align_self, line_share, share};
use crate::*;
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Where one line landed on the cross axis.
struct LineInfo {
    /// Cross size of the line, after `align-content` stretched it.
    cross: f32,
    /// Distance from the top of the container content box to the line.
    top: f32,
}

/// Breaks the row items into lines, in order, from their outer main sizes.
fn break_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: f32,
    gap: f32,
) -> Vec<Vec<usize>> {
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, item) in items.iter().enumerate() {
        let outer = row_outer(item, styles.get(item.node), base);
        let overflows = match groups.last() {
            Some(group) => !group.is_empty() && used + gap + outer > available + 0.01,
            None => false,
        };
        if overflows {
            groups.push(vec![index]);
            used = outer;
        } else if let Some(group) = groups.last_mut() {
            if !group.is_empty() {
                used += gap;
            }
            group.push(index);
            used += outer;
        } else {
            groups.push(vec![index]);
            used = outer;
        }
    }
    groups
}

/// Lays out a wrapping row container and returns the container content height.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout(
    document: &Document,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    axis: Axis,
    justify: Justify,
    align: Align,
    wrap: Wrap,
    content_align: Lines,
    main_gap: f32,
    cross_gap: f32,
) -> f32 {
    let available = content.width.max(0.0);
    let groups = break_lines(items, styles, content.width, available, main_gap);
    let mut infos: Vec<LineInfo> = Vec::with_capacity(groups.len());
    for group in &groups {
        let gaps = main_gap * group.len().saturating_sub(1) as f32;
        let fixed = group
            .iter()
            .map(|&index| row_outer(&items[index], styles.get(items[index].node), content.width))
            .sum::<f32>()
            + gaps;
        let free = (available - fixed).max(0.0);
        let total_grow: f32 = group.iter().map(|&index| items[index].grow).sum();
        let automatic = group
            .iter()
            .filter(|&&index| items[index].automatic)
            .count();
        for &index in group {
            let share = if total_grow > 0.0 {
                free * items[index].grow / total_grow
            } else if automatic > 0 {
                free / automatic as f32
            } else {
                0.0
            };
            items[index].main += share;
        }
        let used = group
            .iter()
            .map(|&index| row_outer(&items[index], styles.get(items[index].node), content.width))
            .sum::<f32>()
            + gaps;
        let leftover = (available - used).max(0.0);
        // An `auto` margin on the main axis takes the free space first.
        let autos = group
            .iter()
            .filter(|&&index| items[index].auto_left || items[index].auto_right)
            .count() as f32;
        let (mut start, between) = if autos > 0.0 {
            (0.0, 0.0)
        } else {
            share(justify, leftover, group.len())
        };
        let each = if autos > 0.0 { leftover / autos } else { 0.0 };
        if axis.reversed() {
            start += leftover;
        }
        let mut cursor = start;
        for (position, &index) in group.iter().enumerate() {
            if position > 0 {
                cursor += main_gap + between;
            }
            if items[index].auto_left {
                cursor += each;
            }
            let style = styles.get(items[index].node);
            let parent = ContentRect {
                x: content.x + cursor,
                y: content.y,
                width: if items[index].automatic {
                    items[index].main
                } else {
                    content.width
                },
                height: content.height,
            };
            items[index].start = flow.boxes.len();
            items[index].run = flow.runs.len();
            items[index].height = layout_block(
                document,
                items[index].node,
                styles,
                content.y,
                parent,
                containing,
                flow,
            );
            if scheme(style) == Scheme::Relative {
                let offsets = offsets(style, content.width, content.height);
                let (dx, dy) = relative_delta(&offsets);
                shift(&mut flow.boxes[items[index].start..], dx, dy);
                shift_runs(&mut flow.runs[items[index].run..], dx, dy);
            }
            cursor += row_outer(&items[index], style, content.width);
            if items[index].auto_right {
                cursor += each;
            }
        }
        let tallest = group
            .iter()
            .map(|&index| outer_height(&items[index], styles.get(items[index].node), content.width))
            .fold(0.0f32, f32::max);
        infos.push(LineInfo {
            cross: tallest,
            top: 0.0,
        });
    }

    let count = infos.len();
    let total = infos.iter().map(|line| line.cross).sum::<f32>()
        + cross_gap * count.saturating_sub(1) as f32;
    let container = content.height.unwrap_or(total);
    let free = (container - total).max(0.0);
    if content_align == Lines::Stretch && free > 0.0 {
        for line in &mut infos[..] {
            line.cross += free / count as f32;
        }
    }
    let (offset, extra) = line_share(content_align, free, count);
    let mut position = offset;
    for line in &mut infos[..] {
        line.top = if wrap.reversed() {
            container - position - line.cross
        } else {
            position
        };
        position += line.cross + cross_gap + extra;
    }
    for (group, info) in groups.iter().zip(infos.iter()) {
        for &index in group {
            let end = item_end(flow, items, index);
            let style = styles.get(items[index].node);
            let outer = outer_height(&items[index], style, content.width);
            let item = &mut items[index];
            let dy = match align_self(style, align) {
                Align::Start => {
                    if wrap.reversed() {
                        info.cross - outer
                    } else {
                        0.0
                    }
                }
                Align::End => {
                    if wrap.reversed() {
                        0.0
                    } else {
                        info.cross - outer
                    }
                }
                Align::Center => (info.cross - outer) / 2.0,
                Align::Stretch => {
                    if matches!(item.declared_height, Some(Length::Auto) | None)
                        && info.cross > outer
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.height += info.cross - outer;
                    }
                    0.0
                }
            };
            move_item(flow, item, end, 0.0, info.top + dy);
        }
    }
    container
}
