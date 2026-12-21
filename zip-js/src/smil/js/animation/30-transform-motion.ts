  function computeTransformValue(animation: SmilElement, attr: string, element: SmilElement, base: string, progress: number, iteration: number): string | null {
    if (animation.localName === 'animateMotion') return computeMotionValue(animation, element, base, progress, iteration);
    var type = (animation.getAttribute('type') || 'translate').trim();
    if (type === '') type = 'translate';
    var values = splitValues(animation);
    var from = animation.getAttribute('from');
    var to = animation.getAttribute('to');
    var by = animation.getAttribute('by');
    if (values === null) {
      if (from !== null && to !== null) values = [from, to];
      else if (from !== null && by !== null) values = [from, from + ',' + by];
      else if (by !== null) values = ['0', by];
      else if (to !== null) values = ['0', to];
      else return null;
    }
    var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    var keyTimes = parseTimesAttribute(animation);
    var index, local;
    if (calcMode === 'discrete') {
      var count = values.length;
      if (keyTimes === null) {
        index = Math.min(count - 1, Math.floor(progress * count));
        local = 0;
      } else {
        index = 0;
        for (var i = 0; i < keyTimes.length; i++) {
          if (progress >= keyTimes[i]!) index = i;
        }
        if (index >= count) index = count - 1;
        local = 0;
      }
      var chosen = values[index]!;
      var chosenList = parseNumberList(chosen);
      return chosenList === null ? null : type + '(' + chosenList.map(H.formatNumber).join(', ') + ')';
    }
    var fromList = parseNumberList(values[0]);
    var toList = parseNumberList(values[values.length - 1]);
    if (fromList === null || toList === null || fromList.length !== toList.length) return null;
    var params: number[] = [];
    for (var p = 0; p < fromList.length; p++) {
      var start = fromList[p]!;
      var end = toList[p]!;
      var value = start + (end - start) * progress;
      if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
        value += (end - start) * iteration;
      }
      params.push(value);
    }
    return type + '(' + params.map(H.formatNumber).join(', ') + ')';
  }

  function parseMotionPoint(text: string): MotionPoint | null {
    var numbers = parseNumberList(text);
    if (numbers === null || numbers.length < 2) return null;
    return {x: numbers[0]!, y: numbers[1]!};
  }

  function motionKeyPointFraction(animation: SmilElement, progress: number) {
    var keyPointsText = animation.getAttribute('keyPoints');
    if (keyPointsText === null || keyPointsText === undefined ||
        String(keyPointsText).trim() === '') return progress;
    var rawParts = String(keyPointsText).split(';');
    if (rawParts.length > 1 && rawParts[rawParts.length - 1]!.trim() === '') rawParts.pop();
    var keyPoints: number[] = [];
    for (var i = 0; i < rawParts.length; i++) {
      var number = Number(rawParts[i]!.trim());
      if (!isFinite(number) || number < 0 || number > 1) return progress;
      keyPoints.push(number);
    }
    if (keyPoints.length === 0) return progress;
    if (keyPoints.length === 1) return keyPoints[0]!;
    var keyTimes = parseTimesAttribute(animation);
    if (keyTimes === null || keyTimes.length !== keyPoints.length) {
      keyTimes = [];
      for (var t = 0; t < keyPoints.length; t++) {
        keyTimes.push(t / (keyPoints.length - 1));
      }
    }
    if (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1) return progress;
    var index = 0;
    for (var k = 0; k < keyTimes.length - 1; k++) {
      if (progress >= keyTimes[k]!) index = k;
    }
    var motionMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    if (motionMode === 'discrete') {
      var discreteIndex = 0;
      for (var dm = 0; dm < keyTimes.length; dm++) {
        if (progress >= keyTimes[dm]!) discreteIndex = dm;
      }
      if (discreteIndex >= keyPoints.length) discreteIndex = keyPoints.length - 1;
      return keyPoints[discreteIndex]!;
    }
    var span = keyTimes[index + 1]! - keyTimes[index]!;
    var local = span > 0 ? (progress - keyTimes[index]!) / span : 1;
    if (local < 0) local = 0;
    if (local > 1) local = 1;
    var position = keyPoints[index]! + (keyPoints[index + 1]! - keyPoints[index]!) * local;
    if (position < 0) position = 0;
    if (position > 1) position = 1;
    return position;
  }

  interface MotionPoint { x: number; y: number; angle?: number; }
  interface SvgGeometryApi {
    shapeGeometry(target: unknown): unknown;
    geometryPointAt(geometry: unknown, progress: number): MotionPoint | null;
  }
  function motionPointAt(animation: SmilElement, progress: number, element: SmilElement, base: string): MotionPoint | null {
    var pathData = animation.getAttribute('path');
    var motionGeometry = null;
    if (pathData === null || pathData === undefined) {
      var mpath = typeof animation.querySelector === 'function'
        ? animation.querySelector('mpath') : null;
      if (mpath !== null) {
        var href = mpath.getAttribute('href');
        if (href === null || href === undefined) {
          href = mpath.getAttributeNS && mpath.getAttributeNS(XLINK_NS, 'href');
        }
        var target = findById(animation, String(href || '').replace(/^#/, ''));
        if (target && typeof target.getAttribute === 'function') {
          pathData = target.getAttribute('d');
          if (pathData === null) pathData = target.getAttribute('path');
          if (pathData === null && globalThis.__zipSvgGeometryAPI &&
              typeof (globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi).shapeGeometry === 'function') {
            try { motionGeometry = (globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi).shapeGeometry(target); } catch (error) {}
          }
        }
      }
    }
    if (motionGeometry !== null) {
      if (typeof (globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi).geometryPointAt === 'function') {
        return (globalThis.__zipSvgGeometryAPI as unknown as SvgGeometryApi).geometryPointAt(motionGeometry, progress);
      }
      return null;
    }
    if (pathData !== null && pathData !== undefined) {
      var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
      var hasMotionKeyPoints = animation.getAttribute('keyPoints') !== null &&
        String(animation.getAttribute('keyPoints')).trim() !== '';
      if (calcMode === 'discrete' && !hasMotionKeyPoints && typeof globalThis.__zipSvgPathVertices === 'function') {
        var vertices = globalThis.__zipSvgPathVertices(String(pathData)) as Array<{ x: number; y: number }>;
        if (vertices.length > 0) {
          var keyTimesDiscrete = parseTimesAttribute(animation);
          var vertexIndex = 0;
          if (keyTimesDiscrete !== null && keyTimesDiscrete.length === vertices.length) {
            for (var kd = 0; kd < keyTimesDiscrete.length; kd++) {
              if (progress >= keyTimesDiscrete[kd]!) vertexIndex = kd;
            }
          } else {
            vertexIndex = Math.min(vertices.length - 1, Math.floor(progress * vertices.length));
          }
          var chosenVertex = vertices[vertexIndex]!;
          var previousVertex = vertices[Math.max(0, vertexIndex - 1)]!;
          var direction = Math.atan2(chosenVertex.y - previousVertex.y,
            chosenVertex.x - previousVertex.x) * 180 / Math.PI;
          return {x: chosenVertex.x, y: chosenVertex.y, angle: direction};
        }
      }
      if (typeof globalThis.__zipSvgPathPointAt === 'function') {
        return globalThis.__zipSvgPathPointAt(String(pathData),
          motionKeyPointFraction(animation, progress)) as MotionPoint | null;
      }
      return null;
    }
    var values = splitValues(animation);
    if (values === null) {
      var from = animation.getAttribute('from');
      var to = animation.getAttribute('to');
      var by = animation.getAttribute('by');
      if (from !== null && to !== null) values = [from, to];
      else if (from !== null && by !== null) {
        var startPoint = parseMotionPoint(from), deltaPoint = parseMotionPoint(by);
        if (startPoint === null || deltaPoint === null) return null;
        values = [from, (startPoint.x + deltaPoint.x) + ',' + (startPoint.y + deltaPoint.y)];
      } else if (by !== null) {
        var basePoint = parseMotionPoint(base);
        if (basePoint === null) basePoint = {x: 0, y: 0};
        var stepPoint = parseMotionPoint(by);
        if (stepPoint === null) return null;
        values = [basePoint.x + ',' + basePoint.y,
          (basePoint.x + stepPoint.x) + ',' + (basePoint.y + stepPoint.y)];
      } else if (to !== null) {
        values = ['0,0', to];
      } else return null;
    }
    var points: MotionPoint[] = [];
    for (var i = 0; i < values.length; i++) {
      var point = parseMotionPoint(values[i]!);
      if (point === null) return null;
      points.push(point);
    }
    if (points.length === 1) return {x: points[0]!.x, y: points[0]!.y, angle: 0};
    var valuesCalcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    if (valuesCalcMode === 'discrete') {
      var valuesKeyTimes = parseTimesAttribute(animation);
      var pointIndex = 0;
      if (valuesKeyTimes !== null && valuesKeyTimes.length === points.length) {
        for (var kt = 0; kt < valuesKeyTimes.length; kt++) {
          if (progress >= valuesKeyTimes[kt]!) pointIndex = kt;
        }
      } else {
        pointIndex = Math.min(points.length - 1, Math.floor(progress * points.length));
      }
      var discretePoint = points[pointIndex]!;
      var priorPoint = points[Math.max(0, pointIndex - 1)]!;
      return {x: discretePoint.x, y: discretePoint.y,
        angle: Math.atan2(discretePoint.y - priorPoint.y,
          discretePoint.x - priorPoint.x) * 180 / Math.PI};
    }
    var scaled = progress * (points.length - 1);
    var index = Math.min(points.length - 2, Math.max(0, Math.floor(scaled)));
    var local = scaled - index;
    var a = points[index]!, b = points[index + 1]!;
    var dx = b.x - a.x, dy = b.y - a.y;
    return {x: a.x + dx * local, y: a.y + dy * local,
      angle: Math.atan2(dy, dx) * 180 / Math.PI};
  }

  function computeMotionValue(animation: SmilElement, element: SmilElement, base: string, progress: number, iteration: number): string | null {
    var point = motionPointAt(animation, progress, element, base);
    if (point === null) return null;
    var x = point.x, y = point.y;
    var angle = point.angle || 0;
    if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' && iteration > 0) {
      var endPoint = motionPointAt(animation, 1, element, base);
      if (endPoint !== null && isFinite(endPoint.x) && isFinite(endPoint.y)) {
        x += endPoint.x * iteration;
        y += endPoint.y * iteration;
      }
    }
    var rotate = animation.getAttribute('rotate');
    var rotation = 0;
    if (rotate === null || rotate === undefined || String(rotate).trim() === '') {
      rotation = 0;
    } else {
      var rotateText = String(rotate).trim().toLowerCase();
      if (rotateText === 'auto') rotation = angle;
      else if (rotateText === 'auto-reverse') rotation = angle + 180;
      else {
        var numeric = Number(rotateText);
        rotation = isFinite(numeric) ? numeric : 0;
      }
    }
    var result = 'translate(' + H.formatNumber(x) + ', ' + H.formatNumber(y) + ')';
    if (rotation !== 0) result += ' rotate(' + H.formatNumber(rotation) + ')';
    return result;
  }

  var NUMBER_ATTRIBUTES: Record<string, number> = {opacity: 1, offset: 1, pathLength: 1, divisor: 1, bias: 1,
    slope: 1, intercept: 1, amplitude: 1, exponent: 1, seed: 1, scale: 1,
    azimuth: 1, elevation: 1, z: 1, pointsAtX: 1, pointsAtY: 1, pointsAtZ: 1,
    diffuseConstant: 1, surfaceScale: 1, specularConstant: 1, specularExponent: 1,
    limitingConeAngle: 1, k1: 1, k2: 1, k3: 1, k4: 1};
  var INTEGER_ATTRIBUTES: Record<string, number> = {targetX: 1, targetY: 1, numOctaves: 1};
  var NUMBER_LIST_ATTRIBUTES: Record<string, number> = {rotate: 1, kernelMatrix: 1, stdDeviation: 1,
    baseFrequency: 1, radius: 1, kernelUnitLength: 1, order: 1};
  var COLOR_ATTRIBUTES: Record<string, number> = {fill: 1, stroke: 1, color: 1, 'stop-color': 1,
    'flood-color': 1, 'lighting-color': 1};
  var BOOLEAN_ATTRIBUTES: Record<string, number> = {preserveAlpha: 1};
  var LENGTH_ATTRIBUTES: Record<string, number> = {x: 1, y: 1, width: 1, height: 1, cx: 1, cy: 1, r: 1,
    rx: 1, ry: 1, x1: 1, y1: 1, x2: 1, y2: 1, dx: 1, dy: 1, fr: 1,
    'stroke-width': 1, 'stroke-dashoffset': 1, textLength: 1, startOffset: 1,
    markerWidth: 1, markerHeight: 1, refX: 1, refY: 1, 'font-size': 1};
