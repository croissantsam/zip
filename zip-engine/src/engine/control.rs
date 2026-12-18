//! History, viewport and event control of the engine.

use super::Engine;
use crate::error::EngineError;
use crate::event::EngineEvent;
use crate::history::HistoryEntry;
use crate::ids::PageId;
use crate::page::Page;
use zip_base::ViewportSize;

impl Engine {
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

    pub(super) fn page_mut(&mut self, page_id: PageId) -> Result<&mut Page, EngineError> {
        self.pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))
    }
}
