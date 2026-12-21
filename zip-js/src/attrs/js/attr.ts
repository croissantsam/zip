  // ----- Attr -----

  function Attr() { throw new TypeError('Illegal constructor'); }
  // An attribute is a node: the suite checks `instanceof Node`, `cloneNode` and
  // `parentNode`. It has no place in the tree, so every accessor that reads one
  // says so here instead of reaching the store.
  Attr.prototype = Object.create(Node.prototype);
  Object.defineProperty(Attr.prototype, 'constructor', {
    value: Attr, writable: true, configurable: true
  });
  Object.defineProperty(Attr.prototype, Symbol.toStringTag, {
    value: 'Attr', configurable: true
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
    var namespace = state.namespaceURI === null || state.namespaceURI === undefined
      ? '' : String(state.namespaceURI);
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      var rowNamespace = row[4] === null || row[4] === undefined
        ? '' : String(row[4]);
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
      namespaceURI: null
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
      namespaceURI: state.namespaceURI === undefined
        ? parts.namespaceURI
        : state.namespaceURI
    };
  }

  function storedRow(row: AttributeRow): AttrInfo {
    return {
      name: row[0], localName: row[1], prefix: row[2], namespaceURI: row[4]
    };
  }

  function accessor(target: object, name: PropertyKey, get: (this: ElementLike) => unknown, set?: (this: ElementLike, value: unknown) => void): void {
    var descriptor: PropertyDescriptor = { get: get, enumerable: true, configurable: true };
    if (set) {
      descriptor.set = set;
    }
    Object.defineProperty(target, name, descriptor);
  }

  function method(target: object, name: PropertyKey, value: (this: ElementLike, ...args: unknown[]) => unknown): void {
    Object.defineProperty(target, name, {
      value: value, writable: true, enumerable: true, configurable: true
    });
  }

  accessor(Attr.prototype, 'nodeType', function () { stateOf(this); return 2; });
  accessor(Attr.prototype, 'nodeName', function () { return infoOf(this).name; });
  accessor(Attr.prototype, 'name', function () { return infoOf(this).name; });
  accessor(Attr.prototype, 'localName', function () { return infoOf(this).localName; });
  accessor(Attr.prototype, 'prefix', function () { return infoOf(this).prefix; });
  accessor(Attr.prototype, 'namespaceURI', function () { return infoOf(this).namespaceURI; });
  accessor(Attr.prototype, 'specified', function () { stateOf(this); return true; });
  accessor(Attr.prototype, 'ownerElement', function () { return stateOf(this).element; });
  // An attribute is not in the node tree, so it has no root to walk to. The
  // document that made it is noted on the wrapper, and the page document is the
  // fallback, as in `documentOf` of `bindings::document`.
  function ownerOf(attr: AttrLike): Document | AttrLike["__zipOwner"] {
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
  accessor(Attr.prototype, 'ownerDocument', function (this: AttrLike) { return ownerOf(this); });
  accessor(Attr.prototype, 'baseURI', function () {
    var doc = ownerOf(this) as Document | null | undefined;
    return doc === null || doc === undefined ? null : doc.URL;
  });
  accessor(
    Attr.prototype,
    'value',
    function () { return valueOf(this); },
    function (value) { setValue(this, value); }
  );
  accessor(
    Attr.prototype,
    'nodeValue',
    function () { return valueOf(this); },
    function (value) { setValue(this, value); }
  );
  accessor(
    Attr.prototype,
    'textContent',
    function () { return valueOf(this); },
    function (value) { setValue(this, value); }
  );

  // An attribute has no parent and no child: it is not in the tree.
  accessor(Attr.prototype, 'parentNode', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'parentElement', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'firstChild', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'lastChild', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'previousSibling', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'nextSibling', function () { stateOf(this); return null; });
  accessor(Attr.prototype, 'childNodes', function () { stateOf(this); return []; });

  method(Attr.prototype, 'hasChildNodes', function () { stateOf(this); return false; });
  method(Attr.prototype, 'isSameNode', function (other) { return this === other; });
  method(Attr.prototype, 'normalize', function () { stateOf(this); });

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
      namespaceURI: info.namespaceURI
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
    return mine.name === theirs.name
      && mine.prefix === theirs.prefix
      && mine.namespaceURI === theirs.namespaceURI
      && valueOf(this) === valueOf(other);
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
    var namespace = row[4] === null || row[4] === undefined || row[4] === ''
      ? ''
      : String(row[4]);
    return namespace + '\u0000' + String(row[1]);
  }

  // The global object of another realm, found through the `Document` class of
  // that realm. A `null` answer keeps the current realm.
  function realmGlobalOf(object: object): object | null {
    try {
      var target = object as { constructor?: { constructor?: (source: string) => () => unknown } | null | undefined };
      var constructors = target.constructor;
      if (constructors === null || constructors === undefined) {
        return null;
      }
      var ctor = constructors.constructor;
      if (typeof ctor !== 'function') {
        return null;
      }
      var realm = ctor('return this')();
      return realm === null || realm === undefined ? null : realm as object;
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
          value: map, writable: true, configurable: true
        });
      } catch (error) {
        return null;
      }
    }
    return map;
  }

  (globalThis as unknown as { __zipNoteAttributeRealm: unknown }).__zipNoteAttributeRealm = function (element: Element, namespace: unknown, local: unknown, realm: unknown) {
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
      var mapRealms = (element as unknown as Record<symbol, Map<unknown, unknown> | undefined>)[ATTR_REALM_KEY];
      if (mapRealms !== undefined && mapRealms !== null) {
        var addedRealm = mapRealms.get(identityKey(row)) as unknown as RealmBridge | null | undefined;
        if (addedRealm !== null && addedRealm !== undefined &&
            typeof addedRealm.__zipAttributeFor === 'function') {
          return addedRealm.__zipAttributeFor(element, row, true);
        }
      }
      var ownerDocument = element.ownerDocument;
      if (ownerDocument !== null && ownerDocument !== undefined &&
          typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
        var ownerRealm = globalThis.__zipRealmGlobalOfDocument(ownerDocument) as unknown as RealmBridge | null | undefined;
        if (ownerRealm !== null && ownerRealm !== undefined &&
            typeof ownerRealm.__zipAttributeFor === 'function') {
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
      namespaceURI: row[4]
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

  function findAttribute(element: Element, rows: AttributeRows, qualified: string, exact: boolean): AttrLike | null {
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
        'The attribute is already in use by another element.', 'InUseAttributeError'
      );
    }
    var info = infoOf(attr as object);
    var namespace = info.namespaceURI === null || info.namespaceURI === undefined
      ? ''
      : info.namespaceURI;
    // The attribute it replaces is the one of the same namespace and local
    // name, compared exactly: `FOOBAR` and `foobar` are two attributes.
    var previous = globalThis.__zipAttributeNodeNS(element, namespace, info.localName) as unknown as AttrLike | null;
    if (previous === attr) {
      return attr as AttrLike;
    }
    var previousValue = previous === null ? null : valueOf(previous);
    globalThis.__zipAttributeSetNode(element, info.localName, info.prefix, namespace, valueOf(attr as object));
    state.element = element;
    state.value = '';
    // The attribute belongs to the document of its new element.
    (attr as AttrLike).__zipOwner = element.ownerDocument;
    ownedMap(element).set(
      identityKey([info.name, info.localName, info.prefix, '', namespace]), attr as AttrLike);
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
        'The attribute is already in use by another element.', 'InUseAttributeError'
      );
    }
    var info = infoOf(attr as object);
    var namespace = info.namespaceURI === null || info.namespaceURI === undefined
      ? ''
      : info.namespaceURI;
    var previous = globalThis.__zipAttributeNodeNS(element, namespace, info.localName) as unknown as AttrLike | null;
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
      identityKey([info.name, info.localName, info.prefix, '', namespace]), attr as AttrLike);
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
      throw new DOMException(
        'The attribute is not an attribute of this element.', 'NotFoundError'
      );
    }
    var value = valueOf(attr as object);
    globalThis.__zipAttributeRemove(element, state.name);
    ownedMap(element).delete(identityKey(
      [state.name, infoOf(attr as object).localName, infoOf(attr as object).prefix, '',
       infoOf(attr as object).namespaceURI || '']));
    state.element = null;
    state.value = value;
    return attr as AttrLike;
  }

