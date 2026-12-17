//! `BroadcastChannel`, `window.status` and `navigator.userActivation`.
//!
//! The feature-module contract is in [`super`]. A channel belongs to the realm,
//! so a page and each of its frames get their own set, and a message reaches
//! the other channels of the same name in that realm. A page that a host
//! reloads starts with no channel, which is the documented limit of this
//! module.
//!
//! `window.status` is a string the page reads and writes; nothing paints it.
//! `navigator.userActivation` answers false for both of its flags, because the
//! engine has no user activation of its own yet.

use crate::ScriptError;
use v8::PinScope;

/// The `BroadcastChannel` class, `window.status` and `navigator.userActivation`.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipBroadcastClasses === true) {
    return;
  }
  globalThis.__zipBroadcastClasses = true;

  // The channels of one realm, by name, so a message reaches the others.
  var CHANNELS = new Map();

  function BroadcastChannel(name) {
    if (new.target === undefined) {
      throw new TypeError(
        "Failed to construct 'BroadcastChannel': Please use the 'new' operator");
    }
    var key = name === undefined ? '' : String(name);
    Object.defineProperty(this, '__zipChannelName', {
      value: key, writable: false, enumerable: false, configurable: false
    });
    Object.defineProperty(this, '__zipChannelClosed', {
      value: false, writable: true, enumerable: false, configurable: false
    });
    var list = CHANNELS.get(key);
    if (list === undefined) {
      list = [];
      CHANNELS.set(key, list);
    }
    list.push(this);
  }
  Object.setPrototypeOf(BroadcastChannel.prototype, EventTarget.prototype);
  Object.defineProperty(BroadcastChannel.prototype, 'constructor', {
    value: BroadcastChannel, writable: true, configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, Symbol.toStringTag, {
    value: 'BroadcastChannel', configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'name', {
    get: function () { return this.__zipChannelName; },
    configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'onmessage', {
    get: function () {
      var handler = this.__zipChannelHandler;
      return handler === undefined ? null : handler;
    },
    set: function (value) {
      var previous = this.__zipChannelHandler;
      if (previous !== undefined && previous !== null) {
        this.removeEventListener('message', previous);
      }
      var next = typeof value === 'function' ? value : null;
      Object.defineProperty(this, '__zipChannelHandler', {
        value: next === null ? undefined : next,
        writable: true, enumerable: false, configurable: true
      });
      if (next !== null) {
        this.addEventListener('message', next);
      }
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'onmessageerror', {
    get: function () { return null; },
    set: function (value) { void value; },
    enumerable: true,
    configurable: true
  });

  // A message reaches the other open channels of the same name, in a task.
  function deliver(source, data) {
    var list = CHANNELS.get(source.__zipChannelName);
    if (list === undefined) {
      return;
    }
    var targets = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index] !== source && list[index].__zipChannelClosed !== true) {
        targets.push(list[index]);
      }
    }
    if (targets.length === 0) {
      return;
    }
    var send = function () {
      for (var step = 0; step < targets.length; step++) {
        var target = targets[step];
        if (target.__zipChannelClosed === true) {
          continue;
        }
        var event = new MessageEvent('message', { data: data });
        target.dispatchEvent(event);
      }
    };
    if (typeof globalThis.setTimeout === 'function') {
      globalThis.setTimeout(send, 0);
    } else {
      send();
    }
  }

  Object.defineProperty(BroadcastChannel.prototype, 'postMessage', {
    value: function postMessage(data) {
      if (this.__zipChannelClosed === true) {
        throw new DOMException('The channel is closed', 'InvalidStateError');
      }
      deliver(this, data);
    },
    writable: true, configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'close', {
    value: function close() {
      if (this.__zipChannelClosed === true) {
        return;
      }
      this.__zipChannelClosed = true;
      var list = CHANNELS.get(this.__zipChannelName);
      if (list === undefined) {
        return;
      }
      var index = list.indexOf(this);
      if (index >= 0) {
        list.splice(index, 1);
      }
      if (list.length === 0) {
        CHANNELS.delete(this.__zipChannelName);
      }
    },
    writable: true, configurable: true
  });
  globalThis.BroadcastChannel = BroadcastChannel;

  // `window.status` is a string the page reads and writes; nothing paints it.
  var statusText = '';
  Object.defineProperty(globalThis, 'status', {
    get: function () { return statusText; },
    set: function (value) { statusText = String(value); },
    enumerable: true,
    configurable: true
  });

  // A trusted click in the harness sets the activation flag for the page.
  if (globalThis.navigator !== undefined && globalThis.navigator !== null) {
    Object.defineProperty(globalThis.navigator, 'userActivation', {
      get: function () {
        var active = globalThis.__zipUserActivationActive === true;
        return {
          isActive: active,
          hasBeenActive: active
        };
      },
      enumerable: true,
      configurable: true
    });
  }
})();
"#;

/// Installs the broadcast channel, `window.status` and `navigator.userActivation`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the broadcast channel".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}
