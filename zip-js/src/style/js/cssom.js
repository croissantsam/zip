  // Splits a stylesheet into top-level rules. Nested blocks of an at-rule are
  // kept in the text of that rule; the selectors and declarations of plain
  // rules are parsed on demand.
  function parseRules(text) {
    var source = String(text);
    var rules = [];
    var index = 0;
    var length = source.length;
    while (index < length) {
      while (index < length) {
        var ch = source.charCodeAt(index);
        if (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13) {
          index++;
        } else if (source.slice(index, index + 2) === '/*') {
          var closeComment = source.indexOf('*/', index + 2);
          index = closeComment === -1 ? length : closeComment + 2;
        } else {
          break;
        }
      }
      if (index >= length) break;
      var start = index;
      var quote = '';
      while (index < length) {
        var code = source.charAt(index);
        if (quote !== '') {
          if (code === '\\') { index += 2; continue; }
          if (code === quote) quote = '';
          index++;
          continue;
        }
        if (code === '"' || code === "'") { quote = code; index++; continue; }
        if (source.slice(index, index + 2) === '/*') {
          var nextComment = source.indexOf('*/', index + 2);
          index = nextComment === -1 ? length : nextComment + 2;
          continue;
        }
        if (code === '{' || code === ';') break;
        index++;
      }
      if (index >= length) break;
      if (source.charAt(index) === ';') {
        var semiPrelude = source.slice(start, index).trim();
        if (/^@import\b/i.test(semiPrelude)) {
          rules.push({importPrelude: semiPrelude});
        }
        index++;
        continue;
      }
      var prelude = source.slice(start, index).trim();
      var bodyStart = index + 1;
      var depth = 1;
      index = bodyStart;
      quote = '';
      while (index < length && depth > 0) {
        var bodyCode = source.charAt(index);
        if (quote !== '') {
          if (bodyCode === '\\') { index += 2; continue; }
          if (bodyCode === quote) quote = '';
          index++;
          continue;
        }
        if (bodyCode === '"' || bodyCode === "'") { quote = bodyCode; index++; continue; }
        if (source.slice(index, index + 2) === '/*') {
          var bodyComment = source.indexOf('*/', index + 2);
          index = bodyComment === -1 ? length : bodyComment + 2;
          continue;
        }
        if (bodyCode === '{') depth++;
        else if (bodyCode === '}') depth--;
        index++;
      }
      var bodyEnd = depth === 0 ? index - 1 : length;
      var body = source.slice(bodyStart, bodyEnd);
      if (prelude !== '' && prelude.charAt(0) !== '@') {
        rules.push({
          selectorText: prelude,
          cssText: prelude + ' {' + body + '}',
          declarations: parse(body)
        });
      }
    }
    return rules;
  }

  function ruleList(rules) {
    var list = {
      length: rules.length,
      item: function (index) {
        var position = toUnsignedLong(index);
        return position >= rules.length ? null : rules[position];
      }
    };
    Object.defineProperty(list, Symbol.iterator, {
      value: function () { return rules[Symbol.iterator](); },
      configurable: true
    });
    for (var index = 0; index < rules.length; index++) {
      Object.defineProperty(list, index, {
        value: rules[index], enumerable: true, configurable: true
      });
    }
    return list;
  }

  function CSSImportRule() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CSSImportRule.prototype, Symbol.toStringTag, {
    value: 'CSSImportRule', configurable: true
  });
  Object.defineProperty(CSSImportRule.prototype, 'styleSheet', {
    get: function () {
      if (this.__zipImportSheet === undefined) throw new TypeError('Illegal invocation');
      return this.__zipImportSheet;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSImportRule.prototype, 'href', {
    get: function () {
      if (this.__zipImportHref === undefined) throw new TypeError('Illegal invocation');
      return this.__zipImportHref;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSImportRule.prototype, 'media', {
    get: function () {
      if (this.__zipImportSheet === undefined) throw new TypeError('Illegal invocation');
      var parts = ['all'];
      var list = {
        length: 1,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position] : '';
        }
      };
      list.mediaText = 'all';
      return list;
    },
    enumerable: true, configurable: true
  });
  globalThis.CSSImportRule = CSSImportRule;
  function StyleSheet() {
    throw new TypeError('Illegal constructor');
  }
  globalThis.StyleSheet = StyleSheet;
  function CSSStyleSheet() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(CSSStyleSheet.prototype, StyleSheet.prototype);
  Object.defineProperty(CSSStyleSheet.prototype, Symbol.toStringTag, {
    value: 'CSSStyleSheet', configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
    get: function () {
      var rules = SHEETS.get(this);
      if (rules === undefined) {
        throw new TypeError('Illegal invocation');
      }
      if (rules.list === undefined) {
        rules.list = ruleList(rules.rules);
      }
      return rules.list;
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'ownerRule', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.ownerRule === undefined ? null : state.ownerRule;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'insertRule', {
    value: function (ruleText, index) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var parsed = parseRules(String(ruleText));
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var inserted = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        Object.defineProperty(parsed[ri], 'type', {
          value: 1, enumerable: true, configurable: true
        });
        inserted.push(parsed[ri]);
      }
      if (inserted.length === 0) return position;
      var args = [position, 0].concat(inserted);
      Array.prototype.splice.apply(state.rules, args);
      state.list = undefined;
      return position;
    },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
    value: function (index) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var position = toUnsignedLong(index);
      if (position >= state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      state.rules.splice(position, 1);
      state.list = undefined;
    },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'type', {
    get: function () {
      if (SHEETS.get(this) === undefined) throw new TypeError('Illegal invocation');
      return 'text/css';
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'disabled', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.disabled === true;
    },
    set: function (value) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      state.disabled = Boolean(value);
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'ownerNode', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.ownerNode === undefined ? null : state.ownerNode;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'parentStyleSheet', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.parentStyleSheet === undefined ? null : state.parentStyleSheet;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'href', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.href === undefined ? null : state.href;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'title', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.title === undefined ? null : state.title;
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'media', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var value = state.mediaValue === undefined ? 'all' : state.mediaValue;
      var parts = String(value).split(',').map(function (part) { return part.trim(); });
      var list = {
        length: parts.length,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position] : '';
        }
      };
      for (var mi = 0; mi < parts.length; mi++) {
        Object.defineProperty(list, mi, {value: parts[mi], enumerable: true, configurable: true});
      }
      list.mediaText = value;
      return list;
    },
    enumerable: true, configurable: true
  });
  globalThis.CSSStyleSheet = CSSStyleSheet;
  globalThis.__zipDocumentStyleSheets = function (document) {
    var nodes = document && typeof document.querySelectorAll === 'function'
      ? document.querySelectorAll('style,link') : [];
    var sheets = [];
    for (var si = 0; si < nodes.length; si++) {
      var node = nodes[si];
      var sheet = null;
      if (node.localName === 'style') {
        sheet = styleSheetFor(node);
      } else if (node.localName === 'link' && linkActive(node)) {
        sheet = LINK_SHEETS.get(node);
        if (sheet === undefined) sheet = null;
      }
      if (sheet !== null) sheets.push(sheet);
    }
    sheets.item = function (index) {
      var position = toUnsignedLong(index);
      return position < sheets.length ? sheets[position] : null;
    };
    return sheets;
  };

  function makeSheet(text) {
    var sheet = Object.create(CSSStyleSheet.prototype);
    var rawRules = parseRules(text);
    var rules = [];
    for (var index = 0; index < rawRules.length; index++) {
      var rawRule = rawRules[index];
      if (rawRule.importPrelude !== undefined) {
        var importMatch = /^@import\s+(?:url\(\s*)?(['"]?)([^'\"\)\s]+)\1/i.exec(rawRule.importPrelude);
        if (importMatch === null) continue;
        var importHref = importMatch[2];
        var importRule = Object.create(CSSImportRule.prototype);
        var importSheet = Object.create(CSSStyleSheet.prototype);
        Object.defineProperty(importRule, 'type', {value: 3, enumerable: true, configurable: true});
        Object.defineProperty(importRule, 'cssText', {
          value: rawRule.importPrelude + ';', enumerable: true, configurable: true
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

  function styleElementBlockedByCSP(element) {
    return element !== null && element !== undefined &&
      element.__zipCSPBlockedStyle === true;
  }
  function styleElementTypeIsCss(element) {
    if (styleElementBlockedByCSP(element)) return false;
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('type') : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') return true;
    return String(raw).trim().toLowerCase() === 'text/css';
  }
  function mediaQueryMatches(query) {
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
  function styleMediaMatches(element) {
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('media') : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') return true;
    var queries = String(raw).split(',');
    for (var index = 0; index < queries.length; index++) {
      if (mediaQueryMatches(queries[index])) return true;
    }
    return false;
  }
  function styleSheetFor(element) {
    if (element.isConnected !== true) {
      return null;
    }
    if (element.__zipStylePending === true) {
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

  function relTokens(element) {
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('rel') : null;
    if (raw === null || raw === undefined) return [];
    return String(raw).toLowerCase().split(/[\t\n\f\r ]+/).filter(function (token) {
      return token !== '';
    });
  }

  function isStylesheetLink(element) {
    return relTokens(element).indexOf('stylesheet') !== -1;
  }

  function isAlternateLink(element) {
    return relTokens(element).indexOf('alternate') !== -1;
  }

  function linkActive(element) {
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
      document_.__zipDefaultStyleTitle === name;
  }

  function linkCssText(element) {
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

  globalThis.__zipSetStylePending = function (element, pending) {
    if (element === null || typeof element !== 'object' ||
        element.localName !== 'style') {
      return;
    }
    if (pending) {
      element.__zipStylePending = true;
    } else if (element.__zipStylePending === true) {
      delete element.__zipStylePending;
    }
  };
  function cssPageInfo(element) {
    var doc = element && element.ownerDocument
      ? element.ownerDocument
      : (typeof document === 'undefined' ? null : document);
    var page = '';
    if (typeof globalThis.__zipPolicyPageUrl === 'function') {
      page = globalThis.__zipPolicyPageUrl(doc);
    } else if (doc && typeof doc.URL === 'string' && doc.URL !== 'about:blank' &&
               doc.URL !== 'about:srcdoc') {
      page = doc.URL;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      policy = globalThis.__zipReferrerPolicyOf(doc);
    } else if (doc && typeof doc.__zipReferrerPolicy === 'string') {
      policy = doc.__zipReferrerPolicy;
    }
    if (page === '' || page === 'about:blank' || page === 'about:srcdoc') {
      try {
        if (globalThis.parent && globalThis.parent !== globalThis &&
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

  function cssResolve(value, base) {
    var text = String(value).trim();
    if (text === '' || text.charAt(0) === '#' ||
        /^(?:data|blob|about|javascript):/i.test(text)) {
      return null;
    }
    try {
      return new globalThis.URL(text, base || undefined).href;
    } catch (error) {
      return null;
    }
  }

  function cssResponsePolicy(response, fallback) {
    try {
      if (response && response.headers &&
          typeof response.headers.get === 'function') {
        var raw = response.headers.get('referrer-policy');
        if (typeof raw === 'string' && raw !== '' &&
            typeof globalThis.__zipParseReferrerPolicy === 'function') {
          var parts = raw.split(',');
          var chosen = null;
          for (var index = 0; index < parts.length; index++) {
            var parsed = globalThis.__zipParseReferrerPolicy(parts[index]);
            if (parsed !== null && parsed !== undefined) chosen = parsed;
          }
          if (chosen !== null) return chosen;
        }
      }
    } catch (error) {}
    return fallback || '';
  }

  function cssFetcher() {
    if (typeof globalThis.__zipFetchCss === 'function') {
      return globalThis.__zipFetchCss;
    }
    return typeof globalThis.fetch === 'function' ? globalThis.fetch : null;
  }

  function loadCssResource(url, referrer, policy) {
    var fetcher = cssFetcher();
    if (fetcher === null) return Promise.resolve();
    var init = {
      method: 'GET', mode: 'no-cors', credentials: 'omit',
      referrer: referrer || '', referrerPolicy: policy || ''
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

  function loadCssSheet(url, referrer, policy, element) {
    var fetcher = cssFetcher();
    if (fetcher === null) return Promise.resolve(null);
    var init = {
      method: 'GET', mode: 'no-cors', credentials: 'omit',
      referrer: referrer || '', referrerPolicy: policy || ''
    };
    if (element !== undefined && element !== null) {
      init.__zipCSPElement = element;
    }
    try {
      return fetcher(url, init).then(function (response) {
        if (!response || response.ok === false) return null;
        var sheetPolicy = cssResponsePolicy(response, policy);
        var finalUrl = typeof response.url === 'string' && response.url !== ''
          ? response.url : url;
        return response.text().then(function (text) {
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

  function loadCssSheetSync(url, referrer, policy, element) {
    if (typeof globalThis.__zipFetchSync !== 'function') return null;
    var current = url;
    for (var hops = 0; hops < 20; hops++) {
      var answer = globalThis.__zipFetchSync('GET', current, '', null,
        'manual', referrer || '', policy || '', '', 'omit', 'no-cors',
        false, false, referrer || '');
      if (!answer) return null;
      var status = answer[1];
      if (status >= 300 && status <= 399) {
        var location = '';
        var rows = String(answer[3] || '').split('\n');
        for (var row = 0; row < rows.length; row++) {
          var parts = rows[row].split('\u0000');
          if (parts.length >= 2 && parts[0].toLowerCase() === 'location') {
            location = parts[1];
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
        text: String(answer[4] || ''),
        url: current,
        policy: policy || ''
      };
    }
    return null;
  }

  function triggerCssText(text, base, referrer, policy, depth) {
    if (typeof text !== 'string' || text === '') return Promise.resolve();
    var level = depth === undefined ? 0 : depth;
    if (level > 6) return Promise.resolve();
    var tasks = [];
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
    var fontFaces = [];
    var fontPattern = /@font-face\s*\{[^}]*\}/gi;
    var fontMatch;
    while ((fontMatch = fontPattern.exec(rest)) !== null) {
      fontFaces.push(fontMatch[0]);
    }
    var fontUrlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    for (var fontIndex = 0; fontIndex < fontFaces.length; fontIndex++) {
      var fontUrlMatch;
      while ((fontUrlMatch = fontUrlPattern.exec(fontFaces[fontIndex])) !== null) {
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

  function dispatchLinkEvent(link, type) {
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

  function dispatchLinkLoad(link) {
    dispatchLinkEvent(link, 'load');
  }

  globalThis.__zipProcessLink = function (link) {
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
          return globalThis.fetch(prefetchUrl, {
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
    var state = {scheduled: true, sheet: null, done: false};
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
    var finish = function (text, finalUrl, sheetPolicy) {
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
  };

  globalThis.__zipTriggerInlineStyle = function (element, text) {
    if (element === null || typeof element !== 'object') return;
    var info = cssPageInfo(element);
    triggerCssText(String(text), info.base, info.page, info.policy, 0);
  };

  function dispatchStyleEvent(element, type) {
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

  globalThis.__zipProcessStyle = function (element) {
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
  };

  function decodeXmlEntities(text) {
    return String(text).replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g,
      function (match, hex, dec, name) {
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

  globalThis.__zipProcessStylesheetPI = function (node) {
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
  };

  globalThis.__zipProcessDocumentStylesheets = function (document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object') {
      return;
    }
    function walk(node) {
      if (node === null || node === undefined || typeof node !== 'object') {
        return;
      }
      if (node.nodeType === 7) {
        globalThis.__zipProcessStylesheetPI(node);
        return;
      }
      if (node.nodeType === 1) {
        if (node.localName === 'style') {
          globalThis.__zipProcessStyle(node);
        } else if (node.localName === 'link' && isStylesheetLink(node)) {
          globalThis.__zipProcessLink(node);
        }
      }
      for (var child = node.firstChild; child !== null && child !== undefined;
           child = child.nextSibling) {
        walk(child);
      }
    }
    walk(document_);
  };

  var BACKGROUND_CHECKS = typeof WeakMap === 'function' ? new WeakMap() : null;

  function checkBackgroundImageCSP(element) {
    if (element === null || element === undefined || element.nodeType !== 1 ||
        element.isConnected !== true ||
        typeof globalThis.__zipCSPAllowFetch !== 'function') {
      return;
    }
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return;
    var items = computedItems(element, '');
    var position = find(items, 'background-image');
    if (position === -1) return;
    var value = absolutizeCssUrls(items[position].value, element);
    var pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    var urls = [];
    var match;
    while ((match = pattern.exec(value)) !== null) {
      var raw = match[1] !== undefined ? match[1]
        : (match[2] !== undefined ? match[2] : match[3]);
      var url = String(raw === undefined ? '' : raw).trim();
      if (url !== '' && url !== 'none') urls.push(url);
    }
    if (urls.length === 0) return;
    var key = urls.join('\n');
    if (BACKGROUND_CHECKS !== null) {
      var seen = BACKGROUND_CHECKS.get(element);
      if (seen === key) return;
      BACKGROUND_CHECKS.set(element, key);
    }
    for (var index = 0; index < urls.length; index++) {
      globalThis.__zipCSPAllowFetch(document_, 'img-src', urls[index],
        {effective: 'img-src', element: element, noPosition: true});
    }
  }

  function triggerStyleAttribute(element, name, value) {
    if (element === null || typeof element !== 'object' ||
        element.nodeType !== 1) {
      return;
    }
    var key = String(name).toLowerCase();
    var text = value === null || value === undefined ? '' : String(value);
    if (element.localName === 'link' &&
        (key === 'rel' || key === 'type' || key === 'media' ||
         key === 'title' || key === 'href')) {
      if (key === 'media' || key === 'title' || key === 'type') {
        return;
      }
      if (element.isConnected !== true) {
        return;
      }
      if (LINK_STATE.has(element)) {
        LINK_STATE.delete(element);
        LINK_SHEETS.delete(element);
      }
      if (isStylesheetLink(element)) {
        globalThis.__zipProcessLink(element);
      }
      return;
    }
    if (key === 'class' || key === 'id') {
      try { checkBackgroundImageCSP(element); } catch (error) {}
      return;
    }
    if (key === 'style') {
      if (globalThis.__zipCSPBypassStyleAttribute !== true &&
          typeof globalThis.__zipCSPAllowStyle === 'function' &&
          globalThis.__zipCSPAllowStyle(element, null, text, 'style-attr') === false) {
        element.__zipCSPBlockedStyleAttr = text;
        return;
      }
      element.__zipCSPBlockedStyleAttr = null;
      globalThis.__zipTriggerInlineStyle(element, text);
      try { checkBackgroundImageCSP(element); } catch (error) {}
      try {
        if (typeof globalThis.__zipNotifyFrameVisibilityChange === 'function') {
          globalThis.__zipNotifyFrameVisibilityChange();
        }
      } catch (error) {}
      return;
    }
    var presentation = ['background', 'fill', 'stroke', 'filter', 'clip-path',
      'marker-start', 'marker-mid', 'marker-end', 'mask', 'mask-image'];
    if (presentation.indexOf(key) === -1) return;
    if (key === 'background' && text.indexOf('url(') === -1) {
      text = 'url(' + text + ')';
    }
    globalThis.__zipTriggerInlineStyle(element, text);
  }

  globalThis.__zipStyleAttributeSet = triggerStyleAttribute;
  var previousAttributeSet = globalThis.__zipAttributeSet;
  if (typeof previousAttributeSet === 'function') {
    globalThis.__zipAttributeSet = function (element, name, value) {
      var result = previousAttributeSet.apply(this, arguments);
      try { triggerStyleAttribute(element, name, value); } catch (error) {}
      return result;
    };
  }
  var previousAttributeSetNS = globalThis.__zipAttributeSetNS;
  if (typeof previousAttributeSetNS === 'function') {
    globalThis.__zipAttributeSetNS = function (element, namespace, prefix, localName, value) {
      var result = previousAttributeSetNS.apply(this, arguments);
      try { triggerStyleAttribute(element, localName, value); } catch (error) {}
      return result;
    };
  }

  function rulesKey(rules) {
    var parts = [];
    for (var index = 0; index < rules.length; index++) {
      parts.push(String(rules[index].cssText || ''));
    }
    return parts.join('\u0002');
  }

  function sheetRulesForNode(node) {
    if (node.localName === 'style') {
      var sheet = styleSheetFor(node);
      if (sheet === null) return [];
      var state = SHEETS.get(sheet);
      return state === undefined ? [] : state.rules;
    }
    if (node.localName === 'link') {
      var linkSheet = LINK_SHEETS.get(node);
      if (linkSheet !== undefined) {
        var linkState = SHEETS.get(linkSheet);
        return linkState === undefined ? [] : linkState.rules;
      }
      return parseRules(linkCssText(node));
    }
    return [];
  }

  function stylesheetKey(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return '';
    }
    if (COMPUTED_SCOPE_KEYS !== null) {
      var scopedKey = COMPUTED_SCOPE_KEYS.get(document_);
      if (scopedKey !== undefined) return scopedKey;
    }
    var nodes = document_.querySelectorAll('style,link');
    var parts = ['t=' + String(document_.__zipDefaultStyleTitle === undefined
      ? '' : document_.__zipDefaultStyleTitle)];
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node.localName === 'style') {
        parts.push('s' + (styleElementTypeIsCss(node) ? '1' : '0') +
          '\u0001' + (node.getAttribute('media') || '') +
          '\u0001' + (styleMediaMatches(node) ? '1' : '0') +
          '\u0001' + (typeof node.textContent === 'string' ? node.textContent : '') +
          '\u0001' + rulesKey(sheetRulesForNode(node)));
      } else if (node.localName === 'link') {
        parts.push('l' + (linkActive(node) ? '1' : '0') +
          '\u0001' + (node.getAttribute('media') || '') +
          '\u0001' + (styleMediaMatches(node) ? '1' : '0') +
          '\u0001' + (node.getAttribute('rel') || '') +
          '\u0001' + (node.getAttribute('title') || '') +
          '\u0001' + (node.getAttribute('href') || '') +
          '\u0001' + linkCssText(node) +
          '\u0001' + rulesKey(sheetRulesForNode(node)));
      }
    }
    var key = parts.join('\u0000');
    if (COMPUTED_SCOPE_KEYS !== null) COMPUTED_SCOPE_KEYS.set(document_, key);
    return key;
  }

  function styleRulesFor(node) {
    var text = typeof node.textContent === 'string' ? node.textContent : '';
    var cached = STYLE_RULES.get(node);
    if (cached !== undefined && cached.text === text) {
      return cached.rules;
    }
    var rules = parseRules(text);
    STYLE_RULES.set(node, {text: text, rules: rules});
    return rules;
  }

  function documentStylesheets(element) {
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return [];
    }
    var key = stylesheetKey(document_);
    var cached = DOC_RULES.get(document_);
    if (cached !== undefined && cached.key === key) {
      return cached.rules;
    }
    var rules = [];
    var nodes = document_.querySelectorAll('style,link');
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node.localName === 'style') {
        if (!styleElementTypeIsCss(node) || !styleMediaMatches(node)) continue;
        var styleRules = sheetRulesForNode(node);
        for (var at = 0; at < styleRules.length; at++) {
          rules.push(styleRules[at]);
        }
      } else if (node.localName === 'link' && linkActive(node) &&
          styleMediaMatches(node)) {
        var linkRules = sheetRulesForNode(node);
        for (var pos = 0; pos < linkRules.length; pos++) {
          rules.push(linkRules[pos]);
        }
      }
    }
    DOC_RULES.set(document_, {key: key, rules: rules});
    return rules;
  }

  var ANIMATION_SHEETS = new WeakMap();
  // Reports whether a document has a stylesheet with an animation or a
  // transition. The answer is cached by the stylesheet key, so the SVG
  // presentation block of `computedItems` runs for an HTML element only when
  // that element can carry an animated SVG property.
  function documentHasAnimations(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return false;
    }
    var key = stylesheetKey(document_);
    var cached = ANIMATION_SHEETS.get(document_);
    if (cached !== undefined && cached.key === key) {
      return cached.value;
    }
    var value = false;
    var nodes = document_.querySelectorAll('style,link');
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      var text = node.localName === 'style'
        ? (typeof node.textContent === 'string' ? node.textContent : '')
        : linkCssText(node);
      if (text && /@keyframes|animation\s*:|transition\s*:/i.test(String(text))) {
        value = true;
        break;
      }
    }
    ANIMATION_SHEETS.set(document_, {key: key, value: value});
    return value;
  }

  function elementHasAnimations(element) {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    if (element.namespaceURI === SVG_NS) return true;
    if (typeof globalThis.__zipElementHasAnimations === 'function' &&
        globalThis.__zipElementHasAnimations(element)) {
      return true;
    }
    var styleText = textOf(element);
    if (styleText && /animation|transition/i.test(styleText)) return true;
    var document_ = element.ownerDocument || globalThis.document;
    return document_ ? documentHasAnimations(document_) : false;
  }

  var SNAPSHOT_SHEETS = null;
  function stylesheetItems(element) {
    if (SNAPSHOT_SHEETS !== null) {
      var snapshotCached = SNAPSHOT_SHEETS.get(element);
      if (snapshotCached !== undefined) return snapshotCached;
    }
    if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      var scopedItems = COMPUTED_SCOPE_SHEET_ITEMS.get(element);
      if (scopedItems !== undefined) return scopedItems;
    }
    var items = [];
    var animated = !SKIP_ANIMATED_LOOKUP &&
      typeof globalThis.__zipSvgAnimatedValue === 'function' &&
      elementHasAnimations(element);
    var rules = documentStylesheets(element);
    for (var index = 0; index < rules.length; index++) {
      if (typeof rules[index].selectorText !== 'string') continue;
      var selectors = rules[index].selectorText.split(',');
      var matched = false;
      for (var at = 0; at < selectors.length; at++) {
        var selector = selectors[at].trim();
        if (selector === '') continue;
        try {
          var selectorMatched = false;
          if (selector === ':root') {
            var ownerDoc = element.ownerDocument || globalThis.document;
            selectorMatched = !!(ownerDoc && ownerDoc.documentElement === element);
          } else if (/^\[[A-Za-z_:][A-Za-z0-9_:.-]*\]$/.test(selector)) {
            var attrSelectorName = selector.slice(1, -1);
            if (element.namespaceURI === SVG_NS) {
              selectorMatched = element.hasAttribute(attrSelectorName);
            } else {
              selectorMatched = element.hasAttribute(attrSelectorName) ||
                element.hasAttribute(attrSelectorName.toLowerCase());
            }
          } else if (/^[A-Za-z][A-Za-z0-9-]*$/.test(selector)) {
            if (element.namespaceURI === SVG_NS) {
              selectorMatched = String(element.localName || '') === selector;
            } else {
              selectorMatched = String(element.localName || '').toLowerCase() ===
                selector.toLowerCase();
            }
          } else if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(selector)) {
            var classText = element.getAttribute('class');
            if (animated) {
              try {
                var animatedClass = globalThis.__zipSvgAnimatedValue(element, 'class');
                if (animatedClass !== null && animatedClass !== undefined) classText = String(animatedClass);
              } catch (error) {}
            }
            if (classText !== null && classText !== undefined) {
              var classTokens = String(classText).trim().split(/\s+/);
              selectorMatched = classTokens.indexOf(selector.slice(1)) !== -1;
            }
          } else {
            try {
              selectorMatched = typeof element.matches === 'function' && element.matches(selector);
            } catch (matchError) {
              selectorMatched = false;
            }
          }
          if (selectorMatched) {
            matched = true;
            break;
          }
        } catch (error) {}
      }
      if (!matched) continue;
      var declarations = rules[index].declarations;
      for (var pos = 0; pos < declarations.length; pos++) {
        put(items, declarations[pos].name, declarations[pos].value,
          declarations[pos].important);
      }
    }
    if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      COMPUTED_SCOPE_SHEET_ITEMS.set(element, items);
    }
    return items;
  }

