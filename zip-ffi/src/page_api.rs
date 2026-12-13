//! Navigation, event polling and page data exports.

use crate::event::{ZipEvent, ZipPageState, map_event, map_lifecycle};
use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use std::ptr;
use zip_engine::{EngineError, PageId};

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

    let url_length = {
        let Some(page) = engine.engine.page(page_id) else {
            return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
        };
        page.url().map_or(0, str::len)
    };
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one usize.
    unsafe { out_length.write(url_length) };

    let required = url_length.saturating_add(1);
    if buffer.is_null() || capacity < required {
        return engine.set_failure(
            ZipStatus::BufferTooSmall,
            "buffer must hold the URL and a NUL terminator",
        );
    }

    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let url = page.url().unwrap_or_default();
    // SAFETY: The buffer is non-null and writable for at least `capacity`
    // bytes; `required <= capacity`. URL bytes come from a valid `str`.
    unsafe {
        ptr::copy_nonoverlapping(url.as_ptr(), buffer.cast::<u8>(), url_length);
        buffer.add(url_length).write(0);
    }
    ZipStatus::Ok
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
