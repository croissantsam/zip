//! Navigation, event polling and page data exports.

use crate::event::{ZipEvent, ZipPageState, map_event, map_lifecycle};
use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use std::ptr;
use zip_engine::{EngineError, Page, PageId};

mod font;
mod input;
mod picker;
mod pixels;
mod window;

pub use font::{
    ZipFontKind, zip_engine_set_page_default_font, zip_engine_set_page_font,
    zip_engine_set_page_font_family,
};
pub use input::{
    zip_engine_key_press, zip_engine_key_release, zip_engine_pointer_move,
    zip_engine_pointer_press, zip_engine_pointer_release,
};
pub use picker::{
    zip_engine_complete_color_picker, zip_engine_last_error,
    zip_engine_next_color_picker_dismissal, zip_engine_next_color_picker_request,
    zip_engine_page_badge,
};
pub use pixels::{zip_engine_copy_page_full_pixels, zip_engine_copy_page_pixels};
pub use window::{
    ZipScreen, ZipWindowGeometry, zip_engine_page_window_geometry,
    zip_engine_set_page_window_geometry, zip_engine_set_screens,
};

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

/// Runs one bounded turn of the live page realm: timers, network responses
/// and microtasks.
///
/// Writes 1 to `out_work` when the turn did any work and the host should copy
/// a new frame, and 0 otherwise. A page with no loaded script realm makes no
/// work.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_tick_page(
    engine: *mut ZipEngine,
    page_id: u64,
    out_work: *mut u8,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_work.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_work must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    match engine.engine.tick_page(page_id) {
        Ok(work) => {
            // SAFETY: The pointer is non-null and the caller promises writable
            // storage for one u8.
            unsafe { out_work.write(u8::from(work)) };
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
