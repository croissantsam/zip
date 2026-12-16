//! `window.navigation`: the Navigation API over the entry list of the realm.
//!
//! The feature-module contract is in [`super`]. The object keeps its own entry
//! list in JavaScript, seeded with the address of the document and the length
//! of the session history, so `currentEntry` and `entries()` answer at once.
//!
//! A call to `navigate`, `back`, `forward` or `traverseTo` sends a `navigate`
//! event first. A listener that calls `preventDefault()` aborts the move, and a
//! listener that calls `intercept()` keeps it in the document. The entry list
//! changes, and the two promises of the result resolve with the new entry.

use crate::ScriptError;
use crate::bindings::{error, string};
use v8::PinScope;

/// The JavaScript side of the Navigation API, installed once per realm.
const NAVIGATION: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipNavigationInstalled === true) {
    return;
  }
  if (typeof EventTarget !== 'function' || typeof Event !== 'function') {
    return;
  }
  globalThis.__zipNavigationInstalled = true;

  var INTERNAL = Symbol('NavigationHistoryEntry');
  var nextKey = 1;
  var nextId = 1;

  function copyState(state) {
    if (state === undefined) {
      return undefined;
    }
    if (typeof structuredClone === 'function') {
      try {
        return structuredClone(state);
      } catch (error) {}
    }
    try {
      return JSON.parse(JSON.stringify(state));
    } catch (error) {
      return state;
    }
  }

  function address() {
    var document_ = globalThis.document;
    var url = document_ === null || document_ === undefined ? null : document_.URL;
    if (typeof url === 'string' && url !== '') {
      return url;
    }
    var location = globalThis.location;
    if (location && typeof location.href === 'string' && location.href !== '') {
      return location.href;
    }
    return 'about:blank';
  }

  function stripHash(url) {
    var hash = url.indexOf('#');
    return hash < 0 ? url : url.slice(0, hash);
  }

  class NavigationHistoryEntry {
    constructor(token) {
      if (token !== INTERNAL) {
        throw new TypeError('Illegal constructor');
      }
    }
    get url() { return recordOf(this).url; }
    get key() { return recordOf(this).key; }
    get id() { return recordOf(this).id; }
    get index() { return recordOf(this).index; }
    get sameDocument() { return recordOf(this).sameDocument !== false; }
    getState() { return copyState(recordOf(this).state); }
    dispose() {
      recordOf(this);
      return Promise.resolve(true);
    }
    get ondisposed() { return null; }
    set ondisposed(value) {}
  }
  Object.defineProperty(NavigationHistoryEntry.prototype, Symbol.toStringTag, {
    value: 'NavigationHistoryEntry', configurable: true
  });

  var RECORDS = new WeakMap();
  function recordOf(entry) {
    var record = RECORDS.get(entry);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function createEntry(url, key, id, state, sameDocument) {
    var entry = new NavigationHistoryEntry(INTERNAL);
    RECORDS.set(entry, {
      url: String(url),
      key: String(key),
      id: String(id),
      index: 0,
      state: copyState(state),
      sameDocument: sameDocument !== false
    });
    return entry;
  }

  class NavigationCurrentEntryChangeEvent extends Event {
    constructor(type, eventInitDict) {
      super(type, eventInitDict);
      var init = eventInitDict && typeof eventInitDict === 'object' ? eventInitDict : {};
      this.__navigationType = init.navigationType === undefined ? null : init.navigationType;
      this.__from = init.from === undefined ? null : init.from;
    }
    get navigationType() { return this.__navigationType; }
    get from() { return this.__from; }
  }
  Object.defineProperty(NavigationCurrentEntryChangeEvent.prototype, Symbol.toStringTag, {
    value: 'NavigationCurrentEntryChangeEvent', configurable: true
  });

  class NavigationDestination {
    constructor(record) {
      this.__record = record;
    }
    get url() { return this.__record.url; }
    get key() { return this.__record.key; }
    get id() { return this.__record.id; }
    get index() { return this.__record.index; }
    get sameDocument() { return this.__record.sameDocument !== false; }
    getState() { return copyState(this.__record.state); }
  }
  Object.defineProperty(NavigationDestination.prototype, Symbol.toStringTag, {
    value: 'NavigationDestination', configurable: true
  });

  class NavigateEvent extends Event {
    constructor(type, eventInitDict) {
      var init = eventInitDict && typeof eventInitDict === 'object' ? eventInitDict : {};
      super(type, init);
      this.__navigationType = init.navigationType === undefined ? 'push' : init.navigationType;
      this.__destination = init.destination === undefined ? null : init.destination;
      this.__canIntercept = init.canIntercept === true;
      this.__cancelable = init.cancelable === true;
      this.__userInitiated = init.userInitiated === true;
      this.__hashChange = init.hashChange === true;
      this.__signal = init.signal === undefined ? null : init.signal;
      this.__formData = init.formData === undefined ? null : init.formData;
      this.__downloadRequest = init.downloadRequest === undefined ? null : init.downloadRequest;
      this.__info = init.info;
      this.__hasUAVisualTransition = init.hasUAVisualTransition === true;
      this.__intercepted = false;
      this.__handled = Promise.resolve();
      this.__scroll = null;
    }
    get navigationType() { return this.__navigationType; }
    get destination() { return this.__destination; }
    get canIntercept() { return this.__canIntercept; }
    get userInitiated() { return this.__userInitiated; }
    get hashChange() { return this.__hashChange; }
    get signal() { return this.__signal; }
    get formData() { return this.__formData; }
    get downloadRequest() { return this.__downloadRequest; }
    get info() { return this.__info; }
    get sourceElement() { return null; }
    get hasUAVisualTransition() { return this.__hasUAVisualTransition; }
    intercept(options) {
      if (this.__intercepted) {
        throw new DOMException('The navigation is already intercepted', 'InvalidStateError');
      }
      if (this.__canIntercept !== true) {
        throw new DOMException('The navigation cannot be intercepted', 'SecurityError');
      }
      if (this.defaultPrevented) {
        throw new DOMException('The navigation is already canceled', 'InvalidStateError');
      }
      this.__intercepted = true;
      var init = options && typeof options === 'object' ? options : {};
      if (typeof init.scroll === 'function') {
        this.__scroll = init.scroll;
      }
      if (init.handler === 'manual') {
        var resolve;
        this.__handled = new Promise(function (done) { resolve = done; });
        return resolve;
      }
      if (typeof init.handler === 'function') {
        try {
          this.__handled = Promise.resolve(init.handler());
        } catch (error) {
          this.__handled = Promise.reject(error);
        }
      }
      return undefined;
    }
    scroll() {
      if (this.__scroll !== null) {
        this.__scroll();
      }
    }
  }
  Object.defineProperty(NavigateEvent.prototype, Symbol.toStringTag, {
    value: 'NavigateEvent', configurable: true
  });

  function handlerProperty(prototype, type) {
    Object.defineProperty(prototype, 'on' + type, {
      get: function () {
        var table = this.__zipHandlers;
        return table && table[type] ? table[type] : null;
      },
      set: function (value) {
        if (this.__zipHandlers === undefined) {
          Object.defineProperty(this, '__zipHandlers', { value: {}, configurable: true });
        }
        var table = this.__zipHandlers;
        if (typeof table[type] === 'function') {
          this.removeEventListener(type, table[type]);
        }
        table[type] = typeof value === 'function' ? value : null;
        if (table[type] !== null) {
          this.addEventListener(type, table[type]);
        }
      },
      configurable: true,
      enumerable: true
    });
  }

  var entries = [];
  var current = 0;

  function reindex() {
    for (var index = 0; index < entries.length; index++) {
      var record = RECORDS.get(entries[index]);
      record.index = index;
      record.sameDocument = true;
    }
  }

  function seed() {
    var length = 1;
    if (typeof globalThis.__zipHistoryLength === 'function') {
      length = Number(globalThis.__zipHistoryLength());
      if (!(length >= 1)) {
        length = 1;
      }
    }
    var here = address();
    for (var slot = 0; slot < length; slot++) {
      entries.push(createEntry(here, String(nextKey++), String(nextId++), undefined, true));
    }
    current = entries.length - 1;
    reindex();
  }
  seed();

  function abortError(message) {
    return new DOMException(message, 'AbortError');
  }

  class Navigation extends EventTarget {
    constructor() {
      super();
    }
    get currentEntry() {
      return entries[current];
    }
    entries() {
      return entries.slice();
    }
    get canGoBack() {
      return current > 0;
    }
    get canGoForward() {
      return current < entries.length - 1;
    }
    get transition() {
      return null;
    }
    updateCurrentEntry(options) {
      if (options === null || typeof options !== 'object' || !('state' in options)) {
        throw new TypeError("Failed to execute 'updateCurrentEntry': state is required");
      }
      var entry = entries[current];
      var before = entry;
      RECORDS.get(entry).state = copyState(options.state);
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: null,
        from: before
      }));
    }
    navigate(url, options) {
      var init = options && typeof options === 'object' ? options : {};
      var target;
      try {
        target = new URL(String(url), address()).href;
      } catch (error) {
        return rejectedResult(error);
      }
      return this.__move('push', target, init);
    }
    back(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (current === 0) {
        return rejectedResult(abortError('Cannot go back'));
      }
      return this.__traverse(current - 1, init);
    }
    forward(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (current >= entries.length - 1) {
        return rejectedResult(abortError('Cannot go forward'));
      }
      return this.__traverse(current + 1, init);
    }
    traverseTo(key, options) {
      var init = options && typeof options === 'object' ? options : {};
      for (var index = 0; index < entries.length; index++) {
        if (RECORDS.get(entries[index]).key === String(key)) {
          return this.__traverse(index, init);
        }
      }
      return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
    }
    __traverse(index, init) {
      var destination = entries[index];
      var record = RECORDS.get(destination);
      var event = this.__navigateEvent('traverse', destination, record, {
        canIntercept: false,
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: false,
        info: init.info
      });
      var intercepted = false;
      var self = this;
      var before = entries[current];
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(abortError('The traversal was aborted'));
      }
      current = index;
      reindex();
      var entry = entries[current];
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: 'traverse',
        from: before
      }));
      var result = settledResult(self, entry);
      return result;
    }
    __move(type, url, init) {
      var history = init.history === 'replace' ? 'replace' : 'push';
      var navigationType = history === 'replace' ? 'replace' : 'push';
      var key = String(nextKey++);
      var id = String(nextId++);
      var index = history === 'replace' ? current : current + 1;
      var sameDocument = stripHash(url) === stripHash(address());
      var provisional = createEntry(url, key, id, init.state, sameDocument);
      var provisionalRecord = RECORDS.get(provisional);
      provisionalRecord.index = index;
      var event = this.__navigateEvent(navigationType, provisional, provisionalRecord, {
        canIntercept: true,
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: sameDocument && url.indexOf('#') >= 0,
        info: init.info
      });
      var before = entries[current];
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(abortError('The navigation was aborted'));
      }
      var entry = createEntry(url, key, id, init.state, sameDocument);
      if (event.__intercepted) {
        var self = this;
        var pending = { reject: null };
        var finished = new Promise(function (resolve, reject) {
          pending.resolve = resolve;
          pending.reject = reject;
        });
        finished.catch(function () {});
        this.__zipPending = this.__zipPending || [];
        this.__zipPending.push(pending);
        event.__handled.then(function () {
          self.__zipPending = (self.__zipPending || []).filter(function (item) {
            return item !== pending;
          });
          if (history === 'replace') {
            entries[current] = entry;
          } else {
            entries.length = current + 1;
            entries.push(entry);
            current = entries.length - 1;
          }
          reindex();
          self.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
            navigationType: navigationType,
            from: before
          }));
          self.dispatchEvent(new Event('navigatesuccess'));
          pending.resolve(entry);
        }, function (error) {
          self.__zipPending = (self.__zipPending || []).filter(function (item) {
            return item !== pending;
          });
          self.dispatchEvent(new ErrorEvent('navigateerror', { error: error }));
          pending.reject(error);
        });
        return { committed: new Promise(function () {}), finished: finished };
      }
      if (history === 'replace') {
        entries[current] = entry;
      } else {
        entries.length = current + 1;
        entries.push(entry);
        current = entries.length - 1;
      }
      reindex();
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: navigationType,
        from: before
      }));
      return settledResult(this, entries[current]);
    }
    __navigateEvent(navigationType, entry, record, fields) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var destination = new NavigationDestination({
        url: record.url,
        key: record.key,
        id: record.id,
        index: record.index,
        sameDocument: record.sameDocument,
        state: record.state
      });
      var event = new NavigateEvent('navigate', {
        cancelable: fields.cancelable,
        navigationType: navigationType,
        destination: destination,
        canIntercept: fields.canIntercept,
        userInitiated: fields.userInitiated,
        hashChange: fields.hashChange,
        signal: controller === null ? undefined : controller.signal,
        info: fields.info
      });
      Object.defineProperty(event, '__zipController', { value: controller, configurable: true });
      return event;
    }
    __dispatchNavigate(event) {
      var controller = event.__zipController;
      this.dispatchEvent(event);
      if (event.defaultPrevented) {
        if (controller !== null) {
          controller.abort();
        }
        return { canceled: true };
      }
      return { canceled: false };
    }
  }
  handlerProperty(Navigation.prototype, 'navigate');
  handlerProperty(Navigation.prototype, 'navigatesuccess');
  handlerProperty(Navigation.prototype, 'navigateerror');
  handlerProperty(Navigation.prototype, 'currententrychange');
  Object.defineProperty(Navigation.prototype, Symbol.toStringTag, {
    value: 'Navigation', configurable: true
  });

  function settledResult(navigation, entry) {
    var committed = Promise.resolve(entry);
    var finished = Promise.resolve(entry);
    Promise.resolve().then(function () {
      navigation.dispatchEvent(new Event('navigatesuccess'));
    });
    return { committed: committed, finished: finished };
  }

  function rejectedResult(error) {
    var committed = Promise.reject(error);
    var finished = Promise.reject(error);
    committed.catch(function () {});
    finished.catch(function () {});
    return { committed: committed, finished: finished };
  }

  globalThis.Navigation = Navigation;
  globalThis.NavigationHistoryEntry = NavigationHistoryEntry;
  globalThis.NavigateEvent = NavigateEvent;
  globalThis.NavigationCurrentEntryChangeEvent = NavigationCurrentEntryChangeEvent;
  globalThis.NavigationDestination = NavigationDestination;

  var instance = new Navigation();
  // A frame that leaves the document aborts the navigations it intercepted.
  globalThis.__zipNavigationAbort = function () {
    var pending = instance.__zipPending || [];
    instance.__zipPending = [];
    for (var index = 0; index < pending.length; index++) {
      var error = abortError('The navigation was aborted');
      instance.dispatchEvent(new ErrorEvent('navigateerror', { error: error }));
      pending[index].reject(error);
    }
  };
  Object.defineProperty(globalThis, 'navigation', {
    value: instance,
    writable: false,
    configurable: true,
    enumerable: true
  });
})();
"#;

/// Installs the Navigation API objects into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, NAVIGATION)
        .ok_or_else(|| error("cannot allocate the navigation bindings"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the navigation bindings"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the navigation bindings"))?;
    Ok(())
}
