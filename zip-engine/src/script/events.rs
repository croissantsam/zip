//! The DOM event system exposed to page scripts.
//!
//! `Event`, `CustomEvent` and `EventTarget` live in JavaScript over the
//! existing wrappers. A wrapper carries a stable `__node` identifier, so every
//! wrapper of one node shares one listener list, and `document` is a target of
//! its own. Dispatch walks the parent chain through the `parentNode` binding,
//! so bubbling needs no host callback per hop and the document stays private.

use crate::error::EngineError;
use v8::PinScope;

/// The source of the event classes, installed once per realm.
///
/// Listeners are called through the JavaScript `call`, so a listener keeps the
/// target's wrapper as `this`. A listener that throws is reported as zero
/// effect: the dispatch continues with the next listener.
const EVENTS: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipEventsInstalled) return;
  globalThis.__zipEventsInstalled = true;

  var documentTarget = globalThis.document;
  var listeners = new Map();
  var states = new WeakMap();
  var objectIds = new WeakMap();
  var nextObjectId = 1;

  function stateOf(event) {
    var state = states.get(event);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function invalidState(message) {
    var error = new Error(message);
    error.name = 'InvalidStateError';
    return error;
  }

  function noType(name) {
    return new TypeError("Failed to construct '" + name + "': 1 argument required, but only 0 present.");
  }

  // Returns a stable key for one dispatch target. All wrappers of a node share
  // their key, and every document node counts as the document global.
  function keyOf(target) {
    if (target === documentTarget) return 'document';
    if (target === null || typeof target !== 'object') return null;
    if (target.nodeType === 9) return 'document';
    var id = target.__node;
    if (typeof id === 'number') return 'node:' + id;
    var extra = objectIds.get(target);
    if (extra === undefined) {
      extra = nextObjectId;
      nextObjectId += 1;
      objectIds.set(target, extra);
    }
    return 'object:' + extra;
  }

  function parentOf(target) {
    if (target === null || target === undefined || target === documentTarget) return null;
    var parent = target.parentNode;
    return parent === undefined ? null : parent;
  }

  function listFor(key, type, create) {
    var byType = listeners.get(key);
    if (byType === undefined) {
      if (!create) return null;
      byType = new Map();
      listeners.set(key, byType);
    }
    var list = byType.get(type);
    if (list === undefined) {
      if (!create) return null;
      list = [];
      byType.set(type, list);
    }
    return list;
  }

  function removeListener(key, type, listener) {
    listener.removed = true;
    var list = listFor(key, type, false);
    if (list === null) return;
    var index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  }

  function optionsOf(options) {
    if (options === null || typeof options !== 'object') {
      return { capture: Boolean(options), once: false, passive: false };
    }
    return {
      capture: Boolean(options.capture),
      once: Boolean(options.once),
      passive: Boolean(options.passive)
    };
  }

  function addEventListener(type, callback, options) {
    if (callback === null || callback === undefined) return;
    var key = keyOf(this);
    if (key === null) return;
    var options = optionsOf(options);
    var list = listFor(key, String(type), true);
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].callback === callback && list[i].capture === options.capture) return;
    }
    list.push({
      callback: callback,
      capture: options.capture,
      once: options.once,
      passive: options.passive,
      removed: false
    });
  }

  function removeEventListener(type, callback, options) {
    var key = keyOf(this);
    if (key === null) return;
    var capture = optionsOf(options).capture;
    var list = listFor(key, String(type), false);
    if (list === null) return;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].callback === callback && list[i].capture === capture) {
        removeListener(key, String(type), list[i]);
        return;
      }
    }
  }

  function callListener(listener, currentTarget, event) {
    var callback = listener.callback;
    if (typeof callback === 'function') {
      callback.call(currentTarget, event);
    } else if (typeof callback.handleEvent === 'function') {
      callback.handleEvent(event);
    }
  }

  // Calls the listeners of one target. `phase` selects capture listeners, bubble
  // listeners, or both at the target. The list is copied first, so a listener
  // added during the call waits for the next dispatch.
  function invoke(event, state, currentTarget, phase) {
    var key = keyOf(currentTarget);
    if (key === null) return;
    var list = listFor(key, state.type, false);
    if (list === null || list.length === 0) return;
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i += 1) {
      var listener = snapshot[i];
      if (listener.removed) continue;
      if (phase === 1 && !listener.capture) continue;
      if (phase === 3 && listener.capture) continue;
      if (listener.once) removeListener(key, state.type, listener);
      state.currentTarget = currentTarget;
      state.passive = listener.passive;
      try {
        callListener(listener, currentTarget, event);
      } catch (error) {
        state.errors += 1;
      }
      state.passive = false;
      if (state.stopImmediate) return;
    }
  }

  function dispatchEvent(event) {
    var state = states.get(event);
    if (state === undefined) {
      throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");
    }
    if (state.dispatching) {
      throw invalidState('The event is already being dispatched.');
    }
    if (!state.initialized) {
      throw invalidState('The event has not been initialized.');
    }
    if (keyOf(this) === null) return true;

    var path = [this];
    var current = parentOf(this);
    while (current !== null && current !== undefined) {
      if (keyOf(current) === 'document') {
        // Listeners of the document node and of the `document` global share
        // one list, so the path names the global.
        path.push(documentTarget);
        break;
      }
      path.push(current);
      current = parentOf(current);
    }
    // The window is the last target of a document tree, as the DOM path has it.
    if (path[path.length - 1] === documentTarget) path.push(globalThis);

    var root = path.length - 1;
    state.target = this;
    state.path = path.slice();
    state.phase = 0;
    state.currentTarget = null;
    state.stop = false;
    state.stopImmediate = false;
    state.dispatching = true;
    try {
      var index;
      for (index = root; index > 0 && !state.stop; index -= 1) {
        state.phase = 1;
        invoke(event, state, path[index], 1);
      }
      if (!state.stop) {
        // At the target the capture listeners run before the bubble listeners,
        // and a stopped capture listener also stops the bubble listeners.
        state.phase = 2;
        invoke(event, state, path[0], 1);
        if (!state.stop) invoke(event, state, path[0], 3);
        for (index = 1; index <= root && state.bubbles && !state.stop; index += 1) {
          state.phase = 3;
          invoke(event, state, path[index], 3);
        }
      }
    } finally {
      state.dispatching = false;
      state.stop = false;
      state.stopImmediate = false;
      state.currentTarget = null;
      state.phase = 0;
      state.passive = false;
      state.path = [];
    }
    return !state.canceled;
  }

  function EventTarget() {}

  EventTarget.prototype.addEventListener = addEventListener;
  EventTarget.prototype.removeEventListener = removeEventListener;
  EventTarget.prototype.dispatchEvent = dispatchEvent;
  Object.defineProperty(EventTarget.prototype, 'constructor', {
    value: EventTarget, writable: true, configurable: true
  });

  function Event(type, eventInitDict) {
    if (!(this instanceof Event)) {
      throw new TypeError("Failed to construct 'Event': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('Event');
    var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
    states.set(this, {
      type: String(type),
      bubbles: Boolean(init.bubbles),
      cancelable: Boolean(init.cancelable),
      composed: Boolean(init.composed),
      canceled: false,
      stop: false,
      stopImmediate: false,
      passive: false,
      dispatching: false,
      initialized: true,
      target: null,
      currentTarget: null,
      phase: 0,
      path: [],
      errors: 0,
      detail: null,
      timeStamp: Date.now()
    });
  }

  function getter(object, name, read) {
    Object.defineProperty(object, name, { get: read, configurable: true });
  }

  function setter(object, name, write) {
    Object.defineProperty(object, name, { set: write, configurable: true });
  }

  function constant(object, name, value) {
    Object.defineProperty(object, name, {
      value: value, writable: false, enumerable: true, configurable: false
    });
  }

  function field(name) {
    return function () { return stateOf(this)[name]; };
  }

  getter(Event.prototype, 'type', field('type'));
  getter(Event.prototype, 'target', field('target'));
  getter(Event.prototype, 'srcElement', field('target'));
  getter(Event.prototype, 'currentTarget', field('currentTarget'));
  getter(Event.prototype, 'eventPhase', field('phase'));
  getter(Event.prototype, 'bubbles', field('bubbles'));
  getter(Event.prototype, 'cancelable', field('cancelable'));
  getter(Event.prototype, 'composed', field('composed'));
  getter(Event.prototype, 'defaultPrevented', field('canceled'));
  getter(Event.prototype, 'timeStamp', field('timeStamp'));
  getter(Event.prototype, 'isTrusted', function () { return false; });
  getter(Event.prototype, 'returnValue', function () {
    return !stateOf(this).canceled;
  });
  getter(Event.prototype, 'cancelBubble', field('stop'));

  Event.prototype.preventDefault = function () {
    var state = stateOf(this);
    if (state.cancelable && !state.passive) state.canceled = true;
  };
  Event.prototype.stopPropagation = function () {
    stateOf(this).stop = true;
  };
  Event.prototype.stopImmediatePropagation = function () {
    var state = stateOf(this);
    state.stop = true;
    state.stopImmediate = true;
  };
  Event.prototype.composedPath = function () {
    return stateOf(this).path.slice();
  };
  Event.prototype.initEvent = function (type, bubbles, cancelable) {
    if (arguments.length < 1) throw noType('initEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    state.initialized = true;
    state.target = null;
    state.type = String(type);
    state.bubbles = Boolean(bubbles);
    state.cancelable = Boolean(cancelable);
    state.canceled = false;
    state.stop = false;
    state.stopImmediate = false;
  };

  setter(Event.prototype, 'returnValue', function (value) {
    var state = stateOf(this);
    if (value === false && state.cancelable && !state.passive) state.canceled = true;
  });
  setter(Event.prototype, 'cancelBubble', function (value) {
    if (value) stateOf(this).stop = true;
  });

  constant(Event, 'NONE', 0);
  constant(Event, 'CAPTURING_PHASE', 1);
  constant(Event, 'AT_TARGET', 2);
  constant(Event, 'BUBBLING_PHASE', 3);
  constant(Event.prototype, 'NONE', 0);
  constant(Event.prototype, 'CAPTURING_PHASE', 1);
  constant(Event.prototype, 'AT_TARGET', 2);
  constant(Event.prototype, 'BUBBLING_PHASE', 3);
  Object.defineProperty(Event.prototype, 'constructor', {
    value: Event, writable: true, configurable: true
  });

  function CustomEvent(type, eventInitDict) {
    if (arguments.length < 1) throw noType('CustomEvent');
    Event.call(this, type, eventInitDict);
    var detail = eventInitDict === undefined || eventInitDict === null
      ? undefined
      : eventInitDict.detail;
    states.get(this).detail = detail === undefined ? null : detail;
  }

  CustomEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(CustomEvent.prototype, 'constructor', {
    value: CustomEvent, writable: true, configurable: true
  });
  getter(CustomEvent.prototype, 'detail', function () {
    return stateOf(this).detail;
  });
  CustomEvent.prototype.initCustomEvent = function (type, bubbles, cancelable, detail) {
    if (arguments.length < 1) throw noType('initCustomEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    this.initEvent(type, bubbles, cancelable);
    state.detail = detail === undefined ? null : detail;
  };

  function notSupported(name) {
    var error = new Error("The interface '" + name + "' is not supported.");
    error.name = 'NotSupportedError';
    return error;
  }

  // `document.createEvent` returns an uninitialized event, as the legacy API
  // requires. Only the interfaces this engine knows are available.
  function createEvent(interfaceName) {
    var name = String(interfaceName);
    var event;
    if (name === 'Event' || name === 'Events' || name === 'HTMLEvents') {
      event = new Event('');
    } else if (name === 'CustomEvent') {
      event = new CustomEvent('');
    } else {
      throw notSupported(name);
    }
    states.get(event).initialized = false;
    return event;
  }

  globalThis.Event = Event;
  globalThis.CustomEvent = CustomEvent;
  globalThis.EventTarget = EventTarget;

  // Nodes and the document become event targets. The methods are shared, and a
  // wrapper of any node of one document reaches the same listener list.
  var nodePrototype = globalThis.__zipPrototypes.node;
  Object.defineProperty(nodePrototype, 'addEventListener', {
    value: addEventListener, writable: true, configurable: true
  });
  Object.defineProperty(nodePrototype, 'removeEventListener', {
    value: removeEventListener, writable: true, configurable: true
  });
  Object.defineProperty(nodePrototype, 'dispatchEvent', {
    value: dispatchEvent, writable: true, configurable: true
  });
  // The node prototype inherits from EventTarget, so the document and every
  // node stay in the DOM prototype chain and are event targets too.
  Object.setPrototypeOf(nodePrototype, EventTarget.prototype);
  Object.defineProperty(documentTarget, 'createEvent', {
    value: createEvent, writable: true, configurable: true
  });
})();
"#;

/// Installs the event classes and makes `document` an event target.
///
/// The caller runs this after it installs the DOM classes and the `document`
/// global, because the source reads `globalThis.document` and
/// `globalThis.__zipPrototypes`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let source =
        v8::String::new(scope, EVENTS).ok_or_else(|| error("cannot allocate the event classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the event classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the event classes"))?;
    Ok(())
}

/// Builds a typed error for a host binding failure.
fn error(message: &str) -> EngineError {
    EngineError::ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}
