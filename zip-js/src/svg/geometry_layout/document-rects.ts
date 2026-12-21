  interface RectList extends Array<unknown> {
    item?: (index: number) => unknown;
  }
  function layoutHtmlChildren(parent: TreeNode, parentBox: FlowBox, positionedAncestor: FlowBox | null, boxes: Map<TreeNode, FlowBox>, viewport: ViewportSize) {
    var flowY = parentBox.contentY;
    var previousBottom = 0;
    var havePrevious = false;
    var line: LineState = {cursor: 0, ascent: 0, descent: 0, items: []};
    function flushLine() {
      var height = line.ascent + line.descent;
      if (height > 0) flowY += height;
      line = {cursor: 0, ascent: 0, descent: 0, items: []};
    }
    var children = flatElementChildren(parent);
    if (!children) return flowY;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (!isRendered(child)) continue;
      if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
        flushLine();
        var svgPosition = styleValue(child, 'position').toLowerCase();
        var svgX = parentBox.contentX;
        var svgY = flowY;
        if (svgPosition === 'absolute' || svgPosition === 'fixed') {
          var svgCb = svgPosition === 'fixed'
            ? viewport
            : (positionedAncestor ? positionedAncestor.paddingBox! : viewport);
          var svgLeft = parseLength(styleValue(child, 'left'), svgCb.width);
          var svgTop = parseLength(styleValue(child, 'top'), svgCb.height);
          svgX = svgCb.x + (svgLeft === null ? 0 : svgLeft);
          svgY = svgCb.y + (svgTop === null ? 0 : svgTop);
        }
        var svgBox = makeSvgBox(child, svgX, svgY,
          parentBox.contentWidth, parentBox.contentHeight, viewport, false);
        boxes.set(child, svgBox);
        layoutSvgChildren(child, svgBox, boxes, viewport);
        if (svgPosition !== 'absolute' && svgPosition !== 'fixed') {
          flowY = flowY + svgBox.margin.top + svgBox.height + svgBox.margin.bottom;
        }
      } else if (child.namespaceURI === MATHML_NS) {
        var mathDisplay = styleValue(child, 'display').toLowerCase();
        var mathPositionValue = styleValue(child, 'position').toLowerCase();
        var mathOutOfFlow = mathPositionValue === 'absolute' || mathPositionValue === 'fixed';
        var mathChildMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
        var mathChildNode = buildMathNode(child);
        if (mathDisplay === 'block' || mathOutOfFlow) {
          flushLine();
        }
        if (mathDisplay === 'block' && !mathOutOfFlow) {
          var mathWidthStyle = parseLength(styleValue(child, 'width'), parentBox.contentWidth);
          if (mathWidthStyle === null) mathWidthStyle = parseLength(styleValue(child, 'inline-size'), parentBox.contentWidth);
          if (mathWidthStyle === null) {
            var mathAvailable = parentBox.contentWidth - mathChildMargin.left - mathChildMargin.right;
            var mathExtra = mathAvailable - mathChildNode.width;
            if (mathExtra > 0) {
              for (var mathShift = 0; mathShift < mathChildNode.children.length; mathShift++) {
                mathChildNode.children[mathShift]!.dx += mathExtra / 2;
              }
              mathChildNode.innerWidth = (mathChildNode.innerWidth === undefined
                ? mathChildNode.width : mathChildNode.innerWidth) + mathExtra;
              mathChildNode.width += mathExtra;
            }
          }
        }
        var inlineMath = mathDisplay !== 'block' && !mathOutOfFlow;
        if (inlineMath) {
          var mathAscent = mathChildMargin.top + mathChildNode.ascent;
          var mathDescent = mathChildMargin.bottom + mathChildNode.descent;
          if (mathAscent > line.ascent) {
            var mathDelta = mathAscent - line.ascent;
            for (var mi = 0; mi < line.items.length; mi++) {
              shiftBoxY(line.items[mi]!, mathDelta, boxes);
            }
            line.ascent = mathAscent;
          }
          if (mathDescent > line.descent) line.descent = mathDescent;
          var inlineMathX = parentBox.contentX + line.cursor + mathChildMargin.left;
          placeMathNode(mathChildNode, inlineMathX, flowY + line.ascent, boxes);
          line.cursor += mathChildMargin.left + mathChildNode.width + mathChildMargin.right;
          line.items.push(child);
        } else {
          var mathX = parentBox.contentX + mathChildMargin.left;
          var mathY = flowY + mathChildMargin.top;
          placeMathNode(mathChildNode, mathX, mathY + mathChildNode.ascent, boxes);
          if (!mathOutOfFlow) {
            flowY = mathY + mathChildNode.ascent + mathChildNode.descent + mathChildMargin.bottom;
          }
        }
      } else if (child.namespaceURI === HTML_NS) {
        if (child.localName === 'br') {
          flushLine();
          continue;
        }
        var childPosition = styleValue(child, 'position').toLowerCase();
        var childOutOfFlow = childPosition === 'absolute' || childPosition === 'fixed';
        if (!childOutOfFlow && isInlineHtmlElement(child)) {
          placeInlineHtml(child, parentBox, flowY, line,
            positionedAncestor, boxes, viewport);
          continue;
        }
        flushLine();
        if (!childOutOfFlow) {
          var childMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
          if (child.localName === 'body' && !hasMarginDeclaration(child)) {
            childMargin = {top: 8, right: 8, bottom: 8, left: 8};
          }
          if (havePrevious) {
            flowY -= Math.min(previousBottom, childMargin.top);
          }
        }
        var nextFlowY = layoutBlock(child, parentBox, flowY, positionedAncestor, boxes, viewport);
        if (!childOutOfFlow) {
          flowY = nextFlowY;
          var ownMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
          if (child.localName === 'body' && !hasMarginDeclaration(child)) {
            ownMargin = {top: 8, right: 8, bottom: 8, left: 8};
          }
          previousBottom = ownMargin.bottom;
          havePrevious = true;
        }
      }
    }
    var directText = false;
    if (parent.namespaceURI === HTML_NS && parent.childNodes) {
      for (var ti = 0; ti < parent.childNodes.length; ti++) {
        var textNode = parent.childNodes[ti]!;
        if (textNode.nodeType === 3 && /\S/.test(String(textNode.data || textNode.textContent || ''))) {
          directText = true;
          break;
        }
      }
    }
    if (directText) {
      var textHeight = htmlTextSize(parent).height || 0;
      if (textHeight > 0) {
        var lineHeight = line.ascent + line.descent;
        if (lineHeight > 0) {
          flowY += Math.max(lineHeight, textHeight);
          line = {cursor: 0, ascent: 0, descent: 0, items: []};
        } else {
          flowY += textHeight;
        }
      }
    }
    flushLine();
    return flowY;
  }
  var LAYOUT_CACHE = new WeakMap();
  var LAYOUT_ATTRS = ['width', 'height', 'x', 'y', 'rx', 'ry', 'cx', 'cy', 'r',
    'viewBox', 'preserveAspectRatio', 'transform', 'style', 'class', 'hidden',
    'open', 'popover',
    'display', 'position', 'top', 'left', 'right', 'bottom', 'margin',
    'padding', 'border', 'font', 'font-size', 'depth', 'lspace', 'rspace',
    'displaystyle', 'scriptlevel', 'mathsize', 'mathvariant', 'movablelimits',
    'accent', 'accentunder', 'linethickness', 'stretchy', 'symmetric',
    'largeop', 'maxsize', 'minsize', 'voffset'];
  function layoutSignature(root: TreeNode) {
    var parts: string[] = [];
    function walk(element: TreeNode) {
      if (element === null || element === undefined || element.nodeType !== 1) return;
      var name = element.localName || '';
      if (element.namespaceURI === HTML_NS && SKIP_HTML[name]! && name !== 'style') return;
      if (element.namespaceURI === SVG_NS && SKIP_SVG[name]! && name !== 'style') return;
      if (element !== root) {
        var inlineStyle = element.getAttribute ? element.getAttribute('style') : null;
        if (inlineStyle && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inlineStyle))) return;
        if (element.hasAttribute && element.hasAttribute('hidden')) return;
      }
      parts.push(name);
      if (typeof element.getAttribute === 'function') {
        for (var a = 0; a < LAYOUT_ATTRS.length; a++) {
          var value = element.getAttribute(LAYOUT_ATTRS[a]!);
          if (value !== null && value !== undefined) parts.push(LAYOUT_ATTRS[a]! + '=' + value);
        }
      }
      if (name === 'dialog' && typeof element.matches === 'function') {
        try { parts.push('modal=' + (element.matches(':modal') ? '1' : '0')); } catch (error) {}
      }
      if (typeof element.matches === 'function') {
        try { parts.push('popoveropen=' + (element.matches(':popover-open') ? '1' : '0')); } catch (error) {}
      }
      if (name === 'style' && element.textContent) parts.push('t=' + element.textContent.length + ':' + element.textContent.slice(0, 4096));
      if (name === 'object') {
        try {
          var content = element.contentDocument;
          var contentRoot = content && content.documentElement;
          if (contentRoot) {
            parts.push('cd=' + String(contentRoot.getAttribute('width')) + '|' +
              String(contentRoot.getAttribute('height')) + '|' +
              String(contentRoot.getAttribute('viewBox')));
          }
        } catch (error) {}
      }
      var children = flatElementChildren(element);
      parts.push('[');
      for (var c = 0; c < children.length; c++) walk(children[c]!);
      parts.push(']');
    }
    walk(root);
    return parts.join('\u0001');
  }
  function layoutDocumentBoxes(target: TreeNode) {
    var document_ = target.ownerDocument || globalThis.document;
    var root = document_ && document_.documentElement;
    if (!root) return new Map();
    var viewport = viewportRect();
    var signature = viewport.width + 'x' + viewport.height + '|' + layoutSignature(root as unknown as TreeNode);
    var layoutCached = LAYOUT_CACHE.get(root);
    if (layoutCached !== undefined && layoutCached.signature === signature) {
      return layoutCached.boxes;
    }
    var boxes = new Map();
    if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
      var rootBox;
      if (frameViewportRect() !== null) {
        rootBox = {
          kind: 'svg', element: root, x: 0, y: 0,
          width: viewport.width, height: viewport.height,
          contentX: 0, contentY: 0,
          contentWidth: viewport.width, contentHeight: viewport.height,
          margin: {top: 0, right: 0, bottom: 0, left: 0},
          padding: {top: 0, right: 0, bottom: 0, left: 0},
          border: {top: 0, right: 0, bottom: 0, left: 0},
          paddingBox: {x: 0, y: 0, width: viewport.width, height: viewport.height}
        };
      } else {
        rootBox = makeSvgBox(root as unknown as TreeNode, 0, 0, viewport.width, viewport.height,
          viewport, true);
      }
      boxes.set(root as unknown as TreeNode, rootBox);
      layoutSvgChildren(root as unknown as TreeNode, rootBox as unknown as FlowBox, boxes, viewport);
      LAYOUT_CACHE.set(root, {signature: signature, boxes: boxes});
      return boxes;
    }
    var htmlBox = {
      kind: 'root', element: root, x: 0, y: 0,
      width: viewport.width, height: viewport.height,
      contentX: 0, contentY: 0,
      contentWidth: viewport.width, contentHeight: viewport.height,
      margin: {top: 0, right: 0, bottom: 0, left: 0},
      padding: {top: 0, right: 0, bottom: 0, left: 0},
      border: {top: 0, right: 0, bottom: 0, left: 0},
      paddingBox: {x: 0, y: 0, width: viewport.width, height: viewport.height}
    };
    boxes.set(root as unknown as TreeNode, htmlBox as unknown as FlowBox);
    layoutHtmlChildren(root as unknown as TreeNode, htmlBox as unknown as FlowBox, null, boxes, viewport);
    LAYOUT_CACHE.set(root, {signature: signature, boxes: boxes});
    return boxes;
  }

  function inSkippedSubtree(element: TreeNode) {
    var node: TreeNode | null = element;
    while (node && node.nodeType === 1) {
      var name = node.localName || '';
      if (node.namespaceURI === SVG_NS && SKIP_SVG[name]!) return true;
      var display = styleValue(node, 'display').toLowerCase();
      if (display === 'none') return true;
      if (typeof API.presentation === 'function') {
        var rawDisplay = API.presentation(node, 'display');
        if (rawDisplay !== null && rawDisplay !== undefined &&
            String(rawDisplay).trim().toLowerCase() === 'none') return true;
      }
      node = node.parentNode;
    }
    return false;
  }
  function clientRect(x: number, y: number, width: number, height: number) {
    return {
      x: x, y: y, width: width, height: height,
      top: y, left: x, right: x + width, bottom: y + height,
      toJSON: function () {
        return {x: this.x, y: this.y, width: this.width, height: this.height,
                top: this.top, left: this.left, right: this.right, bottom: this.bottom};
      }
    };
  }
  function transformedRect(box: { x: number; y: number; width: number; height: number }, matrix: { a: number; b: number; c: number; d: number; e: number; f: number }) {
    var points: Array<[number, number]> = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height]
    ];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var index = 0; index < points.length; index++) {
      var x = matrix.a * points[index]![0] + matrix.c * points[index]![1] + matrix.e;
      var y = matrix.b * points[index]![0] + matrix.d * points[index]![1] + matrix.f;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }
  function boxOf(x: number, y: number, width: number, height: number) {
    return {x: x, y: y, width: width, height: height};
  }
  function elementClientRect(element: TreeNode) {
    if (element.isConnected !== true) return null;
    if (inSkippedSubtree(element)) return null;
    var boxes = layoutDocumentBoxes(element);
    var box = boxes.get(element);
    if (box !== undefined) {
      var resultBox = boxOf(box.x, box.y, box.width, box.height);
      var appliedCss = false;
      var transformText = styleValue(element, 'transform');
      if (transformText !== '' && transformText.toLowerCase() !== 'none' &&
          typeof API.parseCssTransform === 'function') {
        var matrix: { a: number; b: number; c: number; d: number; e: number; f: number } | number[] | null = API.parseCssTransform(transformText, resultBox);
        if (Array.isArray(matrix)) {
          matrix = {a: matrix[0]!, b: matrix[1]!, c: matrix[2]!,
                    d: matrix[3]!, e: matrix[4]!, f: matrix[5]!};
        }
        if (matrix !== null) {
          resultBox = transformedRect(resultBox, matrix);
          appliedCss = true;
        }
      }
      if (!appliedCss && element.namespaceURI === SVG_NS &&
          typeof API.parseTransform === 'function') {
        var transformAttribute = element.getAttribute('transform');
        if (transformAttribute !== null && transformAttribute !== undefined &&
            String(transformAttribute).trim() !== '') {
          var svgMatrix = API.parseTransform(transformAttribute);
          if (svgMatrix !== null) {
            resultBox = transformedRect(resultBox,
              {a: svgMatrix[0]!, b: svgMatrix[1]!, c: svgMatrix[2]!,
               d: svgMatrix[3]!, e: svgMatrix[4]!, f: svgMatrix[5]!});
          }
        }
      }
      return resultBox;
    }
    if (element.namespaceURI !== SVG_NS) return null;
    if (typeof element.getBBox !== 'function') return null;
    var bbox = element.getBBox({fill: true, stroke: true, markers: true});
    if (bbox === null || bbox === undefined) return null;
    var local = boxOf(bbox.x, bbox.y, bbox.width, bbox.height);
    if (typeof element.getScreenCTM === 'function') {
      var matrix: { a: number; b: number; c: number; d: number; e: number; f: number } | number[] | null = element.getScreenCTM();
      if (matrix !== null && matrix !== undefined) {
        return transformedRect(local, matrix as unknown as { a: number; b: number; c: number; d: number; e: number; f: number });
      }
    }
    return local;
  }
  var previousRect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true, enumerable: true, writable: true,
    value: function () {
      if (this !== null && typeof this === 'object' && this.nodeType === 1) {
        var box = elementClientRect(this);
        if (box !== null) return clientRect(box.x, box.y, box.width, box.height);
      }
      if (previousRect && typeof previousRect.value === 'function') {
        return previousRect.value.apply(this, arguments);
      }
      return clientRect(0, 0, 0, 0);
    }
  });
  var previousRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
  Object.defineProperty(Element.prototype, 'getClientRects', {
    configurable: true, enumerable: true, writable: true,
    value: function () {
      if (this !== null && typeof this === 'object' && this.nodeType === 1) {
        if (this.namespaceURI === SVG_NS || this.namespaceURI === HTML_NS ||
            this.namespaceURI === MATHML_NS) {
          var box = elementClientRect(this);
          if (box === null) {
            var empty: RectList = [];
            empty.item = function (index) { return this[index]! || null; };
            return empty;
          }
          var rect = clientRect(box.x, box.y, box.width, box.height);
          var list: RectList = [rect];
          list.item = function (index) { return this[index]! || null; };
          return list;
        }
      }
      if (previousRects && typeof previousRects.value === 'function') {
        return previousRects.value.apply(this, arguments);
      }
      var list: RectList = [clientRect(0, 0, 0, 0)];
      list.item = function (index) { return this[index]! || null; };
      return list;
    }
  });

  function offsetBox(element: TreeNode) {
    if (!element || typeof element.getBoundingClientRect !== 'function') {
      return {left: 0, top: 0, width: 0, height: 0};
    }
    var rect = element.getBoundingClientRect();
    var parent = element.offsetParent || element.parentElement;
    var left = rect.left;
    var top = rect.top;
    if (parent && typeof parent.getBoundingClientRect === 'function') {
      var prect = parent.getBoundingClientRect();
      left -= prect.left + (parent.clientLeft || 0);
      top -= prect.top + (parent.clientTop || 0);
    }
    return {left: left, top: top, width: rect.width, height: rect.height};
  }
  Object.defineProperty(Element.prototype, 'offsetParent', {
    configurable: true, enumerable: true,
    get: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return null;
      var ownPosition = styleValue(this, 'position').toLowerCase();
      var parent = this.parentElement;
      while (parent !== null && parent !== undefined) {
        if (parent.localName === 'foreignObject') return parent;
        var position = styleValue(parent, 'position').toLowerCase();
        if (ownPosition !== 'fixed' &&
            (position === 'absolute' || position === 'relative' ||
             position === 'fixed' || position === 'sticky' ||
             parent.localName === 'body' || parent.localName === 'html')) {
          return parent;
        }
        parent = parent.parentElement;
      }
      return null;
    }
  });
  ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop'].forEach(function (name) {
    var prop: keyof { left: number; top: number; width: number; height: number } = name === 'offsetWidth' ? 'width' : name === 'offsetHeight' ? 'height'
      : name === 'offsetLeft' ? 'left' : 'top';
    Object.defineProperty(Element.prototype, name, {
      configurable: true, enumerable: true,
      get: function () {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) return 0;
        var box = offsetBox(this);
        return Math.round(box[prop]!);
      }
    });
  });

  function clientSize(element: TreeNode, axis: string) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) return 0;
    if (element.localName === 'img' &&
        typeof globalThis.__zipImageNaturalSize === 'function') {
      var natural: Record<string, number> | null = null;
      try { natural = globalThis.__zipImageNaturalSize(element) as Record<string, number> | null; } catch (error) { natural = null; }
      if (natural !== null && natural !== undefined && natural[axis]! > 0) {
        var attribute = element.getAttribute(axis === 'width' ? 'width' : 'height');
        if (attribute === null || String(attribute).trim() === '') {
          return Math.round(natural[axis]!);
        }
      }
    }
    var box = elementClientRect(element);
    if (box === null) return 0;
    return Math.round(box[axis as keyof typeof box]! || 0);
  }
  ['clientWidth', 'clientHeight'].forEach(function (name) {
    var axis = name === 'clientWidth' ? 'width' : 'height';
    Object.defineProperty(Element.prototype, name, {
      configurable: true, enumerable: true,
      get: function () { return clientSize(this, axis); }
    });
  });

  var SCROLL = new WeakMap();
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')) {
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true, enumerable: true,
      get: function () {
        var doc = this && this.ownerDocument;
        if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
            typeof globalThis.scrollY === 'number') {
          return globalThis.scrollY;
        }
        var value = SCROLL.get(this);
        return value && typeof value.top === 'number' ? value.top : 0;
      },
      set: function (value) {
        var doc = this && this.ownerDocument;
        if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
            typeof globalThis.scrollTo === 'function') {
          globalThis.scrollTo(typeof globalThis.scrollX === 'number' ? globalThis.scrollX : 0,
            Number(value) || 0);
          return;
        }
        var state = SCROLL.get(this) || {top: 0, left: 0};
        state.top = Number(value) || 0;
        SCROLL.set(this, state);
      }
    });
  }
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')) {
    Object.defineProperty(Element.prototype, 'scrollLeft', {
      configurable: true, enumerable: true,
      get: function () {
        var doc = this && this.ownerDocument;
        if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
            typeof globalThis.scrollX === 'number') {
          return globalThis.scrollX;
        }
        var value = SCROLL.get(this);
        return value && typeof value.left === 'number' ? value.left : 0;
      },
      set: function (value) {
        var doc = this && this.ownerDocument;
        if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
            typeof globalThis.scrollTo === 'function') {
          globalThis.scrollTo(Number(value) || 0,
            typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0);
          return;
        }
        var state = SCROLL.get(this) || {top: 0, left: 0};
        state.left = Number(value) || 0;
        SCROLL.set(this, state);
      }
    });
  }
  function scrollExtent(element: TreeNode, axis: string) {
    var row = tableRow(element);
    var own = row.get(element);
    if (!own) return 0;
    return {x: own.x, y: own.y, width: 0, height: 0};
  }
  function tableRow(element: TreeNode) { return new Map(); }
  function scrollSize(element: TreeNode, horizontal: boolean) {
    var origin = layoutDocumentBoxes(element).get(element);
    var baseWidth = origin !== undefined ? origin.width : 0;
    var baseHeight = origin !== undefined ? origin.height : 0;
    var extent = 0;
    var all: ArrayLike<TreeNode> = typeof element.querySelectorAll === 'function'
      ? element.querySelectorAll('*') : [];
    for (var index = 0; index < all.length; index++) {
      var childBox = elementClientRect(all[index]!);
      if (childBox === null) continue;
      if (horizontal) {
        var right = childBox.x + childBox.width;
        var left = origin !== undefined ? origin.x : 0;
        if (right - left > extent) extent = right - left;
      } else {
        var bottom = childBox.y + childBox.height;
        var top = origin !== undefined ? origin.y : 0;
        if (bottom - top > extent) extent = bottom - top;
      }
    }
    return Math.max(horizontal ? baseWidth : baseHeight, extent);
  }
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')) {
    Object.defineProperty(Element.prototype, 'scrollWidth', {
      configurable: true, enumerable: true,
      get: function () { return scrollSize(this, true); }
    });
  }
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')) {
    Object.defineProperty(Element.prototype, 'scrollHeight', {
      configurable: true, enumerable: true,
      get: function () { return scrollSize(this, false); }
    });
  }
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true, enumerable: true, writable: true,
      value: function () {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
        var rect = elementClientRect(this);
        if (rect === null) return;
        var node = this.parentNode;
        while (node !== null && node !== undefined && node.nodeType === 1) {
          var overflow = styleValue(node, 'overflow');
          if (overflow === '') overflow = styleValue(node, 'overflow-y');
          if (/auto|scroll|hidden/.test(overflow)) {
            var ancestor = elementClientRect(node);
            if (ancestor !== null) {
              var state = SCROLL.get(node) || {top: 0, left: 0};
              state.top = rect.y - ancestor.y;
              SCROLL.set(node, state);
            }
          }
          node = node.parentNode;
        }
      }
    });
  }

  API.styleValue = styleValue as unknown as SvgGeometryAPI['styleValue'];
  API.parseCssLength = parseLength;
  API.layoutBoxes = layoutDocumentBoxes;
  API.viewportRect = viewportRect;
  API.elementClientRect = elementClientRect;
})();
