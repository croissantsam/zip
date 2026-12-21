  // ----- Angle units -----------------------------------------------------

  interface AngleUnit { factor: number; suffix: string; }
  interface AngleState { unitType: number; valueInSpecifiedUnits: number; element: Element | null; attr: string; defaultText: string; lastRaw: string | null | undefined; guard: unknown; onChange: unknown; animated?: boolean; }
  var ANGLE_UNITS: Record<number, AngleUnit> = {
    1: {factor: 1, suffix: ''},
    2: {factor: 1, suffix: 'deg'},
    3: {factor: 180 / Math.PI, suffix: 'rad'},
    4: {factor: 0.9, suffix: 'grad'},
    5: {factor: 360, suffix: 'turn'}
  };
  var ANGLE_SUFFIX_TO_TYPE: Record<string, number> = {'': 1, 'deg': 2, 'rad': 3, 'grad': 4, 'turn': 5};

  function parseAngle(text: unknown) {
    var parsed = parseNumberWithUnit(text);
    if (parsed === null) return null;
    var type = ANGLE_SUFFIX_TO_TYPE[parsed.unit];
    if (type === undefined) return null;
    return {unitType: type, valueInSpecifiedUnits: parsed.value};
  }
  function angleText(state: AngleState): string {
    var unit = ANGLE_UNITS[state.unitType]!;
    if (unit === undefined) unit = ANGLE_UNITS[1]!;
    return formatNumber(state.valueInSpecifiedUnits) + unit.suffix;
  }

  var SVGAngle = interfaceNamed('SVGAngle');
  var ANGLE_STATE = new WeakMap();

  var ANGLE_CONSTANTS: Record<string, number> = {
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

  function makeAngle(initial?: { element?: Element | null; attr?: string; defaultText?: string; animated?: boolean; unitType?: number; valueInSpecifiedUnits?: number; readOnly?: boolean }) {
    var object = Object.create(SVGAngle.prototype);
    var state: AngleState = {unitType: 1, valueInSpecifiedUnits: 0, element: null, attr: null as unknown as string,
                 defaultText: '0', lastRaw: undefined, guard: null, onChange: null};
    if (initial && initial.element) {
      state.element = initial.element;
      state.attr = initial.attr as string;
      state.defaultText = initial.defaultText === undefined ? '0' : initial.defaultText;
      state.animated = initial.animated === true;
      syncAngle(state);
    } else if (initial) {
      state.unitType = initial.unitType!;
      state.valueInSpecifiedUnits = initial.valueInSpecifiedUnits!;
    }
    ANGLE_STATE.set(object, state);
    return object;
  }
  function angleState(object: object): AngleState {
    var state = ANGLE_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    syncAngle(state);
    return state;
  }
  function syncAngle(state: AngleState): void {
    if (state.element === null || state.element === undefined) return;
    var raw = state.animated === true
      ? (animatedValue(state.element, state.attr as string) ?? state.element.getAttribute(state.attr as string))
      : state.element.getAttribute(state.attr as string);
    if (raw === state.lastRaw) return;
    state.lastRaw = raw;
    var parsed = raw === null ? null : parseAngle(raw as string);
    if (parsed === null) parsed = parseAngle(state.defaultText);
    if (parsed === null) parsed = {unitType: 1, valueInSpecifiedUnits: 0};
    state.unitType = parsed.unitType;
    state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
  }
  function writeAngle(state: AngleState): void {
    if (state.element === null || state.element === undefined) return;
    var text = angleText(state);
    state.lastRaw = text;
    state.element.setAttribute(state.attr as string, text);
  }
  function angleValue(state: AngleState): number {
    var unit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
    return clampFloat(state.valueInSpecifiedUnits * unit.factor);
  }
  function requireAngleUnit(type: number): void {
    if (type < 1 || type > 4) {
      throw new globalThis.DOMException('Unsupported angle unit type.', 'NotSupportedError');
    }
  }

  accessor(SVGAngle.prototype, 'unitType',
    function () {
      var type = angleState(this).unitType;
      return type === 5 ? 0 : type;
    });
  accessor(SVGAngle.prototype, 'value',
    function () { return angleValue(angleState(this)); },
    function (value) {
      var state = angleState(this);
      var number = toFloat(value);
      var unit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
      state.valueInSpecifiedUnits = clampFloat(number / unit.factor);
      writeAngle(state);
    });
  accessor(SVGAngle.prototype, 'valueInSpecifiedUnits',
    function () { return angleState(this).valueInSpecifiedUnits; },
    function (value) {
      var state = angleState(this);
      state.valueInSpecifiedUnits = toFloat(value);
      writeAngle(state);
    });
  accessor(SVGAngle.prototype, 'valueAsString',
    function () { return angleText(angleState(this)); },
    function (value) {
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
    var oldUnit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
    var newUnit = ANGLE_UNITS[type]!;
    state.valueInSpecifiedUnits = clampFloat(
      (state.valueInSpecifiedUnits * oldUnit.factor) / newUnit.factor);
    state.unitType = type;
    writeAngle(state);
  });

  // ----- SVGRect ---------------------------------------------------------

  var SVGRect = interfaceNamed('SVGRect');
  var RECT_STATE = new WeakMap();

  function makeRect(initial?: { x: number; y: number; width: number; height: number }) {
    var object = Object.create(SVGRect.prototype);
    RECT_STATE.set(object, initial || {x: 0, y: 0, width: 0, height: 0});
    return object;
  }
  function rectState(object: object): { x: number; y: number; width: number; height: number; [key: string]: number } {
    var state = RECT_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  ['x', 'y', 'width', 'height'].forEach(function (name) {
    accessor(SVGRect.prototype, name,
      function () { return rectState(this)[name]; },
      function (value) { rectState(this)[name] = toFloat(value); });
  });

  // ----- SVGPoint --------------------------------------------------------

  var SVGPoint = interfaceNamed('SVGPoint');
  var POINT_STATE = new WeakMap();

  function makePoint(x: number | undefined, y: number | undefined) {
    var object = Object.create(SVGPoint.prototype);
    POINT_STATE.set(object, {x: x === undefined ? 0 : x, y: y === undefined ? 0 : y,
                             guard: null, onChange: null});
    return object;
  }
  function pointState(object: object): { x: number; y: number; guard: unknown; onChange: unknown } {
    var state = POINT_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  function changedPoint(state: { onChange: unknown }): void {
    if (typeof state.onChange === 'function') state.onChange();
  }
  accessor(SVGPoint.prototype, 'x',
    function () { return pointState(this).x; },
    function (value) {
      var state = pointState(this);
      var number = toFloat(value);
      if (typeof state.guard === 'function') state.guard();
      state.x = number;
      changedPoint(state);
    });
  accessor(SVGPoint.prototype, 'y',
    function () { return pointState(this).y; },
    function (value) {
      var state = pointState(this);
      var number = toFloat(value);
      if (typeof state.guard === 'function') state.guard();
      state.y = number;
      changedPoint(state);
    });
  (globalThis as unknown as Record<string, unknown>)['__zipSvgPointRead'] = function (object: object) {
    var state = pointState(object);
    return {x: state.x, y: state.y};
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgPointWriteRaw'] = function (object: object, raw: { x: number; y: number }) {
    var state = pointState(object);
    state.x = raw.x;
    state.y = raw.y;
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgPointClone'] = function (object: object) {
    var state = pointState(object);
    return makePoint(state.x, state.y);
  };
  (globalThis as unknown as Record<string, unknown>)['__zipSvgPointBind'] = function (object: object, guard: unknown, onChange: unknown) {
    var state = pointState(object);
    state.guard = guard;
    state.onChange = onChange;
  };
  define(SVGPoint.prototype, "matrixTransform", function (matrix: object) {
    if (arguments.length < 1) throw new TypeError('matrixTransform needs 1 argument.');
    var state = pointState(this);
    var m = matrixState(matrix);
    return makePoint(
      state.x * m.a + state.y * m.c + m.e,
      state.x * m.b + state.y * m.d + m.f);
  });

  // ----- SVGMatrix -------------------------------------------------------

  var SVGMatrix = interfaceNamed('SVGMatrix');
  var MATRIX_STATE = new WeakMap();
  var MATRIX_NAMES: string[] = ['a', 'b', 'c', 'd', 'e', 'f'];
  var MATRIX_ALIASES: Record<string, string> = {a: 'm11', b: 'm12', c: 'm21', d: 'm22', e: 'm41', f: 'm42'};

  function makeMatrix(values?: { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number } | null) {
    var object = Object.create(SVGMatrix.prototype);
    var state = values || {a: 1, b: 0, c: 0, d: 1, e: 0, f: 0};
    MATRIX_STATE.set(object, state);
    return object;
  }
  function matrixState(object: object): { a: number; b: number; c: number; d: number; e: number; f: number; [key: string]: number } {
    var state = MATRIX_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  MATRIX_NAMES.forEach(function (name) {
    accessor(SVGMatrix.prototype, name,
      function () { return matrixState(this)[name]; },
      function (value) { matrixState(this)[name] = toFloat(value); });
    var alias = MATRIX_ALIASES[name]!;
    accessor(SVGMatrix.prototype, alias,
      function () { return matrixState(this)[name]; },
      function (value) { matrixState(this)[name] = toFloat(value); });
  });
  function readMatrixInit(init: unknown) {
    var result: { a: number; b: number; c: number; d: number; e: number; f: number; [key: string]: number } = {a: 1, b: 0, c: 0, d: 1, e: 0, f: 0};
    if (init === undefined || init === null) return result;
    if (typeof init !== 'object') throw new TypeError('Not a DOMMatrix2DInit.');
    var pairs = [['a', 'm11'], ['b', 'm12'], ['c', 'm21'],
                 ['d', 'm22'], ['e', 'm41'], ['f', 'm42']];
    for (var index = 0; index < pairs.length; index++) {
      var simple = pairs[index]![0]!, alias = pairs[index]![1]!;
      var hasSimple = simple in init;
      var hasAlias = alias in init;
      var value;
      if (hasSimple && hasAlias) {
        var left = Number((init as Record<string, unknown>)[simple]);
        var right = Number((init as Record<string, unknown>)[alias]);
        if (!Object.is(left, right) && !(left === 0 && right === 0) &&
            !(Number.isNaN(left) && Number.isNaN(right))) {
          throw new TypeError('The matrix aliases disagree.');
        }
        value = left;
      } else if (hasSimple) {
        value = Number((init as Record<string, unknown>)[simple]);
      } else if (hasAlias) {
        value = Number((init as Record<string, unknown>)[alias]);
      } else {
        continue;
      }
      if (!Number.isFinite(value)) throw new TypeError('Not a finite matrix component.');
      result[simple] = value;
    }
    return result;
  }
  function multiplyMatrices(left: { a: number; b: number; c: number; d: number; e: number; f: number }, right: { a: number; b: number; c: number; d: number; e: number; f: number }) {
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
    left.a = product.a; left.b = product.b; left.c = product.c;
    left.d = product.d; left.e = product.e; left.f = product.f;
    return this;
  });
  define(SVGMatrix.prototype, 'inverse', function () {
    var state = matrixState(this);
    var det = state.a * state.d - state.b * state.c;
    if (det === 0) throw new globalThis.DOMException('The matrix is not invertible.', 'InvalidStateError');
    var result = {
      a: state.d / det, b: -state.b / det,
      c: -state.c / det, d: state.a / det,
      e: (state.c * state.f - state.d * state.e) / det,
      f: (state.b * state.e - state.a * state.f) / det
    };
    state.a = result.a; state.b = result.b; state.c = result.c;
    state.d = result.d; state.e = result.e; state.f = result.f;
    return this;
  });
  define(SVGMatrix.prototype, 'translate', function (x, y) {
    var state = matrixState(this);
    var tx = toFloat(x), ty = toFloat(y);
    state.e += state.a * tx + state.c * ty;
    state.f += state.b * tx + state.d * ty;
    return this;
  });
  define(SVGMatrix.prototype, "scale", function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }, scaleFactor: unknown) {
    return this.scaleNonUniform(scaleFactor, scaleFactor);
  });
  define(SVGMatrix.prototype, 'scaleNonUniform', function (scaleX, scaleY) {
    var state = matrixState(this);
    var sx = toFloat(scaleX), sy = toFloat(scaleY);
    state.a *= sx; state.b *= sx;
    state.c *= sy; state.d *= sy;
    return this;
  });
  define(SVGMatrix.prototype, "rotate", function (this: { rotateFromVector(x: unknown, y: unknown): unknown }, angle: unknown) {
    return this.rotateFromVector(Math.cos(Number(angle) * Math.PI / 180),
                                 Math.sin(Number(angle) * Math.PI / 180));
  });
  define(SVGMatrix.prototype, 'rotateFromVector', function (x, y) {
    var state = matrixState(this);
    var nx = toFloat(x), ny = toFloat(y);
    var length = Math.sqrt(nx * nx + ny * ny);
    if (length === 0) {
      state.a = 1; state.b = 0; state.c = 0; state.d = 1;
      return this;
    }
    var cos = nx / length, sin = ny / length;
    var a = cos, b = sin, c = -sin, d = cos;
    var next = multiplyMatrices(state, {a: a, b: b, c: c, d: d, e: 0, f: 0});
    state.a = next.a; state.b = next.b; state.c = next.c;
    state.d = next.d; state.e = next.e; state.f = next.f;
    return this;
  });
  define(SVGMatrix.prototype, 'flipX', function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }) { return this.scaleNonUniform(-1, 1); });
  define(SVGMatrix.prototype, 'flipY', function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }) { return this.scaleNonUniform(1, -1); });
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

