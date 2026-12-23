// Parsing and serialization of the alignment longhands, the gap longhands and
// the `gap`, `place-content`, `place-items` and `place-self` shorthands. The
// legacy `grid-gap`, `grid-row-gap` and `grid-column-gap` names are aliases of
// the modern properties.

import { splitValueTokens } from './env';
import {
  calcExpression,
  fmtNum,
  lengthFactor,
  normalizeLength,
  numericToken,
} from './normalize-length';
import type { StyleCtx, SvgDef } from './state';
import type { StyleItem } from './computed-values';
import {
  expandGridShorthand,
  gridShorthandValue,
  isGridLonghand,
  isGridShorthand,
  prepareGridValue,
} from './grid';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

export function canonicalProperty(name: string): string {
  if (name === 'grid-row-gap') return 'row-gap';
  if (name === 'grid-column-gap') return 'column-gap';
  if (name === 'grid-gap') return 'gap';
  return name;
}

export function isShorthand(name: string): boolean {
  return (
    name === 'gap' ||
    name === 'place-content' ||
    name === 'place-items' ||
    name === 'place-self' ||
    name === 'grid-template' ||
    isGridShorthand(name)
  );
}

export function shorthandLonghands(name: string): string[] | null {
  if (name === 'gap') return ['row-gap', 'column-gap'];
  if (name === 'place-content') return ['align-content', 'justify-content'];
  if (name === 'place-items') return ['align-items', 'justify-items'];
  if (name === 'place-self') return ['align-self', 'justify-self'];
  if (name === 'grid-row') return ['grid-row-start', 'grid-row-end'];
  if (name === 'grid-column') return ['grid-column-start', 'grid-column-end'];
  if (name === 'grid-area') {
    return ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'];
  }
  if (name === 'grid-template') {
    return ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'];
  }
  if (name === 'grid') {
    return [
      'grid-template-rows',
      'grid-template-columns',
      'grid-template-areas',
      'grid-auto-rows',
      'grid-auto-columns',
      'grid-auto-flow',
    ];
  }
  return null;
}

export function gapShorthandValue(row: string, column: string): string {
  if (row === '' || column === '') return '';
  if (row === column) return row;
  if (WIDE.test(row.toLowerCase()) || WIDE.test(column.toLowerCase())) return '';
  return row + ' ' + column;
}

export function shorthandFromValues(name: string, get: (longhand: string) => string): string {
  if (isGridShorthand(name)) return gridShorthandValue(name, get);
  var names = shorthandLonghands(name);
  if (names === null) return '';
  var first = get(names[0]!);
  var second = get(names[1]!);
  if (first === '' || second === '') return '';
  if (name === 'gap') return gapShorthandValue(first, second);
  if (first === second) return first;
  if (WIDE.test(first.toLowerCase()) || WIDE.test(second.toLowerCase())) return '';
  return first + ' ' + second;
}

function findItem(items: StyleItem[], name: string): number {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) return index;
  }
  return -1;
}

function putItem(items: StyleItem[], name: string, value: string, important: boolean): void {
  var position = findItem(items, name);
  if (position !== -1) {
    items[position]!.value = value;
    items[position]!.important = important;
    return;
  }
  items.push({ name: name, value: value, important: important });
}

function removeItem(items: StyleItem[], name: string): void {
  var position = findItem(items, name);
  if (position !== -1) items.splice(position, 1);
}

// `normal` or a non-negative `<length-percentage>`. A unitless zero becomes
// `0px`; the specified form of a `calc()` keeps its written order and its
// negative terms are clamped when the value computes.
export function prepareGapValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (lower === 'normal') return 'normal';
  if (/var\(|env\(|attr\(/.test(lower)) return trimmed;
  if (lower.slice(0, 5) === 'calc(') {
    if (lower.charAt(lower.length - 1) !== ')' || !balanced(lower)) return null;
    var calc = calcExpression(lower.slice(5, -1), true, { fontSize: 16 });
    return calc === null ? null : trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null) return null;
  var number = Number(match[1]!);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number) || number < 0) return null;
  if (unit === '') {
    if (number !== 0) return null;
    return '0px';
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return fmtNum(number) + unit;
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

export function prepareAlignmentValue(name: string, text: string): string | null {
  var lower = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (WIDE.test(lower)) return lower;
  var parts = lower.split(' ');
  var isItems = name === 'justify-items';
  var isSelf = name === 'justify-self';
  var selfPositions = [
    'center',
    'start',
    'end',
    'self-start',
    'self-end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var contentPositions = [
    'center',
    'start',
    'end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var mainPositions =
    name === 'justify-items' || name === 'justify-self'
      ? selfPositions.concat(['left', 'right'])
      : selfPositions;
  var baselineAllowed = name !== 'justify-content';
  var legacyAllowed = isItems;
  var autoAllowed = isSelf || name === 'align-self';
  var singleKeyword = function (word: string): boolean {
    if (word === 'normal' || word === 'stretch') return true;
    if (word === 'baseline' && baselineAllowed) return true;
    if (autoAllowed && word === 'auto') return true;
    if (legacyAllowed && word === 'legacy') return true;
    if (name === 'align-content' || name === 'justify-content') {
      if (word === 'space-between' || word === 'space-around' || word === 'space-evenly') {
        return true;
      }
      return (
        contentPositions.indexOf(word) !== -1 ||
        (name === 'justify-content' && (word === 'left' || word === 'right'))
      );
    }
    return mainPositions.indexOf(word) !== -1;
  };
  var overflowPosition = function (position: string): boolean {
    if (name === 'align-content' || name === 'justify-content') {
      return (
        contentPositions.indexOf(position) !== -1 ||
        (name === 'justify-content' && (position === 'left' || position === 'right'))
      );
    }
    if (position === 'normal') return true;
    if (name === 'justify-items' || name === 'justify-self') {
      if (position === 'left' || position === 'right') return true;
    }
    return selfPositions.indexOf(position) !== -1;
  };
  if (parts.length === 1) {
    return singleKeyword(parts[0]!) ? parts[0]! : null;
  }
  var first = parts[0]!;
  var second = parts[1]!;
  if (parts.length === 2) {
    if (first === 'first' && second === 'baseline' && baselineAllowed) return 'baseline';
    if (first === 'last' && second === 'baseline' && baselineAllowed) return 'last baseline';
    if ((first === 'safe' || first === 'unsafe') && overflowPosition(second)) {
      return first + ' ' + second;
    }
    if (legacyAllowed) {
      if (first === 'legacy' && (second === 'left' || second === 'right' || second === 'center')) {
        return 'legacy ' + second;
      }
      if (second === 'legacy' && (first === 'left' || first === 'right' || first === 'center')) {
        return 'legacy ' + first;
      }
    }
  }
  return null;
}

export function expandShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (isGridShorthand(name)) return expandGridShorthand(name, trimmed);
  var names = shorthandLonghands(name);
  if (names === null) return null;
  if (WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (name === 'gap') {
    var tokens = splitValueTokens(trimmed);
    if (tokens.length === 0 || tokens.length > 2) return null;
    var row = prepareGapValue(tokens[0]!);
    if (row === null) return null;
    var column = tokens.length === 1 ? row : prepareGapValue(tokens[1]!);
    if (column === null) return null;
    return [
      ['row-gap', row],
      ['column-gap', column],
    ];
  }
  var alignName = names[0]!;
  var justifyName = names[1]!;
  var placeTokens = splitValueTokens(trimmed);
  if (placeTokens.length === 0) return null;
  for (var count = 1; count <= placeTokens.length && count <= 4; count++) {
    var alignText = placeTokens.slice(0, count).join(' ');
    var align = prepareAlignmentValue(alignName, alignText);
    if (align === null) continue;
    var rest = placeTokens.slice(count).join(' ');
    var justify: string | null;
    if (rest === '') {
      if (name === 'place-content' && /^(?:baseline|last baseline)$/.test(align)) {
        justify = 'start';
      } else {
        justify = align;
      }
    } else {
      justify = prepareAlignmentValue(justifyName, rest);
      if (justify === null) continue;
    }
    return [
      [alignName, align],
      [justifyName, justify],
    ];
  }
  return null;
}

// Sets or clears a shorthand in a declaration list. Returns false when the
// value is invalid and must leave the list unchanged.
export function setShorthand(
  items: StyleItem[],
  name: string,
  text: string,
  important: boolean,
): boolean {
  var names = shorthandLonghands(name);
  if (names === null) return true;
  if (text.trim() === '') {
    removeItem(items, name);
    for (var clear = 0; clear < names.length; clear++) removeItem(items, names[clear]!);
    return true;
  }
  var expansion = expandShorthand(name, text);
  if (expansion === null) return false;
  removeItem(items, name);
  for (var put = 0; put < expansion.length; put++) {
    putItem(items, expansion[put]![0], expansion[put]![1], important);
  }
  return true;
}

var GAP_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'normal',
} as unknown as SvgDef;

// Computes the gap lengths against the element font size and clamps a negative
// calc() result to zero.
export function computeGapLengths(items: StyleItem[], ctx: StyleCtx): void {
  var names = ['row-gap', 'column-gap'];
  for (var index = 0; index < names.length; index++) {
    var position = findItem(items, names[index]!);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    var lower = raw.toLowerCase();
    if (lower === 'normal' || /var\(|env\(|attr\(/.test(lower)) continue;
    var computed = normalizeLength(GAP_DEF, raw, 'computed', ctx);
    if (computed === null) {
      items.splice(position, 1);
      continue;
    }
    items[position]!.value = computed;
  }
}

// Expands the shorthands and legacy aliases that arrive from a stylesheet or a
// style attribute into their longhands. An invalid shorthand is dropped.
export function expandShorthandItems(items: StyleItem[]): void {
  for (var index = 0; index < items.length;) {
    var item = items[index]!;
    var canonical = canonicalProperty(item.name);
    if (isShorthand(canonical)) {
      var expansion = expandShorthand(canonical, item.value);
      items.splice(index, 1);
      if (expansion === null) continue;
      var inserted: StyleItem[] = [];
      for (var expanded = 0; expanded < expansion.length; expanded++) {
        inserted.push({
          name: expansion[expanded]![0],
          value: expansion[expanded]![1],
          important: item.important,
        });
      }
      items.splice(index, 0, ...inserted);
      index += inserted.length;
      continue;
    }
    if (canonical !== item.name) {
      item.name = canonical;
    }
    if (isGridLonghand(canonical)) {
      var gridPrepared = prepareGridValue(canonical, item.value);
      if (gridPrepared === null) {
        items.splice(index, 1);
        continue;
      }
      item.value = gridPrepared;
    }
    index++;
  }
  var seenGrid: Record<string, boolean> = {};
  for (var reverse = items.length - 1; reverse >= 0; reverse--) {
    var reverseName = items[reverse]!.name;
    if (!isGridLonghand(reverseName)) continue;
    if (seenGrid[reverseName]) {
      items.splice(reverse, 1);
      continue;
    }
    seenGrid[reverseName] = true;
  }
}
