// SVG transformation matrices: getCTM, getScreenCTM and CSS transforms.
(function () {
  'use strict';

  var API = globalThis.__zipSvgGeometryAPI;
  var SVG_NS = API.SVG_NS;
  var IDENTITY = [1, 0, 0, 1, 0, 0];
  var multiply = API.multiplyMatrix;
  function translate(x, y) {
    return [1, 0, 0, 1, x, y];
  }
  function scale(sx, sy) {
    return [sx, 0, 0, sy, 0, 0];
  }
  function rotate(radians) {
    var cos = Math.cos(radians), sin = Math.sin(radians);
    return [cos, sin, -sin, cos, 0, 0];
  }
  function about(matrix, originX, originY) {
    return multiply(translate(originX, originY),
      multiply(matrix, translate(-originX, -originY)));
  }
  function clean(value) {
    if (!Number.isFinite(value)) return value;
    var rounded = Math.round(value);
    return Math.abs(value - rounded) < 1e-12 ? (rounded === 0 ? 0 : rounded) : value;
  }
  function toMatrix(values) {
    var m = values.length >= 6 ? values : IDENTITY;
    return {a: clean(m[0]), b: clean(m[1]), c: clean(m[2]),
            d: clean(m[3]), e: clean(m[4]), f: clean(m[5])};
  }
  function matrixAngle(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i
      .exec(String(text).replace(/^\s+|\s+$/g, ''));
    if (match === null) return 0;
    var value = Number(match[1]);
    var unit = (match[2] || 'deg').toLowerCase();
    if (unit === 'rad') return value;
    if (unit === 'grad') return value * Math.PI / 200;
    if (unit === 'turn') return value * 2 * Math.PI;
    return value * Math.PI / 180;
  }
  function parseCssTransform(text, box) {
    if (text === null || text === undefined) return null;
    var source = String(text).replace(/^\s+|\s+$/g, '');
    if (source === '' || source.toLowerCase() === 'none') return null;
    var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
    var result = IDENTITY.slice();
    var found = false;
    var match;
    while ((match = pattern.exec(source)) !== null) {
      var name = match[1].toLowerCase();
      var args = match[2].replace(/^\s+|\s+$/g, '').split(/[\s,]+/)
        .filter(function (item) { return item !== ''; });
      var next = null;
      if (name === 'matrix' && args.length >= 6) {
        var values = args.slice(0, 6).map(Number);
        if (values.every(Number.isFinite)) next = values;
      } else if (name === 'translate' && args.length >= 1) {
        var tx = API.parseCssLength(args[0], box.width);
        var ty = args.length > 1 ? API.parseCssLength(args[1], box.height) : 0;
        if (tx !== null && ty !== null) next = translate(tx, ty);
      } else if (name === 'translatex' && args.length >= 1) {
        var txOnly = API.parseCssLength(args[0], box.width);
        if (txOnly !== null) next = translate(txOnly, 0);
      } else if (name === 'translatey' && args.length >= 1) {
        var tyOnly = API.parseCssLength(args[0], box.height);
        if (tyOnly !== null) next = translate(0, tyOnly);
      } else if (name === 'scale' && args.length >= 1) {
        var sx = Number(args[0]);
        var sy = args.length > 1 ? Number(args[1]) : sx;
        if (Number.isFinite(sx) && Number.isFinite(sy)) next = scale(sx, sy);
      } else if (name === 'scalex' && args.length >= 1) {
        var sxOnly = Number(args[0]);
        if (Number.isFinite(sxOnly)) next = scale(sxOnly, 1);
      } else if (name === 'scaley' && args.length >= 1) {
        var syOnly = Number(args[0]);
        if (Number.isFinite(syOnly)) next = scale(1, syOnly);
      } else if (name === 'rotate' && args.length >= 1) {
        next = rotate(matrixAngle(args[0]));
      } else if (name === 'skewx' && args.length >= 1) {
        next = [1, 0, Math.tan(matrixAngle(args[0])), 1, 0, 0];
      } else if (name === 'skewy' && args.length >= 1) {
        next = [1, Math.tan(matrixAngle(args[0])), 0, 1, 0, 0];
      } else if (name === 'skew' && args.length >= 1) {
        var ax = Math.tan(matrixAngle(args[0]));
        var ay = args.length > 1 ? Math.tan(matrixAngle(args[1])) : 0;
        next = [1, ay, ax, 1, 0, 0];
      }
      if (next !== null) {
        result = multiply(result, next);
        found = true;
      }
    }
    return found ? result : null;
  }
  function transformOrigin(element, reference) {
    var text = API.styleValue(element, 'transform-origin');
    var centerX = reference.x + reference.width / 2;
    var centerY = reference.y + reference.height / 2;
    if (text === '') return [centerX, centerY];
    var words = text.split(/\s+/);
    function coordinate(word, start, size, horizontal) {
      var lower = String(word).toLowerCase();
      if (lower === 'center') return start + size / 2;
      if (horizontal) {
        if (lower === 'left') return start;
        if (lower === 'right') return start + size;
      } else {
        if (lower === 'top') return start;
        if (lower === 'bottom') return start + size;
      }
      var value = API.parseCssLength(word, size);
      return value === null ? start + size / 2 : start + value;
    }
    var x = coordinate(words[0], reference.x, reference.width, true);
    var y = words.length > 1
      ? coordinate(words[1], reference.y, reference.height, false) : centerY;
    return [x, y];
  }
  function cssTransform(element, box) {
    var text = API.styleValue(element, 'transform');
    var base = parseCssTransform(text, box);
    if (base === null) return null;
    var transformBox = API.styleValue(element, 'transform-box').toLowerCase();
    var reference = transformBox === 'content-box'
      ? {x: box.contentX, y: box.contentY, width: box.contentWidth,
         height: box.contentHeight}
      : {x: box.x, y: box.y, width: box.width, height: box.height};
    var origin = transformOrigin(element, reference);
    return about(base, origin[0], origin[1]);
  }
  function viewBoxMatrix(element, box) {
    var text = element.getAttribute('viewBox');
    if (text === null || text === undefined) return IDENTITY.slice();
    var values = API.parseNumbers(text);
    if (values.length < 4) return IDENTITY.slice();
    var viewX = values[0], viewY = values[1];
    var viewWidth = values[2], viewHeight = values[3];
    if (!(viewWidth > 0) || !(viewHeight > 0)) return IDENTITY.slice();
    if (!(box.contentWidth > 0) || !(box.contentHeight > 0)) return IDENTITY.slice();
    var scaleX = box.contentWidth / viewWidth;
    var scaleY = box.contentHeight / viewHeight;
    var aspect = element.getAttribute('preserveAspectRatio') || 'xMidYMid meet';
    var trimmed = String(aspect).replace(/^\s+|\s+$/g, '').replace(/^defer\s+/i, '');
    var words = trimmed.split(/\s+/);
    var align = words[0] || 'xMidYMid';
    var slice = words.length > 1 && words[1].toLowerCase() === 'slice';
    if (align.toLowerCase() === 'none') {
      return [scaleX, 0, 0, scaleY, -viewX * scaleX, -viewY * scaleY];
    }
    var factor = slice ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
    var freeX = box.contentWidth - viewWidth * factor;
    var freeY = box.contentHeight - viewHeight * factor;
    var alignX = /^xMin/i.test(align) ? 0 : (/^xMax/i.test(align) ? freeX : freeX / 2);
    var alignY = /YMin/i.test(align) ? 0 : (/YMax/i.test(align) ? freeY : freeY / 2);
    return [factor, 0, 0, factor,
      alignX - viewX * factor, alignY - viewY * factor];
  }
  function nearestSvg(element) {
    var node = element;
    while (node && node.nodeType === 1) {
      if (node.namespaceURI === SVG_NS && node.localName === 'svg') return node;
      node = node.parentNode;
    }
    return null;
  }
  function animatedTransform(node, box) {
    if (typeof globalThis.__zipSvgAnimatedValue !== 'function') return null;
    var raw = null;
    try { raw = globalThis.__zipSvgAnimatedValue(node, 'transform'); } catch (error) { return null; }
    if (raw === null || raw === undefined || String(raw).trim() === '' ||
        String(raw).trim().toLowerCase() === 'none') return null;
    return parseCssTransform(String(raw), box || {x: 0, y: 0, width: 0, height: 0});
  }
  function attributeChain(target, svgRoot, boxes) {
    var chain = IDENTITY.slice();
    var node = target;
    while (node && node !== svgRoot && node.nodeType === 1) {
      if (node.namespaceURI === SVG_NS) {
        var transform = null;
        if (boxes) {
          var box = boxes.get(node);
          transform = animatedTransform(node, box !== undefined ? box : {x: 0, y: 0, width: 0, height: 0});
        }
        if (transform === null) transform = API.elementTransform(node);
        if (transform !== null) chain = multiply(transform, chain);
      }
      node = node.parentNode;
    }
    return chain;
  }
  function cssChain(svgRoot, boxes) {
    var chain = IDENTITY.slice();
    var node = svgRoot;
    while (node && node.nodeType === 1) {
      var box = boxes.get(node);
      if (box !== undefined) {
        var transform = cssTransform(node, box);
        if (transform !== null) chain = multiply(transform, chain);
      }
      node = node.parentNode;
    }
    return chain;
  }
  function screenMatrixFor(element) {
    var svgRoot = nearestSvg(element);
    if (svgRoot === null) return IDENTITY.slice();
    var boxes = API.layoutBoxes(element);
    var box = boxes.get(svgRoot);
    if (box === undefined) return IDENTITY.slice();
    var local = multiply(translate(box.contentX, box.contentY),
      viewBoxMatrix(svgRoot, box));
    var svgMatrix = multiply(cssChain(svgRoot, boxes), local);
    return multiply(svgMatrix, attributeChain(element, svgRoot, boxes));
  }
  function ctmFor(element) {
    var svgRoot = nearestSvg(element);
    if (svgRoot === null) return IDENTITY.slice();
    var boxes = API.layoutBoxes(element);
    var box = boxes.get(svgRoot);
    if (box === undefined) return IDENTITY.slice();
    return multiply(viewBoxMatrix(svgRoot, box),
      attributeChain(element, svgRoot, boxes));
  }

  function makeMatrix(values) {
    return globalThis.__zipSvgMakeMatrix(toMatrix(values));
  }
  function always() {
    return true;
  }
  API.installMethod('getCTM', always, function () {
    return makeMatrix(ctmFor(this));
  });
  API.installMethod('getScreenCTM', always, function () {
    return makeMatrix(screenMatrixFor(this));
  });

  API.parseCssTransform = parseCssTransform;
})();
