// --- HTMLCanvasElement methods and size ---

function canvasElementOf(value) {
  return value !== null && typeof value === 'object' && value.localName === 'canvas';
}

function installCanvasMethods(prototype) {
  Object.defineProperty(prototype, 'transferControlToOffscreen', {
    value: function transferControlToOffscreen() {
      if (!canvasElementOf(this)) return undefined;
      if (PLACEHOLDERS.has(this) || CONTEXTS.has(this) || BITMAP_CONTEXTS.has(this)) {
        throw domError('InvalidStateError', 'the canvas already has a context or placeholder');
      }
      var size = ownerSize(this);
      var offscreen = new OffscreenCanvas(size[0], size[1]);
      PLACEHOLDERS.set(this, offscreen);
      return offscreen;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'captureStream', {
    value: function captureStream(rate) {
      void rate;
      if (!canvasElementOf(this)) return undefined;
      return typeof globalThis.MediaStream === 'function'
        ? new globalThis.MediaStream() : null;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'getContext', {
    value: function getContext(type, options) {
      if (!canvasElementOf(this)) return undefined;
      return requestContext(this, type, options, arguments.length);
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'toDataURL', {
    value: function toDataURL(type, quality) {
      if (!canvasElementOf(this)) return undefined;
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var dataUrlContext = CONTEXTS.get(this);
      if (dataUrlContext && dataUrlContext.__zipData && dataUrlContext.__zipData.surface &&
          dataUrlContext.__zipData.surface.tainted) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var snapshot = surfaceSnapshot(this);
      var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
      void type;
      void quality;
      return 'data:image/png;base64,' + bytesToBase64(png);
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'toBlob', {
    value: function toBlob(callback, type, quality) {
      if (!canvasElementOf(this)) return undefined;
      if (typeof callback !== 'function') {
        throw new TypeError("Failed to execute 'toBlob': the callback is not a function");
      }
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var blobContext = CONTEXTS.get(this);
      if (blobContext && blobContext.__zipData && blobContext.__zipData.surface &&
          blobContext.__zipData.surface.tainted) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var owner = this;
      void type;
      void quality;
      Promise.resolve().then(function () {
        var blob = null;
        try {
          if (typeof globalThis.Blob === 'function') {
            var snapshot = surfaceSnapshot(owner);
            var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
            blob = new globalThis.Blob([png], { type: 'image/png' });
          }
        } catch (error) {
          blob = null;
        }
        callback(blob);
      });
      return undefined;
    },
    writable: true,
    configurable: true
  });
}

// The `width` and `height` accessors come from the HTML reflection table,
// which installs them on `Element.prototype` and reads the tag, so an element
// made by a creator inherits them through `HTMLCanvasElement.prototype`. The
// surface reads the attributes again and resets lazily when they change. A
// write through the property resets the context at once, even when the value
// stays the same, as the canvas standard says.
function installCanvasReset() {
  ['width', 'height'].forEach(function (name) {
    var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name);
    if (descriptor === undefined || typeof descriptor.set !== 'function') return;
    Object.defineProperty(Element.prototype, name, {
      configurable: true,
      enumerable: descriptor.enumerable === true,
      get: function () {
        return descriptor.get.call(this);
      },
      set: function (value) {
        if (canvasElementOf(this) && PLACEHOLDERS.has(this)) {
          throw domError('InvalidStateError', 'the canvas is a placeholder for an OffscreenCanvas');
        }
        descriptor.set.call(this, value);
        if (canvasElementOf(this)) resetOwnerContext(this);
      }
    });
  });
}
// WebIDL requires a TypeError when a call omits a required argument. The
// methods below read their arguments loosely, so the count check sits in
// front of them and covers every prototype that carries the method.
(function enforceRequiredArguments() {
  var required = {
    scale: 2, rotate: 1, translate: 2, transform: 6, setTransform: 6,
    createLinearGradient: 4, createRadialGradient: 6, createPattern: 2,
    clearRect: 4, fillRect: 4, strokeRect: 4, moveTo: 2, lineTo: 2,
    quadraticCurveTo: 4, bezierCurveTo: 6, arcTo: 5, rect: 4, arc: 5,
    isPointInPath: 2, drawFocusRing: 3, fillText: 3, strokeText: 3,
    measureText: 1, drawImage: 3, getImageData: 4,
    putImageData: 3, addColorStop: 2
  };
  function wrap(prototype) {
    for (var name in required) {
      var descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
      var original = descriptor.value;
      if (original.__zipRequiredArguments === true) continue;
      var count = required[name];
      var wrapped = (function (method, methodName, needed) {
        return function () {
          // setTransform() with no argument is the overload that resets the
          // transform; one to five arguments are not a valid overload.
          if (methodName === 'setTransform' && arguments.length === 0) {
            return method.apply(this, arguments);
          }
          if (arguments.length < needed) {
            throw new TypeError("Failed to execute '" + methodName + "': " + needed +
              ' arguments required, but only ' + arguments.length + ' present.');
          }
          return method.apply(this, arguments);
        };
      })(original, name, count);
      Object.defineProperty(wrapped, '__zipRequiredArguments', { value: true });
      Object.defineProperty(wrapped, 'length', { value: count, configurable: true });
      descriptor.value = wrapped;
      Object.defineProperty(prototype, name, descriptor);
    }
  }
  wrap(CanvasRenderingContext2D.prototype);
  wrap(CanvasGradient.prototype);
})();

if (typeof HTMLCanvasElement === 'function') {
  installCanvasMethods(HTMLCanvasElement.prototype);
}
installCanvasMethods(Element.prototype);
installCanvasReset();

// The 2D context of an OffscreenCanvas has its own interface, with the same
// members as the context of a canvas element but its own prototype.
function OffscreenCanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}
(function copyContextMembers() {
  var source = CanvasRenderingContext2D.prototype;
  var target = OffscreenCanvasRenderingContext2D.prototype;
  function copy(name) {
    if (name === 'constructor') return;
    var descriptor = Object.getOwnPropertyDescriptor(source, name);
    if (descriptor !== undefined) Object.defineProperty(target, name, descriptor);
  }
  Object.getOwnPropertyNames(source).forEach(copy);
  Object.getOwnPropertySymbols(source).forEach(copy);
  Object.defineProperty(target, Symbol.toStringTag, {
    value: 'OffscreenCanvasRenderingContext2D', configurable: true
  });
})();

globalThis.CanvasRenderingContext2D = CanvasRenderingContext2D;
globalThis.OffscreenCanvasRenderingContext2D = OffscreenCanvasRenderingContext2D;
globalThis.CanvasFilter = CanvasFilter;

function CSSRGB(red, green, blue, alpha) {
  if (!(this instanceof CSSRGB)) {
    throw new TypeError("Failed to construct 'CSSRGB': use new");
  }
  this.r = red;
  this.g = green;
  this.b = blue;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

function CSSHSL(hue, saturation, lightness, alpha) {
  if (!(this instanceof CSSHSL)) {
    throw new TypeError("Failed to construct 'CSSHSL': use new");
  }
  this.h = hue;
  this.s = saturation;
  this.l = lightness;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

Object.defineProperty(CSSRGB.prototype, Symbol.toStringTag, {
  value: 'CSSRGB', configurable: true
});
Object.defineProperty(CSSHSL.prototype, Symbol.toStringTag, {
  value: 'CSSHSL', configurable: true
});
globalThis.CSSRGB = CSSRGB;
globalThis.CSSHSL = CSSHSL;
if (typeof globalThis.CSS === 'object' && globalThis.CSS !== null) {
  if (typeof globalThis.CSS.deg !== 'function') {
    globalThis.CSS.deg = function deg(value) { return { value: Number(value), unit: 'deg' }; };
  }
  if (typeof globalThis.CSS.percent !== 'function') {
    globalThis.CSS.percent = function percent(value) { return { value: Number(value), unit: '%' }; };
  }
}
globalThis.CanvasGradient = CanvasGradient;
globalThis.CanvasPattern = CanvasPattern;
globalThis.ImageData = ImageData;
globalThis.Path2D = Path2D;
globalThis.ImageBitmap = ImageBitmap;
globalThis.ImageBitmapRenderingContext = ImageBitmapRenderingContext;
globalThis.OffscreenCanvas = OffscreenCanvas;

function lockInterface(constructor, name) {
  Object.defineProperty(constructor, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  var prototype = constructor.prototype;
  if (prototype[Symbol.toStringTag] === undefined) {
    Object.defineProperty(prototype, Symbol.toStringTag, {
      value: name, configurable: true, writable: false, enumerable: false
    });
  }
}
lockInterface(CanvasRenderingContext2D, 'CanvasRenderingContext2D');
lockInterface(OffscreenCanvasRenderingContext2D, 'OffscreenCanvasRenderingContext2D');
lockInterface(CanvasGradient, 'CanvasGradient');
lockInterface(CanvasPattern, 'CanvasPattern');
lockInterface(ImageData, 'ImageData');
lockInterface(Path2D, 'Path2D');
lockInterface(ImageBitmap, 'ImageBitmap');
lockInterface(ImageBitmapRenderingContext, 'ImageBitmapRenderingContext');
lockInterface(OffscreenCanvas, 'OffscreenCanvas');

// A parsed canvas keeps Element.prototype, so the interface tag comes from a
// getter there. Other elements still have no tag and keep [object Object].
if (typeof Element === 'function' && typeof Element.prototype === 'object' &&
    Element.prototype[Symbol.toStringTag] === undefined) {
  Object.defineProperty(Element.prototype, Symbol.toStringTag, {
    configurable: true,
    get: function () {
      if (this && this.nodeType === 1 && this.localName === 'canvas' &&
          this.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        return 'HTMLCanvasElement';
      }
      return undefined;
    }
  });
}

function cloneStructuredValue(value, seen, transferSet) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw domError('DataCloneError', 'the value cannot be cloned');
    }
    return value;
  }
  if (seen.has(value)) return seen.get(value);
  if (value instanceof OffscreenCanvas) {
    if (!transferSet.has(value) || DETACHED_OFFSCREENS.has(value)) {
      throw domError('DataCloneError', 'the OffscreenCanvas cannot be cloned');
    }
    var info = OFFSCREEN_DATA.get(value);
    var copy = new OffscreenCanvas(info.width, info.height);
    DETACHED_OFFSCREENS.add(value);
    seen.set(value, copy);
    var originalContext = CONTEXTS.get(value);
    if (originalContext !== undefined) {
      var originalData = originalContext.__zipData;
      if (originalData !== undefined) {
        var copied = newContext(copy, originalData.alpha !== false);
        var copiedData = ensureSurface(copied);
        copiedData.state = copyState(originalData.state);
        copiedData.matrix = originalData.matrix.slice();
        if (!copiedData.surface.invalid && !originalData.surface.invalid &&
            copiedData.surface.width === originalData.surface.width &&
            copiedData.surface.height === originalData.surface.height) {
          copiedData.surface.data.set(originalData.surface.data);
        }
      }
    }
    return copy;
  }
  if (value instanceof ImageBitmap) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(value);
    if (transferSet.has(value)) return value;
    if (bitmapInfo === undefined) throw domError('DataCloneError', 'the ImageBitmap cannot be cloned');
    return createImageBitmapInstance(bitmapInfo.width, bitmapInfo.height,
      new Uint8ClampedArray(bitmapInfo.data));
  }
  if (value instanceof ImageData) {
    return new ImageData(new Uint8ClampedArray(value.data), value.width, value.height);
  }
  if (value instanceof ArrayBuffer) {
    if (transferSet.has(value)) {
      if (typeof value.transfer === 'function') {
        try {
          return value.transfer(0);
        } catch (error) {}
      }
      try {
        Object.defineProperty(value, '__zipDetached', {
          value: true, configurable: true
        });
        Object.defineProperty(value, 'byteLength', {
          value: 0, configurable: true
        });
      } catch (error) {}
      return value;
    }
    return value.slice(0);
  }
  if (ArrayBuffer.isView(value)) {
    var buffer = value.buffer.slice(0);
    if (value instanceof DataView) {
      return new DataView(buffer, value.byteOffset, value.byteLength);
    }
    return new value.constructor(buffer, value.byteOffset, value.length);
  }
  if (value instanceof Date) return new Date(value.getTime());
  if (value instanceof RegExp) return new RegExp(value.source, value.flags);
  if (value instanceof Map) {
    var map = new Map();
    seen.set(value, map);
    value.forEach(function (item, key) {
      map.set(cloneStructuredValue(key, seen, transferSet), cloneStructuredValue(item, seen, transferSet));
    });
    return map;
  }
  if (value instanceof Set) {
    var set = new Set();
    seen.set(value, set);
    value.forEach(function (item) {
      set.add(cloneStructuredValue(item, seen, transferSet));
    });
    return set;
  }
  if (Array.isArray(value)) {
    var array = [];
    seen.set(value, array);
    for (var i = 0; i < value.length; i++) {
      array.push(cloneStructuredValue(value[i], seen, transferSet));
    }
    return array;
  }
  if (typeof value.getAttribute === 'function' && typeof value.localName === 'string') {
    throw domError('DataCloneError', 'a DOM node cannot be cloned');
  }
  var object = {};
  seen.set(value, object);
  for (var key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      object[key] = cloneStructuredValue(value[key], seen, transferSet);
    }
  }
  return object;
}

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = function structuredClone(value, options) {
    var transferSet = new Set();
    if (options !== undefined && options !== null && options.transfer !== undefined) {
      var list = options.transfer;
      if (list !== null && typeof list === 'object') {
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (transferSet.has(item)) {
            throw domError('DataCloneError', 'the transfer list holds a duplicate value');
          }
          if (!(item instanceof OffscreenCanvas) && !(item instanceof ImageBitmap) &&
              !(item instanceof ArrayBuffer)) {
            throw domError('DataCloneError', 'the value is not transferable');
          }
          transferSet.add(item);
        }
      }
    }
    var result = cloneStructuredValue(value, new Map(), transferSet);
    transferSet.forEach(function (item) {
      if (item instanceof ArrayBuffer && !(item.__zipDetached === true)) {
        if (typeof item.transfer === 'function') {
          try {
            item.transfer(0);
            return;
          } catch (error) {}
        }
        try {
          Object.defineProperty(item, '__zipDetached', {
            value: true, configurable: true
          });
          Object.defineProperty(item, 'byteLength', {
            value: 0, configurable: true
          });
        } catch (error) {}
      }
    });
    return result;
  };
}

function parseCssMatrix(value) {
  if (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) {
    if (value.length === 6) return [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3]), Number(value[4]), Number(value[5])];
    if (value.length === 16) return [Number(value[0]), Number(value[1]), Number(value[4]), Number(value[5]), Number(value[12]), Number(value[13])];
    throw new TypeError('the matrix array has the wrong length');
  }
  var text = String(value).trim();
  if (text === '' || text.toLowerCase() === 'none') return [1, 0, 0, 1, 0, 0];
  var matrix = [1, 0, 0, 1, 0, 0];
  function multiply(a, b) {
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5]
    ];
  }
  function length(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px)?$/i.exec(text);
    return match === null ? null : Number(match[1]);
  }
  function angle(text) {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var amount = Number(match[1]);
    var unit = (match[2] || 'deg').toLowerCase();
    if (unit === 'rad') return amount * 180 / Math.PI;
    if (unit === 'grad') return amount * 0.9;
    if (unit === 'turn') return amount * 360;
    return amount;
  }
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var match;
  var found = false;
  var rest = text;
  while ((match = pattern.exec(text)) !== null) {
    rest = rest.replace(match[0], '').trim();
    var name = match[1].toLowerCase();
    var args = match[2].trim().split(/[\s,]+/).filter(function (item) { return item !== ''; });
    var next = null;
    if (name === 'matrix' && args.length === 6) {
      var values = args.map(Number);
      if (values.every(isFinite)) next = values;
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      var tx = length(args[0]);
      var ty = args.length === 2 ? length(args[1]) : 0;
      if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
    } else if (name === 'translatex' && args.length === 1) {
      var txOnly = length(args[0]);
      if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
    } else if (name === 'translatey' && args.length === 1) {
      var tyOnly = length(args[0]);
      if (tyOnly !== null) next = [1, 0, 0, 1, 0, tyOnly];
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      var sx = Number(args[0]);
      var sy = args.length === 2 ? Number(args[1]) : sx;
      if (isFinite(sx) && isFinite(sy)) next = [sx, 0, 0, sy, 0, 0];
    } else if (name === 'scalex' && args.length === 1) {
      var sxOnly = Number(args[0]);
      if (isFinite(sxOnly)) next = [sxOnly, 0, 0, 1, 0, 0];
    } else if (name === 'scaley' && args.length === 1) {
      var syOnly = Number(args[0]);
      if (isFinite(syOnly)) next = [1, 0, 0, syOnly, 0, 0];
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      var deg = angle(args[0]);
      if (deg !== null) {
        var radians = deg * Math.PI / 180;
        var cos = Math.cos(radians), sin = Math.sin(radians);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          var cx = length(args[1]);
          var cy = length(args[2]);
          if (cx === null || cy === null) next = null;
          else next = multiply([1, 0, 0, 1, cx, cy], multiply(next, [1, 0, 0, 1, -cx, -cy]));
        }
      }
    } else if (name === 'skewx' && args.length === 1) {
      var ax = angle(args[0]);
      if (ax !== null) next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length === 1) {
      var ay = angle(args[0]);
      if (ay !== null) next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
    }
    if (next === null) throw new TypeError('the transform string is invalid');
    matrix = multiply(matrix, next);
    found = true;
  }
  if (!found || rest !== '') throw new TypeError('the transform string is invalid');
  return matrix;
}
function initMatrix(init) {
  if (typeof init === 'string' || Array.isArray(init) || init instanceof Float32Array || init instanceof Float64Array) {
    return parseCssMatrix(init);
  }
  return matrixFromValue(init);
}
if (typeof globalThis.DOMMatrix !== 'function') {
  function DOMMatrix(init) {
    if (!(this instanceof DOMMatrix)) {
      throw new TypeError("Failed to construct 'DOMMatrix': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]; this.b = m[1]; this.c = m[2];
    this.d = m[3]; this.e = m[4]; this.f = m[5];
    this.m11 = m[0]; this.m12 = m[1]; this.m21 = m[2]; this.m22 = m[3];
    this.m41 = m[4]; this.m42 = m[5];
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  }
  DOMMatrix.fromMatrix = function (other) {
    return new DOMMatrix(other);
  };
  DOMMatrix.fromFloat32Array = function (array) {
    return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
  };
  DOMMatrix.fromFloat64Array = function (array) {
    return new DOMMatrix([array[0], array[1], array[2], array[3], array[4], array[5]]);
  };
  DOMMatrix.prototype.toFloat32Array = function () {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrix.prototype.toFloat64Array = function () {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrix.prototype.toJSON = function () {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  DOMMatrix.prototype.translate = function (x, y) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, 0, 0, 1, Number(x) || 0, Number(y) || 0]));
  };
  DOMMatrix.prototype.scale = function (x, y) {
    var sx = Number(x), sy = y === undefined ? sx : Number(y);
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [sx, 0, 0, sy, 0, 0]));
  };
  DOMMatrix.prototype.inverse = function () {
    var inverse = matInverse([this.a, this.b, this.c, this.d, this.e, this.f]);
    if (inverse === null) return new DOMMatrix([0, 0, 0, 0, 0, 0]);
    return new DOMMatrix(inverse);
  };
  DOMMatrix.prototype.multiply = function (other) {
    var m = matrixFromValue(other);
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], m));
  };
  DOMMatrix.prototype.rotate = function (angle, originX, originY) {
    var radians = (Number(angle) || 0) * Math.PI / 180;
    var cos = Math.cos(radians), sin = Math.sin(radians);
    var rotation = [cos, sin, -sin, cos, 0, 0];
    if (originX !== undefined || originY !== undefined) {
      var cx = Number(originX) || 0, cy = Number(originY) || 0;
      rotation = matMultiply([1, 0, 0, 1, cx, cy],
        matMultiply(rotation, [1, 0, 0, 1, -cx, -cy]));
    }
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], rotation));
  };
  DOMMatrix.prototype.skewX = function (angle) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, 0, Math.tan((Number(angle) || 0) * Math.PI / 180), 1, 0, 0]));
  };
  DOMMatrix.prototype.skewY = function (angle) {
    return new DOMMatrix(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, Math.tan((Number(angle) || 0) * Math.PI / 180), 0, 1, 0, 0]));
  };
  Object.defineProperty(DOMMatrix, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  globalThis.DOMMatrix = DOMMatrix;
}
if (typeof globalThis.DOMMatrixReadOnly !== 'function') {
  function DOMMatrixReadOnly(init) {
    if (!(this instanceof DOMMatrixReadOnly)) {
      throw new TypeError("Failed to construct 'DOMMatrixReadOnly': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]; this.b = m[1]; this.c = m[2];
    this.d = m[3]; this.e = m[4]; this.f = m[5];
    this.m11 = m[0]; this.m12 = m[1]; this.m21 = m[2]; this.m22 = m[3];
    this.m41 = m[4]; this.m42 = m[5];
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  }
  DOMMatrixReadOnly.fromMatrix = function (other) { return new DOMMatrixReadOnly(other); };
  DOMMatrixReadOnly.fromFloat32Array = function (array) { return new DOMMatrixReadOnly(array); };
  DOMMatrixReadOnly.fromFloat64Array = function (array) { return new DOMMatrixReadOnly(array); };
  DOMMatrixReadOnly.prototype.toFloat32Array = function () {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrixReadOnly.prototype.toFloat64Array = function () {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  DOMMatrixReadOnly.prototype.toJSON = function () {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  DOMMatrixReadOnly.prototype.toString = function () {
    return 'matrix(' + [this.a, this.b, this.c, this.d, this.e, this.f].join(', ') + ')';
  };
  globalThis.DOMMatrixReadOnly = DOMMatrixReadOnly;
  if (typeof globalThis.DOMMatrix === 'function') {
    globalThis.DOMMatrix.prototype.toString = DOMMatrixReadOnly.prototype.toString;
  }
}

if (typeof globalThis.DOMPoint !== 'function') {
  function DOMPoint(x, y, z, w) {
    if (!(this instanceof DOMPoint)) {
      throw new TypeError("Failed to construct 'DOMPoint': use new");
    }
    this.x = x === undefined ? 0 : Number(x);
    this.y = y === undefined ? 0 : Number(y);
    this.z = z === undefined ? 0 : Number(z);
    this.w = w === undefined ? 1 : Number(w);
  }
  DOMPoint.fromPoint = function (other) {
    return new DOMPoint(other.x, other.y, other.z, other.w);
  };
  DOMPoint.prototype.toJSON = function () {
    return { x: this.x, y: this.y, z: this.z, w: this.w };
  };
  DOMPoint.prototype.matrixTransform = function (matrix) {
    if (arguments.length < 1) {
      throw new TypeError('matrixTransform needs 1 argument.');
    }
    if (matrix === null || typeof matrix !== 'object') {
      throw new TypeError('matrixTransform needs a matrix.');
    }
    var x = Number(this.x), y = Number(this.y);
    return new DOMPoint(
      x * Number(matrix.a) + y * Number(matrix.c) + Number(matrix.e),
      x * Number(matrix.b) + y * Number(matrix.d) + Number(matrix.f),
      this.z, this.w);
  };
  Object.defineProperty(DOMPoint, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  globalThis.DOMPoint = DOMPoint;
}

if (typeof globalThis.createImageBitmap !== 'function') {
  globalThis.createImageBitmap = function createImageBitmap(image) {
    return new Promise(function (resolve, reject) {
      if (image === null || image === undefined) {
        reject(new TypeError('the value is not an image source'));
        return;
      }
      if (isCanvasLike(image)) {
        if (hasOpenLayer(image)) {
          reject(domError('InvalidStateError', 'the source canvas has an open layer'));
          return;
        }
        var size = ownerSize(image);
        var source = snapshotSource(image);
        var pixels = source !== null
          ? new Uint8ClampedArray(source.data)
          : new Uint8ClampedArray(size[0] * size[1] * 4);
        resolve(createImageBitmapInstance(size[0], size[1], pixels));
        return;
      }
      if (image instanceof ImageData) {
        resolve(createImageBitmapInstance(image.width, image.height,
          new Uint8ClampedArray(image.data)));
        return;
      }
      if (image instanceof ImageBitmap) {
        var info = IMAGEBITMAP_DATA.get(image);
        resolve(createImageBitmapInstance(info.width, info.height,
          new Uint8ClampedArray(info.data)));
        return;
      }
      if (typeof image.arrayBuffer === 'function') {
        Promise.resolve(image.arrayBuffer()).then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          var decoded = decodeImageBytes(bytes);
          if (decoded === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          resolve(createImageBitmapInstance(decoded.width, decoded.height,
            new Uint8ClampedArray(decoded.data)));
        }, function (error) { reject(error); });
        return;
      }
      if (image.localName === 'img' || image.localName === 'image') {
        var cached = elementImageSource(image);
        if (cached !== null) {
          resolve(createImageBitmapInstance(cached.width, cached.height,
            new Uint8ClampedArray(cached.data)));
          return;
        }
        var source = null;
        try {
          source = typeof image.getAttribute === 'function' ? image.getAttribute('src') : null;
        } catch (error) { source = null; }
        if (typeof source !== 'string' || typeof globalThis.fetch !== 'function') {
          reject(new TypeError('the image is not loaded'));
          return;
        }
        globalThis.fetch(source).then(function (response) {
          if (!response.ok) throw new TypeError('the image could not be loaded');
          return response.arrayBuffer();
        }).then(function (buffer) {
          var decodedImage = decodeImageBytes(new Uint8Array(buffer));
          if (decodedImage === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          IMAGE_DATA.set(image, { src: source, status: 'ready', image: decodedImage });
          resolve(createImageBitmapInstance(decodedImage.width, decodedImage.height,
            new Uint8ClampedArray(decodedImage.data)));
        }, function (error) { reject(error); });
        return;
      }
      reject(new TypeError('the value is not an image source'));
    });
  };
}

try {
  if (typeof globalThis.Image !== 'function' && typeof globalThis.document === 'object' &&
      globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
    globalThis.Image = function Image(width, height) {
      var element = globalThis.document.createElement('img');
      if (width !== undefined) element.setAttribute('width', String(width));
      if (height !== undefined) element.setAttribute('height', String(height));
      return element;
    };
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  // The canvas text metrics know the test fonts by family name, so a face
  // that loads is enough for a page to use them.
  if (typeof globalThis.FontFace !== 'function') {
    function FontFace(family, source, descriptors) {
      if (!(this instanceof FontFace)) {
        throw new TypeError("Failed to construct 'FontFace': use new");
      }
      this.family = String(family);
      this.style = 'normal';
      this.weight = 'normal';
      this.stretch = 'normal';
      this.unicodeRange = 'U+0-10FFFF';
      this.variant = 'normal';
      this.featureSettings = 'normal';
      this.variationSettings = 'normal';
      this.display = 'auto';
      this.ascentOverride = 'normal';
      this.descentOverride = 'normal';
      this.lineGapOverride = 'normal';
      if (descriptors !== undefined && descriptors !== null && typeof descriptors === 'object') {
        var names = ['style', 'weight', 'stretch', 'unicodeRange', 'variant',
          'featureSettings', 'variationSettings', 'display', 'ascentOverride',
          'descentOverride', 'lineGapOverride'];
        for (var index = 0; index < names.length; index++) {
          var value = descriptors[names[index]];
          if (value !== undefined) this[names[index]] = String(value);
        }
      }
      this.status = 'unloaded';
      var face = this;
      var loaded = null;
      Object.defineProperty(this, 'loaded', {
        get: function () {
          if (loaded === null) loaded = face.load();
          return loaded;
        },
        configurable: true
      });
      Object.defineProperty(this, '__zipSource', {
        value: source === undefined || source === null ? '' : source,
        writable: true, configurable: true, enumerable: false
      });
    }
    FontFace.prototype.load = function () {
      this.status = 'loaded';
      return Promise.resolve(this);
    };
    Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
      value: 'FontFace', configurable: true
    });
    Object.defineProperty(FontFace.prototype, 'loaded', {
      get: function () { return Promise.resolve(this); }, configurable: true
    });
    globalThis.FontFace = FontFace;
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  if (typeof document === 'object' && document !== null && document.fonts === undefined) {
    document.fonts = {
      status: 'loaded',
      ready: Promise.resolve(),
      check: function () { return true; },
      load: function () { return Promise.resolve([]); },
      add: function () {},
      delete: function () { return false; },
      clear: function () {},
      addEventListener: function () {},
      removeEventListener: function () {},
      dispatchEvent: function () { return true; }
    };
  }
} catch (error) {
  // A document that refuses the font set keeps its own.
}
