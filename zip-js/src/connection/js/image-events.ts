  function fireImageEvent(node: ConnNode, type: string): void {
    var document = (node.ownerDocument || globalThis.document) as ConnDocument;
    var view = document === null || document === undefined
      ? null : document.defaultView as unknown as ConnView | null;
    if (typeof node.dispatchEvent === 'function') {
      node.dispatchEvent(new Event(type));
    }
    if (type === 'load') {
      var handler = node.onload;
      if (typeof handler === 'function') {
        try {
          if (typeof globalThis.__zipInvokeEventHandler === 'function') {
            globalThis.__zipInvokeEventHandler(handler, node, new Event('load'));
          } else {
            (handler as (...args: unknown[]) => unknown).call(node, new Event('load'));
          }
        } catch (error) {
          report(error, view);
        }
      }
    }
  }
  // Reports whether a `loading=lazy` image is not rendered or lies below the
  // viewport, so its request waits for a later scroll or render change.
  function lazyImageDeferred(node: ConnNode): boolean {
    var loading = node.getAttribute('loading');
    if (loading === null || String(loading).trim().toLowerCase() !== 'lazy') {
      return false;
    }
    // A disconnected lazy image waits until a later connection or scroll.
    if (node.isConnected !== true) {
      return true;
    }
    var document = (node.ownerDocument || globalThis.document) as ConnDocument;
    var view = (document && document.defaultView
      ? document.defaultView : globalThis) as unknown as ConnView;
    function styleOf(el: ConnNode): CSSStyleDeclaration | null {
      try {
        var getter = view && typeof view.getComputedStyle === 'function'
          ? view.getComputedStyle : globalThis.getComputedStyle;
        return typeof getter === 'function'
          ? (getter as (this: unknown, el: ConnNode) => CSSStyleDeclaration | null).call(view, el)
          : null;
      } catch (error) {
        return null;
      }
    }
    function notRendered(el: ConnNode | null | undefined): boolean {
      if (el === null || el === undefined || el.nodeType !== 1) return false;
      var style = styleOf(el);
      return style !== null && String(style.display).toLowerCase() === 'none';
    }
    var current: ConnNode | null | undefined = node;
    while (current && current.nodeType === 1) {
      if (notRendered(current)) return true;
      current = current.parentElement;
    }
    var frame = view && view.frameElement;
    while (frame && frame.nodeType === 1) {
      var frameView = (frame.ownerDocument && frame.ownerDocument.defaultView) as unknown as ConnView | null;
      if (frameView && frameView !== view && typeof frameView.getComputedStyle === 'function') {
        var frameStyle: CSSStyleDeclaration | null = null;
        try { frameStyle = frameView.getComputedStyle(frame); } catch (error) {}
        if (frameStyle !== null && String(frameStyle.display).toLowerCase() === 'none') {
          return true;
        }
      }
      if (notRendered(frame)) return true;
      frame = frameView && frameView.frameElement;
    }
    var offset = 0;
    var element: ConnNode | null | undefined = node;
    while (element && element.nodeType === 1) {
      var sibling = element.previousElementSibling;
      while (sibling) {
        var style = styleOf(sibling);
        if (style !== null) {
          var display = String(style.display || '').toLowerCase();
          // Inline-level siblings share lines rather than stacking, so their
          // heights do not push the image past the viewport.
          if (display !== 'inline' && display !== 'inline-block' &&
              display !== 'inline-flex' && display !== 'inline-grid') {
            var height = parseFloat(style.height);
            if (height > 0) offset += height;
          }
        }
        sibling = sibling.previousElementSibling;
      }
      element = element.parentElement;
    }
    var viewport = view && typeof view.innerHeight === 'number' ? view.innerHeight : 768;
    return offset > viewport;
  }
  function loadedImageMap(): Record<string, Uint8Array> {
    var root = globalThis as unknown as { __zipLoadedImages?: unknown };
    try {
      if ((globalThis as unknown as { top?: unknown }).top &&
          (globalThis as unknown as { top?: typeof globalThis }).top !== globalThis) {
        root = (globalThis as unknown as { top: typeof globalThis }).top as unknown as { __zipLoadedImages?: unknown };
      }
    } catch (error) {}
    var map = root.__zipLoadedImages;
    if (map === undefined || map === null || typeof map !== 'object') {
      map = Object.create(null);
      try { root.__zipLoadedImages = map; } catch (error) {}
    }
    return map as Record<string, Uint8Array>;
  }
  // SVG `use` external references: a local `#id` reference reports nothing,
  // while an external SVG that parses reports `load` and a missing or broken
  // one reports `error`.
  var USE_STATE = new WeakMap<object, number>();
  var USE_SEQ = 0;
  function svgUseHref(node: ConnNode): string | null {
    var href = null;
    try { href = node.getAttribute('href'); } catch (error) { href = null; }
    if (href === null || href === undefined) {
      try {
        href = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      } catch (error) { href = null; }
    }
    if (href === null || href === undefined) {
      try { href = node.getAttribute('xlink:href'); } catch (error) { href = null; }
    }
    if (href === null || href === undefined) return null;
    return String(href).trim();
  }
  function fireUseEvent(node: ConnNode, type: string): void {
    var document_ = (node.ownerDocument || globalThis.document) as ConnDocument;
    var view = document_ === null || document_ === undefined
      ? null : document_.defaultView as unknown as ConnView | null;
    try {
      if (typeof node.dispatchEvent === 'function') {
        node.dispatchEvent(new Event(type));
      }
    } catch (error) { report(error, view); }
    var handler = (node as unknown as Record<string, unknown>)['on' + type];
    if (typeof handler === 'function') {
      try {
        if (typeof globalThis.__zipInvokeEventHandler === 'function') {
          globalThis.__zipInvokeEventHandler(handler, node, new Event(type));
        } else {
          (handler as (...args: unknown[]) => unknown).call(node, new Event(type));
        }
      } catch (error) { report(error, view); }
    }
  }
  function startUseLoad(node: ConnNode): void {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
        node.localName !== 'use' || node.namespaceURI !== SVG) {
      return;
    }
    if (node.isConnected !== true) return;
    var href = svgUseHref(node);
    USE_SEQ += 1;
    var seq = USE_SEQ;
    USE_STATE.set(node, seq);
    function current() { return USE_STATE.get(node) === seq; }
    if (href === null || href === '' || href.charAt(0) === '#') {
      return;
    }
    var document_ = (node.ownerDocument || globalThis.document) as ConnDocument;
    var base = document_ && document_.baseURI ? document_.baseURI :
      (globalThis.location && globalThis.location.href ? globalThis.location.href : '');
    function scheduleEvent(type: string): void {
      // A document that changes the reference in the same task cancels the
      // event of the request that was in flight.
      setTimeout(function () {
        if (current()) fireUseEvent(node, type);
      }, 0);
    }
    var url: string | null = null;
    try { url = new URL(href, base).href; } catch (error) {
      scheduleEvent('error');
      return;
    }
    if (url!.indexOf('data:') === 0) {
      Promise.resolve().then(function () { scheduleEvent('error'); });
      return;
    }
    if (typeof globalThis.fetch !== 'function') {
      scheduleEvent('error');
      return;
    }
    try {
      fetch(url as string).then(function (response): void | Promise<void> {
        if (!current()) return;
        if (!response || !response.ok) {
          scheduleEvent('error');
          return;
        }
        var contentType = '';
        try {
          contentType = response.headers && typeof response.headers.get === 'function'
            ? String(response.headers.get('content-type') || '') : '';
        } catch (error) { contentType = ''; }
        if (contentType.toLowerCase().indexOf('image/svg+xml') < 0) {
          scheduleEvent('error');
          return;
        }
        if (typeof response.text === 'function') {
          return response.text().then(function (text) {
            if (!current()) return;
            if (String(text).indexOf('<svg') < 0) scheduleEvent('error');
            else scheduleEvent('load');
          }, function () {
            if (current()) scheduleEvent('error');
          });
        }
        scheduleEvent('load');
      }, function () {
        if (current()) scheduleEvent('error');
      });
    } catch (error) {
      if (current()) scheduleEvent('error');
    }
  }

