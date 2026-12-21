//! `localStorage` and `sessionStorage`: the web storage of a page.
//!
//! The feature-module contract is in [`super`]. A store belongs to the realm,
//! so a page and each of its frames get their own pair, and the store dies with
//! the realm. The engine keeps no store of its own: a page that a host reloads
//! starts empty, which is the documented limit of this module.
//!
//! A store is a `Proxy` over a plain object, so `getItem` and the named access
//! of the standard both work: `localStorage.theme = 'dark'` writes the key
//! `theme`, and `Object.keys(localStorage)` lists the keys.

use crate::ScriptError;
use v8::PinScope;

/// The `Storage` class and the two stores of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipStorageClasses === true) {
    return;
  }
  zipHost.__zipStorageClasses = true;

  // The data of one store, keyed by the proxy the page holds.
  var DATA = new WeakMap();

  function Storage() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Storage.prototype, Symbol.toStringTag, {
    value: 'Storage', configurable: true
  });

  function dataOf(store) {
    var data = DATA.get(store);
    if (data === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return data;
  }

  function keyText(key) {
    return String(key);
  }

  Object.defineProperty(Storage.prototype, 'length', {
    get: function () { return Object.keys(dataOf(this)).length; },
    configurable: true
  });
  Object.defineProperty(Storage.prototype, 'getItem', {
    value: function getItem(key) {
      var data = dataOf(this);
      var name = keyText(key);
      return Object.prototype.hasOwnProperty.call(data, name) ? data[name] : null;
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Storage.prototype, 'setItem', {
    value: function setItem(key, value) {
      dataOf(this)[keyText(key)] = String(value);
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Storage.prototype, 'removeItem', {
    value: function removeItem(key) {
      delete dataOf(this)[keyText(key)];
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Storage.prototype, 'clear', {
    value: function clear() {
      var data = dataOf(this);
      var keys = Object.keys(data);
      for (var index = 0; index < keys.length; index++) {
        delete data[keys[index]];
      }
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Storage.prototype, 'key', {
    value: function key(index) {
      var keys = Object.keys(dataOf(this));
      var position = Number(index);
      if (position < 0 || position >= keys.length || position !== Math.floor(position)) {
        return null;
      }
      return keys[position];
    },
    writable: true, configurable: true
  });

  function makeStore() {
    var data = Object.create(null);
    var target = Object.create(Storage.prototype);
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (typeof key === 'string' &&
            Object.prototype.hasOwnProperty.call(data, key) &&
            Object.prototype.hasOwnProperty.call(Storage.prototype, key) === false) {
          return data[key];
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (typeof key === 'string' && Object.prototype.hasOwnProperty.call(data, key)) {
          return true;
        }
        return Reflect.has(object, key);
      },
      set: function (object, key, value, receiver) {
        if (typeof key === 'string' &&
            Object.prototype.hasOwnProperty.call(Storage.prototype, key) === false) {
          data[key] = String(value);
          return true;
        }
        return Reflect.set(object, key, value, receiver);
      },
      deleteProperty: function (object, key) {
        if (typeof key === 'string') {
          delete data[key];
        }
        return true;
      },
      ownKeys: function () {
        return Object.keys(data);
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (typeof key === 'string' && Object.prototype.hasOwnProperty.call(data, key)) {
          return { value: data[key], writable: true, enumerable: true, configurable: true };
        }
        return undefined;
      }
    });
    DATA.set(proxy, data);
    return proxy;
  }

  globalThis.Storage = Storage;
  globalThis.localStorage = makeStore();
  globalThis.sessionStorage = makeStore();
})
"#;

/// Registers the web storage globals for lazy loading.
///
/// A read of `Storage`, `localStorage` or `sessionStorage` runs [`install`]
/// the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(
        scope,
        &["Storage", "localStorage", "sessionStorage"],
        install,
    );
    Ok(())
}

/// Installs `Storage`, `localStorage` and `sessionStorage` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the web storage".to_owned(),
    };
    crate::js_modules::run_with_host(scope, CLASSES).ok_or_else(error)
}
