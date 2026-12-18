//! Runs the scripts of one reftest page in a realm over its document.
//!
//! The engine exposes its V8 realm through `Page::open_script_realm` and its
//! live parser through `ScriptRealm::parse_html`, so the runner needs no DOM
//! type. A small prelude gives the page the timer, frame and load hooks that a
//! browser has: `setTimeout`, `requestAnimationFrame`, `DOMContentLoaded`,
//! `load` and a virtual clock. The runner then steps frames until the page
//! releases `reftest-wait`, and renders the document the scripts left behind.
//!
//! External scripts are read from the suite checkout through the script loader
//! of the engine. No socket is opened. A page script that loops forever is
//! stopped by a watchdog and keeps the `script` skip.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use zip_engine::{
    Page, RgbaImage, ScriptAbort, ScriptRealm, ScriptRequest, ScriptSource, ViewportSize,
};

/// Wall-clock limit of one page script, before the watchdog stops it.
const SCRIPT_TIME_LIMIT: Duration = Duration::from_secs(60);

/// Frames the runner gives a page to release `reftest-wait`.
const MAX_FRAMES: usize = 240;

/// Frames a page without `reftest-wait` gets after load, so a frame callback
/// that runs right after load still reaches the image.
const SETTLE_FRAMES: usize = 2;

/// Virtual milliseconds of one frame of the prelude clock.
const FRAME_MILLIS: u32 = 16;

/// The prelude installed before the page document is parsed.
///
/// It mirrors the window surface that a browser gives a reftest: a timer queue
/// on a virtual clock, frame callbacks, the load hooks of the engine, and the
/// two helpers `__zipReftest.load` and `__zipReftest.tick` that the runner
/// calls. Errors in page callbacks are swallowed, as a browser reports them
/// without stopping the page.
const PRELUDE: &str = r#"
(function () {
  'use strict';
  var state = {
    timers: [],
    frames: [],
    nextTimer: 1,
    nextFrame: 1,
    sequence: 0,
    time: 0,
    loadHandlers: []
  };
  var realDateNow = Date.now;
  Date.now = function () { return 1600000000000 + state.time; };
  if (!globalThis.performance) globalThis.performance = {};
  try {
    globalThis.performance.now = function () { return state.time; };
  } catch (error) {}
  function addTimer(callback, delay, repeat) {
    var id = state.nextTimer++;
    if (typeof callback === 'function') {
      var wait = Math.max(0, Number(delay) || 0);
      state.timers.push({
        id: id,
        callback: callback,
        delay: wait,
        due: state.time + wait,
        repeat: repeat,
        seq: state.sequence++
      });
    }
    return id;
  }
  globalThis.setTimeout = function (callback, delay) {
    return addTimer(callback, delay, false);
  };
  globalThis.setInterval = function (callback, delay) {
    return addTimer(callback, delay, true);
  };
  globalThis.clearTimeout = function (id) {
    for (var index = state.timers.length - 1; index >= 0; index -= 1) {
      if (state.timers[index].id === id) state.timers.splice(index, 1);
    }
  };
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    var id = state.nextFrame++;
    if (typeof callback === 'function') {
      state.frames.push({ id: id, callback: callback });
    }
    return id;
  };
  globalThis.cancelAnimationFrame = function (id) {
    for (var index = state.frames.length - 1; index >= 0; index -= 1) {
      if (state.frames[index].id === id) state.frames.splice(index, 1);
    }
  };
  globalThis.queueMicrotask = globalThis.queueMicrotask || function (callback) {
    Promise.resolve().then(callback);
  };
  if (!globalThis.navigator) {
    globalThis.navigator = { userAgent: 'Zip/0.1', platform: '', language: 'en' };
  }
  if (typeof globalThis.innerWidth !== 'number') globalThis.innerWidth = 800;
  if (typeof globalThis.innerHeight !== 'number') globalThis.innerHeight = 600;
  globalThis.self = globalThis;
  globalThis.window = globalThis;
  globalThis.__zipHarnessLoad = function (type, callback) {
    if (type === 'load' && typeof callback === 'function') {
      state.loadHandlers.push(callback);
    }
  };
  if (!globalThis.__zipHarness) {
    globalThis.__zipHarness = { scriptError: function () {} };
  }
  var document_ = globalThis.document;
  try {
    if (document_) document_.__zipReadyState = 'loading';
  } catch (error) {}

  function dispatch(target, type, bubbles) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    try {
      var event = new Event(type, { bubbles: bubbles === true });
      if (typeof globalThis.__zipTrustEvent === 'function') {
        try { globalThis.__zipTrustEvent(event); } catch (ignored) {}
      }
      target.dispatchEvent(event);
    } catch (error) {}
  }

  globalThis.__zipReftest = {
    load: function () {
      var doc = globalThis.document;
      globalThis.__zipDocumentLoaded = true;
      try {
        if (doc) doc.__zipReadyState = 'interactive';
      } catch (error) {}
      if (typeof globalThis.__zipPrimeFrames === 'function') {
        try { globalThis.__zipPrimeFrames(doc); } catch (error) {}
      }
      dispatch(doc, 'readystatechange', false);
      dispatch(doc, 'DOMContentLoaded', true);
      Promise.resolve().then(function () {
        try {
          if (doc) doc.__zipReadyState = 'complete';
        } catch (error) {}
        dispatch(doc, 'readystatechange', false);
        if (typeof globalThis.__zipSmilScheduleTicker === 'function') {
          try { globalThis.__zipSmilScheduleTicker(); } catch (error) {}
        }
        var loadEvent;
        try { loadEvent = new Event('load'); } catch (error) { loadEvent = { type: 'load' }; }
        for (var index = 0; index < state.loadHandlers.length; index += 1) {
          try {
            state.loadHandlers[index].call(globalThis, loadEvent);
          } catch (error) {}
        }
        var onload = globalThis.onload;
        if (typeof onload === 'function') {
          try {
            if (typeof globalThis.__zipInvokeEventHandler === 'function') {
              globalThis.__zipInvokeEventHandler(onload, globalThis, loadEvent);
            } else {
              onload.call(globalThis, loadEvent);
            }
          } catch (error) {}
        }
        dispatch(globalThis, 'pageshow', true);
        try {
          if (doc && doc.documentElement) {
            dispatch(doc.documentElement, 'TestRendered', false);
          }
        } catch (error) {}
        dispatch(globalThis, 'TestRendered', false);
        dispatch(doc, 'TestRendered', false);
      });
    },

    waiting: function () {
      var doc = globalThis.document;
      if (!doc) return '0';
      var root = doc.documentElement;
      if (!root || !root.classList) return '0';
      try {
        return root.classList.contains('reftest-wait') ? '1' : '0';
      } catch (error) {
        return '0';
      }
    },

    tick: function () {
      state.time += __FRAME_MILLIS__;
      var ran = false;
      for (var guard = 0; guard < 1000; guard += 1) {
        var best = -1;
        for (var index = 0; index < state.timers.length; index += 1) {
          var candidate = state.timers[index];
          if (candidate.due > state.time) continue;
          if (best === -1 || candidate.due < state.timers[best].due ||
              (candidate.due === state.timers[best].due &&
               candidate.seq < state.timers[best].seq)) {
            best = index;
          }
        }
        if (best === -1) break;
        var timer = state.timers[best];
        if (timer.repeat) {
          timer.due = state.time + Math.max(1, timer.delay);
          timer.seq = state.sequence++;
        } else {
          state.timers.splice(best, 1);
        }
        ran = true;
        try {
          timer.callback();
        } catch (error) {}
      }
      var frames = state.frames;
      state.frames = [];
      if (frames.length > 0) {
        ran = true;
        for (var frame = 0; frame < frames.length; frame += 1) {
          try {
            frames[frame].callback(state.time);
          } catch (error) {}
        }
      }
      return ran ? '1' : '0';
    }
  };
})();
"#;

/// Stops a page script that runs longer than [`SCRIPT_TIME_LIMIT`].
struct Watchdog {
    /// Sends the end signal to the watchdog thread.
    done: Option<Sender<()>>,
    /// Whether the watchdog stopped the script.
    expired: Arc<AtomicBool>,
    /// The thread that waits for the limit and calls the abort handle.
    handle: Option<JoinHandle<()>>,
}

impl Watchdog {
    /// Starts a watchdog for one open realm.
    fn start(abort: ScriptAbort) -> Self {
        let (done, receiver) = channel::<()>();
        let expired = Arc::new(AtomicBool::new(false));
        let fired = Arc::clone(&expired);
        let handle = thread::spawn(move || {
            if receiver.recv_timeout(SCRIPT_TIME_LIMIT).is_err() {
                fired.store(true, Ordering::Relaxed);
                abort.terminate();
            }
        });
        Self {
            done: Some(done),
            expired,
            handle: Some(handle),
        }
    }

    /// Reports whether the watchdog stopped the script.
    fn expired(&self) -> bool {
        self.expired.load(Ordering::Relaxed)
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        if let Some(done) = self.done.take() {
            let _ = done.send(());
        }
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

/// Renders a page after running its scripts, or returns `None` when a script
/// cannot finish and the page keeps the `script` skip.
pub(crate) fn render(
    suite: &Path,
    page_path: &str,
    html: &str,
    viewport: ViewportSize,
    font: Option<&[u8]>,
) -> Option<RgbaImage> {
    let url = format!("http://web-platform.test/{page_path}");
    let mut page = Page::from_html_at_url("", viewport, &url).ok()?;
    if let Some(data) = font {
        page.set_default_font(data);
    }
    let resource_suite = suite.to_path_buf();
    let resource_page = page_path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        super::resources::load_resource(&resource_suite, &resource_page, url)
    })));
    let script_suite = suite.to_path_buf();
    page.set_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        load_script(&script_suite, request)
    })));
    let mut realm = page.open_script_realm().ok()?;
    let watchdog = Watchdog::start(realm.abort_handle());
    let prelude = PRELUDE.replace("__FRAME_MILLIS__", &FRAME_MILLIS.to_string());
    if realm.eval(&prelude).is_err() || watchdog.expired() {
        return None;
    }
    realm.parse_html(html);
    if watchdog.expired() {
        return None;
    }
    if realm.eval("__zipReftest.load();").is_err() || watchdog.expired() {
        return None;
    }
    let waiting = |realm: &mut ScriptRealm<'_>| -> Option<bool> {
        let value = realm.eval("__zipReftest.waiting();").ok()?.completion?;
        Some(value == "1")
    };
    let mut wait = waiting(&mut realm)?;
    if wait {
        let mut idle = 0usize;
        for _ in 0..MAX_FRAMES {
            let _ = realm.pump();
            let ticked = realm
                .eval("__zipReftest.tick();")
                .ok()
                .and_then(|evaluation| evaluation.completion)
                .unwrap_or_else(|| "0".to_owned());
            if watchdog.expired() {
                return None;
            }
            if !waiting(&mut realm)? {
                wait = false;
                break;
            }
            if ticked == "1" {
                idle = 0;
            } else {
                idle += 1;
                if idle >= 4 {
                    break;
                }
            }
        }
        if wait {
            return None;
        }
    } else {
        for _ in 0..SETTLE_FRAMES {
            let _ = realm.pump();
            if realm.eval("__zipReftest.tick();").is_err() || watchdog.expired() {
                return None;
            }
        }
    }
    if realm.eval("0;").is_err() || watchdog.expired() {
        return None;
    }
    drop(watchdog);
    drop(realm);
    page.render()
}

/// Reads one external script source from the suite checkout.
///
/// The URL resolves against the page URL of the suite origin; the path under
/// the suite root names the file. A `data:` URL, a remote origin, a path that
/// leaves the suite or a missing file returns `None`, so the page continues
/// as a browser does when a script fails to load.
fn load_script(suite: &Path, request: &ScriptRequest) -> Option<ScriptSource> {
    let url = request.url.as_str();
    let rest = match url.split_once("://") {
        Some((_, rest)) => rest.split_once('/').map_or(rest, |(_, path)| path),
        None => return None,
    };
    let without = rest.split(['?', '#']).next().unwrap_or(rest);
    let decoded = percent_decode(without);
    let mut relative = PathBuf::new();
    for segment in decoded.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => return None,
            name => relative.push(name),
        }
    }
    if relative.as_os_str().is_empty() {
        return None;
    }
    let path = suite.join(&relative);
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    let extension = relative.extension().and_then(|value| value.to_str());
    let content_type = match extension {
        Some(extension)
            if extension.eq_ignore_ascii_case("js") || extension.eq_ignore_ascii_case("mjs") =>
        {
            "text/javascript"
        }
        _ => "text/plain",
    };
    Some(ScriptSource {
        text,
        content_type: Some(content_type.to_owned()),
        nosniff: false,
        referrer_policy: None,
        url: url.to_owned(),
        csp: None,
    })
}

/// Decodes `%XX` escapes in a URL path.
fn percent_decode(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let high = (bytes[index + 1] as char).to_digit(16);
            let low = (bytes[index + 2] as char).to_digit(16);
            if let (Some(high), Some(low)) = (high, low) {
                decoded.push((high * 16 + low) as u8);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}
