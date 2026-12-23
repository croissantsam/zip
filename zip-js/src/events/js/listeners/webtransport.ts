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
import type { EventLike } from './types';
import type {
  CloseInfo,
  ListenerController,
  StreamEntry,
  TransportState,
} from './webtransport-types';
import {
  STATES,
  assignSendGroup,
  bufferedDatagrams,
  bytesToLatin1,
  closeDatagrams,
  closeIncoming,
  datagramMaxAge,
  domSyntaxError,
  ensureClasses,
  ensureEntry,
  failSession,
  headersToText,
  hostFunction,
  makeBidi,
  makeWriter,
  parseHeaderList,
  parseStreamCount,
  parseStreamOptions,
  sendCommand,
  sendOrderValue,
  sessionError,
  stateOf,
  toBytes,
  validateSendGroup,
} from './webtransport-state';
import { installEventHook } from './webtransport-events';

export { WebTransportError } from './webtransport-state';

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
    void Promise.resolve().then(function () {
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
    void Promise.resolve().then(function () {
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
  var group = Object.create(ensureClasses().group.prototype) as Record<string, unknown>;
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
      new (Event as unknown as new (type: string) => EventLike)('close'),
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
  dispatchEvent.call(
    state.self,
    new (Event as unknown as new (type: string) => EventLike)('close'),
  );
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
    var attributeDescriptor: PropertyDescriptor = {
      get: existingDescriptor.get,
      enumerable: true,
      configurable: true,
    };
    if (existingDescriptor.set !== undefined) attributeDescriptor.set = existingDescriptor.set;
    Object.defineProperty(WebTransport.prototype, attributeName, attributeDescriptor);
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
