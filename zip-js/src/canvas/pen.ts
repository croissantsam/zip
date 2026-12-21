// A path builder. A pen keeps its subpaths as flattened polylines. A context
// passes its current transform so the points land in canvas coordinates at
// the time of each command; a Path2D passes null and keeps user coordinates.

interface Pen {
  subs: SubPath[];
  sub: SubPath | null;
  current: number[] | null;
  currentUser: number[] | null;
  point(matrix: number[] | null, x: number, y: number): number[];
  newSub(device: number[], user: number[] | null): void;
  moveTo(matrix: number[] | null, x: number, y: number): void;
  lineTo(matrix: number[] | null, x: number, y: number): void;
  closePath(): void;
  bezierCurveTo(matrix: number[] | null, c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  quadraticCurveTo(matrix: number[] | null, cx: number, cy: number, x: number, y: number): void;
  arc(matrix: number[] | null, x: number, y: number, radius: number, start: number, end: number, anticlockwise: boolean): void;
  ellipse(matrix: number[] | null, x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number, anticlockwise: boolean): void;
  arcTo(matrix: number[] | null, x1: number, y1: number, x2: number, y2: number, radius: number): void;
  rect(matrix: number[] | null, x: number, y: number, w: number, h: number): void;
  rectDevice(x: number, y: number, w: number, h: number): void;
  roundRect(matrix: number[] | null, x: number, y: number, w: number, h: number, radii: unknown): void;
  lastPoint(first: number[], rest: number[]): number[];
  arcEndUser(x: number, y: number, rx: number, ry: number, rotation: number, end: number): number[];
}

function Pen(this: Pen) {
  this.subs = [];
  this.sub = null;
  this.current = null;
  this.currentUser = null;
}

Pen.prototype.point = function (this: Pen, matrix: number[] | null, x: number, y: number) {
  return matrix ? matApply(matrix, x, y) : [x, y];
};

Pen.prototype.newSub = function (this: Pen, device: number[], user: number[] | null) {
  var sub: SubPath = {
    closed: false,
    pts: [device[0]!, device[1]!],
    start: [device[0]!, device[1]!],
    startUser: user ? [user[0]!, user[1]!] : null
  };
  this.subs.push(sub);
  this.sub = sub;
};

Pen.prototype.moveTo = function (this: Pen, matrix: number[] | null, x: number, y: number) {
  x = Number(x);
  y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return;
  var device = this.point(matrix, x, y);
  this.newSub(device, [x, y]);
  this.current = device;
  this.currentUser = [x, y];
};

Pen.prototype.lineTo = function (this: Pen, matrix: number[] | null, x: number, y: number) {
  x = Number(x);
  y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return;
  if (this.current === null) {
    this.moveTo(matrix, x, y);
    return;
  }
  if (this.sub === null || this.sub.closed) {
    this.newSub(this.current, this.currentUser);
  }
  var device = this.point(matrix, x, y);
  (this.sub as SubPath).pts.push(device[0]!, device[1]!);
  this.current = device;
  this.currentUser = [x, y];
};

Pen.prototype.closePath = function (this: Pen) {
  if (this.sub === null) return;
  this.sub.closed = true;
  this.current = this.sub.start as number[];
  this.currentUser = this.sub.startUser as number[] | null;
};

Pen.prototype.bezierCurveTo = function (this: Pen, matrix: number[] | null, c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
  c1x = Number(c1x); c1y = Number(c1y);
  c2x = Number(c2x); c2y = Number(c2y);
  x = Number(x); y = Number(y);
  if (!isFinite(c1x) || !isFinite(c1y) || !isFinite(c2x) || !isFinite(c2y) ||
      !isFinite(x) || !isFinite(y)) return;
  if (this.current === null || this.sub === null) {
    this.moveTo(matrix, c1x, c1y);
  } else if (this.sub.closed) {
    this.newSub(this.current, this.currentUser);
  }
  var from = this.currentUser as number[];
  var end = appendCubic((this.sub as SubPath).pts, from[0]!, from[1]!, c1x, c1y, c2x, c2y, x, y, matrix);
  this.current = end;
  this.currentUser = [x, y];
};

Pen.prototype.quadraticCurveTo = function (this: Pen, matrix: number[] | null, cx: number, cy: number, x: number, y: number) {
  cx = Number(cx); cy = Number(cy);
  x = Number(x); y = Number(y);
  if (!isFinite(cx) || !isFinite(cy) || !isFinite(x) || !isFinite(y)) return;
  if (this.current === null || this.sub === null) {
    this.moveTo(matrix, cx, cy);
  } else if (this.sub.closed) {
    this.newSub(this.current, this.currentUser);
  }
  var from = this.currentUser as number[];
  var end = appendQuadratic((this.sub as SubPath).pts, from[0]!, from[1]!, cx, cy, x, y, matrix);
  this.current = end;
  this.currentUser = [x, y];
};

Pen.prototype.arc = function (this: Pen, matrix: number[] | null, x: number, y: number, radius: number, start: number, end: number, anticlockwise: boolean) {
  x = Number(x); y = Number(y);
  radius = Number(radius);
  start = Number(start); end = Number(end);
  if (!isFinite(x) || !isFinite(y) || !isFinite(radius) ||
      !isFinite(start) || !isFinite(end)) return;
  if (radius < 0) throw domError('IndexSizeError', 'the radius is negative');
  this.ellipse(matrix, x, y, radius, radius, 0, start, end, anticlockwise);
};

Pen.prototype.ellipse = function (this: Pen, matrix: number[] | null, x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number, anticlockwise: boolean) {
  x = Number(x); y = Number(y);
  rx = Number(rx); ry = Number(ry);
  rotation = Number(rotation);
  start = Number(start); end = Number(end);
  if (!isFinite(x) || !isFinite(y) || !isFinite(rx) || !isFinite(ry) ||
      !isFinite(rotation) || !isFinite(start) || !isFinite(end)) return;
  if (rx < 0 || ry < 0) throw domError('IndexSizeError', 'the radius is negative');
  if (this.current === null || this.sub === null) {
    var arcPoints: number[] = [];
    var first = appendArc(arcPoints, x, y, rx, ry, rotation, start, end, anticlockwise === true, matrix);
    if (first === null) return;
    this.newSub(first, null);
    if (arcPoints.length > 0) (this.sub as SubPath).pts.push.apply((this.sub as SubPath).pts, arcPoints);
    var endPoint = this.lastPoint(first, arcPoints);
    this.current = endPoint;
    this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
    return;
  }
  if ((this.sub as SubPath).closed) this.newSub(this.current, this.currentUser);
  var points: number[] = [];
  var startPoint = appendArc(points, x, y, rx, ry, rotation, start, end, anticlockwise === true, matrix);
  if (startPoint === null) return;
  (this.sub as SubPath).pts.push(startPoint[0]!, startPoint[1]!);
  if (points.length > 0) (this.sub as SubPath).pts.push.apply((this.sub as SubPath).pts, points);
  this.current = this.lastPoint(startPoint, points);
  this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
};

Pen.prototype.lastPoint = function (this: Pen, first: number[], rest: number[]) {
  if (rest.length >= 2) return [rest[rest.length - 2]!, rest[rest.length - 1]!];
  return first;
};

Pen.prototype.arcEndUser = function (this: Pen, x: number, y: number, rx: number, ry: number, rotation: number, end: number) {
  var cosR = Math.cos(rotation), sinR = Math.sin(rotation);
  var ex = rx * Math.cos(end), ey = ry * Math.sin(end);
  return [x + ex * cosR - ey * sinR, y + ex * sinR + ey * cosR];
};

Pen.prototype.arcTo = function (this: Pen, matrix: number[] | null, x1: number, y1: number, x2: number, y2: number, radius: number) {
  x1 = Number(x1); y1 = Number(y1);
  x2 = Number(x2); y2 = Number(y2);
  radius = Number(radius);
  if (!isFinite(x1) || !isFinite(y1) || !isFinite(x2) || !isFinite(y2) ||
      !isFinite(radius)) return;
  if (radius < 0) throw domError('IndexSizeError', 'the radius is negative');
  if (this.current === null || this.currentUser === null) {
    this.moveTo(matrix, x1, y1);
    return;
  }
  var x0 = this.currentUser[0]!, y0 = this.currentUser[1]!;
  if ((x0 === x1 && y0 === y1) || (x1 === x2 && y1 === y2)) {
    this.lineTo(matrix, x1, y1);
    return;
  }
  var u1x = x0 - x1, u1y = y0 - y1;
  var u2x = x2 - x1, u2y = y2 - y1;
  var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
  var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
  if (l1 === 0 || l2 === 0) {
    this.lineTo(matrix, x1, y1);
    return;
  }
  u1x /= l1; u1y /= l1;
  u2x /= l2; u2y /= l2;
  var cross = u1x * u2y - u1y * u2x;
  var dot = u1x * u2x + u1y * u2y;
  if (Math.abs(cross) < 1e-12 || radius === 0) {
    this.lineTo(matrix, x1, y1);
    return;
  }
  var angle = Math.acos(Math.max(-1, Math.min(1, dot)));
  var tangentDistance = radius / Math.tan(angle / 2);
  var t1x = x1 + u1x * tangentDistance, t1y = y1 + u1y * tangentDistance;
  var t2x = x1 + u2x * tangentDistance, t2y = y1 + u2y * tangentDistance;
  var bx = u1x + u2x, by = u1y + u2y;
  var bl = Math.sqrt(bx * bx + by * by);
  if (bl === 0) {
    this.lineTo(matrix, x1, y1);
    return;
  }
  var centerDistance = radius / Math.sin(angle / 2);
  var cx = x1 + bx / bl * centerDistance;
  var cy = y1 + by / bl * centerDistance;
  var startAngle = Math.atan2(t1y - cy, t1x - cx);
  var endAngle = Math.atan2(t2y - cy, t2x - cx);
  this.lineTo(matrix, t1x, t1y);
  this.arc(matrix, cx, cy, radius, startAngle, endAngle, cross > 0);
};

Pen.prototype.rect = function (this: Pen, matrix: number[] | null, x: number, y: number, w: number, h: number) {
  x = Number(x); y = Number(y); w = Number(w); h = Number(h);
  if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return;
  this.moveTo(matrix, x, y);
  this.lineTo(matrix, x + w, y);
  this.lineTo(matrix, x + w, y + h);
  this.lineTo(matrix, x, y + h);
  this.closePath();
};

Pen.prototype.rectDevice = function (this: Pen, x: number, y: number, w: number, h: number) {
  // Adds a closed rectangle whose points are already in canvas coordinates.
  var sub: SubPath = {
    closed: true,
    pts: [x, y, x + w, y, x + w, y + h, x, y + h],
    start: [x, y],
    startUser: null
  };
  this.subs.push(sub);
  this.sub = sub;
  this.current = [x, y];
  this.currentUser = null;
};

function parseRadiusEntry(entry: unknown): number[] {
  if (entry === undefined) return [0, 0];
  if (typeof entry === 'bigint') throw new TypeError('the radius is a bigint');
  if (typeof entry === 'number') {
    var value = Number(entry);
    return [value, value];
  }
  if (entry !== null && typeof entry === 'object') {
    if (typeof (entry as { x?: unknown }).x === 'bigint' || typeof (entry as { y?: unknown }).y === 'bigint') {
      throw new TypeError('the radius is a bigint');
    }
    var x = (entry as { x?: unknown }).x === undefined ? 0 : Number((entry as { x?: unknown }).x);
    var y = (entry as { y?: unknown }).y === undefined ? x : Number((entry as { y?: unknown }).y);
    return [x, y];
  }
  throw new TypeError('the radius is not a number or a point');
}

function parseRadii(radii: unknown): number[][] {
  if (radii === undefined) return [[0, 0], [0, 0], [0, 0], [0, 0]];
  if (radii === null) throw new TypeError('the radius is null');
  if (typeof radii !== 'object' || typeof (radii as { length?: unknown }).length !== 'number') {
    var single = parseRadiusEntry(radii);
    return [single, single.slice(), single.slice(), single.slice()];
  }
  var length = Number((radii as ArrayLike<unknown>).length);
  if (!isFinite(length) || length <= 0 || length !== Math.floor(length) || length > 4) {
    throw new RangeError('the radius list has the wrong length');
  }
  var entries: number[][] = [];
  for (var i = 0; i < length; i++) entries.push(parseRadiusEntry((radii as ArrayLike<unknown>)[i]!));
  if (length === 1) return [entries[0]!, entries[0]!.slice(), entries[0]!.slice(), entries[0]!.slice()];
  if (length === 2) return [entries[0]!, entries[1]!, entries[0]!.slice(), entries[1]!.slice()];
  if (length === 3) return [entries[0]!, entries[1]!, entries[2]!, entries[1]!.slice()];
  return entries;
}

Pen.prototype.roundRect = function (this: Pen, matrix: number[] | null, x: number, y: number, w: number, h: number, radii: unknown) {
  x = Number(x); y = Number(y); w = Number(w); h = Number(h);
  if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return;
  var list = parseRadii(radii);
  for (var i = 0; i < 4; i++) {
    if (!isFinite(list[i]![0]!) || !isFinite(list[i]![1]!)) return;
    if (list[i]![0]! < 0 || list[i]![1]! < 0) {
      throw new RangeError('the radius is negative');
    }
  }
  var tl = list[0]!, tr = list[1]!, br = list[2]!, bl = list[3]!;
  var flip = (w < 0) !== (h < 0);
  if (w < 0) { x += w; w = -w; var swapX = tl; tl = tr; tr = swapX; swapX = bl; bl = br; br = swapX; }
  if (h < 0) { y += h; h = -h; var swapY = tl; tl = bl; bl = swapY; swapY = tr; tr = br; br = swapY; }
  var factor = 1;
  var sum;
  sum = tl[0]! + tr[0]!; if (sum > w && sum > 0) factor = Math.min(factor, w / sum);
  sum = bl[0]! + br[0]!; if (sum > w && sum > 0) factor = Math.min(factor, w / sum);
  sum = tl[1]! + bl[1]!; if (sum > h && sum > 0) factor = Math.min(factor, h / sum);
  sum = tr[1]! + br[1]!; if (sum > h && sum > 0) factor = Math.min(factor, h / sum);
  if (factor < 1) {
    tl = [tl[0]! * factor, tl[1]! * factor];
    tr = [tr[0]! * factor, tr[1]! * factor];
    br = [br[0]! * factor, br[1]! * factor];
    bl = [bl[0]! * factor, bl[1]! * factor];
  }
  this.moveTo(matrix, x + tl[0]!, y);
  this.lineTo(matrix, x + w - tr[0]!, y);
  if (tr[0]! > 0 || tr[1]! > 0) {
    this.ellipse(matrix, x + w - tr[0]!, y + tr[1]!, tr[0]!, tr[1]!, 0, -Math.PI / 2, 0, false);
  }
  this.lineTo(matrix, x + w, y + h - br[1]!);
  if (br[0]! > 0 || br[1]! > 0) {
    this.ellipse(matrix, x + w - br[0]!, y + h - br[1]!, br[0]!, br[1]!, 0, 0, Math.PI / 2, false);
  }
  this.lineTo(matrix, x + bl[0]!, y + h);
  if (bl[0]! > 0 || bl[1]! > 0) {
    this.ellipse(matrix, x + bl[0]!, y + h - bl[1]!, bl[0]!, bl[1]!, 0, Math.PI / 2, Math.PI, false);
  }
  this.lineTo(matrix, x, y + tl[1]!);
  if (tl[0]! > 0 || tl[1]! > 0) {
    this.ellipse(matrix, x + tl[0]!, y + tl[1]!, tl[0]!, tl[1]!, 0, Math.PI, Math.PI * 1.5, false);
  }
  this.closePath();
  if (flip && this.sub !== null) {
    // A negative width or height reverses the direction of the path.
    var pts = this.sub.pts;
    var reversed: number[] = [];
    for (var p = pts.length - 2; p >= 0; p -= 2) reversed.push(pts[p]!, pts[p + 1]!);
    this.sub.pts = reversed;
    this.sub.start = [reversed[0]!, reversed[1]!];
    this.current = this.sub.start;
  }
};

// Moves the subpaths by a device offset.
function translateSubs(subs: SubPath[], dx: number, dy: number): SubPath[] {
  if (dx === 0 && dy === 0) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts: number[] = new Array(sub.pts.length);
    for (var p = 0; p < sub.pts.length; p += 2) {
      pts[p] = sub.pts[p]! + dx;
      pts[p + 1] = sub.pts[p + 1]! + dy;
    }
    result.push({ closed: sub.closed, pts: pts });
  }
  return result;
}

// Transforms the subpaths of `subs` into canvas coordinates with `matrix`.
function transformSubs(subs: SubPath[], matrix: number[] | null): SubPath[] {
  if (matrix === null) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts: number[] = new Array(sub.pts.length);
    for (var p = 0; p < sub.pts.length; p += 2) {
      var x = sub.pts[p]!, y = sub.pts[p + 1]!;
      pts[p] = matrix[0]! * x + matrix[2]! * y + matrix[4]!;
      pts[p + 1] = matrix[1]! * x + matrix[3]! * y + matrix[5]!;
    }
    result.push({ closed: sub.closed, pts: pts });
  }
  return result;
}
