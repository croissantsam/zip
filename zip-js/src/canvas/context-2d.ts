// --- CanvasRenderingContext2D ---

function CanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(CanvasRenderingContext2D.prototype, Symbol.toStringTag, {
  value: 'CanvasRenderingContext2D', configurable: true
});

type BivariantGetter = { bivarianceHack(this: CanvasContextLike): unknown }['bivarianceHack'];
type BivariantSetter = { bivarianceHack(this: CanvasContextLike, value: unknown): void }['bivarianceHack'];
type CanvasMethod = { bivarianceHack(this: CanvasContextLike, ...args: unknown[]): unknown }['bivarianceHack'];

function defineAccessor(name: string, getter: BivariantGetter, setter: BivariantSetter, enumerable?: boolean) {
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    get: getter,
    set: setter,
    enumerable: enumerable === true,
    configurable: true
  });
}

function defineMethod(name: string, method: CanvasMethod) {
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    value: method, writable: true, configurable: true
  });
}

function simpleAccessor(name: string) {
  defineAccessor(name, function () {
    return ensureSurface(this).state[name]!;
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
function readContextSettings(options: unknown): ContextSettings {
  var settings: ContextSettings = {
    alpha: true, colorSpace: 'srgb', desynchronized: false,
    willReadFrequently: false, colorType: 'unorm8', toneMapping: 'standard'
  };
  if (options === undefined || options === null) return settings;
  if (typeof options !== 'object' && typeof options !== 'function') return settings;
  var source = options as { alpha?: unknown; colorSpace?: unknown; desynchronized?: unknown; willReadFrequently?: unknown; colorType?: unknown; toneMapping?: unknown };
  var alpha = source.alpha;
  if (alpha !== undefined) settings.alpha = Boolean(alpha);
  var colorSpace = source.colorSpace;
  if (colorSpace !== undefined) {
    var text = String(colorSpace);
    settings.colorSpace = text === 'display-p3' || text === 'srgb-linear' ||
      text === 'display-p3-linear' ? text : 'srgb';
  }
  var desynchronized = source.desynchronized;
  if (desynchronized !== undefined) settings.desynchronized = Boolean(desynchronized);
  var willReadOften = source.willReadFrequently;
  if (willReadOften !== undefined) settings.willReadFrequently = Boolean(willReadOften);
  var colorType = source.colorType;
  if (colorType !== undefined) {
    settings.colorType = String(colorType) === 'float16' ? 'float16' : 'unorm8';
  }
  var toneMapping = source.toneMapping;
  if (toneMapping !== undefined && toneMapping !== null) {
    var mode = String((toneMapping as { mode?: unknown }).mode === undefined ? 'standard' : (toneMapping as { mode?: unknown }).mode);
    settings.toneMapping = mode === 'extended' ? 'extended' : 'standard';
  }
  return settings;
}

function requestContext(owner: CanvasOwner, type: unknown, options: unknown, count: number, throwUnknown?: unknown) {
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
  var data = ctx.__zipData as CanvasData;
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

function paintValue(paint: CanvasPaint) {
  if (paint.kind === 'color') return serializeColor(paint.color as ColorValue);
  if (paint.kind === 'gradient') return paint.gradient;
  return paint.pattern;
}

function setPaint(ctx: CanvasContextLike, which: string, value: unknown) {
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

function clampFraction(value: number): number {
  if (!(value > 0)) return 0;
  if (value > 1) return 1;
  return value;
}

// A component of CSSRGB or CSSHSL: a number, or a CSS unit value.
function cssFraction(value: unknown): number | null {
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
  if (value !== null && typeof value === 'object' && typeof (value as { value?: unknown }).value === 'number' &&
      isFinite((value as { value: number }).value)) {
    return (value as { unit?: unknown }).unit === '%' ? (value as { value: number }).value / 100 : (value as { value: number }).value;
  }
  return null;
}

function cssAngle(value: unknown): number | null {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (value !== null && typeof value === 'object' && typeof (value as { value?: unknown }).value === 'number' &&
      isFinite((value as { value: number }).value)) {
    if ((value as { unit?: unknown }).unit === 'turn') return (value as { value: number }).value * 360;
    if ((value as { unit?: unknown }).unit === 'grad') return (value as { value: number }).value * 0.9;
    if ((value as { unit?: unknown }).unit === 'rad') return (value as { value: number }).value * 180 / Math.PI;
    return (value as { value: number }).value;
  }
  return cssFraction(value) === null ? null : Number(value);
}

function colorFromColorObject(value: unknown): ColorValue | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value instanceof (CSSRGB as unknown as CSSColorConstructor)) {
    var red = cssFraction(value.r), green = cssFraction(value.g), blue = cssFraction(value.b);
    var alpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
    if (red === null || green === null || blue === null || alpha === null) return null;
    return { r: clampFraction(red) * 255, g: clampFraction(green) * 255,
      b: clampFraction(blue) * 255, a: clampFraction(alpha) };
  }
  if (value instanceof (CSSHSL as unknown as CSSColorConstructor)) {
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
  var plain = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  var r = plain.r, g = plain.g, b = plain.b;
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  var a = plain.a === undefined ? 1 : plain.a;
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
    if (COMPOSITE_OPERATIONS[i]! === text) { data.state.globalCompositeOperation = text; return; }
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
function validFilterText(text: unknown): string | null {
  var trimmed = String(text).trim();
  if (trimmed === 'none') return 'none';
  if (trimmed === '') return null;
  var rest = trimmed;
  var length = 0;
  while (rest.length > 0) {
    var match = /^\s*([a-z-]+)\(([^()]*)\)/i.exec(rest);
    if (match === null) return null;
    var name = match[1]!.toLowerCase();
    var argument = match[2]!.trim();
    if (argument === '') return null;
    var number = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
    if (name === 'blur' || name === 'hue-rotate') {
      var unit = /^(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|deg|rad|grad|turn)$/i;
      if (!new RegExp('^' + number + '([a-z]+)$', 'i').test(argument)) return null;
      var parts = new RegExp('^' + number + '([a-z]+)$', 'i').exec(argument);
      if (parts === null || !unit.test(parts[1]!)) return null;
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
    length += match[0]!.length;
    rest = rest.slice(match[0]!.length);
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

function normalizeSpacing(value: unknown): string | null {
  var text = String(value).trim().replace(/\s+/g, ' ').toLowerCase();
  if (text === 'normal') return null;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(text);
  if (match === null) return null;
  var units = ['px', 'ex', 'em', 'rem', 'ch', 'ic', 'cap', 'lh', 'rlh', '%',
    'vw', 'vh', 'vmin', 'vmax', 'cm', 'mm', 'q', 'in', 'pt', 'pc'];
  if (units.indexOf(match[2]!) < 0) return null;
  return match[1]! + match[2]!;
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

