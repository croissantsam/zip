//! Navigation, event polling and page data exports.

use crate::event::{ZipEvent, ZipPageState, map_event, map_lifecycle};
use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use std::ptr;
use zip_engine::{EngineError, FontKind, Page, PageId};

/// Role of a font file passed to [`zip_engine_set_page_font`].
#[repr(i32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZipFontKind {
    /// The upright face of the default font.
    Regular = 0,
    /// The bold face of the default font.
    Bold = 1,
    /// The italic face of the default font.
    Italic = 2,
    /// The bold italic face of the default font.
    BoldItalic = 3,
    /// A fallback face for characters the other faces lack.
    Fallback = 4,
}

/// Starts a navigation on a page.
///
/// # Safety
///
/// `engine` must point to a live handle. `url` must be null or point to a
/// NUL-terminated UTF-8 string. `out_navigation_id` must be null or point to
/// writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_navigate(
    engine: *mut ZipEngine,
    page_id: u64,
    url: *const c_char,
    out_navigation_id: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if url.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "url must not be null");
    }
    if out_navigation_id.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_navigation_id must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    // SAFETY: The caller guarantees a NUL-terminated readable string.
    let url = match unsafe { CStr::from_ptr(url) }.to_str() {
        Ok(url) => url,
        Err(_) => return engine.set_failure(ZipStatus::InvalidArgument, "url must be valid UTF-8"),
    };

    match engine.engine.navigate(page_id, url) {
        Ok(navigation) => {
            // SAFETY: The pointer is non-null and the caller promises writable
            // storage for one u64.
            unsafe { out_navigation_id.write(navigation.get()) };
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Polls the next engine event into `out_event`.
///
/// When no event is available, `out_event.kind` is [`crate::ZipEventKind::None`]
/// and this function returns [`ZipStatus::Ok`].
///
/// # Safety
///
/// `engine` must point to a live handle. `out_event` must be null or point to
/// writable storage for one [`ZipEvent`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_poll_event(
    engine: *mut ZipEngine,
    out_event: *mut ZipEvent,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_event.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_event must not be null");
    }

    let event = engine
        .engine
        .next_event()
        .as_ref()
        .map_or_else(ZipEvent::none, map_event);
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one ZipEvent.
    unsafe { out_event.write(event) };
    ZipStatus::Ok
}

/// Copies the current page state into `out_state`.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_state` must be null or point to
/// writable storage for one [`ZipPageState`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_page_state(
    engine: *mut ZipEngine,
    page_id: u64,
    out_state: *mut ZipPageState,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_state.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_state must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    let state = {
        let Some(page) = engine.engine.page(page_id) else {
            return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
        };
        ZipPageState {
            lifecycle: map_lifecycle(page.lifecycle()),
            viewport_width: page.viewport().width(),
            viewport_height: page.viewport().height(),
            url_length: page.url().map_or(0, str::len),
        }
    };
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one ZipPageState.
    unsafe { out_state.write(state) };
    ZipStatus::Ok
}

/// Copies the committed page URL into a caller buffer.
///
/// `out_length` receives the UTF-8 byte length without the NUL terminator. A
/// buffer of `out_length + 1` bytes is required. When the buffer is null or too
/// small, this function returns [`ZipStatus::BufferTooSmall`] after writing the
/// required length. An empty URL needs a one-byte buffer.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_length` must be null or point to
/// writable storage for one `size_t`. `buffer` must be null or point to
/// writable storage for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_copy_page_url(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut c_char,
    capacity: usize,
    out_length: *mut usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_length.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_length must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    // SAFETY: The caller promises a writable length slot and either a null
    // buffer or writable storage for `capacity` bytes.
    unsafe { copy_page_text(engine, page_id, buffer, capacity, out_length, Page::url) }
}

/// Copies the page title into a caller buffer.
///
/// `out_length` receives the UTF-8 byte length without the NUL terminator. A
/// page without a title, or one with no document yet, gives zero. The buffer
/// rules are the same as for [`zip_engine_copy_page_url`]: a buffer of
/// `out_length + 1` bytes is required, and a null or too small buffer returns
/// [`ZipStatus::BufferTooSmall`] after writing the length.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_length` must be null or point to
/// writable storage for one `size_t`. `buffer` must be null or point to
/// writable storage for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_copy_page_title(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut c_char,
    capacity: usize,
    out_length: *mut usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_length.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_length must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    // SAFETY: The caller promises a writable length slot and either a null
    // buffer or writable storage for `capacity` bytes.
    unsafe { copy_page_text(engine, page_id, buffer, capacity, out_length, Page::title) }
}

/// Copies one page string into a caller buffer with the shared two-pass rule.
///
/// Writes the byte length to `out_length` first, then the text and its NUL
/// terminator. A null or too small buffer gives [`ZipStatus::BufferTooSmall`].
///
/// # Safety
///
/// `out_length` must be non-null and writable for one `usize`. `buffer` must be
/// null or writable for `capacity` bytes.
unsafe fn copy_page_text(
    engine: &mut ZipEngine,
    page_id: PageId,
    buffer: *mut c_char,
    capacity: usize,
    out_length: *mut usize,
    select: fn(&Page) -> Option<&str>,
) -> ZipStatus {
    let text_length = {
        let Some(page) = engine.engine.page(page_id) else {
            return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
        };
        select(page).map_or(0, str::len)
    };
    // SAFETY: The caller promises writable storage for one usize.
    unsafe { out_length.write(text_length) };

    let required = text_length.saturating_add(1);
    if buffer.is_null() || capacity < required {
        return engine.set_failure(
            ZipStatus::BufferTooSmall,
            "buffer must hold the text and a NUL terminator",
        );
    }

    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let text = select(page).unwrap_or_default();
    // SAFETY: The buffer is non-null and writable for at least `capacity`
    // bytes; `required <= capacity`. Text bytes come from a valid `str`.
    unsafe {
        ptr::copy_nonoverlapping(text.as_ptr(), buffer.cast::<u8>(), text_length);
        buffer.add(text_length).write(0);
    }
    ZipStatus::Ok
}

/// Copies the failure message of the last network navigation of a page.
///
/// The buffer rules are the same as for [`zip_engine_copy_page_url`]. A page
/// with no navigation failure gives a length of zero and needs a one-byte
/// buffer.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_length` must be null or point to
/// writable storage for one `size_t`. `buffer` must be null or point to
/// writable storage for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_copy_page_error(
    engine: *mut ZipEngine,
    page_id: u64,
    buffer: *mut c_char,
    capacity: usize,
    out_length: *mut usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_length.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_length must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    // SAFETY: The caller promises a writable length slot and either a null
    // buffer or writable storage for `capacity` bytes.
    unsafe {
        copy_page_text(
            engine,
            page_id,
            buffer,
            capacity,
            out_length,
            Page::navigation_error,
        )
    }
}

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

/// Sets the device pixel ratio used to paint a page.
///
/// The viewport stays in CSS pixels. A rendered page image then has a width
/// and a height equal to the viewport multiplied by `scale`, and text, borders
/// and shadows paint at that resolution. Returns
/// [`ZipStatus::InvalidArgument`] when `scale` is not finite or outside 0.5 to
/// 4.0, which leaves the page unchanged.
///
/// # Safety
///
/// `engine` must point to a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_page_device_scale(
    engine: *mut ZipEngine,
    page_id: u64,
    scale: f32,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    match engine.engine.set_device_scale(page_id, scale) {
        Ok(true) => ZipStatus::Ok,
        Ok(false) => engine.set_failure(
            ZipStatus::InvalidArgument,
            "device scale must be finite and between 0.5 and 4.0",
        ),
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Sets the default font of a page from a TrueType or OpenType file.
///
/// The engine copies the bytes; the caller keeps ownership of `data`. Text
/// that names no font, and any generic family, draws with this font instead of
/// the synthetic Ahem squares. Returns [`ZipStatus::InvalidArgument`] when the
/// bytes do not parse, which leaves the page unchanged. Shorthand for
/// [`zip_engine_set_page_font`] with [`ZipFontKind::Regular`].
///
/// # Safety
///
/// `engine` must point to a live handle. `data` must be null or point to
/// readable storage for `length` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_page_default_font(
    engine: *mut ZipEngine,
    page_id: u64,
    data: *const u8,
    length: usize,
) -> ZipStatus {
    // SAFETY: The caller promises the same pointer rules as this function.
    unsafe { set_page_font(engine, page_id, ZipFontKind::Regular, data, length) }
}

/// Registers a font file on a page for one role.
///
/// The engine copies the bytes; the caller keeps ownership of `data`. A
/// regular, bold, italic or bold italic face draws the default font of the
/// page at that weight and style; a style without its own face uses the
/// nearest registered one. A fallback face draws each character that the
/// selected face has no glyph for, in registration order. Returns
/// [`ZipStatus::InvalidArgument`] when the bytes do not parse, which leaves
/// the page unchanged.
///
/// # Safety
///
/// `engine` must point to a live handle. `data` must be null or point to
/// readable storage for `length` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_page_font(
    engine: *mut ZipEngine,
    page_id: u64,
    kind: ZipFontKind,
    data: *const u8,
    length: usize,
) -> ZipStatus {
    // SAFETY: The caller promises the same pointer rules as this function.
    unsafe { set_page_font(engine, page_id, kind, data, length) }
}

/// Registers one page font with the shared pointer and status rules.
///
/// # Safety
///
/// `engine` must point to a live handle. `data` must be null or point to
/// readable storage for `length` bytes.
unsafe fn set_page_font(
    engine: *mut ZipEngine,
    page_id: u64,
    kind: ZipFontKind,
    data: *const u8,
    length: usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if data.is_null() && length > 0 {
        return engine.set_failure(
            ZipStatus::NullPointer,
            "data must not be null when length > 0",
        );
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    // SAFETY: The caller promises readable storage for `length` bytes, and the
    // slice is borrowed only for this call.
    let bytes = if length == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(data, length) }
    };
    let kind = match kind {
        ZipFontKind::Regular => FontKind::Regular,
        ZipFontKind::Bold => FontKind::Bold,
        ZipFontKind::Italic => FontKind::Italic,
        ZipFontKind::BoldItalic => FontKind::BoldItalic,
        ZipFontKind::Fallback => FontKind::Fallback,
    };
    match engine.engine.set_font(page_id, kind, bytes) {
        Ok(true) => ZipStatus::Ok,
        Ok(false) => engine.set_failure(ZipStatus::InvalidArgument, "font data does not parse"),
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Registers a font file on a page under a family name.
///
/// The engine copies the bytes; the caller keeps ownership of `data` and
/// `family`. Each face inside a collection is registered under its own family
/// name, or under `family` when it is not empty. A page that names that
/// family in CSS draws with the face that matches the requested weight and
/// style. Returns [`ZipStatus::InvalidArgument`] when the bytes do not parse,
/// which leaves the page unchanged.
///
/// # Safety
///
/// `engine` must point to a live handle. `family` must be null or point to a
/// NUL-terminated UTF-8 string. `data` must be null or point to readable
/// storage for `length` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_page_font_family(
    engine: *mut ZipEngine,
    page_id: u64,
    family: *const c_char,
    data: *const u8,
    length: usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if data.is_null() && length > 0 {
        return engine.set_failure(
            ZipStatus::NullPointer,
            "data must not be null when length > 0",
        );
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let family = if family.is_null() {
        ""
    } else {
        // SAFETY: The caller guarantees a NUL-terminated readable string.
        match unsafe { CStr::from_ptr(family) }.to_str() {
            Ok(value) => value,
            Err(_) => {
                return engine
                    .set_failure(ZipStatus::InvalidArgument, "family must be valid UTF-8");
            }
        }
    };
    // SAFETY: The caller promises readable storage for `length` bytes.
    let bytes = if length == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(data, length) }
    };
    match engine.engine.add_font_family(page_id, family, bytes) {
        Ok(true) => ZipStatus::Ok,
        Ok(false) => engine.set_failure(ZipStatus::InvalidArgument, "font data does not parse"),
        Err(error) => engine.set_engine_failure(&error),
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

/// Takes the next open `EyeDropper` color picker request of a page.
///
/// Writes the request identifier to `out_request_id`, or 0 when the page has
/// no pending request. A host answers the request with
/// [`zip_engine_complete_color_picker`].
///
/// # Safety
///
/// `engine` must point to a live handle. `out_request_id` must be null or
/// point to writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_next_color_picker_request(
    engine: *mut ZipEngine,
    page_id: u64,
    out_request_id: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_request_id.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_request_id must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let request = page.next_color_picker_request().unwrap_or(0);
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one u64.
    unsafe { out_request_id.write(request) };
    ZipStatus::Ok
}

/// Takes the next dismissed `EyeDropper` color picker request of a page.
///
/// Writes the request identifier to `out_dismissed_id`, or 0 when the page has
/// no dismissal. The page dismissed the request when the `AbortSignal` of
/// `open()` aborted, so the host can close a picker it already opened.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_dismissed_id` must be null or
/// point to writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_next_color_picker_dismissal(
    engine: *mut ZipEngine,
    page_id: u64,
    out_dismissed_id: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_dismissed_id.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_dismissed_id must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let dismissed = page.next_color_picker_dismissal().unwrap_or(0);
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one u64.
    unsafe { out_dismissed_id.write(dismissed) };
    ZipStatus::Ok
}

/// Completes one open `EyeDropper` color picker request of a page.
///
/// `hex` is the picked color as a NUL-terminated `#rrggbb` string, or null to
/// report that the user dismissed the picker. Returns
/// `ZIP_STATUS_INVALID_ARGUMENT` for a malformed color or a request that is
/// not open.
///
/// # Safety
///
/// `engine` must point to a live handle. `hex` must be null or point to a
/// NUL-terminated UTF-8 string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_complete_color_picker(
    engine: *mut ZipEngine,
    page_id: u64,
    request_id: u64,
    hex: *const c_char,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    if request_id == 0 {
        return engine.set_failure(ZipStatus::InvalidArgument, "request_id must be non-zero");
    }
    let color = if hex.is_null() {
        None
    } else {
        // SAFETY: The caller guarantees a NUL-terminated readable string.
        let text = match unsafe { CStr::from_ptr(hex) }.to_str() {
            Ok(text) => text,
            Err(_) => {
                return engine.set_failure(ZipStatus::InvalidArgument, "hex must be valid UTF-8");
            }
        };
        if !is_color_hex(text) {
            return engine.set_failure(ZipStatus::InvalidArgument, "hex must be a #rrggbb color");
        }
        Some(text)
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    if page.complete_color_picker(request_id, color) {
        ZipStatus::Ok
    } else {
        engine.set_failure(
            ZipStatus::InvalidArgument,
            "request_id is not an open color picker request",
        )
    }
}

/// Reads the app badge of a page.
///
/// Writes 1 to `out_flag` for the flag mode (a dot) and 0 otherwise, and
/// writes the numeric badge count to `out_count` (zero when there is none).
/// The Swift shell shows the result on the Dock tile.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_flag` must be null or point to
/// writable storage for one `uint8_t`. `out_count` must be null or point to
/// writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_page_badge(
    engine: *mut ZipEngine,
    page_id: u64,
    out_flag: *mut u8,
    out_count: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_flag.is_null() || out_count.is_null() {
        return engine.set_failure(
            ZipStatus::NullPointer,
            "out_flag and out_count must not be null",
        );
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let badge = page.app_badge();
    // SAFETY: The pointers are non-null and the caller promises writable
    // storage for one value each.
    unsafe {
        out_flag.write(u8::from(badge.flag));
        out_count.write(badge.count);
    }
    ZipStatus::Ok
}

/// Returns whether `text` is a `#rrggbb` color of six ASCII hex digits.
fn is_color_hex(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|byte| byte.is_ascii_hexdigit())
}

/// Returns the message for the most recent failed call, or null.
///
/// The pointer is borrowed. It stays valid only until the next call on the
/// same engine or until the engine is destroyed.
///
/// # Safety
///
/// `engine` must be null or point to a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_last_error(engine: *const ZipEngine) -> *const c_char {
    if engine.is_null() {
        return ptr::null();
    }
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = unsafe { &*engine };
    match &engine.last_error {
        Some(message) => message.as_ptr(),
        None => ptr::null(),
    }
}
