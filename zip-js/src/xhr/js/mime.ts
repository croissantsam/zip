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

  function cspDocument(): ZipXhrDocument | null {
    if (typeof document !== 'undefined' && document !== null) return document as unknown as ZipXhrDocument;
    if (globalThis.__zipCSPWorkerDocument) return globalThis.__zipCSPWorkerDocument as unknown as ZipXhrDocument;
    return null;
  }

  function cspAllowsConnect(url: string, original: unknown): boolean {
    var doc = cspDocument();
    if (typeof globalThis.__zipCSPAllowFetch !== 'function' || doc === null) {
      return true;
    }
    var target = url;
    try { target = new URL(url, doc.baseURI || doc.URL).href; } catch (ignored) {}
    var extra: {blockedURI?: string} = {};
    if (typeof original === 'string' && original !== '') extra.blockedURI = original;
    return globalThis.__zipCSPAllowFetch(doc, 'connect-src', target, extra) !== false;
  }

  function referrerPolicy() {
    if (typeof document !== 'undefined' &&
        typeof (document as unknown as ZipXhrDocument).__zipReferrerPolicy === 'string' &&
        (document as unknown as ZipXhrDocument).__zipReferrerPolicy !== '') {
      return (document as unknown as ZipXhrDocument).__zipReferrerPolicy as string;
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
  function withUtf8Charset(value: string): string {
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
  function isHttpWhitespace(character: string | undefined): boolean {
    return character === '\u0020' || character === '\u0009' ||
           character === '\u000a' || character === '\u000d';
  }

  function isTokenCodePoint(character: string | undefined): boolean {
    if (character === undefined) return false;
    var code = character.charCodeAt(0);
    if (code < 0x21 || code > 0x7e) return false;
    return /[!#$%&'*+\-.^_`|~0-9A-Za-z]/.test(character);
  }

  function isQuotedStringCodePoint(character: string | undefined): boolean {
    if (character === undefined) return false;
    var code = character.charCodeAt(0);
    return code === 0x09 || (code >= 0x20 && code <= 0x7e) ||
           (code >= 0x80 && code <= 0xff);
  }

  function allCodePoints(text: string, test: (character: string) => boolean): boolean {
    for (var index = 0; index < text.length; index += 1) {
      if (!test(text[index]!)) return false;
    }
    return text.length > 0;
  }

  // Collecting an HTTP quoted string: the opening quote, then a value that
  // undoes the escapes of the quoted pair rule.
  function collectQuotedString(text: string, start: number): { value: string; position: number } {
    var quote = text[start]!;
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
  function parseMimeType(input: unknown): XhrMimeRecord | null {
    var text = String(input).replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
    var position = 0;
    var type = '';
    while (position < text.length && text[position] !== '/') {
      type += text[position++]!;
    }
    if (!allCodePoints(type, isTokenCodePoint) || position >= text.length) {
      return null;
    }
    position += 1;
    var subtype = '';
    while (position < text.length && text[position] !== ';') {
      subtype += text[position++]!;
    }
    subtype = subtype.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
    if (!allCodePoints(subtype, isTokenCodePoint)) {
      return null;
    }
    var record: XhrMimeRecord = {
      type: type.toLowerCase(),
      subtype: subtype.toLowerCase(),
      parameters: []
    };
    var seen: string[] = [];
    while (position < text.length) {
      position += 1;
      while (position < text.length && isHttpWhitespace(text[position])) {
        position += 1;
      }
      var name = '';
      while (position < text.length && text[position] !== ';' &&
             text[position] !== '=') {
        name += text[position++]!;
      }
      name = name.toLowerCase();
      if (position < text.length) {
        if (text[position] === ';') continue;
        position += 1;
      }
      if (position >= text.length) break;
      var value: string | null = null;
      if (text[position] === '"') {
        var collected = collectQuotedString(text, position);
        value = collected.value;
        position = collected.position;
        while (position < text.length && text[position] !== ';') {
          position += 1;
        }
      } else {
        value = '';
        while (position < text.length && text[position] !== ';') {
          value += text[position++]!;
        }
        value = value.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
        if (value === '') continue;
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
  function serializeMimeType(record: XhrMimeRecord): string {
    var text = record.type + '/' + record.subtype;
    for (var index = 0; index < record.parameters.length; index += 1) {
      var name = record.parameters[index]![0];
      var value = record.parameters[index]![1];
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
  function responseMimeType(state: XhrState): XhrMimeRecord {
    var raw = null;
    for (var index = 0; index < state.headers.length; index += 1) {
      if (state.headers[index]![0].toLowerCase() === 'content-type') {
        raw = state.headers[index]![1];
      }
    }
    if (raw === null) {
      return { type: 'text', subtype: 'xml', parameters: [] };
    }
    var parsed = parseMimeType(raw);
    return parsed === null ? { type: 'text', subtype: 'xml', parameters: [] } : parsed;
  }

  // The override wins over the header, and the header wins over `text/xml`.
  function finalMimeType(state: XhrState): XhrMimeRecord {
    return state.override === null ? responseMimeType(state) : state.override;
  }

  // The charset parameter of a MIME type, or null when it has none.
  function charsetOf(record: XhrMimeRecord): string | null {
    for (var index = 0; index < record.parameters.length; index += 1) {
      if (record.parameters[index]![0] === 'charset') {
        return String(record.parameters[index]![1]).trim();
      }
    }
    return null;
  }

  // The override charset wins, then the response charset, then UTF-8. An
  // override without a charset keeps the charset of the response.
  function finalCharset(state: XhrState): string {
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
  function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
    var text = '';
    for (var index = 0; index + 1 < bytes.length; index += 2) {
      var code = littleEndian
        ? (bytes[index]! | (bytes[index + 1]! << 8))
        : ((bytes[index]! << 8) | bytes[index + 1]!);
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
