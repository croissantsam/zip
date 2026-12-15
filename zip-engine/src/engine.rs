//! The engine coordinator: contexts, pages, navigation and events.

use crate::context::{BrowserContext, ContextConfig};
use crate::error::EngineError;
use crate::event::EngineEvent;
use crate::history::HistoryEntry;
use crate::ids::{ContextId, NavigationId, PageId, allocate};
use crate::page::{DocumentLifecycle, Page};
use crate::url::prepare_navigation;
use std::collections::{HashMap, VecDeque};
use zip_base::ViewportSize;

/// The number of closed page identifiers the engine remembers.
///
/// A closed page stays queryable through [`Engine::is_page_closed`], because a
/// script keeps the handle of a window it closed. Older identifiers leave the
/// list first, so the memory stays bounded.
const CLOSED_LIMIT: usize = 256;

/// Engine-wide configuration.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EngineConfig {
    /// Maximum number of browser contexts that may exist at once.
    pub max_contexts: usize,
    /// Maximum number of queued events before operations apply backpressure.
    ///
    /// The default is 4096. Operations that cannot queue all of their events
    /// return [`EngineError::EventQueueFull`] without changing state. Hosts
    /// must drain events regularly.
    pub max_events: usize,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            max_contexts: 16,
            max_events: 4096,
        }
    }
}

/// Configuration for a new page.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PageConfig {
    /// Initial viewport size.
    pub viewport: ViewportSize,
}

/// Owns browser contexts, pages and the engine event queue.
///
/// The engine is the only owner of pages. Context and page identifiers never
/// repeat during one engine lifetime. Dropping the engine releases all state;
/// call [`Engine::shutdown`] to do this explicitly.
///
/// # Current navigation behavior
///
/// [`Engine::navigate`] completes synchronously. It loads an empty document
/// for `about:blank`, parses a `data:text/html` URL in its percent or base64
/// form, and reads the document a host registered behind a `blob:` URL.
/// Network navigation arrives with milestone M4.
pub struct Engine {
    config: EngineConfig,
    contexts: HashMap<ContextId, BrowserContext>,
    pages: HashMap<PageId, Page>,
    events: VecDeque<EngineEvent>,
    closed: VecDeque<PageId>,
    next_context_id: u64,
    next_page_id: u64,
    next_navigation_id: u64,
    shutdown: bool,
}

impl Engine {
    /// Creates an engine with the given limits.
    pub fn new(config: EngineConfig) -> Self {
        Self {
            config,
            contexts: HashMap::new(),
            pages: HashMap::new(),
            events: VecDeque::new(),
            closed: VecDeque::new(),
            next_context_id: 0,
            next_page_id: 0,
            next_navigation_id: 0,
            shutdown: false,
        }
    }

    /// Returns the engine configuration.
    pub fn config(&self) -> EngineConfig {
        self.config
    }

    /// Creates a browser context.
    pub fn create_context(&mut self, config: ContextConfig) -> Result<ContextId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        if self.contexts.len() >= self.config.max_contexts {
            return Err(EngineError::ContextLimitReached {
                limit: self.config.max_contexts,
            });
        }

        let raw = allocate(&mut self.next_context_id).ok_or(EngineError::IdSpaceExhausted)?;
        let id = ContextId::from_non_zero(raw);
        self.contexts.insert(
            id,
            BrowserContext {
                id,
                name: config.name,
                max_pages: config.max_pages,
                pages: Vec::new(),
            },
        );
        Ok(id)
    }

    /// Closes a browser context and all pages that it owns.
    ///
    /// Pending events for those pages are discarded. One `PageClosed` event is
    /// queued per page.
    pub fn close_context(&mut self, context_id: ContextId) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let Some(context) = self.contexts.get(&context_id) else {
            return Err(EngineError::UnknownContext(context_id));
        };
        self.ensure_capacity_after_discard(&context.pages, context.pages.len())?;
        let context = self
            .contexts
            .remove(&context_id)
            .ok_or(EngineError::UnknownContext(context_id))?;

        for page_id in context.pages {
            if self.pages.remove(&page_id).is_some() {
                self.discard_events_for_page(page_id);
                self.record_closed(page_id);
                self.events.push_back(EngineEvent::PageClosed {
                    page: page_id,
                    context: context_id,
                });
            }
        }
        Ok(())
    }

    /// Returns a browser context.
    pub fn context(&self, context_id: ContextId) -> Option<&BrowserContext> {
        self.contexts.get(&context_id)
    }

    /// Returns the number of open browser contexts.
    pub fn context_count(&self) -> usize {
        self.contexts.len()
    }

    /// Creates a page in a browser context.
    pub fn create_page(
        &mut self,
        context_id: ContextId,
        config: PageConfig,
    ) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let context = self
            .contexts
            .get(&context_id)
            .ok_or(EngineError::UnknownContext(context_id))?;
        if context.pages.len() >= context.max_pages {
            return Err(EngineError::PageLimitReached {
                context: context_id,
                limit: context.max_pages,
            });
        }
        self.ensure_event_capacity(1)?;

        let raw = allocate(&mut self.next_page_id).ok_or(EngineError::IdSpaceExhausted)?;
        let id = PageId::from_non_zero(raw);
        self.pages
            .insert(id, Page::new(id, context_id, config.viewport));
        if let Some(context) = self.contexts.get_mut(&context_id) {
            context.pages.push(id);
        }
        self.events.push_back(EngineEvent::PageCreated {
            page: id,
            context: context_id,
        });
        Ok(id)
    }

    /// Closes a page and discards its pending events.
    pub fn close_page(&mut self, page_id: PageId) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        if !self.pages.contains_key(&page_id) {
            return Err(EngineError::UnknownPage(page_id));
        }
        self.ensure_capacity_after_discard(&[page_id], 1)?;
        let page = self
            .pages
            .remove(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?;
        let context_id = page.context_id();
        if let Some(opener) = page.opener {
            if let Some(opener_page) = self.pages.get_mut(&opener) {
                opener_page.mark_opened_page_closed(page_id);
            }
        }
        self.detach_frame(page.parent_frame, page_id);
        if let Some(context) = self.contexts.get_mut(&context_id) {
            context.pages.retain(|open| *open != page_id);
        }
        self.discard_events_for_page(page_id);
        self.record_closed(page_id);
        self.events.push_back(EngineEvent::PageClosed {
            page: page_id,
            context: context_id,
        });
        Ok(())
    }

    /// Returns a page.
    pub fn page(&self, page_id: PageId) -> Option<&Page> {
        self.pages.get(&page_id)
    }

    /// Returns the number of open pages across all contexts.
    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    /// Starts a navigation and returns its identifier.
    ///
    /// The whole placeholder navigation completes before this function
    /// returns. The event queue holds the transitions in order.
    pub fn navigate(&mut self, page_id: PageId, url: &str) -> Result<NavigationId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let blobs = self
            .pages
            .get(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?
            .blobs
            .clone();
        let target = prepare_navigation(url, &blobs)?;
        self.ensure_event_capacity(6)?;
        let raw = allocate(&mut self.next_navigation_id).ok_or(EngineError::IdSpaceExhausted)?;
        let navigation = NavigationId::from_non_zero(raw);
        let page = self
            .pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?;

        page.lifecycle = DocumentLifecycle::Loading;
        self.events.push_back(EngineEvent::NavigationStarted {
            page: page_id,
            navigation,
            url: target.url.clone(),
        });
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Loading,
        });

        let document = zip_dom::parse_document(target.html.as_deref().unwrap_or_default());
        page.title = document.title();
        page.document = Some(document);
        page.url = Some(target.url.clone());
        page.commit_navigation(target.url.clone());
        page.lifecycle = DocumentLifecycle::Interactive;
        self.events.push_back(EngineEvent::NavigationCommitted {
            page: page_id,
            navigation,
            url: target.url.clone(),
        });
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Interactive,
        });

        page.lifecycle = DocumentLifecycle::Complete;
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Complete,
        });
        self.events.push_back(EngineEvent::NavigationFinished {
            page: page_id,
            navigation,
            url: target.url,
        });
        Ok(navigation)
    }

    /// Opens a page in the same context and navigates it.
    ///
    /// This is the engine side of `window.open`. It accepts the same URLs as
    /// [`Engine::navigate`]: `about:blank`, `data:text/html` and `blob:`.
    /// The new page notes its opener and its target name, and the host owns its
    /// lifecycle. A name that an open page of the same context already has
    /// reuses that page and navigates it, as `window.open` does. A reserved
    /// name such as `_blank` always makes a new page and gives it no name. The
    /// call is atomic: a failed navigation closes the page it created.
    pub fn open_window(
        &mut self,
        opener: PageId,
        url: &str,
        name: Option<&str>,
    ) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let (context_id, viewport, blobs) = {
            let page = self
                .pages
                .get(&opener)
                .ok_or(EngineError::UnknownPage(opener))?;
            (page.context_id, page.viewport, page.blobs.clone())
        };
        let target = if url.is_empty() { "about:blank" } else { url };
        prepare_navigation(target, &blobs)?;
        // Only the four target keywords are reserved. Any other name that
        // starts with `_`, such as `_current`, names a window.
        let name = name.filter(|name| !name.is_empty() && !is_reserved_target(name));
        if let Some(page_id) = self.named_window(context_id, name) {
            // A navigation of an existing page queues six events.
            self.ensure_event_capacity(6)?;
            self.navigate(page_id, target)?;
            return Ok(page_id);
        }
        // One `PageCreated` event and the six events of a full navigation.
        self.ensure_event_capacity(7)?;
        let page_id = self.create_page(context_id, PageConfig { viewport })?;
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.opener = Some(opener);
            page.window_name = name.map(str::to_owned);
            // A window opened by a page reads the object URLs of that page.
            page.blobs = blobs;
        }
        if let Err(error) = self.navigate(page_id, target) {
            let _ = self.close_page(page_id);
            return Err(error);
        }
        Ok(page_id)
    }

    /// Opens the windows that a script of `page` asked for with `window.open`.
    ///
    /// The engine drains the requests of the page and opens each one through
    /// [`Engine::open_window`]. The page links the proxy it gave the script to
    /// the opened page, so a later `closed` read follows [`Engine::close_page`].
    /// A request that the engine cannot open marks its proxy closed. Returns
    /// the opened page identifiers in request order.
    pub fn open_window_requests(&mut self, page: PageId) -> Result<Vec<PageId>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let requests = self.page_mut(page)?.take_window_requests();
        let mut opened = Vec::with_capacity(requests.len());
        for request in requests {
            let url = request.url.as_deref().unwrap_or("");
            let name = if request.target.is_empty() {
                None
            } else {
                Some(request.target.as_str())
            };
            match self.open_window(page, url, name) {
                Ok(window) => {
                    self.page_mut(page)?.attach_window(request.id, window);
                    opened.push(window);
                }
                Err(_) => self.page_mut(page)?.close_window(request.id),
            }
        }
        Ok(opened)
    }

    /// Opens a frame under a page and navigates it.
    ///
    /// This is the engine side of a child browsing context. A frame is a page
    /// of the same context, so it has its own document and its own history; the
    /// parent counts it in [`Page::frame_count`] and lists it in
    /// [`Page::frame_ids`]. The call is atomic: a failed navigation closes the
    /// frame it created.
    pub fn open_frame(&mut self, parent: PageId, url: &str) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let (context_id, viewport, blobs) = {
            let page = self
                .pages
                .get(&parent)
                .ok_or(EngineError::UnknownPage(parent))?;
            (page.context_id, page.viewport, page.blobs.clone())
        };
        let target = if url.is_empty() { "about:blank" } else { url };
        prepare_navigation(target, &blobs)?;
        // One `PageCreated` event and the six events of a full navigation.
        self.ensure_event_capacity(7)?;
        let page_id = self.create_page(context_id, PageConfig { viewport })?;
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.parent_frame = Some(parent);
            // A frame reads the object URLs of the page that holds it.
            page.blobs = blobs;
        }
        if let Some(page) = self.pages.get_mut(&parent) {
            page.frames.push(page_id);
        }
        if let Err(error) = self.navigate(page_id, target) {
            let _ = self.close_page(page_id);
            return Err(error);
        }
        Ok(page_id)
    }

    /// Moves a page through its session history.
    ///
    /// This is the engine side of `history.go`. It returns the new entry, or
    /// `None` when the move changes nothing. `0` reloads the current entry and
    /// leaves no `popstate`. The page records the `popstate` payload that
    /// [`Engine::take_popstate`] returns.
    pub fn go_history(
        &mut self,
        page_id: PageId,
        delta: isize,
    ) -> Result<Option<HistoryEntry>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.go_history(delta))
    }

    /// Goes back one entry of a page. Shorthand for [`Engine::go_history`]
    /// with `-1`.
    pub fn go_back(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        self.go_history(page_id, -1)
    }

    /// Goes forward one entry of a page. Shorthand for [`Engine::go_history`]
    /// with `1`.
    pub fn go_forward(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        self.go_history(page_id, 1)
    }

    /// Takes the `popstate` payload of a page, when one is pending.
    ///
    /// The engine records the payload and does not dispatch it, because page
    /// events belong to the `zip-js` realm. The host dispatches a
    /// `PopStateEvent` with the entry state in a task of its own event loop,
    /// then reads the new URL from the page.
    pub fn take_popstate(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.take_popstate())
    }

    /// Returns `true` when `page_id` was a page that this engine closed.
    ///
    /// An open page gives `false`. The engine remembers the last 256 closed
    /// identifiers, because a script keeps the handle of a window it closed.
    #[must_use]
    pub fn is_page_closed(&self, page_id: PageId) -> bool {
        self.closed.iter().any(|closed| *closed == page_id)
    }

    /// Changes a page viewport. Queues an event only when the size changes.
    pub fn set_viewport(
        &mut self,
        page_id: PageId,
        viewport: ViewportSize,
    ) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let current = self
            .pages
            .get(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?
            .viewport;
        if current == viewport {
            return Ok(());
        }
        self.ensure_event_capacity(1)?;
        let page = self
            .pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?;
        page.viewport = viewport;
        self.events.push_back(EngineEvent::ViewportChanged {
            page: page_id,
            viewport,
        });
        Ok(())
    }

    /// Removes and returns the oldest queued event.
    pub fn next_event(&mut self) -> Option<EngineEvent> {
        self.events.pop_front()
    }

    /// Closes all contexts and pages and discards pending events.
    ///
    /// This method is idempotent. After it runs, every fallible operation
    /// returns [`EngineError::Shutdown`].
    pub fn shutdown(&mut self) {
        if self.shutdown {
            return;
        }
        self.shutdown = true;
        self.pages.clear();
        self.contexts.clear();
        self.events.clear();
        self.closed.clear();
    }

    /// Returns `true` after [`Engine::shutdown`] ran.
    pub fn is_shutdown(&self) -> bool {
        self.shutdown
    }

    fn page_mut(&mut self, page_id: PageId) -> Result<&mut Page, EngineError> {
        self.pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))
    }

    fn named_window(&self, context_id: ContextId, name: Option<&str>) -> Option<PageId> {
        let name = name?;
        self.pages
            .values()
            .find(|page| page.context_id == context_id && page.window_name() == Some(name))
            .map(Page::id)
    }

    fn record_closed(&mut self, page_id: PageId) {
        if self.closed.len() == CLOSED_LIMIT {
            self.closed.pop_front();
        }
        self.closed.push_back(page_id);
    }

    fn detach_frame(&mut self, parent: Option<PageId>, page_id: PageId) {
        let Some(parent) = parent else {
            return;
        };
        if let Some(page) = self.pages.get_mut(&parent) {
            page.frames.retain(|frame| *frame != page_id);
        }
    }

    fn ensure_event_capacity(&self, additional: usize) -> Result<(), EngineError> {
        if self.events.len().saturating_add(additional) > self.config.max_events {
            return Err(EngineError::EventQueueFull {
                limit: self.config.max_events,
            });
        }
        Ok(())
    }

    fn ensure_capacity_after_discard(
        &self,
        pages: &[PageId],
        additional: usize,
    ) -> Result<(), EngineError> {
        let discarded = self
            .events
            .iter()
            .filter(|event| pages.contains(&event.page()))
            .count();
        let remaining = self.events.len().saturating_sub(discarded);
        if remaining.saturating_add(additional) > self.config.max_events {
            return Err(EngineError::EventQueueFull {
                limit: self.config.max_events,
            });
        }
        Ok(())
    }

    fn discard_events_for_page(&mut self, page_id: PageId) {
        self.events.retain(|event| event.page() != page_id);
    }
}

impl Default for Engine {
    fn default() -> Self {
        Self::new(EngineConfig::default())
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// Reports whether a target name is one of the four browsing context keywords.
///
/// A name that starts with `_` but is not one of them, such as `_current`,
/// names a window like any other name and is case-sensitive.
fn is_reserved_target(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "_blank" | "_self" | "_parent" | "_top"
    )
}
