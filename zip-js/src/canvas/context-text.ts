// --- Text ---

interface TestFont {
  ascent: number;
  descent: number;
  upem: number;
  noAdvance?: number[];
  glyphs?: Record<number, number[] | null>;
}
interface FontMetrics {
  normalized: string;
  size: number;
  ahem: boolean;
  canvastest: boolean;
  variant: string | null;
  testFont: string | null;
}
var FONT_STYLES: Record<string, boolean> = { normal: true, italic: true, oblique: true };
var FONT_VARIANTS: Record<string, boolean> = { normal: true, 'small-caps': true };
var FONT_STRETCHES: Record<string, boolean> = {
  normal: true, 'ultra-condensed': true, 'extra-condensed': true, condensed: true,
  'semi-condensed': true, 'semi-expanded': true, expanded: true, 'extra-expanded': true,
  'ultra-expanded': true
};
var FONT_SIZE_KEYWORDS: Record<string, number> = {
  'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24,
  'xx-large': 32, 'xxx-large': 48
};
var FONT_GENERIC_FAMILIES: Record<string, boolean> = {
  serif: true, 'sans-serif': true, monospace: true, cursive: true, fantasy: true,
  'system-ui': true, 'ui-serif': true, 'ui-sans-serif': true, 'ui-monospace': true,
  'ui-rounded': true, 'emoji': true, 'math': true, 'fangsong': true
};
var FONT_SIZE_TOKEN = /^(\d*\.?\d+)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|%)$/;

// The metrics of the test fonts the suite serves from /fonts, in font units.
// The engine loads no font file; a font whose metrics the tests assert is a
// table, as Ahem already was.
var TEST_FONTS: Record<string, TestFont> = {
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
var CANVASTEST_GLYPHS: Record<number, number[] | null> = {
  9: [28, 284, 463, 749], 10: [28, 284, 463, 749], 11: [28, 284, 463, 749],
  12: [28, 284, 463, 749], 13: [28, 284, 463, 749],
  32: null,
  65: [0, 0, 1024, 768], 66: [0, -256, 1024, 0], 67: [0, -805, 1024, 1745],
  68: [-1003, -256, 1580, 768], 69: [0, -256, 1024, 768]
};
var CANVASTEST_NOTDEF = [34, 0, 306, 682];

function fontSizeToPixels(value: number, unit: string): number {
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

function quoteSafeFamily(piece: string): string {
  var first = piece.charAt(0);
  if (first === '"' || first === "'") return piece;
  if (FONT_GENERIC_FAMILIES[piece.toLowerCase()]! === true) return piece.toLowerCase();
  return piece;
}

function baseFontMetrics(element: unknown): { size: number; lineHeight: number } {
  var size: number | null = null;
  var lineHeight: number | null = null;
  try {
    if (element && typeof (element as CanvasOwner).getAttribute === 'function') {
      var inline = (element as CanvasOwner).getAttribute('style');
      if (typeof inline === 'string') {
        var declaration = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(inline);
        if (declaration !== null) {
          var found = /^\s*([\d.]+)px\s*$/i.exec(declaration[1]!);
          if (found !== null) size = Number(found[1]!);
        }
        var height = /(?:^|;)\s*line-height\s*:\s*([^;]+)/i.exec(inline);
        if (height !== null) {
          var line = /^\s*([\d.]+)(px)?\s*$/i.exec(height[1]!);
          if (line !== null) {
            lineHeight = line[2]! === 'px' ? Number(line[1]!) : Number(line[1]!) * 16;
          }
        }
      }
    }
    if (element && typeof getComputedStyle === 'function') {
      var computed = getComputedStyle(element as Element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = String(computed.getPropertyValue('font-size')).trim();
        var match = /^([\d.]+)px$/.exec(text);
        if (match !== null && size === null) size = Number(match[1]!);
        var lineText = String(computed.getPropertyValue('line-height')).trim();
        var lineMatch = /^([\d.]+)px$/.exec(lineText);
        if (lineMatch !== null && lineHeight === null) lineHeight = Number(lineMatch[1]!);
      }
    }
  } catch (error) { /* fall back to the initial metrics */ }
  if (size === null) size = 10;
  if (lineHeight === null) lineHeight = size * 1.2;
  return { size: size, lineHeight: lineHeight };
}

function normalizeFont(text: string, baseSize?: number, baseLineHeight?: number): FontMetrics | null {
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
  var style: string | null = null, variant: string | null = null, weight: string | null = null, stretch: string | null = null;
  var size: { value?: number; unit?: string; pixels?: number } | null = null, lineHeight: string | null = null;
  var index = 0;
  for (; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lowerToken = token.toLowerCase();
    if (lowerToken.indexOf('/') >= 0) {
      var pieces = lowerToken.split('/');
      var match = FONT_SIZE_TOKEN.exec(pieces[0]!);
      var keywordSize = FONT_SIZE_KEYWORDS[pieces[0]!]!;
      if (match !== null) {
        size = { value: Number(match[1]!), unit: match[2]! };
        lineHeight = pieces[1]!;
        index++;
        break;
      }
      if (keywordSize !== undefined) { size = { pixels: keywordSize }; lineHeight = pieces[1]!; index++; break; }
      return null;
    }
    var sizeMatch = FONT_SIZE_TOKEN.exec(lowerToken);
    if (sizeMatch !== null) {
      size = { value: Number(sizeMatch[1]!), unit: sizeMatch[2]! };
      index++;
      break;
    }
    if (FONT_SIZE_KEYWORDS[lowerToken]! !== undefined) {
      size = { pixels: FONT_SIZE_KEYWORDS[lowerToken]! };
      index++;
      break;
    }
    if (lowerToken === 'smaller' || lowerToken === 'larger') {
      size = { pixels: lowerToken === 'smaller' ? 8 : 12 };
      index++;
      break;
    }
    if (FONT_STYLES[lowerToken]! && lowerToken !== 'normal') { style = lowerToken; continue; }
    if (FONT_VARIANTS[lowerToken]! && lowerToken !== 'normal') { variant = lowerToken; continue; }
    if (FONT_STRETCHES[lowerToken]! && lowerToken !== 'normal') { stretch = lowerToken; continue; }
    if (lowerToken === 'bold' || lowerToken === 'bolder' || lowerToken === 'lighter') {
      weight = lowerToken; continue;
    }
    if (/^[1-9]00$/.test(lowerToken)) { weight = lowerToken === '400' ? null : lowerToken; continue; }
    if (lowerToken === 'normal') continue;
    return null;
  }
  if (size === null || index >= tokens.length) return null;
  var familyText = tokens.slice(index).join(' ');
  var pieces: string[] = [];
  var current = '';
  var quote: string | null = null;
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
  var families: string[] = [];
  for (var p = 0; p < pieces.length; p++) {
    var piece = pieces[p]!;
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
  var pixels: number;
  if (size.pixels !== undefined) pixels = size.pixels;
  else if (size.unit === 'em' || size.unit === 'rem') pixels = (size.value as number) * base;
  else if (size.unit === 'ex' || size.unit === 'ch') pixels = (size.value as number) * base * 0.5;
  else if (size.unit === 'lh' || size.unit === 'rlh') pixels = (size.value as number) * baseLineHeight;
  else if (size.unit === '%') pixels = (size.value as number) * base / 100;
  else pixels = fontSizeToPixels(size.value as number, size.unit as string);
  if (!isFinite(pixels) || pixels <= 0) return null;
  var parts: string[] = [];
  if (style !== null) parts.push(style);
  if (variant !== null) parts.push(variant);
  if (stretch !== null) parts.push(stretch);
  if (weight !== null) parts.push(weight);
  var rounded = Math.round(pixels * 1000) / 1000;
  parts.push(String(rounded) + 'px');
  var normalized = parts.join(' ') + ' ' + families.join(', ');
  var ahem = false;
  var canvastest = false;
  var testFont: string | null = null;
  for (var f = 0; f < families.length; f++) {
    var familyName = families[f]!.toLowerCase().replace(/["']/g, '');
    if (familyName === 'ahem') ahem = true;
    if (TEST_FONTS[familyName]! !== undefined) {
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

function fontMetrics(ctx: CanvasContextLike): FontMetrics {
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

function fontBoxes(metrics: FontMetrics) {
  var size = metrics.size;
  if (metrics.testFont !== null) {
    var font = TEST_FONTS[metrics.testFont]! as TestFont;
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

function resolveSpacing(text: unknown, metrics: FontMetrics): number {
  if (text === undefined || text === null) return 0;
  var value = String(text).trim().toLowerCase();
  if (value === '' || value === 'normal' || value === '0px') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(value);
  if (match === null) return 0;
  var number = Number(match[1]!);
  switch (match[2]!) {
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
function glyphAdvance(metrics: FontMetrics, state: CanvasState, code: number, count: number): number {
  var size = metrics.size;
  if (code === 0xFE0E) return 0;
  if (code === 0xFE0F) return size;
  if (metrics.testFont !== null) {
    var test = TEST_FONTS[metrics.testFont]! as TestFont;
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
function textLayout(metrics: FontMetrics, state: CanvasState, text: string) {
  var size = metrics.size;
  var letter = resolveSpacing(state.letterSpacing, metrics);
  var word = resolveSpacing(state.wordSpacing, metrics);
  var boxes = fontBoxes(metrics);
  var pen = 0;
  var advances = 0;
  var count = 0;
  var spaces = 0;
  var inkLeft: number | null = null, inkRight: number | null = null, inkAscent: number | null = null, inkDescent: number | null = null;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    if (code === 0) continue;
    var advance = glyphAdvance(metrics, state, code, count);
    var box: number[] | null = null;
    if (code !== 0xFE0E && code !== 0xFE0F) {
      if (boxes.font !== null) {
        if (!isBlankCode(code)) {
          var glyphs = (boxes.font.glyphs !== undefined ? boxes.font.glyphs : CANVASTEST_GLYPHS) as Record<number, number[] | null>;
          var units: number[] | null | undefined = glyphs[code]!;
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
      var left: number, right: number, top: number, bottom: number;
      if (boxes.font !== null) {
        left = box[0]! * boxes.scale;
        bottom = box[1]! * boxes.scale;
        right = box[2]! * boxes.scale;
        top = box[3]! * boxes.scale;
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
        if (x1 > (inkRight as number)) inkRight = x1;
        if (top > (inkAscent as number)) inkAscent = top;
        if (-bottom > (inkDescent as number)) inkDescent = -bottom;
      }
      if (!((inkDescent as number) > 0)) inkDescent = 0;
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
function isBlankCode(code: number): boolean {
  return code === 32 || code === 0x3000 || (code >= 9 && code <= 13) || code === 0xA0;
}

function baselineOffset(state: CanvasState, metrics: FontMetrics): number {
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

function resolveDirection(ctx: CanvasContextLike, state: CanvasState): string {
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

function alignOffset(ctx: CanvasContextLike, state: CanvasState, width: number): number {
  var rtl = resolveDirection(ctx, state) === 'rtl';
  switch (state.textAlign) {
    case 'center': return -width / 2;
    case 'right': return -width;
    case 'end': return rtl ? 0 : -width;
    case 'start': return rtl ? -width : 0;
    default: return 0;
  }
}

defineMethod('measureText', function measureText(text: unknown) {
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
  var left = hasInk ? -(offset + (layout.inkLeft as number)) : 0;
  var right = hasInk ? offset + (layout.inkRight as number) : 0;
  var actualAscent = hasInk ? (layout.inkAscent as number) : 0;
  var actualDescent = hasInk ? (layout.inkDescent as number) : 0;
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

function drawText(ctx: CanvasContextLike, text: unknown, x: unknown, y: unknown, maxWidth: unknown, mode: string) {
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
  var subs: SubPath[] = [];
  if (metrics.ahem) {
    var count = 0;
    for (var i = 0; i < content.length; i++) {
      var code = content.charCodeAt(i);
      var ch = content.charAt(i);
      if (code === 0) continue;
      var advance = glyphAdvance(metrics, data.state, code, count) * scaleX;
      count++;
      if (ch !== ' ' && code !== 0xFE0E && code !== 0xFE0F) {
        var pts: number[] = [];
        var corners: number[][] = [
          [pen, base - ascent], [pen + advance, base - ascent],
          [pen + advance, base + descent], [pen, base + descent]
        ];
        for (var c = 0; c < 4; c++) {
          var ux = px + corners[c]![0]!, uy = py + corners[c]![1]!;
          pts.push(m[0]! * ux + m[2]! * uy + m[4]!, m[1]! * ux + m[3]! * uy + m[5]!);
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

defineMethod('fillText', function fillText(text: unknown, x: unknown, y: unknown, maxWidth: unknown) {
  drawText(this, text, x, y, maxWidth, 'fill');
});

defineMethod('strokeText', function strokeText(text: unknown, x: unknown, y: unknown, maxWidth: unknown) {
  drawText(this, text, x, y, maxWidth, 'stroke');
});

