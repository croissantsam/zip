//! A table box: its columns, rows, cells and captions.
//!
//! The block flow routes a `display: table` or `display: inline-table` box
//! here. The table pass reads the rows, cells, columns and captions into the
//! model of `model.rs`, sizes the columns, measures the height each row needs,
//! then lays out the parts in paint order: column groups and columns, row
//! groups and rows, cells, and captions.
//!
//! The slice covers the separate border model with `border-spacing`, the
//! automatic and fixed table layout algorithms, `colspan`, a definite table
//! width, a shrink-to-fit table width, and `vertical-align` of a cell by
//! shifting its content. Collapsed borders, `rowspan`, vertical alignment on
//! the baseline and anonymous table boxes stay out.

mod layout;
mod model;

use crate::*;
pub(crate) use model::is_table;
use model::{Cell, Model};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Returns the shrink-to-fit content width of an automatic-width table box.
///
/// The width sums the maximum outer width of every column and the border
/// spacing between and around the columns. A cell that spans several columns
/// shares its width across them. The table border and padding stay out: the
/// block sizing pass subtracts them when it needs the border box.
pub(crate) fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let model = model::collect(document, styles, node);
    let (space_h, _) = model::spacing(styles.get(node), available);
    let mut widest = 0.0f32;
    for caption in &model.captions {
        let edges = horizontal(styles.get(caption.node), available, 0.0).horizontal_edges();
        for property in [PropertyId::MarginLeft, PropertyId::MarginRight] {
            widest = widest.max(
                text::max_content_width(document, styles, caption.node, available, fonts)
                    + edges
                    + margin_px(styles.get(caption.node), property, available),
            );
        }
    }
    if model.cols > 0 {
        let mut widths = vec![0.0f32; model.cols];
        for row in &model.rows {
            for cell in &row.cells {
                let (_, maximum) =
                    model::cell_widths(document, styles, cell.node, available, fonts);
                share(&mut widths, cell, maximum);
            }
        }
        let sum: f32 = widths.iter().sum();
        widest = widest.max(sum + space_h * (model.cols as f32 + 1.0));
    }
    // Inline content directly in the table box is wrapped in an anonymous
    // cell and row, so it also gives the table a width.
    widest = widest.max(text::max_content_width(
        document, styles, node, available, fonts,
    ));
    widest
}

/// Raises the width of each column a cell covers to its share of `width`.
fn share(widths: &mut [f32], cell: &Cell, width: f32) {
    let span = cell.span.min(widths.len().saturating_sub(cell.col)).max(1);
    let portion = width / span as f32;
    for column in &mut widths[cell.col..cell.col + span] {
        *column = column.max(portion);
    }
}

/// Lays out the rows and captions of one table box and returns the used
/// content height of the table.
pub(crate) fn layout_table(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let model = model::collect(document, styles, parent);
    layout::run(document, styles, parent, &model, content, containing, flow)
}

/// Returns the column widths of a table of `cols` columns in `available`.
pub(super) fn column_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    model: &Model,
    available: f32,
    space_h: f32,
    table_style: Option<&ComputedStyle<'_>>,
    fonts: &crate::font::FontSet,
) -> Vec<f32> {
    let cols = model.cols;
    let usable = (available - space_h * (cols as f32 + 1.0)).max(0.0);
    if model::fixed_layout(table_style) && model::definite_width(table_style) {
        return fixed_widths(styles, model, usable);
    }
    let mut minimum = vec![0.0f32; cols];
    let mut maximum = vec![0.0f32; cols];
    for row in &model.rows {
        for cell in &row.cells {
            let (low, high) = model::cell_widths(document, styles, cell.node, available, fonts);
            share(&mut minimum, cell, low);
            share(&mut maximum, cell, high);
        }
    }
    let total_minimum: f32 = minimum.iter().sum();
    let total_maximum: f32 = maximum.iter().sum();
    let mut widths = vec![0.0f32; cols];
    if total_maximum <= usable {
        let extra = usable - total_maximum;
        for (index, width) in widths.iter_mut().enumerate() {
            let portion = if total_maximum > 0.0 {
                maximum[index] / total_maximum
            } else {
                1.0 / cols as f32
            };
            *width = maximum[index] + extra * portion;
        }
    } else if total_minimum >= usable {
        widths.copy_from_slice(&minimum);
    } else {
        let flex: f32 = (0..cols).map(|index| maximum[index] - minimum[index]).sum();
        let extra = usable - total_minimum;
        for (index, width) in widths.iter_mut().enumerate() {
            let difference = maximum[index] - minimum[index];
            let portion = if flex > 0.0 {
                difference / flex
            } else {
                1.0 / cols as f32
            };
            *width = minimum[index] + extra * portion;
        }
    }
    widths
}

/// Returns the column widths of the fixed table layout algorithm.
///
/// Only the cells of the first row give widths. A column without a declared
/// width shares what the declared columns leave.
fn fixed_widths(styles: &ComputedStyles<'_>, model: &Model, usable: f32) -> Vec<f32> {
    let cols = model.cols;
    let mut widths = vec![0.0f32; cols];
    let mut automatic = vec![true; cols];
    if let Some(row) = model.rows.first() {
        for cell in &row.cells {
            let span = cell.span.min(cols.saturating_sub(cell.col)).max(1);
            if let Some(width) = model::specified_width(styles, cell.node, usable) {
                let portion = width / span as f32;
                for index in cell.col..cell.col + span {
                    widths[index] = widths[index].max(portion);
                    automatic[index] = false;
                }
            }
        }
    }
    let taken: f32 = widths.iter().sum();
    let free = (usable - taken).max(0.0);
    let count = automatic.iter().filter(|auto| **auto).count();
    let share = if count > 0 { free / count as f32 } else { 0.0 };
    for (index, width) in widths.iter_mut().enumerate() {
        if automatic[index] {
            *width = share;
        }
    }
    widths
}

/// Returns the outer width of one cell that covers its columns.
pub(super) fn cell_outer(widths: &[f32], cell: &Cell, space_h: f32) -> f32 {
    let cols = widths.len();
    let span = cell.span.min(cols.saturating_sub(cell.col)).max(1);
    let sum: f32 = widths[cell.col..cell.col + span].iter().sum();
    sum + space_h * (span as f32 - 1.0)
}

/// Returns how far a cell moves its content down in its row: zero for top,
/// one half for middle and the whole free height for bottom.
pub(super) fn align_offset(style: Option<&ComputedStyle<'_>>, free: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::VerticalAlign).trim();
    if value.eq_ignore_ascii_case("middle") {
        free / 2.0
    } else if value.eq_ignore_ascii_case("bottom") {
        free
    } else {
        0.0
    }
}
