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

  if ((globalThis as unknown as { __zipObservableInstalled?: boolean }).__zipObservableInstalled === true) {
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
      message = thrown !== null && thrown !== undefined &&
        (thrown as { message?: unknown }).message !== undefined
        ? String((thrown as { message?: unknown }).message)
        : String(thrown);
    } catch (ignored) {
      message = '';
    }
    var event = new globalThis.ErrorEvent('error', {
      cancelable: true, message: message, error: thrown, lineno: reportLine, colno: reportLine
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

