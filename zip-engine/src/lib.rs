//! Embedding API and lifecycle core of the Zip web engine.
//!
//! The engine is platform independent. It owns browser contexts, pages,
//! navigation state and engine events. Hosts create pages, start navigation
//! and drain events through [`Engine`]. Hosts never receive DOM, layout or
//! rendering internals.
//!
//! # Current scope
//!
//! - Contexts and pages with explicit, non-reused identifiers.
//! - Bounded contexts, pages and event queues.
//! - Absolute URL parsing through `zip-net` for navigation validation.
//! - Synchronous navigation for `about:blank` and non-base64 `data:text/html`
//!   URLs, with HTML parsing through `html5lib-parser`.
//! - Pages own their parsed `zip-dom` document. Embedders can read only safe
//!   document summaries such as the title; internal DOM types never cross the
//!   API boundary.
//! - Ordered lifecycle and navigation events.
//! - Page scripts through V8, the JavaScript engine of milestone M3. A host
//!   calls [`Page::run_script`] for one script, or [`Page::open_script_realm`]
//!   for a realm that keeps its globals and microtask queue across
//!   evaluations. The document stays private; an evaluation reports only a
//!   [`ScriptEvaluation`]: the completion text, the `document.write` counts and
//!   the number of nodes added. Navigation does not run page scripts yet.
//!
//! Network navigation starts with milestone M4. CSS, layout and real paint
//! follow later milestones. [`Page::render`] returns the canvas of the viewport
//! as an [`RgbaImage`], so a host has pixels to show while the rest arrives.
//! Block layout lives in the `zip-layout` crate, and computed styles in
//! `zip-style`; both stay private to the engine.

#![forbid(unsafe_code)]

mod context;
mod engine;
mod error;
mod event;
mod ids;
mod page;
mod render;
mod script;
mod url;

pub use context::{BrowserContext, ContextConfig};
pub use engine::{Engine, EngineConfig, PageConfig};
pub use error::EngineError;
pub use event::EngineEvent;
pub use ids::{ContextId, NavigationId, PageId};
pub use page::{DocumentLifecycle, FrameLoader, Page};
pub use render::RgbaImage;
pub use script::{ScriptEvaluation, ScriptOutcome, ScriptRealm};
pub use zip_base::ViewportSize;
