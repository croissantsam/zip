  function defineMethod(prototype, name, method) {
    Object.defineProperty(prototype, name, {
      value: method, writable: true, configurable: true
    });
  }

  defineMethod(Cache.prototype, 'match', function match(request, options) {
    var record = cacheRecordOf(this);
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
      if (entryMatches(record.entries[index], query, settings)) {
        return Promise.resolve(bridge.responseFrom(record.entries[index].response));
      }
    }
    return Promise.resolve(undefined);
  });

  defineMethod(Cache.prototype, 'matchAll', function matchAll(request, options) {
    var record = cacheRecordOf(this);
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (request === undefined) {
      var all = [];
      for (var index = 0; index < record.entries.length; index++) {
        all.push(bridge.responseFrom(record.entries[index].response));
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
    var results = [];
    for (var index = 0; index < record.entries.length; index++) {
      if (entryMatches(record.entries[index], query, settings)) {
        results.push(bridge.responseFrom(record.entries[index].response));
      }
    }
    return Promise.resolve(results);
  });

  defineMethod(Cache.prototype, 'add', function add(request) {
    var record = cacheRecordOf(this);
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (request === undefined) {
      return Promise.reject(new TypeError('Cache.add requires a request'));
    }
    var parsed;
    var info;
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
    return fetchForAdd(parsed).then(function (response) {
      return putInto(record, parsed, response);
    });
  });

  defineMethod(Cache.prototype, 'addAll', function addAll(requests) {
    var record = cacheRecordOf(this);
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    return addAllInto(record, requests);
  });

  defineMethod(Cache.prototype, 'put', function put(request, response) {
    var record = cacheRecordOf(this);
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    return putInto(record, request, response);
  });

  defineMethod(Cache.prototype, 'delete', function deleteEntry(request, options) {
    var record = cacheRecordOf(this);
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
    var kept = [];
    var removed = false;
    for (var index = 0; index < record.entries.length; index++) {
      if (entryMatches(record.entries[index], query, settings)) {
        removed = true;
      } else {
        kept.push(record.entries[index]);
      }
    }
    if (removed) {
      record.entries = kept;
    }
    return Promise.resolve(removed);
  });

  defineMethod(Cache.prototype, 'keys', function keys(request, options) {
    var record = cacheRecordOf(this);
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (request === undefined) {
      var all = [];
      for (var index = 0; index < record.entries.length; index++) {
        all.push(bridge.requestFrom(record.entries[index].request));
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
    var results = [];
    for (var position = 0; position < record.entries.length; position++) {
      if (entryMatches(record.entries[position], query, settings)) {
        results.push(bridge.requestFrom(record.entries[position].request));
      }
    }
    return Promise.resolve(results);
  });

  (globalThis as unknown as { Cache: unknown }).Cache = Cache;

