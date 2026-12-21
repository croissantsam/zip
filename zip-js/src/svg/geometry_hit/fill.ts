// SVG fill hit testing: isPointInFill and shared point helpers.
(function () {
  'use strict';

  interface Point {
    x: number;
    y: number;
  }
  interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  type Matrix = [number, number, number, number, number, number];
  interface HitElement extends Element {
    getBBox?: () => Box | null;
  }
  interface Segment {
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
  interface Subpath {
    segments?: Segment[];
    points?: Point[];
    closed?: boolean;
  }
  interface ShapeGeometry {
    subpaths?: Subpath[];
    box?: Box;
  }
  type SvgGeometryAPI = {
    SVG_NS: string;
    presentation: (element: unknown, name: string) => string | null | undefined;
    styleValue: (element: unknown, name: string) => string | null | undefined;
    isDisplayNone: (element: unknown) => boolean;
    screenMatrixFor: (element: unknown, boxes: unknown) => Matrix | null | undefined;
    elementTransform: (element: unknown) => Matrix | null | undefined;
    shapeGeometry: (element: unknown) => ShapeGeometry | null;
    parseUrlId: (value: unknown) => string | null | undefined;
    findById: (element: unknown, id: string | null | undefined) => Element | null | undefined;
    layoutBoxes: (root: unknown) => Map<Element, Box>;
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
  var GEOMETRY: Record<string, boolean> = {
    rect: true,
    circle: true,
    ellipse: true,
    line: true,
    path: true,
    polygon: true,
    polyline: true,
  };

  function supported(element: Element): boolean {
    return GEOMETRY[element.localName] === true;
  }
  function property(element: Element, name: string, fallback: string): string {
    var value = styleValue(element, name);
    if (!value) value = presentation(element, name);
    if (value === null || value === undefined) return fallback;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    return text === '' ? fallback : text;
  }
  function readPoint(value: unknown): Point | null {
    if (value === null || value === undefined) return { x: 0, y: 0 };
    var x = (value as { x?: unknown }).x === undefined ? 0 : Number((value as { x?: unknown }).x);
    var y = (value as { y?: unknown }).y === undefined ? 0 : Number((value as { y?: unknown }).y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: x, y: y };
  }
  function boxTolerance(box: Box | null | undefined): number {
    if (!box) return 1e-7;
    var extent = Math.max(Math.abs(box.width), Math.abs(box.height));
    var offset = Math.max(Math.abs(box.x), Math.abs(box.y));
    return 1e-7 * Math.max(1, extent) + 1e-12 * offset;
  }

  function quadAt(segment: Segment, t: number): Point {
    var u = 1 - t;
    return {
      x: u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1,
      y: u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1,
    };
  }
  function cubicAt(segment: Segment, t: number): Point {
    var u = 1 - t;
    return {
      x:
        u * u * u * segment.x0 +
        3 * u * u * t * segment.c1x +
        3 * u * t * t * segment.c2x +
        t * t * t * segment.x1,
      y:
        u * u * u * segment.y0 +
        3 * u * u * t * segment.c1y +
        3 * u * t * t * segment.c2y +
        t * t * t * segment.y1,
    };
  }
  function arcAt(segment: Segment, t: number): Point {
    var angle = segment.theta1 + segment.delta * t;
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    return {
      x: segment.cx + segment.rx * cosA * segment.cosPhi - segment.ry * sinA * segment.sinPhi,
      y: segment.cy + segment.rx * cosA * segment.sinPhi + segment.ry * sinA * segment.cosPhi,
    };
  }

  function flattenSubpath(subpath: Subpath): Point[] | null {
    var segments = subpath.segments || [];
    if (segments.length === 0) return null;
    var points: Point[] = [{ x: segments[0]!.x0, y: segments[0]!.y0 }];
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index]!;
      if (segment.type === 'line') {
        points.push({ x: segment.x1, y: segment.y1 });
        continue;
      }
      var count =
        segment.type === 'quad'
          ? 16
          : segment.type === 'cubic'
            ? 24
            : Math.max(4, Math.ceil(Math.abs(segment.delta) / (Math.PI / 32)));
      for (var step = 1; step <= count; step++) {
        var t = step / count;
        var point =
          segment.type === 'arc'
            ? arcAt(segment, t)
            : segment.type === 'quad'
              ? quadAt(segment, t)
              : cubicAt(segment, t);
        points.push(point);
      }
    }
    var first = points[0]!;
    var last = points[points.length - 1]!;
    if (last.x !== first.x || last.y !== first.y) {
      points.push({ x: first.x, y: first.y });
    }
    return points.length >= 4 ? points : null;
  }
  function polygonHasArea(points: Point[]): boolean {
    var area = 0;
    var minX = points[0]!.x,
      maxX = minX;
    var minY = points[0]!.y,
      maxY = minY;
    for (var index = 0; index < points.length - 1; index++) {
      var first = points[index]!,
        second = points[index + 1]!;
      if (first.x < minX) minX = first.x;
      if (first.x > maxX) maxX = first.x;
      if (first.y < minY) minY = first.y;
      if (first.y > maxY) maxY = first.y;
      area += first.x * second.y - second.x * first.y;
    }
    var extent = Math.max(maxX - minX, maxY - minY);
    return extent > 0 && Math.abs(area / 2) > 1e-12 * extent * extent;
  }
  function pointSegmentDistanceSquared(point: Point, first: Point, second: Point): number {
    var dx = second.x - first.x,
      dy = second.y - first.y;
    var length = dx * dx + dy * dy;
    var t = length > 0 ? ((point.x - first.x) * dx + (point.y - first.y) * dy) / length : 0;
    t = Math.min(1, Math.max(0, t));
    var x = first.x + dx * t,
      y = first.y + dy * t;
    var ex = point.x - x,
      ey = point.y - y;
    return ex * ex + ey * ey;
  }
  function onPolygonEdge(points: Point[], point: Point, tolerance: number): boolean {
    var limit = tolerance * tolerance;
    for (var index = 0; index < points.length - 1; index++) {
      if (pointSegmentDistanceSquared(point, points[index]!, points[index + 1]!) <= limit) {
        return true;
      }
    }
    return false;
  }
  function addFillCrossing(
    points: Point[],
    point: Point,
    state: { winding: number; crossings: number },
  ): void {
    for (var index = 0; index < points.length - 1; index++) {
      var x0 = points[index]!.x,
        y0 = points[index]!.y;
      var x1 = points[index + 1]!.x,
        y1 = points[index + 1]!.y;
      var cross = (x1 - x0) * (point.y - y0) - (point.x - x0) * (y1 - y0);
      if (y0 <= point.y) {
        if (y1 > point.y && cross > 0) state.winding++;
      } else if (y1 <= point.y && cross < 0) {
        state.winding--;
      }
      if (y0 > point.y !== y1 > point.y) {
        var intersection = x0 + ((point.y - y0) * (x1 - x0)) / (y1 - y0);
        if (point.x < intersection) state.crossings++;
      }
    }
  }
  function pointInFillGeometry(geometry: ShapeGeometry, rule: string, point: Point): boolean {
    var subpaths = geometry.subpaths || [];
    var polygons: Point[][] = [];
    for (var index = 0; index < subpaths.length; index++) {
      var polygon = flattenSubpath(subpaths[index]!);
      if (polygon !== null && polygonHasArea(polygon)) {
        polygons.push(polygon);
      }
    }
    if (polygons.length === 0) return false;
    var tolerance = boxTolerance(geometry.box);
    for (var edgeIndex = 0; edgeIndex < polygons.length; edgeIndex++) {
      if (onPolygonEdge(polygons[edgeIndex]!, point, tolerance)) return true;
    }
    var state = { winding: 0, crossings: 0 };
    for (var polyIndex = 0; polyIndex < polygons.length; polyIndex++) {
      addFillCrossing(polygons[polyIndex]!, point, state);
    }
    if (rule.toLowerCase() === 'evenodd') return state.crossings % 2 === 1;
    return state.winding !== 0;
  }

  API.hitSupported = supported;
  API.hitProperty = property;
  API.hitReadPoint = readPoint;
  API.hitPointSegmentDistanceSquared = pointSegmentDistanceSquared;
  API.installMethod('isPointInFill', supported, function (this: Element, value: unknown) {
    var point = readPoint(value);
    if (point === null) return false;
    var geometry = API.shapeGeometry(this);
    if (geometry === null) return false;
    var rule = property(this, 'fill-rule', 'nonzero');
    return pointInFillGeometry(geometry, rule, point);
  });

  var HTML_NS = 'http://www.w3.org/1999/xhtml';
  var SKIP_HIT: Record<string, boolean> = {
    defs: true,
    symbol: true,
    clipPath: true,
    mask: true,
    marker: true,
    pattern: true,
    linearGradient: true,
    radialGradient: true,
    filter: true,
    style: true,
    script: true,
    title: true,
    desc: true,
    metadata: true,
    view: true,
    foreignObject: true,
    switch: true,
  };

  function styleOf(element: Element, name: string, fallback: string): string {
    var value: string | null | undefined = '';
    var hitStyles = globalThis.__zipSvgHitStyles;
    if (hitStyles instanceof Map) {
      var snapshot = hitStyles.get(element);
      if (snapshot === undefined) {
        snapshot =
          typeof globalThis.__zipSvgStyleSnapshot === 'function'
            ? globalThis.__zipSvgStyleSnapshot(element)
            : typeof globalThis.__zipComputedSnapshot === 'function'
              ? globalThis.__zipComputedSnapshot(element)
              : null;
        if (snapshot !== null) hitStyles.set(element, snapshot);
      }
      if (snapshot !== null) {
        var snapValue = snapshot[name];
        if (snapValue !== undefined && snapValue !== null) value = String(snapValue);
      }
    } else if (typeof API.styleValue === 'function') {
      try {
        value = API.styleValue(element, name);
      } catch (error) {
        value = '';
      }
    }
    if (value === null || value === undefined || value === '') {
      value = presentation(element, name);
    }
    if (value === null || value === undefined) return fallback;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    return text === '' ? fallback : text;
  }
  function isNonePaint(value: unknown): boolean {
    return (
      value === null ||
      value === undefined ||
      String(value)
        .replace(/^\s+|\s+$/g, '')
        .toLowerCase() === 'none'
    );
  }
  function isDisplayed(element: Element): boolean {
    if (styleOf(element, 'display', 'inline').toLowerCase() === 'none') return false;
    return !API.isDisplayNone(element);
  }
  function invertScreen(matrix: Matrix): Matrix | null {
    var determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
    if (!(Math.abs(determinant) > 1e-18)) return null;
    return [
      matrix[3] / determinant,
      -matrix[1] / determinant,
      -matrix[2] / determinant,
      matrix[0] / determinant,
      (matrix[2] * matrix[5] - matrix[3] * matrix[4]) / determinant,
      (matrix[1] * matrix[4] - matrix[0] * matrix[5]) / determinant,
    ];
  }
  function applyInverse(inverse: Matrix, x: number, y: number): Point {
    return {
      x: inverse[0] * x + inverse[2] * y + inverse[4],
      y: inverse[1] * x + inverse[3] * y + inverse[5],
    };
  }
  function localPointOf(
    element: Element,
    clientX: number,
    clientY: number,
    boxes: unknown,
  ): Point | null {
    if (typeof API.screenMatrixFor !== 'function') return null;
    var matrix = API.screenMatrixFor(element, boxes);
    if (matrix === null || matrix === undefined) return null;
    var inverse = invertScreen(matrix);
    if (inverse === null) return null;
    return applyInverse(inverse, clientX, clientY);
  }
  function pointInBox(point: Point, box: Box | null | undefined): boolean {
    if (box === null || box === undefined) return false;
    var x = Number(box.x),
      y = Number(box.y);
    var width = Number(box.width),
      height = Number(box.height);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height)
    )
      return false;
    return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
  }
  function localBBox(element: HitElement): Box | null {
    var name = element.localName;
    if (name === 'text' || name === 'tspan') {
      if (typeof globalThis.__zipSvgTextBox === 'function') {
        return globalThis.__zipSvgTextBox(element) as Box | null;
      }
      return null;
    }
    if (typeof element.getBBox === 'function') {
      try {
        var box = element.getBBox();
        if (box !== null && box !== undefined && Number.isFinite(box.width)) return box;
      } catch (error) {}
    }
    return null;
  }
  function transformPointByMatrix(matrix: unknown, point: Point): Point {
    if (matrix === null || matrix === undefined) return point;
    if (Array.isArray(matrix)) {
      return {
        x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
        y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
      };
    }
    return {
      x:
        (matrix as { a: number; c: number; e: number }).a * point.x +
        (matrix as { a: number; c: number; e: number }).c * point.y +
        (matrix as { a: number; c: number; e: number }).e,
      y:
        (matrix as { b: number; d: number; f: number }).b * point.x +
        (matrix as { b: number; d: number; f: number }).d * point.y +
        (matrix as { b: number; d: number; f: number }).f,
    };
  }
  function inverseTransformPoint(element: Element, point: Point): Point {
    var matrix = API.elementTransform(element);
    if (matrix === null || matrix === undefined) return point;
    var inverse = invertScreen(matrix);
    return inverse === null ? point : applyInverse(inverse, point.x, point.y);
  }
  function clipContainsPoint(clipElement: Element, point: Point, element: Element): boolean {
    var units = clipElement.getAttribute('clipPathUnits');
    var local = point;
    if (units === 'objectBoundingBox') {
      var bbox = localBBox(element);
      if (bbox === null || !(bbox.width > 0) || !(bbox.height > 0)) return false;
      local = { x: (local.x - bbox.x) / bbox.width, y: (local.y - bbox.y) / bbox.height };
    }
    local = inverseTransformPoint(clipElement, local);
    var children = clipElement.children;
    if (children === null || children === undefined) return false;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.namespaceURI !== SVG_NS || !isDisplayed(child)) continue;
      var name = child.localName;
      if (name === 'g') {
        if (clipContainsPoint(child, local, element)) return true;
        continue;
      }
      if (name === 'use') continue;
      var geometry = API.shapeGeometry(child);
      if (geometry === null) continue;
      var childPoint = inverseTransformPoint(child, local);
      var rule = styleOf(child, 'clip-rule', 'nonzero');
      if (pointInFillGeometry(geometry, rule, childPoint)) return true;
    }
    return false;
  }
  function clipAllows(element: Element, localPoint: Point): boolean {
    var value = styleOf(element, 'clip-path', 'none');
    if (value === null || value === undefined || /^none$/i.test(String(value).trim())) {
      return true;
    }
    var id = API.parseUrlId(value);
    if (id === null) return true;
    var target = API.findById(element, id);
    if (target === null || target === undefined) return true;
    if (target.localName !== 'clipPath') return true;
    return clipContainsPoint(target, localPoint, element);
  }

  function pointerEventsOf(element: Element): string {
    return styleOf(element, 'pointer-events', 'auto').toLowerCase();
  }
  function paintedAreas(element: Element, inFill: boolean, inStroke: boolean): boolean {
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return false;
    var visible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
    var fillPainted = !isNonePaint(styleOf(element, 'fill', 'black'));
    var strokePainted = !isNonePaint(styleOf(element, 'stroke', 'none'));
    switch (pointerEvents) {
      case 'auto':
      case 'visiblepainted':
        return visible && ((inFill && fillPainted) || (inStroke && strokePainted));
      case 'visiblefill':
        return visible && inFill;
      case 'visiblestroke':
        return visible && inStroke;
      case 'visible':
        return visible && (inFill || inStroke);
      case 'painted':
        return (inFill && fillPainted) || (inStroke && strokePainted);
      case 'fill':
        return inFill;
      case 'stroke':
        return inStroke;
      case 'all':
        return inFill || inStroke;
      default:
        return false;
    }
  }
  function ancestorDisplayNone(element: Element, stop: Element | null | undefined): boolean {
    var node: Element | null | undefined = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      if (!isDisplayed(node)) return true;
      if (node === stop) break;
      node = node.parentNode as Element | null;
    }
    return false;
  }
  function hitBoundingBox(
    element: Element,
    clientX: number,
    clientY: number,
    boxes: unknown,
  ): boolean {
    if (ancestorDisplayNone(element, null)) return false;
    var box = localBBox(element);
    if (box === null || box === undefined) return false;
    var local = localPointOf(element, clientX, clientY, boxes);
    if (local === null) return false;
    return pointInBox(local, box);
  }
  function hitShape(element: Element, clientX: number, clientY: number, boxes: unknown): boolean {
    if (ancestorDisplayNone(element, null)) return false;
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return false;
    if (pointerEvents === 'bounding-box') {
      return hitBoundingBox(element, clientX, clientY, boxes);
    }
    var local = localPointOf(element, clientX, clientY, boxes);
    if (local === null) return false;
    if (!clipAllows(element, local)) return false;
    var name = element.localName;
    if (name === 'image') {
      var imageBox = localBBox(element);
      if (!pointInBox(local, imageBox)) return false;
      var imageVisible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
      if (
        pointerEvents === 'auto' ||
        pointerEvents === 'visiblepainted' ||
        pointerEvents === 'visible' ||
        pointerEvents === 'visiblefill' ||
        pointerEvents === 'visiblestroke'
      ) {
        return imageVisible;
      }
      return (
        pointerEvents === 'painted' ||
        pointerEvents === 'fill' ||
        pointerEvents === 'stroke' ||
        pointerEvents === 'all'
      );
    }
    var geometry = API.shapeGeometry(element);
    if (geometry === null) return false;
    var fillRule = styleOf(element, 'fill-rule', 'nonzero');
    var inFill = pointInFillGeometry(geometry, fillRule, local);
    var inStroke = false;
    if (
      !inFill ||
      pointerEvents === 'stroke' ||
      pointerEvents === 'visiblestroke' ||
      pointerEvents === 'all' ||
      pointerEvents === 'visible' ||
      pointerEvents === 'visiblepainted' ||
      pointerEvents === 'painted' ||
      pointerEvents === 'auto'
    ) {
      if (typeof API.pointInStrokeArea === 'function') {
        inStroke = API.pointInStrokeArea(element, local);
      }
    }
    return paintedAreas(element, inFill, inStroke);
  }
  function textOrderMap(root: Element): Map<Element, number> {
    var map = new Map<Element, number>();
    var index = 0;
    function walk(node: Element): void {
      if (node.nodeType === 1) {
        map.set(node, index++);
        var children = node.children;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) walk(children[i]!);
        }
      }
    }
    walk(root);
    return map;
  }
  function textCandidateHit(
    element: Element | null | undefined,
    local: Point,
    order: Map<Element, number>,
    best: { element: Element; position: number } | null,
  ): { element: Element; position: number } | null {
    if (element === null || element === undefined || element.nodeType !== 1) return best;
    if (ancestorDisplayNone(element, null)) return best;
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return best;
    if (pointerEvents === 'bounding-box') return best;
    if (!paintedAreas(element, true, true)) return best;
    var position = order.has(element) ? order.get(element)! : 0;
    if (best === null || position >= best.position) {
      return { element: element, position: position };
    }
    return best;
  }
  function hitTextElement(
    textElement: Element,
    clientX: number,
    clientY: number,
    boxes: unknown,
  ): Element | null {
    if (ancestorDisplayNone(textElement, null)) return null;
    var local = localPointOf(textElement, clientX, clientY, boxes);
    if (local === null) return null;
    var order = textOrderMap(textElement);
    var best: { element: Element; position: number } | null = null;
    function considerBBox(element: Element): void {
      if (ancestorDisplayNone(element, null)) return;
      if (pointerEventsOf(element) !== 'bounding-box') return;
      var box = localBBox(element);
      if (!pointInBox(local!, box)) return;
      var position = order.has(element) ? order.get(element)! : 0;
      if (best === null || position >= best.position) {
        best = { element: element, position: position };
      }
    }
    considerBBox(textElement);
    if (typeof textElement.querySelectorAll === 'function') {
      var descendants = textElement.querySelectorAll('tspan,a');
      for (var d = 0; d < descendants.length; d++) considerBBox(descendants[d]!);
    }
    var chars =
      typeof globalThis.__zipSvgTextChars === 'function'
        ? (globalThis.__zipSvgTextChars(textElement) as Array<{
            box: Box | null | undefined;
            run?: { element?: Element };
          }>)
        : [];
    for (var c = 0; c < chars.length; c++) {
      var glyph = chars[c]!;
      if (!pointInBox(local, glyph.box)) continue;
      var candidate = glyph.run && glyph.run.element ? glyph.run.element : textElement;
      best = textCandidateHit(candidate, local, order, best);
    }
    return best === null ? null : best.element;
  }

  function borderRadiusAllows(
    element: Element,
    box: Box,
    clientX: number,
    clientY: number,
  ): boolean {
    var raw = styleOf(element, 'border-radius', '');
    if (!raw || raw === '0' || raw === '0px' || raw === '0%') return true;
    var first = raw.split('/')[0]!.trim().split(/\s+/)[0]!;
    if (!first || first === '0' || first === '0px' || first === '0%') return true;
    var value = parseFloat(first);
    if (!Number.isFinite(value) || value <= 0) return true;
    var isPercent = /%$/.test(first);
    var rx = isPercent ? (box.width * value) / 100 : value;
    var ry = isPercent ? (box.height * value) / 100 : value;
    if (!(rx > 0) || !(ry > 0)) return true;
    if (rx >= box.width / 2 && ry >= box.height / 2) {
      var cx = box.x + box.width / 2,
        cy = box.y + box.height / 2;
      var nx = (clientX - cx) / (box.width / 2);
      var ny = (clientY - cy) / (box.height / 2);
      return nx * nx + ny * ny <= 1.0000001;
    }
    var left = box.x,
      right = box.x + box.width;
    var top = box.y,
      bottom = box.y + box.height;
    var corners = [
      { x: left + rx, y: top + ry, ox: left, oy: top },
      { x: right - rx, y: top + ry, ox: right, oy: top },
      { x: left + rx, y: bottom - ry, ox: left, oy: bottom },
      { x: right - rx, y: bottom - ry, ox: right, oy: bottom },
    ];
    for (var i = 0; i < corners.length; i++) {
      var corner = corners[i]!;
      var inCornerX = corner.ox < corner.x ? clientX < corner.x : clientX > corner.x;
      var inCornerY = corner.oy < corner.y ? clientY < corner.y : clientY > corner.y;
      if (inCornerX && inCornerY) {
        var dx = (clientX - corner.x) / rx;
        var dy = (clientY - corner.y) / ry;
        return dx * dx + dy * dy <= 1.0000001;
      }
    }
    return true;
  }
  function svgHitTest(
    root: Element,
    clientX: number,
    clientY: number,
    boxes: Map<Element, Box>,
  ): Element | null {
    var box = boxes.get(root);
    if (box === undefined) return null;
    if (
      clientX < box.x ||
      clientX > box.x + box.width ||
      clientY < box.y ||
      clientY > box.y + box.height
    )
      return null;
    if (!isDisplayed(root)) return null;
    if (!borderRadiusAllows(root, box, clientX, clientY)) return null;
    if (pointerEventsOf(root) === 'none') return null;
    var state: { hit: Element | null } = { hit: null };
    function walk(node: Element): void {
      if (node === null || node === undefined || node.nodeType !== 1) return;
      if (node.namespaceURI !== SVG_NS) return;
      var name = node.localName;
      if (SKIP_HIT[name] === true) return;
      if (!isDisplayed(node)) return;
      if (name === 'g' || name === 'a' || name === 'svg') {
        if (
          pointerEventsOf(node) === 'bounding-box' &&
          hitBoundingBox(node, clientX, clientY, boxes)
        ) {
          state.hit = node;
        }
        var children = node.children;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) walk(children[i]!);
        }
        return;
      }
      if (name === 'text') {
        var textHit = hitTextElement(node, clientX, clientY, boxes);
        if (textHit !== null) state.hit = textHit;
        return;
      }
      if (name === 'tspan') return;
      if (name === 'use') {
        if (pointerEventsOf(node) !== 'none' && hitBoundingBox(node, clientX, clientY, boxes))
          state.hit = node;
        return;
      }
      if (
        name === 'path' ||
        name === 'rect' ||
        name === 'circle' ||
        name === 'ellipse' ||
        name === 'line' ||
        name === 'polygon' ||
        name === 'polyline' ||
        name === 'image'
      ) {
        if (hitShape(node, clientX, clientY, boxes)) state.hit = node;
      }
    }
    var rootChildren = root.children;
    if (rootChildren !== null && rootChildren !== undefined) {
      for (var i = 0; i < rootChildren.length; i++) walk(rootChildren[i]!);
    }
    return state.hit === null ? root : state.hit;
  }
  function composedParent(node: Element | null | undefined): Element | null | undefined {
    if (node === null || node === undefined) return null;
    if (node.assignedSlot !== null && node.assignedSlot !== undefined) return node.assignedSlot;
    var parent = node.parentNode;
    if (
      parent !== null &&
      parent !== undefined &&
      parent.nodeType === 11 &&
      (parent as ShadowRoot).host !== null &&
      (parent as ShadowRoot).host !== undefined
    )
      return (parent as ShadowRoot).host;
    return parent as Element | null;
  }
  function isInertElement(element: Element): boolean {
    var node: Element | null | undefined = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 256) {
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('inert')) return true;
      node = composedParent(node);
      depth++;
    }
    return false;
  }
  function flatChildren(element: Element): Element[] {
    var root: Element | ShadowRoot =
      element.shadowRoot !== null &&
      element.shadowRoot !== undefined &&
      element.shadowRoot.childNodes
        ? element.shadowRoot
        : element;
    var nodes = root.childNodes;
    var out: Element[] = [];
    if (!nodes) return out;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index]!;
      if (node.nodeType !== 1) continue;
      if (
        (node as Element).localName === 'slot' &&
        typeof (node as unknown as HTMLSlotElement).assignedNodes === 'function'
      ) {
        var assigned: Node[] = [];
        try {
          assigned = (node as unknown as HTMLSlotElement).assignedNodes({ flatten: true });
        } catch (error) {
          assigned = [];
        }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai]!.nodeType === 1) out.push(assigned[ai]! as Element);
        }
      } else {
        out.push(node as Element);
      }
    }
    return out;
  }
  function flatDescendants(
    root: Element | null | undefined,
    out: Element[],
    depth: number,
  ): Element[] {
    if (root === null || root === undefined || depth > 64) return out;
    var children = flatChildren(root);
    for (var index = 0; index < children.length; index++) {
      out.push(children[index]!);
      flatDescendants(children[index]!, out, depth + 1);
    }
    return out;
  }

  function htmlHitTest(
    doc: Document,
    x: number,
    y: number,
    boxes: Map<Element, Box>,
  ): Element | Document | null {
    var root = doc.documentElement;
    if (root === null || root === undefined) return null;
    var topLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(topLayer)) {
      for (var ti = topLayer.length - 1; ti >= 0; ti--) {
        var dialog = topLayer[ti] as Element | null | undefined;
        if (dialog === null || dialog === undefined || dialog.nodeType !== 1) continue;
        if (isInertElement(dialog)) continue;
        var dialogBox = boxes.get(dialog);
        if (dialogBox === undefined) continue;
        var inDialog =
          dialogBox !== undefined &&
          x >= dialogBox.x &&
          y >= dialogBox.y &&
          x < dialogBox.x + dialogBox.width &&
          y < dialogBox.y + dialogBox.height;
        var best: Element | null = inDialog ? dialog : null;
        var descendants = flatDescendants(dialog, [], 0);
        for (var di = 0; di < descendants.length; di++) {
          var child = descendants[di];
          if (child === null || child === undefined || child.nodeType !== 1) continue;
          if (child.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
          if (isInertElement(child)) continue;
          var childBox = boxes.get(child);
          if (childBox === undefined) continue;
          if (
            x < childBox.x ||
            y < childBox.y ||
            x >= childBox.x + childBox.width ||
            y >= childBox.y + childBox.height
          )
            continue;
          best = child;
        }
        if (best !== null) return best;
        if (typeof dialog.matches === 'function' && dialog.matches(':modal') === true) return doc;
        continue;
      }
    }
    if (Array.isArray(topLayer)) {
      for (var mi = topLayer.length - 1; mi >= 0; mi--) {
        var modal = topLayer[mi] as Element | null | undefined;
        if (modal === null || modal === undefined || modal.nodeType !== 1) continue;
        if (typeof modal.matches === 'function' && modal.matches(':modal') !== true) continue;
        if (isInertElement(modal)) continue;
        var modalBox = boxes.get(modal);
        if (
          modalBox !== undefined &&
          x >= modalBox.x &&
          y >= modalBox.y &&
          x < modalBox.x + modalBox.width &&
          y < modalBox.y + modalBox.height
        ) {
          break;
        }
        return doc;
      }
    }
    var all = flatDescendants(root, [], 0);
    var hit: Element | null = null;
    for (var index = 0; index < all.length; index++) {
      var element = all[index];
      if (element === null || element === undefined || element.nodeType !== 1) continue;
      if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      if (isInertElement(element)) continue;
      var box = boxes.get(element);
      if (box === undefined) continue;
      if ((styleValue(element, 'display') as string).toLowerCase() === 'none') continue;
      if ((styleValue(element, 'visibility') as string).toLowerCase() === 'hidden') continue;
      if ((styleValue(element, 'pointer-events') as string).toLowerCase() === 'none') continue;
      if (x < box.x || y < box.y || x >= box.x + box.width || y >= box.y + box.height) continue;
      hit = element;
    }
    return hit;
  }
  function documentHitTest(doc: Document, x: number, y: number): Element | Document | null {
    var previousHitStyles = (
      globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
    ).__zipSvgHitStyles;
    (
      globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
    ).__zipSvgHitStyles = new Map();
    try {
      return documentHitTestWithCache(doc, x, y);
    } finally {
      (
        globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
      ).__zipSvgHitStyles = previousHitStyles;
    }
  }
  function backdropCatches(dialog: Element): boolean {
    var doc = dialog.ownerDocument;
    if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function')
      return false;
    var styles = doc.querySelectorAll('style');
    var pointerEvents: string | null = null;
    var visibility: string | null = null;
    for (var index = 0; index < styles.length; index++) {
      var text = styles[index]!.textContent;
      if (!text) continue;
      var rulePattern = /([^{}]+)\{([^{}]*)\}/g;
      var rule = rulePattern.exec(text);
      while (rule !== null) {
        if (rule[1]!.indexOf('::backdrop') >= 0) {
          var selectors = rule[1]!.split(',');
          var matchesDialog = false;
          for (var si = 0; si < selectors.length; si++) {
            var selector = selectors[si]!.trim();
            var at = selector.indexOf('::backdrop');
            if (at < 0) continue;
            var base = selector.slice(0, at).trim();
            if (base === '' || base === '*') {
              matchesDialog = true;
            } else if (typeof dialog.matches === 'function') {
              try {
                if (dialog.matches(base) === true) matchesDialog = true;
              } catch (error) {}
            }
          }
          if (matchesDialog) {
            var declarations = rule[2]!.split(';');
            for (var di = 0; di < declarations.length; di++) {
              var colon = declarations[di]!.indexOf(':');
              if (colon < 0) continue;
              var name = declarations[di]!.slice(0, colon).trim().toLowerCase();
              var value = declarations[di]!.slice(colon + 1)
                .trim()
                .toLowerCase();
              if (name === 'pointer-events') pointerEvents = value;
              else if (name === 'visibility') visibility = value;
            }
          }
        }
        rule = rulePattern.exec(text);
      }
    }
    if (visibility !== 'visible') return false;
    if (pointerEvents === null) return true;
    return pointerEvents !== 'none' && pointerEvents !== 'hidden';
  }
  function documentHitTestWithCache(
    doc: Document | null | undefined,
    x: number,
    y: number,
  ): Element | Document | null {
    if (doc === null || doc === undefined) return null;
    var clientX = Number(x);
    var clientY = Number(y);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      clientX = 0;
      clientY = 0;
    }
    var root = doc.documentElement;
    if (root === null || root === undefined) return null;
    if (typeof API.layoutBoxes !== 'function') return null;
    var boxes = API.layoutBoxes(root);
    var modalLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(modalLayer)) {
      for (var mti = modalLayer.length - 1; mti >= 0; mti--) {
        var modalDialog = modalLayer[mti] as Element | null | undefined;
        if (modalDialog === null || modalDialog === undefined || modalDialog.nodeType !== 1)
          continue;
        if (typeof modalDialog.matches === 'function' && modalDialog.matches(':modal') !== true)
          continue;
        var modalDialogBox = boxes.get(modalDialog);
        var insideModal =
          modalDialogBox !== undefined &&
          clientX >= modalDialogBox.x &&
          clientY >= modalDialogBox.y &&
          clientX < modalDialogBox.x + modalDialogBox.width &&
          clientY < modalDialogBox.y + modalDialogBox.height;
        if (!insideModal && typeof modalDialog.querySelectorAll === 'function') {
          var modalDescendants = flatDescendants(modalDialog, [], 0);
          for (var mdi = 0; mdi < modalDescendants.length; mdi++) {
            var modalChild = modalDescendants[mdi];
            if (modalChild === null || modalChild === undefined || modalChild.nodeType !== 1)
              continue;
            var modalChildBox = boxes.get(modalChild);
            if (modalChildBox === undefined) continue;
            if (
              clientX >= modalChildBox.x &&
              clientY >= modalChildBox.y &&
              clientX < modalChildBox.x + modalChildBox.width &&
              clientY < modalChildBox.y + modalChildBox.height
            ) {
              insideModal = true;
              break;
            }
          }
        }
        if (insideModal) break;
        if (backdropCatches(modalDialog)) return modalDialog;
        return doc;
      }
    }
    var result: Element | Document | null = null;
    if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
      result = svgHitTest(root, clientX, clientY, boxes);
      if (result !== null) return result;
      return root;
    }
    var svgRoots: Element[] = [];
    if (typeof root.querySelectorAll === 'function') {
      var all = root.querySelectorAll('svg');
      for (var i = 0; i < all.length; i++) {
        var candidate = all[i]!;
        if (candidate.namespaceURI !== SVG_NS) continue;
        var parent = candidate.parentNode as Element | null | undefined;
        var nested = false;
        while (parent !== null && parent !== undefined && parent.nodeType === 1) {
          if (parent.namespaceURI === SVG_NS && parent.localName === 'svg') {
            nested = true;
            break;
          }
          parent = parent.parentNode as Element | null | undefined;
        }
        if (!nested) svgRoots.push(candidate);
      }
    }
    for (var s = 0; s < svgRoots.length; s++) {
      var hit = svgHitTest(svgRoots[s]!, clientX, clientY, boxes);
      if (hit !== null) result = hit;
    }
    if (result !== null) return result;
    var htmlHit = htmlHitTest(doc, clientX, clientY, boxes);
    if (htmlHit !== null) return htmlHit;
    if (doc.body) return doc.body;
    return root;
  }
  (
    globalThis as unknown as {
      __zipSvgElementFromPoint: (doc: Document, x: number, y: number) => Element | Document | null;
    }
  ).__zipSvgElementFromPoint = documentHitTest;
  (
    globalThis as unknown as {
      __zipSvgElementsFromPoint: (doc: Document, x: number, y: number) => Array<Element | Document>;
    }
  ).__zipSvgElementsFromPoint = function (doc: Document, x: number, y: number) {
    var hit = documentHitTest(doc, x, y);
    return hit === null ? [] : [hit];
  };
})();
