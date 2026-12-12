//! The engine coordinator: contexts, pages, navigation and events.

use crate::context::{BrowserContext, ContextConfig};
use crate::error::EngineError;
use crate::event::EngineEvent;
use crate::ids::{allocate, ContextId, NavigationId, PageId};
use crate::page::{DocumentLifecycle, Page};
use crate::url::prepare_navigation;
use std::collections::{HashMap, VecDeque};
use zip_base::ViewportSize;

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
/// for `about:blank` and parses non-base64 `data:text/html` URLs. Network
/// navigation arrives with milestone M4.
pub struct Engine {
    config: EngineConfig,
    contexts: HashMap<ContextId, BrowserContext>,
    pages: HashMap<PageId, Page>,
    events: VecDeque<EngineEvent>,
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
        if let Some(context) = self.contexts.get_mut(&context_id) {
            context.pages.retain(|open| *open != page_id);
        }
        self.discard_events_for_page(page_id);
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
        if !self.pages.contains_key(&page_id) {
            return Err(EngineError::UnknownPage(page_id));
        }
        let target = prepare_navigation(url)?;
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

        let document = zip_html::parse_document(target.html.as_deref().unwrap_or_default());
        page.title = document.title();
        page.document = Some(document);
        page.url = Some(target.url.clone());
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
    }

    /// Returns `true` after [`Engine::shutdown`] ran.
    pub fn is_shutdown(&self) -> bool {
        self.shutdown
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
