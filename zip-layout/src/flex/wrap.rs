//! A wrapping row container: the lines, their cross sizes and `align-content`.

use super::items::{Item, outer_height, row_outer};
use super::line::{item_end, move_item};
use super::rules;
use crate::flex_style::{Align, Lines, align_self, line_share, rtl, share};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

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

/// Splits the items into the fewest lines with the smallest maximum main size.
///
/// `balance` asks the lines to be similar in length rather than packed full.
/// Every candidate line count gets an even split of the items; the first split
/// whose lines fit the available width wins.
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
    let width = |index: usize| row_outer(&items[index], styles.get(items[index].node), base);
    for lines in 1..=count {
        let share = count.div_ceil(lines);
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut fits = true;
        for group in (0..count).collect::<Vec<_>>().chunks(share) {
            let used: f32 = group.iter().map(|&index| width(index)).sum::<f32>()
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

/// Lays out a wrapping row container and returns the container content height.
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
    let available = content.width.max(0.0);
    let groups = if wrap.balanced() {
        balance_lines(items, styles, content.width, available, main_gap)
    } else {
        break_lines(items, styles, content.width, available, main_gap)
    };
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
            items[index].main = (items[index].main + share).max(items[index].minimum);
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
        for position in 0..group.len() {
            let index = if axis.reversed() {
                group[group.len() - 1 - position]
            } else {
                group[position]
            };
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
                width: items[index].main,
                height: content.height,
            };
            items[index].start = flow.boxes.len();
            items[index].run = flow.runs.len();
            items[index].height = layout_block_sized(
                document,
                items[index].node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                Some(items[index].main),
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
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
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
            move_item(flow, item, end, 0.0, info.top + dy + margin_top);
        }
    }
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
    let reverse_main = axis.reversed() ^ rtl(box_style);
    let mut next_main = 0;
    let min_top = infos
        .iter()
        .map(|info| info.top)
        .fold(f32::INFINITY, f32::min);
    let max_top = infos
        .iter()
        .map(|info| info.top)
        .fold(f32::NEG_INFINITY, f32::max);
    let row_rule = crate::flex_style::rule(box_style, true);
    let cross_total = groups.len().saturating_sub(1);
    let junction_thickness = |top: f32, height: f32, above: bool| -> f32 {
        let Some(rule) = &row_rule else {
            return 0.0;
        };
        for index in 0..cross_total {
            let a = (content.y + infos[index].top, infos[index].cross);
            let b = (content.y + infos[index + 1].top, infos[index + 1].cross);
            let (start, stop) = if a.0 <= b.0 {
                (a.0 + a.1, b.0)
            } else {
                (b.0 + b.1, a.0)
            };
            let y = start.min(stop);
            let end = start.max(stop);
            let edge = if above { top } else { top + height };
            let target = if above { end } else { y };
            if (target - edge).abs() <= 0.01 {
                return rule.width_for(index, cross_total);
            }
        }
        0.0
    };
    let extents: Vec<(f32, f32)> = groups
        .iter()
        .zip(infos.iter())
        .map(|(_, info)| (content.y + info.top, info.cross))
        .collect();
    let column_over_row = box_style.is_some_and(|style| {
        style
            .get(zip_style::PropertyId::RuleOverlap)
            .trim()
            .eq_ignore_ascii_case("column-over-row")
    });
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    if column_over_row {
        rules::between_rows(
            flow,
            box_style,
            line_items,
            &groups,
            &extents,
            content.x,
            content.width,
        );
    }
    for (group, info) in groups.iter().zip(infos.iter()) {
        let top = content.y + info.top;
        let top_thickness = junction_thickness(top, info.cross, true);
        let bottom_thickness = junction_thickness(top, info.cross, false);
        rules::row_line(
            flow,
            box_style,
            line_items,
            group,
            rules::RowLine {
                top,
                height: info.cross,
                first: (info.top - min_top).abs() <= 0.01,
                last: (info.top - max_top).abs() <= 0.01,
                cross_gap,
                cross_top: top_thickness,
                cross_bottom: bottom_thickness,
                reverse: reverse_main,
                total: total_main,
            },
            &mut next_main,
        );
    }
    if !column_over_row {
        rules::between_rows(
            flow,
            box_style,
            line_items,
            &groups,
            &extents,
            content.x,
            content.width,
        );
    }
    container
}
