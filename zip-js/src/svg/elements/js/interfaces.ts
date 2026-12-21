
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var HTML_NS = 'http://www.w3.org/1999/xhtml';

  interface SvgConstructor { prototype: Record<string, unknown> }

  function isSvg(value: unknown): boolean {
    return value !== null && typeof value === 'object' &&
      (value as Element).namespaceURI === SVG_NS;
  }
  function plainGet(element: Element, name: string): string | null {
    if (typeof globalThis.__zipGetAttributeNS === 'function') {
      var byNamespace = globalThis.__zipGetAttributeNS(element, '', name) as string | null | undefined;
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
    SVGMPathElement: 'SVGElement'
  };

  var ELEMENT_MAP: Record<string, string> = {
    svg: 'SVGSVGElement', g: 'SVGGElement', defs: 'SVGDefsElement',
    desc: 'SVGDescElement', title: 'SVGTitleElement',
    metadata: 'SVGMetadataElement', symbol: 'SVGSymbolElement',
    use: 'SVGUseElement', image: 'SVGImageElement', 'switch': 'SVGSwitchElement',
    view: 'SVGViewElement', a: 'SVGAElement', foreignObject: 'SVGForeignObjectElement',
    circle: 'SVGCircleElement', ellipse: 'SVGEllipseElement',
    line: 'SVGLineElement', path: 'SVGPathElement',
    polygon: 'SVGPolygonElement', polyline: 'SVGPolylineElement',
    rect: 'SVGRectElement', text: 'SVGTextElement', tspan: 'SVGTSpanElement',
    textPath: 'SVGTextPathElement', marker: 'SVGMarkerElement',
    mask: 'SVGMaskElement', pattern: 'SVGPatternElement',
    clipPath: 'SVGClipPathElement', filter: 'SVGFilterElement',
    linearGradient: 'SVGLinearGradientElement',
    radialGradient: 'SVGRadialGradientElement', stop: 'SVGStopElement',
    style: 'SVGStyleElement', script: 'SVGScriptElement',
    feBlend: 'SVGFEBlendElement', feColorMatrix: 'SVGFEColorMatrixElement',
    feComponentTransfer: 'SVGFEComponentTransferElement',
    feComposite: 'SVGFECompositeElement',
    feConvolveMatrix: 'SVGFEConvolveMatrixElement',
    feDiffuseLighting: 'SVGFEDiffuseLightingElement',
    feDisplacementMap: 'SVGFEDisplacementMapElement',
    feDistantLight: 'SVGFEDistantLightElement',
    feDropShadow: 'SVGFEDropShadowElement', feFlood: 'SVGFEFloodElement',
    feFuncA: 'SVGFEFuncAElement', feFuncB: 'SVGFEFuncBElement',
    feFuncG: 'SVGFEFuncGElement', feFuncR: 'SVGFEFuncRElement',
    feGaussianBlur: 'SVGFEGaussianBlurElement',
    feImage: 'SVGFEImageElement', feMerge: 'SVGFEMergeElement',
    feMergeNode: 'SVGFEMergeNodeElement', feMorphology: 'SVGFEMorphologyElement',
    feOffset: 'SVGFEOffsetElement', fePointLight: 'SVGFEPointLightElement',
    feSpecularLighting: 'SVGFESpecularLightingElement',
    feSpotLight: 'SVGFESpotLightElement', feTile: 'SVGFETileElement',
    feTurbulence: 'SVGFETurbulenceElement',
    animate: 'SVGAnimateElement', set: 'SVGSetElement',
    animateMotion: 'SVGAnimateMotionElement',
    animateTransform: 'SVGAnimateTransformElement', mpath: 'SVGMPathElement'
  };

  var CONSTRUCTORS: Record<string, SvgConstructor> = Object.create(null) as Record<string, SvgConstructor>;
  var NAMES = Object.keys(PARENTS);

  function makeConstructor(name: string, parent: string | undefined) {
    var constructor = function (this: unknown) {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', {value: name, configurable: true});
    Object.defineProperty(constructor, 'length', {value: 0, configurable: true});
    var parentIsInterface = parent && parent !== 'Element';
    var parentPrototype = parentIsInterface
      ? CONSTRUCTORS[parent!]!.prototype : Element.prototype;
    constructor.prototype = Object.create(parentPrototype);
    Object.defineProperty(constructor, 'prototype', {
      value: constructor.prototype,
      writable: false, enumerable: false, configurable: false
    });
    Object.setPrototypeOf(
      constructor,
      parentIsInterface ? CONSTRUCTORS[parent!]! : Element);
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor, writable: true, configurable: true
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name, configurable: true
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
      configurable: true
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
          value: constructor, writable: true, enumerable: false, configurable: true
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
    Object.defineProperty(constructor, 'name', {value: name, configurable: true});
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor, writable: true, configurable: true
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name, configurable: true
    });
    Object.defineProperty(constructor, 'prototype', {
      writable: false, enumerable: false, configurable: false
    });
    defineConstants(constructor, constants);
    return constructor;
  }
  function defineConstants(constructor: SvgConstructor, constants: Record<string, unknown>) {
    for (var key in constants) {
      var descriptor = {value: constants[key], enumerable: true, configurable: false};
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
    SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5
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
    SVG_FEBLEND_MODE_LUMINOSITY: 16
  });
  defineConstants(CONSTRUCTORS['SVGFEColorMatrixElement']!, {
    SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
    SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
    SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
    SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
    SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4
  });
  defineConstants(CONSTRUCTORS['SVGFECompositeElement']!, {
    SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
    SVG_FECOMPOSITE_OPERATOR_OVER: 1,
    SVG_FECOMPOSITE_OPERATOR_IN: 2,
    SVG_FECOMPOSITE_OPERATOR_OUT: 3,
    SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
    SVG_FECOMPOSITE_OPERATOR_XOR: 5,
    SVG_FECOMPOSITE_OPERATOR_LIGHTER: 6,
    SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 7
  });
  defineConstants(CONSTRUCTORS['SVGFEConvolveMatrixElement']!, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  });
  defineConstants(CONSTRUCTORS['SVGFEGaussianBlurElement']!, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  });
  defineConstants(CONSTRUCTORS['SVGFEDisplacementMapElement']!, {
    SVG_CHANNEL_UNKNOWN: 0,
    SVG_CHANNEL_R: 1,
    SVG_CHANNEL_G: 2,
    SVG_CHANNEL_B: 3,
    SVG_CHANNEL_A: 4
  });
  defineConstants(CONSTRUCTORS['SVGFEMorphologyElement']!, {
    SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
    SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
    SVG_MORPHOLOGY_OPERATOR_DILATE: 2
  });
  defineConstants(CONSTRUCTORS['SVGFETurbulenceElement']!, {
    SVG_TURBULENCE_TYPE_UNKNOWN: 0,
    SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
    SVG_TURBULENCE_TYPE_TURBULENCE: 2,
    SVG_STITCHTYPE_UNKNOWN: 0,
    SVG_STITCHTYPE_STITCH: 1,
    SVG_STITCHTYPE_NOSTITCH: 2
  });
  defineConstants(CONSTRUCTORS['SVGGradientElement']!, {
    SVG_SPREADMETHOD_UNKNOWN: 0,
    SVG_SPREADMETHOD_PAD: 1,
    SVG_SPREADMETHOD_REFLECT: 2,
    SVG_SPREADMETHOD_REPEAT: 3
  });
  defineConstants(CONSTRUCTORS['SVGMarkerElement']!, {
    SVG_MARKERUNITS_UNKNOWN: 0,
    SVG_MARKERUNITS_USERSPACEONUSE: 1,
    SVG_MARKERUNITS_STROKEWIDTH: 2,
    SVG_MARKER_ORIENT_UNKNOWN: 0,
    SVG_MARKER_ORIENT_AUTO: 1,
    SVG_MARKER_ORIENT_ANGLE: 2,
    SVG_MARKER_ORIENT_AUTO_START_REVERSE: 3
  });
  defineConstants(CONSTRUCTORS['SVGTextContentElement']!, {
    LENGTHADJUST_UNKNOWN: 0,
    LENGTHADJUST_SPACING: 1,
    LENGTHADJUST_SPACINGANDGLYPHS: 2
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
    TEXTPATH_SIDETYPE_RIGHT: 2
  });
  Object.defineProperty(globalThis, 'SVGUnitTypes', {
    value: makeConstantsHolder('SVGUnitTypes', {
      SVG_UNIT_TYPE_UNKNOWN: 0,
      SVG_UNIT_TYPE_USERSPACEONUSE: 1,
      SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2
    }),
    writable: true, enumerable: false, configurable: true
  });

  function interfaceOf(localName: string): string {
    return ELEMENT_MAP[localName] || 'SVGElement';
  }
  (globalThis as unknown as { __zipSvgClassGet: unknown }).__zipSvgClassGet = function (element: Element) {
    return globalThis.__zipSvgAnimatedString(element, 'class');
  };
  (globalThis as unknown as { __zipSvgClassSet: unknown }).__zipSvgClassSet = function (element: Element, value: unknown) {
    (globalThis.__zipSvgAnimatedString(element, 'class') as { baseVal: unknown }).baseVal = value;
  };
  (globalThis as unknown as { __zipSvgInterfaceConstructor: unknown }).__zipSvgInterfaceConstructor = function (element: { localName: string }) {
    if (!isSvg(element)) return null;
    return CONSTRUCTORS[interfaceOf(element.localName)] || CONSTRUCTORS['SVGElement'];
  };
  (globalThis as unknown as { __zipSvgInterfaceName: unknown }).__zipSvgInterfaceName = function (element: { localName: string }) {
    if (!isSvg(element)) return 'Element';
    return interfaceOf(element.localName);
  };

