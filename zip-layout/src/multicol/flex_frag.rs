//! Fragmentation of a flex container inside a multi-column container.
//!
//! A row flex container with an automatic height packs its whole lines into
//! each fragment. A column flex container cuts its main axis at the fragment
//! boundaries and repacks the visible item pieces of every flex line. A flex
//! container that has a definite height, or a line taller than the fragment,
//! falls back to the plain strip cut of the multi-column pass.

use crate::flex_style::{Axis, Wrap};
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles};

/// A flex line on the cross axis of a row flex container.
struct RowLine {
    top: f32,
    bottom: f32,
    items: Vec<usize>,
}

/// A fragment of one column flex line.
struct ColumnLine {
    x: f32,
}

/// The geometry of the column fragments of one flex container.
#[derive(Clone, Copy)]
pub(super) struct Columns {
    /// The content box of the multi-column container.
    pub(super) content: ContentRect,
    /// Width of one column fragment.
    pub(super) column_width: f32,
    /// Gap between adjacent columns.
    pub(super) gap: f32,
    /// Number of column fragments.
    pub(super) count: usize,
    /// True when the fragments fill the available height.
    pub(super) fill_auto: bool,
}

/// The placement of one column flex line in one fragment.
#[derive(Clone, Copy)]
struct LinePlacement {
    /// Horizontal shift of the fragment.
    x_offset: f32,
    /// Left edge of the line inside the fragment.
    new_x: f32,
    /// Width the stretched line takes, when the container stretches its lines.
    new_width: Option<f32>,
    /// Top edge of the fragment.
    top: f32,
    /// Bottom edge of the fragment.
    bottom: f32,
    /// Top cursor of the first item in the fragment.
    cursor_start: f32,
}

/// Reports whether the flex container declares a used height.
fn definite_height(style: Option<&ComputedStyle<'_>>) -> bool {
    !matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
}

/// Groups the item boxes of a row flex container into its visual lines.
fn row_lines(items: &[BlockBox]) -> Vec<RowLine> {
    let mut lines: Vec<RowLine> = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let found = lines
            .iter_mut()
            .find(|line| (line.top - item.y).abs() <= 0.6);
        if let Some(line) = found {
            line.bottom = line.bottom.max(item.y + item.height);
            line.items.push(index);
        } else {
            lines.push(RowLine {
                top: item.y,
                bottom: item.y + item.height,
                items: vec![index],
            });
        }
    }
    lines.sort_by(|a, b| a.top.total_cmp(&b.top));
    lines
}

/// Returns the horizontal rule that fills the gap after `line`.
fn gap_rule<'a>(rules: &'a [Rule], line: &RowLine, next: &RowLine) -> Option<&'a Rule> {
    rules.iter().find(|rule| {
        rule.horizontal && rule.y >= line.bottom - 0.6 && rule.y + rule.height <= next.top + 0.6
    })
}

/// Returns the geometric cross gap between two row lines.
fn line_gap(line: &RowLine, next: &RowLine) -> f32 {
    (next.top - line.bottom).max(0.0)
}

/// Packs row lines into fragments, returning the line indices of each fragment.
fn pack_rows(
    lines: &[RowLine],
    limit: f32,
    count: usize,
    fill_auto: bool,
) -> Option<Vec<Vec<usize>>> {
    if lines.is_empty() {
        return None;
    }
    if lines
        .iter()
        .any(|line| line.bottom - line.top > limit + 0.01)
    {
        return None;
    }
    let mut groups: Vec<Vec<usize>> = Vec::new();
    if fill_auto {
        let mut current: Vec<usize> = Vec::new();
        let mut used = 0.0;
        for (index, line) in lines.iter().enumerate() {
            let height = line.bottom - line.top;
            if current.is_empty() {
                used = height;
                current.push(index);
                continue;
            }
            let previous = &lines[*current.last().unwrap_or(&index)];
            let gap = line_gap(previous, line);
            if used + gap + height <= limit + 0.01 {
                used += gap + height;
                current.push(index);
            } else {
                groups.push(std::mem::take(&mut current));
                used = height;
                current.push(index);
            }
        }
        if !current.is_empty() {
            groups.push(current);
        }
    } else {
        let total = lines.len();
        let columns = count.min(total).max(1);
        let base = total / columns;
        let extra = total % columns;
        let mut start = 0;
        for column in 0..columns {
            let size = base + usize::from(column < extra);
            if size == 0 {
                continue;
            }
            let group: Vec<usize> = (start..start + size).collect();
            let mut used = 0.0;
            for (position, &index) in group.iter().enumerate() {
                used += lines[index].bottom - lines[index].top;
                if let Some(&next) = group.get(position + 1) {
                    used += line_gap(&lines[index], &lines[next]);
                }
            }
            if used > limit + 0.01 {
                return None;
            }
            groups.push(group);
            start += size;
        }
    }
    if groups.len() > count || groups.is_empty() {
        None
    } else {
        Some(groups)
    }
}

/// Fragments a row flex container with an automatic height by whole lines.
fn layout_row(
    columns: Columns,
    container: &BlockBox,
    items: &[BlockBox],
    rules: &[Rule],
    column_over_row: bool,
    flow: &mut Flow<'_>,
) -> bool {
    let Columns {
        content,
        column_width,
        gap,
        count,
        fill_auto,
    } = columns;
    let border = container.border_width;
    let column_height = content.height.unwrap_or(container.height);
    let limit = (column_height - 2.0 * border).max(1.0);
    let lines = row_lines(items);
    let Some(groups) = pack_rows(&lines, limit, count, fill_auto) else {
        return false;
    };
    for (fragment, group) in groups.iter().enumerate() {
        let dx = fragment as f32 * (column_width + gap);
        let first_top = content.y + if fragment == 0 { border } else { 0.0 };
        let mut cursor = first_top;
        let mut line_tops: Vec<f32> = Vec::with_capacity(group.len());
        for (position, &index) in group.iter().enumerate() {
            let line = &lines[index];
            line_tops.push(cursor);
            cursor += line.bottom - line.top;
            if let Some(&next) = group.get(position + 1) {
                cursor += line_gap(line, &lines[next]);
            }
        }
        let mut box_fragment = *container;
        box_fragment.x += dx;
        box_fragment.y = content.y;
        box_fragment.height = if fragment == 0 {
            (cursor - content.y).max(0.0) + border
        } else {
            (cursor - content.y).max(0.0)
        };
        flow.boxes.push(box_fragment);
        let mut fragment_rules: Vec<Rule> = Vec::new();
        for (position, &index) in group.iter().enumerate() {
            let line = &lines[index];
            let dy = line_tops[position] - line.top;
            for &item in &line.items {
                let mut block = items[item];
                block.x += dx;
                block.y += dy;
                flow.boxes.push(block);
            }
            for rule in rules.iter().filter(|rule| !rule.horizontal) {
                if rule.y < line.bottom - 0.01 && rule.y + rule.height > line.top + 0.01 {
                    let mut copy = *rule;
                    copy.x += dx;
                    copy.y += dy;
                    if position + 1 == group.len() {
                        let new_bottom = line_tops[position] + (line.bottom - line.top);
                        copy.height = (copy.y + copy.height).min(new_bottom) - copy.y;
                    }
                    fragment_rules.push(copy);
                }
            }
            if let Some(&next) = group.get(position + 1) {
                let next_line = &lines[next];
                if let Some(rule) = gap_rule(rules, line, next_line) {
                    let mut copy = *rule;
                    copy.x += dx;
                    copy.y += dy;
                    fragment_rules.push(copy);
                }
            }
        }
        if column_over_row {
            for rule in fragment_rules.iter().filter(|rule| rule.horizontal) {
                flow.rules.push(*rule);
            }
            for rule in fragment_rules.iter().filter(|rule| !rule.horizontal) {
                flow.rules.push(*rule);
            }
        } else {
            flow.rules.extend(fragment_rules);
        }
    }
    true
}

/// Finds the item on the right of a vertical rule for row-rule clipping.
fn right_item<'a>(items: &'a [BlockBox], rule: &Rule) -> Option<&'a BlockBox> {
    let edge = rule.x + rule.width;
    items
        .iter()
        .filter(|item| {
            item.x >= edge - 0.6
                && item.y < rule.y + rule.height - 0.01
                && item.y + item.height > rule.y + 0.01
        })
        .min_by(|a, b| a.x.total_cmp(&b.x))
}

/// Keeps a vertical rule of a row flex container only when the item to its
/// right has a piece inside the fragment `[top, bottom]`.
fn clip_vertical(rule: &Rule, items: &[BlockBox], top: f32, bottom: f32) -> Option<(f32, f32)> {
    let item = right_item(items, rule)?;
    if item.y + item.height <= top + 0.01 || item.y >= bottom - 0.01 {
        return None;
    }
    Some((rule.y, rule.y + rule.height))
}

/// Lays out one line of a column flex container in one fragment.
fn layout_column_line(
    line: &ColumnLine,
    group: &[usize],
    items: &[BlockBox],
    rules: &[Rule],
    placement: LinePlacement,
    flow: &mut Flow<'_>,
) {
    let LinePlacement {
        x_offset,
        new_x,
        new_width,
        top,
        bottom,
        cursor_start,
    } = placement;
    let mut cursor = cursor_start;
    let mut previous_end: Option<f32> = None;
    for &index in group {
        let item = &items[index];
        let start = item.y.max(top);
        let end = (item.y + item.height).min(bottom);
        if end - start <= 0.01 {
            continue;
        }
        if let Some(previous) = previous_end {
            let gap = (item.y - previous).max(0.0);
            if gap > 0.01 {
                if let Some(rule) = rules.iter().find(|rule| {
                    rule.horizontal
                        && (rule.x - line.x).abs() <= 0.6
                        && rule.y >= previous - 0.6
                        && rule.y + rule.height <= item.y + 0.6
                        && rule.y >= top - 0.6
                        && rule.y + rule.height <= bottom + 0.6
                }) {
                    let mut copy = *rule;
                    copy.x = x_offset + new_x;
                    if let Some(width) = new_width {
                        let right = (copy.x + width).round();
                        copy.width = (right - copy.x.round()).max(0.0);
                    }
                    copy.y = cursor;
                    flow.rules.push(copy);
                }
                cursor += gap;
            }
        }
        let mut block = *item;
        block.x += x_offset;
        block.y = cursor;
        block.height = end - start;
        flow.boxes.push(block);
        cursor += end - start;
        previous_end = Some(item.y + item.height);
    }
}

/// Fragments a column flex container with a definite height, repacking items.
fn layout_column(
    columns: Columns,
    container: &BlockBox,
    items: &[BlockBox],
    rules: &[Rule],
    stretch: bool,
    cross_gap: f32,
    flow: &mut Flow<'_>,
) -> bool {
    let Columns {
        content,
        column_width,
        gap,
        count,
        fill_auto,
    } = columns;
    let total_height = container.height.max(1.0);
    let column_height = content.height.unwrap_or(total_height);
    let fragment_height = if fill_auto {
        column_height.max(1.0)
    } else {
        column_height.min((total_height / count as f32).max(1.0))
    };
    let fragments = ((total_height / fragment_height).ceil() as usize).clamp(1, count);
    let mut xs: Vec<f32> = Vec::new();
    for item in items {
        if !xs.iter().any(|x| (x - item.x).abs() <= 0.6) {
            xs.push(item.x);
        }
    }
    xs.sort_by(|a, b| a.total_cmp(b));
    let lines: Vec<ColumnLine> = xs.iter().map(|&x| ColumnLine { x }).collect();
    let inner = (container.width - 2.0 * container.border_width).max(0.0);
    let line_width = if stretch && lines.len() > 1 {
        ((inner - cross_gap * (lines.len().saturating_sub(1)) as f32) / lines.len() as f32).max(0.0)
    } else {
        inner
    };
    let mut verticals: Vec<Rule> = rules
        .iter()
        .copied()
        .filter(|rule| !rule.horizontal)
        .collect();
    verticals.sort_by(|a, b| a.x.total_cmp(&b.x));
    let bottom = container.y + total_height;
    for index in 0..fragments {
        let top = content.y + index as f32 * fragment_height;
        let bottom = (top + fragment_height).min(bottom);
        let dx = index as f32 * (column_width + gap);
        let mut box_fragment = *container;
        box_fragment.x += dx;
        box_fragment.y = content.y;
        box_fragment.height = (bottom - top).max(0.0);
        flow.boxes.push(box_fragment);
        for (position, rule) in verticals.iter().enumerate() {
            let start = rule.y.max(top);
            let end = (rule.y + rule.height).min(bottom);
            if end - start <= 0.01 {
                continue;
            }
            let mut copy = *rule;
            if stretch && lines.len() > 1 {
                copy.x = dx
                    + content.x
                    + container.border_width
                    + position as f32 * (line_width + cross_gap)
                    + line_width;
            } else {
                copy.x += dx;
            }
            copy.y = start - top;
            copy.height = end - start;
            flow.rules.push(copy);
        }
        for (line_index, line) in lines.iter().enumerate() {
            let group: Vec<usize> = items
                .iter()
                .enumerate()
                .filter(|(_, item)| {
                    (item.x - line.x).abs() <= 0.6
                        && item.y + item.height > top + 0.01
                        && item.y < bottom - 0.01
                })
                .map(|(position, _)| position)
                .collect();
            if group.is_empty() {
                continue;
            }
            let mut ordered = group;
            ordered.sort_by(|&a, &b| items[a].y.total_cmp(&items[b].y));
            let line_rules: Vec<Rule> = rules
                .iter()
                .copied()
                .filter(|rule| rule.horizontal && (rule.x - line.x).abs() <= 0.6)
                .collect();
            let cursor = if index == 0 {
                content.y + container.border_width
            } else {
                content.y
            };
            let new_x = if stretch && lines.len() > 1 {
                content.x + container.border_width + line_index as f32 * (line_width + cross_gap)
            } else {
                line.x
            };
            layout_column_line(
                line,
                &ordered,
                items,
                &line_rules,
                LinePlacement {
                    x_offset: dx,
                    new_x,
                    new_width: (stretch && lines.len() > 1).then_some(line_width),
                    top,
                    bottom,
                    cursor_start: cursor,
                },
                flow,
            );
        }
    }
    true
}

/// Fragments a single flex child of a multi-column container when possible.
pub(super) fn fragment(
    styles: &ComputedStyles<'_>,
    node: zip_dom::NodeId,
    columns: Columns,
    stretch: bool,
    boxes: &[BlockBox],
    rules: &[Rule],
    flow: &mut Flow<'_>,
) -> bool {
    let flex_style = styles.get(node);
    if !flex::is_flex(flex_style) {
        return false;
    }
    let Some(container) = boxes.first() else {
        return false;
    };
    let items = &boxes[1..];
    if items.is_empty() {
        return false;
    }
    let axis = Axis::read(flex_style);
    if !Wrap::read(flex_style).wraps() {
        return false;
    }
    if axis.is_row() {
        if definite_height(flex_style) {
            return false;
        }
        let column_over_row = flex_style.is_some_and(|style| {
            style
                .get(PropertyId::RuleOverlap)
                .trim()
                .eq_ignore_ascii_case("column-over-row")
        });
        layout_row(columns, container, items, rules, column_over_row, flow)
    } else {
        if axis.reversed() {
            return false;
        }
        let cross_gap = crate::flex_style::gap(flex_style, true, columns.column_width, None);
        layout_column(columns, container, items, rules, stretch, cross_gap, flow)
    }
}

/// Exposes the clipping helper to the generic strip pass.
pub(super) fn clip_rule(
    rule: &Rule,
    items: &[BlockBox],
    top: f32,
    bottom: f32,
) -> Option<(f32, f32)> {
    clip_vertical(rule, items, top, bottom)
}
