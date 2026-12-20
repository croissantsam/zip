(function () {
  'use strict';

  if ((globalThis as unknown as { __zipEventsInstalled?: boolean }).__zipEventsInstalled) return;
  (globalThis as unknown as { __zipEventsInstalled: boolean }).__zipEventsInstalled = true;

  var documentTarget = globalThis.document;
  // Every realm of the page shares one listener table: a listener added to a
  // page node from a frame must run when the frame dispatches the event. The
  // table lives on the top window, which a frame reaches after its realm opens.
  var LISTENERS_KEY = Symbol.for('zip.dom.event.listeners');
  function listenerMap() {
    var root = globalThis;
    try {
      if (globalThis.top && (globalThis.top as unknown) !== (globalThis as unknown)) root = globalThis.top as unknown as typeof globalThis;
    } catch (ignored) {}
    var map = root[LISTENERS_KEY];
    if (map === undefined) {
      map = new Map();
      try {
        Object.defineProperty(root, LISTENERS_KEY, {
          value: map, configurable: true
        });
      } catch (ignored) {}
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
      if (globalThis.top && (globalThis.top as unknown) !== (globalThis as unknown)) root = globalThis.top as unknown as typeof globalThis;
    } catch (ignored) {}
    var next = root[NEXT_KEY];
    if (typeof next !== 'number') next = 1;
    try {
      Object.defineProperty(root, NEXT_KEY, { value: next + 1, configurable: true });
    } catch (ignored) {}
    return next;
  }
  // The value of `window.event`: the event that is dispatching now, or the
  // value a script replaced it with.
  var windowEvent = undefined;
  var eventAccessor = null;

  function stateOf(event) {
    var state = states.get(event);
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
      if (parent === null || parent === undefined) return current;
      current = parent;
    }
    return null;
  }

  function isShadowRoot(value) {
    if (!isNode(value)) return false;
    return value.host !== null && value.host !== undefined;
  }

  // True when `node` sits in the tree of `root`, `root` included.
  function insideTree(root, node) {
    var current = node;
    while (isNode(current)) {
      if (current === root) return true;
      var parent = current.parentNode;
      if (parent === null || parent === undefined) return false;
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
      if (!isNode(current)) return current;
      var root = treeRoot(current);
      if (!isShadowRoot(root)) return current;
      if (isNode(against) && insideTree(root, against)) return current;
      current = root.host;
    }
  }

  // The global object of the realm a value belongs to. A listener that throws
  // reports to the global of its realm, as the callback context of WebIDL says.
  function realmGlobalOf(value) {
    if (typeof globalThis.__zipRealmGlobalOf === 'function') {
      try {
        var viaHost = globalThis.__zipRealmGlobalOf(value);
        if (viaHost !== null && typeof viaHost === 'object') return viaHost;
      } catch (ignored) {}
    }
    try {
      if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
        return globalThis;
      }
      var constructor = value.constructor;
      if (constructor === undefined || constructor === null) return globalThis;
      var builder = constructor.constructor;
      if (typeof builder !== 'function') return globalThis;
      var global = builder('return this')();
      if (global !== null && typeof global === 'object') return global;
    } catch (ignored) {
      return globalThis;
    }
    return globalThis;
  }

  // A window whose frame element left the document has a document that is no
  // longer fully active. A listener of such a realm does not run, and neither
  // does a listener of a target in such a realm, as the DOM standard's inner
  // invoke says.
  function isActiveGlobal(global) {
    if (global === null || global === undefined) return true;
    // An unload of a frame dispatches `pagehide` and `unload` after the frame
    // left the document, so its listeners still run during that dispatch.
    try {
      if (typeof globalThis.__zipUnloading === 'function' &&
          globalThis.__zipUnloading() === true) {
        return true;
      }
    } catch (ignored) {}
    // A document is fully active only while its own window and every ancestor
    // window are active. A navigation marks the old window inactive, and a
    // removed frame leaves the document, so both stop its listeners.
    try {
      var current = global;
      for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
        if (current.__zipFrameActive === false) return false;
        var frame = current.frameElement;
        if (frame !== undefined && frame !== null && typeof frame.isConnected === 'boolean' &&
            frame.isConnected === false) {
          return false;
        }
        var parent = current.parent;
        if (parent === null || parent === undefined || parent === current) break;
        current = parent;
      }
    } catch (ignored) {}
    return true;
  }

  function isActiveTarget(currentTarget) {
    if (currentTarget === null || currentTarget === undefined) return true;
    if (currentTarget === globalThis) return isActiveGlobal(globalThis);
    try {
      var doc = currentTarget.nodeType === 9
        ? currentTarget
        : (currentTarget.ownerDocument || null);
      if (doc !== null && doc !== undefined) {
        var view = doc.defaultView;
        if (view !== null && view !== undefined) return isActiveGlobal(view);
      }
    } catch (ignored) {}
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
      } catch (ignored) {}
      if (topDocument === null || target === topDocument) return 'document';
    }
    if (target === null || typeof target !== 'object') return null;
    if (target === globalThis) {
      var ownRealm = globalThis.__zipRealmId;
      if (typeof ownRealm === 'number') return 'window:' + ownRealm;
    }
    var targetRealm = target.__zipRealmId;
    if (typeof targetRealm === 'number' && target.window === target) {
      return 'window:' + targetRealm;
    }
    var id = target.__node;
    if (typeof id === 'number') return 'node:' + id;
    var extra = target[OBJECT_KEY];
    if (typeof extra !== 'number') {
      extra = nextObjectKey();
      try {
        Object.defineProperty(target, OBJECT_KEY, {
          value: extra, configurable: true
        });
      } catch (ignored) {}
    }
    return 'object:' + extra;
  }

  // The next target up the path. A shadow root has no parent node, so a
  // composed event crosses it to its host and a plain one stops there, as the
  // event path of the DOM standard says.
  function parentOf(target, composed) {
    if (target === null || target === undefined || target === documentTarget) return null;
    var parent = target.parentNode;
    if (parent !== null && parent !== undefined) return parent;
    if (!composed) return null;
    var host = target.host;
    return host === null || host === undefined ? null : host;
  }

  // A node of a shadow tree has no window of its own, so `window.event` stays
  // undefined for its listeners (DOM standard, "current event"). A shadow root
  // names its host and has no parent, so the walk ends there.
  function insideShadowTree(target) {
    var node = target;
    while (node !== null && node !== undefined && node !== documentTarget) {
      if (typeof node !== 'object') return false;
      var host = node.host;
      if (host !== null && host !== undefined) return true;
      node = node.parentNode;
    }
    return false;
  }

  function listFor(key, type, create) {
    var listeners = listenerMap();
    var byType = listeners.get(key);
    if (byType === undefined) {
      if (!create) return null;
      byType = new Map();
      listeners.set(key, byType);
    }
    var list = byType.get(type);
    if (list === undefined) {
      if (!create) return null;
      list = [];
      byType.set(type, list);
    }
    return list;
  }

  function removeListener(key, type, listener) {
    listener.removed = true;
    var list = listFor(key, type, false);
    if (list === null) return;
    var index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  }

  interface ListenerOptions {
    capture: boolean;
    once: boolean;
    passive: boolean;
    signal?: {
      aborted?: boolean;
      addEventListener?: (
        type: string,
        listener: (event: {type?: string}) => void,
        options?: {once?: boolean},
      ) => void;
    } | null;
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
    return {
      capture: Boolean(options.capture),
      once: Boolean(options.once),
      passive: Boolean(options.passive),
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
    if (target === globalThis) return true;
    if (target === null || typeof target !== 'object') return false;
    if (target.nodeType === 9) return true;
    return target.localName === 'html' || target.localName === 'body';
  }

  function passiveOf(target, type, options) {
    if (options === null || typeof options !== 'object' || options.passive === undefined) {
      return defaultPassive(target, type);
    }
    return Boolean(options.passive);
  }

  function addEventListener(type, callback, options: ListenerOptions) {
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
    if (key === null) return;
    var typeString = String(type);
    var options: ListenerOptions = optionsOf(options);
    options.passive = passiveOf(target, typeString, arguments[2]);
    if (callback === null || callback === undefined) return;
    // A signal that is already aborted adds nothing, and a signal that aborts
    // later removes the listener, as `add an event listener` says.
    var signal = options.signal;
    var linked = signal !== undefined && signal !== null;
    if (linked && signal.aborted) return;
    var list = listFor(key, typeString, true);
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].callback === callback && list[i].capture === options.capture) return;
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
    if (options === null || typeof options !== 'object') return Boolean(options);
    return Boolean(options.capture);
  }

  function removeEventListener(type, callback, options) {
    var target = this === null || this === undefined ? globalThis : this;
    var key = keyOf(target);
    if (key === null) return;
    var capture = captureOf(options);
    var list = listFor(key, String(type), false);
    if (list === null) return;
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
    if (callback === null || callback === undefined) return;
    var handle = callback.handleEvent;
    if (typeof handle !== 'function') {
      // The error belongs to the realm of the listener, as the WebIDL callback
      // context says, so a cross-realm listener throws its own `TypeError`.
      var realm = listener.realm === undefined ? globalThis : listener.realm;
      var TypeErrorOfRealm = typeof realm.TypeError === 'function' ? realm.TypeError : TypeError;
      throw new TypeErrorOfRealm("The listener's handleEvent is not callable.");
    }
    handle.call(callback, event);
  }

  // An error a listener raises belongs to the realm of the listener. A call
  // through a revoked proxy makes V8 build its error in the calling realm, so
  // the report carries the same kind of error from the realm of the listener.
  function realmError(error, realm) {
    if (realm === undefined || realm === null || realm === globalThis) return error;
    if (error === null || typeof error !== 'object') return error;
    try {
      var TypeErrorOfRealm = realm.TypeError;
      if (typeof TypeErrorOfRealm !== 'function') return error;
      if (error instanceof TypeError && !(error instanceof TypeErrorOfRealm)) {
        return new TypeErrorOfRealm(String(error.message));
      }
    } catch (ignored) {
      return error;
    }
    return error;
  }

  // A listener that throws does not stop the dispatch: the error is reported to
  // the window as an `error` event, as the DOM standard says. A listener of that
  // error event that throws ends the report, so it cannot recurse without bound.
  var reporting = false;
  function reportException(error, target) {
    if (reporting) return;
    var global = target === undefined || target === null ? globalThis : target;
    var message = '';
    try {
      message = error !== null && error !== undefined && error.message !== undefined
        ? String(error.message)
        : String(error);
    } catch (ignored) {
      message = '';
    }
    var event = new ErrorEvent('error', { cancelable: true, message: message, error: error });
    reporting = true;
    try {
      global.dispatchEvent(event);
    } catch (ignored) {
      // A window listener that throws changes nothing.
    } finally {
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
    if (type === 'beginEvent') name = 'onbegin';
    else if (type === 'endEvent') name = 'onend';
    else if (type === 'repeatEvent') name = 'onrepeat';
    else if (type === 'begin' || type === 'end' || type === 'repeat') return null;
    else name = 'on' + type;
    if (HANDLER_NAMES.indexOf(name) === -1) return null;
    if (NO_HANDLER_LISTENER[name] === true) return null;
    // Only an element carries a content attribute; the document of the path
    // has a `getAttribute` that refuses a document as its receiver.
    if (target.nodeType !== 1) return null;
    var map = HANDLERS.get(target);
    if (map !== undefined && map.get(name) !== undefined) return null;
    if (typeof target.getAttribute !== 'function') return null;
    return attributeHandler(target, name);
  }

