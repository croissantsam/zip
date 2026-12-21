(function () {
  'use strict';

  interface SmilElement extends Element {
    __node?: number;
    onbegin?: unknown;
    onend?: unknown;
    onrepeat?: unknown;
  }
  interface AnimationHelpers {
    inlineMap(element: Element): Record<string, string>;
    formatNumber(value: number): string;
    splitList(text: string): string[];
    parseColorValue(text: string): { r: number; g: number; b: number; a: number } | null;
    parseEasing(text: string): (value: number) => number;
  }
  interface RootState {
    paused: boolean;
    time: number;
    baseTime: number;
    baseReal: number;
    lastCheck: number;
  }
  interface AnimationRuntime {
    begins: number[];
    ends: number[];
    states: Record<string, boolean | undefined>;
  }
  interface RepeatInfo {
    count: number;
    indefiniteCount: boolean;
    repeatDur: number;
  }
  interface IntervalInfo {
    start: number;
    end: number;
    dur: number;
    repeat: RepeatInfo;
    fill: string;
    nextStart?: number;
    future?: boolean;
  }
  interface TimelineReference {
    id: string;
    event: string;
    repeat: number | null;
    offset: number;
  }
  type TimelineMap = Map<string, number[]>;

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var H = globalThis.__zipAnimationHelpers as unknown as AnimationHelpers;
  if (!H) return;

  // A node wrapper may be collected between two script tasks, so the state
  // of an animation lives by the stable node number, not by the wrapper.
  function stateKey(value: unknown): string {
    if (value !== null && typeof value === 'object') {
      var id = (value as { __node?: unknown }).__node;
      if (typeof id === 'number') return 'n' + id;
    }
    return value as string;
  }
  var ROOT_STATE = new Map<string, RootState>();
  var RUNTIME = new Map<string, AnimationRuntime>();
  var NEXT_TICK = new Map<string, number>();
  var WATCHED = new Set<string>();
  var TICKER_SCHEDULED = false;
  var TIMELINE_CACHE = new Map<string, { time: number; version: number; map: TimelineMap }>();
  var TIMELINE_VERSION = 0;
  function bumpTimeline() { TIMELINE_VERSION++; }
  var PREVIOUS = globalThis.__zipSvgAnimatedValue as unknown as (...args: unknown[]) => unknown;

  function now() { return Date.now(); }

  function isElement(value: unknown): value is SmilElement {
    return value !== null && value !== undefined &&
      typeof value === 'object' && (value as { nodeType?: number }).nodeType === 1;
  }

  function svgRootFor(node: Node | null): Element | null {
    var current: Node | null = node;
    var found: SmilElement | null = null;
    while (current && current.nodeType === 1) {
      if ((current as SmilElement).namespaceURI === SVG_NS && (current as SmilElement).localName === 'svg') {
        found = current as SmilElement;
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

  function stateOf(root: Element): RootState {
    var key = stateKey(root);
    var state = ROOT_STATE.get(key);
    if (state === undefined) {
      state = {paused: false, time: 0, baseTime: 0, baseReal: now(), lastCheck: -0.000001};
      ROOT_STATE.set(key, state);
    }
    return state;
  }

  function currentTime(root: Element): number {
    var state = stateOf(root);
    if (state.paused) return state.time;
    return state.baseTime + (now() - state.baseReal) / 1000;
  }

  function runtimeOf(animation: SmilElement): AnimationRuntime {
    var key = stateKey(animation);
    var runtime = RUNTIME.get(key);
    if (runtime === undefined) {
      runtime = {begins: [], ends: [], states: Object.create(null) as Record<string, boolean | undefined>};
      RUNTIME.set(key, runtime);
    }
    return runtime;
  }

  function unescapeId(id: unknown): string {
    return String(id).replace(/\\(.)/g, '$1');
  }

  // ----- Time parsing -----------------------------------------------------

  function parseClock(text: string | null): number | null {
    if (text === null || text === undefined) return null;
    var source = String(text).trim();
    if (source === '') return null;
    if (source === 'indefinite') return Infinity;
    if (source.indexOf(':') !== -1) {
      var parts = source.split(':');
      if (parts.length === 3) {
        if (!/^[0-9]+$/.test(parts[0]!)) return null;
        if (!/^[0-9]{2}$/.test(parts[1]!)) return null;
        if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[2]!)) return null;
        var hours = Number(parts[0]);
        var minutes = Number(parts[1]);
        var seconds = Number(parts[2]);
        if (minutes > 59 || seconds >= 60) return null;
        return hours * 3600 + minutes * 60 + seconds;
      }
      if (parts.length === 2) {
        if (!/^[0-9]{2}$/.test(parts[0]!)) return null;
        if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[1]!)) return null;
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

  function parseBeginList(text: string | null): string[] {
    if (text === null || text === undefined) return ['0s'];
    var parts = String(text).split(/[;,]/);
    var list: string[] = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i]!.trim();
      if (part !== '') list.push(part);
    }
    return list.length === 0 ? ['0s'] : list;
  }

  function parseEndList(animation: SmilElement): string[] {
    var text = animation.getAttribute('end');
    if (text === null || text === undefined) return [];
    var parts = String(text).split(/[;,]/);
    var list: string[] = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i]!.trim();
      if (part !== '') list.push(part);
    }
    return list;
  }

  function parseDuration(animation: SmilElement): number {
    var text = animation.getAttribute('dur');
    if (text === null || text === undefined) return Infinity;
    var value = parseClock(text);
    if (value === null) return -1;
    if (value < 0) return 0;
    return value;
  }

  function parseRepeat(animation: SmilElement): RepeatInfo {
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

