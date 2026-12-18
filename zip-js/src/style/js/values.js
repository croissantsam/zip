(function () {
  'use strict';

  var DECLS = new WeakMap();
  var ELEMENTS = new WeakMap();
  // A computed declaration: from the proxy to its pseudo-element key, and the
  // per-element cache of `getComputedStyle` results.
  var COMPUTED = new WeakMap();
  var COMPUTED_CACHE = new WeakMap();
  var SHEETS = new WeakMap();
  var STYLE_SHEETS = new WeakMap();
  var LINK_SHEETS = new WeakMap();
  var LINK_STATE = new WeakMap();
  var PREFETCH_STARTED = new WeakSet();
  var STYLE_RULES = new WeakMap();
  var DOC_RULES = new WeakMap();
  var COMPUTED_ITEMS = new WeakMap();
  var NODE_KEYS = new WeakMap();
  var NEXT_NODE_KEY = 1;
  var COMPUTED_SCOPE_KEYS = null;
  var COMPUTED_SCOPE_SHEET_ITEMS = null;
  var COMPUTED_SCOPE_INLINE = null;

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  var COLOR_NAMES = {
    black: 'rgb(0, 0, 0)', white: 'rgb(255, 255, 255)',
    red: 'rgb(255, 0, 0)', green: 'rgb(0, 128, 0)', blue: 'rgb(0, 0, 255)',
    yellow: 'rgb(255, 255, 0)', gray: 'rgb(128, 128, 128)',
    grey: 'rgb(128, 128, 128)', lime: 'rgb(0, 255, 0)', navy: 'rgb(0, 0, 128)',
    purple: 'rgb(128, 0, 128)', silver: 'rgb(192, 192, 192)',
    maroon: 'rgb(128, 0, 0)', olive: 'rgb(128, 128, 0)', teal: 'rgb(0, 128, 128)'
  };
  var LENGTH_FACTORS = {
    px: 1, 'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
    pt: 96 / 72, pc: 16
  };
  var SVG_DEFS = {
    cx: {kind: 'length', geom: true, initial: '0px'},
    cy: {kind: 'length', geom: true, initial: '0px'},
    r: {kind: 'length', geom: true, nonneg: true, initial: '0px'},
    rx: {kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto'},
    ry: {kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto'},
    x: {kind: 'length', geom: true, initial: '0px'},
    y: {kind: 'length', geom: true, initial: '0px'},
    width: {kind: 'length', geom: true, nonneg: true, resolvePercent: true,
      allowAuto: true, axis: 'width', initial: '0px'},
    height: {kind: 'length', geom: true, nonneg: true, resolvePercent: true,
      allowAuto: true, axis: 'height', initial: '0px'},
    fill: {kind: 'paint', initial: 'rgb(0, 0, 0)', inherited: true},
    stroke: {kind: 'paint', initial: 'none', inherited: true},
    opacity: {kind: 'alpha', initial: '1'},
    'fill-opacity': {kind: 'alpha', initial: '1', inherited: true},
    'stroke-opacity': {kind: 'alpha', initial: '1', inherited: true},
    'stop-opacity': {kind: 'alpha', initial: '1'},
    'flood-opacity': {kind: 'alpha', initial: '1'},
    'fill-rule': {kind: 'enum', values: ['nonzero', 'evenodd'],
      initial: 'nonzero', inherited: true},
    'clip-rule': {kind: 'enum', values: ['nonzero', 'evenodd'],
      initial: 'nonzero', inherited: true},
    'stroke-width': {kind: 'length', unitless: 'number', nonneg: true,
      initial: '1px', inherited: true},
    'stroke-linecap': {kind: 'enum', values: ['butt', 'round', 'square'],
      initial: 'butt', inherited: true},
    'stroke-linejoin': {kind: 'enum',
      values: ['miter', 'miter-clip', 'round', 'bevel', 'arcs'],
      initial: 'miter', inherited: true},
    'stroke-miterlimit': {kind: 'number', nonneg: true, initial: '4', inherited: true},
    'stroke-dasharray': {kind: 'dasharray', initial: 'none', inherited: true},
    'stroke-dashoffset': {kind: 'length', unitless: 'number', initial: '0px',
      inherited: true},
    'color-interpolation': {kind: 'enum', values: ['auto', 'srgb', 'linearrgb'],
      initial: 'srgb', inherited: true},
    'image-rendering': {kind: 'enum',
      values: ['auto', 'optimizespeed', 'optimizequality', 'smooth',
        'high-quality', 'pixelated', 'crispedges'], initial: 'auto', inherited: true},
    'shape-rendering': {kind: 'enum',
      values: ['auto', 'optimizespeed', 'crispedges', 'geometricprecision'],
      initial: 'auto', inherited: true},
    'text-rendering': {kind: 'enum',
      values: ['auto', 'optimizespeed', 'optimizelegibility', 'geometricprecision'],
      initial: 'auto', inherited: true},
    'paint-order': {kind: 'paintOrder', initial: 'normal', inherited: true},
    'marker-start': {kind: 'marker', initial: 'none', inherited: true},
    'marker-mid': {kind: 'marker', initial: 'none', inherited: true},
    'marker-end': {kind: 'marker', initial: 'none', inherited: true},
    marker: {kind: 'marker', initial: 'none', inherited: true},
    'stop-color': {kind: 'color', initial: 'rgb(0, 0, 0)'},
    'pointer-events': {kind: 'enum',
      values: ['auto', 'none', 'bounding-box', 'visiblepainted', 'visiblefill',
        'visiblestroke', 'visible', 'painted', 'fill', 'stroke', 'all'],
      initial: 'auto', inherited: true},
    'text-anchor': {kind: 'enum', values: ['start', 'middle', 'end'],
      initial: 'start', inherited: true},
    'vector-effect': {kind: 'enum', values: ['none', 'non-scaling-stroke'],
      initial: 'none'},
    transform: {kind: 'transform', initial: 'none'},
    scale: {kind: 'raw', initial: 'none'},
    'path-length': {kind: 'length', nonneg: true, allowNone: true,
      allowPercent: false, allowUnitlessZero: true, initial: 'none'},
    'dominant-baseline': {kind: 'enum',
      values: ['auto', 'text-before-edge', 'text-after-edge', 'middle', 'central',
        'mathematical', 'hanging', 'ideographic', 'alphabetic'],
      initial: 'auto', inherited: true},
    'text-decoration-color': {kind: 'color', initial: 'currentcolor', inherited: true},
    'text-decoration-line': {kind: 'enum',
      values: ['none', 'underline', 'overline', 'line-through', 'blink'],
      initial: 'none', inherited: true},
    'text-decoration-style': {kind: 'enum',
      values: ['solid', 'double', 'dotted', 'dashed', 'wavy'],
      initial: 'solid', inherited: true},
    'border-spacing': {kind: 'spacing', initial: '0px', inherited: true},
    'shape-margin': {kind: 'length', nonneg: true, allowUnitlessZero: true,
      initial: '0px'},
    'inline-size': {kind: 'length', geom: false, nonneg: true, allowAuto: true,
      allowUnitlessZero: true, initial: 'auto'},
    'baseline-source': {kind: 'enum', values: ['auto', 'first', 'last'],
      initial: 'auto'},
    visibility: {kind: 'enum', values: ['visible', 'hidden', 'collapse'],
      initial: 'visible', inherited: true},
    d: {kind: 'd', initial: 'none'},
    'alignment-baseline': {kind: 'enum',
      values: ['auto', 'baseline', 'before-edge', 'after-edge', 'middle', 'central',
        'text-before-edge', 'text-after-edge', 'ideographic', 'alphabetic',
        'mathematical', 'hanging'], initial: 'auto', inherited: true},
    'baseline-shift': {kind: 'length', unitless: 'number', initial: '0px',
      inherited: true},
    'clip-path': {kind: 'marker', initial: 'none'},
    clip: {kind: 'raw', initial: 'auto'},
    'color-interpolation-filters': {kind: 'enum',
      values: ['auto', 'srgb', 'linearrgb'], initial: 'linearrgb', inherited: true},
    cursor: {kind: 'raw', initial: 'auto', inherited: true},
    direction: {kind: 'enum', values: ['ltr', 'rtl'], initial: 'ltr', inherited: true},
    'font-family': {kind: 'raw', initial: '', inherited: true},
    'font-size-adjust': {kind: 'raw', initial: 'none', inherited: true},
    'font-stretch': {kind: 'raw', initial: 'normal', inherited: true},
    'font-style': {kind: 'raw', initial: 'normal', inherited: true},
    'font-variant': {kind: 'raw', initial: 'normal', inherited: true},
    'font-weight': {kind: 'raw', initial: 'normal', inherited: true},
    'glyph-orientation-vertical': {kind: 'raw', initial: 'auto', inherited: true},
    'letter-spacing': {kind: 'raw', initial: 'normal', inherited: true},
    'lighting-color': {kind: 'color', initial: 'rgb(255, 255, 255)'},
    'flood-color': {kind: 'color', initial: 'rgb(0, 0, 0)'},
    'mask-type': {kind: 'enum', values: ['alpha', 'luminance'], initial: 'luminance'},
    mask: {kind: 'marker', initial: 'none'},
    filter: {kind: 'marker', initial: 'none'},
    overflow: {kind: 'enum', values: ['visible', 'hidden', 'scroll', 'auto'],
      initial: 'visible'},
    'text-decoration': {kind: 'raw', initial: 'none', inherited: true},
    'text-overflow': {kind: 'enum', values: ['clip', 'ellipsis'], initial: 'clip'},
    'transform-origin': {kind: 'raw', initial: '50% 50%'},
    'unicode-bidi': {kind: 'enum',
      values: ['normal', 'embed', 'isolate', 'bidi-override', 'isolate-override', 'plaintext'],
      initial: 'normal'},
    'white-space': {kind: 'enum',
      values: ['normal', 'pre', 'nowrap', 'pre-wrap', 'pre-line', 'break-spaces'],
      initial: 'normal', inherited: true},
    'word-spacing': {kind: 'raw', initial: 'normal', inherited: true},
    'writing-mode': {kind: 'enum',
      values: ['horizontal-tb', 'vertical-rl', 'vertical-lr',
        'sideways-rl', 'sideways-lr'],
      initial: 'horizontal-tb', inherited: true},
    'text-orientation': {kind: 'enum',
      values: ['mixed', 'upright', 'sideways'],
      initial: 'mixed', inherited: true}
  };
  var CSS_COLOR_KEYWORDS = (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black ' +
    'blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
    'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
    'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
    'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender ' +
    'lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon ' +
    'lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue ' +
    'lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
    'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange ' +
    'orangered orchid palegoldenrod palegreen paleturquoise palevioletred ' +
    'papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red ' +
    'rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell ' +
    'sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
    'yellow yellowgreen'
  ).split(' ');
  var CSS_COLOR_SET = {};
  for (var keywordIndex = 0; keywordIndex < CSS_COLOR_KEYWORDS.length; keywordIndex++) {
    CSS_COLOR_SET[CSS_COLOR_KEYWORDS[keywordIndex]] = true;
  }
  var CMS_KEYWORDS = {
    inherit: true, initial: true, unset: true, revert: true
  };

  function fmtNum(value) {
    if (!isFinite(value)) return '0';
    var rounded = Math.round(value * 1000000) / 1000000;
    if (Object.is(rounded, -0)) rounded = 0;
    return String(rounded);
  }
  function numericToken(text) {
    return /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  }
  function lengthFactor(unit, ctx) {
    var lower = String(unit).toLowerCase();
    if (lower === '' || lower === 'px') return 1;
    if (LENGTH_FACTORS[lower] !== undefined) return LENGTH_FACTORS[lower];
    var font = ctx && ctx.fontSize ? ctx.fontSize : 16;
    if (lower === 'em') return font;
    if (lower === 'ex') return font * 0.52;
    if (lower === 'ch') return font * 0.5;
    if (lower === 'cap') return font * 0.7;
    if (lower === 'ic') return font;
    if (lower === 'lh') return font * 1.2;
    if (lower === 'rem') return ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
    if (lower === 'rlh') {
      var rootForLine = ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
      return rootForLine * 1.2;
    }
    if (lower === 'vw' || lower === 'vh' || lower === 'vmin' || lower === 'vmax') {
      var width = ctx && ctx.viewport ? ctx.viewport.width : (globalThis.innerWidth || 1024);
      var height = ctx && ctx.viewport ? ctx.viewport.height : (globalThis.innerHeight || 768);
      if (lower === 'vw') return width / 100;
      if (lower === 'vh') return height / 100;
      if (lower === 'vmin') return Math.min(width, height) / 100;
      return Math.max(width, height) / 100;
    }
    return null;
  }
  function calcExpression(expression, numeric, ctx) {
    var tokens = [];
    var index = 0;
    var source = String(expression);
    while (index < source.length) {
      var ch = source.charAt(index);
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
        index++;
        continue;
      }
      if (ch === '(' || ch === ')' || ch === '+' || ch === '-' ||
          ch === '*' || ch === '/') {
        tokens.push(ch);
        index++;
        continue;
      }
      var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/i
        .exec(source.slice(index));
      if (match === null) return null;
      tokens.push({literal: true, number: Number(match[1]),
        unit: match[2].toLowerCase()});
      index += match[0].length;
    }
    if (tokens.length === 0) return null;
    var pos = 0;
    function scaleValue(value, factor) {
      if (!value.length) return {length: false, num: value.num * factor};
      return {length: true, px: value.px * factor, pct: value.pct * factor};
    }
    function primary() {
      var token = tokens[pos];
      if (token === undefined) return null;
      if (token === '(') {
        pos++;
        var inner = add();
        if (inner === null || tokens[pos] !== ')') return null;
        pos++;
        return inner;
      }
      if (token === '-' || token === '+') {
        pos++;
        var operand = primary();
        if (operand === null) return null;
        return token === '-' ? scaleValue(operand, -1) : operand;
      }
      if (typeof token === 'object' && token.literal === true) {
        pos++;
        if (token.unit === '') return {length: false, num: token.number};
        if (!numeric) {
          return {length: true, px: 0, pct: token.unit === '%' ? token.number : 0};
        }
        if (token.unit === '%') return {length: true, px: 0, pct: token.number};
        var factor = lengthFactor(token.unit, ctx || {fontSize: 16});
        if (factor === null) return null;
        return {length: true, px: token.number * factor, pct: 0};
      }
      return null;
    }
    function multiply() {
      var value = primary();
      if (value === null) return null;
      while (tokens[pos] === '*' || tokens[pos] === '/') {
        var operator = tokens[pos++];
        var right = primary();
        if (right === null) return null;
        if (operator === '*') {
          if (!right.length) { value = scaleValue(value, right.num); continue; }
          if (!value.length) { value = scaleValue(right, value.num); continue; }
          return null;
        }
        if (right.length || right.num === 0) return null;
        value = scaleValue(value, 1 / right.num);
      }
      return value;
    }
    function add() {
      var value = multiply();
      if (value === null) return null;
      while (tokens[pos] === '+' || tokens[pos] === '-') {
        var operator = tokens[pos++];
        var right = multiply();
        if (right === null || right.length !== value.length) return null;
        var sign = operator === '-' ? -1 : 1;
        if (!value.length) {
          value = {length: false, num: value.num + sign * right.num};
        } else {
          value = {length: true, px: value.px + sign * right.px,
            pct: value.pct + sign * right.pct};
        }
      }
      return value;
    }
    var result = add();
    if (result === null || pos !== tokens.length) return null;
    return result;
  }
  function formatComputedLength(value, def, ctx) {
    if (!value.length) return 'calc(' + fmtNum(value.num) + ')';
    var px = value.px;
    var pct = value.pct;
    if (def.resolvePercent && ctx && ctx.resolvePercent && ctx.viewport) {
      var basis = def.axis === 'height' ? ctx.viewport.height : ctx.viewport.width;
      px += pct * basis / 100;
      pct = 0;
    }
    if (pct !== 0 && px !== 0) {
      return 'calc(' + fmtNum(pct) + '% ' + (px < 0 ? '-' : '+') + ' ' +
        fmtNum(Math.abs(px)) + 'px)';
    }
    if (pct !== 0) return fmtNum(pct) + '%';
    if (def.nonneg && px < 0) px = 0;
    return fmtNum(px) + 'px';
  }
  function normalizeLength(def, raw, mode, ctx) {
    var text = String(raw).trim();
    if (text === '') return null;
    var lower = text.toLowerCase();
    if (def.allowAuto && lower === 'auto') return 'auto';
    if (def.allowNone && lower === 'none') return 'none';
    if (CMS_KEYWORDS[lower] === true) return lower;
    if (lower.slice(0, 5) === 'calc(') {
      if (text.charAt(text.length - 1) !== ')') return null;
      if (mode !== 'computed' && def.allowPercent === false) {
        var calcText = text.slice(5, -1).trim();
        var sums = Object.create(null);
        var order = [];
        var pos = 0;
        var firstTerm = true;
        while (pos < calcText.length) {
          var beforeSpace = /\s*/.exec(calcText.slice(pos));
          pos += beforeSpace[0].length;
          if (pos >= calcText.length) break;
          var sign = 1;
          var ch = calcText.charAt(pos);
          if (ch === '+' || ch === '-') {
            if (firstTerm) {
              sign = ch === '-' ? -1 : 1;
              pos++;
            } else {
              if (pos === 0 || !/\s/.test(calcText.charAt(pos - 1))) return null;
              sign = ch === '-' ? -1 : 1;
              pos++;
            }
          } else if (!firstTerm) {
            return null;
          }
          var termRegex = /^\s*((?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/i;
          var termMatch = termRegex.exec(calcText.slice(pos));
          if (termMatch === null) return null;
          pos += termMatch[0].length;
          var termUnit = termMatch[2].toLowerCase();
          if (termUnit === '' || termUnit === '%' ||
              lengthFactor(termUnit, {fontSize: 16}) === null) return null;
          var termValue = Number(termMatch[1]) * sign;
          if (sums[termUnit] === undefined) { sums[termUnit] = 0; order.push(termUnit); }
          sums[termUnit] += termValue;
          firstTerm = false;
        }
        if (order.length === 0) return null;
        var priority = {em: 0, rem: 1, ex: 2, ch: 3, cap: 4, ic: 5, lh: 6, rlh: 7,
          vw: 8, vh: 9, vmin: 10, vmax: 11, cm: 12, mm: 13, q: 14, 'in': 15,
          pt: 16, pc: 17, px: 18};
        order.sort(function (a, b) {
          var pa = priority[a] === undefined ? 50 : priority[a];
          var pb = priority[b] === undefined ? 50 : priority[b];
          return pa - pb;
        });
        var calcParts = [];
        for (var oi = 0; oi < order.length; oi++) {
          var unitName = order[oi];
          var amount = sums[unitName];
          calcParts.push(fmtNum(amount) + unitName);
        }
        return 'calc(' + calcParts.join(' + ') + ')';
      }
      var numeric = mode === 'computed';
      var value = calcExpression(text.slice(5, -1), numeric, ctx || {fontSize: 16});
      if (value === null) return null;
      if (!numeric) {
        if (!value.length) return 'calc(' + fmtNum(value.num) + ')';
        return text;
      }
      return formatComputedLength(value, def, ctx);
    }
    var match = numericToken(text);
    if (match === null) return null;
    var number = Number(match[1]);
    var unit = match[2].toLowerCase();
    if (unit === '') {
      if (mode === 'attribute' && def.geom) {
        if (def.nonneg && number < 0) return null;
        return fmtNum(number) + 'px';
      }
      if (def.geom) {
        if (number !== 0) return null;
        unit = 'px';
      } else if (number === 0 && def.allowUnitlessZero === true) {
        unit = 'px';
      } else if (def.unitless === 'number' || def.unitless === 'zero') {
        if (def.nonneg && number < 0) return null;
        if (def.unitless === 'zero' && number !== 0) return null;
        if (mode === 'computed') return fmtNum(number) + 'px';
        return fmtNum(number);
      } else {
        return null;
      }
    }
    if (unit !== '%' && lengthFactor(unit, {fontSize: 16}) === null) return null;
    if (def.allowPercent === false && unit === '%') return null;
    if (def.nonneg && number < 0) return null;
    if (mode !== 'computed') return fmtNum(number) + unit;
    if (unit === '%') {
      if (def.resolvePercent && ctx && ctx.resolvePercent && ctx.viewport) {
        var basis = def.axis === 'height' ? ctx.viewport.height : ctx.viewport.width;
        return fmtNum(number * basis / 100) + 'px';
      }
      return fmtNum(number) + '%';
    }
    var px = number * lengthFactor(unit, ctx || {fontSize: 16});
    if (def.nonneg && px < 0) px = 0;
    return fmtNum(px) + 'px';
  }
  function normalizeAlpha(raw, mode) {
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
  function normalizeNumber(def, raw, mode) {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (CMS_KEYWORDS[lower] === true) return lower;
    var match = numericToken(text);
    if (match === null || match[2] !== '') return null;
    var number = Number(match[1]);
    if (!isFinite(number) || (def.nonneg && number < 0)) return null;
    return fmtNum(number);
  }
  function normalizeEnum(def, raw) {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (CMS_KEYWORDS[lower] === true) return lower;
    return def.values.indexOf(lower) === -1 ? null : lower;
  }
  function formatRgbColor(r, g, b, alpha) {
    r = Math.round(Math.min(255, Math.max(0, r)));
    g = Math.round(Math.min(255, Math.max(0, g)));
    b = Math.round(Math.min(255, Math.max(0, b)));
    if (alpha === undefined || alpha >= 1) {
      return 'rgb(' + r + ', ' + g + ', ' + b + ')';
    }
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + fmtNum(alpha) + ')';
  }
  function parseAlphaPart(text) {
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
  function parseRgbFunction(inner, withAlpha, alphaRequired) {
    var parts = inner.split(',');
    if (withAlpha) {
      if (parts.length !== 3 && parts.length !== 4) return null;
    } else if (parts.length !== 3) {
      return null;
    }
    var channels = [];
    var percent = null;
    for (var index = 0; index < 3; index++) {
      var text = parts[index].trim();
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
    var alpha;
    if (parts.length === 4) {
      alpha = parseAlphaPart(parts[3].trim());
      if (alpha === null) return null;
    }
    return formatRgbColor(channels[0], channels[1], channels[2], alpha);
  }
  function parseHuePart(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var value = Number(match[1]);
    var unit = (match[2] || 'deg').toLowerCase();
    if (!isFinite(value)) return null;
    if (unit === 'rad') value = value * 180 / Math.PI;
    else if (unit === 'grad') value = value * 0.9;
    else if (unit === 'turn') value = value * 360;
    value = value % 360;
    if (value < 0) value += 360;
    return value;
  }
  function parsePercentPart(text) {
    if (text.slice(-1) !== '%') return null;
    var match = numericToken(text.slice(0, -1));
    if (match === null || match[2] !== '') return null;
    var value = Number(match[1]);
    if (!isFinite(value) || value < 0 || value > 100) return null;
    return value / 100;
  }
  function parseHslFunction(inner, withAlpha, alphaRequired) {
    var parts = inner.split(',');
    if (withAlpha) {
      if (parts.length !== 3 && parts.length !== 4) return null;
    } else if (parts.length !== 3) {
      return null;
    }
    var hue = parseHuePart(parts[0].trim());
    var saturation = parsePercentPart(parts[1].trim());
    var lightness = parsePercentPart(parts[2].trim());
    if (hue === null || saturation === null || lightness === null) return null;
    var alpha;
    if (parts.length === 4) {
      alpha = parseAlphaPart(parts[3].trim());
      if (alpha === null) return null;
    }
    var c = (1 - Math.abs(2 * lightness - 1)) * saturation;
    var x = c * (1 - Math.abs((hue / 60) % 2 - 1));
    var m = lightness - c / 2;
    var r = 0, g = 0, b = 0;
    if (hue < 60) { r = c; g = x; }
    else if (hue < 120) { r = x; g = c; }
    else if (hue < 180) { g = c; b = x; }
    else if (hue < 240) { g = x; b = c; }
    else if (hue < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return formatRgbColor((r + m) * 255, (g + m) * 255, (b + m) * 255, alpha);
  }
  function parseColor(text) {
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
    var name = match[1].toLowerCase();
    var inner = match[2].trim();
    if (inner.indexOf(',') === -1) {
      var slash = inner.split('/');
      if (slash.length > 2) return null;
      var channels = slash[0].trim().split(/\s+/);
      if (channels.length !== 3) return null;
      if (slash.length === 2) channels.push(slash[1].trim());
      inner = channels.join(', ');
    }
    if (name === 'rgb') return parseRgbFunction(inner, false, false);
    if (name === 'rgba') return parseRgbFunction(inner, true, false);
    if (name === 'hsl') return parseHslFunction(inner, false, false);
    return parseHslFunction(inner, true, false);
  }
  function namedColorToRgb(name) {
    if (COLOR_NAMES[name] !== undefined) return COLOR_NAMES[name];
    if (CSS_COLOR_SET[name] === true &&
        typeof globalThis.__zipParseColorValue === 'function' &&
        typeof globalThis.__zipSerializeCssColor === 'function') {
      try {
        var parsed = globalThis.__zipParseColorValue(name, null);
        if (parsed !== null && parsed !== undefined) {
          var out = globalThis.__zipSerializeCssColor(parsed, true);
          if (typeof out === 'string' && out !== '') {
            var srgb = /^color\(srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\)$/.exec(out);
            if (srgb !== null) {
              return 'rgb(' + Math.round(Number(srgb[1]) * 255) + ', ' +
                Math.round(Number(srgb[2]) * 255) + ', ' +
                Math.round(Number(srgb[3]) * 255) + ')';
            }
            return out;
          }
        }
      } catch (error) {}
    }
    return null;
  }
  function normalizeColor(raw) {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (CMS_KEYWORDS[lower] === true) return lower;
    return parseColor(text);
  }
  function normalizePaint(raw, def) {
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
      var rest = match[2].trim();
      if (rest === '') return 'url(' + match[1] + ')';
      var fallback = rest.toLowerCase() === 'none'
        ? 'none' : normalizeColor(rest);
      if (fallback === null) return null;
      return 'url(' + match[1] + ') ' + fallback;
    }
    return normalizeColor(text);
  }
  function normalizeDasharray(raw, mode, ctx) {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (CMS_KEYWORDS[lower] === true) return lower;
    if (lower === 'none') return 'none';
    var parts = [];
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
    var def = {kind: 'length', unitless: 'number', nonneg: true};
    var out = [];
    for (var index = 0; index < parts.length; index++) {
      var value = normalizeLength(def, parts[index], mode, ctx);
      if (value === null) return null;
      out.push(value);
    }
    return out.join(', ');
  }
  function normalizePaintOrder(raw) {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (CMS_KEYWORDS[lower] === true) return lower;
    if (lower === 'normal') return 'normal';
    var parts = lower.split(/\s+/);
    var defaultOrder = ['fill', 'stroke', 'markers'];
    var seen = {};
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index];
      if (defaultOrder.indexOf(part) === -1 || seen[part] === true) return null;
      seen[part] = true;
    }
    var full = parts.slice();
    for (var d = 0; d < defaultOrder.length; d++) {
      if (seen[defaultOrder[d]] !== true) full.push(defaultOrder[d]);
    }
    for (var length = 1; length <= parts.length; length++) {
      var prefix = parts.slice(0, length);
      var expanded = prefix.slice();
      for (var e = 0; e < defaultOrder.length; e++) {
        if (prefix.indexOf(defaultOrder[e]) === -1) expanded.push(defaultOrder[e]);
      }
      if (expanded.join(' ') === full.join(' ')) return prefix.join(' ');
    }
    return full.join(' ');
  }
  function transformAngle(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var value = Number(match[1]);
    var unit = (match[2] || 'deg').toLowerCase();
    if (!isFinite(value)) return null;
    if (unit === 'rad') return value * 180 / Math.PI;
    if (unit === 'grad') return value * 0.9;
    if (unit === 'turn') return value * 360;
    return value;
  }
  function transformLength(text) {
    if (text === '0') return 0;
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px|in|cm|mm|q|pt|pc)?$/i.exec(text);
    if (match === null) return null;
    var value = Number(match[1]);
    if (!isFinite(value)) return null;
    var unit = (match[2] || '').toLowerCase();
    if (unit === '' || unit === 'px') return value;
    var factor = LENGTH_FACTORS[unit];
    return factor === undefined ? null : value * factor;
  }
  function multiplyTransform(first, second) {
    return [
      first[0] * second[0] + first[2] * second[1],
      first[1] * second[0] + first[3] * second[1],
      first[0] * second[2] + first[2] * second[3],
      first[1] * second[2] + first[3] * second[3],
      first[0] * second[4] + first[2] * second[5] + first[4],
      first[1] * second[4] + first[3] * second[5] + first[5]
    ];
  }
  function parseTransformList(text, mode) {
    var source = String(text).trim();
    if (source === '' || source.toLowerCase() === 'none') {
      return mode === 'computed' ? 'none' : 'none';
    }
    var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
    var matrix = [1, 0, 0, 1, 0, 0];
    var found = false;
    var rest = source;
    var match;
    while ((match = pattern.exec(source)) !== null) {
      rest = rest.replace(match[0], '').trim();
      var name = match[1].toLowerCase();
      var args = match[2].trim().split(/[\s,]+/).filter(function (item) { return item !== ''; });
      var next = null;
      if (name === 'matrix' && args.length === 6) {
        var values = args.map(Number);
        if (values.every(isFinite)) next = values;
      } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
        var tx = transformLength(args[0]);
        var ty = args.length === 2 ? transformLength(args[1]) : 0;
        if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
      } else if (name === 'translatex' && args.length === 1) {
        var txOnly = transformLength(args[0]);
        if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
      } else if (name === 'translatey' && args.length === 1) {
        var tyOnly = transformLength(args[0]);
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
        var angle = transformAngle(args[0]);
        if (angle !== null) {
          var radians = angle * Math.PI / 180;
          var cos = Math.cos(radians), sin = Math.sin(radians);
          next = [cos, sin, -sin, cos, 0, 0];
          if (args.length === 3) {
            var cx = transformLength(args[1]);
            var cy = transformLength(args[2]);
            if (cx === null || cy === null) next = null;
            else {
              next = multiplyTransform([1, 0, 0, 1, cx, cy],
                multiplyTransform(next, [1, 0, 0, 1, -cx, -cy]));
            }
          }
        }
      } else if (name === 'skewx' && args.length === 1) {
        var ax = transformAngle(args[0]);
        if (ax !== null) next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
      } else if (name === 'skewy' && args.length === 1) {
        var ay = transformAngle(args[0]);
        if (ay !== null) next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
      }
      if (next === null) return null;
      matrix = multiplyTransform(matrix, next);
      found = true;
    }
    if (!found || rest !== '') return null;
    if (mode !== 'computed') return source;
    return 'matrix(' + fmtNum(matrix[0]) + ', ' + fmtNum(matrix[1]) + ', ' +
      fmtNum(matrix[2]) + ', ' + fmtNum(matrix[3]) + ', ' +
      fmtNum(matrix[4]) + ', ' + fmtNum(matrix[5]) + ')';
  }
  function normalizeSvgSpecified(name, raw, mode) {
    var def = SVG_DEFS[name];
    if (def === undefined) return String(raw).trim();
    var ctx = {fontSize: 16};
    if (def.kind === 'raw') return String(raw).trim();
    if (def.kind === 'length') return normalizeLength(def, raw, mode, ctx);
    if (def.kind === 'alpha') return normalizeAlpha(raw, mode);
    if (def.kind === 'number') return normalizeNumber(def, raw, mode);
    if (name === 'text-decoration-line') {
      var tdParts = String(raw).trim().toLowerCase().split(/\s+/);
      if (tdParts.length === 1) {
        var tdSingle = tdParts[0];
        if (tdSingle === 'none' || tdSingle === 'spelling-error' ||
            tdSingle === 'grammar-error') return tdSingle;
      }
      var tdAllowed = {underline: true, overline: true, 'line-through': true,
        blink: true};
      var tdSeen = Object.create(null);
      for (var tdi = 0; tdi < tdParts.length; tdi++) {
        var tdWord = tdParts[tdi];
        if (tdAllowed[tdWord] !== true || tdSeen[tdWord] === true) return null;
        tdSeen[tdWord] = true;
      }
      return tdParts.join(' ');
    }
    if (def.kind === 'enum') return normalizeEnum(def, raw);
    if (def.kind === 'paint') return normalizePaint(raw, null);
    if (def.kind === 'spacing') {
      var spacingParts = String(raw).trim().split(/\s+/);
      if (spacingParts.length < 1 || spacingParts.length > 2) return null;
      var spacingDef = {kind: 'length', unitless: 'number', nonneg: true};
      var spacingOut = [];
      for (var si = 0; si < spacingParts.length; si++) {
        var spacingItem = normalizeLength(spacingDef, spacingParts[si], mode, ctx);
        if (spacingItem === null) return null;
        spacingOut.push(spacingItem);
      }
      return spacingOut.join(' ');
    }
    if (def.kind === 'marker') return normalizePaint(raw, {single: true});
    if (def.kind === 'dasharray') return normalizeDasharray(raw, mode, ctx);
    if (def.kind === 'paintOrder') return normalizePaintOrder(raw);
    if (def.kind === 'color') return normalizeColor(raw);
    if (def.kind === 'transform') return parseTransformList(raw, mode);
    if (def.kind === 'd') {
      var text = String(raw).trim();
      if (text.toLowerCase() === 'none') return 'none';
      if (mode === 'attribute') return text;
      var pathMatch = /^path\(\s*(['"])([\s\S]*)\1\s*\)$/i.exec(text);
      if (pathMatch === null) return null;
      var pathBody = pathMatch[2];
      if (typeof globalThis.__zipSvgPathSpecifiedString === 'function') {
        var canonical = globalThis.__zipSvgPathSpecifiedString(pathBody);
        if (canonical === null || canonical === undefined) return null;
        pathBody = canonical;
      }
      return 'path("' + pathBody.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
    }
    return null;
  }

