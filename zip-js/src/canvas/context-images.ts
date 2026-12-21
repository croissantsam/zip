// --- Images ---

defineMethod('drawImage', function drawImage(image: unknown, dx: unknown, dy: unknown, dw: unknown, dh: unknown) {
  var data = ensureSurface(this);
  if (!isImageSource(image)) throw new TypeError('the image is not an image source');
  if (isCanvasLike(image as CanvasOwner)) {
    if (hasOpenLayer(image as CanvasOwner)) {
      throw domError('InvalidStateError', 'the source canvas has an open layer');
    }
    var canvasSize = ownerSize(image as CanvasOwner);
    if (canvasSize[0]! === 0 || canvasSize[1]! === 0) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
  }
  var isElement = image !== null && typeof image === 'object' &&
    ((image as CanvasOwner).localName === 'img' || (image as CanvasOwner).localName === 'image' || (image as CanvasOwner).localName === 'video');
  var source: ImageSourceData | null;
  var clean = true;
  if (isElement) {
    var elementEntry = elementImageEntry(image as CanvasOwner);
    if (elementEntry.status === 'broken') {
      throw domError('InvalidStateError', 'the source image could not be decoded');
    }
    clean = elementEntry.clean !== false;
    source = elementEntry.status === 'ready'
      ? {
        width: (elementEntry.image as ImageSourceData).width, height: (elementEntry.image as ImageSourceData).height,
        data: new Uint8ClampedArray((elementEntry.image as ImageSourceData).data)
      }
      : null;
  } else {
    if (isCanvasLike(image as CanvasOwner)) {
      var sourceContext = CONTEXTS.get(image as CanvasOwner) as CanvasContextLike | undefined;
      var sourceData = sourceContext && sourceContext.__zipData;
      if (sourceData && sourceData.surface && sourceData.surface.tainted) clean = false;
    }
    source = snapshotSource(image);
  }
  if (!clean) data.surface.tainted = true;
  var args: number[] = [];
  for (var i = 1; i < arguments.length; i++) {
    var value = Number(arguments[i]!);
    if (!isFinite(value)) return;
    args.push(value);
  }
  var width = source === null ? 0 : source.width;
  var height = source === null ? 0 : source.height;
  var sx: number, sy: number, sw: number, sh: number, destX: number, destY: number, destW: number, destH: number;
  if (args.length === 2) {
    destX = args[0]!; destY = args[1]!; destW = width; destH = height;
    sx = 0; sy = 0; sw = width; sh = height;
  } else if (args.length === 4) {
    destX = args[0]!; destY = args[1]!; destW = args[2]!; destH = args[3]!;
    sx = 0; sy = 0; sw = width; sh = height;
  } else if (args.length === 8) {
    sx = args[0]!; sy = args[1]!; sw = args[2]!; sh = args[3]!;
    destX = args[4]!; destY = args[5]!; destW = args[6]!; destH = args[7]!;
  } else {
    return;
  }
  if (sw === 0 || sh === 0 || destW === 0 || destH === 0) return;
  // A negative size names a rectangle that starts at the other corner.
  // It does not turn the image around.
  if (sw < 0) { sx += sw; sw = -sw; }
  if (sh < 0) { sy += sh; sh = -sh; }
  if (destW < 0) { destX += destW; destW = -destW; }
  if (destH < 0) { destY += destH; destH = -destH; }
  var matrix = data.matrix;
  var corners = [
    matApply(matrix, destX, destY), matApply(matrix, destX + destW, destY),
    matApply(matrix, destX + destW, destY + destH), matApply(matrix, destX, destY + destH)
  ];
  var pts: number[] = [];
  for (var c = 0; c < 4; c++) pts.push(corners[c]![0]!, corners[c]![1]!);
  if (data.surface.invalid) return;
  var coverage = newCoverage(data);
  var polygon: SubPath[] = [{ closed: true, pts: pts }];
  rasterizeInto(polygon, 'nonzero', coverage,
    data.surface.width, data.surface.height, 'add');
  if (source === null) {
    source = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
  }
  var scaleX = destW === 0 ? 0 : sw / destW;
  var scaleY = destH === 0 ? 0 : sh / destH;
  var paint: CanvasPaint = {
    kind: 'pattern',
    pattern: {
      source: source,
      repetition: 'no-repeat',
      smooth: data.state.imageSmoothingEnabled !== false,
      clampEdges: data.state.imageSmoothingEnabled !== false,
      sampleInverse: matScaleMatrix(
        scaleX, scaleY, sx - destX * scaleX, sy - destY * scaleY)
    }
  };
  if (shadowActive(data.state)) {
    var shadowPolygon = translateSubs(polygon, data.state.shadowOffsetX, data.state.shadowOffsetY);
    var shadowCoverage = newCoverage(data);
    rasterizeInto(shadowPolygon, 'nonzero', shadowCoverage,
      data.surface.width, data.surface.height, 'add');
    multiplyShadowAlpha(this, shadowCoverage, paint,
      data.state.shadowOffsetX, data.state.shadowOffsetY);
    paintShadowCoverage(this, shadowCoverage);
  }
  paintCoverage(this as unknown as CoverageContext, coverage, paint);
});

function matScaleMatrix(sx: number, sy: number, tx: number, ty: number): number[] {
  return [sx, 0, 0, sy, tx, ty];
}

// --- Path2D ---

interface Path2D { }

function Path2D(this: Path2D, argument: unknown) {
  if (!(this instanceof Path2D)) throw new TypeError("Failed to construct 'Path2D': use new");
  var pen = new (Pen as unknown as new () => Pen)();
  PATH2D_DATA.set(this, pen);
  if (argument === undefined) return;
  if (argument instanceof Path2D) {
    var source = PATH2D_DATA.get(argument) as Pen;
    for (var i = 0; i < source.subs.length; i++) {
      var sub = source.subs[i]!;
      pen.subs.push({
        closed: sub.closed, pts: sub.pts.slice(),
        start: sub.start ? sub.start.slice() : [sub.pts[0]!, sub.pts[1]!],
        startUser: sub.startUser ? sub.startUser.slice() : null
      });
    }
    return;
  }
  parseSvgPath(pen, String(argument));
}

function parseSvgPath(pen: Pen, text: string) {
  var index = 0;
  var length = text.length;
  var command: string | null = null;
  var cx = 0, cy = 0, startX = 0, startY = 0;
  var lastControlX = 0, lastControlY = 0, lastCommand = '';
  function skipSeparators() {
    while (index < length && (/\s/.test(text.charAt(index)) || text.charAt(index) === ',')) index++;
  }
  function readNumber(): number | null {
    skipSeparators();
    var match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match === null) return null;
    index += match[0]!.length;
    return Number(match[0]!);
  }
  function flag(): number | null {
    skipSeparators();
    var ch = text.charAt(index);
    if (ch === '0' || ch === '1') { index++; return ch === '1' ? 1 : 0; }
    return null;
  }
  while (true) {
    skipSeparators();
    if (index >= length) break;
    var ch = text.charAt(index);
    if (/[A-Za-z]/.test(ch)) { command = ch; index++; }
    else if (command === null) break;
    if (command === 'Z' || command === 'z') {
      pen.closePath();
      cx = startX; cy = startY;
      command = null;
      lastCommand = 'Z';
      continue;
    }
    var relative: boolean = command === command.toLowerCase();
    var upper = command.toUpperCase();
    var x: number | null, y: number | null;
    if (upper === 'M') {
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x = (x as number) + cx; y += cy; }
      pen.moveTo(null, x as number, y);
      cx = x as number; cy = y; startX = x as number; startY = y;
      command = relative ? 'l' : 'L';
      lastCommand = 'M';
    } else if (upper === 'L') {
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x = (x as number) + cx; y += cy; }
      pen.lineTo(null, x as number, y);
      cx = x as number; cy = y;
      lastCommand = 'L';
    } else if (upper === 'H') {
      x = readNumber();
      if (x === null) break;
      if (relative) x += cx;
      pen.lineTo(null, x, cy);
      cx = x;
      lastCommand = 'H';
    } else if (upper === 'V') {
      y = readNumber();
      if (y === null) break;
      if (relative) y += cy;
      pen.lineTo(null, cx, y);
      cy = y;
      lastCommand = 'V';
    } else if (upper === 'C' || upper === 'S') {
      var c1x: number, c1y: number;
      if (upper === 'C') {
        c1x = readNumber() as number; c1y = readNumber() as number;
        if (c1y === null) break;
        if (relative) { c1x += cx; c1y += cy; }
      } else {
        if (lastCommand === 'C' || lastCommand === 'S') {
          c1x = 2 * cx - lastControlX; c1y = 2 * cy - lastControlY;
        } else { c1x = cx; c1y = cy; }
      }
      var c2x = readNumber() as number, c2y = readNumber() as number;
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { c2x += cx; c2y += cy; x = (x as number) + cx; y += cy; }
      pen.bezierCurveTo(null, c1x, c1y, c2x, c2y, x as number, y);
      lastControlX = c2x; lastControlY = c2y;
      cx = x as number; cy = y;
      lastCommand = upper;
    } else if (upper === 'Q' || upper === 'T') {
      var qx: number, qy: number;
      if (upper === 'Q') {
        qx = readNumber() as number; qy = readNumber() as number;
        if (qy === null) break;
        if (relative) { qx += cx; qy += cy; }
      } else {
        if (lastCommand === 'Q' || lastCommand === 'T') {
          qx = 2 * cx - lastControlX; qy = 2 * cy - lastControlY;
        } else { qx = cx; qy = cy; }
      }
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x = (x as number) + cx; y += cy; }
      pen.quadraticCurveTo(null, qx, qy, x as number, y);
      lastControlX = qx; lastControlY = qy;
      cx = x as number; cy = y;
      lastCommand = upper;
    } else if (upper === 'A') {
      var rx = readNumber() as number, ry = readNumber() as number, rotation = readNumber();
      if (rotation === null) break;
      var largeArc = flag(), sweep = flag();
      if (sweep === null) break;
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x = (x as number) + cx; y += cy; }
      svgArcTo(pen, cx, cy, rx, ry, rotation, largeArc === 1, sweep === 1, x as number, y);
      cx = x as number; cy = y;
      lastCommand = 'A';
    } else {
      break;
    }
  }
}

function svgArcTo(pen: Pen, x1: number, y1: number, rx: number, ry: number, rotation: number, largeArc: boolean, sweep: boolean, x2: number, y2: number) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx === 0 || ry === 0) { pen.lineTo(null, x2, y2); return; }
  var angle = rotation * Math.PI / 180;
  var cos = Math.cos(angle), sin = Math.sin(angle);
  var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  var x1p = cos * dx + sin * dy;
  var y1p = -sin * dx + cos * dy;
  var lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { var factor = Math.sqrt(lambda); rx *= factor; ry *= factor; }
  var numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  var denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  var coefficient = denominator === 0 ? 0 : Math.sqrt(Math.max(0, numerator / denominator));
  if (largeArc === sweep) coefficient = -coefficient;
  var cxp = coefficient * rx * y1p / ry;
  var cyp = -coefficient * ry * x1p / rx;
  var centerX = cos * cxp - sin * cyp + (x1 + x2) / 2;
  var centerY = sin * cxp + cos * cyp + (y1 + y2) / 2;
  function angleOf(ux: number, uy: number, vx: number, vy: number) {
    var dot = ux * vx + uy * vy;
    var length = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    var value = length === 0 ? 1 : Math.max(-1, Math.min(1, dot / length));
    var sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(value);
  }
  var startAngle = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  var sweepAngle = angleOf((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  else if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  pen.ellipse(null, centerX, centerY, rx, ry, angle, startAngle, startAngle + sweepAngle, !sweep);
}

Path2D.prototype.moveTo = function (this: Path2D, x: number, y: number) { (PATH2D_DATA.get(this) as Pen).moveTo(null, x, y); };
Path2D.prototype.lineTo = function (this: Path2D, x: number, y: number) { (PATH2D_DATA.get(this) as Pen).lineTo(null, x, y); };
Path2D.prototype.closePath = function (this: Path2D) { (PATH2D_DATA.get(this) as Pen).closePath(); };
Path2D.prototype.quadraticCurveTo = function (this: Path2D, cx: number, cy: number, x: number, y: number) {
  (PATH2D_DATA.get(this) as Pen).quadraticCurveTo(null, cx, cy, x, y);
};
Path2D.prototype.bezierCurveTo = function (this: Path2D, c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
  (PATH2D_DATA.get(this) as Pen).bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
};
Path2D.prototype.arc = function (this: Path2D, x: number, y: number, radius: number, start: number, end: number, anticlockwise: unknown) {
  (PATH2D_DATA.get(this) as Pen).arc(null, x, y, radius, start, end, anticlockwise === true);
};
Path2D.prototype.arcTo = function (this: Path2D, x1: number, y1: number, x2: number, y2: number, radius: number) {
  (PATH2D_DATA.get(this) as Pen).arcTo(null, x1, y1, x2, y2, radius);
};
Path2D.prototype.ellipse = function (this: Path2D, x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number, anticlockwise: unknown) {
  (PATH2D_DATA.get(this) as Pen).ellipse(null, x, y, rx, ry, rotation, start, end, anticlockwise === true);
};
Path2D.prototype.rect = function (this: Path2D, x: number, y: number, w: number, h: number) { (PATH2D_DATA.get(this) as Pen).rect(null, x, y, w, h); };
Path2D.prototype.roundRect = function (this: Path2D, x: number, y: number, w: number, h: number, radii: unknown) {
  (PATH2D_DATA.get(this) as Pen).roundRect(null, x, y, w, h, radii);
};
Path2D.prototype.addPath = function (this: Path2D, path: unknown, transform: unknown) {
  var target = PATH2D_DATA.get(this) as Pen;
  var source = PATH2D_DATA.get(path as object) as Pen | undefined;
  if (source === undefined) throw new TypeError('the path is not a Path2D');
  var matrix = null;
  if (transform !== undefined && transform !== null) {
    matrix = [Number((transform as { a?: unknown }).a), Number((transform as { b?: unknown }).b), Number((transform as { c?: unknown }).c),
              Number((transform as { d?: unknown }).d), Number((transform as { e?: unknown }).e), Number((transform as { f?: unknown }).f)];
    for (var i = 0; i < 6; i++) if (!isFinite(matrix[i]!)) return;
  }
  var subs = transformSubs(source.subs, matrix);
  for (var s = 0; s < subs.length; s++) {
    target.subs.push({
      closed: subs[s]!.closed,
      pts: subs[s]!.pts.slice(),
      start: [subs[s]!.pts[0]!, subs[s]!.pts[1]!],
      startUser: null
    });
  }
};

