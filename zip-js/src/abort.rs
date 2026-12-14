//! `AbortController` and `AbortSignal`.
//!
//! The feature-module contract is in [`super`]. A signal is an `EventTarget`
//! over the classes that `events` installs, so this module runs after it in
//! every realm. The abort of a signal marks it, then marks every dependent
//! signal of `AbortSignal.any`, and only then dispatches the `abort` events in
//! that order, as the DOM standard has it: a listener reads every aborted
//! signal before any event fires.
//!
//! `onabort` is an accessor of this module, not of `events`, because the event
//! module installs its handler attributes on the element prototypes and the
//! window. The accessor adds and removes an `abort` listener, so the handler
//! keeps its place among the listeners of the signal.

use super::bindings::error;
use crate::ScriptError;
use v8::PinScope;

/// The classes, their state and the abort algorithm.
const ABORT: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipAbortInstalled === true) {
    return;
  }
  globalThis.__zipAbortInstalled = true;

  var EVENT_TARGET = globalThis.EventTarget;
  if (typeof EVENT_TARGET !== 'function') {
    return;
  }

  // One state per signal: whether it is aborted, its reason, the signals it
  // controls, and the root signal a dependent listens to.
  var STATES = new WeakMap();
  // One handler per signal and name, so a second `onabort` replaces the first.
  var HANDLERS = new WeakMap();

  function stateOf(signal) {
    var state = STATES.get(signal);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function abortError() {
    return new globalThis.DOMException(
      'signal is aborted without reason', 'AbortError');
  }

  function timeoutError() {
    return new globalThis.DOMException('signal timed out', 'TimeoutError');
  }

  function makeSignal() {
    var signal = Object.create(AbortSignal.prototype);
    STATES.set(signal, {
      aborted: false,
      reason: undefined,
      dependents: [],
      root: null
    });
    return signal;
  }

  // The signal a dependent listens to: a composite signal follows its own
  // root, so every dependent hangs from the originating signal as the DOM
  // standard says.
  function rootOf(signal) {
    var state = stateOf(signal);
    return state.root === null ? signal : state.root;
  }

  // Marks `signal` aborted, then the signals it controls from the root down,
  // and returns them in the order their events fire. A signal already marked
  // stops the walk, so a reentrant abort marks nothing twice.
  function markAborted(signal, reason) {
    var state = stateOf(signal);
    if (state.aborted) return [];
    state.aborted = true;
    state.reason = reason;
    var order = [signal];
    var dependents = state.dependents.slice();
    for (var index = 0; index < dependents.length; index += 1) {
      var marked = markAborted(dependents[index], reason);
      for (var inner = 0; inner < marked.length; inner += 1) {
        order.push(marked[inner]);
      }
    }
    state.dependents = [];
    return order;
  }

  function fireAbort(signals) {
    for (var index = 0; index < signals.length; index += 1) {
      var event = new globalThis.Event('abort');
      signals[index].dispatchEvent(event);
    }
  }

  function abortSignal(signal, reason) {
    fireAbort(markAborted(signal, reason));
  }

  function AbortSignal() {
    throw new TypeError('Illegal constructor');
  }
  AbortSignal.prototype = Object.create(EVENT_TARGET.prototype);
  Object.defineProperty(AbortSignal.prototype, 'constructor', {
    value: AbortSignal, writable: true, configurable: true
  });

  function getter(name, read) {
    Object.defineProperty(AbortSignal.prototype, name, {
      get: read, configurable: true
    });
  }

  getter('aborted', function () {
    return stateOf(this).aborted;
  });
  getter('reason', function () {
    return stateOf(this).reason;
  });

  AbortSignal.prototype.throwIfAborted = function () {
    var state = stateOf(this);
    if (state.aborted) throw state.reason;
  };

  // `onabort` adds one listener. A second assignment replaces the first, and
  // `null` removes it, so the handler keeps its place in the listener list.
  Object.defineProperty(AbortSignal.prototype, 'onabort', {
    configurable: true,
    enumerable: true,
    get: function () {
      var known = HANDLERS.get(this);
      var entry = known === undefined ? undefined : known.get('onabort');
      return entry === undefined ? null : entry.fn;
    },
    set: function (value) {
      var known = HANDLERS.get(this);
      if (known === undefined) {
        known = new Map();
        HANDLERS.set(this, known);
      }
      var previous = known.get('onabort');
      if (previous !== undefined && previous.fn !== null) {
        this.removeEventListener('abort', previous.fn);
      }
      var fn = typeof value === 'function' ? value : null;
      known.set('onabort', { fn: fn });
      if (fn !== null) this.addEventListener('abort', fn);
    }
  });

  // A signal that is already aborted fires no event: nothing was aborted by
  // the call, so no listener hears of it.
  function preAborted(reason) {
    var signal = makeSignal();
    stateOf(signal).aborted = true;
    stateOf(signal).reason = reason;
    return signal;
  }

  AbortSignal.abort = function (reason) {
    return preAborted(reason === undefined ? abortError() : reason);
  };

  AbortSignal.timeout = function (milliseconds) {
    var delay = Number(milliseconds);
    if (!isFinite(delay) || delay < 0) {
      throw new TypeError('The delay of AbortSignal.timeout is not a valid number');
    }
    var signal = makeSignal();
    globalThis.setTimeout(function () {
      abortSignal(signal, timeoutError());
    }, delay);
    return signal;
  };

  AbortSignal.any = function (signals) {
    var list = [];
    var index;
    if (signals !== null && signals !== undefined && typeof signals !== 'string') {
      for (index = 0; index < signals.length; index += 1) {
        list.push(signals[index]);
      }
    }
    // A source that is already aborted decides the composite signal at once,
    // and the first such source gives the reason.
    for (index = 0; index < list.length; index += 1) {
      var source = list[index];
      var state = stateOf(source);
      if (state.aborted) return preAborted(state.reason);
    }
    var composite = makeSignal();
    var compositeState = stateOf(composite);
    for (index = 0; index < list.length; index += 1) {
      var root = rootOf(list[index]);
      var rootState = stateOf(root);
      compositeState.root = root;
      rootState.dependents.push(composite);
    }
    return composite;
  };

  function AbortController() {
    if (!(this instanceof AbortController)) {
      throw new TypeError("Failed to construct 'AbortController': constructor requires 'new'.");
    }
    var signal = makeSignal();
    Object.defineProperty(this, '__signal', {
      value: signal, writable: false, configurable: false
    });
  }

  Object.defineProperty(AbortController.prototype, 'signal', {
    configurable: true,
    enumerable: true,
    get: function () {
      if (!(this instanceof AbortController)) {
        throw new TypeError('Illegal invocation');
      }
      return this.__signal;
    }
  });

  AbortController.prototype.abort = function (reason) {
    if (!(this instanceof AbortController)) {
      throw new TypeError('Illegal invocation');
    }
    abortSignal(this.__signal, reason === undefined ? abortError() : reason);
  };

  Object.defineProperty(AbortSignal, 'prototype', {
    writable: false, configurable: false
  });
  Object.defineProperty(AbortController, 'prototype', {
    writable: false, configurable: false
  });

  globalThis.AbortSignal = AbortSignal;
  globalThis.AbortController = AbortController;
})();
"#;

/// Installs `AbortController` and `AbortSignal` in the realm.
///
/// The caller runs this after [`super::events`], because a signal is an
/// `EventTarget` and the source reads `globalThis.EventTarget`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        v8::String::new(scope, ABORT).ok_or_else(|| error("cannot allocate the abort classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the abort classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the abort classes"))?;
    Ok(())
}
