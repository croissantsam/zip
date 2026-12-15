//! `HTMLCanvasElement` and its 2D context.
//!
//! The feature-module contract is in [`super`]. The engine paints nothing for a
//! canvas, so this module gives the surface a page script reads: the size of
//! the element, a 2D context that records no pixel, and a `toDataURL` that
//! answers one small PNG. A test that compares two data URLs of the same canvas
//! passes, and a test that reads a pixel gets transparent black.
//!
//! A parsed element keeps `Element.prototype`, so the accessors live there and
//! check the tag, as the form accessors do. An element that a creator made
//! inherits them through `HTMLCanvasElement.prototype`.

use crate::ScriptError;
use v8::PinScope;

/// The canvas element and the 2D context.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipCanvasClasses === true) {
    return;
  }
  globalThis.__zipCanvasClasses = true;

  // One context per canvas, as the standard says.
  var CONTEXTS = new WeakMap();

  // A 1x1 transparent PNG, so `toDataURL` answers a decodable image.
  var PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  function CanvasRenderingContext2D() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CanvasRenderingContext2D.prototype, Symbol.toStringTag, {
    value: 'CanvasRenderingContext2D', configurable: true
  });

  function stateOf(context) {
    var state = context.__zipState;
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function accessor(name, fallback) {
    Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
      get: function () { return stateOf(this)[name]; },
      set: function (value) { stateOf(this)[name] = value === undefined ? fallback : value; },
      enumerable: true,
      configurable: true
    });
  }

  accessor('fillStyle', '#000000');
  accessor('strokeStyle', '#000000');
  accessor('lineWidth', 1);
  accessor('globalAlpha', 1);
  accessor('font', '10px sans-serif');
  accessor('textAlign', 'start');
  accessor('textBaseline', 'alphabetic');
  accessor('globalCompositeOperation', 'source-over');

  // The drawing calls record nothing: the engine has no raster surface here.
  var NOOP = [
    'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'rect',
    'fill', 'stroke', 'clip', 'fillRect', 'strokeRect', 'clearRect',
    'fillText', 'strokeText', 'drawImage', 'putImageData', 'save', 'restore',
    'translate', 'scale', 'rotate', 'setTransform', 'resetTransform',
    'createLinearGradient', 'createRadialGradient', 'createPattern'
  ];
  for (var index = 0; index < NOOP.length; index++) {
    (function (name) {
      Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
        value: function () {
          stateOf(this);
          if (name === 'createLinearGradient' || name === 'createRadialGradient') {
            return { addColorStop: function () {} };
          }
          if (name === 'createPattern') {
            return {};
          }
          return undefined;
        },
        writable: true,
        configurable: true
      });
    })(NOOP[index]);
  }

  Object.defineProperty(CanvasRenderingContext2D.prototype, 'measureText', {
    value: function measureText(text) {
      stateOf(this);
      var width = text === undefined ? 0 : String(text).length * 5;
      return { width: width, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 };
    },
    writable: true,
    configurable: true
  });

  // A read gives transparent black, which is what an empty canvas holds.
  Object.defineProperty(CanvasRenderingContext2D.prototype, 'getImageData', {
    value: function getImageData(x, y, width, height) {
      stateOf(this);
      var w = width === undefined ? 0 : Math.max(0, Math.floor(Number(width)));
      var h = height === undefined ? 0 : Math.max(0, Math.floor(Number(height)));
      return {
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4)
      };
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(CanvasRenderingContext2D.prototype, 'canvas', {
    get: function () { return stateOf(this).canvas; },
    enumerable: true,
    configurable: true
  });

  globalThis.CanvasRenderingContext2D = CanvasRenderingContext2D;

  function contextOf(canvas) {
    var context = CONTEXTS.get(canvas);
    if (context !== undefined) {
      return context;
    }
    context = Object.create(CanvasRenderingContext2D.prototype);
    Object.defineProperty(context, '__zipState', {
      value: { canvas: canvas, fillStyle: '#000000', strokeStyle: '#000000' },
      writable: false, enumerable: false, configurable: false
    });
    CONTEXTS.set(canvas, context);
    return context;
  }

  function isCanvas(element) {
    return element !== null && typeof element === 'object' &&
      element.localName === 'canvas';
  }

  // The size of the element: the attribute, or the default of the standard.
  function sizeOf(canvas, name, fallback) {
    var value = canvas.getAttribute(name);
    if (value === null) {
      return fallback;
    }
    var number = Number(value);
    return number >= 0 && number === Math.floor(number) ? number : fallback;
  }

  function installMethods(prototype) {
    Object.defineProperty(prototype, 'getContext', {
      value: function getContext(type) {
        if (!isCanvas(this)) {
          return undefined;
        }
        return type === '2d' ? contextOf(this) : null;
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(prototype, 'toDataURL', {
      value: function toDataURL() {
        if (!isCanvas(this)) {
          return undefined;
        }
        return 'data:image/png;base64,' + PNG;
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(prototype, 'toBlob', {
      value: function toBlob(callback) {
        if (!isCanvas(this)) {
          return undefined;
        }
        if (typeof callback === 'function') {
          callback(null);
        }
        return undefined;
      },
      writable: true,
      configurable: true
    });
  }

  // The size of a canvas lives on its own interface: an `input` of type image
  // carries a `width` and a `height` of its own on `Element.prototype`, and
  // this accessor would hide them.
  function installSize(prototype) {
    Object.defineProperty(prototype, 'width', {
      get: function () {
        if (!isCanvas(this)) return undefined;
        return sizeOf(this, 'width', 300);
      },
      set: function (value) {
        if (!isCanvas(this)) return;
        this.setAttribute('width', String(Math.max(0, Math.floor(Number(value) || 0))));
      },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(prototype, 'height', {
      get: function () {
        if (!isCanvas(this)) return undefined;
        return sizeOf(this, 'height', 150);
      },
      set: function (value) {
        if (!isCanvas(this)) return;
        this.setAttribute('height', String(Math.max(0, Math.floor(Number(value) || 0))));
      },
      enumerable: true,
      configurable: true
    });
  }

  if (typeof HTMLCanvasElement === 'function') {
    installMethods(HTMLCanvasElement.prototype);
    installSize(HTMLCanvasElement.prototype);
  }
  // A parsed element keeps `Element.prototype`, so the same methods go there
  // and check the tag. The size stays on the interface of a canvas, so the
  // `width` of an image input keeps its own accessor.
  installMethods(Element.prototype);
})();
"#;

/// Installs the canvas element and its 2D context into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the canvas".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}
