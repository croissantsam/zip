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

use crate::types::{BlockBox, Clip, ContainingBlock, MAX_CLIP_POINTS, TextRun};
use crate::{font_size_px, length_px, style};
use zip_style::{ComputedStyle, PropertyId};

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

/// A clip shape with no pixel, for a `rect()` with reversed edges.
fn empty_clip() -> Clip {
    Clip::Polygon {
        points: [[0.0, 0.0]; MAX_CLIP_POINTS],
        count: 3,
    }
}

/// Reads one shape function in the coordinates of its reference box.
fn parse_shape(text: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let close = text.rfind(')')?;
    let inside = text.get(open + 1..close)?.trim();
    if name.eq_ignore_ascii_case("polygon") {
        polygon_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("circle") {
        circle_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("ellipse") {
        ellipse_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("inset") {
        inset_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("rect") {
        rect_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("xywh") {
        xywh_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("shape") {
        shape_clip(inside, width, height, font)
    } else {
        None
    }
}

/// Reads the straight-line part of `shape()`: `from`, `hline`, `vline`, `line`
/// and `close`, with the box keywords `left`, `center`, `right`, `top` and
/// `bottom`. An arc or curve gives no clip, never a guessed outline.
fn shape_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    let mut current = [0.0_f32; 2];
    for (index, command) in inside.split(',').enumerate() {
        let words: Vec<&str> = command.split_whitespace().collect();
        let head = words.first().copied().unwrap_or("");
        if index == 0 {
            if !head.eq_ignore_ascii_case("from") || words.len() != 3 {
                return None;
            }
            current = [
                shape_coordinate(words[1], width, font)?,
                shape_coordinate(words[2], height, font)?,
            ];
        } else if head.eq_ignore_ascii_case("close") {
            break;
        } else if head.eq_ignore_ascii_case("hline") {
            if words.len() != 3 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [shape_coordinate(words[2], width, font)?, current[1]];
        } else if head.eq_ignore_ascii_case("vline") {
            if words.len() != 3 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [current[0], shape_coordinate(words[2], height, font)?];
        } else if head.eq_ignore_ascii_case("line") {
            if words.len() != 4 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [
                shape_coordinate(words[2], width, font)?,
                shape_coordinate(words[3], height, font)?,
            ];
        } else {
            return None;
        }
        *points.get_mut(count)? = current;
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one coordinate of `shape()`, where a box keyword names an edge or the
/// centre of the reference box.
fn shape_coordinate(text: &str, base: f32, font: f32) -> Option<f32> {
    if text.eq_ignore_ascii_case("left") || text.eq_ignore_ascii_case("top") {
        Some(0.0)
    } else if text.eq_ignore_ascii_case("center") {
        Some(base * 0.5)
    } else if text.eq_ignore_ascii_case("right") || text.eq_ignore_ascii_case("bottom") {
        Some(base)
    } else {
        coordinate(text, base, font)
    }
}

/// Splits a shape at the `at` keyword: the sizes first, the centre after.
fn split_at(text: &str) -> (&str, &str) {
    match text.split_once(" at ") {
        Some((sizes, at)) => (sizes, at),
        None => (text, ""),
    }
}

/// Reads the centre of a circle or an ellipse: `center` when empty.
fn centre(text: &str, width: f32, height: f32, font: f32) -> Option<[f32; 2]> {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("center") {
        return Some([width * 0.5, height * 0.5]);
    }
    let mut words = text.split_whitespace();
    let across = words.next()?;
    let down = words.next()?;
    if words.next().is_some() {
        return None;
    }
    Some([
        coordinate(across, width, font)?,
        coordinate(down, height, font)?,
    ])
}

/// Reads `circle(radius at center)`.
///
/// A percentage radius is taken against the smaller side of the box, which is
/// the `closest-side` radius of a centred circle.
fn circle_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radius, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let radius = match radius.trim() {
        "" | "closest-side" => width.min(height) * 0.5,
        "farthest-side" => width.max(height) * 0.5,
        "closest-corner" | "farthest-corner" => (width * 0.5).hypot(height * 0.5),
        text => coordinate(text, width.min(height), font)?,
    };
    Some(Clip::Circle { center, radius })
}

/// Reads `ellipse(rx ry at center)`; a missing radius is `closest-side`.
fn ellipse_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radii, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let mut words = radii.split_whitespace();
    let across = words.next().unwrap_or("closest-side");
    let down = words.next().unwrap_or("closest-side");
    if words.next().is_some() {
        return None;
    }
    let across = match across {
        "closest-side" => width * 0.5,
        text => coordinate(text, width, font)?,
    };
    let down = match down {
        "closest-side" => height * 0.5,
        text => coordinate(text, height, font)?,
    };
    Some(Clip::Ellipse {
        center,
        radii: [across, down],
    })
}

/// Reads `inset(top right bottom left)`, with the margin rule for one to four
/// values and the optional `round` corner radius.
fn inset_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (head, round) = match inside.split_once(" round ") {
        Some((head, radius)) => (head, Some(radius.trim())),
        None => (inside, None),
    };
    let radius = match round {
        Some(text) => coordinate(
            text.split_whitespace().next().unwrap_or("0"),
            width.min(height),
            font,
        )?
        .max(0.0),
        None => 0.0,
    };
    let words: Vec<&str> = head.split_whitespace().collect();
    let sides: [&str; 4] = match words.as_slice() {
        [one] => [one, one, one, one],
        [across, down] => [across, down, across, down],
        [top, across, bottom] => [top, across, bottom, across],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return None,
    };
    let top = coordinate(sides[0], height, font)?;
    let right = coordinate(sides[1], width, font)?;
    let bottom = coordinate(sides[2], height, font)?;
    let left = coordinate(sides[3], width, font)?;
    Some(Clip::Inset {
        left,
        top,
        right,
        bottom,
        radius,
    })
}

/// Reads `rect(top right bottom left)`, whose edges are coordinates from the
/// top left of the reference box. `auto` takes the opposite edge.
fn rect_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let head = inside.split(" round ").next().unwrap_or(inside);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [top, right, bottom, left] = words.as_slice() else {
        return None;
    };
    let top = edge(top, height, 0.0, font)?;
    let right = edge(right, width, width, font)?;
    let bottom = edge(bottom, height, height, font)?;
    let left = edge(left, width, 0.0, font)?;
    if right <= left || bottom <= top {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left,
        top,
        right: width - right,
        bottom: height - bottom,

        radius: 0.0,
    })
}

/// Reads `xywh(x y width height)`, with its origin at the reference box top
/// left. A `round` part is dropped as `rect()` does.
fn xywh_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let head = inside.split(" round ").next().unwrap_or(inside);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [x, y, w, h] = words.as_slice() else {
        return None;
    };
    let x = coordinate(x, width, font)?;
    let y = coordinate(y, height, font)?;
    let w = coordinate(w, width, font)?;
    let h = coordinate(h, height, font)?;
    if w <= 0.0 || h <= 0.0 {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left: x,
        top: y,
        right: width - x - w,
        bottom: height - y - h,

        radius: 0.0,
    })
}

/// Reads one edge of `rect()`: a coordinate or `auto`.
fn edge(word: &str, base: f32, automatic: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        Some(automatic)
    } else {
        coordinate(word, base, font)
    }
}

/// Reads `polygon(...)`: its corners in path order.
fn polygon_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    for part in inside.split(',') {
        let mut words = part.split_whitespace();
        let (Some(across), Some(down)) = (words.next(), words.next()) else {
            // A fill rule such as `evenodd` is one word, and it names no point.
            continue;
        };
        let x = coordinate(across, width, font)?;
        let y = coordinate(down, height, font)?;
        *points.get_mut(count)? = [x, y];
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one coordinate of a polygon or shape: a length, a percentage, a
/// font-relative length, zero or a math function.
fn coordinate(text: &str, base: f32, font: f32) -> Option<f32> {
    crate::color::calc::eval_px(text, base as f64, font as f64, font as f64 * 1.2)
        .map(|value| value as f32)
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
fn meet(current: Option<[f32; 4]>, area: [f32; 4]) -> [f32; 4] {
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
