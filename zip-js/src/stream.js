// The minimal `ReadableStream` that response bodies use.
//
// Installed once per realm by `zip_js::net::install`, before the network
// classes. It covers what a page does with a body: an underlying source with
// `start`, `pull` and `cancel`, the controller with `enqueue`, `close` and
// `error`, a default reader and a BYOB reader, each with `read`, `cancel`,
// `releaseLock` and `closed`. A chunk is a `Uint8Array`; a value of another
// type is passed to the page as it was enqueued, as the standard says.
(function () {
  'use strict';

  if (globalThis.__zipStreamClasses === true) {
    return;
  }
  globalThis.__zipStreamClasses = true;

  var STREAMS = new WeakMap();
  var READERS = new WeakMap();

  function stateOf(stream) {
    var state = STREAMS.get(stream);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function readerState(reader) {
    var state = READERS.get(reader);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function domException(message, name) {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, name);
    }
    var fallback = new Error(message);
    fallback.name = name;
    return fallback;
  }

  // Copies the next queued chunk into a BYOB view and returns the filled part
  // of that view. Bytes that do not fit stay at the front of the queue.
  function byobDeliver(state, view) {
    var target = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    var chunk = state.queue.shift();
    var bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    var count = Math.min(bytes.length, target.length);
    target.set(bytes.subarray(0, count));
    if (count < bytes.length) {
      state.queue.unshift(bytes.subarray(count));
    }
    return { value: new Uint8Array(view.buffer, view.byteOffset, count), done: false };
  }

  // Resolves the reader that waits for the next chunk, or rejects it when the
  // stream errored.
  function settle(state) {
    if (state.errored) {
      var reason = state.error;
      var waiters = state.waiters;
      state.waiters = [];
      for (var index = 0; index < waiters.length; index++) {
        waiters[index].reject(reason);
      }
      return;
    }
    if (state.queue.length > 0) {
      while (state.waiters.length > 0 && state.queue.length > 0) {
        var waiter = state.waiters.shift();
        if (waiter.view === undefined) {
          waiter.resolve({ value: state.queue.shift(), done: false });
        } else {
          waiter.resolve(byobDeliver(state, waiter.view));
        }
      }
      return;
    }
    if (state.closed) {
      while (state.waiters.length > 0) {
        var done = state.waiters.shift();
        if (done.view === undefined) {
          done.resolve({ value: undefined, done: true });
        } else {
          done.resolve({
            value: new Uint8Array(done.view.buffer, done.view.byteOffset, 0),
            done: true
          });
        }
      }
    }
  }

  function pull(state) {
    if (state.pulling || state.closed || state.errored) {
      return;
    }
    if (typeof state.source.pull !== 'function') {
      return;
    }
    state.pulling = true;
    var result;
    try {
      result = state.source.pull(state.controller);
    } catch (error) {
      state.pulling = false;
      state.controller.error(error);
      return;
    }
    if (result !== null && result !== undefined &&
        typeof result.then === 'function') {
      result.then(function () {
        state.pulling = false;
        pull(state);
      }, function (error) {
        state.pulling = false;
        state.controller.error(error);
      });
    } else {
      state.pulling = false;
    }
  }

  function readFrom(state) {
    if (state.errored) {
      return Promise.reject(state.error);
    }
    if (state.queue.length > 0) {
      return Promise.resolve({ value: state.queue.shift(), done: false });
    }
    if (state.closed) {
      return Promise.resolve({ value: undefined, done: true });
    }
    var promise = new Promise(function (resolve, reject) {
      state.waiters.push({ resolve: resolve, reject: reject });
    });
    pull(state);
    return promise;
  }

  function byobRead(state, view) {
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
      return Promise.resolve({
        value: new Uint8Array(view.buffer, view.byteOffset, 0),
        done: true
      });
    }
    var promise = new Promise(function (resolve, reject) {
      state.waiters.push({ resolve: resolve, reject: reject, view: view });
    });
    pull(state);
    return promise;
  }

  function ReadableStream(source, strategy) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'ReadableStream': use 'new'");
    }
    if (source !== undefined && (source === null || typeof source !== 'object')) {
      throw new TypeError('The underlying source is not an object');
    }
    var state = {
      source: source === undefined ? {} : source,
      queue: [],
      waiters: [],
      closed: false,
      errored: false,
      error: undefined,
      closeWaiters: [],
      pulling: false,
      reader: null,
      controller: null
    };
    STREAMS.set(this, state);
    state.controller = {
      enqueue: function (chunk) {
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
          watchers[index].resolve(undefined);
        }
        settle(state);
      },
      error: function (reason) {
        if (state.closed || state.errored) {
          return;
        }
        state.errored = true;
        state.error = reason === undefined
          ? domException('The stream was errored', 'AbortError') : reason;
        var watchers = state.closeWaiters;
        state.closeWaiters = [];
        for (var index = 0; index < watchers.length; index++) {
          watchers[index].reject(state.error);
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

  function makeReader(stream, state, prototype) {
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

  ReadableStream.prototype.getReader = function getReader(options) {
    var state = stateOf(this);
    var mode = options === undefined || options === null ? undefined : options.mode;
    if (mode === undefined) {
      return makeReader(this, state, READER);
    }
    if (mode === 'byob') {
      return makeReader(this, state, BYOB_READER);
    }
    throw new TypeError("The reader mode is not 'byob' or undefined");
  };

  Object.defineProperty(ReadableStream.prototype, 'locked', {
    get: function () {
      return stateOf(this).reader !== null;
    },
    configurable: true
  });

  function cancelStream(state, reason) {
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

  ReadableStream.prototype.cancel = function cancel(reason) {
    var state = stateOf(this);
    if (state.reader !== null) {
      return Promise.reject(new TypeError('The stream is locked'));
    }
    return cancelStream(state, reason);
  };

  function defineReaderMethod(prototype, name, method) {
    Object.defineProperty(prototype, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }

  function defineReaderPrototype(prototype, tag, withView) {
    defineReaderMethod(prototype, 'read', withView
      ? function read(view) {
          var state = readerState(this);
          return byobRead(state.state, view);
        }
      : function read() {
          var state = readerState(this);
          return readFrom(state.state);
        });
    defineReaderMethod(prototype, 'cancel', function cancel(reason) {
      var entry = readerState(this);
      return cancelStream(entry.state, reason);
    });
    defineReaderMethod(prototype, 'releaseLock', function releaseLock() {
      var entry = readerState(this);
      if (entry.state.reader === entry.reader) {
        entry.state.reader = null;
      }
    });
    Object.defineProperty(prototype, 'closed', {
      get: function () {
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

  globalThis.ReadableStream = ReadableStream;
  globalThis.ReadableStreamDefaultReader = ReadableStreamDefaultReader;
  globalThis.ReadableStreamBYOBReader = ReadableStreamBYOBReader;
})();
