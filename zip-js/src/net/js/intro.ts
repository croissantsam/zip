// The network surface of a page: Headers, Request, Response and fetch.
//
// Installed once per realm by `zip_js::net::install`. The classes live here, in
// JavaScript, because they need no DOM wrapper: the header list is plain data
// and a body is bytes. The host bridge is at the bottom of the file: a body
// crosses it as one code point per byte, so binary content survives.
(function () {
  'use strict';

  if ((globalThis as unknown as { __zipNetworkClasses: boolean }).__zipNetworkClasses === true) {
    return;
  }
  (globalThis as unknown as { __zipNetworkClasses: boolean }).__zipNetworkClasses = true;

  interface HeaderState {
    list: [string, string][];
    guard: string;
    names?: Record<string, string>;
  }
  interface HeadersLike {
    get(name: string): string | null;
    has(name: string): boolean;
    set(name: unknown, value: unknown): void;
    append(name: unknown, value: unknown): void;
  }
  interface IteratorLike {
    next(): { done?: boolean; value?: unknown };
  }
  interface BodySource {
    buffer: Uint8Array | null;
    stream: StreamLike | null;
  }
  interface BodyRecord {
    [key: string]: unknown;
    buffer: Uint8Array | null;
    stream: StreamLike | null;
    bodyUsed?: boolean;
    nullBody?: boolean;
    signal?: AbortSignalLike | undefined;
    state?: HeaderState;
    headers?: HeadersLike | undefined;
  }
  interface BodyOwner {
    __zipBody?: BodyRecord;
    headers?: HeadersLike;
    text(): Promise<string>;
  }
  interface StreamControllerLike {
    close(): void;
    enqueue(chunk: Uint8Array): void;
  }
  interface BodyReaderResult {
    done?: boolean;
    value?: unknown;
  }
  interface BodyReader {
    read(): Promise<BodyReaderResult>;
    releaseLock?: () => void;
  }
  interface ChunkReader {
    getReader(): BodyReader;
  }
  interface MimeType {
    essence: string;
    parameters: [string, string][];
  }

  var HEADERS = new WeakMap<object, HeaderState>();
  var REQUESTS = new WeakMap<object, RequestState>();
  var RESPONSES = new WeakMap<object, ResponseState>();
  interface AbortSignalLike {
    aborted: boolean;
    reason?: unknown;
    addEventListener?: (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: unknown,
    ) => void;
    removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  }
  interface StreamLike {
    locked?: boolean;
    getReader?: () => {
      read(): Promise<{ done?: boolean; value?: unknown }>;
      releaseLock?: () => void;
    };
    tee?: () => StreamLike[];
    pipeThrough?: (transform: unknown) => unknown;
    cancel?: (reason?: unknown) => Promise<void> | void;
  }
  interface RequestState {
    [key: string]: unknown;
    url: string;
    method: string;
    mode: string;
    keepalive: boolean;
    redirect: string;
    referrer: string;
    referrerPolicy: string;
    cache: string;
    credentials: string;
    duplex: string;
    integrity: string;
    destination: string;
    isReloadNavigation: boolean;
    isHistoryNavigation: boolean;
    signal: AbortSignalLike | undefined;
    state: HeaderState;
    bodyUsed: boolean;
    nullBody: boolean;
    buffer: Uint8Array | null;
    stream: StreamLike | null;
    headers?: HeadersLike;
  }
  interface ResponseState {
    [key: string]: unknown;
    status: number;
    statusText: string;
    type: string;
    url: string;
    redirected: boolean;
    nullBody?: boolean;
    state: HeaderState;
    bodyUsed?: boolean;
    buffer: Uint8Array | null;
    stream: StreamLike | null;
    signal?: AbortSignalLike | undefined;
    headers?: HeadersLike;
  }
  interface IteratorState {
    list: [string, string][];
    kind: string;
    index: number;
  }

  var ITERATORS = new WeakMap<object, IteratorState>();

  // ---------------------------------------------------------------- bytes --

  // A header name or value is a byte string in the standard. A code point above
  // 255 has no byte, so the conversion throws, as WebIDL says.
  function toByteString(value: unknown): string {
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
  function bodyContentType(body: unknown): string | null {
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
    if (
      typeof globalThis.ReadableStream === 'function' &&
      body instanceof globalThis.ReadableStream
    ) {
      return null;
    }
    return 'text/plain;charset=UTF-8';
  }

  // The boundary of a FormData body that this page serializes, and the bytes
  // of its multipart form. The same form goes into a request body and into a
  // Response body, and `formData()` reads it back.
  var FORM_BOUNDARY = '----ZipFormBoundary7MA4YWxkTrZu0gW';

  function escapeMultipartName(text: unknown): string {
    return String(text).replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
  }

  function unescapeMultipartName(text: unknown): string {
    return String(text).replace(/%22/g, '"').replace(/%0D/g, '\r').replace(/%0A/g, '\n');
  }

  function serializeFormData(form: FormData): Uint8Array {
    var parts: Uint8Array[] = [];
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
        var filename =
          typeof (value as unknown as { name?: unknown }).name === 'string' &&
          (value as unknown as { name: string }).name !== ''
            ? (value as unknown as { name: string }).name
            : 'blob';
        var type =
          typeof value.type === 'string' && value.type !== ''
            ? value.type
            : 'application/octet-stream';
        parts.push(
          encodeUtf8(
            'Content-Disposition: form-data; name="' +
              escapeMultipartName(name) +
              '"; filename="' +
              escapeMultipartName(filename) +
              '"\r\nContent-Type: ' +
              type +
              '\r\n\r\n',
          ),
        );
        if (typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function') {
          parts.push(
            new Uint8Array(
              (Blob as unknown as { __bytes: (blob: unknown) => ArrayBufferLike }).__bytes(value),
            ),
          );
        }
        parts.push(encodeUtf8('\r\n'));
      } else {
        parts.push(
          encodeUtf8(
            'Content-Disposition: form-data; name="' + escapeMultipartName(name) + '"\r\n\r\n',
          ),
        );
        parts.push(encodeUtf8(String(value)));
        parts.push(encodeUtf8('\r\n'));
      }
    }
    parts.push(encodeUtf8('--' + FORM_BOUNDARY + '--\r\n'));
    var total = 0;
    for (var index = 0; index < parts.length; index++) {
      total += parts[index]!.length;
    }
    var out = new Uint8Array(total);
    var at = 0;
    for (index = 0; index < parts.length; index++) {
      out.set(parts[index]!, at);
      at += parts[index]!.length;
    }
    return out;
  }

  // The bytes of a body source, and the stream when the body is one. A
  // `FormData` is serialized here so the host and `formData()` see the same
  // bytes.
  function bodySource(body: unknown): BodySource {
    if (
      typeof globalThis.ReadableStream === 'function' &&
      body instanceof globalThis.ReadableStream
    ) {
      return { buffer: null, stream: body as unknown as StreamLike };
    }
    if (typeof FormData === 'function' && body instanceof FormData) {
      return { buffer: serializeFormData(body), stream: null };
    }
    return { buffer: toBodyBytes(body), stream: null };
  }

  // UTF-8 without TextEncoder: a lone surrogate becomes U+FFFD, as the
  // standard encoder does.
  function encodeUtf8(text: string): Uint8Array {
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
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      } else {
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      }
    }
    return new Uint8Array(bytes);
  }

  // UTF-8 without TextDecoder. A malformed sequence becomes U+FFFD. One
  // leading byte order mark is not part of the text, as the UTF-8 decode
  // algorithm of the Encoding standard says.
  function decodeUtf8(bytes: Uint8Array, keepBom: boolean): string {
    var text = '';
    var index = 0;
    if (
      !keepBom &&
      bytes.length >= 3 &&
      bytes[0]! === 0xef &&
      bytes[1]! === 0xbb &&
      bytes[2]! === 0xbf
    ) {
      index = 3;
    }
    while (index < bytes.length) {
      var byte = bytes[index]!;
      var code = 0xfffd;
      var width = 1;
      if (byte < 0x80) {
        code = byte;
      } else if (
        byte >= 0xc2 &&
        byte <= 0xdf &&
        index + 1 < bytes.length &&
        (bytes[index + 1]! & 0xc0) === 0x80
      ) {
        code = ((byte & 0x1f) << 6) | (bytes[index + 1]! & 0x3f);
        width = 2;
      } else if (
        byte >= 0xe0 &&
        byte <= 0xef &&
        index + 2 < bytes.length &&
        (bytes[index + 1]! & 0xc0) === 0x80 &&
        (bytes[index + 2]! & 0xc0) === 0x80
      ) {
        code =
          ((byte & 0x0f) << 12) | ((bytes[index + 1]! & 0x3f) << 6) | (bytes[index + 2]! & 0x3f);
        width = 3;
      } else if (
        byte >= 0xf0 &&
        byte <= 0xf4 &&
        index + 3 < bytes.length &&
        (bytes[index + 1]! & 0xc0) === 0x80 &&
        (bytes[index + 2]! & 0xc0) === 0x80 &&
        (bytes[index + 3]! & 0xc0) === 0x80
      ) {
        code =
          ((byte & 0x07) << 18) |
          ((bytes[index + 1]! & 0x3f) << 12) |
          ((bytes[index + 2]! & 0x3f) << 6) |
          (bytes[index + 3]! & 0x3f);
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
  function toBodyBytes(body: unknown): Uint8Array | null {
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
      return new Uint8Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
    }
    if (body instanceof URLSearchParams) {
      return encodeUtf8(String(body));
    }
    // A Blob keeps its bytes in the realm, so they are read here without a
    // promise. Another body with `arrayBuffer` is a stream of the page, which
    // the host cannot read: it stays empty.
    if (
      typeof Blob === 'function' &&
      body instanceof Blob &&
      typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
    ) {
      return new Uint8Array(
        (Blob as unknown as { __bytes: (blob: unknown) => ArrayBufferLike }).__bytes(body),
      );
    }
    if (
      typeof body === 'object' &&
      typeof (body as { arrayBuffer?: unknown }).arrayBuffer === 'function'
    ) {
      return null;
    }
    if (
      typeof globalThis.ReadableStream === 'function' &&
      body instanceof globalThis.ReadableStream
    ) {
      return null;
    }
    return encodeUtf8(String(body));
  }

  // The bytes of one string, one byte per character: the host form.
  function toByteStringBody(bytes: Uint8Array): string {
    var text = '';
    for (var index = 0; index < bytes.length; index += 0x2000) {
      text += String.fromCharCode.apply(
        null,
        bytes.subarray(index, Math.min(index + 0x2000, bytes.length)) as unknown as number[],
      );
    }
    return text;
  }

  // The reverse: a string with one code point per byte.
  function fromByteStringBody(text: string): Uint8Array {
    var bytes = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index++) {
      bytes[index] = text.charCodeAt(index) & 0xff;
    }
    return bytes;
  }

  // ---------------------------------------------------------------- names --

  // An HTTP token: the name rule of the Fetch standard.
  var TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

  function normalizeName(name: unknown): string {
    var text = toByteString(name);
    if (text === '' || !TOKEN.test(text)) {
      throw new TypeError("Invalid header name: '" + text + "'");
    }
    return text.toLowerCase();
  }

  // The value rule of the Fetch standard: trim HTTP whitespace, refuse a NUL,
  // a CR or an LF that is not part of an obs-fold, then unfold.
  function normalizeValue(value: unknown): string {
    var text = toByteString(value).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
    if (/[\0\r\n]/.test(text.replace(/\r\n[\t ]+/g, ''))) {
      throw new TypeError('Invalid header value');
    }
    return text.replace(/\r\n[\t ]+/g, ' ');
  }

  // --------------------------------------------------------------- guards --

  // The header names a page cannot set on a request, from the Fetch standard.
  var FORBIDDEN_REQUEST: Record<string, boolean> = {
    'accept-charset': true,
    'accept-encoding': true,
    'access-control-request-headers': true,
    'access-control-request-method': true,
    connection: true,
    'content-length': true,
    cookie: true,
    cookie2: true,
    date: true,
    dnt: true,
    expect: true,
    host: true,
    'keep-alive': true,
    origin: true,
    referer: true,
    'set-cookie': true,
    te: true,
    trailer: true,
    'transfer-encoding': true,
    upgrade: true,
    via: true,
    // Compression dictionary names: forbidden for a request, allowed in a
    // response and in a list with no guard.
    'available-dictionary': true,
    'dictionary-id': true,
  };

  // The names that cannot be written on a response.
  var FORBIDDEN_RESPONSE: Record<string, boolean> = {
    'set-cookie': true,
    'set-cookie2': true,
  };

  // The three names whose value cannot carry an HTTP method of its own.
  var METHOD_OVERRIDE: Record<string, boolean> = {
    'x-http-method-override': true,
    'x-http-method': true,
    'x-method-override': true,
  };

  var FORBIDDEN_METHODS: Record<string, boolean> = { CONNECT: true, TRACE: true, TRACK: true };

  // The values of `RequestInit.redirect`.
  var REDIRECT_MODES: Record<string, boolean> = { follow: true, error: true, manual: true };

  var REQUEST_MODES: Record<string, boolean> = {
    cors: true,
    'no-cors': true,
    'same-origin': true,
    navigate: true,
  };

  var REQUEST_PRIORITIES: Record<string, boolean> = { high: true, low: true, auto: true };

  // The methods the standard normalizes to uppercase.
  var NORMALIZED_METHODS: Record<string, boolean> = {
    DELETE: true,
    GET: true,
    HEAD: true,
    OPTIONS: true,
    POST: true,
    PUT: true,
  };

  // The values of `RequestInit.cache` and `RequestInit.credentials`.
  var CACHE_MODES: Record<string, boolean> = {
    default: true,
    'no-store': true,
    reload: true,
    'no-cache': true,
    'force-cache': true,
    'only-if-cached': true,
  };
  var CREDENTIALS_MODES: Record<string, boolean> = {
    omit: true,
    'same-origin': true,
    include: true,
  };

  // The values of `RequestInit.referrerPolicy`.
  var REFERRER_POLICIES: Record<string, boolean> = {
    'no-referrer': true,
    'no-referrer-when-downgrade': true,
    origin: true,
    'origin-when-cross-origin': true,
    'same-origin': true,
    'strict-origin': true,
    'strict-origin-when-cross-origin': true,
    'unsafe-url': true,
  };

  // The base URL of the document of this realm, as a page URL or a <base>
  // element gives it.
  function documentBaseUrl() {
    if (typeof document !== 'undefined') {
      if (typeof document.baseURI === 'string' && document.baseURI !== '') {
        return document.baseURI;
      }
      if (typeof document.URL === 'string' && document.URL !== '') {
        return document.URL;
      }
    }
    if (
      typeof location !== 'undefined' &&
      typeof location.href === 'string' &&
      location.href !== ''
    ) {
      return location.href;
    }
    return '';
  }

  // The URL of the document, whatever its referrer policy says. Origin checks
  // and relative URLs use it; `Referer` uses `defaultReferrer`.
  function pageUrl() {
    if (
      typeof location !== 'undefined' &&
      typeof location.href === 'string' &&
      location.href !== '' &&
      location.href !== 'about:blank' &&
      location.href !== 'about:srcdoc'
    ) {
      return location.href;
    }
    var realm = globalThis.__zipRealmDocumentUrl;
    if (
      typeof realm === 'string' &&
      realm !== '' &&
      realm !== 'about:blank' &&
      realm !== 'about:srcdoc'
    ) {
      return realm;
    }
    if (typeof document !== 'undefined') {
      if (typeof document.baseURI === 'string' && document.baseURI !== '') {
        return document.baseURI;
      }
      if (typeof document.URL === 'string' && document.URL !== '') {
        return document.URL;
      }
    }
    if (
      typeof location !== 'undefined' &&
      typeof location.href === 'string' &&
      location.href !== ''
    ) {
      return location.href;
    }
    return '';
  }

  // The URL of the document that makes a request, which `Referer` carries.
  // The transport turns it into the final value from the policy of the
  // request. An opaque-origin document and an empty `about:blank` document
  // have no URL to send, while a `srcdoc` document uses the address of the
  // document that embeds it.
  function defaultReferrer() {
    if ((globalThis as unknown as { __zipOpaqueOrigin?: boolean }).__zipOpaqueOrigin === true)
      return '';
    var realm = (globalThis as unknown as { __zipRealmDocumentUrl?: unknown })
      .__zipRealmDocumentUrl;
    if (realm === 'about:blank') return '';
    var url = pageUrl();
    if (url === 'about:srcdoc') {
      if (
        typeof document !== 'undefined' &&
        typeof (document as unknown as { __zipReferrer?: unknown }).__zipReferrer === 'string'
      ) {
        return (document as unknown as { __zipReferrer: string }).__zipReferrer;
      }
      return '';
    }
    if (url === 'about:blank') {
      return '';
    }
    return url;
  }

  // Reads one parameter of a Content-Disposition value, quoted or not.
  function dispositionParam(disposition: string, key: string): string | null | undefined {
    var pattern = new RegExp(
      '(?:^|;)\\s*' + key + '\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))',
      'i',
    );
    var match = pattern.exec(disposition);
    if (match === null) return null;
    if (match[1] !== undefined) {
      return match[1].replace(/\\(.)/g, '$1');
    }
    return match[2];
  }

  function isForbidden(name: string): boolean {
    return (
      FORBIDDEN_REQUEST[name] === true ||
      name.slice(0, 6) === 'proxy-' ||
      name.slice(0, 4) === 'sec-'
    );
  }

  // A method-override value is refused when one of its comma-separated entries
  // is a forbidden method. A longer token, or one inside quotes, is allowed.
  function carriesForbiddenMethod(value: string): boolean {
    var entries = value.split(',');
    for (var index = 0; index < entries.length; index++) {
      var entry = entries[index]!.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
      if (FORBIDDEN_METHODS[entry.toUpperCase()] === true) {
        return true;
      }
    }
    return false;
  }

  // The MIME type of a value, lowercased, without its parameters. Spaces
  // around the type and subtype are not part of a MIME type, so a value such
  // as `multipart/ form-data` is not `multipart/form-data`.
  function mimeTypeOf(value: string): string {
    return value.split(';')[0]!.trim().toLowerCase();
  }

  function isHttpWhitespace(character: string): boolean {
    return character === '\t' || character === '\n' || character === '\r' || character === ' ';
  }

  function isHttpToken(character: string): boolean {
    return /[!#$%&'*+\-.^_`|~0-9A-Za-z]/.test(character);
  }

  function isQuotedStringToken(character: string): boolean {
    var code = character.charCodeAt(0);
    return character === '\t' || (code >= 0x20 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
  }

  function trimHttpWhitespace(text: string): string {
    return text.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
  }

  // Splits a header value at commas outside a quoted string, as "getting,
  // decoding, and splitting" does for `Content-Type`.
  function splitHeaderValues(value: string): string[] {
    var parts: string[] = [];
    var start = 0;
    var quoted = false;
    var escaped = false;
    for (var index = 0; index < value.length; index++) {
      var character = value[index]!;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (quoted && character === '\\') {
        escaped = true;
        continue;
      }
      if (character === '"') {
        quoted = !quoted;
        continue;
      }
      if (character === ',' && !quoted) {
        parts.push(value.slice(start, index));
        start = index + 1;
      }
    }
    parts.push(value.slice(start));
    return parts;
  }

  // Parses one MIME type, as "parse a MIME type" does. Returns null for a
  // value that is not a MIME type.
  function parseMimeType(input: unknown): MimeType | null {
    var text = trimHttpWhitespace(String(input));
    var position = 0;
    var start = position;
    while (position < text.length && text[position] !== '/') position++;
    if (position === start || position >= text.length) return null;
    var kind = text.slice(start, position);
    if (!kind.split('').every(isHttpToken)) return null;
    position += 1;
    start = position;
    while (position < text.length && text[position] !== ';') position++;
    var subtype = text.slice(start, position).replace(/[\t\n\r ]+$/g, '');
    if (subtype === '' || !subtype.split('').every(isHttpToken)) return null;
    var parameters: [string, string][] = [];
    while (position < text.length) {
      position += 1;
      while (position < text.length && isHttpWhitespace(text[position]!)) position++;
      start = position;
      while (position < text.length && text[position] !== ';' && text[position] !== '=') position++;
      var name = text.slice(start, position).toLowerCase();
      if (position >= text.length) break;
      if (text[position] === ';') continue;
      position += 1;
      var value = '';
      if (position < text.length && text[position] === '"') {
        position += 1;
        while (position < text.length) {
          var character = text[position]!;
          position += 1;
          if (character === '"') break;
          if (character === '\\') {
            if (position < text.length) {
              value += text[position]!;
              position += 1;
            } else {
              value += '\\';
              break;
            }
            continue;
          }
          value += character;
        }
        while (position < text.length && text[position] !== ';') position++;
      } else {
        start = position;
        while (position < text.length && text[position] !== ';') position++;
        value = text.slice(start, position).replace(/[\t\n\r ]+$/g, '');
        if (value === '') continue;
      }
      if (
        name !== '' &&
        name.split('').every(isHttpToken) &&
        value.split('').every(isQuotedStringToken) &&
        !parameters.some(function (entry) {
          return entry[0] === name;
        })
      ) {
        parameters.push([name, value]);
      }
    }
    return {
      essence: kind.toLowerCase() + '/' + subtype.toLowerCase(),
      parameters: parameters,
    };
  }

  function mimeParameter(mime: MimeType, name: string): string | null {
    for (var index = 0; index < mime.parameters.length; index++) {
      if (mime.parameters[index]![0] === name) return mime.parameters[index]![1];
    }
    return null;
  }

  function serializeMimeType(mime: MimeType): string {
    var text = mime.essence;
    for (var index = 0; index < mime.parameters.length; index++) {
      var name = mime.parameters[index]![0];
      var value = mime.parameters[index]![1];
      text += ';' + name + '=';
      if (value === '' || !value.split('').every(isHttpToken)) {
        text += '"' + value.replace(/["\\]/g, '\\$&') + '"';
      } else {
        text += value;
      }
    }
    return text;
  }

  // Extracts the MIME type of a `Content-Type` value, as the Fetch standard
  // does: the last valid value wins, `*/*` is skipped, and a value without a
  // charset inherits the charset of the value before it with the same essence.
  function extractMimeType(value: unknown): string {
    if (value === null || value === undefined) return '';
    var values = splitHeaderValues(String(value));
    var charset: string | null = null;
    var essence: string | null = null;
    var mime: MimeType | null = null;
    for (var index = 0; index < values.length; index++) {
      var candidate = parseMimeType(values[index]!);
      if (candidate === null || candidate.essence === '*/*') continue;
      mime = candidate;
      if (mime.essence !== essence) {
        charset = mimeParameter(mime, 'charset');
        essence = mime.essence;
      } else if (mimeParameter(mime, 'charset') === null && charset !== null) {
        mime.parameters.push(['charset', charset]);
      }
    }
    return mime === null ? '' : serializeMimeType(mime);
  }

  function mimeTypeFromState(state: HeaderState): string {
    var values: string[] = [];
    for (var index = 0; index < state.list.length; index++) {
      if (state.list[index]![0] === 'content-type') {
        values.push(state.list[index]![1]);
      }
    }
    return values.length === 0 ? '' : extractMimeType(values.join(', '));
  }

  globalThis.__zipExtractMimeType = extractMimeType;
  globalThis.__zipMimeCharset = function (value: unknown) {
    var mime = parseMimeType(extractMimeType(value));
    return mime === null ? null : mimeParameter(mime, 'charset');
  };

  var SAFELISTED_CONTENT_TYPES: Record<string, boolean> = {
    'application/x-www-form-urlencoded': true,
    'multipart/form-data': true,
    'text/plain': true,
  };

  // The bytes a CORS-safelisted value may not carry: C0 controls other than the
  // tab, the double quote, the parentheses, and the delimiters of the list.
  var SAFELIST_FORBIDDEN: Record<number, boolean> = {
    0x22: true,
    0x28: true,
    0x29: true,
    0x3a: true,
    0x3c: true,
    0x3e: true,
    0x3f: true,
    0x40: true,
    0x5b: true,
    0x5c: true,
    0x5d: true,
    0x7b: true,
    0x7d: true,
    0x7f: true,
  };

  function corsSafelistedValue(text: string): boolean {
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
  function corsSafelisted(name: string, value: unknown): boolean {
    var text = toByteString(value);
    if (!corsSafelistedValue(text)) {
      return false;
    }
    if (name === 'content-type') {
      return SAFELISTED_CONTENT_TYPES[mimeTypeOf(text)] === true;
    }
    if (name === 'accept' || name === 'accept-language' || name === 'content-language') {
      return true;
    }
    return false;
  }

  // ----------------------------------------------------------- header list --

  function stateOf(headers: object): HeaderState {
    var state = HEADERS.get(headers);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function combinedValue(list: [string, string][], name: string): string | null {
    var parts: string[] = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index]![0] === name) {
        parts.push(list[index]![1]);
      }
    }
    return parts.length === 0 ? null : parts.join(', ');
  }

  // The names of a list, sorted the way the standard sorts them.
  function sortedNames(list: [string, string][]): string[] {
    var names: string[] = [];
    for (var index = 0; index < list.length; index++) {
      if (names.indexOf(list[index]![0]) === -1) {
        names.push(list[index]![0]);
      }
    }
    names.sort();
    return names;
  }

  // The iterator order: names sorted, values of one name combined, except
  // `set-cookie`, whose values stay apart and keep their order.
  function sortedEntries(list: [string, string][]): [string, string][] {
    var names = sortedNames(list);
    var entries: [string, string][] = [];
    for (var index = 0; index < names.length; index++) {
      var name = names[index]!;
      if (name === 'set-cookie') {
        for (var position = 0; position < list.length; position++) {
          if (list[position]![0] === name) {
            entries.push([name, list[position]![1]]);
          }
        }
      } else {
        entries.push([name, combinedValue(list, name) as string]);
      }
    }
    return entries;
  }

  // Remembers the case of the first name the page wrote for a header, so the
  // request can carry that case on the wire while the list keeps the lowercase
  // form of the standard.
  function rememberName(state: HeaderState, raw: string, name: string) {
    if (state.names === undefined) {
      state.names = Object.create(null) as Record<string, string>;
    }
    if (state.names[name] === undefined) {
      state.names[name] = raw;
    }
  }

  // Adds one header when its guard allows it. A header list keeps every pair
  // in order; the getters and the iterator combine repeated names with `, `.
  function appendHeader(state: HeaderState, name: unknown, value: unknown) {
    var raw = toByteString(name);
    name = normalizeName(raw);
    value = normalizeValue(value);
    if (!guardAllows(state, name as string, value as string, true)) {
      return;
    }
    rememberName(state, raw, name as string);
    state.list.push([name as string, value as string]);
  }

  function setHeader(state: HeaderState, name: unknown, value: unknown) {
    var raw = toByteString(name);
    name = normalizeName(raw);
    value = normalizeValue(value);
    if (!guardAllows(state, name as string, value as string, false)) {
      return;
    }
    rememberName(state, raw, name as string);
    var first = -1;
    for (var index = state.list.length - 1; index >= 0; index--) {
      if (state.list[index]![0] === name) {
        first = index;
        state.list.splice(index, 1);
      }
    }
    if (first === -1) {
      state.list.push([name as string, value as string]);
    } else {
      state.list.splice(first, 0, [name as string, value as string]);
    }
  }

  function guardAllows(
    state: HeaderState,
    name: string,
    value: string,
    appending: boolean,
  ): boolean {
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
      var candidate = value;
      if (appending) {
        var existing = combinedValue(state.list, name);
        if (existing !== null) {
          candidate = existing + ', ' + value;
        }
      }
      return corsSafelisted(name, candidate);
    }
    return FORBIDDEN_RESPONSE[name] !== true;
  }

  function fillList(state: HeaderState, init: unknown) {
    if (init === null) {
      throw new TypeError('HeadersInit must not be null');
    }
    var kind = typeof init;
    if (kind !== 'object' && kind !== 'function') {
      throw new TypeError('HeadersInit is not an object');
    }
    // The union of a sequence and a record is resolved by reading @@iterator
    // once, and only once: a proxy logs that read.
    var method = (init as { [Symbol.iterator]?: unknown })[Symbol.iterator];
    if (method !== undefined && method !== null) {
      if (typeof method !== 'function') {
        throw new TypeError('The iterator of HeadersInit is not callable');
      }
      var iterator = method.call(init) as IteratorLike;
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
    var keys = Reflect.ownKeys(init as object);
    for (var position = 0; position < keys.length; position++) {
      var key = keys[position]!;
      var descriptor = Object.getOwnPropertyDescriptor(init as object, key);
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
      appendHeader(state, key, (init as Record<string, unknown>)[key]);
    }
  }

  // Reads one value as a sequence of items, like WebIDL does.
  function toSequence(value: unknown): unknown[] {
    if (value === null || typeof value !== 'object') {
      throw new TypeError('A header pair is not an object');
    }
    var method = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
    if (typeof method !== 'function') {
      throw new TypeError('A header pair is not iterable');
    }
    var iterator = method.call(value) as IteratorLike;
    if (iterator === null || typeof iterator !== 'object') {
      throw new TypeError('A header pair has no iterator');
    }
    var items: unknown[] = [];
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

  var ARRAY_ITERATOR = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));

  var ITERATOR = Object.create(ARRAY_ITERATOR);
  Object.defineProperty(ITERATOR, 'next', {
    value: function next(this: object) {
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
      var entry = entries[state.index]!;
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
    configurable: true,
  });
  Object.defineProperty(ITERATOR, Symbol.toStringTag, {
    value: 'Headers Iterator',
    configurable: true,
  });
  Object.defineProperty(ITERATOR, Symbol.iterator, {
    value: function (this: object) {
      return this;
    },
    writable: true,
    configurable: true,
  });

  function makeIterator(state: HeaderState, kind: string): object {
    var iterator = Object.create(ITERATOR);
    ITERATORS.set(iterator, { list: state.list, kind: kind, index: 0 });
    return iterator;
  }

  // --------------------------------------------------------------- Headers --

  function Headers(this: object, init?: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Headers': use 'new'");
    }
    var state: HeaderState = { list: [], guard: 'none' };
    HEADERS.set(this, state);
    if (init !== undefined) {
      fillList(state, init);
    }
  }

  // One Headers object for a host object that owns a guarded list.
  function headersFor(state: HeaderState): object {
    var headers = Object.create(Headers.prototype);
    HEADERS.set(headers, state);
    return headers;
  }

  function defineMethod(object: object, name: PropertyKey, method: unknown) {
    Object.defineProperty(object, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  defineMethod(
    Headers.prototype,
    'append',
    function append(this: object, name: unknown, value: unknown) {
      appendHeader(stateOf(this), name, value);
    },
  );
  defineMethod(Headers.prototype, 'delete', function (this: object, name: unknown) {
    var state = stateOf(this);
    var target = normalizeName(name);
    if (state.guard === 'immutable') {
      throw new TypeError('Headers are immutable');
    }
    for (var index = state.list.length - 1; index >= 0; index--) {
      if (state.list[index]![0] === target) {
        state.list.splice(index, 1);
      }
    }
  });
  defineMethod(Headers.prototype, 'get', function get(this: object, name: unknown) {
    return combinedValue(stateOf(this).list, normalizeName(name));
  });
  defineMethod(Headers.prototype, 'getSetCookie', function getSetCookie(this: object) {
    var values: string[] = [];
    var list = stateOf(this).list;
    for (var index = 0; index < list.length; index++) {
      if (list[index]![0] === 'set-cookie') {
        values.push(list[index]![1]);
      }
    }
    return values;
  });
  defineMethod(Headers.prototype, 'has', function has(this: object, name: unknown) {
    return combinedValue(stateOf(this).list, normalizeName(name)) !== null;
  });
  defineMethod(Headers.prototype, 'set', function set(this: object, name: unknown, value: unknown) {
    setHeader(stateOf(this), name, value);
  });
  defineMethod(Headers.prototype, 'keys', function keys(this: object) {
    return makeIterator(stateOf(this), 'key');
  });
  defineMethod(Headers.prototype, 'values', function values(this: object) {
    return makeIterator(stateOf(this), 'value');
  });
  defineMethod(Headers.prototype, 'entries', function entries(this: object) {
    return makeIterator(stateOf(this), 'entry');
  });
  defineMethod(
    Headers.prototype,
    'forEach',
    function forEach(this: object, callback: unknown, thisArg?: unknown) {
      if (typeof callback !== 'function') {
        throw new TypeError('The callback of forEach is not a function');
      }
      var entries = sortedEntries(stateOf(this).list);
      for (var index = 0; index < entries.length; index++) {
        callback.call(thisArg, entries[index]![1], entries[index]![0], this);
      }
    },
  );
  defineMethod(Headers.prototype, Symbol.iterator, Headers.prototype.entries);
  Object.defineProperty(Headers.prototype, Symbol.toStringTag, {
    value: 'Headers',
    configurable: true,
  });

  // ------------------------------------------------------------------ Body --

  // One chunk as bytes: a buffer, a view of one, or a string.
  function chunkBytes(value: unknown): Uint8Array {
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
  function bodyStream(record: BodyRecord): StreamLike | null {
    if (record.stream !== null && record.stream !== undefined) {
      return record.stream;
    }
    if (record.buffer === null || record.buffer === undefined || record.nullBody === true) {
      return null;
    }
    var bytes = record.buffer;
    var offset = 0;
    record.stream = new globalThis.ReadableStream({
      pull: function (controller: StreamControllerLike) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        var end = Math.min(offset + 16 * 1024, bytes.length);
        controller.enqueue(bytes.slice(offset, end));
        offset = end;
      },
    }) as unknown as StreamLike;
    return record.stream;
  }

  // Marks a byte array so that Promise resolution does not look up a `then`
  // the page may have placed on Object.prototype.
  function shieldBytes<T extends Uint8Array>(bytes: T): T {
    try {
      Object.defineProperty(bytes, 'then', {
        value: undefined,
        writable: true,
        configurable: true,
      });
    } catch (error) {}
    return bytes;
  }

  function readStream(stream: StreamLike): Promise<Uint8Array> {
    if (typeof stream.getReader !== 'function') {
      return Promise.reject(new TypeError('The body is not a readable stream'));
    }
    var reader: BodyReader;
    try {
      reader = (stream as unknown as ChunkReader).getReader();
    } catch (error) {
      return Promise.reject(error);
    }
    var chunks: Uint8Array[] = [];
    var total = 0;
    function step(): Promise<Uint8Array> {
      return reader.read().then(function (
        result: BodyReaderResult,
      ): Uint8Array | Promise<Uint8Array> {
        if (result.done) {
          var out = new Uint8Array(total);
          var at = 0;
          for (var index = 0; index < chunks.length; index++) {
            out.set(chunks[index]!, at);
            at += chunks[index]!.length;
          }
          if (typeof reader.releaseLock === 'function') {
            reader.releaseLock();
          }
          return shieldBytes(out);
        }
        if (!(result.value instanceof Uint8Array)) {
          if (typeof reader.releaseLock === 'function') {
            reader.releaseLock();
          }
          throw new TypeError('The body stream chunk is not a Uint8Array');
        }
        chunks.push(result.value);
        total += result.value.length;
        return step();
      });
    }
    return step();
  }

  function bodyRecord(owner: { __zipBody?: BodyRecord }): BodyRecord {
    return owner.__zipBody === undefined ? ({} as BodyRecord) : owner.__zipBody;
  }

  function checkUnused(record: BodyRecord) {
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
  }

  // Reports whether a body stream is locked or disturbed.
  function streamUnusable(stream: StreamLike | null | undefined): boolean {
    if (stream === null || stream === undefined) return false;
    if (stream.locked === true) return true;
    return (
      typeof globalThis.__zipReadableDisturbed === 'function' &&
      globalThis.__zipReadableDisturbed(stream) === true
    );
  }

  // The bytes of one body, read once. A body that is a stream is drained.
  // A response or request with no body at all keeps `bodyUsed` false.
  function bodyBytes(record: BodyRecord): Promise<Uint8Array> {
    if (record.signal !== null && record.signal !== undefined && record.signal.aborted === true) {
      return Promise.reject(abortReason(record.signal));
    }
    if (record.bodyUsed === true) {
      return Promise.reject(new TypeError('Body has already been used'));
    }
    var hasBody =
      record.nullBody !== true &&
      ((record.stream !== null && record.stream !== undefined) ||
        (record.buffer !== null && record.buffer !== undefined));
    if (record.stream !== null && record.stream !== undefined && streamUnusable(record.stream)) {
      return Promise.reject(new TypeError('The body stream is disturbed or locked'));
    }
    if (hasBody) {
      record.bodyUsed = true;
    }
    if (record.stream !== null && record.stream !== undefined) {
      try {
        return readStream(record.stream);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    if (record.buffer === null || record.buffer === undefined || record.nullBody === true) {
      return Promise.resolve(shieldBytes(new Uint8Array(0)));
    }
    // `slice` keeps the realm that made the bytes, so a method called from
    // another realm still returns an array of the receiver's realm.
    return Promise.resolve(shieldBytes(record.buffer.slice(0)));
  }

  // The boundary parameter of a multipart Content-Type. A quoted value takes
  // backslash escapes, and an empty value does not count, so a later
  // `boundary` parameter can supply the name.
  function boundaryOf(type: string): string | null {
    var index = type.indexOf(';');
    while (index !== -1) {
      index += 1;
      while (index < type.length && /[\t\n\r ]/.test(type[index]!)) index += 1;
      var nameStart = index;
      while (index < type.length && type[index] !== '=' && type[index] !== ';') index += 1;
      var name = type.slice(nameStart, index).trim().toLowerCase();
      if (type[index] !== '=') {
        index = type.indexOf(';', index);
        continue;
      }
      index += 1;
      while (index < type.length && /[\t\n\r ]/.test(type[index]!)) index += 1;
      var value = '';
      if (type[index] === '"') {
        index += 1;
        while (index < type.length) {
          var character = type[index];
          index += 1;
          if (character === '\\' && index < type.length) {
            value += type[index];
            index += 1;
          } else if (character === '"') {
            break;
          } else {
            value += character;
          }
        }
      } else {
        var valueStart = index;
        while (index < type.length && type[index] !== ';') index += 1;
        value = type.slice(valueStart, index).trim();
      }
      if (name === 'boundary' && value !== '') {
        return value;
      }
      index = type.indexOf(';', index);
    }
    return null;
  }

  // Reads one multipart form back into a `FormData`. The boundary comes from
  // the Content-Type header, and a body of another type is a TypeError. Lines
  // of a boundary take required CRLF, optional transport padding, and only a
  // close delimiter may be followed by an epilogue.
  function parseMultipart(bytes: Uint8Array, contentType: unknown): FormData {
    var type = String(contentType || '');
    if (mimeTypeOf(type) !== 'multipart/form-data') {
      throw new TypeError('The body is not multipart/form-data');
    }
    var boundary = boundaryOf(type);
    if (boundary === null) {
      throw new TypeError('The multipart body has no boundary');
    }
    var delimiter = encodeUtf8('--' + boundary);
    function startsAt(at: number, needle: Uint8Array): boolean {
      if (at + needle.length > bytes.length) return false;
      for (var index = 0; index < needle.length; index++) {
        if (bytes[at + index] !== needle[index]) return false;
      }
      return true;
    }
    function nextBoundary(from: number): { index: number; close: boolean; after: number } | null {
      for (var at = from; at + delimiter.length <= bytes.length; at++) {
        if (!startsAt(at, delimiter)) continue;
        if (at !== 0 && !(at >= 2 && bytes[at - 2] === 0x0d && bytes[at - 1] === 0x0a)) {
          continue;
        }
        var suffix = at + delimiter.length;
        while (bytes[suffix] === 0x20 || bytes[suffix] === 0x09) suffix++;
        if (bytes[suffix] === 0x2d && bytes[suffix + 1] === 0x2d) {
          return { index: at, close: true, after: suffix + 2 };
        }
        if (bytes[suffix] === 0x0d && bytes[suffix + 1] === 0x0a) {
          return { index: at, close: false, after: suffix + 2 };
        }
        throw new TypeError('Malformed multipart boundary');
      }
      return null;
    }
    function closeValid(after: number): boolean {
      while (bytes[after] === 0x20 || bytes[after] === 0x09) after++;
      if (after === bytes.length) return true;
      return bytes[after] === 0x0d && bytes[after + 1] === 0x0a;
    }
    var form = new FormData();
    if (bytes.length === 0) {
      return form;
    }
    var first = nextBoundary(0);
    if (first === null) {
      throw new TypeError('The multipart body has no boundary');
    }
    if (first.close) {
      if (!closeValid(first.after)) {
        throw new TypeError('Malformed closing multipart boundary');
      }
      return form;
    }
    var pos = first.after;
    while (true) {
      var split = findHeaderEnd(bytes.subarray(pos));
      if (split.index <= 0) {
        throw new TypeError('Malformed multipart part');
      }
      var headerBytes = bytes.subarray(pos, pos + split.index);
      var contentStart = pos + split.index + split.length;
      var next = nextBoundary(contentStart);
      if (next === null) {
        throw new TypeError('Missing multipart closing boundary');
      }
      var contentEnd = next.index;
      if (
        contentEnd >= contentStart + 2 &&
        bytes[contentEnd - 2] === 0x0d &&
        bytes[contentEnd - 1] === 0x0a
      ) {
        contentEnd -= 2;
      } else if (contentEnd >= contentStart + 1 && bytes[contentEnd - 1] === 0x0a) {
        contentEnd -= 1;
      }
      var content = bytes.subarray(contentStart, Math.max(contentStart, contentEnd));
      var headText = decodeUtf8(headerBytes, true);
      var disposition = '';
      var partType = '';
      var lines = headText.split(/\r?\n/);
      for (var l = 0; l < lines.length; l++) {
        var colon = lines[l]!.indexOf(':');
        if (colon === -1) continue;
        var headerName = lines[l]!.slice(0, colon).trim().toLowerCase();
        if (headerName === 'content-disposition') {
          disposition = lines[l]!.slice(colon + 1).trim();
        } else if (headerName === 'content-type') {
          partType = lines[l]!.slice(colon + 1).trim();
        }
      }
      var nameValue = dispositionParam(disposition, 'name');
      var fileValue = dispositionParam(disposition, 'filename');
      if (nameValue !== null) {
        var name = unescapeMultipartName(nameValue);
        if (fileValue !== null) {
          var filename = unescapeMultipartName(fileValue);
          var fileOptions = { type: partType === '' ? 'text/plain' : partType };
          form.append(name, new File([content.slice(0)], filename, fileOptions), filename);
        } else {
          form.append(name, decodeUtf8(content, true));
        }
      }
      if (next.close) {
        if (!closeValid(next.after)) {
          throw new TypeError('Malformed closing multipart boundary');
        }
        return form;
      }
      pos = next.after;
    }
  }

  // Parses the bytes of a form body into a FormData.
  function parseFormData(bytes: Uint8Array, contentType: unknown): FormData {
    var type = mimeTypeOf(String(contentType || ''));
    if (type === 'application/x-www-form-urlencoded') {
      var form = new FormData();
      var params = new URLSearchParams(decodeUtf8(bytes, true));
      params.forEach(function (value: string, name: string) {
        form.append(name, value);
      });
      return form;
    }
    return parseMultipart(bytes, contentType);
  }

  // The end of the field lines of one multipart part: CRLF CRLF or LF LF.
  function findHeaderEnd(part: Uint8Array): { index: number; length: number } {
    for (var at = 0; at < part.length; at++) {
      if (
        part[at] === 0x0d &&
        part[at + 1] === 0x0a &&
        part[at + 2] === 0x0d &&
        part[at + 3] === 0x0a
      ) {
        return { index: at, length: 4 };
      }
      if (part[at] === 0x0a && part[at + 1] === 0x0a) {
        return { index: at, length: 2 };
      }
    }
    return { index: -1, length: 0 };
  }

  function installBody(prototype: object) {
    defineMethod(prototype, 'text', function text(this: BodyOwner) {
      return bodyBytes(bodyRecord(this)).then(decodeUtf8 as (bytes: Uint8Array) => string);
    });
    defineMethod(prototype, 'textStream', function textStream(this: BodyOwner) {
      var record = bodyRecord(this);
      if (record.bodyUsed === true) {
        throw new TypeError('Body has already been used');
      }
      var hasBody =
        record.nullBody !== true &&
        ((record.stream !== null && record.stream !== undefined) ||
          (record.buffer !== null && record.buffer !== undefined));
      if (record.stream !== null && record.stream !== undefined && streamUnusable(record.stream)) {
        throw new TypeError('The body stream is disturbed or locked');
      }
      if (!hasBody) {
        return new globalThis.ReadableStream({
          start: function (controller: StreamControllerLike) {
            controller.close();
          },
        });
      }
      record.bodyUsed = true;
      var source = record.stream;
      if (source === null || source === undefined) {
        source = new globalThis.ReadableStream({
          start: function (controller: StreamControllerLike) {
            controller.enqueue((record.buffer as Uint8Array).slice(0));
            controller.close();
          },
        }) as unknown as StreamLike;
      }
      return source.pipeThrough!(new globalThis.TextDecoderStream());
    });
    defineMethod(prototype, 'bytes', function bytes(this: BodyOwner) {
      return bodyBytes(bodyRecord(this));
    });
    defineMethod(prototype, 'json', function json(this: BodyOwner) {
      return this.text().then(function (body: string) {
        return JSON.parse(body);
      });
    });
    defineMethod(prototype, 'arrayBuffer', function arrayBuffer(this: BodyOwner) {
      return bodyBytes(bodyRecord(this)).then(function (value: Uint8Array) {
        return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      });
    });
    defineMethod(prototype, 'blob', function blob(this: BodyOwner) {
      var record = bodyRecord(this);
      var type = record.state === undefined ? '' : mimeTypeFromState(record.state);
      return bodyBytes(record).then(function (value: Uint8Array) {
        return new Blob([value as unknown as BlobPart], { type: type });
      });
    });
    defineMethod(prototype, 'formData', function formData(this: BodyOwner) {
      var record = bodyRecord(this);
      var type =
        this.headers && typeof this.headers.get === 'function'
          ? this.headers.get('content-type') || ''
          : '';
      return bodyBytes(record).then(function (value: Uint8Array) {
        if (
          value.length === 0 &&
          record.nullBody === true &&
          mimeTypeOf(type) === 'multipart/form-data'
        ) {
          throw new TypeError('The multipart body is missing');
        }
        return parseFormData(value, type);
      });
    });
    defineMethod(prototype, 'clone', function clone(this: BodyOwner) {
      var record = recordOfBodyOwner(this);
      var copy = cloneBodyRecord(record);
      var owner = Object.create(Object.getPrototypeOf(this));
      if (this instanceof Request) {
        copy.signal = cloneSignal(record.signal) as AbortSignalLike | undefined;
        REQUESTS.set(owner, copy as RequestState);
      } else {
        RESPONSES.set(owner, copy as ResponseState);
      }
      attachBody(owner, copy);
      return owner;
    });
    Object.defineProperty(prototype, 'bodyUsed', {
      get: function (this: BodyOwner) {
        if (this.__zipBody === undefined) return false;
        if (this.__zipBody.bodyUsed === true) return true;
        var stream = this.__zipBody.stream;
        return (
          stream !== null &&
          stream !== undefined &&
          typeof globalThis.__zipReadableDisturbed === 'function' &&
          globalThis.__zipReadableDisturbed(stream) === true
        );
      },
      configurable: true,
    });
  }

  function recordOfBodyOwner(owner: BodyOwner): BodyRecord {
    if (typeof Request === 'function' && owner instanceof Request) {
      return REQUESTS.get(owner) as RequestState;
    }
    return responseRecord(owner);
  }

  // A copy of one body record: the bytes are copied, and a body that is a
  // stream is teed so the two copies read their own branch.
  function cloneBodyRecord(record: BodyRecord): BodyRecord {
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
    var copy = {} as BodyRecord;
    var keys = Object.keys(record);
    for (var index = 0; index < keys.length; index++) {
      copy[keys[index]!] = record[keys[index]!];
    }
    copy.buffer =
      record.buffer === null || record.buffer === undefined ? null : new Uint8Array(record.buffer);
    copy.stream = null;
    copy.bodyUsed = false;
    copy.headers = undefined;
    var stream = record.stream;
    if (
      (record.buffer === null || record.buffer === undefined) &&
      stream !== null &&
      stream !== undefined
    ) {
      if (streamUnusable(stream)) {
        throw new TypeError('The body stream is disturbed or locked');
      }
      if (typeof stream.tee !== 'function') {
        throw new TypeError('Cannot clone a stream body');
      }
      var branches = stream.tee();
      record.stream = branches[0]!;
      copy.stream = branches[1]!;
      copy.buffer = null;
    }
    if (record.state !== undefined) {
      var list: [string, string][] = [];
      for (var position = 0; position < record.state.list.length; position++) {
        list.push([record.state.list[position]![0], record.state.list[position]![1]]);
      }
      copy.state = { list: list, guard: record.state.guard };
      if (record.state.names !== undefined) {
        copy.state.names = Object.create(record.state.names) as Record<string, string>;
      }
    }
    return copy;
  }

  // --------------------------------------------------------------- Request --

  // Parses the URL of a Request against the base URL of the page.
  interface RequestInitLike {
    window?: unknown;
    keepalive?: unknown;
    method?: unknown;
    mode?: unknown;
    headers?: unknown;
    body?: unknown;
    duplex?: unknown;
    redirect?: unknown;
    referrer?: unknown;
    referrerPolicy?: unknown;
    cache?: unknown;
    credentials?: unknown;
    integrity?: unknown;
    priority?: unknown;
    signal?: unknown;
  }
  function parseRequestUrl(input: unknown): string {
    var base = documentBaseUrl();
    var url;
    try {
      url =
        base === '' ? new globalThis.URL(String(input)) : new globalThis.URL(String(input), base);
    } catch (error) {
      throw new TypeError("Invalid URL: '" + String(input) + "'");
    }
    if (url.username !== '' || url.password !== '') {
      throw new TypeError('Request URL must not include credentials');
    }
    return url.href;
  }

  function Request(this: object, input: unknown, init?: RequestInitLike | null) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Request': use 'new'");
    }
    init = init === undefined || init === null ? {} : init;
    var url;
    var method = 'GET';
    var mode = 'cors';
    var keepalive = false;
    var redirect = 'follow';
    var referrer = '';
    var referrerPolicy = '';
    var cache = 'default';
    var credentials = 'same-origin';
    var duplex = 'half';
    var integrity = '';
    var signal: AbortSignalLike | undefined = undefined;
    var inputRecord: RequestState | null = null;
    if (input instanceof Request) {
      var from = REQUESTS.get(input)!;
      inputRecord = from;
      url = from.url;
      method = from.method;
      mode = from.mode;
      keepalive = from.keepalive === true;
      redirect = from.redirect;
      referrer = from.referrer;
      referrerPolicy = from.referrerPolicy;
      cache = from.cache;
      credentials = from.credentials;
      duplex = from.duplex === undefined ? 'half' : from.duplex;
      integrity = from.integrity === undefined ? '' : from.integrity;
      signal = cloneSignal(from.signal) as AbortSignalLike | undefined;
    } else {
      url = parseRequestUrl(input);
    }
    if (init.window !== undefined && init.window !== null) {
      throw new TypeError('RequestInit: window is not supported');
    }
    if (init.keepalive !== undefined) {
      keepalive = Boolean(init.keepalive);
    }
    if (init.method !== undefined) {
      var rawMethod = String(init.method);
      var upperMethod = rawMethod.toUpperCase();
      method = NORMALIZED_METHODS[upperMethod] === true ? upperMethod : rawMethod;
    }
    if (method === '' || !TOKEN.test(method)) {
      throw new TypeError("Invalid method: '" + method + "'");
    }
    if (FORBIDDEN_METHODS[method.toUpperCase()] === true) {
      throw new TypeError("Forbidden method: '" + method + "'");
    }
    if (init.mode !== undefined) {
      mode = String(init.mode);
    }
    if (REQUEST_MODES[mode] !== true || mode === 'navigate') {
      throw new TypeError("Invalid mode: '" + mode + "'");
    }
    if (mode === 'no-cors' && method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
      throw new TypeError("'" + method + "' is not allowed in no-cors mode");
    }
    var state: HeaderState = {
      list: [],
      guard: mode === 'no-cors' ? 'request-no-cors' : 'request',
    };
    if (init.headers !== undefined) {
      fillList(state, init.headers);
    } else if (inputRecord !== null) {
      for (var headerIndex = 0; headerIndex < inputRecord.state.list.length; headerIndex++) {
        appendHeader(
          state,
          inputRecord.state.list[headerIndex]![0],
          inputRecord.state.list[headerIndex]![1],
        );
      }
    }
    // A Request built from another Request takes its body, and the source is
    // then used, as the standard says. A failed construction leaves the input
    // request untouched.
    var body: BodySource = { buffer: null, stream: null };
    var transferFrom: RequestState | null = null;
    if (init.body !== undefined) {
      body = bodySource(init.body);
    } else if (inputRecord !== null) {
      if (inputRecord.bodyUsed === true || streamUnusable(inputRecord.stream)) {
        throw new TypeError('Body has already been used');
      }
      if (inputRecord.buffer !== null && inputRecord.buffer !== undefined) {
        body = { buffer: inputRecord.buffer, stream: null };
      } else if (inputRecord.stream !== null && inputRecord.stream !== undefined) {
        body = { buffer: null, stream: inputRecord.stream };
      }
      if (body.stream !== null || body.buffer !== null) {
        transferFrom = inputRecord!;
      }
    }
    if (init.duplex !== undefined) {
      duplex = String(init.duplex);
    }
    if (duplex !== 'half') {
      throw new TypeError("Invalid duplex: '" + duplex + "'");
    }
    var hasBody =
      (body.stream !== null && body.stream !== undefined) ||
      (body.buffer !== null && body.buffer !== undefined);
    // A method that carries no body refuses one, and a stream body needs
    // `duplex: 'half'` so the page states what it expects.
    if (hasBody && (method === 'GET' || method === 'HEAD')) {
      throw new TypeError('Request with GET/HEAD method cannot have body');
    }
    if (body.stream !== null && body.stream !== undefined) {
      if (streamUnusable(body.stream)) {
        throw new TypeError('The body stream is disturbed or locked');
      }
      if (init.body !== undefined && init.duplex !== 'half') {
        throw new TypeError('RequestInit: duplex option is required when sending a body');
      }
      if (keepalive) {
        throw new TypeError('A keepalive request cannot have a stream body');
      }
    }
    // A body with a string or a Blob of the standard carries its own content
    // type, unless the page set one or the method sends no body.
    if (init.body !== undefined && init.body !== null && method !== 'GET' && method !== 'HEAD') {
      var implied = bodyContentType(init.body);
      if (implied !== null && combinedValue(state.list, 'content-type') === null) {
        appendHeader(state, 'content-type', implied);
      }
    }
    if (transferFrom !== null) {
      if (
        body.stream !== null &&
        body.stream !== undefined &&
        body.buffer === null &&
        typeof body.stream.tee === 'function' &&
        transferFrom.buffer === null
      ) {
        var teeBranches = body.stream.tee();
        body.stream = teeBranches[1]!;
      }
      transferFrom.bodyUsed = true;
    }
    if (init.redirect !== undefined) {
      redirect = String(init.redirect);
    }
    if (REDIRECT_MODES[redirect] !== true) {
      throw new TypeError("Invalid redirect mode: '" + redirect + "'");
    }
    if (init.referrer !== undefined) {
      var rawReferrer = String(init.referrer);
      if (rawReferrer === '' || rawReferrer === 'about:client') {
        referrer = '';
      } else {
        try {
          referrer = new globalThis.URL(rawReferrer, pageUrl() || undefined).href;
        } catch (error) {
          throw new TypeError("Invalid referrer: '" + rawReferrer + "'");
        }
      }
    }
    if (init.referrerPolicy !== undefined) {
      referrerPolicy = String(init.referrerPolicy);
    }
    if (referrerPolicy !== '' && REFERRER_POLICIES[referrerPolicy] !== true) {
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
    if (init.integrity !== undefined) {
      integrity = String(init.integrity);
    }
    if (init.priority !== undefined && REQUEST_PRIORITIES[String(init.priority)] !== true) {
      throw new TypeError("Invalid priority: '" + init.priority + "'");
    }
    // A request that may read only the cache cannot leave its mode alone.
    if (cache === 'only-if-cached' && mode !== 'same-origin') {
      throw new TypeError('only-if-cached requires the same-origin mode');
    }
    if (init.signal === null) {
      signal = undefined;
    } else if (init.signal !== undefined) {
      signal = cloneSignal(init.signal as AbortSignalLike) as AbortSignalLike | undefined;
    }
    if (signal === undefined) {
      // A request always carries a signal, so a page can read one before it
      // decides to abort the request.
      signal =
        typeof AbortController === 'function'
          ? (new AbortController().signal as unknown as AbortSignalLike)
          : undefined;
    }
    var record: RequestState = {
      url: url,
      method: method,
      mode: mode,
      keepalive: keepalive,
      redirect: redirect,
      referrer: referrer,
      referrerPolicy: referrerPolicy,
      cache: cache,
      credentials: credentials,
      duplex: duplex,
      integrity: integrity,
      destination: '',
      isReloadNavigation: false,
      isHistoryNavigation: false,
      signal: signal,
      state: state,
      bodyUsed: false,
      nullBody: !hasBody,
      buffer: body.buffer,
      stream: body.stream,
    };
    REQUESTS.set(this, record);
    attachBody(this, record);
  }

  Object.defineProperty(Request.prototype, 'url', {
    get: function (this: object) {
      return REQUESTS.get(this)!.url;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'method', {
    get: function (this: object) {
      return REQUESTS.get(this)!.method;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'mode', {
    get: function (this: object) {
      return REQUESTS.get(this)!.mode;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'keepalive', {
    get: function (this: object) {
      return REQUESTS.get(this)!.keepalive === true;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'redirect', {
    get: function (this: object) {
      return REQUESTS.get(this)!.redirect;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'referrer', {
    get: function (this: object) {
      var referrer = REQUESTS.get(this)!.referrer;
      return referrer === '' ? 'about:client' : referrer;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'referrerPolicy', {
    get: function (this: object) {
      return REQUESTS.get(this)!.referrerPolicy;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'cache', {
    get: function (this: object) {
      return REQUESTS.get(this)!.cache;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'credentials', {
    get: function (this: object) {
      return REQUESTS.get(this)!.credentials;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'integrity', {
    get: function (this: object) {
      return REQUESTS.get(this)!.integrity;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'destination', {
    get: function (this: object) {
      return REQUESTS.get(this)!.destination;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'duplex', {
    get: function (this: object) {
      return REQUESTS.get(this)!.duplex;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'isReloadNavigation', {
    get: function (this: object) {
      return REQUESTS.get(this)!.isReloadNavigation === true;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'isHistoryNavigation', {
    get: function (this: object) {
      return REQUESTS.get(this)!.isHistoryNavigation === true;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'signal', {
    get: function (this: object) {
      return REQUESTS.get(this)!.signal;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'headers', {
    get: function (this: object) {
      var record = REQUESTS.get(this)!;
      if (record.headers === undefined) {
        record.headers = headersFor(record.state) as HeadersLike;
      }
      return record.headers;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, Symbol.toStringTag, {
    value: 'Request',
    configurable: true,
  });

  // -------------------------------------------------------------- Response --

  var STATUS_TEXT = {
    200: 'OK',
    201: 'Created',
    202: 'Accepted',
    204: 'No Content',
    206: 'Partial Content',
    301: 'Moved Permanently',
    302: 'Found',
    303: 'See Other',
    304: 'Not Modified',
    307: 'Temporary Redirect',
    308: 'Permanent Redirect',
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    405: 'Method Not Allowed',
    408: 'Request Timeout',
    410: 'Gone',
    413: 'Payload Too Large',
    415: 'Unsupported Media Type',
    422: 'Unprocessable Content',
    425: 'Too Early',
    429: 'Too Many Requests',
    500: 'Internal Server Error',
    501: 'Not Implemented',
    502: 'Bad Gateway',
    503: 'Service Unavailable',
    504: 'Gateway Timeout',
  };

  interface ResponseInitLike {
    status?: unknown;
    statusText?: unknown;
    headers?: unknown;
  }
  interface ResponseInitBag extends ResponseInitLike {
    [key: string]: unknown;
  }
  function Response(this: object, body?: unknown, init?: ResponseInitLike | null) {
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
    var text = init.statusText === undefined ? '' : toByteString(init.statusText);
    if (/[\r\n]/.test(text)) {
      throw new TypeError('Status text must not contain CR or LF');
    }
    var nullBody = status === 204 || status === 205 || status === 304;
    if (nullBody && body !== undefined && body !== null) {
      throw new TypeError('Response with a null body status cannot have a body');
    }
    // A body with a content type of its own gives the response that type,
    // unless the caller set one.
    if (body !== undefined && body !== null) {
      var implied = bodyContentType(body);
      if (implied !== null && combinedValue(state.list, 'content-type') === null) {
        appendHeader(state, 'content-type', implied);
      }
    }
    var noBody = nullBody || body === undefined || body === null;
    var source = noBody ? { buffer: null, stream: null } : bodySource(body);
    if (source.stream !== null && source.stream !== undefined && streamUnusable(source.stream)) {
      throw new TypeError('The body stream is disturbed or locked');
    }
    RESPONSES.set(this, {
      status: status,
      statusText: text,
      type: 'default',
      url: '',
      redirected: false,
      nullBody: noBody,
      state: state,
      bodyUsed: false,
      buffer: source.buffer,
      stream: source.stream,
    });
    attachBody(this, RESPONSES.get(this)!);
  }

  // One Response object for a host record.
  function responseFor(record: ResponseState): object {
    var response = Object.create(Response.prototype);
    RESPONSES.set(response, record);
    // The body mixin reads the record through `__zipBody`; without it `text()`
    // reads an empty body and `json()` throws.
    attachBody(response, record);
    record.headers = headersFor(record.state) as HeadersLike;
    return response;
  }

  // One Response of the static methods, with its immutable empty list.
  function staticResponse(record: ResponseState): object {
    var response = Object.create(Response.prototype);
    RESPONSES.set(response, record);
    attachBody(response, record);
    return response;
  }

  Object.defineProperty(Response, 'error', {
    value: function error() {
      return staticResponse({
        status: 0,
        statusText: '',
        type: 'error',
        url: '',
        redirected: false,
        nullBody: true,
        state: { list: [], guard: 'immutable' },
        bodyUsed: false,
        buffer: null,
        stream: null,
      });
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Response, 'redirect', {
    value: function redirect(url: unknown, status?: unknown) {
      var code = status === undefined ? 302 : Number(status);
      if (code !== 301 && code !== 302 && code !== 303 && code !== 307 && code !== 308) {
        throw new RangeError("Invalid redirect status: '" + status + "'");
      }
      var parsed;
      try {
        parsed = new globalThis.URL(String(url), documentBaseUrl() || undefined);
      } catch (error) {
        throw new TypeError("Invalid URL: '" + String(url) + "'");
      }
      if (parsed.username !== '' || parsed.password !== '') {
        throw new TypeError('Redirect URL must not include credentials');
      }
      return staticResponse({
        status: code,
        statusText: '',
        type: 'default',
        url: '',
        redirected: false,
        nullBody: true,
        state: { list: [['location', parsed.href]], guard: 'response' },
        bodyUsed: false,
        buffer: null,
        stream: null,
      });
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Response, 'json', {
    value: function json(data: unknown, init?: ResponseInitBag | null) {
      var serialized = JSON.stringify(data);
      if (serialized === undefined) {
        throw new TypeError('The value cannot be serialized as JSON');
      }
      var options: ResponseInitBag = init === undefined || init === null ? {} : init;
      var headers = new (Headers as unknown as new (init?: unknown) => HeadersLike)(
        options.headers,
      );
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      var copy: ResponseInitBag = {};
      for (var key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key)) {
          copy[key] = options[key];
        }
      }
      copy.headers = headers;
      return new (Response as unknown as new (body?: unknown, init?: ResponseInitBag) => object)(
        serialized,
        copy,
      );
    },
    writable: true,
    configurable: true,
  });

  function responseRecord(response: object): ResponseState {
    var record = RESPONSES.get(response);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  Object.defineProperty(Response.prototype, 'status', {
    get: function (this: object) {
      return responseRecord(this).status;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'statusText', {
    get: function (this: object) {
      return responseRecord(this).statusText;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'ok', {
    get: function (this: object) {
      var status = responseRecord(this).status;
      return status >= 200 && status <= 299;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'headers', {
    get: function (this: object) {
      var record = responseRecord(this);
      if (record.headers === undefined) {
        record.headers = headersFor(record.state) as HeadersLike;
      }
      return record.headers;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'url', {
    get: function (this: object) {
      return responseRecord(this).url;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'redirected', {
    get: function (this: object) {
      return responseRecord(this).redirected;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, 'type', {
    get: function (this: object) {
      return responseRecord(this).type;
    },
    configurable: true,
  });
  Object.defineProperty(Response.prototype, Symbol.toStringTag, {
    value: 'Response',
    configurable: true,
  });

  // A body hangs off one record; the mixin reads `__zipBody`.
  function attachBody(target: object, record: BodyRecord) {
    Object.defineProperty(target, '__zipBody', {
      value: record,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
  installBody(Request.prototype);
  installBody(Response.prototype);

  // A response whose status or method forbids a body, or a request with no
  // body, answers null. Any other body is a `ReadableStream`.
  Object.defineProperty(Response.prototype, 'body', {
    get: function (this: object) {
      var record = responseRecord(this);
      if (record.nullBody === true) {
        return null;
      }
      var stream = bodyStream(record);
      if (
        record.bodyUsed === true &&
        stream !== null &&
        stream.locked !== true &&
        typeof stream.getReader === 'function'
      ) {
        try {
          stream.getReader();
        } catch (error) {}
      }
      return stream;
    },
    configurable: true,
  });
  Object.defineProperty(Request.prototype, 'body', {
    get: function (this: object) {
      var record = REQUESTS.get(this)!;
      if (record.buffer === null && (record.stream === null || record.stream === undefined)) {
        return null;
      }
      return bodyStream(record);
    },
    configurable: true,
  });

  // ------------------------------------------------------------------ fetch --

  interface FetchController {
    close(): void;
    error(reason: unknown): void;
    enqueue(chunk: Uint8Array): void;
  }
  interface PendingEntry {
    resolve: (value: object) => void;
    reject: (reason?: unknown) => void;
    url: string;
    method: string;
    mode: string;
    readable: boolean;
    exposeRedirect: boolean;
    redirect: string;
    signal: AbortSignalLike | undefined;
    onAbort: (() => void) | null;
    head: boolean;
    record: ResponseState | null;
    controller: FetchController | null;
    keepaliveBytes: number;
    cspKind: string;
    cspExtra: unknown;
    cspDocument: unknown;
  }
  var PENDING = new Map<number, PendingEntry>();
  var KEEPALIVE_QUOTA = 65536;

  // The host form of a header list: `name`, NUL, `value`, newline, repeated.
  // A name is a token and a value holds no NUL and no line break, so the form
  // is unambiguous.
  function flattenHeaders(list: [string, string][]): string {
    var rows: string[] = [];
    for (var index = 0; index < list.length; index++) {
      rows.push(list[index]![0] + '\0' + list[index]![1]);
    }
    return rows.join('\n');
  }

  // The host form of a request, with the name case the page first wrote.
  function flattenRequestHeaders(list: [string, string][], state: HeaderState): string {
    var rows: string[] = [];
    for (var index = 0; index < list.length; index++) {
      var name = list[index]![0];
      var shown =
        state.names !== undefined && state.names[name] !== undefined ? state.names[name]! : name;
      rows.push(shown + '\0' + list[index]![1]);
    }
    return rows.join('\n');
  }

  function parseHeaders(flat: unknown): [string, string][] {
    var list: [string, string][] = [];
    if (typeof flat !== 'string' || flat === '') {
      return list;
    }
    var rows = flat.split('\n');
    for (var index = 0; index < rows.length; index++) {
      var split = rows[index]!.indexOf('\0');
      if (split === -1) {
        continue;
      }
      var name = rows[index]!.slice(0, split);
      if (name === '') {
        continue;
      }
      list.push([name.toLowerCase(), rows[index]!.slice(split + 1)]);
    }
    return list;
  }

  // The origin of a URL, or null when it does not parse.
  function originOf(href: string): string | null {
    try {
      return new globalThis.URL(href).origin;
    } catch (error) {
      return null;
    }
  }

  function sameOrigin(left: string, right: string): boolean {
    var origin = originOf(left);
    return origin !== null && origin === originOf(right);
  }

  // Reports whether any hop of the response chain has another origin than
  // the page. A URL with an opaque origin such as `data:` keeps a basic
  // response, as the standard says.
  function chainCrossedOrigin(urlList: unknown, pageHref: string): boolean {
    if (typeof urlList !== 'string' || urlList === '') {
      return false;
    }
    var pageOrigin = originOf(pageHref);
    if (pageOrigin === null || pageOrigin === 'null') {
      return false;
    }
    var hops = urlList.split('\n');
    for (var index = 0; index < hops.length; index++) {
      var origin = originOf(hops[index]!);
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
  function absoluteUrl(href: string): string {
    try {
      return new globalThis.URL(href, pageUrl()).href;
    } catch (error) {
      return href;
    }
  }

  // The serialized origin a request to the host carries, or `null` for a
  // document in a sandboxed frame with an opaque origin.
  function pageOriginString() {
    if ((globalThis as unknown as { __zipOpaqueOrigin?: boolean }).__zipOpaqueOrigin === true) {
      return 'null';
    }
    return pageUrl();
  }

  // The page URL a response is compared against, with the opaque origin of a
  // sandboxed frame kept as `null`.
  function pageOriginHref() {
    if ((globalThis as unknown as { __zipOpaqueOrigin?: boolean }).__zipOpaqueOrigin === true) {
      return 'null';
    }
    return absoluteUrl(pageUrl());
  }

  // A new signal that follows `signal`, as a cloned request gets its own
  // signal that still aborts with the original controller.
  function cloneSignal(
    signal: AbortSignalLike | null | undefined,
  ): AbortSignalLike | null | undefined {
    if (signal === null || signal === undefined) {
      return signal;
    }
    if (
      typeof globalThis.AbortSignal === 'function' &&
      typeof globalThis.AbortSignal.any === 'function'
    ) {
      try {
        return globalThis.AbortSignal.any([
          signal as unknown as AbortSignal,
        ]) as unknown as AbortSignalLike;
      } catch (error) {
        // A signal of another realm is not in this realm's table; the
        // listener below follows it across the boundary.
      }
    }
    var controller = new globalThis.AbortController();
    if (signal.aborted === true) {
      controller.abort(signal.reason);
    } else if (typeof signal.addEventListener === 'function') {
      signal.addEventListener(
        'abort',
        function () {
          controller.abort(signal.reason);
        },
        { once: true },
      );
    }
    return controller.signal as unknown as AbortSignalLike;
  }

  // The rejection of a stopped request: the reason of its signal when it has
  // one, else a `DOMException` named `AbortError`.
  function abortReason(
    signal: { aborted?: boolean; reason?: unknown } | null | undefined,
  ): unknown {
    if (signal !== null && signal !== undefined && signal.reason !== undefined) {
      return signal.reason;
    }
    return new globalThis.DOMException('signal is aborted without reason', 'AbortError');
  }

  // Parses a Range field value as "parse a single range header value" does
  // with whitespace allowed. Returns `[start, end]` where either part may be
  // null, or null when the value is not one byte range.
  function parseSingleRange(value: string): [number | null, number | null] | null {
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
  function blobFetch(record: RequestState, url: string): ResponseState | null {
    if (record.method !== 'GET' && record.method !== 'HEAD') {
      return null;
    }
    if (
      typeof globalThis.__zipObjectUrl !== 'function' ||
      typeof Blob !== 'function' ||
      typeof (Blob as unknown as { __bytes?: unknown }).__bytes !== 'function'
    ) {
      return null;
    }
    var blob = globalThis.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return null;
    }
    var bytes = (Blob as unknown as { __bytes: (b: unknown) => Uint8Array }).__bytes(blob);
    var type =
      typeof (blob as unknown as { type?: unknown }).type === 'string'
        ? (blob as unknown as { type: string }).type
        : '';
    var rangeValue = combinedValue(record.state.list, 'range');
    var status = 200;
    var statusText = 'OK';
    var body = bytes;
    var headers: [string, string][] = [
      ['content-type', type],
      ['content-length', String(bytes.length)],
    ];
    if (rangeValue !== null) {
      var range = parseSingleRange(rangeValue);
      if (range === null) {
        return null;
      }
      var fullLength = bytes.length;
      var start = range[0]!;
      var end = range[1]!;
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
        ['content-range', 'bytes ' + start + '-' + end + '/' + fullLength],
      ];
    }
    return {
      status: status,
      statusText: statusText,
      type: 'basic',
      url: url,
      redirected: false,
      nullBody: record.method === 'HEAD',
      signal: record.signal,
      state: { list: headers, guard: 'immutable' },
      bodyUsed: false,
      buffer: record.method === 'HEAD' ? null : body,
      stream: null,
    };
  }

  function fetch(input: unknown, init?: RequestInitLike | null): Promise<ResponseLike> {
    return fetchInternal(input, init, false, false, 'connect-src', undefined, false, 'fetch');
  }

  // Runs fetch. An internal caller with `readable` true reads the body of a
  // `no-cors` response to another origin, as a classic script or an image
  // load does before the page sees anything.
  function cspDocument(): unknown {
    if (typeof document !== 'undefined' && document !== null) return document;
    if (globalThis.__zipCSPWorkerDocument) return globalThis.__zipCSPWorkerDocument;
    return null;
  }

  function fetchInternal(
    input: unknown,
    init: RequestInitLike | null | undefined,
    readable: boolean,
    exactReferrer: boolean,
    kind: string,
    extraCsp: unknown,
    exposeRedirect: boolean,
    destination: string,
  ): Promise<ResponseLike> {
    var cspDoc = cspDocument();
    var upgradeable =
      destination === 'audio' ||
      destination === 'audio-tag' ||
      destination === 'video' ||
      destination === 'video-tag' ||
      destination === 'track' ||
      destination === 'image' ||
      destination === 'img' ||
      destination === 'img-tag';
    if (
      kind === 'none' ||
      cspDoc === null ||
      typeof globalThis.__zipCSPAllowFetch !== 'function' ||
      typeof globalThis.__zipCSPHasPolicies !== 'function' ||
      (globalThis.__zipCSPHasPolicies(cspDoc) !== true && !upgradeable)
    ) {
      return fetchInternalCore(
        input,
        init,
        readable,
        exactReferrer,
        kind,
        extraCsp,
        exposeRedirect,
        destination,
      ) as Promise<ResponseLike>;
    }
    var request: RequestSnapshot;
    try {
      request = new (Request as unknown as new (
        input: unknown,
        init?: RequestInitLike | null,
      ) => RequestSnapshot)(input, init);
    } catch (error) {
      return Promise.reject(error);
    }
    var initialUrl = request.url;
    var record = REQUESTS.get(request)!;
    if (record.redirect !== 'follow' || (record.method !== 'GET' && record.method !== 'HEAD')) {
      return fetchInternalCore(
        request,
        undefined,
        readable,
        exactReferrer,
        kind,
        extraCsp,
        exposeRedirect,
        destination,
      ) as Promise<ResponseLike>;
    }
    var hops = 0;
    function step(current: RequestSnapshot): Promise<ResponseLike> {
      return (
        fetchInternalCore(
          current,
          { redirect: 'manual' },
          readable,
          exactReferrer,
          kind,
          extraCsp,
          true,
          destination,
        ) as Promise<ResponseLike>
      ).then(function (response: ResponseLike) {
        if (response.status >= 300 && response.status <= 399) {
          if (hops >= 20) throw new TypeError('Failed to fetch');
          var location = response.headers.get('location');
          if (!location) throw new TypeError('Failed to fetch');
          var next = new URL(location, response.url || current.url).href;
          var redirectExtra: FetchInitBag = {};
          if (extraCsp && typeof extraCsp === 'object') {
            for (var extraKey in extraCsp)
              redirectExtra[extraKey] = (extraCsp as Record<string, unknown>)[extraKey];
          }
          redirectExtra.blockedURI = initialUrl;
          if (globalThis.__zipCSPAllowFetch(cspDoc, kind, next, redirectExtra) === false) {
            throw new TypeError('Failed to fetch');
          }
          hops += 1;
          return step(
            new (Request as unknown as new (
              input: unknown,
              init?: RequestInitLike | null,
            ) => RequestSnapshot)(next, {
              method: current.method,
              headers: current.headers,
              credentials: current.credentials,
              mode: current.mode,
              referrer: current.referrer,
              referrerPolicy: current.referrerPolicy,
              cache: current.cache,
              keepalive: current.keepalive,
              signal: current.signal,
              redirect: 'follow',
            }),
          );
        }
        if (hops > 0) {
          var finalRecord = responseRecord(response);
          if (finalRecord !== null && finalRecord !== undefined) {
            finalRecord.redirected = true;
          }
        }
        return response;
      });
    }
    return step(request);
  }

  interface FetchResponseLike {
    status: number;
    ok: boolean;
    type: string;
    url: string;
    headers: { get(name: string): string | null };
  }

  interface RequestSnapshot {
    url: string;
    method: string;
    headers: HeadersLike;
    credentials: string;
    mode: string;
    referrer: string;
    referrerPolicy: string;
    cache: string;
    keepalive: boolean;
    signal: AbortSignalLike | undefined;
  }
  function fetchInternalCore(
    input: unknown,
    init: RequestInitLike | null | undefined,
    readable: boolean,
    exactReferrer: boolean,
    kind: string,
    extraCsp: unknown,
    exposeRedirect: boolean,
    destination: string,
  ): Promise<object> {
    return new Promise(function (
      resolve: (value: object) => void,
      reject: (reason?: unknown) => void,
    ) {
      var request: RequestSnapshot;
      try {
        request = new (Request as unknown as new (
          input: unknown,
          init?: RequestInitLike | null,
        ) => RequestSnapshot)(input, init);
      } catch (error) {
        reject(error);
        return;
      }
      var initialUrl = request.url;
      var record = REQUESTS.get(request)!;
      var signal = record.signal;
      if (signal !== null && signal !== undefined && signal.aborted === true) {
        var reason = abortReason(signal);
        if (
          record.stream !== null &&
          record.stream !== undefined &&
          typeof record.stream.cancel === 'function'
        ) {
          try {
            void record.stream.cancel(reason);
          } catch (error) {}
        }
        reject(reason);
        return;
      }
      var keepaliveBytes = 0;
      if (record.keepalive === true) {
        if (record.stream !== null && record.stream !== undefined) {
          reject(new TypeError('A keepalive request cannot have a stream body'));
          return;
        }
        keepaliveBytes =
          record.buffer === null || record.buffer === undefined ? 0 : record.buffer.length;
        var usedQuota = 0;
        PENDING.forEach(function (entry) {
          if (entry.keepaliveBytes > 0) {
            usedQuota += entry.keepaliveBytes;
          }
        });
        if (usedQuota + keepaliveBytes > KEEPALIVE_QUOTA) {
          reject(new TypeError('Keepalive quota exceeded'));
          return;
        }
      }
      var target = absoluteUrl(record.url);
      if (kind === undefined || kind === null) kind = 'connect-src';
      var cspDoc = cspDocument();
      if (typeof globalThis.__zipMixedContentURL === 'function') {
        var mixedUrl = globalThis.__zipMixedContentURL(target, destination || 'fetch', cspDoc) as
          | string
          | null;
        if (mixedUrl === null) {
          reject(new TypeError('Failed to fetch'));
          return;
        }
        if (mixedUrl !== target) {
          record.url = mixedUrl;
          target = mixedUrl;
        }
      }
      if (
        kind !== 'none' &&
        cspDoc !== null &&
        typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(cspDoc, kind, target, extraCsp) === false
      ) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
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
      // The browser adds `origin` for a method other than GET or HEAD to the
      // request it sends, although it does not show in the request headers.
      // The `accept` and `accept-language` defaults are added on the wire by
      // the transport for the same reason.
      var wire = record.state.list.slice();
      if (
        record.method !== 'GET' &&
        record.method !== 'HEAD' &&
        combinedValue(wire, 'origin') === null
      ) {
        var origin = originOf(pageUrl());
        if (origin !== null && origin !== 'null') {
          wire.push(['origin', origin]);
        }
      }
      var wireReferrer = record.referrer === '' ? defaultReferrer() : record.referrer;
      // A referrer from another origin is overridden by the origin of the
      // client, as the standard says. A CSS resource request names the
      // stylesheet that declared it and keeps that referrer.
      if (
        exactReferrer !== true &&
        record.referrer !== '' &&
        originOf(record.referrer) !== originOf(pageUrl())
      ) {
        wireReferrer = defaultReferrer();
      }
      var documentPolicy = '';
      if (
        typeof document !== 'undefined' &&
        typeof (document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy ===
          'string'
      ) {
        documentPolicy = (document as unknown as { __zipReferrerPolicy: string })
          .__zipReferrerPolicy;
      } else if (
        typeof (globalThis as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy ===
        'string'
      ) {
        documentPolicy = (globalThis as unknown as { __zipReferrerPolicy: string })
          .__zipReferrerPolicy;
      }
      var wirePolicy = record.referrerPolicy === '' ? documentPolicy : record.referrerPolicy;
      var id = globalThis.__zipFetchStart(
        record.method,
        record.url,
        flattenRequestHeaders(wire, record.state),
        body,
        record.redirect,
        wireReferrer,
        wirePolicy,
        record.cache,
        record.credentials,
        record.mode,
        false,
        true,
        pageOriginString(),
      );
      if (typeof id !== 'number' || id < 0) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      var pending: PendingEntry = {
        resolve: resolve,
        reject: reject,
        url: record.url,
        method: record.method,
        mode: record.mode,
        readable: readable,
        exposeRedirect: exposeRedirect === true,
        redirect: record.redirect,
        signal: signal,
        onAbort: null,
        head: false,
        record: null,
        controller: null,
        keepaliveBytes: keepaliveBytes,
        cspKind: kind,
        cspExtra: extraCsp,
        cspDocument: cspDocument(),
      };
      PENDING.set(id as number, pending);
      if (
        signal !== null &&
        signal !== undefined &&
        typeof signal.addEventListener === 'function'
      ) {
        pending.onAbort = function () {
          if (PENDING.get(id as number) !== pending) {
            return;
          }
          PENDING.delete(id as number);
          if (typeof globalThis.__zipFetchCancel === 'function') {
            globalThis.__zipFetchCancel(id as number);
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
  function startFetchHead(
    pending: PendingEntry,
    status: number,
    statusText: unknown,
    flatHeaders: unknown,
    url: unknown,
    redirected: unknown,
    urlList: unknown,
  ) {
    if (pending.head === true || (status >= 300 && status <= 399)) {
      return;
    }
    var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
    var pageHref = pageOriginHref();
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (pending.mode === 'same-origin' && !same) {
      return;
    }
    if (pending.readable !== true && pending.mode === 'no-cors' && (!same || crossed)) {
      return;
    }
    var responseType = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
    var nullBody =
      status === 101 ||
      status === 103 ||
      status === 204 ||
      status === 205 ||
      status === 304 ||
      pending.method === 'HEAD';
    var record: ResponseState = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: responseType,
      url: finalUrl,
      redirected: redirected === true,
      nullBody: nullBody,
      signal: pending.signal,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: null,
      stream: null,
    };
    if (!nullBody) {
      record.stream = new globalThis.ReadableStream({
        start: function (controller: FetchController) {
          pending.controller = controller;
        },
      }) as unknown as StreamLike;
    }
    pending.head = true;
    pending.record = record;
    pending.resolve(responseFor(record));
  }

  // The host calls this once for each finished request.
  globalThis.__zipNetSettle = function (
    id: number,
    ok: unknown,
    status: number,
    statusText: unknown,
    flatHeaders: unknown,
    bodyText: unknown,
    url: string,
    redirected: unknown,
    urlList: unknown,
  ) {
    // A frame that navigated away is no longer active: its requests are
    // cancelled without an event, as a browser does.
    if ((globalThis as unknown as { __zipFrameActive?: boolean }).__zipFrameActive === false) {
      return;
    }
    // `XMLHttpRequest` starts through the same bridge, so it takes its own
    // identifiers first.
    var xhr = globalThis.__zipXhrPending as unknown as
      | {
          get: (id: unknown) => ((...args: unknown[]) => void) | undefined;
          delete: (id: unknown) => unknown;
        }
      | null
      | undefined;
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
    if (
      pending.onAbort !== null &&
      pending.signal !== null &&
      pending.signal !== undefined &&
      typeof pending.signal.removeEventListener === 'function'
    ) {
      pending.signal.removeEventListener('abort', pending.onAbort);
    }
    if (pending.head === true) {
      if (ok === true) {
        var streamed = pending.record;
        if (streamed !== null && streamed !== undefined) {
          var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
          var pageHref = pageOriginHref();
          var finalOrigin = originOf(finalUrl);
          var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
          var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
          var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
          streamed.url = finalUrl;
          streamed.redirected = redirected === true;
          streamed.type = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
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
    if (
      redirected === true &&
      pending.cspKind !== undefined &&
      pending.cspKind !== null &&
      pending.cspKind !== 'none' &&
      pending.cspDocument !== null &&
      typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(
        pending.cspDocument,
        pending.cspKind,
        finalUrl,
        pending.cspExtra,
      ) === false
    ) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var pageHref = pageOriginHref();
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (status >= 300 && status <= 399 && pending.exposeRedirect === true) {
      pending.resolve(
        responseFor({
          status: status,
          statusText: typeof statusText === 'string' ? statusText : '',
          type: 'basic',
          url: finalUrl,
          redirected: redirected === true,
          nullBody: false,
          signal: pending.signal,
          state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
          bodyUsed: false,
          buffer: fromByteStringBody(typeof bodyText === 'string' ? bodyText : ''),
          stream: null,
        }),
      );
      return;
    }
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
        pending.resolve(
          responseFor({
            status: 0,
            statusText: '',
            type: 'opaqueredirect',
            url: finalUrl,
            redirected: false,
            signal: pending.signal,
            state: { list: [], guard: 'immutable' },
            bodyUsed: false,
            buffer: new Uint8Array(0),
            stream: null,
          }),
        );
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
    // header, no body. An internal readable caller gets the basic response.
    if (pending.readable !== true && pending.mode === 'no-cors' && (!same || crossed)) {
      pending.resolve(
        responseFor({
          status: 0,
          statusText: '',
          type: 'opaque',
          url: '',
          redirected: false,
          signal: pending.signal,
          state: { list: [], guard: 'immutable' },
          bodyUsed: false,
          buffer: new Uint8Array(0),
          stream: null,
        }),
      );
      return;
    }
    // A `cors` request to another origin, or one whose chain crossed another
    // origin, has the `cors` type; a same-origin one keeps `basic`.
    var responseType = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
    // A null-body status and the reply to HEAD have no body at all.
    var nullBody =
      status === 101 ||
      status === 103 ||
      status === 204 ||
      status === 205 ||
      status === 304 ||
      pending.method === 'HEAD';
    // The header list of a response is immutable: a script reads it.
    var record: ResponseState = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: responseType,
      url: finalUrl,
      redirected: redirected === true,
      nullBody: nullBody,
      signal: pending.signal,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: nullBody ? null : fromByteStringBody(typeof bodyText === 'string' ? bodyText : ''),
      stream: null,
    };
    pending.resolve(responseFor(record));
  } as unknown as (...args: unknown[]) => unknown;

  // The host calls this for each piece of a response that streams in.
  globalThis.__zipNetPart = function (
    id: number,
    kind: number,
    status: number,
    text: unknown,
    headers: unknown,
    url: string,
    redirected: unknown,
    urlList: unknown,
  ) {
    if ((globalThis as unknown as { __zipFrameActive?: boolean }).__zipFrameActive === false) {
      return;
    }
    var parts = globalThis.__zipXhrParts as unknown as
      | { get: (id: unknown) => ((...args: unknown[]) => void) | undefined }
      | null
      | undefined;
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
      if (
        pending.head !== true ||
        pending.controller === null ||
        pending.record === null ||
        pending.record === undefined ||
        pending.record.nullBody === true
      ) {
        return;
      }
      try {
        pending.controller.enqueue(fromByteStringBody(typeof headers === 'string' ? headers : ''));
      } catch (error) {
        // The page cancelled or errored the body stream: drop the rest.
      }
    }
  } as unknown as (...args: unknown[]) => unknown;

  interface FetchInitBag {
    [key: string]: unknown;
    redirect?: string;
    blockedURI?: unknown;
    __zipCSPElement?: unknown;
  }
  interface ResponseLike {
    status: number;
    statusText: string;
    ok: boolean;
    type: string;
    url: string;
    headers: HeadersLike;
  }
  interface NetResponseInfo {
    status: number;
    statusText: string;
    type: string;
    url?: string;
    redirected?: boolean;
    nullBody?: boolean;
    headers: [string, string][];
    body?: unknown;
  }
  interface NetRequestInfo {
    url: string;
    method?: string;
    mode?: string;
    keepalive?: boolean;
    redirect?: string;
    referrer?: string;
    referrerPolicy?: string;
    cache?: string;
    credentials?: string;
    integrity?: string;
    destination?: string;
    isReloadNavigation?: boolean;
    isHistoryNavigation?: boolean;
    nullBody?: boolean;
    headers: [string, string][];
  }
  interface FetchNodeLike {
    ownerDocument?: unknown;
  }
  interface FetchInputLike {
    url?: string;
  }
  (globalThis as unknown as { Headers: unknown }).Headers = Headers;
  (globalThis as unknown as { Request: unknown }).Request = Request;
  (globalThis as unknown as { Response: unknown }).Response = Response;
  (globalThis as unknown as { fetch: unknown }).fetch = fetch;
  globalThis.__zipFetchReadable = function (
    input: unknown,
    init: RequestInitLike | null | undefined,
  ) {
    return fetchInternal(input, init, true, false, 'none', undefined, false, 'fetch');
  } as unknown as (...args: unknown[]) => unknown;
  globalThis.__zipFetchImage = function (
    input: string | FetchInputLike | null | undefined,
    init: FetchInitBag | null | undefined,
    node: FetchNodeLike | null | undefined,
    stack: unknown,
  ) {
    var initial =
      typeof input === 'string'
        ? absoluteUrl(input)
        : input && typeof input.url === 'string'
          ? input.url
          : absoluteUrl(String(input));
    var options: FetchInitBag = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    var doc =
      node && node.ownerDocument
        ? node.ownerDocument
        : typeof document !== 'undefined'
          ? document
          : null;
    var started = Date.now();
    function step(current: string, hops: number): Promise<ResponseLike> {
      return fetchInternal(current, options, true, false, 'none', undefined, true, 'image').then(
        function (response: ResponseLike) {
          if (response.status >= 300 && response.status <= 399) {
            if (hops >= 20) throw new TypeError('Failed to fetch');
            var location = response.headers.get('location');
            if (!location) throw new TypeError('Failed to fetch');
            var next = new URL(location, response.url || current).href;
            if (doc && typeof globalThis.__zipCSPAllowFetch === 'function') {
              var extra = {
                element: node,
                stack: stack,
                blockedURI: initial,
                effective: 'img-src',
              };
              if (globalThis.__zipCSPAllowFetch(doc, 'img-src', next, extra) === false) {
                throw new TypeError('Failed to fetch');
              }
            }
            return step(next, hops + 1);
          }
          if (
            typeof globalThis.__zipReportResourceTiming === 'function' &&
            response &&
            (response.ok || response.type === 'opaque')
          ) {
            try {
              var entryName = current;
              if (typeof response.url === 'string' && response.url !== '') {
                entryName = response.url;
              }
              globalThis.__zipReportResourceTiming(entryName, 'img', Date.now() - started);
            } catch (error) {}
          }
          return response;
        },
      );
    }
    return step(initial, 0);
  } as unknown as (...args: unknown[]) => unknown;
  globalThis.__zipFetchScript = function (
    input: string | FetchInputLike | null | undefined,
    init: FetchInitBag | null | undefined,
    check: ((url: string) => unknown) | null | undefined,
  ) {
    var base =
      typeof input === 'string'
        ? input
        : input && typeof input.url === 'string'
          ? input.url
          : String(input);
    var options: FetchInitBag = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    function step(url: string, hops: number): Promise<ResponseLike> {
      return fetchInternal(url, options, true, false, 'none', undefined, true, 'script').then(
        function (response: ResponseLike) {
          if (response.status >= 300 && response.status <= 399) {
            if (hops >= 20) throw new TypeError('Failed to fetch');
            var location = response.headers.get('location');
            if (!location) throw new TypeError('Failed to fetch');
            var next = new URL(location, url).href;
            if (typeof check === 'function' && check(next) === false) {
              throw new TypeError('Failed to fetch');
            }
            return step(next, hops + 1);
          }
          return response;
        },
      );
    }
    return step(base, 0);
  } as unknown as (...args: unknown[]) => unknown;
  // Loads a style sheet or a resource that a style sheet names. The request
  // keeps the referrer of the style sheet and its policy.
  globalThis.__zipFetchCss = function (input: unknown, init: FetchInitBag | null | undefined) {
    var extra: { element?: unknown } = {};
    if (init && init.__zipCSPElement) extra.element = init.__zipCSPElement;
    return fetchInternal(input, init, true, true, 'style-src', extra, false, 'style');
  } as unknown as (...args: unknown[]) => unknown;
  globalThis.__zipFetchMedia = function (input: unknown, kind: unknown, mode: unknown) {
    var destination = kind === 'video' ? 'video' : 'audio';
    return fetchInternal(
      input,
      {
        method: 'GET',
        mode: mode === 'cors' ? 'cors' : 'no-cors',
        credentials: 'same-origin',
      },
      true,
      false,
      'media-src',
      { effective: 'media-src' },
      false,
      destination,
    );
  };
  globalThis.__zipSendBeacon = function (input: unknown) {
    if (input === undefined || input === null) return false;
    var target;
    try {
      target = new URL(String(input), pageUrl()).href;
    } catch (error) {
      return false;
    }
    var doc = cspDocument();
    if (typeof globalThis.__zipMixedContentURL === 'function') {
      var mixed = globalThis.__zipMixedContentURL(target, 'beacon', doc);
      if (mixed === null) return false;
      target = mixed;
    }
    if (
      doc !== null &&
      typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(doc, 'connect-src', target, {}) === false
    ) {
      return false;
    }
    try {
      fetchInternal(
        target,
        {
          method: 'POST',
          mode: 'no-cors',
          credentials: 'omit',
          keepalive: true,
        },
        true,
        false,
        'none',
        undefined,
        false,
        'beacon',
      ).catch(function () {});
    } catch (error) {
      return false;
    }
    return true;
  };
  (globalThis as unknown as { __zipFromByteStringBody: unknown }).__zipFromByteStringBody =
    fromByteStringBody;
  (globalThis as unknown as { __zipToByteStringBody: unknown }).__zipToByteStringBody =
    toByteStringBody;
  // The internal view of a Request and a Response that the Cache Storage
  // classes of `sw.js` read and rebuild without exposing the records.
  (globalThis as unknown as { __zipNetBridge: unknown }).__zipNetBridge = {
    requestInfo: function (request: object) {
      var record = REQUESTS.get(request);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list: [string, string][] = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index]![0], record.state.list[index]![1]]);
      }
      return {
        url: record.url,
        method: record.method,
        mode: record.mode,
        keepalive: record.keepalive === true,
        redirect: record.redirect,
        referrer: record.referrer,
        referrerPolicy: record.referrerPolicy,
        cache: record.cache,
        credentials: record.credentials,
        duplex: record.duplex || 'half',
        integrity: record.integrity || '',
        destination: record.destination || '',
        isReloadNavigation: record.isReloadNavigation === true,
        isHistoryNavigation: record.isHistoryNavigation === true,
        nullBody: record.nullBody === true,
        headers: list,
        signal: record.signal,
      };
    },
    responseInfo: function (response: object) {
      var record = RESPONSES.get(response);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list: [string, string][] = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index]![0], record.state.list[index]![1]]);
      }
      return {
        status: record.status,
        statusText: record.statusText,
        type: record.type,
        url: record.url,
        redirected: record.redirected === true,
        nullBody: record.nullBody === true,
        headers: list,
      };
    },
    responseBody: function (response: object) {
      return bodyBytes(bodyRecord(response as BodyOwner));
    },
    responseFrom: function (info: NetResponseInfo) {
      var list: [string, string][] = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index]![0], info.headers[index]![1]]);
      }
      var nullBody = info.nullBody === true;
      var record: ResponseState = {
        status: info.status,
        statusText: info.statusText,
        type: info.type,
        url: info.url || '',
        redirected: info.redirected === true,
        nullBody: nullBody,
        signal: undefined,
        state: { list: list, guard: 'immutable' },
        bodyUsed: false,
        buffer:
          nullBody || info.body === null || info.body === undefined
            ? null
            : fromByteStringBody(info.body as string),
        stream: null,
      };
      return responseFor(record);
    },
    requestFrom: function (info: NetRequestInfo) {
      var list: [string, string][] = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index]![0], info.headers[index]![1]]);
      }
      var record: RequestState = {
        url: info.url,
        method: info.method || 'GET',
        mode: info.mode || 'cors',
        keepalive: info.keepalive === true,
        redirect: info.redirect || 'follow',
        referrer: info.referrer || '',
        referrerPolicy: info.referrerPolicy || '',
        cache: info.cache || 'default',
        credentials: info.credentials || 'same-origin',
        duplex: 'half',
        integrity: info.integrity || '',
        destination: info.destination || '',
        isReloadNavigation: info.isReloadNavigation === true,
        isHistoryNavigation: info.isHistoryNavigation === true,
        signal: undefined,
        state: { list: list, guard: 'immutable' },
        bodyUsed: false,
        nullBody: info.nullBody !== false,
        buffer: null,
        stream: null,
      };
      var request = Object.create(Request.prototype);
      REQUESTS.set(request, record);
      attachBody(request, record);
      return request;
    },
    bytesToText: toByteStringBody,
    textToBytes: fromByteStringBody,
  };
  // The XHR body path serializes a FormData through the same function as a
  // fetch body, so both send the same bytes.
  globalThis.__zipSerializeFormData = function (form) {
    return toByteStringBody(serializeFormData(form as unknown as FormData));
  };
  (globalThis as unknown as { __zipFormBoundary: unknown }).__zipFormBoundary = FORM_BOUNDARY;
})();
