// Decodes the SVG images that the canvas tests use: an `<svg>` root with a
// width and height, and filled rectangles. A root with a zero width or height
// is a valid image with no pixels.
function decodeSvgBytes(bytes: Uint8Array) {
  var text = '';
  var limit = Math.min(bytes.length, 262144);
  for (var i = 0; i < limit; i++) text += String.fromCharCode(bytes[i]!);
  var tag = /<svg\b([^>]*)>/i.exec(text);
  if (tag === null) return null;
  function attributeLength(attrs: string, name: string): number | null {
    var pattern = new RegExp("(^|\\s)" + name + "\\s*=\\s*[\"']\\s*([0-9]+(?:\\.[0-9]+)?)(?:px)?\\s*[\"']", 'i');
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

function decodeBmp(bytes: Uint8Array) {
  if (bytes.length < 54 || bytes[0]! !== 66 || bytes[1]! !== 77) return null;
  function u16(offset: number): number { return bytes[offset]! | (bytes[offset + 1]! << 8); }
  function u32(offset: number): number {
    return (bytes[offset]! | (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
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

function decodeImageBytes(bytes: Uint8Array) {
  if (bytes.length >= 8 && bytes[0]! === 137 && bytes[1]! === 80 && bytes[2]! === 78 && bytes[3]! === 71) {
    return decodePng(bytes);
  }
  if (bytes.length >= 2 && bytes[0]! === 66 && bytes[1]! === 77) {
    return decodeBmp(bytes);
  }
  if (bytes.length >= 6 && bytes[0]! === 71 && bytes[1]! === 73 && bytes[2]! === 70) {
    return decodeGif(bytes);
  }
  if (bytes.length > 0 && (bytes[0]! === 60 || bytes[0]! === 32 || bytes[0]! === 9 ||
      bytes[0]! === 10 || bytes[0]! === 13)) {
    return decodeSvgBytes(bytes);
  }
  return null;
}

var CRC_TABLE: Uint32Array | null = null;

