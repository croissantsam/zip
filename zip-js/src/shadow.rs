//! Shadow trees: `Element.attachShadow`, `Element.shadowRoot` and the slots.
//!
//! The feature-module contract is in [`super`]. This file is the home of the
//! area: the classes, the `Element` methods and the host functions live here.
//!
//! The shadow tree is a `DocumentFragment` of the same document, held in a
//! `WeakMap` by its host. `zip-dom` has no shadow attachment, so the tree stays
//! out of the node tree on purpose: the light children of the host are the only
//! children its `childNodes` reports, which is what the WPT range cases read.

use super::bindings::{error, set_function, string};
use crate::ScriptError;
use std::cell::Cell;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

thread_local! {
    /// Whether any realm of this thread attached a shadow root. A page with
    /// no shadow root skips the slot notification on every tree write.
    static ACTIVE: Cell<bool> = const { Cell::new(false) };
}

/// Reports whether any shadow root is in use on this thread.
pub(crate) fn active() -> bool {
    ACTIVE.with(|cell| cell.get())
}

/// Clears the flag with the realms of the page.
pub(crate) fn clear() {
    ACTIVE.with(|cell| cell.set(false));
}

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
  // A shadow root and its host carry their record as a hidden property too,
  // so another realm that calls a method on them reads the same record.
  function rootRecord(root) {
    if (root === null || (typeof root !== 'object' && typeof root !== 'function')) {
      return undefined;
    }
    var record = ROOTS.get(root);
    return record === undefined ? root.__zipShadowRecord : record;
  }
  function hostRecord(host) {
    if (host === null || (typeof host !== 'object' && typeof host !== 'function')) {
      return undefined;
    }
    var record = HOSTS.get(host);
    return record === undefined ? host.__zipHostShadowRecord : record;
  }
  // Every shadow root of the realm, so a slot assignment pass can find them.
  var ROOT_LIST = new Set();
  // The slottables assigned to one slot, in tree order.
  var ASSIGNED = new WeakMap();
  // The slot a slottable is assigned to, or absent.
  var NODE_SLOT = new WeakMap();
  // The slots whose assigned nodes changed since the last notification.
  var CHANGED = new Set();
  // The fallback children of a slot, and every slot seen by a pass.
  var FALLBACK = new WeakMap();
  var KNOWN_SLOTS = new Set();
  var SCHEDULED = false;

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
    var record = rootRecord(root);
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
  accessor(ShadowRoot.prototype, 'clonable', function () { return recordOf(this).clonable === true; });
  accessor(ShadowRoot.prototype, 'delegatesFocus', function () { return recordOf(this).delegatesFocus === true; });
  accessor(ShadowRoot.prototype, 'innerHTML', function () {
    recordOf(this);
    return globalThis.__zipInnerHTML(this);
  }, function (value) {
    recordOf(this);
    globalThis.__zipSetInnerHTML(this, String(value));
  });

  // Creates a shadow root in the realm of the host's node document.
  function attachShadowHere(host, init) {
    if (!host || host.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var mode = init === null || init === undefined ? undefined : init.mode;
    if (mode !== OPEN && mode !== CLOSED) {
      throw new TypeError("The mode must be 'open' or 'closed'");
    }
    var owner = host.ownerDocument;
    if (owner === null || owner === undefined) {
      throw new DOMException(
        'The element has no document', 'NotSupportedError');
    }
    if (hostRecord(host) !== undefined) {
      throw new DOMException(
        'The element already hosts a shadow tree', 'NotSupportedError');
    }
    var clonable = init.clonable === true;
    var delegatesFocus = init.delegatesFocus === true;
    var root = owner.createDocumentFragment();
    Object.setPrototypeOf(root, ShadowRoot.prototype);
    root.__zipShadowRoot = true;
    if (init !== undefined && init !== null &&
        init.customElementRegistry !== undefined && init.customElementRegistry !== null &&
        typeof globalThis.__zipCustomElementShadowRoot === 'function') {
      globalThis.__zipCustomElementShadowRoot(root, init.customElementRegistry);
    }
    var rootRecordValue = { host: host, mode: mode, clonable: clonable };
    ROOTS.set(root, rootRecordValue);
    Object.defineProperty(root, '__zipShadowRecord', {
      value: rootRecordValue, configurable: true
    });
    var hostRecordValue = {
      root: root, mode: mode, clonable: clonable, delegatesFocus: delegatesFocus
    };
    HOSTS.set(host, hostRecordValue);
    Object.defineProperty(host, '__zipHostShadowRecord', {
      value: hostRecordValue, configurable: true
    });
    ROOT_LIST.add(root);
    if (typeof globalThis.__zipMarkShadowRoot === 'function') {
      globalThis.__zipMarkShadowRoot();
    }
    scheduleSlotChange();
    return root;
  }

  globalThis.__zipAttachShadowHere = attachShadowHere;

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(init) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var owner = this.ownerDocument;
        if (owner !== null && owner !== undefined &&
            typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
          var ownerRealm = globalThis.__zipRealmGlobalOfDocument(owner);
          if (ownerRealm !== null && ownerRealm !== undefined &&
              ownerRealm !== globalThis &&
              typeof ownerRealm.__zipAttachShadowHere === 'function') {
            return ownerRealm.__zipAttachShadowHere(this, init);
          }
        }
        return attachShadowHere(this, init);
      },
      writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(proto, 'shadowRoot', {
      get: function () {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = hostRecord(this);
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
          hostRecord(host) === undefined) {
        var root = host.attachShadow({ mode: mode });
        if (node.content !== null && node.content !== undefined) {
          root.appendChild(node.content);
        }
        node.__zipDeclarativeRoot = root;
        node.__zipDeclarativeHost = host;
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

  // The slot names of HTML are the null-namespace attributes only.
  function plainAttribute(element, name) {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name);
    }
    return element.getAttribute(name);
  }

  // Finds the first slot with `name` in tree order below `root`.
  function firstNamedSlot(root, name) {
    var slots = root.querySelectorAll('slot');
    for (var index = 0; index < slots.length; index++) {
      var value = plainAttribute(slots[index], 'name');
      if ((value === null ? '' : String(value)) === name) {
        return slots[index];
      }
    }
    return null;
  }

  // Runs the assign slottables algorithm for every shadow root of the realm.
  // A slot whose assigned node list changed is noted for one `slotchange`.
  function sameList(first, second) {
    if (first.length !== second.length) {
      return false;
    }
    for (var index = 0; index < first.length; index++) {
      if (first[index] !== second[index]) {
        return false;
      }
    }
    return true;
  }

  function recompute() {
    var present = new Set();
    ROOT_LIST.forEach(function (root) {
      var record = rootRecord(root);
      if (record === undefined) {
        ROOT_LIST.delete(root);
        return;
      }
      var slots = root.querySelectorAll('slot');
      var assigned = new Map();
      var byName = new Map();
      for (var index = 0; index < slots.length; index++) {
        var slot = slots[index];
        present.add(slot);
        KNOWN_SLOTS.add(slot);
        assigned.set(slot, []);
        var nameValue = plainAttribute(slot, 'name');
        var slotName = nameValue === null ? '' : String(nameValue);
        if (byName.has(slotName) === false) {
          byName.set(slotName, slot);
        }

      }
      var children = record.host.childNodes;
      for (var childIndex = 0; childIndex < children.length; childIndex++) {
        var child = children[childIndex];
        var wanted = null;
        if (child.nodeType === 1) {
          var value = plainAttribute(child, 'slot');
          wanted = value === null ? '' : String(value);
        } else if (child.nodeType === 3) {
          wanted = '';
        }
        if (wanted === null) {
          continue;
        }
        var target = byName.get(wanted);
        if (target !== undefined) {
          assigned.get(target).push(child);
        }
      }
      for (var slotIndex = 0; slotIndex < slots.length; slotIndex++) {
        var current = slots[slotIndex];
        var next = assigned.get(current);
        var old = ASSIGNED.get(current);
        if (old === undefined) {
          old = [];
        }
        var fallbackNow = [];
        var currentChildren = current.childNodes;
        for (var c = 0; c < currentChildren.length; c++) {
          fallbackNow.push(currentChildren[c]);
        }
        var oldFallback = FALLBACK.get(current);
        if (oldFallback === undefined) {
          oldFallback = [];
        }
        var changed = sameList(old, next) === false ||
                      sameList(oldFallback, fallbackNow) === false;
        FALLBACK.set(current, fallbackNow);
        for (var oldIndex = 0; oldIndex < old.length; oldIndex++) {
          if (NODE_SLOT.get(old[oldIndex]) === current) {
            NODE_SLOT.delete(old[oldIndex]);
          }
        }
        ASSIGNED.set(current, next);
        for (var nextIndex = 0; nextIndex < next.length; nextIndex++) {
          NODE_SLOT.set(next[nextIndex], current);
        }
        if (changed) {
          CHANGED.add(current);
        }
      }
    });
    Array.from(KNOWN_SLOTS).forEach(function (slot) {
      if (present.has(slot)) {
        return;
      }
      KNOWN_SLOTS.delete(slot);
      var old = ASSIGNED.get(slot);
      if (old === undefined) {
        return;
      }
      for (var index = 0; index < old.length; index++) {
        if (NODE_SLOT.get(old[index]) === slot) {
          NODE_SLOT.delete(old[index]);
        }
      }
      if (old.length > 0) {
        CHANGED.add(slot);
      }
      ASSIGNED.set(slot, []);
    });
  }

  // Schedules one assignment pass and its `slotchange` events as a microtask.
  function scheduleSlotChange() {
    if (SCHEDULED || ROOT_LIST.size === 0) {
      return;
    }
    SCHEDULED = true;
    Promise.resolve().then(function () {
      SCHEDULED = false;
      recompute();
      var changed = Array.from(CHANGED);
      CHANGED.clear();
      for (var index = 0; index < changed.length; index++) {
        var slot = changed[index];
        slot.dispatchEvent(new Event('slotchange', { bubbles: true }));
      }
    });
  }

  // A tree write calls this hook: a slot assignment may change.
  globalThis.__zipSlotMutation = function () {
    scheduleSlotChange();
  };

  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function () {
      var node = this;
      for (;;) {
        if (node === null || node === undefined) {
          return false;
        }
        var record = rootRecord(node);
        if (record !== undefined) {
          node = record.host;
          continue;
        }
        var parent = node.parentNode;
        if (parent === null || parent === undefined) {
          return node.nodeType === 9;
        }
        node = parent;
      }
    },
    configurable: true
  });

  globalThis.__zipShadowHost = function (node) {
    var record = rootRecord(node);
    return record === undefined ? null : record.host;
  };

  // The shadow root of a host, open or closed, for the post-connection walk.
  globalThis.__zipShadowRootOf = function (node) {
    var record = hostRecord(node);
    return record === undefined ? null : record.root;
  };

  // Cloning a host whose shadow root is clonable gives the copy a shadow root
  // with a deep copy of the tree, as `clone a node` of the standard says.
  globalThis.__zipCloneShadow = function (original, copy) {
    var record = hostRecord(original);
    if (record === undefined || record.clonable !== true) {
      return;
    }
    var root = copy.attachShadow({
      mode: record.mode,
      clonable: true,
      delegatesFocus: record.delegatesFocus === true
    });
    var children = record.root.childNodes;
    for (var index = 0; index < children.length; index++) {
      root.appendChild(children[index].cloneNode(true));
    }
  };

  var elementProto = Element.prototype;
  Object.defineProperty(elementProto, 'slot', {
    get: function () {
      var value = plainAttribute(this, 'slot');
      return value === null ? '' : String(value);
    },
    set: function (value) {
      if (typeof globalThis.__zipAttributeSet === 'function') {
        globalThis.__zipAttributeSet(this, 'slot', String(value));
      }
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(elementProto, 'assignedSlot', {
    get: function () {
      recompute();
      var slot = NODE_SLOT.get(this);
      return slot === undefined ? null : slot;
    },
    configurable: true
  });
  var textPrototypes = globalThis.__zipPrototypes;
  if (textPrototypes && textPrototypes.text) {
    Object.defineProperty(textPrototypes.text, 'assignedSlot', {
      get: function () {
        recompute();
        var slot = NODE_SLOT.get(this);
        return slot === undefined ? null : slot;
      },
      configurable: true
    });
  }

  function slotAssignedNodes(slot, options) {
    recompute();
    var list = ASSIGNED.get(slot) || [];
    if (list.length === 0 && options !== null && options !== undefined && options.flatten) {
      var fallback = [];
      var children = slot.childNodes;
      for (var index = 0; index < children.length; index++) {
        var child = children[index];
        if (child.nodeType === 1 && child.localName === 'slot') {
          var nested = slotAssignedNodes(child, options);
          for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
            fallback.push(nested[nestedIndex]);
          }
        } else {
          fallback.push(child);
        }
      }
      return fallback;
    }
    return list.slice();
  }

  Element.prototype.assignedNodes = function (options) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options);
  };
  Element.prototype.assignedElements = function (options) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options).filter(function (node) {
      return node.nodeType === 1;
    });
  };

  ShadowRoot.prototype.getElementById = function (id) {
    recordOf(this);
    var wanted = String(id);
    if (wanted === '') {
      return null;
    }
    var all = this.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      if (all[index].getAttribute('id') === wanted) {
        return all[index];
      }
    }
    return null;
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
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipMarkShadowRoot", mark_active);
    Ok(())
}

/// Marks the shadow hooks active for this page.
fn mark_active(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    ACTIVE.with(|cell| cell.set(true));
}

/// Copies the clonable shadow root of `original` onto its clone `copy`.
///
/// The JavaScript helper does the work, because only it knows the shadow roots
/// of the realm; a host without a clonable shadow root does nothing.
pub(crate) fn clone_shadow(scope: &mut PinScope<'_, '_>, original: NodeId, copy: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipCloneShadow") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let first = crate::bindings::node_object(scope, original);
    let second = crate::bindings::node_object(scope, copy);
    let undefined = v8::undefined(scope);
    let _ = hook.call(scope, undefined.into(), &[first.into(), second.into()]);
}

/// Attaches the declarative shadow roots of an initial document.
///
/// The HTML parser leaves `<template shadowrootmode>` elements in the tree,
/// so the shadow classes walk the document once the global `document` exists.
pub(crate) fn attach_initial_roots(
    scope: &mut PinScope<'_, '_>,
    document: v8::Local<'_, v8::Object>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipAttachDeclarativeShadowRoots") else {
        return;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = v8::Array::new(scope, 1);
    array.set_index(scope, 0, document.into());
    let _ = function.call(scope, global.into(), &[array.into()]);
}

/// Tells the shadow trees of the realm that a tree write happened.
///
/// Called after a successful tree write, so a slot assignment can run and a
/// `slotchange` can fire. A realm with no shadow root does nothing.
pub(crate) fn notify(scope: &mut PinScope<'_, '_>, _node: NodeId) {
    if !active() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipSlotMutation") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let undefined = v8::undefined(scope);
    let _ = hook.call(scope, undefined.into(), &[]);
}
