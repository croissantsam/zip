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
        cx: { kind: 'length', geom: true, initial: '0px' },
        cy: { kind: 'length', geom: true, initial: '0px' },
        r: { kind: 'length', geom: true, nonneg: true, initial: '0px' },
        rx: { kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto' },
        ry: { kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto' },
        x: { kind: 'length', geom: true, initial: '0px' },
        y: { kind: 'length', geom: true, initial: '0px' },
        width: { kind: 'length', geom: true, nonneg: true, resolvePercent: true,
            allowAuto: true, axis: 'width', initial: '0px' },
        height: { kind: 'length', geom: true, nonneg: true, resolvePercent: true,
            allowAuto: true, axis: 'height', initial: '0px' },
        fill: { kind: 'paint', initial: 'rgb(0, 0, 0)', inherited: true },
        stroke: { kind: 'paint', initial: 'none', inherited: true },
        opacity: { kind: 'alpha', initial: '1' },
        'fill-opacity': { kind: 'alpha', initial: '1', inherited: true },
        'stroke-opacity': { kind: 'alpha', initial: '1', inherited: true },
        'stop-opacity': { kind: 'alpha', initial: '1' },
        'flood-opacity': { kind: 'alpha', initial: '1' },
        'fill-rule': { kind: 'enum', values: ['nonzero', 'evenodd'],
            initial: 'nonzero', inherited: true },
        'clip-rule': { kind: 'enum', values: ['nonzero', 'evenodd'],
            initial: 'nonzero', inherited: true },
        'stroke-width': { kind: 'length', unitless: 'number', nonneg: true,
            initial: '1px', inherited: true },
        'stroke-linecap': { kind: 'enum', values: ['butt', 'round', 'square'],
            initial: 'butt', inherited: true },
        'stroke-linejoin': { kind: 'enum',
            values: ['miter', 'miter-clip', 'round', 'bevel', 'arcs'],
            initial: 'miter', inherited: true },
        'stroke-miterlimit': { kind: 'number', nonneg: true, initial: '4', inherited: true },
        'stroke-dasharray': { kind: 'dasharray', initial: 'none', inherited: true },
        'stroke-dashoffset': { kind: 'length', unitless: 'number', initial: '0px',
            inherited: true },
        'color-interpolation': { kind: 'enum', values: ['auto', 'srgb', 'linearrgb'],
            initial: 'srgb', inherited: true },
        'image-rendering': { kind: 'enum',
            values: ['auto', 'optimizespeed', 'optimizequality', 'smooth',
                'high-quality', 'pixelated', 'crispedges'], initial: 'auto', inherited: true },
        'shape-rendering': { kind: 'enum',
            values: ['auto', 'optimizespeed', 'crispedges', 'geometricprecision'],
            initial: 'auto', inherited: true },
        'text-rendering': { kind: 'enum',
            values: ['auto', 'optimizespeed', 'optimizelegibility', 'geometricprecision'],
            initial: 'auto', inherited: true },
        'paint-order': { kind: 'paintOrder', initial: 'normal', inherited: true },
        'marker-start': { kind: 'marker', initial: 'none', inherited: true },
        'marker-mid': { kind: 'marker', initial: 'none', inherited: true },
        'marker-end': { kind: 'marker', initial: 'none', inherited: true },
        marker: { kind: 'marker', initial: 'none', inherited: true },
        'stop-color': { kind: 'color', initial: 'rgb(0, 0, 0)' },
        'pointer-events': { kind: 'enum',
            values: ['auto', 'none', 'bounding-box', 'visiblepainted', 'visiblefill',
                'visiblestroke', 'visible', 'painted', 'fill', 'stroke', 'all'],
            initial: 'auto', inherited: true },
        'text-anchor': { kind: 'enum', values: ['start', 'middle', 'end'],
            initial: 'start', inherited: true },
        'vector-effect': { kind: 'enum', values: ['none', 'non-scaling-stroke'],
            initial: 'none' },
        transform: { kind: 'transform', initial: 'none' },
        scale: { kind: 'raw', initial: 'none' },
        'path-length': { kind: 'length', nonneg: true, allowNone: true,
            allowPercent: false, allowUnitlessZero: true, initial: 'none' },
        'dominant-baseline': { kind: 'enum',
            values: ['auto', 'text-before-edge', 'text-after-edge', 'middle', 'central',
                'mathematical', 'hanging', 'ideographic', 'alphabetic'],
            initial: 'auto', inherited: true },
        'text-decoration-color': { kind: 'color', initial: 'currentcolor', inherited: true },
        'text-decoration-line': { kind: 'enum',
            values: ['none', 'underline', 'overline', 'line-through', 'blink'],
            initial: 'none', inherited: true },
        'text-decoration-style': { kind: 'enum',
            values: ['solid', 'double', 'dotted', 'dashed', 'wavy'],
            initial: 'solid', inherited: true },
        'border-spacing': { kind: 'spacing', initial: '0px', inherited: true },
        'shape-margin': { kind: 'length', nonneg: true, allowUnitlessZero: true,
            initial: '0px' },
        'inline-size': { kind: 'length', geom: false, nonneg: true, allowAuto: true,
            allowUnitlessZero: true, initial: 'auto' },
        'baseline-source': { kind: 'enum', values: ['auto', 'first', 'last'],
            initial: 'auto' },
        visibility: { kind: 'enum', values: ['visible', 'hidden', 'collapse'],
            initial: 'visible', inherited: true },
        d: { kind: 'd', initial: 'none' },
        'alignment-baseline': { kind: 'enum',
            values: ['auto', 'baseline', 'before-edge', 'after-edge', 'middle', 'central',
                'text-before-edge', 'text-after-edge', 'text-top', 'text-bottom',
                'ideographic', 'alphabetic', 'mathematical', 'hanging'], initial: 'auto', inherited: true },
        'baseline-shift': { kind: 'length', unitless: 'number', initial: '0px',
            inherited: true },
        'clip-path': { kind: 'marker', initial: 'none' },
        clip: { kind: 'raw', initial: 'auto' },
        'color-interpolation-filters': { kind: 'enum',
            values: ['auto', 'srgb', 'linearrgb'], initial: 'linearrgb', inherited: true },
        cursor: { kind: 'raw', initial: 'auto', inherited: true },
        direction: { kind: 'enum', values: ['ltr', 'rtl'], initial: 'ltr', inherited: true },
        'font-family': { kind: 'raw', initial: '', inherited: true },
        'font-size-adjust': { kind: 'raw', initial: 'none', inherited: true },
        'font-stretch': { kind: 'raw', initial: 'normal', inherited: true },
        'font-style': { kind: 'raw', initial: 'normal', inherited: true },
        'font-variant': { kind: 'raw', initial: 'normal', inherited: true },
        'font-weight': { kind: 'raw', initial: 'normal', inherited: true },
        'glyph-orientation-vertical': { kind: 'raw', initial: 'auto', inherited: true },
        'letter-spacing': { kind: 'raw', initial: 'normal', inherited: true },
        'lighting-color': { kind: 'color', initial: 'rgb(255, 255, 255)' },
        'flood-color': { kind: 'color', initial: 'rgb(0, 0, 0)' },
        'mask-type': { kind: 'enum', values: ['alpha', 'luminance'], initial: 'luminance' },
        mask: { kind: 'marker', initial: 'none' },
        filter: { kind: 'marker', initial: 'none' },
        overflow: { kind: 'enum', values: ['visible', 'hidden', 'scroll', 'auto'],
            initial: 'visible' },
        'text-decoration': { kind: 'raw', initial: 'none', inherited: true },
        'text-overflow': { kind: 'enum', values: ['clip', 'ellipsis'], initial: 'clip' },
        'transform-origin': { kind: 'raw', initial: '50% 50%' },
        'unicode-bidi': { kind: 'enum',
            values: ['normal', 'embed', 'isolate', 'bidi-override', 'isolate-override', 'plaintext'],
            initial: 'normal' },
        'white-space': { kind: 'enum',
            values: ['normal', 'pre', 'nowrap', 'pre-wrap', 'pre-line', 'break-spaces'],
            initial: 'normal', inherited: true },
        'word-spacing': { kind: 'raw', initial: 'normal', inherited: true },
        'writing-mode': { kind: 'enum',
            values: ['horizontal-tb', 'vertical-rl', 'vertical-lr',
                'sideways-rl', 'sideways-lr'],
            initial: 'horizontal-tb', inherited: true },
        'text-orientation': { kind: 'enum',
            values: ['mixed', 'upright', 'sideways'],
            initial: 'mixed', inherited: true }
    };
    var CSS_COLOR_KEYWORDS = ('aliceblue antiquewhite aqua aquamarine azure beige bisque black ' +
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
        'yellow yellowgreen').split(' ');
    var CSS_COLOR_SET = {};
    for (var keywordIndex = 0; keywordIndex < CSS_COLOR_KEYWORDS.length; keywordIndex++) {
        CSS_COLOR_SET[CSS_COLOR_KEYWORDS[keywordIndex]] = true;
    }
    var CMS_KEYWORDS = {
        inherit: true, initial: true, unset: true, revert: true
    };
    function fmtNum(value) {
        if (!isFinite(value))
            return '0';
        var rounded = Math.round(value * 1000000) / 1000000;
        if (Object.is(rounded, -0))
            rounded = 0;
        return String(rounded);
    }
    function numericToken(text) {
        return /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
    }
    function lengthFactor(unit, ctx) {
        var lower = String(unit).toLowerCase();
        if (lower === '' || lower === 'px')
            return 1;
        if (LENGTH_FACTORS[lower] !== undefined)
            return LENGTH_FACTORS[lower];
        var font = ctx && ctx.fontSize ? ctx.fontSize : 16;
        if (lower === 'em')
            return font;
        if (lower === 'ex')
            return font * 0.52;
        if (lower === 'ch')
            return font * 0.5;
        if (lower === 'cap')
            return font * 0.7;
        if (lower === 'ic')
            return font;
        if (lower === 'lh')
            return font * 1.2;
        if (lower === 'rem')
            return ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
        if (lower === 'rlh') {
            var rootForLine = ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
            return rootForLine * 1.2;
        }
        if (lower === 'vw' || lower === 'vh' || lower === 'vmin' || lower === 'vmax') {
            var width = ctx && ctx.viewport ? ctx.viewport.width : (globalThis.innerWidth || 1024);
            var height = ctx && ctx.viewport ? ctx.viewport.height : (globalThis.innerHeight || 768);
            if (lower === 'vw')
                return width / 100;
            if (lower === 'vh')
                return height / 100;
            if (lower === 'vmin')
                return Math.min(width, height) / 100;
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
            if (match === null)
                return null;
            tokens.push({ literal: true, number: Number(match[1]),
                unit: match[2].toLowerCase() });
            index += match[0].length;
        }
        if (tokens.length === 0)
            return null;
        var pos = 0;
        function scaleValue(value, factor) {
            if (!value.length)
                return { length: false, num: value.num * factor };
            return { length: true, px: value.px * factor, pct: value.pct * factor };
        }
        function primary() {
            var token = tokens[pos];
            if (token === undefined)
                return null;
            if (token === '(') {
                pos++;
                var inner = add();
                if (inner === null || tokens[pos] !== ')')
                    return null;
                pos++;
                return inner;
            }
            if (token === '-' || token === '+') {
                pos++;
                var operand = primary();
                if (operand === null)
                    return null;
                return token === '-' ? scaleValue(operand, -1) : operand;
            }
            if (typeof token === 'object' && token.literal === true) {
                pos++;
                if (token.unit === '')
                    return { length: false, num: token.number };
                if (!numeric) {
                    return { length: true, px: 0, pct: token.unit === '%' ? token.number : 0 };
                }
                if (token.unit === '%')
                    return { length: true, px: 0, pct: token.number };
                var factor = lengthFactor(token.unit, ctx || { fontSize: 16 });
                if (factor === null)
                    return null;
                return { length: true, px: token.number * factor, pct: 0 };
            }
            return null;
        }
        function multiply() {
            var value = primary();
            if (value === null)
                return null;
            while (tokens[pos] === '*' || tokens[pos] === '/') {
                var operator = tokens[pos++];
                var right = primary();
                if (right === null)
                    return null;
                if (operator === '*') {
                    if (!right.length) {
                        value = scaleValue(value, right.num);
                        continue;
                    }
                    if (!value.length) {
                        value = scaleValue(right, value.num);
                        continue;
                    }
                    return null;
                }
                if (right.length || right.num === 0)
                    return null;
                value = scaleValue(value, 1 / right.num);
            }
            return value;
        }
        function add() {
            var value = multiply();
            if (value === null)
                return null;
            while (tokens[pos] === '+' || tokens[pos] === '-') {
                var operator = tokens[pos++];
                var right = multiply();
                if (right === null || right.length !== value.length)
                    return null;
                var sign = operator === '-' ? -1 : 1;
                if (!value.length) {
                    value = { length: false, num: value.num + sign * right.num };
                }
                else {
                    value = { length: true, px: value.px + sign * right.px,
                        pct: value.pct + sign * right.pct };
                }
            }
            return value;
        }
        var result = add();
        if (result === null || pos !== tokens.length)
            return null;
        return result;
    }
    function formatComputedLength(value, def, ctx) {
        if (!value.length)
            return 'calc(' + fmtNum(value.num) + ')';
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
        if (pct !== 0)
            return fmtNum(pct) + '%';
        if (def.nonneg && px < 0)
            px = 0;
        return fmtNum(px) + 'px';
    }
    function normalizeLength(def, raw, mode, ctx) {
        var text = String(raw).trim();
        if (text === '')
            return null;
        var lower = text.toLowerCase();
        if (def.allowAuto && lower === 'auto')
            return 'auto';
        if (def.allowNone && lower === 'none')
            return 'none';
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        if (lower.slice(0, 5) === 'calc(') {
            if (text.charAt(text.length - 1) !== ')')
                return null;
            if (mode !== 'computed' && def.allowPercent === false) {
                var calcText = text.slice(5, -1).trim();
                var sums = Object.create(null);
                var order = [];
                var pos = 0;
                var firstTerm = true;
                while (pos < calcText.length) {
                    var beforeSpace = /\s*/.exec(calcText.slice(pos));
                    pos += beforeSpace[0].length;
                    if (pos >= calcText.length)
                        break;
                    var sign = 1;
                    var ch = calcText.charAt(pos);
                    if (ch === '+' || ch === '-') {
                        if (firstTerm) {
                            sign = ch === '-' ? -1 : 1;
                            pos++;
                        }
                        else {
                            if (pos === 0 || !/\s/.test(calcText.charAt(pos - 1)))
                                return null;
                            sign = ch === '-' ? -1 : 1;
                            pos++;
                        }
                    }
                    else if (!firstTerm) {
                        return null;
                    }
                    var termRegex = /^\s*((?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/i;
                    var termMatch = termRegex.exec(calcText.slice(pos));
                    if (termMatch === null)
                        return null;
                    pos += termMatch[0].length;
                    var termUnit = termMatch[2].toLowerCase();
                    if (termUnit === '' || termUnit === '%' ||
                        lengthFactor(termUnit, { fontSize: 16 }) === null)
                        return null;
                    var termValue = Number(termMatch[1]) * sign;
                    if (sums[termUnit] === undefined) {
                        sums[termUnit] = 0;
                        order.push(termUnit);
                    }
                    sums[termUnit] += termValue;
                    firstTerm = false;
                }
                if (order.length === 0)
                    return null;
                var priority = { em: 0, rem: 1, ex: 2, ch: 3, cap: 4, ic: 5, lh: 6, rlh: 7,
                    vw: 8, vh: 9, vmin: 10, vmax: 11, cm: 12, mm: 13, q: 14, 'in': 15,
                    pt: 16, pc: 17, px: 18 };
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
            var value = calcExpression(text.slice(5, -1), numeric, ctx || { fontSize: 16 });
            if (value === null)
                return null;
            if (!numeric) {
                if (!value.length)
                    return 'calc(' + fmtNum(value.num) + ')';
                return text;
            }
            return formatComputedLength(value, def, ctx);
        }
        var match = numericToken(text);
        if (match === null)
            return null;
        var number = Number(match[1]);
        var unit = match[2].toLowerCase();
        if (unit === '') {
            if (mode === 'attribute' && def.geom) {
                if (def.nonneg && number < 0)
                    return null;
                return fmtNum(number) + 'px';
            }
            if (def.geom) {
                if (number !== 0)
                    return null;
                unit = 'px';
            }
            else if (number === 0 && def.allowUnitlessZero === true) {
                unit = 'px';
            }
            else if (def.unitless === 'number' || def.unitless === 'zero') {
                if (def.nonneg && number < 0)
                    return null;
                if (def.unitless === 'zero' && number !== 0)
                    return null;
                if (mode === 'computed')
                    return fmtNum(number) + 'px';
                return fmtNum(number);
            }
            else {
                return null;
            }
        }
        if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null)
            return null;
        if (def.allowPercent === false && unit === '%')
            return null;
        if (def.nonneg && number < 0)
            return null;
        if (mode !== 'computed')
            return fmtNum(number) + unit;
        if (unit === '%') {
            if (def.resolvePercent && ctx && ctx.resolvePercent && ctx.viewport) {
                var basis = def.axis === 'height' ? ctx.viewport.height : ctx.viewport.width;
                return fmtNum(number * basis / 100) + 'px';
            }
            return fmtNum(number) + '%';
        }
        var px = number * lengthFactor(unit, ctx || { fontSize: 16 });
        if (def.nonneg && px < 0)
            px = 0;
        return fmtNum(px) + 'px';
    }
    function normalizeAlpha(raw, mode) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        var number = null;
        if (text.slice(-1) === '%') {
            var percent = numericToken(text.slice(0, -1));
            if (percent === null || percent[2] !== '')
                return null;
            number = Number(percent[1]) / 100;
        }
        else {
            var match = numericToken(text);
            if (match === null || match[2] !== '')
                return null;
            number = Number(match[1]);
        }
        if (mode === 'computed') {
            if (number < 0)
                number = 0;
            if (number > 1)
                number = 1;
        }
        return fmtNum(number);
    }
    function normalizeNumber(def, raw, mode) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        var match = numericToken(text);
        if (match === null || match[2] !== '')
            return null;
        var number = Number(match[1]);
        if (!isFinite(number) || (def.nonneg && number < 0))
            return null;
        return fmtNum(number);
    }
    function normalizeEnum(def, raw) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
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
            if (percent === null || percent[2] !== '')
                return null;
            var value = Number(percent[1]);
            if (!isFinite(value) || value < 0 || value > 100)
                return null;
            return value / 100;
        }
        var match = numericToken(text);
        if (match === null || match[2] !== '')
            return null;
        var number = Number(match[1]);
        if (!isFinite(number) || number < 0 || number > 1)
            return null;
        return number;
    }
    function parseRgbFunction(inner, withAlpha, alphaRequired) {
        var parts = inner.split(',');
        if (withAlpha) {
            if (parts.length !== 3 && parts.length !== 4)
                return null;
        }
        else if (parts.length !== 3) {
            return null;
        }
        var channels = [];
        var percent = null;
        for (var index = 0; index < 3; index++) {
            var text = parts[index].trim();
            var isPercent = text.slice(-1) === '%';
            var token = numericToken(isPercent ? text.slice(0, -1) : text);
            if (token === null || token[2] !== '')
                return null;
            if (percent === null)
                percent = isPercent;
            else if (percent !== isPercent)
                return null;
            var value = Number(token[1]);
            if (!isFinite(value) || value < 0)
                return null;
            if (isPercent) {
                if (value > 100)
                    return null;
                channels.push(value * 2.55);
            }
            else {
                if (value > 255)
                    return null;
                channels.push(value);
            }
        }
        var alpha;
        if (parts.length === 4) {
            alpha = parseAlphaPart(parts[3].trim());
            if (alpha === null)
                return null;
        }
        return formatRgbColor(channels[0], channels[1], channels[2], alpha);
    }
    function parseHuePart(text) {
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$/i.exec(text);
        if (match === null)
            return null;
        var value = Number(match[1]);
        var unit = (match[2] || 'deg').toLowerCase();
        if (!isFinite(value))
            return null;
        if (unit === 'rad')
            value = value * 180 / Math.PI;
        else if (unit === 'grad')
            value = value * 0.9;
        else if (unit === 'turn')
            value = value * 360;
        value = value % 360;
        if (value < 0)
            value += 360;
        return value;
    }
    function parsePercentPart(text) {
        if (text.slice(-1) !== '%')
            return null;
        var match = numericToken(text.slice(0, -1));
        if (match === null || match[2] !== '')
            return null;
        var value = Number(match[1]);
        if (!isFinite(value) || value < 0 || value > 100)
            return null;
        return value / 100;
    }
    function parseHslFunction(inner, withAlpha, alphaRequired) {
        var parts = inner.split(',');
        if (withAlpha) {
            if (parts.length !== 3 && parts.length !== 4)
                return null;
        }
        else if (parts.length !== 3) {
            return null;
        }
        var hue = parseHuePart(parts[0].trim());
        var saturation = parsePercentPart(parts[1].trim());
        var lightness = parsePercentPart(parts[2].trim());
        if (hue === null || saturation === null || lightness === null)
            return null;
        var alpha;
        if (parts.length === 4) {
            alpha = parseAlphaPart(parts[3].trim());
            if (alpha === null)
                return null;
        }
        var c = (1 - Math.abs(2 * lightness - 1)) * saturation;
        var x = c * (1 - Math.abs((hue / 60) % 2 - 1));
        var m = lightness - c / 2;
        var r = 0, g = 0, b = 0;
        if (hue < 60) {
            r = c;
            g = x;
        }
        else if (hue < 120) {
            r = x;
            g = c;
        }
        else if (hue < 180) {
            g = c;
            b = x;
        }
        else if (hue < 240) {
            g = x;
            b = c;
        }
        else if (hue < 300) {
            r = x;
            b = c;
        }
        else {
            r = c;
            b = x;
        }
        return formatRgbColor((r + m) * 255, (g + m) * 255, (b + m) * 255, alpha);
    }
    function parseColor(text) {
        var lower = text.toLowerCase();
        if (lower === 'currentcolor' || lower === 'transparent')
            return lower;
        if (CSS_COLOR_SET[lower] === true)
            return lower;
        if (text.charAt(0) === '#') {
            var hex = text.slice(1);
            if (!/^[0-9a-f]+$/i.test(hex))
                return null;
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
        if (match === null)
            return null;
        var name = match[1].toLowerCase();
        var inner = match[2].trim();
        if (inner.indexOf(',') === -1) {
            var slash = inner.split('/');
            if (slash.length > 2)
                return null;
            var channels = slash[0].trim().split(/\s+/);
            if (channels.length !== 3)
                return null;
            if (slash.length === 2)
                channels.push(slash[1].trim());
            inner = channels.join(', ');
        }
        if (name === 'rgb')
            return parseRgbFunction(inner, false, false);
        if (name === 'rgba')
            return parseRgbFunction(inner, true, false);
        if (name === 'hsl')
            return parseHslFunction(inner, false, false);
        return parseHslFunction(inner, true, false);
    }
    function namedColorToRgb(name) {
        if (COLOR_NAMES[name] !== undefined)
            return COLOR_NAMES[name];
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
            }
            catch (error) { }
        }
        return null;
    }
    function normalizeColor(raw) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        return parseColor(text);
    }
    function normalizePaint(raw, def) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        if (lower === 'none' || lower === 'context-fill' || lower === 'context-stroke') {
            return lower;
        }
        if (def && def.single) {
            var single = /^url\(\s*(.*?)\s*\)$/i.exec(text);
            if (single !== null && single[1] !== '')
                return 'url(' + single[1] + ')';
            return null;
        }
        var match = /^url\(\s*(.*?)\s*\)\s*(.*)$/i.exec(text);
        if (match !== null) {
            if (match[1] === '')
                return null;
            var rest = match[2].trim();
            if (rest === '')
                return 'url(' + match[1] + ')';
            var fallback = rest.toLowerCase() === 'none'
                ? 'none' : normalizeColor(rest);
            if (fallback === null)
                return null;
            return 'url(' + match[1] + ') ' + fallback;
        }
        return normalizeColor(text);
    }
    function normalizeDasharray(raw, mode, ctx) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        if (lower === 'none')
            return 'none';
        var parts = [];
        var current = '';
        var depth = 0;
        for (var cursor = 0; cursor < text.length; cursor++) {
            var ch = text.charAt(cursor);
            if (ch === '(')
                depth++;
            else if (ch === ')' && depth > 0)
                depth--;
            if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
                if (current !== '') {
                    parts.push(current);
                    current = '';
                }
                continue;
            }
            current += ch;
        }
        if (current !== '')
            parts.push(current);
        if (parts.length === 0)
            return null;
        var def = { kind: 'length', unitless: 'number', nonneg: true };
        var out = [];
        for (var index = 0; index < parts.length; index++) {
            var value = normalizeLength(def, parts[index], mode, ctx);
            if (value === null)
                return null;
            out.push(value);
        }
        return out.join(', ');
    }
    function normalizePaintOrder(raw) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (CMS_KEYWORDS[lower] === true)
            return lower;
        if (lower === 'normal')
            return 'normal';
        var parts = lower.split(/\s+/);
        var defaultOrder = ['fill', 'stroke', 'markers'];
        var seen = {};
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index];
            if (defaultOrder.indexOf(part) === -1 || seen[part] === true)
                return null;
            seen[part] = true;
        }
        var full = parts.slice();
        for (var d = 0; d < defaultOrder.length; d++) {
            if (seen[defaultOrder[d]] !== true)
                full.push(defaultOrder[d]);
        }
        for (var length = 1; length <= parts.length; length++) {
            var prefix = parts.slice(0, length);
            var expanded = prefix.slice();
            for (var e = 0; e < defaultOrder.length; e++) {
                if (prefix.indexOf(defaultOrder[e]) === -1)
                    expanded.push(defaultOrder[e]);
            }
            if (expanded.join(' ') === full.join(' '))
                return prefix.join(' ');
        }
        return full.join(' ');
    }
    function transformAngle(text) {
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
        if (match === null)
            return null;
        var value = Number(match[1]);
        var unit = (match[2] || 'deg').toLowerCase();
        if (!isFinite(value))
            return null;
        if (unit === 'rad')
            return value * 180 / Math.PI;
        if (unit === 'grad')
            return value * 0.9;
        if (unit === 'turn')
            return value * 360;
        return value;
    }
    function transformLength(text) {
        if (text === '0')
            return 0;
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px|in|cm|mm|q|pt|pc)?$/i.exec(text);
        if (match === null)
            return null;
        var value = Number(match[1]);
        if (!isFinite(value))
            return null;
        var unit = (match[2] || '').toLowerCase();
        if (unit === '' || unit === 'px')
            return value;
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
                if (values.every(isFinite))
                    next = values;
            }
            else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
                var tx = transformLength(args[0]);
                var ty = args.length === 2 ? transformLength(args[1]) : 0;
                if (tx !== null && ty !== null)
                    next = [1, 0, 0, 1, tx, ty];
            }
            else if (name === 'translatex' && args.length === 1) {
                var txOnly = transformLength(args[0]);
                if (txOnly !== null)
                    next = [1, 0, 0, 1, txOnly, 0];
            }
            else if (name === 'translatey' && args.length === 1) {
                var tyOnly = transformLength(args[0]);
                if (tyOnly !== null)
                    next = [1, 0, 0, 1, 0, tyOnly];
            }
            else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
                var sx = Number(args[0]);
                var sy = args.length === 2 ? Number(args[1]) : sx;
                if (isFinite(sx) && isFinite(sy))
                    next = [sx, 0, 0, sy, 0, 0];
            }
            else if (name === 'scalex' && args.length === 1) {
                var sxOnly = Number(args[0]);
                if (isFinite(sxOnly))
                    next = [sxOnly, 0, 0, 1, 0, 0];
            }
            else if (name === 'scaley' && args.length === 1) {
                var syOnly = Number(args[0]);
                if (isFinite(syOnly))
                    next = [1, 0, 0, syOnly, 0, 0];
            }
            else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
                var angle = transformAngle(args[0]);
                if (angle !== null) {
                    var radians = angle * Math.PI / 180;
                    var cos = Math.cos(radians), sin = Math.sin(radians);
                    next = [cos, sin, -sin, cos, 0, 0];
                    if (args.length === 3) {
                        var cx = transformLength(args[1]);
                        var cy = transformLength(args[2]);
                        if (cx === null || cy === null)
                            next = null;
                        else {
                            next = multiplyTransform([1, 0, 0, 1, cx, cy], multiplyTransform(next, [1, 0, 0, 1, -cx, -cy]));
                        }
                    }
                }
            }
            else if (name === 'skewx' && args.length === 1) {
                var ax = transformAngle(args[0]);
                if (ax !== null)
                    next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
            }
            else if (name === 'skewy' && args.length === 1) {
                var ay = transformAngle(args[0]);
                if (ay !== null)
                    next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
            }
            if (next === null)
                return null;
            matrix = multiplyTransform(matrix, next);
            found = true;
        }
        if (!found || rest !== '')
            return null;
        if (mode !== 'computed')
            return source;
        return 'matrix(' + fmtNum(matrix[0]) + ', ' + fmtNum(matrix[1]) + ', ' +
            fmtNum(matrix[2]) + ', ' + fmtNum(matrix[3]) + ', ' +
            fmtNum(matrix[4]) + ', ' + fmtNum(matrix[5]) + ')';
    }
    function normalizeSvgSpecified(name, raw, mode) {
        var def = SVG_DEFS[name];
        if (def === undefined)
            return String(raw).trim();
        var ctx = { fontSize: 16 };
        if (def.kind === 'raw')
            return String(raw).trim();
        if (def.kind === 'length')
            return normalizeLength(def, raw, mode, ctx);
        if (def.kind === 'alpha')
            return normalizeAlpha(raw, mode);
        if (def.kind === 'number')
            return normalizeNumber(def, raw, mode);
        if (name === 'text-decoration-line') {
            var tdParts = String(raw).trim().toLowerCase().split(/\s+/);
            if (tdParts.length === 1) {
                var tdSingle = tdParts[0];
                if (tdSingle === 'none' || tdSingle === 'spelling-error' ||
                    tdSingle === 'grammar-error')
                    return tdSingle;
            }
            var tdAllowed = { underline: true, overline: true, 'line-through': true,
                blink: true };
            var tdSeen = Object.create(null);
            for (var tdi = 0; tdi < tdParts.length; tdi++) {
                var tdWord = tdParts[tdi];
                if (tdAllowed[tdWord] !== true || tdSeen[tdWord] === true)
                    return null;
                tdSeen[tdWord] = true;
            }
            return tdParts.join(' ');
        }
        if (def.kind === 'enum')
            return normalizeEnum(def, raw);
        if (def.kind === 'paint')
            return normalizePaint(raw, null);
        if (def.kind === 'spacing') {
            var spacingParts = String(raw).trim().split(/\s+/);
            if (spacingParts.length < 1 || spacingParts.length > 2)
                return null;
            var spacingDef = { kind: 'length', unitless: 'number', nonneg: true };
            var spacingOut = [];
            for (var si = 0; si < spacingParts.length; si++) {
                var spacingItem = normalizeLength(spacingDef, spacingParts[si], mode, ctx);
                if (spacingItem === null)
                    return null;
                spacingOut.push(spacingItem);
            }
            return spacingOut.join(' ');
        }
        if (def.kind === 'marker')
            return normalizePaint(raw, { single: true });
        if (def.kind === 'dasharray')
            return normalizeDasharray(raw, mode, ctx);
        if (def.kind === 'paintOrder')
            return normalizePaintOrder(raw);
        if (def.kind === 'color')
            return normalizeColor(raw);
        if (def.kind === 'transform')
            return parseTransformList(raw, mode);
        if (def.kind === 'd') {
            var text = String(raw).trim();
            if (text.toLowerCase() === 'none')
                return 'none';
            if (mode === 'attribute')
                return text;
            var pathMatch = /^path\(\s*(['"])([\s\S]*)\1\s*\)$/i.exec(text);
            if (pathMatch === null)
                return null;
            var pathBody = pathMatch[2];
            if (typeof globalThis.__zipSvgPathSpecifiedString === 'function') {
                var canonical = globalThis.__zipSvgPathSpecifiedString(pathBody);
                if (canonical === null || canonical === undefined)
                    return null;
                pathBody = canonical;
            }
            return 'path("' + pathBody.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
        }
        return null;
    }
    var PROPERTIES = ('align-content align-items align-self alignment-baseline animation animation-composition ' +
        'animation-delay animation-direction animation-duration animation-fill-mode ' +
        'animation-iteration-count animation-name animation-play-state ' +
        'animation-timing-function background background-color ' +
        'background-image border border-bottom border-collapse border-color border-left ' +
        'border-bottom-width border-left-width border-right-width border-top-width ' +
        'block-size inline-size min-block-size max-block-size min-inline-size max-inline-size ' +
        'padding-block-start padding-block-end padding-inline-start padding-inline-end ' +
        'margin-block-start margin-block-end margin-inline-start margin-inline-end ' +
        'contain contain-intrinsic-inline-size contain-intrinsic-block-size ' +
        'border-radius border-right border-spacing border-style border-top border-width ' +
        'bottom box-shadow box-sizing break-after break-before break-inside box-decoration-break ' +
        'caption-side clear clip clip-path clip-rule color ' +
        'color-interpolation color-scheme column-count ' +
        'content-visibility ' +
        'baseline-source baseline-shift column-gap content cursor cx cy d direction display ' +
        'dominant-baseline empty-cells ' +
        'fill fill-opacity fill-rule filter flex flex-basis ' +
        'flex-direction flex-grow flex-shrink flex-wrap float flood-color flood-opacity ' +
        'font font-family font-feature-settings font-kerning font-size font-size-adjust ' +
        'font-stretch font-style font-variant font-variant-caps font-variant-east-asian ' +
        'font-variant-ligatures font-variant-numeric font-variant-position font-weight ' +
        'gap glyph-orientation-vertical grid grid-area grid-column grid-row ' +
        'height image-rendering inline-size isolation justify-content left letter-spacing ' +
        'lighting-color line-height link-parameters list-style ' +
        'list-style-type margin margin-bottom margin-left margin-right margin-top ' +
        'marker marker-end marker-mid marker-start max-height max-width min-height min-width ' +
        'mask object-fit opacity order outline ' +
        'orphans overflow overflow-x overflow-y padding padding-bottom padding-left ' +
        'padding-right padding-top paint-order path-length perspective pointer-events position ' +
        'quotes r resize scale ' +
        'right row-gap rx ry shape-margin shape-rendering ' +
        'stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset ' +
        'stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width ' +
        'table-layout text-align text-align-all text-align-last text-anchor text-decoration ' +
        'text-decoration-color text-decoration-line text-decoration-style text-indent ' +
        'text-orientation text-overflow text-rendering text-shadow text-transform top transform ' +
        'math-depth math-shift math-style ' +
        'transform-box transform-origin transition transition-behavior transition-delay ' +
        'transition-duration transition-property transition-timing-function ' +
        'user-select vector-effect vertical-align visibility ' +
        'unicode-bidi white-space white-space-collapse widows width word-break word-spacing word-wrap ' +
        'alignment-baseline writing-mode x y z-index zoom list-style-position counter-set shape-outside text-emphasis-style text-emphasis-color text-emphasis-position backdrop-filter mix-blend-mode line-clamp anchor-name position-anchor position-area position-try-fallbacks position-try position-visibility anchor-scope hyphens text-combine-upright text-decoration-inset dominant-baseline column-span scrollbar-gutter scrollbar-width ' +
        'border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius flex-line-count column-width column-height column-wrap border-shape corner-shape corner-top-left-shape corner-top-right-shape corner-bottom-right-shape corner-bottom-left-shape -webkit-line-clamp -webkit-box-orient -webkit-box-direction -webkit-box-align -webkit-box-pack -webkit-box-flex ' +
        'rule rule-color rule-style rule-width row-rule row-rule-color row-rule-style row-rule-width ' +
        'column-rule column-rule-color column-rule-style column-rule-width rule-break rule-overlap ' +
        'row-rule-break column-rule-break row-rule-inset row-rule-inset-start row-rule-inset-end ' +
        'column-rule-inset column-rule-inset-start column-rule-inset-end ' +
        'row-rule-inset-cap-start row-rule-inset-cap-end row-rule-inset-junction-start row-rule-inset-junction-end ' +
        'column-rule-inset-cap-start column-rule-inset-cap-end column-rule-inset-junction-start column-rule-inset-junction-end ' +
        'caret-color accent-color text-decoration-thickness text-underline-offset text-emphasis ' +
        'text-emphasis-color text-emphasis-position text-emphasis-style ' +
        '-webkit-text-fill-color -webkit-text-stroke-color -webkit-text-stroke-width ' +
        'background-clip background-origin background-repeat background-size background-position background-attachment').split(' ');
    var NAME = /^(--[a-z0-9_-]+|-?-?[a-z][a-z0-9-]*)$/;
    function isName(name) {
        return NAME.test(name);
    }
    function toUnsignedLong(value) {
        var number = Number(value);
        if (!isFinite(number) || number <= 0) {
            return 0;
        }
        return Math.floor(number);
    }
    function elementOf(target) {
        var element = ELEMENTS.get(target);
        if (element === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return element;
    }
    function requireElement(node) {
        if (!node || node.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        return node;
    }
    function camelCase(name) {
        return name.replace(/-([a-z])/g, function (_match, letter) {
            return letter.toUpperCase();
        });
    }
    function dashedName(name) {
        return name.replace(/[A-Z]/g, function (letter) {
            return '-' + letter.toLowerCase();
        });
    }
    function parse(text) {
        var items = [];
        var source = String(text).replace(/\/\*[\s\S]*?\*\//g, '');
        var parts = source.split(';');
        var index;
        for (index = 0; index < parts.length; index++) {
            var part = parts[index].trim();
            if (part === '') {
                continue;
            }
            var colon = part.indexOf(':');
            if (colon < 1) {
                continue;
            }
            var name = part.slice(0, colon).trim().toLowerCase();
            if (!isName(name)) {
                continue;
            }
            var value = part.slice(colon + 1).trim();
            var important = false;
            var bang = value.toLowerCase().lastIndexOf('!important');
            if (bang !== -1 && value.slice(bang + 10).trim() === '') {
                important = true;
                value = value.slice(0, bang).trim();
            }
            if (value === '') {
                continue;
            }
            put(items, name, value, important);
        }
        return items;
    }
    function put(items, name, value, important) {
        var index;
        for (index = 0; index < items.length; index++) {
            if (items[index].name === name) {
                items[index].value = value;
                items[index].important = important;
                return;
            }
        }
        items.push({ name: name, value: value, important: important });
    }
    function find(items, name) {
        var index;
        for (index = 0; index < items.length; index++) {
            if (items[index].name === name) {
                return index;
            }
        }
        return -1;
    }
    function serializeOne(item) {
        return item.name + ': ' + item.value + (item.important ? ' !important' : '') + ';';
    }
    function serialize(items) {
        var parts = [];
        var index;
        for (index = 0; index < items.length; index++) {
            parts.push(serializeOne(items[index]));
        }
        return parts.join(' ');
    }
    function textOf(element) {
        // Only the null-namespace `style` attribute is inline style; a namespaced
        // attribute of the same name stays out of it.
        var text = (globalThis.__zipGetAttributeNS !== undefined
            ? globalThis.__zipGetAttributeNS(element, '', 'style')
            : globalThis.__zipAttributeGet(element, 'style', false));
        if (text === null)
            return '';
        if (element !== null && element !== undefined &&
            typeof element.__zipCSPBlockedStyleAttr === 'string' &&
            element.__zipCSPBlockedStyleAttr === text) {
            return '';
        }
        return text;
    }
    // A computed declaration always carries `display`, `visibility` and `color`,
    // taken from the inline style first, then from an ancestor, then from the
    // defaults of the element.
    var INLINE_TAGS = {
        span: true, a: true, em: true, strong: true, b: true, i: true, u: true,
        s: true, small: true, big: true, code: true, kbd: true, samp: true,
        var: true, cite: true, q: true, abbr: true, time: true, label: true,
        sub: true, sup: true, mark: true, bdi: true, bdo: true, br: true,
        wbr: true, img: true, input: true, select: true, textarea: true,
        button: true, output: true, meter: true, progress: true, canvas: true,
        iframe: true, object: true, embed: true, video: true, audio: true, map: true,
        font: true, tt: true, del: true, ins: true
    };
    var NO_DISPLAY_TAGS = {
        head: true, script: true, style: true, meta: true, link: true, title: true,
        template: true, base: true, param: true, source: true, track: true,
        datalist: true, area: true, noscript: true
    };
    // `hidden=until-found` keeps the box and hides its content instead.
    function hiddenUntilFound(element) {
        if (typeof element.getAttribute !== 'function')
            return false;
        var value = element.getAttribute('hidden');
        return value !== null && String(value).toLowerCase() === 'until-found';
    }
    var SVG_INLINE_DISPLAY = {
        defs: true, title: true, desc: true, metadata: true, symbol: true,
        marker: true, clippath: true, mask: true, lineargradient: true,
        radialgradient: true, pattern: true, script: true, style: true
    };
    function defaultDisplay(element) {
        if (typeof element.hasAttribute === 'function' && element.hasAttribute('hidden') &&
            !hiddenUntilFound(element)) {
            return 'none';
        }
        var tag = String(element.localName || '').toLowerCase();
        if (element.namespaceURI === MATHML_NS) {
            if (tag === 'annotation' || tag === 'annotation-xml')
                return 'none';
            var mathParent = element.parentNode;
            if (isMathmlElement(mathParent)) {
                var parentTag = String(mathParent.localName || '').toLowerCase();
                if (parentTag === 'semantics' || parentTag === 'maction') {
                    if (childElementIndex(mathParent, element) > 0)
                        return 'none';
                    return 'block math';
                }
            }
            if (tag === 'math') {
                var mathDisplay = typeof element.getAttribute === 'function'
                    ? element.getAttribute('display') : null;
                if (mathDisplay !== null && mathDisplay !== undefined &&
                    String(mathDisplay).trim().toLowerCase() === 'block')
                    return 'block';
                return 'inline';
            }
            return 'inline';
        }
        if (element.namespaceURI === SVG_NS && SVG_INLINE_DISPLAY[tag] === true) {
            return 'inline';
        }
        if (NO_DISPLAY_TAGS[tag] === true)
            return 'none';
        var hasPopoverAttribute = typeof element.hasAttribute === 'function' &&
            element.hasAttribute('popover');
        if (tag === 'dialog') {
            if (typeof element.hasAttribute === 'function' && element.hasAttribute('open')) {
                return 'block';
            }
            if (hasPopoverAttribute) {
                try {
                    if (typeof element.matches === 'function' &&
                        element.matches(':popover-open') === true)
                        return 'block';
                }
                catch (error) { }
            }
            return 'none';
        }
        if (hasPopoverAttribute) {
            try {
                if (typeof element.matches === 'function' &&
                    element.matches(':popover-open') === true) {
                    return INLINE_TAGS[tag] === true ? 'inline' : 'block';
                }
            }
            catch (error) { }
            return 'none';
        }
        if (tag === 'ruby')
            return 'ruby';
        if (tag === 'rt')
            return 'ruby-text';
        if (INLINE_TAGS[tag] === true)
            return 'inline';
        return 'block';
    }
    function inherited(element, name, fallback) {
        var node = element;
        for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
            if (node.nodeType !== 1)
                break;
            var items = parse(textOf(node));
            var position = find(items, name);
            if (position !== -1 && items[position].value !== 'inherit') {
                return items[position].value;
            }
            node = node.parentNode;
        }
        return fallback;
    }
    // The width and height of a canvas are its content attributes, parsed as
    // non-negative integers, and the computed value is that size in CSS pixels.
    // A missing attribute gives the default canvas size; an attribute that does
    // not start with digits gives zero.
    function canvasDimension(element, name, fallback) {
        var text = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
        if (text === null || text === undefined)
            return fallback;
        var value = String(text);
        var index = 0;
        while (index < value.length) {
            var space = value.charCodeAt(index);
            if (space === 32 || space === 9 || space === 10 || space === 12 || space === 13) {
                index++;
            }
            else {
                break;
            }
        }
        if (value.charAt(index) === '+')
            index++;
        var start = index;
        while (index < value.length) {
            var code = value.charCodeAt(index);
            if (code < 48 || code > 57)
                break;
            index++;
        }
        if (index === start)
            return 0;
        var number = Number(value.slice(start, index));
        return isFinite(number) ? number : 0;
    }
    var COUNTER_STYLE_FORBIDDEN = [
        'initial', 'inherit', 'unset', 'revert', 'revert-layer', 'default',
        'none', 'decimal', 'disc', 'circle', 'square', 'disclosure-open',
        'disclosure-closed'
    ];
    var COUNTER_STYLE_PREDEFINED = [
        'decimal-leading-zero', 'arabic-indic', 'armenian', 'upper-armenian',
        'lower-armenian', 'bengali', 'cambodian', 'khmer', 'cjk-decimal',
        'devanagari', 'georgian', 'gujarati', 'gurmukhi', 'hebrew', 'kannada',
        'lao', 'malayalam', 'mongolian', 'myanmar', 'oriya', 'persian',
        'lower-roman', 'upper-roman', 'tamil', 'telugu', 'thai', 'tibetan',
        'lower-alpha', 'lower-latin', 'upper-alpha', 'upper-latin', 'lower-greek',
        'hiragana', 'hiragana-iroha', 'katakana', 'katakana-iroha', 'cjk-earthly-branch',
        'cjk-heavenly-stem', 'japanese-informal', 'japanese-formal',
        'korean-hangul-formal', 'korean-hanja-informal', 'korean-hanja-formal',
        'simp-chinese-informal', 'simp-chinese-formal', 'trad-chinese-informal',
        'trad-chinese-formal', 'ethiopic-numeric'
    ];
    function counterStyleIdent(word) {
        return /^--?[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word) ||
            /^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word);
    }
    function parseCounterSymbols(text) {
        var source = String(text);
        var symbols = [];
        var index = 0;
        while (index < source.length) {
            while (index < source.length && /\s/.test(source.charAt(index)))
                index++;
            if (index >= source.length)
                break;
            var ch = source.charAt(index);
            if (ch === '"' || ch === "'") {
                var quote = ch;
                var start = index;
                index++;
                var closed = false;
                while (index < source.length) {
                    var code = source.charAt(index);
                    if (code === '\\') {
                        index += 2;
                        continue;
                    }
                    if (code === quote) {
                        closed = true;
                        index++;
                        break;
                    }
                    index++;
                }
                if (!closed)
                    return null;
                symbols.push(source.slice(start, index));
                continue;
            }
            var begin = index;
            while (index < source.length && !/\s/.test(source.charAt(index)))
                index++;
            var word = source.slice(begin, index);
            if (!counterStyleIdent(word))
                return null;
            symbols.push(word);
        }
        return symbols.length === 0 ? null : symbols;
    }
    function parseCounterSystem(text) {
        var value = String(text).trim().replace(/\s+/g, ' ');
        if (/^(cyclic|numeric|alphabetic|symbolic|additive)$/i.test(value)) {
            return value.toLowerCase();
        }
        var fixed = /^fixed(?:\s+([+-]?\d+))?$/i.exec(value);
        if (fixed !== null) {
            return fixed[1] === undefined ? 'fixed' : 'fixed ' + String(parseInt(fixed[1], 10));
        }
        var ext = /^extends\s+(\S+)$/i.exec(value);
        if (ext !== null) {
            var target = ext[1];
            var lower = target.toLowerCase();
            if (!counterStyleIdent(target) ||
                COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1)
                return null;
            if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1)
                target = lower;
            return 'extends ' + target;
        }
        return null;
    }
    function parseCounterAdditive(text) {
        var parts = String(text).split(',');
        var entries = [];
        var previous = null;
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index].trim();
            if (part === '')
                return null;
            var match = /^([+-]?\d+)\s+(.+)$/.exec(part);
            if (match === null)
                return null;
            var weight = parseInt(match[1], 10);
            if (weight < 0)
                return null;
            if (previous !== null && weight >= previous)
                return null;
            previous = weight;
            var symbols = parseCounterSymbols(match[2]);
            if (symbols === null || symbols.length !== 1)
                return null;
            entries.push(weight + ' ' + symbols[0]);
        }
        return entries.length === 0 ? null : entries.join(', ');
    }
    function parseCounterRange(text) {
        var value = String(text).trim();
        if (/^auto$/i.test(value))
            return 'auto';
        var parts = value.split(',');
        var out = [];
        for (var index = 0; index < parts.length; index++) {
            var words = parts[index].trim().split(/\s+/);
            if (words.length !== 2)
                return null;
            var first = /^[+-]?\d+$/.test(words[0]) ? parseInt(words[0], 10) : null;
            if (first === null)
                return null;
            var second;
            if (/^[+-]?\d+$/.test(words[1])) {
                second = parseInt(words[1], 10);
            }
            else if (/^infinity$/i.test(words[1])) {
                second = Infinity;
            }
            else {
                return null;
            }
            if (second < first)
                return null;
            out.push(first + ' ' + (second === Infinity ? 'infinity' : String(second)));
        }
        return out.length === 0 ? null : out.join(', ');
    }
    function parseCounterPad(text) {
        var match = /^([+-]?\d+)\s+(.+)$/.exec(String(text).trim());
        if (match === null)
            return null;
        var length = parseInt(match[1], 10);
        if (length < 0)
            return null;
        var symbols = parseCounterSymbols(match[2]);
        if (symbols === null || symbols.length !== 1)
            return null;
        return length + ' ' + symbols[0];
    }
    function parseCounterNegative(text) {
        var symbols = parseCounterSymbols(text);
        if (symbols === null || symbols.length > 2)
            return null;
        return symbols.join(' ');
    }
    function parseCounterFallback(text) {
        var value = String(text).trim();
        if (!counterStyleIdent(value))
            return null;
        var lower = value.toLowerCase();
        if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1)
            return null;
        if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1)
            return lower;
        return value;
    }
    function counterStyleSystemName(value) {
        if (value === undefined || value === '')
            return '';
        return String(value).trim().split(/\s+/)[0].toLowerCase();
    }
    function syncCounterRule(rule) {
        var sheet = rule.__zipSheet;
        if (sheet === undefined || SHEETS === undefined)
            return;
        var state = SHEETS.get(sheet);
        if (state === undefined || state.ownerNode === undefined || state.ownerNode === null)
            return;
        var parts = [];
        for (var index = 0; index < state.rules.length; index++) {
            if (state.rules[index] && typeof state.rules[index].cssText === 'string') {
                parts.push(state.rules[index].cssText);
            }
        }
        state.ownerNode.textContent = parts.join('\n');
    }
    function makeCounterStyleRule(name, body) {
        var rule = Object.create(CSSCounterStyleRule.prototype);
        var data = {
            name: String(name).trim(), system: '', symbols: '', additiveSymbols: '',
            negative: '', prefix: '', suffix: '', range: '', pad: '', fallback: '',
            speakAs: ''
        };
        Object.defineProperty(rule, '__zipCounter', { value: data, configurable: true });
        var declarations = parse(String(body));
        for (var index = 0; index < declarations.length; index++) {
            var item = declarations[index];
            if (item === null || item === undefined || item.important === true)
                continue;
            var property = String(item.name).toLowerCase();
            var value = String(item.value).trim();
            if (property === 'system')
                data.system = parseCounterSystem(value) || data.system;
            else if (property === 'symbols')
                data.symbols = parseCounterSymbols(value) ? parseCounterSymbols(value).join(' ') : data.symbols;
            else if (property === 'additive-symbols')
                data.additiveSymbols = parseCounterAdditive(value) || data.additiveSymbols;
            else if (property === 'negative')
                data.negative = parseCounterNegative(value) || data.negative;
            else if (property === 'prefix') {
                var prefix = parseCounterSymbols(value);
                if (prefix && prefix.length === 1)
                    data.prefix = prefix[0];
            }
            else if (property === 'suffix') {
                var suffix = parseCounterSymbols(value);
                if (suffix && suffix.length === 1)
                    data.suffix = suffix[0];
            }
            else if (property === 'range')
                data.range = parseCounterRange(value) || data.range;
            else if (property === 'pad')
                data.pad = parseCounterPad(value) || data.pad;
            else if (property === 'fallback')
                data.fallback = parseCounterFallback(value) || data.fallback;
            else if (property === 'speak-as')
                data.speakAs = value;
        }
        return rule;
    }
    function CSSCounterStyleRule() {
        throw new TypeError('Illegal constructor');
    }
    function counterData(rule) {
        if (rule === null || typeof rule !== 'object' || rule.__zipCounter === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return rule.__zipCounter;
    }
    function counterGetter(property, key) {
        return function () { return counterData(this)[key || property]; };
    }
    Object.defineProperty(CSSCounterStyleRule.prototype, Symbol.toStringTag, {
        value: 'CSSCounterStyleRule', configurable: true
    });
    Object.defineProperty(CSSCounterStyleRule.prototype, 'name', {
        get: counterGetter('name'),
        set: function (value) {
            var data = counterData(this);
            var text = String(value).trim();
            if (!counterStyleIdent(text))
                return;
            var lower = text.toLowerCase();
            if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1)
                return;
            data.name = COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1 ? lower : text;
            syncCounterRule(this);
        },
        enumerable: true, configurable: true
    });
    var COUNTER_DESCRIPTORS = [
        ['system', 'system'], ['symbols', 'symbols'],
        ['additiveSymbols', 'additive-symbols'], ['negative', 'negative'],
        ['prefix', 'prefix'], ['suffix', 'suffix'], ['range', 'range'],
        ['pad', 'pad'], ['fallback', 'fallback'], ['speakAs', 'speak-as']
    ];
    for (var counterIndex = 0; counterIndex < COUNTER_DESCRIPTORS.length; counterIndex++) {
        (function (key, cssName) {
            var parseValue;
            if (key === 'system') {
                parseValue = function (value, data) {
                    var parsed = parseCounterSystem(value);
                    if (parsed === null)
                        return null;
                    if (data.system !== '' &&
                        counterStyleSystemName(parsed) !== counterStyleSystemName(data.system))
                        return null;
                    return parsed;
                };
            }
            else if (key === 'symbols') {
                parseValue = function (value, data) {
                    var symbols = parseCounterSymbols(value);
                    if (symbols === null)
                        return null;
                    var system = counterStyleSystemName(data.system);
                    if ((system === 'alphabetic' || system === 'numeric' ||
                        system === 'symbolic') && symbols.length < 2)
                        return null;
                    return symbols.join(' ');
                };
            }
            else if (key === 'additiveSymbols') {
                parseValue = parseCounterAdditive;
            }
            else if (key === 'negative') {
                parseValue = parseCounterNegative;
            }
            else if (key === 'range') {
                parseValue = parseCounterRange;
            }
            else if (key === 'pad') {
                parseValue = parseCounterPad;
            }
            else if (key === 'fallback') {
                parseValue = parseCounterFallback;
            }
            else if (key === 'speakAs') {
                parseValue = function (value) { return value.trim() === '' ? null : value.trim(); };
            }
            else {
                parseValue = function (value) {
                    var symbols = parseCounterSymbols(value);
                    if (symbols === null || symbols.length !== 1)
                        return null;
                    return symbols[0];
                };
            }
            function getter() { return counterData(this)[key]; }
            function setter(value) {
                var data = counterData(this);
                var parsed = parseValue(String(value), data);
                if (parsed === null || parsed === undefined)
                    return;
                data[key] = parsed;
                syncCounterRule(this);
            }
            Object.defineProperty(CSSCounterStyleRule.prototype, key, {
                get: getter, set: setter, enumerable: true, configurable: true
            });
            void cssName;
        })(COUNTER_DESCRIPTORS[counterIndex][0], COUNTER_DESCRIPTORS[counterIndex][1]);
    }
    Object.defineProperty(CSSCounterStyleRule.prototype, 'cssText', {
        get: function () {
            var data = counterData(this);
            var parts = [];
            for (var index = 0; index < COUNTER_DESCRIPTORS.length; index++) {
                var key = COUNTER_DESCRIPTORS[index][0];
                var cssName = COUNTER_DESCRIPTORS[index][1];
                if (data[key] !== '' && data[key] !== undefined) {
                    parts.push(cssName + ': ' + data[key] + ';');
                }
            }
            return '@counter-style ' + data.name + ' { ' + parts.join(' ') + ' }';
        },
        set: function (value) {
            var data = counterData(this);
            var text = String(value);
            var match = /^@counter-style\s+(\S+)\s*\{([\s\S]*)\}\s*$/.exec(text.trim());
            if (match === null)
                return;
            var replacement = makeCounterStyleRule(match[1], match[2]);
            var parsed = replacement.__zipCounter;
            for (var key in parsed)
                data[key] = parsed[key];
            syncCounterRule(this);
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSCounterStyleRule.prototype, 'type', {
        value: 11, enumerable: true, configurable: true
    });
    globalThis.CSSCounterStyleRule = CSSCounterStyleRule;
    // Splits a stylesheet into top-level rules. Nested blocks of an at-rule are
    // kept in the text of that rule; the selectors and declarations of plain
    // rules are parsed on demand.
    function parseRules(text) {
        var source = String(text);
        var rules = [];
        var index = 0;
        var length = source.length;
        while (index < length) {
            while (index < length) {
                var ch = source.charCodeAt(index);
                if (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13) {
                    index++;
                }
                else if (source.slice(index, index + 2) === '/*') {
                    var closeComment = source.indexOf('*/', index + 2);
                    index = closeComment === -1 ? length : closeComment + 2;
                }
                else {
                    break;
                }
            }
            if (index >= length)
                break;
            var start = index;
            var quote = '';
            while (index < length) {
                var code = source.charAt(index);
                if (quote !== '') {
                    if (code === '\\') {
                        index += 2;
                        continue;
                    }
                    if (code === quote)
                        quote = '';
                    index++;
                    continue;
                }
                if (code === '"' || code === "'") {
                    quote = code;
                    index++;
                    continue;
                }
                if (source.slice(index, index + 2) === '/*') {
                    var nextComment = source.indexOf('*/', index + 2);
                    index = nextComment === -1 ? length : nextComment + 2;
                    continue;
                }
                if (code === '{' || code === ';')
                    break;
                index++;
            }
            if (index >= length)
                break;
            if (source.charAt(index) === ';') {
                var semiPrelude = source.slice(start, index).trim();
                if (/^@import\b/i.test(semiPrelude)) {
                    rules.push({ importPrelude: semiPrelude });
                }
                index++;
                continue;
            }
            var prelude = source.slice(start, index).trim();
            var bodyStart = index + 1;
            var depth = 1;
            index = bodyStart;
            quote = '';
            while (index < length && depth > 0) {
                var bodyCode = source.charAt(index);
                if (quote !== '') {
                    if (bodyCode === '\\') {
                        index += 2;
                        continue;
                    }
                    if (bodyCode === quote)
                        quote = '';
                    index++;
                    continue;
                }
                if (bodyCode === '"' || bodyCode === "'") {
                    quote = bodyCode;
                    index++;
                    continue;
                }
                if (source.slice(index, index + 2) === '/*') {
                    var bodyComment = source.indexOf('*/', index + 2);
                    index = bodyComment === -1 ? length : bodyComment + 2;
                    continue;
                }
                if (bodyCode === '{')
                    depth++;
                else if (bodyCode === '}')
                    depth--;
                index++;
            }
            var bodyEnd = depth === 0 ? index - 1 : length;
            var body = source.slice(bodyStart, bodyEnd);
            var counterMatch = /^@counter-style\s+(\S+)\s*$/i.exec(prelude);
            if (counterMatch !== null) {
                rules.push(makeCounterStyleRule(counterMatch[1], body));
            }
            else if (prelude !== '' && prelude.charAt(0) !== '@') {
                rules.push({
                    selectorText: prelude,
                    cssText: prelude + ' {' + body + '}',
                    declarations: parse(body)
                });
            }
        }
        return rules;
    }
    function ruleList(rules) {
        var list = {
            length: rules.length,
            item: function (index) {
                var position = toUnsignedLong(index);
                return position >= rules.length ? null : rules[position];
            }
        };
        Object.defineProperty(list, Symbol.iterator, {
            value: function () { return rules[Symbol.iterator](); },
            configurable: true
        });
        for (var index = 0; index < rules.length; index++) {
            Object.defineProperty(list, index, {
                value: rules[index], enumerable: true, configurable: true
            });
        }
        return list;
    }
    function CSSImportRule() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(CSSImportRule.prototype, Symbol.toStringTag, {
        value: 'CSSImportRule', configurable: true
    });
    Object.defineProperty(CSSImportRule.prototype, 'styleSheet', {
        get: function () {
            if (this.__zipImportSheet === undefined)
                throw new TypeError('Illegal invocation');
            return this.__zipImportSheet;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSImportRule.prototype, 'href', {
        get: function () {
            if (this.__zipImportHref === undefined)
                throw new TypeError('Illegal invocation');
            return this.__zipImportHref;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSImportRule.prototype, 'media', {
        get: function () {
            if (this.__zipImportSheet === undefined)
                throw new TypeError('Illegal invocation');
            var parts = ['all'];
            var list = {
                length: 1,
                item: function (index) {
                    var position = toUnsignedLong(index);
                    return position < parts.length ? parts[position] : '';
                }
            };
            list.mediaText = 'all';
            return list;
        },
        enumerable: true, configurable: true
    });
    globalThis.CSSImportRule = CSSImportRule;
    function StyleSheet() {
        throw new TypeError('Illegal constructor');
    }
    globalThis.StyleSheet = StyleSheet;
    function CSSStyleSheet() {
        throw new TypeError('Illegal constructor');
    }
    Object.setPrototypeOf(CSSStyleSheet.prototype, StyleSheet.prototype);
    Object.defineProperty(CSSStyleSheet.prototype, Symbol.toStringTag, {
        value: 'CSSStyleSheet', configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
        get: function () {
            var rules = SHEETS.get(this);
            if (rules === undefined) {
                throw new TypeError('Illegal invocation');
            }
            if (rules.list === undefined) {
                rules.list = ruleList(rules.rules);
            }
            return rules.list;
        },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'ownerRule', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.ownerRule === undefined ? null : state.ownerRule;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'insertRule', {
        value: function (ruleText, index) {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            var parsed = parseRules(String(ruleText));
            var position = index === undefined ? 0 : toUnsignedLong(index);
            if (position > state.rules.length) {
                throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
            }
            var inserted = [];
            for (var ri = 0; ri < parsed.length; ri++) {
                if (parsed[ri].__zipCounter !== undefined) {
                    Object.defineProperty(parsed[ri], '__zipSheet', {
                        value: this, configurable: true
                    });
                }
                else {
                    Object.defineProperty(parsed[ri], 'type', {
                        value: 1, enumerable: true, configurable: true
                    });
                }
                inserted.push(parsed[ri]);
            }
            if (inserted.length === 0)
                return position;
            var args = [position, 0].concat(inserted);
            Array.prototype.splice.apply(state.rules, args);
            state.list = undefined;
            return position;
        },
        writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
        value: function (index) {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            var position = toUnsignedLong(index);
            if (position >= state.rules.length) {
                throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
            }
            state.rules.splice(position, 1);
            state.list = undefined;
        },
        writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'type', {
        get: function () {
            if (SHEETS.get(this) === undefined)
                throw new TypeError('Illegal invocation');
            return 'text/css';
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'disabled', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.disabled === true;
        },
        set: function (value) {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            state.disabled = Boolean(value);
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'ownerNode', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.ownerNode === undefined ? null : state.ownerNode;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'parentStyleSheet', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.parentStyleSheet === undefined ? null : state.parentStyleSheet;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'href', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.href === undefined ? null : state.href;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'title', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            return state.title === undefined ? null : state.title;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(CSSStyleSheet.prototype, 'media', {
        get: function () {
            var state = SHEETS.get(this);
            if (state === undefined)
                throw new TypeError('Illegal invocation');
            var value = state.mediaValue === undefined ? 'all' : state.mediaValue;
            var parts = String(value).split(',').map(function (part) { return part.trim(); });
            var list = {
                length: parts.length,
                item: function (index) {
                    var position = toUnsignedLong(index);
                    return position < parts.length ? parts[position] : '';
                }
            };
            for (var mi = 0; mi < parts.length; mi++) {
                Object.defineProperty(list, mi, { value: parts[mi], enumerable: true, configurable: true });
            }
            list.mediaText = value;
            return list;
        },
        enumerable: true, configurable: true
    });
    globalThis.CSSStyleSheet = CSSStyleSheet;
    globalThis.__zipDocumentStyleSheets = function (document) {
        var nodes = document && typeof document.querySelectorAll === 'function'
            ? document.querySelectorAll('style,link') : [];
        var sheets = [];
        for (var si = 0; si < nodes.length; si++) {
            var node = nodes[si];
            var sheet = null;
            if (node.localName === 'style') {
                sheet = styleSheetFor(node);
            }
            else if (node.localName === 'link' && linkActive(node)) {
                sheet = LINK_SHEETS.get(node);
                if (sheet === undefined)
                    sheet = null;
            }
            if (sheet !== null)
                sheets.push(sheet);
        }
        sheets.item = function (index) {
            var position = toUnsignedLong(index);
            return position < sheets.length ? sheets[position] : null;
        };
        return sheets;
    };
    function makeSheet(text) {
        var sheet = Object.create(CSSStyleSheet.prototype);
        var rawRules = parseRules(text);
        var rules = [];
        for (var index = 0; index < rawRules.length; index++) {
            var rawRule = rawRules[index];
            if (rawRule.importPrelude !== undefined) {
                var importMatch = /^@import\s+(?:url\(\s*)?(['"]?)([^'\"\)\s]+)\1/i.exec(rawRule.importPrelude);
                if (importMatch === null)
                    continue;
                var importHref = importMatch[2];
                var importRule = Object.create(CSSImportRule.prototype);
                var importSheet = Object.create(CSSStyleSheet.prototype);
                Object.defineProperty(importRule, 'type', { value: 3, enumerable: true, configurable: true });
                Object.defineProperty(importRule, 'cssText', {
                    value: rawRule.importPrelude + ';', enumerable: true, configurable: true
                });
                Object.defineProperty(importRule, '__zipImportSheet', {
                    value: importSheet, configurable: true
                });
                Object.defineProperty(importRule, '__zipImportHref', {
                    value: importHref, configurable: true
                });
                SHEETS.set(importSheet, {
                    rules: [], disabled: false, ownerNode: null, href: importHref,
                    title: null, mediaValue: 'all', parentStyleSheet: sheet,
                    ownerRule: importRule
                });
                rules.push(importRule);
                continue;
            }
            if (rawRule.__zipCounter !== undefined) {
                Object.defineProperty(rawRule, '__zipSheet', {
                    value: sheet, configurable: true
                });
                rules.push(rawRule);
                continue;
            }
            Object.defineProperty(rawRule, 'type', {
                value: 1, enumerable: true, configurable: true
            });
            rules.push(rawRule);
        }
        SHEETS.set(sheet, { rules: rules, disabled: false, ownerNode: null,
            href: null, title: null, mediaValue: 'all', parentStyleSheet: null,
            ownerRule: null });
        return sheet;
    }
    function styleElementBlockedByCSP(element) {
        return element !== null && element !== undefined &&
            element.__zipCSPBlockedStyle === true;
    }
    function styleElementTypeIsCss(element) {
        if (styleElementBlockedByCSP(element))
            return false;
        var raw = typeof element.getAttribute === 'function'
            ? element.getAttribute('type') : null;
        if (raw === null || raw === undefined || String(raw).trim() === '')
            return true;
        return String(raw).trim().toLowerCase() === 'text/css';
    }
    function mediaQueryMatches(query) {
        var text = String(query).trim().toLowerCase();
        if (text === '' || text === 'all' || text === 'screen' || text === 'only screen') {
            return true;
        }
        if (text.slice(0, 4) === 'not ')
            return !mediaQueryMatches(text.slice(4));
        if (text.slice(0, 5) === 'only ')
            text = text.slice(5).trim();
        if (text === 'all' || text === 'screen')
            return true;
        if (text.slice(0, 7) === 'screen ')
            return true;
        if (text.slice(0, 4) === 'all ')
            return true;
        return false;
    }
    function styleMediaMatches(element) {
        var raw = typeof element.getAttribute === 'function'
            ? element.getAttribute('media') : null;
        if (raw === null || raw === undefined || String(raw).trim() === '')
            return true;
        var queries = String(raw).split(',');
        for (var index = 0; index < queries.length; index++) {
            if (mediaQueryMatches(queries[index]))
                return true;
        }
        return false;
    }
    function styleSheetFor(element) {
        if (element.isConnected !== true) {
            return null;
        }
        if (element.__zipStylePending === true) {
            return null;
        }
        if (!styleElementTypeIsCss(element))
            return null;
        var text = typeof element.textContent === 'string' ? element.textContent : '';
        var media = typeof element.getAttribute === 'function'
            ? (element.getAttribute('media') || '') : '';
        var cached = STYLE_SHEETS.get(element);
        if (cached !== undefined && cached.text === text && cached.media === media) {
            return cached.sheet;
        }
        var sheet = makeSheet(text);
        SHEETS.get(sheet).ownerNode = element;
        SHEETS.get(sheet).title = element.getAttribute('title') || '';
        SHEETS.get(sheet).mediaValue = media === '' ? 'all' : media;
        STYLE_SHEETS.set(element, { text: text, media: media, sheet: sheet });
        return sheet;
    }
    function relTokens(element) {
        var raw = typeof element.getAttribute === 'function'
            ? element.getAttribute('rel') : null;
        if (raw === null || raw === undefined)
            return [];
        return String(raw).toLowerCase().split(/[\t\n\f\r ]+/).filter(function (token) {
            return token !== '';
        });
    }
    function isStylesheetLink(element) {
        return relTokens(element).indexOf('stylesheet') !== -1;
    }
    function isAlternateLink(element) {
        return relTokens(element).indexOf('alternate') !== -1;
    }
    function linkActive(element) {
        if (element.isConnected !== true || !isStylesheetLink(element)) {
            return false;
        }
        if (!isAlternateLink(element)) {
            return true;
        }
        var title = element.getAttribute('title');
        var name = title === null || title === undefined ? '' : String(title).trim();
        if (name === '')
            return false;
        var document_ = element.ownerDocument || globalThis.document;
        return document_ !== null && document_ !== undefined &&
            document_.__zipDefaultStyleTitle === name;
    }
    function linkCssText(element) {
        var href = typeof element.getAttribute === 'function'
            ? element.getAttribute('href') : null;
        if (href === null || href === undefined)
            return '';
        var value = String(href).trim();
        if (value.slice(0, 5).toLowerCase() !== 'data:')
            return '';
        var comma = value.indexOf(',');
        if (comma === -1)
            return '';
        var header = value.slice(5, comma).toLowerCase();
        var payload = value.slice(comma + 1);
        try {
            if (header.indexOf(';base64') !== -1) {
                return atob(payload);
            }
            return decodeURIComponent(payload);
        }
        catch (error) {
            return payload;
        }
    }
    globalThis.__zipSetStylePending = function (element, pending) {
        if (element === null || typeof element !== 'object' ||
            element.localName !== 'style') {
            return;
        }
        if (pending) {
            element.__zipStylePending = true;
        }
        else if (element.__zipStylePending === true) {
            delete element.__zipStylePending;
        }
    };
    function cssPageInfo(element) {
        var doc = element && element.ownerDocument
            ? element.ownerDocument
            : (typeof document === 'undefined' ? null : document);
        var page = '';
        if (typeof globalThis.__zipPolicyPageUrl === 'function') {
            page = globalThis.__zipPolicyPageUrl(doc);
        }
        else if (doc && typeof doc.URL === 'string' && doc.URL !== 'about:blank' &&
            doc.URL !== 'about:srcdoc') {
            page = doc.URL;
        }
        var policy = '';
        if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
            policy = globalThis.__zipReferrerPolicyOf(doc);
        }
        else if (doc && typeof doc.__zipReferrerPolicy === 'string') {
            policy = doc.__zipReferrerPolicy;
        }
        if (page === '' || page === 'about:blank' || page === 'about:srcdoc') {
            try {
                if (globalThis.parent && globalThis.parent !== globalThis &&
                    globalThis.parent.location &&
                    typeof globalThis.parent.location.href === 'string' &&
                    globalThis.parent.location.href !== 'about:blank' &&
                    globalThis.parent.location.href !== 'about:srcdoc') {
                    page = globalThis.parent.location.href;
                }
            }
            catch (error) { }
        }
        if (typeof policy !== 'string' || policy === '') {
            policy = 'strict-origin-when-cross-origin';
        }
        var base = doc && typeof doc.baseURI === 'string' && doc.baseURI !== ''
            ? doc.baseURI : page;
        return { doc: doc, page: page, policy: policy, base: base };
    }
    function cssResolve(value, base) {
        var text = String(value).trim();
        if (text === '' || text.charAt(0) === '#' ||
            /^(?:data|blob|about|javascript):/i.test(text)) {
            return null;
        }
        try {
            return new globalThis.URL(text, base || undefined).href;
        }
        catch (error) {
            return null;
        }
    }
    function cssResponsePolicy(response, fallback) {
        try {
            if (response && response.headers &&
                typeof response.headers.get === 'function') {
                var raw = response.headers.get('referrer-policy');
                if (typeof raw === 'string' && raw !== '' &&
                    typeof globalThis.__zipParseReferrerPolicy === 'function') {
                    var parts = raw.split(',');
                    var chosen = null;
                    for (var index = 0; index < parts.length; index++) {
                        var parsed = globalThis.__zipParseReferrerPolicy(parts[index]);
                        if (parsed !== null && parsed !== undefined)
                            chosen = parsed;
                    }
                    if (chosen !== null)
                        return chosen;
                }
            }
        }
        catch (error) { }
        return fallback || '';
    }
    function cssFetcher() {
        if (typeof globalThis.__zipFetchCss === 'function') {
            return globalThis.__zipFetchCss;
        }
        return typeof globalThis.fetch === 'function' ? globalThis.fetch : null;
    }
    function loadCssResource(url, referrer, policy) {
        var fetcher = cssFetcher();
        if (fetcher === null)
            return Promise.resolve();
        var init = {
            method: 'GET', mode: 'no-cors', credentials: 'omit',
            referrer: referrer || '', referrerPolicy: policy || ''
        };
        try {
            return fetcher(url, init).then(function (response) {
                if (response && typeof response.text === 'function') {
                    return response.text().catch(function () { });
                }
                return undefined;
            }).catch(function () { });
        }
        catch (error) {
            return Promise.resolve();
        }
    }
    function loadCssSheet(url, referrer, policy, element) {
        var fetcher = cssFetcher();
        if (fetcher === null)
            return Promise.resolve(null);
        var init = {
            method: 'GET', mode: 'no-cors', credentials: 'omit',
            referrer: referrer || '', referrerPolicy: policy || ''
        };
        if (element !== undefined && element !== null) {
            init.__zipCSPElement = element;
        }
        try {
            return fetcher(url, init).then(function (response) {
                if (!response || response.ok === false)
                    return null;
                var sheetPolicy = cssResponsePolicy(response, policy);
                var finalUrl = typeof response.url === 'string' && response.url !== ''
                    ? response.url : url;
                return response.text().then(function (text) {
                    return {
                        text: text === null || text === undefined ? '' : String(text),
                        url: finalUrl,
                        policy: sheetPolicy
                    };
                });
            }).catch(function () {
                return null;
            });
        }
        catch (error) {
            return Promise.resolve(null);
        }
    }
    function loadCssSheetSync(url, referrer, policy, element) {
        if (typeof globalThis.__zipFetchSync !== 'function')
            return null;
        var current = url;
        for (var hops = 0; hops < 20; hops++) {
            var answer = globalThis.__zipFetchSync('GET', current, '', null, 'manual', referrer || '', policy || '', '', 'omit', 'no-cors', false, false, referrer || '');
            if (!answer)
                return null;
            var status = answer[1];
            if (status >= 300 && status <= 399) {
                var location = '';
                var rows = String(answer[3] || '').split('\n');
                for (var row = 0; row < rows.length; row++) {
                    var parts = rows[row].split('\u0000');
                    if (parts.length >= 2 && parts[0].toLowerCase() === 'location') {
                        location = parts[1];
                        break;
                    }
                }
                if (!location)
                    return null;
                var next = cssResolve(location, current);
                if (next === null)
                    return null;
                if (element !== undefined && element !== null &&
                    typeof globalThis.__zipCSPAllowStyle === 'function' &&
                    globalThis.__zipCSPAllowStyle(element, next, null) === false) {
                    return null;
                }
                current = next;
                continue;
            }
            if (status < 200 || status >= 300)
                return null;
            return {
                text: String(answer[4] || ''),
                url: current,
                policy: policy || ''
            };
        }
        return null;
    }
    function triggerCssText(text, base, referrer, policy, depth) {
        if (typeof text !== 'string' || text === '')
            return Promise.resolve();
        var level = depth === undefined ? 0 : depth;
        if (level > 6)
            return Promise.resolve();
        var tasks = [];
        var importPattern = /@import\s+(?:url\(\s*(?:'([^']*)'|"([^"]*)"|([^)\s]*))\s*\)|'([^']*)'|"([^"]*)")/gi;
        var match;
        while ((match = importPattern.exec(text)) !== null) {
            var raw = match[1] || match[2] || match[3] || match[4] || match[5] || '';
            var imported = cssResolve(raw, base);
            if (imported === null)
                continue;
            (function (importUrl) {
                tasks.push(loadCssSheet(importUrl, referrer, policy).then(function (sheet) {
                    if (sheet === null)
                        return undefined;
                    return triggerCssText(sheet.text, sheet.url, sheet.url, sheet.policy, level + 1);
                }));
            })(imported);
        }
        var rest = text.replace(/@import[^;]*(?:;|$)/gi, ' ');
        var fontFaces = [];
        var fontPattern = /@font-face\s*\{[^}]*\}/gi;
        var fontMatch;
        while ((fontMatch = fontPattern.exec(rest)) !== null) {
            fontFaces.push(fontMatch[0]);
        }
        var fontUrlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
        for (var fontIndex = 0; fontIndex < fontFaces.length; fontIndex++) {
            var fontUrlMatch;
            while ((fontUrlMatch = fontUrlPattern.exec(fontFaces[fontIndex])) !== null) {
                var fontRaw = fontUrlMatch[1] !== undefined ? fontUrlMatch[1]
                    : (fontUrlMatch[2] !== undefined ? fontUrlMatch[2] : fontUrlMatch[3]);
                var fontResolved = cssResolve(fontRaw, base);
                if (fontResolved !== null && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                    globalThis.document) {
                    globalThis.__zipCSPAllowFetch(globalThis.document, 'font-src', fontResolved, {});
                }
            }
        }
        var urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
        while ((match = urlPattern.exec(rest)) !== null) {
            var rawUrl = match[1] !== undefined ? match[1]
                : (match[2] !== undefined ? match[2] : match[3]);
            var resolved = cssResolve(rawUrl, base);
            if (resolved !== null) {
                tasks.push(loadCssResource(resolved, referrer, policy));
            }
        }
        return Promise.all(tasks).then(function () { });
    }
    function dispatchLinkEvent(link, type) {
        try {
            var event = new Event(type);
            if (typeof link.dispatchEvent === 'function') {
                link.dispatchEvent(event);
            }
            var handler = type === 'load' ? link.onload : link.onerror;
            if (typeof handler === 'function') {
                if (typeof globalThis.__zipInvokeEventHandler === 'function') {
                    globalThis.__zipInvokeEventHandler(handler, link, event);
                }
                else {
                    handler.call(link, event);
                }
            }
        }
        catch (error) { }
    }
    function dispatchLinkLoad(link) {
        dispatchLinkEvent(link, 'load');
    }
    globalThis.__zipProcessLink = function (link) {
        if (link === null || typeof link !== 'object' || link.nodeType !== 1 ||
            link.localName !== 'link' || link.isConnected !== true) {
            return;
        }
        if (isStylesheetLink(link) && isAlternateLink(link)) {
            var alternateTitle = link.getAttribute('title');
            if (alternateTitle === null || alternateTitle === undefined ||
                String(alternateTitle).trim() === '') {
                return;
            }
        }
        if (!isStylesheetLink(link)) {
            var rel = relTokens(link);
            if (rel.indexOf('prefetch') !== -1) {
                var prefetchOwner = link.ownerDocument;
                if (prefetchOwner === null || prefetchOwner === undefined ||
                    prefetchOwner.defaultView === null || prefetchOwner.defaultView === undefined) {
                    return;
                }
                if (PREFETCH_STARTED.has(link)) {
                    return;
                }
                PREFETCH_STARTED.add(link);
                var prefetchHref = typeof link.getAttribute === 'function'
                    ? link.getAttribute('href') : null;
                var prefetchInfo = cssPageInfo(link);
                var prefetchUrl = prefetchHref === null || prefetchHref === undefined
                    ? '' : cssResolve(prefetchHref, prefetchInfo.base);
                if (prefetchUrl === null || prefetchUrl === '' ||
                    typeof globalThis.fetch !== 'function') {
                    Promise.resolve().then(function () {
                        dispatchLinkEvent(link, 'error');
                    });
                    return;
                }
                Promise.resolve().then(function () {
                    return globalThis.fetch(prefetchUrl, {
                        method: 'GET', mode: 'no-cors', credentials: 'omit'
                    });
                }).then(function () {
                    dispatchLinkEvent(link, 'load');
                }, function () {
                    dispatchLinkEvent(link, 'error');
                });
                return;
            }
            if (rel.indexOf('preload') !== -1) {
                var asValue = typeof link.getAttribute === 'function'
                    ? link.getAttribute('as') : null;
                if (asValue !== null && asValue !== undefined) {
                    var asName = String(asValue).trim().toLowerCase();
                    var preloadDirective = asName === 'font' ? 'font-src'
                        : asName === 'image' ? 'img-src'
                            : asName === 'script' ? 'script-src'
                                : asName === 'style' ? 'style-src'
                                    : asName === 'audio' || asName === 'video' || asName === 'track'
                                        ? 'media-src'
                                        : asName === 'document' || asName === 'iframe' ? 'frame-src'
                                            : asName === 'fetch' ? 'connect-src'
                                                : asName === 'manifest' ? 'manifest-src'
                                                    : 'default-src';
                    var preloadOwner = link.ownerDocument;
                    var preloadInfo = cssPageInfo(link);
                    var preloadHref = typeof link.getAttribute === 'function'
                        ? link.getAttribute('href') : null;
                    var preloadUrl = preloadHref === null || preloadHref === undefined
                        ? '' : cssResolve(preloadHref, preloadInfo.base);
                    var preloadAllowed = true;
                    if (preloadUrl !== null && preloadUrl !== '' &&
                        preloadOwner !== null && preloadOwner !== undefined &&
                        typeof globalThis.__zipCSPAllowFetch === 'function') {
                        preloadAllowed = globalThis.__zipCSPAllowFetch(preloadOwner, preloadDirective, preloadUrl, { element: link, effective: preloadDirective }) !== false;
                    }
                    Promise.resolve().then(function () {
                        dispatchLinkEvent(link, preloadAllowed ? 'load' : 'error');
                    });
                }
            }
            return;
        }
        var owner = link.ownerDocument;
        if (owner === null || owner === undefined ||
            owner.defaultView === null || owner.defaultView === undefined) {
            return;
        }
        if (LINK_STATE.has(link)) {
            return;
        }
        var state = { scheduled: true, sheet: null, done: false };
        LINK_STATE.set(link, state);
        var info = cssPageInfo(link);
        var href = typeof link.getAttribute === 'function'
            ? link.getAttribute('href') : null;
        var url = href === null || href === undefined
            ? '' : cssResolve(href, info.base);
        if (url === null)
            url = '';
        var policy = info.policy;
        if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
            var own = globalThis.__zipReferrerPolicyOf(link);
            if (typeof own === 'string' && own !== '')
                policy = own;
        }
        if (url !== '' && typeof globalThis.__zipCSPAllowStyle === 'function' &&
            globalThis.__zipCSPAllowStyle(link, url, null) === false) {
            state.done = true;
            var emptySheet = makeSheet('');
            state.sheet = emptySheet;
            LINK_SHEETS.set(link, emptySheet);
            try {
                var denied = new Event('error');
                if (typeof link.dispatchEvent === 'function')
                    link.dispatchEvent(denied);
            }
            catch (error) { }
            return;
        }
        var finish = function (text, finalUrl, sheetPolicy) {
            if (state.done)
                return;
            state.done = true;
            if (link.isConnected !== true)
                return;
            var sheet = makeSheet(text);
            state.sheet = sheet;
            LINK_SHEETS.set(link, sheet);
            triggerCssText(text, finalUrl, finalUrl, sheetPolicy, 0).then(function () {
                if (link.isConnected === true)
                    dispatchLinkLoad(link);
            });
        };
        if (url === '' || href !== null && String(href).trim().slice(0, 5).toLowerCase() === 'data:') {
            if (link.__zipParserInserted === true) {
                finish(linkCssText(link), info.base, info.policy);
                return;
            }
            Promise.resolve().then(function () {
                finish(linkCssText(link), info.base, info.policy);
            });
            return;
        }
        var parsingNow = typeof globalThis.__zipIsParsing === 'function' &&
            globalThis.__zipIsParsing() === true;
        if ((link.__zipParserInserted === true || parsingNow) &&
            typeof globalThis.__zipFetchSync === 'function') {
            var syncLoaded = loadCssSheetSync(url, info.page, policy, link);
            if (syncLoaded !== null) {
                finish(syncLoaded.text, syncLoaded.url, syncLoaded.policy);
                return;
            }
            state.done = true;
            var syncFailed = makeSheet('');
            state.sheet = syncFailed;
            LINK_SHEETS.set(link, syncFailed);
            try {
                var syncError = new Event('error');
                if (typeof link.dispatchEvent === 'function')
                    link.dispatchEvent(syncError);
            }
            catch (error) { }
            return;
        }
        loadCssSheet(url, info.page, policy, link).then(function (loaded) {
            if (loaded !== null) {
                finish(loaded.text, loaded.url, loaded.policy);
                return;
            }
            if (state.done)
                return;
            state.done = true;
            var failedSheet = makeSheet('');
            state.sheet = failedSheet;
            LINK_SHEETS.set(link, failedSheet);
            try {
                var failure = new Event('error');
                if (typeof link.dispatchEvent === 'function')
                    link.dispatchEvent(failure);
            }
            catch (error) { }
        });
    };
    globalThis.__zipTriggerInlineStyle = function (element, text) {
        if (element === null || typeof element !== 'object')
            return;
        var info = cssPageInfo(element);
        triggerCssText(String(text), info.base, info.page, info.policy, 0);
    };
    function dispatchStyleEvent(element, type) {
        try {
            var event = new Event(type);
            if (typeof element.dispatchEvent === 'function') {
                element.dispatchEvent(event);
            }
            var handler = type === 'load' ? element.onload : element.onerror;
            if (typeof handler === 'function') {
                if (typeof globalThis.__zipInvokeEventHandler === 'function') {
                    globalThis.__zipInvokeEventHandler(handler, element, event);
                }
                else {
                    handler.call(element, event);
                }
            }
        }
        catch (error) { }
    }
    globalThis.__zipProcessStyle = function (element) {
        if (element === null || typeof element !== 'object' ||
            element.nodeType !== 1 || element.localName !== 'style' ||
            element.isConnected !== true) {
            return;
        }
        var text = typeof element.textContent === 'string' ? element.textContent : '';
        if (typeof globalThis.__zipCSPAllowStyle === 'function' &&
            element.__zipCSPInlineChecked !== text) {
            element.__zipCSPInlineChecked = text;
            if (globalThis.__zipCSPAllowStyle(element, null, text) === false) {
                element.__zipCSPBlockedStyle = true;
                setTimeout(function () { dispatchStyleEvent(element, 'error'); }, 0);
                return;
            }
            element.__zipCSPBlockedStyle = false;
            globalThis.__zipTriggerInlineStyle(element, text);
            setTimeout(function () { dispatchStyleEvent(element, 'load'); }, 0);
            return;
        }
        globalThis.__zipTriggerInlineStyle(element, text);
    };
    function decodeXmlEntities(text) {
        return String(text).replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g, function (match, hex, dec, name) {
            if (hex !== undefined) {
                try {
                    return String.fromCodePoint(parseInt(hex, 16));
                }
                catch (error) {
                    return match;
                }
            }
            if (dec !== undefined) {
                try {
                    return String.fromCodePoint(parseInt(dec, 10));
                }
                catch (error) {
                    return match;
                }
            }
            if (name === 'amp')
                return '&';
            if (name === 'lt')
                return '<';
            if (name === 'gt')
                return '>';
            if (name === 'quot')
                return '"';
            if (name === 'apos')
                return "'";
            return match;
        });
    }
    globalThis.__zipProcessStylesheetPI = function (node) {
        if (node === null || typeof node !== 'object' || node.nodeType !== 7 ||
            node.target !== 'xml-stylesheet') {
            return;
        }
        var data = node.nodeValue === null || node.nodeValue === undefined
            ? '' : String(node.nodeValue);
        var hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/i.exec(data);
        if (hrefMatch === null)
            return;
        var href = decodeXmlEntities(hrefMatch[1] !== undefined ? hrefMatch[1]
            : (hrefMatch[2] !== undefined ? hrefMatch[2] : hrefMatch[3]));
        var info = cssPageInfo(node.ownerDocument || globalThis.document);
        var url = cssResolve(href, info.base);
        if (url === null)
            return;
        loadCssSheet(url, info.page, info.policy).then(function (loaded) {
            if (loaded === null)
                return;
            triggerCssText(loaded.text, loaded.url, loaded.url, loaded.policy, 0);
        });
    };
    globalThis.__zipProcessDocumentStylesheets = function (document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_ !== 'object') {
            return;
        }
        function walk(node) {
            if (node === null || node === undefined || typeof node !== 'object') {
                return;
            }
            if (node.nodeType === 7) {
                globalThis.__zipProcessStylesheetPI(node);
                return;
            }
            if (node.nodeType === 1) {
                if (node.localName === 'style') {
                    globalThis.__zipProcessStyle(node);
                }
                else if (node.localName === 'link' && isStylesheetLink(node)) {
                    globalThis.__zipProcessLink(node);
                }
            }
            for (var child = node.firstChild; child !== null && child !== undefined; child = child.nextSibling) {
                walk(child);
            }
        }
        walk(document_);
    };
    var BACKGROUND_CHECKS = typeof WeakMap === 'function' ? new WeakMap() : null;
    function checkBackgroundImageCSP(element) {
        if (element === null || element === undefined || element.nodeType !== 1 ||
            element.isConnected !== true ||
            typeof globalThis.__zipCSPAllowFetch !== 'function') {
            return;
        }
        var document_ = element.ownerDocument;
        if (document_ === null || document_ === undefined)
            return;
        var items = computedItems(element, '');
        var position = find(items, 'background-image');
        if (position === -1)
            return;
        var value = absolutizeCssUrls(items[position].value, element);
        var pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
        var urls = [];
        var match;
        while ((match = pattern.exec(value)) !== null) {
            var raw = match[1] !== undefined ? match[1]
                : (match[2] !== undefined ? match[2] : match[3]);
            var url = String(raw === undefined ? '' : raw).trim();
            if (url !== '' && url !== 'none')
                urls.push(url);
        }
        if (urls.length === 0)
            return;
        var key = urls.join('\n');
        if (BACKGROUND_CHECKS !== null) {
            var seen = BACKGROUND_CHECKS.get(element);
            if (seen === key)
                return;
            BACKGROUND_CHECKS.set(element, key);
        }
        for (var index = 0; index < urls.length; index++) {
            globalThis.__zipCSPAllowFetch(document_, 'img-src', urls[index], { effective: 'img-src', element: element, noPosition: true });
        }
    }
    function triggerStyleAttribute(element, name, value) {
        if (element === null || typeof element !== 'object' ||
            element.nodeType !== 1) {
            return;
        }
        var key = String(name).toLowerCase();
        var text = value === null || value === undefined ? '' : String(value);
        if (element.localName === 'link' &&
            (key === 'rel' || key === 'type' || key === 'media' ||
                key === 'title' || key === 'href')) {
            if (key === 'media' || key === 'title' || key === 'type') {
                return;
            }
            if (element.isConnected !== true) {
                return;
            }
            if (LINK_STATE.has(element)) {
                LINK_STATE.delete(element);
                LINK_SHEETS.delete(element);
            }
            if (isStylesheetLink(element)) {
                globalThis.__zipProcessLink(element);
            }
            return;
        }
        if (key === 'class' || key === 'id') {
            try {
                checkBackgroundImageCSP(element);
            }
            catch (error) { }
            return;
        }
        if (key === 'style') {
            if (globalThis.__zipCSPBypassStyleAttribute !== true &&
                typeof globalThis.__zipCSPAllowStyle === 'function' &&
                globalThis.__zipCSPAllowStyle(element, null, text, 'style-attr') === false) {
                element.__zipCSPBlockedStyleAttr = text;
                return;
            }
            element.__zipCSPBlockedStyleAttr = null;
            globalThis.__zipTriggerInlineStyle(element, text);
            try {
                checkBackgroundImageCSP(element);
            }
            catch (error) { }
            try {
                if (typeof globalThis.__zipNotifyFrameVisibilityChange === 'function') {
                    globalThis.__zipNotifyFrameVisibilityChange();
                }
            }
            catch (error) { }
            return;
        }
        var presentation = ['background', 'fill', 'stroke', 'filter', 'clip-path',
            'marker-start', 'marker-mid', 'marker-end', 'mask', 'mask-image'];
        if (presentation.indexOf(key) === -1)
            return;
        if (key === 'background' && text.indexOf('url(') === -1) {
            text = 'url(' + text + ')';
        }
        globalThis.__zipTriggerInlineStyle(element, text);
    }
    globalThis.__zipStyleAttributeSet = triggerStyleAttribute;
    var previousAttributeSet = globalThis.__zipAttributeSet;
    if (typeof previousAttributeSet === 'function') {
        globalThis.__zipAttributeSet = function (element, name, value) {
            var result = previousAttributeSet.apply(this, arguments);
            try {
                triggerStyleAttribute(element, name, value);
            }
            catch (error) { }
            return result;
        };
    }
    var previousAttributeSetNS = globalThis.__zipAttributeSetNS;
    if (typeof previousAttributeSetNS === 'function') {
        globalThis.__zipAttributeSetNS = function (element, namespace, prefix, localName, value) {
            var result = previousAttributeSetNS.apply(this, arguments);
            try {
                triggerStyleAttribute(element, localName, value);
            }
            catch (error) { }
            return result;
        };
    }
    function rulesKey(rules) {
        var parts = [];
        for (var index = 0; index < rules.length; index++) {
            parts.push(String(rules[index].cssText || ''));
        }
        return parts.join('\u0002');
    }
    function sheetRulesForNode(node) {
        if (node.localName === 'style') {
            var sheet = styleSheetFor(node);
            if (sheet === null)
                return [];
            var state = SHEETS.get(sheet);
            return state === undefined ? [] : state.rules;
        }
        if (node.localName === 'link') {
            var linkSheet = LINK_SHEETS.get(node);
            if (linkSheet !== undefined) {
                var linkState = SHEETS.get(linkSheet);
                return linkState === undefined ? [] : linkState.rules;
            }
            return parseRules(linkCssText(node));
        }
        return [];
    }
    function stylesheetKey(document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return '';
        }
        if (COMPUTED_SCOPE_KEYS !== null) {
            var scopedKey = COMPUTED_SCOPE_KEYS.get(document_);
            if (scopedKey !== undefined)
                return scopedKey;
        }
        var nodes = document_.querySelectorAll('style,link');
        var parts = ['t=' + String(document_.__zipDefaultStyleTitle === undefined
                ? '' : document_.__zipDefaultStyleTitle)];
        for (var index = 0; index < nodes.length; index++) {
            var node = nodes[index];
            if (node.localName === 'style') {
                parts.push('s' + (styleElementTypeIsCss(node) ? '1' : '0') +
                    '\u0001' + (node.getAttribute('media') || '') +
                    '\u0001' + (styleMediaMatches(node) ? '1' : '0') +
                    '\u0001' + (typeof node.textContent === 'string' ? node.textContent : '') +
                    '\u0001' + rulesKey(sheetRulesForNode(node)));
            }
            else if (node.localName === 'link') {
                parts.push('l' + (linkActive(node) ? '1' : '0') +
                    '\u0001' + (node.getAttribute('media') || '') +
                    '\u0001' + (styleMediaMatches(node) ? '1' : '0') +
                    '\u0001' + (node.getAttribute('rel') || '') +
                    '\u0001' + (node.getAttribute('title') || '') +
                    '\u0001' + (node.getAttribute('href') || '') +
                    '\u0001' + linkCssText(node) +
                    '\u0001' + rulesKey(sheetRulesForNode(node)));
            }
        }
        var key = parts.join('\u0000');
        if (COMPUTED_SCOPE_KEYS !== null)
            COMPUTED_SCOPE_KEYS.set(document_, key);
        return key;
    }
    function styleRulesFor(node) {
        var text = typeof node.textContent === 'string' ? node.textContent : '';
        var cached = STYLE_RULES.get(node);
        if (cached !== undefined && cached.text === text) {
            return cached.rules;
        }
        var rules = parseRules(text);
        STYLE_RULES.set(node, { text: text, rules: rules });
        return rules;
    }
    function documentStylesheets(element) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return [];
        }
        var key = stylesheetKey(document_);
        var cached = DOC_RULES.get(document_);
        if (cached !== undefined && cached.key === key) {
            return cached.rules;
        }
        var rules = [];
        var nodes = document_.querySelectorAll('style,link');
        for (var index = 0; index < nodes.length; index++) {
            var node = nodes[index];
            if (node.localName === 'style') {
                if (!styleElementTypeIsCss(node) || !styleMediaMatches(node))
                    continue;
                var styleRules = sheetRulesForNode(node);
                for (var at = 0; at < styleRules.length; at++) {
                    rules.push(styleRules[at]);
                }
            }
            else if (node.localName === 'link' && linkActive(node) &&
                styleMediaMatches(node)) {
                var linkRules = sheetRulesForNode(node);
                for (var pos = 0; pos < linkRules.length; pos++) {
                    rules.push(linkRules[pos]);
                }
            }
        }
        DOC_RULES.set(document_, { key: key, rules: rules });
        return rules;
    }
    var ANIMATION_SHEETS = new WeakMap();
    // Reports whether a document has a stylesheet with an animation or a
    // transition. The answer is cached by the stylesheet key, so the SVG
    // presentation block of `computedItems` runs for an HTML element only when
    // that element can carry an animated SVG property.
    function documentHasAnimations(document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return false;
        }
        var key = stylesheetKey(document_);
        var cached = ANIMATION_SHEETS.get(document_);
        if (cached !== undefined && cached.key === key) {
            return cached.value;
        }
        var value = false;
        var nodes = document_.querySelectorAll('style,link');
        for (var index = 0; index < nodes.length; index++) {
            var node = nodes[index];
            var text = node.localName === 'style'
                ? (typeof node.textContent === 'string' ? node.textContent : '')
                : linkCssText(node);
            if (text && /@keyframes|animation\s*:|transition\s*:/i.test(String(text))) {
                value = true;
                break;
            }
        }
        ANIMATION_SHEETS.set(document_, { key: key, value: value });
        return value;
    }
    function elementHasAnimations(element) {
        if (element === null || element === undefined || element.nodeType !== 1) {
            return false;
        }
        if (element.namespaceURI === SVG_NS)
            return true;
        if (typeof globalThis.__zipElementHasAnimations === 'function' &&
            globalThis.__zipElementHasAnimations(element)) {
            return true;
        }
        var styleText = textOf(element);
        if (styleText && /animation|transition/i.test(styleText))
            return true;
        var document_ = element.ownerDocument || globalThis.document;
        return document_ ? documentHasAnimations(document_) : false;
    }
    var SNAPSHOT_SHEETS = null;
    function stylesheetItems(element) {
        if (SNAPSHOT_SHEETS !== null) {
            var snapshotCached = SNAPSHOT_SHEETS.get(element);
            if (snapshotCached !== undefined)
                return snapshotCached;
        }
        if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
            var scopedItems = COMPUTED_SCOPE_SHEET_ITEMS.get(element);
            if (scopedItems !== undefined)
                return scopedItems;
        }
        var items = [];
        var animated = !SKIP_ANIMATED_LOOKUP &&
            typeof globalThis.__zipSvgAnimatedValue === 'function' &&
            elementHasAnimations(element);
        var rules = documentStylesheets(element);
        for (var index = 0; index < rules.length; index++) {
            if (typeof rules[index].selectorText !== 'string')
                continue;
            var selectors = rules[index].selectorText.split(',');
            var matched = false;
            for (var at = 0; at < selectors.length; at++) {
                var selector = selectors[at].trim();
                if (selector === '')
                    continue;
                try {
                    var selectorMatched = false;
                    if (selector === ':root') {
                        var ownerDoc = element.ownerDocument || globalThis.document;
                        selectorMatched = !!(ownerDoc && ownerDoc.documentElement === element);
                    }
                    else if (/^\[[A-Za-z_:][A-Za-z0-9_:.-]*\]$/.test(selector)) {
                        var attrSelectorName = selector.slice(1, -1);
                        if (element.namespaceURI === SVG_NS) {
                            selectorMatched = element.hasAttribute(attrSelectorName);
                        }
                        else {
                            selectorMatched = element.hasAttribute(attrSelectorName) ||
                                element.hasAttribute(attrSelectorName.toLowerCase());
                        }
                    }
                    else if (/^[A-Za-z][A-Za-z0-9-]*$/.test(selector)) {
                        if (element.namespaceURI === SVG_NS) {
                            selectorMatched = String(element.localName || '') === selector;
                        }
                        else {
                            selectorMatched = String(element.localName || '').toLowerCase() ===
                                selector.toLowerCase();
                        }
                    }
                    else if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(selector)) {
                        var classText = element.getAttribute('class');
                        if (animated) {
                            try {
                                var animatedClass = globalThis.__zipSvgAnimatedValue(element, 'class');
                                if (animatedClass !== null && animatedClass !== undefined)
                                    classText = String(animatedClass);
                            }
                            catch (error) { }
                        }
                        if (classText !== null && classText !== undefined) {
                            var classTokens = String(classText).trim().split(/\s+/);
                            selectorMatched = classTokens.indexOf(selector.slice(1)) !== -1;
                        }
                    }
                    else {
                        try {
                            selectorMatched = typeof element.matches === 'function' && element.matches(selector);
                        }
                        catch (matchError) {
                            selectorMatched = false;
                        }
                    }
                    if (selectorMatched) {
                        matched = true;
                        break;
                    }
                }
                catch (error) { }
            }
            if (!matched)
                continue;
            var declarations = rules[index].declarations;
            for (var pos = 0; pos < declarations.length; pos++) {
                put(items, declarations[pos].name, declarations[pos].value, declarations[pos].important);
            }
        }
        if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
            COMPUTED_SCOPE_SHEET_ITEMS.set(element, items);
        }
        return items;
    }
    function inlineItemsFor(element) {
        if (COMPUTED_SCOPE_INLINE !== null) {
            var cached = COMPUTED_SCOPE_INLINE.get(element);
            if (cached !== undefined)
                return cached;
        }
        var items = parse(textOf(element));
        if (COMPUTED_SCOPE_INLINE !== null)
            COMPUTED_SCOPE_INLINE.set(element, items);
        return items;
    }
    // Reads a null-namespace HTML attribute of an element.
    function htmlAttribute(element, name) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return null;
        if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml')
            return null;
        var value = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
        return value === null || value === undefined ? null : String(value);
    }
    function asciiTrim(text) {
        return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    }
    function asciiLower(text) {
        return String(text).replace(/[A-Z]/g, function (character) {
            return String.fromCharCode(character.charCodeAt(0) + 32);
        });
    }
    // Canonical text of a non-negative dimension number: no leading zeros and
    // no trailing dot or fractional zeros.
    function canonicalNumber(text) {
        var parts = String(text).split('.');
        var whole = parts[0].replace(/^0+(?=[0-9])/, '');
        if (parts.length === 1)
            return whole;
        var fraction = parts[1].replace(/0+$/, '');
        return fraction === '' ? whole : whole + '.' + fraction;
    }
    // The rules for parsing a dimension value: a non-negative number, optional
    // fraction and an optional trailing `%`. A digit must start the value.
    function dimensionValue(text, zeroAllowed) {
        var input = asciiTrim(text);
        if (!/^[0-9]/.test(input))
            return null;
        var match = /^[0-9]+(?:\.[0-9]*)?/.exec(input);
        if (match === null)
            return null;
        var number = match[0];
        var value = Number(number);
        if (!zeroAllowed && value === 0)
            return null;
        var rest = input.slice(number.length);
        var textValue = canonicalNumber(number);
        if (rest.charAt(0) === '%')
            return textValue + '%';
        return textValue + 'px';
    }
    // The rules for parsing a pixel length: a signed non-negative integer, with
    // a fraction that truncates. A nonzero negative value is invalid.
    function pixelLengthValue(text) {
        var input = asciiTrim(text);
        var match = /^([+-]?)([0-9]+)(?:\.[0-9]*)?/.exec(input);
        if (match === null)
            return null;
        var value = Number(match[2]);
        if (value === 0)
            return '0px';
        if (match[1] === '-')
            return null;
        return value + 'px';
    }
    function mathmlAttribute(element, name) {
        if (element === null || element === undefined ||
            typeof element.getAttribute !== 'function')
            return null;
        var value = element.getAttribute(name);
        if (value === null || value === undefined)
            return null;
        return String(value).trim();
    }
    function isMathmlElement(element) {
        return element !== null && element !== undefined && element.nodeType === 1 &&
            element.namespaceURI === MATHML_NS;
    }
    function mathAccentAttr(element, name) {
        var value = mathmlAttribute(element, name);
        return value !== null && value.toLowerCase() === 'true';
    }
    function mathPositionCompact(parent, child) {
        var parentTag = String(parent.localName || '').toLowerCase();
        var childIndex = childElementIndex(parent, child);
        if (parentTag === 'mfrac')
            return true;
        if (parentTag === 'mroot')
            return childIndex === 1;
        if (parentTag === 'msub' || parentTag === 'msup' || parentTag === 'msubsup' ||
            parentTag === 'munder' || parentTag === 'mover' || parentTag === 'munderover' ||
            parentTag === 'mmultiscripts') {
            return childIndex > 0;
        }
        return false;
    }
    function mathStyleOf(element) {
        var node = element;
        var guard = 0;
        while (isMathmlElement(node) && guard < 64) {
            var explicit = elementRaw(node, 'math-style', false);
            if (explicit !== null) {
                var explicitValue = String(explicit.raw).trim().toLowerCase();
                if (explicitValue === 'normal' || explicitValue === 'compact')
                    return explicitValue;
                if (explicitValue !== 'inherit' && explicitValue !== 'unset') {
                    // Fall through to the presentational hint when the CSS value is not valid.
                }
                else {
                    node = node.parentNode;
                    guard++;
                    continue;
                }
            }
            var displaystyle = mathmlAttribute(node, 'displaystyle');
            if (displaystyle !== null) {
                var loweredStyle = displaystyle.toLowerCase();
                if (loweredStyle === 'true')
                    return 'normal';
                if (loweredStyle === 'false')
                    return 'compact';
            }
            if (isMathmlElement(node.parentNode) &&
                mathPositionCompact(node.parentNode, node))
                return 'compact';
            var tag = String(node.localName || '').toLowerCase();
            if (tag === 'math') {
                var display = mathmlAttribute(node, 'display');
                if (display !== null && display.toLowerCase() === 'block')
                    return 'normal';
                return 'compact';
            }
            if (tag === 'mtable')
                return 'compact';
            node = node.parentNode;
            guard++;
        }
        return 'compact';
    }
    function childElementIndex(parent, child) {
        var items = parent.children;
        if (items !== null && items !== undefined) {
            for (var index = 0; index < items.length; index++) {
                if (items[index] === child)
                    return index;
            }
        }
        return -1;
    }
    function mathChildDepth(element, parentDepth) {
        var parent = element.parentNode;
        var increment = 0;
        if (isMathmlElement(parent)) {
            var parentTag = String(parent.localName || '').toLowerCase();
            var childIndex = childElementIndex(parent, element);
            if (parentTag === 'mfrac') {
                increment = mathStyleOf(parent) === 'compact' ? 1 : 0;
            }
            else if (parentTag === 'mroot') {
                increment = childIndex === 1 ? 2 : 0;
            }
            else if (parentTag === 'msub' || parentTag === 'msup' ||
                parentTag === 'msubsup') {
                increment = childIndex > 0 ? 1 : 0;
            }
            else if (parentTag === 'munder') {
                increment = childIndex > 0 && !mathAccentAttr(parent, 'accentunder') ? 1 : 0;
            }
            else if (parentTag === 'mover') {
                increment = childIndex > 0 && !mathAccentAttr(parent, 'accent') ? 1 : 0;
            }
            else if (parentTag === 'munderover') {
                if (childIndex === 1) {
                    increment = mathAccentAttr(parent, 'accentunder') ? 0 : 1;
                }
                else if (childIndex === 2) {
                    increment = mathAccentAttr(parent, 'accent') ? 0 : 1;
                }
            }
            else if (parentTag === 'mmultiscripts') {
                increment = childIndex > 0 ? 1 : 0;
            }
        }
        var depth = parentDepth + increment;
        var cssDepth = elementRaw(element, 'math-depth', false);
        var cssHandled = false;
        if (cssDepth !== null) {
            var rawDepth = String(cssDepth.raw).trim().toLowerCase();
            var addMatch = /^add\((\d+)\)$/.exec(rawDepth);
            if (rawDepth === 'auto-add') {
                cssHandled = true;
            }
            else if (addMatch !== null) {
                depth = parentDepth + parseInt(addMatch[1], 10);
                cssHandled = true;
            }
            else if (/^\d+$/.test(rawDepth)) {
                depth = parseInt(rawDepth, 10);
                cssHandled = true;
            }
        }
        if (!cssHandled) {
            var scriptlevel = mathmlAttribute(element, 'scriptlevel');
            if (scriptlevel !== null) {
                if (/^\d+$/.test(scriptlevel)) {
                    depth = parseInt(scriptlevel, 10);
                }
                else if (/^[+-]\d+$/.test(scriptlevel)) {
                    depth = parentDepth + parseInt(scriptlevel, 10);
                }
            }
        }
        return depth;
    }
    function mathDepthFor(element) {
        if (!isMathmlElement(element))
            return 0;
        var chain = [];
        var node = element;
        var guard = 0;
        while (isMathmlElement(node) && guard < 64) {
            chain.push(node);
            node = node.parentNode;
            guard++;
        }
        var depth = 0;
        for (var index = chain.length - 1; index >= 0; index--) {
            depth = mathChildDepth(chain[index], depth);
        }
        return depth;
    }
    function normalizeMathSize(raw) {
        var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(raw);
        if (match === null)
            return raw;
        return match[1] + match[2].toLowerCase();
    }
    function inheritedFontFamilyOf(element) {
        var node = element;
        var sawMathml = false;
        var guard = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
            if (isMathmlElement(node))
                sawMathml = true;
            var found = elementRaw(node, 'font-family', false);
            if (found !== null)
                return String(found.raw).trim();
            node = node.parentNode;
            guard++;
        }
        return sawMathml ? 'math' : '';
    }
    function inheritedDirectionOf(element) {
        var node = element.parentNode;
        var guard = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
            var dirAttr = mathmlAttribute(node, 'dir');
            if (dirAttr !== null)
                return dirAttr.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
            var raw = elementRaw(node, 'direction', false);
            if (raw !== null) {
                var value = String(raw.raw).trim().toLowerCase();
                if (value === 'rtl' || value === 'ltr')
                    return value;
            }
            node = node.parentNode;
            guard++;
        }
        return 'ltr';
    }
    function mathmlHints(element) {
        var hints = [];
        var tag = String(element.localName || '').toLowerCase();
        var dir = mathmlAttribute(element, 'dir');
        if (dir !== null) {
            hints.push(['direction', dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr']);
        }
        var color = mathmlAttribute(element, 'mathcolor');
        if (color !== null && color !== '')
            hints.push(['color', color]);
        var background = mathmlAttribute(element, 'mathbackground');
        if (background !== null && background !== '') {
            hints.push(['background-color', background]);
        }
        var size = mathmlAttribute(element, 'mathsize');
        if (size !== null && size !== '') {
            hints.push(['font-size', normalizeMathSize(size)]);
        }
        var displaystyle = mathmlAttribute(element, 'displaystyle');
        if (displaystyle !== null) {
            var loweredStyle = displaystyle.toLowerCase();
            if (loweredStyle === 'true')
                hints.push(['math-style', 'normal']);
            else if (loweredStyle === 'false')
                hints.push(['math-style', 'compact']);
        }
        var scriptlevel = mathmlAttribute(element, 'scriptlevel');
        if (scriptlevel !== null &&
            (/^\d+$/.test(scriptlevel) || /^[+-]\d+$/.test(scriptlevel))) {
            hints.push(['math-depth', String(mathDepthFor(element))]);
        }
        var mathvariant = mathmlAttribute(element, 'mathvariant');
        if (mathvariant !== null && tag === 'mi' &&
            mathvariant.toLowerCase() === 'normal') {
            hints.push(['text-transform', 'none']);
        }
        return hints;
    }
    // Maps the presentational HTML attributes of one element to declarations.
    // They come from the rendering section of the HTML standard: dimension
    // attributes, pixel lengths and the spacing attributes.
    function presentationalHints(element) {
        var tag = String(element.localName || '');
        var hints = [];
        function add(name, value) {
            if (value !== null && value !== undefined)
                hints.push([name, value]);
        }
        if (element.namespaceURI === MATHML_NS)
            return mathmlHints(element);
        if ((tag === 'a' || tag === 'area') &&
            typeof element.hasAttribute === 'function' && element.hasAttribute('href')) {
            add('cursor', 'pointer');
        }
        if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml')
            return hints;
        if ((tag === 'bdi' || htmlAttribute(element, 'dir') !== null) &&
            typeof globalThis.__zipDirectionality === 'function') {
            add('direction', globalThis.__zipDirectionality(element));
        }
        if (tag === 'del')
            add('text-decoration-line', 'line-through');
        if (tag === 'ins')
            add('text-decoration-line', 'underline');
        var DIMENSIONS = {
            hr: { width: true },
            iframe: { width: true, height: true },
            marquee: { width: true, height: true },
            video: { width: true, height: true },
            object: { width: true, height: true },
            embed: { width: true, height: true },
            img: { width: true, height: true },
            td: { width: false, height: false },
            table: { width: false, height: true },
            tr: { height: true },
            col: { width: true }
        };
        var dimensions = DIMENSIONS[tag];
        if (dimensions !== undefined) {
            for (var property in dimensions) {
                var raw = htmlAttribute(element, property);
                if (raw !== null)
                    add(property, dimensionValue(raw, dimensions[property]));
            }
        }
        var inputImage = tag === 'input' &&
            asciiLower(htmlAttribute(element, 'type') || '') === 'image';
        if (inputImage) {
            var inputWidth = htmlAttribute(element, 'width');
            if (inputWidth !== null)
                add('width', dimensionValue(inputWidth, true));
            var inputHeight = htmlAttribute(element, 'height');
            if (inputHeight !== null)
                add('height', dimensionValue(inputHeight, true));
        }
        // A `<source width|height>` inside `<picture>` maps to the image beside
        // it when the image has no own value for the property.
        if (tag === 'img' && element.parentNode !== null &&
            element.parentNode !== undefined && element.parentNode.localName === 'picture') {
            var sibling = element.previousElementSibling;
            while (sibling !== null && sibling !== undefined && sibling.localName === 'source') {
                if (htmlAttribute(element, 'width') === null) {
                    var sourceWidth = htmlAttribute(sibling, 'width');
                    if (sourceWidth !== null)
                        add('width', dimensionValue(sourceWidth, true));
                }
                if (htmlAttribute(element, 'height') === null) {
                    var sourceHeight = htmlAttribute(sibling, 'height');
                    if (sourceHeight !== null)
                        add('height', dimensionValue(sourceHeight, true));
                }
                break;
            }
        }
        // `hspace` and `vspace` map to margins on embedded content and marquees.
        if (tag === 'embed' || tag === 'img' || tag === 'object' || tag === 'marquee' ||
            (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
            var hspace = htmlAttribute(element, 'hspace');
            if (hspace !== null) {
                var horizontal = dimensionValue(hspace, true);
                add('margin-left', horizontal);
                add('margin-right', horizontal);
            }
            var vspace = htmlAttribute(element, 'vspace');
            if (vspace !== null) {
                var vertical = dimensionValue(vspace, true);
                add('margin-top', vertical);
                add('margin-bottom', vertical);
            }
        }
        // The spacing and border attributes that map to pixel lengths.
        if (tag === 'img' || tag === 'object' ||
            (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
            var border = htmlAttribute(element, 'border');
            if (border !== null) {
                var width = pixelLengthValue(border);
                if (width !== null) {
                    add('border-top-width', width);
                    add('border-right-width', width);
                    add('border-bottom-width', width);
                    add('border-left-width', width);
                }
            }
        }
        if (tag === 'body') {
            var marginWidth = htmlAttribute(element, 'marginwidth');
            if (marginWidth !== null) {
                var mw = pixelLengthValue(marginWidth);
                add('margin-left', mw);
                add('margin-right', mw);
            }
            var leftMargin = htmlAttribute(element, 'leftmargin');
            if (leftMargin !== null)
                add('margin-left', pixelLengthValue(leftMargin));
            var marginHeight = htmlAttribute(element, 'marginheight');
            if (marginHeight !== null) {
                var mh = pixelLengthValue(marginHeight);
                add('margin-top', mh);
                add('margin-bottom', mh);
            }
            var topMargin = htmlAttribute(element, 'topmargin');
            if (topMargin !== null)
                add('margin-top', pixelLengthValue(topMargin));
            // The margin attributes of a frame or an iframe map to its document body.
            var ownerDocument = element.ownerDocument;
            var view = ownerDocument === null || ownerDocument === undefined
                ? null : ownerDocument.defaultView;
            var frame = view === null || view === undefined ? null : view.frameElement;
            if (frame !== null && frame !== undefined &&
                (frame.localName === 'iframe' || frame.localName === 'frame')) {
                var frameWidth = htmlAttribute(frame, 'marginwidth');
                if (frameWidth !== null) {
                    var fw = pixelLengthValue(frameWidth);
                    add('margin-left', fw);
                    add('margin-right', fw);
                }
                var frameHeight = htmlAttribute(frame, 'marginheight');
                if (frameHeight !== null) {
                    var fh = pixelLengthValue(frameHeight);
                    add('margin-top', fh);
                    add('margin-bottom', fh);
                }
            }
        }
        return hints;
    }
    function parentElementOf(element) {
        var parent = element ? element.parentNode : null;
        return parent !== null && parent !== undefined && parent.nodeType === 1
            ? parent : null;
    }
    function resolveAttrFunction(element, raw) {
        var match = /^attr\(\s*([^,\s)]+)(?:\s+([^,)]+))?(?:\s*,\s*([^)]+))?\s*\)$/i.exec(String(raw).trim());
        if (match === null)
            return raw;
        var attrName = match[1];
        var unit = match[2] === undefined ? '' : String(match[2]).trim();
        var fallback = match[3] === undefined ? null : String(match[3]).trim();
        var value = typeof element.getAttribute === 'function'
            ? element.getAttribute(attrName) : null;
        if (value === null || value === undefined || String(value).trim() === '') {
            return fallback;
        }
        value = String(value).trim();
        if (unit !== '' && !/[a-z%]$/i.test(value))
            return value + unit;
        return value;
    }
    var SKIP_ANIMATED_LOOKUP = false;
    function elementRaw(element, name, includeAttribute) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return null;
        if (!SKIP_ANIMATED_LOOKUP && typeof globalThis.__zipSvgAnimatedValue === 'function' &&
            elementHasAnimations(element)) {
            try {
                var animated = globalThis.__zipSvgAnimatedValue(element, name === 'path-length' ? 'pathLength' : name);
                if (animated !== null && animated !== undefined) {
                    return { raw: String(animated), source: 'animation' };
                }
            }
            catch (error) { }
        }
        var attribute = null;
        if (includeAttribute && element.namespaceURI === SVG_NS &&
            typeof element.getAttribute === 'function') {
            var attributeName = name === 'path-length' ? 'pathLength' : name;
            if (name === 'transform') {
                var localName = String(element.localName || '');
                if (localName === 'pattern')
                    attributeName = 'patternTransform';
                else if (localName === 'linearGradient' || localName === 'radialGradient') {
                    attributeName = 'gradientTransform';
                }
            }
            var rawAttribute = element.getAttribute(attributeName);
            if (rawAttribute !== null && rawAttribute !== undefined) {
                attribute = { raw: String(rawAttribute), source: 'attr' };
            }
        }
        var inlineItems = inlineItemsFor(element);
        var inlinePosition = find(inlineItems, name);
        if (inlinePosition !== -1) {
            var inlineValue = inlineItems[inlinePosition].value;
            if (/^attr\(/i.test(inlineValue.trim())) {
                inlineValue = resolveAttrFunction(element, inlineValue);
                if (inlineValue === null)
                    return null;
            }
            return { raw: inlineValue, source: 'inline' };
        }
        var sheetItems = stylesheetItems(element);
        var sheetPosition = find(sheetItems, name);
        if (sheetPosition !== -1) {
            var sheetValue = sheetItems[sheetPosition].value;
            if (/^attr\(/i.test(sheetValue.trim())) {
                sheetValue = resolveAttrFunction(element, sheetValue);
                if (sheetValue === null)
                    return null;
            }
            return { raw: sheetValue, source: 'sheet' };
        }
        return attribute;
    }
    function metaColorSchemeValue(element) {
        var document_ = element && element.ownerDocument
            ? element.ownerDocument : globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function')
            return 'light';
        var metas;
        try {
            metas = document_.querySelectorAll('meta');
        }
        catch (error) {
            return 'light';
        }
        for (var index = 0; index < metas.length; index++) {
            var meta = metas[index];
            if (meta === null || meta === undefined || meta.nodeType !== 1)
                continue;
            if (meta.namespaceURI !== 'http://www.w3.org/1999/xhtml')
                continue;
            var name = meta.getAttribute('name');
            if (name === null || name === undefined)
                continue;
            if (String(name).trim().toLowerCase() !== 'color-scheme')
                continue;
            var content = meta.getAttribute('content');
            if (content === null || content === undefined)
                continue;
            var tokens = String(content).trim().toLowerCase().split(/[\t\n\f\r ]+/);
            var valid = tokens.length > 0;
            var hasLight = false;
            var hasDark = false;
            for (var at = 0; at < tokens.length; at++) {
                var token = tokens[at];
                if (token === 'light')
                    hasLight = true;
                else if (token === 'dark')
                    hasDark = true;
                else if (token !== 'only' && token !== 'normal') {
                    valid = false;
                    break;
                }
            }
            if (!valid || (!hasLight && !hasDark && tokens.indexOf('normal') === -1))
                continue;
            return hasDark && !hasLight ? 'dark' : 'light';
        }
        return 'light';
    }
    function colorSchemeOf(element) {
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            var found = elementRaw(node, 'color-scheme', false);
            if (found !== null) {
                var lower = String(found.raw).trim().toLowerCase();
                if (lower === 'normal')
                    return metaColorSchemeValue(node);
                if (lower.indexOf('dark') !== -1 && lower.indexOf('light') === -1)
                    return 'dark';
                if (lower.indexOf('light') !== -1)
                    return 'light';
            }
            node = node.parentNode;
        }
        return metaColorSchemeValue(element);
    }
    function canvasTextColor(element) {
        return colorSchemeOf(element) === 'dark'
            ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
    }
    function canvasColor(element) {
        return colorSchemeOf(element) === 'dark'
            ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';
    }
    function computedColorOf(element, depth) {
        if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
            return 'rgb(0, 0, 0)';
        }
        var found = elementRaw(element, 'color', true);
        if (found !== null) {
            var lower = String(found.raw).trim().toLowerCase();
            if (lower === 'canvastext')
                return canvasTextColor(element);
            if (lower === 'initial')
                return 'rgb(0, 0, 0)';
            if (lower === 'inherit' || lower === 'unset' || lower === 'revert' ||
                lower === 'currentcolor') {
                return computedColorOf(element.parentNode, depth + 1);
            }
            if (typeof globalThis.__zipParseColorValue === 'function' &&
                typeof globalThis.__zipSerializeCssColor === 'function' &&
                /\bfrom\b/i.test(String(found.raw))) {
                var relative = globalThis.__zipParseColorValue(String(found.raw), element);
                if (relative !== null) {
                    return globalThis.__zipSerializeCssColor(relative, true);
                }
            }
            var normalized = normalizeColor(found.raw);
            if (normalized !== null && normalized !== 'currentcolor' &&
                CMS_KEYWORDS[normalized] !== true) {
                var named = namedColorToRgb(normalized);
                if (named !== null)
                    return named;
                return normalized;
            }
        }
        if (element.namespaceURI === MATHML_NS) {
            var mathcolor = mathmlAttribute(element, 'mathcolor');
            if (mathcolor !== null && mathcolor !== '') {
                var mathNormalized = normalizeColor(mathcolor);
                if (mathNormalized !== null && mathNormalized !== 'currentcolor' &&
                    CMS_KEYWORDS[mathNormalized] !== true) {
                    var mathNamed = namedColorToRgb(mathNormalized);
                    if (mathNamed !== null)
                        return mathNamed;
                    return mathNormalized;
                }
            }
        }
        if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            element.localName === 'hr') {
            return 'gray';
        }
        if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            element.localName === 'dialog') {
            return canvasTextColor(element);
        }
        var parentColorNode = element.parentNode;
        if (parentColorNode === null || parentColorNode === undefined ||
            parentColorNode.nodeType !== 1) {
            return canvasTextColor(element);
        }
        return computedColorOf(parentColorNode, depth + 1);
    }
    function fontSizeValue(raw, parentSize) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (lower === 'inherit' || lower === 'unset')
            return parentSize;
        if (lower === 'initial')
            return 16;
        var match = numericToken(text);
        if (match === null)
            return null;
        var number = Number(match[1]);
        var unit = match[2].toLowerCase();
        if (unit === '' || unit === 'px')
            return number;
        if (unit === '%')
            return parentSize * number / 100;
        if (unit === 'em')
            return parentSize * number;
        if (unit === 'rem')
            return 16 * number;
        if (unit === 'ex' || unit === 'ch')
            return parentSize * number * 0.5;
        var factor = LENGTH_FACTORS[unit];
        if (factor !== undefined)
            return number * factor;
        return null;
    }
    function computedFontSizeFor(element) {
        var chain = [];
        var node = element;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
            chain.push(node);
            node = node.parentNode;
            depth++;
        }
        var size = 16;
        for (var index = chain.length - 1; index >= 0; index--) {
            var current = chain[index];
            var found = elementRaw(current, 'font-size', current.namespaceURI === SVG_NS);
            var rawSize = found === null ? null : found.raw;
            if (rawSize === null) {
                var shorthandFound = elementRaw(current, 'font', current.namespaceURI === SVG_NS);
                if (shorthandFound !== null) {
                    var shorthandText = String(shorthandFound.raw).trim();
                    var sizeMatch = /(?:^|\s)([0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s|\/|$)/i.exec(shorthandText);
                    if (sizeMatch !== null)
                        rawSize = sizeMatch[1];
                }
            }
            var mathmlNode = current.namespaceURI === MATHML_NS;
            if (rawSize === null && mathmlNode) {
                var mathsize = mathmlAttribute(current, 'mathsize');
                if (mathsize !== null && mathsize !== '') {
                    rawSize = normalizeMathSize(mathsize);
                }
            }
            if (rawSize === null) {
                if (mathmlNode) {
                    var nodeDepth = mathDepthFor(current);
                    var parentDepth = isMathmlElement(current.parentNode)
                        ? mathDepthFor(current.parentNode) : 0;
                    var depthDelta = nodeDepth - parentDepth;
                    if (depthDelta !== 0)
                        size = size * Math.pow(0.71, depthDelta);
                }
                continue;
            }
            var value = fontSizeValue(rawSize, size);
            if (value !== null && value > 0)
                size = value;
        }
        return size;
    }
    function computedMathLength(raw, fontSize, allowNormal) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (lower === 'normal')
            return allowNormal ? 'normal' : null;
        if (lower === 'inherit' || lower === 'unset')
            return null;
        var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
        if (match === null)
            return null;
        var number = Number(match[1]);
        var unit = match[2].toLowerCase();
        var factor = 1;
        if (unit === '' || unit === 'px')
            factor = 1;
        else if (unit === 'em')
            factor = fontSize;
        else if (unit === 'rem')
            factor = 16;
        else if (unit === '%')
            factor = fontSize / 100;
        else if (LENGTH_FACTORS[unit] !== undefined)
            factor = LENGTH_FACTORS[unit];
        else
            return null;
        return fmtNum(number * factor) + 'px';
    }
    function mathRootProperty(name, raw, fontSize) {
        var text = String(raw).trim();
        var lower = text.toLowerCase();
        if (name === 'font-family')
            return text === '' ? null : text;
        if (name === 'direction')
            return lower === 'rtl' ? 'rtl' : 'ltr';
        if (name === 'writing-mode')
            return 'horizontal-tb';
        if (name === 'font-style') {
            if (lower === 'italic' || lower === 'oblique' || lower === 'normal')
                return lower;
            return 'normal';
        }
        if (name === 'font-weight') {
            if (lower === 'bold')
                return '700';
            if (lower === 'normal')
                return '400';
            if (/^[1-9][0-9]{0,2}$/.test(lower))
                return lower;
            return '400';
        }
        if (name === 'line-height') {
            if (lower === 'normal')
                return 'normal';
            if (/^[0-9]*\.?[0-9]+$/.test(lower)) {
                return fmtNum(Number(lower) * fontSize) + 'px';
            }
            return computedMathLength(text, fontSize, false);
        }
        return computedMathLength(text, fontSize, name === 'letter-spacing' || name === 'word-spacing');
    }
    function mathRootDefaults(items, fontSize) {
        var defaults = {
            'direction': 'ltr',
            'writing-mode': 'horizontal-tb',
            'font-family': 'math',
            'text-indent': '0px',
            'letter-spacing': 'normal',
            'line-height': 'normal',
            'word-spacing': '0px',
            'font-style': 'normal',
            'font-weight': '400'
        };
        var names = Object.keys(defaults);
        for (var index = 0; index < names.length; index++) {
            var name = names[index];
            var value = defaults[name];
            var position = find(items, name);
            if (position !== -1) {
                var computed = mathRootProperty(name, items[position].value, fontSize);
                if (computed !== null)
                    value = computed;
                put(items, name, value, items[position].important);
            }
            else {
                put(items, name, value, false);
            }
        }
    }
    function svgViewportSize(element) {
        var node = element;
        var svg = null;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
            if (node.namespaceURI === SVG_NS && node.localName === 'svg') {
                svg = node;
                break;
            }
            node = node.parentNode;
            depth++;
        }
        if (svg === null) {
            return { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 };
        }
        function dimension(name, fallback) {
            if (typeof svg.getAttribute !== 'function')
                return fallback;
            var raw = svg.getAttribute(name);
            if (raw === null || raw === undefined)
                return fallback;
            var match = numericToken(String(raw).trim());
            if (match === null)
                return fallback;
            var number = Number(match[1]);
            var unit = match[2].toLowerCase();
            if (unit === '' || unit === 'px')
                return number > 0 ? number : fallback;
            if (unit === '%') {
                var extent = name === 'width' ? (globalThis.innerWidth || 1024)
                    : (globalThis.innerHeight || 768);
                return number > 0 ? number * extent / 100 : fallback;
            }
            var factor = lengthFactor(unit, { fontSize: 16 });
            if (factor === null)
                return fallback;
            return number > 0 ? number * factor : fallback;
        }
        return { width: dimension('width', 300), height: dimension('height', 150) };
    }
    function sizingResolved(element, name) {
        if (name !== 'width' && name !== 'height')
            return false;
        var local = String(element.localName || '');
        return local === 'rect' || local === 'image' || local === 'foreignObject';
    }
    var SVG_NON_RENDERED = {
        defs: true, title: true, desc: true, metadata: true, symbol: true,
        marker: true, clipPath: true, mask: true, linearGradient: true,
        radialGradient: true, pattern: true, script: true, style: true, filter: true
    };
    function inNonRenderedSvg(element) {
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            if (node.namespaceURI === SVG_NS &&
                SVG_NON_RENDERED[String(node.localName || '')] === true)
                return true;
            node = node.parentNode;
        }
        return false;
    }
    function sizingDefFor(element, name) {
        if (name === 'width' || name === 'height') {
            if (sizingResolved(element, name))
                return SVG_DEFS[name];
            return { kind: 'length', allowAuto: true, resolvePercent: false,
                initial: 'auto', axis: name === 'height' ? 'height' : 'width' };
        }
        return SVG_DEFS[name];
    }
    function specifiedSvgValue(element, name, depth) {
        var def = sizingDefFor(element, name);
        if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
            return def.initial;
        }
        var includeAttribute = true;
        var localName = String(element.localName || '');
        if ((name === 'width' || name === 'height') && !sizingResolved(element, name)) {
            includeAttribute = false;
        }
        if (name === 'cx' || name === 'cy') {
            includeAttribute = localName === 'circle' || localName === 'ellipse';
        }
        else if (name === 'r') {
            includeAttribute = localName === 'circle';
        }
        else if (name === 'rx' || name === 'ry') {
            includeAttribute = localName === 'ellipse' || localName === 'rect';
        }
        else if (name === 'd') {
            includeAttribute = localName === 'path';
        }
        else if (name === 'x' || name === 'y' || name === 'width' || name === 'height') {
            includeAttribute = localName === 'rect' || localName === 'image' ||
                localName === 'foreignObject' || localName === 'use';
        }
        else if (name === 'fill') {
            includeAttribute = localName !== 'animate' && localName !== 'animateMotion' &&
                localName !== 'animateTransform' && localName !== 'set';
        }
        var found = elementRaw(element, name, includeAttribute);
        if (found === null && name === 'font-family') {
            var fontNode = element;
            while (fontNode !== null && fontNode !== undefined && fontNode.nodeType === 1) {
                var fontFound = elementRaw(fontNode, 'font', fontNode.namespaceURI === SVG_NS);
                if (fontFound !== null) {
                    var fontText = String(fontFound.raw).trim();
                    var familyMatch = /(?:^|\s)(?:[0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s*\/\s*[^\s]+)?\s+([\s\S]+)$/i.exec(fontText);
                    if (familyMatch !== null)
                        return familyMatch[1].trim();
                }
                fontNode = parentElementOf(fontNode);
            }
        }
        if (found === null && name === 'cursor' &&
            (localName === 'a' || localName === 'area') &&
            typeof element.hasAttribute === 'function' && element.hasAttribute('href')) {
            return 'pointer';
        }
        if (found !== null) {
            var text = String(found.raw).trim();
            var lower = text.toLowerCase();
            if (lower === 'inherit') {
                var inheritParent = parentElementOf(element);
                return inheritParent === null ? def.initial
                    : specifiedSvgValue(inheritParent, name, depth + 1);
            }
            if (lower === 'initial' || lower === 'revert')
                return def.initial;
            if (lower === 'unset') {
                if (!def.inherited)
                    return def.initial;
                var unsetParent = parentElementOf(element);
                return unsetParent === null ? def.initial
                    : specifiedSvgValue(unsetParent, name, depth + 1);
            }
            var mode = found.source === 'attr' ||
                (found.source === 'animation' && (def.kind === 'd' || def.geom)) ? 'attribute' : 'specified';
            var normalized;
            if (name === 'width' || name === 'height') {
                normalized = normalizeLength(def, text, mode, { fontSize: 16 });
            }
            else {
                if (name === 'path-length' && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
                    text += 'px';
                }
                normalized = normalizeSvgSpecified(name, text, mode);
            }
            if (normalized !== null)
                return normalized;
        }
        if (def.inherited) {
            var inheritedParent = parentElementOf(element);
            if (inheritedParent !== null) {
                return specifiedSvgValue(inheritedParent, name, depth + 1);
            }
        }
        return def.initial;
    }
    function absolutizeCssUrls(value, element) {
        if (typeof value !== 'string' || value.toLowerCase().indexOf('url(') === -1)
            return value;
        var base = '';
        try {
            var document_ = element.ownerDocument || globalThis.document;
            base = document_ && typeof document_.baseURI === 'string'
                ? document_.baseURI : (globalThis.location ? globalThis.location.href : '');
        }
        catch (error) {
            base = '';
        }
        if (base === '' || typeof globalThis.URL !== 'function')
            return value;
        return value.replace(/url\(\s*([\"']?)([^\"')]*)\1\s*\)/gi, function (whole, quote, href) {
            if (href === '' || href.charAt(0) === '#')
                return whole;
            try {
                return 'url(\"' + new globalThis.URL(href, base).href + '\")';
            }
            catch (error) {
                return whole;
            }
        });
    }
    function absolutizeUrlValue(value, element) {
        if (typeof value !== 'string' || value.indexOf('url(') !== 0)
            return value;
        var match = /^url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(value);
        if (match === null)
            return value;
        var href = match[2];
        if (href === '')
            return value;
        try {
            var document_ = element.ownerDocument || globalThis.document;
            var base = document_ && typeof document_.baseURI === 'string'
                ? document_.baseURI : (globalThis.location ? globalThis.location.href : '');
            if (base !== '' && typeof globalThis.URL === 'function') {
                var resolved = new globalThis.URL(href, base).href;
                return 'url("' + resolved + '")' + value.slice(match[0].length);
            }
        }
        catch (error) { }
        return value;
    }
    function computedSvgValue(name, specified, element, ctx, colorValue) {
        if (name === 'baseline-source')
            return 'auto';
        var def = sizingDefFor(element, name);
        if (def.kind === 'transform') {
            return parseTransformList(specified, 'computed') || 'none';
        }
        if (def.kind === 'd') {
            if (specified === 'none' || specified === '')
                return 'none';
            var pathText = specified;
            var wrapped = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(specified);
            if (wrapped !== null)
                pathText = wrapped[1];
            var formatted = typeof globalThis.__zipSvgPathAbsoluteString === 'function'
                ? globalThis.__zipSvgPathAbsoluteString(pathText) : null;
            if (formatted === null || formatted === undefined || formatted === '')
                return 'none';
            return 'path("' + formatted.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
        }
        if (def.kind === 'length') {
            if (sizingResolved(element, name) && inNonRenderedSvg(element))
                return 'auto';
            if (specified === 'auto' && sizingResolved(element, name)) {
                return ctx.resolvePercent ? '0px' : 'auto';
            }
            return normalizeLength(def, specified, 'computed', ctx);
        }
        if (def.kind === 'alpha')
            return normalizeAlpha(specified, 'computed');
        if (def.kind === 'spacing') {
            return normalizeSvgSpecified(name, specified, 'computed');
        }
        if (def.kind === 'dasharray')
            return normalizeDasharray(specified, 'computed', ctx);
        if (def.kind === 'paint') {
            var paint = specified === 'currentcolor' ? colorValue : specified;
            if (COLOR_NAMES[paint] !== undefined)
                return COLOR_NAMES[paint];
            return absolutizeUrlValue(paint, element);
        }
        if (def.kind === 'color') {
            if (specified === 'currentcolor')
                return colorValue;
            if (specified === 'transparent')
                return 'rgba(0, 0, 0, 0)';
            if (COLOR_NAMES[specified] !== undefined)
                return COLOR_NAMES[specified];
            return specified;
        }
        if (def.kind === 'marker')
            return absolutizeUrlValue(specified, element);
        return specified;
    }
    function computedBackgroundColor(raw) {
        var normalized = normalizeColor(raw);
        if (normalized === null)
            return null;
        var named = namedColorToRgb(normalized);
        if (named !== null)
            return named;
        if (normalized === 'transparent')
            return 'rgba(0, 0, 0, 0)';
        return normalized;
    }
    function backgroundShorthandImage(raw) {
        var text = String(raw);
        var depth = 0;
        var head = text;
        for (var i = 0; i < text.length; i++) {
            var ch = text.charAt(i);
            if (ch === '(')
                depth += 1;
            else if (ch === ')')
                depth -= 1;
            else if (ch === ',' && depth === 0) {
                head = text.slice(0, i);
                break;
            }
        }
        var match = /url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(head);
        if (match !== null)
            return match[0];
        if (/gradient\s*\(/i.test(head)) {
            var gradient = /([a-z-]*gradient\s*\([^)]*\))/i.exec(head);
            if (gradient !== null)
                return gradient[1];
        }
        return 'none';
    }
    // The color of a `background` shorthand value, or null when it has none.
    function backgroundShorthandColor(raw) {
        var text = String(raw).trim();
        if (text === '')
            return null;
        var lower = text.toLowerCase();
        if (lower === 'inherit' || lower === 'initial' || lower === 'unset' ||
            lower === 'revert') {
            return null;
        }
        var direct = computedBackgroundColor(text);
        if (direct !== null)
            return direct;
        var tokens = [];
        var current = '';
        var depth = 0;
        for (var index = 0; index < text.length; index++) {
            var ch = text.charAt(index);
            if (ch === '(')
                depth++;
            else if (ch === ')' && depth > 0)
                depth--;
            if (depth === 0 && /\s/.test(ch)) {
                if (current !== '') {
                    tokens.push(current);
                    current = '';
                }
                continue;
            }
            current += ch;
        }
        if (current !== '')
            tokens.push(current);
        for (var at = 0; at < tokens.length; at++) {
            var color = computedBackgroundColor(tokens[at]);
            if (color !== null)
                return color;
        }
        return 'rgba(0, 0, 0, 0)';
    }
    function systemLanguageMatches(element) {
        var raw = typeof element.getAttribute === 'function'
            ? element.getAttribute('systemLanguage') : null;
        if (raw === null || raw === undefined)
            return true;
        var value = String(raw).trim();
        if (value === '')
            return false;
        var ranges = [];
        if (globalThis.navigator) {
            if (globalThis.navigator.languages && globalThis.navigator.languages.length) {
                for (var i = 0; i < globalThis.navigator.languages.length; i++) {
                    if (typeof globalThis.navigator.languages[i] === 'string') {
                        ranges.push(globalThis.navigator.languages[i]);
                    }
                }
            }
            if (ranges.length === 0 && typeof globalThis.navigator.language === 'string') {
                ranges.push(globalThis.navigator.language);
            }
        }
        if (ranges.length === 0)
            ranges.push('en-US');
        var tags = value.split(',');
        for (var t = 0; t < tags.length; t++) {
            var tag = tags[t].trim().toLowerCase();
            if (tag === '')
                continue;
            for (var r = 0; r < ranges.length; r++) {
                var range = String(ranges[r]).trim().toLowerCase();
                if (range === '')
                    continue;
                if (tag === range || tag.indexOf(range + '-') === 0 ||
                    range.indexOf(tag + '-') === 0)
                    return true;
            }
        }
        return false;
    }
    function switchActiveChild(switchElement) {
        var children = switchElement.children;
        if (children === null || children === undefined)
            return null;
        for (var i = 0; i < children.length; i++) {
            var child = children[i];
            if (child.namespaceURI !== SVG_NS)
                continue;
            if (systemLanguageMatches(child))
                return child;
        }
        return null;
    }
    function conditionalAllowed(element) {
        var node = element;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
            if (node.namespaceURI === SVG_NS) {
                if (!systemLanguageMatches(node))
                    return false;
                var parent = node.parentNode;
                if (parent !== null && parent !== undefined && parent.nodeType === 1 &&
                    parent.namespaceURI === SVG_NS && parent.localName === 'switch') {
                    if (switchActiveChild(parent) !== node)
                        return false;
                }
            }
            node = node.parentNode;
            depth++;
        }
        return true;
    }
    function computedItems(element, pseudo) {
        var previousSkipAnimation = globalThis.__zipSkipCssAnimationLookup;
        var previousKeys = COMPUTED_SCOPE_KEYS;
        var previousSheetItems = COMPUTED_SCOPE_SHEET_ITEMS;
        var previousInline = COMPUTED_SCOPE_INLINE;
        if (COMPUTED_SCOPE_KEYS === null)
            COMPUTED_SCOPE_KEYS = new Map();
        if (COMPUTED_SCOPE_SHEET_ITEMS === null)
            COMPUTED_SCOPE_SHEET_ITEMS = new Map();
        if (COMPUTED_SCOPE_INLINE === null)
            COMPUTED_SCOPE_INLINE = new Map();
        var document_ = element.ownerDocument || globalThis.document;
        var styleText = textOf(element);
        globalThis.__zipSkipCssAnimationLookup =
            !(styleText && /animation|transition/i.test(styleText)) &&
                !documentHasAnimations(document_);
        try {
            return computedItemsInner(element, pseudo);
        }
        finally {
            globalThis.__zipSkipCssAnimationLookup = previousSkipAnimation;
            COMPUTED_SCOPE_KEYS = previousKeys;
            COMPUTED_SCOPE_SHEET_ITEMS = previousSheetItems;
            COMPUTED_SCOPE_INLINE = previousInline;
        }
    }
    function computedItemsInner(element, pseudo) {
        if (pseudo !== '') {
            if (pseudo === '::backdrop') {
                return [{ name: 'overlay', value: 'none', important: false }];
            }
            return [];
        }
        var items = [];
        var hints = presentationalHints(element);
        for (var hint = 0; hint < hints.length; hint++) {
            put(items, hints[hint][0], hints[hint][1], false);
        }
        var sheetItems = stylesheetItems(element);
        for (var sheet = 0; sheet < sheetItems.length; sheet++) {
            put(items, sheetItems[sheet].name, sheetItems[sheet].value, sheetItems[sheet].important);
        }
        var inline = inlineItemsFor(element);
        for (var at = 0; at < inline.length; at++) {
            put(items, inline[at].name, inline[at].value, inline[at].important);
        }
        if (find(items, 'direction') === -1) {
            var directionParent = element.assignedSlot !== null &&
                element.assignedSlot !== undefined ? element.assignedSlot : element.parentNode;
            if (directionParent !== null && directionParent !== undefined &&
                directionParent.nodeType === 11 && directionParent.host !== null &&
                directionParent.host !== undefined) {
                directionParent = directionParent.host;
            }
            var inheritedDirection = 'ltr';
            if (directionParent !== null && directionParent !== undefined &&
                directionParent.nodeType === 1) {
                var parentDirectionItems = computedItems(directionParent, '');
                var parentDirectionPosition = find(parentDirectionItems, 'direction');
                if (parentDirectionPosition !== -1) {
                    var parentDirection = String(parentDirectionItems[parentDirectionPosition].value)
                        .trim().toLowerCase();
                    if (parentDirection === 'rtl')
                        inheritedDirection = 'rtl';
                }
            }
            put(items, 'direction', inheritedDirection, false);
        }
        if (typeof globalThis.__zipSvgAnimatedValue === 'function' &&
            elementHasAnimations(element)) {
            var animatedNames = ['display', 'position', 'float'];
            for (var ai = 0; ai < animatedNames.length; ai++) {
                var animatedName = animatedNames[ai];
                if (find(items, animatedName) !== -1)
                    continue;
                try {
                    var animatedValue = globalThis.__zipSvgAnimatedValue(element, animatedName);
                    if (animatedValue !== null && animatedValue !== undefined &&
                        String(animatedValue).trim() !== '') {
                        put(items, animatedName, String(animatedValue).trim(), false);
                    }
                }
                catch (error) { }
            }
        }
        if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            inNonRenderedSvg(element)) {
            if (find(items, 'width') === -1)
                put(items, 'width', 'auto', false);
            if (find(items, 'height') === -1)
                put(items, 'height', 'auto', false);
        }
        if (find(items, 'display') === -1 && element.namespaceURI === SVG_NS &&
            typeof element.getAttribute === 'function') {
            var displayAttribute = element.getAttribute('display');
            if (displayAttribute !== null && displayAttribute !== undefined &&
                String(displayAttribute).trim() !== '') {
                put(items, 'display', String(displayAttribute).trim(), false);
            }
        }
        if (find(items, 'display') === -1) {
            var displayValue = defaultDisplay(element);
            if (typeof globalThis.__zipSvgAnimatedValue === 'function' &&
                elementHasAnimations(element)) {
                try {
                    var animatedDisplay = globalThis.__zipSvgAnimatedValue(element, 'display');
                    if (animatedDisplay !== null && animatedDisplay !== undefined &&
                        String(animatedDisplay).trim() !== '') {
                        displayValue = String(animatedDisplay).trim();
                    }
                }
                catch (error) { }
            }
            put(items, 'display', displayValue, false);
        }
        if (element.namespaceURI === SVG_NS && !conditionalAllowed(element)) {
            put(items, 'display', 'none', false);
        }
        var dialogElement = element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            element.localName === 'dialog';
        var dialogModal = false;
        if (dialogElement && typeof element.matches === 'function') {
            try {
                dialogModal = element.matches(':modal') === true;
            }
            catch (error) { }
        }
        if (find(items, 'visibility') === -1) {
            put(items, 'visibility', dialogModal ? 'visible' :
                inherited(element, 'visibility', 'visible'), false);
        }
        if (dialogElement) {
            var positionIndex = find(items, 'position');
            if (positionIndex === -1) {
                put(items, 'position', dialogModal ? 'fixed' : 'absolute', false);
            }
            else if (dialogModal) {
                var positionValue = String(items[positionIndex].value).trim().toLowerCase();
                if (positionValue === 'static' || positionValue === 'relative') {
                    put(items, 'position', 'absolute', false);
                }
            }
            if (find(items, 'overflow') === -1) {
                put(items, 'overflow', dialogModal ? 'auto' : 'visible', false);
            }
            if (find(items, 'overlay') === -1) {
                put(items, 'overlay', dialogModal ? 'auto' : 'none', false);
            }
            if (find(items, 'padding') === -1) {
                put(items, 'padding', '16px', false);
            }
            if (find(items, 'border') === -1 && find(items, 'border-style') === -1) {
                put(items, 'border-style', 'solid', false);
            }
            if (find(items, 'border-width') === -1) {
                put(items, 'border-width', '2px', false);
            }
        }
        var popoverElement = element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            typeof element.hasAttribute === 'function' && element.hasAttribute('popover');
        var popoverOpen = false;
        if (popoverElement && typeof element.matches === 'function') {
            try {
                popoverOpen = element.matches(':popover-open') === true;
            }
            catch (error) { }
        }
        if (popoverOpen) {
            if (find(items, 'position') === -1)
                put(items, 'position', 'fixed', false);
            if (find(items, 'inset') === -1) {
                if (find(items, 'top') === -1 && find(items, 'bottom') === -1)
                    put(items, 'top', '0', false);
                if (find(items, 'left') === -1 && find(items, 'right') === -1)
                    put(items, 'left', '0', false);
            }
            if (find(items, 'overflow') === -1)
                put(items, 'overflow', 'auto', false);
        }
        if (find(items, 'color-scheme') === -1) {
            put(items, 'color-scheme', 'normal', false);
        }
        var computedColor = computedColorOf(element, 0);
        put(items, 'color', computedColor, false);
        var colorPosition = find(items, 'color');
        if (colorPosition !== -1) {
            var colorMatch = /^rgba\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)\s*(?:,\s*1(?:\.0+)?\s*)?\)$/i.exec(items[colorPosition].value);
            if (colorMatch !== null) {
                items[colorPosition].value = 'rgb(' + colorMatch[1] + ', ' + colorMatch[2] + ', ' + colorMatch[3] + ')';
            }
        }
        if (find(items, 'background-color') === -1 && find(items, 'background') === -1) {
            var defaultBackground = 'rgba(0, 0, 0, 0)';
            if (element.namespaceURI === MATHML_NS &&
                String(element.localName || '').toLowerCase() === 'merror') {
                defaultBackground = 'rgb(255, 255, 224)';
            }
            put(items, 'background-color', dialogElement ? 'Canvas' : defaultBackground, false);
        }
        var bgColorPosition = find(items, 'background-color');
        var bgPosition = find(items, 'background');
        if (bgPosition !== -1 && (bgColorPosition === -1 || bgPosition > bgColorPosition)) {
            var bgColor = backgroundShorthandColor(items[bgPosition].value);
            if (bgColor !== null) {
                put(items, 'background-color', bgColor, false);
                bgColorPosition = find(items, 'background-color');
            }
        }
        if (bgColorPosition !== -1) {
            var rawBg = String(items[bgColorPosition].value).trim().toLowerCase();
            if (rawBg === 'canvas') {
                items[bgColorPosition].value = canvasColor(element);
            }
            else {
                var normalizedBg = computedBackgroundColor(items[bgColorPosition].value);
                if (normalizedBg !== null)
                    items[bgColorPosition].value = normalizedBg;
            }
        }
        if (find(items, 'background-image') === -1) {
            var shorthandPos = find(items, 'background');
            var shorthandImage = shorthandPos !== -1
                ? backgroundShorthandImage(items[shorthandPos].value) : 'none';
            put(items, 'background-image', shorthandImage, false);
        }
        if (find(items, 'content-visibility') === -1) {
            put(items, 'content-visibility', hiddenUntilFound(element) ? 'hidden' : 'visible', false);
        }
        if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            element.localName === 'canvas') {
            if (find(items, 'width') === -1) {
                put(items, 'width', canvasDimension(element, 'width', 300) + 'px', false);
            }
            if (find(items, 'height') === -1) {
                put(items, 'height', canvasDimension(element, 'height', 150) + 'px', false);
            }
        }
        var preFontSize = computedFontSizeFor(element);
        var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
        var preRootFontSize = rootElement ? computedFontSizeFor(rootElement) : 16;
        put(items, 'font-size', fmtNum(preFontSize) + 'px', false);
        if (element.namespaceURI === MATHML_NS) {
            var mathTag = String(element.localName || '').toLowerCase();
            if (mathTag !== 'math' && find(items, 'direction') === -1) {
                put(items, 'direction', inheritedDirectionOf(element), false);
            }
            if (find(items, 'math-style') === -1) {
                put(items, 'math-style', mathStyleOf(element), false);
            }
            put(items, 'math-depth', String(mathDepthFor(element)), false);
            if (find(items, 'math-shift') === -1) {
                put(items, 'math-shift', 'normal', false);
            }
            if (mathTag === 'merror' && find(items, 'border') === -1) {
                if (find(items, 'border-style') === -1)
                    put(items, 'border-style', 'solid', false);
                if (find(items, 'border-width') === -1)
                    put(items, 'border-width', '1px', false);
                if (find(items, 'border-color') === -1)
                    put(items, 'border-color', 'rgb(255, 0, 0)', false);
            }
            if (mathTag === 'mphantom') {
                put(items, 'visibility', 'hidden', false);
            }
            var mathDisplay = find(items, 'display');
            if (mathDisplay !== -1) {
                var mathDisplayValue = String(items[mathDisplay].value).trim().toLowerCase();
                if (mathDisplayValue === 'contents') {
                    put(items, 'display', 'none', false);
                    mathDisplayValue = 'none';
                }
                var mathPositionPos = find(items, 'position');
                var mathPositionValue = mathPositionPos === -1 ? 'static'
                    : String(items[mathPositionPos].value).trim().toLowerCase();
                var mathFloatPos = find(items, 'float');
                var mathFloatValue = mathFloatPos === -1 ? 'none'
                    : String(items[mathFloatPos].value).trim().toLowerCase();
                if ((mathPositionValue === 'absolute' || mathPositionValue === 'fixed' ||
                    mathFloatValue === 'left' || mathFloatValue === 'right') &&
                    (mathDisplayValue === 'inline' || mathDisplayValue === 'inline-block')) {
                    put(items, 'display', 'block', false);
                }
            }
            put(items, 'writing-mode', 'horizontal-tb', false);
            if (find(items, 'text-transform') === -1) {
                if (mathTag === 'mi') {
                    put(items, 'text-transform', 'math-auto', false);
                }
                else {
                    var inheritedTransform = inherited(element.parentNode, 'text-transform', 'none');
                    put(items, 'text-transform', inheritedTransform, false);
                }
            }
            var mathDirPos = find(items, 'direction');
            var mathRtl = mathDirPos !== -1 &&
                String(items[mathDirPos].value).trim().toLowerCase() === 'rtl';
            var inlineStart = mathRtl ? 'right' : 'left';
            var inlineEnd = mathRtl ? 'left' : 'right';
            var logicalPrefixes = ['padding', 'margin'];
            for (var lp = 0; lp < logicalPrefixes.length; lp++) {
                var prefix = logicalPrefixes[lp];
                var inlineShort = find(items, prefix + '-inline');
                if (inlineShort !== -1) {
                    var inlineValue = items[inlineShort].value;
                    var inlineImportant = items[inlineShort].important;
                    if (find(items, prefix + '-left') === -1) {
                        put(items, prefix + '-left', inlineValue, inlineImportant);
                    }
                    if (find(items, prefix + '-right') === -1) {
                        put(items, prefix + '-right', inlineValue, inlineImportant);
                    }
                }
                var blockShort = find(items, prefix + '-block');
                if (blockShort !== -1) {
                    var blockValue = items[blockShort].value;
                    var blockImportant = items[blockShort].important;
                    if (find(items, prefix + '-top') === -1) {
                        put(items, prefix + '-top', blockValue, blockImportant);
                    }
                    if (find(items, prefix + '-bottom') === -1) {
                        put(items, prefix + '-bottom', blockValue, blockImportant);
                    }
                }
                if (prefix === 'padding' && mathTag === 'mfrac' &&
                    find(items, 'padding') === -1 &&
                    find(items, 'padding-inline') === -1 &&
                    find(items, 'padding-block') === -1 &&
                    find(items, 'padding-left') === -1 &&
                    find(items, 'padding-right') === -1 &&
                    find(items, 'padding-inline-start') === -1 &&
                    find(items, 'padding-inline-end') === -1) {
                    put(items, 'padding-left', '1px', false);
                    put(items, 'padding-right', '1px', false);
                }
                var sideMap = [
                    [prefix + '-block-start', prefix + '-top'],
                    [prefix + '-block-end', prefix + '-bottom'],
                    [prefix + '-inline-start', prefix + '-' + inlineStart],
                    [prefix + '-inline-end', prefix + '-' + inlineEnd]
                ];
                for (var sm = 0; sm < sideMap.length; sm++) {
                    var logPos = find(items, sideMap[sm][0]);
                    var physPos = find(items, sideMap[sm][1]);
                    if (logPos !== -1 && physPos === -1) {
                        put(items, sideMap[sm][1], items[logPos].value, items[logPos].important);
                    }
                    else if (physPos !== -1 && logPos === -1) {
                        put(items, sideMap[sm][0], items[physPos].value, items[physPos].important);
                    }
                }
            }
            if (mathTag === 'math')
                mathRootDefaults(items, preFontSize);
        }
        if (find(items, 'font-family') === -1) {
            var inheritedFamily = inheritedFontFamilyOf(element);
            if (inheritedFamily !== '')
                put(items, 'font-family', inheritedFamily, false);
        }
        if (element.namespaceURI === 'http://www.w3.org/1999/xhtml') {
            var htmlCtx = {
                fontSize: preFontSize, rootFontSize: preRootFontSize,
                viewport: { width: globalThis.innerWidth || 1024,
                    height: globalThis.innerHeight || 768 }
            };
            var htmlLengthDef = { kind: 'length', unitless: 'number' };
            var htmlLengths = ['width', 'height'];
            for (var hlIndex = 0; hlIndex < htmlLengths.length; hlIndex++) {
                var hlName = htmlLengths[hlIndex];
                var hlPos = find(items, hlName);
                if (hlPos === -1)
                    continue;
                var hlNormalized = normalizeLength(htmlLengthDef, items[hlPos].value, 'computed', htmlCtx);
                if (hlNormalized !== null)
                    items[hlPos].value = hlNormalized;
            }
        }
        var needsSvgBlock = element.namespaceURI === SVG_NS;
        if (!needsSvgBlock && typeof globalThis.__zipSvgAnimatedValue === 'function') {
            for (var inlineIndex = 0; inlineIndex < inline.length; inlineIndex++) {
                if (SVG_DEFS[inline[inlineIndex].name] !== undefined) {
                    needsSvgBlock = true;
                    break;
                }
            }
            if (!needsSvgBlock && elementHasAnimations(element)) {
                needsSvgBlock = true;
            }
        }
        if (needsSvgBlock) {
            var fontSize = preFontSize;
            var viewport = svgViewportSize(element);
            var displayPosition = find(items, 'display');
            var displayValue = displayPosition === -1 ? '' : items[displayPosition].value;
            var ctx = { fontSize: fontSize, rootFontSize: preRootFontSize, viewport: viewport,
                resolvePercent: displayValue !== 'none' && displayValue !== 'contents' };
            var svgNames = Object.keys(SVG_DEFS);
            var isSvgElement = element.namespaceURI === SVG_NS;
            for (var svgIndex = 0; svgIndex < svgNames.length; svgIndex++) {
                var propertyName = svgNames[svgIndex];
                if (propertyName === 'marker')
                    continue;
                if (!isSvgElement) {
                    if (propertyName === 'width' || propertyName === 'height' ||
                        propertyName === 'transform')
                        continue;
                    var inlinePosition = find(items, propertyName);
                    var animatedRaw = null;
                    try {
                        animatedRaw = globalThis.__zipSvgAnimatedValue(element, propertyName);
                    }
                    catch (error) { }
                    if (inlinePosition === -1 && (animatedRaw === null || animatedRaw === undefined)) {
                        continue;
                    }
                }
                var specified = specifiedSvgValue(element, propertyName, 0);
                var value = computedSvgValue(propertyName, specified, element, ctx, computedColor);
                put(items, propertyName, value, false);
            }
            var indentPosition = find(items, 'text-indent');
            if (indentPosition !== -1) {
                var indentValue = normalizeLength({ kind: 'length', initial: '0px' }, items[indentPosition].value, 'computed', ctx);
                if (indentValue !== null)
                    items[indentPosition].value = indentValue;
            }
            var markerStart = find(items, 'marker-start');
            var markerMid = find(items, 'marker-mid');
            var markerEnd = find(items, 'marker-end');
            var markerValue = '';
            if (markerStart !== -1 && markerMid !== -1 && markerEnd !== -1 &&
                items[markerStart].value === items[markerMid].value &&
                items[markerStart].value === items[markerEnd].value) {
                markerValue = items[markerStart].value;
            }
            put(items, 'marker', markerValue, false);
        }
        var resolvedBgImage = find(items, 'background-image');
        if (resolvedBgImage !== -1) {
            items[resolvedBgImage].value = absolutizeCssUrls(items[resolvedBgImage].value, element);
        }
        if (SNAPSHOT_SHEETS !== null)
            SNAPSHOT_SHEETS.set(element, items);
        return items;
    }
    function nodeKey(node) {
        if (node === null || node === undefined)
            return 0;
        var key = NODE_KEYS.get(node);
        if (key === undefined) {
            key = NEXT_NODE_KEY++;
            NODE_KEYS.set(node, key);
        }
        return key;
    }
    function attributesKey(element) {
        var attrs = element.attributes;
        if (attrs === null || attrs === undefined)
            return '';
        var parts = [];
        for (var index = 0; index < attrs.length; index++) {
            var attr = attrs[index];
            parts.push(attr.name + '=' + attr.value);
        }
        return parts.join('\u0001');
    }
    function computedCacheKey(element) {
        var document_ = element.ownerDocument || globalThis.document;
        var dialogState = '';
        if (element.localName === 'dialog' && typeof element.matches === 'function') {
            try {
                dialogState = element.matches(':modal') ? 'modal' : 'dialog';
            }
            catch (error) { }
        }
        var popoverState = '';
        if (typeof element.hasAttribute === 'function' && element.hasAttribute('popover') &&
            typeof element.matches === 'function') {
            try {
                popoverState = element.matches(':popover-open') ? 'open' : 'closed';
            }
            catch (error) { }
        }
        var focusState = '';
        if (typeof globalThis.__zipFocusGeneration === 'function') {
            try {
                focusState = String(globalThis.__zipFocusGeneration());
            }
            catch (error) { }
        }
        var directionState = '';
        if (typeof globalThis.__zipDirectionality === 'function') {
            try {
                directionState = globalThis.__zipDirectionality(element);
            }
            catch (error) { }
        }
        var parts = [
            stylesheetKey(document_),
            textOf(element),
            element.localName || '',
            element.namespaceURI || '',
            dialogState,
            popoverState,
            focusState,
            directionState,
            metaColorSchemeValue(element),
            attributesKey(element),
            String(nodeKey(element.parentNode)),
            String(nodeKey(element.previousElementSibling)),
            String(nodeKey(element.nextElementSibling)),
            String(element.parentNode && element.parentNode.childNodes
                ? element.parentNode.childNodes.length : 0)
        ];
        if (typeof globalThis.__zipSmilCacheKey === 'function') {
            try {
                var smilKey = globalThis.__zipSmilCacheKey(element);
                if (smilKey !== '')
                    parts.push(smilKey);
            }
            catch (error) { }
        }
        var node = element.parentNode;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
            parts.push(String(nodeKey(node)) + ':' + (node.localName || '') + ':' + attributesKey(node));
            node = node.parentNode;
            depth++;
        }
        return parts.join('\u0002');
    }
    function itemsOf(target) {
        if (COMPUTED.has(target)) {
            var element = elementOf(target);
            var key = computedCacheKey(element);
            var cached = COMPUTED_ITEMS.get(target);
            if (cached !== undefined && cached.key === key) {
                return cached.items;
            }
            var items = computedItems(element, COMPUTED.get(target));
            COMPUTED_ITEMS.set(target, { key: key, items: items });
            return items;
        }
        return parse(textOf(elementOf(target)));
    }
    function commit(target, items) {
        // A computed declaration is read-only: a write does nothing.
        if (COMPUTED.has(target))
            return;
        var element = elementOf(target);
        var serialized = serialize(items);
        globalThis.__zipCSPBypassStyleAttribute = true;
        try {
            globalThis.__zipAttributeSet(element, 'style', serialized);
        }
        finally {
            globalThis.__zipCSPBypassStyleAttribute = false;
        }
        element.__zipCSSOMStyleAttr = serialized;
    }
    function CSSStyleDeclaration() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.toStringTag, {
        value: 'CSSStyleDeclaration', configurable: true
    });
    function accessor(name, get, set) {
        Object.defineProperty(CSSStyleDeclaration.prototype, name, {
            get: get, set: set, enumerable: true, configurable: true
        });
    }
    function method(name, value) {
        Object.defineProperty(CSSStyleDeclaration.prototype, name, {
            value: value, writable: true, enumerable: true, configurable: true
        });
    }
    accessor('cssText', function () { return serialize(itemsOf(this)); }, function (text) {
        elementOf(this);
        if (COMPUTED.has(this))
            return;
        commit(this, parse(String(text)));
    });
    accessor('length', function () { return itemsOf(this).length; });
    accessor('parentRule', function () { elementOf(this); return null; });
    accessor('overlay', function () { return this.getPropertyValue('overlay'); }, function (value) { this.setProperty('overlay', value); });
    // The standard returns the property name here, not the serialized
    // declaration, and the empty string when the index is out of range.
    method('item', function (index) {
        var items = itemsOf(this);
        var position = toUnsignedLong(index);
        return position >= items.length ? '' : items[position].name;
    });
    method('getPropertyValue', function (name) {
        var items = itemsOf(this);
        var key = String(name);
        if (/[A-Z]/.test(key))
            key = dashedName(key);
        key = key.toLowerCase();
        var position = find(items, key);
        if (position === -1 && key === 'marker')
            return markerFromItems(items);
        return position === -1 ? '' : items[position].value;
    });
    method('getPropertyPriority', function (name) {
        var items = itemsOf(this);
        var position = find(items, String(name).toLowerCase());
        return position !== -1 && items[position].important ? 'important' : '';
    });
    method('setProperty', function (name, value, priority) {
        var property = String(name).toLowerCase();
        if (!isName(property)) {
            return;
        }
        if (COMPUTED.has(this)) {
            return;
        }
        var element = elementOf(this);
        var rawText = value === null || value === undefined ? '' : String(value).trim();
        var text = prepareDeclaration(property, rawText, element);
        if (text === null) {
            return;
        }
        var items = itemsOf(this);
        var position = find(items, property);
        var wanted = priority === undefined || priority === null ? '' : String(priority);
        if (text === '') {
            if (property === 'marker') {
                setMarkerShorthand(items, '');
                commit(this, items);
                return;
            }
            if (position !== -1) {
                items.splice(position, 1);
                commit(this, items);
            }
            return;
        }
        if (wanted !== '' && wanted !== 'important') {
            return;
        }
        if (property === 'marker') {
            setMarkerShorthand(items, text);
        }
        else {
            put(items, property, text, wanted === 'important');
        }
        commit(this, items);
    });
    method('removeProperty', function (name) {
        var items = itemsOf(this);
        var key = String(name).toLowerCase();
        if (key === 'marker') {
            var combined = markerFromItems(items);
            if (combined === '' && !COMPUTED.has(this)) {
                var markerPosition = find(items, 'marker');
                if (markerPosition === -1)
                    return '';
                combined = items[markerPosition].value;
            }
            if (!COMPUTED.has(this)) {
                setMarkerShorthand(items, '');
                commit(this, items);
            }
            return combined;
        }
        var position = find(items, key);
        if (position === -1) {
            return '';
        }
        var value = items[position].value;
        if (!COMPUTED.has(this)) {
            items.splice(position, 1);
            commit(this, items);
        }
        return value;
    });
    PROPERTIES.forEach(function (name) {
        var camel = camelCase(name);
        var lowerCamel = camel.charAt(0).toLowerCase() + camel.slice(1);
        var names = camel === name ? [name] : [camel, name];
        if (camel[0] === '-' || name[0] === '-') {
            if (names.indexOf(lowerCamel) === -1)
                names.push(lowerCamel);
        }
        names.forEach(function (accessorName) {
            accessor(accessorName, function () {
                var items = itemsOf(this);
                var position = find(items, name);
                if (position === -1 && name === 'marker')
                    return markerFromItems(items);
                return position === -1 ? '' : items[position].value;
            }, function (value) {
                if (COMPUTED.has(this))
                    return;
                var element = elementOf(this);
                var rawText = value === null || value === undefined ? '' : String(value).trim();
                var text = prepareDeclaration(name, rawText, element);
                if (text === null)
                    return;
                var items = itemsOf(this);
                var position = find(items, name);
                if (text === '') {
                    if (name === 'marker') {
                        setMarkerShorthand(items, '');
                        commit(this, items);
                        return;
                    }
                    if (position !== -1) {
                        items.splice(position, 1);
                        commit(this, items);
                    }
                    return;
                }
                if (name === 'marker') {
                    setMarkerShorthand(items, text);
                }
                else {
                    put(items, name, text, false);
                }
                commit(this, items);
            });
        });
    });
    var handler = {
        get: function (target, key, receiver) {
            if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
                var items = itemsOf(receiver);
                var position = toUnsignedLong(key);
                return position >= items.length ? undefined : items[position].name;
            }
            var value = Reflect.get(target, key, receiver);
            if (value === undefined && typeof key === 'string' && SVG_DEFS[key] !== undefined) {
                var method = target.getPropertyValue;
                if (typeof method === 'function') {
                    return method.call(receiver, key);
                }
            }
            return value;
        },
        has: function (target, key) {
            if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
                return toUnsignedLong(key) < itemsOf(target).length;
            }
            if (typeof key === 'string' && SVG_DEFS[key] !== undefined)
                return true;
            return Reflect.has(target, key);
        },
        set: function (target, key, value, receiver) {
            return Reflect.set(target, key, value, receiver);
        },
        getOwnPropertyDescriptor: function (target, key) {
            if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
                var items = itemsOf(target);
                var position = toUnsignedLong(key);
                if (position >= items.length) {
                    return undefined;
                }
                return {
                    value: items[position].name,
                    writable: false, enumerable: true, configurable: true
                };
            }
            return Reflect.getOwnPropertyDescriptor(target, key);
        }
    };
    function prepareDeclaration(name, raw, element) {
        var text = String(raw).trim();
        if (text === '')
            return text;
        if (name === 'glyph-orientation-horizontal')
            return null;
        if (name === 'baseline-source')
            return 'auto';
        if (name === 'math-style' || name === 'math-shift') {
            var keyword = text.toLowerCase();
            return keyword === 'normal' || keyword === 'compact' ? keyword : null;
        }
        if (name === 'math-depth') {
            var depthText = text.toLowerCase();
            if (depthText === 'auto-add')
                return depthText;
            var addValue = /^add\((\d+)\)$/.exec(depthText);
            if (addValue !== null)
                return 'add(' + String(parseInt(addValue[1], 10)) + ')';
            if (/^\d+$/.test(depthText))
                return String(parseInt(depthText, 10));
            return null;
        }
        var def = SVG_DEFS[name];
        if (def === undefined)
            return text;
        var isSvg = element !== null && element !== undefined &&
            element.namespaceURI === SVG_NS;
        if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') &&
            !isSvg) {
            return text;
        }
        var normalized = normalizeSvgSpecified(name, text, 'specified');
        return normalized === null ? null : normalized;
    }
    function markerFromItems(items) {
        var names = ['marker-start', 'marker-mid', 'marker-end'];
        var first = null;
        for (var index = 0; index < names.length; index++) {
            var position = find(items, names[index]);
            if (position === -1)
                return '';
            if (first === null)
                first = items[position].value;
            else if (items[position].value !== first)
                return '';
        }
        return first === null ? '' : first;
    }
    function setMarkerShorthand(items, text) {
        var names = ['marker-start', 'marker-mid', 'marker-end'];
        var markerPosition = find(items, 'marker');
        if (markerPosition !== -1)
            items.splice(markerPosition, 1);
        if (text === '') {
            for (var remove = 0; remove < names.length; remove++) {
                var removePosition = find(items, names[remove]);
                if (removePosition !== -1)
                    items.splice(removePosition, 1);
            }
            return;
        }
        for (var index = 0; index < names.length; index++) {
            put(items, names[index], text, false);
        }
    }
    function declarationFor(element) {
        var existing = DECLS.get(element);
        if (existing !== undefined) {
            return existing;
        }
        var target = Object.create(CSSStyleDeclaration.prototype);
        var proxy = new Proxy(target, handler);
        ELEMENTS.set(proxy, element);
        ELEMENTS.set(target, element);
        DECLS.set(element, proxy);
        return proxy;
    }
    function computedFor(element, pseudo) {
        var key = pseudo === undefined || pseudo === null ? '' : String(pseudo);
        var cache = COMPUTED_CACHE.get(element);
        if (cache === undefined) {
            cache = Object.create(null);
            COMPUTED_CACHE.set(element, cache);
        }
        if (cache[key] !== undefined) {
            return cache[key];
        }
        var target = Object.create(CSSStyleDeclaration.prototype);
        var proxy = new Proxy(target, handler);
        ELEMENTS.set(proxy, element);
        ELEMENTS.set(target, element);
        COMPUTED.set(proxy, key);
        COMPUTED.set(target, key);
        cache[key] = proxy;
        return proxy;
    }
    function getComputedStyle(element, pseudo) {
        if (!element || typeof element !== 'object' || element.nodeType !== 1) {
            throw new TypeError("Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.");
        }
        return computedFor(element, pseudo);
    }
    globalThis.__zipComputedSnapshot = function (element) {
        if (!element || typeof element !== 'object' || element.nodeType !== 1)
            return null;
        var sheetMap = new Map();
        var preview = null;
        var cache = Object.create(null);
        var colorCache = null;
        var fontSizeCache = null;
        var rootFontSizeCache = null;
        var animationsActiveCache = null;
        function animationsActive() {
            if (animationsActiveCache !== null)
                return animationsActiveCache;
            animationsActiveCache = false;
            var node = element;
            var depth = 0;
            while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
                var styleText = node.getAttribute ? node.getAttribute('style') : null;
                if (styleText !== null && styleText !== undefined &&
                    /animation|transition/i.test(String(styleText))) {
                    animationsActiveCache = true;
                    break;
                }
                if (typeof globalThis.__zipElementHasAnimations === 'function' &&
                    globalThis.__zipElementHasAnimations(node)) {
                    animationsActiveCache = true;
                    break;
                }
                node = node.parentNode;
                depth++;
            }
            if (!animationsActiveCache) {
                var document_ = element.ownerDocument || globalThis.document;
                if (document_ && typeof document_.querySelectorAll === 'function') {
                    var styleNodes = document_.querySelectorAll('style');
                    for (var index = 0; index < styleNodes.length; index++) {
                        var content = styleNodes[index].textContent;
                        if (content && /@keyframes|animation\s*:|transition\s*:/i.test(String(content))) {
                            animationsActiveCache = true;
                            break;
                        }
                    }
                }
            }
            return animationsActiveCache;
        }
        function withSheets(fn) {
            var previous = SNAPSHOT_SHEETS;
            var previousSkip = SKIP_ANIMATED_LOOKUP;
            SNAPSHOT_SHEETS = sheetMap;
            if (!animationsActive())
                SKIP_ANIMATED_LOOKUP = true;
            try {
                return fn();
            }
            finally {
                SNAPSHOT_SHEETS = previous;
                SKIP_ANIMATED_LOOKUP = previousSkip;
            }
        }
        function ensurePreview() {
            if (preview !== null)
                return preview;
            preview = [];
            var hints = presentationalHints(element);
            for (var hint = 0; hint < hints.length; hint++) {
                put(preview, hints[hint][0], hints[hint][1], false);
            }
            withSheets(function () {
                var sheetItems = stylesheetItems(element);
                for (var sheet = 0; sheet < sheetItems.length; sheet++) {
                    put(preview, sheetItems[sheet].name, sheetItems[sheet].value, sheetItems[sheet].important);
                }
            });
            var inline = parse(textOf(element));
            for (var at = 0; at < inline.length; at++) {
                put(preview, inline[at].name, inline[at].value, inline[at].important);
            }
            return preview;
        }
        function computeValue(name) {
            if ((name === 'width' || name === 'height') &&
                element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
                inNonRenderedSvg(element)) {
                return 'auto';
            }
            if (name === 'font-size') {
                return withSheets(function () {
                    return fmtNum(computedFontSizeFor(element)) + 'px';
                });
            }
            if (name === 'display') {
                var displayItems = computedItems(element, '');
                var displayPosition = find(displayItems, 'display');
                return displayPosition === -1 ? '' : displayItems[displayPosition].value;
            }
            if (name === 'color-scheme') {
                var schemeItems = ensurePreview();
                var schemePosition = find(schemeItems, 'color-scheme');
                if (schemePosition !== -1)
                    return schemeItems[schemePosition].value;
                var fullSchemeItems = computedItems(element, '');
                var fullSchemePosition = find(fullSchemeItems, 'color-scheme');
                return fullSchemePosition === -1 ? 'normal' : fullSchemeItems[fullSchemePosition].value;
            }
            if (SVG_DEFS[name] !== undefined) {
                return withSheets(function () {
                    var specified = specifiedSvgValue(element, name, 0);
                    if (colorCache === null)
                        colorCache = computedColorOf(element, 0);
                    if (fontSizeCache === null) {
                        fontSizeCache = computedFontSizeFor(element);
                        var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
                        rootFontSizeCache = rootElement ? computedFontSizeFor(rootElement) : 16;
                    }
                    var ctx = { fontSize: fontSizeCache, rootFontSize: rootFontSizeCache,
                        viewport: svgViewportSize(element), resolvePercent: true };
                    return computedSvgValue(name, specified, element, ctx, colorCache);
                });
            }
            var cssItems = ensurePreview();
            var cssPosition = find(cssItems, name);
            if (cssPosition !== -1)
                return cssItems[cssPosition].value;
            var fullItems = computedItems(element, '');
            var fullPosition = find(fullItems, name);
            return fullPosition === -1 ? '' : fullItems[fullPosition].value;
        }
        return new Proxy(cache, {
            get: function (target, name, receiver) {
                if (typeof name !== 'string')
                    return undefined;
                if (name === 'overlay' && COMPUTED.get(receiver) === '::backdrop')
                    return 'none';
                if (name in target)
                    return target[name];
                var value = computeValue(name);
                target[name] = value;
                return value;
            },
            has: function (target, name) {
                return true;
            },
            set: function (target, name, value) {
                target[name] = value;
                return true;
            }
        });
    };
    Object.defineProperty(getComputedStyle, 'length', { value: 1, configurable: true });
    globalThis.getComputedStyle = getComputedStyle;
    Object.defineProperty(Element.prototype, 'style', {
        get: function () { return declarationFor(requireElement(this)); },
        // The attribute is `[PutForwards=cssText]`, so a write replaces the text
        // of the `style` attribute instead of the declaration object.
        set: function (value) {
            commit(declarationFor(requireElement(this)), parse(String(value)));
        },
        enumerable: true,
        configurable: true
    });
    globalThis.__zipComputedFontSize = computedFontSizeFor;
    globalThis.__zipLengthFactor = function (unit, element) {
        var font = 16;
        var root = 16;
        if (element && element.nodeType === 1) {
            font = computedFontSizeFor(element);
            var doc = element.ownerDocument || globalThis.document;
            var rootEl = doc && doc.documentElement;
            if (rootEl)
                root = computedFontSizeFor(rootEl);
        }
        return lengthFactor(unit, {
            fontSize: font, rootFontSize: root,
            viewport: { width: globalThis.innerWidth || 1024,
                height: globalThis.innerHeight || 768 }
        });
    };
    globalThis.__zipCssSupports = function (property, value) {
        var name = String(property).toLowerCase();
        var text = value === null || value === undefined ? '' : String(value).trim();
        if (text === '')
            return false;
        if (name === 'glyph-orientation-horizontal')
            return false;
        if (SVG_DEFS[name] === undefined)
            return PROPERTIES.indexOf(name) !== -1;
        if (name === 'marker')
            return normalizePaint(text, { single: true }) !== null;
        return normalizeSvgSpecified(name, text, 'specified') !== null;
    };
    globalThis.CSSStyleDeclaration = CSSStyleDeclaration;
    function CSSKeywordValue(value) {
        if (!(this instanceof CSSKeywordValue)) {
            throw new TypeError("Failed to construct 'CSSKeywordValue': Please use the 'new' operator.");
        }
        this.value = String(value);
    }
    CSSKeywordValue.prototype.toString = function () { return this.value; };
    Object.defineProperty(CSSKeywordValue.prototype, Symbol.toStringTag, {
        value: 'CSSKeywordValue', configurable: true
    });
    globalThis.CSSKeywordValue = CSSKeywordValue;
    function CSSUnitValue(value, unit) {
        if (!(this instanceof CSSUnitValue)) {
            throw new TypeError("Failed to construct 'CSSUnitValue': Please use the 'new' operator.");
        }
        this.value = Number(value);
        this.unit = String(unit);
    }
    CSSUnitValue.prototype.toString = function () {
        return String(this.value) + (this.unit === 'number' ? '' : this.unit);
    };
    Object.defineProperty(CSSUnitValue.prototype, Symbol.toStringTag, {
        value: 'CSSUnitValue', configurable: true
    });
    globalThis.CSSUnitValue = CSSUnitValue;
    if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
        globalThis.CSS = {};
    }
    ['px', 'cm', 'mm', 'q', 'in', 'pt', 'pc', 'em', 'ex', 'ch', 'rem',
        'lh', 'rlh', 'vw', 'vh', 'vmin', 'vmax', 'vb', 'vi', 'svw', 'svh',
        'lvw', 'lvh', 'dvw', 'dvh', 'cap', 'ic'].forEach(function (unit) {
        if (typeof globalThis.CSS[unit] !== 'function') {
            globalThis.CSS[unit] = function (value) {
                return new CSSUnitValue(value, unit);
            };
        }
    });
    if (typeof globalThis.CSS.number !== 'function') {
        globalThis.CSS.number = function (value) {
            return new CSSUnitValue(value, 'number');
        };
    }
    if (typeof globalThis.CSS.percent !== 'function') {
        globalThis.CSS.percent = function (value) {
            return new CSSUnitValue(value, '%');
        };
    }
    function StylePropertyMap() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(StylePropertyMap.prototype, Symbol.toStringTag, {
        value: 'StylePropertyMap', configurable: true
    });
    var STYLE_MAPS = new WeakMap();
    function styleMapFor(element) {
        var existing = STYLE_MAPS.get(element);
        if (existing !== undefined)
            return existing;
        var map = Object.create(StylePropertyMap.prototype);
        Object.defineProperty(map, '_element', { value: element, configurable: true });
        STYLE_MAPS.set(element, map);
        return map;
    }
    function styleMapElement(map) {
        if (!map || typeof map !== 'object' || map._element === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return map._element;
    }
    Object.defineProperties(StylePropertyMap.prototype, {
        size: {
            get: function () { return styleMapElement(this).style.length; },
            configurable: true
        },
        set: {
            value: function (property, value) {
                var element = styleMapElement(this);
                var text = value !== null && typeof value === 'object' && value.value !== undefined
                    ? (value.unit !== undefined && value.unit !== null
                        ? String(value.value) + String(value.unit)
                        : String(value.value))
                    : String(value);
                element.style.setProperty(String(property), text);
            },
            writable: true, configurable: true
        },
        get: {
            value: function (property) {
                var element = styleMapElement(this);
                var value = element.style.getPropertyValue(String(property));
                if (value === '')
                    return undefined;
                var dimension = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(value.trim());
                if (dimension !== null) {
                    return new CSSUnitValue(Number(dimension[1]), dimension[2]);
                }
                return new CSSKeywordValue(value);
            },
            writable: true, configurable: true
        },
        has: {
            value: function (property) {
                return styleMapElement(this).style.getPropertyValue(String(property)) !== '';
            },
            writable: true, configurable: true
        },
        delete: {
            value: function (property) {
                var element = styleMapElement(this);
                var had = element.style.getPropertyValue(String(property)) !== '';
                element.style.removeProperty(String(property));
                return had;
            },
            writable: true, configurable: true
        },
        clear: {
            value: function () {
                var element = styleMapElement(this);
                var names = [];
                for (var index = 0; index < element.style.length; index++) {
                    names.push(element.style[index]);
                }
                for (var at = 0; at < names.length; at++) {
                    element.style.removeProperty(names[at]);
                }
            },
            writable: true, configurable: true
        }
    });
    globalThis.StylePropertyMap = StylePropertyMap;
    Object.defineProperty(Element.prototype, 'attributeStyleMap', {
        get: function () { return styleMapFor(requireElement(this)); },
        enumerable: true, configurable: true
    });
    // A parsed element keeps `Element.prototype`, so the accessor sits there
    // and checks the name of the element.
    Object.defineProperty(Element.prototype, 'sheet', {
        get: function () {
            requireElement(this);
            if (this.localName === 'style')
                return styleSheetFor(this);
            if (this.localName === 'link') {
                var sheet = LINK_SHEETS.get(this);
                return sheet === undefined ? null : sheet;
            }
            return null;
        },
        enumerable: true,
        configurable: true
    });
    function workletDataText(href) {
        var comma = href.indexOf(',');
        if (comma < 0)
            return null;
        var meta = href.slice(5, comma);
        var body = href.slice(comma + 1);
        try {
            if (meta.indexOf(';base64') >= 0)
                return atob(body);
            return decodeURIComponent(body);
        }
        catch (error) {
            return null;
        }
    }
    function workletAbortError() {
        return new DOMException('The worklet module could not be loaded', 'AbortError');
    }
    function workletImportsAllowed(text, base, doc) {
        if (typeof text !== 'string' || !doc) {
            return true;
        }
        var pattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
        var match;
        while ((match = pattern.exec(text)) !== null) {
            var target;
            try {
                target = new URL(match[1], base).href;
            }
            catch (error) {
                continue;
            }
            if (typeof globalThis.__zipMixedContentURL === 'function' &&
                globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
                return false;
            }
            if (typeof globalThis.__zipCSPAllowFetch === 'function' &&
                globalThis.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false) {
                return false;
            }
        }
        return true;
    }
    function workletFetch(href, doc) {
        var check = function (next) {
            if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                globalThis.__zipCSPAllowFetch(doc, 'script-src', next, {}) === false) {
                return false;
            }
            return true;
        };
        if (typeof globalThis.__zipFetchScript === 'function') {
            return globalThis.__zipFetchScript(href, {
                method: 'GET', mode: 'no-cors', credentials: 'same-origin'
            }, check).then(function (response) {
                if (!response || response.ok === false) {
                    throw workletAbortError();
                }
                if (typeof response.text === 'function') {
                    return response.text().then(function (text) {
                        if (!workletImportsAllowed(text, href, doc)) {
                            throw workletAbortError();
                        }
                        return undefined;
                    });
                }
                return undefined;
            }, function () {
                throw workletAbortError();
            });
        }
        return Promise.resolve();
    }
    function workletAddModule(url) {
        var doc = typeof document === 'undefined' ? null : document;
        var base = doc && (doc.URL || doc.baseURI) ||
            (typeof location === 'object' && location && location.href) || '';
        var href;
        try {
            href = new URL(String(url), base).href;
        }
        catch (error) {
            try {
                href = new URL(String(url)).href;
            }
            catch (fallbackError) {
                return Promise.reject(new TypeError('Failed to load worklet module'));
            }
        }
        if (typeof globalThis.__zipMixedContentURL === 'function' &&
            globalThis.__zipMixedContentURL(href, 'script', doc) === null) {
            return Promise.reject(workletAbortError());
        }
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'script-src', href, {}) === false) {
            return Promise.reject(new TypeError('Failed to load worklet module'));
        }
        if (href.indexOf('data:') === 0) {
            var text = workletDataText(href);
            if (text === null)
                return Promise.resolve();
            var match = /import\s+['"]([^'"]+)['"]/.exec(text);
            if (!match)
                return Promise.resolve();
            var target;
            try {
                target = new URL(match[1], base).href;
            }
            catch (error) {
                return Promise.reject(new TypeError('Failed to load worklet module'));
            }
            if (typeof globalThis.__zipMixedContentURL === 'function' &&
                globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
                return Promise.reject(workletAbortError());
            }
            if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                globalThis.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false) {
                return Promise.reject(new TypeError('Failed to load worklet module'));
            }
            return workletFetch(target, doc);
        }
        if (href.indexOf('blob:') === 0) {
            var blob = typeof globalThis.__zipObjectUrl === 'function'
                ? globalThis.__zipObjectUrl(href) : undefined;
            if (!blob || typeof blob.text !== 'function')
                return Promise.resolve();
            return blob.text().then(function (text) {
                if (!workletImportsAllowed(text, href, doc)) {
                    throw workletAbortError();
                }
                return undefined;
            }, function () {
                throw workletAbortError();
            });
        }
        return workletFetch(href, doc);
    }
    function makeWorklet(name) {
        var worklet = {
            addModule: function addModule(url) { return workletAddModule(url); }
        };
        Object.defineProperty(worklet, Symbol.toStringTag, {
            value: name, configurable: true
        });
        return worklet;
    }
    if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
        globalThis.CSS = {};
    }
    if (globalThis.CSS.paintWorklet === undefined) {
        Object.defineProperty(globalThis.CSS, 'paintWorklet', {
            value: makeWorklet('PaintWorklet'), enumerable: true, configurable: true
        });
    }
    if (globalThis.CSS.layoutWorklet === undefined) {
        Object.defineProperty(globalThis.CSS, 'layoutWorklet', {
            value: makeWorklet('LayoutWorklet'), enumerable: true, configurable: true
        });
    }
    if (globalThis.CSS.animationWorklet === undefined) {
        Object.defineProperty(globalThis.CSS, 'animationWorklet', {
            value: makeWorklet('AnimationWorklet'), enumerable: true, configurable: true
        });
    }
})();
