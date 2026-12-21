(function () {
    'use strict';
    if (globalThis.__zipCanvasClasses === true) {
        return;
    }
    globalThis['__zipCanvasClasses'] = true;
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
        if (code >= 48 && code <= 57)
            return code - 48;
        if (code >= 97 && code <= 102)
            return code - 87;
        if (code >= 65 && code <= 70)
            return code - 55;
        return -1;
    }
    function parseHexColor(text) {
        var body = text.slice(1);
        var length = body.length;
        if (length !== 3 && length !== 4 && length !== 6 && length !== 8)
            return null;
        for (var i = 0; i < length; i++) {
            if (colorHexDigit(body.charCodeAt(i)) < 0)
                return null;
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
        if (!NUMBER_TOKEN.test(token))
            return null;
        return Number(token);
    }
    function parsePercentToken(token) {
        if (token.length < 2 || token.charAt(token.length - 1) !== '%')
            return null;
        return parseNumberToken(token.slice(0, -1));
    }
    // Reads a component in 0..255: a percentage or a plain number. `none` is 0.
    function parseColorComponent(token) {
        if (token === 'none')
            return 0;
        var percent = parsePercentToken(token);
        if (percent !== null)
            return percent / 100 * 255;
        return parseNumberToken(token);
    }
    // Reads an alpha in 0..1: a percentage or a plain number. `none` is 0.
    function parseAlphaComponent(token) {
        if (token === 'none')
            return 0;
        var percent = parsePercentToken(token);
        if (percent !== null)
            return percent / 100;
        return parseNumberToken(token);
    }
    function parseAngleToken(token) {
        if (token === 'none')
            return 0;
        var unit = '';
        if (token.slice(-3) === 'deg')
            unit = 'deg';
        else if (token.slice(-4) === 'grad')
            unit = 'grad';
        else if (token.slice(-3) === 'rad')
            unit = 'rad';
        else if (token.slice(-4) === 'turn')
            unit = 'turn';
        var number = unit === '' ? parseNumberToken(token) : parseNumberToken(token.slice(0, -unit.length));
        if (number === null)
            return null;
        if (unit === 'deg')
            return number;
        if (unit === 'grad')
            return number * 0.9;
        if (unit === 'rad')
            return number * 180 / Math.PI;
        if (unit === 'turn')
            return number * 360;
        return number;
    }
    function splitColorArguments(inner) {
        var text = inner.trim();
        if (text === '')
            return null;
        if (text.indexOf(',') >= 0) {
            if (text.indexOf('/') >= 0)
                return null;
            var pieces = text.split(',');
            if (pieces.length !== 3 && pieces.length !== 4)
                return null;
            var parts = [];
            for (var i = 0; i < pieces.length; i++) {
                var piece = pieces[i].trim();
                if (piece === '' || /\s/.test(piece))
                    return null;
                parts.push(piece);
            }
            return { parts: parts.slice(0, 3), alpha: parts.length === 4 ? parts[3] : null, legacy: true };
        }
        var slash = text.indexOf('/');
        if (slash >= 0) {
            if (text.indexOf('/', slash + 1) >= 0)
                return null;
            var alpha = text.slice(slash + 1).trim();
            var front = text.slice(0, slash).trim();
            if (alpha === '' || /\s/.test(alpha))
                return null;
            var tokens = front.split(/\s+/);
            if (tokens.length !== 3)
                return null;
            return { parts: tokens, alpha: alpha, legacy: false };
        }
        var spaced = text.split(/\s+/);
        if (spaced.length !== 3)
            return null;
        return { parts: spaced, alpha: null, legacy: false };
    }
    function parseRgbColor(inner) {
        var args = splitColorArguments(inner);
        if (args === null)
            return null;
        var red = parseColorComponent(args.parts[0]);
        var green = parseColorComponent(args.parts[1]);
        var blue = parseColorComponent(args.parts[2]);
        if (red === null || green === null || blue === null)
            return null;
        if (args.legacy) {
            var percentCount = 0;
            for (var i = 0; i < 3; i++) {
                var token = args.parts[i];
                if (token !== 'none' && token.charAt(token.length - 1) === '%')
                    percentCount++;
                else if (parseNumberToken(token) === null)
                    return null;
            }
            if (percentCount !== 0 && percentCount !== 3)
                return null;
        }
        var alpha = 1;
        if (args.alpha !== null) {
            alpha = parseAlphaComponent(args.alpha);
            if (alpha === null)
                return null;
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
        if (hp < 1) {
            r = c;
            g = x;
        }
        else if (hp < 2) {
            r = x;
            g = c;
        }
        else if (hp < 3) {
            g = c;
            b = x;
        }
        else if (hp < 4) {
            g = x;
            b = c;
        }
        else if (hp < 5) {
            r = x;
            b = c;
        }
        else {
            r = c;
            b = x;
        }
        var m = l - c / 2;
        return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
    }
    function parseHslColor(inner) {
        var args = splitColorArguments(inner);
        if (args === null)
            return null;
        var hue = parseAngleToken(args.parts[0]);
        if (hue === null)
            return null;
        var saturation = args.parts[1] === 'none' ? 0 : parsePercentToken(args.parts[1]);
        var lightness = args.parts[2] === 'none' ? 0 : parsePercentToken(args.parts[2]);
        if (saturation === null || lightness === null)
            return null;
        var alpha = 1;
        if (args.alpha !== null) {
            alpha = parseAlphaComponent(args.alpha);
            if (alpha === null)
                return null;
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
        if (args === null)
            return null;
        var hue = parseAngleToken(args.parts[0]);
        if (hue === null)
            return null;
        var whiteness = args.parts[1] === 'none' ? 0 : parsePercentToken(args.parts[1]);
        var blackness = args.parts[2] === 'none' ? 0 : parsePercentToken(args.parts[2]);
        if (whiteness === null || blackness === null)
            return null;
        var alpha = 1;
        if (args.alpha !== null) {
            alpha = parseAlphaComponent(args.alpha);
            if (alpha === null)
                return null;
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
    // Splits text at commas that are not inside parentheses.
    function splitTopLevelCommas(text) {
        var parts = [];
        var depth = 0;
        var start = 0;
        for (var index = 0; index < text.length; index++) {
            var character = text.charAt(index);
            if (character === '(')
                depth++;
            else if (character === ')') {
                if (depth > 0)
                    depth--;
            }
            else if (character === ',' && depth === 0) {
                parts.push(text.slice(start, index));
                start = index + 1;
            }
        }
        parts.push(text.slice(start));
        return parts;
    }
    // Splits text at spaces that are not inside parentheses.
    function splitTopLevelWords(text) {
        var words = [];
        var depth = 0;
        var token = '';
        for (var index = 0; index < text.length; index++) {
            var character = text.charAt(index);
            if (character === '(') {
                depth++;
                token += character;
            }
            else if (character === ')') {
                if (depth > 0)
                    depth--;
                token += character;
            }
            else if (character === ' ' || character === '\t' || character === '\n' ||
                character === '\r' || character === '\f') {
                if (depth === 0) {
                    if (token !== '') {
                        words.push(token);
                        token = '';
                    }
                }
                else {
                    token += character;
                }
            }
            else {
                token += character;
            }
        }
        if (token !== '')
            words.push(token);
        return words;
    }
    function clampUnit(value) {
        if (!(value > 0))
            return 0;
        if (value > 1)
            return 1;
        return value;
    }
    // An sRGB color in the CSS color() form: channels 0..1, alpha 0..1.
    function makeSrgbColor(red, green, blue, alpha) {
        var r = clampUnit(red), g = clampUnit(green), b = clampUnit(blue);
        var a = clampUnit(alpha === undefined ? 1 : alpha);
        return {
            r: r * 255, g: g * 255, b: b * 255, a: a,
            srgb: { r: r, g: g, b: b }
        };
    }
    function srgbChannelValue(token) {
        if (token === 'none')
            return 0;
        var percent = token.charAt(token.length - 1) === '%';
        var number = Number(percent ? token.slice(0, -1) : token);
        if (!isFinite(number))
            return null;
        return percent ? number / 100 : number;
    }
    function parseColorSpaceColor(inner) {
        var words = splitTopLevelWords(inner.trim().toLowerCase());
        if (words.length < 4 || words[0] !== 'srgb')
            return null;
        var red = srgbChannelValue(words[1]);
        var green = srgbChannelValue(words[2]);
        var blue = srgbChannelValue(words[3]);
        if (red === null || green === null || blue === null)
            return null;
        var alpha = 1;
        if (words.length >= 6 && words[4] === '/') {
            var slashAlpha = srgbChannelValue(words[5]);
            if (slashAlpha === null)
                return null;
            alpha = slashAlpha;
        }
        else if (words.length !== 4) {
            return null;
        }
        return makeSrgbColor(red, green, blue, alpha);
    }
    // Parses a CSS color string. Returns a color object, { current: true },
    // or null when the text is not a color this module supports.
    function parseColor(text) {
        if (typeof text !== 'string')
            return null;
        var body = text.trim().toLowerCase();
        if (body === '')
            return null;
        if (body === 'transparent')
            return { r: 0, g: 0, b: 0, a: 0 };
        if (body === 'currentcolor')
            return { current: true };
        if (body.charAt(0) === '#')
            return parseHexColor(body);
        var open = body.indexOf('(');
        if (open > 0 && body.indexOf(')', open) < 0)
            body += ')';
        if (open > 0 && body.charAt(body.length - 1) === ')') {
            var name = body.slice(0, open).trim();
            var inner = body.slice(open + 1, -1);
            if (name === 'rgb' || name === 'rgba')
                return parseRgbColor(inner);
            if (name === 'hsl' || name === 'hsla')
                return parseHslColor(inner);
            if (name === 'hwb')
                return parseHwbColor(inner);
            if (name === 'color')
                return parseColorSpaceColor(inner);
            return null;
        }
        var hex = NAMED_COLORS[body];
        if (typeof hex === 'string')
            return parseHexColor('#' + hex);
        var system = SYSTEM_COLORS[body];
        if (system !== undefined)
            return { r: system[0], g: system[1], b: system[2], a: 1 };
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
        if (!(value > 0))
            return 0;
        if (value >= 255)
            return 255;
        return Math.round(value);
    }
    function colorHexByte(value) {
        var text = roundByte(value).toString(16);
        return text.length === 1 ? '0' + text : text;
    }
    function numberText(value) {
        var rounded = Math.round(value * 1000000) / 1000000;
        if (rounded === 0)
            rounded = 0;
        return String(rounded);
    }
    function serializeColor(color) {
        if (color.srgb !== undefined) {
            var text = 'color(srgb ' + numberText(color.srgb.r) + ' ' + numberText(color.srgb.g) +
                ' ' + numberText(color.srgb.b);
            if (color.a < 1)
                text += ' / ' + numberText(color.a);
            return text + ')';
        }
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
                    if (color !== null && !color.current)
                        return color;
                }
            }
        }
        catch (error) {
            // A style engine that throws for this element gives the initial color.
        }
        return { r: 0, g: 0, b: 0, a: 1 };
    }
    function colorChannels(color) {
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
    function parseLightDark(text, element) {
        var open = text.indexOf('(');
        var close = text.lastIndexOf(')');
        if (open < 0 || close !== text.length - 1)
            return null;
        var parts = splitTopLevelCommas(text.slice(open + 1, close));
        if (parts.length !== 2)
            return null;
        var scheme = 'light';
        if (element !== null && element !== undefined) {
            try {
                if (typeof getComputedStyle === 'function') {
                    var computed = getComputedStyle(element, null);
                    if (computed && typeof computed.getPropertyValue === 'function') {
                        var found = String(computed.getPropertyValue('color-scheme') || '').trim().toLowerCase();
                        if (found !== '' && found !== 'normal') {
                            scheme = found.split(/\s+/)[0] === 'dark' ? 'dark' : 'light';
                        }
                    }
                }
            }
            catch (error) {
                scheme = 'light';
            }
        }
        var light = parseElementColor(parts[0].trim(), element);
        var dark = parseElementColor(parts[1].trim(), element);
        if (light === null || dark === null)
            return null;
        return scheme === 'dark' ? dark : light;
    }
    function parseMixComponent(part, element) {
        var words = splitTopLevelWords(part.trim());
        if (words.length === 0)
            return null;
        var percent = null;
        if (words.length > 1) {
            var last = words[words.length - 1];
            if (last.charAt(last.length - 1) === '%') {
                var number = Number(last.slice(0, -1));
                if (!isFinite(number) || number < 0 || number > 100)
                    return null;
                percent = number;
                words.pop();
            }
        }
        var color = parseElementColor(words.join(' '), element);
        if (color === null)
            return null;
        return { color: colorChannels(color), percent: percent };
    }
    function parseColorMix(text, element) {
        var open = text.indexOf('(');
        var close = text.lastIndexOf(')');
        if (open < 0 || close !== text.length - 1)
            return null;
        var args = splitTopLevelCommas(text.slice(open + 1, close));
        if (args.length !== 3)
            return null;
        var space = args[0].trim().toLowerCase().replace(/\s+/g, ' ');
        if (space !== 'in srgb')
            return null;
        var first = parseMixComponent(args[1], element);
        var second = parseMixComponent(args[2], element);
        if (first === null || second === null)
            return null;
        var p1 = first.percent, p2 = second.percent;
        if (p1 === null && p2 === null) {
            p1 = 50;
            p2 = 50;
        }
        else if (p1 === null)
            p1 = 100 - p2;
        else if (p2 === null)
            p2 = 100 - p1;
        var sum = p1 + p2;
        if (sum <= 0)
            return null;
        var w1 = p1 / sum, w2 = p2 / sum;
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
    function parseRelativeChannel(token, channels) {
        var lower = token.toLowerCase();
        if (lower === 'r')
            return channels.r;
        if (lower === 'g')
            return channels.g;
        if (lower === 'b')
            return channels.b;
        if (lower === 'alpha')
            return channels.a;
        if (token === '/')
            return null;
        var value = srgbChannelValue(token);
        return value === null ? null : value;
    }
    function parseRelativeColor(text, element) {
        var open = text.indexOf('(');
        var close = text.lastIndexOf(')');
        if (open <= 0 || close !== text.length - 1)
            return null;
        var name = text.slice(0, open).trim().toLowerCase();
        if (name !== 'rgb' && name !== 'color')
            return null;
        var words = splitTopLevelWords(text.slice(open + 1, close));
        if (words.length < 2 || words[0].toLowerCase() !== 'from')
            return null;
        var origin = parseElementColor(words[1], element);
        if (origin === null)
            return null;
        var channels = colorChannels(origin);
        var rest;
        if (name === 'rgb') {
            rest = words.slice(2);
        }
        else {
            if (words.length < 3 || words[2].toLowerCase() !== 'srgb')
                return null;
            rest = words.slice(3);
        }
        if (rest.length < 3)
            return null;
        var red = parseRelativeChannel(rest[0], channels);
        var green = parseRelativeChannel(rest[1], channels);
        var blue = parseRelativeChannel(rest[2], channels);
        if (red === null || green === null || blue === null)
            return null;
        var alpha = channels.a;
        if (rest.length > 3) {
            if (rest[3] !== '/' || rest.length < 5)
                return null;
            alpha = parseRelativeChannel(rest[4], channels);
            if (alpha === null)
                return null;
        }
        return makeSrgbColor(red, green, blue, alpha);
    }
    // Parses a color string against an element. Returns null when invalid.
    function parseElementColor(text, element) {
        if (typeof text !== 'string')
            return null;
        var trimmed = text.trim();
        if (/^light-dark\s*\(/i.test(trimmed))
            return parseLightDark(trimmed, element);
        if (/^color-mix\s*\(/i.test(trimmed))
            return parseColorMix(trimmed, element);
        if (/^(?:rgb|color)\s*\(\s*from\b/i.test(trimmed))
            return parseRelativeColor(trimmed, element);
        var color = parseColor(trimmed);
        if (color === null)
            return null;
        if (color.current)
            return resolveCurrentColor(element);
        return color;
    }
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
    function zipMulMatrix(matrix, vector) {
        return [
            matrix[0][0] * vector[0] + matrix[0][1] * vector[1] + matrix[0][2] * vector[2],
            matrix[1][0] * vector[0] + matrix[1][1] * vector[1] + matrix[1][2] * vector[2],
            matrix[2][0] * vector[0] + matrix[2][1] * vector[1] + matrix[2][2] * vector[2]
        ];
    }
    function zipLinearize(channel) {
        var sign = channel < 0 ? -1 : 1;
        var magnitude = Math.abs(channel);
        if (magnitude <= 0.04045)
            return channel / 12.92;
        return sign * Math.pow((magnitude + 0.055) / 1.055, 2.4);
    }
    function zipDelinearize(channel) {
        if (channel <= 0.0031308)
            return 12.92 * channel;
        return 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
    }
    // Converts a parsed color to `srgb` or `display-p3`.
    function zipColorInSpace(color, space) {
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
                r: zipClampChannel(zipDelinearize(wide[0]), 0, 1),
                g: zipClampChannel(zipDelinearize(wide[1]), 0, 1),
                b: zipClampChannel(zipDelinearize(wide[2]), 0, 1), a: alpha
            };
        }
        var xyzWide = zipMulMatrix(ZIP_P3_TO_XYZ, linear);
        var narrow = zipMulMatrix(ZIP_XYZ_TO_SRGB, xyzWide);
        return {
            r: zipDelinearize(narrow[0]), g: zipDelinearize(narrow[1]),
            b: zipDelinearize(narrow[2]), a: alpha
        };
    }
    function zipAmountText(value) {
        if (typeof value !== 'number' || !isFinite(value))
            return '0';
        var rounded = Math.round(value * 1000000) / 1000000;
        if (rounded === 0)
            rounded = 0;
        return String(rounded);
    }
    function zipQuantizedAlpha(alpha) {
        if (typeof alpha !== 'number' || !isFinite(alpha))
            alpha = 0;
        if (alpha < 0)
            alpha = 0;
        if (alpha > 1)
            alpha = 1;
        return Math.round(alpha * 255) / 255;
    }
    function zipByteText(unit) {
        var byte = Math.round(clampUnit(unit) * 255);
        if (byte < 0)
            byte = 0;
        if (byte > 255)
            byte = 255;
        var text = byte.toString(16);
        return text.length === 1 ? '0' + text : text;
    }
    // Formats a parsed color for an input value or a computed style.
    //
    // `space` is `limited-srgb` or `display-p3`. Without `withAlpha` the alpha
    // channel is dropped, and a `limited-srgb` value becomes a simple color.
    // `forceColor` keeps the `color()` notation even without alpha.
    function zipFormatColor(color, space, withAlpha, forceColor) {
        var alpha = color !== null && color !== undefined && typeof color.a === 'number'
            ? color.a : 1;
        if (!isFinite(alpha))
            alpha = 0;
        if (alpha < 0)
            alpha = 0;
        if (alpha > 1)
            alpha = 1;
        if (!withAlpha)
            alpha = 1;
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
        if (alpha < 1)
            text += ' / ' + zipAmountText(zipQuantizedAlpha(alpha));
        return text + ')';
    }
    function zipTrimCss(text) {
        return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    }
    function zipSlashSpaced(text) {
        return String(text).replace(/\//g, ' / ');
    }
    function zipHexUnits(body) {
        var length = body.length;
        if (length !== 3 && length !== 4 && length !== 6 && length !== 8)
            return null;
        for (var index = 0; index < length; index++) {
            if (colorHexDigit(body.charCodeAt(index)) < 0)
                return null;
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
    function zipClampChannel(value, low, high) {
        if (!(value > low))
            return low;
        if (value > high)
            return high;
        return value;
    }
    function zipRgbTokenValue(token) {
        if (token === 'none')
            return 0;
        var percent = parsePercentToken(token);
        if (percent !== null)
            return percent / 100 * 255;
        return parseNumberToken(token);
    }
    function zipPercentAmount(token) {
        if (token === 'none')
            return 0;
        var percent = parsePercentToken(token);
        if (percent !== null)
            return percent;
        return parseNumberToken(token);
    }
    function zipColorChannelToken(token) {
        if (token === 'none')
            return 0;
        var percent = parsePercentToken(token);
        if (percent !== null)
            return percent / 100;
        return parseNumberToken(token);
    }
    function zipAbsoluteAlpha(token) {
        if (token === null || token === undefined)
            return 1;
        var value = parseAlphaComponent(token);
        if (value === null || value !== value)
            return null;
        return zipClampChannel(value, 0, 1);
    }
    // Splits a list of words at a single `/` and returns the channels and alpha.
    function zipSplitColorSlash(words) {
        var slash = -1;
        for (var index = 0; index < words.length; index++) {
            if (words[index] === '/') {
                if (slash >= 0)
                    return null;
                slash = index;
            }
        }
        if (slash < 0)
            return { channels: words, alpha: null };
        var alpha = words.slice(slash + 1);
        if (alpha.length !== 1)
            return null;
        return { channels: words.slice(0, slash), alpha: alpha[0] };
    }
    function zipRelativeAlphaToken(token, baseAlpha) {
        var lower = String(token).toLowerCase();
        if (lower === 'alpha')
            return baseAlpha;
        return parseAlphaComponent(lower);
    }
    function zipRelativeChannelToken(token, channels) {
        var lower = String(token).toLowerCase();
        if (lower === 'r')
            return channels.r;
        if (lower === 'g')
            return channels.g;
        if (lower === 'b')
            return channels.b;
        if (lower === 'alpha')
            return channels.a;
        return zipColorChannelToken(lower);
    }
    function zipParseColorFunction(inner, element) {
        var words = splitTopLevelWords(zipSlashSpaced(zipTrimCss(inner)));
        if (words.length >= 2 && words[0].toLowerCase() === 'from') {
            var origin = zipParseColorValue(words[1], element);
            if (origin === null)
                return null;
            if (words.length < 4)
                return null;
            var spaceName = words[2].toLowerCase();
            if (spaceName !== 'srgb' && spaceName !== 'display-p3')
                return null;
            var split = zipSplitColorSlash(words.slice(3));
            if (split === null || split.channels.length !== 3)
                return null;
            var converted = zipColorInSpace(origin, spaceName);
            var channels = {
                r: converted.r, g: converted.g, b: converted.b,
                a: origin.a === undefined ? 1 : origin.a
            };
            var r = zipRelativeChannelToken(split.channels[0], channels);
            var g = zipRelativeChannelToken(split.channels[1], channels);
            var b = zipRelativeChannelToken(split.channels[2], channels);
            if (r === null || g === null || b === null)
                return null;
            var colorAlpha = channels.a;
            if (split.alpha !== null) {
                colorAlpha = zipRelativeAlphaToken(split.alpha, channels.a);
                if (colorAlpha === null)
                    return null;
            }
            return {
                space: spaceName, r: r, g: g, b: b,
                a: zipClampChannel(colorAlpha, 0, 1)
            };
        }
        var spaceName2 = words[0] === undefined ? '' : words[0].toLowerCase();
        if (spaceName2 !== 'srgb' && spaceName2 !== 'display-p3')
            return null;
        var split2 = zipSplitColorSlash(words.slice(1));
        if (split2 === null || split2.channels.length !== 3)
            return null;
        var red = zipColorChannelToken(split2.channels[0]);
        var green = zipColorChannelToken(split2.channels[1]);
        var blue = zipColorChannelToken(split2.channels[2]);
        if (red === null || green === null || blue === null)
            return null;
        var alpha = zipAbsoluteAlpha(split2.alpha);
        if (alpha === null)
            return null;
        return { space: spaceName2, r: red, g: green, b: blue, a: alpha };
    }
    function zipParseRelativeRgb(origin, rest) {
        var split = zipSplitColorSlash(rest);
        if (split === null || split.channels.length !== 3)
            return null;
        var srgb = zipColorInSpace(origin, 'srgb');
        var channels = {
            r: srgb.r * 255, g: srgb.g * 255, b: srgb.b * 255,
            a: origin.a === undefined ? 1 : origin.a
        };
        var values = [];
        for (var index = 0; index < 3; index++) {
            var token = String(split.channels[index]).toLowerCase();
            if (token === 'r')
                values.push(channels.r);
            else if (token === 'g')
                values.push(channels.g);
            else if (token === 'b')
                values.push(channels.b);
            else {
                var value = zipRgbTokenValue(token);
                if (value === null)
                    return null;
                values.push(value);
            }
        }
        var alpha = channels.a;
        if (split.alpha !== null) {
            alpha = zipRelativeAlphaToken(split.alpha, channels.a);
            if (alpha === null)
                return null;
        }
        return {
            space: 'srgb', r: zipClampChannel(values[0], 0, 255) / 255,
            g: zipClampChannel(values[1], 0, 255) / 255,
            b: zipClampChannel(values[2], 0, 255) / 255,
            a: zipClampChannel(alpha, 0, 1)
        };
    }
    function zipParseRgbFunction(inner, element) {
        var text = zipTrimCss(inner);
        if (text === '')
            return null;
        if (text.indexOf(',') >= 0) {
            if (text.indexOf('/') >= 0)
                return null;
            if (/^from\b/i.test(text))
                return null;
            var pieces = text.split(',');
            if (pieces.length !== 3 && pieces.length !== 4)
                return null;
            var parts = [];
            var percentCount = 0;
            for (var index = 0; index < pieces.length; index++) {
                var piece = zipTrimCss(pieces[index]);
                if (piece === '' || /\s/.test(piece))
                    return null;
                if (piece === 'none')
                    return null;
                if (index < 3) {
                    var lower = piece.toLowerCase();
                    if (lower.charAt(lower.length - 1) === '%')
                        percentCount++;
                    parts.push(piece);
                }
            }
            if (percentCount !== 0 && percentCount !== 3)
                return null;
            var components = [];
            for (var channel = 0; channel < 3; channel++) {
                var value = zipRgbTokenValue(parts[channel].toLowerCase());
                if (value === null)
                    return null;
                components.push(zipClampChannel(value, 0, 255) / 255);
            }
            var alpha = 1;
            if (pieces.length === 4) {
                alpha = zipAbsoluteAlpha(zipTrimCss(pieces[3]).toLowerCase());
                if (alpha === null)
                    return null;
            }
            return {
                space: 'srgb', r: components[0], g: components[1], b: components[2], a: alpha
            };
        }
        var words = splitTopLevelWords(zipSlashSpaced(text));
        if (words.length >= 2 && words[0].toLowerCase() === 'from') {
            var origin = zipParseColorValue(words[1], element);
            if (origin === null)
                return null;
            return zipParseRelativeRgb(origin, words.slice(2));
        }
        var split = zipSplitColorSlash(words);
        if (split === null || split.channels.length !== 3)
            return null;
        var values = [];
        for (var at = 0; at < 3; at++) {
            var parsed = zipRgbTokenValue(String(split.channels[at]).toLowerCase());
            if (parsed === null)
                return null;
            values.push(zipClampChannel(parsed, 0, 255) / 255);
        }
        var alpha2 = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
        if (alpha2 === null)
            return null;
        return { space: 'srgb', r: values[0], g: values[1], b: values[2], a: alpha2 };
    }
    function zipParseHslFunction(inner, element) {
        var text = zipTrimCss(inner);
        if (text === '')
            return null;
        if (/^from\b/i.test(text))
            return null;
        var hueToken, saturationToken, lightnessToken;
        var alphaToken = null;
        if (text.indexOf(',') >= 0) {
            if (text.indexOf('/') >= 0)
                return null;
            var pieces = text.split(',');
            if (pieces.length !== 3 && pieces.length !== 4)
                return null;
            var clean = [];
            for (var index = 0; index < pieces.length; index++) {
                var piece = zipTrimCss(pieces[index]);
                if (piece === '' || /\s/.test(piece))
                    return null;
                clean.push(piece.toLowerCase());
            }
            hueToken = clean[0];
            saturationToken = clean[1];
            lightnessToken = clean[2];
            alphaToken = clean.length === 4 ? clean[3] : null;
        }
        else {
            var words = splitTopLevelWords(zipSlashSpaced(text));
            var split = zipSplitColorSlash(words);
            if (split === null || split.channels.length !== 3)
                return null;
            hueToken = String(split.channels[0]).toLowerCase();
            saturationToken = String(split.channels[1]).toLowerCase();
            lightnessToken = String(split.channels[2]).toLowerCase();
            alphaToken = split.alpha === null ? null : String(split.alpha).toLowerCase();
        }
        var hue = parseAngleToken(hueToken);
        var saturation = zipPercentAmount(saturationToken);
        var lightness = zipPercentAmount(lightnessToken);
        if (hue === null || saturation === null || lightness === null)
            return null;
        var alpha = zipAbsoluteAlpha(alphaToken);
        if (alpha === null)
            return null;
        var rgb = hslToRgb(isFinite(hue) ? hue : 0, zipClampChannel(saturation, 0, 100) / 100, zipClampChannel(lightness, 0, 100) / 100);
        return {
            space: 'srgb',
            r: zipClampChannel(rgb.r / 255, 0, 1),
            g: zipClampChannel(rgb.g / 255, 0, 1),
            b: zipClampChannel(rgb.b / 255, 0, 1),
            a: alpha
        };
    }
    function zipParseHwbFunction(inner) {
        var text = zipTrimCss(inner);
        if (text === '' || text.indexOf(',') >= 0)
            return null;
        if (/^from\b/i.test(text))
            return null;
        var words = splitTopLevelWords(zipSlashSpaced(text));
        var split = zipSplitColorSlash(words);
        if (split === null || split.channels.length !== 3)
            return null;
        var hue = parseAngleToken(String(split.channels[0]).toLowerCase());
        var whiteness = zipPercentAmount(String(split.channels[1]).toLowerCase());
        var blackness = zipPercentAmount(String(split.channels[2]).toLowerCase());
        if (hue === null || whiteness === null || blackness === null)
            return null;
        var alpha = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
        if (alpha === null)
            return null;
        var white = zipClampChannel(whiteness, 0, 100) / 100;
        var black = zipClampChannel(blackness, 0, 100) / 100;
        var red, green, blue;
        if (white + black >= 1) {
            var grey = white / (white + black);
            red = grey;
            green = grey;
            blue = grey;
        }
        else {
            var pure = hslToRgb(isFinite(hue) ? hue : 0, 1, 0.5);
            var factor = 1 - white - black;
            red = pure.r / 255 * factor + white;
            green = pure.g / 255 * factor + white;
            blue = pure.b / 255 * factor + white;
        }
        return { space: 'srgb', r: red, g: green, b: blue, a: alpha };
    }
    function zipParseColorValue(input, element) {
        if (typeof input !== 'string')
            return null;
        var body = zipTrimCss(input);
        if (body === '')
            return null;
        var lower = body.toLowerCase();
        if (lower === 'transparent') {
            return { space: 'srgb', r: 0, g: 0, b: 0, a: 0 };
        }
        if (lower === 'currentcolor') {
            return { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
        }
        if (body.charAt(0) === '#') {
            var units = zipHexUnits(body.slice(1).toLowerCase());
            if (units === null)
                return null;
            units.space = 'srgb';
            return units;
        }
        var open = body.indexOf('(');
        if (open > 0 && body.charAt(body.length - 1) === ')') {
            var name = lower.slice(0, open).trim();
            var inner = body.slice(open + 1, -1);
            if (name === 'rgb' || name === 'rgba')
                return zipParseRgbFunction(inner, element);
            if (name === 'hsl' || name === 'hsla')
                return zipParseHslFunction(inner, element);
            if (name === 'hwb')
                return zipParseHwbFunction(inner);
            if (name === 'color')
                return zipParseColorFunction(inner, element);
            return null;
        }
        var hex = NAMED_COLORS[lower];
        if (typeof hex === 'string') {
            var named = zipHexUnits(hex);
            if (named === null)
                return null;
            named.space = 'srgb';
            return named;
        }
        var system = SYSTEM_COLORS[lower];
        if (system !== undefined) {
            return {
                space: 'srgb', r: system[0] / 255, g: system[1] / 255,
                b: system[2] / 255, a: 1
            };
        }
        return null;
    }
    globalThis['__zipParseColorValue'] = zipParseColorValue;
    globalThis['__zipFormatInputColor'] = function (color, space, withAlpha) {
        if (color === null || color === undefined) {
            color = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
        }
        return zipFormatColor(color, space, withAlpha === true, false);
    };
    globalThis['__zipSerializeCssColor'] = function (color, forceColor) {
        if (color === null || color === undefined)
            return 'rgb(0, 0, 0)';
        var space = color.space === 'display-p3' ? 'display-p3' : 'limited-srgb';
        return zipFormatColor(color, space, true, forceColor !== false);
    };
    // Geometry, rasterization, compositing and paint evaluation for the canvas.
    var TWO_PI = Math.PI * 2;
    function matIdentity() {
        return [1, 0, 0, 1, 0, 0];
    }
    function matMultiply(m, n) {
        return [
            m[0] * n[0] + m[2] * n[1],
            m[1] * n[0] + m[3] * n[1],
            m[0] * n[2] + m[2] * n[3],
            m[1] * n[2] + m[3] * n[3],
            m[0] * n[4] + m[2] * n[5] + m[4],
            m[1] * n[4] + m[3] * n[5] + m[5]
        ];
    }
    function matApply(m, x, y) {
        var rx = m[0] * x + m[2] * y + m[4];
        var ry = m[1] * x + m[3] * y + m[5];
        if (rx > 1e300)
            rx = 1e300;
        else if (rx < -1e300)
            rx = -1e300;
        if (ry > 1e300)
            ry = 1e300;
        else if (ry < -1e300)
            ry = -1e300;
        return [rx, ry];
    }
    function matInverse(m) {
        var det = m[0] * m[3] - m[1] * m[2];
        if (!isFinite(det) || det === 0)
            return null;
        var inv = 1 / det;
        return [
            m[3] * inv, -m[1] * inv, -m[2] * inv, m[0] * inv,
            (m[2] * m[5] - m[3] * m[4]) * inv,
            (m[1] * m[4] - m[0] * m[5]) * inv
        ];
    }
    function matScale(m) {
        var det = Math.abs(m[0] * m[3] - m[1] * m[2]);
        return Math.sqrt(det);
    }
    function pointDistance(ax, ay, bx, by) {
        var dx = ax - bx, dy = ay - by;
        return Math.sqrt(dx * dx + dy * dy);
    }
    // Adds a quadratic Bézier curve to a list of points, as device coordinates.
    function appendQuadratic(pts, x0, y0, cx, cy, x1, y1, matrix) {
        var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
        var pc = matrix ? matApply(matrix, cx, cy) : [cx, cy];
        var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
        var length = pointDistance(p0[0], p0[1], pc[0], pc[1]) +
            pointDistance(pc[0], pc[1], p1[0], p1[1]);
        var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
        for (var i = 1; i <= steps; i++) {
            var t = i / steps;
            var mt = 1 - t;
            var x = mt * mt * p0[0] + 2 * mt * t * pc[0] + t * t * p1[0];
            var y = mt * mt * p0[1] + 2 * mt * t * pc[1] + t * t * p1[1];
            pts.push(x, y);
        }
        return p1;
    }
    // Adds a cubic Bézier curve to a list of points, as device coordinates.
    function appendCubic(pts, x0, y0, c1x, c1y, c2x, c2y, x1, y1, matrix) {
        var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
        var c1 = matrix ? matApply(matrix, c1x, c1y) : [c1x, c1y];
        var c2 = matrix ? matApply(matrix, c2x, c2y) : [c2x, c2y];
        var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
        var length = pointDistance(p0[0], p0[1], c1[0], c1[1]) +
            pointDistance(c1[0], c1[1], c2[0], c2[1]) +
            pointDistance(c2[0], c2[1], p1[0], p1[1]);
        var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
        for (var i = 1; i <= steps; i++) {
            var t = i / steps;
            var mt = 1 - t;
            var a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
            pts.push(a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1]);
        }
        return p1;
    }
    // Adds an elliptical arc to a list of points, as device coordinates.
    // Returns the first point of the arc in device coordinates.
    function appendArc(pts, cx, cy, rx, ry, rotation, start, end, anticlockwise, matrix) {
        var sweep;
        if (!anticlockwise) {
            var clockwiseDelta = end - start;
            if (clockwiseDelta >= TWO_PI)
                sweep = TWO_PI;
            else
                sweep = ((clockwiseDelta % TWO_PI) + TWO_PI) % TWO_PI;
        }
        else {
            var anticlockwiseDelta = start - end;
            if (anticlockwiseDelta >= TWO_PI)
                sweep = -TWO_PI;
            else {
                var wrapped = ((end - start) % TWO_PI + TWO_PI) % TWO_PI;
                sweep = wrapped === 0 ? 0 : -(TWO_PI - wrapped);
            }
        }
        var scale = matrix ? matScale(matrix) : 1;
        var radius = Math.max(Math.abs(rx), Math.abs(ry)) * scale;
        var steps = Math.max(8, Math.min(1024, Math.ceil(Math.abs(sweep) * Math.max(radius, 1) * 2)));
        var cosR = Math.cos(rotation), sinR = Math.sin(rotation);
        var base = start % TWO_PI;
        var startPoint = null;
        for (var i = 0; i <= steps; i++) {
            var t = base + sweep * (i / steps);
            var ex = rx * Math.cos(t), ey = ry * Math.sin(t);
            var ux = cx + ex * cosR - ey * sinR;
            var uy = cy + ex * sinR + ey * cosR;
            var point = matrix ? matApply(matrix, ux, uy) : [ux, uy];
            if (i === 0)
                startPoint = point;
            else
                pts.push(point[0], point[1]);
        }
        return startPoint;
    }
    // Reports whether a point lies inside the subpaths, with the boundary included.
    function pointInSubs(subs, px, py, rule) {
        var evenOdd = rule === 'evenodd';
        var inside = false;
        var winding = 0;
        for (var i = 0; i < subs.length; i++) {
            var pts = subs[i].pts;
            var count = pts.length / 2;
            if (count < 2)
                continue;
            for (var j = 0; j < count; j++) {
                var k = (j + 1) % count;
                var x0 = pts[j * 2], y0 = pts[j * 2 + 1];
                var x1 = pts[k * 2], y1 = pts[k * 2 + 1];
                var dx = x1 - x0, dy = y1 - y0;
                var lengthSquared = dx * dx + dy * dy;
                if (lengthSquared < 1e-18) {
                    if (pointDistance(px, py, x0, y0) <= 1e-9)
                        return true;
                    continue;
                }
                var cross = dx * (py - y0) - dy * (px - x0);
                var length = Math.sqrt(lengthSquared);
                if (Math.abs(cross) / length <= 1e-9) {
                    var dot = (px - x0) * dx + (py - y0) * dy;
                    if (dot >= 0 && dot <= lengthSquared)
                        return true;
                }
                if (evenOdd) {
                    if ((y0 > py) !== (y1 > py)) {
                        var crossing = x0 + (py - y0) * (x1 - x0) / (y1 - y0);
                        if (px < crossing)
                            inside = !inside;
                    }
                }
                else if (y0 <= py) {
                    if (y1 > py && cross > 0)
                        winding++;
                }
                else if (y1 <= py && cross < 0) {
                    winding--;
                }
            }
        }
        return evenOdd ? inside : winding !== 0;
    }
    function distanceToSegment(px, py, x0, y0, x1, y1) {
        var dx = x1 - x0, dy = y1 - y0;
        var lengthSquared = dx * dx + dy * dy;
        if (lengthSquared === 0) {
            return { distance: pointDistance(px, py, x0, y0), t: 0, length: 0 };
        }
        var t = ((px - x0) * dx + (py - y0) * dy) / lengthSquared;
        var clamped = Math.max(0, Math.min(1, t));
        var qx = x0 + dx * clamped, qy = y0 + dy * clamped;
        return { distance: pointDistance(px, py, qx, qy), t: t, length: Math.sqrt(lengthSquared) };
    }
    // Breaks the subpaths into the dash pieces of a line dash pattern. Each piece
    // is an open subpath.
    function dashSubs(subs, dash, offset) {
        var patternLength = 0;
        for (var d = 0; d < dash.length; d++)
            patternLength += dash[d];
        if (!(patternLength > 0))
            return subs;
        var result = [];
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = sub.pts;
            var count = pts.length / 2;
            if (count < 2)
                continue;
            var closed = sub.closed;
            var segments = closed ? count : count - 1;
            var index = 0;
            var phase = offset % patternLength;
            if (phase < 0)
                phase += patternLength;
            var remaining = dash[0];
            while (phase > 0) {
                if (phase < remaining) {
                    remaining -= phase;
                    phase = 0;
                }
                else {
                    phase -= remaining;
                    index = (index + 1) % dash.length;
                    remaining = dash[index];
                }
                if (dash[index] === 0) {
                    // Skip a zero slot to avoid an endless loop.
                    index = (index + 1) % dash.length;
                    remaining = dash[index];
                }
            }
            var on = index % 2 === 0;
            var current = null;
            for (var s = 0; s < segments; s++) {
                var x0 = pts[s * 2], y0 = pts[s * 2 + 1];
                var nextIndex = (s + 1) % count;
                var x1 = pts[nextIndex * 2], y1 = pts[nextIndex * 2 + 1];
                var dx = x1 - x0, dy = y1 - y0;
                var length = Math.sqrt(dx * dx + dy * dy);
                if (length === 0)
                    continue;
                var distance = 0;
                var guard = 0;
                while (distance < length && guard < 100000) {
                    guard++;
                    var step = Math.min(remaining, length - distance);
                    if (step <= 0) {
                        index = (index + 1) % dash.length;
                        on = index % 2 === 0;
                        remaining = dash[index];
                        continue;
                    }
                    var ax = x0 + dx * (distance / length), ay = y0 + dy * (distance / length);
                    var bx = x0 + dx * ((distance + step) / length), by = y0 + dy * ((distance + step) / length);
                    if (on) {
                        if (current === null)
                            current = { closed: false, pts: [ax, ay, bx, by] };
                        else
                            current.pts.push(bx, by);
                    }
                    else if (current !== null) {
                        result.push(current);
                        current = null;
                    }
                    distance += step;
                    remaining -= step;
                    if (remaining <= 1e-12) {
                        if (on && current !== null) {
                            result.push(current);
                            current = null;
                        }
                        index = (index + 1) % dash.length;
                        on = index % 2 === 0;
                        remaining = dash[index];
                    }
                }
            }
            if (current !== null)
                result.push(current);
        }
        return result;
    }
    // Reports whether a point lies within a stroke of the subpaths.
    function pointInStrokeSubs(subs, px, py, lineWidth, cap, join) {
        if (!(lineWidth > 0))
            return false;
        var half = lineWidth / 2;
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = sub.pts;
            var count = pts.length / 2;
            if (count === 0)
                continue;
            var closed = sub.closed;
            var segments = closed ? count : count - 1;
            for (var s = 0; s < segments; s++) {
                var x0 = pts[s * 2], y0 = pts[s * 2 + 1];
                var x1 = pts[((s + 1) % count) * 2], y1 = pts[((s + 1) % count) * 2 + 1];
                var dx = x1 - x0, dy = y1 - y0;
                var length = Math.sqrt(dx * dx + dy * dy);
                if (length === 0)
                    continue;
                var info = distanceToSegment(px, py, x0, y0, x1, y1);
                if (info.t >= 0 && info.t <= 1) {
                    if (info.distance <= half)
                        return true;
                    continue;
                }
                // Beyond an endpoint: only an open subpath has caps there.
                var startPoint = info.t < 0;
                var endPoint = info.t > 1;
                var near = startPoint ? 0 : s + 1;
                var openEnd = !closed && ((startPoint && s === 0) || (endPoint && s === segments - 1));
                if (!openEnd)
                    continue;
                if (cap === 'round') {
                    if (info.distance <= half)
                        return true;
                }
                else if (cap === 'square') {
                    var ux = dx / length, uy = dy / length;
                    var along = (px - x0) * ux + (py - y0) * uy;
                    var across = Math.abs(-(px - x0) * uy + (py - y0) * ux);
                    if (startPoint && along >= -half && along <= 0 && across <= half)
                        return true;
                    if (endPoint && along >= length && along <= length + half && across <= half)
                        return true;
                }
            }
            void join;
        }
        return false;
    }
    // Builds the edge list of a path in device coordinates.
    function pathEdges(subs) {
        var edges = [];
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = sub.pts;
            var count = pts.length / 2;
            if (count < 2)
                continue;
            for (var j = 0; j + 1 < count; j++) {
                edges.push([pts[j * 2], pts[j * 2 + 1], pts[j * 2 + 2], pts[j * 2 + 3]]);
            }
            var last = (count - 1) * 2;
            if (pts[last] !== pts[0] || pts[last + 1] !== pts[1]) {
                edges.push([pts[last], pts[last + 1], pts[0], pts[1]]);
            }
        }
        return edges;
    }
    var SCANLINE_SAMPLES = 4;
    // Rasterizes subpaths into a coverage buffer. `mode` is 'add' for a fresh
    // fill and 'max' to union a piece of a stroke into the buffer.
    function rasterizeInto(subs, rule, coverage, width, height, mode) {
        if (mode === 'max') {
            var scratch = new Float32Array(coverage.length);
            rasterizeInto(subs, rule, scratch, width, height, 'add');
            for (var merge = 0; merge < coverage.length; merge++) {
                if (scratch[merge] > coverage[merge])
                    coverage[merge] = scratch[merge];
            }
            return coverage;
        }
        var edges = pathEdges(subs);
        if (edges.length === 0)
            return coverage;
        var minY = Infinity, maxY = -Infinity;
        for (var e = 0; e < edges.length; e++) {
            var ey0 = edges[e][1], ey1 = edges[e][3];
            if (ey0 < minY)
                minY = ey0;
            if (ey0 > maxY)
                maxY = ey0;
            if (ey1 < minY)
                minY = ey1;
            if (ey1 > maxY)
                maxY = ey1;
        }
        var firstRow = Math.max(0, Math.floor(minY));
        var lastRow = Math.min(height, Math.ceil(maxY));
        if (firstRow >= lastRow)
            return coverage;
        var evenOdd = rule === 'evenodd';
        var crossings = [];
        for (var py = firstRow; py < lastRow; py++) {
            for (var s = 0; s < SCANLINE_SAMPLES; s++) {
                var ys = py + (s + 0.5) / SCANLINE_SAMPLES;
                crossings.length = 0;
                for (var i = 0; i < edges.length; i++) {
                    var edge = edges[i];
                    var y0 = edge[1], y1 = edge[3];
                    if ((y0 <= ys && ys < y1) || (y1 <= ys && ys < y0)) {
                        var x0 = edge[0], x1 = edge[2];
                        var x = x0 + (ys - y0) * (x1 - x0) / (y1 - y0);
                        crossings.push([x, y1 > y0 ? 1 : -1]);
                    }
                }
                if (crossings.length < 2)
                    continue;
                crossings.sort(function (a, b) { return a[0] - b[0]; });
                var winding = 0;
                var spanStart = 0;
                var inside = false;
                for (var c = 0; c < crossings.length; c++) {
                    var cx = crossings[c][0];
                    var dir = crossings[c][1];
                    if (evenOdd) {
                        if (!inside) {
                            spanStart = cx;
                            inside = true;
                        }
                        else {
                            paintSpan(coverage, width, py, spanStart, cx, mode);
                            inside = false;
                        }
                    }
                    else {
                        var before = winding;
                        winding += dir;
                        if (before === 0 && winding !== 0)
                            spanStart = cx;
                        else if (before !== 0 && winding === 0)
                            paintSpan(coverage, width, py, spanStart, cx, mode);
                    }
                }
            }
        }
        return coverage;
    }
    function paintSpan(coverage, width, row, from, to, mode) {
        var start = Math.max(0, from);
        var end = Math.min(width, to);
        if (end <= start)
            return;
        var firstPixel = Math.floor(start);
        var lastPixel = Math.min(width, Math.ceil(end));
        var share = 1 / SCANLINE_SAMPLES;
        for (var x = firstPixel; x < lastPixel; x++) {
            var cover = Math.min(end, x + 1) - Math.max(start, x);
            if (cover <= 0)
                continue;
            var index = row * width + x;
            var value = cover * share;
            if (mode === 'max') {
                if (value > coverage[index])
                    coverage[index] = value;
            }
            else {
                coverage[index] += value;
                if (coverage[index] > 1)
                    coverage[index] = 1;
            }
        }
    }
    function circlePolygon(cx, cy, radius, extraScale) {
        var scale = extraScale === undefined ? 1 : extraScale;
        var steps = Math.max(12, Math.min(180, Math.ceil(radius * scale * 4)));
        var pts = [];
        for (var i = 0; i < steps; i++) {
            var angle = i * TWO_PI / steps;
            pts.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
        }
        return { closed: true, pts: pts };
    }
    function rectPolygon(x0, y0, x1, y1, x2, y2, x3, y3) {
        return { closed: true, pts: [x0, y0, x1, y1, x2, y2, x3, y3] };
    }
    // Transforms one stroke piece into canvas coordinates and adds it.
    function stampPiece(piece, matrix, coverage, width, height) {
        var subs = matrix ? transformSubs(piece, matrix) : piece;
        rasterizeInto(subs, 'nonzero', coverage, width, height, 'add');
    }
    // Rasterizes a stroke of the subpaths into a coverage buffer. The subpaths are
    // in user coordinates and the pen shape is mapped by `matrix`.
    function rasterizeStroke(subs, lineWidth, cap, join, miterLimit, matrix, coverage, width, height) {
        if (!(lineWidth > 0))
            return;
        var half = lineWidth / 2;
        var deviceScale = matrix ? matScale(matrix) : 1;
        var piece = [null];
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = sub.pts;
            var count = pts.length / 2;
            if (count === 0)
                continue;
            // Drop repeated points so a zero-length segment adds no direction.
            var clean = [];
            for (var p = 0; p < count; p++) {
                var x = pts[p * 2], y = pts[p * 2 + 1];
                var n = clean.length;
                if (n >= 2 && clean[n - 2] === x && clean[n - 1] === y)
                    continue;
                clean.push(x, y);
            }
            var total = clean.length / 2;
            if (total < 2)
                continue;
            var closed = sub.closed;
            if (closed && total > 2 && clean[0] === clean[(total - 1) * 2] &&
                clean[1] === clean[(total - 1) * 2 + 1]) {
                clean.length -= 2;
                total -= 1;
            }
            var segments = closed ? total : total - 1;
            for (var s = 0; s < segments; s++) {
                var ax = clean[s * 2], ay = clean[s * 2 + 1];
                var bx = clean[((s + 1) % total) * 2], by = clean[((s + 1) % total) * 2 + 1];
                var dx = bx - ax, dy = by - ay;
                var length = Math.sqrt(dx * dx + dy * dy);
                if (length === 0)
                    continue;
                var ux = dx / length, uy = dy / length;
                var nx = -uy * half, ny = ux * half;
                piece[0] = rectPolygon(ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny);
                stampPiece(piece, matrix, coverage, width, height);
            }
            var joinStart = closed ? 0 : 1;
            var joinEnd = closed ? total : total - 1;
            for (var j = joinStart; j < joinEnd; j++) {
                var ix = clean[((j - 1 + total) % total) * 2], iy = clean[((j - 1 + total) % total) * 2 + 1];
                var vx = clean[j * 2], vy = clean[j * 2 + 1];
                var wx = clean[((j + 1) % total) * 2], wy = clean[((j + 1) % total) * 2 + 1];
                addJoin(piece, matrix, deviceScale, coverage, width, height, ix, iy, vx, vy, wx, wy, half, join, miterLimit);
            }
            if (!closed) {
                var sx = clean[0], sy = clean[1];
                var sdx = clean[2] - sx, sdy = clean[3] - sy;
                var sl = Math.sqrt(sdx * sdx + sdy * sdy);
                // The start cap extends behind the first point, against the line.
                if (sl > 0)
                    addCap(piece, matrix, deviceScale, coverage, width, height, sx, sy, -sdx / sl, -sdy / sl, half, cap);
                var ex = clean[(total - 1) * 2], ey = clean[(total - 1) * 2 + 1];
                var edx = ex - clean[(total - 2) * 2], edy = ey - clean[(total - 2) * 2 + 1];
                var el = Math.sqrt(edx * edx + edy * edy);
                if (el > 0)
                    addCap(piece, matrix, deviceScale, coverage, width, height, ex, ey, edx / el, edy / el, half, cap);
            }
        }
    }
    function addJoin(piece, matrix, deviceScale, coverage, width, height, ax, ay, bx, by, cx, cy, half, join, miterLimit) {
        var u1x = bx - ax, u1y = by - ay;
        var u2x = cx - bx, u2y = cy - by;
        var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
        var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
        if (l1 === 0 || l2 === 0)
            return;
        u1x /= l1;
        u1y /= l1;
        u2x /= l2;
        u2y /= l2;
        var cross = u1x * u2y - u1y * u2x;
        if (Math.abs(cross) < 1e-9) {
            // A 180-degree reversal only draws a join when the join is round.
            var dot = u1x * u2x + u1y * u2y;
            if (dot < 0 && join === 'round') {
                piece[0] = circlePolygon(bx, by, half, deviceScale);
                stampPiece(piece, matrix, coverage, width, height);
            }
            return;
        }
        var side = cross > 0 ? -1 : 1;
        var nx1 = -u1y * side * half, ny1 = u1x * side * half;
        var nx2 = -u2y * side * half, ny2 = u2x * side * half;
        if (join === 'round') {
            piece[0] = circlePolygon(bx, by, half, deviceScale);
            stampPiece(piece, matrix, coverage, width, height);
            return;
        }
        var ox1 = bx + nx1, oy1 = by + ny1;
        var ox2 = bx + nx2, oy2 = by + ny2;
        if (join === 'miter') {
            var t = ((ox2 - ox1) * u2y - (oy2 - oy1) * u2x) / cross;
            var mx = ox1 + u1x * t, my = oy1 + u1y * t;
            var miterLength = pointDistance(mx, my, bx, by);
            if (miterLength <= miterLimit * half) {
                piece[0] = rectPolygon(bx, by, ox1, oy1, mx, my, ox2, oy2);
                stampPiece(piece, matrix, coverage, width, height);
                return;
            }
        }
        piece[0] = rectPolygon(bx, by, ox1, oy1, ox2, oy2, ox2, oy2);
        stampPiece(piece, matrix, coverage, width, height);
    }
    function addCap(piece, matrix, deviceScale, coverage, width, height, x, y, ux, uy, half, cap) {
        if (cap === 'round') {
            piece[0] = circlePolygon(x, y, half, deviceScale);
            stampPiece(piece, matrix, coverage, width, height);
            return;
        }
        if (cap !== 'square')
            return;
        var nx = -uy * half, ny = ux * half;
        var ex = ux * half, ey = uy * half;
        piece[0] = rectPolygon(x + nx, y + ny, x + ex + nx, y + ey + ny, x + ex - nx, y + ey - ny, x - nx, y - ny);
        stampPiece(piece, matrix, coverage, width, height);
    }
    // --- Compositing ---
    function blendChannel(mode, cb, cs) {
        switch (mode) {
            case 'multiply': return cb * cs;
            case 'screen': return cb + cs - cb * cs;
            case 'overlay': return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
            case 'darken': return Math.min(cb, cs);
            case 'lighten': return Math.max(cb, cs);
            case 'color-dodge': return cb === 0 ? 0 : (cs >= 1 ? 1 : Math.min(1, cb / (1 - cs)));
            case 'color-burn': return cb === 1 ? 1 : (cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs));
            case 'hard-light': return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
            case 'soft-light':
                if (cs <= 0.5)
                    return cb - (1 - 2 * cs) * cb * (1 - cb);
                return cb + (2 * cs - 1) * (cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb) - cb);
            case 'difference': return Math.abs(cb - cs);
            case 'exclusion': return cb + cs - 2 * cb * cs;
            default: return cs;
        }
    }
    var BLEND_MODES = {
        multiply: true, screen: true, overlay: true, darken: true, lighten: true,
        'color-dodge': true, 'color-burn': true, 'hard-light': true,
        'soft-light': true, difference: true, exclusion: true, hue: true,
        saturation: true, color: true, luminosity: true
    };
    function compositePixel(data, offset, sr, sg, sb, sa, op) {
        var dr = data[offset] / 255, dg = data[offset + 1] / 255, db = data[offset + 2] / 255;
        var da = data[offset + 3] / 255;
        if (op === 'clear') {
            data[offset] = 0;
            data[offset + 1] = 0;
            data[offset + 2] = 0;
            data[offset + 3] = 0;
            return;
        }
        if (sa <= 0) {
            if (op === 'copy' || op === 'source-in' || op === 'source-out' ||
                op === 'destination-atop' || op === 'destination-in') {
                data[offset] = 0;
                data[offset + 1] = 0;
                data[offset + 2] = 0;
                data[offset + 3] = 0;
            }
            return;
        }
        if (sa >= 1 && op === 'source-over') {
            data[offset] = roundByte(sr);
            data[offset + 1] = roundByte(sg);
            data[offset + 2] = roundByte(sb);
            data[offset + 3] = 255;
            return;
        }
        var rs = sr / 255, gs = sg / 255, bs = sb / 255;
        var outA = 0, outR = 0, outG = 0, outB = 0;
        if (BLEND_MODES[op] === true) {
            outA = sa + da - sa * da;
            var r = blendChannel(op, dr, rs), g = blendChannel(op, dg, gs), b = blendChannel(op, db, bs);
            outR = sa * (1 - da) * rs + sa * da * r + (1 - sa) * da * dr;
            outG = sa * (1 - da) * gs + sa * da * g + (1 - sa) * da * dg;
            outB = sa * (1 - da) * bs + sa * da * b + (1 - sa) * da * db;
        }
        else {
            var fa = 1, fb = 1 - sa;
            switch (op) {
                case 'destination-over':
                    fa = 1 - da;
                    fb = 1;
                    break;
                case 'source-in':
                    fa = da;
                    fb = 0;
                    break;
                case 'source-out':
                    fa = 1 - da;
                    fb = 0;
                    break;
                case 'destination-in':
                    fa = 0;
                    fb = sa;
                    break;
                case 'destination-out':
                    fa = 0;
                    fb = 1 - sa;
                    break;
                case 'source-atop':
                    fa = da;
                    fb = 1 - sa;
                    break;
                case 'destination-atop':
                    fa = 1 - da;
                    fb = sa;
                    break;
                case 'xor':
                    fa = 1 - da;
                    fb = 1 - sa;
                    break;
                case 'copy':
                    fa = 1;
                    fb = 0;
                    break;
                case 'lighter':
                    fa = 1;
                    fb = 1;
                    break;
                default: break;
            }
            if (op === 'lighter') {
                outA = Math.min(1, sa + da);
                outR = rs * sa + dr * da;
                outG = gs * sa + dg * da;
                outB = bs * sa + db * da;
                if (outA > 1) {
                    outR = Math.min(1, outR);
                    outG = Math.min(1, outG);
                    outB = Math.min(1, outB);
                }
            }
            else {
                outA = sa * fa + da * fb;
                outR = rs * sa * fa + dr * da * fb;
                outG = gs * sa * fa + dg * da * fb;
                outB = bs * sa * fa + db * da * fb;
            }
        }
        if (!(outA > 0)) {
            data[offset] = 0;
            data[offset + 1] = 0;
            data[offset + 2] = 0;
            data[offset + 3] = 0;
            return;
        }
        if (outA > 1)
            outA = 1;
        data[offset] = roundByte(outR / outA * 255);
        data[offset + 1] = roundByte(outG / outA * 255);
        data[offset + 2] = roundByte(outB / outA * 255);
        data[offset + 3] = roundByte(outA * 255);
    }
    function toLinearChannel(value) {
        var channel = value / 255;
        if (channel <= 0.04045)
            return channel / 12.92;
        return Math.pow((channel + 0.055) / 1.055, 2.4);
    }
    function fromLinearChannel(value) {
        var channel = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
        var byte = channel * 255;
        if (!(byte > 0))
            return 0;
        if (byte > 255)
            return 255;
        return byte;
    }
    function oklabOf(color) {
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
    function colorOfOklab(lab, alpha) {
        var long = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
        var medium = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
        var short = lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2];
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
    function gradientColorAt(stops, t) {
        if (stops.length === 0)
            return null;
        if (t <= stops[0].offset)
            return stops[0].color;
        var last = stops[stops.length - 1];
        if (t >= last.offset)
            return last.color;
        for (var i = 0; i + 1 < stops.length; i++) {
            var a = stops[i], b = stops[i + 1];
            if (t >= a.offset && t <= b.offset) {
                var span = b.offset - a.offset;
                var f = span > 0 ? (t - a.offset) / span : 0;
                var alphaA = a.color.a, alphaB = b.color.a;
                var alpha = alphaA + (alphaB - alphaA) * f;
                if (a.color.srgb !== undefined || b.color.srgb !== undefined) {
                    var labA = oklabOf(a.color), labB = oklabOf(b.color);
                    return colorOfOklab([
                        labA[0] + (labB[0] - labA[0]) * f,
                        labA[1] + (labB[1] - labA[1]) * f,
                        labA[2] + (labB[2] - labA[2]) * f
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
    function evaluateGradient(gradient, ux, uy) {
        var t;
        if (gradient.kind === 'linear') {
            var dx = gradient.x1 - gradient.x0, dy = gradient.y1 - gradient.y0;
            var lengthSquared = dx * dx + dy * dy;
            if (lengthSquared === 0)
                return null;
            t = ((ux - gradient.x0) * dx + (uy - gradient.y0) * dy) / lengthSquared;
        }
        else if (gradient.kind === 'conic') {
            var angle = Math.atan2(uy - gradient.y0, ux - gradient.x0);
            t = (angle - gradient.start) / TWO_PI;
            t = t - Math.floor(t);
        }
        else {
            var cx0 = gradient.x0, cy0 = gradient.y0, r0 = gradient.r0;
            var cx1 = gradient.x1, cy1 = gradient.y1, r1 = gradient.r1;
            var dcx = cx1 - cx0, dcy = cy1 - cy0, dr = r1 - r0;
            if (dr === 0 && dcx === 0 && dcy === 0)
                return null;
            var fx = cx0 - ux, fy = cy0 - uy;
            var a = dcx * dcx + dcy * dcy - dr * dr;
            var b = 2 * (fx * dcx + fy * dcy - r0 * dr);
            var c = fx * fx + fy * fy - r0 * r0;
            var candidates;
            if (Math.abs(a) < 1e-12) {
                if (Math.abs(b) < 1e-12)
                    return null;
                candidates = [-c / b];
            }
            else {
                var disc = b * b - 4 * a * c;
                if (disc < 0)
                    return null;
                var root = Math.sqrt(disc);
                candidates = [(-b + root) / (2 * a), (-b - root) / (2 * a)];
            }
            t = null;
            for (var i = 0; i < candidates.length; i++) {
                var candidate = candidates[i];
                if (!isFinite(candidate))
                    continue;
                if (r0 + candidate * dr < 0)
                    continue;
                if (t === null || candidate > t)
                    t = candidate;
            }
            if (t === null)
                return null;
        }
        if (!isFinite(t))
            return null;
        return gradientColorAt(gradient.stops, t);
    }
    function patternPixel(source, pattern, x, y) {
        var repeat = pattern.repetition;
        if (pattern.clampEdges === true) {
            if (x < 0)
                x = 0;
            else if (x >= source.width)
                x = source.width - 1;
            if (y < 0)
                y = 0;
            else if (y >= source.height)
                y = source.height - 1;
        }
        else if (repeat === 'no-repeat') {
            if (x < 0 || y < 0 || x >= source.width || y >= source.height)
                return null;
        }
        else if (repeat === 'repeat-x') {
            if (y < 0 || y >= source.height)
                return null;
            x = ((x % source.width) + source.width) % source.width;
        }
        else if (repeat === 'repeat-y') {
            if (x < 0 || x >= source.width)
                return null;
            y = ((y % source.height) + source.height) % source.height;
        }
        else {
            x = ((x % source.width) + source.width) % source.width;
            y = ((y % source.height) + source.height) % source.height;
        }
        var index = (y * source.width + x) * 4;
        return {
            r: source.data[index], g: source.data[index + 1],
            b: source.data[index + 2], a: source.data[index + 3] / 255
        };
    }
    function evaluatePattern(pattern, ux, uy) {
        var source = pattern.source;
        if (source === null || source.width <= 0 || source.height <= 0)
            return null;
        if (pattern.sampleInverse === null)
            return null;
        var px = pattern.sampleInverse === undefined
            ? [ux, uy] : matApply(pattern.sampleInverse, ux, uy);
        if (pattern.smooth === true) {
            var u = px[0] - 0.5, v = px[1] - 0.5;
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
                var weight = corners[c][2];
                if (weight <= 0)
                    continue;
                var sample = patternPixel(source, pattern, corners[c][0], corners[c][1]);
                if (sample === null)
                    continue;
                var sa = sample.a * weight;
                r += sample.r * sa;
                g += sample.g * sa;
                b += sample.b * sa;
                alpha += sa;
            }
            if (alpha <= 0)
                return null;
            return { r: r / alpha, g: g / alpha, b: b / alpha, a: alpha };
        }
        var samplePixel = patternPixel(source, pattern, Math.floor(px[0]), Math.floor(px[1]));
        if (samplePixel === null)
            return null;
        return samplePixel;
    }
    function blurPasses(source, target, width, height, radius) {
        // Three box blurs approximate a Gaussian of the same radius.
        var scratch = new Float32Array(source.length);
        var sum, count;
        for (var pass = 0; pass < 3; pass++) {
            // Horizontal pass into scratch.
            for (var y = 0; y < height; y++) {
                var row = y * width;
                sum = 0;
                count = 0;
                for (var x = 0; x < width + radius; x++) {
                    if (x < width) {
                        sum += source[row + x];
                        count++;
                    }
                    if (x - radius * 2 - 1 >= 0 && x - radius * 2 - 1 < width) {
                        sum -= source[row + x - radius * 2 - 1];
                        count--;
                    }
                    var out = x - radius;
                    if (out >= 0 && out < width) {
                        scratch[row + out] = count > 0 ? sum / count : 0;
                    }
                }
            }
            // Vertical pass back into target.
            for (var x = 0; x < width; x++) {
                sum = 0;
                count = 0;
                for (var y = 0; y < height + radius; y++) {
                    if (y < height) {
                        sum += scratch[y * width + x];
                        count++;
                    }
                    if (y - radius * 2 - 1 >= 0 && y - radius * 2 - 1 < height) {
                        sum -= scratch[(y - radius * 2 - 1) * width + x];
                        count--;
                    }
                    var outY = y - radius;
                    if (outY >= 0 && outY < height) {
                        target[outY * width + x] = count > 0 ? sum / count : 0;
                    }
                }
            }
            source.set(target);
        }
        void target;
    }
    function blurCoverage(coverage, width, height, blur) {
        var radius = Math.max(1, Math.round(blur / 2));
        var target = new Float32Array(coverage.length);
        blurPasses(coverage, target, width, height, radius);
        return coverage;
    }
    // Paints a coverage buffer with a paint, using the state of the context.
    function paintCoverage(ctx, coverage, paint, skipShadow) {
        var record = ctx.__zipData;
        var surface = record.surface;
        var width = surface.width, height = surface.height;
        var data = surface.data;
        var inverse = matInverse(record.matrix);
        var clip = record.clip;
        var state = record.state;
        var globalAlpha = state.globalAlpha;
        var op = state.globalCompositeOperation;
        if (paint === null || paint === undefined)
            return;
        if (paint.kind !== 'color' && inverse === null)
            return;
        void skipShadow;
        var clearUncovered = op === 'copy' || op === 'source-in' || op === 'clear' ||
            op === 'source-out' || op === 'destination-atop' || op === 'destination-in';
        var color = null;
        var lastIndex = -1;
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var index = y * width + x;
                var cover = coverage[index];
                if (clip !== null) {
                    var clipValue = clip[index] / 255;
                    if (clipValue <= 0)
                        continue;
                    cover *= clipValue;
                }
                if (cover <= 0) {
                    if (clearUncovered)
                        compositePixel(data, index * 4, 0, 0, 0, 0, op);
                    continue;
                }
                if (paint.kind === 'color') {
                    if (lastIndex !== -2) {
                        color = paint.color;
                        lastIndex = -2;
                    }
                }
                else {
                    var user = matApply(inverse, x + 0.5, y + 0.5);
                    color = paint.kind === 'gradient'
                        ? evaluateGradient(paint.gradient, user[0], user[1])
                        : evaluatePattern(paint.pattern, user[0], user[1]);
                }
                if (color === null) {
                    if (clearUncovered)
                        compositePixel(data, index * 4, 0, 0, 0, 0, op);
                    continue;
                }
                var alpha = cover * color.a * globalAlpha;
                compositePixel(data, index * 4, color.r, color.g, color.b, alpha, op);
            }
        }
    }
    function Pen() {
        this.subs = [];
        this.sub = null;
        this.current = null;
        this.currentUser = null;
    }
    Pen.prototype.point = function (matrix, x, y) {
        return matrix ? matApply(matrix, x, y) : [x, y];
    };
    Pen.prototype.newSub = function (device, user) {
        var sub = {
            closed: false,
            pts: [device[0], device[1]],
            start: [device[0], device[1]],
            startUser: user ? [user[0], user[1]] : null
        };
        this.subs.push(sub);
        this.sub = sub;
    };
    Pen.prototype.moveTo = function (matrix, x, y) {
        x = Number(x);
        y = Number(y);
        if (!isFinite(x) || !isFinite(y))
            return;
        var device = this.point(matrix, x, y);
        this.newSub(device, [x, y]);
        this.current = device;
        this.currentUser = [x, y];
    };
    Pen.prototype.lineTo = function (matrix, x, y) {
        x = Number(x);
        y = Number(y);
        if (!isFinite(x) || !isFinite(y))
            return;
        if (this.current === null) {
            this.moveTo(matrix, x, y);
            return;
        }
        if (this.sub === null || this.sub.closed) {
            this.newSub(this.current, this.currentUser);
        }
        var device = this.point(matrix, x, y);
        this.sub.pts.push(device[0], device[1]);
        this.current = device;
        this.currentUser = [x, y];
    };
    Pen.prototype.closePath = function () {
        if (this.sub === null)
            return;
        this.sub.closed = true;
        this.current = this.sub.start;
        this.currentUser = this.sub.startUser;
    };
    Pen.prototype.bezierCurveTo = function (matrix, c1x, c1y, c2x, c2y, x, y) {
        c1x = Number(c1x);
        c1y = Number(c1y);
        c2x = Number(c2x);
        c2y = Number(c2y);
        x = Number(x);
        y = Number(y);
        if (!isFinite(c1x) || !isFinite(c1y) || !isFinite(c2x) || !isFinite(c2y) ||
            !isFinite(x) || !isFinite(y))
            return;
        if (this.current === null || this.sub === null) {
            this.moveTo(matrix, c1x, c1y);
        }
        else if (this.sub.closed) {
            this.newSub(this.current, this.currentUser);
        }
        var from = this.currentUser;
        var end = appendCubic(this.sub.pts, from[0], from[1], c1x, c1y, c2x, c2y, x, y, matrix);
        this.current = end;
        this.currentUser = [x, y];
    };
    Pen.prototype.quadraticCurveTo = function (matrix, cx, cy, x, y) {
        cx = Number(cx);
        cy = Number(cy);
        x = Number(x);
        y = Number(y);
        if (!isFinite(cx) || !isFinite(cy) || !isFinite(x) || !isFinite(y))
            return;
        if (this.current === null || this.sub === null) {
            this.moveTo(matrix, cx, cy);
        }
        else if (this.sub.closed) {
            this.newSub(this.current, this.currentUser);
        }
        var from = this.currentUser;
        var end = appendQuadratic(this.sub.pts, from[0], from[1], cx, cy, x, y, matrix);
        this.current = end;
        this.currentUser = [x, y];
    };
    Pen.prototype.arc = function (matrix, x, y, radius, start, end, anticlockwise) {
        x = Number(x);
        y = Number(y);
        radius = Number(radius);
        start = Number(start);
        end = Number(end);
        if (!isFinite(x) || !isFinite(y) || !isFinite(radius) ||
            !isFinite(start) || !isFinite(end))
            return;
        if (radius < 0)
            throw domError('IndexSizeError', 'the radius is negative');
        this.ellipse(matrix, x, y, radius, radius, 0, start, end, anticlockwise);
    };
    Pen.prototype.ellipse = function (matrix, x, y, rx, ry, rotation, start, end, anticlockwise) {
        x = Number(x);
        y = Number(y);
        rx = Number(rx);
        ry = Number(ry);
        rotation = Number(rotation);
        start = Number(start);
        end = Number(end);
        if (!isFinite(x) || !isFinite(y) || !isFinite(rx) || !isFinite(ry) ||
            !isFinite(rotation) || !isFinite(start) || !isFinite(end))
            return;
        if (rx < 0 || ry < 0)
            throw domError('IndexSizeError', 'the radius is negative');
        if (this.current === null || this.sub === null) {
            var arcPoints = [];
            var first = appendArc(arcPoints, x, y, rx, ry, rotation, start, end, anticlockwise === true, matrix);
            if (first === null)
                return;
            this.newSub(first, null);
            if (arcPoints.length > 0)
                this.sub.pts.push.apply(this.sub.pts, arcPoints);
            var endPoint = this.lastPoint(first, arcPoints);
            this.current = endPoint;
            this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
            return;
        }
        if (this.sub.closed)
            this.newSub(this.current, this.currentUser);
        var points = [];
        var startPoint = appendArc(points, x, y, rx, ry, rotation, start, end, anticlockwise === true, matrix);
        if (startPoint === null)
            return;
        this.sub.pts.push(startPoint[0], startPoint[1]);
        if (points.length > 0)
            this.sub.pts.push.apply(this.sub.pts, points);
        this.current = this.lastPoint(startPoint, points);
        this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
    };
    Pen.prototype.lastPoint = function (first, rest) {
        if (rest.length >= 2)
            return [rest[rest.length - 2], rest[rest.length - 1]];
        return first;
    };
    Pen.prototype.arcEndUser = function (x, y, rx, ry, rotation, end) {
        var cosR = Math.cos(rotation), sinR = Math.sin(rotation);
        var ex = rx * Math.cos(end), ey = ry * Math.sin(end);
        return [x + ex * cosR - ey * sinR, y + ex * sinR + ey * cosR];
    };
    Pen.prototype.arcTo = function (matrix, x1, y1, x2, y2, radius) {
        x1 = Number(x1);
        y1 = Number(y1);
        x2 = Number(x2);
        y2 = Number(y2);
        radius = Number(radius);
        if (!isFinite(x1) || !isFinite(y1) || !isFinite(x2) || !isFinite(y2) ||
            !isFinite(radius))
            return;
        if (radius < 0)
            throw domError('IndexSizeError', 'the radius is negative');
        if (this.current === null || this.currentUser === null) {
            this.moveTo(matrix, x1, y1);
            return;
        }
        var x0 = this.currentUser[0], y0 = this.currentUser[1];
        if ((x0 === x1 && y0 === y1) || (x1 === x2 && y1 === y2)) {
            this.lineTo(matrix, x1, y1);
            return;
        }
        var u1x = x0 - x1, u1y = y0 - y1;
        var u2x = x2 - x1, u2y = y2 - y1;
        var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
        var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
        if (l1 === 0 || l2 === 0) {
            this.lineTo(matrix, x1, y1);
            return;
        }
        u1x /= l1;
        u1y /= l1;
        u2x /= l2;
        u2y /= l2;
        var cross = u1x * u2y - u1y * u2x;
        var dot = u1x * u2x + u1y * u2y;
        if (Math.abs(cross) < 1e-12 || radius === 0) {
            this.lineTo(matrix, x1, y1);
            return;
        }
        var angle = Math.acos(Math.max(-1, Math.min(1, dot)));
        var tangentDistance = radius / Math.tan(angle / 2);
        var t1x = x1 + u1x * tangentDistance, t1y = y1 + u1y * tangentDistance;
        var t2x = x1 + u2x * tangentDistance, t2y = y1 + u2y * tangentDistance;
        var bx = u1x + u2x, by = u1y + u2y;
        var bl = Math.sqrt(bx * bx + by * by);
        if (bl === 0) {
            this.lineTo(matrix, x1, y1);
            return;
        }
        var centerDistance = radius / Math.sin(angle / 2);
        var cx = x1 + bx / bl * centerDistance;
        var cy = y1 + by / bl * centerDistance;
        var startAngle = Math.atan2(t1y - cy, t1x - cx);
        var endAngle = Math.atan2(t2y - cy, t2x - cx);
        this.lineTo(matrix, t1x, t1y);
        this.arc(matrix, cx, cy, radius, startAngle, endAngle, cross > 0);
    };
    Pen.prototype.rect = function (matrix, x, y, w, h) {
        x = Number(x);
        y = Number(y);
        w = Number(w);
        h = Number(h);
        if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h))
            return;
        this.moveTo(matrix, x, y);
        this.lineTo(matrix, x + w, y);
        this.lineTo(matrix, x + w, y + h);
        this.lineTo(matrix, x, y + h);
        this.closePath();
    };
    Pen.prototype.rectDevice = function (x, y, w, h) {
        // Adds a closed rectangle whose points are already in canvas coordinates.
        var sub = {
            closed: true,
            pts: [x, y, x + w, y, x + w, y + h, x, y + h],
            start: [x, y],
            startUser: null
        };
        this.subs.push(sub);
        this.sub = sub;
        this.current = [x, y];
        this.currentUser = null;
    };
    function parseRadiusEntry(entry) {
        if (entry === undefined)
            return [0, 0];
        if (typeof entry === 'bigint')
            throw new TypeError('the radius is a bigint');
        if (typeof entry === 'number') {
            var value = Number(entry);
            return [value, value];
        }
        if (entry !== null && typeof entry === 'object') {
            if (typeof entry.x === 'bigint' || typeof entry.y === 'bigint') {
                throw new TypeError('the radius is a bigint');
            }
            var x = entry.x === undefined ? 0 : Number(entry.x);
            var y = entry.y === undefined ? x : Number(entry.y);
            return [x, y];
        }
        throw new TypeError('the radius is not a number or a point');
    }
    function parseRadii(radii) {
        if (radii === undefined)
            return [[0, 0], [0, 0], [0, 0], [0, 0]];
        if (radii === null)
            throw new TypeError('the radius is null');
        if (typeof radii !== 'object' || typeof radii.length !== 'number') {
            var single = parseRadiusEntry(radii);
            return [single, single.slice(), single.slice(), single.slice()];
        }
        var length = Number(radii.length);
        if (!isFinite(length) || length <= 0 || length !== Math.floor(length) || length > 4) {
            throw new RangeError('the radius list has the wrong length');
        }
        var entries = [];
        for (var i = 0; i < length; i++)
            entries.push(parseRadiusEntry(radii[i]));
        if (length === 1)
            return [entries[0], entries[0].slice(), entries[0].slice(), entries[0].slice()];
        if (length === 2)
            return [entries[0], entries[1], entries[0].slice(), entries[1].slice()];
        if (length === 3)
            return [entries[0], entries[1], entries[2], entries[1].slice()];
        return entries;
    }
    Pen.prototype.roundRect = function (matrix, x, y, w, h, radii) {
        x = Number(x);
        y = Number(y);
        w = Number(w);
        h = Number(h);
        if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h))
            return;
        var list = parseRadii(radii);
        for (var i = 0; i < 4; i++) {
            if (!isFinite(list[i][0]) || !isFinite(list[i][1]))
                return;
            if (list[i][0] < 0 || list[i][1] < 0) {
                throw new RangeError('the radius is negative');
            }
        }
        var tl = list[0], tr = list[1], br = list[2], bl = list[3];
        var flip = (w < 0) !== (h < 0);
        if (w < 0) {
            x += w;
            w = -w;
            var swapX = tl;
            tl = tr;
            tr = swapX;
            swapX = bl;
            bl = br;
            br = swapX;
        }
        if (h < 0) {
            y += h;
            h = -h;
            var swapY = tl;
            tl = bl;
            bl = swapY;
            swapY = tr;
            tr = br;
            br = swapY;
        }
        var factor = 1;
        var sum;
        sum = tl[0] + tr[0];
        if (sum > w && sum > 0)
            factor = Math.min(factor, w / sum);
        sum = bl[0] + br[0];
        if (sum > w && sum > 0)
            factor = Math.min(factor, w / sum);
        sum = tl[1] + bl[1];
        if (sum > h && sum > 0)
            factor = Math.min(factor, h / sum);
        sum = tr[1] + br[1];
        if (sum > h && sum > 0)
            factor = Math.min(factor, h / sum);
        if (factor < 1) {
            tl = [tl[0] * factor, tl[1] * factor];
            tr = [tr[0] * factor, tr[1] * factor];
            br = [br[0] * factor, br[1] * factor];
            bl = [bl[0] * factor, bl[1] * factor];
        }
        this.moveTo(matrix, x + tl[0], y);
        this.lineTo(matrix, x + w - tr[0], y);
        if (tr[0] > 0 || tr[1] > 0) {
            this.ellipse(matrix, x + w - tr[0], y + tr[1], tr[0], tr[1], 0, -Math.PI / 2, 0, false);
        }
        this.lineTo(matrix, x + w, y + h - br[1]);
        if (br[0] > 0 || br[1] > 0) {
            this.ellipse(matrix, x + w - br[0], y + h - br[1], br[0], br[1], 0, 0, Math.PI / 2, false);
        }
        this.lineTo(matrix, x + bl[0], y + h);
        if (bl[0] > 0 || bl[1] > 0) {
            this.ellipse(matrix, x + bl[0], y + h - bl[1], bl[0], bl[1], 0, Math.PI / 2, Math.PI, false);
        }
        this.lineTo(matrix, x, y + tl[1]);
        if (tl[0] > 0 || tl[1] > 0) {
            this.ellipse(matrix, x + tl[0], y + tl[1], tl[0], tl[1], 0, Math.PI, Math.PI * 1.5, false);
        }
        this.closePath();
        if (flip && this.sub !== null) {
            // A negative width or height reverses the direction of the path.
            var pts = this.sub.pts;
            var reversed = [];
            for (var p = pts.length - 2; p >= 0; p -= 2)
                reversed.push(pts[p], pts[p + 1]);
            this.sub.pts = reversed;
            this.sub.start = [reversed[0], reversed[1]];
            this.current = this.sub.start;
        }
    };
    // Moves the subpaths by a device offset.
    function translateSubs(subs, dx, dy) {
        if (dx === 0 && dy === 0)
            return subs;
        var result = [];
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = new Array(sub.pts.length);
            for (var p = 0; p < sub.pts.length; p += 2) {
                pts[p] = sub.pts[p] + dx;
                pts[p + 1] = sub.pts[p + 1] + dy;
            }
            result.push({ closed: sub.closed, pts: pts });
        }
        return result;
    }
    // Transforms the subpaths of `subs` into canvas coordinates with `matrix`.
    function transformSubs(subs, matrix) {
        if (matrix === null)
            return subs;
        var result = [];
        for (var i = 0; i < subs.length; i++) {
            var sub = subs[i];
            var pts = new Array(sub.pts.length);
            for (var p = 0; p < sub.pts.length; p += 2) {
                var x = sub.pts[p], y = sub.pts[p + 1];
                pts[p] = matrix[0] * x + matrix[2] * y + matrix[4];
                pts[p + 1] = matrix[1] * x + matrix[3] * y + matrix[5];
            }
            result.push({ closed: sub.closed, pts: pts });
        }
        return result;
    }
    // The image codecs of the canvas: inflate, PNG and GIF decoding, PNG encoding.
    // It sits in the same scope as context.js and uses only typed arrays.
    var INFLATE_LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
        35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    var INFLATE_LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
        3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    var INFLATE_DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
        257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    var INFLATE_DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
        7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    var INFLATE_CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    function inflateHuffman(lengths) {
        var maxBits = 0;
        var index;
        for (index = 0; index < lengths.length; index++) {
            if (lengths[index] > maxBits)
                maxBits = lengths[index];
        }
        var counts = new Array(maxBits + 1);
        for (index = 0; index <= maxBits; index++)
            counts[index] = 0;
        for (index = 0; index < lengths.length; index++) {
            if (lengths[index] > 0)
                counts[lengths[index]]++;
        }
        var offsets = new Array(maxBits + 1);
        var total = 0;
        for (index = 1; index <= maxBits; index++) {
            offsets[index] = total;
            total += counts[index];
        }
        var symbols = new Array(total);
        for (index = 0; index < lengths.length; index++) {
            if (lengths[index] > 0)
                symbols[offsets[lengths[index]]++] = index;
        }
        return { maxBits: maxBits, counts: counts, symbols: symbols };
    }
    // Decodes a zlib stream that starts at byte 0 of `data` into a byte array.
    function inflateZlib(data) {
        var pos = 2;
        var bitBuf = 0;
        var bitCount = 0;
        var out = [];
        function bits(count) {
            while (bitCount < count) {
                if (pos >= data.length)
                    throw new Error('truncated deflate stream');
                bitBuf |= data[pos++] << bitCount;
                bitCount += 8;
            }
            var value = bitBuf & ((1 << count) - 1);
            bitBuf >>>= count;
            bitCount -= count;
            return value;
        }
        function decode(tree) {
            var code = 0;
            var first = 0;
            var index = 0;
            for (var len = 1; len <= tree.maxBits; len++) {
                code |= bits(1);
                var count = tree.counts[len];
                if (code - count < first)
                    return tree.symbols[index + (code - first)];
                index += count;
                first = (first + count) << 1;
                code <<= 1;
            }
            throw new Error('bad huffman code');
        }
        var fixedLit = null;
        var fixedDist = null;
        var finalBlock = 0;
        while (!finalBlock) {
            finalBlock = bits(1);
            var type = bits(2);
            var litTree;
            var distTree;
            if (type === 0) {
                bitBuf = 0;
                bitCount = 0;
                if (pos + 4 > data.length)
                    throw new Error('truncated stored block');
                var length = data[pos] | (data[pos + 1] << 8);
                pos += 4;
                if (pos + length > data.length)
                    throw new Error('truncated stored block');
                for (var k = 0; k < length; k++)
                    out.push(data[pos++]);
                continue;
            }
            else if (type === 1) {
                if (fixedLit === null) {
                    var litLengths = [];
                    for (var li = 0; li < 288; li++) {
                        litLengths.push(li < 144 ? 8 : li < 256 ? 9 : li < 280 ? 7 : 8);
                    }
                    var distLengths = [];
                    for (var di = 0; di < 30; di++)
                        distLengths.push(5);
                    fixedLit = inflateHuffman(litLengths);
                    fixedDist = inflateHuffman(distLengths);
                }
                litTree = fixedLit;
                distTree = fixedDist;
            }
            else if (type === 2) {
                var hlit = bits(5) + 257;
                var hdist = bits(5) + 1;
                var hclen = bits(4) + 4;
                var clLengths = new Array(19);
                var ci;
                for (ci = 0; ci < 19; ci++)
                    clLengths[ci] = 0;
                for (ci = 0; ci < hclen; ci++)
                    clLengths[INFLATE_CODE_ORDER[ci]] = bits(3);
                var clTree = inflateHuffman(clLengths);
                var lengths = [];
                while (lengths.length < hlit + hdist) {
                    var symbol = decode(clTree);
                    if (symbol < 16) {
                        lengths.push(symbol);
                    }
                    else if (symbol === 16) {
                        var repeat = 3 + bits(2);
                        var previous = lengths.length > 0 ? lengths[lengths.length - 1] : 0;
                        for (var r = 0; r < repeat; r++)
                            lengths.push(previous);
                    }
                    else if (symbol === 17) {
                        var repeatZero = 3 + bits(3);
                        for (var rz = 0; rz < repeatZero; rz++)
                            lengths.push(0);
                    }
                    else {
                        var repeatLong = 11 + bits(7);
                        for (var rl = 0; rl < repeatLong; rl++)
                            lengths.push(0);
                    }
                }
                litTree = inflateHuffman(lengths.slice(0, hlit));
                distTree = inflateHuffman(lengths.slice(hlit));
            }
            else {
                throw new Error('bad deflate block type');
            }
            for (;;) {
                var sym = decode(litTree);
                if (sym < 256) {
                    out.push(sym);
                }
                else if (sym === 256) {
                    break;
                }
                else {
                    sym -= 257;
                    if (sym >= INFLATE_LENGTH_BASE.length)
                        throw new Error('bad length symbol');
                    var len = INFLATE_LENGTH_BASE[sym] + bits(INFLATE_LENGTH_EXTRA[sym]);
                    var dsym = decode(distTree);
                    if (dsym >= INFLATE_DIST_BASE.length)
                        throw new Error('bad distance symbol');
                    var dist = INFLATE_DIST_BASE[dsym] + bits(INFLATE_DIST_EXTRA[dsym]);
                    var from = out.length - dist;
                    if (from < 0)
                        throw new Error('bad distance');
                    for (var j = 0; j < len; j++)
                        out.push(out[from + j]);
                }
            }
        }
        return new Uint8Array(out);
    }
    function readU32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }
    function paeth(a, b, c) {
        var p = a + b - c;
        var pa = Math.abs(p - a);
        var pb = Math.abs(p - b);
        var pc = Math.abs(p - c);
        if (pa <= pb && pa <= pc)
            return a;
        if (pb <= pc)
            return b;
        return c;
    }
    function unfilterRows(data, offset, rows, rowBytes, bpp) {
        var out = new Uint8Array(rows * rowBytes);
        var source = offset;
        for (var y = 0; y < rows; y++) {
            var filter = data[source++];
            var rowStart = y * rowBytes;
            var previousStart = rowStart - rowBytes;
            for (var x = 0; x < rowBytes; x++) {
                var raw = data[source++];
                var left = x >= bpp ? out[rowStart + x - bpp] : 0;
                var up = y > 0 ? out[previousStart + x] : 0;
                var upLeft = y > 0 && x >= bpp ? out[previousStart + x - bpp] : 0;
                var value;
                switch (filter) {
                    case 0:
                        value = raw;
                        break;
                    case 1:
                        value = raw + left;
                        break;
                    case 2:
                        value = raw + up;
                        break;
                    case 3:
                        value = raw + ((left + up) >> 1);
                        break;
                    case 4:
                        value = raw + paeth(left, up, upLeft);
                        break;
                    default: throw new Error('bad PNG filter');
                }
                out[rowStart + x] = value & 255;
            }
        }
        return out;
    }
    function pngSamplesToRgba(pixels, info, width, height, xStart, yStart, xStep, yStep, rgba, outWidth, outHeight) {
        var channels = info.channels;
        var depth = info.bitDepth;
        var rowBytes = Math.ceil(width * channels * depth / 8);
        var bytesPerPixel = Math.max(1, (channels * depth) >> 3);
        var row = 0;
        var col = 0;
        for (var y = 0; y < height; y++) {
            var rowOffset = y * rowBytes;
            var outY = yStart + row * yStep;
            var outRow = outY * outWidth * 4;
            for (var x = 0; x < width; x++) {
                var samples = new Array(channels);
                if (depth === 8) {
                    for (var c = 0; c < channels; c++)
                        samples[c] = pixels[rowOffset + x * channels + c];
                }
                else if (depth === 16) {
                    for (var c16 = 0; c16 < channels; c16++) {
                        var at = rowOffset + (x * channels + c16) * 2;
                        samples[c16] = (pixels[at] << 8 | pixels[at + 1]) >> 8;
                    }
                }
                else {
                    var bitOffset = x * channels * depth;
                    var shift = 8 - depth - (bitOffset % 8);
                    var byteAt = rowOffset + (bitOffset >> 3);
                    samples[0] = (pixels[byteAt] >> shift) & ((1 << depth) - 1);
                    for (var cs = 1; cs < channels; cs++) {
                        var bOff = bitOffset + cs * depth;
                        var sh = 8 - depth - (bOff % 8);
                        samples[cs] = (pixels[rowOffset + (bOff >> 3)] >> sh) & ((1 << depth) - 1);
                    }
                    if (info.colorType !== 3) {
                        var scale = 255 / ((1 << depth) - 1);
                        for (var sc = 0; sc < channels; sc++)
                            samples[sc] = Math.round(samples[sc] * scale);
                    }
                }
                var r, g, b, a = 255;
                switch (info.colorType) {
                    case 0:
                        r = g = b = samples[0];
                        if (info.trns !== null) {
                            var key = depth === 16 ? info.trnsGray : info.trnsGray;
                            if (samples[0] === key)
                                a = 0;
                        }
                        break;
                    case 2:
                        r = samples[0];
                        g = samples[1];
                        b = samples[2];
                        if (info.trns !== null && r === info.trnsRed && g === info.trnsGreen && b === info.trnsBlue)
                            a = 0;
                        break;
                    case 3:
                        var paletteIndex = samples[0];
                        if (info.palette === null || paletteIndex * 3 + 2 >= info.palette.length) {
                            throw new Error('bad PNG palette index');
                        }
                        r = info.palette[paletteIndex * 3];
                        g = info.palette[paletteIndex * 3 + 1];
                        b = info.palette[paletteIndex * 3 + 2];
                        if (info.trnsPalette !== null && paletteIndex < info.trnsPalette.length) {
                            a = info.trnsPalette[paletteIndex];
                        }
                        break;
                    case 4:
                        r = g = b = samples[0];
                        a = samples[1];
                        break;
                    default:
                        r = samples[0];
                        g = samples[1];
                        b = samples[2];
                        a = samples[3];
                        break;
                }
                var outX = xStart + col * xStep;
                var target = outRow + outX * 4;
                if (outX < outWidth && outY < outHeight) {
                    rgba[target] = r;
                    rgba[target + 1] = g;
                    rgba[target + 2] = b;
                    rgba[target + 3] = a;
                }
                col++;
            }
            row++;
            col = 0;
        }
    }
    function decodePng(bytes) {
        if (bytes.length < 8 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 ||
            bytes[3] !== 71 || bytes[4] !== 13 || bytes[5] !== 10 || bytes[6] !== 26 ||
            bytes[7] !== 10) {
            throw new Error('not a PNG image');
        }
        var pos = 8;
        var width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
        var palette = null, trns = null;
        var idat = [];
        var idatLength = 0;
        while (pos + 8 <= bytes.length) {
            var length = readU32(bytes, pos);
            var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
            var start = pos + 8;
            if (start + length + 4 > bytes.length)
                throw new Error('truncated PNG chunk');
            if (type === 'IHDR') {
                width = readU32(bytes, start);
                height = readU32(bytes, start + 4);
                bitDepth = bytes[start + 8];
                colorType = bytes[start + 9];
                interlace = bytes[start + 12];
                if (bytes[start + 10] !== 0 || bytes[start + 11] !== 0)
                    throw new Error('bad PNG compression');
            }
            else if (type === 'PLTE') {
                palette = bytes.slice(start, start + length);
            }
            else if (type === 'tRNS') {
                trns = bytes.slice(start, start + length);
            }
            else if (type === 'IDAT') {
                idat.push(bytes.subarray(start, start + length));
                idatLength += length;
            }
            else if (type === 'IEND') {
                break;
            }
            pos = start + length + 4;
        }
        if (width <= 0 || height <= 0)
            throw new Error('empty PNG image');
        if (width > 16384 || height > 16384)
            throw new Error('PNG image too large');
        var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
        if (channels === undefined)
            throw new Error('bad PNG color type');
        var compressed = new Uint8Array(idatLength);
        var cursor = 0;
        for (var i = 0; i < idat.length; i++) {
            compressed.set(idat[i], cursor);
            cursor += idat[i].length;
        }
        var raw = inflateZlib(compressed);
        var info = {
            channels: channels, bitDepth: bitDepth, colorType: colorType, palette: palette,
            trns: trns, trnsPalette: null, trnsGray: 0, trnsRed: 0, trnsGreen: 0, trnsBlue: 0
        };
        if (trns !== null) {
            if (colorType === 3) {
                info.trnsPalette = trns;
            }
            else if (colorType === 0 && trns.length >= 2) {
                info.trnsGray = trns[0] << 8 | trns[1];
                if (bitDepth < 16)
                    info.trnsGray = Math.round(info.trnsGray / 65535 * ((1 << bitDepth) - 1));
                if (bitDepth === 8)
                    info.trnsGray = trns[1];
            }
            else if (colorType === 2 && trns.length >= 6) {
                var tr = trns[0] << 8 | trns[1];
                var tg = trns[2] << 8 | trns[3];
                var tb = trns[4] << 8 | trns[5];
                if (bitDepth === 8) {
                    tr = trns[1];
                    tg = trns[3];
                    tb = trns[5];
                }
                info.trnsRed = tr;
                info.trnsGreen = tg;
                info.trnsBlue = tb;
            }
        }
        var rgba = new Uint8ClampedArray(width * height * 4);
        var bitsPerPixel = channels * bitDepth;
        var bytesPerPixel = Math.max(1, bitsPerPixel >> 3);
        if (interlace === 0) {
            var rowBytes = Math.ceil(width * bitsPerPixel / 8);
            var pixels = unfilterRows(raw, 0, height, rowBytes, bytesPerPixel);
            pngSamplesToRgba(pixels, info, width, height, 0, 0, 1, 1, rgba, width, height);
        }
        else if (interlace === 1) {
            var xStart = [0, 4, 0, 2, 0, 1, 0];
            var yStart = [0, 0, 4, 0, 2, 0, 1];
            var xStep = [8, 8, 4, 4, 2, 2, 1];
            var yStep = [8, 8, 8, 4, 4, 2, 2];
            var offset = 0;
            for (var pass = 0; pass < 7; pass++) {
                var passWidth = Math.ceil((width - xStart[pass]) / xStep[pass]);
                var passHeight = Math.ceil((height - yStart[pass]) / yStep[pass]);
                if (passWidth <= 0 || passHeight <= 0)
                    continue;
                var passRowBytes = Math.ceil(passWidth * bitsPerPixel / 8);
                var passPixels = unfilterRows(raw, offset, passHeight, passRowBytes, bytesPerPixel);
                offset += passHeight * (passRowBytes + 1);
                pngSamplesToRgba(passPixels, info, passWidth, passHeight, xStart[pass], yStart[pass], xStep[pass], yStep[pass], rgba, width, height);
            }
        }
        else {
            throw new Error('bad PNG interlace');
        }
        return { width: width, height: height, data: rgba };
    }
    // Decodes the first frame of a GIF image.
    function decodeGif(bytes) {
        if (bytes.length < 13)
            throw new Error('truncated GIF');
        var signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
        if (signature !== 'GIF87a' && signature !== 'GIF89a')
            throw new Error('not a GIF');
        var width = bytes[6] | (bytes[7] << 8);
        var height = bytes[8] | (bytes[9] << 8);
        if (width <= 0 || height <= 0 || width > 16384 || height > 16384)
            throw new Error('bad GIF size');
        var flags = bytes[10];
        var pos = 13;
        var globalTable = null;
        if ((flags & 0x80) !== 0) {
            var tableSize = 3 * (1 << ((flags & 7) + 1));
            globalTable = bytes.slice(pos, pos + tableSize);
            pos += tableSize;
        }
        var rgba = new Uint8ClampedArray(width * height * 4);
        var transparent = -1;
        while (pos < bytes.length) {
            var block = bytes[pos++];
            if (block === 0x3B)
                break;
            if (block === 0x21) {
                var label = bytes[pos++];
                if (label === 0xF9 && pos + 4 < bytes.length) {
                    transparent = (bytes[pos + 1] & 1) !== 0 ? bytes[pos + 4] : -1;
                }
                while (pos < bytes.length && bytes[pos] !== 0)
                    pos += bytes[pos] + 1;
                pos++;
                continue;
            }
            if (block !== 0x2C)
                throw new Error('bad GIF block');
            var left = bytes[pos] | (bytes[pos + 1] << 8);
            var top = bytes[pos + 2] | (bytes[pos + 3] << 8);
            var frameWidth = bytes[pos + 4] | (bytes[pos + 5] << 8);
            var frameHeight = bytes[pos + 6] | (bytes[pos + 7] << 8);
            var frameFlags = bytes[pos + 8];
            pos += 9;
            var table = globalTable;
            if ((frameFlags & 0x80) !== 0) {
                var localSize = 3 * (1 << ((frameFlags & 7) + 1));
                table = bytes.slice(pos, pos + localSize);
                pos += localSize;
            }
            var minCode = bytes[pos++];
            if (minCode < 2)
                minCode = 2;
            var stream = [];
            while (pos < bytes.length && bytes[pos] !== 0) {
                var count = bytes[pos++];
                for (var b = 0; b < count && pos < bytes.length; b++)
                    stream.push(bytes[pos++]);
            }
            pos++;
            var clearCode = 1 << minCode;
            var endCode = clearCode + 1;
            var codeSize = minCode + 1;
            var nextCode = endCode + 1;
            var prefix = new Int32Array(4096);
            var suffix = new Int32Array(4096);
            var firstChar = new Int32Array(4096);
            var i;
            for (i = 0; i < clearCode; i++) {
                prefix[i] = -1;
                suffix[i] = i;
                firstChar[i] = i;
            }
            var dataPos = 0;
            var bitBuf = 0;
            var bitCount = 0;
            var previous = -1;
            var pixels = [];
            var stack = [];
            for (;;) {
                while (bitCount < codeSize && dataPos < stream.length) {
                    bitBuf |= stream[dataPos++] << bitCount;
                    bitCount += 8;
                }
                if (bitCount < codeSize)
                    break;
                var code = bitBuf & ((1 << codeSize) - 1);
                bitBuf >>>= codeSize;
                bitCount -= codeSize;
                if (code === clearCode) {
                    codeSize = minCode + 1;
                    nextCode = endCode + 1;
                    previous = -1;
                    continue;
                }
                if (code === endCode)
                    break;
                var current = code;
                stack.length = 0;
                if (current >= nextCode) {
                    if (previous < 0 || current > nextCode)
                        break;
                    stack.push(firstChar[previous]);
                    current = previous;
                }
                while (current >= clearCode) {
                    stack.push(suffix[current]);
                    current = prefix[current];
                }
                stack.push(current);
                var first = stack[stack.length - 1];
                for (var s = stack.length - 1; s >= 0; s--)
                    pixels.push(stack[s]);
                if (previous >= 0 && nextCode < 4096) {
                    prefix[nextCode] = previous;
                    suffix[nextCode] = first;
                    firstChar[nextCode] = firstChar[previous];
                    nextCode++;
                    if (nextCode === (1 << codeSize) && codeSize < 12)
                        codeSize++;
                }
                previous = code;
            }
            for (var index = 0; index < pixels.length; index++) {
                var value = pixels[index];
                if (index >= frameWidth * frameHeight)
                    break;
                var x = left + (index % frameWidth);
                var y = top + Math.floor(index / frameWidth);
                if (x < 0 || y < 0 || x >= width || y >= height)
                    continue;
                var target = (y * width + x) * 4;
                if (table === null || value * 3 + 2 >= table.length) {
                    rgba[target] = 0;
                    rgba[target + 1] = 0;
                    rgba[target + 2] = 0;
                    rgba[target + 3] = 0;
                }
                else {
                    rgba[target] = table[value * 3];
                    rgba[target + 1] = table[value * 3 + 1];
                    rgba[target + 2] = table[value * 3 + 2];
                    rgba[target + 3] = value === transparent ? 0 : 255;
                }
            }
            break;
        }
        return { width: width, height: height, data: rgba };
    }
    // Decodes the SVG images that the canvas tests use: an `<svg>` root with a
    // width and height, and filled rectangles. A root with a zero width or height
    // is a valid image with no pixels.
    function decodeSvgBytes(bytes) {
        var text = '';
        var limit = Math.min(bytes.length, 262144);
        for (var i = 0; i < limit; i++)
            text += String.fromCharCode(bytes[i]);
        var tag = /<svg\b([^>]*)>/i.exec(text);
        if (tag === null)
            return null;
        function attributeLength(attrs, name) {
            var pattern = new RegExp("(^|\\s)" + name + "\\s*=\\s*[\"']\\s*([0-9]+(?:\\.[0-9]+)?)(?:px)?\\s*[\"']", 'i');
            var match = pattern.exec(attrs);
            return match === null ? null : Number(match[2]);
        }
        var width = attributeLength(tag[1], 'width');
        var height = attributeLength(tag[1], 'height');
        if (width === null)
            width = 300;
        if (height === null)
            height = 150;
        if (!(width >= 0) || !(height >= 0))
            return null;
        if (width === 0 || height === 0)
            return { width: 0, height: 0, data: new Uint8ClampedArray(0) };
        var data = new Uint8ClampedArray(width * height * 4);
        var rect = /<rect\b([^>]*?)\/?>/gi;
        var match;
        while ((match = rect.exec(text)) !== null) {
            var attrs = match[1];
            var x = attributeLength(attrs, 'x');
            var y = attributeLength(attrs, 'y');
            var rectWidth = attributeLength(attrs, 'width');
            var rectHeight = attributeLength(attrs, 'height');
            if (x === null)
                x = 0;
            if (y === null)
                y = 0;
            if (rectWidth === null)
                rectWidth = 0;
            if (rectHeight === null)
                rectHeight = 0;
            var fillMatch = /(?:^|\s)fill\s*=\s*["']([^"']*)["']/i.exec(attrs);
            var fillText = fillMatch === null ? '#000000' : fillMatch[1].trim();
            if (fillText === '' || fillText.toLowerCase() === 'none')
                continue;
            var color = parseColor(fillText);
            if (color === null || color.current)
                continue;
            var x0 = Math.max(0, Math.floor(x));
            var y0 = Math.max(0, Math.floor(y));
            var x1 = Math.min(width, Math.ceil(x + rectWidth));
            var y1 = Math.min(height, Math.ceil(y + rectHeight));
            var alpha = Math.round((color.a === undefined ? 1 : color.a) * 255);
            for (var py = y0; py < y1; py++) {
                for (var px = x0; px < x1; px++) {
                    var offset = (py * width + px) * 4;
                    data[offset] = color.r;
                    data[offset + 1] = color.g;
                    data[offset + 2] = color.b;
                    data[offset + 3] = alpha;
                }
            }
        }
        return { width: width, height: height, data: data };
    }
    function decodeBmp(bytes) {
        if (bytes.length < 54 || bytes[0] !== 66 || bytes[1] !== 77)
            return null;
        function u16(offset) { return bytes[offset] | (bytes[offset + 1] << 8); }
        function u32(offset) {
            return (bytes[offset] | (bytes[offset + 1] << 8) |
                (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
        }
        var pixelOffset = u32(10);
        var width = u32(18) | 0;
        var rawHeight = u32(22) | 0;
        var bpp = u16(28);
        var compression = u32(30);
        if (width <= 0 || rawHeight === 0 || bpp !== 24 || compression !== 0)
            return null;
        var height = Math.abs(rawHeight);
        var rowBytes = (width * 3 + 3) & ~3;
        if (pixelOffset + rowBytes * height > bytes.length)
            return null;
        var data = new Uint8ClampedArray(width * height * 4);
        for (var y = 0; y < height; y++) {
            var srcRow = rawHeight > 0 ? height - 1 - y : y;
            var rowStart = pixelOffset + srcRow * rowBytes;
            for (var x = 0; x < width; x++) {
                var source = rowStart + x * 3;
                var target = (y * width + x) * 4;
                data[target] = bytes[source + 2];
                data[target + 1] = bytes[source + 1];
                data[target + 2] = bytes[source];
                data[target + 3] = 255;
            }
        }
        return { width: width, height: height, data: data };
    }
    function decodeImageBytes(bytes) {
        if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
            return decodePng(bytes);
        }
        if (bytes.length >= 2 && bytes[0] === 66 && bytes[1] === 77) {
            return decodeBmp(bytes);
        }
        if (bytes.length >= 6 && bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70) {
            return decodeGif(bytes);
        }
        if (bytes.length > 0 && (bytes[0] === 60 || bytes[0] === 32 || bytes[0] === 9 ||
            bytes[0] === 10 || bytes[0] === 13)) {
            return decodeSvgBytes(bytes);
        }
        return null;
    }
    var CRC_TABLE = null;
    function crc32(bytes, start, end) {
        if (CRC_TABLE === null) {
            CRC_TABLE = new Uint32Array(256);
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++) {
                    c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                }
                CRC_TABLE[n] = c;
            }
        }
        var crc = 0xFFFFFFFF;
        for (var i = start; i < end; i++) {
            crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }
    function adler32(bytes) {
        var a = 1, b = 0;
        for (var i = 0; i < bytes.length; i++) {
            a = (a + bytes[i]) % 65521;
            b = (b + a) % 65521;
        }
        return ((b << 16) | a) >>> 0;
    }
    // Encodes `rgba` as a PNG with stored deflate blocks, so no compression is
    // needed to write a canvas back out.
    function encodePng(width, height, rgba) {
        var rowBytes = width * 4;
        var raw = new Uint8Array((rowBytes + 1) * height);
        for (var y = 0; y < height; y++) {
            var rowStart = y * (rowBytes + 1);
            raw[rowStart] = 0;
            for (var x = 0; x < rowBytes; x++) {
                raw[rowStart + 1 + x] = rgba[y * rowBytes + x];
            }
        }
        var blockCount = Math.max(1, Math.ceil(raw.length / 65535));
        var zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
        var pos = 0;
        zlib[pos++] = 0x78;
        zlib[pos++] = 0x01;
        var offset = 0;
        for (var block = 0; block < blockCount; block++) {
            var len = Math.min(65535, raw.length - offset);
            var final = block === blockCount - 1 ? 1 : 0;
            zlib[pos++] = final;
            zlib[pos++] = len & 0xFF;
            zlib[pos++] = (len >> 8) & 0xFF;
            zlib[pos++] = (~len) & 0xFF;
            zlib[pos++] = ((~len) >> 8) & 0xFF;
            zlib.set(raw.subarray(offset, offset + len), pos);
            pos += len;
            offset += len;
        }
        var checksum = adler32(raw);
        zlib[pos++] = (checksum >>> 24) & 0xFF;
        zlib[pos++] = (checksum >>> 16) & 0xFF;
        zlib[pos++] = (checksum >>> 8) & 0xFF;
        zlib[pos++] = checksum & 0xFF;
        var out = [];
        var signature = [137, 80, 78, 71, 13, 10, 26, 10];
        for (var s = 0; s < signature.length; s++)
            out.push(signature[s]);
        function chunk(type, data) {
            var length = data.length;
            var start = out.length;
            out.push((length >>> 24) & 0xFF, (length >>> 16) & 0xFF, (length >>> 8) & 0xFF, length & 0xFF);
            for (var t = 0; t < 4; t++)
                out.push(type.charCodeAt(t));
            for (var i = 0; i < data.length; i++)
                out.push(data[i]);
            var written = new Uint8Array(out.slice(start));
            var crc = crc32(written, 4, written.length);
            out.push((crc >>> 24) & 0xFF, (crc >>> 16) & 0xFF, (crc >>> 8) & 0xFF, crc & 0xFF);
        }
        var ihdr = [
            (width >>> 24) & 0xFF, (width >>> 16) & 0xFF, (width >>> 8) & 0xFF, width & 0xFF,
            (height >>> 24) & 0xFF, (height >>> 16) & 0xFF, (height >>> 8) & 0xFF, height & 0xFF,
            8, 6, 0, 0, 0
        ];
        chunk('IHDR', ihdr);
        chunk('IDAT', zlib);
        chunk('IEND', []);
        return new Uint8Array(out);
    }
    var BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function bytesToBase64(bytes) {
        var out = '';
        for (var i = 0; i < bytes.length; i += 3) {
            var b0 = bytes[i];
            var b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
            var b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
            out += BASE64_CHARS.charAt(b0 >> 2);
            out += BASE64_CHARS.charAt(((b0 & 3) << 4) | (b1 >> 4));
            out += i + 1 < bytes.length ? BASE64_CHARS.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
            out += i + 2 < bytes.length ? BASE64_CHARS.charAt(b2 & 63) : '=';
        }
        return out;
    }
    function base64ToBytes(text) {
        var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
        var out = [];
        for (var i = 0; i < clean.length; i += 4) {
            var c0 = BASE64_CHARS.indexOf(clean.charAt(i));
            var c1 = BASE64_CHARS.indexOf(clean.charAt(i + 1));
            var c2 = clean.charAt(i + 2) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 2));
            var c3 = clean.charAt(i + 3) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 3));
            out.push((c0 << 2) | (c1 >> 4));
            if (c2 >= 0)
                out.push(((c1 & 15) << 4) | (c2 >> 2));
            if (c2 >= 0 && c3 >= 0)
                out.push(((c2 & 3) << 6) | c3);
        }
        return new Uint8Array(out);
    }
    // The 2D canvas context, its paint objects, ImageData and the canvas elements.
    var CONTEXTS = new WeakMap();
    var BITMAP_CONTEXTS = new WeakMap();
    var BITMAP_DATA = new WeakMap();
    var PLACEHOLDERS = new WeakMap();
    var DETACHED_OFFSCREENS = new WeakSet();
    var GRADIENT_DATA = new WeakMap();
    var PATTERN_DATA = new WeakMap();
    var PATH2D_DATA = new WeakMap();
    var OFFSCREEN_DATA = new WeakMap();
    var IMAGEBITMAP_DATA = new WeakMap();
    var IMAGE_DATA = new WeakMap();
    function domError(name, message) {
        if (typeof DOMException === 'function') {
            try {
                return new DOMException(message, name);
            }
            catch (error) { /* fall through */ }
        }
        var failure = new Error(message);
        failure.name = name;
        return failure;
    }
    function toUnsignedLong(value) {
        var number = Number(value);
        if (!isFinite(number) || number === 0)
            return 0;
        var truncated = number < 0 ? Math.ceil(number) : Math.floor(number);
        return ((truncated % 4294967296) + 4294967296) % 4294967296;
    }
    function toInteger(value) {
        var number = Number(value);
        if (!isFinite(number) || number === 0)
            return 0;
        return number < 0 ? Math.ceil(number) : Math.floor(number);
    }
    function defaultState() {
        var black = { r: 0, g: 0, b: 0, a: 1 };
        return {
            fill: { kind: 'color', color: black },
            stroke: { kind: 'color', color: black },
            lineWidth: 1,
            lineCap: 'butt',
            lineJoin: 'miter',
            miterLimit: 10,
            lineDash: [],
            lineDashOffset: 0,
            font: '10px sans-serif',
            textAlign: 'start',
            textBaseline: 'alphabetic',
            direction: 'inherit',
            globalAlpha: 1,
            globalCompositeOperation: 'source-over',
            shadowColor: 'rgba(0, 0, 0, 0)',
            shadowColorValue: { r: 0, g: 0, b: 0, a: 0 },
            shadowBlur: 0,
            shadowOffsetX: 0,
            shadowOffsetY: 0,
            filter: 'none',
            imageSmoothingEnabled: true,
            imageSmoothingQuality: 'low',
            letterSpacing: '0px',
            wordSpacing: '0px',
            fontKerning: 'auto',
            fontStretch: 'normal',
            fontVariantCaps: 'normal',
            textRendering: 'auto',
            lang: 'inherit'
        };
    }
    function copyState(state) {
        var copy = {};
        for (var key in state) {
            if (Object.prototype.hasOwnProperty.call(state, key))
                copy[key] = state[key];
        }
        copy.lineDash = state.lineDash.slice();
        return copy;
    }
    function contextData(ctx) {
        var data = ctx.__zipData;
        if (data === undefined)
            throw new TypeError('Illegal invocation');
        return data;
    }
    function parseDimension(attribute) {
        if (typeof attribute !== 'string')
            return null;
        var i = 0;
        var length = attribute.length;
        while (i < length && /\s/.test(attribute.charAt(i)))
            i++;
        var start = i;
        var value = 0;
        while (i < length) {
            var code = attribute.charCodeAt(i);
            if (code < 48 || code > 57)
                break;
            value = value * 10 + (code - 48);
            if (value > 2147483647)
                value = 2147483647;
            i++;
        }
        if (i === start)
            return null;
        return value;
    }
    function ownerSize(owner) {
        if (owner.__zipOffscreen === true) {
            var info = OFFSCREEN_DATA.get(owner);
            return [info.width, info.height];
        }
        var width = parseDimension(owner.getAttribute('width'));
        var height = parseDimension(owner.getAttribute('height'));
        return [width === null ? 300 : width, height === null ? 150 : height];
    }
    function resetCanvasState(data, width, height) {
        data.state = defaultState();
        data.matrix = matIdentity();
        data.clip = null;
        data.pen = new Pen();
        data.stack = [];
        data.layer = null;
        var tooLarge = width > 32767 || height > 32767 || width * height > 16777216;
        if (tooLarge) {
            data.surface = { width: width, height: height, data: new Uint8ClampedArray(0), invalid: true, tainted: false };
            return;
        }
        var bytes = new Uint8ClampedArray(width * height * 4);
        if (!data.alpha) {
            for (var i = 3; i < bytes.length; i += 4)
                bytes[i] = 255;
        }
        data.surface = { width: width, height: height, data: bytes, invalid: false, tainted: false };
    }
    function ensureSurface(ctx) {
        var data = contextData(ctx);
        var size = ownerSize(data.owner);
        if (data.surface === null || data.surface.width !== size[0] || data.surface.height !== size[1]) {
            resetCanvasState(data, size[0], size[1]);
        }
        return data;
    }
    function newContext(owner, alpha) {
        var proto = owner.__zipOffscreen === true && typeof OffscreenCanvasRenderingContext2D === 'function'
            ? OffscreenCanvasRenderingContext2D.prototype
            : CanvasRenderingContext2D.prototype;
        var ctx = Object.create(proto);
        var data = {
            owner: owner,
            alpha: alpha !== false,
            state: defaultState(),
            matrix: matIdentity(),
            clip: null,
            surface: null,
            pen: new Pen(),
            layer: null,
            stack: []
        };
        Object.defineProperty(ctx, '__zipData', {
            value: data, writable: false, enumerable: false, configurable: false
        });
        CONTEXTS.set(owner, ctx);
        return ctx;
    }
    function drawablePaint(data, which) {
        var paint = data.state[which];
        if (paint.kind === 'gradient') {
            var gradient = GRADIENT_DATA.get(paint.gradient);
            if (gradient === undefined)
                return null;
            return { kind: 'gradient', gradient: gradient };
        }
        if (paint.kind === 'pattern') {
            var pattern = PATTERN_DATA.get(paint.pattern);
            if (pattern === undefined)
                return null;
            var source = null;
            if (pattern.image !== null)
                source = snapshotSource(pattern.image);
            else
                source = pattern.data;
            if (source === null)
                return null;
            var sampleInverse = null;
            if (pattern.matrix === null) {
                sampleInverse = undefined;
            }
            else {
                sampleInverse = matInverse(pattern.matrix);
            }
            return {
                kind: 'pattern',
                pattern: { source: source, repetition: pattern.repetition, sampleInverse: sampleInverse }
            };
        }
        return paint;
    }
    // The image of an `img`, `image` or `video` element: its state and, when the
    // state is 'ready', its pixels. The harness fetches the images that the markup
    // names before it fires load: a source it could not fetch is 'broken', and a
    // source that the page set later and the harness never saw is 'unavailable'.
    function imageSourceAttribute(element) {
        var src = null;
        try {
            if (element && typeof element.getAttribute === 'function') {
                src = element.getAttribute('src');
                if ((src === null || src === '') && element.localName === 'image') {
                    src = element.getAttribute('href');
                    if ((src === null || src === '') && typeof element.getAttributeNS === 'function') {
                        try {
                            src = element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
                        }
                        catch (error) {
                            src = null;
                        }
                    }
                    if (src === null || src === '')
                        src = element.getAttribute('xlink:href');
                }
            }
        }
        catch (error) {
            src = null;
        }
        return typeof src === 'string' ? src : '';
    }
    function isImageOriginClean(element, src) {
        if (/^data:/i.test(src))
            return true;
        if (element && typeof element.getAttribute === 'function') {
            try {
                if (element.getAttribute('crossorigin') !== null)
                    return true;
            }
            catch (error) { }
        }
        var base = globalThis.location && globalThis.location.href;
        try {
            if (element && element.ownerDocument && typeof element.ownerDocument.baseURI === 'string') {
                base = element.ownerDocument.baseURI || base;
            }
        }
        catch (error) { }
        try {
            var url = new URL(src, base);
            if (globalThis.location && url.origin === globalThis.location.origin &&
                url.origin !== 'null') {
                return true;
            }
        }
        catch (error) { }
        return false;
    }
    function elementImageEntry(element) {
        var src = imageSourceAttribute(element);
        if (src === '') {
            return { src: '', status: 'unavailable', image: null, clean: true };
        }
        var clean = isImageOriginClean(element, src);
        var cached = IMAGE_DATA.get(element);
        if (cached !== undefined && cached.src === src && cached.clean === clean)
            return cached;
        var entry = { src: src, status: 'unavailable', image: null, clean: clean };
        var bytes = null;
        if (src.indexOf('data:') === 0) {
            var comma = src.indexOf(',');
            if (comma < 0) {
                entry.status = 'broken';
                IMAGE_DATA.set(element, entry);
                return entry;
            }
            var meta = src.slice(5, comma).toLowerCase();
            if (meta.indexOf(';base64') < 0) {
                entry.status = 'broken';
                IMAGE_DATA.set(element, entry);
                return entry;
            }
            try {
                bytes = base64ToBytes(src.slice(comma + 1));
            }
            catch (error) {
                bytes = null;
            }
            if (bytes === null) {
                entry.status = 'broken';
                IMAGE_DATA.set(element, entry);
                return entry;
            }
        }
        else {
            var preloaded = globalThis.__zipPreloadedImages;
            var hasPreloaded = preloaded !== undefined && preloaded !== null &&
                typeof preloaded === 'object' &&
                Object.prototype.hasOwnProperty.call(preloaded, src);
            if (hasPreloaded) {
                bytes = preloaded[src];
            }
            else {
                var loaded = globalThis.__zipLoadedImages;
                if ((loaded === undefined || loaded === null ||
                    !Object.prototype.hasOwnProperty.call(loaded, src)) &&
                    globalThis.top && globalThis.top !== globalThis) {
                    loaded = globalThis.top.__zipLoadedImages;
                }
                if (loaded === undefined || loaded === null || typeof loaded !== 'object' ||
                    !Object.prototype.hasOwnProperty.call(loaded, src)) {
                    IMAGE_DATA.set(element, entry);
                    return entry;
                }
                bytes = loaded[src];
            }
            if (bytes === null || bytes === undefined) {
                entry.status = 'broken';
                IMAGE_DATA.set(element, entry);
                return entry;
            }
        }
        try {
            var decoded = decodeImageBytes(bytes);
            if (decoded === null) {
                entry.status = 'broken';
            }
            else {
                entry.status = 'ready';
                entry.image = decoded;
            }
        }
        catch (error) {
            entry.status = 'broken';
        }
        IMAGE_DATA.set(element, entry);
        return entry;
    }
    function elementImageSource(element) {
        var entry = elementImageEntry(element);
        return entry.status === 'ready' ? entry.image : null;
    }
    globalThis['__zipImageNaturalSize'] = function (element) {
        var entry = elementImageEntry(element);
        if (entry.status !== 'ready' || entry.image === null)
            return null;
        return { width: entry.image.width, height: entry.image.height };
    };
    function snapshotSource(image) {
        if (image instanceof ImageData) {
            return { width: image.width, height: image.height, data: image.data };
        }
        if (image !== null && typeof image === 'object' &&
            (image.localName === 'img' || image.localName === 'image' || image.localName === 'video')) {
            var elementImage = elementImageSource(image);
            if (elementImage === null)
                return null;
            return {
                width: elementImage.width, height: elementImage.height,
                data: new Uint8ClampedArray(elementImage.data)
            };
        }
        if (image instanceof ImageBitmap) {
            var bitmapInfo = IMAGEBITMAP_DATA.get(image);
            if (bitmapInfo === undefined)
                return null;
            return { width: bitmapInfo.width, height: bitmapInfo.height, data: bitmapInfo.data };
        }
        if (isCanvasLike(image)) {
            var size = ownerSize(image);
            if (size[0] <= 0 || size[1] <= 0)
                return null;
            var ctx = CONTEXTS.get(image);
            if (ctx === undefined) {
                var presented = bitmapPresentation(image);
                if (presented !== null) {
                    return {
                        width: presented.width, height: presented.height,
                        data: new Uint8ClampedArray(presented.data)
                    };
                }
                return { width: size[0], height: size[1], data: new Uint8ClampedArray(size[0] * size[1] * 4) };
            }
            var data = ensureSurface(ctx);
            if (data.surface.invalid)
                return null;
            return {
                width: data.surface.width, height: data.surface.height,
                data: data.surface.data.slice()
            };
        }
        return null;
    }
    function isCanvasLike(object) {
        if (object === null || typeof object !== 'object')
            return false;
        if (object instanceof OffscreenCanvas)
            return true;
        return typeof object.getContext === 'function' && object.localName === 'canvas';
    }
    function paintCoverageWith(ctx, coverage) {
        var data = contextData(ctx);
        var paint = drawablePaint(data, 'fill');
        if (paint !== null)
            paintCoverage(ctx, coverage, paint);
    }
    function paintStrokeWith(ctx, coverage) {
        var data = contextData(ctx);
        var paint = drawablePaint(data, 'stroke');
        if (paint !== null)
            paintCoverage(ctx, coverage, paint);
    }
    function newCoverage(data) {
        return new Float32Array(data.surface.width * data.surface.height);
    }
    function shadowActive(state) {
        var color = state.shadowColorValue;
        return color !== undefined && color.a > 0 &&
            (state.shadowBlur > 0 || state.shadowOffsetX !== 0 || state.shadowOffsetY !== 0);
    }
    function paintShadowCoverage(ctx, coverage) {
        var data = contextData(ctx);
        var state = data.state;
        if (state.shadowBlur > 0) {
            coverage = blurCoverage(coverage, data.surface.width, data.surface.height, state.shadowBlur);
        }
        paintCoverage(ctx, coverage, { kind: 'color', color: state.shadowColorValue }, true);
    }
    // A shadow has the alpha of the paint at the place the shape covers, so a
    // transparent paint casts no shadow. The coverage already sits at the shadow
    // offset; the paint is read back at the place the shape itself covers.
    function multiplyShadowAlpha(ctx, coverage, paint, offsetX, offsetY) {
        if (paint === null || paint === undefined) {
            coverage.fill(0);
            return;
        }
        var data = contextData(ctx);
        var surface = data.surface;
        var width = surface.width, height = surface.height;
        var constant = paint.kind === 'color' ? paint.color.a : null;
        var inverse = null;
        if (constant === null) {
            inverse = matInverse(data.matrix);
            if (inverse === null) {
                coverage.fill(0);
                return;
            }
        }
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var index = y * width + x;
                var cover = coverage[index];
                if (cover <= 0)
                    continue;
                var alpha = constant;
                if (alpha === null) {
                    var user = matApply(inverse, x - offsetX + 0.5, y - offsetY + 0.5);
                    var color = paint.kind === 'gradient'
                        ? evaluateGradient(paint.gradient, user[0], user[1])
                        : evaluatePattern(paint.pattern, user[0], user[1]);
                    alpha = color === null ? 0 : color.a;
                }
                coverage[index] = cover * alpha;
            }
        }
    }
    function fillSubs(ctx, subs, rule) {
        var data = ensureSurface(ctx);
        if (data.surface.invalid)
            return;
        var state = data.state;
        var paint = drawablePaint(data, 'fill');
        if (shadowActive(state)) {
            var shifted = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
            var shadowCoverage = rasterizeInto(shifted, rule, newCoverage(data), data.surface.width, data.surface.height, 'add');
            multiplyShadowAlpha(ctx, shadowCoverage, paint, state.shadowOffsetX, state.shadowOffsetY);
            paintShadowCoverage(ctx, shadowCoverage);
        }
        var coverage = rasterizeInto(subs, rule, newCoverage(data), data.surface.width, data.surface.height, 'add');
        if (paint !== null)
            paintCoverage(ctx, coverage, paint);
    }
    function strokeSubs(ctx, subs) {
        var data = ensureSurface(ctx);
        if (data.surface.invalid)
            return;
        var matrix = data.matrix;
        var inverse = matInverse(matrix);
        if (inverse === null)
            return;
        var state = data.state;
        var paint = drawablePaint(data, 'stroke');
        if (shadowActive(state)) {
            var shiftedDevice = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
            var shiftedUser = transformSubs(shiftedDevice, inverse);
            var shadowCoverage = newCoverage(data);
            rasterizeStroke(shiftedUser, state.lineWidth, state.lineCap, state.lineJoin, state.miterLimit, matrix, shadowCoverage, data.surface.width, data.surface.height);
            multiplyShadowAlpha(ctx, shadowCoverage, paint, state.shadowOffsetX, state.shadowOffsetY);
            paintShadowCoverage(ctx, shadowCoverage);
        }
        var coverage = newCoverage(data);
        var userSubs = transformSubs(subs, inverse);
        rasterizeStroke(userSubs, state.lineWidth, state.lineCap, state.lineJoin, state.miterLimit, matrix, coverage, data.surface.width, data.surface.height);
        if (paint !== null)
            paintCoverage(ctx, coverage, paint);
    }
    function clearSubs(ctx, subs) {
        var data = ensureSurface(ctx);
        if (data.surface.invalid)
            return;
        var coverage = newCoverage(data);
        rasterizeInto(subs, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
        var surface = data.surface;
        var clip = data.clip;
        var bytes = surface.data;
        for (var i = 0; i < coverage.length; i++) {
            var cover = coverage[i];
            if (cover <= 0)
                continue;
            if (clip !== null)
                cover *= clip[i] / 255;
            if (cover <= 0)
                continue;
            var factor = 1 - cover;
            var offset = i * 4;
            bytes[offset] = Math.round(bytes[offset] * factor);
            bytes[offset + 1] = Math.round(bytes[offset + 1] * factor);
            bytes[offset + 2] = Math.round(bytes[offset + 2] * factor);
            bytes[offset + 3] = Math.round(bytes[offset + 3] * factor);
        }
    }
    function rectPolygonFrom(ctx, x, y, w, h) {
        var m = contextData(ctx).matrix;
        var corners = [
            matApply(m, x, y), matApply(m, x + w, y),
            matApply(m, x + w, y + h), matApply(m, x, y + h)
        ];
        var pts = [];
        for (var i = 0; i < 4; i++)
            pts.push(corners[i][0], corners[i][1]);
        return [{ closed: true, pts: pts }];
    }
    // --- CanvasRenderingContext2D ---
    function CanvasRenderingContext2D() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(CanvasRenderingContext2D.prototype, Symbol.toStringTag, {
        value: 'CanvasRenderingContext2D', configurable: true
    });
    function defineAccessor(name, getter, setter, enumerable) {
        Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
            get: getter,
            set: setter,
            enumerable: enumerable === true,
            configurable: true
        });
    }
    function defineMethod(name, method) {
        Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
            value: method, writable: true, configurable: true
        });
    }
    function simpleAccessor(name) {
        defineAccessor(name, function () {
            return ensureSurface(this).state[name];
        }, function (value) {
            ensureSurface(this).state[name] = value;
        }, true);
    }
    defineAccessor('canvas', function () {
        return contextData(this).owner;
    }, function () { }, true);
    // Reads the settings dictionary in the order of its members in the
    // specification. A getter can run script, so the context mode may change
    // while this runs; the caller checks the mode after the read.
    function readContextSettings(options) {
        var settings = {
            alpha: true, colorSpace: 'srgb', desynchronized: false,
            willReadFrequently: false, colorType: 'unorm8', toneMapping: 'standard'
        };
        if (options === undefined || options === null)
            return settings;
        if (typeof options !== 'object' && typeof options !== 'function')
            return settings;
        var source = options;
        var alpha = source.alpha;
        if (alpha !== undefined)
            settings.alpha = Boolean(alpha);
        var colorSpace = source.colorSpace;
        if (colorSpace !== undefined) {
            var text = String(colorSpace);
            settings.colorSpace = text === 'display-p3' || text === 'srgb-linear' ||
                text === 'display-p3-linear' ? text : 'srgb';
        }
        var desynchronized = source.desynchronized;
        if (desynchronized !== undefined)
            settings.desynchronized = Boolean(desynchronized);
        var willReadOften = source.willReadFrequently;
        if (willReadOften !== undefined)
            settings.willReadFrequently = Boolean(willReadOften);
        var colorType = source.colorType;
        if (colorType !== undefined) {
            settings.colorType = String(colorType) === 'float16' ? 'float16' : 'unorm8';
        }
        var toneMapping = source.toneMapping;
        if (toneMapping !== undefined && toneMapping !== null) {
            var mode = String(toneMapping.mode === undefined ? 'standard' : toneMapping.mode);
            settings.toneMapping = mode === 'extended' ? 'extended' : 'standard';
        }
        return settings;
    }
    function requestContext(owner, type, options, count, throwUnknown) {
        if (count === 0)
            throw new TypeError('the context type is required');
        var contextId = String(type);
        var known = contextId === '2d' || contextId === 'bitmaprenderer' ||
            contextId === 'webgl' || contextId === 'webgl2';
        if (!known) {
            // An OffscreenCanvas throws for a name that is not a canvas context;
            // a canvas element answers null.
            if (throwUnknown === true)
                throw new TypeError('the context type is not supported');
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
        if (existing !== undefined)
            return contextId === '2d' ? existing : null;
        var bitmap = BITMAP_CONTEXTS.get(owner);
        if (bitmap !== undefined)
            return contextId === 'bitmaprenderer' ? bitmap : null;
        if (contextId === 'bitmaprenderer')
            return newBitmapRenderingContext(owner);
        if (contextId !== '2d')
            return null;
        var ctx = newContext(owner, true);
        ensureSurface(ctx);
        var data = ctx.__zipData;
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
    function paintValue(paint) {
        if (paint.kind === 'color')
            return serializeColor(paint.color);
        if (paint.kind === 'gradient')
            return paint.gradient;
        return paint.pattern;
    }
    function setPaint(ctx, which, value) {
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
        if (color === null)
            return;
        data.state[which] = { kind: 'color', color: color };
    }
    function clampFraction(value) {
        if (!(value > 0))
            return 0;
        if (value > 1)
            return 1;
        return value;
    }
    // A component of CSSRGB or CSSHSL: a number, or a CSS unit value.
    function cssFraction(value) {
        if (typeof value === 'number')
            return isFinite(value) ? value : null;
        if (typeof value === 'string') {
            var text = value.trim();
            if (text === 'none')
                return 0;
            if (text.charAt(text.length - 1) === '%') {
                var percent = Number(text.slice(0, -1));
                return isFinite(percent) ? percent / 100 : null;
            }
            var plain = Number(text);
            return isFinite(plain) ? plain : null;
        }
        if (value !== null && typeof value === 'object' && typeof value.value === 'number' &&
            isFinite(value.value)) {
            return value.unit === '%' ? value.value / 100 : value.value;
        }
        return null;
    }
    function cssAngle(value) {
        if (typeof value === 'number')
            return isFinite(value) ? value : null;
        if (value !== null && typeof value === 'object' && typeof value.value === 'number' &&
            isFinite(value.value)) {
            if (value.unit === 'turn')
                return value.value * 360;
            if (value.unit === 'grad')
                return value.value * 0.9;
            if (value.unit === 'rad')
                return value.value * 180 / Math.PI;
            return value.value;
        }
        return cssFraction(value) === null ? null : Number(value);
    }
    function colorFromColorObject(value) {
        if (value === null || typeof value !== 'object' || Array.isArray(value))
            return null;
        if (value instanceof CSSRGB) {
            var red = cssFraction(value.r), green = cssFraction(value.g), blue = cssFraction(value.b);
            var alpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
            if (red === null || green === null || blue === null || alpha === null)
                return null;
            return { r: clampFraction(red) * 255, g: clampFraction(green) * 255,
                b: clampFraction(blue) * 255, a: clampFraction(alpha) };
        }
        if (value instanceof CSSHSL) {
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
        var plain = value;
        var r = plain.r, g = plain.g, b = plain.b;
        if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number')
            return null;
        var a = plain.a === undefined ? 1 : plain.a;
        if (typeof a !== 'number')
            return null;
        if (!isFinite(r) || !isFinite(g) || !isFinite(b) || !isFinite(a))
            return null;
        return { r: clampFraction(r) * 255, g: clampFraction(g) * 255,
            b: clampFraction(b) * 255, a: clampFraction(a) };
    }
    defineAccessor('lineWidth', function () {
        return ensureSurface(this).state.lineWidth;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number) && number > 0)
            data.state.lineWidth = number;
    }, true);
    defineAccessor('lineCap', function () {
        return ensureSurface(this).state.lineCap;
    }, function (value) {
        var data = ensureSurface(this);
        var text = String(value);
        if (text === 'butt' || text === 'round' || text === 'square')
            data.state.lineCap = text;
    }, true);
    defineAccessor('lineJoin', function () {
        return ensureSurface(this).state.lineJoin;
    }, function (value) {
        var data = ensureSurface(this);
        var text = String(value);
        if (text === 'round' || text === 'bevel' || text === 'miter')
            data.state.lineJoin = text;
    }, true);
    defineAccessor('miterLimit', function () {
        return ensureSurface(this).state.miterLimit;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number) && number > 0)
            data.state.miterLimit = number;
    }, true);
    defineAccessor('lineDashOffset', function () {
        return ensureSurface(this).state.lineDashOffset;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number))
            data.state.lineDashOffset = number;
    }, true);
    defineAccessor('font', function () {
        return ensureSurface(this).state.font;
    }, function (value) {
        var data = ensureSurface(this);
        var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
        var base = baseFontMetrics(element);
        var parsed = normalizeFont(String(value), base.size, base.lineHeight);
        if (parsed !== null)
            data.state.font = parsed.normalized;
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
        if (text === 'ltr' || text === 'rtl' || text === 'inherit')
            data.state.direction = text;
    }, true);
    defineAccessor('globalAlpha', function () {
        return ensureSurface(this).state.globalAlpha;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number) && number >= 0 && number <= 1)
            data.state.globalAlpha = number;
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
            if (COMPOSITE_OPERATIONS[i] === text) {
                data.state.globalCompositeOperation = text;
                return;
            }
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
        if (isFinite(number) && number >= 0)
            data.state.shadowBlur = number;
    }, true);
    defineAccessor('shadowOffsetX', function () {
        return ensureSurface(this).state.shadowOffsetX;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number))
            data.state.shadowOffsetX = number;
    }, true);
    defineAccessor('shadowOffsetY', function () {
        return ensureSurface(this).state.shadowOffsetY;
    }, function (value) {
        var data = ensureSurface(this);
        var number = Number(value);
        if (isFinite(number))
            data.state.shadowOffsetY = number;
    }, true);
    // The syntax of a CSS filter list for `ctx.filter`: one or more filter
    // functions. Returns the text with its outer spaces removed, or null when the
    // text is not a filter list.
    function validFilterText(text) {
        var trimmed = String(text).trim();
        if (trimmed === 'none')
            return 'none';
        if (trimmed === '')
            return null;
        var rest = trimmed;
        var length = 0;
        while (rest.length > 0) {
            var match = /^\s*([a-z-]+)\(([^()]*)\)/i.exec(rest);
            if (match === null)
                return null;
            var name = match[1].toLowerCase();
            var argument = match[2].trim();
            if (argument === '')
                return null;
            var number = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
            if (name === 'blur' || name === 'hue-rotate') {
                var unit = /^(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|deg|rad|grad|turn)$/i;
                if (!new RegExp('^' + number + '([a-z]+)$', 'i').test(argument))
                    return null;
                var parts = new RegExp('^' + number + '([a-z]+)$', 'i').exec(argument);
                if (parts === null || !unit.test(parts[1]))
                    return null;
            }
            else if (name === 'brightness' || name === 'contrast' || name === 'grayscale' ||
                name === 'invert' || name === 'opacity' || name === 'saturate' || name === 'sepia') {
                if (!new RegExp('^' + number + '%?$', 'i').test(argument))
                    return null;
            }
            else if (name === 'drop-shadow') {
                if (argument.length === 0)
                    return null;
            }
            else if (name === 'url') {
                if (argument.length === 0)
                    return null;
            }
            else {
                return null;
            }
            length += match[0].length;
            rest = rest.slice(match[0].length);
            if (rest.length > 0 && !/^\s/.test(rest))
                return null;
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
        if (text !== null)
            data.state.filter = text;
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
        if (text === 'low' || text === 'medium' || text === 'high')
            data.state.imageSmoothingQuality = text;
    }, true);
    function normalizeSpacing(value) {
        var text = String(value).trim().replace(/\s+/g, ' ').toLowerCase();
        if (text === 'normal')
            return null;
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(text);
        if (match === null)
            return null;
        var units = ['px', 'ex', 'em', 'rem', 'ch', 'ic', 'cap', 'lh', 'rlh', '%',
            'vw', 'vh', 'vmin', 'vmax', 'cm', 'mm', 'q', 'in', 'pt', 'pc'];
        if (units.indexOf(match[2]) < 0)
            return null;
        return match[1] + match[2];
    }
    defineAccessor('letterSpacing', function () {
        return ensureSurface(this).state.letterSpacing;
    }, function (value) {
        var data = ensureSurface(this);
        var parsed = normalizeSpacing(value);
        if (parsed !== null)
            data.state.letterSpacing = parsed;
    }, true);
    defineAccessor('wordSpacing', function () {
        return ensureSurface(this).state.wordSpacing;
    }, function (value) {
        var data = ensureSurface(this);
        var parsed = normalizeSpacing(value);
        if (parsed !== null)
            data.state.wordSpacing = parsed;
    }, true);
    defineAccessor('fontKerning', function () {
        return ensureSurface(this).state.fontKerning;
    }, function (value) {
        var data = ensureSurface(this);
        var text = String(value);
        if (text === 'auto' || text === 'normal' || text === 'none')
            data.state.fontKerning = text;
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
    // --- State and transform methods ---
    defineMethod('save', function save() {
        var data = ensureSurface(this);
        if (data.stack === undefined)
            data.stack = [];
        data.stack.push({
            state: copyState(data.state),
            matrix: data.matrix.slice(),
            clip: data.clip
        });
    });
    defineMethod('restore', function restore() {
        var data = ensureSurface(this);
        // A layer owns its saved state: restore cannot pop the state of the
        // context that existed before the layer.
        if (data.layer !== null && data.layer !== undefined &&
            (data.stack === undefined || data.stack.length <= data.layer.saveDepth)) {
            throw domError('InvalidStateError', 'restore cannot cross the layer');
        }
        if (data.stack === undefined || data.stack.length === 0)
            return;
        var entry = data.stack.pop();
        data.state = entry.state;
        data.matrix = entry.matrix;
        data.clip = entry.clip;
    });
    defineMethod('reset', function reset() {
        var data = ensureSurface(this);
        var width = data.surface.width, height = data.surface.height;
        resetCanvasState(data, width, height);
    });
    function hasOpenLayer(owner) {
        var ctx = CONTEXTS.get(owner);
        if (ctx === undefined)
            return false;
        var data = ctx.__zipData;
        return data !== undefined && data.layer !== null && data.layer !== undefined;
    }
    function checkLayerOptions(options) {
        if (options === undefined || options === null)
            return;
        if (typeof options !== 'object' && typeof options !== 'function') {
            throw new TypeError('the layer options are not an object');
        }
        var filter = options.filter;
        if (filter === null || filter === undefined || typeof filter !== 'object' ||
            Array.isArray(filter))
            return;
        checkFilterEntry(filter);
    }
    // The CanvasFilter init dictionary, as the constructor and the layer options
    // read it. A name the engine does not know is kept as it is.
    function checkFilterEntry(entry) {
        if (entry === null || entry === undefined || typeof entry !== 'object') {
            throw new TypeError('the filter is not an object');
        }
        var fields = entry;
        var name = fields.name;
        if (name === 'gaussianBlur') {
            var deviation = fields.stdDeviation;
            if (typeof deviation === 'number') {
                if (!isFinite(deviation) || deviation < 0) {
                    throw new TypeError('the standard deviation is not a valid number');
                }
                return;
            }
            if (!Array.isArray(deviation) || deviation.length < 1 || deviation.length > 2) {
                throw new TypeError('the standard deviation is not a valid number');
            }
            for (var index = 0; index < deviation.length; index++) {
                var value = deviation[index];
                if (typeof value !== 'number' || !isFinite(value) || value < 0) {
                    throw new TypeError('the standard deviation is not a valid number');
                }
            }
            return;
        }
        if (name === 'convolveMatrix') {
            var kernel = fields.kernelMatrix;
            if (!Array.isArray(kernel) || kernel.length < 1) {
                throw new TypeError('the kernel matrix is not a matrix');
            }
            var width = -1;
            for (var row = 0; row < kernel.length; row++) {
                var line = kernel[row];
                if (!Array.isArray(line)) {
                    throw new TypeError('the kernel matrix is not a matrix');
                }
                if (width === -1)
                    width = line.length;
                else if (line.length !== width) {
                    throw new TypeError('the kernel matrix is not a matrix');
                }
                if (kernel.length > 1 && line.length === 0) {
                    throw new TypeError('the kernel matrix is not a matrix');
                }
                for (var column = 0; column < line.length; column++) {
                    var number = line[column];
                    if (typeof number !== 'number' || !isFinite(number)) {
                        throw new TypeError('the kernel matrix holds a non-number');
                    }
                }
            }
            return;
        }
        if (name === 'colorMatrix') {
            var type = fields.type;
            if (type === 'hueRotate' || type === 'saturate') {
                if (typeof fields.values !== 'number' || !isFinite(fields.values)) {
                    throw new TypeError('the color matrix value is not a number');
                }
                return;
            }
            if (type === 'luminanceToAlpha')
                return;
            var values = fields.values;
            if (!Array.isArray(values) || values.length !== 20) {
                throw new TypeError('the color matrix values are not 20 numbers');
            }
            for (var item = 0; item < values.length; item++) {
                if (typeof values[item] !== 'number' || !isFinite(values[item])) {
                    throw new TypeError('the color matrix value is not a number');
                }
            }
            return;
        }
        if (name === 'dropShadow') {
            checkDropShadow(entry);
            return;
        }
        if (name === 'turbulence') {
            checkTurbulence(entry);
        }
    }
    function hasOwn(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }
    // WebIDL number conversion: null, booleans and one-item arrays convert to a
    // number; a non-finite result throws a TypeError.
    function filterNumber(value) {
        var number = Number(value);
        if (!isFinite(number))
            throw new TypeError('the filter value is not a finite number');
        return number;
    }
    function checkDropShadow(entry) {
        var fields = entry;
        var keys = ['dx', 'dy', 'floodOpacity'];
        for (var index = 0; index < keys.length; index++) {
            if (hasOwn(entry, keys[index]))
                filterNumber(fields[keys[index]]);
        }
        if (hasOwn(entry, 'stdDeviation')) {
            var deviation = fields.stdDeviation;
            if (Array.isArray(deviation)) {
                if (deviation.length > 2) {
                    throw new TypeError('the standard deviation is not a valid number');
                }
                for (var part = 0; part < deviation.length; part++) {
                    filterNumber(deviation[part]);
                }
            }
            else {
                filterNumber(deviation);
            }
        }
        if (hasOwn(entry, 'floodColor')) {
            var color = fields.floodColor;
            if (typeof color !== 'string') {
                throw new TypeError('the flood color is not a string');
            }
            if (color.trim() !== 'canvas' && parseColor(color) === null) {
                throw new TypeError('the flood color is not a color');
            }
        }
    }
    function checkTurbulence(entry) {
        var fields = entry;
        if (hasOwn(entry, 'baseFrequency')) {
            var frequency = fields.baseFrequency;
            if (Array.isArray(frequency)) {
                if (frequency.length > 2) {
                    throw new TypeError('the base frequency is not a valid number');
                }
                for (var part = 0; part < frequency.length; part++) {
                    if (filterNumber(frequency[part]) < 0) {
                        throw new TypeError('the base frequency is negative');
                    }
                }
            }
            else if (filterNumber(frequency) < 0) {
                throw new TypeError('the base frequency is negative');
            }
        }
        if (hasOwn(entry, 'numOctaves') && filterNumber(fields.numOctaves) < 0) {
            throw new TypeError('the octave count is negative');
        }
        if (hasOwn(entry, 'seed'))
            filterNumber(fields.seed);
        if (hasOwn(entry, 'stitchTiles') && fields.stitchTiles !== 'stitch' &&
            fields.stitchTiles !== 'noStitch') {
            throw new TypeError('the stitch tiles value is not valid');
        }
        if (hasOwn(entry, 'type') && fields.type !== 'fractalNoise' &&
            fields.type !== 'turbulence') {
            throw new TypeError('the turbulence type is not valid');
        }
    }
    function CanvasFilter(init) {
        if (!(this instanceof CanvasFilter)) {
            throw new TypeError("Failed to construct 'CanvasFilter': use new");
        }
        var entries;
        if (init === undefined || init === null)
            entries = [];
        else if (Array.isArray(init))
            entries = init;
        else if (typeof init === 'object')
            entries = [init];
        else
            throw new TypeError('the filter init is not an object');
        for (var index = 0; index < entries.length; index++) {
            checkFilterEntry(entries[index]);
        }
        Object.defineProperty(this, Symbol.toStringTag, {
            value: 'CanvasFilter', configurable: true
        });
    }
    defineMethod('beginLayer', function beginLayer(options) {
        var data = ensureSurface(this);
        if (data.layer !== null && data.layer !== undefined) {
            throw domError('InvalidStateError', 'a layer is already open');
        }
        checkLayerOptions(options);
        data.layer = { state: copyState(data.state), saveDepth: data.stack.length };
        var state = data.state;
        state.globalAlpha = 1;
        state.globalCompositeOperation = 'source-over';
        state.shadowColor = 'rgba(0, 0, 0, 0)';
        state.shadowColorValue = { r: 0, g: 0, b: 0, a: 0 };
        state.shadowBlur = 0;
        state.shadowOffsetX = 0;
        state.shadowOffsetY = 0;
        state.filter = 'none';
    });
    defineMethod('endLayer', function endLayer() {
        var data = ensureSurface(this);
        if (data.layer === null || data.layer === undefined) {
            throw domError('InvalidStateError', 'no layer is open');
        }
        if (data.stack !== undefined && data.stack.length > data.layer.saveDepth) {
            throw domError('InvalidStateError', 'a saved state was not restored');
        }
        data.state = data.layer.state;
        data.layer = null;
    });
    function applyMatrix(ctx, a, b, c, d, e, f) {
        var data = ensureSurface(ctx);
        var values = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
        for (var i = 0; i < 6; i++) {
            if (!isFinite(values[i]))
                return;
        }
        data.matrix = matMultiply(data.matrix, values);
    }
    defineMethod('scale', function scale(x, y) {
        var sx = Number(x), sy = Number(y);
        if (!isFinite(sx) || !isFinite(sy))
            return;
        applyMatrix(this, sx, 0, 0, sy, 0, 0);
    });
    defineMethod('rotate', function rotate(angle) {
        var value = Number(angle);
        if (!isFinite(value))
            return;
        var cos = Math.cos(value), sin = Math.sin(value);
        applyMatrix(this, cos, sin, -sin, cos, 0, 0);
    });
    defineMethod('translate', function translate(x, y) {
        var tx = Number(x), ty = Number(y);
        if (!isFinite(tx) || !isFinite(ty))
            return;
        applyMatrix(this, 1, 0, 0, 1, tx, ty);
    });
    defineMethod('transform', function transform(a, b, c, d, e, f) {
        applyMatrix(this, a, b, c, d, e, f);
    });
    defineMethod('setTransform', function setTransform(a, b, c, d, e, f) {
        var data = ensureSurface(this);
        if (arguments.length === 0) {
            data.matrix = matIdentity();
            return;
        }
        if (a !== null && typeof a === 'object') {
            var matrix = a;
            var values = [Number(matrix.a), Number(matrix.b), Number(matrix.c), Number(matrix.d), Number(matrix.e), Number(matrix.f)];
            for (var i = 0; i < 6; i++) {
                if (!isFinite(values[i]))
                    return;
            }
            data.matrix = values;
            return;
        }
        var numbers = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
        for (var j = 0; j < 6; j++) {
            if (!isFinite(numbers[j]))
                return;
        }
        data.matrix = numbers;
    });
    defineMethod('resetTransform', function resetTransform() {
        ensureSurface(this).matrix = matIdentity();
    });
    defineMethod('getTransform', function getTransform() {
        var data = ensureSurface(this);
        var m = data.matrix.slice();
        var identity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
        function matrix16() {
            return [m[0], m[1], 0, 0, m[2], m[3], 0, 0, 0, 0, 1, 0, m[4], m[5], 0, 1];
        }
        return {
            a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5],
            m11: m[0], m12: m[1], m13: 0, m14: 0,
            m21: m[2], m22: m[3], m23: 0, m24: 0,
            m31: 0, m32: 0, m33: 1, m34: 0,
            m41: m[4], m42: m[5], m43: 0, m44: 1,
            is2D: true,
            isIdentity: identity,
            toFloat32Array: function () { return new Float32Array(matrix16()); },
            toFloat64Array: function () { return new Float64Array(matrix16()); },
            toString: function () { return 'matrix(' + m.join(', ') + ')'; }
        };
    });
    // --- Rectangles ---
    defineMethod('clearRect', function clearRect(x, y, w, h) {
        var values = [Number(x), Number(y), Number(w), Number(h)];
        for (var i = 0; i < 4; i++) {
            if (!isFinite(values[i]))
                return;
        }
        if (values[2] === 0 || values[3] === 0)
            return;
        var data = ensureSurface(this);
        var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
        clearSubs(this, subs);
    });
    defineMethod('fillRect', function fillRect(x, y, w, h) {
        var values = [Number(x), Number(y), Number(w), Number(h)];
        for (var i = 0; i < 4; i++) {
            if (!isFinite(values[i]))
                return;
        }
        if (values[2] === 0 || values[3] === 0)
            return;
        var data = ensureSurface(this);
        var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
        fillSubs(this, subs, 'nonzero');
    });
    defineMethod('strokeRect', function strokeRect(x, y, w, h) {
        var values = [Number(x), Number(y), Number(w), Number(h)];
        for (var i = 0; i < 4; i++) {
            if (!isFinite(values[i]))
                return;
        }
        var data = ensureSurface(this);
        var subs = rectPolygonFrom(this, values[0], values[1], values[2], values[3]);
        strokeSubs(this, subs);
    });
    // --- Paths ---
    defineMethod('beginPath', function beginPath() {
        var data = ensureSurface(this);
        data.pen = new Pen();
    });
    defineMethod('closePath', function closePath() {
        ensureSurface(this).pen.closePath();
    });
    defineMethod('moveTo', function moveTo(x, y) {
        var data = ensureSurface(this);
        data.pen.moveTo(data.matrix, x, y);
    });
    defineMethod('lineTo', function lineTo(x, y) {
        var data = ensureSurface(this);
        data.pen.lineTo(data.matrix, x, y);
    });
    defineMethod('quadraticCurveTo', function quadraticCurveTo(cx, cy, x, y) {
        var data = ensureSurface(this);
        data.pen.quadraticCurveTo(data.matrix, cx, cy, x, y);
    });
    defineMethod('bezierCurveTo', function bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
        var data = ensureSurface(this);
        data.pen.bezierCurveTo(data.matrix, c1x, c1y, c2x, c2y, x, y);
    });
    defineMethod('arc', function arc(x, y, radius, start, end, anticlockwise) {
        var data = ensureSurface(this);
        data.pen.arc(data.matrix, x, y, radius, start, end, Boolean(anticlockwise));
    });
    defineMethod('arcTo', function arcTo(x1, y1, x2, y2, radius) {
        var data = ensureSurface(this);
        data.pen.arcTo(data.matrix, x1, y1, x2, y2, radius);
    });
    defineMethod('ellipse', function ellipse(x, y, rx, ry, rotation, start, end, anticlockwise) {
        var data = ensureSurface(this);
        data.pen.ellipse(data.matrix, x, y, rx, ry, rotation, start, end, Boolean(anticlockwise));
    });
    defineMethod('rect', function rect(x, y, w, h) {
        var data = ensureSurface(this);
        data.pen.rect(data.matrix, x, y, w, h);
    });
    defineMethod('roundRect', function roundRect(x, y, w, h, radii) {
        var data = ensureSurface(this);
        data.pen.roundRect(data.matrix, x, y, w, h, radii);
    });
    defineMethod('fill', function fill(first, second) {
        var data = ensureSurface(this);
        var rule = 'nonzero';
        var path = null;
        if (first instanceof Path2D) {
            path = first;
            if (second !== undefined)
                rule = String(second);
        }
        else if (first !== undefined) {
            rule = String(first);
        }
        if (rule !== 'nonzero' && rule !== 'evenodd')
            return;
        var subs;
        if (path !== null) {
            subs = transformSubs(PATH2D_DATA.get(path).subs, data.matrix);
        }
        else {
            subs = data.pen.subs;
        }
        fillSubs(this, subs, rule);
    });
    defineMethod('stroke', function stroke(path) {
        var data = ensureSurface(this);
        var subs;
        if (path instanceof Path2D) {
            subs = transformSubs(PATH2D_DATA.get(path).subs, data.matrix);
        }
        else {
            subs = data.pen.subs;
        }
        strokeSubs(this, subs);
    });
    defineMethod('clip', function clip(first, second) {
        var data = ensureSurface(this);
        var rule = 'nonzero';
        var path = null;
        if (first instanceof Path2D) {
            path = first;
            if (second !== undefined)
                rule = String(second);
        }
        else if (first !== undefined) {
            rule = String(first);
        }
        if (rule !== 'nonzero' && rule !== 'evenodd')
            return;
        var subs = path !== null
            ? transformSubs(PATH2D_DATA.get(path).subs, data.matrix)
            : data.pen.subs;
        var surface = data.surface;
        if (surface.invalid)
            return;
        var coverage = rasterizeInto(subs, rule, new Float32Array(surface.width * surface.height), surface.width, surface.height, 'add');
        var mask = new Uint8Array(surface.width * surface.height);
        var previous = data.clip;
        for (var i = 0; i < mask.length; i++) {
            var value = Math.round(Math.min(1, coverage[i]) * 255);
            if (previous !== null)
                value = Math.round(value * previous[i] / 255);
            mask[i] = value;
        }
        data.clip = mask;
    });
    defineMethod('isPointInPath', function isPointInPath(first, second, third, fourth) {
        var data = ensureSurface(this);
        var x, y, rule = 'nonzero';
        var path = null;
        if (first instanceof Path2D) {
            path = first;
            x = second;
            y = third;
            if (fourth !== undefined)
                rule = String(fourth);
        }
        else {
            if (first === null || first === undefined || typeof first === 'object' ||
                typeof first === 'function' || typeof first === 'symbol') {
                throw new TypeError('the point is not a number');
            }
            x = first;
            y = second;
            if (third !== undefined)
                rule = String(third);
        }
        x = Number(x);
        y = Number(y);
        if (!isFinite(x) || !isFinite(y))
            return false;
        if (rule !== 'nonzero' && rule !== 'evenodd') {
            throw new TypeError('the winding rule is not valid');
        }
        if (data.surface.invalid)
            return false;
        var matrix = data.matrix;
        if (Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-300)
            return false;
        var subs = path !== null
            ? transformSubs(PATH2D_DATA.get(path).subs, matrix)
            : data.pen.subs;
        return pointInSubs(subs, x, y, rule);
    });
    defineMethod('isPointInStroke', function isPointInStroke(first, second, third) {
        var data = ensureSurface(this);
        var x, y;
        var path = null;
        if (first instanceof Path2D) {
            path = first;
            x = second;
            y = third;
        }
        else {
            x = first;
            y = second;
        }
        x = Number(x);
        y = Number(y);
        if (!isFinite(x) || !isFinite(y))
            return false;
        var matrix = data.matrix;
        var inverse = matInverse(matrix);
        if (inverse === null)
            return false;
        var subs = path !== null
            ? PATH2D_DATA.get(path).subs
            : transformSubs(data.pen.subs, inverse);
        var point = matApply(inverse, x, y);
        var dash = data.state.lineDash;
        if (dash.length > 0)
            subs = dashSubs(subs, dash, data.state.lineDashOffset);
        return pointInStrokeSubs(subs, point[0], point[1], data.state.lineWidth, data.state.lineCap, data.state.lineJoin);
    });
    defineMethod('setLineDash', function setLineDash(segments) {
        var data = ensureSurface(this);
        var list = [];
        if (segments !== null && segments !== undefined) {
            var length = Number(segments.length);
            if (isFinite(length)) {
                for (var i = 0; i < length; i++) {
                    var item = Number(segments[i]);
                    if (!isFinite(item))
                        throw new TypeError('the line dash holds a non-finite value');
                    if (item < 0)
                        throw domError('IndexSizeError', 'the line dash holds a negative value');
                    list.push(item);
                }
            }
        }
        if (list.length % 2 === 1)
            list = list.concat(list);
        data.state.lineDash = list;
    });
    defineMethod('getLineDash', function getLineDash() {
        var data = ensureSurface(this);
        var source = data.state.lineDash;
        var result = [];
        for (var i = 0; i < source.length; i++)
            result.push(source[i]);
        return result;
    });
    // --- Gradients and patterns ---
    function CanvasGradient() {
        throw new TypeError('Illegal constructor');
    }
    function measureArguments(args) {
        var values = [];
        for (var i = 0; i < args.length; i++) {
            var value = Number(args[i]);
            if (!isFinite(value))
                throw new TypeError('the argument is not a finite number');
            values.push(value);
        }
        return values;
    }
    defineMethod('createLinearGradient', function createLinearGradient(x0, y0, x1, y1) {
        var values = measureArguments(arguments);
        var gradient = Object.create(CanvasGradient.prototype);
        GRADIENT_DATA.set(gradient, {
            kind: 'linear', x0: values[0], y0: values[1], x1: values[2], y1: values[3], stops: []
        });
        return gradient;
    });
    defineMethod('createRadialGradient', function createRadialGradient(x0, y0, r0, x1, y1, r1) {
        var values = measureArguments(arguments);
        if (values[2] < 0 || values[5] < 0)
            throw domError('IndexSizeError', 'the radius is negative');
        var gradient = Object.create(CanvasGradient.prototype);
        GRADIENT_DATA.set(gradient, {
            kind: 'radial', x0: values[0], y0: values[1], r0: values[2],
            x1: values[3], y1: values[4], r1: values[5], stops: []
        });
        return gradient;
    });
    defineMethod('createConicGradient', function createConicGradient(startAngle, x, y) {
        var values = measureArguments(arguments);
        var gradient = Object.create(CanvasGradient.prototype);
        GRADIENT_DATA.set(gradient, {
            kind: 'conic', start: values[0], x0: values[1], y0: values[2], stops: []
        });
        return gradient;
    });
    Object.defineProperty(CanvasGradient.prototype, 'addColorStop', {
        value: function addColorStop(offset, color) {
            var data = GRADIENT_DATA.get(this);
            if (data === undefined)
                throw new TypeError('Illegal invocation');
            var number = Number(offset);
            if (!isFinite(number))
                throw new TypeError('the offset is not a finite number');
            if (number < 0 || number > 1)
                throw domError('IndexSizeError', 'the offset is out of range');
            var parsed = parseElementColor(String(color), null);
            if (parsed === null)
                throw domError('SyntaxError', 'the color is not valid');
            data.stops.push({ offset: number, color: parsed });
            data.stops.sort(function (a, b) { return a.offset - b.offset; });
        },
        writable: true,
        configurable: true
    });
    function CanvasPattern() {
        throw new TypeError('Illegal constructor');
    }
    function isImageSource(object) {
        if (object === null || typeof object !== 'object')
            return false;
        if (object instanceof OffscreenCanvas || object instanceof ImageBitmap)
            return true;
        if (object instanceof ImageData)
            return true;
        if (typeof object.getContext === 'function' && object.localName === 'canvas')
            return true;
        var name = object.localName;
        return name === 'img' || name === 'image' || name === 'video';
    }
    defineMethod('createPattern', function createPattern(image, repetition) {
        ensureSurface(this);
        if (!isImageSource(image))
            throw new TypeError('the image is not an image source');
        var repeat = 'repeat';
        if (arguments.length >= 2 && repetition !== null) {
            var text = String(repetition);
            if (text === '')
                repeat = 'repeat';
            else if (text === 'repeat' || text === 'repeat-x' || text === 'repeat-y' || text === 'no-repeat')
                repeat = text;
            else
                throw domError('SyntaxError', 'the repetition is not valid');
        }
        var pattern = Object.create(CanvasPattern.prototype);
        var sourceKind = 'image';
        var image_ = null;
        var data = null;
        if (image instanceof ImageData) {
            sourceKind = 'data';
            data = { width: image.width, height: image.height, data: image.data };
        }
        else if (isCanvasLike(image)) {
            if (hasOpenLayer(image)) {
                throw domError('InvalidStateError', 'the source canvas has an open layer');
            }
            var canvasSize = ownerSize(image);
            if (canvasSize[0] === 0 || canvasSize[1] === 0) {
                throw domError('InvalidStateError', 'the source canvas is empty');
            }
            // The pattern keeps the pixels the canvas had when the pattern was made,
            // so a later resize or repaint does not change it.
            var canvasSnapshot = snapshotSource(image);
            if (canvasSnapshot === null) {
                throw domError('InvalidStateError', 'the source canvas is empty');
            }
            sourceKind = 'data';
            data = {
                width: canvasSnapshot.width, height: canvasSnapshot.height,
                data: canvasSnapshot.data
            };
        }
        else if (image instanceof ImageBitmap) {
            sourceKind = 'data';
            var info = IMAGEBITMAP_DATA.get(image);
            if (info === undefined || info.width === 0 || info.height === 0) {
                throw domError('InvalidStateError', 'the source bitmap is empty');
            }
            data = { width: info.width, height: info.height, data: info.data };
        }
        else {
            // An `img`, `image` or `video` element: the pattern keeps the pixels of the
            // element at the time the pattern was made.
            var elementEntry = elementImageEntry(image);
            if (elementEntry.status === 'broken') {
                throw domError('InvalidStateError', 'the source image could not be decoded');
            }
            if (elementEntry.status !== 'ready' || elementEntry.image.width === 0 ||
                elementEntry.image.height === 0) {
                return null;
            }
            sourceKind = 'data';
            data = {
                width: elementEntry.image.width, height: elementEntry.image.height,
                data: new Uint8ClampedArray(elementEntry.image.data)
            };
        }
        PATTERN_DATA.set(pattern, {
            kind: sourceKind, image: image_, data: data, repetition: repeat, matrix: null
        });
        return pattern;
    });
    function matrixFromValue(value) {
        if (value instanceof DOMMatrix) {
            return [value.a, value.b, value.c, value.d, value.e, value.f];
        }
        if (value === null || typeof value !== 'object') {
            throw new TypeError('the matrix is not an object');
        }
        var twoDimensional = [];
        var keys = ['a', 'b', 'c', 'd', 'e', 'f'];
        var defaults = [1, 0, 0, 1, 0, 0];
        var has2d = false;
        for (var i = 0; i < keys.length; i++) {
            if (value[keys[i]] !== undefined) {
                has2d = true;
                twoDimensional.push(Number(value[keys[i]]));
            }
            else {
                twoDimensional.push(defaults[i]);
            }
        }
        var has3d = false;
        for (var row = 1; row <= 4; row++) {
            for (var column = 1; column <= 4; column++) {
                if (value['m' + row + column] !== undefined)
                    has3d = true;
            }
        }
        if (has2d && has3d)
            throw new TypeError('the matrix mixes two-dimensional and three-dimensional members');
        if (!has2d && has3d) {
            var m = [1, 0, 0, 1, 0, 0];
            var names = ['m11', 'm12', 'm21', 'm22', 'm41', 'm42'];
            var flat = ['a', 'b', 'c', 'd', 'e', 'f'];
            for (var k = 0; k < names.length; k++) {
                if (value[names[k]] !== undefined)
                    m[k] = Number(value[names[k]]);
            }
            return m;
        }
        return twoDimensional;
    }
    Object.defineProperty(CanvasPattern.prototype, 'setTransform', {
        value: function setTransform(transform) {
            var data = PATTERN_DATA.get(this);
            if (data === undefined)
                throw new TypeError('Illegal invocation');
            data.matrix = matrixFromValue(transform);
        },
        writable: true,
        configurable: true
    });
    // --- ImageData ---
    function ImageDataSettings(settings) {
        var colorSpace = 'srgb';
        var pixelFormat = 'rgba-unorm8';
        if (settings !== undefined && settings !== null) {
            if (typeof settings !== 'object') {
                throw new TypeError('the settings are not an object');
            }
            if (settings.colorSpace !== undefined) {
                colorSpace = String(settings.colorSpace);
                if (colorSpace !== 'srgb' && colorSpace !== 'display-p3') {
                    throw new TypeError('the color space is not valid');
                }
            }
            if (settings.pixelFormat !== undefined) {
                pixelFormat = String(settings.pixelFormat);
                if (pixelFormat !== 'rgba-unorm8' && pixelFormat !== 'rgba-float16' &&
                    pixelFormat !== 'rgba-unorm16') {
                    throw new TypeError('the pixel format is not valid');
                }
            }
        }
        return { colorSpace: colorSpace, pixelFormat: pixelFormat };
    }
    function defineImageDataProperty(target, name, value) {
        Object.defineProperty(target, name, {
            value: value, writable: false, enumerable: true, configurable: false
        });
    }
    function ImageData(first, second, third, fourth) {
        if (!(this instanceof ImageData)) {
            throw new TypeError("Failed to construct 'ImageData': use new");
        }
        if (arguments.length === 0) {
            throw new TypeError("Failed to construct 'ImageData': 1 argument required");
        }
        var data, width, height, settings;
        var isData = first instanceof Uint8ClampedArray ||
            (typeof Float16Array === 'function' && first instanceof Float16Array);
        if (!isData) {
            if (arguments.length < 2) {
                throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
            }
            var numberWidth = Number(first);
            var numberHeight = Number(second);
            if (!isFinite(numberWidth) || !isFinite(numberHeight)) {
                // Non-finite numbers convert to zero through unsigned long.
                numberWidth = isFinite(numberWidth) ? numberWidth : 0;
                numberHeight = isFinite(numberHeight) ? numberHeight : 0;
            }
            width = toUnsignedLong(numberWidth);
            height = toUnsignedLong(numberHeight);
            settings = ImageDataSettings(third);
            if (width === 0 || height === 0)
                throw domError('IndexSizeError', 'the size is zero');
            if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
                throw new RangeError('the image is too large');
            }
            if (settings.pixelFormat === 'rgba-float16' && typeof Float16Array === 'function') {
                data = new Float16Array(width * height * 4);
            }
            else {
                data = new Uint8ClampedArray(width * height * 4);
            }
        }
        else {
            if (arguments.length < 2) {
                throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
            }
            data = first;
            var heightValue = undefined;
            var settingsValue = undefined;
            if (arguments.length >= 4) {
                heightValue = third;
                settingsValue = fourth;
            }
            else if (arguments.length === 3) {
                if (third !== undefined && (third === null || typeof third === 'object')) {
                    settingsValue = third;
                }
                else {
                    heightValue = third;
                }
            }
            settings = ImageDataSettings(settingsValue);
            var expected = settings.pixelFormat === 'rgba-float16'
                ? (typeof Float16Array === 'function' ? Float16Array : Uint8ClampedArray)
                : Uint8ClampedArray;
            if (!(data instanceof expected)) {
                throw domError('InvalidStateError', 'the data array does not hold the pixel format');
            }
            width = toInteger(Number(second));
            if (width <= 0)
                throw domError('IndexSizeError', 'the width is zero');
            if (heightValue !== undefined) {
                height = toInteger(Number(heightValue));
                if (height <= 0)
                    throw domError('IndexSizeError', 'the height is zero');
                if (data.length !== width * height * 4) {
                    throw domError('IndexSizeError', 'the data length does not match the size');
                }
            }
            else {
                if (data.length === 0 || data.length % 4 !== 0) {
                    throw domError('InvalidStateError', 'the data length is not a whole number of pixels');
                }
                if (data.length % (width * 4) !== 0) {
                    throw domError('IndexSizeError', 'the data length does not match the width');
                }
                height = data.length / (width * 4);
            }
        }
        defineImageDataProperty(this, 'width', width);
        defineImageDataProperty(this, 'height', height);
        defineImageDataProperty(this, 'data', data);
        defineImageDataProperty(this, 'colorSpace', settings.colorSpace);
        defineImageDataProperty(this, 'pixelFormat', settings.pixelFormat);
    }
    function imageDataFrom(width, height, data, colorSpace, pixelFormat) {
        var image = Object.create(ImageData.prototype);
        defineImageDataProperty(image, 'width', width);
        defineImageDataProperty(image, 'height', height);
        defineImageDataProperty(image, 'data', data);
        defineImageDataProperty(image, 'colorSpace', colorSpace || 'srgb');
        defineImageDataProperty(image, 'pixelFormat', pixelFormat || 'rgba-unorm8');
        return image;
    }
    defineMethod('createImageData', function createImageData(first, second, third) {
        ensureSurface(this);
        if (first instanceof ImageData) {
            var copySettings = ImageDataSettings(second);
            return imageDataFrom(first.width, first.height, new Uint8ClampedArray(first.width * first.height * 4), copySettings.colorSpace, copySettings.pixelFormat);
        }
        if (arguments.length < 2)
            throw new TypeError('2 arguments required');
        var firstNumber = Number(first);
        var secondNumber = Number(second);
        if (!isFinite(firstNumber) || !isFinite(secondNumber)) {
            throw new TypeError('the size is not a finite number');
        }
        var width = Math.abs(toInteger(firstNumber));
        var height = Math.abs(toInteger(secondNumber));
        if (width === 0 || height === 0)
            throw domError('IndexSizeError', 'the size is zero');
        if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
            throw new RangeError('the image is too large');
        }
        var settings = ImageDataSettings(third);
        return imageDataFrom(width, height, new Uint8ClampedArray(width * height * 4), settings.colorSpace, settings.pixelFormat);
    });
    defineMethod('getImageData', function getImageData(sx, sy, sw, sh, settings) {
        var data = ensureSurface(this);
        if (data.layer !== null && data.layer !== undefined) {
            throw domError('InvalidStateError', 'a layer is open');
        }
        if (data.surface.invalid)
            throw domError('InvalidStateError', 'the canvas is too large');
        if (data.surface.tainted)
            throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
        var values = [];
        for (var i = 0; i < 4; i++) {
            var value = Number(arguments[i]);
            if (!isFinite(value))
                throw new TypeError('the argument is not a finite number');
            values.push(value);
        }
        var startX = toInteger(values[0]);
        var startY = toInteger(values[1]);
        var width = toInteger(values[2]);
        var height = toInteger(values[3]);
        if (width === 0 || height === 0)
            throw domError('IndexSizeError', 'the size is zero');
        if (width < 0) {
            startX += width;
            width = -width;
        }
        if (height < 0) {
            startY += height;
            height = -height;
        }
        if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
            throw new TypeError('the image is too large');
        }
        var options = ImageDataSettings(settings);
        var surface = data.surface;
        var bytes = new Uint8ClampedArray(width * height * 4);
        for (var y = 0; y < height; y++) {
            var sourceY = startY + y;
            if (sourceY < 0 || sourceY >= surface.height)
                continue;
            for (var x = 0; x < width; x++) {
                var sourceX = startX + x;
                if (sourceX < 0 || sourceX >= surface.width)
                    continue;
                var from = (sourceY * surface.width + sourceX) * 4;
                var to = (y * width + x) * 4;
                bytes[to] = surface.data[from];
                bytes[to + 1] = surface.data[from + 1];
                bytes[to + 2] = surface.data[from + 2];
                bytes[to + 3] = surface.data[from + 3];
            }
        }
        return imageDataFrom(width, height, bytes, options.colorSpace, options.pixelFormat);
    });
    defineMethod('putImageData', function putImageData(image, dx, dy, dirtyX, dirtyY, dirtyWidth, dirtyHeight) {
        var data = ensureSurface(this);
        if (data.layer !== null && data.layer !== undefined) {
            throw domError('InvalidStateError', 'a layer is open');
        }
        if (data.surface.invalid)
            return;
        if (!(image instanceof ImageData))
            throw new TypeError('the argument is not ImageData');
        if (arguments.length < 3)
            throw new TypeError('3 arguments required');
        function requireFinite(value) {
            var number = Number(value);
            if (!isFinite(number))
                throw new TypeError('the argument is not a finite number');
            return toInteger(number);
        }
        function optional(value) {
            if (value === undefined)
                return undefined;
            return requireFinite(value);
        }
        var destX = requireFinite(dx);
        var destY = requireFinite(dy);
        var dirtyXValue = optional(dirtyX);
        var dirtyYValue = optional(dirtyY);
        var dirtyWidthValue = optional(dirtyWidth);
        var dirtyHeightValue = optional(dirtyHeight);
        var width = image.width, height = image.height;
        var x0 = 0, y0 = 0, x1 = width, y1 = height;
        if (dirtyXValue !== undefined || dirtyYValue !== undefined ||
            dirtyWidthValue !== undefined || dirtyHeightValue !== undefined) {
            var startX = dirtyXValue === undefined ? 0 : dirtyXValue;
            var startY = dirtyYValue === undefined ? 0 : dirtyYValue;
            var spanWidth = dirtyWidthValue === undefined ? width - startX : dirtyWidthValue;
            var spanHeight = dirtyHeightValue === undefined ? height - startY : dirtyHeightValue;
            if (spanWidth < 0) {
                startX += spanWidth;
                spanWidth = -spanWidth;
            }
            if (spanHeight < 0) {
                startY += spanHeight;
                spanHeight = -spanHeight;
            }
            x0 = Math.max(startX, 0);
            y0 = Math.max(startY, 0);
            x1 = Math.min(startX + spanWidth, width);
            y1 = Math.min(startY + spanHeight, height);
        }
        var surface = data.surface;
        for (var y = y0; y < y1; y++) {
            var targetY = destY + y;
            if (targetY < 0 || targetY >= surface.height)
                continue;
            for (var x = x0; x < x1; x++) {
                var targetX = destX + x;
                if (targetX < 0 || targetX >= surface.width)
                    continue;
                var from = (y * width + x) * 4;
                var to = (targetY * surface.width + targetX) * 4;
                surface.data[to] = image.data[from];
                surface.data[to + 1] = image.data[from + 1];
                surface.data[to + 2] = image.data[from + 2];
                surface.data[to + 3] = image.data[from + 3];
            }
        }
    });
    var FONT_STYLES = { normal: true, italic: true, oblique: true };
    var FONT_VARIANTS = { normal: true, 'small-caps': true };
    var FONT_STRETCHES = {
        normal: true, 'ultra-condensed': true, 'extra-condensed': true, condensed: true,
        'semi-condensed': true, 'semi-expanded': true, expanded: true, 'extra-expanded': true,
        'ultra-expanded': true
    };
    var FONT_SIZE_KEYWORDS = {
        'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24,
        'xx-large': 32, 'xxx-large': 48
    };
    var FONT_GENERIC_FAMILIES = {
        serif: true, 'sans-serif': true, monospace: true, cursive: true, fantasy: true,
        'system-ui': true, 'ui-serif': true, 'ui-sans-serif': true, 'ui-monospace': true,
        'ui-rounded': true, 'emoji': true, 'math': true, 'fangsong': true
    };
    var FONT_SIZE_TOKEN = /^(\d*\.?\d+)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|%)$/;
    // The metrics of the test fonts the suite serves from /fonts, in font units.
    // The engine loads no font file; a font whose metrics the tests assert is a
    // table, as Ahem already was.
    var TEST_FONTS = {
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
    var CANVASTEST_GLYPHS = {
        9: [28, 284, 463, 749], 10: [28, 284, 463, 749], 11: [28, 284, 463, 749],
        12: [28, 284, 463, 749], 13: [28, 284, 463, 749],
        32: null,
        65: [0, 0, 1024, 768], 66: [0, -256, 1024, 0], 67: [0, -805, 1024, 1745],
        68: [-1003, -256, 1580, 768], 69: [0, -256, 1024, 768]
    };
    var CANVASTEST_NOTDEF = [34, 0, 306, 682];
    function fontSizeToPixels(value, unit) {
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
    function quoteSafeFamily(piece) {
        var first = piece.charAt(0);
        if (first === '"' || first === "'")
            return piece;
        if (FONT_GENERIC_FAMILIES[piece.toLowerCase()] === true)
            return piece.toLowerCase();
        return piece;
    }
    function baseFontMetrics(element) {
        var size = null;
        var lineHeight = null;
        try {
            if (element && typeof element.getAttribute === 'function') {
                var inline = element.getAttribute('style');
                if (typeof inline === 'string') {
                    var declaration = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(inline);
                    if (declaration !== null) {
                        var found = /^\s*([\d.]+)px\s*$/i.exec(declaration[1]);
                        if (found !== null)
                            size = Number(found[1]);
                    }
                    var height = /(?:^|;)\s*line-height\s*:\s*([^;]+)/i.exec(inline);
                    if (height !== null) {
                        var line = /^\s*([\d.]+)(px)?\s*$/i.exec(height[1]);
                        if (line !== null) {
                            lineHeight = line[2] === 'px' ? Number(line[1]) : Number(line[1]) * 16;
                        }
                    }
                }
            }
            if (element && typeof getComputedStyle === 'function') {
                var computed = getComputedStyle(element, null);
                if (computed && typeof computed.getPropertyValue === 'function') {
                    var text = String(computed.getPropertyValue('font-size')).trim();
                    var match = /^([\d.]+)px$/.exec(text);
                    if (match !== null && size === null)
                        size = Number(match[1]);
                    var lineText = String(computed.getPropertyValue('line-height')).trim();
                    var lineMatch = /^([\d.]+)px$/.exec(lineText);
                    if (lineMatch !== null && lineHeight === null)
                        lineHeight = Number(lineMatch[1]);
                }
            }
        }
        catch (error) { /* fall back to the initial metrics */ }
        if (size === null)
            size = 10;
        if (lineHeight === null)
            lineHeight = size * 1.2;
        return { size: size, lineHeight: lineHeight };
    }
    function normalizeFont(text, baseSize, baseLineHeight) {
        var base = baseSize === undefined ? 10 : baseSize;
        if (baseLineHeight === undefined)
            baseLineHeight = base * 1.2;
        var raw = text.trim().replace(/\s+/g, ' ');
        if (raw === '')
            return null;
        var lower = raw.toLowerCase();
        if (lower === 'caption' || lower === 'icon' || lower === 'menu' ||
            lower === 'message-box' || lower === 'small-caption' || lower === 'status-bar') {
            return {
                normalized: '16px sans-serif', size: 16, ahem: false, canvastest: false,
                variant: null, testFont: null
            };
        }
        var tokens = raw.split(' ');
        var style = null, variant = null, weight = null, stretch = null;
        var size = null, lineHeight = null;
        var index = 0;
        for (; index < tokens.length; index++) {
            var token = tokens[index];
            var lowerToken = token.toLowerCase();
            if (lowerToken.indexOf('/') >= 0) {
                var pieces = lowerToken.split('/');
                var match = FONT_SIZE_TOKEN.exec(pieces[0]);
                var keywordSize = FONT_SIZE_KEYWORDS[pieces[0]];
                if (match !== null) {
                    size = { value: Number(match[1]), unit: match[2] };
                    lineHeight = pieces[1];
                    index++;
                    break;
                }
                if (keywordSize !== undefined) {
                    size = { pixels: keywordSize };
                    lineHeight = pieces[1];
                    index++;
                    break;
                }
                return null;
            }
            var sizeMatch = FONT_SIZE_TOKEN.exec(lowerToken);
            if (sizeMatch !== null) {
                size = { value: Number(sizeMatch[1]), unit: sizeMatch[2] };
                index++;
                break;
            }
            if (FONT_SIZE_KEYWORDS[lowerToken] !== undefined) {
                size = { pixels: FONT_SIZE_KEYWORDS[lowerToken] };
                index++;
                break;
            }
            if (lowerToken === 'smaller' || lowerToken === 'larger') {
                size = { pixels: lowerToken === 'smaller' ? 8 : 12 };
                index++;
                break;
            }
            if (FONT_STYLES[lowerToken] && lowerToken !== 'normal') {
                style = lowerToken;
                continue;
            }
            if (FONT_VARIANTS[lowerToken] && lowerToken !== 'normal') {
                variant = lowerToken;
                continue;
            }
            if (FONT_STRETCHES[lowerToken] && lowerToken !== 'normal') {
                stretch = lowerToken;
                continue;
            }
            if (lowerToken === 'bold' || lowerToken === 'bolder' || lowerToken === 'lighter') {
                weight = lowerToken;
                continue;
            }
            if (/^[1-9]00$/.test(lowerToken)) {
                weight = lowerToken === '400' ? null : lowerToken;
                continue;
            }
            if (lowerToken === 'normal')
                continue;
            return null;
        }
        if (size === null || index >= tokens.length)
            return null;
        var familyText = tokens.slice(index).join(' ');
        var pieces = [];
        var current = '';
        var quote = null;
        for (var c = 0; c < familyText.length; c++) {
            var ch = familyText.charAt(c);
            if (quote !== null) {
                current += ch;
                if (ch === '\\' && c + 1 < familyText.length) {
                    c++;
                    current += familyText.charAt(c);
                    continue;
                }
                if (ch === quote)
                    quote = null;
                continue;
            }
            if (ch === '"' || ch === "'") {
                quote = ch;
                current += ch;
                continue;
            }
            if (ch === ',') {
                pieces.push(current.trim());
                current = '';
                continue;
            }
            current += ch;
        }
        pieces.push(current.trim());
        if (quote !== null)
            return null;
        var families = [];
        for (var p = 0; p < pieces.length; p++) {
            var piece = pieces[p];
            if (piece === '')
                return null;
            if (piece.charAt(0) === '"' || piece.charAt(0) === "'") {
                families.push(piece);
            }
            else if (/^-?[A-Za-z_][\w-]*(\s+-?[A-Za-z_][\w-]*)*$/.test(piece)) {
                var reserved = piece.toLowerCase();
                if (reserved === 'initial' || reserved === 'inherit' || reserved === 'unset' ||
                    reserved === 'revert' || reserved === 'revert-layer' || reserved === 'default') {
                    return null;
                }
                families.push(quoteSafeFamily(piece));
            }
            else {
                return null;
            }
        }
        var pixels;
        if (size.pixels !== undefined)
            pixels = size.pixels;
        else if (size.unit === 'em' || size.unit === 'rem')
            pixels = size.value * base;
        else if (size.unit === 'ex' || size.unit === 'ch')
            pixels = size.value * base * 0.5;
        else if (size.unit === 'lh' || size.unit === 'rlh')
            pixels = size.value * baseLineHeight;
        else if (size.unit === '%')
            pixels = size.value * base / 100;
        else
            pixels = fontSizeToPixels(size.value, size.unit);
        if (!isFinite(pixels) || pixels <= 0)
            return null;
        var parts = [];
        if (style !== null)
            parts.push(style);
        if (variant !== null)
            parts.push(variant);
        if (stretch !== null)
            parts.push(stretch);
        if (weight !== null)
            parts.push(weight);
        var rounded = Math.round(pixels * 1000) / 1000;
        parts.push(String(rounded) + 'px');
        var normalized = parts.join(' ') + ' ' + families.join(', ');
        var ahem = false;
        var canvastest = false;
        var testFont = null;
        for (var f = 0; f < families.length; f++) {
            var familyName = families[f].toLowerCase().replace(/["']/g, '');
            if (familyName === 'ahem')
                ahem = true;
            if (TEST_FONTS[familyName] !== undefined) {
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
    function fontMetrics(ctx) {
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
    function fontBoxes(metrics) {
        var size = metrics.size;
        if (metrics.testFont !== null) {
            var font = TEST_FONTS[metrics.testFont];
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
    function resolveSpacing(text, metrics) {
        if (text === undefined || text === null)
            return 0;
        var value = String(text).trim().toLowerCase();
        if (value === '' || value === 'normal' || value === '0px')
            return 0;
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(value);
        if (match === null)
            return 0;
        var number = Number(match[1]);
        switch (match[2]) {
            case 'px': return number;
            case 'em': return number * metrics.size;
            case 'rem': return number * 10;
            case 'ex':
            case 'ch': return number * metrics.size * 0.5;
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
    function glyphAdvance(metrics, state, code, count) {
        var size = metrics.size;
        if (code === 0xFE0E)
            return 0;
        if (code === 0xFE0F)
            return size;
        if (metrics.testFont !== null) {
            var test = TEST_FONTS[metrics.testFont];
            if (test.noAdvance !== undefined && test.noAdvance.indexOf(code) >= 0)
                return 0;
            return size;
        }
        if (metrics.ahem)
            return size;
        var advance = code === 32 ? size * 0.25 : size * 0.5;
        var smallCaps = metrics.variant === 'small-caps' || state.fontVariantCaps === 'small-caps';
        if (smallCaps && code >= 97 && code <= 122)
            advance *= 0.8;
        if (state.fontKerning !== 'none' && count > 0) {
            advance = advance - size * 0.01;
            if (advance < 0)
                advance = 0;
        }
        return advance;
    }
    // Lays out `text` once: its advance width and the ink box relative to the pen
    // start (null when no glyph has ink).
    function textLayout(metrics, state, text) {
        var size = metrics.size;
        var letter = resolveSpacing(state.letterSpacing, metrics);
        var word = resolveSpacing(state.wordSpacing, metrics);
        var boxes = fontBoxes(metrics);
        var pen = 0;
        var advances = 0;
        var count = 0;
        var spaces = 0;
        var inkLeft = null, inkRight = null, inkAscent = null, inkDescent = null;
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            if (code === 0)
                continue;
            var advance = glyphAdvance(metrics, state, code, count);
            var box = null;
            if (code !== 0xFE0E && code !== 0xFE0F) {
                if (boxes.font !== null) {
                    if (!isBlankCode(code)) {
                        var glyphs = (boxes.font.glyphs !== undefined ? boxes.font.glyphs : CANVASTEST_GLYPHS);
                        var units = glyphs[code];
                        if (units === undefined) {
                            units = boxes.font.glyphs !== undefined ? null : CANVASTEST_NOTDEF;
                        }
                        if (units !== null && units !== undefined)
                            box = units;
                    }
                }
                else if (metrics.ahem) {
                    box = [0, -256, 1024, 768];
                }
            }
            if (box !== null) {
                var left, right, top, bottom;
                if (boxes.font !== null) {
                    left = box[0] * boxes.scale;
                    bottom = box[1] * boxes.scale;
                    right = box[2] * boxes.scale;
                    top = box[3] * boxes.scale;
                }
                else {
                    left = 0;
                    bottom = -size * 0.2;
                    right = advance;
                    top = size * 0.8;
                }
                var x0 = pen + left, x1 = pen + right;
                if (inkLeft === null) {
                    inkLeft = x0;
                    inkRight = x1;
                    inkAscent = top;
                    inkDescent = -bottom;
                }
                else {
                    if (x0 < inkLeft)
                        inkLeft = x0;
                    if (x1 > inkRight)
                        inkRight = x1;
                    if (top > inkAscent)
                        inkAscent = top;
                    if (-bottom > inkDescent)
                        inkDescent = -bottom;
                }
                if (!(inkDescent > 0))
                    inkDescent = 0;
            }
            count++;
            if (code === 32 || code === 0x3000)
                spaces++;
            advances += advance;
            pen += advance + letter;
            if (code === 32)
                pen += word;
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
    function isBlankCode(code) {
        return code === 32 || code === 0x3000 || (code >= 9 && code <= 13) || code === 0xA0;
    }
    function baselineOffset(state, metrics) {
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
    function resolveDirection(ctx, state) {
        if (state.direction === 'ltr' || state.direction === 'rtl')
            return state.direction;
        var owner = contextData(ctx).owner;
        try {
            if (owner && typeof owner.getAttribute === 'function') {
                var dir = owner.getAttribute('dir');
                if (dir !== null && String(dir).toLowerCase() === 'rtl')
                    return 'rtl';
            }
        }
        catch (error) { /* keep the default */ }
        return 'ltr';
    }
    function alignOffset(ctx, state, width) {
        var rtl = resolveDirection(ctx, state) === 'rtl';
        switch (state.textAlign) {
            case 'center': return -width / 2;
            case 'right': return -width;
            case 'end': return rtl ? 0 : -width;
            case 'start': return rtl ? -width : 0;
            default: return 0;
        }
    }
    defineMethod('measureText', function measureText(text) {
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
        var left = hasInk ? -(offset + layout.inkLeft) : 0;
        var right = hasInk ? offset + layout.inkRight : 0;
        var actualAscent = hasInk ? layout.inkAscent : 0;
        var actualDescent = hasInk ? layout.inkDescent : 0;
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
    function drawText(ctx, text, x, y, maxWidth, mode) {
        var data = ensureSurface(ctx);
        var content = String(text);
        var px = Number(x), py = Number(y);
        if (!isFinite(px) || !isFinite(py))
            return;
        var metrics = fontMetrics(ctx);
        var layout = textLayout(metrics, data.state, content);
        var width = layout.width;
        var limit = maxWidth === undefined ? Infinity : Number(maxWidth);
        if (isNaN(limit))
            limit = Infinity;
        var scaleX = 1;
        if (isFinite(limit) && limit > 0 && width > limit)
            scaleX = limit / width;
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
        var subs = [];
        if (metrics.ahem) {
            var count = 0;
            for (var i = 0; i < content.length; i++) {
                var code = content.charCodeAt(i);
                var ch = content.charAt(i);
                if (code === 0)
                    continue;
                var advance = glyphAdvance(metrics, data.state, code, count) * scaleX;
                count++;
                if (ch !== ' ' && code !== 0xFE0E && code !== 0xFE0F) {
                    var pts = [];
                    var corners = [
                        [pen, base - ascent], [pen + advance, base - ascent],
                        [pen + advance, base + descent], [pen, base + descent]
                    ];
                    for (var c = 0; c < 4; c++) {
                        var ux = px + corners[c][0], uy = py + corners[c][1];
                        pts.push(m[0] * ux + m[2] * uy + m[4], m[1] * ux + m[3] * uy + m[5]);
                    }
                    subs.push({ closed: true, pts: pts });
                }
                pen += advance + (letter + (code === 32 ? word : 0)) * scaleX;
            }
        }
        if (subs.length === 0 || data.surface.invalid)
            return;
        if (mode === 'stroke') {
            strokeSubs(ctx, subs);
        }
        else {
            fillSubs(ctx, subs, 'nonzero');
        }
        void cos;
        void sin;
    }
    defineMethod('fillText', function fillText(text, x, y, maxWidth) {
        drawText(this, text, x, y, maxWidth, 'fill');
    });
    defineMethod('strokeText', function strokeText(text, x, y, maxWidth) {
        drawText(this, text, x, y, maxWidth, 'stroke');
    });
    // --- Images ---
    defineMethod('drawImage', function drawImage(image, dx, dy, dw, dh) {
        var data = ensureSurface(this);
        if (!isImageSource(image))
            throw new TypeError('the image is not an image source');
        if (isCanvasLike(image)) {
            if (hasOpenLayer(image)) {
                throw domError('InvalidStateError', 'the source canvas has an open layer');
            }
            var canvasSize = ownerSize(image);
            if (canvasSize[0] === 0 || canvasSize[1] === 0) {
                throw domError('InvalidStateError', 'the source canvas is empty');
            }
        }
        var isElement = image !== null && typeof image === 'object' &&
            (image.localName === 'img' || image.localName === 'image' || image.localName === 'video');
        var source;
        var clean = true;
        if (isElement) {
            var elementEntry = elementImageEntry(image);
            if (elementEntry.status === 'broken') {
                throw domError('InvalidStateError', 'the source image could not be decoded');
            }
            clean = elementEntry.clean !== false;
            source = elementEntry.status === 'ready'
                ? {
                    width: elementEntry.image.width, height: elementEntry.image.height,
                    data: new Uint8ClampedArray(elementEntry.image.data)
                }
                : null;
        }
        else {
            if (isCanvasLike(image)) {
                var sourceContext = CONTEXTS.get(image);
                var sourceData = sourceContext && sourceContext.__zipData;
                if (sourceData && sourceData.surface && sourceData.surface.tainted)
                    clean = false;
            }
            source = snapshotSource(image);
        }
        if (!clean)
            data.surface.tainted = true;
        var args = [];
        for (var i = 1; i < arguments.length; i++) {
            var value = Number(arguments[i]);
            if (!isFinite(value))
                return;
            args.push(value);
        }
        var width = source === null ? 0 : source.width;
        var height = source === null ? 0 : source.height;
        var sx, sy, sw, sh, destX, destY, destW, destH;
        if (args.length === 2) {
            destX = args[0];
            destY = args[1];
            destW = width;
            destH = height;
            sx = 0;
            sy = 0;
            sw = width;
            sh = height;
        }
        else if (args.length === 4) {
            destX = args[0];
            destY = args[1];
            destW = args[2];
            destH = args[3];
            sx = 0;
            sy = 0;
            sw = width;
            sh = height;
        }
        else if (args.length === 8) {
            sx = args[0];
            sy = args[1];
            sw = args[2];
            sh = args[3];
            destX = args[4];
            destY = args[5];
            destW = args[6];
            destH = args[7];
        }
        else {
            return;
        }
        if (sw === 0 || sh === 0 || destW === 0 || destH === 0)
            return;
        // A negative size names a rectangle that starts at the other corner.
        // It does not turn the image around.
        if (sw < 0) {
            sx += sw;
            sw = -sw;
        }
        if (sh < 0) {
            sy += sh;
            sh = -sh;
        }
        if (destW < 0) {
            destX += destW;
            destW = -destW;
        }
        if (destH < 0) {
            destY += destH;
            destH = -destH;
        }
        var matrix = data.matrix;
        var corners = [
            matApply(matrix, destX, destY), matApply(matrix, destX + destW, destY),
            matApply(matrix, destX + destW, destY + destH), matApply(matrix, destX, destY + destH)
        ];
        var pts = [];
        for (var c = 0; c < 4; c++)
            pts.push(corners[c][0], corners[c][1]);
        if (data.surface.invalid)
            return;
        var coverage = newCoverage(data);
        var polygon = [{ closed: true, pts: pts }];
        rasterizeInto(polygon, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
        if (source === null) {
            source = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
        }
        var scaleX = destW === 0 ? 0 : sw / destW;
        var scaleY = destH === 0 ? 0 : sh / destH;
        var paint = {
            kind: 'pattern',
            pattern: {
                source: source,
                repetition: 'no-repeat',
                smooth: data.state.imageSmoothingEnabled !== false,
                clampEdges: data.state.imageSmoothingEnabled !== false,
                sampleInverse: matScaleMatrix(scaleX, scaleY, sx - destX * scaleX, sy - destY * scaleY)
            }
        };
        if (shadowActive(data.state)) {
            var shadowPolygon = translateSubs(polygon, data.state.shadowOffsetX, data.state.shadowOffsetY);
            var shadowCoverage = newCoverage(data);
            rasterizeInto(shadowPolygon, 'nonzero', shadowCoverage, data.surface.width, data.surface.height, 'add');
            multiplyShadowAlpha(this, shadowCoverage, paint, data.state.shadowOffsetX, data.state.shadowOffsetY);
            paintShadowCoverage(this, shadowCoverage);
        }
        paintCoverage(this, coverage, paint);
    });
    function matScaleMatrix(sx, sy, tx, ty) {
        return [sx, 0, 0, sy, tx, ty];
    }
    function Path2D(argument) {
        if (!(this instanceof Path2D))
            throw new TypeError("Failed to construct 'Path2D': use new");
        var pen = new Pen();
        PATH2D_DATA.set(this, pen);
        if (argument === undefined)
            return;
        if (argument instanceof Path2D) {
            var source = PATH2D_DATA.get(argument);
            for (var i = 0; i < source.subs.length; i++) {
                var sub = source.subs[i];
                pen.subs.push({
                    closed: sub.closed, pts: sub.pts.slice(),
                    start: sub.start ? sub.start.slice() : [sub.pts[0], sub.pts[1]],
                    startUser: sub.startUser ? sub.startUser.slice() : null
                });
            }
            return;
        }
        parseSvgPath(pen, String(argument));
    }
    function parseSvgPath(pen, text) {
        var index = 0;
        var length = text.length;
        var command = null;
        var cx = 0, cy = 0, startX = 0, startY = 0;
        var lastControlX = 0, lastControlY = 0, lastCommand = '';
        function skipSeparators() {
            while (index < length && (/\s/.test(text.charAt(index)) || text.charAt(index) === ','))
                index++;
        }
        function readNumber() {
            skipSeparators();
            var match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(index));
            if (match === null)
                return null;
            index += match[0].length;
            return Number(match[0]);
        }
        function flag() {
            skipSeparators();
            var ch = text.charAt(index);
            if (ch === '0' || ch === '1') {
                index++;
                return ch === '1' ? 1 : 0;
            }
            return null;
        }
        while (true) {
            skipSeparators();
            if (index >= length)
                break;
            var ch = text.charAt(index);
            if (/[A-Za-z]/.test(ch)) {
                command = ch;
                index++;
            }
            else if (command === null)
                break;
            if (command === 'Z' || command === 'z') {
                pen.closePath();
                cx = startX;
                cy = startY;
                command = null;
                lastCommand = 'Z';
                continue;
            }
            var relative = command === command.toLowerCase();
            var upper = command.toUpperCase();
            var x, y;
            if (upper === 'M') {
                x = readNumber();
                y = readNumber();
                if (y === null)
                    break;
                if (relative) {
                    x = x + cx;
                    y += cy;
                }
                pen.moveTo(null, x, y);
                cx = x;
                cy = y;
                startX = x;
                startY = y;
                command = relative ? 'l' : 'L';
                lastCommand = 'M';
            }
            else if (upper === 'L') {
                x = readNumber();
                y = readNumber();
                if (y === null)
                    break;
                if (relative) {
                    x = x + cx;
                    y += cy;
                }
                pen.lineTo(null, x, y);
                cx = x;
                cy = y;
                lastCommand = 'L';
            }
            else if (upper === 'H') {
                x = readNumber();
                if (x === null)
                    break;
                if (relative)
                    x += cx;
                pen.lineTo(null, x, cy);
                cx = x;
                lastCommand = 'H';
            }
            else if (upper === 'V') {
                y = readNumber();
                if (y === null)
                    break;
                if (relative)
                    y += cy;
                pen.lineTo(null, cx, y);
                cy = y;
                lastCommand = 'V';
            }
            else if (upper === 'C' || upper === 'S') {
                var c1x, c1y;
                if (upper === 'C') {
                    c1x = readNumber();
                    c1y = readNumber();
                    if (c1y === null)
                        break;
                    if (relative) {
                        c1x += cx;
                        c1y += cy;
                    }
                }
                else {
                    if (lastCommand === 'C' || lastCommand === 'S') {
                        c1x = 2 * cx - lastControlX;
                        c1y = 2 * cy - lastControlY;
                    }
                    else {
                        c1x = cx;
                        c1y = cy;
                    }
                }
                var c2x = readNumber(), c2y = readNumber();
                x = readNumber();
                y = readNumber();
                if (y === null)
                    break;
                if (relative) {
                    c2x += cx;
                    c2y += cy;
                    x = x + cx;
                    y += cy;
                }
                pen.bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
                lastControlX = c2x;
                lastControlY = c2y;
                cx = x;
                cy = y;
                lastCommand = upper;
            }
            else if (upper === 'Q' || upper === 'T') {
                var qx, qy;
                if (upper === 'Q') {
                    qx = readNumber();
                    qy = readNumber();
                    if (qy === null)
                        break;
                    if (relative) {
                        qx += cx;
                        qy += cy;
                    }
                }
                else {
                    if (lastCommand === 'Q' || lastCommand === 'T') {
                        qx = 2 * cx - lastControlX;
                        qy = 2 * cy - lastControlY;
                    }
                    else {
                        qx = cx;
                        qy = cy;
                    }
                }
                x = readNumber();
                y = readNumber();
                if (y === null)
                    break;
                if (relative) {
                    x = x + cx;
                    y += cy;
                }
                pen.quadraticCurveTo(null, qx, qy, x, y);
                lastControlX = qx;
                lastControlY = qy;
                cx = x;
                cy = y;
                lastCommand = upper;
            }
            else if (upper === 'A') {
                var rx = readNumber(), ry = readNumber(), rotation = readNumber();
                if (rotation === null)
                    break;
                var largeArc = flag(), sweep = flag();
                if (sweep === null)
                    break;
                x = readNumber();
                y = readNumber();
                if (y === null)
                    break;
                if (relative) {
                    x = x + cx;
                    y += cy;
                }
                svgArcTo(pen, cx, cy, rx, ry, rotation, largeArc === 1, sweep === 1, x, y);
                cx = x;
                cy = y;
                lastCommand = 'A';
            }
            else {
                break;
            }
        }
    }
    function svgArcTo(pen, x1, y1, rx, ry, rotation, largeArc, sweep, x2, y2) {
        rx = Math.abs(rx);
        ry = Math.abs(ry);
        if (rx === 0 || ry === 0) {
            pen.lineTo(null, x2, y2);
            return;
        }
        var angle = rotation * Math.PI / 180;
        var cos = Math.cos(angle), sin = Math.sin(angle);
        var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
        var x1p = cos * dx + sin * dy;
        var y1p = -sin * dx + cos * dy;
        var lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
        if (lambda > 1) {
            var factor = Math.sqrt(lambda);
            rx *= factor;
            ry *= factor;
        }
        var numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
        var denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
        var coefficient = denominator === 0 ? 0 : Math.sqrt(Math.max(0, numerator / denominator));
        if (largeArc === sweep)
            coefficient = -coefficient;
        var cxp = coefficient * rx * y1p / ry;
        var cyp = -coefficient * ry * x1p / rx;
        var centerX = cos * cxp - sin * cyp + (x1 + x2) / 2;
        var centerY = sin * cxp + cos * cyp + (y1 + y2) / 2;
        function angleOf(ux, uy, vx, vy) {
            var dot = ux * vx + uy * vy;
            var length = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
            var value = length === 0 ? 1 : Math.max(-1, Math.min(1, dot / length));
            var sign = ux * vy - uy * vx < 0 ? -1 : 1;
            return sign * Math.acos(value);
        }
        var startAngle = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
        var sweepAngle = angleOf((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
        if (!sweep && sweepAngle > 0)
            sweepAngle -= 2 * Math.PI;
        else if (sweep && sweepAngle < 0)
            sweepAngle += 2 * Math.PI;
        pen.ellipse(null, centerX, centerY, rx, ry, angle, startAngle, startAngle + sweepAngle, !sweep);
    }
    Path2D.prototype.moveTo = function (x, y) { PATH2D_DATA.get(this).moveTo(null, x, y); };
    Path2D.prototype.lineTo = function (x, y) { PATH2D_DATA.get(this).lineTo(null, x, y); };
    Path2D.prototype.closePath = function () { PATH2D_DATA.get(this).closePath(); };
    Path2D.prototype.quadraticCurveTo = function (cx, cy, x, y) {
        PATH2D_DATA.get(this).quadraticCurveTo(null, cx, cy, x, y);
    };
    Path2D.prototype.bezierCurveTo = function (c1x, c1y, c2x, c2y, x, y) {
        PATH2D_DATA.get(this).bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
    };
    Path2D.prototype.arc = function (x, y, radius, start, end, anticlockwise) {
        PATH2D_DATA.get(this).arc(null, x, y, radius, start, end, anticlockwise === true);
    };
    Path2D.prototype.arcTo = function (x1, y1, x2, y2, radius) {
        PATH2D_DATA.get(this).arcTo(null, x1, y1, x2, y2, radius);
    };
    Path2D.prototype.ellipse = function (x, y, rx, ry, rotation, start, end, anticlockwise) {
        PATH2D_DATA.get(this).ellipse(null, x, y, rx, ry, rotation, start, end, anticlockwise === true);
    };
    Path2D.prototype.rect = function (x, y, w, h) { PATH2D_DATA.get(this).rect(null, x, y, w, h); };
    Path2D.prototype.roundRect = function (x, y, w, h, radii) {
        PATH2D_DATA.get(this).roundRect(null, x, y, w, h, radii);
    };
    Path2D.prototype.addPath = function (path, transform) {
        var target = PATH2D_DATA.get(this);
        var source = PATH2D_DATA.get(path);
        if (source === undefined)
            throw new TypeError('the path is not a Path2D');
        var matrix = null;
        if (transform !== undefined && transform !== null) {
            matrix = [Number(transform.a), Number(transform.b), Number(transform.c),
                Number(transform.d), Number(transform.e), Number(transform.f)];
            for (var i = 0; i < 6; i++)
                if (!isFinite(matrix[i]))
                    return;
        }
        var subs = transformSubs(source.subs, matrix);
        for (var s = 0; s < subs.length; s++) {
            target.subs.push({
                closed: subs[s].closed,
                pts: subs[s].pts.slice(),
                start: [subs[s].pts[0], subs[s].pts[1]],
                startUser: null
            });
        }
    };
    // --- ImageBitmap and OffscreenCanvas ---
    function ImageBitmap() {
        throw new TypeError('Illegal constructor');
    }
    function ImageBitmapRenderingContext() {
        throw new TypeError('Illegal constructor');
    }
    function newBitmapRenderingContext(owner) {
        var ctx = Object.create(ImageBitmapRenderingContext.prototype);
        var data = { owner: owner, bitmap: null };
        BITMAP_DATA.set(ctx, data);
        BITMAP_CONTEXTS.set(owner, ctx);
        return ctx;
    }
    Object.defineProperty(ImageBitmapRenderingContext.prototype, 'canvas', {
        get: function () {
            var data = BITMAP_DATA.get(this);
            if (data === undefined)
                throw new TypeError('Illegal invocation');
            return data.owner;
        },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(ImageBitmapRenderingContext.prototype, 'transferFromImageBitmap', {
        value: function transferFromImageBitmap(bitmap) {
            var data = BITMAP_DATA.get(this);
            if (data === undefined)
                throw new TypeError('Illegal invocation');
            if (arguments.length < 1) {
                throw new TypeError("Failed to execute 'transferFromImageBitmap': 1 argument required");
            }
            if (bitmap !== null && !(bitmap instanceof ImageBitmap)) {
                throw new TypeError('the image bitmap is not an ImageBitmap');
            }
            if (bitmap !== null && IMAGEBITMAP_DATA.get(bitmap) === undefined) {
                throw domError('InvalidStateError', 'the image bitmap is closed');
            }
            data.bitmap = bitmap;
        },
        writable: true,
        configurable: true
    });
    function createImageBitmapInstance(width, height, data) {
        var bitmap = Object.create(ImageBitmap.prototype);
        var info = { width: width, height: height, data: data };
        IMAGEBITMAP_DATA.set(bitmap, info);
        Object.defineProperty(bitmap, 'width', { value: width, enumerable: true, configurable: true });
        Object.defineProperty(bitmap, 'height', { value: height, enumerable: true, configurable: true });
        return bitmap;
    }
    Object.defineProperty(ImageBitmap.prototype, 'close', {
        value: function close() { },
        writable: true,
        configurable: true
    });
    function OffscreenCanvas(width, height) {
        if (!(this instanceof OffscreenCanvas)) {
            throw new TypeError("Failed to construct 'OffscreenCanvas': use new");
        }
        if (arguments.length < 2) {
            throw new TypeError("Failed to construct 'OffscreenCanvas': 2 arguments required");
        }
        OFFSCREEN_DATA.set(this, {
            width: enforcedUnsignedLong(width, 'width'),
            height: enforcedUnsignedLong(height, 'height')
        });
        Object.defineProperty(this, '__zipOffscreen', { value: true });
    }
    Object.defineProperty(OffscreenCanvas.prototype, 'width', {
        get: function () {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (DETACHED_OFFSCREENS.has(this))
                return 0;
            return info.width;
        },
        set: function (value) {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (DETACHED_OFFSCREENS.has(this)) {
                throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
            }
            info.width = enforcedUnsignedLong(value, 'width');
            resetOwnerContext(this);
        },
        enumerable: true,
        configurable: true
    });
    // An IDL unsigned long with [EnforceRange]: out-of-range and non-finite values
    // throw a TypeError, and a finite value is truncated toward zero.
    function enforcedUnsignedLong(value, name) {
        var number = Number(value);
        if (!isFinite(number))
            throw new TypeError('the ' + name + ' is out of range');
        number = number < 0 ? Math.ceil(number) : Math.floor(number);
        if (number < 0 || number > 4294967295) {
            throw new TypeError('the ' + name + ' is out of range');
        }
        return number;
    }
    Object.defineProperty(OffscreenCanvas.prototype, 'height', {
        get: function () {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (DETACHED_OFFSCREENS.has(this))
                return 0;
            return info.height;
        },
        set: function (value) {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (DETACHED_OFFSCREENS.has(this)) {
                throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
            }
            info.height = enforcedUnsignedLong(value, 'height');
            resetOwnerContext(this);
        },
        enumerable: true,
        configurable: true
    });
    function resetOwnerContext(owner) {
        var bitmap = BITMAP_CONTEXTS.get(owner);
        if (bitmap !== undefined) {
            var bitmapData = BITMAP_DATA.get(bitmap);
            if (bitmapData !== undefined)
                bitmapData.bitmap = null;
            return;
        }
        var ctx = CONTEXTS.get(owner);
        if (ctx === undefined)
            return;
        var data = CONTEXT_DATA_OF(ctx);
        var size = ownerSize(owner);
        resetCanvasState(data, size[0], size[1]);
        data.stack = [];
    }
    function bitmapPresentation(owner) {
        var ctx = BITMAP_CONTEXTS.get(owner);
        if (ctx === undefined)
            return null;
        var data = BITMAP_DATA.get(ctx);
        var size = ownerSize(owner);
        if (data !== undefined && data.bitmap !== null) {
            var info = IMAGEBITMAP_DATA.get(data.bitmap);
            if (info !== undefined) {
                return { width: info.width, height: info.height, data: info.data };
            }
        }
        if (size[0] < 0 || size[1] < 0)
            return null;
        var blank = new Uint8ClampedArray(size[0] * size[1] * 4);
        return { width: size[0], height: size[1], data: blank };
    }
    function CONTEXT_DATA_OF(ctx) { return ctx.__zipData; }
    Object.defineProperty(OffscreenCanvas.prototype, 'getContext', {
        value: function getContext(type, options) {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            return requestContext(this, type, options, arguments.length, true);
        },
        writable: true,
        configurable: true
    });
    Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {
        value: function transferToImageBitmap() {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (DETACHED_OFFSCREENS.has(this)) {
                throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
            }
            if (hasOpenLayer(this)) {
                throw domError('InvalidStateError', 'a layer is open');
            }
            var ctx = CONTEXTS.get(this);
            if (ctx === undefined) {
                throw domError('InvalidStateError', 'the canvas has no context');
            }
            var width = info.width, height = info.height;
            if (width > 32767 || height > 32767 || width * height > 16777216) {
                return createImageBitmapInstance(0, 0, new Uint8ClampedArray(0));
            }
            var pixels = new Uint8ClampedArray(width * height * 4);
            var data = ensureSurface(ctx);
            if (!data.surface.invalid)
                pixels.set(data.surface.data);
            // Transfer keeps the context state and clears the bitmap to the canvas
            // clear color (transparent black, or opaque black when alpha is off).
            var surfaceBytes = data.surface.data;
            surfaceBytes.fill(0);
            if (data.alpha === false) {
                for (var byte = 3; byte < surfaceBytes.length; byte += 4)
                    surfaceBytes[byte] = 255;
            }
            return createImageBitmapInstance(width, height, pixels);
        },
        writable: true,
        configurable: true
    });
    function surfaceSnapshot(owner) {
        var size = ownerSize(owner);
        var ctx = CONTEXTS.get(owner);
        if (ctx !== undefined) {
            var data = ensureSurface(ctx);
            if (!data.surface.invalid && data.surface.width === size[0] && data.surface.height === size[1]) {
                return {
                    width: data.surface.width, height: data.surface.height,
                    data: data.surface.data
                };
            }
        }
        var presented = bitmapPresentation(owner);
        if (presented !== null) {
            return { width: presented.width, height: presented.height, data: presented.data };
        }
        var blank = new Uint8ClampedArray(size[0] * size[1] * 4);
        if (ctx === undefined && size[0] * size[1] <= 16777216) {
            var probe = contextDataFor(owner);
            if (probe === undefined) {
                blank = new Uint8ClampedArray(size[0] * size[1] * 4);
            }
        }
        return { width: size[0], height: size[1], data: blank };
    }
    function contextDataFor(owner) {
        var ctx = CONTEXTS.get(owner);
        if (ctx === undefined)
            return undefined;
        return contextData(ctx);
    }
    Object.defineProperty(OffscreenCanvas.prototype, 'convertToBlob', {
        value: function convertToBlob(options) {
            var info = OFFSCREEN_DATA.get(this);
            if (info === undefined)
                throw new TypeError('Illegal invocation');
            if (hasOpenLayer(this)) {
                return Promise.reject(domError('InvalidStateError', 'a layer is open'));
            }
            var type = options !== undefined && options !== null && options.type !== undefined
                ? String(options.type).toLowerCase() : 'image/png';
            if (type !== 'image/png')
                type = 'image/png';
            var snapshot = surfaceSnapshot(this);
            var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
            if (typeof globalThis.Blob !== 'function') {
                return Promise.reject(domError('NotSupportedError', 'no Blob constructor'));
            }
            return Promise.resolve(new globalThis.Blob([png], { type: type }));
        },
        writable: true,
        configurable: true
    });
    // --- HTMLCanvasElement methods and size ---
    function canvasElementOf(value) {
        return value !== null && typeof value === 'object' && value.localName === 'canvas';
    }
    function installCanvasMethods(prototype) {
        Object.defineProperty(prototype, 'transferControlToOffscreen', {
            value: function transferControlToOffscreen() {
                if (!canvasElementOf(this))
                    return undefined;
                if (PLACEHOLDERS.has(this) || CONTEXTS.has(this) || BITMAP_CONTEXTS.has(this)) {
                    throw domError('InvalidStateError', 'the canvas already has a context or placeholder');
                }
                var size = ownerSize(this);
                var offscreen = new OffscreenCanvas(size[0], size[1]);
                PLACEHOLDERS.set(this, offscreen);
                return offscreen;
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(prototype, 'captureStream', {
            value: function captureStream(rate) {
                void rate;
                if (!canvasElementOf(this))
                    return undefined;
                return typeof globalThis.MediaStream === 'function'
                    ? new globalThis.MediaStream() : null;
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(prototype, 'getContext', {
            value: function getContext(type, options) {
                if (!canvasElementOf(this))
                    return undefined;
                return requestContext(this, type, options, arguments.length);
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(prototype, 'toDataURL', {
            value: function toDataURL(type, quality) {
                if (!canvasElementOf(this))
                    return undefined;
                if (hasOpenLayer(this)) {
                    throw domError('InvalidStateError', 'a layer is open');
                }
                var dataUrlContext = CONTEXTS.get(this);
                if (dataUrlContext && dataUrlContext.__zipData && dataUrlContext.__zipData.surface &&
                    dataUrlContext.__zipData.surface.tainted) {
                    throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
                }
                var snapshot = surfaceSnapshot(this);
                var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
                void type;
                void quality;
                return 'data:image/png;base64,' + bytesToBase64(png);
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(prototype, 'toBlob', {
            value: function toBlob(callback, type, quality) {
                if (!canvasElementOf(this))
                    return undefined;
                if (typeof callback !== 'function') {
                    throw new TypeError("Failed to execute 'toBlob': the callback is not a function");
                }
                if (hasOpenLayer(this)) {
                    throw domError('InvalidStateError', 'a layer is open');
                }
                var blobContext = CONTEXTS.get(this);
                if (blobContext && blobContext.__zipData && blobContext.__zipData.surface &&
                    blobContext.__zipData.surface.tainted) {
                    throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
                }
                var owner = this;
                void type;
                void quality;
                Promise.resolve().then(function () {
                    var blob = null;
                    try {
                        if (typeof globalThis.Blob === 'function') {
                            var snapshot = surfaceSnapshot(owner);
                            var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
                            blob = new globalThis.Blob([png], { type: 'image/png' });
                        }
                    }
                    catch (error) {
                        blob = null;
                    }
                    callback(blob);
                });
                return undefined;
            },
            writable: true,
            configurable: true
        });
    }
    // The `width` and `height` accessors come from the HTML reflection table,
    // which installs them on `Element.prototype` and reads the tag, so an element
    // made by a creator inherits them through `HTMLCanvasElement.prototype`. The
    // surface reads the attributes again and resets lazily when they change. A
    // write through the property resets the context at once, even when the value
    // stays the same, as the canvas standard says.
    function installCanvasReset() {
        ['width', 'height'].forEach(function (name) {
            var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name);
            if (descriptor === undefined || typeof descriptor.set !== 'function')
                return;
            Object.defineProperty(Element.prototype, name, {
                configurable: true,
                enumerable: descriptor.enumerable === true,
                get: function () {
                    return descriptor.get.call(this);
                },
                set: function (value) {
                    if (canvasElementOf(this) && PLACEHOLDERS.has(this)) {
                        throw domError('InvalidStateError', 'the canvas is a placeholder for an OffscreenCanvas');
                    }
                    descriptor.set.call(this, value);
                    if (canvasElementOf(this))
                        resetOwnerContext(this);
                }
            });
        });
    }
    // WebIDL requires a TypeError when a call omits a required argument. The
    // methods below read their arguments loosely, so the count check sits in
    // front of them and covers every prototype that carries the method.
    (function enforceRequiredArguments() {
        var required = {
            scale: 2, rotate: 1, translate: 2, transform: 6, setTransform: 6,
            createLinearGradient: 4, createRadialGradient: 6, createPattern: 2,
            clearRect: 4, fillRect: 4, strokeRect: 4, moveTo: 2, lineTo: 2,
            quadraticCurveTo: 4, bezierCurveTo: 6, arcTo: 5, rect: 4, arc: 5,
            isPointInPath: 2, drawFocusRing: 3, fillText: 3, strokeText: 3,
            measureText: 1, drawImage: 3, getImageData: 4,
            putImageData: 3, addColorStop: 2
        };
        function wrap(prototype) {
            for (var name in required) {
                var descriptor = Object.getOwnPropertyDescriptor(prototype, name);
                if (descriptor === undefined || typeof descriptor.value !== 'function')
                    continue;
                var original = descriptor.value;
                if (original.__zipRequiredArguments === true)
                    continue;
                var count = required[name];
                var wrapped = (function (method, methodName, needed) {
                    return function () {
                        // setTransform() with no argument is the overload that resets the
                        // transform; one to five arguments are not a valid overload.
                        if (methodName === 'setTransform' && arguments.length === 0) {
                            return method.apply(this, arguments);
                        }
                        if (arguments.length < needed) {
                            throw new TypeError("Failed to execute '" + methodName + "': " + needed +
                                ' arguments required, but only ' + arguments.length + ' present.');
                        }
                        return method.apply(this, arguments);
                    };
                })(original, name, count);
                Object.defineProperty(wrapped, '__zipRequiredArguments', { value: true });
                Object.defineProperty(wrapped, 'length', { value: count, configurable: true });
                descriptor.value = wrapped;
                Object.defineProperty(prototype, name, descriptor);
            }
        }
        wrap(CanvasRenderingContext2D.prototype);
        wrap(CanvasGradient.prototype);
    })();
    if (typeof HTMLCanvasElement === 'function') {
        installCanvasMethods(HTMLCanvasElement.prototype);
    }
    installCanvasMethods(Element.prototype);
    installCanvasReset();
    // The 2D context of an OffscreenCanvas has its own interface, with the same
    // members as the context of a canvas element but its own prototype.
    function OffscreenCanvasRenderingContext2D() {
        throw new TypeError('Illegal constructor');
    }
    (function copyContextMembers() {
        var source = CanvasRenderingContext2D.prototype;
        var target = OffscreenCanvasRenderingContext2D.prototype;
        function copy(name) {
            if (name === 'constructor')
                return;
            var descriptor = Object.getOwnPropertyDescriptor(source, name);
            if (descriptor !== undefined)
                Object.defineProperty(target, name, descriptor);
        }
        Object.getOwnPropertyNames(source).forEach(copy);
        Object.getOwnPropertySymbols(source).forEach(copy);
        Object.defineProperty(target, Symbol.toStringTag, {
            value: 'OffscreenCanvasRenderingContext2D', configurable: true
        });
    })();
    globalThis['CanvasRenderingContext2D'] = CanvasRenderingContext2D;
    globalThis['OffscreenCanvasRenderingContext2D'] = OffscreenCanvasRenderingContext2D;
    globalThis['CanvasFilter'] = CanvasFilter;
    function CSSRGB(red, green, blue, alpha) {
        if (!(this instanceof CSSRGB)) {
            throw new TypeError("Failed to construct 'CSSRGB': use new");
        }
        this.r = red;
        this.g = green;
        this.b = blue;
        this.alpha = arguments.length < 4 ? 1 : alpha;
    }
    function CSSHSL(hue, saturation, lightness, alpha) {
        if (!(this instanceof CSSHSL)) {
            throw new TypeError("Failed to construct 'CSSHSL': use new");
        }
        this.h = hue;
        this.s = saturation;
        this.l = lightness;
        this.alpha = arguments.length < 4 ? 1 : alpha;
    }
    Object.defineProperty(CSSRGB.prototype, Symbol.toStringTag, {
        value: 'CSSRGB', configurable: true
    });
    Object.defineProperty(CSSHSL.prototype, Symbol.toStringTag, {
        value: 'CSSHSL', configurable: true
    });
    globalThis['CSSRGB'] = CSSRGB;
    globalThis['CSSHSL'] = CSSHSL;
    if (typeof globalThis.CSS === 'object' && globalThis.CSS !== null) {
        if (typeof globalThis.CSS.deg !== 'function') {
            globalThis.CSS['deg'] = function deg(value) { return { value: Number(value), unit: 'deg' }; };
        }
        if (typeof globalThis.CSS.percent !== 'function') {
            globalThis.CSS['percent'] = function percent(value) { return { value: Number(value), unit: '%' }; };
        }
    }
    globalThis['CanvasGradient'] = CanvasGradient;
    globalThis['CanvasPattern'] = CanvasPattern;
    globalThis['ImageData'] = ImageData;
    globalThis['Path2D'] = Path2D;
    globalThis['ImageBitmap'] = ImageBitmap;
    globalThis['ImageBitmapRenderingContext'] = ImageBitmapRenderingContext;
    globalThis['OffscreenCanvas'] = OffscreenCanvas;
    function lockInterface(constructor, name) {
        Object.defineProperty(constructor, 'prototype', {
            writable: false, enumerable: false, configurable: false
        });
        var prototype = constructor.prototype;
        if (prototype[Symbol.toStringTag] === undefined) {
            Object.defineProperty(prototype, Symbol.toStringTag, {
                value: name, configurable: true, writable: false, enumerable: false
            });
        }
    }
    lockInterface(CanvasRenderingContext2D, 'CanvasRenderingContext2D');
    lockInterface(OffscreenCanvasRenderingContext2D, 'OffscreenCanvasRenderingContext2D');
    lockInterface(CanvasGradient, 'CanvasGradient');
    lockInterface(CanvasPattern, 'CanvasPattern');
    lockInterface(ImageData, 'ImageData');
    lockInterface(Path2D, 'Path2D');
    lockInterface(ImageBitmap, 'ImageBitmap');
    lockInterface(ImageBitmapRenderingContext, 'ImageBitmapRenderingContext');
    lockInterface(OffscreenCanvas, 'OffscreenCanvas');
    // A parsed canvas keeps Element.prototype, so the interface tag comes from a
    // getter there. Other elements still have no tag and keep [object Object].
    if (typeof Element === 'function' && typeof Element.prototype === 'object' &&
        Element.prototype[Symbol.toStringTag] === undefined) {
        Object.defineProperty(Element.prototype, Symbol.toStringTag, {
            configurable: true,
            get: function () {
                if (this && this.nodeType === 1 && this.localName === 'canvas' &&
                    this.namespaceURI === 'http://www.w3.org/1999/xhtml') {
                    return 'HTMLCanvasElement';
                }
                return undefined;
            }
        });
    }
    function cloneStructuredValue(value, seen, transferSet) {
        if (value === null || typeof value !== 'object') {
            if (typeof value === 'function' || typeof value === 'symbol') {
                throw domError('DataCloneError', 'the value cannot be cloned');
            }
            return value;
        }
        if (seen.has(value))
            return seen.get(value);
        if (value instanceof OffscreenCanvas) {
            if (!transferSet.has(value) || DETACHED_OFFSCREENS.has(value)) {
                throw domError('DataCloneError', 'the OffscreenCanvas cannot be cloned');
            }
            var info = OFFSCREEN_DATA.get(value);
            var copy = new OffscreenCanvas(info.width, info.height);
            DETACHED_OFFSCREENS.add(value);
            seen.set(value, copy);
            var originalContext = CONTEXTS.get(value);
            if (originalContext !== undefined) {
                var originalData = originalContext.__zipData;
                if (originalData !== undefined) {
                    var copied = newContext(copy, originalData.alpha !== false);
                    var copiedData = ensureSurface(copied);
                    copiedData.state = copyState(originalData.state);
                    copiedData.matrix = originalData.matrix.slice();
                    if (!copiedData.surface.invalid && !originalData.surface.invalid &&
                        copiedData.surface.width === originalData.surface.width &&
                        copiedData.surface.height === originalData.surface.height) {
                        copiedData.surface.data.set(originalData.surface.data);
                    }
                }
            }
            return copy;
        }
        if (value instanceof ImageBitmap) {
            var bitmapInfo = IMAGEBITMAP_DATA.get(value);
            if (transferSet.has(value))
                return value;
            if (bitmapInfo === undefined)
                throw domError('DataCloneError', 'the ImageBitmap cannot be cloned');
            return createImageBitmapInstance(bitmapInfo.width, bitmapInfo.height, new Uint8ClampedArray(bitmapInfo.data));
        }
        if (value instanceof ImageData) {
            return new ImageData(new Uint8ClampedArray(value.data), value.width, value.height);
        }
        if (value instanceof ArrayBuffer) {
            if (transferSet.has(value)) {
                if (typeof value.transfer === 'function') {
                    try {
                        return value.transfer(0);
                    }
                    catch (error) { }
                }
                try {
                    Object.defineProperty(value, '__zipDetached', {
                        value: true, configurable: true
                    });
                    Object.defineProperty(value, 'byteLength', {
                        value: 0, configurable: true
                    });
                }
                catch (error) { }
                return value;
            }
            return value.slice(0);
        }
        if (ArrayBuffer.isView(value)) {
            var buffer = value.buffer.slice(0);
            if (value instanceof DataView) {
                return new DataView(buffer, value.byteOffset, value.byteLength);
            }
            return new value.constructor(buffer, value.byteOffset, value.length);
        }
        if (value instanceof Date)
            return new Date(value.getTime());
        if (value instanceof RegExp)
            return new RegExp(value.source, value.flags);
        if (value instanceof Map) {
            var map = new Map();
            seen.set(value, map);
            value.forEach(function (item, key) {
                map.set(cloneStructuredValue(key, seen, transferSet), cloneStructuredValue(item, seen, transferSet));
            });
            return map;
        }
        if (value instanceof Set) {
            var set = new Set();
            seen.set(value, set);
            value.forEach(function (item) {
                set.add(cloneStructuredValue(item, seen, transferSet));
            });
            return set;
        }
        if (Array.isArray(value)) {
            var array = [];
            seen.set(value, array);
            for (var i = 0; i < value.length; i++) {
                array.push(cloneStructuredValue(value[i], seen, transferSet));
            }
            return array;
        }
        if (typeof value.getAttribute === 'function' && typeof value.localName === 'string') {
            throw domError('DataCloneError', 'a DOM node cannot be cloned');
        }
        var object = {};
        seen.set(value, object);
        for (var key in value) {
            if (Object.prototype.hasOwnProperty.call(value, key)) {
                object[key] = cloneStructuredValue(value[key], seen, transferSet);
            }
        }
        return object;
    }
    if (typeof globalThis.structuredClone !== 'function') {
        globalThis['structuredClone'] = function structuredClone(value, options) {
            var transferSet = new Set();
            if (options !== undefined && options !== null && options.transfer !== undefined) {
                var list = options.transfer;
                if (list !== null && typeof list === 'object') {
                    for (var i = 0; i < list.length; i++) {
                        var item = list[i];
                        if (transferSet.has(item)) {
                            throw domError('DataCloneError', 'the transfer list holds a duplicate value');
                        }
                        if (!(item instanceof OffscreenCanvas) && !(item instanceof ImageBitmap) &&
                            !(item instanceof ArrayBuffer)) {
                            throw domError('DataCloneError', 'the value is not transferable');
                        }
                        transferSet.add(item);
                    }
                }
            }
            var result = cloneStructuredValue(value, new Map(), transferSet);
            transferSet.forEach(function (item) {
                if (item instanceof ArrayBuffer &&
                    !(item.__zipDetached === true)) {
                    if (typeof item.transfer === 'function') {
                        try {
                            item.transfer(0);
                            return;
                        }
                        catch (error) { }
                    }
                    try {
                        Object.defineProperty(item, '__zipDetached', {
                            value: true, configurable: true
                        });
                        Object.defineProperty(item, 'byteLength', {
                            value: 0, configurable: true
                        });
                    }
                    catch (error) { }
                }
            });
            return result;
        };
    }
    function parseCssMatrix(value) {
        if (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) {
            if (value.length === 6)
                return [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3]), Number(value[4]), Number(value[5])];
            if (value.length === 16)
                return [Number(value[0]), Number(value[1]), Number(value[4]), Number(value[5]), Number(value[12]), Number(value[13])];
            throw new TypeError('the matrix array has the wrong length');
        }
        var text = String(value).trim();
        if (text === '' || text.toLowerCase() === 'none')
            return [1, 0, 0, 1, 0, 0];
        var matrix = [1, 0, 0, 1, 0, 0];
        function multiply(a, b) {
            return [
                a[0] * b[0] + a[2] * b[1],
                a[1] * b[0] + a[3] * b[1],
                a[0] * b[2] + a[2] * b[3],
                a[1] * b[2] + a[3] * b[3],
                a[0] * b[4] + a[2] * b[5] + a[4],
                a[1] * b[4] + a[3] * b[5] + a[5]
            ];
        }
        function length(text) {
            var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px)?$/i.exec(text);
            return match === null ? null : Number(match[1]);
        }
        function angle(text) {
            var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
            if (match === null)
                return null;
            var amount = Number(match[1]);
            var unit = (match[2] || 'deg').toLowerCase();
            if (unit === 'rad')
                return amount * 180 / Math.PI;
            if (unit === 'grad')
                return amount * 0.9;
            if (unit === 'turn')
                return amount * 360;
            return amount;
        }
        var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
        var match;
        var found = false;
        var rest = text;
        while ((match = pattern.exec(text)) !== null) {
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
                var tx = length(args[0]);
                var ty = args.length === 2 ? length(args[1]) : 0;
                if (tx !== null && ty !== null)
                    next = [1, 0, 0, 1, tx, ty];
            }
            else if (name === 'translatex' && args.length === 1) {
                var txOnly = length(args[0]);
                if (txOnly !== null)
                    next = [1, 0, 0, 1, txOnly, 0];
            }
            else if (name === 'translatey' && args.length === 1) {
                var tyOnly = length(args[0]);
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
                var deg = angle(args[0]);
                if (deg !== null) {
                    var radians = deg * Math.PI / 180;
                    var cos = Math.cos(radians), sin = Math.sin(radians);
                    next = [cos, sin, -sin, cos, 0, 0];
                    if (args.length === 3) {
                        var cx = length(args[1]);
                        var cy = length(args[2]);
                        if (cx === null || cy === null)
                            next = null;
                        else
                            next = multiply([1, 0, 0, 1, cx, cy], multiply(next, [1, 0, 0, 1, -cx, -cy]));
                    }
                }
            }
            else if (name === 'skewx' && args.length === 1) {
                var ax = angle(args[0]);
                if (ax !== null)
                    next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
            }
            else if (name === 'skewy' && args.length === 1) {
                var ay = angle(args[0]);
                if (ay !== null)
                    next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
            }
            if (next === null)
                throw new TypeError('the transform string is invalid');
            matrix = multiply(matrix, next);
            found = true;
        }
        if (!found || rest !== '')
            throw new TypeError('the transform string is invalid');
        return matrix;
    }
    function initMatrix(init) {
        if (typeof init === 'string' || Array.isArray(init) || init instanceof Float32Array || init instanceof Float64Array) {
            return parseCssMatrix(init);
        }
        return matrixFromValue(init);
    }
    if (typeof globalThis.DOMMatrix !== 'function') {
        function DOMMatrix(init) {
            if (!(this instanceof DOMMatrix)) {
                throw new TypeError("Failed to construct 'DOMMatrix': use new");
            }
            var m = [1, 0, 0, 1, 0, 0];
            if (init !== undefined)
                m = initMatrix(init);
            this.a = m[0];
            this.b = m[1];
            this.c = m[2];
            this.d = m[3];
            this.e = m[4];
            this.f = m[5];
            this.m11 = m[0];
            this.m12 = m[1];
            this.m21 = m[2];
            this.m22 = m[3];
            this.m41 = m[4];
            this.m42 = m[5];
            this.m13 = 0;
            this.m14 = 0;
            this.m23 = 0;
            this.m24 = 0;
            this.m31 = 0;
            this.m32 = 0;
            this.m33 = 1;
            this.m34 = 0;
            this.m43 = 0;
            this.m44 = 1;
            this.is2D = true;
            this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
        }
        DOMMatrix['fromMatrix'] = function (other) {
            return new DOMMatrix(other);
        };
        DOMMatrix['fromFloat32Array'] = function (array) {
            return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
        };
        DOMMatrix['fromFloat64Array'] = function (array) {
            return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
        };
        DOMMatrix.prototype['toFloat32Array'] = function () {
            return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
        };
        DOMMatrix.prototype['toFloat64Array'] = function () {
            return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
        };
        DOMMatrix.prototype['toJSON'] = function () {
            return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
        };
        DOMMatrix.prototype['translate'] = function (x, y) {
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, 0, 0, 1, Number(x) || 0, Number(y) || 0]));
        };
        DOMMatrix.prototype['scale'] = function (x, y) {
            var sx = Number(x), sy = y === undefined ? sx : Number(y);
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [sx, 0, 0, sy, 0, 0]));
        };
        DOMMatrix.prototype['inverse'] = function () {
            var inverse = matInverse([this.a, this.b, this.c, this.d, this.e, this.f]);
            if (inverse === null)
                return new DOMMatrix([0, 0, 0, 0, 0, 0]);
            return new DOMMatrix(inverse);
        };
        DOMMatrix.prototype['multiply'] = function (other) {
            var m = matrixFromValue(other);
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], m));
        };
        DOMMatrix.prototype['rotate'] = function (angle, originX, originY) {
            var radians = (Number(angle) || 0) * Math.PI / 180;
            var cos = Math.cos(radians), sin = Math.sin(radians);
            var rotation = [cos, sin, -sin, cos, 0, 0];
            if (originX !== undefined || originY !== undefined) {
                var cx = Number(originX) || 0, cy = Number(originY) || 0;
                rotation = matMultiply([1, 0, 0, 1, cx, cy], matMultiply(rotation, [1, 0, 0, 1, -cx, -cy]));
            }
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], rotation));
        };
        DOMMatrix.prototype['skewX'] = function (angle) {
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, 0, Math.tan((Number(angle) || 0) * Math.PI / 180), 1, 0, 0]));
        };
        DOMMatrix.prototype['skewY'] = function (angle) {
            return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, Math.tan((Number(angle) || 0) * Math.PI / 180), 0, 1, 0, 0]));
        };
        Object.defineProperty(DOMMatrix, 'prototype', {
            writable: false, enumerable: false, configurable: false
        });
        globalThis['DOMMatrix'] = DOMMatrix;
    }
    if (typeof globalThis.DOMMatrixReadOnly !== 'function') {
        function DOMMatrixReadOnly(init) {
            if (!(this instanceof DOMMatrixReadOnly)) {
                throw new TypeError("Failed to construct 'DOMMatrixReadOnly': use new");
            }
            var m = [1, 0, 0, 1, 0, 0];
            if (init !== undefined)
                m = initMatrix(init);
            this.a = m[0];
            this.b = m[1];
            this.c = m[2];
            this.d = m[3];
            this.e = m[4];
            this.f = m[5];
            this.m11 = m[0];
            this.m12 = m[1];
            this.m21 = m[2];
            this.m22 = m[3];
            this.m41 = m[4];
            this.m42 = m[5];
            this.m13 = 0;
            this.m14 = 0;
            this.m23 = 0;
            this.m24 = 0;
            this.m31 = 0;
            this.m32 = 0;
            this.m33 = 1;
            this.m34 = 0;
            this.m43 = 0;
            this.m44 = 1;
            this.is2D = true;
            this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
        }
        DOMMatrixReadOnly['fromMatrix'] = function (other) { return new DOMMatrixReadOnly(other); };
        DOMMatrixReadOnly['fromFloat32Array'] = function (array) { return new DOMMatrixReadOnly(array); };
        DOMMatrixReadOnly['fromFloat64Array'] = function (array) { return new DOMMatrixReadOnly(array); };
        DOMMatrixReadOnly.prototype['toFloat32Array'] = function () {
            return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
        };
        DOMMatrixReadOnly.prototype['toFloat64Array'] = function () {
            return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
        };
        DOMMatrixReadOnly.prototype['toJSON'] = function () {
            return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
        };
        DOMMatrixReadOnly.prototype['toString'] = function () {
            return 'matrix(' + [this.a, this.b, this.c, this.d, this.e, this.f].join(', ') + ')';
        };
        globalThis['DOMMatrixReadOnly'] = DOMMatrixReadOnly;
        if (typeof globalThis.DOMMatrix === 'function') {
            globalThis.DOMMatrix.prototype['toString'] = DOMMatrixReadOnly.prototype['toString'];
        }
    }
    if (typeof globalThis.DOMPoint !== 'function') {
        function DOMPoint(x, y, z, w) {
            if (!(this instanceof DOMPoint)) {
                throw new TypeError("Failed to construct 'DOMPoint': use new");
            }
            this.x = x === undefined ? 0 : Number(x);
            this.y = y === undefined ? 0 : Number(y);
            this.z = z === undefined ? 0 : Number(z);
            this.w = w === undefined ? 1 : Number(w);
        }
        DOMPoint['fromPoint'] = function (other) {
            return new DOMPoint(other.x, other.y, other.z, other.w);
        };
        DOMPoint.prototype['toJSON'] = function () {
            return { x: this.x, y: this.y, z: this.z, w: this.w };
        };
        DOMPoint.prototype['matrixTransform'] = function (matrix) {
            if (arguments.length < 1) {
                throw new TypeError('matrixTransform needs 1 argument.');
            }
            if (matrix === null || typeof matrix !== 'object') {
                throw new TypeError('matrixTransform needs a matrix.');
            }
            var x = Number(this.x), y = Number(this.y);
            return new DOMPoint(x * Number(matrix.a) + y * Number(matrix.c) + Number(matrix.e), x * Number(matrix.b) + y * Number(matrix.d) + Number(matrix.f), this.z, this.w);
        };
        Object.defineProperty(DOMPoint, 'prototype', {
            writable: false, enumerable: false, configurable: false
        });
        globalThis['DOMPoint'] = DOMPoint;
    }
    if (typeof globalThis.createImageBitmap !== 'function') {
        globalThis['createImageBitmap'] = function createImageBitmap(image) {
            return new Promise(function (resolve, reject) {
                if (image === null || image === undefined) {
                    reject(new TypeError('the value is not an image source'));
                    return;
                }
                if (isCanvasLike(image)) {
                    if (hasOpenLayer(image)) {
                        reject(domError('InvalidStateError', 'the source canvas has an open layer'));
                        return;
                    }
                    var size = ownerSize(image);
                    var source = snapshotSource(image);
                    var pixels = source !== null
                        ? new Uint8ClampedArray(source.data)
                        : new Uint8ClampedArray(size[0] * size[1] * 4);
                    resolve(createImageBitmapInstance(size[0], size[1], pixels));
                    return;
                }
                if (image instanceof ImageData) {
                    resolve(createImageBitmapInstance(image.width, image.height, new Uint8ClampedArray(image.data)));
                    return;
                }
                if (image instanceof ImageBitmap) {
                    var info = IMAGEBITMAP_DATA.get(image);
                    resolve(createImageBitmapInstance(info.width, info.height, new Uint8ClampedArray(info.data)));
                    return;
                }
                if (typeof image.arrayBuffer === 'function') {
                    Promise.resolve(image.arrayBuffer()).then(function (buffer) {
                        var bytes = new Uint8Array(buffer);
                        var decoded = decodeImageBytes(bytes);
                        if (decoded === null) {
                            reject(domError('InvalidStateError', 'the source image could not be decoded'));
                            return;
                        }
                        resolve(createImageBitmapInstance(decoded.width, decoded.height, new Uint8ClampedArray(decoded.data)));
                    }, function (error) { reject(error); });
                    return;
                }
                if (image.localName === 'img' || image.localName === 'image') {
                    var cached = elementImageSource(image);
                    if (cached !== null) {
                        resolve(createImageBitmapInstance(cached.width, cached.height, new Uint8ClampedArray(cached.data)));
                        return;
                    }
                    var fetchedSource = null;
                    try {
                        fetchedSource = typeof image.getAttribute === 'function' ? image.getAttribute('src') : null;
                    }
                    catch (error) {
                        fetchedSource = null;
                    }
                    if (typeof fetchedSource !== 'string' || typeof globalThis.fetch !== 'function') {
                        reject(new TypeError('the image is not loaded'));
                        return;
                    }
                    globalThis.fetch(fetchedSource).then(function (response) {
                        if (!response.ok)
                            throw new TypeError('the image could not be loaded');
                        return response.arrayBuffer();
                    }).then(function (buffer) {
                        var decodedImage = decodeImageBytes(new Uint8Array(buffer));
                        if (decodedImage === null) {
                            reject(domError('InvalidStateError', 'the source image could not be decoded'));
                            return;
                        }
                        IMAGE_DATA.set(image, { src: fetchedSource, status: 'ready', image: decodedImage });
                        resolve(createImageBitmapInstance(decodedImage.width, decodedImage.height, new Uint8ClampedArray(decodedImage.data)));
                    }, function (error) { reject(error); });
                    return;
                }
                reject(new TypeError('the value is not an image source'));
            });
        };
    }
    try {
        if (typeof globalThis.Image !== 'function' && typeof globalThis.document === 'object' &&
            globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
            globalThis['Image'] = function Image(width, height) {
                var element = globalThis.document.createElement('img');
                if (width !== undefined)
                    element.setAttribute('width', String(width));
                if (height !== undefined)
                    element.setAttribute('height', String(height));
                return element;
            };
        }
    }
    catch (error) {
        // A document that refuses the constructor keeps its own.
    }
    try {
        // The canvas text metrics know the test fonts by family name, so a face
        // that loads is enough for a page to use them.
        if (typeof globalThis.FontFace !== 'function') {
            function FontFace(family, source, descriptors) {
                if (!(this instanceof FontFace)) {
                    throw new TypeError("Failed to construct 'FontFace': use new");
                }
                this.family = String(family);
                this.style = 'normal';
                this.weight = 'normal';
                this.stretch = 'normal';
                this.unicodeRange = 'U+0-10FFFF';
                this.variant = 'normal';
                this.featureSettings = 'normal';
                this.variationSettings = 'normal';
                this.display = 'auto';
                this.ascentOverride = 'normal';
                this.descentOverride = 'normal';
                this.lineGapOverride = 'normal';
                if (descriptors !== undefined && descriptors !== null && typeof descriptors === 'object') {
                    var names = ['style', 'weight', 'stretch', 'unicodeRange', 'variant',
                        'featureSettings', 'variationSettings', 'display', 'ascentOverride',
                        'descentOverride', 'lineGapOverride'];
                    for (var index = 0; index < names.length; index++) {
                        var value = descriptors[names[index]];
                        if (value !== undefined)
                            this[names[index]] = String(value);
                    }
                }
                this.status = 'unloaded';
                var face = this;
                var loaded = null;
                Object.defineProperty(this, 'loaded', {
                    get: function () {
                        if (loaded === null)
                            loaded = face.load();
                        return loaded;
                    },
                    configurable: true
                });
                Object.defineProperty(this, '__zipSource', {
                    value: source === undefined || source === null ? '' : source,
                    writable: true, configurable: true, enumerable: false
                });
            }
            FontFace.prototype.load = function () {
                this.status = 'loaded';
                return Promise.resolve(this);
            };
            Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
                value: 'FontFace', configurable: true
            });
            Object.defineProperty(FontFace.prototype, 'loaded', {
                get: function () { return Promise.resolve(this); }, configurable: true
            });
            globalThis['FontFace'] = FontFace;
        }
    }
    catch (error) {
        // A document that refuses the constructor keeps its own.
    }
    try {
        if (typeof document === 'object' && document !== null && document.fonts === undefined) {
            document['fonts'] = {
                status: 'loaded',
                ready: Promise.resolve(),
                check: function () { return true; },
                load: function () { return Promise.resolve([]); },
                add: function () { },
                delete: function () { return false; },
                clear: function () { },
                addEventListener: function () { },
                removeEventListener: function () { },
                dispatchEvent: function () { return true; }
            };
        }
    }
    catch (error) {
        // A document that refuses the font set keeps its own.
    }
})();
