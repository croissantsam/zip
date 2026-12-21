  function stateOf(stream: object): ReadableState {
    var state = STREAMS.get(stream);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function readerState(reader: object): ReaderEntry {
    var state = READERS.get(reader);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  // A read result carries an own `then` set to undefined so that a page
  // setting Object.prototype.then cannot turn a result into a thenable.
  function iterResult(value: unknown, done: boolean) {
    var result = { value: value, done: done };
    Object.defineProperty(result, 'then', {
      value: undefined, writable: true, configurable: true
    });
    return result;
  }

  function domException(message: string, name: string) {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, name);
    }
    var fallback = new Error(message);
    fallback.name = name;
    return fallback;
  }

  // Copies the next queued chunk into a BYOB view and returns the filled part
  // of that view. Bytes that do not fit stay at the front of the queue.
  function byobDeliver(state: ReadableState, view: StreamView) {
    var target = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    var chunk = state.queue.shift();
    var bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBufferLike);
    var count = Math.min(bytes.length, target.length);
    target.set(bytes.subarray(0, count));
    if (count < bytes.length) {
      state.queue.unshift(bytes.subarray(count));
    }
    return iterResult(new Uint8Array(view.buffer, view.byteOffset, count), false);
  }

  // Resolves the reader that waits for the next chunk, or rejects it when the
  // stream errored.
  function settle(state: ReadableState) {
    if (state.errored) {
      var reason = state.error;
      var waiters = state.waiters;
      state.waiters = [];
      for (var index = 0; index < waiters.length; index++) {
        waiters[index]!.reject(reason);
      }
      return;
    }
    if (state.queue.length > 0) {
      while (state.waiters.length > 0 && state.queue.length > 0) {
        var waiter = state.waiters.shift()!;
        if (waiter.view === undefined) {
          waiter.resolve(iterResult(state.queue.shift(), false));
        } else {
          waiter.resolve(byobDeliver(state, waiter.view));
        }
      }
      return;
    }
    if (state.closed) {
      while (state.waiters.length > 0) {
        var done = state.waiters.shift()!;
        if (done.view === undefined) {
          done.resolve(iterResult(undefined, true));
        } else {
          done.resolve(iterResult(
            new Uint8Array(done.view.buffer, done.view.byteOffset, 0), true));
        }
      }
    }
  }

  function pull(state: ReadableState) {
    if (state.pulling || state.closed || state.errored) {
      return;
    }
    if (typeof state.source.pull !== 'function') {
      return;
    }
    state.pulling = true;
    var result: unknown;
    try {
      result = state.source.pull(state.controller);
    } catch (error) {
      state.pulling = false;
      state.controller.error(error);
      return;
    }
    if (result !== null && result !== undefined &&
        typeof (result as { then?: unknown }).then === 'function') {
      (result as { then: (ok: () => void, fail: (error: unknown) => void) => void }).then(function () {
        state.pulling = false;
        pull(state);
      }, function (error: unknown) {
        state.pulling = false;
        state.controller.error(error);
      });
    } else {
      state.pulling = false;
    }
  }

  function readFrom(state: ReadableState): Promise<unknown> {
    state.disturbed = true;
    if (state.errored) {
      return Promise.reject(state.error);
    }
    if (state.queue.length > 0) {
      return Promise.resolve(iterResult(state.queue.shift(), false));
    }
    if (state.closed) {
      return Promise.resolve(iterResult(undefined, true));
    }
    var promise = new Promise(function (resolve, reject) {
      state.waiters.push({ resolve: resolve, reject: reject });
    });
    pull(state);
    return promise;
  }

  function byobRead(state: ReadableState, view: StreamView): Promise<unknown> {
    state.disturbed = true;
    if (!ArrayBuffer.isView(view)) {
      return Promise.reject(new TypeError('The view is not an ArrayBufferView'));
    }
    if (view.byteLength === 0) {
      return Promise.reject(new TypeError('The view has zero length'));
    }
    if (state.errored) {
      return Promise.reject(state.error);
    }
    if (state.queue.length > 0) {
      return Promise.resolve(byobDeliver(state, view));
    }
    if (state.closed) {
      return Promise.resolve(iterResult(
        new Uint8Array(view.buffer, view.byteOffset, 0), true));
    }
    var promise = new Promise(function (resolve, reject) {
      state.waiters.push({ resolve: resolve, reject: reject, view: view });
    });
    pull(state);
    return promise;
  }

  function ReadableStream(this: object, source?: UnderlyingSource, strategy?: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'ReadableStream': use 'new'");
    }
    if (source !== undefined && (source === null || typeof source !== 'object')) {
      throw new TypeError('The underlying source is not an object');
    }
    var state: ReadableState = {
      source: (source === undefined ? {} : source) as UnderlyingSource,
      queue: [],
      waiters: [],
      closed: false,
      errored: false,
      error: undefined,
      closeWaiters: [],
      pulling: false,
      reader: null,
      controller: null as unknown as StreamController,
      disturbed: false
    };
    STREAMS.set(this as object, state);
    state.controller = {
      enqueue: function (chunk: unknown) {
        if (state.closed || state.errored) {
          throw new TypeError('The stream is closed');
        }
        state.queue.push(chunk);
        settle(state);
      },
      close: function () {
        if (state.closed || state.errored) {
          return;
        }
        state.closed = true;
        var watchers = state.closeWaiters;
        state.closeWaiters = [];
        for (var index = 0; index < watchers.length; index++) {
          watchers[index]!.resolve(undefined);
        }
        settle(state);
      },
      error: function (reason?: unknown) {
        if (state.closed || state.errored) {
          return;
        }
        state.errored = true;
        state.error = reason === undefined
          ? domException('The stream was errored', 'AbortError') : reason;
        var watchers = state.closeWaiters;
        state.closeWaiters = [];
        for (var index = 0; index < watchers.length; index++) {
          watchers[index]!.reject(state.error);
        }
        settle(state);
      },
      get desiredSize() {
        if (state.closed || state.errored) {
          return 0;
        }
        return 1;
      }
    };
    if (typeof state.source.start === 'function') {
      try {
        state.source.start(state.controller);
      } catch (error) {
        state.controller.error(error);
      }
    }
  }

  function ReadableStreamDefaultReader() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'ReadableStreamDefaultReader': use 'new'");
    }
  }

  function ReadableStreamBYOBReader() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': use 'new'");
    }
  }

  var READER = ReadableStreamDefaultReader.prototype;
  var BYOB_READER = ReadableStreamBYOBReader.prototype;

  function makeReader(stream: object, state: ReadableState, prototype: object) {
    if (state.reader !== null) {
      throw new TypeError('The stream is locked to another reader');
    }
    var reader = Object.create(prototype);
    var closed = new Promise(function (resolve, reject) {
      if (state.errored) {
        reject(state.error);
      } else if (state.closed) {
        resolve(undefined);
      } else {
        state.closeWaiters.push({ resolve: resolve, reject: reject });
      }
    });
    READERS.set(reader, { stream: stream, state: state, closed: closed, reader: reader });
    state.reader = reader;
    return reader;
  }

  ReadableStream.prototype.getReader = function getReader(this: ReadableStreamLike, options?: unknown) {
    var state = stateOf(this);
    var mode = options === undefined || options === null ? undefined : (options as { mode?: unknown }).mode;
    if (mode === undefined) {
      return makeReader(this, state, READER);
    }
    if (mode === 'byob') {
      return makeReader(this, state, BYOB_READER);
    }
    throw new TypeError("The reader mode is not 'byob' or undefined");
  };

  Object.defineProperty(ReadableStream.prototype, 'locked', {
    get: function (this: object) {
      return stateOf(this).reader !== null;
    },
    configurable: true
  });

  function cancelStream(state: ReadableState, reason: unknown): Promise<unknown> {
    state.disturbed = true;
    if (!state.closed && !state.errored) {
      state.closed = true;
      settle(state);
      if (typeof state.source.cancel === 'function') {
        try {
          return Promise.resolve(state.source.cancel(reason));
        } catch (error) {
          return Promise.reject(error);
        }
      }
    }
    return Promise.resolve(undefined);
  }

  ReadableStream.prototype.cancel = function cancel(this: ReadableStreamLike, reason?: unknown) {
    var state = stateOf(this);
    if (state.reader !== null) {
      return Promise.reject(new TypeError('The stream is locked'));
    }
    return cancelStream(state, reason);
  };

  function defineReaderMethod(prototype: object, name: string, method: unknown) {
    Object.defineProperty(prototype, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }

  function defineReaderPrototype(prototype: object, tag: string, withView: boolean) {
    defineReaderMethod(prototype, 'read', withView
      ? function read(this: object, view: StreamView) {
          var state = readerState(this);
          return byobRead(state.state, view);
        }
      : function read(this: object) {
          var state = readerState(this);
          return readFrom(state.state);
        });
    defineReaderMethod(prototype, 'cancel', function cancel(this: object, reason?: unknown) {
      var entry = readerState(this);
      return cancelStream(entry.state, reason);
    });
    defineReaderMethod(prototype, 'releaseLock', function releaseLock(this: object) {
      var entry = readerState(this);
      if (entry.state.reader === entry.reader) {
        entry.state.reader = null;
      }
    });
    Object.defineProperty(prototype, 'closed', {
      get: function (this: object) {
        return readerState(this).closed;
      },
      configurable: true
    });
    Object.defineProperty(prototype, Symbol.toStringTag, {
      value: tag,
      configurable: true
    });
  }

  defineReaderPrototype(READER, 'ReadableStreamDefaultReader', false);
  defineReaderPrototype(BYOB_READER, 'ReadableStreamBYOBReader', true);
  Object.defineProperty(ReadableStream.prototype, Symbol.toStringTag, {
    value: 'ReadableStream',
    configurable: true
  });

  (globalThis as unknown as {
    __zipReadableDisturbed: (stream: object) => boolean;
  }).__zipReadableDisturbed = function (stream: object) {
    var state = STREAMS.get(stream);
    return state !== undefined && state.disturbed === true;
  };

  // Copies a chunk the way structured clone does for the second branch of a
  // tee: buffers and views get fresh storage with the same type and offset.
  function cloneChunk(chunk: unknown): unknown {
    if (chunk instanceof ArrayBuffer) {
      return chunk.slice(0);
    }
    if (ArrayBuffer.isView(chunk)) {
      var copy = chunk.buffer.slice(0);
      if (chunk instanceof DataView) {
        return new DataView(copy, chunk.byteOffset, chunk.byteLength);
      }
      return new ((chunk as unknown as { constructor: new (buffer: ArrayBufferLike, byteOffset: number, length: number) => ArrayBufferView }).constructor)(copy, chunk.byteOffset, (chunk as unknown as { length: number }).length);
    }
    return chunk;
  }

  // Splits the stream into two branches that receive the same chunks.
  ReadableStream.prototype.tee = function tee(this: ReadableStreamLike) {
    var state = stateOf(this);
    if (state.reader !== null) {
      throw new TypeError('The stream is locked');
    }
    var controllers: (StreamController | null)[] = [null, null];
    var cancelled = [false, false];
    var reader = this.getReader();
    function branch(index: number) {
      return new (ReadableStream as unknown as new (source?: UnderlyingSource, strategy?: unknown) => object)({
        start: function (controller) { controllers[index] = controller; },
        cancel: function (reason: unknown) {
          cancelled[index] = true;
          if (cancelled[0] && cancelled[1]) {
            return reader.cancel(reason);
          }
          return undefined;
        }
      });
    }
    var first = branch(0);
    var second = branch(1);
    function pump() {
      reader.read().then(function (result) {
        if (result.done) {
          controllers[0]!.close();
          controllers[1]!.close();
          return;
        }
        if (!cancelled[0]) {
          try {
            controllers[0]!.enqueue(result.value);
          } catch (error) {}
        }
        if (!cancelled[1]) {
          try {
            controllers[1]!.enqueue(cloneChunk(result.value));
          } catch (error) {}
        }
        if (cancelled[0] && cancelled[1]) {
          return;
        }
        pump();
      }, function (error: unknown) {
        controllers[0]!.error(error);
        controllers[1]!.error(error);
      });
    }
    pump();
    return [first, second];
  };

  interface PipeWriter {
    releaseLock(): void;
    close(): Promise<void>;
    abort(reason: unknown): Promise<void>;
    write(chunk: unknown): Promise<void>;
  }
  interface PipeDestination {
    locked: boolean;
    getWriter(): PipeWriter;
    abort(reason: unknown): Promise<void>;
  }
  interface PipeSignal {
    aborted: boolean;
    reason: unknown;
  }
  interface PipeOptions {
    signal?: PipeSignal;
    preventAbort?: boolean;
    preventCancel?: boolean;
    preventClose?: boolean;
  }
  ReadableStream.prototype.pipeTo = function pipeTo(this: ReadableStreamLike, destination: PipeDestination, options?: PipeOptions) {
    var sourceState = stateOf(this);
    if (sourceState.reader !== null) {
      return Promise.reject(new TypeError('The stream is locked'));
    }
    if (!(destination instanceof WritableStream)) {
      return Promise.reject(new TypeError('The destination is not a WritableStream'));
    }
    if (destination.locked) {
      return Promise.reject(new TypeError('The destination is locked'));
    }
    var signal = options !== undefined && options !== null ? options.signal : undefined;
    var preventAbort = options !== undefined && options !== null && options.preventAbort === true;
    var preventCancel = options !== undefined && options !== null && options.preventCancel === true;
    var preventClose = options !== undefined && options !== null && options.preventClose === true;
    var reader = this.getReader();
    var writer = destination.getWriter();
    var aborted = false;
    var unlisten: (() => void) | null = null;
    if (signal !== undefined) {
      if (signal.aborted) {
        reader.releaseLock();
        writer.releaseLock();
        return Promise.reject(signal.reason);
      }
      unlisten = globalThis.__zipAddAbortAlgorithm(signal, function (this: ReadableStreamLike) {
        aborted = true;
        if (!preventAbort) {
          destination.abort(signal!.reason).catch(function () {});
        }
        if (!preventCancel) {
          this.cancel(signal!.reason).catch(function () {});
        }
      }.bind(this)) as () => void;
    }
    function cleanup() {
      if (unlisten !== null) {
        unlisten();
        unlisten = null;
      }
    }
    function step(): Promise<unknown> {
      return reader.read().then(function (result) {
        if (result.done) {
          if (preventClose) {
            writer.releaseLock();
            cleanup();
            return undefined;
          }
          return writer.close().then(function () {
            writer.releaseLock();
            cleanup();
            return undefined;
          });
        }
        return writer.write(result.value).then(step, function (error: unknown) {
          cleanup();
          if (!preventCancel) {
            reader.cancel(error).catch(function () {});
          }
          throw error;
        });
      }, function (error: unknown) {
        cleanup();
        if (!preventAbort) {
          return writer.abort(error).then(function () {
            writer.releaseLock();
            throw error;
          }, function () {
            writer.releaseLock();
            throw error;
          });
        }
        writer.releaseLock();
        throw error;
      });
    }
    return step().then(function () {
      if (aborted) {
        throw signal!.reason;
      }
    });
  };

  ReadableStream.prototype.pipeThrough = function pipeThrough(this: ReadableStreamLike, transform: unknown, options?: PipeOptions) {
    if (transform === null || typeof transform !== 'object' ||
        (transform as { readable?: unknown }).readable === undefined ||
        (transform as { writable?: unknown }).writable === undefined) {
      throw new TypeError('The transform is not a TransformStream');
    }
    var source = this;
    var pipe = source.pipeTo((transform as { writable: PipeDestination }).writable, options);
    pipe.catch(function (error: unknown) {
      try {
        if ((transform as { readable?: { cancel?: (reason: unknown) => unknown } }).readable && typeof (transform as { readable?: { cancel?: unknown } }).readable!.cancel === 'function') {
          (transform as { readable: { cancel: (reason: unknown) => unknown } }).readable.cancel(error);
        }
      } catch (ignored) {}
    });
    return (transform as { readable: unknown }).readable;
  };

