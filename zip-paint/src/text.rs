//! Painting of text runs.
//!
//! The page draws Ahem, the test font of WPT: every glyph is a filled square of
//! the font size, and a space is empty. A [`TextRun`] is therefore one
//! rectangle to fill, so this module needs no font file, no shaping and no
//! glyph outline. A real font arrives with a later slice, and it will need a
//! rasterizer that this module does not have.
//!
//! Runs paint after every box of the page. That order is exact while no later
//! box covers an earlier line of text: a box paints its background before the
//! page paints the text, and a later sibling does not overlap an earlier one in
//! the pages this slice draws. A page with an overlapping later box would paint
//! its text under that box, which is the one case this order gets wrong.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::TextRun;

/// Paints every run of the page, in order.
///
/// A run of a zero or negative size paints nothing, so a stretch of spaces or
/// an empty line leaves the canvas alone. A transparent color paints nothing,
/// and a translucent one blends over the pixels below it, as a box background
/// does.
pub(crate) fn paint(image: &mut RgbaImage, runs: &[TextRun]) {
    for run in runs {
        let Some(area) = area(run).map(|area| area.clip(run.clip)) else {
            continue;
        };
        if area.is_empty() {
            continue;
        }
        rect::paint(image, area, run.color);
    }
    crate::decor::paint(image, runs);
}

/// Reads the rectangle of one run, rounded to whole pixels.
///
/// A NaN or an infinite coordinate has no place on the canvas and returns
/// `None`, so a broken run paints nothing instead of a guess. The rounding is
/// the same one a box uses, so text and its box land on the same pixel grid.
fn area(run: &TextRun) -> Option<Rect> {
    if !run.x.is_finite() || !run.y.is_finite() {
        return None;
    }
    if !run.width.is_finite() || !run.height.is_finite() {
        return None;
    }
    if run.color[3] == 0 {
        return None;
    }
    let area = Rect {
        x: run.x.round() as i32,
        y: run.y.round() as i32,
        width: run.width.max(0.0).round() as u32,
        height: run.height.max(0.0).round() as u32,
    };
    (!area.is_empty()).then_some(area)
}
