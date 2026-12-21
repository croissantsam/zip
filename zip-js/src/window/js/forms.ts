  Object.defineProperty(view, '__zipOpenFormTarget', {
    value: function openFormTarget(target: unknown, href: unknown, referrer: unknown, policy: unknown) {
      var name = String(target);
      var opened = OPENED[name];
      if (opened !== undefined && opened.closed !== true) return opened;
      var id = Number(globalThis.__zipWindowOpen(href, name, ''));
      if (!(id >= 0)) return null;
      var proxy = windowProxy(new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(id, href, name, view, referrer, policy));
      OPENED[name] = proxy;
      return proxy;
    },
    writable: false,
    configurable: true
  });

  Object.defineProperty(view, 'close', {
    value: function close() {
      closedHere = true;
      globalThis.__zipWindowClose(-1);
    },
    writable: true,
    configurable: true
  });

