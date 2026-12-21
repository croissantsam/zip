import { getter, setter, constant, field } from './event-helpers';
import { states, STATE, stateOf, retarget, noType } from './state';
import type { EventInitDict } from './types';

export function Event(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof Event)) {
    throw new TypeError("Failed to construct 'Event': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('Event');
  var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
  var created = {
    type: String(type),
    bubbles: Boolean(init.bubbles),
    cancelable: Boolean(init.cancelable),
    composed: Boolean(init.composed),
    canceled: false,
    stop: false,
    stopImmediate: false,
    passive: false,
    dispatching: false,
    initialized: true,
    target: null,
    currentTarget: null,
    phase: 0,
    path: [],
    errors: 0,
    detail: null,
    timeStamp: Date.now(),
  };
  states.set(this, created);
  Object.defineProperty(this, STATE, {
    value: created,
    writable: true,
    configurable: true,
  });
  // `isTrusted` is [LegacyUnforgeable]: every event carries its own accessor,
  // and all of them read through the same function.
  Object.defineProperty(this, 'isTrusted', {
    get: isTrustedGetter,
    enumerable: true,
    configurable: false,
  });
}

// An event the agent makes for a page is trusted; one a script constructs is
// not. `zip-js` marks the first kind when it builds the event.
export function isTrustedGetter(this: object) {
  var state = states.get(this)!;
  return state !== undefined && state.trusted === true;
}

getter(Event.prototype, 'type', field('type'));
export function targetGetter(this: object) {
  var state = stateOf(this);
  var target = state.target;
  var current = state.currentTarget;
  if (current === null || current === undefined || target === null || target === undefined) {
    return target;
  }
  return retarget(target, current);
}
getter(Event.prototype, 'target', targetGetter);
getter(Event.prototype, 'srcElement', targetGetter);
getter(Event.prototype, 'currentTarget', field('currentTarget'));
getter(Event.prototype, 'eventPhase', field('phase'));
getter(Event.prototype, 'bubbles', field('bubbles'));
getter(Event.prototype, 'cancelable', field('cancelable'));
getter(Event.prototype, 'composed', field('composed'));
getter(Event.prototype, 'defaultPrevented', field('canceled'));
getter(Event.prototype, 'timeStamp', field('timeStamp'));
getter(Event.prototype, 'isTrusted', isTrustedGetter);
getter(Event.prototype, 'returnValue', function (this: object) {
  return !stateOf(this).canceled;
});
getter(Event.prototype, 'cancelBubble', field('stop'));

Event.prototype.preventDefault = function (this: object) {
  var state = stateOf(this);
  if (state.cancelable && !state.passive) state.canceled = true;
};
Event.prototype.stopPropagation = function (this: object) {
  stateOf(this).stop = true;
};
Event.prototype.stopImmediatePropagation = function (this: object) {
  var state = stateOf(this);
  state.stop = true;
  state.stopImmediate = true;
};
Event.prototype.composedPath = function (this: object) {
  return stateOf(this).path.slice();
};
Event.prototype.initEvent = function (
  this: object,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
) {
  if (arguments.length < 1) throw noType('initEvent');
  var state = stateOf(this);
  if (state.dispatching) return;
  state.initialized = true;
  state.target = null;
  state.type = String(type);
  state.bubbles = Boolean(bubbles);
  state.cancelable = Boolean(cancelable);
  state.canceled = false;
  state.stop = false;
  state.stopImmediate = false;
};

setter(Event.prototype, 'returnValue', function (this: object, value: unknown) {
  var state = stateOf(this);
  if (value === false && state.cancelable && !state.passive) state.canceled = true;
});
setter(Event.prototype, 'cancelBubble', function (this: object, value: unknown) {
  if (value) stateOf(this).stop = true;
});

constant(Event, 'NONE', 0);
constant(Event, 'CAPTURING_PHASE', 1);
constant(Event, 'AT_TARGET', 2);
constant(Event, 'BUBBLING_PHASE', 3);
constant(Event.prototype, 'NONE', 0);
constant(Event.prototype, 'CAPTURING_PHASE', 1);
constant(Event.prototype, 'AT_TARGET', 2);
constant(Event.prototype, 'BUBBLING_PHASE', 3);
Object.defineProperty(Event.prototype, 'constructor', {
  value: Event,
  writable: true,
  configurable: true,
});
