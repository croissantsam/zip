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

  function isUnserializableState(state) {
    if (state === null || typeof state !== 'object') return false;
    if (typeof state.nodeType === 'number' && typeof state.nodeName === 'string') return true;
    if (typeof state.window === 'object' && typeof state.document === 'object') return true;
    if (typeof WritableStream === 'function' && state instanceof WritableStream) return true;
    if (typeof SharedArrayBuffer === 'function' && state instanceof SharedArrayBuffer) return true;
    var tag = Object.prototype.toString.call(state);
    return tag === '[object WritableStream]' || tag === '[object ReadableStream]' ||
      tag === '[object SharedArrayBuffer]';
  }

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

  function fragmentText(url) {
    var hash = url.indexOf('#');
    return hash < 0 ? '' : url.slice(hash + 1);
  }

  function sameDocumentURL(left, right) {
    return stripHash(String(left)) === stripHash(String(right));
  }

  function originOf(url) {
    try {
      return new URL(String(url)).origin;
    } catch (error) {
      return '';
    }
  }

  function sameOrigin(left, right) {
    return originOf(left) === originOf(right);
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

  function trustEvent(event) {
    if (typeof globalThis.__zipTrustEvent === 'function') {
      try {
        globalThis.__zipTrustEvent(event);
      } catch (error) {}
    }
    return event;
  }

  function navigateErrorEvent(error, filename?: unknown) {
    var message = error !== null && error !== undefined &&
      error.name !== undefined && error.message !== undefined
      ? String(error.name) + ': ' + String(error.message)
      : String(error);
    return trustEvent(new ErrorEvent('navigateerror', {
      message: message,
      filename: typeof filename === 'string' && filename !== '' ? filename : address(),
      lineno: 1,
      colno: 1,
      error: error
    }));
  }

  function hashTextOf(href) {
    var fragment = fragmentOf(href);
    return fragment === '#' ? '' : fragment;
  }

  // Scroll state of the document. The bindings have no layout, so the offset
  // of a fragment target comes from the heights of the siblings before it.
  var scrollX = 0;
  var scrollY = 0;
  var scrollAnchor = null;
  var scrollGeneration = 0;
  var targetFragment = null;

  function overflowAnchorNone() {
    try {
      var document_ = globalThis.document;
      if (document_ === null || document_ === undefined ||
          typeof document_.querySelectorAll !== 'function') {
        return false;
      }
      var styles = document_.querySelectorAll('style');
      for (var index = 0; index < styles.length; index++) {
        var text = String(styles[index].textContent || '');
        if (/overflow-anchor\s*:\s*none/i.test(text)) {
          return true;
        }
      }
    } catch (error) {}
    return false;
  }

  function heightPx(element) {
    try {
      var style = typeof element.getAttribute === 'function'
        ? element.getAttribute('style') : null;
      if (typeof style !== 'string') return 0;
      var match = /(?:^|;)\s*height\s*:\s*([0-9.]+)(px|vh|vw|%)?/i.exec(style);
      if (match === null) return 0;
      var number = parseFloat(match[1]);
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

  function offsetTop(element) {
    var total = 0;
    var node = element;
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
      return Math.max(0, offsetTop(scrollAnchor.element) + scrollAnchor.delta);
    }
    return Math.max(0, scrollY);
  }

  function setScrollY(value, anchor) {
    scrollY = Number(value) || 0;
    scrollAnchor = anchor || null;
  }

  function scrollToFragment(fragment) {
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

  function setTargetFragment(url) {
    var fragment = fragmentText(String(url));
    var decoded = fragment;
    try {
      decoded = decodeURIComponent(fragment);
    } catch (error) {}
    targetFragment = decoded;
    globalThis.__zipTargetFragment = decoded;
  }

  function applyScrollForURL(url, restoreY) {
    if (restoreY !== undefined && restoreY !== null) {
      setScrollY(restoreY, null);
      scrollGeneration += 1;
    } else {
      scrollToFragment(fragmentText(String(url)));
    }
    setTargetFragment(url);
  }

  function installScrollSurface() {
    function define(name, value) {
      try {
        Object.defineProperty(globalThis, name, {
          value: value, writable: true, configurable: true
        });
      } catch (error) {}
    }
    function defineGetter(name, getter) {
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
    define('scrollTo', function scrollTo(x, y) {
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
    define('scrollBy', function scrollBy(x, y) {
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
        scrollAnchor.delta += dy;
      } else {
        scrollY += dy;
      }
      scrollGeneration += 1;
    });
    define('scroll', function scroll(x, y) {
      globalThis.scrollTo(x, y);
    });
  }

  function commitLocation(url) {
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
    constructor(token) {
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

