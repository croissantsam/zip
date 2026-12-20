// SVG fill hit testing: isPointInFill and shared point helpers.
(function () {
  'use strict';

  type SvgGeometryAPI = {
    SVG_NS: string;
    presentation: (element: unknown, name: string) => string | null | undefined;
    styleValue: (element: unknown, name: string) => string | null | undefined;
    isDisplayNone: (element: unknown) => boolean;
    screenMatrixFor: (element: unknown, boxes: unknown) => number[] | null | undefined;
    elementTransform: (element: unknown) => number[] | null | undefined;
    shapeGeometry: (element: unknown) => unknown;
    parseUrlId: (value: unknown) => string | null | undefined;
    findById: (element: unknown, id: string | null | undefined) => { localName: string } | null | undefined;
    layoutBoxes: (root: unknown) => Map<unknown, { x: number; y: number; width: number; height: number }>;
    pointInStrokeArea: (element: unknown, local: unknown) => boolean;
    installMethod: (name: string, covered: Function, fn: Function) => void;
    hitSupported?: Function;
    hitProperty?: Function;
    hitReadPoint?: Function;
    hitPointSegmentDistanceSquared?: Function;
  };
  var API = globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryAPI;
  var SVG_NS = API.SVG_NS;
  var presentation = API.presentation;
  var styleValue = API.styleValue;
  var GEOMETRY = {
    rect: true, circle: true, ellipse: true, line: true, path: true,
    polygon: true, polyline: true
  };

  function supported(element) {
    return GEOMETRY[element.localName] === true;
  }
  function property(element, name, fallback) {
    var value = styleValue(element, name);
    if (!value) value = presentation(element, name);
    if (value === null || value === undefined) return fallback;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    return text === '' ? fallback : text;
  }
  function readPoint(value) {
    if (value === null || value === undefined) return {x: 0, y: 0};
    var x = value.x === undefined ? 0 : Number(value.x);
    var y = value.y === undefined ? 0 : Number(value.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {x: x, y: y};
  }
  function boxTolerance(box) {
    if (!box) return 1e-7;
    var extent = Math.max(Math.abs(box.width), Math.abs(box.height));
    var offset = Math.max(Math.abs(box.x), Math.abs(box.y));
    return 1e-7 * Math.max(1, extent) + 1e-12 * offset;
  }

  function quadAt(segment, t) {
    var u = 1 - t;
    return {
      x: u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1,
      y: u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1
    };
  }
  function cubicAt(segment, t) {
    var u = 1 - t;
    return {
      x: u * u * u * segment.x0 + 3 * u * u * t * segment.c1x +
         3 * u * t * t * segment.c2x + t * t * t * segment.x1,
      y: u * u * u * segment.y0 + 3 * u * u * t * segment.c1y +
         3 * u * t * t * segment.c2y + t * t * t * segment.y1
    };
  }
  function arcAt(segment, t) {
    var angle = segment.theta1 + segment.delta * t;
    var cosA = Math.cos(angle), sinA = Math.sin(angle);
    return {
      x: segment.cx + segment.rx * cosA * segment.cosPhi -
         segment.ry * sinA * segment.sinPhi,
      y: segment.cy + segment.rx * cosA * segment.sinPhi +
         segment.ry * sinA * segment.cosPhi
    };
  }

  function flattenSubpath(subpath) {
    var segments = subpath.segments || [];
    if (segments.length === 0) return null;
    var points = [{x: segments[0].x0, y: segments[0].y0}];
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index];
      if (segment.type === 'line') {
        points.push({x: segment.x1, y: segment.y1});
        continue;
      }
      var count = segment.type === 'quad' ? 16 :
        (segment.type === 'cubic' ? 24 :
          Math.max(4, Math.ceil(Math.abs(segment.delta) / (Math.PI / 32))));
      for (var step = 1; step <= count; step++) {
        var t = step / count;
        var point = segment.type === 'arc' ? arcAt(segment, t) :
          (segment.type === 'quad' ? quadAt(segment, t) : cubicAt(segment, t));
        points.push(point);
      }
    }
    var first = points[0];
    var last = points[points.length - 1];
    if (last.x !== first.x || last.y !== first.y) {
      points.push({x: first.x, y: first.y});
    }
    return points.length >= 4 ? points : null;
  }
  function polygonHasArea(points) {
    var area = 0;
    var minX = points[0].x, maxX = minX;
    var minY = points[0].y, maxY = minY;
    for (var index = 0; index < points.length - 1; index++) {
      var first = points[index], second = points[index + 1];
      if (first.x < minX) minX = first.x;
      if (first.x > maxX) maxX = first.x;
      if (first.y < minY) minY = first.y;
      if (first.y > maxY) maxY = first.y;
      area += first.x * second.y - second.x * first.y;
    }
    var extent = Math.max(maxX - minX, maxY - minY);
    return extent > 0 &&
      Math.abs(area / 2) > 1e-12 * extent * extent;
  }
  function pointSegmentDistanceSquared(point, first, second) {
    var dx = second.x - first.x, dy = second.y - first.y;
    var length = dx * dx + dy * dy;
    var t = length > 0
      ? ((point.x - first.x) * dx + (point.y - first.y) * dy) / length : 0;
    t = Math.min(1, Math.max(0, t));
    var x = first.x + dx * t, y = first.y + dy * t;
    var ex = point.x - x, ey = point.y - y;
    return ex * ex + ey * ey;
  }
  function onPolygonEdge(points, point, tolerance) {
    var limit = tolerance * tolerance;
    for (var index = 0; index < points.length - 1; index++) {
      if (pointSegmentDistanceSquared(point, points[index],
                                      points[index + 1]) <= limit) {
        return true;
      }
    }
    return false;
  }
  function addFillCrossing(points, point, state) {
    for (var index = 0; index < points.length - 1; index++) {
      var x0 = points[index].x, y0 = points[index].y;
      var x1 = points[index + 1].x, y1 = points[index + 1].y;
      var cross = (x1 - x0) * (point.y - y0) -
        (point.x - x0) * (y1 - y0);
      if (y0 <= point.y) {
        if (y1 > point.y && cross > 0) state.winding++;
      } else if (y1 <= point.y && cross < 0) {
        state.winding--;
      }
      if ((y0 > point.y) !== (y1 > point.y)) {
        var intersection = x0 + (point.y - y0) * (x1 - x0) / (y1 - y0);
        if (point.x < intersection) state.crossings++;
      }
    }
  }
  function pointInFillGeometry(geometry, rule, point) {
    var subpaths = geometry.subpaths || [];
    var polygons = [];
    for (var index = 0; index < subpaths.length; index++) {
      var polygon = flattenSubpath(subpaths[index]);
      if (polygon !== null && polygonHasArea(polygon)) {
        polygons.push(polygon);
      }
    }
    if (polygons.length === 0) return false;
    var tolerance = boxTolerance(geometry.box);
    for (var edgeIndex = 0; edgeIndex < polygons.length; edgeIndex++) {
      if (onPolygonEdge(polygons[edgeIndex], point, tolerance)) return true;
    }
    var state = {winding: 0, crossings: 0};
    for (var polyIndex = 0; polyIndex < polygons.length; polyIndex++) {
      addFillCrossing(polygons[polyIndex], point, state);
    }
    if (rule.toLowerCase() === 'evenodd') return state.crossings % 2 === 1;
    return state.winding !== 0;
  }

  API.hitSupported = supported;
  API.hitProperty = property;
  API.hitReadPoint = readPoint;
  API.hitPointSegmentDistanceSquared = pointSegmentDistanceSquared;
  API.installMethod('isPointInFill', supported, function (value) {
    var point = readPoint(value);
    if (point === null) return false;
    var geometry = API.shapeGeometry(this);
    if (geometry === null) return false;
    var rule = property(this, 'fill-rule', 'nonzero');
    return pointInFillGeometry(geometry, rule, point);
  });

  var HTML_NS = 'http://www.w3.org/1999/xhtml';
  var SKIP_HIT = {
    defs: true, symbol: true, clipPath: true, mask: true, marker: true,
    pattern: true, linearGradient: true, radialGradient: true, filter: true,
    style: true, script: true, title: true, desc: true, metadata: true,
    view: true, foreignObject: true, switch: true
  };
