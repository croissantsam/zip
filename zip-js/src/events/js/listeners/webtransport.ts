// `WebTransport` and `WebTransportError`.
//
// The host task of `zip-net` opens the QUIC session and reports events through
// `zipHost.__zipWebTransportEvent`. Commands go back through
// `zipHost.__zipWebTransportCommand`. Streams are the `ReadableStream` and
// `WritableStream` classes of the stream preamble.

import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { Event } from './event';
import { installHandler } from './handlers';

interface ListenerController<T> {
  enqueue: (value: T) => void;
  close: () => void;
  error: (value: unknown) => void;
}

interface StreamEntry {
  id: number;
  reader: ListenerController<Uint8Array> | null;
  writer: { error: (value: unknown) => void } | null;
  readableDone: boolean;
  pending: Uint8Array[];
  bytesWritten: number;
  bytesReceived: number;
  bytesRead: number;
  sendOrder: number;
  sendGroup: unknown;
}

interface CloseInfo {
  closeCode: number;
  reason: string;
}

interface TransportState {
  hostId: number;
  state: string;
  protocol: string;
  readyResolve: (value: unknown) => void;
  readyReject: (value: unknown) => void;
  closedResolve: (value: CloseInfo) => void;
  closedReject: (value: unknown) => void;
  readyPromise: Promise<unknown>;
  closedPromise: Promise<CloseInfo>;
  readySettled: boolean;
  closedSettled: boolean;
  sessionError: unknown;
  streams: Record<number, StreamEntry>;
  nextStreamId: number;
  incomingBi: ListenerController<unknown> | null;
  incomingUni: ListenerController<unknown> | null;
  incomingBiQueue: unknown[];
  incomingUniQueue: unknown[];
  datagramReader: ListenerController<Uint8Array> | null;
  datagramQueue: Uint8Array[];
  datagrams: unknown;
  draining: boolean;
  drainingResolve: () => void;
  drainingPromise: Promise<unknown>;
  reliability: string;
  anticipatedUni: number | null;
  anticipatedBidi: number | null;
  congestionControl: string;
  responseHeaders: unknown;
  incomingClosed: boolean;
  datagramsReadableType: string | null;
  incomingMaxBufferedDatagrams: number;
  outgoingMaxBufferedDatagrams: number;
  incomingMaxAge: number | null;
  outgoingMaxAge: number | null;
  datagramInFlight: number;
  datagramDropped: number;
  everReady: boolean;
  self: object;
}

const STATES = new Map<number, TransportState>();

function hostFunction(name: string): unknown {
  return (zipHost as unknown as Record<string, unknown>)[name];
}

function latin1ToBytes(text: string): Uint8Array {
  var length = text.length;
  var bytes = new Uint8Array(length);
  for (var index = 0; index < length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

function bytesToLatin1(bytes: Uint8Array): string {
  var chunks: string[] = [];
  var step = 8192;
  for (var start = 0; start < bytes.length; start += step) {
    var piece = bytes.subarray(start, Math.min(bytes.length, start + step));
    chunks.push(String.fromCharCode.apply(null, piece as unknown as number[]));
  }
  return chunks.join('');
}

function toBytes(chunk: unknown): Uint8Array {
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

function domSyntaxError(message: string): unknown {
  return new DOMException(message, 'SyntaxError');
}

function headerError(message: string): unknown {
  return new TypeError(message);
}

function parseHeaderList(init: unknown): [string, string][] {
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

function headersToText(pairs: [string, string][]): string {
  var lines: string[] = [];
  for (var index = 0; index < pairs.length; index += 1) {
    lines.push(pairs[index]![0] + '\t' + pairs[index]![1]);
  }
  return lines.join('\n');
}

function responseHeadersFromText(text: string): unknown {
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

function parseStreamCount(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  var number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 65535) {
    throw new TypeError(
      "Failed to construct 'WebTransport': '" + label + "' must be an unsigned short",
    );
  }
  return number;
}

interface StreamClasses {
  bidi: { prototype: object };
  send: { prototype: object };
  receive: { prototype: object };
  datagramWriter: { prototype: object };
  group: { prototype: object };
  writer: { prototype: object };
  datagrams: { prototype: object };
}

var CLASSES: StreamClasses | null = null;

function defineClass(
  name: string,
  parent: { prototype?: object } | undefined,
): { prototype: object } {
  function Ctor(this: unknown) {
    throw new TypeError('Illegal constructor');
  }
  var proto = Object.create(parent === undefined ? Object.prototype : parent.prototype);
  Object.defineProperty(Ctor, 'prototype', { value: proto, writable: false, configurable: false });
  Object.defineProperty(Ctor, 'name', { value: name, configurable: true });
  if (parent !== undefined) {
    Object.setPrototypeOf(Ctor, parent);
  }
  Object.defineProperty(Ctor.prototype, 'constructor', {
    value: Ctor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Ctor.prototype, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(globalThis, name, {
    value: Ctor,
    writable: true,
    configurable: true,
  });
  return Ctor as unknown as { prototype: object };
}

function ensureClasses(): StreamClasses {
  if (CLASSES !== null) return CLASSES;
  var g = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var writable = g['WritableStream'];
  var readable = g['ReadableStream'];
  CLASSES = {
    bidi: defineClass('WebTransportBidirectionalStream', undefined),
    send: defineClass('WebTransportSendStream', writable),
    receive: defineClass('WebTransportReceiveStream', readable),
    datagramWriter: defineClass('WebTransportDatagramsWritable', writable),
    group: defineClass('WebTransportSendGroup', undefined),
    writer: defineClass('WebTransportWriter', undefined),
    datagrams: defineClass('WebTransportDatagramDuplexStream', undefined),
  };
  var sendProto = CLASSES.send.prototype as Record<string, unknown>;
  sendProto['getWriter'] = function (this: object) {
    var ctor = (
      globalThis as unknown as { WritableStream: { prototype: { getWriter: () => unknown } } }
    ).WritableStream;
    return ctor.prototype.getWriter.call(this);
  };
  var writerProto = CLASSES.writer.prototype as Record<string, unknown>;
  writerProto['atomicWrite'] = function () {
    return Promise.resolve(undefined);
  };
  writerProto['commit'] = function () {
    return Promise.resolve(undefined);
  };
  var datagramProto = CLASSES.datagramWriter.prototype as Record<string, unknown>;
  datagramProto['sendOrder'] = {
    get: function () {
      throw new TypeError('Illegal invocation');
    },
    set: function () {
      throw new TypeError('Illegal invocation');
    },
    enumerable: true,
    configurable: true,
  };
  datagramProto['sendGroup'] = {
    get: function () {
      throw new TypeError('Illegal invocation');
    },
    set: function () {
      throw new TypeError('Illegal invocation');
    },
    enumerable: true,
    configurable: true,
  };
  var duplexProto = CLASSES.datagrams.prototype as Record<string, unknown>;
  duplexProto['createWritable'] = function createWritable() {
    return undefined;
  };
  Object.defineProperty(duplexProto['createWritable'] as object, 'length', {
    value: 0,
    configurable: true,
  });
  var datagramAttr = function (_name: string) {
    return {
      get: function () {
        throw new TypeError('Illegal invocation');
      },
      set: function () {
        throw new TypeError('Illegal invocation');
      },
      enumerable: true,
      configurable: true,
    };
  };
  duplexProto['readable'] = datagramAttr('Readable');
  duplexProto['maxDatagramSize'] = datagramAttr('MaxDatagramSize');
  duplexProto['incomingMaxAge'] = datagramAttr('IncomingMaxAge');
  duplexProto['outgoingMaxAge'] = datagramAttr('OutgoingMaxAge');
  duplexProto['incomingMaxBufferedDatagrams'] = datagramAttr('IncomingMaxBufferedDatagrams');
  duplexProto['outgoingMaxBufferedDatagrams'] = datagramAttr('OutgoingMaxBufferedDatagrams');
  sendProto['getStats'] = function (this: unknown) {
    var entry = (this as { __zipEntry?: StreamEntry }).__zipEntry;
    var written = entry === undefined ? 0 : entry.bytesWritten;
    return Promise.resolve({
      bytesWritten: written,
      bytesSent: written,
      bytesAcknowledged: written,
    });
  };
  var receiveProto = CLASSES.receive.prototype as Record<string, unknown>;
  receiveProto['getStats'] = function (this: unknown) {
    var entry = (this as { __zipEntry?: StreamEntry }).__zipEntry;
    return Promise.resolve({
      bytesReceived: entry === undefined ? 0 : entry.bytesReceived,
      bytesRead: entry === undefined ? 0 : entry.bytesRead,
    });
  };
  var groupProto = CLASSES.group.prototype as Record<string, unknown>;
  groupProto['getStats'] = function (this: unknown) {
    var streams = (this as { __zipStreams?: StreamEntry[] }).__zipStreams || [];
    var written = 0;
    for (var index = 0; index < streams.length; index += 1) {
      written += streams[index]!.bytesWritten;
    }
    return Promise.resolve({
      bytesWritten: written,
      bytesSent: written,
      bytesAcknowledged: written,
    });
  };
  return CLASSES;
}

export function WebTransportError(
  this: Record<string, unknown>,
  message?: unknown,
  options?: unknown,
) {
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
  Object.defineProperty(this, 'message', {
    value: text,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(this, 'streamErrorCode', {
    value: code,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'source', {
    value: source,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
WebTransportError.prototype = Object.create(Error.prototype);
Object.defineProperty(WebTransportError.prototype, 'constructor', {
  value: WebTransportError,
  writable: true,
  configurable: true,
});
Object.defineProperty(WebTransportError.prototype, 'name', {
  value: 'WebTransportError',
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'WebTransportError', {
  value: WebTransportError,
  writable: true,
  configurable: true,
});

function sessionError(message: string): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'session', streamErrorCode: null });
}

function streamError(message: string, code: number | null): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'stream', streamErrorCode: code });
}

function stateOf(target: unknown): TransportState {
  return (target as { __zipWebTransport?: TransportState }).__zipWebTransport!;
}

function sendCommand(
  state: TransportState,
  operation: number,
  first: number,
  second: number,
  text: string,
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
  );
}

function sendOrderValue(value: unknown): number {
  if (value === null || value === undefined) return 0;
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.trunc(number) || 0;
}

function validateSendGroup(state: TransportState, value: unknown, errorName: string): unknown {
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

function assignSendGroup(entry: StreamEntry, group: unknown): void {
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

function defineSendProperties(target: object, entry: StreamEntry, state: TransportState): void {
  Object.defineProperty(target, 'sendOrder', {
    get: function () {
      return entry.sendOrder;
    },
    set: function (value: unknown) {
      entry.sendOrder = sendOrderValue(value);
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target, 'sendGroup', {
    get: function () {
      return entry.sendGroup;
    },
    set: function (value: unknown) {
      assignSendGroup(entry, validateSendGroup(state, value, 'InvalidStateError'));
    },
    enumerable: true,
    configurable: true,
  });
}

function parseStreamOptions(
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

function ensureEntry(state: TransportState, id: number): StreamEntry {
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

function makeReader(state: TransportState, id: number): unknown {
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
  Object.setPrototypeOf(stream, ensureClasses().receive.prototype);
  return stream;
}

function makeWriter(state: TransportState, id: number): unknown {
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
  defineSendProperties(stream, entry, state);
  Object.setPrototypeOf(stream, ensureClasses().send.prototype);
  return stream;
}

function makeBidi(state: TransportState, id: number): unknown {
  var classes = ensureClasses();
  var stream = Object.create(classes.bidi.prototype) as Record<string, unknown>;
  Object.defineProperty(stream, 'readable', {
    value: makeReader(state, id),
    enumerable: true,
  });
  Object.defineProperty(stream, 'writable', {
    value: makeWriter(state, id),
    enumerable: true,
  });
  return stream;
}

function deliverIncomingBi(state: TransportState, stream: unknown): void {
  if (state.incomingBi !== null) {
    state.incomingBi.enqueue(stream);
  } else {
    state.incomingBiQueue.push(stream);
  }
}

function deliverIncomingUni(state: TransportState, stream: unknown): void {
  if (state.incomingUni !== null) {
    state.incomingUni.enqueue(stream);
  } else {
    state.incomingUniQueue.push(stream);
  }
}

function datagramMaxAge(value: number): number | null {
  var number = Number(value);
  if (Number.isNaN(number) || number < 0) {
    throw new RangeError('The max age must be a non-negative number');
  }
  return number === 0 ? null : number;
}

function bufferedDatagrams(value: number): number {
  var number = Number(value) >>> 0;
  return number < 1 ? 1 : number;
}

function closeDatagrams(state: TransportState): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.close();
    } catch (ignored) {}
    state.datagramReader = null;
  }
}

function errorDatagrams(state: TransportState, error: unknown): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.error(error);
    } catch (ignored) {}
    state.datagramReader = null;
  }
}

function failSession(state: TransportState, error: unknown): void {
  if (state.sessionError === null || state.sessionError === undefined) {
    state.sessionError = error;
  }
  state.state = 'closed';
  errorDatagrams(state, error);
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyReject(error);
  }
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedReject(error);
  }
}

function closeStreams(state: TransportState, error: unknown): void {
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

function closeIncoming(state: TransportState): void {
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

function finishSession(state: TransportState, info: CloseInfo): void {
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
  closeIncoming(state);
  closeDatagrams(state);
  dispatchEvent.call(state.self, new (Event as unknown as new (type: string) => unknown)('close'));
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

function handleEvent(
  id: number,
  kind: number,
  first: number,
  second: number,
  textOne: string,
  textTwo: string,
): void {
  var state = STATES.get(id);
  if (state === undefined) return;
  switch (kind) {
    case 1: {
      state.state = 'connected';
      state.everReady = true;
      state.protocol = textOne || '';
      state.reliability = 'supports-unreliable';
      state.responseHeaders = responseHeadersFromText(textTwo || '');
      if (!state.readySettled) {
        state.readySettled = true;
        state.readyResolve(undefined);
      }
      break;
    }
    case 2:
    case 3: {
      failSession(state, sessionError(textOne || ''));
      dispatchEvent.call(
        state.self,
        new (Event as unknown as new (type: string) => unknown)('error'),
      );
      break;
    }
    case 4: {
      if (state.incomingClosed || state.state === 'closed' || state.state === 'closing') break;
      var readable = (second & 1) !== 0;
      var writable = (second & 2) !== 0;
      if (readable && writable) {
        deliverIncomingBi(state, makeBidi(state, first));
      } else if (readable) {
        deliverIncomingUni(state, makeReader(state, first));
      }
      break;
    }
    case 5: {
      var entry = ensureEntry(state, first);
      var data = latin1ToBytes(textOne);
      entry.bytesReceived += data.length;
      if (entry.reader !== null) {
        entry.reader.enqueue(data);
      } else {
        entry.pending.push(data);
      }
      break;
    }
    case 6: {
      var finishEntry = state.streams[first];
      if (finishEntry !== undefined && finishEntry.reader !== null) {
        finishEntry.readableDone = true;
        try {
          finishEntry.reader.close();
        } catch (ignored) {}
      }
      break;
    }
    case 7: {
      var resetEntry = state.streams[first];
      if (resetEntry !== undefined && resetEntry.reader !== null) {
        resetEntry.readableDone = true;
        var resetCode = textOne === '1' ? second >>> 0 : null;
        try {
          resetEntry.reader.error(streamError('The stream was reset', resetCode));
        } catch (ignored) {}
      }
      break;
    }
    case 8: {
      var stopEntry = state.streams[first];
      if (stopEntry !== undefined && stopEntry.writer !== null) {
        try {
          stopEntry.writer.error(streamError('The stream was stopped', second));
        } catch (ignored) {}
      }
      break;
    }
    case 9: {
      var datagram = latin1ToBytes(textOne);
      if (state.datagramReader !== null) {
        var amount =
          typeof state.datagramReader.bufferedAmount === 'function'
            ? state.datagramReader.bufferedAmount()
            : 0;
        if (amount < state.incomingMaxBufferedDatagrams) {
          try {
            state.datagramReader.enqueue(datagram);
          } catch (ignored) {}
        } else {
          state.datagramDropped += 1;
        }
      } else if (state.datagramQueue.length < state.incomingMaxBufferedDatagrams) {
        state.datagramQueue.push(datagram);
      } else {
        state.datagramDropped += 1;
      }
      break;
    }
    case 10: {
      if (!state.draining) {
        state.draining = true;
        state.drainingResolve();
      }
      break;
    }
    case 11: {
      var code = first >= 0 ? first : 0;
      finishSession(state, { closeCode: code, reason: textOne || '' });
      break;
    }
    case 12: {
      var error = sessionError(textOne || '');
      if (state.sessionError === null || state.sessionError === undefined) {
        state.sessionError = error;
      }
      if (!state.closedSettled) {
        state.closedSettled = true;
        state.state = 'closed';
        state.closedReject(error);
      }
      if (!state.readySettled) {
        state.readySettled = true;
        state.readyReject(error);
      }
      closeIncoming(state);
      closeDatagrams(state);
      closeStreams(state, error);
      errorDatagrams(state, error);
      dispatchEvent.call(
        state.self,
        new (Event as unknown as new (type: string) => unknown)('error'),
      );
      break;
    }
    default:
      break;
  }
}

function installEventHook(): void {
  if (typeof hostFunction('__zipWebTransportEvent') === 'function') return;
  (zipHost as unknown as Record<string, unknown>)['__zipWebTransportEvent'] = function (
    id: number,
    kind: number,
    first: number,
    second: number,
    textOne: string,
    textTwo: string,
  ) {
    handleEvent(id, kind, first, second, textOne, textTwo);
  };
}

function parseProtocols(options: Record<string, unknown>): string[] {
  var protocols: string[] = [];
  var list = options['protocols'];
  if (list === undefined) return protocols;
  if (!Array.isArray(list)) {
    throw new TypeError("Failed to construct 'WebTransport': 'protocols' must be a sequence");
  }
  for (var index = 0; index < list.length; index += 1) {
    var protocol = String(list[index]);
    if (
      protocol.length === 0 ||
      protocol.length > 512 ||
      !/^[\x21-\x7e]+$/.test(protocol) ||
      protocols.indexOf(protocol) !== -1
    ) {
      throw domSyntaxError("Failed to construct 'WebTransport': invalid protocol");
    }
    protocols.push(protocol);
  }
  return protocols;
}

function parseHashes(options: Record<string, unknown>): Uint8Array[] {
  var hashes: Uint8Array[] = [];
  var list = options['serverCertificateHashes'];
  if (list === undefined) return hashes;
  if (!Array.isArray(list)) {
    throw new TypeError(
      "Failed to construct 'WebTransport': 'serverCertificateHashes' must be a sequence",
    );
  }
  for (var index = 0; index < list.length; index += 1) {
    var item = list[index];
    if (item === null || item === undefined || typeof item !== 'object') {
      throw new TypeError('The server certificate hash must be a dictionary');
    }
    var record = item as Record<string, unknown>;
    var algorithm = record['algorithm'];
    if (String(algorithm) !== 'sha-256') {
      throw new TypeError("The server certificate hash 'algorithm' must be 'sha-256'");
    }
    var value = record['value'];
    var shared = (globalThis as unknown as { SharedArrayBuffer?: new () => object })
      .SharedArrayBuffer;
    var isShared = function (buffer: unknown): boolean {
      return typeof shared === 'function' && buffer instanceof shared;
    };
    if (value instanceof ArrayBuffer) {
      if (isShared(value)) {
        throw new TypeError('The server certificate hash value must not be shared');
      }
      hashes.push(new Uint8Array(value));
    } else if (ArrayBuffer.isView(value)) {
      var view = value as ArrayBufferView;
      if (isShared(view.buffer)) {
        throw new TypeError('The server certificate hash value must not be shared');
      }
      hashes.push(new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice());
    } else {
      throw new TypeError('The server certificate hash value must be a BufferSource');
    }
  }
  return hashes;
}

function hashesToHex(hashes: Uint8Array[]): string {
  var parts: string[] = [];
  for (var index = 0; index < hashes.length; index += 1) {
    var bytes = hashes[index]!;
    var text = '';
    for (var byte = 0; byte < bytes.length; byte += 1) {
      text += bytes[byte]!.toString(16).padStart(2, '0');
    }
    parts.push(text);
  }
  return parts.join(',');
}

function truncateReason(reason: string): string {
  var encoder = new (
    globalThis as unknown as { TextEncoder: new () => { encode: (text: string) => Uint8Array } }
  ).TextEncoder();
  var decoder = new (
    globalThis as unknown as { TextDecoder: new () => { decode: (bytes: Uint8Array) => string } }
  ).TextDecoder();
  var bytes = encoder.encode(reason);
  if (bytes.length <= 1024) return reason;
  var cut = 1024;
  while (cut > 0 && (bytes[cut]! & 0xc0) === 0x80) cut -= 1;
  return decoder.decode(bytes.subarray(0, cut));
}

export function WebTransport(this: Record<string, unknown>, url: unknown, options?: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WebTransport': Please use the 'new' operator.");
  }
  if (url === null || url === undefined) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var raw = String(url).trim();
  if (raw === '' || !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var href = raw;
  var parsed: URL;
  try {
    parsed = new URL(raw);
    href = parsed.href;
  } catch (error) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  if (parsed.protocol !== 'https:' || parsed.href.indexOf('#') !== -1) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError("Failed to construct 'WebTransport': The options must be a dictionary");
    }
    init = options as Record<string, unknown>;
  }
  var protocols = parseProtocols(init);
  var hashes = parseHashes(init);
  var requestHeaders = parseHeaderList(init['headers']);
  var anticipatedUni = parseStreamCount(
    init['anticipatedConcurrentIncomingUnidirectionalStreams'],
    'anticipatedConcurrentIncomingUnidirectionalStreams',
  );
  var anticipatedBidi = parseStreamCount(
    init['anticipatedConcurrentIncomingBidirectionalStreams'],
    'anticipatedConcurrentIncomingBidirectionalStreams',
  );
  var congestion = 'default';
  if (init['congestionControl'] !== undefined) {
    var requested = String(init['congestionControl']);
    if (requested !== 'default' && requested !== 'throughput' && requested !== 'low-latency') {
      throw new TypeError("Failed to construct 'WebTransport': unknown congestionControl");
    }
  }
  var blockedByCsp = false;
  var doc =
    typeof document !== 'undefined' && document !== null
      ? document
      : (zipHost as unknown as Record<string, unknown>)['__zipCSPWorkerDocument'];
  var extra: { effective: string; requireWebTransportHashes?: boolean } = {
    effective: 'connect-src',
  };
  if (hashes.length > 0 || init['serverCertificateHashes'] !== undefined) {
    extra.requireWebTransportHashes = true;
  }
  if (
    doc &&
    typeof hostFunction('__zipCSPAllowFetch') === 'function' &&
    (hostFunction('__zipCSPAllowFetch') as (...args: unknown[]) => unknown).call(
      zipHost,
      doc,
      'connect-src',
      href,
      extra,
    ) === false
  ) {
    blockedByCsp = true;
  }
  var origin = typeof location !== 'undefined' && location.origin ? location.origin : parsed.origin;
  var state: TransportState = {
    hostId: -1,
    state: 'connecting',
    protocol: '',
    readyResolve: function () {},
    readyReject: function () {},
    closedResolve: function () {},
    closedReject: function () {},
    readyPromise: Promise.resolve(),
    closedPromise: Promise.resolve({ closeCode: 0, reason: '' }),
    readySettled: false,
    closedSettled: false,
    sessionError: null,
    streams: {},
    nextStreamId: 1,
    incomingBi: null,
    incomingUni: null,
    incomingBiQueue: [],
    incomingUniQueue: [],
    datagramReader: null,
    datagramQueue: [],
    datagrams: null,
    draining: false,
    drainingResolve: function () {},
    drainingPromise: Promise.resolve(),
    reliability: 'pending',
    anticipatedUni: anticipatedUni,
    anticipatedBidi: anticipatedBidi,
    congestionControl: congestion,
    responseHeaders: null,
    incomingClosed: false,
    datagramsReadableType: init['datagramsReadableType'] === 'bytes' ? 'bytes' : null,
    incomingMaxBufferedDatagrams: 16,
    outgoingMaxBufferedDatagrams: 16,
    incomingMaxAge: null,
    outgoingMaxAge: null,
    datagramInFlight: 0,
    datagramDropped: 0,
    everReady: false,
    self: this,
  };
  state.drainingPromise = new Promise(function (resolve) {
    state.drainingResolve = resolve as () => void;
  });
  state.readyPromise = new Promise(function (resolve, reject) {
    state.readyResolve = resolve;
    state.readyReject = reject;
  });
  state.closedPromise = new Promise(function (resolve, reject) {
    state.closedResolve = resolve as (value: CloseInfo) => void;
    state.closedReject = reject;
  });
  Object.defineProperty(this, '__zipWebTransport', {
    value: state,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'ready', {
    value: state.readyPromise,
    enumerable: true,
  });
  Object.defineProperty(this, 'closed', {
    value: state.closedPromise,
    enumerable: true,
  });
  Object.defineProperty(this, 'url', {
    value: href,
    enumerable: true,
  });
  if (blockedByCsp) {
    Promise.resolve().then(function () {
      failSession(state, sessionError('WebTransport connection blocked'));
    });
    return;
  }
  var start = hostFunction('__zipWebTransportStart');
  var hostId = -1;
  if (typeof start === 'function') {
    try {
      hostId = Number(
        (start as (...args: unknown[]) => unknown).call(
          zipHost,
          href,
          protocols.join('\u0001'),
          origin,
          hashesToHex(hashes),
          headersToText(requestHeaders),
          anticipatedUni === null ? 0 : anticipatedUni,
          anticipatedBidi === null ? 0 : anticipatedBidi,
        ),
      );
    } catch (error) {
      hostId = -1;
    }
  }
  state.hostId = hostId;
  if (hostId < 0) {
    Promise.resolve().then(function () {
      failSession(state, sessionError('The connection could not be started'));
    });
    return;
  }
  STATES.set(hostId, state);
}
WebTransport.prototype = Object.create(EventTarget.prototype);
Object.defineProperty(WebTransport.prototype, 'constructor', {
  value: WebTransport,
  writable: true,
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'protocol', {
  get: function (this: unknown) {
    return stateOf(this).protocol;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'reliability', {
  get: function (this: unknown) {
    return stateOf(this).reliability;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'draining', {
  get: function (this: unknown) {
    return stateOf(this).drainingPromise;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'congestionControl', {
  get: function (this: unknown) {
    return stateOf(this).congestionControl;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'responseHeaders', {
  get: function (this: unknown) {
    return stateOf(this).responseHeaders;
  },
  configurable: true,
});
Object.defineProperty(
  WebTransport.prototype,
  'anticipatedConcurrentIncomingUnidirectionalStreams',
  {
    get: function (this: unknown) {
      return stateOf(this).anticipatedUni;
    },
    set: function (this: unknown, value: unknown) {
      stateOf(this).anticipatedUni = parseStreamCount(
        value,
        'anticipatedConcurrentIncomingUnidirectionalStreams',
      );
    },
    configurable: true,
  },
);
Object.defineProperty(WebTransport.prototype, 'anticipatedConcurrentIncomingBidirectionalStreams', {
  get: function (this: unknown) {
    return stateOf(this).anticipatedBidi;
  },
  set: function (this: unknown, value: unknown) {
    stateOf(this).anticipatedBidi = parseStreamCount(
      value,
      'anticipatedConcurrentIncomingBidirectionalStreams',
    );
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'incomingBidirectionalStreams', {
  get: function (this: unknown) {
    var state = stateOf(this);
    if (state.incomingBi === null) {
      var ReadableStreamCtor = (
        globalThis as unknown as {
          ReadableStream: new (source: unknown) => unknown;
        }
      ).ReadableStream;
      var self = this;
      var stream = new ReadableStreamCtor({
        start: function (controller: ListenerController<unknown>) {
          state.incomingBi = controller;
          if (state.incomingClosed) {
            controller.close();
            return;
          }
          var queued = state.incomingBiQueue;
          state.incomingBiQueue = [];
          for (var index = 0; index < queued.length; index += 1) {
            controller.enqueue(queued[index]);
          }
        },
      });
      (state as unknown as { incomingBiStream: unknown }).incomingBiStream = stream;
      void self;
    }
    return (state as unknown as { incomingBiStream: unknown }).incomingBiStream;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'incomingUnidirectionalStreams', {
  get: function (this: unknown) {
    var state = stateOf(this);
    if (state.incomingUni === null) {
      var ReadableStreamCtor = (
        globalThis as unknown as {
          ReadableStream: new (source: unknown) => unknown;
        }
      ).ReadableStream;
      var stream = new ReadableStreamCtor({
        start: function (controller: ListenerController<unknown>) {
          state.incomingUni = controller;
          if (state.incomingClosed) {
            controller.close();
            return;
          }
          var queued = state.incomingUniQueue;
          state.incomingUniQueue = [];
          for (var index = 0; index < queued.length; index += 1) {
            controller.enqueue(queued[index]);
          }
        },
      });
      (state as unknown as { incomingUniStream: unknown }).incomingUniStream = stream;
    }
    return (state as unknown as { incomingUniStream: unknown }).incomingUniStream;
  },
  configurable: true,
});
Object.defineProperty(WebTransport.prototype, 'datagrams', {
  get: function (this: unknown) {
    var state = stateOf(this);
    if (state.datagrams !== null) return state.datagrams;
    var ReadableStreamCtor = (
      globalThis as unknown as {
        ReadableStream: new (source: unknown) => unknown;
      }
    ).ReadableStream;
    var WritableStreamCtor = (
      globalThis as unknown as {
        WritableStream: new (sink: unknown) => unknown;
      }
    ).WritableStream;
    var readable = new ReadableStreamCtor({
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
    var sink = {
      write: function (chunk: unknown) {
        var bytes = toBytes(chunk);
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
    function makeDatagramWriter(options: unknown): unknown {
      var init: Record<string, unknown> = {};
      if (options !== undefined && options !== null) {
        if (typeof options !== 'object') throw new TypeError('The options must be a dictionary');
        init = options as Record<string, unknown>;
      }
      var sendGroup: unknown = null;
      if (init['sendGroup'] !== undefined && init['sendGroup'] !== null) {
        sendGroup = validateSendGroup(state, init['sendGroup'], 'TypeError');
      }
      if (state.state === 'closed') {
        throw new DOMException('The transport is closed', 'InvalidStateError');
      }
      var sendOrder = 0;
      if (init['sendOrder'] !== undefined && init['sendOrder'] !== null) {
        sendOrder = sendOrderValue(init['sendOrder']);
      }
      var writer = new WritableStreamCtor(sink) as Record<string, unknown>;
      Object.setPrototypeOf(writer, ensureClasses().datagramWriter.prototype);
      Object.defineProperty(writer, 'sendOrder', {
        get: function () {
          return sendOrder;
        },
        set: function (value: unknown) {
          sendOrder = sendOrderValue(value);
        },
        enumerable: true,
        configurable: true,
      });
      Object.defineProperty(writer, 'sendGroup', {
        get: function () {
          return sendGroup;
        },
        set: function (value: unknown) {
          sendGroup = validateSendGroup(state, value, 'InvalidStateError');
        },
        enumerable: true,
        configurable: true,
      });
      return writer;
    }
    var duplex = {
      readable: readable,
      createWritable: makeDatagramWriter,
      maxDatagramSize: 1200,
    };
    Object.defineProperties(duplex, {
      incomingMaxAge: {
        get: function () {
          return state.incomingMaxAge;
        },
        set: function (value: number) {
          state.incomingMaxAge = datagramMaxAge(value);
        },
        enumerable: true,
      },
      outgoingMaxAge: {
        get: function () {
          return state.outgoingMaxAge;
        },
        set: function (value: number) {
          state.outgoingMaxAge = datagramMaxAge(value);
        },
        enumerable: true,
      },
      incomingMaxBufferedDatagrams: {
        get: function () {
          return state.incomingMaxBufferedDatagrams;
        },
        set: function (value: number) {
          state.incomingMaxBufferedDatagrams = bufferedDatagrams(value);
        },
        enumerable: true,
      },
      outgoingMaxBufferedDatagrams: {
        get: function () {
          return state.outgoingMaxBufferedDatagrams;
        },
        set: function (value: number) {
          state.outgoingMaxBufferedDatagrams = bufferedDatagrams(value);
        },
        enumerable: true,
      },
    });
    Object.setPrototypeOf(duplex, ensureClasses().datagrams.prototype);
    state.datagrams = duplex;
    return duplex;
  },
  configurable: true,
});
WebTransport.prototype.createBidirectionalStream = function (this: unknown, options?: unknown) {
  var state = stateOf(this);
  var parsed = parseStreamOptions(state, options);
  return state.readyPromise.then(
    function () {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try {
            if (state.state !== 'connected') {
              throw new DOMException('The session is closed', 'InvalidStateError');
            }
            var id = state.nextStreamId;
            state.nextStreamId += 1;
            var stream = makeBidi(state, id);
            var entry = ensureEntry(state, id);
            entry.sendOrder = parsed.sendOrder;
            assignSendGroup(entry, parsed.sendGroup);
            sendCommand(state, 0, id, 0, '');
            resolve(stream);
          } catch (error) {
            reject(error);
          }
        }, 0);
      });
    },
    function (error) {
      if (state.state === 'closed') {
        throw new DOMException('The session is closed', 'InvalidStateError');
      }
      throw error;
    },
  );
};
WebTransport.prototype.createUnidirectionalStream = function (this: unknown, options?: unknown) {
  var state = stateOf(this);
  var parsed = parseStreamOptions(state, options);
  return state.readyPromise.then(
    function () {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try {
            if (state.state !== 'connected') {
              throw new DOMException('The session is closed', 'InvalidStateError');
            }
            var id = state.nextStreamId;
            state.nextStreamId += 1;
            var writable = makeWriter(state, id);
            var entry = ensureEntry(state, id);
            entry.sendOrder = parsed.sendOrder;
            assignSendGroup(entry, parsed.sendGroup);
            sendCommand(state, 1, id, 0, '');
            resolve(writable);
          } catch (error) {
            reject(error);
          }
        }, 0);
      });
    },
    function (error) {
      if (state.state === 'closed') {
        throw new DOMException('The session is closed', 'InvalidStateError');
      }
      throw error;
    },
  );
};
WebTransport.prototype.createSendGroup = function (this: unknown) {
  var state = stateOf(this);
  if (state.state === 'closed' || state.state === 'closing') {
    throw new DOMException('The transport is closed', 'InvalidStateError');
  }
  ensureClasses();
  var group = Object.create(CLASSES!.group.prototype) as Record<string, unknown>;
  Object.defineProperty(group, '__zipTransport', { value: state, configurable: true });
  Object.defineProperty(group, '__zipStreams', { value: [], configurable: true });
  return group;
};
WebTransport.prototype.close = function (this: unknown, closeInfo?: unknown) {
  var state = stateOf(this);
  if (state.state === 'closed' || state.state === 'closing') return;
  var info: Record<string, unknown> = {};
  if (closeInfo !== undefined && closeInfo !== null) {
    if (typeof closeInfo !== 'object') {
      throw new TypeError('The close options must be a dictionary');
    }
    info = closeInfo as Record<string, unknown>;
  }
  var closeCode = 0;
  if (info['closeCode'] !== undefined && info['closeCode'] !== null) {
    closeCode = Number(info['closeCode']) >>> 0;
  }
  var reason = info['reason'] === undefined ? '' : String(info['reason']);
  if (state.state !== 'connected') {
    var error = sessionError('The session was closed before it was ready');
    failSession(state, error);
    sendCommand(state, 7, closeCode, 0, truncateReason(reason));
    state.state = 'closed';
    dispatchEvent.call(
      state.self,
      new (Event as unknown as new (type: string) => unknown)('close'),
    );
    return;
  }
  state.state = 'closing';
  closeIncoming(state);
  closeDatagrams(state);
  sendCommand(state, 7, closeCode, 0, truncateReason(reason));
  state.state = 'closed';
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedResolve({ closeCode: closeCode, reason: reason });
  }
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyResolve(undefined);
  }
  dispatchEvent.call(state.self, new (Event as unknown as new (type: string) => unknown)('close'));
};
WebTransport.prototype.getStats = function (this: unknown) {
  var state = stateOf(this);
  var snapshot = function () {
    return {
      datagrams: {
        expiredOutgoing: 0,
        droppedIncoming: state.datagramDropped,
        expiredIncoming: 0,
        lostOutgoing: 0,
      },
      estimatedSendRate: null,
      minRtt: 1,
      smoothedRtt: 1,
      rttVariation: 0,
    };
  };
  if (state.everReady) return Promise.resolve(snapshot());
  if (state.state === 'closed') {
    return Promise.reject(new DOMException('The transport is closed', 'InvalidStateError'));
  }
  return state.readyPromise.then(
    function () {
      return snapshot();
    },
    function () {
      throw new DOMException('The transport is closed', 'InvalidStateError');
    },
  );
};
function setLength(target: object, key: string, length: number): void {
  var fn = (target as Record<string, unknown>)[key] as { length?: number } | undefined;
  if (fn !== undefined) {
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }
}
setLength(WebTransport.prototype, 'close', 0);
setLength(WebTransport.prototype, 'createBidirectionalStream', 0);
setLength(WebTransport.prototype, 'createUnidirectionalStream', 0);
setLength(WebTransport.prototype, 'getStats', 0);
setLength(WebTransport.prototype, 'createSendGroup', 0);
setLength(WebTransport.prototype, 'exportKeyingMaterial', 3);
Object.defineProperty(WebTransport, 'length', { value: 1, configurable: true });
Object.defineProperty(WebTransport, 'prototype', { writable: false, configurable: false });
Object.defineProperty(WebTransport.prototype['getStats'] as object, 'name', {
  value: 'getStats',
  configurable: true,
});
var transportAttr = function (get: (state: TransportState) => unknown): PropertyDescriptor {
  return {
    get: function (this: unknown) {
      var state = (this as { __zipWebTransport?: TransportState }).__zipWebTransport;
      if (state === undefined) {
        throw new TypeError('Illegal invocation');
      }
      return get(state);
    },
    enumerable: true,
    configurable: true,
  };
};
if (typeof WebTransport.prototype['exportKeyingMaterial'] !== 'function') {
  WebTransport.prototype['exportKeyingMaterial'] = function () {
    return Promise.reject(new DOMException('Not supported', 'NotSupportedError'));
  };
}
var protoAttributes: Record<string, (state: TransportState) => unknown> = {
  ready: function (state) {
    return state.readyPromise;
  },
  closed: function (state) {
    return state.closedPromise;
  },
  draining: function (state) {
    return state.drainingPromise;
  },
  protocol: function (state) {
    return state.protocol;
  },
  reliability: function (state) {
    return state.reliability;
  },
  congestionControl: function (state) {
    return state.congestionControl;
  },
  responseHeaders: function (state) {
    return state.responseHeaders;
  },
  datagrams: function (state) {
    return state.datagrams;
  },
  incomingBidirectionalStreams: function (state) {
    return (state as unknown as { incomingBiStream?: unknown }).incomingBiStream;
  },
  incomingUnidirectionalStreams: function (state) {
    return (state as unknown as { incomingUniStream?: unknown }).incomingUniStream;
  },
  anticipatedConcurrentIncomingUnidirectionalStreams: function (state) {
    return state.anticipatedUni;
  },
  anticipatedConcurrentIncomingBidirectionalStreams: function (state) {
    return state.anticipatedBidi;
  },
};
var attributeNames = Object.keys(protoAttributes);
for (var attributeIndex = 0; attributeIndex < attributeNames.length; attributeIndex += 1) {
  var attributeName = attributeNames[attributeIndex]!;
  var existingDescriptor = Object.getOwnPropertyDescriptor(WebTransport.prototype, attributeName);
  if (existingDescriptor === undefined) {
    Object.defineProperty(
      WebTransport.prototype,
      attributeName,
      transportAttr(protoAttributes[attributeName]!),
    );
  } else if (existingDescriptor.get !== undefined) {
    Object.defineProperty(WebTransport.prototype, attributeName, {
      get: existingDescriptor.get,
      set: existingDescriptor.set,
      enumerable: true,
      configurable: true,
    });
  }
}
installHandler(WebTransport.prototype, 'onerror');
installHandler(WebTransport.prototype, 'onclose');
Object.defineProperty(globalThis, 'WebTransport', {
  value: WebTransport,
  writable: true,
  configurable: true,
});
installEventHook();
(zipHost as unknown as Record<string, unknown>)['__zipEnsureWebTransportClasses'] = ensureClasses;
if (typeof (globalThis as unknown as { WritableStream?: unknown }).WritableStream === 'function') {
  ensureClasses();
}
