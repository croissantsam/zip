function crc32(bytes: Uint8Array, start: number, end: number): number {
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
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xFF]! ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  var a = 1, b = 0;
  for (var i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// Encodes `rgba` as a PNG with stored deflate blocks, so no compression is
// needed to write a canvas back out.
function encodePng(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  var rowBytes = width * 4;
  var raw = new Uint8Array((rowBytes + 1) * height);
  for (var y = 0; y < height; y++) {
    var rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0;
    for (var x = 0; x < rowBytes; x++) {
      raw[rowStart + 1 + x] = rgba[y * rowBytes + x]!;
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
  var out: number[] = [];
  var signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (var s = 0; s < signature.length; s++) out.push(signature[s]!);
  function chunk(type: string, data: number[] | Uint8Array) {
    var length = data.length;
    var start = out.length;
    out.push((length >>> 24) & 0xFF, (length >>> 16) & 0xFF, (length >>> 8) & 0xFF, length & 0xFF);
    for (var t = 0; t < 4; t++) out.push(type.charCodeAt(t));
    for (var i = 0; i < data.length; i++) out.push(data[i]!);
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

function bytesToBase64(bytes: Uint8Array): string {
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i]!;
    var b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    var b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64_CHARS.charAt(b0 >> 2);
    out += BASE64_CHARS.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += i + 1 < bytes.length ? BASE64_CHARS.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS.charAt(b2 & 63) : '=';
  }
  return out;
}

function base64ToBytes(text: unknown): Uint8Array {
  var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
  var out: number[] = [];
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
