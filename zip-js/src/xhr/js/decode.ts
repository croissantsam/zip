  var SHIFT_JIS_DATA = '__SHIFT_JIS_INDEX__';
  var SHIFT_JIS_TABLE: number[] | null = null;
  function shiftJisTable(): number[] {
    if (SHIFT_JIS_TABLE !== null) {
      return SHIFT_JIS_TABLE;
    }
    var table: number[] = new Array(8836);
    var raw = '';
    if (typeof globalThis.atob === 'function') {
      try {
        raw = globalThis.atob(SHIFT_JIS_DATA);
      } catch (error) {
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

  function isShiftJisLabel(label: unknown): boolean {
    var name = String(label).trim().toLowerCase();
    return name === 'shift_jis' || name === 'shift-jis' || name === 'sjis' ||
      name === 'csshiftjis' || name === 'ms932' || name === 'ms_kanji' ||
      name === 'windows-31j' || name === 'x-sjis';
  }

  function decodeShiftJis(bytes: Uint8Array): string {
    var table = shiftJisTable();
    var text = '';
    var index = 0;
    while (index < bytes.length) {
      var byte = bytes[index]!;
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
        var trail = bytes[index + 1]!;
        if ((trail >= 0x40 && trail <= 0x7e) || (trail >= 0x80 && trail <= 0xfc)) {
          var leadOffset = byte < 0xa0 ? 0x81 : 0xc1;
          var trailOffset = trail < 0x7f ? 0x40 : 0x41;
          var pointer = (byte - leadOffset) * 188 + trail - trailOffset;
          var code = pointer >= 0 && pointer < table.length ? table[pointer]! : 0;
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
  function decodeLabel(label: string, raw: Uint8Array): string | null {
    if (isShiftJisLabel(label)) {
      return decodeShiftJis(raw);
    }
    if (typeof globalThis.TextDecoder !== 'function') {
      return null;
    }
    var name = label === '' ? 'utf-8' : label;
    try {
      return new globalThis.TextDecoder(name).decode(raw);
    } catch (error) {
      try {
        return new globalThis.TextDecoder('utf-8').decode(raw);
      } catch (fallback) {
        return null;
      }
    }
  }

  // The text of the response: its bytes decoded by the final charset. A label
  // the realm cannot decode keeps one code point per byte, as the host bridge
  // delivers the body.
  function decodedText(state: XhrState): string {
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
  function jsonText(state: XhrState): string {
    if (typeof globalThis.TextDecoder !== 'function') {
      return state.text;
    }
    try {
      return new globalThis.TextDecoder('utf-8').decode(bytesOf(state.text));
    } catch (error) {
      return state.text;
    }
  }

  function headerValue(state: XhrState, name: string): [string, string] | null {
    for (var index = 0; index < state.headers_sent.length; index++) {
      if (state.headers_sent[index]![0].toLowerCase() === name) {
        return state.headers_sent[index]!;
      }
    }
    return null;
  }

  function responseHeader(state: XhrState, name: string): string | null {
    for (var index = 0; index < state.headers.length; index++) {
      if (state.headers[index]![0].toLowerCase() === name) {
        return state.headers[index]![1];
      }
    }
    return null;
  }

  // The body is one code point per byte over the host bridge, so an
  // `arraybuffer` view keeps the bytes the server sent.
  function bytesOf(text: string): Uint8Array {
    var bytes = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index++) {
      bytes[index] = text.charCodeAt(index) & 0xff;
    }
    return bytes;
  }

  // The bytes back to the one-code-point-per-byte text of the bridge.
  function textOfBytes(bytes: Uint8Array): string {
    var text = '';
    for (var offset = 0; offset < bytes.length; offset += 8192) {
      text += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 8192) as unknown as number[]);
    }
    return text;
  }

  // An object URL names a blob of this realm, so the request never reaches the
  // host: the bytes come from the blob.
  function objectUrlOf(url: unknown): unknown {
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
  function rangeOf(value: unknown, size: number): { start: number; end: number } | null {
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
    } else {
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
  function blobAnswer(bytes: Uint8Array, type: unknown, range: unknown): { status: number; statusText: string; headers: string; text: string } | null {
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

  function parseFlatHeaders(flat: unknown): [string, string][] {
    var list: [string, string][] = [];
    if (typeof flat !== 'string' || flat === '') {
      return list;
    }
    var rows = flat.split('\n');
    for (var index = 0; index < rows.length; index++) {
      var split = rows[index]!.indexOf('\u0000');
      if (split === -1) {
        continue;
      }
      list.push([rows[index]!.slice(0, split), rows[index]!.slice(split + 1)]);
    }
    return list;
  }

  // A state change is an `Event`; a transfer event is a `ProgressEvent` that
  // carries the bytes the request moved. The page checks both with
  // `instanceof`, so they come from the event classes of the realm.
