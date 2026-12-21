  function formatColorPrecise(color: { r: number; g: number; b: number; a?: number }): string {
    var r = H.formatNumber(color.r), g = H.formatNumber(color.g), b = H.formatNumber(color.b);
    if (color.a === undefined || color.a >= 1) return 'rgb(' + r + ', ' + g + ', ' + b + ')';
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + H.formatNumber(color.a) + ')';
  }

  function addAnimationValues(baseText: string, valueText: string, attr: string, element: SmilElement): string | null {
    if (attr === 'd' || attr === 'path') return addPathData(baseText, valueText, element);
    var result = byValue(baseText, valueText, attr, element);
    if (result !== null) return result;
    if (attr === 'points' || attr === 'viewBox') {
      var a = parseNumberList(baseText), b = parseNumberList(valueText);
      if (a !== null && b !== null && a.length === b.length) {
        var list: number[] = [];
        for (var i = 0; i < a.length; i++) list.push(a[i]! + b[i]!);
        return serializeNumbers(list);
      }
    }
    return valueText;
  }

  function interpolationValue(template: number, progress: number): number {
    return template + (progress - template);
  }

  function interpolateScalar(fromText: string, toText: string, progress: number, attr: string, element: SmilElement): string | null {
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
      var out: number[] = [];
      for (var i = 0; i < a.length; i++) out.push(a[i]! + (b[i]! - a[i]!) * progress);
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
      var factors: Record<string, number> = {
        'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
        pt: 96 / 72, pc: 16, em: font, ex: font / 2, ch: font / 2, rem: 16
      };
      var factor = factors[chosen.unit] || 1;
      return H.formatNumber(px / factor) + chosen.unit;
    }
    var numberA = parseNumberList(fromText), numberB = parseNumberList(toText);
    if (numberA !== null && numberB !== null) {
      if (numberA.length === 1 && numberB.length === 2) numberA = [numberA[0]!, numberA[0]!];
      else if (numberA.length === 2 && numberB.length === 1) numberB = [numberB[0]!, numberB[0]!];
      if (numberA.length === numberB.length) {
        if (numberA.length === 1) {
          return H.formatNumber(numberA[0]! + (numberB[0]! - numberA[0]!) * progress);
        }
        var listOut: number[] = [];
        for (var n = 0; n < numberA.length; n++) {
          listOut.push(numberA[n]! + (numberB[n]! - numberA[n]!) * progress);
        }
        return serializeNumbers(listOut);
      }
    }
    return progress < 0.5 ? fromText : toText;
  }

  function splineAt(progress: number, keyTimes: number[] | null, keySplines: number[][] | null): number {
    if (keyTimes === null || keySplines === null || progress <= keyTimes[0]!) return 0;
    if (progress >= keyTimes[keyTimes.length - 1]!) return 1;
    for (var i = 0; i < keyTimes.length - 1; i++) {
      if (progress >= keyTimes[i]! && progress <= keyTimes[i + 1]!) {
        var span = keyTimes[i + 1]! - keyTimes[i]!;
        var local = span > 0 ? (progress - keyTimes[i]!) / span : 0;
        var spline = keySplines[i];
        if (spline === undefined || spline === null) return local;
        var curve = H.parseEasing('cubic-bezier(' + spline.join(',') + ')');
        return curve(local);
      }
    }
    return progress;
  }

  function parseTimesAttribute(animation: SmilElement): number[] | null {
    var text = animation.getAttribute('keyTimes');
    if (text === null || text === undefined) return null;
    var parts = String(text).trim().split(';');
    if (parts.length > 1 && parts[parts.length - 1]!.trim() === '') parts.pop();
    var times: number[] = [];
    for (var i = 0; i < parts.length; i++) {
      var number = Number(parts[i]!.trim());
      if (!isFinite(number)) return null;
      times.push(number);
    }
    return times;
  }

  function parseSplinesAttribute(animation: SmilElement): number[][] | null {
    var text = animation.getAttribute('keySplines');
    if (text === null || text === undefined) return null;
    var groups = String(text).trim().split(';');
    if (groups.length > 1 && groups[groups.length - 1]!.trim() === '') groups.pop();
    var result: number[][] = [];
    for (var i = 0; i < groups.length; i++) {
      var parts = groups[i]!.trim().split(/[\s,]+/);
      if (parts.length !== 4) return null;
      var values: number[] = [];
      for (var p = 0; p < 4; p++) {
        var number = Number(parts[p]);
        if (!isFinite(number)) return null;
        values.push(number);
      }
      if (values[0]! < 0 || values[0]! > 1 || values[1]! < 0 || values[1]! > 1 ||
          values[2]! < 0 || values[2]! > 1 || values[3]! < 0 || values[3]! > 1) {
        return null;
      }
      result.push(values);
    }
    return result.length === 0 ? null : result;
  }

