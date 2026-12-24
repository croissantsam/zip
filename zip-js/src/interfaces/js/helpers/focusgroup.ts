// Directional focus navigation for the focusgroup attribute.
import { host as zipHost } from 'zip:host';
import type { Doc } from './core-types';
import type { El } from './focus-inert';
import {
  focusElementCore,
  inputType,
  isProgrammaticallyFocusable,
  shadowRootOf,
} from './focus-inert';
import { activeOf, radioGroup } from './focus-helpers';
import { plainGet } from './core-types';
import { isSequentiallyFocusable } from './focus-order';
import { focusgroupTokens, hasNativeDirectionalInput } from './focusgroup-model';
import type { FocusgroupTokens, GridAxisMode } from './focusgroup-model';
import { composedParent, elementChildren } from './focusgroup-model';
import { rememberFocusgroupItem } from './focus-order';

interface GroupSpec {
  root: El;
  tokens: FocusgroupTokens;
}

interface GridCell {
  element: El;
  item: El | null;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

interface Grid {
  cells: GridCell[];
  byItem: Map<El, GridCell>;
  byElement: Map<El, GridCell>;
  occupy: Map<number, GridCell>;
  maxRow: number;
  maxCol: number;
}

var GRID_WIDTH = 4096;

function gridKey(row: number, col: number): number {
  return row * GRID_WIDTH + col;
}

function displayOf(element: El): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined) return '';
    var value = '';
    if (typeof style.getPropertyValue === 'function') {
      value = String(style.getPropertyValue('display') || '').trim();
    }
    if (value === '' && typeof (style as unknown as { display?: string }).display === 'string') {
      value = String((style as unknown as { display?: string }).display).trim();
    }
    return value;
  } catch (error) {
    return '';
  }
}

function spanAttribute(element: El, name: string): number {
  var raw = element.getAttribute === undefined ? null : element.getAttribute(name);
  if (raw === null || raw === undefined) return 1;
  var value = parseInt(String(raw), 10);
  if (isNaN(value) || value < 1) return 1;
  if (value > 1000) return 1000;
  return value;
}

function isHtmlTable(element: El): boolean {
  return element.localName === 'table';
}

function isCssTable(element: El): boolean {
  var display = displayOf(element);
  return display === 'table' || display === 'inline-table';
}

function nearestTableAncestor(element: El): El | null {
  var current = composedParent(element);
  var guard = 0;
  while (current !== null && guard < 512) {
    if (isHtmlTable(current) || isCssTable(current)) return current;
    current = composedParent(current);
    guard++;
  }
  return null;
}

// A fast check for a grid cell that names a non-negative tabindex. A
// `getComputedStyle` call per cell is slow on a large table; the attribute
// checks cover the state the grid cases use, and anything else falls back to
// the full focusability test.
function quickFocusable(element: El): El | null {
  if (element['disabled'] === true) return null;
  if (plainGet(element, 'hidden') !== null || plainGet(element, 'inert') !== null) {
    return null;
  }
  var raw = plainGet(element, 'tabindex');
  if (raw !== null && raw !== undefined) {
    var text = String(raw).trim();
    var match = /^([+-]?\d+)/.exec(text);
    if (match !== null) {
      var value = parseInt(match[1]!, 10);
      if (!isNaN(value) && value >= 0) return element;
    }
  }
  return null;
}

function firstFocusableItem(element: El, fast: boolean): El | null {
  if (fast) {
    var quick = quickFocusable(element);
    if (quick !== null) return quick;
  } else if (isFocusgroupItem(element)) {
    return element;
  }
  var children = elementChildren(element);
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var item = firstFocusableItem(child, fast);
    if (item !== null) return item;
  }
  return null;
}

function gridRowsHtml(root: El): El[][] {
  var rows: El[] = [];
  var collectRects = function (node: El, depth: number): void {
    if (depth > 64) return;
    var children = elementChildren(node);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.localName === 'tr') {
        rows.push(child);
        continue;
      }
      if (child.localName === 'table') continue;
      collectRects(child, depth + 1);
    }
  };
  collectRects(root, 0);
  var gridRows: El[][] = [];
  for (var ri = 0; ri < rows.length; ri++) {
    var cells: El[] = [];
    var rowChildren = elementChildren(rows[ri]!);
    for (var ci = 0; ci < rowChildren.length; ci++) {
      var cell = rowChildren[ci]!;
      if (cell.localName === 'td' || cell.localName === 'th') cells.push(cell);
    }
    gridRows.push(cells);
  }
  return gridRows;
}

function gridRowsCss(root: El): El[][] {
  var canBeRow = function (element: El): boolean {
    var name = element.localName;
    if (name === 'table' || name === 'tr' || name === 'td' || name === 'th') return false;
    return displayOf(element) === 'table-row';
  };
  var canBeCell = function (element: El): boolean {
    var name = element.localName;
    if (name === 'table' || name === 'tr' || name === 'td' || name === 'th') return false;
    return displayOf(element) === 'table-cell';
  };
  var rows: El[] = [];
  var collectRows = function (node: El, depth: number): void {
    if (depth > 64) return;
    var children = elementChildren(node);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (isHtmlTable(child) || (isCssTable(child) && child !== root)) continue;
      if (canBeRow(child)) {
        rows.push(child);
        continue;
      }
      collectRows(child, depth + 1);
    }
  };
  collectRows(root, 0);
  var out: El[][] = [];
  for (var ri = 0; ri < rows.length; ri++) {
    var cells: El[] = [];
    var rowChildren = elementChildren(rows[ri]!);
    for (var ci = 0; ci < rowChildren.length; ci++) {
      if (canBeCell(rowChildren[ci]!)) cells.push(rowChildren[ci]!);
    }
    out.push(cells);
  }
  return out;
}

function buildGrid(root: El): Grid | null {
  var rows: El[][] | null = null;
  var useSpan = false;
  if (isHtmlTable(root)) {
    rows = gridRowsHtml(root);
    useSpan = true;
  } else if (isCssTable(root)) {
    rows = gridRowsCss(root);
  }
  if (rows === null || rows.length === 0) return null;
  var grid: Grid = {
    cells: [],
    byItem: new Map<El, GridCell>(),
    byElement: new Map<El, GridCell>(),
    occupy: new Map<number, GridCell>(),
    maxRow: -1,
    maxCol: -1,
  };
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r]!;
    var col = 0;
    for (var i = 0; i < row.length; i++) {
      var element = row[i]!;
      while (grid.occupy.has(gridKey(r, col))) col++;
      var rowSpan = useSpan ? spanAttribute(element, 'rowspan') : 1;
      var colSpan = useSpan ? spanAttribute(element, 'colspan') : 1;
      if (col + colSpan > GRID_WIDTH) colSpan = Math.max(1, GRID_WIDTH - col);
      var cell: GridCell = {
        element: element,
        item: firstFocusableItem(element, true),
        row: r,
        col: col,
        rowSpan: rowSpan,
        colSpan: colSpan,
      };
      grid.cells.push(cell);
      grid.byElement.set(element, cell);
      if (cell.item !== null) grid.byItem.set(cell.item, cell);
      for (var rr = r; rr < Math.min(r + rowSpan, rows.length); rr++) {
        for (var cc = col; cc < col + colSpan; cc++) {
          grid.occupy.set(gridKey(rr, cc), cell);
          if (rr > grid.maxRow) grid.maxRow = rr;
          if (cc > grid.maxCol) grid.maxCol = cc;
        }
      }
      col += colSpan;
    }
  }
  if (grid.cells.length < 2 || grid.maxRow < 0 || grid.maxCol < 0) return null;
  return grid;
}

function cellOfActive(grid: Grid, active: El, root: El): GridCell | null {
  var direct = grid.byItem.get(active);
  if (direct !== undefined) return direct;
  var current = composedParent(active);
  var guard = 0;
  while (current !== null && current !== root && guard < 512) {
    var byElement = grid.byElement.get(current);
    if (byElement !== undefined) return byElement;
    current = composedParent(current);
    guard++;
  }
  return null;
}

function targetInCell(cell: GridCell | undefined, active: El): El | null {
  if (cell === undefined) return null;
  if (cell.item === null) return null;
  if (cell.item === active) return null;
  return cell.item;
}

function scanRow(grid: Grid, row: number, startCol: number, endCol: number, step: number, active: El): El | null {
  var col = startCol;
  while (step > 0 ? col <= endCol : col >= endCol) {
    var target = targetInCell(grid.occupy.get(gridKey(row, col)), active);
    if (target !== null) return target;
    col += step;
  }
  return null;
}

function scanColumn(grid: Grid, col: number, startRow: number, endRow: number, step: number, active: El): El | null {
  var row = startRow;
  while (step > 0 ? row <= endRow : row >= endRow) {
    var target = targetInCell(grid.occupy.get(gridKey(row, col)), active);
    if (target !== null) return target;
    row += step;
  }
  return null;
}

function wrap(value: number, limit: number): number {
  return ((value % limit) + limit) % limit;
}

function moveInGrid(grid: Grid, cell: GridCell, horizontal: boolean, forward: boolean, mode: GridAxisMode, active: El): El | null {
  if (horizontal) {
    if (forward) {
      var right = scanRow(grid, cell.row, cell.col + cell.colSpan, grid.maxCol, 1, active);
      if (right !== null) return right;
      if (mode === 'wrap') return scanRow(grid, cell.row, 0, grid.maxCol, 1, active);
      if (mode === 'flow') {
        var nextRow = cell.row + 1 > grid.maxRow ? 0 : cell.row + 1;
        return scanRow(grid, nextRow, 0, grid.maxCol, 1, active);
      }
      return null;
    }
    var left = scanRow(grid, cell.row, cell.col - 1, 0, -1, active);
    if (left !== null) return left;
    if (mode === 'wrap') return scanRow(grid, cell.row, grid.maxCol, 0, -1, active);
    if (mode === 'flow') {
      var prevRow = cell.row - 1 < 0 ? grid.maxRow : cell.row - 1;
      return scanRow(grid, prevRow, grid.maxCol, 0, -1, active);
    }
    return null;
  }
  if (forward) {
    var down = scanColumn(grid, cell.col, cell.row + cell.rowSpan, grid.maxRow, 1, active);
    if (down !== null) return down;
    if (mode === 'wrap') return scanColumn(grid, cell.col, 0, grid.maxRow, 1, active);
    if (mode === 'flow') {
      var nextCol = cell.col + 1;
      var guard = 0;
      while (guard <= grid.maxCol) {
        if (nextCol > grid.maxCol) nextCol = 0;
        var found = scanColumn(grid, nextCol, 0, grid.maxRow, 1, active);
        if (found !== null) return found;
        nextCol++;
        guard++;
      }
    }
    return null;
  }
  var up = scanColumn(grid, cell.col, cell.row - 1, 0, -1, active);
  if (up !== null) return up;
  if (mode === 'wrap') return scanColumn(grid, cell.col, grid.maxRow, 0, -1, active);
  if (mode === 'flow') {
    var prevCol = cell.col - 1;
    var backGuard = 0;
    while (backGuard <= grid.maxCol) {
      if (prevCol < 0) prevCol = grid.maxCol;
      var seen = scanColumn(grid, prevCol, grid.maxRow, 0, -1, active);
      if (seen !== null) return seen;
      prevCol--;
      backGuard++;
    }
  }
  return null;
}

function moveGrid(group: GroupSpec, active: El, key: string): El | null {
  var modes = group.tokens.grid;
  if (modes === undefined) return null;
  var grid = buildGrid(group.root);
  if (grid === null) return null;
  var cell = cellOfActive(grid, active, group.root);
  if (cell === null) return null;
  var physical = physicalKey(key);
  if (physical === null) return null;
  var direction = directionOf(active, physical);
  if (direction === null) return null;
  var mode = direction.inlineAxis ? modes.inline : modes.block;
  return moveInGrid(grid, cell, direction.inlineAxis, direction.forward, mode, active);
}

var DOCUMENTS = new WeakSet<object>();

// An item of a focusgroup can take focus with `focus()`, including an element
// with a negative tabindex. Only sequentially focusable items are targets of
// a directional move.
function isFocusgroupItem(element: El): boolean {
  if (isSequentiallyFocusable(element)) return true;
  if (plainGet(element, 'tabindex') === null) return false;
  return isProgrammaticallyFocusable(element);
}

// Flex containers with `reading-flow: flex-visual` order their items by the
// visual order: CSS `order`, then the flex direction (and `direction` for a
// row). The order is cached until the document tree or the stylesheets change;
// focus changes alone keep it valid.
interface ReadingOrderEntry {
  epoch: string;
  signature: string;
  ordered: El[];
}

var READING_ORDER = new WeakMap<El, ReadingOrderEntry>();

function currentStyleEpoch(): string {
  var host = zipHost as unknown as { __zipStyleEpoch?: () => number };
  return typeof host.__zipStyleEpoch === 'function' ? String(host.__zipStyleEpoch()) : '';
}

function childSignature(parent: El, children: El[]): string {
  var parts: string[] = [];
  if (parent.getAttribute !== undefined) {
    parts.push(String(parent.getAttribute('class') || ''));
    parts.push(String(parent.getAttribute('style') || ''));
  }
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var id = child.getAttribute !== undefined ? String(child.getAttribute('id') || '') : '';
    var part = id + ':' + child.localName;
    if (child.getAttribute !== undefined) {
      part += ':' + String(child.getAttribute('class') || '');
      part += ':' + String(child.getAttribute('style') || '');
    }
    parts.push(part);
  }
  return parts.join('\u0001');
}

function styleText(element: El, name: string): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined || typeof style.getPropertyValue !== 'function') {
      return '';
    }
    return String(style.getPropertyValue(name) || '').trim().toLowerCase();
  } catch (error) {
    return '';
  }
}

function orderedChildren(parent: El): El[] {
  var children = elementChildren(parent);
  if (children.length < 2 || parent.nodeType !== 1) return children;
  var epoch = currentStyleEpoch();
  var signature = childSignature(parent, children);
  var cached = READING_ORDER.get(parent);
  if (cached !== undefined && cached.epoch === epoch && cached.signature === signature) {
    return cached.ordered;
  }
  var flow = styleText(parent, 'reading-flow');
  var display = styleText(parent, 'display');
  var ordered = children;
  if (
    flow.split(/[\t\n\f\r ]+/).indexOf('flex-visual') !== -1 &&
    (display === 'flex' || display === 'inline-flex')
  ) {
    var row: { child: El; index: number; order: number }[] = [];
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      var order = parseInt(styleText(child, 'order') || '0', 10);
      if (isNaN(order)) order = 0;
      row.push({ child: child, index: index, order: order });
    }
    row.sort(function (left, right) {
      if (left.order !== right.order) return left.order - right.order;
      return left.index - right.index;
    });
    var direction = styleText(parent, 'flex-direction') || 'row';
    var writingDirection = styleText(parent, 'direction') || 'ltr';
    var reverse = direction.indexOf('-reverse') !== -1 ||
      (direction.indexOf('row') === 0 && writingDirection === 'rtl');
    if (reverse) row.reverse();
    ordered = [];
    for (var ri = 0; ri < row.length; ri++) ordered.push(row[ri]!.child);
  }
  READING_ORDER.set(parent, { epoch: epoch, signature: signature, ordered: ordered });
  return ordered;
}

// The items of a focusgroup owner, in tree order. A nested focusgroup is one
// item (the element itself when it is focusable) and hides its contents; an
// opt-out (`none`) subtree is skipped whole.
// An open popover or dialog with its own focusgroup sits in the top layer:
// its scope is separate and it is not an item of an ancestor group.
function isInTopLayer(element: El): boolean {
  if (typeof element.matches !== 'function') return false;
  try {
    return element.matches(':popover-open') === true || element.matches(':modal') === true;
  } catch (error) {
    return false;
  }
}

function collectDescendants(parent: El, items: El[]): void {
  var children = orderedChildren(parent);
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var tokens = focusgroupTokens(child);
    if (tokens !== null) {
      if (tokens.none) continue;
      if (isInTopLayer(child)) continue;
      if (isFocusgroupItem(child)) items.push(child);
      continue;
    }
    if (isFocusgroupItem(child)) items.push(child);
    // A shadow root of a descendant is a separate focusgroup scope: its
    // focusgroups and items are not part of the light group.
    collectDescendants(child, items);
  }
}

function collectItems(owner: El, items: El[]): void {
  var shadow = shadowRootOf(owner);
  if (shadow !== null) {
    // A focusgroup on a shadow host owns the items of its shadow tree.
    var children = elementChildren(shadow);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      var tokens = focusgroupTokens(child);
      if (tokens !== null) {
        if (tokens.none) continue;
        if (isInTopLayer(child)) continue;
        if (isFocusgroupItem(child)) items.push(child);
        continue;
      }
      if (isFocusgroupItem(child)) items.push(child);
      collectDescendants(child, items);
    }
    return;
  }
  collectDescendants(owner, items);
}

function owningGroup(active: El): GroupSpec | null {
  var own = focusgroupTokens(active);
  if (own !== null && own.none) return null;
  var current = composedParent(active);
  var guard = 0;
  while (current !== null && guard < 512) {
    var tokens = focusgroupTokens(current);
    if (tokens !== null) {
      if (tokens.none) return null;
      return { root: current, tokens: tokens };
    }
    current = composedParent(current);
    guard++;
  }
  return null;
}

interface PhysicalKey {
  horizontal: boolean;
  positive: boolean;
}

function physicalKey(key: string): PhysicalKey | null {
  if (key === 'ArrowLeft' || key === '\uE012' || key === 'Left') {
    return { horizontal: true, positive: false };
  }
  if (key === 'ArrowRight' || key === '\uE014' || key === 'Right') {
    return { horizontal: true, positive: true };
  }
  if (key === 'ArrowUp' || key === '\uE013' || key === 'Up') {
    return { horizontal: false, positive: false };
  }
  if (key === 'ArrowDown' || key === '\uE015' || key === 'Down') {
    return { horizontal: false, positive: true };
  }
  return null;
}

// `writing-mode` and `direction` inherit: when the computed style of a
// descendant does not name the property, read the nearest ancestor that does.
// Both properties are read from one style object, because each
// `getComputedStyle` call is expensive.
interface AxisStyles {
  writing: string;
  direction: string;
}

function styleOf(current: El): { writing: string; direction: string } | null {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return null;
    var style = globalThis.getComputedStyle(current as unknown as Element);
    if (style === null || style === undefined) return null;
    var read = function (name: string): string {
      if (typeof style.getPropertyValue !== 'function') return '';
      return String(style.getPropertyValue(name) || '').trim();
    };
    return { writing: read('writing-mode'), direction: read('direction') };
  } catch (error) {
    return null;
  }
}

// Reading `writing-mode` or `direction` through `getComputedStyle` makes the
// style engine inherit the value and re-match the cascade for every ancestor,
// which costs far more than one key press should. Pages whose stylesheets
// never mention either property, and whose ancestor chain has no `dir` or
// inline directional style, use the initial values, so skip the style read.
interface DirectionSheetCache {
  sheets: unknown[];
  counts: number[];
  hasDirection: boolean;
}

var DIRECTION_SHEETS = new WeakMap<object, DirectionSheetCache>();

function rulesMentionDirection(rules: unknown): boolean {
  if (rules === null || rules === undefined) return false;
  var list = rules as ArrayLike<unknown>;
  var length = Number(list.length || 0);
  if (length > 5000) length = 5000;
  for (var index = 0; index < length; index++) {
    var rule = list[index] as unknown as {
      cssText?: unknown;
      cssRules?: unknown;
      style?: { cssText?: unknown } | null;
    } | null;
    if (rule === null || rule === undefined) continue;
    var text = '';
    try {
      text = String(rule.cssText || '');
    } catch (error) {}
    var lower = text.toLowerCase();
    if (lower.indexOf('writing-mode') !== -1 || lower.indexOf('direction') !== -1) {
      return true;
    }
    var selector = (rule as unknown as { selectorText?: unknown }).selectorText;
    if (typeof selector === 'string') {
      var selectorLower = selector.toLowerCase();
      if (selectorLower.indexOf('writing-mode') !== -1 || selectorLower.indexOf('direction') !== -1) {
        return true;
      }
    }
    if (rule.cssRules !== undefined && rule.cssRules !== null && rule.cssRules !== rule) {
      try {
        if (rulesMentionDirection(rule.cssRules)) return true;
      } catch (error) {}
    }
  }
  return false;
}

function sheetsHaveDirection(document_: unknown): boolean {
  if (document_ === null || document_ === undefined) return false;
  var doc = document_ as {
    styleSheets?: ArrayLike<unknown> | null;
  };
  var sheets = doc.styleSheets;
  if (sheets === null || sheets === undefined || Number((sheets as ArrayLike<unknown>).length || 0) === 0) {
    return false;
  }
  var sheetList: unknown[] = [];
  var counts: number[] = [];
  var length = Math.min(64, Number((sheets as ArrayLike<unknown>).length || 0));
  for (var index = 0; index < length; index++) {
    var sheet = (sheets as ArrayLike<unknown>)[index];
    sheetList.push(sheet);
    var count = 0;
    try {
      var rules = (sheet as { cssRules?: ArrayLike<unknown> } | null)?.cssRules;
      count = Number((rules as ArrayLike<unknown> | undefined)?.length || 0);
    } catch (error) {}
    counts.push(count);
  }
  var root = (doc as { documentElement?: unknown }).documentElement;
  var cacheKey = (root !== null && root !== undefined ? root : document_) as object;
  var cached = DIRECTION_SHEETS.get(cacheKey);
  if (cached !== undefined) {
    var same = cached.sheets.length === sheetList.length;
    for (var ci = 0; same && ci < sheetList.length; ci++) {
      if (cached.sheets[ci] !== sheetList[ci] || cached.counts[ci] !== counts[ci]) same = false;
    }
    if (same) return cached.hasDirection;
  }
  var hasDirection = false;
  for (var si = 0; si < sheetList.length && !hasDirection; si++) {
    try {
      var sheetRules = (sheetList[si] as { cssRules?: unknown } | null)?.cssRules;
      if (rulesMentionDirection(sheetRules)) hasDirection = true;
    } catch (error) {}
  }
  DIRECTION_SHEETS.set(cacheKey, {
    sheets: sheetList,
    counts: counts,
    hasDirection: hasDirection,
  });
  return hasDirection;
}

function mayHaveDirectionStyles(element: El): boolean {
  var ownerDocument = element.ownerDocument as unknown as {
    styleSheets?: { length?: number } | null;
  } | null;
  if (sheetsHaveDirection(ownerDocument)) return true;
  var current: El | null = element;
  var guard = 0;
  while (current !== null && guard < 32) {
    if (current.getAttribute !== undefined) {
      var dir = current.getAttribute('dir');
      if (dir !== null && dir !== undefined && String(dir).trim() !== '') return true;
      var inline = current.getAttribute('style');
      if (inline !== null && inline !== undefined) {
        var text = String(inline).toLowerCase();
        if (text.indexOf('writing-mode') !== -1 || text.indexOf('direction') !== -1) {
          return true;
        }
      }
    }
    current = composedParent(current);
    guard++;
  }
  return false;
}

function axisStyles(element: El): AxisStyles {
  var result: AxisStyles = { writing: '', direction: '' };
  if (!mayHaveDirectionStyles(element)) return result;
  var current: El | null = element;
  var guard = 0;
  while (current !== null && guard < 32) {
    var style = styleOf(current);
    if (style !== null) {
      if (result.writing === '' && style.writing !== '') result.writing = style.writing;
      if (result.direction === '' && style.direction !== '') result.direction = style.direction;
      if (result.writing !== '' && result.direction !== '') return result;
    }
    current = composedParent(current);
    guard++;
  }
  return result;
}

interface Direction {
  inlineAxis: boolean;
  forward: boolean;
}

// Maps a physical arrow key to the inline or block axis of the focused
// element, following its writing-mode and direction.
function directionOf(active: El, key: PhysicalKey): Direction | null {
  var styles = axisStyles(active);
  var writing = styles.writing || 'horizontal-tb';
  var vertical = writing.indexOf('vertical') === 0 || writing.indexOf('sideways') === 0;
  if (vertical) {
    if (key.horizontal) {
      // Block axis: right-to-left in vertical-rl, left-to-right otherwise.
      var rl = writing === 'vertical-rl' || writing === 'sideways-rl';
      return { inlineAxis: false, forward: rl ? !key.positive : key.positive };
    }
    return { inlineAxis: true, forward: key.positive };
  }
  if (!key.horizontal) {
    return { inlineAxis: false, forward: key.positive };
  }
  var rtl = styles.direction === 'rtl';
  return { inlineAxis: true, forward: rtl ? !key.positive : key.positive };
}

// Native radio group navigation: a directional key checks and focuses the
// next or previous radio of the same name and form owner.
function moveRadio(active: El, physical: PhysicalKey): boolean {
  var root = (active.getRootNode === undefined ? null : active.getRootNode()) as El | null;
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    root = active.ownerDocument as unknown as El;
  }
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    return false;
  }
  var members = new Set<El>([active]);
  var others = radioGroup(active);
  for (var oi = 0; oi < others.length; oi++) members.add(others[oi]!);
  var inputs = root.querySelectorAll('input');
  var all: El[] = [];
  for (var ii = 0; ii < inputs.length; ii++) {
    var input = inputs[ii] as unknown as El;
    if (members.has(input)) all.push(input);
  }
  if (all.length < 2) return false;
  var index = all.indexOf(active);
  if (index === -1) return false;
  var next = physical.positive ? index + 1 : index - 1;
  if (next < 0 || next >= all.length) next = (next + all.length) % all.length;
  var target = all[next]!;
  if (target === active) return false;
  try {
    target['checked'] = true;
  } catch (error) {}
  focusElementCore(target);
  return true;
}

function moveFocus(document_: Doc, event: Event): boolean {
  if (event.defaultPrevented === true) return false;
  var key = (event as unknown as { key?: unknown }).key;
  if (typeof key !== 'string') return false;
  var active = activeOf(document_) as unknown as El | null | undefined;
  if (active === null || active === undefined || active.nodeType !== 1) return false;
  var group = owningGroup(active);
  if (group === null) return false;
  if (hasNativeDirectionalInput(active)) {
    if (active.localName === 'input' && inputType(active) === 'radio') {
      var radioKey = physicalKey(key);
      if (radioKey !== null && moveRadio(active, radioKey)) {
        event.preventDefault();
        return true;
      }
    }
    return false;
  }
  if (group.tokens.grid !== undefined) {
    var gridTarget = moveGrid(group, active, key);
    if (gridTarget === null) return false;
    event.preventDefault();
    focusElementCore(gridTarget);
    if (group.tokens.memory) rememberFocusgroupItem(group.root, active, gridTarget);
    return true;
  }
  var items: El[] = [];
  collectItems(group.root, items);
  if (items.length < 2) return false;
  var index = items.indexOf(active);
  if (index === -1) return false;
  var target: El | null = null;
  if (key === 'Home' || key === '\uE011') {
    for (var hi = 0; hi < items.length; hi++) {
      if (isSequentiallyFocusable(items[hi]!)) {
        target = items[hi]!;
        break;
      }
    }
  } else if (key === 'End' || key === '\uE010') {
    for (var ei = items.length - 1; ei >= 0; ei--) {
      if (isSequentiallyFocusable(items[ei]!)) {
        target = items[ei]!;
        break;
      }
    }
  } else {
    var physical = physicalKey(key);
    if (physical === null) return false;
    var direction = directionOf(active, physical);
    if (direction === null) return false;
    if (direction.inlineAxis ? !group.tokens.inline : !group.tokens.block) {
      return false;
    }
    var step = direction.forward ? 1 : -1;
    var at = index;
    for (var count = 0; count < items.length; count++) {
      at += step;
      if (at < 0 || at >= items.length) {
        if (!group.tokens.wrap) break;
        at = (at + items.length) % items.length;
      }
      if (at === index) break;
      var candidate = items[at]!;
      if (candidate === active) continue;
      if (!isSequentiallyFocusable(candidate)) continue;
      target = candidate;
      break;
    }
  }
  if (target === null || target === active) return false;
  event.preventDefault();
  focusElementCore(target);
  if (group.tokens.memory) rememberFocusgroupItem(group.root, active, target);
  return true;
}

export function ensureFocusgroupDocumentFor(document_: Doc): void {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.addEventListener !== 'function' ||
    DOCUMENTS.has(document_ as unknown as object)
  ) {
    return;
  }
  DOCUMENTS.add(document_ as unknown as object);
  var handler = function (event: Event) {
    try {
      moveFocus(document_, event);
    } catch (error) {
      // A malformed tree or style must not break the page's key handler.
    }
  };
  var view = (document_.defaultView || globalThis) as unknown as {
    addEventListener?: (type: string, listener: (event: Event) => void, capture: boolean) => void;
  };
  if (
    view &&
    (view as unknown) !== (document_ as unknown) &&
    typeof view.addEventListener === 'function'
  ) {
    view.addEventListener('keydown', handler, false);
  } else {
    document_.addEventListener('keydown', handler, false);
  }
}
