(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var HTML_NS = 'http://www.w3.org/1999/xhtml';

  interface SvgConstructor {
    prototype: Record<string, unknown>;
  }

  function isSvg(value: unknown): boolean {
    return (
      value !== null && typeof value === 'object' && (value as Element).namespaceURI === SVG_NS
    );
  }
  function plainGet(element: Element, name: string): string | null {
    if (typeof globalThis.__zipGetAttributeNS === 'function') {
      var byNamespace = globalThis.__zipGetAttributeNS(element, '', name) as
        | string
        | null
        | undefined;
      return byNamespace === undefined ? null : byNamespace;
    }
    if (typeof globalThis.__zipAttributeGet === 'function') {
      var byName = globalThis.__zipAttributeGet(element, name, false) as string | null | undefined;
      return byName === undefined ? null : byName;
    }
    return typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
  }

  // ----- Interface constructors -----------------------------------------

  var PARENTS: Record<string, string> = {
    SVGElement: 'Element',
    SVGGraphicsElement: 'SVGElement',
    SVGGeometryElement: 'SVGGraphicsElement',
    SVGCircleElement: 'SVGGeometryElement',
    SVGEllipseElement: 'SVGGeometryElement',
    SVGLineElement: 'SVGGeometryElement',
    SVGPathElement: 'SVGGeometryElement',
    SVGPolygonElement: 'SVGGeometryElement',
    SVGPolylineElement: 'SVGGeometryElement',
    SVGRectElement: 'SVGGeometryElement',
    SVGTextContentElement: 'SVGGraphicsElement',
    SVGTextPositioningElement: 'SVGTextContentElement',
    SVGTextElement: 'SVGTextPositioningElement',
    SVGTSpanElement: 'SVGTextPositioningElement',
    SVGTextPathElement: 'SVGTextContentElement',
    SVGSVGElement: 'SVGGraphicsElement',
    SVGUseElement: 'SVGGraphicsElement',
    SVGImageElement: 'SVGGraphicsElement',
    SVGForeignObjectElement: 'SVGGraphicsElement',
    SVGAElement: 'SVGGraphicsElement',
    SVGSwitchElement: 'SVGGraphicsElement',
    SVGGElement: 'SVGGraphicsElement',
    SVGViewElement: 'SVGElement',
    SVGSymbolElement: 'SVGGraphicsElement',
    SVGDefsElement: 'SVGGraphicsElement',
    SVGDescElement: 'SVGElement',
    SVGTitleElement: 'SVGElement',
    SVGMetadataElement: 'SVGElement',
    SVGStyleElement: 'SVGElement',
    SVGScriptElement: 'SVGElement',
    SVGMarkerElement: 'SVGElement',
    SVGMaskElement: 'SVGElement',
    SVGPatternElement: 'SVGElement',
    SVGClipPathElement: 'SVGElement',
    SVGFilterElement: 'SVGGraphicsElement',
    SVGGradientElement: 'SVGElement',
    SVGLinearGradientElement: 'SVGGradientElement',
    SVGRadialGradientElement: 'SVGGradientElement',
    SVGStopElement: 'SVGElement',
    SVGComponentTransferFunctionElement: 'SVGElement',
    SVGFEBlendElement: 'SVGElement',
    SVGFEColorMatrixElement: 'SVGElement',
    SVGFEComponentTransferElement: 'SVGElement',
    SVGFECompositeElement: 'SVGElement',
    SVGFEConvolveMatrixElement: 'SVGElement',
    SVGFEDiffuseLightingElement: 'SVGElement',
    SVGFEDisplacementMapElement: 'SVGElement',
    SVGFEDistantLightElement: 'SVGElement',
    SVGFEDropShadowElement: 'SVGElement',
    SVGFEFloodElement: 'SVGElement',
    SVGFEFuncAElement: 'SVGComponentTransferFunctionElement',
    SVGFEFuncBElement: 'SVGComponentTransferFunctionElement',
    SVGFEFuncGElement: 'SVGComponentTransferFunctionElement',
    SVGFEFuncRElement: 'SVGComponentTransferFunctionElement',
    SVGFEGaussianBlurElement: 'SVGElement',
    SVGFEImageElement: 'SVGElement',
    SVGFEMergeElement: 'SVGElement',
    SVGFEMergeNodeElement: 'SVGElement',
    SVGFEMorphologyElement: 'SVGElement',
    SVGFEOffsetElement: 'SVGElement',
    SVGFEPointLightElement: 'SVGElement',
    SVGFESpecularLightingElement: 'SVGElement',
    SVGFESpotLightElement: 'SVGElement',
    SVGFETileElement: 'SVGElement',
    SVGFETurbulenceElement: 'SVGElement',
    SVGAnimationElement: 'SVGElement',
    SVGAnimateElement: 'SVGAnimationElement',
    SVGSetElement: 'SVGAnimationElement',
    SVGAnimateMotionElement: 'SVGAnimationElement',
    SVGAnimateTransformElement: 'SVGAnimationElement',
    SVGMPathElement: 'SVGElement',
  };

  var ELEMENT_MAP: Record<string, string> = {
    svg: 'SVGSVGElement',
    g: 'SVGGElement',
    defs: 'SVGDefsElement',
    desc: 'SVGDescElement',
    title: 'SVGTitleElement',
    metadata: 'SVGMetadataElement',
    symbol: 'SVGSymbolElement',
    use: 'SVGUseElement',
    image: 'SVGImageElement',
    switch: 'SVGSwitchElement',
    view: 'SVGViewElement',
    a: 'SVGAElement',
    foreignObject: 'SVGForeignObjectElement',
    circle: 'SVGCircleElement',
    ellipse: 'SVGEllipseElement',
    line: 'SVGLineElement',
    path: 'SVGPathElement',
    polygon: 'SVGPolygonElement',
    polyline: 'SVGPolylineElement',
    rect: 'SVGRectElement',
    text: 'SVGTextElement',
    tspan: 'SVGTSpanElement',
    textPath: 'SVGTextPathElement',
    marker: 'SVGMarkerElement',
    mask: 'SVGMaskElement',
    pattern: 'SVGPatternElement',
    clipPath: 'SVGClipPathElement',
    filter: 'SVGFilterElement',
    linearGradient: 'SVGLinearGradientElement',
    radialGradient: 'SVGRadialGradientElement',
    stop: 'SVGStopElement',
    style: 'SVGStyleElement',
    script: 'SVGScriptElement',
    feBlend: 'SVGFEBlendElement',
    feColorMatrix: 'SVGFEColorMatrixElement',
    feComponentTransfer: 'SVGFEComponentTransferElement',
    feComposite: 'SVGFECompositeElement',
    feConvolveMatrix: 'SVGFEConvolveMatrixElement',
    feDiffuseLighting: 'SVGFEDiffuseLightingElement',
    feDisplacementMap: 'SVGFEDisplacementMapElement',
    feDistantLight: 'SVGFEDistantLightElement',
    feDropShadow: 'SVGFEDropShadowElement',
    feFlood: 'SVGFEFloodElement',
    feFuncA: 'SVGFEFuncAElement',
    feFuncB: 'SVGFEFuncBElement',
    feFuncG: 'SVGFEFuncGElement',
    feFuncR: 'SVGFEFuncRElement',
    feGaussianBlur: 'SVGFEGaussianBlurElement',
    feImage: 'SVGFEImageElement',
    feMerge: 'SVGFEMergeElement',
    feMergeNode: 'SVGFEMergeNodeElement',
    feMorphology: 'SVGFEMorphologyElement',
    feOffset: 'SVGFEOffsetElement',
    fePointLight: 'SVGFEPointLightElement',
    feSpecularLighting: 'SVGFESpecularLightingElement',
    feSpotLight: 'SVGFESpotLightElement',
    feTile: 'SVGFETileElement',
    feTurbulence: 'SVGFETurbulenceElement',
    animate: 'SVGAnimateElement',
    set: 'SVGSetElement',
    animateMotion: 'SVGAnimateMotionElement',
    animateTransform: 'SVGAnimateTransformElement',
    mpath: 'SVGMPathElement',
  };

  var CONSTRUCTORS: Record<string, SvgConstructor> = Object.create(null) as Record<
    string,
    SvgConstructor
  >;
  var NAMES = Object.keys(PARENTS);

  function makeConstructor(name: string, parent: string | undefined) {
    var constructor = function (this: unknown) {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', { value: name, configurable: true });
    Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
    var parentIsInterface = parent && parent !== 'Element';
    var parentPrototype = parentIsInterface ? CONSTRUCTORS[parent!]!.prototype : Element.prototype;
    constructor.prototype = Object.create(parentPrototype);
    Object.defineProperty(constructor, 'prototype', {
      value: constructor.prototype,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.setPrototypeOf(constructor, parentIsInterface ? CONSTRUCTORS[parent!]! : Element);
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name,
      configurable: true,
    });
    Object.defineProperty(constructor, Symbol.hasInstance, {
      value: function (value: unknown) {
        if (value === null || typeof value !== 'object' || !isSvg(value)) return false;
        var current: string | null = interfaceOf((value as Element).localName);
        while (current !== null) {
          if (current === name) return true;
          current = PARENTS[current] || null;
        }
        return false;
      },
      configurable: true,
    });
    return constructor;
  }

  // The order of NAMES guarantees that a parent exists before its child; the
  // table lists each child directly after its parent chain.
  function buildConstructors() {
    var pending = NAMES.slice();
    while (pending.length > 0) {
      var remaining: string[] = [];
      for (var index = 0; index < pending.length; index++) {
        var name = pending[index]!;
        var parent = PARENTS[name];
        if (parent !== 'Element' && CONSTRUCTORS[parent!] === undefined) {
          remaining.push(name);
          continue;
        }
        var constructor = makeConstructor(name, parent);
        CONSTRUCTORS[name] = constructor;
        Object.defineProperty(globalThis, name, {
          value: constructor,
          writable: true,
          enumerable: false,
          configurable: true,
        });
      }
      if (remaining.length === pending.length) break;
      pending = remaining;
    }
  }
  buildConstructors();

  // ----- Enumeration constants -------------------------------------------

  function makeConstantsHolder(name: string, constants: Record<string, unknown>) {
    var constructor = function (this: unknown) {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', { value: name, configurable: true });
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name,
      configurable: true,
    });
    Object.defineProperty(constructor, 'prototype', {
      writable: false,
      enumerable: false,
      configurable: false,
    });
    defineConstants(constructor, constants);
    return constructor;
  }
  function defineConstants(constructor: SvgConstructor, constants: Record<string, unknown>) {
    for (var key in constants) {
      var descriptor = { value: constants[key], enumerable: true, configurable: false };
      Object.defineProperty(constructor, key, descriptor);
      Object.defineProperty(constructor.prototype, key, descriptor);
    }
  }

  defineConstants(CONSTRUCTORS['SVGComponentTransferFunctionElement']!, {
    SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN: 0,
    SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY: 1,
    SVG_FECOMPONENTTRANSFER_TYPE_TABLE: 2,
    SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE: 3,
    SVG_FECOMPONENTTRANSFER_TYPE_LINEAR: 4,
    SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5,
  });
  defineConstants(CONSTRUCTORS['SVGFEBlendElement']!, {
    SVG_FEBLEND_MODE_UNKNOWN: 0,
    SVG_FEBLEND_MODE_NORMAL: 1,
    SVG_FEBLEND_MODE_MULTIPLY: 2,
    SVG_FEBLEND_MODE_SCREEN: 3,
    SVG_FEBLEND_MODE_DARKEN: 4,
    SVG_FEBLEND_MODE_LIGHTEN: 5,
    SVG_FEBLEND_MODE_OVERLAY: 6,
    SVG_FEBLEND_MODE_COLOR_DODGE: 7,
    SVG_FEBLEND_MODE_COLOR_BURN: 8,
    SVG_FEBLEND_MODE_HARD_LIGHT: 9,
    SVG_FEBLEND_MODE_SOFT_LIGHT: 10,
    SVG_FEBLEND_MODE_DIFFERENCE: 11,
    SVG_FEBLEND_MODE_EXCLUSION: 12,
    SVG_FEBLEND_MODE_HUE: 13,
    SVG_FEBLEND_MODE_SATURATION: 14,
    SVG_FEBLEND_MODE_COLOR: 15,
    SVG_FEBLEND_MODE_LUMINOSITY: 16,
  });
  defineConstants(CONSTRUCTORS['SVGFEColorMatrixElement']!, {
    SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
    SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
    SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
    SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
    SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4,
  });
  defineConstants(CONSTRUCTORS['SVGFECompositeElement']!, {
    SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
    SVG_FECOMPOSITE_OPERATOR_OVER: 1,
    SVG_FECOMPOSITE_OPERATOR_IN: 2,
    SVG_FECOMPOSITE_OPERATOR_OUT: 3,
    SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
    SVG_FECOMPOSITE_OPERATOR_XOR: 5,
    SVG_FECOMPOSITE_OPERATOR_LIGHTER: 6,
    SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 7,
  });
  defineConstants(CONSTRUCTORS['SVGFEConvolveMatrixElement']!, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3,
  });
  defineConstants(CONSTRUCTORS['SVGFEGaussianBlurElement']!, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3,
  });
  defineConstants(CONSTRUCTORS['SVGFEDisplacementMapElement']!, {
    SVG_CHANNEL_UNKNOWN: 0,
    SVG_CHANNEL_R: 1,
    SVG_CHANNEL_G: 2,
    SVG_CHANNEL_B: 3,
    SVG_CHANNEL_A: 4,
  });
  defineConstants(CONSTRUCTORS['SVGFEMorphologyElement']!, {
    SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
    SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
    SVG_MORPHOLOGY_OPERATOR_DILATE: 2,
  });
  defineConstants(CONSTRUCTORS['SVGFETurbulenceElement']!, {
    SVG_TURBULENCE_TYPE_UNKNOWN: 0,
    SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
    SVG_TURBULENCE_TYPE_TURBULENCE: 2,
    SVG_STITCHTYPE_UNKNOWN: 0,
    SVG_STITCHTYPE_STITCH: 1,
    SVG_STITCHTYPE_NOSTITCH: 2,
  });
  defineConstants(CONSTRUCTORS['SVGGradientElement']!, {
    SVG_SPREADMETHOD_UNKNOWN: 0,
    SVG_SPREADMETHOD_PAD: 1,
    SVG_SPREADMETHOD_REFLECT: 2,
    SVG_SPREADMETHOD_REPEAT: 3,
  });
  defineConstants(CONSTRUCTORS['SVGMarkerElement']!, {
    SVG_MARKERUNITS_UNKNOWN: 0,
    SVG_MARKERUNITS_USERSPACEONUSE: 1,
    SVG_MARKERUNITS_STROKEWIDTH: 2,
    SVG_MARKER_ORIENT_UNKNOWN: 0,
    SVG_MARKER_ORIENT_AUTO: 1,
    SVG_MARKER_ORIENT_ANGLE: 2,
    SVG_MARKER_ORIENT_AUTO_START_REVERSE: 3,
  });
  defineConstants(CONSTRUCTORS['SVGTextContentElement']!, {
    LENGTHADJUST_UNKNOWN: 0,
    LENGTHADJUST_SPACING: 1,
    LENGTHADJUST_SPACINGANDGLYPHS: 2,
  });
  defineConstants(CONSTRUCTORS['SVGTextPathElement']!, {
    TEXTPATH_METHODTYPE_UNKNOWN: 0,
    TEXTPATH_METHODTYPE_ALIGN: 1,
    TEXTPATH_METHODTYPE_STRETCH: 2,
    TEXTPATH_SPACINGTYPE_UNKNOWN: 0,
    TEXTPATH_SPACINGTYPE_AUTO: 1,
    TEXTPATH_SPACINGTYPE_EXACT: 2,
    TEXTPATH_SIDETYPE_UNKNOWN: 0,
    TEXTPATH_SIDETYPE_LEFT: 1,
    TEXTPATH_SIDETYPE_RIGHT: 2,
  });
  Object.defineProperty(globalThis, 'SVGUnitTypes', {
    value: makeConstantsHolder('SVGUnitTypes', {
      SVG_UNIT_TYPE_UNKNOWN: 0,
      SVG_UNIT_TYPE_USERSPACEONUSE: 1,
      SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2,
    }),
    writable: true,
    enumerable: false,
    configurable: true,
  });

  function interfaceOf(localName: string): string {
    return ELEMENT_MAP[localName] || 'SVGElement';
  }
  (globalThis as unknown as { __zipSvgClassGet: unknown }).__zipSvgClassGet = function (
    element: Element,
  ) {
    return globalThis.__zipSvgAnimatedString(element, 'class');
  };
  (globalThis as unknown as { __zipSvgClassSet: unknown }).__zipSvgClassSet = function (
    element: Element,
    value: unknown,
  ) {
    (globalThis.__zipSvgAnimatedString(element, 'class') as { baseVal: unknown }).baseVal = value;
  };
  (
    globalThis as unknown as { __zipSvgInterfaceConstructor: unknown }
  ).__zipSvgInterfaceConstructor = function (element: { localName: string }) {
    if (!isSvg(element)) return null;
    return CONSTRUCTORS[interfaceOf(element.localName)] || CONSTRUCTORS['SVGElement'];
  };
  (globalThis as unknown as { __zipSvgInterfaceName: unknown }).__zipSvgInterfaceName =
    function (element: { localName: string }) {
      if (!isSvg(element)) return 'Element';
      return interfaceOf(element.localName);
    };

  // ----- Element property reflection ------------------------------------

  interface PropertySpec {
    kind: string;
    attr?: string | undefined;
    defaultValue?: unknown;
    index?: number | undefined;
    integer?: boolean | undefined;
    defaultX?: unknown;
    defaultY?: unknown;
    initial?: unknown;
    values?: unknown;
    orient?: boolean | undefined;
  }
  type PropertyTable = Record<string, PropertySpec>;
  interface PairEntry {
    attr: string;
    x: string;
    y: string;
    integer?: boolean | undefined;
    defaultX?: unknown;
    defaultY?: unknown;
  }

  var ELEMENT_PROPS: Record<string, PropertyTable> = Object.create(null) as Record<
    string,
    PropertyTable
  >;
  function props(localName: string): PropertyTable {
    var table = ELEMENT_PROPS[localName];
    if (table === undefined) {
      table = Object.create(null) as PropertyTable;
      ELEMENT_PROPS[localName] = table;
    }
    return table;
  }
  function addProps(localNames: string[], entries: Record<string, PropertySpec>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in entries) table[name] = entries[name]!;
    });
  }
  function addLengths(localNames: string[], values: Record<string, unknown>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in values) {
        table[name] = { kind: 'length', attr: name, defaultValue: values[name] };
      }
    });
  }
  function addNumbers(localNames: string[], values: Record<string, unknown>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in values) {
        table[name] = { kind: 'number', attr: name, defaultValue: values[name] };
      }
    });
  }
  function addInteger(localNames: string[], values: Record<string, unknown>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in values) {
        table[name] = { kind: 'integer', attr: name, defaultValue: values[name] };
      }
    });
  }
  function addAngles(
    localNames: string[],
    values: Record<string, { attr: string; defaultValue?: unknown }>,
  ) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in values) {
        var entry = values[name]!;
        table[name] = { kind: 'angle', attr: entry.attr, defaultValue: entry.defaultValue || '0' };
      }
    });
  }
  function addStrings(localNames: string[], values: Record<string, unknown>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in values) {
        var attr = typeof values[name] === 'string' ? (values[name] as string) : name;
        table[name] = { kind: 'string', attr: attr };
      }
    });
  }
  function addEnums(localNames: string[], entries: Record<string, PropertySpec>) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      for (var name in entries) table[name] = entries[name]!;
    });
  }
  function addPairs(localNames: string[], entries: PairEntry[]) {
    localNames.forEach(function (localName: string) {
      var table = props(localName);
      entries.forEach(function (entry: PairEntry) {
        var kind = entry.integer ? 'pairInteger' : 'pair';
        var integer = entry.integer === true;
        table[entry.x] = {
          kind: kind,
          attr: entry.attr,
          index: 0,
          integer: integer,
          defaultX: entry.defaultX,
          defaultY: entry.defaultY,
        };
        table[entry.y] = {
          kind: kind,
          attr: entry.attr,
          index: 1,
          integer: integer,
          defaultX: entry.defaultX,
          defaultY: entry.defaultY,
        };
      });
    });
  }

  addLengths(['circle'], { cx: '0', cy: '0', r: '0' });
  addLengths(['ellipse'], { cx: '0', cy: '0', rx: '0', ry: '0' });
  addLengths(['line'], { x1: '0', y1: '0', x2: '0', y2: '0' });
  addLengths(['rect'], { x: '0', y: '0', width: '0', height: '0', rx: '0', ry: '0' });
  addLengths(['svg', 'symbol'], { x: '0', y: '0', width: '100%', height: '100%' });
  addLengths(['use', 'image', 'foreignObject'], { x: '0', y: '0', width: '0', height: '0' });
  addLengths(['marker'], { refX: '0', refY: '0', markerWidth: '3', markerHeight: '3' });
  addLengths(['mask'], { x: '-10%', y: '-10%', width: '120%', height: '120%' });
  addLengths(['pattern'], { x: '0', y: '0', width: '0', height: '0' });
  addLengths(['filter'], { x: '-10%', y: '-10%', width: '120%', height: '120%' });
  addLengths(['linearGradient'], { x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  addLengths(['radialGradient'], {
    cx: '50%',
    cy: '50%',
    r: '50%',
    fx: '50%',
    fy: '50%',
    fr: '0%',
  });
  var UNIT_VALUES: Record<number, string> = { 1: 'userSpaceOnUse', 2: 'objectBoundingBox' };
  addEnums(['clipPath'], {
    clipPathUnits: { kind: 'enum', attr: 'clipPathUnits', initial: 1, values: UNIT_VALUES },
  });
  addEnums(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'], {
    type: {
      kind: 'enum',
      attr: 'type',
      initial: 1,
      values: { 1: 'identity', 2: 'table', 3: 'discrete', 4: 'linear', 5: 'gamma' },
    },
  });
  addEnums(['feBlend'], {
    mode: {
      kind: 'enum',
      attr: 'mode',
      initial: 1,
      values: {
        1: 'normal',
        2: 'multiply',
        3: 'screen',
        4: 'darken',
        5: 'lighten',
        6: 'overlay',
        7: 'color-dodge',
        8: 'color-burn',
        9: 'hard-light',
        10: 'soft-light',
        11: 'difference',
        12: 'exclusion',
        13: 'hue',
        14: 'saturation',
        15: 'color',
        16: 'luminosity',
      },
    },
  });
  addEnums(['feColorMatrix'], {
    type: {
      kind: 'enum',
      attr: 'type',
      initial: 1,
      values: { 1: 'matrix', 2: 'saturate', 3: 'hueRotate', 4: 'luminanceToAlpha' },
    },
  });
  addEnums(['feComposite'], {
    operator: {
      kind: 'enum',
      attr: 'operator',
      initial: 1,
      values: { 1: 'over', 2: 'in', 3: 'out', 4: 'atop', 5: 'xor', 6: 'lighter', 7: 'arithmetic' },
    },
  });
  addEnums(['feConvolveMatrix'], {
    edgeMode: {
      kind: 'enum',
      attr: 'edgeMode',
      initial: 1,
      values: { 1: 'duplicate', 2: 'wrap', 3: 'none' },
    },
  });
  addEnums(['feGaussianBlur'], {
    edgeMode: {
      kind: 'enum',
      attr: 'edgeMode',
      initial: 3,
      values: { 1: 'duplicate', 2: 'wrap', 3: 'none' },
    },
  });
  addEnums(['feDisplacementMap'], {
    xChannelSelector: {
      kind: 'enum',
      attr: 'xChannelSelector',
      initial: 4,
      values: { 1: 'R', 2: 'G', 3: 'B', 4: 'A' },
    },
    yChannelSelector: {
      kind: 'enum',
      attr: 'yChannelSelector',
      initial: 4,
      values: { 1: 'R', 2: 'G', 3: 'B', 4: 'A' },
    },
  });
  addEnums(['feMorphology'], {
    operator: { kind: 'enum', attr: 'operator', initial: 1, values: { 1: 'erode', 2: 'dilate' } },
  });
  addEnums(['feTurbulence'], {
    type: {
      kind: 'enum',
      attr: 'type',
      initial: 2,
      values: { 1: 'fractalNoise', 2: 'turbulence' },
    },
    stitchTiles: {
      kind: 'enum',
      attr: 'stitchTiles',
      initial: 2,
      values: { 1: 'stitch', 2: 'noStitch' },
    },
  });
  addEnums(['filter'], {
    filterUnits: { kind: 'enum', attr: 'filterUnits', initial: 2, values: UNIT_VALUES },
    primitiveUnits: { kind: 'enum', attr: 'primitiveUnits', initial: 1, values: UNIT_VALUES },
  });
  addEnums(['linearGradient', 'radialGradient'], {
    gradientUnits: { kind: 'enum', attr: 'gradientUnits', initial: 2, values: UNIT_VALUES },
    spreadMethod: {
      kind: 'enum',
      attr: 'spreadMethod',
      initial: 1,
      values: { 1: 'pad', 2: 'reflect', 3: 'repeat' },
    },
  });
  addEnums(['marker'], {
    markerUnits: {
      kind: 'enum',
      attr: 'markerUnits',
      initial: 2,
      values: { 1: 'userSpaceOnUse', 2: 'strokeWidth' },
    },
    orientType: { kind: 'enum', attr: 'orient', initial: 2, orient: true, values: {} },
  });
  addEnums(['mask'], {
    maskUnits: { kind: 'enum', attr: 'maskUnits', initial: 2, values: UNIT_VALUES },
    maskContentUnits: { kind: 'enum', attr: 'maskContentUnits', initial: 1, values: UNIT_VALUES },
  });
  addEnums(['pattern'], {
    patternUnits: { kind: 'enum', attr: 'patternUnits', initial: 2, values: UNIT_VALUES },
    patternContentUnits: {
      kind: 'enum',
      attr: 'patternContentUnits',
      initial: 1,
      values: UNIT_VALUES,
    },
  });
  addEnums(['text', 'tspan', 'textPath'], {
    lengthAdjust: {
      kind: 'enum',
      attr: 'lengthAdjust',
      initial: 1,
      values: { 1: 'spacing', 2: 'spacingAndGlyphs' },
    },
  });
  addEnums(['textPath'], {
    method: { kind: 'enum', attr: 'method', initial: 1, values: { 1: 'align', 2: 'stretch' } },
    spacing: { kind: 'enum', attr: 'spacing', initial: 2, values: { 1: 'auto', 2: 'exact' } },
    side: { kind: 'enum', attr: 'side', initial: 1, values: { 1: 'left', 2: 'right' } },
  });

  addLengths(['text', 'tspan', 'textPath'], { textLength: '0' });
  addLengths(['textPath'], { startOffset: '0' });
  var PRIMITIVES = [
    'feBlend',
    'feColorMatrix',
    'feComponentTransfer',
    'feComposite',
    'feConvolveMatrix',
    'feDiffuseLighting',
    'feDisplacementMap',
    'feDropShadow',
    'feFlood',
    'feGaussianBlur',
    'feImage',
    'feMerge',
    'feMorphology',
    'feOffset',
    'feSpecularLighting',
    'feTile',
    'feTurbulence',
  ];
  addLengths(PRIMITIVES, { x: '0%', y: '0%', width: '100%', height: '100%' });
  addStrings(PRIMITIVES.concat(['feConvolveMatrix']), { result: 'result' });

  var GEOMETRY = ['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'];
  addNumbers(GEOMETRY, { pathLength: 0 });
  addNumbers(['stop'], { offset: 0 });
  addNumbers(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'], {
    slope: 1,
    intercept: 0,
    amplitude: 1,
    exponent: 1,
    offset: 0,
  });
  addNumbers(['feComposite'], { k1: 0, k2: 0, k3: 0, k4: 0 });
  addNumbers(['feConvolveMatrix'], { divisor: 1, bias: 0 });
  props('feConvolveMatrix')['kernelMatrix'] = { kind: 'numberList', attr: 'kernelMatrix' };
  addInteger(['feConvolveMatrix'], { targetX: 0, targetY: 0 });
  addInteger(['feTurbulence'], { numOctaves: 1 });
  addNumbers(['feDiffuseLighting'], { surfaceScale: 1, diffuseConstant: 1 });
  addNumbers(['feDisplacementMap'], { scale: 0 });
  addNumbers(['feDistantLight'], { azimuth: 0, elevation: 0 });
  addNumbers(['feDropShadow'], { dx: 2, dy: 2 });
  addNumbers(['fePointLight'], { x: 0, y: 0, z: 0 });
  addNumbers(['feSpotLight'], {
    x: 0,
    y: 0,
    z: 0,
    pointsAtX: 0,
    pointsAtY: 0,
    pointsAtZ: 0,
    specularExponent: 1,
    limitingConeAngle: 0,
  });
  addNumbers(['feSpecularLighting'], { surfaceScale: 1, specularConstant: 1, specularExponent: 1 });
  addNumbers(['feTurbulence'], { seed: 0 });
  addNumbers(['feOffset'], { dx: 0, dy: 0 });
  addAngles(['marker'], { orientAngle: { attr: 'orient', defaultValue: '0' } });
  ['svg', 'symbol', 'marker', 'pattern', 'view', 'image', 'feImage'].forEach(function (localName) {
    props(localName)['viewBox'] = { kind: 'rect', attr: 'viewBox' };
    props(localName)['preserveAspectRatio'] = {
      kind: 'preserveAspectRatio',
      attr: 'preserveAspectRatio',
    };
  });
  addPairs(
    ['feGaussianBlur'],
    [{ attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY', defaultX: 0, defaultY: 0 }],
  );
  addPairs(
    ['feDropShadow'],
    [{ attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY', defaultX: 2, defaultY: 2 }],
  );
  addPairs(
    ['feMorphology'],
    [{ attr: 'radius', x: 'radiusX', y: 'radiusY', defaultX: 0, defaultY: 0 }],
  );
  addPairs(
    ['feTurbulence'],
    [{ attr: 'baseFrequency', x: 'baseFrequencyX', y: 'baseFrequencyY', defaultX: 0, defaultY: 0 }],
  );
  addPairs(
    ['feConvolveMatrix'],
    [{ attr: 'order', x: 'orderX', y: 'orderY', defaultX: 3, defaultY: 3, integer: true }],
  );
  addPairs(
    ['feConvolveMatrix', 'feDiffuseLighting', 'feSpecularLighting'],
    [
      {
        attr: 'kernelUnitLength',
        x: 'kernelUnitLengthX',
        y: 'kernelUnitLengthY',
        defaultX: 0,
        defaultY: 0,
      },
    ],
  );

  props('a')['target'] = { kind: 'string', attr: 'target' };
  props('a')['hreflang'] = { kind: 'plain', attr: 'hreflang' };
  props('a')['type'] = { kind: 'plain', attr: 'type' };
  props('a')['rel'] = { kind: 'plain', attr: 'rel' };
  props('a')['ping'] = { kind: 'plain', attr: 'ping' };
  props('a')['download'] = { kind: 'plain', attr: 'download' };
  props('a')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
  props('marker')['orient'] = { kind: 'plain', attr: 'orient' };
  addStrings(['a', 'script'], { href: 'href' });
  props('script')['type'] = { kind: 'plain', attr: 'type' };
  props('script')['async'] = { kind: 'reflectedBoolean', attr: 'async' };
  props('script')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
  props('script')['crossOrigin'] = { kind: 'crossOrigin', attr: 'crossorigin' };
  props('style')['media'] = { kind: 'plain', attr: 'media' };
  props('style')['title'] = { kind: 'plain', attr: 'title' };
  props('style')['type'] = { kind: 'plain', attr: 'type' };
  props('style')['disabled'] = { kind: 'reflectedBoolean', attr: 'disabled' };
  props('image')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
  props('image')['fetchPriority'] = { kind: 'fetchPriority', attr: 'fetchpriority' };
  props('image')['crossOrigin'] = { kind: 'crossOrigin', attr: 'crossorigin' };
  addStrings(
    [
      'image',
      'use',
      'feImage',
      'linearGradient',
      'radialGradient',
      'pattern',
      'filter',
      'textPath',
      'animate',
      'set',
      'animateMotion',
      'animateTransform',
      'mpath',
    ],
    { href: 'href' },
  );

  ['feConvolveMatrix'].forEach(function (localName) {
    props(localName)['preserveAlpha'] = { kind: 'boolean', attr: 'preserveAlpha' };
  });

  // className is an SVGAnimatedString on every SVG element.
  addStrings(Object.keys(ELEMENT_MAP), { className: 'class' });
  ['text', 'tspan'].forEach(function (localName) {
    var table = props(localName);
    ['x', 'y', 'dx', 'dy'].forEach(function (name) {
      table[name] = { kind: 'lengthList', attr: name };
    });
    table['rotate'] = { kind: 'numberList', attr: 'rotate' };
  });
  ['polyline', 'polygon'].forEach(function (localName) {
    props(localName)['points'] = { kind: 'points', attr: 'points' };
    props(localName)['animatedPoints'] = { kind: 'animatedPoints', attr: 'points' };
  });
  Object.keys(ELEMENT_MAP).forEach(function (localName) {
    var table = props(localName);
    if (table['transform'] === undefined) {
      table['transform'] = { kind: 'transformList', attr: 'transform' };
    }
    if (table['requiredExtensions'] === undefined) {
      table['requiredExtensions'] = { kind: 'stringList', attr: 'requiredExtensions' };
    }
    if (table['systemLanguage'] === undefined) {
      table['systemLanguage'] = { kind: 'stringList', attr: 'systemLanguage' };
    }
  });
  props('linearGradient')['gradientTransform'] = {
    kind: 'transformList',
    attr: 'gradientTransform',
  };
  props('radialGradient')['gradientTransform'] = {
    kind: 'transformList',
    attr: 'gradientTransform',
  };
  props('pattern')['patternTransform'] = { kind: 'transformList', attr: 'patternTransform' };

  function findProperty(element: Element, name: string): PropertySpec | undefined {
    var table = ELEMENT_PROPS[element.localName];
    if (table === undefined) return undefined;
    return table[name];
  }

  function parseNumber(text: string) {
    return globalThis.__zipSvgParseNumber(text) as number | null;
  }
  function parseInteger(text: string) {
    return globalThis.__zipSvgParseInteger(text) as number | null;
  }
  function parsePair(raw: unknown, spec: PropertySpec, animatedOnly: boolean) {
    var defaults: unknown[] = [spec.defaultX, spec.defaultY];
    if (raw === null) return defaults;
    var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    if (text === '') return defaults;
    var parts = text.split(/[\s,]+/);
    if (parts.length > 2) return defaults;
    var strictInteger = spec.integer && !animatedOnly;
    var first: number | null = strictInteger ? parseInteger(parts[0]!) : parseNumber(parts[0]!);
    if (first === null) return defaults;
    if (spec.integer && animatedOnly) first = Math.round(first);
    if (parts.length === 1) return [first, first];
    var second: number | null = strictInteger ? parseInteger(parts[1]!) : parseNumber(parts[1]!);
    if (second === null) return defaults;
    if (spec.integer && animatedOnly) second = Math.round(second);
    return [first, second];
  }

  var READONLY_ATTRIBUTES: Record<string, boolean> = {
    animatedPoints: true,
    className: true,
    currentTranslate: true,
    cx: true,
    cy: true,
    dx: true,
    dy: true,
    fr: true,
    fx: true,
    fy: true,
    gradientTransform: true,
    gradientUnits: true,
    height: true,
    href: true,
    lengthAdjust: true,
    markerHeight: true,
    markerUnits: true,
    markerWidth: true,
    method: true,
    offset: true,
    orientAngle: true,
    orientType: true,
    ownerSVGElement: true,
    pathLength: true,
    patternContentUnits: true,
    patternTransform: true,
    patternUnits: true,
    points: true,
    preserveAspectRatio: true,
    r: true,
    refX: true,
    refY: true,
    relList: true,
    requiredExtensions: true,
    rotate: true,
    rx: true,
    ry: true,
    side: true,
    spacing: true,
    spreadMethod: true,
    startOffset: true,
    systemLanguage: true,
    target: true,
    textLength: true,
    transform: true,
    viewBox: true,
    viewportElement: true,
    width: true,
    x: true,
    x1: true,
    x2: true,
    y: true,
    y1: true,
    y2: true,
  };
  var PREVIOUS: Record<string, PropertyDescriptor | null> = Object.create(null) as Record<
    string,
    PropertyDescriptor | null
  >;
  function namedFunction(
    name: string,
    length: number,
    body: { apply(thisArg: unknown, args: ArrayLike<unknown>): unknown },
  ) {
    var wrapper = function (this: unknown) {
      return body.apply(this, arguments);
    };
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    return wrapper;
  }
  var PROPERTY_OWNERS: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  Object.keys(ELEMENT_PROPS).forEach(function (localName: string) {
    Object.keys(ELEMENT_PROPS[localName]!).forEach(function (name: string) {
      var owners = PROPERTY_OWNERS[name];
      if (owners === undefined) {
        owners = [];
        PROPERTY_OWNERS[name] = owners;
      }
      var iface: string | undefined = interfaceOf(localName);
      while (iface && iface !== 'Element') {
        if (owners.indexOf(iface) < 0) owners.push(iface);
        iface = PARENTS[iface];
      }
    });
  });
  if (PROPERTY_OWNERS['pathLength'] !== undefined) {
    PROPERTY_OWNERS['pathLength'] = ['SVGGeometryElement'];
  }
  function installAccessor(name: string) {
    if (PREVIOUS[name] !== undefined) return;
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    PREVIOUS[name] = previous || null;
    var descriptor: PropertyDescriptor = { configurable: true, enumerable: true };
    descriptor.get = function (this: Element) {
      if (isSvg(this)) {
        var spec = findProperty(this, name);
        if (spec !== undefined) {
          if (spec.kind === 'length') {
            return globalThis.__zipSvgAnimatedLength(this, spec.attr!, spec.defaultValue);
          }
          if (spec.kind === 'angle') {
            return globalThis.__zipSvgAnimatedAngle(this, spec.attr!, spec.defaultValue);
          }
          if (spec.kind === 'rect') {
            return globalThis.__zipSvgAnimatedRect(this, spec.attr!);
          }
          if (spec.kind === 'preserveAspectRatio') {
            return globalThis.__zipSvgAnimatedPreserveAspectRatio(this, spec.attr!);
          }
          if (spec.kind === 'number') {
            return globalThis.__zipSvgAnimatedNumber(this, spec.attr!, spec.defaultValue);
          }
          if (spec.kind === 'integer') {
            return globalThis.__zipSvgAnimatedInteger(this, spec.attr!, spec.defaultValue);
          }
          if (spec.kind === 'string') {
            return globalThis.__zipSvgAnimatedString(this, spec.attr!);
          }
          if (spec.kind === 'boolean') {
            return globalThis.__zipSvgAnimatedBoolean(this, spec.attr!);
          }
          if (spec.kind === 'reflectedBoolean') {
            return this.hasAttribute(spec.attr!);
          }
          if (spec.kind === 'lengthList') {
            return globalThis.__zipSvgAnimatedLengthList(this, spec.attr!);
          }
          if (spec.kind === 'numberList') {
            return globalThis.__zipSvgAnimatedNumberList(this, spec.attr!);
          }
          if (spec.kind === 'transformList') {
            return globalThis.__zipSvgAnimatedTransformList(this, spec.attr!);
          }
          if (spec.kind === 'points') {
            var points = globalThis.__zipSvgPointList(this, spec.attr!);
            globalThis.__zipSvgSyncList(points);
            return points;
          }
          if (spec.kind === 'animatedPoints') {
            var animatedPoints = globalThis.__zipSvgAnimatedPointList(this, spec.attr!);
            globalThis.__zipSvgSyncList(animatedPoints);
            return animatedPoints;
          }
          if (spec.kind === 'stringList') {
            var strings = globalThis.__zipSvgStringList(this, spec.attr!);
            globalThis.__zipSvgSyncList(strings);
            return strings;
          }
          if (spec.kind === 'pair' || spec.kind === 'pairInteger') {
            return globalThis.__zipSvgPairNumber(this, spec);
          }
          if (spec.kind === 'enum') {
            return globalThis.__zipSvgAnimatedEnumeration(this, spec.attr!, spec);
          }
          if (spec.kind === 'crossOrigin') {
            var cross = this.getAttribute(spec.attr!);
            if (cross === null || cross === undefined) return null;
            var loweredCross = String(cross).trim().toLowerCase();
            return loweredCross === 'use-credentials' ? 'use-credentials' : 'anonymous';
          }
          if (spec.kind === 'fetchPriority') {
            var priority = this.getAttribute(spec.attr!);
            if (priority === null || priority === undefined) return 'auto';
            var loweredPriority = String(priority).trim().toLowerCase();
            if (
              loweredPriority === 'high' ||
              loweredPriority === 'low' ||
              loweredPriority === 'auto'
            )
              return loweredPriority;
            return 'auto';
          }
          if (spec.kind === 'referrerPolicy') {
            var policy = this.getAttribute(spec.attr!);
            if (policy === null || policy === undefined) return '';
            var lowered = String(policy)
              .replace(/[\t\n\f\r ]+/g, ' ')
              .trim()
              .toLowerCase();
            var known = [
              '',
              'no-referrer',
              'no-referrer-when-downgrade',
              'same-origin',
              'origin',
              'strict-origin',
              'origin-when-cross-origin',
              'strict-origin-when-cross-origin',
              'unsafe-url',
            ];
            return known.indexOf(lowered) === -1 ? '' : lowered;
          }
          if (spec.kind === 'plain') {
            var raw = this.getAttribute(spec.attr!);
            return raw === null ? '' : String(raw);
          }
        }
      }
      if (previous && typeof previous.get === 'function') {
        return previous.get.call(this);
      }
      return undefined;
    };
    descriptor.set = function (this: Element, value: unknown) {
      if (isSvg(this)) {
        var spec = findProperty(this, name);
        if (spec !== undefined) {
          if (
            spec.kind === 'plain' ||
            spec.kind === 'referrerPolicy' ||
            spec.kind === 'fetchPriority'
          ) {
            this.setAttribute(spec.attr!, String(value));
            return;
          }
          if (spec.kind === 'reflectedBoolean') {
            if (value) this.setAttribute(spec.attr!, '');
            else this.removeAttribute(spec.attr!);
            return;
          }
          if (spec.kind === 'crossOrigin') {
            if (value === null || value === undefined) this.removeAttribute(spec.attr!);
            else this.setAttribute(spec.attr!, String(value));
            return;
          }
          if (spec.kind === 'string') {
            (globalThis.__zipSvgAnimatedString(this, spec.attr!) as { baseVal: unknown }).baseVal =
              value;
            return;
          }
          if (spec.kind === 'number') {
            (
              globalThis.__zipSvgAnimatedNumber(this, spec.attr!, spec.defaultValue) as {
                baseVal: unknown;
              }
            ).baseVal = value;
            return;
          }
        }
      }
      if (previous && typeof previous.set === 'function') {
        previous.set.call(this, value);
        return;
      }
      if (!isSvg(this) || findProperty(this, name) === undefined) {
        Object.defineProperty(this, name, {
          value: value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    };
    var rawGet = descriptor.get;
    var rawSet = descriptor.set;
    descriptor.get = namedFunction('get ' + name, 0, function (this: Element) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      return rawGet!.call(this);
    });
    if (READONLY_ATTRIBUTES[name] !== true) {
      descriptor.set = namedFunction('set ' + name, 1, function (this: Element, value: unknown) {
        if (!isSvg(this)) throw new TypeError('Illegal invocation');
        return rawSet!.call(this, value);
      });
    } else {
      delete descriptor.set;
    }
    var owners = PROPERTY_OWNERS[name] || [];
    for (var index = 0; index < owners.length; index++) {
      var constructor = CONSTRUCTORS[owners[index]!];
      if (constructor !== undefined) {
        Object.defineProperty(constructor.prototype, name, descriptor);
      }
    }
  }
  function installNamed(accessors: Record<string, boolean>) {
    for (var name in accessors) installAccessor(name);
  }
  var names: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  Object.keys(ELEMENT_PROPS).forEach(function (localName) {
    Object.keys(ELEMENT_PROPS[localName]!).forEach(function (name) {
      names[name] = true;
    });
  });
  installNamed(names);

  // Members that the SVG2 draft moved to SVGGeometryElement live on its own
  // prototype object, while their implementation stays on Element.prototype.
  var geometryPrototype =
    CONSTRUCTORS['SVGGeometryElement'] && CONSTRUCTORS['SVGGeometryElement'].prototype;
  if (geometryPrototype !== undefined) {
    ['getPointAtLength', 'getTotalLength'].forEach(function (methodName: string) {
      Object.defineProperty(geometryPrototype, methodName, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: function (this: Element) {
          var method = (Element.prototype as unknown as Record<string, unknown>)[methodName];
          return typeof method === 'function'
            ? (method as (...args: unknown[]) => unknown).apply(
                this,
                arguments as unknown as unknown[],
              )
            : undefined;
        },
      });
    });
    var pathLengthDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'pathLength');
    if (pathLengthDescriptor !== undefined) {
      Object.defineProperty(geometryPrototype, 'pathLength', {
        configurable: true,
        enumerable: true,
        get: function (this: Element) {
          return pathLengthDescriptor!.get!.call(this);
        },
        set: function (this: Element, value: unknown) {
          pathLengthDescriptor!.set!.call(this, value);
        },
      });
    }
  }

  // Pair wrapper: reads one slot of a two-number content attribute.

  interface PairState {
    element: Element;
    spec: PropertySpec;
  }
  interface SmilMethods {
    [name: string]: (...args: unknown[]) => unknown;
  }

  var PAIR_STATE = new WeakMap<object, PairState>();
  var SVGAnimatedNumberPrototype: object | null = globalThis.__zipSvgAnimatedNumberPrototype as
    | object
    | null;
  function pairValue(object: object, animatedOnly: boolean): unknown {
    var state = PAIR_STATE.get(object)!;
    var spec = state.spec;
    var raw = state.element.getAttribute(spec.attr!);
    if (animatedOnly && typeof globalThis.__zipSvgAnimatedValue === 'function') {
      try {
        var animated = globalThis.__zipSvgAnimatedValue(state.element, spec.attr);
        if (animated !== null && animated !== undefined) raw = String(animated);
      } catch (error) {}
    }
    var pair = parsePair(raw, spec, animatedOnly);
    return pair[spec.index!];
  }
  (globalThis as unknown as { __zipSvgPairNumber: unknown }).__zipSvgPairNumber = function (
    element: Element,
    spec: PropertySpec,
  ) {
    var key = 'pair:' + spec.attr + ':' + spec.index;
    return pairWrapper(element, key, spec);
  };
  var PAIR_CACHE = new WeakMap<object, Record<string, unknown>>();
  function pairWrapper(element: Element, key: string, spec: PropertySpec): unknown {
    var table = PAIR_CACHE.get(element);
    if (table === undefined) {
      table = Object.create(null) as Record<string, unknown>;
      PAIR_CACHE.set(element, table);
    }
    if (table[key] === undefined) {
      var prototype =
        spec.kind === 'pairInteger'
          ? (globalThis.__zipSvgAnimatedIntegerPrototype as object | null)
          : SVGAnimatedNumberPrototype;
      var object = Object.create(prototype);
      PAIR_STATE.set(object, { element: element, spec: spec });
      table[key] = object;
    }
    return table[key];
  }
  (globalThis as unknown as { __zipSvgPairRead: unknown }).__zipSvgPairRead = function (
    object: object,
    animated: unknown,
  ) {
    var state = PAIR_STATE.get(object);
    if (state === undefined) return undefined;
    return pairValue(object, animated === true);
  };
  (globalThis as unknown as { __zipSvgPairWrite: unknown }).__zipSvgPairWrite = function (
    object: object,
    value: unknown,
  ) {
    var state = PAIR_STATE.get(object);
    if (state === undefined) return false;
    var number = Number(value);
    if (state.spec.kind === 'pairInteger') {
      state.element.setAttribute(state.spec.attr!, String(number | 0));
      return true;
    }
    if (!Number.isFinite(number)) throw new TypeError('Not a finite number.');
    state.element.setAttribute(state.spec.attr!, String(number));
    return true;
  };

  // HyperlinkElementUtils and tabIndex on SVG anchors.
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  function anchorHrefText(element: Element): string | null {
    var own = typeof element.getAttribute === 'function' ? element.getAttribute('href') : null;
    if (own !== null && own !== undefined) return String(own);
    var linked =
      typeof element.getAttributeNS === 'function'
        ? element.getAttributeNS(XLINK_NS, 'href')
        : null;
    if (linked !== null && linked !== undefined) return String(linked);
    return null;
  }
  function anchorWriteHref(element: Element, value: unknown) {
    var hasOwn =
      typeof element.hasAttributeNS === 'function'
        ? element.hasAttributeNS(null, 'href')
        : element.getAttribute('href') !== null;
    var hasXlink =
      typeof element.hasAttributeNS === 'function' && element.hasAttributeNS(XLINK_NS, 'href');
    if (!hasOwn && hasXlink) element.setAttributeNS(XLINK_NS, 'xlink:href', String(value));
    else element.setAttribute('href', String(value));
  }
  function anchorUrl(element: Element): URL | null {
    var href = anchorHrefText(element);
    if (href === null || href === undefined) return null;
    var document_ = element.ownerDocument || globalThis.document;
    var base =
      document_ && document_.baseURI
        ? document_.baseURI
        : globalThis.location
          ? globalThis.location.href
          : 'about:blank';
    try {
      return new globalThis.URL(href, base);
    } catch (error) {
      return null;
    }
  }
  function installAnchorUrlPart(name: string, readWrite: boolean) {
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    var descriptor: PropertyDescriptor = {
      configurable: true,
      enumerable: true,
      get: function (this: Element) {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return readWrite ? '' : '';
          return (url as unknown as Record<string, unknown>)[name];
        }
        return previous && previous.get ? previous.get.call(this) : undefined;
      },
    };
    if (readWrite) {
      descriptor.set = function (this: Element, value: unknown) {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return;
          try {
            (url as unknown as Record<string, unknown>)[name] = String(value);
            anchorWriteHref(this, url.href);
          } catch (error) {}
          return;
        }
        if (previous && previous.set) previous.set.call(this, value);
      };
    }
    Object.defineProperty(Element.prototype, name, descriptor);
  }
  ['origin'].forEach(function (name: string) {
    installAnchorUrlPart(name, false);
  });
  [
    'protocol',
    'username',
    'password',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ].forEach(function (name: string) {
    installAnchorUrlPart(name, true);
  });
  var previousTabIndex = Object.getOwnPropertyDescriptor(Element.prototype, 'tabIndex');
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  function isMathml(value: unknown): value is Element {
    return (
      value !== null && typeof value === 'object' && (value as Element).namespaceURI === MATHML_NS
    );
  }
  function svgDefaultTabIndex(element: Element) {
    if (element.localName === 'a' && anchorHrefText(element) !== null) return 0;
    return -1;
  }
  function mathmlDefaultTabIndex(element: Element) {
    if (element.localName === 'a') return 0;
    return -1;
  }
  function parseTabIndexRaw(raw: unknown): number | null {
    if (raw === null || raw === undefined) return null;
    var text = String(raw).replace(/^[\t\n\f\r ]+/, '');
    var sign = 1;
    if (text.charAt(0) === '-' || text.charAt(0) === '+') {
      if (text.charAt(0) === '-') sign = -1;
      text = text.slice(1);
    }
    var digits = '';
    while (
      digits.length < text.length &&
      text.charCodeAt(digits.length) >= 48 &&
      text.charCodeAt(digits.length) <= 57
    )
      digits += text.charAt(digits.length);
    if (digits === '') return null;
    var value = sign * Number(digits);
    if (!Number.isFinite(value) || value > 2147483647 || value < -2147483648) return null;
    return value;
  }
  Object.defineProperty(Element.prototype, 'tabIndex', {
    configurable: true,
    enumerable: true,
    get: function (this: Element) {
      if (isSvg(this)) {
        var parsed = parseTabIndexRaw(this.getAttribute('tabindex'));
        return parsed === null ? svgDefaultTabIndex(this) : parsed;
      }
      if (isMathml(this)) {
        var mathParsed = parseTabIndexRaw(this.getAttribute('tabindex'));
        return mathParsed === null ? mathmlDefaultTabIndex(this) : mathParsed;
      }
      return previousTabIndex && previousTabIndex.get ? previousTabIndex.get.call(this) : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (isSvg(this) || isMathml(this)) {
        this.setAttribute('tabindex', String(value));
        return;
      }
      if (previousTabIndex && previousTabIndex.set) previousTabIndex.set.call(this, value);
    },
  });

  var NEVER_RENDERED: Record<string, boolean> = {
    defs: true,
    symbol: true,
    clipPath: true,
    mask: true,
    marker: true,
    pattern: true,
    linearGradient: true,
    radialGradient: true,
    filter: true,
    desc: true,
    metadata: true,
    script: true,
    style: true,
    title: true,
  };
  function isNeverRenderedSvg(element: Element) {
    if (!isSvg(element)) return false;
    var name = element.localName;
    if (NEVER_RENDERED[name] === true) return true;
    if (typeof name === 'string' && name.slice(0, 2).toLowerCase() === 'fe') {
      return true;
    }
    var parent: Element | null | undefined = element.parentElement;
    while (parent !== null && parent !== undefined) {
      var parentName = parent.localName;
      if (NEVER_RENDERED[parentName] === true) return true;
      if (typeof parentName === 'string' && parentName.slice(0, 2).toLowerCase() === 'fe')
        return true;
      parent = parent.parentElement;
    }
    return false;
  }
  function svgHasDisplayNone(element: Element) {
    var current: Element | null | undefined = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var style: CSSStyleDeclaration | null = null;
      try {
        if (typeof globalThis.getComputedStyle === 'function') {
          style = globalThis.getComputedStyle(current);
        }
      } catch (error) {}
      if (
        style !== null &&
        typeof style.getPropertyValue === 'function' &&
        String(style.getPropertyValue('display')).trim() === 'none'
      )
        return true;
      var inline = (current as unknown as { getAttribute?: (name: string) => string | null })
        .getAttribute
        ? current.getAttribute('style')
        : null;
      if (inline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inline))) {
        return true;
      }
      current = current.parentElement;
    }
    return false;
  }
  function svgFocusable(element: Element) {
    if (!isSvg(element) || element.isConnected !== true) return false;
    if (isNeverRenderedSvg(element)) return false;
    if (svgHasDisplayNone(element)) return false;
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ && document_.documentElement === element) return true;
    if (parseTabIndexRaw(element.getAttribute('tabindex')) !== null) return true;
    if (element.localName === 'a' && anchorHrefText(element) !== null) return true;
    return false;
  }
  function mathmlFocusable(element: Element) {
    if (!isMathml(element) || element.isConnected !== true) return false;
    if (parseTabIndexRaw(element.getAttribute('tabindex')) !== null) return true;
    if (element.localName === 'a' && plainGet(element, 'href') !== null) return true;
    return false;
  }
  var previousFocus = (Element.prototype as unknown as { focus?: (...args: unknown[]) => unknown })
    .focus;
  if (typeof previousFocus === 'function') {
    Object.defineProperty(Element.prototype, 'focus', {
      configurable: true,
      writable: true,
      value: function (this: Element) {
        if (isSvg(this) && !svgFocusable(this)) return;
        if (isMathml(this) && !mathmlFocusable(this)) return;
        return previousFocus!.apply(this, arguments as unknown as unknown[]);
      },
    });
  }

  // ownerSVGElement
  Object.defineProperty(CONSTRUCTORS['SVGElement']!.prototype, 'ownerSVGElement', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get ownerSVGElement', 0, function (this: Element) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      var node = this.parentNode as Element | null;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI === SVG_NS) {
          if (node.localName === 'foreignObject') return null;
          if (node.localName === 'svg') return node;
        }
        node = node.parentNode as Element | null;
      }
      return null;
    }),
  });

  // viewportElement
  Object.defineProperty(CONSTRUCTORS['SVGElement']!.prototype, 'viewportElement', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get viewportElement', 0, function (this: Element) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      var node = this.parentNode as Element | null;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI !== SVG_NS) return null;
        if (node.localName === 'svg') return node;
        node = node.parentNode as Element | null;
      }
      return null;
    }),
  });

  function isOutermostSvg(element: Element) {
    if (!isSvg(element) || element.localName !== 'svg') return false;
    var node = element.parentNode as Element | null;
    while (node && node.nodeType === 1) {
      if (node.namespaceURI !== SVG_NS) return true;
      if (node.localName === 'svg') return false;
      node = node.parentNode as Element | null;
    }
    return true;
  }

  var SCALE_STATE = new WeakMap();
  Object.defineProperty(CONSTRUCTORS['SVGSVGElement']!.prototype, 'currentScale', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get currentScale', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      if (!isOutermostSvg(this)) return 1;
      var value = SCALE_STATE.get(this);
      return value === undefined ? 1 : value;
    }),
    set: namedFunction('set currentScale', 1, function (this: Element, value: unknown) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      if (!isOutermostSvg(this)) return;
      var number = Number(value);
      if (!Number.isFinite(number) || number === 0) return;
      SCALE_STATE.set(this, number);
    }),
  });

  interface TranslateState {
    x: number;
    y: number;
    outermost: boolean;
  }
  var TRANSLATE_STATE = new WeakMap<Element, object>();
  function translateFor(element: Element): object {
    var existing = TRANSLATE_STATE.get(element);
    if (existing !== undefined) return existing;
    var state: TranslateState = { x: 0, y: 0, outermost: isOutermostSvg(element) };
    var prototype =
      typeof globalThis.SVGPoint === 'function'
        ? globalThis.SVGPoint.prototype
        : typeof globalThis.DOMPoint === 'function'
          ? globalThis.DOMPoint.prototype
          : Object.prototype;
    var point: object = Object.create(prototype);
    function defineAxis(name: 'x' | 'y') {
      Object.defineProperty(point, name, {
        configurable: true,
        enumerable: true,
        get: function () {
          return state[name];
        },
        set: function (value: unknown) {
          if (!state.outermost) {
            throw new globalThis.DOMException(
              'The current translate is read only.',
              'NoModificationAllowedError',
            );
          }
          state[name] = Number(value);
        },
      });
    }
    defineAxis('x');
    defineAxis('y');
    Object.defineProperty(point, 'z', {
      value: 0,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(point, 'w', {
      value: 1,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    TRANSLATE_STATE.set(element, point);
    return point;
  }
  Object.defineProperty(CONSTRUCTORS['SVGSVGElement']!.prototype, 'currentTranslate', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get currentTranslate', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      return translateFor(this);
    }),
  });

  // ----- SVGSVGElement factories and methods ----------------------------

  function installPrototypeMethod(
    prototype: object,
    name: string,
    length: number,
    supported: (element: Element) => boolean,
    method: (this: Element, ...args: unknown[]) => unknown,
  ) {
    var wrapper = namedFunction(name, length, function (this: Element) {
      if (!isSvg(this) || !supported(this)) throw new TypeError('Illegal invocation');
      if (arguments.length < length) {
        throw new TypeError(name + ' needs ' + length + ' arguments.');
      }
      return method.apply(this, arguments as unknown as unknown[]);
    });
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: wrapper,
    });
  }
  function installSvgMethod(
    name: string,
    length: number,
    method: (this: Element, ...args: unknown[]) => unknown,
  ) {
    installPrototypeMethod(
      CONSTRUCTORS['SVGSVGElement']!.prototype,
      name,
      length,
      function (element: Element) {
        return element.localName === 'svg';
      },
      method,
    );
  }
  installSvgMethod('createSVGLength', 0, function () {
    return globalThis.__zipSvgMakeLength();
  });
  installSvgMethod('createSVGNumber', 0, function () {
    return globalThis.__zipSvgMakeNumber();
  });
  installSvgMethod('createSVGAngle', 0, function () {
    return globalThis.__zipSvgMakeAngle();
  });
  installSvgMethod('createSVGRect', 0, function () {
    return globalThis.__zipSvgMakeRect();
  });
  installSvgMethod('createSVGPoint', 0, function () {
    return globalThis.__zipSvgMakePoint();
  });
  installSvgMethod('createSVGMatrix', 0, function () {
    return globalThis.__zipSvgMakeMatrix();
  });
  installSvgMethod('createSVGTransform', 0, function () {
    return globalThis.__zipSvgMakeTransform();
  });
  installSvgMethod('createSVGTransformFromMatrix', 0, function (matrix: unknown) {
    return globalThis.__zipSvgMakeTransform(matrix === undefined ? undefined : matrix);
  });
  installSvgMethod('getElementById', 1, function (elementId: unknown) {
    var wanted = String(elementId);
    function search(node: Element): Element | null {
      var children = node.childNodes;
      if (children === null || children === undefined) return null;
      for (var index = 0; index < children.length; index++) {
        var child = children[index] as Element;
        if (child.nodeType !== 1) continue;
        if (child.getAttribute('id') === wanted) return child;
        var found: Element | null = search(child);
        if (found !== null) return found;
      }
      return null;
    }
    return search(this);
  });
  installSvgMethod('getIntersectionList', 2, function (rect: unknown, referenceElement: unknown) {
    return [];
  });
  installSvgMethod('getEnclosureList', 2, function (rect: unknown, referenceElement: unknown) {
    return [];
  });
  installSvgMethod('checkIntersection', 2, function (element: unknown, rect: unknown) {
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkIntersection requires an Element');
    }
    return false;
  });
  installSvgMethod('checkEnclosure', 2, function (element: unknown, rect: unknown) {
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkEnclosure requires an Element');
    }
    return true;
  });
  installSvgMethod('suspendRedraw', 1, function (maxWaitMilliseconds: unknown) {
    return 1;
  });
  installSvgMethod('unsuspendRedraw', 1, function (suspendHandleID: unknown) {});
  installSvgMethod('unsuspendRedrawAll', 0, function () {});
  installSvgMethod('forceRedraw', 0, function () {});

  function installElementMethod(
    interfaceName: string,
    localNames: string[] | null,
    name: string,
    length: number,
    method: (this: Element, ...args: unknown[]) => unknown,
  ) {
    var constructor = CONSTRUCTORS[interfaceName];
    if (constructor === undefined) return;
    installPrototypeMethod(
      constructor.prototype,
      name,
      length,
      function (element: Element) {
        return localNames === null || localNames.indexOf(element.localName) !== -1;
      },
      method,
    );
  }
  installElementMethod(
    'SVGMarkerElement',
    ['marker'],
    'setOrientToAngle',
    1,
    function (angle: unknown) {
      var raw = globalThis.__zipSvgAngleRead(angle);
      this.setAttribute('orient', globalThis.__zipSvgAngleText(raw) as string);
    },
  );
  installElementMethod('SVGMarkerElement', ['marker'], 'setOrientToAuto', 0, function () {
    this.setAttribute('orient', 'auto');
  });
  var ANIMATION_TIME = new WeakMap<Element, number>();
  function smilMethod(name: string, receiver: unknown, arguments_: ArrayLike<unknown>): unknown {
    var methods = globalThis.__zipSmilMethods as unknown as SmilMethods | undefined;
    if (methods && typeof methods[name] === 'function') {
      return methods[name]!.apply(receiver, arguments_ as unknown as unknown[]);
    }
    return undefined;
  }
  installElementMethod('SVGSVGElement', ['svg'], 'pauseAnimations', 0, function () {
    smilMethod('pauseAnimations', this, arguments);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'unpauseAnimations', 0, function () {
    smilMethod('unpauseAnimations', this, arguments);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'setCurrentTime', 1, function (seconds: unknown) {
    if (globalThis.__zipSmilMethods as unknown) {
      smilMethod('setCurrentTime', this, arguments);
      return;
    }
    ANIMATION_TIME.set(this, Number(seconds) || 0);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'getCurrentTime', 0, function () {
    if (globalThis.__zipSmilMethods as unknown) {
      return smilMethod('getCurrentTime', this, arguments);
    }
    var time = ANIMATION_TIME.get(this);
    return time === undefined ? 0 : time;
  });
  installElementMethod('SVGSVGElement', ['svg'], 'animationsPaused', 0, function () {
    if (globalThis.__zipSmilMethods as unknown) {
      return smilMethod('animationsPaused', this, arguments) === true;
    }
    return false;
  });
  var ANIMATE_ELEMENTS: string[] = ['animate', 'set', 'animateMotion', 'animateTransform'];
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'beginElement', 0, function () {
    smilMethod('beginElement', this, arguments);
  });
  installElementMethod(
    'SVGAnimationElement',
    ANIMATE_ELEMENTS,
    'beginElementAt',
    1,
    function (offset: unknown) {
      smilMethod('beginElementAt', this, arguments);
    },
  );
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'endElement', 0, function () {
    smilMethod('endElement', this, arguments);
  });
  installElementMethod(
    'SVGAnimationElement',
    ANIMATE_ELEMENTS,
    'endElementAt',
    1,
    function (offset: unknown) {
      smilMethod('endElementAt', this, arguments);
    },
  );
  installSvgMethod('deselectAll', 0, function () {
    var view = this.ownerDocument && this.ownerDocument.defaultView;
    var selection = view && typeof view.getSelection === 'function' ? view.getSelection() : null;
    if (!selection && typeof globalThis.getSelection === 'function') {
      selection = globalThis.getSelection();
    }
    if (selection && typeof selection.removeAllRanges === 'function') {
      selection.removeAllRanges();
    }
  });

  // ----- SVGAElement relList and Document.rootElement ------------------

  var A_PROTO = CONSTRUCTORS['SVGAElement']!.prototype;
  Object.defineProperty(A_PROTO, 'relList', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get relList', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
      return globalThis.__zipTokenListFor(this, 'rel');
    }),
    set: namedFunction('set relList', 1, function (this: Element, value: unknown) {
      if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
      var list = globalThis.__zipTokenListFor(this, 'rel');
      (list as { value: unknown }).value = String(value);
    }),
  });
  globalThis.__zipDefineSvgDeferredInterfaces = function () {
    if (
      typeof globalThis.Document === 'function' &&
      globalThis.Document.prototype &&
      !Object.prototype.hasOwnProperty.call(globalThis.Document.prototype, 'rootElement')
    ) {
      Object.defineProperty(globalThis.Document.prototype, 'rootElement', {
        configurable: true,
        enumerable: true,
        get: namedFunction('get rootElement', 0, function (this: Document) {
          if (this === null || typeof this !== 'object' || this.nodeType !== 9) {
            throw new TypeError('Illegal invocation');
          }
          var root = this.documentElement;
          return root && root.localName === 'svg' ? root : null;
        }),
      });
    }

    // ----- SVGAnimationElement attributes and timing methods --------------

    interface AnimationSetup {
      construct?: (this: unknown, first: unknown, second: unknown) => unknown;
      members?: (ctor: object, proto: object) => void;
    }
    var ANIMATION_HANDLERS = new WeakMap<object, Record<string, unknown>>();
    function animationBrand(element: Element) {
      if (!isSvg(element) || ANIMATE_ELEMENTS.indexOf(element.localName) === -1) {
        throw new TypeError('Illegal invocation');
      }
    }
    var ANIMATION_PROTO = CONSTRUCTORS['SVGAnimationElement']!.prototype;
    Object.defineProperty(ANIMATION_PROTO, 'targetElement', {
      configurable: true,
      enumerable: true,
      get: namedFunction('get targetElement', 0, function (this: Element) {
        animationBrand(this);
        if (typeof globalThis.__zipSmilTargetOf === 'function') {
          return globalThis.__zipSmilTargetOf(this);
        }
        var href = this.getAttribute('href') || this.getAttribute('xlink:href');
        if (href === null || href === undefined || String(href).charAt(0) !== '#') return null;
        var id = String(href).slice(1);
        var doc = this.ownerDocument;
        if (doc && typeof doc.getElementById === 'function') return doc.getElementById(id);
        return null;
      }),
    });
    function inheritedAccessor(name: string): PropertyDescriptor | null {
      var proto = Object.getPrototypeOf(ANIMATION_PROTO);
      while (proto !== null && proto !== undefined) {
        var descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (descriptor !== undefined) return descriptor;
        proto = Object.getPrototypeOf(proto);
      }
      return null;
    }
    ['onbegin', 'onend', 'onrepeat'].forEach(function (name: string) {
      Object.defineProperty(ANIMATION_PROTO, name, {
        configurable: true,
        enumerable: true,
        get: namedFunction('get ' + name, 0, function (this: Element) {
          animationBrand(this);
          var descriptor = inheritedAccessor(name);
          if (descriptor && typeof descriptor.get === 'function') {
            return descriptor.get.call(this);
          }
          var handlers = ANIMATION_HANDLERS.get(this);
          var value = handlers === undefined ? undefined : handlers[name];
          return value === undefined ? null : value;
        }),
        set: namedFunction('set ' + name, 1, function (this: Element, value: unknown) {
          animationBrand(this);
          var descriptor = inheritedAccessor(name);
          if (descriptor && typeof descriptor.set === 'function') {
            descriptor.set.call(this, value);
            return;
          }
          var handlers = ANIMATION_HANDLERS.get(this);
          if (handlers === undefined) {
            handlers = Object.create(null) as Record<string, unknown>;
            ANIMATION_HANDLERS.set(this, handlers);
          }
          handlers[name] = typeof value === 'function' ? value : null;
        }),
      });
    });
    installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'getStartTime', 0, function () {
      if (globalThis.__zipSmilMethods as unknown) {
        return smilMethod('getStartTime', this, arguments);
      }
      return 0;
    });
    installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'getCurrentTime', 0, function () {
      var root = (this as unknown as { ownerSVGElement?: Element | null }).ownerSVGElement;
      if (
        root &&
        typeof (root as unknown as { getCurrentTime?: () => unknown }).getCurrentTime === 'function'
      ) {
        return (root as unknown as { getCurrentTime: () => unknown }).getCurrentTime();
      }
      return 0;
    });
    installElementMethod(
      'SVGAnimationElement',
      ANIMATE_ELEMENTS,
      'getSimpleDuration',
      0,
      function () {
        if (globalThis.__zipSmilMethods as unknown) {
          return smilMethod('getSimpleDuration', this, arguments);
        }
        return 0;
      },
    );

    // ----- TimeEvent and ShadowAnimation ----------------------------------

    function defineStubInterface(
      name: string,
      length: number,
      parentName: string | null,
      setup?: AnimationSetup,
    ) {
      var parent = (
        parentName === null ? null : (globalThis as unknown as Record<string, unknown>)[parentName]
      ) as { prototype?: object } | null | undefined;
      var ctor = function (this: unknown, first: unknown, second: unknown) {
        if (!new.target) throw new TypeError('Illegal constructor');
        if (setup && typeof setup.construct === 'function') {
          return setup.construct.call(this, first, second);
        }
        throw new TypeError('Illegal constructor');
      };
      Object.defineProperty(ctor, 'name', { value: name, configurable: true });
      Object.defineProperty(ctor, 'length', { value: length, configurable: true });
      var proto =
        parent && parent.prototype
          ? Object.create(parent.prototype)
          : Object.create(Object.prototype);
      Object.defineProperty(ctor, 'prototype', {
        value: proto,
        writable: false,
        enumerable: false,
        configurable: false,
      });
      Object.defineProperty(proto, 'constructor', {
        value: ctor,
        writable: true,
        enumerable: false,
        configurable: true,
      });
      Object.defineProperty(proto, Symbol.toStringTag, {
        value: name,
        writable: false,
        enumerable: false,
        configurable: true,
      });
      Object.setPrototypeOf(ctor, parent || Function.prototype);
      Object.defineProperty(globalThis, name, {
        value: ctor,
        writable: true,
        enumerable: false,
        configurable: true,
      });
      if (setup && typeof setup.members === 'function') setup.members(ctor, proto);
      return ctor;
    }
    if (
      typeof globalThis.Event === 'function' &&
      !(globalThis as unknown as Record<string, unknown>)['TimeEvent']
    ) {
      defineStubInterface('TimeEvent', 0, 'Event', {
        members: function (ctor: object, proto: object) {
          function stateOf(object: unknown) {
            throw new TypeError('Illegal invocation');
          }
          Object.defineProperty(proto, 'view', {
            configurable: true,
            enumerable: true,
            get: namedFunction('get view', 0, function (this: unknown) {
              return stateOf(this);
            }),
          });
          Object.defineProperty(proto, 'detail', {
            configurable: true,
            enumerable: true,
            get: namedFunction('get detail', 0, function (this: unknown) {
              return stateOf(this);
            }),
          });
          Object.defineProperty(proto, 'initTimeEvent', {
            configurable: true,
            enumerable: true,
            writable: true,
            value: namedFunction('initTimeEvent', 1, function (this: unknown) {
              throw new TypeError('Illegal invocation');
            }),
          });
        },
      });
    }
    var SHADOW_STATE = new WeakMap<object, unknown>();
    if (
      typeof globalThis.Animation === 'function' &&
      !(globalThis as unknown as Record<string, unknown>)['ShadowAnimation']
    ) {
      defineStubInterface('ShadowAnimation', 2, 'Animation', {
        construct: function (this: unknown, source: unknown, newTarget: unknown) {
          if (!source || typeof source !== 'object' || !(source instanceof globalThis.Animation)) {
            throw new TypeError('source must be an Animation');
          }
          if (!newTarget || typeof newTarget !== 'object') {
            throw new TypeError('newTarget must be an Element or CSSPseudoElement');
          }
          SHADOW_STATE.set(this as object, source);
        },
        members: function (ctor: object, proto: object) {
          Object.defineProperty(proto, 'sourceAnimation', {
            configurable: true,
            enumerable: true,
            get: namedFunction('get sourceAnimation', 0, function (this: object) {
              if (!SHADOW_STATE.has(this)) throw new TypeError('Illegal invocation');
              return SHADOW_STATE.get(this);
            }),
          });
        },
      });
    }
  };
  globalThis.__zipDefineSvgDeferredInterfaces();
})();
