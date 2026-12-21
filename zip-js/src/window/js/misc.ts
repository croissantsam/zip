  // `navigator.cookieEnabled` says whether the document may store a cookie.
  // A frame without cookie access keeps the legacy answer, true, because its
  // write is refused by the sandbox rather than ignored.
  if (globalThis.navigator === undefined) {
    Object.defineProperty(view, 'navigator', {
      value: {},
      writable: true,
      configurable: true
    });
  }
  Object.defineProperty(globalThis.navigator, 'cookieEnabled', {
    get: function () { return true; },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(globalThis.navigator, 'sendBeacon', {
    value: function sendBeacon(url: string) {
      if (typeof globalThis.__zipSendBeacon === 'function') {
        return globalThis.__zipSendBeacon(url);
      }
      return false;
    },
    writable: true,
    configurable: true
  });

  // The window is an instance of `Window`, whose prototype inherits
  // `EventTarget`, as the interfaces of a browser chain.
  var WindowProto = Object.create(Object.getPrototypeOf(globalThis));
  var Window = function Window() {};
  Window.prototype = WindowProto;
  Object.defineProperty(WindowProto, 'constructor', {
    value: Window, writable: true, configurable: true
  });
  Object.setPrototypeOf(globalThis, WindowProto);
  Object.defineProperty(globalThis, 'Window', {
    value: Window, writable: true, configurable: true
  });

  // `window.stop()` stops the open loads of the document; the asynchronous
  // requests of the page receive their abort events in a later task.
  Object.defineProperty(view, 'stop', {
    value: function stop() {
      if (typeof globalThis.__zipXhrStopAll === 'function') {
        globalThis.__zipXhrStopAll();
      }
      if (typeof globalThis.__zipNavigationStop === 'function') {
        globalThis.__zipNavigationStop();
      }
    },
    writable: true,
    configurable: true
  });
})();
