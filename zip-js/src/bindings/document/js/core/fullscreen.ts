import { Document } from './document-class';
import { windowState } from '../../../../shared/window-state';

// The fullscreen element of each document object; an absent key is `null`.
var FULLSCREEN = new WeakMap<object, Element>();
// A document with a request or an exit still pending.
var PENDING = new WeakMap<object, boolean>();

function fullscreenOf(document_: unknown): Element | null {
  if (document_ === null || typeof document_ !== 'object') return null;
  return FULLSCREEN.get(document_) ?? null;
}

function notify(target: EventTarget) {
  // `fullscreenchange` fires at the fullscreen element and bubbles to the
  // document, as a trusted event with `composed`.
  var event = new Event('fullscreenchange', {
    bubbles: true,
    cancelable: false,
    composed: true,
  });
  var trustEvent = windowState(globalThis)['trustEvent'];
  if (typeof trustEvent === 'function') {
    try {
      trustEvent(event);
    } catch (error) {}
  }
  target.dispatchEvent(event);
}

// Zip has no window manager, so a fullscreen element changes only the state of
// its document: `fullscreenElement` names it and `fullscreenchange` fires when
// the request settles. A request consumes the transient user activation, as a
// browser does.
export function installFullscreen(): void {
  Object.defineProperty(Document.prototype, 'fullscreenElement', {
    get: function (this: Document) {
      return fullscreenOf(this);
    },
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'fullscreenEnabled', {
    get: function (this: Document) {
      if (this === null || this === undefined || typeof this !== 'object' || this.nodeType !== 9) {
        throw new TypeError(
          "Failed to execute 'fullscreenEnabled' on 'Document': Illegal invocation",
        );
      }
      // A document without a browsing context can never be fullscreen.
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    // `[LegacyLenientSetter]`: a write does nothing, on any receiver.
    set: function () {},
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'exitFullscreen', {
    value: function (this: Document) {
      if (this === null || typeof this !== 'object') {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var document_ = this;
      var element = fullscreenOf(document_);
      if (element === null) {
        return Promise.reject(new TypeError('The document is not fullscreen'));
      }
      var target = element as Element;
      var key = document_ as unknown as object;
      if (PENDING.get(key) === true) {
        return Promise.reject(new TypeError('A fullscreen request is pending'));
      }
      PENDING.set(key, true);
      return new Promise(function (resolve) {
        void Promise.resolve().then(function () {
          PENDING.set(key, false);
          FULLSCREEN.delete(key);
          notify(target);
          resolve(undefined);
        });
      });
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'requestFullscreen', {
    value: function (this: Element) {
      var element = this;
      if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var document_ = element.ownerDocument as Document | null | undefined;
      if (document_ === null || document_ === undefined) {
        return Promise.reject(new TypeError('The element has no document'));
      }
      if (element.isConnected === false) {
        return Promise.reject(new TypeError('The element is not connected'));
      }
      var doc = document_;
      var key = doc as unknown as object;
      if (PENDING.get(key) === true) {
        return Promise.reject(new TypeError('A fullscreen request is pending'));
      }
      if (windowState(globalThis)['userActivationActive'] !== true) {
        return Promise.reject(
          new DOMException('The request needs a user gesture', 'NotAllowedError'),
        );
      }
      windowState(globalThis)['userActivationActive'] = false;
      PENDING.set(key, true);
      return new Promise(function (resolve) {
        void Promise.resolve().then(function () {
          PENDING.set(key, false);
          FULLSCREEN.set(key, element);
          notify(element);
          resolve(undefined);
        });
      });
    },
    writable: true,
    configurable: true,
  });
}
