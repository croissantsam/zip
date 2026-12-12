//! JavaScript prelude for one WPT test file.
//!
//! `zip_engine::Page::run_script` gives a page one fresh V8 realm with a small
//! `document` global. The prelude adds the window globals that `testharness.js`
//! needs to load, installs a result collector, evaluates every script of the
//! test document in that realm, drains the timers the tests queued, and returns
//! one comma separated report:
//!
//! `harness,total,passed,failed,timeouts,notrun,script_errors,harness_status`
//!
//! Timers run shortest delay first, so a test step runs before the harness
//! timeout. Promise jobs are not drained: a `promise_test` stays pending and is
//! reported as a timeout until the engine runs microtasks.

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
  globalThis.postMessage = function () {};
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

  function evaluate(source, label) {
    try {
      (0, eval)(source);
    } catch (error) {
      state.scriptErrors.push(label + ': ' + String(error));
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

  globalThis.__zipRun = function (testPath, testharness, sources) {
    globalThis.location = {
      href: 'http://127.0.0.1/' + testPath,
      pathname: '/' + testPath,
      search: '',
      hash: '',
      protocol: 'http:',
      host: '127.0.0.1',
      origin: 'http://127.0.0.1'
    };

    evaluate(testharness, 'testharness');
    state.harnessLoaded =
      typeof globalThis.add_result_callback === 'function' &&
      typeof globalThis.add_test_state_callback === 'function' &&
      typeof globalThis.test === 'function';

    if (state.harnessLoaded) {
      evaluate("setup({output: false, message_events: []});", 'setup');
      globalThis.add_test_state_callback(function (test) {
        if (test && typeof test.index === 'number' && !(test.index in state.seen)) {
          state.seen[test.index] = true;
          state.total += 1;
        }
      });
      if (typeof globalThis.add_completion_callback === 'function') {
        globalThis.add_completion_callback(function (_tests, status) {
          if (status && typeof status.status === 'number') {
            state.harnessStatus = status.status;
          }
        });
      }
      globalThis.add_result_callback(function (test) {
        state.results += 1;
        switch (test.status) {
          case 0:
          case 4:
            state.passed += 1;
            break;
          case 1:
            state.failed += 1;
            break;
          case 2:
            state.timeouts += 1;
            break;
          default:
            state.notrun += 1;
            break;
        }
      });
    }

    for (var index = 0; index < sources.length; index += 1) {
      evaluate(sources[index], 'script ' + (index + 1));
    }

    for (var handler = 0; handler < state.loadHandlers.length; handler += 1) {
      try {
        state.loadHandlers[handler]();
      } catch (error) {
        state.scriptErrors.push('load: ' + String(error));
      }
    }

    var guard = 0;
    while (state.timers.length > 0 && guard < 100000) {
      state.timers.sort(function (left, right) {
        return left.delay - right.delay || left.seq - right.seq;
      });
      var timer = state.timers.shift();
      guard += 1;
      try {
        timer.callback();
      } catch (error) {
        state.scriptErrors.push('timer: ' + String(error));
      }
    }

    return report();
  };
})();
