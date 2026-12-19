//! The clip rectangle of the content of a box that overflows, and the shapes
//! of `clip-path`.
//!
//! CSS clips the content of a box whose `overflow` is not `visible` to its
//! padding box. This slice has no scroll, so `hidden`, `clip`, `auto` and
//! `scroll` all clip. The box itself paints its own background and border
//! outside that clip; only its descendants and its text move inside it.
//!
//! A box or a run belongs to a clipping box when its whole rectangle lies in
//! the padding box of that box. That rule is exact for the pages the suite
//! draws, where a clipping box holds its children, and it is a guess for a
//! child that overflows its parent on purpose. The clips meet: a run inside two
//! clipping boxes takes the intersection of the two.

use crate::types::{BlockBox, Clip, ContainingBlock, TextRun};
use crate::{font_size_px, length_px, style};
use zip_style::{ComputedStyle, PropertyId};

mod shape;

use shape::parse_shape;

/// Insets of a reference box from the border box: left, top, right, bottom.
type Insets = [f32; 4];

/// Reads a `clip-path` shape against the border box of its box.
///
/// A `polygon()`, a `circle()`, an `ellipse()`, an `inset()`, a `rect()` and an
/// `xywh()` are read, and so is a reference box keyword (`border-box`,
/// `padding-box`, `content-box`, `margin-box` or `half-border-box`) alone or
/// after a shape. A `path()`, a `shape()`, a `url()` or a form the reader does
/// not know gives no clip, and the box paints unclipped. A percentage resolves
/// against the reference box for a coordinate across and down.
pub(crate) fn clip_path(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Clip> {
    let style = style?;
    let text = style.get(PropertyId::ClipPath).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let font = font_size_px(style);
    let (shape_text, keyword) = split_box(text);
    let insets = match keyword {
        Some(keyword) => reference_box(style, keyword, width)?,
        None => [0.0, 0.0, 0.0, 0.0],
    };
    if shape_text.is_empty() {
        let outer = style::radius(Some(style), width, height);
        let radius = if insets[1] < 0.0 {
            let margin = -insets[1];
            if outer > 0.0 && outer < margin {
                outer + margin * (1.0 + (outer / margin - 1.0).powi(3))
            } else {
                outer + margin
            }
        } else if outer > 0.0 {
            (outer - insets[1]).max(0.0)
        } else {
            0.0
        };
        return Some(Clip::Inset {
            left: insets[0],
            top: insets[1],
            right: insets[2],
            bottom: insets[3],
            radius,
        });
    }
    let across = (width - insets[0] - insets[2]).max(0.0);
    let down = (height - insets[1] - insets[3]).max(0.0);
    let shape = parse_shape(shape_text, across, down, font)?;
    Some(shift(shape, insets))
}

/// Splits a leading, trailing or whole geometry-box keyword from the shape.
fn split_box(text: &str) -> (&str, Option<&str>) {
    let trimmed = text.trim();
    if let Some((first, rest)) = trimmed.split_once(char::is_whitespace) {
        let first = first.trim();
        let rest = rest.trim();
        if is_box_keyword(first) && !rest.is_empty() {
            return (rest, Some(first));
        }
    }
    if let Some(close) = trimmed.rfind(')') {
        let rest = trimmed[close + 1..].trim();
        if !rest.is_empty() {
            if is_box_keyword(rest) {
                return (trimmed[..=close].trim(), Some(rest));
            }
            return (trimmed, None);
        }
    } else if is_box_keyword(trimmed) {
        return ("", Some(trimmed));
    }
    (trimmed, None)
}

/// Reports whether a word names a reference box this reader understands.
fn is_box_keyword(text: &str) -> bool {
    [
        "border-box",
        "padding-box",
        "content-box",
        "margin-box",
        "half-border-box",
    ]
    .iter()
    .any(|keyword| text.eq_ignore_ascii_case(keyword))
}

/// Returns the insets of one reference box from the border box.
fn reference_box(style: &ComputedStyle<'_>, keyword: &str, width: f32) -> Option<Insets> {
    let border = style::border(Some(style)).0;
    let padding = |property: PropertyId| length_px(Some(style), property, width).unwrap_or(0.0);
    let margin = |property: PropertyId| length_px(Some(style), property, width).unwrap_or(0.0);
    if keyword.eq_ignore_ascii_case("border-box") {
        Some([0.0, 0.0, 0.0, 0.0])
    } else if keyword.eq_ignore_ascii_case("padding-box") {
        Some([border, border, border, border])
    } else if keyword.eq_ignore_ascii_case("content-box") {
        Some([
            border + padding(PropertyId::PaddingLeft),
            border + padding(PropertyId::PaddingTop),
            border + padding(PropertyId::PaddingRight),
            border + padding(PropertyId::PaddingBottom),
        ])
    } else if keyword.eq_ignore_ascii_case("margin-box") {
        Some([
            -margin(PropertyId::MarginLeft),
            -margin(PropertyId::MarginTop),
            -margin(PropertyId::MarginRight),
            -margin(PropertyId::MarginBottom),
        ])
    } else if keyword.eq_ignore_ascii_case("half-border-box") {
        let half = border / 2.0;
        Some([half, half, half, half])
    } else {
        None
    }
}

/// Moves one shape from the reference box into the border box.
fn shift(clip: Clip, insets: Insets) -> Clip {
    match clip {
        Clip::Polygon { mut points, count } => {
            for point in points.iter_mut().take(count) {
                point[0] += insets[0];
                point[1] += insets[1];
            }
            Clip::Polygon { points, count }
        }
        Clip::Circle {
            center: [x, y],
            radius,
        } => Clip::Circle {
            center: [x + insets[0], y + insets[1]],
            radius,
        },
        Clip::Ellipse {
            center: [x, y],
            radii,
        } => Clip::Ellipse {
            center: [x + insets[0], y + insets[1]],
            radii,
        },
        Clip::Inset {
            left,
            top,
            right,
            bottom,
            radius,
        } => Clip::Inset {
            left: left + insets[0],
            top: top + insets[1],
            right: right + insets[2],
            bottom: bottom + insets[3],
            radius,
        },
    }
}

/// Applies the clip of every clipping box to its descendants and its runs.
///
/// The boxes come in paint order, a parent before its children, so an earlier
/// clip is applied before a later one and the intersection is the same in any
/// order.
pub(crate) fn apply(boxes: &mut [BlockBox], runs: &mut [TextRun]) {
    for index in 0..boxes.len() {
        let (clips, area) = {
            let block = &boxes[index];
            (block.clips || block.clips_y, clip_area(block))
        };
        if !clips {
            continue;
        }
        for block in boxes[index + 1..].iter_mut() {
            if escapes(index, block) {
                continue;
            }
            if inside(area, block.x, block.y, block.width, block.height) {
                block.clip = Some(meet(block.clip, area));
            }
        }
        for run in runs.iter_mut() {
            if inside(area, run.x, run.y, run.width, run.height) {
                run.clip = Some(meet(run.clip, area));
            }
        }
    }
}

/// Restricts every box and every run of one page to one area.
///
/// The body clips its content like any other block, but it is not part of the
/// children slice, so its area comes through here.
pub(crate) fn restrict(
    area: [f32; 4],
    clipper: Option<usize>,
    boxes: &mut [BlockBox],
    runs: &mut [TextRun],
) {
    for block in boxes.iter_mut() {
        if clipper.is_some_and(|index| escapes(index, block)) {
            continue;
        }
        block.clip = Some(meet(block.clip, area));
    }
    for run in runs.iter_mut() {
        run.clip = Some(meet(run.clip, area));
    }
}

/// Reports whether an absolutely positioned box lies between its containing
/// block and the clipping box, so the overflow clip cannot reach it.
fn escapes(clipper: usize, block: &BlockBox) -> bool {
    match block.containing_block {
        ContainingBlock::Flow => false,
        ContainingBlock::Viewport => true,
        ContainingBlock::Box(owner) => owner < clipper,
    }
}

/// Returns the padding box of a box: `left`, `top`, `right`, `bottom`.
fn padding_box(block: &BlockBox) -> [f32; 4] {
    if let Some(rect) = block.overflow_clip {
        return rect;
    }
    let border = block.border_width.max(0.0);
    [
        block.x + border,
        block.y + border,
        block.x + block.width - border,
        block.y + block.height - border,
    ]
}

/// Returns the clip area of a box, with an unclipped axis left open.
fn clip_area(block: &BlockBox) -> [f32; 4] {
    let [left, top, right, bottom] = padding_box(block);
    [
        if block.clips { left } else { -1.0e7 },
        if block.clips_y { top } else { -1.0e7 },
        if block.clips { right } else { 1.0e7 },
        if block.clips_y { bottom } else { 1.0e7 },
    ]
}

/// Reports whether a rectangle lies inside an area, with half a pixel of slack.
fn inside(area: [f32; 4], x: f32, y: f32, width: f32, height: f32) -> bool {
    let [left, top, right, bottom] = area;
    x >= left - 0.5 && y >= top - 0.5 && x + width <= right + 0.5 && y + height <= bottom + 0.5
}

/// Returns the smaller of a clip and an area, so nested clips meet.
pub(crate) fn meet(current: Option<[f32; 4]>, area: [f32; 4]) -> [f32; 4] {
    match current {
        None => area,
        Some(clip) => [
            clip[0].max(area[0]),
            clip[1].max(area[1]),
            clip[2].min(area[2]),
            clip[3].min(area[3]),
        ],
    }
}

/// Reads the CSS 2 `clip` property against the border box of a box.
///
/// `rect(top, right, bottom, left)` gives an area in viewport pixels; `auto`
/// on a side leaves that side at the border box edge. `auto` as the whole value
/// and forms the reader does not know give `Some` only for a valid rectangle,
/// and `None` otherwise.
pub(crate) fn css_clip(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<[f32; 4]> {
    let style = style?;
    let text = style.get(PropertyId::Clip).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return None;
    }
    let inner = text.strip_prefix("rect(")?.strip_suffix(')')?;
    let font = font_size_px(style);
    let mut sides: Vec<Option<f32>> = Vec::new();
    for token in inner
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|t| !t.is_empty())
    {
        if token.eq_ignore_ascii_case("auto") {
            sides.push(None);
        } else {
            let value = crate::Length::read(token, font)?.resolve(font)?;
            sides.push(Some(value));
        }
    }
    if sides.len() != 4 {
        return None;
    }
    let top = sides[0].unwrap_or(0.0);
    let right = sides[1].unwrap_or(width);
    let bottom = sides[2].unwrap_or(height);
    let left = sides[3].unwrap_or(0.0);
    Some([x + left, y + top, x + right, y + bottom])
}
