  // ------------------------------------------------------------------ fetch --

  interface FetchController { close(): void; error(reason: unknown): void; enqueue(chunk: Uint8Array): void; }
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
      var shown = state.names !== undefined && state.names[name] !== undefined
        ? state.names[name]! : name;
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
  function cloneSignal(signal: AbortSignalLike | null | undefined): AbortSignalLike | null | undefined {
    if (signal === null || signal === undefined) {
      return signal;
    }
    if (typeof globalThis.AbortSignal === 'function' &&
        typeof globalThis.AbortSignal.any === 'function') {
      try {
        return globalThis.AbortSignal.any([signal as unknown as AbortSignal]) as unknown as AbortSignalLike;
      } catch (error) {
        // A signal of another realm is not in this realm's table; the
        // listener below follows it across the boundary.
      }
    }
    var controller = new globalThis.AbortController();
    if (signal.aborted === true) {
      controller.abort(signal.reason);
    } else if (typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', function () {
        controller.abort(signal.reason);
      }, { once: true });
    }
    return controller.signal as unknown as AbortSignalLike;
  }

  // The rejection of a stopped request: the reason of its signal when it has
  // one, else a `DOMException` named `AbortError`.
  function abortReason(signal: { aborted?: boolean; reason?: unknown } | null | undefined): unknown {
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
    if (typeof globalThis.__zipObjectUrl !== 'function' ||
        typeof Blob !== 'function' || typeof (Blob as unknown as { __bytes?: unknown }).__bytes !== 'function') {
      return null;
    }
    var blob = globalThis.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return null;
    }
    var bytes = (Blob as unknown as { __bytes: (b: unknown) => Uint8Array }).__bytes(blob);
    var type = typeof (blob as unknown as { type?: unknown }).type === 'string' ? (blob as unknown as { type: string }).type : '';
    var rangeValue = combinedValue(record.state.list, 'range');
    var status = 200;
    var statusText = 'OK';
    var body = bytes;
    var headers: [string, string][] = [
      ['content-type', type],
      ['content-length', String(bytes.length)]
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
      signal: record.signal,
      state: { list: headers, guard: 'immutable' },
      bodyUsed: false,
      buffer: record.method === 'HEAD' ? null : body,
      stream: null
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

  function fetchInternal(input: unknown, init: RequestInitLike | null | undefined, readable: boolean, exactReferrer: boolean, kind: string, extraCsp: unknown, exposeRedirect: boolean, destination: string): Promise<ResponseLike> {
    var cspDoc = cspDocument();
    var upgradeable = destination === 'audio' || destination === 'audio-tag' ||
      destination === 'video' || destination === 'video-tag' ||
      destination === 'track' || destination === 'image' ||
      destination === 'img' || destination === 'img-tag';
    if (kind === 'none' || cspDoc === null ||
        typeof globalThis.__zipCSPAllowFetch !== 'function' ||
        typeof globalThis.__zipCSPHasPolicies !== 'function' ||
        (globalThis.__zipCSPHasPolicies(cspDoc) !== true && !upgradeable)) {
      return fetchInternalCore(input, init, readable, exactReferrer, kind, extraCsp, exposeRedirect, destination) as Promise<ResponseLike>;
    }
    var request: RequestSnapshot;
    try {
      request = new (Request as unknown as new (input: unknown, init?: RequestInitLike | null) => RequestSnapshot)(input, init);
    } catch (error) {
      return Promise.reject(error);
    }
    var initialUrl = request.url;
    var record = REQUESTS.get(request)!;
    if (record.redirect !== 'follow' ||
        (record.method !== 'GET' && record.method !== 'HEAD')) {
      return fetchInternalCore(request, undefined, readable, exactReferrer, kind, extraCsp, exposeRedirect, destination) as Promise<ResponseLike>;
    }
    var hops = 0;
    function step(current: RequestSnapshot): Promise<ResponseLike> {
      return (fetchInternalCore(current, {redirect: 'manual'}, readable, exactReferrer, kind, extraCsp, true, destination) as Promise<ResponseLike>)
        .then(function (response: ResponseLike) {
          if (response.status >= 300 && response.status <= 399) {
            if (hops >= 20) throw new TypeError('Failed to fetch');
            var location = response.headers.get('location');
            if (!location) throw new TypeError('Failed to fetch');
            var next = new URL(location, response.url || current.url).href;
            var redirectExtra: FetchInitBag = {};
            if (extraCsp && typeof extraCsp === 'object') {
              for (var extraKey in extraCsp) redirectExtra[extraKey] = (extraCsp as Record<string, unknown>)[extraKey];
            }
            redirectExtra.blockedURI = initialUrl;
            if (globalThis.__zipCSPAllowFetch(cspDoc, kind, next, redirectExtra) === false) {
              throw new TypeError('Failed to fetch');
            }
            hops += 1;
            return step(new (Request as unknown as new (input: unknown, init?: RequestInitLike | null) => RequestSnapshot)(next, {
              method: current.method,
              headers: current.headers,
              credentials: current.credentials,
              mode: current.mode,
              referrer: current.referrer,
              referrerPolicy: current.referrerPolicy,
              cache: current.cache,
              keepalive: current.keepalive,
              signal: current.signal,
              redirect: 'follow'
            }));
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
  function fetchInternalCore(input: unknown, init: RequestInitLike | null | undefined, readable: boolean, exactReferrer: boolean, kind: string, extraCsp: unknown, exposeRedirect: boolean, destination: string): Promise<object> {
    return new Promise(function (resolve: (value: object) => void, reject: (reason?: unknown) => void) {
      var request: RequestSnapshot;
      try {
        request = new (Request as unknown as new (input: unknown, init?: RequestInitLike | null) => RequestSnapshot)(input, init);
      } catch (error) {
        reject(error);
        return;
      }
      var initialUrl = request.url;
      var record = REQUESTS.get(request)!;
      var signal = record.signal;
      if (signal !== null && signal !== undefined && signal.aborted === true) {
        var reason = abortReason(signal);
        if (record.stream !== null && record.stream !== undefined &&
            typeof record.stream.cancel === 'function') {
          try {
            record.stream.cancel(reason);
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
        keepaliveBytes = record.buffer === null || record.buffer === undefined
          ? 0 : record.buffer.length;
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
        var mixedUrl = globalThis.__zipMixedContentURL(target,
          destination || 'fetch', cspDoc) as string | null;
        if (mixedUrl === null) {
          reject(new TypeError('Failed to fetch'));
          return;
        }
        if (mixedUrl !== target) {
          record.url = mixedUrl;
          target = mixedUrl;
        }
      }
      if (kind !== 'none' && cspDoc !== null &&
          typeof globalThis.__zipCSPAllowFetch === 'function' &&
          globalThis.__zipCSPAllowFetch(cspDoc, kind, target,
            extraCsp) === false) {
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
      if (record.method !== 'GET' && record.method !== 'HEAD' &&
          combinedValue(wire, 'origin') === null) {
        var origin = originOf(pageUrl());
        if (origin !== null && origin !== 'null') {
          wire.push(['origin', origin]);
        }
      }
      var wireReferrer = record.referrer === '' ? defaultReferrer() : record.referrer;
      // A referrer from another origin is overridden by the origin of the
      // client, as the standard says. A CSS resource request names the
      // stylesheet that declared it and keeps that referrer.
      if (exactReferrer !== true && record.referrer !== '' &&
          originOf(record.referrer) !== originOf(pageUrl())) {
        wireReferrer = defaultReferrer();
      }
      var documentPolicy = '';
      if (typeof document !== 'undefined' &&
          typeof (document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy === 'string') {
        documentPolicy = (document as unknown as { __zipReferrerPolicy: string }).__zipReferrerPolicy;
      } else if (typeof (globalThis as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy === 'string') {
        documentPolicy = (globalThis as unknown as { __zipReferrerPolicy: string }).__zipReferrerPolicy;
      }
      var wirePolicy = record.referrerPolicy === ''
        ? documentPolicy : record.referrerPolicy;
      var id = globalThis.__zipFetchStart(record.method, record.url,
                                         flattenRequestHeaders(wire, record.state),
                                         body,
                                         record.redirect, wireReferrer,
                                         wirePolicy, record.cache,
                                         record.credentials, record.mode,
                                         false, true, pageOriginString());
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
        cspDocument: cspDocument()
      };
      PENDING.set(id as number, pending);
      if (signal !== null && signal !== undefined &&
          typeof signal.addEventListener === 'function') {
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
  function startFetchHead(pending: PendingEntry, status: number, statusText: unknown, flatHeaders: unknown, url: unknown,
                          redirected: unknown, urlList: unknown) {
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
    var responseType = pending.mode === 'cors' && (!same || crossed)
      ? 'cors' : 'basic';
    var nullBody = status === 101 || status === 103 || status === 204 ||
                   status === 205 || status === 304 || pending.method === 'HEAD';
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
      stream: null
    };
    if (!nullBody) {
      record.stream = new globalThis.ReadableStream({
        start: function (controller: FetchController) {
          pending.controller = controller;
        }
      }) as unknown as StreamLike;
    }
    pending.head = true;
    pending.record = record;
    pending.resolve(responseFor(record));
  }

  // The host calls this once for each finished request.
  globalThis.__zipNetSettle = function (id: number, ok: unknown, status: number, statusText: unknown, flatHeaders: unknown,
                                        bodyText: unknown, url: string, redirected: unknown, urlList: unknown) {
    // A frame that navigated away is no longer active: its requests are
    // cancelled without an event, as a browser does.
    if ((globalThis as unknown as { __zipFrameActive?: boolean }).__zipFrameActive === false) {
      return;
    }
    // `XMLHttpRequest` starts through the same bridge, so it takes its own
    // identifiers first.
    var xhr = globalThis.__zipXhrPending as unknown as { get: (id: unknown) => ((...args: unknown[]) => void) | undefined; delete: (id: unknown) => unknown } | null | undefined;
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
          var pageHref = pageOriginHref();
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
    if (redirected === true && pending.cspKind !== undefined &&
        pending.cspKind !== null && pending.cspKind !== 'none' &&
        pending.cspDocument !== null &&
        typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(pending.cspDocument, pending.cspKind,
          finalUrl, pending.cspExtra) === false) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var pageHref = pageOriginHref();
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (status >= 300 && status <= 399 && pending.exposeRedirect === true) {
      pending.resolve(responseFor({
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
        stream: null
      }));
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
        pending.resolve(responseFor({
          status: 0,
          statusText: '',
          type: 'opaqueredirect',
          url: finalUrl,
          redirected: false,
          signal: pending.signal,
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
    // header, no body. An internal readable caller gets the basic response.
    if (pending.readable !== true && pending.mode === 'no-cors' && (!same || crossed)) {
      pending.resolve(responseFor({
        status: 0,
        statusText: '',
        type: 'opaque',
        url: '',
        redirected: false,
        signal: pending.signal,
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
      stream: null
    };
    pending.resolve(responseFor(record));
  } as unknown as (...args: unknown[]) => unknown;

  // The host calls this for each piece of a response that streams in.
  globalThis.__zipNetPart = function (id: number, kind: number, status: number, text: unknown, headers: unknown, url: string,
                                        redirected: unknown, urlList: unknown) {
    if ((globalThis as unknown as { __zipFrameActive?: boolean }).__zipFrameActive === false) {
      return;
    }
    var parts = globalThis.__zipXhrParts as unknown as { get: (id: unknown) => ((...args: unknown[]) => void) | undefined } | null | undefined;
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
  } as unknown as (...args: unknown[]) => unknown;
