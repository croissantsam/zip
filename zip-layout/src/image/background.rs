//! Background image tiles of a box.

use super::link_params::augment_svg_url;
use crate::*;
use std::collections::HashMap;
use zip_style::{ComputedStyle, PropertyId};

/// Registers one URL in the layout URL list and returns its index.
pub(super) fn register_url(url: String, urls: &mut Vec<String>) -> u32 {
    if let Some(index) = urls.iter().position(|existing| existing == &url) {
        return index as u32;
    }
    urls.push(url);
    (urls.len().saturating_sub(1)) as u32
}

/// The property slots and box geometry of one background image layer.
pub(crate) struct BackgroundLayer {
    /// Property that names the image.
    pub(crate) image: PropertyId,
    /// Property that names the repeat mode.
    pub(crate) repeat: PropertyId,
    /// Property that names the position.
    pub(crate) position: PropertyId,
    /// Property that names the size.
    pub(crate) size: PropertyId,
    /// Property that names the clip area.
    pub(crate) clip: PropertyId,
    /// Left edge of the box.
    pub(crate) x: f32,
    /// Top edge of the box.
    pub(crate) y: f32,
    /// Width of the box.
    pub(crate) width: f32,
    /// Height of the box.
    pub(crate) height: f32,
    /// Frame of the box, as left, top, right, bottom.
    pub(crate) frame: [f32; 4],
    /// Corner radius of the box.
    pub(crate) radius: f32,
    /// Shape of the corners of the box.
    pub(crate) corner_shape: CornerShape,
}

/// Reads one background image layer of a box.
pub(crate) fn background_layer(
    style: Option<&ComputedStyle<'_>>,
    layer: BackgroundLayer,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) -> Option<ImageLayer> {
    let BackgroundLayer {
        image,
        repeat,
        position,
        size,
        clip,
        x,
        y,
        width,
        height,
        frame,
        radius,
        corner_shape,
    } = layer;
    let style = style?;
    let (url, modifiers) = layer_url(style.get(image), 0)?;
    let intrinsic = image_sizes.get(&url)?;
    if intrinsic.width == 0 || intrinsic.height == 0 {
        return None;
    }
    let url = augment_svg_url(Some(style), &url, &modifiers);
    let resource = register_url(url, image_urls);
    let font = font_size_px(style);
    let (border, _) = border(Some(style));
    let repeat = style.get(repeat).trim();
    let position = style.get(position).trim();
    let size = style.get(size).trim();
    let clip = style.get(clip).trim();
    let area = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (tile_width, tile_height) = image_tile_size(
        intrinsic.width as f32,
        intrinsic.height as f32,
        size,
        area_width,
        area_height,
        font,
    );
    let (across, down) = tile_offset(
        position,
        area_width - tile_width,
        area_height - tile_height,
        font,
    );
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    Some(ImageLayer {
        resource,
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: area,
        frame,
        radius,
        corner_shape,
    })
}

/// Returns the tile size of a background image from `background-size`.
fn image_tile_size(
    image_width: f32,
    image_height: f32,
    size: &str,
    area_width: f32,
    area_height: f32,
    font: f32,
) -> (f32, f32) {
    let words: Vec<&str> = size.split_whitespace().collect();
    let first = words.first().copied().unwrap_or("auto");
    let second = words.get(1).copied().unwrap_or("auto");
    if first.eq_ignore_ascii_case("cover") || first.eq_ignore_ascii_case("contain") {
        let across = area_width / image_width.max(1.0);
        let down = area_height / image_height.max(1.0);
        let scale = if first.eq_ignore_ascii_case("cover") {
            across.max(down)
        } else {
            across.min(down)
        };
        return (
            (image_width * scale).max(0.0),
            (image_height * scale).max(0.0),
        );
    }
    let width = image_extent(first, area_width, font);
    let height = image_extent(second, area_height, font);
    match (width, height) {
        (None, None) => (image_width, image_height),
        (Some(width), None) => (width, width * image_height / image_width.max(1.0)),
        (None, Some(height)) => (height * image_width / image_height.max(1.0), height),
        (Some(width), Some(height)) => (width, height),
    }
}

/// Reads one side of `background-size`; `None` is `auto`.
fn image_extent(word: &str, area: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        return None;
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| area * value / 100.0);
    }
    if let Some(pixels) = pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("em", font), ("ch", font), ("rem", 16.0)] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}
