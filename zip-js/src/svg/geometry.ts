// Marker geometry, container unions, use references and getBBox installation.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface Point {
    x: number;
    y: number;
  }
  type Matrix = [number, number, number, number, number, number];
  interface SvgElement {
    namespaceURI: string | null;
    localName: string;
    children: SvgElement[] | null | undefined;
    getAttribute(name: string): string | null;
  }
  interface ShapeSegment {
    type: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    cx: number;
    cy: number;
    c1x: number;
    c1y: number;
    c2x: number;
    c2y: number;
    rx: number;
    ry: number;
    theta1: number;
    delta: number;
    cosPhi: number;
    sinPhi: number;
  }
  interface ShapeSubpath {
    segments: ShapeSegment[];
    points: Point[];
    closed?: boolean;
  }
  interface ShapeGeometry {
    subpaths?: ShapeSubpath[];
  }
  interface SegmentCopy {
    type: string;
    x0?: number;
    y0?: number;
    x1?: number;
    y1?: number;
    cx?: number;
    cy?: number;
    c1x?: number;
    c1y?: number;
    c2x?: number;
    c2y?: number;
  }
  interface SvgBox {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  interface BBoxOptions {
    fill?: boolean;
    stroke?: boolean;
    markers?: boolean;
    clipped?: boolean;
  }
  interface ComputeOptions {
    fill: boolean;
    stroke: boolean;
    markers: boolean;
    clipped: boolean;
  }
  interface Env {
    useDepth: number;
  }
  interface SvgGeometryApi {
    SVG_NS: string;
    NUMBER: RegExp;
    boxOf: (x: number, y: number, width: number, height: number) => SvgBox;
    parseNumberText: (text: unknown) => number | null;
    attrLength: (element: unknown, name: string, fallback: number) => number;
    presentation: (element: unknown, name: string) => unknown;
    isDisplayNone: (element: unknown) => boolean;
    unionTwo: (a: SvgBox | null | undefined, b: SvgBox | null | undefined) => SvgBox | null;
    translateBox: (box: SvgBox, x: number, y: number) => SvgBox | null;
    transformBox: (box: SvgBox, matrix: Matrix) => SvgBox;
    elementTransform: (element: unknown) => Matrix | null;
    shapeGeometry: (element: unknown) => ShapeGeometry | null;
    shapeFillBox: (element: unknown) => SvgBox | null;
    imageBox: (element: unknown) => SvgBox | null;
    foreignObjectBox: (element: unknown) => SvgBox | null;
    shapeStrokeBox: (element: unknown, fillBox?: unknown) => SvgBox | null;
    parseNumbers: (text: unknown) => number[];
    parseUrlId: (value: unknown) => string | null;
    findByPrefix: (href: string) => string | null;
    hrefOf: (element: unknown) => string;
    findById: (element: unknown, id: string) => SvgElement | null | undefined;
    applyClipping: (element: unknown, ...args: unknown[]) => SvgBox | null;
    transformGeometry: (geometry: ShapeGeometry, matrix: Matrix) => ShapeGeometry;
  }
  var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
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

  function markerContentBox(marker: SvgElement): SvgBox | null {
    var children = marker.children;
    if (children === null || children === undefined) return null;
    var result: SvgBox | null = null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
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
  function markerInstanceBox(
    marker: SvgElement,
    anchor: Point,
    strokeWidth: number,
  ): SvgBox | null {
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
    var sx = 1,
      sy = 1,
      tx = 0,
      ty = 0;
    var viewBox = marker.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var values = parseNumbers(viewBox);
      if (values.length >= 4 && values[2]! > 0 && values[3]! > 0) {
        var aspect = marker.getAttribute('preserveAspectRatio') || 'xMidYMid meet';
        var scaleX = viewportWidth / values[2]!;
        var scaleY = viewportHeight / values[3]!;
        if (/none/i.test(aspect)) {
          sx = scaleX;
          sy = scaleY;
        } else {
          sx = sy = Math.min(scaleX, scaleY);
        }
        var align = 'xMidYMid';
        if (!/^\s*defer\b/i.test(aspect)) align = aspect.trim().split(/\s+/)[0] || 'xMidYMid';
        var alignX = /^xMin/i.test(align)
          ? 0
          : /^xMax/i.test(align)
            ? viewportWidth - values[2]! * sx
            : (viewportWidth - values[2]! * sx) / 2;
        var alignY = /YMin/i.test(align)
          ? 0
          : /YMax/i.test(align)
            ? viewportHeight - values[3]! * sy
            : (viewportHeight - values[3]! * sy) / 2;
        tx = alignX - values[0]! * sx;
        ty = alignY - values[1]! * sy;
      }
    }
    var mappedX = tx + content.x * sx;
    var mappedY = ty + content.y * sy;
    var refMapX = tx + refX * sx;
    var refMapY = ty + refY * sy;
    var box = boxOf(
      anchor.x + mappedX - refMapX,
      anchor.y + mappedY - refMapY,
      content.width * sx,
      content.height * sy,
    );
    var orient = marker.getAttribute('orient');
    if (orient !== null && orient !== undefined) {
      var text = String(orient).trim();
      if (NUMBER.test(text)) {
        var angle = parseNumberText(text);
        if (angle !== null && angle !== 0) {
          var radians = (angle * Math.PI) / 180;
          var cos = Math.cos(radians),
            sin = Math.sin(radians);
          var matrix: Matrix = [
            cos,
            sin,
            -sin,
            cos,
            anchor.x - cos * anchor.x + sin * anchor.y,
            anchor.y - sin * anchor.x - cos * anchor.y,
          ];
          return transformBox(box, matrix);
        }
      }
    }
    return box;
  }
  function markerBoxFor(element: SvgElement, fillBox: SvgBox | null | undefined): SvgBox | null {
    var name = element.localName;
    if (name !== 'line' && name !== 'polyline' && name !== 'polygon' && name !== 'path') {
      return null;
    }
    var startValue = presentation(element, 'marker-start');
    var midValue = presentation(element, 'marker-mid');
    var endValue = presentation(element, 'marker-end');
    function empty(value: unknown) {
      return value === null || value === undefined || /^\s*none\s*$/i.test(String(value));
    }
    if (empty(startValue) && empty(midValue) && empty(endValue)) return null;
    var geometry = shapeGeometry(element);
    if (geometry === null || geometry === undefined) return null;
    var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
    if (strokeWidth === null || !(strokeWidth > 0)) strokeWidth = 1;
    var markers: Array<SvgBox | null> = [];
    function resolve(value: unknown): SvgElement | null {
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
      var subpath = subpaths[si]!;
      if (subpath.segments.length === 0 || subpath.points.length < 2) continue;
      var points = subpath.points;
      if (startMarker !== null) {
        markers.push(markerInstanceBox(startMarker, points[0]!, strokeWidth));
      }
      if (midMarker !== null) {
        for (var pi = 1; pi < points.length - 1; pi++) {
          markers.push(markerInstanceBox(midMarker, points[pi]!, strokeWidth));
        }
      }
      if (endMarker !== null) {
        markers.push(markerInstanceBox(endMarker, points[points.length - 1]!, strokeWidth));
      }
    }
    var result: SvgBox | null = null;
    for (var index = 0; index < markers.length; index++) {
      result = unionTwo(result, markers[index]);
    }
    if (result === null) return null;
    return fillBox === null || fillBox === undefined ? result : unionTwo(fillBox, result);
  }

  function containerBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
    var target: SvgBox | null = null;
    var children = element.children;
    if (children === null || children === undefined) return null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.namespaceURI !== SVG_NS) continue;
      if (isDisplayNone(child)) continue;
      var childBox = computeBox(child, options, env);
      if (childBox === null) continue;
      var matrix = elementTransform(child);
      if (matrix !== null) childBox = transformBox(childBox, matrix);
      target = unionTwo(target, childBox);
    }
    if (target === null) return null;
    return applyClipping(element, target, target, { x: 0, y: 0 }, options);
  }

  function useBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
    if (env.useDepth > 10) return null;
    var href = hrefOf(element);
    var id = findByPrefix(href);
    if (id === null) return null;
    var target = findById(element, id);
    if (target === null || target === undefined) return null;
    var inner = computeBox(target, options, { useDepth: env.useDepth + 1 });
    if (inner === null) return null;
    var matrix = elementTransform(target);
    if (matrix !== null) inner = transformBox(inner, matrix);
    var x = attrLength(element, 'x', 0);
    var y = attrLength(element, 'y', 0);
    var base = translateBox(inner, x, y);
    if (base === null) return null;
    return applyClipping(element, base, base, { x: x, y: y }, options);
  }

  function computeShapeBox(element: SvgElement, options: ComputeOptions): SvgBox | null {
    var name = element.localName;
    var fillBox: SvgBox | null = null;
    if (name === 'text' || name === 'tspan' || name === 'textPath') {
      fillBox = zipHost.__zipSvgTextBox(element) as SvgBox | null;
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
    return applyClipping(element, result, fillBox, { x: 0, y: 0 }, options);
  }

  function computeBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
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

  function makeBBox(element: SvgElement, bboxOptions: BBoxOptions | undefined) {
    var options: ComputeOptions = {
      fill: bboxOptions && bboxOptions.fill !== undefined ? !!bboxOptions.fill : true,
      stroke: bboxOptions && bboxOptions.stroke !== undefined ? !!bboxOptions.stroke : false,
      markers: bboxOptions && bboxOptions.markers !== undefined ? !!bboxOptions.markers : false,
      clipped: bboxOptions && bboxOptions.clipped !== undefined ? !!bboxOptions.clipped : false,
    };
    var box = computeBox(element, options, { useDepth: 0 });
    if (box === null) box = boxOf(0, 0, 0, 0);
    return zipHost.__zipSvgMakeRect({
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    });
  }

  function intersectBoxes(
    a: SvgBox | null | undefined,
    b: SvgBox | null | undefined,
  ): SvgBox | null {
    if (a === null || a === undefined || b === null || b === undefined) return null;
    var x = Math.max(a.x, b.x);
    var y = Math.max(a.y, b.y);
    var right = Math.min(a.x + a.width, b.x + b.width);
    var bottom = Math.min(a.y + a.height, b.y + b.height);
    if (right <= x || bottom <= y) return null;
    return boxOf(x, y, right - x, bottom - y);
  }
  function multiplyMatrix2(first: Matrix, second: Matrix): Matrix {
    return [
      first[0] * second[0] + first[2] * second[1],
      first[1] * second[0] + first[3] * second[1],
      first[0] * second[2] + first[2] * second[3],
      first[1] * second[2] + first[3] * second[3],
      first[0] * second[4] + first[2] * second[5] + first[4],
      first[1] * second[4] + first[3] * second[5] + first[5],
    ];
  }
  function lineIntersectsRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rect: SvgBox,
  ): boolean {
    var t0 = 0,
      t1 = 1;
    var dx = x2 - x1,
      dy = y2 - y1;
    function clip(p: number, q: number): boolean {
      if (p === 0) return q >= 0;
      var r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    }
    return (
      clip(-dx, x1 - rect.x) &&
      clip(dx, rect.x + rect.width - x1) &&
      clip(-dy, y1 - rect.y) &&
      clip(dy, rect.y + rect.height - y1)
    );
  }
  function geometryIntersectsRect(
    geometry: ShapeGeometry | null | undefined,
    rect: SvgBox,
  ): boolean {
    if (geometry === null || geometry === undefined) return false;
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s]!.segments || [];
      for (var i = 0; i < segments.length; i++) {
        var segment = segments[i]!;
        var steps = segment.type === 'line' ? 1 : 24;
        var prevX = segment.x0,
          prevY = segment.y0;
        for (var step = 1; step <= steps; step++) {
          var t = step / steps;
          var x: number, y: number;
          if (segment.type === 'line') {
            x = segment.x1;
            y = segment.y1;
          } else if (segment.type === 'arc') {
            var angle = segment.theta1 + segment.delta * t;
            var cosA = Math.cos(angle),
              sinA = Math.sin(angle);
            x =
              segment.cx + segment.rx * cosA * segment.cosPhi - segment.ry * sinA * segment.sinPhi;
            y =
              segment.cy + segment.rx * cosA * segment.sinPhi + segment.ry * sinA * segment.cosPhi;
          } else if (segment.type === 'quad') {
            var u = 1 - t;
            x = u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1;
            y = u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1;
          } else {
            var w = 1 - t;
            x =
              w * w * w * segment.x0 +
              3 * w * w * t * segment.c1x +
              3 * w * t * t * segment.c2x +
              t * t * t * segment.x1;
            y =
              w * w * w * segment.y0 +
              3 * w * w * t * segment.c1y +
              3 * w * t * t * segment.c2y +
              t * t * t * segment.y1;
          }
          if (lineIntersectsRect(prevX, prevY, x, y, rect)) return true;
          prevX = x;
          prevY = y;
        }
      }
    }
    return false;
  }
  function clipBoxOf(element: SvgElement): SvgBox | null {
    var clipPath = presentation(element, 'clip-path');
    if (clipPath === null || clipPath === undefined) return null;
    var text = String(clipPath).trim();
    if (text === '' || text.toLowerCase() === 'none') return null;
    var id = parseUrlId(text);
    if (id === null) return null;
    var node = findById(element, id);
    if (node === null || node === undefined) return null;
    var result: SvgBox | null = null;
    var children = node.children;
    if (children === null || children === undefined) return null;
    for (var i = 0; i < children.length; i++) {
      var child = children[i]!;
      if (child.namespaceURI !== SVG_NS || isDisplayNone(child)) continue;
      var box = computeShapeBox(child, {
        fill: true,
        stroke: false,
        markers: false,
        clipped: false,
      });
      if (box === null) continue;
      var matrix = elementTransform(child);
      if (matrix !== null) box = transformBox(box, matrix);
      result = unionTwo(result, box);
    }
    return result;
  }
  var TRANSPARENT: Record<string, boolean> = { none: true, transparent: true };
  function elementIntersectsRect(element: SvgElement, rect: SvgBox, matrix: Matrix): boolean {
    if (element.namespaceURI !== SVG_NS) return false;
    var name = element.localName;
    if (isDisplayNone(element)) return false;
    if (
      name === 'defs' ||
      name === 'clipPath' ||
      name === 'mask' ||
      name === 'pattern' ||
      name === 'marker' ||
      name === 'linearGradient' ||
      name === 'radialGradient' ||
      name === 'filter' ||
      name === 'symbol' ||
      name === 'style' ||
      name === 'script'
    ) {
      return false;
    }
    var ownTransform = elementTransform(element);
    var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
    if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
      var children = element.children;
      if (children === null || children === undefined) return false;
      for (var c = 0; c < children.length; c++) {
        var child = children[c]!;
        if (child.namespaceURI !== SVG_NS) continue;
        if (isDisplayNone(child)) continue;
        if (elementIntersectsRect(child, rect, childMatrix)) return true;
      }
      return false;
    }
    var box = computeBox(
      element,
      { fill: true, stroke: false, markers: false, clipped: true },
      { useDepth: 0 },
    );
    if (box === null) return false;
    if (ownTransform !== null) box = transformBox(box, ownTransform);
    box = transformBox(box, matrix);
    var clipped = clipBoxOf(element);
    if (clipped !== null) {
      if (clipped.width * clipped.height <= 0) return false;
      box = intersectBoxes(box, clipped);
      if (box === null) return false;
    }
    var overlap = intersectBoxes(box, rect);
    if (overlap === null) return false;
    var fill = presentation(element, 'fill');
    var stroke = presentation(element, 'stroke');
    var fillNone = fill !== null && TRANSPARENT[String(fill).trim().toLowerCase()] === true;
    var strokeNone =
      stroke === null ||
      stroke === undefined ||
      TRANSPARENT[String(stroke).trim().toLowerCase()] === true;
    if (fillNone && strokeNone) return false;
    if (
      (name === 'path' || name === 'line' || name === 'polyline' || name === 'polygon') &&
      fillNone
    ) {
      var geometry = shapeGeometry(element);
      if (geometry === null) return false;
      if (ownTransform !== null) geometry = transformGeometry(geometry, ownTransform);
      if (
        matrix[0] !== 1 ||
        matrix[1] !== 0 ||
        matrix[2] !== 0 ||
        matrix[3] !== 1 ||
        matrix[4] !== 0 ||
        matrix[5] !== 0
      ) {
        geometry = transformGeometry(geometry, matrix);
      }
      return geometryIntersectsRect(geometry, rect);
    }
    return true;
  }
  function pointMatrix(matrix: Matrix, x: number, y: number): Point {
    return {
      x: matrix[0] * x + matrix[2] * y + matrix[4],
      y: matrix[1] * x + matrix[3] * y + matrix[5],
    };
  }
  function transformGeometry(geometry: ShapeGeometry, matrix: Matrix): ShapeGeometry {
    var subpaths = geometry.subpaths || [];
    var out: Array<{ points: Point[]; segments: SegmentCopy[]; closed: boolean | undefined }> = [];
    for (var s = 0; s < subpaths.length; s++) {
      var sub = subpaths[s]!;
      var next = { points: [] as Point[], segments: [] as SegmentCopy[], closed: sub.closed };
      for (var i = 0; i < sub.segments.length; i++) {
        var seg = sub.segments[i]!;
        var copy: SegmentCopy = { type: seg.type };
        if (seg.type === 'line') {
          var p0 = pointMatrix(matrix, seg.x0, seg.y0);
          var p1 = pointMatrix(matrix, seg.x1, seg.y1);
          copy.x0 = p0.x;
          copy.y0 = p0.y;
          copy.x1 = p1.x;
          copy.y1 = p1.y;
        } else if (seg.type === 'arc') {
          var start = { x: seg.x0, y: seg.y0 },
            end = { x: seg.x1, y: seg.y1 };
          var a0 = pointMatrix(matrix, start.x, start.y);
          var a1 = pointMatrix(matrix, end.x, end.y);
          copy.type = 'line';
          copy.x0 = a0.x;
          copy.y0 = a0.y;
          copy.x1 = a1.x;
          copy.y1 = a1.y;
        } else if (seg.type === 'quad') {
          var q0 = pointMatrix(matrix, seg.x0, seg.y0);
          var q1 = pointMatrix(matrix, seg.cx, seg.cy);
          var q2 = pointMatrix(matrix, seg.x1, seg.y1);
          copy.x0 = q0.x;
          copy.y0 = q0.y;
          copy.cx = q1.x;
          copy.cy = q1.y;
          copy.x1 = q2.x;
          copy.y1 = q2.y;
        } else {
          var c0 = pointMatrix(matrix, seg.x0, seg.y0);
          var c1 = pointMatrix(matrix, seg.c1x, seg.c1y);
          var c2 = pointMatrix(matrix, seg.c2x, seg.c2y);
          var c3 = pointMatrix(matrix, seg.x1, seg.y1);
          copy.x0 = c0.x;
          copy.y0 = c0.y;
          copy.c1x = c1.x;
          copy.c1y = c1.y;
          copy.c2x = c2.x;
          copy.c2y = c2.y;
          copy.x1 = c3.x;
          copy.y1 = c3.y;
        }
        next.segments.push(copy);
      }
      out.push(next);
    }
    return { subpaths: out } as unknown as ShapeGeometry;
  }
  function checkNodeIntersection(element: SvgElement, rect: SvgBox, matrix: Matrix): boolean {
    if (element.namespaceURI !== SVG_NS) return false;
    var name = element.localName;
    if (isDisplayNone(element)) return false;
    var ownTransform = elementTransform(element);
    var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
    if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
      var children = element.children;
      if (children === null || children === undefined) return false;
      var rendered = 0;
      for (var c = 0; c < children.length; c++) {
        var child = children[c]!;
        if (child.namespaceURI !== SVG_NS) continue;
        if (isDisplayNone(child)) continue;
        if (
          child.localName === 'defs' ||
          child.localName === 'clipPath' ||
          child.localName === 'mask' ||
          child.localName === 'style' ||
          child.localName === 'script'
        )
          continue;
        rendered++;
        if (!checkNodeIntersection(child, rect, childMatrix)) return false;
      }
      return rendered > 0;
    }
    var box = computeBox(
      element,
      { fill: true, stroke: false, markers: false, clipped: true },
      { useDepth: 0 },
    );
    if (box === null) return false;
    if (ownTransform !== null) box = transformBox(box, ownTransform);
    box = transformBox(box, matrix);
    return intersectBoxes(box, rect) !== null;
  }
  function rectOf(value: unknown): SvgBox | null {
    if (value === null || value === undefined) return null;
    return {
      x: Number((value as { x?: unknown }).x) || 0,
      y: Number((value as { y?: unknown }).y) || 0,
      width: Number((value as { width?: unknown }).width) || 0,
      height: Number((value as { height?: unknown }).height) || 0,
    };
  }
  function collectIntersections(
    node: SvgElement | null | undefined,
    rect: SvgBox,
    matrix: Matrix,
    reference: SvgElement,
    result: SvgElement[],
  ): void {
    if (node === null || node === undefined || node.namespaceURI !== SVG_NS) return;
    var name = node.localName;
    if (
      name === 'defs' ||
      name === 'clipPath' ||
      name === 'mask' ||
      name === 'pattern' ||
      name === 'marker' ||
      name === 'linearGradient' ||
      name === 'radialGradient' ||
      name === 'filter' ||
      name === 'symbol' ||
      name === 'style' ||
      name === 'script'
    ) {
      return;
    }
    if (isDisplayNone(node)) return;
    var ownTransform = elementTransform(node);
    var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
    var isContainer = name === 'g' || name === 'svg' || name === 'a' || name === 'switch';
    if (!isContainer && node !== reference) {
      var pointerEvents = presentation(node, 'pointer-events');
      if (
        pointerEvents !== null &&
        pointerEvents !== undefined &&
        String(pointerEvents).trim().toLowerCase() === 'none'
      ) {
        return;
      }
      if (elementIntersectsRect(node, rect, matrix)) result.push(node);
    }
    if (!isContainer && name !== 'use') return;
    var children = node.children;
    if (children === null || children === undefined) return;
    for (var i = 0; i < children.length; i++) {
      var child = children[i]!;
      if (child.namespaceURI !== SVG_NS) continue;
      collectIntersections(child, rect, childMatrix, reference, result);
    }
  }
  function getIntersectionList(
    svg: SvgElement,
    rect: unknown,
    referenceElement: SvgElement | null | undefined,
  ): SvgElement[] {
    var query = rectOf(rect);
    if (query === null) return [];
    var root = referenceElement === null || referenceElement === undefined ? svg : referenceElement;
    if (root === null || root === undefined) return [];
    var result: SvgElement[] = [];
    collectIntersections(root, query, [1, 0, 0, 1, 0, 0], root, result);
    return result;
  }
  function namedOperation(
    name: string,
    length: number,
    body: (this: unknown, ...args: unknown[]) => unknown,
  ): (this: unknown, ...args: unknown[]) => unknown {
    var wrapper = function (this: unknown) {
      if (arguments.length < length) {
        throw new TypeError(name + ' needs ' + length + ' arguments.');
      }
      return body.apply(this, arguments as unknown as unknown[]);
    };
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    return wrapper;
  }
  function svgRoot(element: unknown): SvgElement {
    if (
      element === null ||
      typeof element !== 'object' ||
      (element as SvgElement).namespaceURI !== SVG_NS ||
      (element as SvgElement).localName !== 'svg'
    ) {
      throw new TypeError('Illegal invocation');
    }
    return element as SvgElement;
  }
  var SVG_ROOT_PROTO = globalThis.SVGSVGElement.prototype;
  Object.defineProperty(SVG_ROOT_PROTO, 'checkIntersection', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: namedOperation('checkIntersection', 2, function (element, rect) {
      svgRoot(this);
      if (element === null || element === undefined || typeof element !== 'object') {
        throw new TypeError('checkIntersection requires an Element');
      }
      var query = rectOf(rect);
      if (query === null) return false;
      return checkNodeIntersection(element as SvgElement, query, [1, 0, 0, 1, 0, 0]);
    }),
  });
  Object.defineProperty(SVG_ROOT_PROTO, 'checkEnclosure', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: namedOperation('checkEnclosure', 2, function (element, rect) {
      svgRoot(this);
      if (element === null || element === undefined || typeof element !== 'object') {
        throw new TypeError('checkEnclosure requires an Element');
      }
      return true;
    }),
  });
  Object.defineProperty(SVG_ROOT_PROTO, 'getIntersectionList', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: namedOperation('getIntersectionList', 2, function (rect, referenceElement) {
      svgRoot(this);
      return getIntersectionList(
        this as unknown as SvgElement,
        rect,
        referenceElement as SvgElement | null | undefined,
      );
    }),
  });

  API.transformGeometry = transformGeometry;

  Object.defineProperty(globalThis.SVGGraphicsElement.prototype, 'getBBox', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: namedOperation('getBBox', 0, function () {
      if (
        this === null ||
        typeof this !== 'object' ||
        (this as SvgElement).namespaceURI !== SVG_NS
      ) {
        throw new TypeError('Illegal invocation');
      }
      return makeBBox(
        this as SvgElement,
        arguments.length > 0 ? (arguments[0] as BBoxOptions | undefined) : undefined,
      );
    }),
  });
})();
