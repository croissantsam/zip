//! The decoration lines of the text: underline, overline and line-through.
//!
//! A run carries the decoration its text asks for. The lines follow the text,
//! so two consecutive runs of the same line with the same decoration share one
//! line: a space between two words leaves a hole in the runs but not in the
//! underline. The painter draws the lines after the glyphs of the run.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{Decoration, FontSet, TextRun};

/// Height of the alphabetic baseline in an em of Ahem.
const BASELINE: f32 = 0.8;

/// Height of a line-through in an em of Ahem: the middle of the lower half.
const STRIKE: f32 = 0.5;

/// Paints the decoration of every run, in order.
///
/// Consecutive runs on the same baseline with the same decoration form one
/// group, and one line spans the whole group. A line of a zero width or a
/// transparent color paints nothing.
pub(crate) fn paint(image: &mut RgbaImage, runs: &[TextRun], fonts: &FontSet) {
    let mut index = 0;
    while index < runs.len() {
        let Some(decoration) = runs.get(index).and_then(|run| run.decoration) else {
            index += 1;
            continue;
        };
        let mut end = index + 1;
        while let Some(next) = runs.get(end) {
            if next.decoration != Some(decoration) || !same_line(&runs[index], next) {
                break;
            }
            end += 1;
        }
        paint_group(image, &runs[index..end], &decoration, fonts);
        index = end;
    }
}

/// Reports whether two runs share the top and the size of their line box.
fn same_line(first: &TextRun, second: &TextRun) -> bool {
    (first.y - second.y).abs() < 0.5 && (first.height - second.height).abs() < 0.5
}

/// Paints the three lines of one group, one span from the first run to the last.
fn paint_group(image: &mut RgbaImage, group: &[TextRun], decoration: &Decoration, fonts: &FontSet) {
    let (Some(first), Some(last)) = (group.first(), group.last()) else {
        return;
    };
    if decoration.color[3] == 0 {
        return;
    }
    // `text-decoration-inset` shortens the line at its start and its end, and
    // `text-underline-offset` moves the underline down and the overline up.
    let inset = decoration.inset;
    let left = (first.x + inset[0].max(0.0)).round() as i32;
    let right = (last.x + last.width - inset[1].max(0.0)).round() as i32;
    let width = (right - left).max(0) as u32;
    let top = first.y.round() as i32;
    let height = first.height.max(0.0).round() as u32;
    if width == 0 || height == 0 {
        return;
    }
    let clip = first.clip;
    let offset = if decoration.offset.is_finite() {
        decoration.offset.round() as i32
    } else {
        0
    };
    let thickness = thickness(decoration);
    // Ahem has its ascent at 0.8 of the em, so the alphabetic baseline sits
    // there. An underline starts at the baseline and hangs below it, which is
    // what `text-underline-offset: 0` means, and a line-through crosses the
    // middle of the lower half of the em.
    let ascent = first
        .glyph
        .map_or(BASELINE, |glyph| fonts.baseline_ratio(glyph.font));
    let baseline = top + (height as f32 * ascent).round() as i32;
    let underline = baseline;
    let middle = top + (height as f32 * STRIKE).round() as i32;
    if decoration.overline {
        line(
            image,
            left,
            top - offset,
            width,
            thickness,
            decoration.color,
            clip,
        );
    }
    if decoration.underline {
        line(
            image,
            left,
            underline + offset,
            width,
            thickness,
            decoration.color,
            clip,
        );
    }
    if decoration.line_through {
        line(
            image,
            left,
            middle,
            width,
            thickness,
            decoration.color,
            clip,
        );
    }
}

/// Paints one horizontal line, clipped to the image and to the clip of its run.
#[allow(clippy::too_many_arguments)]
fn line(
    image: &mut RgbaImage,
    x: i32,
    y: i32,
    width: u32,
    thickness: u32,
    color: [u8; 4],
    clip: Option<[f32; 4]>,
) {
    let area = Rect {
        x,
        y,
        width,
        height: thickness,
    }
    .clip(clip);
    if area.is_empty() {
        return;
    }
    rect::paint(image, area, color);
}

/// Returns the painted thickness of the lines in pixels.
///
/// A declared thickness a reader cannot use, or no thickness at all, gives one
/// pixel, which keeps a decoration visible on a small font.
fn thickness(decoration: &Decoration) -> u32 {
    if decoration.thickness.is_finite() && decoration.thickness > 0.0 {
        decoration.thickness.round().max(1.0) as u32
    } else {
        1
    }
}
