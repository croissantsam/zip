//! Lane placement and vertical-writing sizing of grid items.

use super::items::ItemBox;
use super::placement::{self, Grid, Placed, Request};
use super::sizing::size_columns;
use super::tracks::{height_contributions, mapped, span_size};
use crate::grid_style::{ContentAlign, Track};
use crate::*;
use zip_style::{ComputedStyles, PropertyId};

/// Re-sizes the columns of a vertical-writing grid from the laid-out items.
#[allow(clippy::too_many_arguments)]
pub(super) fn column_sizes_for_vertical(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    boxes: &[ItemBox],
    col_map: &[usize],
    row_map: &[usize],
    provisional_rows: &[f32],
    row_gap: f32,
    columns: &[Track],
    inline_size: f32,
    column_gap: f32,
    inline_definite: bool,
    justify_content: ContentAlign,
) -> Vec<f32> {
    let mut column_intrinsics = Vec::new();
    for item in boxes {
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let style = styles.get(item.placed.node);
        let base = span_size(
            provisional_rows,
            mapped(row_map, item.placed.row),
            item.placed.row_span,
            row_gap,
        );
        let outer = block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base);
        column_intrinsics.push((
            mapped(col_map, item.placed.col),
            item.placed.col_span,
            outer.max(0.0),
            outer.max(0.0),
        ));
    }
    size_columns(
        columns,
        inline_size,
        column_gap,
        &column_intrinsics,
        inline_definite,
        justify_content == ContentAlign::Stretch,
    )
}

/// Stacks the items of a column-lanes grid in the shortest lane.
#[allow(clippy::too_many_arguments)]
pub(super) fn stack_column_lanes(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    content: ContentRect,
    grid: &mut Grid,
    boxes: &mut [ItemBox],
    requests: &[Request],
    column_sizes: &[f32],
    columns_len: usize,
    column_gap: f32,
    row_gap: f32,
    row_map: &mut Vec<usize>,
) -> Option<(Vec<f32>, Vec<f32>, Vec<usize>)> {
    let lane_count = columns_len.max(1);
    let mut next_top = vec![0.0_f32; lane_count];
    let mut heights = vec![0.0_f32; grid.items.len()];
    let mut tops = vec![0.0_f32; grid.items.len()];
    let mut rel_tops = vec![0.0_f32; grid.items.len()];
    let mut lane_ranges = vec![(0usize, 1usize); grid.items.len()];
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    let mut total_bottom = 0.0_f32;
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.col_span.max(1).min(lane_count);
        let start = match requests.get(index).map(|request| request.col) {
            Some(placement::Axis::Definite { start, .. }) => start.min(lane_count - span),
            _ => {
                let mut best = 0usize;
                let mut best_score = f32::INFINITY;
                for candidate in 0..=lane_count - span {
                    let score = next_top[candidate..candidate + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max);
                    if score < best_score - 0.001 {
                        best = candidate;
                        best_score = score;
                    }
                }
                best
            }
        };
        let style = styles.get(placed.node);
        let base = span_size(column_sizes, start, span, column_gap);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let outer = (block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base))
        .max(0.0);
        let top = next_top[start..start + span]
            .iter()
            .copied()
            .fold(0.0_f32, f32::max);
        let next = top + outer + row_gap;
        for lane in next_top.iter_mut().skip(start).take(span) {
            *lane = next;
        }
        total_bottom = total_bottom.max(top + outer);
        heights[index] = outer;
        tops[index] = content.y + top;
        rel_tops[index] = top;
        lane_ranges[index] = (start, span);
        updates.push((
            index,
            Placed {
                node: placed.node,
                row: index,
                row_span: 1,
                col: start,
                col_span: span,
            },
        ));
    }
    for (index, updated) in updates {
        grid.items[index] = updated;
        boxes[index].placed = updated;
    }
    // Alignment in the stacking axis uses the space up to the next item
    // in the lane, or up to the bottom of the grid for the last item.
    let mut aligned_heights = heights.clone();
    for index in 0..grid.items.len() {
        let (start, span) = lane_ranges[index];
        let mut next_top: Option<f32> = None;
        for later in index + 1..grid.items.len() {
            let (other_start, other_span) = lane_ranges[later];
            if other_start < start + span && start < other_start + other_span {
                next_top = Some(match next_top {
                    Some(current) => current.min(rel_tops[later]),
                    None => rel_tops[later],
                });
            }
        }
        let bottom = match next_top {
            Some(top) => top - row_gap,
            None => content.height.unwrap_or(total_bottom),
        };
        aligned_heights[index] = (bottom - rel_tops[index]).max(heights[index]);
    }
    let map: Vec<usize> = (0..grid.items.len()).collect();
    *row_map = map.clone();
    let total_used = content
        .height
        .map_or(total_bottom, |height| height.max(total_bottom));
    let mut positions = tops.clone();
    positions.push(content.y + total_used);
    Some((aligned_heights, positions, map))
}

/// Measures the row contributions of the laid-out items.
pub(super) fn row_intrinsics(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    boxes: &[ItemBox],
    col_map: &[usize],
    row_map: &[usize],
    column_sizes: &[f32],
    column_gap: f32,
) -> Vec<(usize, usize, f32, f32)> {
    let mut row_intrinsics = Vec::new();
    for item in boxes {
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let style = styles.get(item.placed.node);
        let base = span_size(
            column_sizes,
            mapped(col_map, item.placed.col),
            item.placed.col_span,
            column_gap,
        );
        let (min, max) = height_contributions(style, block.height, base);
        row_intrinsics.push((
            mapped(row_map, item.placed.row),
            item.placed.row_span,
            min,
            max,
        ));
    }
    row_intrinsics
}

/// Packs the items of a row-lanes grid along their lanes.
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
pub(super) fn stack_row_lanes(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    content: ContentRect,
    grid: &mut Grid,
    boxes: &mut [ItemBox],
    requests: &[Request],
    column_gap: f32,
    col_map: &mut Vec<usize>,
    row_map: &mut Vec<usize>,
    column_sizes: &mut Vec<f32>,
    rows_len: usize,
    explicit_rows: usize,
) -> (f32, Option<(Vec<f32>, Vec<f32>)>) {
    let lane_count = explicit_rows.max(1);
    let mut next_left = vec![0.0_f32; lane_count];
    let mut widths = vec![0.0_f32; grid.items.len()];
    let mut lefts = vec![0.0_f32; grid.items.len()];
    let mut total_right = 0.0_f32;
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.row_span.max(1).min(lane_count);
        let start = match requests.get(index).map(|request| request.row) {
            Some(placement::Axis::Definite { start, .. }) => start.min(lane_count - span),
            _ => {
                let mut best = 0usize;
                let mut best_score = f32::INFINITY;
                for candidate in 0..=lane_count - span {
                    let score = next_left[candidate..candidate + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max);
                    if score < best_score - 0.001 {
                        best = candidate;
                        best_score = score;
                    }
                }
                best
            }
        };
        let style = styles.get(placed.node);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let base = content.width;
        let left_margin = margin_px(style, PropertyId::MarginLeft, base);
        let right_margin = margin_px(style, PropertyId::MarginRight, base);
        let outer = (block.width + left_margin + right_margin).max(0.0);
        let left = next_left[start..start + span]
            .iter()
            .copied()
            .fold(0.0_f32, f32::max);
        let next = left + outer + column_gap;
        for lane in next_left.iter_mut().skip(start).take(span) {
            *lane = next;
        }
        total_right = total_right.max(left + outer);
        widths[index] = outer;
        lefts[index] = content.x + left;
        updates.push((
            index,
            Placed {
                node: placed.node,
                row: start,
                row_span: span,
                col: index,
                col_span: 1,
            },
        ));
    }
    for (index, updated) in updates {
        grid.items[index] = updated;
        boxes[index].placed = updated;
    }
    *col_map = (0..grid.items.len()).collect();
    *row_map = (0..rows_len.max(1)).collect();
    *column_sizes = widths.clone();
    let total_columns = total_right;
    let row_lane_columns = Some((widths, lefts));
    (total_columns, row_lane_columns)
}
