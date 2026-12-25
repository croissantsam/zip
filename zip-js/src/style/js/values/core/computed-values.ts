import { host as zipHost } from 'zip:host';
import { CMS_KEYWORDS, COLOR_NAMES, LENGTH_FACTORS, MATHML_NS, S, SVG_DEFS, SVG_NS } from './state';
import type { SvgDef } from './state';
import {
  calcExpression,
  fmtComputedNumber,
  fmtNum,
  lengthFactor,
  normalizeLength,
  numericToken,
} from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import {
  namedColorToRgb,
  normalizeAlpha,
  normalizeColor,
  normalizeDasharray,
  parseRelativeRgbColor,
} from './normalize-color';
import { normalizeSvgSpecified, parseTransformList } from './normalize-svg';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { find, put } from './properties';
import {
  elementHasAnimations,
  inlineItemsFor,
  isMathmlElement,
  mathmlAttribute,
  stylesheetItems,
} from './trees';
import {
  fontShorthandFamily,
  mathDepthFor,
  normalizeMathSize,
  parentElementOf,
  resolveAttrFunction,
} from './mathml';

export function elementRaw(
  element: Element | null | undefined,
  name: string,
  includeAttribute: boolean,
): { raw: string; source: string } | null {
  if (element === null || element === undefined || element.nodeType !== 1) return null;
  if (
    !S.SKIP_ANIMATED_LOOKUP &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    elementHasAnimations(element)
  ) {
    try {
      var animated = zipHost.__zipSvgAnimatedValue(
        element,
        name === 'path-length' ? 'pathLength' : name,
      );
      if (animated !== null && animated !== undefined) {
        return { raw: String(animated), source: 'animation' };
      }
    } catch (error) {}
  }
  var attribute = null;
  if (
    includeAttribute &&
    element.namespaceURI === SVG_NS &&
    typeof element.getAttribute === 'function'
  ) {
    var attributeName = name === 'path-length' ? 'pathLength' : name;
    if (name === 'transform') {
      var localName = String(element.localName || '');
      if (localName === 'pattern') attributeName = 'patternTransform';
      else if (localName === 'linearGradient' || localName === 'radialGradient') {
        attributeName = 'gradientTransform';
      }
    }
    var rawAttribute = element.getAttribute(attributeName);
    if (rawAttribute !== null && rawAttribute !== undefined) {
      attribute = { raw: String(rawAttribute), source: 'attr' };
    }
  }
  var inlineItems = inlineItemsFor(element);
  var inlinePosition = find(inlineItems, name);
  if (inlinePosition !== -1) {
    var inlineValue: string | null = inlineItems[inlinePosition]!.value;
    if (/^attr\(/i.test(inlineValue.trim())) {
      inlineValue = resolveAttrFunction(element, inlineValue);
      if (inlineValue === null) return null;
    }
    return { raw: inlineValue, source: 'inline' };
  }
  var sheetItems = stylesheetItems(element);
  var sheetPosition = find(sheetItems, name);
  if (sheetPosition !== -1) {
    var sheetValue: string | null = sheetItems[sheetPosition]!.value;
    if (/^attr\(/i.test(sheetValue.trim())) {
      sheetValue = resolveAttrFunction(element, sheetValue);
      if (sheetValue === null) return null;
    }
    return { raw: sheetValue, source: 'sheet' };
  }
  return attribute;
}

var META_COLOR_SCHEME = new WeakMap<object, { revision: number; value: string }>();

export function metaColorSchemeValue(element: Element): string {
  var document_ = element && element.ownerDocument ? element.ownerDocument : globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  )
    return 'light';
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = revision !== -1 ? META_COLOR_SCHEME.get(document_ as object) : undefined;
  if (cached !== undefined && cached.revision === revision) return cached.value;
  var value = readMetaColorScheme(document_);
  if (revision !== -1)
    META_COLOR_SCHEME.set(document_ as object, { revision: revision, value: value });
  return value;
}

function readMetaColorScheme(document_: Document): string {
  var metas: NodeListOf<Element>;
  try {
    metas = document_.querySelectorAll('meta');
  } catch (error) {
    return 'light';
  }
  for (var index = 0; index < metas.length; index++) {
    var meta = metas[index];
    if (meta === null || meta === undefined || meta.nodeType !== 1) continue;
    if (meta.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    var name = meta.getAttribute('name');
    if (name === null || name === undefined) continue;
    if (String(name).trim().toLowerCase() !== 'color-scheme') continue;
    var content = meta.getAttribute('content');
    if (content === null || content === undefined) continue;
    var tokens = String(content)
      .trim()
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    var valid = tokens.length > 0;
    var hasLight = false;
    var hasDark = false;
    for (var at = 0; at < tokens.length; at++) {
      var token = tokens[at];
      if (token === 'light') hasLight = true;
      else if (token === 'dark') hasDark = true;
      else if (token !== 'only' && token !== 'normal') {
        valid = false;
        break;
      }
    }
    if (!valid || (!hasLight && !hasDark && tokens.indexOf('normal') === -1)) continue;
    return hasDark && !hasLight ? 'dark' : 'light';
  }
  return 'light';
}

export function colorSchemeOf(element: Element): string {
  var node: Node | null = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    var found = elementRaw(node as Element, 'color-scheme', false);
    if (found !== null) {
      var lower = String(found.raw).trim().toLowerCase();
      if (lower === 'normal') return metaColorSchemeValue(node as Element);
      if (lower.indexOf('dark') !== -1 && lower.indexOf('light') === -1) return 'dark';
      if (lower.indexOf('light') !== -1) return 'light';
    }
    node = node.parentNode;
  }
  return metaColorSchemeValue(element);
}

export function canvasTextColor(element: Element): string {
  return colorSchemeOf(element) === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
}

export function canvasColor(element: Element): string {
  return colorSchemeOf(element) === 'dark' ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';
}

export function computedColorOf(element: Element | null | undefined, depth: number): string {
  if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
    return 'rgb(0, 0, 0)';
  }
  var found = elementRaw(element, 'color', true);
  if (found !== null) {
    var lower = String(found.raw).trim().toLowerCase();
    if (lower === 'canvastext') return canvasTextColor(element);
    if (lower === 'initial') return 'rgb(0, 0, 0)';
    if (
      lower === 'inherit' ||
      lower === 'unset' ||
      lower === 'revert' ||
      lower === 'currentcolor'
    ) {
      return computedColorOf(element.parentNode as Element | null, depth + 1);
    }
    if (/\bfrom\b/i.test(String(found.raw))) {
      var inlineRelative = parseRelativeRgbColor(String(found.raw));
      if (inlineRelative !== null) return inlineRelative;
    }
    if (
      typeof zipHost.__zipParseColorValue === 'function' &&
      typeof zipHost.__zipSerializeCssColor === 'function' &&
      /\bfrom\b/i.test(String(found.raw))
    ) {
      var relative = zipHost.__zipParseColorValue(String(found.raw), element);
      if (relative !== null) {
        return zipHost.__zipSerializeCssColor(relative, true) as string;
      }
    }
    var normalized = normalizeColor(found.raw);
    if (normalized !== null && normalized !== 'currentcolor' && CMS_KEYWORDS[normalized] !== true) {
      var named = namedColorToRgb(normalized);
      if (named !== null) return named;
      return normalized;
    }
  }
  if (element.namespaceURI === MATHML_NS) {
    var mathcolor = mathmlAttribute(element, 'mathcolor');
    if (mathcolor !== null && mathcolor !== '') {
      var mathNormalized = normalizeColor(mathcolor);
      if (
        mathNormalized !== null &&
        mathNormalized !== 'currentcolor' &&
        CMS_KEYWORDS[mathNormalized] !== true
      ) {
        var mathNamed = namedColorToRgb(mathNormalized);
        if (mathNamed !== null) return mathNamed;
        return mathNormalized;
      }
    }
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'hr') {
    return 'gray';
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'dialog') {
    return canvasTextColor(element);
  }
  var parentColorNode = element.parentNode;
  if (parentColorNode === null || parentColorNode === undefined || parentColorNode.nodeType !== 1) {
    return canvasTextColor(element);
  }
  return computedColorOf(parentColorNode as Element, depth + 1);
}

export function fontSizeValue(
  raw: unknown,
  parentSize: number,
  lineHeight?: number,
  rootLineHeight?: number,
): number | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'inherit' || lower === 'unset') return parentSize;
  if (lower === 'initial') return 16;
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (unit === '' || unit === 'px') return number;
  if (unit === '%') return (parentSize * number) / 100;
  if (unit === 'em') return parentSize * number;
  if (unit === 'rem') return 16 * number;
  if (unit === 'ex' || unit === 'ch') return parentSize * number * 0.5;
  if (unit === 'lh') return (lineHeight ?? parentSize * 1.2) * number;
  if (unit === 'rlh') return (rootLineHeight ?? 16 * 1.2) * number;
  var factor = LENGTH_FACTORS[unit];
  if (factor !== undefined) return number * factor;
  return null;
}

// The computed line-height in CSS pixels, or `null` when the value is
// `normal` or invalid. `lh` reads `lineHeight`, the inherited line height.
export function lineHeightPx(
  raw: unknown,
  fontSize: number,
  lineHeight: number,
  rootLineHeight: number,
): number | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === '' || lower === 'normal') return null;
  if (/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lower)) {
    return Number(lower) * fontSize;
  }
  if (lower.charAt(lower.length - 1) === '%') {
    var percent = Number(lower.slice(0, -1));
    return isFinite(percent) ? (percent * fontSize) / 100 : null;
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (unit === '' || unit === 'px') return number;
  var factor = lengthFactor(unit, {
    fontSize: fontSize,
    rootFontSize: 16,
    lineHeight: lineHeight,
    rootLineHeight: rootLineHeight,
  });
  if (factor === null) return null;
  return number * factor;
}

export function computedFontSizeFor(element: Element): number {
  var chain: Element[] = [];
  var node: Node | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    chain.push(node as Element);
    node = node.parentNode;
    depth++;
  }
  var size = 16;
  var currentLine = 16 * 1.2;
  var rootLine = 16 * 1.2;
  for (var index = chain.length - 1; index >= 0; index--) {
    var current = chain[index];
    var parentLine = currentLine;
    var found = elementRaw(current, 'font-size', current!.namespaceURI === SVG_NS);
    var rawSize = found === null ? null : found.raw;
    if (rawSize === null) {
      var shorthandFound = elementRaw(current, 'font', current!.namespaceURI === SVG_NS);
      if (shorthandFound !== null) {
        var shorthandText = String(shorthandFound.raw).trim();
        var sizeMatch = /(?:^|\s)([0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s|\/|$)/i.exec(
          shorthandText,
        );
        if (sizeMatch !== null) rawSize = sizeMatch[1]!;
      }
    }
    var mathmlNode = current!.namespaceURI === MATHML_NS;
    if (rawSize === null && mathmlNode) {
      var mathsize = mathmlAttribute(current, 'mathsize');
      if (mathsize !== null && mathsize !== '') {
        rawSize = normalizeMathSize(mathsize);
      }
    }
    var value = rawSize === null ? null : fontSizeValue(rawSize, size, parentLine, rootLine);
    if (value !== null && value >= 0) size = value;
    if (rawSize === null && mathmlNode) {
      var nodeDepth = mathDepthFor(current!);
      var parentDepth = isMathmlElement(current!.parentNode as Element)
        ? mathDepthFor(current!.parentNode as Element)
        : 0;
      var depthDelta = nodeDepth - parentDepth;
      if (depthDelta !== 0) size = size * Math.pow(0.71, depthDelta);
    }
    var lineFound = elementRaw(current, 'line-height', current!.namespaceURI === SVG_NS);
    var ownLine =
      lineFound === null ? null : lineHeightPx(lineFound.raw, size, parentLine, rootLine);
    currentLine = ownLine === null ? size * 1.2 : ownLine;
    if (index === chain.length - 1) rootLine = currentLine;
  }
  return size;
}

export function computedMathLength(
  raw: unknown,
  fontSize: number,
  allowNormal: boolean,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'normal') return allowNormal ? 'normal' : null;
  if (lower === 'inherit' || lower === 'unset') return null;
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var factor = 1;
  if (unit === '' || unit === 'px') factor = 1;
  else if (unit === 'em') factor = fontSize;
  else if (unit === 'rem') factor = 16;
  else if (unit === '%') factor = fontSize / 100;
  else if (LENGTH_FACTORS[unit] !== undefined) factor = LENGTH_FACTORS[unit]!;
  else return null;
  return fmtNum(number * factor) + 'px';
}

export function mathRootProperty(name: string, raw: unknown, fontSize: number): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (name === 'font-family') return text === '' ? null : text;
  if (name === 'direction') return lower === 'rtl' ? 'rtl' : 'ltr';
  if (name === 'writing-mode') return 'horizontal-tb';
  if (name === 'font-style') {
    if (lower === 'italic' || lower === 'oblique' || lower === 'normal') return lower;
    return 'normal';
  }
  if (name === 'font-weight') {
    if (lower === 'bold') return '700';
    if (lower === 'normal') return '400';
    if (/^[1-9][0-9]{0,2}$/.test(lower)) return lower;
    return '400';
  }
  if (name === 'line-height') {
    if (lower === 'normal') return 'normal';
    if (/^[0-9]*\.?[0-9]+$/.test(lower)) {
      return fmtNum(Number(lower) * fontSize) + 'px';
    }
    return computedMathLength(text, fontSize, false);
  }
  return computedMathLength(text, fontSize, name === 'letter-spacing' || name === 'word-spacing');
}

export function mathRootDefaults(items: StyleItem[], fontSize: number): void {
  if (find(items, 'font-family') === -1) {
    var shorthandPosition = find(items, 'font');
    if (shorthandPosition !== -1) {
      var shorthandFamily = fontShorthandFamily(String(items[shorthandPosition]!.value));
      if (shorthandFamily !== '') put(items, 'font-family', shorthandFamily, false);
    }
  }
  var defaults: Record<string, string> = {
    direction: 'ltr',
    'writing-mode': 'horizontal-tb',
    'font-family': 'math',
    'text-indent': '0px',
    'letter-spacing': 'normal',
    'line-height': 'normal',
    'word-spacing': '0px',
    'font-style': 'normal',
    'font-weight': '400',
  };
  var names = Object.keys(defaults);
  for (var index = 0; index < names.length; index++) {
    var name = names[index];
    var value = defaults[name!];
    var position = find(items, name!);
    if (position !== -1) {
      var computed = mathRootProperty(name!, items[position]!.value, fontSize);
      if (computed !== null) value = computed;
      put(items, name!, value!, items[position]!.important);
    } else {
      put(items, name!, value!, false);
    }
  }
}

export function svgViewportSize(element: Element): { width: number; height: number } {
  var node: Node | null = element;
  var svg: Element | null = null;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    if ((node as Element).namespaceURI === SVG_NS && (node as Element).localName === 'svg') {
      svg = node as Element;
      break;
    }
    node = node.parentNode;
    depth++;
  }
  if (svg === null) {
    return { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 };
  }
  function dimension(name: string, fallback: number): number {
    if (svg === null || typeof svg.getAttribute !== 'function') return fallback;
    var raw = svg.getAttribute(name);
    if (raw === null || raw === undefined) return fallback;
    var match = numericToken(String(raw).trim());
    if (match === null) return fallback;
    var number = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    if (unit === '' || unit === 'px') return number > 0 ? number : fallback;
    if (unit === '%') {
      var extent = name === 'width' ? globalThis.innerWidth || 1024 : globalThis.innerHeight || 768;
      return number > 0 ? (number * extent) / 100 : fallback;
    }
    var factor = lengthFactor(unit, { fontSize: 16 });
    if (factor === null) return fallback;
    return number > 0 ? number * factor : fallback;
  }
  return { width: dimension('width', 300), height: dimension('height', 150) };
}

export function sizingResolved(element: Element, name: string): boolean {
  if (name !== 'width' && name !== 'height') return false;
  var local = String(element.localName || '');
  return local === 'rect' || local === 'image' || local === 'foreignObject';
}

export var SVG_NON_RENDERED: Record<string, boolean> = {
  defs: true,
  title: true,
  desc: true,
  metadata: true,
  symbol: true,
  marker: true,
  clipPath: true,
  mask: true,
  linearGradient: true,
  radialGradient: true,
  pattern: true,
  script: true,
  style: true,
  filter: true,
};

export function inNonRenderedSvg(element: Element): boolean {
  var node: Node | null = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    if (
      (node as Element).namespaceURI === SVG_NS &&
      SVG_NON_RENDERED[String((node as Element).localName || '')] === true
    )
      return true;
    node = node.parentNode;
  }
  return false;
}

export function sizingDefFor(element: Element, name: string): SvgDef {
  if (name === 'width' || name === 'height') {
    if (sizingResolved(element, name)) return SVG_DEFS[name]!;
    return {
      kind: 'length',
      allowAuto: true,
      resolvePercent: false,
      initial: 'auto',
      axis: name === 'height' ? 'height' : 'width',
    };
  }
  return SVG_DEFS[name]!;
}

export function specifiedSvgValue(element: Element, name: string, depth: number): string {
  var def = sizingDefFor(element, name);
  if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
    return def.initial;
  }
  var includeAttribute = true;
  var localName = String(element.localName || '');
  if ((name === 'width' || name === 'height') && !sizingResolved(element, name)) {
    includeAttribute = false;
  }
  if (name === 'cx' || name === 'cy') {
    includeAttribute = localName === 'circle' || localName === 'ellipse';
  } else if (name === 'r') {
    includeAttribute = localName === 'circle';
  } else if (name === 'rx' || name === 'ry') {
    includeAttribute = localName === 'ellipse' || localName === 'rect';
  } else if (name === 'd') {
    includeAttribute = localName === 'path';
  } else if (name === 'x' || name === 'y' || name === 'width' || name === 'height') {
    includeAttribute =
      localName === 'rect' ||
      localName === 'image' ||
      localName === 'foreignObject' ||
      localName === 'use';
  } else if (name === 'fill') {
    includeAttribute =
      localName !== 'animate' &&
      localName !== 'animateMotion' &&
      localName !== 'animateTransform' &&
      localName !== 'set';
  }
  var found = elementRaw(element, name, includeAttribute);
  if (found === null && name === 'font-family') {
    var fontNode: Element | null = element;
    while (fontNode !== null && fontNode !== undefined && fontNode.nodeType === 1) {
      var fontFound = elementRaw(fontNode, 'font', fontNode.namespaceURI === SVG_NS);
      if (fontFound !== null) {
        var fontText = String(fontFound.raw).trim();
        var familyMatch =
          /(?:^|\s)(?:[0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s*\/\s*[^\s]+)?\s+([\s\S]+)$/i.exec(
            fontText,
          );
        if (familyMatch !== null) return familyMatch[1]!.trim();
      }
      fontNode = parentElementOf(fontNode);
    }
  }
  if (
    found === null &&
    name === 'cursor' &&
    (localName === 'a' || localName === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  ) {
    return 'pointer';
  }
  if (found !== null) {
    var text = String(found.raw).trim();
    var lower = text.toLowerCase();
    if (lower === 'inherit') {
      var inheritParent = parentElementOf(element);
      return inheritParent === null
        ? def.initial
        : specifiedSvgValue(inheritParent, name, depth + 1);
    }
    if (lower === 'initial' || lower === 'revert') return def.initial;
    if (lower === 'unset') {
      if (!def.inherited) return def.initial;
      var unsetParent = parentElementOf(element);
      return unsetParent === null ? def.initial : specifiedSvgValue(unsetParent, name, depth + 1);
    }
    var mode =
      found.source === 'attr' || (found.source === 'animation' && (def.kind === 'd' || def.geom))
        ? 'attribute'
        : 'specified';
    var normalized;
    if (name === 'width' || name === 'height') {
      if (/^(?:calc|min|max|clamp)\(/i.test(text) && text.charAt(text.length - 1) === ')') {
        var sizeKind = mathValueKind(text);
        normalized =
          sizeKind === 'length' || sizeKind === 'percentage' || sizeKind === 'mixed'
            ? canonicalMathValue(text)
            : null;
      } else {
        normalized = normalizeLength(def, text, mode, { fontSize: 16 });
      }
    } else if (name === 'filter' && /^[a-z-]+\(/i.test(text)) {
      normalized = text;
    } else {
      if (name === 'path-length' && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
        text += 'px';
      }
      normalized = normalizeSvgSpecified(name, text, mode);
    }
    if (normalized !== null) return normalized;
  }
  if (def.inherited) {
    var inheritedParent = parentElementOf(element);
    if (inheritedParent !== null) {
      return specifiedSvgValue(inheritedParent, name, depth + 1);
    }
  }
  return def.initial;
}

export function absolutizeCssUrls(value: string, element: Element): string {
  if (typeof value !== 'string' || value.toLowerCase().indexOf('url(') === -1) return value;
  var base = '';
  try {
    var document_ = element.ownerDocument || globalThis.document;
    base =
      document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI
        : globalThis.location
          ? globalThis.location.href
          : '';
  } catch (error) {
    base = '';
  }
  if (base === '' || typeof globalThis.URL !== 'function') return value;
  return value.replace(
    /url\(\s*([\"']?)([^\"')]*)\1\s*\)/gi,
    function (whole: string, quote: string, href: string): string {
      if (href === '' || href.charAt(0) === '#') return whole;
      try {
        return 'url(\"' + new globalThis.URL(href, base).href + '\")';
      } catch (error) {
        return whole;
      }
    },
  );
}

export function absolutizeUrlValue(value: string, element: Element): string {
  if (typeof value !== 'string' || value.indexOf('url(') !== 0) return value;
  var match = /^url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(value);
  if (match === null) return value;
  var href = match[2];
  if (href === '') return value;
  try {
    var document_ = element.ownerDocument || globalThis.document;
    var base =
      document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI
        : globalThis.location
          ? globalThis.location.href
          : '';
    if (base !== '' && typeof globalThis.URL === 'function') {
      var resolved = new globalThis.URL(href!, base).href;
      return 'url("' + resolved + '")' + value.slice(match[0].length);
    }
  } catch (error) {}
  return value;
}

export function computedSvgValue(
  name: string,
  specified: string,
  element: Element,
  ctx: {
    resolvePercent?: boolean;
    fontSize?: number;
    rootFontSize?: number;
    viewport?: { width: number; height: number };
  },
  colorValue: string,
): string {
  if (name === 'baseline-source') return 'auto';
  if (name === 'scale') {
    var scaleText = specified.trim();
    if (scaleText.toLowerCase() !== 'none') {
      var computedScale = evaluateMathNumberText(
        scaleText,
        {
          fontSize: ctx.fontSize ?? 16,
          rootFontSize: ctx.rootFontSize,
          viewport: ctx.viewport,
          resolvePercent: ctx.resolvePercent,
        },
        element,
        true,
      );
      if (computedScale !== null && !isFinite(computedScale)) {
        return fmtComputedNumber(computedScale);
      }
    }
    return specified;
  }
  var def = sizingDefFor(element, name);
  if (def.kind === 'transform') {
    return parseTransformList(specified, 'computed') || 'none';
  }
  if (def.kind === 'd') {
    if (specified === 'none' || specified === '') return 'none';
    var pathText = specified;
    var wrapped = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(specified);
    if (wrapped !== null) pathText = wrapped[1]!;
    var formatted =
      typeof zipHost.__zipSvgPathAbsoluteString === 'function'
        ? (zipHost.__zipSvgPathAbsoluteString(pathText) as string | null)
        : null;
    if (formatted === null || formatted === undefined || formatted === '') return 'none';
    return 'path("' + formatted.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
  }
  if (def.kind === 'length') {
    if (sizingResolved(element, name) && inNonRenderedSvg(element)) return 'auto';
    if (specified === 'auto' && sizingResolved(element, name)) {
      return ctx.resolvePercent ? '0px' : 'auto';
    }
    if (/^(?:calc|min|max|clamp)\(/i.test(specified)) {
      var computedLength = evaluateLengthText(
        specified,
        {
          fontSize: ctx.fontSize ?? 16,
          rootFontSize: ctx.rootFontSize,
          viewport: ctx.viewport,
          resolvePercent: ctx.resolvePercent,
        },
        element,
      );
      if (computedLength !== null && !isFinite(computedLength)) {
        return fmtComputedNumber(computedLength) + 'px';
      }
    }
    return normalizeLength(def, specified, 'computed', ctx) as string;
  }
  if (def.kind === 'alpha') {
    var alphaText = specified.trim();
    if (
      /^(?:calc|abs|sign|round|mod|rem|min|max|clamp|exp|log|pow|sqrt|hypot|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
        alphaText,
      ) &&
      alphaText.charAt(alphaText.length - 1) === ')'
    ) {
      var alphaMath = evaluateMathNumberText(
        alphaText,
        {
          fontSize: ctx.fontSize ?? 16,
          rootFontSize: ctx.rootFontSize,
          viewport: ctx.viewport,
          resolvePercent: ctx.resolvePercent,
        },
        null,
        true,
      );
      if (alphaMath !== null) {
        if (isNaN(alphaMath)) return '0';
        return fmtNum(Math.min(1, Math.max(0, alphaMath)));
      }
      var alphaCalc = calcExpression(alphaText.slice(5, -1), true, {
        fontSize: ctx.fontSize ?? 16,
        rootFontSize: ctx.rootFontSize,
        viewport: ctx.viewport,
        resolvePercent: ctx.resolvePercent,
      });
      var alphaNumber: number | null = null;
      if (alphaCalc !== null) {
        if (!alphaCalc.length) alphaNumber = alphaCalc.num!;
        else if (alphaCalc.px === 0 && alphaCalc.pct !== 0) alphaNumber = alphaCalc.pct! / 100;
      }
      if (alphaNumber !== null && isFinite(alphaNumber)) {
        return fmtNum(Math.min(1, Math.max(0, alphaNumber)));
      }
    }
    return normalizeAlpha(specified, 'computed') as string;
  }
  if (def.kind === 'spacing') {
    return normalizeSvgSpecified(name, specified, 'computed') as string;
  }
  if (def.kind === 'dasharray') return normalizeDasharray(specified, 'computed', ctx) as string;
  if (def.kind === 'paint') {
    var paint = specified === 'currentcolor' ? colorValue : specified;
    if (COLOR_NAMES[paint] !== undefined) return COLOR_NAMES[paint]!;
    return absolutizeUrlValue(paint, element);
  }
  if (def.kind === 'color') {
    if (specified === 'currentcolor') return colorValue;
    if (specified === 'transparent') return 'rgba(0, 0, 0, 0)';
    if (COLOR_NAMES[specified] !== undefined) return COLOR_NAMES[specified];
    return specified;
  }
  if (def.kind === 'marker') return absolutizeUrlValue(specified, element);
  return specified;
}

export function computedBackgroundColor(raw: string): string | null {
  var normalized = normalizeColor(raw);
  if (normalized === null) return null;
  var named = namedColorToRgb(normalized);
  if (named !== null) return named;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  return normalized;
}

export function backgroundShorthandImage(raw: unknown): string {
  var text = String(raw);
  var depth = 0;
  var head = text;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      head = text.slice(0, i);
      break;
    }
  }
  var match = /url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(head);
  if (match !== null) return match[0];
  if (/gradient\s*\(/i.test(head)) {
    var gradient = /([a-z-]*gradient\s*\([^)]*\))/i.exec(head);
    if (gradient !== null) return gradient[1]!;
  }
  return 'none';
}

export interface StyleItem {
  name: string;
  value: string;
  important: boolean;
}

// The color of a `background` shorthand value, or null when it has none.
