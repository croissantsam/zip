interface MatrixValues {
  a: number; b: number; c: number; d: number; e: number; f: number;
  m11: number; m12: number; m13: number; m14: number;
  m21: number; m22: number; m23: number; m24: number;
  m31: number; m32: number; m33: number; m34: number;
  m41: number; m42: number; m43: number; m44: number;
  is2D: boolean; isIdentity: boolean;
}
type MatrixCtor = new (init?: unknown) => MatrixValues;

function initMatrix(init: unknown): number[] {
  if (typeof init === 'string' || Array.isArray(init) || init instanceof Float32Array || init instanceof Float64Array) {
    return parseCssMatrix(init);
  }
  return matrixFromValue(init);
}
if (typeof globalThis.DOMMatrix !== 'function') {
  function DOMMatrix(this: MatrixValues, init: unknown) {
    if (!(this instanceof DOMMatrix)) {
      throw new TypeError("Failed to construct 'DOMMatrix': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]!; this.b = m[1]!; this.c = m[2]!;
    this.d = m[3]!; this.e = m[4]!; this.f = m[5]!;
    this.m11 = m[0]!; this.m12 = m[1]!; this.m21 = m[2]!; this.m22 = m[3]!;
    this.m41 = m[4]!; this.m42 = m[5]!;
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0]! === 1 && m[1]! === 0 && m[2]! === 0 && m[3]! === 1 && m[4]! === 0 && m[5]! === 0;
  }
  (DOMMatrix as unknown as Record<string, unknown>)['fromMatrix'] = function (other: unknown) {
    return new (DOMMatrix as unknown as MatrixCtor)(other);
  };
  (DOMMatrix as unknown as Record<string, unknown>)['fromFloat32Array'] = function (array: ArrayLike<number>) {
    return new (DOMMatrix as unknown as MatrixCtor)([array[0]!, array[1]!, array[2]!, array[3]!, array[4]!, array[5]!]);
  };
  (DOMMatrix as unknown as Record<string, unknown>)['fromFloat64Array'] = function (array: ArrayLike<number>) {
    return new (DOMMatrix as unknown as MatrixCtor)([array[0]!, array[1]!, array[2]!, array[3]!, array[4]!, array[5]!]);
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['toFloat32Array'] = function (this: MatrixValues) {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['toFloat64Array'] = function (this: MatrixValues) {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['toJSON'] = function (this: MatrixValues) {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['translate'] = function (this: MatrixValues, x: unknown, y: unknown) {
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [1, 0, 0, 1, Number(x) || 0, Number(y) || 0]));
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['scale'] = function (this: MatrixValues, x: unknown, y: unknown) {
    var sx = Number(x), sy = y === undefined ? sx : Number(y);
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [sx, 0, 0, sy, 0, 0]));
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['inverse'] = function (this: MatrixValues) {
    var inverse = matInverse([this.a, this.b, this.c, this.d, this.e, this.f]);
    if (inverse === null) return new (DOMMatrix as unknown as MatrixCtor)([0, 0, 0, 0, 0, 0]);
    return new (DOMMatrix as unknown as MatrixCtor)(inverse);
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['multiply'] = function (this: MatrixValues, other: unknown) {
    var m = matrixFromValue(other);
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], m));
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['rotate'] = function (this: MatrixValues, angle: unknown, originX: unknown, originY: unknown) {
    var radians = (Number(angle) || 0) * Math.PI / 180;
    var cos = Math.cos(radians), sin = Math.sin(radians);
    var rotation = [cos, sin, -sin, cos, 0, 0];
    if (originX !== undefined || originY !== undefined) {
      var cx = Number(originX) || 0, cy = Number(originY) || 0;
      rotation = matMultiply([1, 0, 0, 1, cx, cy],
        matMultiply(rotation, [1, 0, 0, 1, -cx, -cy]));
    }
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], rotation));
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['skewX'] = function (this: MatrixValues, angle: unknown) {
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, 0, Math.tan((Number(angle) || 0) * Math.PI / 180), 1, 0, 0]));
  };
  (DOMMatrix.prototype as unknown as Record<string, unknown>)['skewY'] = function (this: MatrixValues, angle: unknown) {
    return new (DOMMatrix as unknown as MatrixCtor)(matMultiply([this.a, this.b, this.c, this.d, this.e, this.f],
      [1, Math.tan((Number(angle) || 0) * Math.PI / 180), 0, 1, 0, 0]));
  };
  Object.defineProperty(DOMMatrix, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  (globalThis as unknown as Record<string, unknown>)['DOMMatrix'] = DOMMatrix;
}
if (typeof globalThis.DOMMatrixReadOnly !== 'function') {
  function DOMMatrixReadOnly(this: MatrixValues, init: unknown) {
    if (!(this instanceof DOMMatrixReadOnly)) {
      throw new TypeError("Failed to construct 'DOMMatrixReadOnly': use new");
    }
    var m = [1, 0, 0, 1, 0, 0];
    if (init !== undefined) m = initMatrix(init);
    this.a = m[0]!; this.b = m[1]!; this.c = m[2]!;
    this.d = m[3]!; this.e = m[4]!; this.f = m[5]!;
    this.m11 = m[0]!; this.m12 = m[1]!; this.m21 = m[2]!; this.m22 = m[3]!;
    this.m41 = m[4]!; this.m42 = m[5]!;
    this.m13 = 0; this.m14 = 0; this.m23 = 0; this.m24 = 0;
    this.m31 = 0; this.m32 = 0; this.m33 = 1; this.m34 = 0;
    this.m43 = 0; this.m44 = 1;
    this.is2D = true;
    this.isIdentity = m[0]! === 1 && m[1]! === 0 && m[2]! === 0 && m[3]! === 1 && m[4]! === 0 && m[5]! === 0;
  }
  (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromMatrix'] = function (other: unknown) { return new (DOMMatrixReadOnly as unknown as MatrixCtor)(other); };
  (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromFloat32Array'] = function (array: unknown) { return new (DOMMatrixReadOnly as unknown as MatrixCtor)(array); };
  (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromFloat64Array'] = function (array: unknown) { return new (DOMMatrixReadOnly as unknown as MatrixCtor)(array); };
  (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toFloat32Array'] = function (this: MatrixValues) {
    return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toFloat64Array'] = function (this: MatrixValues) {
    return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
  };
  (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toJSON'] = function (this: MatrixValues) {
    return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
  };
  (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toString'] = function (this: MatrixValues) {
    return 'matrix(' + [this.a, this.b, this.c, this.d, this.e, this.f].join(', ') + ')';
  };
  (globalThis as unknown as Record<string, unknown>)['DOMMatrixReadOnly'] = DOMMatrixReadOnly;
  if (typeof globalThis.DOMMatrix === 'function') {
    (globalThis.DOMMatrix.prototype as unknown as Record<string, unknown>)['toString'] = (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toString'];
  }
}

interface PointValues { x: number; y: number; z: number; w: number; }
type PointCtor = new (x?: unknown, y?: unknown, z?: unknown, w?: unknown) => PointValues;

if (typeof globalThis.DOMPoint !== 'function') {
  function DOMPoint(this: PointValues, x: unknown, y: unknown, z: unknown, w: unknown) {
    if (!(this instanceof DOMPoint)) {
      throw new TypeError("Failed to construct 'DOMPoint': use new");
    }
    this.x = x === undefined ? 0 : Number(x);
    this.y = y === undefined ? 0 : Number(y);
    this.z = z === undefined ? 0 : Number(z);
    this.w = w === undefined ? 1 : Number(w);
  }
  (DOMPoint as unknown as Record<string, unknown>)['fromPoint'] = function (other: PointValues) {
    return new (DOMPoint as unknown as PointCtor)(other.x, other.y, other.z, other.w);
  };
  (DOMPoint.prototype as unknown as Record<string, unknown>)['toJSON'] = function (this: PointValues) {
    return { x: this.x, y: this.y, z: this.z, w: this.w };
  };
  (DOMPoint.prototype as unknown as Record<string, unknown>)['matrixTransform'] = function (this: PointValues, matrix: unknown) {
    if (arguments.length < 1) {
      throw new TypeError('matrixTransform needs 1 argument.');
    }
    if (matrix === null || typeof matrix !== 'object') {
      throw new TypeError('matrixTransform needs a matrix.');
    }
    var x = Number(this.x), y = Number(this.y);
    return new (DOMPoint as unknown as PointCtor)(
      x * Number((matrix as { a?: unknown }).a) + y * Number((matrix as { c?: unknown }).c) + Number((matrix as { e?: unknown }).e),
      x * Number((matrix as { b?: unknown }).b) + y * Number((matrix as { d?: unknown }).d) + Number((matrix as { f?: unknown }).f),
      this.z, this.w);
  };
  Object.defineProperty(DOMPoint, 'prototype', {
    writable: false, enumerable: false, configurable: false
  });
  (globalThis as unknown as Record<string, unknown>)['DOMPoint'] = DOMPoint;
}

if (typeof globalThis.createImageBitmap !== 'function') {
  (globalThis as unknown as Record<string, unknown>)['createImageBitmap'] = function createImageBitmap(image: unknown) {
    return new Promise(function (resolve, reject) {
      if (image === null || image === undefined) {
        reject(new TypeError('the value is not an image source'));
        return;
      }
      if (isCanvasLike(image as CanvasOwner)) {
        if (hasOpenLayer(image as CanvasOwner)) {
          reject(domError('InvalidStateError', 'the source canvas has an open layer'));
          return;
        }
        var size = ownerSize(image as CanvasOwner);
        var source: ImageSourceData | string | null = snapshotSource(image);
        var pixels = source !== null
          ? new Uint8ClampedArray((source as ImageSourceData).data)
          : new Uint8ClampedArray(size[0]! * size[1]! * 4);
        resolve(createImageBitmapInstance(size[0]!, size[1]!, pixels));
        return;
      }
      if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
        resolve(createImageBitmapInstance(image.width, image.height,
          new Uint8ClampedArray(image.data)));
        return;
      }
      if (image instanceof (ImageBitmap as unknown as ImageSourceConstructor)) {
        var info = IMAGEBITMAP_DATA.get(image) as ImageSourceData;
        resolve(createImageBitmapInstance(info.width, info.height,
          new Uint8ClampedArray(info.data)));
        return;
      }
      if (typeof (image as { arrayBuffer?: unknown }).arrayBuffer === 'function') {
        Promise.resolve((image as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer()).then(function (buffer: ArrayBuffer) {
          var bytes = new Uint8Array(buffer);
          var decoded = decodeImageBytes(bytes);
          if (decoded === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          resolve(createImageBitmapInstance(decoded.width, decoded.height,
            new Uint8ClampedArray(decoded.data)));
        }, function (error: unknown) { reject(error); });
        return;
      }
      if ((image as CanvasOwner).localName === 'img' || (image as CanvasOwner).localName === 'image') {
        var cached = elementImageSource(image as CanvasOwner);
        if (cached !== null) {
          resolve(createImageBitmapInstance(cached.width, cached.height,
            new Uint8ClampedArray(cached.data)));
          return;
        }
        var fetchedSource: ImageSourceData | string | null = null;
        try {
          fetchedSource = typeof (image as CanvasOwner).getAttribute === 'function' ? (image as CanvasOwner).getAttribute('src') : null;
        } catch (error) { fetchedSource = null; }
        if (typeof fetchedSource !== 'string' || typeof globalThis.fetch !== 'function') {
          reject(new TypeError('the image is not loaded'));
          return;
        }
        globalThis.fetch(fetchedSource).then(function (response) {
          if (!response.ok) throw new TypeError('the image could not be loaded');
          return response.arrayBuffer();
        }).then(function (buffer: ArrayBuffer) {
          var decodedImage = decodeImageBytes(new Uint8Array(buffer));
          if (decodedImage === null) {
            reject(domError('InvalidStateError', 'the source image could not be decoded'));
            return;
          }
          IMAGE_DATA.set(image, { src: fetchedSource, status: 'ready', image: decodedImage });
          resolve(createImageBitmapInstance(decodedImage.width, decodedImage.height,
            new Uint8ClampedArray(decodedImage.data)));
        }, function (error: unknown) { reject(error); });
        return;
      }
      reject(new TypeError('the value is not an image source'));
    });
  };
}

