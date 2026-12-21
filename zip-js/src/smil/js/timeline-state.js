(function () {
    'use strict';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var XLINK_NS = 'http://www.w3.org/1999/xlink';
    var H = globalThis.__zipAnimationHelpers;
    if (!H)
        return;
    // A node wrapper may be collected between two script tasks, so the state
    // of an animation lives by the stable node number, not by the wrapper.
    function stateKey(value) {
        if (value !== null && typeof value === 'object') {
            var id = value.__node;
            if (typeof id === 'number')
                return 'n' + id;
        }
        return value;
    }
    var ROOT_STATE = new Map();
    var RUNTIME = new Map();
    var NEXT_TICK = new Map();
    var WATCHED = new Set();
    var TICKER_SCHEDULED = false;
    var TIMELINE_CACHE = new Map();
    var TIMELINE_VERSION = 0;
    function bumpTimeline() { TIMELINE_VERSION++; }
    var PREVIOUS = globalThis.__zipSvgAnimatedValue;
    function now() { return Date.now(); }
    function isElement(value) {
        return value !== null && value !== undefined &&
            typeof value === 'object' && value.nodeType === 1;
    }
    function svgRootFor(node) {
        var current = node;
        var found = null;
        while (current && current.nodeType === 1) {
            if (current.namespaceURI === SVG_NS && current.localName === 'svg') {
                found = current;
            }
            current = current.parentNode;
        }
        if (found !== null)
            return found;
        var document_ = (node && node.ownerDocument) || globalThis.document;
        if (document_ && typeof document_.querySelector === 'function') {
            return document_.querySelector('svg');
        }
        return null;
    }
    function stateOf(root) {
        var key = stateKey(root);
        var state = ROOT_STATE.get(key);
        if (state === undefined) {
            state = { paused: false, time: 0, baseTime: 0, baseReal: now(), lastCheck: -0.000001 };
            ROOT_STATE.set(key, state);
        }
        return state;
    }
    function currentTime(root) {
        var state = stateOf(root);
        if (state.paused)
            return state.time;
        return state.baseTime + (now() - state.baseReal) / 1000;
    }
    function runtimeOf(animation) {
        var key = stateKey(animation);
        var runtime = RUNTIME.get(key);
        if (runtime === undefined) {
            runtime = { begins: [], ends: [], states: Object.create(null) };
            RUNTIME.set(key, runtime);
        }
        return runtime;
    }
    function unescapeId(id) {
        return String(id).replace(/\\(.)/g, '$1');
    }
    // ----- Time parsing -----------------------------------------------------
    function parseClock(text) {
        if (text === null || text === undefined)
            return null;
        var source = String(text).trim();
        if (source === '')
            return null;
        if (source === 'indefinite')
            return Infinity;
        if (source.indexOf(':') !== -1) {
            var parts = source.split(':');
            if (parts.length === 3) {
                if (!/^[0-9]+$/.test(parts[0]))
                    return null;
                if (!/^[0-9]{2}$/.test(parts[1]))
                    return null;
                if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[2]))
                    return null;
                var hours = Number(parts[0]);
                var minutes = Number(parts[1]);
                var seconds = Number(parts[2]);
                if (minutes > 59 || seconds >= 60)
                    return null;
                return hours * 3600 + minutes * 60 + seconds;
            }
            if (parts.length === 2) {
                if (!/^[0-9]{2}$/.test(parts[0]))
                    return null;
                if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[1]))
                    return null;
                var mins = Number(parts[0]);
                var secs = Number(parts[1]);
                if (mins > 59 || secs >= 60)
                    return null;
                return mins * 60 + secs;
            }
            return null;
        }
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(h|min|s|ms)?$/.exec(source);
        if (match === null)
            return null;
        var value = Number(match[1]);
        if (!isFinite(value))
            return null;
        var unit = match[2] || 's';
        if (unit === 'ms')
            return value / 1000;
        if (unit === 'min')
            return value * 60;
        if (unit === 'h')
            return value * 3600;
        return value;
    }
    function parseBeginList(text) {
        if (text === null || text === undefined)
            return ['0s'];
        var parts = String(text).split(/[;,]/);
        var list = [];
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i].trim();
            if (part !== '')
                list.push(part);
        }
        return list.length === 0 ? ['0s'] : list;
    }
    function parseEndList(animation) {
        var text = animation.getAttribute('end');
        if (text === null || text === undefined)
            return [];
        var parts = String(text).split(/[;,]/);
        var list = [];
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i].trim();
            if (part !== '')
                list.push(part);
        }
        return list;
    }
    function parseDuration(animation) {
        var text = animation.getAttribute('dur');
        if (text === null || text === undefined)
            return Infinity;
        var value = parseClock(text);
        if (value === null)
            return -1;
        if (value < 0)
            return 0;
        return value;
    }
    function parseRepeat(animation) {
        var count = 1;
        var countText = animation.getAttribute('repeatCount');
        var indefiniteCount = false;
        if (countText !== null && countText !== undefined) {
            var trimmed = String(countText).trim();
            if (trimmed === 'indefinite') {
                indefiniteCount = true;
                count = Infinity;
            }
            else {
                var number = Number(trimmed);
                if (isFinite(number) && number > 0)
                    count = number;
                else if (number === 0)
                    count = 0;
            }
        }
        var repeatDur = Infinity;
        var durText = animation.getAttribute('repeatDur');
        if (durText !== null && durText !== undefined) {
            var parsed = parseClock(durText);
            if (parsed !== null)
                repeatDur = parsed;
        }
        if (repeatDur < Infinity && (countText === null || countText === undefined)) {
            count = Infinity;
            indefiniteCount = true;
        }
        return { count: count, indefiniteCount: indefiniteCount, repeatDur: repeatDur };
    }
    function findById(animation, id) {
        var document_ = animation.ownerDocument || globalThis.document;
        if (document_ && typeof document_.getElementById === 'function') {
            var found = document_.getElementById(id);
            if (found !== null)
                return found;
        }
        return null;
    }
    function splitReference(part) {
        // Returns {id, event, offset} for a syncbase or eventbase value.
        var source = String(part).trim();
        if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(h|min|s|ms)?$/.test(source))
            return null;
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
            if (escaped) {
                escaped = false;
                continue;
            }
            if (ch === '\\') {
                escaped = true;
                continue;
            }
            if (ch === '.') {
                dot = i;
                break;
            }
        }
        if (dot === -1)
            return null;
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
        if (dur < 0)
            return 0;
        if (!isFinite(dur))
            return Infinity;
        var repeat = parseRepeat(animation);
        var total = dur * repeat.count;
        if (repeat.repeatDur < total)
            total = repeat.repeatDur;
        return total;
    }
    function resolveReferenceTime(animation, reference, root, t, depth) {
        if (depth > 32)
            return null;
        var target = findById(animation, reference.id);
        if (!isElement(target))
            return null;
        if (!isAnimationElement(target))
            return null;
        var info = intervalAt(target, root, t, depth + 1, true);
        if (info === null)
            return null;
        if (reference.event === 'repeat') {
            var dur = parseDuration(target);
            if (!isFinite(dur) || info.start === Infinity)
                return null;
            var targetRepeat = parseRepeat(target);
            if (reference.repeat === null || reference.repeat <= 0)
                return null;
            if (isFinite(targetRepeat.count) && reference.repeat >= targetRepeat.count)
                return null;
            return info.start + reference.repeat * dur;
        }
        if (reference.event === 'end' || reference.event === 'endEvent') {
            if (info.end === Infinity)
                return null;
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
        if (reference.event === 'click' || reference.event === 'accesskey')
            return null;
        return info.start;
    }
    function parseEventBasePart(part) {
        var source = String(part).trim();
        if (source === '' || source === 'indefinite')
            return null;
        if (parseClock(source) !== null)
            return null;
        if (/^accesskey\s*\(/i.test(source))
            return null;
        var reference = splitReference(source);
        if (reference !== null) {
            var revent = reference.event;
            if (revent === 'begin' || revent === 'end' || revent === 'beginEvent' ||
                revent === 'endEvent' || revent === 'repeat' || revent === 'repeatEvent') {
                return null;
            }
            return { id: reference.id, event: revent, offset: reference.offset };
        }
        var match = /^([A-Za-z_][A-Za-z0-9_-]*)(?:\s*([+-])\s*(.+))?$/.exec(source);
        if (match === null)
            return null;
        var eventName = match[1];
        if (/^accesskey$/i.test(eventName))
            return null;
        var offset = 0;
        if (match[2] !== undefined) {
            var parsedOffset = parseClock(match[3]);
            if (parsedOffset === null || !isFinite(parsedOffset))
                return null;
            offset = match[2] === '-' ? -parsedOffset : parsedOffset;
        }
        return { id: null, event: eventName, offset: offset };
    }
    function recordEventTime(target, eventType) {
        if (!globalThis.document || !eventType)
            return;
        var roots = [];
        if (typeof globalThis.document.querySelectorAll === 'function') {
            var svgs = globalThis.document.querySelectorAll('svg');
            for (var i = 0; i < svgs.length; i++)
                roots.push(svgs[i]);
        }
        var documentElement = globalThis.document.documentElement;
        if (documentElement && documentElement.localName === 'svg' &&
            roots.indexOf(documentElement) === -1)
            roots.push(documentElement);
        for (var r = 0; r < roots.length; r++) {
            var root = roots[r];
            var animations = allAnimations(root);
            var rootTime = null;
            for (var a = 0; a < animations.length; a++) {
                var animation = animations[a];
                var lists = [];
                var beginList = parseBeginList(animation.getAttribute('begin'));
                for (var b = 0; b < beginList.length; b++) {
                    lists.push({ kind: 'begin', part: beginList[b] });
                }
                var endList = parseEndList(animation);
                for (var e = 0; e < endList.length; e++) {
                    lists.push({ kind: 'end', part: endList[e] });
                }
                for (var l = 0; l < lists.length; l++) {
                    var entry = parseEventBasePart(lists[l].part);
                    if (entry === null || entry.event !== eventType)
                        continue;
                    var eventTarget = null;
                    if (entry.id !== null) {
                        eventTarget = findById(animation, entry.id);
                    }
                    else {
                        eventTarget = targetOf(animation);
                    }
                    if (eventTarget !== target)
                        continue;
                    if (rootTime === null)
                        rootTime = currentTime(root);
                    var stamp = rootTime + entry.offset;
                    var runtime = runtimeOf(animation);
                    if (lists[l].kind === 'begin') {
                        if (isFinite(stamp) && stamp >= 0) {
                            var restartMode = (animation.getAttribute('restart') || 'always').toLowerCase();
                            var accept = true;
                            if (restartMode === 'never' && runtime.begins.length > 0)
                                accept = false;
                            if (restartMode === 'whennotactive') {
                                var currentInfo = intervalAt(animation, root, rootTime, 0, false);
                                if (currentInfo !== null && rootTime >= currentInfo.start && rootTime < currentInfo.end) {
                                    accept = false;
                                }
                            }
                            if (accept) {
                                runtime.begins.push(stamp);
                                bumpTimeline();
                            }
                        }
                    }
                    else {
                        if (isFinite(stamp)) {
                            runtime.ends.push(stamp);
                            bumpTimeline();
                        }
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
        if (horizon < 10)
            horizon = 10;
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
            if (!isFinite(value) || value < 0)
                return false;
            if (limitOnly && value > horizon)
                return false;
            var list = ensure(animation);
            for (var i = 0; i < list.length; i++) {
                if (Math.abs(list[i] - value) < 1e-9)
                    return false;
            }
            if (list.length >= 10000)
                return false;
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
                if (part === '' || part === 'indefinite')
                    continue;
                if (splitReference(part) !== null)
                    continue;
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
                    if (spec === '' || spec === 'indefinite')
                        continue;
                    var ref = splitReference(spec);
                    if (ref === null)
                        continue;
                    var target = findById(current, ref.id);
                    if (!isElement(target) || !isAnimationElement(target))
                        continue;
                    var targetStarts = timelineStartsFor(target, map);
                    if (targetStarts.length === 0)
                        continue;
                    var dur = parseDuration(target);
                    var repeat = parseRepeat(target);
                    var total = relativeEnd(target);
                    var staticEnds = [];
                    var endParts = parseEndList(target);
                    for (var ep = 0; ep < endParts.length; ep++) {
                        var endClock = parseClock(endParts[ep].trim());
                        if (endClock !== null && isFinite(endClock))
                            staticEnds.push(endClock);
                    }
                    var targetRuntime = runtimeOf(target);
                    for (var re = 0; re < targetRuntime.ends.length; re++) {
                        if (isFinite(targetRuntime.ends[re]))
                            staticEnds.push(targetRuntime.ends[re]);
                    }
                    for (var ti = 0; ti < targetStarts.length; ti++) {
                        var start = targetStarts[ti];
                        var end = dur < 0 ? start : (isFinite(total) ? start + total : Infinity);
                        for (var se = 0; se < staticEnds.length; se++) {
                            if (staticEnds[se] >= start && staticEnds[se] < end)
                                end = staticEnds[se];
                        }
                        var candidate = null;
                        if (ref.event === 'repeat') {
                            if (!isFinite(dur) || dur <= 0 || ref.repeat === null || ref.repeat <= 0)
                                continue;
                            if (isFinite(repeat.count) && ref.repeat >= repeat.count)
                                continue;
                            candidate = start + ref.repeat * dur;
                        }
                        else if (ref.event === 'end' || ref.event === 'endEvent') {
                            if (!isFinite(end))
                                continue;
                            candidate = end;
                        }
                        else if (ref.event === 'repeatEvent') {
                            if (!isFinite(dur) || dur <= 0)
                                continue;
                            candidate = start + dur;
                        }
                        else if (ref.event === 'begin' || ref.event === 'beginEvent') {
                            candidate = start;
                        }
                        else {
                            continue;
                        }
                        if (candidate === null)
                            continue;
                        candidate += ref.offset || 0;
                        if (addTime(current, candidate, true))
                            changed = true;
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
        TIMELINE_CACHE.set(rootKey, { time: time, version: TIMELINE_VERSION, map: map });
        return map;
    }
    function hasSyncbaseBegin(animation) {
        var parts = parseBeginList(animation.getAttribute('begin'));
        for (var i = 0; i < parts.length; i++) {
            var ref = splitReference(parts[i].trim());
            if (ref !== null && ref.event !== 'click' && ref.event !== 'accesskey')
                return true;
        }
        return false;
    }
    function beginTimes(animation, root, t, depth) {
        if ((depth || 0) === 0) {
            var timelineMap = syncTimelineFor(root, t);
            var timelineKey = stateKey(animation);
            if (timelineMap.has(timelineKey))
                return timelineMap.get(timelineKey).slice();
        }
        var times = [];
        var parts = parseBeginList(animation.getAttribute('begin'));
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i].trim();
            if (part === '')
                continue;
            if (part === 'indefinite')
                continue;
            var reference = splitReference(part);
            if (reference !== null) {
                var resolved = resolveReferenceTime(animation, reference, root, t, depth);
                if (resolved !== null && resolved !== Infinity) {
                    var adjusted = resolved + reference.offset;
                    if (adjusted >= 0)
                        times.push(adjusted);
                }
                continue;
            }
            var clock = parseClock(part);
            if (clock !== null && isFinite(clock)) {
                if (clock >= 0)
                    times.push(clock);
            }
        }
        var runtime = runtimeOf(animation);
        for (var b = 0; b < runtime.begins.length; b++) {
            if (isFinite(runtime.begins[b]))
                times.push(runtime.begins[b]);
        }
        times.sort(function (a, b) { return a - b; });
        return times;
    }
    function endTimes(animation, root, t, start, depth) {
        var times = [];
        var parts = parseEndList(animation);
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i].trim();
            if (part === '')
                continue;
            if (part === 'indefinite')
                continue;
            var reference = splitReference(part);
            if (reference !== null) {
                var resolved = resolveReferenceTime(animation, reference, root, t, depth);
                if (resolved !== null && resolved !== Infinity) {
                    var adjusted = resolved + reference.offset;
                    if (adjusted > start)
                        times.push(adjusted);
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
        if (depth === undefined)
            depth = 0;
        var runtime = runtimeOf(animation);
        var starts = beginTimes(animation, root, t, depth);
        if (starts.length === 0) {
            if (allowNext === true)
                return null;
            return null;
        }
        var dur = parseDuration(animation);
        if (dur < 0)
            return null;
        var repeat = parseRepeat(animation);
        var fill = (animation.getAttribute('fill') || 'remove').toLowerCase();
        var chosen = null;
        var nextStart = Infinity;
        for (var i = 0; i < starts.length; i++) {
            var start = starts[i];
            var total = relativeEnd(animation);
            var ends = endTimes(animation, root, t, start, depth);
            var end = start + total;
            if (!isFinite(total))
                end = Infinity;
            for (var e = 0; e < ends.length; e++) {
                if (ends[e] < end)
                    end = ends[e];
            }
            if (start <= t) {
                chosen = { start: start, end: end, dur: dur, repeat: repeat, fill: fill };
            }
            else if (start < nextStart) {
                nextStart = start;
            }
        }
        if (chosen === null) {
            if (allowNext === true && isFinite(nextStart)) {
                return { start: nextStart, end: nextStart + relativeEnd(animation),
                    dur: dur, repeat: repeat, fill: fill, future: true };
            }
            return null;
        }
        chosen.nextStart = nextStart;
        return chosen;
    }
    function animationPhase(animation, root, time) {
        var info = intervalAt(animation, root, time, 0, false);
        if (info === null)
            return null;
        if (time < info.start)
            return null;
        if (time < info.end) {
            return { info: info, active: true, frozen: false };
        }
        if (time === info.end && info.fill === 'freeze') {
            return { info: info, active: true, frozen: false };
        }
        if (info.fill === 'freeze') {
            if (isFinite(info.nextStart) && time >= info.nextStart) {
                // A new interval starts: the previous frozen value is replaced.
                var newer = intervalAt(animation, root, time, 0, false);
                if (newer !== null && newer.start > info.start)
                    info = newer;
            }
            return { info: info, active: false, frozen: true };
        }
        return { info: info, active: false, frozen: false };
    }
    // ----- Value helpers ----------------------------------------------------
    function isAnimationElement(element) {
        if (!isElement(element))
            return false;
        var name = element.localName;
        return name === 'animate' || name === 'set' || name === 'animateTransform' ||
            name === 'animateMotion' || name === 'animateColor';
    }
    function animationConditionallyEnabled(animation) {
        var node = animation;
        var depth = 0;
        var languages = [];
        try {
            if (globalThis.navigator) {
                if (globalThis.navigator.languages && globalThis.navigator.languages.length) {
                    for (var li = 0; li < globalThis.navigator.languages.length; li++) {
                        languages.push(String(globalThis.navigator.languages[li]).toLowerCase());
                    }
                }
                else if (globalThis.navigator.language) {
                    languages.push(String(globalThis.navigator.language).toLowerCase());
                }
            }
        }
        catch (error) { }
        if (languages.length === 0)
            languages.push('en-us');
        while (node && node.nodeType === 1 && depth < 64) {
            if (typeof node.getAttribute === 'function') {
                var systemLanguage = node.getAttribute('systemLanguage');
                if (systemLanguage !== null && systemLanguage !== undefined &&
                    String(systemLanguage).trim() !== '') {
                    var tokens = String(systemLanguage).split(',');
                    var matched = false;
                    for (var ti = 0; ti < tokens.length; ti++) {
                        var token = tokens[ti].trim().toLowerCase();
                        if (token === '')
                            continue;
                        if (token === '*') {
                            matched = true;
                            break;
                        }
                        for (var lj = 0; lj < languages.length; lj++) {
                            if (languages[lj] === token || languages[lj].indexOf(token + '-') === 0) {
                                matched = true;
                                break;
                            }
                        }
                        if (matched)
                            break;
                    }
                    if (!matched)
                        return false;
                }
            }
            node = node.parentNode;
            depth++;
        }
        return true;
    }
    function isAnimationNode(node) {
        var name = node.localName;
        return name === 'animate' || name === 'set' ||
            name === 'animateTransform' || name === 'animateMotion' ||
            name === 'animateColor';
    }
    function allAnimations(root) {
        if (!root)
            return [];
        var enabled = [];
        var stack = [];
        var first = root.firstElementChild;
        if (first !== null && first !== undefined)
            stack.push(first);
        while (stack.length > 0) {
            var node = stack.pop();
            if (isAnimationNode(node) && animationConditionallyEnabled(node)) {
                enabled.push(node);
            }
            var next = node.nextElementSibling;
            if (next !== null && next !== undefined)
                stack.push(next);
            var child = node.firstElementChild;
            if (child !== null && child !== undefined)
                stack.push(child);
        }
        return enabled;
    }
    function targetOf(animation) {
        if (!animation)
            return null;
        var href = animation.getAttribute('href');
        if (href === null || href === undefined) {
            href = animation.getAttributeNS && animation.getAttributeNS(XLINK_NS, 'href');
        }
        if (href !== null && href !== undefined && href !== '') {
            var id = String(href).replace(/^#/, '');
            var found = findById(animation, unescapeId(id));
            if (isElement(found))
                return found;
        }
        return isElement(animation.parentNode) ? animation.parentNode : null;
    }
    function normalizeName(name) {
        var value = String(name);
        if (value === 'pathLength')
            return 'path-length';
        if (value === 'viewBox')
            return 'viewBox';
        return value;
    }
    function animationAttribute(animation) {
        var name = animation.getAttribute('attributeName');
        if (name === null || name === undefined) {
            if (animation.localName === 'animateMotion')
                return 'transform';
            return '';
        }
        return normalizeName(String(name).trim());
    }
    function directAttribute(element, name) {
        if (!isElement(element) || typeof element.getAttribute !== 'function')
            return '';
        if (name === 'class') {
            var cls = element.getAttribute('class');
            return cls === null || cls === undefined ? '' : String(cls);
        }
        var raw = element.getAttribute(name === 'path-length' ? 'pathLength' : name);
        return raw === null || raw === undefined ? '' : String(raw);
    }
    function baseValue(element, name) {
        var raw = directAttribute(element, name);
        if (raw !== '')
            return raw;
        var map = H.inlineMap(element);
        if (map[name] !== undefined)
            return map[name];
        if (name === 'fill' || name === 'stroke' || name === 'color' ||
            name === 'stroke-width' || name === 'opacity') {
            var node = element.parentNode;
            var depth = 0;
            while (node && node.nodeType === 1 && depth < 64) {
                var parentAttribute = directAttribute(node, name);
                if (parentAttribute !== '')
                    return parentAttribute;
                var parentMap = H.inlineMap(node);
                if (parentMap[name] !== undefined)
                    return parentMap[name];
                node = node.parentNode;
                depth++;
            }
        }
        if (name === 'orient' && raw === '')
            return '0';
        return raw;
    }
    function fontSizeOf(element) {
        var node = element;
        var depth = 0;
        while (node && node.nodeType === 1 && depth < 64) {
            var raw = null;
            if (typeof node.getAttribute === 'function')
                raw = node.getAttribute('font-size');
            if (raw === null || raw === undefined) {
                var map = H.inlineMap(node);
                if (map['font-size'] !== undefined)
                    raw = map['font-size'];
            }
            if (raw !== null && raw !== undefined) {
                var match = /^\s*([0-9]*\.?[0-9]+)\s*(px|em|rem)?\s*$/.exec(String(raw));
                if (match !== null) {
                    var number = Number(match[1]);
                    if (match[2] === 'em') {
                        var parentSize = fontSizeOf(node.parentNode);
                        return number * parentSize;
                    }
                    if (match[2] === 'rem')
                        return number * 16;
                    return number;
                }
            }
            node = node.parentNode;
            depth++;
        }
        return 16;
    }
    function parseBasisExtent(raw, fallback) {
        if (raw === null || raw === undefined)
            return fallback;
        var text = String(raw).trim();
        if (text === '' || text.charAt(text.length - 1) === '%')
            return fallback;
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]*)$/i.exec(text);
        if (match === null)
            return fallback;
        var value = Number(match[1]);
        if (!isFinite(value) || value <= 0)
            return fallback;
        var unit = match[2].toLowerCase();
        var factors = { '': 1, px: 1, 'in': 96, cm: 96 / 2.54, mm: 96 / 25.4,
            q: 96 / 101.6, pt: 96 / 72, pc: 16, em: 16, ex: 8, ch: 8, rem: 16 };
        if (factors[unit] === undefined)
            return fallback;
        return value * factors[unit];
    }
    function lengthBasisFor(attr, element) {
        var root = svgRootFor(element) || element;
        var width = 300, height = 150;
        if (root && typeof root.getAttribute === 'function') {
            width = parseBasisExtent(root.getAttribute('width'), 300);
            height = parseBasisExtent(root.getAttribute('height'), 150);
        }
        if (attr === 'x' || attr === 'cx' || attr === 'rx' || attr === 'x1' ||
            attr === 'x2' || attr === 'width' || attr === 'dx' || attr === 'textLength') {
            return width;
        }
        if (attr === 'y' || attr === 'cy' || attr === 'ry' || attr === 'y1' ||
            attr === 'y2' || attr === 'height' || attr === 'dy') {
            return height;
        }
        return Math.sqrt((width * width + height * height) / 2);
    }
    function parseSimpleLength(text, element, attr) {
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i
            .exec(String(text).trim());
        if (match === null)
            return null;
        var value = Number(match[1]);
        if (!isFinite(value))
            return null;
        var unit = match[2].toLowerCase();
        if (unit === '' || unit === 'px')
            return { value: value, unit: unit, px: value };
        var fontSize = fontSizeOf(element);
        var factors = {
            'in': 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
            pt: 96 / 72, pc: 16, em: fontSize, ex: fontSize / 2,
            ch: fontSize / 2, rem: 16
        };
        if (unit === '%')
            return { value: value, unit: '%', px: value };
        if (factors[unit] === undefined)
            return null;
        return { value: value, unit: unit, px: value * factors[unit] };
    }
    function parseCalcLength(text, element, attr) {
        var inner = String(text).trim().slice(5, -1).trim();
        if (inner === '')
            return null;
        var tokens = inner.replace(/\s*([+-])\s*/g, ' $1 ').trim().split(/\s+/);
        var total = 0, sign = 1, expectTerm = true, saw = false;
        for (var i = 0; i < tokens.length; i++) {
            var token = tokens[i];
            if (token === '+' || token === '-') {
                if (expectTerm && saw)
                    return null;
                sign = token === '-' ? -1 : 1;
                expectTerm = true;
                continue;
            }
            var term = parseSimpleLength(token, element, attr);
            if (term === null)
                return null;
            var px = term.unit === '%' ? term.value * lengthBasisFor(attr, element) / 100 : term.px;
            total += sign * px;
            sign = 1;
            expectTerm = false;
            saw = true;
        }
        if (!saw || expectTerm)
            return null;
        return { value: total, unit: 'px', px: total };
    }
    function parseLengthValue(text, element, attr) {
        var source = String(text).trim();
        if (/^calc\(/i.test(source)) {
            if (source.charAt(source.length - 1) !== ')')
                return null;
            return parseCalcLength(source, element, attr);
        }
        return parseSimpleLength(source, element, attr);
    }
    function parseAngleValue(text) {
        var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i
            .exec(String(text).trim());
        if (match === null)
            return null;
        var unit = (match[2] || 'deg').toLowerCase();
        var value = Number(match[1]);
        if (!isFinite(value))
            return null;
        var factor = 1;
        if (unit === 'rad')
            factor = 180 / Math.PI;
        else if (unit === 'grad')
            factor = 0.9;
        else if (unit === 'turn')
            factor = 360;
        var suffix = unit === 'deg' ? 'deg' : unit === 'rad' ? 'rad' :
            unit === 'grad' ? 'grad' : unit === 'turn' ? 'turn' : 'deg';
        return { degrees: value * factor, unit: suffix,
            valueInUnit: unit === 'rad' ? value * 180 / Math.PI / (180 / Math.PI) :
                unit === 'grad' ? value * 180 / Math.PI / 0.9 : value,
            factor: factor };
    }
    function formatAngle(degrees, unit) {
        var factor = 1;
        if (unit === 'rad')
            factor = 180 / Math.PI;
        else if (unit === 'grad')
            factor = 0.9;
        else if (unit === 'turn')
            factor = 360;
        return H.formatNumber(degrees / factor) + unit;
    }
    function parseNumberList(text) {
        var parts = H.splitList(text);
        if (parts.length === 0)
            return null;
        var values = [];
        for (var i = 0; i < parts.length; i++) {
            var number = Number(parts[i]);
            if (!isFinite(number))
                return null;
            values.push(number);
        }
        return values;
    }
    function serializeNumbers(values) {
        return values.map(H.formatNumber).join(' ');
    }
    function resolveColor(text, element) {
        var rawValue = String(text || '').trim();
        var value = '';
        for (var ui = 0; ui < rawValue.length; ui++) {
            var uch = rawValue.charAt(ui);
            if (uch === String.fromCharCode(92)) {
                ui++;
                if (ui < rawValue.length)
                    value += rawValue.charAt(ui);
            }
            else {
                value += uch;
            }
        }
        var lower = value.toLowerCase();
        if (lower === 'inherit' || lower === 'unset') {
            var node = element.parentNode;
            var depth = 0;
            while (node && node.nodeType === 1 && depth < 64) {
                var raw = directAttribute(node, 'fill');
                if (raw === '')
                    raw = directAttribute(node, 'color');
                if (raw !== '')
                    return resolveColor(raw, node);
                var map = H.inlineMap(node);
                if (map['fill'] !== undefined)
                    return resolveColor(map['fill'], node);
                if (map['color'] !== undefined)
                    return resolveColor(map['color'], node);
                node = node.parentNode;
                depth++;
            }
            return 'rgb(0, 0, 0)';
        }
        if (lower === 'currentcolor') {
            var node = element, depth = 0;
            while (node && node.nodeType === 1 && depth < 64) {
                var colorRaw = directAttribute(node, 'color');
                if (colorRaw === '') {
                    var map2 = H.inlineMap(node);
                    if (map2['color'] !== undefined)
                        colorRaw = map2['color'];
                }
                if (colorRaw !== '') {
                    var lowerColor = String(colorRaw).trim().toLowerCase();
                    if (lowerColor !== 'currentcolor' && lowerColor !== 'inherit' &&
                        lowerColor !== 'unset')
                        return resolveColor(colorRaw, node);
                }
                node = node.parentNode;
                depth++;
            }
            return 'rgb(0, 0, 0)';
        }
        return value;
    }
    var PATH_TOKEN = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/g;
    function parsePathSegments(text) {
        if (text === null || text === undefined)
            return null;
        var source = String(text).trim();
        if (source === '')
            return { segments: [], empty: true };
        var index = 0;
        var command = '';
        var segments = [];
        var currentX = 0, currentY = 0;
        var startX = 0, startY = 0;
        var lastControlX = 0, lastControlY = 0;
        var lastType = '';
        function skip() {
            while (index < source.length && /[\s,]/.test(source.charAt(index)))
                index++;
        }
        function readNumber() {
            skip();
            var match = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
            if (match === null)
                return null;
            index += match[0].length;
            return Number(match[0]);
        }
        function readFlag() {
            skip();
            var ch = source.charAt(index);
            if (ch === '0' || ch === '1') {
                index++;
                return Number(ch);
            }
            return null;
        }
        var count = 0;
        while (index < source.length) {
            skip();
            if (index >= source.length)
                break;
            var ch = source.charAt(index);
            if (/[a-zA-Z]/.test(ch)) {
                command = ch;
                index++;
            }
            else if (command === '') {
                return null;
            }
            else if (command === 'M') {
                command = 'L';
            }
            else if (command === 'm') {
                command = 'l';
            }
            var relative = command === command.toLowerCase();
            var upper = command.toUpperCase();
            var seg = { command: command, upper: upper };
            if (upper === 'Z') {
                seg.x = startX;
                seg.y = startY;
                seg.rel = relative;
                currentX = startX;
                currentY = startY;
                segments.push(seg);
                lastType = 'Z';
                command = '';
                count++;
                continue;
            }
            if (upper === 'H') {
                var x = readNumber();
                if (x === null)
                    return null;
                var absX = relative ? currentX + x : x;
                seg.params = [absX];
                seg.fromX = currentX;
                seg.fromY = currentY;
                seg.x = absX;
                seg.y = currentY;
                seg.rel = relative;
                segments.push(seg);
                currentX = absX;
                lastType = 'H';
                count++;
                continue;
            }
            if (upper === 'V') {
                var y = readNumber();
                if (y === null)
                    return null;
                var absY = relative ? currentY + y : y;
                seg.params = [absY];
                seg.fromX = currentX;
                seg.fromY = currentY;
                seg.x = currentX;
                seg.y = absY;
                seg.rel = relative;
                segments.push(seg);
                currentY = absY;
                lastType = 'V';
                count++;
                continue;
            }
            if (upper === 'M' || upper === 'L' || upper === 'T') {
                var px = readNumber(), py = readNumber();
                if (px === null || py === null)
                    return null;
                var ax = relative ? currentX + px : px;
                var ay = relative ? currentY + py : py;
                seg.params = [ax, ay];
                seg.fromX = currentX;
                seg.fromY = currentY;
                seg.x = ax;
                seg.y = ay;
                seg.rel = relative;
                if (upper === 'M') {
                    startX = ax;
                    startY = ay;
                }
                if (upper === 'T' && lastType === 'Q') {
                    seg.qx = 2 * currentX - (segments.length > 0 ? segments[segments.length - 1].qx : currentX);
                    seg.qy = 2 * currentY - (segments.length > 0 ? segments[segments.length - 1].qy : currentY);
                }
                else if (upper === 'T') {
                    seg.qx = currentX;
                    seg.qy = currentY;
                }
                segments.push(seg);
                currentX = ax;
                currentY = ay;
                lastType = upper;
                count++;
                continue;
            }
            if (upper === 'C' || upper === 'S' || upper === 'Q') {
                var p1x, p1y, p2x, p2y, endx, endy;
                if (upper === 'Q') {
                    p1x = readNumber();
                    p1y = readNumber();
                    endx = readNumber();
                    endy = readNumber();
                    if (p1x === null || p1y === null || endx === null || endy === null)
                        return null;
                    if (relative) {
                        p1x += currentX;
                        p1y += currentY;
                        endx += currentX;
                        endy += currentY;
                    }
                    seg.params = [p1x, p1y, endx, endy];
                    seg.qx = p1x;
                    seg.qy = p1y;
                    seg.x = endx;
                    seg.y = endy;
                }
                else if (upper === 'S') {
                    p2x = readNumber();
                    p2y = readNumber();
                    endx = readNumber();
                    endy = readNumber();
                    if (p2x === null || p2y === null || endx === null || endy === null)
                        return null;
                    if (relative) {
                        p2x += currentX;
                        p2y += currentY;
                        endx += currentX;
                        endy += currentY;
                    }
                    if (lastType === 'C' || lastType === 'S') {
                        var previous = segments[segments.length - 1];
                        p1x = 2 * currentX - previous.cx2;
                        p1y = 2 * currentY - previous.cy2;
                    }
                    else {
                        p1x = currentX;
                        p1y = currentY;
                    }
                    seg.params = [p1x, p1y, p2x, p2y, endx, endy];
                    seg.cx1 = p1x;
                    seg.cy1 = p1y;
                    seg.cx2 = p2x;
                    seg.cy2 = p2y;
                    seg.x = endx;
                    seg.y = endy;
                }
                else {
                    p1x = readNumber();
                    p1y = readNumber();
                    p2x = readNumber();
                    p2y = readNumber();
                    endx = readNumber();
                    endy = readNumber();
                    if (p1x === null || p1y === null || p2x === null || p2y === null ||
                        endx === null || endy === null)
                        return null;
                    if (relative) {
                        p1x += currentX;
                        p1y += currentY;
                        p2x += currentX;
                        p2y += currentY;
                        endx += currentX;
                        endy += currentY;
                    }
                    seg.params = [p1x, p1y, p2x, p2y, endx, endy];
                    seg.cx1 = p1x;
                    seg.cy1 = p1y;
                    seg.cx2 = p2x;
                    seg.cy2 = p2y;
                    seg.x = endx;
                    seg.y = endy;
                }
                seg.fromX = currentX;
                seg.fromY = currentY;
                seg.rel = relative;
                segments.push(seg);
                currentX = seg.x;
                currentY = seg.y;
                lastType = upper;
                count++;
                continue;
            }
            if (upper === 'A') {
                var rx = readNumber(), ry = readNumber(), angle = readNumber();
                var large = readFlag(), sweep = readFlag();
                var ax2 = readNumber(), ay2 = readNumber();
                if (rx === null || ry === null || angle === null || large === null ||
                    sweep === null || ax2 === null || ay2 === null)
                    return null;
                var end2x = relative ? currentX + ax2 : ax2;
                var end2y = relative ? currentY + ay2 : ay2;
                seg.params = [rx, ry, angle, large, sweep, end2x, end2y];
                seg.fromX = currentX;
                seg.fromY = currentY;
                seg.x = end2x;
                seg.y = end2y;
                seg.rel = relative;
                segments.push(seg);
                currentX = end2x;
                currentY = end2y;
                lastType = 'A';
                count++;
                continue;
            }
            return null;
        }
        return { segments: segments, empty: false };
    }
    function compatiblePathSegments(first, second) {
        if (first === null || second === null)
            return false;
        if (first.empty && second.empty)
            return false;
        if (first.empty || second.empty)
            return false;
        if (first.segments.length === second.segments.length) {
            for (var i = 0; i < first.segments.length; i++) {
                if (first.segments[i].upper !== second.segments[i].upper)
                    return false;
            }
            return true;
        }
        // Pair segments after reducing each to absolute canonical forms.
        return false;
    }
    function complementaryPathPair(first, second) {
        if (first === null || second === null)
            return false;
        if (first.empty || second.empty)
            return false;
        if (first.segments.length !== second.segments.length)
            return false;
        for (var i = 0; i < first.segments.length; i++) {
            if (first.segments[i].upper !== second.segments[i].upper)
                return false;
        }
        return true;
    }
    function addPathData(firstText, secondText, element) {
        var first = parsePathSegments(firstText);
        var second = parsePathSegments(secondText);
        if (!complementaryPathPair(first, second))
            return null;
        var out = [];
        var currentX = 0, currentY = 0;
        for (var i = 0; i < first.segments.length; i++) {
            var a = first.segments[i], b = second.segments[i];
            var command = a.command;
            var upper = a.upper;
            if (upper === 'Z') {
                out.push('Z');
                continue;
            }
            if (upper === 'H') {
                var h = a.params[0] + b.params[0];
                out.push(command + ' ' + H.formatNumber(h));
                currentX = h;
                continue;
            }
            if (upper === 'V') {
                var v = a.params[0] + b.params[0];
                out.push(command + ' ' + H.formatNumber(v));
                currentY = v;
                continue;
            }
            if (upper === 'M' || upper === 'L') {
                var mx = a.params[0] + b.params[0], my = a.params[1] + b.params[1];
                out.push(command + ' ' + H.formatNumber(mx) + ' ' + H.formatNumber(my));
                currentX = mx;
                currentY = my;
                continue;
            }
            if (upper === 'Q' || upper === 'T') {
                var values = [];
                for (var q = 0; q < a.params.length; q++)
                    values.push(a.params[q] + b.params[q]);
                out.push(command + ' ' + serializeNumbers(values));
                currentX = values[values.length - 2];
                currentY = values[values.length - 1];
                continue;
            }
            if (upper === 'C' || upper === 'S') {
                var list = [];
                for (var c = 0; c < a.params.length; c++)
                    list.push(a.params[c] + b.params[c]);
                out.push(command + ' ' + serializeNumbers(list));
                currentX = list[list.length - 2];
                currentY = list[list.length - 1];
                continue;
            }
            if (upper === 'A') {
                var arc = [];
                arc.push(a.params[0] + b.params[0]);
                arc.push(a.params[1] + b.params[1]);
                arc.push(a.params[2] + b.params[2]);
                arc.push(b.params[3]);
                arc.push(b.params[4]);
                arc.push(a.params[5] + b.params[5]);
                arc.push(a.params[6] + b.params[6]);
                out.push(command + ' ' + serializeNumbers(arc));
                currentX = arc[5];
                currentY = arc[6];
                continue;
            }
            return null;
        }
        return out.join(' ');
    }
    function interpolatePathData(fromText, toText, progress, element) {
        var resolvedFrom = resolvePathText(fromText, element);
        var resolvedTo = resolvePathText(toText, element);
        var first = parsePathSegments(resolvedFrom);
        var second = parsePathSegments(resolvedTo);
        if (first === null || second === null)
            return progress < 0.5 ? fromText : toText;
        if (first.empty || second.empty) {
            if (first.empty && second.empty)
                return '';
            return progress < 0.5 ? (first.empty ? '' : resolvedFrom) : (second.empty ? '' : resolvedTo);
        }
        if (!complementaryPathPair(first, second)) {
            return progress < 0.5 ? resolvedFrom : resolvedTo;
        }
        var out = [];
        var currentX = 0, currentY = 0;
        var startX = 0, startY = 0;
        for (var i = 0; i < first.segments.length; i++) {
            var a = first.segments[i], b = second.segments[i];
            var upper = a.upper;
            if (upper === 'Z') {
                out.push('Z');
                currentX = startX;
                currentY = startY;
                continue;
            }
            var relative = b.rel === true || b.command === b.command.toLowerCase();
            var interpolated = [];
            for (var p = 0; p < a.params.length; p++) {
                interpolated.push(a.params[p] + (b.params[p] - a.params[p]) * progress);
            }
            if (upper === 'M')
                startX = interpolated[0], startY = interpolated[1];
            if (upper === 'H') {
                var hx = interpolated[0];
                if (relative)
                    out.push('h ' + H.formatNumber(hx - currentX));
                else
                    out.push((b.command === 'H' ? 'H ' : 'h ') + H.formatNumber(hx));
                currentX = hx;
                continue;
            }
            if (upper === 'V') {
                var vy = interpolated[0];
                if (relative)
                    out.push('v ' + H.formatNumber(vy - currentY));
                else
                    out.push((b.command === 'V' ? 'V ' : 'v ') + H.formatNumber(vy));
                currentY = vy;
                continue;
            }
            if (upper === 'M' || upper === 'L') {
                var x = interpolated[0], y = interpolated[1];
                if (relative) {
                    out.push((upper === 'M' ? 'm ' : 'l ') +
                        H.formatNumber(x - currentX) + ' ' + H.formatNumber(y - currentY));
                }
                else {
                    out.push((upper === 'M' ? 'M ' : 'L ') +
                        H.formatNumber(x) + ' ' + H.formatNumber(y));
                }
                currentX = x;
                currentY = y;
                continue;
            }
            if (upper === 'S') {
                var sx2 = a.params[2] + (b.params[2] - a.params[2]) * progress;
                var sy2 = a.params[3] + (b.params[3] - a.params[3]) * progress;
                var sex = a.params[4] + (b.params[4] - a.params[4]) * progress;
                var sey = a.params[5] + (b.params[5] - a.params[5]) * progress;
                if (relative) {
                    out.push('s ' + serializeNumbers([sx2 - currentX, sy2 - currentY,
                        sex - currentX, sey - currentY]));
                }
                else {
                    out.push('S ' + serializeNumbers([sx2, sy2, sex, sey]));
                }
                currentX = sex;
                currentY = sey;
                continue;
            }
            if (upper === 'C') {
                if (relative) {
                    var values = [
                        interpolated[0] - currentX, interpolated[1] - currentY,
                        interpolated[2] - currentX, interpolated[3] - currentY,
                        interpolated[4] - currentX, interpolated[5] - currentY
                    ];
                    out.push('c ' + serializeNumbers(values));
                }
                else {
                    out.push('C ' + serializeNumbers(interpolated));
                }
                currentX = interpolated[4];
                currentY = interpolated[5];
                continue;
            }
            if (upper === 'Q' || upper === 'T') {
                if (upper === 'T') {
                    var tx = interpolated[0], ty = interpolated[1];
                    if (relative) {
                        out.push('t ' + H.formatNumber(tx - currentX) + ' ' + H.formatNumber(ty - currentY));
                    }
                    else {
                        out.push('T ' + H.formatNumber(tx) + ' ' + H.formatNumber(ty));
                    }
                    currentX = tx;
                    currentY = ty;
                }
                else {
                    if (relative) {
                        var qvalues = [
                            interpolated[0] - currentX, interpolated[1] - currentY,
                            interpolated[2] - currentX, interpolated[3] - currentY
                        ];
                        out.push('q ' + serializeNumbers(qvalues));
                    }
                    else {
                        out.push('Q ' + serializeNumbers(interpolated));
                    }
                    currentX = interpolated[2];
                    currentY = interpolated[3];
                }
                continue;
            }
            if (upper === 'A') {
                var arc = interpolated.slice();
                if (progress <= 0) {
                    arc[3] = a.params[3];
                    arc[4] = a.params[4];
                }
                else if (progress >= 1) {
                    arc[3] = b.params[3];
                    arc[4] = b.params[4];
                }
                else {
                    arc[3] = interpolated[3] !== 0 ? 1 : 0;
                    arc[4] = interpolated[4] !== 0 ? 1 : 0;
                }
                if (relative) {
                    out.push('a ' + H.formatNumber(arc[0]) + ' ' + H.formatNumber(arc[1]) +
                        ' ' + H.formatNumber(arc[2]) + ' ' + arc[3] + ' ' + arc[4] +
                        ' ' + H.formatNumber(arc[5] - currentX) +
                        ' ' + H.formatNumber(arc[6] - currentY));
                }
                else {
                    out.push('A ' + H.formatNumber(arc[0]) + ' ' + H.formatNumber(arc[1]) +
                        ' ' + H.formatNumber(arc[2]) + ' ' + arc[3] + ' ' + arc[4] +
                        ' ' + H.formatNumber(arc[5]) + ' ' + H.formatNumber(arc[6]));
                }
                currentX = arc[5];
                currentY = arc[6];
                continue;
            }
            return null;
        }
        return out.join(' ');
    }
    // ----- Animation values -------------------------------------------------
    function splitValues(animation) {
        var values = animation.getAttribute('values');
        if (values === null || values === undefined)
            return null;
        var parts = String(values).split(';');
        if (parts.length > 1 && parts[parts.length - 1].trim() === '')
            parts.pop();
        return parts;
    }
    function interpolationList(animation, attr, element, base) {
        var values = splitValues(animation);
        var from = animation.getAttribute('from');
        var to = animation.getAttribute('to');
        var by = animation.getAttribute('by');
        if (values !== null)
            return values;
        if (from !== null && to !== null)
            return [from, to];
        if (from !== null && by !== null) {
            var sum = byValue(from, by, attr, element);
            return sum === null ? null : [from, sum];
        }
        if (by !== null) {
            var computed = byValue(base, by, attr, element);
            return computed === null ? null : [base, computed];
        }
        if (to !== null)
            return [base, to];
        return null;
    }
    function isLengthListContext(attr, element) {
        return (attr === 'x' || attr === 'y' || attr === 'dx' || attr === 'dy') &&
            element && (element.localName === 'text' || element.localName === 'tspan' ||
            element.localName === 'textPath');
    }
    function parseLengthListInfo(text, attr, element) {
        var source = String(text).trim();
        if (source === '')
            return null;
        var tokens = source.split(/\s+/);
        var out = [];
        for (var i = 0; i < tokens.length; i++) {
            var parsed = parseLengthValue(tokens[i], element, attr);
            if (parsed === null)
                return null;
            var px = parsed.unit === '%' ? parsed.value * lengthBasisFor(attr, element) / 100 : parsed.px;
            out.push({ value: parsed.value, unit: parsed.unit, px: px });
        }
        return out;
    }
    function parseLengthListPx(text, attr, element) {
        var info = parseLengthListInfo(text, attr, element);
        if (info === null)
            return null;
        var out = [];
        for (var i = 0; i < info.length; i++)
            out.push(info[i].px);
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
            }
            else if (unit === 'px' || unit === 'em' || unit === 'ex' ||
                unit === 'ch' || unit === 'rem') {
                out.push(H.formatNumber(px) + 'px');
            }
            else if (unit === '%') {
                out.push(H.formatNumber(px / basis * 100) + '%');
            }
            else if (factors[unit] !== undefined) {
                out.push(H.formatNumber(px / factors[unit]) + unit);
            }
            else {
                out.push(H.formatNumber(px));
            }
        }
        return out.join(' ');
    }
    function scalePathData(byText, amount) {
        var parsed = parsePathSegments(byText);
        if (parsed === null || parsed.empty)
            return null;
        var out = [];
        for (var i = 0; i < parsed.segments.length; i++) {
            var seg = parsed.segments[i];
            var upper = seg.upper;
            if (upper === 'Z') {
                out.push('Z');
                continue;
            }
            var params = seg.params || [];
            if (upper === 'H') {
                out.push('H ' + H.formatNumber(params[0] * amount));
            }
            else if (upper === 'V') {
                out.push('V ' + H.formatNumber(params[0] * amount));
            }
            else if (upper === 'M' || upper === 'L' || upper === 'T') {
                out.push(upper + ' ' + serializeNumbers([params[0] * amount, params[1] * amount]));
            }
            else if (upper === 'Q') {
                out.push('Q ' + serializeNumbers([params[0] * amount, params[1] * amount,
                    params[2] * amount, params[3] * amount]));
            }
            else if (upper === 'C') {
                var scaledC = [];
                for (var c = 0; c < params.length; c++)
                    scaledC.push(params[c] * amount);
                out.push('C ' + serializeNumbers(scaledC));
            }
            else if (upper === 'S') {
                out.push('S ' + serializeNumbers([params[2] * amount, params[3] * amount,
                    params[4] * amount, params[5] * amount]));
            }
            else if (upper === 'A') {
                out.push('A ' + H.formatNumber(params[0] * amount) + ' ' +
                    H.formatNumber(params[1] * amount) + ' ' + H.formatNumber(params[2]) + ' ' +
                    params[3] + ' ' + params[4] + ' ' + H.formatNumber(params[5] * amount) + ' ' +
                    H.formatNumber(params[6] * amount));
            }
            else {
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
                if (typeof node.getAttribute === 'function')
                    raw = node.getAttribute('d');
                var map = H.inlineMap(node);
                if (map['d'] !== undefined && String(map['d']).trim() !== '')
                    raw = map['d'];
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
        if (lower === 'none')
            return '';
        if (/^path\(/i.test(source))
            return unwrapPathProperty(source);
        return source;
    }
    function byValue(fromText, byText, attr, element) {
        if (attr === 'd' || attr === 'path') {
            if (String(fromText).trim() === '0')
                return scalePathData(byText, 1);
            return addPathData(fromText, byText, element);
        }
        if (attr === 'points' || attr === 'viewBox') {
            var a = parseNumberList(fromText), b = parseNumberList(byText);
            if (a === null || b === null || a.length !== b.length)
                return null;
            var result = [];
            for (var i = 0; i < a.length; i++)
                result.push(a[i] + b[i]);
            return serializeNumbers(result);
        }
        if (attr === 'orient') {
            var angleA = parseAngleValue(fromText), angleB = parseAngleValue(byText);
            if (angleA === null || angleB === null)
                return null;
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
            for (var n = 0; n < numberA.length; n++)
                out.push(numberA[n] + numberB[n]);
            return serializeNumbers(out);
        }
        return null;
    }
    var ANGLE_ATTRIBUTES = { orient: true };
    function formatColorPrecise(color) {
        var r = H.formatNumber(color.r), g = H.formatNumber(color.g), b = H.formatNumber(color.b);
        if (color.a === undefined || color.a >= 1)
            return 'rgb(' + r + ', ' + g + ', ' + b + ')';
        return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + H.formatNumber(color.a) + ')';
    }
    function addAnimationValues(baseText, valueText, attr, element) {
        if (attr === 'd' || attr === 'path')
            return addPathData(baseText, valueText, element);
        var result = byValue(baseText, valueText, attr, element);
        if (result !== null)
            return result;
        if (attr === 'points' || attr === 'viewBox') {
            var a = parseNumberList(baseText), b = parseNumberList(valueText);
            if (a !== null && b !== null && a.length === b.length) {
                var list = [];
                for (var i = 0; i < a.length; i++)
                    list.push(a[i] + b[i]);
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
        if (attr === 'd' || attr === 'path')
            return interpolatePathData(fromText, toText, progress, element);
        if (isLengthListContext(attr, element)) {
            var fromList = parseLengthListInfo(fromText, attr, element);
            var toList = parseLengthListInfo(toText, attr, element);
            if (fromList === null || toList === null)
                return progress < 0.5 ? fromText : toText;
            if (fromList.length !== toList.length)
                return progress < 0.5 ? fromText : toText;
            return serializeLengthListInterpolation(fromList, toList, progress, attr, element);
        }
        if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
            var angleA = parseAngleValue(fromText), angleB = parseAngleValue(toText);
            if (angleA === null || angleB === null)
                return progress < 0.5 ? fromText : toText;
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
            for (var i = 0; i < a.length; i++)
                out.push(a[i] + (b[i] - a[i]) * progress);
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
            if (numberA.length === 1 && numberB.length === 2)
                numberA = [numberA[0], numberA[0]];
            else if (numberA.length === 2 && numberB.length === 1)
                numberB = [numberB[0], numberB[0]];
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
        if (keyTimes === null || keySplines === null || progress <= keyTimes[0])
            return 0;
        if (progress >= keyTimes[keyTimes.length - 1])
            return 1;
        for (var i = 0; i < keyTimes.length - 1; i++) {
            if (progress >= keyTimes[i] && progress <= keyTimes[i + 1]) {
                var span = keyTimes[i + 1] - keyTimes[i];
                var local = span > 0 ? (progress - keyTimes[i]) / span : 0;
                var spline = keySplines[i];
                if (spline === undefined || spline === null)
                    return local;
                var curve = H.parseEasing('cubic-bezier(' + spline.join(',') + ')');
                return curve(local);
            }
        }
        return progress;
    }
    function parseTimesAttribute(animation) {
        var text = animation.getAttribute('keyTimes');
        if (text === null || text === undefined)
            return null;
        var parts = String(text).trim().split(';');
        if (parts.length > 1 && parts[parts.length - 1].trim() === '')
            parts.pop();
        var times = [];
        for (var i = 0; i < parts.length; i++) {
            var number = Number(parts[i].trim());
            if (!isFinite(number))
                return null;
            times.push(number);
        }
        return times;
    }
    function parseSplinesAttribute(animation) {
        var text = animation.getAttribute('keySplines');
        if (text === null || text === undefined)
            return null;
        var groups = String(text).trim().split(';');
        if (groups.length > 1 && groups[groups.length - 1].trim() === '')
            groups.pop();
        var result = [];
        for (var i = 0; i < groups.length; i++) {
            var parts = groups[i].trim().split(/[\s,]+/);
            if (parts.length !== 4)
                return null;
            var values = [];
            for (var p = 0; p < 4; p++) {
                var number = Number(parts[p]);
                if (!isFinite(number))
                    return null;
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
        if (animation.localName === 'animateMotion')
            return computeMotionValue(animation, element, base, progress, iteration);
        var type = (animation.getAttribute('type') || 'translate').trim();
        if (type === '')
            type = 'translate';
        var values = splitValues(animation);
        var from = animation.getAttribute('from');
        var to = animation.getAttribute('to');
        var by = animation.getAttribute('by');
        if (values === null) {
            if (from !== null && to !== null)
                values = [from, to];
            else if (from !== null && by !== null)
                values = [from, from + ',' + by];
            else if (by !== null)
                values = ['0', by];
            else if (to !== null)
                values = ['0', to];
            else
                return null;
        }
        var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
        var keyTimes = parseTimesAttribute(animation);
        var index, local;
        if (calcMode === 'discrete') {
            var count = values.length;
            if (keyTimes === null) {
                index = Math.min(count - 1, Math.floor(progress * count));
                local = 0;
            }
            else {
                index = 0;
                for (var i = 0; i < keyTimes.length; i++) {
                    if (progress >= keyTimes[i])
                        index = i;
                }
                if (index >= count)
                    index = count - 1;
                local = 0;
            }
            var chosen = values[index];
            var chosenList = parseNumberList(chosen);
            return chosenList === null ? null : type + '(' + chosenList.map(H.formatNumber).join(', ') + ')';
        }
        var fromList = parseNumberList(values[0]);
        var toList = parseNumberList(values[values.length - 1]);
        if (fromList === null || toList === null || fromList.length !== toList.length)
            return null;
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
        if (numbers === null || numbers.length < 2)
            return null;
        return { x: numbers[0], y: numbers[1] };
    }
    function motionKeyPointFraction(animation, progress) {
        var keyPointsText = animation.getAttribute('keyPoints');
        if (keyPointsText === null || keyPointsText === undefined ||
            String(keyPointsText).trim() === '')
            return progress;
        var rawParts = String(keyPointsText).split(';');
        if (rawParts.length > 1 && rawParts[rawParts.length - 1].trim() === '')
            rawParts.pop();
        var keyPoints = [];
        for (var i = 0; i < rawParts.length; i++) {
            var number = Number(rawParts[i].trim());
            if (!isFinite(number) || number < 0 || number > 1)
                return progress;
            keyPoints.push(number);
        }
        if (keyPoints.length === 0)
            return progress;
        if (keyPoints.length === 1)
            return keyPoints[0];
        var keyTimes = parseTimesAttribute(animation);
        if (keyTimes === null || keyTimes.length !== keyPoints.length) {
            keyTimes = [];
            for (var t = 0; t < keyPoints.length; t++) {
                keyTimes.push(t / (keyPoints.length - 1));
            }
        }
        if (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1)
            return progress;
        var index = 0;
        for (var k = 0; k < keyTimes.length - 1; k++) {
            if (progress >= keyTimes[k])
                index = k;
        }
        var motionMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
        if (motionMode === 'discrete') {
            var discreteIndex = 0;
            for (var dm = 0; dm < keyTimes.length; dm++) {
                if (progress >= keyTimes[dm])
                    discreteIndex = dm;
            }
            if (discreteIndex >= keyPoints.length)
                discreteIndex = keyPoints.length - 1;
            return keyPoints[discreteIndex];
        }
        var span = keyTimes[index + 1] - keyTimes[index];
        var local = span > 0 ? (progress - keyTimes[index]) / span : 1;
        if (local < 0)
            local = 0;
        if (local > 1)
            local = 1;
        var position = keyPoints[index] + (keyPoints[index + 1] - keyPoints[index]) * local;
        if (position < 0)
            position = 0;
        if (position > 1)
            position = 1;
        return position;
    }
    function motionPointAt(animation, progress, element, base) {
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
                    if (pathData === null)
                        pathData = target.getAttribute('path');
                    if (pathData === null && globalThis.__zipSvgGeometryAPI &&
                        typeof globalThis.__zipSvgGeometryAPI.shapeGeometry === 'function') {
                        try {
                            motionGeometry = globalThis.__zipSvgGeometryAPI.shapeGeometry(target);
                        }
                        catch (error) { }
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
                            if (progress >= keyTimesDiscrete[kd])
                                vertexIndex = kd;
                        }
                    }
                    else {
                        vertexIndex = Math.min(vertices.length - 1, Math.floor(progress * vertices.length));
                    }
                    var chosenVertex = vertices[vertexIndex];
                    var previousVertex = vertices[Math.max(0, vertexIndex - 1)];
                    var direction = Math.atan2(chosenVertex.y - previousVertex.y, chosenVertex.x - previousVertex.x) * 180 / Math.PI;
                    return { x: chosenVertex.x, y: chosenVertex.y, angle: direction };
                }
            }
            if (typeof globalThis.__zipSvgPathPointAt === 'function') {
                return globalThis.__zipSvgPathPointAt(String(pathData), motionKeyPointFraction(animation, progress));
            }
            return null;
        }
        var values = splitValues(animation);
        if (values === null) {
            var from = animation.getAttribute('from');
            var to = animation.getAttribute('to');
            var by = animation.getAttribute('by');
            if (from !== null && to !== null)
                values = [from, to];
            else if (from !== null && by !== null) {
                var startPoint = parseMotionPoint(from), deltaPoint = parseMotionPoint(by);
                if (startPoint === null || deltaPoint === null)
                    return null;
                values = [from, (startPoint.x + deltaPoint.x) + ',' + (startPoint.y + deltaPoint.y)];
            }
            else if (by !== null) {
                var basePoint = parseMotionPoint(base);
                if (basePoint === null)
                    basePoint = { x: 0, y: 0 };
                var stepPoint = parseMotionPoint(by);
                if (stepPoint === null)
                    return null;
                values = [basePoint.x + ',' + basePoint.y,
                    (basePoint.x + stepPoint.x) + ',' + (basePoint.y + stepPoint.y)];
            }
            else if (to !== null) {
                values = ['0,0', to];
            }
            else
                return null;
        }
        var points = [];
        for (var i = 0; i < values.length; i++) {
            var point = parseMotionPoint(values[i]);
            if (point === null)
                return null;
            points.push(point);
        }
        if (points.length === 1)
            return { x: points[0].x, y: points[0].y, angle: 0 };
        var valuesCalcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
        if (valuesCalcMode === 'discrete') {
            var valuesKeyTimes = parseTimesAttribute(animation);
            var pointIndex = 0;
            if (valuesKeyTimes !== null && valuesKeyTimes.length === points.length) {
                for (var kt = 0; kt < valuesKeyTimes.length; kt++) {
                    if (progress >= valuesKeyTimes[kt])
                        pointIndex = kt;
                }
            }
            else {
                pointIndex = Math.min(points.length - 1, Math.floor(progress * points.length));
            }
            var discretePoint = points[pointIndex];
            var priorPoint = points[Math.max(0, pointIndex - 1)];
            return { x: discretePoint.x, y: discretePoint.y,
                angle: Math.atan2(discretePoint.y - priorPoint.y, discretePoint.x - priorPoint.x) * 180 / Math.PI };
        }
        var scaled = progress * (points.length - 1);
        var index = Math.min(points.length - 2, Math.max(0, Math.floor(scaled)));
        var local = scaled - index;
        var a = points[index], b = points[index + 1];
        var dx = b.x - a.x, dy = b.y - a.y;
        return { x: a.x + dx * local, y: a.y + dy * local,
            angle: Math.atan2(dy, dx) * 180 / Math.PI };
    }
    function computeMotionValue(animation, element, base, progress, iteration) {
        var point = motionPointAt(animation, progress, element, base);
        if (point === null)
            return null;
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
        }
        else {
            var rotateText = String(rotate).trim().toLowerCase();
            if (rotateText === 'auto')
                rotation = angle;
            else if (rotateText === 'auto-reverse')
                rotation = angle + 180;
            else {
                var numeric = Number(rotateText);
                rotation = isFinite(numeric) ? numeric : 0;
            }
        }
        var result = 'translate(' + H.formatNumber(x) + ', ' + H.formatNumber(y) + ')';
        if (rotation !== 0)
            result += ' rotate(' + H.formatNumber(rotation) + ')';
        return result;
    }
    var NUMBER_ATTRIBUTES = { opacity: 1, offset: 1, pathLength: 1, divisor: 1, bias: 1,
        slope: 1, intercept: 1, amplitude: 1, exponent: 1, seed: 1, scale: 1,
        azimuth: 1, elevation: 1, z: 1, pointsAtX: 1, pointsAtY: 1, pointsAtZ: 1,
        diffuseConstant: 1, surfaceScale: 1, specularConstant: 1, specularExponent: 1,
        limitingConeAngle: 1, k1: 1, k2: 1, k3: 1, k4: 1 };
    var INTEGER_ATTRIBUTES = { targetX: 1, targetY: 1, numOctaves: 1 };
    var NUMBER_LIST_ATTRIBUTES = { rotate: 1, kernelMatrix: 1, stdDeviation: 1,
        baseFrequency: 1, radius: 1, kernelUnitLength: 1, order: 1 };
    var COLOR_ATTRIBUTES = { fill: 1, stroke: 1, color: 1, 'stop-color': 1,
        'flood-color': 1, 'lighting-color': 1 };
    var BOOLEAN_ATTRIBUTES = { preserveAlpha: 1 };
    var LENGTH_ATTRIBUTES = { x: 1, y: 1, width: 1, height: 1, cx: 1, cy: 1, r: 1,
        rx: 1, ry: 1, x1: 1, y1: 1, x2: 1, y2: 1, dx: 1, dy: 1, fr: 1,
        'stroke-width': 1, 'stroke-dashoffset': 1, textLength: 1, startOffset: 1,
        markerWidth: 1, markerHeight: 1, refX: 1, refY: 1, 'font-size': 1 };
    function validateAnimationValues(attr, values, element) {
        for (var i = 0; i < values.length; i++) {
            var text = String(values[i]).trim();
            var lower = text.toLowerCase();
            if (text === '' || lower === 'inherit' || lower === 'unset')
                continue;
            if (NUMBER_ATTRIBUTES[attr] || INTEGER_ATTRIBUTES[attr]) {
                var numbers = parseNumberList(text);
                if (numbers === null || numbers.length !== 1)
                    return false;
            }
            else if (NUMBER_LIST_ATTRIBUTES[attr]) {
                if (parseNumberList(text) === null)
                    return false;
            }
            else if (COLOR_ATTRIBUTES[attr]) {
                if (lower === 'none' || lower === 'currentcolor' || lower === 'context-fill' ||
                    lower === 'context-stroke' || /^url\(/i.test(text))
                    continue;
                if (H.parseColorValue(resolveColor(text, element)) === null)
                    return false;
            }
            else if (BOOLEAN_ATTRIBUTES[attr]) {
                if (lower !== 'true' && lower !== 'false')
                    return false;
            }
            else if (attr === 'points') {
                var ptParts = H.splitList(text);
                if (ptParts.length === 0 || ptParts.length % 2 !== 0)
                    return false;
                for (var pp = 0; pp < ptParts.length; pp++) {
                    var pn = Number(ptParts[pp]);
                    if (!isFinite(pn))
                        return false;
                }
            }
            else if (LENGTH_ATTRIBUTES[attr]) {
                var parts = H.splitList(text);
                if (parts.length === 0)
                    return false;
                for (var p = 0; p < parts.length; p++) {
                    if (parseLengthValue(parts[p], element, attr) === null)
                        return false;
                }
            }
        }
        return true;
    }
    function valuesInterpolable(fromText, toText, attr, element) {
        if (fromText === toText || attr === 'd' || attr === 'path')
            return true;
        if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
            return parseAngleValue(fromText) !== null && parseAngleValue(toText) !== null;
        }
        if (attr === 'points' || attr === 'viewBox') {
            var pa = parseNumberList(fromText), pb = parseNumberList(toText);
            return pa !== null && pb !== null && pa.length === pb.length;
        }
        if (H.parseColorValue(resolveColor(fromText, element)) !== null &&
            H.parseColorValue(resolveColor(toText, element)) !== null)
            return true;
        if (isLengthListContext(attr, element)) {
            return parseLengthListPx(fromText, attr, element) !== null &&
                parseLengthListPx(toText, attr, element) !== null;
        }
        if (parseLengthValue(fromText, element, attr) !== null &&
            parseLengthValue(toText, element, attr) !== null)
            return true;
        var na = parseNumberList(fromText), nb = parseNumberList(toText);
        if (na !== null && nb !== null) {
            if ((na.length === 1 && nb.length === 2) || (na.length === 2 && nb.length === 1))
                return true;
            return na.length === nb.length;
        }
        return false;
    }
    function valueAt(animation, element, attr, base, time, root) {
        var phase = animationPhase(animation, root, time);
        if (phase === null)
            return null;
        var info = phase.info;
        var active = phase.active;
        if (!active && !phase.frozen)
            return null;
        if (animation.localName === 'animateMotion' && attr !== 'transform')
            return null;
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
                    if (fraction > 1)
                        fraction = 1;
                }
                else if (fraction === 0 && iteration > 0) {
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
            if (fraction < 0)
                fraction = 0;
            if (fraction > 1 && !isFinite(info.end - info.start))
                fraction = 0;
            if (phase.frozen && fraction > 1)
                fraction = 1;
            var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
            var keyTimes = parseTimesAttribute(animation);
            var keySplines = parseSplinesAttribute(animation);
            if (calcMode === 'paced') {
                keyTimes = null;
                keySplines = null;
            }
            if (calcMode === 'spline') {
                if (keySplines === null)
                    return null;
                if (keyTimes !== null && keyTimes.length > 1 &&
                    (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1))
                    return null;
            }
            progress = fraction;
            if (calcMode === 'paced') {
                var pacedValues = splitValues(animation);
                if (pacedValues === null) {
                    var pacedFrom = animation.getAttribute('from');
                    var pacedTo = animation.getAttribute('to');
                    if (pacedFrom !== null && pacedTo !== null)
                        pacedValues = [pacedFrom, pacedTo];
                }
                if (pacedValues !== null && pacedValues.length > 1) {
                    var pacedNumbers = [];
                    var pacedOK = true;
                    for (var pv = 0; pv < pacedValues.length; pv++) {
                        var pnum = Number(String(pacedValues[pv]).trim());
                        if (!isFinite(pnum)) {
                            pacedOK = false;
                            break;
                        }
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
                if (from !== null && toAttr !== null)
                    values = [from, toAttr];
                else if (from !== null && by !== null) {
                    var sum = byValue(from, by, attr, element);
                    if (sum === null)
                        return null;
                    values = [from, sum];
                }
                else if (by !== null) {
                    var computed = byValue(base, by, attr, element);
                    if (computed === null)
                        return null;
                    values = [base, computed];
                }
                else if (toAttr !== null)
                    values = [base, toAttr];
                else
                    return null;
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
                        if (scaledBy === null)
                            return null;
                        if (additiveAttr === 'sum')
                            return scaledBy;
                        var composed = addAnimationValues(base, scaledBy, attr, element);
                        return composed === null ? null : composed;
                    }
                }
            }
            if (!validateAnimationValues(attr, values, element))
                return null;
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
                        if (progress >= keyTimes[k])
                            selected = k;
                    }
                }
                else if (BOOLEAN_ATTRIBUTES[attr] && mode !== 'discrete') {
                    selected = Math.max(0, Math.min(count - 1, Math.ceil(progress * count) - 1));
                }
                else {
                    selected = Math.max(0, Math.min(count - 1, Math.floor(progress * count)));
                }
                var discreteValue = values[selected] === undefined ? values[count - 1] : values[selected];
                if (typeof discreteValue === 'string')
                    discreteValue = discreteValue.trim();
                if (discreteValue === 'inherit')
                    return base;
                if ((mode === 'discrete' || discreteLike) &&
                    (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' &&
                    iteration > 0) {
                    var discreteAcc = discreteValue;
                    var discreteLast = values[values.length - 1];
                    for (var dacc = 0; dacc < iteration; dacc++) {
                        var summedDiscrete = addAnimationValues(discreteAcc, discreteLast, attr, element);
                        if (summedDiscrete === null)
                            break;
                        discreteAcc = summedDiscrete;
                    }
                    discreteValue = discreteAcc;
                }
                return discreteValue;
            }
            if (values.length === 1)
                return values[0];
            if (keyTimes !== null && keyTimes.length === values.length) {
                var left = 0;
                for (var kt = 0; kt < keyTimes.length - 1; kt++) {
                    if (progress >= keyTimes[kt])
                        left = kt;
                }
                if (progress <= keyTimes[0])
                    left = 0;
                var right = Math.min(values.length - 1, left + 1);
                var span = keyTimes[right] - keyTimes[left];
                var local = span > 0 ? (progress - keyTimes[left]) / span : 1;
                if (keySplines !== null && keySplines[left] !== undefined) {
                    local = H.parseEasing('cubic-bezier(' + keySplines[left].join(',') + ')')(Math.max(0, Math.min(1, local)));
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
                if (local2 < 0)
                    local2 = 0;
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
        if (hold !== null && hold !== undefined)
            return hold;
        var heldValues = splitValues(animation);
        if (heldValues !== null && heldValues.length > 0)
            return heldValues[heldValues.length - 1];
        var fromHold = animation.getAttribute('from');
        if (fromHold !== null)
            return fromHold;
        return null;
    }
    function smilValue(element, name) {
        if (!isElement(element) || !isAnimationElement || element.namespaceURI !== SVG_NS) {
            // Still search for animations of HTML? SMIL targets SVG elements.
            if (!isElement(element) || element.namespaceURI !== SVG_NS)
                return null;
        }
        var attr = normalizeName(name);
        var root = svgRootFor(element);
        if (root === null)
            return null;
        var time = currentTime(root);
        var animations = allAnimations(root);
        var active = [];
        for (var i = 0; i < animations.length; i++) {
            var animation = animations[i];
            var target = targetOf(animation);
            if (target !== element)
                continue;
            var animatedAttr = animationAttribute(animation);
            if (animatedAttr !== attr) {
                if (animation.localName === 'animateMotion' && attr === 'transform') {
                    // handled below
                }
                else {
                    continue;
                }
            }
            var intervalInfo = intervalAt(animation, root, time, 0, false);
            active.push({ animation: animation, order: active.length,
                start: intervalInfo === null ? Infinity : intervalInfo.start });
        }
        if (active.length === 0)
            return null;
        active.sort(function (left, right) {
            if (left.start !== right.start)
                return left.start - right.start;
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
                item.localName !== 'animateMotion')
                animationBase = '0';
            var value = valueAt(item, element, attr, animationBase, time, root);
            if (value === null)
                continue;
            if (attr === 'transform' && item.localName === 'animateMotion') {
                if (additive === 'sum' && current !== '' && current !== 'none') {
                    current = current + ' ' + value;
                }
                else if (base !== '' && base !== 'none') {
                    current = base + ' ' + value;
                }
                else {
                    current = value;
                }
            }
            else if (attr === 'transform' && additive === 'sum') {
                if (current !== '' && current !== 'none') {
                    current = current + ' ' + value;
                }
                else {
                    current = value;
                }
            }
            else if (attr === 'transform' && item.localName === 'animateTransform' &&
                item.getAttribute('by') !== null && item.getAttribute('from') === null &&
                item.getAttribute('to') === null && item.getAttribute('values') === null &&
                current !== '' && current !== 'none') {
                current = current + ' ' + value;
            }
            else if (additive === 'sum' && current !== '') {
                var combined = addAnimationValues(current, value, attr, element);
                if (combined === null)
                    continue;
                current = combined;
            }
            else {
                current = value;
            }
            result = current;
        }
        return result;
    }
    // ----- Event dispatch and timeline ticks -------------------------------
    function dispatchAnimationEvent(animation, type, detail) {
        if (!isElement(animation) || typeof animation.dispatchEvent !== 'function')
            return;
        try {
            var event = new Event(type);
            if (detail !== undefined) {
                try {
                    Object.defineProperty(event, 'detail', { value: detail, configurable: true });
                }
                catch (error) { }
            }
            animation.dispatchEvent(event);
        }
        catch (error) { }
    }
    function deferEvent(animation, type, detail) {
        var fire = function () { dispatchAnimationEvent(animation, type, detail); };
        if (typeof globalThis.setTimeout === 'function') {
            globalThis.setTimeout(fire, 0);
        }
        else {
            Promise.resolve().then(fire);
        }
    }
    function intervalKey(info) {
        return info === null ? '' : String(info.start) + ':' + String(info.end);
    }
    function seekEvents(root, oldTime, newTime) {
        if (newTime === oldTime)
            return;
        var animations = allAnimations(root);
        for (var i = 0; i < animations.length; i++) {
            var animation = animations[i];
            var runtime = runtimeOf(animation);
            if (newTime < oldTime) {
                var keptBegins = [];
                for (var rb = 0; rb < runtime.begins.length; rb++) {
                    if (runtime.begins[rb] <= newTime)
                        keptBegins.push(runtime.begins[rb]);
                }
                runtime.begins = keptBegins;
                bumpTimeline();
                var keptEnds = [];
                for (var re = 0; re < runtime.ends.length; re++) {
                    if (runtime.ends[re] <= newTime)
                        keptEnds.push(runtime.ends[re]);
                }
                runtime.ends = keptEnds;
            }
            var oldInfo = intervalAt(animation, root, oldTime, 0, false);
            var newInfo = intervalAt(animation, root, newTime, 0, false);
            var oldActive = oldInfo !== null && oldTime >= oldInfo.start && oldTime < oldInfo.end;
            var newActive = newInfo !== null && newTime >= newInfo.start && newTime < newInfo.end;
            if (newTime > oldTime) {
                var seekDur = parseDuration(animation);
                if (newActive && isFinite(seekDur) && seekDur > 0) {
                    var seekRepeat = parseRepeat(animation);
                    var crossed = 0;
                    var firstIteration = 0;
                    var lastIteration = 0;
                    for (var boundaryIteration = 1; boundaryIteration <= 10000; boundaryIteration++) {
                        if (isFinite(seekRepeat.count) && boundaryIteration >= seekRepeat.count)
                            break;
                        var boundaryTime = newInfo.start + seekDur * boundaryIteration;
                        if (boundaryTime >= newInfo.end)
                            break;
                        if (boundaryTime > oldTime && boundaryTime <= newTime) {
                            if (crossed === 0)
                                firstIteration = boundaryIteration;
                            lastIteration = boundaryIteration;
                            crossed++;
                        }
                    }
                    if (crossed > 1) {
                        var repeatSeekKey = 'seek-repeat:' + String(newInfo.start) + ':' + String(lastIteration);
                        if (runtime.states[repeatSeekKey] !== true) {
                            runtime.states[repeatSeekKey] = true;
                            void firstIteration;
                            deferEvent(animation, 'repeatEvent', lastIteration);
                        }
                    }
                }
                if (newActive) {
                    if (!oldActive) {
                        var key = 'begin:' + intervalKey(newInfo);
                        if (runtime.states[key] !== true) {
                            runtime.states[key] = true;
                            deferEvent(animation, 'beginEvent');
                        }
                    }
                    else if (oldInfo.start !== newInfo.start) {
                        deferEvent(animation, 'endEvent');
                        deferEvent(animation, 'beginEvent');
                    }
                }
                else if (oldActive) {
                    deferEvent(animation, 'endEvent');
                }
            }
            else {
                if (oldActive && !newActive) {
                    deferEvent(animation, 'endEvent');
                }
                if (newActive) {
                    if (oldActive && oldInfo.start !== newInfo.start) {
                        deferEvent(animation, 'endEvent');
                        deferEvent(animation, 'beginEvent');
                    }
                    else if (!oldActive) {
                        deferEvent(animation, 'beginEvent');
                    }
                }
            }
        }
    }
    function intervalList(animation, root, starts, atTime) {
        var list = [];
        var dur = parseDuration(animation);
        var total = relativeEnd(animation);
        for (var i = 0; i < starts.length; i++) {
            var start = starts[i];
            var end = dur < 0 ? start : (isFinite(total) ? start + total : Infinity);
            var ends = endTimes(animation, root, atTime, start, 0);
            for (var e = 0; e < ends.length; e++) {
                if (ends[e] >= start && ends[e] < end)
                    end = ends[e];
            }
            if (i + 1 < starts.length && starts[i + 1] > start && starts[i + 1] < end) {
                end = starts[i + 1];
            }
            list.push({ start: start, end: end });
        }
        return list;
    }
    function tickEvents(root, oldTime, newTime) {
        if (newTime <= oldTime)
            return;
        var animations = allAnimations(root);
        for (var i = 0; i < animations.length; i++) {
            var animation = animations[i];
            var starts = beginTimes(animation, root, newTime, 0);
            var dur = parseDuration(animation);
            var tickRuntime = runtimeOf(animation);
            for (var s = 0; s < starts.length; s++) {
                var start = starts[s];
                if (isFinite(dur) && dur > 0) {
                    var total = relativeEnd(animation);
                    var repeat = parseRepeat(animation);
                    var iteration = 1;
                    var boundary = start + dur;
                    var limit = Math.min(start + total, newTime);
                    while (boundary <= limit && (isFinite(repeat.count) ? iteration < repeat.count : true)) {
                        if (boundary > oldTime && boundary <= newTime) {
                            var repeatKey = 'tick-repeat:' + String(start) + ':' + String(iteration);
                            if (tickRuntime.states[repeatKey] !== true) {
                                tickRuntime.states[repeatKey] = true;
                                dispatchAnimationEvent(animation, 'repeatEvent', iteration);
                            }
                        }
                        iteration++;
                        boundary = start + dur * iteration;
                        if (iteration > 10000)
                            break;
                    }
                }
            }
            var intervals = intervalList(animation, root, starts, newTime);
            var events = [];
            for (var v = 0; v < intervals.length; v++) {
                var iv = intervals[v];
                if (iv.start >= oldTime && iv.start <= newTime) {
                    events.push({ time: iv.start, kind: 'begin', key: 'tick-begin:' + String(iv.start) });
                }
                if (isFinite(iv.end) && iv.end > oldTime && iv.end <= newTime) {
                    events.push({ time: iv.end, kind: 'end', key: 'tick-end:' + String(iv.start) });
                }
            }
            events.sort(function (a, b) {
                if (a.time !== b.time)
                    return a.time - b.time;
                return a.kind === 'end' ? -1 : 1;
            });
            for (var ev = 0; ev < events.length; ev++) {
                var item = events[ev];
                if (tickRuntime.states[item.key] === true)
                    continue;
                tickRuntime.states[item.key] = true;
                dispatchAnimationEvent(animation, item.kind === 'end' ? 'endEvent' : 'beginEvent');
            }
        }
    }
    function hasWatchers(root) {
        var animations = allAnimations(root);
        for (var i = 0; i < animations.length; i++) {
            var animation = animations[i];
            if (WATCHED.has(stateKey(animation)))
                return true;
            if (animation.getAttribute('onbegin') || animation.getAttribute('onend') ||
                animation.getAttribute('onrepeat'))
                return true;
            if (typeof animation.onbegin === 'function' || typeof animation.onend === 'function' ||
                typeof animation.onrepeat === 'function')
                return true;
        }
        return false;
    }
    function nextEventTime(root, time) {
        var animations = allAnimations(root);
        var next = Infinity;
        for (var i = 0; i < animations.length; i++) {
            var animation = animations[i];
            var starts = beginTimes(animation, root, time, 0);
            var intervals = intervalList(animation, root, starts, time);
            var dur = parseDuration(animation);
            var repeat = parseRepeat(animation);
            for (var v = 0; v < intervals.length; v++) {
                var iv = intervals[v];
                if (iv.start > time && iv.start < next)
                    next = iv.start;
                if (isFinite(iv.end) && iv.end > time && iv.end < next)
                    next = iv.end;
                if (isFinite(dur) && dur > 0 && (repeat.count === Infinity || repeat.count > 1)) {
                    var maxIter = isFinite(repeat.count) ? Math.min(repeat.count - 1, 10000) : 10000;
                    for (var it = 1; it <= maxIter; it++) {
                        var boundary = iv.start + dur * it;
                        if (boundary >= iv.end)
                            break;
                        if (boundary > time && boundary < next) {
                            next = boundary;
                            break;
                        }
                    }
                }
            }
        }
        return next;
    }
    function tickAll() {
        TICKER_SCHEDULED = false;
        var roots = [];
        if (globalThis.document) {
            if (typeof globalThis.document.querySelectorAll === 'function') {
                var svgs = globalThis.document.querySelectorAll('svg');
                for (var i = 0; i < svgs.length; i++)
                    roots.push(svgs[i]);
            }
            var documentElement = globalThis.document.documentElement;
            if (documentElement && documentElement.localName === 'svg' &&
                roots.indexOf(documentElement) === -1) {
                roots.push(documentElement);
            }
        }
        var earliestDelay = Infinity;
        for (var r = 0; r < roots.length; r++) {
            var root = roots[r];
            var state = ROOT_STATE.get(stateKey(root));
            if (state === undefined)
                state = stateOf(root);
            if (!hasWatchers(root))
                continue;
            if (state.paused) {
                var pausedTime = currentTime(root);
                var pausedAnimations = allAnimations(root);
                for (var pa = 0; pa < pausedAnimations.length; pa++) {
                    var pausedAnimation = pausedAnimations[pa];
                    var pausedInfo = intervalAt(pausedAnimation, root, pausedTime, 0, false);
                    if (pausedInfo === null || pausedTime < pausedInfo.start ||
                        pausedTime >= pausedInfo.end)
                        continue;
                    var pausedKey = 'begin:' + intervalKey(pausedInfo);
                    var pausedRuntime = runtimeOf(pausedAnimation);
                    if (pausedRuntime.states[pausedKey] !== true) {
                        pausedRuntime.states[pausedKey] = true;
                        deferEvent(pausedAnimation, 'beginEvent');
                    }
                }
                continue;
            }
            var time = currentTime(root);
            var old = state.lastCheck;
            if (time > old) {
                tickEvents(root, old, time);
                state.lastCheck = time;
            }
            var next = nextEventTime(root, time);
            if (isFinite(next)) {
                var delay = Math.max(0, Math.ceil((next - time) * 1000));
                if (delay < earliestDelay)
                    earliestDelay = delay;
            }
        }
        if (isFinite(earliestDelay)) {
            TICKER_SCHEDULED = true;
            var capped = earliestDelay > 100 ? 100 : earliestDelay;
            if (capped < 1)
                capped = 1;
            globalThis.setTimeout(tickAll, capped);
        }
    }
    function scheduleTicker() {
        if (TICKER_SCHEDULED)
            return;
        TICKER_SCHEDULED = true;
        if (typeof globalThis.setTimeout === 'function') {
            globalThis.setTimeout(tickAll, 0);
        }
    }
    // ----- SVG animation methods -------------------------------------------
    function requireAnimation(element) {
        if (!isElement(element) || !isAnimationElement(element)) {
            throw new TypeError('Illegal invocation');
        }
        return element;
    }
    function beginElementAt(animation, offset) {
        requireAnimation(animation);
        var root = svgRootFor(animation);
        if (root === null)
            return;
        var runtime = runtimeOf(animation);
        var restart = (animation.getAttribute('restart') || 'always').toLowerCase();
        var time = currentTime(root) + (Number(offset) || 0);
        if (restart === 'never') {
            var existing = intervalAt(animation, root, currentTime(root), 0, false);
            if (existing !== null && time >= existing.start)
                return;
        }
        if (restart === 'whennotactive') {
            var current = intervalAt(animation, root, currentTime(root), 0, false);
            if (current !== null && current.start <= currentTime(root) &&
                currentTime(root) < current.end)
                return;
        }
        runtime.begins.push(time);
        bumpTimeline();
        scheduleTicker();
    }
    function endElementAt(animation, offset) {
        requireAnimation(animation);
        var root = svgRootFor(animation);
        if (root === null)
            return;
        var time = currentTime(root) + (Number(offset) || 0);
        var info = intervalAt(animation, root, currentTime(root), 0, false);
        if (info === null || currentTime(root) < info.start || currentTime(root) >= info.end) {
            return;
        }
        runtimeOf(animation).ends.push(time);
        bumpTimeline();
        scheduleTicker();
    }
    function installMethods() {
        var proto = Element.prototype;
        Object.defineProperty(proto, 'pauseAnimations', {
            configurable: true, writable: true,
            value: function () {
                if (!isElement(this) || this.localName !== 'svg')
                    return;
                var state = stateOf(this);
                if (!state.paused) {
                    state.time = currentTime(this);
                    state.paused = true;
                }
            }
        });
        Object.defineProperty(proto, 'unpauseAnimations', {
            configurable: true, writable: true,
            value: function () {
                if (!isElement(this) || this.localName !== 'svg')
                    return;
                var state = stateOf(this);
                if (state.paused) {
                    state.paused = false;
                    state.baseTime = state.time;
                    state.baseReal = now();
                    state.lastCheck = state.time;
                    scheduleTicker();
                }
            }
        });
        Object.defineProperty(proto, 'animationsPaused', {
            configurable: true, writable: true,
            value: function () {
                if (!isElement(this) || this.localName !== 'svg')
                    return false;
                return stateOf(this).paused;
            }
        });
        Object.defineProperty(proto, 'getCurrentTime', {
            configurable: true, writable: true,
            value: function () {
                if (!isElement(this) || this.localName !== 'svg')
                    return 0;
                return currentTime(this);
            }
        });
        Object.defineProperty(proto, 'setCurrentTime', {
            configurable: true, writable: true,
            value: function (seconds) {
                if (!isElement(this) || this.localName !== 'svg')
                    return;
                var state = stateOf(this);
                var oldTime = currentTime(this);
                var target = Number(seconds);
                if (!isFinite(target))
                    target = 0;
                state.time = target;
                if (!state.paused) {
                    state.baseTime = target;
                    state.baseReal = now();
                }
                seekEvents(this, oldTime, target);
                state.lastCheck = target;
            }
        });
        var animationNames = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
        function onAnimation(name, value) {
            Object.defineProperty(proto, name, {
                configurable: true, writable: true,
                value: function () {
                    if (!isElement(this) || animationNames.indexOf(this.localName) === -1)
                        return;
                    return value.apply(this, arguments);
                }
            });
        }
        onAnimation('beginElement', function () { beginElementAt(this, 0); });
        onAnimation('beginElementAt', function (offset) { beginElementAt(this, offset); });
        onAnimation('endElement', function () { endElementAt(this, 0); });
        onAnimation('endElementAt', function (offset) { endElementAt(this, offset); });
        onAnimation('getStartTime', function () {
            var root = svgRootFor(this);
            if (root === null)
                throw new DOMException('No current interval', 'InvalidStateError');
            var time = currentTime(root);
            var info = intervalAt(this, root, time, 0, true);
            if (info === null || !isFinite(info.start)) {
                throw new DOMException('No current interval', 'InvalidStateError');
            }
            if (isFinite(info.end) && time >= info.end) {
                var starts = beginTimes(this, root, time, 0);
                var nextStart = Infinity;
                for (var si = 0; si < starts.length; si++) {
                    if (starts[si] > time && starts[si] < nextStart)
                        nextStart = starts[si];
                }
                if (!isFinite(nextStart)) {
                    throw new DOMException('No current interval', 'InvalidStateError');
                }
                return nextStart;
            }
            return info.start;
        });
        onAnimation('getSimpleDuration', function () {
            var dur = parseDuration(this);
            if (!isFinite(dur)) {
                throw new DOMException('No simple duration', 'NotSupportedError');
            }
            return Math.fround(dur);
        });
        Object.defineProperty(proto, 'targetElement', {
            configurable: true, enumerable: true,
            get: function () {
                if (!isAnimationElement(this))
                    return null;
                return targetOf(this);
            }
        });
        onAnimation('getTargetElement', function () { return targetOf(this); });
        globalThis.__zipSmilMethods = {
            pauseAnimations: proto['pauseAnimations'],
            unpauseAnimations: proto['unpauseAnimations'],
            animationsPaused: proto['animationsPaused'],
            getCurrentTime: proto['getCurrentTime'],
            setCurrentTime: proto['setCurrentTime'],
            beginElement: proto['beginElement'],
            beginElementAt: proto['beginElementAt'],
            endElement: proto['endElement'],
            endElementAt: proto['endElementAt'],
            getStartTime: proto['getStartTime'],
            getSimpleDuration: proto['getSimpleDuration']
        };
        globalThis.__zipSmilTargetOf = targetOf;
    }
    function trackListeners() {
        if (typeof EventTarget !== 'function')
            return;
        var prototypes = [EventTarget.prototype];
        if (typeof Node === 'function' &&
            Object.prototype.hasOwnProperty.call(Node.prototype, 'addEventListener')) {
            prototypes.push(Node.prototype);
        }
        for (var p = 0; p < prototypes.length; p++) {
            var prototype = prototypes[p];
            var original = prototype.addEventListener;
            if (typeof original !== 'function' || original.__zipSmilListener === true)
                continue;
            var wrapped = (function (base) {
                return function (type) {
                    if (type === 'beginEvent' || type === 'repeatEvent' || type === 'endEvent') {
                        if (this && WATCHED && !WATCHED.has(stateKey(this))) {
                            WATCHED.add(stateKey(this));
                            scheduleTicker();
                        }
                    }
                    return base.apply(this, arguments);
                };
            })(original);
            wrapped.__zipSmilListener = true;
            prototype.addEventListener = wrapped;
            var originalDispatch = prototype.dispatchEvent;
            if (typeof originalDispatch === 'function' && originalDispatch.__zipSmilEventHook !== true) {
                var wrappedDispatch = (function (baseDispatch) {
                    return function (event) {
                        var type = event && event.type !== undefined ? String(event.type) : '';
                        if (type !== '') {
                            try {
                                recordEventTime(this, type);
                            }
                            catch (error) { }
                        }
                        return baseDispatch.apply(this, arguments);
                    };
                })(originalDispatch);
                wrappedDispatch.__zipSmilEventHook = true;
                prototype.dispatchEvent = wrappedDispatch;
            }
        }
    }
    function installAttributeHook() {
        var original = globalThis.__zipAttributeSet;
        if (typeof original !== 'function' || original.__zipSmilHook === true)
            return;
        var wrapped = function (element, name, value) {
            var result = original.apply(this, arguments);
            if (isElement(element)) {
                if (isAnimationElement(element) || element.localName === 'svg') {
                    bumpTimeline();
                    var root = svgRootFor(element);
                    if (root !== null) {
                        var state = ROOT_STATE.get(stateKey(root));
                        if (state !== undefined && state.paused) {
                            state.paused = state.paused;
                        }
                        scheduleTicker();
                    }
                }
            }
            return result;
        };
        wrapped.__zipSmilHook = true;
        globalThis.__zipAttributeSet = wrapped;
    }
    globalThis.__zipSvgAnimatedValue = function (element, name) {
        var value = null;
        try {
            value = smilValue(element, name);
        }
        catch (error) {
            value = null;
        }
        if (value !== null && value !== undefined)
            return value;
        return PREVIOUS.apply(this, arguments);
    };
    globalThis.__zipSvgInterpolatePathData = interpolatePathData;
    globalThis.__zipSmilTrackListeners = trackListeners;
    globalThis.__zipSmilScheduleTicker = scheduleTicker;
    globalThis.__zipSmilScheduleFor = function (target) {
        if (isAnimationElement(target))
            scheduleTicker();
    };
    globalThis.__zipSmilCacheKey = function (element) {
        var root = svgRootFor(element);
        if (root === null)
            return '';
        var animations = allAnimations(root);
        if (animations.length === 0)
            return '';
        return 'smil:' + String(currentTime(root));
    };
    installMethods();
    trackListeners();
    installAttributeHook();
})();
