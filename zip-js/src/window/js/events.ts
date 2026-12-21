
(function () {
  'use strict';

  if ((globalThis as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled === true) {
    return;
  }
  (globalThis as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled = true;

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
        else if (listener !== null && typeof listener === 'object' &&
                 typeof (listener as ListenerObject).handleEvent === 'function') {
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
    defs: true, desc: true, metadata: true, title: true, symbol: true,
    pattern: true, marker: true, mask: true, clipPath: true, filter: true,
    linearGradient: true, radialGradient: true, style: true, script: true,
    animate: true, animateMotion: true, animateTransform: true, set: true
  };

  function isFocusable(element: Element | null | undefined): boolean {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    var ns = element.namespaceURI;
    var localName = element.localName;
    if (ns === 'http://www.w3.org/2000/svg' &&
        SVG_NEVER_RENDERED[localName] === true) {
      return false;
    }
    if (typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute === 'function' &&
        (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('tabindex')) {
      return true;
    }
    var name = localName;
    if (name === 'a' || name === 'area') {
      return typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute === 'function' &&
        (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('href');
    }
    if (ns === 'http://www.w3.org/2000/svg') return false;
    return name === 'button' || name === 'input' || name === 'select' ||
      name === 'textarea' || name === 'iframe' || name === 'summary';
  }

  var AUTOFOCUS_SEEN = new WeakSet<Element>();

  // Applies the autofocus attribute of a connected element once its document
  // has reached a stable state, as a browser does before the first frame.
  function processAutofocus(document: Document | null | undefined) {
    if (document === null || document === undefined ||
        typeof document.querySelectorAll !== 'function') {
      return;
    }
    var candidates: ArrayLike<Element> = [];
    try {
      candidates = document.querySelectorAll('[autofocus]');
    } catch (error) {
      return;
    }
    for (var index = 0; index < candidates.length; index++) {
      var element = candidates[index]!;
      if (AUTOFOCUS_SEEN.has(element)) continue;
      if (element.isConnected !== true || !isFocusable(element)) continue;
      AUTOFOCUS_SEEN.add(element);
      if (typeof (element as Element & { focus?: () => void }).focus === 'function') {
        (element as Element & { focus(): void }).focus();
      }
      return;
    }
  }

  (globalThis as unknown as { __zipProcessAutofocus: unknown }).__zipProcessAutofocus = processAutofocus;

  // The text of a `data:text/html` address, or null for any other address.
