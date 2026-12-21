// --- Compositing ---

function blendChannel(mode: string, cb: number, cs: number): number {
  switch (mode) {
    case 'multiply': return cb * cs;
    case 'screen': return cb + cs - cb * cs;
    case 'overlay': return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken': return Math.min(cb, cs);
    case 'lighten': return Math.max(cb, cs);
    case 'color-dodge': return cb === 0 ? 0 : (cs >= 1 ? 1 : Math.min(1, cb / (1 - cs)));
    case 'color-burn': return cb === 1 ? 1 : (cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs));
    case 'hard-light': return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light':
      if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
      return cb + (2 * cs - 1) * (cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb) - cb);
    case 'difference': return Math.abs(cb - cs);
    case 'exclusion': return cb + cs - 2 * cb * cs;
    default: return cs;
  }
}

var BLEND_MODES = {
  multiply: true, screen: true, overlay: true, darken: true, lighten: true,
  'color-dodge': true, 'color-burn': true, 'hard-light': true,
  'soft-light': true, difference: true, exclusion: true, hue: true,
  saturation: true, color: true, luminosity: true
};

function compositePixel(data: Uint8ClampedArray, offset: number, sr: number, sg: number, sb: number, sa: number, op: string) {
  var dr = data[offset]! / 255, dg = data[offset + 1]! / 255, db = data[offset + 2]! / 255;
  var da = data[offset + 3]! / 255;
  if (op === 'clear') {
    data[offset] = 0;
    data[offset + 1] = 0;
    data[offset + 2] = 0;
    data[offset + 3] = 0;
    return;
  }
  if (sa <= 0) {
    if (op === 'copy' || op === 'source-in' || op === 'source-out' ||
        op === 'destination-atop' || op === 'destination-in') {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 0;
    }
    return;
  }
  if (sa >= 1 && op === 'source-over') {
    data[offset] = roundByte(sr);
    data[offset + 1] = roundByte(sg);
    data[offset + 2] = roundByte(sb);
    data[offset + 3] = 255;
    return;
  }
  var rs = sr / 255, gs = sg / 255, bs = sb / 255;
  var outA = 0, outR = 0, outG = 0, outB = 0;
  if ((BLEND_MODES as Record<string, boolean>)[op]! === true) {
    outA = sa + da - sa * da;
    var r = blendChannel(op, dr, rs), g = blendChannel(op, dg, gs), b = blendChannel(op, db, bs);
    outR = sa * (1 - da) * rs + sa * da * r + (1 - sa) * da * dr;
    outG = sa * (1 - da) * gs + sa * da * g + (1 - sa) * da * dg;
    outB = sa * (1 - da) * bs + sa * da * b + (1 - sa) * da * db;
  } else {
    var fa = 1, fb = 1 - sa;
    switch (op) {
      case 'destination-over': fa = 1 - da; fb = 1; break;
      case 'source-in': fa = da; fb = 0; break;
      case 'source-out': fa = 1 - da; fb = 0; break;
      case 'destination-in': fa = 0; fb = sa; break;
      case 'destination-out': fa = 0; fb = 1 - sa; break;
      case 'source-atop': fa = da; fb = 1 - sa; break;
      case 'destination-atop': fa = 1 - da; fb = sa; break;
      case 'xor': fa = 1 - da; fb = 1 - sa; break;
      case 'copy': fa = 1; fb = 0; break;
      case 'lighter': fa = 1; fb = 1; break;
      default: break;
    }
    if (op === 'lighter') {
      outA = Math.min(1, sa + da);
      outR = rs * sa + dr * da;
      outG = gs * sa + dg * da;
      outB = bs * sa + db * da;
      if (outA > 1) {
        outR = Math.min(1, outR);
        outG = Math.min(1, outG);
        outB = Math.min(1, outB);
      }
    } else {
      outA = sa * fa + da * fb;
      outR = rs * sa * fa + dr * da * fb;
      outG = gs * sa * fa + dg * da * fb;
      outB = bs * sa * fa + db * da * fb;
    }
  }
  if (!(outA > 0)) {
    data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0; data[offset + 3] = 0;
    return;
  }
  if (outA > 1) outA = 1;
  data[offset] = roundByte(outR / outA * 255);
  data[offset + 1] = roundByte(outG / outA * 255);
  data[offset + 2] = roundByte(outB / outA * 255);
  data[offset + 3] = roundByte(outA * 255);
}

