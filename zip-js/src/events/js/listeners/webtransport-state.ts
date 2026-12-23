// Stream, datagram and session helpers for WebTransport.

import { host as zipHost } from 'zip:host';
import { dispatchEvent } from './dispatch';
import { Event } from './event';
import type { EventLike } from './types';
import type {
  CloseInfo,
  KeyingRequest,
  ListenerController,
  OpenedStream,
  StreamClasses,
  StreamEntry,
  TransportState,
} from './webtransport-types';

export const STATES = new Map<number, TransportState>();

export function hostFunction(name: string): unknown {
  return (zipHost as unknown as Record<string, unknown>)[name];
}

export function latin1ToBytes(text: string): Uint8Array {
  var length = text.length;
  var bytes = new Uint8Array(length);
  for (var index = 0; index < length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

export function bytesToLatin1(bytes: Uint8Array): string {
  var chunks: string[] = [];
  var step = 8192;
  for (var start = 0; start < bytes.length; start += step) {
    var piece = bytes.subarray(start, Math.min(bytes.length, start + step));
    chunks.push(String.fromCharCode.apply(null, piece as unknown as number[]));
  }
  return chunks.join('');
}

export function toBytes(chunk: unknown): Uint8Array {
  if (chunk instanceof Uint8Array) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (chunk instanceof ArrayBuffer) {
    return new Uint8Array(chunk);
  }
  if (ArrayBuffer.isView(chunk)) {
    var view = chunk as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  throw new TypeError('The chunk must be a BufferSource');
}

export function domSyntaxError(message: string): unknown {
  return new DOMException(message, 'SyntaxError');
}

export function headerError(message: string): unknown {
  return new TypeError(message);
}

export function parseHeaderList(init: unknown): [string, string][] {
  var pairs: [string, string][] = [];
  if (init === undefined) return pairs;
  if (init === null) throw headerError('HeadersInit must not be null');
  var g = globalThis as unknown as Record<string, unknown>;
  var HeadersCtor = g['Headers'] as (new () => unknown) | undefined;
  if (typeof HeadersCtor === 'function' && init instanceof HeadersCtor) {
    var entries = (init as { entries: () => Iterator<[string, string]> }).entries();
    for (;;) {
      var next = entries.next();
      if (next.done) break;
      pairs.push([String(next.value[0]), String(next.value[1])]);
    }
  } else if (
    typeof init === 'object' &&
    typeof (init as Record<symbol, unknown>)[Symbol.iterator] === 'function'
  ) {
    var iterator = (init as Iterable<unknown>)[Symbol.iterator]();
    for (;;) {
      var step = iterator.next();
      if (step.done) break;
      var record = step.value;
      var items: unknown[];
      if (Array.isArray(record)) {
        items = record;
      } else if (
        record !== null &&
        typeof record === 'object' &&
        typeof (record as Record<symbol, unknown>)[Symbol.iterator] === 'function'
      ) {
        items = Array.from(record as Iterable<unknown>);
      } else {
        throw headerError('Each header pair must be a sequence');
      }
      if (items.length !== 2) throw headerError('Each header pair must have two items');
      pairs.push([String(items[0]), String(items[1])]);
    }
  } else if (typeof init === 'object') {
    var keys = Object.keys(init as Record<string, unknown>);
    for (var index = 0; index < keys.length; index += 1) {
      pairs.push([keys[index]!, String((init as Record<string, unknown>)[keys[index]!])]);
    }
  } else {
    throw headerError('HeadersInit is not an object');
  }
  var result: [string, string][] = [];
  var token = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  for (var position = 0; position < pairs.length; position += 1) {
    var name = pairs[position]![0].trim().toLowerCase();
    var value = pairs[position]![1].trim();
    if (
      !token.test(name) ||
      value.indexOf('\r') !== -1 ||
      value.indexOf('\n') !== -1 ||
      value.indexOf('\0') !== -1
    ) {
      throw headerError('Invalid header name or value');
    }
    if (name === 'wt-available-protocols') {
      throw headerError("'wt-available-protocols' cannot be set in the headers option");
    }
    if (
      name === 'cookie' ||
      name === 'host' ||
      name === 'referer' ||
      name.startsWith('sec-') ||
      name === 'connection' ||
      name === 'keep-alive' ||
      name === 'proxy-connection' ||
      name === 'transfer-encoding' ||
      name === 'upgrade' ||
      name === 'te' ||
      name === 'trailer' ||
      name === 'expect' ||
      name === 'date'
    ) {
      continue;
    }
    result.push([name, value]);
  }
  return result;
}

export function headersToText(pairs: [string, string][]): string {
  var lines: string[] = [];
  for (var index = 0; index < pairs.length; index += 1) {
    lines.push(pairs[index]![0] + '\t' + pairs[index]![1]);
  }
  return lines.join('\n');
}

export function responseHeadersFromText(text: string): unknown {
  var list: [string, string][] = [];
  var lines = text.split('\n');
  for (var index = 0; index < lines.length; index += 1) {
    var line = lines[index]!;
    var cut = line.indexOf('\u0000');
    if (cut <= 0) continue;
    var name = line.slice(0, cut).toLowerCase();
    var value = line.slice(cut + 1);
    if (name === 'wt-protocol' || name === 'set-cookie' || name.startsWith(':')) continue;
    list.push([name, value]);
  }
  var make = hostFunction('__zipMakeHeaders') as
    | ((this: unknown, pairs: [string, string][], guard: string) => unknown)
    | undefined;
  if (typeof make === 'function') {
    return make.call(zipHost, list, 'immutable');
  }
  var HeadersCtor = (globalThis as unknown as { Headers?: new (init: unknown) => unknown }).Headers;
  if (typeof HeadersCtor === 'function') {
    return new HeadersCtor(list);
  }
  return null;
}

export function parseStreamCount(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  var number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 65535) {
    throw new TypeError(
      "Failed to construct 'WebTransport': '" + label + "' must be an unsigned short",
    );
  }
  return number;
}

/// Data hidden on an object, read through a WebIDL member of its prototype.
export function requireRecord<T>(target: unknown, key: string): T {
  if (target === null || target === undefined) {
    throw new TypeError('Illegal invocation');
  }
  var record = (target as Record<string, unknown>)[key];
  if (record === undefined || record === null) {
    throw new TypeError('Illegal invocation');
  }
  return record as T;
}

/// Returns the state of a `WebTransport`, or `undefined` for another receiver.
export function maybeState(target: unknown): TransportState | undefined {
  if (target === null || target === undefined) return undefined;
  return (target as { __zipWebTransport?: TransportState }).__zipWebTransport;
}

export function stateOf(target: unknown): TransportState {
  var state = maybeState(target);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

/// Defines one WebIDL operation on an interface prototype.
export function defineOperation(
  target: object,
  name: string,
  fn: (...args: never[]) => unknown,
  length: number,
): void {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
  Object.defineProperty(target, name, {
    value: fn,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/// Defines one WebIDL attribute on an interface prototype.
export function defineAccessor(
  target: object,
  name: string,
  getter: (this: unknown) => unknown,
  setter?: (this: unknown, value: unknown) => void,
): void {
  Object.defineProperty(getter, 'name', { value: 'get ' + name, configurable: true });
  Object.defineProperty(getter, 'length', { value: 0, configurable: true });
  var descriptor: PropertyDescriptor = {
    get: getter,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) {
    Object.defineProperty(setter, 'name', { value: 'set ' + name, configurable: true });
    Object.defineProperty(setter, 'length', { value: 1, configurable: true });
    descriptor.set = setter;
  }
  Object.defineProperty(target, name, descriptor);
}

function rejectedInvocation(): Promise<never> {
  return Promise.reject(new TypeError('Illegal invocation'));
}

export function defineClass(
  name: string,
  parent: { prototype?: object } | undefined,
): { prototype: object } {
  function Ctor(this: unknown) {
    throw new TypeError('Illegal constructor');
  }
  var proto = Object.create(
    parent === undefined || parent.prototype === undefined ? Object.prototype : parent.prototype,
  );
  Object.defineProperty(Ctor, 'prototype', { value: proto, writable: false, configurable: false });
  Object.defineProperty(Ctor, 'name', { value: name, configurable: true });
  if (parent !== undefined) {
    Object.setPrototypeOf(Ctor, parent);
  }
  Object.defineProperty(Ctor.prototype, 'constructor', {
    value: Ctor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(Ctor.prototype, Symbol.toStringTag, {
    value: name,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, name, {
    value: Ctor,
    writable: true,
    configurable: true,
  });
  return Ctor as unknown as { prototype: object };
}

interface StreamRecord {
  entry: StreamEntry;
  state: TransportState;
}

interface DatagramWriterRecord {
  state: TransportState;
  sendOrder: number;
  sendGroup: unknown;
}

interface DatagramsRecord {
  state: TransportState;
  readable: unknown;
}

interface WriterRecord {
  state: TransportState;
  entry: StreamEntry;
}

function defineSendStreamPrototype(classes: StreamClasses): void {
  var proto = classes.send.prototype;
  defineAccessor(
    proto,
    'sendOrder',
    function (this: unknown) {
      return requireRecord<StreamRecord>(this, '__zipStream').entry.sendOrder;
    },
    function (this: unknown, value: unknown) {
      requireRecord<StreamRecord>(this, '__zipStream').entry.sendOrder = sendOrderValue(value);
    },
  );
  defineAccessor(
    proto,
    'sendGroup',
    function (this: unknown) {
      return requireRecord<StreamRecord>(this, '__zipStream').entry.sendGroup;
    },
    function (this: unknown, value: unknown) {
      var record = requireRecord<StreamRecord>(this, '__zipStream');
      assignSendGroup(
        record.entry,
        validateSendGroup(record.state, value, 'InvalidStateError'),
      );
    },
  );
  defineOperation(
    proto,
    'getStats',
    function (this: unknown) {
      var record: StreamRecord;
      try {
        record = requireRecord<StreamRecord>(this, '__zipStream');
      } catch (_) {
        return rejectedInvocation();
      }
      var written = record.entry.bytesWritten;
      return Promise.resolve({
        bytesWritten: written,
        bytesSent: written,
        bytesAcknowledged: written,
      });
    },
    0,
  );
  defineOperation(
    proto,
    'getWriter',
    function (this: unknown) {
      var record = requireRecord<StreamRecord>(this, '__zipStream');
      var ctor = (
        globalThis as unknown as {
          WritableStream: { prototype: { getWriter: (this: unknown) => unknown } };
        }
      ).WritableStream;
      var writer = ctor.prototype.getWriter.call(this) as object;
      Object.setPrototypeOf(writer, classes.writer.prototype);
      Object.defineProperty(writer, '__zipWriter', {
        value: { state: record.state, entry: record.entry, stream: this },
        configurable: true,
      });
      return writer;
    },
    0,
  );
}

function defineWriterPrototype(classes: StreamClasses): void {
  var proto = classes.writer.prototype;
  defineOperation(
    proto,
    'atomicWrite',
    function (this: unknown, chunk?: unknown) {
      var record: WriterRecord;
      try {
        record = requireRecord<WriterRecord>(this, '__zipWriter');
      } catch (_) {
        return rejectedInvocation();
      }
      void record;
      var write = (this as { write?: (value: unknown) => unknown }).write;
      if (typeof write !== 'function') return Promise.resolve(undefined);
      if (arguments.length === 0) return Promise.resolve(undefined);
      return Promise.resolve(write.call(this, chunk)).then(function () {
        return undefined;
      });
    },
    0,
  );
  defineOperation(
    proto,
    'commit',
    function (this: unknown) {
      requireRecord<WriterRecord>(this, '__zipWriter');
      return undefined;
    },
    0,
  );
}

function defineReceiveStreamPrototype(classes: StreamClasses): void {
  defineOperation(
    classes.receive.prototype,
    'getStats',
    function (this: unknown) {
      var record: StreamRecord;
      try {
        record = requireRecord<StreamRecord>(this, '__zipStream');
      } catch (_) {
        return rejectedInvocation();
      }
      return Promise.resolve({
        bytesReceived: record.entry.bytesReceived,
        bytesRead: record.entry.bytesRead,
      });
    },
    0,
  );
}

function defineGroupPrototype(classes: StreamClasses): void {
  defineOperation(
    classes.group.prototype,
    'getStats',
    function (this: unknown) {
      var group = this as { __zipStreams?: StreamEntry[] };
      if (group === null || group === undefined || !Array.isArray(group.__zipStreams)) {
        return rejectedInvocation();
      }
      var written = 0;
      for (var index = 0; index < group.__zipStreams.length; index += 1) {
        written += group.__zipStreams[index]!.bytesWritten;
      }
      return Promise.resolve({
        bytesWritten: written,
        bytesSent: written,
        bytesAcknowledged: written,
      });
    },
    0,
  );
}

function defineDatagramWriterPrototype(classes: StreamClasses): void {
  var proto = classes.datagramWriter.prototype;
  defineAccessor(
    proto,
    'sendOrder',
    function (this: unknown) {
      return requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendOrder;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendOrder =
        sendOrderValue(value);
    },
  );
  defineAccessor(
    proto,
    'sendGroup',
    function (this: unknown) {
      return requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendGroup;
    },
    function (this: unknown, value: unknown) {
      var record = requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter');
      record.sendGroup = validateSendGroup(record.state, value, 'InvalidStateError');
    },
  );
}

function defineDatagramDuplexPrototype(classes: StreamClasses): void {
  var proto = classes.datagrams.prototype;
  defineAccessor(proto, 'readable', function (this: unknown) {
    return requireRecord<DatagramsRecord>(this, '__zipDatagrams').readable;
  });
  defineAccessor(proto, 'maxDatagramSize', function (this: unknown) {
    return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.maxDatagramSize >>> 0;
  });
  defineAccessor(
    proto,
    'incomingMaxAge',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxAge;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxAge = datagramMaxAge(
        value as number,
      );
    },
  );
  defineAccessor(
    proto,
    'outgoingMaxAge',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxAge;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxAge = datagramMaxAge(
        value as number,
      );
    },
  );
  defineAccessor(
    proto,
    'incomingMaxBufferedDatagrams',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state
        .incomingMaxBufferedDatagrams;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxBufferedDatagrams =
        bufferedDatagrams(value as number);
    },
  );
  defineAccessor(
    proto,
    'outgoingMaxBufferedDatagrams',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state
        .outgoingMaxBufferedDatagrams;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxBufferedDatagrams =
        bufferedDatagrams(value as number);
    },
  );
  defineOperation(
    proto,
    'createWritable',
    function (this: unknown, options?: unknown) {
      var record = requireRecord<DatagramsRecord>(this, '__zipDatagrams');
      return makeDatagramWriter(record.state, options);
    },
    0,
  );
}

function defineBidiPrototype(classes: StreamClasses): void {
  var proto = classes.bidi.prototype;
  defineAccessor(proto, 'readable', function (this: unknown) {
    return requireRecord<{ readable: unknown }>(this, '__zipBidi').readable;
  });
  defineAccessor(proto, 'writable', function (this: unknown) {
    return requireRecord<{ writable: unknown }>(this, '__zipBidi').writable;
  });
}

var CLASSES: StreamClasses | null = null;

export function ensureClasses(): StreamClasses {
  if (CLASSES !== null) return CLASSES;
  var g = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var writable = g['WritableStream'];
  var readable = g['ReadableStream'];
  var defaultWriter = g['WritableStreamDefaultWriter'];
  var classes: StreamClasses = {
    bidi: defineClass('WebTransportBidirectionalStream', undefined),
    send: defineClass('WebTransportSendStream', writable),
    receive: defineClass('WebTransportReceiveStream', readable),
    datagramWriter: defineClass('WebTransportDatagramsWritable', writable),
    group: defineClass('WebTransportSendGroup', undefined),
    writer: defineClass('WebTransportWriter', defaultWriter),
    datagrams: defineClass('WebTransportDatagramDuplexStream', undefined),
  };
  CLASSES = classes;
  defineBidiPrototype(classes);
  defineSendStreamPrototype(classes);
  defineWriterPrototype(classes);
  defineReceiveStreamPrototype(classes);
  defineGroupPrototype(classes);
  defineDatagramWriterPrototype(classes);
  defineDatagramDuplexPrototype(classes);
  return CLASSES;
}

// `WebTransportError` is a `DOMException` whose `source` and `streamErrorCode`
// live in a WeakMap, so the prototype carries only getters as WebIDL requires.
const ERROR_STATE = new WeakMap<object, { source: string; streamErrorCode: number | null }>();

export function WebTransportError(
  this: unknown,
  message?: unknown,
  options?: unknown,
): Error {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WebTransportError': Please use the 'new' operator.");
  }
  var text = message === undefined ? '' : String(message);
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError('The options argument must be a dictionary');
    }
    init = options as Record<string, unknown>;
  }
  var source = 'stream';
  if (init['source'] !== undefined) {
    var rawSource = String(init['source']);
    if (rawSource === 'session') source = 'session';
  }
  var code: number | null = null;
  if (init['streamErrorCode'] !== undefined && init['streamErrorCode'] !== null) {
    code = Number(init['streamErrorCode']) >>> 0;
  }
  var domException = (globalThis as unknown as { DOMException: new (message?: unknown, name?: unknown) => Error })
    .DOMException;
  var error = Reflect.construct(domException, [text, 'WebTransportError'], new.target) as object;
  ERROR_STATE.set(error, { source: source, streamErrorCode: code });
  return error as Error;
}

function errorStateOf(value: unknown): { source: string; streamErrorCode: number | null } {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError('Illegal invocation');
  }
  var state = ERROR_STATE.get(value as object);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

function installWebTransportError(): void {
  var domException = (globalThis as unknown as { DOMException: { prototype: object } }).DOMException;
  Object.setPrototypeOf(WebTransportError, domException);
  var target = WebTransportError as unknown as { prototype: unknown };
  target.prototype = Object.create(domException.prototype);
  Object.defineProperty(WebTransportError, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(WebTransportError, 'length', { value: 0, configurable: true });
  Object.defineProperty(WebTransportError, 'name', {
    value: 'WebTransportError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'constructor', {
    value: WebTransportError,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, Symbol.toStringTag, {
    value: 'WebTransportError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  var errorProto = target.prototype as object;
  defineAccessor(errorProto, 'source', function (this: unknown) {
    return errorStateOf(this).source;
  });
  defineAccessor(errorProto, 'streamErrorCode', function (this: unknown) {
    return errorStateOf(this).streamErrorCode;
  });
  Object.defineProperty(globalThis, 'WebTransportError', {
    value: WebTransportError,
    writable: true,
    configurable: true,
  });
}

installWebTransportError();

export function sessionError(message: string): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'session', streamErrorCode: null });
}

export function streamError(message: string, code: number | null): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'stream', streamErrorCode: code });
}

export function sendCommand(
  state: TransportState,
  operation: number,
  first: number,
  second: number,
  text: string,
  textTwo?: string,
): void {
  var command = hostFunction('__zipWebTransportCommand');
  if (typeof command !== 'function') return;
  (command as (...args: unknown[]) => void).call(
    zipHost,
    state.hostId,
    operation,
    first,
    second,
    text,
    textTwo === undefined ? '' : textTwo,
  );
}

export function sendOrderValue(value: unknown): number {
  if (value === null || value === undefined) return 0;
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.trunc(number) || 0;
}

export function validateSendGroup(
  state: TransportState,
  value: unknown,
  errorName: string,
): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') {
    throw new TypeError('The sendGroup must be a WebTransportSendGroup');
  }
  if ((value as Record<string, unknown>)['__zipTransport'] !== state) {
    throw errorName === 'TypeError'
      ? new TypeError('The sendGroup belongs to another transport')
      : new DOMException('The sendGroup belongs to another transport', errorName);
  }
  return value;
}

export function assignSendGroup(entry: StreamEntry, group: unknown): void {
  var previous = entry.sendGroup;
  if (previous === group) return;
  if (previous !== null && previous !== undefined) {
    var oldList = (previous as Record<string, unknown>)['__zipStreams'];
    if (Array.isArray(oldList)) {
      var index = oldList.indexOf(entry);
      if (index >= 0) oldList.splice(index, 1);
    }
  }
  entry.sendGroup = group;
  if (group !== null && group !== undefined) {
    var list = (group as Record<string, unknown>)['__zipStreams'];
    if (Array.isArray(list)) list.push(entry);
  }
}

export function parseStreamOptions(
  state: TransportState,
  options: unknown,
): { sendOrder: number; sendGroup: unknown } {
  var sendOrder = 0;
  var sendGroup: unknown = null;
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError('The options must be a dictionary');
    }
    var init = options as Record<string, unknown>;
    if (init['sendOrder'] !== undefined) {
      sendOrder = sendOrderValue(init['sendOrder']);
    }
    if (init['sendGroup'] !== undefined && init['sendGroup'] !== null) {
      sendGroup = validateSendGroup(state, init['sendGroup'], 'TypeError');
    }
  }
  return { sendOrder: sendOrder, sendGroup: sendGroup };
}

export function ensureEntry(state: TransportState, id: number): StreamEntry {
  var entry = state.streams[id];
  if (entry === undefined) {
    entry = {
      id,
      reader: null,
      writer: null,
      readableDone: false,
      pending: [],
      bytesWritten: 0,
      bytesReceived: 0,
      bytesRead: 0,
      sendOrder: 0,
      sendGroup: null,
    };
    state.streams[id] = entry;
  }
  return entry;
}

export function makeReader(state: TransportState, id: number): unknown {
  var entry = ensureEntry(state, id);
  var ReadableStreamCtor = (
    globalThis as unknown as {
      ReadableStream: new (source: unknown) => unknown;
    }
  ).ReadableStream;
  var stream = new ReadableStreamCtor({
    start: function (controller: ListenerController<Uint8Array>) {
      entry.reader = controller;
      var queued = entry.pending;
      entry.pending = [];
      for (var index = 0; index < queued.length; index += 1) {
        controller.enqueue(queued[index]!);
      }
    },
    cancel: function () {
      entry.readableDone = true;
      sendCommand(state, 5, id, 0, '');
    },
    onRead: function (bytes: number) {
      entry.bytesRead += bytes;
    },
  });
  Object.defineProperty(stream, '__zipEntry', { value: entry, configurable: true });
  Object.defineProperty(stream, '__zipStream', {
    value: { entry: entry, state: state },
    configurable: true,
  });
  Object.setPrototypeOf(stream, ensureClasses().receive.prototype);
  return stream;
}

export function makeWriter(state: TransportState, id: number): unknown {
  var entry = ensureEntry(state, id);
  var WritableStreamCtor = (
    globalThis as unknown as {
      WritableStream: new (sink: unknown) => unknown;
    }
  ).WritableStream;
  var stream = new WritableStreamCtor({
    start: function (controller: { error: (value: unknown) => void }) {
      entry.writer = controller;
    },
    write: function (chunk: unknown) {
      var bytes = toBytes(chunk);
      entry.bytesWritten += bytes.length;
      sendCommand(state, 2, id, bytes.length, bytesToLatin1(bytes));
    },
    close: function () {
      sendCommand(state, 3, id, 0, '');
      return Promise.resolve(undefined);
    },
    abort: function (reason: unknown) {
      var code = 0;
      if (
        reason !== null &&
        reason !== undefined &&
        typeof reason === 'object' &&
        (reason as Record<string, unknown>)['streamErrorCode'] !== null &&
        (reason as Record<string, unknown>)['streamErrorCode'] !== undefined
      ) {
        code = Number((reason as Record<string, unknown>)['streamErrorCode']) >>> 0;
      }
      sendCommand(state, 4, id, code, '');
    },
  });
  Object.defineProperty(stream, '__zipEntry', { value: entry, configurable: true });
  Object.defineProperty(stream, '__zipStream', {
    value: { entry: entry, state: state },
    configurable: true,
  });
  Object.setPrototypeOf(stream, ensureClasses().send.prototype);
  return stream;
}

export function makeBidi(state: TransportState, id: number): unknown {
  var classes = ensureClasses();
  var stream = Object.create(classes.bidi.prototype) as object;
  Object.defineProperty(stream, '__zipBidi', {
    value: { readable: makeReader(state, id), writable: makeWriter(state, id) },
    configurable: true,
  });
  return stream;
}

export function makeSendGroup(state: TransportState): unknown {
  var group = Object.create(ensureClasses().group.prototype) as Record<string, unknown>;
  Object.defineProperty(group, '__zipTransport', { value: state, configurable: true });
  Object.defineProperty(group, '__zipStreams', {
    value: [] as StreamEntry[],
    configurable: true,
  });
  return group;
}

function makeDatagramReadable(state: TransportState): unknown {
  var ReadableStreamCtor = (
    globalThis as unknown as {
      ReadableStream: new (source: unknown) => unknown;
    }
  ).ReadableStream;
  return new ReadableStreamCtor({
    start: function (controller: ListenerController<Uint8Array>) {
      state.datagramReader = controller;
      var queued = state.datagramQueue;
      state.datagramQueue = [];
      for (var index = 0; index < queued.length; index += 1) {
        controller.enqueue(queued[index]!);
      }
    },
    byob: state.datagramsReadableType === 'bytes',
    byobErrorOnOverflow: state.datagramsReadableType === 'bytes',
  });
}

function makeDatagramWriter(state: TransportState, options: unknown): unknown {
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') throw new TypeError('The options must be a dictionary');
    init = options as Record<string, unknown>;
  }
  var sendGroup: unknown = null;
  if (init['sendGroup'] !== undefined && init['sendGroup'] !== null) {
    sendGroup = validateSendGroup(state, init['sendGroup'], 'TypeError');
  }
  if (state.state === 'closed' || state.state === 'closing') {
    throw new DOMException('The transport is closed', 'InvalidStateError');
  }
  var sendOrder = 0;
  if (init['sendOrder'] !== undefined && init['sendOrder'] !== null) {
    sendOrder = sendOrderValue(init['sendOrder']);
  }
  var WritableStreamCtor = (
    globalThis as unknown as {
      WritableStream: new (sink: unknown) => unknown;
    }
  ).WritableStream;
  var sink = {
    write: function (chunk: unknown) {
      var bytes = toBytes(chunk);
      if (state.maxDatagramSize > 0 && bytes.length > state.maxDatagramSize) {
        // A datagram larger than the reported maximum is dropped, as the
        // network would drop it; the write itself still settles.
        return Promise.resolve(undefined);
      }
      sendCommand(state, 6, 0, 0, bytesToLatin1(bytes));
      state.datagramInFlight += 1;
      var pending = state.datagramInFlight >= state.outgoingMaxBufferedDatagrams;
      return new Promise(function (resolve) {
        if (pending) {
          setTimeout(function () {
            state.datagramInFlight -= 1;
            resolve(undefined);
          }, 0);
        } else {
          resolve(undefined);
          setTimeout(function () {
            state.datagramInFlight -= 1;
          }, 0);
        }
      });
    },
  };
  var writer = new WritableStreamCtor(sink) as object;
  Object.setPrototypeOf(writer, ensureClasses().datagramWriter.prototype);
  Object.defineProperty(writer, '__zipDatagramWriter', {
    value: { state: state, sendOrder: sendOrder, sendGroup: sendGroup },
    configurable: true,
  });
  return writer;
}

export function makeDatagramDuplex(state: TransportState): unknown {
  var duplex = Object.create(ensureClasses().datagrams.prototype) as object;
  Object.defineProperty(duplex, '__zipDatagrams', {
    value: { state: state, readable: makeDatagramReadable(state) },
    configurable: true,
  });
  state.datagrams = duplex;
  return duplex;
}

export function deliverIncomingBi(state: TransportState, stream: unknown): void {
  if (state.incomingBi !== null) {
    state.incomingBi.enqueue(stream);
  } else {
    state.incomingBiQueue.push(stream);
  }
}

export function deliverIncomingUni(state: TransportState, stream: unknown): void {
  if (state.incomingUni !== null) {
    state.incomingUni.enqueue(stream);
  } else {
    state.incomingUniQueue.push(stream);
  }
}

export function datagramMaxAge(value: number): number | null {
  var number = Number(value);
  if (Number.isNaN(number) || number < 0) {
    throw new RangeError('The max age must be a non-negative number');
  }
  return number === 0 ? null : number;
}

export function bufferedDatagrams(value: number): number {
  var number = Number(value) >>> 0;
  return number < 1 ? 1 : number;
}

export function closeDatagrams(state: TransportState): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.close();
    } catch (ignored) {}
    state.datagramReader = null;
  }
}

export function errorDatagrams(state: TransportState, error: unknown): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.error(error);
    } catch (ignored) {}
    state.datagramReader = null;
  }
}

export function failSession(state: TransportState, error: unknown): void {
  if (state.sessionError === null || state.sessionError === undefined) {
    state.sessionError = error;
  }
  state.state = 'closed';
  errorDatagrams(state, error);
  rejectKeying(state, error);
  rejectPendingOpens(state, error);
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyReject(error);
  }
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedReject(error);
  }
}

function rejectKeying(state: TransportState, error: unknown): void {
  for (var key in state.keying) {
    if (!Object.prototype.hasOwnProperty.call(state.keying, key)) continue;
    var request: KeyingRequest = state.keying[key]!;
    delete state.keying[key];
    request.reject(error);
  }
}

export function rejectPendingOpens(state: TransportState, error: unknown): void {
  for (var key in state.pendingOpens) {
    if (!Object.prototype.hasOwnProperty.call(state.pendingOpens, key)) continue;
    var pending: OpenedStream = state.pendingOpens[key]!;
    delete state.pendingOpens[key];
    pending.reject(error);
  }
}

export function closeStreams(state: TransportState, error: unknown): void {
  for (var key in state.streams) {
    if (!Object.prototype.hasOwnProperty.call(state.streams, key)) continue;
    var entry = state.streams[key]!;
    if (entry.reader !== null) {
      try {
        entry.reader.error(error);
      } catch (ignored) {}
    }
    if (entry.writer !== null) {
      try {
        entry.writer.error(error);
      } catch (ignored) {}
    }
  }
}

export function closeIncoming(state: TransportState): void {
  state.incomingClosed = true;
  var bi = state.incomingBi as (ListenerController<unknown> & { discard?: () => void }) | null;
  if (bi !== null) {
    try {
      if (typeof bi.discard === 'function') bi.discard();
      else bi.close();
    } catch (ignored) {}
  }
  var uni = state.incomingUni as (ListenerController<unknown> & { discard?: () => void }) | null;
  if (uni !== null) {
    try {
      if (typeof uni.discard === 'function') uni.discard();
      else uni.close();
    } catch (ignored) {}
  }
}

export function finishSession(state: TransportState, info: CloseInfo): void {
  if (state.state === 'closed') return;
  state.state = 'closed';
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyReject(sessionError('The session was closed before it was ready'));
  }
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedResolve(info);
  }
  rejectKeying(state, new DOMException('The transport is closed', 'InvalidStateError'));
  rejectPendingOpens(
    state,
    new DOMException('The session is closed', 'InvalidStateError'),
  );
  closeIncoming(state);
  closeDatagrams(state);
  dispatchEvent.call(
    state.self,
    new (Event as unknown as new (type: string) => EventLike)('close'),
  );
  for (var key in state.streams) {
    if (!Object.prototype.hasOwnProperty.call(state.streams, key)) continue;
    var entry = state.streams[key]!;
    if (entry.reader !== null && !entry.readableDone) {
      entry.readableDone = true;
      try {
        entry.reader.close();
      } catch (ignored) {}
    }
  }
}
