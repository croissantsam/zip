(function () {
  'use strict';

  interface NodeRecord {
    nodeType: number;
    parentNode: NodeRecord | null;
    firstChild: NodeRecord | null;
    lastChild: NodeRecord | null;
    nextSibling: NodeRecord | null;
    previousSibling: NodeRecord | null;
    ownerDocument: NodeRecord | null;
    contentType?: unknown;
    childNodes: { length: number };
    namespaceURI?: string | null;
    __zipData?: unknown;
    __zipStored?: unknown;
    createTextNode(text: string): NodeRecord;
    createDocumentFragment(): NodeRecord;
    insertBefore(node: NodeRecord, reference: NodeRecord | null): NodeRecord;
    appendChild(node: NodeRecord): NodeRecord;
    removeChild(node: NodeRecord): NodeRecord;
    getAttributeNS?: (ns: string | null, name: string) => string | null;
    getAttribute?: (name: string) => string | null;
  }

  // Keeps the intrinsic string conversion for script completion values, even
  // after a page overwrites its `String` global.
  Object.defineProperty(globalThis, '__zipString', {
    value: String, writable: false, enumerable: false, configurable: false
  });

  function Node() { throw new TypeError('Illegal constructor'); }
  function CharacterData() { throw new TypeError('Illegal constructor'); }
  function Element() { throw new TypeError('Illegal constructor'); }
  function Comment(this: unknown, data: unknown) {
    if (!(this instanceof Comment)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('comment', data);
  }
  function Text(this: unknown, data: unknown) {
    if (!(this instanceof Text)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('text', data);
  }
  function DocumentFragment(this: unknown) {
    if (!(this instanceof DocumentFragment)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('fragment', undefined);
  }
  function NodeList() { throw new TypeError('Illegal constructor'); }

  // A node list keeps its nodes in a weak map, and `length` and `item` live on
  // the prototype as the standard puts them. A script that tampers with the
  // prototype then changes what `length` reports, which a case checks, and an
  // own-property walk sees the indices only.
  var staticNodes = new WeakMap<object, NodeRecord[]>();
  var liveHosts = new WeakMap<object, unknown>();
  var genericLiveNodes = new WeakMap<object, () => NodeRecord[]>();

  function listItem(list: unknown, index: unknown): NodeRecord | null {
    var nodes = staticNodes.get(list as object);
    if (nodes !== undefined) {
      var position = Number(index);
      if (!(position >= 0) || position % 1 !== 0 || position >= nodes.length) {
        return null;
      }
      return nodes[position]!;
    }
    var host = liveHosts.get(list as object);
    if (host !== undefined) {
      return (globalThis.__zipChildAt(host, Number(index)) as NodeRecord | null);
    }
    var items = genericLiveNodes.get(list as object);
    if (items !== undefined) {
      var nodes: NodeRecord[] | undefined = items();
      var position = Number(index);
      if (!(position >= 0) || position % 1 !== 0 || position >= nodes.length) {
        return null;
      }
      return nodes[position]!;
    }
    throw new TypeError('Illegal invocation');
  }

  Object.defineProperty(NodeList.prototype, 'length', {
    get: function (this: unknown) {
      var nodes = staticNodes.get(this as object);
      if (nodes !== undefined) {
        return nodes.length;
      }
      var host = liveHosts.get(this as object);
      if (host !== undefined) {
        return globalThis.__zipChildCount(host);
      }
      var items = genericLiveNodes.get(this as object);
      if (items !== undefined) {
        return items().length;
      }
      throw new TypeError('Illegal invocation');
    },
    enumerable: true, configurable: true
  });
  Object.defineProperty(NodeList.prototype, 'item', {
    value: function item(index: unknown) { return listItem(this, index); },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(NodeList.prototype, Symbol.toStringTag, {
    value: 'NodeList', configurable: true
  });

  function DOMException(this: { message?: unknown; name?: unknown }, message: unknown, name: unknown) {
    this.message = message === undefined ? '' : String(message);
    this.name = name === undefined ? 'Error' : String(name);
  }
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException, writable: true, configurable: true
  });

  var CODES = {
    IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4,
    InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8,
    NotSupportedError: 9, InUseAttributeError: 10, InvalidStateError: 11,
    SyntaxError: 12,
    InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15,
    TypeMismatchError: 17, SecurityError: 18, NetworkError: 19, AbortError: 20,
    QuotaExceededError: 22, TimeoutError: 23, InvalidNodeTypeError: 24,
    DataCloneError: 25
  };
  Object.defineProperty(DOMException.prototype, 'code', {
    get: function (this: { name?: unknown }) { return (CODES as Record<string, number>)[this.name as string] || 0; },
    configurable: true
  });

  // The legacy error constants. They are enumerable, as WebIDL makes every
  // constant, so a script that reads an exception with `for (var prop in e)`
  // finds the name of its code. `dom/common.js` of WPT reads them that way.
  var CONSTANTS = {
    INDEX_SIZE_ERR: 1, DOMSTRING_SIZE_ERR: 2, HIERARCHY_REQUEST_ERR: 3,
    WRONG_DOCUMENT_ERR: 4, INVALID_CHARACTER_ERR: 5, NO_DATA_ALLOWED_ERR: 6,
    NO_MODIFICATION_ALLOWED_ERR: 7, NOT_FOUND_ERR: 8, NOT_SUPPORTED_ERR: 9,
    INUSE_ATTRIBUTE_ERR: 10, INVALID_STATE_ERR: 11, SYNTAX_ERR: 12,
    INVALID_MODIFICATION_ERR: 13, NAMESPACE_ERR: 14, INVALID_ACCESS_ERR: 15,
    VALIDATION_ERR: 16, TYPE_MISMATCH_ERR: 17, SECURITY_ERR: 18, NETWORK_ERR: 19,
    ABORT_ERR: 20, URL_MISMATCH_ERR: 21, QUOTA_EXCEEDED_ERR: 22, TIMEOUT_ERR: 23,
    INVALID_NODE_TYPE_ERR: 24, DATA_CLONE_ERR: 25
  };
  for (var constant in CONSTANTS) {
    Object.defineProperty(DOMException.prototype, constant, {
      value: (CONSTANTS as Record<string, number>)[constant], enumerable: true
    });
    Object.defineProperty(DOMException, constant, {
      value: (CONSTANTS as Record<string, number>)[constant], enumerable: true
    });
  }

  CharacterData.prototype = Object.create(Node.prototype);
  Object.defineProperty(CharacterData.prototype, 'constructor', {
    value: CharacterData, writable: true, configurable: true
  });
  DocumentFragment.prototype = Object.create(Node.prototype);
  Object.defineProperty(DocumentFragment.prototype, 'constructor', {
    value: DocumentFragment, writable: true, configurable: true
  });
  // Every interface prototype carries its own name, so `Object.prototype`
  // `toString` and `assert_class_string` read the interface of a node.
  Object.defineProperty(Node.prototype, Symbol.toStringTag, {
    value: 'Node', configurable: true
  });
  Object.defineProperty(CharacterData.prototype, Symbol.toStringTag, {
    value: 'CharacterData', configurable: true
  });
  Object.defineProperty(DocumentFragment.prototype, Symbol.toStringTag, {
    value: 'DocumentFragment', configurable: true
  });

  // `NonElementParentNode.getElementById`: a fragment looks for the `id`
  // attribute in tree order, and an empty name finds nothing. A shadow root
  // inherits the method, because it is a fragment.
  function elementByIdIn(root: NodeRecord, id: string): NodeRecord | null {
    if (id === '') {
      return null;
    }
    var node = root.firstChild;
    while (node !== null) {
