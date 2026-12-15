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
    if (typeof body === 'object' && typeof body.arrayBuffer === 'function') {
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
    'expect': true, 'host': true, 'keep-alive': true, 'origin': true,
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

  // A no-CORS-safelisted request header: four names, a value at most 128 bytes,
  // and for content-type a MIME type that a simple request may carry.
  function corsSafelisted(name, value) {
    var length = toByteString(value).length;
    if (name === 'content-type') {
      return length <= 128 && SAFELISTED_CONTENT_TYPES[mimeTypeOf(value)] === true;
    }
    if (name === 'accept' || name === 'accept-language' ||
        name === 'content-language') {
      return length <= 128;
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

  // Adds one header when its guard allows it.
  function appendHeader(state, name, value) {
    name = normalizeName(name);
    value = normalizeValue(value);
    if (!guardAllows(state, name, value, true)) {
      return;
    }
    state.list.push([name, value]);
  }

  function setHeader(state, name, value) {
    name = normalizeName(name);
    value = normalizeValue(value);
    if (!guardAllows(state, name, value, false)) {
      return;
    }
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
      var name = normalizeName(key);
      appendHeader(state, name, init[key]);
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

  // The bytes of one body, read once.
  function bodyBytes(record) {
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
    record.bodyUsed = true;
    return record.buffer === null ? new Uint8Array(0) : record.buffer;
  }

  function installBody(prototype) {
    defineMethod(prototype, 'text', function text() {
      var bytes = bodyBytes(this.__zipBody === undefined ? {} : this.__zipBody);
      return Promise.resolve(decodeUtf8(bytes));
    });
    defineMethod(prototype, 'json', function json() {
      return this.text().then(function (body) {
        return JSON.parse(body);
      });
    });
    defineMethod(prototype, 'arrayBuffer', function arrayBuffer() {
      var bytes = bodyBytes(this.__zipBody === undefined ? {} : this.__zipBody);
      return Promise.resolve(bytes.buffer.slice(0));
    });
    defineMethod(prototype, 'blob', function blob() {
      var bytes = bodyBytes(this.__zipBody === undefined ? {} : this.__zipBody);
      var type = this.headers && typeof this.headers.get === 'function'
        ? (this.headers.get('content-type') || '') : '';
      return Promise.resolve(new Blob([bytes], { type: type }));
    });
    Object.defineProperty(prototype, 'bodyUsed', {
      get: function () {
        return this.__zipBody !== undefined && this.__zipBody.bodyUsed === true;
      },
      configurable: true
    });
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
    var signal = undefined;
    if (input instanceof Request) {
      var source = REQUESTS.get(input);
      url = source.url;
      method = source.method;
      for (var index = 0; index < source.state.list.length; index++) {
        state.list.push([source.state.list[index][0], source.state.list[index][1]]);
      }
      mode = source.mode;
      keepalive = source.keepalive === true;
      redirect = source.redirect;
      referrer = source.referrer;
      referrerPolicy = source.referrerPolicy;
      signal = source.signal;
    } else {
      url = String(input);
    }
    state.guard = mode === 'no-cors' ? 'request-no-cors' : 'request';
    if (init.headers !== undefined) {
      fillList(state, init.headers);
    }
    if (init.method !== undefined) {
      method = String(init.method).toUpperCase();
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
      signal: signal,
      state: state,
      bodyUsed: false,
      buffer: toBodyBytes(init.body)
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
    RESPONSES.set(this, {
      status: status,
      statusText: text === '' ? (STATUS_TEXT[status] || '') : text,
      type: 'default',
      url: '',
      redirected: false,
      state: state,
      bodyUsed: false,
      buffer: toBodyBytes(body)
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

  // The rejection of a stopped request: the reason of its signal when it has
  // one, else a `DOMException` named `AbortError`.
  function abortReason(signal) {
    if (signal !== null && signal !== undefined && signal.reason !== undefined) {
      return signal.reason;
    }
    return new globalThis.DOMException('signal is aborted without reason', 'AbortError');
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
      if (typeof globalThis.__zipFetchStart !== 'function') {
        reject(new TypeError('fetch is not supported by this host'));
        return;
      }
      var body = record.buffer === null ? null : toByteStringBody(record.buffer);
      var id = globalThis.__zipFetchStart(record.method, record.url,
                                         flattenHeaders(record.state.list), body,
                                         record.redirect, record.referrer,
                                         record.referrerPolicy);
      if (typeof id !== 'number' || id < 0) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      var pending = {
        resolve: resolve,
        reject: reject,
        url: record.url,
        mode: record.mode,
        redirect: record.redirect,
        signal: signal,
        onAbort: null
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
          reject(abortReason(signal));
        };
        signal.addEventListener('abort', pending.onAbort);
      }
    });
  }

  // The host calls this once for each finished request.
  globalThis.__zipNetSettle = function (id, ok, status, statusText, flatHeaders,
                                        bodyText, url, redirected) {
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
    if (ok !== true) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
    if (status >= 300 && status <= 399) {
      // `error` turns a redirect into a network error, and `manual` hands the
      // page an opaque redirect: no status, no header, no body.
      if (pending.redirect === 'error') {
        pending.reject(new TypeError('Failed to fetch'));
        return;
      }
      if (pending.redirect === 'manual') {
        // A `no-cors` request cannot look at a redirect at all: the standard
        // makes it a network error instead of an opaque redirect.
        if (pending.mode === 'no-cors') {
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
          buffer: new Uint8Array(0)
        }));
        return;
      }
    }
    // A `no-cors` request sees a basic response only when the response is
    // same-origin; anything else is opaque: no status, no header, no body.
    if (pending.mode === 'no-cors' && !sameOrigin(pending.url, finalUrl)) {
      pending.resolve(responseFor({
        status: 0,
        statusText: '',
        type: 'opaque',
        url: '',
        redirected: false,
        state: { list: [], guard: 'immutable' },
        bodyUsed: false,
        buffer: new Uint8Array(0)
      }));
      return;
    }
    // The header list of a response is immutable: a script reads it.
    var record = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: 'basic',
      url: finalUrl,
      redirected: redirected === true,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: fromByteStringBody(typeof bodyText === 'string' ? bodyText : '')
    };
    pending.resolve(responseFor(record));
  };

  globalThis.Headers = Headers;
  globalThis.Request = Request;
  globalThis.Response = Response;
  globalThis.fetch = fetch;
  globalThis.__zipFromByteStringBody = fromByteStringBody;
  globalThis.__zipToByteStringBody = toByteStringBody;
})();
