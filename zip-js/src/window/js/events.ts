import { windowState } from '../../shared/window-state';
import { setupPopupViewport } from './popup-viewport';
import { host as zipHost } from 'zip:host';
import { stopAllXhr } from '../../shared/xhr-stop';
import { defineReplaceable } from '../../shared/replaceable';

(function () {
  'use strict';

  if ((zipHost as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled === true) {
    return;
  }
  (zipHost as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled = true;

  interface ListenerObject {
    handleEvent?: (event: unknown) => void;
  }
  interface WindowProxyState {
    __zipWindowId?: number;
    __zipPopupReferrer?: string;
    __zipPopupPolicy?: string;
    __zipWindowName?: unknown;
    __zipWindowOpener?: unknown;
    __zipDocument?: unknown;
    __zipOnMessage?: unknown;
    __zipOnload?: unknown;
    __zipClosed?: boolean;
    closed?: boolean;
    document?: Document | null;
    [key: string]: unknown;
  }

  var view = globalThis;
  var closedHere = false;

  // The listeners of a window proxy. A proxy is not an EventTarget of the
  // bindings, because those need a node of the tree, so it keeps its own list.
  var LISTENERS = new WeakMap<object, Record<string, unknown[]>>();

  function listenersOf(target: object, type: string): unknown[] {
    var byType = LISTENERS.get(target);
    if (byType === undefined) {
      byType = Object.create(null) as Record<string, unknown[]>;
      LISTENERS.set(target, byType);
    }
    var key = String(type);
    var list = byType[key];
    if (list === undefined) {
      list = [];
      byType[key] = list;
    }
    return list;
  }

  function dispatchWindowEvent(target: Record<string, unknown>, type: string, event: unknown) {
    var list = listenersOf(target, type).slice();
    for (var index = 0; index < list.length; index++) {
      var listener = list[index];
      try {
        if (typeof listener === 'function') listener.call(target, event);
        else if (
          listener !== null &&
          typeof listener === 'object' &&
          typeof (listener as ListenerObject).handleEvent === 'function'
        ) {
          (listener as { handleEvent(event: unknown): void }).handleEvent(event);
        }
      } catch (error) {}
    }
    var property = target['__zipOn' + type];
    if (typeof property === 'function') {
      try {
        property.call(target, event);
      } catch (error) {}
    }
  }

  function dispatchMessage(target: Record<string, unknown>, event: unknown) {
    dispatchWindowEvent(target, 'message', event);
  }

  // Never-rendered SVG elements cannot take focus, even with a tabindex.
  var SVG_NEVER_RENDERED: Record<string, boolean> = {
    defs: true,
    desc: true,
    metadata: true,
    title: true,
    symbol: true,
    pattern: true,
    marker: true,
    mask: true,
    clipPath: true,
    filter: true,
    linearGradient: true,
    radialGradient: true,
    style: true,
    script: true,
    animate: true,
    animateMotion: true,
    animateTransform: true,
    set: true,
  };

  function isFocusable(element: Element | null | undefined): boolean {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    var ns = element.namespaceURI;
    var localName = element.localName;
    if (ns === 'http://www.w3.org/2000/svg' && SVG_NEVER_RENDERED[localName] === true) {
      return false;
    }
    if (
      typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute ===
        'function' &&
      (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('tabindex')
    ) {
      return true;
    }
    var name = localName;
    if (name === 'a' || name === 'area') {
      return (
        typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute ===
          'function' &&
        (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('href')
      );
    }
    if (ns === 'http://www.w3.org/2000/svg') return false;
    return (
      name === 'button' ||
      name === 'input' ||
      name === 'select' ||
      name === 'textarea' ||
      name === 'iframe' ||
      name === 'summary' ||
      name === 'area'
    );
  }

  // The autofocus candidate list of each document, in the order the
  // elements became connected. A candidate stays listed until its document
  // flushes the list before a frame or the element leaves the document.
  var AUTOFOCUS_CANDIDATES = new WeakMap<Document, Element[]>();
  var AUTOFOCUS_SEEN = new WeakSet<Element>();
  var AUTOFOCUS_TARGET = new WeakMap<Document, Element>();

  function autofocusList(document: Document): Element[] {
    var list = AUTOFOCUS_CANDIDATES.get(document);
    if (list === undefined) {
      list = [];
      AUTOFOCUS_CANDIDATES.set(document, list);
      var existing: ArrayLike<Element> = [];
      try {
        existing = document.querySelectorAll('[autofocus]');
      } catch (error) {}
      for (var index = 0; index < existing.length; index++) {
        var element = existing[index]!;
        if (AUTOFOCUS_SEEN.has(element)) continue;
        AUTOFOCUS_SEEN.add(element);
        if (element.isConnected === true) list.push(element);
      }
    }
    return list;
  }

  function documentOfNode(node: Element): Document | null {
    var owner = node.ownerDocument;
    return owner === null || owner === undefined ? null : owner;
  }

  function removeAutofocusCandidates(root: Element) {
    var document_ = documentOfNode(root);
    if (document_ === null) return;
    var list = AUTOFOCUS_CANDIDATES.get(document_);
    if (list === undefined) return;
    var removed: Element[] = [];
    if (root.hasAttribute !== undefined && root.hasAttribute('autofocus')) removed.push(root);
    if (typeof root.querySelectorAll === 'function') {
      var found = root.querySelectorAll('[autofocus]');
      for (var index = 0; index < found.length; index++) removed.push(found[index]!);
    }
    if (removed.length === 0) return;
    var kept: Element[] = [];
    for (var slot = 0; slot < list.length; slot++) {
      if (removed.indexOf(list[slot]!) === -1) kept.push(list[slot]!);
    }
    list.length = 0;
    for (var back = 0; back < kept.length; back++) list.push(kept[back]!);
  }

  function addAutofocusCandidates(root: Element) {
    if (root === null || root === undefined || root.nodeType !== 1) return;
    if (root.isConnected !== true) return;
    var document_ = documentOfNode(root);
    if (document_ === null) return;
    var found: Element[] = [];
    if (root.hasAttribute !== undefined && root.hasAttribute('autofocus')) found.push(root);
    if (typeof root.querySelectorAll === 'function' && root.firstElementChild !== null) {
      var nested = root.querySelectorAll('[autofocus]');
      for (var index = 0; index < nested.length; index++) found.push(nested[index]!);
    }
    if (found.length === 0) return;
    var list = autofocusList(document_);
    for (var at = 0; at < found.length; at++) {
      var candidate = found[at]!;
      var previous = list.indexOf(candidate);
      if (previous !== -1) list.splice(previous, 1);
      AUTOFOCUS_SEEN.add(candidate);
      list.push(candidate);
    }
  }

  // A connected element with `autofocus` joins the candidate list at the end,
  // and an element that leaves the document leaves the list. These are the
  // only paths that change the temporal order of the candidates.
  (zipHost as unknown as { __zipAutofocusConnected: unknown }).__zipAutofocusConnected = function (
    node: Element | null | undefined,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return;
    addAutofocusCandidates(node);
  };
  function rememberRemovedTarget(node: Element) {
    var document_ = documentOfNode(node);
    if (document_ === null) return;
    if (AUTOFOCUS_TARGET.get(document_) !== undefined) return;
    var url = '';
    try {
      url = String(document_.URL || '');
    } catch (error) {}
    if (url.indexOf('#') < 0) {
      try {
        var view = document_.defaultView;
        var href = view !== null && view !== undefined ? String(view.location.href || '') : '';
        if (href.indexOf('#') >= 0) url = href;
      } catch (error) {}
    }
    var hashAt = url.indexOf('#');
    if (hashAt < 0) return;
    var fragment = url.slice(hashAt + 1);
    try {
      fragment = decodeURIComponent(fragment);
    } catch (error) {}
    if (fragment === '') return;
    var id = node.getAttribute !== undefined ? node.getAttribute('id') : null;
    if (id === fragment) {
      AUTOFOCUS_TARGET.set(document_, node);
      return;
    }
    if (
      node.localName === 'a' &&
      node.getAttribute !== undefined &&
      node.getAttribute('name') === fragment
    ) {
      AUTOFOCUS_TARGET.set(document_, node);
    }
  }
  (zipHost as unknown as { __zipAutofocusDisconnected: unknown }).__zipAutofocusDisconnected =
    function (node: Element | null | undefined) {
      if (node === null || node === undefined || node.nodeType !== 1) return;
      rememberRemovedTarget(node);
      removeAutofocusCandidates(node);
    };
  (
    zipHost as unknown as { __zipAutofocusAttributeChanged: unknown }
  ).__zipAutofocusAttributeChanged = function (node: Element | null | undefined, present: boolean) {
    if (node === null || node === undefined || node.nodeType !== 1) return;
    if (present === true) addAutofocusCandidates(node);
    else removeAutofocusCandidates(node);
  };

  function focusableAutofocusCandidate(element: Element): boolean {
    var hook = windowState(globalThis)['autofocusFocusable'];
    if (
      typeof hook === 'function'
        ? (hook as (value: Element) => boolean)(element) === false
        : !isFocusable(element)
    ) {
      return false;
    }
    if (element.isConnected !== true) return false;
    if (
      element.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
      element.namespaceURI !== 'http://www.w3.org/2000/svg' &&
      element.namespaceURI !== 'http://www.w3.org/1998/Math/MathML'
    ) {
      return false;
    }
    if (element.hasAttribute && element.hasAttribute('hidden')) return false;
    if ((element as Element & { disabled?: boolean }).disabled === true) return false;
    // A closed dialog is not rendered, so nothing inside it is focusable.
    var ancestor: Element | null = element.parentElement;
    while (ancestor !== null && ancestor !== undefined) {
      if (
        ancestor.localName === 'dialog' &&
        ancestor.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        ancestor.hasAttribute !== undefined &&
        ancestor.hasAttribute('open') !== true
      ) {
        return false;
      }
      ancestor = ancestor.parentElement;
    }
    try {
      var computed =
        typeof globalThis.getComputedStyle === 'function'
          ? globalThis.getComputedStyle(element)
          : null;
      if (computed !== null && computed !== undefined && element.localName !== 'area') {
        if (String(computed.getPropertyValue('display')).trim() === 'none') return false;
        if (String(computed.getPropertyValue('visibility')).trim() === 'hidden') return false;
      }
    } catch (error) {}
    return true;
  }

  function recordAutofocusTarget(document: Document): Element | null | undefined {
    var target = AUTOFOCUS_TARGET.get(document);
    if (target !== undefined && target !== null) return target;
    try {
      var current = document.querySelector(':target');
      if (current !== null && current !== undefined) {
        AUTOFOCUS_TARGET.set(document, current);
        return current;
      }
    } catch (error) {}
    return target;
  }

  (zipHost as unknown as { __zipAutofocusRecordTarget: unknown }).__zipAutofocusRecordTarget =
    function (document: Document | null | undefined) {
      if (document === null || document === undefined) return;
      recordAutofocusTarget(document);
    };

  function flushAutofocus(document: Document) {
    var list = autofocusList(document);
    // A connected element with `autofocus` that the parser added since the
    // list was made joins it now, in document order.
    try {
      var all = document.querySelectorAll('[autofocus]');
      for (var index = 0; index < all.length; index++) {
        var element = all[index]!;
        if (AUTOFOCUS_SEEN.has(element) || element.isConnected !== true) continue;
        AUTOFOCUS_SEEN.add(element);
        list.push(element);
      }
    } catch (error) {}
    // A target element of the document URL keeps autofocus from taking
    // focus; the element stays the target after it leaves the document.
    var target = recordAutofocusTarget(document);
    if (list.length === 0) return;
    var active = document.activeElement;
    var body = document.body;
    var root = document.documentElement;
    var hasFocus = active !== null && active !== undefined && active !== body && active !== root;
    if (hasFocus || (target !== undefined && target !== null)) {
      list.length = 0;
      return;
    }
    var chosen: Element | null = null;
    for (var at = 0; at < list.length; at++) {
      if (focusableAutofocusCandidate(list[at]!)) {
        chosen = list[at]!;
        break;
      }
    }
    list.length = 0;
    if (
      chosen !== null &&
      typeof (chosen as Element & { focus?: () => void }).focus === 'function'
    ) {
      (chosen as Element & { focus(): void }).focus();
    }
  }

  // Applies the autofocus candidates of a document and its rendered frames
  // once the document has reached a stable state, as before a frame.
  function processAutofocus(document: Document | null | undefined) {
    if (
      document === null ||
      document === undefined ||
      typeof document.querySelectorAll !== 'function'
    ) {
      return;
    }
    try {
      flushAutofocus(document);
    } catch (error) {}
    var frames: ArrayLike<Element> = [];
    try {
      frames = document.querySelectorAll('iframe, frame');
    } catch (error) {
      return;
    }
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      try {
        var computed =
          typeof globalThis.getComputedStyle === 'function'
            ? globalThis.getComputedStyle(frame)
            : null;
        if (
          computed !== null &&
          computed !== undefined &&
          String(computed.getPropertyValue('display')).trim() === 'none'
        ) {
          continue;
        }
        var child = (frame as HTMLIFrameElement).contentDocument;
        if (child !== null && child !== undefined && child !== document) {
          processAutofocus(child);
        }
      } catch (error) {}
    }
  }

  windowState(globalThis)['processAutofocus'] = processAutofocus;
  (zipHost as unknown as { __zipProcessAutofocus: unknown }).__zipProcessAutofocus =
    processAutofocus;

  // The text of a `data:text/html` address, or null for any other address.

  function dataText(href: unknown): string | null {
    var text = String(href);
    if (text.slice(0, 5).toLowerCase() !== 'data:') return null;
    var comma = text.indexOf(',');
    if (comma < 0) return null;
    var meta = text.slice(5, comma).toLowerCase();
    if (meta.indexOf('text/html') < 0) return null;
    var body = text.slice(comma + 1);
    try {
      if (meta.slice(-7) === ';base64') {
        var raw = atob(body);
        var bytes = new Uint8Array(raw.length);
        for (var index = 0; index < raw.length; index++) {
          bytes[index] = raw.charCodeAt(index);
        }
        return new TextDecoder().decode(bytes);
      }
      return decodeURIComponent(body);
    } catch (error) {
      return null;
    }
  }

  // The document of a window that the engine did not make: `about:blank` and a
  // `data:text/html` address parse here, in the realm that opened it. Another
  // address gives no document, as a cross-origin window does.
  function windowDocument(href: unknown): Document | null {
    var page = globalThis.document;
    if (page === null || page === undefined) return null;
    var text = dataText(href);
    if (text === null) {
      var lowered = String(href).toLowerCase();
      if (lowered !== '' && lowered !== 'about:blank') {
        var path = lowered.split('#')[0]!.split('?')[0]!;
        if (path.length > 4 && path.slice(-4) === '.svg') {
          try {
            return page.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
          } catch (error) {
            return null;
          }
        }
        return null;
      }
      try {
        return page.implementation.createHTMLDocument('');
      } catch (error) {
        return null;
      }
    }
    if (typeof DOMParser !== 'function') return null;
    try {
      return new DOMParser().parseFromString(text, 'text/html');
    } catch (error) {
      return null;
    }
  }

  function popupDocument(href: unknown, referrer: unknown, policy: unknown): Document | null {
    var lowered = String(href).toLowerCase();
    var path = lowered.split('#')[0]!.split('?')[0]!;
    if (path !== '' && path !== 'about:blank') return null;
    var page = globalThis.document;
    if (page === null || page === undefined || typeof page.createElement !== 'function') {
      return null;
    }
    var host = page.body || page.documentElement;
    if (host === null || host === undefined || typeof host.appendChild !== 'function') {
      return null;
    }
    try {
      var frame = page.createElement('iframe');
      (frame as unknown as { __zipPopup?: boolean }).__zipPopup = true;
      (frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener = view;
      if (typeof referrer === 'string')
        (frame as unknown as { __zipPopupReferrer?: string }).__zipPopupReferrer = referrer;
      if (typeof policy === 'string')
        (frame as unknown as { __zipPopupPolicy?: string }).__zipPopupPolicy = policy;
      host.appendChild(frame);
      return frame.contentDocument;
    } catch (error) {
      return null;
    }
  }

  function count(value: unknown): number {
    var number = Number(value);
    return number === number && number > 0 ? number : 0;
  }

  // A window a page opened, as far as this realm can see it: its name, whether
  // it is closed, and the window that opened it. The engine owns its documents.

  function WindowProxy(
    this: WindowProxyState,
    id: number,
    href: unknown,
    name: unknown,
    opener: unknown,
    referrer?: unknown,
    policy?: unknown,
  ) {
    Object.defineProperty(this, '__zipWindowId', { value: id, configurable: true });
    if (typeof referrer === 'string') {
      Object.defineProperty(this, '__zipPopupReferrer', { value: referrer, configurable: true });
    }
    if (typeof policy === 'string') {
      Object.defineProperty(this, '__zipPopupPolicy', { value: policy, configurable: true });
    }
    Object.defineProperty(this, '__zipWindowName', { value: name, configurable: true });
    Object.defineProperty(this, '__zipWindowOpener', { value: opener, configurable: true });
    Object.defineProperty(this, 'location', {
      value: {
        href: href,
        toString: function () {
          return href;
        },
      },
      writable: false,
      configurable: true,
    });
    // The `opener` of a window proxy is an own accessor, and the first write
    // replaces it with a data property, as the WindowProxy object does.
    Object.defineProperty(this, 'opener', {
      get: function (this: WindowProxyState) {
        return this.__zipWindowOpener;
      },
      enumerable: true,
      configurable: true,
    });

    // The document of an empty window or of a `data:` address lives in this
    // realm, and the first read builds it. Another address has no document.
    var proxy: WindowProxyState = this;
    Object.defineProperty(this, 'document', {
      get: function () {
        if (proxy.__zipDocument === undefined) {
          var made = popupDocument(href, proxy.__zipPopupReferrer, proxy.__zipPopupPolicy);
          if (made === null || made === undefined) {
            made = windowDocument(href);
            if (made !== null && made !== undefined) {
              try {
                (made as unknown as { __zipDefaultView?: unknown }).__zipDefaultView = proxy;
              } catch (error) {}
            }
          }
          proxy.__zipDocument = made;
        }
        return proxy.__zipDocument;
      },
      configurable: true,
    });

    setupPopupViewport(proxy as unknown as Record<string, unknown>, function (type: string) {
      return listenersOf(proxy, type);
    });

    // A proxy delivers `message` to its own listeners: the page that holds it
    // is the only realm it has.
    Object.defineProperty(this, 'postMessage', {
      value: function postMessage(data: unknown, targetOrigin: unknown) {
        var init = {
          data: data,
          origin: targetOrigin === undefined || targetOrigin === null ? '' : String(targetOrigin),
          source: view,
        };
        var deliver = function () {
          var event = new MessageEvent('message', init as unknown as MessageEventInit);
          dispatchMessage(proxy, event);
        };
        if (typeof setTimeout === 'function') setTimeout(deliver, 0);
        else deliver();
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(this, 'addEventListener', {
      value: function addEventListener(type: string, listener: unknown) {
        if (listener === null || listener === undefined) return;
        var list = listenersOf(proxy, type);
        if (list.indexOf(listener) < 0) list.push(listener);
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(this, 'removeEventListener', {
      value: function removeEventListener(type: string, listener: unknown) {
        var list = listenersOf(proxy, type);
        var index = list.indexOf(listener);
        if (index >= 0) list.splice(index, 1);
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(this, 'onmessage', {
      get: function () {
        return proxy.__zipOnMessage;
      },
      set: function (value: unknown) {
        proxy.__zipOnMessage = value;
      },
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(this, 'onload', {
      get: function () {
        return proxy.__zipOnload;
      },
      set: function (value: unknown) {
        proxy.__zipOnload = value;
      },
      enumerable: true,
      configurable: true,
    });
    // The document of an opened window finishes loading in a later task.
    if (typeof setTimeout === 'function') {
      setTimeout(function () {
        if (proxy.__zipClosed === true) return;
        var event: Event | { type: string; target: WindowProxyState };
        try {
          event = new Event('load');
        } catch (error) {
          event = { type: 'load', target: proxy };
        }
        try {
          Object.defineProperty(event, 'target', { value: proxy });
        } catch (error) {}
        dispatchWindowEvent(proxy, 'load', event);
      }, 0);
    }
  }

  // The window proxy semantics a plain object cannot carry: a write of `opener`
  // replaces the accessor of the object with the value.
  function windowProxy(object: object): WindowProxyState {
    return new Proxy(object, {
      set: function (target: WindowProxyState, key: string | symbol, value: unknown) {
        if (key === 'opener') {
          Object.defineProperty(target, 'opener', {
            value: value,
            writable: true,
            enumerable: true,
            configurable: true,
          });
          return true;
        }
        (target as unknown as Record<string | symbol, unknown>)[key] = value;
        return true;
      },
      // The WindowProxy keeps its prototype: a new prototype is refused, and
      // the same prototype is accepted.
      setPrototypeOf: function (target: object, prototype: object | null) {
        return Reflect.getPrototypeOf(target) === prototype;
      },
    }) as WindowProxyState;
  }

  ['window', 'self', 'top', 'parent'].forEach(function (name: string) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function (this: WindowProxyState) {
        return this;
      },
      configurable: true,
    });
  });

  Object.defineProperty(WindowProxy.prototype, 'closed', {
    get: function (this: WindowProxyState) {
      if (this.__zipClosed === true) return true;
      return zipHost.__zipWindowClosed(this.__zipWindowId) === true;
    },
    configurable: true,
  });

  ['localStorage', 'sessionStorage'].forEach(function (name: string) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function (this: WindowProxyState) {
        var documentObject = this.document;
        var defaultValue =
          documentObject && (documentObject as { defaultView?: unknown }).defaultView;
        if (defaultValue === null || defaultValue === undefined) return undefined;
        return (defaultValue as Record<string, unknown>)[name];
      },
      enumerable: true,
      configurable: true,
    });
  });

  Object.defineProperty(WindowProxy.prototype, 'onresize', {
    get: function (this: WindowProxyState) {
      return this['__zipOnresize'];
    },
    set: function (this: WindowProxyState, value: unknown) {
      this['__zipOnresize'] = typeof value === 'function' ? value : null;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'name', {
    get: function (this: WindowProxyState) {
      return this.__zipWindowName;
    },
    set: function (this: WindowProxyState, value: unknown) {
      this.__zipWindowName = String(value);
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'opener', {
    get: function (this: WindowProxyState) {
      return this.__zipWindowOpener;
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'length', {
    get: function () {
      return 0;
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'open', {
    value: function open(url: string | URL, target?: string, features?: string) {
      return globalThis.open(url, target, features);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'close', {
    value: function close(this: WindowProxyState) {
      this.__zipClosed = true;
      zipHost.__zipWindowClose(this.__zipWindowId);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(WindowProxy.prototype, 'fetch', {
    value: function fetch(input: unknown, init?: unknown) {
      if (typeof globalThis.fetch !== 'function') {
        return Promise.reject(new TypeError('fetch is not supported'));
      }
      return (globalThis.fetch as unknown as (input: unknown, init?: unknown) => Promise<unknown>)(
        input,
        init,
      );
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(WindowProxy.prototype, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(view, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(view, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'requestAnimationFrame', {
    value: function requestAnimationFrame(
      this: WindowProxyState,
      callback: ((time: number) => void) | null,
    ) {
      var target: WindowProxyState = this;
      var run = function (time: number) {
        try {
          processAutofocus(target.document);
        } catch (error) {}
        if (typeof callback === 'function') callback.call(globalThis, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () {
          run(Date.now());
        }, 0);
      }
      run(Date.now());
      return 0;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'cancelAnimationFrame', {
    value: function cancelAnimationFrame(id: number) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id);
      }
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(view, 'name', {
    get: function () {
      return String(zipHost.__zipWindowName());
    },
    set: function (value) {
      zipHost.__zipSetWindowName(String(value));
    },
    configurable: true,
  });

  Object.defineProperty(view, 'closed', {
    get: function () {
      if (closedHere) {
        return true;
      }
      return zipHost.__zipWindowClosed(-1) === true;
    },
    configurable: true,
  });

  Object.defineProperty(view, 'opener', {
    get: function () {
      // The getter of the page also serves a window proxy: called on one, it
      // answers the opener the proxy keeps inside it.
      if (this !== null && this !== undefined && this.__zipWindowId !== undefined) {
        return this.__zipWindowOpener;
      }
      var id = Number(zipHost.__zipWindowOpener());
      if (!(id >= 0)) {
        return null;
      }
      return windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          '',
          '',
          null,
        ),
      );
    },
    configurable: true,
  });

  // The window globals that are [Replaceable]: a write replaces the accessor
  // with an own data property, and a non-configurable property makes it throw.
  ['self', 'top', 'parent'].forEach(function (name: string) {
    defineReplaceable(view, name, function () {
      return view;
    });
  });
  defineReplaceable(view, 'length', function () {
    if (typeof zipHost.__zipDocumentFrameCount === 'function') {
      return count(zipHost.__zipDocumentFrameCount());
    }
    return count(zipHost.__zipFrameCount());
  });

  // The four target keywords, and only them: any other name that starts with
  // `_` names a window, so `_current` is a normal name.
  var RESERVED_TARGETS: Record<string, boolean> = {
    _blank: true,
    _self: true,
    _parent: true,
    _top: true,
  };
  // A named window that this page opened answers the same proxy object on a
  // later call with the same name, as a browsing context group does.
  var OPENED: Record<string, WindowProxyState> = Object.create(null) as Record<
    string,
    WindowProxyState
  >;

  Object.defineProperty(view, 'open', {
    value: function open(url: unknown, target: unknown, features: unknown) {
      if (typeof zipHost.__zipUnloading === 'function' && zipHost.__zipUnloading()) {
        return null;
      }
      var href = url === undefined || url === null ? 'about:blank' : String(url);
      var name = target === undefined || target === null ? '_blank' : String(target);
      var windowFeatures = features === undefined || features === null ? '' : String(features);
      var lowered = name.toLowerCase();
      var trimmedHref = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
      if (trimmedHref.slice(0, 11).toLowerCase() === 'javascript:') {
        var cspDocument = globalThis.document || null;
        if (
          cspDocument &&
          typeof zipHost.__zipCSPAllowInline === 'function' &&
          zipHost.__zipCSPAllowInline(cspDocument, 'javascript', null, trimmedHref, {
            sample: trimmedHref,
          }) === false
        ) {
          return null;
        }
        var jsSource = trimmedHref.slice(11);
        try {
          jsSource = decodeURIComponent(jsSource);
        } catch (error) {}
        try {
          var trusted = windowState(globalThis)['evalTrusted'];
          if (typeof trusted === 'function') {
            var openerFunction = trusted('(function(opener){' + jsSource + '\n})');
            if (typeof openerFunction === 'function') {
              openerFunction.call(view, view);
            }
          } else {
            (0, eval)(jsSource);
          }
        } catch (error) {}
        return view;
      }
      if (RESERVED_TARGETS[lowered] === true) {
        // With no parent, `_self`, `_parent` and `_top` all name this window.
        if (lowered !== '_blank') {
          var targetWindow = view;
          if (lowered === '_parent' && view.parent && (view.parent as unknown) !== view) {
            targetWindow = view.parent as unknown as typeof view;
          } else if (lowered === '_top' && view.top && (view.top as unknown) !== view) {
            targetWindow = view.top as unknown as typeof view;
          }
          if (
            targetWindow !== view &&
            typeof windowState(targetWindow)['navigationNavigate'] === 'function'
          ) {
            var targetHref = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                targetHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            (windowState(targetWindow)['navigationNavigate'] as (...args: unknown[]) => unknown)(
              targetHref,
              {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: false,
                sourceElement: null,
              },
            );
          } else if (
            typeof windowState(view)['navigationNavigate'] === 'function' &&
            url !== undefined &&
            url !== null
          ) {
            var selfHref = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                selfHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            (windowState(view)['navigationNavigate'] as (...args: unknown[]) => unknown)(selfHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null,
            });
          }
          return targetWindow;
        }
      } else {
        var opened = OPENED[name];
        if (opened !== undefined && opened.closed !== true) return opened;
        if (name !== '' && typeof zipHost.__zipFrameWindowByName === 'function') {
          var frameWindow = zipHost.__zipFrameWindowByName(name) as unknown as
            | {
                __zipNavigationNavigate?: (href: string, options: Record<string, unknown>) => void;
                location?: { href: string };
              }
            | null
            | undefined;
          if (frameWindow !== null && frameWindow !== undefined) {
            var absolute = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                absolute = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            if (typeof windowState(frameWindow)['navigationNavigate'] === 'function') {
              (windowState(frameWindow)['navigationNavigate'] as (...args: unknown[]) => unknown)(
                absolute,
                {
                  type: 'push',
                  forcePush: true,
                  carryState: true,
                  userInitiated: false,
                  sourceElement: null,
                },
              );
            } else if (frameWindow.location) {
              frameWindow.location.href = absolute;
            }
            return frameWindow;
          }
        }
      }
      // A host can open a normal popup as its own frame document. The hook is
      // absent in a page realm that a host drives, and in the suite it gives
      // the popup a real document, bounds and screen state.
      var popupHook = windowState(globalThis)['openPopupWindow'];
      if (
        typeof popupHook === 'function' &&
        href !== '' &&
        !/^(javascript:|about:|data:|blob:)/i.test(href)
      ) {
        var hooked = (popupHook as (url: unknown, features: unknown, opener: unknown) => unknown)(
          href,
          windowFeatures,
          view,
        );
        if (hooked !== null && hooked !== undefined) return hooked;
      }
      var id = Number(zipHost.__zipWindowOpen(href, name, windowFeatures));
      if (!(id >= 0)) {
        return null;
      }
      // A reserved target such as `_blank` never names a window.
      var windowName = lowered === '_blank' ? '' : name;
      var proxy = windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          href,
          windowName,
          view,
        ),
      );
      if (lowered !== '_blank') OPENED[name] = proxy;
      return proxy;
    },
    writable: true,
    configurable: true,
  });

  // Opens or reuses the top-level window that a form submission names with a
  // non-reserved target. The window remembers the referrer of the navigation
  // request that created it, as a form submission's request does.

  Object.defineProperty(view, '__zipOpenFormTarget', {
    value: function openFormTarget(
      target: unknown,
      href: unknown,
      referrer: unknown,
      policy: unknown,
    ) {
      var name = String(target);
      var opened = OPENED[name];
      if (opened !== undefined && opened.closed !== true) return opened;
      var id = Number(zipHost.__zipWindowOpen(href, name, ''));
      if (!(id >= 0)) return null;
      var proxy = windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          href,
          name,
          view,
          referrer,
          policy,
        ),
      );
      OPENED[name] = proxy;
      return proxy;
    },
    writable: false,
    configurable: true,
  });

  Object.defineProperty(view, 'close', {
    value: function close() {
      closedHere = true;
      zipHost.__zipWindowClose(-1);
      try {
        if (typeof (globalThis as { dispatchEvent?: unknown }).dispatchEvent === 'function') {
          var hideEvent = new Event('pagehide');
          Object.defineProperty(hideEvent, 'persisted', { value: false, configurable: true });
          globalThis.dispatchEvent(hideEvent);
          globalThis.dispatchEvent(new Event('unload'));
        }
      } catch (error) {}
    },
    writable: true,
    configurable: true,
  });

  // `navigator.cookieEnabled` says whether the document may store a cookie.
  // A frame without cookie access keeps the legacy answer, true, because its
  // write is refused by the sandbox rather than ignored.
  if (globalThis.navigator === undefined) {
    Object.defineProperty(view, 'navigator', {
      value: {},
      writable: true,
      configurable: true,
    });
  }
  Object.defineProperty(globalThis.navigator, 'cookieEnabled', {
    get: function () {
      return true;
    },
    enumerable: true,
    configurable: true,
  });
  // Navigator user agent metadata, secure contexts only.
  (function () {
    var navigatorObject = globalThis.navigator as unknown as Record<string, unknown>;
    if (navigatorObject === null || navigatorObject === undefined) return;
    if (
      navigatorObject['userAgentData'] !== undefined &&
      navigatorObject['userAgentData'] !== null
    ) {
      return;
    }
    function NavigatorUAData() {
      throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(NavigatorUAData.prototype, Symbol.toStringTag, {
      value: 'NavigatorUAData',
      configurable: true,
    });
    if ((globalThis as unknown as { NavigatorUAData?: unknown }).NavigatorUAData === undefined) {
      (globalThis as unknown as { NavigatorUAData: unknown }).NavigatorUAData = NavigatorUAData;
    }
    var uaData = Object.create(NavigatorUAData.prototype);
    Object.defineProperties(uaData, {
      brands: { value: [], enumerable: true },
      mobile: { value: false, enumerable: true },
      platform: { value: '', enumerable: true },
      getHighEntropyValues: {
        value: function (hints: string[]) {
          void hints;
          return Promise.resolve({
            brands: [],
            mobile: false,
            platform: '',
            architecture: 'x86',
            bitness: '64',
            model: '',
            platformVersion: '',
            fullVersionList: [],
            uaFullVersion: '',
            wow64: false,
            formFactors: [],
          });
        },
        enumerable: true,
      },
      toJSON: {
        value: function () {
          return { brands: [], mobile: false, platform: '' };
        },
        enumerable: true,
      },
    });
    Object.defineProperty(navigatorObject, 'userAgentData', {
      get: function () {
        var secureContextOf = windowState(globalThis)['secureContextOf'] as
          | ((doc?: unknown) => boolean)
          | undefined;
        var doc = (globalThis as unknown as { document?: unknown }).document;
        var secure = typeof secureContextOf === 'function' ? secureContextOf(doc) === true : true;
        return secure ? uaData : undefined;
      },
      enumerable: true,
      configurable: true,
    });
  })();

  // The window is an instance of `Window`, whose prototype inherits the
  // named properties object, then `EventTarget`, as the interfaces of a
  // browser chain. The global template gives the realm its `Window.prototype`
  // object; this installs the named properties object under it.
  var WindowProto = Object.getPrototypeOf(globalThis);
  var namedTarget = Object.create(Object.getPrototypeOf(WindowProto));
  Object.defineProperty(namedTarget, Symbol.toStringTag, {
    value: 'WindowProperties',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  interface NamedNodeLike {
    nodeType?: number;
    firstChild?: NamedNodeLike | null;
    nextSibling?: NamedNodeLike | null;
    localName?: string;
    name?: string;
    id?: string;
    getAttribute?: (name: string) => string | null;
    contentWindow?: unknown;
  }
  var namedDocument =
    (globalThis as unknown as { document?: NamedNodeLike | null }).document ?? null;
  function namedValue(key: string): { found: boolean; value?: unknown } {
    var doc = namedDocument;
    if (doc === null || doc === undefined) {
      return { found: false };
    }
    var pending: NamedNodeLike[] = [];
    var rootChild = doc.firstChild;
    while (rootChild !== null && rootChild !== undefined) {
      pending.push(rootChild);
      rootChild = rootChild.nextSibling;
    }
    var elements: NamedNodeLike[] = [];
    var index: number;
    for (index = 0; index < pending.length; index++) {
      var node = pending[index];
      if (node === null || node === undefined) {
        continue;
      }
      if (node.nodeType === 1) {
        elements.push(node);
      }
      var child = node.firstChild;
      while (child !== null && child !== undefined) {
        pending.push(child);
        child = child.nextSibling;
      }
    }
    for (index = 0; index < elements.length; index++) {
      var element = elements[index];
      if (element === null || element === undefined) {
        continue;
      }
      var id = typeof element.getAttribute === 'function' ? element.getAttribute('id') : element.id;
      if (id === key) {
        return { found: true, value: element };
      }
    }
    for (index = 0; index < elements.length; index++) {
      var named = elements[index];
      if (named === null || named === undefined) {
        continue;
      }
      var local = String(named.localName ?? '').toLowerCase();
      var attr = typeof named.getAttribute === 'function' ? named.getAttribute('name') : named.name;
      if (attr !== key) {
        continue;
      }
      if (
        (local === 'iframe' || local === 'frame') &&
        named.contentWindow !== null &&
        named.contentWindow !== undefined
      ) {
        return { found: true, value: named.contentWindow };
      }
      if (local === 'embed' || local === 'form' || local === 'img' || local === 'object') {
        return { found: true, value: named };
      }
    }
    return { found: false };
  }
  var namedHost = zipHost as unknown as {
    __zipResolveGlobal?: (key: string) => unknown;
  };
  var resolvingGlobal = false;
  function resolveMissingGlobal(key: PropertyKey): unknown {
    if (typeof key !== 'string' || typeof namedHost.__zipResolveGlobal !== 'function') {
      return undefined;
    }
    if (resolvingGlobal) {
      return undefined;
    }
    resolvingGlobal = true;
    try {
      return namedHost.__zipResolveGlobal(key);
    } catch (error) {
      return undefined;
    } finally {
      resolvingGlobal = false;
    }
  }
  function namedVisible(key: string): boolean {
    var proto = Object.getPrototypeOf(namedTarget) as object | null;
    return proto === null ? true : !Reflect.has(proto, key);
  }
  function namedOwn(key: PropertyKey): PropertyDescriptor | undefined {
    if (typeof key === 'symbol') {
      return Reflect.getOwnPropertyDescriptor(namedTarget, key);
    }
    var name = String(key);
    if (!namedVisible(name)) {
      return undefined;
    }
    var found = namedValue(name);
    if (!found.found) {
      return undefined;
    }
    return { value: found.value, writable: true, enumerable: false, configurable: true };
  }
  var namedHandler: ProxyHandler<object> = {
    getPrototypeOf: function (target) {
      return Object.getPrototypeOf(target);
    },
    setPrototypeOf: function (target, proto) {
      return proto === Object.getPrototypeOf(target);
    },
    preventExtensions: function () {
      return false;
    },
    isExtensible: function (target) {
      return Reflect.isExtensible(target);
    },
    getOwnPropertyDescriptor: function (_target, key) {
      return namedOwn(key);
    },
    defineProperty: function () {
      return false;
    },
    deleteProperty: function () {
      return false;
    },
    has: function (target, key) {
      if (namedOwn(key) !== undefined) {
        return true;
      }
      if (Reflect.has(target, key)) {
        return true;
      }
      return resolveMissingGlobal(key) !== undefined;
    },
    get: function (target, key, receiver) {
      if (typeof key === 'string' && namedVisible(key) && namedOwn(key) !== undefined) {
        return namedOwn(key)?.value;
      }
      var inherited = Reflect.get(target, key, receiver);
      if (inherited !== undefined) {
        return inherited;
      }
      return resolveMissingGlobal(key);
    },
    set: function (target, key, value, receiver) {
      if (receiver === namedProxy) {
        if (key === '__proto__') {
          throw new TypeError('Cannot set the prototype of WindowProperties.');
        }
        return false;
      }
      var desc = namedOwn(key);
      if (desc === undefined) {
        var proto = Object.getPrototypeOf(target) as object | null;
        return proto === null ? true : Reflect.set(proto, key, value, receiver);
      }
      if (desc.set !== undefined || desc.get !== undefined) {
        if (desc.set === undefined) {
          return false;
        }
        desc.set.call(receiver, value);
        return true;
      }
      if (desc.writable !== true) {
        return false;
      }
      return Reflect.defineProperty(receiver as object, key, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    ownKeys: function (target) {
      return Reflect.ownKeys(target);
    },
  };
  var namedProperties = new Proxy(namedTarget, namedHandler);
  var namedProxy = namedProperties;
  var Window = function Window() {};
  Window.prototype = WindowProto;
  Object.setPrototypeOf(WindowProto, namedProperties);
  Object.defineProperty(WindowProto, 'constructor', {
    value: Window,
    writable: true,
    configurable: true,
  });
  // WebIDL marks a global interface prototype object as an immutable
  // prototype exotic object; a non-extensible object refuses a new prototype.
  Object.preventExtensions(WindowProto);
  Object.defineProperty(globalThis, 'Window', {
    value: Window,
    writable: true,
    configurable: true,
  });

  // `window.stop()` stops the open loads of the document; the asynchronous
  // requests of the page receive their abort events in a later task.
  Object.defineProperty(view, 'stop', {
    value: function stop() {
      stopAllXhr();
      if (typeof windowState(globalThis)['navigationStop'] === 'function') {
        (windowState(globalThis)['navigationStop'] as (...args: unknown[]) => unknown)();
      }
    },
    writable: true,
    configurable: true,
  });
})();
