// --- ImageBitmap and OffscreenCanvas ---

function ImageBitmap() {
  throw new TypeError('Illegal constructor');
}

function ImageBitmapRenderingContext() {
  throw new TypeError('Illegal constructor');
}

function newBitmapRenderingContext(owner: CanvasOwner): CanvasContextLike {
  var ctx = Object.create(ImageBitmapRenderingContext.prototype);
  var data = { owner: owner, bitmap: null };
  BITMAP_DATA.set(ctx, data);
  BITMAP_CONTEXTS.set(owner, ctx);
  return ctx;
}

Object.defineProperty(ImageBitmapRenderingContext.prototype, 'canvas', {
  get: function () {
    var data = BITMAP_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    return data.owner;
  },
  enumerable: true,
  configurable: true
});

Object.defineProperty(ImageBitmapRenderingContext.prototype, 'transferFromImageBitmap', {
  value: function transferFromImageBitmap(this: object, bitmap: unknown) {
    var data = BITMAP_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'transferFromImageBitmap': 1 argument required");
    }
    if (bitmap !== null && !(bitmap instanceof ImageBitmap)) {
      throw new TypeError('the image bitmap is not an ImageBitmap');
    }
    if (bitmap !== null && IMAGEBITMAP_DATA.get(bitmap) === undefined) {
      throw domError('InvalidStateError', 'the image bitmap is closed');
    }
    data.bitmap = bitmap;
  },
  writable: true,
  configurable: true
});

function createImageBitmapInstance(width: number, height: number, data: Uint8ClampedArray) {
  var bitmap = Object.create(ImageBitmap.prototype);
  var info = { width: width, height: height, data: data };
  IMAGEBITMAP_DATA.set(bitmap, info);
  Object.defineProperty(bitmap, 'width', { value: width, enumerable: true, configurable: true });
  Object.defineProperty(bitmap, 'height', { value: height, enumerable: true, configurable: true });
  return bitmap;
}

Object.defineProperty(ImageBitmap.prototype, 'close', {
  value: function close() {},
  writable: true,
  configurable: true
});

function OffscreenCanvas(this: Record<string, unknown>, width: unknown, height: unknown) {
  if (!(this instanceof OffscreenCanvas)) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': use new");
  }
  if (arguments.length < 2) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': 2 arguments required");
  }
  OFFSCREEN_DATA.set(this, {
    width: enforcedUnsignedLong(width, 'width'),
    height: enforcedUnsignedLong(height, 'height')
  });
  Object.defineProperty(this, '__zipOffscreen', { value: true });
}

Object.defineProperty(OffscreenCanvas.prototype, 'width', {
  get: function (this: CanvasOwner) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) return 0;
    return info.width;
  },
  set: function (this: CanvasOwner, value: unknown) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    info.width = enforcedUnsignedLong(value, 'width');
    resetOwnerContext(this);
  },
  enumerable: true,
  configurable: true
});

// An IDL unsigned long with [EnforceRange]: out-of-range and non-finite values
// throw a TypeError, and a finite value is truncated toward zero.
function enforcedUnsignedLong(value: unknown, name: string): number {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the ' + name + ' is out of range');
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  if (number < 0 || number > 4294967295) {
    throw new TypeError('the ' + name + ' is out of range');
  }
  return number;
}

Object.defineProperty(OffscreenCanvas.prototype, 'height', {
  get: function (this: CanvasOwner) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) return 0;
    return info.height;
  },
  set: function (this: CanvasOwner, value: unknown) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    info.height = enforcedUnsignedLong(value, 'height');
    resetOwnerContext(this);
  },
  enumerable: true,
  configurable: true
});

function resetOwnerContext(owner: CanvasOwner) {
  var bitmap = BITMAP_CONTEXTS.get(owner);
  if (bitmap !== undefined) {
    var bitmapData = BITMAP_DATA.get(bitmap);
    if (bitmapData !== undefined) bitmapData.bitmap = null;
    return;
  }
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return;
  var data = CONTEXT_DATA_OF(ctx);
  var size = ownerSize(owner);
  resetCanvasState(data, size[0]!, size[1]!);
  data.stack = [];
}

function bitmapPresentation(owner: CanvasOwner): SurfaceData | null {
  var ctx = BITMAP_CONTEXTS.get(owner);
  if (ctx === undefined) return null;
  var data = BITMAP_DATA.get(ctx);
  var size = ownerSize(owner);
  if (data !== undefined && data.bitmap !== null) {
    var info = IMAGEBITMAP_DATA.get(data.bitmap);
    if (info !== undefined) {
      return { width: info.width, height: info.height, data: info.data };
    }
  }
  if (size[0]! < 0 || size[1]! < 0) return null;
  var blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
  return { width: size[0]!, height: size[1]!, data: blank };
}

function CONTEXT_DATA_OF(ctx: CanvasContextLike): CanvasData { return ctx.__zipData as CanvasData; }

Object.defineProperty(OffscreenCanvas.prototype, 'getContext', {
  value: function getContext(this: CanvasOwner, type: unknown, options: unknown) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    return requestContext(this, type, options, arguments.length, true);
  },
  writable: true,
  configurable: true
});

Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {
  value: function transferToImageBitmap() {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (DETACHED_OFFSCREENS.has(this)) {
      throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
    }
    if (hasOpenLayer(this)) {
      throw domError('InvalidStateError', 'a layer is open');
    }
    var ctx = CONTEXTS.get(this);
    if (ctx === undefined) {
      throw domError('InvalidStateError', 'the canvas has no context');
    }
    var width = info.width, height = info.height;
    if (width > 32767 || height > 32767 || width * height > 16777216) {
      return createImageBitmapInstance(0, 0, new Uint8ClampedArray(0));
    }
    var pixels = new Uint8ClampedArray(width * height * 4);
    var data = ensureSurface(ctx);
    if (!data.surface.invalid) pixels.set(data.surface.data);
    // Transfer keeps the context state and clears the bitmap to the canvas
    // clear color (transparent black, or opaque black when alpha is off).
    var surfaceBytes = data.surface.data;
    surfaceBytes.fill(0);
    if (data.alpha === false) {
      for (var byte = 3; byte < surfaceBytes.length; byte += 4) surfaceBytes[byte] = 255;
    }
    return createImageBitmapInstance(width, height, pixels);
  },
  writable: true,
  configurable: true
});

function surfaceSnapshot(owner: CanvasOwner): SurfaceData {
  var size = ownerSize(owner);
  var ctx = CONTEXTS.get(owner);
  if (ctx !== undefined) {
    var data = ensureSurface(ctx);
    if (!data.surface.invalid && data.surface.width === size[0]! && data.surface.height === size[1]!) {
      return {
        width: data.surface.width, height: data.surface.height,
        data: data.surface.data
      };
    }
  }
  var presented = bitmapPresentation(owner);
  if (presented !== null) {
    return { width: presented.width, height: presented.height, data: presented.data };
  }
  var blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
  if (ctx === undefined && size[0]! * size[1]! <= 16777216) {
    var probe = contextDataFor(owner);
    if (probe === undefined) {
      blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
    }
  }
  return { width: size[0]!, height: size[1]!, data: blank };
}

function contextDataFor(owner: CanvasOwner): CanvasData | undefined {
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return undefined;
  return contextData(ctx);
}

Object.defineProperty(OffscreenCanvas.prototype, 'convertToBlob', {
  value: function convertToBlob(this: CanvasOwner, options?: { type?: unknown } | null) {
    var info = OFFSCREEN_DATA.get(this);
    if (info === undefined) throw new TypeError('Illegal invocation');
    if (hasOpenLayer(this)) {
      return Promise.reject(domError('InvalidStateError', 'a layer is open'));
    }
    var type = options !== undefined && options !== null && options.type !== undefined
      ? String(options.type).toLowerCase() : 'image/png';
    if (type !== 'image/png') type = 'image/png';
    var snapshot = surfaceSnapshot(this);
    var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
    if (typeof globalThis.Blob !== 'function') {
      return Promise.reject(domError('NotSupportedError', 'no Blob constructor'));
    }
    return Promise.resolve(new globalThis.Blob([png as unknown as BlobPart], { type: type }));
  },
  writable: true,
  configurable: true
});

