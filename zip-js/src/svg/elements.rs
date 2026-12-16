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
    SVGSymbolElement: 'SVGElement',
    SVGDefsElement: 'SVGElement',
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
    SVGFilterPrimitiveStandardAttributes: 'SVGElement',
    SVGAnimationElement: 'SVGElement',
    SVGAnimateElement: 'SVGAnimationElement',
    SVGSetElement: 'SVGAnimationElement',
    SVGAnimateMotionElement: 'SVGAnimationElement',
    SVGAnimateTransformElement: 'SVGAnimationElement',
    SVGMPathElement: 'SVGElement',
    SVGUnknownElement: 'SVGElement'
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
  addLengths(['text', 'tspan', 'textPath'], {textLength: '0'});
  addLengths(['textPath'], {startOffset: '0'});
  var PRIMITIVES = ['feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
    'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDropShadow',
    'feFlood', 'feGaussianBlur', 'feImage', 'feMerge', 'feMorphology', 'feOffset',
    'feSpecularLighting', 'feTile', 'feTurbulence'];
  addLengths(PRIMITIVES, {x: '0%', y: '0%', width: '100%', height: '100%'});

  var GEOMETRY = ['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'];
  addNumbers(GEOMETRY, {pathLength: 0});
  addNumbers(['stop'], {offset: 0});
  addNumbers(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'],
    {slope: 1, intercept: 0, amplitude: 1, exponent: 1, offset: 0});
  addNumbers(['feComposite'], {k1: 0, k2: 0, k3: 0, k4: 0});
  addNumbers(['feConvolveMatrix'], {divisor: 1, bias: 0});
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
  props('svg').viewBox = {kind: 'rect', attr: 'viewBox'};
  ['svg', 'symbol', 'marker', 'pattern', 'view', 'image', 'feImage'].forEach(function (localName) {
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

  addStrings(['a'], {target: 'target', href: 'href'});
  addStrings(['script'], {href: 'href'});
  props('script').type = {kind: 'plain', attr: 'type'};
  addStrings(['image', 'use', 'feImage', 'linearGradient', 'radialGradient',
              'pattern', 'filter', 'textPath', 'animate', 'set',
              'animateMotion', 'animateTransform'], {href: 'href'});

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
  function parsePair(raw, spec) {
    var parser = spec.integer ? parseInteger : parseNumber;
    var defaults = [spec.defaultX, spec.defaultY];
    if (raw === null) return defaults;
    var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    if (text === '') return defaults;
    var parts = text.split(/[\s,]+/);
    if (parts.length > 2) return defaults;
    var first = parser(parts[0]);
    if (first === null) return defaults;
    if (parts.length === 1) return [first, first];
    var second = parser(parts[1]);
    if (second === null) return defaults;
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
          if (spec.kind === 'plain') {
            this.setAttribute(spec.attr, String(value));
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

  // Pair wrapper: reads one slot of a two-number content attribute.
  var PAIR_STATE = new WeakMap();
  var SVGAnimatedNumberPrototype = globalThis.__zipSvgAnimatedNumberPrototype;
  function pairValue(object) {
    var state = PAIR_STATE.get(object);
    var spec = state.spec;
    var raw = state.element.getAttribute(spec.attr);
    var pair = parsePair(raw, spec);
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
        get: function () { return pairValue(this); },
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
        get: function () { return pairValue(this); }
      });
      table[key] = object;
    }
    return table[key];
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
})();
"#;

/// Installs the SVG element interfaces in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG element interfaces")
}
