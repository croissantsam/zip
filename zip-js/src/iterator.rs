//! `NodeIterator`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. `NodeFilter` and `TreeWalker` stay in `traversal`.
//!
//! The traversal runs in JavaScript over the node wrappers. The pre-remove
//! steps need a signal before every removal, so `install_document` wraps the
//! five tree methods that remove or move a node. The wrapper runs after
//! `bindings` installs them, so it wraps the real bindings.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The iterator class, the traversal and the removal hook.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function NodeIterator() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(NodeIterator.prototype, Symbol.toStringTag, {
    value: 'NodeIterator', configurable: true
  });
  NodeIterator.prototype.toString = function () { return '[object NodeIterator]'; };

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function realmGlobalOf(value) {
    if (typeof globalThis.__zipRealmGlobalOf === 'function') {
      try {
        var global = globalThis.__zipRealmGlobalOf(value);
        if (global !== null && global !== undefined && typeof global === 'object') {
          return global;
        }
      } catch (ignored) {}
    }
    return globalThis;
  }

  function inRealm(error, realm) {
    if (realm === null || realm === undefined || realm === globalThis) return error;
    if (!(error instanceof TypeError)) return error;
    try {
      if (error instanceof realm.TypeError) return error;
      return new realm.TypeError(String(error.message));
    } catch (ignored) {
      return error;
    }
  }

  function filterNode(iterator, node) {
    if (iterator.__active) {
      throw new DOMException('The filter is already active.', 'InvalidStateError');
    }
    var bit = node.nodeType - 1;
    if (bit < 0 || (iterator.__whatToShow & Math.pow(2, bit)) === 0) {
      return 3;
    }
    var filter = iterator.__filter;
    if (filter === null) {
      return 1;
    }
    // A filter of a document that is not fully active is not called: the
    // realm of a removed frame has no active browsing context.
    var realm = realmGlobalOf(filter);
    var callback;
    try {
      callback = typeof filter === 'function' ? filter : filter.acceptNode;
    } catch (error) {
      throw inRealm(error, realm);
    }
    if (typeof callback !== 'function') {
      var TypeErrorOfRealm = realm.TypeError || TypeError;
      throw new TypeErrorOfRealm('The filter is not callable.');
    }
    try {
      var realmFrame = realm && realm.frameElement;
      if (realmFrame !== null && realmFrame !== undefined &&
          realmFrame.isConnected === false) {
        throw new DOMException('The document is not fully active.', 'InvalidStateError');
      }
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.name === 'InvalidStateError') {
        throw error;
      }
    }
    iterator.__active = true;
    try {
      var result;
      try {
        result = typeof filter === 'function'
          ? filter(node)
          : filter.acceptNode(node);
      } catch (error) {
        throw inRealm(error, realm);
      }
      // The DOM standard accepts only `FILTER_ACCEPT`. A filter that returns
      // `false`, `0`, `undefined` or `FILTER_REJECT` skips the node; a
      // `NodeIterator` has no rejected subtree, so reject and skip are equal.
      return Number(result) === 1 ? 1 : 3;
    } finally {
      iterator.__active = false;
    }
  }

  function isInclusiveAncestor(ancestor, node) {
    var current = node;
    while (current !== null && current !== undefined) {
      if (current === ancestor) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
  }

  function lastDescendant(node) {
    var current = node;
    while (current.lastChild) {
      current = current.lastChild;
    }
    return current;
  }

  function firstFollowing(node, root) {
    if (node.firstChild) {
      return node.firstChild;
    }
    var current = node;
    while (current !== null && current !== root) {
      if (current.nextSibling) {
        return current.nextSibling;
      }
      current = current.parentNode;
    }
    return null;
  }

  function firstPreceding(node, root) {
    if (node === root) {
      return null;
    }
    if (node.previousSibling) {
      return lastDescendant(node.previousSibling);
    }
    var parent = node.parentNode;
    if (parent === null) {
      return null;
    }
    return parent === root ? root : parent;
  }

  function firstFollowingOutside(node, root) {
    var next = node.firstChild ? firstFollowing(lastDescendant(node), root) : firstFollowing(node, root);
    while (next !== null && isInclusiveAncestor(node, next)) {
      next = firstFollowing(next, root);
    }
    return next;
  }

  function firstPrecedingOutside(node, root) {
    var previous = firstPreceding(node, root);
    while (previous !== null && isInclusiveAncestor(node, previous)) {
      previous = firstPreceding(previous, root);
    }
    return previous;
  }

  function adjustPointer(pointer, iterator, removed) {
    if (!isInclusiveAncestor(removed, pointer.node) || isInclusiveAncestor(removed, iterator.__root)) {
      return pointer;
    }
    if (pointer.before) {
      var next = firstFollowingOutside(removed, iterator.__root);
      if (next !== null) {
        return { node: next, before: true };
      }
      var fallback = removed.previousSibling === null
        ? removed.parentNode
        : lastDescendant(removed.previousSibling);
      return fallback === null ? pointer : { node: fallback, before: false };
    }
    var previous = firstPrecedingOutside(removed, iterator.__root);
    if (previous !== null) {
      return { node: previous, before: false };
    }
    return removed.parentNode === null ? pointer : { node: removed.parentNode, before: false };
  }

  function adjustForRemoval(iterator, removed) {
    var reference = adjustPointer(
      { node: iterator.__reference, before: iterator.__pointerBefore },
      iterator, removed
    );
    iterator.__reference = reference.node;
    iterator.__pointerBefore = reference.before;
    if (iterator.__candidate !== null) {
      iterator.__candidate = adjustPointer(iterator.__candidate, iterator, removed);
    }
  }

  // A traversal of a document that is not fully active throws before it
  // calls the filter: the realm of a removed frame is no longer active.
  function requireActive() {
    var frame = globalThis.frameElement;
    if (frame !== null && frame !== undefined && frame.isConnected === false) {
      throw new DOMException('The document is not fully active.', 'InvalidStateError');
    }
  }

  function traverse(iterator, type) {
    requireActive();
    iterator.__candidate = { node: iterator.__reference, before: iterator.__pointerBefore };
    var result = null;
    var filtered = null;
    while (true) {
      if (type === 'next') {
        if (iterator.__candidate.before) {
          iterator.__candidate = { node: iterator.__candidate.node, before: false };
        } else {
          var following = firstFollowing(iterator.__candidate.node, iterator.__root);
          if (following === null) {
            break;
          }
          iterator.__candidate = { node: following, before: false };
        }
      } else if (iterator.__candidate.before) {
        var preceding = firstPreceding(iterator.__candidate.node, iterator.__root);
        if (preceding === null) {
          break;
        }
        iterator.__candidate = { node: preceding, before: true };
      } else {
        iterator.__candidate = { node: iterator.__candidate.node, before: true };
      }
      filtered = iterator.__candidate.node;
      result = filterNode(iterator, filtered);
      if (result === 1) {
        break;
      }
    }
    if (result === 1) {
      iterator.__reference = iterator.__candidate.node;
      iterator.__pointerBefore = iterator.__candidate.before;
    }
    iterator.__candidate = null;
    return result === 1 ? filtered : null;
  }

  Object.defineProperty(NodeIterator.prototype, 'root', {
    get: function () { return this.__root; }, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'referenceNode', {
    get: function () { return this.__reference; }, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'pointerBeforeReferenceNode', {
    get: function () { return this.__pointerBefore; }, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'whatToShow', {
    get: function () { return this.__whatToShow; }, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'filter', {
    get: function () { return this.__filter; }, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'nextNode', {
    value: function () { return traverse(this, 'next'); },
    writable: true, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'previousNode', {
    value: function () { return traverse(this, 'previous'); },
    writable: true, configurable: true
  });
  Object.defineProperty(NodeIterator.prototype, 'detach', {
    value: function () {}, writable: true, configurable: true
  });

  globalThis.__zipIterators = [];
  globalThis.__zipNotifyRemoval = function (removed) {
    if (removed === null || removed === undefined) {
      return;
    }
    var list = globalThis.__zipIterators;
    var kept = [];
    for (var index = 0; index < list.length; index++) {
      var iterator = list[index].deref();
      if (!iterator) {
        continue;
      }
      kept.push(list[index]);
      adjustForRemoval(iterator, removed);
    }
    globalThis.__zipIterators = kept;
  };

  globalThis.__zipCreateNodeIterator = function (root, whatToShow, filter) {
    if (!(root instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'createNodeIterator' on 'Document': The root must be a node."
      );
    }
    var iterator = Object.create(NodeIterator.prototype);
    iterator.__root = root;
    iterator.__reference = root;
    iterator.__pointerBefore = true;
    iterator.__candidate = null;
    iterator.__active = false;
    iterator.__whatToShow = whatToShow === undefined ? 0xFFFFFFFF : toUnsignedLong(whatToShow);
    iterator.__filter = filter === undefined ? null : filter;
    globalThis.__zipIterators.push(
      typeof WeakRef === 'function'
        ? new WeakRef(iterator)
        : { deref: function () { return iterator; } }
    );
    return iterator;
  };

  globalThis.NodeIterator = NodeIterator;
})();
"#;

/// Wraps the tree methods that remove a node, so the pre-remove steps run.
const WRAPPERS: &str = r#"
(function () {
  'use strict';

  var prototypes = globalThis.__zipPrototypes;
  if (!prototypes || !prototypes.node) {
    return;
  }
  var proto = prototypes.node;

  function movingNodes(node) {
    if (!node || typeof node !== 'object') {
      return [];
    }
    if (node.nodeType === 11) {
      var children = [];
      var child = node.firstChild;
      while (child !== null) {
        children.push(child);
        child = child.nextSibling;
      }
      return children;
    }
    return node.parentNode ? [node] : [];
  }

  function wrap(name, collect) {
    var original = proto[name];
    if (typeof original !== 'function' || original.__zipTraversalWrap) {
      return;
    }
    var wrapped = function () {
      // With no live NodeIterator there is nothing to adjust, so the wrapper
      // stays out of the way instead of walking every moved node.
      if (globalThis.__zipIterators.length === 0) {
        return original.apply(this, arguments);
      }
      var removed = collect(this, arguments);
      for (var index = 0; index < removed.length; index++) {
        globalThis.__zipNotifyRemoval(removed[index]);
      }
      return original.apply(this, arguments);
    };
    wrapped.__zipTraversalWrap = true;
    // A case reads `length` to count the arguments of a method, so the wrapper
    // repeats the count of the method it wraps.
    Object.defineProperty(wrapped, 'length', {
      value: original.length, configurable: true
    });
    Object.defineProperty(proto, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  wrap('removeChild', function (self, args) { return [args[0]]; });
  wrap('remove', function (self) { return [self]; });
  wrap('appendChild', function (self, args) { return movingNodes(args[0]); });
  wrap('insertBefore', function (self, args) { return movingNodes(args[0]); });
  wrap('replaceChild', function (self, args) {
    return movingNodes(args[0]).concat([args[1]]);
  });
})();
"#;

/// Installs the iterator classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the node iterator classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds `createNodeIterator` to the `document` object and installs the hook.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    if let Some(source) = v8::String::new(scope, WRAPPERS) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    super::traversal::install_factory(
        scope,
        document,
        "createNodeIterator",
        "__zipCreateNodeIterator",
    );
}
