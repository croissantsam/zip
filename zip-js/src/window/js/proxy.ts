  function WindowProxy(this: WindowProxyState, id: number, href: unknown, name: unknown, opener: unknown, referrer?: unknown, policy?: unknown) {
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
        toString: function () { return href; }
      },
      writable: false,
      configurable: true
    });
    // The `opener` of a window proxy is an own accessor, and the first write
    // replaces it with a data property, as the WindowProxy object does.
    Object.defineProperty(this, 'opener', {
      get: function (this: WindowProxyState) { return this.__zipWindowOpener; },
      enumerable: true,
      configurable: true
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
              try { (made as unknown as { __zipDefaultView?: unknown }).__zipDefaultView = proxy; } catch (error) {}
            }
          }
          proxy.__zipDocument = made;
        }
        return proxy.__zipDocument;
      },
      configurable: true
    });

    // A proxy delivers `message` to its own listeners: the page that holds it
    // is the only realm it has.
    Object.defineProperty(this, 'postMessage', {
      value: function postMessage(data: unknown, targetOrigin: unknown) {
        var init = {
          data: data,
          origin: targetOrigin === undefined || targetOrigin === null
            ? '' : String(targetOrigin),
          source: view
        };
        var deliver = function () {
          var event = new MessageEvent('message', init as unknown as MessageEventInit);
          dispatchMessage(proxy, event);
        };
        if (typeof setTimeout === 'function') setTimeout(deliver, 0);
        else deliver();
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'addEventListener', {
      value: function addEventListener(type: string, listener: unknown) {
        if (listener === null || listener === undefined) return;
        var list = listenersOf(proxy, type);
        if (list.indexOf(listener) < 0) list.push(listener);
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'removeEventListener', {
      value: function removeEventListener(type: string, listener: unknown) {
        var list = listenersOf(proxy, type);
        var index = list.indexOf(listener);
        if (index >= 0) list.splice(index, 1);
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'onmessage', {
      get: function () { return proxy.__zipOnMessage; },
      set: function (value: unknown) { proxy.__zipOnMessage = value; },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(this, 'onload', {
      get: function () { return proxy.__zipOnload; },
      set: function (value: unknown) { proxy.__zipOnload = value; },
      enumerable: true,
      configurable: true
    });
    // The document of an opened window finishes loading in a later task.
    if (typeof setTimeout === 'function') {
      setTimeout(function () {
        if (proxy.__zipClosed === true) return;
        var event: Event | { type: string; target: WindowProxyState };
        try { event = new Event('load'); }
        catch (error) { event = { type: 'load', target: proxy }; }
        try { Object.defineProperty(event, 'target', { value: proxy }); }
        catch (error) {}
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
            value: value, writable: true, enumerable: true, configurable: true
          });
          return true;
        }
        (target as unknown as Record<string | symbol, unknown>)[key] = value;
        return true;
      }
    }) as WindowProxyState;
  }

  ['window', 'self', 'top', 'parent'].forEach(function (name: string) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function (this: WindowProxyState) { return this; },
      configurable: true
    });
  });

