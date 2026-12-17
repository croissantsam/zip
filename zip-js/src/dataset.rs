//! `DOMStringMap` and `Element.dataset`.
//!
//! The feature-module contract is in [`super`]. The map is a `Proxy` over the
//! `data-*` attributes, so every read walks the element's attributes and the
//! map stays live.
//!
//! The name conversion follows the HTML standard: an attribute name loses its
//! `data-` prefix and each `-` followed by an ASCII lower alpha becomes the
//! upper-case letter. Writing a key runs the conversion backwards, and the
//! local name it gives must be valid.

use super::bindings::{error, set_function, string};
use super::namespaces;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// The `DOMStringMap` class, its proxy and the `dataset` getter.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var MAPS = new WeakMap();
  var ELEMENTS = new WeakMap();

  function isUpper(character) {
    return character >= 'A' && character <= 'Z';
  }

  function isLower(character) {
    return character >= 'a' && character <= 'z';
  }

  // Attribute suffix to property name: each "-x" becomes "X".
  function propertyName(suffix) {
    var output = '';
    for (var index = 0; index < suffix.length; index++) {
      var character = suffix[index];
      if (character === '-' && index + 1 < suffix.length && isLower(suffix[index + 1])) {
        output += suffix[index + 1].toUpperCase();
        index++;
      } else {
        output += character;
      }
    }
    return output;
  }

  // Property name to attribute name: each "X" becomes "-x".
  function attributeName(name) {
    var output = '';
    for (var index = 0; index < name.length; index++) {
      var character = name[index];
      output += isUpper(character) ? '-' + character.toLowerCase() : character;
    }
    return 'data-' + output;
  }

  function elementOf(target) {
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  // The name-value pairs, in attribute order.
  function pairsOf(element) {
    var rows = globalThis.__zipAttributeList(element);
    if (rows === null || rows === undefined) {
      throw new TypeError('Illegal invocation');
    }
    var pairs = [];
    for (var index = 0; index < rows.length; index++) {
      var qualified = rows[index][0];
      var prefix = rows[index][2];
      if (prefix !== null || qualified.length < 5 || qualified.slice(0, 5) !== 'data-') {
        continue;
      }
      var suffix = qualified.slice(5);
      var upper = false;
      for (var offset = 0; offset < suffix.length; offset++) {
        if (isUpper(suffix[offset])) {
          upper = true;
          break;
        }
      }
      if (upper) {
        continue;
      }
      pairs.push([propertyName(suffix), rows[index][3]]);
    }
    return pairs;
  }

  function valueOfName(element, name) {
    var pairs = pairsOf(element);
    for (var index = 0; index < pairs.length; index++) {
      if (pairs[index][0] === name) {
        return pairs[index][1];
      }
    }
    return undefined;
  }

  function write(element, name, value) {
    for (var index = 0; index < name.length; index++) {
      if (name[index] === '-' && index + 1 < name.length && isLower(name[index + 1])) {
        throw new DOMException(
          "The property name ('" + name + "') contains a '-' followed by a lower case letter.",
          'SyntaxError'
        );
      }
    }
    var attribute = attributeName(name);
    if (!globalThis.__zipIsValidAttributeName(attribute)) {
      throw new DOMException(
        "The attribute name '" + attribute + "' is not a valid attribute name.",
        'InvalidCharacterError'
      );
    }
    globalThis.__zipAttributeSet(element, attribute, String(value));
  }

  function DOMStringMap() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(DOMStringMap.prototype, 'constructor', {
    value: DOMStringMap, writable: true, configurable: true
  });
  Object.defineProperty(DOMStringMap.prototype, Symbol.toStringTag, {
    value: 'DOMStringMap', configurable: true
  });

  var handler = {
    get: function (target, key) {
      if (typeof key === 'symbol') {
        return target[key];
      }
      var found = valueOfName(elementOf(target), key);
      if (found !== undefined) {
        return found;
      }
      return key in target ? target[key] : undefined;
    },
    set: function (target, key, value) {
      if (typeof key === 'symbol') {
        target[key] = value;
        return true;
      }
      write(elementOf(target), key, value);
      return true;
    },
    deleteProperty: function (target, key) {
      if (typeof key === 'symbol') {
        return delete target[key];
      }
      for (var index = 0; index < key.length; index++) {
        if (key[index] === '-' && index + 1 < key.length && isLower(key[index + 1])) {
          return true;
        }
      }
      var attribute = attributeName(key);
      if (!globalThis.__zipIsValidAttributeName(attribute)) {
        return true;
      }
      var element = elementOf(target);
      globalThis.__zipAttributeRemove(element, attribute, false);
      return true;
    },
    has: function (target, key) {
      if (typeof key === 'symbol') {
        return key in target;
      }
      if (valueOfName(elementOf(target), key) !== undefined) {
        return true;
      }
      return key in target;
    },
    ownKeys: function (target) {
      var pairs = pairsOf(elementOf(target));
      var names = [];
      for (var index = 0; index < pairs.length; index++) {
        names.push(pairs[index][0]);
      }
      return names;
    },
    getOwnPropertyDescriptor: function (target, key) {
      if (typeof key === 'symbol') {
        return Object.getOwnPropertyDescriptor(target, key);
      }
      var found = valueOfName(elementOf(target), key);
      if (found === undefined) {
        return undefined;
      }
      return { value: found, writable: true, enumerable: true, configurable: true };
    },
    defineProperty: function (target, key, descriptor) {
      if (typeof key === 'symbol') {
        return Object.defineProperty(target, key, descriptor);
      }
      write(elementOf(target), key, 'value' in descriptor ? descriptor.value : '');
      return true;
    }
  };

  Object.defineProperty(Element.prototype, 'dataset', {
    get: function () {
      if (this === null || typeof this !== 'object') return undefined;
      var space = this.namespaceURI;
      if (space !== 'http://www.w3.org/1999/xhtml' &&
          space !== 'http://www.w3.org/2000/svg' &&
          space !== 'http://www.w3.org/1998/Math/MathML') {
        return undefined;
      }
      var map = MAPS.get(this);
      if (map !== undefined) {
        return map;
      }
      var target = Object.create(DOMStringMap.prototype);
      ELEMENTS.set(target, this);
      map = new Proxy(target, handler);
      MAPS.set(this, map);
      return map;
    },
    enumerable: true,
    configurable: true
  });

  globalThis.DOMStringMap = DOMStringMap;
})();
"#;

/// Installs the `DOMStringMap` class, its host helpers and the getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(
        scope,
        global,
        "__zipIsValidAttributeName",
        is_valid_attribute_name,
    );
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the dataset class"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the dataset class"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the dataset class"))?;
    Ok(())
}

/// Adds nothing to `document`: the map is reached through `Element.dataset`.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Reports whether a name is a valid attribute local name.
///
/// It must match the XML `Name` production and hold no colon, which would make
/// it a qualified name.
fn is_valid_attribute_name(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let valid = namespaces::is_valid_name(&name) && !name.contains(':');
    return_value.set(v8::Boolean::new(scope, valid).into());
}
