import { parseColor } from './color-parse';
import { inflateZlib, pngSamplesToRgba, readU32, unfilterRows } from './image-inflate';
import type { PngInfo } from './image-inflate';

export function decodePng(bytes: Uint8Array) {
  if (
    bytes.length < 8 ||
    bytes[0]! !== 137 ||
    bytes[1]! !== 80 ||
    bytes[2]! !== 78 ||
    bytes[3]! !== 71 ||
    bytes[4]! !== 13 ||
    bytes[5]! !== 10 ||
    bytes[6]! !== 26 ||
    bytes[7]! !== 10
  ) {
    throw new Error('not a PNG image');
  }
  var pos = 8;
  var width = 0,
    height = 0,
    bitDepth = 0,
    colorType = 0,
    interlace = 0;
  var palette = null,
    trns = null;
  var idat = [];
  var idatLength = 0;
  while (pos + 8 <= bytes.length) {
    var length = readU32(bytes, pos);
    var type = String.fromCharCode(
      bytes[pos + 4]!,
      bytes[pos + 5]!,
      bytes[pos + 6]!,
      bytes[pos + 7]!,
    );
    var start = pos + 8;
    if (start + length + 4 > bytes.length) throw new Error('truncated PNG chunk');
    if (type === 'IHDR') {
      width = readU32(bytes, start);
      height = readU32(bytes, start + 4);
      bitDepth = bytes[start + 8]!;
      colorType = bytes[start + 9]!;
      interlace = bytes[start + 12]!;
      if (bytes[start + 10]! !== 0 || bytes[start + 11]! !== 0)
        throw new Error('bad PNG compression');
    } else if (type === 'PLTE') {
      palette = bytes.slice(start, start + length);
    } else if (type === 'tRNS') {
      trns = bytes.slice(start, start + length);
    } else if (type === 'IDAT') {
      idat.push(bytes.subarray(start, start + length));
      idatLength += length;
    } else if (type === 'IEND') {
      break;
    }
    pos = start + length + 4;
  }
  if (width <= 0 || height <= 0) throw new Error('empty PNG image');
  if (width > 16384 || height > 16384) throw new Error('PNG image too large');
  var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]!;
  if (channels === undefined) throw new Error('bad PNG color type');
  var compressed = new Uint8Array(idatLength);
  var cursor = 0;
  for (var i = 0; i < idat.length; i++) {
    compressed.set(idat[i]!, cursor);
    cursor += idat[i]!.length;
  }
  var raw = inflateZlib(compressed);
  var info: PngInfo = {
    channels: channels,
    bitDepth: bitDepth,
    colorType: colorType,
    palette: palette,
    trns: trns,
    trnsPalette: null,
    trnsGray: 0,
    trnsRed: 0,
    trnsGreen: 0,
    trnsBlue: 0,
  };
  if (trns !== null) {
    if (colorType === 3) {
      info.trnsPalette = trns;
    } else if (colorType === 0 && trns.length >= 2) {
      info.trnsGray = (trns[0]! << 8) | trns[1]!;
      if (bitDepth < 16)
        info.trnsGray = Math.round((info.trnsGray / 65535) * ((1 << bitDepth) - 1));
      if (bitDepth === 8) info.trnsGray = trns[1]!;
    } else if (colorType === 2 && trns.length >= 6) {
      var tr = (trns[0]! << 8) | trns[1]!;
      var tg = (trns[2]! << 8) | trns[3]!;
      var tb = (trns[4]! << 8) | trns[5]!;
      if (bitDepth === 8) {
        tr = trns[1]!;
        tg = trns[3]!;
        tb = trns[5]!;
      }
      info.trnsRed = tr;
      info.trnsGreen = tg;
      info.trnsBlue = tb;
    }
  }
  var rgba = new Uint8ClampedArray(width * height * 4);
  var bitsPerPixel = channels * bitDepth;
  var bytesPerPixel = Math.max(1, bitsPerPixel >> 3);
  if (interlace === 0) {
    var rowBytes = Math.ceil((width * bitsPerPixel) / 8);
    var pixels = unfilterRows(raw, 0, height, rowBytes, bytesPerPixel);
    pngSamplesToRgba(pixels, info, width, height, 0, 0, 1, 1, rgba, width, height);
  } else if (interlace === 1) {
    var xStart = [0, 4, 0, 2, 0, 1, 0];
    var yStart = [0, 0, 4, 0, 2, 0, 1];
    var xStep = [8, 8, 4, 4, 2, 2, 1];
    var yStep = [8, 8, 8, 4, 4, 2, 2];
    var offset = 0;
    for (var pass = 0; pass < 7; pass++) {
      var passWidth = Math.ceil((width - xStart[pass]!) / xStep[pass]!);
      var passHeight = Math.ceil((height - yStart[pass]!) / yStep[pass]!);
      if (passWidth <= 0 || passHeight <= 0) continue;
      var passRowBytes = Math.ceil((passWidth * bitsPerPixel) / 8);
      var passPixels = unfilterRows(raw, offset, passHeight, passRowBytes, bytesPerPixel);
      offset += passHeight * (passRowBytes + 1);
      pngSamplesToRgba(
        passPixels,
        info,
        passWidth,
        passHeight,
        xStart[pass]!,
        yStart[pass]!,
        xStep[pass]!,
        yStep[pass]!,
        rgba,
        width,
        height,
      );
    }
  } else {
    throw new Error('bad PNG interlace');
  }
  return { width: width, height: height, data: rgba };
}

// Decodes the first frame of a GIF image.
export function decodeGif(bytes: Uint8Array) {
  if (bytes.length < 13) throw new Error('truncated GIF');
  var signature = String.fromCharCode(
    bytes[0]!,
    bytes[1]!,
    bytes[2]!,
    bytes[3]!,
    bytes[4]!,
    bytes[5]!,
  );
  if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('not a GIF');
  var width = bytes[6]! | (bytes[7]! << 8);
  var height = bytes[8]! | (bytes[9]! << 8);
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) throw new Error('bad GIF size');
  var flags = bytes[10]!;
  var pos = 13;
  var globalTable = null;
  if ((flags & 0x80) !== 0) {
    var tableSize = 3 * (1 << ((flags & 7) + 1));
    globalTable = bytes.slice(pos, pos + tableSize);
    pos += tableSize;
  }
  var rgba = new Uint8ClampedArray(width * height * 4);
  var transparent = -1;
  while (pos < bytes.length) {
    var block = bytes[pos++]!;
    if (block === 0x3b) break;
    if (block === 0x21) {
      var label = bytes[pos++]!;
      if (label === 0xf9 && pos + 4 < bytes.length) {
        transparent = (bytes[pos + 1]! & 1) !== 0 ? bytes[pos + 4]! : -1;
      }
      while (pos < bytes.length && bytes[pos]! !== 0) pos += bytes[pos]! + 1;
      pos++;
      continue;
    }
    if (block !== 0x2c) throw new Error('bad GIF block');
    var left = bytes[pos]! | (bytes[pos + 1]! << 8);
    var top = bytes[pos + 2]! | (bytes[pos + 3]! << 8);
    var frameWidth = bytes[pos + 4]! | (bytes[pos + 5]! << 8);
    var frameHeight = bytes[pos + 6]! | (bytes[pos + 7]! << 8);
    var frameFlags = bytes[pos + 8]!;
    pos += 9;
    var table = globalTable;
    if ((frameFlags & 0x80) !== 0) {
      var localSize = 3 * (1 << ((frameFlags & 7) + 1));
      table = bytes.slice(pos, pos + localSize);
      pos += localSize;
    }
    var minCode = bytes[pos++]!;
    if (minCode < 2) minCode = 2;
    var stream = [];
    while (pos < bytes.length && bytes[pos]! !== 0) {
      var count = bytes[pos++]!;
      for (var b = 0; b < count && pos < bytes.length; b++) stream.push(bytes[pos++]!);
    }
    pos++;
    var clearCode = 1 << minCode;
    var endCode = clearCode + 1;
    var codeSize = minCode + 1;
    var nextCode = endCode + 1;
    var prefix = new Int32Array(4096);
    var suffix = new Int32Array(4096);
    var firstChar = new Int32Array(4096);
    var i;
    for (i = 0; i < clearCode; i++) {
      prefix[i] = -1;
      suffix[i] = i;
      firstChar[i] = i;
    }
    var dataPos = 0;
    var bitBuf = 0;
    var bitCount = 0;
    var previous = -1;
    var pixels = [];
    var stack = [];
    for (;;) {
      while (bitCount < codeSize && dataPos < stream.length) {
        bitBuf |= stream[dataPos++]! << bitCount;
        bitCount += 8;
      }
      if (bitCount < codeSize) break;
      var code = bitBuf & ((1 << codeSize) - 1);
      bitBuf >>>= codeSize;
      bitCount -= codeSize;
      if (code === clearCode) {
        codeSize = minCode + 1;
        nextCode = endCode + 1;
        previous = -1;
        continue;
      }
      if (code === endCode) break;
      var current = code;
      stack.length = 0;
      if (current >= nextCode) {
        if (previous < 0 || current > nextCode) break;
        stack.push(firstChar[previous]!);
        current = previous;
      }
      while (current >= clearCode) {
        stack.push(suffix[current]!);
        current = prefix[current]!;
      }
      stack.push(current);
      var first = stack[stack.length - 1]!;
      for (var s = stack.length - 1; s >= 0; s--) pixels.push(stack[s]!);
      if (previous >= 0 && nextCode < 4096) {
        prefix[nextCode] = previous;
        suffix[nextCode] = first;
        firstChar[nextCode] = firstChar[previous]!;
        nextCode++;
        if (nextCode === 1 << codeSize && codeSize < 12) codeSize++;
      }
      previous = code;
    }
    for (var index = 0; index < pixels.length; index++) {
      var value = pixels[index]!;
      if (index >= frameWidth * frameHeight) break;
      var x = left + (index % frameWidth);
      var y = top + Math.floor(index / frameWidth);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      var target = (y * width + x) * 4;
      if (table === null || value * 3 + 2 >= table.length) {
        rgba[target] = 0;
        rgba[target + 1] = 0;
        rgba[target + 2] = 0;
        rgba[target + 3] = 0;
      } else {
        rgba[target] = table[value * 3]!;
        rgba[target + 1] = table[value * 3 + 1]!;
        rgba[target + 2] = table[value * 3 + 2]!;
        rgba[target + 3] = value === transparent ? 0 : 255;
      }
    }
    break;
  }
  return { width: width, height: height, data: rgba };
}

// Decodes the SVG images that the canvas tests use: an `<svg>` root with a
// width and height, and filled rectangles. A root with a zero width or height
// is a valid image with no pixels.
export function decodeSvgBytes(bytes: Uint8Array) {
  var text = '';
  var limit = Math.min(bytes.length, 262144);
  for (var i = 0; i < limit; i++) text += String.fromCharCode(bytes[i]!);
  var tag = /<svg\b([^>]*)>/i.exec(text);
  if (tag === null) return null;
  function attributeLength(attrs: string, name: string): number | null {
    var pattern = new RegExp(
      '(^|\\s)' + name + '\\s*=\\s*["\']\\s*([0-9]+(?:\\.[0-9]+)?)(?:px)?\\s*["\']',
      'i',
    );
    var match = pattern.exec(attrs);
    return match === null ? null : Number(match[2]!);
  }
  var width = attributeLength(tag[1]!, 'width');
  var height = attributeLength(tag[1]!, 'height');
  if (width === null) width = 300;
  if (height === null) height = 150;
  if (!(width >= 0) || !(height >= 0)) return null;
  if (width === 0 || height === 0) return { width: 0, height: 0, data: new Uint8ClampedArray(0) };
  var data = new Uint8ClampedArray(width * height * 4);
  var rect = /<rect\b([^>]*?)\/?>/gi;
  var match;
  while ((match = rect.exec(text)) !== null) {
    var attrs = match[1]!;
    var x = attributeLength(attrs, 'x');
    var y = attributeLength(attrs, 'y');
    var rectWidth = attributeLength(attrs, 'width');
    var rectHeight = attributeLength(attrs, 'height');
    if (x === null) x = 0;
    if (y === null) y = 0;
    if (rectWidth === null) rectWidth = 0;
    if (rectHeight === null) rectHeight = 0;
    var fillMatch = /(?:^|\s)fill\s*=\s*["']([^"']*)["']/i.exec(attrs);
    var fillText = fillMatch === null ? '#000000' : fillMatch[1]!.trim();
    if (fillText === '' || fillText.toLowerCase() === 'none') continue;
    var color = parseColor(fillText);
    if (color === null || (color as { current?: boolean }).current) continue;
    var x0 = Math.max(0, Math.floor(x));
    var y0 = Math.max(0, Math.floor(y));
    var x1 = Math.min(width, Math.ceil(x + rectWidth));
    var y1 = Math.min(height, Math.ceil(y + rectHeight));
    var alpha = Math.round((color.a === undefined ? 1 : color.a) * 255);
    for (var py = y0; py < y1; py++) {
      for (var px = x0; px < x1; px++) {
        var offset = (py * width + px) * 4;
        data[offset] = color.r;
        data[offset + 1] = color.g;
        data[offset + 2] = color.b;
        data[offset + 3] = alpha;
      }
    }
  }
  return { width: width, height: height, data: data };
}

export function decodeBmp(bytes: Uint8Array) {
  if (bytes.length < 54 || bytes[0]! !== 66 || bytes[1]! !== 77) return null;
  function u16(offset: number): number {
    return bytes[offset]! | (bytes[offset + 1]! << 8);
  }
  function u32(offset: number): number {
    return (
      (bytes[offset]! |
        (bytes[offset + 1]! << 8) |
        (bytes[offset + 2]! << 16) |
        (bytes[offset + 3]! << 24)) >>>
      0
    );
  }
  var pixelOffset = u32(10);
  var width = u32(18) | 0;
  var rawHeight = u32(22) | 0;
  var bpp = u16(28);
  var compression = u32(30);
  if (width <= 0 || rawHeight === 0 || bpp !== 24 || compression !== 0) return null;
  var height = Math.abs(rawHeight);
  var rowBytes = (width * 3 + 3) & ~3;
  if (pixelOffset + rowBytes * height > bytes.length) return null;
  var data = new Uint8ClampedArray(width * height * 4);
  for (var y = 0; y < height; y++) {
    var srcRow = rawHeight > 0 ? height - 1 - y : y;
    var rowStart = pixelOffset + srcRow * rowBytes;
    for (var x = 0; x < width; x++) {
      var source = rowStart + x * 3;
      var target = (y * width + x) * 4;
      data[target] = bytes[source + 2]!;
      data[target + 1] = bytes[source + 1]!;
      data[target + 2] = bytes[source]!;
      data[target + 3] = 255;
    }
  }
  return { width: width, height: height, data: data };
}
