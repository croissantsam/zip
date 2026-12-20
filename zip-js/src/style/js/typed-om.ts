  function CSSKeywordValue(value) {
    if (!(this instanceof CSSKeywordValue)) {
      throw new TypeError("Failed to construct 'CSSKeywordValue': Please use the 'new' operator.");
    }
    this.value = String(value);
  }
  CSSKeywordValue.prototype.toString = function () { return this.value; };
  Object.defineProperty(CSSKeywordValue.prototype, Symbol.toStringTag, {
    value: 'CSSKeywordValue', configurable: true
  });
  (globalThis as unknown as { CSSKeywordValue: unknown }).CSSKeywordValue = CSSKeywordValue;

  function CSSUnitValue(value, unit) {
    if (!(this instanceof CSSUnitValue)) {
      throw new TypeError("Failed to construct 'CSSUnitValue': Please use the 'new' operator.");
    }
    this.value = Number(value);
    this.unit = String(unit);
  }
  CSSUnitValue.prototype.toString = function () {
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
    if (typeof globalThis.CSS[unit] !== 'function') {
      globalThis.CSS[unit] = function (value) {
        return new CSSUnitValue(value, unit);
      };
    }
  });
  if (typeof globalThis.CSS.number !== 'function') {
    globalThis.CSS.number = function (value) {
      return new CSSUnitValue(value, 'number');
    };
  }
  if (typeof globalThis.CSS.percent !== 'function') {
    globalThis.CSS.percent = function (value) {
      return new CSSUnitValue(value, '%');
    };
  }

  function StylePropertyMap() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StylePropertyMap.prototype, Symbol.toStringTag, {
    value: 'StylePropertyMap', configurable: true
  });
  var STYLE_MAPS = new WeakMap();
  function styleMapFor(element) {
    var existing = STYLE_MAPS.get(element);
    if (existing !== undefined) return existing;
    var map = Object.create(StylePropertyMap.prototype);
    Object.defineProperty(map, '_element', {value: element, configurable: true});
    STYLE_MAPS.set(element, map);
    return map;
  }
  function styleMapElement(map) {
    if (!map || typeof map !== 'object' || map._element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return map._element;
  }
  Object.defineProperties(StylePropertyMap.prototype, {
    size: {
      get: function () { return styleMapElement(this).style.length; },
      configurable: true
    },
    set: {
      value: function (property, value) {
        var element = styleMapElement(this);
        var text = value !== null && typeof value === 'object' && value.value !== undefined
          ? (value.unit !== undefined && value.unit !== null
              ? String(value.value) + String(value.unit)
              : String(value.value))
          : String(value);
        element.style.setProperty(String(property), text);
      },
      writable: true, configurable: true
    },
    get: {
      value: function (property) {
        var element = styleMapElement(this);
        var value = element.style.getPropertyValue(String(property));
        if (value === '') return undefined;
        var dimension = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(value.trim());
        if (dimension !== null) {
          return new CSSUnitValue(Number(dimension[1]), dimension[2]);
        }
        return new CSSKeywordValue(value);
      },
      writable: true, configurable: true
    },
    has: {
      value: function (property) {
        return styleMapElement(this).style.getPropertyValue(String(property)) !== '';
      },
      writable: true, configurable: true
    },
    delete: {
      value: function (property) {
        var element = styleMapElement(this);
        var had = element.style.getPropertyValue(String(property)) !== '';
        element.style.removeProperty(String(property));
        return had;
      },
      writable: true, configurable: true
    },
    clear: {
      value: function () {
        var element = styleMapElement(this);
        var names = [];
        for (var index = 0; index < element.style.length; index++) {
          names.push(element.style[index]);
        }
        for (var at = 0; at < names.length; at++) {
          element.style.removeProperty(names[at]);
        }
      },
      writable: true, configurable: true
    }
  });
  (globalThis as unknown as { StylePropertyMap: unknown }).StylePropertyMap = StylePropertyMap;
  Object.defineProperty(Element.prototype, 'attributeStyleMap', {
    get: function () { return styleMapFor(requireElement(this)); },
    enumerable: true, configurable: true
  });

