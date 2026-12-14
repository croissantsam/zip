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

use crate::{BlockBox, TextRun};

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
