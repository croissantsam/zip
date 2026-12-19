//! Repeated background layer reads of a computed style.

use super::border;
use crate::color;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

pub(crate) fn layer(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage),
            repeat: style.get(PropertyId::BackgroundRepeat).trim(),
            position: style.get(PropertyId::BackgroundPosition).trim(),
            size: style.get(PropertyId::BackgroundSize).trim(),
            clip: style.get(PropertyId::BackgroundClip).trim(),
            x,
            y,
            width,
            height,
        },
    )
}

/// Reads the repeated background layer of the second gradient.
pub(crate) fn layer2(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage2),
            repeat: style.get(PropertyId::BackgroundRepeat2).trim(),
            position: style.get(PropertyId::BackgroundPosition2).trim(),
            size: style.get(PropertyId::BackgroundSize2).trim(),
            clip: style.get(PropertyId::BackgroundClip2).trim(),
            x,
            y,
            width,
            height,
        },
    )
}

/// The values and box of one repeated background layer.
struct LayerSource<'a> {
    /// The `background-image` value.
    image: &'a str,
    /// The `background-repeat` value.
    repeat: &'a str,
    /// The `background-position` value.
    position: &'a str,
    /// The `background-size` value.
    size: &'a str,
    /// The `background-clip` value.
    clip: &'a str,
    /// Left edge of the box.
    x: f32,
    /// Top edge of the box.
    y: f32,
    /// Width of the box.
    width: f32,
    /// Height of the box.
    height: f32,
}

/// Reads one repeated background layer from its four layer properties.
fn layer_from(style: &ComputedStyle<'_>, source: LayerSource<'_>) -> Option<Background> {
    let LayerSource {
        image,
        repeat,
        position,
        size,
        clip,
        x,
        y,
        width,
        height,
    } = source;
    color::parse_gradient(image, width, height)?;
    if repeat.eq_ignore_ascii_case("repeat")
        && (position.is_empty() || position == "0% 0%")
        && size.eq_ignore_ascii_case("auto")
        && clip.eq_ignore_ascii_case("border-box")
    {
        return None;
    }
    let font = font_size_px(style);
    let (border, _) = border(Some(style));
    let area = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (tile_width, tile_height) = tile_size(size, area_width, area_height, font);
    let (across, down) = tile_offset(
        position,
        area_width - tile_width,
        area_height - tile_height,
        font,
    );
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    Some(Background {
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: area,
    })
}

/// Returns the area that `background-clip` keeps: the border box, the padding
/// box or the content box, as `left`, `top`, `right`, `bottom`.
pub(crate) fn clip_area(
    style: &ComputedStyle<'_>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    border: f32,
    clip: &str,
) -> [f32; 4] {
    let padding = |property: PropertyId| length_px(Some(style), property, width).unwrap_or(0.0);
    let inset = if clip.eq_ignore_ascii_case("content-box") {
        [
            border + padding(PropertyId::PaddingLeft),
            border + padding(PropertyId::PaddingTop),
            border + padding(PropertyId::PaddingRight),
            border + padding(PropertyId::PaddingBottom),
        ]
    } else if clip.eq_ignore_ascii_case("padding-box") {
        [border, border, border, border]
    } else {
        [0.0, 0.0, 0.0, 0.0]
    };
    [
        x + inset[0],
        y + inset[1],
        x + width - inset[2],
        y + height - inset[3],
    ]
}

/// Returns the size of one tile from `background-size`.
fn tile_size(size: &str, area_width: f32, area_height: f32, font: f32) -> (f32, f32) {
    let mut words = size.split_whitespace();
    let first = words.next().unwrap_or("auto");
    let second = words.next().unwrap_or("auto");
    let width = extent(first, area_width, font);
    let height = if second.eq_ignore_ascii_case("auto") && first.eq_ignore_ascii_case("auto") {
        area_height
    } else {
        extent(second, area_height, font)
    };
    (width.max(0.0), height.max(0.0))
}

/// Returns one axis of a tile size, where `auto`, `cover` and `contain` fill.
fn extent(word: &str, area: f32, font: f32) -> f32 {
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .map_or(area, |value| area * value / 100.0);
    }
    if let Some(length) = Length::read(word, font) {
        return length.resolve(area).unwrap_or(area);
    }
    area
}

/// Returns the offset of the first tile inside its area, from
/// `background-position`, where a percentage places the free space.
pub(crate) fn tile_offset(position: &str, free_x: f32, free_y: f32, font: f32) -> (f32, f32) {
    let mut words = position.split_whitespace();
    let first = words.next().unwrap_or("0%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    match second {
        Some(second) if vertical => (
            place(second, free_x, font).unwrap_or(0.0),
            place(first, free_y, font).unwrap_or(0.0),
        ),
        Some(second) => (
            place(first, free_x, font).unwrap_or(0.0),
            place(second, free_y, font).unwrap_or(0.0),
        ),
        None if vertical => (free_x / 2.0, place(first, free_y, font).unwrap_or(0.0)),
        None => (place(first, free_x, font).unwrap_or(0.0), free_y / 2.0),
    }
}

/// Returns one offset of a tile from one `background-position` word.
fn place(word: &str, free: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(free / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(free);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| free * value / 100.0);
    }
    Length::read(word, font).and_then(|length| length.resolve(free))
}

/// Returns whether a tile repeats across and down, from `background-repeat`.
///
/// `space` and `round` repeat like `repeat`: this slice puts the tiles edge to
/// edge and does not spread the leftover space.
pub(crate) fn repeat_axes(repeat: &str) -> (bool, bool) {
    let mut words = repeat.split_whitespace();
    let first = words.next().unwrap_or("repeat");
    let second = words.next();
    if let Some(second) = second {
        return (repeats(first), repeats(second));
    }
    if first.eq_ignore_ascii_case("no-repeat") {
        (false, false)
    } else if first.eq_ignore_ascii_case("repeat-x") {
        (true, false)
    } else if first.eq_ignore_ascii_case("repeat-y") {
        (false, true)
    } else {
        (true, true)
    }
}

/// Reports whether one word of `background-repeat` repeats its axis.
fn repeats(word: &str) -> bool {
    !word.eq_ignore_ascii_case("no-repeat")
}
