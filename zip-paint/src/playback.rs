//! CPU execution of a display list.
//!
//! This is the reference executor for [`crate::record`]. It reuses the pixel
//! routines of the painter, so a recorded command paints the same pixels as the
//! corresponding layout boxes. Commands that the recorder does not emit yet
//! (clip and transform push/pop) are ignored here.

use std::collections::HashMap;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_gfx::{BorderStyle as GfxBorderStyle, Command, DisplayList, Rect as GfxRect};
use zip_layout::{BoxShadow, CornerShape, FontSet, ImageLayer, SvgShape};

use crate::RgbaImage;
use crate::asset::{self, Assets};
use crate::rect::{self, Rect};
use crate::{border, gradient, shadow, svg, text};

/// Paints a recorded display list into a new image with the CPU routines.
///
/// `images` maps each image URL of the list to its decoded pixels. Returns
/// `None` when the viewport has a zero side or the buffer does not fit in
/// memory.
#[must_use]
pub fn paint_display_list(
    list: &DisplayList,
    viewport: ViewportSize,
    fonts: &FontSet,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), [0, 0, 0, 0])?;
    let urls: Vec<String> = list
        .images()
        .iter()
        .map(|resource| resource.url.clone())
        .collect();
    let assets = Assets {
        urls: &urls,
        images,
    };
    for command in list.commands() {
        match command {
            Command::FillRect { rect, radii, color } => {
                let frame = device_rect(*rect);
                rect::fill_radii(
                    &mut image,
                    frame,
                    frame,
                    [color.r, color.g, color.b, color.a],
                    *radii,
                    CornerShape::Round,
                );
            }
            Command::Border {
                frame,
                border: stroke,
                radii,
            } => {
                let style = layout_border_style(stroke.styles[0]);
                border::paint_radii(
                    &mut image,
                    device_rect(*frame),
                    stroke.widths[0],
                    [
                        stroke.color.r,
                        stroke.color.g,
                        stroke.color.b,
                        stroke.color.a,
                    ],
                    style,
                    *radii,
                    CornerShape::Round,
                );
            }
            Command::Shadow { shadow } => {
                let frame = device_rect(shadow.rect);
                let radius = shadow.radii[0][0].min(shadow.radii[0][1]);
                let cast = BoxShadow {
                    x: shadow.offset[0],
                    y: shadow.offset[1],
                    blur: shadow.blur,
                    spread: shadow.spread,
                    color: [
                        shadow.color.r,
                        shadow.color.g,
                        shadow.color.b,
                        shadow.color.a,
                    ],
                };
                shadow::paint(&mut image, frame, radius, &cast, CornerShape::Round);
            }
            Command::Image { image: quad } => {
                let layer = ImageLayer {
                    resource: quad.resource,
                    x: quad.rect.x,
                    y: quad.rect.y,
                    width: quad.rect.width,
                    height: quad.rect.height,
                    repeat_x: quad.repeat[0],
                    repeat_y: quad.repeat[1],
                    clip: [
                        quad.clip.x,
                        quad.clip.y,
                        quad.clip.right(),
                        quad.clip.bottom(),
                    ],
                    frame: [
                        quad.frame.x,
                        quad.frame.y,
                        quad.frame.right(),
                        quad.frame.bottom(),
                    ],
                    radius: quad.radii[0][0],
                    corner_shape: CornerShape::Round,
                    image_rendering: match quad.sampling {
                        zip_gfx::ImageSampling::Nearest => zip_layout::ImageRendering::Pixelated,
                        zip_gfx::ImageSampling::Linear => zip_layout::ImageRendering::Auto,
                    },
                };
                asset::paint(&mut image, &layer, &assets, None);
            }
            Command::Text { run } => {
                let mut layout_run = zip_layout::TextRun {
                    x: run.rect.x,
                    y: run.rect.y,
                    width: run.rect.width,
                    height: run.rect.height,
                    glyph: run.glyph.map(|glyph| zip_layout::Glyph {
                        character: glyph.character,
                        font: glyph.font,
                    }),
                    color: [run.color.r, run.color.g, run.color.b, run.color.a],
                    clip: run.clip,
                    ..zip_layout::TextRun::default()
                };
                layout_run.decoration = None;
                text::paint(&mut image, std::slice::from_ref(&layout_run), fonts);
            }
            Command::Path { path } => {
                let shape = SvgShape {
                    subpaths: path.subpaths.clone(),
                    closed: path.closed.clone(),
                    fill: path.fill.map(|color| [color.r, color.g, color.b, color.a]),
                    stroke: path
                        .stroke
                        .map(|color| [color.r, color.g, color.b, color.a]),
                    stroke_width: path.stroke_width,
                    ..SvgShape::default()
                };
                svg::paint(&mut image, std::slice::from_ref(&shape), fonts, &assets);
            }
            Command::Gradient {
                rect,
                line,
                radii,
                gradient,
            } => {
                if let Some(gradient) = layout_gradient(gradient, *line) {
                    let frame = device_rect(*rect);
                    gradient::paint_in_radii(
                        &mut image,
                        frame,
                        device_rect(*line),
                        &gradient,
                        *radii,
                        CornerShape::Round,
                    );
                }
            }
            Command::PushClip { .. }
            | Command::PopClip
            | Command::PushTransform { .. }
            | Command::PopTransform => {}
        }
    }
    Some(image)
}

/// Builds a layout gradient from a recorded gradient and its geometry box.
fn layout_gradient(gradient: &zip_gfx::Gradient, line: GfxRect) -> Option<zip_layout::Gradient> {
    let stops: Vec<zip_layout::GradientStop> = gradient
        .stops
        .iter()
        .map(|stop| {
            zip_layout::GradientStop::new(
                stop.offset,
                [stop.color.r, stop.color.g, stop.color.b, stop.color.a],
            )
        })
        .collect();
    let built = match gradient.kind {
        zip_gfx::GradientKind::Linear { start, end } => {
            let angle = (end[0] - start[0]).atan2(-(end[1] - start[1])).to_degrees();
            zip_layout::Gradient::new(angle, &stops)
        }
        zip_gfx::GradientKind::Radial { center, radius } => {
            if line.width <= 0.0 || line.height <= 0.0 {
                return None;
            }
            zip_layout::Gradient::radial(
                zip_layout::Radial {
                    center_x: (center[0] - line.x) / line.width,
                    center_y: (center[1] - line.y) / line.height,
                    radius_x: radius[0] / line.width,
                    radius_y: radius[1] / line.height,
                },
                &stops,
            )
        }
        zip_gfx::GradientKind::Conic { angle, .. } => zip_layout::Gradient::conic(angle, &stops),
    };
    Some(if gradient.repeating {
        built.repeating()
    } else {
        built
    })
}

/// Converts a display list rectangle to a device pixel rectangle.
fn device_rect(rect: GfxRect) -> Rect {
    Rect {
        x: rect.x.round() as i32,
        y: rect.y.round() as i32,
        width: rect.width.max(0.0).round() as u32,
        height: rect.height.max(0.0).round() as u32,
    }
}

/// Converts a display list border style to a layout border style.
fn layout_border_style(style: GfxBorderStyle) -> zip_layout::BorderStyle {
    match style {
        GfxBorderStyle::Solid => zip_layout::BorderStyle::Solid,
        GfxBorderStyle::Dashed => zip_layout::BorderStyle::Dashed,
        GfxBorderStyle::Dotted => zip_layout::BorderStyle::Dotted,
    }
}
