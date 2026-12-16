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
    let inline_definite = if vertical_writing {
        content.height.is_some()
    } else {
        true
    };
    let block_size = if vertical_writing {
        content.width
    } else {
        content.height.unwrap_or(0.0)
    };
    let block_definite = if vertical_writing {
        true
    } else {
        content.height.is_some()
    };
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
    let (mut columns, column_fit) = grid_style::marked_tracks(
        style,
        PropertyId::GridTemplateColumns,
        inline_size,
        inline_definite,
        column_gap,
    );
    let explicit_cols = columns.len();
    let (mut rows, row_fit) = grid_style::marked_tracks(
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
        if vertical_writing {
            let child_style = styles.get(placed.node);
            let width_auto = child_style.is_none_or(|child_style| {
                matches!(
                    length(Some(child_style), PropertyId::Width),
                    None | Some(Length::Auto)
                )
            });
            let x_align = grid_style::align_self(child_style, align_items);
            if width_auto && x_align != Align::Stretch {
                let available = cell_width.max(0.0);
                let preferred = text::max_content_width(document, styles, placed.node, available);
                let minimum = text::min_content_width(document, styles, placed.node, available);
                layout_width = minimum.max(available).min(preferred);
            }
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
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

    let column_sizes = if vertical_writing {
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
            ));
        }
        size_columns(
            &columns,
            inline_size,
            column_gap,
            &column_intrinsics,
            justify_content == ContentAlign::Stretch,
        )
    } else {
        column_sizes
    };

    // Measure the content of every row from the item heights.
    let mut row_intrinsics = Vec::new();
    if !vertical_writing {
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
    }
    let row_sizes = size_rows(
        &rows,
        row_gap,
        &row_intrinsics,
        if vertical_writing {
            Some(content.width)
        } else {
            content.height
        },
        align_content == ContentAlign::Stretch,
    );
    let total_height = span_total(&row_sizes, row_gap);
    let total_columns = span_total(&column_sizes, column_gap);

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
    let column_positions = oriented_positions(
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
    );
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
    let row_positions = oriented_positions(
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
    );

    for item in &boxes {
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
        // A percentage height of an item resolves against its grid area, which
        // is only known now.
        if !matches!(
            length(child_style, PropertyId::Height),
            None | Some(Length::Auto | Length::Px(_) | Length::Viewport { .. })
        ) && let Some(content_height) = used_height_in(child_style, Some(cell_height), viewport)
        {
            let metrics = horizontal_in(child_style, cell_width, 0.0, viewport);
            let edges = metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
            if let Some(block) = flow.boxes.get_mut(item.start) {
                block.height = (content_height + edges).max(0.0);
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
        let swap = |align: Align| match align {
            Align::Start | Align::Stretch => Align::End,
            Align::End => Align::Start,
            Align::Center => Align::Center,
        };
        let justify_self = grid_style::justify_self(child_style, justify_items);
        let align_self = grid_style::align_self(child_style, align_items);
        let align = if vertical_writing {
            if block_right {
                swap(align_self)
            } else {
                align_self
            }
        } else {
            if rtl {
                swap(justify_self)
            } else {
                justify_self
            }
        };
        let free_x = if auto_left || auto_right {
            0.0
        } else if vertical_writing {
            cell_width - margin_left - box_width - margin_right
        } else {
            (cell_width - margin_left - box_width - margin_right).max(0.0)
        };
        let offset_x = match align {
            Align::Center => free_x / 2.0,
            Align::End => free_x,
            Align::Start | Align::Stretch => 0.0,
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let logical_height_align = if vertical_writing {
            justify_self
        } else {
            align_self
        };
        let align_y = if vertical_writing && rtl {
            swap(justify_self)
        } else {
            logical_height_align
        };
        // An auto-height item stretches to fill its cell under `stretch`. An
        // intrinsic keyword such as `max-content` is not `auto`, so it keeps
        // its own size.
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if logical_height_align == Align::Stretch
            && height_auto
            && (clips(child_style) || cell_height - margin_top - margin_bottom > box_height)
        {
            box_height = (cell_height - margin_top - margin_bottom).max(0.0);
            if let Some(block) = flow.boxes.get_mut(item.start) {
                block.height = box_height;
            }
        }
        let free_y = if vertical_writing {
            cell_height - margin_top - box_height - margin_bottom
        } else {
            (cell_height - margin_top - box_height - margin_bottom).max(0.0)
        };
        let offset_y = match align_y {
            Align::Center => free_y / 2.0,
            Align::End => free_y,
            Align::Start | Align::Stretch => 0.0,
        };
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
                area_axis(
                    row_start,
                    row_end,
                    &areas,
                    true,
                    &row_positions,
                    &row_sizes,
                    content.x,
                    content.width,
                    pad_start,
                    pad_end,
                    block_right,
                    explicit_rows,
                )
            } else {
                let (pad_start, pad_end) = if rtl {
                    (padding_right, padding_left)
                } else {
                    (padding_left, padding_right)
                };
                area_axis(
                    col_start,
                    col_end,
                    &areas,
                    false,
                    &column_positions,
                    &column_sizes,
                    content.x,
                    content.width,
                    pad_start,
                    pad_end,
                    rtl,
                    explicit_cols,
                )
            };
            let (y0, y1) = if vertical_writing {
                let (pad_start, pad_end) = if rtl {
                    (padding_bottom, padding_top)
                } else {
                    (padding_top, padding_bottom)
                };
                area_axis(
                    col_start,
                    col_end,
                    &areas,
                    false,
                    &column_positions,
                    &column_sizes,
                    content.y,
                    content_height,
                    pad_start,
                    pad_end,
                    rtl,
                    explicit_cols,
                )
            } else {
                area_axis(
                    row_start,
                    row_end,
                    &areas,
                    true,
                    &row_positions,
                    &row_sizes,
                    content.y,
                    content_height,
                    padding_top,
                    padding_bottom,
                    false,
                    explicit_rows,
                )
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
                vertical_writing,
                block_right,
                rtl,
                item_vertical,
                item_block_right,
                item_rtl,
            );
            let margin_box = margin_left + block.width + margin_right;
            let target = aligned_axis_position(
                align,
                safe,
                rect.x,
                rect.x + rect.width,
                containing.x,
                Some(containing.x + containing.width),
                margin_box,
                start_low,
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
                vertical_writing,
                block_right,
                rtl,
                item_vertical,
                item_block_right,
                item_rtl,
            );
            let spr_height = rect.height.unwrap_or(content_height);
            let margin_box = margin_top + block.height + margin_bottom;
            let target = aligned_axis_position(
                align,
                safe,
                rect.y,
                rect.y + spr_height,
                containing.y,
                containing.height.map(|height| containing.y + height),
                margin_box,
                start_low,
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
    let edges = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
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

/// Returns the physical range of one axis of a grid area used as the
/// containing block of an absolutely positioned child.
///
/// An `auto` line sits on the padding edge of the grid container, and a line
/// outside the explicit grid clamps to that edge. `reverse` means the axis
/// starts on its high physical side; `positions` are the physical starts of
/// the tracks.
#[allow(clippy::too_many_arguments)]
fn area_axis(
    start_text: &str,
    end_text: &str,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    row_axis: bool,
    positions: &[f32],
    sizes: &[f32],
    origin: f32,
    extent: f32,
    pad_start: f32,
    pad_end: f32,
    reverse: bool,
    explicit: usize,
) -> (f32, f32) {
    #[derive(Clone, Copy)]
    enum Place {
        Auto,
        Line(i32),
        Span(i32),
    }
    let place = |text: &str, end: bool| -> Place {
        match named_line(text, areas, end, row_axis) {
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

/// Reads the alignment of an absolutely positioned box on one physical axis.
///
/// Returns the logical alignment along the axis, its `safe` flag and whether
/// the axis starts on its low physical side. `axis_vertical` says whether the
/// physical axis is the vertical one; the property tells which logical axis it
/// belongs to.
#[allow(clippy::too_many_arguments)]
fn abspos_axis(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    fallback: Align,
    axis_vertical: bool,
    container_vertical: bool,
    container_block_right: bool,
    container_rtl: bool,
    item_vertical: bool,
    item_block_right: bool,
    item_rtl: bool,
) -> (Align, bool, bool) {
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
        if fallback == Align::Stretch {
            Align::Start
        } else {
            fallback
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

/// Computes the physical margin-box start of a statically aligned box.
///
/// The static-position rectangle `[spr0, spr1]` and the original containing
/// block `[cb0, cb1]` first give an inset-modified containing block, as CSS
/// Position §3.5.1 does; the box then aligns inside it. A `safe` box that
/// overflows that rectangle falls back to its start edge.
#[allow(clippy::too_many_arguments)]
fn aligned_axis_position(
    align: Align,
    safe: bool,
    spr0: f32,
    spr1: f32,
    cb0: f32,
    cb1: Option<f32>,
    size: f32,
    start_low: bool,
) -> f32 {
    let spr_size = (spr1 - spr0).max(0.0);
    let place = |free: f32| -> f32 {
        let offset = match align {
            Align::Center => free / 2.0,
            Align::End => free,
            Align::Start | Align::Stretch => 0.0,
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
        Align::Start | Align::Stretch => (spr_u0, cb_size),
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
            Align::Start | Align::Stretch => imcb0,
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
