  // Reads the response body into a byte string for the store. A null body is
  // not consumed and stays unused.
  function storedResponse(response, info) {
    if (info.nullBody) {
      return Promise.resolve(entryResponseInfo(response, null));
    }
    return bridge.responseBody(response).then(function (bytes) {
      return entryResponseInfo(response, bridge.bytesToText(bytes));
    });
  }

  function validateResponse(response, requestSignal?) {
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
        if (names[index] === '*') {
          return new TypeError('Cache.put refuses a response with Vary: *');
        }
      }
    }
    return null;
  }

  function addEntry(record, requestInfo, responseInfo) {
    var entry = { request: requestInfo, response: responseInfo };
    var kept = [];
    for (var index = 0; index < record.entries.length; index++) {
      if (!entryMatches(record.entries[index], requestInfo, {})) {
        kept.push(record.entries[index]);
      }
    }
    kept.push(entry);
    record.entries = kept;
  }

  function putInto(record, input, responseInput) {
    if (input === undefined || responseInput === undefined) {
      return Promise.reject(new TypeError('Cache.put requires a request and a response'));
    }
    var request;
    try {
      request = toRequest(input);
    } catch (error) {
      return Promise.reject(error);
    }
    if (!(responseInput instanceof Response)) {
      return Promise.reject(new TypeError('Cache.put requires a Response'));
    }
    var requestInfo;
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
    }).then(function (responseInfo) {
      if (requestInfo.signal !== undefined && requestInfo.signal !== null &&
          requestInfo.signal.aborted === true) {
        throw abortReason(requestInfo.signal);
      }
      addEntry(record, requestInfo, responseInfo);
    });
  }

  function checkAddResponse(response) {
    if (!(response instanceof Response)) {
      throw new TypeError('Cache.add failed to fetch the response');
    }
    var status = response.status;
    if (status < 200 || status > 299 || status === 206) {
      throw new TypeError('Cache.add expects a 2xx response that is not 206');
    }
  }

  function fetchForAdd(request) {
    return guardAbort(bridge.requestInfo(request).signal, function () {
      return globalThis.fetch(request);
    }).then(function (response) {
      checkAddResponse(response);
      return response;
    });
  }

  function discardResponses(responses) {
    for (var index = 0; index < responses.length; index++) {
      try {
        if (responses[index].body !== null &&
            typeof responses[index].body.cancel === 'function') {
          responses[index].body.cancel().catch(function () {});
        }
      } catch (error) {}
    }
  }

  function addAllInto(record, input) {
    if (input === undefined) {
      return Promise.reject(new TypeError('Cache.addAll requires a sequence of requests'));
    }
    var items;
    try {
      if (typeof input[Symbol.iterator] !== 'function') {
        throw new TypeError('Cache.addAll requires a sequence of requests');
      }
      items = Array.from(input);
    } catch (error) {
      return Promise.reject(error);
    }
    var requests = [];
    for (var index = 0; index < items.length; index++) {
      var request;
      var requestInfo;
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
    var responses = [];
    var pending = [];
    var chain = Promise.resolve();
    for (var fetchIndex = 0; fetchIndex < requests.length; fetchIndex++) {
      (function (request) {
        chain = chain.then(function () {
          return fetchForAdd(request);
        }).then(function (response) {
          responses.push(response);
        });
      })(requests[fetchIndex]);
    }
    return chain.then(function () {
      var bodyChain = Promise.resolve();
      for (var index = 0; index < requests.length; index++) {
        (function (position) {
          bodyChain = bodyChain.then(function () {
            var response = responses[position];
            var requestInfo = entryRequestInfo(requests[position]);
            return storedResponse(response, bridge.responseInfo(response))
              .then(function (responseInfo) {
                pending.push({ request: requestInfo, response: responseInfo });
              });
          });
        })(index);
      }
      return bodyChain;
    }).then(function () {
      var accumulated = record.entries.slice();
      for (var index = 0; index < pending.length; index++) {
        for (var other = 0; other < accumulated.length; other++) {
          if (entryMatches(accumulated[other], pending[index].request, {})) {
            throw new globalThis.DOMException(
              'Cache.addAll has duplicate entries', 'InvalidStateError');
          }
        }
        accumulated.push(pending[index]);
      }
      for (var storeIndex = 0; storeIndex < pending.length; storeIndex++) {
        record.entries.push(pending[storeIndex]);
      }
    }).catch(function (error) {
      discardResponses(responses);
      throw error;
    });
  }

  // An opaque-origin document (a sandboxed frame without allow-same-origin)
  // cannot reach the Cache Storage API.
  function denied() {
    if ((globalThis as unknown as { __zipOpaqueOrigin: unknown }).__zipOpaqueOrigin === true) {
      return new globalThis.DOMException(
        'Cache Storage is not available in an opaque origin', 'SecurityError');
    }
    return null;
  }

  function createCache(record) {
    var cache = Object.create(Cache.prototype);
    CACHE_RECORDS.set(cache, record);
    return cache;
  }

  function cacheRecordOf(cache) {
    var record = CACHE_RECORDS.get(cache);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function Cache() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Cache.prototype, Symbol.toStringTag, {
    value: 'Cache', configurable: true
  });

