import { host as zipHost } from 'zip:host';
import { CMS_KEYWORDS, COLOR_NAMES, CSS_COLOR_SET } from './state';
import type { StyleCtx, SvgDef } from './state';
import { fmtNum, normalizeLength, numericToken } from './normalize-length';

export function normalizeAlpha(raw: unknown, mode: string): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  var number = null;
  if (text.slice(-1) === '%') {
    var percent = numericToken(text.slice(0, -1));
    if (percent === null || percent[2] !== '') return null;
    number = Number(percent[1]) / 100;
  } else {
    var match = numericToken(text);
    if (match === null || match[2] !== '') return null;
    number = Number(match[1]);
  }
  if (mode === 'computed') {
    if (number < 0) number = 0;
    if (number > 1) number = 1;
  }
  return fmtNum(number);
}

export function normalizeNumber(def: SvgDef, raw: unknown, mode: string): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  var match = numericToken(text);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number) || (def.nonneg && number < 0)) return null;
  return fmtNum(number);
}

export function normalizeEnum(def: SvgDef, raw: unknown): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  return def.values!.indexOf(lower) === -1 ? null : lower;
}

export function formatRgbColor(r: number, g: number, b: number, alpha?: number | null): string {
  r = Math.round(Math.min(255, Math.max(0, r)));
  g = Math.round(Math.min(255, Math.max(0, g)));
  b = Math.round(Math.min(255, Math.max(0, b)));
  if (alpha === undefined || alpha! >= 1) {
    return 'rgb(' + r + ', ' + g + ', ' + b + ')';
  }
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + fmtNum(alpha!) + ')';
}

export function parseAlphaPart(text: string): number | null {
  if (text.slice(-1) === '%') {
    var percent = numericToken(text.slice(0, -1));
    if (percent === null || percent[2] !== '') return null;
    var value = Number(percent[1]);
    if (!isFinite(value) || value < 0 || value > 100) return null;
    return value / 100;
  }
  var match = numericToken(text);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0 || number > 1) return null;
  return number;
}

export function parseRgbFunction(
  inner: string,
  withAlpha: boolean,
  alphaRequired: boolean,
): string | null {
  var parts = inner.split(',');
  if (withAlpha) {
    if (parts.length !== 3 && parts.length !== 4) return null;
  } else if (parts.length !== 3) {
    return null;
  }
  var channels: number[] = [];
  var percent: boolean | null = null;
  for (var index = 0; index < 3; index++) {
    var text = parts[index]!.trim();
    var isPercent = text.slice(-1) === '%';
    var token = numericToken(isPercent ? text.slice(0, -1) : text);
    if (token === null || token[2] !== '') return null;
    if (percent === null) percent = isPercent;
    else if (percent !== isPercent) return null;
    var value = Number(token[1]);
    if (!isFinite(value) || value < 0) return null;
    if (isPercent) {
      if (value > 100) return null;
      channels.push(value * 2.55);
    } else {
      if (value > 255) return null;
      channels.push(value);
    }
  }
  var alpha: number | null | undefined;
  if (parts.length === 4) {
    alpha = parseAlphaPart(parts[3]!.trim());
    if (alpha === null) return null;
  }
  return formatRgbColor(channels[0]!, channels[1]!, channels[2]!, alpha);
}

export function parseHuePart(text: string): number | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]!);
  var unit = (match[2] || 'deg').toLowerCase();
  if (!isFinite(value)) return null;
  if (unit === 'rad') value = (value * 180) / Math.PI;
  else if (unit === 'grad') value = value * 0.9;
  else if (unit === 'turn') value = value * 360;
  value = value % 360;
  if (value < 0) value += 360;
  return value;
}

export function parsePercentPart(text: string): number | null {
  if (text.slice(-1) !== '%') return null;
  var match = numericToken(text.slice(0, -1));
  if (match === null || match[2] !== '') return null;
  var value = Number(match[1]!);
  if (!isFinite(value) || value < 0 || value > 100) return null;
  return value / 100;
}

export function parseHslFunction(
  inner: string,
  withAlpha: boolean,
  alphaRequired: boolean,
): string | null {
  var parts = inner.split(',');
  if (withAlpha) {
    if (parts.length !== 3 && parts.length !== 4) return null;
  } else if (parts.length !== 3) {
    return null;
  }
  var hue = parseHuePart(parts[0]!.trim());
  var saturation = parsePercentPart(parts[1]!.trim());
  var lightness = parsePercentPart(parts[2]!.trim());
  if (hue === null || saturation === null || lightness === null) return null;
  var alpha: number | null | undefined;
  if (parts.length === 4) {
    alpha = parseAlphaPart(parts[3]!.trim());
    if (alpha === null) return null;
  }
  var c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  var x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  var m = lightness - c / 2;
  var r = 0,
    g = 0,
    b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return formatRgbColor((r + m) * 255, (g + m) * 255, (b + m) * 255, alpha);
}

export function parseColor(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'currentcolor' || lower === 'transparent') return lower;
  if (CSS_COLOR_SET[lower] === true) return lower;
  if (text.charAt(0) === '#') {
    var hex = text.slice(1);
    if (!/^[0-9a-f]+$/i.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      var r = parseInt(hex.charAt(0) + hex.charAt(0), 16);
      var g = parseInt(hex.charAt(1) + hex.charAt(1), 16);
      var b = parseInt(hex.charAt(2) + hex.charAt(2), 16);
      var a = hex.length === 4 ? parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
      return formatRgbColor(r, g, b, a);
    }
    if (hex.length === 6 || hex.length === 8) {
      var r2 = parseInt(hex.slice(0, 2), 16);
      var g2 = parseInt(hex.slice(2, 4), 16);
      var b2 = parseInt(hex.slice(4, 6), 16);
      var a2 = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return formatRgbColor(r2, g2, b2, a2);
    }
    return null;
  }
  var match = /^(rgba?|hsla?)\(([^()]*)\)$/i.exec(text);
  if (match === null) return null;
  var name = match[1]!.toLowerCase();
  var inner = match[2]!.trim();
  if (inner.indexOf(',') === -1) {
    var slash = inner.split('/');
    if (slash.length > 2) return null;
    var channels = slash[0]!.trim().split(/\s+/);
    if (channels.length !== 3) return null;
    if (slash.length === 2) channels.push(slash[1]!.trim());
    inner = channels.join(', ');
  }
  if (name === 'rgb') return parseRgbFunction(inner, false, false);
  if (name === 'rgba') return parseRgbFunction(inner, true, false);
  if (name === 'hsl') return parseHslFunction(inner, false, false);
  return parseHslFunction(inner, true, false);
}

export function namedColorToRgb(name: string): string | null {
  if (COLOR_NAMES[name] !== undefined) return COLOR_NAMES[name];
  if (
    CSS_COLOR_SET[name] === true &&
    typeof zipHost.__zipParseColorValue === 'function' &&
    typeof zipHost.__zipSerializeCssColor === 'function'
  ) {
    try {
      var parsed = zipHost.__zipParseColorValue(name, null);
      if (parsed !== null && parsed !== undefined) {
        var out = zipHost.__zipSerializeCssColor(parsed, true);
        if (typeof out === 'string' && out !== '') {
          var srgb = /^color\(srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\)$/.exec(out);
          if (srgb !== null) {
            return (
              'rgb(' +
              Math.round(Number(srgb[1]!) * 255) +
              ', ' +
              Math.round(Number(srgb[2]!) * 255) +
              ', ' +
              Math.round(Number(srgb[3]!) * 255) +
              ')'
            );
          }
          return out;
        }
      }
    } catch (error) {}
  }
  return null;
}

export function normalizeColor(raw: unknown): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  return parseColor(text);
}

export function normalizePaint(raw: unknown, def: SvgDef | null): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'none' || lower === 'context-fill' || lower === 'context-stroke') {
    return lower;
  }
  if (def && def.single) {
    var single = /^url\(\s*(.*?)\s*\)$/i.exec(text);
    if (single !== null && single[1] !== '') return 'url(' + single[1] + ')';
    return null;
  }
  var match = /^url\(\s*(.*?)\s*\)\s*(.*)$/i.exec(text);
  if (match !== null) {
    if (match[1] === '') return null;
    var rest = match[2]!.trim();
    if (rest === '') return 'url(' + match[1] + ')';
    var fallback = rest.toLowerCase() === 'none' ? 'none' : normalizeColor(rest);
    if (fallback === null) return null;
    return 'url(' + match[1] + ') ' + fallback;
  }
  return normalizeColor(text);
}

export function normalizeDasharray(
  raw: unknown,
  mode: string,
  ctx?: StyleCtx | null,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var cursor = 0; cursor < text.length; cursor++) {
    var ch = text.charAt(cursor);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
      if (current !== '') {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  if (parts.length === 0) return null;
  var def: SvgDef = { kind: 'length', unitless: 'number', nonneg: true, initial: 'none' };
  var out: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var value = normalizeLength(def, parts[index], mode, ctx);
    if (value === null) return null;
    out.push(value);
  }
  return out.join(', ');
}

export function normalizePaintOrder(raw: unknown): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'normal') return 'normal';
  var parts = lower.split(/\s+/);
  var defaultOrder = ['fill', 'stroke', 'markers'];
  var seen: Record<string, boolean> = {};
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    if (defaultOrder.indexOf(part) === -1 || seen[part] === true) return null;
    seen[part] = true;
  }
  var full = parts.slice();
  for (var d = 0; d < defaultOrder.length; d++) {
    if (seen[defaultOrder[d]!] !== true) full.push(defaultOrder[d]!);
  }
  for (var length = 1; length <= parts.length; length++) {
    var prefix = parts.slice(0, length);
    var expanded = prefix.slice();
    for (var e = 0; e < defaultOrder.length; e++) {
      if (prefix.indexOf(defaultOrder[e]!) === -1) expanded.push(defaultOrder[e]!);
    }
    if (expanded.join(' ') === full.join(' ')) return prefix.join(' ');
  }
  return full.join(' ');
}
