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

function colorHexDigit(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

function parseHexColor(text) {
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

function parseNumberToken(token) {
  if (!NUMBER_TOKEN.test(token)) return null;
  return Number(token);
}

function parsePercentToken(token) {
  if (token.length < 2 || token.charAt(token.length - 1) !== '%') return null;
  return parseNumberToken(token.slice(0, -1));
}

// Reads a component in 0..255: a percentage or a plain number. `none` is 0.
function parseColorComponent(token) {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100 * 255;
  return parseNumberToken(token);
}

// Reads an alpha in 0..1: a percentage or a plain number. `none` is 0.
function parseAlphaComponent(token) {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100;
  return parseNumberToken(token);
}

function parseAngleToken(token) {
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
function splitColorArguments(inner) {
  var text = inner.trim();
  if (text === '') return null;
  if (text.indexOf(',') >= 0) {
    if (text.indexOf('/') >= 0) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var parts = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i].trim();
      if (piece === '' || /\s/.test(piece)) return null;
      parts.push(piece);
    }
    return { parts: parts.slice(0, 3), alpha: parts.length === 4 ? parts[3] : null, legacy: true };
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

function parseRgbColor(inner) {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var red = parseColorComponent(args.parts[0]);
  var green = parseColorComponent(args.parts[1]);
  var blue = parseColorComponent(args.parts[2]);
  if (red === null || green === null || blue === null) return null;
  if (args.legacy) {
    var percentCount = 0;
    for (var i = 0; i < 3; i++) {
      var token = args.parts[i];
      if (token !== 'none' && token.charAt(token.length - 1) === '%') percentCount++;
      else if (parseNumberToken(token) === null) return null;
    }
    if (percentCount !== 0 && percentCount !== 3) return null;
  }
  var alpha = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  return {
    r: Math.min(255, Math.max(0, red)),
    g: Math.min(255, Math.max(0, green)),
    b: Math.min(255, Math.max(0, blue)),
    a: Math.min(1, Math.max(0, alpha))
  };
}

function hslToRgb(hue, saturation, lightness) {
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

function parseHslColor(inner) {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]);
  if (hue === null) return null;
  var saturation = args.parts[1] === 'none' ? 0 : parsePercentToken(args.parts[1]);
  var lightness = args.parts[2] === 'none' ? 0 : parsePercentToken(args.parts[2]);
  if (saturation === null || lightness === null) return null;
  var alpha = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var rgb = hslToRgb(isFinite(hue) ? hue : 0, saturation / 100, lightness / 100);
  return {
    r: Math.min(255, Math.max(0, rgb.r)),
    g: Math.min(255, Math.max(0, rgb.g)),
    b: Math.min(255, Math.max(0, rgb.b)),
    a: Math.min(1, Math.max(0, alpha))
  };
}

function parseHwbColor(inner) {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]);
  if (hue === null) return null;
  var whiteness = args.parts[1] === 'none' ? 0 : parsePercentToken(args.parts[1]);
  var blackness = args.parts[2] === 'none' ? 0 : parsePercentToken(args.parts[2]);
  if (whiteness === null || blackness === null) return null;
  var alpha = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var w = whiteness / 100;
  var bl = blackness / 100;
  if (w + bl >= 1) {
    var grey = w / (w + bl) * 255;
    return { r: grey, g: grey, b: grey, a: Math.min(1, Math.max(0, alpha)) };
  }
  var rgb = hslToRgb(hue, 1, 0.5);
  var factor = 1 - w - bl;
  return {
    r: Math.min(255, (rgb.r / 255 * factor + w) * 255),
    g: Math.min(255, (rgb.g / 255 * factor + w) * 255),
    b: Math.min(255, (rgb.b / 255 * factor + w) * 255),
    a: Math.min(1, Math.max(0, alpha))
  };
}

// Parses a CSS color string. Returns a color object, { current: true },
// or null when the text is not a color this module supports.
function parseColor(text) {
  if (typeof text !== 'string') return null;
  var body = text.trim().toLowerCase();
  if (body === '') return null;
  if (body === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (body === 'currentcolor') return { current: true };
  if (body.charAt(0) === '#') return parseHexColor(body);
  var open = body.indexOf('(');
  if (open > 0 && body.indexOf(')', open) < 0) body += ')';
  if (open > 0 && body.charAt(body.length - 1) === ')') {
    var name = body.slice(0, open).trim();
    var inner = body.slice(open + 1, -1);
    if (name === 'rgb' || name === 'rgba') return parseRgbColor(inner);
    if (name === 'hsl' || name === 'hsla') return parseHslColor(inner);
    if (name === 'hwb') return parseHwbColor(inner);
    return null;
  }
  var hex = NAMED_COLORS[body];
  if (typeof hex === 'string') return parseHexColor('#' + hex);
  var system = SYSTEM_COLORS[body];
  if (system !== undefined) return { r: system[0], g: system[1], b: system[2], a: 1 };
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

function roundByte(value) {
  if (!(value > 0)) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function colorHexByte(value) {
  var text = roundByte(value).toString(16);
  return text.length === 1 ? '0' + text : text;
}

function serializeColor(color) {
  if (color.a >= 1) {
    return '#' + colorHexByte(color.r) + colorHexByte(color.g) + colorHexByte(color.b);
  }
  return 'rgba(' + roundByte(color.r) + ', ' + roundByte(color.g) + ', ' +
    roundByte(color.b) + ', ' + String(color.a) + ')';
}

// Resolves `currentcolor` against the element that owns the canvas.
function resolveCurrentColor(element) {
  // An element outside the document has no parent to take the color from.
  if (element !== undefined && element !== null && element.isConnected === false) {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  try {
    if (typeof getComputedStyle === 'function' && element !== undefined && element !== null) {
      var computed = getComputedStyle(element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = computed.getPropertyValue('color');
        var color = parseColor(text);
        if (color !== null && !color.current) return color;
      }
    }
  } catch (error) {
    // A style engine that throws for this element gives the initial color.
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

// Parses a color string against an element. Returns null when invalid.
function parseElementColor(text, element) {
  var color = parseColor(text);
  if (color === null) return null;
  if (color.current) return resolveCurrentColor(element);
  return color;
}
