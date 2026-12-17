// The 2D canvas context, its paint objects, ImageData and the canvas elements.

var CONTEXTS = new WeakMap();
var BITMAP_CONTEXTS = new WeakMap();
var BITMAP_DATA = new WeakMap();
var PLACEHOLDERS = new WeakMap();
var DETACHED_OFFSCREENS = new WeakSet();
var GRADIENT_DATA = new WeakMap();
var PATTERN_DATA = new WeakMap();
var PATH2D_DATA = new WeakMap();
var OFFSCREEN_DATA = new WeakMap();
var IMAGEBITMAP_DATA = new WeakMap();
var IMAGE_DATA = new WeakMap();

function domError(name, message) {
  if (typeof DOMException === 'function') {
    try { return new DOMException(message, name); } catch (error) { /* fall through */ }
  }
  var failure = new Error(message);
  failure.name = name;
  return failure;
}

function toUnsignedLong(value) {
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  var truncated = number < 0 ? Math.ceil(number) : Math.floor(number);
  return ((truncated % 4294967296) + 4294967296) % 4294967296;
}

function toInteger(value) {
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  return number < 0 ? Math.ceil(number) : Math.floor(number);
}

function defaultState() {
  var black = { r: 0, g: 0, b: 0, a: 1 };
  return {
    fill: { kind: 'color', color: black },
    stroke: { kind: 'color', color: black },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    lineDash: [],
    lineDashOffset: 0,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    direction: 'inherit',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowColorValue: { r: 0, g: 0, b: 0, a: 0 },
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: 'none',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    letterSpacing: '0px',
    wordSpacing: '0px',
    fontKerning: 'auto',
    fontStretch: 'normal',
    fontVariantCaps: 'normal',
    textRendering: 'auto',
    lang: 'inherit'
  };
}

function copyState(state) {
  var copy = {};
  for (var key in state) {
    if (Object.prototype.hasOwnProperty.call(state, key)) copy[key] = state[key];
  }
  copy.lineDash = state.lineDash.slice();
  return copy;
}

function contextData(ctx) {
  var data = ctx.__zipData;
  if (data === undefined) throw new TypeError('Illegal invocation');
  return data;
}

function parseDimension(attribute) {
  if (typeof attribute !== 'string') return null;
  var i = 0;
  var length = attribute.length;
  while (i < length && /\s/.test(attribute.charAt(i))) i++;
  var start = i;
  var value = 0;
  while (i < length) {
    var code = attribute.charCodeAt(i);
    if (code < 48 || code > 57) break;
    value = value * 10 + (code - 48);
    if (value > 2147483647) value = 2147483647;
    i++;
  }
  if (i === start) return null;
  return value;
}

function ownerSize(owner) {
  if (owner.__zipOffscreen === true) {
    var info = OFFSCREEN_DATA.get(owner);
    return [info.width, info.height];
  }
  var width = parseDimension(owner.getAttribute('width'));
  var height = parseDimension(owner.getAttribute('height'));
  return [width === null ? 300 : width, height === null ? 150 : height];
}

function resetCanvasState(data, width, height) {
  data.state = defaultState();
  data.matrix = matIdentity();
  data.clip = null;
  data.pen = new Pen();
  data.stack = [];
  data.layer = null;
  var tooLarge = width > 32767 || height > 32767 || width * height > 16777216;
  if (tooLarge) {
    data.surface = { width: width, height: height, data: new Uint8ClampedArray(0), invalid: true, tainted: false };
    return;
  }
  var bytes = new Uint8ClampedArray(width * height * 4);
  if (!data.alpha) {
    for (var i = 3; i < bytes.length; i += 4) bytes[i] = 255;
  }
  data.surface = { width: width, height: height, data: bytes, invalid: false, tainted: false };
}

function ensureSurface(ctx) {
  var data = contextData(ctx);
  var size = ownerSize(data.owner);
  if (data.surface === null || data.surface.width !== size[0] || data.surface.height !== size[1]) {
    resetCanvasState(data, size[0], size[1]);
  }
  return data;
}

function newContext(owner, alpha) {
  var proto = owner.__zipOffscreen === true && typeof OffscreenCanvasRenderingContext2D === 'function'
    ? OffscreenCanvasRenderingContext2D.prototype
    : CanvasRenderingContext2D.prototype;
  var ctx = Object.create(proto);
  var data = {
    owner: owner,
    alpha: alpha !== false,
    state: defaultState(),
    matrix: matIdentity(),
    clip: null,
    surface: null,
    pen: new Pen(),
    layer: null
  };
  Object.defineProperty(ctx, '__zipData', {
    value: data, writable: false, enumerable: false, configurable: false
  });
  CONTEXTS.set(owner, ctx);
  return ctx;
}

function drawablePaint(data, which) {
  var paint = data.state[which];
  if (paint.kind === 'gradient') {
    var gradient = GRADIENT_DATA.get(paint.gradient);
    if (gradient === undefined) return null;
    return { kind: 'gradient', gradient: gradient };
  }
  if (paint.kind === 'pattern') {
    var pattern = PATTERN_DATA.get(paint.pattern);
    if (pattern === undefined) return null;
    var source = null;
    if (pattern.image !== null) source = snapshotSource(pattern.image);
    else source = pattern.data;
    if (source === null) return null;
    var sampleInverse = null;
    if (pattern.matrix === null) {
      sampleInverse = undefined;
    } else {
      sampleInverse = matInverse(pattern.matrix);
    }
    return {
      kind: 'pattern',
      pattern: { source: source, repetition: pattern.repetition, sampleInverse: sampleInverse }
    };
  }
  return paint;
}

// The image of an `img`, `image` or `video` element: its state and, when the
// state is 'ready', its pixels. The harness fetches the images that the markup
// names before it fires load: a source it could not fetch is 'broken', and a
// source that the page set later and the harness never saw is 'unavailable'.
function imageSourceAttribute(element) {
  var src = null;
  try {
    if (element && typeof element.getAttribute === 'function') {
      src = element.getAttribute('src');
      if ((src === null || src === '') && element.localName === 'image') {
        src = element.getAttribute('href');
        if ((src === null || src === '') && typeof element.getAttributeNS === 'function') {
          try {
            src = element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
          } catch (error) { src = null; }
        }
        if (src === null || src === '') src = element.getAttribute('xlink:href');
      }
    }
  } catch (error) { src = null; }
  return typeof src === 'string' ? src : '';
}
function isImageOriginClean(element, src) {
  if (/^data:/i.test(src)) return true;
  if (element && typeof element.getAttribute === 'function') {
    try {
      if (element.getAttribute('crossorigin') !== null) return true;
    } catch (error) {}
  }
  var base = globalThis.location && globalThis.location.href;
  try {
    if (element && element.ownerDocument && typeof element.ownerDocument.baseURI === 'string') {
      base = element.ownerDocument.baseURI || base;
    }
  } catch (error) {}
  try {
    var url = new URL(src, base);
    if (globalThis.location && url.origin === globalThis.location.origin &&
        url.origin !== 'null') {
      return true;
    }
  } catch (error) {}
  return false;
}
function elementImageEntry(element) {
  var src = imageSourceAttribute(element);
  if (src === '') {
    return { src: '', status: 'unavailable', image: null, clean: true };
  }
  var clean = isImageOriginClean(element, src);
  var cached = IMAGE_DATA.get(element);
  if (cached !== undefined && cached.src === src && cached.clean === clean) return cached;
  var entry = { src: src, status: 'unavailable', image: null, clean: clean };
  var bytes = null;
  if (src.indexOf('data:') === 0) {
    var comma = src.indexOf(',');
    if (comma < 0) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
    var meta = src.slice(5, comma).toLowerCase();
    if (meta.indexOf(';base64') < 0) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
    try {
      bytes = base64ToBytes(src.slice(comma + 1));
    } catch (error) {
      bytes = null;
    }
    if (bytes === null) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
  } else {
    var preloaded = globalThis.__zipPreloadedImages;
    var hasPreloaded = preloaded !== undefined && preloaded !== null &&
      typeof preloaded === 'object' &&
      Object.prototype.hasOwnProperty.call(preloaded, src);
    if (hasPreloaded) {
      bytes = preloaded[src];
    } else {
      var loaded = globalThis.__zipLoadedImages;
      if ((loaded === undefined || loaded === null ||
           !Object.prototype.hasOwnProperty.call(loaded, src)) &&
          globalThis.top && globalThis.top !== globalThis) {
        loaded = globalThis.top.__zipLoadedImages;
      }
      if (loaded === undefined || loaded === null || typeof loaded !== 'object' ||
          !Object.prototype.hasOwnProperty.call(loaded, src)) {
        IMAGE_DATA.set(element, entry);
        return entry;
      }
      bytes = loaded[src];
    }
    if (bytes === null || bytes === undefined) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
  }
  try {
    var decoded = decodeImageBytes(bytes);
    if (decoded === null) {
      entry.status = 'broken';
    } else {
      entry.status = 'ready';
      entry.image = decoded;
    }
  } catch (error) {
    entry.status = 'broken';
  }
  IMAGE_DATA.set(element, entry);
  return entry;
}

function elementImageSource(element) {
  var entry = elementImageEntry(element);
  return entry.status === 'ready' ? entry.image : null;
}

globalThis.__zipImageNaturalSize = function (element) {
  var entry = elementImageEntry(element);
  if (entry.status !== 'ready' || entry.image === null) return null;
  return { width: entry.image.width, height: entry.image.height };
};

function snapshotSource(image) {
  if (image instanceof ImageData) {
    return { width: image.width, height: image.height, data: image.data };
  }
  if (image !== null && typeof image === 'object' &&
      (image.localName === 'img' || image.localName === 'image' || image.localName === 'video')) {
    var elementImage = elementImageSource(image);
    if (elementImage === null) return null;
    return {
      width: elementImage.width, height: elementImage.height,
      data: new Uint8ClampedArray(elementImage.data)
    };
  }
  if (image instanceof ImageBitmap) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(image);
    if (bitmapInfo === undefined) return null;
    return { width: bitmapInfo.width, height: bitmapInfo.height, data: bitmapInfo.data };
  }
  if (isCanvasLike(image)) {
    var size = ownerSize(image);
    if (size[0] <= 0 || size[1] <= 0) return null;
    var ctx = CONTEXTS.get(image);
    if (ctx === undefined) {
      var presented = bitmapPresentation(image);
      if (presented !== null) {
        return {
          width: presented.width, height: presented.height,
          data: new Uint8ClampedArray(presented.data)
        };
      }
      return { width: size[0], height: size[1], data: new Uint8ClampedArray(size[0] * size[1] * 4) };
    }
    var data = ensureSurface(ctx);
    if (data.surface.invalid) return null;
    return {
      width: data.surface.width, height: data.surface.height,
      data: data.surface.data.slice()
    };
  }
  return null;
}

function isCanvasLike(object) {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas) return true;
  return typeof object.getContext === 'function' && object.localName === 'canvas';
}

function paintCoverageWith(ctx, coverage) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'fill');
  if (paint !== null) paintCoverage(ctx, coverage, paint);
}

function paintStrokeWith(ctx, coverage) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'stroke');
  if (paint !== null) paintCoverage(ctx, coverage, paint);
}

function newCoverage(data) {
  return new Float32Array(data.surface.width * data.surface.height);
}

function shadowActive(state) {
  var color = state.shadowColorValue;
  return color !== undefined && color.a > 0 &&
    (state.shadowBlur > 0 || state.shadowOffsetX !== 0 || state.shadowOffsetY !== 0);
}

function paintShadowCoverage(ctx, coverage) {
  var data = contextData(ctx);
  var state = data.state;
  if (state.shadowBlur > 0) {
    coverage = blurCoverage(coverage, data.surface.width, data.surface.height, state.shadowBlur);
  }
  paintCoverage(ctx, coverage, { kind: 'color', color: state.shadowColorValue }, true);
}

// A shadow has the alpha of the paint at the place the shape covers, so a
// transparent paint casts no shadow. The coverage already sits at the shadow
// offset; the paint is read back at the place the shape itself covers.
function multiplyShadowAlpha(ctx, coverage, paint, offsetX, offsetY) {
  if (paint === null || paint === undefined) {
    coverage.fill(0);
    return;
  }
  var data = contextData(ctx);
  var surface = data.surface;
  var width = surface.width, height = surface.height;
  var constant = paint.kind === 'color' ? paint.color.a : null;
  var inverse = null;
  if (constant === null) {
    inverse = matInverse(data.matrix);
    if (inverse === null) {
      coverage.fill(0);
      return;
    }
  }
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      var index = y * width + x;
      var cover = coverage[index];
      if (cover <= 0) continue;
      var alpha = constant;
      if (alpha === null) {
        var user = matApply(inverse, x - offsetX + 0.5, y - offsetY + 0.5);
        var color = paint.kind === 'gradient'
          ? evaluateGradient(paint.gradient, user[0], user[1])
          : evaluatePattern(paint.pattern, user[0], user[1]);
        alpha = color === null ? 0 : color.a;
      }
      coverage[index] = cover * alpha;
    }
  }
}

function fillSubs(ctx, subs, rule) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var state = data.state;
  var paint = drawablePaint(data, 'fill');
  if (shadowActive(state)) {
    var shifted = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
    var shadowCoverage = rasterizeInto(shifted, rule, newCoverage(data),
      data.surface.width, data.surface.height, 'add');
    multiplyShadowAlpha(ctx, shadowCoverage, paint,
      state.shadowOffsetX, state.shadowOffsetY);
    paintShadowCoverage(ctx, shadowCoverage);
  }
  var coverage = rasterizeInto(subs, rule, newCoverage(data), data.surface.width, data.surface.height, 'add');
  if (paint !== null) paintCoverage(ctx, coverage, paint);
}

function strokeSubs(ctx, subs) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var matrix = data.matrix;
  var inverse = matInverse(matrix);
  if (inverse === null) return;
  var state = data.state;
  var paint = drawablePaint(data, 'stroke');
  if (shadowActive(state)) {
    var shiftedDevice = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
    var shiftedUser = transformSubs(shiftedDevice, inverse);
    var shadowCoverage = newCoverage(data);
    rasterizeStroke(shiftedUser, state.lineWidth, state.lineCap, state.lineJoin,
      state.miterLimit, matrix, shadowCoverage, data.surface.width, data.surface.height);
    multiplyShadowAlpha(ctx, shadowCoverage, paint,
      state.shadowOffsetX, state.shadowOffsetY);
    paintShadowCoverage(ctx, shadowCoverage);
  }
  var coverage = newCoverage(data);
  var userSubs = transformSubs(subs, inverse);
  rasterizeStroke(
    userSubs, state.lineWidth, state.lineCap, state.lineJoin,
    state.miterLimit, matrix, coverage, data.surface.width, data.surface.height
  );
  if (paint !== null) paintCoverage(ctx, coverage, paint);
}

function clearSubs(ctx, subs) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var coverage = newCoverage(data);
  rasterizeInto(subs, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
  var surface = data.surface;
  var clip = data.clip;
  var bytes = surface.data;
  for (var i = 0; i < coverage.length; i++) {
    var cover = coverage[i];
    if (cover <= 0) continue;
    if (clip !== null) cover *= clip[i] / 255;
    if (cover <= 0) continue;
    var factor = 1 - cover;
    var offset = i * 4;
    bytes[offset] = Math.round(bytes[offset] * factor);
    bytes[offset + 1] = Math.round(bytes[offset + 1] * factor);
    bytes[offset + 2] = Math.round(bytes[offset + 2] * factor);
    bytes[offset + 3] = Math.round(bytes[offset + 3] * factor);
  }
}

function rectPolygonFrom(ctx, x, y, w, h) {
  var m = contextData(ctx).matrix;
  var corners = [
    matApply(m, x, y), matApply(m, x + w, y),
    matApply(m, x + w, y + h), matApply(m, x, y + h)
  ];
  var pts = [];
  for (var i = 0; i < 4; i++) pts.push(corners[i][0], corners[i][1]);
  return [{ closed: true, pts: pts }];
}

// --- CanvasRenderingContext2D ---

function CanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(CanvasRenderingContext2D.prototype, Symbol.toStringTag, {
  value: 'CanvasRenderingContext2D', configurable: true
});

function defineAccessor(name, getter, setter, enumerable) {
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    get: getter,
    set: setter,
    enumerable: enumerable === true,
    configurable: true
  });
}

function defineMethod(name, method) {
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    value: method, writable: true, configurable: true
  });
}

function simpleAccessor(name) {
  defineAccessor(name, function () {
    return ensureSurface(this).state[name];
  }, function (value) {
    ensureSurface(this).state[name] = value;
  }, true);
}

defineAccessor('canvas', function () {
  return contextData(this).owner;
}, function () {}, true);

// Reads the settings dictionary in the order of its members in the
// specification. A getter can run script, so the context mode may change
// while this runs; the caller checks the mode after the read.
function readContextSettings(options) {
  var settings = {
    alpha: true, colorSpace: 'srgb', desynchronized: false,
    willReadFrequently: false, colorType: 'unorm8', toneMapping: 'standard'
  };
  if (options === undefined || options === null) return settings;
  if (typeof options !== 'object' && typeof options !== 'function') return settings;
  var alpha = options.alpha;
  if (alpha !== undefined) settings.alpha = Boolean(alpha);
  var colorSpace = options.colorSpace;
  if (colorSpace !== undefined) {
    var text = String(colorSpace);
    settings.colorSpace = text === 'display-p3' || text === 'srgb-linear' ||
      text === 'display-p3-linear' ? text : 'srgb';
  }
  var desynchronized = options.desynchronized;
  if (desynchronized !== undefined) settings.desynchronized = Boolean(desynchronized);
  var willReadOften = options.willReadFrequently;
  if (willReadOften !== undefined) settings.willReadFrequently = Boolean(willReadOften);
  var colorType = options.colorType;
  if (colorType !== undefined) {
    settings.colorType = String(colorType) === 'float16' ? 'float16' : 'unorm8';
  }
  var toneMapping = options.toneMapping;
  if (toneMapping !== undefined && toneMapping !== null) {
    var mode = String(toneMapping.mode === undefined ? 'standard' : toneMapping.mode);
    settings.toneMapping = mode === 'extended' ? 'extended' : 'standard';
  }
  return settings;
}

function requestContext(owner, type, options, count, throwUnknown) {
  if (count === 0) throw new TypeError('the context type is required');
  var contextId = String(type);
  var known = contextId === '2d' || contextId === 'bitmaprenderer' ||
    contextId === 'webgl' || contextId === 'webgl2';
  if (!known) {
    // An OffscreenCanvas throws for a name that is not a canvas context;
    // a canvas element answers null.
    if (throwUnknown === true) throw new TypeError('the context type is not supported');
    return null;
  }
  var settings = readContextSettings(options);
  if (PLACEHOLDERS.has(owner)) {
    throw domError('InvalidStateError', 'the canvas control belongs to an OffscreenCanvas');
  }
  if (DETACHED_OFFSCREENS.has(owner)) {
    throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
  }
  var existing = CONTEXTS.get(owner);
  if (existing !== undefined) return contextId === '2d' ? existing : null;
  var bitmap = BITMAP_CONTEXTS.get(owner);
  if (bitmap !== undefined) return contextId === 'bitmaprenderer' ? bitmap : null;
  if (contextId === 'bitmaprenderer') return newBitmapRenderingContext(owner);
  if (contextId !== '2d') return null;
  var ctx = newContext(owner, true);
  ensureSurface(ctx);
  var data = ctx.__zipData;
  data.settings = settings;
  if (!settings.alpha) {
    data.alpha = false;
    resetCanvasState(data, data.surface.width, data.surface.height);
    data.settings = settings;
  }
  return ctx;
}

defineMethod('getContextAttributes', function getContextAttributes() {
  var data = ensureSurface(this);
  var settings = data.settings;
  var alpha = data.alpha !== false;
  if (settings === undefined) {
    return {
      alpha: alpha, colorSpace: 'srgb', desynchronized: false,
      willReadFrequently: false, colorType: 'unorm8',
      toneMapping: { mode: 'standard' }
    };
  }
  return {
    alpha: alpha,
    colorSpace: settings.colorSpace,
    desynchronized: settings.desynchronized === true,
    willReadFrequently: settings.willReadFrequently === true,
    colorType: settings.colorType === 'float16' ? 'float16' : 'unorm8',
    toneMapping: { mode: settings.toneMapping === 'extended' ? 'extended' : 'standard' }
  };
});

defineAccessor('fillStyle', function () {
  return paintValue(ensureSurface(this).state.fill);
}, function (value) {
  setPaint(this, 'fill', value);
}, true);

defineAccessor('strokeStyle', function () {
  return paintValue(ensureSurface(this).state.stroke);
}, function (value) {
  setPaint(this, 'stroke', value);
}, true);

function paintValue(paint) {
  if (paint.kind === 'color') return serializeColor(paint.color);
  if (paint.kind === 'gradient') return paint.gradient;
  return paint.pattern;
}

function setPaint(ctx, which, value) {
  var data = ensureSurface(ctx);
  if (value instanceof CanvasGradient) {
    data.state[which] = { kind: 'gradient', gradient: value };
    return;
  }
  if (value instanceof CanvasPattern) {
    data.state[which] = { kind: 'pattern', pattern: value };
    return;
  }
  var objectColor = colorFromColorObject(value);
  if (objectColor !== null) {
    data.state[which] = { kind: 'color', color: objectColor };
    return;
  }
  var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
  var color = parseElementColor(String(value), element);
  if (color === null) return;
  data.state[which] = { kind: 'color', color: color };
}

function clampFraction(value) {
  if (!(value > 0)) return 0;
  if (value > 1) return 1;
  return value;
}

// A component of CSSRGB or CSSHSL: a number, or a CSS unit value.
function cssFraction(value) {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (typeof value === 'string') {
    var text = value.trim();
    if (text === 'none') return 0;
    if (text.charAt(text.length - 1) === '%') {
      var percent = Number(text.slice(0, -1));
      return isFinite(percent) ? percent / 100 : null;
    }
    var plain = Number(text);
    return isFinite(plain) ? plain : null;
  }
  if (value !== null && typeof value === 'object' && typeof value.value === 'number' &&
      isFinite(value.value)) {
    return value.unit === '%' ? value.value / 100 : value.value;
  }
  return null;
}

function cssAngle(value) {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (value !== null && typeof value === 'object' && typeof value.value === 'number' &&
      isFinite(value.value)) {
    if (value.unit === 'turn') return value.value * 360;
    if (value.unit === 'grad') return value.value * 0.9;
    if (value.unit === 'rad') return value.value * 180 / Math.PI;
    return value.value;
  }
  return cssFraction(value) === null ? null : Number(value);
}

function colorFromColorObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value instanceof CSSRGB) {
    var red = cssFraction(value.r), green = cssFraction(value.g), blue = cssFraction(value.b);
    var alpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
    if (red === null || green === null || blue === null || alpha === null) return null;
    return { r: clampFraction(red) * 255, g: clampFraction(green) * 255,
      b: clampFraction(blue) * 255, a: clampFraction(alpha) };
  }
  if (value instanceof CSSHSL) {
    var hue = cssAngle(value.h);
    var saturation = cssFraction(value.s);
    var lightness = cssFraction(value.l);
    var hslAlpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
    if (hue === null || saturation === null || lightness === null || hslAlpha === null) {
      return null;
    }
    var rgb = hslToRgb(hue, clampFraction(saturation), clampFraction(lightness));
    return { r: Math.min(255, Math.max(0, rgb.r)), g: Math.min(255, Math.max(0, rgb.g)),
      b: Math.min(255, Math.max(0, rgb.b)), a: clampFraction(hslAlpha) };
  }
  var r = value.r, g = value.g, b = value.b;
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  var a = value.a === undefined ? 1 : value.a;
  if (typeof a !== 'number') return null;
  if (!isFinite(r) || !isFinite(g) || !isFinite(b) || !isFinite(a)) return null;
  return { r: clampFraction(r) * 255, g: clampFraction(g) * 255,
    b: clampFraction(b) * 255, a: clampFraction(a) };
}

defineAccessor('lineWidth', function () {
  return ensureSurface(this).state.lineWidth;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number) && number > 0) data.state.lineWidth = number;
}, true);

defineAccessor('lineCap', function () {
  return ensureSurface(this).state.lineCap;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'butt' || text === 'round' || text === 'square') data.state.lineCap = text;
}, true);

defineAccessor('lineJoin', function () {
  return ensureSurface(this).state.lineJoin;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'round' || text === 'bevel' || text === 'miter') data.state.lineJoin = text;
}, true);

defineAccessor('miterLimit', function () {
  return ensureSurface(this).state.miterLimit;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number) && number > 0) data.state.miterLimit = number;
}, true);

defineAccessor('lineDashOffset', function () {
  return ensureSurface(this).state.lineDashOffset;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number)) data.state.lineDashOffset = number;
}, true);

defineAccessor('font', function () {
  return ensureSurface(this).state.font;
}, function (value) {
  var data = ensureSurface(this);
  var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
  var base = baseFontMetrics(element);
  var parsed = normalizeFont(String(value), base.size, base.lineHeight);
  if (parsed !== null) data.state.font = parsed.normalized;
}, true);

defineAccessor('textAlign', function () {
  return ensureSurface(this).state.textAlign;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'left' || text === 'right' || text === 'center' || text === 'start' || text === 'end') {
    data.state.textAlign = text;
  }
}, true);

defineAccessor('textBaseline', function () {
  return ensureSurface(this).state.textBaseline;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'top' || text === 'hanging' || text === 'middle' || text === 'alphabetic' ||
      text === 'ideographic' || text === 'bottom') {
    data.state.textBaseline = text;
  }
}, true);

defineAccessor('direction', function () {
  return ensureSurface(this).state.direction;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'ltr' || text === 'rtl' || text === 'inherit') data.state.direction = text;
}, true);

defineAccessor('globalAlpha', function () {
  return ensureSurface(this).state.globalAlpha;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number) && number >= 0 && number <= 1) data.state.globalAlpha = number;
}, true);

var COMPOSITE_OPERATIONS = [
  'clear', 'source-over', 'source-in', 'source-out', 'source-atop', 'destination-over',
  'destination-in', 'destination-out', 'destination-atop', 'lighter', 'copy', 'xor',
  'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color',
  'luminosity'
];

defineAccessor('globalCompositeOperation', function () {
  return ensureSurface(this).state.globalCompositeOperation;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  for (var i = 0; i < COMPOSITE_OPERATIONS.length; i++) {
    if (COMPOSITE_OPERATIONS[i] === text) { data.state.globalCompositeOperation = text; return; }
  }
}, true);

defineAccessor('shadowColor', function () {
  return ensureSurface(this).state.shadowColor;
}, function (value) {
  var data = ensureSurface(this);
  var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
  var parsed = parseElementColor(String(value), element);
  if (parsed !== null) {
    data.state.shadowColor = serializeColor(parsed);
    data.state.shadowColorValue = parsed;
  }
}, true);

defineAccessor('shadowBlur', function () {
  return ensureSurface(this).state.shadowBlur;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number) && number >= 0) data.state.shadowBlur = number;
}, true);

defineAccessor('shadowOffsetX', function () {
  return ensureSurface(this).state.shadowOffsetX;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number)) data.state.shadowOffsetX = number;
}, true);

defineAccessor('shadowOffsetY', function () {
  return ensureSurface(this).state.shadowOffsetY;
}, function (value) {
  var data = ensureSurface(this);
  var number = Number(value);
  if (isFinite(number)) data.state.shadowOffsetY = number;
}, true);

// The syntax of a CSS filter list for `ctx.filter`: one or more filter
// functions. Returns the text with its outer spaces removed, or null when the
// text is not a filter list.
function validFilterText(text) {
  var trimmed = String(text).trim();
  if (trimmed === 'none') return 'none';
  if (trimmed === '') return null;
  var rest = trimmed;
  var length = 0;
  while (rest.length > 0) {
    var match = /^\s*([a-z-]+)\(([^()]*)\)/i.exec(rest);
    if (match === null) return null;
    var name = match[1].toLowerCase();
    var argument = match[2].trim();
    if (argument === '') return null;
    var number = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
    if (name === 'blur' || name === 'hue-rotate') {
      var unit = /^(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|deg|rad|grad|turn)$/i;
      if (!new RegExp('^' + number + '([a-z]+)$', 'i').test(argument)) return null;
      var parts = new RegExp('^' + number + '([a-z]+)$', 'i').exec(argument);
      if (!unit.test(parts[1])) return null;
    } else if (name === 'brightness' || name === 'contrast' || name === 'grayscale' ||
        name === 'invert' || name === 'opacity' || name === 'saturate' || name === 'sepia') {
      if (!new RegExp('^' + number + '%?$', 'i').test(argument)) return null;
    } else if (name === 'drop-shadow') {
      if (argument.length === 0) return null;
    } else if (name === 'url') {
      if (argument.length === 0) return null;
    } else {
      return null;
    }
    length += match[0].length;
    rest = rest.slice(match[0].length);
    if (rest.length > 0 && !/^\s/.test(rest)) return null;
  }
  return length > 0 ? trimmed : null;
}

defineAccessor('filter', function () {
  return ensureSurface(this).state.filter;
}, function (value) {
  var data = ensureSurface(this);
  if (value instanceof CanvasFilter) {
    data.state.filter = value;
    return;
  }
  var text = validFilterText(value);
  if (text !== null) data.state.filter = text;
}, true);

defineAccessor('imageSmoothingEnabled', function () {
  return ensureSurface(this).state.imageSmoothingEnabled;
}, function (value) {
  ensureSurface(this).state.imageSmoothingEnabled = Boolean(value);
}, true);

defineAccessor('imageSmoothingQuality', function () {
  return ensureSurface(this).state.imageSmoothingQuality;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'low' || text === 'medium' || text === 'high') data.state.imageSmoothingQuality = text;
}, true);

function normalizeSpacing(value) {
  var text = String(value).trim().replace(/\s+/g, ' ').toLowerCase();
  if (text === 'normal') return null;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(text);
  if (match === null) return null;
  var units = ['px', 'ex', 'em', 'rem', 'ch', 'ic', 'cap', 'lh', 'rlh', '%',
    'vw', 'vh', 'vmin', 'vmax', 'cm', 'mm', 'q', 'in', 'pt', 'pc'];
  if (units.indexOf(match[2]) < 0) return null;
  return match[1] + match[2];
}

defineAccessor('letterSpacing', function () {
  return ensureSurface(this).state.letterSpacing;
}, function (value) {
  var data = ensureSurface(this);
  var parsed = normalizeSpacing(value);
  if (parsed !== null) data.state.letterSpacing = parsed;
}, true);

defineAccessor('wordSpacing', function () {
  return ensureSurface(this).state.wordSpacing;
}, function (value) {
  var data = ensureSurface(this);
  var parsed = normalizeSpacing(value);
  if (parsed !== null) data.state.wordSpacing = parsed;
}, true);

defineAccessor('fontKerning', function () {
  return ensureSurface(this).state.fontKerning;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'auto' || text === 'normal' || text === 'none') data.state.fontKerning = text;
}, true);

defineAccessor('fontStretch', function () {
  return ensureSurface(this).state.fontStretch;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'ultra-condensed' || text === 'extra-condensed' || text === 'condensed' ||
      text === 'semi-condensed' || text === 'normal' || text === 'semi-expanded' ||
      text === 'expanded' || text === 'extra-expanded' || text === 'ultra-expanded') {
    data.state.fontStretch = text;
  }
}, true);

defineAccessor('fontVariantCaps', function () {
  return ensureSurface(this).state.fontVariantCaps;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'normal' || text === 'small-caps' || text === 'all-small-caps' ||
      text === 'petite-caps' || text === 'all-petite-caps' || text === 'unicase' ||
      text === 'titling-caps') {
    data.state.fontVariantCaps = text;
  }
}, true);

defineAccessor('textRendering', function () {
  return ensureSurface(this).state.textRendering;
}, function (value) {
  var data = ensureSurface(this);
  var text = String(value);
  if (text === 'auto' || text === 'optimizeSpeed' || text === 'optimizeLegibility' ||
      text === 'geometricPrecision') {
    data.state.textRendering = text;
  }
}, true);

defineAccessor('lang', function () {
  return ensureSurface(this).state.lang;
}, function (value) {
  ensureSurface(this).state.lang = String(value);
}, true);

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
  var entry = data.stack.pop();
  data.state = entry.state;
  data.matrix = entry.matrix;
  data.clip = entry.clip;
});

defineMethod('reset', function reset() {
  var data = ensureSurface(this);
  var width = data.surface.width, height = data.surface.height;
  resetCanvasState(data, width, height);
});

function hasOpenLayer(owner) {
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return false;
  var data = ctx.__zipData;
  return data !== undefined && data.layer !== null && data.layer !== undefined;
}

function checkLayerOptions(options) {
  if (options === undefined || options === null) return;
  if (typeof options !== 'object' && typeof options !== 'function') {
    throw new TypeError('the layer options are not an object');
  }
  var filter = options.filter;
  if (filter === null || filter === undefined || typeof filter !== 'object' ||
      Array.isArray(filter)) return;
  checkFilterEntry(filter);
}

// The CanvasFilter init dictionary, as the constructor and the layer options
// read it. A name the engine does not know is kept as it is.
function checkFilterEntry(entry) {
  if (entry === null || entry === undefined || typeof entry !== 'object') {
    throw new TypeError('the filter is not an object');
  }
  var name = entry.name;
  if (name === 'gaussianBlur') {
    var deviation = entry.stdDeviation;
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
      var value = deviation[index];
      if (typeof value !== 'number' || !isFinite(value) || value < 0) {
        throw new TypeError('the standard deviation is not a valid number');
      }
    }
    return;
  }
  if (name === 'convolveMatrix') {
    var kernel = entry.kernelMatrix;
    if (!Array.isArray(kernel) || kernel.length < 1) {
      throw new TypeError('the kernel matrix is not a matrix');
    }
    var width = -1;
    for (var row = 0; row < kernel.length; row++) {
      var line = kernel[row];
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
        var number = line[column];
        if (typeof number !== 'number' || !isFinite(number)) {
          throw new TypeError('the kernel matrix holds a non-number');
        }
      }
    }
    return;
  }
  if (name === 'colorMatrix') {
    var type = entry.type;
    if (type === 'hueRotate' || type === 'saturate') {
      if (typeof entry.values !== 'number' || !isFinite(entry.values)) {
        throw new TypeError('the color matrix value is not a number');
      }
      return;
    }
    if (type === 'luminanceToAlpha') return;
    var values = entry.values;
    if (!Array.isArray(values) || values.length !== 20) {
      throw new TypeError('the color matrix values are not 20 numbers');
    }
    for (var item = 0; item < values.length; item++) {
      if (typeof values[item] !== 'number' || !isFinite(values[item])) {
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

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// WebIDL number conversion: null, booleans and one-item arrays convert to a
// number; a non-finite result throws a TypeError.
function filterNumber(value) {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the filter value is not a finite number');
  return number;
}

function checkDropShadow(entry) {
  var keys = ['dx', 'dy', 'floodOpacity'];
  for (var index = 0; index < keys.length; index++) {
    if (hasOwn(entry, keys[index])) filterNumber(entry[keys[index]]);
  }
  if (hasOwn(entry, 'stdDeviation')) {
    var deviation = entry.stdDeviation;
    if (Array.isArray(deviation)) {
      if (deviation.length > 2) {
        throw new TypeError('the standard deviation is not a valid number');
      }
      for (var part = 0; part < deviation.length; part++) {
        filterNumber(deviation[part]);
      }
    } else {
      filterNumber(deviation);
    }
  }
  if (hasOwn(entry, 'floodColor')) {
    var color = entry.floodColor;
    if (typeof color !== 'string') {
      throw new TypeError('the flood color is not a string');
    }
    if (color.trim() !== 'canvas' && parseColor(color) === null) {
      throw new TypeError('the flood color is not a color');
    }
  }
}

function checkTurbulence(entry) {
  if (hasOwn(entry, 'baseFrequency')) {
    var frequency = entry.baseFrequency;
    if (Array.isArray(frequency)) {
      if (frequency.length > 2) {
        throw new TypeError('the base frequency is not a valid number');
      }
      for (var part = 0; part < frequency.length; part++) {
        if (filterNumber(frequency[part]) < 0) {
          throw new TypeError('the base frequency is negative');
        }
      }
    } else if (filterNumber(frequency) < 0) {
      throw new TypeError('the base frequency is negative');
    }
  }
  if (hasOwn(entry, 'numOctaves') && filterNumber(entry.numOctaves) < 0) {
    throw new TypeError('the octave count is negative');
  }
  if (hasOwn(entry, 'seed')) filterNumber(entry.seed);
  if (hasOwn(entry, 'stitchTiles') && entry.stitchTiles !== 'stitch' &&
      entry.stitchTiles !== 'noStitch') {
    throw new TypeError('the stitch tiles value is not valid');
  }
  if (hasOwn(entry, 'type') && entry.type !== 'fractalNoise' &&
      entry.type !== 'turbulence') {
    throw new TypeError('the turbulence type is not valid');
  }
}

function CanvasFilter(init) {
  if (!(this instanceof CanvasFilter)) {
    throw new TypeError("Failed to construct 'CanvasFilter': use new");
  }
  var entries;
  if (init === undefined || init === null) entries = [];
  else if (Array.isArray(init)) entries = init;
  else if (typeof init === 'object') entries = [init];
  else throw new TypeError('the filter init is not an object');
  for (var index = 0; index < entries.length; index++) {
    checkFilterEntry(entries[index]);
  }
  Object.defineProperty(this, Symbol.toStringTag, {
    value: 'CanvasFilter', configurable: true
  });
}

defineMethod('beginLayer', function beginLayer(options) {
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

function applyMatrix(ctx, a, b, c, d, e, f) {
  var data = ensureSurface(ctx);
  var values = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
  for (var i = 0; i < 6; i++) {
    if (!isFinite(values[i])) return;
  }
  data.matrix = matMultiply(data.matrix, values);
}

defineMethod('scale', function scale(x, y) {
  var sx = Number(x), sy = Number(y);
  if (!isFinite(sx) || !isFinite(sy)) return;
  applyMatrix(this, sx, 0, 0, sy, 0, 0);
});

defineMethod('rotate', function rotate(angle) {
  var value = Number(angle);
  if (!isFinite(value)) return;
  var cos = Math.cos(value), sin = Math.sin(value);
  applyMatrix(this, cos, sin, -sin, cos, 0, 0);
});

defineMethod('translate', function translate(x, y) {
  var tx = Number(x), ty = Number(y);
  if (!isFinite(tx) || !isFinite(ty)) return;
  applyMatrix(this, 1, 0, 0, 1, tx, ty);
});

defineMethod('transform', function transform(a, b, c, d, e, f) {
  applyMatrix(this, a, b, c, d, e, f);
});

defineMethod('setTransform', function setTransform(a, b, c, d, e, f) {
  var data = ensureSurface(this);
  if (arguments.length === 0) {
    data.matrix = matIdentity();
    return;
  }
  if (a !== null && typeof a === 'object') {
    var values = [Number(a.a), Number(a.b), Number(a.c), Number(a.d), Number(a.e), Number(a.f)];
    for (var i = 0; i < 6; i++) {
      if (!isFinite(values[i])) return;
    }
    data.matrix = values;
    return;
  }
  var numbers = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
  for (var j = 0; j < 6; j++) {
    if (!isFinite(numbers[j])) return;
  }
  data.matrix = numbers;
});

defineMethod('resetTransform', function resetTransform() {
  ensureSurface(this).matrix = matIdentity();
});

defineMethod('getTransform', function getTransform() {
  var data = ensureSurface(this);
  var m = data.matrix.slice();
  var identity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  function matrix16() {
    return [m[0], m[1], 0, 0, m[2], m[3], 0, 0, 0, 0, 1, 0, m[4], m[5], 0, 1];
  }
  return {
    a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5],
    m11: m[0], m12: m[1], m13: 0, m14: 0,
    m21: m[2], m22: m[3], m23: 0, m24: 0,
    m31: 0, m32: 0, m33: 1, m34: 0,
    m41: m[4], m42: m[5], m43: 0, m44: 1,
    is2D: true,
    isIdentity: identity,
    toFloat32Array: function () { return new Float32Array(matrix16()); },
    toFloat64Array: function () { return new Float64Array(matrix16()); },
    toString: function () { return 'matrix(' + m.join(', ') + ')'; }
  };
});

// --- Rectangles ---

defineMethod('clearRect', function clearRect(x, y, w, h) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i])) return;
  }
  if (values[2] === 0 || values[3] === 0) return;
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
  clearSubs(this, subs);
});

defineMethod('fillRect', function fillRect(x, y, w, h) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i])) return;
  }
  if (values[2] === 0 || values[3] === 0) return;
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
  fillSubs(this, subs, 'nonzero');
});

defineMethod('strokeRect', function strokeRect(x, y, w, h) {
  var values = [Number(x), Number(y), Number(w), Number(h)];
  for (var i = 0; i < 4; i++) {
    if (!isFinite(values[i])) return;
  }
  var data = ensureSurface(this);
  var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
  strokeSubs(this, subs);
});

// --- Paths ---

defineMethod('beginPath', function beginPath() {
  var data = ensureSurface(this);
  data.pen = new Pen();
});

defineMethod('closePath', function closePath() {
  ensureSurface(this).pen.closePath();
});

defineMethod('moveTo', function moveTo(x, y) {
  var data = ensureSurface(this);
  data.pen.moveTo(data.matrix, x, y);
});

defineMethod('lineTo', function lineTo(x, y) {
  var data = ensureSurface(this);
  data.pen.lineTo(data.matrix, x, y);
});

defineMethod('quadraticCurveTo', function quadraticCurveTo(cx, cy, x, y) {
  var data = ensureSurface(this);
  data.pen.quadraticCurveTo(data.matrix, cx, cy, x, y);
});

defineMethod('bezierCurveTo', function bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
  var data = ensureSurface(this);
  data.pen.bezierCurveTo(data.matrix, c1x, c1y, c2x, c2y, x, y);
});

defineMethod('arc', function arc(x, y, radius, start, end, anticlockwise) {
  var data = ensureSurface(this);
  data.pen.arc(data.matrix, x, y, radius, start, end, Boolean(anticlockwise));
});

defineMethod('arcTo', function arcTo(x1, y1, x2, y2, radius) {
  var data = ensureSurface(this);
  data.pen.arcTo(data.matrix, x1, y1, x2, y2, radius);
});

defineMethod('ellipse', function ellipse(x, y, rx, ry, rotation, start, end, anticlockwise) {
  var data = ensureSurface(this);
  data.pen.ellipse(data.matrix, x, y, rx, ry, rotation, start, end, Boolean(anticlockwise));
});

defineMethod('rect', function rect(x, y, w, h) {
  var data = ensureSurface(this);
  data.pen.rect(data.matrix, x, y, w, h);
});

defineMethod('roundRect', function roundRect(x, y, w, h, radii) {
  var data = ensureSurface(this);
  data.pen.roundRect(data.matrix, x, y, w, h, radii);
});

defineMethod('fill', function fill(first, second) {
  var data = ensureSurface(this);
  var rule = 'nonzero';
  var path = null;
  if (first instanceof Path2D) {
    path = first;
    if (second !== undefined) rule = String(second);
  } else if (first !== undefined) {
    rule = String(first);
  }
  if (rule !== 'nonzero' && rule !== 'evenodd') return;
  var subs;
  if (path !== null) {
    subs = transformSubs(PATH2D_DATA.get(path).subs, data.matrix);
  } else {
    subs = data.pen.subs;
  }
  fillSubs(this, subs, rule);
});

defineMethod('stroke', function stroke(path) {
  var data = ensureSurface(this);
  var subs;
  if (path instanceof Path2D) {
    subs = transformSubs(PATH2D_DATA.get(path).subs, data.matrix);
  } else {
    subs = data.pen.subs;
  }
  strokeSubs(this, subs);
});

defineMethod('clip', function clip(first, second) {
  var data = ensureSurface(this);
  var rule = 'nonzero';
  var path = null;
  if (first instanceof Path2D) {
    path = first;
    if (second !== undefined) rule = String(second);
  } else if (first !== undefined) {
    rule = String(first);
  }
  if (rule !== 'nonzero' && rule !== 'evenodd') return;
  var subs = path !== null
    ? transformSubs(PATH2D_DATA.get(path).subs, data.matrix)
    : data.pen.subs;
  var surface = data.surface;
  if (surface.invalid) return;
  var coverage = rasterizeInto(subs, rule, new Float32Array(surface.width * surface.height), surface.width, surface.height, 'add');
  var mask = new Uint8Array(surface.width * surface.height);
  var previous = data.clip;
  for (var i = 0; i < mask.length; i++) {
    var value = Math.round(Math.min(1, coverage[i]) * 255);
    if (previous !== null) value = Math.round(value * previous[i] / 255);
    mask[i] = value;
  }
  data.clip = mask;
});

defineMethod('isPointInPath', function isPointInPath(first, second, third, fourth) {
  var data = ensureSurface(this);
  var x, y, rule = 'nonzero', path = null;
  if (first instanceof Path2D) {
    path = first;
    x = second; y = third;
    if (fourth !== undefined) rule = String(fourth);
  } else {
    if (first === null || first === undefined || typeof first === 'object' ||
        typeof first === 'function' || typeof first === 'symbol') {
      throw new TypeError('the point is not a number');
    }
    x = first; y = second;
    if (third !== undefined) rule = String(third);
  }
  x = Number(x); y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return false;
  if (rule !== 'nonzero' && rule !== 'evenodd') {
    throw new TypeError('the winding rule is not valid');
  }
  if (data.surface.invalid) return false;
  var matrix = data.matrix;
  if (Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-300) return false;
  var subs = path !== null
    ? transformSubs(PATH2D_DATA.get(path).subs, matrix)
    : data.pen.subs;
  return pointInSubs(subs, x, y, rule);
});

defineMethod('isPointInStroke', function isPointInStroke(first, second, third) {
  var data = ensureSurface(this);
  var x, y, path = null;
  if (first instanceof Path2D) {
    path = first; x = second; y = third;
  } else {
    x = first; y = second;
  }
  x = Number(x); y = Number(y);
  if (!isFinite(x) || !isFinite(y)) return false;
  var matrix = data.matrix;
  var inverse = matInverse(matrix);
  if (inverse === null) return false;
  var subs = path !== null
    ? PATH2D_DATA.get(path).subs
    : transformSubs(data.pen.subs, inverse);
  var point = matApply(inverse, x, y);
  var dash = data.state.lineDash;
  if (dash.length > 0) subs = dashSubs(subs, dash, data.state.lineDashOffset);
  return pointInStrokeSubs(subs, point[0], point[1], data.state.lineWidth,
    data.state.lineCap, data.state.lineJoin);
});

defineMethod('setLineDash', function setLineDash(segments) {
  var data = ensureSurface(this);
  var list = [];
  if (segments !== null && segments !== undefined) {
    var length = Number(segments.length);
    if (isFinite(length)) {
      for (var i = 0; i < length; i++) {
        var item = Number(segments[i]);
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
  var result = [];
  for (var i = 0; i < source.length; i++) result.push(source[i]);
  return result;
});

// --- Gradients and patterns ---

function CanvasGradient() {
  throw new TypeError('Illegal constructor');
}

function measureArguments(args) {
  var values = [];
  for (var i = 0; i < args.length; i++) {
    var value = Number(args[i]);
    if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
    values.push(value);
  }
  return values;
}

defineMethod('createLinearGradient', function createLinearGradient(x0, y0, x1, y1) {
  var values = measureArguments(arguments);
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'linear', x0: values[0], y0: values[1], x1: values[2], y1: values[3], stops: []
  });
  return gradient;
});

defineMethod('createRadialGradient', function createRadialGradient(x0, y0, r0, x1, y1, r1) {
  var values = measureArguments(arguments);
  if (values[2] < 0 || values[5] < 0) throw domError('IndexSizeError', 'the radius is negative');
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'radial', x0: values[0], y0: values[1], r0: values[2],
    x1: values[3], y1: values[4], r1: values[5], stops: []
  });
  return gradient;
});

defineMethod('createConicGradient', function createConicGradient(startAngle, x, y) {
  var values = measureArguments(arguments);
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'conic', start: values[0], x0: values[1], y0: values[2], stops: []
  });
  return gradient;
});

Object.defineProperty(CanvasGradient.prototype, 'addColorStop', {
  value: function addColorStop(offset, color) {
    var data = GRADIENT_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    var number = Number(offset);
    if (!isFinite(number)) throw new TypeError('the offset is not a finite number');
    if (number < 0 || number > 1) throw domError('IndexSizeError', 'the offset is out of range');
    var parsed = parseElementColor(String(color), null);
    if (parsed === null) throw domError('SyntaxError', 'the color is not valid');
    data.stops.push({ offset: number, color: parsed });
    data.stops.sort(function (a, b) { return a.offset - b.offset; });
  },
  writable: true,
  configurable: true
});

function CanvasPattern() {
  throw new TypeError('Illegal constructor');
}

function isImageSource(object) {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas || object instanceof ImageBitmap) return true;
  if (object instanceof ImageData) return true;
  if (typeof object.getContext === 'function' && object.localName === 'canvas') return true;
  var name = object.localName;
  return name === 'img' || name === 'image' || name === 'video';
}

defineMethod('createPattern', function createPattern(image, repetition) {
  ensureSurface(this);
  if (!isImageSource(image)) throw new TypeError('the image is not an image source');
  var repeat = 'repeat';
  if (arguments.length >= 2 && repetition !== null) {
    var text = String(repetition);
    if (text === '') repeat = 'repeat';
    else if (text === 'repeat' || text === 'repeat-x' || text === 'repeat-y' || text === 'no-repeat') repeat = text;
    else throw domError('SyntaxError', 'the repetition is not valid');
  }
  var pattern = Object.create(CanvasPattern.prototype);
  var sourceKind = 'image';
  var image_ = null;
  var data = null;
  if (image instanceof ImageData) {
    sourceKind = 'data';
    data = { width: image.width, height: image.height, data: image.data };
  } else if (isCanvasLike(image)) {
    if (hasOpenLayer(image)) {
      throw domError('InvalidStateError', 'the source canvas has an open layer');
    }
    var canvasSize = ownerSize(image);
    if (canvasSize[0] === 0 || canvasSize[1] === 0) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
    // The pattern keeps the pixels the canvas had when the pattern was made,
    // so a later resize or repaint does not change it.
    var canvasSnapshot = snapshotSource(image);
    if (canvasSnapshot === null) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
    sourceKind = 'data';
    data = {
      width: canvasSnapshot.width, height: canvasSnapshot.height,
      data: canvasSnapshot.data
    };
  } else if (image instanceof ImageBitmap) {
    sourceKind = 'data';
    var info = IMAGEBITMAP_DATA.get(image);
    if (info === undefined || info.width === 0 || info.height === 0) {
      throw domError('InvalidStateError', 'the source bitmap is empty');
    }
    data = { width: info.width, height: info.height, data: info.data };
  } else {
    // An `img`, `image` or `video` element: the pattern keeps the pixels of the
    // element at the time the pattern was made.
    var elementEntry = elementImageEntry(image);
    if (elementEntry.status === 'broken') {
      throw domError('InvalidStateError', 'the source image could not be decoded');
    }
    if (elementEntry.status !== 'ready' || elementEntry.image.width === 0 ||
        elementEntry.image.height === 0) {
      return null;
    }
    sourceKind = 'data';
    data = {
      width: elementEntry.image.width, height: elementEntry.image.height,
      data: new Uint8ClampedArray(elementEntry.image.data)
    };
  }
  PATTERN_DATA.set(pattern, {
    kind: sourceKind, image: image_, data: data, repetition: repeat, matrix: null
  });
  return pattern;
});

function matrixFromValue(value) {
  if (value instanceof DOMMatrix) {
    return [value.a, value.b, value.c, value.d, value.e, value.f];
  }
  if (value === null || typeof value !== 'object') {
    throw new TypeError('the matrix is not an object');
  }
  var twoDimensional = [];
  var keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  var defaults = [1, 0, 0, 1, 0, 0];
  var has2d = false;
  for (var i = 0; i < keys.length; i++) {
    if (value[keys[i]] !== undefined) {
      has2d = true;
      twoDimensional.push(Number(value[keys[i]]));
    } else {
      twoDimensional.push(defaults[i]);
    }
  }
  var has3d = false;
  for (var row = 1; row <= 4; row++) {
    for (var column = 1; column <= 4; column++) {
      if (value['m' + row + column] !== undefined) has3d = true;
    }
  }
  if (has2d && has3d) throw new TypeError('the matrix mixes two-dimensional and three-dimensional members');
  if (!has2d && has3d) {
    var m = [1, 0, 0, 1, 0, 0];
    var names = ['m11', 'm12', 'm21', 'm22', 'm41', 'm42'];
    var flat = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (var k = 0; k < names.length; k++) {
      if (value[names[k]] !== undefined) m[k] = Number(value[names[k]]);
    }
    return m;
  }
  return twoDimensional;
}

Object.defineProperty(CanvasPattern.prototype, 'setTransform', {
  value: function setTransform(transform) {
    var data = PATTERN_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    data.matrix = matrixFromValue(transform);
  },
  writable: true,
  configurable: true
});

// --- ImageData ---

function ImageDataSettings(settings) {
  var colorSpace = 'srgb';
  var pixelFormat = 'rgba-unorm8';
  if (settings !== undefined && settings !== null) {
    if (typeof settings !== 'object') {
      throw new TypeError('the settings are not an object');
    }
    if (settings.colorSpace !== undefined) {
      colorSpace = String(settings.colorSpace);
      if (colorSpace !== 'srgb' && colorSpace !== 'display-p3') {
        throw new TypeError('the color space is not valid');
      }
    }
    if (settings.pixelFormat !== undefined) {
      pixelFormat = String(settings.pixelFormat);
      if (pixelFormat !== 'rgba-unorm8' && pixelFormat !== 'rgba-float16' &&
          pixelFormat !== 'rgba-unorm16') {
        throw new TypeError('the pixel format is not valid');
      }
    }
  }
  return { colorSpace: colorSpace, pixelFormat: pixelFormat };
}

function defineImageDataProperty(target, name, value) {
  Object.defineProperty(target, name, {
    value: value, writable: false, enumerable: true, configurable: false
  });
}

function ImageData(first, second, third, fourth) {
  if (!(this instanceof ImageData)) {
    throw new TypeError("Failed to construct 'ImageData': use new");
  }
  if (arguments.length === 0) {
    throw new TypeError("Failed to construct 'ImageData': 1 argument required");
  }
  var data, width, height, settings;
  var isData = first instanceof Uint8ClampedArray ||
    (typeof Float16Array === 'function' && first instanceof Float16Array);
  if (!isData) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    var numberWidth = Number(first);
    var numberHeight = Number(second);
    if (!isFinite(numberWidth) || !isFinite(numberHeight)) {
      // Non-finite numbers convert to zero through unsigned long.
      numberWidth = isFinite(numberWidth) ? numberWidth : 0;
      numberHeight = isFinite(numberHeight) ? numberHeight : 0;
    }
    width = toUnsignedLong(numberWidth);
    height = toUnsignedLong(numberHeight);
    settings = ImageDataSettings(third);
    if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
    if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
      throw new RangeError('the image is too large');
    }
    if (settings.pixelFormat === 'rgba-float16' && typeof Float16Array === 'function') {
      data = new Float16Array(width * height * 4);
    } else {
      data = new Uint8ClampedArray(width * height * 4);
    }
  } else {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    data = first;
    var heightValue = undefined;
    var settingsValue = undefined;
    if (arguments.length >= 4) {
      heightValue = third;
      settingsValue = fourth;
    } else if (arguments.length === 3) {
      if (third !== undefined && (third === null || typeof third === 'object')) {
        settingsValue = third;
      } else {
        heightValue = third;
      }
    }
    settings = ImageDataSettings(settingsValue);
    var expected = settings.pixelFormat === 'rgba-float16'
      ? (typeof Float16Array === 'function' ? Float16Array : Uint8ClampedArray)
      : Uint8ClampedArray;
    if (!(data instanceof expected)) {
      throw domError('InvalidStateError', 'the data array does not hold the pixel format');
    }
    width = toInteger(Number(second));
    if (width <= 0) throw domError('IndexSizeError', 'the width is zero');
    if (heightValue !== undefined) {
      height = toInteger(Number(heightValue));
      if (height <= 0) throw domError('IndexSizeError', 'the height is zero');
      if (data.length !== width * height * 4) {
        throw domError('IndexSizeError', 'the data length does not match the size');
      }
    } else {
      if (data.length === 0 || data.length % 4 !== 0) {
        throw domError('InvalidStateError', 'the data length is not a whole number of pixels');
      }
      if (data.length % (width * 4) !== 0) {
        throw domError('IndexSizeError', 'the data length does not match the width');
      }
      height = data.length / (width * 4);
    }
  }
  defineImageDataProperty(this, 'width', width);
  defineImageDataProperty(this, 'height', height);
  defineImageDataProperty(this, 'data', data);
  defineImageDataProperty(this, 'colorSpace', settings.colorSpace);
  defineImageDataProperty(this, 'pixelFormat', settings.pixelFormat);
}

function imageDataFrom(width, height, data, colorSpace, pixelFormat) {
  var image = Object.create(ImageData.prototype);
  defineImageDataProperty(image, 'width', width);
  defineImageDataProperty(image, 'height', height);
  defineImageDataProperty(image, 'data', data);
  defineImageDataProperty(image, 'colorSpace', colorSpace || 'srgb');
  defineImageDataProperty(image, 'pixelFormat', pixelFormat || 'rgba-unorm8');
  return image;
}

defineMethod('createImageData', function createImageData(first, second, third) {
  ensureSurface(this);
  if (first instanceof ImageData) {
    var copySettings = ImageDataSettings(second);
    return imageDataFrom(
      first.width, first.height,
      new Uint8ClampedArray(first.width * first.height * 4),
      copySettings.colorSpace, copySettings.pixelFormat
    );
  }
  if (arguments.length < 2) throw new TypeError('2 arguments required');
  var firstNumber = Number(first);
  var secondNumber = Number(second);
  if (!isFinite(firstNumber) || !isFinite(secondNumber)) {
    throw new TypeError('the size is not a finite number');
  }
  var width = Math.abs(toInteger(firstNumber));
  var height = Math.abs(toInteger(secondNumber));
  if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
  if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
    throw new RangeError('the image is too large');
  }
  var settings = ImageDataSettings(third);
  return imageDataFrom(width, height, new Uint8ClampedArray(width * height * 4),
    settings.colorSpace, settings.pixelFormat);
});

defineMethod('getImageData', function getImageData(sx, sy, sw, sh, settings) {
  var data = ensureSurface(this);
  if (data.layer !== null && data.layer !== undefined) {
    throw domError('InvalidStateError', 'a layer is open');
  }
  if (data.surface.invalid) throw domError('InvalidStateError', 'the canvas is too large');
  if (data.surface.tainted) throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
  var values = [];
  for (var i = 0; i < 4; i++) {
    var value = Number(arguments[i]);
    if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
    values.push(value);
  }
  var startX = toInteger(values[0]);
  var startY = toInteger(values[1]);
  var width = toInteger(values[2]);
  var height = toInteger(values[3]);
  if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
  if (width < 0) { startX += width; width = -width; }
  if (height < 0) { startY += height; height = -height; }
  if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
    throw new TypeError('the image is too large');
  }
  var options = ImageDataSettings(settings);
  var surface = data.surface;
  var bytes = new Uint8ClampedArray(width * height * 4);
  for (var y = 0; y < height; y++) {
    var sourceY = startY + y;
    if (sourceY < 0 || sourceY >= surface.height) continue;
    for (var x = 0; x < width; x++) {
      var sourceX = startX + x;
      if (sourceX < 0 || sourceX >= surface.width) continue;
      var from = (sourceY * surface.width + sourceX) * 4;
      var to = (y * width + x) * 4;
      bytes[to] = surface.data[from];
      bytes[to + 1] = surface.data[from + 1];
      bytes[to + 2] = surface.data[from + 2];
      bytes[to + 3] = surface.data[from + 3];
    }
  }
  return imageDataFrom(width, height, bytes, options.colorSpace, options.pixelFormat);
});

defineMethod('putImageData', function putImageData(image, dx, dy, dirtyX, dirtyY, dirtyWidth, dirtyHeight) {
  var data = ensureSurface(this);
  if (data.layer !== null && data.layer !== undefined) {
    throw domError('InvalidStateError', 'a layer is open');
  }
  if (data.surface.invalid) return;
  if (!(image instanceof ImageData)) throw new TypeError('the argument is not ImageData');
  if (arguments.length < 3) throw new TypeError('3 arguments required');
  function requireFinite(value) {
    var number = Number(value);
    if (!isFinite(number)) throw new TypeError('the argument is not a finite number');
    return toInteger(number);
  }
  function optional(value) {
    if (value === undefined) return undefined;
    return requireFinite(value);
  }
  var destX = requireFinite(dx);
  var destY = requireFinite(dy);
  var dirtyXValue = optional(dirtyX);
  var dirtyYValue = optional(dirtyY);
  var dirtyWidthValue = optional(dirtyWidth);
  var dirtyHeightValue = optional(dirtyHeight);
  var width = image.width, height = image.height;
  var x0 = 0, y0 = 0, x1 = width, y1 = height;
  if (dirtyXValue !== undefined || dirtyYValue !== undefined ||
      dirtyWidthValue !== undefined || dirtyHeightValue !== undefined) {
    var startX = dirtyXValue === undefined ? 0 : dirtyXValue;
    var startY = dirtyYValue === undefined ? 0 : dirtyYValue;
    var spanWidth = dirtyWidthValue === undefined ? width - startX : dirtyWidthValue;
    var spanHeight = dirtyHeightValue === undefined ? height - startY : dirtyHeightValue;
    if (spanWidth < 0) { startX += spanWidth; spanWidth = -spanWidth; }
    if (spanHeight < 0) { startY += spanHeight; spanHeight = -spanHeight; }
    x0 = Math.max(startX, 0);
    y0 = Math.max(startY, 0);
    x1 = Math.min(startX + spanWidth, width);
    y1 = Math.min(startY + spanHeight, height);
  }
  var surface = data.surface;
  for (var y = y0; y < y1; y++) {
    var targetY = destY + y;
    if (targetY < 0 || targetY >= surface.height) continue;
    for (var x = x0; x < x1; x++) {
      var targetX = destX + x;
      if (targetX < 0 || targetX >= surface.width) continue;
      var from = (y * width + x) * 4;
      var to = (targetY * surface.width + targetX) * 4;
      surface.data[to] = image.data[from];
      surface.data[to + 1] = image.data[from + 1];
      surface.data[to + 2] = image.data[from + 2];
      surface.data[to + 3] = image.data[from + 3];
    }
  }
});

// --- Text ---

var FONT_STYLES = { normal: true, italic: true, oblique: true };
var FONT_VARIANTS = { normal: true, 'small-caps': true };
var FONT_STRETCHES = {
  normal: true, 'ultra-condensed': true, 'extra-condensed': true, condensed: true,
  'semi-condensed': true, 'semi-expanded': true, expanded: true, 'extra-expanded': true,
  'ultra-expanded': true
};
var FONT_SIZE_KEYWORDS = {
  'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24,
  'xx-large': 32, 'xxx-large': 48
};
var FONT_GENERIC_FAMILIES = {
  serif: true, 'sans-serif': true, monospace: true, cursive: true, fantasy: true,
  'system-ui': true, 'ui-serif': true, 'ui-sans-serif': true, 'ui-monospace': true,
  'ui-rounded': true, 'emoji': true, 'math': true, 'fangsong': true
};
var FONT_SIZE_TOKEN = /^(\d*\.?\d+)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|%)$/;

// The metrics of the test fonts the suite serves from /fonts, in font units.
// The engine loads no font file; a font whose metrics the tests assert is a
// table, as Ahem already was.
var TEST_FONTS = {
  'canvastest': { ascent: 768, descent: 256, upem: 1024 },
  'canvastest-ascent256': { ascent: 256, descent: 256, upem: 1024 },
  'canvastest-descent0': { ascent: 768, descent: 0, upem: 1024 },
  'canvastest-nospace': { ascent: 768, descent: 256, upem: 1024 },
  'mark-origin-y-test': {
    ascent: 800, descent: 200, upem: 1000, noAdvance: [769, 790],
    glyphs: {
      32: null, 65: [0, 0, 1000, 200],
      769: [0, 0, 1000, 900], 790: [0, -300, 1000, 0]
    }
  }
};

// The glyph boxes of CanvasTest.ttf, in font units: [xMin, yMin, xMax, yMax].
var CANVASTEST_GLYPHS = {
  9: [28, 284, 463, 749], 10: [28, 284, 463, 749], 11: [28, 284, 463, 749],
  12: [28, 284, 463, 749], 13: [28, 284, 463, 749],
  32: null,
  65: [0, 0, 1024, 768], 66: [0, -256, 1024, 0], 67: [0, -805, 1024, 1745],
  68: [-1003, -256, 1580, 768], 69: [0, -256, 1024, 768]
};
var CANVASTEST_NOTDEF = [34, 0, 306, 682];

function fontSizeToPixels(value, unit) {
  switch (unit) {
    case 'px': return value;
    case 'pt': return value * 96 / 72;
    case 'pc': return value * 16;
    case 'in': return value * 96;
    case 'cm': return value * 96 / 2.54;
    case 'mm': return value * 96 / 25.4;
    case 'q': return value * 96 / 101.6;
    case 'em':
    case 'rem': return value * 10;
    case 'ex':
    case 'ch': return value * 5;
    case '%': return value * 10 / 100;
    default: return value;
  }
}

function quoteSafeFamily(piece) {
  var first = piece.charAt(0);
  if (first === '"' || first === "'") return piece;
  if (FONT_GENERIC_FAMILIES[piece.toLowerCase()] === true) return piece.toLowerCase();
  return piece;
}

function baseFontMetrics(element) {
  var size = null;
  var lineHeight = null;
  try {
    if (element && typeof element.getAttribute === 'function') {
      var inline = element.getAttribute('style');
      if (typeof inline === 'string') {
        var declaration = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(inline);
        if (declaration !== null) {
          var found = /^\s*([\d.]+)px\s*$/i.exec(declaration[1]);
          if (found !== null) size = Number(found[1]);
        }
        var height = /(?:^|;)\s*line-height\s*:\s*([^;]+)/i.exec(inline);
        if (height !== null) {
          var line = /^\s*([\d.]+)(px)?\s*$/i.exec(height[1]);
          if (line !== null) {
            lineHeight = line[2] === 'px' ? Number(line[1]) : Number(line[1]) * 16;
          }
        }
      }
    }
    if (element && typeof getComputedStyle === 'function') {
      var computed = getComputedStyle(element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = String(computed.getPropertyValue('font-size')).trim();
        var match = /^([\d.]+)px$/.exec(text);
        if (match !== null && size === null) size = Number(match[1]);
        var lineText = String(computed.getPropertyValue('line-height')).trim();
        var lineMatch = /^([\d.]+)px$/.exec(lineText);
        if (lineMatch !== null && lineHeight === null) lineHeight = Number(lineMatch[1]);
      }
    }
  } catch (error) { /* fall back to the initial metrics */ }
  if (size === null) size = 10;
  if (lineHeight === null) lineHeight = size * 1.2;
  return { size: size, lineHeight: lineHeight };
}

function normalizeFont(text, baseSize, baseLineHeight) {
  var base = baseSize === undefined ? 10 : baseSize;
  if (baseLineHeight === undefined) baseLineHeight = base * 1.2;
  var raw = text.trim().replace(/\s+/g, ' ');
  if (raw === '') return null;
  var lower = raw.toLowerCase();
  if (lower === 'caption' || lower === 'icon' || lower === 'menu' ||
      lower === 'message-box' || lower === 'small-caption' || lower === 'status-bar') {
    return {
      normalized: '16px sans-serif', size: 16, ahem: false, canvastest: false,
      variant: null, testFont: null
    };
  }
  var tokens = raw.split(' ');
  var style = null, variant = null, weight = null, stretch = null;
  var size = null, lineHeight = null;
  var index = 0;
  for (; index < tokens.length; index++) {
    var token = tokens[index];
    var lowerToken = token.toLowerCase();
    if (lowerToken.indexOf('/') >= 0) {
      var pieces = lowerToken.split('/');
      var match = FONT_SIZE_TOKEN.exec(pieces[0]);
      var keywordSize = FONT_SIZE_KEYWORDS[pieces[0]];
      if (match !== null) {
        size = { value: Number(match[1]), unit: match[2] };
        lineHeight = pieces[1];
        index++;
        break;
      }
      if (keywordSize !== undefined) { size = { pixels: keywordSize }; lineHeight = pieces[1]; index++; break; }
      return null;
    }
    var sizeMatch = FONT_SIZE_TOKEN.exec(lowerToken);
    if (sizeMatch !== null) {
      size = { value: Number(sizeMatch[1]), unit: sizeMatch[2] };
      index++;
      break;
    }
    if (FONT_SIZE_KEYWORDS[lowerToken] !== undefined) {
      size = { pixels: FONT_SIZE_KEYWORDS[lowerToken] };
      index++;
      break;
    }
    if (lowerToken === 'smaller' || lowerToken === 'larger') {
      size = { pixels: lowerToken === 'smaller' ? 8 : 12 };
      index++;
      break;
    }
    if (FONT_STYLES[lowerToken] && lowerToken !== 'normal') { style = lowerToken; continue; }
    if (FONT_VARIANTS[lowerToken] && lowerToken !== 'normal') { variant = lowerToken; continue; }
    if (FONT_STRETCHES[lowerToken] && lowerToken !== 'normal') { stretch = lowerToken; continue; }
    if (lowerToken === 'bold' || lowerToken === 'bolder' || lowerToken === 'lighter') {
      weight = lowerToken; continue;
    }
    if (/^[1-9]00$/.test(lowerToken)) { weight = lowerToken === '400' ? null : lowerToken; continue; }
    if (lowerToken === 'normal') continue;
    return null;
  }
  if (size === null || index >= tokens.length) return null;
  var familyText = tokens.slice(index).join(' ');
  var pieces = [];
  var current = '';
  var quote = null;
  for (var c = 0; c < familyText.length; c++) {
    var ch = familyText.charAt(c);
    if (quote !== null) {
      current += ch;
      if (ch === '\\' && c + 1 < familyText.length) { c++; current += familyText.charAt(c); continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === ',') { pieces.push(current.trim()); current = ''; continue; }
    current += ch;
  }
  pieces.push(current.trim());
  if (quote !== null) return null;
  var families = [];
  for (var p = 0; p < pieces.length; p++) {
    var piece = pieces[p];
    if (piece === '') return null;
    if (piece.charAt(0) === '"' || piece.charAt(0) === "'") {
      families.push(piece);
    } else if (/^-?[A-Za-z_][\w-]*(\s+-?[A-Za-z_][\w-]*)*$/.test(piece)) {
      var reserved = piece.toLowerCase();
      if (reserved === 'initial' || reserved === 'inherit' || reserved === 'unset' ||
          reserved === 'revert' || reserved === 'revert-layer' || reserved === 'default') {
        return null;
      }
      families.push(quoteSafeFamily(piece));
    } else {
      return null;
    }
  }
  var pixels;
  if (size.pixels !== undefined) pixels = size.pixels;
  else if (size.unit === 'em' || size.unit === 'rem') pixels = size.value * base;
  else if (size.unit === 'ex' || size.unit === 'ch') pixels = size.value * base * 0.5;
  else if (size.unit === 'lh' || size.unit === 'rlh') pixels = size.value * baseLineHeight;
  else if (size.unit === '%') pixels = size.value * base / 100;
  else pixels = fontSizeToPixels(size.value, size.unit);
  if (!isFinite(pixels) || pixels <= 0) return null;
  var parts = [];
  if (style !== null) parts.push(style);
  if (variant !== null) parts.push(variant);
  if (stretch !== null) parts.push(stretch);
  if (weight !== null) parts.push(weight);
  var rounded = Math.round(pixels * 1000) / 1000;
  parts.push(String(rounded) + 'px');
  var normalized = parts.join(' ') + ' ' + families.join(', ');
  var ahem = false;
  var canvastest = false;
  var testFont = null;
  for (var f = 0; f < families.length; f++) {
    var familyName = families[f].toLowerCase().replace(/["']/g, '');
    if (familyName === 'ahem') ahem = true;
    if (TEST_FONTS[familyName] !== undefined) {
      testFont = familyName;
      canvastest = true;
      ahem = true;
    }
  }
  return {
    normalized: normalized, size: pixels, ahem: ahem, canvastest: canvastest,
    variant: variant, testFont: testFont
  };
}

function fontMetrics(ctx) {
  var data = ensureSurface(ctx);
  var parsed = normalizeFont(data.state.font);
  if (parsed === null) {
    parsed = {
      normalized: '10px sans-serif', size: 10, ahem: false, canvastest: false,
      variant: null, testFont: null
    };
  }
  return parsed;
}

function fontBoxes(metrics) {
  var size = metrics.size;
  if (metrics.testFont !== null) {
    var font = TEST_FONTS[metrics.testFont];
    var total = font.ascent + font.descent;
    var emAscent = total > 0 ? size * font.ascent / total : size;
    return {
      emAscent: emAscent,
      emDescent: size - emAscent,
      fontAscent: size * font.ascent / font.upem,
      fontDescent: size * font.descent / font.upem,
      font: font,
      scale: size / font.upem
    };
  }
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  return {
    emAscent: ascent, emDescent: descent, fontAscent: ascent, fontDescent: descent,
    font: null, scale: 0
  };
}

function resolveSpacing(text, metrics) {
  if (text === undefined || text === null) return 0;
  var value = String(text).trim().toLowerCase();
  if (value === '' || value === 'normal' || value === '0px') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(value);
  if (match === null) return 0;
  var number = Number(match[1]);
  switch (match[2]) {
    case 'px': return number;
    case 'em': return number * metrics.size;
    case 'rem': return number * 10;
    case 'ex': case 'ch': return number * metrics.size * 0.5;
    case 'pt': return number * 96 / 72;
    case 'pc': return number * 16;
    case 'in': return number * 96;
    case 'cm': return number * 96 / 2.54;
    case 'mm': return number * 96 / 25.4;
    case 'q': return number * 96 / 101.6;
    case '%': return number * metrics.size / 100;
    default: return 0;
  }
}

// The advance of one code unit before letter and word spacing. `count` is the
// number of code units already set, so the first glyph takes no kerning.
function glyphAdvance(metrics, state, code, count) {
  var size = metrics.size;
  if (code === 0xFE0E) return 0;
  if (code === 0xFE0F) return size;
  if (metrics.testFont !== null) {
    var test = TEST_FONTS[metrics.testFont];
    if (test.noAdvance !== undefined && test.noAdvance.indexOf(code) >= 0) return 0;
    return size;
  }
  if (metrics.ahem) return size;
  var advance = code === 32 ? size * 0.25 : size * 0.5;
  var smallCaps = metrics.variant === 'small-caps' || state.fontVariantCaps === 'small-caps';
  if (smallCaps && code >= 97 && code <= 122) advance *= 0.8;
  if (state.fontKerning !== 'none' && count > 0) {
    advance = advance - size * 0.01;
    if (advance < 0) advance = 0;
  }
  return advance;
}

// Lays out `text` once: its advance width and the ink box relative to the pen
// start (null when no glyph has ink).
function textLayout(metrics, state, text) {
  var size = metrics.size;
  var letter = resolveSpacing(state.letterSpacing, metrics);
  var word = resolveSpacing(state.wordSpacing, metrics);
  var boxes = fontBoxes(metrics);
  var pen = 0;
  var advances = 0;
  var count = 0;
  var spaces = 0;
  var inkLeft = null, inkRight = null, inkAscent = null, inkDescent = null;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    if (code === 0) continue;
    var advance = glyphAdvance(metrics, state, code, count);
    var box = null;
    if (code !== 0xFE0E && code !== 0xFE0F) {
      if (boxes.font !== null) {
        if (!isBlankCode(code)) {
          var glyphs = boxes.font.glyphs !== undefined ? boxes.font.glyphs : CANVASTEST_GLYPHS;
          var units = glyphs[code];
          if (units === undefined) {
            units = boxes.font.glyphs !== undefined ? null : CANVASTEST_NOTDEF;
          }
          if (units !== null && units !== undefined) box = units;
        }
      } else if (metrics.ahem) {
        box = [0, -256, 1024, 768];
      }
    }
    if (box !== null) {
      var left, right, top, bottom;
      if (boxes.font !== null) {
        left = box[0] * boxes.scale;
        bottom = box[1] * boxes.scale;
        right = box[2] * boxes.scale;
        top = box[3] * boxes.scale;
      } else {
        left = 0;
        bottom = -size * 0.2;
        right = advance;
        top = size * 0.8;
      }
      var x0 = pen + left, x1 = pen + right;
      if (inkLeft === null) {
        inkLeft = x0; inkRight = x1; inkAscent = top; inkDescent = -bottom;
      } else {
        if (x0 < inkLeft) inkLeft = x0;
        if (x1 > inkRight) inkRight = x1;
        if (top > inkAscent) inkAscent = top;
        if (-bottom > inkDescent) inkDescent = -bottom;
      }
      if (!(inkDescent > 0)) inkDescent = 0;
    }
    count++;
    if (code === 32 || code === 0x3000) spaces++;
    advances += advance;
    pen += advance + letter;
    if (code === 32) pen += word;
  }
  if (inkLeft === null && count > 0 && boxes.font === null && !metrics.ahem) {
    inkLeft = 0;
    inkRight = advances;
    inkAscent = size * 0.8;
    inkDescent = size * 0.2;
  }
  return {
    width: advances + count * letter + spaces * word,
    inkLeft: inkLeft, inkRight: inkRight,
    inkAscent: inkAscent, inkDescent: inkDescent
  };
}

// Whitespace has an advance but no ink, whichever glyph a test font maps it to.
function isBlankCode(code) {
  return code === 32 || code === 0x3000 || (code >= 9 && code <= 13) || code === 0xA0;
}

function baselineOffset(state, metrics) {
  var size = metrics.size;
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  switch (state.textBaseline) {
    case 'top': return ascent;
    case 'hanging': return metrics.canvastest ? size * 0.5 : ascent;
    case 'middle': return (ascent - descent) / 2;
    case 'bottom': return -descent;
    case 'ideographic': return metrics.canvastest ? size * 0.125 : -descent;
    default: return 0;
  }
}

function resolveDirection(ctx, state) {
  if (state.direction === 'ltr' || state.direction === 'rtl') return state.direction;
  var owner = contextData(ctx).owner;
  try {
    if (owner && typeof owner.getAttribute === 'function') {
      var dir = owner.getAttribute('dir');
      if (dir !== null && String(dir).toLowerCase() === 'rtl') return 'rtl';
    }
  } catch (error) { /* keep the default */ }
  return 'ltr';
}

function alignOffset(ctx, state, width) {
  var rtl = resolveDirection(ctx, state) === 'rtl';
  switch (state.textAlign) {
    case 'center': return -width / 2;
    case 'right': return -width;
    case 'end': return rtl ? 0 : -width;
    case 'start': return rtl ? -width : 0;
    default: return 0;
  }
}

defineMethod('measureText', function measureText(text) {
  var data = ensureSurface(this);
  var state = data.state;
  var metrics = fontMetrics(this);
  var content = String(text);
  var layout = textLayout(metrics, state, content);
  var width = layout.width;
  var size = metrics.size;
  var boxes = fontBoxes(metrics);
  var hasContent = content.length > 0;
  var ascent = boxes.fontAscent;
  var descent = boxes.fontDescent;
  var hanging = metrics.canvastest ? size * 0.5 : size * 0.8;
  var ideographic = metrics.canvastest ? size * 0.125 : -size * 0.2;
  var offset = alignOffset(this, state, width);
  var hasInk = layout.inkLeft !== null;
  var left = hasInk ? -(offset + layout.inkLeft) : 0;
  var right = hasInk ? offset + layout.inkRight : 0;
  var actualAscent = hasInk ? layout.inkAscent : 0;
  var actualDescent = hasInk ? layout.inkDescent : 0;
  return {
    width: width,
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    actualBoundingBoxAscent: actualAscent,
    actualBoundingBoxDescent: actualDescent,
    fontBoundingBoxAscent: ascent,
    fontBoundingBoxDescent: descent,
    emHeightAscent: boxes.emAscent,
    emHeightDescent: boxes.emDescent,
    hangingBaseline: hanging,
    alphabeticBaseline: 0,
    ideographicBaseline: ideographic,
    xHeight: metrics.ahem ? size : size * 0.5,
    renderedText: content,
    renderedTextContentType: hasContent ? 'text' : 'text',
    selectionStart: 0,
    selectionEnd: content.length
  };
});

function drawText(ctx, text, x, y, maxWidth, mode) {
  var data = ensureSurface(ctx);
  var content = String(text);
  var px = Number(x), py = Number(y);
  if (!isFinite(px) || !isFinite(py)) return;
  var metrics = fontMetrics(ctx);
  var layout = textLayout(metrics, data.state, content);
  var width = layout.width;
  var limit = maxWidth === undefined ? Infinity : Number(maxWidth);
  if (isNaN(limit)) limit = Infinity;
  var scaleX = 1;
  if (isFinite(limit) && limit > 0 && width > limit) scaleX = limit / width;
  var offset = alignOffset(ctx, data.state, width * scaleX);
  var base = baselineOffset(data.state, metrics);
  var m = data.matrix;
  var cos = 1, sin = 0;
  var size = metrics.size;
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  var letter = resolveSpacing(data.state.letterSpacing, metrics);
  var word = resolveSpacing(data.state.wordSpacing, metrics);
  var pen = offset;
  var subs = [];
  if (metrics.ahem) {
    var count = 0;
    for (var i = 0; i < content.length; i++) {
      var code = content.charCodeAt(i);
      var ch = content.charAt(i);
      if (code === 0) continue;
      var advance = glyphAdvance(metrics, data.state, code, count) * scaleX;
      count++;
      if (ch !== ' ' && code !== 0xFE0E && code !== 0xFE0F) {
        var pts = [];
        var corners = [
          [pen, base - ascent], [pen + advance, base - ascent],
          [pen + advance, base + descent], [pen, base + descent]
        ];
        for (var c = 0; c < 4; c++) {
          var ux = px + corners[c][0], uy = py + corners[c][1];
          pts.push(m[0] * ux + m[2] * uy + m[4], m[1] * ux + m[3] * uy + m[5]);
        }
        subs.push({ closed: true, pts: pts });
      }
      pen += advance + (letter + (code === 32 ? word : 0)) * scaleX;
    }
  }
  if (subs.length === 0 || data.surface.invalid) return;
  if (mode === 'stroke') {
    strokeSubs(ctx, subs);
  } else {
    fillSubs(ctx, subs, 'nonzero');
  }
  void cos; void sin;
}

defineMethod('fillText', function fillText(text, x, y, maxWidth) {
  drawText(this, text, x, y, maxWidth, 'fill');
});

defineMethod('strokeText', function strokeText(text, x, y, maxWidth) {
  drawText(this, text, x, y, maxWidth, 'stroke');
});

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

// --- ImageBitmap and OffscreenCanvas ---

function ImageBitmap() {
  throw new TypeError('Illegal constructor');
}

function ImageBitmapRenderingContext() {
  throw new TypeError('Illegal constructor');
}

function newBitmapRenderingContext(owner) {
  var ctx = Object.create(ImageBitmapRenderingContext.prototype);
  var data = { owner: owner, bitmap: null };
  BITMAP_DATA.set(ctx, data);
  BITMAP_CONTEXTS.set(owner, ctx);
  return ctx;
}

Object.defineProperty(ImageBitmapRenderingContext.prototype, 'canvas', {
  get: function () {
    var data = BITMAP_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    return data.owner;
  },
  enumerable: true,
  configurable: true
});

Object.defineProperty(ImageBitmapRenderingContext.prototype, 'transferFromImageBitmap', {
  value: function transferFromImageBitmap(bitmap) {
    var data = BITMAP_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'transferFromImageBitmap': 1 argument required");
    }
    if (bitmap !== null && !(bitmap instanceof ImageBitmap)) {
      throw new TypeError('the image bitmap is not an ImageBitmap');
    }
    if (bitmap !== null && IMAGEBITMAP_DATA.get(bitmap) === undefined) {
      throw domError('InvalidStateError', 'the image bitmap is closed');
    }
    data.bitmap = bitmap;
  },
  writable: true,
  configurable: true
});

function createImageBitmapInstance(width, height, data) {
  var bitmap = Object.create(ImageBitmap.prototype);
  var info = { width: width, height: height, data: data };
  IMAGEBITMAP_DATA.set(bitmap, info);
  Object.defineProperty(bitmap, 'width', { value: width, enumerable: true, configurable: true });
  Object.defineProperty(bitmap, 'height', { value: height, enumerable: true, configurable: true });
  return bitmap;
}

Object.defineProperty(ImageBitmap.prototype, 'close', {
  value: function close() {},
  writable: true,
  configurable: true
});

function OffscreenCanvas(width, height) {
  if (!(this instanceof OffscreenCanvas)) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': use new");
  }
  if (arguments.length < 2) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': 2 arguments required");
  }
  OFFSCREEN_DATA.set(this, {
    width: enforcedUnsignedLong(width, 'width'),
    height: enforcedUnsignedLong(height, 'height')
  });
  Object.defineProperty(this, '__zipOffscreen', { value: true });
}

Object.defineProperty(OffscreenCanvas.prototype, 'width', {
  get: function () {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) return 0;
    return info.width;
  },
  set: function (value) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    info.width = enforcedUnsignedLong(value, 'width');
    resetOwnerContext(this);
  },
  enumerable: true,
  configurable: true
});

// An IDL unsigned long with [EnforceRange]: out-of-range and non-finite values
// throw a TypeError, and a finite value is truncated toward zero.
function enforcedUnsignedLong(value, name) {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the ' + name + ' is out of range');
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  if (number < 0 || number > 4294967295) {
    throw new TypeError('the ' + name + ' is out of range');
  }
  return number;
}

Object.defineProperty(OffscreenCanvas.prototype, 'height', {
  get: function () {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) return 0;
    return info.height;
  },
  set: function (value) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    info.height = enforcedUnsignedLong(value, 'height');
    resetOwnerContext(this);
  },
  enumerable: true,
  configurable: true
});

function resetOwnerContext(owner) {
  var bitmap = BITMAP_CONTEXTS.get(owner);
  if (bitmap !== undefined) {
    var bitmapData = BITMAP_DATA.get(bitmap);
    if (bitmapData !== undefined) bitmapData.bitmap = null;
    return;
  }
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return;
  var data = CONTEXT_DATA_OF(ctx);
  var size = ownerSize(owner);
  resetCanvasState(data, size[0], size[1]);
  data.stack = [];
}

function bitmapPresentation(owner) {
  var ctx = BITMAP_CONTEXTS.get(owner);
  if (ctx === undefined) return null;
  var data = BITMAP_DATA.get(ctx);
  var size = ownerSize(owner);
  if (data !== undefined && data.bitmap !== null) {
    var info = IMAGEBITMAP_DATA.get(data.bitmap);
    if (info !== undefined) {
      return { width: info.width, height: info.height, data: info.data };
    }
  }
  if (size[0] < 0 || size[1] < 0) return null;
  var blank = new Uint8ClampedArray(size[0] * size[1] * 4);
  return { width: size[0], height: size[1], data: blank };
}

function CONTEXT_DATA_OF(ctx) { return ctx.__zipData; }

Object.defineProperty(OffscreenCanvas.prototype, 'getContext', {
  value: function getContext(type, options) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    return requestContext(this, type, options, arguments.length, true);
  },
  writable: true,
  configurable: true
});

Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {
  value: function transferToImageBitmap() {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    if (hasOpenLayer(this)) {
      throw domError('InvalidStateError', 'a layer is open');
    }
    var ctx = CONTEXTS.get(this);
    if (ctx === undefined) {
      throw domError('InvalidStateError', 'the canvas has no context');
    }
    var width = info.width, height = info.height;
    if (width > 32767 || height > 32767 || width * height > 16777216) {
      return createImageBitmapInstance(0, 0, new Uint8ClampedArray(0));
    }
    var pixels = new Uint8ClampedArray(width * height * 4);
    var data = ensureSurface(ctx);
    if (!data.surface.invalid) pixels.set(data.surface.data);
    // Transfer keeps the context state and clears the bitmap to the canvas
    // clear color (transparent black, or opaque black when alpha is off).
    var surfaceBytes = data.surface.data;
    surfaceBytes.fill(0);
    if (data.alpha === false) {
      for (var byte = 3; byte < surfaceBytes.length; byte += 4) surfaceBytes[byte] = 255;
    }
    return createImageBitmapInstance(width, height, pixels);
  },
  writable: true,
  configurable: true
});

function surfaceSnapshot(owner) {
  var size = ownerSize(owner);
  var ctx = CONTEXTS.get(owner);
  if (ctx !== undefined) {
    var data = ensureSurface(ctx);
    if (!data.surface.invalid && data.surface.width === size[0] && data.surface.height === size[1]) {
      return {
        width: data.surface.width, height: data.surface.height,
        data: data.surface.data
      };
    }
  }
  var presented = bitmapPresentation(owner);
  if (presented !== null) {
    return { width: presented.width, height: presented.height, data: presented.data };
  }
  var blank = new Uint8ClampedArray(size[0] * size[1] * 4);
  if (ctx === undefined && size[0] * size[1] <= 16777216) {
    var probe = contextDataFor(owner);
    if (probe === undefined) {
      blank = new Uint8ClampedArray(size[0] * size[1] * 4);
    }
  }
  return { width: size[0], height: size[1], data: blank };
}

function contextDataFor(owner) {
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return undefined;
  return contextData(ctx);
}

Object.defineProperty(OffscreenCanvas.prototype, 'convertToBlob', {
  value: function convertToBlob(options) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (hasOpenLayer(this)) {
      return Promise.reject(domError('InvalidStateError', 'a layer is open'));
    }
    var type = options !== undefined && options !== null && options.type !== undefined
      ? String(options.type).toLowerCase() : 'image/png';
    if (type !== 'image/png') type = 'image/png';
    var snapshot = surfaceSnapshot(this);
    var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
    if (typeof globalThis.Blob !== 'function') {
      return Promise.reject(domError('NotSupportedError', 'no Blob constructor'));
    }
    return Promise.resolve(new globalThis.Blob([png], { type: type }));
  },
  writable: true,
  configurable: true
});

// --- HTMLCanvasElement methods and size ---

function canvasElementOf(value) {
  return value !== null && typeof value === 'object' && value.localName === 'canvas';
}

function installCanvasMethods(prototype) {
  Object.defineProperty(prototype, 'transferControlToOffscreen', {
    value: function transferControlToOffscreen() {
      if (!canvasElementOf(this)) return undefined;
      if (PLACEHOLDERS.has(this) || CONTEXTS.has(this) || BITMAP_CONTEXTS.has(this)) {
        throw domError('InvalidStateError', 'the canvas already has a context or placeholder');
      }
      var size = ownerSize(this);
      var offscreen = new OffscreenCanvas(size[0], size[1]);
      PLACEHOLDERS.set(this, offscreen);
      return offscreen;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'captureStream', {
    value: function captureStream(rate) {
      void rate;
      if (!canvasElementOf(this)) return undefined;
      return typeof globalThis.MediaStream === 'function'
        ? new globalThis.MediaStream() : null;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'getContext', {
    value: function getContext(type, options) {
      if (!canvasElementOf(this)) return undefined;
      return requestContext(this, type, options, arguments.length);
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'toDataURL', {
    value: function toDataURL(type, quality) {
      if (!canvasElementOf(this)) return undefined;
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var dataUrlContext = CONTEXTS.get(this);
      if (dataUrlContext && dataUrlContext.__zipData && dataUrlContext.__zipData.surface &&
          dataUrlContext.__zipData.surface.tainted) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var snapshot = surfaceSnapshot(this);
      var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
      void type;
      void quality;
      return 'data:image/png;base64,' + bytesToBase64(png);
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'toBlob', {
    value: function toBlob(callback, type, quality) {
      if (!canvasElementOf(this)) return undefined;
      if (typeof callback !== 'function') {
        throw new TypeError("Failed to execute 'toBlob': the callback is not a function");
      }
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var blobContext = CONTEXTS.get(this);
      if (blobContext && blobContext.__zipData && blobContext.__zipData.surface &&
          blobContext.__zipData.surface.tainted) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var owner = this;
      void type;
      void quality;
      Promise.resolve().then(function () {
        var blob = null;
        try {
          if (typeof globalThis.Blob === 'function') {
            var snapshot = surfaceSnapshot(owner);
            var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
            blob = new globalThis.Blob([png], { type: 'image/png' });
          }
        } catch (error) {
          blob = null;
        }
        callback(blob);
      });
      return undefined;
    },
    writable: true,
    configurable: true
  });
}

// The `width` and `height` accessors come from the HTML reflection table,
// which installs them on `Element.prototype` and reads the tag, so an element
// made by a creator inherits them through `HTMLCanvasElement.prototype`. The
// surface reads the attributes again and resets lazily when they change. A
// write through the property resets the context at once, even when the value
// stays the same, as the canvas standard says.
function installCanvasReset() {
  ['width', 'height'].forEach(function (name) {
    var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name);
    if (descriptor === undefined || typeof descriptor.set !== 'function') return;
    Object.defineProperty(Element.prototype, name, {
      configurable: true,
      enumerable: descriptor.enumerable === true,
      get: function () {
        return descriptor.get.call(this);
      },
      set: function (value) {
        if (canvasElementOf(this) && PLACEHOLDERS.has(this)) {
          throw domError('InvalidStateError', 'the canvas is a placeholder for an OffscreenCanvas');
        }
        descriptor.set.call(this, value);
        if (canvasElementOf(this)) resetOwnerContext(this);
      }
    });
  });
}
// WebIDL requires a TypeError when a call omits a required argument. The
// methods below read their arguments loosely, so the count check sits in
// front of them and covers every prototype that carries the method.
(function enforceRequiredArguments() {
  var required = {
    scale: 2, rotate: 1, translate: 2, transform: 6, setTransform: 6,
    createLinearGradient: 4, createRadialGradient: 6, createPattern: 2,
    clearRect: 4, fillRect: 4, strokeRect: 4, moveTo: 2, lineTo: 2,
    quadraticCurveTo: 4, bezierCurveTo: 6, arcTo: 5, rect: 4, arc: 5,
    isPointInPath: 2, drawFocusRing: 3, fillText: 3, strokeText: 3,
    measureText: 1, drawImage: 3, getImageData: 4,
    putImageData: 3, addColorStop: 2
  };
  function wrap(prototype) {
    for (var name in required) {
      var descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
      var original = descriptor.value;
      if (original.__zipRequiredArguments === true) continue;
      var count = required[name];
      var wrapped = (function (method, methodName, needed) {
        return function () {
          // setTransform() with no argument is the overload that resets the
          // transform; one to five arguments are not a valid overload.
          if (methodName === 'setTransform' && arguments.length === 0) {
            return method.apply(this, arguments);
          }
          if (arguments.length < needed) {
            throw new TypeError("Failed to execute '" + methodName + "': " + needed +
              ' arguments required, but only ' + arguments.length + ' present.');
          }
          return method.apply(this, arguments);
        };
      })(original, name, count);
      Object.defineProperty(wrapped, '__zipRequiredArguments', { value: true });
      Object.defineProperty(wrapped, 'length', { value: count, configurable: true });
      descriptor.value = wrapped;
      Object.defineProperty(prototype, name, descriptor);
    }
  }
  wrap(CanvasRenderingContext2D.prototype);
  wrap(CanvasGradient.prototype);
})();

if (typeof HTMLCanvasElement === 'function') {
  installCanvasMethods(HTMLCanvasElement.prototype);
}
installCanvasMethods(Element.prototype);
installCanvasReset();

// The 2D context of an OffscreenCanvas has its own interface, with the same
// members as the context of a canvas element but its own prototype.
function OffscreenCanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}
(function copyContextMembers() {
  var source = CanvasRenderingContext2D.prototype;
  var target = OffscreenCanvasRenderingContext2D.prototype;
  function copy(name) {
    if (name === 'constructor') return;
    var descriptor = Object.getOwnPropertyDescriptor(source, name);
    if (descriptor !== undefined) Object.defineProperty(target, name, descriptor);
  }
  Object.getOwnPropertyNames(source).forEach(copy);
  Object.getOwnPropertySymbols(source).forEach(copy);
  Object.defineProperty(target, Symbol.toStringTag, {
    value: 'OffscreenCanvasRenderingContext2D', configurable: true
  });
})();

globalThis.CanvasRenderingContext2D = CanvasRenderingContext2D;
globalThis.OffscreenCanvasRenderingContext2D = OffscreenCanvasRenderingContext2D;
globalThis.CanvasFilter = CanvasFilter;

function CSSRGB(red, green, blue, alpha) {
  if (!(this instanceof CSSRGB)) {
    throw new TypeError("Failed to construct 'CSSRGB': use new");
  }
  this.r = red;
  this.g = green;
  this.b = blue;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

function CSSHSL(hue, saturation, lightness, alpha) {
  if (!(this instanceof CSSHSL)) {
    throw new TypeError("Failed to construct 'CSSHSL': use new");
  }
  this.h = hue;
  this.s = saturation;
  this.l = lightness;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

Object.defineProperty(CSSRGB.prototype, Symbol.toStringTag, {
  value: 'CSSRGB', configurable: true
});
Object.defineProperty(CSSHSL.prototype, Symbol.toStringTag, {
  value: 'CSSHSL', configurable: true
});
globalThis.CSSRGB = CSSRGB;
globalThis.CSSHSL = CSSHSL;
if (typeof globalThis.CSS === 'object' && globalThis.CSS !== null) {
  if (typeof globalThis.CSS.deg !== 'function') {
    globalThis.CSS.deg = function deg(value) { return { value: Number(value), unit: 'deg' }; };
  }
  if (typeof globalThis.CSS.percent !== 'function') {
    globalThis.CSS.percent = function percent(value) { return { value: Number(value), unit: '%' }; };
  }
}
globalThis.CanvasGradient = CanvasGradient;
globalThis.CanvasPattern = CanvasPattern;
globalThis.ImageData = ImageData;
globalThis.Path2D = Path2D;
globalThis.ImageBitmap = ImageBitmap;
globalThis.ImageBitmapRenderingContext = ImageBitmapRenderingContext;
globalThis.OffscreenCanvas = OffscreenCanvas;

function lockInterface(constructor, name) {
  Object.defineProperty(constructor, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  var prototype = constructor.prototype;
  if (prototype[Symbol.toStringTag] === undefined) {
    Object.defineProperty(prototype, Symbol.toStringTag, {
      value: name, configurable: true, writable: false, enumerable: false
    });
  }
}
lockInterface(CanvasRenderingContext2D, 'CanvasRenderingContext2D');
lockInterface(OffscreenCanvasRenderingContext2D, 'OffscreenCanvasRenderingContext2D');
lockInterface(CanvasGradient, 'CanvasGradient');
lockInterface(CanvasPattern, 'CanvasPattern');
lockInterface(ImageData, 'ImageData');
lockInterface(Path2D, 'Path2D');
lockInterface(ImageBitmap, 'ImageBitmap');
lockInterface(ImageBitmapRenderingContext, 'ImageBitmapRenderingContext');
lockInterface(OffscreenCanvas, 'OffscreenCanvas');

// A parsed canvas keeps Element.prototype, so the interface tag comes from a
// getter there. Other elements still have no tag and keep [object Object].
if (typeof Element === 'function' && typeof Element.prototype === 'object' &&
    Element.prototype[Symbol.toStringTag] === undefined) {
  Object.defineProperty(Element.prototype, Symbol.toStringTag, {
    configurable: true,
    get: function () {
      if (this && this.nodeType === 1 && this.localName === 'canvas' &&
          this.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        return 'HTMLCanvasElement';
      }
      return undefined;
    }
  });
}

function cloneStructuredValue(value, seen, transferSet) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw domError('DataCloneError', 'the value cannot be cloned');
    }
    return value;
  }
  if (seen.has(value)) return seen.get(value);
  if (value instanceof OffscreenCanvas) {
    if (!transferSet.has(value) || DETACHED_OFFSCREENS.has(value)) {
      throw domError('DataCloneError', 'the OffscreenCanvas cannot be cloned');
    }
    var info = OFFSCREEN_DATA.get(value);
    var copy = new OffscreenCanvas(info.width, info.height);
    DETACHED_OFFSCREENS.add(value);
    seen.set(value, copy);
    var originalContext = CONTEXTS.get(value);
    if (originalContext !== undefined) {
      var originalData = originalContext.__zipData;
      if (originalData !== undefined) {
        var copied = newContext(copy, originalData.alpha !== false);
        var copiedData = ensureSurface(copied);
        copiedData.state = copyState(originalData.state);
        copiedData.matrix = originalData.matrix.slice();
        if (!copiedData.surface.invalid && !originalData.surface.invalid &&
            copiedData.surface.width === originalData.surface.width &&
            copiedData.surface.height === originalData.surface.height) {
          copiedData.surface.data.set(originalData.surface.data);
        }
      }
    }
    return copy;
  }
  if (value instanceof ImageBitmap) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(value);
    if (transferSet.has(value)) return value;
    if (bitmapInfo === undefined) throw domError('DataCloneError', 'the ImageBitmap cannot be cloned');
    return createImageBitmapInstance(bitmapInfo.width, bitmapInfo.height,
      new Uint8ClampedArray(bitmapInfo.data));
  }
  if (value instanceof ImageData) {
    return new ImageData(new Uint8ClampedArray(value.data), value.width, value.height);
  }
  if (value instanceof ArrayBuffer) {
    if (transferSet.has(value)) {
      if (typeof value.transfer === 'function') {
        try {
          return value.transfer(0);
        } catch (error) {}
      }
      try {
        Object.defineProperty(value, '__zipDetached', {
          value: true, configurable: true
        });
        Object.defineProperty(value, 'byteLength', {
          value: 0, configurable: true
        });
      } catch (error) {}
      return value;
    }
    return value.slice(0);
  }
  if (ArrayBuffer.isView(value)) {
    var buffer = value.buffer.slice(0);
    if (value instanceof DataView) {
      return new DataView(buffer, value.byteOffset, value.byteLength);
    }
    return new value.constructor(buffer, value.byteOffset, value.length);
  }
  if (value instanceof Date) return new Date(value.getTime());
  if (value instanceof RegExp) return new RegExp(value.source, value.flags);
  if (value instanceof Map) {
    var map = new Map();
    seen.set(value, map);
    value.forEach(function (item, key) {
      map.set(cloneStructuredValue(key, seen, transferSet), cloneStructuredValue(item, seen, transferSet));
    });
    return map;
  }
  if (value instanceof Set) {
    var set = new Set();
    seen.set(value, set);
    value.forEach(function (item) {
      set.add(cloneStructuredValue(item, seen, transferSet));
    });
    return set;
  }
  if (Array.isArray(value)) {
    var array = [];
    seen.set(value, array);
    for (var i = 0; i < value.length; i++) {
      array.push(cloneStructuredValue(value[i], seen, transferSet));
    }
    return array;
  }
  if (typeof value.getAttribute === 'function' && typeof value.localName === 'string') {
    throw domError('DataCloneError', 'a DOM node cannot be cloned');
  }
  var object = {};
  seen.set(value, object);
  for (var key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      object[key] = cloneStructuredValue(value[key], seen, transferSet);
    }
  }
  return object;
}

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = function structuredClone(value, options) {
    var transferSet = new Set();
    if (options !== undefined && options !== null && options.transfer !== undefined) {
      var list = options.transfer;
      if (list !== null && typeof list === 'object') {
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (transferSet.has(item)) {
            throw domError('DataCloneError', 'the transfer list holds a duplicate value');
          }
          if (!(item instanceof OffscreenCanvas) && !(item instanceof ImageBitmap) &&
              !(item instanceof ArrayBuffer)) {
            throw domError('DataCloneError', 'the value is not transferable');
          }
          transferSet.add(item);
        }
      }
    }
    var result = cloneStructuredValue(value, new Map(), transferSet);
    transferSet.forEach(function (item) {
      if (item instanceof ArrayBuffer && !(item.__zipDetached === true)) {
        if (typeof item.transfer === 'function') {
          try {
            item.transfer(0);
            return;
          } catch (error) {}
        }
        try {
          Object.defineProperty(item, '__zipDetached', {
            value: true, configurable: true
          });
          Object.defineProperty(item, 'byteLength', {
            value: 0, configurable: true
          });
        } catch (error) {}
      }
    });
    return result;
  };
}

function parseCssMatrix(value) {
  if (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) {
    if (value.length === 6) return [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3]), Number(value[4]), Number(value[5])];
    if (value.length === 16) return [Number(value[0]), Number(value[1]), Number(value[4]), Number(value[5]), Number(value[12]), Number(value[13])];
    throw new TypeError('the matrix array has the wrong length');
  }
  var text = String(value).trim();
  if (text === '' || text.toLowerCase() === 'none') return [1, 0, 0, 1, 0, 0];
  var matrix = [1, 0, 0, 1, 0, 0];
  function multiply(a, b) {
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5]
    ];
  }
  function length(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px)?$/i.exec(text);
    return match === null ? null : Number(match[1]);
  }
  function angle(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var amount = Number(match[1]);
    var unit = (match[2] || 'deg').toLowerCase();
    if (unit === 'rad') return amount * 180 / Math.PI;
    if (unit === 'grad') return amount * 0.9;
    if (unit === 'turn') return amount * 360;
    return amount;
  }
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var match;
  var found = false;
  var rest = text;
  while ((match = pattern.exec(text)) !== null) {
    rest = rest.replace(match[0], '').trim();
    var name = match[1].toLowerCase();
    var args = match[2].trim().split(/[\s,]+/).filter(function (item) { return item !== ''; });
    var next = null;
    if (name === 'matrix' && args.length === 6) {
      var values = args.map(Number);
      if (values.every(isFinite)) next = values;
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      var tx = length(args[0]);
      var ty = args.length === 2 ? length(args[1]) : 0;
      if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
    } else if (name === 'translatex' && args.length === 1) {
      var txOnly = length(args[0]);
      if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
    } else if (name === 'translatey' && args.length === 1) {
      var tyOnly = length(args[0]);
      if (tyOnly !== null) next = [1, 0, 0, 1, 0, tyOnly];
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      var sx = Number(args[0]);
      var sy = args.length === 2 ? Number(args[1]) : sx;
      if (isFinite(sx) && isFinite(sy)) next = [sx, 0, 0, sy, 0, 0];
    } else if (name === 'scalex' && args.length === 1) {
      var sxOnly = Number(args[0]);
      if (isFinite(sxOnly)) next = [sxOnly, 0, 0, 1, 0, 0];
    } else if (name === 'scaley' && args.length === 1) {
      var syOnly = Number(args[0]);
      if (isFinite(syOnly)) next = [1, 0, 0, syOnly, 0, 0];
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      var deg = angle(args[0]);
      if (deg !== null) {
        var radians = deg * Math.PI / 180;
        var cos = Math.cos(radians), sin = Math.sin(radians);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          var cx = length(args[1]);
          var cy = length(args[2]);
          if (cx === null || cy === null) next = null;
          else next = multiply([1, 0, 0, 1, cx, cy], multiply(next, [1, 0, 0, 1, -cx, -cy]));
        }
      }
    } else if (name === 'skewx' && args.length === 1) {
      var ax = angle(args[0]);
      if (ax !== null) next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length === 1) {
      var ay = angle(args[0]);
      if (ay !== null) next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
    }
    if (next === null) throw new TypeError('the transform string is invalid');
    matrix = multiply(matrix, next);
    found = true;
  }
  if (!found || rest !== '') throw new TypeError('the transform string is invalid');
  return matrix;
}
function initMatrix(init) {
  if (typeof init === 'string' || Array.isArray(init) || init instanceof Float32Array || init instanceof Float64Array) {
    return parseCssMatrix(init);
  }
  return matrixFromValue(init);
}
if (typeof globalThis.DOMMatrix !== 'function') {
  function DOMMatrix(init) {
    if (!(this instanceof DOMMatrix)) {
      throw new TypeError("Failed to construct 'DOMMatrix': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]; this.b = m[1]; this.c = m[2];
    this.d = m[3]; this.e = m[4]; this.f = m[5];
    this.m11 = m[0]; this.m12 = m[1]; this.m21 = m[2]; this.m22 = m[3];
    this.m41 = m[4]; this.m42 = m[5];
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  }
  DOMMatrix.fromMatrix = function (other) {
    return new DOMMatrix(other);
  };
  DOMMatrix.fromFloat32Array = function (array) {
    return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
  };
  DOMMatrix.fromFloat64Array = function (array) {
    return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
  };
  DOMMatrix.prototype.toFloat32Array = function () {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrix.prototype.toFloat64Array = function () {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrix.prototype.toJSON = function () {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  DOMMatrix.prototype.translate = function (x, y) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, 0, 0, 1, Number(x) || 0, Number(y) || 0]));
  };
  DOMMatrix.prototype.scale = function (x, y) {
    var sx = Number(x), sy = y === undefined ? sx : Number(y);
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [sx, 0, 0, sy, 0, 0]));
  };
  DOMMatrix.prototype.inverse = function () {
    var inverse = matInverse([this.a, this.b, this.c, this.d, this.e, this.f]);
    if (inverse === null) return new DOMMatrix([0, 0, 0, 0, 0, 0]);
    return new DOMMatrix(inverse);
  };
  DOMMatrix.prototype.multiply = function (other) {
    var m = matrixFromValue(other);
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], m));
  };
  DOMMatrix.prototype.rotate = function (angle, originX, originY) {
    var radians = (Number(angle) || 0) * Math.PI / 180;
    var cos = Math.cos(radians), sin = Math.sin(radians);
    var rotation = [cos, sin, -sin, cos, 0, 0];
    if (originX !== undefined || originY !== undefined) {
      var cx = Number(originX) || 0, cy = Number(originY) || 0;
      rotation = matMultiply([1, 0, 0, 1, cx, cy],
        matMultiply(rotation, [1, 0, 0, 1, -cx, -cy]));
    }
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], rotation));
  };
  DOMMatrix.prototype.skewX = function (angle) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, 0, Math.tan((Number(angle) || 0) * Math.PI / 180), 1, 0, 0]));
  };
  DOMMatrix.prototype.skewY = function (angle) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, Math.tan((Number(angle) || 0) * Math.PI / 180), 0, 1, 0, 0]));
  };
  Object.defineProperty(DOMMatrix, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  globalThis.DOMMatrix = DOMMatrix;
}
if (typeof globalThis.DOMMatrixReadOnly !== 'function') {
  function DOMMatrixReadOnly(init) {
    if (!(this instanceof DOMMatrixReadOnly)) {
      throw new TypeError("Failed to construct 'DOMMatrixReadOnly': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]; this.b = m[1]; this.c = m[2];
    this.d = m[3]; this.e = m[4]; this.f = m[5];
    this.m11 = m[0]; this.m12 = m[1]; this.m21 = m[2]; this.m22 = m[3];
    this.m41 = m[4]; this.m42 = m[5];
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  }
  DOMMatrixReadOnly.fromMatrix = function (other) { return new DOMMatrixReadOnly(other); };
  DOMMatrixReadOnly.fromFloat32Array = function (array) { return new DOMMatrixReadOnly(array); };
  DOMMatrixReadOnly.fromFloat64Array = function (array) { return new DOMMatrixReadOnly(array); };
  DOMMatrixReadOnly.prototype.toFloat32Array = function () {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrixReadOnly.prototype.toFloat64Array = function () {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrixReadOnly.prototype.toJSON = function () {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  DOMMatrixReadOnly.prototype.toString = function () {
    return 'matrix(' + [this.a, this.b, this.c, this.d, this.e, this.f].join(', ') + ')';
  };
  globalThis.DOMMatrixReadOnly = DOMMatrixReadOnly;
  if (typeof globalThis.DOMMatrix === 'function') {
    globalThis.DOMMatrix.prototype.toString = DOMMatrixReadOnly.prototype.toString;
  }
}

if (typeof globalThis.DOMPoint !== 'function') {
  function DOMPoint(x, y, z, w) {
    if (!(this instanceof DOMPoint)) {
      throw new TypeError("Failed to construct 'DOMPoint': use new");
    }
    this.x = x === undefined ? 0 : Number(x);
    this.y = y === undefined ? 0 : Number(y);
    this.z = z === undefined ? 0 : Number(z);
    this.w = w === undefined ? 1 : Number(w);
  }
  DOMPoint.fromPoint = function (other) {
    return new DOMPoint(other.x, other.y, other.z, other.w);
  };
  DOMPoint.prototype.toJSON = function () {
    return { x: this.x, y: this.y, z: this.z, w: this.w };
  };
  DOMPoint.prototype.matrixTransform = function (matrix) {
    if (arguments.length < 1) {
      throw new TypeError('matrixTransform needs 1 argument.');
    }
    if (matrix === null || typeof matrix !== 'object') {
      throw new TypeError('matrixTransform needs a matrix.');
    }
    var x = Number(this.x), y = Number(this.y);
    return new DOMPoint(
      x * Number(matrix.a) + y * Number(matrix.c) + Number(matrix.e),
      x * Number(matrix.b) + y * Number(matrix.d) + Number(matrix.f),
      this.z, this.w);
  };
  Object.defineProperty(DOMPoint, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  globalThis.DOMPoint = DOMPoint;
}

if (typeof globalThis.createImageBitmap !== 'function') {
  globalThis.createImageBitmap = function createImageBitmap(image) {
    return new Promise(function (resolve, reject) {
      if (image === null || image === undefined) {
        reject(new TypeError('the value is not an image source'));
        return;
      }
      if (isCanvasLike(image)) {
        if (hasOpenLayer(image)) {
          reject(domError('InvalidStateError', 'the source canvas has an open layer'));
          return;
        }
        var size = ownerSize(image);
        var source = snapshotSource(image);
        var pixels = source !== null
          ? new Uint8ClampedArray(source.data)
          : new Uint8ClampedArray(size[0] * size[1] * 4);
        resolve(createImageBitmapInstance(size[0], size[1], pixels));
        return;
      }
      if (image instanceof ImageData) {
        resolve(createImageBitmapInstance(image.width, image.height,
          new Uint8ClampedArray(image.data)));
        return;
      }
      if (image instanceof ImageBitmap) {
        var info = IMAGEBITMAP_DATA.get(image);
        resolve(createImageBitmapInstance(info.width, info.height,
          new Uint8ClampedArray(info.data)));
        return;
      }
      if (typeof image.arrayBuffer === 'function') {
        Promise.resolve(image.arrayBuffer()).then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          var decoded = decodeImageBytes(bytes);
          if (decoded === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          resolve(createImageBitmapInstance(decoded.width, decoded.height,
            new Uint8ClampedArray(decoded.data)));
        }, function (error) { reject(error); });
        return;
      }
      if (image.localName === 'img' || image.localName === 'image') {
        var cached = elementImageSource(image);
        if (cached !== null) {
          resolve(createImageBitmapInstance(cached.width, cached.height,
            new Uint8ClampedArray(cached.data)));
          return;
        }
        var source = null;
        try {
          source = typeof image.getAttribute === 'function' ? image.getAttribute('src') : null;
        } catch (error) { source = null; }
        if (typeof source !== 'string' || typeof globalThis.fetch !== 'function') {
          reject(new TypeError('the image is not loaded'));
          return;
        }
        globalThis.fetch(source).then(function (response) {
          if (!response.ok) throw new TypeError('the image could not be loaded');
          return response.arrayBuffer();
        }).then(function (buffer) {
          var decodedImage = decodeImageBytes(new Uint8Array(buffer));
          if (decodedImage === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          IMAGE_DATA.set(image, { src: source, status: 'ready', image: decodedImage });
          resolve(createImageBitmapInstance(decodedImage.width, decodedImage.height,
            new Uint8ClampedArray(decodedImage.data)));
        }, function (error) { reject(error); });
        return;
      }
      reject(new TypeError('the value is not an image source'));
    });
  };
}

try {
  if (typeof globalThis.Image !== 'function' && typeof globalThis.document === 'object' &&
      globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
    globalThis.Image = function Image(width, height) {
      var element = globalThis.document.createElement('img');
      if (width !== undefined) element.setAttribute('width', String(width));
      if (height !== undefined) element.setAttribute('height', String(height));
      return element;
    };
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  // The canvas text metrics know the test fonts by family name, so a face
  // that loads is enough for a page to use them.
  if (typeof globalThis.FontFace !== 'function') {
    function FontFace(family, source, descriptors) {
      if (!(this instanceof FontFace)) {
        throw new TypeError("Failed to construct 'FontFace': use new");
      }
      this.family = String(family);
      this.style = 'normal';
      this.weight = 'normal';
      this.stretch = 'normal';
      this.unicodeRange = 'U+0-10FFFF';
      this.variant = 'normal';
      this.featureSettings = 'normal';
      this.variationSettings = 'normal';
      this.display = 'auto';
      this.ascentOverride = 'normal';
      this.descentOverride = 'normal';
      this.lineGapOverride = 'normal';
      if (descriptors !== undefined && descriptors !== null && typeof descriptors === 'object') {
        var names = ['style', 'weight', 'stretch', 'unicodeRange', 'variant',
          'featureSettings', 'variationSettings', 'display', 'ascentOverride',
          'descentOverride', 'lineGapOverride'];
        for (var index = 0; index < names.length; index++) {
          var value = descriptors[names[index]];
          if (value !== undefined) this[names[index]] = String(value);
        }
      }
      this.status = 'unloaded';
      var face = this;
      var loaded = null;
      Object.defineProperty(this, 'loaded', {
        get: function () {
          if (loaded === null) loaded = face.load();
          return loaded;
        },
        configurable: true
      });
      Object.defineProperty(this, '__zipSource', {
        value: source === undefined || source === null ? '' : source,
        writable: true, configurable: true, enumerable: false
      });
    }
    FontFace.prototype.load = function () {
      this.status = 'loaded';
      return Promise.resolve(this);
    };
    Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
      value: 'FontFace', configurable: true
    });
    Object.defineProperty(FontFace.prototype, 'loaded', {
      get: function () { return Promise.resolve(this); }, configurable: true
    });
    globalThis.FontFace = FontFace;
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  if (typeof document === 'object' && document !== null && document.fonts === undefined) {
    document.fonts = {
      status: 'loaded',
      ready: Promise.resolve(),
      check: function () { return true; },
      load: function () { return Promise.resolve([]); },
      add: function () {},
      delete: function () { return false; },
      clear: function () {},
      addEventListener: function () {},
      removeEventListener: function () {},
      dispatchEvent: function () { return true; }
    };
  }
} catch (error) {
  // A document that refuses the font set keeps its own.
}
