// Parsing, serialization and computed values of the CSS Grid placement and
// auto-track properties. Track templates live in the layout engine; this
// module covers the values the style engine must validate on its own:
// `grid-auto-flow`, `grid-template-areas`, `grid-auto-columns`,
// `grid-auto-rows`, the four placement longhands and the `grid-row`,
// `grid-column` and `grid-area` shorthands.

import { calcExpression, fmtNum, normalizeLength } from './normalize-length';
import type { StyleCtx, SvgDef } from './state';
import type { StyleItem } from './computed-values';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var MATH_INTEGER = /^(?:calc|min|max|clamp)\(/i;
var TRACK_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
} as unknown as SvgDef;

var LONGHANDS = [
  'grid-auto-columns',
  'grid-auto-rows',
  'grid-auto-flow',
  'grid-column-end',
  'grid-column-start',
  'grid-row-end',
  'grid-row-start',
  'grid-template-areas',
  'grid-template-columns',
  'grid-template-rows',
];

export var GRID_LONGHANDS = LONGHANDS;
export var GRID_SHORTHANDS = ['grid-row', 'grid-column', 'grid-area', 'grid-template', 'grid'];

export function isGridLonghand(name: string): boolean {
  return LONGHANDS.indexOf(name) !== -1;
}

export function isGridShorthand(name: string): boolean {
  return GRID_SHORTHANDS.indexOf(name) !== -1;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

function balanced(text: string): boolean {
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === '';
}

// Splits on whitespace, respecting parentheses, brackets, quotes and CSS
// escapes (an escape terminator space stays inside its token).
function splitGridTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var bracket = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '\\') {
      current += ch;
      if (index + 1 < text.length) {
        index++;
        current += text.charAt(index);
        var hex = /[0-9a-fA-F]/.test(text.charAt(index));
        if (hex) {
          for (var h = 0; h < 5 && index + 1 < text.length; h++) {
            if (!/[0-9a-fA-F]/.test(text.charAt(index + 1))) break;
            index++;
            current += text.charAt(index);
          }
          if (index + 1 < text.length && /\s/.test(text.charAt(index + 1))) {
            index++;
            current += text.charAt(index);
          }
        }
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    if (depth === 0 && bracket === 0 && /\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function splitTopLevel(text: string, separator: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

function unescapedIdent(token: string): string {
  return token.replace(/\\(?:[0-9a-fA-F]{1,6}\s?|[^\n\r\f])/g, 'x');
}

// Normalizes the written form of a hex escape: the optional whitespace after
// the digits stays only when the next character is itself a hex digit.
function canonicalIdent(token: string): string {
  var result = '';
  for (var index = 0; index < token.length; index++) {
    var ch = token.charAt(index);
    if (ch !== '\\') {
      result += ch;
      continue;
    }
    var hex = /^[0-9a-fA-F]{1,6}/.exec(token.slice(index + 1));
    if (hex === null) {
      result += ch;
      if (index + 1 < token.length) {
        index++;
        result += token.charAt(index);
      }
      continue;
    }
    var digits = hex[0];
    var after = index + 1 + digits.length;
    if (after < token.length && /\s/.test(token.charAt(after))) {
      if (after + 1 < token.length && /[0-9a-fA-F]/.test(token.charAt(after + 1))) {
        result += '\\' + digits + ' ';
        index = after;
        continue;
      }
      result += '\\' + digits;
      index = after;
      continue;
    }
    result += '\\' + digits;
    index = after - 1;
  }
  return result;
}

function isCustomIdent(token: string): boolean {
  if (token === '') return false;
  if (!/^-?(?:[A-Za-z_\u0080-\uFFFF]|\\|--)/.test(token) && !/^--/.test(token)) {
    // The test above rejects a leading digit; let the full pattern below
    // decide escapes such as `\31 st`.
    if (token.charAt(0) !== '\\') return false;
  }
  var plain = unescapedIdent(token);
  if (!/^(?:--|-?[A-Za-z_\u0080-\uFFFF])[-_A-Za-z0-9\u0080-\uFFFF]*$/.test(plain)) return false;
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'span' || WIDE.test(lower)) return false;
  return true;
}

function mathInteger(token: string): string | null {
  if (!MATH_INTEGER.test(token) || token.charAt(token.length - 1) !== ')' || !balanced(token)) {
    return null;
  }
  var lower = token.toLowerCase();
  var symbolic = /^calc\(\s*sibling-index\(\)\s*-\s*([0-9]+)\s*\)$/.exec(lower);
  if (symbolic === null) {
    symbolic = /^calc\(\s*-([0-9]+)\s*\+\s*sibling-index\(\)\s*\)$/.exec(lower);
  }
  if (symbolic !== null) {
    return 'calc(-' + String(parseInt(symbolic[1]!, 10)) + ' + sibling-index())';
  }
  if (/^min\(/.test(lower) || /^max\(/.test(lower) || /^clamp\(/.test(lower)) {
    var open = lower.indexOf('(');
    var args = splitTopLevel(token.slice(open + 1, -1), ',');
    var numbers: number[] = [];
    for (var index = 0; index < args.length; index++) {
      var arg = args[index]!.trim();
      var inner = mathInteger(arg);
      if (inner !== null) {
        var innerMatch = /^calc\((-?[0-9]+)\)$/.exec(inner);
        if (innerMatch === null) return null;
        numbers.push(parseInt(innerMatch[1]!, 10));
        continue;
      }
      if (!/^-?[0-9]+$/.test(arg)) return null;
      numbers.push(parseInt(arg, 10));
    }
    if (numbers.length === 0) return null;
    var result = numbers[0]!;
    if (/^min\(/.test(lower)) {
      for (var minI = 1; minI < numbers.length; minI++) {
        result = Math.min(result, numbers[minI]!);
      }
    } else if (/^max\(/.test(lower)) {
      for (var maxI = 1; maxI < numbers.length; maxI++) {
        result = Math.max(result, numbers[maxI]!);
      }
    } else {
      if (numbers.length !== 3) return null;
      result = Math.min(Math.max(numbers[0]!, numbers[1]!), numbers[2]!);
    }
    return 'calc(' + fmtNum(result) + ')';
  }
  var value = calcExpression(lower.slice(5, -1), false, { fontSize: 16 });
  if (value === null) return null;
  if (value.length) return null;
  return 'calc(' + fmtNum(value.num!) + ')';
}

function parseGridLine(text: string): string | null {
  var tokens = splitGridTokens(text.trim());
  if (tokens.length === 0) return null;
  var span = false;
  var spanIndex = -1;
  var auto = false;
  var integer: string | null = null;
  var literalInteger: number | null = null;
  var math = false;
  var ident: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lower = token.toLowerCase();
    if (lower === 'auto') {
      if (auto) return null;
      auto = true;
      continue;
    }
    if (lower === 'span') {
      if (span) return null;
      span = true;
      spanIndex = index;
      continue;
    }
    if (/^[+-]?[0-9]+$/.test(token)) {
      if (integer !== null) return null;
      var whole = parseInt(token, 10);
      if (whole === 0) return null;
      literalInteger = whole;
      integer = String(whole);
      continue;
    }
    if (MATH_INTEGER.test(token)) {
      var evaluated = mathInteger(token);
      if (evaluated === null || integer !== null) return null;
      integer = evaluated;
      math = true;
      continue;
    }
    if (isCustomIdent(token)) {
      if (ident !== null) return null;
      ident = canonicalIdent(token);
      continue;
    }
    return null;
  }
  if (auto) {
    if (span || integer !== null || ident !== null || tokens.length !== 1) return null;
    return 'auto';
  }
  if (span) {
    if (integer === null && ident === null) return null;
    if (!math && literalInteger !== null && literalInteger < 0) return null;
    if (integer !== null && ident !== null && spanIndex !== 0 && spanIndex !== tokens.length - 1) {
      return null;
    }
    var parts = ['span'];
    if (integer !== null && !(integer === '1' && ident !== null)) parts.push(integer);
    if (ident !== null) parts.push(ident);
    return parts.join(' ');
  }
  if (ident !== null) {
    if (integer === null) return ident;
    return integer + ' ' + ident;
  }
  if (integer !== null) return integer;
  return null;
}

function isSingleIdent(line: string): boolean {
  return isCustomIdent(line);
}

function impliedEnd(line: string): string {
  return isSingleIdent(line) ? line : 'auto';
}

function parseGridAutoFlow(text: string): string | null {
  var tokens = splitGridTokens(stripComments(text).trim().toLowerCase());
  if (tokens.length === 0 || tokens.length > 2) return null;
  var row = false;
  var column = false;
  var dense = false;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token === 'row') {
      if (row || column) return null;
      row = true;
    } else if (token === 'column') {
      if (row || column) return null;
      column = true;
    } else if (token === 'dense') {
      if (dense) return null;
      dense = true;
    } else {
      return null;
    }
  }
  if (column && dense) return 'column dense';
  if (column) return 'column';
  if (dense) return 'dense';
  return 'row';
}

function parseAreaCells(content: string): string[] | null {
  var cells = content.trim().split(/\s+/);
  if (cells.length === 0 || cells[0] === '') return null;
  var row: string[] = [];
  for (var cellIndex = 0; cellIndex < cells.length; cellIndex++) {
    var cell = cells[cellIndex]!;
    if (/^\.+$/.test(cell)) {
      row.push('.');
      continue;
    }
    var plain = unescapedIdent(cell);
    if (!/^[-_A-Za-z0-9\u0080-\uFFFF]+$/.test(plain)) return null;
    row.push(cell);
  }
  return row;
}

function parseGridAreas(text: string): string | null {
  var source = stripComments(text).trim();
  if (source.toLowerCase() === 'none') return 'none';
  var rows: string[][] = [];
  var index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source.charAt(index))) index++;
    if (index >= source.length) break;
    var quote = source.charAt(index);
    if (quote !== '"' && quote !== "'") return null;
    index++;
    var content = '';
    var closed = false;
    while (index < source.length) {
      var ch = source.charAt(index);
      if (ch === '\\' && index + 1 < source.length) {
        content += ch + source.charAt(index + 1);
        index += 2;
        continue;
      }
      if (ch === quote) {
        closed = true;
        index++;
        break;
      }
      content += ch;
      index++;
    }
    if (!closed) return null;
    if (index < source.length && !/\s/.test(source.charAt(index))) return null;
    var row = parseAreaCells(content);
    if (row === null) return null;
    if (rows.length > 0 && rows[0]!.length !== row.length) return null;
    rows.push(row);
  }
  if (rows.length === 0) return null;
  return rows
    .map(function (row: string[]): string {
      return '"' + row.join(' ') + '"';
    })
    .join(' ');
}

function trackLength(token: string, mode: string, ctx: StyleCtx | null): string | null {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return lower;
  var fr = /^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))fr$/i.exec(token);
  if (fr !== null) {
    var flex = Number(fr[1]!);
    if (!isFinite(flex) || flex < 0) return null;
    return fmtNum(flex) + 'fr';
  }
  return normalizeLength(TRACK_DEF, token, mode, ctx);
}

function parseTrackBreadth(
  token: string,
  inflexible: boolean,
  mode: string,
  ctx: StyleCtx | null,
): string | null {
  var lower = token.toLowerCase();
  if (inflexible && /fr$/i.test(lower)) return null;
  return trackLength(token, mode, ctx);
}

function parseTrackSize(token: string, mode: string, ctx: StyleCtx | null): string | null {
  var lower = token.toLowerCase();
  if (lower.slice(0, 7) === 'minmax(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
    var inner = token.slice(7, -1);
    var args = splitTopLevel(inner, ',');
    if (args.length !== 2) return null;
    var min = parseTrackBreadth(args[0]!, true, mode, ctx);
    if (min === null) return null;
    var max = parseTrackBreadth(args[1]!, false, mode, ctx);
    if (max === null) return null;
    return 'minmax(' + min + ', ' + max + ')';
  }
  if (lower.slice(0, 12) === 'fit-content(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
    var inside = token.slice(12, -1).trim();
    if (splitTopLevel(inside, ',').length !== 1) return null;
    if (inside === '' || splitGridTokens(inside).length !== 1) return null;
    var length = normalizeLength(TRACK_DEF, inside, mode, ctx);
    if (length === null) return null;
    return 'fit-content(' + length + ')';
  }
  return trackLength(token, mode, ctx);
}

function isLengthPercentage(token: string): boolean {
  return normalizeLength(TRACK_DEF, token, 'specified', null) !== null;
}

function isFixedBreadth(token: string): boolean {
  return isLengthPercentage(token);
}

function isInflexibleBreadth(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  return isLengthPercentage(token);
}

function isTrackBreadth(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  if (/^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)fr$/i.test(token)) {
    var flex = Number(token.slice(0, -2));
    return isFinite(flex) && flex >= 0;
  }
  return isLengthPercentage(token);
}

function isFixedSize(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower.slice(0, 12) === 'fit-content(') return false;
  if (lower.slice(0, 7) === 'minmax(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return false;
    var args = splitTopLevel(token.slice(7, -1), ',');
    if (args.length !== 2) return false;
    var first = args[0]!.trim();
    var second = args[1]!.trim();
    return (
      (isFixedBreadth(first) && isTrackBreadth(second)) ||
      (isInflexibleBreadth(first) && isFixedBreadth(second))
    );
  }
  return isFixedBreadth(token);
}

interface TrackItem {
  kind: 'line' | 'size' | 'repeat';
  text: string;
  fixed: boolean;
  autoOk: boolean;
  autoRepeat?: boolean;
  allFixed?: boolean;
}

function isIntrinsicSize(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  if (lower.slice(0, 7) === 'minmax(') return true;
  return lower.slice(0, 12) === 'fit-content(';
}

function parseTrackSequence(
  text: string,
  mode: string,
  ctx: StyleCtx | null,
  allowRepeat: boolean,
): TrackItem[] | null {
  var tokens = splitGridTokens(stripComments(text).trim());
  if (tokens.length === 0) return null;
  var items: TrackItem[] = [];
  var justSawLine = false;
  var trackCount = 0;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.charAt(0) === '[') {
      if (token.charAt(token.length - 1) !== ']') return null;
      if (justSawLine) return null;
      var names = splitGridTokens(token.slice(1, -1));
      var canonicalNames: string[] = [];
      for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
        if (!isCustomIdent(names[nameIndex]!)) return null;
        canonicalNames.push(names[nameIndex]!);
      }
      items.push({
        kind: 'line',
        text: canonicalNames.length === 0 ? '' : '[' + canonicalNames.join(' ') + ']',
        fixed: false,
        autoOk: false,
      });
      justSawLine = true;
      continue;
    }
    justSawLine = false;
    var lower = token.toLowerCase();
    if (lower.slice(0, 7) === 'repeat(') {
      if (!allowRepeat) return null;
      if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
      var args = splitTopLevel(token.slice(7, -1), ',');
      if (args.length !== 2) return null;
      var countText = args[0]!.trim();
      var countLower = countText.toLowerCase();
      var autoRepeat = countLower === 'auto-fill' || countLower === 'auto-fit';
      var count = '';
      if (autoRepeat) {
        count = countLower;
      } else {
        if (!/^[+]?[0-9]+$/.test(countText)) return null;
        var amount = parseInt(countText, 10);
        if (!isFinite(amount) || amount < 1) return null;
        count = String(amount);
      }
      var inner = parseTrackSequence(args[1]!, mode, ctx, false);
      if (inner === null) return null;
      var sizesInside = 0;
      var allFixed = true;
      var allAutoOk = true;
      var innerParts: string[] = [];
      for (var innerIndex = 0; innerIndex < inner.length; innerIndex++) {
        var innerItem = inner[innerIndex]!;
        if (innerItem.kind === 'size') {
          sizesInside++;
          if (!innerItem.fixed) allFixed = false;
          if (!innerItem.autoOk) allAutoOk = false;
        }
        if (innerItem.text !== '') innerParts.push(innerItem.text);
      }
      if (sizesInside === 0 || innerParts.length === 0) return null;
      if (autoRepeat && !allAutoOk) return null;
      items.push({
        kind: 'repeat',
        text: 'repeat(' + count + ', ' + innerParts.join(' ') + ')',
        fixed: allFixed,
        autoOk: allAutoOk,
        autoRepeat: autoRepeat,
        allFixed: allFixed,
      });
      trackCount++;
      continue;
    }
    var size = parseTrackSize(token, mode, ctx);
    if (size === null) return null;
    items.push({
      kind: 'size',
      text: size,
      fixed: isFixedSize(token),
      autoOk: isFixedSize(token) || isIntrinsicSize(token),
    });
    trackCount++;
  }
  if (trackCount === 0) return null;
  return items;
}

function parseTrackTemplate(text: string, mode: string, ctx: StyleCtx | null): string | null {
  var source = stripComments(text).trim();
  if (source.toLowerCase() === 'none') return 'none';
  var items = parseTrackSequence(source, mode, ctx, true);
  if (items === null) return null;
  var autoRepeats = 0;
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.kind === 'repeat' && items[index]!.autoRepeat) autoRepeats++;
  }
  if (autoRepeats > 1) return null;
  if (autoRepeats === 1) {
    for (var check = 0; check < items.length; check++) {
      var item = items[check]!;
      if (item.kind === 'line') continue;
      if (item.kind === 'repeat' && item.autoRepeat) continue;
      if (!item.fixed) return null;
    }
  }
  var parts: string[] = [];
  for (var out = 0; out < items.length; out++) {
    if (items[out]!.text !== '') parts.push(items[out]!.text);
  }
  return parts.length === 0 ? null : parts.join(' ');
}

function parseTrackList(text: string, mode: string, ctx: StyleCtx | null): string | null {
  var tokens = splitGridTokens(stripComments(text).trim());
  if (tokens.length === 0) return null;
  var sizes: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var size = parseTrackSize(tokens[index]!, mode, ctx);
    if (size === null) return null;
    sizes.push(size);
  }
  return sizes.join(' ');
}

// Canonical specified value of a grid longhand. Returns null for an invalid
// value so the declaration or the stylesheet item is dropped.
export function prepareGridValue(name: string, text: string): string | null {
  var trimmed = stripComments(text).trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (name === 'grid-auto-flow') return parseGridAutoFlow(trimmed);
  if (name === 'grid-template-areas') return parseGridAreas(trimmed);
  if (name === 'grid-auto-columns' || name === 'grid-auto-rows') {
    return parseTrackList(trimmed, 'specified', null);
  }
  if (name === 'grid-template-columns' || name === 'grid-template-rows') {
    var rowMath = parseTrackTemplate(trimmed, 'specified', null);
    if (rowMath !== null) return rowMath;
    if (/^(?:calc|min|max|clamp|round|mod|rem|abs|sign)\(/i.test(lower) && balanced(trimmed)) {
      return trimmed;
    }
    return null;
  }
  if (
    name === 'grid-row-start' ||
    name === 'grid-row-end' ||
    name === 'grid-column-start' ||
    name === 'grid-column-end'
  ) {
    return parseGridLine(trimmed);
  }
  return null;
}

function lineNamesFromToken(token: string): string[] | null {
  if (token.charAt(0) !== '[' || token.charAt(token.length - 1) !== ']') return null;
  var names = splitGridTokens(token.slice(1, -1));
  var result: string[] = [];
  for (var index = 0; index < names.length; index++) {
    if (!isCustomIdent(names[index]!)) return null;
    result.push(names[index]!);
  }
  return result;
}

function isQuotedToken(token: string): boolean {
  if (token.length < 2) return false;
  var quote = token.charAt(0);
  return (quote === '"' || quote === "'") && token.charAt(token.length - 1) === quote;
}

function parseTemplateAreasForm(text: string): Array<[string, string]> | null {
  var parts = splitTopLevel(text, '/');
  if (parts.length < 1 || parts.length > 2) return null;
  if (parts[0] === '') return null;
  var cols = 'none';
  if (parts.length === 2) {
    if (parts[1] === '') return null;
    if (parts[1]!.trim().toLowerCase() === 'none') return null;
    var parsedCols = parseTrackTemplate(parts[1]!, 'specified', null);
    if (parsedCols === null) return null;
    cols = parsedCols;
  }
  var tokens = splitGridTokens(parts[0]!);
  if (tokens.length === 0) return null;
  var index = 0;
  function readLineNames(): string[] | null {
    var names = lineNamesFromToken(tokens[index]!);
    if (names === null) return null;
    index++;
    return names;
  }
  var initialNames: string[] = [];
  if (index < tokens.length && tokens[index]!.charAt(0) === '[') {
    var leading = readLineNames();
    if (leading === null) return null;
    initialNames = leading;
  }
  var rows: Array<{ size: string; before: string[] }> = [];
  var areaRows: string[] = [];
  var trailingNames: string[] = [];
  var nextRowNames: string[] | null = null;
  while (index < tokens.length) {
    var token = tokens[index]!;
    if (!isQuotedToken(token)) return null;
    index++;
    var cells = parseAreaCells(token.slice(1, -1));
    if (cells === null) return null;
    if (areaRows.length > 0) {
      var previousCells = splitGridTokens(areaRows[areaRows.length - 1]!.slice(1, -1));
      if (previousCells.length !== cells.length) return null;
    }
    areaRows.push('"' + cells.join(' ') + '"');
    var before = rows.length === 0 ? initialNames : nextRowNames === null ? [] : nextRowNames;
    nextRowNames = null;
    var rowSize = 'auto';
    if (index < tokens.length) {
      var nextToken = tokens[index]!;
      if (nextToken.charAt(0) !== '[' && !isQuotedToken(nextToken)) {
        var parsedSize = parseTrackSize(nextToken, 'specified', null);
        if (parsedSize === null) return null;
        rowSize = parsedSize;
        index++;
      }
    }
    trailingNames = [];
    if (index < tokens.length && tokens[index]!.charAt(0) === '[') {
      var tail = readLineNames();
      if (tail === null) return null;
      trailingNames = tail;
    }
    if (index < tokens.length) {
      if (tokens[index]!.charAt(0) === '[') {
        var nextNames = readLineNames();
        if (nextNames === null) return null;
        nextRowNames = trailingNames.concat(nextNames);
        trailingNames = [];
        if (index >= tokens.length || !isQuotedToken(tokens[index]!)) return null;
      } else if (!isQuotedToken(tokens[index]!)) {
        return null;
      } else {
        nextRowNames = trailingNames;
        trailingNames = [];
      }
    }
    rows.push({ size: rowSize, before: before });
  }
  if (rows.length === 0) return null;
  var rowParts: string[] = [];
  for (var rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    var row = rows[rowIndex]!;
    if (row.before.length > 0) rowParts.push('[' + row.before.join(' ') + ']');
    rowParts.push(row.size);
  }
  if (trailingNames.length > 0) rowParts.push('[' + trailingNames.join(' ') + ']');
  return [
    ['grid-template-rows', rowParts.join(' ')],
    ['grid-template-columns', cols],
    ['grid-template-areas', areaRows.join(' ')],
  ];
}

interface AutoFlowSide {
  hasAutoFlow: boolean;
  hasDense: boolean;
  rest: string[];
}

function readAutoFlowSide(text: string): AutoFlowSide | null {
  var tokens = splitGridTokens(text);
  var side: AutoFlowSide = { hasAutoFlow: false, hasDense: false, rest: [] };
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lower = token.toLowerCase();
    if (token.charAt(0) === '[' || isQuotedToken(token)) {
      side.rest.push(token);
      continue;
    }
    if (lower === 'auto-flow') {
      if (side.hasAutoFlow) return null;
      side.hasAutoFlow = true;
      continue;
    }
    if (lower === 'dense') {
      if (side.hasDense) return null;
      side.hasDense = true;
      continue;
    }
    side.rest.push(token);
  }
  return side;
}

var GRID_INITIAL_AUTO: Array<[string, string]> = [
  ['grid-auto-rows', 'auto'],
  ['grid-auto-columns', 'auto'],
  ['grid-auto-flow', 'row'],
];

function expandGrid(text: string, lower: string): Array<[string, string]> | null {
  var parts = splitTopLevel(text, '/');
  if (parts.length < 1 || parts.length > 2) return null;
  for (var emptyIndex = 0; emptyIndex < parts.length; emptyIndex++) {
    if (parts[emptyIndex] === '') return null;
  }
  if (parts.length === 1) {
    if (lower !== 'none' && splitGridTokens(text).length > 0) {
      for (var onlyIndex = 0; onlyIndex < parts.length; onlyIndex++) {
        var onlyInfo = readAutoFlowSide(parts[onlyIndex]!);
        if (onlyInfo === null || onlyInfo.hasAutoFlow || onlyInfo.hasDense) return null;
      }
    }
    var onlyTemplate = expandGridShorthand('grid-template', text);
    if (onlyTemplate === null) return null;
    return onlyTemplate.concat(GRID_INITIAL_AUTO);
  }
  var left = readAutoFlowSide(parts[0]!);
  var right = readAutoFlowSide(parts[1]!);
  if (left === null || right === null) return null;
  if (left.hasDense && !left.hasAutoFlow) return null;
  if (right.hasDense && !right.hasAutoFlow) return null;
  if (left.hasAutoFlow && (right.hasAutoFlow || right.hasDense)) return null;
  if (right.hasAutoFlow && (left.hasAutoFlow || left.hasDense)) return null;
  if (right.hasAutoFlow) {
    var rowTemplate = parseTrackTemplate(parts[0]!, 'specified', null);
    if (rowTemplate === null) return null;
    var autoColumns = 'auto';
    if (right.rest.length > 0) {
      var parsedAutoColumns = parseTrackList(right.rest.join(' '), 'specified', null);
      if (parsedAutoColumns === null) return null;
      autoColumns = parsedAutoColumns;
    }
    return [
      ['grid-template-rows', rowTemplate],
      ['grid-template-columns', 'none'],
      ['grid-template-areas', 'none'],
      ['grid-auto-rows', 'auto'],
      ['grid-auto-columns', autoColumns],
      ['grid-auto-flow', right.hasDense ? 'column dense' : 'column'],
    ];
  }
  if (left.hasAutoFlow) {
    var columnTemplate = parseTrackTemplate(parts[1]!, 'specified', null);
    if (columnTemplate === null) return null;
    var autoRows = 'auto';
    if (left.rest.length > 0) {
      var parsedAutoRows = parseTrackList(left.rest.join(' '), 'specified', null);
      if (parsedAutoRows === null) return null;
      autoRows = parsedAutoRows;
    }
    return [
      ['grid-template-rows', 'none'],
      ['grid-template-columns', columnTemplate],
      ['grid-template-areas', 'none'],
      ['grid-auto-rows', autoRows],
      ['grid-auto-columns', 'auto'],
      ['grid-auto-flow', left.hasDense ? 'dense' : 'row'],
    ];
  }
  var template = expandGridShorthand('grid-template', text);
  if (template === null) return null;
  return template.concat(GRID_INITIAL_AUTO);
}

export function expandGridShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = stripComments(text).trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (name === 'grid') {
    if (WIDE.test(lower)) {
      return [
        ['grid-template-rows', lower],
        ['grid-template-columns', lower],
        ['grid-template-areas', lower],
        ['grid-auto-rows', lower],
        ['grid-auto-columns', lower],
        ['grid-auto-flow', lower],
      ];
    }
    if (/var\(|env\(|attr\(/i.test(lower)) return null;
    return expandGrid(trimmed, lower);
  }
  var names =
    name === 'grid-row'
      ? ['grid-row-start', 'grid-row-end']
      : name === 'grid-column'
        ? ['grid-column-start', 'grid-column-end']
        : name === 'grid-area'
          ? ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']
          : name === 'grid-template'
            ? ['grid-template-rows', 'grid-template-columns', 'grid-template-areas']
            : null;
  if (names === null) return null;
  if (WIDE.test(lower)) {
    return names.map(function (longhand: string): [string, string] {
      return [longhand, lower];
    });
  }
  if (/var\(|env\(|attr\(/i.test(lower)) return null;
  if (name === 'grid-template') {
    if (lower === 'none') {
      return [
        ['grid-template-rows', 'none'],
        ['grid-template-columns', 'none'],
        ['grid-template-areas', 'none'],
      ];
    }
    var templateParts = splitTopLevel(trimmed, '/');
    if (templateParts.length > 2) return null;
    var firstTokens = splitGridTokens(templateParts[0]!);
    var hasString = false;
    for (var quoteIndex = 0; quoteIndex < firstTokens.length; quoteIndex++) {
      if (isQuotedToken(firstTokens[quoteIndex]!)) {
        hasString = true;
        break;
      }
    }
    if (hasString) return parseTemplateAreasForm(trimmed);
    if (templateParts.length !== 2) return null;
    if (templateParts[0] === '' || templateParts[1] === '') return null;
    var templateRows = parseTrackTemplate(templateParts[0]!, 'specified', null);
    var templateColumns = parseTrackTemplate(templateParts[1]!, 'specified', null);
    if (templateRows === null || templateColumns === null) return null;
    return [
      ['grid-template-rows', templateRows],
      ['grid-template-columns', templateColumns],
      ['grid-template-areas', 'none'],
    ];
  }
  var parts = splitTopLevel(trimmed, '/');
  if (name === 'grid-area') {
    if (parts.length < 1 || parts.length > 4) return null;
  } else if (parts.length < 1 || parts.length > 2) return null;
  var lines: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    if (parts[index] === '') return null;
    var line = parseGridLine(parts[index]!);
    if (line === null) return null;
    lines.push(line);
  }
  if (name === 'grid-row' || name === 'grid-column') {
    var start = lines[0]!;
    var end = lines.length === 2 ? lines[1]! : impliedEnd(start);
    return [
      [names[0]!, start],
      [names[1]!, end],
    ];
  }
  var rowStart = lines[0]!;
  var columnStart = lines.length >= 2 ? lines[1]! : isSingleIdent(rowStart) ? rowStart : 'auto';
  var rowEnd = lines.length >= 3 ? lines[2]! : impliedEnd(rowStart);
  var columnEnd = lines.length >= 4 ? lines[3]! : impliedEnd(columnStart);
  return [
    [names[0]!, rowStart],
    [names[1]!, columnStart],
    [names[2]!, rowEnd],
    [names[3]!, columnEnd],
  ];
}

function gridTemplateShorthandValue(get: (longhand: string) => string): string {
  var rows = get('grid-template-rows');
  var cols = get('grid-template-columns');
  var areas = get('grid-template-areas');
  if (rows === '' || cols === '' || areas === '') return '';
  var values = [rows, cols, areas];
  var allWide = true;
  for (var wideIndex = 0; wideIndex < values.length; wideIndex++) {
    if (!WIDE.test(values[wideIndex]!.toLowerCase())) {
      allWide = false;
      break;
    }
  }
  if (allWide) {
    for (var sameIndex = 1; sameIndex < values.length; sameIndex++) {
      if (values[sameIndex] !== rows) return '';
    }
    return rows;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (rows === 'none' && cols === 'none' && areas === 'none') return 'none';
  if (areas === 'none') return rows + ' / ' + cols;
  if (rows === 'none') return '';
  var areaRows = splitGridTokens(parseGridAreas(areas) === null ? '' : parseGridAreas(areas)!);
  if (areaRows.length === 0) return '';
  var rowTokens = splitGridTokens(rows);
  var namesPositions: string[][] = [[]];
  var sizes: string[] = [];
  for (var index = 0; index < rowTokens.length; index++) {
    var token = rowTokens[index]!;
    if (token.charAt(0) === '[') {
      var names = lineNamesFromToken(token);
      if (names === null) return '';
      var slot = namesPositions[namesPositions.length - 1]!;
      for (var nameIndex = 0; nameIndex < names.length; nameIndex++) slot.push(names[nameIndex]!);
      continue;
    }
    var size = parseTrackSize(token, 'specified', null);
    if (size === null) return '';
    sizes.push(size);
    namesPositions.push([]);
  }
  if (sizes.length !== areaRows.length) return '';
  var parts: string[] = [];
  if (namesPositions[0]!.length > 0) parts.push('[' + namesPositions[0]!.join(' ') + ']');
  for (var rowIndex = 0; rowIndex < areaRows.length; rowIndex++) {
    parts.push(areaRows[rowIndex]!);
    if (sizes[rowIndex] !== 'auto') parts.push(sizes[rowIndex]!);
    var afterNames = namesPositions[rowIndex + 1]!;
    if (afterNames.length > 0) parts.push('[' + afterNames.join(' ') + ']');
  }
  var serialized = parts.join(' ');
  if (cols !== 'none') serialized += ' / ' + cols;
  return serialized;
}

function gridAllShorthandValue(get: (longhand: string) => string): string {
  var rows = get('grid-template-rows');
  var cols = get('grid-template-columns');
  var areas = get('grid-template-areas');
  var autoRows = get('grid-auto-rows');
  var autoCols = get('grid-auto-columns');
  var flow = get('grid-auto-flow');
  var values = [rows, cols, areas, autoRows, autoCols, flow];
  for (var emptyIndex = 0; emptyIndex < values.length; emptyIndex++) {
    if (values[emptyIndex] === '') return '';
  }
  var allWide = true;
  for (var wideIndex = 0; wideIndex < values.length; wideIndex++) {
    if (!WIDE.test(values[wideIndex]!.toLowerCase())) {
      allWide = false;
      break;
    }
  }
  if (allWide) {
    for (var sameIndex = 1; sameIndex < values.length; sameIndex++) {
      if (values[sameIndex] !== rows) return '';
    }
    return rows;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (autoRows === 'auto' && autoCols === 'auto' && flow === 'row') {
    return gridTemplateShorthandValue(get);
  }
  if (flow === 'column' || flow === 'column dense') {
    if (cols !== 'none' || areas !== 'none' || autoRows !== 'auto') return '';
    var columnResult = rows + ' / auto-flow';
    if (flow === 'column dense') columnResult += ' dense';
    if (autoCols !== 'auto') columnResult += ' ' + autoCols;
    return columnResult;
  }
  if (flow === 'row' || flow === 'dense' || flow === 'row dense') {
    if (rows !== 'none' || areas !== 'none' || autoCols !== 'auto') return '';
    var rowResult = 'auto-flow';
    if (flow === 'dense' || flow === 'row dense') rowResult += ' dense';
    if (autoRows !== 'auto') rowResult += ' ' + autoRows;
    rowResult += ' / ' + cols;
    return rowResult;
  }
  return '';
}

export function gridShorthandValue(name: string, get: (longhand: string) => string): string {
  if (name === 'grid') return gridAllShorthandValue(get);
  if (name === 'grid-template') return gridTemplateShorthandValue(get);
  var names =
    name === 'grid-row'
      ? ['grid-row-start', 'grid-row-end']
      : name === 'grid-column'
        ? ['grid-column-start', 'grid-column-end']
        : name === 'grid-area'
          ? ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']
          : null;
  if (names === null) return '';
  var values: string[] = [];
  for (var index = 0; index < names.length; index++) {
    var value = get(names[index]!);
    if (value === '') return '';
    values.push(value);
  }
  var allWide = true;
  for (var wideIndex = 0; wideIndex < values.length; wideIndex++) {
    if (!WIDE.test(values[wideIndex]!.toLowerCase())) {
      allWide = false;
      break;
    }
  }
  if (allWide) {
    for (var sameIndex = 1; sameIndex < values.length; sameIndex++) {
      if (values[sameIndex] !== values[0]) return '';
    }
    return values[0]!;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (name === 'grid-row' || name === 'grid-column') {
    var start = values[0]!;
    var end = values[1]!;
    if (end === impliedEnd(start)) return start;
    return start + ' / ' + end;
  }
  var rowStart = values[0]!;
  var columnStart = values[1]!;
  var rowEnd = values[2]!;
  var columnEnd = values[3]!;
  var impliedColumnStart = isSingleIdent(rowStart) ? rowStart : 'auto';
  var impliedRowEnd = impliedColumnStart;
  var impliedColumnEnd = isSingleIdent(columnStart) ? columnStart : 'auto';
  var components = [rowStart];
  if (!(
    columnStart === impliedColumnStart &&
    rowEnd === impliedRowEnd &&
    columnEnd === impliedColumnEnd
  )) {
    components.push(columnStart);
    if (!(rowEnd === impliedRowEnd && columnEnd === impliedColumnEnd)) {
      components.push(rowEnd);
      if (columnEnd !== impliedColumnEnd) components.push(columnEnd);
    }
  }
  return components.join(' / ');
}

// Resolves the computed `<track-size>` lengths of the auto tracks against the
// element font size.
export function computeGridTracks(items: StyleItem[], ctx: StyleCtx): void {
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    if (item.name !== 'grid-auto-columns' && item.name !== 'grid-auto-rows') continue;
    var raw = String(item.value).trim();
    if (WIDE.test(raw.toLowerCase()) || /var\(|env\(|attr\(/i.test(raw)) continue;
    var computed = parseTrackList(raw, 'computed', ctx);
    if (computed !== null) item.value = computed;
  }
}
