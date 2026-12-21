// The 2D context of an OffscreenCanvas has its own interface, with the same
// members as the context of a canvas element but its own prototype.
function OffscreenCanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}
(function copyContextMembers() {
  var source = CanvasRenderingContext2D.prototype;
  var target = OffscreenCanvasRenderingContext2D.prototype;
  function copy(name: PropertyKey) {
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

(globalThis as unknown as Record<string, unknown>)['CanvasRenderingContext2D'] = CanvasRenderingContext2D;
(globalThis as unknown as Record<string, unknown>)['OffscreenCanvasRenderingContext2D'] = OffscreenCanvasRenderingContext2D;
(globalThis as unknown as Record<string, unknown>)['CanvasFilter'] = CanvasFilter;

function CSSRGB(this: { r: unknown; g: unknown; b: unknown; alpha: unknown }, red: unknown, green: unknown, blue: unknown, alpha: unknown) {
  if (!(this instanceof CSSRGB)) {
    throw new TypeError("Failed to construct 'CSSRGB': use new");
  }
  this.r = red;
  this.g = green;
  this.b = blue;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

function CSSHSL(this: { h: unknown; s: unknown; l: unknown; alpha: unknown }, hue: unknown, saturation: unknown, lightness: unknown, alpha: unknown) {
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
(globalThis as unknown as Record<string, unknown>)['CSSRGB'] = CSSRGB;
(globalThis as unknown as Record<string, unknown>)['CSSHSL'] = CSSHSL;
if (typeof globalThis.CSS === 'object' && globalThis.CSS !== null) {
  if (typeof globalThis.CSS.deg !== 'function') {
    (globalThis.CSS as unknown as Record<string, unknown>)['deg'] = function deg(value: unknown) { return { value: Number(value), unit: 'deg' }; };
  }
  if (typeof globalThis.CSS.percent !== 'function') {
    (globalThis.CSS as unknown as Record<string, unknown>)['percent'] = function percent(value: unknown) { return { value: Number(value), unit: '%' }; };
  }
}
(globalThis as unknown as Record<string, unknown>)['CanvasGradient'] = CanvasGradient;
(globalThis as unknown as Record<string, unknown>)['CanvasPattern'] = CanvasPattern;
(globalThis as unknown as Record<string, unknown>)['ImageData'] = ImageData;
(globalThis as unknown as Record<string, unknown>)['Path2D'] = Path2D;
(globalThis as unknown as Record<string, unknown>)['ImageBitmap'] = ImageBitmap;
(globalThis as unknown as Record<string, unknown>)['ImageBitmapRenderingContext'] = ImageBitmapRenderingContext;
(globalThis as unknown as Record<string, unknown>)['OffscreenCanvas'] = OffscreenCanvas;

function lockInterface(constructor: { prototype: unknown }, name: string) {
  Object.defineProperty(constructor, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  var prototype = constructor.prototype as Record<PropertyKey, unknown>;
  if (prototype[Symbol.toStringTag]! === undefined) {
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
    (Element.prototype as unknown as Record<PropertyKey, unknown>)[Symbol.toStringTag]! === undefined) {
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

