//! Engine, context and page lifecycle exports.

use crate::handle::{ZipEngine, engine_mut};
use crate::status::ZipStatus;
use zip_engine::{ContextConfig, ContextId, PageConfig, PageId, ViewportSize};

/// Returns the ABI version of this library.
#[unsafe(no_mangle)]
pub extern "C" fn zip_abi_version() -> u32 {
    crate::ZIP_ABI_VERSION
}

/// Creates an engine.
///
/// Returns an owned handle, or null if allocation fails. Release the handle
/// with [`zip_engine_destroy`].
#[unsafe(no_mangle)]
pub extern "C" fn zip_engine_create() -> *mut ZipEngine {
    Box::into_raw(Box::new(ZipEngine::new()))
}

/// Destroys an engine and releases all contexts and pages.
///
/// # Safety
///
/// `engine` must be null or a pointer returned by [`zip_engine_create`] that
/// has not been destroyed before.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_destroy(engine: *mut ZipEngine) {
    if engine.is_null() {
        return;
    }
    // SAFETY: The caller transfers ownership of a live handle exactly once.
    drop(unsafe { Box::from_raw(engine) });
}

/// Creates a browser context.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_context_id` must be null or
/// point to writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_create_context(
    engine: *mut ZipEngine,
    out_context_id: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_context_id.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_context_id must not be null");
    }

    match engine.engine.create_context(ContextConfig::default()) {
        Ok(context) => {
            // SAFETY: The pointer is non-null and the caller promises writable
            // storage for one u64.
            unsafe { out_context_id.write(context.get()) };
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Closes a browser context and all of its pages.
///
/// # Safety
///
/// `engine` must point to a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_close_context(
    engine: *mut ZipEngine,
    context_id: u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    let Some(context_id) = ContextId::from_raw(context_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "context_id must be non-zero");
    };

    match engine.engine.close_context(context_id) {
        Ok(()) => ZipStatus::Ok,
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Creates a page in a browser context.
///
/// # Safety
///
/// `engine` must point to a live handle. `out_page_id` must be null or point
/// to writable storage for one `uint64_t`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_create_page(
    engine: *mut ZipEngine,
    context_id: u64,
    width: u32,
    height: u32,
    out_page_id: *mut u64,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    if out_page_id.is_null() {
        return engine.set_failure(ZipStatus::NullPointer, "out_page_id must not be null");
    }
    let Some(context_id) = ContextId::from_raw(context_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "context_id must be non-zero");
    };

    let config = PageConfig {
        viewport: ViewportSize::new(width, height),
    };
    match engine.engine.create_page(context_id, config) {
        Ok(page) => {
            // SAFETY: The pointer is non-null and the caller promises writable
            // storage for one u64.
            unsafe { out_page_id.write(page.get()) };
            ZipStatus::Ok
        }
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Closes a page.
///
/// # Safety
///
/// `engine` must point to a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_close_page(engine: *mut ZipEngine, page_id: u64) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    match engine.engine.close_page(page_id) {
        Ok(()) => ZipStatus::Ok,
        Err(error) => engine.set_engine_failure(&error),
    }
}

/// Changes a page viewport.
///
/// # Safety
///
/// `engine` must point to a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zip_engine_set_viewport(
    engine: *mut ZipEngine,
    page_id: u64,
    width: u32,
    height: u32,
) -> ZipStatus {
    // SAFETY: The caller guarantees a live handle for the duration of the call.
    let engine = match unsafe { engine_mut(engine) } {
        Ok(engine) => engine,
        Err(status) => return status,
    };
    let Some(page_id) = PageId::from_raw(page_id) else {
        return engine.set_failure(ZipStatus::InvalidArgument, "page_id must be non-zero");
    };

    match engine
        .engine
        .set_viewport(page_id, ViewportSize::new(width, height))
    {
        Ok(()) => ZipStatus::Ok,
        Err(error) => engine.set_engine_failure(&error),
    }
}
