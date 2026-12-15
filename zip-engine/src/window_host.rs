//! The window and session-history bridge between a page and its realm.
//!
//! `zip-js` declares `WindowHost`, and a realm asks it for every `window.name`,
//! `window.length`, `window.open` and `window.history` read and write. The host
//! lives here, because a window and its history belong to the engine: a page
//! installs a bridge when it opens a realm and takes it back when the realm
//! closes. A `window.open` call gets a proxy identifier at once and notes a
//! request; `Engine::open_window_requests` opens the page and links the proxy
//! to it, so a later `closed` read follows the page.
//!
//! A write the realm makes (`pushState`, `replaceState`, `history.go`) reaches
//! the page when the realm closes, because the realm borrows the document and
//! the page cannot change under it. A traversal that a script makes dispatches
//! its own `popstate` in the realm, so the page drops the payload that
//! [`Page::go_history`] would leave for a host.

use crate::history::{HISTORY_LIMIT, resolve_history_url};
use crate::ids::PageId;
use crate::page::Page;
use std::sync::{Arc, Mutex};
use zip_js::{WindowError, WindowHost};

/// The number of `window.open` requests one bridge keeps for its host.
const REQUEST_LIMIT: usize = 16;

/// The number of opened windows a page tracks for `closed` reads.
const WINDOW_LIMIT: usize = 32;

/// The number of form submissions a page keeps for its host.
const FORM_LIMIT: usize = 16;

/// A form submission that a page script asked for.
///
/// A realm builds the entry list but cannot navigate the page, so
/// `form.submit()` and `form.requestSubmit()` note the request here. The page
/// keeps the requests, and [`Page::take_form_submissions`] gives them to a
/// host that can send them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FormSubmission {
    /// The absolute address of the submission, with the query of a `GET`.
    pub url: String,
    /// The method, `get` or `post`.
    pub method: String,
    /// The target name as the form wrote it, or an empty string.
    pub target: String,
    /// The encoding name, such as `application/x-www-form-urlencoded`.
    pub enctype: String,
    /// The urlencoded entry list, empty when the form has no entry.
    pub body: String,
    /// The entries of `body`, in order, with each name and value decoded.
    pub entries: Vec<(String, String)>,
}

impl FormSubmission {
    /// Builds one submission from the strings a realm reports.
    fn new(url: String, method: String, target: String, enctype: String, body: String) -> Self {
        let entries = decode_entries(&body);
        Self {
            url,
            method,
            target,
            enctype,
            body,
            entries,
        }
    }
}

/// Splits a urlencoded entry list into decoded name/value pairs.
fn decode_entries(body: &str) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    for field in body.split('&') {
        if field.is_empty() {
            continue;
        }
        let (name, value) = field.split_once('=').unwrap_or((field, ""));
        entries.push((decode_component(name), decode_component(value)));
    }
    entries
}

/// Decodes one urlencoded component: `+` is a space and `%XX` is a byte.
///
/// A malformed escape stays as it is, and a byte sequence that is not UTF-8
/// becomes the replacement character, because the realm always sends text.
fn decode_component(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let high = (bytes[index + 1] as char).to_digit(16);
                let low = (bytes[index + 2] as char).to_digit(16);
                match (high, low) {
                    (Some(high), Some(low)) => {
                        out.push((high * 16 + low) as u8);
                        index += 3;
                    }
                    _ => {
                        out.push(bytes[index]);
                        index += 1;
                    }
                }
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One window that a page script opened or asked to open.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct WindowSlot {
    /// The proxy identifier that `window.open` gave the script.
    pub proxy: u64,
    /// The page the engine opened for the proxy, when one did.
    pub page: Option<PageId>,
    /// Whether the window is closed.
    pub closed: bool,
}

/// A window that a page script asked to open with `window.open`.
///
/// A realm cannot create a page, so it notes the request and gives the script
/// a proxy identifier at once. The page keeps the requests, and
/// [`Page::take_window_requests`] gives them to a host that can open a window.
/// `Engine::open_window_requests` does that and links the proxy to the page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WindowRequest {
    /// The proxy identifier the script got from `window.open`.
    pub id: u64,
    /// The URL the script asked for, or `None` for an empty document.
    pub url: Option<String>,
    /// The target name, as the script wrote it.
    pub target: String,
    /// The features string, as the script wrote it.
    pub features: String,
}

/// One entry of the history as the realm sees it.
#[derive(Clone, Debug)]
struct Entry {
    url: Option<Arc<str>>,
    state: Option<String>,
}

/// A write that the page applies when the realm closes.
#[derive(Debug)]
pub(crate) enum Write {
    Push {
        url: Option<Arc<str>>,
        state: Option<String>,
    },
    Replace {
        url: Option<Arc<str>>,
        state: Option<String>,
    },
    Go(isize),
}

/// The shared state of one page's window.
#[derive(Debug)]
struct State {
    entries: Vec<Entry>,
    current: usize,
    writes: Vec<Write>,
    requests: Vec<WindowRequest>,
    submissions: Vec<FormSubmission>,
    name: String,
    opener: Option<u64>,
    frames: usize,
    closed: bool,
    next_proxy: u64,
    windows: Vec<WindowSlot>,
}

/// The writes, requests and windows that the bridge collected.
pub(crate) struct Taken {
    writes: Vec<Write>,
    requests: Vec<WindowRequest>,
    submissions: Vec<FormSubmission>,
    name: String,
    windows: Vec<WindowSlot>,
    next_proxy: u64,
}

/// The window and session history of one page, shared with its realm.
#[derive(Debug)]
pub(crate) struct WindowBridge {
    state: Mutex<State>,
}

impl WindowBridge {
    /// Builds the bridge of a page from its current state.
    ///
    /// The page history wins, so a page that the engine already navigated
    /// starts with its real length and its current state. A page with no entry
    /// starts with one empty entry, as `history.length` reports 1 in a browser.
    pub(crate) fn new(page: &Page) -> Self {
        let mut entries: Vec<Entry> = page
            .history
            .entries()
            .iter()
            .map(|entry| Entry {
                url: Some(entry.url.clone()),
                state: entry.state.as_ref().map(|state| state.to_string()),
            })
            .collect();
        if entries.is_empty() {
            entries.push(Entry {
                url: page.url.clone(),
                state: None,
            });
        }
        let current = page.history.index().min(entries.len() - 1);
        Self {
            state: Mutex::new(State {
                entries,
                current,
                writes: Vec::new(),
                requests: Vec::new(),
                submissions: Vec::new(),
                name: page.window_name.clone().unwrap_or_default(),
                opener: page.opener.map(|id| id.get()),
                frames: page.frame_count(),
                closed: false,
                next_proxy: page.next_window_id.max(1),
                windows: page.windows.clone(),
            }),
        }
    }

    /// Takes the writes, the window requests and the name of the realm.
    ///
    /// The page applies them in call order, so a `pushState` followed by a
    /// `history.go(-1)` behaves as the script saw it.
    pub(crate) fn take(&self) -> Taken {
        let mut state = self.lock();
        Taken {
            writes: std::mem::take(&mut state.writes),
            requests: std::mem::take(&mut state.requests),
            submissions: std::mem::take(&mut state.submissions),
            name: state.name.clone(),
            windows: state.windows.clone(),
            next_proxy: state.next_proxy,
        }
    }

    /// Locks the state. A poisoned lock keeps the page alive with its last
    /// values, because a window read must not fail a script.
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    /// Resolves one history URL against the current entry.
    ///
    /// A relative reference against no base, and a URL with another origin,
    /// are both a `SecurityError`, as the HTML standard says.
    fn resolve(state: &State, raw: Option<&str>) -> Result<Option<Arc<str>>, WindowError> {
        let Some(raw) = raw else {
            return Ok(None);
        };
        let base = state
            .entries
            .get(state.current)
            .and_then(|entry| entry.url.as_deref());
        // Every failure of a history URL is a `SecurityError` for the page.
        resolve_history_url(base, raw)
            .map(Some)
            .map_err(|_| WindowError::Security)
    }
}

impl WindowHost for WindowBridge {
    fn history_length(&self) -> usize {
        self.lock().entries.len()
    }

    fn history_state(&self) -> Option<String> {
        let state = self.lock();
        state
            .entries
            .get(state.current)
            .and_then(|entry| entry.state.clone())
    }

    fn push_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let mut guard = self.lock();
        let resolved = Self::resolve(&guard, url)?;
        let current = guard.current;
        guard.entries.truncate(current + 1);
        guard.entries.push(Entry {
            url: resolved.clone(),
            state: state.map(str::to_owned),
        });
        while guard.entries.len() > HISTORY_LIMIT {
            guard.entries.remove(0);
        }
        guard.current = guard.entries.len() - 1;
        guard.writes.push(Write::Push {
            url: resolved,
            state: state.map(str::to_owned),
        });
        Ok(())
    }

    fn replace_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let mut guard = self.lock();
        let resolved = Self::resolve(&guard, url)?;
        let current = guard.current;
        if let Some(entry) = guard.entries.get_mut(current) {
            entry.url = resolved.clone().or_else(|| entry.url.clone());
            entry.state = state.map(str::to_owned);
        }
        guard.writes.push(Write::Replace {
            url: resolved,
            state: state.map(str::to_owned),
        });
        Ok(())
    }

    fn go_history(&self, delta: i64) -> bool {
        let mut guard = self.lock();
        if delta == 0 {
            guard.writes.push(Write::Go(0));
            return true;
        }
        let target = guard.current as i64 + delta;
        if target < 0 || target as usize >= guard.entries.len() {
            return false;
        }
        guard.current = target as usize;
        guard
            .writes
            .push(Write::Go(isize::try_from(delta).unwrap_or(0)));
        true
    }

    fn frame_count(&self) -> usize {
        self.lock().frames
    }

    fn window_name(&self) -> String {
        self.lock().name.clone()
    }

    fn set_window_name(&self, name: &str) {
        self.lock().name = name.to_owned();
    }

    fn opener(&self) -> Option<u64> {
        self.lock().opener
    }

    fn is_closed(&self, window: Option<u64>) -> bool {
        let state = self.lock();
        match window {
            // This page is open: the realm that asks is running in it.
            None => state.closed,
            Some(id) => {
                if state.opener == Some(id) {
                    return false;
                }
                state
                    .windows
                    .iter()
                    .find(|slot| slot.proxy == id)
                    .is_none_or(|slot| slot.closed)
            }
        }
    }

    fn close(&self, window: Option<u64>) {
        let mut state = self.lock();
        match window {
            None => state.closed = true,
            Some(id) => {
                if let Some(slot) = state.windows.iter_mut().find(|slot| slot.proxy == id) {
                    slot.closed = true;
                }
            }
        }
    }

    fn open(&self, url: Option<&str>, target: &str, features: &str) -> Option<u64> {
        let mut state = self.lock();
        let id = state.next_proxy;
        state.next_proxy = id.saturating_add(1);
        state.windows.push(WindowSlot {
            proxy: id,
            page: None,
            closed: false,
        });
        if state.windows.len() > WINDOW_LIMIT {
            state.windows.remove(0);
        }
        if state.requests.len() == REQUEST_LIMIT {
            state.requests.remove(0);
        }
        state.requests.push(WindowRequest {
            id,
            url: url.map(str::to_owned),
            target: target.to_owned(),
            features: features.to_owned(),
        });
        Some(id)
    }

    fn submit_form(
        &self,
        url: &str,
        method: &str,
        target: &str,
        enctype: &str,
        body: &str,
    ) -> bool {
        let mut state = self.lock();
        if state.submissions.len() >= FORM_LIMIT {
            state.submissions.remove(0);
        }
        state.submissions.push(FormSubmission::new(
            url.to_owned(),
            method.to_owned(),
            target.to_owned(),
            enctype.to_owned(),
            body.to_owned(),
        ));
        true
    }
}

impl Page {
    /// Applies the window and history writes of the realm that just closed.
    pub(crate) fn apply_window_writes(&mut self) {
        let Some(bridge) = self.window_host.take() else {
            return;
        };
        zip_js::set_window_host(None);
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
