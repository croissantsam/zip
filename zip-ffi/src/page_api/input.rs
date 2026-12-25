//! Pointer and keyboard input of a page.
//!
//! Coordinates are CSS pixels of the page viewport. Each call returns one
//! `out_work` flag; the host copies a new frame when it is 1.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use zip_engine::PageId;

/// Validates the engine, page and work pointer shared by input calls.
fn prepare<'a>(
    engine: *mut ZipEngine,
    page_id: u64,
    out_work: *mut u8,
) -> Result<(&'a mut ZipEngine, PageId), ZipStatus> {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = unsafe { engine_mut(engine) }?;
    if out_work.is_null() {
        return Err(engine.set_failure(ZipStatus::NullPointer, "out_work must not be null"));
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return Err(engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero"));
    };
    Ok((engine, page_id))
}

/// Writes one work flag to the caller's slot.
fn write_work(out_work: *mut u8, work: bool) {
    // SAFETY: The pointer is non-null and points to writable storage for one u8.
    unsafe { out_work.write(u8::from(work)) };
}

/// Writes one UTF-8 C string into an owned Rust string.
fn text<'a>(value: *const c_char, name: &str) -> Result<&'a str, String> {
    if value.is_null() {
        return Err(format!("{name} must not be null"));
    }
    // SAFETY: The caller guarantees a NUL-terminated readable string.
    unsafe { CStr::from_ptr(value) }
        .to_str()
        .map_err(|_| format!("{name} must be valid UTF-8"))
}

/// Applies a pointer move at `(x, y)` in CSS pixels of the viewport.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_pointer_move(
    engine: *mut ZipEngine,
    page_id: u64,
    x: f32,
    y: f32,
    out_work: *mut u8,
) -> ZipStatus {
    let (engine, page_id) = match prepare(engine, page_id, out_work) {
        Ok(values) => values,
        Err(status) => return status,
    };
    if !x.is_finite() || !y.is_finite() {
        return engine.set_failure(ZipStatus::InvalidArgument, "coordinates must be finite");
    }
    match engine.engine.pointer_move(page_id, x.max(0.0), y.max(0.0)) {
        Ok(work) => {
            write_work(out_work, work);
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Applies a pointer press at `(x, y)`. `button` is 0 for the left button.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_pointer_press(
    engine: *mut ZipEngine,
    page_id: u64,
    x: f32,
    y: f32,
    button: i32,
    out_work: *mut u8,
) -> ZipStatus {
    let (engine, page_id) = match prepare(engine, page_id, out_work) {
        Ok(values) => values,
        Err(status) => return status,
    };
    if !x.is_finite() || !y.is_finite() {
        return engine.set_failure(ZipStatus::InvalidArgument, "coordinates must be finite");
    }
    match engine
        .engine
        .pointer_press(page_id, x.max(0.0), y.max(0.0), button)
    {
        Ok(work) => {
            write_work(out_work, work);
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Applies a pointer release at `(x, y)`. A left release on the pressed
/// element fires a click.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_pointer_release(
    engine: *mut ZipEngine,
    page_id: u64,
    x: f32,
    y: f32,
    button: i32,
    out_work: *mut u8,
) -> ZipStatus {
    let (engine, page_id) = match prepare(engine, page_id, out_work) {
        Ok(values) => values,
        Err(status) => return status,
    };
    if !x.is_finite() || !y.is_finite() {
        return engine.set_failure(ZipStatus::InvalidArgument, "coordinates must be finite");
    }
    match engine
        .engine
        .pointer_release(page_id, x.max(0.0), y.max(0.0), button)
    {
        Ok(work) => {
            write_work(out_work, work);
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Applies a key press. `key` is a DOM key name and `code` a DOM code.
///
/// # Safety
///
/// `engine` must point to a live handle. `key` and `code` must be null or
/// point to NUL-terminated UTF-8 strings. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_key_press(
    engine: *mut ZipEngine,
    page_id: u64,
    key: *const c_char,
    code: *const c_char,
    repeat: u8,
    out_work: *mut u8,
) -> ZipStatus {
    let (engine, page_id) = match prepare(engine, page_id, out_work) {
        Ok(values) => values,
        Err(status) => return status,
    };
    let key = match text(key, "key") {
        Ok(value) => value,
        Err(message) => return engine.set_failure(ZipStatus::InvalidArgument, &message),
    };
    let code = match text(code, "code") {
        Ok(value) => value,
        Err(message) => return engine.set_failure(ZipStatus::InvalidArgument, &message),
    };
    match engine.engine.key_press(page_id, key, code, repeat != 0) {
        Ok(work) => {
            write_work(out_work, work);
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Applies a key release. `key` is a DOM key name and `code` a DOM code.
///
/// # Safety
///
/// `engine` must point to a live handle. `key` and `code` must be null or
/// point to NUL-terminated UTF-8 strings. `out_work` must be null or point to
/// writable storage for one `uint8_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_key_release(
    engine: *mut ZipEngine,
    page_id: u64,
    key: *const c_char,
    code: *const c_char,
    out_work: *mut u8,
) -> ZipStatus {
    let (engine, page_id) = match prepare(engine, page_id, out_work) {
        Ok(values) => values,
        Err(status) => return status,
    };
    let key = match text(key, "key") {
        Ok(value) => value,
        Err(message) => return engine.set_failure(ZipStatus::InvalidArgument, &message),
    };
    let code = match text(code, "code") {
        Ok(value) => value,
        Err(message) => return engine.set_failure(ZipStatus::InvalidArgument, &message),
    };
    match engine.engine.key_release(page_id, key, code) {
        Ok(work) => {
            write_work(out_work, work);
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}
