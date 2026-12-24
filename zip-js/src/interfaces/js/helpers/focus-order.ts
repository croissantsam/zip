// Sequential focus navigation (Tab and Shift+Tab) over the flattened tree.
import {
  delegatesFocusOf,
  focusElementCore,
  isContentEditable,
  isInertForFocus,
  shadowRootOf,
} from './focus-inert';
import type { El } from './focus-inert';
import { activeOf, radioGroup } from './focus-helpers';
import type { Doc } from './core-types';
import { plainGet, plainHas } from './core-types';
import { inputType } from './focus-inert';
import { focusgroupTokens, hasNativeDirectionalInput } from './focusgroup-model';
import { windowState } from '../../../shared/window-state';

interface Entry {
  node: El;
  order: number;
  tree: number;
  focus: boolean;
  scope?: Scope;
}

interface Scope {
  entries: Entry[];
  ordered: Entry[];
}

interface Order {
  focusables: { node: El; tree: number }[];
  tree: Map<El, number>;
}

function parseTabIndexValue(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).trim();
  if (!/^[+-]?\d+$/.test(text)) return null;
  var value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function elementChildren(root: El): El[] {
  var out: El[] = [];
  var nodes = root.childNodes;
  if (nodes === null || nodes === undefined) return out;
  for (var index = 0; index < nodes.length; index++) {
    var child = nodes[index];
    if (child !== null && child !== undefined && child.nodeType === 1) {
      out.push(child as unknown as El);
    }
  }
  return out;
}

function treeRootOf(node: El): El {
  var current = node;
  var guard = 0;
  while (current.parentNode !== null && current.parentNode !== undefined && guard < 512) {
    current = current.parentNode as El;
    guard++;
  }
  return current;
}

function isInShadowTree(element: El): boolean {
  var root = treeRootOf(element);
  return root.nodeType === 11 && root['host'] !== null && root['host'] !== undefined;
}

function composedParent(node: El): El | null {
  var parent = node.parentNode as El | null | undefined;
  if (parent === null || parent === undefined) return null;
  if (parent.nodeType === 11) {
    var host = parent['host'] as El | null | undefined;
    return host === null || host === undefined ? null : host;
  }
  return parent;
}

function computedStyleOf(element: El): { display: string; visibility: string } | null {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return null;
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined) return null;
    var display = '';
    var visibility = '';
    if (typeof style.getPropertyValue === 'function') {
      display = String(style.getPropertyValue('display') || '').trim();
      visibility = String(style.getPropertyValue('visibility') || '').trim();
    }
    if (display === '' && typeof style.display === 'string') display = style.display.trim();
    if (visibility === '' && typeof style.visibility === 'string') {
      visibility = style.visibility.trim();
    }
    return { display: display, visibility: visibility };
  } catch (error) {
    return null;
  }
}

// SVG elements that never render. An element inside one of them cannot take
// focus, even when it has a tabindex, because no box exists for it.
var SVG_NS = 'http://www.w3.org/2000/svg';
var SVG_NEVER_RENDERED: Record<string, boolean> = {
  defs: true,
  desc: true,
  metadata: true,
  title: true,
  symbol: true,
  pattern: true,
  marker: true,
  mask: true,
  clipPath: true,
  filter: true,
  linearGradient: true,
  radialGradient: true,
  style: true,
  script: true,
  animate: true,
  animateMotion: true,
  animateTransform: true,
  set: true,
};

// Whether the element is rendered and can take focus. A parent with
// display:none or hidden removes its whole subtree.
function isRendered(element: El): boolean {
  if (element.namespaceURI === SVG_NS && SVG_NEVER_RENDERED[element.localName || ''] === true) {
    return false;
  }
  var style = computedStyleOf(element);
  if (style !== null) {
    if (style.display === 'none' || style.display === 'contents') return false;
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  var current: El | null = composedParent(element);
  var guard = 0;
  while (current !== null && guard < 256) {
    guard++;
    if (current.nodeType !== 1) break;
    if (current.namespaceURI === SVG_NS && SVG_NEVER_RENDERED[current.localName || ''] === true) {
      return false;
    }
    if (plainHas(current, 'hidden') || plainHas(current, 'inert')) return false;
    var parentStyle = computedStyleOf(current);
    if (parentStyle !== null && parentStyle.display === 'none') return false;
    current = composedParent(current);
  }
  return true;
}

function naturallyFocusable(element: El): boolean {
  var name = element.localName;
  if (
    name === 'button' ||
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'iframe' ||
    name === 'summary'
  ) {
    return true;
  }
  if (
    (name === 'video' || name === 'audio') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('controls')
  ) {
    return true;
  }
  if (
    (name === 'a' || name === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  ) {
    return true;
  }
  return isContentEditable(element);
}

export function isSequentiallyFocusable(element: El): boolean {
  if (element.nodeType !== 1) return false;
  if (element['disabled'] === true) return false;
  if (plainHas(element, 'hidden') || plainHas(element, 'inert')) return false;
  if (isInertForFocus(element)) return false;
  if (element.localName === 'input' && inputType(element) === 'hidden') return false;
  var raw = plainGet(element, 'tabindex');
  var tab = parseTabIndexValue(raw);
  if (raw !== null && tab !== null && tab < 0) return false;
  if (raw !== null && tab === null && !naturallyFocusable(element)) return false;
  if (!isRendered(element)) return false;
  if (raw !== null && tab !== null) return true;
  if (naturallyFocusable(element)) return true;
  return false;
}

function sortScope(scope: Scope): void {
  var positive: Entry[] = [];
  var rest: Entry[] = [];
  for (var index = 0; index < scope.entries.length; index++) {
    var entry = scope.entries[index]!;
    if (entry.order > 0) positive.push(entry);
    else rest.push(entry);
  }
  positive.sort(function (left, right) {
    if (left.order !== right.order) return left.order - right.order;
    return left.tree - right.tree;
  });
  scope.ordered = positive.concat(rest);
  for (var second = 0; second < scope.ordered.length; second++) {
    var child = scope.ordered[second]!.scope;
    if (child !== undefined) sortScope(child);
  }
}

function flattenScope(scope: Scope, out: { node: El; tree: number }[]): void {
  for (var index = 0; index < scope.ordered.length; index++) {
    var entry = scope.ordered[index]!;
    if (entry.focus) out.push({ node: entry.node, tree: entry.tree });
    if (entry.scope !== undefined) flattenScope(entry.scope, out);
  }
}

// Builds the sequential focus navigation order: each Document, shadow root and
// slot is a scope. Within a scope, positive tabindex values come first, then
// the rest in tree order, and a nested scope expands at the position of its
// host or slot. A host or slot with a negative tabindex removes its scope.
interface GroupNode {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
  tree: number;
}

interface GroupEntry {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
}

interface GroupSpan {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
  tree: number;
}

// The last item focused inside a focusgroup that remembers it.
var GROUP_MEMORY = new WeakMap<El, El>();

export function rememberFocusgroupItem(owner: El, _from: El, to: El): void {
  if (focusgroupTokens(owner) !== null) GROUP_MEMORY.set(owner, to);
}

// The nearest focusgroup ancestor whose items contain `node`. An opt-out
// subtree (`none`) owns nothing, so its focusable elements stay normal stops.
function nearestGroupOwner(node: El): GroupEntry | null {
  // An element with `focusgroup="none"` opts itself out: it stays an ordinary
  // tab stop and is not an item of an enclosing group.
  var own = focusgroupTokens(node);
  if (own !== null && own.none) return null;
  var current = composedParent(node);
  var guard = 0;
  while (current !== null && guard < 512) {
    var tokens = focusgroupTokens(current);
    if (tokens !== null) {
      if (tokens.none) return null;
      return { node: current, tokens: tokens };
    }
    current = composedParent(current);
    guard++;
  }
  return null;
}

function isDescendantOf(node: El, ancestor: El): boolean {
  var current = composedParent(node);
  var guard = 0;
  while (current !== null && guard < 512) {
    if (current === ancestor) return true;
    current = composedParent(current);
    guard++;
  }
  return false;
}

// Collapses every focusgroup segment to a single tab stop: its
// `focusgroupstart` item, else the remembered item, else its first item. A
// nested focusgroup or an opt-out subtree starts a new segment.
function collapseFocusgroups(focusables: { node: El; tree: number }[], groups: GroupSpan[]): void {
  if (groups.length === 0) return;
  var removed = new Set<El>();
  for (var gi = 0; gi < groups.length; gi++) {
    var group = groups[gi]!;
    var boundaries: GroupSpan[] = [];
    for (var bi = 0; bi < groups.length; bi++) {
      var other = groups[bi]!;
      if (other.node !== group.node && isDescendantOf(other.node, group.node)) {
        boundaries.push(other);
      }
    }
    var segments = new Map<number, El[]>();
    for (var fi = 0; fi < focusables.length; fi++) {
      var candidate = focusables[fi]!;
      if (candidate.node === group.node) continue;
      var owner = nearestGroupOwner(candidate.node);
      if (owner === null || owner.node !== group.node) continue;
      var segment = 0;
      for (var bj = 0; bj < boundaries.length; bj++) {
        var boundary = boundaries[bj]!;
        if (boundary.tree < candidate.tree && !isDescendantOf(candidate.node, boundary.node)) {
          segment++;
        }
      }
      var list = segments.get(segment);
      if (list === undefined) {
        list = [];
        segments.set(segment, list);
      }
      list.push(candidate.node);
    }
    segments.forEach(function (items: El[]) {
      if (items.length === 0) return;
      var entry: El | null = null;
      var remembered = GROUP_MEMORY.get(group.node);
      if (remembered !== undefined && items.indexOf(remembered) !== -1) entry = remembered;
      if (entry === null) {
        for (var ii = 0; ii < items.length; ii++) {
          if (plainHas(items[ii]!, 'focusgroupstart')) {
            entry = items[ii]!;
            break;
          }
        }
      }
      if (entry === null) entry = items[0]!;
      for (var ri = 0; ri < items.length; ri++) {
        if (items[ri] !== entry) removed.add(items[ri]!);
      }
    });
  }
  if (removed.size > 0) {
    var kept: { node: El; tree: number }[] = [];
    for (var ki = 0; ki < focusables.length; ki++) {
      if (!removed.has(focusables[ki]!.node)) kept.push(focusables[ki]!);
    }
    focusables.length = 0;
    for (var kj = 0; kj < kept.length; kj++) focusables.push(kept[kj]!);
  }
}

function buildOrderForRoots(roots: El[]): Order {
  var root: Scope = { entries: [], ordered: [] };
  var tree = new Map<El, number>();
  var groups: GroupSpan[] = [];
  var counter = 0;

  function visitElement(element: El, scope: Scope | null): void {
    var treeIndex = counter;
    counter++;
    tree.set(element, treeIndex);
    if (scope !== null) {
      var groupT = focusgroupTokens(element);
      if (groupT !== null) groups.push({ node: element, tokens: groupT, tree: treeIndex });
    }

    var shadow = shadowRootOf(element);
    if (shadow !== null) {
      var hostRaw = plainGet(element, 'tabindex');
      var hostTab = parseTabIndexValue(hostRaw);
      var hostOrder = hostTab !== null && hostTab > 0 ? hostTab : 0;
      var excluded = hostTab !== null && hostTab < 0;
      if (scope !== null && !excluded) {
        if (!delegatesFocusOf(element) && isSequentiallyFocusable(element)) {
          scope.entries.push({
            node: element,
            order: hostOrder,
            tree: treeIndex,
            focus: true,
          });
        }
        var hostScope: Scope = { entries: [], ordered: [] };
        scope.entries.push({
          node: element,
          order: hostOrder,
          tree: treeIndex,
          focus: false,
          scope: hostScope,
        });
        var shadowChildren = elementChildren(shadow);
        for (var si = 0; si < shadowChildren.length; si++) {
          visitElement(shadowChildren[si]!, hostScope);
        }
      } else {
        var skippedChildren = elementChildren(shadow);
        for (var xi = 0; xi < skippedChildren.length; xi++) {
          visitElement(skippedChildren[xi]!, null);
        }
      }
      return;
    }

    if (element.localName === 'slot') {
      var assigned: El[] = [];
      try {
        if (!isInShadowTree(element) || typeof element['assignedNodes'] !== 'function') {
          throw new Error('not a slot in a shadow tree');
        }
        var nodes = (element['assignedNodes'] as (options?: { flatten?: boolean }) => El[])({
          flatten: false,
        });
        if (nodes !== null && nodes !== undefined) {
          for (var ai = 0; ai < nodes.length; ai++) {
            var assignedNode = nodes[ai];
            if (
              assignedNode !== null &&
              assignedNode !== undefined &&
              assignedNode.nodeType === 1
            ) {
              assigned.push(assignedNode as unknown as El);
            }
          }
        }
      } catch (error) {
        assigned = [];
      }
      // Every slot of a shadow tree opens a scope, with its assigned nodes or
      // its fallback children as the content of that scope.
      var slotRaw = plainGet(element, 'tabindex');
      var slotTab = parseTabIndexValue(slotRaw);
      var slotOrder = slotTab !== null && slotTab > 0 ? slotTab : 0;
      var skipSlot = slotTab !== null && slotTab < 0;
      if (scope !== null && !skipSlot) {
        var slotScope: Scope = { entries: [], ordered: [] };
        scope.entries.push({
          node: element,
          order: slotOrder,
          tree: treeIndex,
          focus: false,
          scope: slotScope,
        });
        if (assigned.length > 0) {
          for (var aj = 0; aj < assigned.length; aj++) visitElement(assigned[aj]!, slotScope);
        } else {
          var fallback1 = elementChildren(element);
          for (var af = 0; af < fallback1.length; af++) visitElement(fallback1[af]!, slotScope);
        }
      } else if (assigned.length > 0) {
        for (var ak = 0; ak < assigned.length; ak++) visitElement(assigned[ak]!, null);
      } else {
        var fallback2 = elementChildren(element);
        for (var ag = 0; ag < fallback2.length; ag++) visitElement(fallback2[ag]!, null);
      }
      return;
    }

    if (scope !== null && isSequentiallyFocusable(element)) {
      var raw = plainGet(element, 'tabindex');
      var tab = parseTabIndexValue(raw);
      scope.entries.push({
        node: element,
        order: tab !== null && tab > 0 ? tab : 0,
        tree: treeIndex,
        focus: true,
      });
    }
    var children = elementChildren(element);
    for (var ci = 0; ci < children.length; ci++) visitElement(children[ci]!, scope);
  }

  for (var ri = 0; ri < roots.length; ri++) visitElement(roots[ri]!, root);
  sortScope(root);
  var focusables: { node: El; tree: number }[] = [];
  flattenScope(root, focusables);
  collapseFocusgroups(focusables, groups);
  return { focusables: keepOneRadioPerGroup(focusables), tree: tree };
}

function buildOrder(document_: El): Order {
  return buildOrderForRoots(elementChildren(document_));
}

function isRadioInput(element: El): boolean {
  return element.localName === 'input' && inputType(element) === 'radio';
}

function radioChecked(element: El): boolean {
  var value = element['checked'];
  if (value === true) return true;
  if (value === undefined) return plainHas(element, 'checked');
  return false;
}

interface RadioGroup {
  root: El;
  name: string;
  form: unknown;
  best: El;
  bestTree: number;
  checked: boolean;
}

// Only one radio button of a group takes part in the sequential order: the
// checked one, or the first in tree order when none is checked. A shadow root
// is its own radio button group scope.
function keepOneRadioPerGroup(list: { node: El; tree: number }[]): { node: El; tree: number }[] {
  var groups: RadioGroup[] = [];
  var hasRadio = false;
  for (var index = 0; index < list.length; index++) {
    var item = list[index]!;
    if (!isRadioInput(item.node)) continue;
    hasRadio = true;
    var name = plainGet(item.node, 'name') || '';
    var root = treeRootOf(item.node);
    var form = item.node['form'];
    if (form === undefined) form = null;
    var checked = radioChecked(item.node);
    var group: RadioGroup | null = null;
    for (var gi = 0; gi < groups.length; gi++) {
      var candidate = groups[gi]!;
      if (candidate.root === root && candidate.name === name && candidate.form === form) {
        group = candidate;
        break;
      }
    }
    if (group === null) {
      groups.push({
        root: root,
        name: name,
        form: form,
        best: item.node,
        bestTree: item.tree,
        checked: checked,
      });
    } else if (checked && (!group.checked || item.tree < group.bestTree)) {
      group.best = item.node;
      group.bestTree = item.tree;
      group.checked = true;
    } else if (!group.checked && item.tree < group.bestTree) {
      group.best = item.node;
      group.bestTree = item.tree;
    }
  }
  if (!hasRadio) return list;
  var out: { node: El; tree: number }[] = [];
  for (var second = 0; second < list.length; second++) {
    var entry = list[second]!;
    if (!isRadioInput(entry.node)) {
      out.push(entry);
      continue;
    }
    for (var g = 0; g < groups.length; g++) {
      if (groups[g]!.best === entry.node) {
        out.push(entry);
        break;
      }
    }
  }
  return out;
}

// The focus orders of scopes removed by a negative tabindex (a host's shadow
// tree or a slot's assigned nodes), from the nearest to the outermost, used
// when the focus starts inside one of them.
function excludedScopeOrders(active: El): Order[] {
  var orders: Order[] = [];
  var current: El | null = active;
  var guard = 0;
  while (current !== null && guard < 256) {
    guard++;
    var parent = composedParent(current);
    if (parent !== null && parent.nodeType === 1) {
      var shadow = shadowRootOf(parent);
      if (shadow !== null) {
        var tab = parseTabIndexValue(plainGet(parent, 'tabindex'));
        if (tab !== null && tab < 0) {
          orders.push(buildOrderForRoots(elementChildren(shadow)));
        }
      }
    }
    var slot: El | null = null;
    try {
      var assigned = current['assignedSlot'];
      if (assigned !== null && assigned !== undefined) slot = assigned as unknown as El;
    } catch (error) {
      slot = null;
    }
    if (slot !== null) {
      var slotTab = parseTabIndexValue(plainGet(slot, 'tabindex'));
      if (slotTab !== null && slotTab < 0) {
        var assignedNodes: El[] = [];
        try {
          var nodes = (slot['assignedNodes'] as (options?: { flatten?: boolean }) => El[])({
            flatten: false,
          });
          for (var ai = 0; ai < nodes.length; ai++) {
            var node = nodes[ai];
            if (node !== null && node !== undefined && node.nodeType === 1) {
              assignedNodes.push(node as unknown as El);
            }
          }
        } catch (error) {
          assignedNodes = [];
        }
        if (assignedNodes.length > 0) orders.push(buildOrderForRoots(assignedNodes));
      }
    }
    if (parent === null) break;
    current = parent;
  }
  return orders;
}

// The next stop for `active` inside one removed scope: the next item of that
// scope's order, or when `active` is itself removed, the closest item in tree
// order after it.
function nextInExcludedScope(order: Order, active: El, backward: boolean): El | null {
  var list = order.focusables;
  for (var index = 0; index < list.length; index++) {
    if (list[index]!.node !== active) continue;
    if (backward) return index > 0 ? list[index - 1]!.node : null;
    return index + 1 < list.length ? list[index + 1]!.node : null;
  }
  var activeTree = order.tree.get(active);
  if (activeTree === undefined) {
    var ancestor = composedParent(active);
    var guard = 0;
    while (ancestor !== null && guard < 256) {
      activeTree = order.tree.get(ancestor);
      if (activeTree !== undefined) break;
      ancestor = composedParent(ancestor);
      guard++;
    }
  }
  if (activeTree === undefined) return null;
  var found: El | null = null;
  if (backward) {
    for (var bi = 0; bi < list.length; bi++) {
      if (list[bi]!.tree < activeTree) found = list[bi]!.node;
    }
  } else {
    var bestTree = Infinity;
    for (var fi = 0; fi < list.length; fi++) {
      if (list[fi]!.tree > activeTree && list[fi]!.tree < bestTree) {
        bestTree = list[fi]!.tree;
        found = list[fi]!.node;
      }
    }
  }
  return found;
}

// The next or previous sequentially focusable element in tree order, inside
// the document. A native directional input handler uses this to escape its
// focusgroup to the adjacent item instead of jumping to the segment entry.
function adjacentFocusable(
  document_: El,
  active: El,
  backward: boolean,
  skip: Set<El> | null,
): El | null {
  var all: El[] = [];
  function walk(element: El): void {
    if (isSequentiallyFocusable(element)) all.push(element);
    var children = elementChildren(element);
    for (var i = 0; i < children.length; i++) walk(children[i]!);
  }
  var roots = elementChildren(document_);
  for (var r = 0; r < roots.length; r++) walk(roots[r]!);
  var index = all.indexOf(active);
  if (index === -1) return null;
  var step = backward ? -1 : 1;
  for (var at = index + step; at >= 0 && at < all.length; at += step) {
    var candidate = all[at]!;
    if (skip !== null && skip.has(candidate)) continue;
    return candidate;
  }
  return null;
}

// Leaves a frame document for its parent when the sequential order of the
// frame runs out in that direction. The parent's active element is the frame
// element, so the parent's own order continues from the frame's position.
function leaveFrame(document_: El, active: El | null, backward: boolean): boolean {
  var view = (
    document_ as unknown as {
      defaultView?: {
        frameElement?: El | null;
        parent?: unknown;
      } | null;
    }
  ).defaultView;
  if (view === null || view === undefined) return false;
  var frame = view.frameElement;
  if (frame === null || frame === undefined) return false;
  var parentView = view.parent;
  if (parentView === null || parentView === undefined || parentView === view) return false;
  var parentDocument = frame.ownerDocument;
  if (parentDocument === null || parentDocument === undefined) return false;
  var navigate = windowState(parentView)['sequentialFocusNavigation'];
  if (typeof navigate !== 'function') return false;
  if (active !== null && active !== undefined) {
    var setFocus = windowState(globalThis)['setFocus'];
    if (typeof setFocus === 'function') {
      (setFocus as (...args: unknown[]) => unknown)(active, false);
    }
  }
  (navigate as (...args: unknown[]) => unknown)(parentDocument, backward);
  return true;
}

export function moveSequentialFocus(document_: El, backward: boolean): void {
  var active = activeOf(document_ as unknown as Doc) as unknown as El | null | undefined;
  var activeOwner: GroupEntry | null = null;
  if (active !== null && active !== undefined && active.nodeType === 1) {
    activeOwner = nearestGroupOwner(active);
    if (activeOwner !== null && activeOwner.tokens.memory) {
      GROUP_MEMORY.set(activeOwner.node, active);
    }
  }
  var order = buildOrder(document_);
  var list = order.focusables;
  if (activeOwner !== null && active !== null && active !== undefined && active.nodeType === 1) {
    if (hasNativeDirectionalInput(active)) {
      var skip: Set<El> | null = null;
      if (isRadioInput(active)) {
        skip = new Set<El>();
        var radios = radioGroup(active);
        for (var ri = 0; ri < radios.length; ri++) skip.add(radios[ri]!);
      }
      var adjacent = adjacentFocusable(document_, active, backward, skip);
      if (adjacent !== null) {
        focusElementCore(adjacent);
        return;
      }
    }
    // A negative-tabindex element inside a group is not a tab stop: Tab leaves
    // the whole focusgroup in that direction instead of choosing its entry.
    if (!isSequentiallyFocusable(active)) {
      var ownerRoot = activeOwner.node;
      var rootTree = order.tree.get(ownerRoot);
      if (rootTree === undefined) rootTree = 0;
      var activeTree = order.tree.get(active);
      if (activeTree === undefined) activeTree = rootTree;
      var escape: El | null = null;
      if (backward) {
        for (var bi = 0; bi < list.length; bi++) {
          if (list[bi]!.tree < rootTree) escape = list[bi]!.node;
        }
      } else {
        for (var fi = 0; fi < list.length; fi++) {
          var candidateNode = list[fi]!.node;
          if (list[fi]!.tree <= activeTree) continue;
          var candidateOwner = nearestGroupOwner(candidateNode);
          if (candidateOwner !== null && candidateOwner.node === ownerRoot) continue;
          escape = candidateNode;
          break;
        }
      }
      if (escape !== null) {
        focusElementCore(escape);
        return;
      }
    }
  }
  if (list.length === 0) return;

  var index = -1;
  for (var ci = 0; ci < list.length; ci++) {
    if (list[ci]!.node === active) {
      index = ci;
      break;
    }
  }
  if (
    active !== null &&
    active !== undefined &&
    active.nodeType === 1 &&
    ((backward && index === 0) || (!backward && index === list.length - 1)) &&
    leaveFrame(document_, active, backward)
  ) {
    return;
  }
  if (index < 0 && active !== null && active !== undefined && active.nodeType === 1) {
    var scopes = excludedScopeOrders(active);
    for (var sc = 0; sc < scopes.length; sc++) {
      var innerNext = nextInExcludedScope(scopes[sc]!, active, backward);
      if (innerNext !== null && innerNext !== active) {
        focusElementCore(innerNext);
        return;
      }
    }
  }
  var next: El | null = null;
  if (index >= 0) {
    if (backward) {
      next = list[index > 0 ? index - 1 : list.length - 1]!.node;
    } else {
      next = list[index + 1 < list.length ? index + 1 : 0]!.node;
    }
  } else {
    var docAny = document_ as unknown as { body?: El; documentElement?: El };
    if (
      active === null ||
      active === undefined ||
      active === docAny.body ||
      active === docAny.documentElement
    ) {
      focusElementCore(backward ? list[list.length - 1]!.node : list[0]!.node);
      return;
    }
    var activeTree = order.tree.get(active);
    if (activeTree === undefined) {
      var ancestor = active === null || active === undefined ? null : composedParent(active);
      var guard = 0;
      while (
        ancestor !== null &&
        (activeTree = order.tree.get(ancestor)) === undefined &&
        guard < 256
      ) {
        ancestor = composedParent(ancestor);
        guard++;
      }
      if (activeTree === undefined) activeTree = -1;
    }
    if (backward) {
      for (var bi = 0; bi < list.length; bi++) {
        if (list[bi]!.tree < activeTree) next = list[bi]!.node;
      }
      if (next === null) next = list[list.length - 1]!.node;
    } else {
      var bestTree = Infinity;
      for (var fi = 0; fi < list.length; fi++) {
        if (list[fi]!.tree > activeTree && list[fi]!.tree < bestTree) {
          bestTree = list[fi]!.tree;
          next = list[fi]!.node;
        }
      }
      if (next === null) next = list[0]!.node;
    }
  }
  if (next !== null && next !== active) focusElementCore(next, backward);
}
