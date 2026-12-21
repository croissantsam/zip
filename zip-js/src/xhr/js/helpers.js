(function () {
    'use strict';
    if (globalThis.__zipXhrClasses === true) {
        return;
    }
    globalThis.__zipXhrClasses = true;
    // One table for the whole realm: `net` settles an identifier here first.
    if (globalThis.__zipXhrPending === undefined ||
        globalThis.__zipXhrPending === null) {
        globalThis.__zipXhrPending = new Map();
    }
    // The requests that asked for the pieces of a streaming response.
    if (globalThis.__zipXhrParts === undefined ||
        globalThis.__zipXhrParts === null) {
        globalThis.__zipXhrParts = new Map();
    }
    var STATE = new WeakMap();
    // The two attributes that refuse a value once a request is in flight, and
    // the one that a blocking request must not carry.
    var TIMEOUT = new WeakMap();
    var CREDENTIALS = new WeakMap();
    // The asynchronous requests whose events can still arrive, so
    // `window.stop()` can abort them.
    var ACTIVE = new Set();
    function stateOf(request) {
        var state = STATE.get(request);
        if (state === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return state;
    }
    function domException(message, name) {
        if (typeof globalThis.DOMException === 'function') {
            return new globalThis.DOMException(message, name);
        }
        var fallback = new Error(message);
        fallback.name = name;
        return fallback;
    }
    // The token rule of a header name, and the value rule of a header value.
    function validName(name) {
        return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
    }
    // A header value keeps no leading or trailing HTTP whitespace. LF, CR and a
    // space are that whitespace, so a value that holds only one of them becomes
    // empty and is accepted; NUL always throws.
    function normalizeValue(value) {
        return value.replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
    }
    function invalidValue(value) {
        return value.indexOf('\u0000') !== -1 || value.indexOf('\r') !== -1 ||
            value.indexOf('\n') !== -1;
    }
    // A body crosses the bridge as UTF-8, so a lone surrogate becomes U+FFFD, as
    // a USVString conversion does. Without it the encoder of the bridge sees an
    // invalid sequence and the request reaches the server broken.
    function toUSVString(value) {
        var text = String(value);
        var out = '';
        for (var index = 0; index < text.length; index += 1) {
            var code = text.charCodeAt(index);
            if (code >= 0xd800 && code <= 0xdbff) {
                var next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
                if (next >= 0xdc00 && next <= 0xdfff) {
                    out += text[index] + text[index + 1];
                    index += 1;
                }
                else {
                    out += '\ufffd';
                }
                continue;
            }
            out += code >= 0xdc00 && code <= 0xdfff ? '\ufffd' : text[index];
        }
        return out;
    }
    // The UTF-8 bytes of a string, one code point per byte, because that is how a
    // body crosses the host bridge. `net` encodes the body of `fetch` the same
    // way, so both requests reach the server with the same bytes.
    function utf8Bytes(text) {
        var out = '';
        for (var index = 0; index < text.length; index += 1) {
            var code = text.charCodeAt(index);
            if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
                var next = text.charCodeAt(index + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                    index += 1;
                }
            }
            if (code < 0x80) {
                out += String.fromCharCode(code);
            }
            else if (code < 0x800) {
                out += String.fromCharCode(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            }
            else if (code < 0x10000) {
                out += String.fromCharCode(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
            else {
                out += String.fromCharCode(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        return out;
    }
    // The body of `send`, as the standard reads it: the bytes to write and the
    // content type they imply. `null` bytes mean "no body".
    function bodyInit(body, method) {
        if (body === undefined || body === null || method === 'GET' || method === 'HEAD') {
            return { text: null, contentType: null };
        }
        // A buffer or a view of one is its bytes, and carries no content type of
        // its own, so the author header is the only one the request has.
        if (typeof globalThis.ArrayBuffer === 'function' &&
            (body instanceof globalThis.ArrayBuffer ||
                globalThis.ArrayBuffer.isView(body))) {
            var view = globalThis.ArrayBuffer.isView(body)
                ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
                : new Uint8Array(body);
            var bytes = '';
            for (var index = 0; index < view.length; index += 1) {
                bytes += String.fromCharCode(view[index]);
            }
            return { text: bytes, contentType: null };
        }
        if (typeof globalThis.URLSearchParams === 'function' &&
            body instanceof globalThis.URLSearchParams) {
            return {
                text: String(body),
                contentType: 'application/x-www-form-urlencoded;charset=UTF-8'
            };
        }
        // A Document body is serialized to markup before it is encoded, so a lone
        // surrogate becomes U+FFFD instead of a broken UTF-8 sequence.
        if (typeof body === 'object' && body !== null && body.nodeType === 9 &&
            body.documentElement !== null &&
            body.documentElement !== undefined &&
            typeof body.documentElement.outerHTML === 'string') {
            var markup = body.documentElement.outerHTML;
            var htmlDocument = body.contentType === undefined ||
                body.contentType === null ||
                String(body.contentType).toLowerCase() === 'text/html';
            return {
                text: utf8Bytes(toUSVString(markup)),
                contentType: htmlDocument
                    ? 'text/html;charset=UTF-8' : 'application/xml;charset=UTF-8'
            };
        }
        // A FormData body is encoded as multipart with the boundary of the shared
        // serializer, so fetch and XHR send the same bytes.
        if (typeof globalThis.FormData === 'function' &&
            body instanceof globalThis.FormData &&
            typeof globalThis.__zipSerializeFormData === 'function') {
            return {
                text: globalThis.__zipSerializeFormData(body),
                contentType: 'multipart/form-data;boundary=' + globalThis.__zipFormBoundary
            };
        }
        // A Blob is its stored bytes. Its type is the content type it implies,
        // and a Blob with no type leaves the header out, as the standard says.
        if (typeof globalThis.Blob === 'function' &&
            body instanceof globalThis.Blob) {
            var stored = globalThis.Blob.__bytes(body);
            var blobText = '';
            for (var offset = 0; offset < stored.length; offset += 1) {
                blobText += String.fromCharCode(stored[offset]);
            }
            var blobType = body.type;
            return {
                text: blobText,
                contentType: blobType === '' ? null : blobType
            };
        }
        return {
            text: utf8Bytes(toUSVString(body)),
            contentType: 'text/plain;charset=UTF-8'
        };
    }
    // The URL of the document that owns this realm, sent as the referrer of a
    // request so the transport knows the origin of the page.
    function pageUrl() {
        if (typeof document !== 'undefined' && typeof document.URL === 'string' &&
            document.URL !== '' && document.URL !== 'about:blank' &&
            document.URL !== 'about:srcdoc') {
            return document.URL;
        }
        var realm = globalThis.__zipRealmDocumentUrl;
        if (typeof realm === 'string' && realm !== '' && realm !== 'about:blank' &&
            realm !== 'about:srcdoc') {
            return realm;
        }
        if (typeof location !== 'undefined' && typeof location.href === 'string' &&
            location.href !== '') {
            return location.href;
        }
        return '';
    }
    function cspDocument() {
        if (typeof document !== 'undefined' && document !== null)
            return document;
        if (globalThis.__zipCSPWorkerDocument)
            return globalThis.__zipCSPWorkerDocument;
        return null;
    }
    function cspAllowsConnect(url, original) {
        var doc = cspDocument();
        if (typeof globalThis.__zipCSPAllowFetch !== 'function' || doc === null) {
            return true;
        }
        var target = url;
        try {
            target = new URL(url, doc.baseURI || doc.URL).href;
        }
        catch (ignored) { }
        var extra = {};
        if (typeof original === 'string' && original !== '')
            extra.blockedURI = original;
        return globalThis.__zipCSPAllowFetch(doc, 'connect-src', target, extra) !== false;
    }
    function referrerPolicy() {
        if (typeof document !== 'undefined' &&
            typeof document.__zipReferrerPolicy === 'string' &&
            document.__zipReferrerPolicy !== '') {
            return document.__zipReferrerPolicy;
        }
        if (typeof globalThis.__zipReferrerPolicy === 'string' &&
            globalThis.__zipReferrerPolicy !== '') {
            return globalThis.__zipReferrerPolicy;
        }
        return 'strict-origin-when-cross-origin';
    }
    // The charset parameter of an author-set `Content-Type` becomes UTF-8 when
    // the body is a `URLSearchParams`: the body is always UTF-8, and a browser
    // reconciles the parameter. A value with no parameter stays as written.
    function withUtf8Charset(value) {
        var match = /;\s*charset\s*=\s*[^;]*/i.exec(value);
        if (match === null) {
            return value;
        }
        return value.slice(0, match.index) + ';charset=UTF-8' +
            value.slice(match.index + match[0].length);
    }
    // The MIME type algorithms of the MIME Sniffing standard. The blob of a
    // response carries the final MIME type, and `overrideMimeType` parses its
    // argument, so both live here rather than in a second module.
    function isHttpWhitespace(character) {
        return character === '\u0020' || character === '\u0009' ||
            character === '\u000a' || character === '\u000d';
    }
    function isTokenCodePoint(character) {
        if (character === undefined)
            return false;
        var code = character.charCodeAt(0);
        if (code < 0x21 || code > 0x7e)
            return false;
        return /[!#$%&'*+\-.^_`|~0-9A-Za-z]/.test(character);
    }
    function isQuotedStringCodePoint(character) {
        if (character === undefined)
            return false;
        var code = character.charCodeAt(0);
        return code === 0x09 || (code >= 0x20 && code <= 0x7e) ||
            (code >= 0x80 && code <= 0xff);
    }
    function allCodePoints(text, test) {
        for (var index = 0; index < text.length; index += 1) {
            if (!test(text[index]))
                return false;
        }
        return text.length > 0;
    }
    // Collecting an HTTP quoted string: the opening quote, then a value that
    // undoes the escapes of the quoted pair rule.
    function collectQuotedString(text, start) {
        var quote = text[start];
        var position = start + 1;
        var value = '';
        while (position < text.length) {
            var character = text[position];
            if (character === quote) {
                return { value: value, position: position + 1 };
            }
            if (character === '\\') {
                position += 1;
                if (position >= text.length) {
                    value += '\\';
                    return { value: value, position: position };
                }
                var next = text[position];
                if (!isQuotedStringCodePoint(next)) {
                    value += '\\';
                    return { value: value, position: position };
                }
                value += next;
                position += 1;
                continue;
            }
            value += character;
            position += 1;
        }
        return { value: value, position: position };
    }
    // Parsing a MIME type gives a record or `null` for a failure.
    function parseMimeType(input) {
        var text = String(input).replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
        var position = 0;
        var type = '';
        while (position < text.length && text[position] !== '/') {
            type += text[position++];
        }
        if (!allCodePoints(type, isTokenCodePoint) || position >= text.length) {
            return null;
        }
        position += 1;
        var subtype = '';
        while (position < text.length && text[position] !== ';') {
            subtype += text[position++];
        }
        subtype = subtype.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
        if (!allCodePoints(subtype, isTokenCodePoint)) {
            return null;
        }
        var record = {
            type: type.toLowerCase(),
            subtype: subtype.toLowerCase(),
            parameters: []
        };
        var seen = [];
        while (position < text.length) {
            position += 1;
            while (position < text.length && isHttpWhitespace(text[position])) {
                position += 1;
            }
            var name = '';
            while (position < text.length && text[position] !== ';' &&
                text[position] !== '=') {
                name += text[position++];
            }
            name = name.toLowerCase();
            if (position < text.length) {
                if (text[position] === ';')
                    continue;
                position += 1;
            }
            if (position >= text.length)
                break;
            var value = null;
            if (text[position] === '"') {
                var collected = collectQuotedString(text, position);
                value = collected.value;
                position = collected.position;
                while (position < text.length && text[position] !== ';') {
                    position += 1;
                }
            }
            else {
                value = '';
                while (position < text.length && text[position] !== ';') {
                    value += text[position++];
                }
                value = value.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
                if (value === '')
                    continue;
            }
            // A quoted value may be empty; a value with a code point outside the
            // quoted-string set drops the whole parameter. An empty unquoted value has
            // already been skipped above.
            if (name === '' || !allCodePoints(name, isTokenCodePoint) ||
                (value !== '' && !allCodePoints(value, isQuotedStringCodePoint)) ||
                seen.indexOf('\u0000' + name) !== -1) {
                continue;
            }
            seen.push('\u0000' + name);
            record.parameters.push([name, value]);
        }
        return record;
    }
    // Serializing quotes a value that is empty or holds a code point outside the
    // HTTP token set, and escapes a quote or a reverse solidus.
    function serializeMimeType(record) {
        var text = record.type + '/' + record.subtype;
        for (var index = 0; index < record.parameters.length; index += 1) {
            var name = record.parameters[index][0];
            var value = record.parameters[index][1];
            text += ';' + name + '=';
            if (value === '' || !allCodePoints(value, isTokenCodePoint)) {
                value = value.replace(/["\\]/g, function (character) {
                    return '\\' + character;
                });
                value = '"' + value + '"';
            }
            text += value;
        }
        return text;
    }
    // The last `Content-Type` of the response, or `text/xml` when it has none or
    // an unparsable one, as the XHR standard does.
    function responseMimeType(state) {
        var raw = null;
        for (var index = 0; index < state.headers.length; index += 1) {
            if (state.headers[index][0].toLowerCase() === 'content-type') {
                raw = state.headers[index][1];
            }
        }
        if (raw === null) {
            return { type: 'text', subtype: 'xml', parameters: [] };
        }
        var parsed = parseMimeType(raw);
        return parsed === null ? { type: 'text', subtype: 'xml', parameters: [] } : parsed;
    }
    // The override wins over the header, and the header wins over `text/xml`.
    function finalMimeType(state) {
        return state.override === null ? responseMimeType(state) : state.override;
    }
    // The charset parameter of a MIME type, or null when it has none.
    function charsetOf(record) {
        for (var index = 0; index < record.parameters.length; index += 1) {
            if (record.parameters[index][0] === 'charset') {
                return String(record.parameters[index][1]).trim();
            }
        }
        return null;
    }
    // The override charset wins, then the response charset, then UTF-8. An
    // override without a charset keeps the charset of the response.
    function finalCharset(state) {
        var override = state.override === null ? null : charsetOf(state.override);
        if (override !== null) {
            return override;
        }
        var response = charsetOf(responseMimeType(state));
        return response === null ? 'utf-8' : response;
    }
    // UTF-16, which `TextDecoder` of the realm does not read: a byte order mark
    // at the start of a body switches the whole text to UTF-16, as the
    // Encoding standard's decode does.
    function decodeUtf16(bytes, littleEndian) {
        var text = '';
        for (var index = 0; index + 1 < bytes.length; index += 2) {
            var code = littleEndian
                ? (bytes[index] | (bytes[index + 1] << 8))
                : ((bytes[index] << 8) | bytes[index + 1]);
            text += String.fromCharCode(code);
        }
        if (bytes.length % 2 === 1) {
            text += '\ufffd';
        }
        return text;
    }
    // Shift_JIS, whose jis0208 index the realm's TextDecoder does not read.
    // The table holds one UTF-16 code unit per pointer, two bytes little-endian,
    // in base64; zero marks an unassigned pointer.
    var SHIFT_JIS_DATA = '__SHIFT_JIS_INDEX__';
    var SHIFT_JIS_TABLE = null;
    function shiftJisTable() {
        if (SHIFT_JIS_TABLE !== null) {
            return SHIFT_JIS_TABLE;
        }
        var table = new Array(8836);
        var raw = '';
        if (typeof globalThis.atob === 'function') {
            try {
                raw = globalThis.atob(SHIFT_JIS_DATA);
            }
            catch (error) {
                raw = '';
            }
        }
        for (var index = 0; index < table.length; index += 1) {
            var low = index * 2 < raw.length ? raw.charCodeAt(index * 2) : 0;
            var high = index * 2 + 1 < raw.length ? raw.charCodeAt(index * 2 + 1) : 0;
            table[index] = low | (high << 8);
        }
        SHIFT_JIS_TABLE = table;
        return table;
    }
    function isShiftJisLabel(label) {
        var name = String(label).trim().toLowerCase();
        return name === 'shift_jis' || name === 'shift-jis' || name === 'sjis' ||
            name === 'csshiftjis' || name === 'ms932' || name === 'ms_kanji' ||
            name === 'windows-31j' || name === 'x-sjis';
    }
    function decodeShiftJis(bytes) {
        var table = shiftJisTable();
        var text = '';
        var index = 0;
        while (index < bytes.length) {
            var byte = bytes[index];
            if (byte <= 0x7f) {
                text += String.fromCharCode(byte);
                index += 1;
                continue;
            }
            if (byte >= 0xa1 && byte <= 0xdf) {
                text += String.fromCharCode(0xff61 + byte - 0xa1);
                index += 1;
                continue;
            }
            if ((byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xfc)) {
                if (index + 1 >= bytes.length) {
                    text += '\ufffd';
                    index += 1;
                    continue;
                }
                var trail = bytes[index + 1];
                if ((trail >= 0x40 && trail <= 0x7e) || (trail >= 0x80 && trail <= 0xfc)) {
                    var leadOffset = byte < 0xa0 ? 0x81 : 0xc1;
                    var trailOffset = trail < 0x7f ? 0x40 : 0x41;
                    var pointer = (byte - leadOffset) * 188 + trail - trailOffset;
                    var code = pointer >= 0 && pointer < table.length ? table[pointer] : 0;
                    if (code === 0 && pointer >= 8836 && pointer <= 10715) {
                        code = 0xe000 + pointer - 8836;
                    }
                    text += String.fromCharCode(code === 0 ? 0xfffd : code);
                    index += 2;
                    continue;
                }
            }
            text += '\ufffd';
            index += 1;
        }
        return text;
    }
    // Decodes bytes with the encoding named by a charset label. A label the
    // realm does not know falls back to UTF-8, whose replacement characters
    // match the XHR tests for a bogus charset.
    function decodeLabel(label, raw) {
        if (isShiftJisLabel(label)) {
            return decodeShiftJis(raw);
        }
        if (typeof globalThis.TextDecoder !== 'function') {
            return null;
        }
        var name = label === '' ? 'utf-8' : label;
        try {
            return new globalThis.TextDecoder(name).decode(raw);
        }
        catch (error) {
            try {
                return new globalThis.TextDecoder('utf-8').decode(raw);
            }
            catch (fallback) {
                return null;
            }
        }
    }
    // The text of the response: its bytes decoded by the final charset. A label
    // the realm cannot decode keeps one code point per byte, as the host bridge
    // delivers the body.
    function decodedText(state) {
        if (typeof globalThis.TextDecoder !== 'function') {
            return state.text;
        }
        var raw = bytesOf(state.text);
        if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
            return decodeUtf16(raw.subarray(2), true);
        }
        if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
            return decodeUtf16(raw.subarray(2), false);
        }
        var decoded = decodeLabel(finalCharset(state), raw);
        return decoded === null ? state.text : decoded;
    }
    // A JSON response always decodes UTF-8, whatever its charset says, and the
    // decoder drops a leading byte order mark before the parse.
    function jsonText(state) {
        if (typeof globalThis.TextDecoder !== 'function') {
            return state.text;
        }
        try {
            return new globalThis.TextDecoder('utf-8').decode(bytesOf(state.text));
        }
        catch (error) {
            return state.text;
        }
    }
    function headerValue(state, name) {
        for (var index = 0; index < state.headers_sent.length; index++) {
            if (state.headers_sent[index][0].toLowerCase() === name) {
                return state.headers_sent[index];
            }
        }
        return null;
    }
    function responseHeader(state, name) {
        for (var index = 0; index < state.headers.length; index++) {
            if (state.headers[index][0].toLowerCase() === name) {
                return state.headers[index][1];
            }
        }
        return null;
    }
    // The body is one code point per byte over the host bridge, so an
    // `arraybuffer` view keeps the bytes the server sent.
    function bytesOf(text) {
        var bytes = new Uint8Array(text.length);
        for (var index = 0; index < text.length; index++) {
            bytes[index] = text.charCodeAt(index) & 0xff;
        }
        return bytes;
    }
    // The bytes back to the one-code-point-per-byte text of the bridge.
    function textOfBytes(bytes) {
        var text = '';
        for (var offset = 0; offset < bytes.length; offset += 8192) {
            text += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 8192));
        }
        return text;
    }
    // An object URL names a blob of this realm, so the request never reaches the
    // host: the bytes come from the blob.
    function objectUrlOf(url) {
        if (typeof url !== 'string' || url.slice(0, 5) !== 'blob:') {
            return undefined;
        }
        if (typeof globalThis.__zipObjectUrl !== 'function') {
            return undefined;
        }
        return globalThis.__zipObjectUrl(url);
    }
    // The one range of a `Range` header, or `null` when Fetch answers with a
    // network error: another unit, several ranges or a start past the end.
    function rangeOf(value, size) {
        var text = String(value).replace(/[ \t]/g, '');
        if (text.slice(0, 6).toLowerCase() !== 'bytes=') {
            return null;
        }
        var spec = text.slice(6);
        if (spec.indexOf(',') >= 0) {
            return null;
        }
        var dash = spec.indexOf('-');
        if (dash < 0) {
            return null;
        }
        var startText = spec.slice(0, dash);
        var endText = spec.slice(dash + 1);
        var digits = /^[0-9]+$/;
        if (startText === '' && endText === '') {
            return null;
        }
        if (startText === '') {
            if (!digits.test(endText)) {
                return null;
            }
            var suffix = Number(endText);
            if (suffix === 0 || size === 0) {
                return null;
            }
            return { start: Math.max(size - suffix, 0), end: size - 1 };
        }
        if (!digits.test(startText)) {
            return null;
        }
        var start = Number(startText);
        var end;
        if (endText === '') {
            end = size - 1;
        }
        else {
            if (!digits.test(endText)) {
                return null;
            }
            end = Number(endText);
        }
        if (start >= size || end < start) {
            return null;
        }
        return { start: start, end: Math.min(end, size - 1) };
    }
    // The answer of an object URL: the whole blob, or the one range it holds.
    function blobAnswer(bytes, type, range) {
        var size = bytes.length;
        var contentType = typeof type === 'string' ? type : '';
        var flat = 'Content-Type\u0000' + contentType + '\n';
        if (range === null) {
            flat += 'Content-Length\u0000' + size + '\n';
            return { status: 200, statusText: 'OK', headers: flat, text: textOfBytes(bytes) };
        }
        var part = rangeOf(range, size);
        if (part === null) {
            return null;
        }
        var slice = bytes.subarray(part.start, part.end + 1);
        flat += 'Content-Length\u0000' + slice.length + '\n';
        flat += 'Content-Range\u0000bytes ' + part.start + '-' + part.end + '/' + size + '\n';
        return {
            status: 206, statusText: 'Partial Content', headers: flat, text: textOfBytes(slice)
        };
    }
    function parseFlatHeaders(flat) {
        var list = [];
        if (typeof flat !== 'string' || flat === '') {
            return list;
        }
        var rows = flat.split('\n');
        for (var index = 0; index < rows.length; index++) {
            var split = rows[index].indexOf('\u0000');
            if (split === -1) {
                continue;
            }
            list.push([rows[index].slice(0, split), rows[index].slice(split + 1)]);
        }
        return list;
    }
    // A state change is an `Event`; a transfer event is a `ProgressEvent` that
    // carries the bytes the request moved. The page checks both with
    // `instanceof`, so they come from the event classes of the realm.
    var PROGRESS = {
        loadstart: true, progress: true, load: true, error: true, abort: true,
        loadend: true, timeout: true
    };
    function makeEvent(type, target, loaded, total) {
        if (typeof globalThis.__zipTrustedEvent !== 'function') {
            return { type: type, target: target, currentTarget: target };
        }
        var kind = PROGRESS[type] === true ? 'progress' : 'event';
        return globalThis.__zipTrustedEvent(kind, type, {
            lengthComputable: total > 0,
            loaded: loaded,
            total: total
        }, target);
    }
    // The announced length of a response, or zero when it has no
    // `Content-Length`: a ProgressEvent then reports `lengthComputable` false.
    function responseTotal(headers) {
        for (var index = 0; index < headers.length; index++) {
            if (headers[index][0].toLowerCase() === 'content-length') {
                var value = Number(headers[index][1]);
                return value > 0 && isFinite(value) ? value : 0;
            }
        }
        return 0;
    }
    function reportListenerError(error) {
        if (typeof globalThis.__zipReportException === 'function') {
            globalThis.__zipReportException(error);
        }
    }
    function fire(request, type, loaded, total) {
        var state = stateOf(request);
        var bytes = loaded === undefined ? state.text.length : loaded;
        var event = makeEvent(type, request, bytes, total === undefined ? bytes : total);
        // `XMLHttpRequest` inherits `EventTarget`, so its listeners run through the
        // event system of the realm, as the standard says.
        try {
            request.dispatchEvent(event);
        }
        catch (error) {
            // A listener that throws has no effect on the rest of the dispatch.
        }
    }
    function clearTimeoutTimer(state) {
        if (state.timeout_timer !== null && state.timeout_timer !== undefined &&
            typeof globalThis.clearTimeout === 'function') {
            globalThis.clearTimeout(state.timeout_timer);
        }
        state.timeout_timer = null;
    }
    // Stops the network request of a page request and forgets its timer.
    function cancelNetwork(request) {
        var state = stateOf(request);
        if (state.id >= 0) {
            if (typeof globalThis.__zipFetchCancel === 'function') {
                globalThis.__zipFetchCancel(state.id);
            }
            if (globalThis.__zipXhrPending !== undefined &&
                globalThis.__zipXhrPending !== null &&
                typeof globalThis.__zipXhrPending.delete === 'function') {
                globalThis.__zipXhrPending.delete(state.id);
            }
            if (globalThis.__zipXhrParts !== undefined &&
                globalThis.__zipXhrParts !== null &&
                typeof globalThis.__zipXhrParts.delete === 'function') {
                globalThis.__zipXhrParts.delete(state.id);
            }
            state.id = -1;
        }
        ACTIVE.delete(request);
        clearTimeoutTimer(state);
    }
    // A timeout belongs to the request on the wire, so a host that distinguishes
    // network timers gets it through its own hook; another host uses the plain
    // timer of the page.
    function scheduleTimer(callback, delay) {
        if (typeof globalThis.__zipRequestTimer === 'function') {
            return globalThis.__zipRequestTimer(callback, delay);
        }
        return globalThis.setTimeout(callback, delay);
    }
    function armTimeout(request, delay) {
        var state = stateOf(request);
        clearTimeoutTimer(state);
        if (!(delay > 0) || typeof globalThis.setTimeout !== 'function') {
            return;
        }
        state.timeout_timer = scheduleTimer(function () {
            var current = stateOf(request);
            if (current !== state || current.sent !== true || current.readyState === 4) {
                return;
            }
            current.timeout_timer = null;
            handleTimeout(request);
        }, delay);
    }
    function handleTimeout(request) {
        var state = stateOf(request);
        if (state.sent !== true || state.readyState === 4) {
            return;
        }
        cancelNetwork(request);
        state.sent = false;
        state.failed = true;
        state.document = null;
        state.status = 0;
        state.statusText = '';
        state.text = '';
        state.headers = [];
        state.responseUrl = '';
        setReadyState(request, 4);
        if (state.upload_complete !== true) {
            state.upload_complete = true;
            if (state.upload_events === true) {
                fireUpload(request, 'timeout');
                fireUpload(request, 'loadend');
            }
        }
        fire(request, 'timeout');
        fire(request, 'loadend');
    }
    function setReadyState(request, value) {
        stateOf(request).readyState = value;
        fire(request, 'readystatechange');
    }
    // The upload object of a request: one listener list, and the handlers that
    // the upload cases attach. It is made on the first read of `upload`, so a
    // request that never reads it does no work for it. Its prototype is the
    // interface, because the event-order helper tests `instanceof`.
    function XMLHttpRequestUpload() {
        if (!new.target) {
            throw new TypeError("Failed to construct 'XMLHttpRequestUpload': use 'new'");
        }
    }
    function makeUpload(owner) {
        var listeners = new Map();
        var handlers = {};
        var upload = Object.create(XMLHttpRequestUpload.prototype);
        upload.__listeners = listeners;
        ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'].forEach(function (type) {
            Object.defineProperty(upload, 'on' + type, {
                get: function () { return handlers[type] || null; },
                set: function (value) {
                    if (typeof value === 'function') {
                        handlers[type] = value;
                        var ownerState = STATE.get(owner);
                        if (ownerState !== undefined) {
                            ownerState.upload_listeners = true;
                        }
                    }
                    else {
                        handlers[type] = null;
                    }
                },
                configurable: true
            });
        });
        upload.addEventListener = function (type, listener) {
            if (typeof listener !== 'function')
                return;
            var ownerState = STATE.get(owner);
            if (ownerState !== undefined) {
                ownerState.upload_listeners = true;
            }
            var key = String(type);
            var list = listeners.get(key);
            if (list === undefined) {
                list = [];
                listeners.set(key, list);
            }
            list.push(listener);
        };
        upload.removeEventListener = function (type, listener) {
            var list = listeners.get(String(type));
            if (list === undefined)
                return;
            var index = list.indexOf(listener);
            if (index !== -1)
                list.splice(index, 1);
        };
        return upload;
    }
    function fireUpload(request, type, total, loaded) {
        var upload = request.__upload;
        if (upload === undefined) {
            return;
        }
        var moved = loaded === undefined ? 0 : loaded;
        var event = makeEvent(type, upload, moved, total === undefined ? 0 : total);
        var list = upload.__listeners.get(type);
        if (list !== undefined) {
            list.slice().forEach(function (listener) {
                try {
                    listener.call(upload, event);
                }
                catch (error) {
                    // A listener that throws has no effect on the rest of the dispatch.
                }
            });
        }
        var handler = upload['on' + type];
        if (typeof handler === 'function') {
            try {
                handler.call(upload, event);
            }
            catch (error) {
                // Same rule as above.
                reportListenerError(error);
            }
        }
    }
    function XMLHttpRequest() {
        if (!new.target) {
            throw new TypeError("Failed to construct 'XMLHttpRequest': use 'new'");
        }
        STATE.set(this, {
            readyState: 0,
            status: 0,
            statusText: '',
            text: '',
            headers: [],
            responseUrl: '',
            listeners: new Map(),
            method: null,
            url: null,
            sync: false,
            override: null,
            document: undefined,
            failed: false,
            head_received: false,
            chunks_received: 0,
            headers_sent: [],
            sent: false,
            upload_complete: false,
            upload_listeners: false,
            upload_events: false,
            upload_bytes: 0,
            timeout_timer: null,
            send_time: 0,
            id: -1,
            generation: 0
        });
    }
    XMLHttpRequest.prototype.open = function open(method, url, async) {
        var state = stateOf(this);
        var sync = async === false;
        // A blocking request cannot carry a timeout, so a request that already has
        // one refuses to open in that mode.
        if (sync && (TIMEOUT.get(this) || 0) !== 0) {
            throw domException('A synchronous request has no timeout', 'InvalidAccessError');
        }
        cancelNetwork(this);
        state.generation += 1;
        state.method = String(method).toUpperCase();
        state.url = String(url);
        state.sync = sync;
        state.sent = false;
        state.id = -1;
        state.upload_complete = false;
        state.upload_events = false;
        state.upload_bytes = 0;
        state.headers_sent = [];
        state.status = 0;
        state.statusText = '';
        state.text = '';
        state.headers = [];
        state.responseUrl = '';
        state.document = undefined;
        state.failed = false;
        state.head_received = false;
        state.chunks_received = 0;
        // The standard fires `readystatechange` only when the state changes, so an
        // `open()` after `window.stop()` keeps the opened state without an event.
        var previous = state.readyState;
        state.readyState = 1;
        if (previous !== 1) {
            fire(this, 'readystatechange');
        }
    };
    XMLHttpRequest.prototype.setRequestHeader = function setRequestHeader(name, value) {
        var state = stateOf(this);
        if (state.readyState !== 1 || state.sent === true) {
            throw domException('The request is not open', 'InvalidStateError');
        }
        var header = String(name);
        var text = normalizeValue(String(value));
        if (!validName(header) || invalidValue(text)) {
            throw domException('The header is not valid', 'SyntaxError');
        }
        // A repeated name combines with the earlier values by a comma, as a
        // header list does.
        var existing = headerValue(state, header.toLowerCase());
        if (existing === null) {
            state.headers_sent.push([header, text]);
        }
        else {
            existing[1] = existing[1] + ', ' + text;
        }
    };
    XMLHttpRequest.prototype.send = function send(body) {
        var state = stateOf(this);
        if (state.readyState !== 1 || state.sent === true) {
            throw domException('The request is not open', 'InvalidStateError');
        }
        // A shared buffer can change under the request, so the standard refuses one
        // as a body and accepts only the buffer a typed array copies.
        if (typeof globalThis.SharedArrayBuffer === 'function') {
            if (body instanceof globalThis.SharedArrayBuffer ||
                (ArrayBuffer.isView(body) && body.buffer instanceof globalThis.SharedArrayBuffer)) {
                throw new TypeError('A SharedArrayBuffer is not a valid body');
            }
        }
        state.sent = true;
        state.generation += 1;
        state.send_time = typeof Date.now === 'function' ? Date.now() : 0;
        var generation = state.generation;
        // The body decides part of the headers: a `URLSearchParams` body is
        // form-encoded and carries the form MIME type, and a string body is text.
        var init = bodyInit(body, state.method);
        // A request with no body completes its upload at once, so it fires no
        // upload event.
        state.upload_complete = init.text === null;
        var uploadBytes = init.text === null ? 0 : init.text.length;
        state.upload_bytes = uploadBytes;
        // `send` snapshots the upload listeners registered so far: only those
        // force a preflight and receive the completion events of the upload.
        state.upload_events = state.upload_listeners === true && state.sync !== true &&
            init.text !== null;
        // A blocking request announces nothing before its answer: the standard
        // fires the start events of an asynchronous transfer only, and the response
        // reaches the page before `send` returns.
        if (state.sync !== true) {
            fire(this, 'loadstart');
            if (state.upload_complete !== true) {
                fireUpload(this, 'loadstart', uploadBytes);
            }
        }
        if (init.contentType !== null) {
            var author = headerValue(state, 'content-type');
            if (author === null) {
                state.headers_sent.push(['Content-Type', init.contentType]);
            }
            else if (body instanceof globalThis.URLSearchParams) {
                author[1] = withUtf8Charset(author[1]);
            }
        }
        // A listener of a start event may abort the request or open it again, and
        // then this send is no longer the one it was.
        if (stateOf(this).sent !== true || stateOf(this).generation !== generation) {
            return;
        }
        var flat = '';
        for (var index = 0; index < state.headers_sent.length; index++) {
            flat += state.headers_sent[index][0] + '\u0000' + state.headers_sent[index][1] + '\n';
        }
        var payload = init.text;
        var forcePreflight = state.upload_events === true &&
            state.method !== 'GET' && state.method !== 'HEAD';
        var credentials = CREDENTIALS.get(this) === true ? 'include' : 'same-origin';
        var referrer = pageUrl();
        var policy = referrerPolicy();
        // A blocking request is answered before `send` returns: the state goes from
        // opened straight to done, then `load` and `loadend` follow. A request that
        // fails goes to done with no status and throws `NetworkError`.
        var cspBlocked = false;
        try {
            var cspDoc = cspDocument();
            if (typeof globalThis.__zipMixedContentURL === 'function') {
                var mixedTarget = globalThis.__zipMixedContentURL(state.url, 'xhr', cspDoc);
                if (mixedTarget === null) {
                    cspBlocked = true;
                }
                else if (mixedTarget !== state.url) {
                    state.url = mixedTarget;
                }
            }
            if (typeof globalThis.__zipCSPAllowFetch === 'function' && cspDoc !== null) {
                var cspTarget = state.url;
                try {
                    cspTarget = new URL(state.url, cspDoc.baseURI || cspDoc.URL).href;
                }
                catch (ignored) { }
                if (globalThis.__zipCSPAllowFetch(cspDoc, 'connect-src', cspTarget, {}) === false) {
                    cspBlocked = true;
                }
            }
        }
        catch (ignored) { }
        if (state.sync === true) {
            if (cspBlocked) {
                var deniedSync = stateOf(this);
                deniedSync.failed = true;
                deniedSync.upload_complete = true;
                deniedSync.status = 0;
                deniedSync.statusText = '';
                deniedSync.text = '';
                deniedSync.headers = [];
                deniedSync.responseUrl = '';
                setReadyState(this, 4);
                throw domException('The request failed', 'NetworkError');
            }
            var answer = typeof globalThis.__zipFetchSync === 'function'
                ? globalThis.__zipFetchSync(state.method, state.url, flat, payload, 'follow', referrer, policy, '', credentials, 'cors', false)
                : null;
            if (answer !== null && answer !== undefined &&
                typeof answer[5] === 'string' && answer[5] !== '' &&
                !cspAllowsConnect(answer[5], state.url)) {
                answer = null;
            }
            if (answer === null || answer === undefined) {
                var failed = stateOf(this);
                failed.failed = true;
                failed.upload_complete = true;
                failed.status = 0;
                failed.statusText = '';
                failed.text = '';
                failed.headers = [];
                failed.responseUrl = '';
                setReadyState(this, 4);
                throw domException('The request failed', 'NetworkError');
            }
            var blocking = stateOf(this);
            blocking.upload_complete = true;
            blocking.status = answer[1];
            blocking.statusText = typeof answer[2] === 'string' ? answer[2] : '';
            blocking.headers = parseFlatHeaders(answer[3]);
            blocking.text = typeof answer[4] === 'string' ? answer[4] : '';
            blocking.responseUrl = typeof answer[5] === 'string' ? answer[5] : '';
            setReadyState(this, 4);
            // A listener of that event may abort, and then no transfer ends.
            if (stateOf(this).sent !== true) {
                return;
            }
            fire(this, 'load');
            fire(this, 'loadend');
            return;
        }
        var request = this;
        if (cspBlocked) {
            setTimeout(function () {
                var denied = stateOf(request);
                if (denied.sent !== true || denied.generation !== generation)
                    return;
                denied.failed = true;
                denied.upload_complete = true;
                denied.status = 0;
                denied.statusText = '';
                denied.text = '';
                denied.headers = [];
                denied.responseUrl = '';
                setReadyState(request, 4);
                fire(request, 'error');
                fire(request, 'loadend');
            }, 0);
            return;
        }
        // The identifier the host gave this send, so a response of an earlier
        // request on the same object is dropped after `open` and `send` again.
        var settleId = -1;
        var settle = function (ok, status, statusText, headers, text, url) {
            var record = stateOf(request);
            if (record.sent !== true || record.id !== settleId) {
                return;
            }
            ACTIVE.delete(request);
            clearTimeoutTimer(record);
            if (globalThis.__zipXhrParts !== undefined &&
                globalThis.__zipXhrParts !== null &&
                typeof globalThis.__zipXhrParts.delete === 'function') {
                globalThis.__zipXhrParts.delete(settleId);
            }
            // The response has left the wire, so a listener that aborts must not
            // cancel an identifier the host already settled.
            record.id = -1;
            if (ok === true && typeof url === 'string' && url !== '' &&
                !cspAllowsConnect(url, record.url)) {
                ok = false;
            }
            // A network error never reaches HEADERS_RECEIVED: the response is a
            // failure, so the state goes to done with no status and no header.
            if (ok !== true) {
                record.failed = true;
                record.document = null;
                record.status = 0;
                record.statusText = '';
                record.text = '';
                record.headers = [];
                record.responseUrl = '';
                setReadyState(request, 4);
                if (record.upload_complete !== true) {
                    record.upload_complete = true;
                    if (record.upload_events === true) {
                        fireUpload(request, 'error');
                        fireUpload(request, 'loadend');
                    }
                }
                fire(request, 'error');
                fire(request, 'loadend');
                return;
            }
            // The upload finishes before the response is announced, so its last
            // events belong to the listeners that existed when `send` ran.
            if (record.upload_complete !== true) {
                record.upload_complete = true;
                if (record.upload_events === true) {
                    fireUpload(request, 'progress', record.upload_bytes, record.upload_bytes);
                    fireUpload(request, 'load', record.upload_bytes, record.upload_bytes);
                    fireUpload(request, 'loadend', record.upload_bytes, record.upload_bytes);
                }
            }
            // A response that streamed its head and pieces already fired the state
            // and progress events of the bytes, so only the end remains.
            if (record.head_received === true) {
                record.text = typeof text === 'string' ? text : record.text;
                var streamedTotal = responseTotal(record.headers);
                if (record.chunks_received === 0) {
                    setReadyState(request, 3);
                    if (record.sent !== true) {
                        return;
                    }
                    fire(request, 'progress', record.text.length, streamedTotal);
                    if (record.sent !== true) {
                        return;
                    }
                }
                setReadyState(request, 4);
                fire(request, 'load', record.text.length, streamedTotal);
                fire(request, 'loadend', record.text.length, streamedTotal);
                return;
            }
            // The status and the headers belong to the response, so a listener of
            // the state change to HEADERS_RECEIVED already reads them.
            record.status = status;
            record.statusText = typeof statusText === 'string' ? statusText : '';
            record.headers = parseFlatHeaders(headers);
            record.responseUrl = typeof url === 'string' ? url : '';
            setReadyState(request, 2);
            // A listener of that event may abort, open again or send again. Once it
            // does, this response is no longer the one the request waits for.
            if (record.sent !== true) {
                return;
            }
            record.text = typeof text === 'string' ? text : '';
            var announced = responseTotal(record.headers);
            setReadyState(request, 3);
            if (record.sent !== true) {
                return;
            }
            // The transfer announced its bytes before the done state, as a browser
            // fires `progress` before `load`.
            fire(request, 'progress', record.text.length, announced);
            if (record.sent !== true) {
                return;
            }
            setReadyState(request, 4);
            fire(request, 'load', record.text.length, announced);
            fire(request, 'loadend', record.text.length, announced);
        };
        // The host reports the head and each body piece of a streaming response
        // through this handler, so the state reaches HEADERS_RECEIVED and LOADING
        // before the whole body has arrived.
        var receive = function (kind, first, second, third, fourth) {
            var record = stateOf(request);
            if (record.sent !== true || record.id !== settleId) {
                return;
            }
            if (kind === 'head') {
                if (record.head_received === true) {
                    return;
                }
                record.head_received = true;
                if (record.upload_complete !== true) {
                    record.upload_complete = true;
                    if (record.upload_events === true) {
                        fireUpload(request, 'progress', record.upload_bytes, record.upload_bytes);
                        fireUpload(request, 'load', record.upload_bytes, record.upload_bytes);
                        fireUpload(request, 'loadend', record.upload_bytes, record.upload_bytes);
                    }
                }
                record.status = first;
                record.statusText = typeof second === 'string' ? second : '';
                record.headers = parseFlatHeaders(third);
                record.responseUrl = typeof fourth === 'string' ? fourth : '';
                setReadyState(request, 2);
                return;
            }
            if (kind === 'chunk') {
                if (record.head_received !== true) {
                    return;
                }
                record.text += typeof first === 'string' ? first : '';
                record.chunks_received += 1;
                setReadyState(request, 3);
                if (stateOf(request).sent !== true) {
                    return;
                }
                fire(request, 'progress', record.text.length, responseTotal(record.headers));
            }
        };
        // An object URL names a blob of this realm. The bytes come from it, so the
        // host never sees the request and the range rules of Fetch apply here.
        var object = objectUrlOf(state.url);
        if (object !== undefined && typeof object.arrayBuffer === 'function') {
            // The object URL answers from this realm, so its identifier is the one
            // that settles the request; `__zipXhrPending` is not involved.
            state.id = -2;
            settleId = -2;
            var ranged = headerValue(state, 'range');
            // A synchronous request over an object URL has the bytes at hand, so a
            // range the blob cannot answer fails with a network error before the
            // request leaves `send`.
            if (state.sync === true) {
                if (ranged !== null && rangeOf(ranged[1], object.size) === null) {
                    throw domException('The request failed', 'NetworkError');
                }
                fire(this, 'error');
                fire(this, 'loadend');
                return;
            }
            object.arrayBuffer().then(function (buffer) {
                var answer = blobAnswer(new Uint8Array(buffer), object.type, ranged === null ? null : ranged[1]);
                if (answer === null) {
                    if (stateOf(request).sent === true) {
                        settle(false, 0, '', '', '');
                    }
                    return;
                }
                settle(true, answer.status, answer.statusText, answer.headers, answer.text);
            });
            return;
        }
        if (typeof globalThis.__zipFetchStart !== 'function') {
            state.sent = false;
            fire(this, 'error');
            fire(this, 'loadend');
            return;
        }
        var id = globalThis.__zipFetchStart(state.method, state.url, flat, payload, 'follow', referrer, policy, '', credentials, 'cors', forcePreflight, true);
        if (typeof id !== 'number' || id < 0) {
            fire(this, 'error');
            fire(this, 'loadend');
            return;
        }
        state.id = id;
        settleId = id;
        ACTIVE.add(this);
        globalThis.__zipXhrPending.set(id, settle);
        if (globalThis.__zipXhrParts !== undefined &&
            globalThis.__zipXhrParts !== null) {
            globalThis.__zipXhrParts.set(id, receive);
        }
        var timeout = TIMEOUT.get(this) || 0;
        if (timeout > 0) {
            armTimeout(this, timeout);
        }
    };
    // The state table of the standard. A request in the unsent state, or opened
    // with the send flag unset, keeps its state and fires nothing. A finished
    // request returns to unsent without an event: it did not abort.
    XMLHttpRequest.prototype.abort = function abort() {
        var state = stateOf(this);
        if (state.readyState === 0) {
            return;
        }
        if (state.readyState === 1 && state.sent !== true) {
            return;
        }
        if (state.readyState === 4) {
            // The done state returns to unsent with no event, and the response it
            // carried is gone: no status, no header, no body, no document.
            clearTimeoutTimer(state);
            ACTIVE.delete(this);
            state.sent = false;
            state.readyState = 0;
            state.failed = true;
            state.status = 0;
            state.statusText = '';
            state.text = '';
            state.headers = [];
            state.responseUrl = '';
            state.document = undefined;
            return;
        }
        cancelNetwork(this);
        state.sent = false;
        // The response is a network error before the state reaches done, so the
        // `readystatechange` of that state already reads no status and no header.
        state.failed = true;
        state.document = null;
        state.status = 0;
        state.statusText = '';
        state.text = '';
        state.headers = [];
        state.responseUrl = '';
        setReadyState(this, 4);
        if (state.upload_complete !== true) {
            fireUpload(this, 'abort');
            fireUpload(this, 'loadend');
        }
        fire(this, 'abort');
        fire(this, 'loadend');
        state.readyState = 0;
    };
    Object.defineProperty(XMLHttpRequest.prototype, 'upload', {
        get: function () {
            if (this.__upload === undefined) {
                Object.defineProperty(this, '__upload', {
                    value: makeUpload(this), writable: false, configurable: false
                });
            }
            return this.__upload;
        },
        configurable: true
    });
    // Every value of one name is combined with a comma, as a header list does.
    XMLHttpRequest.prototype.getResponseHeader = function getResponseHeader(name) {
        var state = stateOf(this);
        var wanted = String(name).toLowerCase();
        var values = [];
        for (var index = 0; index < state.headers.length; index++) {
            if (state.headers[index][0].toLowerCase() === wanted) {
                values.push(state.headers[index][1]);
            }
        }
        return values.length === 0 ? null : values.join(', ');
    };
    // One line per name, sorted by lowercase name, with every value of that
    // name combined by a comma, as a header list does.
    XMLHttpRequest.prototype.getAllResponseHeaders = function getAllResponseHeaders() {
        var state = stateOf(this);
        var names = [];
        for (var index = 0; index < state.headers.length; index++) {
            var name = state.headers[index][0].toLowerCase();
            if (names.indexOf(name) === -1) {
                names.push(name);
            }
        }
        names.sort();
        var lines = '';
        for (var sort = 0; sort < names.length; sort++) {
            var ordered = names[sort];
            var values = [];
            for (var other = 0; other < state.headers.length; other++) {
                if (state.headers[other][0].toLowerCase() === ordered) {
                    values.push(state.headers[other][1]);
                }
            }
            lines += ordered + ': ' + values.join(', ') + '\r\n';
        }
        return lines;
    };
    ['readyState', 'status', 'statusText'].forEach(function (name) {
        Object.defineProperty(XMLHttpRequest.prototype, name, {
            get: function () {
                var state = stateOf(this);
                if (name === 'readyState')
                    return state.readyState;
                if (name === 'status')
                    return state.status;
                return state.statusText;
            },
            configurable: true
        });
    });
    // `responseText` exists only while the response is text.
    Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
        get: function () {
            var type = this.__responseType;
            if (type !== undefined && type !== '' && type !== 'text') {
                throw domException('The response is not text', 'InvalidStateError');
            }
            return decodedText(stateOf(this));
        },
        configurable: true
    });
    Object.defineProperty(XMLHttpRequest.prototype, 'response', {
        get: function () {
            var state = stateOf(this);
            var type = this.__responseType || '';
            if (type === '' || type === 'text') {
                return decodedText(state);
            }
            // Every other type reads the finished response only.
            if (state.readyState !== 4) {
                return null;
            }
            if (type === 'json') {
                try {
                    return JSON.parse(jsonText(state));
                }
                catch (error) {
                    return null;
                }
            }
            if (type === 'arraybuffer') {
                return bytesOf(state.text).buffer;
            }
            if (type === 'blob') {
                // The blob carries the final MIME type as written, so a parameter keeps
                // its case; the constructor alone would lowercase the whole type.
                var blob = new Blob([bytesOf(state.text)], { type: '' });
                blob.__type = serializeMimeType(finalMimeType(state));
                return blob;
            }
            if (type === 'document') {
                try {
                    return this.responseXML;
                }
                catch (error) {
                    return null;
                }
            }
            return null;
        },
        configurable: true
    });
    // The URL of the response: the last hop of a redirect chain, and the empty
    // string when the response is a network error or there is none yet.
    Object.defineProperty(XMLHttpRequest.prototype, 'responseURL', {
        get: function () {
            var state = stateOf(this);
            // The URL arrives with the headers, so it is readable from
            // HEADERS_RECEIVED on; a network error and the unsent state have none.
            if (state.readyState < 2 || state.failed === true) {
                return '';
            }
            return typeof state.responseUrl === 'string' ? state.responseUrl : '';
        },
        configurable: true
    });
    // A document response: an HTML or XML final MIME type, parsed by the
    // `DOMParser` of the realm. A type the standard does not accept gives `null`,
    // and an empty response type refuses an HTML document, as the standard does
    // to keep legacy content working.
    Object.defineProperty(XMLHttpRequest.prototype, 'responseXML', {
        get: function () {
            var state = stateOf(this);
            var type = this.__responseType || '';
            if (type !== '' && type !== 'document') {
                throw domException('The response type is not a document', 'InvalidStateError');
            }
            if (state.readyState !== 4 || state.failed === true) {
                return null;
            }
            var mime = finalMimeType(state);
            var essence = mime.type + '/' + mime.subtype;
            var html = essence === 'text/html';
            var xml = essence === 'text/xml' || essence === 'application/xml' ||
                mime.subtype.slice(-4) === '+xml';
            if (!html && !xml) {
                return null;
            }
            if (type === '' && html) {
                return null;
            }
            if (state.document !== undefined) {
                return state.document;
            }
            state.document = null;
            if (typeof globalThis.DOMParser !== 'function') {
                return null;
            }
            try {
                var parsed = new globalThis.DOMParser().parseFromString(state.text, essence);
                state.document = parsed;
            }
            catch (error) {
                state.document = null;
            }
            return state.document;
        },
        configurable: true
    });
    var TYPES = {
        '': true, arraybuffer: true, blob: true, document: true, json: true, text: true
    };
    // The response type is fixed once the body is loading, and a synchronous
    // request refuses it outright. An unknown type is ignored, not stored.
    Object.defineProperty(XMLHttpRequest.prototype, 'responseType', {
        get: function () {
            return this.__responseType || '';
        },
        set: function (next) {
            var state = stateOf(this);
            var value = String(next);
            if (TYPES[value] !== true) {
                return;
            }
            // A worker has no document, so the document response type is ignored.
            if (value === 'document' && globalThis.__zipWorkerRealm === true) {
                return;
            }
            if (state.readyState === 3 || state.readyState === 4) {
                throw domException('The response type is fixed', 'InvalidStateError');
            }
            if (state.sync === true) {
                throw domException('A synchronous request has no response type', 'InvalidAccessError');
            }
            this.__responseType = value;
        },
        configurable: true
    });
    // A blocking request has no timer, so the attribute refuses a value on one.
    Object.defineProperty(XMLHttpRequest.prototype, 'timeout', {
        get: function () {
            var stored = TIMEOUT.get(this);
            return stored === undefined ? 0 : stored;
        },
        set: function (next) {
            var state = stateOf(this);
            if (state.sync === true) {
                throw domException('A synchronous request has no timeout', 'InvalidAccessError');
            }
            var value = Number(next);
            if (!isFinite(value) || value < 0) {
                value = 0;
            }
            else {
                value = Math.floor(value);
            }
            TIMEOUT.set(this, value);
            // The timeout is measured from the start of `send`, so a value set
            // while the request is in flight counts the time already spent.
            if (state.sent === true && state.readyState !== 4) {
                if (value === 0) {
                    clearTimeoutTimer(state);
                }
                else {
                    var now = typeof Date.now === 'function' ? Date.now() : 0;
                    var elapsed = now - state.send_time;
                    var remaining = value - (elapsed > 0 ? elapsed : 0);
                    if (remaining > 0) {
                        armTimeout(this, remaining);
                    }
                    else {
                        var request = this;
                        clearTimeoutTimer(state);
                        state.timeout_timer = scheduleTimer(function () {
                            handleTimeout(request);
                        }, 0);
                    }
                }
            }
        },
        configurable: true
    });
    // The attribute is fixed once the request is in flight: only the unsent and
    // the opened state with no send flag accept a value.
    Object.defineProperty(XMLHttpRequest.prototype, 'withCredentials', {
        get: function () {
            return CREDENTIALS.get(this) === true;
        },
        set: function (next) {
            var state = stateOf(this);
            if (state.readyState !== 0 && state.readyState !== 1) {
                throw domException('The request is not open', 'InvalidStateError');
            }
            if (state.sent === true) {
                throw domException('The request is in flight', 'InvalidStateError');
            }
            CREDENTIALS.set(this, next === true);
        },
        configurable: true
    });
    XMLHttpRequest.prototype.overrideMimeType = function overrideMimeType(mime) {
        var state = stateOf(this);
        if (state.readyState === 3 || state.readyState === 4) {
            throw domException('The MIME type is fixed', 'InvalidStateError');
        }
        // A MIME type that does not parse becomes `application/octet-stream`, as
        // the standard says, so a later read of the blob never sees a failure.
        state.override = parseMimeType(String(mime)) ||
            { type: 'application', subtype: 'octet-stream', parameters: [] };
    };
    // `window.stop()` aborts every asynchronous request of the page in a later
    // task, so the page that calls it receives the abort events asynchronously.
    globalThis.__zipXhrStopAll = function () {
        var active = [];
        ACTIVE.forEach(function (request) { active.push(request); });
        for (var index = 0; index < active.length; index += 1) {
            (function (request) {
                var state = stateOf(request);
                if (state.sent !== true || state.readyState === 4) {
                    return;
                }
                var generation = state.generation;
                globalThis.setTimeout(function () {
                    var current = stateOf(request);
                    if (current !== state || current.generation !== generation) {
                        return;
                    }
                    if (current.sent !== true || current.readyState === 4) {
                        return;
                    }
                    cancelNetwork(request);
                    current.sent = false;
                    current.failed = true;
                    current.document = null;
                    current.status = 0;
                    current.statusText = '';
                    current.text = '';
                    current.headers = [];
                    current.responseUrl = '';
                    setReadyState(request, 4);
                    if (current.upload_complete !== true) {
                        current.upload_complete = true;
                        if (current.upload_events === true) {
                            fireUpload(request, 'abort');
                            fireUpload(request, 'loadend');
                        }
                    }
                    fire(request, 'abort');
                    fire(request, 'loadend');
                    current.readyState = 0;
                }, 0);
            })(active[index]);
        }
    };
    globalThis.XMLHttpRequestUpload = XMLHttpRequestUpload;
    Object.defineProperty(XMLHttpRequest.prototype, Symbol.toStringTag, {
        value: 'XMLHttpRequest', configurable: true
    });
    Object.defineProperty(XMLHttpRequestUpload.prototype, Symbol.toStringTag, {
        value: 'XMLHttpRequestUpload', configurable: true
    });
    Object.defineProperty(XMLHttpRequest, 'UNSENT', { value: 0 });
    Object.defineProperty(XMLHttpRequest, 'OPENED', { value: 1 });
    Object.defineProperty(XMLHttpRequest, 'HEADERS_RECEIVED', { value: 2 });
    Object.defineProperty(XMLHttpRequest, 'LOADING', { value: 3 });
    Object.defineProperty(XMLHttpRequest, 'DONE', { value: 4 });
    Object.defineProperty(XMLHttpRequest.prototype, 'UNSENT', { value: 0 });
    Object.defineProperty(XMLHttpRequest.prototype, 'OPENED', { value: 1 });
    Object.defineProperty(XMLHttpRequest.prototype, 'HEADERS_RECEIVED', { value: 2 });
    Object.defineProperty(XMLHttpRequest.prototype, 'LOADING', { value: 3 });
    Object.defineProperty(XMLHttpRequest.prototype, 'DONE', { value: 4 });
    // `responseXML` parses its document with XML scripting disabled, so its
    // script elements already started. A clone or import of such a script keeps
    // the started mark, as the cloning steps of HTML say, and does not run.
    function markStartedCopy(source, copy) {
        if (source === null || source === undefined || typeof source !== 'object' ||
            copy === null || copy === undefined || typeof copy !== 'object') {
            return;
        }
        if (source.nodeType === 1 &&
            source.localName === 'script' &&
            typeof globalThis.__zipScriptHasStarted === 'function' &&
            typeof globalThis.__zipScriptMarkStarted === 'function' &&
            globalThis.__zipScriptHasStarted(source) === true) {
            globalThis.__zipScriptMarkStarted(copy);
        }
        var from = source.childNodes;
        var to = copy.childNodes;
        if (from === undefined || from === null || to === undefined || to === null ||
            from.length !== to.length) {
            return;
        }
        for (var index = 0; index < from.length; index += 1) {
            markStartedCopy(from[index], to[index]);
        }
    }
    function wrapImportNode() {
        var document_ = globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.importNode !== 'function' ||
            document_.__zipXhrImportNode === true) {
            return;
        }
        var host = document_.importNode;
        var wrapped = function importNode(node, deep) {
            var copy = arguments.length > 1
                ? host.call(this, node, deep)
                : host.call(this, node);
            markStartedCopy(node, copy);
            return copy;
        };
        wrapped.__zipXhrImportNode = true;
        document_.importNode = wrapped;
    }
    wrapImportNode();
    // The Permissions Policy features of the document; `sync-xhr` is the one
    // `XMLHttpRequest` integrates with.
    function installPermissionsPolicy() {
        var document_ = globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_ !== 'object' || document_.permissionsPolicy !== undefined) {
            return;
        }
        Object.defineProperty(document_, 'permissionsPolicy', {
            value: {
                features: function features() { return ['sync-xhr']; }
            },
            configurable: true
        });
    }
    installPermissionsPolicy();
    globalThis.XMLHttpRequest = XMLHttpRequest;
})();
