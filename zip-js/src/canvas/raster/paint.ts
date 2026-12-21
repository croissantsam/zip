// --- Paint evaluation ---

interface PaintColor { r: number; g: number; b: number; a: number; srgb?: unknown; }
interface PaintStop { offset: number; color: PaintColor; }
interface LinearPaintGradient { kind: 'linear'; x0: number; y0: number; x1: number; y1: number; stops: PaintStop[]; }
interface RadialPaintGradient { kind: 'radial'; x0: number; y0: number; x1: number; y1: number; r0: number; r1: number; stops: PaintStop[]; }
interface ConicPaintGradient { kind: 'conic'; x0: number; y0: number; start: number; stops: PaintStop[]; }
type PaintGradient = LinearPaintGradient | RadialPaintGradient | ConicPaintGradient;
interface PatternSource { width: number; height: number; data: ArrayLike<number>; }
interface PaintPattern { repetition: string; clampEdges?: boolean; source: PatternSource | null; sampleInverse: number[] | null | undefined; smooth?: boolean; }

function toLinearChannel(value: number): number {
  var channel = value / 255;
  if (channel <= 0.04045) return channel / 12.92;
  return Math.pow((channel + 0.055) / 1.055, 2.4);
}

function fromLinearChannel(value: number): number {
  var channel = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  var byte = channel * 255;
  if (!(byte > 0)) return 0;
  if (byte > 255) return 255;
  return byte;
}

function oklabOf(color: PaintColor): number[] {
  var red = toLinearChannel(color.r), green = toLinearChannel(color.g), blue = toLinearChannel(color.b);
  var long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  var medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  var short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
  ];
}

function colorOfOklab(lab: number[], alpha: number): PaintColor {
  var long = lab[0]! + 0.3963377774 * lab[1]! + 0.2158037573 * lab[2]!;
  var medium = lab[0]! - 0.1055613458 * lab[1]! - 0.0638541728 * lab[2]!;
  var short = lab[0]! - 0.0894841775 * lab[1]! - 1.291485548 * lab[2]!;
  long = long * long * long;
  medium = medium * medium * medium;
  short = short * short * short;
  return {
    r: fromLinearChannel(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    g: fromLinearChannel(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    b: fromLinearChannel(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
    a: alpha
  };
}

function gradientColorAt(stops: PaintStop[], t: number): PaintColor | null {
  if (stops.length === 0) return null;
  if (t <= stops[0]!.offset) return stops[0]!.color;
  var last = stops[stops.length - 1]!;
  if (t >= last.offset) return last.color;
  for (var i = 0; i + 1 < stops.length; i++) {
    var a = stops[i]!, b = stops[i + 1]!;
    if (t >= a.offset && t <= b.offset) {
      var span = b.offset - a.offset;
      var f = span > 0 ? (t - a.offset) / span : 0;
      var alphaA = a.color.a, alphaB = b.color.a;
      var alpha = alphaA + (alphaB - alphaA) * f;
      if (a.color.srgb !== undefined || b.color.srgb !== undefined) {
        var labA = oklabOf(a.color), labB = oklabOf(b.color);
        return colorOfOklab([
          labA[0]! + (labB[0]! - labA[0]!) * f,
          labA[1]! + (labB[1]! - labA[1]!) * f,
          labA[2]! + (labB[2]! - labA[2]!) * f
        ], alpha);
      }
      return {
        r: a.color.r + (b.color.r - a.color.r) * f,
        g: a.color.g + (b.color.g - a.color.g) * f,
        b: a.color.b + (b.color.b - a.color.b) * f,
        a: alpha
      };
    }
  }
  return last.color;
}

function evaluateGradient(gradient: PaintGradient, ux: number, uy: number): PaintColor | null {
  var t;
  if (gradient.kind === 'linear') {
    var dx = gradient.x1 - gradient.x0, dy = gradient.y1 - gradient.y0;
    var lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return null;
    t = ((ux - gradient.x0) * dx + (uy - gradient.y0) * dy) / lengthSquared;
  } else if (gradient.kind === 'conic') {
    var angle = Math.atan2(uy - gradient.y0, ux - gradient.x0);
    t = (angle - gradient.start) / TWO_PI;
    t = t - Math.floor(t);
  } else {
    var cx0 = gradient.x0, cy0 = gradient.y0, r0 = gradient.r0;
    var cx1 = gradient.x1, cy1 = gradient.y1, r1 = gradient.r1;
    var dcx = cx1 - cx0, dcy = cy1 - cy0, dr = r1 - r0;
    if (dr === 0 && dcx === 0 && dcy === 0) return null;
    var fx = cx0 - ux, fy = cy0 - uy;
    var a = dcx * dcx + dcy * dcy - dr * dr;
    var b = 2 * (fx * dcx + fy * dcy - r0 * dr);
    var c = fx * fx + fy * fy - r0 * r0;
    var candidates;
    if (Math.abs(a) < 1e-12) {
      if (Math.abs(b) < 1e-12) return null;
      candidates = [-c / b];
    } else {
      var disc = b * b - 4 * a * c;
      if (disc < 0) return null;
      var root = Math.sqrt(disc);
      candidates = [(-b + root) / (2 * a), (-b - root) / (2 * a)];
    }
    t = null;
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i]!;
      if (!isFinite(candidate)) continue;
      if (r0 + candidate * dr < 0) continue;
      if (t === null || candidate > t) t = candidate;
    }
    if (t === null) return null;
  }
  if (!isFinite(t)) return null;
  return gradientColorAt(gradient.stops, t);
}

function patternPixel(source: PatternSource, pattern: PaintPattern, x: number, y: number): PaintColor | null {
  var repeat = pattern.repetition;
  if (pattern.clampEdges === true) {
    if (x < 0) x = 0;
    else if (x >= source.width) x = source.width - 1;
    if (y < 0) y = 0;
    else if (y >= source.height) y = source.height - 1;
  } else if (repeat === 'no-repeat') {
    if (x < 0 || y < 0 || x >= source.width || y >= source.height) return null;
  } else if (repeat === 'repeat-x') {
    if (y < 0 || y >= source.height) return null;
    x = ((x % source.width) + source.width) % source.width;
  } else if (repeat === 'repeat-y') {
    if (x < 0 || x >= source.width) return null;
    y = ((y % source.height) + source.height) % source.height;
  } else {
    x = ((x % source.width) + source.width) % source.width;
    y = ((y % source.height) + source.height) % source.height;
  }
  var index = (y * source.width + x) * 4;
  return {
    r: source.data[index]!, g: source.data[index + 1]!,
    b: source.data[index + 2]!, a: source.data[index + 3]! / 255
  };
}

function evaluatePattern(pattern: PaintPattern, ux: number, uy: number): PaintColor | null {
  var source = pattern.source;
  if (source === null || source.width <= 0 || source.height <= 0) return null;
  if (pattern.sampleInverse === null) return null;
  var px = pattern.sampleInverse === undefined
    ? [ux, uy] : matApply(pattern.sampleInverse, ux, uy);
  if (pattern.smooth === true) {
    var u = px[0]! - 0.5, v = px[1]! - 0.5;
    var x0 = Math.floor(u), y0 = Math.floor(v);
    var tx = u - x0, ty = v - y0;
    var corners = [
      [x0, y0, (1 - tx) * (1 - ty)],
      [x0 + 1, y0, tx * (1 - ty)],
      [x0, y0 + 1, (1 - tx) * ty],
      [x0 + 1, y0 + 1, tx * ty]
    ];
    var r = 0, g = 0, b = 0, alpha = 0;
    for (var c = 0; c < corners.length; c++) {
      var weight = corners[c]![2]!;
      if (weight <= 0) continue;
      var sample = patternPixel(source, pattern, corners[c]![0]!, corners[c]![1]!);
      if (sample === null) continue;
      var sa = sample.a * weight;
      r += sample.r * sa;
      g += sample.g * sa;
      b += sample.b * sa;
      alpha += sa;
    }
    if (alpha <= 0) return null;
    return { r: r / alpha, g: g / alpha, b: b / alpha, a: alpha };
  }
  var samplePixel = patternPixel(source, pattern, Math.floor(px[0]!), Math.floor(px[1]!));
  if (samplePixel === null) return null;
  return samplePixel;
}

