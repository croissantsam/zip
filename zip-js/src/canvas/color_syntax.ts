// The CSS color syntax that the input color state and the computed style use.
//
// A parsed color is { space: 'srgb' | 'display-p3', r, g, b, a } with the
// channels of its space. The values stay unbounded for `color(display-p3 ...)`
// until a conversion or a serialization clamps them.

var ZIP_SRGB_TO_XYZ = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607]
];
var ZIP_XYZ_TO_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786]
];
var ZIP_P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0.0, 0.04511338185890264, 1.043944368900976]
];
var ZIP_XYZ_TO_P3 = [
  [2.493496911941425, -0.9313836179191239, -0.40271078445071684],
  [-0.8294889695615747, 1.7646640603183463, 0.023624685841943577],
  [0.03584583024378447, -0.07617238926804182, 0.9568845240076872]
];

interface ZipColor { space?: string; r: number; g: number; b: number; a: number; }

function zipMulMatrix(matrix: number[][], vector: number[]): number[] {
  return [
    matrix[0]![0]! * vector[0]! + matrix[0]![1]! * vector[1]! + matrix[0]![2]! * vector[2]!,
    matrix[1]![0]! * vector[0]! + matrix[1]![1]! * vector[1]! + matrix[1]![2]! * vector[2]!,
    matrix[2]![0]! * vector[0]! + matrix[2]![1]! * vector[1]! + matrix[2]![2]! * vector[2]!
  ];
}

function zipLinearize(channel: number): number {
  var sign = channel < 0 ? -1 : 1;
  var magnitude = Math.abs(channel);
  if (magnitude <= 0.04045) return channel / 12.92;
  return sign * Math.pow((magnitude + 0.055) / 1.055, 2.4);
}

function zipDelinearize(channel: number): number {
  if (channel <= 0.0031308) return 12.92 * channel;
  return 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

// Converts a parsed color to `srgb` or `display-p3`.
function zipColorInSpace(color: ZipColor, space: string): ZipColor {
  var source = color.space === 'display-p3' ? 'display-p3' : 'srgb';
  var alpha = color.a === undefined ? 1 : color.a;
  if (source === space) {
    return { r: color.r, g: color.g, b: color.b, a: alpha };
  }
  var linear = [zipLinearize(color.r), zipLinearize(color.g), zipLinearize(color.b)];
  if (source === 'srgb') {
    var xyz = zipMulMatrix(ZIP_SRGB_TO_XYZ, linear);
    var wide = zipMulMatrix(ZIP_XYZ_TO_P3, xyz);
    return {
      r: zipClampChannel(zipDelinearize(wide[0]!), 0, 1),
      g: zipClampChannel(zipDelinearize(wide[1]!), 0, 1),
      b: zipClampChannel(zipDelinearize(wide[2]!), 0, 1), a: alpha
    };
  }
  var xyzWide = zipMulMatrix(ZIP_P3_TO_XYZ, linear);
  var narrow = zipMulMatrix(ZIP_XYZ_TO_SRGB, xyzWide);
  return {
    r: zipDelinearize(narrow[0]!), g: zipDelinearize(narrow[1]!),
    b: zipDelinearize(narrow[2]!), a: alpha
  };
}

function zipAmountText(value: unknown): string {
  if (typeof value !== 'number' || !isFinite(value)) return '0';
  var rounded = Math.round(value * 1000000) / 1000000;
  if (rounded === 0) rounded = 0;
  return String(rounded);
}

function zipQuantizedAlpha(alpha: number): number {
  if (typeof alpha !== 'number' || !isFinite(alpha)) alpha = 0;
  if (alpha < 0) alpha = 0;
  if (alpha > 1) alpha = 1;
  return Math.round(alpha * 255) / 255;
}

function zipByteText(unit: number): string {
  var byte = Math.round(clampUnit(unit) * 255);
  if (byte < 0) byte = 0;
  if (byte > 255) byte = 255;
  var text = byte.toString(16);
  return text.length === 1 ? '0' + text : text;
}

// Formats a parsed color for an input value or a computed style.
//
// `space` is `limited-srgb` or `display-p3`. Without `withAlpha` the alpha
// channel is dropped, and a `limited-srgb` value becomes a simple color.
// `forceColor` keeps the `color()` notation even without alpha.
function zipFormatColor(color: ZipColor | null | undefined, space: string, withAlpha: boolean, forceColor: boolean): string {
  var alpha = color !== null && color !== undefined && typeof color.a === 'number'
    ? color.a : 1;
  if (!isFinite(alpha)) alpha = 0;
  if (alpha < 0) alpha = 0;
  if (alpha > 1) alpha = 1;
  if (!withAlpha) alpha = 1;
  var target = space === 'display-p3' ? 'display-p3' : 'srgb';
  var converted = color !== null && color !== undefined
    ? zipColorInSpace(color, target)
    : { r: 0, g: 0, b: 0, a: 1 };
  if (target === 'srgb' && !forceColor && !withAlpha) {
    return '#' + zipByteText(converted.r) + zipByteText(converted.g) +
      zipByteText(converted.b);
  }
  if (target === 'srgb') {
    converted.r = clampUnit(converted.r);
    converted.g = clampUnit(converted.g);
    converted.b = clampUnit(converted.b);
  }
  var text = 'color(' + target + ' ' + zipAmountText(converted.r) + ' ' +
    zipAmountText(converted.g) + ' ' + zipAmountText(converted.b);
  if (alpha < 1) text += ' / ' + zipAmountText(zipQuantizedAlpha(alpha));
  return text + ')';
}

function zipTrimCss(text: unknown): string {
  return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

function zipSlashSpaced(text: unknown): string {
  return String(text).replace(/\//g, ' / ');
}

function zipHexUnits(
  body: string
): { r: number; g: number; b: number; a: number; space?: string } | null {
  var length = body.length;
  if (length !== 3 && length !== 4 && length !== 6 && length !== 8) return null;
  for (var index = 0; index < length; index++) {
    if (colorHexDigit(body.charCodeAt(index)) < 0) return null;
  }
  if (length <= 4) {
    return {
      r: colorHexDigit(body.charCodeAt(0)) * 17 / 255,
      g: colorHexDigit(body.charCodeAt(1)) * 17 / 255,
      b: colorHexDigit(body.charCodeAt(2)) * 17 / 255,
      a: length === 4 ? colorHexDigit(body.charCodeAt(3)) * 17 / 255 : 1
    };
  }
  return {
    r: (colorHexDigit(body.charCodeAt(0)) * 16 + colorHexDigit(body.charCodeAt(1))) / 255,
    g: (colorHexDigit(body.charCodeAt(2)) * 16 + colorHexDigit(body.charCodeAt(3))) / 255,
    b: (colorHexDigit(body.charCodeAt(4)) * 16 + colorHexDigit(body.charCodeAt(5))) / 255,
    a: length === 8
      ? (colorHexDigit(body.charCodeAt(6)) * 16 + colorHexDigit(body.charCodeAt(7))) / 255
      : 1
  };
}

function zipClampChannel(value: number, low: number, high: number): number {
  if (!(value > low)) return low;
  if (value > high) return high;
  return value;
}

function zipRgbTokenValue(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100 * 255;
  return parseNumberToken(token);
}

function zipPercentAmount(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent;
  return parseNumberToken(token);
}

function zipColorChannelToken(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100;
  return parseNumberToken(token);
}

function zipAbsoluteAlpha(token: string | null | undefined): number | null {
  if (token === null || token === undefined) return 1;
  var value = parseAlphaComponent(token);
  if (value === null || value !== value) return null;
  return zipClampChannel(value, 0, 1);
}

// Splits a list of words at a single `/` and returns the channels and alpha.
function zipSplitColorSlash(words: string[]): { channels: string[]; alpha: string | null } | null {
  var slash = -1;
  for (var index = 0; index < words.length; index++) {
    if (words[index]! === '/') {
      if (slash >= 0) return null;
      slash = index;
    }
  }
  if (slash < 0) return { channels: words, alpha: null };
  var alpha = words.slice(slash + 1);
  if (alpha.length !== 1) return null;
  return { channels: words.slice(0, slash), alpha: alpha[0]! };
}

function zipRelativeAlphaToken(token: string, baseAlpha: number): number | null {
  var lower = String(token).toLowerCase();
  if (lower === 'alpha') return baseAlpha;
  return parseAlphaComponent(lower);
}

function zipRelativeChannelToken(token: string, channels: { r: number; g: number; b: number; a: number }): number | null {
  var lower = String(token).toLowerCase();
  if (lower === 'r') return channels.r;
  if (lower === 'g') return channels.g;
  if (lower === 'b') return channels.b;
  if (lower === 'alpha') return channels.a;
  return zipColorChannelToken(lower);
}

function zipParseColorFunction(inner: string, element: unknown): ZipColor | null {
  var words = splitTopLevelWords(zipSlashSpaced(zipTrimCss(inner)));
  if (words.length >= 2 && words[0]!.toLowerCase() === 'from') {
    var origin = zipParseColorValue(words[1]!, element);
    if (origin === null) return null;
    if (words.length < 4) return null;
    var spaceName = words[2]!.toLowerCase();
    if (spaceName !== 'srgb' && spaceName !== 'display-p3') return null;
    var split = zipSplitColorSlash(words.slice(3));
    if (split === null || split.channels.length !== 3) return null;
    var converted = zipColorInSpace(origin, spaceName);
    var channels = {
      r: converted.r, g: converted.g, b: converted.b,
      a: origin.a === undefined ? 1 : origin.a
    };
    var r = zipRelativeChannelToken(split.channels[0]!, channels);
    var g = zipRelativeChannelToken(split.channels[1]!, channels);
    var b = zipRelativeChannelToken(split.channels[2]!, channels);
    if (r === null || g === null || b === null) return null;
    var colorAlpha: number | null = channels.a;
    if (split.alpha !== null) {
      colorAlpha = zipRelativeAlphaToken(split.alpha, channels.a);
      if (colorAlpha === null) return null;
    }
    return {
      space: spaceName, r: r, g: g, b: b,
      a: zipClampChannel(colorAlpha as number, 0, 1)
    };
  }
  var spaceName2 = words[0]! === undefined ? '' : words[0]!.toLowerCase();
  if (spaceName2 !== 'srgb' && spaceName2 !== 'display-p3') return null;
  var split2 = zipSplitColorSlash(words.slice(1));
  if (split2 === null || split2.channels.length !== 3) return null;
  var red = zipColorChannelToken(split2.channels[0]!);
  var green = zipColorChannelToken(split2.channels[1]!);
  var blue = zipColorChannelToken(split2.channels[2]!);
  if (red === null || green === null || blue === null) return null;
  var alpha = zipAbsoluteAlpha(split2.alpha);
  if (alpha === null) return null;
  return { space: spaceName2, r: red, g: green, b: blue, a: alpha };
}

function zipParseRelativeRgb(origin: ZipColor, rest: string[]): ZipColor | null {
  var split = zipSplitColorSlash(rest);
  if (split === null || split.channels.length !== 3) return null;
  var srgb = zipColorInSpace(origin, 'srgb');
  var channels = {
    r: srgb.r * 255, g: srgb.g * 255, b: srgb.b * 255,
    a: origin.a === undefined ? 1 : origin.a
  };
  var values: number[] = [];
  for (var index = 0; index < 3; index++) {
    var token = String(split.channels[index]!).toLowerCase();
    if (token === 'r') values.push(channels.r);
    else if (token === 'g') values.push(channels.g);
    else if (token === 'b') values.push(channels.b);
    else {
      var value = zipRgbTokenValue(token);
      if (value === null) return null;
      values.push(value);
    }
  }
  var alpha: number | null = channels.a;
  if (split.alpha !== null) {
    alpha = zipRelativeAlphaToken(split.alpha, channels.a);
    if (alpha === null) return null;
  }
  return {
    space: 'srgb', r: zipClampChannel(values[0]!, 0, 255) / 255,
    g: zipClampChannel(values[1]!, 0, 255) / 255,
    b: zipClampChannel(values[2]!, 0, 255) / 255,
    a: zipClampChannel(alpha as number, 0, 1)
  };
}

function zipParseRgbFunction(inner: string, element: unknown): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '') return null;
  if (text.indexOf(',') >= 0) {
    if (text.indexOf('/') >= 0) return null;
    if (/^from\b/i.test(text)) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var parts: string[] = [];
    var percentCount = 0;
    for (var index = 0; index < pieces.length; index++) {
      var piece = zipTrimCss(pieces[index]!);
      if (piece === '' || /\s/.test(piece)) return null;
      if (piece === 'none') return null;
      if (index < 3) {
        var lower = piece.toLowerCase();
        if (lower.charAt(lower.length - 1) === '%') percentCount++;
        parts.push(piece);
      }
    }
    if (percentCount !== 0 && percentCount !== 3) return null;
    var components: number[] = [];
    for (var channel = 0; channel < 3; channel++) {
      var value = zipRgbTokenValue(parts[channel]!.toLowerCase());
      if (value === null) return null;
      components.push(zipClampChannel(value, 0, 255) / 255);
    }
    var alpha: number | null = 1;
    if (pieces.length === 4) {
      alpha = zipAbsoluteAlpha(zipTrimCss(pieces[3]!).toLowerCase());
      if (alpha === null) return null;
    }
    return {
      space: 'srgb', r: components[0]!, g: components[1]!, b: components[2]!, a: alpha as number
    };
  }
  var words = splitTopLevelWords(zipSlashSpaced(text));
  if (words.length >= 2 && words[0]!.toLowerCase() === 'from') {
    var origin = zipParseColorValue(words[1]!, element);
    if (origin === null) return null;
    return zipParseRelativeRgb(origin, words.slice(2));
  }
  var split = zipSplitColorSlash(words);
  if (split === null || split.channels.length !== 3) return null;
  var values: number[] = [];
  for (var at = 0; at < 3; at++) {
    var parsed = zipRgbTokenValue(String(split.channels[at]!).toLowerCase());
    if (parsed === null) return null;
    values.push(zipClampChannel(parsed, 0, 255) / 255);
  }
  var alpha2 = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
  if (alpha2 === null) return null;
  return { space: 'srgb', r: values[0]!, g: values[1]!, b: values[2]!, a: alpha2 };
}

function zipParseHslFunction(inner: string, element: unknown): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '') return null;
  if (/^from\b/i.test(text)) return null;
  var hueToken: string, saturationToken: string, lightnessToken: string;
  var alphaToken: string | null = null;
  if (text.indexOf(',') >= 0) {
    if (text.indexOf('/') >= 0) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var clean: string[] = [];
    for (var index = 0; index < pieces.length; index++) {
      var piece = zipTrimCss(pieces[index]!);
      if (piece === '' || /\s/.test(piece)) return null;
      clean.push(piece.toLowerCase());
    }
    hueToken = clean[0]!;
    saturationToken = clean[1]!;
    lightnessToken = clean[2]!;
    alphaToken = clean.length === 4 ? clean[3]! : null;
  } else {
    var words = splitTopLevelWords(zipSlashSpaced(text));
    var split = zipSplitColorSlash(words);
    if (split === null || split.channels.length !== 3) return null;
    hueToken = String(split.channels[0]!).toLowerCase();
    saturationToken = String(split.channels[1]!).toLowerCase();
    lightnessToken = String(split.channels[2]!).toLowerCase();
    alphaToken = split.alpha === null ? null : String(split.alpha).toLowerCase();
  }
  var hue = parseAngleToken(hueToken);
  var saturation = zipPercentAmount(saturationToken);
  var lightness = zipPercentAmount(lightnessToken);
  if (hue === null || saturation === null || lightness === null) return null;
  var alpha = zipAbsoluteAlpha(alphaToken);
  if (alpha === null) return null;
  var rgb = hslToRgb(
    isFinite(hue) ? hue : 0,
    zipClampChannel(saturation, 0, 100) / 100,
    zipClampChannel(lightness, 0, 100) / 100);
  return {
    space: 'srgb',
    r: zipClampChannel(rgb.r / 255, 0, 1),
    g: zipClampChannel(rgb.g / 255, 0, 1),
    b: zipClampChannel(rgb.b / 255, 0, 1),
    a: alpha
  };
}

function zipParseHwbFunction(inner: string): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '' || text.indexOf(',') >= 0) return null;
  if (/^from\b/i.test(text)) return null;
  var words = splitTopLevelWords(zipSlashSpaced(text));
  var split = zipSplitColorSlash(words);
  if (split === null || split.channels.length !== 3) return null;
  var hue = parseAngleToken(String(split.channels[0]!).toLowerCase());
  var whiteness = zipPercentAmount(String(split.channels[1]!).toLowerCase());
  var blackness = zipPercentAmount(String(split.channels[2]!).toLowerCase());
  if (hue === null || whiteness === null || blackness === null) return null;
  var alpha = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
  if (alpha === null) return null;
  var white = zipClampChannel(whiteness, 0, 100) / 100;
  var black = zipClampChannel(blackness, 0, 100) / 100;
  var red: number, green: number, blue: number;
  if (white + black >= 1) {
    var grey = white / (white + black);
    red = grey;
    green = grey;
    blue = grey;
  } else {
    var pure = hslToRgb(isFinite(hue) ? hue : 0, 1, 0.5);
    var factor = 1 - white - black;
    red = pure.r / 255 * factor + white;
    green = pure.g / 255 * factor + white;
    blue = pure.b / 255 * factor + white;
  }
  return { space: 'srgb', r: red, g: green, b: blue, a: alpha };
}

function zipParseColorValue(input: unknown, element: unknown): ZipColor | null {
  if (typeof input !== 'string') return null;
  var body = zipTrimCss(input);
  if (body === '') return null;
  var lower = body.toLowerCase();
  if (lower === 'transparent') {
    return { space: 'srgb', r: 0, g: 0, b: 0, a: 0 };
  }
  if (lower === 'currentcolor') {
    return { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
  }
  if (body.charAt(0) === '#') {
    var units = zipHexUnits(body.slice(1).toLowerCase());
    if (units === null) return null;
    units.space = 'srgb';
    return units;
  }
  var open = body.indexOf('(');
  if (open > 0 && body.charAt(body.length - 1) === ')') {
    var name = lower.slice(0, open).trim();
    var inner = body.slice(open + 1, -1);
    if (name === 'rgb' || name === 'rgba') return zipParseRgbFunction(inner, element);
    if (name === 'hsl' || name === 'hsla') return zipParseHslFunction(inner, element);
    if (name === 'hwb') return zipParseHwbFunction(inner);
    if (name === 'color') return zipParseColorFunction(inner, element);
    return null;
  }
  var hex = (NAMED_COLORS as Record<string, string | undefined>)[lower]!;
  if (typeof hex === 'string') {
    var named = zipHexUnits(hex);
    if (named === null) return null;
    named.space = 'srgb';
    return named;
  }
  var system = (SYSTEM_COLORS as Record<string, number[] | undefined>)[lower]!;
  if (system !== undefined) {
    return {
      space: 'srgb', r: system[0]! / 255, g: system[1]! / 255,
      b: system[2]! / 255, a: 1
    };
  }
  return null;
}

(globalThis as unknown as Record<string, unknown>)['__zipParseColorValue'] = zipParseColorValue;
(globalThis as unknown as Record<string, unknown>)['__zipFormatInputColor'] = function (color: ZipColor | null | undefined, space: string, withAlpha: boolean) {
  if (color === null || color === undefined) {
    color = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
  }
  return zipFormatColor(color, space, withAlpha === true, false);
};
(globalThis as unknown as Record<string, unknown>)['__zipSerializeCssColor'] = function (color: ZipColor | null | undefined, forceColor: boolean) {
  if (color === null || color === undefined) return 'rgb(0, 0, 0)';
  var space = color.space === 'display-p3' ? 'display-p3' : 'limited-srgb';
  return zipFormatColor(color, space, true, forceColor !== false);
};
