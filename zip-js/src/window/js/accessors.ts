  Object.defineProperty(WindowProxy.prototype, 'closed', {
    get: function (this: WindowProxyState) {
      if (this.__zipClosed === true) return true;
      return globalThis.__zipWindowClosed(this.__zipWindowId) === true;
    },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'name', {
    get: function (this: WindowProxyState) { return this.__zipWindowName; },
    set: function (this: WindowProxyState, value: unknown) { this.__zipWindowName = String(value); },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'opener', {
    get: function (this: WindowProxyState) { return this.__zipWindowOpener; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'length', {
    get: function () { return 0; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'open', {
    value: function open(url: string | URL, target?: string, features?: string) {
      return globalThis.open(url, target, features);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'close', {
    value: function close(this: WindowProxyState) {
      this.__zipClosed = true;
      globalThis.__zipWindowClose(this.__zipWindowId);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(WindowProxy.prototype, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(view, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(view, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'requestAnimationFrame', {
    value: function requestAnimationFrame(this: WindowProxyState, callback: ((time: number) => void) | null) {
      var target: WindowProxyState = this;
      var run = function (time: number) {
        try { processAutofocus(target.document); } catch (error) {}
        if (typeof callback === 'function') callback.call(globalThis, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () { run(Date.now()); }, 0);
      }
      run(Date.now());
      return 0;
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'cancelAnimationFrame', {
    value: function cancelAnimationFrame(id: number) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id);
      }
    },
    writable: true,
    configurable: true
  });

