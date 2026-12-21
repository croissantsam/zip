// Geometry, rasterization, compositing and paint evaluation for the canvas.

var TWO_PI = Math.PI * 2;

function matIdentity(): number[] {
  return [1, 0, 0, 1, 0, 0];
}

function matMultiply(m: number[], n: number[]): number[] {
  return [
    m[0]! * n[0]! + m[2]! * n[1]!,
    m[1]! * n[0]! + m[3]! * n[1]!,
    m[0]! * n[2]! + m[2]! * n[3]!,
    m[1]! * n[2]! + m[3]! * n[3]!,
    m[0]! * n[4]! + m[2]! * n[5]! + m[4]!,
    m[1]! * n[4]! + m[3]! * n[5]! + m[5]!
  ];
}

function matApply(m: number[], x: number, y: number): number[] {
  var rx = m[0]! * x + m[2]! * y + m[4]!;
  var ry = m[1]! * x + m[3]! * y + m[5]!;
  if (rx > 1e300) rx = 1e300;
  else if (rx < -1e300) rx = -1e300;
  if (ry > 1e300) ry = 1e300;
  else if (ry < -1e300) ry = -1e300;
  return [rx, ry];
}

function matInverse(m: number[]): number[] | null {
  var det = m[0]! * m[3]! - m[1]! * m[2]!;
  if (!isFinite(det) || det === 0) return null;
  var inv = 1 / det;
  return [
    m[3]! * inv, -m[1]! * inv, -m[2]! * inv, m[0]! * inv,
    (m[2]! * m[5]! - m[3]! * m[4]!) * inv,
    (m[1]! * m[4]! - m[0]! * m[5]!) * inv
  ];
}

function matScale(m: number[]): number {
  var det = Math.abs(m[0]! * m[3]! - m[1]! * m[2]!);
  return Math.sqrt(det);
}

function pointDistance(ax: number, ay: number, bx: number, by: number): number {
  var dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

// Adds a quadratic Bézier curve to a list of points, as device coordinates.
function appendQuadratic(pts: number[], x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, matrix: number[] | null): number[] {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var pc = matrix ? matApply(matrix, cx, cy) : [cx, cy];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length = pointDistance(p0[0]!, p0[1]!, pc[0]!, pc[1]!) +
    pointDistance(pc[0]!, pc[1]!, p1[0]!, p1[1]!);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var x = mt * mt * p0[0]! + 2 * mt * t * pc[0]! + t * t * p1[0]!;
    var y = mt * mt * p0[1]! + 2 * mt * t * pc[1]! + t * t * p1[1]!;
    pts.push(x, y);
  }
  return p1;
}

// Adds a cubic Bézier curve to a list of points, as device coordinates.
function appendCubic(pts: number[], x0: number, y0: number, c1x: number, c1y: number, c2x: number, c2y: number, x1: number, y1: number, matrix: number[] | null): number[] {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var c1 = matrix ? matApply(matrix, c1x, c1y) : [c1x, c1y];
  var c2 = matrix ? matApply(matrix, c2x, c2y) : [c2x, c2y];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length = pointDistance(p0[0]!, p0[1]!, c1[0]!, c1[1]!) +
    pointDistance(c1[0]!, c1[1]!, c2[0]!, c2[1]!) +
    pointDistance(c2[0]!, c2[1]!, p1[0]!, p1[1]!);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
    pts.push(
      a * p0[0]! + b * c1[0]! + c * c2[0]! + d * p1[0]!,
      a * p0[1]! + b * c1[1]! + c * c2[1]! + d * p1[1]!
    );
  }
  return p1;
}

// Adds an elliptical arc to a list of points, as device coordinates.
// Returns the first point of the arc in device coordinates.
function appendArc(pts: number[], cx: number, cy: number, rx: number, ry: number, rotation: number, start: number, end: number, anticlockwise: boolean, matrix: number[] | null): number[] | null {
  var sweep: number;
  if (!anticlockwise) {
    var clockwiseDelta = end - start;
    if (clockwiseDelta >= TWO_PI) sweep = TWO_PI;
    else sweep = ((clockwiseDelta % TWO_PI) + TWO_PI) % TWO_PI;
  } else {
    var anticlockwiseDelta = start - end;
    if (anticlockwiseDelta >= TWO_PI) sweep = -TWO_PI;
    else {
      var wrapped = ((end - start) % TWO_PI + TWO_PI) % TWO_PI;
      sweep = wrapped === 0 ? 0 : -(TWO_PI - wrapped);
    }
  }
  var scale = matrix ? matScale(matrix) : 1;
  var radius = Math.max(Math.abs(rx), Math.abs(ry)) * scale;
  var steps = Math.max(8, Math.min(1024, Math.ceil(Math.abs(sweep) * Math.max(radius, 1) * 2)));
  var cosR = Math.cos(rotation), sinR = Math.sin(rotation);
  var base = start % TWO_PI;
  var startPoint: number[] | null = null;
  for (var i = 0; i <= steps; i++) {
    var t = base + sweep * (i / steps);
    var ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    var ux = cx + ex * cosR - ey * sinR;
    var uy = cy + ex * sinR + ey * cosR;
    var point = matrix ? matApply(matrix, ux, uy) : [ux, uy];
    if (i === 0) startPoint = point;
    else pts.push(point[0]!, point[1]!);
  }
  return startPoint;
}

// Reports whether a point lies inside the subpaths, with the boundary included.
function pointInSubs(subs: SubPath[], px: number, py: number, rule: string): boolean {
  var evenOdd = rule === 'evenodd';
  var inside = false;
  var winding = 0;
  for (var i = 0; i < subs.length; i++) {
    var pts = subs[i]!.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j < count; j++) {
      var k = (j + 1) % count;
      var x0 = pts[j * 2]!, y0 = pts[j * 2 + 1]!;
      var x1 = pts[k * 2]!, y1 = pts[k * 2 + 1]!;
      var dx = x1 - x0, dy = y1 - y0;
      var lengthSquared = dx * dx + dy * dy;
      if (lengthSquared < 1e-18) {
        if (pointDistance(px, py, x0, y0) <= 1e-9) return true;
        continue;
      }
      var cross = dx * (py - y0) - dy * (px - x0);
      var length = Math.sqrt(lengthSquared);
      if (Math.abs(cross) / length <= 1e-9) {
        var dot = (px - x0) * dx + (py - y0) * dy;
        if (dot >= 0 && dot <= lengthSquared) return true;
      }
      if (evenOdd) {
        if ((y0 > py) !== (y1 > py)) {
          var crossing = x0 + (py - y0) * (x1 - x0) / (y1 - y0);
          if (px < crossing) inside = !inside;
        }
      } else if (y0 <= py) {
        if (y1 > py && cross > 0) winding++;
      } else if (y1 <= py && cross < 0) {
        winding--;
      }
    }
  }
  return evenOdd ? inside : winding !== 0;
}

function distanceToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): { distance: number; t: number; length: number } {
  var dx = x1 - x0, dy = y1 - y0;
  var lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return { distance: pointDistance(px, py, x0, y0), t: 0, length: 0 };
  }
  var t = ((px - x0) * dx + (py - y0) * dy) / lengthSquared;
  var clamped = Math.max(0, Math.min(1, t));
  var qx = x0 + dx * clamped, qy = y0 + dy * clamped;
  return { distance: pointDistance(px, py, qx, qy), t: t, length: Math.sqrt(lengthSquared) };
}

// Breaks the subpaths into the dash pieces of a line dash pattern. Each piece
// is an open subpath.
function dashSubs(subs: SubPath[], dash: number[], offset: number): SubPath[] {
  var patternLength = 0;
  for (var d = 0; d < dash.length; d++) patternLength += dash[d]!;
  if (!(patternLength > 0)) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    var index = 0;
    var phase = offset % patternLength;
    if (phase < 0) phase += patternLength;
    var remaining = dash[0]!;
    while (phase > 0) {
      if (phase < remaining) { remaining -= phase; phase = 0; }
      else {
        phase -= remaining;
        index = (index + 1) % dash.length;
        remaining = dash[index]!;
      }
      if (dash[index]! === 0) {
        // Skip a zero slot to avoid an endless loop.
        index = (index + 1) % dash.length;
        remaining = dash[index]!;
      }
    }
    var on = index % 2 === 0;
    var current: SubPath | null = null;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2]!, y0 = pts[s * 2 + 1]!;
      var nextIndex = (s + 1) % count;
      var x1 = pts[nextIndex * 2]!, y1 = pts[nextIndex * 2 + 1]!;
      var dx = x1 - x0, dy = y1 - y0;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var distance = 0;
      var guard = 0;
      while (distance < length && guard < 100000) {
        guard++;
        var step = Math.min(remaining, length - distance);
        if (step <= 0) {
          index = (index + 1) % dash.length;
          on = index % 2 === 0;
          remaining = dash[index]!;
          continue;
        }
        var ax = x0 + dx * (distance / length), ay = y0 + dy * (distance / length);
        var bx = x0 + dx * ((distance + step) / length), by = y0 + dy * ((distance + step) / length);
        if (on) {
          if (current === null) current = { closed: false, pts: [ax, ay, bx, by] };
          else current.pts.push(bx, by);
        } else if (current !== null) {
          result.push(current);
          current = null;
        }
        distance += step;
        remaining -= step;
        if (remaining <= 1e-12) {
          if (on && current !== null) {
            result.push(current);
            current = null;
          }
          index = (index + 1) % dash.length;
          on = index % 2 === 0;
          remaining = dash[index]!;
        }
      }
    }
    if (current !== null) result.push(current);
  }
  return result;
}

// Reports whether a point lies within a stroke of the subpaths.
function pointInStrokeSubs(subs: SubPath[], px: number, py: number, lineWidth: number, cap: string, join: string): boolean {
  if (!(lineWidth > 0)) return false;
  var half = lineWidth / 2;
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2]!, y0 = pts[s * 2 + 1]!;
      var x1 = pts[((s + 1) % count) * 2]!, y1 = pts[((s + 1) % count) * 2 + 1]!;
      var dx = x1 - x0, dy = y1 - y0;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var info = distanceToSegment(px, py, x0, y0, x1, y1);
      if (info.t >= 0 && info.t <= 1) {
        if (info.distance <= half) return true;
        continue;
      }
      // Beyond an endpoint: only an open subpath has caps there.
      var startPoint = info.t < 0;
      var endPoint = info.t > 1;
      var near = startPoint ? 0 : s + 1;
      var openEnd = !closed && ((startPoint && s === 0) || (endPoint && s === segments - 1));
      if (!openEnd) continue;
      if (cap === 'round') {
        if (info.distance <= half) return true;
      } else if (cap === 'square') {
        var ux = dx / length, uy = dy / length;
        var along = (px - x0) * ux + (py - y0) * uy;
        var across = Math.abs(-(px - x0) * uy + (py - y0) * ux);
        if (startPoint && along >= -half && along <= 0 && across <= half) return true;
        if (endPoint && along >= length && along <= length + half && across <= half) return true;
      }
    }
    void join;
  }
  return false;
}

