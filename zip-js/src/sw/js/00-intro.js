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
    function isHttpUrl(url) {
        return /^https?:\/\//i.test(String(url));
    }
    function stripFragment(url) {
        var at = String(url).indexOf('#');
        return at === -1 ? String(url) : String(url).slice(0, at);
    }
    function stripQuery(url) {
        var text = stripFragment(url);
        var at = text.indexOf('?');
        return at === -1 ? text : text.slice(0, at);
    }
    function headerListValue(list, name) {
        var values = [];
        for (var index = 0; index < list.length; index++) {
            if (String(list[index][0]).toLowerCase() === name) {
                values.push(list[index][1]);
            }
        }
        return values.length === 0 ? null : values.join(', ');
    }
    function varyNames(list) {
        var vary = headerListValue(list, 'vary');
        if (vary === null) {
            return [];
        }
        var names = [];
        var parts = vary.split(',');
        for (var index = 0; index < parts.length; index++) {
            var name = parts[index].trim().toLowerCase();
            if (name !== '') {
                names.push(name);
            }
        }
        return names;
    }
    // Reports whether one stored entry matches a query request.
    function entryMatches(entry, request, options) {
        if (options.ignoreMethod !== true &&
            entry.request.method !== request.method) {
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
                var name = names[index];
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
    function entryRequestInfo(request) {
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
            headers: info.headers.map(function (pair) { return [pair[0], pair[1]]; })
        };
    }
    function entryResponseInfo(response, body) {
        var info = bridge.responseInfo(response);
        var headers = [];
        for (var index = 0; index < info.headers.length; index++) {
            var name = String(info.headers[index][0]).toLowerCase();
            if (name === 'set-cookie' || name === 'set-cookie2') {
                continue;
            }
            headers.push([info.headers[index][0], info.headers[index][1]]);
        }
        return {
            status: info.status,
            statusText: info.statusText,
            type: info.type,
            url: info.url,
            redirected: info.redirected === true,
            nullBody: info.nullBody === true,
            headers: headers,
            body: body
        };
    }
    function toRequest(input) {
        if (input instanceof Request) {
            return input;
        }
        return new Request(String(input));
    }
    function requireRequest(input) {
        if (input === undefined) {
            return null;
        }
        return toRequest(input);
    }
    function queryOptions(options) {
        if (options === undefined || options === null) {
            return {};
        }
        return {
            ignoreSearch: options.ignoreSearch === true,
            ignoreMethod: options.ignoreMethod === true,
            ignoreVary: options.ignoreVary === true
        };
    }
    function abortReason(signal) {
        if (signal !== undefined && signal !== null &&
            signal.reason !== undefined && signal.reason !== null) {
            return signal.reason;
        }
        return new globalThis.DOMException('The operation was aborted.', 'AbortError');
    }
    function guardAbort(signal, work) {
        return new Promise(function (resolve, reject) {
            if (signal !== undefined && signal !== null && signal.aborted === true) {
                reject(abortReason(signal));
                return;
            }
            var done = false;
            function onAbort() {
                if (done)
                    return;
                done = true;
                reject(abortReason(signal));
            }
            if (signal !== undefined && signal !== null &&
                typeof signal.addEventListener === 'function') {
                signal.addEventListener('abort', onAbort);
            }
            function cleanup() {
                if (signal !== undefined && signal !== null &&
                    typeof signal.removeEventListener === 'function') {
                    signal.removeEventListener('abort', onAbort);
                }
            }
            Promise.resolve()
                .then(work)
                .then(function (value) {
                if (done)
                    return;
                done = true;
                cleanup();
                resolve(value);
            }, function (error) {
                if (done)
                    return;
                done = true;
                cleanup();
                reject(error);
            });
        });
    }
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
    function validateResponse(response, requestSignal) {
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
        }
        catch (error) {
            return Promise.reject(error);
        }
        if (!(responseInput instanceof Response)) {
            return Promise.reject(new TypeError('Cache.put requires a Response'));
        }
        var requestInfo;
        try {
            requestInfo = entryRequestInfo(request);
        }
        catch (error) {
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
                    responses[index].body.cancel().catch(function () { });
                }
            }
            catch (error) { }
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
        }
        catch (error) {
            return Promise.reject(error);
        }
        var requests = [];
        for (var index = 0; index < items.length; index++) {
            var request;
            var requestInfo;
            try {
                request = toRequest(items[index]);
                requestInfo = bridge.requestInfo(request);
            }
            catch (error) {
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
                        throw new globalThis.DOMException('Cache.addAll has duplicate entries', 'InvalidStateError');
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
        if (globalThis.__zipOpaqueOrigin === true) {
            return new globalThis.DOMException('Cache Storage is not available in an opaque origin', 'SecurityError');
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
        }
        catch (error) {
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
        }
        catch (error) {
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
        }
        catch (error) {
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
        }
        catch (error) {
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
            }
            else {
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
        }
        catch (error) {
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
    globalThis.Cache = Cache;
    function findRecord(name) {
        for (var index = 0; index < store.records.length; index++) {
            if (store.records[index].name === name) {
                return store.records[index];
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
    defineMethod(CacheStorage.prototype, 'open', function open(name) {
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
    defineMethod(CacheStorage.prototype, 'has', function has(name) {
        var blocked = denied();
        if (blocked !== null) {
            return Promise.reject(blocked);
        }
        if (name === undefined) {
            return Promise.reject(new TypeError('CacheStorage.has requires a name'));
        }
        return Promise.resolve(findRecord(String(name)) !== null);
    });
    defineMethod(CacheStorage.prototype, 'delete', function remove(name) {
        var blocked = denied();
        if (blocked !== null) {
            return Promise.reject(blocked);
        }
        if (name === undefined) {
            return Promise.reject(new TypeError('CacheStorage.delete requires a name'));
        }
        var key = String(name);
        for (var index = 0; index < store.records.length; index++) {
            if (store.records[index].name === key) {
                store.records.splice(index, 1);
                return Promise.resolve(true);
            }
        }
        return Promise.resolve(false);
    });
    defineMethod(CacheStorage.prototype, 'keys', function keys() {
        var blocked = denied();
        if (blocked !== null) {
            return Promise.reject(blocked);
        }
        var names = [];
        for (var index = 0; index < store.records.length; index++) {
            names.push(store.records[index].name);
        }
        return Promise.resolve(names);
    });
    defineMethod(CacheStorage.prototype, 'match', function match(request, options) {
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
        }
        catch (error) {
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
            options.cacheName !== undefined ? String(options.cacheName) : null;
        for (var cacheIndex = 0; cacheIndex < store.records.length; cacheIndex++) {
            if (cacheName !== null && store.records[cacheIndex].name !== cacheName) {
                continue;
            }
            var entries = store.records[cacheIndex].entries;
            for (var entryIndex = 0; entryIndex < entries.length; entryIndex++) {
                if (entryMatches(entries[entryIndex], query, settings)) {
                    return Promise.resolve(bridge.responseFrom(entries[entryIndex].response));
                }
            }
        }
        return Promise.resolve(undefined);
    });
    globalThis.CacheStorage = CacheStorage;
    var storage = Object.create(CacheStorage.prototype);
    Object.defineProperty(globalThis, 'caches', {
        value: storage, writable: true, configurable: true
    });
})();
