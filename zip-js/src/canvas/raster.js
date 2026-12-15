// Geometry, rasterization, compositing and paint evaluation for the canvas.

var TWO_PI = Math.PI * 2;

function matIdentity() {
  return [1, 0, 0, 1, 0, 0];
}

function matMultiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5]
  ];
}

function matApply(m, x, y) {
  var rx = m[0] * x + m[2] * y + m[4];
  var ry = m[1] * x + m[3] * y + m[5];
  if (rx > 1e300) rx = 1e300;
  else if (rx < -1e300) rx = -1e300;
  if (ry > 1e300) ry = 1e300;
  else if (ry < -1e300) ry = -1e300;
  return [rx, ry];
}

function matInverse(m) {
  var det = m[0] * m[3] - m[1] * m[2];
  if (!isFinite(det) || det === 0) return null;
  var inv = 1 / det;
  return [
    m[3] * inv, -m[1] * inv, -m[2] * inv, m[0] * inv,
    (m[2] * m[5] - m[3] * m[4]) * inv,
    (m[1] * m[4] - m[0] * m[5]) * inv
  ];
}

function matScale(m) {
  var det = Math.abs(m[0] * m[3] - m[1] * m[2]);
  return Math.sqrt(det);
}

function pointDistance(ax, ay, bx, by) {
  var dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

// Adds a quadratic Bézier curve to a list of points, as device coordinates.
function appendQuadratic(pts, x0, y0, cx, cy, x1, y1, matrix) {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var pc = matrix ? matApply(matrix, cx, cy) : [cx, cy];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length = pointDistance(p0[0], p0[1], pc[0], pc[1]) +
    pointDistance(pc[0], pc[1], p1[0], p1[1]);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var x = mt * mt * p0[0] + 2 * mt * t * pc[0] + t * t * p1[0];
    var y = mt * mt * p0[1] + 2 * mt * t * pc[1] + t * t * p1[1];
    pts.push(x, y);
  }
  return p1;
}

// Adds a cubic Bézier curve to a list of points, as device coordinates.
function appendCubic(pts, x0, y0, c1x, c1y, c2x, c2y, x1, y1, matrix) {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var c1 = matrix ? matApply(matrix, c1x, c1y) : [c1x, c1y];
  var c2 = matrix ? matApply(matrix, c2x, c2y) : [c2x, c2y];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length = pointDistance(p0[0], p0[1], c1[0], c1[1]) +
    pointDistance(c1[0], c1[1], c2[0], c2[1]) +
    pointDistance(c2[0], c2[1], p1[0], p1[1]);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
    pts.push(
      a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0],
      a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1]
    );
  }
  return p1;
}

// Adds an elliptical arc to a list of points, as device coordinates.
// Returns the first point of the arc in device coordinates.
function appendArc(pts, cx, cy, rx, ry, rotation, start, end, anticlockwise, matrix) {
  var sweep;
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
  var startPoint = null;
  for (var i = 0; i <= steps; i++) {
    var t = base + sweep * (i / steps);
    var ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    var ux = cx + ex * cosR - ey * sinR;
    var uy = cy + ex * sinR + ey * cosR;
    var point = matrix ? matApply(matrix, ux, uy) : [ux, uy];
    if (i === 0) startPoint = point;
    else pts.push(point[0], point[1]);
  }
  return startPoint;
}

// Reports whether a point lies inside the subpaths, with the boundary included.
function pointInSubs(subs, px, py, rule) {
  var evenOdd = rule === 'evenodd';
  var inside = false;
  var winding = 0;
  for (var i = 0; i < subs.length; i++) {
    var pts = subs[i].pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j < count; j++) {
      var k = (j + 1) % count;
      var x0 = pts[j * 2], y0 = pts[j * 2 + 1];
      var x1 = pts[k * 2], y1 = pts[k * 2 + 1];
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

function distanceToSegment(px, py, x0, y0, x1, y1) {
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
function dashSubs(subs, dash, offset) {
  var patternLength = 0;
  for (var d = 0; d < dash.length; d++) patternLength += dash[d];
  if (!(patternLength > 0)) return subs;
  var result = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    var index = 0;
    var phase = offset % patternLength;
    if (phase < 0) phase += patternLength;
    var remaining = dash[0];
    while (phase > 0) {
      if (phase < remaining) { remaining -= phase; phase = 0; }
      else {
        phase -= remaining;
        index = (index + 1) % dash.length;
        remaining = dash[index];
      }
      if (dash[index] === 0) {
        // Skip a zero slot to avoid an endless loop.
        index = (index + 1) % dash.length;
        remaining = dash[index];
      }
    }
    var on = index % 2 === 0;
    var current = null;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2], y0 = pts[s * 2 + 1];
      var nextIndex = (s + 1) % count;
      var x1 = pts[nextIndex * 2], y1 = pts[nextIndex * 2 + 1];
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
          remaining = dash[index];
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
          remaining = dash[index];
        }
      }
    }
    if (current !== null) result.push(current);
  }
  return result;
}

// Reports whether a point lies within a stroke of the subpaths.
function pointInStrokeSubs(subs, px, py, lineWidth, cap, join) {
  if (!(lineWidth > 0)) return false;
  var half = lineWidth / 2;
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2], y0 = pts[s * 2 + 1];
      var x1 = pts[((s + 1) % count) * 2], y1 = pts[((s + 1) % count) * 2 + 1];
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

// Builds the edge list of a path in device coordinates.
function pathEdges(subs) {
  var edges = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j + 1 < count; j++) {
      edges.push([pts[j * 2], pts[j * 2 + 1], pts[j * 2 + 2], pts[j * 2 + 3]]);
    }
    var last = (count - 1) * 2;
    if (pts[last] !== pts[0] || pts[last + 1] !== pts[1]) {
      edges.push([pts[last], pts[last + 1], pts[0], pts[1]]);
    }
  }
  return edges;
}

var SCANLINE_SAMPLES = 4;

// Rasterizes subpaths into a coverage buffer. `mode` is 'add' for a fresh
// fill and 'max' to union a piece of a stroke into the buffer.
function rasterizeInto(subs, rule, coverage, width, height, mode) {
  if (mode === 'max') {
    var scratch = new Float32Array(coverage.length);
    rasterizeInto(subs, rule, scratch, width, height, 'add');
    for (var merge = 0; merge < coverage.length; merge++) {
      if (scratch[merge] > coverage[merge]) coverage[merge] = scratch[merge];
    }
    return coverage;
  }
  var edges = pathEdges(subs);
  if (edges.length === 0) return coverage;
  var minY = Infinity, maxY = -Infinity;
  for (var e = 0; e < edges.length; e++) {
    var ey0 = edges[e][1], ey1 = edges[e][3];
    if (ey0 < minY) minY = ey0;
    if (ey0 > maxY) maxY = ey0;
    if (ey1 < minY) minY = ey1;
    if (ey1 > maxY) maxY = ey1;
  }
  var firstRow = Math.max(0, Math.floor(minY));
  var lastRow = Math.min(height, Math.ceil(maxY));
  if (firstRow >= lastRow) return coverage;
  var evenOdd = rule === 'evenodd';
  var crossings = [];
  for (var py = firstRow; py < lastRow; py++) {
    for (var s = 0; s < SCANLINE_SAMPLES; s++) {
      var ys = py + (s + 0.5) / SCANLINE_SAMPLES;
      crossings.length = 0;
      for (var i = 0; i < edges.length; i++) {
        var edge = edges[i];
        var y0 = edge[1], y1 = edge[3];
        if ((y0 <= ys && ys < y1) || (y1 <= ys && ys < y0)) {
          var x0 = edge[0], x1 = edge[2];
          var x = x0 + (ys - y0) * (x1 - x0) / (y1 - y0);
          crossings.push([x, y1 > y0 ? 1 : -1]);
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort(function (a, b) { return a[0] - b[0]; });
      var winding = 0;
      var spanStart = 0;
      var inside = false;
      for (var c = 0; c < crossings.length; c++) {
        var cx = crossings[c][0];
        var dir = crossings[c][1];
        if (evenOdd) {
          if (!inside) {
            spanStart = cx;
            inside = true;
          } else {
            paintSpan(coverage, width, py, spanStart, cx, mode);
            inside = false;
          }
        } else {
          var before = winding;
          winding += dir;
          if (before === 0 && winding !== 0) spanStart = cx;
          else if (before !== 0 && winding === 0) paintSpan(coverage, width, py, spanStart, cx, mode);
        }
      }
    }
  }
  return coverage;
}

function paintSpan(coverage, width, row, from, to, mode) {
  var start = Math.max(0, from);
  var end = Math.min(width, to);
  if (end <= start) return;
  var firstPixel = Math.floor(start);
  var lastPixel = Math.min(width, Math.ceil(end));
  var share = 1 / SCANLINE_SAMPLES;
  for (var x = firstPixel; x < lastPixel; x++) {
    var cover = Math.min(end, x + 1) - Math.max(start, x);
    if (cover <= 0) continue;
    var index = row * width + x;
    var value = cover * share;
    if (mode === 'max') {
      if (value > coverage[index]) coverage[index] = value;
    } else {
      coverage[index] += value;
      if (coverage[index] > 1) coverage[index] = 1;
    }
  }
}

function circlePolygon(cx, cy, radius, extraScale) {
  var scale = extraScale === undefined ? 1 : extraScale;
  var steps = Math.max(12, Math.min(180, Math.ceil(radius * scale * 4)));
  var pts = [];
  for (var i = 0; i < steps; i++) {
    var angle = i * TWO_PI / steps;
    pts.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  return { closed: true, pts: pts };
}

function rectPolygon(x0, y0, x1, y1, x2, y2, x3, y3) {
  return { closed: true, pts: [x0, y0, x1, y1, x2, y2, x3, y3] };
}

// Transforms one stroke piece into canvas coordinates and adds it.
function stampPiece(piece, matrix, coverage, width, height) {
  var subs = matrix ? transformSubs(piece, matrix) : piece;
  rasterizeInto(subs, 'nonzero', coverage, width, height, 'add');
}

// Rasterizes a stroke of the subpaths into a coverage buffer. The subpaths are
// in user coordinates and the pen shape is mapped by `matrix`.
function rasterizeStroke(subs, lineWidth, cap, join, miterLimit, matrix, coverage, width, height) {
  if (!(lineWidth > 0)) return;
  var half = lineWidth / 2;
  var deviceScale = matrix ? matScale(matrix) : 1;
  var piece = [null];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    // Drop repeated points so a zero-length segment adds no direction.
    var clean = [];
    for (var p = 0; p < count; p++) {
      var x = pts[p * 2], y = pts[p * 2 + 1];
      var n = clean.length;
      if (n >= 2 && clean[n - 2] === x && clean[n - 1] === y) continue;
      clean.push(x, y);
    }
    var total = clean.length / 2;
    if (total < 2) continue;
    var closed = sub.closed;
    if (closed && total > 2 && clean[0] === clean[(total - 1) * 2] &&
        clean[1] === clean[(total - 1) * 2 + 1]) {
      clean.length -= 2;
      total -= 1;
    }
    var segments = closed ? total : total - 1;
    for (var s = 0; s < segments; s++) {
      var ax = clean[s * 2], ay = clean[s * 2 + 1];
      var bx = clean[((s + 1) % total) * 2], by = clean[((s + 1) % total) * 2 + 1];
      var dx = bx - ax, dy = by - ay;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var ux = dx / length, uy = dy / length;
      var nx = -uy * half, ny = ux * half;
      piece[0] = rectPolygon(ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny);
      stampPiece(piece, matrix, coverage, width, height);
    }
    var joinStart = closed ? 0 : 1;
    var joinEnd = closed ? total : total - 1;
    for (var j = joinStart; j < joinEnd; j++) {
      var ix = clean[((j - 1 + total) % total) * 2], iy = clean[((j - 1 + total) % total) * 2 + 1];
      var vx = clean[j * 2], vy = clean[j * 2 + 1];
      var wx = clean[((j + 1) % total) * 2], wy = clean[((j + 1) % total) * 2 + 1];
      addJoin(piece, matrix, deviceScale, coverage, width, height, ix, iy, vx, vy, wx, wy, half, join, miterLimit);
    }
    if (!closed) {
      var sx = clean[0], sy = clean[1];
      var sdx = clean[2] - sx, sdy = clean[3] - sy;
      var sl = Math.sqrt(sdx * sdx + sdy * sdy);
      // The start cap extends behind the first point, against the line.
      if (sl > 0) addCap(piece, matrix, deviceScale, coverage, width, height, sx, sy, -sdx / sl, -sdy / sl, half, cap);
      var ex = clean[(total - 1) * 2], ey = clean[(total - 1) * 2 + 1];
      var edx = ex - clean[(total - 2) * 2], edy = ey - clean[(total - 2) * 2 + 1];
      var el = Math.sqrt(edx * edx + edy * edy);
      if (el > 0) addCap(piece, matrix, deviceScale, coverage, width, height, ex, ey, edx / el, edy / el, half, cap);
    }
  }
}

function addJoin(piece, matrix, deviceScale, coverage, width, height, ax, ay, bx, by, cx, cy, half, join, miterLimit) {
  var u1x = bx - ax, u1y = by - ay;
  var u2x = cx - bx, u2y = cy - by;
  var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
  var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
  if (l1 === 0 || l2 === 0) return;
  u1x /= l1; u1y /= l1;
  u2x /= l2; u2y /= l2;
  var cross = u1x * u2y - u1y * u2x;
  if (Math.abs(cross) < 1e-9) {
    // A 180-degree reversal only draws a join when the join is round.
    var dot = u1x * u2x + u1y * u2y;
    if (dot < 0 && join === 'round') {
      piece[0] = circlePolygon(bx, by, half, deviceScale);
      stampPiece(piece, matrix, coverage, width, height);
    }
    return;
  }
  var side = cross > 0 ? -1 : 1;
  var nx1 = -u1y * side * half, ny1 = u1x * side * half;
  var nx2 = -u2y * side * half, ny2 = u2x * side * half;
  if (join === 'round') {
    piece[0] = circlePolygon(bx, by, half, deviceScale);
    stampPiece(piece, matrix, coverage, width, height);
    return;
  }
  var ox1 = bx + nx1, oy1 = by + ny1;
  var ox2 = bx + nx2, oy2 = by + ny2;
  if (join === 'miter') {
    var t = ((ox2 - ox1) * u2y - (oy2 - oy1) * u2x) / cross;
    var mx = ox1 + u1x * t, my = oy1 + u1y * t;
    var miterLength = pointDistance(mx, my, bx, by);
    if (miterLength <= miterLimit * half) {
      piece[0] = rectPolygon(bx, by, ox1, oy1, mx, my, ox2, oy2);
      stampPiece(piece, matrix, coverage, width, height);
      return;
    }
  }
  piece[0] = rectPolygon(bx, by, ox1, oy1, ox2, oy2, ox2, oy2);
  stampPiece(piece, matrix, coverage, width, height);
}

function addCap(piece, matrix, deviceScale, coverage, width, height, x, y, ux, uy, half, cap) {
  if (cap === 'round') {
    piece[0] = circlePolygon(x, y, half, deviceScale);
    stampPiece(piece, matrix, coverage, width, height);
    return;
  }
  if (cap !== 'square') return;
  var nx = -uy * half, ny = ux * half;
  var ex = ux * half, ey = uy * half;
  piece[0] = rectPolygon(
    x + nx, y + ny, x + ex + nx, y + ey + ny,
    x + ex - nx, y + ey - ny, x - nx, y - ny
  );
  stampPiece(piece, matrix, coverage, width, height);
}

// --- Compositing ---

function blendChannel(mode, cb, cs) {
  switch (mode) {
    case 'multiply': return cb * cs;
    case 'screen': return cb + cs - cb * cs;
    case 'overlay': return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken': return Math.min(cb, cs);
    case 'lighten': return Math.max(cb, cs);
    case 'color-dodge': return cb === 0 ? 0 : (cs >= 1 ? 1 : Math.min(1, cb / (1 - cs)));
    case 'color-burn': return cb === 1 ? 1 : (cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs));
    case 'hard-light': return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light':
      if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
      return cb + (2 * cs - 1) * (cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb) - cb);
    case 'difference': return Math.abs(cb - cs);
    case 'exclusion': return cb + cs - 2 * cb * cs;
    default: return cs;
  }
}

var BLEND_MODES = {
  multiply: true, screen: true, overlay: true, darken: true, lighten: true,
  'color-dodge': true, 'color-burn': true, 'hard-light': true,
  'soft-light': true, difference: true, exclusion: true, hue: true,
  saturation: true, color: true, luminosity: true
};

function compositePixel(data, offset, sr, sg, sb, sa, op) {
  var dr = data[offset] / 255, dg = data[offset + 1] / 255, db = data[offset + 2] / 255;
  var da = data[offset + 3] / 255;
  if (op === 'clear') {
    data[offset] = 0;
    data[offset + 1] = 0;
    data[offset + 2] = 0;
    data[offset + 3] = 0;
    return;
  }
  if (sa <= 0) {
    if (op === 'copy' || op === 'source-in' || op === 'source-out' ||
        op === 'destination-atop' || op === 'destination-in') {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 0;
    }
    return;
  }
  if (sa >= 1 && op === 'source-over') {
    data[offset] = roundByte(sr);
    data[offset + 1] = roundByte(sg);
    data[offset + 2] = roundByte(sb);
    data[offset + 3] = 255;
    return;
  }
  var rs = sr / 255, gs = sg / 255, bs = sb / 255;
  var outA = 0, outR = 0, outG = 0, outB = 0;
  if (BLEND_MODES[op] === true) {
    outA = sa + da - sa * da;
    var r = blendChannel(op, dr, rs), g = blendChannel(op, dg, gs), b = blendChannel(op, db, bs);
    outR = sa * (1 - da) * rs + sa * da * r + (1 - sa) * da * dr;
    outG = sa * (1 - da) * gs + sa * da * g + (1 - sa) * da * dg;
    outB = sa * (1 - da) * bs + sa * da * b + (1 - sa) * da * db;
  } else {
    var fa = 1, fb = 1 - sa;
    switch (op) {
      case 'destination-over': fa = 1 - da; fb = 1; break;
      case 'source-in': fa = da; fb = 0; break;
      case 'source-out': fa = 1 - da; fb = 0; break;
      case 'destination-in': fa = 0; fb = sa; break;
      case 'destination-out': fa = 0; fb = 1 - sa; break;
      case 'source-atop': fa = da; fb = 1 - sa; break;
      case 'destination-atop': fa = 1 - da; fb = sa; break;
      case 'xor': fa = 1 - da; fb = 1 - sa; break;
      case 'copy': fa = 1; fb = 0; break;
      case 'lighter': fa = 1; fb = 1; break;
      default: break;
    }
    if (op === 'lighter') {
      outA = Math.min(1, sa + da);
      outR = rs * sa + dr * da;
      outG = gs * sa + dg * da;
      outB = bs * sa + db * da;
      if (outA > 1) {
        outR = Math.min(1, outR);
        outG = Math.min(1, outG);
        outB = Math.min(1, outB);
      }
    } else {
      outA = sa * fa + da * fb;
      outR = rs * sa * fa + dr * da * fb;
      outG = gs * sa * fa + dg * da * fb;
      outB = bs * sa * fa + db * da * fb;
    }
  }
  if (!(outA > 0)) {
    data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0; data[offset + 3] = 0;
    return;
  }
  if (outA > 1) outA = 1;
  data[offset] = roundByte(outR / outA * 255);
  data[offset + 1] = roundByte(outG / outA * 255);
  data[offset + 2] = roundByte(outB / outA * 255);
  data[offset + 3] = roundByte(outA * 255);
}

// --- Paint evaluation ---

function toLinearChannel(value) {
  var channel = value / 255;
  if (channel <= 0.04045) return channel / 12.92;
  return Math.pow((channel + 0.055) / 1.055, 2.4);
}

function fromLinearChannel(value) {
  var channel = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  var byte = channel * 255;
  if (!(byte > 0)) return 0;
  if (byte > 255) return 255;
  return byte;
}

function oklabOf(color) {
  var red = toLinearChannel(color.r), green = toLinearChannel(color.g), blue = toLinearChannel(color.b);
  var long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  var medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  var short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
  ];
}

function colorOfOklab(lab, alpha) {
  var long = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
  var medium = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
  var short = lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2];
  long = long * long * long;
  medium = medium * medium * medium;
  short = short * short * short;
  return {
    r: fromLinearChannel(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    g: fromLinearChannel(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    b: fromLinearChannel(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
    a: alpha
  };
}

function gradientColorAt(stops, t) {
  if (stops.length === 0) return null;
  if (t <= stops[0].offset) return stops[0].color;
  var last = stops[stops.length - 1];
  if (t >= last.offset) return last.color;
  for (var i = 0; i + 1 < stops.length; i++) {
    var a = stops[i], b = stops[i + 1];
    if (t >= a.offset && t <= b.offset) {
      var span = b.offset - a.offset;
      var f = span > 0 ? (t - a.offset) / span : 0;
      var alphaA = a.color.a, alphaB = b.color.a;
      var alpha = alphaA + (alphaB - alphaA) * f;
      if (a.color.srgb !== undefined || b.color.srgb !== undefined) {
        var labA = oklabOf(a.color), labB = oklabOf(b.color);
        return colorOfOklab([
          labA[0] + (labB[0] - labA[0]) * f,
          labA[1] + (labB[1] - labA[1]) * f,
          labA[2] + (labB[2] - labA[2]) * f
        ], alpha);
      }
      return {
        r: a.color.r + (b.color.r - a.color.r) * f,
        g: a.color.g + (b.color.g - a.color.g) * f,
        b: a.color.b + (b.color.b - a.color.b) * f,
        a: alpha
      };
    }
  }
  return last.color;
}

function evaluateGradient(gradient, ux, uy) {
  var t;
  if (gradient.kind === 'linear') {
    var dx = gradient.x1 - gradient.x0, dy = gradient.y1 - gradient.y0;
    var lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return null;
    t = ((ux - gradient.x0) * dx + (uy - gradient.y0) * dy) / lengthSquared;
  } else if (gradient.kind === 'conic') {
    var angle = Math.atan2(uy - gradient.y0, ux - gradient.x0);
    t = (angle - gradient.start) / TWO_PI;
    t = t - Math.floor(t);
  } else {
    var cx0 = gradient.x0, cy0 = gradient.y0, r0 = gradient.r0;
    var cx1 = gradient.x1, cy1 = gradient.y1, r1 = gradient.r1;
    var dcx = cx1 - cx0, dcy = cy1 - cy0, dr = r1 - r0;
    if (dr === 0 && dcx === 0 && dcy === 0) return null;
    var fx = cx0 - ux, fy = cy0 - uy;
    var a = dcx * dcx + dcy * dcy - dr * dr;
    var b = 2 * (fx * dcx + fy * dcy - r0 * dr);
    var c = fx * fx + fy * fy - r0 * r0;
    var candidates;
    if (Math.abs(a) < 1e-12) {
      if (Math.abs(b) < 1e-12) return null;
      candidates = [-c / b];
    } else {
      var disc = b * b - 4 * a * c;
      if (disc < 0) return null;
      var root = Math.sqrt(disc);
      candidates = [(-b + root) / (2 * a), (-b - root) / (2 * a)];
    }
    t = null;
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (!isFinite(candidate)) continue;
      if (r0 + candidate * dr < 0) continue;
      if (t === null || candidate > t) t = candidate;
    }
    if (t === null) return null;
  }
  if (!isFinite(t)) return null;
  return gradientColorAt(gradient.stops, t);
}

function patternPixel(source, pattern, x, y) {
  var repeat = pattern.repetition;
  if (pattern.clampEdges === true) {
    if (x < 0) x = 0;
    else if (x >= source.width) x = source.width - 1;
    if (y < 0) y = 0;
    else if (y >= source.height) y = source.height - 1;
  } else if (repeat === 'no-repeat') {
    if (x < 0 || y < 0 || x >= source.width || y >= source.height) return null;
  } else if (repeat === 'repeat-x') {
    if (y < 0 || y >= source.height) return null;
    x = ((x % source.width) + source.width) % source.width;
  } else if (repeat === 'repeat-y') {
    if (x < 0 || x >= source.width) return null;
    y = ((y % source.height) + source.height) % source.height;
  } else {
    x = ((x % source.width) + source.width) % source.width;
    y = ((y % source.height) + source.height) % source.height;
  }
  var index = (y * source.width + x) * 4;
  return {
    r: source.data[index], g: source.data[index + 1],
    b: source.data[index + 2], a: source.data[index + 3] / 255
  };
}

function evaluatePattern(pattern, ux, uy) {
  var source = pattern.source;
  if (source === null || source.width <= 0 || source.height <= 0) return null;
  if (pattern.sampleInverse === null) return null;
  var px = pattern.sampleInverse === undefined
    ? [ux, uy] : matApply(pattern.sampleInverse, ux, uy);
  if (pattern.smooth === true) {
    var u = px[0] - 0.5, v = px[1] - 0.5;
    var x0 = Math.floor(u), y0 = Math.floor(v);
    var tx = u - x0, ty = v - y0;
    var corners = [
      [x0, y0, (1 - tx) * (1 - ty)],
      [x0 + 1, y0, tx * (1 - ty)],
      [x0, y0 + 1, (1 - tx) * ty],
      [x0 + 1, y0 + 1, tx * ty]
    ];
    var r = 0, g = 0, b = 0, alpha = 0;
    for (var c = 0; c < corners.length; c++) {
      var weight = corners[c][2];
      if (weight <= 0) continue;
      var sample = patternPixel(source, pattern, corners[c][0], corners[c][1]);
      if (sample === null) continue;
      var sa = sample.a * weight;
      r += sample.r * sa;
      g += sample.g * sa;
      b += sample.b * sa;
      alpha += sa;
    }
    if (alpha <= 0) return null;
    return { r: r / alpha, g: g / alpha, b: b / alpha, a: alpha };
  }
  var samplePixel = patternPixel(source, pattern, Math.floor(px[0]), Math.floor(px[1]));
  if (samplePixel === null) return null;
  return samplePixel;
}

function blurPasses(source, target, width, height, radius) {
  // Three box blurs approximate a Gaussian of the same radius.
  var scratch = new Float32Array(source.length);
  var sum, count;
  for (var pass = 0; pass < 3; pass++) {
    // Horizontal pass into scratch.
    for (var y = 0; y < height; y++) {
      var row = y * width;
      sum = 0;
      count = 0;
      for (var x = 0; x < width + radius; x++) {
        if (x < width) { sum += source[row + x]; count++; }
        if (x - radius * 2 - 1 >= 0 && x - radius * 2 - 1 < width) {
          sum -= source[row + x - radius * 2 - 1];
          count--;
        }
        var out = x - radius;
        if (out >= 0 && out < width) {
          scratch[row + out] = count > 0 ? sum / count : 0;
        }
      }
    }
    // Vertical pass back into target.
    for (var x = 0; x < width; x++) {
      sum = 0;
      count = 0;
      for (var y = 0; y < height + radius; y++) {
        if (y < height) { sum += scratch[y * width + x]; count++; }
        if (y - radius * 2 - 1 >= 0 && y - radius * 2 - 1 < height) {
          sum -= scratch[(y - radius * 2 - 1) * width + x];
          count--;
        }
        var outY = y - radius;
        if (outY >= 0 && outY < height) {
          target[outY * width + x] = count > 0 ? sum / count : 0;
        }
      }
    }
    source.set(target);
  }
  void target;
}

function blurCoverage(coverage, width, height, blur) {
  var radius = Math.max(1, Math.round(blur / 2));
  var target = new Float32Array(coverage.length);
  blurPasses(coverage, target, width, height, radius);
  return coverage;
}

// Paints a coverage buffer with a paint, using the state of the context.
function paintCoverage(ctx, coverage, paint, skipShadow) {
  var record = ctx.__zipData;
  var surface = record.surface;
  var width = surface.width, height = surface.height;
  var data = surface.data;
  var inverse = matInverse(record.matrix);
  var clip = record.clip;
  var state = record.state;
  var globalAlpha = state.globalAlpha;
  var op = state.globalCompositeOperation;
  if (paint === null || paint === undefined) return;
  if (paint.kind !== 'color' && inverse === null) return;
  void skipShadow;
  var clearUncovered = op === 'copy' || op === 'source-in' || op === 'clear' ||
    op === 'source-out' || op === 'destination-atop' || op === 'destination-in';
  var color = null;
  var lastIndex = -1;
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      var index = y * width + x;
      var cover = coverage[index];
      if (clip !== null) {
        var clipValue = clip[index] / 255;
        if (clipValue <= 0) continue;
        cover *= clipValue;
      }
      if (cover <= 0) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      if (paint.kind === 'color') {
        if (lastIndex !== -2) { color = paint.color; lastIndex = -2; }
      } else {
        var user = matApply(inverse, x + 0.5, y + 0.5);
        color = paint.kind === 'gradient'
          ? evaluateGradient(paint.gradient, user[0], user[1])
          : evaluatePattern(paint.pattern, user[0], user[1]);
      }
      if (color === null) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      var alpha = cover * color.a * globalAlpha;
      compositePixel(data, index * 4, color.r, color.g, color.b, alpha, op);
    }
  }
}
