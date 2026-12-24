// The computed value of `zoom`.
//
// `zoom` takes `normal`, a non-negative number or percentage, or a math
// expression with `calc()` and `sign()`. The computed value is a number:
// `normal` and zero compute to 1 and percentages divide by 100. Unit values
// inside `sign()` resolve to canonical units (CSS pixels for lengths, radians
// for angles) so the sign compares them.

import { fmtNum } from './normalize-length';
import type { StyleCtx } from './state';

type Quantity = { kind: 'number' | 'length' | 'angle'; value: number };

var LENGTH_UNITS: Record<string, number> = {
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  in: 96,
  pt: 96 / 72,
  pc: 16,
};

var ANGLE_UNITS: Record<string, number> = {
  deg: Math.PI / 180,
  rad: 1,
  grad: Math.PI / 200,
  turn: Math.PI * 2,
};

function containerWidthOf(element: Element | null | undefined): number {
  var node: Node | null = element === null || element === undefined ? null : element.parentNode;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    try {
      var target = node as Element & { ownerDocument?: Document | null };
      var view = target.ownerDocument?.defaultView ?? globalThis;
      var style =
        typeof view.getComputedStyle === 'function' ? view.getComputedStyle(target) : null;
      var width =
        style === null || style === undefined ? '' : String(style.getPropertyValue('width'));
      var match = /^(\d+(?:\.\d+)?)px$/.exec(width.trim());
      if (match !== null && Number(match[1]) > 0) return Number(match[1]);
    } catch (error) {}
    node = node.parentNode;
    depth++;
  }
  return (globalThis.innerWidth || 1024) / 1;
}

function unitQuantity(
  unit: string,
  number: number,
  ctx: StyleCtx,
  container: number,
): Quantity | null {
  if (unit === '') return { kind: 'number', value: number };
  if (unit === '%') return { kind: 'number', value: number / 100 };
  if (LENGTH_UNITS[unit] !== undefined) {
    return { kind: 'length', value: number * LENGTH_UNITS[unit]! };
  }
  if (ANGLE_UNITS[unit] !== undefined) {
    return { kind: 'angle', value: number * ANGLE_UNITS[unit]! };
  }
  var font = ctx.fontSize ?? 16;
  var rootFont = ctx.rootFontSize ?? 16;
  var line = ctx.lineHeight ?? font * 1.2;
  var rootLine = ctx.rootLineHeight ?? rootFont * 1.2;
  var width = ctx.viewport ? ctx.viewport.width : globalThis.innerWidth || 1024;
  var height = ctx.viewport ? ctx.viewport.height : globalThis.innerHeight || 768;
  if (unit === 'em') return { kind: 'length', value: number * font };
  if (unit === 'rem') return { kind: 'length', value: number * rootFont };
  if (unit === 'lh') return { kind: 'length', value: number * line };
  if (unit === 'rlh') return { kind: 'length', value: number * rootLine };
  if (unit === 'vw') return { kind: 'length', value: (number * width) / 100 };
  if (unit === 'vh') return { kind: 'length', value: (number * height) / 100 };
  if (unit === 'vmin') return { kind: 'length', value: (number * Math.min(width, height)) / 100 };
  if (unit === 'vmax') return { kind: 'length', value: (number * Math.max(width, height)) / 100 };
  if (unit === 'cqw') return { kind: 'length', value: (number * container) / 100 };
  if (unit === 'cqh') return { kind: 'length', value: (number * height) / 100 };
  if (unit === 'ex' || unit === 'ch') return { kind: 'length', value: number * font * 0.5 };
  return null;
}

type Token =
  | { type: 'number'; number: number; unit: string }
  | { type: 'word'; word: string }
  | { type: 'op'; op: string };

function tokenize(source: string): Token[] | null {
  var tokens: Token[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if (
      ch === '(' ||
      ch === ')' ||
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === ','
    ) {
      tokens.push({ type: 'op', op: ch });
      index++;
      continue;
    }
    var numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(source.slice(index));
    if (numberMatch !== null) {
      index += numberMatch[0].length;
      var unitMatch = /^[a-z%]*/i.exec(source.slice(index));
      var unit = unitMatch === null ? '' : unitMatch[0].toLowerCase();
      index += unit.length;
      tokens.push({ type: 'number', number: Number(numberMatch[0]), unit: unit });
      continue;
    }
    var wordMatch = /^[a-z][a-z0-9-]*/i.exec(source.slice(index));
    if (wordMatch !== null) {
      tokens.push({ type: 'word', word: wordMatch[0].toLowerCase() });
      index += wordMatch[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

function evaluate(source: string, ctx: StyleCtx, container: () => number): Quantity | null {
  var tokens = tokenize(source);
  if (tokens === null || tokens.length === 0) return null;
  var position = 0;
  function peek(): Token | undefined {
    return tokens![position];
  }
  function isOp(token: Token | undefined, op: string): boolean {
    return token !== undefined && token.type === 'op' && token.op === op;
  }
  function primary(): Quantity | null {
    var token = peek();
    if (token === undefined) return null;
    if (token.type === 'number') {
      position++;
      return unitQuantity(token.unit, token.number, ctx, container());
    }
    if (token.type === 'op' && (token.op === '(' || token.op === '-' || token.op === '+')) {
      if (token.op !== '(') {
        position++;
        var operand = primary();
        if (operand === null) return null;
        return token.op === '-' ? { kind: operand.kind, value: -operand.value } : operand;
      }
      position++;
      var inner = sum();
      if (inner === null || !isOp(peek(), ')')) return null;
      position++;
      return inner;
    }
    if (token.type === 'word') {
      position++;
      if (token.word === 'infinity') return { kind: 'number', value: Infinity };
      if (token.word === 'nan') return { kind: 'number', value: NaN };
      if (!isOp(peek(), '(')) return null;
      position++;
      var argument = sum();
      if (argument === null || !isOp(peek(), ')')) return null;
      position++;
      if (token.word === 'sign') {
        if (isNaN(argument.value)) return { kind: 'number', value: NaN };
        return { kind: 'number', value: argument.value < 0 ? -1 : argument.value > 0 ? 1 : 0 };
      }
      if (token.word === 'calc' || token.word === 'abs') {
        return token.word === 'abs'
          ? { kind: argument.kind, value: Math.abs(argument.value) }
          : argument;
      }
      return null;
    }
    return null;
  }
  function product(): Quantity | null {
    var value = primary();
    if (value === null) return null;
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = primary();
      if (right === null) return null;
      if (op === '/') {
        if (right.kind !== 'number' || right.value === 0) return null;
        value = { kind: value.kind, value: value.value / right.value };
      } else if (value.kind === 'number') {
        value = { kind: right.kind, value: value.value * right.value };
      } else if (right.kind === 'number') {
        value = { kind: value.kind, value: value.value * right.value };
      } else {
        return null;
      }
    }
    return value;
  }
  function sum(): Quantity | null {
    var value = product();
    if (value === null) return null;
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = product();
      if (right === null || right.kind !== value.kind) return null;
      value = {
        kind: value.kind,
        value: op === '+' ? value.value + right.value : value.value - right.value,
      };
    }
    return value;
  }
  var result = sum();
  if (result === null || position !== tokens.length) return null;
  return result;
}

// Evaluates one math function argument to a CSS number, including `abs()`
// and `sign()` with infinity and NaN.
export function evaluateMathNumberText(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var container: number | null = null;
  var result = evaluate(String(raw).trim(), ctx, function () {
    if (container === null) container = containerWidthOf(element);
    return container;
  });
  if (result === null || result.kind !== 'number') return null;
  return result.value;
}

// Evaluates one `calc()` value to a CSS number, with `sign()` resolved and
// container query units measured against the nearest sized ancestor.
export function evaluateCalcNumber(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var text = String(raw).trim().toLowerCase();
  if (text.slice(0, 5) !== 'calc(' || text.charAt(text.length - 1) !== ')') return null;
  var container: number | null = null;
  var result = evaluate(text.slice(5, -1), ctx, function () {
    if (container === null) container = containerWidthOf(element);
    return container;
  });
  if (result === null || result.kind !== 'number' || !isFinite(result.value)) return null;
  return result.value;
}

// Evaluates one `calc()` value to a CSS length in pixels, with `sign()`
// resolved against the element context.
export function evaluateCalcLength(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var text = String(raw).trim().toLowerCase();
  if (text.slice(0, 5) !== 'calc(' || text.charAt(text.length - 1) !== ')') return null;
  var container: number | null = null;
  var result = evaluate(text.slice(5, -1), ctx, function () {
    if (container === null) container = containerWidthOf(element);
    return container;
  });
  if (result === null || result.kind !== 'length' || !isFinite(result.value)) return null;
  return result.value;
}

export function computedZoomValue(
  raw: unknown,
  ctx: StyleCtx,
  element?: Element | null,
): string | null {
  var text = String(raw).trim().toLowerCase();
  if (text === 'normal' || text === 'inherit' || text === 'initial' || text === 'unset') {
    return '1';
  }
  var value: number | null = null;
  if (text.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    var container: number | null = null;
    var result = evaluate(text.slice(5, -1), ctx, function () {
      if (container === null) container = containerWidthOf(element);
      return container;
    });
    if (result === null) return null;
    if (result.kind === 'number') value = result.value;
    else if (result.kind === 'length' && result.value === 0) value = 0;
    else return null;
  } else {
    var match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+))(%?)$/.exec(text);
    if (match === null) return null;
    value = Number(match[1]);
    if (match[2] === '%') value = value / 100;
  }
  if (value === null || !isFinite(value) || value < 0) return null;
  if (value === 0) value = 1;
  return fmtNum(value);
}
