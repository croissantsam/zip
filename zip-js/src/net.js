// The network surface of a page: Headers, Request, Response and fetch.
//
// Installed once per realm by `zip_js::net::install`. The classes live here, in
// JavaScript, because they need no DOM wrapper: the header list is plain data
// and a body is bytes. The host bridge is at the bottom of the file: a body
// crosses it as one code point per byte, so binary content survives.
(function () {
  'use strict';

  if (globalThis.__zipNetworkClasses === true) {
    return;
  }
  globalThis.__zipNetworkClasses = true;

  var HEADERS = new WeakMap();
  var REQUESTS = new WeakMap();
  var RESPONSES = new WeakMap();
  var ITERATORS = new WeakMap();

  // ---------------------------------------------------------------- bytes --

  // A header name or value is a byte string in the standard. A code point above
  // 255 has no byte, so the conversion throws, as WebIDL says.
  function toByteString(value) {
    var text = String(value);
    for (var index = 0; index < text.length; index++) {
      if (text.charCodeAt(index) > 0xff) {
        throw new TypeError('Value is not a byte string');
      }
    }
    return text;
  }

  // The content type a body implies, or null when it implies none. A Blob
  // with no type and a buffer impose none.
  function bodyContentType(body) {
    if (body === null || body === undefined) {
      return null;
    }
    if (typeof body === 'string') {
      return 'text/plain;charset=UTF-8';
    }
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
      return null;
    }
    if (body instanceof URLSearchParams) {
      return 'application/x-www-form-urlencoded;charset=UTF-8';
    }
    if (typeof Blob === 'function' && body instanceof Blob) {
      return body.type === '' ? null : body.type;
    }
    if (typeof FormData === 'function' && body instanceof FormData) {
      return 'multipart/form-data; boundary=' + FORM_BOUNDARY;
    }
    return null;
  }

  // The boundary of a FormData body that this page serializes, and the bytes
  // of its multipart form. The same form goes into a request body and into a
  // Response body, and `formData()` reads it back.
  var FORM_BOUNDARY = '----ZipFormBoundary7MA4YWxkTrZu0gW';

  function escapeMultipartName(text) {
    return String(text).replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
  }

  function unescapeMultipartName(text) {
    return String(text).replace(/%22/g, '"').replace(/%0D/g, '\r').replace(/%0A/g, '\n');
  }

  function serializeFormData(form) {
    var parts = [];
    var iterator = form.entries();
    for (;;) {
      var step = iterator.next();
      if (step.done) {
        break;
      }
      var name = step.value[0];
      var value = step.value[1];
      parts.push(encodeUtf8('--' + FORM_BOUNDARY + '\r\n'));
      if (typeof Blob === 'function' && value instanceof Blob) {
        var filename = typeof value.name === 'string' && value.name !== ''
          ? value.name : 'blob';
        var type = typeof value.type === 'string' && value.type !== ''
          ? value.type : 'application/octet-stream';
        parts.push(encodeUtf8('Content-Disposition: form-data; name="' +
          escapeMultipartName(name) + '"; filename="' +
          escapeMultipartName(filename) + '"\r\nContent-Type: ' + type +
          '\r\n\r\n'));
        if (typeof Blob.__bytes === 'function') {
          parts.push(new Uint8Array(Blob.__bytes(value)));
        }
        parts.push(encodeUtf8('\r\n'));
      } else {
        parts.push(encodeUtf8('Content-Disposition: form-data; name="' +
          escapeMultipartName(name) + '"\r\n\r\n'));
        parts.push(encodeUtf8(String(value)));
        parts.push(encodeUtf8('\r\n'));
      }
    }
    parts.push(encodeUtf8('--' + FORM_BOUNDARY + '--\r\n'));
    var total = 0;
    for (var index = 0; index < parts.length; index++) {
      total += parts[index].length;
    }
    var out = new Uint8Array(total);
    var at = 0;
    for (index = 0; index < parts.length; index++) {
      out.set(parts[index], at);
      at += parts[index].length;
    }
    return out;
  }

  // The bytes of a body source, and the stream when the body is one. A
  // `FormData` is serialized here so the host and `formData()` see the same
  // bytes.
  function bodySource(body) {
    if (typeof globalThis.ReadableStream === 'function' &&
        body instanceof globalThis.ReadableStream) {
      return { buffer: null, stream: body };
    }
    if (typeof FormData === 'function' && body instanceof FormData) {
      return { buffer: serializeFormData(body), stream: null };
    }
    return { buffer: toBodyBytes(body), stream: null };
  }

  // UTF-8 without TextEncoder: a lone surrogate becomes U+FFFD, as the
  // standard encoder does.
  function encodeUtf8(text) {
    var bytes = [];
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        var low = text.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
          index += 1;
        }
      }
      if (code >= 0xd800 && code <= 0xdfff) {
        code = 0xfffd;
      }
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f),
                   0x80 | (code & 0x3f));
      } else {
        bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f),
                   0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  }

  // UTF-8 without TextDecoder. A malformed sequence becomes U+FFFD. One
  // leading byte order mark is not part of the text, as the UTF-8 decode
  // algorithm of the Encoding standard says.
  function decodeUtf8(bytes) {
    var text = '';
    var index = 0;
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      index = 3;
    }
    while (index < bytes.length) {
      var byte = bytes[index];
      var code = 0xfffd;
      var width = 1;
      if (byte < 0x80) {
        code = byte;
      } else if (byte >= 0xc2 && byte <= 0xdf && index + 1 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80) {
        code = ((byte & 0x1f) << 6) | (bytes[index + 1] & 0x3f);
        width = 2;
      } else if (byte >= 0xe0 && byte <= 0xef && index + 2 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80 &&
                 (bytes[index + 2] & 0xc0) === 0x80) {
        code = ((byte & 0x0f) << 12) | ((bytes[index + 1] & 0x3f) << 6) |
               (bytes[index + 2] & 0x3f);
        width = 3;
      } else if (byte >= 0xf0 && byte <= 0xf4 && index + 3 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80 &&
                 (bytes[index + 2] & 0xc0) === 0x80 &&
                 (bytes[index + 3] & 0xc0) === 0x80) {
        code = ((byte & 0x07) << 18) | ((bytes[index + 1] & 0x3f) << 12) |
               ((bytes[index + 2] & 0x3f) << 6) | (bytes[index + 3] & 0x3f);
        width = 4;
      }
      if (code > 0xffff) {
        code -= 0x10000;
        text += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      } else {
        text += String.fromCharCode(code);
      }
      index += width;
    }
    return text;
  }

  // A body is bytes. A string is encoded as UTF-8, a buffer is copied.
  function toBodyBytes(body) {
    if (body === null || body === undefined) {
      return null;
    }
    if (typeof body === 'string') {
      return encodeUtf8(body);
    }
    if (body instanceof ArrayBuffer) {
      return new Uint8Array(body.slice(0));
    }
    if (ArrayBuffer.isView(body)) {
      return new Uint8Array(body.buffer.slice(body.byteOffset,
                                              body.byteOffset + body.byteLength));
    }
    if (body instanceof URLSearchParams) {
      return encodeUtf8(String(body));
    }
    // A Blob keeps its bytes in the realm, so they are read here without a
    // promise. Another body with `arrayBuffer` is a stream of the page, which
    // the host cannot read: it stays empty.
    if (typeof Blob === 'function' && body instanceof Blob &&
        typeof Blob.__bytes === 'function') {
      return new Uint8Array(Blob.__bytes(body));
    }
    if (typeof body === 'object' && typeof body.arrayBuffer === 'function') {
      return null;
    }
    if (typeof globalThis.ReadableStream === 'function' &&
        body instanceof globalThis.ReadableStream) {
      return null;
    }
    return encodeUtf8(String(body));
  }

  // The bytes of one string, one byte per character: the host form.
  function toByteStringBody(bytes) {
    var text = '';
    for (var index = 0; index < bytes.length; index += 0x2000) {
      text += String.fromCharCode.apply(
        null, bytes.subarray(index, Math.min(index + 0x2000, bytes.length)));
    }
    return text;
  }

  // The reverse: a string with one code point per byte.
  function fromByteStringBody(text) {
    var bytes = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index++) {
      bytes[index] = text.charCodeAt(index) & 0xff;
    }
    return bytes;
  }

  // ---------------------------------------------------------------- names --

  // An HTTP token: the name rule of the Fetch standard.
  var TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

  function normalizeName(name) {
    var text = toByteString(name);
    if (text === '' || !TOKEN.test(text)) {
      throw new TypeError("Invalid header name: '" + text + "'");
    }
    return text.toLowerCase();
  }

  // The value rule of the Fetch standard: trim HTTP whitespace, refuse a NUL,
  // a CR or an LF that is not part of an obs-fold, then unfold.
  function normalizeValue(value) {
    var text = toByteString(value).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
    if (/[\0\r\n]/.test(text.replace(/\r\n[\t ]+/g, ''))) {
      throw new TypeError('Invalid header value');
    }
    return text.replace(/\r\n[\t ]+/g, ' ');
  }

  // --------------------------------------------------------------- guards --

  // The header names a page cannot set on a request, from the Fetch standard.
  var FORBIDDEN_REQUEST = {
    'accept-charset': true, 'accept-encoding': true,
    'access-control-request-headers': true,
    'access-control-request-method': true, 'connection': true,
    'content-length': true, 'cookie': true, 'cookie2': true, 'date': true,
    'dnt': true, 'expect': true, 'host': true, 'keep-alive': true, 'origin': true,
    'referer': true, 'set-cookie': true, 'te': true, 'trailer': true,
    'transfer-encoding': true, 'upgrade': true, 'via': true,
    // Compression dictionary names: forbidden for a request, allowed in a
    // response and in a list with no guard.
    'available-dictionary': true, 'dictionary-id': true
  };

  // The names that cannot be written on a response.
  var FORBIDDEN_RESPONSE = {
    'set-cookie': true, 'set-cookie2': true
  };

  // The three names whose value cannot carry an HTTP method of its own.
  var METHOD_OVERRIDE = {
    'x-http-method-override': true, 'x-http-method': true,
    'x-method-override': true
  };

  var FORBIDDEN_METHODS = { 'CONNECT': true, 'TRACE': true, 'TRACK': true };

  // The values of `RequestInit.redirect`.
  var REDIRECT_MODES = { follow: true, error: true, manual: true };

  // The values of `RequestInit.cache` and `RequestInit.credentials`.
  var CACHE_MODES = {
    'default': true, 'no-store': true, reload: true, 'no-cache': true,
    'force-cache': true, 'only-if-cached': true
  };
  var CREDENTIALS_MODES = { omit: true, 'same-origin': true, include: true };

  // The values of `RequestInit.referrerPolicy`.
  var REFERRER_POLICIES = {
    'no-referrer': true,
    'no-referrer-when-downgrade': true,
    'origin': true,
    'origin-when-cross-origin': true,
    'same-origin': true,
    'strict-origin': true,
    'strict-origin-when-cross-origin': true,
    'unsafe-url': true
  };

  // The URL of the document that makes a request, which `Referer` carries.
  function defaultReferrer() {
    if (typeof document !== 'undefined' &&
        document.__zipReferrerPolicy === 'no-referrer') {
      return '';
    }
    if (typeof document !== 'undefined' && typeof document.URL === 'string' &&
        document.URL !== '') {
      return document.URL;
    }
    if (typeof location !== 'undefined' && typeof location.href === 'string') {
      return location.href;
    }
    return '';
  }

  function isForbidden(name) {
    return FORBIDDEN_REQUEST[name] === true ||
        name.slice(0, 6) === 'proxy-' || name.slice(0, 4) === 'sec-';
  }

  // A method-override value is refused when one of its comma-separated entries
  // is a forbidden method. A longer token, or one inside quotes, is allowed.
  function carriesForbiddenMethod(value) {
    var entries = value.split(',');
    for (var index = 0; index < entries.length; index++) {
      var entry = entries[index].replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
      if (FORBIDDEN_METHODS[entry.toUpperCase()] === true) {
        return true;
      }
    }
    return false;
  }

  // The MIME type of a value, lowercased, without its parameters.
  function mimeTypeOf(value) {
    return value.split(';')[0].replace(/[\t\n\r ]+/g, '').toLowerCase();
  }

  var SAFELISTED_CONTENT_TYPES = {
    'application/x-www-form-urlencoded': true,
    'multipart/form-data': true,
    'text/plain': true
  };

  // The bytes a CORS-safelisted value may not carry: C0 controls other than the
  // tab, the double quote, the parentheses, and the delimiters of the list.
  var SAFELIST_FORBIDDEN = {
    0x22: true, 0x28: true, 0x29: true, 0x3a: true, 0x3c: true, 0x3e: true,
    0x3f: true, 0x40: true, 0x5b: true, 0x5c: true, 0x5d: true, 0x7b: true,
    0x7d: true, 0x7f: true
  };

  function corsSafelistedValue(text) {
    if (text.length > 128) {
      return false;
    }
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if ((code < 0x20 && code !== 0x09) || SAFELIST_FORBIDDEN[code] === true) {
        return false;
      }
    }
    return true;
  }

  // A no-CORS-safelisted request header: four names, a value at most 128 bytes
  // of the allowed bytes, and for content-type a MIME essence a simple request
  // may carry.
  function corsSafelisted(name, value) {
    var text = toByteString(value);
    if (!corsSafelistedValue(text)) {
      return false;
    }
    if (name === 'content-type') {
      return SAFELISTED_CONTENT_TYPES[mimeTypeOf(text)] === true;
    }
    if (name === 'accept' || name === 'accept-language' ||
        name === 'content-language') {
      return true;
    }
    return false;
  }

  // ----------------------------------------------------------- header list --

  function stateOf(headers) {
    var state = HEADERS.get(headers);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function hasName(list, name) {
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === name) {
        return true;
      }
    }
    return false;
  }

  function combinedValue(list, name) {
    var parts = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === name) {
        parts.push(list[index][1]);
      }
    }
    return parts.length === 0 ? null : parts.join(', ');
  }

  // The names of a list, sorted the way the standard sorts them.
  function sortedNames(list) {
    var names = [];
    for (var index = 0; index < list.length; index++) {
      if (names.indexOf(list[index][0]) === -1) {
        names.push(list[index][0]);
      }
    }
    names.sort();
    return names;
  }

  // The iterator order: names sorted, values of one name combined, except
  // `set-cookie`, whose values stay apart and keep their order.
  function sortedEntries(list) {
    var names = sortedNames(list);
    var entries = [];
    for (var index = 0; index < names.length; index++) {
      var name = names[index];
      if (name === 'set-cookie') {
        for (var position = 0; position < list.length; position++) {
          if (list[position][0] === name) {
            entries.push([name, list[position][1]]);
          }
        }
      } else {
        entries.push([name, combinedValue(list, name)]);
      }
    }
    return entries;
  }

  // Remembers the case of the first name the page wrote for a header, so the
  // request can carry that case on the wire while the list keeps the lowercase
  // form of the standard.
  function rememberName(state, raw, name) {
    if (state.names === undefined) {
      state.names = Object.create(null);
    }
    if (state.names[name] === undefined) {
      state.names[name] = raw;
    }
  }

  // Adds one header when its guard allows it. A repeated name joins the first
  // value with `, `, as the standard says; `set-cookie` keeps its own pairs.
  function appendHeader(state, name, value) {
    var raw = toByteString(name);
    name = normalizeName(raw);
    value = normalizeValue(value);
    if (!guardAllows(state, name, value, true)) {
      return;
    }
    rememberName(state, raw, name);
    if (name !== 'set-cookie') {
      for (var index = 0; index < state.list.length; index++) {
        if (state.list[index][0] === name) {
          state.list[index][1] = state.list[index][1] + ', ' + value;
          return;
        }
      }
    }
    state.list.push([name, value]);
  }

  function setHeader(state, name, value) {
    var raw = toByteString(name);
    name = normalizeName(raw);
    value = normalizeValue(value);
    if (!guardAllows(state, name, value, false)) {
      return;
    }
    rememberName(state, raw, name);
    var first = -1;
    for (var index = state.list.length - 1; index >= 0; index--) {
      if (state.list[index][0] === name) {
        first = index;
        state.list.splice(index, 1);
      }
    }
    if (first === -1) {
      state.list.push([name, value]);
    } else {
      state.list.splice(first, 0, [name, value]);
    }
  }

  function guardAllows(state, name, value, appending) {
    var guard = state.guard;
    if (guard === 'none') {
      return true;
    }
    if (guard === 'immutable') {
      throw new TypeError('Headers are immutable');
    }
    if (guard === 'request') {
      if (isForbidden(name)) {
        return false;
      }
      if (METHOD_OVERRIDE[name] === true && carriesForbiddenMethod(value)) {
        return false;
      }
      return true;
    }
    if (guard === 'request-no-cors') {
      if (appending && hasName(state.list, name)) {
        return false;
      }
      return corsSafelisted(name, value);
    }
    return FORBIDDEN_RESPONSE[name] !== true;
  }

  function fillList(state, init) {
    if (init === null) {
      throw new TypeError('HeadersInit must not be null');
    }
    var kind = typeof init;
    if (kind !== 'object' && kind !== 'function') {
      throw new TypeError('HeadersInit is not an object');
    }
    // The union of a sequence and a record is resolved by reading @@iterator
    // once, and only once: a proxy logs that read.
    var method = init[Symbol.iterator];
    if (method !== undefined && method !== null) {
      if (typeof method !== 'function') {
        throw new TypeError('The iterator of HeadersInit is not callable');
      }
      var iterator = method.call(init);
      if (iterator === null || typeof iterator !== 'object') {
        throw new TypeError('The iterator of HeadersInit is not an object');
      }
      for (;;) {
        var step = iterator.next();
        if (step === null || typeof step !== 'object') {
          throw new TypeError('The iterator result is not an object');
        }
        if (step.done) {
          return;
        }
        var items = toSequence(step.value);
        if (items.length !== 2) {
          throw new TypeError('A header pair needs exactly two items');
        }
        appendHeader(state, items[0], items[1]);
      }
    }
    // The record rule: every own key, its descriptor, then its value.
    var keys = Reflect.ownKeys(init);
    for (var position = 0; position < keys.length; position++) {
      var key = keys[position];
      var descriptor = Object.getOwnPropertyDescriptor(init, key);
      if (descriptor === undefined || descriptor.enumerable !== true) {
        continue;
      }
      if (typeof key === 'symbol') {
        // An enumerable symbol key has no byte string, so the conversion of
        // the key throws before the value is read.
        throw new TypeError('A header name cannot be a symbol');
      }
      // The name is checked before the value is read, as the suite observes.
      normalizeName(key);
      appendHeader(state, key, init[key]);
    }
  }

  // Reads one value as a sequence of items, like WebIDL does.
  function toSequence(value) {
    if (value === null || typeof value !== 'object') {
      throw new TypeError('A header pair is not an object');
    }
    var method = value[Symbol.iterator];
    if (typeof method !== 'function') {
      throw new TypeError('A header pair is not iterable');
    }
    var iterator = method.call(value);
    if (iterator === null || typeof iterator !== 'object') {
      throw new TypeError('A header pair has no iterator');
    }
    var items = [];
    for (;;) {
      var step = iterator.next();
      if (step === null || typeof step !== 'object') {
        throw new TypeError('The iterator result is not an object');
      }
      if (step.done) {
        return items;
      }
      items.push(step.value);
    }
  }

  // ------------------------------------------------------------- iterator --

  var ARRAY_ITERATOR =
      Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));

  var ITERATOR = Object.create(ARRAY_ITERATOR);
  Object.defineProperty(ITERATOR, 'next', {
    value: function next() {
      var state = ITERATORS.get(this);
      if (state === undefined) {
        throw new TypeError('Illegal invocation');
      }
      // The header list is live: a write between two steps is visible, and
      // the iterator keeps its place in the new order.
      var entries = sortedEntries(state.list);
      if (state.index >= entries.length) {
        return { value: undefined, done: true };
      }
      var entry = entries[state.index];
      state.index += 1;
      if (state.kind === 'key') {
        return { value: entry[0], done: false };
      }
      if (state.kind === 'value') {
        return { value: entry[1], done: false };
      }
      return { value: entry, done: false };
    },
    writable: true,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(ITERATOR, Symbol.toStringTag, {
    value: 'Headers Iterator',
    configurable: true
  });
  Object.defineProperty(ITERATOR, Symbol.iterator, {
    value: function () { return this; },
    writable: true,
    configurable: true
  });

  function makeIterator(state, kind) {
    var iterator = Object.create(ITERATOR);
    ITERATORS.set(iterator, { list: state.list, kind: kind, index: 0 });
    return iterator;
  }

  // --------------------------------------------------------------- Headers --

  function Headers(init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Headers': use 'new'");
    }
    var state = { list: [], guard: 'none' };
    HEADERS.set(this, state);
    if (init !== undefined) {
      fillList(state, init);
    }
  }

  // One Headers object for a host object that owns a guarded list.
  function headersFor(state) {
    var headers = Object.create(Headers.prototype);
    HEADERS.set(headers, state);
    return headers;
  }

  function defineMethod(object, name, method) {
    Object.defineProperty(object, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }

  defineMethod(Headers.prototype, 'append', function append(name, value) {
    appendHeader(stateOf(this), name, value);
  });
  defineMethod(Headers.prototype, 'delete', function (name) {
    var state = stateOf(this);
    var target = normalizeName(name);
    if (state.guard === 'immutable') {
      throw new TypeError('Headers are immutable');
    }
    for (var index = state.list.length - 1; index >= 0; index--) {
      if (state.list[index][0] === target) {
        state.list.splice(index, 1);
      }
    }
  });
  defineMethod(Headers.prototype, 'get', function get(name) {
    return combinedValue(stateOf(this).list, normalizeName(name));
  });
  defineMethod(Headers.prototype, 'getSetCookie', function getSetCookie() {
    var values = [];
    var list = stateOf(this).list;
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === 'set-cookie') {
        values.push(list[index][1]);
      }
    }
    return values;
  });
  defineMethod(Headers.prototype, 'has', function has(name) {
    return combinedValue(stateOf(this).list, normalizeName(name)) !== null;
  });
  defineMethod(Headers.prototype, 'set', function set(name, value) {
    setHeader(stateOf(this), name, value);
  });
  defineMethod(Headers.prototype, 'keys', function keys() {
    return makeIterator(stateOf(this), 'key');
  });
  defineMethod(Headers.prototype, 'values', function values() {
    return makeIterator(stateOf(this), 'value');
  });
  defineMethod(Headers.prototype, 'entries', function entries() {
    return makeIterator(stateOf(this), 'entry');
  });
  defineMethod(Headers.prototype, 'forEach', function forEach(callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback of forEach is not a function');
    }
    var entries = sortedEntries(stateOf(this).list);
    for (var index = 0; index < entries.length; index++) {
      callback.call(thisArg, entries[index][1], entries[index][0], this);
    }
  });
  defineMethod(Headers.prototype, Symbol.iterator, Headers.prototype.entries);
  Object.defineProperty(Headers.prototype, Symbol.toStringTag, {
    value: 'Headers',
    configurable: true
  });

  // ------------------------------------------------------------------ Body --

  // One chunk as bytes: a buffer, a view of one, or a string.
  function chunkBytes(value) {
    if (value instanceof Uint8Array) {
      return value;
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return encodeUtf8(String(value));
  }

  // The stream of a body that holds its bytes already: the bytes go out in
  // chunks of at most 16 KiB. A body that is a stream keeps that stream.
  function bodyStream(record) {
    if (record.stream !== null && record.stream !== undefined) {
      return record.stream;
    }
    if (record.buffer === null || record.buffer === undefined ||
        record.nullBody === true) {
      return null;
    }
    var bytes = record.buffer;
    var offset = 0;
    record.stream = new globalThis.ReadableStream({
      pull: function (controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        var end = Math.min(offset + 16 * 1024, bytes.length);
        controller.enqueue(bytes.slice(offset, end));
        offset = end;
      }
    });
    return record.stream;
  }

  function readStream(stream) {
    if (typeof stream.getReader !== 'function') {
      return Promise.reject(new TypeError('The body is not a readable stream'));
    }
    var reader = stream.getReader();
    var chunks = [];
    var total = 0;
    function step() {
      return reader.read().then(function (result) {
        if (result.done) {
          var out = new Uint8Array(total);
          var at = 0;
          for (var index = 0; index < chunks.length; index++) {
            out.set(chunks[index], at);
            at += chunks[index].length;
          }
          if (typeof reader.releaseLock === 'function') {
            reader.releaseLock();
          }
          return out;
        }
        var chunk = chunkBytes(result.value);
        chunks.push(chunk);
        total += chunk.length;
        return step();
      });
    }
    return step();
  }

  function bodyRecord(owner) {
    return owner.__zipBody === undefined ? {} : owner.__zipBody;
  }

  function checkUnused(record) {
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
  }

  // The bytes of one body, read once. A body that is a stream is drained.
  function bodyBytes(record) {
    checkUnused(record);
    record.bodyUsed = true;
    if (record.stream !== null && record.stream !== undefined) {
      return readStream(record.stream);
    }
    if (record.buffer === null || record.buffer === undefined ||
        record.nullBody === true) {
      return Promise.resolve(new Uint8Array(0));
    }
    return Promise.resolve(record.buffer);
  }

  // Reads one multipart form back into a `FormData`. The boundary comes from
  // the Content-Type header, and a body of another type is a TypeError.
  function parseMultipart(bytes, contentType) {
    var type = String(contentType || '');
    if (mimeTypeOf(type) !== 'multipart/form-data') {
      throw new TypeError('The body is not multipart/form-data');
    }
    var match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
    if (match === null) {
      throw new TypeError('The multipart body has no boundary');
    }
    var boundary = (match[1] || match[2]).replace(/[\t\n\r ]+$/g, '');
    var delimiter = encodeUtf8('--' + boundary);
    function find(from, needle) {
      for (var at = from; at + needle.length <= bytes.length; at++) {
        var same = true;
        for (var index = 0; index < needle.length; index++) {
          if (bytes[at + index] !== needle[index]) {
            same = false;
            break;
          }
        }
        if (same) {
          return at;
        }
      }
      return -1;
    }
    var form = new FormData();
    var start = find(0, delimiter);
    while (start !== -1) {
      var at = start + delimiter.length;
      if (bytes[at] === 0x2d && bytes[at + 1] === 0x2d) {
        break;
      }
      if (bytes[at] === 0x0d && bytes[at + 1] === 0x0a) {
        at += 2;
      } else if (bytes[at] === 0x0a) {
        at += 1;
      }
      var next = find(at, delimiter);
      if (next === -1) {
        break;
      }
      var end = next;
      if (end >= 2 && bytes[end - 2] === 0x0d && bytes[end - 1] === 0x0a) {
        end -= 2;
      } else if (end >= 1 && bytes[end - 1] === 0x0a) {
        end -= 1;
      }
      var part = bytes.subarray(at, end);
      var split = findHeaderEnd(part);
      if (split.index !== -1) {
        var headText = decodeUtf8(part.subarray(0, split.index));
        var content = part.subarray(split.index + split.length);
        var disposition = '';
        var lines = headText.split(/\r?\n/);
        for (var l = 0; l < lines.length; l++) {
          var colon = lines[l].indexOf(':');
          if (colon !== -1 &&
              lines[l].slice(0, colon).trim().toLowerCase() === 'content-disposition') {
            disposition = lines[l].slice(colon + 1).trim();
          }
        }
        var nameMatch = /name="([^"]*)"/.exec(disposition);
        var fileMatch = /filename="([^"]*)"/.exec(disposition);
        if (nameMatch !== null) {
          var name = unescapeMultipartName(nameMatch[1]);
          if (fileMatch !== null) {
            var filename = unescapeMultipartName(fileMatch[1]);
            form.append(name, new File([content.slice(0)], filename), filename);
          } else {
            form.append(name, decodeUtf8(content));
          }
        }
      }
      start = next;
    }
    return form;
  }

  // The end of the field lines of one multipart part: CRLF CRLF or LF LF.
  function findHeaderEnd(part) {
    for (var at = 0; at < part.length; at++) {
      if (part[at] === 0x0d && part[at + 1] === 0x0a &&
          part[at + 2] === 0x0d && part[at + 3] === 0x0a) {
        return { index: at, length: 4 };
      }
      if (part[at] === 0x0a && part[at + 1] === 0x0a) {
        return { index: at, length: 2 };
      }
    }
    return { index: -1, length: 0 };
  }

  function installBody(prototype) {
    defineMethod(prototype, 'text', function text() {
      var bytes = bodyBytes(bodyRecord(this));
      return bytes.then(decodeUtf8);
    });
    defineMethod(prototype, 'bytes', function bytes() {
      return bodyBytes(bodyRecord(this));
    });
    defineMethod(prototype, 'json', function json() {
      return this.text().then(function (body) {
        return JSON.parse(body);
      });
    });
    defineMethod(prototype, 'arrayBuffer', function arrayBuffer() {
      var bytes = bodyBytes(bodyRecord(this));
      return bytes.then(function (value) {
        return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      });
    });
    defineMethod(prototype, 'blob', function blob() {
      var type = this.headers && typeof this.headers.get === 'function'
        ? (this.headers.get('content-type') || '') : '';
      var bytes = bodyBytes(bodyRecord(this));
      return bytes.then(function (value) {
        return new Blob([value], { type: type });
      });
    });
    defineMethod(prototype, 'formData', function formData() {
      var record = bodyRecord(this);
      checkUnused(record);
      var type = this.headers && typeof this.headers.get === 'function'
        ? (this.headers.get('content-type') || '') : '';
      return bodyBytes(record).then(function (value) {
        return parseMultipart(value, type);
      });
    });
    defineMethod(prototype, 'clone', function clone() {
      var record = recordOfBodyOwner(this);
      var copy = cloneBodyRecord(record);
      var owner = Object.create(Object.getPrototypeOf(this));
      if (this instanceof Request) {
        REQUESTS.set(owner, copy);
      } else {
        RESPONSES.set(owner, copy);
      }
      attachBody(owner, copy);
      return owner;
    });
    Object.defineProperty(prototype, 'bodyUsed', {
      get: function () {
        if (this.__zipBody === undefined) return false;
        if (this.__zipBody.bodyUsed === true) return true;
        var stream = this.__zipBody.stream;
        return stream !== null && stream !== undefined &&
          typeof globalThis.__zipReadableDisturbed === 'function' &&
          globalThis.__zipReadableDisturbed(stream) === true;
      },
      configurable: true
    });
  }

  function recordOfBodyOwner(owner) {
    if (typeof Request === 'function' && owner instanceof Request) {
      return REQUESTS.get(owner);
    }
    return responseRecord(owner);
  }

  // A copy of one body record: the bytes are copied, and a body that is a
  // stream is refused because both copies cannot read one stream.
  function cloneBodyRecord(record) {
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
    if ((record.buffer === null || record.buffer === undefined) &&
        record.stream !== null && record.stream !== undefined) {
      throw new TypeError('Cannot clone a stream body');
    }
    var copy = {};
    var keys = Object.keys(record);
    for (var index = 0; index < keys.length; index++) {
      copy[keys[index]] = record[keys[index]];
    }
    copy.buffer = record.buffer === null || record.buffer === undefined
      ? null : new Uint8Array(record.buffer);
    copy.stream = null;
    copy.bodyUsed = false;
    copy.headers = undefined;
    if (record.state !== undefined) {
      var list = [];
      for (var position = 0; position < record.state.list.length; position++) {
        list.push([record.state.list[position][0], record.state.list[position][1]]);
      }
      copy.state = { list: list, guard: record.state.guard };
      if (record.state.names !== undefined) {
        copy.state.names = Object.create(record.state.names);
      }
    }
    return copy;
  }

  // --------------------------------------------------------------- Request --

  function Request(input, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Request': use 'new'");
    }
    init = init === undefined || init === null ? {} : init;
    var url;
    var method = 'GET';
    var state = { list: [], guard: 'request' };
    var mode = init.mode === undefined ? 'cors' : String(init.mode);
    var keepalive = init.keepalive === true;
    var redirect = 'follow';
    var referrer = defaultReferrer();
    var referrerPolicy = 'strict-origin-when-cross-origin';
    var cache = 'default';
    var credentials = 'same-origin';
    var signal = undefined;
    if (input instanceof Request) {
      var from = REQUESTS.get(input);
      url = from.url;
      method = from.method;
      for (var index = 0; index < from.state.list.length; index++) {
        state.list.push([from.state.list[index][0], from.state.list[index][1]]);
      }
      if (from.state.names !== undefined) {
        state.names = Object.create(from.state.names);
      }
      mode = from.mode;
      keepalive = from.keepalive === true;
      redirect = from.redirect;
      referrer = from.referrer;
      referrerPolicy = from.referrerPolicy;
      cache = from.cache;
      credentials = from.credentials;
      signal = from.signal;
    } else {
      url = String(input);
    }
    // A Request built from another Request takes its body, and the source is
    // then used, as the standard says.
    var body = bodySource(init.body);
    if (input instanceof Request && init.body === undefined) {
      var previous = REQUESTS.get(input);
      if (previous !== undefined) {
        if (previous.bodyUsed === true) {
          throw new TypeError('Body has already been used');
        }
        if (previous.stream !== null && previous.stream !== undefined) {
          body = { buffer: null, stream: previous.stream };
          previous.bodyUsed = true;
        } else if (previous.buffer !== null && previous.buffer !== undefined) {
          body = { buffer: previous.buffer, stream: null };
          previous.bodyUsed = true;
        }
      }
    }
    state.guard = mode === 'no-cors' ? 'request-no-cors' : 'request';
    if (init.headers !== undefined) {
      fillList(state, init.headers);
    }
    if (init.method !== undefined) {
      method = String(init.method).toUpperCase();
    }
    // A method that carries no body refuses one, and a stream body needs
    // `duplex: 'half'` so the page states what it expects.
    if (init.body !== undefined && init.body !== null) {
      if (method === 'GET' || method === 'HEAD') {
        throw new TypeError('Request with GET/HEAD method cannot have body');
      }
      if (body.stream !== null && body.stream !== undefined &&
          init.duplex !== 'half') {
        throw new TypeError('RequestInit: duplex option is required when sending a body');
      }
    }
    // A body with a string or a Blob of the standard carries its own content
    // type, unless the page set one or the method sends no body.
    if (init.body !== undefined && init.body !== null &&
        method !== 'GET' && method !== 'HEAD') {
      var implied = bodyContentType(init.body);
      if (implied !== null && combinedValue(state.list, 'content-type') === null) {
        appendHeader(state, 'content-type', implied);
      }
    }
    if (init.redirect !== undefined) {
      redirect = String(init.redirect);
    }
    if (REDIRECT_MODES[redirect] !== true) {
      throw new TypeError("Invalid redirect mode: '" + redirect + "'");
    }
    if (init.referrer !== undefined) {
      referrer = String(init.referrer);
      if (referrer === 'about:client') {
        referrer = defaultReferrer();
      }
    }
    if (init.referrerPolicy !== undefined) {
      referrerPolicy = String(init.referrerPolicy);
      // An empty value is valid and means the default policy.
      if (referrerPolicy === '') {
        referrerPolicy = 'strict-origin-when-cross-origin';
      }
    }
    if (REFERRER_POLICIES[referrerPolicy] !== true) {
      throw new TypeError("Invalid referrer policy: '" + referrerPolicy + "'");
    }
    if (init.cache !== undefined) {
      cache = String(init.cache);
    }
    if (CACHE_MODES[cache] !== true) {
      throw new TypeError("Invalid cache mode: '" + cache + "'");
    }
    if (init.credentials !== undefined) {
      credentials = String(init.credentials);
    }
    if (CREDENTIALS_MODES[credentials] !== true) {
      throw new TypeError("Invalid credentials mode: '" + credentials + "'");
    }
    // A request that may read only the cache cannot leave its mode alone.
    if (cache === 'only-if-cached' && mode !== 'same-origin') {
      throw new TypeError('only-if-cached requires the same-origin mode');
    }
    if (init.signal !== undefined && init.signal !== null) {
      signal = init.signal;
    }
    if (signal === undefined) {
      // A request always carries a signal, so a page can read one before it
      // decides to abort the request.
      signal = typeof AbortController === 'function'
          ? new AbortController().signal
          : undefined;
    }
    var record = {
      url: url,
      method: method,
      mode: mode,
      keepalive: keepalive,
      redirect: redirect,
      referrer: referrer,
      referrerPolicy: referrerPolicy,
      cache: cache,
      credentials: credentials,
      signal: signal,
      state: state,
      bodyUsed: false,
      buffer: body.buffer,
      stream: body.stream
    };
    REQUESTS.set(this, record);
    attachBody(this, record);
  }

  Object.defineProperty(Request.prototype, 'url', {
    get: function () { return REQUESTS.get(this).url; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'method', {
    get: function () { return REQUESTS.get(this).method; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'mode', {
    get: function () { return REQUESTS.get(this).mode; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'keepalive', {
    get: function () { return REQUESTS.get(this).keepalive === true; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'redirect', {
    get: function () { return REQUESTS.get(this).redirect; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'referrer', {
    get: function () {
      var referrer = REQUESTS.get(this).referrer;
      return referrer === '' ? 'about:client' : referrer;
    },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'referrerPolicy', {
    get: function () { return REQUESTS.get(this).referrerPolicy; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'cache', {
    get: function () { return REQUESTS.get(this).cache; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'credentials', {
    get: function () { return REQUESTS.get(this).credentials; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'signal', {
    get: function () { return REQUESTS.get(this).signal; },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'headers', {
    get: function () {
      var record = REQUESTS.get(this);
      if (record.headers === undefined) {
        record.headers = headersFor(record.state);
      }
      return record.headers;
    },
    configurable: true
  });
  Object.defineProperty(Request.prototype, Symbol.toStringTag, {
    value: 'Request',
    configurable: true
  });

  // -------------------------------------------------------------- Response --

  var STATUS_TEXT = {
    200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content',
    206: 'Partial Content', 301: 'Moved Permanently', 302: 'Found',
    303: 'See Other', 304: 'Not Modified', 307: 'Temporary Redirect',
    308: 'Permanent Redirect', 400: 'Bad Request', 401: 'Unauthorized',
    403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed',
    408: 'Request Timeout', 410: 'Gone', 413: 'Payload Too Large',
    415: 'Unsupported Media Type', 422: 'Unprocessable Content',
    425: 'Too Early', 429: 'Too Many Requests',
    500: 'Internal Server Error', 501: 'Not Implemented',
    502: 'Bad Gateway', 503: 'Service Unavailable',
    504: 'Gateway Timeout'
  };

  function Response(body, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Response': use 'new'");
    }
    init = init === undefined || init === null ? {} : init;
    var status = init.status === undefined ? 200 : Number(init.status);
    if (!Number.isInteger(status) || status < 200 || status > 599) {
      throw new RangeError('The status of a Response is outside 200 to 599');
    }
    var state = { list: [], guard: 'response' };
    if (init.headers !== undefined) {
      fillList(state, init.headers);
    }
    var text = init.statusText === undefined ? '' : String(init.statusText);
    // A body with a content type of its own gives the response that type,
    // unless the caller set one.
    if (body !== undefined && body !== null) {
      var implied = bodyContentType(body);
      if (implied !== null && combinedValue(state.list, 'content-type') === null) {
        appendHeader(state, 'content-type', implied);
      }
    }
    var source = bodySource(body);
    RESPONSES.set(this, {
      status: status,
      statusText: text === '' ? (STATUS_TEXT[status] || '') : text,
      type: 'default',
      url: '',
      redirected: false,
      state: state,
      bodyUsed: false,
      buffer: source.buffer,
      stream: source.stream
    });
    attachBody(this, RESPONSES.get(this));
  }

  // One Response object for a host record.
  function responseFor(record) {
    var response = Object.create(Response.prototype);
    RESPONSES.set(response, record);
    // The body mixin reads the record through `__zipBody`; without it `text()`
    // reads an empty body and `json()` throws.
    attachBody(response, record);
    record.headers = headersFor(record.state);
    return response;
  }

  function responseRecord(response) {
    var record = RESPONSES.get(response);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  Object.defineProperty(Response.prototype, 'status', {
    get: function () { return responseRecord(this).status; },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'statusText', {
    get: function () { return responseRecord(this).statusText; },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'ok', {
    get: function () {
      var status = responseRecord(this).status;
      return status >= 200 && status <= 299;
    },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'headers', {
    get: function () {
      var record = responseRecord(this);
      if (record.headers === undefined) {
        record.headers = headersFor(record.state);
      }
      return record.headers;
    },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'url', {
    get: function () { return responseRecord(this).url; },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'redirected', {
    get: function () { return responseRecord(this).redirected; },
    configurable: true
  });
  Object.defineProperty(Response.prototype, 'type', {
    get: function () { return responseRecord(this).type; },
    configurable: true
  });
  Object.defineProperty(Response.prototype, Symbol.toStringTag, {
    value: 'Response',
    configurable: true
  });

  // A body hangs off one record; the mixin reads `__zipBody`.
  function attachBody(target, record) {
    Object.defineProperty(target, '__zipBody', {
      value: record, writable: true, enumerable: false, configurable: true
    });
  }
  installBody(Request.prototype);
  installBody(Response.prototype);

  // A response whose status or method forbids a body, or a request with no
  // body, answers null. Any other body is a `ReadableStream`.
  Object.defineProperty(Response.prototype, 'body', {
    get: function () {
      var record = responseRecord(this);
      if (record.nullBody === true) {
        return null;
      }
      return bodyStream(record);
    },
    configurable: true
  });
  Object.defineProperty(Request.prototype, 'body', {
    get: function () {
      var record = REQUESTS.get(this);
      if (record.buffer === null &&
          (record.stream === null || record.stream === undefined)) {
        return null;
      }
      return bodyStream(record);
    },
    configurable: true
  });

  // ------------------------------------------------------------------ fetch --

  var PENDING = new Map();

  // The host form of a header list: `name`, NUL, `value`, newline, repeated.
  // A name is a token and a value holds no NUL and no line break, so the form
  // is unambiguous.
  function flattenHeaders(list) {
    var rows = [];
    for (var index = 0; index < list.length; index++) {
      rows.push(list[index][0] + '\0' + list[index][1]);
    }
    return rows.join('\n');
  }

  // The host form of a request, with the name case the page first wrote.
  function flattenRequestHeaders(list, state) {
    var rows = [];
    for (var index = 0; index < list.length; index++) {
      var name = list[index][0];
      var shown = state.names !== undefined && state.names[name] !== undefined
        ? state.names[name] : name;
      rows.push(shown + '\0' + list[index][1]);
    }
    return rows.join('\n');
  }

  function parseHeaders(flat) {
    var list = [];
    if (typeof flat !== 'string' || flat === '') {
      return list;
    }
    var rows = flat.split('\n');
    for (var index = 0; index < rows.length; index++) {
      var split = rows[index].indexOf('\0');
      if (split === -1) {
        continue;
      }
      var name = rows[index].slice(0, split);
      if (name === '') {
        continue;
      }
      list.push([name.toLowerCase(), rows[index].slice(split + 1)]);
    }
    return list;
  }

  // The origin of a URL, or null when it does not parse.
  function originOf(href) {
    try {
      return new globalThis.URL(href).origin;
    } catch (error) {
      return null;
    }
  }

  function sameOrigin(left, right) {
    var origin = originOf(left);
    return origin !== null && origin === originOf(right);
  }

  // Reports whether any hop of the response chain has another origin than
  // the page. A URL with an opaque origin such as `data:` keeps a basic
  // response, as the standard says.
  function chainCrossedOrigin(urlList, pageHref) {
    if (typeof urlList !== 'string' || urlList === '') {
      return false;
    }
    var pageOrigin = originOf(pageHref);
    if (pageOrigin === null || pageOrigin === 'null') {
      return false;
    }
    var hops = urlList.split('\n');
    for (var index = 0; index < hops.length; index++) {
      var origin = originOf(hops[index]);
      if (origin === null || origin === 'null') {
        continue;
      }
      if (origin !== pageOrigin) {
        return true;
      }
    }
    return false;
  }

  // The absolute form of a request URL, used to compare two origins. A relative
  // URL resolves against the page, as the host will resolve it.
  function absoluteUrl(href) {
    try {
      return new globalThis.URL(href, defaultReferrer()).href;
    } catch (error) {
      return href;
    }
  }

  // The rejection of a stopped request: the reason of its signal when it has
  // one, else a `DOMException` named `AbortError`.
  function abortReason(signal) {
    if (signal !== null && signal !== undefined && signal.reason !== undefined) {
      return signal.reason;
    }
    return new globalThis.DOMException('signal is aborted without reason', 'AbortError');
  }

  // Parses a Range field value as "parse a single range header value" does
  // with whitespace allowed. Returns `[start, end]` where either part may be
  // null, or null when the value is not one byte range.
  function parseSingleRange(value) {
    if (value.slice(0, 5) !== 'bytes') {
      return null;
    }
    var position = 5;
    var length = value.length;
    function skipWhitespace() {
      while (position < length) {
        var character = value.charAt(position);
        if (character !== ' ' && character !== '\t') {
          break;
        }
        position += 1;
      }
    }
    function digits() {
      var start = position;
      while (position < length) {
        var code = value.charCodeAt(position);
        if (code < 0x30 || code > 0x39) {
          break;
        }
        position += 1;
      }
      return value.slice(start, position);
    }
    skipWhitespace();
    if (position >= length || value.charAt(position) !== '=') {
      return null;
    }
    position += 1;
    skipWhitespace();
    var startDigits = digits();
    skipWhitespace();
    if (position >= length || value.charAt(position) !== '-') {
      return null;
    }
    position += 1;
    skipWhitespace();
    var endDigits = digits();
    if (position < length) {
      return null;
    }
    if (startDigits === '' && endDigits === '') {
      return null;
    }
    var start = startDigits === '' ? null : parseInt(startDigits, 10);
    var end = endDigits === '' ? null : parseInt(endDigits, 10);
    if (start !== null && end !== null && start > end) {
      return null;
    }
    return [start, end];
  }

  // Builds the response of a fetch of a blob URL of the realm, with the
  // single-range rule of the Fetch standard. Returns null for a network
  // error: another method, an unknown blob URL or a bad Range.
  function blobFetch(record, url) {
    if (record.method !== 'GET' && record.method !== 'HEAD') {
      return null;
    }
    if (typeof globalThis.__zipObjectUrl !== 'function' ||
        typeof Blob !== 'function' || typeof Blob.__bytes !== 'function') {
      return null;
    }
    var blob = globalThis.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return null;
    }
    var bytes = Blob.__bytes(blob);
    var type = typeof blob.type === 'string' ? blob.type : '';
    var rangeValue = combinedValue(record.state.list, 'range');
    var status = 200;
    var statusText = 'OK';
    var body = bytes;
    var headers = [
      ['content-type', type],
      ['content-length', String(bytes.length)]
    ];
    if (rangeValue !== null) {
      var range = parseSingleRange(rangeValue);
      if (range === null) {
        return null;
      }
      var fullLength = bytes.length;
      var start = range[0];
      var end = range[1];
      if (start === null) {
        if (end > fullLength) {
          end = fullLength;
        }
        start = fullLength - end;
        end = start + end - 1;
      } else {
        if (start >= fullLength) {
          return null;
        }
        if (end === null || end >= fullLength) {
          end = fullLength - 1;
        }
      }
      if (end < start) {
        return null;
      }
      status = 206;
      statusText = 'Partial Content';
      body = bytes.slice(start, end + 1);
      headers = [
        ['content-type', type],
        ['content-length', String(end - start + 1)],
        ['content-range', 'bytes ' + start + '-' + end + '/' + fullLength]
      ];
    }
    return {
      status: status,
      statusText: statusText,
      type: 'basic',
      url: url,
      redirected: false,
      nullBody: record.method === 'HEAD',
      state: { list: headers, guard: 'immutable' },
      bodyUsed: false,
      buffer: record.method === 'HEAD' ? null : body,
      stream: null
    };
  }

  function fetch(input, init) {
    return new Promise(function (resolve, reject) {
      var request;
      try {
        request = new Request(input, init);
      } catch (error) {
        reject(error);
        return;
      }
      var record = REQUESTS.get(request);
      var signal = init === null || init === undefined ? undefined : init.signal;
      if (signal !== null && signal !== undefined && signal.aborted === true) {
        reject(abortReason(signal));
        return;
      }
      var target = absoluteUrl(record.url);
      if (target.slice(0, 5) === 'blob:') {
        var local = blobFetch(record, target);
        if (local === null) {
          reject(new TypeError('Failed to fetch'));
          return;
        }
        resolve(responseFor(local));
        return;
      }
      if (typeof globalThis.__zipFetchStart !== 'function') {
        reject(new TypeError('fetch is not supported by this host'));
        return;
      }
      var body = record.buffer === null ? null : toByteStringBody(record.buffer);
      // The browser adds `accept` and, for a method other than GET or HEAD,
      // `origin` to the request it sends, although neither shows in the
      // request headers.
      var wire = record.state.list.slice();
      if (combinedValue(wire, 'accept') === null) {
        wire.push(['accept', '*/*']);
      }
      if (record.method !== 'GET' && record.method !== 'HEAD' &&
          combinedValue(wire, 'origin') === null) {
        var origin = originOf(defaultReferrer());
        if (origin !== null && origin !== 'null') {
          wire.push(['origin', origin]);
        }
      }
      var id = globalThis.__zipFetchStart(record.method, record.url,
                                         flattenRequestHeaders(wire, record.state),
                                         body,
                                         record.redirect, record.referrer,
                                         record.referrerPolicy, record.cache,
                                         record.credentials, record.mode,
                                         false, true);
      if (typeof id !== 'number' || id < 0) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      var pending = {
        resolve: resolve,
        reject: reject,
        url: record.url,
        method: record.method,
        mode: record.mode,
        redirect: record.redirect,
        signal: signal,
        onAbort: null,
        head: false,
        record: null,
        controller: null
      };
      PENDING.set(id, pending);
      if (signal !== null && signal !== undefined &&
          typeof signal.addEventListener === 'function') {
        pending.onAbort = function () {
          if (PENDING.get(id) !== pending) {
            return;
          }
          PENDING.delete(id);
          if (typeof globalThis.__zipFetchCancel === 'function') {
            globalThis.__zipFetchCancel(id);
          }
          if (pending.head === true) {
            if (pending.controller !== null) {
              pending.controller.error(abortReason(signal));
            }
            return;
          }
          reject(abortReason(signal));
        };
        signal.addEventListener('abort', pending.onAbort);
      }
    });
  }

  // Builds the response of a fetch when its head arrives, before its body.
  // A redirect, a reply refused by the request mode, or a reply with no head
  // piece stays on the finish path, which carries the whole body.
  function startFetchHead(pending, status, statusText, flatHeaders, url,
                          redirected, urlList) {
    if (pending.head === true || (status >= 300 && status <= 399)) {
      return;
    }
    var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
    var pageHref = absoluteUrl(defaultReferrer());
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (pending.mode === 'same-origin' && !same) {
      return;
    }
    if (pending.mode === 'no-cors' && (!same || crossed)) {
      return;
    }
    var responseType = pending.mode === 'cors' && (!same || crossed)
      ? 'cors' : 'basic';
    var nullBody = status === 101 || status === 103 || status === 204 ||
                   status === 205 || status === 304 || pending.method === 'HEAD';
    var record = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: responseType,
      url: finalUrl,
      redirected: redirected === true,
      nullBody: nullBody,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: null,
      stream: null
    };
    if (!nullBody) {
      record.stream = new globalThis.ReadableStream({
        start: function (controller) {
          pending.controller = controller;
        }
      });
    }
    pending.head = true;
    pending.record = record;
    pending.resolve(responseFor(record));
  }

  // The host calls this once for each finished request.
  globalThis.__zipNetSettle = function (id, ok, status, statusText, flatHeaders,
                                        bodyText, url, redirected, urlList) {
    // A frame that navigated away is no longer active: its requests are
    // cancelled without an event, as a browser does.
    if (globalThis.__zipFrameActive === false) {
      return;
    }
    // `XMLHttpRequest` starts through the same bridge, so it takes its own
    // identifiers first.
    var xhr = globalThis.__zipXhrPending;
    if (xhr !== undefined && xhr !== null) {
      var settle = xhr.get(id);
      if (settle !== undefined) {
        xhr.delete(id);
        settle(ok, status, statusText, flatHeaders, bodyText, url);
        return;
      }
    }
    var pending = PENDING.get(id);
    if (pending === undefined) {
      return;
    }
    PENDING.delete(id);
    if (pending.onAbort !== null && pending.signal !== null &&
        pending.signal !== undefined &&
        typeof pending.signal.removeEventListener === 'function') {
      pending.signal.removeEventListener('abort', pending.onAbort);
    }
    if (pending.head === true) {
      if (ok === true) {
        var streamed = pending.record;
        if (streamed !== null && streamed !== undefined) {
          var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
          var pageHref = absoluteUrl(defaultReferrer());
          var finalOrigin = originOf(finalUrl);
          var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
          var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
          var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
          streamed.url = finalUrl;
          streamed.redirected = redirected === true;
          streamed.type = pending.mode === 'cors' && (!same || crossed)
            ? 'cors' : 'basic';
        }
        if (pending.controller !== null) {
          pending.controller.close();
        }
      } else if (pending.controller !== null) {
        pending.controller.error(new TypeError('Failed to fetch'));
      }
      return;
    }
    if (ok !== true) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
    var pageHref = absoluteUrl(defaultReferrer());
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (status >= 300 && status <= 399) {
      // `error` turns a redirect into a network error, and `manual` hands the
      // page an opaque redirect: no status, no header, no body.
      if (pending.redirect === 'error') {
        pending.reject(new TypeError('Failed to fetch'));
        return;
      }
      if (pending.redirect === 'manual') {
        // A cross-origin `no-cors` request cannot look at a redirect at all:
        // the standard makes it a network error instead of an opaque
        // redirect, while a same-origin one still gets the opaque redirect.
        if (pending.mode === 'no-cors' && !sameOrigin(pageHref, finalUrl)) {
          pending.reject(new TypeError('Failed to fetch'));
          return;
        }
        pending.resolve(responseFor({
          status: 0,
          statusText: '',
          type: 'opaqueredirect',
          url: finalUrl,
          redirected: false,
          state: { list: [], guard: 'immutable' },
          bodyUsed: false,
          buffer: new Uint8Array(0),
          stream: null
        }));
        return;
      }
    }
    // A `same-origin` request that lands on another origin is a network error.
    // The page's own URL is the origin a response is compared against; a URL
    // with an opaque origin such as `data:` matches itself.
    if (pending.mode === 'same-origin' && !same) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    // A `no-cors` request sees a basic response only when every hop of the
    // response chain is same-origin; anything else is opaque: no status, no
    // header, no body.
    if (pending.mode === 'no-cors' && (!same || crossed)) {
      pending.resolve(responseFor({
        status: 0,
        statusText: '',
        type: 'opaque',
        url: '',
        redirected: false,
        state: { list: [], guard: 'immutable' },
        bodyUsed: false,
        buffer: new Uint8Array(0),
        stream: null
      }));
      return;
    }
    // A `cors` request to another origin, or one whose chain crossed another
    // origin, has the `cors` type; a same-origin one keeps `basic`.
    var responseType = pending.mode === 'cors' && (!same || crossed)
      ? 'cors' : 'basic';
    // A null-body status and the reply to HEAD have no body at all.
    var nullBody = status === 101 || status === 103 || status === 204 ||
                   status === 205 || status === 304 || pending.method === 'HEAD';
    // The header list of a response is immutable: a script reads it.
    var record = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: responseType,
      url: finalUrl,
      redirected: redirected === true,
      nullBody: nullBody,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: nullBody ? null : fromByteStringBody(typeof bodyText === 'string' ? bodyText : ''),
      stream: null
    };
    pending.resolve(responseFor(record));
  };

  // The host calls this for each piece of a response that streams in.
  globalThis.__zipNetPart = function (id, kind, status, text, headers, url,
                                        redirected, urlList) {
    if (globalThis.__zipFrameActive === false) {
      return;
    }
    var parts = globalThis.__zipXhrParts;
    if (parts !== undefined && parts !== null) {
      var receive = parts.get(id);
      if (receive !== undefined) {
        if (kind === 0) {
          receive('head', status, text, headers, url);
        } else {
          receive('chunk', headers);
        }
        return;
      }
    }
    var pending = PENDING.get(id);
    if (pending === undefined) {
      return;
    }
    if (kind === 0) {
      startFetchHead(pending, status, text, headers, url, redirected, urlList);
      return;
    }
    if (kind === 1) {
      if (pending.head !== true || pending.controller === null ||
          pending.record === null || pending.record === undefined ||
          pending.record.nullBody === true) {
        return;
      }
      try {
        pending.controller.enqueue(
          fromByteStringBody(typeof headers === 'string' ? headers : ''));
      } catch (error) {
        // The page cancelled or errored the body stream: drop the rest.
      }
    }
  };

  globalThis.Headers = Headers;
  globalThis.Request = Request;
  globalThis.Response = Response;
  globalThis.fetch = fetch;
  globalThis.__zipFromByteStringBody = fromByteStringBody;
  globalThis.__zipToByteStringBody = toByteStringBody;
  // The XHR body path serializes a FormData through the same function as a
  // fetch body, so both send the same bytes.
  globalThis.__zipSerializeFormData = function (form) {
    return toByteStringBody(serializeFormData(form));
  };
  globalThis.__zipFormBoundary = FORM_BOUNDARY;
})();
