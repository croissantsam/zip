//! Recording of a laid-out page into a display list.
//!
//! This first recorder covers the common page layers: the canvas background,
//! box backgrounds, borders, shadows, images, text runs and SVG outlines. It
//! reads the same layout facts as [`crate::paint`] and follows the same paint
//! order for boxes and text. Gradients, filters, transforms, clip paths and
//! inline decorations are not recorded yet; the CPU painter remains the only
//! complete renderer until they are.

use std::collections::HashMap;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_gfx::{
    Border, BorderStyle as GfxBorderStyle, Color, Command, CornerRadii, DisplayList, GlyphRef,
    Gradient, GradientKind, GradientStop as GfxStop, ImageQuad, ImageResource, ImageSampling, Path,
    Rect, Shadow, TextRun as GfxTextRun,
};
use zip_layout::{BlockBox, ImageLayer, Layout};

use crate::RgbaImage;

/// Records the display list of one laid-out page.
///
/// `images` maps each URL of the layout to its decoded image. A URL without a
/// decoded image still gets a resource entry with a zero source size, so the
/// renderer draws nothing for it.
#[must_use]
pub fn record(
    layout: &Layout,
    viewport: ViewportSize,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> DisplayList {
    let mut list = DisplayList::new();
    for url in layout.image_urls() {
        let (width, height) = images
            .get(url)
            .map_or((0, 0), |image| (image.width(), image.height()));
        list.add_image(ImageResource {
            url: url.clone(),
            width,
            height,
        });
    }

    let canvas = Rect {
        x: 0.0,
        y: 0.0,
        width: viewport.width() as f32,
        height: viewport.height() as f32,
    };
    list.push(Command::FillRect {
        rect: canvas,
        radii: square(),
        color: Color::WHITE,
    });

    let root_background = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.background);
    let body_background = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.background);
    if let Some(color) = root_background.or(body_background) {
        push_fill(&mut list, canvas, square(), color);
    }
    let root_gradient = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.gradient.map(|gradient| (gradient, root)));
    let body_gradient = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.gradient.map(|gradient| (gradient, body)));
    if let Some((gradient, source)) = root_gradient.or(body_gradient) {
        push_gradient(&mut list, canvas, box_rect(&source), square(), &gradient);
    }
    let root_image = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.background_image);
    let body_image = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.background_image);
    if let Some(layer) = root_image.or(body_image) {
        push_canvas_image(&mut list, &layer, canvas);
    }

    let children = layout.children();
    let (recessed, in_flow, raised) = split_layers(children);
    if let Some(body) = layout.body() {
        if root_background.is_some() || body.background_clip_text {
            push_box(&mut list, &body);
        } else {
            push_shadow(&mut list, &body);
        }
    }
    if let Some(root) = layout.root() {
        push_shadow(&mut list, &root);
    }
    for index in recessed {
        push_box(&mut list, &children[index]);
    }
    for index in in_flow {
        push_box(&mut list, &children[index]);
    }
    for index in raised {
        push_box(&mut list, &children[index]);
    }

    for run in layout.text() {
        list.push(Command::Text {
            run: record_text_run(run),
        });
    }

    for shape in layout.svg_shapes() {
        if shape.group != zip_layout::SvgGroup::Shape {
            continue;
        }
        list.push(Command::Path {
            path: record_path(shape),
        });
    }
    list
}

/// The square corner radii.
fn square() -> CornerRadii {
    [[0.0; 2]; 4]
}

/// Converts one layout color to a display list color.
fn color(value: [u8; 4]) -> Color {
    Color::rgba(value[0], value[1], value[2], value[3])
}

/// Pushes a filled rounded rectangle when the color is visible.
fn push_fill(list: &mut DisplayList, rect: Rect, radii: CornerRadii, value: [u8; 4]) {
    if value[3] == 0 {
        return;
    }
    list.push(Command::FillRect {
        rect,
        radii,
        color: color(value),
    });
}

/// Converts the uniform border style of a box.
fn border_style(style: zip_layout::BorderStyle) -> GfxBorderStyle {
    match style {
        zip_layout::BorderStyle::Dashed => GfxBorderStyle::Dashed,
        zip_layout::BorderStyle::Dotted => GfxBorderStyle::Dotted,
        _ => GfxBorderStyle::Solid,
    }
}

/// Records the background, border, shadow and images of one box.
fn push_box(list: &mut DisplayList, block: &BlockBox) {
    if block.opacity <= 0.0 {
        return;
    }
    let frame = Rect {
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
    };
    let radii = block.border_radii;
    push_shadow(list, block);
    if !block.background_clip_text {
        let (area, inner) = match block.layer {
            Some(layer) => clipped_layer(frame, radii, layer.clip),
            None => (frame, radii),
        };
        if let Some(background) = block.background {
            push_fill(list, area, inner, background);
        }
        if let Some(gradient) = block.gradient2 {
            push_gradient(list, area, box_rect(block), inner, &gradient);
        }
        if let Some(gradient) = block.gradient {
            push_gradient(list, area, box_rect(block), inner, &gradient);
        }
    }
    if let Some(layer) = block.background_image2.as_ref() {
        push_image(list, layer, Some(frame));
    }
    if let Some(layer) = block.background_image.as_ref() {
        push_image(list, layer, Some(frame));
    }
    if let Some(layer) = block.content_image.as_ref() {
        push_image(list, layer, Some(frame));
    }
    if block.border_width > 0.0
        && let Some(border_color) = block.border_color
    {
        list.push(Command::Border {
            frame,
            border: Border {
                widths: [block.border_width; 4],
                styles: [border_style(block.border_style); 4],
                color: color(border_color),
            },
            radii,
        });
    }
}

/// Returns the border box of one block.
fn box_rect(block: &BlockBox) -> Rect {
    Rect {
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
    }
}

/// Records one gradient over `rect`, with its geometry taken from `line`.
fn push_gradient(
    list: &mut DisplayList,
    rect: Rect,
    line: Rect,
    radii: CornerRadii,
    gradient: &zip_layout::Gradient,
) {
    let stops: Vec<GfxStop> = gradient
        .stops()
        .iter()
        .map(|stop| GfxStop {
            offset: stop.position,
            color: color(stop.color),
        })
        .collect();
    if stops.is_empty() {
        return;
    }
    let kind = if gradient.is_conic() {
        let (across, down) = gradient.conic_center().unwrap_or((0.5, 0.5));
        GradientKind::Conic {
            center: [line.x + across * line.width, line.y + down * line.height],
            angle: gradient.angle_deg,
        }
    } else if let Some(radial) = gradient.radial_geometry() {
        GradientKind::Radial {
            center: [
                line.x + radial.center_x * line.width,
                line.y + radial.center_y * line.height,
            ],
            radius: [radial.radius_x * line.width, radial.radius_y * line.height],
        }
    } else {
        let radians = gradient.angle_deg.to_radians();
        let (sin, cos) = radians.sin_cos();
        let across = sin;
        let down = -cos;
        let length = line.width * across.abs() + line.height * down.abs();
        let center = [line.x + line.width / 2.0, line.y + line.height / 2.0];
        GradientKind::Linear {
            start: [
                center[0] - across * length / 2.0,
                center[1] - down * length / 2.0,
            ],
            end: [
                center[0] + across * length / 2.0,
                center[1] + down * length / 2.0,
            ],
        }
    };
    list.push(Command::Gradient {
        rect,
        line,
        radii,
        gradient: Gradient {
            kind,
            stops,
            repeating: gradient.is_repeating(),
        },
    });
}

/// Records the outer shadow of a box when it is visible.
fn push_shadow(list: &mut DisplayList, block: &BlockBox) {
    let Some(shadow) = block.shadow.as_ref() else {
        return;
    };
    if shadow.color[3] == 0 {
        return;
    }
    list.push(Command::Shadow {
        shadow: Shadow {
            rect: Rect {
                x: block.x,
                y: block.y,
                width: block.width,
                height: block.height,
            },
            radii: block.border_radii,
            offset: [shadow.x, shadow.y],
            blur: shadow.blur,
            spread: shadow.spread,
            color: color(shadow.color),
        },
    });
}

/// Returns the clip rectangle of a background layer and the corner radii of
/// that rectangle, reduced by the inset from the border box.
fn clipped_layer(frame: Rect, radii: CornerRadii, clip: [f32; 4]) -> (Rect, CornerRadii) {
    let rect = Rect::from_edges(clip[0], clip[1], clip[2], clip[3]);
    let left = (rect.x - frame.x).max(0.0);
    let top = (rect.y - frame.y).max(0.0);
    let right = (frame.right() - rect.right()).max(0.0);
    let bottom = (frame.bottom() - rect.bottom()).max(0.0);
    let inner = [
        [(radii[0][0] - left).max(0.0), (radii[0][1] - top).max(0.0)],
        [(radii[1][0] - right).max(0.0), (radii[1][1] - top).max(0.0)],
        [
            (radii[2][0] - right).max(0.0),
            (radii[2][1] - bottom).max(0.0),
        ],
        [
            (radii[3][0] - left).max(0.0),
            (radii[3][1] - bottom).max(0.0),
        ],
    ];
    (rect, inner)
}

/// Records an image layer painted over the whole canvas.
fn push_canvas_image(list: &mut DisplayList, layer: &ImageLayer, canvas: Rect) {
    list.push(Command::Image {
        image: ImageQuad {
            resource: layer.resource,
            rect: Rect {
                x: layer.x,
                y: layer.y,
                width: layer.width,
                height: layer.height,
            },
            clip: canvas,
            frame: canvas,
            radii: square(),
            sampling: sampling(layer),
            repeat: [layer.repeat_x, layer.repeat_y],
        },
    });
}

/// Maps the image rendering of a layer to a display list sampling mode.
fn sampling(layer: &ImageLayer) -> ImageSampling {
    match layer.image_rendering {
        zip_layout::ImageRendering::Auto => ImageSampling::Linear,
        zip_layout::ImageRendering::Pixelated => ImageSampling::Nearest,
    }
}

/// Records one image layer as an image quad.
fn push_image(list: &mut DisplayList, layer: &ImageLayer, frame: Option<Rect>) {
    let clip = Rect::from_edges(layer.clip[0], layer.clip[1], layer.clip[2], layer.clip[3]);
    let radii = if let Some(frame) = frame {
        let radius = layer.radius;
        [
            [
                radius.min(frame.width / 2.0),
                radius.min(frame.height / 2.0),
            ],
            [
                radius.min(frame.width / 2.0),
                radius.min(frame.height / 2.0),
            ],
            [
                radius.min(frame.width / 2.0),
                radius.min(frame.height / 2.0),
            ],
            [
                radius.min(frame.width / 2.0),
                radius.min(frame.height / 2.0),
            ],
        ]
    } else {
        square()
    };
    let box_frame = frame.unwrap_or(Rect {
        x: layer.frame[0],
        y: layer.frame[1],
        width: layer.frame[2] - layer.frame[0],
        height: layer.frame[3] - layer.frame[1],
    });
    list.push(Command::Image {
        image: ImageQuad {
            resource: layer.resource,
            rect: Rect {
                x: layer.x,
                y: layer.y,
                width: layer.width,
                height: layer.height,
            },
            clip,
            frame: box_frame,
            radii,
            sampling: sampling(layer),
            repeat: [layer.repeat_x, layer.repeat_y],
        },
    });
}

/// Splits the children of the page into negative, normal and positive layers.
fn split_layers(children: &[BlockBox]) -> (Vec<usize>, Vec<usize>, Vec<usize>) {
    let mut recessed = Vec::new();
    let mut in_flow = Vec::new();
    let mut raised = Vec::new();
    for (index, child) in children.iter().enumerate() {
        if child.z_index < 0 {
            recessed.push(index);
        } else if child.z_index > 0 {
            raised.push(index);
        } else {
            in_flow.push(index);
        }
    }
    raised.sort_by_key(|index| children[*index].z_index);
    (recessed, in_flow, raised)
}

/// Records one text run.
fn record_text_run(run: &zip_layout::TextRun) -> GfxTextRun {
    GfxTextRun {
        rect: Rect {
            x: run.x,
            y: run.y,
            width: run.width,
            height: run.height,
        },
        glyph: run.glyph.map(|glyph| GlyphRef {
            character: glyph.character,
            font: glyph.font,
        }),
        color: color(run.color),
        clip: run.clip,
    }
}

/// Records one SVG shape as a filled or stroked path.
fn record_path(shape: &zip_layout::SvgShape) -> Path {
    Path {
        subpaths: shape.subpaths.clone(),
        closed: shape.closed.clone(),
        fill: shape.fill.map(color),
        gradient: None,
        stroke: shape.stroke.map(color),
        stroke_width: shape.stroke_width,
    }
}
