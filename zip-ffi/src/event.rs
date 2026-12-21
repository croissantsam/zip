//! Event and page-state types exposed by the C ABI.

use zip_engine::{DocumentLifecycle, EngineEvent};

/// Kind of event written by [`zip_engine_poll_event`](crate::zip_engine_poll_event).
#[repr(i32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ZipEventKind {
    /// No event is available.
    #[default]
    None = 0,
    /// A page was created.
    PageCreated = 1,
    /// A page was closed.
    PageClosed = 2,
    /// A navigation started.
    NavigationStarted = 3,
    /// A navigation committed.
    NavigationCommitted = 4,
    /// A navigation finished.
    NavigationFinished = 5,
    /// The document lifecycle changed.
    LifecycleChanged = 6,
    /// The page viewport changed.
    ViewportChanged = 7,
    /// A network navigation failed.
    NavigationFailed = 8,
}

/// Document lifecycle values exposed across the ABI.
#[repr(i32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ZipDocumentLifecycle {
    /// No document is loaded.
    #[default]
    Empty = 0,
    /// A document is loading.
    Loading = 1,
    /// The document is parsed but subresources may still load.
    Interactive = 2,
    /// The document and its subresources are complete.
    Complete = 3,
}

/// Event data written by [`zip_engine_poll_event`](crate::zip_engine_poll_event).
///
/// Fields that do not apply to an event kind are zero. Navigation URLs are not
/// part of the event; read them with
/// [`zip_engine_copy_page_url`](crate::zip_engine_copy_page_url).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ZipEvent {
    /// Event kind, or [`ZipEventKind::None`] when the queue is empty.
    pub kind: ZipEventKind,
    /// Lifecycle state for lifecycle events; `Empty` otherwise.
    pub lifecycle: ZipDocumentLifecycle,
    /// Page that produced the event, or zero for no event.
    pub page_id: u64,
    /// Navigation for navigation events, or zero.
    pub navigation_id: u64,
    /// Viewport width for viewport events, or zero.
    pub viewport_width: u32,
    /// Viewport height for viewport events, or zero.
    pub viewport_height: u32,
}

impl ZipEvent {
    pub(crate) fn none() -> Self {
        Self {
            kind: ZipEventKind::None,
            lifecycle: ZipDocumentLifecycle::Empty,
            page_id: 0,
            navigation_id: 0,
            viewport_width: 0,
            viewport_height: 0,
        }
    }
}

/// Snapshot of one page.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ZipPageState {
    /// Current document lifecycle.
    pub lifecycle: ZipDocumentLifecycle,
    /// Current viewport width.
    pub viewport_width: u32,
    /// Current viewport height.
    pub viewport_height: u32,
    /// UTF-8 byte length of the committed URL, excluding a NUL terminator.
    pub url_length: usize,
}

pub(crate) fn map_lifecycle(lifecycle: DocumentLifecycle) -> ZipDocumentLifecycle {
    match lifecycle {
        DocumentLifecycle::Empty => ZipDocumentLifecycle::Empty,
        DocumentLifecycle::Loading => ZipDocumentLifecycle::Loading,
        DocumentLifecycle::Interactive => ZipDocumentLifecycle::Interactive,
        DocumentLifecycle::Complete => ZipDocumentLifecycle::Complete,
    }
}

pub(crate) fn map_event(event: &EngineEvent) -> ZipEvent {
    let mut mapped = ZipEvent::none();
    match event {
        EngineEvent::PageCreated { page, .. } => {
            mapped.kind = ZipEventKind::PageCreated;
            mapped.page_id = page.get();
        }
        EngineEvent::PageClosed { page, .. } => {
            mapped.kind = ZipEventKind::PageClosed;
            mapped.page_id = page.get();
        }
        EngineEvent::NavigationStarted {
            page, navigation, ..
        } => {
            mapped.kind = ZipEventKind::NavigationStarted;
            mapped.page_id = page.get();
            mapped.navigation_id = navigation.get();
        }
        EngineEvent::NavigationCommitted {
            page, navigation, ..
        } => {
            mapped.kind = ZipEventKind::NavigationCommitted;
            mapped.page_id = page.get();
            mapped.navigation_id = navigation.get();
        }
        EngineEvent::NavigationFinished {
            page, navigation, ..
        } => {
            mapped.kind = ZipEventKind::NavigationFinished;
            mapped.page_id = page.get();
            mapped.navigation_id = navigation.get();
        }
        EngineEvent::NavigationFailed {
            page, navigation, ..
        } => {
            mapped.kind = ZipEventKind::NavigationFailed;
            mapped.page_id = page.get();
            mapped.navigation_id = navigation.get();
        }
        EngineEvent::LifecycleChanged { page, lifecycle } => {
            mapped.kind = ZipEventKind::LifecycleChanged;
            mapped.page_id = page.get();
            mapped.lifecycle = map_lifecycle(*lifecycle);
        }
        EngineEvent::ViewportChanged { page, viewport } => {
            mapped.kind = ZipEventKind::ViewportChanged;
            mapped.page_id = page.get();
            mapped.viewport_width = viewport.width();
            mapped.viewport_height = viewport.height();
        }
    }
    mapped
}
