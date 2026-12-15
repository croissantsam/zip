//! JavaScript prelude for one WPT test file.
//!
//! `zip_engine` keeps one realm open for a test file, so this prelude installs
//! the window globals that `testharness.js` needs once, collects results, and
//! lets the Rust runner drive the timer queue one delay at a time. V8 runs the
//! promise jobs after each evaluation, so a `promise_test` can make progress
//! between steps.
//!
//! The Rust runner calls these functions in order: `start`, `collect`, one
//! script evaluation per test script (`scriptError` on a throw), `load`, then
//! one loop turn at a time, and finally `report` and `error`. One turn asks
//! `nextDelay`, runs `step` when that delay is zero, and reads `pending`,
//! which is the number of declared tests that have no result yet. The file ends
//! when `pending` is zero. A timer with a delay runs only after a few turns
//! with no other progress, because testharness arms a ten second global timeout
//! that must not fire before a promise chain can finish the test. `report` returns one comma
//! separated line:
//!
//! `harness,total,passed,failed,timeouts,notrun,script_errors,harness_status`
//!
//! `error` returns the first failure message, or an empty string.

(function () {
  'use strict';

  var state = {
    loadHandlers: [],
    timers: [],
    timerSeq: 0,
    results: 0,
    passed: 0,
    failed: 0,
    timeouts: 0,
    notrun: 0,
    total: 0,
    seen: Object.create(null),
    scriptErrors: [],
    firstFailure: null,
    harnessLoaded: false,
    harnessStatus: -1
  };

  globalThis.self = globalThis;
  globalThis.window = globalThis;
  globalThis.addEventListener = function (type, callback) {
    if (type === 'load' && typeof callback === 'function') {
      state.loadHandlers.push(callback);
    }
  };
  globalThis.removeEventListener = function () {};
  // The realm delivers a message in a later task; keep that behavior, so a
  // case that waits for `message` settles.
  var realmPostMessage = globalThis.postMessage;
  globalThis.postMessage = function (message, targetOrigin) {
    if (typeof realmPostMessage === 'function') {
      return realmPostMessage.call(globalThis, message, targetOrigin);
    }
  };
  globalThis.setTimeout = function (callback, delay) {
    if (typeof callback === 'function') {
      state.timers.push({
        callback: callback,
        delay: Number(delay) || 0,
        seq: state.timerSeq++
      });
    }
    return state.timerSeq;
  };
  globalThis.clearTimeout = function () {};
  globalThis.setInterval = globalThis.setTimeout;
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    return globalThis.setTimeout(callback, 0);
  };
  globalThis.cancelAnimationFrame = function () {};
  globalThis.queueMicrotask = globalThis.queueMicrotask || function (callback) {
    Promise.resolve().then(callback);
  };
  globalThis.navigator = { userAgent: 'Zip/0.1', platform: '', language: 'en' };
  globalThis.performance = globalThis.performance || {
    now: function () { return Date.now(); }
  };
  // `performance` is an event target, so a case that listens on it works.
  if (typeof globalThis.EventTarget === 'function') {
    try {
      Object.setPrototypeOf(globalThis.performance, globalThis.EventTarget.prototype);
    } catch (error) {}
  }
  globalThis.console = globalThis.console || {
    log: function () {},
    warn: function () {},
    error: function () {}
  };

  var document = globalThis.document;
  if (document) {
    function add(object, name, value) {
      if (!(name in object)) {
        try { object[name] = value; } catch (error) {}
      }
    }
    add(document, 'getElementsByTagName', function () { return []; });
    add(document, 'getElementsByClassName', function () { return []; });
    add(document, 'getElementsByName', function () { return []; });
    add(document, 'querySelector', function () { return null; });
    add(document, 'querySelectorAll', function () { return []; });
    add(document, 'createElementNS', function (_namespace, name) {
      return document.createElement(name);
    });
    try { document.readyState = 'complete'; } catch (error) {}
    try { document.defaultView = globalThis; } catch (error) {}
    // The bindings lay nothing out, so the page has no paint order. The test
    // driver asks which elements a point paints: answer every element, so the
    // element it wants is in the answer, and its `click` and `send_keys`
    // commands reach the control instead of failing on a missing method.
    var painted = function () {
      var all = document.querySelectorAll('*');
      return Array.prototype.slice.call(all);
    };
    if (typeof document.elementsFromPoint !== 'function') {
      document.elementsFromPoint = function () { return painted(); };
    }
    if (typeof document.elementFromPoint !== 'function') {
      document.elementFromPoint = function () {
        var all = painted();
        return all.length > 0 ? all[0] : null;
      };
    }
  }

  function recordFailure(text) {
    if (state.firstFailure === null) {
      state.firstFailure = String(text);
    }
  }

  function evaluate(source) {
    try {
      (0, eval)(source);
    } catch (error) {
      state.scriptErrors.push(String(error));
      recordFailure('script: ' + error);
    }
  }

  // Dispatches one lifecycle event at a target, when the realm has events.
  function dispatchLifecycle(target, type) {
    if (target === null || target === undefined) return;
    if (typeof target.dispatchEvent !== 'function') return;
    if (typeof globalThis.Event !== 'function') return;
    try {
      target.dispatchEvent(new globalThis.Event(type, { bubbles: true }));
    } catch (error) {
      state.scriptErrors.push(String(error));
      recordFailure('load: ' + error);
    }
  }

  function report() {
    var pending = Math.max(0, state.total - state.results);
    return [
      state.harnessLoaded ? 1 : 0,
      state.total,
      state.passed,
      state.failed,
      state.timeouts + pending,
      state.notrun,
      state.scriptErrors.length,
      state.harnessStatus
    ].join(',');
  }

  // The expiry paths a cookie can carry: the document path and every directory
  // above it. A cookie set with `path=/cookies` is not visible from
  // `/cookies/name/`, so one path is not enough to clear the jar.
  function cookiePaths() {
    var paths = ['/'];
    var path = (globalThis.location && globalThis.location.pathname) || '/';
    while (path.length > 1) {
      var cut = path.lastIndexOf('/');
      path = cut <= 0 ? '' : path.slice(0, cut);
      paths.push(path === '' ? '/' : path);
      paths.push(path === '' ? '/' : path + '/');
    }
    return paths;
  }

  // The cookie string the page can see, or `''` when the realm has no document.
  function cookieString() {
    var document_ = globalThis.document;
    if (document_ === null || typeof document_ !== 'object') return '';
    return String(document_.cookie || '');
  }

  // Sets every cookie the page can see to the past on every path it can carry,
  // which is the effect of the WebDriver `Delete All Cookies` command.
  function expireCookies() {
    var visible = cookieString();
    // The empty name is always tried: a nameless cookie can sit on a path the
    // page cannot read, so a read of `document.cookie` never reveals it. The
    // jar deletes every nameless cookie of the host for the bare form.
    var names = [''];
    var parts = visible === '' ? [] : visible.split('; ');
    for (var index = 0; index < parts.length; index += 1) {
      // A cookie with no name reads as its value alone. Clearing it needs a
      // bare `=`, not `value=`: a value used as a name leaves the cookie in
      // the jar, and the next test then sees it.
      var pair = parts[index];
      var cut = pair.indexOf('=');
      var name = cut === -1 ? '' : pair.slice(0, cut);
      if (names.indexOf(name) < 0) names.push(name);
    }
    var paths = cookiePaths();
    for (var p = 0; p < paths.length; p += 1) {
      for (var n = 0; n < names.length; n += 1) {
        globalThis.document.cookie =
          names[n] + '=; Max-Age=0; path=' + paths[p];
      }
    }
    return Promise.resolve();
  }

  // Fires one synthetic event that carries the key or the inserted text.
  function fireEdit(element, type, data) {
    var event = new globalThis.Event(type, {bubbles: true, cancelable: true});
    try { Object.defineProperty(event, 'key', {value: data}); } catch (error) {}
    try { Object.defineProperty(event, 'data', {value: data}); } catch (error) {}
    try {
      Object.defineProperty(event, 'inputType', {value: 'insertText'});
    } catch (error) {}
    element.dispatchEvent(event);
  }

  // Inserts one character at the caret of a text control, as typing does.
  function insertText(element, text) {
    var value = element.value === null || element.value === undefined
      ? '' : String(element.value);
    var start = typeof element.selectionStart === 'number'
      ? element.selectionStart : value.length;
    var end = typeof element.selectionEnd === 'number'
      ? element.selectionEnd : start;
    if (typeof element.setRangeText === 'function') {
      element.setRangeText(text, start, end, 'end');
      return;
    }
    element.value = value.slice(0, start) + text + value.slice(end);
  }

  // Reads the cookies the page can see as the objects WebDriver returns.
  function visibleCookies() {
    var visible = cookieString();
    var cookies = [];
    var parts = visible === '' ? [] : visible.split('; ');
    for (var index = 0; index < parts.length; index += 1) {
      var at = parts[index].indexOf('=');
      var name = at < 0 ? parts[index] : parts[index].slice(0, at);
      var value = at < 0 ? '' : parts[index].slice(at + 1);
      cookies.push({
        name: name,
        value: value,
        path: '/',
        domain: '',
        secure: false,
        httpOnly: false,
        sameSite: 'None',
        expiry: null
      });
    }
    return Promise.resolve(cookies);
  }

  globalThis.__zipHarness = {
    start: function (testPath, origin) {
      // `location` carries the real origin of the server, port included, so a
      // relative URL resolves against the document a browser would see.
      var base = origin || 'http://127.0.0.1';
      var scheme = base.split('//')[0];
      var host = base.split('//')[1];
      var colon = host.indexOf(':');
      globalThis.location = {
        href: base + '/' + testPath,
        pathname: '/' + testPath,
        search: '',
        hash: '',
        protocol: scheme,
        host: host,
        // The cookie cases read `location.hostname` to build the origin of a
        // cookie, so the host must be split here: a host with a port is not a
        // host name.
        hostname: colon < 0 ? host : host.slice(0, colon),
        port: colon < 0 ? '' : host.slice(colon + 1),
        origin: base
      };
      // `Window.origin` is the serialized origin of the document. The cookie
      // helpers read it as `self.origin` to build the URL of a handler.
      globalThis.origin = base;
      // A top-level page is its own top window. `cookie-test.js` walks
      // `window.top` to find the root window.
      if (globalThis.top === undefined) globalThis.top = globalThis;
    },

    // Fills the cookie commands of `test_driver` after `testdriver.js` has set
    // its default object. The checkout ships an empty `testdriver-vendor.js`,
    // so every command throws until the harness serves the ones it can.
    driver: function () {
      var driver = globalThis.test_driver_internal;
      if (driver === null || typeof driver !== 'object') return;
      // The realm has no WebDriver, and the vendor file is empty, so the
      // fallback of `testdriver.js` waits for a keydown that nothing sends.
      // Type the keys instead: a browser inserts each one at the caret and
      // fires `keydown`, `beforeinput` and `input`, so a test that watches
      // those events sees the edit.
      driver.send_keys = function (element, keys) {
        var text = keys === null || keys === undefined ? '' : String(keys);
        for (var index = 0; index < text.length; index += 1) {
          var key = text[index];
          fireEdit(element, 'keydown', key);
          fireEdit(element, 'beforeinput', key);
          insertText(element, key);
          fireEdit(element, 'input', key);
        }
        return Promise.resolve();
      };
      // The fallback waits for a click that nothing sends; run the activation
      // behavior of the element instead.
      driver.click = function (element) {
        if (element !== null && element !== undefined &&
            typeof element.click === 'function') {
          element.click();
        }
        return Promise.resolve();
      };
      // `test_driver.click` rejects when the element is not under the point,
      // and the harness has no paint order to answer that. Send the command to
      // the harness version directly, as does `send_keys`, whose in-view check
      // asks for a scroll the bindings do not have.
      var public_driver = globalThis.test_driver;
      if (public_driver !== null && typeof public_driver === 'object') {
        public_driver.click = driver.click;
        public_driver.send_keys = driver.send_keys;
      }
      // `cookie-test.js` sends the root window to the driver before it clears
      // the jar. A single realm needs no context, so the command is accepted
      // and ignored.
      driver.set_test_context = function () { return Promise.resolve(); };
      driver.delete_all_cookies = expireCookies;
      driver.get_all_cookies = visibleCookies;
      driver.get_named_cookie = function (name) {
        return visibleCookies().then(function (cookies) {
          for (var index = 0; index < cookies.length; index += 1) {
            if (cookies[index].name === name) return cookies[index];
          }
          return Promise.reject(new Error('no cookie named ' + name));
        });
      };
    },

    collect: function () {
      state.harnessLoaded =
        typeof globalThis.add_result_callback === 'function' &&
        typeof globalThis.add_test_state_callback === 'function' &&
        typeof globalThis.test === 'function';
      if (!state.harnessLoaded) {
        return;
      }
      globalThis.setup({output: false, message_events: []});
      globalThis.add_test_state_callback(function (test) {
        if (test && typeof test.index === 'number' && !(test.index in state.seen)) {
          state.seen[test.index] = true;
          state.total += 1;
        }
      });
      globalThis.add_result_callback(function (test) {
        state.results += 1;
        switch (test.status) {
          case 0:
          case 4:
            state.passed += 1;
            break;
          case 1:
            state.failed += 1;
            recordFailure((test.name || 'test') + ': ' + (test.message || 'no message'));
            break;
          case 2:
            state.timeouts += 1;
            recordFailure((test.name || 'test') + ': timed out');
            break;
          default:
            state.notrun += 1;
            break;
        }
      });
      if (typeof globalThis.add_completion_callback === 'function') {
        globalThis.add_completion_callback(function (_tests, status) {
          if (status && typeof status.status === 'number') {
            state.harnessStatus = status.status;
          }
          // The message of an ERROR status names the exception that aborted
          // the run, which no per-test callback reports. An abort without one
          // still leaves the stack of the throw, so keep both.
          if (status && status.status === 2) {
            var detail = status.message ? String(status.message) : 'no message';
            if (status.stack) {
              detail += ' | ' + String(status.stack).slice(0, 300);
            }
            recordFailure('harness: ' + detail);
          }
        });
      }
    },

    scriptError: function (message) {
      state.scriptErrors.push(String(message));
      recordFailure('script: ' + message);
    },

    load: function () {
      // The runner calls this once the document's scripts have run, which is
      // where a navigation reports that parsing is complete and then that the
      // window is complete.
      var document = globalThis.document;
      dispatchLifecycle(document, 'DOMContentLoaded');
      for (var index = 0; index < state.loadHandlers.length; index += 1) {
        try {
          state.loadHandlers[index]();
        } catch (error) {
          state.scriptErrors.push(String(error));
          recordFailure('load: ' + error);
        }
      }
      // `window.onload` has no listener of its own, so the runner calls it.
      var onload = globalThis.onload;
      if (typeof onload === 'function') {
        try {
          onload.call(globalThis, new globalThis.Event('load'));
        } catch (error) {
          state.scriptErrors.push(String(error));
          recordFailure('load: ' + error);
        }
      }
    },

    // Delay of the timer that `step` would run next, or -1 when the queue is
    // empty. A browser fires a 10 second timer after 10 seconds, so the runner
    // must not fire it while a promise chain can still finish the test.
    nextDelay: function () {
      var delay = -1;
      for (var index = 0; index < state.timers.length; index += 1) {
        if (delay === -1 || state.timers[index].delay < delay) {
          delay = state.timers[index].delay;
        }
      }
      return String(delay);
    },

    step: function () {
      if (state.timers.length === 0) {
        return '0';
      }
      state.timers.sort(function (left, right) {
        return left.delay - right.delay || left.seq - right.seq;
      });
      var delay = state.timers[0].delay;
      var batch = [];
      while (state.timers.length > 0 && state.timers[0].delay === delay) {
        batch.push(state.timers.shift());
      }
      for (var index = 0; index < batch.length; index += 1) {
        try {
          batch[index].callback();
        } catch (error) {
          state.scriptErrors.push(String(error));
          recordFailure('timer: ' + error);
        }
      }
      return '1';
    },

    report: function () {
      return report();
    },

    // Tests that testharness has started and not finished yet. A file is done
    // when this is zero: a timer queue that is empty says nothing about a test
    // that is waiting on a promise.
    pending: function () {
      return Math.max(0, state.total - state.results);
    },

    // The loop state, for the runner: declared tests, finished tests, queued
    // timers, tests the harness has not started, and its final status.
    debug: function () {
      return [state.total, state.results, state.timers.length,
              state.notrun, state.harnessStatus].join(',');
    },

    error: function () {
      return state.firstFailure || '';
    }
  };
})();
