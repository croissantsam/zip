//! Stable C ABI for embedding the Zip engine.
//!
//! The C declarations live in `include/zip.h`. The header and this crate must
//! change together. String data never crosses the boundary as borrowed Rust
//! memory: callers copy URLs into their own buffers, and error messages are
//! borrowed only until the next call on the engine.
//!
//! # Ownership
//!
//! - [`zip_engine_create`] returns an owned handle. Release it exactly once
//!   with [`zip_engine_destroy`].
//! - Context and page identifiers belong to one engine and become invalid when
//!   the engine is destroyed.
//! - Pointers returned by [`zip_engine_last_error`] are borrowed and must not
//!   be freed.
//!
//! # Threading
//!
//! The engine is not thread-safe. Do not use one handle from two threads at
//! the same time.

mod event;
mod handle;
mod lifecycle;
mod page_api;
mod status;

pub use event::{ZipDocumentLifecycle, ZipEvent, ZipEventKind, ZipPageState};
pub use handle::ZipEngine;
pub use lifecycle::{
    zip_abi_version, zip_engine_close_context, zip_engine_close_page, zip_engine_create,
    zip_engine_create_context, zip_engine_create_page, zip_engine_destroy, zip_engine_set_viewport,
};
pub use page_api::{
    ZipFontKind, ZipScreen, ZipWindowGeometry, zip_engine_complete_color_picker,
    zip_engine_copy_page_error, zip_engine_copy_page_full_pixels, zip_engine_copy_page_pixels,
    zip_engine_copy_page_title, zip_engine_copy_page_url, zip_engine_key_press,
    zip_engine_key_release, zip_engine_last_error, zip_engine_navigate,
    zip_engine_next_color_picker_dismissal, zip_engine_next_color_picker_request,
    zip_engine_page_badge, zip_engine_page_state, zip_engine_page_window_geometry,
    zip_engine_pointer_move, zip_engine_pointer_press, zip_engine_pointer_release,
    zip_engine_poll_event, zip_engine_set_page_default_font, zip_engine_set_page_device_scale,
    zip_engine_set_page_font, zip_engine_set_page_font_family, zip_engine_set_page_window_geometry,
    zip_engine_set_screens, zip_engine_tick_page,
};
pub use status::ZipStatus;

/// ABI version reported by [`zip_abi_version`].
pub const ZIP_ABI_VERSION: u32 = 2;
