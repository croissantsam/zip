// Marker geometry, container unions, use references and getBBox installation.
(function () {
  'use strict';

  var API = globalThis.__zipSvgGeometryAPI;
  var SVG_NS = API.SVG_NS;
  var NUMBER = API.NUMBER;
  var boxOf = API.boxOf;
  var parseNumberText = API.parseNumberText;
  var attrLength = API.attrLength;
  var presentation = API.presentation;
  var isDisplayNone = API.isDisplayNone;
  var unionTwo = API.unionTwo;
  var translateBox = API.translateBox;
  var transformBox = API.transformBox;
  var elementTransform = API.elementTransform;
  var shapeGeometry = API.shapeGeometry;
  var shapeFillBox = API.shapeFillBox;
  var imageBox = API.imageBox;
  var foreignObjectBox = API.foreignObjectBox;
  var shapeStrokeBox = API.shapeStrokeBox;
  var parseNumbers = API.parseNumbers;
  var parseUrlId = API.parseUrlId;
  var findByPrefix = API.findByPrefix;
  var hrefOf = API.hrefOf;
  var findById = API.findById;
  var applyClipping = API.applyClipping;

  function markerContentBox(marker) {
    var children = marker.children;
    if (children === null || children === undefined) return null;
    var result = null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child.namespaceURI !== SVG_NS) continue;
      if (isDisplayNone(child)) continue;
      var box = shapeFillBox(child);
      if (box === null) continue;
      var matrix = elementTransform(child);
      if (matrix !== null) box = transformBox(box, matrix);
      result = unionTwo(result, box);
    }
    return result;
  }
  function markerInstanceBox(marker, anchor, strokeWidth) {
    var content = markerContentBox(marker);
    if (content === null) return null;
    var markerWidth = attrLength(marker, 'markerWidth', 3);
    var markerHeight = attrLength(marker, 'markerHeight', 3);
    var units = marker.getAttribute('markerUnits');
    var unitScale = units === 'userSpaceOnUse' ? 1 : strokeWidth;
    var viewportWidth = markerWidth * unitScale;
    var viewportHeight = markerHeight * unitScale;
    if (!(viewportWidth > 0) || !(viewportHeight > 0)) return null;
    var refX = attrLength(marker, 'refX', 0);
    var refY = attrLength(marker, 'refY', 0);
    var sx = 1, sy = 1, tx = 0, ty = 0;
    var viewBox = marker.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var values = parseNumbers(viewBox);
      if (values.length >= 4 && values[2] > 0 && values[3] > 0) {
        var aspect = marker.getAttribute('preserveAspectRatio') || 'xMidYMid meet';
        var scaleX = viewportWidth / values[2];
        var scaleY = viewportHeight / values[3];
        if (/none/i.test(aspect)) {
          sx = scaleX;
          sy = scaleY;
        } else {
          sx = sy = Math.min(scaleX, scaleY);
        }
        var align = 'xMidYMid';
        if (!/^\s*defer\b/i.test(aspect)) align = aspect.trim().split(/\s+/)[0] || 'xMidYMid';
        var alignX = /^xMin/i.test(align) ? 0 :
          (/^xMax/i.test(align) ? viewportWidth - values[2] * sx :
            (viewportWidth - values[2] * sx) / 2);
        var alignY = /YMin/i.test(align) ? 0 :
          (/YMax/i.test(align) ? viewportHeight - values[3] * sy :
            (viewportHeight - values[3] * sy) / 2);
        tx = alignX - values[0] * sx;
        ty = alignY - values[1] * sy;
      }
    }
    var mappedX = tx + content.x * sx;
    var mappedY = ty + content.y * sy;
    var refMapX = tx + refX * sx;
    var refMapY = ty + refY * sy;
    var box = boxOf(anchor.x + mappedX - refMapX,
                    anchor.y + mappedY - refMapY,
                    content.width * sx, content.height * sy);
    var orient = marker.getAttribute('orient');
    if (orient !== null && orient !== undefined) {
      var text = String(orient).trim();
      if (NUMBER.test(text)) {
        var angle = parseNumberText(text);
        if (angle !== null && angle !== 0) {
          var radians = angle * Math.PI / 180;
          var cos = Math.cos(radians), sin = Math.sin(radians);
          var matrix = [cos, sin, -sin, cos,
            anchor.x - cos * anchor.x + sin * anchor.y,
            anchor.y - sin * anchor.x - cos * anchor.y];
          return transformBox(box, matrix);
        }
      }
    }
    return box;
  }
  function markerBoxFor(element, fillBox) {
    var name = element.localName;
    if (name !== 'line' && name !== 'polyline' && name !== 'polygon' && name !== 'path') {
      return null;
    }
    var startValue = presentation(element, 'marker-start');
    var midValue = presentation(element, 'marker-mid');
    var endValue = presentation(element, 'marker-end');
    function empty(value) {
      return value === null || value === undefined || /^\s*none\s*$/i.test(String(value));
    }
    if (empty(startValue) && empty(midValue) && empty(endValue)) return null;
    var geometry = shapeGeometry(element);
    if (geometry === null || geometry === undefined) return null;
    var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
    if (strokeWidth === null || !(strokeWidth > 0)) strokeWidth = 1;
    var markers = [];
    function resolve(value) {
      if (empty(value)) return null;
      var id = parseUrlId(value);
      if (id === null) return null;
      var node = findById(element, id);
      if (node === null || node === undefined || node.localName !== 'marker') return null;
      return node;
    }
    var startMarker = resolve(startValue);
    var midMarker = resolve(midValue);
    var endMarker = resolve(endValue);
    var subpaths = geometry.subpaths || [];
    for (var si = 0; si < subpaths.length; si++) {
      var subpath = subpaths[si];
      if (subpath.segments.length === 0 || subpath.points.length < 2) continue;
      var points = subpath.points;
      if (startMarker !== null) {
        markers.push(markerInstanceBox(startMarker, points[0], strokeWidth));
      }
      if (midMarker !== null) {
        for (var pi = 1; pi < points.length - 1; pi++) {
          markers.push(markerInstanceBox(midMarker, points[pi], strokeWidth));
        }
      }
      if (endMarker !== null) {
        markers.push(markerInstanceBox(endMarker, points[points.length - 1], strokeWidth));
      }
    }
    var result = null;
    for (var index = 0; index < markers.length; index++) {
      result = unionTwo(result, markers[index]);
    }
    if (result === null) return null;
    return fillBox === null || fillBox === undefined ? result : unionTwo(fillBox, result);
  }

  function containerBox(element, options, env) {
    var target = null;
    var children = element.children;
    if (children === null || children === undefined) return null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child.namespaceURI !== SVG_NS) continue;
      if (isDisplayNone(child)) continue;
      var childBox = computeBox(child, options, env);
      if (childBox === null) continue;
      var matrix = elementTransform(child);
      if (matrix !== null) childBox = transformBox(childBox, matrix);
      target = unionTwo(target, childBox);
    }
    if (target === null) return null;
    return applyClipping(element, target, target, {x: 0, y: 0}, options);
  }

  function useBox(element, options, env) {
    if (env.useDepth > 10) return null;
    var href = hrefOf(element);
    var id = findByPrefix(href);
    if (id === null) return null;
    var target = findById(element, id);
    if (target === null || target === undefined) return null;
    var inner = computeBox(target, options, {useDepth: env.useDepth + 1});
    if (inner === null) return null;
    var matrix = elementTransform(target);
    if (matrix !== null) inner = transformBox(inner, matrix);
    var x = attrLength(element, 'x', 0);
    var y = attrLength(element, 'y', 0);
    var base = translateBox(inner, x, y);
    if (base === null) return null;
    return applyClipping(element, base, base, {x: x, y: y}, options);
  }

  function computeShapeBox(element, options) {
    var name = element.localName;
    var fillBox = null;
    if (name === 'text' || name === 'tspan' || name === 'textPath') {
      fillBox = globalThis.__zipSvgTextBox(element);
    } else if (name === 'image') {
      fillBox = imageBox(element);
    } else if (name === 'foreignObject') {
      fillBox = foreignObjectBox(element);
    } else {
      fillBox = shapeFillBox(element);
    }
    var result = null;
    if (options.fill) result = unionTwo(result, fillBox);
    if (options.stroke) result = unionTwo(result, shapeStrokeBox(element, fillBox));
    if (options.markers) {
      var markerBox = markerBoxFor(element, fillBox);
      if (markerBox !== null) result = unionTwo(result, markerBox);
    }
    if (result === null) return null;
    return applyClipping(element, result, fillBox, {x: 0, y: 0}, options);
  }

  function computeBox(element, options, env) {
    if (isDisplayNone(element)) return null;
    var name = element.localName;
    if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
      return containerBox(element, options, env);
    }
    if (name === 'use') return useBox(element, options, env);
    if (name === 'symbol' || name === 'defs' || name === 'clipPath' || name === 'mask') {
      return null;
    }
    return computeShapeBox(element, options);
  }

  function makeBBox(element, bboxOptions) {
    var options = {
      fill: bboxOptions && bboxOptions.fill !== undefined ? !!bboxOptions.fill : true,
      stroke: bboxOptions && bboxOptions.stroke !== undefined ? !!bboxOptions.stroke : false,
      markers: bboxOptions && bboxOptions.markers !== undefined ? !!bboxOptions.markers : false,
      clipped: bboxOptions && bboxOptions.clipped !== undefined ? !!bboxOptions.clipped : false
    };
    var box = computeBox(element, options, {useDepth: 0});
    if (box === null) box = boxOf(0, 0, 0, 0);
    return globalThis.__zipSvgMakeRect({
      x: box.x, y: box.y, width: box.width, height: box.height
    });
  }

  var previous = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
  Object.defineProperty(Element.prototype, 'getBBox', {
    configurable: true, enumerable: true, writable: true,
    value: function () {
      if (this !== null && typeof this === 'object' && this.namespaceURI === SVG_NS) {
        return makeBBox(this, arguments.length > 0 ? arguments[0] : undefined);
      }
      if (previous && typeof previous.value === 'function') {
        return previous.value.apply(this, arguments);
      }
      return undefined;
    }
  });
})();
