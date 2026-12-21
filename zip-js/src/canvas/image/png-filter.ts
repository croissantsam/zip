interface PngInfo {
  channels: number; bitDepth: number; colorType: number;
  palette: Uint8Array | null; trns: Uint8Array | null;
  trnsPalette: Uint8Array | null; trnsGray: number; trnsRed: number; trnsGreen: number; trnsBlue: number;
}
function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) |
    (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
  var p = a + b - c;
  var pa = Math.abs(p - a);
  var pb = Math.abs(p - b);
  var pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterRows(data: Uint8Array, offset: number, rows: number, rowBytes: number, bpp: number): Uint8Array {
  var out = new Uint8Array(rows * rowBytes);
  var source = offset;
  for (var y = 0; y < rows; y++) {
    var filter = data[source++]!;
    var rowStart = y * rowBytes;
    var previousStart = rowStart - rowBytes;
    for (var x = 0; x < rowBytes; x++) {
      var raw = data[source++]!;
      var left = x >= bpp ? out[rowStart + x - bpp]! : 0;
      var up = y > 0 ? out[previousStart + x]! : 0;
      var upLeft = y > 0 && x >= bpp ? out[previousStart + x - bpp]! : 0;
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

function pngSamplesToRgba(pixels: Uint8Array, info: PngInfo, width: number, height: number, xStart: number, yStart: number, xStep: number, yStep: number, rgba: Uint8ClampedArray, outWidth: number, outHeight: number) {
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
        for (var c = 0; c < channels; c++) samples[c] = pixels[rowOffset + x * channels + c]!;
      } else if (depth === 16) {
        for (var c16 = 0; c16 < channels; c16++) {
          var at = rowOffset + (x * channels + c16) * 2;
          samples[c16] = (pixels[at]! << 8 | pixels[at + 1]!) >> 8;
        }
      } else {
        var bitOffset = x * channels * depth;
        var shift = 8 - depth - (bitOffset % 8);
        var byteAt = rowOffset + (bitOffset >> 3);
        samples[0] = (pixels[byteAt]! >> shift) & ((1 << depth) - 1);
        for (var cs = 1; cs < channels; cs++) {
          var bOff = bitOffset + cs * depth;
          var sh = 8 - depth - (bOff % 8);
          samples[cs] = (pixels[rowOffset + (bOff >> 3)]! >> sh) & ((1 << depth) - 1);
        }
        if (info.colorType !== 3) {
          var scale = 255 / ((1 << depth) - 1);
          for (var sc = 0; sc < channels; sc++) samples[sc] = Math.round(samples[sc]! * scale);
        }
      }
      var r, g, b, a = 255;
      switch (info.colorType) {
        case 0:
          r = g = b = samples[0]!;
          if (info.trns !== null) {
            var key = depth === 16 ? info.trnsGray : info.trnsGray;
            if (samples[0]! === key) a = 0;
          }
          break;
        case 2:
          r = samples[0]!; g = samples[1]!; b = samples[2]!;
          if (info.trns !== null && r === info.trnsRed && g === info.trnsGreen && b === info.trnsBlue) a = 0;
          break;
        case 3:
          var paletteIndex = samples[0]!;
          if (info.palette === null || paletteIndex * 3 + 2 >= info.palette.length) {
            throw new Error('bad PNG palette index');
          }
          r = info.palette[paletteIndex * 3]!;
          g = info.palette[paletteIndex * 3 + 1]!;
          b = info.palette[paletteIndex * 3 + 2]!;
          if (info.trnsPalette !== null && paletteIndex < info.trnsPalette.length) {
            a = info.trnsPalette[paletteIndex]!;
          }
          break;
        case 4:
          r = g = b = samples[0]!;
          a = samples[1]!;
          break;
        default:
          r = samples[0]!; g = samples[1]!; b = samples[2]!; a = samples[3]!;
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

