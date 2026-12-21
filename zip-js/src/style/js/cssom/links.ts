  function makeSheet(text: unknown): CSSStyleSheet {
    var sheet = Object.create(CSSStyleSheet.prototype);
    var rawRules = parseRules(text);
    var rules = [];
    for (var index = 0; index < rawRules.length; index++) {
      var rawRule = rawRules[index];
      if (rawRule!.importPrelude !== undefined) {
        var importMatch = /^@import\s+(?:url\(\s*)?(['"]?)([^'\"\)\s]+)\1/i.exec(rawRule!.importPrelude);
        if (importMatch === null) continue;
        var importHref = importMatch[2];
        var importRule = Object.create(CSSImportRule.prototype);
        var importSheet = Object.create(CSSStyleSheet.prototype);
        Object.defineProperty(importRule, 'type', {value: 3, enumerable: true, configurable: true});
        Object.defineProperty(importRule, 'cssText', {
          value: rawRule!.importPrelude + ';', enumerable: true, configurable: true
        });
        Object.defineProperty(importRule, '__zipImportSheet', {
          value: importSheet, configurable: true
        });
        Object.defineProperty(importRule, '__zipImportHref', {
          value: importHref, configurable: true
        });
        SHEETS.set(importSheet, {
          rules: [], disabled: false, ownerNode: null, href: importHref,
          title: null, mediaValue: 'all', parentStyleSheet: sheet,
          ownerRule: importRule
        });
        rules.push(importRule);
        continue;
      }
      if (rawRule!.__zipCounter !== undefined) {
        Object.defineProperty(rawRule, '__zipSheet', {
          value: sheet, configurable: true
        });
        rules.push(rawRule);
        continue;
      }
      Object.defineProperty(rawRule, 'type', {
        value: 1, enumerable: true, configurable: true
      });
      rules.push(rawRule);
    }
    SHEETS.set(sheet, {rules: rules, disabled: false, ownerNode: null,
      href: null, title: null, mediaValue: 'all', parentStyleSheet: null,
      ownerRule: null});
    return sheet;
  }

  function styleElementBlockedByCSP(element: Element | null | undefined): boolean {
    return element !== null && element !== undefined &&
      (element as unknown as { __zipCSPBlockedStyle?: boolean }).__zipCSPBlockedStyle === true;
  }
  function styleElementTypeIsCss(element: Element): boolean {
    if (styleElementBlockedByCSP(element)) return false;
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('type') : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') return true;
    return String(raw).trim().toLowerCase() === 'text/css';
  }
  function mediaQueryMatches(query: string): boolean {
    var text = String(query).trim().toLowerCase();
    if (text === '' || text === 'all' || text === 'screen' || text === 'only screen') {
      return true;
    }
    if (text.slice(0, 4) === 'not ') return !mediaQueryMatches(text.slice(4));
    if (text.slice(0, 5) === 'only ') text = text.slice(5).trim();
    if (text === 'all' || text === 'screen') return true;
    if (text.slice(0, 7) === 'screen ') return true;
    if (text.slice(0, 4) === 'all ') return true;
    return false;
  }
  function styleMediaMatches(element: Element): boolean {
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('media') : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') return true;
    var queries = String(raw).split(',');
    for (var index = 0; index < queries.length; index++) {
      if (mediaQueryMatches(queries[index]!)) return true;
    }
    return false;
  }
  function styleSheetFor(element: Element): CSSStyleSheet | null {
    if (element.isConnected !== true) {
      return null;
    }
    if ((element as unknown as { __zipStylePending?: boolean }).__zipStylePending === true) {
      return null;
    }
    if (!styleElementTypeIsCss(element)) return null;
    var text = typeof element.textContent === 'string' ? element.textContent : '';
    var media = typeof element.getAttribute === 'function'
      ? (element.getAttribute('media') || '') : '';
    var cached = STYLE_SHEETS.get(element);
    if (cached !== undefined && cached.text === text && cached.media === media) {
      return cached.sheet;
    }
    var sheet = makeSheet(text);
    SHEETS.get(sheet).ownerNode = element;
    SHEETS.get(sheet).title = element.getAttribute('title') || '';
    SHEETS.get(sheet).mediaValue = media === '' ? 'all' : media;
    STYLE_SHEETS.set(element, {text: text, media: media, sheet: sheet});
    return sheet;
  }

  function relTokens(element: Element): string[] {
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('rel') : null;
    if (raw === null || raw === undefined) return [];
    return String(raw).toLowerCase().split(/[\t\n\f\r ]+/).filter(function (token) {
      return token !== '';
    });
  }

  function isStylesheetLink(element: Element): boolean {
    return relTokens(element).indexOf('stylesheet') !== -1;
  }

  function isAlternateLink(element: Element): boolean {
    return relTokens(element).indexOf('alternate') !== -1;
  }

  function linkActive(element: Element): boolean {
    if (element.isConnected !== true || !isStylesheetLink(element)) {
      return false;
    }
    if (!isAlternateLink(element)) {
      return true;
    }
    var title = element.getAttribute('title');
    var name = title === null || title === undefined ? '' : String(title).trim();
    if (name === '') return false;
    var document_ = element.ownerDocument || globalThis.document;
    return document_ !== null && document_ !== undefined &&
      (document_ as unknown as { __zipDefaultStyleTitle?: string }).__zipDefaultStyleTitle === name;
  }

  function linkCssText(element: Element): string {
    var href = typeof element.getAttribute === 'function'
      ? element.getAttribute('href') : null;
    if (href === null || href === undefined) return '';
    var value = String(href).trim();
    if (value.slice(0, 5).toLowerCase() !== 'data:') return '';
    var comma = value.indexOf(',');
    if (comma === -1) return '';
    var header = value.slice(5, comma).toLowerCase();
    var payload = value.slice(comma + 1);
    try {
      if (header.indexOf(';base64') !== -1) {
        return atob(payload);
      }
      return decodeURIComponent(payload);
    } catch (error) {
      return payload;
    }
  }

  interface StylePendingElement {
    localName?: string;
    __zipStylePending?: boolean;
  }
  globalThis.__zipSetStylePending = function (element: StylePendingElement, pending: unknown) {
    if (element === null || typeof element !== 'object' ||
        element.localName !== 'style') {
      return;
    }
    if (pending) {
      element.__zipStylePending = true;
    } else if (element.__zipStylePending === true) {
      delete element.__zipStylePending;
    }
  } as unknown as (...args: unknown[]) => unknown;
  function cssPageInfo(element: Element | Document | null | undefined): { doc: Document | null; page: string; policy: string; base: string } {
    var doc = element && element.ownerDocument
      ? element.ownerDocument
      : (typeof document === 'undefined' ? null : document);
    var page = '';
    if (typeof globalThis.__zipPolicyPageUrl === 'function') {
      page = globalThis.__zipPolicyPageUrl(doc) as string;
    } else if (doc && typeof doc.URL === 'string' && doc.URL !== 'about:blank' &&
               doc.URL !== 'about:srcdoc') {
      page = doc.URL;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      policy = globalThis.__zipReferrerPolicyOf(doc) as string;
    } else if (doc && typeof (doc as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy === 'string') {
      policy = (doc as unknown as { __zipReferrerPolicy?: string }).__zipReferrerPolicy!;
    }
    if (page === '' || page === 'about:blank' || page === 'about:srcdoc') {
      try {
        if (globalThis.parent && globalThis.parent !== (globalThis as unknown) &&
            globalThis.parent.location &&
            typeof globalThis.parent.location.href === 'string' &&
            globalThis.parent.location.href !== 'about:blank' &&
            globalThis.parent.location.href !== 'about:srcdoc') {
          page = globalThis.parent.location.href;
        }
      } catch (error) {}
    }
    if (typeof policy !== 'string' || policy === '') {
      policy = 'strict-origin-when-cross-origin';
    }
    var base = doc && typeof doc.baseURI === 'string' && doc.baseURI !== ''
      ? doc.baseURI : page;
    return {doc: doc, page: page, policy: policy, base: base};
  }

