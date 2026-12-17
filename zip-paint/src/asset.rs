//! Painting of decoded image resources: background tiles and replaced content.
//!
//! Layout supplies one [`ImageLayer`] per painted image, with the destination
//! rectangle after `background-size` or `object-fit` and `object-position`. The
//! painter samples the decoded RGBA image into that rectangle, respecting its
//! repeat axes, clip rectangle and rounded corners.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use std::collections::HashMap;
use zip_layout::ImageLayer;

/// The decoded images of one paint call, by URL.
pub(crate) struct Assets<'a> {
    /// URLs that layout image indices point at.
    pub(crate) urls: &'a [String],
    /// Decoded pixels of each URL present on the page.
    pub(crate) images: &'a HashMap<String, RgbaImage>,
}

impl Assets<'_> {
    /// Returns the decoded image of one layer.
    fn resolve(&self, layer: &ImageLayer) -> Option<&RgbaImage> {
        let url = self.urls.get(layer.resource as usize)?;
        self.images.get(url)
    }
}

/// Paints one image layer, clipped by `limit` when the box clips it.
pub(crate) fn paint(
    image: &mut RgbaImage,
    layer: &ImageLayer,
    assets: &Assets<'_>,
    limit: Option<Rect>,
) {
    let Some(source) = assets.resolve(layer) else {
        return;
    };
    if source.width() == 0 || source.height() == 0 {
        return;
    }
    let clip = Rect {
        x: layer.clip[0].round() as i32,
        y: layer.clip[1].round() as i32,
        width: (layer.clip[2] - layer.clip[0]).max(0.0).round() as u32,
        height: (layer.clip[3] - layer.clip[1]).max(0.0).round() as u32,
    };
    let clip = match limit {
        Some(limit) => intersect(clip, limit),
        None => clip,
    };
    if clip.is_empty() {
        return;
    }
    let width = layer.width.round() as i32;
    let height = layer.height.round() as i32;
    if width <= 0 || height <= 0 {
        return;
    }
    let origin_x = layer.x.round() as i32;
    let origin_y = layer.y.round() as i32;
    let start_x = if layer.repeat_x {
        origin_x - (origin_x - clip.x).div_euclid(width) * width
    } else {
        origin_x
    };
    let start_y = if layer.repeat_y {
        origin_y - (origin_y - clip.y).div_euclid(height) * height
    } else {
        origin_y
    };
    let right = clip.x + clip.width as i32;
    let bottom = clip.y + clip.height as i32;
    let frame = Rect {
        x: layer.frame[0].round() as i32,
        y: layer.frame[1].round() as i32,
        width: (layer.frame[2] - layer.frame[0]).max(0.0).round() as u32,
        height: (layer.frame[3] - layer.frame[1]).max(0.0).round() as u32,
    };
    let mut x = start_x;
    while x < right {
        let mut y = start_y;
        while y < bottom {
            let tile = Rect {
                x,
                y,
                width: width as u32,
                height: height as u32,
            };
            let visible = intersect(tile, clip);
            if !visible.is_empty() {
                draw_tile(
                    image,
                    source,
                    tile,
                    visible,
                    frame,
                    layer.radius,
                    layer.corner_shape,
                );
            }
            if !layer.repeat_y {
                break;
            }
            y += height;
        }
        if !layer.repeat_x {
            break;
        }
        x += width;
    }
}

/// Paints one image over the whole canvas, for a root or body background.
pub(crate) fn paint_canvas(
    image: &mut RgbaImage,
    layer: &ImageLayer,
    canvas: Rect,
    assets: &Assets<'_>,
) {
    let mut layer = *layer;
    layer.clip = [
        canvas.x as f32,
        canvas.y as f32,
        (canvas.x + canvas.width as i32) as f32,
        (canvas.y + canvas.height as i32) as f32,
    ];
    layer.frame = layer.clip;
    layer.radius = 0.0;
    paint(image, &layer, assets, None);
}

/// Intersects two device pixel rectangles.
fn intersect(a: Rect, b: Rect) -> Rect {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = (a.x + a.width as i32).min(b.x + b.width as i32);
    let y1 = (a.y + a.height as i32).min(b.y + b.height as i32);
    Rect {
        x: x0,
        y: y0,
        width: (x1 - x0).max(0) as u32,
        height: (y1 - y0).max(0) as u32,
    }
}

/// Draws one tile of an image into its visible part.
fn draw_tile(
    image: &mut RgbaImage,
    source: &RgbaImage,
    tile: Rect,
    visible: Rect,
    frame: Rect,
    radius: f32,
    shape: zip_layout::CornerShape,
) {
    if visible.is_empty() || tile.width == 0 || tile.height == 0 {
        return;
    }
    let tile_left = tile.x as f32;
    let tile_top = tile.y as f32;
    let tile_width = tile.width as f32;
    let tile_height = tile.height as f32;
    let source_width = source.width() as f32;
    let source_height = source.height() as f32;
    for row in 0..visible.height {
        for column in 0..visible.width {
            let x = i64::from(visible.x) + i64::from(column);
            let y = i64::from(visible.y) + i64::from(row);
            if radius > 0.0 && !rect::inside_shaped(frame, radius, shape, x, y) {
                continue;
            }
            let (Ok(px), Ok(py)) = (u32::try_from(x), u32::try_from(y)) else {
                continue;
            };
            let across = (x as f32 + 0.5 - tile_left) / tile_width * source_width - 0.5;
            let down = (y as f32 + 0.5 - tile_top) / tile_height * source_height - 0.5;
            let color = sample(source, across, down);
            rect::set(image, px, py, color);
        }
    }
}

/// Samples an image bilinearly, with premultiplied alpha, clamping at the edge.
fn sample(source: &RgbaImage, x: f32, y: f32) -> [u8; 4] {
    let max_x = source.width().saturating_sub(1) as f32;
    let max_y = source.height().saturating_sub(1) as f32;
    let x = x.clamp(0.0, max_x);
    let y = y.clamp(0.0, max_y);
    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let x1 = (x0 + 1).min(source.width().saturating_sub(1));
    let y1 = (y0 + 1).min(source.height().saturating_sub(1));
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let mut channels = [0.0_f32; 4];
    for (sx, sy, weight) in [
        (x0, y0, (1.0 - fx) * (1.0 - fy)),
        (x1, y0, fx * (1.0 - fy)),
        (x0, y1, (1.0 - fx) * fy),
        (x1, y1, fx * fy),
    ] {
        let Some(pixel) = source.pixel(sx, sy) else {
            continue;
        };
        let alpha = f32::from(pixel[3]);
        channels[0] += f32::from(pixel[0]) * alpha * weight;
        channels[1] += f32::from(pixel[1]) * alpha * weight;
        channels[2] += f32::from(pixel[2]) * alpha * weight;
        channels[3] += alpha * weight;
    }
    if channels[3] <= 0.0 {
        return [0, 0, 0, 0];
    }
    let alpha = channels[3];
    [
        (channels[0] / alpha).round().clamp(0.0, 255.0) as u8,
        (channels[1] / alpha).round().clamp(0.0, 255.0) as u8,
        (channels[2] / alpha).round().clamp(0.0, 255.0) as u8,
        alpha.round().clamp(0.0, 255.0) as u8,
    ]
}
