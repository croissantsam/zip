  // ----- Reflected rectangle (viewBox) -----------------------------------

  interface ReflectedRectState {
    element: Element;
    attr: string;
    x: number;
    y: number;
    width: number;
    height: number;
    lastRaw: string | undefined;
    animated: boolean;
    [key: string]: unknown;
  }
  var RECT_REF_STATE = new WeakMap<object, ReflectedRectState>();
  function parseViewBox(text: unknown) {
    var result = {x: 0, y: 0, width: 0, height: 0};
    if (text === null) return result;
    var parts = String(text).replace(TRIM, '').split(/[\s,]+/);
    if (parts.length !== 4) return result;
    var values: number[] = [];
    for (var index = 0; index < 4; index++) {
      var parsed = parseNumber(parts[index]!);
      if (parsed === null) return result;
      values.push(parsed);
    }
    if (values[2]! < 0 || values[3]! < 0) return result;
    result.x = values[0]!; result.y = values[1]!;
    result.width = values[2]!; result.height = values[3]!;
    return result;
  }
  function syncReflectedRect(state: ReflectedRectState): ReflectedRectState {
    var raw = state.element.getAttribute(state.attr) as string | undefined;
    if (state.animated === true) {
      var animated = animatedValue(state.element, state.attr);
      if (animated !== null) raw = animated;
    }
    if (raw === state.lastRaw) return state;
    state.lastRaw = raw;
    var values = parseViewBox(raw);
    state.x = values.x; state.y = values.y;
    state.width = values.width; state.height = values.height;
    return state;
  }
  function writeReflectedRect(state: ReflectedRectState): void {
    var text = formatNumber(state.x) + ' ' + formatNumber(state.y) + ' ' +
      formatNumber(state.width) + ' ' + formatNumber(state.height);
    state.lastRaw = text;
    state.element.setAttribute(state.attr, text);
  }
  function makeReflectedRect(element: Element, attr: string, animatedOnly: boolean) {
    var object = Object.create(SVGRect.prototype);
    var state: ReflectedRectState = {element: element, attr: attr, x: 0, y: 0, width: 0, height: 0,
                 lastRaw: undefined, animated: animatedOnly === true};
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
  accessor(SVGAnimatedRect.prototype, 'baseVal',
    function () { return animatedState(this).baseVal; });
  accessor(SVGAnimatedRect.prototype, 'animVal',
    function () { return animatedState(this).animVal; });
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedRect'] = function (element: Element, attr: string) {
    return cachedValue(element, 'rect:' + attr, function () {
      var object = Object.create(SVGAnimatedRect.prototype);
      ANIMATED.set(object, {kind: "rect", element: element, attr: attr,
                            baseVal: makeReflectedRect(element, attr, false),
                            animVal: makeReflectedRect(element, attr, true)} as unknown as AnimatedState);
      return object;
    });
  };

  // ----- preserveAspectRatio ---------------------------------------------

  var SVGPreserveAspectRatio = interfaceNamed('SVGPreserveAspectRatio');
  var PAR_CONSTANTS: Record<string, number> = {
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
  var MEET_CONSTANTS: Record<string, number> = {
    SVG_MEETORSLICE_UNKNOWN: 0, SVG_MEETORSLICE_MEET: 1, SVG_MEETORSLICE_SLICE: 2
  };
  for (var meetConstant in MEET_CONSTANTS) {
    define(SVGPreserveAspectRatio, meetConstant, MEET_CONSTANTS[meetConstant]);
    define(SVGPreserveAspectRatio.prototype, meetConstant, MEET_CONSTANTS[meetConstant]);
  }
  var PAR_ALIGN_KEYWORDS: Record<string, number> = {
    'none': 1, 'xMinYMin': 2, 'xMidYMin': 3, 'xMaxYMin': 4,
    'xMinYMid': 5, 'xMidYMid': 6, 'xMaxYMid': 7,
    'xMinYMax': 8, 'xMidYMax': 9, 'xMaxYMax': 10
  };
  var PAR_ALIGN_NAMES: string[] = ['unknown', 'none', 'xMinYMin', 'xMidYMin', 'xMaxYMin',
    'xMinYMid', 'xMidYMid', 'xMaxYMid', 'xMinYMax', 'xMidYMax', 'xMaxYMax'];
  function parsePreserveAspectRatio(text: unknown): { align: number; meetOrSlice: number } {
    var result = {align: 6, meetOrSlice: 1};
    if (text === null) return result;
    var parts = String(text).replace(TRIM, '').split(/\s+/);
    if (parts.length === 0 || parts[0] === '') return result;
    if (PAR_ALIGN_KEYWORDS[parts[0]!] !== undefined) result.align = PAR_ALIGN_KEYWORDS[parts[0]!]!;
    else return result;
    if (parts.length > 1) {
      if (parts[1]! === 'slice') result.meetOrSlice = 2;
      else if (parts[1]! === 'meet') result.meetOrSlice = 1;
    }
    return result;
  }
  interface ParState { element: Element; attr: string; }
  var PAR_STATE = new WeakMap<object, ParState>();
  function parState(object: object): ParState {
    var state = PAR_STATE.get(object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }
  function parRead(object: object): { align: number; meetOrSlice: number } {
    var state = parState(object);
    return parsePreserveAspectRatio(state.element.getAttribute(state.attr));
  }
  function parWrite(object: object, values: { align: number; meetOrSlice: number }): void {
    var state = parState(object);
    var align = values.align;
    var meet = values.meetOrSlice;
    if (align < 1 || align > 10) throw new TypeError('Invalid alignment.');
    if (meet < 1 || meet > 2) throw new TypeError('Invalid meetOrSlice.');
    var text = PAR_ALIGN_NAMES[align] + ' ' + (meet === 2 ? 'slice' : 'meet');
    state.element.setAttribute(state.attr, text);
  }
  function makePreserveAspectRatio(element: Element, attr: string) {
    var object = Object.create(SVGPreserveAspectRatio.prototype);
    PAR_STATE.set(object, {element: element, attr: attr});
    return object;
  }
  accessor(SVGPreserveAspectRatio.prototype, 'align',
    function () { return parRead(this).align; },
    function (value) {
      var current = parRead(this);
      current.align = toUint16(value);
      parWrite(this, current);
    });
  accessor(SVGPreserveAspectRatio.prototype, 'meetOrSlice',
    function () { return parRead(this).meetOrSlice; },
    function (value) {
      var current = parRead(this);
      current.meetOrSlice = toUint16(value);
      parWrite(this, current);
    });
  interface ParAnimatedState { baseVal: unknown; animVal: unknown; }
  var PAR_ANIMATED_STATE = new WeakMap<object, ParAnimatedState>();
  accessor(SVGAnimatedPreserveAspectRatio.prototype, 'baseVal',
    function () { return PAR_ANIMATED_STATE.get(this)!.baseVal; });
  accessor(SVGAnimatedPreserveAspectRatio.prototype, 'animVal',
    function () { return PAR_ANIMATED_STATE.get(this)!.animVal; });
  (globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedPreserveAspectRatio'] = function (element: Element, attr: string) {
    return cachedValue(element, 'par:' + attr, function () {
      var object = Object.create(SVGAnimatedPreserveAspectRatio.prototype);
      PAR_ANIMATED_STATE.set(object, {baseVal: makePreserveAspectRatio(element, attr),
                                      animVal: makePreserveAspectRatio(element, attr)});
      return object;
    });
  };

