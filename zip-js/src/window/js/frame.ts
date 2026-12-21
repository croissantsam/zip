  Object.defineProperty(view, 'name', {
    get: function () { return String(globalThis.__zipWindowName()); },
    set: function (value) { globalThis.__zipSetWindowName(String(value)); },
    configurable: true
  });

  Object.defineProperty(view, 'closed', {
    get: function () {
      if (closedHere) {
        return true;
      }
      return globalThis.__zipWindowClosed(-1) === true;
    },
    configurable: true
  });

  Object.defineProperty(view, 'opener', {
    get: function () {
      // The getter of the page also serves a window proxy: called on one, it
      // answers the opener the proxy keeps inside it.
      if (this !== null && this !== undefined && this.__zipWindowId !== undefined) {
        return this.__zipWindowOpener;
      }
      var id = Number(globalThis.__zipWindowOpener());
      if (!(id >= 0)) {
        return null;
      }
      return windowProxy(new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(id, '', '', null));
    },
    configurable: true
  });

  // `window.length` is [Replaceable]: a page may assign to it and read the
  // value back, as the SVGLength cases do to keep a length in a short name.
  var lengthOverride: unknown;
  Object.defineProperty(view, 'length', {
    get: function () {
      if (lengthOverride !== undefined) return lengthOverride;
      if (typeof globalThis.__zipDocumentFrameCount === 'function') {
        return count(globalThis.__zipDocumentFrameCount());
      }
      return count(globalThis.__zipFrameCount());
    },
    set: function (value: unknown) { lengthOverride = value; },
    configurable: true
  });

  // The four target keywords, and only them: any other name that starts with
  // `_` names a window, so `_current` is a normal name.
  var RESERVED_TARGETS: Record<string, boolean> = {
    '_blank': true, '_self': true, '_parent': true, '_top': true
  };
  // A named window that this page opened answers the same proxy object on a
  // later call with the same name, as a browsing context group does.
  var OPENED: Record<string, WindowProxyState> = Object.create(null) as Record<string, WindowProxyState>;

