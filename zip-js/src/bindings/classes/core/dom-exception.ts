// `DOMException` is a real `Error` with its state in internal slots: the
// prototype carries only getters, so an instance reports `name`, `message`
// and `code` through the prototype and `Error.isError` is true.
type DOMExceptionState = { message: string; name: string; code: number };

export function DOMException(
  this: unknown,
  message?: unknown,
  name?: unknown,
): Error {
  if (new.target === undefined) {
    throw new TypeError("Class constructor DOMException cannot be invoked without 'new'");
  }
  var text = message === undefined ? '' : String(message);
  var label = name === undefined ? 'Error' : String(name);
  var error = Reflect.construct(Error, [], new.target) as object;
  // `Error` writes an own `message` only when it gets one; keep the slot
  // empty so the prototype getter answers and the instance has no own key.
  try {
    delete (error as { message?: unknown }).message;
  } catch (ignored) {}
  STATES.set(error, { message: text, name: label, code: 0 });
  var code = CODES[label];
  if (code !== undefined) {
    STATES.set(error, { message: text, name: label, code: code });
  }
  return error as Error;
}

const CODES: Record<string, number> = {
  IndexSizeError: 1,
  HierarchyRequestError: 3,
  WrongDocumentError: 4,
  InvalidCharacterError: 5,
  NoModificationAllowedError: 7,
  NotFoundError: 8,
  NotSupportedError: 9,
  InUseAttributeError: 10,
  InvalidStateError: 11,
  SyntaxError: 12,
  InvalidModificationError: 13,
  NamespaceError: 14,
  InvalidAccessError: 15,
  TypeMismatchError: 17,
  SecurityError: 18,
  NetworkError: 19,
  AbortError: 20,
  URLMismatchError: 21,
  QuotaExceededError: 22,
  TimeoutError: 23,
  InvalidNodeTypeError: 24,
  DataCloneError: 25,
};

const STATES = new WeakMap<object, DOMExceptionState>();

function stateOf(value: unknown, name: string): DOMExceptionState {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError("Failed to execute '" + name + "' on 'DOMException': Illegal invocation");
  }
  var state = STATES.get(value as object);
  if (state === undefined) {
    throw new TypeError("Failed to execute '" + name + "' on 'DOMException': Illegal invocation");
  }
  return state;
}

export function installDOMException(): void {
  var target = DOMException as unknown as {
    prototype: unknown;
  };
  target.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException, 'prototype', {
    writable: false,
  });
  Object.defineProperty(target.prototype, 'constructor', {
    value: DOMException,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, Symbol.toStringTag, {
    value: 'DOMException',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'name', {
    get: function (this: unknown) {
      return stateOf(this, 'name').name;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'message', {
    get: function (this: unknown) {
      return stateOf(this, 'message').message;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'code', {
    get: function (this: unknown) {
      return stateOf(this, 'code').code;
    },
    enumerable: true,
    configurable: true,
  });

  // The legacy error constants. They are enumerable, as WebIDL makes every
  // constant, so a script that reads an exception with `for (var prop in e)`
  // finds the name of its code. `dom/common.js` of WPT reads them that way.
  var CONSTANTS = {
    INDEX_SIZE_ERR: 1,
    DOMSTRING_SIZE_ERR: 2,
    HIERARCHY_REQUEST_ERR: 3,
    WRONG_DOCUMENT_ERR: 4,
    INVALID_CHARACTER_ERR: 5,
    NO_DATA_ALLOWED_ERR: 6,
    NO_MODIFICATION_ALLOWED_ERR: 7,
    NOT_FOUND_ERR: 8,
    NOT_SUPPORTED_ERR: 9,
    INUSE_ATTRIBUTE_ERR: 10,
    INVALID_STATE_ERR: 11,
    SYNTAX_ERR: 12,
    INVALID_MODIFICATION_ERR: 13,
    NAMESPACE_ERR: 14,
    INVALID_ACCESS_ERR: 15,
    VALIDATION_ERR: 16,
    TYPE_MISMATCH_ERR: 17,
    SECURITY_ERR: 18,
    NETWORK_ERR: 19,
    ABORT_ERR: 20,
    URL_MISMATCH_ERR: 21,
    QUOTA_EXCEEDED_ERR: 22,
    TIMEOUT_ERR: 23,
    INVALID_NODE_TYPE_ERR: 24,
    DATA_CLONE_ERR: 25,
  };
  for (var constant in CONSTANTS) {
    Object.defineProperty(target.prototype, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
      writable: false,
      configurable: false,
    });
    Object.defineProperty(DOMException, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
}
