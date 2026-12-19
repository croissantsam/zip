//! The rows, cells, columns and captions of one table.
//!
//! The table pass reads the box tree of a `display: table` box into a small
//! model: rows hold cells with their column index and span, row groups hold a
//! range of rows, columns hold their column index and span, and captions keep
//! their side. An element that is not a table part stops the walk.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// One cell of a row.
#[derive(Clone, Copy)]
pub(crate) struct Cell {
    /// Element of the cell.
    pub(crate) node: NodeId,
    /// First column of the cell.
    pub(crate) col: usize,
    /// Number of columns the cell spans.
    pub(crate) span: usize,
}

/// One row of the table.
pub(crate) struct Row {
    /// Element of an explicit row, when the row is not anonymous.
    pub(crate) node: Option<NodeId>,
    /// Cells of the row, in column order.
    pub(crate) cells: Vec<Cell>,
}

/// One column or column group, in column order.
pub(crate) struct ColumnPart {
    /// Element of the column or column group.
    pub(crate) node: NodeId,
    /// First column it covers.
    pub(crate) col: usize,
    /// Number of columns it covers.
    pub(crate) span: usize,
}

/// A caption of the table.
pub(crate) struct Caption {
    /// Element of the caption.
    pub(crate) node: NodeId,
    /// True when `caption-side` puts it below the rows.
    pub(crate) bottom: bool,
}

/// Row group: element and its first row and row count.
pub(crate) type RowGroup = (NodeId, usize, usize);

/// The parts of one table.
pub(crate) struct Model {
    /// Rows, in document order.
    pub(crate) rows: Vec<Row>,
    /// Row groups.
    pub(crate) groups: Vec<RowGroup>,
    /// Columns and column groups.
    pub(crate) columns: Vec<ColumnPart>,
    /// Captions.
    pub(crate) captions: Vec<Caption>,
    /// Number of columns.
    pub(crate) cols: usize,
}

/// Reports whether a style makes a table box.
pub(crate) fn is_table(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table", "inline-table"])
}

/// Reports whether a style makes a row group box.
fn is_row_group(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(
        style,
        &[
            "table-row-group",
            "table-header-group",
            "table-footer-group",
        ],
    )
}

/// Reports whether a style makes a row box.
fn is_row(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-row"])
}

/// Reports whether a style makes a cell box.
fn is_cell(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-cell"])
}

/// Reports whether a style makes a caption box.
fn is_caption(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-caption"])
}

/// Reports whether a style makes a column or column group box.
fn is_column(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-column", "table-column-group"])
}

/// Reports whether the display of a style is one of `names`.
fn display_is(style: Option<&ComputedStyle<'_>>, names: &[&str]) -> bool {
    style.is_some_and(|style| {
        let display = style.get(PropertyId::Display).trim();
        names.iter().any(|name| display.eq_ignore_ascii_case(name))
    })
}

/// Reads one HTML attribute of an element as an unsigned number.
fn attribute_number(document: &Document, node: NodeId, name: &str) -> Option<usize> {
    let element = document.node(node)?.as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .and_then(|attribute| attribute.value().trim().parse().ok())
}

/// Reads the span of a cell or column: one by default, at least one.
fn span_attribute(document: &Document, node: NodeId, name: &str) -> usize {
    attribute_number(document, node, name)
        .unwrap_or(1)
        .clamp(1, 1000)
}

/// Collects the model of the table box `node`.
pub(crate) fn collect(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> Model {
    let mut model = Model {
        rows: Vec::new(),
        groups: Vec::new(),
        columns: Vec::new(),
        captions: Vec::new(),
        cols: 0,
    };
    let Some(current) = document.node(node) else {
        return model;
    };
    let mut next_column = 0usize;
    let mut pending: Vec<Cell> = Vec::new();
    for child in current.children().iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if is_hidden(style) || scheme(style) == Scheme::Absolute || float::side(style).is_some() {
            continue;
        }
        if is_row_group(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            let first = model.rows.len();
            collect_row_group(document, styles, child, &mut model.rows);
            let count = model.rows.len() - first;
            if count > 0 {
                model.groups.push((child, first, count));
            }
        } else if is_row(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            model.rows.push(collect_row(document, styles, child));
        } else if is_caption(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            let bottom = style.is_some_and(|style| {
                style
                    .get(PropertyId::CaptionSide)
                    .trim()
                    .to_ascii_lowercase()
                    .contains("bottom")
            });
            model.captions.push(Caption {
                node: child,
                bottom,
            });
        } else if is_column(style) {
            collect_columns(document, styles, child, &mut model, &mut next_column);
        } else {
            // Any other box of a table is wrapped in an anonymous cell and row.
            push_cell(&mut pending, document, child);
        }
    }
    flush_anonymous(&mut model.rows, &mut pending);
    for row in &model.rows {
        if let Some(last) = row.cells.last() {
            model.cols = model.cols.max(last.col + last.span);
        }
    }
    model
}

/// Reports whether a style hides its box from layout.
fn is_hidden(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["none"])
}

/// Adds one cell to a row, with its column after the cells already there.
fn push_cell(cells: &mut Vec<Cell>, document: &Document, node: NodeId) {
    let col = cells.last().map_or(0, |cell| cell.col + cell.span);
    let span = span_attribute(document, node, "colspan");
    cells.push(Cell { node, col, span });
}

/// Closes the anonymous row of pending cells, when there is one.
fn flush_anonymous(rows: &mut Vec<Row>, pending: &mut Vec<Cell>) {
    if pending.is_empty() {
        return;
    }
    rows.push(Row {
        node: None,
        cells: std::mem::take(pending),
    });
}

/// Collects the rows of a row group, with anonymous rows around loose cells.
fn collect_row_group(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    rows: &mut Vec<Row>,
) {
    let mut pending: Vec<Cell> = Vec::new();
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
        if is_hidden(style) || scheme(style) == Scheme::Absolute || float::side(style).is_some() {
            continue;
        }
        if is_row(style) {
            flush_anonymous(rows, &mut pending);
            rows.push(collect_row(document, styles, child));
        } else if !is_caption(style) && !is_column(style) {
            push_cell(&mut pending, document, child);
        }
    }
    flush_anonymous(rows, &mut pending);
}

/// Collects one row and its cells.
fn collect_row(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> Row {
    let mut cells = Vec::new();
    if let Some(current) = document.node(node) {
        for child in current.children().iter().copied() {
            if document
                .node(child)
                .and_then(|node| node.as_element())
                .is_none()
            {
                continue;
            }
            let style = styles.get(child);
            if is_hidden(style)
                || scheme(style) == Scheme::Absolute
                || float::side(style).is_some()
                || is_caption(style)
                || is_column(style)
            {
                continue;
            }
            if is_cell(style) || !is_row(style) {
                push_cell(&mut cells, document, child);
            }
        }
    }
    Row {
        node: Some(node),
        cells,
    }
}

/// Collects a column or column group and the columns it holds.
fn collect_columns(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    model: &mut Model,
    next_column: &mut usize,
) {
    let mut has_child = false;
    if let Some(current) = document.node(node) {
        for child in current.children().iter().copied() {
            if document
                .node(child)
                .and_then(|node| node.as_element())
                .is_none()
            {
                continue;
            }
            if !is_column(styles.get(child)) {
                continue;
            }
            let span = span_attribute(document, child, "span");
            model.columns.push(ColumnPart {
                node: child,
                col: *next_column,
                span,
            });
            *next_column += span;
            has_child = true;
        }
    }
    if !has_child {
        let span = span_attribute(document, node, "span");
        model.columns.push(ColumnPart {
            node,
            col: *next_column,
            span,
        });
        *next_column += span;
    }
}

/// Returns the horizontal and vertical border spacing of a table box.
pub(crate) fn spacing(style: Option<&ComputedStyle<'_>>, base: f32) -> (f32, f32) {
    let Some(style) = style else {
        return (0.0, 0.0);
    };
    if style
        .get(PropertyId::BorderCollapse)
        .trim()
        .eq_ignore_ascii_case("collapse")
    {
        return (0.0, 0.0);
    }
    let font = font_size_px(style);
    let mut words = style.get(PropertyId::BorderSpacing).split_whitespace();
    // `border-spacing` takes lengths only: a percentage is invalid and leaves
    // the declaration out.
    let resolve = |word: &str| match Length::read(word, font) {
        Some(Length::Px(value)) => value.max(0.0),
        Some(Length::Calc { px, percent: 0.0 }) => px.max(0.0),
        _ => 0.0,
    };
    let _ = base;
    let horizontal = words.next().map_or(0.0, resolve);
    let vertical = words.next().map_or(horizontal, resolve);
    (horizontal, vertical)
}

/// Returns the minimum and maximum outer widths of one cell.
///
/// The outer width includes the padding and border of the cell. A declared
/// `width` gives both bounds; an automatic width takes the intrinsic widths
/// of the content of the cell.
pub(crate) fn cell_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
    fonts: &crate::font::FontSet,
) -> (f32, f32) {
    let style = styles.get(node);
    let edges = horizontal(style, base, 0.0).horizontal_edges();
    if let Some(width) = length_px(style, PropertyId::Width, base) {
        let outer = if border_box(style) {
            width
        } else {
            width + edges
        };
        return (outer.max(0.0), outer.max(0.0));
    }
    let minimum = text::min_content_width(document, styles, node, base.max(0.0), fonts);
    let maximum = text::max_content_width(document, styles, node, base.max(0.0), fonts);
    let minimum = (minimum + edges).max(0.0);
    let maximum = (maximum + edges).max(minimum);
    (minimum, maximum)
}

/// Returns the specified outer width of one cell, when it declares one.
pub(crate) fn specified_width(styles: &ComputedStyles<'_>, node: NodeId, base: f32) -> Option<f32> {
    let style = styles.get(node);
    let edges = horizontal(style, base, 0.0).horizontal_edges();
    let width = length_px(style, PropertyId::Width, base)?;
    Some(if border_box(style) {
        width
    } else {
        width + edges
    })
}

/// Reports whether the table uses the fixed layout algorithm.
pub(crate) fn fixed_layout(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::TableLayout)
            .trim()
            .eq_ignore_ascii_case("fixed")
    })
}

/// Reports whether the style declares a definite width.
pub(crate) fn definite_width(style: Option<&ComputedStyle<'_>>) -> bool {
    matches!(length(style, PropertyId::Width), Some(value) if !matches!(value, Length::Auto))
}
