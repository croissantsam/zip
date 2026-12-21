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
    value: String,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function Node() {
    throw new TypeError('Illegal constructor');
  }
  function CharacterData() {
    throw new TypeError('Illegal constructor');
  }
  function Element() {
    throw new TypeError('Illegal constructor');
  }
  function Comment(this: unknown, data: unknown) {
    if (!(this instanceof Comment)) {
      throw new TypeError('Illegal constructor');
    }
    return globalThis.__zipConstructNode('comment', data);
  }
  function Text(this: unknown, data: unknown) {
    if (!(this instanceof Text)) {
      throw new TypeError('Illegal constructor');
    }
    return globalThis.__zipConstructNode('text', data);
  }
  function DocumentFragment(this: unknown) {
    if (!(this instanceof DocumentFragment)) {
      throw new TypeError('Illegal constructor');
    }
    return globalThis.__zipConstructNode('fragment', undefined);
  }
  function NodeList() {
    throw new TypeError('Illegal constructor');
  }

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
      return globalThis.__zipChildAt(host, Number(index)) as NodeRecord | null;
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
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(NodeList.prototype, 'item', {
    value: function item(index: unknown) {
      return listItem(this, index);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(NodeList.prototype, Symbol.toStringTag, {
    value: 'NodeList',
    configurable: true,
  });

  function DOMException(
    this: { message?: unknown; name?: unknown },
    message: unknown,
    name: unknown,
  ) {
    this.message = message === undefined ? '' : String(message);
    this.name = name === undefined ? 'Error' : String(name);
  }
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

  CharacterData.prototype = Object.create(Node.prototype);
  Object.defineProperty(CharacterData.prototype, 'constructor', {
    value: CharacterData,
    writable: true,
    configurable: true,
  });
  DocumentFragment.prototype = Object.create(Node.prototype);
  Object.defineProperty(DocumentFragment.prototype, 'constructor', {
    value: DocumentFragment,
    writable: true,
    configurable: true,
  });
  // Every interface prototype carries its own name, so `Object.prototype`
  // `toString` and `assert_class_string` read the interface of a node.
  Object.defineProperty(Node.prototype, Symbol.toStringTag, {
    value: 'Node',
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, Symbol.toStringTag, {
    value: 'CharacterData',
    configurable: true,
  });
  Object.defineProperty(DocumentFragment.prototype, Symbol.toStringTag, {
    value: 'DocumentFragment',
    configurable: true,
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
      if (node.nodeType === 1) {
        var found =
          typeof node.getAttributeNS === 'function'
            ? node.getAttributeNS!(null, 'id')
            : node.getAttribute!('id');
        if (found === id) {
          return node;
        }
      }
      if (node.firstChild !== null) {
        node = node.firstChild;
        continue;
      }
      while (node !== null && node !== root && node.nextSibling === null) {
        node = node.parentNode;
      }
      node = node === null || node === root ? null : node.nextSibling;
    }
    return null;
  }

  Object.defineProperty(DocumentFragment.prototype, 'getElementById', {
    value: function getElementById(id: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'getElementById': 1 argument required.");
      }
      return elementByIdIn(this, String(id));
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Element.prototype = Object.create(Node.prototype);
  Object.defineProperty(Element.prototype, 'constructor', {
    value: Element,
    writable: true,
    configurable: true,
  });
  // A parsed element keeps `Element.prototype`, so its class string asks the
  // interface of its local name. An element the creators adopted has the
  // interface prototype, whose own tag wins over this getter.
  Object.defineProperty(Element.prototype, Symbol.toStringTag, {
    get: function () {
      if (this === null || typeof this !== 'object') return 'Element';
      if (
        this.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
        this.namespaceURI !== 'http://www.w3.org/2000/svg'
      )
        return 'Element';
      var lookup = globalThis.__zipElementInterfaceConstructor;
      if (typeof lookup !== 'function') return 'Element';
      var found = (lookup as (value: unknown) => { name?: unknown } | null)(this);
      return found === null ? 'Element' : String(found.name);
    },
    configurable: true,
  });
  // The six child methods are unscopable, so a name in scope never hides them
  // inside a `with` block, as the DOM standard says. A case checks the table
  // and then calls the methods from an `onclick` attribute.
  var UNSCOPABLE = ['before', 'after', 'replaceWith', 'remove', 'prepend', 'append'];
  var unscopables = Object.create(null);
  for (var slot = 0; slot < UNSCOPABLE.length; slot++) {
    unscopables[UNSCOPABLE[slot]!] = true;
  }
  Object.defineProperty(Element.prototype, Symbol.unscopables, {
    value: Object.freeze(unscopables),
    configurable: true,
  });
  Comment.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Comment.prototype, 'constructor', {
    value: Comment,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Comment.prototype, Symbol.toStringTag, {
    value: 'Comment',
    configurable: true,
  });
  Text.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Text.prototype, 'constructor', {
    value: Text,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Text.prototype, Symbol.toStringTag, {
    value: 'Text',
    configurable: true,
  });
  // A CDATA section is character data with its own node type, and the standard
  // puts it below `Text`, so a section keeps `splitText` and the rest.
  function CDATASection() {
    throw new TypeError('Illegal constructor');
  }
  CDATASection.prototype = Object.create(Text.prototype);
  Object.defineProperty(CDATASection.prototype, 'constructor', {
    value: CDATASection,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CDATASection.prototype, Symbol.toStringTag, {
    value: 'CDATASection',
    configurable: true,
  });

  function rememberCharacterData(node: NodeRecord, text: unknown, stored: unknown): void {
    Object.defineProperty(node, '__zipData', {
      value: text,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(node, '__zipStored', {
      value: stored,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
  function characterData(node: NodeRecord): string {
    var stored: unknown = globalThis.__zipNodeRead(node, 'nodeValue');
    if (stored === undefined || stored === null) {
      stored = '';
    }
    if (Object.prototype.hasOwnProperty.call(node, '__zipData') && node.__zipStored === stored) {
      return node.__zipData as string;
    }
    rememberCharacterData(node, stored, stored);
    return stored as string;
  }
  function setCharacterData(node: NodeRecord, text: string): void {
    globalThis.__zipSetData(node, text);
    var stored: unknown = globalThis.__zipNodeRead(node, 'nodeValue');
    rememberCharacterData(
      node,
      text,
      stored === undefined || stored === null ? '' : (stored as string),
    );
  }
  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }
  function indexSizeError(): Error {
    return new (DOMException as unknown as new (message: string, name: string) => Error)(
      'The offset is larger than the data length.',
      'IndexSizeError',
    );
  }
  function editData(node: NodeRecord, offset: number, count: number, data: string): void {
    var text = characterData(node);
    if (offset > text.length) {
      throw indexSizeError();
    }
    var end = Math.min(offset + count, text.length);
    setCharacterData(node, text.substring(0, offset) + data + text.substring(end));
  }
  function requireArguments(name: string, required: number, given: number): void {
    if (given < required) {
      throw new TypeError(
        "Failed to execute '" +
          name +
          "': " +
          required +
          ' arguments required, but only ' +
          given +
          ' present.',
      );
    }
  }

  function staticList(nodes: NodeRecord[]): object {
    var list = Object.create(NodeList.prototype);
    for (var index = 0; index < nodes.length; index++) {
      Object.defineProperty(list, index, {
        value: nodes[index],
        writable: false,
        enumerable: true,
        configurable: true,
      });
    }
    staticNodes.set(list, nodes);
    return list;
  }

  var parentNodeMethods = {
    querySelector: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelector', 1, arguments.length);
      var found = globalThis.__zipQuerySelector(this, String(selector));
      return found === undefined ? null : found;
    },
    querySelectorAll: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelectorAll', 1, arguments.length);
      return staticList(globalThis.__zipQueryAll(this, String(selector)) as NodeRecord[]);
    },
    append: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), null);
    },
    prepend: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), this.firstChild);
    },
    // "Replace all with node within this": every child goes, then the one node
    // lands, under one mutation record. The host removes the children at once,
    // so an observer sees one record and not one per child.
    replaceChildren: function (this: NodeRecord) {
      var nodes = convertNodes(this, arguments);
      var node: NodeRecord | null = null;
      if (nodes.length === 1) {
        node = nodes[0]!;
      } else if (nodes.length > 1) {
        node = collectNodes(this, nodes);
      }
      globalThis.__zipReplaceAll(this, node);
    },
  };
  (globalThis as unknown as { __zipParentNode: unknown }).__zipParentNode = parentNodeMethods;
  var PARENT_NODE_NAMES = [
    'querySelector',
    'querySelectorAll',
    'append',
    'prepend',
    'replaceChildren',
  ];
  for (var parentName = 0; parentName < PARENT_NODE_NAMES.length; parentName++) {
    Object.defineProperty(Element.prototype, PARENT_NODE_NAMES[parentName]!, {
      value: (parentNodeMethods as Record<string, unknown>)[PARENT_NODE_NAMES[parentName]!],
      writable: true,
      configurable: true,
    });
  }

  // A document fragment is a ParentNode too. Its object is built by the host,
  // which copies only the names of its own table, and a clone or a shadow root
  // never goes through that copy, so the whole set belongs on the prototype.
  PARENT_NODE_NAMES.forEach(function (name: string) {
    Object.defineProperty(DocumentFragment.prototype, name, {
      value: (parentNodeMethods as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });

  // The position of an `insertAdjacent` call, checked before anything else.
  function adjacentPosition(position: unknown): string {
    var where = String(position).toLowerCase();
    if (
      where !== 'beforebegin' &&
      where !== 'afterbegin' &&
      where !== 'beforeend' &&
      where !== 'afterend'
    ) {
      throw new (DOMException as unknown as new (message: string, name: string) => Error)(
        "The value provided ('" +
          position +
          "') is not one of 'beforeBegin', " +
          "'afterBegin', 'beforeEnd', or 'afterEnd'.",
        'SyntaxError',
      );
    }
    return where;
  }

  // Inserts `node` at one of the four positions around `context`. An element
  // with no parent has nowhere to insert, so the call inserts nothing.
  function insertAdjacentNode(
    context: NodeRecord,
    where: string,
    node: NodeRecord,
  ): NodeRecord | null {
    var parent: NodeRecord | null | undefined;
    var reference: NodeRecord | null | undefined;
    if (where === 'beforebegin' || where === 'afterend') {
      parent = context.parentNode;
      if (parent === null || parent === undefined) {
        return null;
      }
      reference = where === 'beforebegin' ? context : context.nextSibling;
    } else {
      parent = context;
      reference = where === 'afterbegin' ? context.firstChild : null;
    }
    // The pre-insertion checks still apply, so a document parent refuses a
    // second element or a text node with a HierarchyRequestError.
    parent!.insertBefore(node, reference as NodeRecord | null);
    return node;
  }

  var elementMethods = {
    matches: function (this: NodeRecord, selector: unknown) {
      requireArguments('matches', 1, arguments.length);
      return globalThis.__zipMatches(this, String(selector)) === true;
    },
    insertAdjacentElement: function (this: NodeRecord, position: unknown, element: unknown) {
      requireArguments('insertAdjacentElement', 2, arguments.length);
      var where = adjacentPosition(position);
      if (!(element instanceof Element)) {
        throw new TypeError(
          "Failed to execute 'insertAdjacentElement': The provided value is " +
            "not of type 'Element'.",
        );
      }
      return insertAdjacentNode(this, where, element as NodeRecord);
    },
    insertAdjacentText: function (this: NodeRecord, position: unknown, data: unknown) {
      requireArguments('insertAdjacentText', 2, arguments.length);
      var where = adjacentPosition(position);
      insertAdjacentNode(this, where, documentOf(this).createTextNode(String(data)));
    },
    closest: function (this: NodeRecord, selector: unknown) {
      requireArguments('closest', 1, arguments.length);
      var found = globalThis.__zipClosest(this, String(selector));
      return found === undefined ? null : found;
    },
  };
  Object.defineProperty(Element.prototype, 'matches', {
    value: elementMethods.matches,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'webkitMatchesSelector', {
    value: elementMethods.matches,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'closest', {
    value: elementMethods.closest,
    writable: true,
    configurable: true,
  });
  ['insertAdjacentElement', 'insertAdjacentText'].forEach(function (name: string) {
    Object.defineProperty(Element.prototype, name, {
      value: (elementMethods as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });

  var DATA_GETTERS = ['data', 'nodeValue', 'textContent'];
  for (var index = 0; index < DATA_GETTERS.length; index++) {
    Object.defineProperty(CharacterData.prototype, DATA_GETTERS[index]!, {
      get: function (this: NodeRecord) {
        return characterData(this);
      },
      set: function (this: NodeRecord, value: unknown) {
        setCharacterData(this, value === null ? '' : String(value));
      },
      configurable: true,
    });
  }
  Object.defineProperty(CharacterData.prototype, 'length', {
    get: function (this: NodeRecord) {
      return characterData(this).length;
    },
    configurable: true,
  });

  Object.defineProperty(CharacterData.prototype, 'substringData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown) {
      requireArguments('substringData', 2, arguments.length);
      var text = characterData(this);
      var start = toUnsignedLong(offset);
      if (start > text.length) {
        throw indexSizeError();
      }
      var end = Math.min(start + toUnsignedLong(count), text.length);
      return text.substring(start, end);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'appendData', {
    value: function (this: NodeRecord, data: unknown) {
      requireArguments('appendData', 1, arguments.length);
      setCharacterData(this, characterData(this) + String(data));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'insertData', {
    value: function (this: NodeRecord, offset: unknown, data: unknown) {
      requireArguments('insertData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), 0, String(data));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'deleteData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown) {
      requireArguments('deleteData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), '');
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'replaceData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown, data: unknown) {
      requireArguments('replaceData', 3, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), String(data));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'hasChildNodes', {
    value: function () {
      return this.childNodes.length > 0;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () {
      return globalThis.document;
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'nodeValue', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'nodeValue');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'parentElement', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'parentElement');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'previousSibling', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'previousSibling');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'nextSibling', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'nextSibling');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'textContent', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'textContent');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function () {
      return globalThis.__zipNodeRead(this, 'isConnected');
    },
    configurable: true,
  });

  var childLists = new WeakMap();
  var listMethods = Object.create(null);
  listMethods.keys = Array.prototype.keys;
  listMethods.entries = Array.prototype.entries;
  listMethods.forEach = Array.prototype.forEach;
  if (Array.prototype.values) {
    listMethods.values = Array.prototype.values;
  }
  function childList(node: NodeRecord) {
    var existing = childLists.get(node);
    if (existing) {
      return existing;
    }
    var target = Object.create(NodeList.prototype);
    var list = new Proxy(target, {
      get: function (object, key) {
        if (key === 'length') {
          return globalThis.__zipChildCount(node);
        }
        if (key === 'item') {
          return NodeList.prototype.item;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var child = globalThis.__zipChildAt(node, Number(key));
          return child === null ? undefined : child;
        }
        if (key === Symbol.iterator) {
          return Array.prototype[Symbol.iterator];
        }
        if (listMethods[key] !== undefined) {
          return listMethods[key];
        }
        return object[key];
      },
      has: function (object, key) {
        if (key === 'length') {
          return true;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          return Number(key) < (globalThis.__zipChildCount(node) as number);
        }
        return key in object;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (key === 'length') {
          return {
            value: globalThis.__zipChildCount(node) as number,
            writable: false,
            enumerable: false,
            configurable: true,
          };
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var index = Number(key);
          if (index >= (globalThis.__zipChildCount(node) as number)) {
            return undefined;
          }
          return {
            value: globalThis.__zipChildAt(node, index),
            writable: false,
            enumerable: true,
            configurable: true,
          };
        }
        return Object.getOwnPropertyDescriptor(object, key);
      },
      ownKeys: function (object) {
        var count = globalThis.__zipChildCount(node) as number;
        var keys = [];
        for (var index = 0; index < count; index++) {
          keys.push(String(index));
        }
        return keys;
      },
    });
    liveHosts.set(list, node);
    childLists.set(node, list);
    return list;
  }
  Object.defineProperty(Node.prototype, 'childNodes', {
    get: function () {
      return childList(this);
    },
    configurable: true,
  });

  // A document is its own document: `ownerDocument` is null for one, and the
  // ParentNode methods of a document must still make text nodes and a fragment.
  function documentOf(node: NodeRecord): NodeRecord {
    return (node.nodeType === 9 ? node : node.ownerDocument) as NodeRecord;
  }

  function convertNodes(node: NodeRecord, args: ArrayLike<unknown>): NodeRecord[] {
    var nodes: NodeRecord[] = [];
    var document = documentOf(node);
    for (var index = 0; index < args.length; index++) {
      var value = args[index];
      // A node of another realm is still a node: `instanceof` compares the
      // prototypes of one realm, so it would turn a frame node into text.
      if (
        value !== null &&
        typeof value === 'object' &&
        typeof (value as { nodeType?: unknown }).nodeType === 'number'
      ) {
        nodes.push(value as NodeRecord);
      } else {
        nodes.push(document.createTextNode(String(value)));
      }
    }
    return nodes;
  }

  function nextNotIn(node: NodeRecord, nodes: NodeRecord[]): NodeRecord | null {
    var next = node.nextSibling;
    while (next && nodes.indexOf(next) !== -1) {
      next = next.nextSibling;
    }
    return next;
  }

  // "Convert nodes into a node": one node is itself, so a single node is
  // inserted before any move happens and a refused insert leaves the tree as
  // it was. Several nodes become one fragment, which pre-inserts as a whole, so
  // a document refuses a second element before anything lands.
  function collectNodes(parent: NodeRecord, nodes: NodeRecord[]): NodeRecord {
    var fragment = documentOf(parent).createDocumentFragment();
    for (var index = 0; index < nodes.length; index++) {
      fragment.appendChild(nodes[index]!);
    }
    return fragment;
  }

  function insertNodes(
    parent: NodeRecord,
    nodes: NodeRecord[],
    reference: NodeRecord | null | undefined,
  ): void {
    if (nodes.length === 0) {
      return;
    }
    var node = nodes.length === 1 ? nodes[0]! : collectNodes(parent, nodes);
    parent.insertBefore(node, reference as NodeRecord | null);
  }

  Object.defineProperty(Node.prototype, 'before', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nodes.indexOf(this) === -1 ? this : nextNotIn(this, nodes);
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'after', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      insertNodes(parent, nodes, nextNotIn(this, nodes));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'replaceWith', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nextNotIn(this, nodes);
      if (nodes.indexOf(this) === -1) {
        parent.removeChild(this);
      }
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true,
  });

  function xmlOwner(node: NodeRecord): boolean {
    var owner = node.ownerDocument;
    return (
      owner !== null &&
      owner !== undefined &&
      typeof owner.contentType === 'string' &&
      owner.contentType !== 'text/html'
    );
  }
  Object.defineProperty(Element.prototype, 'innerHTML', {
    get: function (this: NodeRecord) {
      return globalThis.__zipInnerHTML(this, xmlOwner(this));
    },
    set: function (this: NodeRecord, value: unknown) {
      globalThis.__zipSetInnerHTML(this, value === null ? '' : String(value), xmlOwner(this));
    },
    configurable: true,
  });

  Object.defineProperty(Element.prototype, 'outerHTML', {
    get: function (this: NodeRecord) {
      return globalThis.__zipOuterHTML(this, xmlOwner(this));
    },
    set: function (this: NodeRecord, value: unknown) {
      globalThis.__zipSetOuterHTML(this, value === null ? '' : String(value));
    },
    configurable: true,
  });

  var NODE_TYPES: [string, number][] = [
    ['ELEMENT_NODE', 1],
    ['ATTRIBUTE_NODE', 2],
    ['TEXT_NODE', 3],
    ['CDATA_SECTION_NODE', 4],
    ['ENTITY_REFERENCE_NODE', 5],
    ['ENTITY_NODE', 6],

    ['PROCESSING_INSTRUCTION_NODE', 7],
    ['COMMENT_NODE', 8],
    ['DOCUMENT_NODE', 9],
    ['DOCUMENT_TYPE_NODE', 10],
    ['DOCUMENT_FRAGMENT_NODE', 11],
    ['NOTATION_NODE', 12],
  ];
  var POSITIONS: [string, number][] = [
    ['DOCUMENT_POSITION_DISCONNECTED', 1],
    ['DOCUMENT_POSITION_PRECEDING', 2],
    ['DOCUMENT_POSITION_FOLLOWING', 4],
    ['DOCUMENT_POSITION_CONTAINS', 8],
    ['DOCUMENT_POSITION_CONTAINED_BY', 16],
    ['DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC', 32],
  ];
  function defineConstants(target: object, values: [string, number][]): void {
    for (var index = 0; index < values.length; index++) {
      Object.defineProperty(target, values[index]![0], {
        value: values[index]![1],
        writable: false,
        enumerable: true,
        configurable: false,
      });
    }
  }
  defineConstants(Node, NODE_TYPES);
  defineConstants(Node.prototype, NODE_TYPES);
  defineConstants(Node, POSITIONS);
  defineConstants(Node.prototype, POSITIONS);

  (globalThis as unknown as { Node: unknown }).Node = Node;
  (globalThis as unknown as { CharacterData: unknown }).CharacterData = CharacterData;
  (globalThis as unknown as { Element: unknown }).Element = Element;
  (globalThis as unknown as { Comment: unknown }).Comment = Comment;
  (globalThis as unknown as { Text: unknown }).Text = Text;
  (globalThis as unknown as { CDATASection: unknown }).CDATASection = CDATASection;
  (globalThis as unknown as { DocumentFragment: unknown }).DocumentFragment = DocumentFragment;
  var LIST_MEMBERS = ['keys', 'values', 'entries', 'forEach'];
  for (var member = 0; member < LIST_MEMBERS.length; member++) {
    if (
      (Array.prototype as unknown as Record<string, unknown>)[LIST_MEMBERS[member]!] === undefined
    ) {
      continue;
    }
    Object.defineProperty(NodeList.prototype, LIST_MEMBERS[member]!, {
      value: (Array.prototype as unknown as Record<string, unknown>)[LIST_MEMBERS[member]!],
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(NodeList.prototype, Symbol.iterator, {
    value: Array.prototype[Symbol.iterator],
    writable: true,
    enumerable: false,
    configurable: true,
  });
  // A live NodeList backed by an `items` function, such as the result of
  // `document.getElementsByName`. Every read walks `items()` again.
  (
    globalThis as unknown as { __zipLiveNodeList: (items: () => NodeRecord[]) => unknown }
  ).__zipLiveNodeList = function (items: () => NodeRecord[]) {
    function isIndex(key: unknown): boolean {
      return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
    }
    var target = Object.create(NodeList.prototype);
    var list = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') {
          return items().length;
        }
        if (key === 'item') {
          return NodeList.prototype.item;
        }
        if (isIndex(key)) {
          var nodes = items();
          var index = Number(key);
          return index < nodes.length ? nodes[index] : undefined;
        }
        if (key === Symbol.iterator) {
          return Array.prototype[Symbol.iterator];
        }
        if (listMethods[key] !== undefined) {
          return listMethods[key];
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item') {
          return true;
        }
        if (isIndex(key)) {
          return Number(key) < items().length;
        }
        return Reflect.has(object, key);
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (isIndex(key)) {
          var nodes = items();
          var index = Number(key);
          if (index >= nodes.length) {
            return undefined;
          }
          return { value: nodes[index], writable: false, enumerable: true, configurable: true };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      ownKeys: function (object) {
        var nodes = items();
        var keys = [];
        for (var index = 0; index < nodes.length; index++) {
          keys.push(String(index));
        }
        return keys;
      },
    });
    genericLiveNodes.set(list, items);
    return list;
  };
  (globalThis as unknown as { NodeList: unknown }).NodeList = NodeList;
  (globalThis as unknown as { DOMException: unknown }).DOMException = DOMException;
  (globalThis as unknown as { __zipPrototypes: unknown }).__zipPrototypes = {
    node: Node.prototype,
    element: Element.prototype,
    text: Text.prototype,
    cdata: CDATASection.prototype,
    comment: Comment.prototype,
    fragment: DocumentFragment.prototype,
    domException: DOMException.prototype,
  };
})();
