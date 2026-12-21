(function () {
    'use strict';
    if (globalThis.__zipWorkerPageInstalled === true) {
        return;
    }
    globalThis['__zipWorkerPageInstalled'] = true;
    var workers = new Map();
    var timers = new Map();
    function pageUrl() {
        if (typeof document !== 'undefined' && typeof document.URL === 'string' &&
            document.URL !== '') {
            return document.URL;
        }
        if (typeof location !== 'undefined' && typeof location.href === 'string') {
            return location.href;
        }
        return '';
    }
    function resolveUrl(input) {
        var text = String(input);
        if (text.indexOf('blob:') === 0)
            return text;
        var base = pageUrl();
        if (typeof globalThis.URL === 'function') {
            try {
                return new globalThis.URL(text, base).href;
            }
            catch (error) { }
        }
        return text;
    }
    function blobSource(href) {
        if (href.indexOf('blob:') !== 0)
            return null;
        var blob = typeof globalThis.__zipObjectUrl === 'function'
            ? globalThis.__zipObjectUrl(href) : undefined;
        if (blob !== undefined && blob !== null &&
            typeof globalThis.Blob === 'function' &&
            typeof globalThis.Blob.__bytes === 'function') {
            try {
                var bytes = new Uint8Array(globalThis.Blob.__bytes(blob));
                return new globalThis.TextDecoder('utf-8').decode(bytes);
            }
            catch (error) {
                return null;
            }
        }
        return null;
    }
    function createWorker(name, isNew, count, url, shared, options) {
        if (!isNew) {
            throw new TypeError("Failed to construct '" + name + "': use 'new'");
        }
        if (count < 1) {
            throw new TypeError("Failed to construct '" + name + "': 1 argument required");
        }
        var href = resolveUrl(url);
        var source = blobSource(href);
        var page = typeof globalThis.__zipPolicyPageUrl === 'function'
            ? globalThis.__zipPolicyPageUrl(typeof document === 'undefined' ? null : document)
            : '';
        var policy = typeof globalThis.__zipReferrerPolicyOf === 'function'
            ? globalThis.__zipReferrerPolicyOf(typeof document === 'undefined' ? null : document)
            : 'strict-origin-when-cross-origin';
        var optionsRecord = options;
        var isModule = options !== null && typeof options === 'object' &&
            typeof optionsRecord.type === 'string' &&
            optionsRecord.type.toLowerCase() === 'module';
        var cspDocument = typeof document !== 'undefined' && document !== null
            ? document
            : (globalThis.__zipCSPWorkerDocument || null);
        if (typeof globalThis.__zipMixedContentURL === 'function') {
            var mixedWorker = globalThis.__zipMixedContentURL(href, 'worker', cspDocument);
            if (mixedWorker === null) {
                throw new TypeError("Failed to load worker script");
            }
            href = mixedWorker;
        }
        if (cspDocument !== null &&
            typeof globalThis.__zipCSPAllowFetch === 'function') {
            if (globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', href, {}) === false) {
                throw new TypeError("Failed to load worker script");
            }
            var importMatch = /[?&]import_url=([^&#]*)/.exec(href);
            if (importMatch) {
                var importTarget = null;
                try {
                    importTarget = decodeURIComponent(importMatch[1]);
                }
                catch (error) {
                    importTarget = null;
                }
                if (importTarget !== null &&
                    typeof globalThis.__zipMixedContentURL === 'function') {
                    var mixedImport = globalThis.__zipMixedContentURL(importTarget, 'script', cspDocument);
                    if (mixedImport === null) {
                        throw new TypeError("Failed to load worker script");
                    }
                    importTarget = mixedImport;
                }
                if (importTarget !== null &&
                    globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', importTarget, {}) === false) {
                    throw new TypeError("Failed to load worker script");
                }
                if (importTarget !== null && typeof globalThis.__zipFetchSync === 'function') {
                    var current = importTarget;
                    var allowed = false;
                    for (var hops = 0; hops < 20; hops++) {
                        var answer = globalThis.__zipFetchSync('GET', current, '', null, 'manual', page, policy, '', 'same-origin', 'no-cors', false, false, page);
                        if (!answer)
                            break;
                        var status = answer[1];
                        if (status >= 300 && status <= 399) {
                            var location = '';
                            var rows = String(answer[3] || '').split('\n');
                            for (var row = 0; row < rows.length; row++) {
                                var parts = rows[row].split('\u0000');
                                if (parts.length >= 2 && parts[0].toLowerCase() === 'location') {
                                    location = parts[1];
                                    break;
                                }
                            }
                            if (!location)
                                break;
                            var next = new URL(location, current).href;
                            if (globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', next, {}) === false) {
                                break;
                            }
                            current = next;
                            continue;
                        }
                        allowed = status >= 200 && status < 300;
                        break;
                    }
                    if (!allowed)
                        throw new TypeError("Failed to load worker script");
                }
            }
        }
        var workerSecure = typeof globalThis.__zipSecureContextOf === 'function'
            ? globalThis.__zipSecureContextOf(cspDocument) : true;
        var id = globalThis.__zipWorkerCreate(href, source, shared, page, policy, isModule, cspDocument, workerSecure);
        if (!(id > 0)) {
            throw new TypeError("Failed to load worker script");
        }
        return id;
    }
    function Worker(url, options) {
        var id = createWorker('Worker', new.target !== undefined, arguments.length, url, false, options);
        this.__zipWorkerId = id;
        this.__zipOnMessage = null;
        this.__zipOnError = null;
        workers.set(id, this);
    }
    if (typeof globalThis.EventTarget === 'function') {
        Object.setPrototypeOf(Worker.prototype, globalThis.EventTarget.prototype);
    }
    Object.defineProperty(Worker.prototype, 'constructor', {
        value: Worker, writable: true, configurable: true
    });
    Worker.prototype.postMessage = function postMessage(message, transfer) {
        globalThis.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
    };
    Worker.prototype.terminate = function terminate() {
        globalThis.__zipWorkerTerminate(this.__zipWorkerId);
    };
    Object.defineProperty(Worker.prototype, 'onmessage', {
        get: function () { return this.__zipOnMessage; },
        set: function (value) {
            this.__zipOnMessage = typeof value === 'function' ? value : null;
        },
        configurable: true
    });
    Object.defineProperty(Worker.prototype, 'onerror', {
        get: function () { return this.__zipOnError; },
        set: function (value) {
            this.__zipOnError = typeof value === 'function' ? value : null;
        },
        configurable: true
    });
    Object.defineProperty(Worker.prototype, Symbol.toStringTag, {
        value: 'Worker', configurable: true
    });
    globalThis['Worker'] = Worker;
    function SharedWorkerPort(id) {
        this.__zipWorkerId = id;
        this.__zipOnMessage = null;
    }
    if (typeof globalThis.EventTarget === 'function') {
        Object.setPrototypeOf(SharedWorkerPort.prototype, globalThis.EventTarget.prototype);
    }
    Object.defineProperty(SharedWorkerPort.prototype, 'constructor', {
        value: SharedWorkerPort, writable: true, configurable: true
    });
    SharedWorkerPort.prototype.postMessage = function postMessage(message, transfer) {
        globalThis.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
    };
    SharedWorkerPort.prototype.start = function start() { };
    SharedWorkerPort.prototype.close = function close() { };
    Object.defineProperty(SharedWorkerPort.prototype, 'onmessage', {
        get: function () { return this.__zipOnMessage; },
        set: function (value) {
            this.__zipOnMessage = typeof value === 'function' ? value : null;
        },
        configurable: true
    });
    Object.defineProperty(SharedWorkerPort.prototype, Symbol.toStringTag, {
        value: 'MessagePort', configurable: true
    });
    function SharedWorker(url, options) {
        var id = createWorker('SharedWorker', new.target !== undefined, arguments.length, url, true, options);
        this.__zipWorkerId = id;
        this.__zipPort = new SharedWorkerPort(id);
        this.port = this.__zipPort;
        workers.set(id, this);
    }
    if (typeof globalThis.EventTarget === 'function') {
        Object.setPrototypeOf(SharedWorker.prototype, globalThis.EventTarget.prototype);
    }
    Object.defineProperty(SharedWorker.prototype, 'constructor', {
        value: SharedWorker, writable: true, configurable: true
    });
    Object.defineProperty(SharedWorker.prototype, Symbol.toStringTag, {
        value: 'SharedWorker', configurable: true
    });
    Object.defineProperty(globalThis, 'SharedWorker', {
        value: SharedWorker, writable: true, configurable: true
    });
    function workerTarget(worker) {
        return worker.__zipPort !== undefined ? worker.__zipPort : worker;
    }
    globalThis['__zipWorkerDeliver'] = function (id, data) {
        var worker = workers.get(id);
        if (worker === undefined)
            return;
        var target = workerTarget(worker);
        var event = new globalThis.MessageEvent('message', { data: data });
        if (typeof target.dispatchEvent === 'function') {
            try {
                target.dispatchEvent(event);
            }
            catch (error) { }
        }
        if (typeof target.__zipOnMessage === 'function') {
            try {
                target.__zipOnMessage.call(target, event);
            }
            catch (error) { }
        }
    };
    globalThis['__zipWorkerDeliverError'] = function (id, message) {
        var worker = workers.get(id);
        if (worker === undefined)
            return;
        var target = workerTarget(worker);
        var event = new globalThis.ErrorEvent('error', {
            message: String(message), cancelable: true
        });
        if (typeof target.dispatchEvent === 'function') {
            try {
                target.dispatchEvent(event);
            }
            catch (error) { }
        }
        if (target !== worker && typeof worker.dispatchEvent === 'function') {
            var workerEvent = new globalThis.ErrorEvent('error', {
                message: String(message), cancelable: true
            });
            try {
                worker.dispatchEvent(workerEvent);
            }
            catch (error) { }
            if (typeof worker.__zipOnError === 'function') {
                try {
                    worker.__zipOnError.call(worker, workerEvent.message, '', 0, 0, null);
                }
                catch (error) { }
            }
        }
        if (typeof target.__zipOnError === 'function') {
            try {
                target.__zipOnError.call(target, event.message, '', 0, 0, null);
            }
            catch (error) { }
        }
    };
    globalThis['__zipWorkerPageSetTimer'] = function (workerId, token, delay, repeat) {
        var callback = function () {
            if (!repeat)
                timers.delete(token);
            if (typeof globalThis.__zipWorkerTimerFire === 'function') {
                globalThis.__zipWorkerTimerFire(token);
            }
        };
        var handle = repeat
            ? globalThis.setInterval(callback, delay)
            : globalThis.setTimeout(callback, delay);
        timers.set(token, { handle: handle, worker: workerId, repeat: repeat });
        return handle;
    };
    globalThis['__zipWorkerPageClearTimer'] = function (token) {
        var entry = timers.get(token);
        if (entry === undefined)
            return;
        timers.delete(token);
        if (entry.repeat && typeof globalThis.clearInterval === 'function') {
            globalThis.clearInterval(entry.handle);
        }
        else {
            globalThis.clearTimeout(entry.handle);
        }
    };
    globalThis['__zipWorkerClearTimers'] = function (workerId) {
        var tokens = [];
        timers.forEach(function (entry, token) {
            if (entry.worker === workerId)
                tokens.push(token);
        });
        for (var index = 0; index < tokens.length; index += 1) {
            var entry = timers.get(tokens[index]);
            timers.delete(tokens[index]);
            if (entry !== undefined)
                globalThis.clearTimeout(entry.handle);
        }
    };
})();
