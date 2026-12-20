  function forwarding(subscriber) {
    return {
      next: function (value) { Subscriber.prototype.next.call(subscriber, value); },
      error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
      complete: function () { Subscriber.prototype.complete.call(subscriber); }
    };
  }

  // A dependent signal of the given signals, so an abort of any of them stops
  // the subscription.
  function dependentSignal(signals) {
    var list = [];
    for (var index = 0; index < signals.length; index += 1) {
      if (signals[index] instanceof ABORT_SIGNAL) list.push(signals[index]);
    }
    if (list.length === 0) return undefined;
    if (list.length === 1) return list[0];
    return ABORT_SIGNAL.any(list);
  }

  function operator(observable, initializer) {
    var result = Object.create(Observable.prototype);
    OBSERVABLES.set(result, { initializer: initializer.bind(undefined, observable), weak: null });
    return result;
  }

  function map(source, mapper) {
    return operator(source, function (observable, subscriber) {
      var index = 0;
      observable.subscribe({
        next: function (value) {
          var mapped;
          try {
            mapped = mapper(value, index);
          } catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          Subscriber.prototype.next.call(subscriber, mapped);
        },
        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: dependentSignal([subscriberState(subscriber).controller.signal]) });
    });
  }

  function filter(source, predicate) {
    return operator(source, function (observable, subscriber) {
      var index = 0;
      observable.subscribe({
        next: function (value) {
          var matches;
          try {
            matches = predicate(value, index);
          } catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          if (matches) Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: dependentSignal([subscriberState(subscriber).controller.signal]) });
    });
  }

  function take(source, amount) {
    return operator(source, function (observable, subscriber) {
      var remaining = Number(amount);
      if (remaining < 0) remaining += 18446744073709551616;
      if (remaining === 0) {
        Subscriber.prototype.complete.call(subscriber);
        return;
      }
      observable.subscribe({
        next: function (value) {
          if (remaining === 0) return;
          Subscriber.prototype.next.call(subscriber, value);
          remaining -= 1;
          if (remaining === 0) Subscriber.prototype.complete.call(subscriber);
        },
        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: dependentSignal([subscriberState(subscriber).controller.signal]) });
    });
  }

  function drop(source, amount) {
    return operator(source, function (observable, subscriber) {
      // A negative count wraps to the maximum of an unsigned 64 bit integer,
      // so it drops nothing, as WebIDL converts it.
      var remaining = Number(amount);
      if (remaining < 0) remaining += 18446744073709551616;
      observable.subscribe({
        next: function (value) {
          if (remaining > 0) { remaining -= 1; return; }
          Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: dependentSignal([subscriberState(subscriber).controller.signal]) });
    });
  }

  function takeUntil(source, value) {
    return operator(source, function (observable, subscriber) {
      var signal = subscriberState(subscriber).controller.signal;
      Subscriber.prototype.addTeardown.call(subscriber, function () {
        // Closing the subscriber already stopped the notifier: it shares the
        // signal of the subscriber.
      });
      var notifier = Observable.from(value);
      notifier.subscribe({
        next: function () { Subscriber.prototype.complete.call(subscriber); },
        // The error of the notifier completes the result, and no handler of the
        // result sees it. A later error reaches the window, because the
        // notifier subscription is closed by then.
        error: function () { Subscriber.prototype.complete.call(subscriber); },
        // A notifier that completes leaves the result mirroring the source.
        complete: function () {}
      }, { signal: dependentSignal([signal]) });
      if (!subscriberState(subscriber).active) return;
      observable.subscribe({
        next: function (item) { Subscriber.prototype.next.call(subscriber, item); },
        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: dependentSignal([signal]) });
    });
  }

  Observable.prototype.map = function (mapper) {
    return map(this, mapper);
  };

  Observable.prototype.filter = function (predicate) {
    return filter(this, predicate);
  };

  Observable.prototype.take = function (amount) {
    return take(this, amount);
  };

  Observable.prototype.drop = function (amount) {
    return drop(this, amount);
  };

  function catchErrors(source, callback) {
    return operator(source, function (observable, subscriber) {
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      observable.subscribe({
        next: function (value) { Subscriber.prototype.next.call(subscriber, value); },
        error: function (thrown) {
          var replacement;
          try {
            replacement = callback(thrown);
          } catch (error) {
            Subscriber.prototype.error.call(subscriber, error);
            return;
          }
          var observableAgain;
          try {
            observableAgain = Observable.from(replacement);
          } catch (error) {
            Subscriber.prototype.error.call(subscriber, error);
            return;
          }
          observableAgain.subscribe({
            next: function (value) { Subscriber.prototype.next.call(subscriber, value); },
            error: function (next) { Subscriber.prototype.error.call(subscriber, next); },
            complete: function () { Subscriber.prototype.complete.call(subscriber); }
          }, { signal: signal });
        },
        complete: function () { Subscriber.prototype.complete.call(subscriber); }
      }, { signal: signal });
    });
  }

  Observable.prototype.catch = function (callback) {
    return catchErrors(this, callback);
  };

  Observable.prototype.finally = function (callback) {
    var source = this;
    return operator(source, function (observable, subscriber) {
      var finished = false;
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      // A throw in the handler is reported to the window, and the source
      // completion or error still goes through.
      function finish() {
        if (finished) return;
        finished = true;
        try {
          callback();
        } catch (thrown) {
          report(thrown);
        }
      }
      // A consumer that aborts the subscription still runs the callback. The
      // teardown closes the inner subscription first, so the teardown of the
      // source runs before this handler.
      Subscriber.prototype.addTeardown.call(subscriber, finish);
      observable.subscribe({
        next: function (value) { Subscriber.prototype.next.call(subscriber, value); },
        error: function (thrown) {
          finish();
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          finish();
          Subscriber.prototype.complete.call(subscriber);
        }
      }, { signal: signal });
    });
  };

  // The promise operators share this shape: reject on an aborted signal, on an
  // error, and settle on the completion. An aborted signal rejects the promise
  // before the subscription starts, so its handler runs first.
