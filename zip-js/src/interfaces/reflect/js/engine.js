(function () {
    'use strict';
    if (globalThis.__zipReflectInstalled === true) {
        return;
    }
    globalThis.__zipReflectInstalled = true;
    var TABLE = globalThis.__zipReflectTable;
    delete globalThis.__zipReflectTable;
    // The hidden attribute bridges of `attrs`: a reflected write never calls a
    // page method, so an overridden `getAttribute` or `setAttribute` has no
    // effect on the value, and every write still reaches the observers.
    var attrGet = globalThis.__zipAttributeGet;
    var attrGetNS = globalThis.__zipGetAttributeNS;
    var attrSet = globalThis.__zipAttributeSet;
    var reflectBaseAttrSet = attrSet;
    var attrRemove = globalThis.__zipAttributeRemove;
    function writeReflected(element, attr, text) {
        reflectBaseAttrSet(element, attr, text);
        if (typeof globalThis.__zipStyleAttributeSet === 'function') {
            try {
                globalThis.__zipStyleAttributeSet(element, attr, text);
            }
            catch (error) { }
        }
    }
    function getAttr(element, name) {
        // A reflected HTML attribute is the null-namespace one, for the same
        // reason a namespaced `style` or `slot` stays out of the HTML property.
        var value = typeof attrGetNS === 'function'
            ? attrGetNS(element, '', name)
            : attrGet(element, name, false);
        return value === undefined ? null : value;
    }
    var XHTML = 'http://www.w3.org/1999/xhtml';
    var MAX_INT = 2147483647;
    var MIN_INT = -2147483648;
    // The attributes every HTML element reflects.
    var COMMON = {
        title: 's',
        lang: 's',
        dir: { t: 'e', k: ['ltr', 'rtl', 'auto'] },
        className: { t: 's', a: 'class' },
        autofocus: 'b',
        hidden: 'b',
        inert: 'b',
        accessKey: { t: 's', a: 'accesskey' },
        tabIndex: { t: 'i', d: -1 }
    };
    // ARIA reflection: an enumerated attribute of the tentative ARIA model,
    // and the nullable strings of the rest of the ARIA state.
    var ARIA = {
        role: { t: 'S', a: 'role' },
        ariaAtomic: { t: 'e', d: null, k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-atomic' },
        ariaAutoComplete: { t: 'e', d: 'none', k: ['inline', 'list', 'both', 'none'],
            i: 'none', q: 1, a: 'aria-autocomplete' },
        ariaBrailleLabel: { t: 'S', a: 'aria-braillelabel' },
        ariaBrailleRoleDescription: { t: 'S', a: 'aria-brailleroledescription' },
        ariaBusy: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-busy' },
        ariaChecked: { t: 'e', d: null, k: ['true', 'false', 'mixed'], i: null,
            nc: { '': null }, q: 1, a: 'aria-checked' },
        ariaColCount: { t: 'S', a: 'aria-colcount' },
        ariaColIndex: { t: 'S', a: 'aria-colindex' },
        ariaColIndexText: { t: 'S', a: 'aria-colindextext' },
        ariaColSpan: { t: 'S', a: 'aria-colspan' },
        ariaCurrent: { t: 'e', d: 'false',
            k: ['page', 'step', 'location', 'date', 'time', 'true', 'false'],
            i: 'true', nc: { '': 'false' }, q: 1, a: 'aria-current' },
        ariaDescription: { t: 'S', a: 'aria-description' },
        ariaDisabled: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-disabled' },
        ariaExpanded: { t: 'e', d: null, k: ['true', 'false'], i: null,
            nc: { '': null }, q: 1, a: 'aria-expanded' },
        ariaHasPopup: { t: 'e', d: null,
            k: ['true', 'false', 'menu', 'dialog', 'listbox', 'tree', 'grid'],
            i: 'false', q: 1, a: 'aria-haspopup' },
        ariaHidden: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-hidden' },
        ariaInvalid: { t: 'e', d: 'false', k: ['true', 'false', 'spelling', 'grammar'],
            i: 'true', nc: { '': 'false' }, q: 1, a: 'aria-invalid' },
        ariaKeyShortcuts: { t: 'S', a: 'aria-keyshortcuts' },
        ariaLabel: { t: 'S', a: 'aria-label' },
        ariaLevel: { t: 'S', a: 'aria-level' },
        ariaLive: { t: 'e', d: 'off', k: ['polite', 'assertive', 'off'], i: 'off',
            q: 1, a: 'aria-live' },
        ariaModal: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-modal' },
        ariaMultiLine: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-multiline' },
        ariaMultiSelectable: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-multiselectable' },
        ariaOrientation: { t: 'e', d: null, k: ['horizontal', 'vertical'], i: null,
            nc: { '': null }, q: 1, a: 'aria-orientation' },
        ariaPlaceholder: { t: 'S', a: 'aria-placeholder' },
        ariaPosInSet: { t: 'S', a: 'aria-posinset' },
        ariaPressed: { t: 'e', d: null, k: ['true', 'false', 'mixed'], i: null,
            nc: { '': null }, q: 1, a: 'aria-pressed' },
        ariaReadOnly: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-readonly' },
        ariaRelevant: { t: 'S', a: 'aria-relevant' },
        ariaRequired: { t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
            nc: { '': 'false' }, q: 1, a: 'aria-required' },
        ariaRoleDescription: { t: 'S', a: 'aria-roledescription' },
        ariaRowCount: { t: 'S', a: 'aria-rowcount' },
        ariaRowIndex: { t: 'S', a: 'aria-rowindex' },
        ariaRowIndexText: { t: 'S', a: 'aria-rowindextext' },
        ariaRowSpan: { t: 'S', a: 'aria-rowspan' },
        ariaSelected: { t: 'e', d: null, k: ['true', 'false'], i: null,
            nc: { '': null }, q: 1, a: 'aria-selected' },
        ariaSetSize: { t: 'S', a: 'aria-setsize' },
        ariaSort: { t: 'e', d: 'none', k: ['ascending', 'descending', 'other', 'none'],
            i: 'none', q: 1, a: 'aria-sort' },
        ariaValueMax: { t: 'S', a: 'aria-valuemax' },
        ariaValueMin: { t: 'S', a: 'aria-valuemin' },
        ariaValueNow: { t: 'S', a: 'aria-valuenow' },
        ariaValueText: { t: 'S', a: 'aria-valuetext' }
    };
    for (var ariaName in ARIA)
        COMMON[ariaName] = ARIA[ariaName];
    for (var tagName in TABLE) {
        var row = TABLE[tagName];
        for (var commonName in COMMON) {
            if (row[commonName] === undefined)
                row[commonName] = COMMON[commonName];
        }
    }
    // `form.action` and `formAction` of a button or an input report the URL of
    // the document when the attribute is absent or empty.
    TABLE['form']['action'] = { t: 'u', fb: 1 };
    TABLE['input']['formAction'] = { t: 'u', fb: 1 };
    TABLE['button']['formAction'] = { t: 'u', fb: 1 };
    function asciiLower(text) {
        return String(text).replace(/[A-Z]/g, function (character) {
            return String.fromCharCode(character.charCodeAt(0) + 32);
        });
    }
    // The rules for parsing signed integers. Zero carries no sign (`-0` reads as
    // zero), as the standard says.
    function parseInteger(text) {
        var input = String(text);
        var position = 0;
        var sign = 1;
        while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
            position++;
        }
        if (position >= input.length)
            return null;
        if (input.charAt(position) === '-') {
            sign = -1;
            position++;
        }
        else if (input.charAt(position) === '+') {
            position++;
        }
        if (position >= input.length || !/^[0-9]$/.test(input.charAt(position))) {
            return null;
        }
        var value = 0;
        while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
            value = value * 10 + (input.charCodeAt(position) - 48);
            position++;
        }
        if (value === 0)
            return 0;
        return sign * value;
    }
    function parseNonnegative(text) {
        var value = parseInteger(text);
        if (value === null || value < 0)
            return null;
        return value;
    }
    // The rules for parsing floating point numbers: ASCII whitespace, a sign, a
    // mantissa and an optional exponent. A failure gives null.
    function parseFloating(text) {
        var input = String(text);
        var position = 0;
        var value = 1;
        var divisor = 1;
        var exponent = 1;
        while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
            position++;
        }
        if (position >= input.length)
            return null;
        if (input.charAt(position) === '-') {
            value = -1;
            divisor = -1;
            position++;
        }
        else if (input.charAt(position) === '+') {
            position++;
        }
        if (position >= input.length)
            return null;
        if (input.charAt(position) === '.' && position + 1 < input.length &&
            /^[0-9]$/.test(input.charAt(position + 1))) {
            value = 0;
        }
        else if (!/^[0-9]$/.test(input.charAt(position))) {
            return null;
        }
        else {
            var whole = 0;
            while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
                whole = whole * 10 + (input.charCodeAt(position) - 48);
                position++;
            }
            value *= whole;
        }
        if (position < input.length && input.charAt(position) === '.') {
            position++;
            while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
                divisor *= 10;
                value += (input.charCodeAt(position) - 48) / divisor;
                position++;
            }
        }
        if (position < input.length &&
            (input.charAt(position) === 'e' || input.charAt(position) === 'E')) {
            position++;
            if (position < input.length) {
                if (input.charAt(position) === '-') {
                    exponent = -1;
                    position++;
                }
                else if (input.charAt(position) === '+') {
                    position++;
                }
                if (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
                    var digits = 0;
                    while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
                        digits = digits * 10 + (input.charCodeAt(position) - 48);
                        position++;
                    }
                    exponent *= digits;
                    value *= Math.pow(10, exponent);
                }
            }
        }
        if (!isFinite(value))
            return null;
        if (value === 0)
            return 0;
        return value;
    }
    // The WebIDL conversion to a signed 32-bit integer.
    function toLong(value) {
        var number = Number(value);
        if (!isFinite(number) || number !== number)
            return 0;
        number = number < 0 ? Math.ceil(number) : Math.floor(number);
        number = number % 4294967296;
        if (number >= 2147483648)
            number -= 4294967296;
        if (number < -2147483648)
            number += 4294967296;
        return number === 0 ? 0 : number;
    }
    // The WebIDL conversion to an unsigned 32-bit integer.
    function toUnsignedLong(value) {
        var number = Number(value);
        if (number !== number || number === 0 || !isFinite(number))
            return 0;
        number = number < 0 ? Math.ceil(number) : Math.floor(number);
        number = number % 4294967296;
        if (number < 0)
            number += 4294967296;
        return number;
    }
    function documentBase(element) {
        var doc = element.ownerDocument;
        if (doc === null || doc === undefined)
            doc = globalThis.document;
        if (doc !== null && doc !== undefined) {
            try {
                if (typeof doc.baseURI === 'string' && doc.baseURI !== '')
                    return doc.baseURI;
            }
            catch (error) { }
            try {
                if (typeof doc.URL === 'string' && doc.URL !== '')
                    return doc.URL;
            }
            catch (error) { }
        }
        var location = globalThis.location;
        if (location !== null && typeof location === 'object' &&
            typeof location.href === 'string' && location.href !== '') {
            return location.href;
        }
        return 'about:blank';
    }
    function documentUrl(element) {
        var doc = element.ownerDocument;
        if (doc === null || doc === undefined)
            doc = globalThis.document;
        if (doc !== null && doc !== undefined) {
            try {
                if (typeof doc.URL === 'string' && doc.URL !== '')
                    return doc.URL;
            }
            catch (error) { }
        }
        return documentBase(element);
    }
    function resolveValue(element, text) {
        var base = documentBase(element);
        try {
            if (typeof URL === 'function')
                return new URL(text, base).href;
        }
        catch (error) { }
        return text;
    }
    // The value of an enumerated attribute: the matching keyword in its
    // canonical case, or the invalid value default mapped through `nonCanon`.
    // The comparison is ASCII case-insensitive only, as the standard says.
    function enumValue(spec, text) {
        var keywords = spec.k;
        var lowered = asciiLower(text);
        var match = null;
        for (var index = 0; index < keywords.length; index++) {
            if (asciiLower(keywords[index]) === lowered) {
                match = keywords[index];
                break;
            }
        }
        var result = match !== null ? match : (spec.i !== undefined ? spec.i : (spec.d !== undefined ? spec.d : ''));
        if (result !== null && typeof result === 'object') {
            return keywords.length > 0 ? keywords[keywords.length - 1] : '';
        }
        if (typeof result !== 'string')
            return null;
        if (spec.nc !== undefined && spec.nc !== null && spec.nc[result] !== undefined) {
            return spec.nc[result];
        }
        return result;
    }
    var PREVIOUS = {};
    // A nonce lives in an internal slot: the IDL setter never writes the
    // content attribute, so the attribute keeps the value of the markup.
    var NONCE = new WeakMap();
    function nonceRead(element) {
        if (NONCE.has(element))
            return NONCE.get(element);
        var raw = getAttr(element, 'nonce');
        return raw === null ? '' : String(raw);
    }
    globalThis.__zipHideNonceElement = function (element) {
        if (element === null || typeof element !== 'object' || element.nodeType !== 1)
            return;
        var doc = element.ownerDocument;
        if (!doc || doc.__zipCSPHasHeaderPolicy !== true)
            return;
        var raw = getAttr(element, 'nonce');
        if (raw === null)
            return;
        if (String(raw) === '' && NONCE.has(element))
            return;
        var value = String(raw);
        writeReflected(element, 'nonce', '');
        NONCE.set(element, value);
    };
    globalThis.__zipSyncNonceFromAttribute = function (element) {
        if (element === null || typeof element !== 'object' || element.nodeType !== 1)
            return;
        var raw = getAttr(element, 'nonce');
        NONCE.set(element, raw === null ? '' : String(raw));
    };
    globalThis.__zipCopyNonce = function (source, copy) {
        if (source !== null && typeof source === 'object' && copy !== null &&
            typeof copy === 'object' && NONCE.has(source)) {
            NONCE.set(copy, NONCE.get(source));
        }
    };
    // A nullable enumerated attribute that the page set to null or undefined
    // answers null, even when its missing value default is a keyword.
    var ENUM_NULL = new WeakMap();
    function nullMarked(element, name) {
        var marked = ENUM_NULL.get(element);
        return marked !== undefined && marked[name] === true;
    }
    function markNull(element, name) {
        var marked = ENUM_NULL.get(element);
        if (marked === undefined) {
            marked = Object.create(null);
            ENUM_NULL.set(element, marked);
        }
        marked[name] = true;
    }
    function clearNull(element, name) {
        var marked = ENUM_NULL.get(element);
        if (marked !== undefined)
            delete marked[name];
    }
    // An HTML content attribute name is lowercase.
    function contentName(name, spec) {
        return (spec.a !== undefined ? spec.a : name).toLowerCase();
    }
    function reflectRead(element, name, spec) {
        if (typeof spec === 'string')
            spec = { t: spec };
        if (name === 'nonce' && NONCE.has(element)) {
            return NONCE.get(element);
        }
        if (spec.c === 1) {
            var previous = PREVIOUS[name];
            if (previous !== null && previous !== undefined && typeof previous.get === 'function') {
                var custom = previous.get.call(element);
                if (custom !== undefined)
                    return custom;
            }
        }
        var kind = spec.t;
        var attr = contentName(name, spec);
        // `hidden` keeps `until-found`: the boolean rule would drop it.
        if (name === 'hidden') {
            var hidden = getAttr(element, 'hidden');
            if (hidden !== null && asciiLower(String(hidden)) === 'until-found') {
                return 'until-found';
            }
        }
        var raw = getAttr(element, attr);
        if (kind === 's' || kind === 's0') {
            return raw === null ? '' : String(raw);
        }
        if (kind === 'S') {
            return raw === null ? null : String(raw);
        }
        if (kind === 'u') {
            if (raw === null || (spec.fb === 1 && String(raw) === '')) {
                return spec.fb === 1 ? documentUrl(element) : '';
            }
            return resolveValue(element, String(raw));
        }
        if (kind === 'b') {
            return raw !== null;
        }
        if (kind === 'e') {
            if (raw === null) {
                if (spec.q === 1 && nullMarked(element, name))
                    return null;
                var fallback = spec.d !== undefined ? spec.d : '';
                if (fallback === null)
                    return null;
                if (typeof fallback === 'object') {
                    return spec.k.length > 0 ? spec.k[spec.k.length - 1] : '';
                }
                if (typeof fallback === 'string' && spec.nc !== undefined && spec.nc !== null && spec.nc[fallback] !== undefined) {
                    return spec.nc[fallback];
                }
                return fallback;
            }
            clearNull(element, name);
            return enumValue(spec, String(raw));
        }
        if (kind === 'i') {
            var parsed = raw === null ? null : parseInteger(raw);
            if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
                return spec.d !== undefined ? spec.d : 0;
            }
            return parsed;
        }
        if (kind === 'I') {
            var parsed = raw === null ? null : parseNonnegative(raw);
            if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
                return spec.d !== undefined ? spec.d : -1;
            }
            return parsed;
        }
        if (kind === 'n') {
            var parsed = raw === null ? null : parseNonnegative(raw);
            if (parsed === null || parsed > MAX_INT) {
                return spec.d !== undefined ? spec.d : 0;
            }
            return parsed;
        }
        if (kind === 'N') {
            var parsed = raw === null ? null : parseNonnegative(raw);
            if (parsed === null || parsed < 1 || parsed > MAX_INT) {
                return spec.d !== undefined ? spec.d : 1;
            }
            return parsed;
        }
        if (kind === 'F') {
            var parsed = raw === null ? null : parseNonnegative(raw);
            var fallback = spec.d !== undefined ? spec.d : 1;
            if (parsed === null || parsed < 1 || parsed > MAX_INT)
                return fallback;
            return parsed;
        }
        if (kind === 'c') {
            var parsed = raw === null ? null : parseNonnegative(raw);
            if (parsed === null)
                return spec.d !== undefined ? spec.d : spec.lo;
            if (parsed < spec.lo)
                return spec.lo;
            if (parsed > spec.hi)
                return spec.hi;
            return parsed;
        }
        if (kind === 'd') {
            var parsed = raw === null ? null : parseFloating(raw);
            if (parsed === null)
                return spec.d !== undefined ? spec.d : 0;
            return parsed;
        }
        if (kind === 'p') {
            var parsed = raw === null ? null : parseFloating(raw);
            var fallback = spec.d !== undefined ? spec.d : 0;
            if (parsed === null || parsed <= 0)
                return fallback;
            return parsed;
        }
        return undefined;
    }
    function reflectWrite(element, name, spec, value) {
        if (typeof spec === 'string')
            spec = { t: spec };
        if (name === 'nonce') {
            NONCE.set(element, String(value));
            return;
        }
        var kind = spec.t;
        var attr = contentName(name, spec);
        if (name === 'hidden' && typeof value === 'string' && asciiLower(value) === 'until-found') {
            writeReflected(element, 'hidden', 'until-found');
            return;
        }
        if (kind === 's' || kind === 's0') {
            var text;
            if (value === null)
                text = kind === 's0' ? '' : 'null';
            else
                text = String(value);
            writeReflected(element, attr, text);
            return;
        }
        if (kind === 'S') {
            if (value === null || value === undefined) {
                attrRemove(element, attr, false);
                return;
            }
            writeReflected(element, attr, String(value));
            return;
        }
        if (kind === 'u') {
            writeReflected(element, attr, String(value));
            if (element.localName === 'img' && attr === 'src' &&
                typeof globalThis.__zipImageSourceChanged === 'function') {
                globalThis.__zipImageSourceChanged(element);
            }
            return;
        }
        if (kind === 'b') {
            if (value)
                writeReflected(element, attr, '');
            else
                attrRemove(element, attr, false);
            return;
        }
        if (kind === 'e') {
            if (spec.q === 1 && (value === null || value === undefined)) {
                attrRemove(element, attr, false);
                markNull(element, name);
                return;
            }
            clearNull(element, name);
            writeReflected(element, attr, String(value));
            return;
        }
        if (kind === 'i') {
            writeReflected(element, attr, String(toLong(value)));
            return;
        }
        if (kind === 'I') {
            var number = toLong(value);
            if (number < 0)
                throw new DOMException('The value is negative.', 'IndexSizeError');
            writeReflected(element, attr, String(number));
            return;
        }
        if (kind === 'n') {
            var number = toUnsignedLong(value);
            if (number > MAX_INT)
                number = (spec.d !== undefined ? spec.d : 0);
            writeReflected(element, attr, String(number));
            return;
        }
        if (kind === 'N') {
            var number = toUnsignedLong(value);
            if (number === 0)
                throw new DOMException('The value is zero.', 'IndexSizeError');
            if (number > MAX_INT)
                number = (spec.d !== undefined ? spec.d : 1);
            writeReflected(element, attr, String(number));
            return;
        }
        if (kind === 'F') {
            var fallback = spec.d !== undefined ? spec.d : 1;
            var number = toUnsignedLong(value);
            if (number < 1 || number > MAX_INT)
                number = fallback;
            writeReflected(element, attr, String(number));
            return;
        }
        if (kind === 'c') {
            var number = toUnsignedLong(value);
            if (number > MAX_INT)
                number = (spec.d !== undefined ? spec.d : spec.lo);
            writeReflected(element, attr, String(number));
            return;
        }
        if (kind === 'd' || kind === 'p') {
            var number = Number(value);
            if (kind === 'p' && !(number > 0))
                return;
            if (!isFinite(number))
                return;
            writeReflected(element, attr, String(number));
            return;
        }
    }
    var MATHML = 'http://www.w3.org/1998/Math/MathML';
    function entryFor(element, name) {
        if (element === null || typeof element !== 'object')
            return undefined;
        if (element.nodeType !== 1)
            return undefined;
        if (element.namespaceURI === MATHML) {
            if (element.localName === 'a')
                return TABLE['a'][name];
            if (name === 'autofocus')
                return COMMON['autofocus'];
            return undefined;
        }
        if (element.namespaceURI !== XHTML)
            return undefined;
        var tag = element.localName;
        if (typeof tag !== 'string')
            return undefined;
        var row = TABLE[tag];
        if (row === undefined)
            return COMMON[name];
        return row[name];
    }
    var NAMES = Object.create(null);
    for (var tagName in TABLE) {
        var entries = TABLE[tagName];
        for (var key in entries) {
            NAMES[key] = true;
        }
    }
    function installAccessor(prototype, name) {
        var old = Object.getOwnPropertyDescriptor(prototype, name);
        PREVIOUS[name] = old === undefined ? null : old;
        Object.defineProperty(prototype, name, {
            configurable: true,
            enumerable: old !== undefined && old.enumerable === true,
            get: function () {
                if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
                    if (NAMES[name] === true)
                        throw new TypeError('Illegal invocation');
                    return undefined;
                }
                if (name === 'type' && old !== undefined && typeof old.get === 'function' &&
                    (this.localName === 'input' || this.localName === 'button')) {
                    return old.get.call(this);
                }
                var spec = entryFor(this, name);
                if (spec !== undefined)
                    return reflectRead(this, name, spec);
                if (old !== undefined && typeof old.get === 'function')
                    return old.get.call(this);
                return undefined;
            },
            set: function (value) {
                if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
                    if (NAMES[name] === true)
                        throw new TypeError('Illegal invocation');
                    return;
                }
                if (name === 'type' && old !== undefined && typeof old.set === 'function' &&
                    (this.localName === 'input' || this.localName === 'button')) {
                    old.set.call(this, value);
                    return;
                }
                var spec = entryFor(this, name);
                if (spec !== undefined) {
                    reflectWrite(this, name, spec, value);
                    return;
                }
                if (old !== undefined && typeof old.set === 'function') {
                    old.set.call(this, value);
                    return;
                }
                // The attribute is not reflected for this element, so an ordinary
                // assignment creates an own data property, as it does when no
                // accessor exists (an `h7` keeps its own `align`, for example).
                if (this !== null && typeof this === 'object') {
                    try {
                        Object.defineProperty(this, name, {
                            value: value, writable: true, enumerable: true, configurable: true
                        });
                    }
                    catch (error) { }
                }
            }
        });
    }
    // `media` reflects only on `link`, `meta`, `source` and `style`. Installing
    // it on `Element.prototype` would make `'media' in document.createElement('a')`
    // true, so the accessor sits on the interfaces that own it.
    for (var name in NAMES) {
        if (name === 'media' || name === 'text' || name === 'nonce')
            continue;
        installAccessor(Element.prototype, name);
    }
    // `nonce` is on every element in the HTML, SVG and MathML namespaces, not
    // only on the tags whose reflection table names it.
    Object.defineProperty(Element.prototype, 'nonce', {
        configurable: true,
        enumerable: true,
        get: function () {
            if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
                throw new TypeError('Illegal invocation');
            }
            return nonceRead(this);
        },
        set: function (value) {
            if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
                throw new TypeError('Illegal invocation');
            }
            NONCE.set(this, String(value));
        }
    });
    if (typeof globalThis.HTMLIFrameElement === 'function') {
        installAccessor(globalThis.HTMLIFrameElement.prototype, 'csp');
        var cspDescriptor = Object.getOwnPropertyDescriptor(globalThis.HTMLIFrameElement.prototype, 'csp');
        if (cspDescriptor !== undefined) {
            cspDescriptor.enumerable = true;
            if (typeof cspDescriptor.get === 'function') {
                Object.defineProperty(cspDescriptor.get, 'name', {
                    value: 'get csp', configurable: true
                });
            }
            if (typeof cspDescriptor.set === 'function') {
                Object.defineProperty(cspDescriptor.set, 'name', {
                    value: 'set csp', configurable: true
                });
            }
            Object.defineProperty(globalThis.HTMLIFrameElement.prototype, 'csp', cspDescriptor);
        }
    }
    if (typeof globalThis.HTMLBodyElement === 'function') {
        installAccessor(globalThis.HTMLBodyElement.prototype, 'text');
    }
    ['HTMLSourceElement', 'HTMLLinkElement', 'HTMLMetaElement',
        'HTMLStyleElement'].forEach(function (interfaceName) {
        var constructor = globalThis[interfaceName];
        if (typeof constructor === 'function') {
            installAccessor(constructor.prototype, 'media');
        }
    });
    // ----- `translate`: a boolean that reads the attribute and inherits -----
    // The translation mode of an element: its own `translate` attribute when it
    // names `yes` or `no`, otherwise the mode of its parent element; a node
    // that is not an element ends the walk and gives translate-enabled. A
    // shadow root, a fragment and a document are not elements, so the walk
    // stops there and does not cross to the host.
    function translationMode(element) {
        var node = element;
        for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
            if (node.nodeType !== 1)
                break;
            var raw = typeof node.getAttribute === 'function'
                ? node.getAttribute('translate') : null;
            if (raw !== null && raw !== undefined) {
                var value = asciiLower(String(raw));
                // The empty string maps to the `yes` state, as the standard says.
                if (value === 'yes' || value === '')
                    return true;
                if (value === 'no')
                    return false;
            }
            node = node.parentNode;
        }
        return true;
    }
    Object.defineProperty(Element.prototype, 'translate', {
        configurable: true,
        enumerable: true,
        get: function () {
            if (this === null || typeof this !== 'object' || this.nodeType !== 1)
                return undefined;
            if (this.namespaceURI !== XHTML)
                return undefined;
            return translationMode(this);
        },
        set: function (value) {
            if (this === null || typeof this !== 'object' || this.nodeType !== 1)
                return;
            if (this.namespaceURI !== XHTML)
                return;
            writeReflected(this, 'translate', value ? 'yes' : 'no');
        }
    });
    // ----- URL parts of a link -----
    var LINKS = { a: true, area: true };
    function isLink(element) {
        return element !== null && element !== undefined && typeof element === 'object' && element.nodeType === 1 &&
            element.namespaceURI === XHTML && LINKS[String(element.localName)] === true;
    }
    function linkURL(element) {
        var raw = getAttr(element, 'href');
        if (raw === null)
            return null;
        try {
            if (typeof URL === 'function')
                return new URL(String(raw), documentBase(element));
        }
        catch (error) { }
        return null;
    }
    var PARTS = ['protocol', 'username', 'password', 'host', 'hostname', 'port',
        'pathname', 'search', 'hash'];
    PARTS.forEach(function (part) {
        var old = Object.getOwnPropertyDescriptor(Element.prototype, part);
        Object.defineProperty(Element.prototype, part, {
            configurable: true,
            get: function () {
                if (isLink(this)) {
                    var url = linkURL(this);
                    if (url === null)
                        return part === 'protocol' ? ':' : '';
                    return String(url[part]);
                }
                if (old !== undefined && typeof old.get === 'function')
                    return old.get.call(this);
                return undefined;
            },
            set: function (value) {
                if (isLink(this)) {
                    var url = linkURL(this);
                    if (url === null)
                        return;
                    try {
                        var next = new URL(String(getAttr(this, 'href')), documentBase(this));
                        next[part] = String(value);
                        writeReflected(this, 'href', next.href);
                    }
                    catch (error) { }
                    return;
                }
                if (old !== undefined && typeof old.set === 'function')
                    old.set.call(this, value);
            }
        });
    });
    Object.defineProperty(Element.prototype, 'origin', {
        configurable: true,
        get: function () {
            if (!isLink(this))
                return undefined;
            var url = linkURL(this);
            return url === null ? '' : String(url.origin);
        }
    });
    // ----- The reflected properties of a document -----
    globalThis.__zipReflectDocument = function (document) {
        if (document === null || typeof document !== 'object')
            return;
        if (document.__zipReflectDocument === true)
            return;
        Object.defineProperty(document, '__zipReflectDocument', { value: true });
        function onRoot(idlName, attribute, spec) {
            Object.defineProperty(document, idlName, {
                configurable: true,
                enumerable: false,
                get: function () {
                    var element = document.documentElement;
                    if (element === null || element === undefined)
                        return '';
                    return reflectRead(element, attribute, spec);
                },
                set: function (value) {
                    var element = document.documentElement;
                    if (element === null || element === undefined)
                        return;
                    reflectWrite(element, attribute, spec, value);
                }
            });
        }
        function onBody(idlName, attribute) {
            var spec = { t: 's0', a: attribute };
            Object.defineProperty(document, idlName, {
                configurable: true,
                enumerable: false,
                get: function () {
                    var body = document.body;
                    if (body === null || body === undefined)
                        return '';
                    return reflectRead(body, attribute, spec);
                },
                set: function (value) {
                    var body = document.body;
                    if (body === null || body === undefined)
                        return;
                    reflectWrite(body, attribute, spec, value);
                }
            });
        }
        onRoot('dir', 'dir', { t: 'e', k: ['ltr', 'rtl', 'auto'] });
        onBody('fgColor', 'text');
        onBody('linkColor', 'link');
        onBody('vlinkColor', 'vlink');
        onBody('alinkColor', 'alink');
        onBody('bgColor', 'bgcolor');
    };
})();
