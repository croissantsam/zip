// Builds the edge list of a path in device coordinates.
function pathEdges(subs: SubPath[]): number[][] {
  var edges: number[][] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j + 1 < count; j++) {
      edges.push([pts[j * 2]!, pts[j * 2 + 1]!, pts[j * 2 + 2]!, pts[j * 2 + 3]!]);
    }
    var last = (count - 1) * 2;
    if (pts[last]! !== pts[0]! || pts[last + 1]! !== pts[1]!) {
      edges.push([pts[last]!, pts[last + 1]!, pts[0]!, pts[1]!]);
    }
  }
  return edges;
}

var SCANLINE_SAMPLES = 4;

// Rasterizes subpaths into a coverage buffer. `mode` is 'add' for a fresh
// fill and 'max' to union a piece of a stroke into the buffer.
function rasterizeInto(subs: SubPath[], rule: string, coverage: Float32Array, width: number, height: number, mode: string): Float32Array {
  if (mode === 'max') {
    var scratch = new Float32Array(coverage.length);
    rasterizeInto(subs, rule, scratch, width, height, 'add');
    for (var merge = 0; merge < coverage.length; merge++) {
      if (scratch[merge]! > coverage[merge]!) coverage[merge] = scratch[merge]!;
    }
    return coverage;
  }
  var edges = pathEdges(subs);
  if (edges.length === 0) return coverage;
  var minY = Infinity, maxY = -Infinity;
  for (var e = 0; e < edges.length; e++) {
    var ey0 = edges[e]![1]!, ey1 = edges[e]![3]!;
    if (ey0 < minY) minY = ey0;
    if (ey0 > maxY) maxY = ey0;
    if (ey1 < minY) minY = ey1;
    if (ey1 > maxY) maxY = ey1;
  }
  var firstRow = Math.max(0, Math.floor(minY));
  var lastRow = Math.min(height, Math.ceil(maxY));
  if (firstRow >= lastRow) return coverage;
  var evenOdd = rule === 'evenodd';
  var crossings: number[][] = [];
  for (var py = firstRow; py < lastRow; py++) {
    for (var s = 0; s < SCANLINE_SAMPLES; s++) {
      var ys = py + (s + 0.5) / SCANLINE_SAMPLES;
      crossings.length = 0;
      for (var i = 0; i < edges.length; i++) {
        var edge = edges[i]!;
        var y0 = edge[1]!, y1 = edge[3]!;
        if ((y0 <= ys && ys < y1) || (y1 <= ys && ys < y0)) {
          var x0 = edge[0]!, x1 = edge[2]!;
          var x = x0 + (ys - y0) * (x1 - x0) / (y1 - y0);
          crossings.push([x, y1 > y0 ? 1 : -1]);
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort(function (a: number[], b: number[]): number { return a[0]! - b[0]!; });
      var winding = 0;
      var spanStart = 0;
      var inside = false;
      for (var c = 0; c < crossings.length; c++) {
        var cx = crossings[c]![0]!;
        var dir = crossings[c]![1]!;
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

function paintSpan(coverage: Float32Array, width: number, row: number, from: number, to: number, mode: string) {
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
      if (value > coverage[index]!) coverage[index] = value;
    } else {
      coverage[index]! += value;
      if (coverage[index]! > 1) coverage[index] = 1;
    }
  }
}

function circlePolygon(cx: number, cy: number, radius: number, extraScale?: number): SubPath {
  var scale = extraScale === undefined ? 1 : extraScale;
  var steps = Math.max(12, Math.min(180, Math.ceil(radius * scale * 4)));
  var pts: number[] = [];
  for (var i = 0; i < steps; i++) {
    var angle = i * TWO_PI / steps;
    pts.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  return { closed: true, pts: pts };
}

function rectPolygon(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): SubPath {
  return { closed: true, pts: [x0, y0, x1, y1, x2, y2, x3, y3] };
}

// Transforms one stroke piece into canvas coordinates and adds it.
function stampPiece(piece: SubPath[], matrix: number[] | null, coverage: Float32Array, width: number, height: number) {
  var subs = matrix ? transformSubs(piece, matrix) : piece;
  rasterizeInto(subs, 'nonzero', coverage, width, height, 'add');
}

// Rasterizes a stroke of the subpaths into a coverage buffer. The subpaths are
// in user coordinates and the pen shape is mapped by `matrix`.
function rasterizeStroke(subs: SubPath[], lineWidth: number, cap: string, join: string, miterLimit: number, matrix: number[] | null, coverage: Float32Array, width: number, height: number) {
  if (!(lineWidth > 0)) return;
  var half = lineWidth / 2;
  var deviceScale = matrix ? matScale(matrix) : 1;
  var piece: SubPath[] = [null as unknown as SubPath];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    // Drop repeated points so a zero-length segment adds no direction.
    var clean: number[] = [];
    for (var p = 0; p < count; p++) {
      var x = pts[p * 2]!, y = pts[p * 2 + 1]!;
      var n = clean.length;
      if (n >= 2 && clean[n - 2]! === x && clean[n - 1]! === y) continue;
      clean.push(x, y);
    }
    var total = clean.length / 2;
    if (total < 2) continue;
    var closed = sub.closed;
    if (closed && total > 2 && clean[0]! === clean[(total - 1) * 2]! &&
        clean[1]! === clean[(total - 1) * 2 + 1]!) {
      clean.length -= 2;
      total -= 1;
    }
    var segments = closed ? total : total - 1;
    for (var s = 0; s < segments; s++) {
      var ax = clean[s * 2]!, ay = clean[s * 2 + 1]!;
      var bx = clean[((s + 1) % total) * 2]!, by = clean[((s + 1) % total) * 2 + 1]!;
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
      var ix = clean[((j - 1 + total) % total) * 2]!, iy = clean[((j - 1 + total) % total) * 2 + 1]!;
      var vx = clean[j * 2]!, vy = clean[j * 2 + 1]!;
      var wx = clean[((j + 1) % total) * 2]!, wy = clean[((j + 1) % total) * 2 + 1]!;
      addJoin(piece, matrix, deviceScale, coverage, width, height, ix, iy, vx, vy, wx, wy, half, join, miterLimit);
    }
    if (!closed) {
      var sx = clean[0]!, sy = clean[1]!;
      var sdx = clean[2]! - sx, sdy = clean[3]! - sy;
      var sl = Math.sqrt(sdx * sdx + sdy * sdy);
      // The start cap extends behind the first point, against the line.
      if (sl > 0) addCap(piece, matrix, deviceScale, coverage, width, height, sx, sy, -sdx / sl, -sdy / sl, half, cap);
      var ex = clean[(total - 1) * 2]!, ey = clean[(total - 1) * 2 + 1]!;
      var edx = ex - clean[(total - 2) * 2]!, edy = ey - clean[(total - 2) * 2 + 1]!;
      var el = Math.sqrt(edx * edx + edy * edy);
      if (el > 0) addCap(piece, matrix, deviceScale, coverage, width, height, ex, ey, edx / el, edy / el, half, cap);
    }
  }
}

function addJoin(piece: SubPath[], matrix: number[] | null, deviceScale: number, coverage: Float32Array, width: number, height: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, half: number, join: string, miterLimit: number) {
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

function addCap(piece: SubPath[], matrix: number[] | null, deviceScale: number, coverage: Float32Array, width: number, height: number, x: number, y: number, ux: number, uy: number, half: number, cap: string) {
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

