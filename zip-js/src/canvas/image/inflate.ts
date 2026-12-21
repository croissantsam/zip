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

function inflateHuffman(lengths: number[]): { maxBits: number; counts: number[]; symbols: number[] } {
  var maxBits = 0;
  var index;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > maxBits) maxBits = lengths[index]!;
  }
  var counts = new Array(maxBits + 1);
  for (index = 0; index <= maxBits; index++) counts[index] = 0;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > 0) counts[lengths[index]!]++;
  }
  var offsets = new Array(maxBits + 1);
  var total = 0;
  for (index = 1; index <= maxBits; index++) {
    offsets[index] = total;
    total += counts[index]!;
  }
  var symbols = new Array(total);
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > 0) symbols[offsets[lengths[index]!]++] = index;
  }
  return { maxBits: maxBits, counts: counts, symbols: symbols };
}

// Decodes a zlib stream that starts at byte 0 of `data` into a byte array.
function inflateZlib(data: Uint8Array): Uint8Array {
  var pos = 2;
  var bitBuf = 0;
  var bitCount = 0;
  var out: number[] = [];
  function bits(count: number): number {
    while (bitCount < count) {
      if (pos >= data.length) throw new Error('truncated deflate stream');
      bitBuf |= data[pos++]! << bitCount;
      bitCount += 8;
    }
    var value = bitBuf & ((1 << count) - 1);
    bitBuf >>>= count;
    bitCount -= count;
    return value;
  }
  function decode(tree: { maxBits: number; counts: number[]; symbols: number[] }): number {
    var code = 0;
    var first = 0;
    var index = 0;
    for (var len = 1; len <= tree.maxBits; len++) {
      code |= bits(1);
      var count = tree.counts[len]!;
      if (code - count < first) return tree.symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('bad huffman code');
  }
  var fixedLit: { maxBits: number; counts: number[]; symbols: number[] } | null = null;
  var fixedDist: { maxBits: number; counts: number[]; symbols: number[] } | null = null;
  var finalBlock = 0;
  while (!finalBlock) {
    finalBlock = bits(1);
    var type = bits(2);
    var litTree: { maxBits: number; counts: number[]; symbols: number[] };
    var distTree: { maxBits: number; counts: number[]; symbols: number[] };
    if (type === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > data.length) throw new Error('truncated stored block');
      var length = data[pos]! | (data[pos + 1]! << 8);
      pos += 4;
      if (pos + length > data.length) throw new Error('truncated stored block');
      for (var k = 0; k < length; k++) out.push(data[pos++]!);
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
      litTree = fixedLit as { maxBits: number; counts: number[]; symbols: number[] };
      distTree = fixedDist as { maxBits: number; counts: number[]; symbols: number[] };
    } else if (type === 2) {
      var hlit = bits(5) + 257;
      var hdist = bits(5) + 1;
      var hclen = bits(4) + 4;
      var clLengths = new Array(19);
      var ci;
      for (ci = 0; ci < 19; ci++) clLengths[ci] = 0;
      for (ci = 0; ci < hclen; ci++) clLengths[INFLATE_CODE_ORDER[ci]!] = bits(3);
      var clTree = inflateHuffman(clLengths);
      var lengths: number[] = [];
      while (lengths.length < hlit + hdist) {
        var symbol = decode(clTree);
        if (symbol < 16) {
          lengths.push(symbol);
        } else if (symbol === 16) {
          var repeat = 3 + bits(2);
          var previous = lengths.length > 0 ? lengths[lengths.length - 1]! : 0;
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
        var len = INFLATE_LENGTH_BASE[sym]! + bits(INFLATE_LENGTH_EXTRA[sym]!);
        var dsym = decode(distTree);
        if (dsym >= INFLATE_DIST_BASE.length) throw new Error('bad distance symbol');
        var dist = INFLATE_DIST_BASE[dsym]! + bits(INFLATE_DIST_EXTRA[dsym]!);
        var from = out.length - dist;
        if (from < 0) throw new Error('bad distance');
        for (var j = 0; j < len; j++) out.push(out[from + j]!);
      }
    }
  }
  return new Uint8Array(out);
}

