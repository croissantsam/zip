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
mod fragments;
mod inline;
mod spanner;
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
        (Some(count), Some(by_width)) => count.min(by_width),
        (Some(count), None) => count,
        (None, Some(by_width)) => by_width,
        (None, None) => 1,
    }
}

/// Returns the number of columns of a shrink-to-fit multi-column box and its
/// column gap. A declared count with an automatic width widens the intrinsic
/// width of the box by that many columns.
pub(crate) fn intrinsic_columns(style: Option<&ComputedStyle<'_>>) -> (f32, f32) {
    let Some(style) = style else {
        return (1.0, 0.0);
    };
    if !is_multicol(Some(style)) {
        return (1.0, 0.0);
    }
    let count = style
        .get(PropertyId::ColumnCount)
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|count| *count > 1);
    let width_auto = length(Some(style), PropertyId::ColumnWidth)
        .is_none_or(|length| matches!(length, Length::Auto));
    let Some(count) = count.filter(|_| width_auto) else {
        return (1.0, 0.0);
    };
    let gap = column_gap(Some(style), 0.0);
    (count as f32, gap.max(0.0))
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
        // `normal` is one em of the element's own font.
        return crate::font_size_px(style).max(0.0);
    }
    flex_style::gap(Some(style), true, width, None)
}

/// Resolves the painted thickness of one column rule against the element font.
///
/// The shared rule reader resolves lengths with the root font size; a column
/// rule on a box with a larger font must use that box's font size instead.
pub(super) fn rule_width(
    style: Option<&ComputedStyle<'_>>,
    rule: &flex_style::GapRule,
    index: usize,
    count: usize,
) -> f32 {
    let Some(style) = style else {
        return rule.width_for(index, count - 1);
    };
    let column = style.get(PropertyId::ColumnRuleWidth).trim();
    let shared = style.get(PropertyId::RuleWidth).trim();
    let text = if column.is_empty()
        || column.eq_ignore_ascii_case(PropertyId::ColumnRuleWidth.initial())
    {
        shared
    } else {
        column
    };
    if text.is_empty() {
        return rule.width_for(index, count - 1);
    }
    if text.ends_with('%') {
        return 0.0;
    }
    if text.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if text.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if text.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    let font = crate::font_size_px(style);
    let lower = text.to_ascii_lowercase();
    let font_relative = ["em", "rem", "ex", "ch"]
        .iter()
        .any(|unit| lower.ends_with(unit));
    if font_relative {
        let width = crate::Length::read(text, font)
            .and_then(|length| length.resolve(font))
            .unwrap_or(0.0)
            .max(0.0);
        return rounded_rule_width(width);
    }
    if let Some(length) = crate::Length::read(text, font)
        && length.resolve(font).is_some_and(|value| value <= 0.0)
    {
        return 0.0;
    }
    rounded_rule_width(rule.width_for(index, count - 1))
}

/// Rounds a rule width the way the computed value rounds: fractions below one
/// pixel become one pixel, and larger fractional widths round down.
fn rounded_rule_width(width: f32) -> f32 {
    if width > 0.0 && width < 1.0 {
        1.0
    } else if width > 1.0 {
        width.floor()
    } else {
        width
    }
}

/// The relative-position shift of the multi-column box, applied to its rules.
pub(super) fn relative_rule_shift(
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
) -> (f32, f32) {
    if scheme(style) == Scheme::Relative {
        crate::flow::relative_shift(style, content.width, content.height)
    } else {
        (0.0, 0.0)
    }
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

/// Reports whether a multi-column container holds only inline content.
///
/// The inline path lays that content out at one column width. The caller then
/// skips its own inline pass so that the content is not laid out twice.
pub(crate) fn handles_inline(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
) -> bool {
    if !is_multicol(styles.get(parent)) {
        return false;
    }
    let Some(node) = document.node(parent) else {
        return false;
    };
    if crate::flow::inline_blocks::children(document, styles, parent)
        .iter()
        .any(|child| scheme(styles.get(*child)) != Scheme::Absolute)
    {
        return false;
    }
    !node.children().iter().any(|child| {
        let style = styles.get(*child);
        scheme(style) != Scheme::Absolute
            && (is_block_child(document, *child, styles)
                || flex::is_flex(style)
                || grid::is_grid(style))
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
    let children: Vec<NodeId> = crate::flow::inline_blocks::children(document, styles, parent)
        .into_iter()
        .filter(|child| {
            let child_style = styles.get(*child);
            scheme(child_style) != Scheme::Absolute
                && (is_block_child(document, *child, styles)
                    || flex::is_flex(child_style)
                    || grid::is_grid(child_style))
        })
        .collect();
    if children.is_empty() {
        if handles_inline(document, parent, styles) {
            return inline::layout_inline_multicol(
                document, parent, styles, content, containing, flow,
            );
        }
        return 0.0;
    }
    let wrapper_filters: Vec<[FilterOp; 4]> = children
        .iter()
        .map(|child| spanner::wrapper_filter(document, styles, parent, *child))
        .collect();
    let has_wrapper_filter = wrapper_filters
        .iter()
        .any(|filters| filters.iter().any(|op| !matches!(op, FilterOp::None)));
    // A filtered inline wrapper around a spanner keeps the spanner in the
    // column flow and filters its pixels, instead of spanning the columns.
    if !has_wrapper_filter && let Some(spanners) = spanner::flatten(document, styles, &children) {
        return layout_spanners(
            document, styles, parent, &spanners, content, containing, flow,
        );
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
    let mut spans: Vec<fragments::Span> = Vec::new();
    let mut break_rules = false;
    let mut laid: Vec<NodeId> = Vec::new();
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
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        for (child_index, &child) in children.iter().enumerate() {
            let child_style = styles.get(child);
            if scheme(child_style) == Scheme::Absolute {
                continue;
            }
            let margin_top = outer_top_margin(document, child, styles, column_width);
            laid.push(child);
            let box_start = local.boxes.len();
            let run_start = local.runs.len();
            let rule_start = local.rules.len();
            let border_top = top + margin_top;
            let height = layout_block(
                document,
                child,
                styles,
                BlockPlace {
                    border_top,
                    parent: column,
                    containing,
                },
                &mut local,
            );
            if let Some(filters) = wrapper_filters.get(child_index) {
                for op in *filters {
                    if matches!(op, FilterOp::None) {
                        continue;
                    }
                    if let Some(block) = local.boxes.get_mut(box_start)
                        && let Some(slot) = block
                            .filter
                            .iter_mut()
                            .find(|slot| matches!(slot, FilterOp::None))
                    {
                        *slot = op;
                    }
                }
            }
            let margin_bottom =
                vertical_margin(child_style, PropertyId::MarginBottom, column_width);
            let (before, after, avoid_inside, monolithic) = fragments::span_breaks(styles, child);
            break_rules |=
                float::side(child_style).is_none() && fragments::constrained(styles, child);
            let inner = local.boxes[box_start..]
                .iter()
                .filter(|block| block.y > border_top + 0.5 && block.y < border_top + height - 0.5)
                .count();
            let splittable = local.runs[run_start..]
                .iter()
                .any(|run| run.glyph.is_some() || run.color[3] > 0)
                || inner >= 2;
            spans.push(fragments::Span {
                box_start,
                box_end: local.boxes.len(),
                run_start,
                run_end: local.runs.len(),
                rule_start,
                rule_end: local.rules.len(),
                top: border_top,
                height,
                before,
                after,
                avoid_inside,
                monolithic,
                splittable,
            });
            top = border_top + height + margin_bottom;
        }
        total_height = top - content.y;
        flow.static_positions
            .extend(local.static_positions.iter().copied());
    }
    if total_height <= 0.0 {
        return 0.0;
    }
    let column_height = content.height.unwrap_or(total_height);
    // A break-avoid group or a child that avoids a break inside it cannot be
    // split across columns, so balancing cannot make a column shorter than
    // that group. Without this floor an auto-height container shrinks below
    // its unbreakable content and leaves a gap.
    let mut floor = 0.0f32;
    if break_rules {
        let mut group = 0.0f32;
        let mut joined = 0usize;
        for (index, span) in spans.iter().enumerate() {
            let joins = index > 0
                && (span.before == fragments::Break::Avoid
                    || spans[index - 1].after == fragments::Break::Avoid);
            if joins {
                group += span.height;
                joined += 1;
            } else {
                if joined > 0 {
                    floor = floor.max(group);
                }
                group = span.height;
                joined = 0;
            }
            if span.avoid_inside || span.monolithic {
                floor = floor.max(span.height);
            }
        }
        if joined > 0 {
            floor = floor.max(group);
        }
        // A break-before or break-after avoid joins children into groups that
        // no column may split. Balance above the height needed to pack those
        // groups into the columns in order.
        if count > 1 && !spans.is_empty() {
            floor = floor.max(break_avoid_pack_height(&spans, count));
        }
        // An unbreakable child can only hold a fragmentainer back up to the
        // block size that the parent makes available; inside a shorter outer
        // column its `avoid` becomes best-effort and balancing still splits it.
        let available = document
            .node(parent)
            .and_then(|node| node.parent())
            .and_then(|grand| styles.get(grand))
            .and_then(|style| match length(Some(style), PropertyId::Height) {
                Some(Length::Px(value)) => Some(value),
                Some(declared) => declared.resolve(0.0),
                None => None,
            })
            .filter(|value| *value > 0.0);
        if let Some(limit) = available {
            floor = floor.min(limit);
        }
    }
    let wraps = style.is_some_and(|style| {
        style
            .get(PropertyId::ColumnWrap)
            .trim()
            .eq_ignore_ascii_case("wrap")
    });
    let declared_height = length(style, PropertyId::ColumnHeight)
        .and_then(|declared| declared.resolve(content.height.unwrap_or(0.0)))
        .filter(|height| *height > 0.0);
    let row_gap = flex_style::gap(
        style,
        false,
        content.width,
        Some(content.height.unwrap_or(0.0)),
    );
    let balanced = column_height.min((total_height / count as f32).max(floor).max(1.0));
    // A child that avoids a break inside it, is monolithic, or lays out its
    // own flex, grid or table tracks cannot balance below its needed height,
    // so a constrained container keeps its full column height for the break
    // to be honoured.
    let rigid = spans.iter().zip(laid.iter()).any(|(span, child)| {
        if span.avoid_inside || span.monolithic {
            return true;
        }
        let display = styles.get(*child).map_or(String::new(), |style| {
            style.get(PropertyId::Display).trim().to_ascii_lowercase()
        });
        matches!(
            display.as_str(),
            "flex" | "inline-flex" | "grid" | "inline-grid" | "table" | "inline-table"
        )
    });
    // An unconstrained-height container with `column-fill: auto` still
    // balances the columns before a column-spanning child, so the content
    // before the spanner does not stretch into columns past the container.
    let has_spanner = children
        .iter()
        .any(|child| spanner::is_spanner(styles.get(*child)));
    let balance_before_spanner = has_spanner && content.height.is_none();
    let auto_fill = fill_auto(style) && !balance_before_spanner;
    let base_height = declared_height.unwrap_or(column_height);
    let fragment_height =
        if declared_height.is_some() || auto_fill || (content.height.is_some() && rigid) {
            base_height.max(1.0)
        } else {
            balanced.max(1.0)
        };
    let in_flow_fragments = if wraps {
        ((total_height / fragment_height).ceil() as usize).max(1)
    } else {
        ((total_height / fragment_height).ceil() as usize).clamp(1, count)
    };
    // Out-of-flow children do not give the container height, but their pieces
    // still go to the fragmentainers their offsets name. With `column-fill:
    // auto` the fragmentainers they need are added in the inline direction,
    // even past the declared count.
    let mut extent = total_height;
    for block in &boxes {
        extent = extent.max(block.y + block.height - content.y);
    }
    for run in &runs {
        extent = extent.max(run.y + run.height - content.y);
    }
    let needed = ((extent / fragment_height).ceil() as usize).max(1);
    let mut fragments = if auto_fill || wraps {
        needed.max(in_flow_fragments)
    } else {
        in_flow_fragments.max(needed.min(count))
    };
    let columns_per_row = count.max(1);
    let fragment_origin = |index: usize| -> (f32, f32) {
        if wraps {
            let column = index % columns_per_row;
            let row = index / columns_per_row;
            (
                column as f32 * (column_width + gap),
                row as f32 * (fragment_height + row_gap),
            )
        } else {
            (index as f32 * (column_width + gap), 0.0)
        }
    };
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
                        document, *child, parent, styles, content.y, content, containing, flow,
                    );
                }
            }
        }
        return total_height;
    }
    for (span, child) in spans.iter().zip(laid.iter()) {
        let style = styles.get(*child);
        if flex::is_flex(style)
            && flex_style::Axis::read(style).is_row()
            && flex_style::Wrap::read(style).wraps()
            && span.box_end > span.box_start + 1
        {
            flex_frag::truncate_row_gaps(
                &mut boxes[span.box_start + 1..span.box_end],
                content.y,
                fragment_height,
            );
        }
    }
    let row_flex_items: Option<Vec<BlockBox>> = flex_child.and_then(|child| {
        let style = styles.get(child);
        if flex::is_flex(style) && flex_style::Axis::read(style).is_row() && !boxes.is_empty() {
            Some(boxes[1..].to_vec())
        } else {
            None
        }
    });
    let mut used_height;
    if row_flex_items.is_none() && break_rules {
        let mut count_used = fragments;
        let placements = fragments::place(&spans, fragment_height, &mut count_used);
        let count_used = count_used.max(fragments);
        used_height = 0.0f32;
        for slot in &placements {
            for piece in slot {
                used_height = used_height.max(piece.dest + piece.source_end - piece.source_start);
            }
        }
        for index in 0..count_used {
            let (dx, dy) = fragment_origin(index);
            for (slot, span) in spans.iter().enumerate() {
                for piece in placements[slot]
                    .iter()
                    .filter(|piece| piece.fragment == index)
                {
                    let src_top = span.top + piece.source_start;
                    let src_bottom = span.top + piece.source_end;
                    for block in &boxes[span.box_start..span.box_end] {
                        let mut copy = *block;
                        if block.height > 0.0 {
                            let top_clipped = block.y.max(src_top);
                            let bottom_clipped = (block.y + block.height).min(src_bottom);
                            if bottom_clipped - top_clipped <= 0.0 && block.y >= src_bottom - 0.01 {
                                continue;
                            }
                            copy.x += dx;
                            copy.y = content.y + dy + piece.dest + (top_clipped - src_top);
                            copy.height = (bottom_clipped - top_clipped).max(0.0);
                        } else {
                            let local =
                                (block.y - src_top).clamp(0.0, (src_bottom - src_top).max(0.0));
                            copy.x += dx;
                            copy.y = content.y + dy + piece.dest + local;
                        }
                        flow.boxes.push(copy);
                    }
                    for run in &runs[span.run_start..span.run_end] {
                        let top_clipped = run.y.max(src_top);
                        let bottom_clipped = (run.y + run.height).min(src_bottom);
                        if bottom_clipped - top_clipped <= 0.0 {
                            continue;
                        }
                        let mut copy = *run;
                        copy.x += dx;
                        copy.y = content.y + dy + piece.dest + (top_clipped - src_top);
                        copy.height = bottom_clipped - top_clipped;
                        flow.runs.push(copy);
                    }
                    for rule in &rules[span.rule_start..span.rule_end] {
                        let range = if !rule.horizontal
                            && let Some(items) = row_flex_items.as_deref()
                        {
                            flex_frag::clip_rule(rule, items, src_top, src_bottom)
                        } else {
                            Some((rule.y, rule.y + rule.height))
                        };
                        let Some((rule_y, rule_end)) = range else {
                            continue;
                        };
                        let rule_top = rule_y.max(src_top);
                        let rule_bottom = rule_end.min(src_bottom);
                        if rule_bottom - rule_top <= 0.0 {
                            continue;
                        }
                        let mut copy = *rule;
                        copy.x += dx;
                        copy.y = content.y + dy + piece.dest + (rule_top - src_top);
                        copy.height = (rule_bottom - rule_top).max(0.0);
                        flow.rules.push(copy);
                    }
                }
            }
        }
    } else {
        // A leaf box with only a background or a border has no break point
        // inside it. When it does not fit in the space left in a column, it
        // moves whole to the start of the next column, and the content after
        // it follows there. The whole stream after it shifts by the same
        // amount.
        let mut shift = 0.0f32;
        let mut span_shift = vec![0.0f32; spans.len()];
        for (index, span) in spans.iter().enumerate() {
            let leaf = span.box_end == span.box_start + 1
                && !runs[span.run_start..span.run_end]
                    .iter()
                    .any(|run| run.glyph.is_some() || run.color[3] > 0);
            let height = span.height.max(0.0);
            let top = span.top + shift;
            // Only a box with a border must keep its block-start edge whole:
            // a break that leaves just a strip of border is not allowed, so
            // the box moves to the next column instead.
            let bordered = boxes.get(span.box_start).is_some_and(|block| {
                block.border_width > 0.0 || block.border_top.is_some_and(|(width, _)| width > 0.0)
            });
            if leaf
                && bordered
                && !span.monolithic
                && height > 0.0
                && height <= fragment_height + 0.01
                && fragment_height > 0.01
            {
                let offset = (top - content.y).rem_euclid(fragment_height);
                if offset > 0.01 && offset + height > fragment_height + 0.01 {
                    shift += fragment_height - offset;
                }
            }
            span_shift[index] = shift;
        }
        if shift > 0.0 {
            let needed = (((extent + shift) / fragment_height).ceil() as usize).max(1);
            fragments = if auto_fill || wraps {
                fragments.max(needed)
            } else {
                fragments.max(needed.min(count))
            };
        }
        let mut box_shift = vec![0.0f32; boxes.len()];
        let mut run_shift = vec![0.0f32; runs.len()];
        let mut rule_shift = vec![0.0f32; rules.len()];
        for (span, value) in spans.iter().zip(span_shift.iter()) {
            for slot in &mut box_shift[span.box_start..span.box_end] {
                *slot = *value;
            }
            for slot in &mut run_shift[span.run_start..span.run_end] {
                *slot = *value;
            }
            for slot in &mut rule_shift[span.rule_start..span.rule_end] {
                *slot = *value;
            }
        }
        let stream_height = total_height + shift;
        used_height = if extent + shift > stream_height + 0.5 {
            stream_height
        } else {
            fragment_height.min(stream_height)
        };
        for index in 0..fragments {
            let top = content.y + index as f32 * fragment_height;
            let bottom = top + fragment_height;
            let (dx, dy) = fragment_origin(index);
            for (position, block) in boxes.iter().enumerate() {
                let block_y = block.y + box_shift[position];
                let box_top = block_y.max(top);
                let box_bottom = (block_y + block.height).min(bottom);
                let mut copy = *block;
                if block.height > 0.0 && box_bottom - box_top <= 0.0 {
                    continue;
                }
                copy.x += dx;
                copy.y = content.y + dy + (box_top - top);
                copy.height = (box_bottom - box_top).max(0.0);
                clip_fragment_borders(&mut copy, block, block_y, box_top, box_bottom);
                flow.boxes.push(copy);
            }
            for (position, run) in runs.iter().enumerate() {
                let run_y = run.y + run_shift[position];
                let run_top = run_y.max(top);
                let run_bottom = (run_y + run.height).min(bottom);
                if run_bottom - run_top <= 0.0 {
                    continue;
                }
                let mut copy = *run;
                copy.x += dx;
                copy.y = content.y + dy + (run_top - top);
                copy.height = run_bottom - run_top;
                flow.runs.push(copy);
            }
            for (position, rule) in rules.iter().enumerate() {
                let rule_y_shifted = rule.y + rule_shift[position];
                let range = if !rule.horizontal
                    && let Some(items) = row_flex_items.as_deref()
                {
                    flex_frag::clip_rule(rule, items, top, bottom)
                } else {
                    Some((rule_y_shifted, rule_y_shifted + rule.height))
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
                copy.y = content.y + dy + local_top;
                copy.height = local_bottom - local_top;
                flow.rules.push(copy);
            }
        }
    }
    if let Some(node) = document.node(parent) {
        for child in node.children() {
            if scheme(styles.get(*child)) == Scheme::Absolute {
                layout_absolute(
                    document, *child, parent, styles, content.y, content, containing, flow,
                );
            }
        }
    }
    if wraps {
        let rows = fragments.div_ceil(columns_per_row).max(1) as f32;
        used_height = used_height.max(rows * fragment_height + (rows - 1.0).max(0.0) * row_gap);
    }
    let (rx, ry) = relative_rule_shift(style, content);
    if let Some(rule) = flex_style::rule(style, false) {
        if wraps {
            let rows = fragments.div_ceil(columns_per_row).max(1);
            let cap_top = rule.cap_start.resolve(Some(row_gap));
            let cap_bottom = rule.cap_end.resolve(Some(row_gap));
            let join_top = rule.junction_start.resolve(Some(row_gap));
            let join_bottom = rule.junction_end.resolve(Some(row_gap));
            for row in 0..rows {
                let row_start = row * columns_per_row;
                let cols = fragments.saturating_sub(row_start).min(columns_per_row);
                let top = content.y + row as f32 * (fragment_height + row_gap) + ry;
                let inset_top = if row == 0 { cap_top } else { join_top };
                let inset_bottom = if row + 1 == rows {
                    cap_bottom
                } else {
                    join_bottom
                };
                let height = fragment_height - inset_top - inset_bottom;
                if height <= 0.0 {
                    continue;
                }
                for index in 0..cols.saturating_sub(1) {
                    let left = content.x + (index + 1) as f32 * column_width + index as f32 * gap;
                    let thickness = rule_width(style, &rule, index, cols);
                    if thickness <= 0.0 {
                        continue;
                    }
                    let width = gap.max(thickness);
                    flow.rules.push(Rule {
                        x: left + (gap - width) / 2.0 + rx,
                        y: top + inset_top,
                        width,
                        height,
                        horizontal: false,
                        line_width: thickness,
                        color: rule.color_for(index, cols.saturating_sub(1)),
                        style: rule.style,
                    });
                }
            }
        } else {
            let rule_height = content.height.unwrap_or(used_height.min(total_height));
            let inset_top = rule.cap_start.resolve(None);
            let inset_bottom = rule.cap_end.resolve(None);
            let height = rule_height - inset_top - inset_bottom;
            for index in 0..count.saturating_sub(1) {
                let left = content.x + (index + 1) as f32 * column_width + index as f32 * gap;
                let thickness = rule_width(style, &rule, index, count);
                if thickness <= 0.0 || height <= 0.0 {
                    continue;
                }
                let width = gap.max(thickness);
                flow.rules.push(Rule {
                    x: left + (gap - width) / 2.0 + rx,
                    y: content.y + ry + inset_top,
                    width,
                    height,
                    horizontal: false,
                    line_width: thickness,
                    color: rule.color_for(index, count - 1),
                    style: rule.style,
                });
            }
        }
    }
    if wraps && let Some(rule) = flex_style::rule(style, true) {
        let rows = fragments.div_ceil(columns_per_row).max(1);
        for index in 0..rows.saturating_sub(1) {
            let thickness = rule.width_for(index, rows.saturating_sub(1));
            if thickness <= 0.0 {
                continue;
            }
            let row_start = (index + 1) * columns_per_row;
            let below = fragments.saturating_sub(row_start).min(columns_per_row);
            let span = columns_per_row.min(below).max(1);
            let span_width = span as f32 * column_width + span.saturating_sub(1) as f32 * gap;
            let height = row_gap.max(thickness);
            let inset_left = rule.cap_start.resolve(Some(gap));
            let inset_right = rule.cap_end.resolve(Some(gap));
            let width = span_width - inset_left - inset_right;
            if width <= 0.0 {
                continue;
            }
            let top = content.y
                + (index + 1) as f32 * fragment_height
                + index as f32 * row_gap
                + (row_gap - height) / 2.0
                + ry;
            flow.rules.push(Rule {
                x: content.x + rx + inset_left,
                y: top,
                width,
                height,
                horizontal: true,
                line_width: thickness,
                color: rule.color_for(index, rows.saturating_sub(1)),
                style: rule.style,
            });
        }
    }
    used_height.min(total_height).max(0.0)
}

/// Drops the borders of a block that the fragment boundary cuts away.
///
/// A fragment keeps its block-start border only when it holds the original
/// start edge, and its block-end border only when it holds the original end
/// edge. A uniform border becomes per-side bands so each fragment paints the
/// sides it owns. Rounded corners stay on whole boxes only.
fn clip_fragment_borders(
    copy: &mut BlockBox,
    block: &BlockBox,
    block_y: f32,
    box_top: f32,
    box_bottom: f32,
) {
    let start_cut = box_top > block_y + 0.5;
    let end_cut = box_bottom < block_y + block.height - 0.5;
    if !start_cut && !end_cut {
        return;
    }
    let plain = copy.border_radius == 0.0
        && copy
            .border_radii
            .iter()
            .all(|radii| radii[0] == 0.0 && radii[1] == 0.0);
    if plain
        && copy.border_left.is_none()
        && copy.border_right.is_none()
        && let (Some(color), true) = (copy.border_color, copy.border_width > 0.0)
    {
        let width = copy.border_width;
        copy.border_width = 0.0;
        copy.border_color = None;
        copy.border_style = BorderStyle::None;
        copy.border_left = Some((width, color));
        copy.border_right = Some((width, color));
        copy.border_top = (!start_cut).then_some((width, color));
        copy.border_bottom = (!end_cut).then_some((width, color));
        return;
    }
    if start_cut {
        copy.border_top = None;
    }
    if end_cut {
        copy.border_bottom = None;
    }
}

/// Lays out a multi-column container whose block content is only spanners.
///
/// A spanner spans every column, so each one is laid out at the full content
/// width and the container stacks them in order, collapsing their margins.
fn layout_spanners(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    spanners: &[NodeId],
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut top = content.y;
    let mut pending_bottom: Option<f32> = None;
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
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        for &child in spanners {
            let child_style = styles.get(child);
            if scheme(child_style) == Scheme::Absolute {
                continue;
            }
            let margin_top = outer_top_margin(document, child, styles, content.width);
            let margin = match pending_bottom {
                Some(previous) => crate::margin::collapse(previous, margin_top),
                None => margin_top,
            };
            let border_top = top + margin;
            let start = local.boxes.len();
            let height = layout_block(
                document,
                child,
                styles,
                BlockPlace {
                    border_top,
                    parent: content,
                    containing,
                },
                &mut local,
            );
            let opacity = spanner::wrapper_opacity(document, styles, parent, child);
            let filters = spanner::wrapper_filter(document, styles, parent, child);
            if let Some(block) = local.boxes.get_mut(start) {
                block.opacity *= opacity;
                for op in filters {
                    if matches!(op, FilterOp::None) {
                        continue;
                    }
                    if let Some(slot) = block
                        .filter
                        .iter_mut()
                        .find(|slot| matches!(slot, FilterOp::None))
                    {
                        *slot = op;
                    }
                }
            }
            let margin_bottom =
                vertical_margin(child_style, PropertyId::MarginBottom, content.width);
            top = border_top + height;
            pending_bottom = Some(margin_bottom);
        }
        flow.static_positions
            .extend(local.static_positions.iter().copied());
        if let Some(node) = document.node(parent) {
            for child in node.children() {
                if scheme(styles.get(*child)) == Scheme::Absolute {
                    layout_absolute(
                        document, *child, parent, styles, content.y, content, containing, flow,
                    );
                }
            }
        }
    }
    flow.boxes.extend(boxes);
    flow.runs.extend(runs);
    flow.rules.extend(rules);
    (top - content.y).max(0.0)
}

/// Returns the smallest column height that packs the break-avoid groups of a
/// multi-column box into `count` columns in order.
fn break_avoid_pack_height(spans: &[fragments::Span], count: usize) -> f32 {
    let mut groups = Vec::with_capacity(spans.len());
    let mut current = 0.0f32;
    for (index, span) in spans.iter().enumerate() {
        let joins = index > 0
            && (span.before == fragments::Break::Avoid
                || spans[index - 1].after == fragments::Break::Avoid);
        if joins {
            current += span.height;
        } else {
            if index > 0 {
                groups.push(current);
            }
            current = span.height;
        }
    }
    groups.push(current);
    let total: f32 = groups.iter().sum();
    let widest = groups.iter().copied().fold(0.0f32, f32::max);
    let columns = |height: f32| -> usize {
        let mut used = 1usize;
        let mut filled = 0.0f32;
        for group in &groups {
            if filled > 0.0 && filled + group > height + 0.001 {
                used += 1;
                filled = 0.0;
            }
            filled += group;
        }
        used
    };
    let mut low = widest.max(total / count as f32);
    let mut high = total.max(low);
    for _ in 0..24 {
        let middle = (low + high) / 2.0;
        if columns(middle) <= count {
            high = middle;
        } else {
            low = middle;
        }
    }
    high
}
