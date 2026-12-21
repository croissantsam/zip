function blurPasses(source: Float32Array, target: Float32Array, width: number, height: number, radius: number) {
  // Three box blurs approximate a Gaussian of the same radius.
  var scratch = new Float32Array(source.length);
  var sum, count;
  for (var pass = 0; pass < 3; pass++) {
    // Horizontal pass into scratch.
    for (var y = 0; y < height; y++) {
      var row = y * width;
      sum = 0;
      count = 0;
      for (var x = 0; x < width + radius; x++) {
        if (x < width) { sum += source[row + x]!; count++; }
        if (x - radius * 2 - 1 >= 0 && x - radius * 2 - 1 < width) {
          sum -= source[row + x - radius * 2 - 1]!;
          count--;
        }
        var out = x - radius;
        if (out >= 0 && out < width) {
          scratch[row + out] = count > 0 ? sum / count : 0;
        }
      }
    }
    // Vertical pass back into target.
    for (var x = 0; x < width; x++) {
      sum = 0;
      count = 0;
      for (var y = 0; y < height + radius; y++) {
        if (y < height) { sum += scratch[y * width + x]!; count++; }
        if (y - radius * 2 - 1 >= 0 && y - radius * 2 - 1 < height) {
          sum -= scratch[(y - radius * 2 - 1) * width + x]!;
          count--;
        }
        var outY = y - radius;
        if (outY >= 0 && outY < height) {
          target[outY * width + x] = count > 0 ? sum / count : 0;
        }
      }
    }
    source.set(target);
  }
  void target;
}

function blurCoverage(coverage: Float32Array, width: number, height: number, blur: number) {
  var radius = Math.max(1, Math.round(blur / 2));
  var target = new Float32Array(coverage.length);
  blurPasses(coverage, target, width, height, radius);
  return coverage;
}

interface CoverageContext {
  __zipData: {
    surface: { width: number; height: number; data: Uint8ClampedArray };
    matrix: number[];
    clip: Float32Array | null;
    state: { globalAlpha: number; globalCompositeOperation: string };
  };
}

interface CoveragePaint {
  kind: string;
  color?: { r: number; g: number; b: number; a: number };
  gradient?: unknown;
  pattern?: unknown;
}

// Paints a coverage buffer with a paint, using the state of the context.
function paintCoverage(
  ctx: CoverageContext,
  coverage: Float32Array,
  paint: CoveragePaint | null,
  skipShadow?: boolean
) {
  var record = ctx.__zipData;
  var surface = record.surface;
  var width = surface.width, height = surface.height;
  var data = surface.data;
  var inverse = matInverse(record.matrix);
  var clip = record.clip;
  var state = record.state;
  var globalAlpha = state.globalAlpha;
  var op = state.globalCompositeOperation;
  if (paint === null || paint === undefined) return;
  if (paint.kind !== 'color' && inverse === null) return;
  void skipShadow;
  var clearUncovered = op === 'copy' || op === 'source-in' || op === 'clear' ||
    op === 'source-out' || op === 'destination-atop' || op === 'destination-in';
  var color: PaintColor | null = null;
  var lastIndex = -1;
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      var index = y * width + x;
      var cover = coverage[index]!;
      if (clip !== null) {
        var clipValue = clip[index]! / 255;
        if (clipValue <= 0) continue;
        cover *= clipValue;
      }
      if (cover <= 0) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      if (paint.kind === 'color') {
        if (lastIndex !== -2) { color = paint.color as PaintColor; lastIndex = -2; }
      } else {
        var user = matApply(inverse!, x + 0.5, y + 0.5);
        color = paint.kind === 'gradient'
          ? evaluateGradient(paint.gradient as PaintGradient, user[0]!, user[1]!)
          : evaluatePattern(paint.pattern as PaintPattern, user[0]!, user[1]!);
      }
      if (color === null) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      var alpha = cover * color.a * globalAlpha;
      compositePixel(data, index * 4, color.r, color.g, color.b, alpha, op);
    }
  }
}
