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
          var realm = (typeof globalThis.__zipRealmGlobalOf === 'function'
            ? globalThis.__zipRealmGlobalOf(callback) : null) as unknown as
            { __zipReportException?: (error: unknown) => void } | null;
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
    if ((globalThis.__zipHasObservers as unknown) !== true) return;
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
