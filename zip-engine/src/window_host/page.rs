//! The page side of the window bridge: it applies the writes of a closed realm.

use super::{FORM_LIMIT, REQUEST_LIMIT, Taken, WINDOW_LIMIT, WindowSlot, Write};
use crate::ids::PageId;
use crate::page::Page;
use std::sync::Arc;

impl Page {
    /// Applies the window and history writes of the realm that just closed.
    pub(crate) fn apply_window_writes(&mut self) {
        let Some(bridge) = self.window_host.take() else {
            return;
        };
        let taken = bridge.take();
        let Taken {
            writes,
            requests,
            submissions,
            name,
            windows,
            next_proxy,
        } = taken;
        if !name.is_empty() {
            self.window_name = Some(name);
        }
        self.windows = windows;
        self.next_window_id = next_proxy;
        for write in writes {
            match write {
                Write::Push { url, state } => self.apply_history_write(url, state, false),
                Write::Replace { url, state } => self.apply_history_write(url, state, true),
                Write::Go(delta) => {
                    let _ = self.go_history(delta);
                    // The realm dispatched its own `popstate` from its entry
                    // list. A payload would open a second event for one move.
                    self.pending_popstate = None;
                }
            }
        }
        if !requests.is_empty() {
            self.window_requests.extend(requests);
            let excess = self.window_requests.len().saturating_sub(REQUEST_LIMIT);
            self.window_requests.drain(0..excess);
        }
        if !submissions.is_empty() {
            self.form_submissions.extend(submissions);
            let excess = self.form_submissions.len().saturating_sub(FORM_LIMIT);
            self.form_submissions.drain(0..excess);
        }
    }

    /// Links the proxy a script got from `window.open` to the page the engine opened.
    pub(crate) fn attach_window(&mut self, proxy: u64, page: PageId) {
        if let Some(slot) = self.windows.iter_mut().find(|slot| slot.proxy == proxy) {
            slot.page = Some(page);
            slot.closed = false;
            return;
        }
        self.windows.push(WindowSlot {
            proxy,
            page: Some(page),
            closed: false,
        });
        let excess = self.windows.len().saturating_sub(WINDOW_LIMIT);
        self.windows.drain(0..excess);
    }

    /// Marks the proxy of one window closed, because its page closed or could not open.
    pub(crate) fn close_window(&mut self, proxy: u64) {
        if let Some(slot) = self.windows.iter_mut().find(|slot| slot.proxy == proxy) {
            slot.closed = true;
        }
    }

    /// Marks the proxy that points to `page` closed when that page closes.
    pub(crate) fn mark_opened_page_closed(&mut self, page: PageId) {
        for slot in &mut self.windows {
            if slot.page == Some(page) {
                slot.closed = true;
            }
        }
    }

    /// Applies one `pushState` or `replaceState` of a closed realm.
    fn apply_history_write(&mut self, url: Option<Arc<str>>, state: Option<String>, replace: bool) {
        let target = url
            .map(|url| url.to_string())
            .or_else(|| self.url.as_deref().map(str::to_owned));
        let Some(target) = target else {
            // A page with no address cannot gain a history entry.
            return;
        };
        let outcome = if replace {
            self.replace_history_state(&target, state)
        } else {
            self.push_history_state(&target, state)
        };
        let _ = outcome;
    }
}
