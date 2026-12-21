// Layout boxes for SVG geometry transformations: HTML flow, positioned boxes
// and nested SVG/foreignObject boxes, in CSS pixels from the viewport origin.
(function () {
  'use strict';

  interface SideValues { top: number; right: number; bottom: number; left: number; }
  interface SvgLayoutBox {
    kind: string;
    element: TreeNode | null;
    x: number;
    y: number;
    width: number;
    height: number;
    contentX: number;
    contentY: number;
    contentWidth: number;
    contentHeight: number;
    margin: SideValues;
    padding: SideValues;
    border: SideValues;
    paddingBox?: { x: number; y: number; width: number; height: number };
  }
  interface SvgGeometryAPI {
    SVG_NS: string;
    parseNumberText: (text: string, basis?: number) => number | null;
    presentation: (element: unknown, name: string) => unknown;
    parseCssTransform: (text: string, box: unknown) => number[] | { a: number; b: number; c: number; d: number; e: number; f: number } | null;
    parseTransform: (text: string) => number[] | null;
    styleValue: (element: unknown, name: string) => string;
    parseCssLength: unknown;
    layoutBoxes: unknown;
    viewportRect: unknown;
    elementClientRect: unknown;
  }
  interface ViewportSize { x: number; y: number; width: number; height: number; }
  interface LineState { cursor: number; ascent: number; descent: number; items: TreeNode[]; }
  interface TreeNode {
    nodeType: number;
    localName: string;
    namespaceURI: string | null;
    textContent: string | null;
    data: string;
    ownerDocument: Document | null;
    parentNode: TreeNode | null;
    childNodes: ArrayLike<TreeNode> & { length: number };
    firstChild: TreeNode | null;
    nextSibling: TreeNode | null;
    shadowRoot: TreeNode | null;
    contentDocument?: (TreeNode & { documentElement?: TreeNode | null }) | null;
    isConnected?: boolean;
    style?: Record<string, string>;
    getBBox?(options?: unknown): { x: number; y: number; width: number; height: number } | null;
    getScreenCTM?(): { a: number; b: number; c: number; d: number; e: number; f: number } | null;
    getBoundingClientRect?(): { x: number; y: number; width: number; height: number; top: number; left: number; right: number; bottom: number };
    offsetParent?: TreeNode | null;
    clientLeft?: number;
    clientTop?: number;
    parentElement?: TreeNode | null;
    querySelectorAll?(selector: string): ArrayLike<TreeNode>;
    documentElement?: TreeNode | null;
    children?: ArrayLike<TreeNode> & { length: number };
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    assignedNodes(options?: { flatten?: boolean }): TreeNode[];
    matches(selector: string): boolean;
  }
  type Matrix = number[] | { a: number; b: number; c: number; d: number; e: number; f: number };
  var API = globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryAPI;
  var SVG_NS = API.SVG_NS;
  var HTML_NS = 'http://www.w3.org/1999/xhtml';
  var parseNumberText = API.parseNumberText;

  var SKIP_HTML: Record<string, boolean> = {
    head: true, style: true, script: true, title: true, meta: true, link: true,
    template: true, base: true, param: true, source: true, track: true,
    datalist: true, area: true, noscript: true
  };
  var SKIP_SVG: Record<string, boolean> = {
    defs: true, symbol: true, clipPath: true, mask: true, marker: true,
    pattern: true, linearGradient: true, radialGradient: true, filter: true,
    style: true, script: true, title: true, desc: true, metadata: true,
    view: true
  };

  function getterOf(element: TreeNode) {
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    return view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle : globalThis.getComputedStyle;
  }
  var LAYOUT_SNAPSHOT_CACHE = new WeakMap();
  function layoutSnapshot(element: TreeNode) {
    var hitStyles = globalThis.__zipSvgHitStyles;
    if (hitStyles instanceof Map) {
      var cachedHit = hitStyles.get(element);
      if (cachedHit !== undefined) return cachedHit;
    }
    if (typeof globalThis.__zipSvgStyleSnapshot === 'function') {
      var shared = globalThis.__zipSvgStyleSnapshot(element);
      if (hitStyles instanceof Map && shared !== null) hitStyles.set(element, shared);
      return shared;
    }
    var signature = '';
    var node: TreeNode | null = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
      if (typeof node.getAttribute === 'function') {
        signature += (node.getAttribute('class') || '') + '\u0001' +
          (node.getAttribute('style') || '') + '\u0001' +
          (node.getAttribute('dir') || '') + '\u0001';
      }
      node = node.parentNode;
      depth++;
    }
    var cached = LAYOUT_SNAPSHOT_CACHE.get(element);
    if (cached !== undefined && cached.signature === signature) return cached.snapshot;
    if (typeof globalThis.__zipComputedSnapshot !== 'function') return null;
    var snapshot = globalThis.__zipComputedSnapshot(element);
    LAYOUT_SNAPSHOT_CACHE.set(element, {signature: signature, snapshot: snapshot});
    return snapshot;
  }
  function styleValue(element: TreeNode, name: string) {
    var snapshot = layoutSnapshot(element);
    if (snapshot !== null) {
      var snapValue = snapshot[name];
      return snapValue === undefined || snapValue === null
        ? '' : String(snapValue).replace(/^\s+|\s+$/g, '');
    }
    var getter = getterOf(element);
    if (typeof getter !== 'function') return '';
    try {
      var declaration = getter(element as unknown as Element);
      if (!declaration || typeof declaration.getPropertyValue !== 'function') return '';
      var value = declaration.getPropertyValue(name);
      return value === null || value === undefined ? '' : String(value).replace(/^\s+|\s+$/g, '');
    } catch (error) {
      return '';
    }
  }
  function parseLength(text: unknown, basis: number | undefined): number | null {
    if (text === null || text === undefined) return null;
    var trimmed = String(text).replace(/^\s+|\s+$/g, '');
    if (trimmed === '' || trimmed.toLowerCase() === 'auto') return null;
    return parseNumberText(trimmed, basis);
  }
  function splitSides(text: string): string[] {
    var words = String(text).replace(/^\s+|\s+$/g, '').split(/\s+/);
    if (words.length === 0 || words[0] === '') return [];
    if (words.length === 1) return [words[0]!, words[0]!, words[0]!, words[0]!];
    if (words.length === 2) return [words[0]!, words[1]!, words[0]!, words[1]!];
    if (words.length === 3) return [words[0]!, words[1]!, words[2]!, words[1]!];
    return [words[0]!, words[1]!, words[2]!, words[3]!];
  }
  function parseSides(element: TreeNode, prefix: string, basis: number | undefined, fallback: number) {
    var result: SideValues = {top: fallback, right: fallback, bottom: fallback, left: fallback};
    var shorthand = styleValue(element, prefix);
    if (shorthand !== '') {
      var values = splitSides(shorthand);
      var names: Array<keyof SideValues> = ['top', 'right', 'bottom', 'left'];
      for (var index = 0; index < 4; index++) {
        var parsed = parseLength(values[index], basis);
        if (parsed !== null) result[names[index]!] = parsed;
      }
    }
    for (var side = 0; side < 4; side++) {
      var name = (['top', 'right', 'bottom', 'left'] as Array<keyof SideValues>)[side]!;
      var single = styleValue(element, prefix + '-' + name);
      if (single !== '') {
        var value = parseLength(single, basis);
        if (value !== null) result[name] = value;
      }
    }
    return result;
  }
  function borderSides(element: TreeNode, basis: number | undefined) {
    var result: SideValues = {top: 0, right: 0, bottom: 0, left: 0};
    var styles: Array<keyof SideValues> = ['top', 'right', 'bottom', 'left'];
    var globalStyle = styleValue(element, 'border-style');
    var widths = parseSides(element, 'border-width', basis, 0);
    for (var index = 0; index < 4; index++) {
      var side = styles[index]!;
      var visible = globalStyle !== '' && !/^(none|hidden)$/i.test(globalStyle);
      var sideStyle = styleValue(element, 'border-' + side + '-style');
      if (sideStyle !== '' && !/^(none|hidden)$/i.test(sideStyle)) visible = true;
      var sideWidth = styleValue(element, 'border-' + side + '-width');
      var width = widths[side];
      if (sideWidth !== '') {
        var parsedSideWidth = parseLength(sideWidth, basis);
        if (parsedSideWidth !== null) width = parsedSideWidth;
      }
      var shorthand = styleValue(element, 'border-' + side);
      if (shorthand === '') shorthand = styleValue(element, 'border');
      if (shorthand !== '') {
        var tokens = shorthand.split(/\s+/);
        for (var token = 0; token < tokens.length; token++) {
          var part = tokens[token]!.toLowerCase();
          if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/.test(part)) {
            visible = !/^(none|hidden)$/.test(part);
          } else if (part === 'thin') width = 1;
          else if (part === 'medium') width = 3;
          else if (part === 'thick') width = 5;
          else {
            var parsedWidth = parseLength(tokens[token]!, basis);
            if (parsedWidth !== null) width = parsedWidth;
          }
        }
      }
      if (visible && width > 0) result[side] = width;
    }
    return result;
  }
  function hasMarginDeclaration(element: TreeNode) {
    var names = ['margin', 'margin-top', 'margin-right', 'margin-bottom',
                 'margin-left'];
    for (var index = 0; index < names.length; index++) {
      if (styleValue(element, names[index]!) !== '') return true;
    }
    return false;
  }
  function isRendered(element: TreeNode) {
    if (!element || element.nodeType !== 1) return false;
    var rawInline = element.getAttribute && element.getAttribute('style');
    if (rawInline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(rawInline))) return false;
    var name = element.localName || '';
    if (element.namespaceURI === SVG_NS) {
      if (SKIP_SVG[name]) return false;
    } else if (element.namespaceURI === HTML_NS) {
      if (SKIP_HTML[name]) return false;
    } else if (element.namespaceURI === MATHML_NS) {
      // MathML elements render unless their computed display is none.
    } else {
      return false;
    }
          var display = styleValue(element, 'display').toLowerCase();
      if (display === 'none') return false;
      if (typeof API.presentation === 'function') {
        var rawDisplay = API.presentation(element, 'display');
        if (rawDisplay !== null && rawDisplay !== undefined &&
            String(rawDisplay).trim().toLowerCase() === 'none') return false;
      }
      return true;
  }
  function frameViewportRect() {
    var frame = null;
    try {
      frame = globalThis.frameElement;
    } catch (error) {
      frame = null;
    }
    if (frame === null || frame === undefined) return null;
    try {
      if (typeof frame.getBoundingClientRect === 'function') {
        var rect = frame.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          return {x: 0, y: 0, width: rect.width, height: rect.height};
        }
      }
    } catch (error) {}
    return null;
  }
  function viewportRect() {
    var frameRect = frameViewportRect();
    if (frameRect !== null) return frameRect;
    return {x: 0, y: 0, width: globalThis.innerWidth || 1024,
            height: globalThis.innerHeight || 768};
  }
  function svgSize(element: TreeNode, basisWidth: number, basisHeight: number, viewport: ViewportSize, fullDefault: boolean) {
    var ratio = null;
    var viewBox = element.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var parts = String(viewBox).trim().split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = parseLength(parts[2]!, 0), vh = parseLength(parts[3]!, 0);
        if (vw !== null && vh !== null && vw > 0 && vh > 0) ratio = vw / vh;
      }
    }
    var width = parseLength(styleValue(element, 'width'), basisWidth);
    var height = parseLength(styleValue(element, 'height'), basisHeight);
    if (width === null) width = parseLength(element.getAttribute('width'), basisWidth);
    if (height === null) height = parseLength(element.getAttribute('height'), basisHeight);
    if (width === null && height === null) {
      if (ratio !== null) {
        width = fullDefault ? viewport.width : Math.max(0, basisWidth);
        height = width / ratio;
      } else {
        width = fullDefault ? viewport.width : 300;
        height = fullDefault ? viewport.height : 150;
      }
    } else if (width === null) {
      width = ratio !== null ? height! * ratio : (fullDefault ? viewport.width : 300);
    } else if (height === null) {
      height = ratio !== null ? width / ratio : (fullDefault ? viewport.height : 150);
    }
    return {width: Math.max(0, width!), height: Math.max(0, height!)};
  }
  function makeSvgBox(element: TreeNode, marginX: number, marginY: number, basisWidth: number, basisHeight: number,
                     viewport: ViewportSize, fullDefault: boolean) {
    var margin = parseSides(element, 'margin', basisWidth, 0);
    var padding = parseSides(element, 'padding', basisWidth, 0);
    var border = borderSides(element, basisWidth);
    var size = svgSize(element, basisWidth, basisHeight, viewport, fullDefault);
    var x = marginX + margin.left;
    var y = marginY + margin.top;
    var width = size.width + padding.left + padding.right + border.left + border.right;
    var height = size.height + padding.top + padding.bottom + border.top + border.bottom;
    var box: SvgLayoutBox = {
      kind: 'svg', element: element,
      x: x, y: y, width: width, height: height,
      contentX: x + border.left + padding.left,
      contentY: y + border.top + padding.top,
      contentWidth: size.width, contentHeight: size.height,
      margin: margin, padding: padding, border: border
    };
    box.paddingBox = {
      x: x + border.left, y: y + border.top,
      width: width - border.left - border.right,
      height: height - border.top - border.bottom
    };
    return box;
  }
  function flatElementChildren(element: TreeNode) {
    var root = element.shadowRoot !== null && element.shadowRoot !== undefined &&
      element.shadowRoot.childNodes ? element.shadowRoot : element;
    var nodes = root.childNodes;
    var out: TreeNode[] = [];
    if (!nodes) return out;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index]!;
      if (node.nodeType !== 1) continue;
      if (node.localName === 'slot' && typeof node.assignedNodes === 'function') {
        var assigned: TreeNode[] = [];
        try { assigned = node.assignedNodes({flatten: true}); } catch (error) { assigned = []; }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai]!.nodeType === 1) out.push(assigned[ai]!);
        }
      } else {
        out.push(node);
      }
    }
    return out;
  }
  function htmlTextSize(element: TreeNode) {
    if (typeof globalThis.__zipSvgHtmlTextLayout !== 'function') return {width: 0, height: 0};
    try {
      var layout = globalThis.__zipSvgHtmlTextLayout(element) as
        { width?: number; height?: number } | null | undefined;
      return layout || {width: 0, height: 0};
    } catch (error) {
      return {width: 0, height: 0};
    }
  }
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
