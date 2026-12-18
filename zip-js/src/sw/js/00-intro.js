// The Cache Storage API of a page: caches, CacheStorage and Cache.
//
// Installed in every realm by `zip_js::sw::install`, after `net.js`. The store
// is one plain object shared by every realm of the page: `records` is an array
// of `{ name, entries }` in creation order, and each entry holds a snapshot of
// its request and response (headers, metadata and body as a byte string).
(function () {
  'use strict';

  if (globalThis.__zipCacheClasses === true) {
    return;
  }
  globalThis.__zipCacheClasses = true;

  var bridge = globalThis.__zipNetBridge;
  var store = globalThis.__zipCacheStore;
  if (bridge === undefined || store === undefined) {
    return;
  }
  if (!Array.isArray(store.records)) {
    store.records = [];
  }

  var CACHE_RECORDS = new WeakMap();

