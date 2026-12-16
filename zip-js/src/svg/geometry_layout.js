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
  function styleValue(element, name) {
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
    return display !== 'none';
  }
  function viewportRect() {
    return {x: 0, y: 0, width: globalThis.innerWidth || 1024,
            height: globalThis.innerHeight || 768};
  }
  function svgSize(element, basisWidth, basisHeight, viewport, fullDefault) {
    var width = parseLength(styleValue(element, 'width'), basisWidth);
    var height = parseLength(styleValue(element, 'height'), basisHeight);
    if (width === null) width = parseLength(element.getAttribute('width'), basisWidth);
    if (height === null) height = parseLength(element.getAttribute('height'), basisHeight);
    if (width === null) width = fullDefault ? viewport.width : 300;
    if (height === null) height = fullDefault ? viewport.height : 150;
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
        var children = element.children;
        if (children) {
          for (var index = 0; index < children.length; index++) {
            if (!isRendered(children[index])) continue;
            ownWidth = Math.max(ownWidth, outerHintWidth(children[index], basis));
          }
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
    var absolute = position === 'absolute' || position === 'fixed';
    var width = parseLength(styleValue(element, 'width'), basis);
    var height = parseLength(styleValue(element, 'height'), basis);
    var contentWidth;
    var borderX;
    var borderY;
    if (absolute) {
      var cb = positionedAncestor ? positionedAncestor.paddingBox : viewport;
      var left = parseLength(styleValue(element, 'left'), cb.width);
      var top = parseLength(styleValue(element, 'top'), cb.height);
      if (left === null) left = 0;
      if (top === null) top = 0;
      borderX = cb.x + left + margin.left;
      borderY = cb.y + top + margin.top;
      if (width === null) {
        contentWidth = 0;
        var children = element.children;
        if (children) {
          for (var index = 0; index < children.length; index++) {
            if (!isRendered(children[index])) continue;
            contentWidth = Math.max(contentWidth,
              outerHintWidth(children[index], cb.width));
          }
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
        var fo = {
          kind: 'foreignObject', element: child, x: x, y: y,
          width: width + padding.left + padding.right + border.left + border.right,
          height: height + padding.top + padding.bottom + border.top + border.bottom,
          contentX: x + border.left + padding.left,
          contentY: y + border.top + padding.top,
          contentWidth: width, contentHeight: height,
          margin: margin, padding: padding, border: border
        };
        boxes.set(child, fo);
        layoutSvgChildren(child, fo, boxes, viewport);
      }
    }
  }
  function layoutHtmlChildren(parent, parentBox, positionedAncestor, boxes, viewport) {
    var flowY = parentBox.contentY;
    var children = parent.children;
    if (!children) return flowY;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (!isRendered(child)) continue;
      if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
        var svgBox = makeSvgBox(child, parentBox.contentX, flowY,
          parentBox.contentWidth, parentBox.contentHeight, viewport, false);
        boxes.set(child, svgBox);
        layoutSvgChildren(child, svgBox, boxes, viewport);
        flowY = flowY + svgBox.margin.top + svgBox.height + svgBox.margin.bottom;
      } else if (child.namespaceURI === HTML_NS) {
        flowY = layoutBlock(child, parentBox, flowY, positionedAncestor, boxes, viewport);
      }
    }
    return flowY;
  }
  function layoutDocumentBoxes(target) {
    var document_ = target.ownerDocument || globalThis.document;
    var root = document_ && document_.documentElement;
    if (!root) return new Map();
    var boxes = new Map();
    var viewport = viewportRect();
    if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
      var rootBox = makeSvgBox(root, 0, 0, viewport.width, viewport.height,
        viewport, true);
      boxes.set(root, rootBox);
      layoutSvgChildren(root, rootBox, boxes, viewport);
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
    return boxes;
  }

  API.styleValue = styleValue;
  API.parseCssLength = parseLength;
  API.layoutBoxes = layoutDocumentBoxes;
  API.viewportRect = viewportRect;
})();
