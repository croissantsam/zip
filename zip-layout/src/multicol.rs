//! Multi-column containers whose block child is fragmented across columns.
//!
//! The slice reads `column-count`, `column-width`, `column-gap` and
//! `column-fill`. A block child is laid out at the width of one column and its
//! boxes and gap rules are cut at the fragment boundaries. A child with a
//! definite height is cut into strips; a child with an automatic height is cut
//! between its lines when they fit.

use crate::*;
use zip_dom::{Document, NodeId};

mod flex_frag;
use zip_style::ComputedStyles;

/// Reports whether the style declares a multi-column container.
pub(crate) fn is_multicol(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let count = style.get(PropertyId::ColumnCount).trim();
    let width = style.get(PropertyId::ColumnWidth).trim();
    (!count.is_empty() && !count.eq_ignore_ascii_case("auto"))
        || (!width.is_empty() && !width.eq_ignore_ascii_case("auto"))
}

/// Reads the column count, falling back to the width for a number of columns.
fn column_count(style: Option<&ComputedStyle<'_>>, width: f32, gap: f32) -> usize {
    let Some(style) = style else {
        return 1;
    };
    let declared = style
        .get(PropertyId::ColumnCount)
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|count| *count > 0);
    let by_width = length(Some(style), PropertyId::ColumnWidth)
        .and_then(|length| length.resolve(width))
        .filter(|column| *column > 0.0)
        .map(|column| ((width + gap) / (column + gap)).floor() as usize)
        .filter(|count| *count > 0);
    match (declared, by_width) {
        (Some(count), _) => count,
        (None, Some(by_width)) => by_width,
        (None, None) => 1,
    }
}

/// Reads the gap between two columns; `normal` is one em, 16 pixels.
fn column_gap(style: Option<&ComputedStyle<'_>>, width: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    if style
        .get(PropertyId::ColumnGap)
        .trim()
        .eq_ignore_ascii_case("normal")
    {
        return 16.0;
    }
    flex_style::gap(Some(style), true, width, None)
}

/// Reads `column-fill`; `auto` fills each column before the next.
fn fill_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::ColumnFill)
            .trim()
            .eq_ignore_ascii_case("auto")
    })
}

/// Lays out the block children of a multi-column container.
pub(crate) fn layout_multicol(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(parent);
    let gap = column_gap(style, content.width);
    let count = column_count(style, content.width, gap);
    let column_width =
        ((content.width - gap * (count.saturating_sub(1)) as f32) / count as f32).max(0.0);
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    let children: Vec<NodeId> = node
        .children()
        .iter()
        .copied()
        .filter(|child| {
            let child_style = styles.get(*child);
            is_block_child(document, *child, styles)
                || flex::is_flex(child_style)
                || grid::is_grid(child_style)
        })
        .collect();
    if children.is_empty() {
        return 0.0;
    }
    let column = ContentRect {
        x: content.x,
        y: content.y,
        width: column_width,
        height: content.height,
    };
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut top = content.y;
    let total_height;
    {
        let mut local = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: flow.side_borders,
            defer_absolute: flow.defer_absolute,
            viewport: flow.viewport,
            fonts: flow.fonts,
            image_sizes: flow.image_sizes,
            image_urls: flow.image_urls,
            svg: flow.svg,
        };
        for &child in &children {
            let child_style = styles.get(child);
            if scheme(child_style) == Scheme::Absolute {
                continue;
            }
            let margin_top = outer_top_margin(document, child, styles, column_width);
            let height = layout_block(
                document,
                child,
                styles,
                BlockPlace {
                    border_top: top + margin_top,
                    parent: column,
                    containing,
                },
                &mut local,
            );
            let margin_bottom =
                vertical_margin(child_style, PropertyId::MarginBottom, column_width);
            top += height + margin_top + margin_bottom;
        }
        total_height = top - content.y;
    }
    if total_height <= 0.0 {
        return 0.0;
    }
    let column_height = content.height.unwrap_or(total_height);
    let fragment_height = if fill_auto(style) {
        column_height.max(1.0)
    } else {
        let balanced = total_height / count as f32;
        column_height.min(balanced.max(1.0))
    };
    let fragments = ((total_height / fragment_height).ceil() as usize).clamp(1, count);
    let flow_children: Vec<NodeId> = children
        .iter()
        .copied()
        .filter(|child| scheme(styles.get(*child)) != Scheme::Absolute)
        .collect();
    let flex_child = (flow_children.len() == 1).then_some(flow_children[0]);
    let stretch_lines = flex_child.is_some_and(|child| {
        document.node(child).is_some_and(|node| {
            node.children().iter().any(|item| {
                scheme(styles.get(*item)) != Scheme::Absolute
                    && matches!(
                        length(styles.get(*item), PropertyId::Width),
                        Some(Length::Auto) | None
                    )
            })
        })
    });
    if let Some(child) = flex_child
        && flex_frag::fragment(
            styles,
            child,
            flex_frag::Columns {
                content,
                column_width,
                gap,
                count,
                fill_auto: fill_auto(style),
            },
            stretch_lines,
            &boxes,
            &rules,
            flow,
        )
    {
        if let Some(node) = document.node(parent) {
            for child in node.children() {
                if scheme(styles.get(*child)) == Scheme::Absolute {
                    layout_absolute(
                        document, *child, styles, content.y, content, containing, flow,
                    );
                }
            }
        }
        return total_height;
    }
    let row_flex_items: Option<Vec<BlockBox>> = flex_child.and_then(|child| {
        let style = styles.get(child);
        if flex::is_flex(style) && flex_style::Axis::read(style).is_row() && !boxes.is_empty() {
            Some(boxes[1..].to_vec())
        } else {
            None
        }
    });
    let mut used: f32 = 0.0;
    for index in 0..fragments {
        let top = content.y + index as f32 * fragment_height;
        let bottom = top + fragment_height;
        let dx = index as f32 * (column_width + gap);
        for block in &boxes {
            let box_top = block.y.max(top);
            let box_bottom = (block.y + block.height).min(bottom);
            let mut copy = *block;
            if block.height > 0.0 && box_bottom - box_top <= 0.0 {
                continue;
            }
            copy.x += dx;
            copy.y = box_top - top;
            copy.height = (box_bottom - box_top).max(0.0);
            flow.boxes.push(copy);
        }
        for run in &runs {
            let run_top = run.y.max(top);
            let run_bottom = (run.y + run.height).min(bottom);
            if run_bottom - run_top <= 0.0 {
                continue;
            }
            let mut copy = *run;
            copy.x += dx;
            copy.y = run_top - top;
            copy.height = run_bottom - run_top;
            flow.runs.push(copy);
        }
        for rule in &rules {
            let range = if !rule.horizontal
                && let Some(items) = row_flex_items.as_deref()
            {
                flex_frag::clip_rule(rule, items, top, bottom)
            } else {
                Some((rule.y, rule.y + rule.height))
            };
            let Some((rule_y, rule_end)) = range else {
                continue;
            };
            let rule_top = rule_y.max(top);
            let rule_bottom = rule_end.min(bottom);
            if rule_bottom - rule_top <= 0.0 {
                continue;
            }
            let mut copy = *rule;
            let local_top = (rule_top - top).round();
            let local_bottom = (rule_bottom - top).round();
            if local_bottom - local_top <= 0.0 {
                continue;
            }
            copy.x += dx;
            copy.y = local_top;
            copy.height = local_bottom - local_top;
            flow.rules.push(copy);
        }
        used = used.max((bottom.min(content.y + total_height)) - content.y);
    }
    if let Some(node) = document.node(parent) {
        for child in node.children() {
            if scheme(styles.get(*child)) == Scheme::Absolute {
                layout_absolute(
                    document, *child, styles, content.y, content, containing, flow,
                );
            }
        }
    }
    used.min(total_height)
}
