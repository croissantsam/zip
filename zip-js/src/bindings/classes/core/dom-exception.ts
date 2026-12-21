export function DOMException(
  this: { message?: unknown; name?: unknown },
  message: unknown,
  name: unknown,
) {
  this.message = message === undefined ? '' : String(message);
  this.name = name === undefined ? 'Error' : String(name);
}

export function installDOMException(): void {
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException,
    writable: true,
    configurable: true,
  });

  var CODES = {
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
    QuotaExceededError: 22,
    TimeoutError: 23,
    InvalidNodeTypeError: 24,
    DataCloneError: 25,
  };
  Object.defineProperty(DOMException.prototype, 'code', {
    get: function (this: { name?: unknown }) {
      return (CODES as Record<string, number>)[this.name as string] || 0;
    },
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
    Object.defineProperty(DOMException.prototype, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
    });
    Object.defineProperty(DOMException, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
    });
  }
}
