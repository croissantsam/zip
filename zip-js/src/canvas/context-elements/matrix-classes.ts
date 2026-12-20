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
  (globalThis as unknown as Record<string, unknown>).DOMMatrix = DOMMatrix;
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
  (globalThis as unknown as Record<string, unknown>).DOMMatrixReadOnly = DOMMatrixReadOnly;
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
  (globalThis as unknown as Record<string, unknown>).DOMPoint = DOMPoint;
}

if (typeof globalThis.createImageBitmap !== 'function') {
  (globalThis as unknown as Record<string, unknown>).createImageBitmap = function createImageBitmap(image) {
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
        var source: ImageSourceData | string | null = snapshotSource(image);
        var pixels = source !== null
          ? new Uint8ClampedArray((source as ImageSourceData).data)
          : new Uint8ClampedArray(size[0] * size[1] * 4);
        resolve(createImageBitmapInstance(size[0], size[1], pixels));
        return;
      }
      if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
        resolve(createImageBitmapInstance(image.width, image.height,
          new Uint8ClampedArray(image.data)));
        return;
      }
      if (image instanceof (ImageBitmap as unknown as ImageSourceConstructor)) {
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
        var source: ImageSourceData | string | null = null;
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

