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

function domError(name: string, message: string) {
  if (typeof DOMException === 'function') {
    try { return new DOMException(message, name); } catch (error) { /* fall through */ }
  }
  var failure = new Error(message);
  failure.name = name;
  return failure;
}

function toUnsignedLong(value: unknown) {
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  var truncated = number < 0 ? Math.ceil(number) : Math.floor(number);
  return ((truncated % 4294967296) + 4294967296) % 4294967296;
}

function toInteger(value: unknown) {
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

interface ImageSourceData {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

type ImageSourceConstructor = new (...args: never[]) => ImageSourceData;

type CSSColorConstructor = new (...args: never[]) => {
  r: number;
  g: number;
  b: number;
  h: number;
  s: number;
  l: number;
  alpha?: number;
};

function copyState(state: CanvasState) {
  var copy: CanvasState = {} as CanvasState;
  for (var key in state) {
    if (Object.prototype.hasOwnProperty.call(state, key)) copy[key] = state[key]!;
  }
  copy.lineDash = state.lineDash.slice();
  return copy;
}

function contextData(ctx: CanvasContextLike): CanvasData {
  var data = ctx.__zipData;
  if (data === undefined) throw new TypeError('Illegal invocation');
  return data;
}

function parseDimension(attribute: unknown) {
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

function ownerSize(owner: CanvasOwner): number[] {
  if (owner.__zipOffscreen === true) {
    var info = OFFSCREEN_DATA.get(owner) as SurfaceData;
    return [info.width, info.height];
  }
  var width = parseDimension(owner.getAttribute('width'));
  var height = parseDimension(owner.getAttribute('height'));
  return [width === null ? 300 : width, height === null ? 150 : height];
}

function resetCanvasState(data: CanvasData, width: number, height: number) {
  data.state = defaultState();
  data.matrix = matIdentity();
  data.clip = null;
  data.pen = new (Pen as unknown as new () => Pen)();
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

function ensureSurface(ctx: CanvasContextLike): CanvasData {
  var data = contextData(ctx);
  var size = ownerSize(data.owner);
  if (data.surface === null || data.surface.width !== size[0]! || data.surface.height !== size[1]!) {
    resetCanvasState(data, size[0]!, size[1]!);
  }
  return data;
}

function newContext(owner: CanvasOwner, alpha: boolean): CanvasContextLike {
  var proto = owner.__zipOffscreen === true && typeof OffscreenCanvasRenderingContext2D === 'function'
    ? OffscreenCanvasRenderingContext2D.prototype
    : CanvasRenderingContext2D.prototype;
  var ctx = Object.create(proto) as CanvasContextLike;
  var data = {
    owner: owner,
    alpha: alpha !== false,
    state: defaultState(),
    matrix: matIdentity(),
    clip: null,
    surface: null as unknown as SurfaceData,
    pen: new (Pen as unknown as new () => Pen)(),
    layer: null,
    stack: []
  } as CanvasData;
  Object.defineProperty(ctx, '__zipData', {
    value: data, writable: false, enumerable: false, configurable: false
  });
  CONTEXTS.set(owner, ctx);
  return ctx;
}

function drawablePaint(data: CanvasData, which: string): CanvasPaint | null {
  var paint = data.state[which]! as CanvasPaint;
  if (paint.kind === 'gradient') {
    var gradient = GRADIENT_DATA.get(paint.gradient as object);
    if (gradient === undefined) return null;
    return { kind: 'gradient', gradient: gradient };
  }
  if (paint.kind === 'pattern') {
    var pattern = PATTERN_DATA.get(paint.pattern as object) as { image: unknown; data: ImageSourceData | null; matrix: number[] | null; repetition: string } | undefined;
    if (pattern === undefined) return null;
    var source: ImageSourceData | null = null;
    if (pattern.image !== null) source = snapshotSource(pattern.image);
    else source = pattern.data;
    if (source === null) return null;
    var sampleInverse: number[] | null | undefined = null;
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
function imageSourceAttribute(element: CanvasOwner | null | undefined): string {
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
function isImageOriginClean(element: CanvasOwner | null | undefined, src: string): boolean {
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
interface ImageEntry {
  src: string;
  status: string;
  image: ImageSourceData | null;
  clean: boolean;
}

function elementImageEntry(element: CanvasOwner): ImageEntry {
  var src = imageSourceAttribute(element);
  if (src === '') {
    return { src: '', status: 'unavailable', image: null, clean: true };
  }
  var clean = isImageOriginClean(element, src);
  var cached = IMAGE_DATA.get(element) as ImageEntry | undefined;
  if (cached !== undefined && cached.src === src && cached.clean === clean) return cached;
  var entry: ImageEntry = { src: src, status: 'unavailable', image: null, clean: clean };
  var bytes: Uint8Array | null = null;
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
    var preloaded = globalThis.__zipPreloadedImages as unknown as Record<string, unknown> | null | undefined;
    var hasPreloaded = preloaded !== undefined && preloaded !== null &&
      typeof preloaded === 'object' &&
      Object.prototype.hasOwnProperty.call(preloaded, src);
    if (hasPreloaded) {
      bytes = (preloaded as Record<string, unknown>)[src] as Uint8Array | null;
    } else {
      var loaded = globalThis.__zipLoadedImages as unknown as Record<string, unknown> | undefined | null;
      if ((loaded === undefined || loaded === null ||
           !Object.prototype.hasOwnProperty.call(loaded, src)) &&
          globalThis.top && (globalThis.top as unknown) !== globalThis) {
        loaded = (globalThis.top as unknown as { __zipLoadedImages?: Record<string, unknown> }).__zipLoadedImages;
      }
      if (loaded === undefined || loaded === null || typeof loaded !== 'object' ||
          !Object.prototype.hasOwnProperty.call(loaded, src)) {
        IMAGE_DATA.set(element, entry);
        return entry;
      }
      bytes = loaded[src] as Uint8Array;
    }
    if (bytes === null || bytes === undefined) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
  }
  try {
    var decoded = decodeImageBytes(bytes) as ImageSourceData | null;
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

function elementImageSource(element: CanvasOwner): ImageSourceData | null {
  var entry = elementImageEntry(element);
  return entry.status === 'ready' ? entry.image : null;
}

(globalThis as unknown as Record<string, unknown>)['__zipImageNaturalSize'] = function (element: CanvasOwner) {
  var entry = elementImageEntry(element);
  if (entry.status !== 'ready' || entry.image === null) return null;
  return { width: (entry.image as ImageSourceData).width, height: (entry.image as ImageSourceData).height };
};

function snapshotSource(image: unknown): ImageSourceData | null {
  if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
    return { width: image.width, height: image.height, data: image.data };
  }
  if (image !== null && typeof image === 'object' &&
      ((image as CanvasOwner).localName === 'img' || (image as CanvasOwner).localName === 'image' || (image as CanvasOwner).localName === 'video')) {
    var elementImage = elementImageSource(image as CanvasOwner);
    if (elementImage === null) return null;
    return {
      width: elementImage.width, height: elementImage.height,
      data: new Uint8ClampedArray(elementImage.data)
    };
  }
  if (image instanceof (ImageBitmap as unknown as ImageSourceConstructor)) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(image);
    if (bitmapInfo === undefined) return null;
    return { width: bitmapInfo.width, height: bitmapInfo.height, data: bitmapInfo.data };
  }
  if (isCanvasLike(image as CanvasOwner)) {
    var size = ownerSize(image as CanvasOwner);
    if (size[0]! <= 0 || size[1]! <= 0) return null;
    var ctx = CONTEXTS.get(image as CanvasOwner) as CanvasContextLike | undefined;
    if (ctx === undefined) {
      var presented = bitmapPresentation(image as CanvasOwner);
      if (presented !== null) {
        return {
          width: presented.width, height: presented.height,
          data: new Uint8ClampedArray(presented.data)
        };
      }
      return { width: size[0]!, height: size[1]!, data: new Uint8ClampedArray(size[0]! * size[1]! * 4) };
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

function isCanvasLike(object: CanvasOwner): boolean {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas) return true;
  return typeof object.getContext === 'function' && object.localName === 'canvas';
}

function paintCoverageWith(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'fill');
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

function paintStrokeWith(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'stroke');
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

function newCoverage(data: CanvasData) {
  return new Float32Array(data.surface.width * data.surface.height);
}

function shadowActive(state: CanvasState): boolean {
  var color = state.shadowColorValue;
  return color !== undefined && color.a > 0 &&
    (state.shadowBlur > 0 || state.shadowOffsetX !== 0 || state.shadowOffsetY !== 0);
}

function paintShadowCoverage(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var state = data.state;
  if (state.shadowBlur > 0) {
    coverage = blurCoverage(coverage, data.surface.width, data.surface.height, state.shadowBlur);
  }
  paintCoverage(ctx as unknown as CoverageContext, coverage, { kind: 'color', color: state.shadowColorValue }, true);
}

// A shadow has the alpha of the paint at the place the shape covers, so a
// transparent paint casts no shadow. The coverage already sits at the shadow
// offset; the paint is read back at the place the shape itself covers.
function multiplyShadowAlpha(ctx: CanvasContextLike, coverage: Float32Array, paint: CanvasPaint | null, offsetX: number, offsetY: number) {
  if (paint === null || paint === undefined) {
    coverage.fill(0);
    return;
  }
  var data = contextData(ctx);
  var surface = data.surface;
  var width = surface.width, height = surface.height;
  var constant = paint.kind === 'color' ? (paint.color as ColorValue).a : null;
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
      var cover = coverage[index]!;
      if (cover <= 0) continue;
      var alpha = constant;
      if (alpha === null) {
        var user = matApply(inverse as number[], x - offsetX + 0.5, y - offsetY + 0.5);
        var color = paint.kind === 'gradient'
          ? evaluateGradient(paint.gradient as PaintGradient, user[0]!, user[1]!)
          : evaluatePattern(paint.pattern as PaintPattern, user[0]!, user[1]!);
        alpha = color === null ? 0 : color.a;
      }
      coverage[index] = cover * (alpha as number);
    }
  }
}

function fillSubs(ctx: CanvasContextLike, subs: SubPath[], rule: string) {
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
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

function strokeSubs(ctx: CanvasContextLike, subs: SubPath[]) {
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
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

function clearSubs(ctx: CanvasContextLike, subs: SubPath[]) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var coverage = newCoverage(data);
  rasterizeInto(subs, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
  var surface = data.surface;
  var clip = data.clip;
  var bytes = surface.data;
  for (var i = 0; i < coverage.length; i++) {
    var cover = coverage[i]!;
    if (cover <= 0) continue;
    if (clip !== null) cover *= clip[i]! / 255;
    if (cover <= 0) continue;
    var factor = 1 - cover;
    var offset = i * 4;
    bytes[offset] = Math.round(bytes[offset]! * factor);
    bytes[offset + 1] = Math.round(bytes[offset + 1]! * factor);
    bytes[offset + 2] = Math.round(bytes[offset + 2]! * factor);
    bytes[offset + 3] = Math.round(bytes[offset + 3]! * factor);
  }
}

function rectPolygonFrom(ctx: CanvasContextLike, x: number, y: number, w: number, h: number): SubPath[] {
  var m = contextData(ctx).matrix;
  var corners = [
    matApply(m, x, y), matApply(m, x + w, y),
    matApply(m, x + w, y + h), matApply(m, x, y + h)
  ];
  var pts = [];
  for (var i = 0; i < 4; i++) pts.push(corners[i]![0]!, corners[i]![1]!);
  return [{ closed: true, pts: pts }];
}

