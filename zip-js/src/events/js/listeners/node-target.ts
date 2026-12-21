import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { createEvent, laterTask, MessageEvent } from './event-classes';
import { Event } from './event';
import { addEventListener, removeEventListener } from './state';

// `XMLHttpRequest` is an event target: its prototype inherits the one of
// `EventTarget`, so a dispatch at a request runs the listeners the standard
// way. The `xhr` module installs before this one.
export var xhrClass = globalThis.XMLHttpRequest;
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
export var nodePrototype =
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
    if (typeof zipHost.__zipEnteredRealmGlobal === 'function') {
      try {
        var entered = zipHost.__zipEnteredRealmGlobal();
        if (entered !== null && entered !== undefined && typeof entered === 'object') {
          source = entered as unknown as typeof globalThis;
        }
      } catch (ignored) {}
    }
    if (
      Object.prototype.toString.call(message) === '[object WebAssembly.Module]' &&
      typeof zipHost.__zipCSPAllowWasmEval === 'function'
    ) {
      zipHost.__zipCSPAllowWasmEval(globalThis.document, '');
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
