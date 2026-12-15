//! The clip rectangle of the content of a box that overflows.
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

use crate::{BlockBox, Clip, MAX_CLIP_POINTS, TextRun};
use zip_style::{ComputedStyle, PropertyId};

/// Reads a `clip-path` shape against the border box of its box.
///
/// A `polygon()`, a `circle()`, an `ellipse()` and an `inset()` are read; a
/// `path()`, a `url()` or a form the reader does not know gives no clip, and
/// the box paints unclipped. A percentage resolves against the width for a
/// coordinate across and the height for a coordinate down.
pub(crate) fn clip_path(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Clip> {
    let style = style?;
    let text = style.get(PropertyId::ClipPath).trim();
    if text.eq_ignore_ascii_case("none") {
        return None;
    }
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let close = text.rfind(')')?;
    let inside = text.get(open + 1..close)?.trim();
    if name.eq_ignore_ascii_case("polygon") {
        polygon_clip(inside, width, height)
    } else if name.eq_ignore_ascii_case("circle") {
        circle_clip(inside, width, height)
    } else if name.eq_ignore_ascii_case("ellipse") {
        ellipse_clip(inside, width, height)
    } else if name.eq_ignore_ascii_case("inset") {
        inset_clip(inside, width, height)
    } else {
        None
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
fn centre(text: &str, width: f32, height: f32) -> Option<[f32; 2]> {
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
    Some([coordinate(across, width)?, coordinate(down, height)?])
}

/// Reads `circle(radius at center)`.
///
/// A percentage radius is taken against the smaller side of the box, which is
/// the `closest-side` radius of a centred circle.
fn circle_clip(inside: &str, width: f32, height: f32) -> Option<Clip> {
    let (radius, at) = split_at(inside);
    let center = centre(at, width, height)?;
    let radius = match radius.trim() {
        "" | "closest-side" => width.min(height) * 0.5,
        text => coordinate(text, width.min(height))?,
    };
    Some(Clip::Circle { center, radius })
}

/// Reads `ellipse(rx ry at center)`; a missing radius is `closest-side`.
fn ellipse_clip(inside: &str, width: f32, height: f32) -> Option<Clip> {
    let (radii, at) = split_at(inside);
    let center = centre(at, width, height)?;
    let mut words = radii.split_whitespace();
    let across = words.next().unwrap_or("closest-side");
    let down = words.next().unwrap_or("closest-side");
    if words.next().is_some() {
        return None;
    }
    let across = match across {
        "closest-side" => width * 0.5,
        text => coordinate(text, width)?,
    };
    let down = match down {
        "closest-side" => height * 0.5,
        text => coordinate(text, height)?,
    };
    Some(Clip::Ellipse {
        center,
        radii: [across, down],
    })
}

/// Reads `inset(top right bottom left)`, with the margin rule for one to four
/// values. A `round` part is dropped: only a square inner box is read.
fn inset_clip(inside: &str, width: f32, height: f32) -> Option<Clip> {
    let head = inside.split(" round ").next().unwrap_or(inside);
    let words: Vec<&str> = head.split_whitespace().collect();
    let sides: [&str; 4] = match words.as_slice() {
        [one] => [one, one, one, one],
        [across, down] => [across, down, across, down],
        [top, across, bottom] => [top, across, bottom, across],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return None,
    };
    let top = coordinate(sides[0], height)?;
    let right = coordinate(sides[1], width)?;
    let bottom = coordinate(sides[2], height)?;
    let left = coordinate(sides[3], width)?;
    Some(Clip::Inset {
        left,
        top,
        right,
        bottom,
    })
}

/// Reads `polygon(...)`: its corners in path order.
fn polygon_clip(inside: &str, width: f32, height: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    for part in inside.split(',') {
        let mut words = part.split_whitespace();
        let (Some(across), Some(down)) = (words.next(), words.next()) else {
            // A fill rule such as `evenodd` is one word, and it names no point.
            continue;
        };
        let x = coordinate(across, width)?;
        let y = coordinate(down, height)?;
        *points.get_mut(count)? = [x, y];
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one coordinate of a polygon: a percentage, a pixel length or zero.
fn coordinate(text: &str, base: f32) -> Option<f32> {
    if let Some(percent) = text.strip_suffix('%') {
        let value: f32 = percent.trim().parse().ok()?;
        return Some(base * value / 100.0);
    }
    if let Some(pixels) = text.strip_suffix("px") {
        return pixels.trim().parse().ok();
    }
    let value: f32 = text.parse().ok()?;
    (value == 0.0).then_some(0.0)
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
            (block.clips, padding_box(block))
        };
        if !clips {
            continue;
        }
        for block in boxes[index + 1..].iter_mut() {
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
pub(crate) fn restrict(area: [f32; 4], boxes: &mut [BlockBox], runs: &mut [TextRun]) {
    for block in boxes.iter_mut() {
        block.clip = Some(meet(block.clip, area));
    }
    for run in runs.iter_mut() {
        run.clip = Some(meet(run.clip, area));
    }
}

/// Returns the padding box of a box: `left`, `top`, `right`, `bottom`.
fn padding_box(block: &BlockBox) -> [f32; 4] {
    let border = block.border_width.max(0.0);
    [
        block.x + border,
        block.y + border,
        block.x + block.width - border,
        block.y + block.height - border,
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
