//! `customElements`: the registry of the defined custom element names.
//!
//! The registry holds one constructor per name. `define` checks the name and
//! the constructor, `get` and `getName` read it back, and `whenDefined` answers
//! a promise that settles on the definition. A name the standard reserves is
//! refused with a `SyntaxError`.
//!
//! An element does not upgrade yet: the element factory of the bindings makes
//! every element with the prototype of its tag, and `HTMLElement` is not
//! constructible. A definition therefore stands, but a created element keeps
//! the surface of its tag. That limit is written in `AGENTS.md`.

use super::bindings::string;
use crate::ScriptError;
use v8::PinScope;

/// The registry and its JavaScript side.
const REGISTRY: &str = r#"
(function () {
  'use strict';

  if (globalThis.customElements !== undefined) {
    return;
  }

  var DEFINITIONS = new Map();
  var WAITING = new Map();

  // A custom element name: a lowercase ASCII letter, one hyphen, and no
  // uppercase ASCII letter anywhere.
  var VALID = /^[a-z][^A-Z]*-[^A-Z]*$/;
  // The names the standard keeps for its own use.
  var RESERVED = {
    'annotation-xml': true, 'color-profile': true, 'font-face': true,
    'font-face-src': true, 'font-face-uri': true, 'font-face-format': true,
    'font-face-name': true, 'missing-glyph': true
  };

  function isValid(name) {
    return VALID.test(name) && RESERVED[name] !== true;
  }

  function syntaxError(message) {
    return new DOMException(message, 'SyntaxError');
  }

  function CustomElementRegistry() {
    throw new TypeError('Illegal constructor');
  }

  CustomElementRegistry.prototype.define = function (name, constructor) {
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'define': 2 arguments required.");
    }
    var key = String(name);
    if (!isValid(key)) {
      throw syntaxError("'" + key + "' is not a valid custom element name");
    }
    if (typeof constructor !== 'function') {
      throw new TypeError('The constructor is not callable');
    }
    if (DEFINITIONS.has(key)) {
      throw new DOMException(
        "the name '" + key + "' is already defined", 'NotSupportedError');
    }
    DEFINITIONS.set(key, constructor);
    var waiting = WAITING.get(key);
    if (waiting !== undefined) {
      WAITING.delete(key);
      for (var index = 0; index < waiting.length; index++) {
        waiting[index](constructor);
      }
    }
  };

  CustomElementRegistry.prototype.get = function (name) {
    return DEFINITIONS.get(String(name));
  };

  CustomElementRegistry.prototype.getName = function (constructor) {
    var found = null;
    DEFINITIONS.forEach(function (value, key) {
      if (found === null && value === constructor) {
        found = key;
      }
    });
    return found;
  };

  CustomElementRegistry.prototype.whenDefined = function (name) {
    var key = String(name);
    if (!isValid(key)) {
      return Promise.reject(syntaxError("'" + key + "' is not a valid custom element name"));
    }
    var defined = DEFINITIONS.get(key);
    if (defined !== undefined) {
      return Promise.resolve(defined);
    }
    return new Promise(function (resolve) {
      var waiting = WAITING.get(key);
      if (waiting === undefined) {
        waiting = [];
        WAITING.set(key, waiting);
      }
      waiting.push(resolve);
    });
  };

  var instance = Object.create(CustomElementRegistry.prototype);
  Object.defineProperty(globalThis, 'customElements', {
    value: instance, writable: false, enumerable: true, configurable: true
  });
  globalThis.CustomElementRegistry = CustomElementRegistry;
})();
"#;

/// Installs `customElements` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let failure = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the custom element registry".to_owned(),
    };
    let source = string(scope, REGISTRY).ok_or_else(failure)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(failure)?;
    script.run(scope).ok_or_else(failure)?;
    Ok(())
}
