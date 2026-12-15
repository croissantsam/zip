//! The gap rules of a flex container: their gaps and their geometry.
//!
//! A rule is painted in the gap between two items of one line (a column rule,
//! vertical) or between two lines (a row rule, horizontal). The layout records
//! the rectangle of each gap and the line style; the painter centres the line
//! of the rule inside that rectangle. A gap is measured between the margin
//! boxes of its two neighbours, so a space shared by `justify-content` or
//! `align-content` is part of the gap, as the reference pages expect.
//!
//! `flow.rules` carries one entry per gap that has a rule on its axis. The
//! caller decides the axis: a row line pushes column rules, and the spaces
//! between row lines push row rules. A column container does the reverse.

use super::items::Item;
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles};

/// The margin box of one item along the gap axis: its two edges.
type Span = (f32, f32);

/// Returns one margin of an item, with `auto` counting as zero.
fn margin(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Returns the horizontal margin edges of the visible items of one line.
fn horizontal_spans(
    flow: &Flow<'_>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
) -> Vec<Span> {
    let mut spans: Vec<Span> = indices
        .iter()
        .filter_map(|&index| items.get(index))
        .filter(|item| !item.collapsed)
        .filter_map(|item| {
            let block = flow.boxes.get(item.start)?;
            let style = styles.get(item.node);
            let left = block.x - margin(style, PropertyId::MarginLeft, base);
            let right = block.x + block.width + margin(style, PropertyId::MarginRight, base);
            Some((left, right))
        })
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
}

/// Returns the vertical margin edges of the visible items of one line.
fn vertical_spans(
    flow: &Flow<'_>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
) -> Vec<Span> {
    let mut spans: Vec<Span> = indices
        .iter()
        .filter_map(|&index| items.get(index))
        .filter(|item| !item.collapsed)
        .filter_map(|item| {
            let block = flow.boxes.get(item.start)?;
            let style = styles.get(item.node);
            let top = block.y - margin(style, PropertyId::MarginTop, base);
            let bottom = block.y + block.height + margin(style, PropertyId::MarginBottom, base);
            Some((top, bottom))
        })
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
}

/// Pushes the vertical rules between adjacent spans of one row line.
fn column_rules(
    rules: &mut Vec<Rule>,
    rule: Option<crate::flex_style::GapRule>,
    spans: &[Span],
    line_top: f32,
    line_height: f32,
) {
    let Some(rule) = rule else {
        return;
    };
    for pair in spans.windows(2) {
        let [first, second] = pair else {
            continue;
        };
        let (x, width) = gap(first.1, second.0);
        rules.push(Rule {
            x,
            y: line_top,
            width,
            height: line_height,
            horizontal: false,
            line_width: rule.width,
            color: rule.color,
            style: rule.style,
        });
    }
}

/// Pushes the horizontal rules of the spaces between lines.
fn row_rules(
    rules: &mut Vec<Rule>,
    rule: Option<crate::flex_style::GapRule>,
    gaps: &[Span],
    x: f32,
    width: f32,
) {
    let Some(rule) = rule else {
        return;
    };
    for &(start, end) in gaps {
        let (y, height) = gap(start, end);
        rules.push(Rule {
            x,
            y,
            width,
            height,
            horizontal: true,
            line_width: rule.width,
            color: rule.color,
            style: rule.style,
        });
    }
}

/// Returns one gap from the edge of the first box to the edge of the second.
///
/// A gap of zero keeps its middle; an overlap swaps its edges, so the recorded
/// rectangle is always positive and its centre is the point between the boxes.
fn gap(first: f32, second: f32) -> (f32, f32) {
    if second >= first {
        (first, second - first)
    } else {
        (second, first - second)
    }
}

/// Pushes the column rules of one row line into the flow.
#[allow(clippy::too_many_arguments)]
pub(super) fn row_line(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
    line_top: f32,
    line_height: f32,
) {
    let rule = crate::flex_style::rule(container, false);
    if rule.is_none() {
        return;
    }
    let spans = horizontal_spans(flow, styles, items, indices, base);
    column_rules(flow.rules, rule, &spans, line_top, line_height);
}

/// Pushes the row rules between adjacent row lines into the flow.
pub(super) fn between_rows(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    lines: &[(f32, f32)],
    x: f32,
    width: f32,
) {
    let rule = crate::flex_style::rule(container, true);
    if rule.is_none() {
        return;
    }
    let mut extents: Vec<Span> = lines
        .iter()
        .map(|&(top, height)| (top, top + height))
        .collect();
    extents.sort_by(|a, b| a.0.total_cmp(&b.0));
    let gaps: Vec<Span> = extents
        .windows(2)
        .filter_map(|pair| {
            let first = pair.first()?;
            let second = pair.get(1)?;
            Some((first.1, second.0))
        })
        .collect();
    row_rules(flow.rules, rule, &gaps, x, width);
}

/// Pushes the row rules of one column line into the flow.
#[allow(clippy::too_many_arguments)]
pub(super) fn column_line(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
    line_left: f32,
    line_width: f32,
) {
    let rule = crate::flex_style::rule(container, true);
    if rule.is_none() {
        return;
    }
    let spans = vertical_spans(flow, styles, items, indices, base);
    let gaps: Vec<Span> = spans
        .windows(2)
        .map(|pair| (pair[0].1, pair[1].0))
        .collect();
    row_rules(flow.rules, rule, &gaps, line_left, line_width);
}

/// Pushes the column rules between adjacent column lines into the flow.
pub(super) fn between_columns(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    lines: &[(f32, f32)],
    top: f32,
    height: f32,
) {
    let rule = crate::flex_style::rule(container, false);
    let Some(rule) = rule else {
        return;
    };
    let mut spans = lines.to_vec();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let gaps: Vec<Span> = spans
        .windows(2)
        .map(|pair| (pair[0].0 + pair[0].1, pair[1].0))
        .collect();
    for (start, end) in gaps {
        let (x, width) = gap(start, end);
        flow.rules.push(Rule {
            x,
            y: top,
            width,
            height,
            horizontal: false,
            line_width: rule.width,
            color: rule.color,
            style: rule.style,
        });
    }
}
