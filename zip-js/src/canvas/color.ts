(function () {
'use strict';
if ((globalThis.__zipCanvasClasses as unknown) === true) { return; }
(globalThis as unknown as Record<string, unknown>)['__zipCanvasClasses'] = true;
// Shared types of the canvas bundle.
interface ColorValue { r: number; g: number; b: number; a: number; current?: boolean; srgb?: { r: number; g: number; b: number }; }
interface CanvasOwner {
  __zipOffscreen?: boolean;
  getAttribute(name: string): string | null;
  getAttributeNS?(namespace: string, name: string): string | null;
  ownerDocument?: { baseURI?: string; [key: string]: unknown };
  localName?: string;
  getContext?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
}
interface CanvasState {
  fill: CanvasPaint;
  stroke: CanvasPaint;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  miterLimit: number;
  lineDash: number[];
  lineDashOffset: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  direction: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  shadowColor: string;
  shadowColorValue: ColorValue;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  filter: string | CanvasFilter;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: string;
  letterSpacing: string;
  wordSpacing: string;
  fontKerning: string;
  fontStretch: string;
  fontVariantCaps: string;
  textRendering: string;
  lang: string;
  [key: string]: unknown;
}
interface CanvasPaint {
  kind: string;
  color?: ColorValue;
  gradient?: unknown;
  pattern?: unknown;
}
interface DrawablePattern {
  source: ImageSourceData;
  repetition: string;
  sampleInverse: number[] | null | undefined;
}
interface SurfaceData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  invalid?: boolean;
  tainted?: boolean;
}
interface SubPath {
  closed: boolean;
  pts: number[];
  start?: number[];
  startUser?: number[] | null;
}
interface SaveEntry {
  state: CanvasState;
  matrix: number[];
  clip: Uint8Array | null;
}
interface LayerEntry {
  state: CanvasState;
  saveDepth: number;
}
interface ContextSettings {
  alpha: boolean;
  colorSpace: string;
  desynchronized: boolean;
  willReadFrequently: boolean;
  colorType: string;
  toneMapping: string;
}
interface CanvasData {
  owner: CanvasOwner;
  alpha: boolean;
  state: CanvasState;
  matrix: number[];
  clip: Uint8Array | null;
  surface: SurfaceData;
  pen: Pen;
  stack: SaveEntry[];
  layer: LayerEntry | null;
  settings?: ContextSettings;
}
interface CanvasContextLike {
  __zipData?: CanvasData;
  [key: string]: unknown;
}

// CSS color parsing and serialization for the canvas module.
//
// The parser covers the syntaxes a canvas test uses: named colors, hex with
// three, four, six or eight digits, rgb()/rgba(), hsl()/hsla() and hwb(). A
// color is { r, g, b, a } with r, g, b in 0..255 and a in 0..1. A value the
// parser does not know answers null, and `currentcolor` answers the marker
// { current: true } so the caller can resolve it against the element.

var NAMED_COLORS = {
  aliceblue: 'f0f8ff', antiquewhite: 'faebd7', aqua: '00ffff', aquamarine: '7fffd4',
  azure: 'f0ffff', beige: 'f5f5dc', bisque: 'ffe4c4', black: '000000',
  blanchedalmond: 'ffebcd', blue: '0000ff', blueviolet: '8a2be2', brown: 'a52a2a',
  burlywood: 'deb887', cadetblue: '5f9ea0', chartreuse: '7fff00', chocolate: 'd2691e',
  coral: 'ff7f50', cornflowerblue: '6495ed', cornsilk: 'fff8dc', crimson: 'dc143c',
  cyan: '00ffff', darkblue: '00008b', darkcyan: '008b8b', darkgoldenrod: 'b8860b',
  darkgray: 'a9a9a9', darkgreen: '006400', darkgrey: 'a9a9a9', darkkhaki: 'bdb76b',
  darkmagenta: '8b008b', darkolivegreen: '556b2f', darkorange: 'ff8c00',
  darkorchid: '9932cc', darkred: '8b0000', darksalmon: 'e9967a',
  darkseagreen: '8fbc8f', darkslateblue: '483d8b', darkslategray: '2f4f4f',
  darkslategrey: '2f4f4f', darkturquoise: '00ced1', darkviolet: '9400d3',
  deeppink: 'ff1493', deepskyblue: '00bfff', dimgray: '696969', dimgrey: '696969',
  dodgerblue: '1e90ff', firebrick: 'b22222', floralwhite: 'fffaf0',
  forestgreen: '228b22', fuchsia: 'ff00ff', gainsboro: 'dcdcdc',
  ghostwhite: 'f8f8ff', gold: 'ffd700', goldenrod: 'daa520', gray: '808080',
  green: '008000', greenyellow: 'adff2f', grey: '808080', honeydew: 'f0fff0',
  hotpink: 'ff69b4', indianred: 'cd5c5c', indigo: '4b0082', ivory: 'fffff0',
  khaki: 'f0e68c', lavender: 'e6e6fa', lavenderblush: 'fff0f5',
  lawngreen: '7cfc00', lemonchiffon: 'fffacd', lightblue: 'add8e6',
  lightcoral: 'f08080', lightcyan: 'e0ffff', lightgoldenrodyellow: 'fafad2',
  lightgray: 'd3d3d3', lightgreen: '90ee90', lightgrey: 'd3d3d3',
  lightpink: 'ffb6c1', lightsalmon: 'ffa07a', lightseagreen: '20b2aa',
  lightskyblue: '87cefa', lightslategray: '778899', lightslategrey: '778899',
  lightsteelblue: 'b0c4de', lightyellow: 'ffffe0', lime: '00ff00',
  limegreen: '32cd32', linen: 'faf0e6', magenta: 'ff00ff', maroon: '800000',
  mediumaquamarine: '66cdaa', mediumblue: '0000cd', mediumorchid: 'ba55d3',
  mediumpurple: '9370db', mediumseagreen: '3cb371', mediumslateblue: '7b68ee',
  mediumspringgreen: '00fa9a', mediumturquoise: '48d1cc',
  mediumvioletred: 'c71585', midnightblue: '191970', mintcream: 'f5fffa',
  mistyrose: 'ffe4e1', moccasin: 'ffe4b5', navajowhite: 'ffdead',
  navy: '000080', oldlace: 'fdf5e6', olive: '808000', olivedrab: '6b8e23',
  orange: 'ffa500', orangered: 'ff4500', orchid: 'da70d6',
  palegoldenrod: 'eee8aa', palegreen: '98fb98', paleturquoise: 'afeeee',
  palevioletred: 'db7093', papayawhip: 'ffefd5', peachpuff: 'ffdab9',
  peru: 'cd853f', pink: 'ffc0cb', plum: 'dda0dd', powderblue: 'b0e0e6',
  purple: '800080', rebeccapurple: '663399', red: 'ff0000',
  rosybrown: 'bc8f8f', royalblue: '4169e1', saddlebrown: '8b4513',
  salmon: 'fa8072', sandybrown: 'f4a460', seagreen: '2e8b57',
  seashell: 'fff5ee', sienna: 'a0522d', silver: 'c0c0c0', skyblue: '87ceeb',
  slateblue: '6a5acd', slategray: '708090', slategrey: '708090',
  snow: 'fffafa', springgreen: '00ff7f', steelblue: '4682b4', tan: 'd2b48c',
  teal: '008080', thistle: 'd8bfd8', tomato: 'ff6347', turquoise: '40e0d0',
  violet: 'ee82ee', wheat: 'f5deb3', white: 'ffffff', whitesmoke: 'f5f5f5',
  yellow: 'ffff00', yellowgreen: '9acd32'
};

function colorHexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

function parseHexColor(text: string): ColorValue | null {
  var body = text.slice(1);
  var length = body.length;
  if (length !== 3 && length !== 4 && length !== 6 && length !== 8) return null;
  for (var i = 0; i < length; i++) {
    if (colorHexDigit(body.charCodeAt(i)) < 0) return null;
  }
  if (length <= 4) {
    var r = colorHexDigit(body.charCodeAt(0)) * 17;
    var g = colorHexDigit(body.charCodeAt(1)) * 17;
    var b = colorHexDigit(body.charCodeAt(2)) * 17;
    var a = length === 4 ? colorHexDigit(body.charCodeAt(3)) * 17 / 255 : 1;
    return { r: r, g: g, b: b, a: a };
  }
  var red = colorHexDigit(body.charCodeAt(0)) * 16 + colorHexDigit(body.charCodeAt(1));
  var green = colorHexDigit(body.charCodeAt(2)) * 16 + colorHexDigit(body.charCodeAt(3));
  var blue = colorHexDigit(body.charCodeAt(4)) * 16 + colorHexDigit(body.charCodeAt(5));
  var alpha = length === 8
    ? (colorHexDigit(body.charCodeAt(6)) * 16 + colorHexDigit(body.charCodeAt(7))) / 255
    : 1;
  return { r: red, g: green, b: blue, a: alpha };
}

var NUMBER_TOKEN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;

function parseNumberToken(token: string): number | null {
  if (!NUMBER_TOKEN.test(token)) return null;
  return Number(token);
}

function parsePercentToken(token: string): number | null {
  if (token.length < 2 || token.charAt(token.length - 1) !== '%') return null;
  return parseNumberToken(token.slice(0, -1));
}

// Reads a component in 0..255: a percentage or a plain number. `none` is 0.
function parseColorComponent(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100 * 255;
  return parseNumberToken(token);
}

// Reads an alpha in 0..1: a percentage or a plain number. `none` is 0.
function parseAlphaComponent(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100;
  return parseNumberToken(token);
}

function parseAngleToken(token: string): number | null {
  if (token === 'none') return 0;
  var unit = '';
  if (token.slice(-3) === 'deg') unit = 'deg';
  else if (token.slice(-4) === 'grad') unit = 'grad';
  else if (token.slice(-3) === 'rad') unit = 'rad';
  else if (token.slice(-4) === 'turn') unit = 'turn';
  var number = unit === '' ? parseNumberToken(token) : parseNumberToken(token.slice(0, -unit.length));
  if (number === null) return null;
  if (unit === 'deg') return number;
  if (unit === 'grad') return number * 0.9;
  if (unit === 'rad') return number * 180 / Math.PI;
  if (unit === 'turn') return number * 360;
  return number;
}

// Splits the inside of a function into its components and its alpha part.
// `legacy` is true when a comma separates the arguments.
interface ColorArguments { parts: string[]; alpha: string | null; legacy: boolean; }
function splitColorArguments(inner: string): ColorArguments | null {
  var text = inner.trim();
  if (text === '') return null;
  if (text.indexOf(',') >= 0) {
    if (text.indexOf('/') >= 0) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var parts: string[] = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i]!.trim();
      if (piece === '' || /\s/.test(piece)) return null;
      parts.push(piece);
    }
    return { parts: parts.slice(0, 3), alpha: parts.length === 4 ? parts[3]! : null, legacy: true };
  }
  var slash = text.indexOf('/');
  if (slash >= 0) {
    if (text.indexOf('/', slash + 1) >= 0) return null;
    var alpha = text.slice(slash + 1).trim();
    var front = text.slice(0, slash).trim();
    if (alpha === '' || /\s/.test(alpha)) return null;
    var tokens = front.split(/\s+/);
    if (tokens.length !== 3) return null;
    return { parts: tokens, alpha: alpha, legacy: false };
  }
  var spaced = text.split(/\s+/);
  if (spaced.length !== 3) return null;
  return { parts: spaced, alpha: null, legacy: false };
}

function parseRgbColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var red = parseColorComponent(args.parts[0]!);
  var green = parseColorComponent(args.parts[1]!);
  var blue = parseColorComponent(args.parts[2]!);
  if (red === null || green === null || blue === null) return null;
  if (args.legacy) {
    var percentCount = 0;
    for (var i = 0; i < 3; i++) {
      var token = args.parts[i]!;
      if (token !== 'none' && token.charAt(token.length - 1) === '%') percentCount++;
      else if (parseNumberToken(token) === null) return null;
    }
    if (percentCount !== 0 && percentCount !== 3) return null;
  }
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  return {
    r: Math.min(255, Math.max(0, red)),
    g: Math.min(255, Math.max(0, green)),
    b: Math.min(255, Math.max(0, blue)),
    a: Math.min(1, Math.max(0, alpha as number))
  };
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
  var h = ((hue % 360) + 360) % 360;
  var s = Math.min(1, Math.max(0, saturation));
  var l = Math.min(1, Math.max(0, lightness));
  var c = (1 - Math.abs(2 * l - 1)) * s;
  var hp = h / 60;
  var x = c * (1 - Math.abs(hp % 2 - 1));
  var r = 0, g = 0, b = 0;
  if (hp < 1) { r = c; g = x; }
  else if (hp < 2) { r = x; g = c; }
  else if (hp < 3) { g = c; b = x; }
  else if (hp < 4) { g = x; b = c; }
  else if (hp < 5) { r = x; b = c; }
  else { r = c; b = x; }
  var m = l - c / 2;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

function parseHslColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]!);
  if (hue === null) return null;
  var saturation = args.parts[1]! === 'none' ? 0 : parsePercentToken(args.parts[1]!);
  var lightness = args.parts[2]! === 'none' ? 0 : parsePercentToken(args.parts[2]!);
  if (saturation === null || lightness === null) return null;
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var rgb = hslToRgb(isFinite(hue) ? hue : 0, saturation / 100, lightness / 100);
  return {
    r: Math.min(255, Math.max(0, rgb.r)),
    g: Math.min(255, Math.max(0, rgb.g)),
    b: Math.min(255, Math.max(0, rgb.b)),
    a: Math.min(1, Math.max(0, alpha as number))
  };
}

function parseHwbColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]!);
  if (hue === null) return null;
  var whiteness = args.parts[1]! === 'none' ? 0 : parsePercentToken(args.parts[1]!);
  var blackness = args.parts[2]! === 'none' ? 0 : parsePercentToken(args.parts[2]!);
  if (whiteness === null || blackness === null) return null;
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var w = whiteness / 100;
  var bl = blackness / 100;
  if (w + bl >= 1) {
    var grey = w / (w + bl) * 255;
    return { r: grey, g: grey, b: grey, a: Math.min(1, Math.max(0, alpha as number)) };
  }
  var rgb = hslToRgb(hue, 1, 0.5);
  var factor = 1 - w - bl;
  return {
    r: Math.min(255, (rgb.r / 255 * factor + w) * 255),
    g: Math.min(255, (rgb.g / 255 * factor + w) * 255),
    b: Math.min(255, (rgb.b / 255 * factor + w) * 255),
    a: Math.min(1, Math.max(0, alpha as number))
  };
}

// Splits text at commas that are not inside parentheses.
function splitTopLevelCommas(text: string): string[] {
  var parts: string[] = [];
  var depth = 0;
  var start = 0;
  for (var index = 0; index < text.length; index++) {
    var character = text.charAt(index);
    if (character === '(') depth++;
    else if (character === ')') { if (depth > 0) depth--; }
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Splits text at spaces that are not inside parentheses.
function splitTopLevelWords(text: string): string[] {
  var words: string[] = [];
  var depth = 0;
  var token = '';
  for (var index = 0; index < text.length; index++) {
    var character = text.charAt(index);
    if (character === '(') { depth++; token += character; }
    else if (character === ')') { if (depth > 0) depth--; token += character; }
    else if (character === ' ' || character === '\t' || character === '\n' ||
        character === '\r' || character === '\f') {
      if (depth === 0) {
        if (token !== '') { words.push(token); token = ''; }
      } else {
        token += character;
      }
    } else {
      token += character;
    }
  }
  if (token !== '') words.push(token);
  return words;
}

function clampUnit(value: number): number {
  if (!(value > 0)) return 0;
  if (value > 1) return 1;
  return value;
}

// An sRGB color in the CSS color() form: channels 0..1, alpha 0..1.
function makeSrgbColor(red: number, green: number, blue: number, alpha?: number): ColorValue {
  var r = clampUnit(red), g = clampUnit(green), b = clampUnit(blue);
  var a = clampUnit(alpha === undefined ? 1 : alpha);
  return {
    r: r * 255, g: g * 255, b: b * 255, a: a,
    srgb: { r: r, g: g, b: b }
  };
}

function srgbChannelValue(token: string): number | null {
  if (token === 'none') return 0;
  var percent = token.charAt(token.length - 1) === '%';
  var number = Number(percent ? token.slice(0, -1) : token);
  if (!isFinite(number)) return null;
  return percent ? number / 100 : number;
}

function parseColorSpaceColor(inner: string): ColorValue | null {
  var words = splitTopLevelWords(inner.trim().toLowerCase());
  if (words.length < 4 || words[0]! !== 'srgb') return null;
  var red = srgbChannelValue(words[1]!);
  var green = srgbChannelValue(words[2]!);
  var blue = srgbChannelValue(words[3]!);
  if (red === null || green === null || blue === null) return null;
  var alpha = 1;
  if (words.length >= 6 && words[4]! === '/') {
    var slashAlpha = srgbChannelValue(words[5]!);
    if (slashAlpha === null) return null;
    alpha = slashAlpha;
  } else if (words.length !== 4) {
    return null;
  }
  return makeSrgbColor(red, green, blue, alpha);
}

// Parses a CSS color string. Returns a color object, { current: true },
// or null when the text is not a color this module supports.
function parseColor(text: unknown): ColorValue | null {
  if (typeof text !== 'string') return null;
  var body = text.trim().toLowerCase();
  if (body === '') return null;
  if (body === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (body === 'currentcolor') return { current: true } as unknown as ColorValue;
  if (body.charAt(0) === '#') return parseHexColor(body);
  var open = body.indexOf('(');
  if (open > 0 && body.indexOf(')', open) < 0) body += ')';
  if (open > 0 && body.charAt(body.length - 1) === ')') {
    var name = body.slice(0, open).trim();
    var inner = body.slice(open + 1, -1);
    if (name === 'rgb' || name === 'rgba') return parseRgbColor(inner);
    if (name === 'hsl' || name === 'hsla') return parseHslColor(inner);
    if (name === 'hwb') return parseHwbColor(inner);
    if (name === 'color') return parseColorSpaceColor(inner);
    return null;
  }
  var hex = (NAMED_COLORS as Record<string, string | undefined>)[body]!;
  if (typeof hex === 'string') return parseHexColor('#' + hex);
  var system = (SYSTEM_COLORS as Record<string, number[] | undefined>)[body]!;
  if (system !== undefined) return { r: system[0]!, g: system[1]!, b: system[2]!, a: 1 };
  return null;
}

var SYSTEM_COLORS = {
  canvas: [255, 255, 255], canvastext: [0, 0, 0], linktext: [0, 0, 238],
  visitedtext: [85, 26, 139], activetext: [255, 0, 0], buttonface: [239, 239, 239],
  buttontext: [0, 0, 0], buttonborder: [118, 118, 118], field: [255, 255, 255],
  fieldtext: [0, 0, 0], highlight: [0, 120, 215], highlighttext: [255, 255, 255],
  mark: [255, 255, 0], marktext: [0, 0, 0], graytext: [109, 109, 109],
  accentcolor: [0, 120, 215], accentcolortext: [255, 255, 255],
  activeborder: [180, 180, 180], activecaption: [153, 180, 209], appworkspace: [171, 171, 171],
  background: [99, 99, 206], buttonhighlight: [255, 255, 255], buttonshadow: [160, 160, 160],
  captiontext: [0, 0, 0], inactiveborder: [244, 247, 252], inactivecaption: [191, 205, 219],
  inactivecaptiontext: [0, 0, 0], infobackground: [255, 255, 225], infotext: [0, 0, 0],
  menu: [240, 240, 240], menutext: [0, 0, 0], scrollbar: [200, 200, 200],
  threeddarkshadow: [105, 105, 105], threedface: [192, 192, 192],
  threedhighlight: [255, 255, 255], threedlightshadow: [227, 227, 227],
  threedshadow: [160, 160, 160], window: [255, 255, 255], windowframe: [100, 100, 100],
  windowtext: [0, 0, 0]
};

function roundByte(value: number): number {
  if (!(value > 0)) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function colorHexByte(value: number): string {
  var text = roundByte(value).toString(16);
  return text.length === 1 ? '0' + text : text;
}

function numberText(value: number): string {
  var rounded = Math.round(value * 1000000) / 1000000;
  if (rounded === 0) rounded = 0;
  return String(rounded);
}

function serializeColor(color: ColorValue): string {
  if (color.srgb !== undefined) {
    var text = 'color(srgb ' + numberText(color.srgb.r) + ' ' + numberText(color.srgb.g) +
      ' ' + numberText(color.srgb.b);
    if (color.a < 1) text += ' / ' + numberText(color.a);
    return text + ')';
  }
  if (color.a >= 1) {
    return '#' + colorHexByte(color.r) + colorHexByte(color.g) + colorHexByte(color.b);
  }
  return 'rgba(' + roundByte(color.r) + ', ' + roundByte(color.g) + ', ' +
    roundByte(color.b) + ', ' + String(color.a) + ')';
}

// Resolves `currentcolor` against the element that owns the canvas.
function resolveCurrentColor(element: unknown): ColorValue {
  // An element outside the document has no parent to take the color from.
  if (element !== undefined && element !== null && (element as Element).isConnected === false) {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  try {
    if (typeof getComputedStyle === 'function' && element !== undefined && element !== null) {
      var computed = getComputedStyle(element as Element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = computed.getPropertyValue('color');
        var color = parseColor(text);
        if (color !== null && !(color as { current?: boolean }).current) return color;
      }
    }
  } catch (error) {
    // A style engine that throws for this element gives the initial color.
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

function colorChannels(color: ColorValue): { r: number; g: number; b: number; a: number } {
  if (color.srgb !== undefined) {
    return {
      r: color.srgb.r, g: color.srgb.g, b: color.srgb.b,
      a: color.a === undefined ? 1 : color.a
    };
  }
  return {
    r: clampUnit(color.r / 255), g: clampUnit(color.g / 255), b: clampUnit(color.b / 255),
    a: color.a === undefined ? 1 : color.a
  };
}

function parseLightDark(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open < 0 || close !== text.length - 1) return null;
  var parts = splitTopLevelCommas(text.slice(open + 1, close));
  if (parts.length !== 2) return null;
  var scheme = 'light';
  if (element !== null && element !== undefined) {
    try {
      if (typeof getComputedStyle === 'function') {
        var computed = getComputedStyle(element as Element, null);
        if (computed && typeof computed.getPropertyValue === 'function') {
          var found = String(computed.getPropertyValue('color-scheme') || '').trim().toLowerCase();
          if (found !== '' && found !== 'normal') {
            scheme = found.split(/\s+/)[0]! === 'dark' ? 'dark' : 'light';
          }
        }
      }
    } catch (error) {
      scheme = 'light';
    }
  }
  var light = parseElementColor(parts[0]!.trim(), element);
  var dark = parseElementColor(parts[1]!.trim(), element);
  if (light === null || dark === null) return null;
  return scheme === 'dark' ? dark : light;
}

function parseMixComponent(part: string, element: unknown) {
  var words = splitTopLevelWords(part.trim());
  if (words.length === 0) return null;
  var percent = null;
  if (words.length > 1) {
    var last = words[words.length - 1]!;
    if (last.charAt(last.length - 1) === '%') {
      var number = Number(last.slice(0, -1));
      if (!isFinite(number) || number < 0 || number > 100) return null;
      percent = number;
      words.pop();
    }
  }
  var color = parseElementColor(words.join(' '), element);
  if (color === null) return null;
  return { color: colorChannels(color), percent: percent };
}

function parseColorMix(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open < 0 || close !== text.length - 1) return null;
  var args = splitTopLevelCommas(text.slice(open + 1, close));
  if (args.length !== 3) return null;
  var space = args[0]!.trim().toLowerCase().replace(/\s+/g, ' ');
  if (space !== 'in srgb') return null;
  var first = parseMixComponent(args[1]!, element);
  var second = parseMixComponent(args[2]!, element);
  if (first === null || second === null) return null;
  var p1 = first.percent, p2 = second.percent;
  if (p1 === null && p2 === null) { p1 = 50; p2 = 50; }
  else if (p1 === null) p1 = 100 - (p2 as number);
  else if (p2 === null) p2 = 100 - p1;
  var sum = (p1 as number) + (p2 as number);
  if (sum <= 0) return null;
  var w1 = (p1 as number) / sum, w2 = (p2 as number) / sum;
  var c1 = first.color, c2 = second.color;
  var alpha = c1.a * w1 + c2.a * w2;
  var red = 0, green = 0, blue = 0;
  if (alpha > 0) {
    red = (c1.r * c1.a * w1 + c2.r * c2.a * w2) / alpha;
    green = (c1.g * c1.a * w1 + c2.g * c2.a * w2) / alpha;
    blue = (c1.b * c1.a * w1 + c2.b * c2.a * w2) / alpha;
  }
  return makeSrgbColor(red, green, blue, alpha);
}

function parseRelativeChannel(token: string, channels: { r: number; g: number; b: number; a: number }): number | null {
  var lower = token.toLowerCase();
  if (lower === 'r') return channels.r;
  if (lower === 'g') return channels.g;
  if (lower === 'b') return channels.b;
  if (lower === 'alpha') return channels.a;
  if (token === '/') return null;
  var value = srgbChannelValue(token);
  return value === null ? null : value;
}

function parseRelativeColor(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open <= 0 || close !== text.length - 1) return null;
  var name = text.slice(0, open).trim().toLowerCase();
  if (name !== 'rgb' && name !== 'color') return null;
  var words = splitTopLevelWords(text.slice(open + 1, close));
  if (words.length < 2 || words[0]!.toLowerCase() !== 'from') return null;
  var origin = parseElementColor(words[1]!, element);
  if (origin === null) return null;
  var channels = colorChannels(origin);
  var rest: string[];
  if (name === 'rgb') {
    rest = words.slice(2);
  } else {
    if (words.length < 3 || words[2]!.toLowerCase() !== 'srgb') return null;
    rest = words.slice(3);
  }
  if (rest.length < 3) return null;
  var red = parseRelativeChannel(rest[0]!, channels);
  var green = parseRelativeChannel(rest[1]!, channels);
  var blue = parseRelativeChannel(rest[2]!, channels);
  if (red === null || green === null || blue === null) return null;
  var alpha: number | null = channels.a;
  if (rest.length > 3) {
    if (rest[3]! !== '/' || rest.length < 5) return null;
    alpha = parseRelativeChannel(rest[4]!, channels);
    if (alpha === null) return null;
  }
  return makeSrgbColor(red, green, blue, alpha as number);
}

// Parses a color string against an element. Returns null when invalid.
function parseElementColor(text: unknown, element: unknown): ColorValue | null {
  if (typeof text !== 'string') return null;
  var trimmed = text.trim();
  if (/^light-dark\s*\(/i.test(trimmed)) return parseLightDark(trimmed, element);
  if (/^color-mix\s*\(/i.test(trimmed)) return parseColorMix(trimmed, element);
  if (/^(?:rgb|color)\s*\(\s*from\b/i.test(trimmed)) return parseRelativeColor(trimmed, element);
  var color = parseColor(trimmed);
  if (color === null) return null;
  if ((color as { current?: boolean }).current) return resolveCurrentColor(element);
  return color;
}
