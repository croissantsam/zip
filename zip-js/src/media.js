(function () {
    'use strict';
    if (globalThis.__zipMediaLoaded === true) {
        return;
    }
    globalThis.__zipMediaLoaded = true;
    var STATE = new WeakMap();
    var DURATION = new WeakMap();
    function defineOnMedia(name, descriptor) {
        var targets = [];
        if (typeof globalThis.HTMLMediaElement === 'function' &&
            globalThis.HTMLMediaElement.prototype !== null &&
            globalThis.HTMLMediaElement.prototype !== undefined) {
            targets.push(globalThis.HTMLMediaElement.prototype);
        }
        if (typeof globalThis.Element === 'function' &&
            globalThis.Element.prototype !== null &&
            globalThis.Element.prototype !== undefined) {
            targets.push(globalThis.Element.prototype);
        }
        for (var index = 0; index < targets.length; index++) {
            var target = targets[index];
            if (typeof Object.getOwnPropertyDescriptor === 'function' &&
                Object.getOwnPropertyDescriptor(target, name) !== undefined) {
                continue;
            }
            Object.defineProperty(target, name, descriptor);
        }
    }
    defineOnMedia('duration', {
        get: function () {
            var value = DURATION.get(this);
            return typeof value === 'number' ? value : NaN;
        },
        configurable: true,
        enumerable: true
    });
    defineOnMedia('src', {
        get: function () {
            var raw = typeof this.getAttribute === 'function'
                ? this.getAttribute('src') : null;
            return raw === null || raw === undefined ? '' : String(raw);
        },
        set: function (value) {
            if (this === null || typeof this !== 'object' ||
                typeof this.setAttribute !== 'function') {
                return;
            }
            if (this.localName !== 'audio' && this.localName !== 'video') {
                return;
            }
            this.setAttribute('src', String(value));
            if (typeof globalThis.__zipStartMediaLoad === 'function') {
                globalThis.__zipStartMediaLoad(this);
            }
        },
        configurable: true,
        enumerable: true
    });
    function fire(target, type) {
        if (target === null || target === undefined ||
            typeof target.dispatchEvent !== 'function') {
            return;
        }
        try {
            target.dispatchEvent(new Event(type));
        }
        catch (error) { }
    }
    function sourceFor(media) {
        var src = typeof media.getAttribute === 'function'
            ? media.getAttribute('src') : null;
        if (src !== null && src !== undefined && String(src).trim() !== '') {
            return { url: String(src).trim(), node: media };
        }
        var children = media.childNodes;
        if (children === undefined || children === null) {
            children = media.children;
        }
        if (children !== undefined && children !== null) {
            for (var index = 0; index < children.length; index++) {
                var child = (typeof children.item === 'function'
                    ? children.item(index) : children[index]);
                if (child === null || child === undefined || child.nodeType !== 1 ||
                    child.localName !== 'source') {
                    continue;
                }
                var childSrc = typeof child.getAttribute === 'function'
                    ? child.getAttribute('src') : null;
                if (childSrc !== null && childSrc !== undefined &&
                    String(childSrc).trim() !== '') {
                    return { url: String(childSrc).trim(), node: child };
                }
            }
        }
        return null;
    }
    function u32(bytes, offset) {
        return ((bytes[offset]) | ((bytes[offset + 1]) << 8) |
            ((bytes[offset + 2]) << 16) | ((bytes[offset + 3]) << 24)) >>> 0;
    }
    function parseDuration(bytes) {
        if (bytes.length >= 44 &&
            bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
            bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x41 &&
            bytes[10] === 0x56 && bytes[11] === 0x45) {
            var offset = 12;
            var byteRate = 0;
            while (offset + 8 <= bytes.length) {
                var id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
                var size = u32(bytes, offset + 4);
                if (id === 'fmt ' && size >= 12 && offset + 16 <= bytes.length) {
                    byteRate = u32(bytes, offset + 8 + 8);
                }
                else if (id === 'data' && byteRate > 0) {
                    return size / byteRate;
                }
                offset += 8 + size + (size & 1);
            }
        }
        // WebM: find the Segment Info element and read TimecodeScale and
        // Duration from it.
        for (var index = 0; index + 4 < bytes.length; index++) {
            if (bytes[index] === 0x15 && bytes[index + 1] === 0x49 &&
                bytes[index + 2] === 0xa9 && bytes[index + 3] === 0x66) {
                var limit = Math.min(bytes.length, index + 1024);
                var scale = 1000000;
                var ticks = NaN;
                for (var cursor = index + 4; cursor + 2 < limit; cursor++) {
                    if (bytes[cursor] === 0x2a && bytes[cursor + 1] === 0xd7 &&
                        bytes[cursor + 2] === 0xb1 && cursor + 4 < limit) {
                        var scaleSize = (bytes[cursor + 3]) & 0x7f;
                        var scaleValue = 0;
                        for (var s = 0; s < scaleSize; s++) {
                            scaleValue = scaleValue * 256 + (bytes[cursor + 4 + s]);
                        }
                        if (scaleValue > 0)
                            scale = scaleValue;
                    }
                    else if (bytes[cursor] === 0x44 && bytes[cursor + 1] === 0x89 &&
                        cursor + 3 < limit) {
                        var sizeByte = bytes[cursor + 2];
                        var length = sizeByte & 0x7f;
                        var start = cursor + 3;
                        if (length === 4 && start + 4 <= limit) {
                            var view = new DataView(bytes.buffer, bytes.byteOffset + start, 4);
                            ticks = view.getFloat32(0);
                        }
                        else if (length === 8 && start + 8 <= limit) {
                            var view64 = new DataView(bytes.buffer, bytes.byteOffset + start, 8);
                            ticks = view64.getFloat64(0);
                        }
                    }
                }
                if (isFinite(ticks) && ticks > 0) {
                    return ticks * scale / 1e9;
                }
                break;
            }
        }
        return NaN;
    }
    globalThis.__zipParseMediaDuration = parseDuration;
    globalThis.__zipStartMediaLoad = function (media) {
        if (media === null || media === undefined || typeof media !== 'object' ||
            media.nodeType !== 1 ||
            (media.localName !== 'audio' && media.localName !== 'video')) {
            return;
        }
        var doc = media.ownerDocument;
        if (doc === null || doc === undefined) {
            return;
        }
        var selected = sourceFor(media);
        if (selected === null) {
            return;
        }
        var base = typeof doc.baseURI === 'string' && doc.baseURI !== ''
            ? doc.baseURI
            : (typeof location === 'object' && location !== null
                ? location.href : undefined);
        var url = selected.url;
        try {
            if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
                url = new URL(selected.url, base).href;
            }
        }
        catch (error) { }
        if (STATE.get(media) === url) {
            return;
        }
        STATE.set(media, url);
        var kind = media.localName === 'video' ? 'video' : 'audio';
        var fetcher = typeof globalThis.__zipFetchMedia === 'function'
            ? globalThis.__zipFetchMedia
            : globalThis.fetch;
        if (typeof fetcher !== 'function') {
            Promise.resolve().then(function () {
                if (STATE.get(media) !== url)
                    return;
                fire(selected.node, 'error');
            });
            return;
        }
        Promise.resolve().then(function () {
            return fetcher(url, kind);
        }).then(function (response) {
            if (STATE.get(media) !== url) {
                return;
            }
            if (response && response.ok === false) {
                fire(selected.node, 'error');
                return;
            }
            var finish = function (duration) {
                if (STATE.get(media) !== url) {
                    return;
                }
                if (isFinite(duration)) {
                    DURATION.set(media, duration);
                }
                try {
                    media._readyState = 4;
                }
                catch (error) { }
                fire(media, 'loadedmetadata');
                fire(media, 'durationchange');
                fire(media, 'loadeddata');
                fire(media, 'canplay');
                fire(media, 'canplaythrough');
            };
            if (response && typeof response.arrayBuffer === 'function') {
                Promise.resolve().then(function () {
                    return response.arrayBuffer();
                }).then(function (buffer) {
                    var duration = NaN;
                    try {
                        duration = parseDuration(new Uint8Array(buffer));
                    }
                    catch (error) { }
                    finish(duration);
                }, function () {
                    finish(NaN);
                });
            }
            else {
                finish(NaN);
            }
        }, function () {
            if (STATE.get(media) !== url) {
                return;
            }
            fire(selected.node, 'error');
        });
    };
})();
