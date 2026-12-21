// Text layout and image intrinsic sizes for the SVG geometry module.
(function () {
  'use strict';

  interface SvgGeometryApi {
    SVG_NS: string;
    XLINK_NS: string;
    parseNumberText: (text: string | null | undefined, basis?: number) => number | null;
    presentation: (element: unknown, name: string, ...rest: unknown[]) => string | null | undefined;
    unionTwo: (...args: unknown[]) => unknown;
    attributeText?: (element: unknown, name: string) => string | null;
    shapeGeometry?: (element: unknown) => SvgGeometry | null;
    elementTransform?: (element: unknown) => unknown;
    parseCssTransform?: (text: string, box: unknown) => unknown;
    transformGeometry?: (geometry: SvgGeometry, matrix: unknown) => SvgGeometry;
    geometryTotal?: (geometry: unknown) => number;
    segmentLength?: (segment: unknown) => number;
    segmentRangeLength?: (segment: unknown, from: number, to: number) => number;
    segmentAt?: (segment: unknown, t: number) => SvgPoint | null;
  }
  interface SvgPoint { x: number; y: number; }
  interface PositionState { x: number; y: number; }
  interface TextContext { font: SvgFont; writingMode: string; direction: string; orientation: string; }
  interface SvgSegment { type?: string; x0: number; y0: number; x1: number; y1: number; }
  interface SvgSubpath { points?: SvgPoint[]; segments?: SvgSegment[]; }
  interface FontSnapshot { signature: string; snapshot: Record<string, unknown> | null; }
  interface ComputedDecl { getPropertyValue(name: string): string | null | undefined; }
  interface BoxRect { x: number; y: number; width: number; height: number; }
  interface TextCluster {
    start: number; end: number; advance: number;
    x?: number | undefined; y?: number | undefined; endX?: number | undefined; endY?: number | undefined;
    rotation?: number | undefined; orientationRotation?: number | undefined;
    character?: string | undefined; spacing?: number | undefined;
    element?: Element | undefined; font?: SvgFont | undefined;
    writingMode?: string | undefined; direction?: string | undefined; orientation?: string | undefined;
    run?: TextRun | undefined; box?: BoxRect | undefined;
    visualStart?: number | undefined; visualEnd?: number | undefined; visualLeft?: number | undefined;
    char?: string | undefined; length?: number | undefined;
  }
  interface TextChar { char: string; x: number; y: number; endX: number; endY: number; rotation: number; advance: number; length: number; box: BoxRect; run: TextRun; }
  interface TextRun { node: Node; text: string; element: Element; font: SvgFont; chars: TextChar[]; onPath: boolean; }
  interface PathContext { geometry: SvgGeometry | null; total: number; distance: number; advance: number; glyphAdvance?: number | undefined; advances?: number[] | undefined; gap?: number | undefined; }
  interface HtmlLayoutCache { signature: string; layout: { width: number; height: number; font: SvgFont; cells: Array<{ left: number; width: number } | undefined> }; }
  interface TextLayout { root: Element; runs: TextRun[]; }
  interface TextLayoutCache { signature: string; layout: TextLayout; }
  interface LayoutCounter { index: number; }
  interface FontContext { font: SvgFont; }
  interface SvgGeometry {
    point?: SvgPoint | null | undefined;
    subpaths?: SvgSubpath[] | undefined;
    declaredPathLength?: number | undefined;
  }
  interface SvgLatoMetrics {
    advance(character: string): number;
    ligature(piece: string): number | undefined;
    kerning(left: string, right: string): number;
  }
  var API = globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
  var SVG_NS = API.SVG_NS;
  var XLINK_NS = API.XLINK_NS;
  var parseNumberText = API.parseNumberText;
  var styleValue = API.presentation;
  var unionBox = API.unionTwo;
  var BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var LATO = (globalThis.__zipSvgLatoMetrics as unknown as SvgLatoMetrics | undefined) || null;

  function firstNumberList(text: string | null | undefined, basis: number | undefined, fontSize: number) {
    if (text === null || text === undefined) return null;
    var parts = String(text).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
    if (parts.length === 0 || parts[0] === '') return null;
    var emMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(parts[0]!);
    if (emMatch !== null && Number.isFinite(fontSize)) {
      return Number(emMatch[1]) * fontSize;
    }
    return parseNumberText(parts[0]!, basis);
  }
  var SNAPSHOT_CACHE: WeakMap<Element, FontSnapshot> = new WeakMap();
  var STYLE_ATTRIBUTES = ['class', 'style', 'dir', 'direction', 'open', 'popover',
    'inert', 'hidden', 'closedby', 'disabled', 'checked', 'selected',
    'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-opacity', 'stroke-width',
    'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray',
    'stroke-dashoffset', 'opacity', 'visibility', 'display', 'pointer-events',
    'color', 'paint-order', 'clip-path', 'clip-rule', 'mask', 'filter',
    'marker-start', 'marker-mid', 'marker-end', 'transform', 'd', 'points',
    'x', 'y', 'x1', 'y1', 'x2', 'y2', 'dx', 'dy', 'width', 'height', 'rx', 'ry',
    'cx', 'cy', 'r', 'viewBox', 'preserveAspectRatio', 'font', 'font-family',
    'font-size', 'font-weight', 'font-style', 'font-size-adjust', 'text-anchor',
    'dominant-baseline', 'writing-mode', 'letter-spacing', 'word-spacing',
    'text-decoration', 'textLength', 'lengthAdjust', 'startOffset', 'path', 'href'];
  function styleCacheSignature(element: Element) {
    var parts: string[] = [];
    var node = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
      if (typeof node.getAttribute === 'function') {
        for (var a = 0; a < STYLE_ATTRIBUTES.length; a++) {
          var name = STYLE_ATTRIBUTES[a]!;
          var value = node.getAttribute(name);
          if (value !== null && value !== undefined) parts.push(name + '=' + value);
        }
        if (node.localName === 'dialog' && typeof node.matches === 'function') {
          try { parts.push('modal=' + (node.matches(':modal') ? '1' : '0')); } catch (error) {}
        }
        if (typeof node.matches === 'function') {
          try { parts.push('popoveropen=' + (node.matches(':popover-open') ? '1' : '0')); } catch (error) {}
        }
      }
      node = node.parentNode as Element;
      depth++;
    }
    return parts.join('\u0001');
  }
  function styleSnapshot(element: Element) {
    if (typeof globalThis.__zipComputedSnapshot !== 'function') return null;
    var signature = styleCacheSignature(element);
    var cached = SNAPSHOT_CACHE.get(element) as FontSnapshot | undefined;
    if (cached !== undefined && cached.signature === signature) return cached.snapshot;
    var snapshot = (globalThis.__zipComputedSnapshot as unknown as (el: Element) => Record<string, unknown> | null)(element);
    SNAPSHOT_CACHE.set(element, {signature: signature, snapshot: snapshot});
    return snapshot;
  }
  (globalThis as unknown as { __zipSvgStyleSnapshot: unknown }).__zipSvgStyleSnapshot = styleSnapshot;
  function computedStyleValue(element: Element, name: string): string | null {
    var hitStyles = globalThis.__zipSvgHitStyles;
    if (hitStyles instanceof Map) {
      var snapshot = hitStyles.get(element) as Record<string, unknown> | null | undefined;
      if (snapshot === undefined) {
        snapshot = styleSnapshot(element);
        if (snapshot !== null) hitStyles.set(element, snapshot);
      }
      if (snapshot !== null && snapshot !== undefined) {
        var snapValue = snapshot[name];
        if (snapValue === undefined || snapValue === null) return null;
        var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
        return snapText === '' ? null : snapText;
      }
    }
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    var getter = view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle : globalThis.getComputedStyle;
    if (typeof getter !== 'function') return null;
    try {
      var declaration = getter(element);
      if (!declaration || typeof declaration.getPropertyValue !== 'function') return null;
      var value = declaration.getPropertyValue(name);
      if (value === null || value === undefined) return null;
      var text = String(value).replace(/^\s+|\s+$/g, '');
      return text === '' ? null : text;
    } catch (error) {
      return null;
    }
  }
  function parseFontShorthand(text: string) {
    var tokens = String(text).replace(/^\s+|\s+$/g, '').split(/\s+/);
    var size: string | null = null;
    var family: string | null = null;
    for (var index = 0; index < tokens.length; index++) {
      var token = tokens[index]!;
      if (/^[0-9.]+(px|pt|pc|cm|mm|in|em|rem|%)$/i.test(token)) {
        size = token;
        family = tokens.slice(index + 1).join(' ');
        break;
      }
    }
    return {size: size, family: family === '' ? null : family};
  }

  function spacingValue(element: Element, name: string, fontSize: number, inherited: number | undefined): number | undefined {
    var text = computedStyleValue(element, name) || styleValue(element, name);
    if (text === null || text === undefined) return inherited;
    text = String(text).trim().toLowerCase();
    if (text === '') return inherited;
    if (text === 'normal') return 0;
    var value = parseNumberText(text, fontSize);
    return value === null ? inherited : value;
  }
  interface SvgFont {
    size: number;
    ahem: boolean;
    lato?: boolean | undefined;
    family?: string | undefined;
    ligatures?: boolean | undefined;
    kerning?: boolean | undefined;
    letterSpacing?: number | undefined;
    wordSpacing?: number | undefined;
    advance?: number | undefined;
  }
  function fontOf(element: Element, inherited: SvgFont | null | undefined): SvgFont {
    var font: SvgFont = {size: inherited && inherited.size !== undefined ? inherited.size : 16,
      ahem: inherited ? inherited.ahem === true : false,
      lato: inherited ? inherited.lato === true : false,
      family: inherited ? inherited.family : undefined,
      ligatures: inherited ? inherited.ligatures !== false : true,
      kerning: inherited ? inherited.kerning !== false : true,
      letterSpacing: inherited && inherited.letterSpacing !== undefined
        ? inherited.letterSpacing : 0,
      wordSpacing: inherited && inherited.wordSpacing !== undefined
        ? inherited.wordSpacing : 0};
    var ligatureText = computedStyleValue(element, 'font-variant-ligatures') ||
      styleValue(element, 'font-variant-ligatures');
    if (ligatureText !== null && ligatureText !== undefined) {
      var ligatureLower = String(ligatureText).trim().toLowerCase();
      if (ligatureLower === 'none') font.ligatures = false;
      else if (ligatureLower !== '') font.ligatures = true;
    }
    var kerningText = computedStyleValue(element, 'font-kerning') ||
      styleValue(element, 'font-kerning');
    if (kerningText !== null && kerningText !== undefined) {
      var kerningLower = String(kerningText).trim().toLowerCase();
      if (kerningLower === 'none') font.kerning = false;
      else if (kerningLower === 'normal' || kerningLower === 'auto') font.kerning = true;
    }
    var sizeText: string | null | undefined = computedStyleValue(element, 'font-size') || styleValue(element, 'font-size');
    var family: string | null | undefined = computedStyleValue(element, 'font-family') || styleValue(element, 'font-family');
    if (sizeText === null || family === null) {
      var shorthand = computedStyleValue(element, 'font') || styleValue(element, 'font');
      if (shorthand !== null) {
        var parsedFont = parseFontShorthand(shorthand as string);
        if (sizeText === null) sizeText = parsedFont.size;
        if (family === null) family = parsedFont.family;
      }
    }
    if (sizeText !== null && String(sizeText).trim() !== '') {
      var trimmed = String(sizeText).trim();
      var value: number | null;
      if (trimmed.slice(-1) === '%') {
        value = parseNumberText(trimmed, font.size);
      } else {
        value = parseNumberText(trimmed);
      }
      if (value !== null && value >= 0) font.size = value;
    }
    var adjustText = computedStyleValue(element, 'font-size-adjust') ||
      styleValue(element, 'font-size-adjust');
    if (adjustText !== null && adjustText !== undefined) {
      var adjustNumber = Number(String(adjustText).trim());
      if (Number.isFinite(adjustNumber) && adjustNumber === 0) font.size = 0;
    }
    if (family !== null && String(family).trim() !== '') {
      font.family = String(family);
    }
    if (font.family !== undefined) {
      font.ahem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(font.family);
      font.lato = /(^|[\s,"'])lato(?=[,\s"']|$)/i.test(font.family);
    }
    font.letterSpacing = spacingValue(element, 'letter-spacing', font.size, font.letterSpacing);
    font.wordSpacing = spacingValue(element, 'word-spacing', font.size, font.wordSpacing);
    font.advance = font.ahem ? font.size : font.size * 0.6;
    return font;
  }
  function inheritedFont(element: Element): SvgFont {
    var chain: Element[] = [];
    var node: Element | null | undefined = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      chain.push(node);
      if (node.localName === 'text') break;
      node = node.parentNode as Element;
    }
    var font: SvgFont = {size: 16, ahem: false, advance: 9.6};
    for (var index = chain.length - 1; index >= 0; index--) {
      font = fontOf(chain[index]!, font);
    }
    return font;
  }

  function attributeValue(element: Element, name: string): string | null | undefined {
    if (typeof API.attributeText === 'function') return API.attributeText(element, name);
    return element.getAttribute(name);
  }
  function applyPosition(element: Element, state: PositionState, fontSize: number) {
    var x = firstNumberList(attributeValue(element, 'x'), undefined, fontSize);
    var y = firstNumberList(attributeValue(element, 'y'), undefined, fontSize);
    var dx = firstNumberList(attributeValue(element, 'dx'), undefined, fontSize);
    var dy = firstNumberList(attributeValue(element, 'dy'), undefined, fontSize);
    if (x !== null) state.x = x;
    if (y !== null) state.y = y;
    if (dx !== null) state.x += dx;
    if (dy !== null) state.y += dy;
  }

  function resolveElementById(element: Element, id: string): Element | null {
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ && typeof document_.getElementById === 'function') {
      var found = document_.getElementById(id);
      if (found !== null && found !== undefined) return found;
    }
    var node: Element | null = document_ && document_.documentElement;
    if (!node) return null;
    var stack: Element[] = [node];
    while (stack.length > 0) {
      var current = stack.pop()!;
      if (current.nodeType === 1 && current.getAttribute('id') === id) return current;
      var children = current.childNodes;
      if (children) {
        for (var index = children.length - 1; index >= 0; index--) stack.push(children[index] as Element);
      }
    }
    return null;
  }
  function resolveTextPathGeometry(textPath: Element): SvgGeometry | null {
    var raw = attributeValue(textPath, 'path');
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      var inline = (globalThis.__zipSvgPathGeometry as unknown as (p: string) => SvgGeometry | null)(String(raw));
      if (inline !== null) return inline;
    }
    var href: string | null | undefined = textPath.getAttribute('href');
    if (href === null || href === undefined) {
      try { href = textPath.getAttributeNS(XLINK_NS, 'href'); } catch (error) { href = null; }
      if (href === null || href === undefined) href = textPath.getAttribute('xlink:href');
    }
    if (href === null || href === undefined) return null;
    var link = String(href).replace(/^\s+|\s+$/g, '');
    if (link.charAt(0) !== '#') return null;
    var target = resolveElementById(textPath, link.slice(1));
    if (target === null || typeof API.shapeGeometry !== 'function') return null;
    var geometry = API.shapeGeometry(target);
    if (geometry === null || geometry === undefined) return null;
    var matrix = typeof API.elementTransform === 'function'
      ? API.elementTransform(target) : null;
    if (matrix === null) {
      var css = computedStyleValue(target, 'transform');
      if (css !== null && css.toLowerCase() !== 'none' &&
          typeof API.parseCssTransform === 'function') {
        matrix = API.parseCssTransform(css, {x: 0, y: 0, width: 0, height: 0});
      }
    }
    if (matrix !== null && typeof API.transformGeometry === 'function') {
      geometry = API.transformGeometry(geometry, matrix);
    }
    var declared = attributeValue(target, 'pathLength');
    if (declared !== null && declared !== undefined && String(declared).trim() !== '') {
      var declaredLength = parseNumberText(String(declared).trim());
      if (declaredLength !== null && declaredLength >= 0) {
        geometry.declaredPathLength = declaredLength;
      }
    }
    return geometry;
  }
  function geometryStartPoint(geometry: SvgGeometry | null | undefined): SvgPoint | null {
    if (geometry === null || geometry === undefined) return null;
    if (geometry.point !== undefined && geometry.point !== null &&
        Number.isFinite(geometry.point.x) && Number.isFinite(geometry.point.y)) {
      return {x: geometry.point.x, y: geometry.point.y};
    }
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var points = subpaths[s]!.points || [];
      if (points.length > 0) return {x: points[0]!.x, y: points[0]!.y};
      var segments = subpaths[s]!.segments || [];
      if (segments.length > 0) return {x: segments[0]!.x0, y: segments[0]!.y0};
    }
    return null;
  }
  function geometryPointAt(geometry: SvgGeometry, distance: number): SvgPoint | null {
    var total = API.geometryTotal ? API.geometryTotal(geometry) : 0;
    var start = geometryStartPoint(geometry);
    if (!(total > 0)) return start;
    var remaining = Math.min(total, Math.max(0, distance));
    var last = start;
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s]!.segments || [];
      for (var index = 0; index < segments.length; index++) {
        var segment = segments[index]!;
        var length = API.segmentLength!(segment);
        if (!(length > 0)) continue;
        last = {x: segment.x1, y: segment.y1};
        if (remaining <= length + 1e-9) {
          var t = Math.min(1, Math.max(0, remaining / length));
          if (segment.type !== 'line' && segment.type !== 'arc') {
            var low = 0, high = 1;
            for (var step = 0; step < 20; step++) {
              var middle = (low + high) / 2;
              if (API.segmentRangeLength!(segment, 0, middle) < remaining) low = middle;
              else high = middle;
            }
            t = (low + high) / 2;
          }
          return API.segmentAt!(segment, t);
        }
        remaining -= length;
      }
    }
    return last;
  }
  function geometryRotationAt(geometry: SvgGeometry, distance: number): number {
    var before = geometryPointAt(geometry, Math.max(0, distance - 0.01));
    var after = geometryPointAt(geometry, distance + 0.01);
    if (before === null || after === null) return 0;
    var dx = after.x - before.x;
    var dy = after.y - before.y;
    if (dx === 0 && dy === 0) return 0;
    return Math.atan2(dy, dx) * 180 / Math.PI;
  }
  function glyphBox(start: SvgPoint, end: SvgPoint, rotation: number, ascent: number, descent: number) {
    var radians = rotation * Math.PI / 180;
    var nx = -Math.sin(radians), ny = Math.cos(radians);
    var points: number[][] = [
      [start.x - nx * ascent, start.y - ny * ascent],
      [start.x + nx * descent, start.y + ny * descent],
      [end.x - nx * ascent, end.y - ny * ascent],
      [end.x + nx * descent, end.y + ny * descent]
    ];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var index = 0; index < points.length; index++) {
      if (points[index]![0]! < minX) minX = points[index]![0]!;
      if (points[index]![0]! > maxX) maxX = points[index]![0]!;
      if (points[index]![1]! < minY) minY = points[index]![1]!;
      if (points[index]![1]! > maxY) maxY = points[index]![1]!;
    }
    return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
  }
  function inheritedAttribute(element: Element, name: string, fallback: string): string {
    var node: Element | null | undefined = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var value = attributeValue(node, name);
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        return String(value).trim();
      }
      node = node.parentNode as Element;
    }
    return fallback;
  }
  function spacingAfter(element: Element, character: string, font: SvgFont): number {
    var letter = computedStyleValue(element, 'letter-spacing') ||
      styleValue(element, 'letter-spacing');
    var word = computedStyleValue(element, 'word-spacing') ||
      styleValue(element, 'word-spacing');
    var total = 0;
    if (letter !== null && String(letter).trim() !== '' &&
        String(letter).trim().toLowerCase() !== 'normal') {
      var letterValue = parseNumberText(String(letter).trim(), font.size);
      if (letterValue !== null) total += letterValue;
    }
    if (character === ' ' && word !== null && String(word).trim() !== '' &&
        String(word).trim().toLowerCase() !== 'normal') {
      var wordValue = parseNumberText(String(word).trim(), font.size);
      if (wordValue !== null) total += wordValue;
    }
    return total;
  }
  function notRendered(element: Element): boolean {
    var display = computedStyleValue(element, 'display') ||
      styleValue(element, 'display');
    return display !== null && String(display).trim().toLowerCase() === 'none';
  }
  (globalThis as unknown as { __zipSvgNotRendered: unknown }).__zipSvgNotRendered = notRendered;
  function baselineOffset(element: Element, font: SvgFont): number {
    var value = computedStyleValue(element, 'dominant-baseline') ||
      styleValue(element, 'dominant-baseline') ||
      inheritedAttribute(element, 'dominant-baseline', 'auto');
    value = String(value).trim().toLowerCase();
    if (value === 'middle' || value === 'central') return font.size * 0.3;
    if (value === 'hanging' || value === 'text-before-edge' ||
        value === 'text-top') return font.size * 0.644;
    if (value === 'ideographic' || value === 'text-after-edge' ||
        value === 'text-bottom') return -font.size * 0.2;
    return 0;
  }
  function countCharsUnder(element: Element): number {
    var total = 0;
    var children = element.childNodes;
    if (!children) return 0;
    for (var index = 0; index < children.length; index++) {
      var node = children[index]!;
      if (node.nodeType === 3) {
        var content = node.textContent;
        if (content !== null && content !== undefined) {
          var text = String(content).replace(/[\t\n\r ]+/g, ' ').replace(/^ +| +$/g, '');
          total += text.length;
        }
      } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
        total += countCharsUnder(node as Element);
      }
    }
    return total;
  }
  function isInside(node: Node | null | undefined, ancestor: Node | null | undefined): boolean {
    var current = node;
    while (current !== null && current !== undefined) {
      if (current === ancestor) return true;
      current = current.parentNode;
    }
    return false;
  }
  function computedOrPresentation(element: Element, name: string): string | null {
    var value: string | null | undefined = computedStyleValue(element, name);
    if (value === null || value === undefined) value = styleValue(element, name);
    if (value === null || value === undefined) return null;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    return text === '' ? null : text;
  }
  function numberList(element: Element, name: string, fontSize: number): number[] | null {
    var raw = attributeValue(element, name);
    if (raw === null || raw === undefined) return null;
    var parts = String(raw).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
    var list: number[] = [];
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!;
      if (part === '') continue;
      var em = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(part);
      var value: number | null;
      if (em !== null && Number.isFinite(fontSize)) value = Number(em[1]) * fontSize;
      else value = parseNumberText(part, fontSize);
      if (value === null || !Number.isFinite(value)) return null;
      list.push(value);
    }
    return list.length > 0 ? list : null;
  }
  function writingModeOf(element: Element, inherited: TextContext | null | undefined): string {
    var text = computedOrPresentation(element, 'writing-mode');
    if (text === null) return inherited ? inherited.writingMode : 'horizontal-tb';
    text = text.toLowerCase();
    if (text === 'horizontal-tb' || text === 'vertical-rl' || text === 'vertical-lr' ||
        text === 'sideways-rl' || text === 'sideways-lr') return text;
    return inherited ? inherited.writingMode : 'horizontal-tb';
  }
  function directionOf(element: Element, inherited: TextContext | null | undefined): string {
    var text = computedOrPresentation(element, 'direction');
    if (text === null) return inherited ? inherited.direction : 'ltr';
    return text.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
  }
  function orientationOf(element: Element, inherited: TextContext | null | undefined): string {
    var text = computedOrPresentation(element, 'text-orientation');
    if (text === null) return inherited ? inherited.orientation : 'mixed';
    text = text.toLowerCase();
    if (text === 'mixed' || text === 'upright' || text === 'sideways') return text;
    return inherited ? inherited.orientation : 'mixed';
  }
  function baseDirection(writingMode: string, direction: string): SvgPoint {
    if (writingMode === 'horizontal-tb') {
      return direction === 'rtl' ? {x: -1, y: 0} : {x: 1, y: 0};
    }
    if (writingMode === 'sideways-lr') return {x: 0, y: -1};
    return {x: 0, y: 1};
  }
  function isWideChar(code: number): boolean {
    return (code >= 0x2e80 && code <= 0x30ff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef);
  }
  function orientationRotationFor(character: string, ctx: TextContext): number {
    var mode = ctx.writingMode;
    if (mode === 'horizontal-tb') return 0;
    if (mode === 'sideways-rl') return 90;
    if (mode === 'sideways-lr') return -90;
    if (ctx.orientation === 'sideways') return 90;
    if (ctx.orientation === 'upright') return 0;
    return isWideChar(character.charCodeAt(0)) ? 0 : 90;
  }
  function pathRotationDelta(character: string, ctx: TextContext): number {
    var mode = ctx.writingMode;
    if (mode === 'sideways-lr') return 180;
    if (mode === 'sideways-rl' || mode === 'horizontal-tb') return 0;
    if (isWideChar(character.charCodeAt(0)) && ctx.orientation === 'mixed') return -90;
    return 0;
  }
  function isCombiningMark(code: number): boolean {
    return (code >= 0x0300 && code <= 0x036f) ||
      (code >= 0x1ab0 && code <= 0x1aff) ||
      (code >= 0x1dc0 && code <= 0x1dff) ||
      (code >= 0x20d0 && code <= 0x20ff) ||
      (code >= 0xfe20 && code <= 0xfe2f) ||
      (code >= 0xfe00 && code <= 0xfe0f) ||
      code === 0x200c || code === 0x200d;
  }
  function isDependentVowel(code: number): boolean {
    if (code < 0x0900 || code > 0x0dff) return false;
    if (code >= 0x093e && code <= 0x094d) return true;
    if (code >= 0x094e && code <= 0x094f) return true;
    if (code >= 0x0951 && code <= 0x0957) return true;
    if (code >= 0x0962 && code <= 0x0963) return true;
    if (code >= 0x09be && code <= 0x09cd) return true;
    if (code >= 0x0a3e && code <= 0x0a4d) return true;
    if (code >= 0x0abe && code <= 0x0acd) return true;
    if (code >= 0x0b3e && code <= 0x0b4d) return true;
    if (code >= 0x0bbe && code <= 0x0bcd) return true;
    if (code >= 0x0c3e && code <= 0x0c4d) return true;
    if (code >= 0x0cbe && code <= 0x0ccd) return true;
    if (code >= 0x0d3e && code <= 0x0d4d) return true;
    return false;
  }
  function glyphWidth(font: SvgFont, character: string): number {
    if (font.ahem) return font.size;
    if (font.lato && LATO !== null) return LATO.advance(character) * font.size;
    var code = character.charCodeAt(0);
    if (code > 0x02ff) return font.size * 0.55;
    if ('ijlI1.,;:!|\'`'.indexOf(character) !== -1) return font.size * 0.28;
    if ('frt()-[]"'.indexOf(character) !== -1) return font.size * 0.34;
    if ('mwMW'.indexOf(character) !== -1) return font.size * 0.86;
    if (character === ' ') return font.size * 0.28;
    return font.size * 0.55;
  }
