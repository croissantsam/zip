  // ----- Path data interpolation -----------------------------------------

  interface PathSegment {
    command: string;
    upper: string;
    rel: boolean;
    x: number;
    y: number;
    fromX: number;
    fromY: number;
    params: number[];
    qx: number;
    qy: number;
    cx1: number;
    cy1: number;
    cx2: number;
    cy2: number;
  }
  interface ParsedPath {
    segments: PathSegment[];
    empty: boolean;
  }

  var PATH_TOKEN = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/g;

  function parsePathSegments(text: string | null): ParsedPath | null {
    if (text === null || text === undefined) return null;
    var source = String(text).trim();
    if (source === '') return {segments: [], empty: true};
    var index = 0;
    var command = '';
    var segments = [];
    var currentX = 0, currentY = 0;
    var startX = 0, startY = 0;
    var lastControlX = 0, lastControlY = 0;
    var lastType = '';
    function skip(): void {
      while (index < source.length && /[\s,]/.test(source.charAt(index))) index++;
    }
    function readNumber(): number | null {
      skip();
      var match = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
      if (match === null) return null;
      index += match[0].length;
      return Number(match[0]);
    }
    function readFlag(): number | null {
      skip();
      var ch = source.charAt(index);
      if (ch === '0' || ch === '1') { index++; return Number(ch); }
      return null;
    }
    var count = 0;
    while (index < source.length) {
      skip();
      if (index >= source.length) break;
      var ch = source.charAt(index);
      if (/[a-zA-Z]/.test(ch)) {
        command = ch;
        index++;
      } else if (command === '') {
        return null;
      } else if (command === 'M') {
        command = 'L';
      } else if (command === 'm') {
        command = 'l';
      }
      var relative = command === command.toLowerCase();
      var upper = command.toUpperCase();
      var seg = {command: command, upper: upper} as PathSegment;
      if (upper === 'Z') {
        seg.x = startX; seg.y = startY;
        seg.rel = relative;
        currentX = startX; currentY = startY;
        segments.push(seg);
        lastType = 'Z';
        command = '';
        count++;
        continue;
      }
      if (upper === 'H') {
        var x = readNumber();
        if (x === null) return null;
        var absX = relative ? currentX + x : x;
        seg.params = [absX];
        seg.fromX = currentX; seg.fromY = currentY;
        seg.x = absX; seg.y = currentY;
        seg.rel = relative;
        segments.push(seg);
        currentX = absX;
        lastType = 'H';
        count++;
        continue;
      }
      if (upper === 'V') {
        var y = readNumber();
        if (y === null) return null;
        var absY = relative ? currentY + y : y;
        seg.params = [absY];
        seg.fromX = currentX; seg.fromY = currentY;
        seg.x = currentX; seg.y = absY;
        seg.rel = relative;
        segments.push(seg);
        currentY = absY;
        lastType = 'V';
        count++;
        continue;
      }
      if (upper === 'M' || upper === 'L' || upper === 'T') {
        var px = readNumber(), py = readNumber();
        if (px === null || py === null) return null;
        var ax = relative ? currentX + px : px;
        var ay = relative ? currentY + py : py;
        seg.params = [ax, ay];
        seg.fromX = currentX; seg.fromY = currentY;
        seg.x = ax; seg.y = ay;
        seg.rel = relative;
        if (upper === 'M') { startX = ax; startY = ay; }
        if (upper === 'T' && lastType === 'Q') {
          seg.qx = 2 * currentX - (segments.length > 0 ? segments[segments.length - 1]!.qx : currentX);
          seg.qy = 2 * currentY - (segments.length > 0 ? segments[segments.length - 1]!.qy : currentY);
        } else if (upper === 'T') {
          seg.qx = currentX; seg.qy = currentY;
        }
        segments.push(seg);
        currentX = ax; currentY = ay;
        lastType = upper;
        count++;
        continue;
      }
      if (upper === 'C' || upper === 'S' || upper === 'Q') {
        var p1x, p1y, p2x, p2y, endx, endy;
        if (upper === 'Q') {
          p1x = readNumber(); p1y = readNumber();
          endx = readNumber(); endy = readNumber();
          if (p1x === null || p1y === null || endx === null || endy === null) return null;
          if (relative) { p1x += currentX; p1y += currentY; endx += currentX; endy += currentY; }
          seg.params = [p1x, p1y, endx, endy];
          seg.qx = p1x; seg.qy = p1y;
          seg.x = endx; seg.y = endy;
        } else if (upper === 'S') {
          p2x = readNumber(); p2y = readNumber();
          endx = readNumber(); endy = readNumber();
          if (p2x === null || p2y === null || endx === null || endy === null) return null;
          if (relative) { p2x += currentX; p2y += currentY; endx += currentX; endy += currentY; }
          if (lastType === 'C' || lastType === 'S') {
            var previous = segments[segments.length - 1]!;
            p1x = 2 * currentX - previous.cx2;
            p1y = 2 * currentY - previous.cy2;
          } else {
            p1x = currentX; p1y = currentY;
          }
          seg.params = [p1x, p1y, p2x, p2y, endx, endy];
          seg.cx1 = p1x; seg.cy1 = p1y; seg.cx2 = p2x; seg.cy2 = p2y;
          seg.x = endx; seg.y = endy;
        } else {
          p1x = readNumber(); p1y = readNumber();
          p2x = readNumber(); p2y = readNumber();
          endx = readNumber(); endy = readNumber();
          if (p1x === null || p1y === null || p2x === null || p2y === null ||
              endx === null || endy === null) return null;
          if (relative) {
            p1x += currentX; p1y += currentY; p2x += currentX; p2y += currentY;
            endx += currentX; endy += currentY;
          }
          seg.params = [p1x, p1y, p2x, p2y, endx, endy];
          seg.cx1 = p1x; seg.cy1 = p1y; seg.cx2 = p2x; seg.cy2 = p2y;
          seg.x = endx; seg.y = endy;
        }
        seg.fromX = currentX; seg.fromY = currentY;
        seg.rel = relative;
        segments.push(seg);
        currentX = seg.x; currentY = seg.y;
        lastType = upper;
        count++;
        continue;
      }
      if (upper === 'A') {
        var rx = readNumber(), ry = readNumber(), angle = readNumber();
        var large = readFlag(), sweep = readFlag();
        var ax2 = readNumber(), ay2 = readNumber();
        if (rx === null || ry === null || angle === null || large === null ||
            sweep === null || ax2 === null || ay2 === null) return null;
        var end2x = relative ? currentX + ax2 : ax2;
        var end2y = relative ? currentY + ay2 : ay2;
        seg.params = [rx, ry, angle, large, sweep, end2x, end2y];
        seg.fromX = currentX; seg.fromY = currentY;
        seg.x = end2x; seg.y = end2y;
        seg.rel = relative;
        segments.push(seg);
        currentX = end2x; currentY = end2y;
        lastType = 'A';
        count++;
        continue;
      }
      return null;
    }
    return {segments: segments, empty: false};
  }

  function compatiblePathSegments(first: ParsedPath | null, second: ParsedPath | null): boolean {
    if (first === null || second === null) return false;
    if (first.empty && second.empty) return false;
    if (first.empty || second.empty) return false;
    if (first.segments.length === second.segments.length) {
      for (var i = 0; i < first.segments.length; i++) {
        if (first!.segments[i]!.upper !== second!.segments[i]!.upper) return false;
      }
      return true;
    }
    // Pair segments after reducing each to absolute canonical forms.
    return false;
  }

  function complementaryPathPair(first: ParsedPath | null, second: ParsedPath | null): boolean {
    if (first === null || second === null) return false;
    if (first.empty || second.empty) return false;
    if (first.segments.length !== second.segments.length) return false;
    for (var i = 0; i < first.segments.length; i++) {
      if (first!.segments[i]!.upper !== second!.segments[i]!.upper) return false;
    }
    return true;
  }

  function addPathData(firstText: string | null, secondText: string | null, element: SmilElement): string | null {
    var first = parsePathSegments(firstText);
    var second = parsePathSegments(secondText);
    if (!complementaryPathPair(first, second)) return null;
    var out: string[] = [];
    var currentX = 0, currentY = 0;
    for (var i = 0; i < first!.segments.length; i++) {
      var a = first!.segments[i]!, b = second!.segments[i]!;
      var command = a.command;
      var upper = a.upper;
      if (upper === 'Z') {
        out.push('Z');
        continue;
      }
      if (upper === 'H') {
        var h = a.params[0]! + b.params[0]!;
        out.push(command + ' ' + H.formatNumber(h));
        currentX = h;
        continue;
      }
      if (upper === 'V') {
        var v = a.params[0]! + b.params[0]!;
        out.push(command + ' ' + H.formatNumber(v));
        currentY = v;
        continue;
      }
      if (upper === 'M' || upper === 'L') {
        var mx = a.params[0]! + b.params[0]!, my = a.params[1]! + b.params[1]!;
        out.push(command + ' ' + H.formatNumber(mx) + ' ' + H.formatNumber(my));
        currentX = mx; currentY = my;
        continue;
      }
      if (upper === 'Q' || upper === 'T') {
        var values: number[] = [];
        for (var q = 0; q < a.params.length; q++) values.push(a.params[q]! + b.params[q]!);
        out.push(command + ' ' + serializeNumbers(values));
        currentX = values[values.length - 2]!;
        currentY = values[values.length - 1]!;
        continue;
      }
      if (upper === 'C' || upper === 'S') {
        var list: number[] = [];
        for (var c = 0; c < a.params.length; c++) list.push(a.params[c]! + b.params[c]!);
        out.push(command + ' ' + serializeNumbers(list));
        currentX = list[list.length - 2]!;
        currentY = list[list.length - 1]!;
        continue;
      }
      if (upper === 'A') {
        var arc: number[] = [];
        arc.push(a.params[0]! + b.params[0]!);
        arc.push(a.params[1]! + b.params[1]!);
        arc.push(a.params[2]! + b.params[2]!);
        arc.push(b.params[3]!);
        arc.push(b.params[4]!);
        arc.push(a.params[5]! + b.params[5]!);
        arc.push(a.params[6]! + b.params[6]!);
        out.push(command + ' ' + serializeNumbers(arc));
        currentX = arc[5]!; currentY = arc[6]!;
        continue;
      }
      return null;
    }
    return out.join(' ');
  }

  function interpolatePathData(fromText: string, toText: string, progress: number, element: SmilElement): string | null {
    var resolvedFrom = resolvePathText(fromText, element);
    var resolvedTo = resolvePathText(toText, element);
    var first = parsePathSegments(resolvedFrom);
    var second = parsePathSegments(resolvedTo);
    if (first === null || second === null) return progress < 0.5 ? fromText : toText;
    if (first.empty || second.empty) {
      if (first.empty && second.empty) return '';
      return progress < 0.5 ? (first.empty ? '' : resolvedFrom) : (second.empty ? '' : resolvedTo);
    }
    if (!complementaryPathPair(first, second)) {
      return progress < 0.5 ? resolvedFrom : resolvedTo;
    }
    var out: string[] = [];
    var currentX = 0, currentY = 0;
    var startX = 0, startY = 0;
    for (var i = 0; i < first.segments.length; i++) {
      var a = first!.segments[i]!, b = second!.segments[i]!;
      var upper = a.upper;
      if (upper === 'Z') {
        out.push('Z');
        currentX = startX; currentY = startY;
        continue;
      }
      var relative = b!.rel === true || b!.command === b!.command.toLowerCase();
      var interpolated: number[] = [];
      for (var p = 0; p < a.params.length; p++) {
        interpolated.push(a.params[p]! + (b.params[p]! - a.params[p]!) * progress);
      }
      if (upper === 'M') startX = interpolated[0]!, startY = interpolated[1]!;
      if (upper === 'H') {
        var hx = interpolated[0]!;
        if (relative) out.push('h ' + H.formatNumber(hx - currentX));
        else out.push((b.command === 'H' ? 'H ' : 'h ') + H.formatNumber(hx));
        currentX = hx;
        continue;
      }
      if (upper === 'V') {
        var vy = interpolated[0]!;
        if (relative) out.push('v ' + H.formatNumber(vy - currentY));
        else out.push((b.command === 'V' ? 'V ' : 'v ') + H.formatNumber(vy));
        currentY = vy;
        continue;
      }
      if (upper === 'M' || upper === 'L') {
        var x = interpolated[0]!, y = interpolated[1]!;
        if (relative) {
          out.push((upper === 'M' ? 'm ' : 'l ') +
            H.formatNumber(x - currentX) + ' ' + H.formatNumber(y - currentY));
        } else {
          out.push((upper === 'M' ? 'M ' : 'L ') +
            H.formatNumber(x) + ' ' + H.formatNumber(y));
        }
        currentX = x; currentY = y;
        continue;
      }
      if (upper === 'S') {
        var sx2 = a.params[2]! + (b.params[2]! - a.params[2]!) * progress;
        var sy2 = a.params[3]! + (b.params[3]! - a.params[3]!) * progress;
        var sex = a.params[4]! + (b.params[4]! - a.params[4]!) * progress;
        var sey = a.params[5]! + (b.params[5]! - a.params[5]!) * progress;
        if (relative) {
          out.push('s ' + serializeNumbers([sx2 - currentX, sy2 - currentY,
            sex - currentX, sey - currentY]));
        } else {
          out.push('S ' + serializeNumbers([sx2, sy2, sex, sey]));
        }
        currentX = sex; currentY = sey;
        continue;
      }
      if (upper === 'C') {
        if (relative) {
          var values = [
            interpolated[0]! - currentX, interpolated[1]! - currentY,
            interpolated[2]! - currentX, interpolated[3]! - currentY,
            interpolated[4]! - currentX, interpolated[5]! - currentY
          ];
          out.push('c ' + serializeNumbers(values));
        } else {
          out.push('C ' + serializeNumbers(interpolated));
        }
        currentX = interpolated[4]!; currentY = interpolated[5]!;
        continue;
      }
      if (upper === 'Q' || upper === 'T') {
        if (upper === 'T') {
          var tx = interpolated[0]!, ty = interpolated[1]!;
          if (relative) {
            out.push('t ' + H.formatNumber(tx - currentX) + ' ' + H.formatNumber(ty - currentY));
          } else {
            out.push('T ' + H.formatNumber(tx) + ' ' + H.formatNumber(ty));
          }
          currentX = tx; currentY = ty;
        } else {
          if (relative) {
            var qvalues = [
              interpolated[0]! - currentX, interpolated[1]! - currentY,
              interpolated[2]! - currentX, interpolated[3]! - currentY
            ];
            out.push('q ' + serializeNumbers(qvalues));
          } else {
            out.push('Q ' + serializeNumbers(interpolated));
          }
          currentX = interpolated[2]!; currentY = interpolated[3]!;
        }
        continue;
      }
      if (upper === 'A') {
        var arc: number[] = interpolated.slice();
        if (progress <= 0) {
          arc[3]! = a.params[3]!;
          arc[4]! = a.params[4]!;
        } else if (progress >= 1) {
          arc[3]! = b.params[3]!;
          arc[4]! = b.params[4]!;
        } else {
          arc[3]! = interpolated[3]! !== 0 ? 1 : 0;
          arc[4]! = interpolated[4]! !== 0 ? 1 : 0;
        }
        if (relative) {
          out.push('a ' + H.formatNumber(arc[0]!) + ' ' + H.formatNumber(arc[1]!) +
            ' ' + H.formatNumber(arc[2]!) + ' ' + arc[3]! + ' ' + arc[4]! +
            ' ' + H.formatNumber(arc[5]! - currentX) +
            ' ' + H.formatNumber(arc[6]! - currentY));
        } else {
          out.push('A ' + H.formatNumber(arc[0]!) + ' ' + H.formatNumber(arc[1]!) +
            ' ' + H.formatNumber(arc[2]!) + ' ' + arc[3]! + ' ' + arc[4]! +
            ' ' + H.formatNumber(arc[5]!) + ' ' + H.formatNumber(arc[6]!));
        }
        currentX = arc[5]!; currentY = arc[6]!;
        continue;
      }
      return null;
    }
    return out.join(' ');
  }

