// --- Images ---

defineMethod('drawImage', function drawImage(image, dx, dy, dw, dh) {
  var data = ensureSurface(this);
  if (!isImageSource(image)) throw new TypeError('the image is not an image source');
  if (isCanvasLike(image)) {
    if (hasOpenLayer(image)) {
      throw domError('InvalidStateError', 'the source canvas has an open layer');
    }
    var canvasSize = ownerSize(image);
    if (canvasSize[0] === 0 || canvasSize[1] === 0) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
  }
  var isElement = image !== null && typeof image === 'object' &&
    (image.localName === 'img' || image.localName === 'image' || image.localName === 'video');
  var source;
  var clean = true;
  if (isElement) {
    var elementEntry = elementImageEntry(image);
    if (elementEntry.status === 'broken') {
      throw domError('InvalidStateError', 'the source image could not be decoded');
    }
    clean = elementEntry.clean !== false;
    source = elementEntry.status === 'ready'
      ? {
        width: elementEntry.image.width, height: elementEntry.image.height,
        data: new Uint8ClampedArray(elementEntry.image.data)
      }
      : null;
  } else {
    if (isCanvasLike(image)) {
      var sourceContext = CONTEXTS.get(image);
      var sourceData = sourceContext && sourceContext.__zipData;
      if (sourceData && sourceData.surface && sourceData.surface.tainted) clean = false;
    }
    source = snapshotSource(image);
  }
  if (!clean) data.surface.tainted = true;
  var args = [];
  for (var i = 1; i < arguments.length; i++) {
    var value = Number(arguments[i]);
    if (!isFinite(value)) return;
    args.push(value);
  }
  var width = source === null ? 0 : source.width;
  var height = source === null ? 0 : source.height;
  var sx, sy, sw, sh, destX, destY, destW, destH;
  if (args.length === 2) {
    destX = args[0]; destY = args[1]; destW = width; destH = height;
    sx = 0; sy = 0; sw = width; sh = height;
  } else if (args.length === 4) {
    destX = args[0]; destY = args[1]; destW = args[2]; destH = args[3];
    sx = 0; sy = 0; sw = width; sh = height;
  } else if (args.length === 8) {
    sx = args[0]; sy = args[1]; sw = args[2]; sh = args[3];
    destX = args[4]; destY = args[5]; destW = args[6]; destH = args[7];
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
  var pts = [];
  for (var c = 0; c < 4; c++) pts.push(corners[c][0], corners[c][1]);
  if (data.surface.invalid) return;
  var coverage = newCoverage(data);
  var polygon = [{ closed: true, pts: pts }];
  rasterizeInto(polygon, 'nonzero', coverage,
    data.surface.width, data.surface.height, 'add');
  if (source === null) {
    source = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
  }
  var scaleX = destW === 0 ? 0 : sw / destW;
  var scaleY = destH === 0 ? 0 : sh / destH;
  var paint = {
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
  paintCoverage(this, coverage, paint);
});

function matScaleMatrix(sx, sy, tx, ty) {
  return [sx, 0, 0, sy, tx, ty];
}

// --- Path2D ---

function Path2D(argument) {
  if (!(this instanceof Path2D)) throw new TypeError("Failed to construct 'Path2D': use new");
  var pen = new Pen();
  PATH2D_DATA.set(this, pen);
  if (argument === undefined) return;
  if (argument instanceof Path2D) {
    var source = PATH2D_DATA.get(argument);
    for (var i = 0; i < source.subs.length; i++) {
      var sub = source.subs[i];
      pen.subs.push({
        closed: sub.closed, pts: sub.pts.slice(),
        start: sub.start ? sub.start.slice() : [sub.pts[0], sub.pts[1]],
        startUser: sub.startUser ? sub.startUser.slice() : null
      });
    }
    return;
  }
  parseSvgPath(pen, String(argument));
}

function parseSvgPath(pen, text) {
  var index = 0;
  var length = text.length;
  var command = null;
  var cx = 0, cy = 0, startX = 0, startY = 0;
  var lastControlX = 0, lastControlY = 0, lastCommand = '';
  function skipSeparators() {
    while (index < length && (/\s/.test(text.charAt(index)) || text.charAt(index) === ',')) index++;
  }
  function readNumber() {
    skipSeparators();
    var match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match === null) return null;
    index += match[0].length;
    return Number(match[0]);
  }
  function flag() {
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
    var relative = command === command.toLowerCase();
    var upper = command.toUpperCase();
    var x, y;
    if (upper === 'M') {
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x += cx; y += cy; }
      pen.moveTo(null, x, y);
      cx = x; cy = y; startX = x; startY = y;
      command = relative ? 'l' : 'L';
      lastCommand = 'M';
    } else if (upper === 'L') {
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x += cx; y += cy; }
      pen.lineTo(null, x, y);
      cx = x; cy = y;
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
      var c1x, c1y;
      if (upper === 'C') {
        c1x = readNumber(); c1y = readNumber();
        if (c1y === null) break;
        if (relative) { c1x += cx; c1y += cy; }
      } else {
        if (lastCommand === 'C' || lastCommand === 'S') {
          c1x = 2 * cx - lastControlX; c1y = 2 * cy - lastControlY;
        } else { c1x = cx; c1y = cy; }
      }
      var c2x = readNumber(), c2y = readNumber();
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { c2x += cx; c2y += cy; x += cx; y += cy; }
      pen.bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
      lastControlX = c2x; lastControlY = c2y;
      cx = x; cy = y;
      lastCommand = upper;
    } else if (upper === 'Q' || upper === 'T') {
      var qx, qy;
      if (upper === 'Q') {
        qx = readNumber(); qy = readNumber();
        if (qy === null) break;
        if (relative) { qx += cx; qy += cy; }
      } else {
        if (lastCommand === 'Q' || lastCommand === 'T') {
          qx = 2 * cx - lastControlX; qy = 2 * cy - lastControlY;
        } else { qx = cx; qy = cy; }
      }
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x += cx; y += cy; }
      pen.quadraticCurveTo(null, qx, qy, x, y);
      lastControlX = qx; lastControlY = qy;
      cx = x; cy = y;
      lastCommand = upper;
    } else if (upper === 'A') {
      var rx = readNumber(), ry = readNumber(), rotation = readNumber();
      if (rotation === null) break;
      var largeArc = flag(), sweep = flag();
      if (sweep === null) break;
      x = readNumber(); y = readNumber();
      if (y === null) break;
      if (relative) { x += cx; y += cy; }
      svgArcTo(pen, cx, cy, rx, ry, rotation, largeArc === 1, sweep === 1, x, y);
      cx = x; cy = y;
      lastCommand = 'A';
    } else {
      break;
    }
  }
}

function svgArcTo(pen, x1, y1, rx, ry, rotation, largeArc, sweep, x2, y2) {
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
  function angleOf(ux, uy, vx, vy) {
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

Path2D.prototype.moveTo = function (x, y) { PATH2D_DATA.get(this).moveTo(null, x, y); };
Path2D.prototype.lineTo = function (x, y) { PATH2D_DATA.get(this).lineTo(null, x, y); };
Path2D.prototype.closePath = function () { PATH2D_DATA.get(this).closePath(); };
Path2D.prototype.quadraticCurveTo = function (cx, cy, x, y) {
  PATH2D_DATA.get(this).quadraticCurveTo(null, cx, cy, x, y);
};
Path2D.prototype.bezierCurveTo = function (c1x, c1y, c2x, c2y, x, y) {
  PATH2D_DATA.get(this).bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
};
Path2D.prototype.arc = function (x, y, radius, start, end, anticlockwise) {
  PATH2D_DATA.get(this).arc(null, x, y, radius, start, end, anticlockwise === true);
};
Path2D.prototype.arcTo = function (x1, y1, x2, y2, radius) {
  PATH2D_DATA.get(this).arcTo(null, x1, y1, x2, y2, radius);
};
Path2D.prototype.ellipse = function (x, y, rx, ry, rotation, start, end, anticlockwise) {
  PATH2D_DATA.get(this).ellipse(null, x, y, rx, ry, rotation, start, end, anticlockwise === true);
};
Path2D.prototype.rect = function (x, y, w, h) { PATH2D_DATA.get(this).rect(null, x, y, w, h); };
Path2D.prototype.roundRect = function (x, y, w, h, radii) {
  PATH2D_DATA.get(this).roundRect(null, x, y, w, h, radii);
};
Path2D.prototype.addPath = function (path, transform) {
  var target = PATH2D_DATA.get(this);
  var source = PATH2D_DATA.get(path);
  if (source === undefined) throw new TypeError('the path is not a Path2D');
  var matrix = null;
  if (transform !== undefined && transform !== null) {
    matrix = [Number(transform.a), Number(transform.b), Number(transform.c),
              Number(transform.d), Number(transform.e), Number(transform.f)];
    for (var i = 0; i < 6; i++) if (!isFinite(matrix[i])) return;
  }
  var subs = transformSubs(source.subs, matrix);
  for (var s = 0; s < subs.length; s++) {
    target.subs.push({
      closed: subs[s].closed,
      pts: subs[s].pts.slice(),
      start: [subs[s].pts[0], subs[s].pts[1]],
      startUser: null
    });
  }
};

