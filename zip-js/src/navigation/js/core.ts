(function () {
  'use strict';

  if ((globalThis.__zipNavigationInstalled as unknown as boolean) === true) {
    return;
  }
  if (typeof EventTarget !== 'function' || typeof Event !== 'function') {
    return;
  }
  (globalThis as unknown as { __zipNavigationInstalled: boolean }).__zipNavigationInstalled = true;

  var INTERNAL = Symbol('NavigationHistoryEntry');

  interface ScrollAnchor { element: Element | null; delta: number; }
  interface NavActiveIntercept {
    done: boolean;
    event: NavigateEvent | null;
    pending?: boolean | undefined;
    scheduled?: boolean | undefined;
    traverseIndex?: number | undefined;
    committed?: Promise<unknown> | undefined;
    finished?: Promise<unknown> | undefined;
    resolve?: ((value: unknown) => void) | undefined;
    reject?: ((error: unknown) => void) | undefined;
    rejectCommitted?: ((error: unknown) => void) | undefined;
  }
  interface NavigateOptions {
    history?: string;
    info?: unknown;
    state?: unknown;
    userInitiated?: unknown;
    sourceElement?: Element | null | undefined;
    downloadRequest?: unknown;
    formData?: unknown;
    [key: string]: unknown;
  }
  interface NavigateEventFields {
    cancelable?: boolean | undefined;
    canIntercept?: boolean | undefined;
    userInitiated?: boolean | undefined;
    hashChange?: boolean | undefined;
    info?: unknown;
    sourceElement?: Element | null | undefined;
    downloadRequest?: unknown;
    formData?: unknown;
    fresh?: boolean | undefined;
  }
  interface FinishPre {
    committed: Promise<unknown>;
    finished: Promise<unknown>;
    resolveCommitted?: ((value: unknown) => void) | undefined;
    rejectCommitted?: ((error: unknown) => void) | undefined;
    resolveFinished?: ((value: unknown) => void) | undefined;
    rejectFinished?: ((error: unknown) => void) | undefined;
    record: NavActiveIntercept;
  }
  interface UpdateCurrentEntryOptions {
    state?: unknown;
    [key: string]: unknown;
  }
  interface NavFlags {
    sourceElement?: Element | null | undefined;
    crossDocument?: boolean | undefined;
    sameDocument?: boolean | undefined;
    historyAPI?: boolean | undefined;
    forcePush?: boolean | undefined;
    replace?: boolean | undefined;
    hashChange?: boolean | undefined;
    carryState?: boolean | undefined;
    noScroll?: boolean | undefined;
    skipHistorySync?: boolean | undefined;
    noHashChangeEvent?: boolean | undefined;
    info?: unknown;
    downloadRequest?: unknown;
    formData?: unknown;
    formSubmission?: unknown;
  }

  function isUnserializableState(state: unknown) {
    if (state === null || typeof state !== 'object') return false;
    if (typeof (state as { nodeType?: unknown }).nodeType === 'number' &&
        typeof (state as { nodeName?: unknown }).nodeName === 'string') return true;
    if (typeof (state as { window?: unknown }).window === 'object' &&
        typeof (state as { document?: unknown }).document === 'object') return true;
    if (typeof WritableStream === 'function' && state instanceof WritableStream) return true;
    if (typeof SharedArrayBuffer === 'function' && state instanceof SharedArrayBuffer) return true;
    var tag = Object.prototype.toString.call(state);
    return tag === '[object WritableStream]' || tag === '[object ReadableStream]' ||
      tag === '[object SharedArrayBuffer]';
  }

  function copyState(state: unknown) {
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

  function stripHash(url: string) {
    var hash = url.indexOf('#');
    return hash < 0 ? url : url.slice(0, hash);
  }

  function fragmentOf(url: string) {
    var hash = url.indexOf('#');
    return hash < 0 ? '' : url.slice(hash);
  }

  function fragmentText(url: string) {
    var hash = url.indexOf('#');
    return hash < 0 ? '' : url.slice(hash + 1);
  }

  function sameDocumentURL(left: unknown, right: unknown) {
    return stripHash(String(left)) === stripHash(String(right));
  }

  function originOf(url: unknown) {
    try {
      return new URL(String(url)).origin;
    } catch (error) {
      return '';
    }
  }

  function sameOrigin(left: unknown, right: unknown) {
    return originOf(left) === originOf(right);
  }

  // Resolves a URL and keeps a trailing empty fragment marker, as the URL
  // parser of the engine drops it and navigating to an empty fragment must
  // differ from the current URL without a fragment.
  function resolveTarget(value: unknown, base?: string) {
    var text = String(value);
    var url = null;
    try {
      url = new URL(text, base);
    } catch (error) {
      var fallback = null;
      try {
        if (globalThis.document && typeof globalThis.document.baseURI === 'string' &&
            globalThis.document.baseURI !== '' &&
            globalThis.document.baseURI !== 'about:blank') {
          fallback = globalThis.document.baseURI;
        }
      } catch (inner) {}
      if (fallback === null) {
        try {
          if (globalThis.parent && (globalThis.parent as unknown) !== globalThis &&
              globalThis.parent.location &&
              typeof globalThis.parent.location.href === 'string') {
            fallback = globalThis.parent.location.href;
          }
        } catch (inner) {}
      }
      if (fallback === null) return null;
      try {
        url = new URL(text, fallback);
      } catch (inner) {
        return null;
      }
    }
    var href = url.href;
    if (href.indexOf('#') < 0 && text.length > 0 &&
        text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
      href = href + '#';
    }
    return { url: url, href: href };
  }

  function uuid() {
    var bytes: number[] = [];
    if (typeof crypto !== 'undefined' && crypto !== null &&
        typeof crypto.getRandomValues === 'function') {
      try {
        var raw = new Uint8Array(16);
        crypto.getRandomValues(raw);
        for (var at = 0; at < 16; at++) bytes.push(raw[at]!);
      } catch (error) {
        bytes = [];
      }
    }
    while (bytes.length < 16) {
      bytes.push(Math.floor(Math.random() * 256));
    }
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    var hex = '';
    for (var index = 0; index < 16; index++) {
      var part = bytes[index]!.toString(16);
      if (part.length < 2) part = '0' + part;
      hex += part;
      if (index === 3 || index === 5 || index === 7 || index === 9) hex += '-';
    }
    return hex;
  }

  function trustEvent<T>(event: T): T {
    if (typeof globalThis.__zipTrustEvent === 'function') {
      try {
        globalThis.__zipTrustEvent(event);
      } catch (error) {}
    }
    return event;
  }

  function navigateErrorEvent(error: unknown, filename?: unknown) {
    var message = error !== null && error !== undefined &&
      (error as { name?: unknown }).name !== undefined && (error as { message?: unknown }).message !== undefined
      ? String((error as { name?: unknown }).name) + ': ' + String((error as { message?: unknown }).message)
      : String(error);
    return trustEvent(new ErrorEvent('navigateerror', {
      message: message,
      filename: typeof filename === 'string' && filename !== '' ? filename : address(),
      lineno: 1,
      colno: 1,
      error: error
    }));
  }

  function hashTextOf(href: string) {
    var fragment = fragmentOf(href);
    return fragment === '#' ? '' : fragment;
  }

  // Scroll state of the document. The bindings have no layout, so the offset
  // of a fragment target comes from the heights of the siblings before it.
  var scrollX = 0;
  var scrollY = 0;
  var scrollAnchor: ScrollAnchor | null = null;
  var scrollGeneration = 0;
  var targetFragment: string | null = null;

  function overflowAnchorNone() {
    try {
      var document_ = globalThis.document;
      if (document_ === null || document_ === undefined ||
          typeof document_.querySelectorAll !== 'function') {
        return false;
      }
      var styles = document_.querySelectorAll('style');
      for (var index = 0; index < styles.length; index++) {
        var text = String(styles[index]!.textContent || '');
        if (/overflow-anchor\s*:\s*none/i.test(text)) {
          return true;
        }
      }
    } catch (error) {}
    return false;
  }

  function heightPx(element: Element) {
    try {
      var style = typeof element.getAttribute === 'function'
        ? element.getAttribute('style') : null;
      if (typeof style !== 'string') return 0;
      var match = /(?:^|;)\s*height\s*:\s*([0-9.]+)(px|vh|vw|%)?/i.exec(style);
      if (match === null) return 0;
      var number = parseFloat(match[1]!);
      var unit = match[2] || 'px';
      var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
      var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
      if (unit === 'vh') return number * vh / 100;
      if (unit === 'vw') return number * vw / 100;
      return number;
    } catch (error) {
      return 0;
    }
  }

  function offsetTop(element: Element) {
    var total = 0;
    var node: Element | null = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var name = String(node.localName || '').toLowerCase();
      if (name === 'body' || name === 'html') break;
      for (var sibling = node.previousElementSibling; sibling !== null &&
           sibling !== undefined; sibling = sibling.previousElementSibling) {
        total += heightPx(sibling);
      }
      node = node.parentElement;
    }
    return total;
  }

  function currentScrollY() {
    if (scrollAnchor !== null && scrollAnchor.element !== null &&
        scrollAnchor.element !== undefined && scrollAnchor.element.isConnected !== false &&
        !overflowAnchorNone()) {
      return Math.max(0, offsetTop(scrollAnchor.element) + scrollAnchor!.delta);
    }
    return Math.max(0, scrollY);
  }

  function setScrollY(value: unknown, anchor: ScrollAnchor | null) {
    scrollY = Number(value) || 0;
    scrollAnchor = anchor || null;
  }

  function scrollToFragment(fragment: string) {
    var decoded = fragment;
    try {
      decoded = decodeURIComponent(fragment);
    } catch (error) {}
    var element = null;
    if (decoded !== '' && globalThis.document &&
        typeof globalThis.document.getElementById === 'function') {
      try {
        element = globalThis.document.getElementById(decoded);
      } catch (error) {}
    }
    if (element !== null && element !== undefined) {
      setScrollY(offsetTop(element), { element: element, delta: 0 });
    } else {
      setScrollY(0, null);
    }
    scrollGeneration += 1;
  }

  function setTargetFragment(url: unknown) {
    var fragment = fragmentText(String(url));
    var decoded = fragment;
    try {
      decoded = decodeURIComponent(fragment);
    } catch (error) {}
    targetFragment = decoded;
    (globalThis as unknown as { __zipTargetFragment: string }).__zipTargetFragment = decoded;
  }

  function applyScrollForURL(url: unknown, restoreY: unknown) {
    if (restoreY !== undefined && restoreY !== null) {
      setScrollY(restoreY, null);
      scrollGeneration += 1;
    } else {
      scrollToFragment(fragmentText(String(url)));
    }
    setTargetFragment(url);
  }

  function installScrollSurface() {
    function define(name: string, value: unknown) {
      try {
        Object.defineProperty(globalThis, name, {
          value: value, writable: true, configurable: true
        });
      } catch (error) {}
    }
    function defineGetter(name: string, getter: () => unknown) {
      try {
        Object.defineProperty(globalThis, name, {
          get: getter, configurable: true
        });
      } catch (error) {}
    }
    defineGetter('scrollX', function () { return scrollX; });
    defineGetter('scrollY', function () { return currentScrollY(); });
    defineGetter('pageXOffset', function () { return scrollX; });
    defineGetter('pageYOffset', function () { return currentScrollY(); });
    define('scrollTo', function scrollTo(x: { left?: number; top?: number } | string | number | null | undefined, y: unknown) {
      if (x !== null && typeof x === 'object') {
        if (typeof x.left === 'number') scrollX = x.left;
        if (typeof x.top === 'number') scrollY = x.top;
      } else {
        scrollX = Number(x) || 0;
        scrollY = Number(y) || 0;
      }
      scrollAnchor = null;
      scrollGeneration += 1;
    });
    define('scrollBy', function scrollBy(x: { left?: number; top?: number } | string | number | null | undefined, y: unknown) {
      var dx = 0;
      var dy = 0;
      if (x !== null && typeof x === 'object') {
        dx = Number(x.left) || 0;
        dy = Number(x.top) || 0;
      } else {
        dx = Number(x) || 0;
        dy = Number(y) || 0;
      }
      scrollX += dx;
      if (scrollAnchor !== null && !overflowAnchorNone()) {
        scrollAnchor!.delta += dy;
      } else {
        scrollY += dy;
      }
      scrollGeneration += 1;
    });
    define('scroll', function scroll(x: unknown, y: unknown) {
      (globalThis.scrollTo as unknown as (x: unknown, y: unknown) => void)(x, y);
    });
  }

  function commitLocation(url: unknown) {
    var resolved = resolveTarget(url, address());
    var href = resolved === null ? String(url) : resolved.href;
    var location = globalThis.location;
    if (location !== null && typeof location === 'object') {
      if (typeof (location as unknown as { __zipSetCommittedURL?: unknown }).__zipSetCommittedURL === 'function') {
        (location as unknown as { __zipSetCommittedURL: (url: string) => void }).__zipSetCommittedURL(href);
      } else {
        location.href = href;
        location.hash = hashTextOf(href);
      }
    }
    (globalThis as unknown as { __zipRealmDocumentUrl: string }).__zipRealmDocumentUrl = href;
  }

  class NavigationHistoryEntry extends EventTarget {
    declare __zipOnDispose: ((event: Event) => void) | null;
    declare __zipDisposeHandler: ((event: Event) => void) | null;
    constructor(token: symbol) {
      if (token !== INTERNAL) {
        throw new TypeError('Illegal constructor');
      }
      super();
    }
    get url() {
      var record = recordOf(this);
      return entryURL(record);
    }
    get key() {
      var record = recordOf(this);
      return record.detached ? '' : record.key;
    }
    get id() {
      var record = recordOf(this);
      return record.detached ? '' : record.id;
    }
    get index() {
      var record = recordOf(this);
      return record.detached ? -1 : record.index;
    }
    get sameDocument() {
      var record = recordOf(this);
      return record.detached ? false : record.sameDocument !== false;
    }
    getState() { return copyState(recordOf(this).state); }
    dispose() {
      recordOf(this);
      return Promise.resolve(true);
    }
    get ondispose() {
      return this.__zipOnDispose || null;
    }
    set ondispose(value) {
      if (this.__zipDisposeHandler) {
        this.removeEventListener('dispose', this.__zipDisposeHandler);
      }
      this.__zipOnDispose = typeof value === 'function' ? value : null;
      this.__zipDisposeHandler = this.__zipOnDispose;
      if (this.__zipOnDispose) {
        this.addEventListener('dispose', this.__zipOnDispose);
      }
    }
  }
  Object.defineProperty(NavigationHistoryEntry.prototype, Symbol.toStringTag, {
    value: 'NavigationHistoryEntry', configurable: true
  });

