//! Lane placement and vertical-writing sizing of grid items.

use super::area::axis_from;
use super::items::{ItemBox, is_item};
use super::placement::{self, Grid, Placed, Request};
use super::sizing::size_columns;
use super::tracks::{height_contributions, intrinsic_widths, mapped, span_size};
use crate::grid_style::{self, ContentAlign, Track};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Computes the hypothetical size of each track of a relaxed auto repeat in a
/// column-lanes container.
///
/// The listing is repeated enough times to place every automatic item at every
/// possible start. The items then size the hypothetical tracks with the usual
/// minimum and maximum contribution rules. Each entry of the listing takes the
/// largest copy by index.
#[allow(clippy::too_many_arguments)]
pub(super) fn auto_repeat_sizes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    available: f32,
    gap: f32,
) -> Option<Vec<f32>> {
    auto_repeat_entries(
        document,
        styles,
        parent,
        style,
        fonts,
        PropertyId::GridTemplateColumns,
        available,
        gap,
        None,
    )
}

/// Computes the hypothetical size of each row-track entry of a relaxed auto
/// repeat in a row-lanes container, from measured item heights.
#[allow(clippy::too_many_arguments)]
pub(super) fn auto_repeat_row_sizes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    viewport: zip_base::ViewportSize,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
    content: ContentRect,
    containing: Containing,
    gap: f32,
) -> Option<Vec<f32>> {
    auto_repeat_entries(
        document,
        styles,
        parent,
        style,
        fonts,
        PropertyId::GridTemplateRows,
        content.height.unwrap_or(0.0),
        gap,
        Some(RowTarget {
            viewport,
            image_sizes,
            content,
            containing,
        }),
    )
}

/// What the hypothetical row sizing needs from the layout pass.
struct RowTarget<'a> {
    viewport: zip_base::ViewportSize,
    image_sizes: &'a std::collections::HashMap<String, crate::ImageSize>,
    content: ContentRect,
    containing: Containing,
}

/// Measures the laid-out border-box height of one item for the hypothetical
/// row sizing, at the width it would take in its lane.
#[allow(clippy::too_many_arguments)]
fn measure_item_height(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
    target: &RowTarget<'_>,
    available: f32,
) -> f32 {
    let style = styles.get(node);
    let mut layout_width = available.max(0.0);
    if let Some(keyword) = crate::style::width_keyword(style) {
        let max = text::max_content_width(document, styles, node, layout_width, fonts);
        let min = text::min_content_width(document, styles, node, layout_width, fonts);
        layout_width = if keyword.eq_ignore_ascii_case("min-content") {
            min
        } else if keyword.eq_ignore_ascii_case("fit-content") {
            min.max(max.min(layout_width))
        } else {
            max
        };
    } else if matches!(length(style, PropertyId::Width), None | Some(Length::Auto)) {
        let max = text::max_content_width(document, styles, node, layout_width, fonts);
        let min = text::min_content_width(document, styles, node, layout_width, fonts);
        layout_width = min.max(layout_width).min(max);
    }
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut urls = Vec::new();
    let mut svg = Vec::new();
    let mut scratch = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: true,
        defer_absolute: false,
        viewport: target.viewport,
        fonts,
        image_sizes: target.image_sizes,
        image_urls: &mut urls,
        svg: &mut svg,
    };
    let place = BlockPlace {
        border_top: target.content.y,
        parent: ContentRect {
            x: target.content.x,
            y: target.content.y,
            width: layout_width,
            height: None,
        },
        containing: target.containing,
    };
    layout_block_item(document, node, styles, place, &mut scratch)
}

/// Computes the hypothetical size of each entry of a relaxed auto repeat.
#[allow(clippy::too_many_arguments)]
fn auto_repeat_entries(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    property: PropertyId,
    base: f32,
    gap: f32,
    rows: Option<RowTarget<'_>>,
) -> Option<Vec<f32>> {
    let (before, listing, after) =
        grid_style::auto_repeat_segments(style, property, base, true, gap)?;
    let inner = grid_style::parse_list(style, &listing, base, gap);
    if inner.is_empty() || inner.iter().all(|track| matches!(track, Track::Px(_))) {
        return None;
    }
    let areas = grid_style::areas(style);
    let parent_node = document.node(parent)?;
    let mut items: Vec<(usize, f32, f32)> = Vec::new();
    let mut max_span = 1usize;
    for child in parent_node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let child_style = styles.get(*child);
        if scheme(child_style) == Scheme::Absolute {
            continue;
        }
        let (span, min, max) = match &rows {
            Some(target) => {
                let axis = axis_from(
                    child_style,
                    PropertyId::GridRowStart,
                    PropertyId::GridRowEnd,
                    0,
                    &areas,
                    &[],
                    true,
                );
                let span = match axis {
                    placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                        span.max(1)
                    }
                };
                let height = measure_item_height(
                    document,
                    styles,
                    *child,
                    fonts,
                    target,
                    target.content.width,
                );
                let (min, max) = height_contributions(child_style, height, target.content.width);
                (span, min, max)
            }
            None => {
                let axis = axis_from(
                    child_style,
                    PropertyId::GridColumnStart,
                    PropertyId::GridColumnEnd,
                    0,
                    &areas,
                    &[],
                    false,
                );
                let span = match axis {
                    placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                        span.max(1)
                    }
                };
                let (min, max) = intrinsic_widths(document, styles, *child, base, fonts);
                (span, min, max)
            }
        };
        max_span = max_span.max(span);
        items.push((span, min, max));
    }
    if items.is_empty() {
        return None;
    }
    let entries = inner.len();
    // Enough copies of the listing to place every span at every start
    // position (CSS Grid Layout Level 3, intrinsic auto repeats). The fixed
    // tracks before and after the repeat stay in the hypothetical grid, so a
    // spanning item can cross from one of them into the repeated tracks.
    let repeats = 2 + max_span.saturating_sub(2) / entries;
    let mut slots: Vec<(usize, Track)> = Vec::new();
    for track in &before {
        slots.push((usize::MAX, *track));
    }
    for _ in 0..repeats {
        for (entry, track) in inner.iter().enumerate() {
            slots.push((entry, *track));
        }
    }
    for track in &after {
        slots.push((usize::MAX, *track));
    }
    let total = slots.len();
    let initial = |track: Track| match track {
        Track::Px(value) => value,
        Track::Flex { min, .. } => min,
        Track::Auto { min, .. } => min,
    };
    let mut sizes: Vec<f32> = slots.iter().map(|(_, track)| initial(*track)).collect();
    let mut limits: Vec<f32>;
    let takes_min = |track: Track| match track {
        Track::Auto { .. } => true,
        Track::Flex { auto_min, .. } => auto_min,
        Track::Px(_) => false,
    };
    let grows = |track: Track| match track {
        Track::Auto {
            stretch,
            max_content_max,
            max,
            ..
        } => stretch || max_content_max || max.is_some(),
        Track::Flex { fr, .. } => fr > 0.0,
        Track::Px(_) => false,
    };
    // Each automatic item is assumed at every possible start position of the
    // hypothetical grid. Its contribution is divided over the intrinsic tracks
    // of the span, with fixed tracks and gutters taken out first.
    for _ in 0..8 {
        let mut changed = false;
        for &(span, min, max) in &items {
            let span = span.min(total);
            for start in 0..=total - span {
                let end = start + span;
                let mut target = f32::NEG_INFINITY;
                let mut fixed_sum = 0.0;
                let mut current = 0.0;
                let mut count = 0usize;
                for at in start..end {
                    let (entry, track) = slots[at];
                    if entry != usize::MAX && takes_min(track) {
                        let contribution = match track {
                            Track::Auto { max_content, .. } if max_content => max,
                            _ => min,
                        };
                        target = target.max(contribution);
                        current += sizes[at];
                        count += 1;
                    } else {
                        fixed_sum += sizes[at];
                    }
                }
                if count == 0 || !target.is_finite() {
                    continue;
                }
                let gap_sum = gap * (span.saturating_sub(1)) as f32;
                let current = current + fixed_sum + gap_sum;
                if target > current + 0.001 {
                    let share = (target - current) / count as f32;
                    for at in start..end {
                        let (entry, track) = slots[at];
                        if entry != usize::MAX && takes_min(track) {
                            sizes[at] += share;
                        }
                    }
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }
    limits = sizes.clone();
    for _ in 0..8 {
        let mut changed = false;
        for &(span, _min, max) in &items {
            let span = span.min(total);
            for start in 0..=total - span {
                let end = start + span;
                let mut target = f32::NEG_INFINITY;
                let mut fixed_sum = 0.0;
                let mut current = 0.0;
                let mut count = 0usize;
                for at in start..end {
                    let (entry, track) = slots[at];
                    if entry != usize::MAX && grows(track) {
                        target = target.max(max);
                        current += limits[at];
                        count += 1;
                    } else {
                        fixed_sum += sizes[at];
                    }
                }
                if count == 0 || !target.is_finite() {
                    continue;
                }
                let gap_sum = gap * (span.saturating_sub(1)) as f32;
                let current = current + fixed_sum + gap_sum;
                if target > current + 0.001 {
                    let share = (target - current) / count as f32;
                    for at in start..end {
                        let (entry, track) = slots[at];
                        if entry != usize::MAX && grows(track) {
                            limits[at] += share;
                        }
                    }
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }
    for at in 0..total {
        let (entry, track) = slots[at];
        if entry != usize::MAX
            && let Track::Auto { max: Some(cap), .. } = track
        {
            limits[at] = limits[at].min(cap.max(sizes[at]));
        }
    }
    // Each entry of the listing takes the largest copy by index.
    let mut entry_sizes = vec![0.0_f32; entries];
    for at in 0..total {
        let (entry, _) = slots[at];
        if entry != usize::MAX {
            entry_sizes[entry] = entry_sizes[entry].max(limits[at]);
        }
    }
    Some(entry_sizes)
}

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

/// Picks the lane start line of one auto-placed lane item.
///
/// `scores` gives the running position of every candidate line. Lines within
/// `tolerance` of the shortest position are tied; the first tied line at or
/// after `cursor` wins, and when none is, the first tied line wins.
fn pick_lane(scores: &[f32], cursor: usize, tolerance: f32) -> usize {
    let shortest = scores.iter().copied().fold(f32::INFINITY, f32::min);
    let threshold = if tolerance.is_finite() {
        shortest + tolerance + 0.001
    } else {
        f32::INFINITY
    };
    scores
        .iter()
        .enumerate()
        .filter(|(_, score)| **score <= threshold)
        .map(|(lane, _)| lane)
        .find(|lane| *lane >= cursor)
        .or_else(|| scores.iter().position(|score| *score <= threshold))
        .unwrap_or(0)
}

/// Returns the earliest vertical position at which an item of `height` fits
/// across the lanes `start..start + span`, with `gap` after the previous item.
fn earliest_fit(
    occupied: &[Vec<(f32, f32)>],
    start: usize,
    span: usize,
    height: f32,
    gap: f32,
) -> f32 {
    let mut intervals: Vec<(f32, f32)> = Vec::new();
    for lane in occupied.iter().skip(start).take(span) {
        intervals.extend_from_slice(lane);
    }
    intervals.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut y = 0.0_f32;
    for (top, end) in intervals {
        if end <= y + 0.001 {
            continue;
        }
        if y + height + gap <= top + 0.001 {
            return y;
        }
        y = y.max(end);
    }
    y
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
    col_map: &[usize],
    columns_len: usize,
    column_gap: f32,
    row_gap: f32,
    row_map: &mut Vec<usize>,
    fill_reverse: bool,
    fit_tolerance: f32,
    dense: bool,
    align_content: ContentAlign,
) -> Option<(Vec<f32>, Vec<f32>, Vec<usize>)> {
    let lane_count = columns_len.max(1);
    let mut next_top = vec![0.0_f32; lane_count];
    let mut sparse_cursor = 0usize;
    let mut heights = vec![0.0_f32; grid.items.len()];
    let mut tops = vec![0.0_f32; grid.items.len()];
    let mut rel_tops = vec![0.0_f32; grid.items.len()];
    let mut lane_ranges = vec![(0usize, 1usize); grid.items.len()];
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    let mut total_bottom = 0.0_f32;
    let mut total_top = 0.0_f32;
    // Occupied vertical ranges of every lane, used by dense packing to find
    // the earliest hole that fits an item.
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    // Maps an index in the uncollapsed track list to the collapsed lane list.
    // Indices past the list are implicit tracks after the last kept line.
    let collapsed = |index: usize| -> usize {
        match col_map.get(index) {
            Some(mapped) => *mapped,
            None => {
                let kept = col_map.last().map_or(0, |last| last + 1);
                kept + index.saturating_sub(col_map.len())
            }
        }
    };
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.col_span.max(1).min(lane_count);
        let style = styles.get(placed.node);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let (start, top) = match requests.get(index).map(|request| request.col) {
            Some(placement::Axis::Definite {
                start: start_old, ..
            }) => {
                let start = collapsed(start_old).min(lane_count - span);
                let base = span_size(column_sizes, start, span, column_gap);
                let outer = (block.height
                    + vertical_margin(style, PropertyId::MarginTop, base)
                    + vertical_margin(style, PropertyId::MarginBottom, base))
                .max(0.0);
                let top = if dense {
                    earliest_fit(&occupied, start, span, outer, row_gap)
                } else {
                    next_top[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, top)
            }
            _ => {
                // The sparse placement picks the lane the item would take
                // without dense packing; dense packing may only move the item
                // into an earlier lane whose track size is the same.
                let sparse_scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        next_top[candidate..candidate + span]
                            .iter()
                            .copied()
                            .fold(0.0_f32, f32::max)
                    })
                    .collect();
                let sparse_pick = pick_lane(&sparse_scores, sparse_cursor, fit_tolerance);
                sparse_cursor = (sparse_pick + span).min(lane_count);
                if dense {
                    let target = span_size(column_sizes, sparse_pick, span, column_gap);
                    let mut scores: Vec<f32> = Vec::with_capacity(lane_count - span + 1);
                    for candidate in 0..=lane_count - span {
                        let base = span_size(column_sizes, candidate, span, column_gap);
                        let score = if (base - target).abs() > 0.01 {
                            f32::INFINITY
                        } else {
                            let height = (block.height
                                + vertical_margin(style, PropertyId::MarginTop, base)
                                + vertical_margin(style, PropertyId::MarginBottom, base))
                            .max(0.0);
                            earliest_fit(&occupied, candidate, span, height, row_gap)
                        };
                        scores.push(score);
                    }
                    let pick = pick_lane(&scores, 0, fit_tolerance);
                    (pick, scores[pick])
                } else {
                    (sparse_pick, sparse_scores[sparse_pick])
                }
            }
        };
        let base = span_size(column_sizes, start, span, column_gap);
        let outer = (block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base))
        .max(0.0);
        let next = top + outer + row_gap;
        for lane in next_top.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((top, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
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
    // In a reversed stacking axis, the alignment cell of each item is the
    // mirror of its forward cell: the forward cell runs from the item's
    // stacking position down to the next item in the lane (or the container
    // end), and the reversal flips its edges. Compute those cells before the
    // positions are mirrored.
    let mut reverse_cells: Option<(Vec<f32>, Vec<f32>)> = None;
    if fill_reverse {
        let base = content
            .height
            .map_or(total_bottom, |height| height.max(total_bottom));
        let mut cell_tops = vec![0.0_f32; grid.items.len()];
        let mut cell_heights = heights.clone();
        for index in 0..grid.items.len() {
            let (start, span) = lane_ranges[index];
            let mut next_top: Option<f32> = None;
            for later in 0..grid.items.len() {
                if later == index {
                    continue;
                }
                let (other_start, other_span) = lane_ranges[later];
                if other_start < start + span
                    && start < other_start + other_span
                    && rel_tops[later] > rel_tops[index] + 0.001
                {
                    next_top = Some(match next_top {
                        Some(current) => current.min(rel_tops[later]),
                        None => rel_tops[later],
                    });
                }
            }
            let bottom = match next_top {
                Some(top) => top - row_gap,
                None => base,
            };
            cell_tops[index] = base - bottom;
            cell_heights[index] = (bottom - rel_tops[index]).max(heights[index]);
        }
        reverse_cells = Some((cell_tops, cell_heights));
    }
    if fill_reverse {
        // Stacking runs from the end edge: mirror every item in the used
        // stacking range, which holds any overflow past the container height.
        // `align-content` then places that range inside the height.
        let span_size_y = content
            .height
            .map_or(total_bottom, |height| height.max(total_bottom));
        let mut min_top = f32::INFINITY;
        let mut max_bottom = 0.0_f32;
        for (index, top) in rel_tops.iter_mut().enumerate() {
            *top = span_size_y - *top - heights[index];
            min_top = min_top.min(*top);
            max_bottom = max_bottom.max(*top + heights[index]);
            tops[index] = content.y + *top;
        }
        total_top = min_top;
        total_bottom = max_bottom;
    }
    // In a reversed stacking axis, the default `normal`/`stretch` alignment
    // keeps the items at the end edge where the fill started.
    let content_align = if fill_reverse && align_content == ContentAlign::Stretch {
        ContentAlign::End
    } else {
        align_content
    };
    // `align-content` shifts the whole block of items along the stacking
    // axis inside a definite container height.
    let mut align_shift = 0.0_f32;
    {
        let min_rel = rel_tops.iter().copied().fold(f32::INFINITY, f32::min);
        // An item that overflows the mirrored stacking range sits above the
        // top edge; content alignment keeps that overflow pinned at the top.
        let min_rel = if fill_reverse {
            min_rel.max(0.0)
        } else {
            min_rel
        };
        let max_rel = rel_tops
            .iter()
            .zip(heights.iter())
            .map(|(top, height)| top + height)
            .fold(f32::NEG_INFINITY, f32::max);
        let used = (max_rel - min_rel).max(0.0);
        let free = content
            .height
            .map_or(0.0, |height| (height - used).max(0.0));
        let (offset, _) = crate::grid_style::share(content_align, free, 1);
        if min_rel != 0.0 || offset != 0.0 {
            align_shift = offset - min_rel;
            for (index, top) in rel_tops.iter_mut().enumerate() {
                *top = *top - min_rel + offset;
                tops[index] = content.y + *top;
            }
            total_top = min_rel - offset;
            total_bottom = used + offset;
        }
    }
    let _ = total_top;
    for (index, updated) in updates {
        grid.items[index] = updated;
        boxes[index].placed = updated;
    }
    // Alignment in the stacking axis uses the space up to the next item
    // in the lane, or up to the bottom of the grid for the last item. With
    // `fill-reverse`, the mirrored forward cells take that role instead.
    let mut aligned_heights = heights.clone();
    if let Some((cell_tops, cell_heights)) = reverse_cells {
        aligned_heights = cell_heights;
        for (index, top) in cell_tops.iter().enumerate() {
            rel_tops[index] = *top + align_shift;
            tops[index] = content.y + rel_tops[index];
        }
    } else {
        for index in 0..grid.items.len() {
            let (start, span) = lane_ranges[index];
            let mut next_top: Option<f32> = None;
            for later in 0..grid.items.len() {
                if later == index {
                    continue;
                }
                let (other_start, other_span) = lane_ranges[later];
                if other_start < start + span
                    && start < other_start + other_span
                    && rel_tops[later] > rel_tops[index] + 0.001
                {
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
    requests: &[Request],
    col_map: &[usize],
    row_map: &[usize],
    column_sizes: &[f32],
    column_gap: f32,
    rows_len: usize,
    all_positions: bool,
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
        let span = item.placed.row_span.max(1).min(rows_len.max(1));
        // An auto-placed item of a grid-lanes container contributes to every
        // lane it could occupy (CSS Grid Layout Level 3, grid axis track
        // sizing). An explicitly placed item contributes only to its lanes.
        let automatic = requests
            .iter()
            .find(|request| request.node == item.placed.node)
            .is_some_and(|request| matches!(request.row, placement::Axis::Auto { .. }));
        if all_positions && automatic && rows_len >= span {
            for start in 0..=rows_len - span {
                row_intrinsics.push((mapped(row_map, start), span, min, max));
            }
        } else {
            row_intrinsics.push((
                mapped(row_map, item.placed.row),
                item.placed.row_span,
                min,
                max,
            ));
        }
    }
    row_intrinsics
}

/// Measures the inline width of a row-lanes grid when its lanes stack
/// without a definite inline size, as for `min-content` and `max-content`.
pub(super) fn row_lanes_intrinsic_width(
    requests: &[Request],
    widths: &[f32],
    lane_count: usize,
    column_gap: f32,
    fit_tolerance: f32,
    dense: bool,
) -> f32 {
    let lane_count = lane_count.max(1);
    let mut used = vec![0.0_f32; lane_count];
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    let mut cursor = 0usize;
    let mut right = 0.0_f32;
    for (index, request) in requests.iter().enumerate() {
        let outer = widths.get(index).copied().unwrap_or(0.0);
        let span = match request.row {
            placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                span.max(1).min(lane_count)
            }
        };
        let (start, offset) = match request.row {
            placement::Axis::Definite { start, .. } => {
                let start = start.min(lane_count - span);
                let offset = if dense {
                    earliest_fit(&occupied, start, span, outer, column_gap)
                } else {
                    used[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, offset)
            }
            placement::Axis::Auto { .. } => {
                let scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        if dense {
                            earliest_fit(&occupied, candidate, span, outer, column_gap)
                        } else {
                            used[candidate..candidate + span]
                                .iter()
                                .copied()
                                .fold(0.0_f32, f32::max)
                        }
                    })
                    .collect();
                let pick = if dense {
                    pick_lane(&scores, 0, fit_tolerance)
                } else {
                    pick_lane(&scores, cursor, fit_tolerance)
                };
                cursor = (pick + span).min(lane_count);
                (pick, scores[pick])
            }
        };
        let next = offset + outer + column_gap;
        for lane in used.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((offset, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        right = right.max(offset + outer);
    }
    right.max(0.0)
}

/// Packs the items of a row-lanes grid along their lanes.
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
pub(super) fn stack_row_lanes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    content: ContentRect,
    grid: &mut Grid,
    boxes: &mut [ItemBox],
    requests: &[Request],
    column_gap: f32,
    col_map: &mut Vec<usize>,
    row_map: &mut Vec<usize>,
    column_sizes: &mut Vec<f32>,
    rows_len: usize,
    fill_reverse: bool,
    fit_tolerance: f32,
    dense: bool,
    justify_content: ContentAlign,
    justify_items: crate::grid_style::Alignment,
) -> (f32, Option<(Vec<f32>, Vec<f32>)>) {
    let lane_count = rows_len.max(1);
    let mut used = vec![0.0_f32; lane_count];
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    let mut cursor = 0usize;
    let mut widths = vec![0.0_f32; grid.items.len()];
    let mut lefts = vec![0.0_f32; grid.items.len()];
    let mut total_right = 0.0_f32;
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    let collapsed = |index: usize| -> usize {
        match row_map.get(index) {
            Some(mapped) => *mapped,
            None => {
                let kept = row_map.last().map_or(0, |last| last + 1);
                kept + index.saturating_sub(row_map.len())
            }
        }
    };
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.row_span.max(1).min(lane_count);
        let style = styles.get(placed.node);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let base = content.width;
        let left_margin = margin_px(style, PropertyId::MarginLeft, base);
        let right_margin = margin_px(style, PropertyId::MarginRight, base);
        let outer = (block.width + left_margin + right_margin).max(0.0);
        let (start, offset) = match requests.get(index).map(|request| request.row) {
            Some(placement::Axis::Definite {
                start: start_old, ..
            }) => {
                let start = collapsed(start_old).min(lane_count - span);
                let offset = if dense {
                    earliest_fit(&occupied, start, span, outer, column_gap)
                } else {
                    used[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, offset)
            }
            _ => {
                let scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        if dense {
                            earliest_fit(&occupied, candidate, span, outer, column_gap)
                        } else {
                            used[candidate..candidate + span]
                                .iter()
                                .copied()
                                .fold(0.0_f32, f32::max)
                        }
                    })
                    .collect();
                let pick = if dense {
                    pick_lane(&scores, 0, fit_tolerance)
                } else {
                    pick_lane(&scores, cursor, fit_tolerance)
                };
                cursor = (pick + span).min(lane_count);
                (pick, scores[pick])
            }
        };
        let next = offset + outer + column_gap;
        for lane in used.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((offset, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        total_right = total_right.max(offset + outer);
        widths[index] = outer;
        lefts[index] = offset;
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
    // The last item of each lane takes the remaining inline space: it can
    // stretch if its width is automatic, or align within that space.
    for index in 0..grid.items.len() {
        let placed = boxes[index].placed;
        let start = placed.row.min(lane_count.saturating_sub(1));
        let span = placed.row_span.max(1).min(lane_count - start);
        let next_left = (0..grid.items.len())
            .filter(|&other| {
                if other == index {
                    return false;
                }
                let oh = boxes[other].placed;
                let os = oh.row.min(lane_count.saturating_sub(1));
                let oe = (os + oh.row_span.max(1)).min(lane_count);
                os < start + span && start < oe && lefts[other] > lefts[index] + 0.001
            })
            .map(|other| lefts[other])
            .fold(None, |best: Option<f32>, left| {
                Some(best.map_or(left, |value| value.min(left)))
            });
        let cell_right = next_left.map_or(content.width, |left| left - column_gap);
        let style = styles.get(placed.node);
        let width_auto = matches!(length(style, PropertyId::Width), None | Some(Length::Auto));
        let auto_margin = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto))
            || matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        let alignment = grid_style::justify_self(style, justify_items);
        // The offsets are mirrored afterwards, so align to the opposite edge
        // first when the lanes fill in reverse.
        let align = if fill_reverse && !alignment.flow {
            match alignment.align {
                grid_style::Align::Start => grid_style::Align::End,
                grid_style::Align::End => grid_style::Align::Start,
                other => other,
            }
        } else {
            alignment.align
        };
        let free = cell_right - lefts[index] - widths[index];
        if auto_margin || free <= 0.001 {
            continue;
        }
        let replaced = crate::image::is_image_element(document, placed.node)
            || crate::image::is_svg_element(document, placed.node);
        match align {
            grid_style::Align::Stretch
                if width_auto && !replaced && !crate::grid::is_subgrid(style) =>
            {
                let left_margin = margin_px(style, PropertyId::MarginLeft, content.width);
                let right_margin = margin_px(style, PropertyId::MarginRight, content.width);
                let stretched = widths[index] + free;
                if let Some(block) = flow.boxes.get_mut(boxes[index].start) {
                    block.width = (stretched - left_margin - right_margin).max(0.0);
                }
                widths[index] = stretched;
            }
            grid_style::Align::End => lefts[index] += free,
            grid_style::Align::Center => lefts[index] += free / 2.0,
            _ => {}
        }
        total_right = lefts
            .iter()
            .zip(widths.iter())
            .map(|(left, width)| left + width)
            .fold(0.0_f32, f32::max);
    }
    // Mirror the inline offsets when the lanes fill in reverse, then place the
    // whole set of tracks with `justify-content`.
    if fill_reverse {
        for (left, width) in lefts.iter_mut().zip(widths.iter()) {
            *left = (total_right - *left - *width).max(0.0);
        }
    }
    let used_width = lefts
        .iter()
        .zip(widths.iter())
        .map(|(left, width)| left + width)
        .fold(0.0_f32, f32::max);
    let content_align = if fill_reverse && justify_content == ContentAlign::Stretch {
        ContentAlign::End
    } else {
        justify_content
    };
    let free = (content.width - used_width).max(0.0);
    let (shift, _) = crate::grid_style::share(content_align, free, 1);
    for left in lefts.iter_mut() {
        *left = content.x + *left + shift;
    }
    *col_map = (0..grid.items.len()).collect();
    *row_map = (0..rows_len.max(1)).collect();
    *column_sizes = widths.clone();
    let total_columns = used_width.max(total_right.min(used_width));
    let row_lane_columns = Some((widths, lefts));
    (total_columns, row_lane_columns)
}
