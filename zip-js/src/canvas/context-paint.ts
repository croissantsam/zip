// --- Gradients and patterns ---

function CanvasGradient() {
  throw new TypeError('Illegal constructor');
}

function measureArguments(args: ArrayLike<unknown>): number[] {
  var values = [];
  for (var i = 0; i < args.length; i++) {
    var value = Number(args[i]!);
    if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
    values.push(value);
  }
  return values;
}

defineMethod('createLinearGradient', function createLinearGradient(this: CanvasContextLike, x0: unknown, y0: unknown, x1: unknown, y1: unknown) {
  var values = measureArguments(arguments);
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'linear', x0: values[0]!, y0: values[1]!, x1: values[2]!, y1: values[3]!, stops: []
  });
  return gradient;
});

defineMethod('createRadialGradient', function createRadialGradient(this: CanvasContextLike, x0: unknown, y0: unknown, r0: unknown, x1: unknown, y1: unknown, r1: unknown) {
  var values = measureArguments(arguments);
  if (values[2]! < 0 || values[5]! < 0) throw domError('IndexSizeError', 'the radius is negative');
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'radial', x0: values[0]!, y0: values[1]!, r0: values[2]!,
    x1: values[3]!, y1: values[4]!, r1: values[5]!, stops: []
  });
  return gradient;
});

defineMethod('createConicGradient', function createConicGradient(this: CanvasContextLike, startAngle: unknown, x: unknown, y: unknown) {
  var values = measureArguments(arguments);
  var gradient = Object.create(CanvasGradient.prototype);
  GRADIENT_DATA.set(gradient, {
    kind: 'conic', start: values[0]!, x0: values[1]!, y0: values[2]!, stops: []
  });
  return gradient;
});

Object.defineProperty(CanvasGradient.prototype, 'addColorStop', {
  value: function addColorStop(this: object, offset: unknown, color: unknown) {
    var data = GRADIENT_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    var number = Number(offset);
    if (!isFinite(number)) throw new TypeError('the offset is not a finite number');
    if (number < 0 || number > 1) throw domError('IndexSizeError', 'the offset is out of range');
    var parsed = parseElementColor(String(color), null);
    if (parsed === null) throw domError('SyntaxError', 'the color is not valid');
    data.stops.push({ offset: number, color: parsed });
    data.stops.sort(function (a: PaintStop, b: PaintStop) { return a.offset - b.offset; });
  },
  writable: true,
  configurable: true
});

function CanvasPattern() {
  throw new TypeError('Illegal constructor');
}

function isImageSource(object: unknown): boolean {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas || object instanceof ImageBitmap) return true;
  if (object instanceof ImageData) return true;
  if (typeof (object as { getContext?: unknown }).getContext === 'function' && (object as { localName?: unknown }).localName === 'canvas') return true;
  var name = (object as { localName?: unknown }).localName;
  return name === 'img' || name === 'image' || name === 'video';
}

defineMethod('createPattern', function createPattern(this: CanvasContextLike, image: unknown, repetition?: unknown) {
  ensureSurface(this);
  if (!isImageSource(image)) throw new TypeError('the image is not an image source');
  var repeat = 'repeat';
  if (arguments.length >= 2 && repetition !== null) {
    var text = String(repetition);
    if (text === '') repeat = 'repeat';
    else if (text === 'repeat' || text === 'repeat-x' || text === 'repeat-y' || text === 'no-repeat') repeat = text;
    else throw domError('SyntaxError', 'the repetition is not valid');
  }
  var pattern = Object.create(CanvasPattern.prototype);
  var sourceKind = 'image';
  var image_ = null;
  var data = null;
  if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
    sourceKind = 'data';
    data = { width: image.width, height: image.height, data: image.data };
  } else if (isCanvasLike(image as CanvasOwner)) {
    if (hasOpenLayer(image as CanvasOwner)) {
      throw domError('InvalidStateError', 'the source canvas has an open layer');
    }
    var canvasSize = ownerSize(image as CanvasOwner);
    if (canvasSize[0]! === 0 || canvasSize[1]! === 0) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
    // The pattern keeps the pixels the canvas had when the pattern was made,
    // so a later resize or repaint does not change it.
    var canvasSnapshot = snapshotSource(image as CanvasOwner);
    if (canvasSnapshot === null) {
      throw domError('InvalidStateError', 'the source canvas is empty');
    }
    sourceKind = 'data';
    data = {
      width: canvasSnapshot.width, height: canvasSnapshot.height,
      data: canvasSnapshot.data
    };
  } else if (image instanceof ImageBitmap) {
    sourceKind = 'data';
    var info = IMAGEBITMAP_DATA.get(image);
    if (info === undefined || info.width === 0 || info.height === 0) {
      throw domError('InvalidStateError', 'the source bitmap is empty');
    }
    data = { width: info.width, height: info.height, data: info.data };
  } else {
    // An `img`, `image` or `video` element: the pattern keeps the pixels of the
    // element at the time the pattern was made.
    var elementEntry = elementImageEntry(image as CanvasOwner);
    if (elementEntry.status === 'broken') {
      throw domError('InvalidStateError', 'the source image could not be decoded');
    }
    if (elementEntry.status !== 'ready' || elementEntry.image!.width === 0 ||
        elementEntry.image!.height === 0) {
      return null;
    }
    sourceKind = 'data';
    data = {
      width: elementEntry.image!.width, height: elementEntry.image!.height,
      data: new Uint8ClampedArray(elementEntry.image!.data)
    };
  }
  PATTERN_DATA.set(pattern, {
    kind: sourceKind, image: image_, data: data, repetition: repeat, matrix: null
  });
  return pattern;
});

function matrixFromValue(value: unknown): number[] {
  if (value instanceof DOMMatrix) {
    return [value.a, value.b, value.c, value.d, value.e, value.f];
  }
  if (value === null || typeof value !== 'object') {
    throw new TypeError('the matrix is not an object');
  }
  var twoDimensional: number[] = [];
  var keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  var defaults = [1, 0, 0, 1, 0, 0];
  var has2d = false;
  for (var i = 0; i < keys.length; i++) {
    if ((value as Record<string, unknown>)[keys[i]!]! !== undefined) {
      has2d = true;
      twoDimensional.push(Number((value as Record<string, unknown>)[keys[i]!]!));
    } else {
      twoDimensional.push(defaults[i]!);
    }
  }
  var has3d = false;
  for (var row = 1; row <= 4; row++) {
    for (var column = 1; column <= 4; column++) {
      if ((value as Record<string, unknown>)['m' + row + column]! !== undefined) has3d = true;
    }
  }
  if (has2d && has3d) throw new TypeError('the matrix mixes two-dimensional and three-dimensional members');
  if (!has2d && has3d) {
    var m = [1, 0, 0, 1, 0, 0];
    var names = ['m11', 'm12', 'm21', 'm22', 'm41', 'm42'];
    var flat = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (var k = 0; k < names.length; k++) {
      if ((value as Record<string, unknown>)[names[k]!]! !== undefined) m[k] = Number((value as Record<string, unknown>)[names[k]!]!);
    }
    return m;
  }
  return twoDimensional;
}

Object.defineProperty(CanvasPattern.prototype, 'setTransform', {
  value: function setTransform(this: object, transform: unknown) {
    var data = PATTERN_DATA.get(this);
    if (data === undefined) throw new TypeError('Illegal invocation');
    data.matrix = matrixFromValue(transform);
  },
  writable: true,
  configurable: true
});

// --- ImageData ---

function ImageDataSettings(settings: unknown) {
  var colorSpace = 'srgb';
  var pixelFormat = 'rgba-unorm8';
  if (settings !== undefined && settings !== null) {
    if (typeof settings !== 'object') {
      throw new TypeError('the settings are not an object');
    }
    if ((settings as { colorSpace?: unknown }).colorSpace !== undefined) {
      colorSpace = String((settings as { colorSpace?: unknown }).colorSpace);
      if (colorSpace !== 'srgb' && colorSpace !== 'display-p3') {
        throw new TypeError('the color space is not valid');
      }
    }
    if ((settings as { pixelFormat?: unknown }).pixelFormat !== undefined) {
      pixelFormat = String((settings as { pixelFormat?: unknown }).pixelFormat);
      if (pixelFormat !== 'rgba-unorm8' && pixelFormat !== 'rgba-float16' &&
          pixelFormat !== 'rgba-unorm16') {
        throw new TypeError('the pixel format is not valid');
      }
    }
  }
  return { colorSpace: colorSpace, pixelFormat: pixelFormat };
}

function defineImageDataProperty(target: object, name: PropertyKey, value: unknown) {
  Object.defineProperty(target, name, {
    value: value, writable: false, enumerable: true, configurable: false
  });
}

function ImageData(this: object, first: unknown, second?: unknown, third?: unknown, fourth?: unknown) {
  if (!(this instanceof ImageData)) {
    throw new TypeError("Failed to construct 'ImageData': use new");
  }
  if (arguments.length === 0) {
    throw new TypeError("Failed to construct 'ImageData': 1 argument required");
  }
  var data, width, height, settings;
  var isData = first instanceof Uint8ClampedArray ||
    (typeof Float16Array === 'function' && first instanceof Float16Array);
  if (!isData) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    var numberWidth = Number(first);
    var numberHeight = Number(second);
    if (!isFinite(numberWidth) || !isFinite(numberHeight)) {
      // Non-finite numbers convert to zero through unsigned long.
      numberWidth = isFinite(numberWidth) ? numberWidth : 0;
      numberHeight = isFinite(numberHeight) ? numberHeight : 0;
    }
    width = toUnsignedLong(numberWidth);
    height = toUnsignedLong(numberHeight);
    settings = ImageDataSettings(third);
    if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
    if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
      throw new RangeError('the image is too large');
    }
    if (settings.pixelFormat === 'rgba-float16' && typeof Float16Array === 'function') {
      data = new Float16Array(width * height * 4);
    } else {
      data = new Uint8ClampedArray(width * height * 4);
    }
  } else {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    data = first;
    var heightValue = undefined;
    var settingsValue = undefined;
    if (arguments.length >= 4) {
      heightValue = third;
      settingsValue = fourth;
    } else if (arguments.length === 3) {
      if (third !== undefined && (third === null || typeof third === 'object')) {
        settingsValue = third;
      } else {
        heightValue = third;
      }
    }
    settings = ImageDataSettings(settingsValue);
    var expected = settings.pixelFormat === 'rgba-float16'
      ? (typeof Float16Array === 'function' ? Float16Array : Uint8ClampedArray)
      : Uint8ClampedArray;
    if (!(data instanceof expected)) {
      throw domError('InvalidStateError', 'the data array does not hold the pixel format');
    }
    width = toInteger(Number(second));
    if (width <= 0) throw domError('IndexSizeError', 'the width is zero');
    if (heightValue !== undefined) {
      height = toInteger(Number(heightValue));
      if (height <= 0) throw domError('IndexSizeError', 'the height is zero');
      if (data.length !== width * height * 4) {
        throw domError('IndexSizeError', 'the data length does not match the size');
      }
    } else {
      if (data.length === 0 || data.length % 4 !== 0) {
        throw domError('InvalidStateError', 'the data length is not a whole number of pixels');
      }
      if (data.length % (width * 4) !== 0) {
        throw domError('IndexSizeError', 'the data length does not match the width');
      }
      height = data.length / (width * 4);
    }
  }
  defineImageDataProperty(this, 'width', width);
  defineImageDataProperty(this, 'height', height);
  defineImageDataProperty(this, 'data', data);
  defineImageDataProperty(this, 'colorSpace', settings.colorSpace);
  defineImageDataProperty(this, 'pixelFormat', settings.pixelFormat);
}

function imageDataFrom(width: number, height: number, data: unknown, colorSpace?: string, pixelFormat?: string) {
  var image = Object.create(ImageData.prototype);
  defineImageDataProperty(image, 'width', width);
  defineImageDataProperty(image, 'height', height);
  defineImageDataProperty(image, 'data', data);
  defineImageDataProperty(image, 'colorSpace', colorSpace || 'srgb');
  defineImageDataProperty(image, 'pixelFormat', pixelFormat || 'rgba-unorm8');
  return image;
}

defineMethod('createImageData', function createImageData(first, second, third) {
  ensureSurface(this);
  if (first instanceof (ImageData as unknown as ImageSourceConstructor)) {
    var copySettings = ImageDataSettings(second);
    return imageDataFrom(
      first.width, first.height,
      new Uint8ClampedArray(first.width * first.height * 4),
      copySettings.colorSpace, copySettings.pixelFormat
    );
  }
  if (arguments.length < 2) throw new TypeError('2 arguments required');
  var firstNumber = Number(first);
  var secondNumber = Number(second);
  if (!isFinite(firstNumber) || !isFinite(secondNumber)) {
    throw new TypeError('the size is not a finite number');
  }
  var width = Math.abs(toInteger(firstNumber));
  var height = Math.abs(toInteger(secondNumber));
  if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
  if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
    throw new RangeError('the image is too large');
  }
  var settings = ImageDataSettings(third);
  return imageDataFrom(width, height, new Uint8ClampedArray(width * height * 4),
    settings.colorSpace, settings.pixelFormat);
});

defineMethod('getImageData', function getImageData(sx, sy, sw, sh, settings) {
  var data = ensureSurface(this);
  if (data.layer !== null && data.layer !== undefined) {
    throw domError('InvalidStateError', 'a layer is open');
  }
  if (data.surface.invalid) throw domError('InvalidStateError', 'the canvas is too large');
  if (data.surface.tainted) throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
  var values = [];
  for (var i = 0; i < 4; i++) {
    var value = Number(arguments[i]!);
    if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
    values.push(value);
  }
  var startX = toInteger(values[0]!);
  var startY = toInteger(values[1]!);
  var width = toInteger(values[2]!);
  var height = toInteger(values[3]!);
  if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
  if (width < 0) { startX += width; width = -width; }
  if (height < 0) { startY += height; height = -height; }
  if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
    throw new TypeError('the image is too large');
  }
  var options = ImageDataSettings(settings);
  var surface = data.surface;
  var bytes = new Uint8ClampedArray(width * height * 4);
  for (var y = 0; y < height; y++) {
    var sourceY = startY + y;
    if (sourceY < 0 || sourceY >= surface.height) continue;
    for (var x = 0; x < width; x++) {
      var sourceX = startX + x;
      if (sourceX < 0 || sourceX >= surface.width) continue;
      var from = (sourceY * surface.width + sourceX) * 4;
      var to = (y * width + x) * 4;
      bytes[to] = surface.data[from]!;
      bytes[to + 1] = surface.data[from + 1]!;
      bytes[to + 2] = surface.data[from + 2]!;
      bytes[to + 3] = surface.data[from + 3]!;
    }
  }
  return imageDataFrom(width, height, bytes, options.colorSpace, options.pixelFormat);
});

defineMethod('putImageData', function putImageData(image, dx, dy, dirtyX, dirtyY, dirtyWidth, dirtyHeight) {
  var data = ensureSurface(this);
  if (data.layer !== null && data.layer !== undefined) {
    throw domError('InvalidStateError', 'a layer is open');
  }
  if (data.surface.invalid) return;
  if (!(image instanceof (ImageData as unknown as ImageSourceConstructor))) throw new TypeError('the argument is not ImageData');
  if (arguments.length < 3) throw new TypeError('3 arguments required');
  function requireFinite(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) throw new TypeError('the argument is not a finite number');
    return toInteger(number);
  }
  function optional(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    return requireFinite(value);
  }
  var destX = requireFinite(dx);
  var destY = requireFinite(dy);
  var dirtyXValue = optional(dirtyX);
  var dirtyYValue = optional(dirtyY);
  var dirtyWidthValue = optional(dirtyWidth);
  var dirtyHeightValue = optional(dirtyHeight);
  var width = image.width, height = image.height;
  var x0 = 0, y0 = 0, x1 = width, y1 = height;
  if (dirtyXValue !== undefined || dirtyYValue !== undefined ||
      dirtyWidthValue !== undefined || dirtyHeightValue !== undefined) {
    var startX = dirtyXValue === undefined ? 0 : dirtyXValue;
    var startY = dirtyYValue === undefined ? 0 : dirtyYValue;
    var spanWidth = dirtyWidthValue === undefined ? width - startX : dirtyWidthValue;
    var spanHeight = dirtyHeightValue === undefined ? height - startY : dirtyHeightValue;
    if (spanWidth < 0) { startX += spanWidth; spanWidth = -spanWidth; }
    if (spanHeight < 0) { startY += spanHeight; spanHeight = -spanHeight; }
    x0 = Math.max(startX, 0);
    y0 = Math.max(startY, 0);
    x1 = Math.min(startX + spanWidth, width);
    y1 = Math.min(startY + spanHeight, height);
  }
  var surface = data.surface;
  for (var y = y0; y < y1; y++) {
    var targetY = destY + y;
    if (targetY < 0 || targetY >= surface.height) continue;
    for (var x = x0; x < x1; x++) {
      var targetX = destX + x;
      if (targetX < 0 || targetX >= surface.width) continue;
      var from = (y * width + x) * 4;
      var to = (targetY * surface.width + targetX) * 4;
      surface.data[to] = image.data[from]!;
      surface.data[to + 1] = image.data[from + 1]!;
      surface.data[to + 2] = image.data[from + 2]!;
      surface.data[to + 3] = image.data[from + 3]!;
    }
  }
});

