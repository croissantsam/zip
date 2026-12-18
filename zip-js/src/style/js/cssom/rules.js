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

