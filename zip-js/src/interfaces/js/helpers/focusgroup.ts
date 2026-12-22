// Directional focus navigation for the focusgroup attribute.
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
import type { FocusgroupTokens } from './focusgroup-model';
import { composedParent, elementChildren } from './focusgroup-model';
import { rememberFocusgroupItem } from './focus-order';

interface GroupSpec {
  root: El;
  tokens: FocusgroupTokens;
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
  var children = elementChildren(parent);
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
function computedValue(element: El, name: string): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var current: El | null = element;
    var guard = 0;
    while (current !== null && guard < 32) {
      var style = globalThis.getComputedStyle(current as unknown as Element);
      if (style !== null && style !== undefined && typeof style.getPropertyValue === 'function') {
        var value = String(style.getPropertyValue(name) || '').trim();
        if (value !== '') return value;
      }
      current = composedParent(current);
      guard++;
    }
    return '';
  } catch (error) {
    return '';
  }
}

interface Direction {
  inlineAxis: boolean;
  forward: boolean;
}

// Maps a physical arrow key to the inline or block axis of the focused
// element, following its writing-mode and direction.
function directionOf(active: El, key: PhysicalKey): Direction | null {
  var writing = computedValue(active, 'writing-mode') || 'horizontal-tb';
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
  var rtl = computedValue(active, 'direction') === 'rtl';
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
