//! Opaque engine handle and error storage.

use crate::status::{status_for, ZipStatus};
use std::ffi::CString;
use zip_engine::{Engine, EngineConfig, EngineError};

/// Opaque engine handle used by the C ABI.
///
/// Create it with [`zip_engine_create`](crate::zip_engine_create) and release
/// it exactly once with [`zip_engine_destroy`](crate::zip_engine_destroy). Its
/// fields are private and not part of the ABI.
pub struct ZipEngine {
    pub(crate) engine: Engine,
    pub(crate) last_error: Option<CString>,
}

impl ZipEngine {
    pub(crate) fn new() -> Self {
        Self {
            engine: Engine::new(EngineConfig::default()),
            last_error: None,
        }
    }

    pub(crate) fn set_failure(&mut self, status: ZipStatus, message: &str) -> ZipStatus {
        self.last_error = CString::new(message).ok();
        status
    }

    pub(crate) fn set_engine_failure(&mut self, error: &EngineError) -> ZipStatus {
        self.last_error = CString::new(error.to_string()).ok();
        status_for(error)
    }
}

/// Borrows a caller-owned engine handle.
///
/// # Safety
///
/// `engine` must be null or point to a live, exclusively borrowed handle
/// created by [`zip_engine_create`](crate::zip_engine_create).
pub(crate) unsafe fn engine_mut<'engine>(
    engine: *mut ZipEngine,
) -> Result<&'engine mut ZipEngine, ZipStatus> {
    if engine.is_null() {
        return Err(ZipStatus::NullPointer);
    }
    // SAFETY: The caller guarantees a live handle and exclusive access for the
    // returned borrow.
    Ok(unsafe { &mut *engine })
}
