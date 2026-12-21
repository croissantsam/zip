function cloneStructuredValue(value: unknown, seen: WeakMap<object, unknown>, transferSet: WeakSet<object>): unknown {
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
    var copy = new (OffscreenCanvas as unknown as new (width: number, height: number) => object)(info.width, info.height);
    DETACHED_OFFSCREENS.add(value);
    seen.set(value, copy);
    var originalContext = CONTEXTS.get(value);
    if (originalContext !== undefined) {
      var originalData = originalContext.__zipData;
      if (originalData !== undefined) {
        var copied = newContext(copy as unknown as CanvasOwner, originalData.alpha !== false);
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
  if (value instanceof (ImageData as unknown as ImageSourceConstructor)) {
    return new (ImageData as unknown as new (data: Uint8ClampedArray, width: number, height: number) => object)(new Uint8ClampedArray(value.data), value.width, value.height);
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
    return new (value.constructor as unknown as new (buffer: ArrayBufferLike, byteOffset: number, length: number) => object)(
      buffer, value.byteOffset, (value as unknown as { length: number }).length);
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
    var array: unknown[] = [];
    seen.set(value, array);
    for (var i = 0; i < value.length; i++) {
      array.push(cloneStructuredValue(value[i]!, seen, transferSet));
    }
    return array;
  }
  if (typeof (value as { getAttribute?: unknown }).getAttribute === 'function' && typeof (value as { localName?: unknown }).localName === 'string') {
    throw domError('DataCloneError', 'a DOM node cannot be cloned');
  }
  var object: Record<string, unknown> = {};
  seen.set(value, object);
  for (var key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      object[key] = cloneStructuredValue((value as Record<string, unknown>)[key]!, seen, transferSet);
    }
  }
  return object;
}

if (typeof globalThis.structuredClone !== 'function') {
  (globalThis as unknown as Record<string, unknown>)['structuredClone'] = function structuredClone(value: unknown, options?: { transfer?: unknown } | null) {
    var transferSet = new Set();
    if (options !== undefined && options !== null && options.transfer !== undefined) {
      var list = options.transfer;
      if (list !== null && typeof list === 'object') {
        for (var i = 0; i < (list as ArrayLike<unknown>).length; i++) {
          var item = (list as ArrayLike<unknown>)[i]!;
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
      if (item instanceof ArrayBuffer &&
          !((item as unknown as { __zipDetached?: unknown }).__zipDetached === true)) {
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

