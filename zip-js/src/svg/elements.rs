//! The SVG element interfaces and the reflected attributes.
//!
//! A parsed SVG element keeps `Element.prototype` in this engine, so every
//! SVG accessor lives on `Element.prototype` and checks the SVG namespace. The
//! interface constructors are still real functions with their prototype chain,
//! so `instanceof` and the class string follow the interface of the local name.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

const CLASSES: &str = r#"
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var HTML_NS = 'http://www.w3.org/1999/xhtml';

  function isSvg(value) {
    return value !== null && typeof value === 'object' &&
      value.namespaceURI === SVG_NS;
  }

  // ----- Interface constructors -----------------------------------------

  var PARENTS = {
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

  var ELEMENT_MAP = {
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

  var CONSTRUCTORS = Object.create(null);
  var NAMES = Object.keys(PARENTS);

  function makeConstructor(name, parent) {
    var constructor = function () {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', {value: name, configurable: true});
    Object.defineProperty(constructor, 'length', {value: 0, configurable: true});
    var parentPrototype = parent ? CONSTRUCTORS[parent].prototype : Element.prototype;
    constructor.prototype = Object.create(parentPrototype);
    if (parent && parent !== 'Element') {
      Object.setPrototypeOf(constructor, CONSTRUCTORS[parent]);
    }
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor, writable: true, configurable: true
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name, configurable: true
    });
    Object.defineProperty(constructor, Symbol.hasInstance, {
      value: function (value) {
        if (value === null || typeof value !== 'object' || !isSvg(value)) return false;
        var current = interfaceOf(value.localName);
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
      var remaining = [];
      for (var index = 0; index < pending.length; index++) {
        var name = pending[index];
        var parent = PARENTS[name];
        if (parent !== 'Element' && CONSTRUCTORS[parent] === undefined) {
          remaining.push(name);
          continue;
        }
        var constructor = makeConstructor(name, parent === 'Element' ? null : parent);
        CONSTRUCTORS[name] = constructor;
        Object.defineProperty(globalThis, name, {
          value: constructor, writable: true, enumerable: true, configurable: true
        });
      }
      if (remaining.length === pending.length) break;
      pending = remaining;
    }
  }
  buildConstructors();

  // ----- Enumeration constants -------------------------------------------

  function makeConstantsHolder(name, constants) {
    var constructor = function () {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', {value: name, configurable: true});
    Object.defineProperty(constructor.prototype, 'constructor', {
      value: constructor, writable: true, configurable: true
    });
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
      value: name, configurable: true
    });
    defineConstants(constructor, constants);
    return constructor;
  }
  function defineConstants(constructor, constants) {
    for (var key in constants) {
      var descriptor = {value: constants[key], enumerable: true, configurable: false};
      Object.defineProperty(constructor, key, descriptor);
      Object.defineProperty(constructor.prototype, key, descriptor);
    }
  }

  defineConstants(CONSTRUCTORS.SVGComponentTransferFunctionElement, {
    SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN: 0,
    SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY: 1,
    SVG_FECOMPONENTTRANSFER_TYPE_TABLE: 2,
    SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE: 3,
    SVG_FECOMPONENTTRANSFER_TYPE_LINEAR: 4,
    SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5
  });
  defineConstants(CONSTRUCTORS.SVGFEBlendElement, {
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
  defineConstants(CONSTRUCTORS.SVGFEColorMatrixElement, {
    SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
    SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
    SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
    SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
    SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4
  });
  defineConstants(CONSTRUCTORS.SVGFECompositeElement, {
    SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
    SVG_FECOMPOSITE_OPERATOR_OVER: 1,
    SVG_FECOMPOSITE_OPERATOR_IN: 2,
    SVG_FECOMPOSITE_OPERATOR_OUT: 3,
    SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
    SVG_FECOMPOSITE_OPERATOR_XOR: 5,
    SVG_FECOMPOSITE_OPERATOR_LIGHTER: 6,
    SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 7
  });
  defineConstants(CONSTRUCTORS.SVGFEConvolveMatrixElement, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  });
  defineConstants(CONSTRUCTORS.SVGFEGaussianBlurElement, {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  });
  defineConstants(CONSTRUCTORS.SVGFEDisplacementMapElement, {
    SVG_CHANNEL_UNKNOWN: 0,
    SVG_CHANNEL_R: 1,
    SVG_CHANNEL_G: 2,
    SVG_CHANNEL_B: 3,
    SVG_CHANNEL_A: 4
  });
  defineConstants(CONSTRUCTORS.SVGFEMorphologyElement, {
    SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
    SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
    SVG_MORPHOLOGY_OPERATOR_DILATE: 2
  });
  defineConstants(CONSTRUCTORS.SVGFETurbulenceElement, {
    SVG_TURBULENCE_TYPE_UNKNOWN: 0,
    SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
    SVG_TURBULENCE_TYPE_TURBULENCE: 2,
    SVG_STITCHTYPE_UNKNOWN: 0,
    SVG_STITCHTYPE_STITCH: 1,
    SVG_STITCHTYPE_NOSTITCH: 2
  });
  defineConstants(CONSTRUCTORS.SVGGradientElement, {
    SVG_SPREADMETHOD_UNKNOWN: 0,
    SVG_SPREADMETHOD_PAD: 1,
    SVG_SPREADMETHOD_REFLECT: 2,
    SVG_SPREADMETHOD_REPEAT: 3
  });
  defineConstants(CONSTRUCTORS.SVGMarkerElement, {
    SVG_MARKERUNITS_UNKNOWN: 0,
    SVG_MARKERUNITS_USERSPACEONUSE: 1,
    SVG_MARKERUNITS_STROKEWIDTH: 2,
    SVG_MARKER_ORIENT_UNKNOWN: 0,
    SVG_MARKER_ORIENT_AUTO: 1,
    SVG_MARKER_ORIENT_ANGLE: 2,
    SVG_MARKER_ORIENT_AUTO_START_REVERSE: 3
  });
  defineConstants(CONSTRUCTORS.SVGTextContentElement, {
    LENGTHADJUST_UNKNOWN: 0,
    LENGTHADJUST_SPACING: 1,
    LENGTHADJUST_SPACINGANDGLYPHS: 2
  });
  defineConstants(CONSTRUCTORS.SVGTextPathElement, {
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
    writable: true, enumerable: true, configurable: true
  });

  function interfaceOf(localName) {
    return ELEMENT_MAP[localName] || 'SVGElement';
  }
  globalThis.__zipSvgClassGet = function (element) {
    return globalThis.__zipSvgAnimatedString(element, 'class');
  };
  globalThis.__zipSvgClassSet = function (element, value) {
    globalThis.__zipSvgAnimatedString(element, 'class').baseVal = value;
  };
  globalThis.__zipSvgInterfaceConstructor = function (element) {
    if (!isSvg(element)) return null;
    return CONSTRUCTORS[interfaceOf(element.localName)] || CONSTRUCTORS.SVGElement;
  };
  globalThis.__zipSvgInterfaceName = function (element) {
    if (!isSvg(element)) return 'Element';
    return interfaceOf(element.localName);
  };

  // ----- Element property reflection ------------------------------------

  var ELEMENT_PROPS = Object.create(null);
  function props(localName) {
    var table = ELEMENT_PROPS[localName];
    if (table === undefined) {
      table = Object.create(null);
      ELEMENT_PROPS[localName] = table;
    }
    return table;
  }
  function addProps(localNames, entries) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in entries) table[name] = entries[name];
    });
  }
  function addLengths(localNames, values) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in values) {
        table[name] = {kind: 'length', attr: name, defaultValue: values[name]};
      }
    });
  }
  function addNumbers(localNames, values) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in values) {
        table[name] = {kind: 'number', attr: name, defaultValue: values[name]};
      }
    });
  }
  function addInteger(localNames, values) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in values) {
        table[name] = {kind: 'integer', attr: name, defaultValue: values[name]};
      }
    });
  }
  function addAngles(localNames, values) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in values) {
        var entry = values[name];
        table[name] = {kind: 'angle', attr: entry.attr, defaultValue: entry.defaultValue || '0'};
      }
    });
  }
  function addStrings(localNames, values) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in values) {
        var attr = typeof values[name] === 'string' ? values[name] : name;
        table[name] = {kind: 'string', attr: attr};
      }
    });
  }
  function addEnums(localNames, entries) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      for (var name in entries) table[name] = entries[name];
    });
  }
  function addPairs(localNames, entries) {
    localNames.forEach(function (localName) {
      var table = props(localName);
      entries.forEach(function (entry) {
        var kind = entry.integer ? 'pairInteger' : 'pair';
        var integer = entry.integer === true;
        table[entry.x] = {kind: kind, attr: entry.attr, index: 0, integer: integer,
                          defaultX: entry.defaultX, defaultY: entry.defaultY};
        table[entry.y] = {kind: kind, attr: entry.attr, index: 1, integer: integer,
                          defaultX: entry.defaultX, defaultY: entry.defaultY};
      });
    });
  }

  addLengths(['circle'], {cx: '0', cy: '0', r: '0'});
  addLengths(['ellipse'], {cx: '0', cy: '0', rx: '0', ry: '0'});
  addLengths(['line'], {x1: '0', y1: '0', x2: '0', y2: '0'});
  addLengths(['rect'], {x: '0', y: '0', width: '0', height: '0', rx: '0', ry: '0'});
  addLengths(['svg', 'symbol'], {x: '0', y: '0', width: '100%', height: '100%'});
  addLengths(['use', 'image', 'foreignObject'], {x: '0', y: '0', width: '0', height: '0'});
  addLengths(['marker'], {refX: '0', refY: '0', markerWidth: '3', markerHeight: '3'});
  addLengths(['mask'], {x: '-10%', y: '-10%', width: '120%', height: '120%'});
  addLengths(['pattern'], {x: '0', y: '0', width: '0', height: '0'});
  addLengths(['filter'], {x: '-10%', y: '-10%', width: '120%', height: '120%'});
  addLengths(['linearGradient'], {x1: '0%', y1: '0%', x2: '100%', y2: '0%'});
  addLengths(['radialGradient'], {cx: '50%', cy: '50%', r: '50%',
                                  fx: '50%', fy: '50%', fr: '0%'});
  var UNIT_VALUES = {1: 'userSpaceOnUse', 2: 'objectBoundingBox'};
  addEnums(['clipPath'], {clipPathUnits: {kind: 'enum', attr: 'clipPathUnits',
    initial: 1, values: UNIT_VALUES}});
  addEnums(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'], {type: {kind: 'enum', attr: 'type',
    initial: 1, values: {1: 'identity', 2: 'table', 3: 'discrete', 4: 'linear', 5: 'gamma'}}});
  addEnums(['feBlend'], {mode: {kind: 'enum', attr: 'mode', initial: 1,
    values: {1: 'normal', 2: 'multiply', 3: 'screen', 4: 'darken', 5: 'lighten',
             6: 'overlay', 7: 'color-dodge', 8: 'color-burn', 9: 'hard-light',
             10: 'soft-light', 11: 'difference', 12: 'exclusion', 13: 'hue',
             14: 'saturation', 15: 'color', 16: 'luminosity'}}});
  addEnums(['feColorMatrix'], {type: {kind: 'enum', attr: 'type', initial: 1,
    values: {1: 'matrix', 2: 'saturate', 3: 'hueRotate', 4: 'luminanceToAlpha'}}});
  addEnums(['feComposite'], {operator: {kind: 'enum', attr: 'operator', initial: 1,
    values: {1: 'over', 2: 'in', 3: 'out', 4: 'atop', 5: 'xor', 6: 'lighter', 7: 'arithmetic'}}});
  addEnums(['feConvolveMatrix'], {edgeMode: {kind: 'enum', attr: 'edgeMode', initial: 1,
    values: {1: 'duplicate', 2: 'wrap', 3: 'none'}}});
  addEnums(['feGaussianBlur'], {edgeMode: {kind: 'enum', attr: 'edgeMode', initial: 3,
    values: {1: 'duplicate', 2: 'wrap', 3: 'none'}}});
  addEnums(['feDisplacementMap'], {
    xChannelSelector: {kind: 'enum', attr: 'xChannelSelector', initial: 4,
      values: {1: 'R', 2: 'G', 3: 'B', 4: 'A'}},
    yChannelSelector: {kind: 'enum', attr: 'yChannelSelector', initial: 4,
      values: {1: 'R', 2: 'G', 3: 'B', 4: 'A'}}});
  addEnums(['feMorphology'], {operator: {kind: 'enum', attr: 'operator', initial: 1,
    values: {1: 'erode', 2: 'dilate'}}});
  addEnums(['feTurbulence'], {
    type: {kind: 'enum', attr: 'type', initial: 2,
      values: {1: 'fractalNoise', 2: 'turbulence'}},
    stitchTiles: {kind: 'enum', attr: 'stitchTiles', initial: 2,
      values: {1: 'stitch', 2: 'noStitch'}}});
  addEnums(['filter'], {
    filterUnits: {kind: 'enum', attr: 'filterUnits', initial: 2, values: UNIT_VALUES},
    primitiveUnits: {kind: 'enum', attr: 'primitiveUnits', initial: 1, values: UNIT_VALUES}});
  addEnums(['linearGradient', 'radialGradient'], {
    gradientUnits: {kind: 'enum', attr: 'gradientUnits', initial: 2, values: UNIT_VALUES},
    spreadMethod: {kind: 'enum', attr: 'spreadMethod', initial: 1,
      values: {1: 'pad', 2: 'reflect', 3: 'repeat'}}});
  addEnums(['marker'], {
    markerUnits: {kind: 'enum', attr: 'markerUnits', initial: 2,
      values: {1: 'userSpaceOnUse', 2: 'strokeWidth'}},
    orientType: {kind: 'enum', attr: 'orient', initial: 2, orient: true, values: {}}});
  addEnums(['mask'], {
    maskUnits: {kind: 'enum', attr: 'maskUnits', initial: 2, values: UNIT_VALUES},
    maskContentUnits: {kind: 'enum', attr: 'maskContentUnits', initial: 1, values: UNIT_VALUES}});
  addEnums(['pattern'], {
    patternUnits: {kind: 'enum', attr: 'patternUnits', initial: 2, values: UNIT_VALUES},
    patternContentUnits: {kind: 'enum', attr: 'patternContentUnits', initial: 1, values: UNIT_VALUES}});
  addEnums(['text', 'tspan', 'textPath'], {
    lengthAdjust: {kind: 'enum', attr: 'lengthAdjust', initial: 1,
      values: {1: 'spacing', 2: 'spacingAndGlyphs'}}});
  addEnums(['textPath'], {
    method: {kind: 'enum', attr: 'method', initial: 1,
      values: {1: 'align', 2: 'stretch'}},
    spacing: {kind: 'enum', attr: 'spacing', initial: 2,
      values: {1: 'auto', 2: 'exact'}},
    side: {kind: 'enum', attr: 'side', initial: 1,
      values: {1: 'left', 2: 'right'}}});

  addLengths(['text', 'tspan', 'textPath'], {textLength: '0'});
  addLengths(['textPath'], {startOffset: '0'});
  var PRIMITIVES = ['feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
    'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDropShadow',
    'feFlood', 'feGaussianBlur', 'feImage', 'feMerge', 'feMorphology', 'feOffset',
    'feSpecularLighting', 'feTile', 'feTurbulence'];
  addLengths(PRIMITIVES, {x: '0%', y: '0%', width: '100%', height: '100%'});
  addStrings(PRIMITIVES.concat(['feConvolveMatrix']), {result: 'result'});

  var GEOMETRY = ['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'];
  addNumbers(GEOMETRY, {pathLength: 0});
  addNumbers(['stop'], {offset: 0});
  addNumbers(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'],
    {slope: 1, intercept: 0, amplitude: 1, exponent: 1, offset: 0});
  addNumbers(['feComposite'], {k1: 0, k2: 0, k3: 0, k4: 0});
  addNumbers(['feConvolveMatrix'], {divisor: 1, bias: 0});
  props('feConvolveMatrix').kernelMatrix = {kind: 'numberList', attr: 'kernelMatrix'};
  addInteger(['feConvolveMatrix'], {targetX: 0, targetY: 0});
  addInteger(['feTurbulence'], {numOctaves: 1});
  addNumbers(['feDiffuseLighting'], {surfaceScale: 1, diffuseConstant: 1});
  addNumbers(['feDisplacementMap'], {scale: 0});
  addNumbers(['feDistantLight'], {azimuth: 0, elevation: 0});
  addNumbers(['feDropShadow'], {dx: 2, dy: 2});
  addNumbers(['fePointLight'], {x: 0, y: 0, z: 0});
  addNumbers(['feSpotLight'],
    {x: 0, y: 0, z: 0, pointsAtX: 0, pointsAtY: 0, pointsAtZ: 0,
     specularExponent: 1, limitingConeAngle: 0});
  addNumbers(['feSpecularLighting'], {surfaceScale: 1, specularConstant: 1,
                                       specularExponent: 1});
  addNumbers(['feTurbulence'], {seed: 0});
  addNumbers(['feOffset'], {dx: 0, dy: 0});
  addAngles(['marker'], {orientAngle: {attr: 'orient', defaultValue: '0'}});
  ['svg', 'symbol', 'marker', 'pattern', 'view', 'image', 'feImage'].forEach(function (localName) {
    props(localName).viewBox = {kind: 'rect', attr: 'viewBox'};
    props(localName).preserveAspectRatio = {kind: 'preserveAspectRatio',
                                            attr: 'preserveAspectRatio'};
  });
  addPairs(['feGaussianBlur'], [{attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY',
                                  defaultX: 0, defaultY: 0}]);
  addPairs(['feDropShadow'], [{attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY',
                                defaultX: 2, defaultY: 2}]);
  addPairs(['feMorphology'], [{attr: 'radius', x: 'radiusX', y: 'radiusY',
                                defaultX: 0, defaultY: 0}]);
  addPairs(['feTurbulence'], [{attr: 'baseFrequency', x: 'baseFrequencyX', y: 'baseFrequencyY',
                                defaultX: 0, defaultY: 0}]);
  addPairs(['feConvolveMatrix'], [{attr: 'order', x: 'orderX', y: 'orderY',
                                    defaultX: 3, defaultY: 3, integer: true}]);
  addPairs(['feConvolveMatrix', 'feDiffuseLighting', 'feSpecularLighting'],
    [{attr: 'kernelUnitLength', x: 'kernelUnitLengthX', y: 'kernelUnitLengthY',
      defaultX: 0, defaultY: 0}]);

  props('a').target = {kind: 'string', attr: 'target'};
  props('a').hreflang = {kind: 'plain', attr: 'hreflang'};
  props('a').type = {kind: 'plain', attr: 'type'};
  props('a').rel = {kind: 'plain', attr: 'rel'};
  props('a').ping = {kind: 'plain', attr: 'ping'};
  props('a').download = {kind: 'plain', attr: 'download'};
  props('a').referrerPolicy = {kind: 'referrerPolicy', attr: 'referrerpolicy'};
  addStrings(['a', 'script'], {href: 'href'});
  props('script').type = {kind: 'plain', attr: 'type'};
  props('script').async = {kind: 'reflectedBoolean', attr: 'async'};
  props('script').referrerPolicy = {kind: 'referrerPolicy', attr: 'referrerpolicy'};
  props('script').crossOrigin = {kind: 'crossOrigin', attr: 'crossorigin'};
  props('style').media = {kind: 'plain', attr: 'media'};
  props('style').title = {kind: 'plain', attr: 'title'};
  props('style').type = {kind: 'plain', attr: 'type'};
  props('image').referrerPolicy = {kind: 'referrerPolicy', attr: 'referrerpolicy'};
  props('image').fetchPriority = {kind: 'fetchPriority', attr: 'fetchpriority'};
  props('image').crossOrigin = {kind: 'crossOrigin', attr: 'crossorigin'};
  addStrings(['image', 'use', 'feImage', 'linearGradient', 'radialGradient',
              'pattern', 'filter', 'textPath', 'animate', 'set',
              'animateMotion', 'animateTransform', 'mpath'], {href: 'href'});

  ['feConvolveMatrix'].forEach(function (localName) {
    props(localName).preserveAlpha = {kind: 'boolean', attr: 'preserveAlpha'};
  });

  // className is an SVGAnimatedString on every SVG element.
  addStrings(Object.keys(ELEMENT_MAP), {className: 'class'});
  ['text', 'tspan'].forEach(function (localName) {
    var table = props(localName);
    ['x', 'y', 'dx', 'dy'].forEach(function (name) {
      table[name] = {kind: 'lengthList', attr: name};
    });
    table.rotate = {kind: 'numberList', attr: 'rotate'};
  });
  ['polyline', 'polygon'].forEach(function (localName) {
    props(localName).points = {kind: 'points', attr: 'points'};
    props(localName).animatedPoints = {kind: 'animatedPoints', attr: 'points'};
  });
  Object.keys(ELEMENT_MAP).forEach(function (localName) {
    var table = props(localName);
    if (table.transform === undefined) {
      table.transform = {kind: 'transformList', attr: 'transform'};
    }
    if (table.requiredExtensions === undefined) {
      table.requiredExtensions = {kind: 'stringList', attr: 'requiredExtensions'};
    }
    if (table.systemLanguage === undefined) {
      table.systemLanguage = {kind: 'stringList', attr: 'systemLanguage'};
    }
  });
  props('linearGradient').gradientTransform = {kind: 'transformList', attr: 'gradientTransform'};
  props('radialGradient').gradientTransform = {kind: 'transformList', attr: 'gradientTransform'};
  props('pattern').patternTransform = {kind: 'transformList', attr: 'patternTransform'};

  function findProperty(element, name) {
    var table = ELEMENT_PROPS[element.localName];
    if (table === undefined) return undefined;
    return table[name];
  }

  function parseNumber(text) {
    return globalThis.__zipSvgParseNumber(text);
  }
  function parseInteger(text) {
    return globalThis.__zipSvgParseInteger(text);
  }
  function parsePair(raw, spec, animatedOnly) {
    var defaults = [spec.defaultX, spec.defaultY];
    if (raw === null) return defaults;
    var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    if (text === '') return defaults;
    var parts = text.split(/[\s,]+/);
    if (parts.length > 2) return defaults;
    var strictInteger = spec.integer && !animatedOnly;
    var first = strictInteger ? parseInteger(parts[0]) : parseNumber(parts[0]);
    if (first === null) return defaults;
    if (spec.integer && animatedOnly) first = Math.round(first);
    if (parts.length === 1) return [first, first];
    var second = strictInteger ? parseInteger(parts[1]) : parseNumber(parts[1]);
    if (second === null) return defaults;
    if (spec.integer && animatedOnly) second = Math.round(second);
    return [first, second];
  }

  var PREVIOUS = Object.create(null);
  function installAccessor(name) {
    if (PREVIOUS[name] !== undefined) return;
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    PREVIOUS[name] = previous || null;
    var descriptor = {configurable: true, enumerable: true};
    descriptor.get = function () {
      if (isSvg(this)) {
        var spec = findProperty(this, name);
        if (spec !== undefined) {
          if (spec.kind === 'length') {
            return globalThis.__zipSvgAnimatedLength(this, spec.attr, spec.defaultValue);
          }
          if (spec.kind === 'angle') {
            return globalThis.__zipSvgAnimatedAngle(this, spec.attr, spec.defaultValue);
          }
          if (spec.kind === 'rect') {
            return globalThis.__zipSvgAnimatedRect(this, spec.attr);
          }
          if (spec.kind === 'preserveAspectRatio') {
            return globalThis.__zipSvgAnimatedPreserveAspectRatio(this, spec.attr);
          }
          if (spec.kind === 'number') {
            return globalThis.__zipSvgAnimatedNumber(this, spec.attr, spec.defaultValue);
          }
          if (spec.kind === 'integer') {
            return globalThis.__zipSvgAnimatedInteger(this, spec.attr, spec.defaultValue);
          }
          if (spec.kind === 'string') {
            return globalThis.__zipSvgAnimatedString(this, spec.attr);
          }
          if (spec.kind === 'boolean') {
            return globalThis.__zipSvgAnimatedBoolean(this, spec.attr);
          }
          if (spec.kind === 'reflectedBoolean') {
            return this.hasAttribute(spec.attr);
          }
          if (spec.kind === 'lengthList') {
            return globalThis.__zipSvgAnimatedLengthList(this, spec.attr);
          }
          if (spec.kind === 'numberList') {
            return globalThis.__zipSvgAnimatedNumberList(this, spec.attr);
          }
          if (spec.kind === 'transformList') {
            return globalThis.__zipSvgAnimatedTransformList(this, spec.attr);
          }
          if (spec.kind === 'points') {
            var points = globalThis.__zipSvgPointList(this, spec.attr);
            globalThis.__zipSvgSyncList(points);
            return points;
          }
          if (spec.kind === 'animatedPoints') {
            var animatedPoints = globalThis.__zipSvgAnimatedPointList(this, spec.attr);
            globalThis.__zipSvgSyncList(animatedPoints);
            return animatedPoints;
          }
          if (spec.kind === 'stringList') {
            var strings = globalThis.__zipSvgStringList(this, spec.attr);
            globalThis.__zipSvgSyncList(strings);
            return strings;
          }
          if (spec.kind === 'pair' || spec.kind === 'pairInteger') {
            return globalThis.__zipSvgPairNumber(this, spec);
          }
          if (spec.kind === 'enum') {
            return globalThis.__zipSvgAnimatedEnumeration(this, spec.attr, spec);
          }
          if (spec.kind === 'crossOrigin') {
            var cross = this.getAttribute(spec.attr);
            if (cross === null || cross === undefined) return null;
            var loweredCross = String(cross).trim().toLowerCase();
            return loweredCross === 'use-credentials' ? 'use-credentials' : 'anonymous';
          }
          if (spec.kind === 'fetchPriority') {
            var priority = this.getAttribute(spec.attr);
            if (priority === null || priority === undefined) return 'auto';
            var loweredPriority = String(priority).trim().toLowerCase();
            if (loweredPriority === 'high' || loweredPriority === 'low' ||
                loweredPriority === 'auto') return loweredPriority;
            return 'auto';
          }
          if (spec.kind === 'referrerPolicy') {
            var policy = this.getAttribute(spec.attr);
            if (policy === null || policy === undefined) return '';
            var lowered = String(policy).replace(/[\t\n\f\r ]+/g, ' ').trim().toLowerCase();
            var known = ['', 'no-referrer', 'no-referrer-when-downgrade',
              'same-origin', 'origin', 'strict-origin', 'origin-when-cross-origin',
              'strict-origin-when-cross-origin', 'unsafe-url'];
            return known.indexOf(lowered) === -1 ? '' : lowered;
          }
          if (spec.kind === 'plain') {
            var raw = this.getAttribute(spec.attr);
            return raw === null ? '' : String(raw);
          }
        }
      }
      if (previous && typeof previous.get === 'function') {
        return previous.get.call(this);
      }
      return undefined;
    };
    descriptor.set = function (value) {
      if (isSvg(this)) {
        var spec = findProperty(this, name);
        if (spec !== undefined) {
          if (spec.kind === 'plain' || spec.kind === 'referrerPolicy' ||
              spec.kind === 'fetchPriority') {
            this.setAttribute(spec.attr, String(value));
            return;
          }
          if (spec.kind === 'reflectedBoolean') {
            if (value) this.setAttribute(spec.attr, '');
            else this.removeAttribute(spec.attr);
            return;
          }
          if (spec.kind === 'crossOrigin') {
            if (value === null || value === undefined) this.removeAttribute(spec.attr);
            else this.setAttribute(spec.attr, String(value));
            return;
          }
          if (spec.kind === 'string') {
            globalThis.__zipSvgAnimatedString(this, spec.attr).baseVal = value;
            return;
          }
          if (spec.kind === 'number') {
            globalThis.__zipSvgAnimatedNumber(this, spec.attr, spec.defaultValue).baseVal = value;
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
          value: value, writable: true, enumerable: true, configurable: true
        });
      }
    };
    Object.defineProperty(Element.prototype, name, descriptor);
  }
  function installNamed(accessors) {
    for (var name in accessors) installAccessor(name);
  }
  var names = Object.create(null);
  Object.keys(ELEMENT_PROPS).forEach(function (localName) {
    Object.keys(ELEMENT_PROPS[localName]).forEach(function (name) { names[name] = true; });
  });
  installNamed(names);

  // Members that the SVG2 draft moved to SVGGeometryElement live on its own
  // prototype object, while their implementation stays on Element.prototype.
  var geometryPrototype = CONSTRUCTORS.SVGGeometryElement &&
    CONSTRUCTORS.SVGGeometryElement.prototype;
  if (geometryPrototype !== undefined) {
    ['getPointAtLength', 'getTotalLength'].forEach(function (methodName) {
      Object.defineProperty(geometryPrototype, methodName, {
        configurable: true, enumerable: true, writable: true,
        value: function () {
          var method = Element.prototype[methodName];
          return typeof method === 'function' ? method.apply(this, arguments) : undefined;
        }
      });
    });
    var pathLengthDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'pathLength');
    if (pathLengthDescriptor !== undefined) {
      Object.defineProperty(geometryPrototype, 'pathLength', {
        configurable: true, enumerable: true,
        get: function () { return pathLengthDescriptor.get.call(this); },
        set: function (value) { pathLengthDescriptor.set.call(this, value); }
      });
    }
  }

  // Pair wrapper: reads one slot of a two-number content attribute.
  var PAIR_STATE = new WeakMap();
  var SVGAnimatedNumberPrototype = globalThis.__zipSvgAnimatedNumberPrototype;
  function pairValue(object, animatedOnly) {
    var state = PAIR_STATE.get(object);
    var spec = state.spec;
    var raw = state.element.getAttribute(spec.attr);
    if (animatedOnly && typeof globalThis.__zipSvgAnimatedValue === 'function') {
      try {
        var animated = globalThis.__zipSvgAnimatedValue(state.element, spec.attr);
        if (animated !== null && animated !== undefined) raw = String(animated);
      } catch (error) {}
    }
    var pair = parsePair(raw, spec, animatedOnly);
    return pair[spec.index];
  }
  globalThis.__zipSvgPairNumber = function (element, spec) {
    var key = 'pair:' + spec.attr + ':' + spec.index;
    return pairWrapper(element, key, spec);
  };
  var PAIR_CACHE = new WeakMap();
  function pairWrapper(element, key, spec) {
    var table = PAIR_CACHE.get(element);
    if (table === undefined) {
      table = Object.create(null);
      PAIR_CACHE.set(element, table);
    }
    if (table[key] === undefined) {
      var prototype = spec.kind === 'pairInteger'
        ? globalThis.__zipSvgAnimatedIntegerPrototype : SVGAnimatedNumberPrototype;
      var object = Object.create(prototype);
      PAIR_STATE.set(object, {element: element, spec: spec});
      Object.defineProperty(object, 'baseVal', {
        configurable: true, enumerable: true,
        get: function () { return pairValue(this, false); },
        set: function (value) {
          var state = PAIR_STATE.get(this);
          var number = Number(value);
          if (spec.kind === 'pairInteger') {
            state.element.setAttribute(state.spec.attr, String(number | 0));
            return;
          }
          if (!Number.isFinite(number)) throw new TypeError('Not a finite number.');
          state.element.setAttribute(state.spec.attr, String(number));
        }
      });
      Object.defineProperty(object, 'animVal', {
        configurable: true, enumerable: true,
        get: function () { return pairValue(this, true); }
      });
      table[key] = object;
    }
    return table[key];
  }

  // HyperlinkElementUtils and tabIndex on SVG anchors.
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  function anchorHrefText(element) {
    var own = typeof element.getAttribute === 'function'
      ? element.getAttribute('href') : null;
    if (own !== null && own !== undefined) return String(own);
    var linked = typeof element.getAttributeNS === 'function'
      ? element.getAttributeNS(XLINK_NS, 'href') : null;
    if (linked !== null && linked !== undefined) return String(linked);
    return null;
  }
  function anchorWriteHref(element, value) {
    var hasOwn = typeof element.hasAttributeNS === 'function'
      ? element.hasAttributeNS(null, 'href') : element.getAttribute('href') !== null;
    var hasXlink = typeof element.hasAttributeNS === 'function' &&
      element.hasAttributeNS(XLINK_NS, 'href');
    if (!hasOwn && hasXlink) element.setAttributeNS(XLINK_NS, 'xlink:href', String(value));
    else element.setAttribute('href', String(value));
  }
  function anchorUrl(element) {
    var href = anchorHrefText(element);
    if (href === null || href === undefined) return null;
    var document_ = element.ownerDocument || globalThis.document;
    var base = document_ && document_.baseURI ? document_.baseURI :
      (globalThis.location ? globalThis.location.href : 'about:blank');
    try { return new globalThis.URL(href, base); } catch (error) { return null; }
  }
  function installAnchorUrlPart(name, readWrite) {
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    var descriptor = {
      configurable: true, enumerable: true,
      get: function () {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return readWrite ? '' : '';
          return url[name];
        }
        return previous && previous.get ? previous.get.call(this) : undefined;
      }
    };
    if (readWrite) {
      descriptor.set = function (value) {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return;
          try { url[name] = String(value); anchorWriteHref(this, url.href); }
          catch (error) {}
          return;
        }
        if (previous && previous.set) previous.set.call(this, value);
      };
    }
    Object.defineProperty(Element.prototype, name, descriptor);
  }
  ['origin'].forEach(function (name) { installAnchorUrlPart(name, false); });
  ['protocol', 'username', 'password', 'host', 'hostname', 'port',
   'pathname', 'search', 'hash'].forEach(function (name) { installAnchorUrlPart(name, true); });
  var previousTabIndex = Object.getOwnPropertyDescriptor(Element.prototype, 'tabIndex');
  function svgDefaultTabIndex(element) {
    if (element.localName === 'a' && anchorHrefText(element) !== null) return 0;
    return -1;
  }
  function parseTabIndexRaw(raw) {
    if (raw === null || raw === undefined) return null;
    var text = String(raw).replace(/^[\t\n\f\r ]+/, '');
    var sign = 1;
    if (text.charAt(0) === '-' || text.charAt(0) === '+') {
      if (text.charAt(0) === '-') sign = -1;
      text = text.slice(1);
    }
    var digits = '';
    while (digits.length < text.length && text.charCodeAt(digits.length) >= 48 &&
           text.charCodeAt(digits.length) <= 57) digits += text.charAt(digits.length);
    if (digits === '') return null;
    var value = sign * Number(digits);
    if (!Number.isFinite(value) || value > 2147483647 || value < -2147483648) return null;
    return value;
  }
  Object.defineProperty(Element.prototype, 'tabIndex', {
    configurable: true, enumerable: true,
    get: function () {
      if (isSvg(this)) {
        var parsed = parseTabIndexRaw(this.getAttribute('tabindex'));
        return parsed === null ? svgDefaultTabIndex(this) : parsed;
      }
      return previousTabIndex && previousTabIndex.get ? previousTabIndex.get.call(this) : undefined;
    },
    set: function (value) {
      if (isSvg(this)) {
        this.setAttribute('tabindex', String(value));
        return;
      }
      if (previousTabIndex && previousTabIndex.set) previousTabIndex.set.call(this, value);
    }
  });

  var NEVER_RENDERED = {
    defs: true, symbol: true, clipPath: true, mask: true, marker: true,
    pattern: true, linearGradient: true, radialGradient: true, filter: true,
    desc: true, metadata: true, script: true, style: true, title: true
  };
  function isNeverRenderedSvg(element) {
    if (!isSvg(element)) return false;
    var name = element.localName;
    if (NEVER_RENDERED[name] === true) return true;
    if (typeof name === 'string' && name.slice(0, 2).toLowerCase() === 'fe') {
      return true;
    }
    var parent = element.parentElement;
    while (parent !== null && parent !== undefined) {
      var parentName = parent.localName;
      if (NEVER_RENDERED[parentName] === true) return true;
      if (typeof parentName === 'string' &&
          parentName.slice(0, 2).toLowerCase() === 'fe') return true;
      parent = parent.parentElement;
    }
    return false;
  }
  function svgHasDisplayNone(element) {
    var current = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var style = null;
      try {
        if (typeof globalThis.getComputedStyle === 'function') {
          style = globalThis.getComputedStyle(current);
        }
      } catch (error) {}
      if (style !== null && typeof style.getPropertyValue === 'function' &&
          String(style.getPropertyValue('display')).trim() === 'none') return true;
      var inline = current.getAttribute ? current.getAttribute('style') : null;
      if (inline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inline))) {
        return true;
      }
      current = current.parentElement;
    }
    return false;
  }
  function svgFocusable(element) {
    if (!isSvg(element) || element.isConnected !== true) return false;
    if (isNeverRenderedSvg(element)) return false;
    if (svgHasDisplayNone(element)) return false;
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ && document_.documentElement === element) return true;
    if (parseTabIndexRaw(element.getAttribute('tabindex')) !== null) return true;
    if (element.localName === 'a' && anchorHrefText(element) !== null) return true;
    return false;
  }
  var previousFocus = Element.prototype.focus;
  if (typeof previousFocus === 'function') {
    Object.defineProperty(Element.prototype, 'focus', {
      configurable: true, writable: true,
      value: function () {
        if (isSvg(this) && !svgFocusable(this)) return;
        return previousFocus.apply(this, arguments);
      }
    });
  }

  // ownerSVGElement
  var previousOwner = Object.getOwnPropertyDescriptor(Element.prototype, 'ownerSVGElement');
  Object.defineProperty(Element.prototype, 'ownerSVGElement', {
    configurable: true, enumerable: true,
    get: function () {
      if (!isSvg(this)) {
        return previousOwner && previousOwner.get ? previousOwner.get.call(this) : undefined;
      }
      var node = this.parentNode;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI === SVG_NS) {
          if (node.localName === 'foreignObject') return null;
          if (node.localName === 'svg') return node;
        }
        node = node.parentNode;
      }
      return null;
    }
  });

  // viewportElement
  var previousViewport = Object.getOwnPropertyDescriptor(Element.prototype, 'viewportElement');
  Object.defineProperty(Element.prototype, 'viewportElement', {
    configurable: true, enumerable: true,
    get: function () {
      if (!isSvg(this)) {
        return previousViewport && previousViewport.get ? previousViewport.get.call(this) : undefined;
      }
      var node = this.parentNode;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI !== SVG_NS) return null;
        if (node.localName === 'svg') return node;
        node = node.parentNode;
      }
      return null;
    }
  });

  function isOutermostSvg(element) {
    if (!isSvg(element) || element.localName !== 'svg') return false;
    var node = element.parentNode;
    while (node && node.nodeType === 1) {
      if (node.namespaceURI !== SVG_NS) return true;
      if (node.localName === 'svg') return false;
      node = node.parentNode;
    }
    return true;
  }

  var SCALE_STATE = new WeakMap();
  Object.defineProperty(Element.prototype, 'currentScale', {
    configurable: true, enumerable: true,
    get: function () {
      if (!isOutermostSvg(this)) return isSvg(this) && this.localName === 'svg' ? 1 : undefined;
      var value = SCALE_STATE.get(this);
      return value === undefined ? 1 : value;
    },
    set: function (value) {
      if (!isOutermostSvg(this)) return;
      var number = Number(value);
      if (!Number.isFinite(number) || number === 0) return;
      SCALE_STATE.set(this, number);
    }
  });

  var TRANSLATE_STATE = new WeakMap();
  function translateFor(element) {
    var existing = TRANSLATE_STATE.get(element);
    if (existing !== undefined) return existing;
    var state = {x: 0, y: 0, outermost: isOutermostSvg(element)};
    var prototype = typeof globalThis.DOMPoint === 'function'
      ? globalThis.DOMPoint.prototype : Object.prototype;
    var point = Object.create(prototype);
    function defineAxis(name) {
      Object.defineProperty(point, name, {
        configurable: true, enumerable: true,
        get: function () { return state[name]; },
        set: function (value) {
          if (!state.outermost) {
            throw new globalThis.DOMException('The current translate is read only.',
              'NoModificationAllowedError');
          }
          state[name] = Number(value);
        }
      });
    }
    defineAxis('x');
    defineAxis('y');
    Object.defineProperty(point, 'z', {value: 0, writable: true, enumerable: true, configurable: true});
    Object.defineProperty(point, 'w', {value: 1, writable: true, enumerable: true, configurable: true});
    TRANSLATE_STATE.set(element, point);
    return point;
  }
  Object.defineProperty(Element.prototype, 'currentTranslate', {
    configurable: true, enumerable: true,
    get: function () {
      if (!isSvg(this) || this.localName !== 'svg') return undefined;
      return translateFor(this);
    }
  });

  // ----- SVGSVGElement factories and methods ----------------------------

  function installSvgMethod(name, method) {
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    Object.defineProperty(Element.prototype, name, {
      configurable: true, enumerable: true, writable: true,
      value: function () {
        if (isSvg(this) && this.localName === 'svg') {
          return method.apply(this, arguments);
        }
        if (previous && typeof previous.value === 'function') {
          return previous.value.apply(this, arguments);
        }
        return undefined;
      }
    });
  }
  installSvgMethod('createSVGLength', function () {
    return globalThis.__zipSvgMakeLength();
  });
  installSvgMethod('createSVGNumber', function () {
    return globalThis.__zipSvgMakeNumber();
  });
  installSvgMethod('createSVGAngle', function () {
    return globalThis.__zipSvgMakeAngle();
  });
  installSvgMethod('createSVGRect', function () {
    return globalThis.__zipSvgMakeRect();
  });
  installSvgMethod('createSVGPoint', function () {
    return globalThis.__zipSvgMakePoint();
  });
  installSvgMethod('createSVGMatrix', function () {
    return globalThis.__zipSvgMakeMatrix();
  });
  installSvgMethod('createSVGTransform', function () {
    return globalThis.__zipSvgMakeTransform();
  });
  installSvgMethod('createSVGTransformFromMatrix', function (matrix) {
    if (arguments.length < 1) throw new TypeError('createSVGTransformFromMatrix needs 1 argument.');
    return globalThis.__zipSvgMakeTransform(matrix);
  });

  function installElementMethod(localNames, name, method) {
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    Object.defineProperty(Element.prototype, name, {
      configurable: true, enumerable: true, writable: true,
      value: function () {
        if (isSvg(this) && localNames.indexOf(this.localName) !== -1) {
          return method.apply(this, arguments);
        }
        if (previous && typeof previous.value === 'function') {
          return previous.value.apply(this, arguments);
        }
        return undefined;
      }
    });
  }
  installElementMethod(['marker'], 'setOrientToAngle', function (angle) {
    if (arguments.length < 1) throw new TypeError('setOrientToAngle needs 1 argument.');
    var raw = globalThis.__zipSvgAngleRead(angle);
    this.setAttribute('orient', globalThis.__zipSvgAngleText(raw));
  });
  installElementMethod(['marker'], 'setOrientToAuto', function () {
    this.setAttribute('orient', 'auto');
  });
  var ANIMATION_TIME = new WeakMap();
  installElementMethod(['svg'], 'pauseAnimations', function () {});
  installElementMethod(['svg'], 'unpauseAnimations', function () {});
  installElementMethod(['svg'], 'setCurrentTime', function (seconds) {
    ANIMATION_TIME.set(this, Number(seconds) || 0);
  });
  installElementMethod(['svg'], 'getCurrentTime', function () {
    var time = ANIMATION_TIME.get(this);
    return time === undefined ? 0 : time;
  });
  installElementMethod(['animate', 'set', 'animateMotion', 'animateTransform'],
    'beginElement', function () {});
  installElementMethod(['animate', 'set', 'animateMotion', 'animateTransform'],
    'beginElementAt', function () {});
  installElementMethod(['animate', 'set', 'animateMotion', 'animateTransform'],
    'endElement', function () {});
  installElementMethod(['animate', 'set', 'animateMotion', 'animateTransform'],
    'endElementAt', function () {});
  installSvgMethod('deselectAll', function () {
    var view = this.ownerDocument && this.ownerDocument.defaultView;
    var selection = view && typeof view.getSelection === 'function' ? view.getSelection() : null;
    if (!selection && typeof globalThis.getSelection === 'function') {
      selection = globalThis.getSelection();
    }
    if (selection && typeof selection.removeAllRanges === 'function') {
      selection.removeAllRanges();
    }
  });
})();
"#;

/// Installs the SVG element interfaces in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG element interfaces")
}
