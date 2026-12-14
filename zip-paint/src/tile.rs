//! The repeated background layer of one box.
//!
//! A layer is one tile, repeated across the area that `background-clip` keeps.
//! The gradient of the box is the tile, and it scales to the tile, not to the
//! box, which is what `background-size` means. Tiles paint over the background
//! color and under the border, and a tile that crosses its clip area paints
//! only the part inside it, while keeping the geometry of the whole tile.

use crate::RgbaImage;
use crate::gradient;
use crate::rect::Rect;
use zip_layout::{Background, Gradient};

/// Paints every tile of one layer, in the order of the grid.
///
/// A tile of a zero side paints nothing, and so does an empty clip area. A tile
/// that does not repeat paints once, where its position puts it, even when that
/// is outside the clip area.
pub(crate) fn paint(image: &mut RgbaImage, layer: &Background, gradient: &Gradient) {
    let clip = Rect {
        x: layer.clip[0].round() as i32,
        y: layer.clip[1].round() as i32,
        width: (layer.clip[2] - layer.clip[0]).max(0.0).round() as u32,
        height: (layer.clip[3] - layer.clip[1]).max(0.0).round() as u32,
    };
    let width = layer.width.round() as i32;
    let height = layer.height.round() as i32;
    if clip.is_empty() {
        return;
    }
    // A tile smaller than a pixel rounds to nothing. The pages of WPT that
    // declare such a size paint one color, so covering the clip area with the
    // whole gradient is what the eye sees; painting nothing is not.
    if width <= 0 || height <= 0 {
        gradient::paint_tile(image, clip, clip, gradient);
        return;
    }
    let origin_x = layer.x.round() as i32;
    let origin_y = layer.y.round() as i32;
    // A repeating axis starts at the first tile at or before the clip edge, so
    // the pattern keeps the phase its origin gives it.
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
            let visible = tile.clip(Some(layer.clip));
            if !visible.is_empty() {
                gradient::paint_tile(image, visible, tile, gradient);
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
