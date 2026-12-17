//! `window.history` and the `popstate` queue.
//!
//! The feature-module contract is in [`super`]. The entries belong to the host,
//! because a traversal moves the page: [`super::window::WindowHost`] serves the
//! reads and the writes, and this module gives them a JavaScript face.
//!
//! The entry list stays in JavaScript as well, with one slot per entry, so
//! `history.length` and `history.state` follow the moves a page makes in its own
//! realm. The host keeps the same list, and `go` tells it the delta.
//!
//! A `popstate` never runs inside the call that caused it: `go`, `back` and
//! `forward` note the move and the event runs as a task, as the HTML standard
//! says. A host that traverses the history itself calls
//! [`DISPATCH`][self] through the global `__zipDispatchPopState`, which takes the
//! serialized state of the entry.

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use crate::window::{throw_window_error, with_host};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The JavaScript side of the history, installed once per realm.
///
/// The state crosses the host boundary as JSON text, so a value survives the
/// round trip. A text that does not parse comes back as the string itself.
const HISTORY: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipHistoryInstalled === true) {
    return;
  }
  globalThis.__zipHistoryInstalled = true;

  function parseState(text) {
    if (typeof text !== 'string' || text.length === 0) {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      return text;
    }
  }

  function serializeState(state) {
    if (state === undefined) {
      return '';
    }
    try {
      return JSON.stringify(state);
    } catch (error) {
      throw new DOMException('the state could not be cloned', 'DataCloneError');
    }
  }

  // One slot per entry. The count and the current state come from the host, so
  // a page that the engine already navigated starts with its real history.
  var entries = [];
  var urls = [];
  var current = 0;
  var length = Number(globalThis.__zipHistoryLength());
  if (!(length >= 1)) {
    length = 1;
  }
  var initialURL = typeof globalThis.location === 'object' && globalThis.location !== null &&
    typeof globalThis.location.href === 'string' && globalThis.location.href !== ''
    ? globalThis.location.href
    : (typeof globalThis.document === 'object' && globalThis.document !== null &&
       typeof globalThis.document.URL === 'string' && globalThis.document.URL !== ''
       ? globalThis.document.URL : 'about:blank');
  for (var slot = 0; slot < length; slot++) {
    entries.push(null);
    urls.push(initialURL);
  }
  current = length - 1;
  entries[current] = parseState(globalThis.__zipHistoryState());

  function currentURL() {
    var location = globalThis.location;
    if (location && typeof location.href === 'string' && location.href !== '') {
      return location.href;
    }
    var doc = globalThis.document;
    if (doc && typeof doc.URL === 'string' && doc.URL !== '') {
      return doc.URL;
    }
    return 'about:blank';
  }

  function resolveURL(value) {
    var base = currentURL();
    if (value === undefined || value === null || value === '') {
      return base;
    }
    try {
      return new URL(String(value), base).href;
    } catch (error) {
      return base;
    }
  }

  var history = {};
  var scrollRestoration = 'auto';

  function jointLength() {
    var topWindow = globalThis;
    try {
      if (globalThis.top && globalThis.top !== globalThis) {
        topWindow = globalThis.top;
      }
    } catch (error) {}
    var total = entries.length;
    try {
      var topNavigation = topWindow.navigation;
      if (topNavigation && typeof topNavigation.entries === 'function') {
        total = topNavigation.entries().length;
      }
    } catch (error) {}
    function addFrames(view, depth) {
      if (depth > 8) return;
      var doc = null;
      try { doc = view.document; } catch (error) { return; }
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      var frames = null;
      try { frames = doc.querySelectorAll('iframe,frame'); } catch (error) { return; }
      for (var index = 0; index < frames.length; index++) {
        var child = null;
        try { child = frames[index].contentWindow; } catch (error) { child = null; }
        if (!child) continue;
        try {
          var nav = child.navigation;
          if (nav && typeof nav.entries === 'function') {
            var count = nav.entries().length;
            if (count > 1) {
              total += count - 1;
            } else if (count === 1) {
              try {
                var activation = nav.activation;
                if (activation && activation.navigationType === 'push') total += 1;
              } catch (error) {}
            }
          }
        } catch (error) {}
        addFrames(child, depth + 1);
      }
    }
    addFrames(topWindow, 0);
    return total;
  }

  Object.defineProperty(history, 'length', {
    get: function () { return jointLength(); },
    configurable: true,
    enumerable: true
  });

  Object.defineProperty(history, 'state', {
    get: function () { return entries[current]; },
    configurable: true,
    enumerable: true
  });

  Object.defineProperty(history, 'scrollRestoration', {
    get: function () { return scrollRestoration; },
    set: function (value) {
      var text = String(value);
      if (text === 'auto' || text === 'manual') {
        scrollRestoration = text;
      }
    },
    configurable: true,
    enumerable: true
  });

  // `pushState(state, unused, url)`: the second argument is part of the
  // standard and stays unused. The host resolves the URL and checks its origin
  // before the entry list moves.
  function pushState(state, unused) {
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'pushState' on 'History': 2 arguments required, but only " +
        arguments.length + ' present.'
      );
    }
    var text = serializeState(state);
    var url = arguments.length > 2 && arguments[2] !== undefined && arguments[2] !== null
      ? String(arguments[2])
      : '';
    var stored = parseState(text);
    if (notifyNavigation(url, stored, 'push') === false) {
      return;
    }
    globalThis.__zipHistoryPush(text, url);
    var target = resolveURL(url);
    entries.splice(current + 1);
    entries.push(stored);
    urls.splice(current + 1);
    urls.push(target);
    current = entries.length - 1;
    try {
      if (globalThis.top && globalThis.top !== globalThis &&
          typeof globalThis.top.__zipNavigationPruneForward === 'function') {
        globalThis.top.__zipNavigationPruneForward();
      }
    } catch (error) {}
  }

  var replaceStateDepth = 0;

  function replaceState(state, unused) {
    if (replaceStateDepth > 0) {
      throw new DOMException('Infinite recursion in replaceState', 'SecurityError');
    }
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'replaceState' on 'History': 2 arguments required, but only " +
        arguments.length + ' present.'
      );
    }
    var text = serializeState(state);
    var url = arguments.length > 2 && arguments[2] !== undefined && arguments[2] !== null
      ? String(arguments[2])
      : '';
    var stored = parseState(text);
    replaceStateDepth += 1;
    try {
      if (notifyNavigation(url, stored, 'replace') === false) {
        return;
      }
      globalThis.__zipHistoryReplace(text, url);
      entries[current] = stored;
      urls[current] = resolveURL(url);
    } finally {
      replaceStateDepth -= 1;
    }
  }

  function notifyNavigation(url, state, type) {
    if (typeof globalThis.__zipNavigationHistoryChange !== 'function') return true;
    var target = resolveURL(url);
    return globalThis.__zipNavigationHistoryChange(target, state, type) !== false;
  }

  function go() {
    var delta = arguments.length > 0 ? Number(arguments[0]) : 0;
    if (delta !== delta) {
      delta = 0;
    }
    delta = delta < 0 ? Math.ceil(delta) : Math.floor(delta);
    if (delta !== 0 && globalThis.frameElement &&
        typeof globalThis.__zipFrameHistoryGo === 'function' &&
        globalThis.__zipFrameHistoryGo(delta) === true) {
      return;
    }
    if (delta === 0) {
      if (typeof globalThis.__zipNavigationHistoryReload === 'function') {
        globalThis.__zipNavigationHistoryReload();
      } else {
        globalThis.__zipHistoryGo(0);
      }
      return;
    }
    var target = current + delta;
    if (target < 0 || target >= entries.length) {
      return;
    }
    current = target;
    globalThis.__zipHistoryGo(delta);
    if (typeof globalThis.__zipNavigationHistoryTraverse === 'function') {
      var targetIndex = current;
      var targetUrl = urls[current] === undefined ? currentURL() : urls[current];
      var targetState = entries[current];
      var notify = function () {
        globalThis.__zipNavigationHistoryTraverse(targetIndex, targetUrl, targetState);
      };
      if (typeof setTimeout === 'function') {
        setTimeout(notify, 0);
      } else {
        notify();
      }
    }
    globalThis.__zipDispatchPopState(
      entries[current] === null ? '' : JSON.stringify(entries[current]));
  }

  globalThis.__zipHistorySync = function (url, state, type) {
    var text = serializeState(state);
    var target = resolveURL(url);
    if (type === 'replace') {
      globalThis.__zipHistoryReplace(text, url);
      entries[current] = state === undefined ? null : state;
      urls[current] = target;
      return;
    }
    globalThis.__zipHistoryPush(text, url);
    entries.splice(current + 1);
    entries.push(state === undefined ? null : state);
    urls.splice(current + 1);
    urls.push(target);
    current = entries.length - 1;
  };

  globalThis.__zipHistorySetIndex = function (index) {
    if (index >= 0 && index < entries.length) {
      current = index;
    }
  };

  globalThis.__zipHistoryReset = function (length) {
    var count = Number(length);
    if (!(count >= 1)) count = 1;
    entries.length = 0;
    urls.length = 0;
    var base = currentURL();
    for (var slot = 0; slot < count; slot++) {
      entries.push(null);
      urls.push(base);
    }
    current = count - 1;
  };

  globalThis.__zipHistoryRestore = function (list, states, index) {
    if (!Array.isArray(list) || list.length === 0) return;
    entries.length = 0;
    urls.length = 0;
    for (var slot = 0; slot < list.length; slot++) {
      entries.push(states && states[slot] !== undefined ? states[slot] : null);
      urls.push(String(list[slot]));
    }
    var at = Number(index);
    current = at >= 0 && at < entries.length ? at : entries.length - 1;
  };

  globalThis.__zipHistoryCurrentStateText = function () {
    if (current < 0 || current >= entries.length || entries[current] === null ||
        entries[current] === undefined) {
      return '';
    }
    try {
      return JSON.stringify(entries[current]);
    } catch (error) {
      return '';
    }
  };

  Object.defineProperty(pushState, 'length', { value: 2, configurable: true });
  Object.defineProperty(replaceState, 'length', { value: 2, configurable: true });
  Object.defineProperty(history, 'pushState', {
    value: pushState, writable: true, configurable: true, enumerable: true
  });
  Object.defineProperty(history, 'replaceState', {
    value: replaceState, writable: true, configurable: true, enumerable: true
  });
  Object.defineProperty(history, 'go', {
    value: go, writable: true, configurable: true, enumerable: true
  });
  Object.defineProperty(history, 'back', {
    value: function back() { go.call(history, -1); },
    writable: true, configurable: true, enumerable: true
  });
  Object.defineProperty(history, 'forward', {
    value: function forward() { go.call(history, 1); },
    writable: true, configurable: true, enumerable: true
  });

  // The event of a traversal, as a task, so a page that sets `onpopstate` after
  // the call still sees it. A host with no timers fires it at once.
  function firePopState(text) {
    var state = parseState(text);
    var event;
    if (typeof globalThis.__zipTrustedPopState === 'function') {
      event = globalThis.__zipTrustedPopState(state, globalThis);
    } else {
      event = new PopStateEvent('popstate', { state: state });
    }
    globalThis.dispatchEvent(event);
  }
  globalThis.__zipDispatchPopState = function (text) {
    if (typeof setTimeout === 'function') {
      setTimeout(function () { firePopState(text); }, 0);
    } else {
      firePopState(text);
    }
  };
  globalThis.__zipDispatchPopStateSync = firePopState;

  Object.defineProperty(globalThis, 'history', {
    value: history, writable: false, configurable: true
  });
})();
"#;

/// Installs the history host functions and the `history` object.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipHistoryLength", history_length);
    set_function(scope, global, "__zipHistoryState", history_state);
    set_function(scope, global, "__zipHistoryPush", push_state);
    set_function(scope, global, "__zipHistoryReplace", replace_state);
    set_function(scope, global, "__zipHistoryGo", go_history);
    let source =
        string(scope, HISTORY).ok_or_else(|| error("cannot allocate the history bindings"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the history bindings"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the history bindings"))?;
    Ok(())
}

/// Runs `__zipHistoryLength`.
fn history_length(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let length = with_host(|host| host.history_length(), 0);
    return_value.set(v8::Number::new(scope, length as f64).into());
}

/// Runs `__zipHistoryState`: the serialized state of the current entry.
fn history_state(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let state = with_host(|host| host.history_state(), None).unwrap_or_default();
    if let Some(text) = string(scope, &state) {
        return_value.set(text.into());
    }
}

/// Runs `__zipHistoryPush`: adds one entry, with its state and its URL.
fn push_state(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let state = optional_text(&arguments, scope, 0);
    let url = optional_text(&arguments, scope, 1);
    let outcome = with_host(
        |host| host.push_state(state.as_deref(), url.as_deref()),
        Err(crate::window::WindowError::Unsupported),
    );
    if let Err(error) = outcome {
        throw_window_error(scope, error);
    }
}

/// Runs `__zipHistoryReplace`: replaces the current entry.
fn replace_state(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let state = optional_text(&arguments, scope, 0);
    let url = optional_text(&arguments, scope, 1);
    let outcome = with_host(
        |host| host.replace_state(state.as_deref(), url.as_deref()),
        Err(crate::window::WindowError::Unsupported),
    );
    if let Err(error) = outcome {
        throw_window_error(scope, error);
    }
}

/// Runs `__zipHistoryGo`: moves the session history by a delta.
fn go_history(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let delta = arguments.get(0).number_value(scope).unwrap_or(0.0);
    let delta = if delta < 0.0 {
        delta.ceil() as i64
    } else {
        delta.floor() as i64
    };
    with_host(|host| host.go_history(delta), false);
}

/// Reads one argument as text, and treats an empty string as absent.
fn optional_text(
    arguments: &FunctionCallbackArguments<'_>,
    scope: &PinScope<'_, '_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index);
    if value.is_null_or_undefined() {
        return None;
    }
    let text = value.to_rust_string_lossy(scope);
    if text.is_empty() { None } else { Some(text) }
}
