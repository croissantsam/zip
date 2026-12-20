// The `crypto` global: `crypto.subtle.digest` for SHA-256.
//
// A digest takes a BufferSource (an ArrayBuffer or a view) and resolves to an
// ArrayBuffer of the digest. SHA-256 is the one algorithm the cases ask for; a
// different name rejects with a `NotSupportedError`.
(function () {
    'use strict';
    if (globalThis.__zipCrypto === true) {
        return;
    }
    globalThis.__zipCrypto = true;
    var K = new Uint32Array([
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
        0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
        0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
        0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
        0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
        0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
        0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    function rotr(value, bits) {
        return (value >>> bits) | (value << (32 - bits));
    }
    function sha256(data) {
        var length = data.length;
        var paddedLength = ((length + 9 + 63) >> 6) << 6;
        var padded = new Uint8Array(paddedLength);
        padded.set(data);
        padded[length] = 0x80;
        var bitLength = length * 8;
        var high = Math.floor(bitLength / 0x100000000);
        var low = bitLength >>> 0;
        padded[paddedLength - 8] = (high >>> 24) & 0xff;
        padded[paddedLength - 7] = (high >>> 16) & 0xff;
        padded[paddedLength - 6] = (high >>> 8) & 0xff;
        padded[paddedLength - 5] = high & 0xff;
        padded[paddedLength - 4] = (low >>> 24) & 0xff;
        padded[paddedLength - 3] = (low >>> 16) & 0xff;
        padded[paddedLength - 2] = (low >>> 8) & 0xff;
        padded[paddedLength - 1] = low & 0xff;
        var h0 = 0x6a09e667;
        var h1 = 0xbb67ae85;
        var h2 = 0x3c6ef372;
        var h3 = 0xa54ff53a;
        var h4 = 0x510e527f;
        var h5 = 0x9b05688c;
        var h6 = 0x1f83d9ab;
        var h7 = 0x5be0cd19;
        var w = new Uint32Array(64);
        for (var offset = 0; offset < paddedLength; offset += 64) {
            for (var i = 0; i < 16; i++) {
                var at = offset + i * 4;
                w[i] = ((padded[at] << 24) | (padded[at + 1] << 16) |
                    (padded[at + 2] << 8) | padded[at + 3]) >>> 0;
            }
            for (var i = 16; i < 64; i++) {
                var x = w[i - 15];
                var y = w[i - 2];
                var s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
                var s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
            }
            var a = h0;
            var b = h1;
            var c = h2;
            var d = h3;
            var e = h4;
            var f = h5;
            var g = h6;
            var h = h7;
            for (var i = 0; i < 64; i++) {
                var s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
                var ch = ((e & f) ^ (~e & g)) >>> 0;
                var t1 = (h + s1 + ch + K[i] + w[i]) >>> 0;
                var s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
                var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
                var t2 = (s0 + maj) >>> 0;
                h = g;
                g = f;
                f = e;
                e = (d + t1) >>> 0;
                d = c;
                c = b;
                b = a;
                a = (t1 + t2) >>> 0;
            }
            h0 = (h0 + a) >>> 0;
            h1 = (h1 + b) >>> 0;
            h2 = (h2 + c) >>> 0;
            h3 = (h3 + d) >>> 0;
            h4 = (h4 + e) >>> 0;
            h5 = (h5 + f) >>> 0;
            h6 = (h6 + g) >>> 0;
            h7 = (h7 + h) >>> 0;
        }
        var out = new Uint8Array(32);
        var words = [h0, h1, h2, h3, h4, h5, h6, h7];
        for (var index = 0; index < 8; index++) {
            var value = words[index];
            out[index * 4] = (value >>> 24) & 0xff;
            out[index * 4 + 1] = (value >>> 16) & 0xff;
            out[index * 4 + 2] = (value >>> 8) & 0xff;
            out[index * 4 + 3] = value & 0xff;
        }
        return out;
    }
    function toBytes(data) {
        if (data instanceof ArrayBuffer) {
            return new Uint8Array(data);
        }
        if (ArrayBuffer.isView(data)) {
            return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        }
        throw new TypeError('The data is not a BufferSource');
    }
    function algorithmName(algorithm) {
        if (typeof algorithm === 'string') {
            return algorithm;
        }
        if (algorithm !== null && typeof algorithm === 'object' &&
            typeof algorithm.name === 'string') {
            return algorithm.name;
        }
        throw new TypeError('The algorithm is not an AlgorithmIdentifier');
    }
    function unsupported(message) {
        if (typeof globalThis.DOMException === 'function') {
            return new globalThis.DOMException(message, 'NotSupportedError');
        }
        var error = new Error(message);
        error.name = 'NotSupportedError';
        return error;
    }
    var subtle = {
        digest: function digest(algorithm, data) {
            return new Promise(function (resolve, reject) {
                try {
                    var name = algorithmName(algorithm).toUpperCase().replace(/-/g, '');
                    if (name !== 'SHA256') {
                        throw unsupported('Unsupported digest algorithm');
                    }
                    resolve(sha256(toBytes(data)).buffer);
                }
                catch (error) {
                    reject(error);
                }
            });
        }
    };
    var cryptoObject = { subtle: subtle };
    Object.defineProperty(globalThis, 'crypto', {
        value: cryptoObject,
        configurable: true,
        enumerable: true,
        writable: true
    });
})();
