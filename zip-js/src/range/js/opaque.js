(function () {
    'use strict';
    if (globalThis.__zipOpaqueRanges === true) {
        return;
    }
    globalThis.__zipOpaqueRanges = true;
    var elementProto = globalThis.Element.prototype;
    var rangeProto = globalThis.Range.prototype;
    var staticProto = globalThis.StaticRange === undefined
        ? null
        : globalThis.StaticRange.prototype;
    // The two range kinds share one interface, as the DOM standard says.
    function AbstractRange() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(AbstractRange.prototype, Symbol.toStringTag, {
        value: 'AbstractRange', configurable: true
    });
    ['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (name) {
        Object.defineProperty(AbstractRange.prototype, name, {
            get: function () { return undefined; }, configurable: true
        });
    });
    Object.defineProperty(AbstractRange.prototype, 'collapsed', {
        get: function () { return this.startOffset === this.endOffset; },
        configurable: true
    });
    globalThis.AbstractRange = AbstractRange;
    if (Object.getPrototypeOf(rangeProto) !== AbstractRange.prototype) {
        Object.setPrototypeOf(rangeProto, AbstractRange.prototype);
    }
    if (staticProto !== null && Object.getPrototypeOf(staticProto) !== AbstractRange.prototype) {
        Object.setPrototypeOf(staticProto, AbstractRange.prototype);
    }
    // The input types that carry a selection, from the HTML standard.
    var TYPES = ['text', 'search', 'url', 'tel', 'password'];
    var ELEMENT_RANGES = new WeakMap();
    function controlType(element) {
        var local = element.localName;
        if (local === 'textarea') {
            return 'textarea';
        }
        if (local !== 'input') {
            return null;
        }
        var type = element.type;
        type = type === undefined || type === null ? 'text' : String(type).toLowerCase();
        return TYPES.indexOf(type) >= 0 ? type : null;
    }
    function lengthOf(element) {
        var value = element.value;
        return value === undefined || value === null ? 0 : String(value).length;
    }
    function toIndex(value) {
        var index = Math.floor(Number(value));
        if (index !== index || index < 0) {
            return 0;
        }
        return index;
    }
    function rangesOf(element) {
        var list = ELEMENT_RANGES.get(element);
        if (list === undefined) {
            list = [];
            ELEMENT_RANGES.set(element, list);
        }
        return list;
    }
    // Drops a range from its control and puts it back at the empty value.
    function forget(range) {
        range.__element = null;
        range.__start = 0;
        range.__end = 0;
    }
    // Reads the state of the control the range measures, and disconnects the
    // range when that control is gone, adopted or no longer a text control.
    function refresh(range) {
        var element = range.__element;
        if (element === null || element === undefined) {
            return;
        }
        if (element.ownerDocument !== range.__document ||
            (range.__connected && element.isConnected !== true)) {
            forget(range);
            return;
        }
        if (controlType(element) !== range.__type) {
            forget(range);
            return;
        }
        var length = lengthOf(element);
        if (range.__start > length) {
            range.__start = length;
        }
        if (range.__end > length) {
            range.__end = length;
        }
    }
    function OpaqueRange() {
        throw new TypeError('Illegal constructor');
    }
    Object.setPrototypeOf(OpaqueRange.prototype, AbstractRange.prototype);
    Object.defineProperty(OpaqueRange.prototype, Symbol.toStringTag, {
        value: 'OpaqueRange', configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'startContainer', {
        get: function () { return undefined; }, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'endContainer', {
        get: function () { return undefined; }, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'startOffset', {
        get: function () { refresh(this); return this.__start; }, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'endOffset', {
        get: function () { refresh(this); return this.__end; }, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'collapsed', {
        get: function () { refresh(this); return this.__start === this.__end; },
        configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'disconnect', {
        value: function () { forget(this); },
        writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'getClientRects', {
        value: function () { return []; },
        writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(OpaqueRange.prototype, 'getBoundingClientRect', {
        value: function () {
            return {
                x: 0, y: 0, width: 0, height: 0,
                top: 0, right: 0, bottom: 0, left: 0
            };
        },
        writable: true, enumerable: true, configurable: true
    });
    globalThis.OpaqueRange = OpaqueRange;
    Object.defineProperty(elementProto, 'createValueRange', {
        value: function createValueRange(start, end) {
            if (this === null || typeof this !== 'object') {
                throw new TypeError('Illegal invocation');
            }
            var type = controlType(this);
            if (type === null) {
                throw new DOMException('The element has no value range.', 'NotSupportedError');
            }
            var length = lengthOf(this);
            var first = toIndex(start === undefined ? 0 : start);
            var last = toIndex(end === undefined ? first : end);
            if (first > length || last > length) {
                throw new DOMException('The offset is past the end of the value.', 'IndexSizeError');
            }
            if (last < first) {
                last = first;
            }
            var range = Object.create(OpaqueRange.prototype);
            range.__element = this;
            range.__start = first;
            range.__end = last;
            range.__document = this.ownerDocument;
            range.__type = type;
            range.__connected = this.isConnected === true;
            rangesOf(this).push(range);
            return range;
        },
        writable: true, enumerable: true, configurable: true
    });
    var valueDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'value');
    var readValue = valueDescriptor !== undefined && typeof valueDescriptor.get === 'function'
        ? function (element) { return valueDescriptor.get.call(element); }
        : function () { return undefined; };
    // A `value` assignment replaces the whole text of the control.
    function collapsedByValue(element) {
        var list = ELEMENT_RANGES.get(element);
        if (list === undefined) {
            return;
        }
        for (var index = 0; index < list.length; index += 1) {
            forget(list[index]);
        }
    }
    // An offset that sits after the replaced segment shifts by the net delta, and
    // one that sits inside it moves to the start of the segment, as a data change
    // moves the boundary point of a `Range`.
    function shifted(offset, start, oldEnd, delta) {
        if (offset > oldEnd) {
            return offset + delta;
        }
        if (offset > start) {
            return start;
        }
        return offset;
    }
    function moved(element, before, after) {
        var list = ELEMENT_RANGES.get(element);
        if (list === undefined) {
            return;
        }
        var shorter = before.length < after.length ? before.length : after.length;
        var start = 0;
        while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) {
            start += 1;
        }
        var tail = 0;
        while (tail < shorter - start &&
            before.charCodeAt(before.length - 1 - tail) ===
                after.charCodeAt(after.length - 1 - tail)) {
            tail += 1;
        }
        var oldEnd = before.length - tail;
        var delta = (after.length - tail) - oldEnd;
        for (var index = 0; index < list.length; index += 1) {
            var range = list[index];
            if (range.__element === null) {
                continue;
            }
            range.__start = shifted(range.__start, start, oldEnd, delta);
            range.__end = shifted(range.__end, start, oldEnd, delta);
        }
    }
    if (valueDescriptor !== undefined && typeof valueDescriptor.set === 'function') {
        Object.defineProperty(elementProto, 'value', {
            get: valueDescriptor.get,
            set: function (value) {
                var before = readValue(this);
                valueDescriptor.set.call(this, value);
                var after = readValue(this);
                if (before !== after) {
                    collapsedByValue(this);
                }
            },
            enumerable: valueDescriptor.enumerable,
            configurable: true
        });
    }
    var textDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'setRangeText');
    if (textDescriptor !== undefined && typeof textDescriptor.value === 'function') {
        var setRangeText = textDescriptor.value;
        Object.defineProperty(elementProto, 'setRangeText', {
            value: function () {
                var before = readValue(this);
                var result = setRangeText.apply(this, arguments);
                var after = readValue(this);
                if (typeof before === 'string' && typeof after === 'string' && before !== after) {
                    moved(this, before, after);
                }
                return result;
            },
            writable: textDescriptor.writable,
            enumerable: textDescriptor.enumerable,
            configurable: true
        });
    }
    // Highlights and the CSS.highlights registry.
    var HIGHLIGHT_RANGES = new WeakMap();
    function Highlight() {
        if (!(this instanceof Highlight)) {
            throw new TypeError("Failed to construct 'Highlight': constructor requires 'new'.");
        }
        var ranges = new Set();
        for (var index = 0; index < arguments.length; index++) {
            var range = arguments[index];
            if (!(range instanceof AbstractRange)) {
                throw new TypeError('The value is not an AbstractRange');
            }
            ranges.add(range);
        }
        HIGHLIGHT_RANGES.set(this, ranges);
    }
    function highlightSet(highlight) {
        var set = HIGHLIGHT_RANGES.get(highlight);
        if (set === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return set;
    }
    Object.defineProperty(Highlight.prototype, Symbol.toStringTag, {
        value: 'Highlight', configurable: true
    });
    Object.defineProperty(Highlight.prototype, 'size', {
        get: function () { return highlightSet(this).size; },
        configurable: true
    });
    Highlight.prototype.add = function (range) {
        if (!(range instanceof AbstractRange)) {
            throw new TypeError('The value is not an AbstractRange');
        }
        highlightSet(this).add(range);
        return this;
    };
    Highlight.prototype.delete = function (range) {
        return highlightSet(this).delete(range);
    };
    Highlight.prototype.has = function (range) {
        return highlightSet(this).has(range);
    };
    Highlight.prototype.clear = function () {
        highlightSet(this).clear();
    };
    Highlight.prototype.forEach = function (callback, thisArg) {
        highlightSet(this).forEach(callback, thisArg);
    };
    Highlight.prototype.values = function () {
        return highlightSet(this).values();
    };
    Highlight.prototype.keys = function () {
        return highlightSet(this).keys();
    };
    Highlight.prototype.entries = function () {
        return highlightSet(this).entries();
    };
    Highlight.prototype[Symbol.iterator] = Highlight.prototype.values;
    globalThis.Highlight = Highlight;
    function HighlightRegistry() {
        throw new TypeError('Illegal constructor');
    }
    var HIGHLIGHTS = new Map();
    Object.defineProperty(HighlightRegistry.prototype, Symbol.toStringTag, {
        value: 'HighlightRegistry', configurable: true
    });
    Object.defineProperty(HighlightRegistry.prototype, 'size', {
        get: function () { return HIGHLIGHTS.size; },
        configurable: true
    });
    HighlightRegistry.prototype.set = function (name, highlight) {
        if (!(highlight instanceof Highlight)) {
            throw new TypeError('The value is not a Highlight');
        }
        HIGHLIGHTS.set(String(name), highlight);
        return this;
    };
    HighlightRegistry.prototype.clear = function () { HIGHLIGHTS.clear(); };
    HighlightRegistry.prototype.delete = function (name) {
        return HIGHLIGHTS.delete(String(name));
    };
    HighlightRegistry.prototype.get = function (name) {
        return HIGHLIGHTS.get(String(name));
    };
    HighlightRegistry.prototype.has = function (name) {
        return HIGHLIGHTS.has(String(name));
    };
    HighlightRegistry.prototype.forEach = function (callback, thisArg) {
        HIGHLIGHTS.forEach(function (highlight, name) {
            callback.call(thisArg, highlight, name, this);
        }, this);
    };
    HighlightRegistry.prototype.keys = function () { return HIGHLIGHTS.keys(); };
    HighlightRegistry.prototype.values = function () { return HIGHLIGHTS.values(); };
    HighlightRegistry.prototype.entries = function () { return HIGHLIGHTS.entries(); };
    HighlightRegistry.prototype[Symbol.iterator] = HighlightRegistry.prototype.entries;
    HighlightRegistry.prototype.highlightsFromPoint = function () { return []; };
    globalThis.HighlightRegistry = HighlightRegistry;
    if (globalThis.CSS === undefined || globalThis.CSS === null) {
        globalThis.CSS = {};
    }
    if (globalThis.CSS.highlights === undefined) {
        Object.defineProperty(globalThis.CSS, 'highlights', {
            value: Object.create(HighlightRegistry.prototype),
            writable: true, enumerable: true, configurable: true
        });
    }
})();
