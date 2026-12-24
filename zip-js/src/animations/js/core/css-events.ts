// CSS transitions and CSS animations: timing, events and mirrored values.
//
// The style code is pull based. This module keeps a small clock for each
// element that carries a transition or an animation, flushes when a style
// attribute changes or a computed style is read, and dispatches the trusted
// CSS transition and animation events.

import { host as zipHost } from 'zip:host';
import type { BasicElement, TransitionRecord } from './types';
import { CSS_START, now } from './state';
import { parseTime } from './timing';
import { DISCRETE_PROPERTIES } from './transitions';
import { windowState } from '../../../shared/window-state';

interface CssElement extends BasicElement {
  nodeType: number;
  localName?: string;
  isConnected?: boolean;
  dispatchEvent?: (event: unknown) => boolean;
  ownerDocument?: Document | null;
  getAttribute?: (name: string) => string | null;
}

interface TransitionSpec {
  property: string;
  duration: number;
  delay: number;
  easing: string;
  allowDiscrete: boolean;
}

interface AnimationSpec {
  name: string;
  duration: number;
  delay: number;
  easing: string;
  iterations: number;
  direction: string;
  fill: string;
  playState: string;
}

interface TransitionState extends TransitionRecord {
  element: CssElement;
  firedRun: boolean;
  firedStart: boolean;
  firedEnd: boolean;
  cancelled: boolean;
  removed: boolean;
  allowDiscrete: boolean;
}

interface AnimationState {
  element: CssElement;
  name: string;
  slot: number;
  duration: number;
  delay: number;
  easing: string;
  iterations: number;
  direction: string;
  start: number;
  started: boolean;
  nextIteration: number;
  finished: boolean;
  cancelled: boolean;
  removed: boolean;
  startKey: string;
}

interface ElementAnimations {
  records: AnimationState[];
}

var CSS_TRANSITIONS = new WeakMap<object, TransitionState[]>();
var CSS_ANIMATIONS = new WeakMap<object, ElementAnimations>();
var PREVIOUS = new WeakMap<object, Record<string, string>>();
var DIRTY = new Set<CssElement>();
var ACTIVE_TRANSITIONS = new Set<TransitionState>();
var ACTIVE_ANIMATIONS = new Set<AnimationState>();
var DIRTY_TIMER: ReturnType<typeof setTimeout> | null = null;
var WAKE_TIMER: ReturnType<typeof setTimeout> | null = null;
var WAKE_AT = Infinity;
var FLUSHING = false;

var TRANSITION_CANDIDATES = [
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'opacity',
  'color',
  'background-color',
  'transform',
  'left',
  'right',
  'top',
  'bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'margin-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  'border-radius',
  'border-color',
  'box-shadow',
  'font-size',
  'line-height',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dashoffset',
  'fill-opacity',
  'stroke-opacity',
  'visibility',
  'display',
];

var ANIMATION_DEFAULTS: Record<string, string> = {
  'animation-name': 'none',
  'animation-duration': '0s',
  'animation-delay': '0s',
  'animation-timing-function': 'ease',
  'animation-iteration-count': '1',
  'animation-direction': 'normal',
  'animation-fill-mode': 'none',
  'animation-play-state': 'running',
};

var TRANSITION_DEFAULTS: Record<string, string> = {
  'transition-property': 'all',
  'transition-duration': '0s',
  'transition-delay': '0s',
  'transition-timing-function': 'ease',
  'transition-behavior': 'normal',
};

function elementOf(value: unknown): CssElement | null {
  if (value === null || value === undefined || typeof value !== 'object') return null;
  var element = value as CssElement;
  return element.nodeType === 1 ? element : null;
}

function computedOf(element: CssElement): CSSStyleDeclaration | null {
  var get = (
    globalThis as unknown as { getComputedStyle?: (element: Element) => CSSStyleDeclaration }
  ).getComputedStyle;
  if (typeof get !== 'function') return null;
  try {
    return get.call(globalThis, element as unknown as Element) ?? null;
  } catch (error) {
    return null;
  }
}

function readBase(element: CssElement, name: string): string {
  var host = zipHost as unknown as { __zipSkipCssAnimationLookup?: unknown };
  var previous = host.__zipSkipCssAnimationLookup;
  host.__zipSkipCssAnimationLookup = true;
  try {
    var style = computedOf(element);
    if (style === null) return '';
    var value = '';
    if (typeof style.getPropertyValue === 'function') {
      value = String(style.getPropertyValue(name) || '');
    }
    if (value === '') {
      var camel = name.replace(/-([a-z])/g, function (_match: string, letter: string) {
        return letter.toUpperCase();
      });
      var raw = (style as unknown as Record<string, unknown>)[camel];
      if (typeof raw === 'string') value = raw;
    }
    return value.trim();
  } finally {
    host.__zipSkipCssAnimationLookup = previous;
  }
}

function splitCommas(text: string): string[] {
  var source = String(text || '');
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < source.length; i++) {
    var ch = source.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

function isTimeToken(token: string): boolean {
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i.test(token);
}

function isTimingToken(lower: string): boolean {
  return (
    lower === 'ease' ||
    lower === 'linear' ||
    lower === 'ease-in' ||
    lower === 'ease-out' ||
    lower === 'ease-in-out' ||
    lower.indexOf('cubic-bezier(') === 0 ||
    lower.indexOf('steps(') === 0
  );
}

function parseAnimationPart(part: string): AnimationSpec {
  var spec: AnimationSpec = {
    name: 'none',
    duration: 0,
    delay: 0,
    easing: 'ease',
    iterations: 1,
    direction: 'normal',
    fill: 'none',
    playState: 'running',
  };
  var tokens = part.split(/\s+/).filter(function (token) {
    return token !== '';
  });
  var times: number[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (isTimeToken(lower)) {
      times.push(parseTime(token));
    } else if (isTimingToken(lower)) {
      spec.easing = token;
    } else if (lower === 'infinite') {
      spec.iterations = Infinity;
    } else if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(lower)) {
      spec.iterations = Math.max(0, Number(lower));
    } else if (
      lower === 'normal' ||
      lower === 'reverse' ||
      lower === 'alternate' ||
      lower === 'alternate-reverse'
    ) {
      spec.direction = lower;
    } else if (
      lower === 'forwards' ||
      lower === 'backwards' ||
      lower === 'both' ||
      lower === 'none'
    ) {
      spec.fill = lower;
    } else if (lower === 'running' || lower === 'paused') {
      spec.playState = lower;
    } else {
      spec.name = token;
    }
  }
  spec.duration = times.length > 0 ? times[0]! : 0;
  spec.delay = times.length > 1 ? times[1]! : 0;
  return spec;
}

function readAnimationSpecs(element: CssElement): AnimationSpec[] {
  var shorthand = readBase(element, 'animation');
  var longNames = [
    'animation-name',
    'animation-duration',
    'animation-delay',
    'animation-timing-function',
    'animation-iteration-count',
    'animation-direction',
    'animation-fill-mode',
    'animation-play-state',
  ];
  var longValues: Record<string, string> = Object.create(null);
  for (var n = 0; n < longNames.length; n++) {
    var longName = longNames[n]!;
    var value = readBase(element, longName);
    if (value === '') continue;
    if (shorthand !== '' && shorthand !== 'none' && value === ANIMATION_DEFAULTS[longName]) {
      continue;
    }
    longValues[longName] = value;
  }
  var parts = shorthand !== '' && shorthand !== 'none' ? splitCommas(shorthand) : [];
  var specs: AnimationSpec[] = [];
  if (parts.length > 0) {
    for (var p = 0; p < parts.length; p++) specs.push(parseAnimationPart(parts[p]!));
  }
  var nameText = longValues['animation-name'];
  var longNamesList = nameText !== undefined ? splitCommas(nameText) : [];
  if (longNamesList.length > 0 && specs.length === 0) {
    for (var li = 0; li < longNamesList.length; li++) {
      specs.push({
        name: longNamesList[li]!,
        duration: 0,
        delay: 0,
        easing: 'ease',
        iterations: 1,
        direction: 'normal',
        fill: 'none',
        playState: 'running',
      });
    }
  }
  if (specs.length > 0) {
    var durationList = longValues['animation-duration'];
    var delayList = longValues['animation-delay'];
    var easingList = longValues['animation-timing-function'];
    var iterationList = longValues['animation-iteration-count'];
    var directionList = longValues['animation-direction'];
    var fillList = longValues['animation-fill-mode'];
    var playList = longValues['animation-play-state'];
    var counts = [
      durationList !== undefined ? splitCommas(durationList) : [],
      delayList !== undefined ? splitCommas(delayList) : [],
      easingList !== undefined ? splitCommas(easingList) : [],
      iterationList !== undefined ? splitCommas(iterationList) : [],
      directionList !== undefined ? splitCommas(directionList) : [],
      fillList !== undefined ? splitCommas(fillList) : [],
      playList !== undefined ? splitCommas(playList) : [],
    ];
    for (var si = 0; si < specs.length; si++) {
      var spec = specs[si]!;
      if (counts[0]!.length > 0) spec.duration = parseTime(counts[0]![si % counts[0]!.length]);
      if (counts[1]!.length > 0) spec.delay = parseTime(counts[1]![si % counts[1]!.length]);
      if (counts[2]!.length > 0) spec.easing = counts[2]![si % counts[2]!.length] || 'ease';
      if (counts[3]!.length > 0) {
        var rawIterations = counts[3]![si % counts[3]!.length]!.toLowerCase();
        spec.iterations =
          rawIterations === 'infinite' ? Infinity : Math.max(0, Number(rawIterations) || 0);
      }
      if (counts[4]!.length > 0) spec.direction = counts[4]![si % counts[4]!.length] || 'normal';
      if (counts[5]!.length > 0) spec.fill = counts[5]![si % counts[5]!.length] || 'none';
      if (counts[6]!.length > 0) spec.playState = counts[6]![si % counts[6]!.length] || 'running';
    }
  }
  var filtered: AnimationSpec[] = [];
  for (var f = 0; f < specs.length; f++) {
    if (specs[f]!.name === 'none' || specs[f]!.name === '') continue;
    filtered.push(specs[f]!);
  }
  return filtered;
}

function parseTransitionPart(part: string): TransitionSpec {
  var spec: TransitionSpec = {
    property: 'all',
    duration: 0,
    delay: 0,
    easing: 'ease',
    allowDiscrete: false,
  };
  var tokens = part.split(/\s+/).filter(function (token) {
    return token !== '';
  });
  var times: number[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (isTimeToken(lower)) {
      times.push(parseTime(token));
    } else if (isTimingToken(lower)) {
      spec.easing = token;
    } else if (lower === 'allow-discrete' || lower === 'normal') {
      if (lower === 'allow-discrete') spec.allowDiscrete = true;
    } else {
      spec.property = lower;
    }
  }
  spec.duration = times.length > 0 ? times[0]! : 0;
  spec.delay = times.length > 1 ? times[1]! : 0;
  return spec;
}

function readTransitionSpecs(element: CssElement): TransitionSpec[] {
  var shorthand = readBase(element, 'transition');
  var longNames = [
    'transition-property',
    'transition-duration',
    'transition-delay',
    'transition-timing-function',
    'transition-behavior',
  ];
  var longValues: Record<string, string> = Object.create(null);
  for (var n = 0; n < longNames.length; n++) {
    var longName = longNames[n]!;
    var value = readBase(element, longName);
    if (value === '') continue;
    if (shorthand !== '' && shorthand !== 'none' && value === TRANSITION_DEFAULTS[longName]) {
      continue;
    }
    longValues[longName] = value;
  }
  var parts = shorthand !== '' && shorthand !== 'none' ? splitCommas(shorthand) : [];
  var specs: TransitionSpec[] = [];
  if (parts.length > 0) {
    for (var p = 0; p < parts.length; p++) specs.push(parseTransitionPart(parts[p]!));
  }
  var propertyText = longValues['transition-property'];
  var propertyList = propertyText !== undefined ? splitCommas(propertyText) : [];
  if (propertyList.length > 0 && specs.length === 0) {
    for (var pi = 0; pi < propertyList.length; pi++) {
      specs.push({
        property: propertyList[pi]!.toLowerCase(),
        duration: 0,
        delay: 0,
        easing: 'ease',
        allowDiscrete: false,
      });
    }
  }
  if (specs.length > 0) {
    var durationList = longValues['transition-duration'];
    var delayList = longValues['transition-delay'];
    var easingList = longValues['transition-timing-function'];
    var behaviorList = longValues['transition-behavior'];
    var counts = [
      durationList !== undefined ? splitCommas(durationList) : [],
      delayList !== undefined ? splitCommas(delayList) : [],
      easingList !== undefined ? splitCommas(easingList) : [],
      behaviorList !== undefined ? splitCommas(behaviorList) : [],
    ];
    for (var si = 0; si < specs.length; si++) {
      var spec = specs[si]!;
      if (counts[0]!.length > 0) spec.duration = parseTime(counts[0]![si % counts[0]!.length]);
      if (counts[1]!.length > 0) spec.delay = parseTime(counts[1]![si % counts[1]!.length]);
      if (counts[2]!.length > 0) spec.easing = counts[2]![si % counts[2]!.length] || 'ease';
      if (counts[3]!.length > 0) {
        spec.allowDiscrete =
          (counts[3]![si % counts[3]!.length] || '').toLowerCase().indexOf('allow-discrete') !== -1;
      }
    }
  }
  var filtered: TransitionSpec[] = [];
  for (var f = 0; f < specs.length; f++) {
    var item = specs[f]!;
    if (item.property === 'none' || item.property === '') continue;
    filtered.push(item);
  }
  return filtered;
}

function transitionSpecFor(specs: TransitionSpec[], property: string): TransitionSpec | null {
  for (var i = specs.length - 1; i >= 0; i--) {
    var spec = specs[i]!;
    if (spec.property === property || spec.property === 'all') return spec;
  }
  return null;
}

function animationKey(name: string, duration: number, delay: number, easing: string): string {
  return name + '\u0001' + duration + '\u0001' + delay + '\u0001' + easing;
}

function setStartKey(element: CssElement, record: AnimationState, at: number): void {
  var starts = CSS_START.get(element);
  if (starts === undefined) {
    starts = Object.create(null) as Record<string, number>;
    CSS_START.set(element, starts);
  }
  record.startKey = animationKey(record.name, record.duration, record.delay, record.easing);
  starts[record.startKey] = at;
}

function clearStartKey(element: CssElement, record: AnimationState): void {
  if (record.startKey === '') return;
  var starts = CSS_START.get(element);
  if (starts !== undefined) delete starts[record.startKey];
}

function trustEvent(event: unknown): void {
  var trust = windowState(globalThis)['trustEvent'];
  if (typeof trust === 'function') {
    try {
      (trust as (event: unknown) => unknown)(event);
    } catch (error) {}
  }
}

function dispatch(event: unknown, element: CssElement): void {
  if (typeof element.dispatchEvent !== 'function') return;
  try {
    element.dispatchEvent(event);
  } catch (error) {}
}

interface EventScope {
  AnimationEvent?: new (type: string, init?: Record<string, unknown>) => unknown;
  TransitionEvent?: new (type: string, init?: Record<string, unknown>) => unknown;
  Event?: new (type: string, init?: Record<string, unknown>) => unknown;
}

function makeAnimationEvent(type: string, name: string, elapsedSeconds: number): unknown {
  var scope = globalThis as unknown as EventScope;
  var init = {
    bubbles: true,
    cancelable: false,
    composed: false,
    animationName: name,
    elapsedTime: elapsedSeconds,
    pseudoElement: '',
  };
  var event =
    typeof scope.AnimationEvent === 'function'
      ? new scope.AnimationEvent(type, init)
      : typeof scope.Event === 'function'
        ? new scope.Event(type, init)
        : null;
  if (event !== null) trustEvent(event);
  return event;
}

function makeTransitionEvent(type: string, property: string, elapsedSeconds: number): unknown {
  var scope = globalThis as unknown as EventScope;
  var init = {
    bubbles: true,
    cancelable: false,
    composed: false,
    propertyName: property,
    elapsedTime: elapsedSeconds,
    pseudoElement: '',
  };
  var event =
    typeof scope.TransitionEvent === 'function'
      ? new scope.TransitionEvent(type, init)
      : typeof scope.Event === 'function'
        ? new scope.Event(type, init)
        : null;
  if (event !== null) trustEvent(event);
  return event;
}

function fireAnimation(record: AnimationState, type: string, elapsedSeconds: number): void {
  dispatch(makeAnimationEvent(type, record.name, elapsedSeconds), record.element);
}

function fireTransition(
  element: CssElement,
  record: TransitionState,
  type: string,
  elapsedSeconds: number,
): void {
  dispatch(makeTransitionEvent(type, record.property, elapsedSeconds), element);
}

function removeTransition(element: CssElement, record: TransitionState): void {
  record.removed = true;
  ACTIVE_TRANSITIONS.delete(record);
  var list = CSS_TRANSITIONS.get(element);
  if (list !== undefined) {
    var index = list.indexOf(record);
    if (index !== -1) list.splice(index, 1);
  }
}

function cancelTransition(element: CssElement, record: TransitionState): void {
  if (record.cancelled || record.removed) return;
  record.cancelled = true;
  var seconds = Math.max(0, Date.now() - record.start) / 1000;
  removeTransition(element, record);
  fireTransition(element, record, 'transitioncancel', seconds);
}

function removeAnimation(record: AnimationState): void {
  record.removed = true;
  ACTIVE_ANIMATIONS.delete(record);
  clearStartKey(record.element, record);
  var holder = CSS_ANIMATIONS.get(record.element);
  if (holder !== undefined) {
    var index = holder.records.indexOf(record);
    if (index !== -1) holder.records.splice(index, 1);
  }
}

function finishAnimation(record: AnimationState): void {
  record.finished = true;
  ACTIVE_ANIMATIONS.delete(record);
  clearStartKey(record.element, record);
}

function cancelAnimation(record: AnimationState): void {
  if (record.cancelled || record.removed) return;
  record.cancelled = true;
  var elapsed = Math.max(0, Date.now() - record.start);
  removeAnimation(record);
  fireAnimation(record, 'animationcancel', elapsed / 1000);
}

function currentTransitionSpec(specs: TransitionSpec[], property: string): TransitionSpec | null {
  return transitionSpecFor(specs, property);
}

function initializePrevious(element: CssElement): Record<string, string> {
  var previous = PREVIOUS.get(element);
  if (previous !== undefined) return previous;
  previous = Object.create(null) as Record<string, string>;
  PREVIOUS.set(element, previous);
  for (var pref = 0; pref < TRANSITION_CANDIDATES.length; pref++) {
    var prefName = TRANSITION_CANDIDATES[pref]!;
    previous[prefName] = readBase(element, prefName);
  }
  return previous;
}

function updateElement(rawElement: CssElement): void {
  if (FLUSHING === false) return;
  var element = rawElement;
  var display = readBase(element, 'display');
  var hidden = display === 'none';
  var transitionSpecs = readTransitionSpecs(element);
  var animationSpecs = readAnimationSpecs(element);

  // Transitions: compare the new underlying values with the values of the
  // previous flush.
  var previous = initializePrevious(element);
  var candidates: string[] = [];
  var seen: Record<string, boolean> = Object.create(null);
  for (var s = 0; s < transitionSpecs.length; s++) {
    var specEntry = transitionSpecs[s]!;
    if (specEntry.property === 'all') {
      for (var c = 0; c < TRANSITION_CANDIDATES.length; c++) {
        var candidate = TRANSITION_CANDIDATES[c]!;
        if (seen[candidate] !== true) {
          seen[candidate] = true;
          candidates.push(candidate);
        }
      }
    } else if (seen[specEntry.property] !== true) {
      seen[specEntry.property] = true;
      candidates.push(specEntry.property);
    }
  }
  if (hidden) {
    var activeTransitions = ACTIVE_TRANSITIONS.values();
    var toCancel: TransitionState[] = [];
    var nextTransition = activeTransitions.next();
    while (nextTransition.done !== true) {
      if (nextTransition.value.element === element) toCancel.push(nextTransition.value);
      nextTransition = activeTransitions.next();
    }
    for (var tc = 0; tc < toCancel.length; tc++) cancelTransition(element, toCancel[tc]!);
  } else {
    for (var ci = 0; ci < candidates.length; ci++) {
      var property = candidates[ci]!;
      var current = readBase(element, property);
      var before = previous[property];
      previous[property] = current;
      if (before === undefined || before === '' || current === '' || before === current) continue;
      var spec = currentTransitionSpec(transitionSpecs, property);
      if (spec === null || spec.duration <= 0) continue;
      if (spec.property !== 'all' && spec.property !== property) continue;
      if (property === 'display' && spec.allowDiscrete !== true) continue;
      if (DISCRETE_PROPERTIES[property] === true && spec.allowDiscrete !== true) continue;
      // A new transition on a property cancels the one still running.
      var existing = CSS_TRANSITIONS.get(element);
      if (existing !== undefined) {
        for (var ei = existing.length - 1; ei >= 0; ei--) {
          if (existing[ei]!.property === property) cancelTransition(element, existing[ei]!);
        }
      }
      var start = now();
      var record: TransitionState = {
        property: property,
        element: element,
        from: before,
        to: current,
        start: start,
        duration: spec.duration,
        delay: spec.delay,
        easing: spec.easing,
        firedRun: false,
        firedStart: false,
        firedEnd: false,
        cancelled: false,
        removed: false,
        allowDiscrete: spec.allowDiscrete,
      };
      var list = CSS_TRANSITIONS.get(element);
      if (list === undefined) {
        list = [];
        CSS_TRANSITIONS.set(element, list);
      }
      list.push(record);
      ACTIVE_TRANSITIONS.add(record);
    }
  }
  // Cancel transitions whose property is no longer listed.
  var stillActive = CSS_TRANSITIONS.get(element);
  if (stillActive !== undefined) {
    var copy = stillActive.slice();
    for (var ai = 0; ai < copy.length; ai++) {
      var activeRecord = copy[ai]!;
      if (activeRecord.removed || activeRecord.cancelled) continue;
      if (hidden) {
        cancelTransition(element, activeRecord);
        continue;
      }
      var activeSpec = currentTransitionSpec(transitionSpecs, activeRecord.property);
      if (
        activeSpec === null ||
        (activeSpec.property !== 'all' && activeSpec.property !== activeRecord.property) ||
        activeSpec.duration !== activeRecord.duration ||
        activeSpec.delay !== activeRecord.delay ||
        activeSpec.easing !== activeRecord.easing
      ) {
        cancelTransition(element, activeRecord);
      }
    }
  }

  // Animations: keep the records that match the current animation list.
  var holder = CSS_ANIMATIONS.get(element);
  if (holder === undefined) {
    holder = { records: [] };
    CSS_ANIMATIONS.set(element, holder);
  }
  var used: AnimationState[] = [];
  if (!hidden) {
    for (var asi = 0; asi < animationSpecs.length; asi++) {
      var animation = animationSpecs[asi]!;
      if (animation.playState === 'paused') continue;
      var found: AnimationState | null = null;
      for (var ri = 0; ri < holder.records.length; ri++) {
        var existingRecord = holder.records[ri]!;
        if (
          existingRecord.removed ||
          existingRecord.cancelled ||
          existingRecord.slot !== asi ||
          existingRecord.name !== animation.name ||
          existingRecord.duration !== animation.duration ||
          existingRecord.easing !== animation.easing ||
          existingRecord.iterations !== animation.iterations ||
          existingRecord.direction !== animation.direction
        ) {
          continue;
        }
        found = existingRecord;
        break;
      }
      if (found === null) {
        var created: AnimationState = {
          element: element,
          name: animation.name,
          slot: asi,
          duration: animation.duration,
          delay: animation.delay,
          easing: animation.easing,
          iterations: animation.iterations,
          direction: animation.direction,
          start: now(),
          started: false,
          nextIteration: 1,
          finished: false,
          cancelled: false,
          removed: false,
          startKey: '',
        };
        holder.records.push(created);
        ACTIVE_ANIMATIONS.add(created);
        setStartKey(element, created, created.start);
        found = created;
      } else if (found.delay !== animation.delay) {
        clearStartKey(element, found);
        found.delay = animation.delay;
        setStartKey(element, found, found.start);
      }
      used.push(found);
    }
  }
  var oldRecords = holder.records.slice();
  for (var oi = 0; oi < oldRecords.length; oi++) {
    var old = oldRecords[oi]!;
    if (old.removed || old.cancelled) continue;
    if (used.indexOf(old) !== -1) continue;
    if (old.finished) {
      var finishedIndex = holder.records.indexOf(old);
      if (finishedIndex !== -1) holder.records.splice(finishedIndex, 1);
      clearStartKey(element, old);
      old.removed = true;
      continue;
    }
    cancelAnimation(old);
  }
}

function evaluateTransitions(at: number): void {
  var snapshot: TransitionState[] = [];
  ACTIVE_TRANSITIONS.forEach(function (record) {
    snapshot.push(record);
  });
  for (var i = 0; i < snapshot.length; i++) {
    var record = snapshot[i]!;
    if (record.cancelled || record.removed) continue;
    var element = record.element as CssElement;
    var elapsed = at - record.start;
    if (!record.firedRun) {
      record.firedRun = true;
      fireTransition(element, record, 'transitionrun', Math.max(0, elapsed) / 1000);
      if (record.cancelled || record.removed) continue;
    }
    if (!record.firedStart && elapsed >= record.delay) {
      record.firedStart = true;
      fireTransition(element, record, 'transitionstart', Math.max(0, record.delay) / 1000);
      if (record.cancelled || record.removed) continue;
    }
    var endTime = record.delay + record.duration;
    if (!record.firedEnd && elapsed >= endTime) {
      record.firedEnd = true;
      var seconds = Math.max(0, endTime) / 1000;
      removeTransition(element, record);
      fireTransition(element, record, 'transitionend', seconds);
    }
  }
}

function evaluateAnimations(at: number): void {
  var snapshot: AnimationState[] = [];
  ACTIVE_ANIMATIONS.forEach(function (record) {
    snapshot.push(record);
  });
  for (var i = 0; i < snapshot.length; i++) {
    var record = snapshot[i]!;
    if (record.cancelled || record.removed || record.finished) continue;
    var element = record.element;
    var elapsed = at - record.start;
    var activeTime = elapsed - record.delay;
    if (!record.started) {
      if (activeTime < 0) continue;
      record.started = true;
      fireAnimation(record, 'animationstart', 0);
      if (record.cancelled || record.removed) continue;
      elapsed = at - record.start;
      activeTime = elapsed - record.delay;
    }
    var total = record.duration * record.iterations;
    while (
      record.iterations !== Infinity &&
      record.nextIteration < record.iterations &&
      record.duration > 0 &&
      activeTime >= record.nextIteration * record.duration
    ) {
      var iterationIndex = record.nextIteration;
      record.nextIteration += 1;
      fireAnimation(record, 'animationiteration', (iterationIndex * record.duration) / 1000);
      if (record.cancelled || record.removed) break;
    }
    if (record.cancelled || record.removed) continue;
    if (record.iterations !== Infinity && activeTime >= total) {
      finishAnimation(record);
      fireAnimation(record, 'animationend', Math.max(0, total) / 1000);
    }
  }
}

function scheduleWake(): void {
  var earliest = Infinity;
  ACTIVE_TRANSITIONS.forEach(function (record) {
    if (record.cancelled || record.removed) return;
    var end = record.start + record.delay + record.duration;
    if (!record.firedRun) {
      if (record.start < earliest) earliest = record.start;
    }
    if (!record.firedStart) {
      var startAt = record.start + record.delay;
      if (startAt < earliest) earliest = startAt;
    }
    if (!record.firedEnd && end < earliest) earliest = end;
  });
  ACTIVE_ANIMATIONS.forEach(function (record) {
    if (record.cancelled || record.removed || record.finished) return;
    if (!record.started) {
      var startAt = record.start + record.delay;
      if (startAt < earliest) earliest = startAt;
      return;
    }
    if (record.iterations === Infinity) return;
    var nextAt: number;
    if (record.nextIteration < record.iterations) {
      nextAt = record.start + record.delay + record.nextIteration * record.duration;
    } else {
      nextAt = record.start + record.delay + record.duration * record.iterations;
    }
    if (nextAt < earliest) earliest = nextAt;
  });
  if (earliest === Infinity) return;
  if (WAKE_TIMER !== null && WAKE_AT <= earliest) return;
  if (WAKE_TIMER !== null) clearTimeout(WAKE_TIMER);
  WAKE_AT = earliest;
  var delay = Math.max(0, earliest - Date.now());
  WAKE_TIMER = setTimeout(function () {
    WAKE_TIMER = null;
    WAKE_AT = Infinity;
    flush();
  }, delay);
}

function flush(extra?: CssElement): void {
  if (FLUSHING) return;
  FLUSHING = true;
  try {
    var at = now();
    if (DIRTY.size > 0) {
      var dirtyList: CssElement[] = [];
      DIRTY.forEach(function (element) {
        dirtyList.push(element);
      });
      DIRTY.clear();
      for (var i = 0; i < dirtyList.length; i++) updateElement(dirtyList[i]!);
    }
    if (extra !== undefined && extra !== null) updateElement(extra);
    evaluateTransitions(at);
    evaluateAnimations(at);
    scheduleWake();
  } finally {
    FLUSHING = false;
  }
}

function markDirty(value: unknown): void {
  var element = elementOf(value);
  if (element === null) return;
  DIRTY.add(element);
  if (DIRTY_TIMER !== null) return;
  DIRTY_TIMER = setTimeout(function () {
    DIRTY_TIMER = null;
    flush();
  }, 0);
}

interface AttributeBridge {
  apply: (this: unknown, args: unknown[]) => unknown;
  __zipCssEventsHook?: boolean;
}

function wrapAttributeHook(name: string): void {
  var host = zipHost as unknown as Record<string, unknown>;
  var original = host[name];
  if (typeof original !== 'function') return;
  if ((original as AttributeBridge).__zipCssEventsHook === true) return;
  var wrapped = function (this: unknown, ...args: unknown[]) {
    var result = (original as (...items: unknown[]) => unknown).apply(this, args);
    var attrName = args[1];
    if (typeof attrName === 'string') {
      var lower = attrName.toLowerCase();
      if (lower === 'style' || lower === 'class' || lower === 'id') {
        var target = elementOf(args[0]);
        if (
          target !== null &&
          (lower === 'style' ||
            PREVIOUS.has(target) ||
            CSS_ANIMATIONS.has(target) ||
            CSS_TRANSITIONS.has(target))
        ) {
          markDirty(target);
        }
      }
    }
    return result;
  };
  (wrapped as AttributeBridge).__zipCssEventsHook = true;
  host[name] = wrapped;
}

function looksAnimated(element: CssElement): boolean {
  if (PREVIOUS.has(element)) return true;
  if (CSS_ANIMATIONS.has(element)) return true;
  if (CSS_TRANSITIONS.has(element)) return true;
  try {
    var style = element.getAttribute ? element.getAttribute('style') : null;
    if (style !== null && /animation|transition/i.test(String(style))) return true;
    var document_ =
      element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
    if (document_ === null || document_ === undefined) return false;
    var hook = (zipHost as unknown as { __zipDocumentHasAnimations?: unknown })
      .__zipDocumentHasAnimations;
    if (typeof hook === 'function') return (hook as (doc: Document) => boolean)(document_) === true;
  } catch (error) {}
  return false;
}

export function installCssEvents(): void {
  wrapAttributeHook('__zipAttributeSet');
  wrapAttributeHook('__zipAttributeSetNS');
  wrapAttributeHook('__zipAttributeRemove');
  wrapAttributeHook('__zipStyleAttributeSet');
  (zipHost as unknown as { __zipBeforeComputedStyle: unknown }).__zipBeforeComputedStyle =
    function (element: unknown) {
      var record = elementOf(element);
      if (record === null) return;
      if (FLUSHING) {
        // A promise callback can run inside an event dispatch during a flush.
        // Keep its baseline before its style changes are detected later.
        if (PREVIOUS.get(record) === undefined) initializePrevious(record);
        return;
      }
      if (
        DIRTY.size > 0 ||
        PREVIOUS.get(record) === undefined ||
        CSS_ANIMATIONS.has(record) ||
        CSS_TRANSITIONS.has(record)
      ) {
        flush(record);
      }
    };
  (zipHost as unknown as { __zipElementHasAnimations: unknown }).__zipElementHasAnimations =
    function (element: object) {
      var value = element as unknown as CssElement;
      if (looksAnimated(value)) return true;
      if (CSS_ANIMATIONS.get(element) !== undefined) return true;
      if (CSS_TRANSITIONS.get(element) !== undefined) return true;
      return false;
    };
}
