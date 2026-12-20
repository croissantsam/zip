(function () {
    'use strict';
    function WorkerGlobalScope() {
        throw new TypeError('Illegal constructor');
    }
    WorkerGlobalScope.prototype = Object.create(globalThis.EventTarget.prototype);
    Object.defineProperty(WorkerGlobalScope.prototype, 'constructor', {
        value: WorkerGlobalScope, writable: true, configurable: true
    });
    WorkerGlobalScope.prototype.postMessage = function () {
        throw new TypeError('Illegal invocation');
    };
    WorkerGlobalScope.prototype.close = function () { };
    function DedicatedWorkerGlobalScope() {
        throw new TypeError('Illegal constructor');
    }
    DedicatedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
    Object.defineProperty(DedicatedWorkerGlobalScope.prototype, 'constructor', {
        value: DedicatedWorkerGlobalScope, writable: true, configurable: true
    });
    function SharedWorkerGlobalScope() {
        throw new TypeError('Illegal constructor');
    }
    SharedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
    Object.defineProperty(SharedWorkerGlobalScope.prototype, 'constructor', {
        value: SharedWorkerGlobalScope, writable: true, configurable: true
    });
    globalThis.WorkerGlobalScope = WorkerGlobalScope;
    globalThis.DedicatedWorkerGlobalScope = DedicatedWorkerGlobalScope;
    globalThis.SharedWorkerGlobalScope = SharedWorkerGlobalScope;
    if (globalThis.__zipWorkerShared === true) {
        Object.setPrototypeOf(globalThis, SharedWorkerGlobalScope.prototype);
    }
    else {
        Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
    }
    var href = String(globalThis.__zipWorkerUrl || '');
    var workerOrigin = '';
    if (typeof globalThis.URL === 'function') {
        try {
            workerOrigin = String(new globalThis.URL(href).origin);
        }
        catch (error) {
            workerOrigin = '';
        }
    }
    Object.defineProperty(WorkerGlobalScope.prototype, 'origin', {
        get: function () { return workerOrigin; },
        enumerable: true, configurable: true
    });
    var locationObject;
    if (typeof globalThis.URL === 'function') {
        try {
            locationObject = new globalThis.URL(href);
        }
        catch (error) {
            locationObject = null;
        }
    }
    if (locationObject === undefined || locationObject === null) {
        locationObject = {
            href: href, origin: workerOrigin, protocol: 'http:', host: '', hostname: '',
            port: '', pathname: '/', search: '', hash: '',
            toString: function () { return this.href; }
        };
    }
    globalThis.location = locationObject;
    globalThis.__zipCSPWorkerDocument = {
        URL: href,
        baseURI: href,
        defaultView: globalThis,
        __zipCSPPolicies: [],
        dispatchEvent: function (event) { return globalThis.dispatchEvent(event); }
    };
    globalThis.importScripts = function importScripts() {
        for (var index = 0; index < arguments.length; index += 1) {
            var resolved = new globalThis.URL(String(arguments[index]), href).href;
            if (typeof globalThis.__zipMixedContentURL === 'function') {
                var mixedScript = globalThis.__zipMixedContentURL(resolved, 'script', globalThis.__zipCSPWorkerDocument);
                if (mixedScript === null) {
                    throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
                }
                resolved = mixedScript;
            }
            var cspDocument = globalThis.__zipCSPWorkerDocument || globalThis.__zipCSPOwnerDocument;
            if (cspDocument && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                globalThis.__zipCSPAllowFetch(cspDocument, 'worker-src', resolved, {}) === false) {
                throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
            }
            var policy = typeof globalThis.__zipReferrerPolicy === 'string' &&
                globalThis.__zipReferrerPolicy !== ''
                ? globalThis.__zipReferrerPolicy : 'strict-origin-when-cross-origin';
            var text = globalThis.__zipWorkerLoadScript(resolved, href, policy);
            if (typeof text !== 'string') {
                throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
            }
            (0, eval)(text);
        }
    };
    globalThis.__zipModuleImportContext = function () {
        var policy = typeof globalThis.__zipReferrerPolicy === 'string' &&
            globalThis.__zipReferrerPolicy !== ''
            ? globalThis.__zipReferrerPolicy : 'strict-origin-when-cross-origin';
        return [String(globalThis.__zipWorkerUrl || href), policy];
    };
    globalThis.__zipCSPAllowModule = function (url, kind) {
        var doc = globalThis.__zipCSPOwnerDocument || globalThis.__zipCSPWorkerDocument;
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function') {
            var moduleKind = kind ? String(kind).toLowerCase() : 'javascript';
            var directive = 'worker-src';
            if (moduleKind === 'css')
                directive = 'style-src-elem';
            else if (moduleKind === 'json' || moduleKind === 'text')
                directive = 'connect-src';
            return globalThis.__zipCSPAllowFetch(doc, directive, url, {});
        }
        return true;
    };
    globalThis.postMessage = function postMessage(message, transfer) {
        globalThis.__zipWorkerPostMessage(message, transfer);
    };
    globalThis.close = function close() {
        globalThis.__zipWorkerClose();
    };
    globalThis.__zipWorkerOnMessage = function (data) {
        var event = new globalThis.MessageEvent('message', { data: data });
        if (globalThis.__zipWorkerShared === true &&
            globalThis.__zipWorkerSharedPort !== null) {
            var port = globalThis.__zipWorkerSharedPort;
            if (typeof port.dispatchEvent === 'function') {
                try {
                    port.dispatchEvent(event);
                }
                catch (error) { }
            }
            if (typeof port.onmessage === 'function') {
                try {
                    port.onmessage.call(port, event);
                }
                catch (error) { }
            }
            return;
        }
        globalThis.dispatchEvent(event);
        if (typeof globalThis.onmessage === 'function') {
            try {
                globalThis.onmessage.call(globalThis, event);
            }
            catch (error) { }
        }
    };
    if (globalThis.__zipWorkerShared === true) {
        globalThis.onconnect = null;
        var sharedPort = Object.create(typeof globalThis.EventTarget === 'function'
            ? globalThis.EventTarget.prototype : Object.prototype);
        sharedPort.onmessage = null;
        sharedPort.onmessageerror = null;
        sharedPort.postMessage = function postMessage(message, transfer) {
            globalThis.__zipWorkerPostMessage(message, transfer);
        };
        sharedPort.start = function start() { };
        sharedPort.close = function close() {
            globalThis.__zipWorkerClose();
        };
        globalThis.__zipWorkerSharedPort =
            sharedPort;
        globalThis.__zipSharedWorkerConnect = function () {
            var event = { type: 'connect', ports: [sharedPort] };
            if (typeof globalThis.onconnect === 'function') {
                try {
                    globalThis.onconnect.call(globalThis, event);
                }
                catch (error) { }
            }
        };
    }
    globalThis.setTimeout = function (callback, delay) {
        return globalThis.__zipWorkerSetTimer(callback, Number(delay) || 0, false);
    };
    globalThis.setInterval = function (callback, delay) {
        return globalThis.__zipWorkerSetTimer(callback, Number(delay) || 0, true);
    };
    globalThis.clearTimeout = function (id) {
        globalThis.__zipWorkerClearTimer(Number(id));
    };
    globalThis.clearInterval = globalThis.clearTimeout;
    globalThis.requestAnimationFrame = function (callback) {
        return globalThis.setTimeout(callback, 0);
    };
    globalThis.cancelAnimationFrame = function () { };
    // A worker has no document, so responseXML is not exposed there.
    if (typeof globalThis.XMLHttpRequest === 'function' &&
        globalThis.XMLHttpRequest.prototype !== null &&
        globalThis.XMLHttpRequest.prototype !== undefined) {
        try {
            delete globalThis.XMLHttpRequest.prototype.responseXML;
        }
        catch (error) { }
    }
})();
