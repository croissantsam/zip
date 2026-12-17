// Layout boxes for SVG geometry transformations: HTML flow, positioned boxes
// and nested SVG/foreignObject boxes, in CSS pixels from the viewport origin.
(function () {
  'use strict';

  var API = globalThis.__zipSvgGeometryAPI;
  var SVG_NS = API.SVG_NS;
  var HTML_NS = 'http://www.w3.org/1999/xhtml';
  var parseNumberText = API.parseNumberText;

  var SKIP_HTML = {
    head: true, style: true, script: true, title: true, meta: true, link: true,
    template: true, base: true, param: true, source: true, track: true,
    datalist: true, area: true, noscript: true
  };
  var SKIP_SVG = {
    defs: true, symbol: true, clipPath: true, mask: true, marker: true,
    pattern: true, linearGradient: true, radialGradient: true, filter: true,
    style: true, script: true, title: true, desc: true, metadata: true,
    view: true
  };

  function getterOf(element) {
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    return view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle : globalThis.getComputedStyle;
  }
  var LAYOUT_SNAPSHOT_CACHE = new WeakMap();
  function layoutSnapshot(element) {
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
    var node = element;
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
  function styleValue(element, name) {
    var snapshot = layoutSnapshot(element);
    if (snapshot !== null) {
      var snapValue = snapshot[name];
      return snapValue === undefined || snapValue === null
        ? '' : String(snapValue).replace(/^\s+|\s+$/g, '');
    }
    var getter = getterOf(element);
    if (typeof getter !== 'function') return '';
    try {
      var declaration = getter(element);
      if (!declaration || typeof declaration.getPropertyValue !== 'function') return '';
      var value = declaration.getPropertyValue(name);
      return value === null || value === undefined ? '' : String(value).replace(/^\s+|\s+$/g, '');
    } catch (error) {
      return '';
    }
  }
  function parseLength(text, basis) {
    if (text === null || text === undefined) return null;
    var trimmed = String(text).replace(/^\s+|\s+$/g, '');
    if (trimmed === '' || trimmed.toLowerCase() === 'auto') return null;
    return parseNumberText(trimmed, basis);
  }
  function splitSides(text) {
    var words = String(text).replace(/^\s+|\s+$/g, '').split(/\s+/);
    if (words.length === 0 || words[0] === '') return [];
    if (words.length === 1) return [words[0], words[0], words[0], words[0]];
    if (words.length === 2) return [words[0], words[1], words[0], words[1]];
    if (words.length === 3) return [words[0], words[1], words[2], words[1]];
    return [words[0], words[1], words[2], words[3]];
  }
  function parseSides(element, prefix, basis, fallback) {
    var result = {top: fallback, right: fallback, bottom: fallback, left: fallback};
    var shorthand = styleValue(element, prefix);
    if (shorthand !== '') {
      var values = splitSides(shorthand);
      var names = ['top', 'right', 'bottom', 'left'];
      for (var index = 0; index < 4; index++) {
        var parsed = parseLength(values[index], basis);
        if (parsed !== null) result[names[index]] = parsed;
      }
    }
    for (var side = 0; side < 4; side++) {
      var name = ['top', 'right', 'bottom', 'left'][side];
      var single = styleValue(element, prefix + '-' + name);
      if (single !== '') {
        var value = parseLength(single, basis);
        if (value !== null) result[name] = value;
      }
    }
    return result;
  }
  function borderSides(element, basis) {
    var result = {top: 0, right: 0, bottom: 0, left: 0};
    var anyStyle = false;
    var styles = ['top', 'right', 'bottom', 'left'];
    var globalStyle = styleValue(element, 'border-style');
    if (globalStyle !== '' && !/^(none|hidden)$/i.test(globalStyle)) anyStyle = true;
    for (var index = 0; index < 4; index++) {
      var side = styles[index];
      var sideStyle = styleValue(element, 'border-' + side + '-style');
      if (sideStyle !== '' && !/^(none|hidden)$/i.test(sideStyle)) anyStyle = true;
    }
    if (!anyStyle) return result;
    var widths = parseSides(element, 'border-width', basis, 0);
    result.top = widths.top;
    result.right = widths.right;
    result.bottom = widths.bottom;
    result.left = widths.left;
    return result;
  }
  function hasMarginDeclaration(element) {
    var names = ['margin', 'margin-top', 'margin-right', 'margin-bottom',
                 'margin-left'];
    for (var index = 0; index < names.length; index++) {
      if (styleValue(element, names[index]) !== '') return true;
    }
    return false;
  }
  function isRendered(element) {
    if (!element || element.nodeType !== 1) return false;
    var name = element.localName || '';
    if (element.namespaceURI === SVG_NS) {
      if (SKIP_SVG[name]) return false;
    } else if (element.namespaceURI === HTML_NS) {
      if (SKIP_HTML[name]) return false;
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
  function svgSize(element, basisWidth, basisHeight, viewport, fullDefault) {
    var ratio = null;
    var viewBox = element.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var parts = String(viewBox).trim().split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = parseLength(parts[2], 0), vh = parseLength(parts[3], 0);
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
      width = ratio !== null ? height * ratio : (fullDefault ? viewport.width : 300);
    } else if (height === null) {
      height = ratio !== null ? width / ratio : (fullDefault ? viewport.height : 150);
    }
    return {width: Math.max(0, width), height: Math.max(0, height)};
  }
  function makeSvgBox(element, marginX, marginY, basisWidth, basisHeight,
                     viewport, fullDefault) {
    var margin = parseSides(element, 'margin', basisWidth, 0);
    var padding = parseSides(element, 'padding', basisWidth, 0);
    var border = borderSides(element, basisWidth);
    var size = svgSize(element, basisWidth, basisHeight, viewport, fullDefault);
    var x = marginX + margin.left;
    var y = marginY + margin.top;
    var width = size.width + padding.left + padding.right + border.left + border.right;
    var height = size.height + padding.top + padding.bottom + border.top + border.bottom;
    var box = {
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
  function flatElementChildren(element) {
    var root = element.shadowRoot !== null && element.shadowRoot !== undefined &&
      element.shadowRoot.childNodes ? element.shadowRoot : element;
    var nodes = root.childNodes;
    var out = [];
    if (!nodes) return out;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node.nodeType !== 1) continue;
      if (node.localName === 'slot' && typeof node.assignedNodes === 'function') {
        var assigned = [];
        try { assigned = node.assignedNodes({flatten: true}); } catch (error) { assigned = []; }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai].nodeType === 1) out.push(assigned[ai]);
        }
      } else {
        out.push(node);
      }
    }
    return out;
  }
  function htmlTextSize(element) {
    if (typeof globalThis.__zipSvgHtmlTextLayout !== 'function') return {width: 0, height: 0};
    try {
      var layout = globalThis.__zipSvgHtmlTextLayout(element);
      return layout || {width: 0, height: 0};
    } catch (error) {
      return {width: 0, height: 0};
    }
  }
  function outerHintWidth(element, basis) {
    if (element.namespaceURI === SVG_NS && element.localName === 'svg') {
      var margin = parseSides(element, 'margin', basis, 0);
      var padding = parseSides(element, 'padding', basis, 0);
      var border = borderSides(element, basis);
      var content = parseLength(styleValue(element, 'width'), basis);
      if (content === null) content = parseLength(element.getAttribute('width'), basis);
      if (content === null) content = 300;
      return margin.left + margin.right + padding.left + padding.right +
        border.left + border.right + Math.max(0, content);
    }
    if (element.namespaceURI === HTML_NS) {
      var ownMargin = parseSides(element, 'margin', basis, 0);
      var ownPadding = parseSides(element, 'padding', basis, 0);
      var ownBorder = borderSides(element, basis);
      var ownWidth = parseLength(styleValue(element, 'width'), basis);
      if (ownWidth === null) {
        ownWidth = 0;
        if (isInlineHtmlElement(element) &&
            typeof globalThis.__zipSvgHtmlInlineWidth === 'function') {
          ownWidth = globalThis.__zipSvgHtmlInlineWidth(element);
        } else {
          var children = flatElementChildren(element);
          for (var index = 0; index < children.length; index++) {
            if (!isRendered(children[index])) continue;
            ownWidth = Math.max(ownWidth, outerHintWidth(children[index], basis));
          }
          ownWidth = Math.max(ownWidth, htmlTextSize(element).width || 0);
        }
      }
      return ownMargin.left + ownMargin.right + ownPadding.left + ownPadding.right +
        ownBorder.left + ownBorder.right + Math.max(0, ownWidth);
    }
    return 0;
  }
  function addHtmlElement(element, elementBox, boxes, viewport, positionedAncestor) {
    boxes.set(element, elementBox);
    var ownPosition = styleValue(element, 'position').toLowerCase();
    var childPositioned = ownPosition === 'relative' || ownPosition === 'absolute' ||
      ownPosition === 'fixed' ? elementBox : positionedAncestor;
    var flowEnd = layoutHtmlChildren(element, elementBox,
      childPositioned, boxes, viewport);
    elementBox.contentHeight = Math.max(0, flowEnd - elementBox.contentY);
    if (elementBox.heightFixed === undefined || !elementBox.heightFixed) {
      elementBox.height = elementBox.contentHeight + elementBox.padding.top +
        elementBox.padding.bottom + elementBox.border.top + elementBox.border.bottom;
    }
    if (elementBox.paddingBox) {
      elementBox.paddingBox.height = elementBox.height -
        elementBox.border.top - elementBox.border.bottom;
    }
  }
  function objectSizing(element, parentBox, cssWidth, cssHeight, margin) {
    var root = null;
    try {
      var content = element.contentDocument;
      if (content !== null && content !== undefined) root = content.documentElement;
    } catch (error) {}
    if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg') return null;
    var ratio = null;
    var viewBox = root.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var parts = String(viewBox).trim().split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = parseLength(parts[2], 0), vh = parseLength(parts[3], 0);
        if (vw !== null && vh !== null && vw > 0 && vh > 0) ratio = vw / vh;
      }
    }
    var attrWidth = parseLength(root.getAttribute('width'), parentBox.contentWidth);
    var attrHeight = parseLength(root.getAttribute('height'), parentBox.contentHeight);
    var explicitWidth = cssWidth !== null ? cssWidth : attrWidth;
    var explicitHeight = cssHeight !== null ? cssHeight : attrHeight;
    var usedWidth, usedHeight;
    if (explicitWidth !== null && explicitHeight !== null) {
      usedWidth = explicitWidth;
      usedHeight = explicitHeight;
    } else if (explicitWidth !== null) {
      usedWidth = explicitWidth;
      usedHeight = ratio !== null ? usedWidth / ratio : 150;
    } else if (explicitHeight !== null) {
      usedHeight = explicitHeight;
      usedWidth = ratio !== null ? usedHeight * ratio : 300;
    } else if (ratio !== null) {
      usedWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right);
      usedHeight = usedWidth / ratio;
    } else {
      usedWidth = 300;
      usedHeight = 150;
    }
    return {width: Math.max(0, usedWidth), height: Math.max(0, usedHeight)};
  }
  function shiftBoxBy(box, dx, dy) {
    box.x += dx; box.y += dy;
    if (box.contentX !== undefined) box.contentX += dx;
    if (box.contentY !== undefined) box.contentY += dy;
    if (box.paddingBox) {
      box.paddingBox.x += dx; box.paddingBox.y += dy;
    }
  }
  function shiftSubtree(element, dx, dy, boxes) {
    var box = boxes.get(element);
    if (box !== undefined) shiftBoxBy(box, dx, dy);
    var children = element.children;
    if (!children) return;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (styleValue(child, 'position').toLowerCase() === 'fixed') continue;
      shiftSubtree(child, dx, dy, boxes);
    }
  }
  function layoutBlock(element, parentBox, flowY, positionedAncestor, boxes, viewport) {
    var basis = parentBox.contentWidth;
    var margin = parseSides(element, 'margin', basis, 0);
    if (element.namespaceURI === HTML_NS && element.localName === 'body' &&
        !hasMarginDeclaration(element)) {
      margin = {top: 8, right: 8, bottom: 8, left: 8};
    }
    var padding = parseSides(element, 'padding', basis, 0);
    var border = borderSides(element, basis);
    var position = styleValue(element, 'position').toLowerCase();
    if (position === '' && element.namespaceURI === HTML_NS &&
        element.localName === 'dialog') {
      position = 'absolute';
    }
    var absolute = position === 'absolute' || position === 'fixed';
    var width = parseLength(styleValue(element, 'width'), basis);
    var heightBasis = parentBox.contentHeight;
    var height = parseLength(styleValue(element, 'height'), heightBasis);
    var contentWidth;
    var borderX;
    var borderY;
    if (absolute) {
      var fixedContains = positionedAncestor !== null && positionedAncestor !== undefined &&
        positionedAncestor.kind === 'foreignObject';
      var cb = position === 'fixed' && !fixedContains ? viewport :
        (positionedAncestor ? positionedAncestor.paddingBox : viewport);
      heightBasis = cb.height;
      height = parseLength(styleValue(element, 'height'), heightBasis);
      var left = parseLength(styleValue(element, 'left'), cb.width);
      var top = parseLength(styleValue(element, 'top'), cb.height);
      if (left === null || top === null) {
        var inset = styleValue(element, 'inset');
        if (inset !== '') {
          var insetParts = splitSides(inset);
          if (left === null) left = parseLength(insetParts[3], cb.width);
          if (top === null) top = parseLength(insetParts[0], cb.height);
        }
      }
      if (left === null) left = 0;
      if (top === null) top = 0;
      borderX = cb.x + left + margin.left;
      borderY = cb.y + top + margin.top;
      if (width === null) {
        contentWidth = 0;
        var children = flatElementChildren(element);
        for (var index = 0; index < children.length; index++) {
          if (!isRendered(children[index])) continue;
          contentWidth = Math.max(contentWidth,
            outerHintWidth(children[index], cb.width));
        }
        if (element.namespaceURI === HTML_NS) {
          contentWidth = Math.max(contentWidth, htmlTextSize(element).width || 0);
        }
      } else {
        contentWidth = Math.max(0, width);
      }
    } else {
      borderX = parentBox.contentX + margin.left;
      borderY = flowY + margin.top;
      if (width === null) {
        contentWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right -
          padding.left - padding.right - border.left - border.right);
      } else {
        contentWidth = Math.max(0, width);
      }
    }
    if (element.namespaceURI === HTML_NS) {
      var maxWidthLimit = parseLength(styleValue(element, 'max-width'), basis);
      if (maxWidthLimit !== null && maxWidthLimit >= 0 && contentWidth > maxWidthLimit) {
        contentWidth = maxWidthLimit;
      }
      if (height !== null) {
        var maxHeightLimit = parseLength(styleValue(element, 'max-height'), heightBasis);
        if (maxHeightLimit !== null && maxHeightLimit >= 0 && height > maxHeightLimit) {
          height = maxHeightLimit;
        }
      }
    }
    if (element.namespaceURI === HTML_NS && element.localName === 'object') {
      var replacedObject = objectSizing(element, parentBox, width, height, margin);
      if (replacedObject !== null) {
        contentWidth = replacedObject.width;
        height = replacedObject.height;
      }
    }
    var box = {
      kind: 'block', element: element, x: borderX, y: borderY,
      width: contentWidth + padding.left + padding.right + border.left + border.right,
      height: 0, contentX: borderX + border.left + padding.left,
      contentY: borderY + border.top + padding.top,
      contentWidth: contentWidth, contentHeight: 0,
      margin: margin, padding: padding, border: border,
      heightFixed: height !== null
    };
    box.paddingBox = {
      x: borderX + border.left, y: borderY + border.top,
      width: box.width - border.left - border.right, height: 0
    };
    addHtmlElement(element, box, boxes, viewport, positionedAncestor);
    if (height !== null) {
      box.contentHeight = Math.max(0, height);
      box.height = height + padding.top + padding.bottom + border.top + border.bottom;
      box.paddingBox.height = box.height - border.top - border.bottom;
    }
    if (element.namespaceURI === HTML_NS && element.localName === 'dialog' &&
        absolute) {
      var hasLeft = styleValue(element, 'left') !== '' ||
        styleValue(element, 'inset') !== '' ||
        styleValue(element, 'inset-inline-start') !== '';
      var hasTop = styleValue(element, 'top') !== '' ||
        styleValue(element, 'inset') !== '' ||
        styleValue(element, 'inset-block-start') !== '';
      var modalDialog = typeof element.matches === 'function' &&
        element.matches(':modal') === true;
      var dialogDx = hasLeft ? 0 : (viewport.width - box.width) / 2 - box.x;
      var dialogDy = 0;
      if (!hasTop && modalDialog) {
        dialogDy = (viewport.height - box.height) / 2 - box.y;
      }
      if (dialogDx !== 0 || dialogDy !== 0) {
        shiftSubtree(element, dialogDx, dialogDy, boxes);
      }
    }
    if (position === 'relative') {
      var relLeft = parseLength(styleValue(element, 'left'), parentBox.contentWidth);
      var relRight = parseLength(styleValue(element, 'right'), parentBox.contentWidth);
      var relTop = parseLength(styleValue(element, 'top'), parentBox.contentHeight);
      var relBottom = parseLength(styleValue(element, 'bottom'), parentBox.contentHeight);
      var relDx = relLeft !== null ? relLeft : (relRight !== null ? -relRight : 0);
      var relDy = relTop !== null ? relTop : (relBottom !== null ? -relBottom : 0);
      if (relDx !== 0 || relDy !== 0) shiftSubtree(element, relDx, relDy, boxes);
    }
    return flowY + margin.top + box.height + margin.bottom;
  }
  function layoutSvgChildren(parent, parentBox, boxes, viewport) {
    var children = parent.children;
    if (!children) return;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child.namespaceURI !== SVG_NS || !isRendered(child)) continue;
      var name = child.localName;
      if (name !== 'svg' && name !== 'foreignObject') continue;
      var basisWidth = parentBox.contentWidth;
      var basisHeight = parentBox.contentHeight;
      var childX = parseLength(child.getAttribute('x'), basisWidth) || 0;
      var childY = parseLength(child.getAttribute('y'), basisHeight) || 0;
      if (name === 'svg') {
        var nested = makeSvgBox(child, parentBox.contentX + childX,
          parentBox.contentY + childY, basisWidth, basisHeight, viewport, false);
        boxes.set(child, nested);
        layoutSvgChildren(child, nested, boxes, viewport);
      } else {
        var margin = parseSides(child, 'margin', basisWidth, 0);
        var padding = parseSides(child, 'padding', basisWidth, 0);
        var border = borderSides(child, basisWidth);
        var width = parseLength(styleValue(child, 'width'), basisWidth);
        var height = parseLength(styleValue(child, 'height'), basisHeight);
        if (width === null) width = parseLength(child.getAttribute('width'), basisWidth);
        if (height === null) height = parseLength(child.getAttribute('height'), basisHeight);
        width = Math.max(0, width === null ? 0 : width);
        height = Math.max(0, height === null ? 0 : height);
        var x = parentBox.contentX + childX + margin.left;
        var y = parentBox.contentY + childY + margin.top;
        var foWidth = width + padding.left + padding.right + border.left + border.right;
        var foHeight = height + padding.top + padding.bottom + border.top + border.bottom;
        var fo = {
          kind: 'foreignObject', element: child, x: x, y: y,
          width: foWidth, height: foHeight,
          contentX: x + border.left + padding.left,
          contentY: y + border.top + padding.top,
          contentWidth: width, contentHeight: height,
          margin: margin, padding: padding, border: border
        };
        fo.paddingBox = {
          x: x + border.left, y: y + border.top,
          width: foWidth - border.left - border.right,
          height: foHeight - border.top - border.bottom
        };
        boxes.set(child, fo);
        layoutHtmlChildren(child, fo, fo, boxes, viewport);
      }
    }
  }
  var BLOCK_HTML = {
    div: true, p: true, ul: true, ol: true, li: true, h1: true, h2: true, h3: true,
    h4: true, h5: true, h6: true, section: true, article: true, header: true,
    footer: true, nav: true, main: true, aside: true, form: true, table: true,
    pre: true, blockquote: true, figure: true, figcaption: true, hr: true,
    fieldset: true, dl: true, dt: true, dd: true, address: true, details: true,
    summary: true, body: true, html: true, head: true, style: true, script: true
  };
  function isInlineHtmlElement(element) {
    if (element.namespaceURI !== HTML_NS) return false;
    var display = styleValue(element, 'display').toLowerCase();
    if (display === 'inline' || display === 'inline-block' ||
        display === 'inline-flex' || display === 'inline-grid') return true;
    if (display !== '') return false;
    return BLOCK_HTML[element.localName] !== true;
  }
  var INLINE_EDGE_CACHE = new WeakMap();
  function inlineEdges(child, basis) {
    var signature = (child.getAttribute('class') || '') + '\u0001' +
      (child.getAttribute('style') || '') + '\u0001' +
      (child.getAttribute('dir') || '') + '\u0001' + basis;
    var cached = INLINE_EDGE_CACHE.get(child);
    if (cached !== undefined && cached.signature === signature) return cached.edges;
    var edges = {
      margin: parseSides(child, 'margin', basis, 0),
      padding: parseSides(child, 'padding', basis, 0),
      border: borderSides(child, basis)
    };
    INLINE_EDGE_CACHE.set(child, {signature: signature, edges: edges});
    return edges;
  }
  function placeInlineHtml(child, parentBox, flowY, inlineCursor, positionedAncestor, boxes, viewport) {
    var basis = parentBox.contentWidth;
    var edges = inlineEdges(child, basis);
    var margin = edges.margin;
    var padding = edges.padding;
    var border = edges.border;
    var layout = typeof globalThis.__zipSvgHtmlTextLayout === 'function'
      ? globalThis.__zipSvgHtmlTextLayout(child) : {width: 0, height: 0};
    var contentWidth = Math.max(0, layout.width || 0);
    var contentHeight = Math.max(0, layout.height || 0);
    if (child.localName === 'object') {
      var cssWidth = parseLength(styleValue(child, 'width'), basis);
      var cssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
      var replaced = objectSizing(child, parentBox, cssWidth, cssHeight, margin);
      if (replaced !== null) {
        contentWidth = replaced.width;
        contentHeight = replaced.height;
      }
    } else if (child.localName === 'iframe' || child.localName === 'frame') {
      var frameWidth = parseLength(styleValue(child, 'width'), basis);
      var frameHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
      if (frameWidth === null) frameWidth = parseLength(child.getAttribute('width'), basis);
      if (frameHeight === null) frameHeight = parseLength(child.getAttribute('height'), parentBox.contentHeight);
      contentWidth = Math.max(0, frameWidth === null ? 300 : frameWidth);
      contentHeight = Math.max(0, frameHeight === null ? 150 : frameHeight);
    }
    var width = contentWidth + padding.left + padding.right + border.left + border.right;
    var height = contentHeight + padding.top + padding.bottom + border.top + border.bottom;
    var x = parentBox.contentX + inlineCursor + margin.left;
    var y = flowY + margin.top;
    var box = {
      kind: 'inline', element: child, x: x, y: y, width: width, height: height,
      contentX: x + border.left + padding.left,
      contentY: y + border.top + padding.top,
      contentWidth: contentWidth, contentHeight: contentHeight,
      margin: margin, padding: padding, border: border
    };
    box.paddingBox = {
      x: x + border.left, y: y + border.top,
      width: width - border.left - border.right,
      height: height - border.top - border.bottom
    };
    boxes.set(child, box);
    var childPosition = styleValue(child, 'position').toLowerCase();
    var childPositioned = childPosition === 'relative' ? box : positionedAncestor;
    layoutHtmlChildren(child, box, childPositioned, boxes, viewport);
    return margin.left + width + margin.right;
  }
  function layoutHtmlChildren(parent, parentBox, positionedAncestor, boxes, viewport) {
    var flowY = parentBox.contentY;
    var previousBottom = 0;
    var havePrevious = false;
    var inlineCursor = 0;
    var inlineHeight = 0;
    var children = flatElementChildren(parent);
    if (!children) return flowY;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (!isRendered(child)) continue;
      if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
        if (inlineHeight > 0) { flowY += inlineHeight; inlineCursor = 0; inlineHeight = 0; }
        var svgPosition = styleValue(child, 'position').toLowerCase();
        var svgX = parentBox.contentX;
        var svgY = flowY;
        if (svgPosition === 'absolute' || svgPosition === 'fixed') {
          var svgCb = svgPosition === 'fixed'
            ? viewport
            : (positionedAncestor ? positionedAncestor.paddingBox : viewport);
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
      } else if (child.namespaceURI === HTML_NS) {
        var childPosition = styleValue(child, 'position').toLowerCase();
        var childOutOfFlow = childPosition === 'absolute' || childPosition === 'fixed';
        if (!childOutOfFlow && isInlineHtmlElement(child)) {
          var advance = placeInlineHtml(child, parentBox, flowY, inlineCursor,
            positionedAncestor, boxes, viewport);
          inlineCursor += advance;
          var inlineBox = boxes.get(child);
          if (inlineBox !== undefined) {
            inlineHeight = Math.max(inlineHeight,
              inlineBox.height + inlineBox.margin.top + inlineBox.margin.bottom);
          }
          continue;
        }
        if (inlineHeight > 0) { flowY += inlineHeight; inlineCursor = 0; inlineHeight = 0; }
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
        var textNode = parent.childNodes[ti];
        if (textNode.nodeType === 3 && /\S/.test(String(textNode.data || textNode.textContent || ''))) {
          directText = true;
          break;
        }
      }
    }
    if (directText) {
      var textHeight = htmlTextSize(parent).height || 0;
      if (textHeight > 0) {
        if (inlineHeight > 0) {
          flowY += Math.max(inlineHeight, textHeight);
          inlineHeight = 0;
        } else {
          flowY += textHeight;
        }
      }
    }
    if (inlineHeight > 0) flowY += inlineHeight;
    return flowY;
  }
  var LAYOUT_CACHE = new WeakMap();
  var LAYOUT_ATTRS = ['width', 'height', 'x', 'y', 'rx', 'ry', 'cx', 'cy', 'r',
    'viewBox', 'preserveAspectRatio', 'transform', 'style', 'class', 'hidden',
    'open', 'popover',
    'display', 'position', 'top', 'left', 'right', 'bottom', 'margin',
    'padding', 'border', 'font', 'font-size'];
  function layoutSignature(root) {
    var parts = [];
    function walk(element) {
      if (element === null || element === undefined || element.nodeType !== 1) return;
      var name = element.localName || '';
      if (element.namespaceURI === HTML_NS && SKIP_HTML[name] && name !== 'style') return;
      if (element.namespaceURI === SVG_NS && SKIP_SVG[name] && name !== 'style') return;
      parts.push(name);
      if (typeof element.getAttribute === 'function') {
        for (var a = 0; a < LAYOUT_ATTRS.length; a++) {
          var value = element.getAttribute(LAYOUT_ATTRS[a]);
          if (value !== null && value !== undefined) parts.push(LAYOUT_ATTRS[a] + '=' + value);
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
      for (var c = 0; c < children.length; c++) walk(children[c]);
      parts.push(']');
    }
    walk(root);
    return parts.join('\u0001');
  }
  function layoutDocumentBoxes(target) {
    var document_ = target.ownerDocument || globalThis.document;
    var root = document_ && document_.documentElement;
    if (!root) return new Map();
    var viewport = viewportRect();
    var signature = viewport.width + 'x' + viewport.height + '|' + layoutSignature(root);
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
        rootBox = makeSvgBox(root, 0, 0, viewport.width, viewport.height,
          viewport, true);
      }
      boxes.set(root, rootBox);
      layoutSvgChildren(root, rootBox, boxes, viewport);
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
    boxes.set(root, htmlBox);
    layoutHtmlChildren(root, htmlBox, null, boxes, viewport);
    LAYOUT_CACHE.set(root, {signature: signature, boxes: boxes});
    return boxes;
  }

  function inSkippedSubtree(element) {
    var node = element;
    while (node && node.nodeType === 1) {
      var name = node.localName || '';
      if (node.namespaceURI === SVG_NS && SKIP_SVG[name]) return true;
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
  function clientRect(x, y, width, height) {
    return {
      x: x, y: y, width: width, height: height,
      top: y, left: x, right: x + width, bottom: y + height,
      toJSON: function () {
        return {x: this.x, y: this.y, width: this.width, height: this.height,
                top: this.top, left: this.left, right: this.right, bottom: this.bottom};
      }
    };
  }
  function transformedRect(box, matrix) {
    var points = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height]
    ];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var index = 0; index < points.length; index++) {
      var x = matrix.a * points[index][0] + matrix.c * points[index][1] + matrix.e;
      var y = matrix.b * points[index][0] + matrix.d * points[index][1] + matrix.f;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }
  function boxOf(x, y, width, height) {
    return {x: x, y: y, width: width, height: height};
  }
  function elementClientRect(element) {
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
        var matrix = API.parseCssTransform(transformText, resultBox);
        if (Array.isArray(matrix)) {
          matrix = {a: matrix[0], b: matrix[1], c: matrix[2],
                    d: matrix[3], e: matrix[4], f: matrix[5]};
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
              {a: svgMatrix[0], b: svgMatrix[1], c: svgMatrix[2],
               d: svgMatrix[3], e: svgMatrix[4], f: svgMatrix[5]});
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
      var matrix = element.getScreenCTM();
      if (matrix !== null && matrix !== undefined) {
        return transformedRect(local, matrix);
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
        if (this.namespaceURI === SVG_NS || this.namespaceURI === HTML_NS) {
          var box = elementClientRect(this);
          if (box === null) {
            var empty = [];
            empty.item = function (index) { return this[index] || null; };
            return empty;
          }
          var rect = clientRect(box.x, box.y, box.width, box.height);
          var list = [rect];
          list.item = function (index) { return this[index] || null; };
          return list;
        }
      }
      if (previousRects && typeof previousRects.value === 'function') {
        return previousRects.value.apply(this, arguments);
      }
      var list = [clientRect(0, 0, 0, 0)];
      list.item = function (index) { return this[index] || null; };
      return list;
    }
  });

  function offsetBox(element) {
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
    var prop = name === 'offsetWidth' ? 'width' : name === 'offsetHeight' ? 'height'
      : name === 'offsetLeft' ? 'left' : 'top';
    Object.defineProperty(Element.prototype, name, {
      configurable: true, enumerable: true,
      get: function () {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) return 0;
        var box = offsetBox(this);
        return Math.round(box[prop]);
      }
    });
  });

  function clientSize(element, axis) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) return 0;
    if (element.localName === 'img' &&
        typeof globalThis.__zipImageNaturalSize === 'function') {
      var natural = null;
      try { natural = globalThis.__zipImageNaturalSize(element); } catch (error) { natural = null; }
      if (natural !== null && natural !== undefined && natural[axis] > 0) {
        var attribute = element.getAttribute(axis === 'width' ? 'width' : 'height');
        if (attribute === null || String(attribute).trim() === '') {
          return Math.round(natural[axis]);
        }
      }
    }
    var box = elementClientRect(element);
    if (box === null) return 0;
    return Math.round(box[axis] || 0);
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
  function scrollExtent(element, axis) {
    var row = tableRow(element);
    var own = row.get(element);
    if (!own) return 0;
    return {x: own.x, y: own.y, width: 0, height: 0};
  }
  function tableRow(element) { return new Map(); }
  function scrollSize(element, horizontal) {
    var origin = layoutDocumentBoxes(element).get(element);
    var baseWidth = origin !== undefined ? origin.width : 0;
    var baseHeight = origin !== undefined ? origin.height : 0;
    var extent = 0;
    var all = typeof element.querySelectorAll === 'function'
      ? element.querySelectorAll('*') : [];
    for (var index = 0; index < all.length; index++) {
      var childBox = elementClientRect(all[index]);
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

  API.styleValue = styleValue;
  API.parseCssLength = parseLength;
  API.layoutBoxes = layoutDocumentBoxes;
  API.viewportRect = viewportRect;
  API.elementClientRect = elementClientRect;
})();
