  // --- Subscriber -------------------------------------------------------

  function Subscriber(this: Subscriber) {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(Subscriber.prototype, 'active', {
    configurable: true,
    enumerable: true,
    get: function (this: Subscriber) {
      return subscriberState(this).active;
    }
  });

  Object.defineProperty(Subscriber.prototype, 'signal', {
    configurable: true,
    enumerable: true,
    get: function (this: Subscriber) {
      return subscriberState(this).controller.signal;
    }
  });

  // Creates the subscriber of one subscription, with no observer and an
  // active controller.
  function makeSubscriber(): Subscriber {
    var subscriber = Object.create(Subscriber.prototype) as Subscriber;
    var state: SubscriberState = {
      observers: [],
      teardowns: [],
      controller: new globalThis.AbortController(),
      active: true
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
    closeWhenAborted: boolean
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
      throw new TypeError("Failed to execute 'addTeardown' on 'Subscriber': the argument is not a function.");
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

