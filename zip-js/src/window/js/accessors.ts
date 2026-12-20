  Object.defineProperty(WindowProxy.prototype, 'closed', {
    get: function () {
      if (this.__zipClosed === true) return true;
      return globalThis.__zipWindowClosed(this.__zipWindowId) === true;
    },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'name', {
    get: function () { return this.__zipWindowName; },
    set: function (value) { this.__zipWindowName = String(value); },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'opener', {
    get: function () { return this.__zipWindowOpener; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'length', {
    get: function () { return 0; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'open', {
    value: function open(url, target, features) {
      return globalThis.open(url, target, features);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'close', {
    value: function close() {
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
    value: function requestAnimationFrame(callback) {
      var target = this;
      var run = function (time) {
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
    value: function cancelAnimationFrame(id) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id);
      }
    },
    writable: true,
    configurable: true
  });

