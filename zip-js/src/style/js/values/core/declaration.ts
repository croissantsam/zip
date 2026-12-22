import { DECLS, ELEMENTS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS, SVG_NS } from './state';
import { normalizeSvgSpecified } from './normalize-svg';
import { normalizeColor } from './normalize-color';
import { find, put, toUnsignedLong } from './properties';
import type { StyleItem } from './computed-values';
import { itemsOf } from './computed-items';

export function CSSStyleDeclaration() {
  throw new TypeError('Illegal constructor');
}

export function accessor(
  name: string,
  get: (this: CSSStyleDeclaration) => unknown,
  set?: (this: CSSStyleDeclaration, value: unknown) => void,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    get: get,
    set: set,
    enumerable: true,
    configurable: true,
  } as PropertyDescriptor);
}

export function method(
  name: string,
  value: (this: CSSStyleDeclaration, ...args: unknown[]) => unknown,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    value: value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export var handler: ProxyHandler<CSSStyleDeclaration> = {
  get: function (target: CSSStyleDeclaration, key: string | symbol, receiver: CSSStyleDeclaration) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = itemsOf(receiver);
      var position = toUnsignedLong(key);
      return position >= items.length ? undefined : items[position]!.name;
    }
    var value = Reflect.get(target, key, receiver);
    if (value === undefined && typeof key === 'string' && SVG_DEFS[key] !== undefined) {
      var method = target.getPropertyValue;
      if (typeof method === 'function') {
        return method.call(receiver, key);
      }
    }
    return value;
  },
  has: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      return toUnsignedLong(key) < itemsOf(target).length;
    }
    if (typeof key === 'string' && SVG_DEFS[key] !== undefined) return true;
    return Reflect.has(target, key);
  },
  set: function (
    target: CSSStyleDeclaration,
    key: string | symbol,
    value: unknown,
    receiver: CSSStyleDeclaration,
  ) {
    return Reflect.set(target, key, value, receiver);
  },
  getOwnPropertyDescriptor: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = itemsOf(target);
      var position = toUnsignedLong(key);
      if (position >= items.length) {
        return undefined;
      }
      return {
        value: items[position]!.name,
        writable: false,
        enumerable: true,
        configurable: true,
      };
    }
    return Reflect.getOwnPropertyDescriptor(target, key);
  },
};

// Grammars of single-keyword properties. A value is one of the listed words,
// a CSS-wide keyword, or a substitution function that defers the check.
var KEYWORD_PROPERTIES: Record<string, string> = {
  'animation-composition': 'replace add accumulate',
  'animation-fill-mode': 'none forwards backwards both',
  'animation-play-state': 'running paused',
  'border-collapse': 'separate collapse',
  'break-after':
    'auto avoid avoid-page page left right recto verso avoid-column column avoid-region region',
  'break-before':
    'auto avoid avoid-page page left right recto verso avoid-column column avoid-region region',
  'break-inside': 'auto avoid avoid-page avoid-column avoid-region',
  'box-decoration-break': 'slice clone',
  'box-sizing': 'content-box border-box',
  'caption-side': 'top bottom',
  clear: 'none left right both inline-start inline-end',
  'column-span': 'none all auto',
  direction: 'ltr rtl',
  'empty-cells': 'show hide',
  'flex-direction': 'row row-reverse column column-reverse',
  'flex-wrap': 'nowrap wrap wrap-reverse',
  float: 'none left right inline-start inline-end',
  isolation: 'auto isolate',
  'list-style-position': 'inside outside',
  'mix-blend-mode':
    'normal multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity plus-darker plus-lighter',
  'object-fit': 'fill contain cover none scale-down',
  'overflow-wrap': 'normal break-word anywhere',
  'table-layout': 'auto fixed',
  'transform-box': 'content-box border-box fill-box stroke-box view-box',
  'unicode-bidi': 'normal embed isolate bidi-override isolate-override plaintext',
  'user-select': 'auto text none contain all',
  visibility: 'visible hidden collapse',
  'word-break': 'normal break-all keep-all break-word keep-hangul manual auto-phrase',
  'word-wrap': 'normal break-word anywhere',
};

// Color properties. `single` takes one color, `list` takes one to four
// colors for the border sides, and `caret` also takes the two-value form
// `<color> [auto | <color>]?` plus a lone `auto`.
var COLOR_PROPERTIES: Record<string, string> = {
  'background-color': 'single',
  'border-bottom-color': 'list',
  'border-color': 'list',
  'border-left-color': 'list',
  'border-right-color': 'list',
  'border-top-color': 'list',
  'caret-color': 'caret',
  'column-rule-color': 'single',
};

var MODERN_COLOR_FUNCTION = /^(?:lab|lch|oklab|oklch|color-mix|light-dark|device-cmyk)\(/i;

var WIDE_KEYWORDS: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-layer': true,
};

// Grammars of number properties. `integer` rejects fractional values;
// `allowAuto` accepts the `auto` keyword; `minOne` rejects zero and negatives.
var NUMBER_PROPERTIES: Record<string, { integer: boolean; allowAuto: boolean; minOne: boolean }> = {
  'column-count': { integer: true, allowAuto: true, minOne: true },
  'flex-grow': { integer: false, allowAuto: false, minOne: false },
  'flex-shrink': { integer: false, allowAuto: false, minOne: false },
  orphans: { integer: true, allowAuto: false, minOne: true },
  widows: { integer: true, allowAuto: false, minOne: true },
  'z-index': { integer: true, allowAuto: true, minOne: false },
};

var NUMBER_SYNTAX = /^[+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/;
var INTEGER_SYNTAX = /^[+-]?\d+$/;
var MATH_FUNCTION = /^(?:calc|min|max|clamp)\(.*\)$/;

function checkKeyword(name: string, text: string): string | null | undefined {
  var allowed = KEYWORD_PROPERTIES[name];
  if (allowed === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  var words = allowed.split(' ');
  for (var index = 0; index < words.length; index++) {
    if (words[index] === lower) return lower;
  }
  return null;
}

function balanced(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function colorTokens(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && /\s/.test(ch)) {
      if (current !== '') {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  return parts;
}

function checkColorToken(token: string): string | null {
  if (!balanced(token)) return null;
  var normalized = normalizeColor(token);
  if (normalized !== null) return normalized;
  if (MODERN_COLOR_FUNCTION.test(token)) return token;
  return null;
}

function checkColor(name: string, text: string): string | null | undefined {
  var mode = COLOR_PROPERTIES[name];
  if (mode === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (mode === 'single') return checkColorToken(text);
  var tokens = colorTokens(text);
  if (tokens.length === 0) return null;
  if (mode === 'caret') {
    if (tokens.length > 2) return null;
    if (tokens[0]!.toLowerCase() === 'auto') {
      return tokens.length === 1 ? 'auto' : null;
    }
    var first = checkColorToken(tokens[0]!);
    if (first === null) return null;
    if (tokens.length === 1) return first;
    if (tokens[1]!.toLowerCase() === 'auto') return first + ' auto';
    var second = checkColorToken(tokens[1]!);
    return second === null ? null : first + ' ' + second;
  }
  if (tokens.length > 4) return null;
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var value = checkColorToken(tokens[index]!);
    if (value === null) return null;
    parts.push(value);
  }
  return parts.join(' ');
}

function checkNumber(name: string, text: string): string | null | undefined {
  var grammar = NUMBER_PROPERTIES[name];
  if (grammar === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) return text;
  if (lower === 'auto') return grammar.allowAuto ? lower : null;
  if (grammar.integer) {
    if (!INTEGER_SYNTAX.test(lower)) return null;
    var whole = parseInt(lower, 10);
    if (grammar.minOne && whole < 1) return null;
    return String(whole);
  }
  if (!NUMBER_SYNTAX.test(lower)) return null;
  var parsed = Number(lower);
  return isFinite(parsed) ? String(parsed) : null;
}

export function prepareDeclaration(
  name: string,
  raw: unknown,
  element: Element | null,
): string | null {
  var text = String(raw).trim();
  if (text === '') return text;
  if (name === 'glyph-orientation-horizontal') return null;
  if (name === 'baseline-source') return 'auto';
  if (name === 'math-style' || name === 'math-shift') {
    var keyword = text.toLowerCase();
    return keyword === 'normal' || keyword === 'compact' ? keyword : null;
  }
  if (name === 'math-depth') {
    var depthText = text.toLowerCase();
    if (depthText === 'auto-add') return depthText;
    var addValue = /^add\((\d+)\)$/.exec(depthText);
    if (addValue !== null) return 'add(' + String(parseInt(addValue[1]!, 10)) + ')';
    if (/^\d+$/.test(depthText)) return String(parseInt(depthText, 10));
    return null;
  }
  var keyword = checkKeyword(name, text);
  if (keyword !== undefined) return keyword;
  var numeric = checkNumber(name, text);
  if (numeric !== undefined) return numeric;
  var color = checkColor(name, text);
  if (color !== undefined) return color;
  var def = SVG_DEFS[name];
  if (def === undefined) return text;
  var isSvg = element !== null && element !== undefined && element.namespaceURI === SVG_NS;
  if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') && !isSvg) {
    return text;
  }
  var normalized = normalizeSvgSpecified(name, text, 'specified');
  return normalized === null ? null : normalized;
}

export function markerFromItems(items: StyleItem[]): string {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var first = null;
  for (var index = 0; index < names.length; index++) {
    var position = find(items, names[index]!);
    if (position === -1) return '';
    if (first === null) first = items[position]!.value;
    else if (items[position]!.value !== first) return '';
  }
  return first === null ? '' : first;
}

export function setMarkerShorthand(items: StyleItem[], text: string): void {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var markerPosition = find(items, 'marker');
  if (markerPosition !== -1) items.splice(markerPosition, 1);
  if (text === '') {
    for (var remove = 0; remove < names.length; remove++) {
      var removePosition = find(items, names[remove]!);
      if (removePosition !== -1) items.splice(removePosition, 1);
    }
    return;
  }
  for (var index = 0; index < names.length; index++) {
    put(items, names[index]!, text, false);
  }
}

export function ruleDeclaration(rule: object, items: StyleItem[]): CSSStyleDeclaration {
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  RULE_DECLS.set(proxy, items);
  RULE_DECLS.set(target, items);
  RULE_DECL_RULES.set(proxy, rule);
  RULE_DECL_RULES.set(target, rule);
  return proxy;
}

export function declarationFor(element: Element): CSSStyleDeclaration {
  var existing = DECLS.get(element);
  if (existing !== undefined) {
    return existing;
  }
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  ELEMENTS.set(proxy, element);
  ELEMENTS.set(target, element);
  DECLS.set(element, proxy);
  return proxy;
}
