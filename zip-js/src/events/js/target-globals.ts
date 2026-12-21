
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
  var nodePrototype = (globalThis.__zipPrototypes as unknown as { node?: unknown } | undefined) && (globalThis.__zipPrototypes as unknown as { node?: unknown }).node;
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
    function documentCreateEvent(this: { nodeType?: number }, interfaceName: unknown) {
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
    value: function postMessage(message: unknown, targetOrigin: unknown) {
      // The event source is the realm that called `postMessage`, not the
      // realm of the window that received it. The entered context is the
      // caller when a script of another realm calls this method.
      var source = globalThis;
      if (typeof globalThis.__zipEnteredRealmGlobal === 'function') {
        try {
          var entered = globalThis.__zipEnteredRealmGlobal();
          if (entered !== null && entered !== undefined &&
              typeof entered === 'object') {
            source = entered as unknown as typeof globalThis;
          }
        } catch (ignored) {}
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
        globalThis.dispatchEvent(new (MessageEvent as unknown as new (type: string, init: unknown) => Event)('message', init));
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
    set: function (value: unknown) {
      Object.defineProperty(globalThis, 'event', {
        value: value, writable: true, enumerable: true, configurable: true
      });
    },
    configurable: true
  };
  Object.defineProperty(globalThis, 'event', eventAccessor!);

  function windowEventIsOurs() {
    var descriptor = Object.getOwnPropertyDescriptor(globalThis, 'event');
    return descriptor !== undefined && eventAccessor !== null && descriptor.get === eventAccessor.get;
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
      return function () { windowEvent = previous; };
    }
    if (typeof (global as { __zipSetEventForRealm?: (value: unknown) => () => void }).__zipSetEventForRealm === 'function') {
      return (global as { __zipSetEventForRealm: (value: unknown) => () => void }).__zipSetEventForRealm(value);
    }
    return function () {};
  }
  Object.defineProperty(globalThis, '__zipSetEventForRealm', {
    value: function (value: unknown) {
      if (!windowEventIsOurs()) return function () {};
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
    value: function (callback: { call: (thisArg: unknown, ...args: unknown[]) => unknown }, thisArg: unknown, event: unknown) {
      var realm = realmGlobalOf(callback);
      var restore = setEventForRealm(
        realm, insideShadowTree(thisArg) ? undefined : event);
      try {
        return callback.call(thisArg, event);
      } finally {
        restore();
      }
    },
    configurable: true
  });

  // Event handler IDL attributes, `onclick` and its family. A handler is an
  // event listener that is added when the handler is first set, so it keeps its
  // place among the listeners of its target. The wrapper reads the current
  // function on each dispatch, so assigning a second handler keeps that place.
