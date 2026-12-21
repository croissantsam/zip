// Parsing and selection of the image sources of an `img` element: the `srcset`
// attribute, the `sizes` attribute, the `picture` element and `currentSrc`.
// The image loading itself lives in `connection.rs`; this module only decides
// which URL the element selects.
function isAsciiWhitespace(c) {
    return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
}
function asciiLower(text) {
    return String(text).replace(/[A-Z]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) + 32);
    });
}
function trimAsciiWhitespace(text) {
    var start = 0;
    var end = text.length;
    while (start < end && isAsciiWhitespace(text[start]))
        start++;
    while (end > start && isAsciiWhitespace(text[end - 1]))
        end--;
    return text.slice(start, end);
}
// --- srcset ---
function validInteger(text) {
    if (text.length === 0)
        return false;
    for (var index = 0; index < text.length; index++) {
        var code = text.charCodeAt(index);
        if (code < 48 || code > 57)
            return false;
    }
    return true;
}
function parseDescriptorNumber(text) {
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
        return null;
    }
    var value = Number(text);
    if (!isFinite(value) && value !== Infinity)
        return null;
    return value;
}
function parseSrcsetAttribute(input) {
    var text = String(input);
    var length = text.length;
    var position = 0;
    var candidates = [];
    while (position < length) {
        while (position < length &&
            (isAsciiWhitespace(text[position]) || text[position] === ',')) {
            position++;
        }
        if (position >= length)
            break;
        var start = position;
        while (position < length && !isAsciiWhitespace(text[position]))
            position++;
        var url = text.slice(start, position);
        var descriptors = [];
        if (url.endsWith(',')) {
            url = url.replace(/,+$/, '');
        }
        else {
            while (position < length && isAsciiWhitespace(text[position]))
                position++;
            var current = '';
            var state = 'in descriptor';
            while (true) {
                var c = position < length ? text[position] : null;
                if (state === 'in descriptor') {
                    if (c === null) {
                        if (current !== '')
                            descriptors.push(current);
                        break;
                    }
                    if (isAsciiWhitespace(c)) {
                        if (current !== '') {
                            descriptors.push(current);
                            current = '';
                            state = 'after descriptor';
                        }
                        position++;
                    }
                    else if (c === ',') {
                        position++;
                        if (current !== '')
                            descriptors.push(current);
                        break;
                    }
                    else if (c === '(') {
                        current += c;
                        state = 'in parens';
                        position++;
                    }
                    else {
                        current += c;
                        position++;
                    }
                }
                else if (state === 'in parens') {
                    if (c === null) {
                        descriptors.push(current);
                        break;
                    }
                    current += c;
                    if (c === ')')
                        state = 'in descriptor';
                    position++;
                }
                else {
                    if (c === null)
                        break;
                    if (isAsciiWhitespace(c)) {
                        position++;
                    }
                    else {
                        state = 'in descriptor';
                    }
                }
            }
        }
        var width = null;
        var density = null;
        var height = null;
        var error = false;
        for (var index = 0; index < descriptors.length && !error; index++) {
            var descriptor = descriptors[index];
            var last = descriptor[descriptor.length - 1];
            var head = descriptor.slice(0, -1);
            if (last === 'w') {
                if (!validInteger(head)) {
                    error = true;
                    break;
                }
                var value = parseInt(head, 10);
                if (value === 0) {
                    error = true;
                    break;
                }
                if (width !== null || density !== null) {
                    error = true;
                    break;
                }
                width = value;
            }
            else if (last === 'x') {
                var number = parseDescriptorNumber(head);
                if (number === null || number < 0) {
                    error = true;
                    break;
                }
                if (width !== null || density !== null || height !== null) {
                    error = true;
                    break;
                }
                density = number;
            }
            else if (last === 'h') {
                if (!validInteger(head)) {
                    error = true;
                    break;
                }
                var tall = parseInt(head, 10);
                if (tall === 0) {
                    error = true;
                    break;
                }
                if (height !== null || density !== null) {
                    error = true;
                    break;
                }
                height = tall;
            }
            else {
                error = true;
            }
        }
        if (height !== null && width === null)
            error = true;
        if (!error) {
            candidates.push({ url: url, width: width, density: density, height: height });
        }
    }
    return candidates;
}
// --- CSS tokenizer subset for `sizes` and media conditions ---
function isDigit(c) {
    return c >= '0' && c <= '9';
}
function isNameStart(c) {
    if (c === undefined)
        return false;
    var code = c.charCodeAt(0);
    if (code >= 65 && code <= 90)
        return true;
    if (code >= 97 && code <= 122)
        return true;
    if (code === 95)
        return true;
    if (code >= 128)
        return true;
    return c === '\\';
}
function isNameChar(c) {
    if (isNameStart(c))
        return true;
    if (isDigit(c))
        return true;
    return c === '-';
}
function startsNumber(input, index) {
    var c = input[index];
    if (c === '+' || c === '-') {
        var next = input[index + 1];
        if (next === undefined)
            return false;
        if (isDigit(next))
            return true;
        return next === '.' && isDigit(input[index + 2]);
    }
    if (c === '.')
        return isDigit(input[index + 1]);
    return isDigit(c);
}
function readCssString(input, index) {
    var quote = input[index];
    var value = '';
    var at = index + 1;
    while (at < input.length) {
        var c = input[at];
        if (c === quote)
            return { value: value, next: at + 1 };
        if (c === '\\' && at + 1 < input.length) {
            value += input[at + 1];
            at += 2;
            continue;
        }
        if (c === '\n')
            return { value: value, next: at };
        value += c;
        at++;
    }
    return { value: value, next: at };
}
function readCssIdent(input, index) {
    var raw = '';
    var at = index;
    var value = '';
    while (at < input.length) {
        var c = input[at];
        if (c === '\\' && at + 1 < input.length) {
            var next = input[at + 1];
            if (next === '\n')
                break;
            if (/[0-9a-fA-F]/.test(next)) {
                var hex = '';
                at++;
                while (at < input.length && hex.length < 6 && /[0-9a-fA-F]/.test(input[at])) {
                    hex += input[at];
                    at++;
                }
                if (at < input.length && isAsciiWhitespace(input[at]))
                    at++;
                var codePoint = parseInt(hex, 16);
                value += String.fromCodePoint(codePoint);
                raw += '\\' + hex;
                continue;
            }
            raw += c + next;
            if (next !== '\n')
                value += next;
            at += 2;
            continue;
        }
        if (!isNameChar(c))
            break;
        raw += c;
        value += c;
        at++;
    }
    return { raw: raw, value: value, next: at };
}
function readCssBlock(input, index) {
    var open = input[index];
    var close = open === '(' ? ')' : open === '[' ? ']' : '}';
    var depth = 1;
    var at = index + 1;
    var start = at;
    var tokens = [];
    while (at < input.length) {
        var c = input[at];
        if (c === '"' || c === "'") {
            at = readCssString(input, at).next;
            continue;
        }
        if (c === '/' && input[at + 1] === '*') {
            var end = input.indexOf('*/', at + 2);
            at = end < 0 ? input.length : end + 2;
            continue;
        }
        if (c === '\\' && at + 1 < input.length) {
            at += 2;
            continue;
        }
        if (c === open)
            depth++;
        else if (c === close) {
            depth--;
            if (depth === 0) {
                var inner = input.slice(start, at);
                return {
                    raw: inner,
                    tokens: cssTokens(inner),
                    next: at + 1
                };
            }
        }
        at++;
    }
    var rest = input.slice(start);
    return { raw: rest, tokens: cssTokens(rest), next: input.length };
}
function cssTokens(input) {
    var tokens = [];
    var index = 0;
    var length = input.length;
    while (index < length) {
        var c = input[index];
        if (isAsciiWhitespace(c)) {
            while (index < length && isAsciiWhitespace(input[index]))
                index++;
            tokens.push({ kind: 'ws' });
            continue;
        }
        if (c === '/' && input[index + 1] === '*') {
            var end = input.indexOf('*/', index + 2);
            index = end < 0 ? length : end + 2;
            continue;
        }
        if (c === ',') {
            tokens.push({ kind: 'comma' });
            index++;
            continue;
        }
        if (c === '"' || c === "'") {
            var string = readCssString(input, index);
            tokens.push({ kind: 'string', value: string.value });
            index = string.next;
            continue;
        }
        if (c === '(' || c === '[' || c === '{') {
            var block = readCssBlock(input, index);
            tokens.push({ kind: 'block', open: c, tokens: block.tokens, raw: block.raw });
            index = block.next;
            continue;
        }
        if (c === ')' || c === ']' || c === '}') {
            tokens.push({ kind: 'close', value: c });
            index++;
            continue;
        }
        if (startsNumber(input, index)) {
            var match = /^[+-]?(?:\d+\.\d+|\d+|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(index));
            var lexeme = match[0];
            var number = Number(lexeme);
            index += lexeme.length;
            if (input[index] === '%') {
                tokens.push({ kind: 'percentage', number: number });
                index++;
                continue;
            }
            if (isNameStart(input[index])) {
                var unit = readCssIdent(input, index);
                tokens.push({ kind: 'dimension', number: number, unit: asciiLower(unit.value) });
                index = unit.next;
                continue;
            }
            tokens.push({ kind: 'number', number: number });
            continue;
        }
        if (isNameStart(c)) {
            var ident = readCssIdent(input, index);
            index = ident.next;
            if (input[index] === '(') {
                var args = readCssBlock(input, index);
                tokens.push({
                    kind: 'function',
                    name: asciiLower(ident.value),
                    tokens: args.tokens,
                    raw: args.raw
                });
                index = args.next;
                continue;
            }
            tokens.push({ kind: 'ident', value: ident.value });
            continue;
        }
        tokens.push({ kind: 'delim', value: c });
        index++;
    }
    return tokens;
}
function trimTokens(tokens) {
    var start = 0;
    var end = tokens.length;
    while (start < end && tokens[start].kind === 'ws')
        start++;
    while (end > start && tokens[end - 1].kind === 'ws')
        end--;
    return tokens.slice(start, end);
}
function splitCommaList(tokens) {
    var entries = [[]];
    for (var index = 0; index < tokens.length; index++) {
        if (tokens[index].kind === 'comma') {
            entries.push([]);
        }
        else {
            entries[entries.length - 1].push(tokens[index]);
        }
    }
    return entries;
}
function viewportSize(view) {
    var width = view && typeof view.innerWidth === 'number' ? view.innerWidth : null;
    var height = view && typeof view.innerHeight === 'number' ? view.innerHeight : null;
    if (width === null || width <= 0)
        width = 1024;
    if (height === null || height <= 0)
        height = 768;
    return { width: width, height: height };
}
function lengthUnitFactor(unit, viewport, fontSize, rootFontSize) {
    switch (unit) {
        case 'px': return 1;
        case 'cm': return 96 / 2.54;
        case 'mm': return 96 / 25.4;
        case 'q': return 96 / 25.4 / 4;
        case 'in': return 96;
        case 'pc': return 16;
        case 'pt': return 96 / 72;
        case 'em': return fontSize;
        case 'rem': return rootFontSize;
        case 'ex': return fontSize / 2;
        case 'ch': return fontSize / 2;
        case 'vw': return viewport.width / 100;
        case 'vh': return viewport.height / 100;
        case 'vmin': return Math.min(viewport.width, viewport.height) / 100;
        case 'vmax': return Math.max(viewport.width, viewport.height) / 100;
        case 'vi': return viewport.width / 100;
        case 'vb': return viewport.height / 100;
        case 'svw':
        case 'lvw':
        case 'dvw': return viewport.width / 100;
        case 'svh':
        case 'lvh':
        case 'dvh': return viewport.height / 100;
        case 'svmin':
        case 'lvmin':
        case 'dvmin':
            return Math.min(viewport.width, viewport.height) / 100;
        case 'svmax':
        case 'lvmax':
        case 'dvmax':
            return Math.max(viewport.width, viewport.height) / 100;
        default: return null;
    }
}
// A CSS length value: `{px: number}` or an invalid value. The unitless zero
// is valid where CSS allows it.
function lengthValue(token, viewport, fontSize, rootFontSize) {
    if (token.kind === 'number') {
        if (token.number === 0)
            return { px: 0, zero: true };
        return null;
    }
    if (token.kind === 'dimension') {
        var factor = lengthUnitFactor(token.unit, viewport, fontSize, rootFontSize);
        if (factor === null)
            return null;
        if (!isFinite(token.number) || Number.isNaN(token.number))
            return null;
        return { px: token.number * factor, zero: token.number === 0 };
    }
    if (token.kind === 'function') {
        return mathValue(token, viewport, fontSize, rootFontSize);
    }
    return null;
}
function lengthFromTokens(tokens, viewport) {
    var trimmed = trimTokens(tokens);
    if (trimmed.length !== 1)
        return null;
    return lengthValue(trimmed[0], viewport, 16, 16);
}
function mathValue(token, viewport, fontSize, rootFontSize) {
    if (token.kind !== 'function')
        return lengthValue(token, viewport, fontSize, rootFontSize);
    var name = token.name;
    if (name !== 'calc' && name !== 'min' && name !== 'max' && name !== 'clamp') {
        return null;
    }
    var view = viewport;
    var font = fontSize;
    var root = rootFontSize;
    var position = { index: 0 };
    var tokens = token.tokens ?? [];
    function skipWs() {
        while (position.index < tokens.length && tokens[position.index].kind === 'ws') {
            position.index++;
        }
    }
    function parseSum() {
        var left = parseProduct();
        if (left === null)
            return null;
        while (true) {
            skipWs();
            var current = tokens[position.index];
            if (current === undefined || current.kind !== 'delim' ||
                (current.value !== '+' && current.value !== '-')) {
                break;
            }
            position.index++;
            var right = parseProduct();
            if (right === null)
                return null;
            if ((left.unit === 'length') !== (right.unit === 'length'))
                return null;
            left = { value: current.value === '+' ? left.value + right.value : left.value - right.value,
                unit: left.unit };
        }
        return left;
    }
    function parseProduct() {
        var left = parseUnary();
        if (left === null)
            return null;
        while (true) {
            skipWs();
            var current = tokens[position.index];
            if (current === undefined || current.kind !== 'delim' ||
                (current.value !== '*' && current.value !== '/')) {
                break;
            }
            position.index++;
            var right = parseUnary();
            if (right === null)
                return null;
            if (current.value === '*') {
                if (left.unit === 'number' && right.unit === 'number') {
                    left = { value: left.value * right.value, unit: 'number' };
                }
                else if (left.unit === 'length' && right.unit === 'number') {
                    left = { value: left.value * right.value, unit: 'length' };
                }
                else if (left.unit === 'number' && right.unit === 'length') {
                    left = { value: left.value * right.value, unit: 'length' };
                }
                else {
                    return null;
                }
            }
            else {
                if (right.value === 0)
                    return null;
                if (right.unit !== 'number')
                    return null;
                left = { value: left.value / right.value, unit: left.unit };
            }
        }
        return left;
    }
    function parseUnary() {
        skipWs();
        var current = tokens[position.index];
        if (current !== undefined && current.kind === 'delim' &&
            (current.value === '+' || current.value === '-')) {
            position.index++;
            var value = parseUnary();
            if (value === null)
                return null;
            if (current.value === '-')
                value = { value: -value.value, unit: value.unit };
            return value;
        }
        return parsePrimary();
    }
    function parsePrimary() {
        skipWs();
        var current = tokens[position.index];
        if (current === undefined)
            return null;
        position.index++;
        if (current.kind === 'number') {
            return { value: current.number, unit: 'number' };
        }
        if (current.kind === 'dimension') {
            var factor = lengthUnitFactor(current.unit, view, font, root);
            if (factor === null)
                return null;
            return { value: current.number * factor, unit: 'length' };
        }
        if (current.kind === 'function') {
            var inner = mathValue(current, view, font, root);
            if (inner === null)
                return null;
            return { value: inner.px, unit: 'length' };
        }
        if (current.kind === 'block' && current.open === '(') {
            var saved = tokens;
            var savedPos = position.index;
            tokens = current.tokens ?? [];
            position.index = 0;
            var value = parseSum();
            skipWs();
            if (value === null || position.index < tokens.length) {
                tokens = saved;
                position.index = savedPos;
                return null;
            }
            tokens = saved;
            position.index = savedPos;
            return value;
        }
        if (current.kind === 'ident') {
            if (asciiLower(current.value) === 'pi') {
                return { value: Math.PI, unit: 'number' };
            }
            if (asciiLower(current.value) === 'e') {
                return { value: Math.E, unit: 'number' };
            }
        }
        return null;
    }
    if (name === 'calc') {
        var result = parseSum();
        skipWs();
        if (result === null || position.index < tokens.length)
            return null;
        if (result.unit === 'number') {
            if (result.value === 0)
                return { px: 0 };
            return null;
        }
        return { px: result.value };
    }
    // min(), max(), clamp(): comma-separated length arguments.
    var pieces = splitCommaList(tokens);
    var values = [];
    for (var index = 0; index < pieces.length; index++) {
        var piece = trimTokens(pieces[index]);
        if (piece.length === 0)
            return null;
        var pieceValue = lengthFromTokens(piece, view);
        if (pieceValue === null)
            return null;
        values.push(pieceValue.px);
    }
    if (name === 'clamp') {
        if (values.length !== 3)
            return null;
        return { px: Math.max(values[0], Math.min(values[1], values[2])) };
    }
    if (values.length === 0)
        return null;
    if (name === 'min')
        return { px: Math.min.apply(null, values) };
    return { px: Math.max.apply(null, values) };
}
function sourceSizeValue(tokens, viewport) {
    var trimmed = trimTokens(tokens);
    if (trimmed.length !== 1)
        return null;
    var token = trimmed[0];
    if (token.kind === 'dimension') {
        var value = lengthValue(token, viewport, 16, 16);
        if (value === null)
            return null;
        if (token.number < 0)
            return null;
        return value.px;
    }
    if (token.kind === 'number') {
        if (token.number === 0)
            return 0;
        return null;
    }
    if (token.kind === 'function') {
        if (token.name !== 'calc' && token.name !== 'min' &&
            token.name !== 'max' && token.name !== 'clamp') {
            return null;
        }
        var math = mathValue(token, viewport, 16, 16);
        if (math === null)
            return null;
        return math.px;
    }
    return null;
}
// --- media conditions and media queries ---
function anyValueValid(tokens) {
    for (var index = 0; index < tokens.length; index++) {
        var token = tokens[index];
        if (token.kind === 'close')
            return false;
        if (token.kind === 'function' || token.kind === 'block') {
            if (!anyValueValid(token.tokens))
                return false;
        }
    }
    return true;
}
function parseMediaFeature(tokens, viewport) {
    var trimmed = trimTokens(tokens);
    if (trimmed.length === 0)
        return { valid: false };
    // Range syntax: `width >= 100px` and `100px <= width`.
    var colon = -1;
    for (var index = 0; index < trimmed.length; index++) {
        if (trimmed[index].kind === 'delim' && trimmed[index].value === ':') {
            colon = index;
            break;
        }
    }
    var name;
    var valueTokens;
    if (colon >= 0) {
        if (colon !== 1 || trimmed[0].kind !== 'ident' || colon >= trimmed.length - 1) {
            return { valid: false };
        }
        name = asciiLower(trimmed[0].value);
        valueTokens = trimTokens(trimmed.slice(colon + 1));
    }
    else if (trimmed.length === 1 && trimmed[0].kind === 'ident') {
        name = asciiLower(trimmed[0].value);
        valueTokens = null;
    }
    else {
        return { valid: false };
    }
    var known = {
        'width': true, 'min-width': true, 'max-width': true,
        'height': true, 'min-height': true, 'max-height': true,
        'orientation': true, 'aspect-ratio': true, 'resolution': true,
        'color': true, 'prefers-color-scheme': true, 'prefers-reduced-motion': true,
        'pointer': true, 'hover': true, 'scripting': true, 'display-mode': true
    };
    if (known[name] !== true)
        return { valid: true, value: 'unknown' };
    if (valueTokens === null) {
        if (name === 'width' || name === 'height')
            return { valid: true, value: true };
        return { valid: true, value: 'unknown' };
    }
    var size = viewport.width;
    if (name.indexOf('height') >= 0)
        size = viewport.height;
    if (name === 'orientation') {
        var ident = valueTokens.length === 1 && valueTokens[0].kind === 'ident'
            ? asciiLower(valueTokens[0].value) : null;
        if (ident !== 'portrait' && ident !== 'landscape')
            return { valid: false };
        return { valid: true,
            value: (ident === 'landscape') === (viewport.width > viewport.height) };
    }
    if (name === 'width' || name === 'min-width' || name === 'max-width' ||
        name === 'height' || name === 'min-height' || name === 'max-height') {
        var length = lengthFromTokens(valueTokens, viewport);
        if (length === null)
            return { valid: false };
        if (name === 'min-width')
            return { valid: true, value: size >= length.px };
        if (name === 'max-width')
            return { valid: true, value: size <= length.px };
        if (name === 'min-height')
            return { valid: true, value: size >= length.px };
        if (name === 'max-height')
            return { valid: true, value: size <= length.px };
        return { valid: true, value: size === length.px };
    }
    return { valid: true, value: 'unknown' };
}
function skipMediaWhitespace(tokens, positionRef) {
    while (positionRef.index < tokens.length &&
        tokens[positionRef.index].kind === 'ws') {
        positionRef.index++;
    }
}
function parseMediaInParens(tokens, positionRef, viewport) {
    skipMediaWhitespace(tokens, positionRef);
    var current = tokens[positionRef.index];
    if (current === undefined)
        return { valid: false };
    if (current.kind === 'function') {
        positionRef.index++;
        if (!anyValueValid(current.tokens))
            return { valid: false };
        return { valid: true, value: 'unknown' };
    }
    if (current.kind !== 'block' || current.open !== '(')
        return { valid: false };
    positionRef.index++;
    var inner = trimTokens(current.tokens);
    if (inner.length === 0)
        return { valid: false };
    var feature = parseMediaFeature(inner, viewport);
    if (feature.valid)
        return feature;
    // Try a nested media condition.
    var nested = parseMediaConditionTokens(inner, viewport);
    if (nested.valid)
        return nested;
    if (anyValueValid(current.tokens))
        return { valid: true, value: 'unknown' };
    return { valid: false };
}
function combineValues(left, right, operator) {
    if (operator === 'and') {
        if (left === false || right === false)
            return false;
        if (left === 'unknown' || right === 'unknown')
            return 'unknown';
        return true;
    }
    if (left === true || right === true)
        return true;
    if (left === 'unknown' || right === 'unknown')
        return 'unknown';
    return false;
}
function parseMediaConditionTokens(tokens, viewport) {
    var list = trimTokens(tokens);
    if (list.length === 0)
        return { valid: false };
    var positionRef = { index: 0 };
    if (list[0].kind === 'ident' && asciiLower(list[0].value) === 'not') {
        positionRef.index = 1;
        var inner = parseMediaInParens(list, positionRef, viewport);
        skipMediaWhitespace(list, positionRef);
        if (!inner.valid || positionRef.index !== list.length)
            return { valid: false };
        if (inner.value === 'unknown')
            return { valid: true, value: 'unknown' };
        return { valid: true, value: !inner.value };
    }
    var first = parseMediaInParens(list, positionRef, viewport);
    if (!first.valid)
        return { valid: false };
    var result = first.value;
    var operator = null;
    while (true) {
        skipMediaWhitespace(list, positionRef);
        if (positionRef.index >= list.length)
            break;
        var current = list[positionRef.index];
        if (current.kind !== 'ident')
            return { valid: false };
        var next = asciiLower(current.value);
        if (next !== 'and' && next !== 'or')
            return { valid: false };
        if (operator !== null && operator !== next)
            return { valid: false };
        operator = next;
        positionRef.index++;
        var right = parseMediaInParens(list, positionRef, viewport);
        if (!right.valid)
            return { valid: false };
        result = combineValues(result, right.value, next);
    }
    return { valid: true, value: result };
}
// A media query list (the `media` attribute of `source`): true when at least
// one query matches.
function mediaQueryListMatches(value, viewport) {
    var text = String(value);
    if (trimAsciiWhitespace(text) === '')
        return true;
    var tokens = cssTokens(text);
    var entries = splitCommaList(tokens);
    for (var index = 0; index < entries.length; index++) {
        var entry = trimTokens(entries[index]);
        if (entry.length === 0)
            continue;
        if (mediaQueryMatchesTokens(entry, viewport) === true)
            return true;
    }
    return false;
}
function mediaQueryMatchesTokens(tokens, viewport) {
    var positionRef = { index: 0 };
    var negate = false;
    var first = tokens[0];
    if (first !== undefined && first.kind === 'ident') {
        var word = asciiLower(first.value);
        if (word === 'not' || word === 'only') {
            negate = word === 'not';
            positionRef.index = 1;
            skipMediaWhitespace(tokens, positionRef);
        }
    }
    var current = tokens[positionRef.index];
    var result;
    var mediaType = null;
    if (current !== undefined && current.kind === 'ident') {
        var name = asciiLower(current.value);
        if (name !== 'not' && name !== 'and' && name !== 'or') {
            mediaType = name;
            positionRef.index++;
        }
    }
    if (mediaType !== null) {
        result = mediaType === 'all' || mediaType === 'screen';
        skipMediaWhitespace(tokens, positionRef);
        if (positionRef.index < tokens.length) {
            var next = tokens[positionRef.index];
            if (next.kind !== 'ident' || asciiLower(next.value) !== 'and')
                return false;
            positionRef.index++;
            var condition = parseMediaConditionTokens(tokens.slice(positionRef.index), viewport);
            if (!condition.valid)
                return false;
            result = combineValues(result, condition.value, 'and');
            positionRef.index = tokens.length;
        }
    }
    else {
        // No media type: the query is a media condition that starts with a paren
        // or `not`.
        if (current === undefined || current.kind === 'ident' &&
            asciiLower(current.value) !== 'not') {
            return false;
        }
        // `not` before a condition belongs to the condition itself.
        var conditionOnly = parseMediaConditionTokens(tokens, viewport);
        if (!conditionOnly.valid)
            return false;
        result = conditionOnly.value;
        negate = false;
    }
    if (result === false)
        return negate;
    if (result === true)
        return !negate;
    return false;
}
// --- sizes ---
function allowsAutoSizes(img) {
    if (img === null || img === undefined)
        return false;
    var loading = img.getAttribute('loading');
    if (loading === null || asciiLower(String(loading)) !== 'lazy')
        return false;
    if (!img.hasAttribute('sizes'))
        return false;
    var sizes = String(img.getAttribute('sizes'));
    return /^auto(?:\s*,|\s*$)/i.test(sizes);
}
var LAST_AUTO_WIDTH = new WeakMap();
function isBeingRendered(img) {
    if (img === null || img === undefined || img.isConnected !== true)
        return false;
    var document = img.ownerDocument;
    var view = document && document.defaultView ? document.defaultView : globalThis;
    var getter = view && typeof view.getComputedStyle === 'function'
        ? view.getComputedStyle : null;
    var element = img;
    while (element !== null && element !== undefined && element.nodeType === 1) {
        var style = null;
        if (getter !== null) {
            try {
                style = getter.call(view, element);
            }
            catch (error) {
                style = null;
            }
        }
        if (style !== null && String(style.display).toLowerCase() === 'none') {
            return false;
        }
        if (style === null) {
            var inline = element.getAttribute ? element.getAttribute('style') : null;
            if (inline !== null && /(?:^|;)\s*display\s*:\s*none/i.test(String(inline))) {
                return false;
            }
        }
        element = element.parentElement;
    }
    return true;
}
function computedStyleFor(element, document) {
    if (element === null || element === undefined || element.nodeType !== 1)
        return null;
    var view = document && document.defaultView ? document.defaultView : globalThis;
    var getter = view && typeof view.getComputedStyle === 'function'
        ? view.getComputedStyle
        : (typeof globalThis.getComputedStyle === 'function' ? globalThis.getComputedStyle : null);
    if (getter === null)
        return null;
    try {
        var style = getter.call(view, element);
        return style === undefined || style === null ? null : style;
    }
    catch (error) {
        return null;
    }
}
function styleTextOf(img, property) {
    var document = img.ownerDocument;
    var style = computedStyleFor(img, document);
    var text = null;
    if (style !== null) {
        try {
            text = style.getPropertyValue(property);
        }
        catch (error) {
            text = null;
        }
        if (text === null || text === undefined || text === '') {
            try {
                text = style[property];
            }
            catch (error) {
                text = null;
            }
        }
    }
    if (text === null || text === undefined || text === '') {
        var inline = img.getAttribute('style');
        if (inline !== null && inline !== undefined) {
            var re = new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)', 'i');
            var match = re.exec(String(inline));
            if (match !== null)
                text = match[1].trim();
        }
    }
    if (text === null || text === undefined)
        return null;
    text = String(text).trim();
    if (text === '' || asciiLower(text) === 'auto' || asciiLower(text) === 'none' ||
        asciiLower(text) === 'normal') {
        return null;
    }
    return text;
}
function resolveCssLength(text, img, axis, depth) {
    if (text === null || text === undefined)
        return null;
    var value = String(text).trim();
    if (value === '')
        return null;
    var varMatch = /^var\(\s*(--[^,)]+)/.exec(value);
    if (varMatch !== null && depth < 4) {
        var custom = styleTextOf(img, varMatch[1].trim());
        if (custom !== null)
            return resolveCssLength(custom, img, axis, depth + 1);
        return null;
    }
    var percent = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(value);
    if (percent !== null) {
        var baseWidth = containingBlockWidth(img, depth + 1);
        var base = baseWidth === null ? viewportSizeGlobal().width : baseWidth;
        return base * parseFloat(percent[1]) / 100;
    }
    var px = /^([+-]?(?:\d+\.?\d*|\.\d+))px$/i.exec(value);
    if (px !== null)
        return parseFloat(px[1]);
    var plain = /^([+-]?(?:\d+\.?\d*|\.\d+))$/.exec(value);
    if (plain !== null)
        return parseFloat(plain[1]);
    var tokens = cssTokens(value);
    var trimmed = trimTokens(tokens);
    if (trimmed.length === 1) {
        var viewport = viewportSizeGlobal();
        var length = lengthValue(trimmed[0], viewport, 16, 16);
        if (length !== null) {
            if (!length.percent)
                return length.px;
            var base2 = containingBlockWidth(img, depth + 1);
            return (base2 === null ? viewport.width : base2) * length.percent / 100;
        }
        if (trimmed[0].kind === 'function' && trimmed[0].name === 'calc') {
            var result = mathValue(trimmed[0], viewport, 16, 16);
            if (result !== null && result.unit === 'length')
                return result.value;
        }
    }
    return null;
}
function containingBlockWidth(element, depth) {
    if (depth > 8)
        return null;
    var parent = element.parentElement;
    if (parent === null || parent === undefined)
        return viewportSizeGlobal().width;
    var tag = String(parent.localName || '');
    if (tag === 'html')
        return viewportSizeGlobal().width;
    var widthText = styleTextOf(parent, 'width');
    if (widthText !== null) {
        var width = resolveCssLength(widthText, parent, 'x', depth + 1);
        if (width !== null)
            return width;
    }
    if (tag === 'body')
        return viewportSizeGlobal().width;
    return containingBlockWidth(parent, depth + 1);
}
function aspectRatioOf(img) {
    var ratioText = styleTextOf(img, 'aspect-ratio');
    if (ratioText === null)
        return null;
    var parts = String(ratioText).split('/');
    var numerator = parseFloat(parts[0]);
    var denominator = parts.length > 1 ? parseFloat(parts[1]) : 1;
    if (!isFinite(numerator) || !isFinite(denominator) || denominator === 0 ||
        numerator <= 0) {
        return null;
    }
    return numerator / denominator;
}
function concreteWidth(img) {
    // A layout approximation from the computed style: the width and height in
    // use (including CSS widths, logical sizes, aspect ratios and percentages).
    if (img === null || img === undefined)
        return null;
    var vertical = false;
    var writingMode = styleTextOf(img, 'writing-mode');
    if (writingMode !== null && /^vertical/i.test(writingMode))
        vertical = true;
    var logicalInline = styleTextOf(img, 'inline-size');
    var logicalBlock = styleTextOf(img, 'block-size');
    var minInline = styleTextOf(img, 'min-inline-size');
    var minBlock = styleTextOf(img, 'min-block-size');
    var maxInline = styleTextOf(img, 'max-inline-size');
    var maxBlock = styleTextOf(img, 'max-block-size');
    var widthText = styleTextOf(img, 'width');
    var heightText = styleTextOf(img, 'height');
    var minWidthText = styleTextOf(img, 'min-width');
    var minHeightText = styleTextOf(img, 'min-height');
    var maxWidthText = styleTextOf(img, 'max-width');
    var maxHeightText = styleTextOf(img, 'max-height');
    if (logicalInline !== null) {
        if (vertical)
            heightText = heightText === null ? logicalInline : heightText;
        else
            widthText = widthText === null ? logicalInline : widthText;
    }
    if (logicalBlock !== null) {
        if (vertical)
            widthText = widthText === null ? logicalBlock : widthText;
        else
            heightText = heightText === null ? logicalBlock : heightText;
    }
    if (minInline !== null) {
        if (vertical)
            minHeightText = minHeightText === null ? minInline : minHeightText;
        else
            minWidthText = minWidthText === null ? minInline : minWidthText;
    }
    if (minBlock !== null) {
        if (vertical)
            minWidthText = minWidthText === null ? minBlock : minWidthText;
        else
            minHeightText = minHeightText === null ? minBlock : minHeightText;
    }
    if (maxInline !== null) {
        if (vertical)
            maxHeightText = maxHeightText === null ? maxInline : maxHeightText;
        else
            maxWidthText = maxWidthText === null ? maxInline : maxWidthText;
    }
    if (maxBlock !== null) {
        if (vertical)
            maxWidthText = maxWidthText === null ? maxBlock : maxWidthText;
        else
            maxHeightText = maxHeightText === null ? maxBlock : maxHeightText;
    }
    var width = widthText === null ? null : resolveCssLength(widthText, img, 'x', 0);
    var height = heightText === null ? null : resolveCssLength(heightText, img, 'y', 0);
    var ratio = aspectRatioOf(img);
    if (ratio === null) {
        var attrWidth = img.getAttribute('width');
        var attrHeight = img.getAttribute('height');
        if (attrWidth !== null && attrHeight !== null) {
            var aw = parseFloat(attrWidth);
            var ah = parseFloat(attrHeight);
            if (isFinite(aw) && isFinite(ah) && aw > 0 && ah > 0)
                ratio = aw / ah;
        }
    }
    if (width === null && ratio !== null) {
        var basis = height;
        if (basis === null && minHeightText !== null) {
            basis = resolveCssLength(minHeightText, img, 'y', 0);
        }
        if (basis !== null)
            width = basis * ratio;
    }
    if (width === null && img.hasAttribute('width')) {
        var rawWidth = String(img.getAttribute('width')).trim();
        if (/^[0-9]+(?:\.[0-9]*)?%$/.test(rawWidth)) {
            width = resolveCssLength(rawWidth, img, 'x', 0);
        }
        else {
            var parsedWidth = parseFloat(rawWidth);
            if (isFinite(parsedWidth) && parsedWidth >= 0)
                width = parsedWidth;
        }
    }
    if (width === null)
        width = 300;
    var minWidth = minWidthText === null ? null : resolveCssLength(minWidthText, img, 'x', 0);
    var maxWidth = maxWidthText === null ? null : resolveCssLength(maxWidthText, img, 'x', 0);
    if (maxWidth !== null && width > maxWidth)
        width = maxWidth;
    if (minWidth !== null && width < minWidth)
        width = minWidth;
    return width;
}
function viewportSizeGlobal() {
    var view = globalThis;
    try {
        if (globalThis.document && globalThis.document.defaultView) {
            view = globalThis.document.defaultView;
        }
    }
    catch (error) { }
    return viewportSize(view);
}
function parseSizesAttribute(sizes, img) {
    var globalViewport = viewportSizeGlobal();
    if (sizes === null || sizes === undefined)
        return globalViewport.width;
    var tokens = cssTokens(String(sizes));
    var entries = splitCommaList(tokens);
    if (entries.length === 0)
        return globalViewport.width;
    var size = null;
    var lastAutoWidth = null;
    for (var index = 0; index < entries.length; index++) {
        var entry = trimTokens(entries[index]);
        if (entry.length === 0)
            continue;
        if (entry.length === 1 && entry[0].kind === 'ident' &&
            asciiLower(entry[0].value) === 'auto') {
            if (img === null || img === undefined || !allowsAutoSizes(img))
                continue;
            if (img.isConnected !== true) {
                LAST_AUTO_WIDTH.delete(img);
                continue;
            }
            if (!isBeingRendered(img)) {
                if (LAST_AUTO_WIDTH.has(img)) {
                    lastAutoWidth = LAST_AUTO_WIDTH.get(img);
                    return lastAutoWidth;
                }
                continue;
            }
            // `auto` as the first entry uses the concrete object size; otherwise it
            // is still processed after the parse error the specification notes.
            var width = concreteWidth(img);
            if (width === null)
                continue;
            lastAutoWidth = width;
            LAST_AUTO_WIDTH.set(img, width);
            return width;
        }
        var value = sourceSizeValue([entry[entry.length - 1]], globalViewport);
        if (value === null)
            continue;
        var conditionTokens = trimTokens(entry.slice(0, entry.length - 1));
        if (conditionTokens.length === 0)
            return value;
        var condition = parseMediaConditionTokens(conditionTokens, globalViewport);
        if (!condition.valid || condition.value !== true)
            continue;
        return value;
    }
    return globalViewport.width;
}
// --- the source set ---
function normalizeSourceDensities(sourceSet, sourceSize) {
    for (var index = 0; index < sourceSet.length; index++) {
        var candidate = sourceSet[index];
        if (candidate.density !== null)
            continue;
        if (candidate.width !== null) {
            candidate.density = candidate.width / sourceSize;
        }
        else {
            candidate.density = 1;
        }
    }
    return sourceSet;
}
function imageSourcesSupportedType(value) {
    var text = trimAsciiWhitespace(String(value));
    if (text === '')
        return true;
    var semi = text.indexOf(';');
    var essence = trimAsciiWhitespace(semi < 0 ? text : text.slice(0, semi));
    if (!/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(essence))
        return false;
    var lower = asciiLower(essence);
    return lower === 'image/gif' || lower === 'image/png' ||
        lower === 'image/jpeg' || lower === 'image/svg+xml' ||
        lower === 'image/x-icon';
}
function createSourceSet(defaultSource, srcset, sizes, img) {
    var sourceSet = [];
    if (srcset !== null && srcset !== '') {
        sourceSet = parseSrcsetAttribute(srcset);
        for (var index = 0; index < sourceSet.length; index++) {
            sourceSet[index].fromSrcset = true;
        }
    }
    var sourceSize = parseSizesAttribute(sizes, img);
    if (defaultSource !== '' && sourceSet.every(function (candidate) {
        return candidate.density !== 1 && candidate.width === null;
    })) {
        sourceSet.push({ url: defaultSource, width: null, density: 1, height: null,
            fromSrcset: false });
    }
    return normalizeSourceDensities(sourceSet, sourceSize);
}
function updateSourceSetFor(img) {
    var document = img.ownerDocument;
    var view = document && document.defaultView ? document.defaultView : globalThis;
    var viewport = viewportSize(view);
    var parent = img.parentNode;
    var html = 'http://www.w3.org/1999/xhtml';
    if (parent !== null && parent !== undefined && parent.nodeType === 1 &&
        parent.localName === 'picture' && parent.namespaceURI === html) {
        var child = parent.firstChild;
        while (child !== null && child !== undefined) {
            if (child === img)
                break;
            if (child.nodeType === 1) {
                if (child.localName === 'source' && child.namespaceURI === html &&
                    child.hasAttribute('srcset')) {
                    var sourceSet = parseSrcsetAttribute(child.getAttribute('srcset'));
                    for (var sourceIndex = 0; sourceIndex < sourceSet.length; sourceIndex++) {
                        sourceSet[sourceIndex].fromSrcset = true;
                    }
                    if (sourceSet.length > 0) {
                        var matches = true;
                        if (child.hasAttribute('media')) {
                            matches = mediaQueryListMatches(child.getAttribute('media'), viewport);
                        }
                        if (matches && !(child.hasAttribute('type') &&
                            !imageSourcesSupportedType(child.getAttribute('type')))) {
                            var childSizes = child.hasAttribute('sizes')
                                ? child.getAttribute('sizes')
                                : (img.hasAttribute('sizes') ? img.getAttribute('sizes') : null);
                            var size = parseSizesAttribute(childSizes, img);
                            normalizeSourceDensities(sourceSet, size);
                            return sourceSet;
                        }
                    }
                }
            }
            child = child.nextSibling;
        }
    }
    var defaultSource = img.hasAttribute('src') ? img.getAttribute('src') : '';
    var srcset = img.hasAttribute('srcset') ? img.getAttribute('srcset') : '';
    var sizes = img.hasAttribute('sizes') ? img.getAttribute('sizes') : null;
    return createSourceSet(defaultSource, srcset, sizes, img);
}
function selectImageSource(img) {
    if (img === null || img === undefined || img.localName !== 'img')
        return null;
    var document = img.ownerDocument || globalThis.document;
    var sourceSet = updateSourceSetFor(img);
    if (sourceSet.length === 0)
        return null;
    var candidates = [];
    for (var index = 0; index < sourceSet.length; index++) {
        var entry = sourceSet[index];
        var seen = false;
        for (var other = 0; other < candidates.length; other++) {
            if (candidates[other].density === entry.density) {
                seen = true;
                break;
            }
        }
        if (!seen)
            candidates.push(entry);
    }
    candidates.sort(function (a, b) { return a.density - b.density; });
    // The device pixel ratio used for selection is internal: a page can
    // replace `window.devicePixelRatio`, and that must not move the choice.
    var ratio = 1;
    var selected = null;
    for (var at = 0; at < candidates.length; at++) {
        if (candidates[at].density >= ratio) {
            selected = candidates[at];
            break;
        }
    }
    if (selected === null)
        selected = candidates[candidates.length - 1];
    if (selected.url === '')
        return null;
    var url = selected.url;
    try {
        var base = document && typeof document.baseURI === 'string' &&
            document.baseURI !== '' ? document.baseURI : null;
        if (base === null) {
            base = globalThis.location && typeof globalThis.location.href === 'string'
                ? globalThis.location.href : null;
        }
        var resolved = base === null ? null : new URL(url, base);
        if (resolved !== null)
            url = resolved.href;
    }
    catch (error) {
        // A source that cannot resolve still selects the raw URL; the loader
        // reports the error instead of treating the element as having no source.
    }
    return { url: url, density: selected.density,
        fromSrcset: selected.fromSrcset === true };
}
globalThis['__zipImageParseSrcset'] = parseSrcsetAttribute;
globalThis['__zipImageSelectSource'] = selectImageSource;
globalThis['__zipImageCurrentSrc'] = function (node) {
    if (node === null || typeof node !== 'object' || node.localName !== 'img') {
        return '';
    }
    if (typeof globalThis.__zipImageStoredCurrentSrc === 'function') {
        var stored = globalThis.__zipImageStoredCurrentSrc(node);
        if (stored !== null && stored !== undefined)
            return stored;
    }
    var selected = selectImageSource(node);
    return selected === null ? '' : selected.url;
};
globalThis['__zipImageSourceChanged'] = function (node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1)
        return;
    if (node.localName === 'image' &&
        node.namespaceURI === 'http://www.w3.org/2000/svg') {
        if (typeof globalThis.__zipImageReload === 'function') {
            globalThis.__zipImageReload(node);
        }
        return;
    }
    var target = node;
    if (node.localName === 'source') {
        target = node.nextElementSibling;
        while (target !== null && target !== undefined && target.localName !== 'img') {
            target = target.nextElementSibling;
        }
        if (target === null || target === undefined)
            return;
    }
    if (target.localName !== 'img')
        return;
    if (typeof globalThis.__zipImageReload === 'function') {
        globalThis.__zipImageReload(target);
    }
};
if (globalThis.devicePixelRatio === undefined) {
    Object.defineProperty(globalThis, 'devicePixelRatio', {
        value: 1,
        writable: true,
        enumerable: true,
        configurable: true
    });
}
