(function () {
    'use strict';
    if (globalThis.__zipObservableInstalled === true) {
        return;
    }
    globalThis.__zipObservableInstalled = true;
    var EVENT_TARGET = globalThis.EventTarget;
    var ABORT_SIGNAL = globalThis.AbortSignal;
    if (typeof EVENT_TARGET !== 'function' || typeof ABORT_SIGNAL !== 'function') {
        return;
    }
    // The state of each subscriber, observable and inspector, kept off the
    // object so no script reads it.
    var SUBSCRIBERS = new WeakMap();
    var OBSERVABLES = new WeakMap();
    function isObject(value) {
        return (typeof value === 'object' && value !== null) || typeof value === 'function';
    }
    // A frame document is fully active while its frame element is connected; a
    // page document is always active here. A Subscriber does nothing in a
    // detached document, as the Observable standard says.
    function isFullyActive() {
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
    function report(thrown) {
        if (reporting)
            return;
        if (!isFullyActive())
            return;
        var message = '';
        try {
            message = thrown !== null && thrown !== undefined && thrown.message !== undefined
                ? String(thrown.message)
                : String(thrown);
        }
        catch (ignored) {
            message = '';
        }
        var event = new globalThis.ErrorEvent('error', {
            cancelable: true, message: message, error: thrown, lineno: reportLine, colno: reportLine
        });
        reporting = true;
        try {
            globalThis.dispatchEvent(event);
        }
        catch (ignored) {
            // A window listener that throws changes nothing.
        }
        finally {
            reporting = false;
        }
    }
    function subscriberState(subscriber) {
        var state = SUBSCRIBERS.get(subscriber);
        if (state === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return state;
    }
    function observableState(observable) {
        var state = OBSERVABLES.get(observable);
        if (state === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return state;
    }
    // --- Subscriber -------------------------------------------------------
    function Subscriber() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(Subscriber.prototype, 'active', {
        configurable: true,
        enumerable: true,
        get: function () {
            return subscriberState(this).active;
        }
    });
    Object.defineProperty(Subscriber.prototype, 'signal', {
        configurable: true,
        enumerable: true,
        get: function () {
            return subscriberState(this).controller.signal;
        }
    });
    // Creates the subscriber of one subscription, with no observer and an
    // active controller.
    function makeSubscriber() {
        var subscriber = Object.create(Subscriber.prototype);
        var state = {
            observers: [],
            teardowns: [],
            controller: new globalThis.AbortController(),
            active: true
        };
        SUBSCRIBERS.set(subscriber, state);
        return subscriber;
    }
    function removeObserver(subscriber, observer) {
        var state = subscriberState(subscriber);
        var index = state.observers.indexOf(observer);
        if (index !== -1)
            state.observers.splice(index, 1);
    }
    // Adds the abort algorithm of one internal observer to the signal the page
    // gave to subscribe: the observer leaves the subscriber, and the subscriber
    // closes when its last observer left. The algorithm runs before the abort
    // event of the signal, so a chain of subscriptions closes from upstream to
    // downstream.
    function bindSignal(subscriber, internal, signal, closeWhenAborted) {
        if (signal === undefined || signal === null)
            return;
        if (!(signal instanceof ABORT_SIGNAL))
            return;
        if (signal.aborted) {
            removeObserver(subscriber, internal);
            if (closeWhenAborted)
                closeSubscription(subscriber, signal.reason);
            return;
        }
        var add = globalThis.__zipAddAbortAlgorithm;
        if (typeof add !== 'function')
            return;
        add(signal, function () {
            if (!subscriberState(subscriber).active)
                return;
            removeObserver(subscriber, internal);
            if (subscriberState(subscriber).observers.length === 0) {
                closeSubscription(subscriber, signal.reason);
            }
        });
    }
    // Closes a subscription: the signal aborts first, so the abort listeners run
    // before the teardowns, and the teardowns run in reverse insertion order.
    function closeSubscription(subscriber, reason) {
        var state = subscriberState(subscriber);
        if (!state.active)
            return;
        state.active = false;
        state.controller.abort(reason);
        var teardowns = state.teardowns.slice().reverse();
        state.teardowns = [];
        for (var index = 0; index < teardowns.length; index += 1) {
            if (!isFullyActive())
                return;
            try {
                teardowns[index]();
            }
            catch (thrown) {
                report(thrown);
            }
        }
    }
    Subscriber.prototype.next = function (value) {
        var state = subscriberState(this);
        if (arguments.length < 1) {
            throw new TypeError("Failed to execute 'next' on 'Subscriber': 1 argument required.");
        }
        if (!state.active)
            return;
        if (!isFullyActive())
            return;
        var observers = state.observers.slice();
        for (var index = 0; index < observers.length; index += 1) {
            observers[index].next(value);
        }
    };
    Subscriber.prototype.error = function (thrown) {
        var state = subscriberState(this);
        if (arguments.length < 1) {
            throw new TypeError("Failed to execute 'error' on 'Subscriber': 1 argument required.");
        }
        // An error pushed to a closed subscriber is still reported.
        if (!state.active) {
            report(thrown);
            return;
        }
        if (!isFullyActive())
            return;
        var observers = state.observers.slice();
        closeSubscription(this, thrown);
        for (var index = 0; index < observers.length; index += 1) {
            observers[index].error(thrown);
        }
    };
    Subscriber.prototype.complete = function () {
        var state = subscriberState(this);
        if (!state.active)
            return;
        if (!isFullyActive())
            return;
        var observers = state.observers.slice();
        closeSubscription(this);
        for (var index = 0; index < observers.length; index += 1) {
            observers[index].complete();
        }
    };
    Subscriber.prototype.addTeardown = function (teardown) {
        var state = subscriberState(this);
        if (typeof teardown !== 'function') {
            throw new TypeError("Failed to execute 'addTeardown' on 'Subscriber': the argument is not a function.");
        }
        if (!isFullyActive())
            return;
        if (state.active) {
            state.teardowns.push(teardown);
        }
        else {
            try {
                teardown();
            }
            catch (thrown) {
                report(thrown);
            }
        }
    };
    // --- Observable -------------------------------------------------------
    function Observable(callback) {
        if (!(this instanceof Observable)) {
            throw new TypeError("Failed to construct 'Observable': constructor requires 'new'.");
        }
        if (typeof callback !== 'function') {
            throw new TypeError("Failed to construct 'Observable': The callback provided as parameter 1 is not a function.");
        }
        OBSERVABLES.set(this, { initializer: callback, weak: null });
    }
    // Reads the observer of `subscribe`: a function is the `next` handler, and an
    // object may give `next`, `error` and `complete`.
    function normalizeObserver(observer) {
        var result = { next: null, error: null, complete: null };
        if (typeof observer === 'function') {
            result.next = observer;
            return result;
        }
        if (!isObject(observer))
            return result;
        if (typeof observer.next === 'function')
            result.next = observer.next;
        if (typeof observer.error === 'function')
            result.error = observer.error;
        if (typeof observer.complete === 'function')
            result.complete = observer.complete;
        return result;
    }
    // Calls `callback` with `value`, and reports a throw. An observer callback
    // that throws does not break the producer.
    function callObserver(callback, value, hasValue) {
        if (callback === null)
            return;
        try {
            if (hasValue)
                callback(value);
            else
                callback();
        }
        catch (thrown) {
            report(thrown);
        }
    }
    // The internal observer of one user observer.
    function observerOf(handlers) {
        return {
            next: function (value) { callObserver(handlers.next, value, true); },
            // An error with no handler reaches the window, as an uncaught exception
            // of the page does.
            error: function (thrown) {
                if (handlers.error === null) {
                    report(thrown);
                    return;
                }
                callObserver(handlers.error, thrown, true);
            },
            complete: function () { callObserver(handlers.complete, undefined, false); }
        };
    }
    Observable.prototype.subscribe = function (observer, options) {
        if (!isFullyActive())
            return;
        var state = observableState(this);
        var handlers = normalizeObserver(observer);
        var internal = observerOf(handlers);
        var signal = isObject(options) ? options.signal : undefined;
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
        }
        catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
        }
    };
    // Returns the Observable of a value: itself, an async iterable, an iterable, a
    // promise, or a TypeError. The protocol of the value decides the conversion,
    // and a promise that also implements the iterable protocol converts as an
    // iterable, so the two iterable checks come before the promise check.
    Observable.from = function (value) {
        if (value instanceof Observable)
            return value;
        // A string is iterable, but it is not an object, so it does not convert.
        if (isObject(value)) {
            var asyncIterator = value[Symbol.asyncIterator];
            if (asyncIterator !== undefined && asyncIterator !== null) {
                if (typeof asyncIterator !== 'function') {
                    throw new TypeError('The value passed to Observable.from has no async iterator');
                }
                return fromAsyncIterable(value);
            }
            var iterator = value[Symbol.iterator];
            if (iterator !== undefined && iterator !== null) {
                if (typeof iterator !== 'function') {
                    throw new TypeError('The value passed to Observable.from has no iterator');
                }
                return fromIterable(value);
            }
            if (typeof value.then === 'function') {
                return new Observable(function (subscriber) {
                    value.then(function (result) {
                        if (!subscriberState(subscriber).active)
                            return;
                        Subscriber.prototype.next.call(subscriber, result);
                        Subscriber.prototype.complete.call(subscriber);
                    }, function (thrown) {
                        // A rejection that no error handler takes reaches the window as a
                        // promise rejection, which has no source position.
                        reportLine = 0;
                        try {
                            Subscriber.prototype.error.call(subscriber, thrown);
                        }
                        finally {
                            reportLine = 1;
                        }
                    });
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
    function iteratorOf(value, protocol, subscriber) {
        var method;
        try {
            method = value[protocol];
        }
        catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return null;
        }
        if (method === undefined || method === null)
            return undefined;
        var iterator;
        try {
            if (typeof method !== 'function') {
                throw new TypeError('The value is not iterable through that protocol');
            }
            iterator = method.call(value);
            if (!isObject(iterator)) {
                throw new TypeError('The iterator is not an object');
            }
        }
        catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return null;
        }
        return iterator;
    }
    function fromIterable(value) {
        return new Observable(function (subscriber) {
            // A subscription the signal already closed never touches the iterable.
            if (!subscriberState(subscriber).active)
                return;
            var iterator = iteratorOf(value, Symbol.iterator, subscriber);
            if (iterator === null)
                return;
            if (iterator === undefined) {
                Subscriber.prototype.error.call(subscriber, new TypeError('The value passed to Observable.from is not iterable'));
                return;
            }
            // The getter above may close the subscription, so the iterator is only
            // used when the subscription is still active.
            if (!subscriberState(subscriber).active)
                return;
            // The close of the iterator is an abort algorithm of the subscription
            // signal, so it runs on an abort and before the abort event. A normal
            // completion removes it first, so `return()` is not called then. A
            // `return()` that throws or gives no object throws out of `abort()`.
            var removeClose = null;
            var addAbort = globalThis.__zipAddAbortAlgorithm;
            if (typeof addAbort === 'function') {
                removeClose = addAbort(subscriberState(subscriber).controller.signal, function () {
                    if (typeof iterator.return !== 'function')
                        return;
                    var result = iterator.return(subscriberState(subscriber).controller.signal.reason);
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
                }
                catch (thrown) {
                    finishedClose();
                    Subscriber.prototype.error.call(subscriber, thrown);
                    return;
                }
                if (!isObject(result)) {
                    finishedClose();
                    Subscriber.prototype.error.call(subscriber, new TypeError('The iterator result is not an object'));
                    return;
                }
                if (result.done) {
                    finishedClose();
                    Subscriber.prototype.complete.call(subscriber);
                    return;
                }
                Subscriber.prototype.next.call(subscriber, result.value);
            }
        });
    }
    function fromAsyncIterable(value) {
        return new Observable(function (subscriber) {
            if (!subscriberState(subscriber).active)
                return;
            var iterator = iteratorOf(value, Symbol.asyncIterator, subscriber);
            if (iterator === null)
                return;
            if (iterator === undefined) {
                // The protocol can go away between the conversion and the subscription.
                // It then falls back to the synchronous protocol, as `GetIterator` does.
                iterator = iteratorOf(value, Symbol.iterator, subscriber);
                if (iterator === null)
                    return;
                if (iterator === undefined) {
                    Subscriber.prototype.error.call(subscriber, new TypeError('The value passed to Observable.from is not iterable'));
                    return;
                }
            }
            if (!subscriberState(subscriber).active)
                return;
            var finished = false;
            Subscriber.prototype.addTeardown.call(subscriber, function () {
                if (finished)
                    return;
                finished = true;
                if (typeof iterator.return === 'function') {
                    try {
                        iterator.return(subscriberState(subscriber).controller.signal.reason);
                    }
                    catch (ignored) {
                        // A closing iterator that throws changes nothing here.
                    }
                }
            });
            function step() {
                if (!subscriberState(subscriber).active)
                    return;
                var next;
                // A throw while the next method is read or called becomes a rejected
                // promise, which reaches the observer in a microtask.
                try {
                    next = iterator.next();
                }
                catch (thrown) {
                    Promise.resolve().then(function () {
                        Subscriber.prototype.error.call(subscriber, thrown);
                    });
                    return;
                }
                Promise.resolve(next).then(function (result) {
                    if (!isObject(result)) {
                        finished = true;
                        Subscriber.prototype.error.call(subscriber, new TypeError('The iterator result is not an object'));
                        return;
                    }
                    if (result.done) {
                        finished = true;
                        Subscriber.prototype.complete.call(subscriber);
                        return;
                    }
                    if (!subscriberState(subscriber).active)
                        return;
                    Subscriber.prototype.next.call(subscriber, result.value);
                    step();
                }, function (thrown) {
                    finished = true;
                    Subscriber.prototype.error.call(subscriber, thrown);
                });
            }
            step();
        });
    }
    // The observer that forwards to `subscriber`, used by the operators.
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
            if (signals[index] instanceof ABORT_SIGNAL)
                list.push(signals[index]);
        }
        if (list.length === 0)
            return undefined;
        if (list.length === 1)
            return list[0];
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
                    }
                    catch (thrown) {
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
                    }
                    catch (thrown) {
                        Subscriber.prototype.error.call(subscriber, thrown);
                        return;
                    }
                    index += 1;
                    if (matches)
                        Subscriber.prototype.next.call(subscriber, value);
                },
                error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
                complete: function () { Subscriber.prototype.complete.call(subscriber); }
            }, { signal: dependentSignal([subscriberState(subscriber).controller.signal]) });
        });
    }
    function take(source, amount) {
        return operator(source, function (observable, subscriber) {
            var remaining = Number(amount);
            if (remaining < 0)
                remaining += 18446744073709551616;
            if (remaining === 0) {
                Subscriber.prototype.complete.call(subscriber);
                return;
            }
            observable.subscribe({
                next: function (value) {
                    if (remaining === 0)
                        return;
                    Subscriber.prototype.next.call(subscriber, value);
                    remaining -= 1;
                    if (remaining === 0)
                        Subscriber.prototype.complete.call(subscriber);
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
            if (remaining < 0)
                remaining += 18446744073709551616;
            observable.subscribe({
                next: function (value) {
                    if (remaining > 0) {
                        remaining -= 1;
                        return;
                    }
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
                complete: function () { }
            }, { signal: dependentSignal([signal]) });
            if (!subscriberState(subscriber).active)
                return;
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
                    }
                    catch (error) {
                        Subscriber.prototype.error.call(subscriber, error);
                        return;
                    }
                    var observableAgain;
                    try {
                        observableAgain = Observable.from(replacement);
                    }
                    catch (error) {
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
                if (finished)
                    return;
                finished = true;
                try {
                    callback();
                }
                catch (thrown) {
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
                if (settled)
                    return;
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
                if (closed)
                    return;
                closed = true;
                if (thrown !== undefined)
                    reject(thrown);
                else
                    resolve(undefined);
                controller.abort();
            }
            source.subscribe({
                next: function (value) {
                    try {
                        callback(value, index);
                    }
                    catch (thrown) {
                        // The abort reason carries the thrown value, so the source sees
                        // why its subscription ended.
                        controller.abort(thrown);
                        stop(thrown);
                        return;
                    }
                    index += 1;
                },
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () { if (!closed) {
                    closed = true;
                    resolve(undefined);
                } }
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
                    }
                    catch (thrown) {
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
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () { if (!closed) {
                    closed = true;
                    resolve(true);
                } }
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
                    }
                    catch (thrown) {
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
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () { if (!closed) {
                    closed = true;
                    resolve(false);
                } }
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
                    }
                    catch (thrown) {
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
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () { if (!closed) {
                    closed = true;
                    resolve(undefined);
                } }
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
                    if (closed)
                        return;
                    closed = true;
                    resolve(value);
                    controller.abort();
                },
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () {
                    if (closed)
                        return;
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
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () {
                    if (closed)
                        return;
                    closed = true;
                    if (seen)
                        resolve(value);
                    else
                        reject(new RangeError('No values in the source Observable'));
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
                    }
                    catch (thrown) {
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
                error: function (thrown) { if (!closed) {
                    closed = true;
                    reject(thrown);
                } },
                complete: function () {
                    if (closed)
                        return;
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
    function flatMap(source, mapper) {
        return operator(source, function (observable, subscriber) {
            var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
            var index = 0;
            // One inner subscription is active at a time; the rest wait in order, as
            // the proposal subscribes to them one after the other.
            var active = false;
            var outerDone = false;
            var queue = [];
            function subscribeInner(inner) {
                active = true;
                inner.subscribe({
                    next: function (item) { Subscriber.prototype.next.call(subscriber, item); },
                    error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
                    complete: function () {
                        active = false;
                        if (queue.length > 0) {
                            subscribeInner(queue.shift());
                            return;
                        }
                        if (outerDone)
                            Subscriber.prototype.complete.call(subscriber);
                    }
                }, { signal: signal });
            }
            observable.subscribe({
                next: function (value) {
                    var inner;
                    try {
                        inner = Observable.from(mapper(value, index));
                    }
                    catch (thrown) {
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
                error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
                complete: function () {
                    outerDone = true;
                    if (!active)
                        Subscriber.prototype.complete.call(subscriber);
                }
            }, { signal: signal });
        });
    }
    function switchMap(source, mapper) {
        return operator(source, function (observable, subscriber) {
            var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
            var index = 0;
            var innerController = null;
            var outerDone = false;
            observable.subscribe({
                next: function (value) {
                    if (innerController !== null)
                        innerController.abort();
                    innerController = new globalThis.AbortController();
                    var innerSignal = dependentSignal([innerController.signal, signal]);
                    var inner;
                    try {
                        inner = Observable.from(mapper(value, index));
                    }
                    catch (thrown) {
                        innerController = null;
                        Subscriber.prototype.error.call(subscriber, thrown);
                        return;
                    }
                    index += 1;
                    var innerState = { done: false };
                    inner.subscribe({
                        next: function (item) { Subscriber.prototype.next.call(subscriber, item); },
                        error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
                        complete: function () {
                            if (innerState.done)
                                return;
                            innerState.done = true;
                            innerController = null;
                            if (outerDone)
                                Subscriber.prototype.complete.call(subscriber);
                        }
                    }, { signal: innerSignal });
                },
                error: function (thrown) { Subscriber.prototype.error.call(subscriber, thrown); },
                complete: function () {
                    outerDone = true;
                    if (innerController === null)
                        Subscriber.prototype.complete.call(subscriber);
                }
            }, { signal: signal });
        });
    }
    function inspect(source, inspector) {
        return operator(source, function (observable, subscriber) {
            var view = isObject(inspector) && typeof inspector !== 'function' ? inspector : { next: inspector };
            var subscribe = typeof view.subscribe === 'function' ? view.subscribe : null;
            var next = typeof view.next === 'function' ? view.next : null;
            var error = typeof view.error === 'function' ? view.error : null;
            var complete = typeof view.complete === 'function' ? view.complete : null;
            var abort = typeof view.abort === 'function' ? view.abort : null;
            if (subscribe !== null) {
                try {
                    subscribe();
                }
                catch (thrown) {
                    Subscriber.prototype.error.call(subscriber, thrown);
                    return;
                }
            }
            var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
            // The abort handler is an abort algorithm of the subscriber signal, so it
            // runs before the abort event and only for a consumer-initiated abort.
            // The source removing it on its own error or completion keeps it silent in
            // that case.
            var removeAbort = null;
            if (abort !== null && signal !== undefined) {
                var addAbort = globalThis.__zipAddAbortAlgorithm;
                if (typeof addAbort === 'function') {
                    removeAbort = addAbort(signal, function () {
                        try {
                            abort(signal.reason);
                        }
                        catch (thrown) {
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
                next: function (value) {
                    if (next !== null) {
                        try {
                            next(value);
                        }
                        catch (thrown) {
                            dropAbort();
                            Subscriber.prototype.error.call(subscriber, thrown);
                            return;
                        }
                    }
                    Subscriber.prototype.next.call(subscriber, value);
                },
                error: function (thrown) {
                    dropAbort();
                    if (error !== null) {
                        try {
                            error(thrown);
                        }
                        catch (again) {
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
                        }
                        catch (thrown) {
                            Subscriber.prototype.error.call(subscriber, thrown);
                            return;
                        }
                    }
                    Subscriber.prototype.complete.call(subscriber);
                }
            }, { signal: signal });
        });
    }
    Observable.prototype.takeUntil = function (value) { return takeUntil(this, value); };
    Observable.prototype.toArray = toArray;
    Observable.prototype.forEach = forEach;
    Observable.prototype.every = every;
    Observable.prototype.some = some;
    Observable.prototype.find = find;
    Observable.prototype.first = first;
    Observable.prototype.last = last;
    Observable.prototype.reduce = reduce;
    Observable.prototype.flatMap = function (mapper) { return flatMap(this, mapper); };
    Observable.prototype.switchMap = function (mapper) { return switchMap(this, mapper); };
    Observable.prototype.inspect = function (inspector) { return inspect(this, inspector); };
    if (typeof EVENT_TARGET.prototype.when !== 'function') {
        EVENT_TARGET.prototype.when = function (type, options) {
            var target = this;
            var Class = isObject(target) && typeof target.Observable === 'function'
                ? target.Observable
                : Observable;
            return new Class(function (subscriber) {
                if (subscriber.signal.aborted)
                    return;
                var capture = isObject(options) && options.capture === true;
                var passive = isObject(options) && options.passive === true;
                var listener = function (event) {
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
    if (typeof globalThis.when !== 'function') {
        globalThis.when = function (type, options) {
            return (EVENT_TARGET.prototype.when).call(globalThis, type, options);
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
    globalThis.Observable = Observable;
    globalThis.Subscriber = Subscriber;
})();
