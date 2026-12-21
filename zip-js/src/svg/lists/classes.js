(function () {
    'use strict';
    globalThis.__zipSvgInterfaceNamed('SVGLengthList');
    globalThis.__zipSvgInterfaceNamed('SVGNumberList');
    globalThis.__zipSvgInterfaceNamed('SVGPointList');
    globalThis.__zipSvgInterfaceNamed('SVGStringList');
    globalThis.__zipSvgInterfaceNamed('SVGTransformList');
    var formatNumber = function (value) {
        return globalThis.__zipSvgFormatNumber(value);
    };
    var parseNumber = function (text) {
        return globalThis.__zipSvgParseNumber(text);
    };
    function domError(name, message) {
        return new globalThis.DOMException(message, name);
    }
    function throwReadOnly() {
        throw domError('NoModificationAllowedError', 'The list is read only.');
    }
    function throwIndex() {
        throw domError('IndexSizeError', 'The index is outside the list.');
    }
    function toIndex(value) {
        var number = Number(value);
        if (!Number.isFinite(number) || number === 0)
            return 0;
        return Math.trunc(number);
    }
    // ----- Attribute grammars ----------------------------------------------
    function tokens(raw) {
        if (raw === null || raw === undefined)
            return [];
        var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
        if (text === '')
            return [];
        return text.split(/[\s,]+/);
    }
    function parseNumberList(raw) {
        var parts = tokens(raw);
        var values = [];
        for (var index = 0; index < parts.length; index++) {
            var value = parseNumber(parts[index]);
            if (value === null)
                return [];
            values.push(value);
        }
        return values;
    }
    function parseLengthList(raw) {
        var parts = tokens(raw);
        var values = [];
        for (var index = 0; index < parts.length; index++) {
            var value = globalThis.__zipSvgParseLength(parts[index]);
            if (value === null)
                return [];
            values.push(value);
        }
        return values;
    }
    function parseStringList(raw, attr) {
        if (attr === 'systemLanguage') {
            if (raw === null || raw === undefined)
                return [];
            return String(raw).split(',').map(function (part) {
                return part.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
            });
        }
        return tokens(raw);
    }
    function parsePointList(raw) {
        if (raw === null || raw === undefined)
            return [];
        var text = String(raw);
        var numbers = [];
        var index = 0;
        var length = text.length;
        var lastWasNumber = false;
        var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
        while (index < length) {
            while (index < length && /[\t\n\f\r ]/.test(text[index]))
                index++;
            if (index >= length)
                break;
            if (text[index] === ',') {
                if (!lastWasNumber)
                    return [];
                index++;
                lastWasNumber = false;
                while (index < length && /[\t\n\f\r ]/.test(text[index]))
                    index++;
                if (index >= length)
                    break;
            }
            var match = NUMBER.exec(text.slice(index));
            if (match === null)
                return [];
            var number = Number(match[0]);
            if (!Number.isFinite(number))
                return [];
            numbers.push(number);
            index += match[0].length;
            lastWasNumber = true;
        }
        if (numbers.length % 2 === 1)
            numbers.pop();
        var points = [];
        for (var pair = 0; pair < numbers.length; pair += 2) {
            points.push({ x: numbers[pair], y: numbers[pair + 1] });
        }
        return points;
    }
    function parseTransformList(raw) {
        if (raw === null || raw === undefined)
            return [];
        var text = String(raw);
        var index = 0;
        var length = text.length;
        var result = [];
        var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
        function skipSpace() {
            while (index < length && /[\t\n\f\r ]/.test(text[index]))
                index++;
        }
        skipSpace();
        if (index >= length)
            return [];
        while (index < length) {
            var nameMatch = /^[a-zA-Z]+/.exec(text.slice(index));
            if (nameMatch === null)
                return [];
            var name = nameMatch[0];
            index += name.length;
            skipSpace();
            if (text[index] !== '(')
                return [];
            index++;
            var args = [];
            while (true) {
                skipSpace();
                if (index < length && text[index] === ')') {
                    index++;
                    break;
                }
                if (index < length && text[index] === ',') {
                    index++;
                    skipSpace();
                    continue;
                }
                var numberMatch = NUMBER.exec(text.slice(index));
                if (numberMatch === null)
                    return [];
                var number = Number(numberMatch[0]);
                if (!Number.isFinite(number))
                    return [];
                args.push(number);
                index += numberMatch[0].length;
            }
            var parsed = transformFromFunction(name, args);
            if (parsed === null)
                return [];
            result.push(parsed);
            skipSpace();
            if (index < length && text[index] === ',') {
                index++;
                skipSpace();
                if (index >= length)
                    return [];
            }
        }
        return result;
    }
    function transformFromFunction(name, args) {
        if (name === 'matrix') {
            if (args.length !== 6)
                return null;
            return { type: 1, angle: 0, a: args[0], b: args[1], c: args[2],
                d: args[3], e: args[4], f: args[5] };
        }
        if (name === 'translate') {
            if (args.length !== 1 && args.length !== 2)
                return null;
            var tx = args[0], ty = args.length === 2 ? args[1] : 0;
            return { type: 2, angle: 0, a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
        }
        if (name === 'scale') {
            if (args.length !== 1 && args.length !== 2)
                return null;
            var sx = args[0], sy = args.length === 2 ? args[1] : sx;
            return { type: 3, angle: 0, a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
        }
        if (name === 'rotate') {
            if (args.length !== 1 && args.length !== 3)
                return null;
            var angle = args[0];
            var cx = args.length === 3 ? args[1] : 0;
            var cy = args.length === 3 ? args[2] : 0;
            var radians = angle * Math.PI / 180;
            var cos = Math.cos(radians), sin = Math.sin(radians);
            return { type: 4, angle: angle, a: cos, b: sin, c: -sin, d: cos,
                e: cx - cos * cx + sin * cy, f: cy - sin * cx - cos * cy };
        }
        if (name === 'skewX') {
            if (args.length !== 1)
                return null;
            return { type: 5, angle: args[0], a: 1, b: 0,
                c: Math.tan(args[0] * Math.PI / 180), d: 1, e: 0, f: 0 };
        }
        if (name === 'skewY') {
            if (args.length !== 1)
                return null;
            return { type: 6, angle: args[0], a: 1,
                b: Math.tan(args[0] * Math.PI / 180), c: 0, d: 1, e: 0, f: 0 };
        }
        return null;
    }
    // ----- Item adapters ---------------------------------------------------
    var KINDS = {
        number: {
            parse: parseNumberList,
            constructor: function () { return globalThis.SVGNumber; },
            make: function (value) { return globalThis.__zipSvgMakeNumber(value); },
            write: function (item, value) { globalThis.__zipSvgNumberWriteRaw(item, value); },
            clone: function (item) { return globalThis.__zipSvgNumberClone(item); },
            bind: function (item, guard, changed) {
                globalThis.__zipSvgNumberBind(item, guard, changed);
            },
            format: function (item) {
                return formatNumber(globalThis.__zipSvgNumberRead(item));
            }
        },
        length: {
            parse: parseLengthList,
            constructor: function () { return globalThis.SVGLength; },
            make: function (value) { return globalThis.__zipSvgMakeLength(value); },
            write: function (item, value) { globalThis.__zipSvgLengthWriteRaw(item, value); },
            clone: function (item) { return globalThis.__zipSvgLengthClone(item); },
            bind: function (item, guard, changed) {
                globalThis.__zipSvgLengthBind(item, guard, changed);
            },
            format: function (item) { return String(item.valueAsString); }
        },
        point: {
            parse: parsePointList,
            constructor: function () { return globalThis.SVGPoint; },
            make: function (value) { return globalThis.__zipSvgMakePoint(value.x, value.y); },
            write: function (item, value) { globalThis.__zipSvgPointWriteRaw(item, value); },
            clone: function (item) { return globalThis.__zipSvgPointClone(item); },
            bind: function (item, guard, changed) {
                globalThis.__zipSvgPointBind(item, guard, changed);
            },
            format: function (item) {
                var point = globalThis.__zipSvgPointRead(item);
                return formatNumber(point.x) + ',' + formatNumber(point.y);
            }
        },
        transform: {
            parse: parseTransformList,
            constructor: function () { return globalThis.SVGTransform; },
            make: function (value) {
                var item = globalThis.__zipSvgMakeTransform();
                globalThis.__zipSvgTransformWriteRaw(item, value);
                return item;
            },
            write: function (item, value) { globalThis.__zipSvgTransformWriteRaw(item, value); },
            clone: function (item) { return globalThis.__zipSvgTransformClone(item); },
            bind: function (item, guard, changed) {
                globalThis.__zipSvgTransformBind(item, guard, changed);
            },
            format: function (item) {
                var raw = globalThis.__zipSvgTransformRead(item);
                return 'matrix(' + [raw.a, raw.b, raw.c, raw.d, raw.e, raw.f]
                    .map(formatNumber).join(',') + ')';
            }
        },
        string: {
            parse: parseStringList
        }
    };
    var LIST_STATE = new WeakMap();
    var ATTACHED = new WeakMap();
    var REGISTRY = new WeakMap();
    var CACHE = new WeakMap();
    function listState(list) {
        var state = LIST_STATE.get(list);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    function register(state) {
        if (!state.element || state.registered)
            return;
        var map = REGISTRY.get(state.element);
        if (map === undefined) {
            map = Object.create(null);
            REGISTRY.set(state.element, map);
        }
        var key = state.attr.toLowerCase();
        if (map[key] === undefined)
            map[key] = [];
        map[key].push(state.object);
        state.registered = true;
    }
    function bindItem(state, item) {
        var kind = KINDS[state.kind];
        var guard = state.readonly ? throwReadOnly : null;
        var changed = state.readonly ? null : function () { itemChanged(state, item); };
        kind.bind(item, guard, changed);
        if (state.kind === 'length' && state.element &&
            typeof globalThis.__zipSvgLengthSetContext === 'function') {
            globalThis.__zipSvgLengthSetContext(item, state.element, state.attr);
        }
        ATTACHED.set(item, state);
    }
    function detachItem(state, item) {
        if (state.kind === 'string')
            return;
        KINDS[state.kind].bind(item, null, null);
        ATTACHED.delete(item);
    }
    function serialize(state) {
        if (state.kind === 'string')
            return state.items.join(' ');
        var kind = KINDS[state.kind];
        return state.items.map(kind.format).join(' ');
    }
    function writeList(state) {
        if (!state.element)
            return;
        var text = serialize(state);
        state.lastRaw = text;
        state.element.setAttribute(state.attr, text);
    }
    function itemChanged(state, item) {
        writeList(state);
    }
    function syncIndices(state) {
        var list = state.object;
        var count = state.items.length;
        for (var old = state.indexCount - 1; old >= count; old--) {
            delete list[String(old)];
        }
        for (var index = 0; index < count; index++) {
            if (Object.prototype.hasOwnProperty.call(list, String(index)))
                continue;
            (function (slot) {
                Object.defineProperty(list, String(slot), {
                    configurable: true, enumerable: true,
                    get: function () { return publicGetItem(state.object, slot); },
                    set: function (value) { publicReplaceItem(state.object, value, slot); }
                });
            })(index);
        }
        state.indexCount = count;
    }
    function synchronize(state) {
        if (!state.element)
            return;
        var raw = null;
        if (state.readonly && typeof globalThis.__zipSvgAnimatedValue === 'function') {
            try {
                var animated = globalThis.__zipSvgAnimatedValue(state.element, state.attr);
                if (animated !== null && animated !== undefined)
                    raw = String(animated);
            }
            catch (error) { }
        }
        if (raw === null)
            raw = state.element.getAttribute(state.attr);
        if (raw === state.lastRaw)
            return;
        state.lastRaw = raw;
        var parsed = KINDS[state.kind].parse(raw, state.attr);
        if (state.kind === 'string') {
            state.items = parsed;
            syncIndices(state);
            return;
        }
        var items = state.items;
        var oldCount = items.length;
        var newCount = parsed.length;
        var shared = Math.min(oldCount, newCount);
        for (var index = 0; index < shared; index++) {
            KINDS[state.kind].write(items[index], parsed[index]);
        }
        if (newCount < oldCount) {
            for (var removed = newCount; removed < oldCount; removed++) {
                detachItem(state, items[removed]);
            }
            items.length = newCount;
        }
        else if (newCount > oldCount) {
            for (var added = oldCount; added < newCount; added++) {
                var item = KINDS[state.kind].make(parsed[added]);
                bindItem(state, item);
                items.push(item);
            }
        }
        syncIndices(state);
    }
    function makeList(kind, prototype, element, attr, readonly) {
        var list = Object.create(prototype);
        var state = { kind: kind, object: list,
            element: element || null,
            attr: attr || null, readonly: !!readonly,
            lastRaw: undefined, items: [], indexCount: 0, registered: false };
        LIST_STATE.set(list, state);
        register(state);
        synchronize(state);
        return list;
    }
    function syncList(list) {
        var state = LIST_STATE.get(list);
        if (state !== undefined)
            synchronize(state);
    }
    // ----- Argument conversion and list operations -------------------------
    function convertItem(state, value) {
        var kind = KINDS[state.kind];
        if (state.kind === 'string')
            return String(value);
        var constructor = kind.constructor();
        if (!(value instanceof constructor)) {
            throw new TypeError('The value is not an item of this list.');
        }
        return value;
    }
    function prepareItem(state, value) {
        var item = convertItem(state, value);
        if (state.kind === 'string')
            return item;
        if (ATTACHED.has(item))
            return KINDS[state.kind].clone(item);
        return item;
    }
    function publicGetItem(list, rawIndex) {
        var state = listState(list);
        synchronize(state);
        var index = toIndex(rawIndex);
        if (index < 0 || index >= state.items.length)
            throwIndex();
        return state.items[index];
    }
    function publicClear(list) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        for (var index = 0; index < state.items.length; index++) {
            detachItem(state, state.items[index]);
        }
        state.items = [];
        syncIndices(state);
        writeList(state);
    }
    function publicInitialize(list, value) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        if (arguments.length < 2)
            throw new TypeError('initialize needs 1 argument.');
        var item = prepareItem(state, value);
        for (var index = 0; index < state.items.length; index++) {
            detachItem(state, state.items[index]);
        }
        state.items = [item];
        if (state.kind !== 'string')
            bindItem(state, item);
        syncIndices(state);
        writeList(state);
        return item;
    }
    function publicInsertItemBefore(list, value, rawIndex) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        if (arguments.length < 2)
            throw new TypeError('insertItemBefore needs 1 argument.');
        var item = prepareItem(state, value);
        var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
        if (index < 0)
            index = 0;
        if (index > state.items.length)
            index = state.items.length;
        if (state.kind !== 'string')
            bindItem(state, item);
        state.items.splice(index, 0, item);
        syncIndices(state);
        writeList(state);
        return item;
    }
    function publicReplaceItem(list, value, rawIndex) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        if (arguments.length < 2)
            throw new TypeError('replaceItem needs 1 argument.');
        var item = prepareItem(state, value);
        var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
        if (index < 0 || index >= state.items.length)
            throwIndex();
        var old = state.items[index];
        if (old !== item)
            detachItem(state, old);
        if (state.kind !== 'string')
            bindItem(state, item);
        state.items[index] = item;
        syncIndices(state);
        writeList(state);
        return item;
    }
    function publicRemoveItem(list, rawIndex) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        var index = toIndex(arguments.length >= 2 ? rawIndex : 0);
        if (index < 0 || index >= state.items.length)
            throwIndex();
        var removed = state.items.splice(index, 1)[0];
        detachItem(state, removed);
        syncIndices(state);
        writeList(state);
        return removed;
    }
    function publicAppendItem(list, value) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        if (arguments.length < 2)
            throw new TypeError('appendItem needs 1 argument.');
        var item = prepareItem(state, value);
        if (state.kind !== 'string')
            bindItem(state, item);
        state.items.push(item);
        syncIndices(state);
        writeList(state);
        return item;
    }
    function publicConsolidate(list) {
        var state = listState(list);
        synchronize(state);
        if (state.readonly)
            throwReadOnly();
        if (state.kind !== 'transform')
            return null;
        if (state.items.length === 0)
            return null;
        var matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        for (var index = 0; index < state.items.length; index++) {
            var raw = globalThis.__zipSvgTransformRead(state.items[index]);
            matrix = {
                a: matrix.a * raw.a + matrix.c * raw.b,
                b: matrix.b * raw.a + matrix.d * raw.b,
                c: matrix.a * raw.c + matrix.c * raw.d,
                d: matrix.b * raw.c + matrix.d * raw.d,
                e: matrix.a * raw.e + matrix.c * raw.f + matrix.e,
                f: matrix.b * raw.e + matrix.d * raw.f + matrix.f
            };
        }
        for (var old = 0; old < state.items.length; old++) {
            detachItem(state, state.items[old]);
        }
        var item = KINDS['transform'].make({ type: 1, angle: 0, a: matrix.a, b: matrix.b,
            c: matrix.c, d: matrix.d, e: matrix.e,
            f: matrix.f });
        bindItem(state, item);
        state.items = [item];
        syncIndices(state);
        writeList(state);
        return item;
    }
    function namedFunction(name, length, body) {
        var wrapper = function () { return body.apply(this, arguments); };
        Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
        Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
        return wrapper;
    }
    function define(target, name, value) {
        if (typeof value === 'function') {
            if (value.name !== name) {
                try {
                    Object.defineProperty(value, 'name', { value: name, configurable: true });
                }
                catch (error) { }
            }
            Object.defineProperty(target, name, {
                value: value, writable: true, enumerable: true, configurable: true
            });
            return;
        }
        Object.defineProperty(target, name, {
            value: value, writable: false, enumerable: true, configurable: false
        });
    }
    function accessor(target, name, read) {
        Object.defineProperty(target, name, {
            configurable: true, enumerable: true,
            get: namedFunction('get ' + name, 0, read)
        });
    }
    function defineListMethods(prototype, kind) {
        accessor(prototype, 'numberOfItems', function () {
            var state = listState(this);
            synchronize(state);
            return state.items.length;
        });
        accessor(prototype, 'length', function () {
            var state = listState(this);
            synchronize(state);
            return state.items.length;
        });
        define(prototype, 'clear', function () { publicClear(this); });
        define(prototype, 'initialize', function (value) {
            if (arguments.length < 1)
                throw new TypeError('initialize needs 1 argument.');
            return publicInitialize(this, value);
        });
        define(prototype, 'getItem', function (index) {
            if (arguments.length < 1)
                throw new TypeError('getItem needs 1 argument.');
            return publicGetItem(this, index);
        });
        define(prototype, 'insertItemBefore', function (value, index) {
            if (arguments.length < 2)
                throw new TypeError('insertItemBefore needs 2 arguments.');
            return publicInsertItemBefore(this, value, index);
        });
        define(prototype, 'replaceItem', function (value, index) {
            if (arguments.length < 2)
                throw new TypeError('replaceItem needs 2 arguments.');
            return publicReplaceItem(this, value, index);
        });
        define(prototype, 'removeItem', function (index) {
            if (arguments.length < 1)
                throw new TypeError('removeItem needs 1 argument.');
            return publicRemoveItem(this, index);
        });
        define(prototype, 'appendItem', function (value) {
            if (arguments.length < 1)
                throw new TypeError('appendItem needs 1 argument.');
            return publicAppendItem(this, value);
        });
        if (kind === 'transform') {
            define(prototype, 'consolidate', function () {
                return publicConsolidate(this);
            });
            define(prototype, 'createSVGTransformFromMatrix', function () {
                listState(this);
                var matrix = arguments.length > 0 ? arguments[0] : undefined;
                return globalThis.__zipSvgMakeTransform(matrix);
            });
        }
    }
    defineListMethods(globalThis.SVGLengthList.prototype, 'length');
    defineListMethods(globalThis.SVGNumberList.prototype, 'number');
    defineListMethods(globalThis.SVGPointList.prototype, 'point');
    defineListMethods(globalThis.SVGStringList.prototype, 'string');
    defineListMethods(globalThis.SVGTransformList.prototype, 'transform');
    // ----- Reflected list properties ---------------------------------------
    function cacheFor(object, key, make) {
        var map = CACHE.get(object);
        if (map === undefined) {
            map = Object.create(null);
            CACHE.set(object, map);
        }
        if (map[key] === undefined)
            map[key] = make();
        return map[key];
    }
    var ANIMATED_LIST_STATE = new WeakMap();
    function installAnimatedList(prototype, kind, listPrototype) {
        accessor(prototype, 'baseVal', function () {
            var state = ANIMATED_LIST_STATE.get(this);
            synchronize(LIST_STATE.get(state.base));
            return state.base;
        });
        accessor(prototype, 'animVal', function () {
            var state = ANIMATED_LIST_STATE.get(this);
            synchronize(LIST_STATE.get(state.anim));
            return state.anim;
        });
        return function (element, attr) {
            var map = CACHE.get(element);
            var key = 'animated:' + kind + ':' + attr;
            if (map !== undefined && map[key] !== undefined)
                return map[key];
            var wrapper = Object.create(prototype);
            var base = makeList(kind, listPrototype, element, attr, false);
            var anim = makeList(kind, listPrototype, element, attr, true);
            ANIMATED_LIST_STATE.set(wrapper, { base: base, anim: anim });
            return cacheFor(element, key, function () { return wrapper; });
        };
    }
    globalThis.__zipSvgAnimatedLengthList = installAnimatedList(globalThis.SVGAnimatedLengthList.prototype, 'length', globalThis.SVGLengthList.prototype);
    globalThis.__zipSvgAnimatedNumberList = installAnimatedList(globalThis.SVGAnimatedNumberList.prototype, 'number', globalThis.SVGNumberList.prototype);
    globalThis.__zipSvgAnimatedTransformList = installAnimatedList(globalThis.SVGAnimatedTransformList.prototype, 'transform', globalThis.SVGTransformList.prototype);
    globalThis.__zipSvgPointList = function (element, attr) {
        return cacheFor(element, 'points:' + attr, function () {
            return makeList('point', globalThis.SVGPointList.prototype, element, attr, false);
        });
    };
    globalThis.__zipSvgAnimatedPointList = function (element, attr) {
        return cacheFor(element, 'animatedPoints:' + attr, function () {
            return makeList('point', globalThis.SVGPointList.prototype, element, attr, true);
        });
    };
    globalThis.__zipSvgStringList = function (element, attr) {
        return cacheFor(element, 'stringList:' + attr, function () {
            return makeList('string', globalThis.SVGStringList.prototype, element, attr, false);
        });
    };
    globalThis.__zipSvgSyncList = syncList;
    globalThis.__zipSvgAttributeChanged = function (element, name) {
        var map = REGISTRY.get(element);
        if (map === undefined)
            return;
        var lists = map[String(name).toLowerCase()];
        if (lists === undefined)
            return;
        var copy = lists.slice();
        for (var index = 0; index < copy.length; index++) {
            synchronize(LIST_STATE.get(copy[index]));
        }
    };
})();
