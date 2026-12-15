//! `MutationObserver` and `MutationRecord`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. This module owns the mutation queue; the DOM writes that feed it
//! announce them through [`announce_child_list`], [`announce_attribute`] and
//! [`announce_character_data`], which the bindings call after a successful
//! write.
//!
//! The queue lives in JavaScript. The bindings pass only wrappers and strings,
//! so no DOM type reaches the script. [`observing`] is the cheap guard: when no
//! observer has a registration, a write pays one property read.

use super::bindings::{node_object, string};
use crate::ScriptError;
use v8::{Local, Object, PinScope, Value};
use zip_dom::NodeId;

/// The `MutationObserver` classes and the record queue of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var observers = [];
  var records = new WeakMap();

  function MutationRecord(state) {
    this.__state = state;
  }
  function report(name) {
    return {
      get: function () { return this.__state[name]; },
      configurable: true
    };
  }
  MutationRecord.prototype = Object.create(Object.prototype);
  Object.defineProperty(MutationRecord.prototype, 'constructor', {
    value: MutationRecord, writable: true, configurable: true
  });
  ['type', 'target', 'addedNodes', 'removedNodes', 'previousSibling',
   'nextSibling', 'attributeName', 'attributeNamespace', 'oldValue'
  ].forEach(function (name) {
    Object.defineProperty(MutationRecord.prototype, name, report(name));
  });

  function invalid(message) {
    return new TypeError(message);
  }

  function isNode(value) {
    return value instanceof Node;
  }

  function updateFlag() {
    var active = false;
    for (var index = 0; index < observers.length; index++) {
      if (observers[index].__observations.length > 0) {
        active = true;
      }
    }
    globalThis.__zipHasObservers = active;
  }

  function observe(target, options) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'observe': Illegal invocation.");
    }
    if (!isNode(target)) {
      throw invalid("Failed to execute 'observe': The target must be a node.");
    }
    var settings = options === null || options === undefined ? {} : options;
    var childList = Boolean(settings.childList);
    var attributes = settings.attributes === undefined
      ? (settings.attributeOldValue !== undefined || settings.attributeFilter !== undefined)
      : Boolean(settings.attributes);
    var characterData = settings.characterData === undefined
      ? settings.characterDataOldValue !== undefined
      : Boolean(settings.characterData);
    if (!childList && !attributes && !characterData) {
      throw invalid(
        "Failed to execute 'observe': At least one of childList, attributes, " +
        'or characterData is required.'
      );
    }
    var attributeOldValue = Boolean(settings.attributeOldValue);
    var characterDataOldValue = Boolean(settings.characterDataOldValue);
    if (attributeOldValue && !attributes) {
      throw invalid("Failed to execute 'observe': attributeOldValue requires attributes.");
    }
    if (characterDataOldValue && !characterData) {
      throw invalid(
        "Failed to execute 'observe': characterDataOldValue requires characterData."
      );
    }
    var attributeFilter = null;
    if (settings.attributeFilter !== undefined) {
      if (!attributes) {
        throw invalid("Failed to execute 'observe': attributeFilter requires attributes.");
      }
      attributeFilter = Array.prototype.map.call(settings.attributeFilter, String);
    }
    var observation = {
      target: target,
      childList: childList,
      attributes: attributes,
      characterData: characterData,
      subtree: Boolean(settings.subtree),
      attributeOldValue: attributeOldValue,
      characterDataOldValue: characterDataOldValue,
      attributeFilter: attributeFilter
    };
    for (var index = 0; index < this.__observations.length; index++) {
      if (this.__observations[index].transient === true) continue;
      if (this.__observations[index].target === target) {
        var replaced = this.__observations[index];
        this.__observations[index] = observation;
        // A transient registration of a removed subtree lives only as long as
        // the registration that made it. Observing the same target again ends
        // the registrations of that node, so a write inside it queues no more.
        this.__observations = dropTransients(this.__observations, replaced);
        return;
      }
    }
    this.__observations.push(observation);
    updateFlag();
  }

  function disconnect() {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'disconnect': Illegal invocation.");
    }
    this.__observations = [];
    this.__records = [];
    updateFlag();
  }

  function takeRecords() {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'takeRecords': Illegal invocation.");
    }
    var queued = this.__records;
    this.__records = [];
    return queued;
  }

  function MutationObserver(callback) {
    if (!new.target) {
      throw invalid("Failed to construct 'MutationObserver': Please use the 'new' operator.");
    }
    if (typeof callback !== 'function') {
      throw invalid(
        "Failed to construct 'MutationObserver': The callback provided as " +
        'parameter 1 is not a function.'
      );
    }
    this.__callback = callback;
    this.__records = [];
    this.__observations = [];
    observers.push(this);
  }
  MutationObserver.prototype.observe = observe;
  MutationObserver.prototype.disconnect = disconnect;
  MutationObserver.prototype.takeRecords = takeRecords;

  function nodeList(nodes) {
    return nodes;
  }

  // A transient registration of a removed subtree ends with the registration
  // that made it, and so does a transient that such a registration made in
  // turn, at any depth.
  function dropTransients(observations, source) {
    var gone = [source];
    var changed = true;
    while (changed) {
      changed = false;
      var kept = [];
      for (var index = 0; index < observations.length; index++) {
        var entry = observations[index];
        if (entry.transient === true && gone.indexOf(entry.source) !== -1) {
          gone.push(entry);
          changed = true;
          continue;
        }
        kept.push(entry);
      }
      observations = kept;
    }
    return observations;
  }

  function isDescendant(root, node) {
    var current = node.parentNode;
    while (current !== null && current !== undefined) {
      if (current === root) return true;
      current = current.parentNode;
    }
    return false;
  }

  function observed(observation, type, target, attributeName) {
    if (type === 'childList' && !observation.childList) return false;
    if (type === 'attributes' && !observation.attributes) return false;
    if (type === 'characterData' && !observation.characterData) return false;
    if (type === 'attributes' && observation.attributeFilter !== null &&
        observation.attributeFilter.indexOf(attributeName) === -1) {
      return false;
    }
    if (observation.target === target) return true;
    return observation.subtree && isDescendant(observation.target, target);
  }

  // One microtask serves every observer of the realm, and it notifies them in
  // the order they were created, whatever the order of their records.
  var notificationQueued = false;
  var batching = false;
  var pendingNotifications = false;
  function queueNotification() {
    if (batching) {
      pendingNotifications = true;
      return;
    }
    if (notificationQueued) return;
    notificationQueued = true;
    Promise.resolve().then(function () {
      notificationQueued = false;
      var snapshot = observers.slice();
      for (var index = 0; index < snapshot.length; index++) {
        var observer = snapshot[index];
        // A removed subtree stays observed only until this notification, so the
        // temporary registrations go before the callback runs.
        observer.__observations = observer.__observations.filter(function (observation) {
          return observation.transient !== true;
        });
        var pending = observer.__records;
        if (pending.length === 0) continue;
        observer.__records = [];
        try {
          observer.__callback.call(observer, pending, observer);
        } catch (error) {
          // A throwing observer has no effect on the other observers, and the
          // exception is reported in the global of its callback.
          var callback = observer.__callback;
          var realm = typeof globalThis.__zipRealmGlobalOf === 'function'
            ? globalThis.__zipRealmGlobalOf(callback) : null;
          if (realm && typeof realm.__zipReportException === 'function') {
            realm.__zipReportException(error);
          } else if (typeof globalThis.__zipReportException === 'function') {
            globalThis.__zipReportException(error);
          }
        }
      }
    });
  }

  function enqueue(observer, record) {
    observer.__records.push(record);
    queueNotification();
  }

  function record(type, target, added, removed, previous, next, name, namespace, oldValue) {
    if (globalThis.__zipHasObservers !== true) return;
    // A node removed from a subtree watched with `subtree` stays watched until
    // the observers are notified, so a write inside it still queues a record.
    // The registration is temporary: the notification drops it.
    if (type === 'childList' && removed.length > 0) {
      var addedTransient = false;
      for (var registered = 0; registered < observers.length; registered++) {
        var watched = observers[registered].__observations;
        for (var entry = 0; entry < watched.length; entry++) {
          var source = watched[entry];
          // A temporary registration covers its own subtree too, so a node
          // removed from a subtree that is only observed because it was removed
          // is still observed until the notification.
          if (!source.subtree) continue;
          // The registration covers the whole subtree, whichever record type
          // the observer watches, so the covered test ignores the type.
          if (source.target !== target && !isDescendant(source.target, target)) continue;
          for (var gone = 0; gone < removed.length; gone++) {
            watched.push({
              target: removed[gone],
              childList: source.childList,
              attributes: source.attributes,
              characterData: source.characterData,
              subtree: true,
              attributeOldValue: source.attributeOldValue,
              characterDataOldValue: source.characterDataOldValue,
              attributeFilter: source.attributeFilter,
              transient: true,
              source: source
            });
            addedTransient = true;
          }
        }
      }
      // The notification runs even when the removal queues no record for the
      // observer, because the temporary registrations end with it.
      if (addedTransient) queueNotification();
    }
    var state = {
      type: type,
      target: target,
      addedNodes: nodeList(added),
      removedNodes: nodeList(removed),
      previousSibling: previous,
      nextSibling: next,
      attributeName: name === undefined ? null : name,
      attributeNamespace: namespace === undefined ? null : namespace,
      oldValue: oldValue === undefined ? null : oldValue
    };
    for (var index = 0; index < observers.length; index++) {
      var observer = observers[index];
      var match = null;
      var oldWanted = false;
      for (var item = 0; item < observer.__observations.length; item++) {
        var observation = observer.__observations[item];
        if (!observed(observation, type, target, state.attributeName)) continue;
        if (match === null) match = observation;
        if (type === 'attributes' && observation.attributeOldValue) oldWanted = true;
        if (type === 'characterData' && observation.characterDataOldValue) oldWanted = true;
      }
      if (match !== null) {
        var oldValue = oldWanted ? state.oldValue : null;
        var copy = {
          type: state.type,
          target: state.target,
          addedNodes: state.addedNodes,
          removedNodes: state.removedNodes,
          previousSibling: state.previousSibling,
          nextSibling: state.nextSibling,
          attributeName: state.attributeName,
          attributeNamespace: state.attributeNamespace,
          oldValue: oldValue
        };
        enqueue(observer, Object.create(MutationRecord.prototype, {
          __state: { value: copy, writable: true, configurable: true }
        }));
      }
    }
  }

  globalThis.__zipMutationRecord = function (
    type, target, added, removed, previous, next, name, namespace, oldValue
  ) {
    record(type, target, added, removed, previous, next, name, namespace, oldValue);
  };
  // A batch queues one notification after every record is in place, so the
  // observer receives the records of one parser step together. V8 runs a
  // microtask checkpoint when each call from Rust returns, so a batch keeps
  // the notification promise from being queued until the last record.
  globalThis.__zipBeginMutationBatch = function () {
    batching = true;
  };
  globalThis.__zipEndMutationBatch = function () {
    batching = false;
    if (pendingNotifications) {
      pendingNotifications = false;
      queueNotification();
    }
  };

  globalThis.MutationObserver = MutationObserver;
  globalThis.MutationRecord = MutationRecord;
  globalThis.__zipHasObservers = false;
})();
"#;

/// Installs the mutation classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the mutation classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the observer methods to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Reports whether any observer of this realm has a registration.
///
/// A write path calls this once before it captures an old value, so a page
/// without observers pays only this read.
pub(crate) fn observing(scope: &PinScope<'_, '_>) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipHasObservers") else {
        return false;
    };
    global
        .get(scope, key.into())
        .map(|value| value.boolean_value(scope))
        .unwrap_or(false)
}

/// Announces a child list change to the observers of the realm.
pub(crate) fn announce_child_list(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    if !observing(scope) {
        return;
    }
    // A record for an insertion names the siblings the inserted run has in its
    // new parent. The callers pass the siblings of the child before it moved,
    // which are the ones of its old parent, so the record reads them from the
    // tree. A record that also removes nodes (replace, replace all, textContent)
    // keeps the values of its caller: the standard asks for null or for the
    // siblings the removed node had before the change.
    let (previous, next) = if !added.is_empty() && removed.is_empty() {
        let first = added[0];
        let last = added[added.len() - 1];
        super::with_session(|session| {
            (
                super::dom::sibling(&session.document, first, false),
                super::dom::sibling(&session.document, last, true),
            )
        })
        .unwrap_or((previous, next))
    } else {
        (previous, next)
    };
    emit_child_list(scope, target, added, removed, previous, next);
}

/// Announces a child list change with the siblings the caller captured.
///
/// The parser inserts nodes directly into its tree, so the siblings at the
/// moment of the insertion are the ones the record must name. The ordinary
/// [`announce_child_list`] reads the siblings from the tree afterwards, which
/// is too late when later siblings follow before the script runs.
pub(crate) fn announce_child_list_exact(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    if !observing(scope) {
        return;
    }
    emit_child_list(scope, target, added, removed, previous, next);
}

/// Builds and queues one child list mutation record.
fn emit_child_list(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    let target = node_object(scope, target).into();
    let added = node_array(scope, added);
    let removed = node_array(scope, removed);
    let previous = node_or_null(scope, previous);
    let next = node_or_null(scope, next);
    call(
        scope,
        "childList",
        target,
        added,
        removed,
        previous,
        next,
        None,
        None,
        None,
    );
}

/// Announces an attribute change to the observers of the realm.
pub(crate) fn announce_attribute(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    name: &str,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let name = string(scope, name);
    let old = old.and_then(|value| string(scope, value));
    let name_value = name.map(|value| value.into());
    let old_value = old.map(|value| value.into());
    call(
        scope,
        "attributes",
        target,
        empty.into(),
        empty.into(),
        v8::null(scope).into(),
        v8::null(scope).into(),
        name_value,
        None,
        old_value,
    );
}

/// Announces a namespaced attribute change to the observers of the realm.
pub(crate) fn announce_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    name: &str,
    namespace: &str,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let name = string(scope, name);
    let namespace = if namespace.is_empty() {
        None
    } else {
        string(scope, namespace)
    };
    let old = old.and_then(|value| string(scope, value));
    let name_value = name.map(|value| value.into());
    let namespace_value = namespace.map(|value| value.into());
    let old_value = old.map(|value| value.into());
    call(
        scope,
        "attributes",
        target,
        empty.into(),
        empty.into(),
        v8::null(scope).into(),
        v8::null(scope).into(),
        name_value,
        namespace_value,
        old_value,
    );
}

/// Announces a character data change to the observers of the realm.
pub(crate) fn announce_character_data(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let old = old.and_then(|value| string(scope, value));
    let old_value = old.map(|value| value.into());
    call(
        scope,
        "characterData",
        target,
        empty.into(),
        empty.into(),
        v8::null(scope).into(),
        v8::null(scope).into(),
        None,
        None,
        old_value,
    );
}

/// Builds a JavaScript array of node wrappers.
fn node_array<'s>(scope: &mut PinScope<'s, '_>, nodes: &[NodeId]) -> Local<'s, Value> {
    let count = i32::try_from(nodes.len()).unwrap_or(i32::MAX);
    let array = v8::Array::new(scope, count);
    for (index, node) in nodes.iter().enumerate() {
        let wrapper = node_object(scope, *node);
        array.set_index(scope, index as u32, wrapper.into());
    }
    array.into()
}

/// Builds a wrapper, or `null` when the node is absent.
fn node_or_null<'s>(scope: &mut PinScope<'s, '_>, node: Option<NodeId>) -> Local<'s, Value> {
    match node {
        Some(node) => node_object(scope, node).into(),
        None => v8::null(scope).into(),
    }
}

/// Calls the realm's record function with one mutation.
///
/// The call sits behind a `TryCatch`: a failure in the queue must not leave a
/// pending exception that would fail the page script.
#[allow(clippy::too_many_arguments)]
fn call(
    scope: &mut PinScope<'_, '_>,
    kind: &str,
    target: Local<'_, Value>,
    added: Local<'_, Value>,
    removed: Local<'_, Value>,
    previous: Local<'_, Value>,
    next: Local<'_, Value>,
    name: Option<Local<'_, Value>>,
    namespace: Option<Local<'_, Value>>,
    old_value: Option<Local<'_, Value>>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipMutationRecord") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let Some(kind) = string(scope, kind) else {
        return;
    };
    let missing = v8::undefined(scope).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let arguments = [
        kind.into(),
        target,
        added,
        removed,
        previous,
        next,
        name.unwrap_or(missing),
        namespace.unwrap_or(missing),
        old_value.unwrap_or(missing),
    ];
    function.call(&try_catch, global.into(), &arguments);
}
