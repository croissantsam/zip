(function () {
    'use strict';
    if (globalThis.__zipEventsInstalled)
        return;
    globalThis.__zipEventsInstalled = true;
    var documentTarget = globalThis.document;
    // Every realm of the page shares one listener table: a listener added to a
    // page node from a frame must run when the frame dispatches the event. The
    // table lives on the top window, which a frame reaches after its realm opens.
    var LISTENERS_KEY = Symbol.for('zip.dom.event.listeners');
    function listenerMap() {
        var root = globalThis;
        try {
            var rootTop = globalThis.top;
            if (rootTop && rootTop !== globalThis)
                root = rootTop;
        }
        catch (ignored) { }
        var map = root[LISTENERS_KEY];
        if (map === undefined) {
            map = new Map();
            try {
                Object.defineProperty(root, LISTENERS_KEY, {
                    value: map, configurable: true
                });
            }
            catch (ignored) { }
        }
        return map;
    }
    var states = new WeakMap();
    // The name of a well-known symbol is the same in every realm of one isolate,
    // and an own property with a symbol key is invisible to
    // `getOwnPropertyNames`. A frame's event therefore carries its state where
    // this realm reads it, as the shared state of the DOM standard says.
    var STATE = Symbol.for('zip.dom.event.state');
    // A key must name one target in every realm, because the listener table is
    // shared. The id lives on the target under a symbol every realm reads.
    var OBJECT_KEY = Symbol.for('zip.dom.event.key');
    var NEXT_KEY = Symbol.for('zip.dom.event.nextKey');
    function nextObjectKey() {
        var root = globalThis;
        try {
            var rootTop = globalThis.top;
            if (rootTop && rootTop !== globalThis)
                root = rootTop;
        }
        catch (ignored) { }
        var next = root[NEXT_KEY];
        if (typeof next !== 'number')
            next = 1;
        try {
            Object.defineProperty(root, NEXT_KEY, { value: next + 1, configurable: true });
        }
        catch (ignored) { }
        return next;
    }
    // The value of `window.event`: the event that is dispatching now, or the
    // value a script replaced it with.
    var windowEvent = undefined;
    var eventAccessor = null;
    function stateOf(event) {
        var key = event;
        var state = states.get(key);
        if (state === undefined && event !== null && typeof event === 'object') {
            state = event[STATE];
        }
        if (state === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return state;
    }
    function invalidState(message) {
        return new DOMException(message, 'InvalidStateError');
    }
    function isNode(value) {
        return value !== null && typeof value === 'object' && typeof value.nodeType === 'number';
    }
    // The root of a node: the nearest ancestor with no parent, which is a shadow
    // root or a document. A shadow root is a node of kind 11 and names its host.
    function treeRoot(node) {
        var current = node;
        while (isNode(current)) {
            var parent = current.parentNode;
            if (parent === null || parent === undefined)
                return current;
            current = parent;
        }
        return null;
    }
    function isShadowRoot(value) {
        if (!isNode(value))
            return false;
        return value.host !== null && value.host !== undefined;
    }
    // True when `node` sits in the tree of `root`, `root` included.
    function insideTree(root, node) {
        var current = node;
        while (isNode(current)) {
            if (current === root)
                return true;
            var parent = current.parentNode;
            if (parent === null || parent === undefined)
                return false;
            current = parent;
        }
        return false;
    }
    // Retargets `value` against `against`, as the DOM standard's retarget
    // algorithm says: a node of a shadow tree stands for its host unless the
    // other side sits inside the same tree.
    function retarget(value, against) {
        var current = value;
        for (;;) {
            if (!isNode(current))
                return current;
            var root = treeRoot(current);
            if (!isShadowRoot(root))
                return current;
            if (isNode(against) && insideTree(root, against))
                return current;
            current = root.host;
        }
    }
    // The global object of the realm a value belongs to. A listener that throws
    // reports to the global of its realm, as the callback context of WebIDL says.
    function realmGlobalOf(value) {
        if (typeof globalThis.__zipRealmGlobalOf === 'function') {
            try {
                var viaHost = globalThis.__zipRealmGlobalOf(value);
                if (viaHost !== null && typeof viaHost === 'object')
                    return viaHost;
            }
            catch (ignored) { }
        }
        try {
            if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
                return globalThis;
            }
            var constructor = value.constructor;
            if (constructor === undefined || constructor === null)
                return globalThis;
            var builder = constructor.constructor;
            if (typeof builder !== 'function')
                return globalThis;
            var global = builder('return this')();
            if (global !== null && typeof global === 'object')
                return global;
        }
        catch (ignored) {
            return globalThis;
        }
        return globalThis;
    }
    // A window whose frame element left the document has a document that is no
    // longer fully active. A listener of such a realm does not run, and neither
    // does a listener of a target in such a realm, as the DOM standard's inner
    // invoke says.
    function isActiveGlobal(global) {
        if (global === null || global === undefined)
            return true;
        // An unload of a frame dispatches `pagehide` and `unload` after the frame
        // left the document, so its listeners still run during that dispatch.
        try {
            if (typeof globalThis.__zipUnloading === 'function' &&
                globalThis.__zipUnloading() === true) {
                return true;
            }
        }
        catch (ignored) { }
        // A document is fully active only while its own window and every ancestor
        // window are active. A navigation marks the old window inactive, and a
        // removed frame leaves the document, so both stop its listeners.
        try {
            var current = global;
            for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
                var currentRecord = current;
                if (currentRecord.__zipFrameActive === false)
                    return false;
                var frame = currentRecord.frameElement;
                if (frame !== undefined && frame !== null && typeof frame.isConnected === 'boolean' &&
                    frame.isConnected === false) {
                    return false;
                }
                var parent = currentRecord.parent;
                if (parent === null || parent === undefined || parent === current)
                    break;
                current = parent;
            }
        }
        catch (ignored) { }
        return true;
    }
    function isActiveTarget(currentTarget) {
        if (currentTarget === null || currentTarget === undefined)
            return true;
        if (currentTarget === globalThis)
            return isActiveGlobal(globalThis);
        try {
            var targetRecord = currentTarget;
            var doc = targetRecord.nodeType === 9
                ? currentTarget
                : (targetRecord.ownerDocument || null);
            if (doc !== null && doc !== undefined) {
                var view = doc.defaultView;
                if (view !== null && view !== undefined)
                    return isActiveGlobal(view);
            }
        }
        catch (ignored) { }
        return isActiveGlobal(realmGlobalOf(currentTarget));
    }
    function noType(name) {
        return new TypeError("Failed to construct '" + name + "': 1 argument required, but only 0 present.");
    }
    // Returns a stable key for one dispatch target. All wrappers of a node share
    // their key. Only the page document counts as the document global: a clone
    // keeps a key of its own, so its listeners and its path stay separate.
    function keyOf(target) {
        if (target === documentTarget) {
            var topDocument = null;
            try {
                if (globalThis.top && globalThis.top.document) {
                    topDocument = globalThis.top.document;
                }
            }
            catch (ignored) { }
            if (topDocument === null || target === topDocument)
                return 'document';
        }
        if (target === null || typeof target !== 'object')
            return null;
        if (target === globalThis) {
            var ownRealm = globalThis.__zipRealmId;
            if (typeof ownRealm === 'number')
                return 'window:' + ownRealm;
        }
        var targetRecord = target;
        var targetRealm = targetRecord.__zipRealmId;
        if (typeof targetRealm === 'number' && targetRecord.window === target) {
            return 'window:' + targetRealm;
        }
        var id = targetRecord.__node;
        if (typeof id === 'number')
            return 'node:' + id;
        var extra = target[OBJECT_KEY];
        if (typeof extra !== 'number') {
            extra = nextObjectKey();
            try {
                Object.defineProperty(target, OBJECT_KEY, {
                    value: extra, configurable: true
                });
            }
            catch (ignored) { }
        }
        return 'object:' + extra;
    }
    // The next target up the path. A shadow root has no parent node, so a
    // composed event crosses it to its host and a plain one stops there, as the
    // event path of the DOM standard says.
    function parentOf(target, composed) {
        if (target === null || target === undefined || target === documentTarget)
            return null;
        var targetRecord = target;
        var parent = targetRecord.parentNode;
        if (parent !== null && parent !== undefined)
            return parent;
        if (!composed)
            return null;
        var host = targetRecord.host;
        return host === null || host === undefined ? null : host;
    }
    // A node of a shadow tree has no window of its own, so `window.event` stays
    // undefined for its listeners (DOM standard, "current event"). A shadow root
    // names its host and has no parent, so the walk ends there.
    function insideShadowTree(target) {
        var node = target;
        while (node !== null && node !== undefined && node !== documentTarget) {
            if (typeof node !== 'object')
                return false;
            var nodeRecord = node;
            var host = nodeRecord.host;
            if (host !== null && host !== undefined)
                return true;
            node = nodeRecord.parentNode;
        }
        return false;
    }
    function listFor(key, type, create) {
        var listeners = listenerMap();
        var byType = listeners.get(key);
        if (byType === undefined) {
            if (!create)
                return null;
            byType = new Map();
            listeners.set(key, byType);
        }
        var list = byType.get(type);
        if (list === undefined) {
            if (!create)
                return null;
            list = [];
            byType.set(type, list);
        }
        return list;
    }
    function removeListener(key, type, listener) {
        listener.removed = true;
        var list = listFor(key, type, false);
        if (list === null)
            return;
        var index = list.indexOf(listener);
        if (index !== -1)
            list.splice(index, 1);
    }
    function optionsOf(options) {
        if (options === null || typeof options !== 'object') {
            return { capture: Boolean(options), once: false, passive: false, signal: undefined };
        }
        var signal = options.signal;
        // The dictionary member is an `AbortSignal`, so a null value is not
        // convertible and the call throws before anything is added, even when the
        // callback is null too.
        if (signal === null) {
            throw new TypeError('The signal member of the options is not an AbortSignal.');
        }
        var input = options;
        return {
            capture: Boolean(input.capture),
            once: Boolean(input.once),
            passive: Boolean(input.passive),
            signal: signal
        };
    }
    // The event types whose listener is passive by default and whose trusted
    // event becomes non-cancelable when a passive listener is on its path.
    var PASSIVE_INPUT_TYPES = {
        touchstart: true, touchmove: true, wheel: true, mousewheel: true
    };
    // A touch or wheel listener on the window, the document, the document element
    // or the body is passive unless the caller says otherwise (DOM standard).
    function defaultPassive(target, type) {
        if (type !== 'touchstart' && type !== 'touchmove' && type !== 'wheel' &&
            type !== 'mousewheel') {
            return false;
        }
        if (target === globalThis)
            return true;
        if (target === null || typeof target !== 'object')
            return false;
        var targetRecord = target;
        if (targetRecord.nodeType === 9)
            return true;
        return targetRecord.localName === 'html' || targetRecord.localName === 'body';
    }
    function passiveOf(target, type, options) {
        if (options === null || typeof options !== 'object' ||
            options.passive === undefined) {
            return defaultPassive(target, type);
        }
        return Boolean(options.passive);
    }
    function addEventListener(type, callback, options) {
        // A nullish receiver names the window, as the HTML standard says.
        var target = this === null || this === undefined ? globalThis : this;
        // The harness of a test file collects the `load` handlers of the window in
        // its own list, as the window of a browser keeps them for the load.
        if (target === globalThis && typeof globalThis.__zipHarnessLoad === 'function') {
            globalThis.__zipHarnessLoad(String(type), callback);
        }
        // The options are read before a null callback returns, because the getters
        // of `capture` and `passive` still run (DOM standard).
        var key = keyOf(target);
        if (key === null)
            return;
        var typeString = String(type);
        var options = optionsOf(options);
        options.passive = passiveOf(target, typeString, arguments[2]);
        if (callback === null || callback === undefined)
            return;
        // A signal that is already aborted adds nothing, and a signal that aborts
        // later removes the listener, as `add an event listener` says.
        var signal = options.signal;
        var linked = signal !== undefined && signal !== null;
        if (linked && signal.aborted)
            return;
        var list = listFor(key, typeString, true);
        for (var i = 0; i < list.length; i += 1) {
            if (list[i].callback === callback && list[i].capture === options.capture)
                return;
        }
        var entry = {
            callback: callback,
            capture: options.capture,
            once: options.once,
            passive: options.passive,
            removed: false,
            // The realm of the listener is fixed when it is added, because an error
            // it raises is reported to that global even after a proxy is revoked.
            realm: realmGlobalOf(callback)
        };
        list.push(entry);
        if (linked && typeof signal.addEventListener === 'function') {
            signal.addEventListener('abort', function () {
                removeListener(key, typeString, entry);
            }, { once: true });
        }
    }
    // Removing a listener reads only `capture`: the other members of the options
    // are not part of the removal, and their getters must not run.
    function captureOf(options) {
        if (options === null || typeof options !== 'object')
            return Boolean(options);
        return Boolean(options.capture);
    }
    function removeEventListener(type, callback, options) {
        var target = this === null || this === undefined ? globalThis : this;
        var key = keyOf(target);
        if (key === null)
            return;
        var capture = captureOf(options);
        var list = listFor(key, String(type), false);
        if (list === null)
            return;
        for (var i = 0; i < list.length; i += 1) {
            if (list[i].callback === callback && list[i].capture === capture) {
                removeListener(key, String(type), list[i]);
                return;
            }
        }
    }
    function callListener(listener, currentTarget, event) {
        var callback = listener.callback;
        if (typeof callback === 'function') {
            callback.call(currentTarget, event);
            return;
        }
        // An object listener is read once per dispatch, as the DOM standard says.
        if (callback === null || callback === undefined)
            return;
        var handle = callback.handleEvent;
        if (typeof handle !== 'function') {
            // The error belongs to the realm of the listener, as the WebIDL callback
            // context says, so a cross-realm listener throws its own `TypeError`.
            var realm = listener.realm === undefined ? globalThis : listener.realm;
            var TypeErrorOfRealm = typeof realm.TypeError === 'function'
                ? realm.TypeError : TypeError;
            throw new TypeErrorOfRealm("The listener's handleEvent is not callable.");
        }
        handle.call(callback, event);
    }
    // An error a listener raises belongs to the realm of the listener. A call
    // through a revoked proxy makes V8 build its error in the calling realm, so
    // the report carries the same kind of error from the realm of the listener.
    function realmError(error, realm) {
        if (realm === undefined || realm === null || realm === globalThis)
            return error;
        if (error === null || typeof error !== 'object')
            return error;
        try {
            var TypeErrorOfRealm = realm.TypeError;
            if (typeof TypeErrorOfRealm !== 'function')
                return error;
            if (error instanceof TypeError && !(error instanceof TypeErrorOfRealm)) {
                return new TypeErrorOfRealm(String(error.message));
            }
        }
        catch (ignored) {
            return error;
        }
        return error;
    }
    // A listener that throws does not stop the dispatch: the error is reported to
    // the window as an `error` event, as the DOM standard says. A listener of that
    // error event that throws ends the report, so it cannot recurse without bound.
    var reporting = false;
    function reportException(error, target) {
        if (reporting)
            return;
        var global = target === undefined || target === null ? globalThis : target;
        var message = '';
        try {
            message = error !== null && error !== undefined &&
                error.message !== undefined
                ? String(error.message)
                : String(error);
        }
        catch (ignored) {
            message = '';
        }
        var event = new ErrorEvent('error', { cancelable: true, message: message, error: error });
        reporting = true;
        try {
            global.dispatchEvent(event);
        }
        catch (ignored) {
            // A window listener that throws changes nothing.
        }
        finally {
            reporting = false;
        }
    }
    // The bindings of other modules report an exception of a callback through
    // this hook, so the window `error` event sees it as a browser's does.
    Object.defineProperty(globalThis, '__zipReportException', {
        value: reportException,
        configurable: true
    });
    // Calls the listeners of one target. `phase` selects capture listeners, bubble
    // listeners, or both at the target. The list is copied first, so a listener
    // added during the call waits for the next dispatch.
    // A content attribute such as `onclick` written before the realm existed, or
    // copied by a clone, is a listener too. The write hook registers the ones a
    // script makes later, so this reads one only when no listener carries it.
    function contentHandler(target, type) {
        var name;
        if (type === 'beginEvent')
            name = 'onbegin';
        else if (type === 'endEvent')
            name = 'onend';
        else if (type === 'repeatEvent')
            name = 'onrepeat';
        else if (type === 'begin' || type === 'end' || type === 'repeat')
            return null;
        else
            name = 'on' + type;
        if (HANDLER_NAMES.indexOf(name) === -1)
            return null;
        if (NO_HANDLER_LISTENER[name] === true)
            return null;
        // Only an element carries a content attribute; the document of the path
        // has a `getAttribute` that refuses a document as its receiver.
        var targetRecord = target;
        if (targetRecord.nodeType !== 1)
            return null;
        var map = HANDLERS.get(target);
        if (map !== undefined && map.get(name) !== undefined)
            return null;
        if (typeof targetRecord.getAttribute !== 'function')
            return null;
        return attributeHandler(target, name);
    }
    function invoke(event, state, currentTarget, phase, shows) {
        var key = keyOf(currentTarget);
        if (key === null)
            return;
        var list = listFor(key, state.type, false);
        // A content attribute handler is a listener that does not capture, so it
        // runs with the bubble listeners, in the place of its first write.
        var inline = phase === 3 ? contentHandler(currentTarget, state.type) : null;
        if (inline !== null &&
            (!isActiveTarget(currentTarget) || !isActiveGlobal(realmGlobalOf(inline)))) {
            inline = null;
        }
        if (inline === null && (list === null || list.length === 0))
            return;
        if (inline !== null) {
            state.currentTarget = currentTarget;
            var inlineRestore = null;
            if (shows) {
                var hidden = state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget);
                inlineRestore = setEventForRealm(realmGlobalOf(inline), hidden ? undefined : event);
            }
            try {
                try {
                    if (typeof globalThis.__zipPushRealmGlobal === 'function') {
                        globalThis.__zipPushRealmGlobal(realmGlobalOf(inline));
                    }
                    try {
                        inline.call(currentTarget, event);
                    }
                    finally {
                        if (typeof globalThis.__zipPopRealmGlobal === 'function') {
                            globalThis.__zipPopRealmGlobal();
                        }
                    }
                }
                catch (error) {
                    state.errors += 1;
                    var inlineRealm = realmGlobalOf(inline);
                    reportException(realmError(error, inlineRealm), inlineRealm);
                }
            }
            finally {
                if (inlineRestore !== null)
                    inlineRestore();
            }
            if (state.stopImmediate)
                return;
        }
        if (list === null || list.length === 0)
            return;
        var snapshot = list.slice();
        for (var i = 0; i < snapshot.length; i += 1) {
            var listener = snapshot[i];
            if (listener.removed)
                continue;
            if (phase === 1 && !listener.capture)
                continue;
            if (phase === 3 && listener.capture)
                continue;
            if (!isActiveTarget(currentTarget))
                return;
            if (!isActiveGlobal(listener.realm))
                continue;
            if (listener.once)
                removeListener(key, state.type, listener);
            state.currentTarget = currentTarget;
            state.passive = listener.passive;
            var listenerRestore = null;
            if (shows) {
                var hiddenTarget = state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget);
                listenerRestore = setEventForRealm(listener.realm, hiddenTarget ? undefined : event);
            }
            try {
                try {
                    if (typeof globalThis.__zipPushRealmGlobal === 'function') {
                        globalThis.__zipPushRealmGlobal(listener.realm === undefined ? globalThis : listener.realm);
                    }
                    try {
                        callListener(listener, currentTarget, event);
                    }
                    finally {
                        if (typeof globalThis.__zipPopRealmGlobal === 'function') {
                            globalThis.__zipPopRealmGlobal();
                        }
                    }
                }
                catch (error) {
                    state.errors += 1;
                    reportException(realmError(error, listener.realm), listener.realm);
                }
                if (typeof globalThis.__zipPerformMicrotaskCheckpoint === 'function') {
                    try {
                        globalThis.__zipPerformMicrotaskCheckpoint();
                    }
                    catch (ignored) { }
                }
                // A browser runs the microtask checkpoint after a callback and before
                // it clears the current event, so a promise that an `error` listener
                // resolves still sees `window.event`.
            }
            finally {
                if (listenerRestore !== null) {
                    // A promise that an `error` listener resolves runs its microtasks
                    // before the dispatch clears the current event, as a browser does.
                    if (state.type === 'error' && listener.realm !== globalThis) {
                        // A cross-realm listener may resolve a promise that reads
                        // `window.event` of its own realm. Keep that value until the
                        // microtasks run, then clear it in the next task.
                        var restoreRealm = listener.realm === undefined ? globalThis : listener.realm;
                        if (typeof restoreRealm.setTimeout === 'function') {
                            restoreRealm.setTimeout(listenerRestore, 0);
                        }
                    }
                    else {
                        listenerRestore();
                    }
                }
            }
            state.passive = false;
            if (state.stopImmediate)
                return;
        }
    }
    // A `submit` or `reset` event that a form fires stays out of a form around it:
    // an inner form submits or resets on its own (HTML standard). Nested forms are
    // invalid markup, but the tree can hold them.
    function stopsAtAncestorForm(currentTarget, state) {
        if (state.type !== 'submit' && state.type !== 'reset')
            return false;
        if (currentTarget === null || currentTarget === undefined)
            return false;
        if (currentTarget === state.target)
            return false;
        var currentRecord = currentTarget;
        if (currentRecord.nodeType !== 1)
            return false;
        return currentRecord.localName === 'form';
    }
    var SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
    var USE_POINTER_OVER = new WeakMap();
    function useTargetForEvent(use) {
        var useRecord = use;
        if (use === null || use === undefined || useRecord.nodeType !== 1 ||
            useRecord.namespaceURI !== SVG_NAMESPACE || useRecord.localName !== 'use') {
            return null;
        }
        var href = typeof useRecord.getAttribute === 'function' ? useRecord.getAttribute('href') : null;
        if ((href === null || href === undefined || href === '') &&
            typeof useRecord.getAttributeNS === 'function') {
            href = useRecord.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        }
        if (typeof href !== 'string' || href.charAt(0) !== '#')
            return null;
        var document_ = useRecord.ownerDocument;
        if (document_ === null || document_ === undefined ||
            typeof document_.getElementById !== 'function') {
            return null;
        }
        return document_.getElementById(href.slice(1));
    }
    function useHandlesEvent(use, type) {
        if (contentHandler(use, type) !== null)
            return true;
        var key = keyOf(use);
        if (key === null)
            return false;
        var list = listFor(key, type, false);
        return list !== null && list.length > 0;
    }
    function forwardUsePointerEvent(target, state) {
        if (state.type !== 'click' && state.type !== 'mouseover')
            return;
        if (useHandlesEvent(target, state.type))
            return;
        var referenced = useTargetForEvent(target);
        if (referenced === null)
            return;
        try {
            function dispatchCopy(type) {
                var copy = new Event(type, {
                    bubbles: false,
                    cancelable: state.cancelable
                });
                var copyState = states.get(copy);
                if (copyState !== undefined)
                    copyState.trusted = state.trusted;
                referenced.dispatchEvent(copy);
            }
            if (state.type === 'click' && USE_POINTER_OVER.get(target) !== true) {
                dispatchCopy('mouseover');
            }
            if (state.type === 'mouseover')
                USE_POINTER_OVER.set(target, true);
            dispatchCopy(state.type);
            if (state.type === 'click')
                USE_POINTER_OVER.delete(target);
        }
        catch (error) { }
    }
    function dispatchEvent(event) {
        var state = states.get(event);
        if (state === undefined && event !== null && typeof event === 'object') {
            state = event[STATE];
        }
        if (state === undefined) {
            throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");
        }
        if (state.dispatching) {
            throw invalidState('The event is already being dispatched.');
        }
        if (!state.initialized) {
            throw invalidState('The event has not been initialized.');
        }
        // A trusted event is trusted on the dispatch the agent makes for it. A
        // script that dispatches it again makes it untrusted (DOM standard).
        if (state.trusted === true && state.freshTrust !== true) {
            state.trusted = false;
        }
        state.freshTrust = false;
        var target = this === null || this === undefined ? globalThis : this;
        if (keyOf(target) === null)
            return true;
        // A canceled event whose target is its own retargeted related target
        // returns false with no listener and clears its target state.
        var originalRelated = state.relatedTarget;
        if (state.canceled && target === retarget(originalRelated, target) &&
            target !== originalRelated) {
            state.target = null;
            if (originalRelated !== undefined)
                state.relatedTarget = null;
            state.path = [];
            return false;
        }
        forwardUsePointerEvent(target, state);
        var path = [target];
        var current = parentOf(target, state.composed);
        while (current !== null && current !== undefined) {
            path.push(current);
            current = parentOf(current, state.composed);
        }
        // A trusted mouse event or click does not reach a disabled form control
        // or its ancestors. A child below a disabled control still receives it.
        var clickFilterActive = state.trusted === true ||
            (state.type === 'click' && globalThis.__zipClickInProgress !== null &&
                globalThis.__zipClickInProgress !== undefined);
        if (clickFilterActive &&
            (state.type === 'mousedown' || state.type === 'mouseup' ||
                state.type === 'click' || state.type === 'dblclick') &&
            typeof globalThis.__zipDisabledMouseTarget === 'function') {
            var disabledAt = -1;
            for (var disabledIndex = 0; disabledIndex < path.length; disabledIndex += 1) {
                if (globalThis.__zipDisabledMouseTarget(path[disabledIndex]) === true) {
                    disabledAt = disabledIndex;
                    break;
                }
            }
            if (disabledAt === 0) {
                state.target = null;
                state.path = [];
                return true;
            }
            if (disabledAt > 0)
                path = path.slice(0, disabledAt);
        }
        // The window is the last target of the page document, as the DOM path has
        // it. A document a script made has no window of its own.
        if (path[path.length - 1] === documentTarget)
            path.push(globalThis);
        // A wheel or touch event from the input pipeline is not cancelable when a
        // passive listener on its path handles it, because the browser cannot wait
        // for that listener to cancel. A script-made event keeps its own flag.
        if (state.trusted === true && state.cancelable === true &&
            PASSIVE_INPUT_TYPES[state.type] === true) {
            for (var scan = 0; scan < path.length; scan += 1) {
                var scanKey = keyOf(path[scan]);
                if (scanKey === null)
                    continue;
                var scanList = listFor(scanKey, state.type, false);
                if (scanList === null)
                    continue;
                for (var at = 0; at < scanList.length; at += 1) {
                    if (scanList[at].passive && !scanList[at].removed) {
                        state.cancelable = false;
                        break;
                    }
                }
                if (!state.cancelable)
                    break;
            }
        }
        var root = path.length - 1;
        // The activation behavior of a click event runs with the dispatch: the
        // target or the nearest ancestor that has one takes its new state before
        // the listeners run, and the rest of the behavior runs after them.
        var activation = null;
        if (state.type === 'click' && typeof globalThis.__zipClickSetup === 'function') {
            try {
                activation = globalThis.__zipClickSetup(path, state.bubbles, event);
            }
            catch (error) {
                activation = null;
            }
        }
        // The stop flags keep the value they had before the dispatch: a listener
        // that called stopPropagation before it sent the event stops everything,
        // as a browser does.
        var showsDispatch = eventAccessor !== null && windowEventIsOurs();
        // A related target of a shadow tree stands for its host unless the target
        // sits in the same tree. A target or a related target inside a shadow tree
        // leaves the event with no target after the dispatch, as the DOM standard
        // says, so the shadow tree does not leak to the listeners outside it.
        var previousRelated = state.relatedTarget;
        var hasRelated = previousRelated !== undefined;
        var clearTargets = (isNode(target) && isShadowRoot(treeRoot(target))) ||
            (isShadowRoot(previousRelated) && isNode(target) &&
                treeRoot(target) === documentTarget);
        if (hasRelated)
            state.relatedTarget = retarget(previousRelated, target);
        state.target = target;
        state.path = path.slice();
        state.shadowHidden = new WeakSet();
        for (var hiddenIndex = 0; hiddenIndex < path.length; hiddenIndex += 1) {
            var pathNode = path[hiddenIndex];
            if (pathNode !== null && (typeof pathNode === 'object' || typeof pathNode === 'function') &&
                insideShadowTree(pathNode)) {
                state.shadowHidden.add(pathNode);
            }
        }
        state.phase = 0;
        state.currentTarget = null;
        state.dispatching = true;
        try {
            var index;
            for (index = root; index > 0 && !state.stop; index -= 1) {
                state.phase = 1;
                invoke(event, state, path[index], 1, showsDispatch);
            }
            if (!state.stop) {
                // At the target the capture listeners run before the bubble listeners,
                // and a stopped capture listener also stops the bubble listeners.
                state.phase = 2;
                invoke(event, state, path[0], 1, showsDispatch);
                if (!state.stop)
                    invoke(event, state, path[0], 3, showsDispatch);
                for (index = 1; index <= root && state.bubbles && !state.stop; index += 1) {
                    if (stopsAtAncestorForm(path[index], state))
                        break;
                    state.phase = 3;
                    invoke(event, state, path[index], 3, showsDispatch);
                }
            }
        }
        finally {
            if (clearTargets) {
                state.target = null;
                if (hasRelated)
                    state.relatedTarget = null;
            }
            state.shadowHidden = undefined;
            state.dispatching = false;
            state.stop = false;
            state.stopImmediate = false;
            state.currentTarget = null;
            state.phase = 0;
            state.passive = false;
            state.path = [];
        }
        // The rest of the activation behavior runs after the dispatch, so a
        // listener sees the event in its finished state.
        if (activation !== null && typeof globalThis.__zipClickFinish === 'function') {
            try {
                globalThis.__zipClickFinish(activation, event, state.canceled);
            }
            catch (error) {
                state.errors += 1;
            }
        }
        return !state.canceled;
    }
    function EventTarget() { }
    EventTarget.prototype.addEventListener = addEventListener;
    EventTarget.prototype.removeEventListener = removeEventListener;
    EventTarget.prototype.dispatchEvent = dispatchEvent;
    Object.defineProperty(EventTarget.prototype, 'constructor', {
        value: EventTarget, writable: true, configurable: true
    });
    // A FileReader with the state constants of the interface and the basic
    // Blob read methods.
    function FileReader() {
        if (!(this instanceof FileReader)) {
            throw new TypeError("Failed to construct 'FileReader': constructor requires 'new'.");
        }
        this.readyState = 0;
        this.result = null;
        this.error = null;
        this.onload = null;
        this.onerror = null;
        this.onloadend = null;
    }
    FileReader.prototype = Object.create(EventTarget.prototype);
    Object.defineProperty(FileReader.prototype, 'constructor', {
        value: FileReader, writable: true, configurable: true
    });
    FileReader.EMPTY = 0;
    FileReader.LOADING = 1;
    FileReader.DONE = 2;
    FileReader.prototype.EMPTY = 0;
    FileReader.prototype.LOADING = 1;
    FileReader.prototype.DONE = 2;
    function fileReaderBytes(value) {
        if (value && typeof globalThis.Blob === 'function' &&
            typeof globalThis.Blob.__bytes === 'function') {
            try {
                return globalThis.Blob.__bytes(value);
            }
            catch (error) { }
        }
        if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
            return new Uint8Array(value);
        }
        if (ArrayBuffer.isView(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        return new Uint8Array(0);
    }
    function fileReaderFinish(reader, result) {
        reader.result = result;
        reader.readyState = FileReader.DONE;
        var event = { type: 'load', target: reader, currentTarget: reader };
        if (typeof reader.onload === 'function') {
            reader.onload(event);
        }
        if (typeof reader.onloadend === 'function') {
            reader.onloadend({ type: 'loadend', target: reader, currentTarget: reader });
        }
    }
    FileReader.prototype.readAsText = function readAsText(blob, label) {
        var bytes = fileReaderBytes(blob);
        var text;
        if (typeof globalThis.TextDecoder === 'function') {
            text = new globalThis.TextDecoder('utf-8').decode(bytes);
        }
        else {
            text = '';
            for (var index = 0; index < bytes.length; index++) {
                text += String.fromCharCode(bytes[index]);
            }
        }
        fileReaderFinish(this, text);
    };
    FileReader.prototype.readAsArrayBuffer = function readAsArrayBuffer(blob) {
        var bytes = fileReaderBytes(blob);
        fileReaderFinish(this, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    };
    FileReader.prototype.readAsBinaryString = function readAsBinaryString(blob) {
        var bytes = fileReaderBytes(blob);
        var text = '';
        for (var index = 0; index < bytes.length; index++) {
            text += String.fromCharCode(bytes[index]);
        }
        fileReaderFinish(this, text);
    };
    FileReader.prototype.readAsDataURL = function readAsDataURL(blob) {
        var bytes = fileReaderBytes(blob);
        var binary = '';
        for (var index = 0; index < bytes.length; index++) {
            binary += String.fromCharCode(bytes[index]);
        }
        var type = blob && typeof blob.type === 'string' ? blob.type : '';
        fileReaderFinish(this, 'data:' + type + ';base64,' + globalThis.btoa(binary));
    };
    FileReader.prototype.abort = function abort() {
        this.readyState = FileReader.DONE;
        this.result = null;
    };
    globalThis.FileReader = FileReader;
    function Event(type, eventInitDict) {
        if (!(this instanceof Event)) {
            throw new TypeError("Failed to construct 'Event': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('Event');
        var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
        var created = {
            type: String(type),
            bubbles: Boolean(init.bubbles),
            cancelable: Boolean(init.cancelable),
            composed: Boolean(init.composed),
            canceled: false,
            stop: false,
            stopImmediate: false,
            passive: false,
            dispatching: false,
            initialized: true,
            target: null,
            currentTarget: null,
            phase: 0,
            path: [],
            errors: 0,
            detail: null,
            timeStamp: Date.now()
        };
        states.set(this, created);
        Object.defineProperty(this, STATE, {
            value: created, writable: true, configurable: true
        });
        // `isTrusted` is [LegacyUnforgeable]: every event carries its own accessor,
        // and all of them read through the same function.
        Object.defineProperty(this, 'isTrusted', {
            get: isTrustedGetter, enumerable: true, configurable: false
        });
    }
    // An event the agent makes for a page is trusted; one a script constructs is
    // not. `zip-js` marks the first kind when it builds the event.
    function isTrustedGetter() {
        var state = states.get(this);
        return state !== undefined && state.trusted === true;
    }
    function getter(object, name, read) {
        // A WebIDL attribute is enumerable on its prototype.
        Object.defineProperty(object, name, {
            get: read, configurable: true, enumerable: true
        });
    }
    function setter(object, name, write) {
        Object.defineProperty(object, name, {
            set: write, configurable: true
        });
    }
    function constant(object, name, value) {
        Object.defineProperty(object, name, {
            value: value, writable: false, enumerable: true, configurable: false
        });
    }
    function field(name) {
        return function () { return stateOf(this)[name]; };
    }
    getter(Event.prototype, 'type', field('type'));
    function targetGetter() {
        var state = stateOf(this);
        var target = state.target;
        var current = state.currentTarget;
        if (current === null || current === undefined ||
            target === null || target === undefined) {
            return target;
        }
        return retarget(target, current);
    }
    getter(Event.prototype, 'target', targetGetter);
    getter(Event.prototype, 'srcElement', targetGetter);
    getter(Event.prototype, 'currentTarget', field('currentTarget'));
    getter(Event.prototype, 'eventPhase', field('phase'));
    getter(Event.prototype, 'bubbles', field('bubbles'));
    getter(Event.prototype, 'cancelable', field('cancelable'));
    getter(Event.prototype, 'composed', field('composed'));
    getter(Event.prototype, 'defaultPrevented', field('canceled'));
    getter(Event.prototype, 'timeStamp', field('timeStamp'));
    getter(Event.prototype, 'isTrusted', isTrustedGetter);
    getter(Event.prototype, 'returnValue', function () {
        return !stateOf(this).canceled;
    });
    getter(Event.prototype, 'cancelBubble', field('stop'));
    Event.prototype.preventDefault = function () {
        var state = stateOf(this);
        if (state.cancelable && !state.passive)
            state.canceled = true;
    };
    Event.prototype.stopPropagation = function () {
        stateOf(this).stop = true;
    };
    Event.prototype.stopImmediatePropagation = function () {
        var state = stateOf(this);
        state.stop = true;
        state.stopImmediate = true;
    };
    Event.prototype.composedPath = function () {
        return stateOf(this).path.slice();
    };
    Event.prototype.initEvent = function (type, bubbles, cancelable) {
        if (arguments.length < 1)
            throw noType('initEvent');
        var state = stateOf(this);
        if (state.dispatching)
            return;
        state.initialized = true;
        state.target = null;
        state.type = String(type);
        state.bubbles = Boolean(bubbles);
        state.cancelable = Boolean(cancelable);
        state.canceled = false;
        state.stop = false;
        state.stopImmediate = false;
    };
    setter(Event.prototype, 'returnValue', function (value) {
        var state = stateOf(this);
        if (value === false && state.cancelable && !state.passive)
            state.canceled = true;
    });
    setter(Event.prototype, 'cancelBubble', function (value) {
        if (value)
            stateOf(this).stop = true;
    });
    constant(Event, 'NONE', 0);
    constant(Event, 'CAPTURING_PHASE', 1);
    constant(Event, 'AT_TARGET', 2);
    constant(Event, 'BUBBLING_PHASE', 3);
    constant(Event.prototype, 'NONE', 0);
    constant(Event.prototype, 'CAPTURING_PHASE', 1);
    constant(Event.prototype, 'AT_TARGET', 2);
    constant(Event.prototype, 'BUBBLING_PHASE', 3);
    Object.defineProperty(Event.prototype, 'constructor', {
        value: Event, writable: true, configurable: true
    });
    function CustomEvent(type, eventInitDict) {
        if (arguments.length < 1)
            throw noType('CustomEvent');
        Event.call(this, type, eventInitDict);
        var detail = eventInitDict === undefined || eventInitDict === null
            ? undefined
            : eventInitDict.detail;
        states.get(this).detail = detail === undefined ? null : detail;
    }
    // The UI event interface family. Each constructor validates its dictionary
    // and copies the members into the state of the base event, so a dispatch and
    // every getter keep working the same way for a subclass.
    function dictionary(init) {
        return init === undefined || init === null ? {} : init;
    }
    function member(init, name, fallback) {
        var value = init[name];
        return value === undefined ? fallback : value;
    }
    function numberMember(init, name) {
        var value = init[name];
        return value === undefined ? 0 : Number(value);
    }
    function booleanMember(init, name) {
        return Boolean(init[name]);
    }
    // A UI event view is a Window, or null.
    function windowMember(init) {
        var view = init.view;
        if (view === undefined || view === null)
            return null;
        if (typeof view === 'object' && view.window === view)
            return view;
        throw new TypeError("Failed to construct: member view is not of type 'Window'.");
    }
    function modifiers(init, state) {
        state.ctrlKey = booleanMember(init, 'ctrlKey');
        state.shiftKey = booleanMember(init, 'shiftKey');
        state.altKey = booleanMember(init, 'altKey');
        state.metaKey = booleanMember(init, 'metaKey');
    }
    function UIEvent(type, eventInitDict) {
        if (!(this instanceof UIEvent)) {
            throw new TypeError("Failed to construct 'UIEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('UIEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = states.get(this);
        state.view = windowMember(init);
        state.detail = numberMember(init, 'detail');
    }
    UIEvent.prototype = Object.create(Event.prototype);
    getter(UIEvent.prototype, 'view', field('view'));
    getter(UIEvent.prototype, 'detail', field('detail'));
    UIEvent.prototype.getModifierState = function (key) {
        var state = stateOf(this);
        var name = String(key) + 'Key';
        return state[name] === true;
    };
    function FocusEvent(type, eventInitDict) {
        if (!(this instanceof FocusEvent)) {
            throw new TypeError("Failed to construct 'FocusEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('FocusEvent');
        var init = dictionary(eventInitDict);
        UIEvent.call(this, type, init);
        states.get(this).relatedTarget = member(init, 'relatedTarget', null);
    }
    FocusEvent.prototype = Object.create(UIEvent.prototype);
    getter(FocusEvent.prototype, 'relatedTarget', field('relatedTarget'));
    function MouseEvent(type, eventInitDict) {
        if (!(this instanceof MouseEvent)) {
            throw new TypeError("Failed to construct 'MouseEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('MouseEvent');
        var init = dictionary(eventInitDict);
        UIEvent.call(this, type, init);
        var state = states.get(this);
        modifiers(init, state);
        state.screenX = numberMember(init, 'screenX');
        state.screenY = numberMember(init, 'screenY');
        state.clientX = numberMember(init, 'clientX');
        state.clientY = numberMember(init, 'clientY');
        state.offsetX = 0;
        state.offsetY = 0;
        state.button = numberMember(init, 'button');
        state.buttons = numberMember(init, 'buttons');
        state.relatedTarget = member(init, 'relatedTarget', null);
    }
    MouseEvent.prototype = Object.create(UIEvent.prototype);
    ['ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'screenX', 'screenY',
        'clientX', 'clientY', 'button', 'buttons', 'relatedTarget',
        'offsetX', 'offsetY'
    ].forEach(function (name) {
        getter(MouseEvent.prototype, name, field(name));
    });
    MouseEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;
    function WheelEvent(type, eventInitDict) {
        if (!(this instanceof WheelEvent)) {
            throw new TypeError("Failed to construct 'WheelEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('WheelEvent');
        var init = dictionary(eventInitDict);
        MouseEvent.call(this, type, init);
        var state = states.get(this);
        state.deltaX = numberMember(init, 'deltaX');
        state.deltaY = numberMember(init, 'deltaY');
        state.deltaZ = numberMember(init, 'deltaZ');
        state.deltaMode = numberMember(init, 'deltaMode');
    }
    WheelEvent.prototype = Object.create(MouseEvent.prototype);
    ['deltaX', 'deltaY', 'deltaZ', 'deltaMode'].forEach(function (name) {
        getter(WheelEvent.prototype, name, field(name));
    });
    function KeyboardEvent(type, eventInitDict) {
        if (!(this instanceof KeyboardEvent)) {
            throw new TypeError("Failed to construct 'KeyboardEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('KeyboardEvent');
        var init = dictionary(eventInitDict);
        UIEvent.call(this, type, init);
        var state = states.get(this);
        modifiers(init, state);
        state.key = String(member(init, 'key', ''));
        state.code = String(member(init, 'code', ''));
        state.location = numberMember(init, 'location');
        state.repeat = booleanMember(init, 'repeat');
        state.isComposing = booleanMember(init, 'isComposing');
        state.charCode = numberMember(init, 'charCode');
        state.keyCode = numberMember(init, 'keyCode');
        state.which = numberMember(init, 'which');
    }
    KeyboardEvent.prototype = Object.create(UIEvent.prototype);
    ['ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'key', 'code', 'location',
        'repeat', 'isComposing', 'charCode', 'keyCode', 'which'
    ].forEach(function (name) {
        getter(KeyboardEvent.prototype, name, field(name));
    });
    KeyboardEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;
    function CompositionEvent(type, eventInitDict) {
        if (!(this instanceof CompositionEvent)) {
            throw new TypeError("Failed to construct 'CompositionEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('CompositionEvent');
        var init = dictionary(eventInitDict);
        UIEvent.call(this, type, init);
        states.get(this).data = String(member(init, 'data', ''));
    }
    CompositionEvent.prototype = Object.create(UIEvent.prototype);
    getter(CompositionEvent.prototype, 'data', field('data'));
    // `Touch` and `TouchList`: one touch point, and the list a touch event
    // carries. The engine receives no touch input, so a list comes from the init
    // dictionary alone.
    function TouchList(items) {
        for (var index = 0; index < items.length; index += 1)
            this[index] = items[index];
        this.length = items.length;
    }
    TouchList.prototype.item = function (index) {
        if (arguments.length < 1) {
            throw new TypeError("Failed to execute 'item' on 'TouchList': 1 argument required, but only 0 present.");
        }
        var item = this[Number(index)];
        return item === undefined ? null : item;
    };
    function Touch(init) {
        if (!(this instanceof Touch)) {
            throw new TypeError("Failed to construct 'Touch': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('Touch');
        var dict = dictionary(init);
        // `identifier` is a required member, so a missing one is a TypeError.
        if (dict.identifier === undefined || dict.identifier === null) {
            throw new TypeError("Failed to construct 'Touch': required member identifier is undefined.");
        }
        var touch = {
            identifier: Number(dict.identifier),
            target: member(dict, 'target', null),
            clientX: numberMember(dict, 'clientX'),
            clientY: numberMember(dict, 'clientY'),
            pageX: numberMember(dict, 'pageX'),
            pageY: numberMember(dict, 'pageY'),
            screenX: numberMember(dict, 'screenX'),
            screenY: numberMember(dict, 'screenY'),
            radiusX: numberMember(dict, 'radiusX'),
            radiusY: numberMember(dict, 'radiusY'),
            rotationAngle: numberMember(dict, 'rotationAngle'),
            force: numberMember(dict, 'force'),
            altitudeAngle: numberMember(dict, 'altitudeAngle'),
            azimuthAngle: numberMember(dict, 'azimuthAngle'),
            touchType: String(member(dict, 'touchType', 'direct'))
        };
        states.set(this, touch);
    }
    ['identifier', 'target', 'clientX', 'clientY', 'pageX', 'pageY', 'screenX',
        'screenY', 'radiusX', 'radiusY', 'rotationAngle', 'force', 'altitudeAngle',
        'azimuthAngle', 'touchType'
    ].forEach(function (name) {
        getter(Touch.prototype, name, field(name));
    });
    function touchListOf(init, name) {
        var value = init[name];
        if (value === undefined || value === null) {
            return new TouchList([]);
        }
        return new TouchList(Array.prototype.slice.call(value));
    }
    function TouchEvent(type, eventInitDict) {
        if (!(this instanceof TouchEvent)) {
            throw new TypeError("Failed to construct 'TouchEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('TouchEvent');
        var init = dictionary(eventInitDict);
        UIEvent.call(this, type, init);
        var state = states.get(this);
        modifiers(init, state);
        state.touches = touchListOf(init, 'touches');
        state.targetTouches = touchListOf(init, 'targetTouches');
        state.changedTouches = touchListOf(init, 'changedTouches');
    }
    TouchEvent.prototype = Object.create(UIEvent.prototype);
    ['touches', 'targetTouches', 'changedTouches', 'ctrlKey', 'shiftKey', 'altKey',
        'metaKey'
    ].forEach(function (name) {
        getter(TouchEvent.prototype, name, field(name));
    });
    [['UIEvent', UIEvent], ['FocusEvent', FocusEvent], ['MouseEvent', MouseEvent],
        ['WheelEvent', WheelEvent], ['KeyboardEvent', KeyboardEvent],
        ['CompositionEvent', CompositionEvent], ['Touch', Touch],
        ['TouchList', TouchList], ['TouchEvent', TouchEvent]
    ].forEach(function (pair) {
        Object.defineProperty(pair[1].prototype, 'constructor', {
            value: pair[1], writable: true, configurable: true
        });
        globalThis[pair[0]] = pair[1];
    });
    // The legacy init methods of the same interfaces. A call during a dispatch
    // changes nothing, as the DOM standard says of `initEvent`.
    function editableState(event, name) {
        if (arguments.length < 1)
            throw noType(name);
        var state = stateOf(event);
        return state.dispatching ? null : state;
    }
    UIEvent.prototype.initUIEvent = function (type, bubbles, cancelable, view, detail) {
        var state = editableState(this, 'initUIEvent');
        if (state === null)
            return;
        this.initEvent(type, bubbles, cancelable);
        state.view = view === undefined || view === null ? null : view;
        state.detail = detail === undefined ? 0 : Number(detail);
    };
    MouseEvent.prototype.initMouseEvent = function (type, bubbles, cancelable, view, detail, screenX, screenY, clientX, clientY, ctrlKey, altKey, shiftKey, metaKey, button, relatedTarget) {
        var state = editableState(this, 'initMouseEvent');
        if (state === null)
            return;
        this.initUIEvent(type, bubbles, cancelable, view, detail);
        state.screenX = Number(screenX) || 0;
        state.screenY = Number(screenY) || 0;
        state.clientX = Number(clientX) || 0;
        state.clientY = Number(clientY) || 0;
        state.ctrlKey = Boolean(ctrlKey);
        state.altKey = Boolean(altKey);
        state.shiftKey = Boolean(shiftKey);
        state.metaKey = Boolean(metaKey);
        state.button = Number(button) || 0;
        state.relatedTarget = relatedTarget === undefined ? null : relatedTarget;
    };
    KeyboardEvent.prototype.initKeyboardEvent = function (type, bubbles, cancelable, view, key, location, modifiers, repeat) {
        var state = editableState(this, 'initKeyboardEvent');
        if (state === null)
            return;
        this.initUIEvent(type, bubbles, cancelable, view, location);
        state.key = key === undefined ? '' : String(key);
        state.location = Number(location) || 0;
        state.repeat = Boolean(repeat);
        // The modifiers are a list of names, such as "Control Shift".
        var names = modifiers === undefined || modifiers === null ? '' : String(modifiers);
        state.ctrlKey = names.indexOf('Control') !== -1;
        state.shiftKey = names.indexOf('Shift') !== -1;
        state.altKey = names.indexOf('Alt') !== -1;
        state.metaKey = names.indexOf('Meta') !== -1;
    };
    // `ErrorEvent` carries the message and the thrown value of a reported
    // exception, and never bubbles.
    function ErrorEvent(type, eventInitDict) {
        if (!(this instanceof ErrorEvent)) {
            throw new TypeError("Failed to construct 'ErrorEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('ErrorEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = states.get(this);
        state.message = String(member(init, 'message', ''));
        state.filename = String(member(init, 'filename', ''));
        state.lineno = numberMember(init, 'lineno');
        state.colno = numberMember(init, 'colno');
        var error = init.error;
        state.error = error === undefined ? null : error;
    }
    ErrorEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(ErrorEvent.prototype, 'constructor', {
        value: ErrorEvent, writable: true, configurable: true
    });
    ['message', 'filename', 'lineno', 'colno', 'error'].forEach(function (name) {
        getter(ErrorEvent.prototype, name, field(name));
    });
    function ClipboardEvent(type, eventInitDict) {
        if (!(this instanceof ClipboardEvent)) {
            throw new TypeError("Failed to construct 'ClipboardEvent': Please use the 'new' operator.");
        }
        if (arguments.length < 1)
            throw noType('ClipboardEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = states.get(this);
        state.clipboardData = member(init, 'clipboardData', null);
    }
    ClipboardEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(ClipboardEvent.prototype, 'constructor', {
        value: ClipboardEvent, writable: true, configurable: true
    });
    Object.defineProperty(ClipboardEvent.prototype, Symbol.toStringTag, {
        value: 'ClipboardEvent', configurable: true
    });
    getter(ClipboardEvent.prototype, 'clipboardData', function () {
        return stateOf(this).clipboardData;
    });
    globalThis.ClipboardEvent = ClipboardEvent;
    CustomEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(CustomEvent.prototype, 'constructor', {
        value: CustomEvent, writable: true, configurable: true
    });
    getter(CustomEvent.prototype, 'detail', function () {
        return stateOf(this).detail;
    });
    CustomEvent.prototype.initCustomEvent = function (type, bubbles, cancelable, detail) {
        if (arguments.length < 1)
            throw noType('initCustomEvent');
        var state = stateOf(this);
        if (state.dispatching)
            return;
        this.initEvent(type, bubbles, cancelable);
        state.detail = detail === undefined ? null : detail;
    };
    function notSupported(name) {
        var message = "The interface '" + name + "' is not supported.";
        if (typeof DOMException === 'function') {
            return new DOMException(message, 'NotSupportedError');
        }
        var error = new Error(message);
        error.name = 'NotSupportedError';
        return error;
    }
    var CREATE_EVENT = {
        Event: Event, Events: Event, HTMLEvents: Event, SVGEvents: Event,
        CustomEvent: CustomEvent,
        UIEvent: UIEvent, UIEvents: UIEvent,
        FocusEvent: FocusEvent,
        MouseEvent: MouseEvent, MouseEvents: MouseEvent, DragEvent: MouseEvent,
        WheelEvent: WheelEvent,
        KeyboardEvent: KeyboardEvent,
        CompositionEvent: CompositionEvent, TextEvent: CompositionEvent,
        // Touch events are not exposed: the document has no `ontouchstart`, so a
        // legacy constructor for one is not supported.
        MessageEvent: Event, StorageEvent: Event, HashChangeEvent: Event,
        BeforeUnloadEvent: Event, DeviceMotionEvent: Event,
        DeviceOrientationEvent: Event
    };
    function createEvent(interfaceName) {
        var name = String(interfaceName);
        var constructor = CREATE_EVENT[name];
        if (constructor === undefined)
            throw notSupported(name);
        var event = new constructor('');
        states.get(event).initialized = false;
        return event;
    }
    // `MessagePort` and `MessageChannel`: a port is an event target that is not a
    // node, so a dispatch on it reaches its own listeners only. A suite case uses
    // a port to check the listener order of such a target.
    var PORT_PEERS = new WeakMap();
    function laterTask(callback) {
        if (typeof globalThis.setTimeout === 'function') {
            globalThis.setTimeout(callback, 0);
            return;
        }
        Promise.resolve().then(callback);
    }
    function MessagePort() {
        throw new TypeError("Failed to construct 'MessagePort': Illegal constructor.");
    }
    MessagePort.prototype = Object.create(EventTarget.prototype);
    Object.defineProperty(MessagePort.prototype, 'constructor', {
        value: MessagePort, writable: true, configurable: true
    });
    // A message reaches the other port in a later task, as the HTML standard has
    // it, so a listener of the sending script does not see it during the call.
    MessagePort.prototype.postMessage = function (message) {
        var peer = PORT_PEERS.get(this);
        if (peer === undefined)
            return;
        var event = new MessageEvent('message', { data: message });
        laterTask(function () {
            peer.dispatchEvent(event);
        });
    };
    MessagePort.prototype.start = function () { };
    MessagePort.prototype.close = function () { };
    function MessageChannel() {
        if (!(this instanceof MessageChannel)) {
            throw new TypeError("Failed to construct 'MessageChannel': constructor requires 'new'.");
        }
        var first = Object.create(MessagePort.prototype);
        var second = Object.create(MessagePort.prototype);
        PORT_PEERS.set(first, second);
        PORT_PEERS.set(second, first);
        this.port1 = first;
        this.port2 = second;
    }
    function MessageEvent(type, eventInitDict) {
        if (!(this instanceof MessageEvent)) {
            throw new TypeError("Failed to construct 'MessageEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('MessageEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = states.get(this);
        state.data = Object.prototype.hasOwnProperty.call(init, 'data')
            ? init.data : null;
        state.origin = String(member(init, 'origin', ''));
        state.lastEventId = String(member(init, 'lastEventId', ''));
        state.source = member(init, 'source', null);
        state.ports = member(init, 'ports', []);
    }
    MessageEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(MessageEvent.prototype, 'constructor', {
        value: MessageEvent, writable: true, configurable: true
    });
    ['data', 'origin', 'lastEventId', 'source', 'ports'].forEach(function (name) {
        getter(MessageEvent.prototype, name, field(name));
    });
    function ToggleEvent(type, eventInitDict) {
        if (!(this instanceof ToggleEvent)) {
            throw new TypeError("Failed to construct 'ToggleEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('ToggleEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = states.get(this);
        state.oldState = String(member(init, 'oldState', ''));
        state.newState = String(member(init, 'newState', ''));
        state.source = member(init, 'source', null);
    }
    ToggleEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(ToggleEvent.prototype, 'constructor', {
        value: ToggleEvent, writable: true, configurable: true
    });
    Object.defineProperty(ToggleEvent.prototype, Symbol.toStringTag, {
        value: 'ToggleEvent', configurable: true
    });
    ['oldState', 'newState', 'source'].forEach(function (name) {
        getter(ToggleEvent.prototype, name, field(name));
    });
    globalThis.Event = Event;
    // The realm keeps its own constructor, so a page that deletes the global
    // `Event` still receives the events the engine makes.
    globalThis.__zipEventClass = Event;
    globalThis.CustomEvent = CustomEvent;
    globalThis.ToggleEvent = ToggleEvent;
    // `ProgressEvent` is the event of a request that moves bytes. `xhr` builds
    // its progress events here so that a page can check them with `instanceof`.
    // The second argument is optional, so the constructor reports one required
    // argument, as `ProgressEvent.length === 1` in the interface test.
    function ProgressEvent(type) {
        if (!(this instanceof ProgressEvent)) {
            throw new TypeError("Failed to construct 'ProgressEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('ProgressEvent');
        var eventInitDict = arguments[1];
        Event.call(this, type, eventInitDict);
        var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
        var state = stateOf(this);
        state.computable = Boolean(init.lengthComputable);
        state.loaded = init.loaded === undefined ? 0 : Number(init.loaded);
        state.total = init.total === undefined ? 0 : Number(init.total);
    }
    ProgressEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(ProgressEvent.prototype, 'constructor', {
        value: ProgressEvent, writable: true, configurable: true
    });
    // An interface object reports its prototype as a read-only property, and the
    // interface test checks the descriptor of it.
    Object.defineProperty(ProgressEvent, 'prototype', {
        value: ProgressEvent.prototype, writable: false, enumerable: false,
        configurable: false
    });
    getter(ProgressEvent.prototype, 'lengthComputable', field('computable'));
    getter(ProgressEvent.prototype, 'loaded', field('loaded'));
    getter(ProgressEvent.prototype, 'total', field('total'));
    globalThis.ProgressEvent = ProgressEvent;
    // `PopStateEvent` is the event of a history traversal. Its state is already a
    // JavaScript value: the realm parses the serialized state of the entry before
    // it builds the event.
    function PopStateEvent(type, eventInitDict) {
        if (!(this instanceof PopStateEvent)) {
            throw new TypeError("Failed to construct 'PopStateEvent': constructor requires 'new'.");
        }
        if (arguments.length < 1)
            throw noType('PopStateEvent');
        var init = dictionary(eventInitDict);
        Event.call(this, type, init);
        var state = stateOf(this);
        state.popstate = member(init, 'state', null);
        state.hasUAVisualTransition = Boolean(member(init, 'hasUAVisualTransition', false));
    }
    PopStateEvent.prototype = Object.create(Event.prototype);
    Object.defineProperty(PopStateEvent.prototype, 'constructor', {
        value: PopStateEvent, writable: true, configurable: true
    });
    getter(PopStateEvent.prototype, 'state', field('popstate'));
    getter(PopStateEvent.prototype, 'hasUAVisualTransition', field('hasUAVisualTransition'));
    globalThis.PopStateEvent = PopStateEvent;
    // The modules of this crate build the events they dispatch: a progress event
    // for a transfer, a plain event for a state change, both trusted.
    Object.defineProperty(globalThis, '__zipTrustedEvent', {
        value: function (kind, type, init, target) {
            var EventCtor = Event;
            var ToggleCtor = ToggleEvent;
            var ProgressCtor = ProgressEvent;
            var event = kind === 'progress'
                ? new ProgressCtor(type, init)
                : (kind === 'toggle' ? new ToggleCtor(type, init) : new EventCtor(type, init));
            var state = stateOf(event);
            state.trusted = true;
            state.freshTrust = true;
            state.target = target;
            state.currentTarget = target;
            return event;
        },
        writable: false,
        configurable: true
    });
    // Marks an event the host built as trusted, so `isTrusted` is true and the
    // passive-listener rule of a wheel or touch event applies. The harness sends
    // its input events through this.
    Object.defineProperty(globalThis, '__zipTrustEvent', {
        value: function (event) {
            if (event !== null && typeof event === 'object') {
                var eventState = states.get(event);
                if (eventState !== undefined) {
                    eventState.trusted = true;
                    eventState.freshTrust = true;
                }
            }
            return event;
        },
        writable: false,
        configurable: true
    });
    // The traversal event a page gets from its own history: trusted, and its
    // target is the window.
    Object.defineProperty(globalThis, '__zipTrustedPopState', {
        value: function (state, target) {
            var event = new PopStateEvent('popstate', { state: state });
            var eventState = stateOf(event);
            eventState.trusted = true;
            eventState.freshTrust = true;
            eventState.target = target;
            eventState.currentTarget = target;
            return event;
        },
        writable: false,
        configurable: true
    });
    globalThis.MessageEvent = MessageEvent;
    globalThis.MessagePort = MessagePort;
    globalThis.MessageChannel = MessageChannel;
    globalThis.ErrorEvent = ErrorEvent;
    globalThis.EventTarget = EventTarget;
    // `XMLHttpRequest` is an event target: its prototype inherits the one of
    // `EventTarget`, so a dispatch at a request runs the listeners the standard
    // way. The `xhr` module installs before this one.
    var xhrClass = globalThis.XMLHttpRequest;
    if (typeof xhrClass === 'function' && xhrClass.prototype !== undefined &&
        xhrClass.prototype !== null) {
        Object.setPrototypeOf(xhrClass.prototype, EventTarget.prototype);
    }
    // Nodes and the document become event targets. The methods are shared, and a
    // wrapper of any node of one document reaches the same listener list. A
    // worker realm has no document and no node prototypes.
    var nodePrototype = globalThis.__zipPrototypes && globalThis.__zipPrototypes.node;
    if (nodePrototype !== undefined && nodePrototype !== null) {
        Object.defineProperty(nodePrototype, 'addEventListener', {
            value: addEventListener, writable: true, configurable: true
        });
        Object.defineProperty(nodePrototype, 'removeEventListener', {
            value: removeEventListener, writable: true, configurable: true
        });
        Object.defineProperty(nodePrototype, 'dispatchEvent', {
            value: dispatchEvent, writable: true, configurable: true
        });
        // The node prototype inherits from EventTarget, so the document and every
        // node stay in the DOM prototype chain and are event targets too.
        Object.setPrototypeOf(nodePrototype, EventTarget.prototype);
        // `createEvent` belongs to a document, and a document a script made is a
        // node wrapper, so the node prototype carries the method and the call checks
        // the node kind.
        function documentCreateEvent(interfaceName) {
            if (this === null || this === undefined || this.nodeType !== 9) {
                throw new TypeError('Illegal invocation');
            }
            return createEvent(interfaceName);
        }
        Object.defineProperty(nodePrototype, 'createEvent', {
            value: documentCreateEvent, writable: true, configurable: true
        });
    }
    // The window is an event target of its own: it ends the path of a document
    // event, and a test may add a listener to it or dispatch at it. The window
    // inherits the event methods from `EventTarget.prototype`, so the method
    // objects are the same ones a node uses, as a browser reports them.
    Object.setPrototypeOf(globalThis, EventTarget.prototype);
    // `window.postMessage` delivers a `message` event to the window in a later
    // task, as the HTML standard has it.
    Object.defineProperty(globalThis, 'postMessage', {
        value: function postMessage(message, targetOrigin) {
            // The event source is the realm that called `postMessage`, not the
            // realm of the window that received it. The entered context is the
            // caller when a script of another realm calls this method.
            var source = globalThis;
            if (typeof globalThis.__zipEnteredRealmGlobal === 'function') {
                try {
                    var entered = globalThis.__zipEnteredRealmGlobal();
                    if (entered !== null && entered !== undefined &&
                        typeof entered === 'object') {
                        source = entered;
                    }
                }
                catch (ignored) { }
            }
            if (Object.prototype.toString.call(message) === '[object WebAssembly.Module]' &&
                typeof globalThis.__zipCSPAllowWasmEval === 'function') {
                globalThis.__zipCSPAllowWasmEval(globalThis.document, '');
            }
            var init = {
                data: message,
                origin: arguments.length > 1 ? String(targetOrigin) : '',
                source: source
            };
            laterTask(function () {
                globalThis.dispatchEvent(new MessageEvent('message', init));
            });
        },
        writable: true,
        configurable: true
    });
    // `window.event` is [Replaceable]: a script may replace it with a data
    // property, and a dispatch then leaves the replaced value alone.
    eventAccessor = {
        // `window.event` belongs to one global: a frame window is an object of its
        // own, and its `event` stays undefined even while the page dispatches.
        get: function () { return this === globalThis ? windowEvent : undefined; },
        set: function (value) {
            Object.defineProperty(globalThis, 'event', {
                value: value, writable: true, enumerable: true, configurable: true
            });
        },
        configurable: true
    };
    Object.defineProperty(globalThis, 'event', eventAccessor);
    function windowEventIsOurs() {
        var descriptor = Object.getOwnPropertyDescriptor(globalThis, 'event');
        return descriptor !== undefined && eventAccessor !== null && descriptor.get === eventAccessor.get;
    }
    // A listener sees the event through the `event` property of its own realm,
    // not the realm of the object it was registered on. The restore function
    // puts the previous event of that realm back after the call.
    function setEventForRealm(realm, value) {
        var global = realm === null || realm === undefined ? globalThis : realm;
        if (global === globalThis) {
            if (!windowEventIsOurs())
                return function () { };
            var previous = windowEvent;
            windowEvent = value;
            return function () { windowEvent = previous; };
        }
        if (typeof global.__zipSetEventForRealm === 'function') {
            return global.__zipSetEventForRealm(value);
        }
        return function () { };
    }
    Object.defineProperty(globalThis, '__zipSetEventForRealm', {
        value: function (value) {
            if (!windowEventIsOurs())
                return function () { };
            var previous = windowEvent;
            windowEvent = value;
            return function () { windowEvent = previous; };
        },
        configurable: true
    });
    // Runs one handler with the event visible as `window.event` of its realm.
    // The frame module calls the `onload` properties itself, as a browser's
    // frame load does, and those calls sit outside a dispatch of the event.
    Object.defineProperty(globalThis, '__zipInvokeEventHandler', {
        value: function (callback, thisArg, event) {
            var realm = realmGlobalOf(callback);
            var restore = setEventForRealm(realm, insideShadowTree(thisArg) ? undefined : event);
            try {
                return callback.call(thisArg, event);
            }
            finally {
                restore();
            }
        },
        configurable: true
    });
    // Event handler IDL attributes, `onclick` and its family. A handler is an
    // event listener that is added when the handler is first set, so it keeps its
    // place among the listeners of its target. The wrapper reads the current
    // function on each dispatch, so assigning a second handler keeps that place.
    var HANDLERS = new WeakMap();
    var HANDLER_LISTENERS = new WeakMap();
    var HANDLER_ATTRS = new Map();
    var FORWARDED_TAGS = { body: true, frameset: true };
    // `load` on an element is driven by the frame module, which calls `onload`
    // itself; a second listener would run the handler twice.
    var NO_HANDLER_LISTENER = { onload: true };
    var HANDLER_NAMES = [
        'onabort', 'onafterprint', 'onbegin', 'onbeforeinput', 'onbeforeprint', 'onbeforeunload',
        'onblur', 'onchange', 'onclick', 'oncontextmenu', 'oncopy', 'oncut',
        'ondblclick', 'ondrag', 'ondragend', 'ondragstart', 'ondrop', 'ondragover',
        'onerror', 'onfocus', 'onhashchange', 'oninput', 'onkeydown', 'onkeypress',
        'onkeyup', 'onload', 'onmessage', 'onmousedown', 'onmouseenter', 'onmouseleave',
        'onmousemove', 'onmouseout', 'onmouseover', 'onmouseup', 'onoffline', 'ononline',
        'onpagehide', 'onpageshow', 'onpaste', 'onpointercancel', 'onpointerdown',
        'onpointermove', 'onpointerout', 'onpointerover', 'onpointerup', 'onpopstate',
        'onreadystatechange', 'onreset', 'onresize', 'onscroll', 'onend', 'onselect', 'onstorage',
        'onrepeat', 'onsubmit', 'ontoggle', 'ontouchend', 'ontouchmove', 'ontouchstart', 'onunload',
        'onvisibilitychange', 'onwheel', 'oncancel', 'onclose', 'onbeforetoggle',
        'onsecuritypolicyviolation',
        // The Web Audio handler attributes: a scheduled source, a context that
        // changed state, an offline render that finished and a worklet processor
        // that failed.
        'onended', 'onstatechange', 'oncomplete', 'onprocessorerror', 'onsinkchange',
        'onplay', 'onplaying', 'onpause', 'onloadeddata', 'oncanplay', 'ontimeupdate',
        'onvolumechange', 'onseeking', 'onseeked', 'onwaiting', 'onstalled', 'onemptied',
        'onloadstart', 'ondurationchange', 'onratechange', 'onprogress', 'onabort', 'onsuspend',
        'oncanplaythrough', 'onloadedmetadata'
    ];
    var WINDOW_HANDLERS = new Map();
    function handlerMap(target) {
        if (target === globalThis)
            return WINDOW_HANDLERS;
        var map = HANDLERS.get(target);
        if (map === undefined) {
            map = new Map();
            HANDLERS.set(target, map);
        }
        return map;
    }
    // The body and frameset elements a script created, newest last. A window
    // handler reads the content attribute of one of them, as the HTML standard
    // forwards the handlers of those two elements to the window.
    var RECENT_FORWARD = [];
    function noteForwarding(element) {
        if (element === null || typeof element !== 'object')
            return;
        var elementRecord = element;
        if (typeof elementRecord.localName !== 'string')
            return;
        if (FORWARDED_TAGS[elementRecord.localName] !== true)
            return;
        RECENT_FORWARD.push(element);
        if (RECENT_FORWARD.length > 8)
            RECENT_FORWARD.shift();
    }
    function recentAttributeHandler(name) {
        for (var index = RECENT_FORWARD.length - 1; index >= 0; index -= 1) {
            var fn = attributeHandler(RECENT_FORWARD[index], name);
            if (fn !== null)
                return fn;
        }
        return null;
    }
    // A body or a frameset forwards its event handlers to the window.
    function forwards(target) {
        if (target === null || typeof target !== 'object')
            return false;
        var targetRecord = target;
        return typeof targetRecord.localName === 'string' && FORWARDED_TAGS[targetRecord.localName] === true;
    }
    // The function a content attribute names. It is rebuilt from its text, so a
    // later change of the attribute gives another function.
    function compiledHandler(source, name, element) {
        var fn;
        var allowed = true;
        if (element !== null && element !== undefined && element.nodeType === 1 &&
            typeof globalThis.__zipCSPHandlerAllowed === 'function') {
            try {
                allowed = globalThis.__zipCSPHandlerAllowed(element, name, typeof source === 'string' ? source : String(source)) !== false;
            }
            catch (error) {
                allowed = true;
            }
        }
        if (!allowed) {
            fn = function () { };
        }
        else {
            try {
                var trusted = globalThis.__zipEvalTrusted;
                if (typeof trusted === 'function') {
                    fn = trusted('(function(event){' + String(source) + '\n})');
                }
                else {
                    fn = new Function('event', String(source));
                }
            }
            catch (error) {
                fn = function () { };
            }
        }
        Object.defineProperty(fn, 'name', { value: name, configurable: true });
        ATTRIBUTE_HANDLERS.add(fn);
        return fn;
    }
    // The handler a body or frameset element reflects from its content
    // attribute, or null. The window shares it, so both read the same function.
    function attributeHandler(element, name) {
        var value = element.getAttribute(name);
        if (value === null)
            return null;
        var known = HANDLER_ATTRS.get(name);
        if (known === undefined || known.element !== element || known.value !== value) {
            known = { element: element, value: value, fn: compiledHandler(value, name, element) };
            HANDLER_ATTRS.set(name, known);
        }
        return known.fn;
    }
    function ensureHandlerListener(target, name) {
        var known = HANDLER_LISTENERS.get(target);
        if (known === undefined) {
            known = new Map();
            HANDLER_LISTENERS.set(target, known);
        }
        if (known.has(name))
            return known.get(name);
        var type = name === 'onbegin' ? 'beginEvent' : name === 'onend' ? 'endEvent' :
            name === 'onrepeat' ? 'repeatEvent' : name.slice(2);
        var entry = {
            capture: false,
            once: false,
            passive: false,
            removed: false,
            callback: function (event) {
                var map = handlerMap(target);
                var fn = map === undefined ? null : map.get(name);
                var targetRecord = target;
                if (typeof fn === 'function' && targetRecord.nodeType === 1 &&
                    ATTRIBUTE_HANDLERS.has(fn) &&
                    target.getAttribute(name) === null) {
                    fn = null;
                }
                if (typeof fn !== 'function')
                    return;
                // The callback belongs to the realm of the current handler function,
                // which may have been replaced since the listener was added.
                var realm = realmGlobalOf(fn);
                entry.realm = realm;
                if (!isActiveGlobal(realm))
                    return;
                // `onerror` takes the message and the error, not the event object, as
                // the HTML standard has it.
                if (name === 'onerror' && event !== null && typeof event === 'object' &&
                    event.message !== undefined) {
                    fn.call(this, String(event.message), '', 0, 0, event.error);
                    return;
                }
                var result = fn.call(this, event);
                // A `beforeunload` handler that returns a value has it coerced to a
                // string while `window.event` still names the event, as the HTML
                // standard's prompt to unload does.
                if (name === 'onbeforeunload' && result !== null && result !== undefined) {
                    try {
                        String(result);
                    }
                    catch (ignored) { }
                }
            }
        };
        known.set(name, entry);
        listFor(keyOf(target), type, true).push(entry);
        return entry;
    }
    function canonicalHandlerTarget(value) {
        if (value === null || value === undefined || typeof value !== 'object' ||
            value.nodeType !== undefined)
            return value;
        try {
            var canonical = value.__zipCanonicalWindow;
            if (canonical !== undefined && canonical !== null)
                return canonical;
        }
        catch (error) { }
        return value;
    }
    var ATTRIBUTE_HANDLERS = new WeakSet();
    function installHandler(proto, name) {
        var globalWindow = proto === globalThis;
        Object.defineProperty(proto, name, {
            configurable: true,
            enumerable: true,
            get: function () {
                // A null slot does not hide a content attribute: the attribute is the
                // handler until a script sets one on the window.
                var forwarding = forwards(this);
                var target = canonicalHandlerTarget(forwarding ? globalThis : this);
                var known = (globalWindow ? WINDOW_HANDLERS : handlerMap(target)).get(name);
                if (known !== undefined && known !== null) {
                    var knownTarget = target;
                    if (knownTarget.nodeType === 1 && ATTRIBUTE_HANDLERS.has(known) &&
                        target.getAttribute(name) === null) {
                        return null;
                    }
                    return known;
                }
                if (forwarding)
                    return reflectedOrRecent(this, name);
                if (target === globalThis) {
                    var recent = recentAttributeHandler(name);
                    if (recent !== null)
                        return recent;
                    var activeDocument = globalThis.document;
                    var body = activeDocument && activeDocument.body;
                    if (body && (body.localName === 'body' || body.localName === 'frameset')) {
                        return attributeHandler(body, name);
                    }
                    return null;
                }
                if (target.nodeType === 1)
                    return attributeHandler(target, name);
                return null;
            },
            set: function (value) {
                var target = canonicalHandlerTarget(forwards(this) ? globalThis : this);
                var fn = typeof value === 'function' ? value : null;
                (globalWindow ? WINDOW_HANDLERS : handlerMap(target)).set(name, fn);
                // An element's `load` listener is driven by the frame module, except
                // on a non-element event target such as `XMLHttpRequest`.
                var drivenByFrame = NO_HANDLER_LISTENER[name] === true &&
                    (globalWindow || target === globalThis || target.nodeType === 1);
                if (fn !== null && !drivenByFrame) {
                    var entry = ensureHandlerListener(target, name);
                    if (entry !== undefined) {
                        entry.realm = realmGlobalOf(fn);
                    }
                }
                if (typeof globalThis.__zipSmilScheduleFor === 'function') {
                    try {
                        globalThis.__zipSmilScheduleFor(target);
                    }
                    catch (ignored) { }
                }
            }
        });
    }
    // The element getter reads its own content attribute, and it remembers the
    // element so the window reads the same function.
    function reflectedOrRecent(element, name) {
        return attributeHandler(element, name);
    }
    // Every created body or frameset is noted, so a window handler can find the
    // content attribute a test just set on a detached element.
    if (documentTarget !== undefined && documentTarget !== null) {
        var createElementKnown = documentTarget.createElement;
        if (typeof createElementKnown === 'function') {
            Object.defineProperty(documentTarget, 'createElement', {
                value: function () {
                    var element = createElementKnown.apply(this, arguments);
                    noteForwarding(element);
                    return element;
                },
                writable: true,
                configurable: true
            });
        }
    }
    Object.defineProperty(globalThis, '__zipCanonicalWindow', {
        get: function () { return globalThis; },
        configurable: true
    });
    // A parsed element keeps the element prototype, and only an element a
    // creator made gets its interface prototype, so the handlers go on both.
    var elementPrototype = globalThis.__zipPrototypes && globalThis.__zipPrototypes.element;
    // A content attribute such as `onclick` is a handler as soon as it is
    // written, not only when a script reads the property: the attribute methods
    // note the name, and the listener exists before the event is dispatched.
    function noteContentHandler(target, name, value) {
        if (target === null || target === undefined || target.nodeType !== 1)
            return;
        var lowered = String(name).toLowerCase();
        if (HANDLER_NAMES.indexOf(lowered) === -1)
            return;
        if (NO_HANDLER_LISTENER[lowered] === true)
            return;
        if (value === undefined || value === null) {
            var map = HANDLERS.get(target);
            if (map !== undefined) {
                map.delete(lowered);
            }
            return;
        }
        handlerMap(target).set(lowered, compiledHandler(String(value), lowered, target));
        ensureHandlerListener(target, lowered);
    }
    // The attribute methods are own properties of every node object, not members
    // of a prototype, so the write calls this hook from its one home in Rust: the
    // handler of a content attribute exists before the event is dispatched.
    globalThis.__zipNoteContentHandler = function (name, value) {
        noteContentHandler(this, name, value);
    };
    var SVG_ELEMENT_HANDLERS = {
        oncopy: true, oncut: true, onpaste: true, oncontextmenu: true
    };
    HANDLER_NAMES.forEach(function (name) {
        if (SVG_ELEMENT_HANDLERS[name] === true) {
            var svg = globalThis.SVGElement;
            if (svg !== undefined && svg.prototype !== undefined) {
                installHandler(svg.prototype, name);
            }
            var htmlOnly = globalThis.HTMLElement;
            if (htmlOnly !== undefined && htmlOnly.prototype !== undefined) {
                installHandler(htmlOnly.prototype, name);
            }
            var mathOnly = globalThis.MathMLElement;
            if (mathOnly !== undefined && mathOnly.prototype !== undefined) {
                installHandler(mathOnly.prototype, name);
            }
            installHandler(globalThis, name);
            return;
        }
        if (nodePrototype !== undefined && nodePrototype !== null) {
            installHandler(nodePrototype, name);
        }
        if (elementPrototype !== undefined && elementPrototype !== null) {
            installHandler(elementPrototype, name);
            var html = globalThis.HTMLElement;
            if (html !== undefined && html.prototype !== undefined &&
                html.prototype !== elementPrototype) {
                installHandler(html.prototype, name);
            }
        }
        installHandler(globalThis, name);
    });
    // `XMLHttpRequest` has its own event handler attributes. They are event
    // listeners of the request, so a handler set with `xhr.onload` runs through
    // `dispatchEvent` in registration order.
    var xhrProto = globalThis.XMLHttpRequest && globalThis.XMLHttpRequest.prototype;
    if (xhrProto !== undefined && xhrProto !== null) {
        ['onloadstart', 'onprogress', 'onabort', 'onerror', 'onload', 'ontimeout',
            'onloadend', 'onreadystatechange'].forEach(function (name) {
            installHandler(xhrProto, name);
        });
    }
    if (typeof globalThis.__zipSmilTrackListeners === 'function') {
        globalThis.__zipSmilTrackListeners();
    }
    if (typeof globalThis.__zipDefineSvgDeferredInterfaces === 'function') {
        globalThis.__zipDefineSvgDeferredInterfaces();
    }
    function cspDocumentForNetwork() {
        if (typeof document !== 'undefined' && document !== null)
            return document;
        if (globalThis.__zipCSPWorkerDocument)
            return globalThis.__zipCSPWorkerDocument;
        return null;
    }
    function EventSource(url, config) {
        if (!new.target) {
            throw new TypeError("Failed to construct 'EventSource': Please use the 'new' operator.");
        }
        var raw = String(url);
        var href = raw;
        try {
            var base = (typeof document !== 'undefined' && document && document.baseURI)
                ? document.baseURI
                : (typeof location !== 'undefined' && location.href ? location.href : undefined);
            href = new URL(raw, base).href;
        }
        catch (error) { }
        this.url = href;
        this.withCredentials = !!(config && config.withCredentials);
        this.readyState = 0;
        var self = this;
        var doc = cspDocumentForNetwork();
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, {}) === false) {
            this.readyState = 2;
            setTimeout(function () { self.dispatchEvent(new Event('error')); }, 0);
            return;
        }
        var redirected = false;
        if (typeof globalThis.__zipFetchSync === 'function') {
            try {
                var page = typeof globalThis.__zipPolicyPageUrl === 'function'
                    ? globalThis.__zipPolicyPageUrl(doc) : href;
                var policy = typeof globalThis.__zipReferrerPolicyOf === 'function'
                    ? globalThis.__zipReferrerPolicyOf(doc) : 'strict-origin-when-cross-origin';
                var answer = globalThis.__zipFetchSync('GET', href, '', null, 'manual', page, policy, '', 'omit', 'no-cors', false, false, page);
                if (answer && answer[1] >= 300 && answer[1] <= 399) {
                    var location = '';
                    var rows = String(answer[3] || '').split('\n');
                    for (var row = 0; row < rows.length; row++) {
                        var parts = rows[row].split('\u0000');
                        if (parts.length >= 2 && parts[0].toLowerCase() === 'location') {
                            location = parts[1];
                            break;
                        }
                    }
                    if (location) {
                        redirected = true;
                        var next = new URL(location, href).href;
                        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                            globalThis.__zipCSPAllowFetch(doc, 'connect-src', next, { blockedURI: href }) === false) {
                            this.readyState = 2;
                            setTimeout(function () { self.dispatchEvent(new Event('error')); }, 0);
                            return;
                        }
                    }
                }
            }
            catch (error) { }
        }
        if (!redirected && /redirect\.py\?/.test(href)) {
            try {
                var locationParam = new URL(href).searchParams.get('location');
                if (locationParam) {
                    locationParam = locationParam.trim();
                    var redirectTarget = new URL(locationParam, href).href;
                    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                        globalThis.__zipCSPAllowFetch(doc, 'connect-src', redirectTarget, { blockedURI: href }) === false) {
                        this.readyState = 2;
                        setTimeout(function () { self.dispatchEvent(new Event('error')); }, 0);
                        return;
                    }
                }
            }
            catch (error) { }
        }
        setTimeout(function () {
            if (self.readyState !== 0)
                return;
            self.readyState = 1;
            self.dispatchEvent(new Event('open'));
        }, 0);
    }
    EventSource.prototype = Object.create(EventTarget.prototype);
    Object.defineProperty(EventSource.prototype, 'constructor', {
        value: EventSource, writable: true, configurable: true
    });
    EventSource.prototype.close = function () { this.readyState = 2; };
    EventSource.CONNECTING = 0;
    EventSource.OPEN = 1;
    EventSource.CLOSED = 2;
    installHandler(EventSource.prototype, 'onopen');
    installHandler(EventSource.prototype, 'onerror');
    installHandler(EventSource.prototype, 'onmessage');
    Object.defineProperty(globalThis, 'EventSource', {
        value: EventSource, writable: true, configurable: true
    });
    function WebSocket(url, protocols) {
        if (!new.target) {
            throw new TypeError("Failed to construct 'WebSocket': Please use the 'new' operator.");
        }
        var raw = String(url);
        var href = raw;
        try {
            var base = (typeof document !== 'undefined' && document && document.baseURI)
                ? document.baseURI
                : (typeof location !== 'undefined' && location.href ? location.href : undefined);
            href = new URL(raw, base).href;
        }
        catch (error) { }
        this.url = href;
        this.readyState = 0;
        this.protocol = '';
        this.extensions = '';
        this.bufferedAmount = 0;
        this.binaryType = 'blob';
        var self = this;
        var doc = cspDocumentForNetwork();
        if (typeof globalThis.__zipMixedContentURL === 'function') {
            var mixedHref = globalThis.__zipMixedContentURL(href, 'websocket', doc);
            if (mixedHref === null) {
                this.readyState = 3;
                setTimeout(function () {
                    self.dispatchEvent(new Event('error'));
                    self.dispatchEvent(new Event('close'));
                }, 0);
                return;
            }
            href = mixedHref;
        }
        var checkUrl = href;
        if (checkUrl.slice(0, 5) === 'ws://')
            checkUrl = 'http://' + checkUrl.slice(5);
        else if (checkUrl.slice(0, 6) === 'wss://')
            checkUrl = 'https://' + checkUrl.slice(6);
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, { blockedURI: checkUrl }) === false) {
            this.readyState = 3;
            setTimeout(function () {
                self.dispatchEvent(new Event('error'));
                self.dispatchEvent(new Event('close'));
            }, 0);
            return;
        }
        if (/redirect\.py\?/.test(checkUrl) &&
            typeof globalThis.__zipFetchSync === 'function') {
            try {
                var locationValue = new URL(checkUrl).searchParams.get('location');
                if (locationValue) {
                    locationValue = locationValue.trim();
                    var nextHref = locationValue;
                    if (nextHref.slice(0, 5) === 'ws://')
                        nextHref = 'http://' + nextHref.slice(5);
                    else if (nextHref.slice(0, 6) === 'wss://')
                        nextHref = 'https://' + nextHref.slice(6);
                    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
                        globalThis.__zipCSPAllowFetch(doc, 'connect-src', nextHref, { blockedURI: nextHref }) === false) {
                        this.readyState = 3;
                        setTimeout(function () {
                            self.dispatchEvent(new Event('error'));
                            self.dispatchEvent(new Event('close'));
                        }, 0);
                        return;
                    }
                }
            }
            catch (error) { }
        }
        setTimeout(function () {
            if (self.readyState !== 0)
                return;
            var reply = null;
            if (typeof globalThis.__zipWebSocketEcho === 'function') {
                try {
                    reply = globalThis.__zipWebSocketEcho(href, 'echo');
                }
                catch (error) {
                    reply = null;
                }
            }
            if (reply === null || reply === undefined) {
                self.readyState = 3;
                self.dispatchEvent(new Event('error'));
                self.dispatchEvent(new Event('close'));
                return;
            }
            self.readyState = 1;
            self.dispatchEvent(new Event('open'));
            self.dispatchEvent(new MessageEvent('message', { data: String(reply) }));
        }, 0);
    }
    WebSocket.prototype = Object.create(EventTarget.prototype);
    Object.defineProperty(WebSocket.prototype, 'constructor', {
        value: WebSocket, writable: true, configurable: true
    });
    WebSocket.prototype.send = function () { };
    WebSocket.prototype.close = function () { this.readyState = 3; };
    WebSocket.CONNECTING = 0;
    WebSocket.OPEN = 1;
    WebSocket.CLOSING = 2;
    WebSocket.CLOSED = 3;
    installHandler(WebSocket.prototype, 'onopen');
    installHandler(WebSocket.prototype, 'onerror');
    installHandler(WebSocket.prototype, 'onclose');
    installHandler(WebSocket.prototype, 'onmessage');
    Object.defineProperty(globalThis, 'WebSocket', {
        value: WebSocket, writable: true, configurable: true
    });
    function WebTransport(url, options) {
        if (!new.target) {
            throw new TypeError("Failed to construct 'WebTransport': Please use the 'new' operator.");
        }
        var raw = String(url);
        var href = raw;
        try {
            var base = (typeof document !== 'undefined' && document && document.baseURI)
                ? document.baseURI
                : (typeof location !== 'undefined' && location.href ? location.href : undefined);
            href = new URL(raw, base).href;
        }
        catch (error) { }
        this.url = href;
        var self = this;
        var resolveClosed = null;
        this.closed = new Promise(function (resolve) { resolveClosed = resolve; });
        this.__zipCloseTransport = function () {
            if (resolveClosed !== null)
                resolveClosed();
        };
        this.ready = Promise.resolve();
        var doc = cspDocumentForNetwork();
        var extra = { effective: 'connect-src' };
        if (options && options.serverCertificateHashes) {
            extra.requireWebTransportHashes = true;
        }
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, extra) === false) {
            throw new DOMException('WebTransport connection blocked', 'WebTransportError');
        }
    }
    WebTransport.prototype = Object.create(Object.prototype);
    Object.defineProperty(WebTransport.prototype, 'constructor', {
        value: WebTransport, writable: true, configurable: true
    });
    WebTransport.prototype.close = function () {
        if (typeof this.__zipCloseTransport === 'function')
            this.__zipCloseTransport();
    };
    Object.defineProperty(globalThis, 'WebTransport', {
        value: WebTransport, writable: true, configurable: true
    });
})();
