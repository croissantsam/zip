//! Host screens and window bounds for the Window Management API.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use std::ffi::{CStr, c_char};
use zip_engine::{EngineError, PageId};

/// One screen of the host, as the Window Management API reports it.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ZipScreen {
    /// The stable screen identifier.
    pub id: u64,
    /// The left edge in desktop pixels.
    pub left: i32,
    /// The top edge in desktop pixels.
    pub top: i32,
    /// The full width in pixels.
    pub width: u32,
    /// The full height in pixels.
    pub height: u32,
    /// The left edge of the available area.
    pub avail_left: i32,
    /// The top edge of the available area.
    pub avail_top: i32,
    /// The available width.
    pub avail_width: u32,
    /// The available height.
    pub avail_height: u32,
    /// Non-zero for the primary screen.
    pub is_primary: u8,
    /// Non-zero for an internal screen.
    pub is_internal: u8,
    /// The device pixel ratio of the screen.
    pub device_pixel_ratio: f32,
    /// The borrowed, NUL-terminated UTF-8 label, or null for an empty label.
    pub label: *const c_char,
}

/// The bounds and state of one page window.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ZipWindowGeometry {
    /// The identifier of the screen that holds the window.
    pub screen_id: u64,
    /// The left edge in desktop pixels.
    pub left: i32,
    /// The top edge in desktop pixels.
    pub top: i32,
    /// The outer width of the window.
    pub outer_width: u32,
    /// The outer height of the window.
    pub outer_height: u32,
    /// The inner (viewport) width of the window.
    pub inner_width: u32,
    /// The inner (viewport) height of the window.
    pub inner_height: u32,
    /// Non-zero when the window floats above other windows.
    pub always_on_top: u8,
    /// Non-zero when the engine holds geometry for the page.
    pub present: u8,
}

/// Stores the screen list of the host for every page of the engine.
///
/// # Safety
///
/// `engine` must point to a live handle. `screens` must be null or point to
/// readable storage for `count` [`ZipScreen`] values. Each label must be null
/// or point to a NUL-terminated UTF-8 string that stays alive for the call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_screens(
    engine: *mut ZipEngine,
    screens: *const ZipScreen,
    count: usize,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if screens.is_null() && count > 0 {
        return engine.set_failure(
            ZipStatus::NullPointer,
            "screens must not be null when count > 0",
        );
    }
    if count > 64 {
        return engine.set_failure(
            ZipStatus::InvalidArgument,
            "at most 64 screens are accepted",
        );
    }
    let mut list = Vec::with_capacity(count);
    for index in 0..count {
        // SAFETY: The caller promises readable storage for `count` screens.
        let raw = unsafe { *screens.add(index) };
        let label = if raw.label.is_null() {
            String::new()
        } else {
            // SAFETY: The caller guarantees a NUL-terminated readable string.
            match unsafe { CStr::from_ptr(raw.label) }.to_str() {
                Ok(text) => text.to_owned(),
                Err(_) => {
                    return engine.set_failure(
                        ZipStatus::InvalidArgument,
                        "screen label must be valid UTF-8",
                    );
                }
            }
        };
        list.push(zip_engine::WindowScreen {
            id: raw.id,
            label,
            left: raw.left,
            top: raw.top,
            width: raw.width,
            height: raw.height,
            avail_left: raw.avail_left,
            avail_top: raw.avail_top,
            avail_width: raw.avail_width,
            avail_height: raw.avail_height,
            is_primary: raw.is_primary != 0,
            is_internal: raw.is_internal != 0,
            device_pixel_ratio: f64::from(raw.device_pixel_ratio),
        });
    }
    engine.engine.set_screens(list);
    ZipStatus::Ok
}

/// Reads the window bounds of a page that its scripts asked for.
///
/// `out_geometry.present` is non-zero when the page has bounds; otherwise the
/// other fields are zero.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_geometry` must be null or point
/// to writable storage for one [`ZipWindowGeometry`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_page_window_geometry(
    engine: *mut ZipEngine,
    page_id: u64,
    out_geometry: *mut ZipWindowGeometry,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_geometry.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_geometry must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    let geometry = page.window_geometry().map_or(
        ZipWindowGeometry {
            screen_id: 0,
            left: 0,
            top: 0,
            outer_width: 0,
            outer_height: 0,
            inner_width: 0,
            inner_height: 0,
            always_on_top: 0,
            present: 0,
        },
        |geometry| ZipWindowGeometry {
            screen_id: geometry.screen_id,
            left: geometry.left,
            top: geometry.top,
            outer_width: geometry.outer_width,
            outer_height: geometry.outer_height,
            inner_width: geometry.inner_width,
            inner_height: geometry.inner_height,
            always_on_top: u8::from(geometry.always_on_top),
            present: 1,
        },
    );
    // SAFETY: The pointer is non-null and the caller promises writable storage
    // for one ZipWindowGeometry.
    unsafe { out_geometry.write(geometry) };
    ZipStatus::Ok
}

/// Stores the real window bounds of a page, as the host window reports them.
///
/// # Safety
///
/// `engine` must point to a live handle. `geometry` must be null or point to
/// readable storage for one [`ZipWindowGeometry`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_page_window_geometry(
    engine: *mut ZipEngine,
    page_id: u64,
    geometry: *const ZipWindowGeometry,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if geometry.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "geometry must not be null");
    }
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };
    let Some(page) = engine.engine.page(page_id) else {
        return engine.set_engine_failure(&EngineError::UnknownPage(page_id));
    };
    // SAFETY: The pointer is non-null and the caller promises readable storage
    // for one ZipWindowGeometry.
    let raw = unsafe { *geometry };
    page.set_window_geometry(zip_engine::WindowGeometry {
        screen_id: raw.screen_id,
        left: raw.left,
        top: raw.top,
        outer_width: raw.outer_width,
        outer_height: raw.outer_height,
        inner_width: raw.inner_width,
        inner_height: raw.inner_height,
        always_on_top: raw.always_on_top != 0,
    });
    ZipStatus::Ok
}
