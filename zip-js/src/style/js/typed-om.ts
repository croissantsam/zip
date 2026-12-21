  interface KeywordValue { value: string; }
  interface UnitValue { value: number; unit: string; }
  interface StyleMap { _element?: Element; }
  interface StylableElement extends Element { style: CSSStyleDeclaration; }
  type UnitCtor = new (value: unknown, unit: unknown) => UnitValue;
  type KeywordCtor = new (value: unknown) => KeywordValue;
  function CSSKeywordValue(this: KeywordValue, value: unknown) {
    if (!(this instanceof CSSKeywordValue)) {
      throw new TypeError("Failed to construct 'CSSKeywordValue': Please use the 'new' operator.");
    }
    this.value = String(value);
  }
  CSSKeywordValue.prototype.toString = function (this: KeywordValue) { return this.value; };
  Object.defineProperty(CSSKeywordValue.prototype, Symbol.toStringTag, {
    value: 'CSSKeywordValue', configurable: true
  });
  (globalThis as unknown as { CSSKeywordValue: unknown }).CSSKeywordValue = CSSKeywordValue;

  function CSSUnitValue(this: UnitValue, value: unknown, unit: unknown) {
    if (!(this instanceof CSSUnitValue)) {
      throw new TypeError("Failed to construct 'CSSUnitValue': Please use the 'new' operator.");
    }
    this.value = Number(value);
    this.unit = String(unit);
  }
  CSSUnitValue.prototype.toString = function (this: UnitValue) {
    return String(this.value) + (this.unit === 'number' ? '' : this.unit);
  };
  Object.defineProperty(CSSUnitValue.prototype, Symbol.toStringTag, {
    value: 'CSSUnitValue', configurable: true
  });
  (globalThis as unknown as { CSSUnitValue: unknown }).CSSUnitValue = CSSUnitValue;
  if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
    (globalThis as unknown as { CSS: Record<string, unknown> }).CSS = {};
  }
  ['px', 'cm', 'mm', 'q', 'in', 'pt', 'pc', 'em', 'ex', 'ch', 'rem',
   'lh', 'rlh', 'vw', 'vh', 'vmin', 'vmax', 'vb', 'vi', 'svw', 'svh',
   'lvw', 'lvh', 'dvw', 'dvh', 'cap', 'ic'].forEach(function (unit) {
    if (typeof (globalThis.CSS as unknown as Record<string, unknown>)[unit] !== 'function') {
      (globalThis.CSS as unknown as Record<string, unknown>)[unit] = function (value: unknown) {
        return new (CSSUnitValue as unknown as UnitCtor)(value, unit);
      };
    }
  });
  if (typeof (globalThis.CSS as unknown as { number: unknown }).number !== 'function') {
    (globalThis.CSS as unknown as { number: unknown }).number = function (value: unknown) {
      return new (CSSUnitValue as unknown as UnitCtor)(value, 'number');
    };
  }
  if (typeof (globalThis.CSS as unknown as { percent: unknown }).percent !== 'function') {
    (globalThis.CSS as unknown as { percent: unknown }).percent = function (value: unknown) {
      return new (CSSUnitValue as unknown as UnitCtor)(value, '%');
    };
  }

  function StylePropertyMap() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StylePropertyMap.prototype, Symbol.toStringTag, {
    value: 'StylePropertyMap', configurable: true
  });
  var STYLE_MAPS = new WeakMap();
  function styleMapFor(element: Element): StyleMap {
    var existing = STYLE_MAPS.get(element);
    if (existing !== undefined) return existing;
    var map = Object.create(StylePropertyMap.prototype);
    Object.defineProperty(map, '_element', {value: element, configurable: true});
    STYLE_MAPS.set(element, map);
    return map;
  }
  function styleMapElement(map: unknown): StylableElement {
    if (!map || typeof map !== 'object' ||
        (map as StyleMap)._element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return (map as StyleMap)._element! as StylableElement;
  }
  Object.defineProperties(StylePropertyMap.prototype, {
    size: {
      get: function (this: StyleMap) { return styleMapElement(this).style.length; },
      configurable: true
    },
    set: {
      value: function (this: StyleMap, property: unknown, value: unknown) {
        var element = styleMapElement(this);
        var text = value !== null && typeof value === 'object' &&
          (value as { value?: unknown }).value !== undefined
          ? ((value as { unit?: unknown }).unit !== undefined &&
             (value as { unit?: unknown }).unit !== null
              ? String((value as { value?: unknown }).value) +
                String((value as { unit?: unknown }).unit)
              : String((value as { value?: unknown }).value))
          : String(value);
        element.style.setProperty(String(property), text);
      },
      writable: true, configurable: true
    },
    get: {
      value: function (this: StyleMap, property: unknown) {
        var element = styleMapElement(this);
        var value = element.style.getPropertyValue(String(property));
        if (value === '') return undefined;
        var dimension = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(value.trim());
        if (dimension !== null) {
          return new (CSSUnitValue as unknown as UnitCtor)(Number(dimension[1]), dimension[2]);
        }
        return new (CSSKeywordValue as unknown as KeywordCtor)(value);
      },
      writable: true, configurable: true
    },
    has: {
      value: function (this: StyleMap, property: unknown) {
        return styleMapElement(this).style.getPropertyValue(String(property)) !== '';
      },
      writable: true, configurable: true
    },
    delete: {
      value: function (this: StyleMap, property: unknown) {
        var element = styleMapElement(this);
        var had = element.style.getPropertyValue(String(property)) !== '';
        element.style.removeProperty(String(property));
        return had;
      },
      writable: true, configurable: true
    },
    clear: {
      value: function (this: StyleMap) {
        var element = styleMapElement(this);
        var names: string[] = [];
        for (var index = 0; index < element.style.length; index++) {
          names.push(element.style[index]!);
        }
        for (var at = 0; at < names.length; at++) {
          element.style.removeProperty(names[at]!);
        }
      },
      writable: true, configurable: true
    }
  });
  (globalThis as unknown as { StylePropertyMap: unknown }).StylePropertyMap = StylePropertyMap;
  Object.defineProperty(Element.prototype, 'attributeStyleMap', {
    get: function (this: Element) { return styleMapFor(requireElement(this)); },
    enumerable: true, configurable: true
  });

