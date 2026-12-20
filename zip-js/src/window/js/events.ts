
(function () {
  'use strict';

  if ((globalThis as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled === true) {
    return;
  }
  (globalThis as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled = true;

  var view = globalThis;
  var closedHere = false;

  // The listeners of a window proxy. A proxy is not an EventTarget of the
  // bindings, because those need a node of the tree, so it keeps its own list.
  var LISTENERS = new WeakMap();

  function listenersOf(target, type) {
    var byType = LISTENERS.get(target);
    if (byType === undefined) {
      byType = Object.create(null);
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

  function dispatchWindowEvent(target, type, event) {
    var list = listenersOf(target, type).slice();
    for (var index = 0; index < list.length; index++) {
      var listener = list[index];
      try {
        if (typeof listener === 'function') listener.call(target, event);
        else if (listener !== null && typeof listener === 'object' &&
                 typeof listener.handleEvent === 'function') {
          listener.handleEvent(event);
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

  function dispatchMessage(target, event) {
    dispatchWindowEvent(target, 'message', event);
  }

  // Never-rendered SVG elements cannot take focus, even with a tabindex.
  var SVG_NEVER_RENDERED = {
    defs: true, desc: true, metadata: true, title: true, symbol: true,
    pattern: true, marker: true, mask: true, clipPath: true, filter: true,
    linearGradient: true, radialGradient: true, style: true, script: true,
    animate: true, animateMotion: true, animateTransform: true, set: true
  };

  function isFocusable(element) {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    var ns = element.namespaceURI;
    if (ns === 'http://www.w3.org/2000/svg' &&
        SVG_NEVER_RENDERED[element.localName] === true) {
      return false;
    }
    if (typeof element.hasAttribute === 'function' &&
        element.hasAttribute('tabindex')) {
      return true;
    }
    var name = element.localName;
    if (name === 'a' || name === 'area') {
      return typeof element.hasAttribute === 'function' &&
        element.hasAttribute('href');
    }
    if (ns === 'http://www.w3.org/2000/svg') return false;
    return name === 'button' || name === 'input' || name === 'select' ||
      name === 'textarea' || name === 'iframe' || name === 'summary';
  }

  var AUTOFOCUS_SEEN = new WeakSet();

  // Applies the autofocus attribute of a connected element once its document
  // has reached a stable state, as a browser does before the first frame.
  function processAutofocus(document) {
    if (document === null || document === undefined ||
        typeof document.querySelectorAll !== 'function') {
      return;
    }
    var candidates = [];
    try {
      candidates = document.querySelectorAll('[autofocus]');
    } catch (error) {
      return;
    }
    for (var index = 0; index < candidates.length; index++) {
      var element = candidates[index];
      if (AUTOFOCUS_SEEN.has(element)) continue;
      if (element.isConnected !== true || !isFocusable(element)) continue;
      AUTOFOCUS_SEEN.add(element);
      if (typeof element.focus === 'function') {
        element.focus();
      }
      return;
    }
  }

  globalThis.__zipProcessAutofocus = processAutofocus;

  // The text of a `data:text/html` address, or null for any other address.
