  // ----- SVGAnimatedEnumeration ------------------------------------------

  interface EnumOptions { initial: number; orient?: boolean; values?: Record<string, string>; }
  interface EnumState { element: Element; attr: string; options: EnumOptions; }
  var ENUM_STATE = new WeakMap<object, EnumState>();
  function enumBaseValue(state: EnumState): number {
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
    for (var key in state.options.values ?? {}) {
      if (state.options.values![key] === keyword) return Number(key);
    }
    return state.options.initial;
  }
  function enumSetter(state: EnumState, value: unknown): void {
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
    var keyword = state.options.values![number];
    if (keyword === undefined) {
      throw new TypeError('The provided value is not a valid enumeration value.');
    }
    state.element.setAttribute(state.attr, keyword);
  }
  accessor(SVGAnimatedEnumeration.prototype, 'baseVal',
    function () { return enumBaseValue(ENUM_STATE.get(this)!); },
    function (value) { enumSetter(ENUM_STATE.get(this)!, value); });
  accessor(SVGAnimatedEnumeration.prototype, 'animVal',
    function () {
      var state = ENUM_STATE.get(this)!;
      var animated = animatedValue(state.element, state.attr);
      if (animated !== null) {
        var trimmed = animated.replace(TRIM, '');
        if (state.options.orient) {
          if (trimmed === 'auto') return 1;
          if (trimmed === 'auto-start-reverse') return 3;
          return 2;
        }
        for (var key in state.options.values ?? {}) {
          if (state.options.values![key] === trimmed) return Number(key);
        }
      }
      return enumBaseValue(state);
    });
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedEnumeration'] = function (element: Element, attr: string, options: EnumOptions) {
    var key = 'enum:' + attr + ':' + options.initial;
    return cachedValue(element, key, function () {
      var object = Object.create(SVGAnimatedEnumeration.prototype);
      ENUM_STATE.set(object, {element: element, attr: attr, options: options});
      return object;
    });
  };

  // Expose the factories for the list and element modules.
  (globalThis as unknown as Record<string, unknown>)['__zipSvgInterfaceNamed'] = interfaceNamed;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgParseNumber'] = parseNumber;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgParseInteger'] = parseInteger;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgParseLength'] = parseLength;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgFormatNumber'] = formatNumber;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedNumberPrototype'] = SVGAnimatedNumber.prototype;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedIntegerPrototype'] = SVGAnimatedInteger.prototype;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAngleRead'] = function (object: object) {
    var state = angleState(object);
    return {unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits};
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAngleText'] = function (raw: unknown) {
    return angleText(raw as AngleState);
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeLength'] = makeLength;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeNumber'] = makeNumber;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeAngle'] = makeAngle;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeRect'] = makeRect;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakePoint'] = makePoint;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeMatrix'] = makeMatrix;
  (globalThis as unknown as Record<string, unknown>)['__zipSvgMakeTransform'] = function (matrix: object | null | undefined) {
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
