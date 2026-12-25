import { host as zipHost } from 'zip:host';
import { EventTarget } from './dispatch';
import { MessageEvent } from './event-classes-message';
import { windowState } from '../../../shared/window-state';
import type { EventLike, EventInitDict, MessageChannelInstance } from './types';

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
