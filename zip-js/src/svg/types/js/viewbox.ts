  // ----- SVGTransform ----------------------------------------------------

  var SVGTransform = interfaceNamed('SVGTransform');
  interface MatrixValues { a: number; b: number; c: number; d: number; e: number; f: number; }
  interface TransformState { type: number; matrix: object; angle: number; guard: unknown; onChange: unknown; }
  interface AnimatedOptions { defaultValue?: string; }
  interface AnimatedState { kind: string; element: Element; attr: string; options: AnimatedOptions; baseVal: unknown; animVal: unknown; }
  var TRANSFORM_STATE = new WeakMap<object, TransformState>();
  var TRANSFORM_CONSTANTS: Record<string, number> = {
    SVG_TRANSFORM_UNKNOWN: 0, SVG_TRANSFORM_MATRIX: 1,
    SVG_TRANSFORM_TRANSLATE: 2, SVG_TRANSFORM_SCALE: 3,
    SVG_TRANSFORM_ROTATE: 4, SVG_TRANSFORM_SKEWX: 5,
    SVG_TRANSFORM_SKEWY: 6
  };
  for (var transformConstant in TRANSFORM_CONSTANTS) {
    define(SVGTransform, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
    define(SVGTransform.prototype, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
  }
  function transformState(object: object): TransformState {
    var state = TRANSFORM_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  function makeTransform() {
    var object = Object.create(SVGTransform.prototype);
    TRANSFORM_STATE.set(object, {type: 0, matrix: makeMatrix(), angle: 0,
                                 guard: null, onChange: null});
    return object;
  }
  function guardTransform(state: TransformState): void {
    if (typeof state.guard === 'function') state.guard();
  }
  function changedTransform(state: TransformState): void {
    if (typeof state.onChange === 'function') state.onChange();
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
      copy.a = 1; copy.b = 0; copy.c = 0; copy.d = 1; copy.e = 0; copy.f = 0;
    } else {
      var m = matrixState(matrix);
      copy.a = m.a; copy.b = m.b; copy.c = m.c; copy.d = m.d; copy.e = m.e; copy.f = m.f;
    }
    state.type = 1;
    changedTransform(state);
    return undefined;
  });
  define(SVGTransform.prototype, 'setTranslate', function (tx, ty) {
    var state = transformState(this);
    if (arguments.length < 2) throw new TypeError('setTranslate needs 2 arguments.');
    guardTransform(state);
    var copy = matrixState(state.matrix);
    copy.a = 1; copy.b = 0; copy.c = 0; copy.d = 1;
    copy.e = Number(tx); copy.f = Number(ty);
    state.type = 2;
    changedTransform(state);
  });
  define(SVGTransform.prototype, 'setScale', function (sx, sy) {
    var state = transformState(this);
    if (arguments.length < 2) throw new TypeError('setScale needs 2 arguments.');
    guardTransform(state);
    var copy = matrixState(state.matrix);
    copy.a = Number(sx); copy.b = 0; copy.c = 0;
    copy.d = Number(sy); copy.e = 0; copy.f = 0;
    state.type = 3;
    changedTransform(state);
  });
  define(SVGTransform.prototype, 'setRotate', function (angle, cx, cy) {
    var state = transformState(this);
    if (arguments.length < 3) throw new TypeError('setRotate needs 3 arguments.');
    guardTransform(state);
    var copy = matrixState(state.matrix);
    var radians = Number(angle) * Math.PI / 180;
    var x = Number(cx);
    var y = Number(cy);
    var cos = Math.cos(radians), sin = Math.sin(radians);
    copy.a = cos; copy.b = sin; copy.c = -sin; copy.d = cos;
    copy.e = x - cos * x + sin * y;
    copy.f = y - sin * x - cos * y;
    state.type = 4;
    state.angle = Number(angle);
    changedTransform(state);
  });
  define(SVGTransform.prototype, 'setSkewX', function (angle) {
    var state = transformState(this);
    if (arguments.length < 1) throw new TypeError('setSkewX needs 1 argument.');
    guardTransform(state);
    var copy = matrixState(state.matrix);
    copy.a = 1; copy.b = 0; copy.c = Math.tan(Number(angle) * Math.PI / 180); copy.d = 1;
    copy.e = 0; copy.f = 0;
    state.type = 5;
    changedTransform(state);
  });
  define(SVGTransform.prototype, 'setSkewY', function (angle) {
    var state = transformState(this);
    if (arguments.length < 1) throw new TypeError('setSkewY needs 1 argument.');
    guardTransform(state);
    var copy = matrixState(state.matrix);
    copy.a = 1; copy.b = Math.tan(Number(angle) * Math.PI / 180); copy.c = 0; copy.d = 1;
    copy.e = 0; copy.f = 0;
    state.type = 6;
    changedTransform(state);
  });
  (globalThis as unknown as Record<string, unknown>)['__zipSvgTransformRead'] = function (object: object) {
    var state = transformState(object);
    var m = matrixState(state.matrix);
    return {type: state.type, angle: state.angle,
            a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f};
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgTransformWriteRaw'] = function (object: object, raw: { type: number; angle: number; a: number; b: number; c: number; d: number; e: number; f: number }) {
    var state = transformState(object);
    state.type = raw.type;
    state.angle = raw.angle;
    var m = matrixState(state.matrix);
    m.a = raw.a; m.b = raw.b; m.c = raw.c;
    m.d = raw.d; m.e = raw.e; m.f = raw.f;
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgTransformClone'] = function (object: object) {
    var copy = makeTransform();
    globalThis.__zipSvgTransformWriteRaw(copy, globalThis.__zipSvgTransformRead(object) as { type: number; angle: number; a: number; b: number; c: number; d: number; e: number; f: number });
    return copy;
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgTransformBind'] = function (object: object, guard: unknown, onChange: unknown) {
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

  var ANIMATED = new WeakMap<object, AnimatedState>();
  function animatedState(object: object): AnimatedState {
    var state = ANIMATED.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  function makeAnimated(prototype: object, length: number, kind: string, element: Element, attr: string, options: AnimatedOptions) {
    var object = Object.create(prototype);
    var state: AnimatedState = {kind: kind, element: element, attr: attr,
                 options: options || {}, baseVal: null, animVal: null};
    state.baseVal = makeBaseValue(state);
    state.animVal = makeAnimValue(state);
    ANIMATED.set(object, state);
    return object;
  }
  function makeBaseValue(state: AnimatedState): unknown {
    if (state.kind === 'length') {
      return makeLength({element: state.element, attr: state.attr,
                         defaultText: state.options.defaultValue || '0'});
    }
    if (state.kind === 'angle') {
      return makeAngle({element: state.element, attr: state.attr,
                        defaultText: state.options.defaultValue || '0'});
    }
    return null;
  }
  function makeAnimValue(state: AnimatedState): unknown {
    if (state.kind === 'length') {
      return makeLength({element: state.element, attr: state.attr,
                         defaultText: state.options.defaultValue || '0',
                         readOnly: true, animated: true});
    }
    if (state.kind === 'angle') {
      return makeAngle({element: state.element, attr: state.attr,
                        defaultText: state.options.defaultValue || '0',
                        readOnly: true, animated: true});
    }
    return null;
  }
  accessor(SVGAnimatedLength.prototype, 'baseVal',
    function () { return animatedState(this).baseVal; });
  accessor(SVGAnimatedLength.prototype, 'animVal',
    function () {
      var state = animatedState(this);
      return state.animVal === null ? state.baseVal : state.animVal;
    });
  accessor(SVGAnimatedAngle.prototype, 'baseVal',
    function () { return animatedState(this).baseVal; });
  accessor(SVGAnimatedAngle.prototype, 'animVal',
    function () {
      var state = animatedState(this);
      return state.animVal === null ? state.baseVal : state.animVal;
    });

  function numberValue(state: AnimatedState): number {
    var raw = state.element.getAttribute(state.attr);
    var parsed = raw === null ? null : parseNumber(raw);
    if (parsed === null) return (state.options.defaultValue as unknown as number) || 0;
    return parsed;
  }
  function animatedNumberValue(state: AnimatedState): number {
    var animated = animatedValue(state.element, state.attr);
    if (animated !== null) {
      var parsed = parseNumber(animated);
      if (parsed !== null) return parsed;
    }
    return numberValue(state);
  }
  function pairRead(object: object, animated: boolean): unknown {
    var hook = globalThis.__zipSvgPairRead;
    if (typeof hook !== 'function') return undefined;
    return hook(object, animated);
  }
  function pairWrite(object: object, value: unknown): boolean {
    var hook = globalThis.__zipSvgPairWrite;
    if (typeof hook !== 'function') return false;
    return hook(object, value) === true;
  }
  accessor(SVGAnimatedNumber.prototype, 'baseVal',
    function () {
      var pair = pairRead(this, false);
      if (pair !== undefined) return pair;
      return numberValue(animatedState(this));
    },
    function (value) {
      if (pairWrite(this, value)) return;
      var state = animatedState(this);
      var number = toFloat(value);
      state.element.setAttribute(state.attr, formatNumber(number));
    });
  accessor(SVGAnimatedNumber.prototype, 'animVal',
    function () {
      var pair = pairRead(this, true);
      if (pair !== undefined) return pair;
      return animatedNumberValue(animatedState(this));
    });

  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  function stringValue(state: AnimatedState): string {
    if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
      var own = typeof state.element.getAttributeNS === 'function'
        ? state.element.getAttributeNS(null, 'href')
        : state.element.getAttribute('href');
      if (own !== null && own !== undefined) return String(own);
      var linked = typeof state.element.getAttributeNS === 'function'
        ? state.element.getAttributeNS(XLINK_NS, 'href') : null;
      return linked === null || linked === undefined ? '' : String(linked);
    }
    var raw = state.element.getAttribute(state.attr);
    return raw === null ? '' : String(raw);
  }
  function writeString(state: AnimatedState, value: unknown): void {
    var text = String(value);
    if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
      var hasOwn = typeof state.element.hasAttributeNS === 'function'
        ? state.element.hasAttributeNS(null, 'href')
        : state.element.hasAttribute('href');
      var hasXlink = typeof state.element.hasAttributeNS === 'function' &&
        state.element.hasAttributeNS(XLINK_NS, 'href');
      if (!hasOwn && hasXlink) {
        state.element.setAttributeNS(XLINK_NS, 'xlink:href', text);
      } else {
        state.element.setAttribute('href', text);
      }
      return;
    }
    state.element.setAttribute(state.attr, text);
  }
  accessor(SVGAnimatedString.prototype, 'baseVal',
    function () { return stringValue(animatedState(this)); },
    function (value) { writeString(animatedState(this), value); });
  accessor(SVGAnimatedString.prototype, 'animVal',
    function () {
      var state = animatedState(this);
      var animated = animatedValue(state.element, state.attr);
      if (animated !== null) return animated;
      return stringValue(state);
    });

  function booleanValue(state: AnimatedState): boolean {
    var raw = state.element.getAttribute(state.attr);
    if (raw === null) return false;
    return String(raw).toLowerCase() !== 'false';
  }
  function animatedBooleanValue(state: AnimatedState): boolean {
    var animated = animatedValue(state.element, state.attr);
    if (animated !== null) return animated.toLowerCase() !== 'false';
    return booleanValue(state);
  }
  accessor(SVGAnimatedBoolean.prototype, 'baseVal',
    function () { return booleanValue(animatedState(this)); },
    function (value) {
      var state = animatedState(this);
      if (value) state.element.setAttribute(state.attr, 'true');
      else state.element.removeAttribute(state.attr);
    });
  accessor(SVGAnimatedBoolean.prototype, 'animVal',
    function () { return animatedBooleanValue(animatedState(this)); });

  function integerValue(state: AnimatedState): number {
    var raw = state.element.getAttribute(state.attr);
    var parsed = raw === null ? null : parseInteger(raw);
    if (parsed === null) return (state.options.defaultValue as unknown as number) || 0;
    return parsed;
  }
  function animatedIntegerValue(state: AnimatedState): number {
    var animated = animatedValue(state.element, state.attr);
    if (animated !== null) {
      var parsed = parseInteger(animated);
      if (parsed !== null) return parsed;
      var numeric = parseNumber(animated);
      if (numeric !== null) return Math.round(numeric);
    }
    return integerValue(state);
  }
  accessor(SVGAnimatedInteger.prototype, 'baseVal',
    function () {
      var pair = pairRead(this, false);
      if (pair !== undefined) return pair;
      return integerValue(animatedState(this));
    },
    function (value) {
      if (pairWrite(this, value)) return;
      var state = animatedState(this);
      var number = Number(value);
      if (!Number.isFinite(number)) number = 0;
      state.element.setAttribute(state.attr, String(number | 0));
    });
  accessor(SVGAnimatedInteger.prototype, 'animVal',
    function () {
      var pair = pairRead(this, true);
      if (pair !== undefined) return pair;
      return animatedIntegerValue(animatedState(this));
    });

  // The wrappers are created once per element and property, so reading a
  // property twice returns the same object (WebIDL [SameObject]).
  var ELEMENT_VALUES = new WeakMap<object, Record<string, unknown>>();
  function cachedValue(element: object, key: string, make: () => unknown): unknown {
    var table = ELEMENT_VALUES.get(element);
    if (table === undefined) {
      table = Object.create(null) as Record<string, unknown>;
      ELEMENT_VALUES.set(element, table);
    }
    if (table[key] === undefined) table[key] = make();
    return table[key];
  }
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedLength'] = function (element: Element, attr: string, defaultValue: string | undefined) {
    return cachedValue(element, 'length:' + attr + ':' + (defaultValue || '0'),
      function () { return makeAnimated(SVGAnimatedLength.prototype, 0, 'length',
                                        element, attr, {defaultValue: defaultValue as unknown as string}); });
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedAngle'] = function (element: Element, attr: string, defaultValue: string | undefined) {
    return cachedValue(element, 'angle:' + attr + ':' + (defaultValue || '0'),
      function () { return makeAnimated(SVGAnimatedAngle.prototype, 0, 'angle',
                                        element, attr, {defaultValue: defaultValue as unknown as string}); });
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedNumber'] = function (element: Element, attr: string, defaultValue: number | undefined) {
    return cachedValue(element, 'number:' + attr + ':' + (defaultValue || 0),
      function () { return makeAnimated(SVGAnimatedNumber.prototype, 0, 'number',
                                        element, attr, {defaultValue: defaultValue as unknown as string}); });
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedInteger'] = function (element: Element, attr: string, defaultValue: number | undefined) {
    return cachedValue(element, 'integer:' + attr + ':' + (defaultValue || 0),
      function () { return makeAnimated(SVGAnimatedInteger.prototype, 0, 'integer',
                                        element, attr, {defaultValue: defaultValue as unknown as string}); });
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedString'] = function (element: Element, attr: string) {
    return cachedValue(element, 'string:' + attr,
      function () { return makeAnimated(SVGAnimatedString.prototype, 0, 'string',
                                        element, attr, {}); });
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedBoolean'] = function (element: Element, attr: string) {
    return cachedValue(element, 'boolean:' + attr,
      function () { return makeAnimated(SVGAnimatedBoolean.prototype, 0, 'boolean',
                                        element, attr, {}); });
  };

