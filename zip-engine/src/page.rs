//! Page state exposed by the embedding API.

use crate::ids::{ContextId, PageId};
use std::fmt;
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
}
