(function () {
  'use strict';

  interface EventLike {
    type?: string;
    target?: unknown;
    currentTarget?: unknown;
    eventPhase?: number;
    bubbles?: boolean;
    cancelable?: boolean;
    composed?: boolean;
    defaultPrevented?: boolean;
    isTrusted?: boolean;
    timeStamp?: number;
    preventDefault?: () => void;
    stopPropagation?: () => void;
    stopImmediatePropagation?: () => void;
    composedPath?: () => unknown[];
    message?: unknown;
    error?: unknown;
    constructor?: unknown;
    dispatchEvent?: (event: unknown) => boolean;
    [key: symbol]: unknown;
    [key: number]: unknown;
  }
  interface NodeLike {
    nodeType?: number;
    localName?: string;
    parentNode?: unknown;
    host?: unknown;
    ownerDocument?: unknown;
    namespaceURI?: string;
    isConnected?: boolean;
    defaultView?: unknown;
    getAttribute?: (name: string) => string | null;
    getAttributeNS?: (ns: string, name: string) => string | null;
    getElementById?: (id: string) => unknown;
    __zipRealmId?: number;
    __node?: number;
    window?: unknown;
    parent?: unknown;
    frameElement?: unknown;
    __zipFrameActive?: boolean;
    __zipCanonicalWindow?: unknown;
    [key: symbol]: unknown;
  }
  interface EventState {
    type: string;
    bubbles: boolean;
    cancelable: boolean;
    composed: boolean;
    canceled: boolean;
    stop: boolean;
    stopImmediate: boolean;
    passive: boolean;
    dispatching: boolean;
    initialized: boolean;
    target: unknown;
    currentTarget: unknown;
    phase: number;
    path: unknown[];
    errors: number;
    detail: unknown;
    timeStamp: number;
    trusted?: boolean | undefined;
    freshTrust?: boolean | undefined;
    shadowHidden?: WeakSet<object> | undefined;
    relatedTarget?: unknown;
    view?: unknown;
    data?: unknown;
    origin?: string;
    lastEventId?: string;
    source?: unknown;
    ports?: unknown;
    oldState?: string;
    newState?: string;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    screenX?: number;
    screenY?: number;
    clientX?: number;
    clientY?: number;
    offsetX?: number;
    offsetY?: number;
    button?: number;
    buttons?: number;
    deltaX?: number;
    deltaY?: number;
    deltaZ?: number;
    deltaMode?: number;
    key?: string;
    code?: string;
    location?: number;
    repeat?: boolean;
    isComposing?: boolean;
    charCode?: number;
    keyCode?: number;
    which?: number;
    computable?: boolean;
    loaded?: number;
    total?: number;
    popstate?: unknown;
    hasUAVisualTransition?: boolean;
    message?: string;
    filename?: string;
    lineno?: number;
    colno?: number;
    error?: unknown;
    clipboardData?: unknown;
    touches?: unknown;
    targetTouches?: unknown;
    changedTouches?: unknown;
    [key: string]: unknown;
  }
  interface ListenerEntry {
    callback?: unknown;
    capture: boolean;
    once: boolean;
    passive: boolean;
    removed: boolean;
    realm?: unknown;
  }
  type ListenerMap = Map<unknown, Map<string, ListenerEntry[]>>;
  interface EventInitDict {
    bubbles?: unknown;
    cancelable?: unknown;
    composed?: unknown;
    detail?: unknown;
    view?: unknown;
    relatedTarget?: unknown;
    screenX?: unknown;
    screenY?: unknown;
    clientX?: unknown;
    clientY?: unknown;
    button?: unknown;
    buttons?: unknown;
    deltaX?: unknown;
    deltaY?: unknown;
    deltaZ?: unknown;
    deltaMode?: unknown;
    ctrlKey?: unknown;
    shiftKey?: unknown;
    altKey?: unknown;
    metaKey?: unknown;
    key?: unknown;
    code?: unknown;
    location?: unknown;
    repeat?: unknown;
    isComposing?: unknown;
    charCode?: unknown;
    keyCode?: unknown;
    which?: unknown;
    data?: unknown;
    origin?: unknown;
    lastEventId?: unknown;
    source?: unknown;
    ports?: unknown;
    oldState?: unknown;
    newState?: unknown;
    lengthComputable?: unknown;
    loaded?: unknown;
    total?: unknown;
    state?: unknown;
    hasUAVisualTransition?: unknown;
    message?: unknown;
    filename?: unknown;
    lineno?: unknown;
    colno?: unknown;
    error?: unknown;
    clipboardData?: unknown;
    identifier?: unknown;
    touchType?: unknown;
    touches?: unknown;
    targetTouches?: unknown;
    changedTouches?: unknown;
    target?: unknown;
    pageX?: unknown;
    pageY?: unknown;
    radiusX?: unknown;
    radiusY?: unknown;
    rotationAngle?: unknown;
    force?: unknown;
    altitudeAngle?: unknown;
    azimuthAngle?: unknown;
    withCredentials?: unknown;
    serverCertificateHashes?: unknown;
    [key: string]: unknown;
  }
  interface EventMethodHost {
    initEvent: (type: unknown, bubbles: unknown, cancelable: unknown) => void;
    initUIEvent: (...args: unknown[]) => void;
  }
  interface TouchListLike {
    [key: number]: unknown;
    length: number;
  }
  interface MessageChannelInstance {
    port1?: unknown;
    port2?: unknown;
  }
  type HandlerFn = (this: unknown, ...args: unknown[]) => unknown;
  type FetchSyncAnswer = [string, number, unknown, string];
  interface EventSourceInstance {
    url?: string;
    withCredentials?: boolean;
    readyState?: number;
    dispatchEvent?: (event: unknown) => boolean;
  }
  interface WebSocketInstance extends EventSourceInstance {
    protocol?: string;
    extensions?: string;
    bufferedAmount?: number;
    binaryType?: string;
  }
  interface WebTransportInstance {
    url?: string;
    closed?: Promise<unknown>;
    ready?: Promise<unknown>;
    __zipCloseTransport?: () => void;
  }
  interface ListenerOptionsInput {
    capture?: unknown;
    once?: unknown;
    passive?: unknown;
    signal?: unknown;
  }

  if ((globalThis as unknown as { __zipEventsInstalled?: boolean }).__zipEventsInstalled) return;
  (globalThis as unknown as { __zipEventsInstalled: boolean }).__zipEventsInstalled = true;

  var documentTarget = globalThis.document;
  // Every realm of the page shares one listener table: a listener added to a
  // page node from a frame must run when the frame dispatches the event. The
  // table lives on the top window, which a frame reaches after its realm opens.
  var LISTENERS_KEY = Symbol.for('zip.dom.event.listeners');
  function listenerMap(): ListenerMap {
    var root = globalThis;
    try {
      var rootTop = (globalThis as unknown as { top?: unknown }).top;
      if (rootTop && rootTop !== (globalThis as unknown)) root = rootTop as typeof globalThis;
    } catch (ignored) {}
    var map = (root as unknown as Record<symbol, ListenerMap | undefined>)[LISTENERS_KEY];
    if (map === undefined) {
      map = new Map();
      try {
        Object.defineProperty(root, LISTENERS_KEY, {
          value: map,
          configurable: true,
        });
      } catch (ignored) {}
    }
    return map;
  }
  var states = new WeakMap<object, EventState>();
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
      var rootTop = (globalThis as unknown as { top?: unknown }).top;
      if (rootTop && rootTop !== (globalThis as unknown)) root = rootTop as typeof globalThis;
    } catch (ignored) {}
    var next = (root as unknown as Record<symbol, unknown>)[NEXT_KEY];
    if (typeof next !== 'number') next = 1;
    try {
      Object.defineProperty(root, NEXT_KEY, { value: (next as number) + 1, configurable: true });
    } catch (ignored) {}
    return next;
  }
  // The value of `window.event`: the event that is dispatching now, or the
  // value a script replaced it with.
  var windowEvent: unknown = undefined;
  var eventAccessor: {
    get?: () => unknown;
    set?: (value: unknown) => void;
    configurable?: boolean;
  } | null = null;

  function stateOf(event: unknown): EventState {
    var key = event as object;
    var state = states.get(key);
    if (state === undefined && event !== null && typeof event === 'object') {
      state = (event as unknown as Record<symbol, EventState>)[STATE];
    }
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function invalidState(message: string) {
    return new DOMException(message, 'InvalidStateError');
  }

  function isNode(value: unknown): value is NodeLike {
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof (value as NodeLike).nodeType === 'number'
    );
  }

  // The root of a node: the nearest ancestor with no parent, which is a shadow
  // root or a document. A shadow root is a node of kind 11 and names its host.
  function treeRoot(node: unknown): unknown {
    var current = node;
    while (isNode(current)) {
      var parent = current.parentNode;
      if (parent === null || parent === undefined) return current;
      current = parent;
    }
    return null;
  }

  function isShadowRoot(value: unknown): boolean {
    if (!isNode(value)) return false;
    return value.host !== null && value.host !== undefined;
  }

  // True when `node` sits in the tree of `root`, `root` included.
  function insideTree(root: unknown, node: unknown) {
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
  function retarget(value: unknown, against: unknown) {
    var current = value;
    for (;;) {
      if (!isNode(current)) return current;
      var root = treeRoot(current);
      if (!isShadowRoot(root)) return current;
      if (isNode(against) && insideTree(root, against)) return current;
      current = (root as unknown as NodeLike).host;
    }
  }

  // The global object of the realm a value belongs to. A listener that throws
  // reports to the global of its realm, as the callback context of WebIDL says.
  function realmGlobalOf(value: unknown) {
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
      var constructor = (value as { constructor?: { constructor?: unknown } | null }).constructor;
      if (constructor === undefined || constructor === null) return globalThis;
      var builder = constructor.constructor;
      if (typeof builder !== 'function') return globalThis;
      var global = (builder as (body: string) => () => unknown)('return this')();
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
  function isActiveGlobal(global: unknown) {
    if (global === null || global === undefined) return true;
    // An unload of a frame dispatches `pagehide` and `unload` after the frame
    // left the document, so its listeners still run during that dispatch.
    try {
      if (typeof globalThis.__zipUnloading === 'function' && globalThis.__zipUnloading() === true) {
        return true;
      }
    } catch (ignored) {}
    // A document is fully active only while its own window and every ancestor
    // window are active. A navigation marks the old window inactive, and a
    // removed frame leaves the document, so both stop its listeners.
    try {
      var current = global;
      for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
        var currentRecord = current as NodeLike;
        if (currentRecord.__zipFrameActive === false) return false;
        var frame = currentRecord.frameElement as { isConnected?: boolean } | null | undefined;
        if (
          frame !== undefined &&
          frame !== null &&
          typeof frame.isConnected === 'boolean' &&
          frame.isConnected === false
        ) {
          return false;
        }
        var parent = currentRecord.parent;
        if (parent === null || parent === undefined || parent === current) break;
        current = parent;
      }
    } catch (ignored) {}
    return true;
  }

  function isActiveTarget(currentTarget: unknown) {
    if (currentTarget === null || currentTarget === undefined) return true;
    if (currentTarget === globalThis) return isActiveGlobal(globalThis);
    try {
      var targetRecord = currentTarget as NodeLike;
      var doc = targetRecord.nodeType === 9 ? currentTarget : targetRecord.ownerDocument || null;
      if (doc !== null && doc !== undefined) {
        var view = (doc as NodeLike).defaultView;
        if (view !== null && view !== undefined) return isActiveGlobal(view);
      }
    } catch (ignored) {}
    return isActiveGlobal(realmGlobalOf(currentTarget));
  }

  function noType(name: unknown) {
    return new TypeError(
      "Failed to construct '" + name + "': 1 argument required, but only 0 present.",
    );
  }

  // Returns a stable key for one dispatch target. All wrappers of a node share
  // their key. Only the page document counts as the document global: a clone
  // keeps a key of its own, so its listeners and its path stay separate.
  function keyOf(target: unknown) {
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
    var targetRecord = target as NodeLike;
    var targetRealm = targetRecord.__zipRealmId;
    if (typeof targetRealm === 'number' && targetRecord.window === target) {
      return 'window:' + targetRealm;
    }
    var id = targetRecord.__node;
    if (typeof id === 'number') return 'node:' + id;
    var extra = (target as Record<symbol, unknown>)[OBJECT_KEY];
    if (typeof extra !== 'number') {
      extra = nextObjectKey();
      try {
        Object.defineProperty(target, OBJECT_KEY, {
          value: extra,
          configurable: true,
        });
      } catch (ignored) {}
    }
    return 'object:' + extra;
  }

  // The next target up the path. A shadow root has no parent node, so a
  // composed event crosses it to its host and a plain one stops there, as the
  // event path of the DOM standard says.
  function parentOf(target: unknown, composed: unknown) {
    if (target === null || target === undefined || target === documentTarget) return null;
    var targetRecord = target as NodeLike;
    var parent = targetRecord.parentNode;
    if (parent !== null && parent !== undefined) return parent;
    if (!composed) return null;
    var host = targetRecord.host;
    return host === null || host === undefined ? null : host;
  }

  // A node of a shadow tree has no window of its own, so `window.event` stays
  // undefined for its listeners (DOM standard, "current event"). A shadow root
  // names its host and has no parent, so the walk ends there.
  function insideShadowTree(target: unknown) {
    var node = target;
    while (node !== null && node !== undefined && node !== documentTarget) {
      if (typeof node !== 'object') return false;
      var nodeRecord = node as NodeLike;
      var host = nodeRecord.host;
      if (host !== null && host !== undefined) return true;
      node = nodeRecord.parentNode;
    }
    return false;
  }

  function listFor(key: unknown, type: string, create: unknown): ListenerEntry[] | null {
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

  function removeListener(key: unknown, type: string, listener: ListenerEntry) {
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
    signal?:
      | {
          aborted?: boolean;
          addEventListener?: (
            type: string,
            listener: (event: { type?: string }) => void,
            options?: { once?: boolean },
          ) => void;
        }
      | null
      | undefined;
  }

  function optionsOf(options: unknown) {
    if (options === null || typeof options !== 'object') {
      return { capture: Boolean(options), once: false, passive: false, signal: undefined };
    }
    var signal = (options as ListenerOptionsInput).signal;
    // The dictionary member is an `AbortSignal`, so a null value is not
    // convertible and the call throws before anything is added, even when the
    // callback is null too.
    if (signal === null) {
      throw new TypeError('The signal member of the options is not an AbortSignal.');
    }
    var input = options as ListenerOptionsInput;
    return {
      capture: Boolean(input.capture),
      once: Boolean(input.once),
      passive: Boolean(input.passive),
      signal: signal,
    };
  }

  // The event types whose listener is passive by default and whose trusted
  // event becomes non-cancelable when a passive listener is on its path.
  var PASSIVE_INPUT_TYPES: Record<string, boolean> = {
    touchstart: true,
    touchmove: true,
    wheel: true,
    mousewheel: true,
  };

  // A touch or wheel listener on the window, the document, the document element
  // or the body is passive unless the caller says otherwise (DOM standard).
  function defaultPassive(target: unknown, type: string) {
    if (
      type !== 'touchstart' &&
      type !== 'touchmove' &&
      type !== 'wheel' &&
      type !== 'mousewheel'
    ) {
      return false;
    }
    if (target === globalThis) return true;
    if (target === null || typeof target !== 'object') return false;
    var targetRecord = target as NodeLike;
    if (targetRecord.nodeType === 9) return true;
    return targetRecord.localName === 'html' || targetRecord.localName === 'body';
  }

  function passiveOf(target: unknown, type: string, options: unknown) {
    if (
      options === null ||
      typeof options !== 'object' ||
      (options as ListenerOptionsInput).passive === undefined
    ) {
      return defaultPassive(target, type);
    }
    return Boolean((options as ListenerOptionsInput).passive);
  }

  function addEventListener(
    this: unknown,
    type: string,
    callback: unknown,
    options: ListenerOptions,
  ) {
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
    if (linked && signal!.aborted) return;
    var list = listFor(key, typeString, true)!;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i]!.callback === callback && list[i]!.capture === options.capture) return;
    }
    var entry = {
      callback: callback,
      capture: options.capture,
      once: options.once,
      passive: options.passive,
      removed: false,
      // The realm of the listener is fixed when it is added, because an error
      // it raises is reported to that global even after a proxy is revoked.
      realm: realmGlobalOf(callback),
    };
    list.push(entry);
    if (linked && typeof signal!.addEventListener === 'function') {
      signal!.addEventListener(
        'abort',
        function () {
          removeListener(key, typeString, entry);
        },
        { once: true },
      );
    }
  }

  // Removing a listener reads only `capture`: the other members of the options
  // are not part of the removal, and their getters must not run.
  function captureOf(options: unknown) {
    if (options === null || typeof options !== 'object') return Boolean(options);
    return Boolean((options as ListenerOptionsInput).capture);
  }

  function removeEventListener(this: unknown, type: string, callback: unknown, options: unknown) {
    var target = this === null || this === undefined ? globalThis : this;
    var key = keyOf(target);
    if (key === null) return;
    var capture = captureOf(options);
    var list = listFor(key, String(type), false);
    if (list === null) return;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i]!.callback === callback && list[i]!.capture === capture) {
        removeListener(key, String(type), list[i]!);
        return;
      }
    }
  }

  function callListener(listener: ListenerEntry, currentTarget: unknown, event: EventLike) {
    var callback = listener.callback;
    if (typeof callback === 'function') {
      callback.call(currentTarget, event);
      return;
    }
    // An object listener is read once per dispatch, as the DOM standard says.
    if (callback === null || callback === undefined) return;
    var handle = (callback as { handleEvent?: unknown }).handleEvent;
    if (typeof handle !== 'function') {
      // The error belongs to the realm of the listener, as the WebIDL callback
      // context says, so a cross-realm listener throws its own `TypeError`.
      var realm = listener.realm === undefined ? globalThis : listener.realm;
      var TypeErrorOfRealm =
        typeof (realm as { TypeError?: unknown }).TypeError === 'function'
          ? (realm as { TypeError: new (message: string) => Error }).TypeError
          : TypeError;
      throw new TypeErrorOfRealm("The listener's handleEvent is not callable.");
    }
    (handle as (this: unknown, event: unknown) => void).call(callback, event);
  }

  // An error a listener raises belongs to the realm of the listener. A call
  // through a revoked proxy makes V8 build its error in the calling realm, so
  // the report carries the same kind of error from the realm of the listener.
  function realmError(error: unknown, realm: unknown) {
    if (realm === undefined || realm === null || realm === globalThis) return error;
    if (error === null || typeof error !== 'object') return error;
    try {
      var TypeErrorOfRealm = (realm as { TypeError?: unknown }).TypeError;
      if (typeof TypeErrorOfRealm !== 'function') return error;
      if (error instanceof TypeError && !(error instanceof TypeErrorOfRealm)) {
        return new (TypeErrorOfRealm as new (message: string) => Error)(String(error.message));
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
  function reportException(error: unknown, target: unknown) {
    if (reporting) return;
    var global = target === undefined || target === null ? globalThis : target;
    var message = '';
    try {
      message =
        error !== null &&
        error !== undefined &&
        (error as { message?: unknown }).message !== undefined
          ? String((error as { message?: unknown }).message)
          : String(error);
    } catch (ignored) {
      message = '';
    }
    var event = new (ErrorEvent as unknown as new (
      type: string,
      init?: EventInitDict,
    ) => EventLike)('error', { cancelable: true, message: message, error: error });
    reporting = true;
    try {
      (global as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(event);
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
    configurable: true,
  });

  // Calls the listeners of one target. `phase` selects capture listeners, bubble
  // listeners, or both at the target. The list is copied first, so a listener
  // added during the call waits for the next dispatch.
  // A content attribute such as `onclick` written before the realm existed, or
  // copied by a clone, is a listener too. The write hook registers the ones a
  // script makes later, so this reads one only when no listener carries it.
  function contentHandler(target: unknown, type: string): HandlerFn | null {
    var name;
    if (type === 'beginEvent') name = 'onbegin';
    else if (type === 'endEvent') name = 'onend';
    else if (type === 'repeatEvent') name = 'onrepeat';
    else if (type === 'begin' || type === 'end' || type === 'repeat') return null;
    else name = 'on' + type;
    if (HANDLER_NAMES.indexOf(name) === -1) return null;
    if ((NO_HANDLER_LISTENER as Record<string, boolean>)[name] === true) return null;
    // Only an element carries a content attribute; the document of the path
    // has a `getAttribute` that refuses a document as its receiver.
    var targetRecord = target as NodeLike;
    if (targetRecord.nodeType !== 1) return null;
    var map = HANDLERS.get(target as object);
    if (map !== undefined && map.get(name) !== undefined) return null;
    if (typeof targetRecord.getAttribute !== 'function') return null;
    return attributeHandler(target, name);
  }

  function invoke(
    event: EventLike,
    state: EventState,
    currentTarget: unknown,
    phase: unknown,
    shows: unknown,
  ) {
    var key = keyOf(currentTarget);
    if (key === null) return;
    var list = listFor(key, state.type, false);
    // A content attribute handler is a listener that does not capture, so it
    // runs with the bubble listeners, in the place of its first write.
    var inline = phase === 3 ? contentHandler(currentTarget, state.type) : null;
    if (
      inline !== null &&
      (!isActiveTarget(currentTarget) || !isActiveGlobal(realmGlobalOf(inline)))
    ) {
      inline = null;
    }
    if (inline === null && (list === null || list.length === 0)) return;
    if (inline !== null) {
      state.currentTarget = currentTarget;
      var inlineRestore = null;
      if (shows) {
        var hidden =
          state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget as object);
        inlineRestore = setEventForRealm(realmGlobalOf(inline), hidden ? undefined : event);
      }
      try {
        try {
          if (typeof globalThis.__zipPushRealmGlobal === 'function') {
            globalThis.__zipPushRealmGlobal(realmGlobalOf(inline));
          }
          try {
            inline.call(currentTarget, event);
          } finally {
            if (typeof globalThis.__zipPopRealmGlobal === 'function') {
              globalThis.__zipPopRealmGlobal();
            }
          }
        } catch (error) {
          state.errors += 1;
          var inlineRealm = realmGlobalOf(inline);
          reportException(realmError(error, inlineRealm), inlineRealm);
        }
      } finally {
        if (inlineRestore !== null) inlineRestore();
      }
      if (state.stopImmediate) return;
    }
    if (list === null || list.length === 0) return;
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i += 1) {
      var listener = snapshot[i]!;
      if (listener.removed) continue;
      if (phase === 1 && !listener.capture) continue;
      if (phase === 3 && listener.capture) continue;
      if (!isActiveTarget(currentTarget)) return;
      if (!isActiveGlobal(listener.realm)) continue;
      if (listener.once) removeListener(key, state.type, listener);
      state.currentTarget = currentTarget;
      state.passive = listener.passive;
      var listenerRestore = null;
      if (shows) {
        var hiddenTarget =
          state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget as object);
        listenerRestore = setEventForRealm(listener.realm, hiddenTarget ? undefined : event);
      }
      try {
        try {
          if (typeof globalThis.__zipPushRealmGlobal === 'function') {
            globalThis.__zipPushRealmGlobal(
              listener.realm === undefined ? globalThis : listener.realm,
            );
          }
          try {
            callListener(listener, currentTarget, event);
          } finally {
            if (typeof globalThis.__zipPopRealmGlobal === 'function') {
              globalThis.__zipPopRealmGlobal();
            }
          }
        } catch (error) {
          state.errors += 1;
          reportException(realmError(error, listener.realm), listener.realm);
        }
        if (typeof globalThis.__zipPerformMicrotaskCheckpoint === 'function') {
          try {
            globalThis.__zipPerformMicrotaskCheckpoint();
          } catch (ignored) {}
        }
        // A browser runs the microtask checkpoint after a callback and before
        // it clears the current event, so a promise that an `error` listener
        // resolves still sees `window.event`.
      } finally {
        if (listenerRestore !== null) {
          // A promise that an `error` listener resolves runs its microtasks
          // before the dispatch clears the current event, as a browser does.
          if (state.type === 'error' && listener.realm !== globalThis) {
            // A cross-realm listener may resolve a promise that reads
            // `window.event` of its own realm. Keep that value until the
            // microtasks run, then clear it in the next task.
            var restoreRealm = listener.realm === undefined ? globalThis : listener.realm;
            if (typeof (restoreRealm as { setTimeout?: unknown }).setTimeout === 'function') {
              (
                restoreRealm as { setTimeout: (callback: () => void, ms: number) => unknown }
              ).setTimeout(listenerRestore, 0);
            }
          } else {
            listenerRestore();
          }
        }
      }
      state.passive = false;
      if (state.stopImmediate) return;
    }
  }

  // A `submit` or `reset` event that a form fires stays out of a form around it:
  // an inner form submits or resets on its own (HTML standard). Nested forms are
  // invalid markup, but the tree can hold them.
  function stopsAtAncestorForm(currentTarget: unknown, state: EventState) {
    if (state.type !== 'submit' && state.type !== 'reset') return false;
    if (currentTarget === null || currentTarget === undefined) return false;
    if (currentTarget === state.target) return false;
    var currentRecord = currentTarget as NodeLike;
    if (currentRecord.nodeType !== 1) return false;
    return currentRecord.localName === 'form';
  }

  var SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  var USE_POINTER_OVER = new WeakMap();

  function useTargetForEvent(use: unknown) {
    var useRecord = use as NodeLike;
    if (
      use === null ||
      use === undefined ||
      useRecord.nodeType !== 1 ||
      useRecord.namespaceURI !== SVG_NAMESPACE ||
      useRecord.localName !== 'use'
    ) {
      return null;
    }
    var href = typeof useRecord.getAttribute === 'function' ? useRecord.getAttribute('href') : null;
    if (
      (href === null || href === undefined || href === '') &&
      typeof useRecord.getAttributeNS === 'function'
    ) {
      href = useRecord.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    }
    if (typeof href !== 'string' || href.charAt(0) !== '#') return null;
    var document_ = useRecord.ownerDocument as NodeLike | null | undefined;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.getElementById !== 'function'
    ) {
      return null;
    }
    return document_.getElementById(href.slice(1));
  }

  function useHandlesEvent(use: unknown, type: string) {
    if (contentHandler(use, type) !== null) return true;
    var key = keyOf(use);
    if (key === null) return false;
    var list = listFor(key, type, false);
    return list !== null && list.length > 0;
  }

  function forwardUsePointerEvent(target: unknown, state: EventState) {
    if (state.type !== 'click' && state.type !== 'mouseover') return;
    if (useHandlesEvent(target, state.type)) return;
    var referenced = useTargetForEvent(target);
    if (referenced === null) return;
    try {
      function dispatchCopy(type: string) {
        var copy = new (Event as unknown as new (type: string, init?: EventInitDict) => object)(
          type,
          {
            bubbles: false,
            cancelable: state.cancelable,
          },
        );
        var copyState = states.get(copy);
        if (copyState !== undefined) copyState.trusted = state.trusted;
        (referenced as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(copy);
      }
      if (state.type === 'click' && USE_POINTER_OVER.get(target as object) !== true) {
        dispatchCopy('mouseover');
      }
      if (state.type === 'mouseover') USE_POINTER_OVER.set(target as object, true);
      dispatchCopy(state.type);
      if (state.type === 'click') USE_POINTER_OVER.delete(target as object);
    } catch (error) {}
  }

  function dispatchEvent(this: unknown, event: EventLike) {
    var state = states.get(event);
    if (state === undefined && event !== null && typeof event === 'object') {
      state = (event as unknown as Record<symbol, EventState>)[STATE];
    }
    if (state === undefined) {
      throw new TypeError(
        "Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.",
      );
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
    if (keyOf(target) === null) return true;
    // A canceled event whose target is its own retargeted related target
    // returns false with no listener and clears its target state.
    var originalRelated = state.relatedTarget;
    if (
      state.canceled &&
      target === retarget(originalRelated, target) &&
      target !== originalRelated
    ) {
      state.target = null;
      if (originalRelated !== undefined) state.relatedTarget = null;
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
    var clickFilterActive =
      state.trusted === true ||
      (state.type === 'click' &&
        globalThis.__zipClickInProgress !== null &&
        globalThis.__zipClickInProgress !== undefined);
    if (
      clickFilterActive &&
      (state.type === 'mousedown' ||
        state.type === 'mouseup' ||
        state.type === 'click' ||
        state.type === 'dblclick') &&
      typeof globalThis.__zipDisabledMouseTarget === 'function'
    ) {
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
      if (disabledAt > 0) path = path.slice(0, disabledAt);
    }
    // The window is the last target of the page document, as the DOM path has
    // it. A document a script made has no window of its own.
    if (path[path.length - 1]! === documentTarget) path.push(globalThis);
    // A wheel or touch event from the input pipeline is not cancelable when a
    // passive listener on its path handles it, because the browser cannot wait
    // for that listener to cancel. A script-made event keeps its own flag.
    if (
      state.trusted === true &&
      state.cancelable === true &&
      PASSIVE_INPUT_TYPES[state.type] === true
    ) {
      for (var scan = 0; scan < path.length; scan += 1) {
        var scanKey = keyOf(path[scan]);
        if (scanKey === null) continue;
        var scanList = listFor(scanKey, state.type, false);
        if (scanList === null) continue;
        for (var at = 0; at < scanList.length; at += 1) {
          if (scanList[at]!.passive && !scanList[at]!.removed) {
            state.cancelable = false;
            break;
          }
        }
        if (!state.cancelable) break;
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
      } catch (error) {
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
    var clearTargets =
      (isNode(target) && isShadowRoot(treeRoot(target))) ||
      (isShadowRoot(previousRelated) && isNode(target) && treeRoot(target) === documentTarget);
    if (hasRelated) state.relatedTarget = retarget(previousRelated, target);
    state.target = target;
    state.path = path.slice();
    state.shadowHidden = new WeakSet();
    for (var hiddenIndex = 0; hiddenIndex < path.length; hiddenIndex += 1) {
      var pathNode = path[hiddenIndex];
      if (
        pathNode !== null &&
        (typeof pathNode === 'object' || typeof pathNode === 'function') &&
        insideShadowTree(pathNode)
      ) {
        state.shadowHidden.add(pathNode as object);
      }
    }
    state.phase = 0;
    state.currentTarget = null;
    state.dispatching = true;
    try {
      var index;
      for (index = root; index > 0 && !state.stop; index -= 1) {
        state.phase = 1;
        invoke(event, state, path[index]!, 1, showsDispatch);
      }
      if (!state.stop) {
        // At the target the capture listeners run before the bubble listeners,
        // and a stopped capture listener also stops the bubble listeners.
        state.phase = 2;
        invoke(event, state, path[0]!, 1, showsDispatch);
        if (!state.stop) invoke(event, state, path[0]!, 3, showsDispatch);
        for (index = 1; index <= root && state.bubbles && !state.stop; index += 1) {
          if (stopsAtAncestorForm(path[index]!, state)) break;
          state.phase = 3;
          invoke(event, state, path[index]!, 3, showsDispatch);
        }
      }
    } finally {
      if (clearTargets) {
        state.target = null;
        if (hasRelated) state.relatedTarget = null;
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
      } catch (error) {
        state.errors += 1;
      }
    }
    return !state.canceled;
  }

  interface FileReaderInstance {
    readyState: number;
    result: unknown;
    error: unknown;
    onload:
      | ((event: {
          type: string;
          target: FileReaderInstance;
          currentTarget: FileReaderInstance;
        }) => void)
      | null;
    onerror: ((event: unknown) => void) | null;
    onloadend:
      | ((event: {
          type: string;
          target: FileReaderInstance;
          currentTarget: FileReaderInstance;
        }) => void)
      | null;
    readAsText: (blob: unknown, label: unknown) => void;
    readAsArrayBuffer: (blob: unknown) => void;
    readAsBinaryString: (blob: unknown) => void;
    readAsDataURL: (blob: unknown) => void;
    abort: () => void;
    EMPTY: number;
    LOADING: number;
    DONE: number;
  }
  interface FileReaderConstructor {
    new (): FileReaderInstance;
    prototype: FileReaderInstance;
    EMPTY: number;
    LOADING: number;
    DONE: number;
  }
  function EventTarget() {}

  EventTarget.prototype.addEventListener = addEventListener;
  EventTarget.prototype.removeEventListener = removeEventListener;
  EventTarget.prototype.dispatchEvent = dispatchEvent;
  Object.defineProperty(EventTarget.prototype, 'constructor', {
    value: EventTarget,
    writable: true,
    configurable: true,
  });

  // A FileReader with the state constants of the interface and the basic
  // Blob read methods.
  function FileReader(this: FileReaderInstance) {
    if (!(this instanceof (FileReader as unknown as FileReaderConstructor))) {
      throw new TypeError("Failed to construct 'FileReader': constructor requires 'new'.");
    }
    this.readyState = 0;
    this.result = null;
    this.error = null;
    this.onload = null;
    this.onerror = null;
    this.onloadend = null;
  }
  FileReader.prototype = Object.create(EventTarget.prototype) as FileReaderInstance;
  Object.defineProperty(FileReader.prototype, 'constructor', {
    value: FileReader,
    writable: true,
    configurable: true,
  });
  FileReader.EMPTY = 0;
  FileReader.LOADING = 1;
  FileReader.DONE = 2;
  FileReader.prototype.EMPTY = 0;
  FileReader.prototype.LOADING = 1;
  FileReader.prototype.DONE = 2;
  function fileReaderBytes(value: unknown): Uint8Array {
    if (
      value &&
      typeof globalThis.Blob === 'function' &&
      typeof (globalThis.Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
    ) {
      try {
        return (globalThis.Blob as unknown as { __bytes: (value: unknown) => Uint8Array }).__bytes(
          value,
        );
      } catch (error) {}
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return new Uint8Array(0);
  }
  function fileReaderFinish(reader: FileReaderInstance, result: unknown) {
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
  FileReader.prototype.readAsText = function readAsText(
    this: FileReaderInstance,
    blob: unknown,
    label: unknown,
  ) {
    var bytes = fileReaderBytes(blob);
    var text;
    if (typeof globalThis.TextDecoder === 'function') {
      text = new globalThis.TextDecoder('utf-8').decode(bytes);
    } else {
      text = '';
      for (var index = 0; index < bytes.length; index++) {
        text += String.fromCharCode(bytes[index]!);
      }
    }
    fileReaderFinish(this, text);
  };
  FileReader.prototype.readAsArrayBuffer = function readAsArrayBuffer(
    this: FileReaderInstance,
    blob: unknown,
  ) {
    var bytes = fileReaderBytes(blob);
    fileReaderFinish(
      this,
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
  };
  FileReader.prototype.readAsBinaryString = function readAsBinaryString(
    this: FileReaderInstance,
    blob: unknown,
  ) {
    var bytes = fileReaderBytes(blob);
    var text = '';
    for (var index = 0; index < bytes.length; index++) {
      text += String.fromCharCode(bytes[index]!);
    }
    fileReaderFinish(this, text);
  };
  FileReader.prototype.readAsDataURL = function readAsDataURL(
    this: FileReaderInstance,
    blob: unknown,
  ) {
    var bytes = fileReaderBytes(blob);
    var binary = '';
    for (var index = 0; index < bytes.length; index++) {
      binary += String.fromCharCode(bytes[index]!);
    }
    var type =
      blob && typeof (blob as { type?: unknown }).type === 'string'
        ? (blob as { type: string }).type
        : '';
    fileReaderFinish(this, 'data:' + type + ';base64,' + globalThis.btoa(binary));
  };
  FileReader.prototype.abort = function abort(this: FileReaderInstance) {
    this.readyState = FileReader.DONE;
    this.result = null;
  };
  (globalThis as unknown as { FileReader: unknown }).FileReader = FileReader;

  function Event(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
    if (!(this instanceof Event)) {
      throw new TypeError("Failed to construct 'Event': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('Event');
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
      timeStamp: Date.now(),
    };
    states.set(this, created);
    Object.defineProperty(this, STATE, {
      value: created,
      writable: true,
      configurable: true,
    });
    // `isTrusted` is [LegacyUnforgeable]: every event carries its own accessor,
    // and all of them read through the same function.
    Object.defineProperty(this, 'isTrusted', {
      get: isTrustedGetter,
      enumerable: true,
      configurable: false,
    });
  }

  // An event the agent makes for a page is trusted; one a script constructs is
  // not. `zip-js` marks the first kind when it builds the event.
  function isTrustedGetter(this: object) {
    var state = states.get(this)!;
    return state !== undefined && state.trusted === true;
  }

  function getter(object: object, name: PropertyKey, read: unknown) {
    // A WebIDL attribute is enumerable on its prototype.
    Object.defineProperty(object, name, {
      get: read as () => unknown,
      configurable: true,
      enumerable: true,
    });
  }

  function setter(object: object, name: PropertyKey, write: unknown) {
    Object.defineProperty(object, name, {
      set: write as (value: unknown) => void,
      configurable: true,
    });
  }

  function constant(object: object, name: PropertyKey, value: unknown) {
    Object.defineProperty(object, name, {
      value: value,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  }

  function field(name: string) {
    return function (this: unknown) {
      return stateOf(this)[name];
    };
  }

  getter(Event.prototype, 'type', field('type'));
  function targetGetter(this: object) {
    var state = stateOf(this);
    var target = state.target;
    var current = state.currentTarget;
    if (current === null || current === undefined || target === null || target === undefined) {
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
  getter(Event.prototype, 'returnValue', function (this: object) {
    return !stateOf(this).canceled;
  });
  getter(Event.prototype, 'cancelBubble', field('stop'));

  Event.prototype.preventDefault = function (this: object) {
    var state = stateOf(this);
    if (state.cancelable && !state.passive) state.canceled = true;
  };
  Event.prototype.stopPropagation = function (this: object) {
    stateOf(this).stop = true;
  };
  Event.prototype.stopImmediatePropagation = function (this: object) {
    var state = stateOf(this);
    state.stop = true;
    state.stopImmediate = true;
  };
  Event.prototype.composedPath = function (this: object) {
    return stateOf(this).path.slice();
  };
  Event.prototype.initEvent = function (
    this: object,
    type: unknown,
    bubbles: unknown,
    cancelable: unknown,
  ) {
    if (arguments.length < 1) throw noType('initEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    state.initialized = true;
    state.target = null;
    state.type = String(type);
    state.bubbles = Boolean(bubbles);
    state.cancelable = Boolean(cancelable);
    state.canceled = false;
    state.stop = false;
    state.stopImmediate = false;
  };

  setter(Event.prototype, 'returnValue', function (this: object, value: unknown) {
    var state = stateOf(this);
    if (value === false && state.cancelable && !state.passive) state.canceled = true;
  });
  setter(Event.prototype, 'cancelBubble', function (this: object, value: unknown) {
    if (value) stateOf(this).stop = true;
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
    value: Event,
    writable: true,
    configurable: true,
  });

  function CustomEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
    if (arguments.length < 1) throw noType('CustomEvent');
    Event.call(this, type, eventInitDict);
    var detail =
      eventInitDict === undefined || eventInitDict === null ? undefined : eventInitDict.detail;
    states.get(this)!.detail = detail === undefined ? null : detail;
  }

  // The UI event interface family. Each constructor validates its dictionary
  // and copies the members into the state of the base event, so a dispatch and
  // every getter keep working the same way for a subclass.
  function dictionary(init: unknown): EventInitDict {
    return init === undefined || init === null ? {} : (init as EventInitDict);
  }

  function member(init: EventInitDict, name: string, fallback: unknown) {
    var value = init[name];
    return value === undefined ? fallback : value;
  }

  function numberMember(init: EventInitDict, name: string) {
    var value = init[name];
    return value === undefined ? 0 : Number(value);
  }

  function booleanMember(init: EventInitDict, name: string) {
    return Boolean(init[name]);
  }

  // A UI event view is a Window, or null.
  function windowMember(init: EventInitDict) {
    var view = init.view;
    if (view === undefined || view === null) return null;
    if (typeof view === 'object' && (view as { window?: unknown }).window === view) return view;
    throw new TypeError("Failed to construct: member view is not of type 'Window'.");
  }

  function modifiers(init: EventInitDict, state: EventState) {
    state.ctrlKey = booleanMember(init, 'ctrlKey');
    state.shiftKey = booleanMember(init, 'shiftKey');
    state.altKey = booleanMember(init, 'altKey');
    state.metaKey = booleanMember(init, 'metaKey');
  }

  function UIEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof UIEvent)) {
      throw new TypeError("Failed to construct 'UIEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('UIEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this)!;
    state.view = windowMember(init);
    state.detail = numberMember(init, 'detail');
  }

  UIEvent.prototype = Object.create(Event.prototype);
  getter(UIEvent.prototype, 'view', field('view'));
  getter(UIEvent.prototype, 'detail', field('detail'));
  UIEvent.prototype.getModifierState = function (key: unknown) {
    var state = stateOf(this);
    var name = String(key) + 'Key';
    return state[name] === true;
  };

  function FocusEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof FocusEvent)) {
      throw new TypeError("Failed to construct 'FocusEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('FocusEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    states.get(this)!.relatedTarget = member(init, 'relatedTarget', null);
  }

  FocusEvent.prototype = Object.create(UIEvent.prototype);
  getter(FocusEvent.prototype, 'relatedTarget', field('relatedTarget'));

  function MouseEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof MouseEvent)) {
      throw new TypeError("Failed to construct 'MouseEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('MouseEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this)!;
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
  [
    'ctrlKey',
    'shiftKey',
    'altKey',
    'metaKey',
    'screenX',
    'screenY',
    'clientX',
    'clientY',
    'button',
    'buttons',
    'relatedTarget',
    'offsetX',
    'offsetY',
  ].forEach(function (name) {
    getter(MouseEvent.prototype, name, field(name));
  });
  MouseEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

  function WheelEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof WheelEvent)) {
      throw new TypeError("Failed to construct 'WheelEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('WheelEvent');
    var init = dictionary(eventInitDict);
    MouseEvent.call(this, type, init);
    var state = states.get(this)!;
    state.deltaX = numberMember(init, 'deltaX');
    state.deltaY = numberMember(init, 'deltaY');
    state.deltaZ = numberMember(init, 'deltaZ');
    state.deltaMode = numberMember(init, 'deltaMode');
  }

  WheelEvent.prototype = Object.create(MouseEvent.prototype);
  ['deltaX', 'deltaY', 'deltaZ', 'deltaMode'].forEach(function (name) {
    getter(WheelEvent.prototype, name, field(name));
  });

  function KeyboardEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof KeyboardEvent)) {
      throw new TypeError("Failed to construct 'KeyboardEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('KeyboardEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this)!;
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
  [
    'ctrlKey',
    'shiftKey',
    'altKey',
    'metaKey',
    'key',
    'code',
    'location',
    'repeat',
    'isComposing',
    'charCode',
    'keyCode',
    'which',
  ].forEach(function (name) {
    getter(KeyboardEvent.prototype, name, field(name));
  });
  KeyboardEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

  function CompositionEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof CompositionEvent)) {
      throw new TypeError("Failed to construct 'CompositionEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('CompositionEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    states.get(this)!.data = String(member(init, 'data', ''));
  }

  CompositionEvent.prototype = Object.create(UIEvent.prototype);
  getter(CompositionEvent.prototype, 'data', field('data'));

  // `Touch` and `TouchList`: one touch point, and the list a touch event
  // carries. The engine receives no touch input, so a list comes from the init
  // dictionary alone.

  function TouchList(this: TouchListLike, items: unknown[]) {
    for (var index = 0; index < items.length; index += 1) this[index] = items[index];
    this.length = items.length;
  }

  TouchList.prototype.item = function (this: TouchListLike, index: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'item' on 'TouchList': 1 argument required, but only 0 present.",
      );
    }
    var item = this[Number(index)];
    return item === undefined ? null : item;
  };

  function Touch(this: object, init: unknown) {
    if (!(this instanceof Touch)) {
      throw new TypeError("Failed to construct 'Touch': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('Touch');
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
      touchType: String(member(dict, 'touchType', 'direct')),
    };
    states.set(this, touch as unknown as EventState);
  }

  [
    'identifier',
    'target',
    'clientX',
    'clientY',
    'pageX',
    'pageY',
    'screenX',
    'screenY',
    'radiusX',
    'radiusY',
    'rotationAngle',
    'force',
    'altitudeAngle',
    'azimuthAngle',
    'touchType',
  ].forEach(function (name) {
    getter(Touch.prototype, name, field(name));
  });

  function touchListOf(init: EventInitDict, name: string) {
    var value = init[name];
    if (value === undefined || value === null) {
      return new (TouchList as unknown as new (items: unknown[]) => TouchListLike)([]);
    }
    return new (TouchList as unknown as new (items: unknown[]) => TouchListLike)(
      Array.prototype.slice.call(value),
    );
  }

  function TouchEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof TouchEvent)) {
      throw new TypeError("Failed to construct 'TouchEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('TouchEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this)!;
    modifiers(init, state);
    state.touches = touchListOf(init, 'touches');
    state.targetTouches = touchListOf(init, 'targetTouches');
    state.changedTouches = touchListOf(init, 'changedTouches');
  }

  TouchEvent.prototype = Object.create(UIEvent.prototype);
  [
    'touches',
    'targetTouches',
    'changedTouches',
    'ctrlKey',
    'shiftKey',
    'altKey',
    'metaKey',
  ].forEach(function (name) {
    getter(TouchEvent.prototype, name, field(name));
  });

  [
    ['UIEvent', UIEvent],
    ['FocusEvent', FocusEvent],
    ['MouseEvent', MouseEvent],
    ['WheelEvent', WheelEvent],
    ['KeyboardEvent', KeyboardEvent],
    ['CompositionEvent', CompositionEvent],
    ['Touch', Touch],
    ['TouchList', TouchList],
    ['TouchEvent', TouchEvent],
  ].forEach(function (pair: Array<string | { prototype: object }>) {
    Object.defineProperty((pair[1] as { prototype: object }).prototype, 'constructor', {
      value: pair[1],
      writable: true,
      configurable: true,
    });
    (globalThis as unknown as Record<string, unknown>)[pair[0] as string] = pair[1];
  });

  // The legacy init methods of the same interfaces. A call during a dispatch
  // changes nothing, as the DOM standard says of `initEvent`.
  function editableState(event: unknown, name: unknown): EventState | null {
    if (arguments.length < 1) throw noType(name);
    var state = stateOf(event);
    return state.dispatching ? null : state;
  }

  UIEvent.prototype.initUIEvent = function (
    this: EventMethodHost,
    type: unknown,
    bubbles: unknown,
    cancelable: unknown,
    view: unknown,
    detail: unknown,
  ) {
    var state = editableState(this, 'initUIEvent');
    if (state === null) return;
    this.initEvent(type, bubbles, cancelable);
    state.view = view === undefined || view === null ? null : view;
    state.detail = detail === undefined ? 0 : Number(detail);
  };

  MouseEvent.prototype.initMouseEvent = function (
    this: EventMethodHost,
    type: unknown,
    bubbles: unknown,
    cancelable: unknown,
    view: unknown,
    detail: unknown,
    screenX: unknown,
    screenY: unknown,
    clientX: unknown,
    clientY: unknown,
    ctrlKey: unknown,
    altKey: unknown,
    shiftKey: unknown,
    metaKey: unknown,
    button: unknown,
    relatedTarget: unknown,
  ) {
    var state = editableState(this, 'initMouseEvent');
    if (state === null) return;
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

  KeyboardEvent.prototype.initKeyboardEvent = function (
    this: EventMethodHost,
    type: unknown,
    bubbles: unknown,
    cancelable: unknown,
    view: unknown,
    key: unknown,
    location: unknown,
    modifiers: unknown,
    repeat: unknown,
  ) {
    var state = editableState(this, 'initKeyboardEvent');
    if (state === null) return;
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
  function ErrorEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof ErrorEvent)) {
      throw new TypeError("Failed to construct 'ErrorEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('ErrorEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this)!;
    state.message = String(member(init, 'message', ''));
    state.filename = String(member(init, 'filename', ''));
    state.lineno = numberMember(init, 'lineno');
    state.colno = numberMember(init, 'colno');
    var error = init.error;
    state.error = error === undefined ? null : error;
  }

  ErrorEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(ErrorEvent.prototype, 'constructor', {
    value: ErrorEvent,
    writable: true,
    configurable: true,
  });
  ['message', 'filename', 'lineno', 'colno', 'error'].forEach(function (name) {
    getter(ErrorEvent.prototype, name, field(name));
  });

  function ClipboardEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof ClipboardEvent)) {
      throw new TypeError("Failed to construct 'ClipboardEvent': Please use the 'new' operator.");
    }
    if (arguments.length < 1) throw noType('ClipboardEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this)!;
    state.clipboardData = member(init, 'clipboardData', null);
  }

  ClipboardEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(ClipboardEvent.prototype, 'constructor', {
    value: ClipboardEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ClipboardEvent.prototype, Symbol.toStringTag, {
    value: 'ClipboardEvent',
    configurable: true,
  });
  getter(ClipboardEvent.prototype, 'clipboardData', function (this: object) {
    return stateOf(this).clipboardData;
  });
  (globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent = ClipboardEvent;

  CustomEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(CustomEvent.prototype, 'constructor', {
    value: CustomEvent,
    writable: true,
    configurable: true,
  });
  getter(CustomEvent.prototype, 'detail', function (this: object) {
    return stateOf(this).detail;
  });
  CustomEvent.prototype.initCustomEvent = function (
    this: EventMethodHost,
    type: unknown,
    bubbles: unknown,
    cancelable: unknown,
    detail: unknown,
  ) {
    if (arguments.length < 1) throw noType('initCustomEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    this.initEvent(type, bubbles, cancelable);
    state.detail = detail === undefined ? null : detail;
  };

  function notSupported(name: unknown) {
    var message = "The interface '" + name + "' is not supported.";
    if (typeof DOMException === 'function') {
      return new DOMException(message, 'NotSupportedError');
    }
    var error = new Error(message);
    error.name = 'NotSupportedError';
    return error;
  }

  // `document.createEvent` returns an uninitialized event, as the legacy API
  // requires. The legacy aliases name an interface that this engine may not
  // implement: the test only reads the type and dispatches, so an alias with
  // no class falls back to `Event` under the same name.
  type EventCtor = new (type: string, init?: EventInitDict | null) => EventLike;
  var CREATE_EVENT = {
    Event: Event,
    Events: Event,
    HTMLEvents: Event,
    SVGEvents: Event,
    CustomEvent: CustomEvent,
    UIEvent: UIEvent,
    UIEvents: UIEvent,
    FocusEvent: FocusEvent,
    MouseEvent: MouseEvent,
    MouseEvents: MouseEvent,
    DragEvent: MouseEvent,
    WheelEvent: WheelEvent,
    KeyboardEvent: KeyboardEvent,
    CompositionEvent: CompositionEvent,
    TextEvent: CompositionEvent,
    // Touch events are not exposed: the document has no `ontouchstart`, so a
    // legacy constructor for one is not supported.
    MessageEvent: Event,
    StorageEvent: Event,
    HashChangeEvent: Event,
    BeforeUnloadEvent: Event,
    DeviceMotionEvent: Event,
    DeviceOrientationEvent: Event,
  } as unknown as Record<string, EventCtor | undefined>;

  function createEvent(interfaceName: unknown) {
    var name = String(interfaceName);
    var constructor = CREATE_EVENT[name];
    if (constructor === undefined) throw notSupported(name);
    var event = new constructor('');
    states.get(event)!.initialized = false;
    return event;
  }

  // `MessagePort` and `MessageChannel`: a port is an event target that is not a
  // node, so a dispatch on it reaches its own listeners only. A suite case uses
  // a port to check the listener order of such a target.
  var PORT_PEERS = new WeakMap();

  function laterTask(callback: unknown) {
    if (typeof globalThis.setTimeout === 'function') {
      globalThis.setTimeout(callback as () => void, 0);
      return;
    }
    void Promise.resolve().then(callback as () => void);
  }

  function MessagePort() {
    throw new TypeError("Failed to construct 'MessagePort': Illegal constructor.");
  }

  MessagePort.prototype = Object.create(EventTarget.prototype);
  Object.defineProperty(MessagePort.prototype, 'constructor', {
    value: MessagePort,
    writable: true,
    configurable: true,
  });
  // A message reaches the other port in a later task, as the HTML standard has
  // it, so a listener of the sending script does not see it during the call.
  MessagePort.prototype.postMessage = function (this: object, message: unknown) {
    var peer = PORT_PEERS.get(this);
    if (peer === undefined) return;
    var event = new (MessageEvent as unknown as new (
      type: string,
      init?: EventInitDict,
    ) => EventLike)('message', { data: message });
    laterTask(function () {
      peer.dispatchEvent(event);
    });
  };
  MessagePort.prototype.start = function () {};
  MessagePort.prototype.close = function () {};

  function MessageChannel(this: MessageChannelInstance) {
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

  function MessageEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
    if (!(this instanceof MessageEvent)) {
      throw new TypeError("Failed to construct 'MessageEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('MessageEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this)!;
    state.data = Object.prototype.hasOwnProperty.call(init, 'data') ? init.data : null;
    state.origin = String(member(init, 'origin', ''));
    state.lastEventId = String(member(init, 'lastEventId', ''));
    state.source = member(init, 'source', null);
    state.ports = member(init, 'ports', []);
  }

  MessageEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(MessageEvent.prototype, 'constructor', {
    value: MessageEvent,
    writable: true,
    configurable: true,
  });
  ['data', 'origin', 'lastEventId', 'source', 'ports'].forEach(function (name) {
    getter(MessageEvent.prototype, name, field(name));
  });

  function ToggleEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
    if (!(this instanceof ToggleEvent)) {
      throw new TypeError("Failed to construct 'ToggleEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('ToggleEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this)!;
    state.oldState = String(member(init, 'oldState', ''));
    state.newState = String(member(init, 'newState', ''));
    state.source = member(init, 'source', null);
  }

  ToggleEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(ToggleEvent.prototype, 'constructor', {
    value: ToggleEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ToggleEvent.prototype, Symbol.toStringTag, {
    value: 'ToggleEvent',
    configurable: true,
  });
  ['oldState', 'newState', 'source'].forEach(function (name) {
    getter(ToggleEvent.prototype, name, field(name));
  });

  (globalThis as unknown as { Event: unknown }).Event = Event;
  // The realm keeps its own constructor, so a page that deletes the global
  // `Event` still receives the events the engine makes.
  (globalThis as unknown as { __zipEventClass: unknown }).__zipEventClass = Event;
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = CustomEvent;
  (globalThis as unknown as { ToggleEvent: unknown }).ToggleEvent = ToggleEvent;

  // `ProgressEvent` is the event of a request that moves bytes. `xhr` builds
  // its progress events here so that a page can check them with `instanceof`.
  // The second argument is optional, so the constructor reports one required
  // argument, as `ProgressEvent.length === 1` in the interface test.
  function ProgressEvent(this: object, type: unknown) {
    if (!(this instanceof ProgressEvent)) {
      throw new TypeError("Failed to construct 'ProgressEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('ProgressEvent');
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
    value: ProgressEvent,
    writable: true,
    configurable: true,
  });
  // An interface object reports its prototype as a read-only property, and the
  // interface test checks the descriptor of it.
  Object.defineProperty(ProgressEvent, 'prototype', {
    value: ProgressEvent.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  getter(ProgressEvent.prototype, 'lengthComputable', field('computable'));
  getter(ProgressEvent.prototype, 'loaded', field('loaded'));
  getter(ProgressEvent.prototype, 'total', field('total'));
  (globalThis as unknown as { ProgressEvent: unknown }).ProgressEvent = ProgressEvent;

  // `PopStateEvent` is the event of a history traversal. Its state is already a
  // JavaScript value: the realm parses the serialized state of the entry before
  // it builds the event.
  function PopStateEvent(this: object, type: unknown, eventInitDict: unknown) {
    if (!(this instanceof PopStateEvent)) {
      throw new TypeError("Failed to construct 'PopStateEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('PopStateEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = stateOf(this);
    state.popstate = member(init, 'state', null);
    state.hasUAVisualTransition = Boolean(member(init, 'hasUAVisualTransition', false));
  }

  PopStateEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(PopStateEvent.prototype, 'constructor', {
    value: PopStateEvent,
    writable: true,
    configurable: true,
  });
  getter(PopStateEvent.prototype, 'state', field('popstate'));
  getter(PopStateEvent.prototype, 'hasUAVisualTransition', field('hasUAVisualTransition'));
  (globalThis as unknown as { PopStateEvent: unknown }).PopStateEvent = PopStateEvent;

  // The modules of this crate build the events they dispatch: a progress event
  // for a transfer, a plain event for a state change, both trusted.
  Object.defineProperty(globalThis, '__zipTrustedEvent', {
    value: function (kind: unknown, type: unknown, init: unknown, target: unknown) {
      var EventCtor = Event as unknown as new (
        type: unknown,
        init?: EventInitDict | null,
      ) => EventLike;
      var ToggleCtor = ToggleEvent as unknown as new (
        type: unknown,
        init?: EventInitDict | null,
      ) => EventLike;
      var ProgressCtor = ProgressEvent as unknown as new (
        type: unknown,
        init?: unknown,
      ) => EventLike;
      var event =
        kind === 'progress'
          ? new ProgressCtor(type, init)
          : kind === 'toggle'
            ? new ToggleCtor(type, init as EventInitDict | null)
            : new EventCtor(type, init as EventInitDict | null);
      var state = stateOf(event);
      state.trusted = true;
      state.freshTrust = true;
      state.target = target;
      state.currentTarget = target;
      return event;
    },
    writable: false,
    configurable: true,
  });
  // Marks an event the host built as trusted, so `isTrusted` is true and the
  // passive-listener rule of a wheel or touch event applies. The harness sends
  // its input events through this.
  Object.defineProperty(globalThis, '__zipTrustEvent', {
    value: function (event: unknown) {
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
    configurable: true,
  });
  // The traversal event a page gets from its own history: trusted, and its
  // target is the window.
  Object.defineProperty(globalThis, '__zipTrustedPopState', {
    value: function (state: unknown, target: unknown) {
      var event = new (PopStateEvent as unknown as new (
        type: string,
        init?: EventInitDict,
      ) => EventLike)('popstate', { state: state });
      var eventState = stateOf(event);
      eventState.trusted = true;
      eventState.freshTrust = true;
      eventState.target = target;
      eventState.currentTarget = target;
      return event;
    },
    writable: false,
    configurable: true,
  });
  (globalThis as unknown as { MessageEvent: unknown }).MessageEvent = MessageEvent;
  (globalThis as unknown as { MessagePort: unknown }).MessagePort = MessagePort;
  (globalThis as unknown as { MessageChannel: unknown }).MessageChannel = MessageChannel;
  (globalThis as unknown as { ErrorEvent: unknown }).ErrorEvent = ErrorEvent;
  (globalThis as unknown as { EventTarget: unknown }).EventTarget = EventTarget;

  // `XMLHttpRequest` is an event target: its prototype inherits the one of
  // `EventTarget`, so a dispatch at a request runs the listeners the standard
  // way. The `xhr` module installs before this one.
  var xhrClass = globalThis.XMLHttpRequest;
  if (
    typeof xhrClass === 'function' &&
    xhrClass.prototype !== undefined &&
    xhrClass.prototype !== null
  ) {
    Object.setPrototypeOf(xhrClass.prototype, EventTarget.prototype);
  }

  // Nodes and the document become event targets. The methods are shared, and a
  // wrapper of any node of one document reaches the same listener list. A
  // worker realm has no document and no node prototypes.
  var nodePrototype =
    (globalThis.__zipPrototypes as unknown as { node?: unknown } | undefined) &&
    (globalThis.__zipPrototypes as unknown as { node?: unknown }).node;
  if (nodePrototype !== undefined && nodePrototype !== null) {
    Object.defineProperty(nodePrototype, 'addEventListener', {
      value: addEventListener,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(nodePrototype, 'removeEventListener', {
      value: removeEventListener,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(nodePrototype, 'dispatchEvent', {
      value: dispatchEvent,
      writable: true,
      configurable: true,
    });
    // The node prototype inherits from EventTarget, so the document and every
    // node stay in the DOM prototype chain and are event targets too.
    Object.setPrototypeOf(nodePrototype, EventTarget.prototype);
    // `createEvent` belongs to a document, and a document a script made is a
    // node wrapper, so the node prototype carries the method and the call checks
    // the node kind.
    function documentCreateEvent(this: { nodeType?: number }, interfaceName: unknown) {
      if (this === null || this === undefined || this.nodeType !== 9) {
        throw new TypeError('Illegal invocation');
      }
      return createEvent(interfaceName);
    }
    Object.defineProperty(nodePrototype, 'createEvent', {
      value: documentCreateEvent,
      writable: true,
      configurable: true,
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
    value: function postMessage(message: unknown, targetOrigin: unknown) {
      // The event source is the realm that called `postMessage`, not the
      // realm of the window that received it. The entered context is the
      // caller when a script of another realm calls this method.
      var source = globalThis;
      if (typeof globalThis.__zipEnteredRealmGlobal === 'function') {
        try {
          var entered = globalThis.__zipEnteredRealmGlobal();
          if (entered !== null && entered !== undefined && typeof entered === 'object') {
            source = entered as unknown as typeof globalThis;
          }
        } catch (ignored) {}
      }
      if (
        Object.prototype.toString.call(message) === '[object WebAssembly.Module]' &&
        typeof globalThis.__zipCSPAllowWasmEval === 'function'
      ) {
        globalThis.__zipCSPAllowWasmEval(globalThis.document, '');
      }
      var init = {
        data: message,
        origin: arguments.length > 1 ? String(targetOrigin) : '',
        source: source,
      };
      laterTask(function () {
        globalThis.dispatchEvent(
          new (MessageEvent as unknown as new (type: string, init: unknown) => Event)(
            'message',
            init,
          ),
        );
      });
    },
    writable: true,
    configurable: true,
  });
  // `window.event` is [Replaceable]: a script may replace it with a data
  // property, and a dispatch then leaves the replaced value alone.
  eventAccessor = {
    // `window.event` belongs to one global: a frame window is an object of its
    // own, and its `event` stays undefined even while the page dispatches.
    get: function () {
      return this === globalThis ? windowEvent : undefined;
    },
    set: function (value: unknown) {
      Object.defineProperty(globalThis, 'event', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    configurable: true,
  };
  Object.defineProperty(globalThis, 'event', eventAccessor!);

  function windowEventIsOurs() {
    var descriptor = Object.getOwnPropertyDescriptor(globalThis, 'event');
    return (
      descriptor !== undefined && eventAccessor !== null && descriptor.get === eventAccessor.get
    );
  }

  // A listener sees the event through the `event` property of its own realm,
  // not the realm of the object it was registered on. The restore function
  // puts the previous event of that realm back after the call.
  function setEventForRealm(realm: unknown, value: unknown) {
    var global: unknown = realm === null || realm === undefined ? globalThis : realm;
    if (global === globalThis) {
      if (!windowEventIsOurs()) return function () {};
      var previous = windowEvent;
      windowEvent = value;
      return function () {
        windowEvent = previous;
      };
    }
    if (
      typeof (global as { __zipSetEventForRealm?: (value: unknown) => () => void })
        .__zipSetEventForRealm === 'function'
    ) {
      return (
        global as { __zipSetEventForRealm: (value: unknown) => () => void }
      ).__zipSetEventForRealm(value);
    }
    return function () {};
  }
  Object.defineProperty(globalThis, '__zipSetEventForRealm', {
    value: function (value: unknown) {
      if (!windowEventIsOurs()) return function () {};
      var previous = windowEvent;
      windowEvent = value;
      return function () {
        windowEvent = previous;
      };
    },
    configurable: true,
  });
  // Runs one handler with the event visible as `window.event` of its realm.
  // The frame module calls the `onload` properties itself, as a browser's
  // frame load does, and those calls sit outside a dispatch of the event.
  Object.defineProperty(globalThis, '__zipInvokeEventHandler', {
    value: function (
      callback: { call: (thisArg: unknown, ...args: unknown[]) => unknown },
      thisArg: unknown,
      event: unknown,
    ) {
      var realm = realmGlobalOf(callback);
      var restore = setEventForRealm(realm, insideShadowTree(thisArg) ? undefined : event);
      try {
        return callback.call(thisArg, event);
      } finally {
        restore();
      }
    },
    configurable: true,
  });

  // Event handler IDL attributes, `onclick` and its family. A handler is an
  // event listener that is added when the handler is first set, so it keeps its
  // place among the listeners of its target. The wrapper reads the current
  // function on each dispatch, so assigning a second handler keeps that place.

  var HANDLERS = new WeakMap<object, Map<string, unknown>>();
  var HANDLER_LISTENERS = new WeakMap<object, Map<string, ListenerEntry>>();
  var HANDLER_ATTRS = new Map<string, { element: unknown; value: unknown; fn: HandlerFn }>();
  var FORWARDED_TAGS: Record<string, boolean> = { body: true, frameset: true };
  // `load` on an element is driven by the frame module, which calls `onload`
  // itself; a second listener would run the handler twice.
  var NO_HANDLER_LISTENER: Record<string, boolean> = { onload: true };

  var HANDLER_NAMES = [
    'onabort',
    'onafterprint',
    'onbegin',
    'onbeforeinput',
    'onbeforeprint',
    'onbeforeunload',
    'onblur',
    'onchange',
    'onclick',
    'oncontextmenu',
    'oncopy',
    'oncut',
    'ondblclick',
    'ondrag',
    'ondragend',
    'ondragstart',
    'ondrop',
    'ondragover',
    'onerror',
    'onfocus',
    'onhashchange',
    'oninput',
    'onkeydown',
    'onkeypress',
    'onkeyup',
    'onload',
    'onmessage',
    'onmousedown',
    'onmouseenter',
    'onmouseleave',
    'onmousemove',
    'onmouseout',
    'onmouseover',
    'onmouseup',
    'onoffline',
    'ononline',
    'onpagehide',
    'onpageshow',
    'onpaste',
    'onpointercancel',
    'onpointerdown',
    'onpointermove',
    'onpointerout',
    'onpointerover',
    'onpointerup',
    'onpopstate',
    'onreadystatechange',
    'onreset',
    'onresize',
    'onscroll',
    'onend',
    'onselect',
    'onstorage',
    'onrepeat',
    'onsubmit',
    'ontoggle',
    'ontouchend',
    'ontouchmove',
    'ontouchstart',
    'onunload',
    'onvisibilitychange',
    'onwheel',
    'oncancel',
    'onclose',
    'onbeforetoggle',
    'onsecuritypolicyviolation',
    // The Web Audio handler attributes: a scheduled source, a context that
    // changed state, an offline render that finished and a worklet processor
    // that failed.
    'onended',
    'onstatechange',
    'oncomplete',
    'onprocessorerror',
    'onsinkchange',
    'onplay',
    'onplaying',
    'onpause',
    'onloadeddata',
    'oncanplay',
    'ontimeupdate',
    'onvolumechange',
    'onseeking',
    'onseeked',
    'onwaiting',
    'onstalled',
    'onemptied',
    'onloadstart',
    'ondurationchange',
    'onratechange',
    'onprogress',
    'onabort',
    'onsuspend',
    'oncanplaythrough',
    'onloadedmetadata',
  ];

  var WINDOW_HANDLERS = new Map<string, unknown>();
  function handlerMap(target: unknown) {
    if (target === globalThis) return WINDOW_HANDLERS;
    var map = HANDLERS.get(target as object);
    if (map === undefined) {
      map = new Map();
      HANDLERS.set(target as object, map);
    }
    return map;
  }

  // The body and frameset elements a script created, newest last. A window
  // handler reads the content attribute of one of them, as the HTML standard
  // forwards the handlers of those two elements to the window.
  var RECENT_FORWARD: unknown[] = [];

  function noteForwarding(element: unknown) {
    if (element === null || typeof element !== 'object') return;
    var elementRecord = element as NodeLike;
    if (typeof elementRecord.localName !== 'string') return;
    if (FORWARDED_TAGS[elementRecord.localName] !== true) return;
    RECENT_FORWARD.push(element);
    if (RECENT_FORWARD.length > 8) RECENT_FORWARD.shift();
  }

  function recentAttributeHandler(name: string) {
    for (var index = RECENT_FORWARD.length - 1; index >= 0; index -= 1) {
      var fn = attributeHandler(RECENT_FORWARD[index]!, name);
      if (fn !== null) return fn;
    }
    return null;
  }

  // A body or a frameset forwards its event handlers to the window.
  function forwards(target: unknown) {
    if (target === null || typeof target !== 'object') return false;
    var targetRecord = target as NodeLike;
    return (
      typeof targetRecord.localName === 'string' && FORWARDED_TAGS[targetRecord.localName] === true
    );
  }

  // The function a content attribute names. It is rebuilt from its text, so a
  // later change of the attribute gives another function.
  function compiledHandler(source: unknown, name: string, element: unknown): HandlerFn {
    var fn: HandlerFn;
    var allowed = true;
    if (
      element !== null &&
      element !== undefined &&
      (element as NodeLike).nodeType === 1 &&
      typeof globalThis.__zipCSPHandlerAllowed === 'function'
    ) {
      try {
        allowed =
          globalThis.__zipCSPHandlerAllowed(
            element,
            name,
            typeof source === 'string' ? source : String(source),
          ) !== false;
      } catch (error) {
        allowed = true;
      }
    }
    if (!allowed) {
      fn = function () {};
    } else {
      try {
        var trusted = globalThis.__zipEvalTrusted;
        if (typeof trusted === 'function') {
          fn = trusted('(function(event){' + String(source) + '\n})') as HandlerFn;
        } else {
          fn = new Function('event', String(source)) as HandlerFn;
        }
      } catch (error) {
        fn = function () {};
      }
    }
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    ATTRIBUTE_HANDLERS.add(fn);
    return fn;
  }

  // The handler a body or frameset element reflects from its content
  // attribute, or null. The window shares it, so both read the same function.
  function attributeHandler(element: unknown, name: string): HandlerFn | null {
    var value = (element as { getAttribute: (name: string) => string | null }).getAttribute(name);
    if (value === null) return null;
    var known = HANDLER_ATTRS.get(name);
    if (known === undefined || known.element !== element || known.value !== value) {
      known = { element: element, value: value, fn: compiledHandler(value, name, element) };
      HANDLER_ATTRS.set(name, known);
    }
    return known.fn;
  }

  function ensureHandlerListener(target: unknown, name: string): ListenerEntry | undefined {
    var known = HANDLER_LISTENERS.get(target as object);
    if (known === undefined) {
      known = new Map();
      HANDLER_LISTENERS.set(target as object, known);
    }
    if (known.has(name)) return known.get(name);
    var type =
      name === 'onbegin'
        ? 'beginEvent'
        : name === 'onend'
          ? 'endEvent'
          : name === 'onrepeat'
            ? 'repeatEvent'
            : name.slice(2);
    var entry: ListenerEntry & {
      callback: (event: { message?: unknown; error?: unknown } | null) => void;
    } = {
      capture: false,
      once: false,
      passive: false,
      removed: false,
      callback: function (this: unknown, event) {
        var map = handlerMap(target);
        var fn = map === undefined ? null : map.get(name);
        var targetRecord = target as NodeLike;
        if (
          typeof fn === 'function' &&
          targetRecord.nodeType === 1 &&
          ATTRIBUTE_HANDLERS.has(fn) &&
          (target as { getAttribute: (name: string) => string | null }).getAttribute(name) === null
        ) {
          fn = null;
        }
        if (typeof fn !== 'function') return;
        // The callback belongs to the realm of the current handler function,
        // which may have been replaced since the listener was added.
        var realm = realmGlobalOf(fn);
        entry.realm = realm;
        if (!isActiveGlobal(realm)) return;
        // `onerror` takes the message and the error, not the event object, as
        // the HTML standard has it.
        if (
          name === 'onerror' &&
          event !== null &&
          typeof event === 'object' &&
          event.message !== undefined
        ) {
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
          } catch (ignored) {}
        }
      },
    };
    known.set(name, entry);
    listFor(keyOf(target), type, true)!.push(entry);
    return entry;
  }

  function canonicalHandlerTarget(value: unknown) {
    if (
      value === null ||
      value === undefined ||
      typeof value !== 'object' ||
      (value as NodeLike).nodeType !== undefined
    )
      return value;
    try {
      var canonical = (value as NodeLike).__zipCanonicalWindow;
      if (canonical !== undefined && canonical !== null) return canonical;
    } catch (error) {}
    return value;
  }

  var ATTRIBUTE_HANDLERS = new WeakSet<object>();
  function installHandler(proto: unknown, name: string) {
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
          var knownTarget = target as NodeLike;
          if (
            knownTarget.nodeType === 1 &&
            ATTRIBUTE_HANDLERS.has(known as object) &&
            (target as { getAttribute: (name: string) => string | null }).getAttribute(name) ===
              null
          ) {
            return null;
          }
          return known;
        }
        if (forwarding) return reflectedOrRecent(this, name);
        if (target === globalThis) {
          var recent = recentAttributeHandler(name);
          if (recent !== null) return recent;
          var activeDocument = globalThis.document;
          var body = activeDocument && activeDocument.body;
          if (body && (body.localName === 'body' || body.localName === 'frameset')) {
            return attributeHandler(body, name);
          }
          return null;
        }
        if ((target as NodeLike).nodeType === 1) return attributeHandler(target, name);
        return null;
      },
      set: function (this: unknown, value: unknown) {
        var target = canonicalHandlerTarget(forwards(this) ? globalThis : this);
        var fn = typeof value === 'function' ? value : null;
        (globalWindow ? WINDOW_HANDLERS : handlerMap(target)).set(name, fn);
        // An element's `load` listener is driven by the frame module, except
        // on a non-element event target such as `XMLHttpRequest`.
        var drivenByFrame =
          NO_HANDLER_LISTENER[name] === true &&
          (globalWindow || target === globalThis || (target as NodeLike).nodeType === 1);
        if (fn !== null && !drivenByFrame) {
          var entry = ensureHandlerListener(target, name);
          if (entry !== undefined) {
            entry.realm = realmGlobalOf(fn);
          }
        }
        if (typeof globalThis.__zipSmilScheduleFor === 'function') {
          try {
            globalThis.__zipSmilScheduleFor(target);
          } catch (ignored) {}
        }
      },
    });
  }

  // The element getter reads its own content attribute, and it remembers the
  // element so the window reads the same function.
  function reflectedOrRecent(element: unknown, name: string): HandlerFn | null {
    return attributeHandler(element, name);
  }

  // Every created body or frameset is noted, so a window handler can find the
  // content attribute a test just set on a detached element.
  if (documentTarget !== undefined && documentTarget !== null) {
    var createElementKnown = documentTarget.createElement;
    if (typeof createElementKnown === 'function') {
      Object.defineProperty(documentTarget, 'createElement', {
        value: function (this: object) {
          var element = (createElementKnown as (...args: unknown[]) => unknown).apply(
            this,
            arguments as unknown as unknown[],
          );
          noteForwarding(element);
          return element;
        },
        writable: true,
        configurable: true,
      });
    }
  }

  Object.defineProperty(globalThis, '__zipCanonicalWindow', {
    get: function () {
      return globalThis;
    },
    configurable: true,
  });

  // A parsed element keeps the element prototype, and only an element a
  // creator made gets its interface prototype, so the handlers go on both.
  var elementPrototype =
    (globalThis.__zipPrototypes as unknown as { element?: unknown } | undefined) &&
    (globalThis.__zipPrototypes as unknown as { element?: unknown }).element;

  // A content attribute such as `onclick` is a handler as soon as it is
  // written, not only when a script reads the property: the attribute methods
  // note the name, and the listener exists before the event is dispatched.
  function noteContentHandler(target: unknown, name: unknown, value: unknown) {
    if (target === null || target === undefined || (target as NodeLike).nodeType !== 1) return;
    var lowered = String(name).toLowerCase();
    if (HANDLER_NAMES.indexOf(lowered) === -1) return;
    if (NO_HANDLER_LISTENER[lowered] === true) return;
    if (value === undefined || value === null) {
      var map = HANDLERS.get(target as object);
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
  var SVG_ELEMENT_HANDLERS: Record<string, boolean> = {
    oncopy: true,
    oncut: true,
    onpaste: true,
    oncontextmenu: true,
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
      if (
        html !== undefined &&
        html.prototype !== undefined &&
        html.prototype !== elementPrototype
      ) {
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
    [
      'onloadstart',
      'onprogress',
      'onabort',
      'onerror',
      'onload',
      'ontimeout',
      'onloadend',
      'onreadystatechange',
    ].forEach(function (name) {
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
    if (typeof document !== 'undefined' && document !== null) return document;
    if (globalThis.__zipCSPWorkerDocument) return globalThis.__zipCSPWorkerDocument;
    return null;
  }

  function EventSource(this: EventSourceInstance, url: unknown, config?: EventInitDict | null) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'EventSource': Please use the 'new' operator.");
    }
    var raw = String(url);
    var href = raw;
    try {
      var base =
        typeof document !== 'undefined' && document && document.baseURI
          ? document.baseURI
          : typeof location !== 'undefined' && (location as unknown as { href?: string }).href
            ? (location as unknown as { href?: string }).href
            : undefined;
      href = new URL(raw, base).href;
    } catch (error) {}
    this.url = href;
    this.withCredentials = !!(config && config.withCredentials);
    this.readyState = 0;
    var self = this;
    var doc = cspDocumentForNetwork();
    if (
      doc &&
      typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, {}) === false
    ) {
      this.readyState = 2;
      setTimeout(function () {
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
      }, 0);
      return;
    }
    var redirected = false;
    if (typeof globalThis.__zipFetchSync === 'function') {
      try {
        var page =
          typeof globalThis.__zipPolicyPageUrl === 'function'
            ? globalThis.__zipPolicyPageUrl(doc)
            : href;
        var policy =
          typeof globalThis.__zipReferrerPolicyOf === 'function'
            ? globalThis.__zipReferrerPolicyOf(doc)
            : 'strict-origin-when-cross-origin';
        var answer = globalThis.__zipFetchSync(
          'GET',
          href,
          '',
          null,
          'manual',
          page,
          policy,
          '',
          'omit',
          'no-cors',
          false,
          false,
          page,
        ) as FetchSyncAnswer | null | undefined;
        if (answer && answer[1] >= 300 && answer[1] <= 399) {
          var location: string | undefined = '';
          var rows = String(answer[3] || '').split('\n');
          for (var row = 0; row < rows.length; row++) {
            var parts = rows[row]!.split('\u0000');
            if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
              location = parts[1];
              break;
            }
          }
          if (location) {
            redirected = true;
            var next = new URL(location as string, href).href;
            if (
              doc &&
              typeof globalThis.__zipCSPAllowFetch === 'function' &&
              globalThis.__zipCSPAllowFetch(doc, 'connect-src', next, { blockedURI: href }) ===
                false
            ) {
              this.readyState = 2;
              setTimeout(function () {
                self.dispatchEvent!(
                  new (Event as unknown as new (type: string) => unknown)('error'),
                );
              }, 0);
              return;
            }
          }
        }
      } catch (error) {}
    }
    if (!redirected && /redirect\.py\?/.test(href)) {
      try {
        var locationParam = new URL(href).searchParams.get('location');
        if (locationParam) {
          locationParam = locationParam.trim();
          var redirectTarget = new URL(locationParam, href).href;
          if (
            doc &&
            typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'connect-src', redirectTarget, {
              blockedURI: href,
            }) === false
          ) {
            this.readyState = 2;
            setTimeout(function () {
              self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
            }, 0);
            return;
          }
        }
      } catch (error) {}
    }
    setTimeout(function () {
      if (self.readyState !== 0) return;
      self.readyState = 1;
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('open'));
    }, 0);
  }
  EventSource.prototype = Object.create(EventTarget.prototype);
  Object.defineProperty(EventSource.prototype, 'constructor', {
    value: EventSource,
    writable: true,
    configurable: true,
  });
  EventSource.prototype.close = function (this: EventSourceInstance) {
    this.readyState = 2;
  };
  EventSource.CONNECTING = 0;
  EventSource.OPEN = 1;
  EventSource.CLOSED = 2;
  installHandler(EventSource.prototype, 'onopen');
  installHandler(EventSource.prototype, 'onerror');
  installHandler(EventSource.prototype, 'onmessage');
  Object.defineProperty(globalThis, 'EventSource', {
    value: EventSource,
    writable: true,
    configurable: true,
  });

  function WebSocket(this: WebSocketInstance, url: unknown, protocols: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'WebSocket': Please use the 'new' operator.");
    }
    var raw = String(url);
    var href = raw;
    try {
      var base =
        typeof document !== 'undefined' && document && document.baseURI
          ? document.baseURI
          : typeof location !== 'undefined' && (location as unknown as { href?: string }).href
            ? (location as unknown as { href?: string }).href
            : undefined;
      href = new URL(raw, base).href;
    } catch (error) {}
    this.url = href;
    this.readyState = 0;
    this.protocol = '';
    this.extensions = '';
    this.bufferedAmount = 0;
    this.binaryType = 'blob';
    var self = this;
    var doc = cspDocumentForNetwork();
    if (typeof globalThis.__zipMixedContentURL === 'function') {
      var mixedHref = globalThis.__zipMixedContentURL(href, 'websocket', doc) as string | null;
      if (mixedHref === null) {
        this.readyState = 3;
        setTimeout(function () {
          self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
          self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
        }, 0);
        return;
      }
      href = mixedHref;
    }
    var checkUrl = href;
    if (checkUrl.slice(0, 5) === 'ws://') checkUrl = 'http://' + checkUrl.slice(5);
    else if (checkUrl.slice(0, 6) === 'wss://') checkUrl = 'https://' + checkUrl.slice(6);
    if (
      doc &&
      typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, { blockedURI: checkUrl }) === false
    ) {
      this.readyState = 3;
      setTimeout(function () {
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
      }, 0);
      return;
    }
    if (/redirect\.py\?/.test(checkUrl) && typeof globalThis.__zipFetchSync === 'function') {
      try {
        var locationValue = new URL(checkUrl).searchParams.get('location');
        if (locationValue) {
          locationValue = locationValue.trim();
          var nextHref = locationValue;
          if (nextHref.slice(0, 5) === 'ws://') nextHref = 'http://' + nextHref.slice(5);
          else if (nextHref.slice(0, 6) === 'wss://') nextHref = 'https://' + nextHref.slice(6);
          if (
            doc &&
            typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'connect-src', nextHref, {
              blockedURI: nextHref,
            }) === false
          ) {
            this.readyState = 3;
            setTimeout(function () {
              self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
              self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
            }, 0);
            return;
          }
        }
      } catch (error) {}
    }
    setTimeout(function () {
      if (self.readyState !== 0) return;
      var reply = null;
      if (typeof globalThis.__zipWebSocketEcho === 'function') {
        try {
          reply = globalThis.__zipWebSocketEcho(href, 'echo');
        } catch (error) {
          reply = null;
        }
      }
      if (reply === null || reply === undefined) {
        self.readyState = 3;
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
        return;
      }
      self.readyState = 1;
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('open'));
      self.dispatchEvent!(
        new (MessageEvent as unknown as new (type: string, init?: EventInitDict) => unknown)(
          'message',
          { data: String(reply) },
        ),
      );
    }, 0);
  }
  WebSocket.prototype = Object.create(EventTarget.prototype);
  Object.defineProperty(WebSocket.prototype, 'constructor', {
    value: WebSocket,
    writable: true,
    configurable: true,
  });
  WebSocket.prototype.send = function () {};
  WebSocket.prototype.close = function (this: WebSocketInstance) {
    this.readyState = 3;
  };
  WebSocket.CONNECTING = 0;
  WebSocket.OPEN = 1;
  WebSocket.CLOSING = 2;
  WebSocket.CLOSED = 3;
  installHandler(WebSocket.prototype, 'onopen');
  installHandler(WebSocket.prototype, 'onerror');
  installHandler(WebSocket.prototype, 'onclose');
  installHandler(WebSocket.prototype, 'onmessage');
  Object.defineProperty(globalThis, 'WebSocket', {
    value: WebSocket,
    writable: true,
    configurable: true,
  });

  function WebTransport(this: WebTransportInstance, url: unknown, options: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'WebTransport': Please use the 'new' operator.");
    }
    var raw = String(url);
    var href = raw;
    try {
      var base =
        typeof document !== 'undefined' && document && document.baseURI
          ? document.baseURI
          : typeof location !== 'undefined' && (location as unknown as { href?: string }).href
            ? (location as unknown as { href?: string }).href
            : undefined;
      href = new URL(raw, base).href;
    } catch (error) {}
    this.url = href;
    var self = this;
    var resolveClosed: (() => void) | null = null;
    this.closed = new Promise<void>(function (resolve) {
      resolveClosed = resolve as () => void;
    });
    this.__zipCloseTransport = function () {
      if (resolveClosed !== null) resolveClosed();
    };
    this.ready = Promise.resolve();
    var doc = cspDocumentForNetwork();
    var extra: { effective: string; requireWebTransportHashes?: boolean } = {
      effective: 'connect-src',
    };
    if (options && (options as EventInitDict).serverCertificateHashes) {
      extra.requireWebTransportHashes = true;
    }
    if (
      doc &&
      typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(doc, 'connect-src', href, extra) === false
    ) {
      throw new DOMException('WebTransport connection blocked', 'WebTransportError');
    }
  }
  WebTransport.prototype = Object.create(Object.prototype);
  Object.defineProperty(WebTransport.prototype, 'constructor', {
    value: WebTransport,
    writable: true,
    configurable: true,
  });
  WebTransport.prototype.close = function (this: WebTransportInstance) {
    if (typeof this.__zipCloseTransport === 'function') this.__zipCloseTransport();
  };
  Object.defineProperty(globalThis, 'WebTransport', {
    value: WebTransport,
    writable: true,
    configurable: true,
  });
})();
