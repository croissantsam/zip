//! A grid container: its items in tracks.
//!
//! The block flow routes a `display: grid` box here, and this module places
//! its items into cells, sizes the tracks, lays out every item and moves it to
//! its cell. The slice covers explicit tracks of a length, a percentage, an
//! `auto` track, an `fr` track and a simple `minmax()`, `repeat()`,
//! `auto-fill` and `auto-fit`, implicit tracks, placement by line number and
//! span, auto-placement in rows or columns with `dense`, gaps, and the
//! `justify`/`align` items, self and content alignment. A subgrid, a named line
//! or a fragmenting grid stays out.

mod placement;

use crate::grid_style::{self, Align, ContentAlign, Track};
use crate::*;
use placement::{Placed, Request};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Reports whether the content of this box is a grid.
pub(crate) fn is_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    grid_style::is_grid(style)
}

/// What one laid-out item needs to be moved to its cell.
struct ItemBox {
    /// The placed item.
    placed: Placed,
    /// First box of the item in `Flow::boxes`.
    start: usize,
    /// End of the boxes of the item.
    end: usize,
    /// First run of the item in `Flow::runs`.
    run_start: usize,
    /// End of the runs of the item.
    run_end: usize,
}

/// Lays out the grid children of one node and returns the used content height.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_grid(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let Some(parent_node) = document.node(parent) else {
        return 0.0;
    };
    let style = styles.get(parent);
    let viewport = Some(flow.viewport);
    let column_gap = grid_style::gap(style, true, content.width, content.height);
    let row_gap = grid_style::gap(style, false, content.width, content.height);
    let (mut columns, column_fit) = grid_style::marked_tracks(
        style,
        PropertyId::GridTemplateColumns,
        content.width,
        true,
        column_gap,
    );
    let explicit_cols = columns.len();
    let row_base = content.height.unwrap_or(0.0);
    let (mut rows, row_fit) = grid_style::marked_tracks(
        style,
        PropertyId::GridTemplateRows,
        row_base,
        content.height.is_some(),
        row_gap,
    );
    let explicit_rows = rows.len();
    let auto_cols = grid_style::auto_tracks(style, PropertyId::GridAutoColumns, content.width);
    let auto_rows = grid_style::auto_tracks(style, PropertyId::GridAutoRows, row_base);
    let flow_dir = grid_style::flow(style);

    let mut requests = Vec::new();
    for child in parent_node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let child_style = styles.get(*child);
        if scheme(child_style) == Scheme::Absolute {
            continue;
        }
        let areas = grid_style::areas(style);
        let row = axis_from(
            child_style,
            PropertyId::GridRowStart,
            PropertyId::GridRowEnd,
            explicit_rows,
            &areas,
            true,
        );
        let col = axis_from(
            child_style,
            PropertyId::GridColumnStart,
            PropertyId::GridColumnEnd,
            explicit_cols,
            &areas,
            false,
        );
        requests.push(Request {
            node: *child,
            row,
            col,
            order: order_value(child_style),
        });
    }
    // `order` reorders the items for placement and for painting; a stable sort
    // keeps document order for equal values.
    requests.sort_by_key(|request| request.order);
    let grid = placement::place(&requests, explicit_cols, explicit_rows, flow_dir);
    extend_tracks(&mut columns, grid.cols, &auto_cols);
    extend_tracks(&mut rows, grid.rows, &auto_rows);
    // An `auto-fit` track with no item in or across it collapses to nothing,
    // and the gutters around it coincide. Dropping it from the list does both.
    let drop_cols = dropped_tracks(
        &column_fit,
        explicit_cols,
        columns.len(),
        grid.items.iter().map(|item| (item.col, item.col_span)),
    );
    let drop_rows = dropped_tracks(
        &row_fit,
        explicit_rows,
        rows.len(),
        grid.items.iter().map(|item| (item.row, item.row_span)),
    );
    let (columns, col_map) = collapse(columns, &drop_cols);
    let (rows, row_map) = collapse(rows, &drop_rows);

    // Intrinsic widths of the items feed the `auto` columns.
    let mut intrinsics = Vec::new();
    for placed in &grid.items {
        let width = intrinsic_width(document, styles, placed.node, content.width);
        intrinsics.push((mapped(&col_map, placed.col), placed.col_span, width));
    }
    let justify_content = grid_style::justify_content(style);
    let column_sizes = size_columns(
        &columns,
        content.width,
        column_gap,
        &intrinsics,
        justify_content == ContentAlign::Stretch,
    );

    // Lay out every item at a temporary origin, with the width of its cell.
    let mut boxes = Vec::with_capacity(grid.items.len());
    for placed in &grid.items {
        let cell_width = span_size(
            &column_sizes,
            mapped(&col_map, placed.col),
            placed.col_span,
            column_gap,
        );
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let parent_rect = ContentRect {
            x: content.x,
            y: content.y,
            width: cell_width,
            height: None,
        };
        layout_block(
            document,
            placed.node,
            styles,
            content.y,
            parent_rect,
            containing,
            flow,
        );
        boxes.push(ItemBox {
            placed: *placed,
            start,
            end: flow.boxes.len(),
            run_start,
            run_end: flow.runs.len(),
        });
    }

    // Measure the content of every row from the item heights.
    let mut row_intrinsics = Vec::new();
    for item in &boxes {
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let style = styles.get(item.placed.node);
        let base = span_size(
            &column_sizes,
            mapped(&col_map, item.placed.col),
            item.placed.col_span,
            column_gap,
        );
        let outer = block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base);
        row_intrinsics.push((
            mapped(&row_map, item.placed.row),
            item.placed.row_span,
            outer.max(0.0),
        ));
    }
    let align_content = grid_style::align_content(style);
    let row_sizes = size_rows(
        &rows,
        row_gap,
        &row_intrinsics,
        content.height,
        align_content == ContentAlign::Stretch,
    );
    let total_height = span_total(&row_sizes, row_gap);

    let column_positions = track_positions(
        &column_sizes,
        column_gap,
        content.x,
        content.width,
        justify_content,
    );
    let row_height_base = content.height.unwrap_or(total_height);
    let row_positions = track_positions(
        &row_sizes,
        row_gap,
        content.y,
        row_height_base,
        align_content,
    );
    let grid_left = column_positions.first().copied().unwrap_or(content.x);
    let grid_top = row_positions.first().copied().unwrap_or(content.y);
    let grid_width = span_total(&column_sizes, column_gap);
    let grid_height = span_total(&row_sizes, row_gap);
    if let Some(rule) = crate::flex_style::rule(style, false) {
        for (index, size) in column_sizes.iter().enumerate() {
            if column_gap <= 0.0 || index + 1 >= column_sizes.len() {
                continue;
            }
            let mut hidden = Vec::new();
            for item in &grid.items {
                let start = mapped(&col_map, item.col);
                if start <= index && start + item.col_span > index + 1 {
                    let first = mapped(&row_map, item.row);
                    let last = (first + item.row_span).min(row_sizes.len());
                    if let (Some(top), Some(end)) = (
                        row_positions.get(first),
                        last.checked_sub(1)
                            .and_then(|last| row_positions.get(last).zip(row_sizes.get(last))),
                    ) {
                        hidden.push((*top, end.0 + end.1));
                    }
                }
            }
            for (top, bottom) in remaining(grid_top, grid_top + grid_height, hidden) {
                flow.rules.push(Rule {
                    x: column_positions[index] + size,
                    y: top,
                    width: column_gap,
                    height: bottom - top,
                    horizontal: false,
                    line_width: rule.width,
                    color: rule.color,
                    style: rule.style,
                });
            }
        }
    }
    if let Some(rule) = crate::flex_style::rule(style, true) {
        for (index, size) in row_sizes.iter().enumerate() {
            if row_gap <= 0.0 || index + 1 >= row_sizes.len() {
                continue;
            }
            let mut hidden = Vec::new();
            for item in &grid.items {
                let start = mapped(&row_map, item.row);
                if start <= index && start + item.row_span > index + 1 {
                    let first = mapped(&col_map, item.col);
                    let last = (first + item.col_span).min(column_sizes.len());
                    if let (Some(left), Some(end)) = (
                        column_positions.get(first),
                        last.checked_sub(1).and_then(|last| {
                            column_positions.get(last).zip(column_sizes.get(last))
                        }),
                    ) {
                        hidden.push((*left, end.0 + end.1));
                    }
                }
            }
            for (left, right) in remaining(grid_left, grid_left + grid_width, hidden) {
                flow.rules.push(Rule {
                    x: left,
                    y: row_positions[index] + size,
                    width: right - left,
                    height: row_gap,
                    horizontal: true,
                    line_width: rule.width,
                    color: rule.color,
                    style: rule.style,
                });
            }
        }
    }

    let justify_items = grid_style::justify_items(style);
    let align_items = grid_style::align_items(style);
    for item in &boxes {
        let placed = item.placed;
        let child_style = styles.get(placed.node);
        let cell_col = mapped(&col_map, placed.col);
        let cell_row = mapped(&row_map, placed.row);
        let cell_x = column_positions.get(cell_col).copied().unwrap_or(content.x);
        let cell_y = row_positions.get(cell_row).copied().unwrap_or(content.y);
        let cell_width = span_size(&column_sizes, cell_col, placed.col_span, column_gap);
        let cell_height = span_size(&row_sizes, cell_row, placed.row_span, row_gap);
        // A percentage height of an item resolves against its grid area, which
        // is only known now.
        if !matches!(
            length(child_style, PropertyId::Height),
            None | Some(Length::Auto | Length::Px(_) | Length::Viewport { .. })
        ) && let Some(content_height) = used_height_in(child_style, Some(cell_height), viewport)
        {
            let metrics = horizontal_in(child_style, cell_width, 0.0, viewport);
            let edges = metrics.padding_top
                + metrics.padding_bottom
                + metrics.border_sides[0].width
                + metrics.border_sides[2].width;
            if let Some(block) = flow.boxes.get_mut(item.start) {
                block.height = (content_height + edges).max(0.0);
            }
        }
        let Some(block) = flow.boxes.get(item.start).copied() else {
            continue;
        };
        let box_width = block.width;
        let box_height = block.height;
        let margins = horizontal_in(child_style, cell_width, 0.0, viewport);
        let auto_left = matches!(
            length(child_style, PropertyId::MarginLeft),
            Some(Length::Auto)
        );
        let auto_right = matches!(
            length(child_style, PropertyId::MarginRight),
            Some(Length::Auto)
        );
        let _ = &margins;
        let margin_left = if auto_left {
            0.0
        } else {
            margin_px(child_style, PropertyId::MarginLeft, cell_width)
        };
        let margin_right = if auto_right {
            0.0
        } else {
            margin_px(child_style, PropertyId::MarginRight, cell_width)
        };
        let _ = margins;
        let justify = grid_style::justify_self(child_style, justify_items);
        let free_x = if auto_left || auto_right {
            0.0
        } else {
            (cell_width - margin_left - box_width - margin_right).max(0.0)
        };
        let offset_x = match justify {
            Align::Center => free_x / 2.0,
            Align::End => free_x,
            Align::Start | Align::Stretch => 0.0,
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let align = grid_style::align_self(child_style, align_items);
        let free_y = (cell_height - margin_top - box_height - margin_bottom).max(0.0);
        let offset_y = match align {
            Align::Center => free_y / 2.0,
            Align::End => free_y,
            Align::Start | Align::Stretch => 0.0,
        };
        // An auto-height item stretches to fill its cell under `stretch`. An
        // intrinsic keyword such as `max-content` is not `auto`, so it keeps
        // its own size.
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if align == Align::Stretch
            && height_auto
            && cell_height - margin_top - margin_bottom > box_height
            && let Some(block) = flow.boxes.get_mut(item.start)
        {
            block.height = (cell_height - margin_top - margin_bottom).max(0.0);
        }
        let mut dx = cell_x - content.x + offset_x;
        let mut dy = cell_y + margin_top - content.y + offset_y;
        if scheme(child_style) == Scheme::Relative {
            let offsets = offsets(child_style, cell_width, Some(cell_height));
            let (rx, ry) = relative_delta(&offsets);
            dx += rx;
            dy += ry;
        }
        shift(&mut flow.boxes[item.start..item.end], dx, dy);
        shift_runs(&mut flow.runs[item.run_start..item.run_end], dx, dy);
    }
    total_height
}

/// Returns the parts of `[start, end]` that no hidden interval covers.
fn remaining(start: f32, end: f32, mut hidden: Vec<(f32, f32)>) -> Vec<(f32, f32)> {
    hidden.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut parts = Vec::new();
    let mut cursor = start;
    for (left, right) in hidden {
        if left > cursor {
            parts.push((cursor, left.min(end)));
        }
        cursor = cursor.max(right);
        if cursor >= end {
            break;
        }
    }
    if cursor < end {
        parts.push((cursor, end));
    }
    parts
}

/// Returns which tracks collapse: `auto-fit` tracks that no item covers.
fn dropped_tracks(
    fit: &[bool],
    explicit: usize,
    total: usize,
    spans: impl Iterator<Item = (usize, usize)>,
) -> Vec<bool> {
    let mut covered = vec![false; total];
    for (start, span) in spans {
        for slot in covered
            .iter_mut()
            .take((start + span).min(total))
            .skip(start)
        {
            *slot = true;
        }
    }
    let mut drop = vec![false; total];
    for (index, flag) in drop.iter_mut().enumerate() {
        *flag = index < explicit && fit.get(index).copied().unwrap_or(false) && !covered[index];
    }
    drop
}

/// Removes the collapsed tracks and maps an old track index to its new one.
fn collapse(tracks: Vec<Track>, drop: &[bool]) -> (Vec<Track>, Vec<usize>) {
    let mut kept = Vec::new();
    let mut map = vec![0usize; tracks.len()];
    for (index, track) in tracks.into_iter().enumerate() {
        if drop.get(index).copied().unwrap_or(false) {
            continue;
        }
        map[index] = kept.len();
        kept.push(track);
    }
    (kept, map)
}

/// Returns the new index of an old track, with zero for an absent one.
fn mapped(map: &[usize], index: usize) -> usize {
    map.get(index).copied().unwrap_or(0)
}

/// Extends an explicit track list with implicit tracks to reach `count`.
fn extend_tracks(tracks: &mut Vec<Track>, count: usize, auto: &[Track]) {
    let explicit = tracks.len();
    let mut index = 0;
    while tracks.len() < count {
        let track = auto
            .get(index % auto.len().max(1))
            .copied()
            .unwrap_or(Track::Auto {
                min: 0.0,
                max: None,
            });
        tracks.push(track);
        index += 1;
    }
    if tracks.len() < explicit {
        tracks.truncate(explicit);
    }
}

/// Returns the total size of a span of tracks, gaps included.
fn span_size(sizes: &[f32], start: usize, span: usize, gap: f32) -> f32 {
    let end = (start + span).min(sizes.len());
    let sum: f32 = sizes.get(start..end).map_or(0.0, |part| part.iter().sum());
    sum + gap * (span.saturating_sub(1)) as f32
}

/// Returns the total size of every track, gaps included.
fn span_total(sizes: &[f32], gap: f32) -> f32 {
    let sum: f32 = sizes.iter().sum();
    sum + gap * (sizes.len().saturating_sub(1)) as f32
}

/// Sizes the columns of the grid and returns their used widths.
fn size_columns(
    tracks: &[Track],
    available: f32,
    gap: f32,
    intrinsics: &[(usize, usize, f32)],
    stretch: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { min, .. } => min,
            Track::Auto { min, .. } => min,
        })
        .collect();
    // An `auto` track takes the intrinsic width of the single-span items in it.
    for &(col, span, width) in intrinsics {
        if span != 1 {
            continue;
        }
        let Some(track) = tracks.get(col) else {
            continue;
        };
        if matches!(track, Track::Auto { .. }) {
            sizes[col] = sizes[col].max(width);
        }
    }
    // An item spanning several tracks adds its deficit to the auto tracks of
    // its span.
    for &(col, span, width) in intrinsics {
        if span <= 1 {
            continue;
        }
        let current = span_size(&sizes, col, span, gap);
        if width <= current {
            continue;
        }
        let autos: Vec<usize> = (col..(col + span).min(tracks.len()))
            .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
            .collect();
        if autos.is_empty() {
            continue;
        }
        let share = (width - current) / autos.len() as f32;
        for index in autos {
            sizes[index] += share;
        }
    }
    for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
        if let Track::Auto { max: Some(max), .. } = track {
            *size = size.min(*max);
        }
    }
    let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
    let used: f32 = sizes.iter().sum();
    let free = (available - total_gap - used).max(0.0);
    let total_fr: f32 = tracks
        .iter()
        .map(|track| match track {
            Track::Flex { fr, .. } => *fr,
            _ => 0.0,
        })
        .sum();
    if total_fr > 0.0 && free > 0.0 {
        for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
            if let Track::Flex { fr, .. } = *track {
                if total_fr >= 1.0 {
                    *size += free * fr / total_fr;
                } else {
                    *size += free * fr;
                }
            }
        }
    } else if stretch && free > 0.0 {
        // Auto tracks share the leftover space, up to a `fit-content()` cap.
        let mut remaining = free;
        for _ in 0..8 {
            let open: Vec<usize> = tracks
                .iter()
                .enumerate()
                .filter(|(index, track)| match track {
                    Track::Auto { max, .. } => max.is_none_or(|max| sizes[*index] < max - 0.001),
                    _ => false,
                })
                .map(|(index, _)| index)
                .collect();
            if open.is_empty() || remaining <= 0.001 {
                break;
            }
            let share = remaining / open.len() as f32;
            let mut added = 0.0;
            for index in open {
                let cap = match tracks[index] {
                    Track::Auto { max: Some(max), .. } => (max - sizes[index]).max(0.0),
                    _ => share,
                };
                let delta = share.min(cap);
                sizes[index] += delta;
                added += delta;
            }
            if added <= 0.001 {
                break;
            }
            remaining -= added;
        }
    }
    sizes
}

/// Sizes the rows of the grid and returns their used heights.
fn size_rows(
    tracks: &[Track],
    gap: f32,
    intrinsics: &[(usize, usize, f32)],
    definite: Option<f32>,
    stretch: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { .. } | Track::Auto { .. } => 0.0,
        })
        .collect();
    for &(row, span, height) in intrinsics {
        if span == 0 {
            continue;
        }
        let current = span_size(&sizes, row, span, gap);
        if height <= current {
            continue;
        }
        let content_tracks: Vec<usize> = (row..(row + span).min(tracks.len()))
            .filter(|index| {
                matches!(
                    tracks.get(*index),
                    Some(Track::Auto { .. } | Track::Flex { .. })
                )
            })
            .collect();
        if content_tracks.is_empty() {
            continue;
        }
        let share = (height - current) / content_tracks.len() as f32;
        for index in content_tracks {
            sizes[index] += share;
        }
    }
    if let Some(height) = definite {
        let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
        let used: f32 = sizes.iter().sum();
        let free = (height - total_gap - used).max(0.0);
        let total_fr: f32 = tracks
            .iter()
            .map(|track| match track {
                Track::Flex { fr, .. } => *fr,
                _ => 0.0,
            })
            .sum();
        if free > 0.0 && total_fr > 0.0 {
            for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
                if let Track::Flex { fr, .. } = *track {
                    if total_fr >= 1.0 {
                        *size += free * fr / total_fr;
                    } else {
                        *size += free * fr;
                    }
                }
            }
        } else if stretch && free > 0.0 {
            let autos = tracks
                .iter()
                .filter(|track| matches!(track, Track::Auto { .. }))
                .count();
            if autos > 0 {
                let share = free / autos as f32;
                for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
                    if matches!(track, Track::Auto { .. }) {
                        *size += share;
                    }
                }
            }
        }
    }
    sizes
}

/// Computes the start position of every track from the content alignment.
fn track_positions(
    sizes: &[f32],
    gap: f32,
    origin: f32,
    available: f32,
    align: ContentAlign,
) -> Vec<f32> {
    let free = (available - span_total(sizes, gap)).max(0.0);
    let (start, extra) = grid_style::share(align, free, sizes.len());
    let mut positions = Vec::with_capacity(sizes.len());
    let mut cursor = origin + start;
    for (index, size) in sizes.iter().enumerate() {
        positions.push(cursor);
        cursor += size + gap + extra;
        let _ = index;
    }
    positions
}

/// Returns the intrinsic outer width of one grid item.
///
/// A declared width wins; an `auto` width measures the content on one line,
/// and the padding, border and margins of the item are added.
fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
) -> f32 {
    let style = styles.get(node);
    let metrics = horizontal(style, available, 0.0);
    let content = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => text::max_content_width(document, styles, node, available),
        Some(declared) => declared
            .resolve(available)
            .map_or(0.0, |value| value.max(0.0)),
    };
    let edges = metrics.padding_left
        + metrics.padding_right
        + metrics.border_sides[3].width
        + metrics.border_sides[1].width;
    let margins = margin_px(style, PropertyId::MarginLeft, available)
        + margin_px(style, PropertyId::MarginRight, available);
    (content + edges + margins).max(0.0)
}

/// Resolves one axis of an item's placement, with area names.
fn axis_from(
    style: Option<&ComputedStyle<'_>>,
    start_property: PropertyId,
    end_property: PropertyId,
    explicit: usize,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    row_axis: bool,
) -> placement::Axis {
    let start_text = style
        .map_or("auto", |style| style.get(start_property))
        .trim();
    let end_text = style.map_or("auto", |style| style.get(end_property)).trim();
    if !start_text.eq_ignore_ascii_case("auto")
        && start_text.eq_ignore_ascii_case(end_text)
        && let Some(area) = areas.get(start_text)
    {
        return placement::Axis::Definite {
            start: if row_axis { area.row } else { area.col },
            span: if row_axis {
                area.row_span
            } else {
                area.col_span
            },
        };
    }
    let start = named_line(start_text, areas, false, row_axis);
    let end = named_line(end_text, areas, true, row_axis);
    placement::resolve(start, end, explicit)
}

/// Reads one placement line, resolving an area name to its edge line.
fn named_line(
    text: &str,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    end: bool,
    row_axis: bool,
) -> grid_style::Line {
    if let Some(area) = areas.get(text.trim()) {
        let line = if row_axis { area.row } else { area.col };
        let span = if row_axis {
            area.row_span
        } else {
            area.col_span
        };
        let number = if end { line + span + 1 } else { line + 1 };
        return grid_style::Line::Number(number as i32);
    }
    grid_style::line_text(text)
}

/// Reads `order` of one item; an unreadable value counts as zero.
fn order_value(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .map(|style| style.get(PropertyId::Order))
        .and_then(|text| text.trim().parse::<i32>().ok())
        .unwrap_or(0)
}

/// Reports whether a child of a grid container is an item.
///
/// CSS blockifies every in-flow child of a grid container, so an element needs
/// no `display: block` here. Text is not turned into an anonymous item yet.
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
