import { host as zipHost } from 'zip:host';
(function () {
  'use strict';
  if ((zipHost.__zipWorkerRealm as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipWorkerRealm: unknown }).__zipWorkerRealm = true;
  (globalThis as unknown as { self: unknown }).self = globalThis;
  if (typeof globalThis.console !== 'object' || globalThis.console === null) {
    (globalThis as unknown as { console: unknown }).console = {
      log: function () {},
      warn: function () {},
      error: function () {},
    };
  }
  (globalThis as unknown as { navigator: unknown }).navigator = {
    userAgent: 'Zip/0.1',
    platform: '',
    language: 'en',
  };
  (globalThis as unknown as { performance: unknown }).performance = {
    now: function () {
      return Date.now();
    },
  };
  if (typeof globalThis.queueMicrotask !== 'function') {
    globalThis.queueMicrotask = function (callback) {
      void Promise.resolve().then(callback);
    };
  }
  function DOMException(this: unknown, message?: unknown, name?: unknown) {
    if (!(this instanceof DOMException)) {
      return new (DOMException as unknown as new (message?: string, name?: string) => Error)(
        message as string | undefined,
        name as string | undefined,
      );
    }
    var text = message === undefined ? '' : String(message);
    var error = new Error(text);
    Object.setPrototypeOf(error, DOMException.prototype);
    error.name = name === undefined ? 'Error' : String(name);
    return error;
  }
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException,
    writable: true,
    configurable: true,
  });
  [
    'IndexSizeError',
    'HierarchyRequestError',
    'WrongDocumentError',
    'InvalidCharacterError',
    'NoModificationAllowedError',
    'NotFoundError',
    'NotSupportedError',
    'InUseAttributeError',
    'InvalidStateError',
    'SyntaxError',
    'InvalidModificationError',
    'NamespaceError',
    'InvalidAccessError',
    'TypeMismatchError',
    'SecurityError',
    'NetworkError',
    'AbortError',
    'URLMismatchError',
    'QuotaExceededError',
    'TimeoutError',
    'InvalidNodeTypeError',
    'DataCloneError',
  ].forEach(function (name, index) {
    Object.defineProperty(DOMException, name, {
      value: index + 1,
      writable: false,
      enumerable: true,
      configurable: false,
    });
    Object.defineProperty(DOMException.prototype, name, {
      value: index + 1,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  });
  (globalThis as unknown as { DOMException: unknown }).DOMException = DOMException;
})();
