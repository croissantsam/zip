//! Page pixel copies for the viewport and the whole content.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ptr;
use zip_engine::{EngineError, PageId};

/// Copies the pixels of the current page as 8-bit RGBA.
///
/// The layout is row-major from the top row, four bytes per pixel, at the page
/// viewport size. `out_width` and `out_height` receive that size, and
/// `out_length` the byte count. The buffer must hold `width * height * 4`
/// bytes; a null or too small buffer returns [`ZipStatus::BufferTooSmall`]
/// after writing the size. The document stays private: only pixels leave.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_width`, `out_height` and
/// `out_length` must be null or point to writable storage for one value each.
/// `buffer` must be null or point to writable storage for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_copy_page_pixels(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut u8,
    capacity: usize,
    out_width: *mut u32,
    out_height: *mut u32,
    out_length: *mut usize,
) -> ZipStatus {
    // SAFETY: The caller promises the same pointer rules as this function.
    unsafe {
        copy_page_pixels(
            engine, page_id, buffer, capacity, out_width, out_height, out_length, false,
        )
    }
}

/// Copies the pixels of the whole current page as 8-bit RGBA.
///
/// This works like [`zip_engine_copy_page_pixels`], but the image is as tall
/// as the whole page content, not only the viewport, so a host can scroll it.
/// The width stays the viewport width and the height is capped at 16384
/// pixels. A fixed-height element stays at its place in the image and scrolls
/// with the content.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_width`, `out_height` and
/// `out_length` must be null or point to writable storage for one value each.
/// `buffer` must be null or point to writable storage for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_copy_page_full_pixels(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut u8,
    capacity: usize,
    out_width: *mut u32,
    out_height: *mut u32,
    out_length: *mut usize,
) -> ZipStatus {
    // SAFETY: The caller promises the same pointer rules as this function.
    unsafe {
        copy_page_pixels(
            engine, page_id, buffer, capacity, out_width, out_height, out_length, true,
        )
    }
}

/// Copies page pixels, viewport only or whole content, into a caller buffer.
///
/// # Safety
///
/// Same pointer rules as [`zip_engine_copy_page_pixels`].
#[allow(clippy::too_many_arguments)]
unsafe fn copy_page_pixels(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut u8,
    capacity: usize,
    out_width: *mut u32,
    out_height: *mut u32,
    out_length: *mut usize,
    full: bool,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_width.is_null() || out_height.is_null() || out_length.is_null() {
        return engine.set_failure(
            ZipStatus::NullPointer,
            "out_width, out_height and out_length must not be null",
        );
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    let (width, height, image) = {
        let Some(page) = engine.engine.page(page_id) else {
            return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
        };
        let viewport = page.viewport();
        let scale = page.device_scale();
        let image = if full {
            page.render_full()
        } else {
            page.render()
        };
        let fallback_width = ((viewport.width() as f32) * scale).round().max(1.0) as u32;
        let fallback_height = ((viewport.height() as f32) * scale).round().max(1.0) as u32;
        let width = image.as_ref().map_or(fallback_width, |image| image.width());
        let height = image
            .as_ref()
            .map_or(fallback_height, |image| image.height());
        (width, height, image)
    };
    let required = (width as usize)
        .saturating_mul(height as usize)
        .saturating_mul(4);
    // SAFETY: The caller promises writable storage for one value per pointer.
    unsafe {
        out_width.write(width);
        out_height.write(height);
        out_length.write(required);
    }
    if buffer.is_null() || capacity < required {
        return engine.set_failure(
            ZipStatus::BufferTooSmall,
            "buffer must hold width * height * 4 bytes",
        );
    }
    let Some(image) = image else {
        return engine.set_failure(ZipStatus::InternalError, "the page produced no image");
    };

    let pixels = image.pixels();
    let length = pixels.len().min(required);
    // SAFETY: The buffer is non-null and writable for at least `capacity`
    // bytes, and `length <= required <= capacity`.
    unsafe { ptr::copy_nonoverlapping(pixels.as_ptr(), buffer, length) };
    ZipStatus::Ok
}
