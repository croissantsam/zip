  type StyleDocument = Document;
  type StyleElement = Element & {
    __zipParserInserted?: boolean;
    __zipCSPInlineChecked?: string;
    __zipCSPBlockedStyle?: boolean;
    onload?: ((this: unknown, event: Event) => unknown) | null;
    onerror?: ((this: unknown, event: Event) => unknown) | null;
  };
  type StyleProcessingInstruction = ProcessingInstruction;
  interface CssFetchResponse {
    ok?: boolean;
    url?: string;
    headers?: { get?: (name: string) => string | null };
    text?: () => Promise<unknown>;
  }
  type CssFetcher = (url: string, init: unknown) => Promise<CssFetchResponse>;

  function cssResolve(value: unknown, base: unknown): string | null {
    var text = String(value).trim();
    if (text === '' || text.charAt(0) === '#' ||
        /^(?:data|blob|about|javascript):/i.test(text)) {
      return null;
    }
    try {
      return new globalThis.URL(text, (base as string) || undefined).href;
    } catch (error) {
      return null;
    }
  }

  function cssResponsePolicy(response: CssFetchResponse | null | undefined, fallback: string | null | undefined): string {
    try {
      if (response && response.headers &&
          typeof response.headers.get === 'function') {
        var raw = response.headers.get('referrer-policy');
        if (typeof raw === 'string' && raw !== '' &&
            typeof globalThis.__zipParseReferrerPolicy === 'function') {
          var parts = raw.split(',');
          var chosen: unknown = null;
          for (var index = 0; index < parts.length; index++) {
            var parsed = globalThis.__zipParseReferrerPolicy(parts[index]);
            if (parsed !== null && parsed !== undefined) chosen = parsed;
          }
          if (chosen !== null) return chosen as string;
        }
      }
    } catch (error) {}
    return fallback || '';
  }

  function cssFetcher(): CssFetcher | null {
    if (typeof globalThis.__zipFetchCss === 'function') {
      return globalThis.__zipFetchCss as unknown as CssFetcher;
    }
    return typeof globalThis.fetch === 'function' ? globalThis.fetch as unknown as CssFetcher : null;
  }

  function loadCssResource(url: string, referrer: unknown, policy: unknown): Promise<unknown> {
    var fetcher = cssFetcher();
    if (fetcher === null) return Promise.resolve();
    var init = {
      method: 'GET', mode: 'no-cors', credentials: 'omit',
      referrer: (referrer as string) || '', referrerPolicy: (policy as string) || ''
    };
    try {
      return fetcher(url, init).then(function (response) {
        if (response && typeof response.text === 'function') {
          return response.text().catch(function () {});
        }
        return undefined;
      }).catch(function () {});
    } catch (error) {
      return Promise.resolve();
    }
  }

  function loadCssSheet(url: string, referrer: unknown, policy: unknown, element?: StyleElement | null): Promise<{ text: string; url: string; policy: string } | null> {
    var fetcher = cssFetcher();
    if (fetcher === null) return Promise.resolve(null);
    interface CssFetchInit {
      method: string;
      mode: string;
      credentials: string;
      referrer: string;
      referrerPolicy: string;
      __zipCSPElement?: unknown;
    }
    var init: CssFetchInit = {
      method: 'GET', mode: 'no-cors', credentials: 'omit',
      referrer: (referrer as string) || '', referrerPolicy: (policy as string) || ''
    };
    if (element !== undefined && element !== null) {
      init.__zipCSPElement = element;
    }
    try {
      return fetcher(url, init).then(function (response) {
        if (!response || response.ok === false) return null;
        var sheetPolicy = cssResponsePolicy(response, policy as string | null | undefined);
        var finalUrl = typeof response.url === 'string' && response.url !== ''
          ? response.url : url;
        return response.text!().then(function (text) {
          return {
            text: text === null || text === undefined ? '' : String(text),
            url: finalUrl,
            policy: sheetPolicy
          };
        });
      }).catch(function () {
        return null;
      });
    } catch (error) {
      return Promise.resolve(null);
    }
  }

  function loadCssSheetSync(url: string, referrer: unknown, policy: unknown, element: unknown): { text: string; url: string; policy: string } | null {
    if (typeof globalThis.__zipFetchSync !== 'function') return null;
    var current = url;
    for (var hops = 0; hops < 20; hops++) {
      var answer = globalThis.__zipFetchSync('GET', current, '', null,
        'manual', referrer || '', policy || '', '', 'omit', 'no-cors',
        false, false, referrer || '');
      if (!answer) return null;
      var answerRow = answer as unknown[];
      var status = answerRow[1] as number;
      if (status >= 300 && status <= 399) {
        var location = '';
        var rows = String(answerRow[3] || '').split('\n');
        for (var row = 0; row < rows.length; row++) {
          var parts = rows[row]!.split('\u0000');
          if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
            location = parts[1]!;
            break;
          }
        }
        if (!location) return null;
        var next = cssResolve(location, current);
        if (next === null) return null;
        if (element !== undefined && element !== null &&
            typeof globalThis.__zipCSPAllowStyle === 'function' &&
            globalThis.__zipCSPAllowStyle(element, next, null) === false) {
          return null;
        }
        current = next;
        continue;
      }
      if (status < 200 || status >= 300) return null;
      return {
        text: String(answerRow[4] || ''),
        url: current,
        policy: (policy as string) || ''
      };
    }
    return null;
  }

  function triggerCssText(text: unknown, base: unknown, referrer: unknown, policy: unknown, depth: number): Promise<unknown> {
    if (typeof text !== 'string' || text === '') return Promise.resolve();
    var level = depth === undefined ? 0 : depth;
    if (level > 6) return Promise.resolve();
    var tasks: Promise<unknown>[] = [];
    var importPattern = /@import\s+(?:url\(\s*(?:'([^']*)'|"([^"]*)"|([^)\s]*))\s*\)|'([^']*)'|"([^"]*)")/gi;
    var match;
    while ((match = importPattern.exec(text)) !== null) {
      var raw = match[1] || match[2] || match[3] || match[4] || match[5] || '';
      var imported = cssResolve(raw, base);
      if (imported === null) continue;
      (function (importUrl) {
        tasks.push(loadCssSheet(importUrl, referrer, policy).then(function (sheet) {
          if (sheet === null) return undefined;
          return triggerCssText(sheet.text, sheet.url, sheet.url,
                                sheet.policy, level + 1);
        }));
      })(imported);
    }
    var rest = text.replace(/@import[^;]*(?:;|$)/gi, ' ');
    var fontFaces: string[] = [];
    var fontPattern = /@font-face\s*\{[^}]*\}/gi;
    var fontMatch;
    while ((fontMatch = fontPattern.exec(rest)) !== null) {
      fontFaces.push(fontMatch[0]);
    }
    var fontUrlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    for (var fontIndex = 0; fontIndex < fontFaces.length; fontIndex++) {
      var fontUrlMatch;
      while ((fontUrlMatch = fontUrlPattern.exec(fontFaces[fontIndex]!)) !== null) {
        var fontRaw = fontUrlMatch[1] !== undefined ? fontUrlMatch[1]
          : (fontUrlMatch[2] !== undefined ? fontUrlMatch[2] : fontUrlMatch[3]);
        var fontResolved = cssResolve(fontRaw, base);
        if (fontResolved !== null && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.document) {
          globalThis.__zipCSPAllowFetch(
            globalThis.document, 'font-src', fontResolved, {});
        }
      }
    }
    var urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    while ((match = urlPattern.exec(rest)) !== null) {
      var rawUrl = match[1] !== undefined ? match[1]
        : (match[2] !== undefined ? match[2] : match[3]);
      var resolved = cssResolve(rawUrl, base);
      if (resolved !== null) {
        tasks.push(loadCssResource(resolved, referrer, policy));
      }
    }
    return Promise.all(tasks).then(function () {});
  }

  function dispatchLinkEvent(link: StyleElement, type: string): void {
    try {
      var event = new Event(type);
      if (typeof link.dispatchEvent === 'function') {
        link.dispatchEvent(event);
      }
      var handler = type === 'load' ? link.onload : link.onerror;
      if (typeof handler === 'function') {
        if (typeof globalThis.__zipInvokeEventHandler === 'function') {
          globalThis.__zipInvokeEventHandler(handler, link, event);
        } else {
          handler.call(link, event);
        }
      }
    } catch (error) {}
  }

  function dispatchLinkLoad(link: StyleElement): void {
    dispatchLinkEvent(link, 'load');
  }

  globalThis.__zipProcessLink = function (link: StyleElement) {
    if (link === null || typeof link !== 'object' || link.nodeType !== 1 ||
        link.localName !== 'link' || link.isConnected !== true) {
      return;
    }
    if (isStylesheetLink(link) && isAlternateLink(link)) {
      var alternateTitle = link.getAttribute('title');
      if (alternateTitle === null || alternateTitle === undefined ||
          String(alternateTitle).trim() === '') {
        return;
      }
    }
    if (!isStylesheetLink(link)) {
      var rel = relTokens(link);
      if (rel.indexOf('prefetch') !== -1) {
        var prefetchOwner = link.ownerDocument;
        if (prefetchOwner === null || prefetchOwner === undefined ||
            prefetchOwner.defaultView === null || prefetchOwner.defaultView === undefined) {
          return;
        }
        if (PREFETCH_STARTED.has(link)) {
          return;
        }
        PREFETCH_STARTED.add(link);
        var prefetchHref = typeof link.getAttribute === 'function'
          ? link.getAttribute('href') : null;
        var prefetchInfo = cssPageInfo(link);
        var prefetchUrl = prefetchHref === null || prefetchHref === undefined
          ? '' : cssResolve(prefetchHref, prefetchInfo.base);
        if (prefetchUrl === null || prefetchUrl === '' ||
            typeof globalThis.fetch !== 'function') {
          Promise.resolve().then(function () {
            dispatchLinkEvent(link, 'error');
          });
          return;
        }
        Promise.resolve().then(function () {
          return globalThis.fetch(prefetchUrl as string, {
            method: 'GET', mode: 'no-cors', credentials: 'omit'
          });
        }).then(function () {
          dispatchLinkEvent(link, 'load');
        }, function () {
          dispatchLinkEvent(link, 'error');
        });
        return;
      }
      if (rel.indexOf('preload') !== -1) {
        var asValue = typeof link.getAttribute === 'function'
          ? link.getAttribute('as') : null;
        if (asValue !== null && asValue !== undefined) {
          var asName = String(asValue).trim().toLowerCase();
          var preloadDirective = asName === 'font' ? 'font-src'
            : asName === 'image' ? 'img-src'
            : asName === 'script' ? 'script-src'
            : asName === 'style' ? 'style-src'
            : asName === 'audio' || asName === 'video' || asName === 'track'
              ? 'media-src'
            : asName === 'document' || asName === 'iframe' ? 'frame-src'
            : asName === 'fetch' ? 'connect-src'
            : asName === 'manifest' ? 'manifest-src'
            : 'default-src';
          var preloadOwner = link.ownerDocument;
          var preloadInfo = cssPageInfo(link);
          var preloadHref = typeof link.getAttribute === 'function'
            ? link.getAttribute('href') : null;
          var preloadUrl = preloadHref === null || preloadHref === undefined
            ? '' : cssResolve(preloadHref, preloadInfo.base);
          var preloadAllowed = true;
          if (preloadUrl !== null && preloadUrl !== '' &&
              preloadOwner !== null && preloadOwner !== undefined &&
              typeof globalThis.__zipCSPAllowFetch === 'function') {
            preloadAllowed = globalThis.__zipCSPAllowFetch(
              preloadOwner, preloadDirective, preloadUrl,
              {element: link, effective: preloadDirective}) !== false;
          }
          Promise.resolve().then(function () {
            dispatchLinkEvent(link, preloadAllowed ? 'load' : 'error');
          });
        }
      }
      return;
    }
    var owner = link.ownerDocument;
    if (owner === null || owner === undefined ||
        owner.defaultView === null || owner.defaultView === undefined) {
      return;
    }
    if (LINK_STATE.has(link)) {
      return;
    }
    var state: { scheduled: boolean; sheet: CSSStyleSheet | null; done: boolean } = {scheduled: true, sheet: null, done: false};
    LINK_STATE.set(link, state);
    var info = cssPageInfo(link);
    var href = typeof link.getAttribute === 'function'
      ? link.getAttribute('href') : null;
    var url = href === null || href === undefined
      ? '' : cssResolve(href, info.base);
    if (url === null) url = '';
    var policy = info.policy;
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      var own = globalThis.__zipReferrerPolicyOf(link);
      if (typeof own === 'string' && own !== '') policy = own;
    }
    if (url !== '' && typeof globalThis.__zipCSPAllowStyle === 'function' &&
        globalThis.__zipCSPAllowStyle(link, url, null) === false) {
      state.done = true;
      var emptySheet = makeSheet('');
      state.sheet = emptySheet;
      LINK_SHEETS.set(link, emptySheet);
      try {
        var denied = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(denied);
      } catch (error) {}
      return;
    }
    var finish = function (text: unknown, finalUrl: string, sheetPolicy: string) {
      if (state.done) return;
      state.done = true;
      if (link.isConnected !== true) return;
      var sheet = makeSheet(text);
      state.sheet = sheet;
      LINK_SHEETS.set(link, sheet);
      triggerCssText(text, finalUrl, finalUrl, sheetPolicy, 0).then(function () {
        if (link.isConnected === true) dispatchLinkLoad(link);
      });
    };
    if (url === '' || href !== null && String(href).trim().slice(0, 5).toLowerCase() === 'data:') {
      if (link.__zipParserInserted === true) {
        finish(linkCssText(link), info.base, info.policy);
        return;
      }
      Promise.resolve().then(function () {
        finish(linkCssText(link), info.base, info.policy);
      });
      return;
    }
    var parsingNow = typeof globalThis.__zipIsParsing === 'function' &&
      globalThis.__zipIsParsing() === true;
    if ((link.__zipParserInserted === true || parsingNow) &&
        typeof globalThis.__zipFetchSync === 'function') {
      var syncLoaded = loadCssSheetSync(url, info.page, policy, link);
      if (syncLoaded !== null) {
        finish(syncLoaded.text, syncLoaded.url, syncLoaded.policy);
        return;
      }
      state.done = true;
      var syncFailed = makeSheet('');
      state.sheet = syncFailed;
      LINK_SHEETS.set(link, syncFailed);
      try {
        var syncError = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(syncError);
      } catch (error) {}
      return;
    }
    loadCssSheet(url, info.page, policy, link).then(function (loaded) {
      if (loaded !== null) {
        finish(loaded.text, loaded.url, loaded.policy);
        return;
      }
      if (state.done) return;
      state.done = true;
      var failedSheet = makeSheet('');
      state.sheet = failedSheet;
      LINK_SHEETS.set(link, failedSheet);
      try {
        var failure = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(failure);
      } catch (error) {}
    });
  } as unknown as (...args: unknown[]) => unknown;

  globalThis.__zipTriggerInlineStyle = function (element: StyleElement, text: string) {
    if (element === null || typeof element !== 'object') return;
    var info = cssPageInfo(element);
    triggerCssText(String(text), info.base, info.page, info.policy, 0);
  } as unknown as (...args: unknown[]) => unknown;

  function dispatchStyleEvent(element: StyleElement, type: string): void {
    try {
      var event = new Event(type);
      if (typeof element.dispatchEvent === 'function') {
        element.dispatchEvent(event);
      }
      var handler = type === 'load' ? element.onload : element.onerror;
      if (typeof handler === 'function') {
        if (typeof globalThis.__zipInvokeEventHandler === 'function') {
          globalThis.__zipInvokeEventHandler(handler, element, event);
        } else {
          handler.call(element, event);
        }
      }
    } catch (error) {}
  }

  globalThis.__zipProcessStyle = function (element: StyleElement) {
    if (element === null || typeof element !== 'object' ||
        element.nodeType !== 1 || element.localName !== 'style' ||
        element.isConnected !== true) {
      return;
    }
    var text = typeof element.textContent === 'string' ? element.textContent : '';
    if (typeof globalThis.__zipCSPAllowStyle === 'function' &&
        element.__zipCSPInlineChecked !== text) {
      element.__zipCSPInlineChecked = text;
      if (globalThis.__zipCSPAllowStyle(element, null, text) === false) {
        element.__zipCSPBlockedStyle = true;
        setTimeout(function () { dispatchStyleEvent(element, 'error'); }, 0);
        return;
      }
      element.__zipCSPBlockedStyle = false;
      globalThis.__zipTriggerInlineStyle(element, text);
      setTimeout(function () { dispatchStyleEvent(element, 'load'); }, 0);
      return;
    }
    globalThis.__zipTriggerInlineStyle(element, text);
  } as unknown as (...args: unknown[]) => unknown;

  function decodeXmlEntities(text: unknown): string {
    return String(text).replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g,
      function (match: string, hex: string, dec: string, name: string): string {
        if (hex !== undefined) {
          try { return String.fromCodePoint(parseInt(hex, 16)); } catch (error) { return match; }
        }
        if (dec !== undefined) {
          try { return String.fromCodePoint(parseInt(dec, 10)); } catch (error) { return match; }
        }
        if (name === 'amp') return '&';
        if (name === 'lt') return '<';
        if (name === 'gt') return '>';
        if (name === 'quot') return '"';
        if (name === 'apos') return "'";
        return match;
      });
  }

  globalThis.__zipProcessStylesheetPI = function (node: StyleProcessingInstruction) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 7 ||
        node.target !== 'xml-stylesheet') {
      return;
    }
    var data = node.nodeValue === null || node.nodeValue === undefined
      ? '' : String(node.nodeValue);
    var hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/i.exec(data);
    if (hrefMatch === null) return;
    var href = decodeXmlEntities(hrefMatch[1] !== undefined ? hrefMatch[1]
      : (hrefMatch[2] !== undefined ? hrefMatch[2] : hrefMatch[3]));
    var info = cssPageInfo(node.ownerDocument || globalThis.document);
    var url = cssResolve(href, info.base);
    if (url === null) return;
    loadCssSheet(url, info.page, info.policy).then(function (loaded) {
      if (loaded === null) return;
      triggerCssText(loaded.text, loaded.url, loaded.url, loaded.policy, 0);
    });
  } as unknown as (...args: unknown[]) => unknown;

