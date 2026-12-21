  function submitterAttribute(submitter: FormControlLike | null | undefined, name: string): string | null {
    if (submitter === null || submitter === undefined ||
        typeof submitter.getAttribute !== 'function') return null;
    var value = submitter.getAttribute(name);
    return value === null ? null : String(value);
  }

  function submissionMethod(form: FormControlLike, submitter: FormControlLike | null | undefined): string {
    var override = submitterAttribute(submitter, 'formmethod');
    var text = override !== null
      ? override
      : String(form.method === undefined || form.method === null ? 'get' : form.method);
    text = text.toLowerCase();
    return text === 'post' || text === 'dialog' ? text : 'get';
  }

  function submissionTarget(form: FormControlLike, submitter: FormControlLike | null | undefined): string {
    var override = submitterAttribute(submitter, 'formtarget');
    if (override !== null) return override;
    return String(form.target === undefined || form.target === null ? '' : form.target);
  }

  // The address of a submission, as the page writes it. A relative action
  // stays relative, so the frame loader resolves it against the address of the
  // page, as a browser does. A missing or empty action is the document itself.
  function submissionAddress(form: FormControlLike, submitter: FormControlLike | null | undefined): string {
    var attribute = submitterAttribute(submitter, 'formaction');
    if (attribute === null && typeof form.getAttribute === 'function') {
      attribute = form.getAttribute!('action') as string | null;
      if (attribute !== null) attribute = String(attribute);
    }
    if (attribute !== null && attribute !== '') return attribute;
    var document = form.ownerDocument;
    var url = document === null || document === undefined ? null : document.URL;
    return String(url === undefined || url === null ? '' : url);
  }

  // A window needs an absolute address. A relative action resolves against the
  // base URL of the document, while an empty or missing action is already the
  // absolute URL of the document from `submissionAddress`.
  function absoluteAddress(form: FormControlLike, url: string): string {
    var document = form.ownerDocument;
    var base = document === null || document === undefined ? null : document.baseURI;
    if (typeof base !== 'string' || base === '') {
      base = document === null || document === undefined ? null : document.URL;
    }
    if (typeof base !== 'string' || base === '') return url;
    try {
      return new URL(url, base).href;
    } catch (error) {
      return url;
    }
  }

  function canonicalEncoding(label: unknown): string {
    var lower = asciiLowerText(String(label).trim());
    if (lower === '' || lower === 'utf-8' || lower === 'utf8' ||
        lower === 'unicode-1-1-utf-8') return 'UTF-8';
    if (lower === 'iso-8859-1' || lower === 'latin1' || lower === 'iso8859-1' ||
        lower === 'windows-1252' || lower === 'cp1252' || lower === 'us-ascii' ||
        lower === 'ascii') return 'windows-1252';
    return String(label).trim();
  }

  function submissionEncoding(form: FormControlLike | null | undefined): string {
    if (form === null || form === undefined) return 'UTF-8';
    var raw = typeof form.acceptCharset === 'string' ? form.acceptCharset : '';
    var labels = raw.split(',');
    for (var index = 0; index < labels.length; index++) {
      var label = labels[index]!;
      if (label.trim() !== '') return canonicalEncoding(label);
    }
    var document_ = form.ownerDocument;
    if (document_ !== null && document_ !== undefined &&
        typeof document_.characterSet === 'string' && document_.characterSet !== '') {
      return canonicalEncoding(document_.characterSet);
    }
    return 'UTF-8';
  }

  var CP1252_HIGH: Record<number, number> = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
    0x017E: 0x9E, 0x0178: 0x9F
  };

  function encodingKey(encoding: unknown): string {
    var lower = asciiLowerText(String(encoding === undefined || encoding === null
      ? 'UTF-8' : encoding).trim());
    if (lower === 'windows-1252' || lower === 'iso-8859-1' || lower === 'latin1' ||
        lower === 'cp1252' || lower === 'iso8859-1') return 'windows-1252';
    return 'utf-8';
  }

  function normalizeLineEndings(text: unknown): string {
    return String(text).replace(/\r\n|\r|\n/g, '\r\n');
  }

  function utf8Bytes(text: unknown): number[] {
    var value = usvString(text);
    var bytes: number[] = [];
    for (var index = 0; index < value.length; index++) {
      var code = value.codePointAt(index)!;
      if (code > 0xFFFF) index += 1;
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
      } else if (code < 0x10000) {
        bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F),
          0x80 | (code & 0x3F));
      } else {
        bytes.push(0xF0 | (code >> 18), 0x80 | ((code >> 12) & 0x3F),
          0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
      }
    }
    return bytes;
  }

  function charsetBytes(text: unknown, encoding: unknown): number[] {
    if (encodingKey(encoding) === 'utf-8') return utf8Bytes(text);
    var value = usvString(text);
    var bytes: number[] = [];
    for (var index = 0; index < value.length; index++) {
      var code = value.codePointAt(index)!;
      if (code > 0xFFFF) index += 1;
      var byte = null;
      if (code <= 0xFF) byte = code;
      else if (CP1252_HIGH[code] !== undefined) byte = CP1252_HIGH[code]!;
      if (byte === null) {
        var reference = '&#' + code + ';';
        for (var at = 0; at < reference.length; at++) {
          bytes.push(reference.charCodeAt(at));
        }
      } else {
        bytes.push(byte);
      }
    }
    return bytes;
  }

  function binaryString(bytes: number[]): string {
    var out = '';
    for (var index = 0; index < bytes.length; index += 0x2000) {
      var chunk = bytes.slice(index, Math.min(index + 0x2000, bytes.length));
      out += String.fromCharCode.apply(null, chunk);
    }
    return out;
  }

  // One component of a urlencoded body. A space is a `+`, as the encoding says.
  function encodeComponent(text: unknown, encoding: unknown): string {
    var bytes = charsetBytes(normalizeLineEndings(String(text)), encoding);
    var out = '';
    for (var index = 0; index < bytes.length; index++) {
      var byte = bytes[index]!;
      if (byte === 0x20) {
        out += '+';
      } else if ((byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5A) ||
                 (byte >= 0x61 && byte <= 0x7A) || byte === 0x2A || byte === 0x2D ||
                 byte === 0x2E || byte === 0x5F) {
        out += String.fromCharCode(byte);
      } else {
        out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
      }
    }
    return out;
  }

  // A file entry travels as its name in the urlencoded form.
  function entryText(value: unknown): string {
    if (value !== null && typeof value === 'object' &&
        typeof (value as { name?: unknown }).name === 'string' && typeof (value as { size?: unknown }).size === 'number') {
      return String((value as { name?: unknown }).name);
    }
    return String(value);
  }

