  // ----- SVGAnimatedEnumeration ------------------------------------------

  var ENUM_STATE = new WeakMap();
  function enumBaseValue(state) {
    var raw = state.element.getAttribute(state.attr);
    if (state.options.orient) {
      if (raw === null) return 2;
      var text = String(raw).replace(TRIM, '');
      if (text === 'auto') return 1;
      if (text === 'auto-start-reverse') return 3;
      return 2;
    }
    if (raw === null) return state.options.initial;
    var keyword = String(raw).replace(TRIM, '');
    for (var key in state.options.values) {
      if (state.options.values[key] === keyword) return Number(key);
    }
    return state.options.initial;
  }
  function enumSetter(state, value) {
    var number = Number(value);
    if (!Number.isFinite(number)) number = 0;
    number = Math.trunc(number);
    number = number % 65536;
    if (number < 0) number += 65536;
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
        if (raw !== null && parseAngle(raw) !== null) return;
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
  accessor(SVGAnimatedEnumeration.prototype, 'baseVal',
    function () { return enumBaseValue(ENUM_STATE.get(this)); },
    function (value) { enumSetter(ENUM_STATE.get(this), value); });
  accessor(SVGAnimatedEnumeration.prototype, 'animVal',
    function () {
      var state = ENUM_STATE.get(this);
      var animated = animatedValue(state.element, state.attr);
      if (animated !== null) {
        var trimmed = animated.replace(TRIM, '');
        if (state.options.orient) {
          if (trimmed === 'auto') return 1;
          if (trimmed === 'auto-start-reverse') return 3;
          return 2;
        }
        for (var key in state.options.values) {
          if (state.options.values[key] === trimmed) return Number(key);
        }
      }
      return enumBaseValue(state);
    });
  globalThis.__zipSvgAnimatedEnumeration = function (element, attr, options: { initial: number; orient?: boolean; values?: Record<string, string> }) {
    var key = 'enum:' + attr + ':' + options.initial;
    return cachedValue(element, key, function () {
      var object = Object.create(SVGAnimatedEnumeration.prototype);
      ENUM_STATE.set(object, {element: element, attr: attr, options: options});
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
    return {unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits};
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
      globalThis.__zipSvgTransformWriteRaw(object,
        {type: 1, angle: 0, a: values.a, b: values.b, c: values.c,
         d: values.d, e: values.e, f: values.f});
    }
    return object;
  };
})();
