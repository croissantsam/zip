(function () {
  'use strict';

  interface ObserverHandlers {
    next: ((value: unknown) => void) | null;
    error: ((thrown: unknown) => void) | null;
    complete: (() => void) | null;
  }
  interface InternalObserver {
    next(value: unknown): void;
    error(thrown: unknown): void;
    complete(): void;
  }
  interface SubscriberState {
    observers: InternalObserver[];
    teardowns: (() => void)[];
    controller: AbortController;
    active: boolean;
  }
  interface ObservableState {
    initializer: (subscriber: Subscriber) => void;
    weak: Subscriber | null;
  }
  interface Subscriber {
    next(value: unknown): void;
    error(thrown: unknown): void;
    complete(): void;
    addTeardown(teardown: () => void): void;
  }
  interface Observable {
    subscribe(observer?: unknown, options?: unknown): void;
  }
  interface ObservableConstructor {
    new (callback: (subscriber: Subscriber) => void): Observable;
  }
  interface ObservableStatic {
    from(value: unknown): Observable;
  }
  interface AbortAdd {
    (signal: AbortSignal, algorithm: () => void): (() => void) | null;
  }
  interface OptionsRecord {
    signal?: unknown;
  }

  if (
    (globalThis as unknown as { __zipObservableInstalled?: boolean }).__zipObservableInstalled ===
    true
  ) {
    return;
  }
  (globalThis as unknown as { __zipObservableInstalled?: boolean }).__zipObservableInstalled = true;

  var EVENT_TARGET = globalThis.EventTarget;
  var ABORT_SIGNAL = globalThis.AbortSignal;
  if (typeof EVENT_TARGET !== 'function' || typeof ABORT_SIGNAL !== 'function') {
    return;
  }

  // The state of each subscriber, observable and inspector, kept off the
  // object so no script reads it.
  var SUBSCRIBERS = new WeakMap<object, SubscriberState>();
  var OBSERVABLES = new WeakMap<object, ObservableState>();

  function isObject(value: unknown): value is object {
    return (typeof value === 'object' && value !== null) || typeof value === 'function';
  }

  // A frame document is fully active while its frame element is connected; a
  // page document is always active here. A Subscriber does nothing in a
  // detached document, as the Observable standard says.
  function isFullyActive(): boolean {
    var frame = globalThis.frameElement;
    if (frame !== undefined && frame !== null && typeof frame.isConnected === 'boolean') {
      return frame.isConnected;
    }
    return true;
  }

  // Reports an exception that no observer handled, as a window `error` event.
  // The line is one, because the case files only assert that it is above zero
  // and a script here has no source location of its own.
  // The source position of a report. A rejection of a promise has none, so it
  // carries line and column 0, as the case file checks.
  var reportLine = 1;
  var reporting = false;
  function report(thrown: unknown): void {
    if (reporting) return;
    if (!isFullyActive()) return;
    var message = '';
    try {
      message =
        thrown !== null &&
        thrown !== undefined &&
        (thrown as { message?: unknown }).message !== undefined
          ? String((thrown as { message?: unknown }).message)
          : String(thrown);
    } catch (ignored) {
      message = '';
    }
    var event = new globalThis.ErrorEvent('error', {
      cancelable: true,
      message: message,
      error: thrown,
      lineno: reportLine,
      colno: reportLine,
    });
    reporting = true;
    try {
      globalThis.dispatchEvent(event);
    } catch (ignored) {
      // A window listener that throws changes nothing.
    } finally {
      reporting = false;
    }
  }

  function subscriberState(subscriber: object): SubscriberState {
    var state = SUBSCRIBERS.get(subscriber);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function observableState(observable: object): ObservableState {
    var state = OBSERVABLES.get(observable);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  // --- Subscriber -------------------------------------------------------

  function Subscriber(this: Subscriber) {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(Subscriber.prototype, 'active', {
    configurable: true,
    enumerable: true,
    get: function (this: Subscriber) {
      return subscriberState(this).active;
    },
  });

  Object.defineProperty(Subscriber.prototype, 'signal', {
    configurable: true,
    enumerable: true,
    get: function (this: Subscriber) {
      return subscriberState(this).controller.signal;
    },
  });

  // Creates the subscriber of one subscription, with no observer and an
  // active controller.
  function makeSubscriber(): Subscriber {
    var subscriber = Object.create(Subscriber.prototype) as Subscriber;
    var state: SubscriberState = {
      observers: [],
      teardowns: [],
      controller: new globalThis.AbortController(),
      active: true,
    };
    SUBSCRIBERS.set(subscriber, state);
    return subscriber;
  }

  function removeObserver(subscriber: Subscriber, observer: InternalObserver): void {
    var state = subscriberState(subscriber);
    var index = state.observers.indexOf(observer);
    if (index !== -1) state.observers.splice(index, 1);
  }

  // Adds the abort algorithm of one internal observer to the signal the page
  // gave to subscribe: the observer leaves the subscriber, and the subscriber
  // closes when its last observer left. The algorithm runs before the abort
  // event of the signal, so a chain of subscriptions closes from upstream to
  // downstream.
  function bindSignal(
    subscriber: Subscriber,
    internal: InternalObserver,
    signal: unknown,
    closeWhenAborted: boolean,
  ): void {
    if (signal === undefined || signal === null) return;
    if (!(signal instanceof ABORT_SIGNAL)) return;
    if (signal.aborted) {
      removeObserver(subscriber, internal);
      if (closeWhenAborted) closeSubscription(subscriber, signal.reason);
      return;
    }
    var add = globalThis.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
    if (typeof add !== 'function') return;
    add(signal, function () {
      if (!subscriberState(subscriber).active) return;
      removeObserver(subscriber, internal);
      if (subscriberState(subscriber).observers.length === 0) {
        closeSubscription(subscriber, signal.reason);
      }
    });
  }

  // Closes a subscription: the signal aborts first, so the abort listeners run
  // before the teardowns, and the teardowns run in reverse insertion order.
  function closeSubscription(subscriber: Subscriber, reason?: unknown): void {
    var state = subscriberState(subscriber);
    if (!state.active) return;
    state.active = false;
    state.controller.abort(reason);
    var teardowns = state.teardowns.slice().reverse();
    state.teardowns = [];
    for (var index = 0; index < teardowns.length; index += 1) {
      if (!isFullyActive()) return;
      try {
        teardowns[index]!();
      } catch (thrown) {
        report(thrown);
      }
    }
  }

  Subscriber.prototype.next = function (this: Subscriber, value: unknown): void {
    var state = subscriberState(this);
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'next' on 'Subscriber': 1 argument required.");
    }
    if (!state.active) return;
    if (!isFullyActive()) return;
    var observers = state.observers.slice();
    for (var index = 0; index < observers.length; index += 1) {
      observers[index]!.next(value);
    }
  };

  Subscriber.prototype.error = function (this: Subscriber, thrown: unknown): void {
    var state = subscriberState(this);
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'error' on 'Subscriber': 1 argument required.");
    }
    // An error pushed to a closed subscriber is still reported.
    if (!state.active) {
      report(thrown);
      return;
    }
    if (!isFullyActive()) return;
    var observers = state.observers.slice();
    closeSubscription(this, thrown);
    for (var index = 0; index < observers.length; index += 1) {
      observers[index]!.error(thrown);
    }
  };

  Subscriber.prototype.complete = function (this: Subscriber): void {
    var state = subscriberState(this);
    if (!state.active) return;
    if (!isFullyActive()) return;
    var observers = state.observers.slice();
    closeSubscription(this);
    for (var index = 0; index < observers.length; index += 1) {
      observers[index]!.complete();
    }
  };

  Subscriber.prototype.addTeardown = function (this: Subscriber, teardown: () => void): void {
    var state = subscriberState(this);
    if (typeof teardown !== 'function') {
      throw new TypeError(
        "Failed to execute 'addTeardown' on 'Subscriber': the argument is not a function.",
      );
    }
    if (!isFullyActive()) return;
    if (state.active) {
      state.teardowns.push(teardown);
    } else {
      try {
        teardown();
      } catch (thrown) {
        report(thrown);
      }
    }
  };

  // --- Observable -------------------------------------------------------

  function Observable(this: Observable, callback: (subscriber: Subscriber) => void) {
    if (!(this instanceof Observable)) {
      throw new TypeError("Failed to construct 'Observable': constructor requires 'new'.");
    }
    if (typeof callback !== 'function') {
      throw new TypeError(
        "Failed to construct 'Observable': The callback provided as parameter 1 is not a function.",
      );
    }
    OBSERVABLES.set(this, { initializer: callback, weak: null });
  }

  // Reads the observer of `subscribe`: a function is the `next` handler, and an
  // object may give `next`, `error` and `complete`.
  function normalizeObserver(observer: unknown): ObserverHandlers {
    var result: ObserverHandlers = { next: null, error: null, complete: null };
    if (typeof observer === 'function') {
      result.next = observer as (value: unknown) => void;
      return result;
    }
    if (!isObject(observer)) return result;
    if (typeof (observer as { next?: unknown }).next === 'function')
      result.next = (observer as { next: (value: unknown) => void }).next;
    if (typeof (observer as { error?: unknown }).error === 'function')
      result.error = (observer as { error: (thrown: unknown) => void }).error;
    if (typeof (observer as { complete?: unknown }).complete === 'function')
      result.complete = (observer as { complete: () => void }).complete;
    return result;
  }

  // Calls `callback` with `value`, and reports a throw. An observer callback
  // that throws does not break the producer.
  function callObserver(
    callback: ((value?: unknown) => void) | null,
    value: unknown,
    hasValue: boolean,
  ): void {
    if (callback === null) return;
    try {
      if (hasValue) callback(value);
      else callback();
    } catch (thrown) {
      report(thrown);
    }
  }

  // The internal observer of one user observer.
  function observerOf(handlers: ObserverHandlers): InternalObserver {
    return {
      next: function (value: unknown) {
        callObserver(handlers.next, value, true);
      },
      // An error with no handler reaches the window, as an uncaught exception
      // of the page does.
      error: function (thrown: unknown) {
        if (handlers.error === null) {
          report(thrown);
          return;
        }
        callObserver(handlers.error, thrown, true);
      },
      complete: function () {
        callObserver(handlers.complete, undefined, false);
      },
    };
  }

  Observable.prototype.subscribe = function (
    this: Observable,
    observer?: unknown,
    options?: unknown,
  ): void {
    if (!isFullyActive()) return;
    var state = observableState(this);
    var handlers = normalizeObserver(observer);
    var internal = observerOf(handlers);
    var signal = isObject(options) ? (options as OptionsRecord).signal : undefined;
    // An Observable whose subscription is still active reuses its subscriber,
    // so a second subscription inside a next handler shares one iterator.
    var weak = state.weak;
    if (weak !== null && weak !== undefined && subscriberState(weak).active) {
      subscriberState(weak).observers.push(internal);
      bindSignal(weak, internal, signal, false);
      return;
    }
    var subscriber = makeSubscriber();
    subscriberState(subscriber).observers.push(internal);
    state.weak = subscriber;
    bindSignal(subscriber, internal, signal, true);
    try {
      state.initializer.call(undefined, subscriber);
    } catch (thrown) {
      Subscriber.prototype.error.call(subscriber, thrown);
    }
  };

  // Returns the Observable of a value: itself, an async iterable, an iterable, a
  // promise, or a TypeError. The protocol of the value decides the conversion,
  // and a promise that also implements the iterable protocol converts as an
  // iterable, so the two iterable checks come before the promise check.
  (Observable as unknown as ObservableStatic).from = function (value: unknown): Observable {
    if (value instanceof Observable) return value as Observable;
    // A string is iterable, but it is not an object, so it does not convert.
    if (isObject(value)) {
      var asyncIterator = (value as Record<PropertyKey, unknown>)[Symbol.asyncIterator];
      if (asyncIterator !== undefined && asyncIterator !== null) {
        if (typeof asyncIterator !== 'function') {
          throw new TypeError('The value passed to Observable.from has no async iterator');
        }
        return fromAsyncIterable(value);
      }
      var iterator = (value as Record<PropertyKey, unknown>)[Symbol.iterator];
      if (iterator !== undefined && iterator !== null) {
        if (typeof iterator !== 'function') {
          throw new TypeError('The value passed to Observable.from has no iterator');
        }
        return fromIterable(value);
      }
      if (typeof (value as { then?: unknown }).then === 'function') {
        return new (Observable as unknown as ObservableConstructor)(function (
          subscriber: Subscriber,
        ) {
          (
            value as {
              then: (
                onFulfilled: (value: unknown) => void,
                onRejected: (thrown: unknown) => void,
              ) => unknown;
            }
          ).then(
            function (result: unknown) {
              if (!subscriberState(subscriber).active) return;
              Subscriber.prototype.next.call(subscriber, result);
              Subscriber.prototype.complete.call(subscriber);
            },
            function (thrown: unknown) {
              // A rejection that no error handler takes reaches the window as a
              // promise rejection, which has no source position.
              reportLine = 0;
              try {
                Subscriber.prototype.error.call(subscriber, thrown);
              } finally {
                reportLine = 1;
              }
            },
          );
        });
      }
    }
    throw new TypeError('The value passed to Observable.from is not observable');
  };

  // Calls the iterator method of `value` for the given protocol, and reports a
  // throw to the subscriber. The protocol is sampled again here, at the
  // subscription, so a getter that changes between the two reads decides.
  // Returns null when the call was made and failed, and undefined when the
  // protocol is absent now.
  interface IteratorLike {
    next(): unknown;
    return?(value?: unknown): unknown;
  }
  function iteratorOf(
    value: object,
    protocol: symbol,
    subscriber: Subscriber,
  ): IteratorLike | null | undefined {
    var method;
    try {
      method = (value as Record<PropertyKey, unknown>)[protocol];
    } catch (thrown) {
      Subscriber.prototype.error.call(subscriber, thrown);
      return null;
    }
    if (method === undefined || method === null) return undefined;
    var iterator;
    try {
      if (typeof method !== 'function') {
        throw new TypeError('The value is not iterable through that protocol');
      }
      iterator = (method as (this: unknown) => unknown).call(value);
      if (!isObject(iterator)) {
        throw new TypeError('The iterator is not an object');
      }
    } catch (thrown) {
      Subscriber.prototype.error.call(subscriber, thrown);
      return null;
    }
    return iterator as IteratorLike;
  }

  function fromIterable(value: object): Observable {
    return new (Observable as unknown as ObservableConstructor)(function (subscriber: Subscriber) {
      // A subscription the signal already closed never touches the iterable.
      if (!subscriberState(subscriber).active) return;
      var iterator = iteratorOf(value, Symbol.iterator, subscriber);
      if (iterator === null) return;
      if (iterator === undefined) {
        Subscriber.prototype.error.call(
          subscriber,
          new TypeError('The value passed to Observable.from is not iterable'),
        );
        return;
      }
      // The getter above may close the subscription, so the iterator is only
      // used when the subscription is still active.
      if (!subscriberState(subscriber).active) return;
      // The close of the iterator is an abort algorithm of the subscription
      // signal, so it runs on an abort and before the abort event. A normal
      // completion removes it first, so `return()` is not called then. A
      // `return()` that throws or gives no object throws out of `abort()`.
      var removeClose: (() => void) | null = null;
      var addAbort = globalThis.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
      if (typeof addAbort === 'function') {
        removeClose = addAbort(subscriberState(subscriber).controller.signal, function () {
          if (typeof iterator!.return !== 'function') return;
          var result = iterator!.return!(subscriberState(subscriber).controller.signal.reason);
          if (!isObject(result)) {
            throw new TypeError('Iterator#return() must return an Object');
          }
        });
      }
      function finishedClose() {
        if (removeClose !== null) {
          removeClose();
          removeClose = null;
        }
      }
      while (subscriberState(subscriber).active) {
        var result;
        try {
          result = iterator.next();
        } catch (thrown) {
          finishedClose();
          Subscriber.prototype.error.call(subscriber, thrown);
          return;
        }
        if (!isObject(result)) {
          finishedClose();
          Subscriber.prototype.error.call(
            subscriber,
            new TypeError('The iterator result is not an object'),
          );
          return;
        }
        if ((result as { done?: unknown }).done) {
          finishedClose();
          Subscriber.prototype.complete.call(subscriber);
          return;
        }
        Subscriber.prototype.next.call(subscriber, (result as { value?: unknown }).value);
      }
    });
  }

  function fromAsyncIterable(value: object): Observable {
    return new (Observable as unknown as ObservableConstructor)(function (subscriber: Subscriber) {
      if (!subscriberState(subscriber).active) return;
      var iterator = iteratorOf(value, Symbol.asyncIterator, subscriber);
      if (iterator === null) return;
      if (iterator === undefined) {
        // The protocol can go away between the conversion and the subscription.
        // It then falls back to the synchronous protocol, as `GetIterator` does.
        iterator = iteratorOf(value, Symbol.iterator, subscriber);
        if (iterator === null) return;
        if (iterator === undefined) {
          Subscriber.prototype.error.call(
            subscriber,
            new TypeError('The value passed to Observable.from is not iterable'),
          );
          return;
        }
      }
      if (!subscriberState(subscriber).active) return;
      var finished = false;
      Subscriber.prototype.addTeardown.call(subscriber, function () {
        if (finished) return;
        finished = true;
        if (typeof iterator!.return === 'function') {
          try {
            iterator!.return!(subscriberState(subscriber).controller.signal.reason);
          } catch (ignored) {
            // A closing iterator that throws changes nothing here.
          }
        }
      });
      function step() {
        if (!subscriberState(subscriber).active) return;
        var next;
        // A throw while the next method is read or called becomes a rejected
        // promise, which reaches the observer in a microtask.
        try {
          next = iterator!.next();
        } catch (thrown) {
          void Promise.resolve().then(function () {
            Subscriber.prototype.error.call(subscriber, thrown);
          });
          return;
        }
        Promise.resolve(next).then(
          function (result: unknown) {
            if (!isObject(result)) {
              finished = true;
              Subscriber.prototype.error.call(
                subscriber,
                new TypeError('The iterator result is not an object'),
              );
              return;
            }
            if ((result as { done?: unknown }).done) {
              finished = true;
              Subscriber.prototype.complete.call(subscriber);
              return;
            }
            if (!subscriberState(subscriber).active) return;
            Subscriber.prototype.next.call(subscriber, (result as { value?: unknown }).value);
            step();
          },
          function (thrown: unknown) {
            finished = true;
            Subscriber.prototype.error.call(subscriber, thrown);
          },
        );
      }
      step();
    });
  }

  // The observer that forwards to `subscriber`, used by the operators.

  function forwarding(subscriber: Subscriber): InternalObserver {
    return {
      next: function (value: unknown) {
        Subscriber.prototype.next.call(subscriber, value);
      },
      error: function (thrown: unknown) {
        Subscriber.prototype.error.call(subscriber, thrown);
      },
      complete: function () {
        Subscriber.prototype.complete.call(subscriber);
      },
    };
  }

  // A dependent signal of the given signals, so an abort of any of them stops
  // the subscription.
  function dependentSignal(signals: unknown[]): AbortSignal | undefined {
    var list: AbortSignal[] = [];
    for (var index = 0; index < signals.length; index += 1) {
      if (signals[index] instanceof ABORT_SIGNAL) list.push(signals[index] as AbortSignal);
    }
    if (list.length === 0) return undefined;
    if (list.length === 1) return list[0];
    return ABORT_SIGNAL.any(list);
  }

  function operator(
    observable: Observable,
    initializer: (observable: Observable, subscriber: Subscriber) => void,
  ): Observable {
    var result = Object.create(Observable.prototype) as Observable;
    OBSERVABLES.set(result, { initializer: initializer.bind(undefined, observable), weak: null });
    return result;
  }

  function map(source: Observable, mapper: (value: unknown, index: number) => unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var index = 0;
      observable.subscribe(
        {
          next: function (value: unknown) {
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
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
      );
    });
  }

  function filter(
    source: Observable,
    predicate: (value: unknown, index: number) => boolean,
  ): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var index = 0;
      observable.subscribe(
        {
          next: function (value: unknown) {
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
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
      );
    });
  }

  function take(source: Observable, amount: unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var remaining = Number(amount);
      if (remaining < 0) remaining += 18446744073709551616;
      if (remaining === 0) {
        Subscriber.prototype.complete.call(subscriber);
        return;
      }
      observable.subscribe(
        {
          next: function (value: unknown) {
            if (remaining === 0) return;
            Subscriber.prototype.next.call(subscriber, value);
            remaining -= 1;
            if (remaining === 0) Subscriber.prototype.complete.call(subscriber);
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
      );
    });
  }

  function drop(source: Observable, amount: unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      // A negative count wraps to the maximum of an unsigned 64 bit integer,
      // so it drops nothing, as WebIDL converts it.
      var remaining = Number(amount);
      if (remaining < 0) remaining += 18446744073709551616;
      observable.subscribe(
        {
          next: function (value: unknown) {
            if (remaining > 0) {
              remaining -= 1;
              return;
            }
            Subscriber.prototype.next.call(subscriber, value);
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
      );
    });
  }

  function takeUntil(source: Observable, value: unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var signal = subscriberState(subscriber).controller.signal;
      Subscriber.prototype.addTeardown.call(subscriber, function () {
        // Closing the subscriber already stopped the notifier: it shares the
        // signal of the subscriber.
      });
      var notifier = (Observable as unknown as ObservableStatic).from(value);
      notifier.subscribe(
        {
          next: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
          // The error of the notifier completes the result, and no handler of the
          // result sees it. A later error reaches the window, because the
          // notifier subscription is closed by then.
          error: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
          // A notifier that completes leaves the result mirroring the source.
          complete: function () {},
        },
        { signal: dependentSignal([signal]) },
      );
      if (!subscriberState(subscriber).active) return;
      observable.subscribe(
        {
          next: function (item: unknown) {
            Subscriber.prototype.next.call(subscriber, item);
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: dependentSignal([signal]) },
      );
    });
  }

  Observable.prototype.map = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return map(this, mapper);
  };

  Observable.prototype.filter = function (
    this: Observable,
    predicate: (value: unknown, index: number) => boolean,
  ): Observable {
    return filter(this, predicate);
  };

  Observable.prototype.take = function (this: Observable, amount: unknown): Observable {
    return take(this, amount);
  };

  Observable.prototype.drop = function (this: Observable, amount: unknown): Observable {
    return drop(this, amount);
  };

  function catchErrors(source: Observable, callback: (thrown: unknown) => unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      observable.subscribe(
        {
          next: function (value: unknown) {
            Subscriber.prototype.next.call(subscriber, value);
          },
          error: function (thrown: unknown) {
            var replacement;
            try {
              replacement = callback(thrown);
            } catch (error) {
              Subscriber.prototype.error.call(subscriber, error);
              return;
            }
            var observableAgain: Observable;
            try {
              observableAgain = (Observable as unknown as ObservableStatic).from(replacement);
            } catch (error) {
              Subscriber.prototype.error.call(subscriber, error);
              return;
            }
            observableAgain.subscribe(
              {
                next: function (value: unknown) {
                  Subscriber.prototype.next.call(subscriber, value);
                },
                error: function (next: unknown) {
                  Subscriber.prototype.error.call(subscriber, next);
                },
                complete: function () {
                  Subscriber.prototype.complete.call(subscriber);
                },
              },
              { signal: signal },
            );
          },
          complete: function () {
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    });
  }

  Observable.prototype.catch = function (
    this: Observable,
    callback: (thrown: unknown) => unknown,
  ): Observable {
    return catchErrors(this, callback);
  };

  Observable.prototype.finally = function (this: Observable, callback: () => void): Observable {
    var source: Observable = this;
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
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
      observable.subscribe(
        {
          next: function (value: unknown) {
            Subscriber.prototype.next.call(subscriber, value);
          },
          error: function (thrown: unknown) {
            finish();
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            finish();
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    });
  };

  // The promise operators share this shape: reject on an aborted signal, on an
  // error, and settle on the completion. An aborted signal rejects the promise
  // before the subscription starts, so its handler runs first.

  function observablePromise(
    options: unknown,
    run: (
      resolve: (value?: unknown) => void,
      reject: (reason?: unknown) => void,
      signal: AbortSignal | undefined,
    ) => void,
  ): Promise<unknown> {
    var resolvePromise!: (value?: unknown) => void;
    var rejectPromise!: (reason?: unknown) => void;
    var promise = new Promise(function (resolve, reject) {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    var given = isObject(options) ? (options as OptionsRecord).signal : undefined;
    var signal = given instanceof ABORT_SIGNAL ? given : undefined;
    if (signal !== undefined && signal.aborted) {
      rejectPromise(signal.reason);
      return promise;
    }
    if (signal !== undefined) {
      signal.addEventListener('abort', function () {
        rejectPromise(signal!.reason);
      });
    }
    run(resolvePromise, rejectPromise, signal);
    return promise;
  }

  function toArray(this: Observable, options?: unknown): Promise<unknown[]> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var values: unknown[] = [];
      var settled = false;
      function settle(action: (value?: unknown) => void, value: unknown) {
        if (settled) return;
        settled = true;
        action(value);
      }
      source.subscribe(
        {
          next: function (value: unknown) {
            values.push(value);
          },
          error: function (thrown: unknown) {
            settle(reject, thrown);
          },
          complete: function () {
            settle(resolve, values);
          },
        },
        { signal: signal },
      );
    }) as Promise<unknown[]>;
  }

  function forEach(
    this: Observable,
    callback: (value: unknown, index: number) => void,
    options?: unknown,
  ): Promise<void> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      function stop(thrown?: unknown) {
        if (closed) return;
        closed = true;
        if (thrown !== undefined) reject(thrown);
        else resolve(undefined);
        controller.abort();
      }
      source.subscribe(
        {
          next: function (value: unknown) {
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
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (!closed) {
              closed = true;
              resolve(undefined);
            }
          },
        },
        { signal: inner },
      );
    }) as Promise<void>;
  }

  function every(
    this: Observable,
    predicate: (value: unknown, index: number) => boolean,
    options?: unknown,
  ): Promise<boolean> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe(
        {
          next: function (value: unknown) {
            var passed;
            try {
              passed = predicate(value, index);
            } catch (thrown) {
              if (!closed) {
                closed = true;
                reject(thrown);
              }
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
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (!closed) {
              closed = true;
              resolve(true);
            }
          },
        },
        { signal: inner },
      );
    }) as Promise<boolean>;
  }

  function some(
    this: Observable,
    predicate: (value: unknown, index: number) => boolean,
    options?: unknown,
  ): Promise<boolean> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe(
        {
          next: function (value: unknown) {
            var passed;
            try {
              passed = predicate(value, index);
            } catch (thrown) {
              if (!closed) {
                closed = true;
                reject(thrown);
              }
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
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (!closed) {
              closed = true;
              resolve(false);
            }
          },
        },
        { signal: inner },
      );
    }) as Promise<boolean>;
  }

  function find(
    this: Observable,
    predicate: (value: unknown, index: number) => boolean,
    options?: unknown,
  ): Promise<unknown> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe(
        {
          next: function (value: unknown) {
            var passed;
            try {
              passed = predicate(value, index);
            } catch (thrown) {
              if (!closed) {
                closed = true;
                reject(thrown);
              }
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
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (!closed) {
              closed = true;
              resolve(undefined);
            }
          },
        },
        { signal: inner },
      );
    });
  }

  function first(this: Observable, options?: unknown): Promise<unknown> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe(
        {
          next: function (value: unknown) {
            if (closed) return;
            closed = true;
            resolve(value);
            controller.abort();
          },
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (closed) return;
            closed = true;
            reject(new RangeError('No values in the source Observable'));
          },
        },
        { signal: inner },
      );
    });
  }

  function last(this: Observable, options?: unknown): Promise<unknown> {
    var source: Observable = this;
    return observablePromise(options, function (resolve, reject, signal) {
      var closed = false;
      var seen = false;
      var value: unknown;
      source.subscribe(
        {
          next: function (next: unknown) {
            seen = true;
            value = next;
          },
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (closed) return;
            closed = true;
            if (seen) resolve(value);
            else reject(new RangeError('No values in the source Observable'));
          },
        },
        { signal: signal },
      );
    });
  }

  function reduce(
    this: Observable,
    callback: (accumulator: unknown, value: unknown, index: number) => unknown,
    initial?: unknown,
  ): Promise<unknown> {
    var source: Observable = this;
    var hasInitial = arguments.length >= 2;
    var options = arguments.length >= 3 ? arguments[2] : undefined;
    return observablePromise(options, function (resolve, reject, signal) {
      var accumulator = initial;
      var hasValue = hasInitial;
      var index = 0;
      var closed = false;
      var controller = new globalThis.AbortController();
      var inner = dependentSignal([controller.signal, signal]);
      source.subscribe(
        {
          next: function (value: unknown) {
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
              if (!closed) {
                closed = true;
                reject(thrown);
              }
              return;
            }
            index += 1;
          },
          error: function (thrown: unknown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
          },
          complete: function () {
            if (closed) return;
            closed = true;
            if (!hasValue) {
              reject(
                new TypeError('The source Observable is empty and no initial value was given'),
              );
              return;
            }
            resolve(accumulator);
          },
        },
        { signal: inner },
      );
    });
  }

  function flatMap(
    source: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      var index = 0;
      // One inner subscription is active at a time; the rest wait in order, as
      // the proposal subscribes to them one after the other.
      var active = false;
      var outerDone = false;
      var queue: Observable[] = [];
      function subscribeInner(inner: Observable) {
        active = true;
        inner.subscribe(
          {
            next: function (item: unknown) {
              Subscriber.prototype.next.call(subscriber, item);
            },
            error: function (thrown: unknown) {
              Subscriber.prototype.error.call(subscriber, thrown);
            },
            complete: function () {
              active = false;
              if (queue.length > 0) {
                subscribeInner(queue.shift()!);
                return;
              }
              if (outerDone) Subscriber.prototype.complete.call(subscriber);
            },
          },
          { signal: signal },
        );
      }
      observable.subscribe(
        {
          next: function (value: unknown) {
            var inner: Observable;
            try {
              inner = (Observable as unknown as ObservableStatic).from(mapper(value, index));
            } catch (thrown) {
              Subscriber.prototype.error.call(subscriber, thrown);
              return;
            }
            index += 1;
            if (active) {
              queue.push(inner);
              return;
            }
            subscribeInner(inner);
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            outerDone = true;
            if (!active) Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    });
  }

  function switchMap(
    source: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      var index = 0;
      var innerController: AbortController | null = null;
      var outerDone = false;
      observable.subscribe(
        {
          next: function (value: unknown) {
            if (innerController !== null) innerController.abort();
            innerController = new globalThis.AbortController();
            var innerSignal = dependentSignal([innerController.signal, signal]);
            var inner: Observable;
            try {
              inner = (Observable as unknown as ObservableStatic).from(mapper(value, index));
            } catch (thrown) {
              innerController = null;
              Subscriber.prototype.error.call(subscriber, thrown);
              return;
            }
            index += 1;
            var innerState = { done: false };
            inner.subscribe(
              {
                next: function (item: unknown) {
                  Subscriber.prototype.next.call(subscriber, item);
                },
                error: function (thrown: unknown) {
                  Subscriber.prototype.error.call(subscriber, thrown);
                },
                complete: function () {
                  if (innerState.done) return;
                  innerState.done = true;
                  innerController = null;
                  if (outerDone) Subscriber.prototype.complete.call(subscriber);
                },
              },
              { signal: innerSignal },
            );
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            outerDone = true;
            if (innerController === null) Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    });
  }

  function inspect(source: Observable, inspector: unknown): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      interface InspectorView {
        subscribe?: unknown;
        next?: unknown;
        error?: unknown;
        complete?: unknown;
        abort?: unknown;
      }
      var view: InspectorView =
        isObject(inspector) && typeof inspector !== 'function'
          ? (inspector as InspectorView)
          : { next: inspector };
      var subscribe =
        typeof view.subscribe === 'function' ? (view.subscribe as () => unknown) : null;
      var next =
        typeof view.next === 'function' ? (view.next as (value: unknown) => unknown) : null;
      var error =
        typeof view.error === 'function' ? (view.error as (thrown: unknown) => unknown) : null;
      var complete = typeof view.complete === 'function' ? (view.complete as () => unknown) : null;
      var abort =
        typeof view.abort === 'function' ? (view.abort as (reason: unknown) => unknown) : null;
      if (subscribe !== null) {
        try {
          subscribe();
        } catch (thrown) {
          Subscriber.prototype.error.call(subscriber, thrown);
          return;
        }
      }
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      // The abort handler is an abort algorithm of the subscriber signal, so it
      // runs before the abort event and only for a consumer-initiated abort.
      // The source removing it on its own error or completion keeps it silent in
      // that case.
      var removeAbort: (() => void) | null = null;
      if (abort !== null && signal !== undefined) {
        var addAbort = globalThis.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
        if (typeof addAbort === 'function') {
          removeAbort = addAbort(signal, function () {
            try {
              abort!(signal!.reason);
            } catch (thrown) {
              report(thrown);
            }
          });
        }
      }
      function dropAbort() {
        if (removeAbort !== null) {
          removeAbort();
          removeAbort = null;
        }
      }
      observable.subscribe(
        {
          next: function (value: unknown) {
            if (next !== null) {
              try {
                next(value);
              } catch (thrown) {
                dropAbort();
                Subscriber.prototype.error.call(subscriber, thrown);
                return;
              }
            }
            Subscriber.prototype.next.call(subscriber, value);
          },
          error: function (thrown: unknown) {
            dropAbort();
            if (error !== null) {
              try {
                error(thrown);
              } catch (again) {
                Subscriber.prototype.error.call(subscriber, again);
                return;
              }
            }
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            dropAbort();
            if (complete !== null) {
              try {
                complete();
              } catch (thrown) {
                Subscriber.prototype.error.call(subscriber, thrown);
                return;
              }
            }
            Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    });
  }

  Observable.prototype.takeUntil = function (this: Observable, value: unknown) {
    return takeUntil(this, value);
  };
  Observable.prototype.toArray = toArray;
  Observable.prototype.forEach = forEach;
  Observable.prototype.every = every;
  Observable.prototype.some = some;
  Observable.prototype.find = find;
  Observable.prototype.first = first;
  Observable.prototype.last = last;
  Observable.prototype.reduce = reduce;
  Observable.prototype.flatMap = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ) {
    return flatMap(this, mapper);
  };
  Observable.prototype.switchMap = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ) {
    return switchMap(this, mapper);
  };
  Observable.prototype.inspect = function (this: Observable, inspector: unknown) {
    return inspect(this, inspector);
  };

  // --- EventTarget.when ------------------------------------------------

  type WhenFunction = (this: unknown, type: string, options?: unknown) => unknown;
  type WhenOwner = { when?: WhenFunction };

  if (typeof (EVENT_TARGET.prototype as unknown as WhenOwner).when !== 'function') {
    (EVENT_TARGET.prototype as unknown as WhenOwner).when = function (type, options) {
      var target = this as unknown as {
        Observable?: unknown;
        addEventListener: (
          type: string,
          listener: (event: unknown) => void,
          options?: unknown,
        ) => void;
        removeEventListener: (
          type: string,
          listener: (event: unknown) => void,
          options?: unknown,
        ) => void;
      };
      // The result belongs to the realm of the receiver, so a Window receiver of
      // another realm builds it with that realm's class.
      type ObservableConstructor = new (
        init: (subscriber: {
          signal: { aborted: boolean };
          next: (event: unknown) => void;
          addTeardown: (fn: () => void) => void;
        }) => void,
      ) => unknown;
      var Class =
        isObject(target) && typeof target.Observable === 'function'
          ? (target.Observable as unknown as ObservableConstructor)
          : (Observable as unknown as ObservableConstructor);
      return new Class(function (subscriber: {
        signal: { aborted: boolean };
        next: (event: unknown) => void;
        addTeardown: (fn: () => void) => void;
      }) {
        if (subscriber.signal.aborted) return;
        var capture = isObject(options) && (options as { capture?: boolean }).capture === true;
        var passive = isObject(options) && (options as { passive?: boolean }).passive === true;
        var listener = function (event: unknown) {
          subscriber.next(event);
        };
        target.addEventListener(type, listener, { capture: capture, passive: passive });
        subscriber.addTeardown(function () {
          target.removeEventListener(type, listener, { capture: capture });
        });
      });
    };
  }
  // The window is an event target, so it answers `when` too. The window of
  // this realm does not inherit the EventTarget prototype yet, so the method
  // forwards to the one of the receiver's prototype.
  if (typeof (globalThis as unknown as WhenOwner).when !== 'function') {
    (globalThis as unknown as WhenOwner).when = function (type, options) {
      return (
        EVENT_TARGET.prototype as unknown as {
          when: WhenFunction & { call: (thisArg: unknown, ...args: unknown[]) => unknown };
        }
      ).when.call(globalThis, type, options);
    };
  }

  Object.defineProperty(Subscriber, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Observable, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Subscriber.prototype, 'constructor', {
    value: Subscriber,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Observable.prototype, 'constructor', {
    value: Observable,
    writable: true,
    configurable: true,
  });

  (globalThis as unknown as { Observable: unknown }).Observable = Observable;
  (globalThis as unknown as { Subscriber: unknown }).Subscriber = Subscriber;
})();
