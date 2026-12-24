// MathML font metrics and lengths.

import { host as zipHost } from 'zip:host';
import type { MathFontConstants, MathLayoutNode, TreeNode } from './types';
import { MATHML_NS } from './context';
import { parseLength, styleValue } from './style';
import { flatElementChildren, viewportRect } from './viewport';
export function isMathmlElement(element: TreeNode) {
  return (
    element !== null &&
    element !== undefined &&
    element.nodeType === 1 &&
    element.namespaceURI === MATHML_NS
  );
}
export function mathFontSize(element: TreeNode) {
  var size = parseLength(styleValue(element, 'font-size'), 16);
  return size !== null && size > 0 ? size : 16;
}
export function mathFontFamily(element: TreeNode) {
  var node: TreeNode | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    var family = styleValue(node, 'font-family');
    if (family !== '') return family;
    node = node.parentNode;
    depth++;
  }
  return '';
}
export function mathUsesAhem(element: TreeNode) {
  return /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mathFontFamily(element));
}
export function mathFirstFamily(element: TreeNode) {
  var family = mathFontFamily(element);
  if (family === '') return '';
  return family
    .split(',')[0]!
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .toLowerCase();
}
export function mathFontConstants(element: TreeNode, fontSize: number): MathFontConstants {
  var family = mathFirstFamily(element);
  var tables = (zipHost.__zipMathFonts || {}) as unknown as Record<
    string,
    { hasMath?: boolean; unitsPerEm?: number; [key: string]: unknown }
  >;
  var metrics = tables[family]!;
  var hasMath = metrics !== undefined && metrics !== null && (metrics.hasMath as boolean);
  var units = hasMath && metrics.unitsPerEm! > 0 ? metrics.unitsPerEm! : 1000;
  var scale = fontSize / units;
  var ahem = family === 'ahem' || mathUsesAhem(element);
  function read(name: string, fallback: number) {
    if (hasMath) {
      var value = metrics[name]!;
      if (typeof value === 'number' && isFinite(value)) return value * scale;
    }
    return fallback;
  }
  var axis = read('axisHeight', ahem ? 0.4 * fontSize : 0.25 * fontSize);
  var rule = read('fractionRuleThickness', ahem ? 0.02 * fontSize : 0.05 * fontSize);
  var gap = read('fractionNumeratorGapMin', ahem ? rule : 3 * rule);
  var denGap = read('fractionDenominatorGapMin', gap);
  var displayGap = read('fractionNumeratorDisplayStyleGapMin', 3 * rule);
  var denDisplayGap = read('fractionDenominatorDisplayStyleGapMin', displayGap);
  var stackGap = read('stackGapMin', 3 * rule);
  var stackDisplayGap = read('stackDisplayStyleGapMin', 7 * rule);
  return {
    axisHeight: axis,
    fractionRuleThickness: rule,
    fractionNumeratorGapMin: gap,
    fractionDenominatorGapMin: denGap,
    fractionNumeratorDisplayStyleGapMin: displayGap,
    fractionDenominatorDisplayStyleGapMin: denDisplayGap,
    fractionNumeratorShiftUp: read('fractionNumeratorShiftUp', 0),
    fractionNumeratorDisplayStyleShiftUp: read('fractionNumeratorDisplayStyleShiftUp', 0),
    fractionDenominatorShiftDown: read('fractionDenominatorShiftDown', 0),
    fractionDenominatorDisplayStyleShiftDown: read('fractionDenominatorDisplayStyleShiftDown', 0),
    stackTopShiftUp: read('stackTopShiftUp', 0),
    stackTopDisplayStyleShiftUp: read('stackTopDisplayStyleShiftUp', 0),
    stackBottomShiftDown: read('stackBottomShiftDown', 0),
    stackBottomDisplayStyleShiftDown: read('stackBottomDisplayStyleShiftDown', 0),
    stackGapMin: stackGap,
    stackDisplayStyleGapMin: stackDisplayGap,
  };
}
export function mathLinethickness(
  element: TreeNode,
  fontSize: number,
  constants: MathFontConstants,
) {
  var raw = element.getAttribute('linethickness');
  if (raw === null || raw === undefined) return constants.fractionRuleThickness;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return constants.fractionRuleThickness;
  var value = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var thickness;
  if (unit === '%') thickness = (constants.fractionRuleThickness * value) / 100;
  else {
    thickness = mathLength(element, text, fontSize);
    if (thickness === null) return constants.fractionRuleThickness;
  }
  return thickness > 0 ? thickness : 0;
}
export function mathStretchyOperator(element: TreeNode) {
  var attr = element.getAttribute('stretchy');
  if (attr !== null && attr !== undefined) {
    var value = String(attr).trim().toLowerCase();
    if (value === 'false') return false;
    if (value === 'true') return true;
  }
  var text = String(element.textContent || '').trim();
  if (text.length === 0) return false;
  var code = text.charCodeAt(0);
  if (code >= 0x2190 && code <= 0x21ff) return true;
  if (code === 0x2a00 || code === 0x2a0c || code === 0x2a0e) return false;
  var stretchy = '()[]{}|/\\<>\u27E8\u27E9\u2308\u2309\u230A\u230B\u2016\u222B\u2211\u220F';
  return stretchy.indexOf(text.charAt(0)) >= 0;
}
export function mathStretchRowOperators(node: MathLayoutNode) {
  for (var index = 0; index < node.children.length; index++) {
    var entry = node.children[index]!!;
    var child = entry.node;
    if (!child || !child.element || child.hidden) continue;
    var tag = String(child.element.localName || '').toLowerCase();
    if (tag !== 'mo' || child.width <= 0) continue;
    if (!mathStretchyOperator(child.element)) continue;
    var fontSize = mathFontSize(child.element);
    var constants = mathFontConstants(child.element, fontSize);
    var axis = constants.axisHeight;
    var symmetricAttr = child.element.getAttribute('symmetric');
    var symmetric =
      symmetricAttr === null ||
      symmetricAttr === undefined ||
      String(symmetricAttr).trim().toLowerCase() !== 'false';
    if (symmetric) {
      var half = Math.max(node.ascent - axis, node.descent + axis);
      if (half > 0) {
        child.ascent = axis + half;
        child.descent = half - axis;
        if (child.descent < 0) child.descent = 0;
      }
    } else {
      if (node.ascent > child.ascent) child.ascent = node.ascent;
      if (node.descent > child.descent) child.descent = node.descent;
    }
  }
}
export function mathLength(element: TreeNode, raw: unknown, basis: number | undefined) {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  if (text === '') return null;
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var fontSize = element ? mathFontSize(element) : 16;
  var viewport = viewportRect();
  // Absolute units use the exact 96 px per inch ratios (1 in = 2.54 cm =
  // 25.4 mm = 101.6 q), so a length such as 152.4mm gives exactly 576px and
  // not 576.0000000000001.
  var ratio: [number, number] | null = null;
  var factor = 1;
  if (unit === '' || unit === 'px') factor = 1;
  else if (unit === 'em') factor = fontSize;
  else if (unit === 'ex') factor = fontSize * 0.5;
  else if (unit === 'ch') factor = fontSize * 0.5;
  else if (unit === 'cap') factor = fontSize * 0.7;
  else if (unit === 'ic') factor = fontSize;
  else if (unit === 'rem') factor = 16;
  else if (unit === 'cm') ratio = [4800, 127];
  else if (unit === 'mm') ratio = [480, 127];
  else if (unit === 'q') ratio = [120, 127];
  else if (unit === 'in') factor = 96;
  else if (unit === 'pt') ratio = [4, 3];
  else if (unit === 'pc') factor = 16;
  else if (unit === 'vw' || unit === 'vi') factor = viewport.width / 100;
  else if (unit === 'vh' || unit === 'vb') factor = viewport.height / 100;
  else if (unit === 'vmin') factor = Math.min(viewport.width, viewport.height) / 100;
  else if (unit === 'vmax') factor = Math.max(viewport.width, viewport.height) / 100;
  else if (unit === '%') factor = (basis === undefined ? fontSize : basis) / 100;
  else if (unit === 'lh' || unit === 'rlh') {
    var lineElement: TreeNode | null =
      unit === 'lh'
        ? element
        : element && element.ownerDocument
          ? (element.ownerDocument.documentElement as unknown as TreeNode)
          : null;
    var lineSize = lineElement
      ? parseLength(styleValue(lineElement, 'line-height'), lineElement === element ? fontSize : 16)
      : null;
    factor = lineSize !== null && lineSize > 0 ? lineSize : unit === 'lh' ? fontSize * 1.2 : 19.2;
  } else return null;
  if (ratio !== null) return (number * ratio[0]) / ratio[1];
  return number * factor;
}
export function mathMathLength(
  element: TreeNode,
  raw: unknown,
  basis: number | undefined,
  fontSize: number,
) {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  if (text === '' || text.indexOf('%') !== -1) return null;
  return mathLength(element, text, basis);
}
export function mathTextWidth(element: TreeNode, text: string, fontSize: number) {
  var ahem = mathUsesAhem(element);
  var width = 0;
  for (var index = 0; index < text.length; index++) {
    var code = text.charCodeAt(index);
    if (ahem) width += fontSize;
    else if (code === 32) width += fontSize * 0.25;
    else if (code >= 0x41 && code <= 0x5a) width += fontSize * 0.72;
    else if (code >= 0x61 && code <= 0x7a) width += fontSize * 0.5;
    else if (code >= 0x30 && code <= 0x39) width += fontSize * 0.5;
    else if (code >= 0x391) width += fontSize * 0.65;
    else width += fontSize * 0.55;
  }
  return width;
}
export function mathDirection(element: TreeNode) {
  var own = styleValue(element, 'direction').toLowerCase();
  if (own === 'rtl') return 'rtl';
  var rawStyle = element.getAttribute ? String(element.getAttribute('style') || '') : '';
  if (/(?:^|;)\s*direction\s*:\s*ltr\b/i.test(rawStyle)) return 'ltr';
  var ownDir = element.getAttribute ? element.getAttribute('dir') : null;
  if (ownDir !== null && ownDir !== undefined && String(ownDir).trim().toLowerCase() === 'ltr') {
    return 'ltr';
  }
  var node: TreeNode | null = element;
  var guard = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
    var attr = typeof node.getAttribute === 'function' ? node.getAttribute('dir') : null;
    if (attr !== null && attr !== undefined && String(attr).trim().toLowerCase() === 'rtl') {
      return 'rtl';
    }
    if (styleValue(node, 'direction').toLowerCase() === 'rtl') return 'rtl';
    node = node.parentNode;
    guard++;
  }
  return own === 'ltr' ? 'ltr' : 'ltr';
}
export function mathVisibleChildren(element: TreeNode): TreeNode[] {
  var children = flatElementChildren(element);
  var out: TreeNode[] = [];
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (!isMathmlElement(child)) continue;
    if (styleValue(child, 'display').toLowerCase() === 'none') continue;
    var position = styleValue(child, 'position').toLowerCase();
    if (position === 'absolute' || position === 'fixed') continue;
    out.push(child);
  }
  return out;
}
