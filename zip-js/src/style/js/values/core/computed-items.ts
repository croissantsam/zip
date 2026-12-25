import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { animatedMayApply, svgBlockState } from '../animation-block';
import {
  COMPUTED,
  COMPUTED_ITEMS,
  MATHML_NS,
  NODE_KEYS,
  RULE_DECLS,
  RULE_DECL_RULES,
  S,
  SVG_DEFS,
  SVG_NS,
} from './state';
import type { SvgDef } from './state';
import {
  calcExpression,
  fmtComputedNumber,
  fmtNum,
  normalizeLength,
  numericToken,
} from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { splitValueTokens } from './env';
import { parseTransformList } from './normalize-svg';
import {
  canvasDimension,
  defaultDisplay,
  elementOf,
  find,
  hiddenUntilFound,
  inherited,
  parse,
  cascadePut,
  put,
  serialize,
  textOf,
} from './properties';
import {
  documentHasAnimations,
  elementHasAnimations,
  inlineItemsFor,
  stylesheetItems,
  stylesheetKey,
} from './trees';
import {
  inheritedDirectionOf,
  inheritedFontFamilyOf,
  mathDepthFor,
  mathStyleOf,
  presentationalHints,
} from './mathml';
import {
  absolutizeCssUrls,
  backgroundShorthandImage,
  canvasColor,
  computedBackgroundColor,
  computedColorOf,
  computedFontSizeFor,
  computedSvgValue,
  lineHeightPx,
  inNonRenderedSvg,
  mathRootDefaults,
  metaColorSchemeValue,
  specifiedSvgValue,
  svgViewportSize,
} from './computed-values';
import type { StyleItem } from './computed-values';
import { INITIAL_VALUES } from './css-initials';
import { CSSStyleDeclaration } from './declaration';
import { computedFor } from './computed-style';
import { resolveEnvFunctions, resolveVariableFunctions } from './env';
import {
  expandMarginShorthand,
  initialComputedValue,
  isInheritedProperty,
} from './computed-keywords';
import { computedTextLengths, pxValue } from './text-lengths';
import {
  computedZoomValue,
  evaluateAngleDegrees,
  evaluateCalcLength,
  evaluateCalcNumber,
  evaluateFlexNumber,
  evaluateLengthText,
  evaluateMathNumberText,
  evaluateResolutionDpi,
  evaluateTimeSeconds,
} from './zoom-value';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import {
  canonicalProperty,
  computeGapLengths,
  expandShorthandItems,
  isShorthand,
  shorthandFromValues,
} from './shorthands';
import { computeGridTracks } from './grid';

var FLEX_BASIS_COMPUTED_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'auto',
} as unknown as SvgDef;

// Computes one `flex-basis` length or percentage, including the calc() forms
// whose zero percentage stays written when a length term is present.
function computeFlexBasisLength(
  text: string,
  ctx: {
    fontSize: number;
    rootFontSize: number;
    viewport: { width: number; height: number };
    resolvePercent: boolean;
  },
  element?: Element | null,
): string | null {
  var lower = text.toLowerCase();
  if (lower.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    var value = calcExpression(text.slice(5, -1), true, ctx);
    if (value === null || !value.length) {
      var lengthValue = evaluateCalcLength(text, ctx, element);
      if (lengthValue === null) return null;
      return fmtNum(Math.max(0, lengthValue)) + 'px';
    }
    var px = value.px!;
    var pct = value.pct!;
    if (px < 0) px = 0;
    if (pct < 0) pct = 0;
    var hasPercent = text.indexOf('%') !== -1;
    if (pct !== 0 && px !== 0) return 'calc(' + fmtNum(pct) + '% + ' + fmtNum(px) + 'px)';
    if (pct !== 0) return fmtNum(pct) + '%';
    if (hasPercent) return 'calc(0% + ' + fmtNum(px) + 'px)';
    return fmtNum(px) + 'px';
  }
  return normalizeLength(FLEX_BASIS_COMPUTED_DEF, text, 'computed', ctx);
}

function normalizeFlexBasisComputed(
  raw: string,
  ctx: { fontSize: number; rootFontSize: number; viewport: { width: number; height: number } },
  element?: Element | null,
): string | null {
  var text = raw.trim();
  var lower = text.toLowerCase();
  if (text === '') return null;
  if (
    lower === 'auto' ||
    lower === 'content' ||
    lower === 'min-content' ||
    lower === 'max-content' ||
    lower === 'fit-content' ||
    lower === 'stretch'
  ) {
    return lower;
  }
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var basisCtx = {
    fontSize: ctx.fontSize,
    rootFontSize: ctx.rootFontSize,
    viewport: ctx.viewport,
    resolvePercent: false,
  };
  var fn = /^(fit-content|stretch)\(([\s\S]*)\)$/i.exec(text);
  if (fn !== null) {
    var inner = fn[2]!.trim();
    var computedInner = computeFlexBasisLength(inner, basisCtx, element);
    return computedInner === null ? null : fn[1]!.toLowerCase() + '(' + computedInner + ')';
  }
  return computeFlexBasisLength(text, basisCtx, element);
}

var WIDE_COMPUTED_LOWER: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-layer': true,
};

export function backgroundShorthandColor(raw: unknown): string | null {
  var text = String(raw).trim();
  if (text === '') return null;
  var lower = text.toLowerCase();
  if (lower === 'inherit' || lower === 'initial' || lower === 'unset' || lower === 'revert') {
    return null;
  }
  var direct = computedBackgroundColor(text);
  if (direct !== null) return direct;
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && /\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  for (var at = 0; at < tokens.length; at++) {
    var color = computedBackgroundColor(tokens[at]!);
    if (color !== null) return color;
  }
  return 'rgba(0, 0, 0, 0)';
}

export function systemLanguageMatches(element: Element): boolean {
  var raw: string | null =
    typeof element.getAttribute === 'function' ? element.getAttribute('systemLanguage') : null;
  if (raw === null || raw === undefined) return true;
  var value = String(raw).trim();
  if (value === '') return false;
  var ranges: string[] = [];
  if (globalThis.navigator) {
    if (globalThis.navigator.languages && globalThis.navigator.languages.length) {
      for (var i = 0; i < globalThis.navigator.languages.length; i++) {
        if (typeof globalThis.navigator.languages[i] === 'string') {
          ranges.push(globalThis.navigator.languages[i]!);
        }
      }
    }
    if (ranges.length === 0 && typeof globalThis.navigator.language === 'string') {
      ranges.push(globalThis.navigator.language);
    }
  }
  if (ranges.length === 0) ranges.push('en-US');
  var tags = value.split(',');
  for (var t = 0; t < tags.length; t++) {
    var tag = tags[t]!.trim().toLowerCase();
    if (tag === '') continue;
    for (var r = 0; r < ranges.length; r++) {
      var range = String(ranges[r]).trim().toLowerCase();
      if (range === '') continue;
      if (tag === range || tag.indexOf(range + '-') === 0 || range.indexOf(tag + '-') === 0)
        return true;
    }
  }
  return false;
}

export function switchActiveChild(switchElement: Element): Element | null {
  var children = switchElement.children;
  if (children === null || children === undefined) return null;
  for (var i = 0; i < children.length; i++) {
    var child = children[i];
    if (child!.namespaceURI !== SVG_NS) continue;
    if (systemLanguageMatches(child!)) return child!;
  }
  return null;
}

export function conditionalAllowed(element: Element): boolean {
  var node: Element | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    if (node.namespaceURI === SVG_NS) {
      if (!systemLanguageMatches(node)) return false;
      var parent: Element | null = node.parentNode as Element | null;
      if (
        parent !== null &&
        parent !== undefined &&
        parent.nodeType === 1 &&
        parent.namespaceURI === SVG_NS &&
        parent.localName === 'switch'
      ) {
        if (switchActiveChild(parent) !== node) return false;
      }
    }
    node = node.parentNode as Element | null;
    depth++;
  }
  return true;
}

export function computedItems(element: Element, pseudo: string): StyleItem[] {
  var snapshotItems = S.SNAPSHOT_ITEMS;
  if (snapshotItems !== null && pseudo === '') {
    var snapshotCached = snapshotItems.get(element);
    if (snapshotCached !== undefined) return snapshotCached;
  }
  var previousSkipAnimation = (
    zipHost as unknown as { __zipSkipCssAnimationLookup: boolean | undefined }
  ).__zipSkipCssAnimationLookup;
  var previousKeys = S.COMPUTED_SCOPE_KEYS;
  var previousSheetItems = S.COMPUTED_SCOPE_SHEET_ITEMS;
  var previousInline = S.COMPUTED_SCOPE_INLINE;
  if (S.COMPUTED_SCOPE_KEYS === null) S.COMPUTED_SCOPE_KEYS = new Map();
  if (S.COMPUTED_SCOPE_SHEET_ITEMS === null) S.COMPUTED_SCOPE_SHEET_ITEMS = new Map();
  if (S.COMPUTED_SCOPE_INLINE === null) S.COMPUTED_SCOPE_INLINE = new Map();
  var document_ = element.ownerDocument || globalThis.document;
  var styleText = textOf(element);
  (zipHost as unknown as { __zipSkipCssAnimationLookup: boolean }).__zipSkipCssAnimationLookup =
    !(styleText && /animation|transition/i.test(styleText)) && !documentHasAnimations(document_);
  var result: StyleItem[];
  try {
    result = computedItemsInner(element, pseudo);
  } finally {
    (
      zipHost as unknown as { __zipSkipCssAnimationLookup: boolean | undefined }
    ).__zipSkipCssAnimationLookup = previousSkipAnimation;
    S.COMPUTED_SCOPE_KEYS = previousKeys;
    S.COMPUTED_SCOPE_SHEET_ITEMS = previousSheetItems;
    S.COMPUTED_SCOPE_INLINE = previousInline;
  }
  if (snapshotItems !== null && pseudo === '') snapshotItems.set(element, result);
  return result;
}

function parentComputedValue(element: Element, name: string): string | null {
  var parentNode = element.parentNode;
  if (parentNode === null || parentNode === undefined || parentNode.nodeType !== 1) return null;
  var parentItems = itemsOf(computedFor(parentNode as Element, ''));
  var position = find(parentItems, name);
  if (position !== -1) return parentItems[position]!.value;
  var fallback = computedFallbackValue(parentNode as Element, name);
  return fallback === '' ? null : fallback;
}

function rootLineHeightOf(element: Element, rootFontSize: number): number {
  var document_ = element.ownerDocument;
  var root = document_ !== null && document_ !== undefined ? document_.documentElement : null;
  if (root === null || root === undefined || root === element) return rootFontSize * 1.2;
  var rootItems = itemsOf(computedFor(root, ''));
  var position = find(rootItems, 'line-height');
  var px = position === -1 ? null : pxValue(rootItems[position]!.value);
  return px === null ? rootFontSize * 1.2 : px;
}

export function computedItemsInner(element: Element, pseudo: string): StyleItem[] {
  if (pseudo !== '') {
    if (pseudo === '::backdrop') {
      return [{ name: 'overlay', value: 'none', important: false }];
    }
    return [];
  }
  var items: StyleItem[] = [];
  var hints = presentationalHints(element);
  for (var hint = 0; hint < hints.length; hint++) {
    put(items, hints[hint]![0], hints[hint]![1] as string, false);
  }
  var sheetItems = stylesheetItems(element);
  for (var sheet = 0; sheet < sheetItems.length; sheet++) {
    cascadePut(
      items,
      sheetItems[sheet]!.name,
      sheetItems[sheet]!.value,
      sheetItems[sheet]!.important,
    );
  }
  var inline = inlineItemsFor(element);
  for (var at = 0; at < inline.length; at++) {
    cascadePut(items, inline[at]!.name, inline[at]!.value, inline[at]!.important);
  }
  // Resolve `env()` values from the viewport segments, then substitute
  // `var()` references from the custom properties declared on the element.
  for (var envIndex = 0; envIndex < items.length; envIndex++) {
    if (/env\(/i.test(items[envIndex]!.value)) {
      items[envIndex]!.value = resolveEnvFunctions(items[envIndex]!.value, globalThis);
    }
  }
  var customValues: Record<string, string> = Object.create(null);
  for (var customIndex = 0; customIndex < items.length; customIndex++) {
    var customName = items[customIndex]!.name;
    if (customName.slice(0, 2) === '--') {
      customValues[customName] = String(items[customIndex]!.value);
    }
  }
  if (Object.keys(customValues).length > 0) {
    for (var varIndex = 0; varIndex < items.length;) {
      var varItem = items[varIndex]!;
      if (varItem.name.slice(0, 2) === '--' || !/var\(/i.test(varItem.value)) {
        varIndex++;
        continue;
      }
      var resolvedValue = resolveVariableFunctions(String(varItem.value), function (name) {
        return customValues[name] === undefined ? null : customValues[name]!;
      });
      if (resolvedValue === null) {
        items.splice(varIndex, 1);
        continue;
      }
      varItem.value = resolvedValue;
      varIndex++;
    }
  }
  expandMarginShorthand(items);
  expandShorthandItems(items);
  // Resolve the CSS-wide keywords on every declared property. `inherit` and
  // `unset` on an inherited property take the parent's computed value;
  // `initial`, `revert` and the other keywords take the initial value.
  for (var wideIndex = 0; wideIndex < items.length; wideIndex++) {
    var wideItem = items[wideIndex]!;
    var wideLower = String(wideItem.value).trim().toLowerCase();
    if (
      wideLower !== 'inherit' &&
      wideLower !== 'initial' &&
      wideLower !== 'unset' &&
      wideLower !== 'revert' &&
      wideLower !== 'revert-layer'
    ) {
      continue;
    }
    if (wideLower !== 'initial' && wideLower !== 'revert' && wideLower !== 'revert-layer') {
      if (wideLower === 'inherit' || isInheritedProperty(wideItem.name)) {
        var wideParent = parentComputedValue(element, wideItem.name);
        if (
          wideParent !== null &&
          !/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(wideParent.trim())
        ) {
          wideItem.value = wideParent;
          continue;
        }
      }
    }
    wideItem.value = initialComputedValue(wideItem.name, wideLower);
  }
  // Canonicalize the writing modes keyword values that came from a stylesheet
  // or an inline attribute, and drop an invalid one so the property inherits
  // or falls back to its initial value.
  for (var wmIndex = 0; wmIndex < items.length;) {
    var wmItem = items[wmIndex]!;
    var wmName = wmItem.name;
    if (
      wmName === 'writing-mode' ||
      wmName === 'text-orientation' ||
      wmName === 'text-combine-upright'
    ) {
      var wmValue =
        wmName === 'writing-mode'
          ? writingModeValue(wmItem.value)
          : wmName === 'text-orientation'
            ? textOrientationValue(wmItem.value)
            : textCombineUprightValue(wmItem.value);
      if (wmValue === null) {
        items.splice(wmIndex, 1);
        continue;
      }
      wmItem.value = wmValue;
    }
    wmIndex++;
  }
  var gapFontSize = computedFontSizeFor(element);
  var gapRoot =
    element.ownerDocument !== null && element.ownerDocument !== undefined
      ? element.ownerDocument.documentElement
      : null;
  var gapRootFontSize =
    gapRoot === null || gapRoot === undefined ? 16 : computedFontSizeFor(gapRoot);
  var lengthCtx = {
    fontSize: gapFontSize,
    rootFontSize: gapRootFontSize,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  };
  computeGapLengths(items, lengthCtx);
  computeGridTracks(items, lengthCtx);
  var zoomPosition = find(items, 'zoom');
  if (zoomPosition === -1) {
    put(items, 'zoom', '1', false);
  } else {
    var zoomFontSize = computedFontSizeFor(element);
    var documentRoot =
      element.ownerDocument !== null && element.ownerDocument !== undefined
        ? element.ownerDocument.documentElement
        : null;
    var zoomRootFontSize =
      documentRoot === null || documentRoot === undefined ? 16 : computedFontSizeFor(documentRoot);
    var zoomValue = computedZoomValue(
      items[zoomPosition]!.value,
      {
        fontSize: zoomFontSize,
        rootFontSize: zoomRootFontSize,
        lineHeight: zoomFontSize * 1.2,
        rootLineHeight: zoomRootFontSize * 1.2,
        viewport: {
          width: globalThis.innerWidth || 1024,
          height: globalThis.innerHeight || 768,
        },
      },
      element,
    );
    items[zoomPosition]!.value = zoomValue === null ? '1' : zoomValue;
  }
  // The `math` root takes `direction: ltr` from its UA defaults, not from its
  // parent. Other MathML elements inherit the direction of their math box.
  var isMathRoot =
    element.namespaceURI === MATHML_NS && String(element.localName || '').toLowerCase() === 'math';
  if (find(items, 'direction') === -1 && !isMathRoot) {
    var directionParent: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (
      directionParent !== null &&
      directionParent !== undefined &&
      directionParent.nodeType === 11 &&
      (directionParent as ShadowRoot).host !== null &&
      (directionParent as ShadowRoot).host !== undefined
    ) {
      directionParent = (directionParent as ShadowRoot).host;
    }
    var inheritedDirection = 'ltr';
    if (
      directionParent !== null &&
      directionParent !== undefined &&
      directionParent.nodeType === 1
    ) {
      var parentDirectionItems = itemsOf(computedFor(directionParent as Element, ''));
      var parentDirectionPosition = find(parentDirectionItems, 'direction');
      if (parentDirectionPosition !== -1) {
        var parentDirection = String(parentDirectionItems[parentDirectionPosition]!.value)
          .trim()
          .toLowerCase();
        if (parentDirection === 'rtl') inheritedDirection = 'rtl';
      }
    }
    put(items, 'direction', inheritedDirection, false);
  }
  function resolveLogicalSizes(items: StyleItem[], element: Element): boolean {
    var wmPosition = find(items, 'writing-mode');
    var wm =
      wmPosition === -1
        ? computedFallbackValue(element, 'writing-mode')
        : String(items[wmPosition]!.value);
    wm = wm.trim().toLowerCase();
    var vertical =
      wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl' || wm === 'sideways-lr';
    var pairs: Array<[string, string, string]> = [
      ['inline-size', 'width', vertical ? 'height' : 'width'],
      ['block-size', 'height', vertical ? 'width' : 'height'],
      ['min-inline-size', 'min-width', vertical ? 'min-height' : 'min-width'],
      ['min-block-size', 'min-height', vertical ? 'min-width' : 'min-height'],
      ['max-inline-size', 'max-width', vertical ? 'max-height' : 'max-width'],
      ['max-block-size', 'max-height', vertical ? 'max-width' : 'max-height'],
    ];
    var mapped = false;
    for (var pair = 0; pair < pairs.length; pair++) {
      var logicalName = pairs[pair]![0]!;
      var physicalName = pairs[pair]![2]!;
      var logicalPosition = find(items, logicalName);
      if (logicalPosition === -1) continue;
      mapped = true;
      if (find(items, physicalName) === -1) {
        put(items, physicalName, items[logicalPosition]!.value, items[logicalPosition]!.important);
      }
    }
    return mapped;
  }

  function pixelExtent(value: string): number | null {
    var trimmed = String(value).trim();
    if (trimmed === '0') return 0;
    var match = /^(-?[0-9]*\.?[0-9]+)px$/i.exec(trimmed);
    return match === null ? null : Number(match[1]);
  }

  function clampSize(items: StyleItem[], sizeName: string, minName: string, maxName: string): void {
    var position = find(items, sizeName);
    if (position === -1) return;
    var value = pixelExtent(items[position]!.value);
    if (value === null) return;
    var maxPosition = find(items, maxName);
    var minPosition = find(items, minName);
    var maximum = maxPosition === -1 ? null : pixelExtent(items[maxPosition]!.value);
    var minimum = minPosition === -1 ? null : pixelExtent(items[minPosition]!.value);
    var result = value;
    if (maximum !== null) result = Math.min(result, maximum);
    if (minimum !== null) result = Math.max(result, minimum);
    if (result !== value) items[position]!.value = result + 'px';
  }

  for (
    var alignmentNames = [
        'align-content',
        'justify-content',
        'align-items',
        'justify-items',
        'align-self',
        'justify-self',
      ],
      alignmentIndex = 0;
    alignmentIndex < alignmentNames.length;
    alignmentIndex++
  ) {
    var alignmentPosition = find(items, alignmentNames[alignmentIndex]!);
    if (alignmentPosition === -1) continue;
    var alignmentValue = String(items[alignmentPosition]!.value).trim().toLowerCase();
    if (alignmentValue === 'first baseline') {
      items[alignmentPosition]!.value = 'baseline';
    } else if (alignmentValue.indexOf('flex-start') !== -1) {
      items[alignmentPosition]!.value = alignmentValue.replace('flex-start', 'flow-start');
    } else if (alignmentValue.indexOf('flex-end') !== -1) {
      items[alignmentPosition]!.value = alignmentValue.replace('flex-end', 'flow-end');
    }
  }
  var justifyItemsPosition = find(items, 'justify-items');
  if (justifyItemsPosition !== -1) {
    var justifyItemsValue = String(items[justifyItemsPosition]!.value).trim().toLowerCase();
    if (justifyItemsValue === 'legacy') {
      var justifyParent: Node | null =
        element.assignedSlot !== null && element.assignedSlot !== undefined
          ? element.assignedSlot
          : element.parentNode;
      if (justifyParent !== null && justifyParent !== undefined && justifyParent.nodeType === 11) {
        justifyParent = (justifyParent as ShadowRoot).host;
      }
      var legacyParentValue: string | null = null;
      if (justifyParent !== null && justifyParent !== undefined && justifyParent.nodeType === 1) {
        var parentJustify = parentComputedValue(element, 'justify-items');
        if (parentJustify !== null && parentJustify.toLowerCase().startsWith('legacy')) {
          legacyParentValue = parentJustify;
        }
      }
      if (legacyParentValue !== null) {
        items[justifyItemsPosition]!.value = legacyParentValue;
      } else if (justifyItemsValue === 'legacy') {
        items[justifyItemsPosition]!.value = 'normal';
      }
    }
  }
  if (typeof zipHost.__zipSvgAnimatedValue === 'function' && elementHasAnimations(element)) {
    var animatedNames = ['display', 'position', 'float'];
    for (var ai = 0; ai < animatedNames.length; ai++) {
      var animatedName = animatedNames[ai];
      if (find(items, animatedName!) !== -1) continue;
      try {
        var animatedValue = zipHost.__zipSvgAnimatedValue(element, animatedName);
        if (
          animatedValue !== null &&
          animatedValue !== undefined &&
          String(animatedValue).trim() !== ''
        ) {
          put(items, animatedName!, String(animatedValue).trim(), false);
        }
      } catch (error) {}
    }
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && inNonRenderedSvg(element)) {
    if (find(items, 'width') === -1) put(items, 'width', 'auto', false);
    if (find(items, 'height') === -1) put(items, 'height', 'auto', false);
  }
  if (
    find(items, 'display') === -1 &&
    element.namespaceURI === SVG_NS &&
    typeof element.getAttribute === 'function'
  ) {
    var displayAttribute = element.getAttribute('display');
    if (
      displayAttribute !== null &&
      displayAttribute !== undefined &&
      String(displayAttribute).trim() !== ''
    ) {
      put(items, 'display', String(displayAttribute).trim(), false);
    }
  }
  if (find(items, 'display') === -1) {
    var displayValue = defaultDisplay(element);
    if (typeof zipHost.__zipSvgAnimatedValue === 'function' && elementHasAnimations(element)) {
      try {
        var animatedDisplay = zipHost.__zipSvgAnimatedValue(element, 'display');
        if (
          animatedDisplay !== null &&
          animatedDisplay !== undefined &&
          String(animatedDisplay).trim() !== ''
        ) {
          displayValue = String(animatedDisplay).trim();
        }
      } catch (error) {}
    }
    put(items, 'display', displayValue, false);
  }
  if (element.namespaceURI === SVG_NS && !conditionalAllowed(element)) {
    put(items, 'display', 'none', false);
  }
  var dialogElement =
    element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'dialog';
  var dialogModal = false;
  if (dialogElement && typeof element.matches === 'function') {
    try {
      dialogModal = element.matches(':modal') === true;
    } catch (error) {}
  }
  if (find(items, 'visibility') === -1) {
    put(
      items,
      'visibility',
      dialogModal ? 'visible' : inherited(element, 'visibility', 'visible'),
      false,
    );
  }
  if (dialogElement) {
    var positionIndex = find(items, 'position');
    if (positionIndex === -1) {
      put(items, 'position', dialogModal ? 'fixed' : 'absolute', false);
    } else if (dialogModal) {
      var positionValue = String(items[positionIndex]!.value).trim().toLowerCase();
      if (positionValue === 'static' || positionValue === 'relative') {
        put(items, 'position', 'absolute', false);
      }
    }
    if (find(items, 'overflow') === -1) {
      put(items, 'overflow', dialogModal ? 'auto' : 'visible', false);
    }
    if (find(items, 'overlay') === -1) {
      put(items, 'overlay', dialogModal ? 'auto' : 'none', false);
    }
    if (find(items, 'padding') === -1) {
      put(items, 'padding', '16px', false);
    }
    if (find(items, 'border') === -1 && find(items, 'border-style') === -1) {
      put(items, 'border-style', 'solid', false);
    }
    if (find(items, 'border-width') === -1) {
      put(items, 'border-width', '2px', false);
    }
  }
  var popoverElement =
    element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('popover');
  var popoverOpen = false;
  if (popoverElement && typeof element.matches === 'function') {
    try {
      popoverOpen = element.matches(':popover-open') === true;
    } catch (error) {}
  }
  if (popoverOpen) {
    if (find(items, 'position') === -1) put(items, 'position', 'fixed', false);
    if (find(items, 'inset') === -1) {
      if (find(items, 'top') === -1 && find(items, 'bottom') === -1) put(items, 'top', '0', false);
      if (find(items, 'left') === -1 && find(items, 'right') === -1) put(items, 'left', '0', false);
    }
    if (find(items, 'overflow') === -1) put(items, 'overflow', 'auto', false);
  }
  if (find(items, 'color-scheme') === -1) {
    put(items, 'color-scheme', 'normal', false);
  }
  var computedColor = computedColorOf(element, 0);
  put(items, 'color', computedColor, false);
  var colorPosition = find(items, 'color');
  if (colorPosition !== -1) {
    var colorMatch =
      /^rgba\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)\s*(?:,\s*1(?:\.0+)?\s*)?\)$/i.exec(
        items[colorPosition]!.value,
      );
    if (colorMatch !== null) {
      items[colorPosition]!.value =
        'rgb(' + colorMatch[1] + ', ' + colorMatch[2] + ', ' + colorMatch[3] + ')';
    }
  }
  if (find(items, 'background-color') === -1 && find(items, 'background') === -1) {
    var defaultBackground = 'rgba(0, 0, 0, 0)';
    if (
      element.namespaceURI === MATHML_NS &&
      String(element.localName || '').toLowerCase() === 'merror'
    ) {
      defaultBackground = 'rgb(255, 255, 224)';
    }
    put(items, 'background-color', dialogElement ? 'Canvas' : defaultBackground, false);
  }
  var bgColorPosition = find(items, 'background-color');
  var bgPosition = find(items, 'background');
  if (bgPosition !== -1 && (bgColorPosition === -1 || bgPosition > bgColorPosition)) {
    var bgColor = backgroundShorthandColor(items[bgPosition]!.value);
    if (bgColor !== null) {
      put(items, 'background-color', bgColor, false);
      bgColorPosition = find(items, 'background-color');
    }
  }
  if (bgColorPosition !== -1) {
    var rawBg = String(items[bgColorPosition]!.value).trim().toLowerCase();
    if (rawBg === 'canvas') {
      items[bgColorPosition]!.value = canvasColor(element);
    } else {
      var normalizedBg = computedBackgroundColor(items[bgColorPosition]!.value);
      if (normalizedBg !== null) items[bgColorPosition]!.value = normalizedBg;
    }
  }
  if (find(items, 'background-image') === -1) {
    var shorthandPos = find(items, 'background');
    var shorthandImage =
      shorthandPos !== -1 ? backgroundShorthandImage(items[shorthandPos]!.value) : 'none';
    put(items, 'background-image', shorthandImage, false);
  }
  if (find(items, 'content-visibility') === -1) {
    put(items, 'content-visibility', hiddenUntilFound(element) ? 'hidden' : 'visible', false);
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'canvas') {
    if (find(items, 'width') === -1) {
      put(items, 'width', canvasDimension(element, 'width', 300) + 'px', false);
    }
    if (find(items, 'height') === -1) {
      put(items, 'height', canvasDimension(element, 'height', 150) + 'px', false);
    }
  }
  var preFontSize = computedFontSizeFor(element);
  var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
  var preRootFontSize = rootElement ? computedFontSizeFor(rootElement) : 16;
  put(items, 'font-size', fmtNum(preFontSize) + 'px', false);
  var flexCtx = {
    fontSize: preFontSize,
    rootFontSize: preRootFontSize,
    lineHeight: preFontSize * 1.2,
    rootLineHeight: preRootFontSize * 1.2,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  };
  var flexBasisPosition = find(items, 'flex-basis');
  if (flexBasisPosition !== -1) {
    var computedFlexBasis = normalizeFlexBasisComputed(
      String(items[flexBasisPosition]!.value),
      flexCtx,
      element,
    );
    if (computedFlexBasis !== null) items[flexBasisPosition]!.value = computedFlexBasis;
  }
  var zIndexPosition = find(items, 'z-index');
  if (zIndexPosition !== -1) {
    var zIndexRaw = String(items[zIndexPosition]!.value).trim();
    if (/^[a-z-]+\(/i.test(zIndexRaw) && zIndexRaw.charAt(zIndexRaw.length - 1) === ')') {
      var zIndexValue = evaluateMathNumberText(zIndexRaw, flexCtx, element);
      if (zIndexValue !== null && isFinite(zIndexValue)) {
        items[zIndexPosition]!.value = String(Math.round(zIndexValue));
      }
    }
  }
  var orderPosition = find(items, 'order');
  if (orderPosition !== -1) {
    var orderRaw = String(items[orderPosition]!.value).trim();
    if (/^[a-z-]+\(/i.test(orderRaw) && orderRaw.charAt(orderRaw.length - 1) === ')') {
      var orderValue = evaluateMathNumberText(orderRaw, flexCtx, element);
      if (orderValue !== null && isFinite(orderValue)) {
        items[orderPosition]!.value = String(Math.round(orderValue));
      }
    }
  }
  var integerMinOneNames = ['column-count', 'orphans', 'widows'];
  for (var integerIndex = 0; integerIndex < integerMinOneNames.length; integerIndex++) {
    var integerName = integerMinOneNames[integerIndex]!;
    var integerPosition = find(items, integerName);
    if (integerPosition === -1) continue;
    var integerRaw = String(items[integerPosition]!.value).trim();
    if (!/^calc\(/i.test(integerRaw)) continue;
    var integerValue = evaluateCalcNumber(integerRaw, flexCtx, element);
    if (integerValue !== null) {
      items[integerPosition]!.value = String(Math.max(1, Math.round(integerValue)));
    }
  }
  var flexNumberNames = ['flex-grow', 'flex-shrink'];
  for (var flexNumberIndex = 0; flexNumberIndex < flexNumberNames.length; flexNumberIndex++) {
    var flexNumberName = flexNumberNames[flexNumberIndex]!;
    var flexNumberPosition = find(items, flexNumberName);
    if (flexNumberPosition === -1) continue;
    var flexNumberRaw = String(items[flexNumberPosition]!.value).trim();
    if (!/^calc\(/i.test(flexNumberRaw)) continue;
    var flexNumberValue = evaluateCalcNumber(flexNumberRaw, flexCtx, element);
    if (flexNumberValue !== null) {
      items[flexNumberPosition]!.value = fmtNum(Math.max(0, flexNumberValue));
    }
  }
  if (element.namespaceURI === MATHML_NS) {
    var mathTag = String(element.localName || '').toLowerCase();
    if (mathTag !== 'math' && find(items, 'direction') === -1) {
      put(items, 'direction', inheritedDirectionOf(element), false);
    }
    if (find(items, 'math-style') === -1) {
      put(items, 'math-style', mathStyleOf(element), false);
    }
    put(items, 'math-depth', String(mathDepthFor(element)), false);
    if (find(items, 'math-shift') === -1) {
      put(items, 'math-shift', 'normal', false);
    }
    if (mathTag === 'merror' && find(items, 'border') === -1) {
      if (find(items, 'border-style') === -1) put(items, 'border-style', 'solid', false);
      if (find(items, 'border-width') === -1) put(items, 'border-width', '1px', false);
      if (find(items, 'border-color') === -1) put(items, 'border-color', 'rgb(255, 0, 0)', false);
    }
    if (mathTag === 'mphantom') {
      put(items, 'visibility', 'hidden', false);
    }
    var mathDisplay = find(items, 'display');
    if (mathDisplay !== -1) {
      var mathDisplayValue = String(items[mathDisplay]!.value).trim().toLowerCase();
      if (mathDisplayValue === 'contents') {
        put(items, 'display', 'none', false);
        mathDisplayValue = 'none';
      }
      var mathPositionPos = find(items, 'position');
      var mathPositionValue =
        mathPositionPos === -1
          ? 'static'
          : String(items[mathPositionPos]!.value).trim().toLowerCase();
      var mathFloatPos = find(items, 'float');
      var mathFloatValue =
        mathFloatPos === -1 ? 'none' : String(items[mathFloatPos]!.value).trim().toLowerCase();
      if (
        (mathPositionValue === 'absolute' ||
          mathPositionValue === 'fixed' ||
          mathFloatValue === 'left' ||
          mathFloatValue === 'right') &&
        (mathDisplayValue === 'inline' ||
          mathDisplayValue === 'inline-block' ||
          mathDisplayValue === 'table-cell')
      ) {
        put(items, 'display', 'block', false);
      }
    }
    put(items, 'writing-mode', 'horizontal-tb', false);
    if (find(items, 'text-transform') === -1) {
      if (mathTag === 'mi') {
        put(items, 'text-transform', 'math-auto', false);
      } else {
        var inheritedTransform = inherited(element.parentNode as Element, 'text-transform', 'none');
        put(items, 'text-transform', inheritedTransform, false);
      }
    }
    var mathDirPos = find(items, 'direction');
    var mathRtl =
      mathDirPos !== -1 && String(items[mathDirPos]!.value).trim().toLowerCase() === 'rtl';
    var inlineStart = mathRtl ? 'right' : 'left';
    var inlineEnd = mathRtl ? 'left' : 'right';
    var logicalPrefixes = ['padding', 'margin'];
    for (var lp = 0; lp < logicalPrefixes.length; lp++) {
      var prefix = logicalPrefixes[lp];
      var inlineShort = find(items, prefix + '-inline');
      if (inlineShort !== -1) {
        var inlineValue = items[inlineShort]!.value;
        var inlineImportant = items[inlineShort]!.important;
        if (find(items, prefix + '-left') === -1) {
          put(items, prefix + '-left', inlineValue, inlineImportant);
        }
        if (find(items, prefix + '-right') === -1) {
          put(items, prefix + '-right', inlineValue, inlineImportant);
        }
      }
      var blockShort = find(items, prefix + '-block');
      if (blockShort !== -1) {
        var blockValue = items[blockShort]!.value;
        var blockImportant = items[blockShort]!.important;
        if (find(items, prefix + '-top') === -1) {
          put(items, prefix + '-top', blockValue, blockImportant);
        }
        if (find(items, prefix + '-bottom') === -1) {
          put(items, prefix + '-bottom', blockValue, blockImportant);
        }
      }
      if (
        prefix === 'padding' &&
        mathTag === 'mfrac' &&
        find(items, 'padding') === -1 &&
        find(items, 'padding-inline') === -1 &&
        find(items, 'padding-block') === -1 &&
        find(items, 'padding-left') === -1 &&
        find(items, 'padding-right') === -1 &&
        find(items, 'padding-inline-start') === -1 &&
        find(items, 'padding-inline-end') === -1
      ) {
        put(items, 'padding-left', '1px', false);
        put(items, 'padding-right', '1px', false);
      }
      var sideMap = [
        [prefix + '-block-start', prefix + '-top'],
        [prefix + '-block-end', prefix + '-bottom'],
        [prefix + '-inline-start', prefix + '-' + inlineStart],
        [prefix + '-inline-end', prefix + '-' + inlineEnd],
      ];
      for (var sm = 0; sm < sideMap.length; sm++) {
        var logPos = find(items, sideMap[sm]![0]!);
        var physPos = find(items, sideMap[sm]![1]!);
        if (logPos !== -1 && physPos === -1) {
          put(items, sideMap[sm]![1]!, items[logPos]!.value, items[logPos]!.important);
        } else if (physPos !== -1 && logPos === -1) {
          put(items, sideMap[sm]![0]!, items[physPos]!.value, items[physPos]!.important);
        }
      }
    }
    var borderLogicalSides = [
      ['border-inline-start', 'border-' + inlineStart],
      ['border-inline-end', 'border-' + inlineEnd],
      ['border-block-start', 'border-top'],
      ['border-block-end', 'border-bottom'],
    ];
    var borderSuffixes = ['', '-width', '-style', '-color'];
    for (var bs = 0; bs < borderLogicalSides.length; bs++) {
      var borderLogical = borderLogicalSides[bs]![0]!;
      var borderPhysical = borderLogicalSides[bs]![1]!;
      for (var bf = 0; bf < borderSuffixes.length; bf++) {
        var logPos = find(items, borderLogical + borderSuffixes[bf]!);
        if (logPos === -1) continue;
        var logImportant = items[logPos]!.important;
        put(items, borderPhysical + borderSuffixes[bf]!, items[logPos]!.value, logImportant);
      }
    }
    var borderLogicalShorthands: [string, string[]][] = [
      ['border-inline', ['border-left', 'border-right']],
      ['border-block', ['border-top', 'border-bottom']],
    ];
    for (var bsh = 0; bsh < borderLogicalShorthands.length; bsh++) {
      var shorthandName = borderLogicalShorthands[bsh]![0];
      var shorthandPos = find(items, shorthandName);
      if (shorthandPos === -1) continue;
      var shorthandValue = items[shorthandPos]!.value;
      var shorthandImportant = items[shorthandPos]!.important;
      var shorthandTargets = borderLogicalShorthands[bsh]![1];
      for (var bt = 0; bt < shorthandTargets.length; bt++) {
        put(items, shorthandTargets[bt]!, shorthandValue, shorthandImportant);
      }
    }
    if (mathTag === 'mtd') {
      if (find(items, 'text-align') === -1) put(items, 'text-align', 'center', false);
      var mtdPaddingNames = [
        'padding',
        'padding-inline',
        'padding-block',
        'padding-left',
        'padding-right',
        'padding-top',
        'padding-bottom',
        'padding-inline-start',
        'padding-inline-end',
        'padding-block-start',
        'padding-block-end',
      ];
      var mtdHasPadding = false;
      for (var mp = 0; mp < mtdPaddingNames.length; mp++) {
        if (find(items, mtdPaddingNames[mp]!) !== -1) {
          mtdHasPadding = true;
          break;
        }
      }
      if (!mtdHasPadding) {
        var mtdFamily = inheritedFontFamilyOf(element).toLowerCase();
        var mtdAhem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mtdFamily);
        var mtdPad = fmtNum(preFontSize * (mtdAhem ? 0.4 : 0.25)) + 'px';
        put(items, 'padding-left', mtdPad, false);
        put(items, 'padding-right', mtdPad, false);
        put(items, 'padding-top', mtdPad, false);
        put(items, 'padding-bottom', mtdPad, false);
      }
    }
    if (mathTag === 'math') mathRootDefaults(items, preFontSize);
  }
  if (element.namespaceURI !== SVG_NS) {
    computedTextLengths(
      items,
      preFontSize,
      preRootFontSize,
      function (name: string): string | null {
        return parentComputedValue(element, name);
      },
      rootLineHeightOf(element, preRootFontSize),
    );
  }
  if (find(items, 'font-family') === -1) {
    var inheritedFamily = inheritedFontFamilyOf(element);
    if (inheritedFamily !== '') put(items, 'font-family', inheritedFamily, false);
  }
  var logicalSizesMapped = element.namespaceURI !== SVG_NS && resolveLogicalSizes(items, element);
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml') {
    var htmlCtx = {
      fontSize: preFontSize,
      rootFontSize: preRootFontSize,
      viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
    };
    var htmlLengthDef = { kind: 'length', unitless: 'number' };
    var htmlLengths = ['width', 'height'];
    for (var hlIndex = 0; hlIndex < htmlLengths.length; hlIndex++) {
      var hlName = htmlLengths[hlIndex];
      var hlPos = find(items, hlName!);
      if (hlPos === -1) continue;
      var hlRaw = String(items[hlPos]!.value).trim();
      var hlMathValue = evaluateLengthText(hlRaw, htmlCtx, element);
      if (hlMathValue !== null && !isFinite(hlMathValue)) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
        continue;
      }
      if (
        hlMathValue !== null &&
        isFinite(hlMathValue) &&
        /(?:cq[whib]|progress|clamp)\(/i.test(hlRaw)
      ) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
        continue;
      }
      var hlNormalized = normalizeLength(
        htmlLengthDef as SvgDef,
        items[hlPos]!.value,
        'computed',
        htmlCtx,
      );
      if (hlNormalized !== null) items[hlPos]!.value = hlNormalized;
      else if (hlMathValue !== null) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
      }
    }
  }
  if (logicalSizesMapped) {
    clampSize(items, 'width', 'min-width', 'max-width');
    clampSize(items, 'height', 'min-height', 'max-height');
  }
  if (
    element.namespaceURI !== SVG_NS &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    typeof (zipHost as unknown as { __zipAnimatedPropertyNames?: unknown })
      .__zipAnimatedPropertyNames === 'function'
  ) {
    var animatedNames = (
      zipHost as unknown as { __zipAnimatedPropertyNames: (target: Element) => string[] }
    ).__zipAnimatedPropertyNames(element);
    if (animatedNames && animatedNames.length > 0) {
      for (var an = 0; an < animatedNames.length; an++) {
        var animLoopName = animatedNames[an]!;
        if (
          SVG_DEFS[animLoopName] !== undefined ||
          animLoopName === 'display' ||
          animLoopName === 'position' ||
          animLoopName === 'float'
        ) {
          continue;
        }
        var animExisting = find(items, animLoopName);
        if (animExisting === -1) {
          var animInitial = initialAnimatedValue(animLoopName);
          if (animInitial !== null) put(items, animLoopName, animInitial, false);
          animExisting = find(items, animLoopName);
        }
        try {
          var animLoopRaw = zipHost.__zipSvgAnimatedValue(element, animLoopName);
          if (
            animLoopRaw !== null &&
            animLoopRaw !== undefined &&
            String(animLoopRaw).trim() !== ''
          ) {
            if (animExisting === -1 || !items[animExisting]!.important) {
              put(items, animLoopName, String(animLoopRaw).trim(), false);
            }
          }
        } catch (error) {}
      }
    }
  }
  var svgAnimated = svgBlockState(element, inline, SVG_DEFS, elementHasAnimations);
  var needsSvgBlock = svgAnimated.needs;
  var animatedProperties = svgAnimated.properties;
  var animatedPropertiesKnown = svgAnimated.known;
  if (needsSvgBlock) {
    var fontSize = preFontSize;
    var viewport = svgViewportSize(element);
    var displayPosition = find(items, 'display');
    var displayValue: string = displayPosition === -1 ? '' : items[displayPosition]!.value;
    var ctx = {
      fontSize: fontSize,
      rootFontSize: preRootFontSize,
      viewport: viewport,
      resolvePercent: displayValue !== 'none' && displayValue !== 'contents',
    };
    var svgNames = Object.keys(SVG_DEFS);
    var isSvgElement = element.namespaceURI === SVG_NS;
    for (var svgIndex = 0; svgIndex < svgNames.length; svgIndex++) {
      var propertyName = svgNames[svgIndex];
      if (propertyName === 'marker') continue;
      if (!isSvgElement) {
        if (
          propertyName === 'width' ||
          propertyName === 'height' ||
          propertyName === 'transform' ||
          propertyName === 'letter-spacing'
        )
          continue;
        var inlinePosition = find(items, propertyName!);
        if (inlinePosition === -1) {
          if (!animatedMayApply(propertyName!, animatedPropertiesKnown, animatedProperties)) {
            continue;
          }
          var animatedRaw = null;
          try {
            animatedRaw = zipHost.__zipSvgAnimatedValue(element, propertyName);
          } catch (error) {}
          if (animatedRaw === null || animatedRaw === undefined) {
            continue;
          }
        }
      }
      var specified = specifiedSvgValue(element, propertyName!, 0);
      var value = computedSvgValue(propertyName!, specified, element, ctx, computedColor);
      put(items, propertyName!, value, false);
    }
    var indentPosition = find(items, 'text-indent');
    if (indentPosition !== -1) {
      var indentValue = normalizeLength(
        { kind: 'length', initial: '0px' },
        items[indentPosition]!.value,
        'computed',
        ctx,
      );
      if (indentValue !== null) items[indentPosition]!.value = indentValue;
    }
    var markerStart = find(items, 'marker-start');
    var markerMid = find(items, 'marker-mid');
    var markerEnd = find(items, 'marker-end');
    var markerValue = '';
    if (
      markerStart !== -1 &&
      markerMid !== -1 &&
      markerEnd !== -1 &&
      items[markerStart]!.value === items[markerMid]!.value &&
      items[markerStart]!.value === items[markerEnd]!.value
    ) {
      markerValue = items[markerStart]!.value;
    }
    put(items, 'marker', markerValue, false);
  }
  var marginLeftPosition = find(items, 'margin-left');
  if (marginLeftPosition !== -1) {
    var marginLeftRaw = String(items[marginLeftPosition]!.value).trim();
    var marginLeftLower = marginLeftRaw.toLowerCase();
    if (marginLeftLower !== 'auto' && WIDE_COMPUTED_LOWER[marginLeftLower] !== true) {
      var marginLeftValue = evaluateLengthText(marginLeftRaw, flexCtx, element);
      if (marginLeftValue !== null) {
        items[marginLeftPosition]!.value = fmtComputedNumber(marginLeftValue) + 'px';
      }
    }
  }
  var rotatePosition = find(items, 'rotate');
  if (rotatePosition !== -1) {
    var rotateRaw = String(items[rotatePosition]!.value).trim();
    var rotateLower = rotateRaw.toLowerCase();
    if (rotateLower !== 'none' && WIDE_COMPUTED_LOWER[rotateLower] !== true) {
      var rotateDegrees = evaluateAngleDegrees(rotateRaw, flexCtx, element);
      if (rotateDegrees !== null) {
        items[rotatePosition]!.value = fmtNum(rotateDegrees) + 'deg';
      }
    }
  }
  var delayPosition = find(items, 'transition-delay');
  if (delayPosition !== -1) {
    var delayRaw = String(items[delayPosition]!.value).trim();
    var delayLower = delayRaw.toLowerCase();
    if (WIDE_COMPUTED_LOWER[delayLower] !== true) {
      var delaySeconds = evaluateTimeSeconds(delayRaw, flexCtx, element);
      if (delaySeconds !== null) {
        items[delayPosition]!.value = fmtComputedNumber(delaySeconds) + 's';
      }
    }
  }
  var animationDurationNames = ['animation-duration', 'animation-delay', 'transition-duration'];
  for (var adIndex = 0; adIndex < animationDurationNames.length; adIndex++) {
    var adName = animationDurationNames[adIndex]!;
    var adPosition = find(items, adName);
    if (adPosition === -1) continue;
    var adRaw = String(items[adPosition]!.value).trim();
    if (WIDE_COMPUTED_LOWER[adRaw.toLowerCase()] === true) continue;
    var adSeconds = evaluateTimeSeconds(adRaw, flexCtx, element);
    if (adSeconds !== null) {
      items[adPosition]!.value = fmtComputedNumber(adSeconds) + 's';
    }
  }
  var resolutionPosition = find(items, 'image-resolution');
  if (resolutionPosition !== -1) {
    var resolutionRaw = String(items[resolutionPosition]!.value).trim();
    var resolutionDpi = evaluateResolutionDpi(resolutionRaw, flexCtx, element);
    if (resolutionDpi !== null) {
      items[resolutionPosition]!.value = fmtNum(resolutionDpi) + 'dpi';
    }
  }
  var scalePosition = find(items, 'scale');
  if (scalePosition !== -1) {
    var scaleRaw = String(items[scalePosition]!.value).trim();
    var scaleLower = scaleRaw.toLowerCase();
    if (scaleLower !== 'none') {
      var scaleNumber = evaluateMathNumberText(scaleRaw, flexCtx, element, true);
      if (scaleNumber !== null) {
        items[scalePosition]!.value = !isFinite(scaleNumber)
          ? fmtComputedNumber(scaleNumber)
          : fmtNum(scaleNumber);
      }
    }
  }
  var translatePosition = find(items, 'translate');
  if (translatePosition !== -1) {
    var translateRaw = String(items[translatePosition]!.value).trim();
    var translateLower = translateRaw.toLowerCase();
    if (translateLower !== 'none' && WIDE_COMPUTED_LOWER[translateLower] !== true) {
      var translateTokens = splitValueTokens(translateRaw);
      if (translateTokens.length === 1) {
        var translateMath = evaluateMathNumberText(translateTokens[0]!, flexCtx, element, true);
        if (translateMath !== null && !isFinite(translateMath)) {
          items[translatePosition]!.value = fmtComputedNumber(translateMath) + 'px';
          translateTokens = [];
        }
      }
      if (translateTokens.length > 0) {
        var computedParts: string[] = [];
        for (var trIndex = 0; trIndex < translateTokens.length; trIndex++) {
          var trToken = translateTokens[trIndex]!;
          var trPart: string | null = null;
          if (/^(?:calc|min|max|clamp)\(/i.test(trToken)) {
            var trKind = mathValueKind(trToken);
            if (trKind === 'length') {
              var trLength = evaluateLengthText(trToken, flexCtx, element);
              trPart = trLength === null ? null : fmtComputedNumber(trLength) + 'px';
            } else {
              trPart = canonicalMathValue(trToken);
            }
          } else {
            var trNumeric = numericToken(trToken);
            if (trNumeric !== null) {
              var trNumber = Number(trNumeric[1]);
              var trUnit = trNumeric[2]!.toLowerCase();
              if (trUnit === '%') trPart = fmtNum(trNumber) + '%';
              else {
                var trPx = evaluateLengthText(trToken, flexCtx, element);
                trPart = trPx === null ? null : fmtComputedNumber(trPx) + 'px';
              }
            }
          }
          if (trPart === null) {
            computedParts = [];
            break;
          }
          computedParts.push(trPart);
        }
        if (computedParts.length === translateTokens.length && computedParts.length > 0) {
          var computedTranslate = computedParts[0]!;
          if (computedParts.length === 2) {
            if (computedParts[1] !== '0px') computedTranslate += ' ' + computedParts[1];
          } else if (computedParts.length === 3) {
            if (computedParts[2] === '0px') {
              if (computedParts[1] !== '0px') computedTranslate += ' ' + computedParts[1];
            } else {
              computedTranslate += ' ' + computedParts[1] + ' ' + computedParts[2];
            }
          }
          items[translatePosition]!.value = computedTranslate;
        }
      }
    }
  }
  var gridRowsPosition = find(items, 'grid-template-rows');
  if (gridRowsPosition !== -1) {
    var gridRowsRaw = String(items[gridRowsPosition]!.value).trim();
    var gridRowsFlex = evaluateFlexNumber(gridRowsRaw, flexCtx, element);
    if (gridRowsFlex !== null) {
      items[gridRowsPosition]!.value = fmtNum(gridRowsFlex) + 'fr';
    }
  }
  var transformPosition = find(items, 'transform');
  if (transformPosition !== -1 && element.namespaceURI !== SVG_NS) {
    var computedTransform = parseTransformList(items[transformPosition]!.value, 'computed');
    if (computedTransform !== null) items[transformPosition]!.value = computedTransform;
  }
  var resolvedBgImage = find(items, 'background-image');
  if (resolvedBgImage !== -1) {
    items[resolvedBgImage]!.value = absolutizeCssUrls(items[resolvedBgImage]!.value, element);
  }
  if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, items);
  return items;
}

var INITIAL_ANIMATED_VALUES: Record<string, string> = {
  left: 'auto',
  right: 'auto',
  top: 'auto',
  bottom: 'auto',
  margin: '0px',
  'margin-top': '0px',
  'margin-right': '0px',
  'margin-bottom': '0px',
  'margin-left': '0px',
  'padding-top': '0px',
  'padding-right': '0px',
  'padding-bottom': '0px',
  'padding-left': '0px',
  opacity: '1',
  transform: 'none',
  'z-index': 'auto',
};

function initialAnimatedValue(name: string): string | null {
  var value = INITIAL_ANIMATED_VALUES[name];
  return value === undefined ? null : value;
}

export function nodeKey(node: Node | null | undefined): number {
  if (node === null || node === undefined) return 0;
  var key = NODE_KEYS.get(node);
  if (key === undefined) {
    key = S.NEXT_NODE_KEY++;
    NODE_KEYS.set(node, key);
  }
  return key;
}

export function attributesKey(element: Element): string {
  var attrs = element.attributes;
  if (attrs === null || attrs === undefined) return '';
  var parts: string[] = [];
  for (var index = 0; index < attrs.length; index++) {
    var attr = attrs[index];
    parts.push(attr!.name + '=' + attr!.value);
  }
  return parts.join('\u0001');
}

function elementStateKey(node: Element | null | undefined): string {
  if (node === null || node === undefined || node.nodeType !== 1) return '';
  var parts: string[] = [String(nodeKey(node)), node.localName || '', attributesKey(node)];
  var names = ['value', 'checked', 'selected', 'indeterminate', 'disabled', 'readOnly', 'multiple'];
  for (var index = 0; index < names.length; index++) {
    var name = names[index]!;
    try {
      var value = (node as unknown as Record<string, unknown>)[name];
      if (value !== undefined && value !== null) parts.push(name + '=' + String(value));
    } catch (error) {}
  }
  return parts.join('|');
}

function descendantStateKey(element: Element): string {
  var name = element.localName;
  if (name !== 'form' && name !== 'fieldset') return '';
  var stack: Element[] = [];
  var parts: string[] = [];
  var children = element.childNodes;
  for (var index = children.length - 1; index >= 0; index--) {
    var child = children[index];
    if (child !== undefined && child.nodeType === 1) stack.push(child as Element);
  }
  var count = 0;
  while (stack.length > 0 && count < 128) {
    var current = stack.pop()!;
    count += 1;
    parts.push(elementStateKey(current));
    var nested = current.childNodes;
    for (var at = nested.length - 1; at >= 0; at--) {
      var next = nested[at];
      if (next !== undefined && next.nodeType === 1) stack.push(next as Element);
    }
  }
  return parts.join('|');
}

export function computedCacheKey(element: Element): string {
  var document_ = element.ownerDocument || globalThis.document;
  var dialogState = '';
  if (element.localName === 'dialog' && typeof element.matches === 'function') {
    try {
      dialogState = element.matches(':modal') ? 'modal' : 'dialog';
    } catch (error) {}
  }
  var popoverState = '';
  if (
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('popover') &&
    typeof element.matches === 'function'
  ) {
    try {
      popoverState = element.matches(':popover-open') ? 'open' : 'closed';
    } catch (error) {}
  }
  var focusState = '';
  if (typeof zipHost.__zipFocusGeneration === 'function') {
    try {
      focusState = String(zipHost.__zipFocusGeneration());
    } catch (error) {}
  }
  var directionState = '';
  if (typeof zipHost.__zipDirectionality === 'function') {
    try {
      directionState = zipHost.__zipDirectionality(element) as string;
    } catch (error) {}
  }
  var hoverState = '';
  try {
    var hoverRoot: object = globalThis;
    var hoverTop = (globalThis as unknown as { top?: object }).top;
    if (hoverTop !== null && hoverTop !== undefined && typeof hoverTop === 'object') {
      hoverRoot = hoverTop;
    }
    hoverState = String(windowState(hoverRoot)['hoverGeneration'] || 0);
  } catch (error) {}
  var designMode = '';
  try {
    designMode = String((document_ as unknown as { designMode?: unknown }).designMode || '');
  } catch (error) {}
  var parts: string[] = [
    stylesheetKey(document_),
    textOf(element) as string,
    element.localName || '',
    element.namespaceURI || '',
    dialogState,
    popoverState,
    focusState,
    directionState,
    hoverState,
    designMode,
    metaColorSchemeValue(element),
    elementStateKey(element),
    elementStateKey(element.previousElementSibling),
    elementStateKey(element.nextElementSibling),
    descendantStateKey(element),
    String(nodeKey(element.parentNode)),
    String(nodeKey(element.previousElementSibling)),
    String(nodeKey(element.nextElementSibling)),
    String(
      element.parentNode && element.parentNode.childNodes
        ? element.parentNode.childNodes.length
        : 0,
    ),
    // `:empty` and `:has()` read the children of the element itself, so its
    // own child count and its edge children are part of the key.
    String(element.childNodes ? element.childNodes.length : 0),
    String(nodeKey(element.firstChild)),
    String(nodeKey(element.lastChild)),
  ];
  if (typeof zipHost.__zipSmilCacheKey === 'function') {
    try {
      var smilKey = zipHost.__zipSmilCacheKey(element);
      if (smilKey !== '') parts.push(smilKey as string);
    } catch (error) {}
  }
  if (
    typeof (zipHost as unknown as { __zipAnimationCacheKey?: unknown }).__zipAnimationCacheKey ===
    'function'
  ) {
    try {
      var animationKey = (
        zipHost as unknown as { __zipAnimationCacheKey: (target: Element) => string }
      ).__zipAnimationCacheKey(element);
      if (animationKey !== '') parts.push(animationKey as string);
    } catch (error) {}
  }
  var node: Node | null = element.parentNode;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    parts.push(
      String(nodeKey(node)) +
        ':' +
        ((node as Element).localName || '') +
        ':' +
        attributesKey(node as Element),
    );
    node = node.parentNode;
    depth++;
  }
  return parts.join('\u0002');
}

// Initial and inherited computed values of the writing modes properties when
// the element has no declaration for them.
var FALLBACK_NAMES: Record<string, boolean> = {
  'writing-mode': true,
  'text-orientation': true,
  'unicode-bidi': true,
  'text-combine-upright': true,
};

export function computedFallbackValue(element: Element, name: string): string {
  var canonical = canonicalProperty(name);
  if (canonical !== name && !isShorthand(canonical)) {
    return computedFallbackValue(element, canonical);
  }
  if (isShorthand(canonical)) {
    return shorthandFromValues(canonical, function (longhand: string): string {
      var elementItems = computedItems(element, '');
      var longhandPosition = find(elementItems, longhand);
      if (longhandPosition !== -1) return String(elementItems[longhandPosition]!.value);
      return computedFallbackValue(element, longhand);
    });
  }
  var known =
    FALLBACK_NAMES[name] === true ||
    INITIAL_VALUES[name] !== undefined ||
    SVG_DEFS[name] !== undefined;
  if (!known) return '';
  var def = SVG_DEFS[name];
  var exclusiveInitial = INITIAL_VALUES[name];
  var inherited = isInheritedProperty(name);
  if (inherited || name === 'justify-items') {
    var parent: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (parent !== null && parent !== undefined && parent.nodeType === 11) {
      var host = (parent as ShadowRoot).host;
      if (host !== null && host !== undefined) parent = host;
    }
    if (parent !== null && parent !== undefined && parent.nodeType === 1) {
      var parentItems = computedItems(parent as Element, '');
      var parentPosition = find(parentItems, name);
      var parentValue =
        parentPosition !== -1
          ? parentItems[parentPosition]!.value
          : computedFallbackValue(parent as Element, name);
      if (inherited || parentValue.trim().toLowerCase().startsWith('legacy')) {
        if (parentValue !== '') return parentValue;
      }
    }
  }
  if (exclusiveInitial !== undefined) return exclusiveInitial;
  if (def === undefined) return '';
  return def.initial;
}

export function itemsOf(target: CSSStyleDeclaration): StyleItem[] {
  if (COMPUTED.has(target)) {
    var element = elementOf(target);
    var key = computedCacheKey(element);
    var cached = COMPUTED_ITEMS.get(target);
    if (cached !== undefined && cached.key === key) {
      return cached.items;
    }
    var items = computedItems(element, COMPUTED.get(target));
    COMPUTED_ITEMS.set(target, { key: key, items: items });
    return items;
  }
  var ruleItems = RULE_DECLS.get(target);
  if (ruleItems !== undefined) return ruleItems;
  return parse(textOf(elementOf(target)));
}

export function commit(target: CSSStyleDeclaration, items: StyleItem[]): void {
  // A computed declaration is read-only: a write does nothing.
  if (COMPUTED.has(target)) return;
  var stored = RULE_DECLS.get(target);
  if (stored !== undefined) {
    if (stored !== items) {
      stored.splice(0, stored.length);
      for (var index = 0; index < items.length; index++) stored.push(items[index]!);
    }
    var rule = RULE_DECL_RULES.get(target);
    if (rule !== undefined && typeof zipHost.__zipRuleDeclarationChanged === 'function') {
      zipHost.__zipRuleDeclarationChanged(rule);
    }
    return;
  }
  var element = elementOf(target);
  var serialized = serialize(items);
  (zipHost as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute =
    true;
  try {
    zipHost.__zipAttributeSet(element, 'style', serialized);
  } finally {
    (zipHost as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute =
      false;
  }
  (element as unknown as { __zipCSSOMStyleAttr?: string }).__zipCSSOMStyleAttr = serialized;
}
