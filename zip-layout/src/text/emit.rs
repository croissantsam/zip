//! Turns the lines of one block into text runs.
//!
//! A run is a rectangle in viewport coordinates, plus its color and its
//! decoration. `justify` fills every line but the last one, and
//! `text-align-last` may place that last line on its own.

mod boxes;
mod frame;
mod runs;

use super::lines::Line;
use super::style::Alignment;
use crate::font::FontSet;
use crate::{Glyph, TextRun};
use boxes::{emit_control, emit_inline_box};
pub(crate) use frame::{Frame, Sink};
use runs::{append, leading};
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Turns the lines into text runs, appends them and returns their total height.
pub(super) fn emit<'f>(
    lines: &[Line],
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) -> f32 {
    let y = frame.y;
    let (align, last_align, default_height) = (frame.align, frame.last_align, frame.line_height);
    let rtl = frame.rtl;
    // `text-box-trim` takes back the half-leading of the first and of the last
    // line box, so the glyphs of the first line start at the content edge and
    // the block reports a smaller height.
    let height_of = |line: &Line| {
        if line.height > 0.0 {
            line.height
        } else {
            default_height
        }
    };
    let start_trim = match lines.first() {
        Some(line) if frame.trim_start => leading(line, height_of(line)),
        _ => 0.0,
    };
    let end_trim = match lines.last() {
        Some(line) if frame.trim_end => leading(line, height_of(line)),
        _ => 0.0,
    };
    let mut top = y - start_trim;
    let last = lines.len().saturating_sub(1);
    for (index, line) in lines.iter().enumerate() {
        let height = if line.height > 0.0 {
            line.height
        } else {
            default_height
        };
        // `justify` fills every line but the last one and the lines a forced
        // break ends, which keep the start edge, as CSS says.
        let current = if index == last {
            last_align
        } else if line.forced && align == Alignment::Justify {
            Alignment::Start
        } else {
            align
        };
        // Shorten the line box to the room the floats leave on its band. A line
        // that does not fit beside a float shifts down to the next band until
        // it fits, which leaves the bands it skips empty.
        let mut line_top = top;
        let (band_left, band_width) = loop {
            let mut left = 0.0_f32;
            let mut right = frame.width;
            for obstacle in &frame.obstacles {
                let overlaps =
                    obstacle.bottom - line_top > 0.001 && line_top + height - obstacle.top > 0.001;
                if !overlaps {
                    continue;
                }
                if obstacle.from_left {
                    left = left.max((obstacle.right - frame.x).clamp(0.0, frame.width));
                } else {
                    right = right.min((obstacle.left - frame.x).clamp(0.0, frame.width));
                }
            }
            let width = (right.max(left) - left).max(0.0);
            if !line.wraps || width >= frame.width - 0.5 || line.width <= width + 0.5 {
                break (left, width);
            }
            line_top += height;
        };
        top = line_top;
        let (x, width) = (frame.x + band_left, band_width);
        let free = width - line.width;
        // A line wider than its band keeps its start edge at the start of the
        // band, whatever `text-align` says.
        let effective = if line.width > width + 0.001 {
            Alignment::Start
        } else {
            current
        };
        // The offset is measured from the physical left edge. `Start` and `End`
        // follow the direction of the block.
        let offset = match effective {
            Alignment::Start => {
                if rtl {
                    free
                } else {
                    0.0
                }
            }
            Alignment::End => {
                if rtl {
                    0.0
                } else {
                    free
                }
            }
            Alignment::Center => free / 2.0,
            Alignment::Justify => 0.0,
        };
        // `justify` fills every line but the last one, as CSS says, and a line
        // of Ahem spreads its free space over the spaces it holds.
        let spaces = line
            .placed
            .iter()
            .filter(|placed| placed.space && !placed.hang && placed.width > 0.0)
            .count();
        // A preserved tab keeps its tab stop: stretching the spaces of its
        // line would move the stops, so CSS leaves such a line unjustified.
        let tabs = line
            .placed
            .iter()
            .any(|placed| !placed.glyph && !placed.space);
        let extra = if effective == Alignment::Justify && spaces > 0 && !tabs {
            free / spaces as f32
        } else {
            0.0
        };
        let line_left = x + offset;
        // The first placed item holds the indent gap. A restored trailing
        // hanging space can count in `line.width`; it sits before the glyphs in
        // a right-to-left line and does not move them in a left-to-right line.
        let start_gap = line.placed.first().map_or(0.0, |placed| placed.x);
        let advance: f32 = line
            .placed
            .iter()
            .filter(|placed| !placed.hang)
            .map(|placed| placed.width)
            .sum();
        let trailing = (line.width - start_gap - advance).max(0.0);
        let mut cursor = line_left + if rtl { trailing } else { start_gap };
        // `line.width` can include a restored trailing hanging space; it does
        // not move the glyphs, so the hanging items start after the advance.
        let hang_origin = line_left + start_gap + advance;
        let override_dir = line
            .placed
            .first()
            .is_some_and(|placed| placed.style.bidi_override);
        let visual = super::bidi::visual_order(&line.placed, rtl, override_dir);
        let mut hanging = 0.0_f32;
        for index in visual {
            let placed = &line.placed[index];
            if placed.hang {
                let left = if rtl {
                    let left = line_left - hanging - placed.width;
                    hanging += placed.width;
                    left
                } else {
                    let left = hang_origin + hanging;
                    hanging += placed.width;
                    left
                };
                if placed.space && placed.width > 0.0 && placed.style.paint.is_some() {
                    let leading = ((height - placed.style.font_size) / 2.0).max(0.0);
                    let run = TextRun {
                        x: left,
                        y: top + leading,
                        width: placed.width,
                        height: placed.style.font_size,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: placed.style.visible.then_some(placed.style.paint).flatten(),
                        z_index: frame.z_index,
                    };
                    append(sink.runs(), run);
                }
                continue;
            }
            if placed.space && placed.width > 0.0 && extra != 0.0 {
                cursor += extra;
            }
            let left = cursor;
            cursor += placed.width;
            if let Some(control) = &placed.control {
                emit_control(control, left, top, frame, document, styles, fonts, sink);
                continue;
            }
            if let Some(inside) = &placed.inline {
                emit_inline_box(
                    inside, left, top, placed.dy, frame, document, styles, fonts, sink,
                );
                continue;
            }
            if !placed.glyph {
                // A space inside an inline element paints that element's
                // background and border, as a glyph would. A transparent run
                // carries the paint and paints no glyph.
                if placed.space && placed.width > 0.0 && placed.style.paint.is_some() {
                    let leading = ((height - placed.style.font_size) / 2.0).max(0.0);
                    let run = TextRun {
                        x: left,
                        y: top + leading,
                        width: placed.width,
                        height: placed.style.font_size,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: placed.style.visible.then_some(placed.style.paint).flatten(),
                        z_index: frame.z_index,
                    };
                    append(sink.runs(), run);
                }
                continue;
            }
            let face = placed.style.face_id();
            let glyph = match (placed.character, face) {
                (Some(character), Some(font)) => Some(Glyph { character, font }),
                _ => None,
            };
            let box_height = match glyph {
                Some(glyph) => fonts.line_height_ratio(glyph.font) * placed.style.font_size,
                None => placed.style.font_size,
            };
            let leading = (height - box_height) / 2.0;
            let mut decoration = placed.style.decoration;
            if let Some(decoration) = decoration.as_mut() {
                // A percentage inset is a share of the line, which is the
                // closest the slice gets to the width of the inline box.
                decoration.inset = placed.style.resolved_inset(line.width);
            }
            // A glyph of Ahem is a square of the font size: the advance may
            // carry the letter spacing, but the square never widens. A glyph of
            // a real font carries its character and face for the painter.
            let run = TextRun {
                x: left,
                y: top + leading,
                width: if glyph.is_some() {
                    placed.width
                } else {
                    placed.style.font_size
                },
                height: box_height,
                glyph,
                color: if placed.style.visible {
                    placed.style.color
                } else {
                    [0, 0, 0, 0]
                },
                decoration,
                clip: frame.clip,
                z_index: frame.z_index,
                paint: placed.style.visible.then_some(placed.style.paint).flatten(),
            };
            append(sink.runs(), run);
        }
        top += height;
    }
    (top - y - end_trim).max(0.0)
}
