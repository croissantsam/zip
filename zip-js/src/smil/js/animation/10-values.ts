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
