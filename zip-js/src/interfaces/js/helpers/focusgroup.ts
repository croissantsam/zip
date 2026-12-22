// Directional focus navigation for the focusgroup attribute.
import type { Doc } from './core-types';
import type { El } from './focus-inert';
import { focusElementCore } from './focus-inert';
import { activeOf } from './focus-helpers';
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

// The items of a focusgroup owner, in tree order. A nested focusgroup is one
// item (the element itself when it is focusable) and hides its contents; an
// opt-out (`none`) subtree is skipped whole.
function collectItems(owner: El, items: El[]): void {
  var children = elementChildren(owner);
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var tokens = focusgroupTokens(child);
    if (tokens !== null) {
      if (tokens.none) continue;
      if (isSequentiallyFocusable(child)) items.push(child);
      continue;
    }
    if (isSequentiallyFocusable(child)) items.push(child);
    collectItems(child, items);
  }
}

function owningGroup(active: El): GroupSpec | null {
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

function computedValue(element: El, name: string): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined) return '';
    if (typeof style.getPropertyValue === 'function') {
      return String(style.getPropertyValue(name) || '').trim();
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

function moveFocus(document_: Doc, event: Event): boolean {
  if (event.defaultPrevented === true) return false;
  if (event.isTrusted !== true) return false;
  var key = (event as unknown as { key?: unknown }).key;
  if (typeof key !== 'string') return false;
  var physical = physicalKey(key);
  if (physical === null) return false;
  var active = activeOf(document_) as unknown as El | null | undefined;
  if (active === null || active === undefined || active.nodeType !== 1) return false;
  var group = owningGroup(active);
  if (group === null) return false;
  if (hasNativeDirectionalInput(active)) return false;
  var direction = directionOf(active, physical);
  if (direction === null) return false;
  if (direction.inlineAxis ? !group.tokens.inline : !group.tokens.block) {
    return false;
  }
  var items: El[] = [];
  collectItems(group.root, items);
  if (items.length < 2) return false;
  var index = items.indexOf(active);
  if (index === -1) return false;
  var next = direction.forward ? index + 1 : index - 1;
  if (next < 0 || next >= items.length) {
    if (!group.tokens.wrap) return false;
    next = (next + items.length) % items.length;
  }
  var target = items[next]!;
  if (target === active) return false;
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
