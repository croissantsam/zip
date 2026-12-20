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

  function stateOf(attr) {
    var state = STATE.get(attr);
    if (!state) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  // The stored row of an attribute, found by its namespace and local name. A
  // lookup by qualified name alone answers the first of two attributes that
  // share a name in different namespaces, which is not the one the page holds.
  function rowOf(state, rows) {
    var local = state.localName;
    if (local === undefined) {
      return null;
    }
    var namespace = state.namespaceURI === null || state.namespaceURI === undefined
      ? '' : String(state.namespaceURI);
    for (var index = 0; index < rows.length; index++) {
      var rowNamespace = rows[index][4] === null || rows[index][4] === undefined
        ? '' : String(rows[index][4]);
      if (rows[index][1] === local && rowNamespace === namespace) {
        return rows[index];
      }
    }
    return null;
  }

  function valueOf(attr) {
    var state = stateOf(attr);
    if (state.element === null) {
      return state.value;
    }
    var row = rowOf(state, rowsOf(state.element) || []);
    if (row !== null) {
      return row[3];
    }
    var stored = globalThis.__zipAttributeGet(state.element, infoOf(attr).name, true);
    return stored === null ? '' : stored;
  }

  function setValue(attr, value) {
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
  function splitName(name) {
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

  function infoOf(attr) {
    var state = stateOf(attr);
    if (state.element !== null) {
      var rows = rowsOf(state.element) || [];
      var exact = rowOf(state, rows);
      if (exact !== null) {
        return storedRow(exact);
      }
      var index;
      for (index = 0; index < rows.length; index++) {
        if (rows[index][0] === state.name) {
          return storedRow(rows[index]);
        }
      }
      for (index = 0; index < rows.length; index++) {
        if (rows[index][1] === state.name) {
          return storedRow(rows[index]);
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

  function storedRow(row) {
    return {
      name: row[0], localName: row[1], prefix: row[2], namespaceURI: row[4]
    };
  }

  function accessor(target, name, get, set?: (this: unknown, value: unknown) => void) {
    var descriptor: PropertyDescriptor = { get: get, enumerable: true, configurable: true };
    if (set) {
      descriptor.set = set;
    }
    Object.defineProperty(target, name, descriptor);
  }

  function method(target, name, value) {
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
  function ownerOf(attr) {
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
  accessor(Attr.prototype, 'ownerDocument', function () { return ownerOf(this); });
  accessor(Attr.prototype, 'baseURI', function () {
    var doc = ownerOf(this);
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

  function ownedMap(element) {
    var map = OWNED.get(element);
    if (!map) {
      map = new Map();
      OWNED.set(element, map);
    }
    return map;
  }

  // The identity of an `Attr` is its stored attribute: one namespace and one
  // local name. The qualified name is not enough, because an element can hold
  // "attr" in two namespaces at once, and each one is a node of its own.
  function identityKey(row) {
    var namespace = row[4] === null || row[4] === undefined || row[4] === ''
      ? ''
      : String(row[4]);
    return namespace + '\u0000' + String(row[1]);
  }

  // The global object of another realm, found through the `Document` class of
  // that realm. A `null` answer keeps the current realm.
  function realmGlobalOf(object) {
    try {
      var constructors = object.constructor;
      if (constructors === null || constructors === undefined) {
        return null;
      }
      var realm = constructors.constructor('return this')();
      return realm === null || realm === undefined ? null : realm;
    } catch (error) {
      return null;
    }
  }

  // The realm of each attribute, noted when the attribute is written. It
  // sits on the element object under a shared symbol, so every realm reads
  // the same map.
  var ATTR_REALM_KEY = Symbol.for('zip.attributeRealms');

  function realmMapOf(element) {
    var map = element[ATTR_REALM_KEY];
    if (map === undefined || map === null) {
      map = new Map();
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

  globalThis.__zipNoteAttributeRealm = function (element, namespace, local, realm) {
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

  function attributeFor(element, row, delegated?: boolean) {
    // An attribute takes the realm of the node document of its element when
    // it is added, also after an adoption moved the element.
    if (delegated !== true) {
      var mapRealms = element[ATTR_REALM_KEY];
      if (mapRealms !== undefined && mapRealms !== null) {
        var addedRealm = mapRealms.get(identityKey(row)) as unknown as
          { __zipAttributeFor?: (element: unknown, row: unknown, delegated?: boolean) => unknown } | null | undefined;
        if (addedRealm !== null && addedRealm !== undefined &&
            typeof addedRealm.__zipAttributeFor === 'function') {
          return addedRealm.__zipAttributeFor(element, row, true);
        }
      }
      var ownerDocument = element.ownerDocument;
      if (ownerDocument !== null && ownerDocument !== undefined &&
          typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
        var ownerRealm = globalThis.__zipRealmGlobalOfDocument(ownerDocument) as unknown as
          { __zipAttributeFor?: (element: unknown, row: unknown, delegated?: boolean) => unknown } | null | undefined;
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
    var attr = Object.create(Attr.prototype);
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
  function surrender(element, qualified) {
    var map = OWNED.get(element);
    if (!map) {
      return;
    }
    var wanted = qualified.toLowerCase();
    var found = null;
    map.forEach(function (attr, key) {
      if (found !== null) {
        return;
      }
      var state = STATE.get(attr);
      if (state !== undefined && String(state.name).toLowerCase() === wanted) {
        found = { attr: attr, key: key };
      }
    });
    if (found === null) {
      return;
    }
    var state = STATE.get(found.attr);
    state.value = valueOf(found.attr);
    state.element = null;
    map.delete(found.key);
  }

  function findAttribute(element, rows, qualified, exact) {
    var wanted = exact ? qualified : qualified.toLowerCase();
    for (var index = 0; index < rows.length; index++) {
      var name = exact ? rows[index][0] : rows[index][0].toLowerCase();
      if (name === wanted) {
        return attributeFor(element, rows[index]);
      }
    }
    return null;
  }

  // `setAttributeNode` replaces the attribute with the same qualified name, and
  // the new attribute keeps its own namespace, prefix and value. A plain
  // attribute whose name holds a colon therefore replaces a namespaced one, and
  // does not join its namespace.
  function adopt(element, attr) {
    if (!ATTR_BRAND.has(attr)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr);
    if (state.element !== null && state.element !== element) {
      throw new DOMException(
        'The attribute is already in use by another element.', 'InUseAttributeError'
      );
    }
    var info = infoOf(attr);
    var namespace = info.namespaceURI === null || info.namespaceURI === undefined
      ? ''
      : info.namespaceURI;
    // The attribute it replaces is the one of the same namespace and local
    // name, compared exactly: `FOOBAR` and `foobar` are two attributes.
    var previous = globalThis.__zipAttributeNodeNS(element, namespace, info.localName);
    if (previous === attr) {
      return attr;
    }
    var previousValue = previous === null ? null : valueOf(previous);
    globalThis.__zipAttributeSetNode(element, info.localName, info.prefix, namespace, valueOf(attr));
    state.element = element;
    state.value = '';
    // The attribute belongs to the document of its new element.
    attr.__zipOwner = element.ownerDocument;
    ownedMap(element).set(
      identityKey([info.name, info.localName, info.prefix, '', namespace]), attr);
    if (previous !== null) {
      var previousState = stateOf(previous);
      previousState.element = null;
      previousState.value = previousValue;
    }
    return previous;
  }

  // `setAttributeNodeNS` finds the old attribute by namespace and local name,
  // and leaves the new one in its place, so the order of the list does not
  // change and a later lookup by qualified name finds what it found before.
  function adoptNS(element, attr) {
    if (!ATTR_BRAND.has(attr)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr);
    if (state.element !== null && state.element !== element) {
      throw new DOMException(
        'The attribute is already in use by another element.', 'InUseAttributeError'
      );
    }
    var info = infoOf(attr);
    var namespace = info.namespaceURI === null || info.namespaceURI === undefined
      ? ''
      : info.namespaceURI;
    var previous = globalThis.__zipAttributeNodeNS(element, namespace, info.localName);
    if (previous === attr) {
      return attr;
    }
    var value = valueOf(attr);
    var previousValue = previous === null ? null : valueOf(previous);
    globalThis.__zipAttributeSetNS(element, namespace, info.prefix, info.localName, value);
    state.element = element;
    state.value = '';
    // The attribute belongs to the document of its new element.
    attr.__zipOwner = element.ownerDocument;
    ownedMap(element).set(
      identityKey([info.name, info.localName, info.prefix, '', namespace]), attr);
    if (previous !== null) {
      // The replaced attribute keeps its value and loses its element, so it can
      // join another element later.
      var previousState = stateOf(previous);
      previousState.element = null;
      previousState.value = previousValue;
    }
    return previous;
  }

  function detach(element, attr) {
    if (!ATTR_BRAND.has(attr)) {
      throw new TypeError('Illegal invocation');
    }
    var state = stateOf(attr);
    if (state.element !== element) {
      throw new DOMException(
        'The attribute is not an attribute of this element.', 'NotFoundError'
      );
    }
    var value = valueOf(attr);
    globalThis.__zipAttributeRemove(element, state.name);
    ownedMap(element).delete(identityKey(
      [state.name, infoOf(attr).localName, infoOf(attr).prefix, '',
       infoOf(attr).namespaceURI || '']));
    state.element = null;
    state.value = value;
    return attr;
  }

