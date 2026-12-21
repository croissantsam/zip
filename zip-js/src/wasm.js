// The WebAssembly streaming functions V8 leaves to the host.
//
// V8 provides the `WebAssembly` namespace — Module, Instance, compile,
// instantiate — but not `compileStreaming` and `instantiateStreaming`,
// which read a fetched Response as the module arrives. Like a browser,
// this realm installs them over the fetch surface of `net.js`: await the
// source, require the `application/wasm` MIME type, then compile the
// bytes the reader hands over, chunk by chunk.
(function () {
    'use strict';
    if (typeof WebAssembly === 'undefined') {
        return;
    }
    if (typeof WebAssembly.compileStreaming === 'function') {
        return;
    }
    function isUint8Array(chunk) {
        return Object.prototype.toString.call(chunk) === '[object Uint8Array]';
    }
    // Reads one Response as module bytes, rejecting as the standard does:
    // a non-Response, an opaque or error response, a non-2xx status, a MIME
    // type other than `application/wasm`, a body already used or locked, or
    // a chunk that is not a Uint8Array.
    async function readResponse(response) {
        if (response === null || typeof response !== 'object') {
            throw new TypeError('WebAssembly compilation: expected a Response');
        }
        if ((response.headers ?? null) === null ||
            typeof response.headers !== 'object' ||
            typeof response.headers.get !== 'function' ||
            !('body' in response) || !('bodyUsed' in response)) {
            throw new TypeError('WebAssembly compilation: expected a Response');
        }
        if (response.type === 'error' ||
            response.type === 'opaque') {
            throw new TypeError('WebAssembly compilation: opaque or error response');
        }
        if (response.status < 200 ||
            response.status >= 300) {
            throw new TypeError('WebAssembly compilation: HTTP status ' + response.status);
        }
        // The bare type, exactly: any parameter — a trailing `;`, a charset —
        // rejects, as any other essence does.
        var mime = String(response.headers.get('content-type') || '')
            .trim().toLowerCase();
        if (mime !== 'application/wasm') {
            throw new TypeError('WebAssembly compilation: invalid MIME type');
        }
        if (response.bodyUsed === true ||
            (response.body !== null &&
                response.body.locked === true)) {
            throw new TypeError('WebAssembly compilation: body already used');
        }
        if (response.body === null) {
            // No body at all: the empty byte string, which compilation rejects
            // with a CompileError below, exactly as an empty stream does.
            return new Uint8Array(0);
        }
        var reader = response.body.getReader();
        var chunks = [];
        var total = 0;
        try {
            for (;;) {
                var step = await reader.read();
                if (step.done) {
                    break;
                }
                if (!isUint8Array(step.value)) {
                    throw new TypeError('WebAssembly compilation: chunk is not a Uint8Array');
                }
                chunks.push(step.value);
                total += step.value.byteLength;
            }
        }
        finally {
            reader.releaseLock();
        }
        var bytes = new Uint8Array(total);
        var offset = 0;
        for (var i = 0; i < chunks.length; i++) {
            bytes.set(chunks[i], offset);
            offset += chunks[i].byteLength;
        }
        return bytes;
    }
    // The module is built with the synchronous constructor, not the
    // asynchronous `WebAssembly.compile`: that promise settles on V8
    // background tasks, which a realm never pumps, so a valid module would
    // stay pending forever. The constructor throws the same CompileError
    // for invalid bytes, and the promise chain turns it into a rejection.
    function compileStreaming(source) {
        return Promise.resolve(source)
            .then(readResponse)
            .then(function (bytes) { return new WebAssembly.Module(bytes); });
    }
    // The WebIDL signature counts one required argument, so the length is
    // 1 and the import object travels through `arguments`.
    function instantiateStreaming(source) {
        var importObject = arguments[1];
        return compileStreaming(source).then(function (module) {
            return WebAssembly.instantiate(module, importObject).then(function (instance) {
                return { module: module, instance: instance };
            });
        });
    }
    Object.defineProperty(WebAssembly, 'compileStreaming', {
        value: compileStreaming, writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(WebAssembly, 'instantiateStreaming', {
        value: instantiateStreaming, writable: true, enumerable: true, configurable: true
    });
})();
