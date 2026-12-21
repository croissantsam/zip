// --- HTMLCanvasElement methods and size ---

function canvasElementOf(value: unknown): boolean {
  return value !== null && typeof value === 'object' && (value as { localName?: unknown }).localName === 'canvas';
}

function installCanvasMethods(prototype: object) {
  Object.defineProperty(prototype, 'transferControlToOffscreen', {
    value: function transferControlToOffscreen(this: CanvasOwner) {
      if (!canvasElementOf(this)) return undefined;
      if (PLACEHOLDERS.has(this) || CONTEXTS.has(this) || BITMAP_CONTEXTS.has(this)) {
        throw domError('InvalidStateError', 'the canvas already has a context or placeholder');
      }
      var size = ownerSize(this);
      var offscreen = new (OffscreenCanvas as unknown as new (width: number, height: number) => CanvasOwner)(size[0]!, size[1]!);
      PLACEHOLDERS.set(this, offscreen);
      return offscreen;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'captureStream', {
    value: function captureStream(this: CanvasOwner, rate: unknown) {
      void rate;
      if (!canvasElementOf(this)) return undefined;
      return typeof globalThis.MediaStream === 'function'
        ? new globalThis.MediaStream() : null;
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'getContext', {
    value: function getContext(this: CanvasOwner, type: unknown, options: unknown) {
      if (!canvasElementOf(this)) return undefined;
      return requestContext(this, type, options, arguments.length);
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(prototype, 'toDataURL', {
    value: function toDataURL(this: CanvasOwner, type: unknown, quality: unknown) {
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
    value: function toBlob(this: CanvasOwner, callback: unknown, type: unknown, quality: unknown) {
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
            blob = new globalThis.Blob([png as unknown as BlobPart], { type: 'image/png' });
          }
        } catch (error) {
          blob = null;
        }
        (callback as (blob: unknown) => void)(blob);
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
        return descriptor!.get!.call(this);
      },
      set: function (value) {
        if (canvasElementOf(this) && PLACEHOLDERS.has(this)) {
          throw domError('InvalidStateError', 'the canvas is a placeholder for an OffscreenCanvas');
        }
        descriptor!.set!.call(this, value);
        if (canvasElementOf(this)) resetOwnerContext(this);
      }
    });
  });
}
// WebIDL requires a TypeError when a call omits a required argument. The
// methods below read their arguments loosely, so the count check sits in
// front of them and covers every prototype that carries the method.
(function enforceRequiredArguments() {
  var required: Record<string, number> = {
    scale: 2, rotate: 1, translate: 2, transform: 6, setTransform: 6,
    createLinearGradient: 4, createRadialGradient: 6, createPattern: 2,
    clearRect: 4, fillRect: 4, strokeRect: 4, moveTo: 2, lineTo: 2,
    quadraticCurveTo: 4, bezierCurveTo: 6, arcTo: 5, rect: 4, arc: 5,
    isPointInPath: 2, drawFocusRing: 3, fillText: 3, strokeText: 3,
    measureText: 1, drawImage: 3, getImageData: 4,
    putImageData: 3, addColorStop: 2
  };
  function wrap(prototype: object) {
    for (var name in required) {
      var descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
      var original = descriptor.value as Function & { __zipRequiredArguments?: boolean };
      if (original.__zipRequiredArguments === true) continue;
      var count = required[name]!;
      var wrapped = (function (method: Function, methodName: string, needed: number) {
        return function (this: unknown) {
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

