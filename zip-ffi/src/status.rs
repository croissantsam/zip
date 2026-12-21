//! Status codes exposed by the C ABI.

use zip_engine::EngineError;

/// Status code returned by fallible C ABI functions.
#[repr(i32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZipStatus {
    /// The operation succeeded.
    Ok = 0,
    /// A required pointer was null.
    NullPointer = 1,
    /// An argument was invalid, such as a zero identifier or non-UTF-8 string.
    InvalidArgument = 2,
    /// The context identifier is unknown to the engine.
    UnknownContext = 3,
    /// The page identifier is unknown to the engine.
    UnknownPage = 4,
    /// A context or page limit was reached.
    LimitReached = 5,
    /// The URL is not syntactically valid.
    InvalidUrl = 6,
    /// The URL scheme is not supported.
    UnsupportedScheme = 7,
    /// The URL destination is not supported yet.
    UnsupportedUrl = 8,
    /// The engine is shut down.
    Shutdown = 9,
    /// The engine identifier space is exhausted.
    IdExhausted = 10,
    /// The output buffer is too small. The required length was written.
    BufferTooSmall = 11,
    /// An internal error that has no more specific status.
    InternalError = 12,
    /// The engine event queue is full. Poll events and retry.
    EventQueueFull = 13,
    /// A network navigation failed before a document was loaded.
    NetworkError = 14,
}

pub(crate) fn status_for(error: &EngineError) -> ZipStatus {
    match error {
        EngineError::Shutdown => ZipStatus::Shutdown,
        EngineError::ContextLimitReached { .. } | EngineError::PageLimitReached { .. } => {
            ZipStatus::LimitReached
        }
        EngineError::UnknownContext(_) => ZipStatus::UnknownContext,
        EngineError::UnknownPage(_) => ZipStatus::UnknownPage,
        EngineError::InvalidUrl { .. } => ZipStatus::InvalidUrl,
        EngineError::UnsupportedScheme { .. } => ZipStatus::UnsupportedScheme,
        EngineError::UnsupportedUrl { .. } => ZipStatus::UnsupportedUrl,
        EngineError::NetworkError { .. } => ZipStatus::NetworkError,
        EngineError::EventQueueFull { .. } => ZipStatus::EventQueueFull,
        EngineError::IdSpaceExhausted => ZipStatus::IdExhausted,
        _ => ZipStatus::InternalError,
    }
}
