// SVG geometry path lengths, points at length and path data accessors.
(function () {
  'use strict';

  interface GeometryPoint {
    x: number;
    y: number;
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
    phi: number;
    cosPhi?: number;
    sinPhi?: number;
  }
  interface PathGeometry {
    commands?: Array<{ type: string; values: number[] }>;
    subpaths?: Array<{
      points?: GeometryPoint[];
      segments?: Segment[];
    }>;
    point?: GeometryPoint | null;
  }
  interface SvgNode {
    nodeType: number;
    localName: string;
    textContent: string | null;
    childNodes: ArrayLike<SvgNode> | null | undefined;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
    removeAttribute(name: string): void;
    ownerDocument?: Document | null;
  }
  interface SvgGeometryApi {
    geometryPointAt: unknown;
    pathPointAt: unknown;
    geometryTotal: unknown;
    segmentLength: unknown;
    segmentAt: unknown;
    segmentRangeLength: unknown;
    installMethod(
      name: string,
      test: (element: SvgNode) => boolean,
      action: (this: SvgNode, ...args: unknown[]) => unknown,
    ): void;
    shapeGeometry(element: SvgNode): PathGeometry | null;
  }
  interface TextChar {
    x: number;
    y: number;
    endX: number;
    endY: number;
    rotation: number;
    length?: number;
    advance?: number;
    run?: { font?: TextFont } | null;
    box: { x: number; y: number; width: number; height: number };
  }
  interface TextFont {
    size: number;
    advance: number;
  }
  var API = globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
  var GEOMETRY: Record<string, boolean> = {
    rect: true,
    circle: true,
    ellipse: true,
    line: true,
    path: true,
    polygon: true,
    polyline: true,
  };
  var NODES = [
    0.09501250983763744, 0.2816035507792589, 0.4580167776572274, 0.6178762444026438,
    0.755404408355003, 0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
  ];
  var WEIGHTS = [
    0.1894506104550685, 0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
    0.1246289712555339, 0.0951585116824928, 0.0622535239386479, 0.0271524594117541,
  ];
  var ARITY: Record<string, number> = {
    M: 2,
    m: 2,
    L: 2,
    l: 2,
    H: 1,
    h: 1,
    V: 1,
    v: 1,
    C: 6,
    c: 6,
    S: 4,
    s: 4,
    Q: 4,
    q: 4,
    T: 2,
    t: 2,
    A: 7,
    a: 7,
    Z: 0,
    z: 0,
  };

  // SVG returns lengths as single-precision floats and accumulates them in
  // path order; matching that rounding keeps long polylines stable.
  function f32(value: number): number {
    return typeof Math.fround === 'function' ? Math.fround(value) : value;
  }
  function gauss(fn: (t: number) => number): number {
    var sum = 0;
    for (var index = 0; index < NODES.length; index++) {
      var offset = 0.5 * NODES[index]!;
      sum += WEIGHTS[index]! * (fn(0.5 + offset) + fn(0.5 - offset));
    }
    return sum * 0.5;
  }
  function curveSpeed(segment: Segment, t: number): number {
    if (segment.type === 'quad') {
      var u = 1 - t;
      var dx = 2 * u * (segment.cx - segment.x0) + 2 * t * (segment.x1 - segment.cx);
      var dy = 2 * u * (segment.cy - segment.y0) + 2 * t * (segment.y1 - segment.cy);
      return Math.hypot(dx, dy);
    }
    var w = 1 - t;
    var dx1 =
      3 * w * w * (segment.c1x - segment.x0) +
      6 * w * t * (segment.c2x - segment.c1x) +
      3 * t * t * (segment.x1 - segment.c2x);
    var dy1 =
      3 * w * w * (segment.c1y - segment.y0) +
      6 * w * t * (segment.c2y - segment.c1y) +
      3 * t * t * (segment.y1 - segment.c2y);
    return Math.hypot(dx1, dy1);
  }
  function curveLengthRange(segment: Segment, start: number, end: number): number {
    var span = end - start;
    if (!(span > 0)) return 0;
    return (
      span *
      gauss(function (t: number) {
        return curveSpeed(segment, start + span * t);
      })
    );
  }
  function arcLengthRange(segment: Segment, start: number, end: number): number {
    var span = end - start;
    if (!(span > 0)) return 0;
    return (
      span *
      Math.abs(segment.delta) *
      gauss(function (t: number) {
        var angle = segment.theta1 + segment.delta * (start + span * t);
        return Math.hypot(segment.rx * Math.sin(angle), segment.ry * Math.cos(angle));
      })
    );
  }
  function segmentLength(segment: Segment): number {
    if (segment.type === 'line') {
      var dx = f32(segment.x1 - segment.x0);
      var dy = f32(segment.y1 - segment.y0);
      return f32(Math.sqrt(f32(f32(dx * dx) + f32(dy * dy))));
    }
    if (segment.type === 'arc') return f32(arcLengthRange(segment, 0, 1));
    return f32(curveLengthRange(segment, 0, 1));
  }
  function curvePoint(segment: Segment, t: number): GeometryPoint {
    var u = 1 - t;
    if (segment.type === 'quad') {
      return {
        x: u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1,
        y: u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1,
      };
    }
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
  function arcPoint(segment: Segment, t: number): GeometryPoint {
    var angle = segment.theta1 + segment.delta * t;
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    var cosPhi = segment.cosPhi !== undefined ? segment.cosPhi : Math.cos(segment.phi);
    var sinPhi = segment.sinPhi !== undefined ? segment.sinPhi : Math.sin(segment.phi);
    return {
      x: segment.cx + segment.rx * cosA * cosPhi - segment.ry * sinA * sinPhi,
      y: segment.cy + segment.rx * cosA * sinPhi + segment.ry * sinA * cosPhi,
    };
  }
  function segmentPoint(segment: Segment, distance: number, length: number): GeometryPoint {
    if (segment.type === 'line') {
      if (!(length > 0)) return { x: segment.x0, y: segment.y0 };
      var t = Math.min(1, Math.max(0, distance / length));
      return {
        x: segment.x0 + (segment.x1 - segment.x0) * t,
        y: segment.y0 + (segment.y1 - segment.y0) * t,
      };
    }
    if (!(length > 0) || distance <= 0) {
      return segment.type === 'arc' ? arcPoint(segment, 0) : curvePoint(segment, 0);
    }
    if (distance >= length) {
      return segment.type === 'arc' ? arcPoint(segment, 1) : curvePoint(segment, 1);
    }
    var low = 0,
      high = 1;
    for (var iteration = 0; iteration < 22; iteration++) {
      var middle = (low + high) / 2;
      var part =
        segment.type === 'arc'
          ? arcLengthRange(segment, 0, middle)
          : curveLengthRange(segment, 0, middle);
      if (part < distance) low = middle;
      else high = middle;
    }
    var parameter = (low + high) / 2;
    return segment.type === 'arc' ? arcPoint(segment, parameter) : curvePoint(segment, parameter);
  }
  function geometryTotal(geometry: PathGeometry | null | undefined): number {
    if (geometry === null || geometry === undefined) return 0;
    var total = 0;
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s]!.segments || [];
      for (var index = 0; index < segments.length; index++) {
        var value = segmentLength(segments[index]!);
        if (Number.isFinite(value)) total = f32(total + value);
      }
    }
    return total;
  }
  function startPointOf(geometry: PathGeometry | null | undefined): GeometryPoint | null {
    if (geometry === null || geometry === undefined) return null;
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var points = subpaths[s]!.points || [];
      if (points.length > 0) return { x: points[0]!.x, y: points[0]!.y };
    }
    if (geometry.point !== undefined && geometry.point !== null) {
      return { x: geometry.point.x, y: geometry.point.y };
    }
    return null;
  }
  function geometryPoint(
    geometry: PathGeometry | null | undefined,
    distance: number,
  ): GeometryPoint | null {
    var total = geometryTotal(geometry);
    var start = startPointOf(geometry);
    if (!(total > 0)) return start;
    var remaining = Math.min(total, Math.max(0, distance));
    var last: GeometryPoint | null = start;
    var subpaths = geometry?.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s]!.segments || [];
      for (var index = 0; index < segments.length; index++) {
        var segment = segments[index]!;
        var length = segmentLength(segment);
        if (!(length > 0)) continue;
        last = { x: segment.x1, y: segment.y1 };
        if (remaining <= length + 1e-9) {
          return segmentPoint(segment, Math.min(remaining, length), length);
        }
        remaining -= length;
      }
    }
    if (last !== null) return { x: last.x, y: last.y };
    var subpathsAgain = geometry?.subpaths || [];
    for (var a = subpathsAgain.length - 1; a >= 0; a--) {
      var points = subpathsAgain[a]!.points || [];
      if (points.length > 0) return points[points.length - 1]!;
    }
    return start;
  }
  function invalidState(): Error {
    var text = 'The geometry element has no path to measure.';
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(text, 'InvalidStateError');
    }
    var error = new Error(text);
    error.name = 'InvalidStateError';
    return error;
  }
  function normalizedCommands(geometry: PathGeometry): Array<{ type: string; values: number[] }> {
    var commands = geometry.commands || [];
    var result: Array<{ type: string; values: number[] }> = [];
    var cx = 0,
      cy = 0,
      sx = 0,
      sy = 0;
    var lastCubicX = 0,
      lastCubicY = 0,
      lastQuadX = 0,
      lastQuadY = 0;
    var lastType = '';
    function push(type: string, values: number[]): void {
      result.push({ type: type, values: values });
    }
    for (var index = 0; index < commands.length; index++) {
      var letter = commands[index]!.type;
      var upper = letter.toUpperCase();
      var relative = letter !== upper;
      var v = commands[index]!.values || [];
      if (upper === 'Z') {
        push('Z', []);
        cx = sx;
        cy = sy;
        lastType = 'Z';
        continue;
      }
      if (upper === 'M') {
        var mx = relative ? cx + v[0]! : v[0]!;
        var my = relative ? cy + v[1]! : v[1]!;
        push('M', [mx, my]);
        cx = sx = mx;
        cy = sy = my;
        lastType = 'M';
        continue;
      }
      if (upper === 'L') {
        var lx = relative ? cx + v[0]! : v[0]!;
        var ly = relative ? cy + v[1]! : v[1]!;
        push('L', [lx, ly]);
        cx = lx;
        cy = ly;
        lastType = 'L';
        continue;
      }
      if (upper === 'H') {
        var hx = relative ? cx + v[0]! : v[0]!;
        push('L', [hx, cy]);
        cx = hx;
        lastType = 'H';
        continue;
      }
      if (upper === 'V') {
        var vy = relative ? cy + v[0]! : v[0]!;
        push('L', [cx, vy]);
        cy = vy;
        lastType = 'V';
        continue;
      }
      if (upper === 'C') {
        var c1x = relative ? cx + v[0]! : v[0]!,
          c1y = relative ? cy + v[1]! : v[1]!;
        var c2x = relative ? cx + v[2]! : v[2]!,
          c2y = relative ? cy + v[3]! : v[3]!;
        var ex = relative ? cx + v[4]! : v[4]!,
          ey = relative ? cy + v[5]! : v[5]!;
        push('C', [c1x, c1y, c2x, c2y, ex, ey]);
        lastCubicX = c2x;
        lastCubicY = c2y;
        cx = ex;
        cy = ey;
        lastType = 'C';
        continue;
      }
      if (upper === 'S') {
        var s2x = relative ? cx + v[0]! : v[0]!,
          s2y = relative ? cy + v[1]! : v[1]!;
        var sex = relative ? cx + v[2]! : v[2]!,
          sey = relative ? cy + v[3]! : v[3]!;
        var s1x = lastType === 'C' || lastType === 'S' ? 2 * cx - lastCubicX : cx;
        var s1y = lastType === 'C' || lastType === 'S' ? 2 * cy - lastCubicY : cy;
        push('C', [s1x, s1y, s2x, s2y, sex, sey]);
        lastCubicX = s2x;
        lastCubicY = s2y;
        cx = sex;
        cy = sey;
        lastType = 'S';
        continue;
      }
      if (upper === 'Q' || upper === 'T') {
        var qx, qy, qex, qey;
        if (upper === 'Q') {
          qx = relative ? cx + v[0]! : v[0]!;
          qy = relative ? cy + v[1]! : v[1]!;
          qex = relative ? cx + v[2]! : v[2]!;
          qey = relative ? cy + v[3]! : v[3]!;
        } else {
          qx = lastType === 'Q' || lastType === 'T' ? 2 * cx - lastQuadX : cx;
          qy = lastType === 'Q' || lastType === 'T' ? 2 * cy - lastQuadY : cy;
          qex = relative ? cx + v[0]! : v[0]!;
          qey = relative ? cy + v[1]! : v[1]!;
        }
        var qc1x = cx + (2 / 3) * (qx - cx),
          qc1y = cy + (2 / 3) * (qy - cy);
        var qc2x = qex + (2 / 3) * (qx - qex),
          qc2y = qey + (2 / 3) * (qy - qey);
        push('C', [qc1x, qc1y, qc2x, qc2y, qex, qey]);
        lastQuadX = qx;
        lastQuadY = qy;
        cx = qex;
        cy = qey;
        lastType = upper;
        continue;
      }
      if (upper === 'A') {
        var ax = relative ? cx + v[5]! : v[5]!;
        var ay = relative ? cy + v[6]! : v[6]!;
        var cubics = globalThis.__zipSvgArcCubics(
          cx,
          cy,
          v[0]!,
          v[1]!,
          v[2]!,
          v[3]! ? 1 : 0,
          v[4]! ? 1 : 0,
          ax,
          ay,
        ) as Array<{
          type?: string;
          c1x: number;
          c1y: number;
          c2x: number;
          c2y: number;
          x1: number;
          y1: number;
        }>;
        for (var c = 0; c < cubics.length; c++) {
          var cubic = cubics[c]!;
          if (cubic.type === 'line') push('L', [ax, ay]);
          else push('C', [cubic.c1x, cubic.c1y, cubic.c2x, cubic.c2y, cubic.x1, cubic.y1]);
        }
        cx = ax;
        cy = ay;
        lastType = 'A';
        continue;
      }
    }
    return result;
  }
  function pathCommands(
    element: SvgNode,
    options: unknown,
  ): Array<{ type: string; values: number[] }> {
    if (element.localName !== 'path') return [];
    var geometry = globalThis.__zipSvgPathGeometry(
      element.getAttribute('d'),
    ) as PathGeometry | null;
    if (geometry === null || geometry.commands === undefined) return [];
    if (options && (options as { normalize?: boolean }).normalize)
      return normalizedCommands(geometry);
    var result: Array<{ type: string; values: number[] }> = [];
    for (var index = 0; index < geometry.commands.length; index++) {
      var command = geometry.commands[index]!;
      result.push({ type: command.type, values: command.values.slice() });
    }
    return result;
  }
  function sequenceOf(value: unknown, message: string): unknown[] {
    if (value === null || value === undefined) throw new TypeError(message);
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') throw new TypeError(message);
    if (typeof (value as Record<symbol, unknown>)[Symbol.iterator] === 'function')
      return Array.from(value as Iterable<unknown>);
    if (typeof (value as ArrayLike<unknown>).length === 'number') {
      var copy: unknown[] = [];
      for (var index = 0; index < (value as ArrayLike<unknown>).length; index++)
        copy.push((value as ArrayLike<unknown>)[index]);
      return copy;
    }
    throw new TypeError(message);
  }
  function serializePathData(input: unknown): string {
    var data = sequenceOf(input, 'The path data is not a sequence.');
    var parts: string[] = [];
    for (var index = 0; index < data.length; index++) {
      var segment = data[index];
      if (segment === null || typeof segment !== 'object') {
        throw new TypeError('The path segment is not an object.');
      }
      var type = (segment as { type?: unknown }).type;
      if (typeof type !== 'string') {
        throw new TypeError('The path segment type is invalid.');
      }
      var values = sequenceOf(
        (segment as { values?: unknown }).values,
        'The segment values are not a sequence.',
      );
      if (!Object.prototype.hasOwnProperty.call(ARITY, type)) break;
      if (values.length !== ARITY[type]) break;
      if (index === 0 && !/^[Mm]$/.test(type)) break;
      if (type === 'Z' || type === 'z') {
        parts.push('Z');
        continue;
      }
      var numbers: string[] = [];
      var valid = true;
      for (var pos = 0; pos < values.length; pos++) {
        var value = Number(values[pos]);
        if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
          valid = false;
          break;
        }
        if ((type === 'A' || type === 'a') && (pos === 3 || pos === 4)) {
          if (value !== 0 && value !== 1) {
            valid = false;
            break;
          }
          value = value === 1 ? 1 : 0;
        }
        numbers.push(String(value === 0 ? 0 : value));
      }
      if (!valid) break;
      parts.push(type + ' ' + numbers.join(' '));
    }
    return parts.join(' ');
  }
  function setPathData(element: SvgNode, data: unknown): void {
    var text = serializePathData(data);
    if (text === '') element.removeAttribute('d');
    else element.setAttribute('d', text);
  }
  function supportedGeometry(element: SvgNode): boolean {
    return GEOMETRY[element.localName] === true;
  }
  function segmentAt(segment: Segment, t: number): GeometryPoint {
    if (segment.type === 'line') {
      return {
        x: segment.x0 + (segment.x1 - segment.x0) * t,
        y: segment.y0 + (segment.y1 - segment.y0) * t,
      };
    }
    if (segment.type === 'arc') return arcPoint(segment, t);
    return curvePoint(segment, t);
  }
  function segmentRangeLength(segment: Segment, start: number, end: number): number {
    if (!(end > start)) return 0;
    if (segment.type === 'line') return segmentLength(segment) * (end - start);
    if (segment.type === 'arc') return arcLengthRange(segment, start, end);
    return curveLengthRange(segment, start, end);
  }

  function segmentAngle(segment: Segment, distance: number, length: number): number {
    if (segment.type === 'line') {
      return (Math.atan2(segment.y1 - segment.y0, segment.x1 - segment.x0) * 180) / Math.PI;
    }
    var epsilon = Math.max(length * 1e-4, 1e-6);
    var before = segmentPoint(segment, Math.max(0, distance - epsilon), length);
    var after = segmentPoint(segment, Math.min(length, distance + epsilon), length);
    if (Math.hypot(after.x - before.x, after.y - before.y) < 1e-12) {
      var start = segmentPoint(segment, 0, length);
      var end = segmentPoint(segment, length, length);
      if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-12) return 0;
      return (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
    }
    return (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
  }
  function geometryPointAt(
    geometry: PathGeometry | null | undefined,
    fraction: unknown,
  ): { x: number; y: number; angle: number } | null {
    if (geometry === null || geometry === undefined) return null;
    var start = startPointOf(geometry);
    if (start === null) return null;
    var total = geometryTotal(geometry);
    var amount = Number(fraction);
    if (!Number.isFinite(amount)) amount = 0;
    if (!(total > 0)) return { x: start.x, y: start.y, angle: 0 };
    var target = Math.min(1, Math.max(0, amount)) * total;
    var remaining = target;
    var lastSegment: Segment | null = null;
    var lastLength = 0;
    var subpaths = geometry!.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s]!.segments || [];
      for (var index = 0; index < segments.length; index++) {
        var segment = segments[index]!;
        var length = segmentLength(segment);
        if (!(length > 0)) continue;
        lastSegment = segment;
        lastLength = length;
        if (remaining <= length + 1e-9) {
          var dist = Math.min(remaining, length);
          var point = segmentPoint(segment, dist, length);
          return { x: point.x, y: point.y, angle: segmentAngle(segment, dist, length) };
        }
        remaining -= length;
      }
    }
    if (lastSegment !== null) {
      var endPoint = segmentPoint(lastSegment, lastLength, lastLength);
      return {
        x: endPoint.x,
        y: endPoint.y,
        angle: segmentAngle(lastSegment, lastLength, lastLength),
      };
    }
    return { x: start.x, y: start.y, angle: 0 };
  }
  API.geometryPointAt = geometryPointAt;
  API.pathPointAt = function (data: unknown, fraction: unknown) {
    var geometry = globalThis.__zipSvgPathGeometry(data) as PathGeometry | null;
    return geometryPointAt(geometry, fraction);
  };
  (globalThis as unknown as { __zipSvgPathPointAt: unknown }).__zipSvgPathPointAt = API.pathPointAt;
  API.geometryTotal = geometryTotal;
  API.segmentLength = segmentLength;
  API.segmentAt = segmentAt;
  API.segmentRangeLength = segmentRangeLength;

  API.installMethod('getTotalLength', supportedGeometry, function () {
    return geometryTotal(API.shapeGeometry(this));
  });
  API.installMethod('getPointAtLength', supportedGeometry, function (distance: unknown) {
    var geometry = API.shapeGeometry(this);
    if (geometry === null) throw invalidState();
    var total = geometryTotal(geometry);
    var start = startPointOf(geometry);
    if (!(total > 0) && start === null) throw invalidState();
    var amount = Number(distance);
    if (!Number.isFinite(amount)) amount = 0;
    var point = geometryPoint(geometry, amount);
    if (point === null) throw invalidState();
    return globalThis.__zipSvgMakePoint(point.x, point.y);
  });
  API.installMethod(
    'getPathData',
    function (element) {
      return element.localName === 'path';
    },
    function (options: unknown) {
      return pathCommands(this, options);
    },
  );
  API.installMethod(
    'setPathData',
    function (element) {
      return element.localName === 'path';
    },
    function (data: unknown) {
      setPathData(this, data);
    },
  );

  function copyCommand(command: { type: string; values: number[] }): {
    type: string;
    values: number[];
  } {
    return { type: command.type, values: command.values.slice() };
  }
  function segmentCommandAtLength(
    element: SvgNode,
    distance: unknown,
  ): { type: string; values: number[] } | null {
    var amount = Number(distance);
    if (!Number.isFinite(amount)) {
      throw new TypeError('The distance must be a finite number.');
    }
    var data = element.getAttribute('d');
    if (data === null) return null;
    var geometry = globalThis.__zipSvgPathGeometry(data) as PathGeometry | null;
    if (geometry === null) return null;
    var commands = geometry.commands || [];
    if (commands.length === 0) return null;
    var DRAWING: Record<string, boolean> = {
      L: true,
      l: true,
      H: true,
      h: true,
      V: true,
      v: true,
      C: true,
      c: true,
      S: true,
      s: true,
      Q: true,
      q: true,
      T: true,
      t: true,
      A: true,
      a: true,
    };
    var segments: Segment[] = [];
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var list = subpaths[s]!.segments || [];
      for (var j = 0; j < list.length; j++) segments.push(list[j]!);
    }
    var drawingCount = 0;
    for (var index = 0; index < commands.length; index++) {
      if (DRAWING[commands[index]!.type] === true) drawingCount++;
    }
    var extra = segments.length - drawingCount;
    var owners: number[] = [];
    for (var index2 = 0; index2 < commands.length; index2++) {
      var letter = commands[index2]!.type;
      if (DRAWING[letter] === true) {
        owners.push(index2);
      } else if ((letter === 'Z' || letter === 'z') && extra > 0) {
        owners.push(index2);
        extra--;
      }
    }
    if (amount <= 0) return copyCommand(commands[0]!);
    var remaining = amount;
    for (var k = 0; k < segments.length; k++) {
      var length = segmentLength(segments[k]!);
      if (!(length > 0)) continue;
      if (remaining <= length || k === segments.length - 1) {
        var owner = k < owners.length ? owners[k]! : commands.length - 1;
        return copyCommand(commands[owner]!);
      }
      remaining -= length;
    }
    return copyCommand(commands[commands.length - 1]!);
  }
  API.installMethod(
    'getPathSegmentAtLength',
    function (element) {
      return element.localName === 'path';
    },
    function (distance: unknown) {
      return segmentCommandAtLength(this, distance);
    },
  );

  // ----- SVGTextContentElement ------------------------------------------
  function textElements(element: SvgNode): boolean {
    var name = element.localName;
    return (
      name === 'text' ||
      name === 'tspan' ||
      name === 'textPath' ||
      name === 'tref' ||
      name === 'altGlyph'
    );
  }
  function textContentOf(element: SvgNode): string {
    var text = element.textContent;
    return text === null || text === undefined ? '' : String(text);
  }
  var SKIP_TEXT_CHARS: Record<string, boolean> = { desc: true, title: true, metadata: true };
  function notRendered(element: SvgNode): boolean {
    return (
      typeof globalThis.__zipSvgNotRendered === 'function' &&
      globalThis.__zipSvgNotRendered(element) === true
    );
  }
  function charLength(character: TextChar): number {
    return typeof character.length === 'number' ? character.length : (character.advance as number);
  }
  function numberOfChars(element: SvgNode): number {
    if (notRendered(element)) return 0;
    var total = 0;
    function walk(node: SvgNode | null | undefined): void {
      if (node === null || node === undefined) return;
      if (node.nodeType === 3) {
        var data = node.textContent;
        if (data !== null && data !== undefined) total += String(data).length;
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;
      if (node.nodeType === 1 && SKIP_TEXT_CHARS[node.localName] === true) return;
      var children = node.childNodes;
      if (children !== null && children !== undefined) {
        for (var i = 0; i < children.length; i++) walk(children[i]!);
      }
    }
    walk(element);
    return total;
  }
  function textFontSize(element: SvgNode): TextFont {
    if (typeof globalThis.__zipSvgTextFont === 'function') {
      var font = globalThis.__zipSvgTextFont(element) as TextFont | null | undefined;
      if (font !== null && font !== undefined) return font;
    }
    return { size: 16, advance: 9.6 };
  }
  function textCharsOf(element: SvgNode): TextChar[] {
    if (typeof globalThis.__zipSvgTextChars === 'function') {
      var chars = globalThis.__zipSvgTextChars(element) as TextChar[] | null | undefined;
      if (chars !== null && chars !== undefined) return chars;
    }
    return [];
  }
  function indexSizeError(message: string): Error {
    return new globalThis.DOMException(message, 'IndexSizeError');
  }
  function unsignedLong(value: unknown): number {
    var number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return number >>> 0;
  }
  function validateCharIndex(element: SvgNode, charnum: unknown): number {
    var index = unsignedLong(charnum);
    var count = numberOfChars(element);
    if (index >= count) {
      throw indexSizeError('The character index is out of range.');
    }
    return index;
  }
  function validateSubstring(
    element: SvgNode,
    charnum: unknown,
    nchars: unknown,
  ): { index: number; length: number } {
    var index = validateCharIndex(element, charnum);
    var count = unsignedLong(nchars);
    var total = numberOfChars(element);
    var length = Math.min(count, total - index);
    return { index: index, length: length };
  }
  API.installMethod(
    'getNumberOfChars',
    function (element) {
      return textElements(element);
    },
    function () {
      return numberOfChars(this);
    },
  );
  API.installMethod(
    'getComputedTextLength',
    function (element) {
      return textElements(element);
    },
    function () {
      if (notRendered(this)) return 0;
      var chars = textCharsOf(this);
      var total = 0;
      for (var index = 0; index < chars.length; index++) total += charLength(chars[index]!);
      return total;
    },
  );
  API.installMethod(
    'getSubStringLength',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown, nchars: unknown) {
      var span = validateSubstring(this, charnum, nchars);
      if (span.length === 0) return 0;
      var chars = textCharsOf(this);
      var total = 0;
      for (
        var index = span.index;
        index < span.index + span.length && index < chars.length;
        index++
      ) {
        total += charLength(chars[index]!);
      }
      return total;
    },
  );
  API.installMethod(
    'getStartPositionOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        return globalThis.__zipSvgMakePoint(chars[index]!.x, chars[index]!.y);
      }
      var font = textFontSize(this);
      return globalThis.__zipSvgMakePoint(index * font.advance, 0);
    },
  );
  API.installMethod(
    'getEndPositionOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        return globalThis.__zipSvgMakePoint(chars[index]!.endX, chars[index]!.endY);
      }
      var font = textFontSize(this);
      return globalThis.__zipSvgMakePoint((index + 1) * font.advance, 0);
    },
  );
  API.installMethod(
    'getExtentOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        var box = chars[index]!.box;
        if (typeof globalThis.DOMRect === 'function') {
          return new globalThis.DOMRect(box.x, box.y, box.width, box.height);
        }
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      }
      var font = textFontSize(this);
      var x = index * font.advance;
      var y = -font.size * 0.8;
      if (typeof globalThis.DOMRect === 'function') {
        return new globalThis.DOMRect(x, y, font.advance, font.size);
      }
      return { x: x, y: y, width: font.advance, height: font.size };
    },
  );
  API.installMethod(
    'getRotationOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      return index < chars.length ? chars[index]!.rotation : 0;
    },
  );
  API.installMethod(
    'selectSubString',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown, nchars: unknown) {
      var span = validateSubstring(this, charnum, nchars);
      var nodes: SvgNode[] = [];
      function collect(node: SvgNode | null | undefined): void {
        if (node === null || node === undefined) return;
        if (node.nodeType === 3) {
          nodes.push(node);
          return;
        }
        if (node.nodeType !== 1 && node.nodeType !== 11) return;
        if (
          node.nodeType === 1 &&
          (node.localName === 'desc' || node.localName === 'title' || node.localName === 'metadata')
        )
          return;
        var children = node.childNodes;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) collect(children[i]!);
        }
      }
      collect(this);
      function locate(index: number): { node: SvgNode; offset: number } | null {
        var seen = 0;
        for (var i = 0; i < nodes.length; i++) {
          var length = String(nodes[i]!.textContent || '').length;
          if (index <= seen + length) {
            return { node: nodes[i]!, offset: Math.max(0, index - seen) };
          }
          seen += length;
        }
        if (nodes.length > 0) {
          var last = nodes[nodes.length - 1]!;
          return { node: last, offset: String(last.textContent || '').length };
        }
        return null;
      }
      var start = locate(span.index);
      var end = locate(span.index + span.length);
      if (start === null || end === null) return;
      var view = this.ownerDocument && this.ownerDocument.defaultView;
      var selection = view && typeof view.getSelection === 'function' ? view.getSelection() : null;
      if (!selection && typeof globalThis.getSelection === 'function') {
        selection = globalThis.getSelection();
      }
      if (selection && typeof selection.setBaseAndExtent === 'function') {
        selection.setBaseAndExtent(
          start.node as unknown as Node,
          start.offset,
          end.node as unknown as Node,
          end.offset,
        );
      }
    },
  );
  API.installMethod(
    'getCharNumAtPosition',
    function (element) {
      return textElements(element);
    },
    function (point: unknown) {
      if (point === null || point === undefined) return -1;
      var x = Number((point as { x?: unknown }).x),
        y = Number((point as { y?: unknown }).y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
      var chars = textCharsOf(this);
      var fallbackFont = textFontSize(this);
      for (var index = 0; index < chars.length; index++) {
        var character = chars[index]!;
        var box = character.box;
        if (
          character.endX !== undefined &&
          character.endY !== undefined &&
          (character.rotation || 0) !== 0
        ) {
          var font = character.run && character.run.font ? character.run.font : fallbackFont;
          var ascent = font.size * 0.8;
          var descent = font.size * 0.2;
          var radians = ((character.rotation || 0) * Math.PI) / 180;
          var dirX = Math.cos(radians),
            dirY = Math.sin(radians);
          var normalX = -dirY,
            normalY = dirX;
          var relX = x - character.x,
            relY = y - character.y;
          var along = relX * dirX + relY * dirY;
          var normal = relX * normalX + relY * normalY;
          var advance = character.advance as number;
          if (!(advance > 0)) {
            var deltaX = character.endX - character.x;
            var deltaY = character.endY - character.y;
            advance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
          }
          if (
            along >= -0.001 &&
            along <= advance + 0.001 &&
            normal >= -ascent - 0.001 &&
            normal <= descent + 0.001
          ) {
            return index;
          }
          continue;
        }
        if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) {
          return index;
        }
      }
      return -1;
    },
  );
})();
