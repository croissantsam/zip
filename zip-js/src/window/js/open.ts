  Object.defineProperty(view, 'open', {
    value: function open(url: unknown, target: unknown, features: unknown) {
      if (typeof globalThis.__zipUnloading === 'function' &&
          globalThis.__zipUnloading()) {
        return null;
      }
      var href = url === undefined || url === null ? 'about:blank' : String(url);
      var name = target === undefined || target === null ? '_blank' : String(target);
      var windowFeatures = features === undefined || features === null ? '' : String(features);
      var lowered = name.toLowerCase();
      var trimmedHref = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
      if (trimmedHref.slice(0, 11).toLowerCase() === 'javascript:') {
        var cspDocument = globalThis.document || null;
        if (cspDocument && typeof globalThis.__zipCSPAllowInline === 'function' &&
            globalThis.__zipCSPAllowInline(
              cspDocument, 'javascript', null, trimmedHref,
              {sample: trimmedHref}) === false) {
          return null;
        }
        var jsSource = trimmedHref.slice(11);
        try {
          jsSource = decodeURIComponent(jsSource);
        } catch (error) {}
        try {
          var trusted = globalThis.__zipEvalTrusted;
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
          if (targetWindow !== view &&
              typeof targetWindow.__zipNavigationNavigate === 'function') {
            var targetHref = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                targetHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            targetWindow.__zipNavigationNavigate(targetHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null
            });
          } else if (typeof view.__zipNavigationNavigate === 'function' &&
              url !== undefined && url !== null) {
            var selfHref = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                selfHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            view.__zipNavigationNavigate(selfHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null
            });
          }
          return targetWindow;
        }
      } else {
        var opened = OPENED[name];
        if (opened !== undefined && opened.closed !== true) return opened;
        if (typeof globalThis.__zipFrameWindowByName === 'function') {
          var frameWindow = globalThis.__zipFrameWindowByName(name) as unknown as {
            __zipNavigationNavigate?: (href: string, options: Record<string, unknown>) => void;
            location?: { href: string };
          } | null | undefined;
          if (frameWindow !== null && frameWindow !== undefined) {
            var absolute = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                absolute = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            if (typeof frameWindow.__zipNavigationNavigate === 'function') {
              frameWindow.__zipNavigationNavigate(absolute, {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: false,
                sourceElement: null
              });
            } else if (frameWindow.location) {
              frameWindow.location.href = absolute;
            }
            return frameWindow;
          }
        }
      }
      var id = Number(globalThis.__zipWindowOpen(href, name, windowFeatures));
      if (!(id >= 0)) {
        return null;
      }
      // A reserved target such as `_blank` never names a window.
      var windowName = lowered === '_blank' ? '' : name;
      var proxy = windowProxy(new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(id, href, windowName, view));
      if (lowered !== '_blank') OPENED[name] = proxy;
      return proxy;
    },
    writable: true,
    configurable: true
  });

  // Opens or reuses the top-level window that a form submission names with a
  // non-reserved target. The window remembers the referrer of the navigation
  // request that created it, as a form submission's request does.
