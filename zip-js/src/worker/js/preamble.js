(function () {
    'use strict';
    if (globalThis.__zipWorkerRealm === true) {
        return;
    }
    globalThis.__zipWorkerRealm = true;
    globalThis.self = globalThis;
    if (typeof globalThis.console !== 'object' || globalThis.console === null) {
        globalThis.console = {
            log: function () { }, warn: function () { }, error: function () { }
        };
    }
    globalThis.navigator = { userAgent: 'Zip/0.1', platform: '', language: 'en' };
    globalThis.performance = { now: function () { return Date.now(); } };
    if (typeof globalThis.queueMicrotask !== 'function') {
        globalThis.queueMicrotask = function (callback) {
            Promise.resolve().then(callback);
        };
    }
    function DOMException(message, name) {
        if (!(this instanceof DOMException)) {
            return new DOMException(message, name);
        }
        var text = message === undefined ? '' : String(message);
        var error = new Error(text);
        Object.setPrototypeOf(error, DOMException.prototype);
        error.name = name === undefined ? 'Error' : String(name);
        return error;
    }
    DOMException.prototype = Object.create(Error.prototype);
    Object.defineProperty(DOMException.prototype, 'constructor', {
        value: DOMException, writable: true, configurable: true
    });
    ['IndexSizeError', 'HierarchyRequestError', 'WrongDocumentError',
        'InvalidCharacterError', 'NoModificationAllowedError', 'NotFoundError',
        'NotSupportedError', 'InUseAttributeError', 'InvalidStateError',
        'SyntaxError', 'InvalidModificationError', 'NamespaceError',
        'InvalidAccessError', 'TypeMismatchError', 'SecurityError',
        'NetworkError', 'AbortError', 'URLMismatchError', 'QuotaExceededError',
        'TimeoutError', 'InvalidNodeTypeError', 'DataCloneError'].forEach(function (name, index) {
        Object.defineProperty(DOMException, name, {
            value: index + 1, writable: false, enumerable: true, configurable: false
        });
        Object.defineProperty(DOMException.prototype, name, {
            value: index + 1, writable: false, enumerable: true, configurable: false
        });
    });
    globalThis.DOMException = DOMException;
})();
