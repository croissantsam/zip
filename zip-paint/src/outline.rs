//! The outline of a box.
//!
//! An outline is a frame outside the border box. It takes no room in layout, so
//! it may cross the edge of the canvas, and the painter clips it there. The
//! frame is drawn with the pattern of a border: a solid band, a dash or a dot,
//! in the style of the outline.

use crate::RgbaImage;
use crate::border;
use crate::rect::Rect;
use zip_layout::Outline;

/// Paints the outline of one box, outside its border box.
///
/// A zero width, a style of `none`, a transparent color, or a box with no pixel
/// paints nothing. The `offset` moves the frame away from the box; a negative
/// one paints over the box, as CSS allows.
pub(crate) fn paint(image: &mut RgbaImage, frame: Rect, outline: &Outline) {
    let width = outline.width.round().max(0.0) as u32;
    if width == 0 || frame.is_empty() || outline.color[3] == 0 {
        return;
    }
    let Some(outer) = outer(frame, outline.offset, width) else {
        return;
    };
    border::frame(image, outer, width, outline.color, outline.style);
}

/// Returns the rectangle a frame of `width` pixels outside the box, `offset`
/// pixels away, occupies.
///
/// The rectangle may leave the canvas; every band of the frame is clipped to
/// the image when it paints. Returns `None` when a side of the frame has no
/// pixel.
fn outer(frame: Rect, offset: f32, width: u32) -> Option<Rect> {
    let offset = if offset.is_finite() {
        offset.round() as i32
    } else {
        0
    };
    let grow = offset.saturating_add_unsigned(width);
    let left = frame.x.checked_sub(grow)?;
    let top = frame.y.checked_sub(grow)?;
    let horizontal = frame
        .width
        .checked_add(u32::try_from(grow.checked_mul(2)?).ok()?)?;
    let vertical = frame
        .height
        .checked_add(u32::try_from(grow.checked_mul(2)?).ok()?)?;
    Some(Rect {
        x: left,
        y: top,
        width: horizontal,
        height: vertical,
    })
}
