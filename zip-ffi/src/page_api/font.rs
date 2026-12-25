//! Page font registration.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use zip_engine::{FontKind, PageId};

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
