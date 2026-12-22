//! Placing the parts of a table box.
//!
//! The pass sizes the columns, measures the height every cell needs at its
//! column width, then emits the parts in paint order. A measurement lays the
//! cell out in the flow and takes the boxes and runs back, so a cell appears
//! in the page once, at its final size and place.

use super::borders::{self, CellEdges};
use super::model::{self, Cell, Model};
use super::{align_offset, cell_outer, column_widths};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Lays out one table box and returns its used content height.
#[allow(clippy::too_many_arguments)]
pub(super) fn run(
    document: &Document,
    styles: &ComputedStyles<'_>,
    table_node: Option<NodeId>,
    children: &[NodeId],
    model: &Model,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let table_style = table_node.and_then(|node| styles.get(node));
    // An anonymous table box has no node of its own: it takes the inherited
    // `border-collapse` and `border-spacing` of its parent through its children.
    let inherited = table_style.or_else(|| children.first().and_then(|node| styles.get(*node)));
    let collapsed = borders::is_collapsed(inherited)
        .then(|| borders::resolve_borders(styles, model, table_node));
    let (space_h, space_v) = model::spacing(inherited, content.width);
    let metrics = horizontal(table_style, content.width, 0.0);
    let grid_x0 = match &collapsed {
        Some(collapsed) => {
            content.x - metrics.padding_left - metrics.border_left + collapsed.outer[0] / 2.0
        }
        None => content.x,
    };
    let grid_y0 = match &collapsed {
        Some(collapsed) => {
            content.y - metrics.padding_top - metrics.border_top + collapsed.outer[2] / 2.0
        }
        None => content.y,
    };
    let mut y = content.y;
    for caption in &model.captions {
        if !caption.bottom {
            y += caption_box(document, styles, caption.node, content, containing, y, flow);
        }
    }
    // A floated or positioned child of a table box is out of the table model:
    // CSS 9.7 blockifies it, so it lays out as a block box of its own.
    let mut floats = float::Floats::new();
    out_of_flow_children(
        document,
        table_node,
        styles,
        children,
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
    let mut final_height;
    if cols != 0 && rows_count != 0 {
        let available = match &collapsed {
            Some(collapsed) => {
                content.width
                    + metrics.border_left
                    + metrics.border_right
                    + metrics.padding_left
                    + metrics.padding_right
                    - collapsed.outer[0] / 2.0
                    - collapsed.outer[1] / 2.0
            }
            None => content.width,
        };
        let widths = column_widths(
            document,
            styles,
            model,
            available,
            space_h,
            table_style,
            flow.fonts,
            collapsed.as_ref(),
        );
        let mut xs = Vec::with_capacity(cols);
        let mut cursor = grid_x0 + space_h;
        for width in &widths {
            xs.push(cursor);
            cursor += width + space_h;
        }
        let rows_top = match &collapsed {
            Some(_) => grid_y0 + (y - content.y),
            None => y + space_v,
        };
        let mut row_ys = Vec::with_capacity(rows_count);
        let mut row_heights = Vec::with_capacity(rows_count);
        let mut row_baselines: Vec<Option<f32>> = Vec::with_capacity(rows_count);
        let mut naturals: Vec<Vec<f32>> = Vec::with_capacity(rows_count);
        let mut cell_baselines: Vec<Vec<Option<f32>>> = Vec::with_capacity(rows_count);
        let mut row_span_bands: Vec<(usize, usize, f32)> = Vec::new();
        let mut cursor_y = rows_top;
        for (row_index, row) in model.rows.iter().enumerate() {
            let mut height = 0.0f32;
            let mut natural = Vec::with_capacity(row.cells.len());
            let mut baselines = Vec::with_capacity(row.cells.len());
            for (position, cell) in row.cells.iter().enumerate() {
                if model.column_collapsed(cell.col) {
                    natural.push(0.0);
                    baselines.push(None);
                    continue;
                }
                let geometry = cell_geometry(
                    styles,
                    cell,
                    row_index,
                    position,
                    &widths,
                    &xs,
                    cursor_y,
                    space_h,
                    collapsed.as_ref(),
                );
                let (measured, baseline) = measure_cell(
                    document,
                    styles,
                    cell,
                    geometry.x,
                    geometry.y,
                    geometry.width,
                    containing,
                    flow,
                );
                let band = match &geometry.edges {
                    Some(edges) => {
                        let own = borders::own_borders(styles.get(cell.node));
                        (measured - own[0] - own[2] + edges.half_top() + edges.half_bottom())
                            .max(0.0)
                    }
                    None => measured,
                };
                height = height.max(band);
                if cell.row_span > 1 {
                    row_span_bands.push((row_index, cell.row_span, band));
                }
                natural.push(band);
                baselines.push(baseline);
            }
            // Cells with `vertical-align: baseline` share the highest first
            // baseline in the row.
            let row_baseline = row
                .cells
                .iter()
                .zip(&baselines)
                .filter(|(cell, _)| is_baseline(styles.get(cell.node)))
                .filter_map(|(_, baseline)| *baseline)
                .fold(None, |best: Option<f32>, value| {
                    Some(best.map_or(value, |current| current.max(value)))
                });
            if let Some(baseline) = row_baseline {
                for (index, value) in baselines.iter().enumerate() {
                    if !is_baseline(styles.get(row.cells[index].node)) {
                        continue;
                    }
                    if let Some(cell_baseline) = *value {
                        height = height.max(baseline + natural[index] - cell_baseline);
                    }
                }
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
            row_baselines.push(row_baseline);
            naturals.push(natural);
            cell_baselines.push(baselines);
            cursor_y += height + space_v;
        }
        // A cell that spans rows needs room for its content across those
        // rows. When the spanned rows are too short, the last row grows.
        for (row_index, span_rows, band) in row_span_bands {
            let end = (row_index + span_rows).min(rows_count);
            if end <= row_index + 1 {
                continue;
            }
            let covered: f32 = row_heights[row_index..end].iter().sum::<f32>()
                + space_v * (end - row_index - 1) as f32;
            if band > covered {
                row_heights[end - 1] += band - covered;
            }
        }
        // A table height is a minimum: rows share the height the rows do not
        // already use.
        if let Some(total) = content.height
            && collapsed.is_none()
            && rows_count > 0
        {
            let target = (total - space_v * (rows_count as f32 + 1.0)).max(0.0);
            let current: f32 = row_heights.iter().sum();
            if target > current {
                let each = (target - current) / rows_count as f32;
                for height in &mut row_heights {
                    *height += each;
                }
            }
        }
        // Row positions follow the final row heights.
        row_ys.clear();
        let mut row_top = rows_top;
        for height in &row_heights {
            row_ys.push(row_top);
            row_top += height + space_v;
        }
        let sum: f32 = row_heights.iter().sum();
        // Columns paint below rows and cells.
        let grid_height = row_ys[rows_count - 1] + row_heights[rows_count - 1] - rows_top;
        for part in &model.columns {
            if part.col >= cols {
                continue;
            }
            let style = styles.get(part.node);
            if borders::hidden_or_collapsed(style) {
                continue;
            }
            let col = part.col;
            let span = part.span.min(cols - col).max(1);
            let last = col + span - 1;
            let left = xs[col];
            let right = xs[last] + widths[last];
            layout_column_part(
                document,
                styles,
                part.node,
                left,
                rows_top,
                right - left,
                grid_height,
                collapsed.as_ref(),
                flow,
            );
        }
        for (node, first, count) in &model.groups {
            if *count == 0 || *first + *count > rows_count {
                continue;
            }
            if borders::hidden_or_collapsed(styles.get(*node)) {
                continue;
            }
            let top = row_ys[*first];
            let last = *first + *count - 1;
            let height = row_ys[last] + row_heights[last] - top;
            let left = xs[0];
            let right = xs[cols - 1] + widths[cols - 1];
            layout_column_part(
                document,
                styles,
                *node,
                left,
                top,
                right - left,
                height,
                collapsed.as_ref(),
                flow,
            );
        }
        let table_hoists_borders = table_style.is_some_and(|style| {
            let display = style.get(PropertyId::Display);
            let position = style.get(PropertyId::Position);
            display.trim().eq_ignore_ascii_case("inline-table")
                || matches!(
                    position.trim().to_ascii_lowercase().as_str(),
                    "relative" | "absolute" | "fixed" | "sticky"
                )
        });
        for (index, row) in model.rows.iter().enumerate() {
            let row_y = row_ys[index];
            let row_hidden = row
                .node
                .is_some_and(|node| borders::hidden_or_collapsed(styles.get(node)));
            if let Some(node) = row.node
                && !row_hidden
            {
                let left = xs[0];
                let right = xs[cols - 1] + widths[cols - 1];
                layout_column_part(
                    document,
                    styles,
                    node,
                    left,
                    row_y,
                    right - left,
                    row_heights[index],
                    collapsed.as_ref(),
                    flow,
                );
            }
            if row_hidden {
                continue;
            }
            for (position, cell) in row.cells.iter().enumerate() {
                let style = styles.get(cell.node);
                if borders::hidden_or_collapsed(style)
                    || model.column_collapsed(cell.col)
                    || (collapsed.is_none() && borders::cell_empty_hidden(document, styles, cell))
                {
                    continue;
                }
                let geometry = cell_geometry(
                    styles,
                    cell,
                    index,
                    position,
                    &widths,
                    &xs,
                    row_y,
                    space_h,
                    collapsed.as_ref(),
                );
                if geometry.width <= 0.0 && collapsed.is_none() {
                    continue;
                }
                let span_end = (index + cell.row_span.max(1)).min(rows_count);
                let span_bottom = row_ys[span_end - 1] + row_heights[span_end - 1];
                let cell_height = (span_bottom - row_y).max(0.0);
                let (box_height, natural) = match &geometry.edges {
                    Some(edges) => {
                        let own = borders::own_borders(style);
                        let pad_top = row_y + edges.half_top();
                        let pad_bottom = span_bottom - edges.half_bottom();
                        (
                            (pad_bottom - pad_top) + own[0] + own[2],
                            naturals[index][position],
                        )
                    }
                    None => (cell_height, naturals[index][position]),
                };
                let baseline_shift = match (cell_baselines[index][position], row_baselines[index]) {
                    (Some(cell_baseline), Some(row_baseline)) if is_baseline(style) => {
                        Some(row_baseline - cell_baseline)
                    }
                    _ => None,
                };
                let paint = geometry.edges.map(|edges| {
                    let frame = [
                        geometry.grid_left - edges.half_left(),
                        row_y - edges.half_top(),
                        geometry.grid_right - geometry.grid_left
                            + edges.half_left()
                            + edges.half_right(),
                        cell_height + edges.half_top() + edges.half_bottom(),
                    ];
                    (frame, edges)
                });
                if let Some((source, frame, edges, insert)) = place_cell(
                    document,
                    styles,
                    cell,
                    geometry.x,
                    geometry.y,
                    geometry.width,
                    box_height,
                    natural,
                    baseline_shift,
                    paint,
                    containing,
                    flow,
                ) {
                    let mut border_box = flow.boxes[source];
                    border_box.x = frame[0];
                    border_box.y = frame[1];
                    border_box.width = frame[2];
                    border_box.height = frame[3];
                    border_box.background = None;
                    border_box.background_clip_text = false;
                    border_box.gradient = None;
                    border_box.gradient2 = None;
                    border_box.layer = None;
                    border_box.layer2 = None;
                    border_box.background_image = None;
                    border_box.background_image2 = None;
                    border_box.content_image = None;
                    border_box.shadow = None;
                    border_box.outline = None;
                    border_box.clip_path = None;
                    border_box.mask_gradient = None;
                    border_box.filter = [FilterOp::None; 4];
                    border_box.backdrop_filter = [FilterOp::None; 4];
                    border_box.blend_mode = BlendMode::Normal;
                    border_box.opacity = 1.0;
                    border_box.transform = None;
                    border_box.border_radius = 0.0;
                    border_box.border_radii = [[0.0; 2]; 4];
                    border_box.corner_shape = CornerShape::Round;
                    border_box.z_index = i32::from(table_hoists_borders);
                    border_box.border_width = 0.0;
                    border_box.border_color = None;
                    border_box.border_style = BorderStyle::None;
                    border_box.border_left = None;
                    border_box.border_right = None;
                    border_box.border_top = None;
                    border_box.border_bottom = None;
                    let uniform = edges.left == edges.top
                        && edges.left == edges.right
                        && edges.left == edges.bottom
                        && edges.left_color == edges.top_color
                        && edges.left_color == edges.right_color
                        && edges.left_color == edges.bottom_color
                        && edges.left_style == edges.top_style
                        && edges.left_style == edges.right_style
                        && edges.left_style == edges.bottom_style
                        && matches!(edges.left_style, Some(BorderStyle::Double));
                    if uniform
                        && let (Some(color), Some(kind)) = (edges.left_color, edges.left_style)
                    {
                        border_box.border_width = edges.left;
                        border_box.border_color = Some(color);
                        border_box.border_style = kind;
                    } else {
                        let slot = |width: f32, color: Option<[u8; 4]>| {
                            (width > 0.0)
                                .then_some(color)
                                .flatten()
                                .map(|color| (width, color))
                        };
                        border_box.border_left = slot(edges.left, edges.left_color);
                        border_box.border_right = slot(edges.right, edges.right_color);
                        border_box.border_top = slot(edges.top, edges.top_color);
                        border_box.border_bottom = slot(edges.bottom, edges.bottom_color);
                    }
                    let at = insert.min(flow.boxes.len());
                    flow.boxes.insert(at, border_box);
                }
            }
        }
        final_height = match &collapsed {
            Some(collapsed) => {
                y = rows_top + sum + space_v * rows_count as f32;
                let edges_v = metrics.padding_top
                    + metrics.padding_bottom
                    + metrics.border_top
                    + metrics.border_bottom;
                (y - grid_y0) + collapsed.outer[2] / 2.0 + collapsed.outer[3] / 2.0 - edges_v
            }
            None => {
                y = rows_top + sum + space_v * rows_count as f32;
                y - content.y
            }
        };
    } else {
        final_height = y - content.y;
    }
    for caption in &model.captions {
        if caption.bottom {
            let style = styles.get(caption.node);
            if borders::hidden_or_collapsed(style) {
                continue;
            }
            let gap = caption_box(document, styles, caption.node, content, containing, y, flow);
            y += gap;
            final_height += gap;
        }
    }
    final_height.max(0.0)
}

/// The place and size of one cell's border box, in table coordinates.
struct CellGeometry {
    x: f32,
    y: f32,
    width: f32,
    grid_left: f32,
    grid_right: f32,
    edges: Option<CellEdges>,
}

/// Computes the horizontal place and the border-box width of one cell.
#[allow(clippy::too_many_arguments)]
fn cell_geometry(
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    row_index: usize,
    position: usize,
    widths: &[f32],
    xs: &[f32],
    row_y: f32,
    space_h: f32,
    collapsed: Option<&borders::Collapsed>,
) -> CellGeometry {
    let style = styles.get(cell.node);
    let col = cell.col.min(widths.len().saturating_sub(1));
    let span = cell.span.min(widths.len().saturating_sub(col)).max(1);
    let last = (col + span - 1).min(widths.len().saturating_sub(1));
    let grid_left = xs.get(col).copied().unwrap_or(0.0);
    let grid_right = xs.get(last).copied().unwrap_or(grid_left)
        + widths.get(last).copied().unwrap_or(0.0)
        + space_h * (span as f32 - 1.0);
    let Some(collapsed) = collapsed else {
        let width = cell_outer(widths, cell, space_h);
        return CellGeometry {
            x: grid_left,
            y: row_y,
            width,
            grid_left,
            grid_right,
            edges: None,
        };
    };
    let edges = borders::cell_edges(Some(collapsed), row_index, position);
    let own = borders::own_borders(style);
    let pad_left = grid_left + edges.half_left();
    let pad_right = grid_right - edges.half_right();
    CellGeometry {
        x: pad_left - own[3],
        y: row_y + edges.half_top() - own[0],
        width: (pad_right - pad_left) + own[3] + own[1],
        grid_left,
        grid_right,
        edges: Some(edges),
    }
}

/// Reports whether a cell aligns its content on the row baseline.
fn is_baseline(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let value = style.get(PropertyId::VerticalAlign).trim();
        value.is_empty() || value.eq_ignore_ascii_case("baseline")
    })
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
    let box_start = flow.boxes.len();
    let run_start = flow.runs.len();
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
    // A caption is positioned relative to the table wrapper, so its relative
    // offsets move the caption box and its content after layout.
    if scheme(style) == Scheme::Relative {
        let offsets = offsets(style, content.width, content.height);
        let (dx, dy) = relative_delta(&offsets);
        crate::shift(&mut flow.boxes[box_start..], dx, dy);
        crate::shift_runs(&mut flow.runs[run_start..], dx, dy);
    }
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
) -> (f32, Option<f32>) {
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
    let baseline = flow.runs[saved.1..]
        .iter()
        .filter(|run| run.height > 0.0)
        .map(|run| {
            let ratio = run
                .glyph
                .map_or(0.8, |glyph| flow.fonts.baseline_ratio(glyph.font));
            run.y + ratio * run.height - y
        })
        .next();
    flow.boxes.truncate(saved.0);
    flow.runs.truncate(saved.1);
    flow.rules.truncate(saved.2);
    flow.svg.truncate(saved.3);
    flow.image_urls.truncate(saved.4);
    (height, baseline)
}

/// Reports whether a cell holds a nested table that paints above this table's
/// collapsed border: an inline-table, or a positioned table.
fn has_hoisted_table(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children().iter().copied() {
        let Some(style) = styles.get(child) else {
            continue;
        };
        let display = style.get(PropertyId::Display);
        let display = display.trim();
        let position = style.get(PropertyId::Position);
        let position = position.trim();
        let positioned = position.eq_ignore_ascii_case("relative")
            || position.eq_ignore_ascii_case("absolute")
            || position.eq_ignore_ascii_case("fixed")
            || position.eq_ignore_ascii_case("sticky");
        if (display.eq_ignore_ascii_case("table") || display.eq_ignore_ascii_case("inline-table"))
            && (positioned || display.eq_ignore_ascii_case("inline-table"))
        {
            return true;
        }
        if has_hoisted_table(document, styles, child) {
            return true;
        }
    }
    false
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
    baseline_shift: Option<f32>,
    paint: Option<([f32; 4], CellEdges)>,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> Option<(usize, [f32; 4], CellEdges, usize)> {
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
    let offset =
        baseline_shift.unwrap_or_else(|| align_offset(style, (row_height - natural).max(0.0)));
    if offset > 0.0 && flow.boxes.len() > box_start {
        shift(&mut flow.boxes[box_start + 1..], 0.0, offset);
        shift_runs(&mut flow.runs[run_start..], 0.0, offset);
    }
    if let Some((frame, edges)) = paint
        && let Some(cell_box) = flow.boxes.get_mut(box_start)
    {
        cell_box.x = frame[0];
        cell_box.y = frame[1];
        cell_box.width = frame[2];
        cell_box.height = frame[3];
        cell_box.border_width = 0.0;
        cell_box.border_color = None;
        cell_box.border_style = BorderStyle::None;
        cell_box.border_left = None;
        cell_box.border_right = None;
        cell_box.border_top = None;
        cell_box.border_bottom = None;
        let insert = if has_hoisted_table(document, styles, cell.node) {
            (box_start + 1).min(flow.boxes.len())
        } else {
            flow.boxes.len()
        };
        return Some((box_start, frame, edges, insert));
    }
    None
}

/// Pushes one table part box. In the collapsing model the resolved cell
/// borders paint the borders of the part, so its own border frame is dropped
/// and its area becomes the grid area the table pass gave it.
#[allow(clippy::too_many_arguments)]
fn layout_column_part(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    collapsed: Option<&borders::Collapsed>,
    flow: &mut Flow<'_>,
) {
    let start = flow.boxes.len();
    layout_part(document, styles, node, x, y, width, height, flow);
    let _ = collapsed;
    // Rows, row groups, columns and column groups take no border of their own
    // in either border model; the cell borders paint the grid, and the table
    // pass gives each part its grid area.
    for part in &mut flow.boxes[start..] {
        part.x = x;
        part.y = y;
        part.width = width;
        part.height = height;
        part.border_width = 0.0;
        part.border_color = None;
        part.border_style = BorderStyle::None;
        part.border_left = None;
        part.border_right = None;
        part.border_top = None;
        part.border_bottom = None;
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
    let children: Vec<NodeId> = document
        .node(node)
        .map(|current| current.children().to_vec())
        .unwrap_or_default();
    out_of_flow_children(
        document,
        Some(node),
        styles,
        &children,
        y,
        content,
        containing,
        floats,
        flow,
    );
}

/// Lays out the floated and positioned direct children in `children`.
#[allow(clippy::too_many_arguments)]
fn out_of_flow_children(
    document: &Document,
    parent: Option<NodeId>,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
    y: f32,
    content: ContentRect,
    containing: Containing,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    for child in children.iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if scheme(style) == Scheme::Absolute {
            layout_absolute(
                document,
                child,
                parent.unwrap_or(child),
                styles,
                y,
                content,
                containing,
                flow,
            );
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
