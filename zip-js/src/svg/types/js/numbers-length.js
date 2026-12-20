(function () {
    'use strict';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var MAX_FLOAT = 3.4028234663852886e38;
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
    function namedFunction(name, length, body) {
        var wrapper = function () { return body.apply(this, arguments); };
        Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
        Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
        return wrapper;
    }
    function accessor(target, name, read, write) {
        var descriptor = {
            configurable: true, enumerable: true,
            get: namedFunction('get ' + name, 0, read)
        };
        if (write !== undefined) {
            descriptor.set = namedFunction('set ' + name, 1, write);
        }
        Object.defineProperty(target, name, descriptor);
    }
    function illegal(name) {
        var constructor = function () { throw new TypeError('Illegal constructor'); };
        Object.defineProperty(constructor, 'name', { value: name, configurable: true });
        Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
        return constructor;
    }
    function interfaceNamed(name) {
        var constructor = illegal(name);
        var prototype = constructor.prototype;
        Object.defineProperty(prototype, 'constructor', {
            value: constructor, writable: true, configurable: true
        });
        Object.defineProperty(prototype, Symbol.toStringTag, {
            value: name, configurable: true
        });
        Object.defineProperty(constructor, 'prototype', {
            value: prototype, writable: false, enumerable: false, configurable: false
        });
        Object.defineProperty(globalThis, name, {
            value: constructor, writable: true, enumerable: false, configurable: true
        });
        return constructor;
    }
    function toFloat(value) {
        var number = Number(value);
        if (!Number.isFinite(number) || Math.abs(number) > MAX_FLOAT) {
            throw new TypeError('The provided number is not a finite float.');
        }
        return number === 0 ? 0 : number;
    }
    function clampFloat(number) {
        if (number > MAX_FLOAT)
            return MAX_FLOAT;
        if (number < -MAX_FLOAT)
            return -MAX_FLOAT;
        return number === 0 ? 0 : number;
    }
    function toUint16(value) {
        var number = Number(value);
        if (!Number.isFinite(number))
            return 0;
        number = Math.trunc(number);
        number = number % 65536;
        if (number < 0)
            number += 65536;
        return number;
    }
    function formatNumber(number) {
        if (number === 0)
            return '0';
        return String(number);
    }
    var TRIM = /^[\t\n\f\r ]+|[\t\n\f\r ]+$/g;
    var NUMBER_RE = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z%]*)$/;
    function parseNumberWithUnit(text) {
        var input = String(text).replace(TRIM, '');
        if (input === '')
            return null;
        var match = NUMBER_RE.exec(input);
        if (match === null)
            return null;
        var number = Number(match[1]);
        if (!Number.isFinite(number))
            return null;
        return { value: number, unit: match[2].toLowerCase() };
    }
    function parseNumber(text) {
        var parsed = parseNumberWithUnit(text);
        if (parsed === null || parsed.unit !== '')
            return null;
        return parsed.value;
    }
    function parseInteger(text) {
        var input = String(text).replace(TRIM, '');
        if (!/^[+-]?\d+$/.test(input))
            return null;
        var number = Number(input);
        if (!Number.isFinite(number))
            return null;
        return number;
    }
    // ----- SVGNumber -------------------------------------------------------
    var SVGNumber = interfaceNamed('SVGNumber');
    var NUMBER_STATE = new WeakMap();
    function makeNumber(initial) {
        var object = Object.create(SVGNumber.prototype);
        NUMBER_STATE.set(object, { value: initial === undefined ? 0 : initial,
            guard: null, onChange: null });
        return object;
    }
    function numberState(object) {
        var state = NUMBER_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    accessor(SVGNumber.prototype, 'value', function () { return numberState(this).value; }, function (value) {
        var state = numberState(this);
        var number = toFloat(value);
        if (typeof state.guard === 'function')
            state.guard();
        state.value = number;
        if (typeof state.onChange === 'function')
            state.onChange();
    });
    globalThis.__zipSvgNumberRead = function (object) {
        return numberState(object).value;
    };
    globalThis.__zipSvgNumberWriteRaw = function (object, value) {
        numberState(object).value = value;
    };
    globalThis.__zipSvgNumberClone = function (object) {
        return makeNumber(numberState(object).value);
    };
    globalThis.__zipSvgNumberBind = function (object, guard, onChange) {
        var state = numberState(object);
        state.guard = guard;
        state.onChange = onChange;
    };
    // ----- Length units ----------------------------------------------------
    var LENGTH_UNITS = {
        '': { type: 1, factor: 1, suffix: '' },
        '%': { type: 2, factor: 1, suffix: '%' },
        'em': { type: 3, factor: 16, suffix: 'em' },
        'ex': { type: 4, factor: 8, suffix: 'ex' },
        'px': { type: 5, factor: 1, suffix: 'px' },
        'cm': { type: 6, factor: 96 / 2.54, suffix: 'cm' },
        'mm': { type: 7, factor: 96 / 25.4, suffix: 'mm' },
        'in': { type: 8, factor: 96, suffix: 'in' },
        'pt': { type: 9, factor: 96 / 72, suffix: 'pt' },
        'pc': { type: 10, factor: 16, suffix: 'pc' },
        'q': { type: 0, factor: 96 / 101.6, suffix: 'q' },
        'cap': { type: 0, factor: 14, suffix: 'cap' },
        'ch': { type: 0, factor: 8, suffix: 'ch' },
        'ic': { type: 0, factor: 16, suffix: 'ic' },
        'lh': { type: 0, factor: 19.2, suffix: 'lh' },
        'rem': { type: 0, factor: 16, suffix: 'rem' },
        'rlh': { type: 0, factor: 19.2, suffix: 'rlh' },
        'vw': { type: 0, factor: 10.24, suffix: 'vw' },
        'vh': { type: 0, factor: 7.68, suffix: 'vh' },
        'vmin': { type: 0, factor: 7.68, suffix: 'vmin' },
        'vmax': { type: 0, factor: 10.24, suffix: 'vmax' }
    };
    function lengthUnitForType(type) {
        if (type === 0)
            return null;
        for (var unit in LENGTH_UNITS) {
            if (LENGTH_UNITS[unit].type === type)
                return LENGTH_UNITS[unit];
        }
        return null;
    }
    function parseLength(text) {
        var parsed = parseNumberWithUnit(text);
        if (parsed === null)
            return null;
        var unit = LENGTH_UNITS[parsed.unit];
        if (unit === undefined)
            return null;
        return { unitType: unit.type, valueInSpecifiedUnits: parsed.value,
            suffix: unit.suffix };
    }
    function lengthUnitFactor(state, suffix) {
        var key = suffix === undefined ? '' : String(suffix).toLowerCase();
        if (key === '' || key === 'px')
            return 1;
        if (key === 'cm' || key === 'mm' || key === 'in' || key === 'pt' ||
            key === 'pc' || key === 'q') {
            return LENGTH_UNITS[key].factor;
        }
        var context = state.contextElement || state.element;
        if (typeof globalThis.__zipLengthFactor === 'function') {
            var dynamic = globalThis.__zipLengthFactor(key, context || null);
            if (dynamic !== null && dynamic !== undefined)
                return dynamic;
        }
        return LENGTH_UNITS[key] === undefined ? 1 : LENGTH_UNITS[key].factor;
    }
    function lengthText(state) {
        if (state.invalidText !== null && state.invalidText !== undefined) {
            return state.invalidText;
        }
        if (state.unitType === 0) {
            return formatNumber(state.valueInSpecifiedUnits) + (state.unitSuffix || '');
        }
        var unit = lengthUnitForType(state.unitType);
        if (unit === null)
            unit = LENGTH_UNITS[''];
        return formatNumber(state.valueInSpecifiedUnits) + unit.suffix;
    }
    // ----- SVGLength -------------------------------------------------------
    var SVGLength = interfaceNamed('SVGLength');
    var LENGTH_STATE = new WeakMap();
    var LENGTH_CONSTANTS = {
        SVG_LENGTHTYPE_UNKNOWN: 0,
        SVG_LENGTHTYPE_NUMBER: 1,
        SVG_LENGTHTYPE_PERCENTAGE: 2,
        SVG_LENGTHTYPE_EMS: 3,
        SVG_LENGTHTYPE_EXS: 4,
        SVG_LENGTHTYPE_PX: 5,
        SVG_LENGTHTYPE_CM: 6,
        SVG_LENGTHTYPE_MM: 7,
        SVG_LENGTHTYPE_IN: 8,
        SVG_LENGTHTYPE_PT: 9,
        SVG_LENGTHTYPE_PC: 10
    };
    for (var lengthConstant in LENGTH_CONSTANTS) {
        define(SVGLength, lengthConstant, LENGTH_CONSTANTS[lengthConstant]);
        define(SVGLength.prototype, lengthConstant, LENGTH_CONSTANTS[lengthConstant]);
    }
    function makeLength(initial) {
        var object = Object.create(SVGLength.prototype);
        var state = { unitType: 1, valueInSpecifiedUnits: 0, element: null, attr: null,
            defaultText: '0', lastRaw: undefined, guard: null, onChange: null,
            readOnly: false, contextElement: null, contextAttr: null,
            unitSuffix: '', invalidText: null };
        if (initial && initial.element) {
            state.element = initial.element;
            state.attr = initial.attr;
            state.defaultText = initial.defaultText === undefined ? '0' : initial.defaultText;
            state.readOnly = initial.readOnly === true;
            state.animated = initial.animated === true;
            syncLength(state);
        }
        else if (initial) {
            state.unitType = initial.unitType;
            state.valueInSpecifiedUnits = initial.valueInSpecifiedUnits;
            var initialSuffix = initial.suffix !== undefined ? initial.suffix : initial.unitSuffix;
            state.unitSuffix = initialSuffix === undefined ?
                ((lengthUnitForType(initial.unitType) || LENGTH_UNITS['']).suffix) : initialSuffix;
            state.invalidText = initial.invalidText === undefined ? null : initial.invalidText;
        }
        LENGTH_STATE.set(object, state);
        return object;
    }
    function lengthState(object) {
        var state = LENGTH_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        syncLength(state);
        return state;
    }
    function animatedValue(element, attr) {
        var hook = globalThis.__zipSvgAnimatedValue;
        if (typeof hook !== 'function')
            return null;
        try {
            var value = hook(element, attr);
            if (value === null || value === undefined)
                return null;
            return String(value);
        }
        catch (error) {
            return null;
        }
    }
    function syncLength(state) {
        if (state.element === null || state.element === undefined)
            return;
        var raw = state.animated === true
            ? (animatedValue(state.element, state.attr) ?? state.element.getAttribute(state.attr))
            : state.element.getAttribute(state.attr);
        if (raw === state.lastRaw)
            return;
        state.lastRaw = raw;
        if (raw !== null && raw !== undefined && /^var\(/i.test(String(raw).trim())) {
            state.unitType = 0;
            state.valueInSpecifiedUnits = 0;
            state.unitSuffix = '';
            state.invalidText = String(raw).trim();
            return;
        }
        state.invalidText = null;
        var parsed = raw === null ? null : parseLength(raw);
        if (parsed !== null && parsed.valueInSpecifiedUnits < 0 &&
            (state.attr === 'r' || state.attr === 'rx' || state.attr === 'ry' ||
                state.attr === 'width' || state.attr === 'height')) {
            parsed = null;
        }
        if (parsed === null)
            parsed = parseLength(state.defaultText);
        if (parsed === null)
            parsed = { unitType: 1, valueInSpecifiedUnits: 0 };
        state.unitType = parsed.unitType;
        state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
        state.unitSuffix = parsed.suffix === undefined ?
            ((lengthUnitForType(parsed.unitType) || LENGTH_UNITS['']).suffix) : parsed.suffix;
    }
    function writeLength(state) {
        if (state.element === null || state.element === undefined)
            return;
        var text = lengthText(state);
        state.lastRaw = text;
        state.element.setAttribute(state.attr, text);
        state.lastRaw = undefined;
        syncLength(state);
    }
    function guardLength(state) {
        if (state.readOnly) {
            throw new globalThis.DOMException('The length is read only.', 'NoModificationAllowedError');
        }
        if (typeof state.guard === 'function')
            state.guard();
    }
    function changedLength(state) {
        writeLength(state);
        if (typeof state.onChange === 'function')
            state.onChange();
    }
    function lengthAxis(attr) {
        if (attr === 'x' || attr === 'cx' || attr === 'rx' || attr === 'x1' ||
            attr === 'x2' || attr === 'width' || attr === 'dx' || attr === 'textLength') {
            return 'width';
        }
        if (attr === 'y' || attr === 'cy' || attr === 'ry' || attr === 'y1' ||
            attr === 'y2' || attr === 'height' || attr === 'dy') {
            return 'height';
        }
        return 'diagonal';
    }
    function svgAncestor(element) {
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            if (node.namespaceURI === SVG_NS && node.localName === 'svg')
                return node;
            node = node.parentNode;
        }
        return null;
    }
    function viewportNumber(svg, name, fallback) {
        var raw = svg.getAttribute(name);
        if (raw === null || raw === undefined)
            return fallback;
        var text = String(raw).replace(TRIM, '');
        if (text === '')
            return fallback;
        var parsed = parseNumberWithUnit(text);
        if (parsed === null || parsed.value <= 0)
            return fallback;
        if (parsed.unit === '%') {
            var extent = name === 'width' ? (globalThis.innerWidth || 1024)
                : (globalThis.innerHeight || 768);
            return parsed.value * extent / 100;
        }
        return parsed.value;
    }
    function percentBasis(state) {
        var contextElement = state.contextElement || state.element;
        var contextAttr = state.contextAttr || state.attr;
        if (!contextElement || !contextAttr)
            return 100;
        var svg = svgAncestor(contextElement);
        if (svg === null)
            return 100;
        var width = viewportNumber(svg, 'width', 300);
        var height = viewportNumber(svg, 'height', 150);
        var axis = lengthAxis(contextAttr);
        if (axis === 'width')
            return width;
        if (axis === 'height')
            return height;
        return Math.sqrt(width * width + height * height) / Math.sqrt(2);
    }
    function lengthValue(state) {
        if (state.unitType === 2) {
            return clampFloat(state.valueInSpecifiedUnits * percentBasis(state) / 100);
        }
        var suffix = state.unitType === 0 ? (state.unitSuffix || '') :
            (lengthUnitForType(state.unitType) || LENGTH_UNITS['']).suffix;
        return clampFloat(state.valueInSpecifiedUnits * lengthUnitFactor(state, suffix));
    }
    function requireLengthUnit(type) {
        if (type < 1 || type > 10) {
            throw new globalThis.DOMException('Unsupported length unit type.', 'NotSupportedError');
        }
    }
    accessor(SVGLength.prototype, 'unitType', function () { return lengthState(this).unitType; });
    accessor(SVGLength.prototype, 'value', function () { return lengthValue(lengthState(this)); }, function (value) {
        var state = lengthState(this);
        var number = toFloat(value);
        guardLength(state);
        if (state.unitType === 0 && state.invalidText !== null) {
            state.unitType = 1;
            state.unitSuffix = '';
        }
        var suffix = state.unitType === 0 ? (state.unitSuffix || '') :
            (lengthUnitForType(state.unitType) || LENGTH_UNITS['']).suffix;
        state.invalidText = null;
        if (state.unitType === 2) {
            state.valueInSpecifiedUnits = clampFloat(number / percentBasis(state) * 100);
        }
        else {
            state.valueInSpecifiedUnits = clampFloat(number / lengthUnitFactor(state, suffix));
        }
        changedLength(state);
    });
    accessor(SVGLength.prototype, 'valueInSpecifiedUnits', function () { return lengthState(this).valueInSpecifiedUnits; }, function (value) {
        var state = lengthState(this);
        var number = toFloat(value);
        guardLength(state);
        state.invalidText = null;
        state.valueInSpecifiedUnits = number;
        changedLength(state);
    });
    accessor(SVGLength.prototype, 'valueAsString', function () { return lengthText(lengthState(this)); }, function (value) {
        var state = lengthState(this);
        var parsed = parseLength(value);
        if (parsed === null) {
            throw new globalThis.DOMException('Invalid length value.', 'SyntaxError');
        }
        guardLength(state);
        state.invalidText = null;
        state.unitType = parsed.unitType;
        state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
        state.unitSuffix = parsed.suffix === undefined ?
            ((lengthUnitForType(parsed.unitType) || LENGTH_UNITS['']).suffix) : parsed.suffix;
        changedLength(state);
    });
    define(SVGLength.prototype, 'newValueSpecifiedUnits', function (unitType, value) {
        var state = lengthState(this);
        if (arguments.length < 2) {
            throw new TypeError('newValueSpecifiedUnits needs 2 arguments.');
        }
        var type = toUint16(unitType);
        var number = toFloat(value);
        requireLengthUnit(type);
        guardLength(state);
        state.invalidText = null;
        state.unitType = type;
        state.valueInSpecifiedUnits = number;
        state.unitSuffix = (lengthUnitForType(type) || LENGTH_UNITS['']).suffix;
        changedLength(state);
    });
    define(SVGLength.prototype, 'convertToSpecifiedUnits', function (unitType) {
        var state = lengthState(this);
        if (arguments.length < 1) {
            throw new TypeError('convertToSpecifiedUnits needs 1 argument.');
        }
        var type = toUint16(unitType);
        requireLengthUnit(type);
        guardLength(state);
        state.invalidText = null;
        var absolute = lengthValue(state);
        if (type === 2) {
            state.valueInSpecifiedUnits = clampFloat(absolute / percentBasis(state) * 100);
            state.unitSuffix = '%';
        }
        else {
            var newUnit = lengthUnitForType(type) || LENGTH_UNITS[''];
            state.unitSuffix = newUnit.suffix;
            state.valueInSpecifiedUnits = clampFloat(absolute / lengthUnitFactor(state, newUnit.suffix));
        }
        state.unitType = type;
        changedLength(state);
    });
    globalThis.__zipSvgLengthRead = function (object) {
        var state = lengthState(object);
        return { unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits,
            unitSuffix: state.unitSuffix, invalidText: state.invalidText };
    };
    globalThis.__zipSvgLengthWriteRaw = function (object, raw) {
        var state = lengthState(object);
        state.unitType = raw.unitType;
        state.valueInSpecifiedUnits = raw.valueInSpecifiedUnits;
        var rawSuffix = raw.suffix !== undefined ? raw.suffix : raw.unitSuffix;
        state.unitSuffix = rawSuffix === undefined ?
            ((lengthUnitForType(raw.unitType) || LENGTH_UNITS['']).suffix) : rawSuffix;
        state.invalidText = raw.invalidText === undefined ? null : raw.invalidText;
    };
    globalThis.__zipSvgLengthClone = function (object) {
        return makeLength(lengthState(object));
    };
    globalThis.__zipSvgLengthSetContext = function (object, element, attr) {
        var state = LENGTH_STATE.get(object);
        if (state === undefined)
            return;
        state.contextElement = element || null;
        state.contextAttr = attr || null;
    };
    globalThis.__zipSvgLengthBind = function (object, guard, onChange) {
        var state = lengthState(object);
        state.guard = guard;
        state.onChange = onChange;
    };
    // ----- Angle units -----------------------------------------------------
    var ANGLE_UNITS = {
        1: { factor: 1, suffix: '' },
        2: { factor: 1, suffix: 'deg' },
        3: { factor: 180 / Math.PI, suffix: 'rad' },
        4: { factor: 0.9, suffix: 'grad' },
        5: { factor: 360, suffix: 'turn' }
    };
    var ANGLE_SUFFIX_TO_TYPE = { '': 1, 'deg': 2, 'rad': 3, 'grad': 4, 'turn': 5 };
    function parseAngle(text) {
        var parsed = parseNumberWithUnit(text);
        if (parsed === null)
            return null;
        var type = ANGLE_SUFFIX_TO_TYPE[parsed.unit];
        if (type === undefined)
            return null;
        return { unitType: type, valueInSpecifiedUnits: parsed.value };
    }
    function angleText(state) {
        var unit = ANGLE_UNITS[state.unitType];
        if (unit === undefined)
            unit = ANGLE_UNITS[1];
        return formatNumber(state.valueInSpecifiedUnits) + unit.suffix;
    }
    var SVGAngle = interfaceNamed('SVGAngle');
    var ANGLE_STATE = new WeakMap();
    var ANGLE_CONSTANTS = {
        SVG_ANGLETYPE_UNKNOWN: 0,
        SVG_ANGLETYPE_UNSPECIFIED: 1,
        SVG_ANGLETYPE_DEG: 2,
        SVG_ANGLETYPE_RAD: 3,
        SVG_ANGLETYPE_GRAD: 4
    };
    for (var angleConstant in ANGLE_CONSTANTS) {
        define(SVGAngle, angleConstant, ANGLE_CONSTANTS[angleConstant]);
        define(SVGAngle.prototype, angleConstant, ANGLE_CONSTANTS[angleConstant]);
    }
    function makeAngle(initial) {
        var object = Object.create(SVGAngle.prototype);
        var state = { unitType: 1, valueInSpecifiedUnits: 0, element: null, attr: null,
            defaultText: '0', lastRaw: undefined, guard: null, onChange: null };
        if (initial && initial.element) {
            state.element = initial.element;
            state.attr = initial.attr;
            state.defaultText = initial.defaultText === undefined ? '0' : initial.defaultText;
            state.animated = initial.animated === true;
            syncAngle(state);
        }
        else if (initial) {
            state.unitType = initial.unitType;
            state.valueInSpecifiedUnits = initial.valueInSpecifiedUnits;
        }
        ANGLE_STATE.set(object, state);
        return object;
    }
    function angleState(object) {
        var state = ANGLE_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        syncAngle(state);
        return state;
    }
    function syncAngle(state) {
        if (state.element === null || state.element === undefined)
            return;
        var raw = state.animated === true
            ? (animatedValue(state.element, state.attr) ?? state.element.getAttribute(state.attr))
            : state.element.getAttribute(state.attr);
        if (raw === state.lastRaw)
            return;
        state.lastRaw = raw;
        var parsed = raw === null ? null : parseAngle(raw);
        if (parsed === null)
            parsed = parseAngle(state.defaultText);
        if (parsed === null)
            parsed = { unitType: 1, valueInSpecifiedUnits: 0 };
        state.unitType = parsed.unitType;
        state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
    }
    function writeAngle(state) {
        if (state.element === null || state.element === undefined)
            return;
        var text = angleText(state);
        state.lastRaw = text;
        state.element.setAttribute(state.attr, text);
    }
    function angleValue(state) {
        var unit = ANGLE_UNITS[state.unitType] || ANGLE_UNITS[1];
        return clampFloat(state.valueInSpecifiedUnits * unit.factor);
    }
    function requireAngleUnit(type) {
        if (type < 1 || type > 4) {
            throw new globalThis.DOMException('Unsupported angle unit type.', 'NotSupportedError');
        }
    }
    accessor(SVGAngle.prototype, 'unitType', function () {
        var type = angleState(this).unitType;
        return type === 5 ? 0 : type;
    });
    accessor(SVGAngle.prototype, 'value', function () { return angleValue(angleState(this)); }, function (value) {
        var state = angleState(this);
        var number = toFloat(value);
        var unit = ANGLE_UNITS[state.unitType] || ANGLE_UNITS[1];
        state.valueInSpecifiedUnits = clampFloat(number / unit.factor);
        writeAngle(state);
    });
    accessor(SVGAngle.prototype, 'valueInSpecifiedUnits', function () { return angleState(this).valueInSpecifiedUnits; }, function (value) {
        var state = angleState(this);
        state.valueInSpecifiedUnits = toFloat(value);
        writeAngle(state);
    });
    accessor(SVGAngle.prototype, 'valueAsString', function () { return angleText(angleState(this)); }, function (value) {
        var state = angleState(this);
        var parsed = parseAngle(value);
        if (parsed === null) {
            throw new globalThis.DOMException('Invalid angle value.', 'SyntaxError');
        }
        state.unitType = parsed.unitType;
        state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
        writeAngle(state);
    });
    define(SVGAngle.prototype, 'newValueSpecifiedUnits', function (unitType, value) {
        var state = angleState(this);
        if (arguments.length < 2) {
            throw new TypeError('newValueSpecifiedUnits needs 2 arguments.');
        }
        var type = toUint16(unitType);
        var number = toFloat(value);
        requireAngleUnit(type);
        state.unitType = type;
        state.valueInSpecifiedUnits = number;
        writeAngle(state);
    });
    define(SVGAngle.prototype, 'convertToSpecifiedUnits', function (unitType) {
        var state = angleState(this);
        if (arguments.length < 1) {
            throw new TypeError('convertToSpecifiedUnits needs 1 argument.');
        }
        var type = toUint16(unitType);
        requireAngleUnit(type);
        var oldUnit = ANGLE_UNITS[state.unitType] || ANGLE_UNITS[1];
        var newUnit = ANGLE_UNITS[type];
        state.valueInSpecifiedUnits = clampFloat((state.valueInSpecifiedUnits * oldUnit.factor) / newUnit.factor);
        state.unitType = type;
        writeAngle(state);
    });
    // ----- SVGRect ---------------------------------------------------------
    var SVGRect = interfaceNamed('SVGRect');
    var RECT_STATE = new WeakMap();
    function makeRect(initial) {
        var object = Object.create(SVGRect.prototype);
        RECT_STATE.set(object, initial || { x: 0, y: 0, width: 0, height: 0 });
        return object;
    }
    function rectState(object) {
        var state = RECT_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    ['x', 'y', 'width', 'height'].forEach(function (name) {
        accessor(SVGRect.prototype, name, function () { return rectState(this)[name]; }, function (value) { rectState(this)[name] = toFloat(value); });
    });
    // ----- SVGPoint --------------------------------------------------------
    var SVGPoint = interfaceNamed('SVGPoint');
    var POINT_STATE = new WeakMap();
    function makePoint(x, y) {
        var object = Object.create(SVGPoint.prototype);
        POINT_STATE.set(object, { x: x === undefined ? 0 : x, y: y === undefined ? 0 : y,
            guard: null, onChange: null });
        return object;
    }
    function pointState(object) {
        var state = POINT_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    function changedPoint(state) {
        if (typeof state.onChange === 'function')
            state.onChange();
    }
    accessor(SVGPoint.prototype, 'x', function () { return pointState(this).x; }, function (value) {
        var state = pointState(this);
        var number = toFloat(value);
        if (typeof state.guard === 'function')
            state.guard();
        state.x = number;
        changedPoint(state);
    });
    accessor(SVGPoint.prototype, 'y', function () { return pointState(this).y; }, function (value) {
        var state = pointState(this);
        var number = toFloat(value);
        if (typeof state.guard === 'function')
            state.guard();
        state.y = number;
        changedPoint(state);
    });
    globalThis.__zipSvgPointRead = function (object) {
        var state = pointState(object);
        return { x: state.x, y: state.y };
    };
    globalThis.__zipSvgPointWriteRaw = function (object, raw) {
        var state = pointState(object);
        state.x = raw.x;
        state.y = raw.y;
    };
    globalThis.__zipSvgPointClone = function (object) {
        var state = pointState(object);
        return makePoint(state.x, state.y);
    };
    globalThis.__zipSvgPointBind = function (object, guard, onChange) {
        var state = pointState(object);
        state.guard = guard;
        state.onChange = onChange;
    };
    define(SVGPoint.prototype, 'matrixTransform', function (matrix) {
        if (arguments.length < 1)
            throw new TypeError('matrixTransform needs 1 argument.');
        var state = pointState(this);
        var m = matrixState(matrix);
        return makePoint(state.x * m.a + state.y * m.c + m.e, state.x * m.b + state.y * m.d + m.f);
    });
    // ----- SVGMatrix -------------------------------------------------------
    var SVGMatrix = interfaceNamed('SVGMatrix');
    var MATRIX_STATE = new WeakMap();
    var MATRIX_NAMES = ['a', 'b', 'c', 'd', 'e', 'f'];
    var MATRIX_ALIASES = { a: 'm11', b: 'm12', c: 'm21', d: 'm22', e: 'm41', f: 'm42' };
    function makeMatrix(values) {
        var object = Object.create(SVGMatrix.prototype);
        var state = values || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        MATRIX_STATE.set(object, state);
        return object;
    }
    function matrixState(object) {
        var state = MATRIX_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    MATRIX_NAMES.forEach(function (name) {
        accessor(SVGMatrix.prototype, name, function () { return matrixState(this)[name]; }, function (value) { matrixState(this)[name] = toFloat(value); });
        var alias = MATRIX_ALIASES[name];
        accessor(SVGMatrix.prototype, alias, function () { return matrixState(this)[name]; }, function (value) { matrixState(this)[name] = toFloat(value); });
    });
    function readMatrixInit(init) {
        var result = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        if (init === undefined || init === null)
            return result;
        if (typeof init !== 'object')
            throw new TypeError('Not a DOMMatrix2DInit.');
        var pairs = [['a', 'm11'], ['b', 'm12'], ['c', 'm21'],
            ['d', 'm22'], ['e', 'm41'], ['f', 'm42']];
        for (var index = 0; index < pairs.length; index++) {
            var simple = pairs[index][0], alias = pairs[index][1];
            var hasSimple = simple in init;
            var hasAlias = alias in init;
            var value;
            if (hasSimple && hasAlias) {
                var left = Number(init[simple]);
                var right = Number(init[alias]);
                if (!Object.is(left, right) && !(left === 0 && right === 0) &&
                    !(Number.isNaN(left) && Number.isNaN(right))) {
                    throw new TypeError('The matrix aliases disagree.');
                }
                value = left;
            }
            else if (hasSimple) {
                value = Number(init[simple]);
            }
            else if (hasAlias) {
                value = Number(init[alias]);
            }
            else {
                continue;
            }
            if (!Number.isFinite(value))
                throw new TypeError('Not a finite matrix component.');
            result[simple] = value;
        }
        return result;
    }
    function multiplyMatrices(left, right) {
        return {
            a: left.a * right.a + left.c * right.b,
            b: left.b * right.a + left.d * right.b,
            c: left.a * right.c + left.c * right.d,
            d: left.b * right.c + left.d * right.d,
            e: left.a * right.e + left.c * right.f + left.e,
            f: left.b * right.e + left.d * right.f + left.f
        };
    }
    define(SVGMatrix.prototype, 'multiply', function (secondMatrix) {
        var left = matrixState(this);
        var right = readMatrixInit(secondMatrix);
        var product = multiplyMatrices(left, right);
        left.a = product.a;
        left.b = product.b;
        left.c = product.c;
        left.d = product.d;
        left.e = product.e;
        left.f = product.f;
        return this;
    });
    define(SVGMatrix.prototype, 'inverse', function () {
        var state = matrixState(this);
        var det = state.a * state.d - state.b * state.c;
        if (det === 0)
            throw new globalThis.DOMException('The matrix is not invertible.', 'InvalidStateError');
        var result = {
            a: state.d / det, b: -state.b / det,
            c: -state.c / det, d: state.a / det,
            e: (state.c * state.f - state.d * state.e) / det,
            f: (state.b * state.e - state.a * state.f) / det
        };
        state.a = result.a;
        state.b = result.b;
        state.c = result.c;
        state.d = result.d;
        state.e = result.e;
        state.f = result.f;
        return this;
    });
    define(SVGMatrix.prototype, 'translate', function (x, y) {
        var state = matrixState(this);
        var tx = toFloat(x), ty = toFloat(y);
        state.e += state.a * tx + state.c * ty;
        state.f += state.b * tx + state.d * ty;
        return this;
    });
    define(SVGMatrix.prototype, 'scale', function (scaleFactor) {
        return this.scaleNonUniform(scaleFactor, scaleFactor);
    });
    define(SVGMatrix.prototype, 'scaleNonUniform', function (scaleX, scaleY) {
        var state = matrixState(this);
        var sx = toFloat(scaleX), sy = toFloat(scaleY);
        state.a *= sx;
        state.b *= sx;
        state.c *= sy;
        state.d *= sy;
        return this;
    });
    define(SVGMatrix.prototype, 'rotate', function (angle) {
        return this.rotateFromVector(Math.cos(Number(angle) * Math.PI / 180), Math.sin(Number(angle) * Math.PI / 180));
    });
    define(SVGMatrix.prototype, 'rotateFromVector', function (x, y) {
        var state = matrixState(this);
        var nx = toFloat(x), ny = toFloat(y);
        var length = Math.sqrt(nx * nx + ny * ny);
        if (length === 0) {
            state.a = 1;
            state.b = 0;
            state.c = 0;
            state.d = 1;
            return this;
        }
        var cos = nx / length, sin = ny / length;
        var a = cos, b = sin, c = -sin, d = cos;
        var next = multiplyMatrices(state, { a: a, b: b, c: c, d: d, e: 0, f: 0 });
        state.a = next.a;
        state.b = next.b;
        state.c = next.c;
        state.d = next.d;
        state.e = next.e;
        state.f = next.f;
        return this;
    });
    define(SVGMatrix.prototype, 'flipX', function () { return this.scaleNonUniform(-1, 1); });
    define(SVGMatrix.prototype, 'flipY', function () { return this.scaleNonUniform(1, -1); });
    define(SVGMatrix.prototype, 'skewX', function (angle) {
        var state = matrixState(this);
        state.c += Math.tan(Number(angle) * Math.PI / 180) * state.a;
        state.d += Math.tan(Number(angle) * Math.PI / 180) * state.b;
        return this;
    });
    define(SVGMatrix.prototype, 'skewY', function (angle) {
        var state = matrixState(this);
        state.a += Math.tan(Number(angle) * Math.PI / 180) * state.c;
        state.b += Math.tan(Number(angle) * Math.PI / 180) * state.d;
        return this;
    });
    // ----- SVGTransform ----------------------------------------------------
    var SVGTransform = interfaceNamed('SVGTransform');
    var TRANSFORM_STATE = new WeakMap();
    var TRANSFORM_CONSTANTS = {
        SVG_TRANSFORM_UNKNOWN: 0, SVG_TRANSFORM_MATRIX: 1,
        SVG_TRANSFORM_TRANSLATE: 2, SVG_TRANSFORM_SCALE: 3,
        SVG_TRANSFORM_ROTATE: 4, SVG_TRANSFORM_SKEWX: 5,
        SVG_TRANSFORM_SKEWY: 6
    };
    for (var transformConstant in TRANSFORM_CONSTANTS) {
        define(SVGTransform, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
        define(SVGTransform.prototype, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
    }
    function transformState(object) {
        var state = TRANSFORM_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    function makeTransform() {
        var object = Object.create(SVGTransform.prototype);
        TRANSFORM_STATE.set(object, { type: 0, matrix: makeMatrix(), angle: 0,
            guard: null, onChange: null });
        return object;
    }
    function guardTransform(state) {
        if (typeof state.guard === 'function')
            state.guard();
    }
    function changedTransform(state) {
        if (typeof state.onChange === 'function')
            state.onChange();
    }
    accessor(SVGTransform.prototype, 'type', function () { return transformState(this).type; });
    accessor(SVGTransform.prototype, 'matrix', function () { return transformState(this).matrix; });
    accessor(SVGTransform.prototype, 'angle', function () { return transformState(this).angle; });
    define(SVGTransform.prototype, 'setMatrix', function () {
        var state = transformState(this);
        var matrix = arguments.length > 0 ? arguments[0] : undefined;
        guardTransform(state);
        var copy = matrixState(state.matrix);
        if (matrix === undefined || matrix === null) {
            copy.a = 1;
            copy.b = 0;
            copy.c = 0;
            copy.d = 1;
            copy.e = 0;
            copy.f = 0;
        }
        else {
            var m = matrixState(matrix);
            copy.a = m.a;
            copy.b = m.b;
            copy.c = m.c;
            copy.d = m.d;
            copy.e = m.e;
            copy.f = m.f;
        }
        state.type = 1;
        changedTransform(state);
        return undefined;
    });
    define(SVGTransform.prototype, 'setTranslate', function (tx, ty) {
        var state = transformState(this);
        if (arguments.length < 2)
            throw new TypeError('setTranslate needs 2 arguments.');
        guardTransform(state);
        var copy = matrixState(state.matrix);
        copy.a = 1;
        copy.b = 0;
        copy.c = 0;
        copy.d = 1;
        copy.e = Number(tx);
        copy.f = Number(ty);
        state.type = 2;
        changedTransform(state);
    });
    define(SVGTransform.prototype, 'setScale', function (sx, sy) {
        var state = transformState(this);
        if (arguments.length < 2)
            throw new TypeError('setScale needs 2 arguments.');
        guardTransform(state);
        var copy = matrixState(state.matrix);
        copy.a = Number(sx);
        copy.b = 0;
        copy.c = 0;
        copy.d = Number(sy);
        copy.e = 0;
        copy.f = 0;
        state.type = 3;
        changedTransform(state);
    });
    define(SVGTransform.prototype, 'setRotate', function (angle, cx, cy) {
        var state = transformState(this);
        if (arguments.length < 3)
            throw new TypeError('setRotate needs 3 arguments.');
        guardTransform(state);
        var copy = matrixState(state.matrix);
        var radians = Number(angle) * Math.PI / 180;
        var x = Number(cx);
        var y = Number(cy);
        var cos = Math.cos(radians), sin = Math.sin(radians);
        copy.a = cos;
        copy.b = sin;
        copy.c = -sin;
        copy.d = cos;
        copy.e = x - cos * x + sin * y;
        copy.f = y - sin * x - cos * y;
        state.type = 4;
        state.angle = Number(angle);
        changedTransform(state);
    });
    define(SVGTransform.prototype, 'setSkewX', function (angle) {
        var state = transformState(this);
        if (arguments.length < 1)
            throw new TypeError('setSkewX needs 1 argument.');
        guardTransform(state);
        var copy = matrixState(state.matrix);
        copy.a = 1;
        copy.b = 0;
        copy.c = Math.tan(Number(angle) * Math.PI / 180);
        copy.d = 1;
        copy.e = 0;
        copy.f = 0;
        state.type = 5;
        changedTransform(state);
    });
    define(SVGTransform.prototype, 'setSkewY', function (angle) {
        var state = transformState(this);
        if (arguments.length < 1)
            throw new TypeError('setSkewY needs 1 argument.');
        guardTransform(state);
        var copy = matrixState(state.matrix);
        copy.a = 1;
        copy.b = Math.tan(Number(angle) * Math.PI / 180);
        copy.c = 0;
        copy.d = 1;
        copy.e = 0;
        copy.f = 0;
        state.type = 6;
        changedTransform(state);
    });
    globalThis.__zipSvgTransformRead = function (object) {
        var state = transformState(object);
        var m = matrixState(state.matrix);
        return { type: state.type, angle: state.angle,
            a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
    };
    globalThis.__zipSvgTransformWriteRaw = function (object, raw) {
        var state = transformState(object);
        state.type = raw.type;
        state.angle = raw.angle;
        var m = matrixState(state.matrix);
        m.a = raw.a;
        m.b = raw.b;
        m.c = raw.c;
        m.d = raw.d;
        m.e = raw.e;
        m.f = raw.f;
    };
    globalThis.__zipSvgTransformClone = function (object) {
        var copy = makeTransform();
        globalThis.__zipSvgTransformWriteRaw(copy, globalThis.__zipSvgTransformRead(object));
        return copy;
    };
    globalThis.__zipSvgTransformBind = function (object, guard, onChange) {
        var state = transformState(object);
        state.guard = guard;
        state.onChange = onChange;
    };
    // ----- Animated wrappers -----------------------------------------------
    var SVGAnimatedLength = interfaceNamed('SVGAnimatedLength');
    var SVGAnimatedNumber = interfaceNamed('SVGAnimatedNumber');
    var SVGAnimatedAngle = interfaceNamed('SVGAnimatedAngle');
    var SVGAnimatedString = interfaceNamed('SVGAnimatedString');
    var SVGAnimatedBoolean = interfaceNamed('SVGAnimatedBoolean');
    var SVGAnimatedInteger = interfaceNamed('SVGAnimatedInteger');
    var SVGAnimatedRect = interfaceNamed('SVGAnimatedRect');
    var SVGAnimatedEnumeration = interfaceNamed('SVGAnimatedEnumeration');
    var SVGAnimatedTransformList = interfaceNamed('SVGAnimatedTransformList');
    var SVGAnimatedLengthList = interfaceNamed('SVGAnimatedLengthList');
    var SVGAnimatedNumberList = interfaceNamed('SVGAnimatedNumberList');
    var SVGAnimatedPreserveAspectRatio = interfaceNamed('SVGAnimatedPreserveAspectRatio');
    var ANIMATED = new WeakMap();
    function animatedState(object) {
        var state = ANIMATED.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    function makeAnimated(prototype, length, kind, element, attr, options) {
        var object = Object.create(prototype);
        var state = { kind: kind, element: element, attr: attr,
            options: options || {}, baseVal: null, animVal: null };
        state.baseVal = makeBaseValue(state);
        state.animVal = makeAnimValue(state);
        ANIMATED.set(object, state);
        return object;
    }
    function makeBaseValue(state) {
        if (state.kind === 'length') {
            return makeLength({ element: state.element, attr: state.attr,
                defaultText: state.options.defaultValue || '0' });
        }
        if (state.kind === 'angle') {
            return makeAngle({ element: state.element, attr: state.attr,
                defaultText: state.options.defaultValue || '0' });
        }
        return null;
    }
    function makeAnimValue(state) {
        if (state.kind === 'length') {
            return makeLength({ element: state.element, attr: state.attr,
                defaultText: state.options.defaultValue || '0',
                readOnly: true, animated: true });
        }
        if (state.kind === 'angle') {
            return makeAngle({ element: state.element, attr: state.attr,
                defaultText: state.options.defaultValue || '0',
                readOnly: true, animated: true });
        }
        return null;
    }
    accessor(SVGAnimatedLength.prototype, 'baseVal', function () { return animatedState(this).baseVal; });
    accessor(SVGAnimatedLength.prototype, 'animVal', function () {
        var state = animatedState(this);
        return state.animVal === null ? state.baseVal : state.animVal;
    });
    accessor(SVGAnimatedAngle.prototype, 'baseVal', function () { return animatedState(this).baseVal; });
    accessor(SVGAnimatedAngle.prototype, 'animVal', function () {
        var state = animatedState(this);
        return state.animVal === null ? state.baseVal : state.animVal;
    });
    function numberValue(state) {
        var raw = state.element.getAttribute(state.attr);
        var parsed = raw === null ? null : parseNumber(raw);
        if (parsed === null)
            return state.options.defaultValue || 0;
        return parsed;
    }
    function animatedNumberValue(state) {
        var animated = animatedValue(state.element, state.attr);
        if (animated !== null) {
            var parsed = parseNumber(animated);
            if (parsed !== null)
                return parsed;
        }
        return numberValue(state);
    }
    function pairRead(object, animated) {
        var hook = globalThis.__zipSvgPairRead;
        if (typeof hook !== 'function')
            return undefined;
        return hook(object, animated);
    }
    function pairWrite(object, value) {
        var hook = globalThis.__zipSvgPairWrite;
        if (typeof hook !== 'function')
            return false;
        return hook(object, value) === true;
    }
    accessor(SVGAnimatedNumber.prototype, 'baseVal', function () {
        var pair = pairRead(this, false);
        if (pair !== undefined)
            return pair;
        return numberValue(animatedState(this));
    }, function (value) {
        if (pairWrite(this, value))
            return;
        var state = animatedState(this);
        var number = toFloat(value);
        state.element.setAttribute(state.attr, formatNumber(number));
    });
    accessor(SVGAnimatedNumber.prototype, 'animVal', function () {
        var pair = pairRead(this, true);
        if (pair !== undefined)
            return pair;
        return animatedNumberValue(animatedState(this));
    });
    var XLINK_NS = 'http://www.w3.org/1999/xlink';
    function stringValue(state) {
        if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
            var own = typeof state.element.getAttributeNS === 'function'
                ? state.element.getAttributeNS(null, 'href')
                : state.element.getAttribute('href');
            if (own !== null && own !== undefined)
                return String(own);
            var linked = typeof state.element.getAttributeNS === 'function'
                ? state.element.getAttributeNS(XLINK_NS, 'href') : null;
            return linked === null || linked === undefined ? '' : String(linked);
        }
        var raw = state.element.getAttribute(state.attr);
        return raw === null ? '' : String(raw);
    }
    function writeString(state, value) {
        var text = String(value);
        if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
            var hasOwn = typeof state.element.hasAttributeNS === 'function'
                ? state.element.hasAttributeNS(null, 'href')
                : state.element.hasAttribute('href');
            var hasXlink = typeof state.element.hasAttributeNS === 'function' &&
                state.element.hasAttributeNS(XLINK_NS, 'href');
            if (!hasOwn && hasXlink) {
                state.element.setAttributeNS(XLINK_NS, 'xlink:href', text);
            }
            else {
                state.element.setAttribute('href', text);
            }
            return;
        }
        state.element.setAttribute(state.attr, text);
    }
    accessor(SVGAnimatedString.prototype, 'baseVal', function () { return stringValue(animatedState(this)); }, function (value) { writeString(animatedState(this), value); });
    accessor(SVGAnimatedString.prototype, 'animVal', function () {
        var state = animatedState(this);
        var animated = animatedValue(state.element, state.attr);
        if (animated !== null)
            return animated;
        return stringValue(state);
    });
    function booleanValue(state) {
        var raw = state.element.getAttribute(state.attr);
        if (raw === null)
            return false;
        return String(raw).toLowerCase() !== 'false';
    }
    function animatedBooleanValue(state) {
        var animated = animatedValue(state.element, state.attr);
        if (animated !== null)
            return animated.toLowerCase() !== 'false';
        return booleanValue(state);
    }
    accessor(SVGAnimatedBoolean.prototype, 'baseVal', function () { return booleanValue(animatedState(this)); }, function (value) {
        var state = animatedState(this);
        if (value)
            state.element.setAttribute(state.attr, 'true');
        else
            state.element.removeAttribute(state.attr);
    });
    accessor(SVGAnimatedBoolean.prototype, 'animVal', function () { return animatedBooleanValue(animatedState(this)); });
    function integerValue(state) {
        var raw = state.element.getAttribute(state.attr);
        var parsed = raw === null ? null : parseInteger(raw);
        if (parsed === null)
            return state.options.defaultValue || 0;
        return parsed;
    }
    function animatedIntegerValue(state) {
        var animated = animatedValue(state.element, state.attr);
        if (animated !== null) {
            var parsed = parseInteger(animated);
            if (parsed !== null)
                return parsed;
            var numeric = parseNumber(animated);
            if (numeric !== null)
                return Math.round(numeric);
        }
        return integerValue(state);
    }
    accessor(SVGAnimatedInteger.prototype, 'baseVal', function () {
        var pair = pairRead(this, false);
        if (pair !== undefined)
            return pair;
        return integerValue(animatedState(this));
    }, function (value) {
        if (pairWrite(this, value))
            return;
        var state = animatedState(this);
        var number = Number(value);
        if (!Number.isFinite(number))
            number = 0;
        state.element.setAttribute(state.attr, String(number | 0));
    });
    accessor(SVGAnimatedInteger.prototype, 'animVal', function () {
        var pair = pairRead(this, true);
        if (pair !== undefined)
            return pair;
        return animatedIntegerValue(animatedState(this));
    });
    // The wrappers are created once per element and property, so reading a
    // property twice returns the same object (WebIDL [SameObject]).
    var ELEMENT_VALUES = new WeakMap();
    function cachedValue(element, key, make) {
        var table = ELEMENT_VALUES.get(element);
        if (table === undefined) {
            table = Object.create(null);
            ELEMENT_VALUES.set(element, table);
        }
        if (table[key] === undefined)
            table[key] = make();
        return table[key];
    }
    globalThis.__zipSvgAnimatedLength = function (element, attr, defaultValue) {
        return cachedValue(element, 'length:' + attr + ':' + (defaultValue || '0'), function () {
            return makeAnimated(SVGAnimatedLength.prototype, 0, 'length', element, attr, { defaultValue: defaultValue });
        });
    };
    globalThis.__zipSvgAnimatedAngle = function (element, attr, defaultValue) {
        return cachedValue(element, 'angle:' + attr + ':' + (defaultValue || '0'), function () {
            return makeAnimated(SVGAnimatedAngle.prototype, 0, 'angle', element, attr, { defaultValue: defaultValue });
        });
    };
    globalThis.__zipSvgAnimatedNumber = function (element, attr, defaultValue) {
        return cachedValue(element, 'number:' + attr + ':' + (defaultValue || 0), function () {
            return makeAnimated(SVGAnimatedNumber.prototype, 0, 'number', element, attr, { defaultValue: defaultValue });
        });
    };
    globalThis.__zipSvgAnimatedInteger = function (element, attr, defaultValue) {
        return cachedValue(element, 'integer:' + attr + ':' + (defaultValue || 0), function () {
            return makeAnimated(SVGAnimatedInteger.prototype, 0, 'integer', element, attr, { defaultValue: defaultValue });
        });
    };
    globalThis.__zipSvgAnimatedString = function (element, attr) {
        return cachedValue(element, 'string:' + attr, function () {
            return makeAnimated(SVGAnimatedString.prototype, 0, 'string', element, attr, {});
        });
    };
    globalThis.__zipSvgAnimatedBoolean = function (element, attr) {
        return cachedValue(element, 'boolean:' + attr, function () {
            return makeAnimated(SVGAnimatedBoolean.prototype, 0, 'boolean', element, attr, {});
        });
    };
    // ----- Reflected rectangle (viewBox) -----------------------------------
    var RECT_REF_STATE = new WeakMap();
    function parseViewBox(text) {
        var result = { x: 0, y: 0, width: 0, height: 0 };
        if (text === null)
            return result;
        var parts = String(text).replace(TRIM, '').split(/[\s,]+/);
        if (parts.length !== 4)
            return result;
        var values = [];
        for (var index = 0; index < 4; index++) {
            var parsed = parseNumber(parts[index]);
            if (parsed === null)
                return result;
            values.push(parsed);
        }
        if (values[2] < 0 || values[3] < 0)
            return result;
        result.x = values[0];
        result.y = values[1];
        result.width = values[2];
        result.height = values[3];
        return result;
    }
    function syncReflectedRect(state) {
        var raw = state.element.getAttribute(state.attr);
        if (state.animated === true) {
            var animated = animatedValue(state.element, state.attr);
            if (animated !== null)
                raw = animated;
        }
        if (raw === state.lastRaw)
            return state;
        state.lastRaw = raw;
        var values = parseViewBox(raw);
        state.x = values.x;
        state.y = values.y;
        state.width = values.width;
        state.height = values.height;
        return state;
    }
    function writeReflectedRect(state) {
        var text = formatNumber(state.x) + ' ' + formatNumber(state.y) + ' ' +
            formatNumber(state.width) + ' ' + formatNumber(state.height);
        state.lastRaw = text;
        state.element.setAttribute(state.attr, text);
    }
    function makeReflectedRect(element, attr, animatedOnly) {
        var object = Object.create(SVGRect.prototype);
        var state = { element: element, attr: attr, x: 0, y: 0, width: 0, height: 0,
            lastRaw: undefined, animated: animatedOnly === true };
        RECT_REF_STATE.set(object, state);
        syncReflectedRect(state);
        ['x', 'y', 'width', 'height'].forEach(function (name) {
            Object.defineProperty(object, name, {
                configurable: true, enumerable: true,
                get: function () { return syncReflectedRect(state)[name]; },
                set: function (value) {
                    syncReflectedRect(state);
                    state[name] = toFloat(value);
                    writeReflectedRect(state);
                }
            });
        });
        return object;
    }
    accessor(SVGAnimatedRect.prototype, 'baseVal', function () { return animatedState(this).baseVal; });
    accessor(SVGAnimatedRect.prototype, 'animVal', function () { return animatedState(this).animVal; });
    globalThis.__zipSvgAnimatedRect = function (element, attr) {
        return cachedValue(element, 'rect:' + attr, function () {
            var object = Object.create(SVGAnimatedRect.prototype);
            ANIMATED.set(object, { kind: 'rect', element: element, attr: attr,
                baseVal: makeReflectedRect(element, attr, false),
                animVal: makeReflectedRect(element, attr, true) });
            return object;
        });
    };
    // ----- preserveAspectRatio ---------------------------------------------
    var SVGPreserveAspectRatio = interfaceNamed('SVGPreserveAspectRatio');
    var PAR_CONSTANTS = {
        SVG_PRESERVEASPECTRATIO_UNKNOWN: 0, SVG_PRESERVEASPECTRATIO_NONE: 1,
        SVG_PRESERVEASPECTRATIO_XMINYMIN: 2, SVG_PRESERVEASPECTRATIO_XMIDYMIN: 3,
        SVG_PRESERVEASPECTRATIO_XMAXYMIN: 4, SVG_PRESERVEASPECTRATIO_XMINYMID: 5,
        SVG_PRESERVEASPECTRATIO_XMIDYMID: 6, SVG_PRESERVEASPECTRATIO_XMAXYMID: 7,
        SVG_PRESERVEASPECTRATIO_XMINYMAX: 8, SVG_PRESERVEASPECTRATIO_XMIDYMAX: 9,
        SVG_PRESERVEASPECTRATIO_XMAXYMAX: 10
    };
    for (var parConstant in PAR_CONSTANTS) {
        define(SVGPreserveAspectRatio, parConstant, PAR_CONSTANTS[parConstant]);
        define(SVGPreserveAspectRatio.prototype, parConstant, PAR_CONSTANTS[parConstant]);
    }
    var MEET_CONSTANTS = {
        SVG_MEETORSLICE_UNKNOWN: 0, SVG_MEETORSLICE_MEET: 1, SVG_MEETORSLICE_SLICE: 2
    };
    for (var meetConstant in MEET_CONSTANTS) {
        define(SVGPreserveAspectRatio, meetConstant, MEET_CONSTANTS[meetConstant]);
        define(SVGPreserveAspectRatio.prototype, meetConstant, MEET_CONSTANTS[meetConstant]);
    }
    var PAR_ALIGN_KEYWORDS = {
        'none': 1, 'xMinYMin': 2, 'xMidYMin': 3, 'xMaxYMin': 4,
        'xMinYMid': 5, 'xMidYMid': 6, 'xMaxYMid': 7,
        'xMinYMax': 8, 'xMidYMax': 9, 'xMaxYMax': 10
    };
    var PAR_ALIGN_NAMES = ['unknown', 'none', 'xMinYMin', 'xMidYMin', 'xMaxYMin',
        'xMinYMid', 'xMidYMid', 'xMaxYMid', 'xMinYMax', 'xMidYMax', 'xMaxYMax'];
    function parsePreserveAspectRatio(text) {
        var result = { align: 6, meetOrSlice: 1 };
        if (text === null)
            return result;
        var parts = String(text).replace(TRIM, '').split(/\s+/);
        if (parts.length === 0 || parts[0] === '')
            return result;
        if (PAR_ALIGN_KEYWORDS[parts[0]] !== undefined)
            result.align = PAR_ALIGN_KEYWORDS[parts[0]];
        else
            return result;
        if (parts.length > 1) {
            if (parts[1] === 'slice')
                result.meetOrSlice = 2;
            else if (parts[1] === 'meet')
                result.meetOrSlice = 1;
        }
        return result;
    }
    var PAR_STATE = new WeakMap();
    function parState(object) {
        var state = PAR_STATE.get(object);
        if (state === undefined)
            throw new TypeError('Illegal invocation');
        return state;
    }
    function parRead(object) {
        var state = parState(object);
        return parsePreserveAspectRatio(state.element.getAttribute(state.attr));
    }
    function parWrite(object, values) {
        var state = parState(object);
        var align = values.align;
        var meet = values.meetOrSlice;
        if (align < 1 || align > 10)
            throw new TypeError('Invalid alignment.');
        if (meet < 1 || meet > 2)
            throw new TypeError('Invalid meetOrSlice.');
        var text = PAR_ALIGN_NAMES[align] + ' ' + (meet === 2 ? 'slice' : 'meet');
        state.element.setAttribute(state.attr, text);
    }
    function makePreserveAspectRatio(element, attr) {
        var object = Object.create(SVGPreserveAspectRatio.prototype);
        PAR_STATE.set(object, { element: element, attr: attr });
        return object;
    }
    accessor(SVGPreserveAspectRatio.prototype, 'align', function () { return parRead(this).align; }, function (value) {
        var current = parRead(this);
        current.align = toUint16(value);
        parWrite(this, current);
    });
    accessor(SVGPreserveAspectRatio.prototype, 'meetOrSlice', function () { return parRead(this).meetOrSlice; }, function (value) {
        var current = parRead(this);
        current.meetOrSlice = toUint16(value);
        parWrite(this, current);
    });
    var PAR_ANIMATED_STATE = new WeakMap();
    accessor(SVGAnimatedPreserveAspectRatio.prototype, 'baseVal', function () { return PAR_ANIMATED_STATE.get(this).baseVal; });
    accessor(SVGAnimatedPreserveAspectRatio.prototype, 'animVal', function () { return PAR_ANIMATED_STATE.get(this).animVal; });
    globalThis.__zipSvgAnimatedPreserveAspectRatio = function (element, attr) {
        return cachedValue(element, 'par:' + attr, function () {
            var object = Object.create(SVGAnimatedPreserveAspectRatio.prototype);
            PAR_ANIMATED_STATE.set(object, { baseVal: makePreserveAspectRatio(element, attr),
                animVal: makePreserveAspectRatio(element, attr) });
            return object;
        });
    };
    // ----- SVGAnimatedEnumeration ------------------------------------------
    var ENUM_STATE = new WeakMap();
    function enumBaseValue(state) {
        var raw = state.element.getAttribute(state.attr);
        if (state.options.orient) {
            if (raw === null)
                return 2;
            var text = String(raw).replace(TRIM, '');
            if (text === 'auto')
                return 1;
            if (text === 'auto-start-reverse')
                return 3;
            return 2;
        }
        if (raw === null)
            return state.options.initial;
        var keyword = String(raw).replace(TRIM, '');
        for (var key in state.options.values) {
            if (state.options.values[key] === keyword)
                return Number(key);
        }
        return state.options.initial;
    }
    function enumSetter(state, value) {
        var number = Number(value);
        if (!Number.isFinite(number))
            number = 0;
        number = Math.trunc(number);
        number = number % 65536;
        if (number < 0)
            number += 65536;
        if (state.options.orient) {
            if (number === 1) {
                state.element.setAttribute(state.attr, 'auto');
                return;
            }
            if (number === 3) {
                state.element.setAttribute(state.attr, 'auto-start-reverse');
                return;
            }
            if (number === 2) {
                var raw = state.element.getAttribute(state.attr);
                if (raw !== null && parseAngle(raw) !== null)
                    return;
                state.element.setAttribute(state.attr, '0');
                return;
            }
            throw new TypeError('The provided value is not a valid enumeration value.');
        }
        var keyword = state.options.values[number];
        if (keyword === undefined) {
            throw new TypeError('The provided value is not a valid enumeration value.');
        }
        state.element.setAttribute(state.attr, keyword);
    }
    accessor(SVGAnimatedEnumeration.prototype, 'baseVal', function () { return enumBaseValue(ENUM_STATE.get(this)); }, function (value) { enumSetter(ENUM_STATE.get(this), value); });
    accessor(SVGAnimatedEnumeration.prototype, 'animVal', function () {
        var state = ENUM_STATE.get(this);
        var animated = animatedValue(state.element, state.attr);
        if (animated !== null) {
            var trimmed = animated.replace(TRIM, '');
            if (state.options.orient) {
                if (trimmed === 'auto')
                    return 1;
                if (trimmed === 'auto-start-reverse')
                    return 3;
                return 2;
            }
            for (var key in state.options.values) {
                if (state.options.values[key] === trimmed)
                    return Number(key);
            }
        }
        return enumBaseValue(state);
    });
    globalThis.__zipSvgAnimatedEnumeration = function (element, attr, options) {
        var key = 'enum:' + attr + ':' + options.initial;
        return cachedValue(element, key, function () {
            var object = Object.create(SVGAnimatedEnumeration.prototype);
            ENUM_STATE.set(object, { element: element, attr: attr, options: options });
            return object;
        });
    };
    // Expose the factories for the list and element modules.
    globalThis.__zipSvgInterfaceNamed = interfaceNamed;
    globalThis.__zipSvgParseNumber = parseNumber;
    globalThis.__zipSvgParseInteger = parseInteger;
    globalThis.__zipSvgParseLength = parseLength;
    globalThis.__zipSvgFormatNumber = formatNumber;
    globalThis.__zipSvgAnimatedNumberPrototype = SVGAnimatedNumber.prototype;
    globalThis.__zipSvgAnimatedIntegerPrototype = SVGAnimatedInteger.prototype;
    globalThis.__zipSvgAngleRead = function (object) {
        var state = angleState(object);
        return { unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits };
    };
    globalThis.__zipSvgAngleText = function (raw) {
        return angleText(raw);
    };
    globalThis.__zipSvgMakeLength = makeLength;
    globalThis.__zipSvgMakeNumber = makeNumber;
    globalThis.__zipSvgMakeAngle = makeAngle;
    globalThis.__zipSvgMakeRect = makeRect;
    globalThis.__zipSvgMakePoint = makePoint;
    globalThis.__zipSvgMakeMatrix = makeMatrix;
    globalThis.__zipSvgMakeTransform = function (matrix) {
        var object = makeTransform();
        if (matrix !== undefined && matrix !== null) {
            var values = matrixState(matrix);
            globalThis.__zipSvgTransformWriteRaw(object, { type: 1, angle: 0, a: values.a, b: values.b, c: values.c,
                d: values.d, e: values.e, f: values.f });
        }
        return object;
    };
})();
