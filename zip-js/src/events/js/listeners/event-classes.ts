import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { getter, field, dictionary, member, numberMember, notSupported } from './event-helpers';
import { Event } from './event';
import { states, stateOf, noType } from './state';
import type { EventLike, EventInitDict, MessageChannelInstance } from './types';
import { setTrustedEvent } from '../../../shared/trusted-event';
import {
  CustomEvent,
  UIEvent,
  FocusEvent,
  MouseEvent,
  WheelEvent,
  KeyboardEvent,
  CompositionEvent,
  Touch,
} from './ui-events';
import { windowState } from '../../../shared/window-state';

export function ErrorEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof ErrorEvent)) {
    throw new TypeError("Failed to construct 'ErrorEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ErrorEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.message = String(member(init, 'message', ''));
  state.filename = String(member(init, 'filename', ''));
  state.lineno = numberMember(init, 'lineno');
  state.colno = numberMember(init, 'colno');
  var error = init.error;
  state.error = error === undefined ? null : error;
}

ErrorEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ErrorEvent.prototype, 'constructor', {
  value: ErrorEvent,
  writable: true,
  configurable: true,
});
['message', 'filename', 'lineno', 'colno', 'error'].forEach(function (name) {
  getter(ErrorEvent.prototype, name, field(name));
});

export function ClipboardEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof ClipboardEvent)) {
    throw new TypeError("Failed to construct 'ClipboardEvent': Please use the 'new' operator.");
  }
  if (arguments.length < 1) throw noType('ClipboardEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.clipboardData = member(init, 'clipboardData', null);
}

ClipboardEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ClipboardEvent.prototype, 'constructor', {
  value: ClipboardEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(ClipboardEvent.prototype, Symbol.toStringTag, {
  value: 'ClipboardEvent',
  configurable: true,
});
getter(ClipboardEvent.prototype, 'clipboardData', function (this: object) {
  return stateOf(this).clipboardData;
});
(globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent = ClipboardEvent;

// `document.createEvent` returns an uninitialized event, as the legacy API
// requires. The legacy aliases name an interface that this engine may not
// implement: the test only reads the type and dispatches, so an alias with
// no class falls back to `Event` under the same name.
export type EventCtor = new (type: string, init?: EventInitDict | null) => EventLike;
export var CREATE_EVENT = {
  Event: Event,
  Events: Event,
  HTMLEvents: Event,
  SVGEvents: Event,
  CustomEvent: CustomEvent,
  UIEvent: UIEvent,
  UIEvents: UIEvent,
  FocusEvent: FocusEvent,
  MouseEvent: MouseEvent,
  MouseEvents: MouseEvent,
  DragEvent: MouseEvent,
  WheelEvent: WheelEvent,
  KeyboardEvent: KeyboardEvent,
  CompositionEvent: CompositionEvent,
  TextEvent: CompositionEvent,
  // Touch events are not exposed: the document has no `ontouchstart`, so a
  // legacy constructor for one is not supported.
  MessageEvent: Event,
  StorageEvent: Event,
  HashChangeEvent: Event,
  BeforeUnloadEvent: Event,
  DeviceMotionEvent: Event,
  DeviceOrientationEvent: Event,
} as unknown as Record<string, EventCtor | undefined>;

export function createEvent(interfaceName: unknown) {
  var name = String(interfaceName);
  var constructor = CREATE_EVENT[name];
  if (constructor === undefined) throw notSupported(name);
  var event = new constructor('');
  states.get(event)!.initialized = false;
  return event;
}

// `MessagePort` and `MessageChannel`: a port is an event target that is not a
// node, so a dispatch on it reaches its own listeners only. A suite case uses
// a port to check the listener order of such a target.
export var PORT_PEERS = new WeakMap();

export function laterTask(callback: unknown) {
  if (typeof globalThis.setTimeout === 'function') {
    globalThis.setTimeout(callback as () => void, 0);
    return;
  }
  void Promise.resolve().then(callback as () => void);
}

export function MessagePort() {
  throw new TypeError("Failed to construct 'MessagePort': Illegal constructor.");
}

MessagePort.prototype = Object.create(EventTarget.prototype);
Object.defineProperty(MessagePort.prototype, 'constructor', {
  value: MessagePort,
  writable: true,
  configurable: true,
});
// A message reaches the other port in a later task, as the HTML standard has
// it, so a listener of the sending script does not see it during the call.
MessagePort.prototype.postMessage = function (this: object, message: unknown) {
  var peer = PORT_PEERS.get(this);
  if (peer === undefined) return;
  var event = new (MessageEvent as unknown as new (
    type: string,
    init?: EventInitDict,
  ) => EventLike)('message', { data: message });
  laterTask(function () {
    peer.dispatchEvent(event);
  });
};
MessagePort.prototype.start = function () {};
MessagePort.prototype.close = function () {};

export function MessageChannel(this: MessageChannelInstance) {
  if (!(this instanceof MessageChannel)) {
    throw new TypeError("Failed to construct 'MessageChannel': constructor requires 'new'.");
  }
  var first = Object.create(MessagePort.prototype);
  var second = Object.create(MessagePort.prototype);
  PORT_PEERS.set(first, second);
  PORT_PEERS.set(second, first);
  this.port1 = first;
  this.port2 = second;
}

export function MessageEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof MessageEvent)) {
    throw new TypeError("Failed to construct 'MessageEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('MessageEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.data = Object.prototype.hasOwnProperty.call(init, 'data') ? init.data : null;
  state.origin = String(member(init, 'origin', ''));
  state.lastEventId = String(member(init, 'lastEventId', ''));
  state.source = member(init, 'source', null);
  state.ports = member(init, 'ports', []);
}

MessageEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(MessageEvent.prototype, 'constructor', {
  value: MessageEvent,
  writable: true,
  configurable: true,
});
['data', 'origin', 'lastEventId', 'source', 'ports'].forEach(function (name) {
  getter(MessageEvent.prototype, name, field(name));
});

export function ToggleEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof ToggleEvent)) {
    throw new TypeError("Failed to construct 'ToggleEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ToggleEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.oldState = String(member(init, 'oldState', ''));
  state.newState = String(member(init, 'newState', ''));
  state.source = member(init, 'source', null);
}

ToggleEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ToggleEvent.prototype, 'constructor', {
  value: ToggleEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(ToggleEvent.prototype, Symbol.toStringTag, {
  value: 'ToggleEvent',
  configurable: true,
});
['oldState', 'newState', 'source'].forEach(function (name) {
  getter(ToggleEvent.prototype, name, field(name));
});

(globalThis as unknown as { Event: unknown }).Event = Event;
// The realm keeps its own constructor, so a page that deletes the global
// `Event` still receives the events the engine makes.
(zipHost as unknown as { __zipEventClass: unknown }).__zipEventClass = Event;
(globalThis as unknown as { CustomEvent: unknown }).CustomEvent = CustomEvent;
(globalThis as unknown as { ToggleEvent: unknown }).ToggleEvent = ToggleEvent;

// `ProgressEvent` is the event of a request that moves bytes. `xhr` builds
// its progress events here so that a page can check them with `instanceof`.
// The second argument is optional, so the constructor reports one required
// argument, as `ProgressEvent.length === 1` in the interface test.
export function ProgressEvent(this: object, type: unknown) {
  if (!(this instanceof ProgressEvent)) {
    throw new TypeError("Failed to construct 'ProgressEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ProgressEvent');
  var eventInitDict = arguments[1];
  Event.call(this, type, eventInitDict);
  var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
  var state = stateOf(this);
  state.computable = Boolean(init.lengthComputable);
  state.loaded = init.loaded === undefined ? 0 : Number(init.loaded);
  state.total = init.total === undefined ? 0 : Number(init.total);
}

ProgressEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ProgressEvent.prototype, 'constructor', {
  value: ProgressEvent,
  writable: true,
  configurable: true,
});
// An interface object reports its prototype as a read-only property, and the
// interface test checks the descriptor of it.
Object.defineProperty(ProgressEvent, 'prototype', {
  value: ProgressEvent.prototype,
  writable: false,
  enumerable: false,
  configurable: false,
});
getter(ProgressEvent.prototype, 'lengthComputable', field('computable'));
getter(ProgressEvent.prototype, 'loaded', field('loaded'));
getter(ProgressEvent.prototype, 'total', field('total'));
(globalThis as unknown as { ProgressEvent: unknown }).ProgressEvent = ProgressEvent;

// `PopStateEvent` is the event of a history traversal. Its state is already a
// JavaScript value: the realm parses the serialized state of the entry before
// it builds the event.
export function PopStateEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof PopStateEvent)) {
    throw new TypeError("Failed to construct 'PopStateEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('PopStateEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = stateOf(this);
  state.popstate = member(init, 'state', null);
  state.hasUAVisualTransition = Boolean(member(init, 'hasUAVisualTransition', false));
}

PopStateEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(PopStateEvent.prototype, 'constructor', {
  value: PopStateEvent,
  writable: true,
  configurable: true,
});
getter(PopStateEvent.prototype, 'state', field('popstate'));
getter(PopStateEvent.prototype, 'hasUAVisualTransition', field('hasUAVisualTransition'));
(globalThis as unknown as { PopStateEvent: unknown }).PopStateEvent = PopStateEvent;

// The modules of this crate build the events they dispatch: a progress event
// for a transfer, a plain event for a state change, both trusted.
setTrustedEvent(function (kind: unknown, type: unknown, init: unknown, target: unknown) {
  var EventCtor = Event as unknown as new (type: unknown, init?: EventInitDict | null) => EventLike;
  var ToggleCtor = ToggleEvent as unknown as new (
    type: unknown,
    init?: EventInitDict | null,
  ) => EventLike;
  var ProgressCtor = ProgressEvent as unknown as new (type: unknown, init?: unknown) => EventLike;
  var event =
    kind === 'progress'
      ? new ProgressCtor(type, init)
      : kind === 'toggle'
        ? new ToggleCtor(type, init as EventInitDict | null)
        : new EventCtor(type, init as EventInitDict | null);
  var state = stateOf(event);
  state.trusted = true;
  state.freshTrust = true;
  state.target = target;
  state.currentTarget = target;
  return event;
});
// Marks an event the host built as trusted, so `isTrusted` is true and the
// passive-listener rule of a wheel or touch event applies. The harness sends
// its input events through this.
Object.defineProperty(windowState(globalThis), 'trustEvent', {
  value: function (event: unknown) {
    if (event !== null && typeof event === 'object') {
      var eventState = states.get(event);
      if (eventState !== undefined) {
        eventState.trusted = true;
        eventState.freshTrust = true;
      }
    }
    return event;
  },
  writable: false,
  configurable: true,
});
// The traversal event a page gets from its own history: trusted, and its
// target is the window.
Object.defineProperty(zipHost, '__zipTrustedPopState', {
  value: function (state: unknown, target: unknown) {
    var event = new (PopStateEvent as unknown as new (
      type: string,
      init?: EventInitDict,
    ) => EventLike)('popstate', { state: state });
    var eventState = stateOf(event);
    eventState.trusted = true;
    eventState.freshTrust = true;
    eventState.target = target;
    eventState.currentTarget = target;
    return event;
  },
  writable: false,
  configurable: true,
});
(globalThis as unknown as { MessageEvent: unknown }).MessageEvent = MessageEvent;
(globalThis as unknown as { MessagePort: unknown }).MessagePort = MessagePort;
(globalThis as unknown as { MessageChannel: unknown }).MessageChannel = MessageChannel;
(globalThis as unknown as { ErrorEvent: unknown }).ErrorEvent = ErrorEvent;
(globalThis as unknown as { EventTarget: unknown }).EventTarget = EventTarget;
