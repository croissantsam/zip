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

  function fragmentOf(url) {
    var hash = url.indexOf('#');
    return hash < 0 ? '' : url.slice(hash);
  }

  function sameDocumentURL(left, right) {
    return stripHash(String(left)) === stripHash(String(right));
  }

  // Resolves a URL and keeps a trailing empty fragment marker, as the URL
  // parser of the engine drops it and navigating to an empty fragment must
  // differ from the current URL without a fragment.
  function resolveTarget(value, base) {
    var text = String(value);
    var url = null;
    try {
      url = new URL(text, base);
    } catch (error) {
      return null;
    }
    var href = url.href;
    if (href.indexOf('#') < 0 && text.length > 0 &&
        text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
      href = href + '#';
    }
    return { url: url, href: href };
  }

  function uuid() {
    var bytes = [];
    if (typeof crypto !== 'undefined' && crypto !== null &&
        typeof crypto.getRandomValues === 'function') {
      try {
        var raw = new Uint8Array(16);
        crypto.getRandomValues(raw);
        for (var at = 0; at < 16; at++) bytes.push(raw[at]);
      } catch (error) {
        bytes = [];
      }
    }
    while (bytes.length < 16) {
      bytes.push(Math.floor(Math.random() * 256));
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = '';
    for (var index = 0; index < 16; index++) {
      var part = bytes[index].toString(16);
      if (part.length < 2) part = '0' + part;
      hex += part;
      if (index === 3 || index === 5 || index === 7 || index === 9) hex += '-';
    }
    return hex;
  }

  function navigateErrorEvent(error, filename) {
    var message = error !== null && error !== undefined &&
      error.name !== undefined && error.message !== undefined
      ? String(error.name) + ': ' + String(error.message)
      : String(error);
    return new ErrorEvent('navigateerror', {
      message: message,
      filename: typeof filename === 'string' && filename !== '' ? filename : address(),
      lineno: 1,
      colno: 1,
      error: error
    });
  }

  function hashTextOf(href) {
    var fragment = fragmentOf(href);
    return fragment === '#' ? '' : fragment;
  }

  function commitLocation(url) {
    var resolved = resolveTarget(url, address());
    var href = resolved === null ? String(url) : resolved.href;
    var location = globalThis.location;
    if (location !== null && typeof location === 'object') {
      if (typeof location.__zipSetCommittedURL === 'function') {
        location.__zipSetCommittedURL(href);
      } else {
        location.href = href;
        location.hash = hashTextOf(href);
      }
    }
    globalThis.__zipRealmDocumentUrl = href;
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
      if (eventInitDict === undefined || eventInitDict === null ||
          typeof eventInitDict !== 'object') {
        throw new TypeError('NavigationCurrentEntryChangeEventInit is required');
      }
      if (eventInitDict.from === undefined) {
        throw new TypeError('The from member is required');
      }
      var navigationType = eventInitDict.navigationType === undefined
        ? null : eventInitDict.navigationType;
      if (navigationType !== null && navigationType !== 'push' &&
          navigationType !== 'replace' && navigationType !== 'traverse' &&
          navigationType !== 'reload') {
        throw new TypeError('Invalid navigationType');
      }
      super(type, eventInitDict);
      this.__navigationType = navigationType;
      this.__from = eventInitDict.from;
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
      if (eventInitDict === undefined || eventInitDict === null ||
          typeof eventInitDict !== 'object') {
        throw new TypeError('NavigateEventInit is required');
      }
      if (eventInitDict.destination === undefined) {
        throw new TypeError('The destination member is required');
      }
      if (eventInitDict.signal === undefined) {
        throw new TypeError('The signal member is required');
      }
      var init = eventInitDict;
      var navigationType = init.navigationType === undefined ? 'push' : init.navigationType;
      if (navigationType !== 'push' && navigationType !== 'replace' &&
          navigationType !== 'traverse' && navigationType !== 'reload') {
        throw new TypeError('Invalid navigationType');
      }
      super(type, init);
      this.__navigationType = navigationType;
      this.__destination = init.destination;
      this.__canIntercept = init.canIntercept === true;
      this.__cancelable = init.cancelable === true;
      this.__userInitiated = init.userInitiated === true;
      this.__hashChange = init.hashChange === true;
      this.__signal = init.signal;
      this.__formData = init.formData === undefined ? null : init.formData;
      this.__downloadRequest = init.downloadRequest === undefined ? null : init.downloadRequest;
      this.__info = init.info;
      this.__sourceElement = init.sourceElement === undefined ? null : init.sourceElement;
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
    get sourceElement() { return this.__sourceElement; }
    get hasUAVisualTransition() { return this.__hasUAVisualTransition; }
    intercept(options) {
      if (this.__canIntercept !== true) {
        throw new DOMException('The navigation cannot be intercepted', 'SecurityError');
      }
      var owner = this.__zipWindow;
      if (owner !== undefined && owner !== null &&
          owner.frameElement !== undefined && owner.frameElement !== null &&
          owner.frameElement.isConnected === false) {
        throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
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
        var manual = new Promise(function (done) { resolve = done; });
        this.__handled = this.__handled.then(function () { return manual; });
        this.__zipPendingHandler = true;
        return resolve;
      }
      if (typeof init.handler === 'function') {
        var handler = init.handler;
        this.__zipPendingHandler = true;
        this.__handled = this.__handled.then(function () {
          return handler();
        });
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
      entries.push(createEntry(here, uuid(), uuid(), undefined, true));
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
      var doc = globalThis.document;
      var frameElement = globalThis.frameElement;
      var frameDetached = frameElement !== undefined && frameElement !== null &&
        typeof frameElement === 'object' && frameElement.isConnected === false;
      var originText = typeof globalThis.origin === 'string' ? globalThis.origin : '';
      var locationOrigin = globalThis.location && typeof globalThis.location.origin === 'string'
        ? globalThis.location.origin : '';
      if (globalThis.__zipFrameActive === false || frameDetached ||
          globalThis.__zipOpaqueOrigin === true ||
          originText === 'null' || locationOrigin === 'null' ||
          (doc && typeof doc.URL === 'string' && doc.URL === 'about:blank')) {
        throw new DOMException(
          'The document cannot update its navigation entry', 'InvalidStateError');
      }
      var state = options.state;
      if ((typeof WritableStream === 'function' && state instanceof WritableStream) ||
          (typeof SharedArrayBuffer === 'function' && state instanceof SharedArrayBuffer)) {
        throw new DOMException('The state could not be cloned', 'DataCloneError');
      }
      var cloned = state;
      if (typeof structuredClone === 'function') {
        try {
          cloned = structuredClone(state);
        } catch (error) {
          throw new DOMException('The state could not be cloned', 'DataCloneError');
        }
      }
      var entry = entries[current];
      var before = entry;
      RECORDS.get(entry).state = cloned;
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: null,
        from: before
      }));
    }
    navigate(url, options) {
      var init = options && typeof options === 'object' ? options : {};
      var resolved = resolveTarget(url, address());
      if (resolved === null) {
        return rejectedResult(new TypeError("Failed to execute 'navigate': Invalid URL"));
      }
      return this.__move('push', resolved.href, init);
    }
    back(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (current === 0) {
        return rejectedResult(abortError('Cannot go back'));
      }
      return this.__traverse(current - 1, init);
    }
    reload(options) {
      var init = options && typeof options === 'object' ? options : {};
      var entry = entries[current];
      var record = RECORDS.get(entry);
      var event = this.__navigateEvent('reload', record, {
        canIntercept: true,
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: false,
        info: init.info
      });
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(outcome.error);
      }
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: 'reload',
        from: entry
      }));
      return this.__finishIntercept(event, entry);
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
      var before = entries[current];
      var beforeRecord = RECORDS.get(before);
      var frameElement = globalThis.frameElement;
      var inFrame = frameElement !== undefined && frameElement !== null &&
        typeof frameElement === 'object';
      var sameDocument = record.sameDocument !== false &&
        beforeRecord.sameDocument !== false;
      var hashChange = sameDocument &&
        fragmentOf(record.url) !== fragmentOf(beforeRecord.url);
      var event = this.__navigateEvent('traverse', record, {
        canIntercept: sameDocument,
        cancelable: sameDocument && !inFrame,
        userInitiated: init.userInitiated === true,
        hashChange: hashChange,
        info: init.info
      });
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(outcome.error);
      }
      current = index;
      reindex();
      if (sameDocument) {
        commitLocation(record.url);
      }
      if (typeof globalThis.__zipHistorySetIndex === 'function') {
        globalThis.__zipHistorySetIndex(index);
      }
      if (sameDocument && typeof globalThis.__zipDispatchPopState === 'function') {
        var stateText = typeof globalThis.__zipHistoryCurrentStateText === 'function'
          ? globalThis.__zipHistoryCurrentStateText() : '';
        globalThis.__zipDispatchPopState(stateText);
      }
      var entry = entries[current];
      var self = this;
      Promise.resolve().then(function () {
        self.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
          navigationType: 'traverse',
          from: before
        }));
      });
      return this.__finishIntercept(event, entry);
    }
    __finishIntercept(event, entry) {
      var self = this;
      var committed = Promise.resolve(entry);
      if (event.__zipPendingHandler !== true) {
        Promise.resolve().then(function () {
          self.dispatchEvent(new Event('navigatesuccess'));
        });
        return { committed: committed, finished: Promise.resolve(entry) };
      }
      var finished = new Promise(function (resolve, reject) {
        event.__handled.then(function () {
          self.dispatchEvent(new Event('navigatesuccess'));
          resolve(entry);
        }, function (error) {
          self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
          reject(error);
        });
      });
      finished.catch(function () {});
      return { committed: committed, finished: finished };
    }
    __move(type, url, init) {
      var before = entries[current];
      var beforeRecord = RECORDS.get(before);
      var sameDocument = sameDocumentURL(url, address());
      var mode = init.history === 'replace' || init.history === 'push'
        ? init.history : 'auto';
      if (mode === 'auto') {
        mode = sameDocument && (url === beforeRecord.url ||
          globalThis.__zipDocumentLoaded !== true) ? 'replace' : 'push';
      }
      var history = mode === 'replace' ? 'replace' : 'push';
      var navigationType = history;
      var key = history === 'replace' ? beforeRecord.key : uuid();
      var id = uuid();
      var index = history === 'replace' ? current : current + 1;
      var provisional = createEntry(url, key, id, init.state, sameDocument);
      var provisionalRecord = RECORDS.get(provisional);
      provisionalRecord.index = index;
      var event = this.__navigateEvent(navigationType, provisionalRecord, {
        canIntercept: true,
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: sameDocument &&
          fragmentOf(url) !== fragmentOf(address()),
        info: init.info,
        fresh: true
      });
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(outcome.error);
      }
      var entry = createEntry(url, key, id, init.state, sameDocument);
      if (history === 'replace') {
        beforeRecord.index = -1;
        entries[current] = entry;
      } else {
        entries.length = current + 1;
        entries.push(entry);
        current = entries.length - 1;
      }
      reindex();
      if (sameDocument) {
        commitLocation(url);
        syncHistoryEntry(url, init.state, history);
      }
      this.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
        navigationType: navigationType,
        from: before
      }));
      return this.__finishIntercept(event, entries[current]);
    }
    __navigateEvent(navigationType, record, fields) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var destination = new NavigationDestination({
        url: record.url,
        key: fields.fresh === true ? '' : record.key,
        id: fields.fresh === true ? '' : record.id,
        index: fields.fresh === true ? -1 : record.index,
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
      Object.defineProperty(event, '__zipWindow', { value: globalThis, configurable: true });
      Object.defineProperty(event, '__zipAddress', { value: address(), configurable: true });
      return event;
    }
    __dispatchNavigate(event) {
      var controller = event.__zipController;
      this.dispatchEvent(event);
      if (event.defaultPrevented) {
        if (controller !== null) {
          controller.abort();
        }
        var reason = abortError('The navigation was aborted');
        this.dispatchEvent(navigateErrorEvent(reason, event.__zipAddress));
        return { canceled: true, error: reason };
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

  function syncHistoryEntry(url, state, type) {
    if (typeof globalThis.__zipHistorySync !== 'function') return;
    try {
      globalThis.__zipHistorySync(url, state === undefined ? null : state, type);
    } catch (error) {}
  }

  function dispatchHashChange(oldURL, newURL) {
    if (typeof setTimeout !== 'function') return;
    setTimeout(function () {
      var EventCtor = typeof globalThis.HashChangeEvent === 'function'
        ? globalThis.HashChangeEvent
        : (globalThis.__zipEventClass || globalThis.Event);
      if (typeof EventCtor !== 'function') return;
      var event = new EventCtor('hashchange', { bubbles: false, cancelable: false });
      try {
        Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
        Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
      } catch (error) {}
      globalThis.dispatchEvent(event);
    }, 0);
  }

  function navigateFromEnvironment(url, state, type, userInitiated, flags) {
    flags = flags || {};
    var kind = type === 'replace' ? 'replace' : 'push';
    var here = address();
    var resolved = resolveTarget(url, here);
    var target = resolved === null ? here : resolved.href;
    var sameDocument = flags.sameDocument === true ||
      sameDocumentURL(target, here);
    if (kind === 'push' && sameDocument && flags.historyAPI !== true &&
        flags.forcePush !== true && globalThis.__zipDocumentLoaded !== true) {
      kind = 'replace';
    }
    var hashChange = flags.hashChange === false
      ? false
      : (sameDocument && fragmentOf(target) !== fragmentOf(here));
    var before = entries[current];
    var beforeRecord = RECORDS.get(before);
    var entryState = state;
    if (entryState === undefined && flags.carryState === true && sameDocument) {
      entryState = copyState(beforeRecord.state);
    }
    var key = kind === 'replace' ? beforeRecord.key : uuid();
    var id = uuid();
    var index = kind === 'replace' ? current : current + 1;
    var destination = createEntry(target, key, id, entryState, sameDocument);
    var destinationRecord = RECORDS.get(destination);
    destinationRecord.index = index;
    var event = instance.__navigateEvent(kind, destinationRecord, {
      canIntercept: true,
      cancelable: true,
      userInitiated: userInitiated === true,
      hashChange: hashChange,
      info: undefined,
      fresh: true
    });
    var outcome = instance.__dispatchNavigate(event);
    if (outcome.canceled) {
      return false;
    }
    var entry = createEntry(target, key, id, entryState, sameDocument);
    if (kind === 'replace') {
      beforeRecord.index = -1;
      entries[current] = entry;
    } else {
      entries.length = current + 1;
      entries.push(entry);
      current = entries.length - 1;
    }
    reindex();
    if (sameDocument) {
      commitLocation(target);
      if (flags.skipHistorySync !== true) {
        syncHistoryEntry(target, entryState, kind);
      }
    }
    instance.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
      navigationType: kind,
      from: before
    }));
    instance.__finishIntercept(event, entries[current]);
    if (hashChange && flags.noHashChangeEvent !== true) {
      dispatchHashChange(here, target);
    }
    return true;
  }

  globalThis.__zipNavigationHistoryChange = function (url, state, type) {
    return navigateFromEnvironment(url, undefined, type, false, {
      sameDocument: true,
      hashChange: false,
      skipHistorySync: true,
      historyAPI: true
    });
  };
  globalThis.__zipNavigationHashChange = function (url, type, userInitiated, flags) {
    return navigateFromEnvironment(url, undefined, type, userInitiated === true, flags || {});
  };
  globalThis.__zipNavigationHistoryTraverse = function (index, url, state) {
    if (!(index >= 0 && index < entries.length)) return true;
    var destination = entries[index];
    var record = RECORDS.get(destination);
    if (typeof url === 'string' && url !== '' && record.url !== url) {
      var resolved = resolveTarget(url, record.url);
      if (resolved !== null) record.url = resolved.href;
    }
    var before = entries[current];
    var beforeRecord = RECORDS.get(before);
    var frameElement = globalThis.frameElement;
    var inFrame = frameElement !== undefined && frameElement !== null &&
      typeof frameElement === 'object';
    var sameDocument = record.sameDocument !== false &&
      beforeRecord.sameDocument !== false;
    var hashChange = sameDocument &&
      fragmentOf(record.url) !== fragmentOf(beforeRecord.url);
    var event = instance.__navigateEvent('traverse', record, {
      canIntercept: sameDocument,
      cancelable: sameDocument && !inFrame,
      userInitiated: false,
      hashChange: hashChange,
      info: undefined
    });
    var outcome = instance.__dispatchNavigate(event);
    if (outcome.canceled) {
      return false;
    }
    current = index;
    reindex();
    if (sameDocument) {
      commitLocation(record.url);
    }
    instance.dispatchEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
      navigationType: 'traverse',
      from: before
    }));
    instance.__finishIntercept(event, entries[current]);
    return true;
  };
  globalThis.__zipNavigationMarkCrossDocument = function () {
    for (var index = 0; index < entries.length; index++) {
      RECORDS.get(entries[index]).sameDocument = false;
    }
  };
  globalThis.__zipNavigationReset = function (length) {
    var count = Number(length);
    if (!(count >= 1)) count = 1;
    entries.length = 0;
    current = 0;
    var here = address();
    for (var slot = 0; slot < count; slot++) {
      entries.push(createEntry(here, uuid(), uuid(), undefined, true));
    }
    current = entries.length - 1;
    reindex();
  };
  globalThis.__zipNavigationReuse = function (key, id) {
    var record = RECORDS.get(entries[current]);
    if (record === undefined) return;
    if (typeof key === 'string' && key !== '') record.key = key;
    if (typeof id === 'string' && id !== '') record.id = id;
  };
  // A frame that leaves the document aborts the navigations it intercepted.
  globalThis.__zipNavigationAbort = function () {
    var pending = instance.__zipPending || [];
    instance.__zipPending = [];
    for (var index = 0; index < pending.length; index++) {
      var error = abortError('The navigation was aborted');
      instance.dispatchEvent(navigateErrorEvent(error));
      pending[index].reject(error);
    }
  };

  var LOCATION = null;

  function wrapLocation(object) {
    if (object === null || typeof object !== 'object') return object;
    if (object.__zipLocationWrapped === true) return object;
    if (typeof object.__zipSetCommittedURL === 'function') {
      try {
        Object.defineProperty(object, '__zipLocationWrapped', {
          value: true, configurable: true
        });
      } catch (error) {}
      return object;
    }
    var initialValue = typeof object.href === 'string' && object.href !== ''
      ? object.href : address();
    var initial = resolveTarget(initialValue, address());
    if (initial === null) return object;
    var hereHref = initial.href;
    var hereUrl = initial.url;
    function sync(value) {
      var resolved = resolveTarget(value, hereHref);
      if (resolved === null) return;
      hereHref = resolved.href;
      hereUrl = resolved.url;
      try {
        object.origin = hereUrl.origin;
        object.protocol = hereUrl.protocol;
        object.host = hereUrl.host;
        object.hostname = hereUrl.hostname;
        object.port = hereUrl.port;
        object.pathname = hereUrl.pathname;
        object.search = hereUrl.search;
      } catch (error) {}
    }
    function go(value, kind) {
      var resolved = resolveTarget(value, hereHref);
      if (resolved === null) return;
      var nextHref = resolved.href;
      if (nextHref === hereHref) return;
      if (!sameDocumentURL(nextHref, hereHref)) {
        sync(nextHref);
        globalThis.__zipRealmDocumentUrl = nextHref;
        return;
      }
      if (globalThis.__zipSuppressLocationNavigation === true) {
        sync(nextHref);
        globalThis.__zipRealmDocumentUrl = nextHref;
        return;
      }
      navigateFromEnvironment(nextHref, undefined, kind, false, { carryState: true });
    }
    Object.defineProperty(object, 'href', {
      get: function () { return hereHref; },
      set: function (value) { go(value, 'push'); },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(object, 'hash', {
      get: function () { return hashTextOf(hereHref); },
      set: function (value) {
        var text = String(value);
        if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
        if (text === '#') text = '';
        var base = stripHash(hereHref);
        var target = text === '' ? base : base + text;
        go(target, 'push');
      },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(object, '__zipSetCommittedURL', {
      value: function (value) { sync(value); },
      configurable: true
    });
    try {
      Object.defineProperty(object, '__zipLocationWrapped', {
        value: true, configurable: true
      });
    } catch (error) {}
    object.assign = function (value) { go(value, 'push'); };
    object.replace = function (value) { go(value, 'replace'); };
    object.reload = function () {};
    object.toString = function () { return hereHref; };
    sync(hereHref);
    return object;
  }

  function adoptLocation(value) {
    if (typeof value === 'string') {
      if (LOCATION !== null && typeof LOCATION === 'object') {
        try {
          LOCATION.href = value;
        } catch (error) {}
        return;
      }
      var resolved = resolveTarget(value, address());
      var href = resolved === null ? address() : resolved.href;
      LOCATION = wrapLocation({ href: href });
      return;
    }
    if (value !== null && typeof value === 'object') {
      LOCATION = wrapLocation(value);
    }
  }

  var existingLocation = null;
  var locationDescriptor = null;
  try {
    existingLocation = globalThis.location;
    locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  } catch (error) {}
  if (locationDescriptor === undefined || locationDescriptor.configurable !== false) {
    if (existingLocation !== undefined && existingLocation !== null) {
      LOCATION = wrapLocation(existingLocation);
    }
    Object.defineProperty(globalThis, 'location', {
      get: function () { return LOCATION; },
      set: adoptLocation,
      enumerable: true,
      configurable: true
    });
  }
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
