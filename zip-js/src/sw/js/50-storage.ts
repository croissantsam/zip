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
    value: 'CacheStorage', configurable: true
  });

  defineMethod(CacheStorage.prototype, 'open', function open(this: unknown, name: unknown) {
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
        store.records.splice(index, 1);
        return Promise.resolve(true);
      }
    }
    return Promise.resolve(false);
  });

  defineMethod(CacheStorage.prototype, 'keys', function keys(this: unknown) {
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

  defineMethod(CacheStorage.prototype, 'match', function match(this: unknown, request: unknown, options: unknown) {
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
    var cacheName = options !== undefined && options !== null &&
      (options as { cacheName?: unknown }).cacheName !== undefined ? String((options as { cacheName?: unknown }).cacheName) : null;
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
  });

  (globalThis as unknown as { CacheStorage: unknown }).CacheStorage = CacheStorage;

  var storage = Object.create(CacheStorage.prototype);
  Object.defineProperty(globalThis, 'caches', {
    value: storage, writable: true, configurable: true
  });
})();
