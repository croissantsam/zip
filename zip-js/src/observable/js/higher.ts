  function flatMap(
    source: Observable,
    mapper: (value: unknown, index: number) => unknown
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
        inner.subscribe({
          next: function (item: unknown) { Subscriber.prototype.next.call(subscriber, item); },
          error: function (thrown: unknown) { Subscriber.prototype.error.call(subscriber, thrown); },
          complete: function () {
            active = false;
            if (queue.length > 0) {
              subscribeInner(queue.shift()!);
              return;
            }
            if (outerDone) Subscriber.prototype.complete.call(subscriber);
          }
        }, { signal: signal });
      }
      observable.subscribe({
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
        error: function (thrown: unknown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () {
          outerDone = true;
          if (!active) Subscriber.prototype.complete.call(subscriber);
        }
      }, { signal: signal });
    });
  }

  function switchMap(
    source: Observable,
    mapper: (value: unknown, index: number) => unknown
  ): Observable {
    return operator(source, function (observable: Observable, subscriber: Subscriber) {
      var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
      var index = 0;
      var innerController: AbortController | null = null;
      var outerDone = false;
      observable.subscribe({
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
          inner.subscribe({
            next: function (item: unknown) { Subscriber.prototype.next.call(subscriber, item); },
            error: function (thrown: unknown) { Subscriber.prototype.error.call(subscriber, thrown); },
            complete: function () {
              if (innerState.done) return;
              innerState.done = true;
              innerController = null;
              if (outerDone) Subscriber.prototype.complete.call(subscriber);
            }
          }, { signal: innerSignal });
        },
        error: function (thrown: unknown) { Subscriber.prototype.error.call(subscriber, thrown); },
        complete: function () {
          outerDone = true;
          if (innerController === null) Subscriber.prototype.complete.call(subscriber);
        }
      }, { signal: signal });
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
      var view: InspectorView = isObject(inspector) && typeof inspector !== 'function'
        ? inspector as InspectorView
        : { next: inspector };
      var subscribe = typeof view.subscribe === 'function'
        ? view.subscribe as () => unknown : null;
      var next = typeof view.next === 'function'
        ? view.next as (value: unknown) => unknown : null;
      var error = typeof view.error === 'function'
        ? view.error as (thrown: unknown) => unknown : null;
      var complete = typeof view.complete === 'function'
        ? view.complete as () => unknown : null;
      var abort = typeof view.abort === 'function'
        ? view.abort as (reason: unknown) => unknown : null;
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
      observable.subscribe({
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
        }
      }, { signal: signal });
    });
  }

  Observable.prototype.takeUntil = function (this: Observable, value: unknown) { return takeUntil(this, value); };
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
    mapper: (value: unknown, index: number) => unknown
  ) { return flatMap(this, mapper); };
  Observable.prototype.switchMap = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown
  ) { return switchMap(this, mapper); };
  Observable.prototype.inspect = function (this: Observable, inspector: unknown) {
    return inspect(this, inspector);
  };

  // --- EventTarget.when ------------------------------------------------

  type WhenFunction = (this: unknown, type: string, options?: unknown) => unknown;
  type WhenOwner = { when?: WhenFunction };

  if (typeof (EVENT_TARGET.prototype as unknown as WhenOwner).when !== 'function') {
    (EVENT_TARGET.prototype as unknown as WhenOwner).when = function (type, options) {
      var target = this as unknown as { Observable?: unknown; addEventListener: (type: string, listener: (event: unknown) => void, options?: unknown) => void; removeEventListener: (type: string, listener: (event: unknown) => void, options?: unknown) => void };
      // The result belongs to the realm of the receiver, so a Window receiver of
      // another realm builds it with that realm's class.
      type ObservableConstructor = new (init: (subscriber: { signal: { aborted: boolean }; next: (event: unknown) => void; addTeardown: (fn: () => void) => void }) => void) => unknown;
      var Class = isObject(target) && typeof target.Observable === 'function'
        ? (target.Observable as unknown as ObservableConstructor)
        : (Observable as unknown as ObservableConstructor);
      return new Class(function (subscriber: { signal: { aborted: boolean }; next: (event: unknown) => void; addTeardown: (fn: () => void) => void }) {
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
      return ((EVENT_TARGET.prototype as unknown as { when: WhenFunction & { call: (thisArg: unknown, ...args: unknown[]) => unknown } }).when).call(globalThis, type, options);
    };
  }

  Object.defineProperty(Subscriber, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Observable, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Subscriber.prototype, 'constructor', {
    value: Subscriber, writable: true, configurable: true
  });
  Object.defineProperty(Observable.prototype, 'constructor', {
    value: Observable, writable: true, configurable: true
  });

  (globalThis as unknown as { Observable: unknown }).Observable = Observable;
  (globalThis as unknown as { Subscriber: unknown }).Subscriber = Subscriber;
})();
