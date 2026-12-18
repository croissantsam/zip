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

mod abspos;
mod area;
mod items;
mod lanes;
mod place;
mod placement;
mod plan;
mod setup;
mod sizing;
mod static_pos;
mod stretch;
mod tracks;

use crate::grid_style::{self, ContentAlign};
use crate::*;
use plan::GridPlan;
use stretch::{Stretch, relayout_stretched};
use tracks::{GridOptions, TrackAxes, oriented_positions};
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

/// Lays out the grid children of one node and returns the used content height.
pub(crate) fn layout_grid(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    if document.node(parent).is_none() {
        return 0.0;
    }
    let style = styles.get(parent);
    let setup = setup::setup(style, content);
    let requests = items::collect_requests(
        document,
        parent,
        styles,
        style,
        setup.explicit_rows,
        setup.explicit_cols,
        &setup.row_lines,
        &setup.column_lines,
    );
    let plan = plan::plan(
        document, styles, content, style, flow.fonts, setup, &requests,
    );
    let GridPlan {
        grid,
        mut col_map,
        mut row_map,
        mut column_sizes,
        provisional_rows,
        column_lines,
        row_lines,
        explicit_cols,
        explicit_rows,
        column_lanes,
        row_lanes,
        vertical_writing,
        block_right,
        rtl,
        column_gap,
        row_gap,
        track_block,
        inline_size,
        inline_definite,
        justify_items,
        align_items,
        justify_content,
        align_content,
        rows,
        columns,
    } = plan;
    let mut grid = grid;
    let viewport = Some(flow.viewport);
    let mut boxes = items::layout_items(
        document,
        styles,
        flow,
        &grid,
        &col_map,
        &row_map,
        &column_sizes,
        &provisional_rows,
        column_gap,
        row_gap,
        vertical_writing,
        align_items,
        justify_items,
        content,
        containing,
    );
    if vertical_writing {
        column_sizes = lanes::column_sizes_for_vertical(
            styles,
            flow,
            &boxes,
            &col_map,
            &row_map,
            &provisional_rows,
            row_gap,
            &columns,
            inline_size,
            column_gap,
            inline_definite,
            justify_content,
        );
    }
    let lane_rows = if column_lanes {
        lanes::stack_column_lanes(
            styles,
            flow,
            content,
            &mut grid,
            &mut boxes,
            &requests,
            &column_sizes,
            columns.len(),
            column_gap,
            row_gap,
            &mut row_map,
        )
    } else {
        None
    };
    let row_intrinsics = if !vertical_writing && !column_lanes {
        lanes::row_intrinsics(
            styles,
            flow,
            &boxes,
            &col_map,
            &row_map,
            &column_sizes,
            column_gap,
        )
    } else {
        Vec::new()
    };
    let row_sizes = if let Some((ref heights, _, _)) = lane_rows {
        heights.clone()
    } else {
        sizing::size_rows(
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
        tracks::span_total(&row_sizes, row_gap)
    };
    let mut total_columns = tracks::span_total(&column_sizes, column_gap);
    let mut row_lane_columns: Option<(Vec<f32>, Vec<f32>)> = None;
    if row_lanes {
        let (total, lanes_columns) = lanes::stack_row_lanes(
            styles,
            flow,
            content,
            &mut grid,
            &mut boxes,
            &requests,
            column_gap,
            &mut col_map,
            &mut row_map,
            &mut column_sizes,
            rows.len(),
            explicit_rows,
        );
        total_columns = total;
        row_lane_columns = lanes_columns;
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

    let baseline_offsets = place::baseline_offsets(
        styles,
        flow,
        &boxes,
        &row_positions,
        &row_sizes,
        &column_sizes,
        &col_map,
        &row_map,
        column_gap,
        vertical_writing,
        align_items,
        content,
    );
    place::place_items(
        document,
        styles,
        style,
        flow,
        &boxes,
        &column_sizes,
        &row_sizes,
        &col_map,
        &row_map,
        column_gap,
        row_gap,
        &column_positions,
        &row_positions,
        vertical_writing,
        block_right,
        rtl,
        column_lanes,
        align_items,
        justify_items,
        &baseline_offsets,
        content,
        viewport,
    );
    abspos::place_absolute_children(
        document,
        parent,
        styles,
        style,
        content,
        containing,
        flow,
        &column_sizes,
        &row_sizes,
        &column_positions,
        &row_positions,
        &column_lines,
        &row_lines,
        explicit_cols,
        explicit_rows,
        vertical_writing,
        block_right,
        rtl,
        align_items,
        justify_items,
        total_columns,
        total_height,
    );
    if vertical_writing {
        total_columns
    } else {
        total_height
    }
}
