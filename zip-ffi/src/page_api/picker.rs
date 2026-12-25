//! Color picker requests, app badge and last error.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use std::ptr;
use zip_engine::{EngineError, PageId};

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
