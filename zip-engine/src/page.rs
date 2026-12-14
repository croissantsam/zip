//! Page state exposed by the embedding API.

use crate::error::EngineError;
use crate::ids::{ContextId, PageId};
use crate::render::RgbaImage;
use crate::script::{ScriptOutcome, ScriptRealm};
use std::fmt;
use std::num::NonZeroU64;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_dom::Document;

/// Lifecycle state of the document in a page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum DocumentLifecycle {
    /// No document is loaded.
    Empty,
    /// A document is loading.
    Loading,
    /// The document is parsed but subresources may still be loading.
    Interactive,
    /// The document and its subresources are complete.
    Complete,
}

impl fmt::Display for DocumentLifecycle {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            Self::Empty => "empty",
            Self::Loading => "loading",
            Self::Interactive => "interactive",
            Self::Complete => "complete",
        };
        formatter.write_str(name)
    }
}

/// A web page owned by the engine.
///
/// A page is not a DOM document, but it owns one after a navigation commits.
/// The function a host gives to load the source of a frame.
///
/// It receives the URL of the frame and returns the text to parse, or `None`
/// when the host has no such resource.
pub type FrameLoader = Box<dyn FnMut(&str) -> Option<String>>;

/// The document is an internal implementation detail; embedders can read safe
/// summary information such as the title through this type.
#[derive(Debug)]
pub struct Page {
    pub(crate) id: PageId,
    pub(crate) context_id: ContextId,
    pub(crate) viewport: ViewportSize,
    pub(crate) url: Option<Arc<str>>,
    pub(crate) lifecycle: DocumentLifecycle,
    pub(crate) document: Option<Document>,
    pub(crate) title: Option<String>,
}

impl Page {
    pub(crate) fn new(id: PageId, context_id: ContextId, viewport: ViewportSize) -> Self {
        Self {
            id,
            context_id,
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Empty,
            document: None,
            title: None,
        }
    }

    /// Creates a page with a parsed HTML document but without an engine.
    ///
    /// This constructor lets a host drive one page directly. The page gets the
    /// fixed diagnostic identifiers one and no URL; [`Engine`](crate::Engine)
    /// normally creates pages and assigns their identifiers.
    pub fn from_html(html: &str, viewport: ViewportSize) -> Self {
        let document = zip_dom::parse_document(html);
        let title = document.title();
        Self {
            id: PageId::from_non_zero(NonZeroU64::MIN),
            context_id: ContextId::from_non_zero(NonZeroU64::MIN),
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Complete,
            document: Some(document),
            title,
        }
    }

    /// Opens a JavaScript realm over the page's private document.
    ///
    /// The realm keeps its globals and microtask queue between evaluations.
    /// Drop it to write its document changes back to the page. Only one realm
    /// can be open on a thread at a time. The document stays private.
    pub fn open_script_realm(&mut self) -> Result<ScriptRealm<'_>, EngineError> {
        if crate::script::has_session() {
            return Err(EngineError::ScriptError {
                name: "Error".to_owned(),
                message: "another script realm is open on this thread".to_owned(),
            });
        }
        self.ensure_script_document();
        let Some(document) = self.document.take() else {
            return Err(EngineError::ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        crate::script::begin(document);
        ScriptRealm::open(self)
    }

    /// Sets the function that loads the source of a frame.
    ///
    /// A frame with a `src` gives the URL to this function and parses the text
    /// it returns; `None` means that the resource does not exist, and the frame
    /// keeps an empty document. The engine never reads a file or a socket
    /// itself, so the host keeps that power. The loader belongs to the thread:
    /// set it before `open_script_realm`, and replace it for the next page.
    pub fn set_frame_loader(&mut self, loader: Option<FrameLoader>) {
        crate::script::set_frame_loader(loader);
    }

    /// Runs a script against the page's private document.
    ///
    /// The script sees a `document` global with `write`, `title`, `body`,
    /// `createElement` and `getElementById`. It runs synchronously in a realm
    /// that lives for this call only. The document stays private; the result
    /// carries only safe summaries. Every failure is a typed [`EngineError`].
    pub fn run_script(&mut self, source: &str) -> Result<ScriptOutcome, EngineError> {
        let mut realm = self.open_script_realm()?;
        let evaluation = realm.eval(source)?;
        drop(realm);
        Ok(ScriptOutcome {
            completion: evaluation.completion,
            document_writes: evaluation.document_writes,
            bytes_written: evaluation.bytes_written,
            nodes_added: evaluation.nodes_added,
        })
    }

    /// Creates the empty document that a page script needs, when missing.
    pub(crate) fn ensure_script_document(&mut self) {
        if self.document.is_none() {
            let document = zip_dom::parse_document("");
            self.title = document.title();
            self.document = Some(document);
            if self.lifecycle == DocumentLifecycle::Empty {
                self.lifecycle = DocumentLifecycle::Complete;
            }
        }
    }

    /// Puts a document back after a script realm closes.
    pub(crate) fn restore_document(&mut self, document: Document) {
        self.document = Some(document);
        self.title = self.document.as_ref().and_then(Document::title);
    }

    /// Returns the page identifier.
    pub fn id(&self) -> PageId {
        self.id
    }

    /// Returns the context that owns the page.
    pub fn context_id(&self) -> ContextId {
        self.context_id
    }

    /// Returns the current viewport.
    pub fn viewport(&self) -> ViewportSize {
        self.viewport
    }

    /// Returns the committed URL, or `None` before the first commit.
    pub fn url(&self) -> Option<&str> {
        self.url.as_deref()
    }

    /// Returns the current document lifecycle.
    pub fn lifecycle(&self) -> DocumentLifecycle {
        self.lifecycle
    }

    /// Returns `true` after a document has been attached to the page.
    pub fn has_document(&self) -> bool {
        self.document.is_some()
    }

    /// Returns the document title, when the document has one.
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// Renders the page into a new image at the current viewport size.
    ///
    /// The canvas is white. Block layout and paint do not exist yet, so every
    /// page gives the same image whatever its document. The document stays
    /// private; only pixels leave. Returns `None` when the viewport has a zero
    /// side or when the buffer does not fit.
    #[must_use]
    pub fn render(&self) -> Option<RgbaImage> {
        RgbaImage::filled(
            self.viewport.width(),
            self.viewport.height(),
            RgbaImage::WHITE,
        )
    }
}
