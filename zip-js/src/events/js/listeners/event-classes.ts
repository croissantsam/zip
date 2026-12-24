import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { getter, field, dictionary, member, numberMember, notSupported } from './event-helpers';
import { Event } from './event';
import { states, stateOf, noType, retarget } from './state';
import { isCapabilityRecord } from './input-device-capabilities';
import type { EventLike, EventInitDict, EventState, MessageChannelInstance } from './types';
import { setTrustedEvent } from '../../../shared/trusted-event';
import {
  CustomEvent,
  UIEvent,
  FocusEvent,
  MouseEvent,
  DragEvent,
  WheelEvent,
  KeyboardEvent,
  CompositionEvent,
  Touch,
  TouchEvent,
} from './ui-events';
import { windowState } from '../../../shared/window-state';
import { toSequence } from '../../../shared/sequence';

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
Object.defineProperty(ErrorEvent.prototype, Symbol.toStringTag, {
  value: 'ErrorEvent',
  configurable: true,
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

export function BeforeUnloadEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof BeforeUnloadEvent)) {
    throw new TypeError("Failed to construct 'BeforeUnloadEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('BeforeUnloadEvent');
  Event.call(this, type, dictionary(eventInitDict));
  states.get(this)!['returnValue'] = '';
}

BeforeUnloadEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(BeforeUnloadEvent.prototype, 'constructor', {
  value: BeforeUnloadEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(BeforeUnloadEvent.prototype, Symbol.toStringTag, {
  value: 'BeforeUnloadEvent',
  configurable: true,
});
Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', {
  get: function (this: object) {
    return stateOf(this)['returnValue'];
  },
  set: function (this: object, value: unknown) {
    stateOf(this)['returnValue'] = String(value);
  },
  enumerable: true,
  configurable: true,
});
(globalThis as unknown as { BeforeUnloadEvent: unknown }).BeforeUnloadEvent = BeforeUnloadEvent;

export function HashChangeEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof HashChangeEvent)) {
    throw new TypeError("Failed to construct 'HashChangeEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('HashChangeEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state['oldURL'] = String(member(init, 'oldURL', ''));
  state['newURL'] = String(member(init, 'newURL', ''));
}

HashChangeEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(HashChangeEvent.prototype, 'constructor', {
  value: HashChangeEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(HashChangeEvent.prototype, Symbol.toStringTag, {
  value: 'HashChangeEvent',
  configurable: true,
});
getter(HashChangeEvent.prototype, 'oldURL', field('oldURL'));
getter(HashChangeEvent.prototype, 'newURL', field('newURL'));
(globalThis as unknown as { HashChangeEvent: unknown }).HashChangeEvent = HashChangeEvent;

export function DeviceMotionEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof DeviceMotionEvent)) {
    throw new TypeError("Failed to construct 'DeviceMotionEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('DeviceMotionEvent');
  Event.call(this, type, dictionary(eventInitDict));
}

DeviceMotionEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(DeviceMotionEvent.prototype, 'constructor', {
  value: DeviceMotionEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(DeviceMotionEvent.prototype, Symbol.toStringTag, {
  value: 'DeviceMotionEvent',
  configurable: true,
});
(globalThis as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = DeviceMotionEvent;

export function DeviceOrientationEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof DeviceOrientationEvent)) {
    throw new TypeError(
      "Failed to construct 'DeviceOrientationEvent': constructor requires 'new'.",
    );
  }
  if (arguments.length < 1) throw noType('DeviceOrientationEvent');
  Event.call(this, type, dictionary(eventInitDict));
}

DeviceOrientationEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(DeviceOrientationEvent.prototype, 'constructor', {
  value: DeviceOrientationEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(DeviceOrientationEvent.prototype, Symbol.toStringTag, {
  value: 'DeviceOrientationEvent',
  configurable: true,
});
(globalThis as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent =
  DeviceOrientationEvent;

// A legacy `TextEvent` is a UI event that carries a data string. The
// `document.createEvent('TextEvent')` alias still asks for the interface.
export function TextEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof TextEvent)) {
    throw new TypeError("Failed to construct 'TextEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('TextEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  states.get(this)!.data = String(member(init, 'data', ''));
}

TextEvent.prototype = Object.create(UIEvent.prototype);
Object.defineProperty(TextEvent.prototype, 'constructor', {
  value: TextEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(TextEvent.prototype, Symbol.toStringTag, {
  value: 'TextEvent',
  configurable: true,
});
getter(TextEvent.prototype, 'data', field('data'));
(globalThis as unknown as { TextEvent: unknown }).TextEvent = TextEvent;

export function GamepadEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof GamepadEvent)) {
    throw new TypeError("Failed to construct 'GamepadEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('GamepadEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  states.get(this)!.gamepad = member(init, 'gamepad', null);
}

GamepadEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(GamepadEvent.prototype, 'constructor', {
  value: GamepadEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(GamepadEvent.prototype, Symbol.toStringTag, {
  value: 'GamepadEvent',
  configurable: true,
});
getter(GamepadEvent.prototype, 'gamepad', field('gamepad'));
(globalThis as unknown as { GamepadEvent: unknown }).GamepadEvent = GamepadEvent;

export function AnimationEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof AnimationEvent)) {
    throw new TypeError("Failed to construct 'AnimationEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('AnimationEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.animationName = String(member(init, 'animationName', ''));
  state.elapsedTime = init.elapsedTime === undefined ? 0 : Number(init.elapsedTime);
  state.pseudoElement = String(member(init, 'pseudoElement', ''));
}

AnimationEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(AnimationEvent.prototype, 'constructor', {
  value: AnimationEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(AnimationEvent.prototype, Symbol.toStringTag, {
  value: 'AnimationEvent',
  configurable: true,
});
getter(AnimationEvent.prototype, 'animationName', field('animationName'));
getter(AnimationEvent.prototype, 'elapsedTime', field('elapsedTime'));
getter(AnimationEvent.prototype, 'pseudoElement', field('pseudoElement'));
(globalThis as unknown as { AnimationEvent: unknown }).AnimationEvent = AnimationEvent;

export function TransitionEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof TransitionEvent)) {
    throw new TypeError("Failed to construct 'TransitionEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('TransitionEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.propertyName = String(member(init, 'propertyName', ''));
  state.elapsedTime = init.elapsedTime === undefined ? 0 : Number(init.elapsedTime);
  state.pseudoElement = String(member(init, 'pseudoElement', ''));
}

TransitionEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(TransitionEvent.prototype, 'constructor', {
  value: TransitionEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(TransitionEvent.prototype, Symbol.toStringTag, {
  value: 'TransitionEvent',
  configurable: true,
});
getter(TransitionEvent.prototype, 'propertyName', field('propertyName'));
getter(TransitionEvent.prototype, 'elapsedTime', field('elapsedTime'));
getter(TransitionEvent.prototype, 'pseudoElement', field('pseudoElement'));
(globalThis as unknown as { TransitionEvent: unknown }).TransitionEvent = TransitionEvent;

// `document.createEvent` returns an uninitialized event, as the legacy API
// requires. The lookup is ASCII case-insensitive over the table of the DOM
// standard; every name outside the table, including the plural of a listed
// name, throws `NotSupportedError`.
export type EventCtor = new (type: string, init?: EventInitDict | null) => EventLike;
var CREATE_EVENT = Object.assign(Object.create(null), {
  event: Event,
  events: Event,
  htmlevents: Event,
  svgevents: Event,
  customevent: CustomEvent,
  uievent: UIEvent,
  uievents: UIEvent,
  focusevent: FocusEvent,
  mouseevent: MouseEvent,
  mouseevents: MouseEvent,
  dragevent: DragEvent,
  keyboardevent: KeyboardEvent,
  compositionevent: CompositionEvent,
  textevent: TextEvent,
  messageevent: MessageEvent,
  storageevent: StorageEvent,
  hashchangeevent: HashChangeEvent,
  beforeunloadevent: BeforeUnloadEvent,
  devicemotionevent: DeviceMotionEvent,
  deviceorientationevent: DeviceOrientationEvent,
  touchevent: TouchEvent,
}) as unknown as Record<string, EventCtor | undefined>;

export function createEvent(interfaceName: unknown) {
  var name = String(interfaceName);
  var constructor = CREATE_EVENT[name.toLowerCase()];
  if (constructor === undefined) throw notSupported(name);
  var event = new constructor('');
  states.get(event)!.initialized = false;
  return event;
}

// `MessagePort` and `MessageChannel`: a port is an event target that is not a
// node, so a dispatch on it reaches its own listeners only. A suite case uses
// a port to check the listener order of such a target.
export var PORT_PEERS = new WeakMap();

var pendingLaterTasks = 0;
export function laterTask(callback: unknown) {
  if (typeof globalThis.setTimeout === 'function') {
    var delay = pendingLaterTasks;
    pendingLaterTasks += 1;
    globalThis.setTimeout(function () {
      if (pendingLaterTasks > 0) pendingLaterTasks -= 1;
      (callback as () => void)();
    }, delay);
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
// The handler attribute of one port, and whether the port is closed.
export var PORT_HANDLERS = new WeakMap<object, unknown>();
export var PORT_CLOSED = new WeakSet<object>();
(globalThis as unknown as { __zipMessagePortPeers?: unknown })['__zipMessagePortPeers'] =
  PORT_PEERS;
(zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'] = PORT_PEERS;
(zipHost as unknown as Record<string, unknown>)['__zipMessagePortHandlers'] = PORT_HANDLERS;

function portHandler(value: unknown): unknown {
  if (typeof value === 'function') return value;
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { handleEvent?: unknown }).handleEvent === 'function'
  ) {
    return value;
  }
  return null;
}

function callPortHandler(port: object, event: unknown): void {
  var handler = PORT_HANDLERS.get(port);
  if (typeof handler === 'function') {
    try {
      (handler as (this: unknown, event: unknown) => unknown).call(port, event);
    } catch (error) {
      var report = windowState(globalThis)['reportException'];
      if (typeof report === 'function')
        (report as (e: unknown, t?: unknown) => void)(error, globalThis);
    }
    return;
  }
  if (
    handler !== null &&
    handler !== undefined &&
    typeof (handler as { handleEvent?: unknown }).handleEvent === 'function'
  ) {
    try {
      (handler as { handleEvent: (event: unknown) => unknown }).handleEvent.call(handler, event);
    } catch (error) {
      var report2 = windowState(globalThis)['reportException'];
      if (typeof report2 === 'function')
        (report2 as (e: unknown, t?: unknown) => void)(error, globalThis);
    }
  }
}

function readTransfer(transfer: unknown): unknown[] {
  if (transfer === undefined || transfer === null) return [];
  if (typeof transfer !== 'object') throw new TypeError('The transfer list is not a sequence.');
  var options = transfer as { transfer?: unknown; length?: unknown; [index: number]: unknown };
  if (typeof options.length !== 'number' && options.transfer !== undefined) {
    transfer = options.transfer;
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') throw new TypeError('The transfer list is not a sequence.');
  }
  var list = transfer as { length?: unknown; [index: number]: unknown };
  var length = typeof list.length === 'number' ? list.length : NaN;
  if (!isFinite(length) || length < 0) throw new TypeError('The transfer list is not a sequence.');
  var items: unknown[] = [];
  for (var index = 0; index < length; index += 1) items.push(list[index]);
  return items;
}

export function collectPorts(source: object | null, transfer: unknown): unknown[] {
  var items = readTransfer(transfer);
  var ports: unknown[] = [];
  for (var index = 0; index < items.length; index += 1) {
    var item = items[index];
    if (item === null || item === undefined)
      throw new TypeError('The transfer list has a null entry.');
    if (item === source) {
      throw new DOMException('The port cannot be transferred to itself.', 'DataCloneError');
    }
    if (typeof item === 'object' && PORT_PEERS.has(item)) {
      if (PORT_CLOSED.has(item)) {
        throw new DOMException('The port is detached.', 'DataCloneError');
      }
      ports.push(item);
      continue;
    }
    if (ArrayBuffer.isView(item) || item instanceof ArrayBuffer) continue;
    throw new DOMException('The object cannot be transferred.', 'DataCloneError');
  }
  return ports;
}

// Collects and detaches the ports of a window message transfer list.
export function transferPorts(transfer: unknown): unknown[] {
  var items = readTransfer(transfer);
  var ports: unknown[] = [];
  for (var index = 0; index < items.length; index += 1) {
    var item = items[index];
    if (item === null || item === undefined)
      throw new TypeError('The transfer list has a null entry.');
    if (typeof item === 'object' && PORT_PEERS.has(item)) {
      if (PORT_CLOSED.has(item)) throw new DOMException('The port is detached.', 'DataCloneError');
      ports.push(clonePort(item));
      continue;
    }
    if (ArrayBuffer.isView(item) || item instanceof ArrayBuffer) continue;
    throw new DOMException('The object cannot be transferred.', 'DataCloneError');
  }
  return ports;
}

// A transferred port is a new wrapper with the same peer, and the old wrapper
// is detached.
function clonePort(port: unknown): unknown {
  var key = port as object;
  var peer = PORT_PEERS.get(key);
  if (peer === undefined) return port;
  var clone = Object.create(MessagePort.prototype);
  PORT_PEERS.set(clone, peer);
  PORT_PEERS.set(peer as object, clone);
  PORT_PEERS.delete(key);
  PORT_CLOSED.add(key);
  return clone;
}

function clonePortMessage(
  value: unknown,
  seen: Map<object, unknown>,
  transfers: unknown[],
  detach: unknown[],
): unknown {
  if (value === null || typeof value !== 'object') return value;
  var key = value as object;
  var existing = seen.get(key);
  if (existing !== undefined) return existing;
  if (value instanceof ArrayBuffer) {
    if (transfers.indexOf(value) >= 0) detach.push(value);
    var bufferCopy = value.slice(0);
    seen.set(key, bufferCopy);
    return bufferCopy;
  }
  if (ArrayBuffer.isView(value)) {
    var view = value as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
    var copied = clonePortMessage(view.buffer, seen, transfers, detach) as ArrayBuffer;
    var cloned: unknown;
    if (Object.prototype.toString.call(value) === '[object DataView]') {
      cloned = new DataView(copied, view.byteOffset, view.byteLength);
    } else {
      var Ctor = (
        value as unknown as { constructor: new (b: ArrayBuffer, o: number, l: number) => unknown }
      ).constructor;
      cloned = new Ctor(copied, view.byteOffset, (value as { length?: number }).length as number);
    }
    seen.set(key, cloned);
    return cloned;
  }
  if (Array.isArray(value)) {
    var copy: unknown[] = [];
    seen.set(key, copy);
    for (var index = 0; index < value.length; index += 1) {
      if (index in value) copy[index] = clonePortMessage(value[index], seen, transfers, detach);
    }
    return copy;
  }
  var proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  var plain: Record<string, unknown> = {};
  seen.set(key, plain);
  var keys = Object.keys(value as Record<string, unknown>);
  for (var keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
    var name = keys[keyIndex]!;
    plain[name] = clonePortMessage(
      (value as Record<string, unknown>)[name],
      seen,
      transfers,
      detach,
    );
  }
  return plain;
}

// A message reaches the other port in a later task, as the HTML standard has
// it, so a listener of the sending script does not see it during the call.
MessagePort.prototype.postMessage = function (this: object, message: unknown, transfer?: unknown) {
  var peer = PORT_PEERS.get(this);
  if (peer === undefined) {
    if (PORT_CLOSED.has(this)) throw new DOMException('The port is detached.', 'DataCloneError');
    return;
  }
  var ports: unknown[] = [];
  var transfers: unknown[] = [];
  var items = readTransfer(transfer);
  for (var index = 0; index < items.length; index += 1) {
    var item = items[index];
    if (item === null || item === undefined)
      throw new TypeError('The transfer list has a null entry.');
    if (item === this)
      throw new DOMException('The port cannot be transferred to itself.', 'DataCloneError');
    if (typeof item === 'object' && PORT_PEERS.has(item)) {
      if (PORT_CLOSED.has(item)) throw new DOMException('The port is detached.', 'DataCloneError');
      ports.push(clonePort(item));
      continue;
    }
    if (item instanceof ArrayBuffer) {
      transfers.push(item);
      continue;
    }
    if (ArrayBuffer.isView(item)) continue;
    throw new DOMException('The object cannot be transferred.', 'DataCloneError');
  }
  var detach: unknown[] = [];
  var cloned = clonePortMessage(message, new Map<object, unknown>(), transfers, detach);
  var event = new (MessageEvent as unknown as new (
    type: string,
    init?: EventInitDict,
  ) => EventLike)('message', { data: cloned, ports: ports });
  var detachBuffer = (zipHost as unknown as { __zipDetachBuffer?: (b: unknown) => void })
    .__zipDetachBuffer;
  if (typeof detachBuffer === 'function') {
    for (var detachIndex = 0; detachIndex < detach.length; detachIndex += 1) {
      detachBuffer(detach[detachIndex]);
    }
  }
  laterTask(function () {
    if (PORT_CLOSED.has(peer)) return;
    peer.dispatchEvent(event);
    callPortHandler(peer, event);
  });
};
MessagePort.prototype.start = function () {};
MessagePort.prototype.close = function (this: object) {
  PORT_CLOSED.add(this);
};
Object.defineProperty(MessagePort.prototype, 'onmessage', {
  get: function (this: object) {
    var handler = PORT_HANDLERS.get(this);
    return handler === undefined ? null : handler;
  },
  set: function (this: object, value: unknown) {
    var handler = portHandler(value);
    if (handler === null) PORT_HANDLERS.delete(this);
    else PORT_HANDLERS.set(this, handler);
  },
  configurable: true,
});
Object.defineProperty(MessagePort.prototype, 'onmessageerror', {
  get: function () {
    return null;
  },
  set: function () {},
  configurable: true,
});
Object.defineProperty(MessagePort.prototype, Symbol.toStringTag, {
  value: 'MessagePort',
  configurable: true,
});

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
  var ports = toSequence(member(init, 'ports', []), function (item: unknown) {
    return item;
  });
  state.ports = Object.freeze(ports);
}

MessageEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(MessageEvent.prototype, 'constructor', {
  value: MessageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(MessageEvent.prototype, Symbol.toStringTag, {
  value: 'MessageEvent',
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
  state.sourceRetargets = true;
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
['oldState', 'newState'].forEach(function (name) {
  getter(ToggleEvent.prototype, name, field(name));
});
// Each attribute has its own getter function object, so each interface gets
// its own wrapper around the shared source reader.
getter(ToggleEvent.prototype, 'source', function (this: object) {
  return sourceField.call(this);
});

// A command event names the command and its invoker. During dispatch its
// source retargets against the current target, as ToggleEvent.source does.
function sourceField(this: object) {
  var state = stateOf(this);
  if (
    state.sourceRetargets === true &&
    state.dispatching === true &&
    state.currentTarget !== null &&
    state.currentTarget !== undefined
  ) {
    return retarget(state.source, state.currentTarget);
  }
  return state.source;
}

export function CommandEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof CommandEvent)) {
    throw new TypeError("Failed to construct 'CommandEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('CommandEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  var command = init['command'];
  state.command = command === undefined ? '' : String(command);
  var source = init.source;
  if (source === undefined || source === null) {
    state.source = null;
  } else if (typeof source !== 'object' || (source as { nodeType?: unknown }).nodeType !== 1) {
    throw new TypeError("Failed to construct 'CommandEvent': source is not an Element");
  } else {
    state.source = source;
  }
  state.sourceRetargets = true;
}

CommandEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(CommandEvent.prototype, 'constructor', {
  value: CommandEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(CommandEvent.prototype, Symbol.toStringTag, {
  value: 'CommandEvent',
  configurable: true,
});
getter(CommandEvent.prototype, 'command', field('command'));
getter(CommandEvent.prototype, 'source', function (this: object) {
  return sourceField.call(this);
});
(globalThis as unknown as { CommandEvent: unknown }).CommandEvent = CommandEvent;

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
// `StorageEvent` is the event of a storage area change. Its constructor and
// its legacy `initStorageEvent` carry the key, the old and new values, the
// source URL and the storage area; the defaults are those of the HTML
// standard.
export function StorageEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof StorageEvent)) {
    throw new TypeError("Failed to construct 'StorageEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('StorageEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)! as unknown as Record<string, unknown>;
  var key = member(init, 'key', null);
  state['key'] = key === null ? null : String(key);
  var oldValue = member(init, 'oldValue', null);
  state['oldValue'] = oldValue === null ? null : String(oldValue);
  var newValue = member(init, 'newValue', null);
  state['newValue'] = newValue === null ? null : String(newValue);
  var url = init['url'];
  state['url'] = url === undefined ? '' : String(url);
  var area = member(init, 'storageArea', null);
  state['storageArea'] = area === null ? null : area;
}

StorageEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(StorageEvent.prototype, 'constructor', {
  value: StorageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(StorageEvent.prototype, Symbol.toStringTag, {
  value: 'StorageEvent',
  configurable: true,
});
Object.defineProperty(StorageEvent, 'length', { value: 1, configurable: true });
['key', 'oldValue', 'newValue', 'url', 'storageArea'].forEach(function (name) {
  getter(StorageEvent.prototype, name, field(name));
});
StorageEvent.prototype.initStorageEvent = function (
  this: object,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  key: unknown,
  oldValue: unknown,
  newValue: unknown,
  url: unknown,
  storageArea: unknown,
) {
  if (arguments.length < 1) throw noType('initStorageEvent');
  var state = stateOf(this) as unknown as Record<string, unknown>;
  if (state['dispatching']) return;
  var initEvent = (
    Event.prototype as unknown as {
      initEvent: (this: object, type: unknown, bubbles: unknown, cancelable: unknown) => void;
    }
  ).initEvent;
  initEvent.call(this, type, bubbles, cancelable);
  state['key'] = key === undefined || key === null ? null : String(key);
  state['oldValue'] = oldValue === undefined || oldValue === null ? null : String(oldValue);
  state['newValue'] = newValue === undefined || newValue === null ? null : String(newValue);
  state['url'] = url === undefined ? '' : String(url);
  state['storageArea'] = storageArea === undefined || storageArea === null ? null : storageArea;
};
Object.defineProperty(StorageEvent.prototype, 'initStorageEvent', {
  value: StorageEvent.prototype.initStorageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(StorageEvent.prototype.initStorageEvent, 'length', {
  value: 1,
  configurable: true,
});
(globalThis as unknown as { StorageEvent: unknown }).StorageEvent = StorageEvent;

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
  value: function (event: unknown, capabilities?: unknown) {
    if (event !== null && typeof event === 'object') {
      var eventState: EventState | undefined = states.get(event);
      if (eventState === undefined) {
        try {
          eventState = stateOf(event);
        } catch (error) {}
      }
      if (eventState !== undefined) {
        eventState.trusted = true;
        eventState.freshTrust = true;
        // A trusted input event carries the canonical record of its input
        // source. An explicit init object of the event keeps precedence.
        if (
          isCapabilityRecord(capabilities) &&
          (eventState.sourceCapabilities === undefined || eventState.sourceCapabilities === null)
        ) {
          eventState.sourceCapabilitiesToken = capabilities;
        }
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
