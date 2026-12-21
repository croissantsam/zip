(function () {
  'use strict';

  interface ZipXhrDocument { baseURI?: string; URL?: string; __zipReferrerPolicy?: unknown; __zipXhrImportNode?: boolean; permissionsPolicy?: unknown; }
  interface XhrMimeRecord {
    type: string;
    subtype: string;
    parameters: [string, string][];
  }
  interface XhrUpload {
    __listeners: Map<string, ((this: unknown, event: unknown) => void)[]>;
    addEventListener: (type: string, listener: (this: unknown, event: unknown) => void) => void;
    removeEventListener: (type: string, listener: (this: unknown, event: unknown) => void) => void;
    [key: string]: unknown;
  }
  interface XhrState {
    chunks_received: number;
    document: unknown;
    failed: boolean;
    generation: number;
    head_received: boolean;
    headers: [string, string][];
    headers_sent: [string, string][];
    id: number;
    method: string | null;
    override: XhrMimeRecord | null;
    readyState: number;
    responseUrl: string;
    send_time: number;
    sent: boolean;
    status: number;
    statusText: string;
    sync: boolean;
    text: string;
    timeout_timer: unknown;
    upload_bytes: number;
    upload_complete: boolean;
    upload_events: boolean;
    upload_listeners: boolean;
    listeners?: Map<string, unknown>;
    url: string | null;
    __responseType?: string;
    __upload?: XhrUpload;
  }
  type ZipXhrRequest = XMLHttpRequest & { __upload?: XhrUpload; __responseType?: string };
  type ZipXhrGlobals = {
    __zipXhrClasses?: boolean;
    __zipXhrPending?: Map<number, unknown> | null;
    __zipXhrParts?: Map<number, unknown> | null;
    __zipWorkerRealm?: boolean;
    __zipFormBoundary?: unknown;
  };
  if ((globalThis as unknown as ZipXhrGlobals).__zipXhrClasses === true) {
    return;
  }
  (globalThis as unknown as ZipXhrGlobals).__zipXhrClasses = true;

  // One table for the whole realm: `net` settles an identifier here first.
  if ((globalThis as unknown as ZipXhrGlobals).__zipXhrPending === undefined ||
      (globalThis as unknown as ZipXhrGlobals).__zipXhrPending === null) {
    (globalThis as unknown as ZipXhrGlobals).__zipXhrPending = new Map();
  }
  // The requests that asked for the pieces of a streaming response.
  if ((globalThis as unknown as ZipXhrGlobals).__zipXhrParts === undefined ||
      (globalThis as unknown as ZipXhrGlobals).__zipXhrParts === null) {
    (globalThis as unknown as ZipXhrGlobals).__zipXhrParts = new Map();
  }

  var STATE = new WeakMap<object, XhrState>();

  // The two attributes that refuse a value once a request is in flight, and
  // the one that a blocking request must not carry.
  var TIMEOUT = new WeakMap<object, number>();
  var CREDENTIALS = new WeakMap<object, boolean>();
  // The asynchronous requests whose events can still arrive, so
  // `window.stop()` can abort them.
  var ACTIVE = new Set<ZipXhrRequest>();

  function stateOf(request: object): XhrState {
    var state = STATE.get(request);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function domException(message: string, name: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, name);
    }
    var fallback = new Error(message);
    fallback.name = name;
    return fallback;
  }

  // The token rule of a header name, and the value rule of a header value.
  function validName(name: string): boolean {
    return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
  }

  // A header value keeps no leading or trailing HTTP whitespace. LF, CR and a
  // space are that whitespace, so a value that holds only one of them becomes
  // empty and is accepted; NUL always throws.
  function normalizeValue(value: string): string {
    return value.replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
  }

  function invalidValue(value: string): boolean {
    return value.indexOf('\u0000') !== -1 || value.indexOf('\r') !== -1 ||
           value.indexOf('\n') !== -1;
  }

  // A body crosses the bridge as UTF-8, so a lone surrogate becomes U+FFFD, as
  // a USVString conversion does. Without it the encoder of the bridge sees an
  // invalid sequence and the request reaches the server broken.
  function toUSVString(value: unknown): string {
    var text = String(value);
    var out = '';
    for (var index = 0; index < text.length; index += 1) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff) {
        var next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += text[index]! + text[index + 1]!;
          index += 1;
        } else {
          out += '\ufffd';
        }
        continue;
      }
      out += code >= 0xdc00 && code <= 0xdfff ? '\ufffd' : text[index]!;
    }
    return out;
  }

  // The UTF-8 bytes of a string, one code point per byte, because that is how a
  // body crosses the host bridge. `net` encodes the body of `fetch` the same
  // way, so both requests reach the server with the same bytes.
  function utf8Bytes(text: string): string {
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
      } else if (code < 0x800) {
        out += String.fromCharCode(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        out += String.fromCharCode(0xe0 | (code >> 12),
                                   0x80 | ((code >> 6) & 0x3f),
                                   0x80 | (code & 0x3f));
      } else {
        out += String.fromCharCode(0xf0 | (code >> 18),
                                   0x80 | ((code >> 12) & 0x3f),
                                   0x80 | ((code >> 6) & 0x3f),
                                   0x80 | (code & 0x3f));
      }
    }
    return out;
  }

  // The body of `send`, as the standard reads it: the bytes to write and the
  // content type they imply. `null` bytes mean "no body".
  function bodyInit(body: unknown, method: string): { text: string | null; contentType: string | null } {
    if (body === undefined || body === null || method === 'GET' || method === 'HEAD') {
      return { text: null, contentType: null };
    }
    // A buffer or a view of one is its bytes, and carries no content type of
    // its own, so the author header is the only one the request has.
    if (typeof globalThis.ArrayBuffer === 'function' &&
        (body instanceof globalThis.ArrayBuffer ||
         globalThis.ArrayBuffer.isView(body))) {
      var view = globalThis.ArrayBuffer.isView(body)
        ? new Uint8Array((body as ArrayBufferView).buffer, (body as ArrayBufferView).byteOffset, (body as ArrayBufferView).byteLength)
        : new Uint8Array(body as ArrayBufferLike);
      var bytes = '';
      for (var index = 0; index < view.length; index += 1) {
        bytes += String.fromCharCode(view[index]!);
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
    if (typeof body === 'object' && body !== null && (body as { nodeType?: number }).nodeType === 9 &&
        (body as { documentElement?: { outerHTML?: string } | null }).documentElement !== null &&
        (body as { documentElement?: { outerHTML?: string } | null }).documentElement !== undefined &&
        typeof (body as { documentElement?: { outerHTML?: string } | null }).documentElement!.outerHTML === 'string') {
      var markup = (body as { documentElement?: { outerHTML?: string } | null }).documentElement!.outerHTML!;
      var htmlDocument = (body as { contentType?: unknown }).contentType === undefined ||
        (body as { contentType?: unknown }).contentType === null ||
        String((body as { contentType?: unknown }).contentType).toLowerCase() === 'text/html';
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
        text: globalThis.__zipSerializeFormData(body) as string,
        contentType: 'multipart/form-data;boundary=' + (globalThis.__zipFormBoundary as unknown as string)
      };
    }
    // A Blob is its stored bytes. Its type is the content type it implies,
    // and a Blob with no type leaves the header out, as the standard says.
    if (typeof globalThis.Blob === 'function' &&
        body instanceof globalThis.Blob) {
      var stored = (globalThis.Blob as unknown as { __bytes: (body: unknown) => Uint8Array }).__bytes(body);
      var blobText = '';
      for (var offset = 0; offset < stored.length; offset += 1) {
        blobText += String.fromCharCode(stored[offset]!);
      }
      var blobType = (body as Blob).type;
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
