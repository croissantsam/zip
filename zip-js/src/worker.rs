//! Dedicated web workers run in a second V8 context over the page isolate.
//!
//! A worker has its own global and its own classes, but shares the document
//! arena and the thread-local network of the page. The page creates one with
//! `new Worker(url)`: this module loads the script and its `importScripts`
//! through the worker script loader of the host, or the script loader when no
//! worker loader is set, installs the worker surface without the DOM, and
//! evaluates the script in the worker context. `self.postMessage` queues a message for the
//! page, and the page `Worker.postMessage` queues one for the worker; both
//! queues are delivered in a later turn of [`ScriptRealm::pump`](crate::ScriptRealm::pump).
//!
//! A worker timer delegates to the timer functions of the page realm, so the
//! compressed clock of a host sees it. The callback itself runs in the worker
//! context, as a worker task does, and a closed or terminated worker runs no
//! callback.
//!
//! Requests started by a worker are routed back to the worker context by the
//! network bridge of [`super::net`], so a `fetch` or an `XMLHttpRequest` inside
//! a worker settles in the worker realm.

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use v8::{
    Context, Function, FunctionCallbackArguments, Global, Integer, Local, PinScope, ReturnValue,
    Value,
};
use zip_net::{DataUrl, Url};

/// The minimal worker global, installed before the shared feature modules.
const PREAMBLE: &str = r#"
(function () {
  'use strict';
  if (globalThis.__zipWorkerRealm === true) {
    return;
  }
  globalThis.__zipWorkerRealm = true;
  globalThis.self = globalThis;
  if (typeof globalThis.console !== 'object' || globalThis.console === null) {
    globalThis.console = {
      log: function () {}, warn: function () {}, error: function () {}
    };
  }
  globalThis.navigator = { userAgent: 'Zip/0.1', platform: '', language: 'en' };
  globalThis.performance = { now: function () { return Date.now(); } };
  if (typeof globalThis.queueMicrotask !== 'function') {
    globalThis.queueMicrotask = function (callback) {
      Promise.resolve().then(callback);
    };
  }
  function DOMException(message, name) {
    if (!(this instanceof DOMException)) {
      return new DOMException(message, name);
    }
    var text = message === undefined ? '' : String(message);
    var error = new Error(text);
    Object.setPrototypeOf(error, DOMException.prototype);
    error.name = name === undefined ? 'Error' : String(name);
    return error;
  }
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException, writable: true, configurable: true
  });
  ['IndexSizeError', 'HierarchyRequestError', 'WrongDocumentError',
   'InvalidCharacterError', 'NoModificationAllowedError', 'NotFoundError',
   'NotSupportedError', 'InUseAttributeError', 'InvalidStateError',
   'SyntaxError', 'InvalidModificationError', 'NamespaceError',
   'InvalidAccessError', 'TypeMismatchError', 'SecurityError',
   'NetworkError', 'AbortError', 'URLMismatchError', 'QuotaExceededError',
   'TimeoutError', 'InvalidNodeTypeError', 'DataCloneError'].forEach(function (name, index) {
    Object.defineProperty(DOMException, name, {
      value: index + 1, writable: false, enumerable: true, configurable: false
    });
    Object.defineProperty(DOMException.prototype, name, {
      value: index + 1, writable: false, enumerable: true, configurable: false
    });
  });
  globalThis.DOMException = DOMException;
})();
"#;

/// The worker-only classes and methods, installed after the shared modules.
const SURFACE: &str = r#"
(function () {
  'use strict';
  function WorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  WorkerGlobalScope.prototype = Object.create(globalThis.EventTarget.prototype);
  Object.defineProperty(WorkerGlobalScope.prototype, 'constructor', {
    value: WorkerGlobalScope, writable: true, configurable: true
  });
  WorkerGlobalScope.prototype.postMessage = function () {
    throw new TypeError('Illegal invocation');
  };
  WorkerGlobalScope.prototype.close = function () {};
  function DedicatedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  DedicatedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(DedicatedWorkerGlobalScope.prototype, 'constructor', {
    value: DedicatedWorkerGlobalScope, writable: true, configurable: true
  });
  function SharedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  SharedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(SharedWorkerGlobalScope.prototype, 'constructor', {
    value: SharedWorkerGlobalScope, writable: true, configurable: true
  });
  globalThis.WorkerGlobalScope = WorkerGlobalScope;
  globalThis.DedicatedWorkerGlobalScope = DedicatedWorkerGlobalScope;
  globalThis.SharedWorkerGlobalScope = SharedWorkerGlobalScope;
  if (globalThis.__zipWorkerShared === true) {
    Object.setPrototypeOf(globalThis, SharedWorkerGlobalScope.prototype);
  } else {
    Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
  }

  var href = String(globalThis.__zipWorkerUrl || '');
  var workerOrigin = '';
  if (typeof globalThis.URL === 'function') {
    try {
      workerOrigin = String(new globalThis.URL(href).origin);
    } catch (error) {
      workerOrigin = '';
    }
  }
  Object.defineProperty(WorkerGlobalScope.prototype, 'origin', {
    get: function () { return workerOrigin; },
    enumerable: true, configurable: true
  });
  var locationObject;
  if (typeof globalThis.URL === 'function') {
    try {
      locationObject = new globalThis.URL(href);
    } catch (error) {
      locationObject = null;
    }
  }
  if (locationObject === undefined || locationObject === null) {
    locationObject = {
      href: href, origin: workerOrigin, protocol: 'http:', host: '', hostname: '',
      port: '', pathname: '/', search: '', hash: '',
      toString: function () { return this.href; }
    };
  }
  globalThis.location = locationObject;
  globalThis.__zipCSPWorkerDocument = {
    URL: href,
    baseURI: href,
    defaultView: globalThis,
    __zipCSPPolicies: [],
    dispatchEvent: function (event) { return globalThis.dispatchEvent(event); }
  };

  globalThis.importScripts = function importScripts() {
    for (var index = 0; index < arguments.length; index += 1) {
      var resolved = new globalThis.URL(String(arguments[index]), href).href;
      if (typeof globalThis.__zipMixedContentURL === 'function') {
        var mixedScript = globalThis.__zipMixedContentURL(resolved, 'script',
          globalThis.__zipCSPWorkerDocument);
        if (mixedScript === null) {
          throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
        }
        resolved = mixedScript;
      }
      var cspDocument = globalThis.__zipCSPWorkerDocument || globalThis.__zipCSPOwnerDocument;
      if (cspDocument && typeof globalThis.__zipCSPAllowFetch === 'function' &&
          globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', resolved, {}) === false) {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      var policy = typeof globalThis.__zipReferrerPolicy === 'string' &&
        globalThis.__zipReferrerPolicy !== ''
        ? globalThis.__zipReferrerPolicy : 'strict-origin-when-cross-origin';
      var text = globalThis.__zipWorkerLoadScript(resolved, href, policy);
      if (typeof text !== 'string') {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      (0, eval)(text);
    }
  };
  globalThis.__zipModuleImportContext = function () {
    var policy = typeof globalThis.__zipReferrerPolicy === 'string' &&
      globalThis.__zipReferrerPolicy !== ''
      ? globalThis.__zipReferrerPolicy : 'strict-origin-when-cross-origin';
    return [String(globalThis.__zipWorkerUrl || href), policy];
  };
  globalThis.__zipCSPAllowModule = function (url, kind) {
    var doc = globalThis.__zipCSPOwnerDocument || globalThis.__zipCSPWorkerDocument;
    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function') {
      var moduleKind = kind ? String(kind).toLowerCase() : 'javascript';
      var directive = 'worker-src';
      if (moduleKind === 'css') directive = 'style-src-elem';
      else if (moduleKind === 'json' || moduleKind === 'text') directive = 'connect-src';
      return globalThis.__zipCSPAllowFetch(doc, directive, url, {});
    }
    return true;
  };
  globalThis.postMessage = function postMessage(message, transfer) {
    globalThis.__zipWorkerPostMessage(message, transfer);
  };
  globalThis.close = function close() {
    globalThis.__zipWorkerClose();
  };
  globalThis.__zipWorkerOnMessage = function (data) {
    var event = new globalThis.MessageEvent('message', { data: data });
    if (globalThis.__zipWorkerShared === true &&
        globalThis.__zipWorkerSharedPort !== null) {
      var port = globalThis.__zipWorkerSharedPort;
      if (typeof port.dispatchEvent === 'function') {
        try {
          port.dispatchEvent(event);
        } catch (error) {}
      }
      if (typeof port.onmessage === 'function') {
        try {
          port.onmessage.call(port, event);
        } catch (error) {}
      }
      return;
    }
    globalThis.dispatchEvent(event);
    if (typeof globalThis.onmessage === 'function') {
      try { globalThis.onmessage.call(globalThis, event); } catch (error) {}
    }
  };
  if (globalThis.__zipWorkerShared === true) {
    globalThis.onconnect = null;
    var sharedPort = Object.create(
      typeof globalThis.EventTarget === 'function'
        ? globalThis.EventTarget.prototype : Object.prototype);
    sharedPort.onmessage = null;
    sharedPort.onmessageerror = null;
    sharedPort.postMessage = function postMessage(message, transfer) {
      globalThis.__zipWorkerPostMessage(message, transfer);
    };
    sharedPort.start = function start() {};
    sharedPort.close = function close() {
      globalThis.__zipWorkerClose();
    };
    globalThis.__zipWorkerSharedPort = sharedPort;
    globalThis.__zipSharedWorkerConnect = function () {
      var event = { type: 'connect', ports: [sharedPort] };
      if (typeof globalThis.onconnect === 'function') {
        try {
          globalThis.onconnect.call(globalThis, event);
        } catch (error) {}
      }
    };
  }
  globalThis.setTimeout = function (callback, delay) {
    return globalThis.__zipWorkerSetTimer(callback, Number(delay) || 0, false);
  };
  globalThis.setInterval = function (callback, delay) {
    return globalThis.__zipWorkerSetTimer(callback, Number(delay) || 0, true);
  };
  globalThis.clearTimeout = function (id) {
    globalThis.__zipWorkerClearTimer(Number(id));
  };
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    return globalThis.setTimeout(callback, 0);
  };
  globalThis.cancelAnimationFrame = function () {};

  // A worker has no document, so responseXML is not exposed there.
  if (typeof globalThis.XMLHttpRequest === 'function' &&
      globalThis.XMLHttpRequest.prototype !== null &&
      globalThis.XMLHttpRequest.prototype !== undefined) {
    try {
      delete globalThis.XMLHttpRequest.prototype.responseXML;
    } catch (error) {}
  }
})();
"#;

/// The page-side `Worker` class and the delivery hooks of one realm.
const PAGE: &str = r#"
(function () {
  'use strict';
  if (globalThis.__zipWorkerPageInstalled === true) {
    return;
  }
  globalThis.__zipWorkerPageInstalled = true;
  var workers = new Map();
  var timers = new Map();

  function pageUrl() {
    if (typeof document !== 'undefined' && typeof document.URL === 'string' &&
        document.URL !== '') {
      return document.URL;
    }
    if (typeof location !== 'undefined' && typeof location.href === 'string') {
      return location.href;
    }
    return '';
  }

  function resolveUrl(input) {
    var text = String(input);
    if (text.indexOf('blob:') === 0) return text;
    var base = pageUrl();
    if (typeof globalThis.URL === 'function') {
      try {
        return new globalThis.URL(text, base).href;
      } catch (error) {}
    }
    return text;
  }

  function blobSource(href) {
    if (href.indexOf('blob:') !== 0) return null;
    var blob = typeof globalThis.__zipObjectUrl === 'function'
      ? globalThis.__zipObjectUrl(href) : undefined;
    if (blob !== undefined && blob !== null &&
        typeof globalThis.Blob === 'function' &&
        typeof globalThis.Blob.__bytes === 'function') {
      try {
        var bytes = new Uint8Array(globalThis.Blob.__bytes(blob));
        return new globalThis.TextDecoder('utf-8').decode(bytes);
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  function createWorker(name, isNew, count, url, shared, options) {
    if (!isNew) {
      throw new TypeError("Failed to construct '" + name + "': use 'new'");
    }
    if (count < 1) {
      throw new TypeError(
        "Failed to construct '" + name + "': 1 argument required");
    }
    var href = resolveUrl(url);
    var source = blobSource(href);
    var page = typeof globalThis.__zipPolicyPageUrl === 'function'
      ? globalThis.__zipPolicyPageUrl(
          typeof document === 'undefined' ? null : document)
      : '';
    var policy = typeof globalThis.__zipReferrerPolicyOf === 'function'
      ? globalThis.__zipReferrerPolicyOf(
          typeof document === 'undefined' ? null : document)
      : 'strict-origin-when-cross-origin';
    var isModule = options !== null && typeof options === 'object' &&
      typeof options.type === 'string' &&
      options.type.toLowerCase() === 'module';
    var cspDocument = typeof document !== 'undefined' && document !== null
      ? document
      : (globalThis.__zipCSPWorkerDocument || null);
    if (typeof globalThis.__zipMixedContentURL === 'function') {
      var mixedWorker = globalThis.__zipMixedContentURL(href, 'worker', cspDocument);
      if (mixedWorker === null) {
        throw new TypeError("Failed to load worker script");
      }
      href = mixedWorker;
    }
    if (cspDocument !== null &&
        typeof globalThis.__zipCSPAllowFetch === 'function') {
      if (globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', href, {}) === false) {
        throw new TypeError("Failed to load worker script");
      }
      var importMatch = /[?&]import_url=([^&#]*)/.exec(href);
      if (importMatch) {
        var importTarget = null;
        try { importTarget = decodeURIComponent(importMatch[1]); }
        catch (error) { importTarget = null; }
        if (importTarget !== null &&
            typeof globalThis.__zipMixedContentURL === 'function') {
          var mixedImport = globalThis.__zipMixedContentURL(
            importTarget, 'script', cspDocument);
          if (mixedImport === null) {
            throw new TypeError("Failed to load worker script");
          }
          importTarget = mixedImport;
        }
        if (importTarget !== null &&
            globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', importTarget, {}) === false) {
          throw new TypeError("Failed to load worker script");
        }
        if (importTarget !== null && typeof globalThis.__zipFetchSync === 'function') {
          var current = importTarget;
          var allowed = false;
          for (var hops = 0; hops < 20; hops++) {
            var answer = globalThis.__zipFetchSync('GET', current, '', null,
              'manual', page, policy, '', 'same-origin', 'no-cors',
              false, false, page);
            if (!answer) break;
            var status = answer[1];
            if (status >= 300 && status <= 399) {
              var location = '';
              var rows = String(answer[3] || '').split('\n');
              for (var row = 0; row < rows.length; row++) {
                var parts = rows[row].split('\u0000');
                if (parts.length >= 2 && parts[0].toLowerCase() === 'location') {
                  location = parts[1];
                  break;
                }
              }
              if (!location) break;
              var next = new URL(location, current).href;
              if (globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', next, {}) === false) {
                break;
              }
              current = next;
              continue;
            }
            allowed = status >= 200 && status < 300;
            break;
          }
          if (!allowed) throw new TypeError("Failed to load worker script");
        }
      }
    }
    var workerSecure = typeof globalThis.__zipSecureContextOf === 'function'
      ? globalThis.__zipSecureContextOf(cspDocument) : true;
    var id = globalThis.__zipWorkerCreate(
      href, source, shared, page, policy, isModule, cspDocument, workerSecure);
    if (!(id > 0)) {
      throw new TypeError("Failed to load worker script");
    }
    return id;
  }

  function Worker(url, options) {
    var id = createWorker(
      'Worker', new.target, arguments.length, url, false, options);
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
    this.__zipOnError = null;
    workers.set(id, this);
  }

  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(Worker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(Worker.prototype, 'constructor', {
    value: Worker, writable: true, configurable: true
  });
  Worker.prototype.postMessage = function postMessage(message, transfer) {
    globalThis.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
  };
  Worker.prototype.terminate = function terminate() {
    globalThis.__zipWorkerTerminate(this.__zipWorkerId);
  };
  Object.defineProperty(Worker.prototype, 'onmessage', {
    get: function () { return this.__zipOnMessage; },
    set: function (value) {
      this.__zipOnMessage = typeof value === 'function' ? value : null;
    },
    configurable: true
  });
  Object.defineProperty(Worker.prototype, 'onerror', {
    get: function () { return this.__zipOnError; },
    set: function (value) {
      this.__zipOnError = typeof value === 'function' ? value : null;
    },
    configurable: true
  });
  Object.defineProperty(Worker.prototype, Symbol.toStringTag, {
    value: 'Worker', configurable: true
  });
  globalThis.Worker = Worker;

  function SharedWorkerPort(id) {
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
  }
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorkerPort.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorkerPort.prototype, 'constructor', {
    value: SharedWorkerPort, writable: true, configurable: true
  });
  SharedWorkerPort.prototype.postMessage = function postMessage(message, transfer) {
    globalThis.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
  };
  SharedWorkerPort.prototype.start = function start() {};
  SharedWorkerPort.prototype.close = function close() {};
  Object.defineProperty(SharedWorkerPort.prototype, 'onmessage', {
    get: function () { return this.__zipOnMessage; },
    set: function (value) {
      this.__zipOnMessage = typeof value === 'function' ? value : null;
    },
    configurable: true
  });
  Object.defineProperty(SharedWorkerPort.prototype, Symbol.toStringTag, {
    value: 'MessagePort', configurable: true
  });

  function SharedWorker(url, options) {
    var id = createWorker(
      'SharedWorker', new.target, arguments.length, url, true, options);
    this.__zipWorkerId = id;
    this.__zipPort = new SharedWorkerPort(id);
    this.port = this.__zipPort;
    workers.set(id, this);
  }
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorker.prototype, 'constructor', {
    value: SharedWorker, writable: true, configurable: true
  });
  Object.defineProperty(SharedWorker.prototype, Symbol.toStringTag, {
    value: 'SharedWorker', configurable: true
  });
  Object.defineProperty(globalThis, 'SharedWorker', {
    value: SharedWorker, writable: true, configurable: true
  });

  function workerTarget(worker) {
    return worker.__zipPort !== undefined ? worker.__zipPort : worker;
  }
  globalThis.__zipWorkerDeliver = function (id, data) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var target = workerTarget(worker);
    var event = new globalThis.MessageEvent('message', { data: data });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    if (typeof target.__zipOnMessage === 'function') {
      try {
        target.__zipOnMessage.call(target, event);
      } catch (error) {}
    }
  };
  globalThis.__zipWorkerDeliverError = function (id, message) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var target = workerTarget(worker);
    var event = new globalThis.ErrorEvent('error', {
      message: String(message), cancelable: true
    });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    if (target !== worker && typeof worker.dispatchEvent === 'function') {
      var workerEvent = new globalThis.ErrorEvent('error', {
        message: String(message), cancelable: true
      });
      try {
        worker.dispatchEvent(workerEvent);
      } catch (error) {}
      if (typeof worker.__zipOnError === 'function') {
        try {
          worker.__zipOnError.call(worker, workerEvent.message, '', 0, 0, null);
        } catch (error) {}
      }
    }
    if (typeof target.__zipOnError === 'function') {
      try {
        target.__zipOnError.call(target, event.message, '', 0, 0, null);
      } catch (error) {}
    }
  };
  globalThis.__zipWorkerPageSetTimer = function (workerId, token, delay, repeat) {
    var callback = function () {
      if (!repeat) timers.delete(token);
      if (typeof globalThis.__zipWorkerTimerFire === 'function') {
        globalThis.__zipWorkerTimerFire(token);
      }
    };
    var handle = repeat
      ? globalThis.setInterval(callback, delay)
      : globalThis.setTimeout(callback, delay);
    timers.set(token, { handle: handle, worker: workerId, repeat: repeat });
    return handle;
  };
  globalThis.__zipWorkerPageClearTimer = function (token) {
    var entry = timers.get(token);
    if (entry === undefined) return;
    timers.delete(token);
    if (entry.repeat && typeof globalThis.clearInterval === 'function') {
      globalThis.clearInterval(entry.handle);
    } else {
      globalThis.clearTimeout(entry.handle);
    }
  };
  globalThis.__zipWorkerClearTimers = function (workerId) {
    var tokens = [];
    timers.forEach(function (entry, token) {
      if (entry.worker === workerId) tokens.push(token);
    });
    for (var index = 0; index < tokens.length; index += 1) {
      var entry = timers.get(tokens[index]);
      timers.delete(tokens[index]);
      if (entry !== undefined) globalThis.clearTimeout(entry.handle);
    }
  };
})();
"#;

struct Timer {
    worker: u64,
    callback: Global<Function>,
    repeat: bool,
}

struct Worker {
    context: Global<Context>,
    page_context: Global<Context>,
    closed: bool,
    terminated: bool,
}

enum PageEvent {
    Message { worker: u64, data: Global<Value> },
    Error { worker: u64, message: String },
}

#[derive(Default)]
struct State {
    next_id: u64,
    next_token: u64,
    workers: HashMap<u64, Worker>,
    timers: HashMap<u64, Timer>,
    to_page: VecDeque<PageEvent>,
    to_worker: VecDeque<(u64, Global<Value>)>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

/// Returns the worker that owns the current V8 context, when there is one.
pub(crate) fn current_worker_id(scope: &PinScope<'_, '_>) -> Option<u64> {
    let current = scope.get_current_context();
    STATE.with(|cell| {
        cell.borrow()
            .workers
            .iter()
            .find(|(_, worker)| Local::new(scope, &worker.context) == current)
            .map(|(id, _)| *id)
    })
}

/// Runs `run` in the V8 context of `worker`, when that worker exists.
pub(crate) fn with_worker_context(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    run: impl FnOnce(&mut PinScope<'_, '_>),
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    run(scope);
    true
}

/// Releases the workers and the timers of the closed realm.
///
/// A worker context and its callbacks belong to the isolate of the page, so
/// they go away before it does: a handle of a disposed isolate cannot be read
/// in the next realm of the thread.
pub(crate) fn clear() {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.workers.clear();
        state.timers.clear();
        state.to_page.clear();
        state.to_worker.clear();
    });
}

/// Delivers queued worker messages in the current turn of the event loop.
pub(crate) fn pump(scope: &mut PinScope<'_, '_>) -> usize {
    let mut count = 0;
    // A bounded batch keeps a message ping-pong from holding the isolate in one
    // turn; the remaining messages arrive on the next pump.
    for _ in 0..256 {
        let page_event = STATE.with(|cell| cell.borrow_mut().to_page.pop_front());
        if let Some(event) = page_event {
            deliver_page_event(scope, event);
            count += 1;
            continue;
        }
        let worker_event = STATE.with(|cell| cell.borrow_mut().to_worker.pop_front());
        if let Some((worker, data)) = worker_event {
            deliver_worker_message(scope, worker, data);
            count += 1;
            continue;
        }
        break;
    }
    count
}

fn deliver_page_event(scope: &mut PinScope<'_, '_>, event: PageEvent) {
    let (worker, data, message) = match event {
        PageEvent::Message { worker, data } => (worker, Some(data), None),
        PageEvent::Error { worker, message } => (worker, None, Some(message)),
    };
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let (name, value) = if let Some(data) = data {
        let value = Local::new(scope, &data);
        ("__zipWorkerDeliver", value)
    } else {
        let text = message.unwrap_or_default();
        let Some(value) = string(scope, &text) else {
            return;
        };
        ("__zipWorkerDeliverError", value.into())
    };
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let id = Integer::new(scope, worker as i32).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[id, value]);
}

fn deliver_worker_message(scope: &mut PinScope<'_, '_>, worker: u64, data: Global<Value>) {
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker)?;
        if entry.closed || entry.terminated {
            return None;
        }
        Some(Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipWorkerOnMessage") else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let value = Local::new(scope, &data);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[value]);
}

/// Installs the page-side `Worker` class and its host bridge in one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipWorkerCreate", worker_create);
    set_function(
        scope,
        global,
        "__zipWorkerPostToWorker",
        worker_post_to_worker,
    );
    set_function(scope, global, "__zipWorkerTerminate", worker_terminate);
    set_function(scope, global, "__zipWorkerTimerFire", worker_timer_fire);
    let source = string(scope, PAGE).ok_or_else(|| error("cannot allocate the workers"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the workers"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the workers"))?;
    Ok(())
}

/// Runs `__zipWorkerCreate`: loads a worker script and opens its realm.
fn worker_create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let requested = arguments.get(0).to_rust_string_lossy(scope);
    let given = arguments.get(1);
    let shared = arguments.get(2).boolean_value(scope);
    let page = arguments.get(3).to_rust_string_lossy(scope);
    let policy = arguments.get(4).to_rust_string_lossy(scope);
    let is_module = arguments.get(5).boolean_value(scope);
    let owner =
        (!arguments.get(6).is_null_or_undefined()).then(|| Global::new(scope, arguments.get(6)));
    let secure_arg = arguments.get(7);
    let secure = if secure_arg.is_undefined() {
        true
    } else {
        secure_arg.boolean_value(scope)
    };
    let policy = if policy.is_empty() {
        "strict-origin-when-cross-origin".to_owned()
    } else {
        policy
    };
    let loaded = if given.is_null_or_undefined() {
        load_worker_script(
            &requested,
            (!page.is_empty()).then_some(page.as_str()),
            &policy,
        )
    } else {
        Some((
            given.to_rust_string_lossy(scope),
            requested,
            Some(policy.clone()),
            None,
        ))
    };
    let Some((source, url, referrer_policy, csp)) = loaded else {
        return_value.set(Integer::new(scope, 0).into());
        return;
    };
    match spawn(
        scope,
        &url,
        &source,
        shared,
        is_module,
        referrer_policy.as_deref(),
        owner.as_ref(),
        csp.as_deref(),
        secure,
    ) {
        Ok(id) => return_value.set(Integer::new(scope, id as i32).into()),
        Err(_) => return_value.set(Integer::new(scope, 0).into()),
    }
}

/// Loads a worker script: the decoded `data:` URL, or the host loader.
fn load_worker_script(
    url: &str,
    referrer: Option<&str>,
    referrer_policy: &str,
) -> Option<(String, String, Option<String>, Option<String>)> {
    if let Some(text) = data_script_source(url) {
        return Some((text, url.to_owned(), Some(referrer_policy.to_owned()), None));
    }
    let request = crate::ScriptRequest {
        url: url.to_owned(),
        referrer: referrer.map(str::to_owned),
        referrer_policy: referrer_policy.to_owned(),
    };
    let loaded = crate::load_worker_script_resource(&request)?;
    if !is_javascript_mime(loaded.content_type.as_deref()) {
        return None;
    }
    let final_url = if loaded.url.is_empty() {
        url.to_owned()
    } else {
        loaded.url
    };
    let policy = loaded
        .referrer_policy
        .or_else(|| Some("strict-origin-when-cross-origin".to_owned()));
    Some((loaded.text, final_url, policy, loaded.csp))
}

/// Reports whether a worker script response has a JavaScript MIME type.
///
/// A classic worker script and `importScripts` require one, whatever the
/// response says about `nosniff`.
fn is_javascript_mime(content_type: Option<&str>) -> bool {
    let Some(value) = content_type else {
        return false;
    };
    let Some(serialized) = zip_net::extract_mime_type(value) else {
        return false;
    };
    let essence = serialized
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    matches!(
        essence.as_str(),
        "application/ecmascript"
            | "application/javascript"
            | "application/x-ecmascript"
            | "application/x-javascript"
            | "text/ecmascript"
            | "text/javascript"
            | "text/javascript1.0"
            | "text/javascript1.1"
            | "text/javascript1.2"
            | "text/javascript1.3"
            | "text/javascript1.4"
            | "text/javascript1.5"
            | "text/jscript"
            | "text/livescript"
            | "text/x-ecmascript"
            | "text/x-javascript"
    )
}

/// Decodes a `data:` script source, or returns `None` for another URL.
fn data_script_source(url: &str) -> Option<String> {
    if !url.starts_with("data:") {
        return None;
    }
    let parsed = Url::parse(url).ok()?;
    let data = DataUrl::parse(&parsed).ok()??;
    String::from_utf8(data.bytes().to_vec()).ok()
}

#[allow(clippy::too_many_arguments)]
fn spawn(
    scope: &mut PinScope<'_, '_>,
    url: &str,
    source: &str,
    shared: bool,
    is_module: bool,
    referrer_policy: Option<&str>,
    owner: Option<&Global<Value>>,
    csp: Option<&str>,
    secure: bool,
) -> Result<u64, ScriptError> {
    let page_context = scope.get_current_context();
    let page_context_handle = Global::new(scope, page_context);
    let id = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_id += 1;
        state.next_id
    });
    let context = Context::new(scope, Default::default());
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        if let Some(token) = super::realm::origin_token(scope) {
            context.set_security_token(token);
        }
        install_worker(scope, url, shared, referrer_policy, secure)?;
        let global = scope.get_current_context().global(scope);
        if let Some(owner) = owner
            && let Some(key) = string(scope, "__zipCSPOwnerDocument")
        {
            global.set(scope, key.into(), Local::new(scope, owner));
        }
        if let Some(text) = csp
            && let Some(key) = string(scope, "__zipWorkerCSP")
            && let Some(value) = string(scope, text)
        {
            global.set(scope, key.into(), value.into());
        }
        let _ = crate::eval_in_scope(
            scope,
            "if (globalThis.__zipCSPWorkerDocument) { if (globalThis.__zipCSPOwnerDocument && typeof globalThis.__zipCSPInherit === 'function') { globalThis.__zipCSPInherit(globalThis.__zipCSPOwnerDocument, globalThis.__zipCSPWorkerDocument); } if (typeof globalThis.__zipWorkerCSP === 'string' && globalThis.__zipWorkerCSP !== '' && typeof globalThis.__zipCSPAddPolicy === 'function') { globalThis.__zipCSPAddPolicy(globalThis.__zipCSPWorkerDocument, globalThis.__zipWorkerCSP, 'enforce'); } }",
        );
    }
    let context_handle = Global::new(scope, context);
    STATE.with(|cell| {
        cell.borrow_mut().workers.insert(
            id,
            Worker {
                context: context_handle,
                page_context: page_context_handle,
                closed: false,
                terminated: false,
            },
        );
    });
    let failure = {
        let scope = &mut v8::ContextScope::new(scope, context);
        if is_module {
            let policy = referrer_policy.unwrap_or("strict-origin-when-cross-origin");
            crate::es_modules::evaluate_module(scope, source, url, url, policy)
                .err()
                .map(|error| error.to_string())
        } else {
            crate::eval_in_scope(scope, source)
                .err()
                .map(|error| error.to_string())
        }
    };
    if let Some(message) = failure {
        STATE.with(|cell| {
            cell.borrow_mut().to_page.push_back(PageEvent::Error {
                worker: id,
                message,
            });
        });
    } else if shared {
        let scope = &mut v8::ContextScope::new(scope, context);
        let _ = crate::eval_in_scope(scope, "__zipSharedWorkerConnect();");
    }
    Ok(id)
}

fn install_worker(
    scope: &mut PinScope<'_, '_>,
    url: &str,
    shared: bool,
    referrer_policy: Option<&str>,
    secure: bool,
) -> Result<(), ScriptError> {
    let preamble =
        string(scope, PREAMBLE).ok_or_else(|| error("cannot allocate the worker preamble"))?;
    let script = v8::Script::compile(scope, preamble, None)
        .ok_or_else(|| error("cannot compile the worker preamble"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the worker preamble"))?;
    super::crypto::install(scope)?;
    super::url_api::install(scope)?;
    super::search_params::install(scope)?;
    super::blob::install(scope)?;
    super::encode::install(scope)?;
    super::net::install(scope)?;
    super::sw::install(scope)?;
    {
        let global = scope.get_current_context().global(scope);
        if let Some(key) = string(scope, "__zipSecureContext") {
            global.set(scope, key.into(), v8::Boolean::new(scope, secure).into());
        }
    }
    super::mixed::install(scope)?;
    super::wasm::install(scope)?;
    super::xhr::install(scope)?;
    super::csp::install(scope)?;
    super::events::install(scope)?;
    super::abort::install(scope)?;
    // A worker can create nested workers, so it has the page-side Worker
    // class and its delivery hooks too.
    install(scope)?;
    let global = scope.get_current_context().global(scope);
    if let Some(value) = string(scope, url)
        && let Some(key) = string(scope, "__zipWorkerUrl")
    {
        global.set(scope, key.into(), value.into());
    }
    if shared && let Some(key) = string(scope, "__zipWorkerShared") {
        global.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    if let Some(policy) = referrer_policy
        && let Some(value) = string(scope, policy)
        && let Some(key) = string(scope, "__zipReferrerPolicy")
    {
        global.set(scope, key.into(), value.into());
    }
    set_function(scope, global, "__zipWorkerPostMessage", worker_post_message);
    set_function(scope, global, "__zipWorkerClose", worker_close);
    set_function(scope, global, "__zipWorkerSetTimer", worker_set_timer);
    set_function(scope, global, "__zipWorkerClearTimer", worker_clear_timer);
    set_function(scope, global, "__zipWorkerLoadScript", worker_load_script);
    let surface =
        string(scope, SURFACE).ok_or_else(|| error("cannot allocate the worker surface"))?;
    let script = v8::Script::compile(scope, surface, None)
        .ok_or_else(|| error("cannot compile the worker surface"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the worker surface"))?;
    Ok(())
}

/// Runs `__zipWorkerLoadScript`: returns the source of one worker resource.
fn worker_load_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let policy = if policy.is_empty() {
        "strict-origin-when-cross-origin"
    } else {
        policy.as_str()
    };
    if let Some((text, _, _, _)) =
        load_worker_script(&url, (!page.is_empty()).then_some(page.as_str()), policy)
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}

/// Runs `__zipWorkerPostMessage` of a worker: queues a message for the page.
fn detach_transfer_list(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) {
    let Ok(list) = Local::<v8::Array>::try_from(value) else {
        return;
    };
    let length = list.length();
    for index in 0..length {
        let Some(item) = list.get_index(scope, index) else {
            continue;
        };
        if let Ok(buffer) = Local::<v8::ArrayBuffer>::try_from(item) {
            let _ = buffer.detach(None);
        }
    }
}

fn worker_post_message(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let closed = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_none_or(|entry| entry.closed || entry.terminated)
    });
    if closed {
        return;
    }
    detach_transfer_list(scope, arguments.get(1));
    let data = Global::new(scope, arguments.get(0));
    STATE.with(|cell| {
        cell.borrow_mut()
            .to_page
            .push_back(PageEvent::Message { worker, data });
    });
}

/// Runs `__zipWorkerClose` of a worker: stops its tasks but keeps its queue.
fn worker_close(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    STATE.with(|cell| {
        if let Some(entry) = cell.borrow_mut().workers.get_mut(&worker) {
            entry.closed = true;
        }
    });
    clear_worker_timers(scope, worker);
}

/// Runs `__zipWorkerPostToWorker` on the page: queues a message for a worker.
fn worker_post_to_worker(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    let open = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.closed && !entry.terminated)
    });
    if !open {
        return;
    }
    detach_transfer_list(scope, arguments.get(2));
    let data = Global::new(scope, arguments.get(1));
    STATE.with(|cell| {
        cell.borrow_mut().to_worker.push_back((worker, data));
    });
}

/// Runs `__zipWorkerTerminate` on the page: stops a worker and drops its queue.
fn worker_terminate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        if let Some(entry) = state.workers.get_mut(&worker) {
            entry.closed = true;
            entry.terminated = true;
        }
        state.to_worker.retain(|(id, _)| *id != worker);
        state.to_page.retain(|event| match event {
            PageEvent::Message { worker: id, .. } | PageEvent::Error { worker: id, .. } => {
                *id != worker
            }
        });
    });
    clear_worker_timers(scope, worker);
}

fn clear_worker_timers(scope: &mut PinScope<'_, '_>, worker: u64) {
    STATE.with(|cell| {
        cell.borrow_mut()
            .timers
            .retain(|_, timer| timer.worker != worker);
    });
    page_clear_all_timers(scope, worker);
}

/// Runs `__zipWorkerSetTimer` of a worker: stores the callback and arms a page timer.
fn worker_set_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(callback) = Local::<Function>::try_from(arguments.get(0)).ok() else {
        return;
    };
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let delay = arguments
        .get(1)
        .number_value(scope)
        .unwrap_or(0.0)
        .clamp(0.0, 4_294_967_295.0);
    let repeat = arguments.get(2).boolean_value(scope);
    let token = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_token += 1;
        state.next_token
    });
    STATE.with(|cell| {
        cell.borrow_mut().timers.insert(
            token,
            Timer {
                worker,
                callback: Global::new(scope, callback),
                repeat,
            },
        );
    });
    if !page_set_timer(scope, worker, token, delay, repeat) {
        STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token);
        });
        return;
    }
    return_value.set(v8::Number::new(scope, token as f64).into());
}

/// Runs `__zipWorkerClearTimer` of a worker: drops one timer.
fn worker_clear_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    let timer = STATE.with(|cell| cell.borrow_mut().timers.remove(&token));
    let Some(timer) = timer else {
        return;
    };
    page_clear_timer(scope, timer.worker, token);
}

/// Runs `__zipWorkerTimerFire` on the page: calls one timer in its worker.
fn worker_timer_fire(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    let repeat = STATE.with(|cell| cell.borrow().timers.get(&token).map(|timer| timer.repeat));
    let entry = match repeat {
        Some(true) => STATE.with(|cell| {
            let state = cell.borrow();
            state
                .timers
                .get(&token)
                .map(|timer| (timer.worker, Local::new(scope, &timer.callback)))
        }),
        Some(false) => STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token).map(|timer| {
                let worker = timer.worker;
                (worker, Local::new(scope, &timer.callback))
            })
        }),
        None => None,
    };
    let Some((worker, callback)) = entry else {
        return;
    };
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker)?;
        if entry.closed || entry.terminated {
            return None;
        }
        Some(Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    callback.call(&try_catch, global.into(), &[]);
}

fn page_set_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    token: u64,
    delay: f64,
    repeat: bool,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipWorkerPageSetTimer") else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let arguments = [
        Integer::new(scope, worker as i32).into(),
        Integer::new(scope, token as i32).into(),
        v8::Number::new(scope, delay).into(),
        v8::Boolean::new(scope, repeat).into(),
    ];
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &arguments)
        .is_some()
}

fn call_page_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    name: &str,
    token: Option<u64>,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let argument = Integer::new(scope, token.unwrap_or(worker) as i32).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &[argument])
        .is_some()
}

fn page_clear_timer(scope: &mut PinScope<'_, '_>, worker: u64, token: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerPageClearTimer", Some(token))
}

fn page_clear_all_timers(scope: &mut PinScope<'_, '_>, worker: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerClearTimers", None)
}
