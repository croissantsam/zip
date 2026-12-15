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

/// Reads a `clip-path` polygon against the border box of its box.
///
/// Only a `polygon()` is read: a circle, an ellipse, an `inset()`, a `path()`
/// or a `url()` gives no clip, and the box paints unclipped. A percentage
/// resolves against the width for a coordinate across and the height for a
/// coordinate down.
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
    if !text.get(..open)?.trim().eq_ignore_ascii_case("polygon") {
        return None;
    }
    let close = text.rfind(')')?;
    let inside = text.get(open + 1..close)?;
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
    Some(Clip { points, count })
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
