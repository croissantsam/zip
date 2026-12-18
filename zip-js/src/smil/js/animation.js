  // ----- Animation values -------------------------------------------------

  function splitValues(animation) {
    var values = animation.getAttribute('values');
    if (values === null || values === undefined) return null;
    var parts = String(values).split(';');
    if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    return parts;
  }

  function interpolationList(animation, attr, element, base) {
    var values = splitValues(animation);
    var from = animation.getAttribute('from');
    var to = animation.getAttribute('to');
    var by = animation.getAttribute('by');
    if (values !== null) return values;
    if (from !== null && to !== null) return [from, to];
    if (from !== null && by !== null) {
      var sum = byValue(from, by, attr, element);
      return sum === null ? null : [from, sum];
    }
    if (by !== null) {
      var computed = byValue(base, by, attr, element);
      return computed === null ? null : [base, computed];
    }
    if (to !== null) return [base, to];
    return null;
  }

  function isLengthListContext(attr, element) {
    return (attr === 'x' || attr === 'y' || attr === 'dx' || attr === 'dy') &&
      element && (element.localName === 'text' || element.localName === 'tspan' ||
      element.localName === 'textPath');
  }
  function parseLengthListInfo(text, attr, element) {
    var source = String(text).trim();
    if (source === '') return null;
    var tokens = source.split(/\s+/);
    var out = [];
    for (var i = 0; i < tokens.length; i++) {
      var parsed = parseLengthValue(tokens[i], element, attr);
      if (parsed === null) return null;
      var px = parsed.unit === '%' ? parsed.value * lengthBasisFor(attr, element) / 100 : parsed.px;
      out.push({value: parsed.value, unit: parsed.unit, px: px});
    }
    return out;
  }
  function parseLengthListPx(text, attr, element) {
    var info = parseLengthListInfo(text, attr, element);
    if (info === null) return null;
    var out = [];
    for (var i = 0; i < info.length; i++) out.push(info[i].px);
    return out;
  }
  function serializeLengthListInterpolation(fromInfo, toInfo, progress, attr, element) {
    var basis = lengthBasisFor(attr, element);
    var factors = {
      'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
      pt: 96 / 72, pc: 16
    };
    var out = [];
    for (var i = 0; i < fromInfo.length; i++) {
      var px = fromInfo[i].px + (toInfo[i].px - fromInfo[i].px) * progress;
      var chosen = progress <= 0.5 ? fromInfo[i] : toInfo[i];
      var unit = chosen.unit;
      if (unit === '') {
        out.push(H.formatNumber(px));
      } else if (unit === 'px' || unit === 'em' || unit === 'ex' ||
          unit === 'ch' || unit === 'rem') {
        out.push(H.formatNumber(px) + 'px');
      } else if (unit === '%') {
        out.push(H.formatNumber(px / basis * 100) + '%');
      } else if (factors[unit] !== undefined) {
        out.push(H.formatNumber(px / factors[unit]) + unit);
      } else {
        out.push(H.formatNumber(px));
      }
    }
    return out.join(' ');
  }
  function scalePathData(byText, amount) {
    var parsed = parsePathSegments(byText);
    if (parsed === null || parsed.empty) return null;
    var out = [];
    for (var i = 0; i < parsed.segments.length; i++) {
      var seg = parsed.segments[i];
      var upper = seg.upper;
      if (upper === 'Z') { out.push('Z'); continue; }
      var params = seg.params || [];
      if (upper === 'H') {
        out.push('H ' + H.formatNumber(params[0] * amount));
      } else if (upper === 'V') {
        out.push('V ' + H.formatNumber(params[0] * amount));
      } else if (upper === 'M' || upper === 'L' || upper === 'T') {
        out.push(upper + ' ' + serializeNumbers([params[0] * amount, params[1] * amount]));
      } else if (upper === 'Q') {
        out.push('Q ' + serializeNumbers([params[0] * amount, params[1] * amount,
          params[2] * amount, params[3] * amount]));
      } else if (upper === 'C') {
        var scaledC = [];
        for (var c = 0; c < params.length; c++) scaledC.push(params[c] * amount);
        out.push('C ' + serializeNumbers(scaledC));
      } else if (upper === 'S') {
        out.push('S ' + serializeNumbers([params[2] * amount, params[3] * amount,
          params[4] * amount, params[5] * amount]));
      } else if (upper === 'A') {
        out.push('A ' + H.formatNumber(params[0] * amount) + ' ' +
          H.formatNumber(params[1] * amount) + ' ' + H.formatNumber(params[2]) + ' ' +
          params[3] + ' ' + params[4] + ' ' + H.formatNumber(params[5] * amount) + ' ' +
          H.formatNumber(params[6] * amount));
      } else {
        return null;
      }
    }
    return out.join(' ');
  }
  function unwrapPathProperty(text) {
    var source = String(text).trim();
    var wrapped = /^path\(\s*['"]([\s\S]*)['"]\s*\)$/i.exec(source);
    return wrapped === null ? source : wrapped[1];
  }
  function resolvePathText(text, element) {
    var source = String(text).trim();
    var lower = source.toLowerCase();
    if (lower === 'inherit' || lower === 'unset') {
      var node = element ? element.parentNode : null;
      var depth = 0;
      while (node && node.nodeType === 1 && depth < 64) {
        var raw = null;
        if (typeof node.getAttribute === 'function') raw = node.getAttribute('d');
        var map = H.inlineMap(node);
        if (map.d !== undefined && String(map.d).trim() !== '') raw = map.d;
        if (raw !== null && raw !== undefined) {
          var candidate = String(raw).trim();
          var cLower = candidate.toLowerCase();
          if (candidate !== '' && cLower !== 'inherit' && cLower !== 'unset' && cLower !== 'none') {
            return unwrapPathProperty(candidate);
          }
        }
        node = node.parentNode;
        depth++;
      }
      return '';
    }
    if (lower === 'none') return '';
    if (/^path\(/i.test(source)) return unwrapPathProperty(source);
    return source;
  }

  function byValue(fromText, byText, attr, element) {
    if (attr === 'd' || attr === 'path') {
      if (String(fromText).trim() === '0') return scalePathData(byText, 1);
      return addPathData(fromText, byText, element);
    }
    if (attr === 'points' || attr === 'viewBox') {
      var a = parseNumberList(fromText), b = parseNumberList(byText);
      if (a === null || b === null || a.length !== b.length) return null;
      var result = [];
      for (var i = 0; i < a.length; i++) result.push(a[i] + b[i]);
      return serializeNumbers(result);
    }
    if (attr === 'orient') {
      var angleA = parseAngleValue(fromText), angleB = parseAngleValue(byText);
      if (angleA === null || angleB === null) return null;
      return formatAngle(angleA.degrees + angleB.degrees, angleA.unit);
    }
    var length = parseLengthValue(fromText, element, attr);
    var lengthBy = parseLengthValue(byText, element, attr);
    if (length !== null && lengthBy !== null &&
        (length.unit !== '' || lengthBy.unit !== '')) {
      if (length.unit === '%' && lengthBy.unit === '%') {
        return H.formatNumber(length.value + lengthBy.value) + '%';
      }
      if (length.unit === '%' || lengthBy.unit === '%') {
        var basis = lengthBasisFor(attr, element);
        var pxFrom = length.unit === '%' ? length.value * basis / 100 : length.px;
        var pxBy = lengthBy.unit === '%' ? lengthBy.value * basis / 100 : lengthBy.px;
        return H.formatNumber(pxFrom + pxBy) + 'px';
      }
      return H.formatNumber(length.px + lengthBy.px) + 'px';
    }
    var colorA = H.parseColorValue(resolveColor(fromText, element));
    var colorB = H.parseColorValue(resolveColor(byText, element));
    if (colorA !== null && colorB !== null) {
      return formatColorPrecise({
        r: colorA.r + colorB.r, g: colorA.g + colorB.g,
        b: colorA.b + colorB.b, a: colorA.a
      });
    }
    var numberA = parseNumberList(fromText), numberB = parseNumberList(byText);
    if (numberA !== null && numberB !== null && numberA.length === numberB.length) {
      var out = [];
      for (var n = 0; n < numberA.length; n++) out.push(numberA[n] + numberB[n]);
      return serializeNumbers(out);
    }
    return null;
  }

  var ANGLE_ATTRIBUTES = {orient: true};
  function formatColorPrecise(color) {
    var r = H.formatNumber(color.r), g = H.formatNumber(color.g), b = H.formatNumber(color.b);
    if (color.a === undefined || color.a >= 1) return 'rgb(' + r + ', ' + g + ', ' + b + ')';
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + H.formatNumber(color.a) + ')';
  }

  function addAnimationValues(baseText, valueText, attr, element) {
    if (attr === 'd' || attr === 'path') return addPathData(baseText, valueText, element);
    var result = byValue(baseText, valueText, attr, element);
    if (result !== null) return result;
    if (attr === 'points' || attr === 'viewBox') {
      var a = parseNumberList(baseText), b = parseNumberList(valueText);
      if (a !== null && b !== null && a.length === b.length) {
        var list = [];
        for (var i = 0; i < a.length; i++) list.push(a[i] + b[i]);
        return serializeNumbers(list);
      }
    }
    return valueText;
  }

  function interpolationValue(template, progress) {
    return template + (progress - template);
  }

  function interpolateScalar(fromText, toText, progress, attr, element) {
    var inheritInvolved = String(fromText).trim().toLowerCase() === 'inherit' ||
      String(toText).trim().toLowerCase() === 'inherit';
    if (!inheritInvolved && (progress === 0 || progress === 1)) {
      if (isLengthListContext(attr, element)) {
        var fromEarly = parseLengthListInfo(fromText, attr, element);
        var toEarly = parseLengthListInfo(toText, attr, element);
        if (fromEarly !== null && toEarly !== null && fromEarly.length === toEarly.length) {
          return serializeLengthListInterpolation(fromEarly, toEarly, progress, attr, element);
        }
      }
      return progress === 0 ? fromText : toText;
    }
    if (attr === 'd' || attr === 'path') return interpolatePathData(fromText, toText, progress, element);
    if (isLengthListContext(attr, element)) {
      var fromList = parseLengthListInfo(fromText, attr, element);
      var toList = parseLengthListInfo(toText, attr, element);
      if (fromList === null || toList === null) return progress < 0.5 ? fromText : toText;
      if (fromList.length !== toList.length) return progress < 0.5 ? fromText : toText;
      return serializeLengthListInterpolation(fromList, toList, progress, attr, element);
    }
    if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
      var angleA = parseAngleValue(fromText), angleB = parseAngleValue(toText);
      if (angleA === null || angleB === null) return progress < 0.5 ? fromText : toText;
      var degrees = angleA.degrees + (angleB.degrees - angleA.degrees) * progress;
      var unit = progress <= 0.5 ? angleA.unit : angleB.unit;
      return formatAngle(degrees, unit);
    }
    if (attr === 'points' || attr === 'viewBox') {
      var a = parseNumberList(fromText), b = parseNumberList(toText);
      if (a === null || b === null || a.length !== b.length) {
        return progress < 0.5 ? fromText : toText;
      }
      var out = [];
      for (var i = 0; i < a.length; i++) out.push(a[i] + (b[i] - a[i]) * progress);
      return serializeNumbers(out);
    }
    var colorA = H.parseColorValue(resolveColor(fromText, element));
    var colorB = H.parseColorValue(resolveColor(toText, element));
    if (colorA !== null && colorB !== null) {
      return formatColorPrecise({
        r: colorA.r + (colorB.r - colorA.r) * progress,
        g: colorA.g + (colorB.g - colorA.g) * progress,
        b: colorA.b + (colorB.b - colorA.b) * progress,
        a: colorA.a + (colorB.a - colorA.a) * progress
      });
    }
    var lengthA = parseLengthValue(fromText, element, attr);
    var lengthB = parseLengthValue(toText, element, attr);
    if (lengthA !== null && lengthB !== null) {
      if (lengthA.unit === '%' || lengthB.unit === '%') {
        if (lengthA.unit === lengthB.unit) {
          return H.formatNumber(lengthA.value +
            (lengthB.value - lengthA.value) * progress) + lengthA.unit;
        }
        var basis = lengthBasisFor(attr, element);
        var pxA = lengthA.unit === '%' ? lengthA.value * basis / 100 : lengthA.px;
        var pxB = lengthB.unit === '%' ? lengthB.value * basis / 100 : lengthB.px;
        return H.formatNumber(pxA + (pxB - pxA) * progress) + 'px';
      }
      var px = lengthA.px + (lengthB.px - lengthA.px) * progress;
      var chosen = progress <= 0.5 ? lengthA : lengthB;
      if (chosen.unit === '') {
        return H.formatNumber(px);
      }
      if (chosen.unit === 'px' || chosen.unit === 'em' || chosen.unit === 'ex' ||
          chosen.unit === 'ch' || chosen.unit === 'rem') {
        return H.formatNumber(px) + 'px';
      }
      var font = fontSizeOf(element);
      var factors = {
        'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
        pt: 96 / 72, pc: 16, em: font, ex: font / 2, ch: font / 2, rem: 16
      };
      var factor = factors[chosen.unit] || 1;
      return H.formatNumber(px / factor) + chosen.unit;
    }
    var numberA = parseNumberList(fromText), numberB = parseNumberList(toText);
    if (numberA !== null && numberB !== null) {
      if (numberA.length === 1 && numberB.length === 2) numberA = [numberA[0], numberA[0]];
      else if (numberA.length === 2 && numberB.length === 1) numberB = [numberB[0], numberB[0]];
      if (numberA.length === numberB.length) {
        if (numberA.length === 1) {
          return H.formatNumber(numberA[0] + (numberB[0] - numberA[0]) * progress);
        }
        var listOut = [];
        for (var n = 0; n < numberA.length; n++) {
          listOut.push(numberA[n] + (numberB[n] - numberA[n]) * progress);
        }
        return serializeNumbers(listOut);
      }
    }
    return progress < 0.5 ? fromText : toText;
  }

  function splineAt(progress, keyTimes, keySplines) {
    if (keyTimes === null || keySplines === null || progress <= keyTimes[0]) return 0;
    if (progress >= keyTimes[keyTimes.length - 1]) return 1;
    for (var i = 0; i < keyTimes.length - 1; i++) {
      if (progress >= keyTimes[i] && progress <= keyTimes[i + 1]) {
        var span = keyTimes[i + 1] - keyTimes[i];
        var local = span > 0 ? (progress - keyTimes[i]) / span : 0;
        var spline = keySplines[i];
        if (spline === undefined || spline === null) return local;
        var curve = H.parseEasing('cubic-bezier(' + spline.join(',') + ')');
        return curve(local);
      }
    }
    return progress;
  }

  function parseTimesAttribute(animation) {
    var text = animation.getAttribute('keyTimes');
    if (text === null || text === undefined) return null;
    var parts = String(text).trim().split(';');
    if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    var times = [];
    for (var i = 0; i < parts.length; i++) {
      var number = Number(parts[i].trim());
      if (!isFinite(number)) return null;
      times.push(number);
    }
    return times;
  }

  function parseSplinesAttribute(animation) {
    var text = animation.getAttribute('keySplines');
    if (text === null || text === undefined) return null;
    var groups = String(text).trim().split(';');
    if (groups.length > 1 && groups[groups.length - 1].trim() === '') groups.pop();
    var result = [];
    for (var i = 0; i < groups.length; i++) {
      var parts = groups[i].trim().split(/[\s,]+/);
      if (parts.length !== 4) return null;
      var values = [];
      for (var p = 0; p < 4; p++) {
        var number = Number(parts[p]);
        if (!isFinite(number)) return null;
        values.push(number);
      }
      if (values[0] < 0 || values[0] > 1 || values[1] < 0 || values[1] > 1 ||
          values[2] < 0 || values[2] > 1 || values[3] < 0 || values[3] > 1) {
        return null;
      }
      result.push(values);
    }
    return result.length === 0 ? null : result;
  }

  function computeTransformValue(animation, attr, element, base, progress, iteration) {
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
          if (progress >= keyTimes[i]) index = i;
        }
        if (index >= count) index = count - 1;
        local = 0;
      }
      var chosen = values[index];
      var chosenList = parseNumberList(chosen);
      return chosenList === null ? null : type + '(' + chosenList.map(H.formatNumber).join(', ') + ')';
    }
    var fromList = parseNumberList(values[0]);
    var toList = parseNumberList(values[values.length - 1]);
    if (fromList === null || toList === null || fromList.length !== toList.length) return null;
    var params = [];
    for (var p = 0; p < fromList.length; p++) {
      var start = fromList[p];
      var end = toList[p];
      var value = start + (end - start) * progress;
      if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
        value += (end - start) * iteration;
      }
      params.push(value);
    }
    return type + '(' + params.map(H.formatNumber).join(', ') + ')';
  }

  function parseMotionPoint(text) {
    var numbers = parseNumberList(text);
    if (numbers === null || numbers.length < 2) return null;
    return {x: numbers[0], y: numbers[1]};
  }

  function motionKeyPointFraction(animation, progress) {
    var keyPointsText = animation.getAttribute('keyPoints');
    if (keyPointsText === null || keyPointsText === undefined ||
        String(keyPointsText).trim() === '') return progress;
    var rawParts = String(keyPointsText).split(';');
    if (rawParts.length > 1 && rawParts[rawParts.length - 1].trim() === '') rawParts.pop();
    var keyPoints = [];
    for (var i = 0; i < rawParts.length; i++) {
      var number = Number(rawParts[i].trim());
      if (!isFinite(number) || number < 0 || number > 1) return progress;
      keyPoints.push(number);
    }
    if (keyPoints.length === 0) return progress;
    if (keyPoints.length === 1) return keyPoints[0];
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
      if (progress >= keyTimes[k]) index = k;
    }
    var motionMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    if (motionMode === 'discrete') {
      var discreteIndex = 0;
      for (var dm = 0; dm < keyTimes.length; dm++) {
        if (progress >= keyTimes[dm]) discreteIndex = dm;
      }
      if (discreteIndex >= keyPoints.length) discreteIndex = keyPoints.length - 1;
      return keyPoints[discreteIndex];
    }
    var span = keyTimes[index + 1] - keyTimes[index];
    var local = span > 0 ? (progress - keyTimes[index]) / span : 1;
    if (local < 0) local = 0;
    if (local > 1) local = 1;
    var position = keyPoints[index] + (keyPoints[index + 1] - keyPoints[index]) * local;
    if (position < 0) position = 0;
    if (position > 1) position = 1;
    return position;
  }

  function motionPointAt(animation, progress, element) {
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
              typeof globalThis.__zipSvgGeometryAPI.shapeGeometry === 'function') {
            try { motionGeometry = globalThis.__zipSvgGeometryAPI.shapeGeometry(target); } catch (error) {}
          }
        }
      }
    }
    if (motionGeometry !== null) {
      if (typeof globalThis.__zipSvgGeometryAPI.geometryPointAt === 'function') {
        return globalThis.__zipSvgGeometryAPI.geometryPointAt(motionGeometry, progress);
      }
      return null;
    }
    if (pathData !== null && pathData !== undefined) {
      var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
      var hasMotionKeyPoints = animation.getAttribute('keyPoints') !== null &&
        String(animation.getAttribute('keyPoints')).trim() !== '';
      if (calcMode === 'discrete' && !hasMotionKeyPoints && typeof globalThis.__zipSvgPathVertices === 'function') {
        var vertices = globalThis.__zipSvgPathVertices(String(pathData));
        if (vertices.length > 0) {
          var keyTimesDiscrete = parseTimesAttribute(animation);
          var vertexIndex = 0;
          if (keyTimesDiscrete !== null && keyTimesDiscrete.length === vertices.length) {
            for (var kd = 0; kd < keyTimesDiscrete.length; kd++) {
              if (progress >= keyTimesDiscrete[kd]) vertexIndex = kd;
            }
          } else {
            vertexIndex = Math.min(vertices.length - 1, Math.floor(progress * vertices.length));
          }
          var chosenVertex = vertices[vertexIndex];
          var previousVertex = vertices[Math.max(0, vertexIndex - 1)];
          var direction = Math.atan2(chosenVertex.y - previousVertex.y,
            chosenVertex.x - previousVertex.x) * 180 / Math.PI;
          return {x: chosenVertex.x, y: chosenVertex.y, angle: direction};
        }
      }
      if (typeof globalThis.__zipSvgPathPointAt === 'function') {
        return globalThis.__zipSvgPathPointAt(String(pathData),
          motionKeyPointFraction(animation, progress));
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
    var points = [];
    for (var i = 0; i < values.length; i++) {
      var point = parseMotionPoint(values[i]);
      if (point === null) return null;
      points.push(point);
    }
    if (points.length === 1) return {x: points[0].x, y: points[0].y, angle: 0};
    var valuesCalcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    if (valuesCalcMode === 'discrete') {
      var valuesKeyTimes = parseTimesAttribute(animation);
      var pointIndex = 0;
      if (valuesKeyTimes !== null && valuesKeyTimes.length === points.length) {
        for (var kt = 0; kt < valuesKeyTimes.length; kt++) {
          if (progress >= valuesKeyTimes[kt]) pointIndex = kt;
        }
      } else {
        pointIndex = Math.min(points.length - 1, Math.floor(progress * points.length));
      }
      var discretePoint = points[pointIndex];
      var priorPoint = points[Math.max(0, pointIndex - 1)];
      return {x: discretePoint.x, y: discretePoint.y,
        angle: Math.atan2(discretePoint.y - priorPoint.y,
          discretePoint.x - priorPoint.x) * 180 / Math.PI};
    }
    var scaled = progress * (points.length - 1);
    var index = Math.min(points.length - 2, Math.max(0, Math.floor(scaled)));
    var local = scaled - index;
    var a = points[index], b = points[index + 1];
    var dx = b.x - a.x, dy = b.y - a.y;
    return {x: a.x + dx * local, y: a.y + dy * local,
      angle: Math.atan2(dy, dx) * 180 / Math.PI};
  }

  function computeMotionValue(animation, element, base, progress, iteration) {
    var point = motionPointAt(animation, progress, element);
    if (point === null) return null;
    var x = point.x, y = point.y;
    var angle = point.angle || 0;
    if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' && iteration > 0) {
      var endPoint = motionPointAt(animation, 1, element);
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

  var NUMBER_ATTRIBUTES = {opacity: 1, offset: 1, pathLength: 1, divisor: 1, bias: 1,
    slope: 1, intercept: 1, amplitude: 1, exponent: 1, seed: 1, scale: 1,
    azimuth: 1, elevation: 1, z: 1, pointsAtX: 1, pointsAtY: 1, pointsAtZ: 1,
    diffuseConstant: 1, surfaceScale: 1, specularConstant: 1, specularExponent: 1,
    limitingConeAngle: 1, k1: 1, k2: 1, k3: 1, k4: 1};
  var INTEGER_ATTRIBUTES = {targetX: 1, targetY: 1, numOctaves: 1};
  var NUMBER_LIST_ATTRIBUTES = {rotate: 1, kernelMatrix: 1, stdDeviation: 1,
    baseFrequency: 1, radius: 1, kernelUnitLength: 1, order: 1};
  var COLOR_ATTRIBUTES = {fill: 1, stroke: 1, color: 1, 'stop-color': 1,
    'flood-color': 1, 'lighting-color': 1};
  var BOOLEAN_ATTRIBUTES = {preserveAlpha: 1};
  var LENGTH_ATTRIBUTES = {x: 1, y: 1, width: 1, height: 1, cx: 1, cy: 1, r: 1,
    rx: 1, ry: 1, x1: 1, y1: 1, x2: 1, y2: 1, dx: 1, dy: 1, fr: 1,
    'stroke-width': 1, 'stroke-dashoffset': 1, textLength: 1, startOffset: 1,
    markerWidth: 1, markerHeight: 1, refX: 1, refY: 1, 'font-size': 1};
  function validateAnimationValues(attr, values, element) {
    for (var i = 0; i < values.length; i++) {
      var text = String(values[i]).trim();
      var lower = text.toLowerCase();
      if (text === '' || lower === 'inherit' || lower === 'unset') continue;
      if (NUMBER_ATTRIBUTES[attr] || INTEGER_ATTRIBUTES[attr]) {
        var numbers = parseNumberList(text);
        if (numbers === null || numbers.length !== 1) return false;
      } else if (NUMBER_LIST_ATTRIBUTES[attr]) {
        if (parseNumberList(text) === null) return false;
      } else if (COLOR_ATTRIBUTES[attr]) {
        if (lower === 'none' || lower === 'currentcolor' || lower === 'context-fill' ||
            lower === 'context-stroke' || /^url\(/i.test(text)) continue;
        if (H.parseColorValue(resolveColor(text, element)) === null) return false;
      } else if (BOOLEAN_ATTRIBUTES[attr]) {
        if (lower !== 'true' && lower !== 'false') return false;
      } else if (attr === 'points') {
        var ptParts = H.splitList(text);
        if (ptParts.length === 0 || ptParts.length % 2 !== 0) return false;
        for (var pp = 0; pp < ptParts.length; pp++) {
          var pn = Number(ptParts[pp]);
          if (!isFinite(pn)) return false;
        }
      } else if (LENGTH_ATTRIBUTES[attr]) {
        var parts = H.splitList(text);
        if (parts.length === 0) return false;
        for (var p = 0; p < parts.length; p++) {
          if (parseLengthValue(parts[p], element, attr) === null) return false;
        }
      }
    }
    return true;
  }
  function valuesInterpolable(fromText, toText, attr, element) {
    if (fromText === toText || attr === 'd' || attr === 'path') return true;
    if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
      return parseAngleValue(fromText) !== null && parseAngleValue(toText) !== null;
    }
    if (attr === 'points' || attr === 'viewBox') {
      var pa = parseNumberList(fromText), pb = parseNumberList(toText);
      return pa !== null && pb !== null && pa.length === pb.length;
    }
    if (H.parseColorValue(resolveColor(fromText, element)) !== null &&
        H.parseColorValue(resolveColor(toText, element)) !== null) return true;
    if (isLengthListContext(attr, element)) {
      return parseLengthListPx(fromText, attr, element) !== null &&
        parseLengthListPx(toText, attr, element) !== null;
    }
    if (parseLengthValue(fromText, element, attr) !== null &&
        parseLengthValue(toText, element, attr) !== null) return true;
    var na = parseNumberList(fromText), nb = parseNumberList(toText);
    if (na !== null && nb !== null) {
      if ((na.length === 1 && nb.length === 2) || (na.length === 2 && nb.length === 1)) return true;
      return na.length === nb.length;
    }
    return false;
  }

  function valueAt(animation, element, attr, base, time, root) {
    var phase = animationPhase(animation, root, time);
    if (phase === null) return null;
    var info = phase.info;
    var active = phase.active;
    if (!active && !phase.frozen) return null;
    if (animation.localName === 'animateMotion' && attr !== 'transform') return null;
    var progress = 0;
    var iteration = 0;
    var dur = info.dur;
    var total = info.end === Infinity ? Infinity : info.end - info.start;
    var elapsed = Math.max(0, Math.min(time, info.end) - info.start);
    if (isFinite(dur) && dur > 0) {
      if (phase.frozen || (time >= info.end && isFinite(total))) {
        elapsed = isFinite(total) ? total : elapsed;
      }
      var maxIterations = info.repeat.count;
      iteration = Math.floor(elapsed / dur + 1e-12);
      var fraction = elapsed / dur - iteration;
      if (phase.frozen || (time >= info.end && isFinite(total))) {
        if (isFinite(maxIterations) && iteration >= maxIterations) {
          iteration = Math.max(0, Math.ceil(maxIterations) - 1);
          fraction = maxIterations - iteration;
          if (fraction > 1) fraction = 1;
        } else if (fraction === 0 && iteration > 0) {
          iteration -= 1;
          fraction = 1;
        }
      }
      if (!isFinite(maxIterations) && info.repeat.repeatDur < Infinity &&
          elapsed >= info.repeat.repeatDur) {
        var rd = info.repeat.repeatDur;
        iteration = Math.floor(rd / dur);
        fraction = rd / dur - iteration;
        if (fraction < 1e-9 && iteration > 0 &&
            (phase.frozen || (time >= info.end && isFinite(total)))) {
          iteration -= 1;
          fraction = 1;
        }
      }
      if (fraction < 0) fraction = 0;
      if (fraction > 1 && !isFinite(info.end - info.start)) fraction = 0;
      if (phase.frozen && fraction > 1) fraction = 1;
      var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
      var keyTimes = parseTimesAttribute(animation);
      var keySplines = parseSplinesAttribute(animation);
      if (calcMode === 'paced') {
        keyTimes = null;
        keySplines = null;
      }
      if (calcMode === 'spline') {
        if (keySplines === null) return null;
        if (keyTimes !== null && keyTimes.length > 1 &&
            (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1)) return null;
      }
      progress = fraction;
      if (calcMode === 'paced') {
        var pacedValues = splitValues(animation);
        if (pacedValues === null) {
          var pacedFrom = animation.getAttribute('from');
          var pacedTo = animation.getAttribute('to');
          if (pacedFrom !== null && pacedTo !== null) pacedValues = [pacedFrom, pacedTo];
        }
        if (pacedValues !== null && pacedValues.length > 1) {
          var pacedNumbers = [];
          var pacedOK = true;
          for (var pv = 0; pv < pacedValues.length; pv++) {
            var pnum = Number(String(pacedValues[pv]).trim());
            if (!isFinite(pnum)) { pacedOK = false; break; }
            pacedNumbers.push(pnum);
          }
          if (pacedOK) {
            var pacedDistances = [];
            var pacedTotal = 0;
            for (var pd = 0; pd < pacedNumbers.length - 1; pd++) {
              var dist = Math.abs(pacedNumbers[pd + 1] - pacedNumbers[pd]);
              pacedDistances.push(dist);
              pacedTotal += dist;
            }
            if (pacedTotal > 0) {
              var pacedAcc = 0;
              var pacedIndex = 0;
              var pacedLocal = 0;
              for (var ps = 0; ps < pacedDistances.length; ps++) {
                var pSpan = pacedDistances[ps] / pacedTotal;
                if (progress <= pacedAcc + pSpan || ps === pacedDistances.length - 1) {
                  pacedIndex = ps;
                  pacedLocal = pSpan > 0 ? (progress - pacedAcc) / pSpan : 1;
                  break;
                }
                pacedAcc += pSpan;
              }
              pacedLocal = Math.max(0, Math.min(1, pacedLocal));
              progress = (pacedIndex + pacedLocal) / (pacedValues.length - 1);
              progress = Math.max(0, Math.min(1, progress));
            }
          }
        }
      }
      if (animation.localName === 'animateTransform' || animation.localName === 'animateMotion') {
        return computeTransformValue(animation, attr, element, base, progress, iteration);
      }
      if (animation.localName === 'set') {
        var to = animation.getAttribute('to');
        return to === null || to === undefined ? null : String(to);
      }
      var values = splitValues(animation);
      if (values === null) {
        var from = animation.getAttribute('from');
        var toAttr = animation.getAttribute('to');
        var by = animation.getAttribute('by');
        if (from !== null && toAttr !== null) values = [from, toAttr];
        else if (from !== null && by !== null) {
          var sum = byValue(from, by, attr, element);
          if (sum === null) return null;
          values = [from, sum];
        } else if (by !== null) {
          var computed = byValue(base, by, attr, element);
          if (computed === null) return null;
          values = [base, computed];
        } else if (toAttr !== null) values = [base, toAttr];
        else return null;
      }
      if ((attr === 'd' || attr === 'path') && by !== null && from === null && toAttr === null && values.length === 2 &&
          (by !== null && animation.getAttribute('values') === null)) {
        var hasByOnly = animation.getAttribute('from') === null &&
          animation.getAttribute('to') === null && animation.getAttribute('values') === null;
        if (hasByOnly) {
          var additiveAttr = (animation.getAttribute('additive') || 'replace').toLowerCase();
          var accumulateAttr = (animation.getAttribute('accumulate') || 'none').toLowerCase();
          if (additiveAttr === 'sum' || accumulateAttr === 'sum') {
            var byAmount = progress + (accumulateAttr === 'sum' ? iteration : 0);
            var scaledBy = scalePathData(by, byAmount);
            if (scaledBy === null) return null;
            if (additiveAttr === 'sum') return scaledBy;
            var composed = addAnimationValues(base, scaledBy, attr, element);
            return composed === null ? null : composed;
          }
        }
      }
      if (!validateAnimationValues(attr, values, element)) return null;
      if (calcMode === 'spline' && keyTimes === null && values.length > 1) {
        keyTimes = [];
        for (var evenIndex = 0; evenIndex < values.length; evenIndex++) {
          keyTimes.push(evenIndex / (values.length - 1));
        }
      }
      var mode = calcMode;
      var discreteLike = mode === 'discrete' || attr === 'class' ||
        attr === 'visibility' || attr === 'display' || attr === 'attributeName' ||
        attr === 'type' || attr === 'marker-end' || attr === 'marker-start' ||
        attr === 'marker-mid';
      if (!discreteLike && mode !== 'spline' && values.length >= 2 &&
          !valuesInterpolable(values[0], values[1], attr, element)) {
        discreteLike = true;
      }
      if (discreteLike) {
        var count = values.length;
        var selected = 0;
        if (keyTimes !== null && keyTimes.length === count) {
          for (var k = 0; k < keyTimes.length; k++) {
            if (progress >= keyTimes[k]) selected = k;
          }
        } else if (BOOLEAN_ATTRIBUTES[attr] && mode !== 'discrete') {
          selected = Math.max(0, Math.min(count - 1, Math.ceil(progress * count) - 1));
        } else {
          selected = Math.max(0, Math.min(count - 1, Math.floor(progress * count)));
        }
        var discreteValue = values[selected] === undefined ? values[count - 1] : values[selected];
        if (typeof discreteValue === 'string') discreteValue = discreteValue.trim();
        if (discreteValue === 'inherit') return base;
        if ((mode === 'discrete' || discreteLike) &&
            (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' &&
            iteration > 0) {
          var discreteAcc = discreteValue;
          var discreteLast = values[values.length - 1];
          for (var dacc = 0; dacc < iteration; dacc++) {
            var summedDiscrete = addAnimationValues(discreteAcc, discreteLast, attr, element);
            if (summedDiscrete === null) break;
            discreteAcc = summedDiscrete;
          }
          discreteValue = discreteAcc;
        }
        return discreteValue;
      }
      if (values.length === 1) return values[0];
      if (keyTimes !== null && keyTimes.length === values.length) {
        var left = 0;
        for (var kt = 0; kt < keyTimes.length - 1; kt++) {
          if (progress >= keyTimes[kt]) left = kt;
        }
        if (progress <= keyTimes[0]) left = 0;
        var right = Math.min(values.length - 1, left + 1);
        var span = keyTimes[right] - keyTimes[left];
        var local = span > 0 ? (progress - keyTimes[left]) / span : 1;
        if (keySplines !== null && keySplines[left] !== undefined) {
          local = H.parseEasing('cubic-bezier(' + keySplines[left].join(',') + ')')(
            Math.max(0, Math.min(1, local)));
        }
        var interpolated = interpolateScalar(values[left], values[right], local, attr, element);
        if (interpolated !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
          var lastValue = values[values.length - 1];
          for (var it = 0; it < iteration; it++) {
            interpolated = addAnimationValues(interpolated, lastValue, attr, element);
          }
        }
        return interpolated;
      }
      var pairIndex = 0;
      if (values.length > 2) {
        var scaledIndex = progress * (values.length - 1);
        pairIndex = Math.min(values.length - 2, Math.max(0, Math.floor(scaledIndex)));
        var local2 = scaledIndex - pairIndex;
        if (local2 < 0) local2 = 0;
        var multi = interpolateScalar(values[pairIndex], values[pairIndex + 1], local2, attr, element);
        if (multi !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
          var multiLast = values[values.length - 1];
          for (var multiIt = 0; multiIt < iteration; multiIt++) {
            multi = addAnimationValues(multi, multiLast, attr, element);
          }
        }
        return multi;
      }
      var scalar = interpolateScalar(values[0], values[1], progress, attr, element);
      if (scalar !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
        var lastScalar = values[values.length - 1];
        for (var repeatIndex = 0; repeatIndex < iteration; repeatIndex++) {
          scalar = addAnimationValues(scalar, lastScalar, attr, element);
        }
      }
      return scalar;
    }
    if (!isFinite(dur) &&
        (animation.localName === 'animateTransform' || animation.localName === 'animateMotion')) {
      return computeTransformValue(animation, attr, element, base, 0, 0);
    }
    // No finite simple duration: hold the target value.
    if (animation.localName === 'set') {
      var toValue = animation.getAttribute('to');
      return toValue === null || toValue === undefined ? null : String(toValue);
    }
    var hold = animation.getAttribute('to');
    if (hold !== null && hold !== undefined) return hold;
    var heldValues = splitValues(animation);
    if (heldValues !== null && heldValues.length > 0) return heldValues[heldValues.length - 1];
    var fromHold = animation.getAttribute('from');
    if (fromHold !== null) return fromHold;
    return null;
  }

  function smilValue(element, name) {
    if (!isElement(element) || !isAnimationElement || element.namespaceURI !== SVG_NS) {
      // Still search for animations of HTML? SMIL targets SVG elements.
      if (!isElement(element) || element.namespaceURI !== SVG_NS) return null;
    }
    var attr = normalizeName(name);
    var root = svgRootFor(element);
    if (root === null) return null;
    var time = currentTime(root);
    var animations = allAnimations(root);
    var active = [];
    for (var i = 0; i < animations.length; i++) {
      var animation = animations[i];
      var target = targetOf(animation);
      if (target !== element) continue;
      var animatedAttr = animationAttribute(animation);
      if (animatedAttr !== attr) {
        if (animation.localName === 'animateMotion' && attr === 'transform') {
          // handled below
        } else {
          continue;
        }
      }
      var intervalInfo = intervalAt(animation, root, time, 0, false);
      active.push({animation: animation, order: active.length,
        start: intervalInfo === null ? Infinity : intervalInfo.start});
    }
    if (active.length === 0) return null;
    active.sort(function (left, right) {
      if (left.start !== right.start) return left.start - right.start;
      return left.order - right.order;
    });
    var base = baseValue(element, attr);
    var result = null;
    var current = base;
    for (var a = 0; a < active.length; a++) {
      var item = active[a].animation;
      var additive = (item.getAttribute('additive') || 'replace').toLowerCase();
      var animationBase = current === '' ? base : current;
      if (additive === 'sum' && attr !== 'transform' &&
          item.localName !== 'animateMotion') animationBase = '0';
      var value = valueAt(item, element, attr, animationBase, time, root);
      if (value === null) continue;
      if (attr === 'transform' && item.localName === 'animateMotion') {
        if (additive === 'sum' && current !== '' && current !== 'none') {
          current = current + ' ' + value;
        } else if (base !== '' && base !== 'none') {
          current = base + ' ' + value;
        } else {
          current = value;
        }
      } else if (attr === 'transform' && additive === 'sum') {
        if (current !== '' && current !== 'none') {
          current = current + ' ' + value;
        } else {
          current = value;
        }
      } else if (attr === 'transform' && item.localName === 'animateTransform' &&
          item.getAttribute('by') !== null && item.getAttribute('from') === null &&
          item.getAttribute('to') === null && item.getAttribute('values') === null &&
          current !== '' && current !== 'none') {
        current = current + ' ' + value;
      } else if (additive === 'sum' && current !== '') {
        var combined = addAnimationValues(current, value, attr, element);
        if (combined === null) continue;
        current = combined;
      } else {
        current = value;
      }
      result = current;
    }
    return result;
  }

