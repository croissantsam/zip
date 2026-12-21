function parseCssMatrix(value: unknown): number[] {
  if (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) {
    if (value.length === 6) return [Number(value[0]!), Number(value[1]!), Number(value[2]!), Number(value[3]!), Number(value[4]!), Number(value[5]!)];
    if (value.length === 16) return [Number(value[0]!), Number(value[1]!), Number(value[4]!), Number(value[5]!), Number(value[12]!), Number(value[13]!)];
    throw new TypeError('the matrix array has the wrong length');
  }
  var text = String(value).trim();
  if (text === '' || text.toLowerCase() === 'none') return [1, 0, 0, 1, 0, 0];
  var matrix: number[] = [1, 0, 0, 1, 0, 0];
  function multiply(a: number[], b: number[]): number[] {
    return [
      a[0]! * b[0]! + a[2]! * b[1]!,
      a[1]! * b[0]! + a[3]! * b[1]!,
      a[0]! * b[2]! + a[2]! * b[3]!,
      a[1]! * b[2]! + a[3]! * b[3]!,
      a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
      a[1]! * b[4]! + a[3]! * b[5]! + a[5]!
    ];
  }
  function length(text: string): number | null {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px)?$/i.exec(text);
    return match === null ? null : Number(match[1]!);
  }
  function angle(text: string): number | null {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var amount = Number(match[1]!);
    var unit = (match[2]! || 'deg').toLowerCase();
    if (unit === 'rad') return amount * 180 / Math.PI;
    if (unit === 'grad') return amount * 0.9;
    if (unit === 'turn') return amount * 360;
    return amount;
  }
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var match: RegExpExecArray | null;
  var found = false;
  var rest = text;
  while ((match = pattern.exec(text)) !== null) {
    rest = rest.replace(match[0]!, '').trim();
    var name = match[1]!.toLowerCase();
    var args = match[2]!.trim().split(/[\s,]+/).filter(function (item: string) { return item !== ''; });
    var next: number[] | null = null;
    if (name === 'matrix' && args.length === 6) {
      var values = args.map(Number);
      if (values.every(isFinite)) next = values;
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      var tx = length(args[0]!);
      var ty = args.length === 2 ? length(args[1]!) : 0;
      if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
    } else if (name === 'translatex' && args.length === 1) {
      var txOnly = length(args[0]!);
      if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
    } else if (name === 'translatey' && args.length === 1) {
      var tyOnly = length(args[0]!);
      if (tyOnly !== null) next = [1, 0, 0, 1, 0, tyOnly];
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      var sx = Number(args[0]!);
      var sy = args.length === 2 ? Number(args[1]!) : sx;
      if (isFinite(sx) && isFinite(sy)) next = [sx, 0, 0, sy, 0, 0];
    } else if (name === 'scalex' && args.length === 1) {
      var sxOnly = Number(args[0]!);
      if (isFinite(sxOnly)) next = [sxOnly, 0, 0, 1, 0, 0];
    } else if (name === 'scaley' && args.length === 1) {
      var syOnly = Number(args[0]!);
      if (isFinite(syOnly)) next = [1, 0, 0, syOnly, 0, 0];
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      var deg = angle(args[0]!);
      if (deg !== null) {
        var radians = deg * Math.PI / 180;
        var cos = Math.cos(radians), sin = Math.sin(radians);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          var cx = length(args[1]!);
          var cy = length(args[2]!);
          if (cx === null || cy === null) next = null;
          else next = multiply([1, 0, 0, 1, cx, cy], multiply(next, [1, 0, 0, 1, -cx, -cy]));
        }
      }
    } else if (name === 'skewx' && args.length === 1) {
      var ax = angle(args[0]!);
      if (ax !== null) next = [1, 0, Math.tan(ax * Math.PI / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length === 1) {
      var ay = angle(args[0]!);
      if (ay !== null) next = [1, Math.tan(ay * Math.PI / 180), 0, 1, 0, 0];
    }
    if (next === null) throw new TypeError('the transform string is invalid');
    matrix = multiply(matrix, next);
    found = true;
  }
  if (!found || rest !== '') throw new TypeError('the transform string is invalid');
  return matrix;
}
