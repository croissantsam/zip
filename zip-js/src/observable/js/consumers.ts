  function observablePromise(options, run) {
    var resolvePromise;
    var rejectPromise;
    var promise = new Promise(function (resolve, reject) {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    var given = isObject(options) ? options.signal : undefined;
    var signal = given instanceof ABORT_SIGNAL ? given : undefined;
    if (signal !== undefined && signal.aborted) {
      rejectPromise(signal.reason);
      return promise;
    }
    if (signal !== undefined) {
      signal.addEventListener('abort', function () {
        rejectPromise(signal.reason);
      });
    }
    run(resolvePromise, rejectPromise, signal);
    return promise;
  }

  function toArray(options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var values = [];
      var settled = false;
      function settle(action, value) {
        if (settled) return;
        settled = true;
        action(value);
      }
      source.subscribe({
        next: function (value) { values.push(value); },
        error: function (thrown) { settle(reject, thrown); },
        complete: function () { settle(resolve, values); }
      }, { signal: signal });
    });
  }

  function forEach(callback, options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      function stop(thrown) {
        if (closed) return;
        closed = true;
        if (thrown !== undefined) reject(thrown);
        else resolve(undefined);
        controller.abort();
      }
      source.subscribe({
        next: function (value) {
          try {
            callback(value, index);
          } catch (thrown) {
            // The abort reason carries the thrown value, so the source sees
            // why its subscription ended.
            controller.abort(thrown);
            stop(thrown);
            return;
          }
          index += 1;
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () { if (!closed) { closed = true; resolve(undefined); } }
      }, { signal: inner });
    });
  }

  function every(predicate, options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe({
        next: function (value) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) { closed = true; reject(thrown); }
            controller.abort();
            return;
          }
          index += 1;
          if (!passed && !closed) {
            closed = true;
            resolve(false);
            controller.abort();
          }
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () { if (!closed) { closed = true; resolve(true); } }
      }, { signal: inner });
    });
  }

  function some(predicate, options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe({
        next: function (value) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) { closed = true; reject(thrown); }
            controller.abort();
            return;
          }
          index += 1;
          if (passed && !closed) {
            closed = true;
            resolve(true);
            controller.abort();
          }
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () { if (!closed) { closed = true; resolve(false); } }
      }, { signal: inner });
    });
  }

  function find(predicate, options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe({
        next: function (value) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) { closed = true; reject(thrown); }
            controller.abort();
            return;
          }
          index += 1;
          if (passed && !closed) {
            closed = true;
            resolve(value);
            controller.abort();
          }
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () { if (!closed) { closed = true; resolve(undefined); } }
      }, { signal: inner });
    });
  }

  function first(options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe({
        next: function (value) {
          if (closed) return;
          closed = true;
          resolve(value);
          controller.abort();
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () {
          if (closed) return;
          closed = true;
          reject(new RangeError('No values in the source Observable'));
        }
      }, { signal: inner });
    });
  }

  function last(options) {
    var source = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var closed = false;
      var seen = false;
      var value;
      source.subscribe({
        next: function (next) { seen = true; value = next; },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () {
          if (closed) return;
          closed = true;
          if (seen) resolve(value);
          else reject(new RangeError('No values in the source Observable'));
        }
      }, { signal: signal });
    });
  }

  function reduce(callback, initial) {
    var source = this;
    var hasInitial = arguments.length >= 2;
    var options = arguments.length >= 3 ? arguments[2] : undefined;
    return observablePromise(options, function (resolve, reject, signal) {
      var accumulator = initial;
      var hasValue = hasInitial;
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe({
        next: function (value) {
          if (!hasValue) {
            accumulator = value;
            hasValue = true;
            index += 1;
            return;
          }
          try {
            accumulator = callback(accumulator, value, index);
          } catch (thrown) {
            // Closing the source runs its teardowns before its producer pushes
            // another value.
            controller.abort(thrown);
            if (!closed) { closed = true; reject(thrown); }
            return;
          }
          index += 1;
        },
        error: function (thrown) { if (!closed) { closed = true; reject(thrown); } },
        complete: function () {
          if (closed) return;
          closed = true;
          if (!hasValue) {
            reject(new TypeError('The source Observable is empty and no initial value was given'));
            return;
          }
          resolve(accumulator);
        }
      }, { signal: inner });
    });
  }

