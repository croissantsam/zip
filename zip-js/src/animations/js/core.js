(function () {
    'use strict';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var WA = new WeakMap();
    var TRANSITIONS = new WeakMap();
    var LAST = new WeakMap();
    var CSS_START = new WeakMap();
    function now() {
        return Date.now();
    }
    function svgElement(value) {
        return value !== null && value !== undefined &&
            typeof value === 'object' && value.nodeType === 1 &&
            value.namespaceURI === SVG_NS;
    }
    function dashedName(name) {
        if (name === 'cssFloat')
            return 'float';
        if (name === 'cssOffset')
            return 'offset';
        return String(name).replace(/[A-Z]/g, function (letter) {
            return '-' + letter.toLowerCase();
        });
    }
    function hookName(name) {
        var key = String(name);
        if (key === 'pathLength')
            return 'path-length';
        return dashedName(key);
    }
    function parseDeclarations(text) {
        var result = Object.create(null);
        var source = String(text || '');
        var current = '';
        var quote = '';
        var depth = 0;
        var parts = [];
        for (var index = 0; index < source.length; index++) {
            var ch = source.charAt(index);
            if (quote !== '') {
                current += ch;
                if (ch === '\\') {
                    if (index + 1 < source.length)
                        current += source.charAt(++index);
                }
                else if (ch === quote) {
                    quote = '';
                }
                continue;
            }
            if (ch === '"' || ch === "'") {
                quote = ch;
                current += ch;
                continue;
            }
            if (ch === '(')
                depth++;
            else if (ch === ')' && depth > 0)
                depth--;
            if (ch === ';' && depth === 0) {
                parts.push(current);
                current = '';
                continue;
            }
            current += ch;
        }
        if (current !== '')
            parts.push(current);
        for (var p = 0; p < parts.length; p++) {
            var part = parts[p];
            var colon = part.indexOf(':');
            if (colon === -1)
                continue;
            var name = part.slice(0, colon).trim().toLowerCase();
            if (name === '')
                continue;
            var value = part.slice(colon + 1).trim();
            var important = /!\s*important\s*$/i;
            if (important.test(value))
                value = value.replace(important, '').trim();
            result[name] = value;
        }
        return result;
    }
    function inlineMap(element) {
        if (!element || typeof element.getAttribute !== 'function')
            return Object.create(null);
        return parseDeclarations(element.getAttribute('style') || '');
    }
    function inlineValue(element, name) {
        var map = inlineMap(element);
        return map[name] !== undefined ? map[name] : '';
    }
    function attributeOrInline(element, name) {
        var map = inlineMap(element);
        if (map[name] !== undefined)
            return map[name];
        if (svgElement(element) && typeof element.getAttribute === 'function') {
            var raw = element.getAttribute(name === 'path-length' ? 'pathLength' : name);
            if (raw !== null && raw !== undefined)
                return String(raw);
        }
        return '';
    }
    // ----- Timing functions -------------------------------------------------
    function cubicBezier(x1, y1, x2, y2) {
        if (x1 === y1 && x2 === y2)
            return function (x) { return x; };
        return function (x) {
            if (x <= 0)
                return 0;
            if (x >= 1)
                return 1;
            var low = 0, high = 1;
            var t = x;
            for (var i = 0; i < 40; i++) {
                var mt = 1 - t;
                var bx = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
                if (Math.abs(bx - x) < 1e-7)
                    break;
                if (bx < x)
                    low = t;
                else
                    high = t;
                t = (low + high) / 2;
            }
            var m = 1 - t;
            return 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t;
        };
    }
    function stepFunction(count, position) {
        return function (x) {
            if (x <= 0) {
                if (position === 'start' || position === 'jump-start')
                    return 1 / count;
                return 0;
            }
            if (x >= 1)
                return 1;
            if (position === 'start' || position === 'jump-start') {
                return Math.ceil(x * count) / count;
            }
            if (position === 'jump-none') {
                return Math.min(1, Math.floor(x * count) / count);
            }
            return Math.floor(x * count) / count;
        };
    }
    function parseEasing(text) {
        var value = String(text || '').trim().toLowerCase();
        if (value === '' || value === 'linear')
            return function (x) { return x; };
        if (value === 'ease')
            return cubicBezier(0.25, 0.1, 0.25, 1);
        if (value === 'ease-in')
            return cubicBezier(0.42, 0, 1, 1);
        if (value === 'ease-out')
            return cubicBezier(0, 0, 0.58, 1);
        if (value === 'ease-in-out')
            return cubicBezier(0.42, 0, 0.58, 1);
        var steps = /^steps\(\s*([0-9]+)\s*(?:,\s*([a-z-]+)\s*)?\)$/.exec(value);
        if (steps !== null) {
            return stepFunction(Math.max(1, Number(steps[1])), steps[2] || 'end');
        }
        var bezier = /^cubic-bezier\(\s*([^)]+)\)$/.exec(value);
        if (bezier !== null) {
            var parts = bezier[1].split(',');
            if (parts.length === 4) {
                var numbers = parts.map(function (item) { return Number(item.trim()); });
                if (numbers.every(function (item) { return isFinite(item); })) {
                    return cubicBezier(numbers[0], numbers[1], numbers[2], numbers[3]);
                }
            }
        }
        return function (x) { return x; };
    }
    function parseTime(text) {
        var value = String(text || '').trim().toLowerCase();
        if (value === '')
            return 0;
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)?$/.exec(value);
        if (match === null)
            return 0;
        var number = Number(match[1]);
        if (!isFinite(number))
            return 0;
        return (match[2] === 'ms') ? number : number * 1000;
    }
    // ----- Values -----------------------------------------------------------
    var NAMED_COLORS = {
        black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0],
        green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
        gray: [128, 128, 128], grey: [128, 128, 128], lime: [0, 255, 0],
        navy: [0, 0, 128], purple: [128, 0, 128], silver: [192, 192, 192],
        maroon: [128, 0, 0], olive: [128, 128, 0], teal: [0, 128, 128],
        orange: [255, 165, 0], aqua: [0, 255, 255], cyan: [0, 255, 255],
        fuchsia: [255, 0, 255], magenta: [255, 0, 255], transparent: [0, 0, 0, 0]
    };
    function roundChannel(value) {
        return Math.round(Math.min(255, Math.max(0, value)));
    }
    function parseColorValue(text) {
        var value = String(text || '').trim().toLowerCase();
        if (value === '')
            return null;
        if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, value)) {
            var named = NAMED_COLORS[value];
            return { r: named[0], g: named[1], b: named[2], a: named.length > 3 ? named[3] : 1 };
        }
        if (value.charAt(0) === '#') {
            var hex = value.slice(1);
            if (!/^[0-9a-f]+$/.test(hex))
                return null;
            if (hex.length === 3 || hex.length === 4) {
                var a = hex.length === 4 ? parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
                return {
                    r: parseInt(hex.charAt(0) + hex.charAt(0), 16),
                    g: parseInt(hex.charAt(1) + hex.charAt(1), 16),
                    b: parseInt(hex.charAt(2) + hex.charAt(2), 16), a: a
                };
            }
            if (hex.length === 6 || hex.length === 8) {
                var alpha = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
                return {
                    r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16),
                    b: parseInt(hex.slice(4, 6), 16), a: alpha
                };
            }
            return null;
        }
        var match = /^rgba?\(([^()]*)\)$/.exec(value);
        if (match !== null) {
            var parts = match[1].split(',');
            if (parts.length !== 3 && parts.length !== 4)
                return null;
            var channels = [];
            for (var i = 0; i < 3; i++) {
                var part = parts[i].trim();
                var percent = part.slice(-1) === '%';
                var number = Number(percent ? part.slice(0, -1) : part);
                if (!isFinite(number))
                    return null;
                channels.push(percent ? number * 2.55 : number);
            }
            var alphaValue = 1;
            if (parts.length === 4) {
                var aText = parts[3].trim();
                alphaValue = Number(aText.slice(-1) === '%' ? aText.slice(0, -1) / 100 : aText);
                if (!isFinite(alphaValue))
                    return null;
            }
            return { r: channels[0], g: channels[1], b: channels[2], a: alphaValue };
        }
        return null;
    }
    function formatColorValue(color) {
        var r = roundChannel(color.r);
        var g = roundChannel(color.g);
        var b = roundChannel(color.b);
        if (color.a === undefined || color.a >= 1) {
            return 'rgb(' + r + ', ' + g + ', ' + b + ')';
        }
        return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + Number(color.a.toFixed(6)) + ')';
    }
    function parseNumericValue(text) {
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(String(text).trim());
        if (match === null)
            return null;
        var number = Number(match[1]);
        if (!isFinite(number))
            return null;
        return { value: number, unit: match[2].toLowerCase() };
    }
    function formatNumber(value) {
        var rounded = Number(value.toFixed(6));
        if (Object.is(rounded, -0))
            rounded = 0;
        return String(rounded);
    }
    function splitList(text) {
        var value = String(text).trim();
        if (value === '')
            return [];
        return value.split(/[\s,]+/).filter(function (part) { return part !== ''; });
    }
    var LENGTH_FACTORS = {
        px: 1, 'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
        pt: 96 / 72, pc: 16, em: 16, rem: 16, ex: 8, ch: 8
    };
    var NONNEGATIVE = {
        r: true, rx: true, ry: true, width: true, height: true,
        'stroke-width': true, 'path-length': true
    };
    function toPxToken(token) {
        if (token.unit === '' || token.unit === '%')
            return token;
        var factor = LENGTH_FACTORS[token.unit];
        if (factor === undefined)
            return token;
        return { value: token.value * factor, unit: 'px' };
    }
    function parseNumericList(text) {
        var parts = splitList(text);
        if (parts.length === 0)
            return null;
        var list = [];
        for (var i = 0; i < parts.length; i++) {
            var token = parseNumericValue(parts[i]);
            if (token === null)
                return null;
            list.push(toPxToken(token));
        }
        return list;
    }
    function gcd(a, b) {
        while (b !== 0) {
            var t = b;
            b = a % b;
            a = t;
        }
        return a;
    }
    function lcm(a, b) {
        return a / gcd(a, b) * b;
    }
    function addValues(fromText, toText, prop) {
        if (prop === 'stroke-dasharray')
            return toText;
        var fromColor = parseColorValue(fromText);
        var toColor = parseColorValue(toText);
        if (fromColor !== null && toColor !== null) {
            return formatColorValue({
                r: fromColor.r + toColor.r, g: fromColor.g + toColor.g,
                b: fromColor.b + toColor.b, a: fromColor.a + toColor.a - 1
            });
        }
        var fromNumber = parseNumericValue(fromText);
        var toNumber = parseNumericValue(toText);
        if (fromNumber !== null && toNumber !== null) {
            var a = toPxToken(fromNumber);
            var b = toPxToken(toNumber);
            return formatNumber(a.value + b.value) + (a.unit || b.unit);
        }
        return toText;
    }
    function flipAt(fromText, toText, progress) {
        return progress < 0.5 ? fromText : toText;
    }
    function pathDataOf(text) {
        var match = /^path\(\s*(['"])([\s\S]*)\1\s*\)$/i.exec(String(text).trim());
        if (match === null)
            return null;
        return match[2];
    }
    function interpolateValues(fromText, toText, progress, prop) {
        if (fromText === toText)
            return toText;
        if (prop === 'd') {
            var fromPath = pathDataOf(fromText);
            var toPath = pathDataOf(toText);
            if (fromPath !== null && toPath !== null &&
                typeof globalThis.__zipSvgInterpolatePathData === 'function') {
                var rawPath = globalThis.__zipSvgInterpolatePathData(fromPath, toPath, progress, null);
                if (rawPath !== null && rawPath !== undefined) {
                    var absolutePath = typeof globalThis.__zipSvgPathAbsoluteString === 'function'
                        ? globalThis.__zipSvgPathAbsoluteString(rawPath) : rawPath;
                    if (absolutePath === null || absolutePath === undefined || absolutePath === '') {
                        return 'none';
                    }
                    return 'path("' + String(absolutePath).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
                }
            }
            return flipAt(fromText, toText, progress);
        }
        if (prop === 'stroke-dasharray') {
            var fromList = parseNumericList(fromText);
            var toList = parseNumericList(toText);
            if (fromList === null || toList === null)
                return flipAt(fromText, toText, progress);
            var length = lcm(fromList.length, toList.length);
            var items = [];
            for (var item = 0; item < length; item++) {
                var first = fromList[item % fromList.length];
                var second = toList[item % toList.length];
                var valueItem = first.value + (second.value - first.value) * progress;
                if (valueItem < 0)
                    valueItem = 0;
                items.push(formatNumber(valueItem) + (first.unit || second.unit || 'px'));
            }
            return items.join(' ');
        }
        var fromColor = parseColorValue(fromText);
        var toColor = parseColorValue(toText);
        if (fromColor !== null && toColor !== null) {
            return formatColorValue({
                r: fromColor.r + (toColor.r - fromColor.r) * progress,
                g: fromColor.g + (toColor.g - fromColor.g) * progress,
                b: fromColor.b + (toColor.b - fromColor.b) * progress,
                a: fromColor.a + (toColor.a - fromColor.a) * progress
            });
        }
        var fromNumber = parseNumericValue(fromText);
        var toNumber = parseNumericValue(toText);
        if (fromNumber !== null && toNumber !== null) {
            var a = toPxToken(fromNumber);
            var b = toPxToken(toNumber);
            var unit = b.unit || a.unit;
            if (a.unit === unit || a.unit === '' || b.unit === '' || unit === '') {
                var value = a.value + (b.value - a.value) * progress;
                if (NONNEGATIVE[prop] === true && unit !== '%' && value < 0)
                    value = 0;
                return formatNumber(value) + unit;
            }
        }
        return flipAt(fromText, toText, progress);
    }
    function composeWithUnderlying(value, composite, underlying, prop) {
        if (prop === 'stroke-dasharray')
            return value;
        if (composite === 'add' || composite === 'accumulate') {
            if (underlying === '')
                return value;
            return addValues(underlying, value, prop);
        }
        return value;
    }
    function evaluateFrames(frames, progress, underlying, prop) {
        var offsets = [];
        for (var i = 0; i < frames.length; i++) {
            var offset = frames[i].offset;
            if (typeof offset !== 'number' || !isFinite(offset))
                continue;
            offsets.push(frames[i]);
        }
        if (offsets.length === 0)
            return null;
        offsets.sort(function (a, b) { return a.offset - b.offset; });
        function effective(frame) {
            if (frame === null || frame.value === null || frame.value === undefined) {
                return underlying;
            }
            if (underlying === '')
                return frame.value;
            return composeWithUnderlying(frame.value, frame.composite || 'replace', underlying, prop);
        }
        var byOffset = [];
        var hasStart = false, hasEnd = false;
        for (var k = 0; k < offsets.length; k++) {
            var item = offsets[k];
            if (item.offset <= 0) {
                if (byOffset.length === 0 || byOffset[0].offset !== 0)
                    byOffset.unshift(item);
                else
                    byOffset[0] = item;
                hasStart = true;
            }
            else if (item.offset >= 1) {
                if (hasEnd)
                    byOffset[byOffset.length - 1] = item;
                else
                    byOffset.push(item);
                hasEnd = true;
            }
            else {
                byOffset.push(item);
            }
        }
        if (!hasStart)
            byOffset.unshift({ offset: 0, value: null, composite: 'replace' });
        if (!hasEnd)
            byOffset.push({ offset: 1, value: null, composite: 'replace' });
        if (byOffset.length === 1)
            return effective(byOffset[0]);
        var left = byOffset[0];
        var right = byOffset[1];
        if (progress >= byOffset[byOffset.length - 1].offset) {
            left = byOffset[byOffset.length - 2];
            right = byOffset[byOffset.length - 1];
        }
        else if (progress > byOffset[0].offset) {
            for (var j = 0; j < byOffset.length - 1; j++) {
                if (progress >= byOffset[j].offset && progress <= byOffset[j + 1].offset) {
                    left = byOffset[j];
                    right = byOffset[j + 1];
                    break;
                }
            }
        }
        if (left.offset === right.offset)
            return effective(right);
        var local = (progress - left.offset) / (right.offset - left.offset);
        return interpolateValues(effective(left), effective(right), local, prop);
    }
    // ----- CSS @keyframes ---------------------------------------------------
    var KEYFRAMES_CACHE = new WeakMap();
    function parseKeyframes(text, wanted) {
        var source = String(text || '');
        var index = 0;
        while (index < source.length) {
            var at = source.indexOf('@keyframes', index);
            if (at === -1)
                break;
            var cursor = at + 10;
            while (cursor < source.length && /\s/.test(source.charAt(cursor)))
                cursor++;
            var nameStart = cursor;
            while (cursor < source.length && source.charAt(cursor) !== '{' &&
                !/\s/.test(source.charAt(cursor)))
                cursor++;
            var name = source.slice(nameStart, cursor).trim();
            while (cursor < source.length && source.charAt(cursor) !== '{')
                cursor++;
            if (cursor >= source.length)
                break;
            var depth = 1;
            var bodyStart = cursor + 1;
            cursor++;
            while (cursor < source.length && depth > 0) {
                if (source.charAt(cursor) === '{')
                    depth++;
                else if (source.charAt(cursor) === '}')
                    depth--;
                cursor++;
            }
            var body = source.slice(bodyStart, cursor - 1);
            if (name === wanted) {
                return parseKeyframeBody(body);
            }
            index = cursor;
        }
        return null;
    }
    function parseKeyframeBody(body) {
        var frames = [];
        var index = 0;
        while (index < body.length) {
            var open = body.indexOf('{', index);
            if (open === -1)
                break;
            var selectors = body.slice(index, open).trim();
            var depth = 1;
            var cursor = open + 1;
            while (cursor < body.length && depth > 0) {
                if (body.charAt(cursor) === '{')
                    depth++;
                else if (body.charAt(cursor) === '}')
                    depth--;
                cursor++;
            }
            var declarations = parseDeclarations(body.slice(open + 1, cursor - 1));
            var composite = declarations['animation-composition'] || null;
            var props = Object.create(null);
            for (var name in declarations) {
                if (name === 'animation-composition')
                    continue;
                props[name] = declarations[name];
            }
            var parts = selectors.split(',');
            for (var p = 0; p < parts.length; p++) {
                var selector = parts[p].trim().toLowerCase();
                var offset = null;
                if (selector === 'from')
                    offset = 0;
                else if (selector === 'to')
                    offset = 1;
                else if (/^[0-9.]+%$/.test(selector))
                    offset = Number(selector.slice(0, -1)) / 100;
                if (offset === null)
                    continue;
                frames.push({ offset: offset, props: props, composite: composite });
            }
            index = cursor;
        }
        return frames;
    }
    function cssKeyframesFor(element, name) {
        var document_ = element.ownerDocument || globalThis.document;
        if (!document_ || typeof document_.querySelectorAll !== 'function')
            return null;
        var nodes = document_.querySelectorAll('style');
        var cache = KEYFRAMES_CACHE.get(document_);
        if (cache === undefined) {
            cache = Object.create(null);
            KEYFRAMES_CACHE.set(document_, cache);
        }
        var key = name + '\u0001';
        for (var s = 0; s < nodes.length; s++) {
            key += (nodes[s].textContent || '') + '\u0000';
        }
        if (cache[key] !== undefined)
            return cache[key];
        for (var n = 0; n < nodes.length; n++) {
            var found = parseKeyframes(nodes[n].textContent || '', name);
            if (found !== null) {
                cache[key] = found;
                return found;
            }
        }
        cache[key] = null;
        return null;
    }
    function stylesheetAnimationMap(element) {
        var document_ = element.ownerDocument || globalThis.document;
        if (!document_ || typeof document_.querySelectorAll !== 'function')
            return null;
        var nodes = document_.querySelectorAll('style');
        var map = Object.create(null);
        var found = false;
        for (var n = 0; n < nodes.length; n++) {
            var text = String(nodes[n].textContent || '');
            var index = 0;
            while (index < text.length) {
                while (index < text.length && /\s/.test(text.charAt(index)))
                    index++;
                if (index >= text.length)
                    break;
                if (text.slice(index, index + 10) === '@keyframes') {
                    var keyOpen = text.indexOf('{', index);
                    if (keyOpen === -1)
                        break;
                    var keyDepth = 1;
                    var keyCursor = keyOpen + 1;
                    while (keyCursor < text.length && keyDepth > 0) {
                        if (text.charAt(keyCursor) === '{')
                            keyDepth++;
                        else if (text.charAt(keyCursor) === '}')
                            keyDepth--;
                        keyCursor++;
                    }
                    index = keyCursor;
                    continue;
                }
                var open = text.indexOf('{', index);
                if (open === -1)
                    break;
                var selectorText = text.slice(index, open).trim();
                var depth = 1;
                var cursor = open + 1;
                while (cursor < text.length && depth > 0) {
                    if (text.charAt(cursor) === '{')
                        depth++;
                    else if (text.charAt(cursor) === '}')
                        depth--;
                    cursor++;
                }
                var body = text.slice(open + 1, cursor - 1);
                index = cursor;
                if (selectorText === '')
                    continue;
                var selectors = selectorText.split(',');
                var matched = false;
                for (var s = 0; s < selectors.length; s++) {
                    var selector = selectors[s].trim();
                    if (selector === '')
                        continue;
                    try {
                        if (typeof element.matches === 'function' && element.matches(selector)) {
                            matched = true;
                            break;
                        }
                    }
                    catch (error) { }
                }
                if (!matched)
                    continue;
                var declarations = parseDeclarations(body);
                for (var name in declarations) {
                    map[name] = declarations[name];
                    found = true;
                }
            }
        }
        return found ? map : null;
    }
    function expandAnimationShorthand(map) {
        var shorthand = map['animation'];
        if (shorthand === undefined || map['animation-name'] !== undefined)
            return;
        var tokens = [];
        var current = '';
        var depth = 0;
        var source = String(shorthand);
        for (var index = 0; index < source.length; index++) {
            var ch = source.charAt(index);
            if (ch === '(')
                depth++;
            else if (ch === ')' && depth > 0)
                depth--;
            if (/\s/.test(ch) && depth === 0) {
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
        var times = [];
        var timing = null;
        var name = null;
        for (var t = 0; t < tokens.length; t++) {
            var token = tokens[t];
            var lower = token.toLowerCase();
            if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/.test(lower)) {
                times.push(token);
            }
            else if (/^(?:cubic-bezier|steps|linear)\(/.test(lower) ||
                lower === 'ease' || lower === 'ease-in' || lower === 'ease-out' ||
                lower === 'ease-in-out') {
                timing = token;
            }
            else if (lower === 'paused' || lower === 'running' || lower === 'infinite' ||
                lower === 'normal' || lower === 'reverse' || lower === 'alternate' ||
                lower === 'alternate-reverse' || lower === 'forwards' ||
                lower === 'backwards' || lower === 'both' || lower === 'none') {
                continue;
            }
            else {
                name = token;
            }
        }
        if (name !== null)
            map['animation-name'] = name;
        if (times.length > 0)
            map['animation-duration'] = times[0];
        if (times.length > 1)
            map['animation-delay'] = times[1];
        if (timing !== null)
            map['animation-timing-function'] = timing;
    }
    function cssAnimationValue(element, prop) {
        if (globalThis.__zipSkipCssAnimationLookup === true)
            return null;
        var map = inlineMap(element);
        var sheetMap = stylesheetAnimationMap(element);
        if (sheetMap !== null) {
            for (var sheetName in sheetMap) {
                if (map[sheetName] === undefined)
                    map[sheetName] = sheetMap[sheetName];
            }
        }
        expandAnimationShorthand(map);
        var names = (map['animation-name'] || '').split(',').map(function (item) {
            return item.trim();
        }).filter(function (item) { return item !== '' && item !== 'none'; });
        if (names.length === 0)
            return null;
        var durations = (map['animation-duration'] || '0s').split(',').map(function (item) {
            return parseTime(item.trim());
        });
        var delays = (map['animation-delay'] || '0s').split(',').map(function (item) {
            return parseTime(item.trim());
        });
        var easings = splitCommaFunctions(map['animation-timing-function'] || 'ease');
        var underlying = attributeOrInline(element, prop);
        var frames = null;
        var animationName = null;
        for (var i = 0; i < names.length; i++) {
            var candidate = cssKeyframesFor(element, names[i]);
            if (candidate !== null) {
                frames = candidate;
                animationName = names[i];
                break;
            }
        }
        if (frames === null)
            return null;
        var duration = durations[i % durations.length];
        var delay = delays[i % delays.length];
        var easing = easings[i % easings.length];
        var starts = CSS_START.get(element);
        if (starts === undefined) {
            starts = Object.create(null);
            CSS_START.set(element, starts);
        }
        var key = animationName + '\u0001' + duration + '\u0001' + delay + '\u0001' + easing;
        if (starts[key] === undefined)
            starts[key] = now();
        var elapsed = 0;
        var fraction = duration > 0 ? (elapsed - delay) / duration : 0;
        var progress = parseEasing(easing)(fraction);
        var propertyFrames = [];
        var foundProperty = false;
        for (var f = 0; f < frames.length; f++) {
            var value = frames[f].props[prop];
            if (value !== undefined)
                foundProperty = true;
            propertyFrames.push({
                offset: frames[f].offset,
                value: value === undefined ? null : value,
                composite: frames[f].composite || map['animation-composition'] || 'replace'
            });
        }
        if (!foundProperty)
            return null;
        return evaluateFrames(propertyFrames, progress, underlying, prop);
    }
    function splitCommaFunctions(text) {
        var source = String(text || '');
        var parts = [];
        var current = '';
        var depth = 0;
        for (var i = 0; i < source.length; i++) {
            var ch = source.charAt(i);
            if (ch === '(')
                depth++;
            else if (ch === ')' && depth > 0)
                depth--;
            if (ch === ',' && depth === 0) {
                parts.push(current.trim());
                current = '';
                continue;
            }
            current += ch;
        }
        if (current.trim() !== '')
            parts.push(current.trim());
        return parts.length === 0 ? ['ease'] : parts;
    }
    var DISCRETE_PROPERTIES = {
        'fill-rule': true, 'clip-rule': true, 'color-interpolation': true,
        'color-interpolation-filters': true, 'stroke-linecap': true,
        'stroke-linejoin': true, 'pointer-events': true, 'text-anchor': true,
        'vector-effect': true, 'dominant-baseline': true, 'text-decoration-line': true,
        'text-decoration-style': true, 'image-rendering': true, 'shape-rendering': true,
        'text-rendering': true, 'writing-mode': true, 'direction': true,
        'unicode-bidi': true, 'white-space': true, 'text-overflow': true,
        'overflow': true, 'mask-type': true, 'alignment-baseline': true,
        'text-orientation': true, 'visibility': true, 'paint-order': true
    };
    function transitionValue(element, prop) {
        var list = TRANSITIONS.get(element);
        if (list === undefined)
            return null;
        for (var i = list.length - 1; i >= 0; i--) {
            var record = list[i];
            if (record.property !== prop)
                continue;
            var elapsed = 0;
            var fraction = record.duration > 0 ? (elapsed - record.delay) / record.duration : 1;
            if (fraction < 0)
                return record.from;
            if (fraction >= 1 && record.duration > 0 && elapsed - record.delay >= record.duration) {
                return record.to;
            }
            var progress = parseEasing(record.easing)(fraction);
            return interpolateValues(record.from, record.to, progress, record.property);
        }
        return null;
    }
    function installTransitionHook() {
        var original = globalThis.__zipAttributeSet;
        if (typeof original !== 'function' || original.__zipAnimationHook === true)
            return;
        var wrapped = function (element, name, value) {
            if (name === 'style' && element && typeof element === 'object' &&
                element.nodeType === 1) {
                try {
                    var oldMap = parseDeclarations(element.getAttribute('style') || '');
                    var newMap = parseDeclarations(String(value));
                    var properties = (newMap['transition-property'] || oldMap['transition-property'] || '').split(',')
                        .map(function (item) { return item.trim(); }).filter(function (item) { return item !== ''; });
                    var duration = parseTime(newMap['transition-duration'] || oldMap['transition-duration'] || '0s');
                    var delay = parseTime(newMap['transition-delay'] || oldMap['transition-delay'] || '0s');
                    var easing = newMap['transition-timing-function'] ||
                        oldMap['transition-timing-function'] || 'ease';
                    var behavior = newMap['transition-behavior'] ||
                        oldMap['transition-behavior'] || '';
                    var allowDiscrete = behavior.indexOf('allow-discrete') !== -1;
                    if (properties.length > 0 && duration > 0) {
                        for (var prop in newMap) {
                            if (prop.indexOf('transition-') === 0 || prop.indexOf('animation-') === 0)
                                continue;
                            if (oldMap[prop] === newMap[prop])
                                continue;
                            if (properties.indexOf('all') === -1 && properties.indexOf(prop) === -1)
                                continue;
                            if (DISCRETE_PROPERTIES[prop] === true && !allowDiscrete)
                                continue;
                            var last = LAST.get(element);
                            var from = oldMap[prop];
                            if (from === undefined && last !== undefined && last[prop] !== undefined) {
                                from = last[prop];
                            }
                            if (from === undefined || from === '')
                                continue;
                            var list = TRANSITIONS.get(element);
                            if (list === undefined) {
                                list = [];
                                TRANSITIONS.set(element, list);
                            }
                            list.push({
                                property: prop, from: from, to: newMap[prop],
                                start: now(), duration: duration, delay: delay, easing: easing
                            });
                        }
                    }
                }
                catch (error) { }
            }
            return original.apply(this, arguments);
        };
        wrapped.__zipAnimationHook = true;
        globalThis.__zipAttributeSet = wrapped;
    }
    // ----- Web Animations ---------------------------------------------------
    function Animation() {
        this._records = [];
        this._time = 0;
        this._playState = 'idle';
        this._cancelled = false;
    }
    function keyframesByProperty(keyframes) {
        var byProperty = Object.create(null);
        var list = Array.isArray(keyframes) ? keyframes : [];
        for (var index = 0; index < list.length; index++) {
            var frame = list[index];
            if (frame === null || typeof frame !== 'object')
                continue;
            var offset = frame.offset;
            if (offset === undefined || offset === null) {
                offset = list.length === 1 ? 0 : index / (list.length - 1);
            }
            for (var key in frame) {
                if (key === 'offset' || key === 'composite' || key === 'easing')
                    continue;
                var prop = key.indexOf('--') === 0 ? key : dashedName(key);
                if (byProperty[prop] === undefined)
                    byProperty[prop] = [];
                byProperty[prop].push({
                    offset: Number(offset),
                    value: frame[key],
                    composite: frame.composite || 'replace'
                });
            }
        }
        return byProperty;
    }
    function defineAnimationAccessors() {
        var descriptors = {
            currentTime: {
                get: function () { return this._time; },
                set: function (value) {
                    this._time = Number(value) || 0;
                }
            },
            playState: {
                get: function () { return this._playState || 'running'; },
                set: function (value) { this._playState = value; }
            }
        };
        Object.defineProperty(Animation.prototype, 'currentTime', descriptors.currentTime);
        Object.defineProperty(Animation.prototype, 'playState', {
            get: function () { return this._playState; },
            set: function (value) { this._playState = value; },
            configurable: true
        });
        Animation.prototype.pause = function () { this._playState = 'paused'; };
        Animation.prototype.play = function () { this._playState = 'running'; };
        Animation.prototype.finish = function () {
            this._time = this._duration || 0;
            this._playState = 'finished';
        };
        Animation.prototype.cancel = function () {
            this._cancelled = true;
            this._playState = 'idle';
        };
        Animation.prototype.reverse = function () { this._playState = 'running'; };
    }
    function installAnimate() {
        if (Object.getOwnPropertyDescriptor(Element.prototype, 'animate'))
            return;
        Object.defineProperty(Element.prototype, 'animate', {
            configurable: true, enumerable: true, writable: true,
            value: function (keyframes, options) {
                var animation = new Animation();
                var settings = options === undefined || options === null ? {} : options;
                if (typeof settings === 'number')
                    settings = { duration: settings };
                animation._time = 0;
                animation._duration = Number(settings.duration) || 0;
                animation._delay = Number(settings.delay) || 0;
                animation._easing = settings.easing || 'linear';
                animation._fill = settings.fill || 'none';
                animation._playState = 'running';
                animation._byProperty = keyframesByProperty(keyframes);
                var records = WA.get(this);
                if (records === undefined) {
                    records = [];
                    WA.set(this, records);
                }
                animation._target = this;
                records.push(animation);
                return animation;
            }
        });
        if (typeof globalThis.Animation !== 'function') {
            globalThis.Animation = Animation;
        }
    }
    function webAnimationValue(element, prop) {
        var records = WA.get(element);
        if (records === undefined)
            return null;
        for (var index = records.length - 1; index >= 0; index--) {
            var animation = records[index];
            if (animation._cancelled === true)
                continue;
            if (!animation._byProperty || animation._byProperty[prop] === undefined)
                continue;
            var duration = animation._duration;
            var fraction = duration > 0 ? (animation._time - animation._delay) / duration : 0;
            if (fraction < 0)
                fraction = 0;
            if (fraction > 1 && animation._fill !== 'forwards' && animation._fill !== 'both') {
                fraction = 1;
            }
            var progress = parseEasing(animation._easing)(fraction);
            var underlying = attributeOrInline(element, prop);
            return evaluateFrames(animation._byProperty[prop], progress, underlying, prop);
        }
        return null;
    }
    // ----- The SVG hook -----------------------------------------------------
    function animatedValue(element, name) {
        if (!element || typeof element !== 'object' || element.nodeType !== 1)
            return null;
        var prop = hookName(name);
        var value = webAnimationValue(element, prop);
        if (value !== null && value !== undefined)
            return value;
        if (globalThis.__zipSkipCssAnimationLookup === true)
            return null;
        value = cssAnimationValue(element, prop);
        if (value !== null && value !== undefined)
            return value;
        value = transitionValue(element, prop);
        if (value !== null && value !== undefined)
            return value;
        var last = LAST.get(element);
        if (last === undefined) {
            last = Object.create(null);
            LAST.set(element, last);
        }
        last[prop] = attributeOrInline(element, prop);
        return null;
    }
    globalThis.__zipSvgAnimatedValue = animatedValue;
    globalThis.__zipElementHasAnimations = function (element) {
        if (WA.get(element) !== undefined)
            return true;
        if (TRANSITIONS.get(element) !== undefined)
            return true;
        return false;
    };
    globalThis.__zipAnimationHelpers = {
        parseColorValue: parseColorValue,
        formatColorValue: formatColorValue,
        parseNumericValue: parseNumericValue,
        parseNumericList: parseNumericList,
        interpolateValues: interpolateValues,
        addValues: addValues,
        parseTime: parseTime,
        parseEasing: parseEasing,
        formatNumber: formatNumber,
        splitList: splitList,
        toPxToken: toPxToken,
        inlineMap: inlineMap,
        attributeOrInline: attributeOrInline
    };
    defineAnimationAccessors();
    installAnimate();
    installTransitionHook();
})();
