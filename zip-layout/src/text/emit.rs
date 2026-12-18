//! Turns the lines of one block into text runs.
//!
//! A run is a rectangle in viewport coordinates, plus its color and its
//! decoration. `justify` fills every line but the last one, and
//! `text-align-last` may place that last line on its own.

use super::lines::{self, Line};
use super::style::{Alignment, Indent};
use crate::font::FontSet;
use crate::{Containing, ContainingBlock, ContentRect, Flow, Glyph, TextRun};
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Where the lines of one block are placed.
pub(super) struct Frame {
    /// Left edge of the content box.
    pub x: f32,
    /// Top edge of the content box.
    pub y: f32,
    /// Width of the content box.
    pub width: f32,
    /// Alignment of the lines but the last one.
    pub align: Alignment,
    /// Alignment of the last line.
    pub last_align: Alignment,
    /// True when the text runs from right to left, so a line starts at its
    /// right edge and the glyphs of the line keep their order from there.
    pub rtl: bool,
    /// Height of a line box that carries no text of its own.
    pub line_height: f32,
    /// True when `text-box-trim` drops the leading above the first line.
    pub trim_start: bool,
    /// True when `text-box-trim` drops the leading below the last line.
    pub trim_end: bool,
    /// The containing block of the box, which the positioned descendants of
    /// its inline boxes resolve against.
    pub containing: Containing,
    /// `z-index` of the block that holds the runs.
    pub z_index: i32,
    /// Clip rectangle of the runs of this frame, in viewport pixels: `left`,
    /// `top`, `right`, `bottom`. Absent when nothing clips them.
    pub clip: Option<[f32; 4]>,
    /// Floats that line boxes of the block keep clear of.
    pub obstacles: Vec<lines::Obstacle>,
}

/// Where the runs of a block go, and where the block children of an inline box
/// are laid out when the layout flow is in reach.
pub(super) enum Sink<'a, 'f> {
    /// Text runs only: a caller that has no layout flow.
    Runs(&'a mut Vec<TextRun>),
    /// The flow of the page: its runs and its block boxes.
    Flow(&'a mut Flow<'f>),
}

impl Sink<'_, '_> {
    /// The text runs of the page being emitted.
    fn runs(&mut self) -> &mut Vec<TextRun> {
        match self {
            Self::Runs(runs) => runs,
            Self::Flow(flow) => flow.runs,
        }
    }
}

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
                // A control is a box of its own inside the line. Its border
                // box paints first, then its text is laid out inside its
                // content box, with its own width, alignment and direction.
                let outer_width = control.outer_width();
                let outer_height = control.outer_height();
                if let Some(paint) = control.paint {
                    let mut paint_frame = paint;
                    // The rectangle of a run is its content box, and the
                    // fragment grows it by the padding, so the border stands
                    // on the edge of the border box.
                    paint_frame.padding = [0.0; 4];
                    sink.runs().push(TextRun {
                        x: left,
                        y: top,
                        width: outer_width,
                        height: outer_height,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: Some(paint_frame),
                        z_index: frame.z_index,
                    });
                }
                let (across, down) = control.inner_origin();
                let inner_width = control.width.max(0.0);
                let inner = lines::build_hanging_last(
                    &control.tokens(fonts),
                    inner_width,
                    Indent::none(),
                    fonts,
                );
                let clip = if control.clips() {
                    let border = control.border();
                    Some(meet_clip(
                        frame.clip,
                        [
                            left + border,
                            top + border,
                            left + outer_width - border,
                            top + outer_height - border,
                        ],
                    ))
                } else {
                    frame.clip
                };
                let inner_frame = Frame {
                    x: left + across,
                    y: top + down,
                    width: inner_width,
                    align: control.align,
                    last_align: control.align,
                    rtl: control.rtl,
                    line_height: control.style.line_height,
                    trim_start: false,
                    trim_end: false,
                    containing: frame.containing,
                    z_index: frame.z_index,
                    clip,
                    obstacles: Vec::new(),
                };
                emit(&inner, &inner_frame, document, styles, fonts, sink);
                continue;
            }
            if let Some(inside) = &placed.inline {
                // An inline-block box paints its own border and background,
                // then its content is laid out inside its content box, at its
                // own width, alignment and direction.
                let outer_width = inside.box_width(fonts);
                let outer_height = inside.box_height(fonts);
                let style = styles.get(inside.node());
                let (dx, dy) = if crate::scheme(style) == crate::Scheme::Relative {
                    crate::flow::relative_shift(style, frame.width, None)
                } else {
                    (0.0, 0.0)
                };
                let box_left = left + inside.margin_left() + dx;
                let box_top = top + placed.dy + inside.margin_top() + dy;
                if let Some(paint) = inside.paint {
                    let mut paint_frame = paint;
                    paint_frame.padding = [0.0; 4];
                    sink.runs().push(TextRun {
                        x: box_left,
                        y: box_top,
                        width: outer_width,
                        height: outer_height,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: Some(paint_frame),
                        z_index: frame.z_index,
                    });
                }
                let (across, down) = inside.inner_origin();
                let inner_width = inside.width(fonts).max(0.0);
                let border = inside.border();
                let declared_height = inside.declared_height();
                if let Some((url, intrinsic)) = inside.image() {
                    if let Sink::Flow(flow) = sink {
                        let style = styles.get(inside.node());
                        let content = [
                            box_left + across,
                            box_top + down,
                            inner_width,
                            declared_height.unwrap_or(0.0),
                        ];
                        let layer = crate::image::content_layer(
                            style,
                            crate::image::ContentImage {
                                content,
                                intrinsic: *intrinsic,
                                url: url.clone(),
                                frame: [
                                    box_left,
                                    box_top,
                                    box_left + outer_width,
                                    box_top + outer_height,
                                ],
                                radius: 0.0,
                                corner_shape: crate::CornerShape::Round,
                            },
                            flow.image_urls,
                        );
                        flow.boxes.push(crate::BlockBox {
                            x: box_left,
                            y: box_top,
                            width: outer_width,
                            height: outer_height,
                            background: None,
                            border_width: 0.0,
                            border_color: None,
                            border_style: crate::BorderStyle::None,
                            border_radius: 0.0,
                            corner_shape: crate::CornerShape::Round,
                            clip_path: None,
                            gradient: None,
                            gradient2: None,
                            layer: None,
                            layer2: None,
                            background_clip_text: false,
                            shadow: None,
                            outline: None,
                            clip: frame.clip,
                            clips: false,
                            clips_y: false,
                            transform: None,
                            z_index: frame.z_index,
                            transformed_ancestor: false,
                            containing_block: ContainingBlock::Flow,
                            overflow_clip: None,
                            border_left: None,
                            border_right: None,
                            border_top: None,
                            border_bottom: None,
                            background_image: None,
                            background_image2: None,
                            content_image: layer,
                        });
                    }
                    continue;
                }
                // A positioned inline-block is the containing block of its
                // positioned descendants; a static one leaves them to the
                // containing block of the block it stands in.
                let inner_containing = if inside.positioned() {
                    Containing {
                        x: box_left + border,
                        y: box_top + border,
                        width: (outer_width - 2.0 * border).max(0.0),
                        height: None,
                        owner: ContainingBlock::Flow,
                    }
                } else {
                    frame.containing
                };
                // The block children of the element take its content box, at
                // the width of the inline box, and give the box its height.
                let mut blocks_height = 0.0;
                if inside.has_blocks()
                    && let Sink::Flow(flow) = sink
                {
                    let content = ContentRect {
                        x: box_left + across,
                        y: box_top + down,
                        width: inner_width,
                        height: declared_height,
                    };
                    blocks_height = crate::layout_children(
                        document,
                        inside.node(),
                        styles,
                        content,
                        false,
                        inner_containing,
                        flow,
                    );
                }
                let inner = inside.lines(fonts);
                let clip = if inside.clips() {
                    Some(meet_clip(
                        frame.clip,
                        [
                            box_left + border,
                            box_top + border,
                            box_left + outer_width - border,
                            box_top + outer_height - border,
                        ],
                    ))
                } else {
                    frame.clip
                };
                let inner_frame = Frame {
                    x: box_left + across,
                    y: box_top + down + blocks_height,
                    width: inner_width,
                    align: inside.align,
                    last_align: inside.align,
                    rtl: inside.rtl,
                    line_height: inside.style.line_height,
                    trim_start: false,
                    trim_end: false,
                    containing: inner_containing,
                    z_index: frame.z_index,
                    clip,
                    obstacles: Vec::new(),
                };
                emit(&inner, &inner_frame, document, styles, fonts, sink);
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

/// Meets two clip rectangles, keeping the inner edges of both.
fn meet_clip(outer: Option<[f32; 4]>, inner: [f32; 4]) -> [f32; 4] {
    match outer {
        Some([left, top, right, bottom]) => [
            inner[0].max(left),
            inner[1].max(top),
            inner[2].min(right),
            inner[3].min(bottom),
        ],
        None => inner,
    }
}

/// Appends one run, or widens the previous one when the two touch and look the
/// same. A stretch of Ahem glyphs is one rectangle either way.
fn append(runs: &mut Vec<TextRun>, run: TextRun) {
    match runs.last_mut() {
        Some(previous)
            if previous.glyph.is_none()
                && run.glyph.is_none()
                && previous.color == run.color
                && previous.decoration == run.decoration
                && previous.paint == run.paint
                && (previous.height - run.height).abs() < 0.5
                && (previous.y - run.y).abs() < 0.5
                && (previous.x + previous.width - run.x).abs() < 0.5 =>
        {
            previous.width += run.width;
        }
        _ => runs.push(run),
    }
}

/// Returns the leading above and below the glyphs of one line, in CSS pixels.
///
/// A line box taller than its text keeps half of the difference above and half
/// below, so the taller it is the more `text-box-trim` takes back. A line with
/// no glyph has no text box to trim.
fn leading(line: &Line, height: f32) -> f32 {
    line.placed
        .iter()
        .filter(|placed| placed.glyph)
        .map(|placed| ((height - placed.style.font_size) / 2.0).max(0.0))
        .fold(0.0, f32::max)
}
