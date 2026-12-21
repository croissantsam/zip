// The Cache Storage API of a page: caches, CacheStorage and Cache.
//
// Installed in every realm by `zip_js::sw::install`, after `net.js`. The store
// is one plain object shared by every realm of the page: `records` is an array
// of `{ name, entries }` in creation order, and each entry holds a snapshot of
// its request and response (headers, metadata and body as a byte string).

(function () {
  'use strict';

  interface SwBridgeInfo {
    url: string; method: string; mode: string; keepalive: boolean; redirect: string;
    referrer: string; referrerPolicy: string; cache: string; credentials: string;
    duplex: string; integrity: string; destination: string;
    isReloadNavigation: boolean; isHistoryNavigation: boolean; nullBody: boolean;
    headers: unknown[][]; signal: { aborted: boolean } | null | undefined;
    status: number; statusText: string; type: string; redirected: boolean;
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
    url: string; method: string; mode: string; keepalive: boolean; redirect: string;
    referrer: string; referrerPolicy: string; cache: string; credentials: string;
    duplex: string; integrity: string; destination: string;
    isReloadNavigation: boolean; isHistoryNavigation: boolean; nullBody: boolean;
    headers: unknown[][]; signal?: { aborted?: boolean; reason?: unknown } | null | undefined;
  }
  interface SwResponseInfo {
    status: number; statusText: string; type: string; url: string;
    redirected: boolean; nullBody: boolean; headers: unknown[][]; body?: unknown;
  }
  interface SwCacheRecord {
    name: string;
    entries: Array<{ request: SwRequestInfo; response: SwResponseInfo }>;
  }
  interface SwCacheStore {
    records: SwCacheRecord[];
  }

  if ((globalThis as unknown as { __zipCacheClasses: unknown }).__zipCacheClasses === true) {
    return;
  }
  (globalThis as unknown as { __zipCacheClasses: boolean }).__zipCacheClasses = true;

  var bridge = globalThis.__zipNetBridge as unknown as SwBridge;
  var store = globalThis.__zipCacheStore as unknown as SwCacheStore;
  if (bridge === undefined || store === undefined) {
    return;
  }
  if (!Array.isArray(store.records)) {
    store.records = [];
  }

  var CACHE_RECORDS = new WeakMap<object, SwCacheRecord>();

