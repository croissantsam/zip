(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  interface AnimationColor { r: number; g: number; b: number; a: number; }
  interface AnimationHelpers {
    inlineMap(element: unknown): Record<string, string>;
    formatNumber(value: number): string;
    splitList(text: string): string[];
    parseColorValue(text: string): AnimationColor | null;
    parseEasing(text: string): (value: number) => number;
  }
  var H = globalThis.__zipAnimationHelpers as unknown as AnimationHelpers;
  if (!H) return;

  // A node wrapper may be collected between two script tasks, so the state
  // of an animation lives by the stable node number, not by the wrapper.
  function stateKey(value) {
    if (value !== null && typeof value === 'object') {
      var id = value.__node;
      if (typeof id === 'number') return 'n' + id;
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
    if (found !== null) return found;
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
      state = {paused: false, time: 0, baseTime: 0, baseReal: now(), lastCheck: -0.000001};
      ROOT_STATE.set(key, state);
    }
    return state;
  }

  function currentTime(root) {
    var state = stateOf(root);
    if (state.paused) return state.time;
    return state.baseTime + (now() - state.baseReal) / 1000;
  }

  function runtimeOf(animation) {
    var key = stateKey(animation);
    var runtime = RUNTIME.get(key);
    if (runtime === undefined) {
      runtime = {begins: [], ends: [], states: Object.create(null)};
      RUNTIME.set(key, runtime);
    }
    return runtime;
  }

  function unescapeId(id) {
    return String(id).replace(/\\(.)/g, '$1');
  }

  // ----- Time parsing -----------------------------------------------------

  function parseClock(text) {
    if (text === null || text === undefined) return null;
    var source = String(text).trim();
    if (source === '') return null;
    if (source === 'indefinite') return Infinity;
    if (source.indexOf(':') !== -1) {
      var parts = source.split(':');
      if (parts.length === 3) {
        if (!/^[0-9]+$/.test(parts[0])) return null;
        if (!/^[0-9]{2}$/.test(parts[1])) return null;
        if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[2])) return null;
        var hours = Number(parts[0]);
        var minutes = Number(parts[1]);
        var seconds = Number(parts[2]);
        if (minutes > 59 || seconds >= 60) return null;
        return hours * 3600 + minutes * 60 + seconds;
      }
      if (parts.length === 2) {
        if (!/^[0-9]{2}$/.test(parts[0])) return null;
        if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[1])) return null;
        var mins = Number(parts[0]);
        var secs = Number(parts[1]);
        if (mins > 59 || secs >= 60) return null;
        return mins * 60 + secs;
      }
      return null;
    }
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(h|min|s|ms)?$/.exec(source);
    if (match === null) return null;
    var value = Number(match[1]);
    if (!isFinite(value)) return null;
    var unit = match[2] || 's';
    if (unit === 'ms') return value / 1000;
    if (unit === 'min') return value * 60;
    if (unit === 'h') return value * 3600;
    return value;
  }

  function parseBeginList(text) {
    if (text === null || text === undefined) return ['0s'];
    var parts = String(text).split(/[;,]/);
    var list = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part !== '') list.push(part);
    }
    return list.length === 0 ? ['0s'] : list;
  }

  function parseEndList(animation) {
    var text = animation.getAttribute('end');
    if (text === null || text === undefined) return [];
    var parts = String(text).split(/[;,]/);
    var list = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part !== '') list.push(part);
    }
    return list;
  }

  function parseDuration(animation) {
    var text = animation.getAttribute('dur');
    if (text === null || text === undefined) return Infinity;
    var value = parseClock(text);
    if (value === null) return -1;
    if (value < 0) return 0;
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
      } else {
        var number = Number(trimmed);
        if (isFinite(number) && number > 0) count = number;
        else if (number === 0) count = 0;
      }
    }
    var repeatDur = Infinity;
    var durText = animation.getAttribute('repeatDur');
    if (durText !== null && durText !== undefined) {
      var parsed = parseClock(durText);
      if (parsed !== null) repeatDur = parsed;
    }
    if (repeatDur < Infinity && (countText === null || countText === undefined)) {
      count = Infinity;
      indefiniteCount = true;
    }
    return {count: count, indefiniteCount: indefiniteCount, repeatDur: repeatDur};
  }

