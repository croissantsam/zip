  // ----- Begin/end resolution --------------------------------------------

  function findById(animation, id) {
    var document_ = animation.ownerDocument || globalThis.document;
    if (document_ && typeof document_.getElementById === 'function') {
      var found = document_.getElementById(id);
      if (found !== null) return found;
    }
    return null;
  }

  function splitReference(part) {
    // Returns {id, event, offset} for a syncbase or eventbase value.
    var source = String(part).trim();
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(h|min|s|ms)?$/.test(source)) return null;
    var offset = 0;
    var offsetMatch = /([+-])\s*([^+\-]+)$/.exec(source);
    if (offsetMatch !== null && source.indexOf('.') < offsetMatch.index) {
      var offsetValue = parseClock(offsetMatch[2]);
      if (offsetValue !== null && isFinite(offsetValue)) {
        offset = offsetMatch[1] === '-' ? -offsetValue : offsetValue;
        source = source.slice(0, offsetMatch.index).trim();
      }
    }
    var dot = -1;
    var escaped = false;
    for (var i = 0; i < source.length; i++) {
      var ch = source.charAt(i);
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '.') { dot = i; break; }
    }
    if (dot === -1) return null;
    var id = unescapeId(source.slice(0, dot));
    var rest = source.slice(dot + 1);
    var repeat = /^repeat\(([0-9]+)\)$/.exec(rest);
    return {
      id: id,
      event: repeat !== null ? 'repeat' : rest,
      repeat: repeat !== null ? Number(repeat[1]) : null,
      offset: offset
    };
  }

  function relativeEnd(animation) {
    var dur = parseDuration(animation);
    if (dur < 0) return 0;
    if (!isFinite(dur)) return Infinity;
    var repeat = parseRepeat(animation);
    var total = dur * repeat.count;
    if (repeat.repeatDur < total) total = repeat.repeatDur;
    return total;
  }

  function resolveReferenceTime(animation, reference, root, t, depth) {
    if (depth > 32) return null;
    var target = findById(animation, reference.id);
    if (!isElement(target)) return null;
    if (!isAnimationElement(target)) return null;
    var info = intervalAt(target, root, t, depth + 1, true);
    if (info === null) return null;
    if (reference.event === 'repeat') {
      var dur = parseDuration(target);
      if (!isFinite(dur) || info.start === Infinity) return null;
      var targetRepeat = parseRepeat(target);
      if (reference.repeat <= 0) return null;
      if (isFinite(targetRepeat.count) && reference.repeat >= targetRepeat.count) return null;
      return info.start + reference.repeat * dur;
    }
    if (reference.event === 'end' || reference.event === 'endEvent') {
      if (info.end === Infinity) return null;
      return info.end;
    }
    if (reference.event === 'begin' || reference.event === 'beginEvent' ||
        reference.event === 'repeatEvent') {
      if (reference.event === 'repeatEvent') {
        var simple = parseDuration(target);
        if (isFinite(simple) && info.end > info.start + simple) {
          return info.start + simple;
        }
        return null;
      }
      return info.start;
    }
    if (reference.event === 'click' || reference.event === 'accesskey') return null;
    return info.start;
  }

  function parseEventBasePart(part) {
    var source = String(part).trim();
    if (source === '' || source === 'indefinite') return null;
    if (parseClock(source) !== null) return null;
    if (/^accesskey\s*\(/i.test(source)) return null;
    var reference = splitReference(source);
    if (reference !== null) {
      var revent = reference.event;
      if (revent === 'begin' || revent === 'end' || revent === 'beginEvent' ||
          revent === 'endEvent' || revent === 'repeat' || revent === 'repeatEvent') {
        return null;
      }
      return {id: reference.id, event: revent, offset: reference.offset};
    }
    var match = /^([A-Za-z_][A-Za-z0-9_-]*)(?:\s*([+-])\s*(.+))?$/.exec(source);
    if (match === null) return null;
    var eventName = match[1];
    if (/^accesskey$/i.test(eventName)) return null;
    var offset = 0;
    if (match[2] !== undefined) {
      var parsedOffset = parseClock(match[3]);
      if (parsedOffset === null || !isFinite(parsedOffset)) return null;
      offset = match[2] === '-' ? -parsedOffset : parsedOffset;
    }
    return {id: null, event: eventName, offset: offset};
  }
  function recordEventTime(target, eventType) {
    if (!globalThis.document || !eventType) return;
    var roots = [];
    if (typeof globalThis.document.querySelectorAll === 'function') {
      var svgs = globalThis.document.querySelectorAll('svg');
      for (var i = 0; i < svgs.length; i++) roots.push(svgs[i]);
    }
    var documentElement = globalThis.document.documentElement;
    if (documentElement && documentElement.localName === 'svg' &&
        roots.indexOf(documentElement) === -1) roots.push(documentElement);
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      var animations = allAnimations(root);
      var rootTime = null;
      for (var a = 0; a < animations.length; a++) {
        var animation = animations[a];
        var lists = [];
        var beginList = parseBeginList(animation.getAttribute('begin'));
        for (var b = 0; b < beginList.length; b++) {
          lists.push({kind: 'begin', part: beginList[b]});
        }
        var endList = parseEndList(animation);
        for (var e = 0; e < endList.length; e++) {
          lists.push({kind: 'end', part: endList[e]});
        }
        for (var l = 0; l < lists.length; l++) {
          var entry = parseEventBasePart(lists[l].part);
          if (entry === null || entry.event !== eventType) continue;
          var eventTarget = null;
          if (entry.id !== null) {
            eventTarget = findById(animation, entry.id);
          } else {
            eventTarget = targetOf(animation);
          }
          if (eventTarget !== target) continue;
          if (rootTime === null) rootTime = currentTime(root);
          var stamp = rootTime + entry.offset;
          var runtime = runtimeOf(animation);
          if (lists[l].kind === 'begin') {
            if (isFinite(stamp) && stamp >= 0) {
              var restartMode = (animation.getAttribute('restart') || 'always').toLowerCase();
              var accept = true;
              if (restartMode === 'never' && runtime.begins.length > 0) accept = false;
              if (restartMode === 'whennotactive') {
                var currentInfo = intervalAt(animation, root, rootTime, 0, false);
                if (currentInfo !== null && rootTime >= currentInfo.start && rootTime < currentInfo.end) {
                  accept = false;
                }
              }
              if (accept) { runtime.begins.push(stamp); bumpTimeline(); }
            }
          } else {
            if (isFinite(stamp)) { runtime.ends.push(stamp); bumpTimeline(); }
          }
          scheduleTicker();
        }
      }
    }
  }

  function timelineStartsFor(animation, map) {
    var entry = map.get(stateKey(animation));
    return entry === undefined ? [] : entry.slice();
  }
  function buildSyncTimeline(root, time) {
    var animations = allAnimations(root);
    var map = new Map();
    var horizon = time + 10;
    if (horizon < 10) horizon = 10;
    function ensure(animation) {
      var key = stateKey(animation);
      var entry = map.get(key);
      if (entry === undefined) {
        entry = [];
        map.set(key, entry);
      }
      return entry;
    }
    function addTime(animation, value, limitOnly) {
      if (!isFinite(value) || value < 0) return false;
      if (limitOnly && value > horizon) return false;
      var list = ensure(animation);
      for (var i = 0; i < list.length; i++) {
        if (Math.abs(list[i] - value) < 1e-9) return false;
      }
      if (list.length >= 10000) return false;
      list.push(value);
      list.sort(function (a, b) { return a - b; });
      return true;
    }
    // Static clock begin times and runtime-created begins.
    for (var ai = 0; ai < animations.length; ai++) {
      var animation = animations[ai];
      var parts = parseBeginList(animation.getAttribute('begin'));
      for (var pi = 0; pi < parts.length; pi++) {
        var part = parts[pi].trim();
        if (part === '' || part === 'indefinite') continue;
        if (splitReference(part) !== null) continue;
        var clock = parseClock(part);
        if (clock !== null && isFinite(clock) && clock >= 0) {
          addTime(animation, clock, false);
        }
      }
      var runtime = runtimeOf(animation);
      for (var rb = 0; rb < runtime.begins.length; rb++) {
        addTime(animation, runtime.begins[rb], false);
      }
    }
    // Propagate syncbase references to a fixed point.
    var changed = true;
    var passes = 0;
    while (changed && passes < 4000) {
      changed = false;
      passes++;
      for (var ci = 0; ci < animations.length; ci++) {
        var current = animations[ci];
        var currentParts = parseBeginList(current.getAttribute('begin'));
        for (var cpi = 0; cpi < currentParts.length; cpi++) {
          var spec = currentParts[cpi].trim();
          if (spec === '' || spec === 'indefinite') continue;
          var ref = splitReference(spec);
          if (ref === null) continue;
          var target = findById(current, ref.id);
          if (!isElement(target) || !isAnimationElement(target)) continue;
          var targetStarts = timelineStartsFor(target, map);
          if (targetStarts.length === 0) continue;
          var dur = parseDuration(target);
          var repeat = parseRepeat(target);
          var total = relativeEnd(target);
          var staticEnds = [];
          var endParts = parseEndList(target);
          for (var ep = 0; ep < endParts.length; ep++) {
            var endClock = parseClock(endParts[ep].trim());
            if (endClock !== null && isFinite(endClock)) staticEnds.push(endClock);
          }
          var targetRuntime = runtimeOf(target);
          for (var re = 0; re < targetRuntime.ends.length; re++) {
            if (isFinite(targetRuntime.ends[re])) staticEnds.push(targetRuntime.ends[re]);
          }
          for (var ti = 0; ti < targetStarts.length; ti++) {
            var start = targetStarts[ti];
            var end = dur < 0 ? start : (isFinite(total) ? start + total : Infinity);
            for (var se = 0; se < staticEnds.length; se++) {
              if (staticEnds[se] >= start && staticEnds[se] < end) end = staticEnds[se];
            }
            var candidate = null;
            if (ref.event === 'repeat') {
              if (!isFinite(dur) || dur <= 0 || ref.repeat <= 0) continue;
              if (isFinite(repeat.count) && ref.repeat >= repeat.count) continue;
              candidate = start + ref.repeat * dur;
            } else if (ref.event === 'end' || ref.event === 'endEvent') {
              if (!isFinite(end)) continue;
              candidate = end;
            } else if (ref.event === 'repeatEvent') {
              if (!isFinite(dur) || dur <= 0) continue;
              candidate = start + dur;
            } else if (ref.event === 'begin' || ref.event === 'beginEvent') {
              candidate = start;
            } else {
              continue;
            }
            if (candidate === null) continue;
            candidate += ref.offset || 0;
            if (addTime(current, candidate, true)) changed = true;
          }
        }
      }
    }
    return map;
  }
  function syncTimelineFor(root, time) {
    var rootKey = stateKey(root);
    var cached = TIMELINE_CACHE.get(rootKey);
    if (cached !== undefined && cached.time === time &&
        cached.version === TIMELINE_VERSION) {
      return cached.map;
    }
    var map = buildSyncTimeline(root, time);
    TIMELINE_CACHE.set(rootKey, {time: time, version: TIMELINE_VERSION, map: map});
    return map;
  }
  function hasSyncbaseBegin(animation) {
    var parts = parseBeginList(animation.getAttribute('begin'));
    for (var i = 0; i < parts.length; i++) {
      var ref = splitReference(parts[i].trim());
      if (ref !== null && ref.event !== 'click' && ref.event !== 'accesskey') return true;
    }
    return false;
  }
  function beginTimes(animation, root, t, depth) {
    if ((depth || 0) === 0) {
      var timelineMap = syncTimelineFor(root, t);
      var timelineKey = stateKey(animation);
      if (timelineMap.has(timelineKey)) return timelineMap.get(timelineKey).slice();
    }
    var times = [];
    var parts = parseBeginList(animation.getAttribute('begin'));
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part === '') continue;
      if (part === 'indefinite') continue;
      var reference = splitReference(part);
      if (reference !== null) {
        var resolved = resolveReferenceTime(animation, reference, root, t, depth);
        if (resolved !== null && resolved !== Infinity) {
          var adjusted = resolved + reference.offset;
          if (adjusted >= 0) times.push(adjusted);
        }
        continue;
      }
      var clock = parseClock(part);
      if (clock !== null && isFinite(clock)) {
        if (clock >= 0) times.push(clock);
      }
    }
    var runtime = runtimeOf(animation);
    for (var b = 0; b < runtime.begins.length; b++) {
      if (isFinite(runtime.begins[b])) times.push(runtime.begins[b]);
    }
    times.sort(function (a, b) { return a - b; });
    return times;
  }

  function endTimes(animation, root, t, start, depth) {
    var times = [];
    var parts = parseEndList(animation);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part === '') continue;
      if (part === 'indefinite') continue;
      var reference = splitReference(part);
      if (reference !== null) {
        var resolved = resolveReferenceTime(animation, reference, root, t, depth);
        if (resolved !== null && resolved !== Infinity) {
          var adjusted = resolved + reference.offset;
          if (adjusted > start) times.push(adjusted);
        }
        continue;
      }
      var clock = parseClock(part);
      if (clock !== null && isFinite(clock) && clock >= start) {
        times.push(clock);
      }
    }
    var runtime = runtimeOf(animation);
    for (var e = 0; e < runtime.ends.length; e++) {
      if (isFinite(runtime.ends[e]) && runtime.ends[e] >= start) {
        times.push(runtime.ends[e]);
      }
    }
    return times;
  }

  function intervalAt(animation, root, t, depth, allowNext) {
    if (depth === undefined) depth = 0;
    var runtime = runtimeOf(animation);
    var starts = beginTimes(animation, root, t, depth);
    if (starts.length === 0) {
      if (allowNext === true) return null;
      return null;
    }
    var dur = parseDuration(animation);
    if (dur < 0) return null;
    var repeat = parseRepeat(animation);
    var fill = (animation.getAttribute('fill') || 'remove').toLowerCase();
    var chosen = null;
    var nextStart = Infinity;
    for (var i = 0; i < starts.length; i++) {
      var start = starts[i];
      var total = relativeEnd(animation);
      var ends = endTimes(animation, root, t, start, depth);
      var end = start + total;
      if (!isFinite(total)) end = Infinity;
      for (var e = 0; e < ends.length; e++) {
        if (ends[e] < end) end = ends[e];
      }
      if (start <= t) {
        chosen = {start: start, end: end, dur: dur, repeat: repeat, fill: fill};
      } else if (start < nextStart) {
        nextStart = start;
      }
    }
    if (chosen === null) {
      if (allowNext === true && isFinite(nextStart)) {
        return {start: nextStart, end: nextStart + relativeEnd(animation),
          dur: dur, repeat: repeat, fill: fill, future: true};
      }
      return null;
    }
    chosen.nextStart = nextStart;
    return chosen;
  }

  function animationPhase(animation, root, time) {
    var info = intervalAt(animation, root, time, 0, false);
    if (info === null) return null;
    if (time < info.start) return null;
    if (time < info.end) {
      return {info: info, active: true, frozen: false};
    }
    if (time === info.end && info.fill === 'freeze') {
      return {info: info, active: true, frozen: false};
    }
    if (info.fill === 'freeze') {
      if (isFinite(info.nextStart) && time >= info.nextStart) {
        // A new interval starts: the previous frozen value is replaced.
        var newer = intervalAt(animation, root, time, 0, false);
        if (newer !== null && newer.start > info.start) info = newer;
      }
      return {info: info, active: false, frozen: true};
    }
    return {info: info, active: false, frozen: false};
  }

