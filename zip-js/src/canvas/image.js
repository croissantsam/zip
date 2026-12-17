// The image codecs of the canvas: inflate, PNG and GIF decoding, PNG encoding.
// It sits in the same scope as context.js and uses only typed arrays.

var INFLATE_LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var INFLATE_LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var INFLATE_DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var INFLATE_DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var INFLATE_CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function inflateHuffman(lengths) {
  var maxBits = 0;
  var index;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index] > maxBits) maxBits = lengths[index];
  }
  var counts = new Array(maxBits + 1);
  for (index = 0; index <= maxBits; index++) counts[index] = 0;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index] > 0) counts[lengths[index]]++;
  }
  var offsets = new Array(maxBits + 1);
  var total = 0;
  for (index = 1; index <= maxBits; index++) {
    offsets[index] = total;
    total += counts[index];
  }
  var symbols = new Array(total);
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index] > 0) symbols[offsets[lengths[index]]++] = index;
  }
  return { maxBits: maxBits, counts: counts, symbols: symbols };
}

// Decodes a zlib stream that starts at byte 0 of `data` into a byte array.
function inflateZlib(data) {
  var pos = 2;
  var bitBuf = 0;
  var bitCount = 0;
  var out = [];
  function bits(count) {
    while (bitCount < count) {
      if (pos >= data.length) throw new Error('truncated deflate stream');
      bitBuf |= data[pos++] << bitCount;
      bitCount += 8;
    }
    var value = bitBuf & ((1 << count) - 1);
    bitBuf >>>= count;
    bitCount -= count;
    return value;
  }
  function decode(tree) {
    var code = 0;
    var first = 0;
    var index = 0;
    for (var len = 1; len <= tree.maxBits; len++) {
      code |= bits(1);
      var count = tree.counts[len];
      if (code - count < first) return tree.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('bad huffman code');
  }
  var fixedLit = null;
  var fixedDist = null;
  var finalBlock = 0;
  while (!finalBlock) {
    finalBlock = bits(1);
    var type = bits(2);
    var litTree, distTree;
    if (type === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > data.length) throw new Error('truncated stored block');
      var length = data[pos] | (data[pos + 1] << 8);
      pos += 4;
      if (pos + length > data.length) throw new Error('truncated stored block');
      for (var k = 0; k < length; k++) out.push(data[pos++]);
      continue;
    } else if (type === 1) {
      if (fixedLit === null) {
        var litLengths = [];
        for (var li = 0; li < 288; li++) {
          litLengths.push(li < 144 ? 8 : li < 256 ? 9 : li < 280 ? 7 : 8);
        }
        var distLengths = [];
        for (var di = 0; di < 30; di++) distLengths.push(5);
        fixedLit = inflateHuffman(litLengths);
        fixedDist = inflateHuffman(distLengths);
      }
      litTree = fixedLit;
      distTree = fixedDist;
    } else if (type === 2) {
      var hlit = bits(5) + 257;
      var hdist = bits(5) + 1;
      var hclen = bits(4) + 4;
      var clLengths = new Array(19);
      var ci;
      for (ci = 0; ci < 19; ci++) clLengths[ci] = 0;
      for (ci = 0; ci < hclen; ci++) clLengths[INFLATE_CODE_ORDER[ci]] = bits(3);
      var clTree = inflateHuffman(clLengths);
      var lengths = [];
      while (lengths.length < hlit + hdist) {
        var symbol = decode(clTree);
        if (symbol < 16) {
          lengths.push(symbol);
        } else if (symbol === 16) {
          var repeat = 3 + bits(2);
          var previous = lengths.length > 0 ? lengths[lengths.length - 1] : 0;
          for (var r = 0; r < repeat; r++) lengths.push(previous);
        } else if (symbol === 17) {
          var repeatZero = 3 + bits(3);
          for (var rz = 0; rz < repeatZero; rz++) lengths.push(0);
        } else {
          var repeatLong = 11 + bits(7);
          for (var rl = 0; rl < repeatLong; rl++) lengths.push(0);
        }
      }
      litTree = inflateHuffman(lengths.slice(0, hlit));
      distTree = inflateHuffman(lengths.slice(hlit));
    } else {
      throw new Error('bad deflate block type');
    }
    for (;;) {
      var sym = decode(litTree);
      if (sym < 256) {
        out.push(sym);
      } else if (sym === 256) {
        break;
      } else {
        sym -= 257;
        if (sym >= INFLATE_LENGTH_BASE.length) throw new Error('bad length symbol');
        var len = INFLATE_LENGTH_BASE[sym] + bits(INFLATE_LENGTH_EXTRA[sym]);
        var dsym = decode(distTree);
        if (dsym >= INFLATE_DIST_BASE.length) throw new Error('bad distance symbol');
        var dist = INFLATE_DIST_BASE[dsym] + bits(INFLATE_DIST_EXTRA[dsym]);
        var from = out.length - dist;
        if (from < 0) throw new Error('bad distance');
        for (var j = 0; j < len; j++) out.push(out[from + j]);
      }
    }
  }
  return new Uint8Array(out);
}

function readU32(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function paeth(a, b, c) {
  var p = a + b - c;
  var pa = Math.abs(p - a);
  var pb = Math.abs(p - b);
  var pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterRows(data, offset, rows, rowBytes, bpp) {
  var out = new Uint8Array(rows * rowBytes);
  var source = offset;
  for (var y = 0; y < rows; y++) {
    var filter = data[source++];
    var rowStart = y * rowBytes;
    var previousStart = rowStart - rowBytes;
    for (var x = 0; x < rowBytes; x++) {
      var raw = data[source++];
      var left = x >= bpp ? out[rowStart + x - bpp] : 0;
      var up = y > 0 ? out[previousStart + x] : 0;
      var upLeft = y > 0 && x >= bpp ? out[previousStart + x - bpp] : 0;
      var value;
      switch (filter) {
        case 0: value = raw; break;
        case 1: value = raw + left; break;
        case 2: value = raw + up; break;
        case 3: value = raw + ((left + up) >> 1); break;
        case 4: value = raw + paeth(left, up, upLeft); break;
        default: throw new Error('bad PNG filter');
      }
      out[rowStart + x] = value & 255;
    }
  }
  return out;
}

function pngSamplesToRgba(pixels, info, width, height, xStart, yStart, xStep, yStep, rgba, outWidth, outHeight) {
  var channels = info.channels;
  var depth = info.bitDepth;
  var rowBytes = Math.ceil(width * channels * depth / 8);
  var bytesPerPixel = Math.max(1, (channels * depth) >> 3);
  var row = 0;
  var col = 0;
  for (var y = 0; y < height; y++) {
    var rowOffset = y * rowBytes;
    var outY = yStart + row * yStep;
    var outRow = outY * outWidth * 4;
    for (var x = 0; x < width; x++) {
      var samples = new Array(channels);
      if (depth === 8) {
        for (var c = 0; c < channels; c++) samples[c] = pixels[rowOffset + x * channels + c];
      } else if (depth === 16) {
        for (var c16 = 0; c16 < channels; c16++) {
          var at = rowOffset + (x * channels + c16) * 2;
          samples[c16] = (pixels[at] << 8 | pixels[at + 1]) >> 8;
        }
      } else {
        var bitOffset = x * channels * depth;
        var shift = 8 - depth - (bitOffset % 8);
        var byteAt = rowOffset + (bitOffset >> 3);
        samples[0] = (pixels[byteAt] >> shift) & ((1 << depth) - 1);
        for (var cs = 1; cs < channels; cs++) {
          var bOff = bitOffset + cs * depth;
          var sh = 8 - depth - (bOff % 8);
          samples[cs] = (pixels[rowOffset + (bOff >> 3)] >> sh) & ((1 << depth) - 1);
        }
        if (info.colorType !== 3) {
          var scale = 255 / ((1 << depth) - 1);
          for (var sc = 0; sc < channels; sc++) samples[sc] = Math.round(samples[sc] * scale);
        }
      }
      var r, g, b, a = 255;
      switch (info.colorType) {
        case 0:
          r = g = b = samples[0];
          if (info.trns !== null) {
            var key = depth === 16 ? info.trnsGray : info.trnsGray;
            if (samples[0] === key) a = 0;
          }
          break;
        case 2:
          r = samples[0]; g = samples[1]; b = samples[2];
          if (info.trns !== null && r === info.trnsRed && g === info.trnsGreen && b === info.trnsBlue) a = 0;
          break;
        case 3:
          var paletteIndex = samples[0];
          if (info.palette === null || paletteIndex * 3 + 2 >= info.palette.length) {
            throw new Error('bad PNG palette index');
          }
          r = info.palette[paletteIndex * 3];
          g = info.palette[paletteIndex * 3 + 1];
          b = info.palette[paletteIndex * 3 + 2];
          if (info.trnsPalette !== null && paletteIndex < info.trnsPalette.length) {
            a = info.trnsPalette[paletteIndex];
          }
          break;
        case 4:
          r = g = b = samples[0];
          a = samples[1];
          break;
        default:
          r = samples[0]; g = samples[1]; b = samples[2]; a = samples[3];
          break;
      }
      var outX = xStart + col * xStep;
      var target = outRow + outX * 4;
      if (outX < outWidth && outY < outHeight) {
        rgba[target] = r; rgba[target + 1] = g; rgba[target + 2] = b; rgba[target + 3] = a;
      }
      col++;
    }
    row++;
    col = 0;
  }
}

function decodePng(bytes) {
  if (bytes.length < 8 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 ||
      bytes[3] !== 71 || bytes[4] !== 13 || bytes[5] !== 10 || bytes[6] !== 26 ||
      bytes[7] !== 10) {
    throw new Error('not a PNG image');
  }
  var pos = 8;
  var width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  var palette = null, trns = null;
  var idat = [];
  var idatLength = 0;
  while (pos + 8 <= bytes.length) {
    var length = readU32(bytes, pos);
    var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    var start = pos + 8;
    if (start + length + 4 > bytes.length) throw new Error('truncated PNG chunk');
    if (type === 'IHDR') {
      width = readU32(bytes, start);
      height = readU32(bytes, start + 4);
      bitDepth = bytes[start + 8];
      colorType = bytes[start + 9];
      interlace = bytes[start + 12];
      if (bytes[start + 10] !== 0 || bytes[start + 11] !== 0) throw new Error('bad PNG compression');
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
  var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (channels === undefined) throw new Error('bad PNG color type');
  var compressed = new Uint8Array(idatLength);
  var cursor = 0;
  for (var i = 0; i < idat.length; i++) {
    compressed.set(idat[i], cursor);
    cursor += idat[i].length;
  }
  var raw = inflateZlib(compressed);
  var info = {
    channels: channels, bitDepth: bitDepth, colorType: colorType, palette: palette,
    trns: trns, trnsPalette: null, trnsGray: 0, trnsRed: 0, trnsGreen: 0, trnsBlue: 0
  };
  if (trns !== null) {
    if (colorType === 3) {
      info.trnsPalette = trns;
    } else if (colorType === 0 && trns.length >= 2) {
      info.trnsGray = trns[0] << 8 | trns[1];
      if (bitDepth < 16) info.trnsGray = Math.round(info.trnsGray / 65535 * ((1 << bitDepth) - 1));
      if (bitDepth === 8) info.trnsGray = trns[1];
    } else if (colorType === 2 && trns.length >= 6) {
      var tr = trns[0] << 8 | trns[1];
      var tg = trns[2] << 8 | trns[3];
      var tb = trns[4] << 8 | trns[5];
      if (bitDepth === 8) { tr = trns[1]; tg = trns[3]; tb = trns[5]; }
      info.trnsRed = tr; info.trnsGreen = tg; info.trnsBlue = tb;
    }
  }
  var rgba = new Uint8ClampedArray(width * height * 4);
  var bitsPerPixel = channels * bitDepth;
  var bytesPerPixel = Math.max(1, bitsPerPixel >> 3);
  if (interlace === 0) {
    var rowBytes = Math.ceil(width * bitsPerPixel / 8);
    var pixels = unfilterRows(raw, 0, height, rowBytes, bytesPerPixel);
    pngSamplesToRgba(pixels, info, width, height, 0, 0, 1, 1, rgba, width, height);
  } else if (interlace === 1) {
    var xStart = [0, 4, 0, 2, 0, 1, 0];
    var yStart = [0, 0, 4, 0, 2, 0, 1];
    var xStep = [8, 8, 4, 4, 2, 2, 1];
    var yStep = [8, 8, 8, 4, 4, 2, 2];
    var offset = 0;
    for (var pass = 0; pass < 7; pass++) {
      var passWidth = Math.ceil((width - xStart[pass]) / xStep[pass]);
      var passHeight = Math.ceil((height - yStart[pass]) / yStep[pass]);
      if (passWidth <= 0 || passHeight <= 0) continue;
      var passRowBytes = Math.ceil(passWidth * bitsPerPixel / 8);
      var passPixels = unfilterRows(raw, offset, passHeight, passRowBytes, bytesPerPixel);
      offset += passHeight * (passRowBytes + 1);
      pngSamplesToRgba(passPixels, info, passWidth, passHeight,
        xStart[pass], yStart[pass], xStep[pass], yStep[pass], rgba, width, height);
    }
  } else {
    throw new Error('bad PNG interlace');
  }
  return { width: width, height: height, data: rgba };
}

// Decodes the first frame of a GIF image.
function decodeGif(bytes) {
  if (bytes.length < 13) throw new Error('truncated GIF');
  var signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
  if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('not a GIF');
  var width = bytes[6] | (bytes[7] << 8);
  var height = bytes[8] | (bytes[9] << 8);
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) throw new Error('bad GIF size');
  var flags = bytes[10];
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
    var block = bytes[pos++];
    if (block === 0x3B) break;
    if (block === 0x21) {
      var label = bytes[pos++];
      if (label === 0xF9 && pos + 4 < bytes.length) {
        transparent = (bytes[pos + 1] & 1) !== 0 ? bytes[pos + 4] : -1;
      }
      while (pos < bytes.length && bytes[pos] !== 0) pos += bytes[pos] + 1;
      pos++;
      continue;
    }
    if (block !== 0x2C) throw new Error('bad GIF block');
    var left = bytes[pos] | (bytes[pos + 1] << 8);
    var top = bytes[pos + 2] | (bytes[pos + 3] << 8);
    var frameWidth = bytes[pos + 4] | (bytes[pos + 5] << 8);
    var frameHeight = bytes[pos + 6] | (bytes[pos + 7] << 8);
    var frameFlags = bytes[pos + 8];
    pos += 9;
    var table = globalTable;
    if ((frameFlags & 0x80) !== 0) {
      var localSize = 3 * (1 << ((frameFlags & 7) + 1));
      table = bytes.slice(pos, pos + localSize);
      pos += localSize;
    }
    var minCode = bytes[pos++];
    if (minCode < 2) minCode = 2;
    var stream = [];
    while (pos < bytes.length && bytes[pos] !== 0) {
      var count = bytes[pos++];
      for (var b = 0; b < count && pos < bytes.length; b++) stream.push(bytes[pos++]);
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
        bitBuf |= stream[dataPos++] << bitCount;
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
        stack.push(firstChar[previous]);
        current = previous;
      }
      while (current >= clearCode) {
        stack.push(suffix[current]);
        current = prefix[current];
      }
      stack.push(current);
      var first = stack[stack.length - 1];
      for (var s = stack.length - 1; s >= 0; s--) pixels.push(stack[s]);
      if (previous >= 0 && nextCode < 4096) {
        prefix[nextCode] = previous;
        suffix[nextCode] = first;
        firstChar[nextCode] = firstChar[previous];
        nextCode++;
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
      }
      previous = code;
    }
    for (var index = 0; index < pixels.length; index++) {
      var value = pixels[index];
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
        rgba[target] = table[value * 3];
        rgba[target + 1] = table[value * 3 + 1];
        rgba[target + 2] = table[value * 3 + 2];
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
function decodeSvgBytes(bytes) {
  var text = '';
  var limit = Math.min(bytes.length, 262144);
  for (var i = 0; i < limit; i++) text += String.fromCharCode(bytes[i]);
  var tag = /<svg\b([^>]*)>/i.exec(text);
  if (tag === null) return null;
  function attributeLength(attrs, name) {
    var pattern = new RegExp("(^|\\s)" + name + "\\s*=\\s*[\"']\\s*([0-9]+(?:\\.[0-9]+)?)(?:px)?\\s*[\"']", 'i');
    var match = pattern.exec(attrs);
    return match === null ? null : Number(match[2]);
  }
  var width = attributeLength(tag[1], 'width');
  var height = attributeLength(tag[1], 'height');
  if (width === null) width = 300;
  if (height === null) height = 150;
  if (!(width >= 0) || !(height >= 0)) return null;
  if (width === 0 || height === 0) return { width: 0, height: 0, data: new Uint8ClampedArray(0) };
  var data = new Uint8ClampedArray(width * height * 4);
  var rect = /<rect\b([^>]*?)\/?>/gi;
  var match;
  while ((match = rect.exec(text)) !== null) {
    var attrs = match[1];
    var x = attributeLength(attrs, 'x');
    var y = attributeLength(attrs, 'y');
    var rectWidth = attributeLength(attrs, 'width');
    var rectHeight = attributeLength(attrs, 'height');
    if (x === null) x = 0;
    if (y === null) y = 0;
    if (rectWidth === null) rectWidth = 0;
    if (rectHeight === null) rectHeight = 0;
    var fillMatch = /(?:^|\s)fill\s*=\s*["']([^"']*)["']/i.exec(attrs);
    var fillText = fillMatch === null ? '#000000' : fillMatch[1].trim();
    if (fillText === '' || fillText.toLowerCase() === 'none') continue;
    var color = parseColor(fillText);
    if (color === null || color.current) continue;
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

function decodeBmp(bytes) {
  if (bytes.length < 54 || bytes[0] !== 66 || bytes[1] !== 77) return null;
  function u16(offset) { return bytes[offset] | (bytes[offset + 1] << 8); }
  function u32(offset) {
    return (bytes[offset] | (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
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
      data[target] = bytes[source + 2];
      data[target + 1] = bytes[source + 1];
      data[target + 2] = bytes[source];
      data[target + 3] = 255;
    }
  }
  return { width: width, height: height, data: data };
}

function decodeImageBytes(bytes) {
  if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    return decodePng(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 66 && bytes[1] === 77) {
    return decodeBmp(bytes);
  }
  if (bytes.length >= 6 && bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70) {
    return decodeGif(bytes);
  }
  if (bytes.length > 0 && (bytes[0] === 60 || bytes[0] === 32 || bytes[0] === 9 ||
      bytes[0] === 10 || bytes[0] === 13)) {
    return decodeSvgBytes(bytes);
  }
  return null;
}

var CRC_TABLE = null;

function crc32(bytes, start, end) {
  if (CRC_TABLE === null) {
    CRC_TABLE = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      CRC_TABLE[n] = c;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var i = start; i < end; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function adler32(bytes) {
  var a = 1, b = 0;
  for (var i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// Encodes `rgba` as a PNG with stored deflate blocks, so no compression is
// needed to write a canvas back out.
function encodePng(width, height, rgba) {
  var rowBytes = width * 4;
  var raw = new Uint8Array((rowBytes + 1) * height);
  for (var y = 0; y < height; y++) {
    var rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0;
    for (var x = 0; x < rowBytes; x++) {
      raw[rowStart + 1 + x] = rgba[y * rowBytes + x];
    }
  }
  var blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  var zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  var pos = 0;
  zlib[pos++] = 0x78;
  zlib[pos++] = 0x01;
  var offset = 0;
  for (var block = 0; block < blockCount; block++) {
    var len = Math.min(65535, raw.length - offset);
    var final = block === blockCount - 1 ? 1 : 0;
    zlib[pos++] = final;
    zlib[pos++] = len & 0xFF;
    zlib[pos++] = (len >> 8) & 0xFF;
    zlib[pos++] = (~len) & 0xFF;
    zlib[pos++] = ((~len) >> 8) & 0xFF;
    zlib.set(raw.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }
  var checksum = adler32(raw);
  zlib[pos++] = (checksum >>> 24) & 0xFF;
  zlib[pos++] = (checksum >>> 16) & 0xFF;
  zlib[pos++] = (checksum >>> 8) & 0xFF;
  zlib[pos++] = checksum & 0xFF;
  var out = [];
  var signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (var s = 0; s < signature.length; s++) out.push(signature[s]);
  function chunk(type, data) {
    var length = data.length;
    var start = out.length;
    out.push((length >>> 24) & 0xFF, (length >>> 16) & 0xFF, (length >>> 8) & 0xFF, length & 0xFF);
    for (var t = 0; t < 4; t++) out.push(type.charCodeAt(t));
    for (var i = 0; i < data.length; i++) out.push(data[i]);
    var written = new Uint8Array(out.slice(start));
    var crc = crc32(written, 4, written.length);
    out.push((crc >>> 24) & 0xFF, (crc >>> 16) & 0xFF, (crc >>> 8) & 0xFF, crc & 0xFF);
  }
  var ihdr = [
    (width >>> 24) & 0xFF, (width >>> 16) & 0xFF, (width >>> 8) & 0xFF, width & 0xFF,
    (height >>> 24) & 0xFF, (height >>> 16) & 0xFF, (height >>> 8) & 0xFF, height & 0xFF,
    8, 6, 0, 0, 0
  ];
  chunk('IHDR', ihdr);
  chunk('IDAT', zlib);
  chunk('IEND', []);
  return new Uint8Array(out);
}

var BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i];
    var b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    var b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_CHARS.charAt(b0 >> 2);
    out += BASE64_CHARS.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += i + 1 < bytes.length ? BASE64_CHARS.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS.charAt(b2 & 63) : '=';
  }
  return out;
}

function base64ToBytes(text) {
  var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
  var out = [];
  for (var i = 0; i < clean.length; i += 4) {
    var c0 = BASE64_CHARS.indexOf(clean.charAt(i));
    var c1 = BASE64_CHARS.indexOf(clean.charAt(i + 1));
    var c2 = clean.charAt(i + 2) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 2));
    var c3 = clean.charAt(i + 3) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 3));
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c2 >= 0 && c3 >= 0) out.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(out);
}
