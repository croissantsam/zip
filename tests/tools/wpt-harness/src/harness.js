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
//! `step` until it returns
//! `"0"`, and finally `report` and `error`. `report` returns one comma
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

  globalThis.__zipHarness = {
    start: function (testPath) {
      globalThis.location = {
        href: 'http://127.0.0.1/' + testPath,
        pathname: '/' + testPath,
        search: '',
        hash: '',
        protocol: 'http:',
        host: '127.0.0.1',
        origin: 'http://127.0.0.1'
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

    error: function () {
      return state.firstFailure || '';
    }
  };
})();
