(function () {
  'use strict';

  var INDEX_LIMIT = 4294967295;
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

  interface AttrLike {
    __zipOwner?: unknown;
  }
  interface ElementLike extends Element {
    __zipOwner?: unknown;
  }
  interface AttrState {
    element: Element | null;
    name: string;
    value: string;
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }
  interface AttrInfo {
    name: string;
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }
  interface NameParts {
    localName: string;
    prefix: string | null;
    namespaceURI: string | null;
  }
  interface RealmBridge {
    __zipAttributeFor?: (element: unknown, row: unknown, delegated?: boolean) => AttrLike | null;
  }
  interface NamedMapTarget {
    __zipAttrMap?: boolean;
  }

  var STATE = new WeakMap<object, AttrState>();
  var OWNED = new WeakMap<object, Map<unknown, AttrLike>>();
  var MAPS = new WeakMap<object, object>();
  var ELEMENTS = new WeakMap<object, Element>();
  var ATTR_BRAND = new WeakSet<object>();
  var MAP_BRAND = new WeakSet<object>();
  type AttributeRow = [
    string,
    string,
    string | null | undefined,
    string,
    string | null | undefined,
  ];
  type AttributeRows = AttributeRow[];

  function rowsOf(element: Element): AttributeRows | null {
    var rows = globalThis.__zipAttributeList(element) as unknown as AttributeRows | null;
    return rows === null ? null : rows;
  }

  // An HTML document lowercases an attribute name; any other document keeps
  // the case it is given.
  function inHtmlDocument(node: Node): boolean {
    var doc = node.nodeType === 9 ? (node as Document) : node.ownerDocument;
    if (doc === null || doc === undefined || doc.documentElement === null) {
      return false;
    }
    return doc.documentElement.namespaceURI === XHTML_NS;
  }

  // The name methods lowercase their argument only for an element of the HTML
  // namespace inside an HTML document. A foreign element in an HTML document
  // keeps the case of its attribute names.
  function attributeName(element: Element, qualified: string): string {
    if (element.namespaceURI !== XHTML_NS) {
      return qualified;
    }
    return inHtmlDocument(element) ? qualified.toLowerCase() : qualified;
  }

  function requireElement(element: Element): AttributeRows {
    var rows = rowsOf(element);
    if (rows === null) {
      throw new TypeError('Illegal invocation');
    }
    return rows;
  }

  function checkName(name: unknown): string {
    var qualified = String(name);
    if (qualified === '') {
      throw new DOMException("The qualified name provided ('') is empty.", 'InvalidCharacterError');
    }
    return qualified;
  }

  // `createAttribute` checks its name against the attribute rule: every
  // character except a null, an ASCII whitespace, `/`, `>` and `=` is allowed.
  function checkNewAttributeName(name: unknown): string {
    var qualified = checkName(name);
    for (var index = 0; index < qualified.length; index++) {
      var code = qualified.charCodeAt(index);
      if (
        code === 0 ||
        code === 0x2f ||
        code === 0x3e ||
        code === 0x3d ||
        code === 9 ||
        code === 10 ||
        code === 12 ||
        code === 13 ||
        code === 32
      ) {
        throw new DOMException(
          "The qualified name provided ('" + qualified + "') contains an invalid character.",
          'InvalidCharacterError',
        );
      }
    }
    return qualified;
  }

  function isIndex(key: unknown): key is string {
    if (typeof key !== 'string') {
      return false;
    }
    var number = Number(key);
    if (!isFinite(number) || Math.floor(number) !== number) {
      return false;
    }
    if (number < 0 || number >= INDEX_LIMIT) {
      return false;
    }
    return String(number) === key;
  }

  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  // ----- Attr -----

  function Attr() {
    throw new TypeError('Illegal constructor');
  }
  // An attribute is a node: the suite checks `instanceof Node`, `cloneNode` and
  // `parentNode`. It has no place in the tree, so every accessor that reads one
  // says so here instead of reaching the store.
  Attr.prototype = Object.create(Node.prototype);
  Object.defineProperty(Attr.prototype, 'constructor', {
    value: Attr,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Attr.prototype, Symbol.toStringTag, {
    value: 'Attr',
    configurable: true,
  });

  function stateOf(attr: object): AttrState {
    var state = STATE.get(attr);
    if (!state) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  // The stored row of an attribute, found by its namespace and local name. A
  // lookup by qualified name alone answers the first of two attributes that
  // share a name in different namespaces, which is not the one the page holds.
  function rowOf(state: AttrState, rows: AttributeRows): AttributeRow | null {
    var local = state.localName;
    if (local === undefined) {
      return null;
    }
    var namespace =
      state.namespaceURI === null || state.namespaceURI === undefined
        ? ''
        : String(state.namespaceURI);
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      var rowNamespace = row[4] === null || row[4] === undefined ? '' : String(row[4]);
      if (row[1] === local && rowNamespace === namespace) {
        return row;
      }
    }
    return null;
  }

  function valueOf(attr: object): string {
    var state = stateOf(attr);
    if (state.element === null) {
      return state.value;
    }
    var row = rowOf(state, rowsOf(state.element) || []);
    if (row !== null) {
      return row[3];
    }
    var stored = globalThis.__zipAttributeGet(state.element, infoOf(attr).name, true);
    return stored === null ? '' : String(stored);
  }

  function setValue(attr: object, value: unknown): void {
    var state = stateOf(attr);
    var text = String(value);
    if (state.element === null) {
      state.value = text;
      return;
    }
    var row = rowOf(state, rowsOf(state.element) || []);
    if (row !== null) {
      var namespace = row[4] === null || row[4] === undefined ? '' : String(row[4]);
      globalThis.__zipAttributeSetNS(state.element, namespace, row[2], row[1], text);
      return;
    }
    globalThis.__zipAttributeSet(state.element, infoOf(attr).name, text);
  }

  // An attribute created by a namespace lookup holds only its local name, so
  // the stored row is found by the local name when the qualified name misses.
  // Splits a qualified name into its parts. `xmlns` and `xmlns:*` belong to the
  // XMLNS namespace even when the parser stored them without one, because the
  // XML namespaces rule says so and the suite checks it.
  function splitName(name: string): NameParts {
    if (name === 'xmlns') {
      return { localName: 'xmlns', prefix: null, namespaceURI: XMLNS_NS };
    }
    if (name.slice(0, 6) === 'xmlns:') {
      return { localName: name.slice(6), prefix: 'xmlns', namespaceURI: XMLNS_NS };
    }
    var colon = name.indexOf(':');
    if (colon === -1) {
      return { localName: name, prefix: null, namespaceURI: null };
    }
    return {
      localName: name.slice(colon + 1),
      prefix: name.slice(0, colon),
      namespaceURI: null,
    };
  }

  function infoOf(attr: object): AttrInfo {
    var state = stateOf(attr);
    if (state.element !== null) {
      var rows = rowsOf(state.element) || [];
      var exact = rowOf(state, rows);
      if (exact !== null) {
        return storedRow(exact);
      }
      var index;
      for (index = 0; index < rows.length; index++) {
        var row = rows[index]!;
        if (row[0] === state.name) {
          return storedRow(row);
        }
      }
      for (index = 0; index < rows.length; index++) {
        var row = rows[index]!;
        if (row[1] === state.name) {
          return storedRow(row);
        }
      }
    }
    // A detached attribute keeps the parts its copy recorded, so a clone of a
    // namespaced attribute stays namespaced.
    var parts = splitName(state.name);
    return {
      name: state.name,
      localName: state.localName === undefined ? parts.localName : state.localName,
      prefix: state.prefix === undefined ? parts.prefix : state.prefix,
      namespaceURI: state.namespaceURI === undefined ? parts.namespaceURI : state.namespaceURI,
    };
  }

  function storedRow(row: AttributeRow): AttrInfo {
    return {
      name: row[0],
      localName: row[1],
      prefix: row[2],
      namespaceURI: row[4],
    };
  }

  function accessor(
    target: object,
    name: PropertyKey,
    get: (this: ElementLike) => unknown,
    set?: (this: ElementLike, value: unknown) => void,
  ): void {
    var descriptor: PropertyDescriptor = { get: get, enumerable: true, configurable: true };
    if (set) {
      descriptor.set = set;
    }
    Object.defineProperty(target, name, descriptor);
  }

  function method(
    target: object,
    name: PropertyKey,
    value: (this: ElementLike, ...args: unknown[]) => unknown,
  ): void {
    Object.defineProperty(target, name, {
      value: value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  accessor(Attr.prototype, 'nodeType', function () {
    stateOf(this);
    return 2;
  });
  accessor(Attr.prototype, 'nodeName', function () {
    return infoOf(this).name;
  });
  accessor(Attr.prototype, 'name', function () {
    return infoOf(this).name;
  });
  accessor(Attr.prototype, 'localName', function () {
    return infoOf(this).localName;
  });
  accessor(Attr.prototype, 'prefix', function () {
    return infoOf(this).prefix;
  });
  accessor(Attr.prototype, 'namespaceURI', function () {
    return infoOf(this).namespaceURI;
  });
  accessor(Attr.prototype, 'specified', function () {
    stateOf(this);
    return true;
  });
  accessor(Attr.prototype, 'ownerElement', function () {
    return stateOf(this).element;
  });
  // An attribute is not in the node tree, so it has no root to walk to. The
  // document that made it is noted on the wrapper, and the page document is the
  // fallback, as in `documentOf` of `bindings::document`.
  function ownerOf(attr: AttrLike): Document | AttrLike['__zipOwner'] {
    var state = stateOf(attr);
    // An attribute belongs to the node document of its element, also after an
    // adoption moved the element into another document.
    if (state.element !== null && state.element !== undefined) {
      var doc = state.element.ownerDocument;
      if (doc !== null && doc !== undefined) {
        return doc;
      }
    }
    return attr.__zipOwner === undefined ? globalThis.document : attr.__zipOwner;
  }
  accessor(Attr.prototype, 'ownerDocument', function (this: AttrLike) {
    return ownerOf(this);
  });
  accessor(Attr.prototype, 'baseURI', function () {
    var doc = ownerOf(this) as Document | null | undefined;
    return doc === null || doc === undefined ? null : doc.URL;
  });
  accessor(
    Attr.prototype,
    'value',
    function () {
      return valueOf(this);
    },
    function (value) {
      setValue(this, value);
    },
  );
  accessor(
    Attr.prototype,
    'nodeValue',
    function () {
      return valueOf(this);
    },
    function (value) {
      setValue(this, value);
    },
  );
  accessor(
    Attr.prototype,
    'textContent',
    function () {
      return valueOf(this);
    },
    function (value) {
      setValue(this, value);
    },
  );

  // An attribute has no parent and no child: it is not in the tree.
  accessor(Attr.prototype, 'parentNode', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'parentElement', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'firstChild', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'lastChild', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'previousSibling', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'nextSibling', function () {
    stateOf(this);
    return null;
  });
  accessor(Attr.prototype, 'childNodes', function () {
    stateOf(this);
    return [];
  });

  method(Attr.prototype, 'hasChildNodes', function () {
    stateOf(this);
    return false;
  });
  method(Attr.prototype, 'isSameNode', function (other) {
    return this === other;
  });
  method(Attr.prototype, 'normalize', function () {
    stateOf(this);
  });

  // Copies the attribute without its element: name, value and namespace stay.
  method(Attr.prototype, 'cloneNode', function () {
    var info = infoOf(this);
    var copy = Object.create(Attr.prototype);
    STATE.set(copy, {
      element: null,
      name: info.name,
      value: valueOf(this),
      localName: info.localName,
      prefix: info.prefix,
      namespaceURI: info.namespaceURI,
    });
    ATTR_BRAND.add(copy);
    if (this.__zipOwner !== undefined) {
      copy.__zipOwner = this.__zipOwner;
    }
    return copy;
  });

  method(Attr.prototype, 'isEqualNode', function (other) {
    if (other === null || other === undefined) {
      return false;
    }
    if (!ATTR_BRAND.has(this) || !ATTR_BRAND.has(other)) {
      return false;
    }
    var mine = infoOf(this);
    var theirs = infoOf(other);
    return (
      mine.name === theirs.name &&
      mine.prefix === theirs.prefix &&
      mine.namespaceURI === theirs.namespaceURI &&
      valueOf(this) === valueOf(other)
    );
  });

  // A node write on an attribute is refused, as the DOM standard says.
  method(Attr.prototype, 'appendChild', function () {
    stateOf(this);
    throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
  });
  method(Attr.prototype, 'insertBefore', function () {
    stateOf(this);
    throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
  });
  method(Attr.prototype, 'removeChild', function () {
    stateOf(this);
    throw new DOMException('An attribute has no children.', 'NotFoundError');
  });
  method(Attr.prototype, 'replaceChild', function () {
    stateOf(this);
    throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
  });

  function ownedMap(element: Element): Map<unknown, AttrLike> {
    var map = OWNED.get(element);
    if (!map) {
      map = new Map<unknown, AttrLike>();
      OWNED.set(element, map);
    }
    return map;
  }

  // The identity of an `Attr` is its stored attribute: one namespace and one
  // local name. The qualified name is not enough, because an element can hold
  // "attr" in two namespaces at once, and each one is a node of its own.
  function identityKey(row: readonly unknown[]): string {
    var namespace = row[4] === null || row[4] === undefined || row[4] === '' ? '' : String(row[4]);
    return namespace + '\u0000' + String(row[1]);
  }

  // The global object of another realm, found through the `Document` class of
  // that realm. A `null` answer keeps the current realm.
  function realmGlobalOf(object: object): object | null {
    try {
      var target = object as {
        constructor?: { constructor?: (source: string) => () => unknown } | null | undefined;
      };
      var constructors = target.constructor;
      if (constructors === null || constructors === undefined) {
        return null;
      }
      var ctor = constructors.constructor;
      if (typeof ctor !== 'function') {
        return null;
      }
      var realm = ctor('return this')();
      return realm === null || realm === undefined ? null : (realm as object);
    } catch (error) {
      return null;
    }
  }

  // The realm of each attribute, noted when the attribute is written. It
  // sits on the element object under a shared symbol, so every realm reads
  // the same map.
  var ATTR_REALM_KEY = Symbol.for('zip.attributeRealms');

  function realmMapOf(element: Element): Map<unknown, unknown> | null {
    var holder = element as unknown as Record<symbol, Map<unknown, unknown> | undefined>;
    var map = holder[ATTR_REALM_KEY];
    if (map === undefined || map === null) {
      map = new Map<unknown, unknown>();
      try {
        Object.defineProperty(element, ATTR_REALM_KEY, {
          value: map,
          writable: true,
          configurable: true,
        });
      } catch (error) {
        return null;
      }
    }
    return map;
  }

  (globalThis as unknown as { __zipNoteAttributeRealm: unknown }).__zipNoteAttributeRealm =
    function (element: Element, namespace: unknown, local: unknown, realm: unknown) {
      if (realm === null || realm === undefined) {
        return;
      }
      var map = realmMapOf(element);
      if (map === null) {
        return;
      }
      var uri = namespace === null || namespace === undefined ? '' : String(namespace);
      map.set(uri + '\u0000' + String(local), realm);
    };

  function attributeFor(element: Element, row: AttributeRow, delegated?: boolean): AttrLike | null {
    // An attribute takes the realm of the node document of its element when
    // it is added, also after an adoption moved the element.
    if (delegated !== true) {
      var mapRealms = (element as unknown as Record<symbol, Map<unknown, unknown> | undefined>)[
        ATTR_REALM_KEY
      ];
      if (mapRealms !== undefined && mapRealms !== null) {
        var addedRealm = mapRealms.get(identityKey(row)) as unknown as
          | RealmBridge
          | null
          | undefined;
        if (
          addedRealm !== null &&
          addedRealm !== undefined &&
          typeof addedRealm.__zipAttributeFor === 'function'
        ) {
          return addedRealm.__zipAttributeFor(element, row, true);
        }
      }
      var ownerDocument = element.ownerDocument;
      if (
        ownerDocument !== null &&
        ownerDocument !== undefined &&
        typeof globalThis.__zipRealmGlobalOfDocument === 'function'
      ) {
        var ownerRealm = globalThis.__zipRealmGlobalOfDocument(ownerDocument) as unknown as
          | RealmBridge
          | null
          | undefined;
        if (
          ownerRealm !== null &&
          ownerRealm !== undefined &&
          typeof ownerRealm.__zipAttributeFor === 'function'
        ) {
          return ownerRealm.__zipAttributeFor(element, row, true);
        }
      }
    }
    var map = ownedMap(element);
    var key = identityKey(row);
    var existing = map.get(key);
    if (existing) {
      return existing;
    }
    var attr = Object.create(Attr.prototype) as AttrLike;
    // The namespace and the local name stay with the wrapper, so two
    // attributes of one qualified name keep their own parts.
    STATE.set(attr, {
      element: element,
      name: row[0],
      value: '',
      localName: row[1],
      prefix: row[2],
      namespaceURI: row[4],
    });
    ATTR_BRAND.add(attr);
    attr.__zipOwner = element.ownerDocument;
    map.set(key, attr);
    return attr;
  }

  // The attribute that a removal takes away leaves the cache before the store
  // write, so it can read its value one last time. The node itself survives: an
  // `Attr` the page still holds keeps its value and loses its owner, so
  // `ownerElement` reads null afterwards.
  function surrender(element: Element, qualified: string): void {
    var map = OWNED.get(element);
    if (!map) {
      return;
    }
    var wanted = qualified.toLowerCase();
    var found: { attr: AttrLike; key: unknown } | null = null;
    map.forEach(function (attr: AttrLike, key: unknown) {
      if (found !== null) {
        return;
      }
      var state = STATE.get(attr);
      if (state !== undefined && String(state.name).toLowerCase() === wanted) {
        found = { attr: attr, key: key };
      }
    });
    var hit = found as { attr: AttrLike; key: unknown } | null;
    if (hit === null) {
      return;
    }
    var state = STATE.get(hit.attr);
    if (state === undefined) {
      return;
    }
    state.value = valueOf(hit.attr);
    state.element = null;
    map.delete(hit.key);
  }

  function findAttribute(
    element: Element,
    rows: AttributeRows,
    qualified: string,
    exact: boolean,
  ): AttrLike | null {
    var wanted = exact ? qualified : qualified.toLowerCase();
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      var name = exact ? row[0] : row[0].toLowerCase();
      if (name === wanted) {
        return attributeFor(element, row);
      }
    }
    return null;
  }

  // `setAttributeNode` replaces the attribute with the same qualified name, and
  // the new attribute keeps its own namespace, prefix and value. A plain
  // attribute whose name holds a colon therefore replaces a namespaced one, and
  // does not join its namespace.
  function adopt(element: Element, attr: unknown): AttrLike | null {
    if (!ATTR_BRAND.has(attr as object)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr as object);
    if (state.element !== null && state.element !== element) {
      throw new DOMException(
        'The attribute is already in use by another element.',
        'InUseAttributeError',
      );
    }
    var info = infoOf(attr as object);
    var namespace =
      info.namespaceURI === null || info.namespaceURI === undefined ? '' : info.namespaceURI;
    // The attribute it replaces is the one of the same namespace and local
    // name, compared exactly: `FOOBAR` and `foobar` are two attributes.
    var previous = globalThis.__zipAttributeNodeNS(
      element,
      namespace,
      info.localName,
    ) as unknown as AttrLike | null;
    if (previous === attr) {
      return attr as AttrLike;
    }
    var previousValue = previous === null ? null : valueOf(previous);
    globalThis.__zipAttributeSetNode(
      element,
      info.localName,
      info.prefix,
      namespace,
      valueOf(attr as object),
    );
    state.element = element;
    state.value = '';
    // The attribute belongs to the document of its new element.
    (attr as AttrLike).__zipOwner = element.ownerDocument;
    ownedMap(element).set(
      identityKey([info.name, info.localName, info.prefix, '', namespace]),
      attr as AttrLike,
    );
    if (previous !== null) {
      var previousState = stateOf(previous);
      previousState.element = null;
      previousState.value = previousValue as string;
    }
    return previous;
  }

  // `setAttributeNodeNS` finds the old attribute by namespace and local name,
  // and leaves the new one in its place, so the order of the list does not
  // change and a later lookup by qualified name finds what it found before.
  function adoptNS(element: Element, attr: unknown): AttrLike | null {
    if (!ATTR_BRAND.has(attr as object)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr as object);
    if (state.element !== null && state.element !== element) {
      throw new DOMException(
        'The attribute is already in use by another element.',
        'InUseAttributeError',
      );
    }
    var info = infoOf(attr as object);
    var namespace =
      info.namespaceURI === null || info.namespaceURI === undefined ? '' : info.namespaceURI;
    var previous = globalThis.__zipAttributeNodeNS(
      element,
      namespace,
      info.localName,
    ) as unknown as AttrLike | null;
    if (previous === attr) {
      return attr as AttrLike;
    }
    var value = valueOf(attr as object);
    var previousValue = previous === null ? null : valueOf(previous);
    globalThis.__zipAttributeSetNS(element, namespace, info.prefix, info.localName, value);
    state.element = element;
    state.value = '';
    // The attribute belongs to the document of its new element.
    (attr as AttrLike).__zipOwner = element.ownerDocument;
    ownedMap(element).set(
      identityKey([info.name, info.localName, info.prefix, '', namespace]),
      attr as AttrLike,
    );
    if (previous !== null) {
      // The replaced attribute keeps its value and loses its element, so it can
      // join another element later.
      var previousState = stateOf(previous);
      previousState.element = null;
      previousState.value = previousValue as string;
    }
    return previous;
  }

  function detach(element: Element, attr: unknown): AttrLike {
    if (!ATTR_BRAND.has(attr as object)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr as object);
    if (state.element !== element) {
      throw new DOMException('The attribute is not an attribute of this element.', 'NotFoundError');
    }
    var value = valueOf(attr as object);
    globalThis.__zipAttributeRemove(element, state.name);
    ownedMap(element).delete(
      identityKey([
        state.name,
        infoOf(attr as object).localName,
        infoOf(attr as object).prefix,
        '',
        infoOf(attr as object).namespaceURI || '',
      ]),
    );
    state.element = null;
    state.value = value;
    return attr as AttrLike;
  }

  // ----- NamedNodeMap -----

  function NamedNodeMap() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(NamedNodeMap.prototype, 'constructor', {
    value: NamedNodeMap,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(NamedNodeMap.prototype, Symbol.toStringTag, {
    value: 'NamedNodeMap',
    configurable: true,
  });

  function mapElement(map: object): Element {
    var element = ELEMENTS.get(map);
    if (!element) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  function mapRows(map: object): AttributeRows {
    return requireElement(mapElement(map));
  }

  method(NamedNodeMap.prototype, 'item', function (this: ElementLike, index: unknown) {
    var rows = mapRows(this);
    var position = toUnsignedLong(index);
    if (position >= rows.length) {
      return null;
    }
    return attributeFor(mapElement(this), rows[position]!);
  });

  method(NamedNodeMap.prototype, 'getNamedItem', function (this: ElementLike, name: unknown) {
    var element = mapElement(this);
    return findAttribute(
      element,
      requireElement(element),
      attributeName(element, String(name)),
      true,
    );
  });

  method(
    NamedNodeMap.prototype,
    'getNamedItemNS',
    function (this: ElementLike, namespace: unknown, localName: unknown) {
      var element = mapElement(this);
      if (namespace === null || namespace === '') {
        return findAttribute(element, requireElement(element), String(localName), true);
      }
      return null;
    },
  );

  method(NamedNodeMap.prototype, 'setNamedItem', function (this: ElementLike, attr: unknown) {
    return adopt(mapElement(this), attr);
  });

  method(NamedNodeMap.prototype, 'setNamedItemNS', function (this: ElementLike, attr: unknown) {
    return adoptNS(mapElement(this), attr);
  });

  function removeNamed(map: object, namespace: unknown, localName: unknown, namespaced: boolean) {
    var element = mapElement(map);
    var rows = requireElement(element);
    var attribute = namespaced
      ? (
          NamedNodeMap.prototype as {
            getNamedItemNS: (
              this: object,
              namespace: unknown,
              localName: unknown,
            ) => AttrLike | null;
          }
        ).getNamedItemNS.call(map, namespace, localName)
      : findAttribute(element, rows, attributeName(element, String(localName)), true);
    if (attribute === null) {
      throw new DOMException('No attribute with that name is present.', 'NotFoundError');
    }
    var state = stateOf(attribute);
    var value = valueOf(attribute);
    globalThis.__zipAttributeRemove(element, state.name);
    state.element = null;
    state.value = value;
    ownedMap(element).delete(
      identityKey([
        state.name,
        infoOf(attribute).localName,
        infoOf(attribute).prefix,
        '',
        infoOf(attribute).namespaceURI || '',
      ]),
    );
    return attribute;
  }

  method(NamedNodeMap.prototype, 'removeNamedItem', function (this: ElementLike, name: unknown) {
    return removeNamed(this, null, name, false);
  });

  method(
    NamedNodeMap.prototype,
    'removeNamedItemNS',
    function (this: ElementLike, namespace: unknown, localName: unknown) {
      return removeNamed(this, namespace, localName, true);
    },
  );

  method(
    NamedNodeMap.prototype,
    'forEach',
    function (this: ElementLike, callback: unknown, thisArg: unknown) {
      if (typeof callback !== 'function') {
        throw new TypeError('The callback is not a function.');
      }
      var rows = mapRows(this);
      var element = mapElement(this);
      for (var index = 0; index < rows.length; index++) {
        callback.call(thisArg, attributeFor(element, rows[index]!), index, this);
      }
    },
  );

  method(NamedNodeMap.prototype, Symbol.iterator, function (this: ElementLike) {
    var items: AttrLike[] = [];
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      items.push(attributeFor(element, rows[index]!)!);
    }
    return items[Symbol.iterator]();
  });

  accessor(NamedNodeMap.prototype, 'length', function (this: ElementLike) {
    return mapRows(this).length;
  });

  var mapHandler: ProxyHandler<object> = {
    get: function (target: object, key: PropertyKey, receiver: object) {
      if (key === 'length') {
        return mapRows(receiver).length;
      }
      var rows = mapRows(receiver);
      if (isIndex(key)) {
        var position = Number(key);
        if (position >= rows.length) {
          return undefined;
        }
        return attributeFor(mapElement(receiver), rows[position]!);
      }
      if (typeof key === 'string') {
        if (Reflect.getOwnPropertyDescriptor(target, key) || key in NamedNodeMap.prototype) {
          return Reflect.get(target, key, receiver);
        }
        var found = findAttribute(mapElement(receiver), rows, key, false);
        if (found !== null) {
          return found;
        }
      }
      return Reflect.get(target, key, receiver);
    },
    has: function (target: object, key: PropertyKey) {
      if (key === 'length' || isIndex(key)) {
        return true;
      }
      if (typeof key === 'string' && supportedKey(target, key)) {
        return true;
      }
      return Reflect.has(target, key);
    },
    set: function (target: object, key: PropertyKey, value: unknown, receiver: object) {
      if (receiver === proxyOf(target) && supportedKey(target, key)) {
        return false;
      }
      return Reflect.set(target, key, value);
    },
    deleteProperty: function (target: object, key: PropertyKey) {
      return !supportedKey(target, key) && Reflect.deleteProperty(target, key);
    },
    ownKeys: function (target: object) {
      return supportedKeys(target);
    },
    getOwnPropertyDescriptor: function (target: object, key: PropertyKey) {
      if (!supportedKey(target, key) && !isIndexKey(target, key)) {
        return Reflect.getOwnPropertyDescriptor(target, key);
      }
      var element = ELEMENTS.get(target);
      var rows = element === undefined ? [] : requireElement(element);
      if (isIndex(key)) {
        var position = Number(key);
        if (position >= rows.length) {
          return undefined;
        }
        return {
          value: attributeFor(element!, rows[position]!),
          writable: false,
          enumerable: true,
          configurable: true,
        };
      }
      var found = findAttribute(element!, rows, key as unknown as string, false);
      if (found === null) {
        return undefined;
      }
      return { value: found, writable: false, enumerable: false, configurable: true };
    },
  };

  function proxyOf(target: object): object | null {
    var element = ELEMENTS.get(target);
    return element === undefined ? null : (MAPS.get(element) ?? null);
  }

  function isIndexKey(target: object, key: PropertyKey): boolean {
    if (!isIndex(key)) {
      return false;
    }
    var element = ELEMENTS.get(target);
    return element !== undefined && Number(key) < requireElement(element).length;
  }

  // The names the map answers: the qualified name of each attribute. An HTML
  // element in an HTML document answers only the names that are all lowercase,
  // because its stored names were lowercased; any other element answers every
  // name as it stands. Matching the list keeps `ownKeys`, `has` and
  // `getOwnPropertyDescriptor` in step, as a proxy needs.
  function nameKeys(element: Element): string[] {
    var rows = requireElement(element);
    var lowerOnly = element.namespaceURI === XHTML_NS && inHtmlDocument(element);
    var names: string[] = [];
    for (var index = 0; index < rows.length; index++) {
      var name = String(rows[index]![0]);
      if (lowerOnly && name !== name.toLowerCase()) {
        continue;
      }
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    }
    return names;
  }

  function supportedKey(target: object, key: PropertyKey): boolean {
    if (isIndexKey(target, key)) {
      return true;
    }
    if (typeof key !== 'string' || key === '') {
      return false;
    }
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      return false;
    }
    return nameKeys(element).indexOf(key) !== -1;
  }

  function supportedKeys(target: object): string[] {
    var keys: string[] = [];
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      return Reflect.ownKeys(target) as string[];
    }
    var rows = requireElement(element);
    for (var index = 0; index < rows.length; index++) {
      keys.push(String(index));
    }
    var names = nameKeys(element);
    for (index = 0; index < names.length; index++) {
      var name = names[index]!;
      if (keys.indexOf(name) === -1) {
        keys.push(name);
      }
    }
    var extra = Reflect.ownKeys(target);
    for (index = 0; index < extra.length; index++) {
      var extraKey = extra[index]!;
      if (typeof extraKey === 'string' && keys.indexOf(extraKey) === -1) {
        keys.push(extraKey);
      }
    }
    return keys;
  }

  function namedMap(element: Element): object {
    var existing = MAPS.get(element);
    if (existing) {
      return existing;
    }
    var target = Object.create(NamedNodeMap.prototype) as object;
    var proxy = new Proxy(target, mapHandler);
    MAPS.set(element, proxy);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    MAP_BRAND.add(proxy);
    return proxy;
  }

  // ----- Element -----

  var elementProto = Element.prototype;

  accessor(elementProto, 'attributes', function () {
    requireElement(this);
    return namedMap(this);
  });

  method(elementProto, 'hasAttribute', function (name) {
    var qualified = attributeName(this, checkName(name));
    requireElement(this);
    return globalThis.__zipAttributeGet(this, qualified, true) !== null;
  });

  method(elementProto, 'hasAttributes', function () {
    return requireElement(this).length > 0;
  });

  method(elementProto, 'getAttributeNames', function () {
    return requireElement(this).map(function (row: AttributeRow) {
      return row[0];
    });
  });

  method(elementProto, 'getAttributeNode', function (name) {
    var qualified = String(name);
    if (qualified === '') {
      return null;
    }
    var rows = requireElement(this);
    return findAttribute(this, rows, attributeName(this, qualified), true);
  });

  method(elementProto, 'setAttributeNode', function (attr) {
    requireElement(this);
    return adopt(this, attr);
  });

  method(elementProto, 'setAttributeNodeNS', function (attr) {
    requireElement(this);
    return adoptNS(this, attr);
  });

  method(elementProto, 'removeAttributeNode', function (attr) {
    requireElement(this);
    return detach(this, attr);
  });

  method(elementProto, 'removeAttribute', function (name) {
    var qualified = attributeName(this, checkName(name));
    requireElement(this);
    surrender(this, qualified);
    globalThis.__zipAttributeRemove(this, qualified);
  });

  // `toggleAttribute` looks at the qualified name over the whole attribute
  // list, namespaces included, so it removes the first attribute whose name
  // matches even when that attribute is in a namespace. The name is checked
  // before `force` decides anything, so an invalid name throws every time.
  method(elementProto, 'toggleAttribute', function (qualifiedName, force) {
    var qualified = attributeName(this, checkNewAttributeName(qualifiedName));
    var rows = requireElement(this);
    var stored: string | null = null;
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      if (row[0] === qualified) {
        stored = row[0];
        break;
      }
    }
    var present = stored !== null;
    if (force === undefined) {
      if (present) {
        surrender(this, stored!);
        globalThis.__zipAttributeRemove(this, stored!);
        return false;
      }
      globalThis.__zipAttributeSet(this, qualified, '');
      return true;
    }
    if (force) {
      if (!present) {
        globalThis.__zipAttributeSet(this, qualified, '');
      }
      return true;
    }
    if (present) {
      surrender(this, stored!);
      globalThis.__zipAttributeRemove(this, stored!);
    }
    return false;
  });

  (globalThis as unknown as { Attr: unknown }).Attr = Attr;
  (globalThis as unknown as { NamedNodeMap: unknown }).NamedNodeMap = NamedNodeMap;
  // Returns the `Attr` of the stored attribute with `namespace` and `local`,
  // or null. The local name compares exactly, because a namespaced attribute
  // keeps its case.

  (globalThis as unknown as { __zipAttributeNodeNS: unknown }).__zipAttributeNodeNS = function (
    element: Element,
    namespace: unknown,
    local: unknown,
  ) {
    var rows = requireElement(element);
    var wanted =
      namespace === null || namespace === undefined || namespace === '' ? null : String(namespace);
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      var stored = row[4] === '' ? null : row[4];
      if (row[1] === String(local) && stored === wanted) {
        return attributeFor(element, row);
      }
    }
    return null;
  };

  // An HTML document without its own element is still an HTML document: the
  // content type says so, and `inHtmlDocument` reads the tree, which is empty.
  function isHtmlDocument(doc: unknown): boolean {
    if (doc === null || doc === undefined) {
      return false;
    }
    var value = doc as { nodeType?: unknown; contentType?: unknown };
    return value.nodeType === 9 && value.contentType === 'text/html';
  }

  function documentOfCall(receiver: unknown): Document {
    if (
      receiver !== null &&
      receiver !== undefined &&
      (receiver as { nodeType?: unknown }).nodeType === 9
    ) {
      return receiver as Document;
    }
    return globalThis.document;
  }

  function detached(info: {
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }): AttrLike {
    var attr = Object.create(Attr.prototype) as AttrLike;
    STATE.set(attr, {
      element: null,
      name:
        info.prefix === null ? String(info.localName) : info.prefix + ':' + String(info.localName),
      value: '',
      localName: info.localName,
      prefix: info.prefix,
      namespaceURI: info.namespaceURI,
    });
    ATTR_BRAND.add(attr);
    return attr;
  }

  // `createAttribute` takes the name as it stands: it splits nothing and
  // applies no namespace rule, so `:` stays a local name.
  (globalThis as unknown as { __zipCreateAttribute: unknown }).__zipCreateAttribute = function (
    this: unknown,
    name: unknown,
  ) {
    var qualified = checkNewAttributeName(name);
    if (isHtmlDocument(documentOfCall(this))) {
      qualified = qualified.toLowerCase();
    }
    return detached({ localName: qualified, prefix: null, namespaceURI: null });
  };

  // A qualified name is checked against its namespace before the parts are
  // stored, so a bad name or a prefix without a namespace throws here.
  (globalThis as unknown as { __zipCreateAttributeNS: unknown }).__zipCreateAttributeNS = function (
    this: unknown,
    namespace: unknown,
    qualifiedName: unknown,
  ) {
    var uri = namespace === null || namespace === undefined ? '' : String(namespace);
    var document_ = documentOfCall(this);
    var parts = globalThis.__zipQualifiedNameParts(uri, String(qualifiedName)) as unknown as [
      string,
      string | null,
      string | null,
    ];
    var local = parts[0];
    var prefix = parts[1];
    var nameNamespace = parts[2];
    if (prefix === null && nameNamespace === XHTML_NS && isHtmlDocument(document_)) {
      local = local.toLowerCase();
    }
    return detached({ localName: local, prefix: prefix, namespaceURI: nameNamespace });
  };

  // `document.importNode` refuses an attribute, because an attribute has no
  // identifier in the store. Its copy is a clone of the attribute.
  (globalThis as unknown as { __zipWrapImportNode: unknown }).__zipWrapImportNode =
    function (document_: {
      importNode: (this: unknown, node: unknown, options?: unknown) => unknown;
    }) {
      var host = document_.importNode;
      document_.importNode = function importNode(this: unknown, node: unknown, options?: unknown) {
        if (node !== null && typeof node === 'object' && ATTR_BRAND.has(node)) {
          return (node as { cloneNode(): unknown }).cloneNode();
        }
        return host.call(this, node, options);
      };
    };

  // An attribute is a node outside the tree, so a tree write refuses it with
  // `HierarchyRequestError` instead of calling it no node at all.
  (globalThis as unknown as { __zipIsAttribute: unknown }).__zipIsAttribute = function (
    value: unknown,
  ) {
    return value !== null && typeof value === 'object' && ATTR_BRAND.has(value);
  };
  (globalThis as unknown as { __zipAttributeFor: unknown }).__zipAttributeFor = function (
    element: Element,
    row: AttributeRow,
    delegated?: boolean,
  ) {
    return attributeFor(element, row, delegated);
  };
})();
