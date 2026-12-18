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

/// Reports whether the style of a box is an inline grid.
pub(crate) fn is_inline_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .trim()
            .to_ascii_lowercase()
            .contains("inline")
    })
}

/// Reports whether this grid declares a subgrid track axis.
pub(crate) fn is_subgrid(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    [
        style.get(PropertyId::GridTemplateColumns),
        style.get(PropertyId::GridTemplateRows),
    ]
    .iter()
    .any(|value| value.to_ascii_lowercase().contains("subgrid"))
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
    /// First gap rule of the item in `Flow::rules`.
    rule_start: usize,
    /// End of the gap rules of the item.
    rule_end: usize,
    /// Content width the item was laid out with at its temporary origin.
    layout_width: f32,
}

/// Lays out the grid children of one node and returns the used content height.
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
    let writing = style.map_or(String::new(), |style| {
        style
            .get(PropertyId::WritingMode)
            .trim()
            .to_ascii_lowercase()
    });
    let vertical_writing = matches!(
        writing.as_str(),
        "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
    ) && !is_subgrid(style);
    let block_right = vertical_writing && matches!(writing.as_str(), "vertical-rl" | "sideways-rl");
    let rtl = style.is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });
    let inline_size = if vertical_writing {
        content.height.unwrap_or(0.0)
    } else {
        content.width
    };
    let width_intrinsic = style.is_some_and(|style| {
        let width = style.get(PropertyId::Width).trim();
        width.eq_ignore_ascii_case("min-content")
            || width.eq_ignore_ascii_case("max-content")
            || width.eq_ignore_ascii_case("fit-content")
    });
    let inline_definite = if vertical_writing {
        content.height.is_some()
    } else {
        !width_intrinsic
    };
    let contained = crate::contain_intrinsic_size(style);
    let block_available = if vertical_writing {
        Some(content.width)
    } else {
        content.height
    };
    let contained_block = contained.map(
        |(width, height)| {
            if vertical_writing { width } else { height }
        },
    );
    let track_block = block_available.or(contained_block);
    let block_size = track_block.unwrap_or(0.0);
    let block_definite = track_block.is_some();
    let column_gap = if vertical_writing {
        grid_style::gap(style, true, inline_size, None)
    } else {
        grid_style::gap(style, true, content.width, content.height)
    };
    let row_gap = if vertical_writing {
        grid_style::gap(style, false, content.width, Some(block_size))
    } else {
        grid_style::gap(style, false, content.width, content.height)
    };
    let (mut columns, column_fit, column_lines) = grid_style::named_tracks(
        style,
        PropertyId::GridTemplateColumns,
        inline_size,
        inline_definite,
        column_gap,
    );
    let explicit_cols = columns.len();
    let (mut rows, row_fit, row_lines) = grid_style::named_tracks(
        style,
        PropertyId::GridTemplateRows,
        block_size,
        block_definite,
        row_gap,
    );
    let explicit_rows = rows.len();
    let auto_cols = grid_style::auto_tracks(style, PropertyId::GridAutoColumns, inline_size);
    let auto_rows = grid_style::auto_tracks(style, PropertyId::GridAutoRows, block_size);
    let flow_dir = grid_style::flow(style);
    let grid_lanes = style.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .to_ascii_lowercase()
            .contains("grid-lanes")
    });
    let column_lanes = !vertical_writing && grid_lanes && explicit_cols > 0;
    let row_lanes = !vertical_writing && grid_lanes && !column_lanes && explicit_rows > 0;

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
            &row_lines,
            true,
        );
        let col = axis_from(
            child_style,
            PropertyId::GridColumnStart,
            PropertyId::GridColumnEnd,
            explicit_cols,
            &areas,
            &column_lines,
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
    let mut grid = if row_lanes {
        let lane_count = explicit_rows.max(1);
        let mut items = Vec::with_capacity(requests.len());
        let mut max_row = explicit_rows;
        let mut max_col = 1usize;
        for (index, request) in requests.iter().enumerate() {
            let (row, row_span) = match request.row {
                placement::Axis::Definite { start, span } => {
                    let span = span.max(1).min(lane_count);
                    (start.min(lane_count - span), span)
                }
                placement::Axis::Auto { span } => {
                    let span = span.max(1).min(lane_count);
                    let choices = lane_count - span + 1;
                    ((index % choices).min(lane_count - span), span)
                }
            };
            let col_span = match request.col {
                placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                    span.max(1)
                }
            };
            max_row = max_row.max(row + row_span);
            max_col = max_col.max(col_span);
            items.push(Placed {
                node: request.node,
                row,
                row_span,
                col: 0,
                col_span,
            });
        }
        placement::Grid {
            items,
            rows: max_row,
            cols: max_col,
        }
    } else {
        placement::place(&requests, explicit_cols, explicit_rows, flow_dir)
    };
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
    let (columns, mut col_map) = collapse(columns, &drop_cols);
    let (rows, mut row_map) = collapse(rows, &drop_rows);

    // Intrinsic widths of the items feed the `auto` columns.
    let mut intrinsics = Vec::new();
    for placed in &grid.items {
        let (min, max) = intrinsic_widths(document, styles, placed.node, content.width, flow.fonts);
        intrinsics.push((mapped(&col_map, placed.col), placed.col_span, min, max));
    }
    let justify_content = grid_style::justify_content(style);
    let align_content = grid_style::align_content(style);
    let justify_items = grid_style::justify_items(style);
    let align_items = grid_style::align_items(style);
    let column_sizes = if vertical_writing {
        Vec::new()
    } else {
        size_columns(
            &columns,
            inline_size,
            column_gap,
            &intrinsics,
            inline_definite,
            justify_content == ContentAlign::Stretch,
        )
    };
    // Vertical writing swaps the tracks on the two physical axes; rows need a
    // provisional size to give the items their physical width.
    let provisional_rows = if vertical_writing {
        size_rows(
            &rows,
            row_gap,
            &[],
            Some(content.width),
            align_content == ContentAlign::Stretch,
        )
    } else {
        Vec::new()
    };

    // Lay out every item at a temporary origin, with the width of its cell.
    let mut boxes = Vec::with_capacity(grid.items.len());
    for placed in &grid.items {
        let cell_width = if vertical_writing {
            span_size(
                &provisional_rows,
                mapped(&row_map, placed.row),
                placed.row_span,
                row_gap,
            )
        } else {
            span_size(
                &column_sizes,
                mapped(&col_map, placed.col),
                placed.col_span,
                column_gap,
            )
        };
        let mut layout_width = cell_width;
        {
            let child_style = styles.get(placed.node);
            let width_auto = child_style.is_none_or(|child_style| {
                matches!(
                    length(Some(child_style), PropertyId::Width),
                    None | Some(Length::Auto)
                )
            });
            let auto_margin = child_style.is_some_and(|style| {
                matches!(
                    length(Some(style), PropertyId::MarginLeft),
                    Some(Length::Auto)
                ) || matches!(
                    length(Some(style), PropertyId::MarginRight),
                    Some(Length::Auto)
                )
            });
            let x_align = if vertical_writing {
                grid_style::align_self(child_style, align_items)
            } else {
                grid_style::justify_self(child_style, justify_items)
            };
            if vertical_writing && let Some(keyword) = crate::style::width_keyword(child_style) {
                let available = cell_width.max(0.0);
                let maximum =
                    text::max_content_width(document, styles, placed.node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, placed.node, available, flow.fonts);
                layout_width = if keyword.eq_ignore_ascii_case("min-content") {
                    minimum
                } else if keyword.eq_ignore_ascii_case("fit-content") {
                    minimum.max(maximum.min(available))
                } else {
                    maximum
                };
            } else if width_auto
                && (vertical_writing || !is_grid(child_style))
                && (x_align.align != Align::Stretch || auto_margin)
            {
                let available = cell_width.max(0.0);
                let preferred =
                    text::max_content_width(document, styles, placed.node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, placed.node, available, flow.fonts);
                layout_width = minimum.max(available).min(preferred);
            }
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let rule_start = flow.rules.len();
        let parent_rect = ContentRect {
            x: content.x,
            y: content.y,
            width: layout_width,
            height: None,
        };
        layout_block(
            document,
            placed.node,
            styles,
            BlockPlace {
                border_top: content.y,
                parent: parent_rect,
                containing,
            },
            flow,
        );
        boxes.push(ItemBox {
            placed: *placed,
            start,
            end: flow.boxes.len(),
            run_start,
            run_end: flow.runs.len(),
            rule_start,
            rule_end: flow.rules.len(),
            layout_width,
        });
    }

    let mut column_sizes = if vertical_writing {
        let mut column_intrinsics = Vec::new();
        for item in &boxes {
            let Some(block) = flow.boxes.get(item.start) else {
                continue;
            };
            let style = styles.get(item.placed.node);
            let base = span_size(
                &provisional_rows,
                mapped(&row_map, item.placed.row),
                item.placed.row_span,
                row_gap,
            );
            let outer = block.height
                + vertical_margin(style, PropertyId::MarginTop, base)
                + vertical_margin(style, PropertyId::MarginBottom, base);
            column_intrinsics.push((
                mapped(&col_map, item.placed.col),
                item.placed.col_span,
                outer.max(0.0),
                outer.max(0.0),
            ));
        }
        size_columns(
            &columns,
            inline_size,
            column_gap,
            &column_intrinsics,
            inline_definite,
            justify_content == ContentAlign::Stretch,
        )
    } else {
        column_sizes
    };

    // Measure the content of every row from the item heights. A column-lanes
    // grid stacks its items in the shortest lane instead: every item receives
    // one virtual row whose height is its outer height and whose position is
    // the top of its stack in its lane.
    let mut row_intrinsics = Vec::new();
    let mut lane_rows: Option<(Vec<f32>, Vec<f32>, Vec<usize>)> = None;
    if column_lanes {
        let lane_count = columns.len().max(1);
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
            let base = span_size(&column_sizes, start, span, column_gap);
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
        row_map = map.clone();
        let total_used = content
            .height
            .map_or(total_bottom, |height| height.max(total_bottom));
        let mut positions = tops.clone();
        positions.push(content.y + total_used);
        lane_rows = Some((aligned_heights, positions, map));
    }
    if !vertical_writing && !column_lanes {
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
            let (min, max) = height_contributions(style, block.height, base);
            row_intrinsics.push((
                mapped(&row_map, item.placed.row),
                item.placed.row_span,
                min,
                max,
            ));
        }
    }
    let row_sizes = if let Some((ref heights, _, _)) = lane_rows {
        heights.clone()
    } else {
        size_rows(
            &rows,
            row_gap,
            &row_intrinsics,
            track_block,
            align_content == ContentAlign::Stretch,
        )
    };
    let total_height = if let Some((_, ref positions, _)) = lane_rows {
        (positions.last().copied().unwrap_or(0.0) - content.y).max(0.0)
    } else {
        span_total(&row_sizes, row_gap)
    };
    let mut total_columns = span_total(&column_sizes, column_gap);
    let mut row_lane_columns: Option<(Vec<f32>, Vec<f32>)> = None;
    if row_lanes {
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
        col_map = (0..grid.items.len()).collect();
        row_map = (0..rows.len().max(1)).collect();
        column_sizes = widths.clone();
        total_columns = total_right;
        row_lane_columns = Some((widths, lefts));
    }

    // Along the physical axes the inline direction (`rtl`) and the vertical
    // block direction (`vertical-rl`) reverse which side is the start.
    let x_reverse = if vertical_writing { block_right } else { rtl };
    let y_reverse = if vertical_writing { rtl } else { false };
    let column_available = if vertical_writing {
        content.height.unwrap_or(total_columns)
    } else {
        content.width
    };
    let column_origin = if vertical_writing {
        content.y
    } else {
        content.x
    };
    let column_positions = if let Some((_, ref positions)) = row_lane_columns {
        positions.clone()
    } else {
        oriented_positions(
            &column_sizes,
            column_gap,
            column_origin,
            column_available,
            justify_content,
            if vertical_writing {
                y_reverse
            } else {
                x_reverse
            },
        )
    };
    let row_available = if vertical_writing {
        content.width
    } else {
        content.height.unwrap_or(total_height)
    };
    let row_origin = if vertical_writing {
        content.x
    } else {
        content.y
    };
    let row_positions = if let Some((_, ref positions, _)) = lane_rows {
        positions.clone()
    } else {
        oriented_positions(
            &row_sizes,
            row_gap,
            row_origin,
            row_available,
            align_content,
            if vertical_writing {
                x_reverse
            } else {
                y_reverse
            },
        )
    };

    // A stretched flex or grid item receives a definite height only now, so
    // its content has to be laid out again to fill that height. Redo those
    // items at their temporary origin and splice the new subtree in place, so
    // the placement pass below moves the whole box as one.
    relayout_stretched(
        &Stretch {
            document,
            container_style: style,
            styles,
            containing,
            content,
            axes: TrackAxes {
                columns: &column_sizes,
                rows: &row_sizes,
                col_map: &col_map,
                row_map: &row_map,
                column_gap,
                row_gap,
            },
            options: GridOptions {
                vertical_writing,
                column_lanes,
                align_items,
                justify_items,
            },
        },
        flow,
        &mut boxes,
    );

    let mut baseline_offsets: Vec<Option<f32>> = vec![None; boxes.len()];
    if !vertical_writing {
        let mut targets = vec![f32::NEG_INFINITY; row_sizes.len().max(1)];
        let mut infos: Vec<Option<(usize, f32)>> = vec![None; boxes.len()];
        for (index, item) in boxes.iter().enumerate() {
            let placed = item.placed;
            let child_style = styles.get(placed.node);
            let align = grid_style::align_self(child_style, align_items).align;
            if !matches!(align, Align::Baseline | Align::LastBaseline) {
                continue;
            }
            let Some(block) = flow.boxes.get(item.start) else {
                continue;
            };
            let cell_col = mapped(&col_map, placed.col);
            let cell_row = mapped(&row_map, placed.row);
            let cell_width = span_size(&column_sizes, cell_col, placed.col_span, column_gap);
            let cell_y = row_positions.get(cell_row).copied().unwrap_or(content.y);
            let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
            let baseline = item_baseline_in_box(flow, item, block.y, align == Align::LastBaseline);
            let base = cell_y + margin_top + baseline;
            infos[index] = Some((cell_row, base));
            if cell_row < targets.len() {
                targets[cell_row] = targets[cell_row].max(base);
            }
        }
        for (index, info) in infos.iter().enumerate() {
            if let Some((row, base)) = info
                && *row < targets.len()
                && targets[*row].is_finite()
            {
                baseline_offsets[index] = Some(targets[*row] - base);
            }
        }
    }
    for (item_index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let child_style = styles.get(placed.node);
        let cell_col = mapped(&col_map, placed.col);
        let cell_row = mapped(&row_map, placed.row);
        let (cell_x, cell_y, cell_width, cell_height) = if vertical_writing {
            let width = span_size(&row_sizes, cell_row, placed.row_span, row_gap);
            let height = span_size(&column_sizes, cell_col, placed.col_span, column_gap);
            (
                row_positions.get(cell_row).copied().unwrap_or(content.x),
                column_positions.get(cell_col).copied().unwrap_or(content.y),
                width,
                height,
            )
        } else {
            let width = span_size(&column_sizes, cell_col, placed.col_span, column_gap);
            let height = span_size(&row_sizes, cell_row, placed.row_span, row_gap);
            (
                column_positions.get(cell_col).copied().unwrap_or(content.x),
                row_positions.get(cell_row).copied().unwrap_or(content.y),
                width,
                height,
            )
        };
        // Percentage sizes and `min`/`max` percentages of an item resolve
        // against its grid area, which is only known now.
        {
            let metrics = horizontal_in(child_style, cell_width, 0.0, viewport);
            let edges_x = metrics.horizontal_edges();
            let edges_y = metrics.vertical_edges();
            if let Some(block) = flow.boxes.get_mut(item.start) {
                let width_decl = length(child_style, PropertyId::Width);
                let width_auto = matches!(width_decl, None | Some(Length::Auto));
                let auto_margin_x = matches!(
                    length(child_style, PropertyId::MarginLeft),
                    Some(Length::Auto)
                ) || matches!(
                    length(child_style, PropertyId::MarginRight),
                    Some(Length::Auto)
                );
                let shrink = width_auto
                    && (vertical_writing || !is_grid(child_style))
                    && (auto_margin_x
                        || if vertical_writing {
                            grid_style::align_self(child_style, align_items).align != Align::Stretch
                        } else {
                            grid_style::justify_self(child_style, justify_items).align
                                != Align::Stretch
                        });
                let mut width_metrics = metrics;
                width_metrics.content_width = if shrink {
                    let available = cell_width.max(0.0);
                    let preferred = text::max_content_width(
                        document,
                        styles,
                        item.placed.node,
                        available,
                        flow.fonts,
                    );
                    let minimum = text::min_content_width(
                        document,
                        styles,
                        item.placed.node,
                        available,
                        flow.fonts,
                    );
                    let fit_width = minimum.max(available).min(preferred);
                    (fit_width - edges_x).max(0.0)
                } else {
                    (block.width - edges_x).max(0.0)
                };
                if matches!(width_decl, Some(Length::Percent(_))) {
                    let fraction = match width_decl {
                        Some(Length::Percent(fraction)) => fraction,
                        _ => 1.0,
                    };
                    let raw = (cell_width * fraction).max(0.0);
                    width_metrics.content_width = if border_box(child_style) {
                        (raw - edges_x).max(0.0)
                    } else {
                        raw
                    };
                }
                crate::flow::clamp_width(child_style, cell_width, &mut width_metrics);
                block.width = width_metrics.content_width + edges_x;
                let stretch_x = if vertical_writing {
                    grid_style::align_self(child_style, align_items).align == Align::Stretch
                } else {
                    grid_style::justify_self(child_style, justify_items).align == Align::Stretch
                };
                if width_auto
                    && !shrink
                    && !auto_margin_x
                    && stretch_x
                    && crate::aspect::read(child_style).is_some()
                {
                    block.width = cell_width.max(0.0);
                }
                let height_decl = length(child_style, PropertyId::Height);
                let mut content_height = (block.height - edges_y).max(0.0);
                if !matches!(
                    height_decl,
                    None | Some(Length::Auto | Length::Px(_) | Length::Viewport { .. })
                ) && let Some(used) = used_height_in(child_style, Some(cell_height), viewport)
                {
                    content_height = used;
                }
                content_height = crate::flow::clamp_height(
                    child_style,
                    Some(cell_height),
                    cell_width,
                    content_height,
                );
                block.height = (content_height + edges_y).max(0.0);
            }
        }
        let Some(block) = flow.boxes.get(item.start).copied() else {
            continue;
        };
        let box_width = block.width;
        let mut box_height = block.height;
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
        let mut margin_left = if auto_left {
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
        let swap = |align: Align| match align {
            Align::Start | Align::Stretch => Align::End,
            Align::End => Align::Start,
            Align::Center => Align::Center,
            Align::Baseline => Align::End,
            Align::LastBaseline => Align::End,
        };
        let justify_self = grid_style::justify_self(child_style, justify_items);
        let align_self = grid_style::align_self(child_style, align_items);
        let transform_x = |align: Align| {
            if vertical_writing {
                if block_right { swap(align) } else { align }
            } else if rtl {
                swap(align)
            } else {
                align
            }
        };
        let align = transform_x(if vertical_writing {
            align_self.align
        } else {
            justify_self.align
        });
        let start_align_x = transform_x(Align::Start);
        let free_x = cell_width - margin_left - box_width - margin_right;
        if auto_left && auto_right {
            margin_left = (free_x / 2.0).max(0.0);
        } else if auto_left {
            margin_left = free_x.max(0.0);
        }
        let align = if auto_left || auto_right {
            Align::Start
        } else if (if vertical_writing {
            align_self.safe
        } else {
            justify_self.safe
        }) && free_x < -0.001
        {
            start_align_x
        } else {
            align
        };
        let offset_x = if auto_left || auto_right {
            0.0
        } else {
            match align {
                Align::Center => free_x / 2.0,
                Align::End => free_x,
                Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => 0.0,
            }
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let logical_height = if vertical_writing {
            justify_self
        } else {
            align_self
        };
        let align_y = if vertical_writing && rtl {
            swap(logical_height.align)
        } else {
            logical_height.align
        };
        let start_align_y = if vertical_writing && rtl {
            swap(Align::Start)
        } else {
            Align::Start
        };
        // An auto-height item stretches to fill its cell under `stretch`. An
        // intrinsic keyword such as `max-content` is not `auto`, so it keeps
        // its own size.
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if logical_height.align == Align::Stretch
            && (!column_lanes || stacking_stretches(child_style, style))
            && height_auto
            && (clips(child_style)
                || crate::aspect::read(child_style).is_some()
                || cell_height - margin_top - margin_bottom > box_height)
        {
            box_height = (cell_height - margin_top - margin_bottom).max(0.0);
            if let Some(block) = flow.boxes.get_mut(item.start) {
                block.height = box_height;
            }
        }
        let free_y = cell_height - margin_top - box_height - margin_bottom;
        let align_y = if !matches!(logical_height.align, Align::Baseline | Align::LastBaseline)
            && logical_height.safe
            && free_y < -0.001
        {
            start_align_y
        } else {
            align_y
        };
        let offset_y = match align_y {
            Align::Center => free_y / 2.0,
            Align::End => free_y,
            Align::Baseline | Align::LastBaseline => baseline_offsets[item_index].unwrap_or(0.0),
            Align::Start | Align::Stretch => 0.0,
        };
        let mut dx = cell_x + margin_left + offset_x - block.x;
        let mut dy = cell_y + margin_top - content.y + offset_y;
        if scheme(child_style) == Scheme::Relative {
            let offsets = offsets(child_style, cell_width, Some(cell_height));
            let (rx, ry) = relative_delta(&offsets);
            dx += rx;
            dy += ry;
        }
        shift(&mut flow.boxes[item.start..item.end], dx, dy);
        shift_runs(&mut flow.runs[item.run_start..item.run_end], dx, dy);
        if clips(child_style)
            && let Some(block) = flow.boxes.get(item.start).copied()
        {
            let block_clip = [
                block.x + block.border_width,
                block.y + block.border_width,
                block.x + block.width - block.border_width,
                block.y + block.height - block.border_width,
            ];
            crate::clip_runs(&mut flow.runs[item.run_start..item.run_end], block_clip);
        }
    }
    // The static position of an absolutely positioned child is the position
    // it would take as the sole item of the grid area its placement names,
    // or of the content box when the grid container is not its containing
    // block. Its self alignment places the box in that rectangle. When the
    // grid container is the containing block, that same grid area is also the
    // containing block of the child: an `auto` line takes the padding edge,
    // as the augmented grid of CSS Grid §9.1 says.
    let content_height = content.height.unwrap_or(if vertical_writing {
        total_columns
    } else {
        total_height
    });
    let padding_left = content.x - containing.x;
    let padding_right = containing.x + containing.width - (content.x + content.width);
    let padding_top = content.y - containing.y;
    let padding_bottom = horizontal_in(style, content.width, 0.0, viewport).padding_bottom;
    let grid_is_containing = matches!(scheme(style), Scheme::Relative | Scheme::Absolute);
    let areas = grid_style::areas(style);
    for child in parent_node.children() {
        if scheme(styles.get(*child)) != Scheme::Absolute {
            continue;
        }
        let child_style = styles.get(*child);
        let fixed = child_style.is_some_and(|style| {
            style
                .get(PropertyId::Position)
                .trim()
                .eq_ignore_ascii_case("fixed")
        });
        let mut rect = ContentRect {
            x: content.x,
            y: content.y,
            width: content.width,
            height: Some(content_height),
        };
        let mut child_containing = containing;
        if grid_is_containing && !fixed {
            let col_start = child_style
                .map_or("auto", |style| style.get(PropertyId::GridColumnStart))
                .trim();
            let col_end = child_style
                .map_or("auto", |style| style.get(PropertyId::GridColumnEnd))
                .trim();
            let row_start = child_style
                .map_or("auto", |style| style.get(PropertyId::GridRowStart))
                .trim();
            let row_end = child_style
                .map_or("auto", |style| style.get(PropertyId::GridRowEnd))
                .trim();
            let (x0, x1) = if vertical_writing {
                let (pad_start, pad_end) = if block_right {
                    (padding_right, padding_left)
                } else {
                    (padding_left, padding_right)
                };
                area_axis(AreaAxis {
                    start_text: row_start,
                    end_text: row_end,
                    areas: &areas,
                    line_names: &row_lines,
                    row_axis: true,
                    positions: &row_positions,
                    sizes: &row_sizes,
                    origin: content.x,
                    extent: content.width,
                    pad_start,
                    pad_end,
                    reverse: block_right,
                    explicit: explicit_rows,
                })
            } else {
                let (pad_start, pad_end) = if rtl {
                    (padding_right, padding_left)
                } else {
                    (padding_left, padding_right)
                };
                area_axis(AreaAxis {
                    start_text: col_start,
                    end_text: col_end,
                    areas: &areas,
                    line_names: &column_lines,
                    row_axis: false,
                    positions: &column_positions,
                    sizes: &column_sizes,
                    origin: content.x,
                    extent: content.width,
                    pad_start,
                    pad_end,
                    reverse: rtl,
                    explicit: explicit_cols,
                })
            };
            let (y0, y1) = if vertical_writing {
                let (pad_start, pad_end) = if rtl {
                    (padding_bottom, padding_top)
                } else {
                    (padding_top, padding_bottom)
                };
                area_axis(AreaAxis {
                    start_text: col_start,
                    end_text: col_end,
                    areas: &areas,
                    line_names: &column_lines,
                    row_axis: false,
                    positions: &column_positions,
                    sizes: &column_sizes,
                    origin: content.y,
                    extent: content_height,
                    pad_start,
                    pad_end,
                    reverse: rtl,
                    explicit: explicit_cols,
                })
            } else {
                area_axis(AreaAxis {
                    start_text: row_start,
                    end_text: row_end,
                    areas: &areas,
                    line_names: &row_lines,
                    row_axis: true,
                    positions: &row_positions,
                    sizes: &row_sizes,
                    origin: content.y,
                    extent: content_height,
                    pad_start: padding_top,
                    pad_end: padding_bottom,
                    reverse: false,
                    explicit: explicit_rows,
                })
            };
            rect = ContentRect {
                x: x0,
                y: y0,
                width: (x1 - x0).max(0.0),
                height: Some((y1 - y0).max(0.0)),
            };
            child_containing = Containing {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                owner: containing.owner,
            };
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        layout_absolute(
            document,
            *child,
            styles,
            rect.y,
            rect,
            child_containing,
            flow,
        );
        let Some(block) = flow.boxes.get(start).copied() else {
            continue;
        };
        let offsets = offsets(child_style, child_containing.width, child_containing.height);
        let base = child_containing.width;
        let margin_left = margin_px(child_style, PropertyId::MarginLeft, base);
        let margin_right = margin_px(child_style, PropertyId::MarginRight, base);
        let margin_top = margin_px(child_style, PropertyId::MarginTop, base);
        let margin_bottom = margin_px(child_style, PropertyId::MarginBottom, base);
        let mut dx = 0.0;
        let mut dy = 0.0;
        let item_rtl = child_style.is_some_and(|style| {
            style
                .get(PropertyId::Direction)
                .trim()
                .eq_ignore_ascii_case("rtl")
        });
        let item_writing = child_style.map_or(String::new(), |style| {
            style
                .get(PropertyId::WritingMode)
                .trim()
                .to_ascii_lowercase()
        });
        let item_vertical = matches!(
            item_writing.as_str(),
            "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
        );
        let item_block_right =
            item_vertical && matches!(item_writing.as_str(), "vertical-rl" | "sideways-rl");
        if offsets.left.is_none() && offsets.right.is_none() {
            let (property, fallback) = if vertical_writing {
                (PropertyId::AlignSelf, align_items)
            } else {
                (PropertyId::JustifySelf, justify_items)
            };
            let (align, safe, start_low) = abspos_axis(
                child_style,
                property,
                fallback,
                false,
                Directions {
                    container_vertical: vertical_writing,
                    container_block_right: block_right,
                    container_rtl: rtl,
                    item_vertical,
                    item_block_right,
                    item_rtl,
                },
            );
            let margin_box = margin_left + block.width + margin_right;
            let target = aligned_axis_position(
                StaticRange {
                    spr0: rect.x,
                    spr1: rect.x + rect.width,
                    cb0: containing.x,
                    cb1: Some(containing.x + containing.width),
                },
                AxisAlignment {
                    align,
                    safe,
                    size: margin_box,
                    start_low,
                },
            );
            dx = target - (block.x - margin_left);
        }
        if offsets.top.is_none() && offsets.bottom.is_none() {
            let (property, fallback) = if vertical_writing {
                (PropertyId::JustifySelf, justify_items)
            } else {
                (PropertyId::AlignSelf, align_items)
            };
            let (align, safe, start_low) = abspos_axis(
                child_style,
                property,
                fallback,
                true,
                Directions {
                    container_vertical: vertical_writing,
                    container_block_right: block_right,
                    container_rtl: rtl,
                    item_vertical,
                    item_block_right,
                    item_rtl,
                },
            );
            let spr_height = rect.height.unwrap_or(content_height);
            let margin_box = margin_top + block.height + margin_bottom;
            let target = aligned_axis_position(
                StaticRange {
                    spr0: rect.y,
                    spr1: rect.y + spr_height,
                    cb0: containing.y,
                    cb1: containing.height.map(|height| containing.y + height),
                },
                AxisAlignment {
                    align,
                    safe,
                    size: margin_box,
                    start_low,
                },
            );
            dy = target - (block.y - margin_top);
        }
        if dx != 0.0 || dy != 0.0 {
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
    }
    if vertical_writing {
        total_columns
    } else {
        total_height
    }
}

/// Returns the baseline of one grid item, relative to the top of its border box.
fn item_baseline_in_box(flow: &Flow<'_>, item: &ItemBox, box_top: f32, last: bool) -> f32 {
    let runs = &flow.runs[item.run_start..item.run_end];
    let found = if last {
        runs.iter()
            .rev()
            .find(|run| run.height > 0.0 && run.width > 0.0)
    } else {
        runs.iter().find(|run| run.height > 0.0 && run.width > 0.0)
    };
    if let Some(run) = found {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    flow.boxes.get(item.start).map_or(0.0, |block| block.height)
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
/// The track sizes, maps and gaps of one grid container.
#[derive(Clone, Copy)]
struct TrackAxes<'a> {
    /// Sizes of the column tracks.
    columns: &'a [f32],
    /// Sizes of the row tracks.
    rows: &'a [f32],
    /// Map of an old column index to its new index.
    col_map: &'a [usize],
    /// Map of an old row index to its new index.
    row_map: &'a [usize],
    /// Gap between adjacent columns.
    column_gap: f32,
    /// Gap between adjacent rows.
    row_gap: f32,
}

/// The writing mode and alignment of one grid container.
#[derive(Clone, Copy)]
struct GridOptions {
    /// True when the container uses a vertical writing mode.
    vertical_writing: bool,
    /// True when the items are placed in column lanes.
    column_lanes: bool,
    /// Alignment of the items along the inline axis.
    align_items: grid_style::Alignment,
    /// Alignment of the items along the block axis.
    justify_items: grid_style::Alignment,
}

/// The inputs of one stretched relayout pass.
struct Stretch<'a, 'b> {
    /// The document whose nodes are laid out.
    document: &'a Document,
    /// The style of the grid container, when it has one.
    container_style: Option<&'a ComputedStyle<'b>>,
    /// Computed styles of the page nodes.
    styles: &'a ComputedStyles<'b>,
    /// The box that owns the containing block.
    containing: Containing,
    /// The content box of the grid container.
    content: ContentRect,
    /// The column and row tracks of the grid.
    axes: TrackAxes<'a>,
    /// The writing mode and alignment of the container.
    options: GridOptions,
}

/// Re-lays out every auto-height flex or grid item that the grid stretches to
/// its cell, with that cell height now definite.
///
/// The item is laid out at its temporary origin like the first pass, appended
/// to the flow, and then the whole item subtree is spliced into the old place
/// so paint order and the item ranges stay right.
fn relayout_stretched(stretch: &Stretch<'_, '_>, flow: &mut Flow<'_>, boxes: &mut [ItemBox]) {
    let Stretch {
        document,
        container_style,
        styles,
        containing,
        content,
        axes,
        options,
    } = *stretch;
    let TrackAxes {
        columns: column_sizes,
        rows: row_sizes,
        col_map,
        row_map,
        column_gap,
        row_gap,
    } = axes;
    let GridOptions {
        vertical_writing,
        column_lanes,
        align_items,
        justify_items,
    } = options;
    // Each replacement holds the new box, run and rule ranges of one item.
    let mut replacements: Vec<Option<[(usize, usize); 3]>> = vec![None; boxes.len()];
    let mut changed = false;
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let child_style = styles.get(placed.node);
        if !crate::flex::is_flex(child_style) {
            continue;
        }
        let cell_col = mapped(col_map, placed.col);
        let cell_row = mapped(row_map, placed.row);
        let (cell_width, cell_height) = if vertical_writing {
            (
                span_size(row_sizes, cell_row, placed.row_span, row_gap),
                span_size(column_sizes, cell_col, placed.col_span, column_gap),
            )
        } else {
            (
                span_size(column_sizes, cell_col, placed.col_span, column_gap),
                span_size(row_sizes, cell_row, placed.row_span, row_gap),
            )
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let logical_height = if vertical_writing {
            grid_style::justify_self(child_style, justify_items)
        } else {
            grid_style::align_self(child_style, align_items)
        };
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let box_height = block.height;
        if logical_height.align != Align::Stretch
            || (column_lanes && !stacking_stretches(child_style, container_style))
            || !height_auto
            || !(clips(child_style)
                || crate::aspect::read(child_style).is_some()
                || cell_height - margin_top - margin_bottom > box_height)
        {
            continue;
        }
        let target = (cell_height - margin_top - margin_bottom).max(0.0);
        if (target - box_height).abs() <= 0.01 {
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let rule_start = flow.rules.len();
        let parent_rect = ContentRect {
            x: content.x,
            y: content.y,
            width: item.layout_width,
            height: None,
        };
        layout_block_bounded(
            document,
            placed.node,
            styles,
            BlockPlace {
                border_top: content.y,
                parent: parent_rect,
                containing,
            },
            BlockSize {
                width: None,
                height: Some(target),
            },
            flow,
        );
        replacements[index] = Some([
            (start, flow.boxes.len()),
            (run_start, flow.runs.len()),
            (rule_start, flow.rules.len()),
        ]);
        changed = true;
    }
    if !changed {
        return;
    }
    let Some(first) = boxes.first() else {
        return;
    };
    let prefix_boxes = first.start;
    let prefix_runs = first.run_start;
    let prefix_rules = first.rule_start;
    let old_boxes = std::mem::take(flow.boxes);
    let old_runs = std::mem::take(flow.runs);
    let old_rules = std::mem::take(flow.rules);
    let mut new_boxes = Vec::with_capacity(old_boxes.len());
    let mut new_runs = Vec::with_capacity(old_runs.len());
    let mut new_rules = Vec::with_capacity(old_rules.len());
    new_boxes.extend_from_slice(&old_boxes[..prefix_boxes]);
    new_runs.extend_from_slice(&old_runs[..prefix_runs]);
    new_rules.extend_from_slice(&old_rules[..prefix_rules]);
    for (index, item) in boxes.iter_mut().enumerate() {
        let (boxes_range, runs_range, rules_range) = match replacements[index] {
            Some([box_range, run_range, rule_range]) => (box_range, run_range, rule_range),
            None => (
                (item.start, item.end),
                (item.run_start, item.run_end),
                (item.rule_start, item.rule_end),
            ),
        };
        item.start = new_boxes.len();
        new_boxes.extend_from_slice(&old_boxes[boxes_range.0..boxes_range.1]);
        item.end = new_boxes.len();
        item.run_start = new_runs.len();
        new_runs.extend_from_slice(&old_runs[runs_range.0..runs_range.1]);
        item.run_end = new_runs.len();
        item.rule_start = new_rules.len();
        new_rules.extend_from_slice(&old_rules[rules_range.0..rules_range.1]);
        item.rule_end = new_rules.len();
    }
    *flow.boxes = new_boxes;
    *flow.runs = new_runs;
    *flow.rules = new_rules;
}

/// Reports whether a column-lanes item stretches along the stacking axis.
///
/// The default `normal` alignment behaves as `start` there, so only an
/// explicit `stretch` on the item or the container stretches the box.
fn stacking_stretches(
    item: Option<&ComputedStyle<'_>>,
    container: Option<&ComputedStyle<'_>>,
) -> bool {
    let word = |text: &str| {
        text.split_whitespace()
            .last()
            .is_some_and(|last| last.eq_ignore_ascii_case("stretch"))
    };
    let own = item.map_or("", |style| style.get(PropertyId::AlignSelf));
    let own = own.trim();
    if !own.is_empty() && !own.eq_ignore_ascii_case("auto") {
        return word(own);
    }
    word(container.map_or("", |style| style.get(PropertyId::AlignItems)))
}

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

/// Shares `free` space equally between the `open` tracks, up to each cap.
fn share_free(open: &[usize], caps: &[Option<f32>], sizes: &mut [f32], free: f32) -> f32 {
    let mut remaining = free.max(0.0);
    for _ in 0..64 {
        let live: Vec<usize> = open
            .iter()
            .copied()
            .filter(|index| caps[*index].is_none_or(|cap| sizes[*index] < cap - 0.001))
            .collect();
        if live.is_empty() || remaining <= 0.001 {
            break;
        }
        let share = remaining / live.len() as f32;
        let mut added = 0.0;
        for index in live {
            let cap = caps[index].map_or(share, |cap| (cap - sizes[index]).max(0.0));
            let delta = share.min(cap);
            sizes[index] += delta;
            added += delta;
        }
        if added <= 0.001 {
            break;
        }
        remaining -= added;
    }
    remaining
}

/// Sizes the columns of the grid and returns their used widths.
fn size_columns(
    tracks: &[Track],
    available: f32,
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
    definite: bool,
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
    let mut limits: Vec<Option<f32>> = sizes.iter().map(|size| Some(*size)).collect();
    // An `auto` track takes the minimum contribution of the single-span items
    // as its base size, and their maximum contribution as its growth limit.
    for &(col, span, min, max) in intrinsics {
        if span != 1 {
            continue;
        }
        let Some(track) = tracks.get(col) else {
            continue;
        };
        if matches!(track, Track::Auto { .. }) {
            sizes[col] = sizes[col].max(min);
            let limit = limits[col].unwrap_or(sizes[col]);
            limits[col] = Some(limit.max(max).max(sizes[col]));
        }
    }
    // An item spanning several tracks adds its deficit to the auto tracks of
    // its span, first for its minimum and then for its maximum contribution.
    for &(col, span, min, max) in intrinsics {
        if span <= 1 {
            continue;
        }
        let autos: Vec<usize> = (col..(col + span).min(tracks.len()))
            .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
            .collect();
        if autos.is_empty() {
            continue;
        }
        let current = span_size(&sizes, col, span, gap);
        if min > current {
            let share = (min - current) / autos.len() as f32;
            for &index in &autos {
                sizes[index] += share;
            }
        }
        let current_limit: f32 = (col..(col + span).min(tracks.len()))
            .map(|index| limits[index].unwrap_or(sizes[index]))
            .sum::<f32>()
            + gap * (span.saturating_sub(1)) as f32;
        if max > current_limit {
            let share = (max - current_limit) / autos.len() as f32;
            for &index in &autos {
                let limit = limits[index].unwrap_or(sizes[index]);
                limits[index] = Some(limit + share);
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if !definite {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]);
            }
        }
    }
    let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
    if definite {
        let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
    }
    let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
    let total_fr: f32 = tracks
        .iter()
        .map(|track| match *track {
            Track::Flex { fr, .. } => fr,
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
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        let caps: Vec<Option<f32>> = tracks
            .iter()
            .map(|track| match track {
                Track::Auto { max, .. } => *max,
                _ => Some(f32::NEG_INFINITY),
            })
            .collect();
        share_free(&autos, &caps, &mut sizes, free);
    }
    sizes
}

/// Sizes the rows of the grid and returns their used heights.
fn size_rows(
    tracks: &[Track],
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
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
    let mut limits: Vec<Option<f32>> = tracks
        .iter()
        .zip(sizes.iter())
        .map(|(track, size)| match track {
            Track::Auto { max, .. } => Some(max.map_or(*size, |cap| cap.max(*size))),
            _ => Some(*size),
        })
        .collect();
    // Content tracks take the minimum contribution of their items, and the
    // auto tracks record the maximum contribution as their growth limit.
    for &(row, span, min, _max) in intrinsics {
        if span == 0 {
            continue;
        }
        let current = span_size(&sizes, row, span, gap);
        if min <= current {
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
        let share = (min - current) / content_tracks.len() as f32;
        for index in content_tracks {
            sizes[index] += share;
        }
    }
    for &(row, span, _min, max) in intrinsics {
        if span == 0 {
            continue;
        }
        let autos: Vec<usize> = (row..(row + span).min(tracks.len()))
            .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
            .collect();
        if autos.is_empty() {
            continue;
        }
        let current_limit: f32 = (row..(row + span).min(tracks.len()))
            .map(|index| limits[index].unwrap_or(sizes[index]))
            .sum::<f32>()
            + gap * (span.saturating_sub(1)) as f32;
        if max > current_limit {
            let share = (max - current_limit) / autos.len() as f32;
            for index in autos {
                let limit = limits[index].unwrap_or(sizes[index]);
                limits[index] = Some(limit + share);
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if definite.is_none() {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. } | Track::Flex { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]).max(sizes[index]);
            }
        }
    }
    if let Some(height) = definite {
        let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let total_fr: f32 = tracks
            .iter()
            .map(|track| match *track {
                Track::Flex { fr, .. } => fr,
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
            let caps: Vec<Option<f32>> = tracks
                .iter()
                .map(|track| match track {
                    Track::Auto { max, .. } => *max,
                    _ => Some(f32::NEG_INFINITY),
                })
                .collect();
            share_free(&autos, &caps, &mut sizes, free);
        }
    }
    sizes
}

/// Computes the physical start position of every track from the content
/// alignment. `reverse` means the axis starts on its high physical side.
fn oriented_positions(
    sizes: &[f32],
    gap: f32,
    origin: f32,
    available: f32,
    align: ContentAlign,
    reverse: bool,
) -> Vec<f32> {
    let free = (available - span_total(sizes, gap)).max(0.0);
    let (start, extra) = grid_style::share(align, free, sizes.len());
    let mut positions = Vec::with_capacity(sizes.len());
    let mut cursor = start;
    for size in sizes {
        let position = if reverse {
            origin + available - cursor - size
        } else {
            origin + cursor
        };
        positions.push(position);
        cursor += size + gap + extra;
    }
    positions
}

/// Returns the minimum and maximum outer width contributions of one item.
///
/// A percentage width or `max-width` is cyclic against an automatic track and
/// counts as `auto` here; a percentage `min-width` supplies no base minimum,
/// while an `auto` minimum measures the content.
fn intrinsic_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> (f32, f32) {
    let style = styles.get(node);
    let metrics = horizontal(style, available, 0.0);
    let edges = metrics.horizontal_edges();
    let margins = margin_px(style, PropertyId::MarginLeft, available)
        + margin_px(style, PropertyId::MarginRight, available);
    let minimum_content = text::min_content_width(document, styles, node, available, fonts);
    let maximum_content = text::max_content_width(document, styles, node, available, fonts);
    let max_decl = length(style, PropertyId::Width);
    let content_max = match max_decl {
        Some(Length::Auto) | None | Some(Length::Percent(_)) => maximum_content,
        Some(Length::Calc { px, percent }) if percent != 0.0 => {
            (maximum_content + px.max(0.0)).max(0.0)
        }
        Some(declared) => declared
            .resolve(available)
            .map_or(maximum_content, |value| value.max(0.0)),
    };
    let content_max = match length(style, PropertyId::MaxWidth) {
        Some(Length::Percent(_)) | Some(Length::Auto) | None => content_max,
        Some(Length::Calc { percent, .. }) if percent != 0.0 => maximum_content.max(content_max),
        Some(declared) => declared
            .resolve(available)
            .map_or(content_max, |value| content_max.min(value.max(0.0))),
    };
    let min_content = match length(style, PropertyId::MinWidth) {
        Some(Length::Auto) | None => minimum_content,
        Some(Length::Percent(_)) => 0.0,
        Some(Length::Calc { px, percent }) if percent != 0.0 => px.max(0.0),
        Some(declared) => declared
            .resolve(available)
            .map_or(minimum_content, |value| value.max(0.0)),
    };
    let min = (min_content.min(content_max) + edges + margins).max(0.0);
    let max = (content_max + edges + margins).max(0.0);
    (min, max.max(min))
}

/// Returns the minimum and maximum outer height contributions of one item.
///
/// The used height of the laid-out item gives its automatic minimum and its
/// maximum contribution. A percentage `min-height` replaces the automatic
/// minimum with zero, as an automatic track sees it.
fn height_contributions(
    style: Option<&ComputedStyle<'_>>,
    box_height: f32,
    base: f32,
) -> (f32, f32) {
    let margins = vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base);
    let metrics = horizontal(style, base, 0.0);
    let edges = metrics.vertical_edges();
    let minimum = match length(style, PropertyId::MinHeight) {
        Some(Length::Percent(_)) => edges,
        Some(Length::Calc { px, percent }) if percent != 0.0 => (px.max(0.0) + edges).max(edges),
        _ => box_height,
    };
    let max = box_height.max(0.0);
    let min = minimum.max(0.0);
    ((min + margins).max(0.0), (max + margins).max(min + margins))
}

/// Resolves one axis of an item's placement, with area names.
fn axis_from(
    style: Option<&ComputedStyle<'_>>,
    start_property: PropertyId,
    end_property: PropertyId,
    explicit: usize,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    line_names: &[Vec<String>],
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
    if !start_text.eq_ignore_ascii_case("auto") && start_text.eq_ignore_ascii_case(end_text) {
        let start_name = format!("{start_text}-start");
        let end_name = format!("{end_text}-end");
        let start = named_line(&start_name, areas, line_names, false, row_axis);
        let end = named_line(&end_name, areas, line_names, true, row_axis);
        if !matches!(start, grid_style::Line::Auto) || !matches!(end, grid_style::Line::Auto) {
            return placement::resolve(start, end, explicit);
        }
    }
    let start = named_line(start_text, areas, line_names, false, row_axis);
    let end = named_line(end_text, areas, line_names, true, row_axis);
    placement::resolve(start, end, explicit)
}

/// The grid area axis whose physical range is computed.
struct AreaAxis<'a> {
    /// The `grid-*-start` value of the area.
    start_text: &'a str,
    /// The `grid-*-end` value of the area.
    end_text: &'a str,
    /// The named areas of the container.
    areas: &'a std::collections::HashMap<String, grid_style::Area>,
    /// The line names of the axis.
    line_names: &'a [Vec<String>],
    /// True for the row axis.
    row_axis: bool,
    /// Physical starts of the tracks.
    positions: &'a [f32],
    /// Sizes of the tracks.
    sizes: &'a [f32],
    /// Physical start of the grid container.
    origin: f32,
    /// Physical extent of the grid container.
    extent: f32,
    /// Padding on the start side of the axis.
    pad_start: f32,
    /// Padding on the end side of the axis.
    pad_end: f32,
    /// True when the axis starts on its high physical side.
    reverse: bool,
    /// Number of explicit tracks on the axis.
    explicit: usize,
}

/// Returns the physical range of one axis of a grid area used as the
/// containing block of an absolutely positioned child.
///
/// An `auto` line sits on the padding edge of the grid container, and a line
/// outside the explicit grid clamps to that edge. `reverse` means the axis
/// starts on its high physical side; `positions` are the physical starts of
/// the tracks.
fn area_axis(axis: AreaAxis<'_>) -> (f32, f32) {
    let AreaAxis {
        start_text,
        end_text,
        areas,
        line_names,
        row_axis,
        positions,
        sizes,
        origin,
        extent,
        pad_start,
        pad_end,
        reverse,
        explicit,
    } = axis;
    #[derive(Clone, Copy)]
    enum Place {
        Auto,
        Line(i32),
        Span(i32),
    }
    let place = |text: &str, end: bool| -> Place {
        match named_line(text, areas, line_names, end, row_axis) {
            grid_style::Line::Auto => Place::Auto,
            grid_style::Line::Number(number) if number > 0 => Place::Line(number),
            grid_style::Line::Number(number) => Place::Line(explicit as i32 + 2 + number),
            grid_style::Line::Span(count) => Place::Span(count.max(1) as i32),
        }
    };
    let start = place(start_text, false);
    let end = place(end_text, true);
    let tracks: Vec<(f32, f32)> = positions
        .iter()
        .zip(sizes.iter())
        .map(|(&position, &size)| {
            let offset = if reverse {
                origin + extent - (position + size)
            } else {
                position - origin
            };
            (offset, offset + size)
        })
        .collect();
    let count = tracks.len() as i32;
    let line_start = |line: i32| -> f32 {
        if line <= 0 {
            -pad_start
        } else if line <= count {
            tracks[(line - 1) as usize].0
        } else if line == count + 1 {
            tracks.last().map_or(0.0, |track| track.1)
        } else {
            extent + pad_end
        }
    };
    let line_end = |line: i32| -> f32 {
        if line <= 0 {
            -pad_start
        } else if line == 1 {
            tracks.first().map_or(0.0, |track| track.0)
        } else if line <= count + 1 {
            tracks[(line - 2) as usize].1
        } else {
            extent + pad_end
        }
    };
    let (begin, finish) = match (start, end) {
        (Place::Auto, Place::Auto) => (-pad_start, extent + pad_end),
        (Place::Auto, Place::Line(line)) => (-pad_start, line_end(line)),
        (Place::Auto, Place::Span(span)) => (-pad_start, line_end(1 + span)),
        (Place::Line(line), Place::Auto) => (line_start(line), extent + pad_end),
        (Place::Span(span), Place::Auto) => (line_start(1), line_end(1 + span)),
        (Place::Line(a), Place::Line(b)) if a <= b => (line_start(a), line_end(b)),
        (Place::Line(a), Place::Line(b)) => (line_start(b), line_end(a)),
        (Place::Line(line), Place::Span(span)) => (line_start(line), line_end(line + span)),
        (Place::Span(span), Place::Line(line)) => (line_start(line - span), line_end(line)),
        (Place::Span(a), Place::Span(b)) => (line_start(1), line_end(1 + a.max(b))),
    };
    if reverse {
        let base = origin + extent;
        (base - finish, base - begin)
    } else {
        (origin + begin, origin + finish)
    }
}

/// Reads one placement line, resolving an area name to its edge line.
fn named_line(
    text: &str,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    line_names: &[Vec<String>],
    end: bool,
    row_axis: bool,
) -> grid_style::Line {
    let trimmed = text.trim();
    if let Some(area) = areas.get(trimmed) {
        let line = if row_axis { area.row } else { area.col };
        let span = if row_axis {
            area.row_span
        } else {
            area.col_span
        };
        let number = if end { line + span + 1 } else { line + 1 };
        return grid_style::Line::Number(number as i32);
    }
    // A named grid area also creates `<area>-start` and `<area>-end` lines.
    for (suffix, is_end) in [("-start", false), ("-end", true)] {
        if let Some(base) = trimmed.strip_suffix(suffix) {
            if let Some(area) = areas.get(base) {
                let line = if row_axis { area.row } else { area.col };
                let span = if row_axis {
                    area.row_span
                } else {
                    area.col_span
                };
                let number = if is_end { line + span + 1 } else { line + 1 };
                return grid_style::Line::Number(number as i32);
            }
        }
    }
    let mut name: Option<&str> = None;
    let mut number: Option<i32> = None;
    let mut span = false;
    for word in trimmed.split_whitespace() {
        if word.eq_ignore_ascii_case("span") {
            span = true;
        } else if let Ok(value) = word.parse::<i32>() {
            if value != 0 {
                number = Some(value);
            }
        } else if name.is_none() && !word.eq_ignore_ascii_case("auto") {
            name = Some(word);
        }
    }
    if let Some(name) = name {
        let matches: Vec<i32> = line_names
            .iter()
            .enumerate()
            .filter(|(_, names)| {
                names
                    .iter()
                    .any(|candidate| candidate.eq_ignore_ascii_case(name))
            })
            .map(|(index, _)| index as i32 + 1)
            .collect();
        if let Some(found) = resolve_named(&matches, number.unwrap_or(1)) {
            if span {
                return grid_style::Line::Span((number.unwrap_or(1)).unsigned_abs().max(1));
            }
            return grid_style::Line::Number(found);
        }
        if span {
            return grid_style::Line::Span((number.unwrap_or(1)).unsigned_abs().max(1));
        }
        return grid_style::Line::Auto;
    }
    grid_style::line_text(text)
}

/// Selects the nth line of one name, counting from the end for a negative
/// number.
fn resolve_named(matches: &[i32], number: i32) -> Option<i32> {
    if number > 0 {
        matches.get((number - 1) as usize).copied()
    } else {
        let back = (-number) as usize;
        matches
            .len()
            .checked_sub(back)
            .and_then(|index| matches.get(index).copied())
    }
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

/// The writing modes and directions of a grid container and its item.
#[derive(Clone, Copy)]
struct Directions {
    /// True when the container uses a vertical writing mode.
    container_vertical: bool,
    /// True when the container block axis starts on its right side.
    container_block_right: bool,
    /// True when the container runs right to left.
    container_rtl: bool,
    /// True when the item uses a vertical writing mode.
    item_vertical: bool,
    /// True when the item block axis starts on its right side.
    item_block_right: bool,
    /// True when the item runs right to left.
    item_rtl: bool,
}

/// Reads the alignment of an absolutely positioned box on one physical axis.
///
/// Returns the logical alignment along the axis, its `safe` flag and whether
/// the axis starts on its low physical side. `axis_vertical` says whether the
/// physical axis is the vertical one; the property tells which logical axis it
/// belongs to.
fn abspos_axis(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    fallback: grid_style::Alignment,
    axis_vertical: bool,
    directions: Directions,
) -> (Align, bool, bool) {
    let Directions {
        container_vertical,
        container_block_right,
        container_rtl,
        item_vertical,
        item_block_right,
        item_rtl,
    } = directions;
    let inline_axis = property == PropertyId::JustifySelf;
    let horizontal_axis = !axis_vertical;
    let start_low = if inline_axis {
        !container_rtl
    } else if horizontal_axis {
        !container_block_right
    } else {
        true
    };
    let item_start_low = if horizontal_axis {
        if item_vertical {
            !item_block_right
        } else {
            !item_rtl
        }
    } else if item_vertical {
        !item_rtl
    } else {
        true
    };
    let text = style.map_or("", |style| style.get(property));
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    let mut safe = false;
    let mut value_words: Vec<&str> = Vec::new();
    if first.eq_ignore_ascii_case("safe") {
        safe = true;
        value_words.extend(words);
    } else if first.eq_ignore_ascii_case("unsafe") {
        value_words.extend(words);
    } else {
        value_words.push(first);
        value_words.extend(words);
    }
    let value = value_words.join(" ");
    let side = |low: bool| if low { Align::Start } else { Align::End };
    let align = if value.is_empty() || value.eq_ignore_ascii_case("auto") {
        safe = fallback.safe;
        if matches!(
            fallback.align,
            Align::Stretch | Align::Baseline | Align::LastBaseline
        ) {
            Align::Start
        } else {
            fallback.align
        }
    } else if value.eq_ignore_ascii_case("center") {
        Align::Center
    } else if value.eq_ignore_ascii_case("normal")
        || value.eq_ignore_ascii_case("stretch")
        || value.eq_ignore_ascii_case("start")
        || value.eq_ignore_ascii_case("flex-start")
        || value.eq_ignore_ascii_case("baseline")
        || value.eq_ignore_ascii_case("first baseline")
    {
        Align::Start
    } else if value.eq_ignore_ascii_case("end")
        || value.eq_ignore_ascii_case("flex-end")
        || value.eq_ignore_ascii_case("last baseline")
    {
        Align::End
    } else if value.eq_ignore_ascii_case("self-start") {
        side(item_start_low == start_low)
    } else if value.eq_ignore_ascii_case("self-end") {
        side(item_start_low != start_low)
    } else if value.eq_ignore_ascii_case("left") {
        if !inline_axis || container_vertical {
            Align::Start
        } else {
            side(start_low)
        }
    } else if value.eq_ignore_ascii_case("right") {
        if !inline_axis {
            Align::Start
        } else if container_vertical {
            Align::End
        } else {
            side(!start_low)
        }
    } else {
        Align::Start
    };
    (align, safe, start_low)
}

/// The static-position and containing ranges of one aligned axis.
#[derive(Clone, Copy)]
struct StaticRange {
    /// Start of the static-position rectangle.
    spr0: f32,
    /// End of the static-position rectangle.
    spr1: f32,
    /// Start of the containing block along the axis.
    cb0: f32,
    /// End of the containing block along the axis, when definite.
    cb1: Option<f32>,
}

/// How an absolutely positioned box aligns in its static-position rectangle.
#[derive(Clone, Copy)]
struct AxisAlignment {
    /// The alignment value.
    align: Align,
    /// True when the alignment is `safe`.
    safe: bool,
    /// Size of the box margin box along the axis.
    size: f32,
    /// True when the axis starts on its low physical side.
    start_low: bool,
}

/// Computes the physical margin-box start of a statically aligned box.
///
/// The static-position rectangle `[spr0, spr1]` and the original containing
/// block `[cb0, cb1]` first give an inset-modified containing block, as CSS
/// Position §3.5.1 does; the box then aligns inside it. A `safe` box that
/// overflows that rectangle falls back to its start edge.
fn aligned_axis_position(range: StaticRange, alignment: AxisAlignment) -> f32 {
    let StaticRange {
        spr0,
        spr1,
        cb0,
        cb1,
    } = range;
    let AxisAlignment {
        align,
        safe,
        size,
        start_low,
    } = alignment;
    let spr_size = (spr1 - spr0).max(0.0);
    let place = |free: f32| -> f32 {
        let offset = match align {
            Align::Center => free / 2.0,
            Align::End => free,
            Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => 0.0,
        };
        if start_low {
            spr0 + offset
        } else {
            spr1 - offset - size
        }
    };
    let Some(cb1) = cb1 else {
        if safe && size > spr_size + 0.001 {
            return if start_low { spr0 } else { spr1 - size };
        }
        return place(spr_size - size);
    };
    let cb_size = (cb1 - cb0).max(0.0);
    let (spr_u0, spr_u1) = if start_low {
        (spr0 - cb0, spr1 - cb0)
    } else {
        (cb1 - spr1, cb1 - spr0)
    };
    let center = (spr_u0 + spr_u1) / 2.0;
    let (imcb0, imcb1) = match align {
        Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => (spr_u0, cb_size),
        Align::End => (0.0, spr_u1),
        Align::Center => {
            let start_distance = center.abs();
            let end_distance = (cb_size - center).abs();
            if start_distance <= end_distance {
                (0.0, 2.0 * start_distance)
            } else {
                (cb_size - 2.0 * end_distance, cb_size)
            }
        }
    };
    let imcb_size = (imcb1 - imcb0).max(0.0);
    let target = if safe && size > imcb_size + 0.001 {
        imcb0
    } else {
        match align {
            Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => imcb0,
            Align::End => imcb1 - size,
            Align::Center => (imcb0 + imcb1) / 2.0 - size / 2.0,
        }
    };
    if start_low {
        cb0 + target
    } else {
        cb1 - target - size
    }
}
