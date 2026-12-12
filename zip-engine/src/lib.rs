//! Embedding API and lifecycle core of the Zip web engine.
//!
//! The engine is platform independent. It owns browser contexts, pages,
//! navigation state and engine events. Hosts create pages, start navigation
//! and drain events through [`Engine`]. Hosts never receive DOM, layout or
//! rendering internals.
//!
//! # Current scope (milestone M1 in progress)
//!
//! - Contexts and pages with explicit, non-reused identifiers.
//! - Bounded contexts, pages and event queues.
//! - Absolute URL parsing through `zip-net` for navigation validation.
//! - Synchronous navigation for `about:blank` and non-base64 `data:text/html`
//!   URLs, with HTML parsing through `zip-html`.
//! - Pages own their parsed `zip-dom` document. Embedders can read only safe
//!   document summaries such as the title; internal DOM types never cross the
//!   API boundary.
//! - Ordered lifecycle and navigation events.
//!
//! Network navigation starts with milestone M4. CSS, layout, paint,
//! JavaScript, input and rendering surfaces follow later milestones. Their
//! types must not appear here before they exist.

#![forbid(unsafe_code)]

mod context;
mod engine;
mod error;
mod event;
mod ids;
mod page;
mod url;

pub use context::{BrowserContext, ContextConfig};
pub use engine::{Engine, EngineConfig, PageConfig};
pub use error::EngineError;
pub use event::EngineEvent;
pub use ids::{ContextId, NavigationId, PageId};
pub use page::{DocumentLifecycle, Page};
pub use zip_base::ViewportSize;
