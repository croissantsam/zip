// MathML row, script and table layout.

import type { MathLayoutNode, MathRow, TreeNode } from './types';
import { borderSides, parseLength, parseSides, styleValue } from './style';
import { flatElementChildren } from './viewport';
import {
  isMathmlElement,
  mathDirection,
  mathFontConstants,
  mathFontSize,
  mathLength,
  mathVisibleChildren,
} from './math-font';
import { operatorEntryFor, operatorSpaceUnits } from './math-operator';
import type { OperatorEntry } from './math-operator';
import { buildMathNode } from './math-node';
export function applyMathBox(element: TreeNode, node: MathLayoutNode) {
  var basis = node.width;
  var boxTag = String(element.localName || '').toLowerCase();
  var attrAscent = node.ascent;
  var intrinsicWidth = node.width;
  var widthStyle = parseLength(styleValue(element, 'width'), basis);
  if (widthStyle === null) widthStyle = parseLength(styleValue(element, 'inline-size'), basis);
  var heightStyle = parseLength(styleValue(element, 'height'), basis);
  if (heightStyle === null) heightStyle = parseLength(styleValue(element, 'block-size'), basis);
  var contentWidth = node.width;
  var contentHeight = node.ascent + node.descent;
  if (widthStyle !== null && widthStyle >= 0) contentWidth = widthStyle;
  if (heightStyle !== null && heightStyle >= 0) contentHeight = heightStyle;
  var contain = styleValue(element, 'contain').toLowerCase();
  if (/(^|\s)size(\s|$)/.test(contain)) {
    var intrinsic = parseLength(styleValue(element, 'contain-intrinsic-inline-size'), contentWidth);
    if (intrinsic !== null && intrinsic >= 0) contentWidth = intrinsic;
  }
  var maxW = parseLength(styleValue(element, 'max-width'), basis);
  if (maxW === null) maxW = parseLength(styleValue(element, 'max-inline-size'), basis);
  if (maxW !== null && maxW >= 0 && contentWidth > maxW) contentWidth = maxW;
  var minW = parseLength(styleValue(element, 'min-width'), basis);
  if (minW === null) minW = parseLength(styleValue(element, 'min-inline-size'), basis);
  if (minW !== null && minW >= 0 && contentWidth < minW) contentWidth = minW;
  var maxH = parseLength(styleValue(element, 'max-height'), basis);
  if (maxH === null) maxH = parseLength(styleValue(element, 'max-block-size'), basis);
  if (maxH !== null && maxH >= 0 && contentHeight > maxH) contentHeight = maxH;
  var minH = parseLength(styleValue(element, 'min-height'), basis);
  if (minH === null) minH = parseLength(styleValue(element, 'min-block-size'), basis);
  if (minH !== null && minH >= 0 && contentHeight < minH) contentHeight = minH;
  var ascent = node.ascent;
  var descent = node.descent;
  var total = ascent + descent;
  if (boxTag === 'mspace' && heightStyle !== null && heightStyle >= 0) {
    ascent = attrAscent;
    descent = contentHeight - ascent;
  } else if (
    (heightStyle !== null && heightStyle >= 0) ||
    (maxH !== null && maxH >= 0 && total > maxH) ||
    (minH !== null && minH >= 0 && total < minH)
  ) {
    if (total > 0) {
      var ratio = ascent / total;
      ascent = contentHeight * ratio;
      descent = contentHeight - ascent;
    } else {
      ascent = contentHeight;
      descent = 0;
    }
  }
  if (node.centerChildren && contentWidth !== intrinsicWidth) {
    var adjustX = (contentWidth - intrinsicWidth) / 2;
    for (var ca = 0; ca < node.children.length; ca++) {
      node.children[ca]!!.dx += adjustX;
    }
  }
  node.margin = parseSides(element, 'margin', basis, 0);
  var padding = parseSides(element, 'padding', basis, 0);
  var border = borderSides(element, basis);
  node.innerWidth = contentWidth;
  node.innerAscent = ascent;
  node.innerDescent = descent;
  node.insetLeft = border.left + padding.left;
  node.padding = padding;
  node.border = border;
  node.width = contentWidth + padding.left + padding.right + border.left + border.right;
  node.ascent = ascent + padding.top + border.top;
  node.descent = descent + padding.bottom + border.bottom;
  return node;
}
export function buildMathRow(element: TreeNode, node: MathLayoutNode) {
  buildMathRowChildren(element, node, mathVisibleChildren(element));
}
export function mathIsMrowLikeTag(tag: string) {
  return (
    tag === 'mrow' ||
    tag === 'mstyle' ||
    tag === 'mphantom' ||
    tag === 'mpadded' ||
    tag === 'merror' ||
    tag === 'menclose' ||
    tag === 'maction' ||
    tag === 'semantics' ||
    tag === 'a' ||
    tag === 'unknown' ||
    tag === 'mfenced' ||
    tag === 'none' ||
    tag === 'mprescripts'
  );
}
// Space-like and core-mo scans walk whole subtrees. Keep their answers for
// one math build so nested containers see O(1) answers instead of scanning
// their descendants again for every ancestor.
var MATH_SPACE_LIKE_CACHE = new WeakMap<TreeNode, boolean>();
var MATH_CORE_MO_CACHE = new WeakMap<TreeNode, TreeNode | null>();
export function resetMathLayoutCaches() {
  MATH_SPACE_LIKE_CACHE = new WeakMap();
  MATH_CORE_MO_CACHE = new WeakMap();
}
export function mathIsSpaceLikeElement(element: TreeNode): boolean {
  if (!element || !isMathmlElement(element)) return false;
  var cached = MATH_SPACE_LIKE_CACHE.get(element);
  if (cached !== undefined) return cached;
  var tag = String(element.localName || '').toLowerCase();
  var result = false;
  if (
    tag === 'mspace' ||
    tag === 'mtext' ||
    tag === 'none' ||
    tag === 'mprescripts' ||
    tag === 'annotation' ||
    tag === 'annotation-xml'
  ) {
    result = true;
  } else if (mathIsMrowLikeTag(tag)) {
    result = true;
    var kids = mathVisibleChildren(element);
    for (var si = 0; si < kids.length; si++) {
      if (!mathIsSpaceLikeElement(kids[si]!!)) {
        result = false;
        break;
      }
    }
  }
  MATH_SPACE_LIKE_CACHE.set(element, result);
  return result;
}
export function mathIsEmbellishedContainerTag(tag: string) {
  return (
    mathIsMrowLikeTag(tag) ||
    tag === 'mfrac' ||
    tag === 'msub' ||
    tag === 'msup' ||
    tag === 'msubsup' ||
    tag === 'munder' ||
    tag === 'mover' ||
    tag === 'munderover' ||
    tag === 'mmultiscripts' ||
    tag === 'menclose'
  );
}
export function mathCoreMo(element: TreeNode): TreeNode | null {
  if (!element || !isMathmlElement(element)) return null;
  var cached = MATH_CORE_MO_CACHE.get(element);
  if (cached !== undefined) return cached;
  var tag = String(element.localName || '').toLowerCase();
  var result: TreeNode | null = null;
  if (tag === 'mo') {
    result = element;
  } else if (mathIsEmbellishedContainerTag(tag)) {
    var kids = mathVisibleChildren(element);
    if (kids.length > 0) {
      if (mathIsMrowLikeTag(tag)) {
        for (var ci = 0; ci < kids.length; ci++) {
          if (mathIsSpaceLikeElement(kids[ci]!!)) continue;
          if (result !== null) {
            result = null;
            break;
          }
          result = mathCoreMo(kids[ci]!!);
          if (result === null) break;
        }
      } else {
        result = mathCoreMo(kids[0]!);
      }
    }
  }
  MATH_CORE_MO_CACHE.set(element, result);
  return result;
}
export function buildMathRowChildren(
  element: TreeNode,
  node: MathLayoutNode,
  children: TreeNode[],
) {
  var cursor = 0;
  var ascent = 0;
  var descent = 0;
  var tag = String(element.localName || '').toLowerCase();
  var suppressSpacing = mathIsMrowLikeTag(tag) && mathCoreMo(element) !== null;
  var rtl = mathDirection(element) === 'rtl';
  var entries: { node: MathLayoutNode; leftGap: number; rightGap: number; dx: number }[] = [];
  for (var index = 0; index < children.length; index++) {
    var childNode = buildMathNode(children[index]!!);
    if (childNode.hidden) continue;
    var childMargin = childNode.margin || { top: 0, right: 0, bottom: 0, left: 0 };
    var logicalStart = suppressSpacing ? 0 : childNode.lspace || 0;
    var logicalEnd = suppressSpacing ? 0 : childNode.rspace || 0;
    // CSS margins stay on their physical side. Operator lspace/rspace follow
    // the inline direction: lspace is on the inline-start side.
    var leftGap = rtl ? childMargin.left + logicalEnd : childMargin.left + logicalStart;
    var rightGap = rtl ? childMargin.right + logicalStart : childMargin.right + logicalEnd;
    entries.push({ node: childNode, leftGap: leftGap, rightGap: rightGap, dx: 0 });
    if (childNode.ascent + childMargin.top > ascent) {
      ascent = childNode.ascent + childMargin.top;
    }
    if (childNode.descent + childMargin.bottom > descent) {
      descent = childNode.descent + childMargin.bottom;
    }
  }
  if (rtl) {
    for (var r = entries.length - 1; r >= 0; r--) {
      var entry = entries[r]!;
      cursor += entry.leftGap;
      entry.dx = cursor;
      cursor += entry.node.width + entry.rightGap;
    }
  } else {
    for (var e = 0; e < entries.length; e++) {
      var ltrEntry = entries[e]!;
      cursor += ltrEntry.leftGap;
      ltrEntry.dx = cursor;
      cursor += ltrEntry.node.width + ltrEntry.rightGap;
    }
  }
  for (var p = 0; p < entries.length; p++) {
    var placedEntry = entries[p]!;
    node.children.push({ node: placedEntry.node, dx: placedEntry.dx, dy: 0 });
  }
  node.width = cursor;
  node.ascent = ascent;
  node.descent = descent;
  mathStretchRowOperators(node);
  return node;
}
export function mathOperatorText(element: TreeNode) {
  return String(element.textContent || '').trim();
}
export function mathOperatorForm(element: TreeNode) {
  var attr = element.getAttribute('form');
  if (attr !== null && attr !== undefined) {
    var explicit = String(attr).trim().toLowerCase();
    if (explicit === 'prefix' || explicit === 'infix' || explicit === 'postfix') return explicit;
  }
  var parent = element.parentNode;
  if (!parent || !isMathmlElement(parent)) return 'infix';
  var kids = mathVisibleChildren(parent);
  var index = -1;
  for (var i = 0; i < kids.length; i++) {
    if (kids[i] === element) {
      index = i;
      break;
    }
  }
  if (index === -1) return 'infix';
  var before = false;
  var after = false;
  for (var b = 0; b < index; b++) {
    if (!mathIsSpaceLikeElement(kids[b]!)) before = true;
  }
  for (var a = index + 1; a < kids.length; a++) {
    if (!mathIsSpaceLikeElement(kids[a]!)) after = true;
  }
  if (!before) return 'prefix';
  if (!after) return 'postfix';
  return 'infix';
}
export function mathOperatorEntry(element: TreeNode): OperatorEntry | null {
  if (String(element.localName || '').toLowerCase() !== 'mo') return null;
  var text = mathOperatorText(element);
  if (text === '') return null;
  return operatorEntryFor(text, mathOperatorForm(element));
}
export function mathOperatorBoolean(element: TreeNode, name: string): boolean {
  var attr = element.getAttribute(name);
  if (attr !== null && attr !== undefined) {
    var value = String(attr).trim().toLowerCase();
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  var entry = mathOperatorEntry(element) as Record<string, unknown> | null;
  return entry !== null && entry[name] === true;
}
export function mathOperatorSpacing(element: TreeNode, name: string, fontSize: number) {
  var attr = mathLength(element, element.getAttribute(name), fontSize);
  if (attr !== null) return attr > 0 ? attr : 0;
  var entry = mathOperatorEntry(element);
  return (operatorSpaceUnits(entry, name === 'rspace' ? 'rspace' : 'lspace') / 18) * fontSize;
}
// Reads a stretch limit attribute (minsize or maxsize) in px. Percentages
// resolve against the unstretched size of the operator.
export function mathStretchLimit(element: TreeNode, name: string, unstretched: number) {
  var raw = element.getAttribute(name);
  if (raw === null || raw === undefined) return null;
  var value = mathLength(element, raw, unstretched);
  if (value === null) return null;
  return Math.max(0, value);
}
// True when an element is a stretchy operator (or an embellished operator
// whose core is one) that stretches along the block axis, not the inline axis.
function mathElementStretchesVertically(element: TreeNode) {
  var core = mathCoreMo(element);
  if (core === null) return false;
  if (!mathOperatorBoolean(core, 'stretchy')) return false;
  var entry = mathOperatorEntry(core);
  return !(entry !== null && entry.horizontal === true);
}
function mathStretchesVertically(node: MathLayoutNode) {
  if (!node || !node.element || node.hidden) return false;
  return mathElementStretchesVertically(node.element);
}
function mathFindNode(root: MathLayoutNode, element: TreeNode): MathLayoutNode | null {
  if (root.element === element) return root;
  for (var index = 0; index < root.children.length; index++) {
    var child = root.children[index]!.node;
    if (!child) continue;
    var found = mathFindNode(child, element);
    if (found !== null) return found;
  }
  return null;
}
function mathApplyOperatorStretch(child: MathLayoutNode, rowAscent: number, rowDescent: number) {
  var element = child.element!;
  var fontSize = mathFontSize(element);
  var constants = mathFontConstants(element, fontSize);
  var axis = constants.axisHeight;
  var symmetric = mathOperatorBoolean(element, 'symmetric');
  var targetAscent = rowAscent;
  var targetDescent = rowDescent;
  if (symmetric) {
    var half = Math.max(rowAscent - axis, rowDescent + axis, 0);
    targetAscent = axis + half;
    targetDescent = Math.max(0, half - axis);
  }
  var unstretched = child.ascent + child.descent;
  var minLimit = mathStretchLimit(element, 'minsize', unstretched);
  var maxLimit = mathStretchLimit(element, 'maxsize', unstretched);
  var minSize = minLimit !== null ? Math.max(minLimit, unstretched) : unstretched;
  var maxSize = maxLimit !== null ? Math.max(maxLimit, minSize) : Infinity;
  var targetTotal = targetAscent + targetDescent;
  var size = Math.min(Math.max(targetTotal, minSize), maxSize);
  if (symmetric) {
    var halfSize = size / 2;
    if (halfSize >= axis) {
      child.ascent = axis + halfSize;
      child.descent = halfSize - axis;
    } else {
      child.ascent = size;
      child.descent = 0;
    }
  } else if (targetTotal > 0) {
    child.ascent = (size * targetAscent) / targetTotal;
    child.descent = size - child.ascent;
  } else {
    child.ascent = size;
    child.descent = 0;
  }
}
// Recomputes the size of a container after a nested stretchy core grew.
function mathReflowContainer(node: MathLayoutNode) {
  if (!node || !node.element) return;
  var tag = String(node.element.localName || '').toLowerCase();
  if (
    tag === 'mrow' ||
    tag === 'mstyle' ||
    tag === 'mphantom' ||
    tag === 'merror' ||
    tag === 'menclose' ||
    tag === 'maction' ||
    tag === 'semantics' ||
    tag === 'a' ||
    tag === 'unknown' ||
    tag === 'mfenced' ||
    tag === 'math'
  ) {
    var ascent = 0;
    var descent = 0;
    for (var index = 0; index < node.children.length; index++) {
      var entry = node.children[index]!;
      if (!entry.node || entry.node.hidden) continue;
      var top = entry.dy - entry.node.ascent;
      var bottom = entry.dy + entry.node.descent;
      if (-top > ascent) ascent = -top;
      if (bottom > descent) descent = bottom;
    }
    node.ascent = ascent;
    node.descent = descent;
    return;
  }
  if (
    (tag === 'munder' || tag === 'mover' || tag === 'munderover') &&
    node.centerChildren === true &&
    node.children.length > 0
  ) {
    var baseEntry = node.children[0]!;
    var base = baseEntry.node;
    if (!base) return;
    var over = tag === 'munder' ? null : node.children[1] || null;
    var under =
      tag === 'munder'
        ? node.children[1] || null
        : tag === 'mover'
          ? null
          : node.children[2] || null;
    var maxWidth = base.width;
    if (over && over.node.width > maxWidth) maxWidth = over.node.width;
    if (under && under.node.width > maxWidth) maxWidth = under.node.width;
    var gap = mathFontSize(node.element) * 0.05;
    baseEntry.dx = (maxWidth - base.width) / 2;
    baseEntry.dy = 0;
    node.ascent = base.ascent;
    node.descent = base.descent;
    if (over) {
      over.dx = (maxWidth - over.node.width) / 2;
      over.dy = -(base.ascent + gap + over.node.descent);
      node.ascent = base.ascent + gap + over.node.ascent + over.node.descent;
    }
    if (under) {
      under.dx = (maxWidth - under.node.width) / 2;
      under.dy = base.descent + gap + under.node.ascent;
      node.descent = base.descent + gap + under.node.ascent + under.node.descent;
    }
    node.width = maxWidth;
  }
}
// Recomputes the containers between a stretched core node and its row child.
function mathReflowTo(node: MathLayoutNode, target: TreeNode): boolean {
  if (node.element === target) return true;
  for (var index = 0; index < node.children.length; index++) {
    var child = node.children[index]!.node;
    if (!child) continue;
    if (mathReflowTo(child, target)) {
      mathReflowContainer(node);
      return true;
    }
  }
  return false;
}
// Stretches the stretchy mo children (and embellished operators) of a row to
// the row size. The target is the size of the non-stretchy siblings; a row
// with only stretchy operators uses their largest base size. minsize/maxsize
// clamp the target and the unstretched size is always a lower bound.
export function mathStretchRowOperators(node: MathLayoutNode) {
  // Save the natural size of every child: the target of one operator must not
  // depend on the stretched size of its siblings.
  var naturalAscent: number[] = [];
  var naturalDescent: number[] = [];
  var stretches: boolean[] = [];
  for (var n = 0; n < node.children.length; n++) {
    var natural = node.children[n]!.node;
    naturalAscent.push(natural ? natural.ascent : 0);
    naturalDescent.push(natural ? natural.descent : 0);
    stretches.push(mathStretchesVertically(natural));
  }
  for (var index = 0; index < node.children.length; index++) {
    var entry = node.children[index]!;
    var child = entry.node;
    if (!child || !child.element || child.hidden) continue;
    if (!stretches[index]) continue;
    if (String(child.element.localName || '').toLowerCase() === 'mo' && child.width <= 0) continue;
    var rowAscent = 0;
    var rowDescent = 0;
    var stretchyAscent = 0;
    var stretchyDescent = 0;
    var hasNonStretchy = false;
    for (var other = 0; other < node.children.length; other++) {
      if (other === index) continue;
      var sibling = node.children[other]!.node;
      if (!sibling || sibling.hidden) continue;
      if (stretches[other]) {
        if (naturalAscent[other]! > stretchyAscent) stretchyAscent = naturalAscent[other]!;
        if (naturalDescent[other]! > stretchyDescent) stretchyDescent = naturalDescent[other]!;
        continue;
      }
      hasNonStretchy = true;
      if (naturalAscent[other]! > rowAscent) rowAscent = naturalAscent[other]!;
      if (naturalDescent[other]! > rowDescent) rowDescent = naturalDescent[other]!;
    }
    if (!hasNonStretchy) {
      rowAscent = stretchyAscent;
      rowDescent = stretchyDescent;
    }
    var tag = String(child.element.localName || '').toLowerCase();
    if (tag === 'mo') {
      mathApplyOperatorStretch(child, rowAscent, rowDescent);
      continue;
    }
    var coreElement = mathCoreMo(child.element);
    if (coreElement === null) continue;
    var coreNode = mathFindNode(child, coreElement);
    if (coreNode === null) continue;
    mathApplyOperatorStretch(coreNode, rowAscent, rowDescent);
    mathReflowTo(child, coreElement);
  }
  for (var m = 0; m < node.children.length; m++) {
    var item = node.children[m]!;
    if (!item.node || item.node.hidden) continue;
    var top = item.dy - item.node.ascent;
    var bottom = item.dy + item.node.descent;
    if (-top > node.ascent) node.ascent = -top;
    if (bottom > node.descent) node.descent = bottom;
  }
}
export function buildMathScript(element: TreeNode, node: MathLayoutNode, tag: string) {
  var kids = mathVisibleChildren(element);
  var base: MathLayoutNode =
    kids.length > 0
      ? buildMathNode(kids[0]!)
      : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
  var scripts = [];
  for (var index = 1; index < kids.length; index++) {
    scripts.push(buildMathNode(kids[index]!));
  }
  var baseFont = kids.length > 0 ? mathFontSize(kids[0]!) : mathFontSize(element);
  var movable = false;
  if (tag === 'munder' || tag === 'mover' || tag === 'munderover') {
    var baseElement: TreeNode | null = kids.length > 0 ? kids[0]! : null;
    if (baseElement !== null) {
      var core = mathCoreMo(baseElement) || baseElement;
      // The display style of the under/over element decides whether limits
      // move next to the base, not the display style of the base itself.
      movable =
        mathOperatorBoolean(core, 'movablelimits') &&
        styleValue(element, 'math-style').toLowerCase() !== 'normal';
    }
  }
  if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' || (movable && scripts.length > 0)) {
    var sub = null;
    var sup = null;
    if (tag === 'msub' || tag === 'munder') sub = scripts[0] || null;
    else if (tag === 'msup' || tag === 'mover') sup = scripts[0] || null;
    else {
      sub = scripts[0] || null;
      sup = scripts[1] || null;
    }
    var shifts = mathScriptShifts(base, sub, sup, baseFont);
    node.width = base.width;
    node.children.push({ node: base, dx: 0, dy: 0 });
    node.ascent = base.ascent;
    node.descent = base.descent;
    var scriptX = base.width;
    if (sub !== null && !sub.hidden) {
      node.children.push({ node: sub, dx: scriptX, dy: shifts.sub });
      if (sub.width > node.width - base.width) node.width = base.width + sub.width;
      if (sub.ascent - shifts.sub > node.ascent) node.ascent = sub.ascent - shifts.sub;
      if (sub.descent + shifts.sub > node.descent) node.descent = sub.descent + shifts.sub;
    }
    if (sup !== null && !sup.hidden) {
      node.children.push({ node: sup, dx: scriptX, dy: shifts.sup });
      if (sup.width > node.width - base.width) node.width = base.width + sup.width;
      if (sup.ascent - shifts.sup > node.ascent) node.ascent = sup.ascent - shifts.sup;
      if (sup.descent + shifts.sup > node.descent) node.descent = sup.descent + shifts.sup;
    }
    return;
  }
  node.centerChildren = true;
  var maxWidth = base.width;
  for (var w = 0; w < scripts.length; w++) {
    if (scripts[w]!.width > maxWidth) maxWidth = scripts[w]!.width;
  }
  var gap = baseFont * 0.05;
  var under = null;
  var over = null;
  if (tag === 'munder' || tag === 'munderover') {
    under = scripts[0] || null;
    if (tag === 'munderover') over = scripts[1] || null;
  } else if (tag === 'mover') over = scripts[0] || null;
  node.ascent = base.ascent;
  node.descent = base.descent;
  if (over !== null) {
    node.children.push({
      node: over,
      dx: (maxWidth - over.width) / 2,
      dy: -(base.ascent + gap + over.descent),
    });
    node.ascent = base.ascent + gap + over.ascent + over.descent;
  }
  if (under !== null) {
    node.children.push({
      node: under,
      dx: (maxWidth - under.width) / 2,
      dy: base.descent + gap + under.ascent,
    });
    node.descent = base.descent + gap + under.ascent + under.descent;
  }
  node.children.unshift({ node: base, dx: (maxWidth - base.width) / 2, dy: 0 });
  node.width = maxWidth;
}
export function buildMathTable(element: TreeNode, node: MathLayoutNode) {
  var rows: MathRow[] = [];
  var children = mathVisibleChildren(element);
  for (var r = 0; r < children.length; r++) {
    if (String(children[r]!.localName || '').toLowerCase() !== 'mtr') continue;
    var cells: MathLayoutNode[] = [];
    var rowKids = mathVisibleChildren(children[r]!!);
    for (var c = 0; c < rowKids.length; c++) {
      if (String(rowKids[c]!!.localName || '').toLowerCase() !== 'mtd') continue;
      cells.push(buildMathNode(rowKids[c]!!));
    }
    rows.push({ element: children[r]!!, cells: cells, ascent: 0, descent: 0 });
  }
  var columnWidths: number[] = [];
  for (var r2 = 0; r2 < rows.length; r2++) {
    for (var c2 = 0; c2 < rows[r2]!!.cells.length; c2++) {
      var width = rows[r2]!!.cells[c2]!!.width;
      if (!(columnWidths[c2]! >= width)) columnWidths[c2]! = width;
    }
  }
  var totalWidth = 0;
  for (var ci = 0; ci < columnWidths.length; ci++) totalWidth += columnWidths[ci]! || 0;
  for (var r3 = 0; r3 < rows.length; r3++) {
    var rowAscent = 0;
    var rowDescent = 0;
    for (var c3 = 0; c3 < rows[r3]!!.cells.length; c3++) {
      var cell = rows[r3]!!.cells[c3]!!;
      var colWidth = columnWidths[c3]! || 0;
      if (colWidth > cell.width) {
        var extra = colWidth - cell.width;
        cell.width = colWidth;
        cell.innerWidth =
          (cell.innerWidth === undefined ? cell.width - extra : cell.innerWidth) + extra;
        cell.insetLeft = (cell.insetLeft || 0) + extra / 2;
      }
      if (cell.ascent > rowAscent) rowAscent = cell.ascent;
      if (cell.descent > rowDescent) rowDescent = cell.descent;
    }
    rows[r3]!!.ascent = rowAscent;
    rows[r3]!!.descent = rowDescent;
    rows[r3]!!.cells.forEach(function (cellNode: MathLayoutNode, index: number) {
      cellNode.columnX = 0;
    });
  }
  var yCursor = 0;
  var first = true;
  var minTop = 0;
  var maxBottom = 0;
  for (var r4 = 0; r4 < rows.length; r4++) {
    var row4 = rows[r4]!!;
    var baseline = first ? 0 : yCursor + row4.ascent;
    first = false;
    yCursor = baseline + row4.descent;
    if (baseline - row4.ascent < minTop) minTop = baseline - row4.ascent;
    if (baseline + row4.descent > maxBottom) maxBottom = baseline + row4.descent;
    var rowNode: MathLayoutNode = {
      element: row4.element,
      width: totalWidth,
      ascent: row4.ascent,
      descent: row4.descent,
      children: [],
    };
    var colX = 0;
    var tableRtl = mathDirection(element) === 'rtl';
    for (var c4 = 0; c4 < row4.cells.length; c4++) {
      var cellDx = tableRtl ? totalWidth - colX - (columnWidths[c4]! || 0) : colX;
      rowNode.children.push({ node: row4.cells[c4]!!, dx: cellDx, dy: 0 });
      colX += columnWidths[c4]! || 0;
    }
    node.children.push({ node: rowNode, dx: 0, dy: baseline });
  }
  node.width = totalWidth;
  // A table is centered vertically on the math axis.
  var tableAxis = mathFontConstants(element, mathFontSize(element)).axisHeight;
  var tableHeight = maxBottom - minTop;
  var desiredTop = -tableAxis - tableHeight / 2;
  var tableShift = desiredTop - minTop;
  for (var ts = 0; ts < node.children.length; ts++) {
    node.children[ts]!.dy += tableShift;
  }
  node.ascent = -desiredTop;
  node.descent = tableHeight / 2 - tableAxis;
}
export function mathScriptShifts(
  base: MathLayoutNode,
  sub: MathLayoutNode | null,
  sup: MathLayoutNode | null,
  fontSize: number,
) {
  var gap = fontSize * 0.1;
  var result = { sub: 0, sup: 0 };
  if (sub !== null && !sub.hidden) {
    result.sub = Math.max(base.descent, sub.ascent - base.ascent + gap);
  }
  if (sup !== null && !sup.hidden) {
    result.sup = -Math.max(base.ascent, sup.descent - base.descent + gap);
  }
  if (sub !== null && !sub.hidden && sup !== null && !sup.hidden) {
    var subTop = result.sub - sub.ascent;
    var supBottom = result.sup + sup.descent;
    if (subTop <= supBottom) {
      result.sub += supBottom - subTop + gap;
    }
  }
  return result;
}
export function buildMathMultiscripts(element: TreeNode, node: MathLayoutNode) {
  var all: TreeNode[] = [];
  var rawKids = flatElementChildren(element);
  for (var i = 0; i < rawKids.length; i++) {
    var child = rawKids[i]!;
    if (!isMathmlElement(child)) continue;
    if (styleValue(child, 'display').toLowerCase() === 'none') continue;
    var pos = styleValue(child, 'position').toLowerCase();
    if (pos === 'absolute' || pos === 'fixed') continue;
    all.push(child);
  }
  var base: MathLayoutNode =
    all.length > 0
      ? buildMathNode(all[0]!)
      : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
  var post: MathLayoutNode[] = [];
  var pre: MathLayoutNode[] = [];
  var current: MathLayoutNode[] = post;
  var prescriptNode: MathLayoutNode | null = null;
  for (var j = 1; j < all.length; j++) {
    var name = String(all[j]!!.localName || '').toLowerCase();
    if (name === 'mprescripts') {
      if (prescriptNode === null) prescriptNode = buildMathNode(all[j]!!);
      current = pre;
      continue;
    }
    current.push(buildMathNode(all[j]!!));
  }
  function pairs(
    list: MathLayoutNode[],
  ): Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> {
    var out: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> = [];
    for (var k = 0; k < list.length; k += 2) {
      out.push({ sub: list[k]! || null, sup: list[k + 1] || null });
    }
    return out;
  }
  var postPairs = pairs(post);
  var prePairs = pairs(pre);
  var fontSize = mathFontSize(element);
  function pairWidth(pair: { sub: MathLayoutNode | null; sup: MathLayoutNode | null }) {
    var width = 0;
    if (pair.sub !== null && !pair.sub.hidden && pair.sub.width > width) width = pair.sub.width;
    if (pair.sup !== null && !pair.sup.hidden && pair.sup.width > width) width = pair.sup.width;
    return width;
  }
  var preWidth = 0;
  for (var pr = 0; pr < prePairs.length; pr++) preWidth += pairWidth(prePairs[pr]!!);
  var postWidth = 0;
  for (var po = 0; po < postPairs.length; po++) postWidth += pairWidth(postPairs[po]!!);
  var baseX = preWidth;
  node.children.push({ node: base, dx: baseX, dy: 0 });
  node.width = preWidth + base.width + postWidth;
  node.ascent = base.ascent;
  node.descent = base.descent;
  function placePairs(
    list: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }>,
    startX: number,
  ) {
    var x = startX;
    for (var index = 0; index < list.length; index++) {
      var pair = list[index]!!;
      var width = pairWidth(pair);
      var shifts = mathScriptShifts(base, pair.sub, pair.sup, fontSize);
      if (pair.sub !== null && !pair.sub.hidden) {
        node.children.push({ node: pair.sub, dx: x, dy: shifts.sub });
        if (pair.sub.ascent - shifts.sub > node.ascent) {
          node.ascent = pair.sub.ascent - shifts.sub;
        }
        if (pair.sub.descent + shifts.sub > node.descent) {
          node.descent = pair.sub.descent + shifts.sub;
        }
      }
      if (pair.sup !== null && !pair.sup.hidden) {
        node.children.push({ node: pair.sup, dx: x, dy: shifts.sup });
        if (pair.sup.ascent - shifts.sup > node.ascent) {
          node.ascent = pair.sup.ascent - shifts.sup;
        }
        if (pair.sup.descent + shifts.sup > node.descent) {
          node.descent = pair.sup.descent + shifts.sup;
        }
      }
      x += width;
    }
  }
  placePairs(prePairs, 0);
  placePairs(postPairs, baseX + base.width);
  if (prescriptNode !== null) {
    var baseCenter = (base.descent - base.ascent) / 2;
    var prescriptCenter = (prescriptNode.descent - prescriptNode.ascent) / 2;
    var prescriptX =
      mathDirection(element) === 'rtl' ? baseX + base.width - prescriptNode.width : baseX;
    node.children.push({ node: prescriptNode, dx: prescriptX, dy: baseCenter - prescriptCenter });
  }
}
