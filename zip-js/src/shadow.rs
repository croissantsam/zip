//! Shadow trees: `Element.attachShadow`, `Element.shadowRoot` and the slots.
//!
//! The feature-module contract is in [`super`]. This file is the home of the
//! area: the classes, the `Element` methods and the host functions live here.
//!
//! The shadow tree is a `DocumentFragment` of the same document, held in a
//! `WeakMap` by its host. `zip-dom` has no shadow attachment, so the tree stays
//! out of the node tree on purpose: the light children of the host are the only
//! children its `childNodes` reports, which is what the WPT range cases read.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::PinScope;

/// The shadow classes and the `Element` methods of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipShadowClasses === true) {
    return;
  }
  globalThis.__zipShadowClasses = true;

  var OPEN = 'open';
  var CLOSED = 'closed';
  // The record of one host: its root and its mode.
  var HOSTS = new WeakMap();
  // The record of one root: its host and its mode.
  var ROOTS = new WeakMap();

  function ShadowRoot() {
    throw new TypeError("ShadowRoot is not constructible");
  }
  ShadowRoot.prototype = Object.create(DocumentFragment.prototype);
  Object.defineProperty(ShadowRoot.prototype, 'constructor', {
    value: ShadowRoot, writable: true, configurable: true
  });
  Object.defineProperty(ShadowRoot.prototype, Symbol.toStringTag, {
    value: 'ShadowRoot', configurable: true
  });

  function recordOf(root) {
    var record = ROOTS.get(root);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function accessor(target, name, get, set) {
    Object.defineProperty(target, name, {
      get: get, set: set, enumerable: true, configurable: true
    });
  }

  accessor(ShadowRoot.prototype, 'host', function () { return recordOf(this).host; });
  accessor(ShadowRoot.prototype, 'mode', function () { return recordOf(this).mode; });
  accessor(ShadowRoot.prototype, 'innerHTML', function () {
    recordOf(this);
    return globalThis.__zipInnerHTML(this);
  }, function (value) {
    recordOf(this);
    globalThis.__zipSetInnerHTML(this, String(value));
  });

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(init) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var mode = init === null || init === undefined ? undefined : init.mode;
        if (mode !== OPEN && mode !== CLOSED) {
          throw new TypeError("The mode must be 'open' or 'closed'");
        }
        if (HOSTS.has(this)) {
          throw new DOMException(
            'The element already hosts a shadow tree', 'NotSupportedError');
        }
        var owner = this.ownerDocument;
        if (owner === null || owner === undefined) {
          throw new DOMException(
            'The element has no document', 'NotSupportedError');
        }
        var root = owner.createDocumentFragment();
        Object.setPrototypeOf(root, ShadowRoot.prototype);
        ROOTS.set(root, { host: this, mode: mode });
        HOSTS.set(this, { root: root, mode: mode });
        return root;
      },
      writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(proto, 'shadowRoot', {
      get: function () {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = HOSTS.get(this);
        return record === undefined || record.mode !== OPEN ? null : record.root;
      },
      enumerable: true, configurable: true
    });
  }

  // A declarative shadow root: a `<template shadowrootmode>` in inserted markup
  // becomes the shadow root of its parent element, and the template leaves the
  // tree. A root inside the new shadow tree is attached too, because the walk
  // continues over the moved children.
  function attachDeclarativeChildren(parent) {
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      attachDeclarativeIn(children[index]);
    }
  }

  function attachDeclarativeIn(node) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (node.nodeType === 1 && node.localName === 'template') {
      var mode = node.getAttribute('shadowrootmode');
      var host = node.parentNode;
      if ((mode === OPEN || mode === CLOSED) &&
          host !== null && host !== undefined && host.nodeType === 1 &&
          HOSTS.has(host) === false) {
        var root = host.attachShadow({ mode: mode });
        if (node.content !== null && node.content !== undefined) {
          root.appendChild(node.content);
        }
        host.removeChild(node);
        attachDeclarativeChildren(root);
        return;
      }
    }
    attachDeclarativeChildren(node);
  }

  globalThis.__zipAttachDeclarativeShadowRoots = function (nodes) {
    for (var index = 0; index < nodes.length; index++) {
      attachDeclarativeIn(nodes[index]);
    }
  };

  globalThis.ShadowRoot = ShadowRoot;
})();
"#;

/// Installs the shadow classes and the `Element` methods.
///
/// Compiles the JavaScript of the module. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the shadow classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the shadow classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the shadow classes"))?;
    Ok(())
}
