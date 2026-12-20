  interface FetchInitBag {
    [key: string]: unknown;
    redirect?: string;
    __zipCSPElement?: unknown;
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
  globalThis.fetch = fetch;
  globalThis.__zipFetchReadable = function (input, init) {
    return fetchInternal(input, init, true, false, 'none', undefined, false, 'fetch');
  };
  globalThis.__zipFetchImage = function (input: string | FetchInputLike | null | undefined, init: FetchInitBag | null | undefined, node: FetchNodeLike | null | undefined, stack: unknown) {
    var initial = typeof input === 'string' ? absoluteUrl(input)
      : (input && typeof input.url === 'string' ? input.url : absoluteUrl(String(input)));
    var options: Record<string, unknown> = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    var doc = node && node.ownerDocument ? node.ownerDocument
      : (typeof document !== 'undefined' ? document : null);
    var started = Date.now();
    function step(current, hops) {
      return fetchInternal(current, options, true, false, 'none', undefined, true, 'image')
        .then(function (response) {
          if (response.status >= 300 && response.status <= 399) {
            if (hops >= 20) throw new TypeError('Failed to fetch');
            var location = response.headers.get('location');
            if (!location) throw new TypeError('Failed to fetch');
            var next = new URL(location, response.url || current).href;
            if (doc && typeof globalThis.__zipCSPAllowFetch === 'function') {
              var extra = {element: node, stack: stack, blockedURI: initial,
                effective: 'img-src'};
              if (globalThis.__zipCSPAllowFetch(doc, 'img-src', next, extra) === false) {
                throw new TypeError('Failed to fetch');
              }
            }
            return step(next, hops + 1);
          }
          if (typeof globalThis.__zipReportResourceTiming === 'function' &&
              response && (response.ok || response.type === 'opaque')) {
            try {
              var entryName = current;
              if (typeof response.url === 'string' && response.url !== '') {
                entryName = response.url;
              }
              globalThis.__zipReportResourceTiming(entryName, 'img', Date.now() - started);
            } catch (error) {}
          }
          return response;
        });
    }
    return step(initial, 0);
  };
  globalThis.__zipFetchScript = function (input: string | FetchInputLike | null | undefined, init: FetchInitBag | null | undefined, check: ((url: string) => unknown) | null | undefined) {
    var base = typeof input === 'string' ? input
      : (input && typeof input.url === 'string' ? input.url : String(input));
    var options: Record<string, unknown> = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    function step(url, hops) {
      return fetchInternal(url, options, true, false, 'none', undefined, true, 'script')
        .then(function (response) {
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
        });
    }
    return step(base, 0);
  };
  // Loads a style sheet or a resource that a style sheet names. The request
  // keeps the referrer of the style sheet and its policy.
  globalThis.__zipFetchCss = function (input: unknown, init: FetchInitBag | null | undefined) {
    var extra: Record<string, unknown> = {};
    if (init && init.__zipCSPElement) extra.element = init.__zipCSPElement;
    return fetchInternal(input, init, true, true, 'style-src', extra, false, 'style');
  };
  globalThis.__zipFetchMedia = function (input: unknown, kind: unknown, mode: unknown) {
    var destination = kind === 'video' ? 'video' : 'audio';
    return fetchInternal(input, {
      method: 'GET',
      mode: mode === 'cors' ? 'cors' : 'no-cors',
      credentials: 'same-origin'
    }, true, false, 'media-src', {effective: 'media-src'}, false, destination);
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
    if (doc !== null && typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(doc, 'connect-src', target, {}) === false) {
      return false;
    }
    try {
      fetchInternal(target, {
        method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true
      }, true, false, 'none', undefined, false, 'beacon').catch(function () {});
    } catch (error) {
      return false;
    }
    return true;
  };
  globalThis.__zipFromByteStringBody = fromByteStringBody;
  globalThis.__zipToByteStringBody = toByteStringBody;
  // The internal view of a Request and a Response that the Cache Storage
  // classes of `sw.js` read and rebuild without exposing the records.
  (globalThis as unknown as { __zipNetBridge: unknown }).__zipNetBridge = {
    requestInfo: function (request) {
      var record = REQUESTS.get(request);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index][0], record.state.list[index][1]]);
      }
      return {
        url: record.url, method: record.method, mode: record.mode,
        keepalive: record.keepalive === true, redirect: record.redirect,
        referrer: record.referrer, referrerPolicy: record.referrerPolicy,
        cache: record.cache, credentials: record.credentials,
        duplex: record.duplex || 'half', integrity: record.integrity || '',
        destination: record.destination || '',
        isReloadNavigation: record.isReloadNavigation === true,
        isHistoryNavigation: record.isHistoryNavigation === true,
        nullBody: record.nullBody === true, headers: list,
        signal: record.signal
      };
    },
    responseInfo: function (response) {
      var record = RESPONSES.get(response);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index][0], record.state.list[index][1]]);
      }
      return {
        status: record.status, statusText: record.statusText,
        type: record.type, url: record.url,
        redirected: record.redirected === true,
        nullBody: record.nullBody === true, headers: list
      };
    },
    responseBody: function (response) {
      return bodyBytes(bodyRecord(response));
    },
    responseFrom: function (info) {
      var list = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index][0], info.headers[index][1]]);
      }
      var nullBody = info.nullBody === true;
      var record = {
        status: info.status, statusText: info.statusText, type: info.type,
        url: info.url || '', redirected: info.redirected === true,
        nullBody: nullBody, signal: undefined,
        state: { list: list, guard: 'immutable' }, bodyUsed: false,
        buffer: nullBody || info.body === null || info.body === undefined
          ? null : fromByteStringBody(info.body),
        stream: null
      };
      return responseFor(record);
    },
    requestFrom: function (info) {
      var list = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index][0], info.headers[index][1]]);
      }
      var record = {
        url: info.url, method: info.method || 'GET', mode: info.mode || 'cors',
        keepalive: info.keepalive === true, redirect: info.redirect || 'follow',
        referrer: info.referrer || '',
        referrerPolicy: info.referrerPolicy || '',
        cache: info.cache || 'default',
        credentials: info.credentials || 'same-origin',
        duplex: 'half', integrity: info.integrity || '',
        destination: info.destination || '',
        isReloadNavigation: info.isReloadNavigation === true,
        isHistoryNavigation: info.isHistoryNavigation === true,
        signal: undefined, state: { list: list, guard: 'immutable' },
        bodyUsed: false, nullBody: info.nullBody !== false,
        buffer: null, stream: null
      };
      var request = Object.create(Request.prototype);
      REQUESTS.set(request, record);
      attachBody(request, record);
      return request;
    },
    bytesToText: toByteStringBody,
    textToBytes: fromByteStringBody
  };
  // The XHR body path serializes a FormData through the same function as a
  // fetch body, so both send the same bytes.
  globalThis.__zipSerializeFormData = function (form) {
    return toByteStringBody(serializeFormData(form));
  };
  (globalThis as unknown as { __zipFormBoundary: unknown }).__zipFormBoundary = FORM_BOUNDARY;
})();
