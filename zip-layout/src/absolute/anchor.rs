//! Anchor lookup and the `anchor()` / `anchor-size()` functions.
//!
//! The layout does not keep a node-to-box map yet, so the border box of an
//! anchor element is measured here with a small stand-alone layout in the
//! content box of the positioned box's parent. That covers anchors that sit in
//! normal flow near the positioned box; an anchor that depends on a long run of
//! earlier blocks or on a separate laid-out ancestor can still be off.

use crate::*;
use std::cell::RefCell;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

thread_local! {
    static VISITING: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

/// Keeps a node out of the anchor lookup while its own box is measured.
struct Guard(u32);

impl Drop for Guard {
    fn drop(&mut self) {
        VISITING.with(|stack| {
            let popped = stack.borrow_mut().pop();
            debug_assert_eq!(popped, Some(self.0));
        });
    }
}

/// The border box of one anchor element in viewport pixels.
#[derive(Clone, Copy, Debug)]
pub(super) struct AnchorRect {
    pub(super) x: f32,
    pub(super) y: f32,
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) rtl: bool,
}

/// Reads the custom ident of `position-anchor`, when it names one.
fn position_anchor(style: &ComputedStyle<'_>) -> Option<String> {
    let text = style.get(PropertyId::PositionAnchor).trim();
    text.split(|c: char| c == ',' || c.is_whitespace())
        .find(|word| word.starts_with("--"))
        .map(ToOwned::to_owned)
}

/// Reads the anchor name from an `anchor(…)` or `anchor-size(…)` call.
fn call_name(text: &str) -> Option<String> {
    for marker in ["anchor-size(", "anchor("] {
        let Some(start) = text.find(marker) else {
            continue;
        };
        let inner = &text[start + marker.len()..];
        let inner = inner.split(')').next().unwrap_or(inner);
        if let Some(name) = inner
            .split(|c: char| c.is_whitespace() || c == ',')
            .find(|word| word.starts_with("--"))
        {
            return Some(name.to_owned());
        }
    }
    None
}

/// Returns the anchor element for one property of the positioned box.
#[allow(clippy::too_many_arguments)]
pub(super) fn anchor_for_property(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
    property: PropertyId,
) -> Option<AnchorRect> {
    let style = styles.get(target);
    let text = style.map(|s| s.get(property)).unwrap_or("");
    let name = call_name(text).or_else(|| style.and_then(position_anchor));
    let node = match name.as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )
}

/// Returns the anchor box named by `position-anchor`, or the first anchor.
pub(super) fn anchor_rect(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<AnchorRect> {
    let style = styles.get(target)?;
    let node = match position_anchor(style).as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )
}

/// Finds an element by one of its `anchor-name` values.
fn find_node(
    document: &Document,
    styles: &ComputedStyles<'_>,
    name: &str,
    skip: NodeId,
    scope: NodeId,
) -> Option<NodeId> {
    let matching = |node: NodeId| {
        styles.get(node).is_some_and(|style| {
            style
                .get(PropertyId::AnchorName)
                .split(',')
                .any(|part| part.trim().eq_ignore_ascii_case(name))
        })
    };
    nearest_named(document, styles, skip, scope, matching)
}

/// Returns the first element of the document that has an anchor name.
fn first_anchor(
    document: &Document,
    styles: &ComputedStyles<'_>,
    skip: NodeId,
    scope: NodeId,
) -> Option<NodeId> {
    let matching = |node: NodeId| {
        styles.get(node).is_some_and(|style| {
            style
                .get(PropertyId::AnchorName)
                .split(',')
                .any(|part| part.trim().starts_with("--"))
        })
    };
    nearest_named(document, styles, skip, scope, matching)
}

/// Picks the named element closest to the target in document order.
///
/// Repeated anchor names in separate subtrees are common, so the last match
/// before the target wins, and the nearest match after it is the fallback.
fn nearest_named(
    document: &Document,
    _styles: &ComputedStyles<'_>,
    target: NodeId,
    scope: NodeId,
    matching: impl Fn(NodeId) -> bool,
) -> Option<NodeId> {
    let mut order: Vec<NodeId> = Vec::new();
    let mut stack = vec![scope];
    while let Some(node) = stack.pop() {
        order.push(node);
        if let Some(current) = document.node(node) {
            stack.extend(current.children().iter().rev().copied());
        }
    }
    let target_index = order.iter().position(|node| *node == target)?;
    let mut before = None;
    let mut after = None;
    for (index, node) in order.iter().enumerate() {
        if *node == target || !matching(*node) {
            continue;
        }
        if index < target_index {
            before = Some(*node);
        } else if after.is_none() {
            after = Some(*node);
        }
    }
    before.or(after)
}

/// Measures the border box of one anchor element.
fn measure(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    node: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<AnchorRect> {
    let _ = parent_node;
    let already = VISITING.with(|stack| stack.borrow().contains(&node.get()));
    if already {
        return None;
    }
    VISITING.with(|stack| stack.borrow_mut().push(node.get()));
    let _guard = Guard(node.get());
    let style = styles.get(node);
    let margin_top = margin_px(style, PropertyId::MarginTop, parent.width);
    let parent_height = parent.height.or(containing.height);
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut image_urls = Vec::new();
    let mut svg = Vec::new();
    let mut temp = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: false,
        defer_absolute: false,
        viewport: flow.viewport,
        fonts: flow.fonts,
        image_sizes: flow.image_sizes,
        image_urls: &mut image_urls,
        svg: &mut svg,
        clamp: ClampFlow::default(),
        static_positions: Vec::new(),
    };
    let inner_parent = ContentRect {
        x: parent.x,
        y: parent.y,
        width: parent.width,
        height: parent_height,
    };
    let inner_containing = Containing {
        x: parent.x,
        y: parent.y,
        width: parent.width,
        height: parent_height.or(containing.height),
        owner: containing.owner,
    };
    if crate::scheme(style) == Scheme::Absolute {
        let anchor_containing = Containing {
            x: containing.x,
            y: containing.y,
            width: containing.width,
            height: parent_height.or(containing.height),
            owner: containing.owner,
        };
        super::layout_absolute(
            document,
            node,
            parent_node,
            styles,
            parent.y + margin_top,
            inner_parent,
            anchor_containing,
            &mut temp,
        );
    } else {
        let place = BlockPlace {
            border_top: parent.y + margin_top,
            parent: inner_parent,
            containing: inner_containing,
        };
        crate::flow::layout_block(document, node, styles, place, &mut temp);
    }
    let first = temp.boxes.first().copied()?;
    let mut x = first.x;
    let mut y = first.y;
    let width = first.width;
    let height = first.height;
    if crate::scheme(style) == Scheme::Relative {
        let offsets = crate::offsets(style, parent.width, parent_height);
        x += offsets
            .left
            .or_else(|| offsets.right.map(|value| -value))
            .unwrap_or(0.0);
        y += offsets
            .top
            .or_else(|| offsets.bottom.map(|value| -value))
            .unwrap_or(0.0);
    }
    // A transform on the anchor moves its border box; anchor queries use the
    // transformed box, so map the four corners and take their bounds.
    let mut width = width;
    let mut height = height;
    if let Some(transform) =
        style.and_then(|computed| crate::transform::of(Some(computed), width, height))
    {
        let corners = [(0.0, 0.0), (width, 0.0), (0.0, height), (width, height)];
        let mut x0 = f32::INFINITY;
        let mut y0 = f32::INFINITY;
        let mut x1 = f32::NEG_INFINITY;
        let mut y1 = f32::NEG_INFINITY;
        for (u, v) in corners {
            let px = transform.a * u + transform.c * v + transform.e;
            let py = transform.b * u + transform.d * v + transform.f;
            x0 = x0.min(px);
            y0 = y0.min(py);
            x1 = x1.max(px);
            y1 = y1.max(py);
        }
        if x0.is_finite() && y0.is_finite() && x1.is_finite() && y1.is_finite() {
            x += x0;
            y += y0;
            width = x1 - x0;
            height = y1 - y0;
        }
    }
    let rtl = style.is_some_and(|computed| {
        computed
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });
    Some(AnchorRect {
        x,
        y,
        width,
        height,
        rtl,
    })
}

impl AnchorRect {
    /// Returns the coordinate of one anchor side.
    fn side(&self, word: &str) -> Option<f32> {
        match word.to_ascii_lowercase().as_str() {
            "top" => Some(self.y),
            "bottom" => Some(self.y + self.height),
            "left" => Some(self.x),
            "right" => Some(self.x + self.width),
            "center" => None,
            "start" => Some(if self.rtl {
                self.x + self.width
            } else {
                self.x
            }),
            "end" => Some(if self.rtl {
                self.x
            } else {
                self.x + self.width
            }),
            _ => None,
        }
    }
}

/// Splits the first `name(…)` call out of `text`.
///
/// Returns the inside of the call and the text around it, so a call inside
/// `calc()` can still contribute the rest of the sum.
fn call_parts<'a>(text: &'a str, name: &str) -> Option<(&'a str, String)> {
    let lower = text.to_ascii_lowercase();
    let start = lower.find(name)?;
    let before = text.get(..start)?;
    let rest = text.get(start + name.len()..)?;
    let mut depth = 1usize;
    let mut end = None;
    for (index, ch) in rest.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    end = Some(index);
                    break;
                }
            }
            _ => {}
        }
    }
    let end = end?;
    let inner = rest.get(..end)?;
    let after = rest.get(end + 1..)?;
    Some((inner, format!("{before} {after}")))
}

/// Reads the length terms outside an anchor call, as in `calc(anchor(…) + 5px)`.
fn outside_offset(text: &str, base: f32, font: f32) -> f32 {
    let mut total = 0.0;
    let mut sign = 1.0f32;
    let mut token = String::new();
    let flush = |token: &mut String, sign: &mut f32, total: &mut f32| {
        let word = token.trim_matches(|c: char| c == '(' || c == ')').trim();
        if !word.is_empty()
            && let Some(value) = offset_px(word, base, *sign * font)
        {
            *total += *sign * value;
        }
        token.clear();
        *sign = 1.0;
    };
    for ch in text.chars() {
        if ch == '+' || ch == '-' {
            flush(&mut token, &mut sign, &mut total);
            sign = if ch == '-' { -1.0 } else { 1.0 };
        } else if ch.is_whitespace() || ch == '(' || ch == ')' || ch == ',' {
            flush(&mut token, &mut sign, &mut total);
        } else {
            token.push(ch);
        }
    }
    flush(&mut token, &mut sign, &mut total);
    total
}

/// Resolves one length or percentage offset in an anchor function.
fn offset_px(word: &str, base: f32, font: f32) -> Option<f32> {
    let word = word.trim();
    if word.is_empty() {
        return Some(0.0);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    crate::pixel(word)
        .or_else(|| crate::Length::read(word, font).and_then(|length| length.resolve(font)))
}

/// Resolves `anchor(…)` in an inset property to its value in CSS pixels from
/// the containing block edge, or `None` when the property has no anchor call.
pub(super) fn inset(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    rect: Option<AnchorRect>,
    containing: Containing,
) -> Option<f32> {
    let style = style?;
    let (inner, outside) = call_parts(style.get(property), "anchor(")?;
    let rect = rect?;
    let font = font_size_px(style);
    let horizontal = matches!(property, PropertyId::Left | PropertyId::Right);
    let base = if horizontal {
        containing.width
    } else {
        containing.height.unwrap_or(0.0)
    };
    let mut side_value = None;
    let mut offset = outside_offset(&outside, base, font);
    for word in inner.split(|c: char| c.is_whitespace() || c == ',') {
        let word = word.trim();
        if word.is_empty() || word.starts_with("--") {
            continue;
        }
        let word = if word.eq_ignore_ascii_case("outside") {
            match property {
                PropertyId::Top => "bottom",
                PropertyId::Bottom => "top",
                PropertyId::Left => "right",
                PropertyId::Right => "left",
                _ => word,
            }
        } else if word.eq_ignore_ascii_case("inside") {
            match property {
                PropertyId::Top => "top",
                PropertyId::Bottom => "bottom",
                PropertyId::Left => "left",
                PropertyId::Right => "right",
                _ => word,
            }
        } else {
            word
        };
        if let Some(value) = rect.side(word) {
            side_value = Some(value);
        } else if let Some(value) = offset_px(word, base, font) {
            offset += value;
        }
    }
    let value = match side_value {
        Some(side) => side + offset,
        None => {
            let center = if horizontal {
                rect.x + rect.width / 2.0
            } else {
                rect.y + rect.height / 2.0
            };
            center + offset
        }
    };
    match property {
        PropertyId::Left => Some(value - containing.x),
        PropertyId::Right => Some(containing.x + containing.width - value),
        PropertyId::Top => Some(value - containing.y),
        PropertyId::Bottom => Some(containing.y + containing.height? - value),
        _ => None,
    }
}

/// Resolves `anchor-size(…)` in a size property to CSS pixels.
pub(super) fn size(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    rect: Option<AnchorRect>,
    base: f32,
) -> Option<f32> {
    let style = style?;
    let (inner, outside) = call_parts(style.get(property), "anchor-size(")?;
    let rect = rect?;
    let font = font_size_px(style);
    let mut value = None;
    let mut offset = outside_offset(&outside, base, font);
    for word in inner.split(|c: char| c.is_whitespace() || c == ',') {
        let word = word.trim();
        if word.is_empty() || word.starts_with("--") {
            continue;
        }
        match word.to_ascii_lowercase().as_str() {
            "width" | "inline" | "self-width" | "self-inline" => value = Some(rect.width),
            "height" | "block" | "self-height" | "self-block" => value = Some(rect.height),
            _ => {
                if let Some(extra) = offset_px(word, base, font) {
                    offset += extra;
                }
            }
        }
    }
    let value = value.unwrap_or(0.0) + offset;
    Some(value)
}

/// Reports whether an inset property names an `anchor()` call.
pub(super) fn inset_uses_anchor(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    style.is_some_and(|style| style.get(property).contains("anchor("))
}

/// Reports whether a size property names an `anchor-size()` call.
pub(super) fn size_uses_anchor(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    style.is_some_and(|style| style.get(property).contains("anchor-size("))
}

/// The containing block and default alignment of a `position-area` box.
#[derive(Clone, Copy, Debug)]
pub(super) struct Area {
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    anchor_center: [f32; 2],
    rows: (usize, usize),
    cols: (usize, usize),
    rtl: bool,
    /// Bounds of the containing block that auto safety keeps the box in.
    clip: Option<[f32; 4]>,
}

/// Which edge or center an aligned box uses in one axis.
#[derive(Clone, Copy)]
enum Align {
    Start,
    Center,
    End,
    AnchorCenter,
}

/// Maps one axis of a `position-area` keyword to a track range.
fn tracks(word: &str, vertical: bool, rtl: bool) -> Option<(usize, usize)> {
    let lower = word.to_ascii_lowercase();
    let flip = rtl && !vertical;
    let side = |start: usize, end: usize| -> Option<(usize, usize)> {
        if flip {
            Some((2 - end, 2 - start))
        } else {
            Some((start, end))
        }
    };
    match lower.as_str() {
        "center" => Some((1, 1)),
        "span-all" => Some((0, 2)),
        "top" | "y-start" if vertical => Some((0, 0)),
        "bottom" | "y-end" if vertical => Some((2, 2)),
        "span-top" | "span-y-start" if vertical => Some((0, 1)),
        "span-bottom" | "span-y-end" if vertical => Some((1, 2)),
        "block-start" | "span-block-start" if vertical => {
            if flip {
                Some((2, 2))
            } else if lower.starts_with("span") {
                Some((0, 1))
            } else {
                Some((0, 0))
            }
        }
        "block-end" | "span-block-end" if vertical => {
            if flip {
                Some((0, 0))
            } else if lower.starts_with("span") {
                Some((1, 2))
            } else {
                Some((2, 2))
            }
        }
        "left" if !vertical => Some((0, 0)),
        "right" if !vertical => Some((2, 2)),
        "span-left" if !vertical => Some((0, 1)),
        "span-right" if !vertical => Some((1, 2)),
        "start" | "span-start" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (0, 1)
            } else {
                (0, 0)
            };
            side(lo, hi)
        }
        "end" | "span-end" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (1, 2)
            } else {
                (2, 2)
            };
            side(lo, hi)
        }
        "inline-start" | "span-inline-start" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (0, 1)
            } else {
                (0, 0)
            };
            side(lo, hi)
        }
        "inline-end" | "span-inline-end" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (1, 2)
            } else {
                (2, 2)
            };
            side(lo, hi)
        }
        _ => None,
    }
}

/// Reads a `position-area` value into row and column track ranges.
fn selection(text: &str, rtl: bool) -> Option<((usize, usize), (usize, usize))> {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() || words.len() > 2 {
        return None;
    }
    if words.len() == 1 {
        let word = words[0];
        let lower = word.to_ascii_lowercase();
        if lower == "span-all" {
            return Some(((0, 2), (0, 2)));
        }
        if vertical_tracks(word) {
            return Some((tracks(word, true, rtl)?, (0, 2)));
        }
        if let Some(cols) = tracks(word, false, rtl) {
            return Some(((0, 2), cols));
        }
        return None;
    }
    let (first, second) = (words[0], words[1]);
    let first_vertical = vertical_tracks(first);
    let second_vertical = vertical_tracks(second);
    if first_vertical && !second_vertical {
        return Some((tracks(first, true, rtl)?, tracks(second, false, rtl)?));
    }
    if !first_vertical && second_vertical {
        return Some((tracks(second, true, rtl)?, tracks(first, false, rtl)?));
    }
    // `center` names a track on either axis, so pair it with the other word.
    if !first_vertical && second.eq_ignore_ascii_case("center") {
        return Some((tracks(second, true, rtl)?, tracks(first, false, rtl)?));
    }
    if first.eq_ignore_ascii_case("center") && !second_vertical {
        return Some((tracks(first, true, rtl)?, tracks(second, false, rtl)?));
    }
    None
}

/// Reports whether a keyword names a block-axis row.
fn vertical_tracks(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "top"
            | "bottom"
            | "y-start"
            | "y-end"
            | "span-top"
            | "span-bottom"
            | "span-y-start"
            | "span-y-end"
            | "block-start"
            | "block-end"
            | "span-block-start"
            | "span-block-end"
    )
}

/// Reads the anchor and position area of a positioned box, when it names one.
#[allow(clippy::too_many_arguments)]
pub(super) fn area_for(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<Area> {
    let style = styles.get(target)?;
    let text = style.get(PropertyId::PositionArea).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let rtl = style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl");
    let (rows, cols) = selection(text, rtl)?;
    let name = position_anchor(style);
    let node = match name.as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    let rect = measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )?;
    let cb_x = containing.x;
    let cb_y = containing.y;
    let cb_w = containing.width;
    let cb_h = containing.height.unwrap_or(0.0);
    let x0 = cb_x.min(rect.x);
    let x3 = (cb_x + cb_w).max(rect.x + rect.width);
    let y0 = cb_y.min(rect.y);
    let y3 = (cb_y + cb_h).max(rect.y + rect.height);
    let xs = [x0, rect.x, rect.x + rect.width, x3];
    let ys = [y0, rect.y, rect.y + rect.height, y3];
    let x = xs[cols.0];
    let y = ys[rows.0];
    let width = (xs[cols.1 + 1] - x).max(0.0);
    let height = (ys[rows.1 + 1] - y).max(0.0);
    Some(Area {
        x,
        y,
        width,
        height,
        anchor_center: [rect.x + rect.width / 2.0, rect.y + rect.height / 2.0],
        rows,
        cols,
        rtl,
        clip: containing
            .height
            .filter(|height| height.is_finite() && *height > 0.0)
            .map(|height| [cb_x, cb_y, cb_x + cb_w, cb_y + height]),
    })
}

/// Reads an explicit self-alignment property, when it names one.
///
/// The flag is true for a physical keyword (`left`, `right`, `top`,
/// `bottom`), which does not flip with the direction.
fn self_align(style: &ComputedStyle<'_>, vertical: bool) -> Option<(Align, bool)> {
    let property = if vertical {
        PropertyId::AlignSelf
    } else {
        PropertyId::JustifySelf
    };
    let word = style
        .get(property)
        .split_whitespace()
        .last()
        .unwrap_or("")
        .to_ascii_lowercase();
    match word.as_str() {
        "start" | "self-start" | "flex-start" => Some((Align::Start, false)),
        "end" | "self-end" | "flex-end" => Some((Align::End, false)),
        "left" if !vertical => Some((Align::Start, true)),
        "top" if vertical => Some((Align::Start, true)),
        "right" if !vertical => Some((Align::End, true)),
        "bottom" if vertical => Some((Align::End, true)),
        "center" => Some((Align::Center, true)),
        "anchor-center" => Some((Align::AnchorCenter, true)),
        _ => None,
    }
}

/// Default alignment for one axis of a `position-area` selection.
fn default_align(range: (usize, usize)) -> Align {
    if range == (0, 2) {
        Align::AnchorCenter
    } else if range.0 == 0 {
        Align::End
    } else if range.1 == 2 {
        Align::Start
    } else {
        Align::Center
    }
}

impl Area {
    /// The left edge of the position area in viewport pixels.
    pub(super) fn region_x(&self) -> f32 {
        self.x
    }

    /// The top edge of the position area in viewport pixels.
    pub(super) fn region_y(&self) -> f32 {
        self.y
    }

    /// The width of the position area in CSS pixels.
    pub(super) fn region_width(&self) -> f32 {
        self.width
    }

    /// The height of the position area in CSS pixels.
    pub(super) fn region_height(&self) -> f32 {
        self.height
    }

    /// Places a box of these border-box dimensions in the position area.
    pub(super) fn place(
        &self,
        style: Option<&ComputedStyle<'_>>,
        width: f32,
        height: f32,
        margins: [f32; 4],
    ) -> (f32, f32) {
        let explicit_h = style.and_then(|style| self_align(style, false));
        let explicit_v = style.and_then(|style| self_align(style, true));
        let (horizontal, _) = explicit_h.unwrap_or((default_align(self.cols), false));
        let (vertical, _) = explicit_v.unwrap_or((default_align(self.rows), false));
        let [left, top, right, bottom] = margins;
        let size_x = width + left + right;
        let size_y = height + top + bottom;
        let place =
            |align: Align, start: f32, extent: f32, size: f32, margin_start: f32, centre: f32| {
                let offset = match align {
                    Align::Start => 0.0,
                    Align::End => extent - size,
                    Align::Center => (extent - size) / 2.0,
                    Align::AnchorCenter => centre - start - size / 2.0,
                };
                margin_start + offset
            };
        let mut x = self.x
            + place(
                horizontal,
                self.x,
                self.width,
                size_x,
                left,
                self.anchor_center[0],
            );
        let mut y = self.y
            + place(
                vertical,
                self.y,
                self.height,
                size_y,
                top,
                self.anchor_center[1],
            );
        // Auto safety shifts an overflowing box back inside the containing
        // block. An explicit `safe` allows it for a named alignment, and
        // `unsafe` turns it off.
        let safe_word = |property: PropertyId| {
            style.is_some_and(|style| {
                style
                    .get(property)
                    .split_whitespace()
                    .any(|word| word.eq_ignore_ascii_case("safe"))
            })
        };
        let unsafe_word = |property: PropertyId| {
            style.is_some_and(|style| {
                style
                    .get(property)
                    .split_whitespace()
                    .any(|word| word.eq_ignore_ascii_case("unsafe"))
            })
        };
        // `place-self: unsafe normal` expands to `align-self: unsafe` and
        // `justify-self: normal`; treat that bare keyword as unsafe on both
        // axes.
        let place_self_unsafe = style.is_some_and(|style| {
            style
                .get(PropertyId::AlignSelf)
                .trim()
                .eq_ignore_ascii_case("unsafe")
                || style
                    .get(PropertyId::JustifySelf)
                    .trim()
                    .eq_ignore_ascii_case("unsafe")
        });
        let safe_h = !place_self_unsafe
            && !unsafe_word(PropertyId::JustifySelf)
            && ((explicit_h.is_none() || matches!(explicit_h, Some((Align::AnchorCenter, _))))
                || safe_word(PropertyId::JustifySelf));
        let safe_v = !place_self_unsafe
            && !unsafe_word(PropertyId::AlignSelf)
            && ((explicit_v.is_none() || matches!(explicit_v, Some((Align::AnchorCenter, _))))
                || safe_word(PropertyId::AlignSelf));
        if let Some(clip) = self.clip {
            if safe_h {
                let min_x = clip[0] + left;
                let max_x = clip[2] - right - width;
                x = if min_x <= max_x {
                    x.clamp(min_x, max_x)
                } else {
                    min_x
                };
            }
            if safe_v {
                let min_y = clip[1] + top;
                let max_y = clip[3] - bottom - height;
                y = if min_y <= max_y {
                    y.clamp(min_y, max_y)
                } else {
                    min_y
                };
            }
        }
        let _ = self.rtl;
        (x, y)
    }
}
