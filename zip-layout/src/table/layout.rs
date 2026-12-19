//! Placing the parts of a table box.
//!
//! The pass sizes the columns, measures the height every cell needs at its
//! column width, then emits the parts in paint order. A measurement lays the
//! cell out in the flow and takes the boxes and runs back, so a cell appears
//! in the page once, at its final size and place.

use super::model::{self, Cell, Model};
use super::{align_offset, cell_outer, column_widths};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Lays out one table box and returns its used content height.
pub(super) fn run(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    model: &Model,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let table_style = styles.get(parent);
    let (space_h, space_v) = model::spacing(table_style, content.width);
    let mut y = content.y;
    for caption in &model.captions {
        if !caption.bottom {
            y += caption_box(document, styles, caption.node, content, containing, y, flow);
        }
    }
    // A floated or positioned child of a table box is out of the table model:
    // CSS 9.7 blockifies it, so it lays out as a block box of its own.
    let mut floats = float::Floats::new();
    out_of_flow(
        document,
        styles,
        parent,
        y,
        content,
        containing,
        &mut floats,
        flow,
    );
    for (node, _, _) in &model.groups {
        out_of_flow(
            document,
            styles,
            *node,
            y,
            content,
            containing,
            &mut floats,
            flow,
        );
    }
    for row in &model.rows {
        if let Some(node) = row.node {
            out_of_flow(
                document,
                styles,
                node,
                y,
                content,
                containing,
                &mut floats,
                flow,
            );
        }
    }
    let cols = model.cols;
    let rows_count = model.rows.len();
    if cols != 0 && rows_count != 0 {
        let widths = column_widths(
            document,
            styles,
            model,
            content.width,
            space_h,
            table_style,
            flow.fonts,
        );
        let mut xs = Vec::with_capacity(cols);
        let mut cursor = content.x + space_h;
        for width in &widths {
            xs.push(cursor);
            cursor += width + space_h;
        }
        let rows_top = y + space_v;
        let mut row_ys = Vec::with_capacity(rows_count);
        let mut row_heights = Vec::with_capacity(rows_count);
        let mut naturals: Vec<Vec<f32>> = Vec::with_capacity(rows_count);
        let mut cursor_y = rows_top;
        for row in &model.rows {
            let mut height = 0.0f32;
            let mut natural = Vec::with_capacity(row.cells.len());
            for cell in &row.cells {
                let outer = cell_outer(&widths, cell, space_h);
                let x = xs.get(cell.col).copied().unwrap_or(content.x);
                let measured =
                    measure_cell(document, styles, cell, x, cursor_y, outer, containing, flow);
                height = height.max(measured);
                natural.push(measured);
            }
            if let Some(node) = row.node {
                let row_style = styles.get(node);
                if let Some(declared) =
                    used_height_in(row_style, content.height, Some(flow.viewport))
                {
                    height = height.max(declared + vertical_edges(row_style, content.width));
                }
            }
            row_ys.push(cursor_y);
            row_heights.push(height);
            naturals.push(natural);
            cursor_y += height + space_v;
        }
        let sum: f32 = row_heights.iter().sum();
        let grid_height = sum + space_v * (rows_count as f32 - 1.0).max(0.0);
        // Columns paint below rows and cells.
        for part in &model.columns {
            if part.col >= cols {
                continue;
            }
            let col = part.col;
            let span = part.span.min(cols - col).max(1);
            let last = col + span - 1;
            let left = xs[col];
            let right = xs[last] + widths[last];
            layout_part(
                document,
                styles,
                part.node,
                left,
                rows_top,
                right - left,
                grid_height,
                flow,
            );
        }
        for (node, first, count) in &model.groups {
            if *count == 0 || *first + *count > rows_count {
                continue;
            }
            let top = row_ys[*first];
            let last = *first + *count - 1;
            let height = row_ys[last] + row_heights[last] - top;
            layout_part(
                document,
                styles,
                *node,
                content.x,
                top,
                content.width,
                height,
                flow,
            );
        }
        for (index, row) in model.rows.iter().enumerate() {
            let row_y = row_ys[index];
            if let Some(node) = row.node {
                let left = xs[0];
                let right = xs[cols - 1] + widths[cols - 1];
                layout_part(
                    document,
                    styles,
                    node,
                    left,
                    row_y,
                    right - left,
                    row_heights[index],
                    flow,
                );
            }
            for (position, cell) in row.cells.iter().enumerate() {
                let x = xs.get(cell.col).copied().unwrap_or(content.x);
                let outer = cell_outer(&widths, cell, space_h);
                place_cell(
                    document,
                    styles,
                    cell,
                    x,
                    row_y,
                    outer,
                    row_heights[index],
                    naturals[index][position],
                    containing,
                    flow,
                );
            }
        }
        y = rows_top + sum + space_v * rows_count as f32;
    }
    for caption in &model.captions {
        if caption.bottom {
            y += caption_box(document, styles, caption.node, content, containing, y, flow);
        }
    }
    (y - content.y).max(0.0)
}

/// Lays out one caption at `y` and returns its border-box height.
fn caption_box(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    content: ContentRect,
    containing: Containing,
    y: f32,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(node);
    let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
    let margin_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
    let height = layout_block_bounded(
        document,
        node,
        styles,
        BlockPlace {
            border_top: y + margin_top,
            parent: ContentRect {
                x: content.x,
                y: y + margin_top,
                width: content.width,
                height: None,
            },
            containing,
        },
        BlockSize {
            width: None,
            height: None,
        },
        flow,
    );
    margin_top + height + margin_bottom
}

/// Measures the border-box height one cell needs at `outer_width`.
///
/// The cell lays out into the flow and the boxes and runs it adds are removed
/// again, so only the height stays.
#[allow(clippy::too_many_arguments)]
pub(super) fn measure_cell(
    document: &Document,
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    x: f32,
    y: f32,
    outer_width: f32,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let saved = (
        flow.boxes.len(),
        flow.runs.len(),
        flow.rules.len(),
        flow.svg.len(),
        flow.image_urls.len(),
    );
    let style = styles.get(cell.node);
    let edges = horizontal(style, outer_width, 0.0).horizontal_edges();
    let inner = (outer_width - edges).max(0.0);
    let height = layout_block_bounded(
        document,
        cell.node,
        styles,
        BlockPlace {
            border_top: y,
            parent: ContentRect {
                x,
                y,
                width: outer_width,
                height: None,
            },
            containing,
        },
        BlockSize {
            width: Some(inner),
            height: None,
        },
        flow,
    );
    flow.boxes.truncate(saved.0);
    flow.runs.truncate(saved.1);
    flow.rules.truncate(saved.2);
    flow.svg.truncate(saved.3);
    flow.image_urls.truncate(saved.4);
    height
}

/// Lays out one cell at its final place and height.
#[allow(clippy::too_many_arguments)]
pub(super) fn place_cell(
    document: &Document,
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    x: f32,
    y: f32,
    outer_width: f32,
    row_height: f32,
    natural: f32,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(cell.node);
    let edges = horizontal(style, outer_width, 0.0).horizontal_edges();
    let inner = (outer_width - edges).max(0.0);
    let box_start = flow.boxes.len();
    let run_start = flow.runs.len();
    layout_block_bounded(
        document,
        cell.node,
        styles,
        BlockPlace {
            border_top: y,
            parent: ContentRect {
                x,
                y,
                width: outer_width,
                height: Some(row_height),
            },
            containing,
        },
        BlockSize {
            width: Some(inner),
            height: Some(row_height),
        },
        flow,
    );
    let offset = align_offset(style, (row_height - natural).max(0.0));
    if offset > 0.0 && flow.boxes.len() > box_start {
        shift(&mut flow.boxes[box_start + 1..], 0.0, offset);
        shift_runs(&mut flow.runs[run_start..], 0.0, offset);
    }
}

/// Lays out the floated and positioned children of a table part on their own.
///
/// CSS 9.7 makes such a child a block box out of the table model. A floated
/// box places itself in the content box of the table; a positioned box keeps
/// its static top at `y`.
#[allow(clippy::too_many_arguments)]
fn out_of_flow(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    y: f32,
    content: ContentRect,
    containing: Containing,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children().iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if scheme(style) == Scheme::Absolute {
            layout_absolute(document, child, styles, y, content, containing, flow);
        } else if let Some(side) = float::side(style) {
            layout_float(
                document,
                child,
                styles,
                FloatPlace {
                    side,
                    line_top: y,
                    content,
                    containing,
                },
                floats,
                flow,
            );
        }
    }
}
