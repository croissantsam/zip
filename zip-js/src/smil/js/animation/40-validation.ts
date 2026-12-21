  function validateAnimationValues(attr: string, values: unknown[], element: SmilElement): boolean {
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
          var pn = Number(ptParts[pp]!);
          if (!isFinite(pn)) return false;
        }
      } else if (LENGTH_ATTRIBUTES[attr]) {
        var parts = H.splitList(text);
        if (parts.length === 0) return false;
        for (var p = 0; p < parts.length; p++) {
          if (parseLengthValue(parts[p]!, element, attr) === null) return false;
        }
      }
    }
    return true;
  }
  function valuesInterpolable(fromText: string, toText: string, attr: string, element: SmilElement): boolean {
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

  function valueAt(animation: SmilElement, element: SmilElement, attr: string, base: string, time: number, root: Element): string | null {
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
          var pacedNumbers: number[] = [];
          var pacedOK = true;
          for (var pv = 0; pv < pacedValues.length; pv++) {
            var pnum = Number(String(pacedValues[pv]).trim());
            if (!isFinite(pnum)) { pacedOK = false; break; }
            pacedNumbers.push(pnum);
          }
          if (pacedOK) {
            var pacedDistances: number[] = [];
            var pacedTotal = 0;
            for (var pd = 0; pd < pacedNumbers.length - 1; pd++) {
              var dist = Math.abs(pacedNumbers[pd + 1]! - pacedNumbers[pd]!);
              pacedDistances.push(dist);
              pacedTotal += dist;
            }
            if (pacedTotal > 0) {
              var pacedAcc = 0;
              var pacedIndex = 0;
              var pacedLocal = 0;
              for (var ps = 0; ps < pacedDistances.length; ps++) {
                var pSpan = pacedDistances[ps]! / pacedTotal;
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
      if ((attr === 'd' || attr === 'path') && by! !== null && from! === null && toAttr! === null && values.length === 2 &&
          (by! !== null && animation.getAttribute('values') === null)) {
        var hasByOnly = animation.getAttribute('from') === null &&
          animation.getAttribute('to') === null && animation.getAttribute('values') === null;
        if (hasByOnly) {
          var additiveAttr = (animation.getAttribute('additive') || 'replace').toLowerCase();
          var accumulateAttr = (animation.getAttribute('accumulate') || 'none').toLowerCase();
          if (additiveAttr === 'sum' || accumulateAttr === 'sum') {
            var byAmount = progress + (accumulateAttr === 'sum' ? iteration : 0);
            var scaledBy = scalePathData(by!, byAmount);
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
          !valuesInterpolable(values[0]!, values[1]!, attr, element)) {
        discreteLike = true;
      }
      if (discreteLike) {
        var count = values.length;
        var selected = 0;
        if (keyTimes !== null && keyTimes.length === count) {
          for (var k = 0; k < keyTimes.length; k++) {
            if (progress >= keyTimes[k]!) selected = k;
          }
        } else if (BOOLEAN_ATTRIBUTES[attr] && mode !== 'discrete') {
          selected = Math.max(0, Math.min(count - 1, Math.ceil(progress * count) - 1));
        } else {
          selected = Math.max(0, Math.min(count - 1, Math.floor(progress * count)));
        }
        var discreteValue: string = values[selected] === undefined ? values[count - 1]! : values[selected]!;
        if (typeof discreteValue === 'string') discreteValue = discreteValue.trim();
        if (discreteValue === 'inherit') return base;
        if ((mode === 'discrete' || discreteLike) &&
            (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' &&
            iteration > 0) {
          var discreteAcc: string = discreteValue;
          var discreteLast = values[values.length - 1]!;
          for (var dacc = 0; dacc < iteration; dacc++) {
            var summedDiscrete = addAnimationValues(discreteAcc, discreteLast, attr, element);
            if (summedDiscrete === null) break;
            discreteAcc = summedDiscrete;
          }
          discreteValue = discreteAcc;
        }
        return discreteValue;
      }
      if (values.length === 1) return values[0]!;
              if (keyTimes !== null && keyTimes.length === values.length) {
        var left = 0;
        for (var kt = 0; kt < keyTimes.length - 1; kt++) {
          if (progress >= keyTimes[kt]!) left = kt;
        }
        if (progress <= keyTimes[0]!) left = 0;
        var right = Math.min(values.length - 1, left + 1);
        var span = keyTimes[right]! - keyTimes[left]!;
        var local = span > 0 ? (progress - keyTimes[left]!) / span : 1;
        if (keySplines !== null && keySplines[left] !== undefined) {
          local = H.parseEasing('cubic-bezier(' + keySplines[left]!.join(',') + ')')(
            Math.max(0, Math.min(1, local)));
        }
        var interpolated = interpolateScalar(values[left]!, values[right]!, local, attr, element);
        if (interpolated !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
          var lastValue = values[values.length - 1]!;
          for (var it = 0; it < iteration; it++) {
            interpolated = addAnimationValues(interpolated!, lastValue, attr, element);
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
        var multi = interpolateScalar(values[pairIndex]!, values[pairIndex + 1]!, local2, attr, element);
        if (multi !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
          var multiLast = values[values.length - 1]!;
          for (var multiIt = 0; multiIt < iteration; multiIt++) {
            multi = addAnimationValues(multi!, multiLast, attr, element);
          }
        }
        return multi;
      }
      var scalar = interpolateScalar(values[0]!, values[1]!, progress, attr, element);
      if (scalar !== null && (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
        var lastScalar = values[values.length - 1]!;
        for (var repeatIndex = 0; repeatIndex < iteration; repeatIndex++) {
          scalar = addAnimationValues(scalar!, lastScalar, attr, element);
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
    if (heldValues !== null && heldValues.length > 0) return heldValues[heldValues.length - 1]!;
    var fromHold = animation.getAttribute('from');
    if (fromHold !== null) return fromHold;
    return null;
  }

