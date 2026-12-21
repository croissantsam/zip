// --- State and transform methods ---

defineMethod('save', function save() {
  var data = ensureSurface(this);
  if (data.stack === undefined) data.stack = [];
  data.stack.push({
    state: copyState(data.state),
    matrix: data.matrix.slice(),
    clip: data.clip
  });
});

defineMethod('restore', function restore() {
  var data = ensureSurface(this);
  // A layer owns its saved state: restore cannot pop the state of the
  // context that existed before the layer.
  if (data.layer !== null && data.layer !== undefined &&
      (data.stack === undefined || data.stack.length <= data.layer.saveDepth)) {
    throw domError('InvalidStateError', 'restore cannot cross the layer');
  }
  if (data.stack === undefined || data.stack.length === 0) return;
  var entry = data.stack.pop() as SaveEntry;
  data.state = entry.state;
  data.matrix = entry.matrix;
  data.clip = entry.clip;
});

defineMethod('reset', function reset() {
  var data = ensureSurface(this);
  var width = data.surface.width, height = data.surface.height;
  resetCanvasState(data, width, height);
});

function hasOpenLayer(owner: CanvasOwner): boolean {
  var ctx = CONTEXTS.get(owner) as CanvasContextLike | undefined;
  if (ctx === undefined) return false;
  var data = ctx.__zipData;
  return data !== undefined && data.layer !== null && data.layer !== undefined;
}

function checkLayerOptions(options: unknown) {
  if (options === undefined || options === null) return;
  if (typeof options !== 'object' && typeof options !== 'function') {
    throw new TypeError('the layer options are not an object');
  }
  var filter = (options as { filter?: unknown }).filter;
  if (filter === null || filter === undefined || typeof filter !== 'object' ||
      Array.isArray(filter)) return;
  checkFilterEntry(filter);
}

// The CanvasFilter init dictionary, as the constructor and the layer options
// read it. A name the engine does not know is kept as it is.
function checkFilterEntry(entry: unknown) {
  if (entry === null || entry === undefined || typeof entry !== 'object') {
    throw new TypeError('the filter is not an object');
  }
  var fields = entry as { name?: unknown; stdDeviation?: unknown; kernelMatrix?: unknown; type?: unknown; values?: unknown; floodColor?: unknown; baseFrequency?: unknown; numOctaves?: unknown; seed?: unknown; stitchTiles?: unknown; [key: string]: unknown };
  var name = fields.name;
  if (name === 'gaussianBlur') {
    var deviation = fields.stdDeviation;
    if (typeof deviation === 'number') {
      if (!isFinite(deviation) || deviation < 0) {
        throw new TypeError('the standard deviation is not a valid number');
      }
      return;
    }
    if (!Array.isArray(deviation) || deviation.length < 1 || deviation.length > 2) {
      throw new TypeError('the standard deviation is not a valid number');
    }
    for (var index = 0; index < deviation.length; index++) {
      var value = deviation[index]!;
      if (typeof value !== 'number' || !isFinite(value) || value < 0) {
        throw new TypeError('the standard deviation is not a valid number');
      }
    }
    return;
  }
  if (name === 'convolveMatrix') {
    var kernel = fields.kernelMatrix;
    if (!Array.isArray(kernel) || kernel.length < 1) {
      throw new TypeError('the kernel matrix is not a matrix');
    }
    var width = -1;
    for (var row = 0; row < kernel.length; row++) {
      var line = kernel[row]!;
      if (!Array.isArray(line)) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      if (width === -1) width = line.length;
      else if (line.length !== width) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      if (kernel.length > 1 && line.length === 0) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      for (var column = 0; column < line.length; column++) {
        var number = line[column]!;
        if (typeof number !== 'number' || !isFinite(number)) {
          throw new TypeError('the kernel matrix holds a non-number');
        }
      }
    }
    return;
  }
  if (name === 'colorMatrix') {
    var type = fields.type;
    if (type === 'hueRotate' || type === 'saturate') {
      if (typeof fields.values !== 'number' || !isFinite(fields.values)) {
        throw new TypeError('the color matrix value is not a number');
      }
      return;
    }
    if (type === 'luminanceToAlpha') return;
    var values = fields.values;
    if (!Array.isArray(values) || values.length !== 20) {
      throw new TypeError('the color matrix values are not 20 numbers');
    }
    for (var item = 0; item < values.length; item++) {
      if (typeof values[item]! !== 'number' || !isFinite(values[item]!)) {
        throw new TypeError('the color matrix value is not a number');
      }
    }
    return;
  }
  if (name === 'dropShadow') {
    checkDropShadow(entry);
    return;
  }
  if (name === 'turbulence') {
    checkTurbulence(entry);
  }
}

function hasOwn(object: unknown, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// WebIDL number conversion: null, booleans and one-item arrays convert to a
// number; a non-finite result throws a TypeError.
function filterNumber(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the filter value is not a finite number');
  return number;
}

function checkDropShadow(entry: unknown) {
  var fields = entry as { name?: unknown; stdDeviation?: unknown; kernelMatrix?: unknown; type?: unknown; values?: unknown; floodColor?: unknown; baseFrequency?: unknown; numOctaves?: unknown; seed?: unknown; stitchTiles?: unknown; [key: string]: unknown };
  var keys = ['dx', 'dy', 'floodOpacity'];
  for (var index = 0; index < keys.length; index++) {
    if (hasOwn(entry, keys[index]!)) filterNumber(fields[keys[index]!]!);
  }
  if (hasOwn(entry, 'stdDeviation')) {
    var deviation = fields.stdDeviation;
    if (Array.isArray(deviation)) {
      if (deviation.length > 2) {
        throw new TypeError('the standard deviation is not a valid number');
      }
      for (var part = 0; part < deviation.length; part++) {
        filterNumber(deviation[part]!);
      }
    } else {
      filterNumber(deviation);
    }
  }
  if (hasOwn(entry, 'floodColor')) {
    var color = fields.floodColor;
    if (typeof color !== 'string') {
      throw new TypeError('the flood color is not a string');
    }
    if (color.trim() !== 'canvas' && parseColor(color) === null) {
      throw new TypeError('the flood color is not a color');
    }
  }
}

function checkTurbulence(entry: unknown) {
  var fields = entry as { name?: unknown; stdDeviation?: unknown; kernelMatrix?: unknown; type?: unknown; values?: unknown; floodColor?: unknown; baseFrequency?: unknown; numOctaves?: unknown; seed?: unknown; stitchTiles?: unknown; [key: string]: unknown };
  if (hasOwn(entry, 'baseFrequency')) {
    var frequency = fields.baseFrequency;
    if (Array.isArray(frequency)) {
      if (frequency.length > 2) {
        throw new TypeError('the base frequency is not a valid number');
      }
      for (var part = 0; part < frequency.length; part++) {
        if (filterNumber(frequency[part]!) < 0) {
          throw new TypeError('the base frequency is negative');
        }
      }
    } else if (filterNumber(frequency) < 0) {
      throw new TypeError('the base frequency is negative');
    }
  }
  if (hasOwn(entry, 'numOctaves') && filterNumber(fields.numOctaves) < 0) {
    throw new TypeError('the octave count is negative');
  }
  if (hasOwn(entry, 'seed')) filterNumber(fields.seed);
  if (hasOwn(entry, 'stitchTiles') && fields.stitchTiles !== 'stitch' &&
      fields.stitchTiles !== 'noStitch') {
    throw new TypeError('the stitch tiles value is not valid');
  }
  if (hasOwn(entry, 'type') && fields.type !== 'fractalNoise' &&
      fields.type !== 'turbulence') {
    throw new TypeError('the turbulence type is not valid');
  }
}

interface CanvasFilter { }

function CanvasFilter(this: CanvasFilter, init: unknown) {
  if (!(this instanceof CanvasFilter)) {
    throw new TypeError("Failed to construct 'CanvasFilter': use new");
  }
  var entries: unknown[];
  if (init === undefined || init === null) entries = [];
  else if (Array.isArray(init)) entries = init;
  else if (typeof init === 'object') entries = [init];
  else throw new TypeError('the filter init is not an object');
  for (var index = 0; index < entries.length; index++) {
    checkFilterEntry(entries[index]!);
  }
  Object.defineProperty(this, Symbol.toStringTag, {
    value: 'CanvasFilter', configurable: true
  });
}

defineMethod('beginLayer', function beginLayer(options: unknown) {
  var data = ensureSurface(this);
  if (data.layer !== null && data.layer !== undefined) {
    throw domError('InvalidStateError', 'a layer is already open');
  }
  checkLayerOptions(options);
  data.layer = { state: copyState(data.state), saveDepth: data.stack.length };
  var state = data.state;
  state.globalAlpha = 1;
  state.globalCompositeOperation = 'source-over';
  state.shadowColor = 'rgba(0, 0, 0, 0)';
  state.shadowColorValue = { r: 0, g: 0, b: 0, a: 0 };
  state.shadowBlur = 0;
  state.shadowOffsetX = 0;
  state.shadowOffsetY = 0;
  state.filter = 'none';
});

defineMethod('endLayer', function endLayer() {
  var data = ensureSurface(this);
  if (data.layer === null || data.layer === undefined) {
    throw domError('InvalidStateError', 'no layer is open');
  }
  if (data.stack !== undefined && data.stack.length > data.layer.saveDepth) {
    throw domError('InvalidStateError', 'a saved state was not restored');
  }
  data.state = data.layer.state;
  data.layer = null;
});

function applyMatrix(ctx: CanvasContextLike, a: unknown, b: unknown, c: unknown, d: unknown, e: unknown, f: unknown) {
  var data = ensureSurface(ctx);
  var values = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
  for (var i = 0; i < 6; i++) {
    if (!isFinite(values[i]!)) return;
  }
  data.matrix = matMultiply(data.matrix, values);
}

defineMethod('scale', function scale(x: unknown, y: unknown) {
  var sx = Number(x), sy = Number(y);
  if (!isFinite(sx) || !isFinite(sy)) return;
  applyMatrix(this, sx, 0, 0, sy, 0, 0);
});

defineMethod('rotate', function rotate(angle: unknown) {
  var value = Number(angle);
  if (!isFinite(value)) return;
  var cos = Math.cos(value), sin = Math.sin(value);
  applyMatrix(this, cos, sin, -sin, cos, 0, 0);
});

defineMethod('translate', function translate(x: unknown, y: unknown) {
  var tx = Number(x), ty = Number(y);
  if (!isFinite(tx) || !isFinite(ty)) return;
  applyMatrix(this, 1, 0, 0, 1, tx, ty);
});

defineMethod('transform', function transform(a: unknown, b: unknown, c: unknown, d: unknown, e: unknown, f: unknown) {
  applyMatrix(this, a, b, c, d, e, f);
});

defineMethod('setTransform', function setTransform(a: unknown, b: unknown, c: unknown, d: unknown, e: unknown, f: unknown) {
  var data = ensureSurface(this);
  if (arguments.length === 0) {
    data.matrix = matIdentity();
    return;
  }
  if (a !== null && typeof a === 'object') {
    var matrix = a as { a?: unknown; b?: unknown; c?: unknown; d?: unknown; e?: unknown; f?: unknown };
    var values = [Number(matrix.a), Number(matrix.b), Number(matrix.c), Number(matrix.d), Number(matrix.e), Number(matrix.f)];
    for (var i = 0; i < 6; i++) {
      if (!isFinite(values[i]!)) return;
    }
    data.matrix = values;
    return;
  }
  var numbers = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
  for (var j = 0; j < 6; j++) {
    if (!isFinite(numbers[j]!)) return;
  }
  data.matrix = numbers;
});

defineMethod('resetTransform', function resetTransform() {
  ensureSurface(this).matrix = matIdentity();
});

defineMethod('getTransform', function getTransform() {
  var data = ensureSurface(this);
  var m = data.matrix.slice();
  var identity = m[0]! === 1 && m[1]! === 0 && m[2]! === 0 && m[3]! === 1 && m[4]! === 0 && m[5]! === 0;
  function matrix16() {
    return [m[0]!, m[1]!, 0, 0, m[2]!, m[3]!, 0, 0, 0, 0, 1, 0, m[4]!, m[5]!, 0, 1];
  }
  return {
    a: m[0]!, b: m[1]!, c: m[2]!, d: m[3]!, e: m[4]!, f: m[5]!,
    m11: m[0]!, m12: m[1]!, m13: 0, m14: 0,
    m21: m[2]!, m22: m[3]!, m23: 0, m24: 0,
    m31: 0, m32: 0, m33: 1, m34: 0,
    m41: m[4]!, m42: m[5]!, m43: 0, m44: 1,
    is2D: true,
    isIdentity: identity,
    toFloat32Array: function () { return new Float32Array(matrix16()); },
    toFloat64Array: function () { return new Float64Array(matrix16()); },
    toString: function () { return 'matrix(' + m.join(', ') + ')'; }
  };
});

// --- Rectangles ---

defineMethod('clearRect', function clearRect(x: unknown, y: unknown, w: unknown, h: unknown) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i]!)) return;
  }
  if (values[2]! === 0 || values[3]! === 0) return;
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0]!, values[1]!, values[2]!, values[3]!);
  clearSubs(this, subs);
});

defineMethod('fillRect', function fillRect(x: unknown, y: unknown, w: unknown, h: unknown) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i]!)) return;
  }
  if (values[2]! === 0 || values[3]! === 0) return;
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0]!, values[1]!, values[2]!, values[3]!);
  fillSubs(this, subs, 'nonzero');
});

defineMethod('strokeRect', function strokeRect(x: unknown, y: unknown, w: unknown, h: unknown) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i]!)) return;
  }
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0]!, values[1]!, values[2]!, values[3]!);
  strokeSubs(this, subs);
});

// --- Paths ---

defineMethod('beginPath', function beginPath() {
  var data = ensureSurface(this);
  data.pen = new (Pen as unknown as new () => Pen)();
});

defineMethod('closePath', function closePath() {
  ensureSurface(this).pen.closePath();
});

defineMethod('moveTo', function moveTo(x: number, y: number) {
  var data = ensureSurface(this);
  data.pen.moveTo(data.matrix, x, y);
});

defineMethod('lineTo', function lineTo(x: number, y: number) {
  var data = ensureSurface(this);
  data.pen.lineTo(data.matrix, x, y);
});

defineMethod('quadraticCurveTo', function quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
  var data = ensureSurface(this);
  data.pen.quadraticCurveTo(data.matrix, cx, cy, x, y);
});

defineMethod('bezierCurveTo', function bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
  var data = ensureSurface(this);
  data.pen.bezierCurveTo(data.matrix, c1x, c1y, c2x, c2y, x, y);
});

defineMethod('arc', function arc(x: number, y: number, radius: number, start: number, end: number, anticlockwise: unknown) {
  var data = ensureSurface(this);
  data.pen.arc(data.matrix, x, y, radius, start, end, Boolean(anticlockwise));
});

defineMethod('arcTo', function arcTo(x1: number, y1: number, x2: number, y2: number, radius: number) {
  var data = ensureSurface(this);
  data.pen.arcTo(data.matrix, x1, y1, x2, y2, radius);
});

defineMethod('ellipse', function ellipse(x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number, anticlockwise: unknown) {
  var data = ensureSurface(this);
  data.pen.ellipse(data.matrix, x, y, rx, ry, rotation, start, end, Boolean(anticlockwise));
});

defineMethod('rect', function rect(x: number, y: number, w: number, h: number) {
  var data = ensureSurface(this);
  data.pen.rect(data.matrix, x, y, w, h);
});

defineMethod('roundRect', function roundRect(x: number, y: number, w: number, h: number, radii: unknown) {
  var data = ensureSurface(this);
  data.pen.roundRect(data.matrix, x, y, w, h, radii);
});

defineMethod('fill', function fill(first: unknown, second: unknown) {
  var data = ensureSurface(this);
  var rule = 'nonzero';
  var path: Path2D | null = null;
  if (first instanceof Path2D) {
    path = first;
    if (second !== undefined) rule = String(second);
  } else if (first !== undefined) {
    rule = String(first);
  }
  if (rule !== 'nonzero' && rule !== 'evenodd') return;
  var subs: SubPath[];
  if (path !== null) {
    subs = transformSubs((PATH2D_DATA.get(path) as { subs: SubPath[] }).subs, data.matrix);
  } else {
    subs = data.pen.subs;
  }
  fillSubs(this, subs, rule);
});

defineMethod('stroke', function stroke(path: unknown) {
  var data = ensureSurface(this);
  var subs: SubPath[];
  if (path instanceof Path2D) {
    subs = transformSubs((PATH2D_DATA.get(path) as { subs: SubPath[] }).subs, data.matrix);
  } else {
    subs = data.pen.subs;
  }
  strokeSubs(this, subs);
});

defineMethod('clip', function clip(first: unknown, second: unknown) {
  var data = ensureSurface(this);
  var rule = 'nonzero';
  var path: Path2D | null = null;
  if (first instanceof Path2D) {
    path = first;
    if (second !== undefined) rule = String(second);
  } else if (first !== undefined) {
    rule = String(first);
  }
  if (rule !== 'nonzero' && rule !== 'evenodd') return;
  var subs = path !== null
    ? transformSubs((PATH2D_DATA.get(path) as { subs: SubPath[] }).subs, data.matrix)
    : data.pen.subs;
  var surface = data.surface;
  if (surface.invalid) return;
  var coverage = rasterizeInto(subs, rule, new Float32Array(surface.width * surface.height), surface.width, surface.height, 'add');
  var mask = new Uint8Array(surface.width * surface.height);
  var previous = data.clip;
  for (var i = 0; i < mask.length; i++) {
    var value = Math.round(Math.min(1, coverage[i]!) * 255);
    if (previous !== null) value = Math.round(value * previous[i]! / 255);
    mask[i] = value;
  }
  data.clip = mask;
});

defineMethod('isPointInPath', function isPointInPath(first: unknown, second: unknown, third: unknown, fourth: unknown) {
  var data = ensureSurface(this);
  var x: number, y: number, rule = 'nonzero';
  var path: Path2D | null = null;
  if (first instanceof Path2D) {
    path = first;
    x = second as number; y = third as number;
    if (fourth !== undefined) rule = String(fourth);
  } else {
    if (first === null || first === undefined || typeof first === 'object' ||
        typeof first === 'function' || typeof first === 'symbol') {
      throw new TypeError('the point is not a number');
    }
    x = first as number; y = second as number;
    if (third !== undefined) rule = String(third);
  }
  x = Number(x); y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return false;
  if (rule !== 'nonzero' && rule !== 'evenodd') {
    throw new TypeError('the winding rule is not valid');
  }
  if (data.surface.invalid) return false;
  var matrix = data.matrix;
  if (Math.abs(matrix[0]! * matrix[3]! - matrix[1]! * matrix[2]!) < 1e-300) return false;
  var subs = path !== null
    ? transformSubs((PATH2D_DATA.get(path) as { subs: SubPath[] }).subs, matrix)
    : data.pen.subs;
  return pointInSubs(subs, x, y, rule);
});

defineMethod('isPointInStroke', function isPointInStroke(first: unknown, second: unknown, third: unknown) {
  var data = ensureSurface(this);
  var x: number, y: number;
  var path: Path2D | null = null;
  if (first instanceof Path2D) {
    path = first; x = second as number; y = third as number;
  } else {
    x = first as number; y = second as number;
  }
  x = Number(x); y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return false;
  var matrix = data.matrix;
  var inverse = matInverse(matrix);
  if (inverse === null) return false;
  var subs = path !== null
    ? (PATH2D_DATA.get(path) as { subs: SubPath[] }).subs
    : transformSubs(data.pen.subs, inverse);
  var point = matApply(inverse, x, y);
  var dash = data.state.lineDash;
  if (dash.length > 0) subs = dashSubs(subs, dash, data.state.lineDashOffset);
  return pointInStrokeSubs(subs, point[0]!, point[1]!, data.state.lineWidth,
    data.state.lineCap, data.state.lineJoin);
});

defineMethod('setLineDash', function setLineDash(segments: ArrayLike<unknown> | null | undefined) {
  var data = ensureSurface(this);
  var list: number[] = [];
  if (segments !== null && segments !== undefined) {
    var length = Number(segments.length);
    if (isFinite(length)) {
      for (var i = 0; i < length; i++) {
        var item = Number(segments[i]!);
        if (!isFinite(item)) throw new TypeError('the line dash holds a non-finite value');
        if (item < 0) throw domError('IndexSizeError', 'the line dash holds a negative value');
        list.push(item);
      }
    }
  }
  if (list.length % 2 === 1) list = list.concat(list);
  data.state.lineDash = list;
});

defineMethod('getLineDash', function getLineDash() {
  var data = ensureSurface(this);
  var source = data.state.lineDash;
  var result: number[] = [];
  for (var i = 0; i < source.length; i++) result.push(source[i]!);
  return result;
});

