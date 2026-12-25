import { DECLS, ELEMENTS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS, SVG_NS } from './state';
import { normalizeSvgSpecified } from './normalize-svg';
import { normalizeColor } from './normalize-color';
import {
  calcExpression,
  fmtNum,
  isLengthUnit,
  lengthFactor,
  normalizeLength,
  numericToken,
} from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { isValidLengthMath, simplifyMathNumberText } from './zoom-value';
import { find, put, toUnsignedLong } from './properties';
import type { StyleItem } from './computed-values';
import { itemsOf } from './computed-items';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import { isGridLonghand, prepareGridValue } from './grid';
import {
  canonicalProperty,
  isShorthand,
  prepareAlignmentValue,
  mathType,
  prepareFlexBasis,
  prepareGapValue,
  setShorthand,
} from './shorthands';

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
  'reading-flow': 'normal source-order flex-visual flex-flow grid-rows grid-columns grid-order',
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
  color: 'single',
  'background-color': 'single',
  'border-bottom-color': 'list',
  'border-color': 'list',
  'border-left-color': 'list',
  'border-right-color': 'list',
  'border-top-color': 'list',
  'caret-color': 'caret',
  'column-rule-color': 'single',
};

var MODERN_COLOR_FUNCTION = /^(?:lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)\(/i;

// Size properties. Each accepts a non-negative length, percentage, calc() or
// a content keyword. `allowAuto` adds `auto`, `allowNone` adds `none`,
// `allowBox` adds one `content-box` or `border-box` word, and
// `allowAvailable` adds the `available` and bare `fit-content` keywords.
var SIZE_PROPERTIES: Record<
  string,
  { allowAuto: boolean; allowNone: boolean; allowBox: boolean; allowAvailable: boolean }
> = {
  width: { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: true },
  height: { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: true },
  'block-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'inline-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-block-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-inline-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-height': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-width': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'max-block-size': { allowAuto: false, allowNone: true, allowBox: false, allowAvailable: false },
  'max-inline-size': { allowAuto: false, allowNone: true, allowBox: false, allowAvailable: false },
  'max-height': { allowAuto: false, allowNone: true, allowBox: true, allowAvailable: true },
  'max-width': { allowAuto: false, allowNone: true, allowBox: true, allowAvailable: true },
};

var SIZE_LENGTH = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'auto',
} as const;

export function isSizeProperty(name: string): boolean {
  return SIZE_PROPERTIES[name] !== undefined;
}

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
  order: { integer: true, allowAuto: false, minOne: false },
  orphans: { integer: true, allowAuto: false, minOne: true },
  widows: { integer: true, allowAuto: false, minOne: true },
  'z-index': { integer: true, allowAuto: true, minOne: false },
};

var NUMBER_SYNTAX = /^[+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/;
var INTEGER_SYNTAX = /^[+-]?\d+$/;
var MATH_FUNCTION =
  /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(.*\)$/;

// Length properties that accept a math function in their value. The table
// records whether a percentage is allowed and leaves non-math values to the
// later passes.
var LENGTH_MATH_PROPERTIES: Record<string, { allowPercent: boolean }> = {
  'margin-top': { allowPercent: true },
  'margin-right': { allowPercent: true },
  'margin-bottom': { allowPercent: true },
  'margin-left': { allowPercent: true },
  'padding-top': { allowPercent: true },
  'padding-right': { allowPercent: true },
  'padding-bottom': { allowPercent: true },
  'padding-left': { allowPercent: true },
  'border-top-width': { allowPercent: false },
  'border-right-width': { allowPercent: false },
  'border-bottom-width': { allowPercent: false },
  'border-left-width': { allowPercent: false },
  'text-indent': { allowPercent: true },
  'word-spacing': { allowPercent: true },
};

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
  if (/^(?:rgba?|hsla?)\(/i.test(token)) {
    if (/^(?:rgba?|hsla?)\(\s*from\b/i.test(token)) return token;
    return null;
  }
  if (MODERN_COLOR_FUNCTION.test(token)) return token;
  if (/^contrast-color\(/i.test(token)) {
    return /^contrast-color\(\s*(?!(?:max|min)\b)(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]+(?:\([^()]*\))?)\s*\)$/.test(
      token,
    )
      ? token
      : null;
  }
  if (/^[a-z-]+\(/i.test(token)) return token;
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

function checkSizeToken(
  token: string,
  grammar: { allowAuto: boolean; allowNone: boolean; allowBox: boolean; allowAvailable: boolean },
): string | null {
  if (token === 'content-box' || token === 'border-box') {
    return grammar.allowBox ? token : null;
  }
  if (token === 'auto') return grammar.allowAuto ? token : null;
  if (token === 'none') return grammar.allowNone ? token : null;
  if (token === 'min-content' || token === 'max-content') return token;
  if (token === 'fit-content') return grammar.allowAvailable ? token : null;
  if (token === 'available') return grammar.allowAvailable ? token : null;
  if (token.slice(0, 12) === 'fit-content(' && token.charAt(token.length - 1) === ')') {
    var inner = token.slice(12, -1).trim();
    var normalizedInner = normalizeLength(SIZE_LENGTH, inner, 'specified');
    return normalizedInner === null ? null : 'fit-content(' + normalizedInner + ')';
  }
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(token)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    var mathKind = mathValueKind(token);
    if (mathKind !== 'length' && mathKind !== 'percentage' && mathKind !== 'mixed') return null;
    return canonicalMathValue(token);
  }
  return normalizeLength(SIZE_LENGTH, token, 'specified');
}

function checkSize(name: string, text: string): string | null | undefined {
  var grammar = SIZE_PROPERTIES[name];
  if (grammar === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  var tokens = colorTokens(lower);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var size: string | null = null;
  var box: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token === 'content-box' || token === 'border-box') {
      if (box !== null || !grammar.allowBox) return null;
      box = token;
      continue;
    }
    if (size !== null) return null;
    size = checkSizeToken(token, grammar);
    if (size === null) return null;
  }
  if (size === null) return null;
  return box === null ? size : size + ' ' + box;
}

function checkNumber(name: string, text: string): string | null | undefined {
  var grammar = NUMBER_PROPERTIES[name];
  if (grammar === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var numberKind = mathValueKind(closed);
    if (numberKind !== 'number') return null;
    return canonicalMathValue(closed);
  }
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

// `opacity` takes a number or percentage, and a `calc()` of one of those.
function checkOpacity(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var opacityKind = mathValueKind(closed);
    if (opacityKind !== 'number' && opacityKind !== 'percentage') return null;
    return canonicalMathValue(closed);
  }
  if (!/^[+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(lower)) return null;
  return text;
}

// `tab-size` takes a non-negative number or length, and a `calc()` of one of
// those. A percentage and a mixed sum are invalid.
function checkTabSize(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    if (!balanced(lower)) return null;
    var tabExpr = calcExpression(text.slice(5, -1), true, { fontSize: 16 });
    if (tabExpr === null) return null;
    if (!tabExpr.length) return text;
    return tabExpr.px === 0 && tabExpr.pct !== 0 ? null : text;
  }
  var match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%?|[a-z]*)$/i.exec(lower);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0) return null;
  var unit = match[2]!;
  if (unit === '%') return null;
  if (unit !== '' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return text;
}

// `letter-spacing` takes `normal`, a length, a percentage or a `calc()` of a
// length or percentage. A mixed sum with a number is invalid.
function checkLetterSpacing(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'normal') return lower;
  if (lower.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    if (!balanced(lower)) return null;
    if (/(?:min|max|clamp|progress|abs|sign|round|mod|rem|pow|sqrt|hypot|log|exp|sin|cos|tan)\(/i.test(lower)) {
      var calcSpacingKind = mathValueKind(text);
      if (
        calcSpacingKind !== 'length' &&
        calcSpacingKind !== 'percentage' &&
        calcSpacingKind !== 'mixed'
      ) {
        return null;
      }
      return canonicalMathValue(text);
    }
    var spacingExpr = calcExpression(text.slice(5, -1), true, { fontSize: 16 });
    if (spacingExpr === null || !spacingExpr.length) return null;
    return text;
  }
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(text)) return null;
    var spacingType = mathValueKind(text);
    if (spacingType === 'length' || spacingType === 'percentage' || spacingType === 'mixed') {
      return canonicalMathValue(text);
    }
    return null;
  }
  var spacingMatch = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%?|[a-z]*)$/i.exec(lower);
  if (spacingMatch === null) return null;
  var spacingNumber = Number(spacingMatch[1]);
  if (!isFinite(spacingNumber)) return null;
  var spacingUnit = spacingMatch[2]!;
  if (spacingUnit === '') return spacingNumber === 0 ? text : null;
  if (spacingUnit !== '%' && lengthFactor(spacingUnit, { fontSize: 16 }) === null) return null;
  return text;
}

// `outline-offset` takes one length, a `calc()` or a math function. A
// percentage, a mixed type and an invalid math call are rejected.
function checkOutlineOffset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(text)) return null;
    if (mathType(text) !== 'length') return null;
    if (!isValidLengthMath(text, { fontSize: 16 })) return null;
    return text;
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number)) return null;
  if (unit === '') return number === 0 ? text : null;
  if (unit === '%') return null;
  if (unit !== 'px' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return text;
}

// `scale` takes `none`, one to three numbers or percentages. A math function
// with constant arguments folds to its numeric value in `calc()`.
function translateComponent(token: string, allowPercent: boolean): string | null {
  if (/^(?:calc|min|max|clamp)\(/i.test(token)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    var kind = mathValueKind(token);
    if (kind === 'length' || (allowPercent && (kind === 'percentage' || kind === 'mixed'))) {
      return canonicalMathValue(token);
    }
    return null;
  }
  var match = numericToken(token);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit === '%') return allowPercent ? fmtNum(number) + '%' : null;
  if (!isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

// `translate` takes `none` or one to three length-percentage values, with a
// length-only third value. A trailing zero px value is omitted in serialization.
function checkTranslate(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var tokens = colorTokens(text);
  if (tokens.length < 1 || tokens.length > 3) return null;
  var x = translateComponent(tokens[0]!, true);
  if (x === null) return null;
  if (tokens.length === 1) return x;
  var y = translateComponent(tokens[1]!, true);
  if (y === null) return null;
  if (tokens.length === 2) return y === '0px' ? x : x + ' ' + y;
  var z = translateComponent(tokens[2]!, false);
  if (z === null) return null;
  if (z === '0px') return y === '0px' ? x : x + ' ' + y;
  return x + ' ' + y + ' ' + z;
}

// Positional offsets take `auto` or a length-percentage value; `calc()`
// nesting folds to its canonical form.
function checkInsetOffset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'auto') return 'auto';
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(text)) {
    if (!balanced(text) || text.charAt(text.length - 1) !== ')') return null;
    var kind = mathValueKind(text);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(text);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit !== '%' && !isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

// Time properties accept a time or a math function of time. Only a math value
// is normalized here; other values keep the previous pass-through behavior.
function checkTimeMath(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (!/(?:calc|min|max|clamp)\(/i.test(text)) return text;
  var closed = text;
  var openParens = 0;
  for (var charIndex = 0; charIndex < closed.length; charIndex++) {
    if (closed.charAt(charIndex) === '(') openParens++;
    else if (closed.charAt(charIndex) === ')') openParens--;
    if (openParens < 0) return null;
  }
  while (openParens-- > 0) closed += ')';
  if (mathValueKind(closed) !== 'time') return null;
  return canonicalMathValue(closed);
}

function rewriteResolutionMath(text: string): string | null {
  var out = '';
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch === '"' || ch === "'") {
      var end = index + 1;
      while (end < text.length && text.charAt(end) !== ch) {
        if (text.charAt(end) === '\\') end++;
        end++;
      }
      if (end < text.length) end++;
      out += text.slice(index, end);
      index = end;
      continue;
    }
    if (/[a-z-]/i.test(ch) && (index === 0 || !/[a-z0-9-]/i.test(text.charAt(index - 1)))) {
      var nameMatch = /^[a-z][a-z0-9-]*/i.exec(text.slice(index));
      if (nameMatch !== null && text.charAt(index + nameMatch[0].length) === '(') {
        var lowerName = nameMatch[0].toLowerCase();
        if (
          lowerName === 'calc' ||
          lowerName === 'min' ||
          lowerName === 'max' ||
          lowerName === 'clamp'
        ) {
          var depth = 0;
          var close = index + nameMatch[0].length;
          for (; close < text.length; close++) {
            var symbol = text.charAt(close);
            if (symbol === '(') depth++;
            else if (symbol === ')') {
              depth--;
              if (depth === 0) break;
            }
          }
          if (close < text.length) {
            var token = text.slice(index, close + 1);
            if (balanced(token) && mathType(token) === 'resolution') {
              var canonical = canonicalMathValue(token);
              if (canonical === null) return null;
              out += canonical;
              index = close + 1;
              continue;
            }
          }
        }
      }
      if (nameMatch === null) {
        out += ch;
        index++;
      } else {
        out += nameMatch[0];
        index += nameMatch[0].length;
      }
      continue;
    }
    out += ch;
    index++;
  }
  return out;
}

// `background-image` keeps its written value, but a resolution math function
// inside `image-set()` serializes in canonical form.
function prepareBackgroundImage(text: string): string | null {
  if (!/(?:calc|min|max|clamp)\(/i.test(text)) return text;
  return rewriteResolutionMath(text);
}

function checkScale(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  if (lower === 'none') return lower;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var simplifiedScale = simplifyMathNumberText(closed);
    if (simplifiedScale !== null) return simplifiedScale;
    var scaleKind = mathType(closed);
    if (scaleKind === 'percentage' || scaleKind === 'number') {
      return canonicalMathValue(closed);
    }
    return null;
  }
  return text;
}

// `zoom` takes `normal`, a non-negative number or a non-negative percentage.
// Negative values and other keywords are invalid.
function checkZoom(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'normal') return lower;
  if (MATH_FUNCTION.test(lower)) return balanced(lower) ? text : null;
  var match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/.exec(lower);
  return match === null ? null : lower;
}

export function prepareDeclaration(
  name: string,
  raw: unknown,
  element: Element | null,
): string | null {
  var text = String(raw)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();
  if (text === '') return text;
  name = canonicalProperty(name);
  if (/var\(|env\(|attr\(/i.test(text)) return text;
  if (name === 'row-gap' || name === 'column-gap') return prepareGapValue(text);
  if (name === 'flex-basis') return prepareFlexBasis(text);
  if (isGridLonghand(name)) return prepareGridValue(name, text);
  if (name === 'writing-mode') return writingModeValue(text);
  if (name === 'text-orientation') return textOrientationValue(text);
  if (name === 'text-combine-upright') return textCombineUprightValue(text);
  if (
    name === 'align-content' ||
    name === 'justify-content' ||
    name === 'align-items' ||
    name === 'justify-items' ||
    name === 'align-self' ||
    name === 'justify-self'
  ) {
    return prepareAlignmentValue(name, text);
  }
  if (name === 'glyph-orientation-horizontal') return null;
  if (name === 'baseline-source') return 'auto';
  if (name === 'math-style' || name === 'math-shift') {
    var mathKeyword = text.toLowerCase();
    return mathKeyword === 'normal' || mathKeyword === 'compact' ? mathKeyword : null;
  }
  if (
    name === 'animation-duration' ||
    name === 'animation-delay' ||
    name === 'transition-duration' ||
    name === 'transition-delay'
  ) {
    return checkTimeMath(text);
  }
  if (name === 'background-image') return prepareBackgroundImage(text);
  if (name === 'border') {
    var borderTokens = colorTokens(text);
    var borderChanged = false;
    for (var borderIndex = 0; borderIndex < borderTokens.length; borderIndex++) {
      var borderToken = borderTokens[borderIndex]!;
      if (/^(?:calc|min|max|clamp)\(/i.test(borderToken)) {
        var canonicalBorderWidth = checkSizeToken(borderToken, {
          allowAuto: false,
          allowNone: false,
          allowBox: false,
          allowAvailable: false,
        });
        if (canonicalBorderWidth !== null) {
          borderTokens[borderIndex] = canonicalBorderWidth;
          borderChanged = true;
        }
      }
    }
    return borderChanged ? borderTokens.join(' ') : text;
  }
  if (name === 'left' || name === 'right' || name === 'top' || name === 'bottom') {
    return checkInsetOffset(text);
  }
  if (name === 'translate') return checkTranslate(text);
  if (name === 'outline-offset') return checkOutlineOffset(text);
  if (name === 'scale') return checkScale(text);
  if (name === 'zoom') return checkZoom(text);
  if (name === 'opacity') return checkOpacity(text);
  if (name === 'tab-size') return checkTabSize(text);
  if (name === 'letter-spacing') return checkLetterSpacing(text);
  if (LENGTH_MATH_PROPERTIES[name] !== undefined && MATH_FUNCTION.test(text.toLowerCase())) {
    if (!balanced(text)) return null;
    var lengthKind = mathValueKind(text);
    var lengthRule = LENGTH_MATH_PROPERTIES[name]!;
    if (
      lengthKind !== 'length' &&
      !(lengthRule.allowPercent && (lengthKind === 'percentage' || lengthKind === 'mixed'))
    ) {
      return null;
    }
    return canonicalMathValue(text);
  }
  if (name === 'math-depth') {
    var depthText = text.toLowerCase();
    if (depthText === 'auto-add') return depthText;
    var addValue = /^add\((\d+)\)$/.exec(depthText);
    if (addValue !== null) return 'add(' + String(parseInt(addValue[1]!, 10)) + ')';
    if (/^\d+$/.test(depthText)) return String(parseInt(depthText, 10));
    return null;
  }
  var keywordValue = checkKeyword(name, text);
  if (keywordValue !== undefined) return keywordValue;
  var numeric = checkNumber(name, text);
  if (numeric !== undefined) return numeric;
  var color = checkColor(name, text);
  if (color !== undefined) return color;
  var size = checkSize(name, text);
  if (size !== undefined) return size;
  // CSS filter functions on an SVG element are not the SVG marker keywords.
  if (name === 'filter' && /^[a-z-]+\(/i.test(text) && balanced(text)) return text;
  // On an HTML element, `clip-path` takes a URL or a basic shape; on an SVG
  // element it is the SVG paint form.
  if (
    name === 'clip-path' &&
    (element === null || element === undefined || element.namespaceURI !== SVG_NS)
  ) {
    var clip = text.trim();
    if (
      clip.toLowerCase() === 'none' ||
      /^(?:url|inset|circle|ellipse|polygon|path|rect|xywh)\(/i.test(clip)
    ) {
      return clip;
    }
    return null;
  }
  var def = SVG_DEFS[name];
  if (def === undefined) return text;
  var isSvg = element !== null && element !== undefined && element.namespaceURI === SVG_NS;
  if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') && !isSvg) {
    return text;
  }
  var normalized = normalizeSvgSpecified(name, text, 'specified');
  return normalized === null ? null : normalized;
}

// Validates and stores one written value. A shorthand is expanded into its
// longhands and an empty value clears them. Returns false when the value is
// invalid and leaves the list unchanged.
export function assignDeclaration(
  items: StyleItem[],
  rawName: string,
  rawText: string,
  important: boolean,
  element: Element | null,
): boolean {
  var property = canonicalProperty(String(rawName).toLowerCase());
  var text = String(rawText).trim();
  if (isShorthand(property)) {
    return setShorthand(items, property, text, important);
  }
  var prepared = prepareDeclaration(property, text, element);
  if (prepared === null) return false;
  var position = find(items, property);
  if (prepared === '') {
    if (property === 'marker') setMarkerShorthand(items, '');
    else if (position !== -1) items.splice(position, 1);
    return true;
  }
  if (property === 'marker') setMarkerShorthand(items, prepared);
  else put(items, property, prepared, important);
  return true;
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
