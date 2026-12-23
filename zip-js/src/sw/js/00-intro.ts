// The Cache Storage API of a page: caches, CacheStorage and Cache.
//
// Installed in every realm by `zip_js::sw::install`, after `net.js`. The store
// is one plain object shared by every realm of the page: `records` is an array
// of `{ name, entries }` in creation order, and each entry holds a snapshot of
// its request and response (headers, metadata and body as a byte string).

import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
(function () {
  'use strict';

  interface SwBridgeInfo {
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
    nullBody: boolean;
    headers: unknown[][];
    signal: { aborted: boolean } | null | undefined;
    status: number;
    statusText: string;
    type: string;
    redirected: boolean;
  }
  interface SwBridge {
    requestInfo(request: unknown): SwBridgeInfo;
    responseInfo(response: unknown): SwBridgeInfo;
    responseBody(response: unknown): Promise<unknown>;
    bytesToText(bytes: unknown): string;
    responseFrom(stored: unknown): Response;
    requestFrom(stored: unknown): Request;
  }
  interface SwRequestInfo {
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
    nullBody: boolean;
    headers: unknown[][];
    signal?: { aborted?: boolean; reason?: unknown } | null | undefined;
  }
  interface SwResponseInfo {
    status: number;
    statusText: string;
    type: string;
    url: string;
    redirected: boolean;
    nullBody: boolean;
    headers: unknown[][];
    body?: unknown;
  }
  interface SwCacheRecord {
    name: string;
    entries: Array<{ request: SwRequestInfo; response: SwResponseInfo }>;
  }
  interface SwCacheStore {
    records: SwCacheRecord[];
  }

  if ((zipHost as unknown as { __zipCacheClasses: unknown }).__zipCacheClasses === true) {
    return;
  }
  (zipHost as unknown as { __zipCacheClasses: boolean }).__zipCacheClasses = true;

  var bridge = zipHost.__zipNetBridge as unknown as SwBridge;
  var store = zipHost.__zipCacheStore as unknown as SwCacheStore;
  if (bridge === undefined || store === undefined) {
    return;
  }
  if (!Array.isArray(store.records)) {
    store.records = [];
  }

  var CACHE_RECORDS = new WeakMap<object, SwCacheRecord>();

  function isHttpUrl(url: unknown): boolean {
    return /^https?:\/\//i.test(String(url));
  }

  function stripFragment(url: unknown): string {
    var at = String(url).indexOf('#');
    return at === -1 ? String(url) : String(url).slice(0, at);
  }

  function stripQuery(url: unknown): string {
    var text = stripFragment(url);
    var at = text.indexOf('?');
    return at === -1 ? text : text.slice(0, at);
  }

  function headerListValue(list: unknown[][], name: string): string | null {
    var values: unknown[] = [];
    for (var index = 0; index < list.length; index++) {
      if (String(list[index]![0]).toLowerCase() === name) {
        values.push(list[index]![1]);
      }
    }
    return values.length === 0 ? null : values.join(', ');
  }

  function varyNames(list: unknown[][]): string[] {
    var vary = headerListValue(list, 'vary');
    if (vary === null) {
      return [];
    }
    var names: string[] = [];
    var parts = vary.split(',');
    for (var index = 0; index < parts.length; index++) {
      var name = parts[index]!.trim().toLowerCase();
      if (name !== '') {
        names.push(name);
      }
    }
    return names;
  }

  // Reports whether one stored entry matches a query request.
  function entryMatches(
    entry: { request: SwRequestInfo; response: SwResponseInfo },
    request: SwRequestInfo,
    options: { ignoreSearch?: boolean; ignoreMethod?: boolean; ignoreVary?: boolean },
  ): boolean {
    if (options.ignoreMethod !== true && entry.request.method !== request.method) {
      return false;
    }
    var left = stripFragment(entry.request.url);
    var right = stripFragment(request.url);
    if (options.ignoreSearch === true) {
      left = stripQuery(left);
      right = stripQuery(right);
    }
    if (left !== right) {
      return false;
    }
    if (options.ignoreVary !== true && entry.response.type !== 'opaque') {
      var names = varyNames(entry.response.headers);
      for (var index = 0; index < names.length; index++) {
        var name = names[index]!;
        if (name === '*') {
          return false;
        }
        var stored = headerListValue(entry.request.headers, name);
        var query = headerListValue(request.headers, name);
        if (stored !== query) {
          return false;
        }
      }
    }
    return true;
  }

  function entryRequestInfo(request: unknown): SwRequestInfo {
    var info = bridge.requestInfo(request);
    return {
      url: info.url,
      method: info.method,
      mode: info.mode,
      keepalive: info.keepalive === true,
      redirect: info.redirect,
      referrer: info.referrer,
      referrerPolicy: info.referrerPolicy,
      cache: info.cache,
      credentials: info.credentials,
      duplex: info.duplex,
      integrity: info.integrity,
      destination: info.destination,
      isReloadNavigation: info.isReloadNavigation === true,
      isHistoryNavigation: info.isHistoryNavigation === true,
      nullBody: info.nullBody === true,
      headers: info.headers.map(function (pair: unknown[]): unknown[] {
        return [pair[0], pair[1]];
      }),
    };
  }

  function entryResponseInfo(response: unknown, body: unknown): SwResponseInfo {
    var info = bridge.responseInfo(response);
    var headers: unknown[][] = [];
    for (var index = 0; index < info.headers.length; index++) {
      var name = String(info.headers[index]![0]).toLowerCase();
      if (name === 'set-cookie' || name === 'set-cookie2') {
        continue;
      }
      headers.push([info.headers[index]![0], info.headers[index]![1]]);
    }
    return {
      status: info.status,
      statusText: info.statusText,
      type: info.type,
      url: info.url,
      redirected: info.redirected === true,
      nullBody: info.nullBody === true,
      headers: headers,
      body: body,
    };
  }

  function toRequest(input: unknown): Request {
    if (input instanceof Request) {
      return input;
    }
    return new Request(String(input));
  }

  interface SwSignalLike {
    aborted?: boolean;
    reason?: unknown;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  }

  function requireRequest(input: unknown): Request | null {
    if (input === undefined) {
      return null;
    }
    return toRequest(input);
  }

  function queryOptions(options: unknown): {
    ignoreSearch?: boolean;
    ignoreMethod?: boolean;
    ignoreVary?: boolean;
  } {
    if (options === undefined || options === null) {
      return {};
    }
    return {
      ignoreSearch: (options as { ignoreSearch?: unknown }).ignoreSearch === true,
      ignoreMethod: (options as { ignoreMethod?: unknown }).ignoreMethod === true,
      ignoreVary: (options as { ignoreVary?: unknown }).ignoreVary === true,
    };
  }

  function abortReason(signal: SwSignalLike | null | undefined): unknown {
    if (
      signal !== undefined &&
      signal !== null &&
      signal.reason !== undefined &&
      signal.reason !== null
    ) {
      return signal.reason;
    }
    return new globalThis.DOMException('The operation was aborted.', 'AbortError');
  }

  function guardAbort(
    signal: SwSignalLike | null | undefined,
    work: () => unknown,
  ): Promise<unknown> {
    return new Promise(function (resolve, reject) {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        reject(abortReason(signal));
        return;
      }
      var done = false;
      function onAbort(): void {
        if (done) return;
        done = true;
        reject(abortReason(signal));
      }
      if (
        signal !== undefined &&
        signal !== null &&
        typeof signal.addEventListener === 'function'
      ) {
        signal.addEventListener('abort', onAbort);
      }
      function cleanup(): void {
        if (
          signal !== undefined &&
          signal !== null &&
          typeof signal.removeEventListener === 'function'
        ) {
          signal.removeEventListener('abort', onAbort);
        }
      }
      Promise.resolve()
        .then(work)
        .then(
          function (value) {
            if (done) return;
            done = true;
            cleanup();
            resolve(value);
          },
          function (error) {
            if (done) return;
            done = true;
            cleanup();
            reject(error);
          },
        );
    });
  }

  // Reads the response body into a byte string for the store. A null body is
  // not consumed and stays unused.
  function storedResponse(
    response: unknown,
    info: { nullBody?: boolean },
  ): Promise<SwResponseInfo> {
    if (info.nullBody) {
      return Promise.resolve(entryResponseInfo(response, null));
    }
    return bridge.responseBody(response).then(function (bytes: unknown) {
      return entryResponseInfo(response, bridge.bytesToText(bytes));
    });
  }

  function validateResponse(response: unknown, requestSignal?: unknown): TypeError | null {
    if (!(response instanceof Response)) {
      return new TypeError('Cache.put requires a Response');
    }
    var info = bridge.responseInfo(response);
    if (info.status === 206) {
      return new TypeError('Cache.put refuses a partial response');
    }
    if (info.type !== 'opaque') {
      var names = varyNames(info.headers);
      for (var index = 0; index < names.length; index++) {
        if (names[index]! === '*') {
          return new TypeError('Cache.put refuses a response with Vary: *');
        }
      }
    }
    return null;
  }

  function entryBytes(entry: { request: SwRequestInfo; response: SwResponseInfo }): number {
    var size = String(entry.request.url).length + 128;
    var body = entry.response.body;
    if (typeof body === 'string') {
      size += body.length;
    } else if (body !== null && body !== undefined && typeof (body as { length?: unknown }).length === 'number') {
      size += (body as { length: number }).length;
    }
    for (var index = 0; index < entry.response.headers.length; index++) {
      size += String(entry.response.headers[index]![0]).length + String(entry.response.headers[index]![1]).length;
    }
    return size;
  }

  function usageAdd(delta: number): void {
    if (delta === 0) return;
    try {
      var state = windowState(globalThis) as Record<string, unknown>;
      var add = state['storageUsageAdd'];
      if (typeof add === 'function') {
        (add as (kind: string, delta: number) => void)('caches', delta);
      }
    } catch (error) {}
  }

  function addEntry(
    record: SwCacheRecord,
    requestInfo: SwRequestInfo,
    responseInfo: SwResponseInfo,
  ): void {
    var entry = { request: requestInfo, response: responseInfo };
    var kept: Array<{ request: SwRequestInfo; response: SwResponseInfo }> = [];
    var removedBytes = 0;
    for (var index = 0; index < record.entries.length; index++) {
      if (!entryMatches(record.entries[index]!, requestInfo, {})) {
        kept.push(record.entries[index]!);
      } else {
        removedBytes += entryBytes(record.entries[index]!);
      }
    }
    kept.push(entry);
    record.entries = kept;
    usageAdd(entryBytes(entry) - removedBytes);
  }

  function putInto(
    record: SwCacheRecord,
    input: unknown,
    responseInput: unknown,
  ): Promise<unknown> {
    if (input === undefined || responseInput === undefined) {
      return Promise.reject(new TypeError('Cache.put requires a request and a response'));
    }
    var request: Request;
    try {
      request = toRequest(input);
    } catch (error) {
      return Promise.reject(error);
    }
    if (!(responseInput instanceof Response)) {
      return Promise.reject(new TypeError('Cache.put requires a Response'));
    }
    var requestInfo: SwRequestInfo;
    try {
      requestInfo = entryRequestInfo(request);
    } catch (error) {
      return Promise.reject(error);
    }
    if (requestInfo.method !== 'GET') {
      return Promise.reject(new TypeError('Cache.put requires a GET request'));
    }
    if (!isHttpUrl(requestInfo.url)) {
      return Promise.reject(new TypeError('Cache.put requires an HTTP(S) URL'));
    }
    var invalid = validateResponse(responseInput);
    if (invalid !== null) {
      return Promise.reject(invalid);
    }
    return guardAbort(requestInfo.signal, function () {
      return storedResponse(responseInput, bridge.responseInfo(responseInput));
    }).then(function (responseInfo: unknown) {
      if (
        requestInfo.signal !== undefined &&
        requestInfo.signal !== null &&
        requestInfo.signal.aborted === true
      ) {
        throw abortReason(requestInfo.signal);
      }
      addEntry(record, requestInfo, responseInfo as SwResponseInfo);
    });
  }

  function checkAddResponse(response: unknown): void {
    if (!(response instanceof Response)) {
      throw new TypeError('Cache.add failed to fetch the response');
    }
    var status = response.status;
    if (status < 200 || status > 299 || status === 206) {
      throw new TypeError('Cache.add expects a 2xx response that is not 206');
    }
  }

  function fetchForAdd(request: Request): Promise<Response> {
    return guardAbort(bridge.requestInfo(request).signal, function () {
      return globalThis.fetch(request);
    }).then(function (response: unknown) {
      checkAddResponse(response);
      return response as Response;
    });
  }

  function discardResponses(responses: Response[]): void {
    for (var index = 0; index < responses.length; index++) {
      try {
        if (
          responses[index]!.body !== null &&
          typeof responses[index]!.body!.cancel === 'function'
        ) {
          responses[index]!.body!.cancel().catch(function () {});
        }
      } catch (error) {}
    }
  }

  function addAllInto(record: SwCacheRecord, input: unknown): Promise<unknown> {
    if (input === undefined) {
      return Promise.reject(new TypeError('Cache.addAll requires a sequence of requests'));
    }
    var items: unknown[];
    try {
      if (typeof (input as Record<symbol, unknown>)[Symbol.iterator] !== 'function') {
        throw new TypeError('Cache.addAll requires a sequence of requests');
      }
      items = Array.from(input as Iterable<unknown>);
    } catch (error) {
      return Promise.reject(error);
    }
    var requests: Request[] = [];
    for (var index = 0; index < items.length; index++) {
      var request: Request;
      var requestInfo: SwBridgeInfo;
      try {
        request = toRequest(items[index]);
        requestInfo = bridge.requestInfo(request);
      } catch (error) {
        return Promise.reject(error);
      }
      if (requestInfo.method !== 'GET') {
        return Promise.reject(new TypeError('Cache.addAll requires GET requests'));
      }
      if (!isHttpUrl(requestInfo.url)) {
        return Promise.reject(new TypeError('Cache.addAll requires HTTP(S) URLs'));
      }
      requests.push(request);
    }
    var responses: Response[] = [];
    var pending: Array<{ request: SwRequestInfo; response: SwResponseInfo }> = [];
    var chain: Promise<unknown> = Promise.resolve();
    for (var fetchIndex = 0; fetchIndex < requests.length; fetchIndex++) {
      (function (request: Request) {
        chain = chain
          .then(function () {
            return fetchForAdd(request);
          })
          .then(function (response: Response) {
            responses.push(response);
          });
      })(requests[fetchIndex]!);
    }
    return chain
      .then(function () {
        var bodyChain: Promise<unknown> = Promise.resolve();
        for (var index = 0; index < requests.length; index++) {
          (function (position: number) {
            bodyChain = bodyChain.then(function () {
              var response = responses[position]!;
              var requestInfo = entryRequestInfo(requests[position]!);
              return storedResponse(response, bridge.responseInfo(response)).then(function (
                responseInfo: SwResponseInfo,
              ) {
                pending.push({ request: requestInfo, response: responseInfo });
              });
            });
          })(index);
        }
        return bodyChain;
      })
      .then(function () {
        var accumulated = record.entries.slice();
        for (var index = 0; index < pending.length; index++) {
          for (var other = 0; other < accumulated.length; other++) {
            if (entryMatches(accumulated[other]!, pending[index]!.request, {})) {
              throw new globalThis.DOMException(
                'Cache.addAll has duplicate entries',
                'InvalidStateError',
              );
            }
          }
          accumulated.push(pending[index]!);
        }
        for (var storeIndex = 0; storeIndex < pending.length; storeIndex++) {
          record.entries.push(pending[storeIndex]!);
        }
      })
      .catch(function (error) {
        discardResponses(responses);
        throw error;
      });
  }

  // An opaque-origin document (a sandboxed frame without allow-same-origin)
  // cannot reach the Cache Storage API.
  function denied(): Error | null {
    if (windowState(globalThis)['opaqueOrigin'] === true) {
      return new globalThis.DOMException(
        'Cache Storage is not available in an opaque origin',
        'SecurityError',
      );
    }
    return null;
  }

  function createCache(record: SwCacheRecord): object {
    var cache = Object.create(Cache.prototype);
    CACHE_RECORDS.set(cache, record);
    return cache as object;
  }

  function Cache() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Cache.prototype, Symbol.toStringTag, {
    value: 'Cache',
    configurable: true,
  });

  function defineMethod(
    prototype: object,
    name: string,
    method: (...args: unknown[]) => unknown,
    length?: number,
  ): void {
    if (method.name !== name) {
      Object.defineProperty(method, 'name', { value: name, configurable: true });
    }
    if (length !== undefined && method.length !== length) {
      Object.defineProperty(method, 'length', { value: length, configurable: true });
    }
    Object.defineProperty(prototype, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  defineMethod(
    Cache.prototype,
    'match',
    function match(this: unknown, request: unknown, options: unknown) {
      var record = CACHE_RECORDS.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        return Promise.reject(new TypeError('Cache.match requires a request'));
      }
      var query;
      try {
        query = entryRequestInfo(toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve(undefined);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve(undefined);
      }
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          return Promise.resolve(bridge.responseFrom(record.entries[index]!.response));
        }
      }
      return Promise.resolve(undefined);
    },
    1,
  );

  defineMethod(
    Cache.prototype,
    'matchAll',
    function matchAll(this: unknown, request: unknown, options: unknown) {
      var record = CACHE_RECORDS.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        var all: unknown[] = [];
        for (var index = 0; index < record.entries.length; index++) {
          all.push(bridge.responseFrom(record.entries[index]!.response));
        }
        return Promise.resolve(all);
      }
      var query;
      try {
        query = entryRequestInfo(toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve([]);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve([]);
      }
      var results: unknown[] = [];
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          results.push(bridge.responseFrom(record.entries[index]!.response));
        }
      }
      return Promise.resolve(results);
    },
    0,
  );

  defineMethod(Cache.prototype, 'add', function add(this: unknown, request: unknown) {
    var found = CACHE_RECORDS.get(this as object);
    if (found === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var record = found;
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (request === undefined) {
      return Promise.reject(new TypeError('Cache.add requires a request'));
    }
    var parsed: Request;
    var info: SwBridgeInfo;
    try {
      parsed = toRequest(request);
      info = bridge.requestInfo(parsed);
    } catch (error) {
      return Promise.reject(error);
    }
    if (info.method !== 'GET') {
      return Promise.reject(new TypeError('Cache.add requires a GET request'));
    }
    if (!isHttpUrl(info.url)) {
      return Promise.reject(new TypeError('Cache.add requires an HTTP(S) URL'));
    }
    return fetchForAdd(parsed).then(function (response: Response) {
      return putInto(record, parsed, response);
    });
  });

  defineMethod(Cache.prototype, 'addAll', function addAll(this: unknown, requests: unknown) {
    var record = CACHE_RECORDS.get(this as object);
    if (record === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    return addAllInto(record, requests);
  });

  defineMethod(
    Cache.prototype,
    'put',
    function put(this: unknown, request: unknown, response: unknown) {
      var record = CACHE_RECORDS.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      return putInto(record, request, response);
    },
  );

  defineMethod(
    Cache.prototype,
    'delete',
    function deleteEntry(this: unknown, request: unknown, options: unknown) {
      var record = CACHE_RECORDS.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        return Promise.reject(new TypeError('Cache.delete requires a request'));
      }
      var query;
      try {
        query = entryRequestInfo(toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve(false);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve(false);
      }
      var kept: Array<{ request: SwRequestInfo; response: SwResponseInfo }> = [];
      var removed = false;
      var removedBytes = 0;
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          removed = true;
          removedBytes += entryBytes(record.entries[index]!);
        } else {
          kept.push(record.entries[index]!);
        }
      }
      if (removed) {
        record.entries = kept;
        usageAdd(-removedBytes);
      }
      return Promise.resolve(removed);
    },
    1,
  );

  defineMethod(
    Cache.prototype,
    'keys',
    function keys(this: unknown, request: unknown, options: unknown) {
      var record = CACHE_RECORDS.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        var all: unknown[] = [];
        for (var index = 0; index < record.entries.length; index++) {
          all.push(bridge.requestFrom(record.entries[index]!.request));
        }
        return Promise.resolve(all);
      }
      var query;
      try {
        query = entryRequestInfo(toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve([]);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve([]);
      }
      var results: unknown[] = [];
      for (var position = 0; position < record.entries.length; position++) {
        if (entryMatches(record.entries[position]!, query, settings)) {
          results.push(bridge.requestFrom(record.entries[position]!.request));
        }
      }
      return Promise.resolve(results);
    },
    0,
  );

  Object.defineProperty(Cache, 'prototype', { writable: false });
  (globalThis as unknown as { Cache: unknown }).Cache = Cache;

  function findRecord(name: unknown): SwCacheRecord | null {
    for (var index = 0; index < store.records.length; index++) {
      if (store.records[index]!.name === name) {
        return store.records[index]!;
      }
    }
    return null;
  }

  function CacheStorage() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CacheStorage.prototype, Symbol.toStringTag, {
    value: 'CacheStorage',
    configurable: true,
  });

  defineMethod(CacheStorage.prototype, 'open', function open(this: unknown, name: unknown) {
    if (this !== storage) return Promise.reject(new TypeError('Illegal invocation'));
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (name === undefined) {
      return Promise.reject(new TypeError('CacheStorage.open requires a name'));
    }
    var key = String(name);
    var record = findRecord(key);
    if (record === null) {
      record = { name: key, entries: [] };
      store.records.push(record);
    }
    return Promise.resolve(createCache(record));
  });

  defineMethod(CacheStorage.prototype, 'has', function has(this: unknown, name: unknown) {
    if (this !== storage) return Promise.reject(new TypeError('Illegal invocation'));
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (name === undefined) {
      return Promise.reject(new TypeError('CacheStorage.has requires a name'));
    }
    return Promise.resolve(findRecord(String(name)) !== null);
  });

  defineMethod(CacheStorage.prototype, 'delete', function remove(this: unknown, name: unknown) {
    if (this !== storage) return Promise.reject(new TypeError('Illegal invocation'));
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (name === undefined) {
      return Promise.reject(new TypeError('CacheStorage.delete requires a name'));
    }
    var key = String(name);
    for (var index = 0; index < store.records.length; index++) {
      if (store.records[index]!.name === key) {
        var removedBytes = 0;
        var removedEntries = store.records[index]!.entries;
        for (var entryIndex = 0; entryIndex < removedEntries.length; entryIndex++) {
          removedBytes += entryBytes(removedEntries[entryIndex]!);
        }
        store.records.splice(index, 1);
        usageAdd(-removedBytes);
        return Promise.resolve(true);
      }
    }
    return Promise.resolve(false);
  });

  defineMethod(CacheStorage.prototype, 'keys', function keys(this: unknown) {
    if (this !== storage) return Promise.reject(new TypeError('Illegal invocation'));
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    var names: string[] = [];
    for (var index = 0; index < store.records.length; index++) {
      names.push(store.records[index]!.name);
    }
    return Promise.resolve(names);
  });

  defineMethod(
    CacheStorage.prototype,
    'match',
    function match(this: unknown, request: unknown, options: unknown) {
      if (this !== storage) return Promise.reject(new TypeError('Illegal invocation'));
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        return Promise.reject(new TypeError('CacheStorage.match requires a request'));
      }
      var query;
      try {
        query = entryRequestInfo(toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve(undefined);
      }
      if (!isHttpUrl(query.url)) {
        return Promise.resolve(undefined);
      }
      var settings = queryOptions(options);
      var cacheName =
        options !== undefined &&
        options !== null &&
        (options as { cacheName?: unknown }).cacheName !== undefined
          ? String((options as { cacheName?: unknown }).cacheName)
          : null;
      for (var cacheIndex = 0; cacheIndex < store.records.length; cacheIndex++) {
        if (cacheName !== null && store.records[cacheIndex]!.name !== cacheName) {
          continue;
        }
        var entries = store.records[cacheIndex]!.entries;
        for (var entryIndex = 0; entryIndex < entries.length; entryIndex++) {
          if (entryMatches(entries[entryIndex]!, query, settings)) {
            return Promise.resolve(bridge.responseFrom(entries[entryIndex]!.response));
          }
        }
      }
      return Promise.resolve(undefined);
    },
    1,
  );

  Object.defineProperty(CacheStorage, 'prototype', { writable: false });
  (globalThis as unknown as { CacheStorage: unknown }).CacheStorage = CacheStorage;

  var storage = Object.create(CacheStorage.prototype);
  Object.defineProperty(globalThis, 'caches', {
    get: Object.defineProperty(
      function (this: unknown) {
        if (this !== undefined && this !== null && this !== globalThis) {
          throw new TypeError('Illegal invocation');
        }
        return storage;
      },
      'name',
      { value: 'get caches', configurable: true },
    ),
    enumerable: true,
    configurable: true,
  });
})();
