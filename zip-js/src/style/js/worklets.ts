  // A parsed element keeps `Element.prototype`, so the accessor sits there
  // and checks the name of the element.
  Object.defineProperty(Element.prototype, 'sheet', {
    get: function () {
      requireElement(this);
      if (this.localName === 'style') return styleSheetFor(this);
      if (this.localName === 'link') {
        var sheet = LINK_SHEETS.get(this);
        return sheet === undefined ? null : sheet;
      }
      return null;
    },
    enumerable: true,
    configurable: true
  });

  function workletDataText(href: string): string | null {
    var comma = href.indexOf(',');
    if (comma < 0) return null;
    var meta = href.slice(5, comma);
    var body = href.slice(comma + 1);
    try {
      if (meta.indexOf(';base64') >= 0) return atob(body);
      return decodeURIComponent(body);
    } catch (error) {
      return null;
    }
  }

  function workletAbortError() {
    return new DOMException('The worklet module could not be loaded', 'AbortError');
  }

  function workletImportsAllowed(text: unknown, base: string, doc: Document | null): boolean {
    if (typeof text !== 'string' || !doc) {
      return true;
    }
    var pattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    var match;
    while ((match = pattern.exec(text)) !== null) {
      var target;
      try {
        target = new URL(match[1]!, base).href;
      } catch (error) {
        continue;
      }
      if (typeof globalThis.__zipMixedContentURL === 'function' &&
          globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
        return false;
      }
      if (typeof globalThis.__zipCSPAllowFetch === 'function' &&
          globalThis.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false) {
        return false;
      }
    }
    return true;
  }

  function workletFetch(href: string, doc: Document | null): PromiseLike<unknown> {
    var check = function (next: string): boolean {
      if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
          globalThis.__zipCSPAllowFetch(doc, 'script-src', next, {}) === false) {
        return false;
      }
      return true;
    };
    interface WorkletFetchResponse {
      ok?: boolean;
      text?: () => PromiseLike<unknown>;
    }
    if (typeof globalThis.__zipFetchScript === 'function') {
      return (globalThis.__zipFetchScript(href, {
        method: 'GET', mode: 'no-cors', credentials: 'same-origin'
      }, check) as Promise<WorkletFetchResponse>).then(function (response) {
        if (!response || response.ok === false) {
          throw workletAbortError();
        }
        if (typeof response.text === 'function') {
          return response.text().then(function (text) {
            if (!workletImportsAllowed(text, href, doc)) {
              throw workletAbortError();
            }
            return undefined;
          });
        }
        return undefined;
      }, function () {
        throw workletAbortError();
      });
    }
    return Promise.resolve();
  }

  function workletAddModule(url: unknown): PromiseLike<unknown> {
    var doc = typeof document === 'undefined' ? null : document;
    var base = doc && (doc.URL || doc.baseURI) ||
      (typeof location === 'object' && location && location.href) || '';
    var href: string;
    try {
      href = new URL(String(url), base).href;
    } catch (error) {
      try {
        href = new URL(String(url)).href;
      } catch (fallbackError) {
        return Promise.reject(new TypeError('Failed to load worklet module'));
      }
    }
    if (typeof globalThis.__zipMixedContentURL === 'function' &&
        globalThis.__zipMixedContentURL(href, 'script', doc) === null) {
      return Promise.reject(workletAbortError());
    }
    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(doc, 'script-src', href, {}) === false) {
      return Promise.reject(new TypeError('Failed to load worklet module'));
    }
    if (href.indexOf('data:') === 0) {
      var text = workletDataText(href);
      if (text === null) return Promise.resolve();
      var match = /import\s+['"]([^'"]+)['"]/.exec(text);
      if (!match) return Promise.resolve();
      var target;
      try {
        target = new URL(match[1]!, base).href;
      } catch (error) {
        return Promise.reject(new TypeError('Failed to load worklet module'));
      }
      if (typeof globalThis.__zipMixedContentURL === 'function' &&
          globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
        return Promise.reject(workletAbortError());
      }
      if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
          globalThis.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false) {
        return Promise.reject(new TypeError('Failed to load worklet module'));
      }
      return workletFetch(target, doc);
    }
    if (href.indexOf('blob:') === 0) {
      var blob = typeof globalThis.__zipObjectUrl === 'function'
        ? (globalThis.__zipObjectUrl(href) as { text?: () => PromiseLike<unknown> } | undefined) : undefined;
      if (!blob || typeof blob.text !== 'function') return Promise.resolve();
      return blob.text().then(function (text) {
        if (!workletImportsAllowed(text, href, doc)) {
          throw workletAbortError();
        }
        return undefined;
      }, function () {
        throw workletAbortError();
      });
    }
    return workletFetch(href, doc);
  }

  function makeWorklet(name: string): { addModule: (url: unknown) => PromiseLike<unknown> } {
    var worklet = {
      addModule: function addModule(url: unknown) { return workletAddModule(url); }
    };
    Object.defineProperty(worklet, Symbol.toStringTag, {
      value: name, configurable: true
    });
    return worklet;
  }

  if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
    (globalThis as unknown as { CSS: Record<string, unknown> }).CSS = {};
  }
  if ((globalThis.CSS as unknown as { paintWorklet?: unknown }).paintWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'paintWorklet', {
      value: makeWorklet('PaintWorklet'), enumerable: true, configurable: true
    });
  }
  if ((globalThis.CSS as unknown as { layoutWorklet?: unknown }).layoutWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'layoutWorklet', {
      value: makeWorklet('LayoutWorklet'), enumerable: true, configurable: true
    });
  }
  if ((globalThis.CSS as unknown as { animationWorklet?: unknown }).animationWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'animationWorklet', {
      value: makeWorklet('AnimationWorklet'), enumerable: true, configurable: true
    });
  }
})();
