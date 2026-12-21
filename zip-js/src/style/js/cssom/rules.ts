  interface MediaListLike {
    length: number;
    item(index: number): string;
    mediaText?: string;
  }
  interface StyleSheetListLike extends Array<unknown> {
    item?: (index: number) => unknown;
  }
  interface ParsedRule {
    importPrelude?: string;
    importHref?: string;
    selectorText?: string;
    declarations?: StyleItem[];
    prelude?: string;
    mediaText?: string;
    cssText?: string;
    __zipCounter?: unknown;
    [key: string]: unknown;
  }

  var COUNTER_STYLE_FORBIDDEN = [
    'initial', 'inherit', 'unset', 'revert', 'revert-layer', 'default',
    'none', 'decimal', 'disc', 'circle', 'square', 'disclosure-open',
    'disclosure-closed'
  ];
  var COUNTER_STYLE_PREDEFINED = [
    'decimal-leading-zero', 'arabic-indic', 'armenian', 'upper-armenian',
    'lower-armenian', 'bengali', 'cambodian', 'khmer', 'cjk-decimal',
    'devanagari', 'georgian', 'gujarati', 'gurmukhi', 'hebrew', 'kannada',
    'lao', 'malayalam', 'mongolian', 'myanmar', 'oriya', 'persian',
    'lower-roman', 'upper-roman', 'tamil', 'telugu', 'thai', 'tibetan',
    'lower-alpha', 'lower-latin', 'upper-alpha', 'upper-latin', 'lower-greek',
    'hiragana', 'hiragana-iroha', 'katakana', 'katakana-iroha', 'cjk-earthly-branch',
    'cjk-heavenly-stem', 'japanese-informal', 'japanese-formal',
    'korean-hangul-formal', 'korean-hanja-informal', 'korean-hanja-formal',
    'simp-chinese-informal', 'simp-chinese-formal', 'trad-chinese-informal',
    'trad-chinese-formal', 'ethiopic-numeric'
  ];
  function counterStyleIdent(word: string): boolean {
    return /^--?[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word) ||
      /^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word);
  }
  function parseCounterSymbols(text: unknown): string[] | null {
    var source = String(text);
    var symbols: string[] = [];
    var index = 0;
    while (index < source.length) {
      while (index < source.length && /\s/.test(source.charAt(index))) index++;
      if (index >= source.length) break;
      var ch = source.charAt(index);
      if (ch === '"' || ch === "'") {
        var quote = ch;
        var start = index;
        index++;
        var closed = false;
        while (index < source.length) {
          var code = source.charAt(index);
          if (code === '\\') { index += 2; continue; }
          if (code === quote) { closed = true; index++; break; }
          index++;
        }
        if (!closed) return null;
        symbols.push(source.slice(start, index));
        continue;
      }
      var begin = index;
      while (index < source.length && !/\s/.test(source.charAt(index))) index++;
      var word = source.slice(begin, index);
      if (!counterStyleIdent(word)) return null;
      symbols.push(word);
    }
    return symbols.length === 0 ? null : symbols;
  }
  function parseCounterSystem(text: unknown): string | null {
    var value = String(text).trim().replace(/\s+/g, ' ');
    if (/^(cyclic|numeric|alphabetic|symbolic|additive)$/i.test(value)) {
      return value.toLowerCase();
    }
    var fixed = /^fixed(?:\s+([+-]?\d+))?$/i.exec(value);
    if (fixed !== null) {
      return fixed[1] === undefined ? 'fixed' : 'fixed ' + String(parseInt(fixed[1], 10));
    }
    var ext = /^extends\s+(\S+)$/i.exec(value);
    if (ext !== null) {
      var target = ext[1];
      var lower = target!.toLowerCase();
      if (!counterStyleIdent(target!) ||
          COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return null;
      if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1) target = lower;
      return 'extends ' + target;
    }
    return null;
  }
  function parseCounterAdditive(text: unknown): string | null {
    var parts = String(text).split(',');
    var entries: string[] = [];
    var previous: number | null = null;
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!.trim();
      if (part === '') return null;
      var match = /^([+-]?\d+)\s+(.+)$/.exec(part);
      if (match === null) return null;
      var weight = parseInt(match[1]!, 10);
      if (weight < 0) return null;
      if (previous !== null && weight >= previous) return null;
      previous = weight;
      var symbols = parseCounterSymbols(match[2]);
      if (symbols === null || symbols.length !== 1) return null;
      entries.push(weight + ' ' + symbols[0]);
    }
    return entries.length === 0 ? null : entries.join(', ');
  }
  function parseCounterRange(text: unknown): string | null {
    var value = String(text).trim();
    if (/^auto$/i.test(value)) return 'auto';
    var parts = value.split(',');
    var out: string[] = [];
    for (var index = 0; index < parts.length; index++) {
      var words = parts[index]!.trim().split(/\s+/);
      if (words.length !== 2) return null;
      var first = /^[+-]?\d+$/.test(words[0]!) ? parseInt(words[0]!, 10) : null;
      if (first === null) return null;
      var second;
      if (/^[+-]?\d+$/.test(words[1]!)) {
        second = parseInt(words[1]!, 10);
      } else if (/^infinity$/i.test(words[1]!)) {
        second = Infinity;
      } else {
        return null;
      }
      if (second < first) return null;
      out.push(first + ' ' + (second === Infinity ? 'infinity' : String(second)));
    }
    return out.length === 0 ? null : out.join(', ');
  }
  function parseCounterPad(text: unknown): string | null {
    var match = /^([+-]?\d+)\s+(.+)$/.exec(String(text).trim());
    if (match === null) return null;
    var length = parseInt(match[1]!, 10);
    if (length < 0) return null;
    var symbols = parseCounterSymbols(match[2]);
    if (symbols === null || symbols.length !== 1) return null;
    return length + ' ' + symbols[0];
  }
  function parseCounterNegative(text: unknown): string | null {
    var symbols = parseCounterSymbols(text);
    if (symbols === null || symbols.length > 2) return null;
    return symbols.join(' ');
  }
  function parseCounterFallback(text: unknown): string | null {
    var value = String(text).trim();
    if (!counterStyleIdent(value)) return null;
    var lower = value.toLowerCase();
    if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return null;
    if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1) return lower;
    return value;
  }
  function counterStyleSystemName(value: unknown): string {
    if (value === undefined || value === '') return '';
    return String(value).trim().split(/\s+/)[0]!.toLowerCase();
  }
  function syncCounterRule(rule: Record<string, unknown>): void {
    var sheet = (rule as { __zipSheet?: unknown }).__zipSheet;
    if (sheet === undefined || SHEETS === undefined) return;
    var state = SHEETS.get(sheet as object);
    if (state === undefined || state.ownerNode === undefined || state.ownerNode === null) return;
    var parts = [];
    for (var index = 0; index < state.rules.length; index++) {
      if (state.rules[index] && typeof state.rules[index].cssText === 'string') {
        parts.push(state.rules[index].cssText);
      }
    }
    state.ownerNode.textContent = parts.join('\n');
  }
  function makeCounterStyleRule(name: unknown, body: unknown): Record<string, unknown> {
    var rule = Object.create(CSSCounterStyleRule.prototype);
    var data = {
      name: String(name).trim(), system: '', symbols: '', additiveSymbols: '',
      negative: '', prefix: '', suffix: '', range: '', pad: '', fallback: '',
      speakAs: ''
    };
    Object.defineProperty(rule, '__zipCounter', {value: data, configurable: true});
    var declarations = parse(String(body));
    for (var index = 0; index < declarations.length; index++) {
      var item = declarations[index];
      if (item === null || item === undefined || item.important === true) continue;
      var property = String(item.name).toLowerCase();
      var value = String(item.value).trim();
      if (property === 'system') data.system = parseCounterSystem(value) || data.system;
      else if (property === 'symbols') data.symbols = parseCounterSymbols(value) ? parseCounterSymbols(value)!.join(' ') : data.symbols;
      else if (property === 'additive-symbols') data.additiveSymbols = parseCounterAdditive(value) || data.additiveSymbols;
      else if (property === 'negative') data.negative = parseCounterNegative(value) || data.negative;
      else if (property === 'prefix') { var prefix = parseCounterSymbols(value); if (prefix && prefix.length === 1) data.prefix = prefix[0]!; }
      else if (property === 'suffix') { var suffix = parseCounterSymbols(value); if (suffix && suffix.length === 1) data.suffix = suffix[0]!; }
      else if (property === 'range') data.range = parseCounterRange(value) || data.range;
      else if (property === 'pad') data.pad = parseCounterPad(value) || data.pad;
      else if (property === 'fallback') data.fallback = parseCounterFallback(value) || data.fallback;
      else if (property === 'speak-as') data.speakAs = value;
    }
    return rule;
  }
  function CSSCounterStyleRule() {
    throw new TypeError('Illegal constructor');
  }
  function counterData(rule: object): Record<string, string> {
    if (rule === null || typeof rule !== 'object' ||
        (rule as { __zipCounter?: Record<string, string> }).__zipCounter === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return (rule as { __zipCounter?: Record<string, string> }).__zipCounter!;
  }
  function counterGetter(property: string, key?: string): () => string {
    return function (this: Record<string, string>): string { return counterData(this)[key || property]!; };
  }
  Object.defineProperty(CSSCounterStyleRule.prototype, Symbol.toStringTag, {
    value: 'CSSCounterStyleRule', configurable: true
  });
  Object.defineProperty(CSSCounterStyleRule.prototype, 'name', {
    get: counterGetter('name'),
    set: function (value) {
      var data = counterData(this);
      var text = String(value).trim();
      if (!counterStyleIdent(text)) return;
      var lower = text.toLowerCase();
      if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return;
      (data as { name: string }).name = COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1 ? lower : text;
      syncCounterRule(this);
    },
    enumerable: true, configurable: true
  });
  var COUNTER_DESCRIPTORS = [
    ['system', 'system'], ['symbols', 'symbols'],
    ['additiveSymbols', 'additive-symbols'], ['negative', 'negative'],
    ['prefix', 'prefix'], ['suffix', 'suffix'], ['range', 'range'],
    ['pad', 'pad'], ['fallback', 'fallback'], ['speakAs', 'speak-as']
  ];
  for (var counterIndex = 0; counterIndex < COUNTER_DESCRIPTORS.length; counterIndex++) {
    (function (key, cssName) {
      var parseValue: (value: string, data: Record<string, string>) => string | null;
      if (key === 'system') {
        parseValue = function (value: string, data: Record<string, string>): string | null {
          var parsed = parseCounterSystem(value);
          if (parsed === null) return null;
          if ((data as { system?: string }).system !== '' &&
              counterStyleSystemName(parsed) !== counterStyleSystemName((data as { system?: string }).system)) return null;
          return parsed;
        };
      } else if (key === 'symbols') {
        parseValue = function (value: string, data: Record<string, string>): string | null {
          var symbols = parseCounterSymbols(value);
          if (symbols === null) return null;
          var system = counterStyleSystemName((data as { system?: string }).system);
          if ((system === 'alphabetic' || system === 'numeric' ||
               system === 'symbolic') && symbols.length < 2) return null;
          return symbols.join(' ');
        };
      } else if (key === 'additiveSymbols') {
        parseValue = parseCounterAdditive;
      } else if (key === 'negative') {
        parseValue = parseCounterNegative;
      } else if (key === 'range') {
        parseValue = parseCounterRange;
      } else if (key === 'pad') {
        parseValue = parseCounterPad;
      } else if (key === 'fallback') {
        parseValue = parseCounterFallback;
      } else if (key === 'speakAs') {
        parseValue = function (value: string) { return value.trim() === '' ? null : value.trim(); };
      } else {
        parseValue = function (value: string) {
          var symbols = parseCounterSymbols(value);
          if (symbols === null || symbols.length !== 1) return null;
          return symbols[0]!;
        };
      }
      function getter(this: Record<string, string>): string { return counterData(this)[key!]!; }
      function setter(this: Record<string, string>, value: unknown) {
        var data = counterData(this);
        var parsed = parseValue(String(value), data);
        if (parsed === null || parsed === undefined) return;
        data[key!] = parsed;
        syncCounterRule(this);
      }
      Object.defineProperty(CSSCounterStyleRule.prototype, key!, {
        get: getter, set: setter, enumerable: true, configurable: true
      });
      void cssName;
    })(COUNTER_DESCRIPTORS[counterIndex]![0], COUNTER_DESCRIPTORS[counterIndex]![1]);
  }
  Object.defineProperty(CSSCounterStyleRule.prototype, 'cssText', {
    get: function () {
      var data = counterData(this);
      var parts = [];
      for (var index = 0; index < COUNTER_DESCRIPTORS.length; index++) {
        var key = COUNTER_DESCRIPTORS[index]![0];
        var cssName = COUNTER_DESCRIPTORS[index]![1];
        if (data[key!] !== '' && data[key!] !== undefined) {
          parts.push(cssName + ': ' + data[key!] + ';');
        }
      }
      return '@counter-style ' + (data as { name?: string }).name + ' { ' + parts.join(' ') + ' }';
    },
    set: function (value) {
      var data = counterData(this);
      var text = String(value);
      var match = /^@counter-style\s+(\S+)\s*\{([\s\S]*)\}\s*$/.exec(text.trim());
      if (match === null) return;
      var replacement = makeCounterStyleRule(match[1], match[2]);
      var parsed = (replacement as { __zipCounter?: Record<string, string> }).__zipCounter!;
      for (var key in parsed) data[key] = parsed[key]!;
      syncCounterRule(this);
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(CSSCounterStyleRule.prototype, 'type', {
    value: 11, enumerable: true, configurable: true
  });
  (globalThis as unknown as { CSSCounterStyleRule: unknown }).CSSCounterStyleRule = CSSCounterStyleRule;

  // Splits a stylesheet into top-level rules. Nested blocks of an at-rule are
  // kept in the text of that rule; the selectors and declarations of plain
  // rules are parsed on demand.
  function parseRules(text: unknown): ParsedRule[] {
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
      var counterMatch = /^@counter-style\s+(\S+)\s*$/i.exec(prelude);
      if (counterMatch !== null) {
        rules.push(makeCounterStyleRule(counterMatch[1], body));
      } else if (prelude !== '' && prelude.charAt(0) !== '@') {
        rules.push({
          selectorText: prelude,
          cssText: prelude + ' {' + body + '}',
          declarations: parse(body)
        });
      }
    }
    return rules;
  }

  function ruleList(rules: ParsedRule[]): StyleSheetListLike {
    var list = {
      length: rules.length,
      item: function (index: number) {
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
    return list as unknown as StyleSheetListLike;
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
      var list: MediaListLike = {
        length: 1,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position]! : '';
        }
      };
      list.mediaText = 'all';
      return list;
    },
    enumerable: true, configurable: true
  });
  (globalThis as unknown as { CSSImportRule: unknown }).CSSImportRule = CSSImportRule;
  function StyleSheet() {
    throw new TypeError('Illegal constructor');
  }
  (globalThis as unknown as { StyleSheet: unknown }).StyleSheet = StyleSheet;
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
    value: function (ruleText: unknown, index: number) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var parsed = parseRules(String(ruleText));
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var inserted: unknown[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        if (parsed[ri]!.__zipCounter !== undefined) {
          Object.defineProperty(parsed[ri], '__zipSheet', {
            value: this, configurable: true
          });
        } else {
          Object.defineProperty(parsed[ri], 'type', {
            value: 1, enumerable: true, configurable: true
          });
        }
        inserted.push(parsed[ri]);
      }
      if (inserted.length === 0) return position;
      var args = ([position, 0] as unknown[]).concat(inserted);
      Array.prototype.splice.apply(state.rules, args as unknown as [number, number, ...unknown[]]);
      state.list = undefined;
      return position;
    },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
    value: function (index: number) {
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
      var list: MediaListLike = {
        length: parts.length,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position]! : '';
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
  (globalThis as unknown as { CSSStyleSheet: unknown }).CSSStyleSheet = CSSStyleSheet;
  type StyleSheetDocument = Document;
  globalThis.__zipDocumentStyleSheets = function (document: StyleSheetDocument) {
    var nodes = document && typeof document.querySelectorAll === 'function'
      ? document.querySelectorAll('style,link') : [];
    var sheets: StyleSheetListLike = [];
    for (var si = 0; si < nodes.length; si++) {
      var node = nodes[si];
      var sheet = null;
      if (node!.localName === 'style') {
        sheet = styleSheetFor(node!);
      } else if (node!.localName === 'link' && linkActive(node!)) {
        sheet = LINK_SHEETS.get(node!);
        if (sheet === undefined) sheet = null;
      }
      if (sheet !== null) sheets.push(sheet);
    }
    sheets.item = function (index) {
      var position = toUnsignedLong(index);
      return position < sheets.length ? sheets[position] : null;
    };
    return sheets;
  } as unknown as (...args: unknown[]) => unknown;

