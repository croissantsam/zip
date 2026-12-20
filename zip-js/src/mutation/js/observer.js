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
            throw invalid("Failed to execute 'observe': At least one of childList, attributes, " +
                'or characterData is required.');
        }
        var attributeOldValue = Boolean(settings.attributeOldValue);
        var characterDataOldValue = Boolean(settings.characterDataOldValue);
        if (attributeOldValue && !attributes) {
            throw invalid("Failed to execute 'observe': attributeOldValue requires attributes.");
        }
        if (characterDataOldValue && !characterData) {
            throw invalid("Failed to execute 'observe': characterDataOldValue requires characterData.");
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
            if (this.__observations[index].transient === true)
                continue;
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
            throw invalid("Failed to construct 'MutationObserver': The callback provided as " +
                'parameter 1 is not a function.');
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
            if (current === root)
                return true;
            current = current.parentNode;
        }
        return false;
    }
    function observed(observation, type, target, attributeName) {
        if (type === 'childList' && !observation.childList)
            return false;
        if (type === 'attributes' && !observation.attributes)
            return false;
        if (type === 'characterData' && !observation.characterData)
            return false;
        if (type === 'attributes' && observation.attributeFilter !== null &&
            observation.attributeFilter.indexOf(attributeName) === -1) {
            return false;
        }
        if (observation.target === target)
            return true;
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
        if (notificationQueued)
            return;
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
                if (pending.length === 0)
                    continue;
                observer.__records = [];
                try {
                    observer.__callback.call(observer, pending, observer);
                }
                catch (error) {
                    // A throwing observer has no effect on the other observers, and the
                    // exception is reported in the global of its callback.
                    var callback = observer.__callback;
                    var realm = (typeof globalThis.__zipRealmGlobalOf === 'function'
                        ? globalThis.__zipRealmGlobalOf(callback) : null);
                    if (realm && typeof realm.__zipReportException === 'function') {
                        realm.__zipReportException(error);
                    }
                    else if (typeof globalThis.__zipReportException === 'function') {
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
        if (globalThis.__zipHasObservers !== true)
            return;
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
                    if (!source.subtree)
                        continue;
                    // The registration covers the whole subtree, whichever record type
                    // the observer watches, so the covered test ignores the type.
                    if (source.target !== target && !isDescendant(source.target, target))
                        continue;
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
            if (addedTransient)
                queueNotification();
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
                if (!observed(observation, type, target, state.attributeName))
                    continue;
                if (match === null)
                    match = observation;
                if (type === 'attributes' && observation.attributeOldValue)
                    oldWanted = true;
                if (type === 'characterData' && observation.characterDataOldValue)
                    oldWanted = true;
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
    globalThis.__zipMutationRecord = function (type, target, added, removed, previous, next, name, namespace, oldValue) {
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
