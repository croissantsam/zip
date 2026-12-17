//! `Attr`, `NamedNodeMap` and the attribute methods of `Element`.
//!
//! The feature-module contract is in [`super`]. The `Attr` objects and the
//! `NamedNodeMap` live in JavaScript; this module registers the few host
//! functions that read or write one attribute, so every write still reaches
//! the document and announces itself to the observers.
//!
//! An attribute node has no identifier in the document, so its identity stays
//! in the realm: one `Attr` object per element and qualified name until the
//! attribute is removed. The element wrapper is the key, so a second wrapper
//! of the same element gets its own `Attr` objects.

use super::bindings::{error, node_from_object, node_object, set_function, string};
use super::dom::{self, NodeKind};
use super::mutation;
use super::{with_session, with_session_mut};
use crate::ScriptError;
use v8::{Array, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::{Attribute, Document, NodeId};

/// The `Attr` class, the `NamedNodeMap` proxy and the element methods.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var INDEX_LIMIT = 4294967295;
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

  var STATE = new WeakMap();
  var OWNED = new WeakMap();
  var MAPS = new WeakMap();
  var ELEMENTS = new WeakMap();
  var ATTR_BRAND = new WeakSet();
  var MAP_BRAND = new WeakSet();

  function rowsOf(element) {
    var rows = globalThis.__zipAttributeList(element);
    return rows === null ? null : rows;
  }

  // An HTML document lowercases an attribute name; any other document keeps
  // the case it is given.
  function inHtmlDocument(node) {
    var doc = node.nodeType === 9 ? node : node.ownerDocument;
    if (!doc || doc.documentElement === null) {
      return false;
    }
    return doc.documentElement.namespaceURI === XHTML_NS;
  }

  // The name methods lowercase their argument only for an element of the HTML
  // namespace inside an HTML document. A foreign element in an HTML document
  // keeps the case of its attribute names.
  function attributeName(element, qualified) {
    if (element.namespaceURI !== XHTML_NS) {
      return qualified;
    }
    return inHtmlDocument(element) ? qualified.toLowerCase() : qualified;
  }

  function requireElement(element) {
    var rows = rowsOf(element);
    if (rows === null) {
      throw new TypeError('Illegal invocation');
    }
    return rows;
  }

  function checkName(name) {
    var qualified = String(name);
    if (qualified === '') {
      throw new DOMException(
        "The qualified name provided ('') is empty.", 'InvalidCharacterError'
      );
    }
    return qualified;
  }

  // `createAttribute` checks its name against the attribute rule: every
  // character except a null, an ASCII whitespace, `/`, `>` and `=` is allowed.
  function checkNewAttributeName(name) {
    var qualified = checkName(name);
    for (var index = 0; index < qualified.length; index++) {
      var code = qualified.charCodeAt(index);
      if (code === 0 || code === 0x2F || code === 0x3E || code === 0x3D ||
          code === 9 || code === 10 || code === 12 || code === 13 || code === 32) {
        throw new DOMException(
          "The qualified name provided ('" + qualified +
          "') contains an invalid character.", 'InvalidCharacterError'
        );
      }
    }
    return qualified;
  }

  function isIndex(key) {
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

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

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

  function accessor(target, name, get, set) {
    var descriptor = { get: get, enumerable: true, configurable: true };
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

  function attributeFor(element, row, delegated) {
    // An attribute takes the realm of the node document of its element when
    // it is added, also after an adoption moved the element.
    if (delegated !== true) {
      var mapRealms = element[ATTR_REALM_KEY];
      if (mapRealms !== undefined && mapRealms !== null) {
        var addedRealm = mapRealms.get(identityKey(row));
        if (addedRealm !== null && addedRealm !== undefined &&
            typeof addedRealm.__zipAttributeFor === 'function') {
          return addedRealm.__zipAttributeFor(element, row, true);
        }
      }
      var ownerDocument = element.ownerDocument;
      if (ownerDocument !== null && ownerDocument !== undefined &&
          typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
        var ownerRealm = globalThis.__zipRealmGlobalOfDocument(ownerDocument);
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

  // ----- NamedNodeMap -----

  function NamedNodeMap() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(NamedNodeMap.prototype, 'constructor', {
    value: NamedNodeMap, writable: true, configurable: true
  });
  Object.defineProperty(NamedNodeMap.prototype, Symbol.toStringTag, {
    value: 'NamedNodeMap', configurable: true
  });

  function mapElement(map) {
    var element = ELEMENTS.get(map);
    if (!element) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  function mapRows(map) {
    return requireElement(mapElement(map));
  }

  method(NamedNodeMap.prototype, 'item', function (index) {
    var rows = mapRows(this);
    var position = toUnsignedLong(index);
    if (position >= rows.length) {
      return null;
    }
    return attributeFor(mapElement(this), rows[position]);
  });

  method(NamedNodeMap.prototype, 'getNamedItem', function (name) {
    var element = mapElement(this);
    return findAttribute(element, requireElement(element), attributeName(element, String(name)), true);
  });

  method(NamedNodeMap.prototype, 'getNamedItemNS', function (namespace, localName) {
    var element = mapElement(this);
    if (namespace === null || namespace === '') {
      return findAttribute(element, requireElement(element), String(localName), true);
    }
    return null;
  });

  method(NamedNodeMap.prototype, 'setNamedItem', function (attr) {
    return adopt(mapElement(this), attr);
  });

  method(NamedNodeMap.prototype, 'setNamedItemNS', function (attr) {
    return adoptNS(mapElement(this), attr);
  });

  function removeNamed(map, namespace, localName, namespaced) {
    var element = mapElement(map);
    var rows = requireElement(element);
    var attribute = namespaced
      ? NamedNodeMap.prototype.getNamedItemNS.call(map, namespace, localName)
      : findAttribute(element, rows, attributeName(element, String(localName)), true);
    if (attribute === null) {
      throw new DOMException(
        'No attribute with that name is present.', 'NotFoundError'
      );
    }
    var state = stateOf(attribute);
    var value = valueOf(attribute);
    globalThis.__zipAttributeRemove(element, state.name);
    state.element = null;
    state.value = value;
    ownedMap(element).delete(identityKey(
      [state.name, infoOf(attribute).localName, infoOf(attribute).prefix, '',
       infoOf(attribute).namespaceURI || '']));
    return attribute;
  }

  method(NamedNodeMap.prototype, 'removeNamedItem', function (name) {
    return removeNamed(this, null, name, false);
  });

  method(NamedNodeMap.prototype, 'removeNamedItemNS', function (namespace, localName) {
    return removeNamed(this, namespace, localName, true);
  });

  method(NamedNodeMap.prototype, 'forEach', function (callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback is not a function.');
    }
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      callback.call(thisArg, attributeFor(element, rows[index]), index, this);
    }
  });

  method(NamedNodeMap.prototype, Symbol.iterator, function () {
    var items = [];
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      items.push(attributeFor(element, rows[index]));
    }
    return items[Symbol.iterator]();
  });

  accessor(NamedNodeMap.prototype, 'length', function () { return mapRows(this).length; });

  var mapHandler = {
    get: function (target, key, receiver) {
      if (key === 'length') {
        return mapRows(receiver).length;
      }
      var rows = mapRows(receiver);
      if (isIndex(key)) {
        var position = Number(key);
        if (position >= rows.length) {
          return undefined;
        }
        return attributeFor(mapElement(receiver), rows[position]);
      }
      if (typeof key === 'string') {
        if (Reflect.getOwnPropertyDescriptor(target, key) ||
            key in NamedNodeMap.prototype) {
          return Reflect.get(target, key, receiver);
        }
        var found = findAttribute(mapElement(receiver), rows, key, false);
        if (found !== null) {
          return found;
        }
      }
      return Reflect.get(target, key, receiver);
    },
    has: function (target, key) {
      if (key === 'length' || isIndex(key)) {
        return true;
      }
      if (typeof key === 'string' && supportedKey(target, key)) {
        return true;
      }
      return Reflect.has(target, key);
    },
    set: function (target, key, value, receiver) {
      if (receiver === proxyOf(target) && supportedKey(target, key)) {
        return false;
      }
      return Reflect.set(target, key, value);
    },
    deleteProperty: function (target, key) {
      return !supportedKey(target, key) && Reflect.deleteProperty(target, key);
    },
    ownKeys: function (target) {
      return supportedKeys(target);
    },
    getOwnPropertyDescriptor: function (target, key) {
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
          value: attributeFor(element, rows[position]),
          writable: false, enumerable: true, configurable: true
        };
      }
      var found = findAttribute(element, rows, key, false);
      if (found === null) {
        return undefined;
      }
      return { value: found, writable: false, enumerable: false, configurable: true };
    }
  };

  function proxyOf(target) {
    var element = ELEMENTS.get(target);
    return element === undefined ? null : MAPS.get(element);
  }

  function isIndexKey(target, key) {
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
  function nameKeys(element) {
    var rows = requireElement(element);
    var lowerOnly = element.namespaceURI === XHTML_NS && inHtmlDocument(element);
    var names = [];
    for (var index = 0; index < rows.length; index++) {
      var name = String(rows[index][0]);
      if (lowerOnly && name !== name.toLowerCase()) {
        continue;
      }
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    }
    return names;
  }

  function supportedKey(target, key) {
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

  function supportedKeys(target) {
    var keys = [];
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      return Reflect.ownKeys(target);
    }
    var rows = requireElement(element);
    for (var index = 0; index < rows.length; index++) {
      keys.push(String(index));
    }
    var names = nameKeys(element);
    for (index = 0; index < names.length; index++) {
      if (keys.indexOf(names[index]) === -1) {
        keys.push(names[index]);
      }
    }
    var extra = Reflect.ownKeys(target);
    for (index = 0; index < extra.length; index++) {
      if (keys.indexOf(extra[index]) === -1) {
        keys.push(extra[index]);
      }
    }
    return keys;
  }

  function namedMap(element) {
    var existing = MAPS.get(element);
    if (existing) {
      return existing;
    }
    var target = Object.create(NamedNodeMap.prototype);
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
    return requireElement(this).map(function (row) { return row[0]; });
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
    var stored = null;
    for (var index = 0; index < rows.length; index++) {
      if (rows[index][0] === qualified) {
        stored = rows[index][0];
        break;
      }
    }
    var present = stored !== null;
    if (force === undefined) {
      if (present) {
        surrender(this, stored);
        globalThis.__zipAttributeRemove(this, stored);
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
      surrender(this, stored);
      globalThis.__zipAttributeRemove(this, stored);
    }
    return false;
  });

  globalThis.Attr = Attr;
  globalThis.NamedNodeMap = NamedNodeMap;
  // Returns the `Attr` of the stored attribute with `namespace` and `local`,
  // or null. The local name compares exactly, because a namespaced attribute
  // keeps its case.
  globalThis.__zipAttributeNodeNS = function (element, namespace, local) {
    var rows = requireElement(element);
    var wanted = namespace === null || namespace === undefined || namespace === ''
      ? null
      : String(namespace);
    for (var index = 0; index < rows.length; index++) {
      var stored = rows[index][4] === '' ? null : rows[index][4];
      if (rows[index][1] === String(local) && stored === wanted) {
        return attributeFor(element, rows[index]);
      }
    }
    return null;
  };

  // An HTML document without its own element is still an HTML document: the
  // content type says so, and `inHtmlDocument` reads the tree, which is empty.
  function isHtmlDocument(doc) {
    return doc !== null && doc !== undefined && doc.nodeType === 9
      && doc.contentType === 'text/html';
  }

  function documentOfCall(receiver) {
    if (receiver !== null && receiver !== undefined && receiver.nodeType === 9) {
      return receiver;
    }
    return globalThis.document;
  }

  function detached(info) {
    var attr = Object.create(Attr.prototype);
    STATE.set(attr, {
      element: null,
      name: info.prefix === null ? info.localName : info.prefix + ':' + info.localName,
      value: '',
      localName: info.localName,
      prefix: info.prefix,
      namespaceURI: info.namespaceURI
    });
    ATTR_BRAND.add(attr);
    return attr;
  }

  // `createAttribute` takes the name as it stands: it splits nothing and
  // applies no namespace rule, so `:` stays a local name.
  globalThis.__zipCreateAttribute = function (name) {
    var qualified = checkNewAttributeName(name);
    if (isHtmlDocument(documentOfCall(this))) {
      qualified = qualified.toLowerCase();
    }
    return detached({ localName: qualified, prefix: null, namespaceURI: null });
  };

  // A qualified name is checked against its namespace before the parts are
  // stored, so a bad name or a prefix without a namespace throws here.
  globalThis.__zipCreateAttributeNS = function (namespace, qualifiedName) {
    var uri = namespace === null || namespace === undefined ? '' : String(namespace);
    var document_ = documentOfCall(this);
    var parts = globalThis.__zipQualifiedNameParts(uri, String(qualifiedName));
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
  globalThis.__zipWrapImportNode = function (document_) {
    var host = document_.importNode;
    document_.importNode = function importNode(node, options) {
      if (node !== null && typeof node === 'object' && ATTR_BRAND.has(node)) {
        return node.cloneNode();
      }
      return host.call(this, node, options);
    };
  };

  // An attribute is a node outside the tree, so a tree write refuses it with
  // `HierarchyRequestError` instead of calling it no node at all.
  globalThis.__zipIsAttribute = function (value) {
    return value !== null && typeof value === 'object' && ATTR_BRAND.has(value);
  };
  globalThis.__zipAttributeFor = function (element, row, delegated) {
    return attributeFor(element, row, delegated);
  };
})();
"#;

/// Installs the attribute classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipAttributeList", attribute_list);
    set_function(scope, global, "__zipAttributeGet", attribute_get);
    set_function(scope, global, "__zipAttributeSet", attribute_set);
    set_function(scope, global, "__zipAttributeSetNS", attribute_set_ns);
    set_function(scope, global, "__zipAttributeSetNode", attribute_set_node);
    set_function(scope, global, "__zipAttributeRemove", attribute_remove);
    set_function(
        scope,
        global,
        "__zipRealmGlobalOfDocument",
        realm_global_of_document,
    );
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the attributes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the attributes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the attributes"))?;
    Ok(())
}

/// Adds `createAttribute`, `createAttributeNS` and the `importNode` rule for an
/// attribute to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    super::traversal::install_factory(scope, document, "createAttribute", "__zipCreateAttribute");
    super::traversal::install_factory(
        scope,
        document,
        "createAttributeNS",
        "__zipCreateAttributeNS",
    );
    wrap_import_node(scope, document);
}

/// Wraps `document.importNode` so that it accepts an attribute.
///
/// The wrapper is pure JavaScript and keeps the host function for every other
/// node, because those copies belong to the store.
fn wrap_import_node(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipWrapImportNode") else {
        return;
    };
    let Some(wrapper) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    wrapper.call(scope, global.into(), &[document.into()]);
}

/// Reads the element behind the first argument of a host function.
fn element_argument(
    scope: &PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> Option<NodeId> {
    let object = arguments.get(0).to_object(scope)?;
    let node = node_from_object(scope, object)?;
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten()?;
    (kind == NodeKind::Element).then_some(node)
}

/// The namespaces of the reserved prefixes, in the order the XML namespaces
/// rule gives them.
const RESERVED_NAMESPACES: [(&str, &str); 3] = [
    ("xmlns", "http://www.w3.org/2000/xmlns/"),
    ("xlink", "http://www.w3.org/1999/xlink"),
    ("xml", "http://www.w3.org/XML/1998/namespace"),
];

/// The namespaces where an attribute name is adjusted: SVG and MathML.
const FOREIGN_NAMESPACES: [&str; 2] = [
    "http://www.w3.org/2000/svg",
    "http://www.w3.org/1998/Math/MathML",
];

/// Returns the namespace the page sees for one attribute of `node`.
///
/// The element decides whether the reserved-prefix rule applies, so the caller
/// passes the element and not the attribute alone.
pub(super) fn namespace_of_attribute(
    document: &Document,
    node: NodeId,
    attribute: &Attribute,
) -> Option<String> {
    let foreign = document
        .node(node)
        .and_then(|node| node.as_element())
        .is_some_and(|element| FOREIGN_NAMESPACES.contains(&element.namespace_uri()));
    attribute_namespace(attribute, foreign)
}

/// Returns the namespace of one attribute, with the XML namespaces rule.
///
/// The parser stores `xmlns`, `xmlns:*`, `xlink:*` and `xml:*` without a
/// namespace, and only an element in SVG or MathML carries one, as the HTML
/// standard says. So the view adds the namespace for a foreign element only: a
/// `xml:lang` on a `div` stays a plain attribute, as the suite checks.
fn attribute_namespace(attribute: &Attribute, foreign: bool) -> Option<String> {
    if let Some(namespace) = attribute.namespace() {
        return Some(namespace.to_owned());
    }
    if !foreign {
        return None;
    }
    let qualified = qualified_name(attribute);
    RESERVED_NAMESPACES.iter().find_map(|(prefix, namespace)| {
        let named = qualified == *prefix || qualified.starts_with(&format!("{prefix}:"));
        named.then(|| (*namespace).to_owned())
    })
}

/// Returns the qualified name of an attribute, with its prefix.
fn qualified_name(attribute: &Attribute) -> String {
    match attribute.prefix() {
        Some(prefix) => format!("{prefix}:{}", attribute.name()),
        None => attribute.name().to_owned(),
    }
}

/// Finds one attribute of an element by qualified name.
fn find<'a>(
    document: &'a Document,
    node: NodeId,
    name: &str,
    exact: bool,
) -> Option<&'a Attribute> {
    let element = document.node(node)?.as_element()?;
    element.attributes().iter().find(|attribute| {
        let qualified = qualified_name(attribute);
        if exact {
            qualified == name
        } else {
            qualified.eq_ignore_ascii_case(name)
        }
    })
}

/// Says whether a name holds anything.
fn is_present(document: &Document, node: NodeId, name: &str, exact: bool) -> bool {
    find(document, node, name, exact).is_some()
}

/// Lists the attributes of one element for the realm.
fn attribute_list(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let rows = with_session(|session| {
        let element = session.document.node(node)?.as_element()?;
        let foreign = FOREIGN_NAMESPACES.contains(&element.namespace_uri());
        Some(
            element
                .attributes()
                .iter()
                .map(|attribute| {
                    (
                        qualified_name(attribute),
                        attribute.name().to_owned(),
                        attribute.prefix().map(str::to_owned),
                        attribute.value().to_owned(),
                        attribute_namespace(attribute, foreign),
                    )
                })
                .collect::<Vec<_>>(),
        )
    })
    .flatten();
    let Some(rows) = rows else {
        return;
    };
    let array = Array::new(scope, rows.len() as i32);
    for (index, (qualified, local, prefix, value, namespace)) in rows.into_iter().enumerate() {
        let entry = Array::new(scope, 5);
        let optional = |value: Option<String>| match value {
            Some(value) => string(scope, &value).map(Into::into),
            None => Some(v8::null(scope).into()),
        };
        let (Some(qualified), Some(local), Some(prefix), Some(value), Some(namespace)) = (
            string(scope, &qualified),
            string(scope, &local),
            optional(prefix),
            string(scope, &value),
            optional(namespace),
        ) else {
            continue;
        };
        entry.set_index(scope, 0, qualified.into());
        entry.set_index(scope, 1, local.into());
        entry.set_index(scope, 2, prefix);
        entry.set_index(scope, 3, value.into());
        entry.set_index(scope, 4, namespace);
        array.set_index(scope, index as u32, entry.into());
    }
    return_value.set(array.into());
}

/// Reports whether `name` is a valid attribute local name.
///
/// Every character except a null, an ASCII whitespace, `/`, `>` and `=` is
/// allowed, and the name must not be empty. `setAttribute` and
/// `toggleAttribute` throw `InvalidCharacterError` on anything else.
pub(crate) fn is_valid_attribute_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
                && character != '='
        })
}

/// Reads one attribute value, or null when the attribute is absent.
fn attribute_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let exact = arguments.get(2).boolean_value(scope);
    let value = with_session(|session| {
        find(&session.document, node, &name, exact).map(|attribute| attribute.value().to_owned())
    })
    .flatten();
    match value.and_then(|value| string(scope, &value)) {
        Some(value) => return_value.set(value.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Writes one attribute, and announces the change to the observers.
fn attribute_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let value = arguments.get(2).to_rust_string_lossy(scope);
    if !is_valid_attribute_name(&name) {
        super::bindings::throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the attribute name is not valid",
        );
        return;
    }
    let record_name = name.to_ascii_lowercase();
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            find(&session.document, node, &name, false)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let is_html = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/1999/xhtml")
    })
    .unwrap_or(false);
    let local_name = if is_html {
        name.to_ascii_lowercase()
    } else {
        name.clone()
    };
    let written = with_session_mut(|session| match name.split_once(':') {
        Some((prefix, local)) if !prefix.is_empty() && !local.is_empty() => session
            .document
            .set_attribute_with_prefix(node, prefix, local, &value),
        _ => session
            .document
            .set_attribute_ns(node, "", None, &local_name, &value),
    });
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, "", &name);
            super::connection::script_attribute_changed(scope, node, &name);
            super::connection::image_attribute_changed(scope, node, &name);
            super::connection::meta_attribute_changed(scope, node, &name);
            super::csp::handler_attribute_changed(scope, node, &name);
            super::frame::attribute_changed(scope, node, &name);
            super::svg::attribute_changed(scope, node, &name);
            super::interfaces::form_control_attribute_changed(scope, node, &name);
            if observing {
                mutation::announce_attribute(scope, node, &record_name, old.as_deref());
            }
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Writes one namespaced attribute, and announces the change to the observers.
///
/// `setAttributeNodeNS` reaches this function, so the namespace, the prefix and
/// the local name stay apart in the tree and a later lookup by namespace finds
/// the attribute again.
fn attribute_set_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let namespace = if arguments.get(1).is_null_or_undefined() {
        String::new()
    } else {
        arguments.get(1).to_rust_string_lossy(scope)
    };
    let prefix = arguments.get(2);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        Some(prefix.to_rust_string_lossy(scope))
    };
    let local = arguments.get(3).to_rust_string_lossy(scope);
    let value = arguments.get(4).to_rust_string_lossy(scope);
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            session
                .document
                .attribute_ns(node, &namespace, &local)
                .map(str::to_owned)
        })
        .flatten()
    } else {
        None
    };
    let written = with_session_mut(|session| {
        session
            .document
            .set_attribute_ns(node, &namespace, prefix.as_deref(), &local, &value)
    });
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, &namespace, &local);
            if namespace.is_empty() {
                super::connection::script_attribute_changed(scope, node, &local);
                super::connection::image_attribute_changed(scope, node, &local);
                super::connection::meta_attribute_changed(scope, node, &local);
                super::csp::handler_attribute_changed(scope, node, &local);
                super::frame::attribute_changed(scope, node, &local);
                super::svg::attribute_changed(scope, node, &local);
            } else if local.eq_ignore_ascii_case("href") {
                super::connection::script_attribute_changed(scope, node, &local);
                super::connection::image_attribute_changed(scope, node, &local);
            }
            if observing {
                mutation::announce_attribute(scope, node, &local, old.as_deref());
            }
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Sets a whole attribute node built from its parts.
///
/// `setAttributeNode` reaches this function, so the attribute keeps the
/// namespace, the prefix and the local name it was created with, and replaces
/// the attribute of the same qualified name in place.
fn attribute_set_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let local = arguments.get(1).to_rust_string_lossy(scope);
    let prefix = arguments.get(2);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        Some(prefix.to_rust_string_lossy(scope))
    };
    let namespace = if arguments.get(3).is_null_or_undefined() {
        String::new()
    } else {
        arguments.get(3).to_rust_string_lossy(scope)
    };
    let value = arguments.get(4).to_rust_string_lossy(scope);
    let mut attribute = Attribute::new(local.as_str(), value);
    if let Some(prefix) = prefix {
        attribute = attribute.with_prefix(prefix.into_boxed_str());
    }
    if !namespace.is_empty() {
        attribute = attribute.with_namespace(namespace.clone().into_boxed_str());
    }
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            find(&session.document, node, &local, true)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let written = with_session_mut(|session| session.document.set_attribute_node(node, attribute));
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, &namespace, &local);
            if namespace.is_empty() {
                super::connection::script_attribute_changed(scope, node, &local);
                super::connection::image_attribute_changed(scope, node, &local);
                super::connection::meta_attribute_changed(scope, node, &local);
                super::csp::handler_attribute_changed(scope, node, &local);
                super::frame::attribute_changed(scope, node, &local);
                super::svg::attribute_changed(scope, node, &local);
            }
            if observing {
                mutation::announce_attribute(scope, node, &local, old.as_deref());
            }
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Notes the realm of the node document of `node` for the attribute just
/// written, so its wrapper takes that realm even after an adoption.
pub(crate) fn note_attribute_realm(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    namespace: &str,
    local: &str,
) {
    let Some(document) = crate::realm::node_document_of(node) else {
        return;
    };
    let Some(context) = crate::realm::context_of_node(scope, document) else {
        return;
    };
    let realm = context.global(scope);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipNoteAttributeRealm") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let element = node_object(scope, node);
    let Some(namespace) = string(scope, namespace) else {
        return;
    };
    let Some(local) = string(scope, local) else {
        return;
    };
    let _ = hook.call(
        scope,
        global.into(),
        &[element.into(), namespace.into(), local.into(), realm.into()],
    );
}

/// Returns the global object of the realm that owns the document, when it is
/// another realm than the caller.
fn realm_global_of_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = Local::<Object>::try_from(arguments.get(0)).ok() else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let root = with_session(|session| session.document.document_of(node)).flatten();
    let Some(root) = root else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let Some(context) = crate::realm::context_of_node(scope, root) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    if context == scope.get_current_context() {
        return_value.set(v8::null(scope).into());
        return;
    }
    let global = context.global(scope);
    return_value.set(global.into());
}

/// Removes one attribute, and announces the change to the observers.
fn attribute_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let exact = arguments.get(2).boolean_value(scope);
    let present =
        with_session(|session| is_present(&session.document, node, &name, exact)).unwrap_or(false);
    if !present {
        return_value.set(v8::Boolean::new(scope, false).into());
        return;
    }
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            find(&session.document, node, &name, exact)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    // The store removes an attribute by its local name, which would take a
    // different attribute when a name is shared across namespaces. The found
    // attribute decides: a namespaced one is removed by namespace and local
    // name, and a plain one by its qualified name.
    let target = with_session(|session| {
        find(&session.document, node, &name, exact).map(|attribute| {
            (
                qualified_name(attribute),
                attribute.name().to_owned(),
                attribute.namespace().map(str::to_owned),
            )
        })
    })
    .flatten();
    let Some((qualified, local, namespace)) = target else {
        return_value.set(v8::Boolean::new(scope, false).into());
        return;
    };
    let plain = namespace.is_none();
    let removed = with_session_mut(|session| match namespace {
        Some(namespace) => session
            .document
            .remove_attribute_ns(node, &namespace, &local),
        None => session.document.remove_attribute(node, &qualified),
    });
    match removed {
        Some(Ok(())) => {
            if plain {
                super::connection::script_attribute_changed(scope, node, &local);
                super::connection::image_attribute_changed(scope, node, &local);
                super::connection::meta_attribute_changed(scope, node, &local);
                super::csp::handler_attribute_changed(scope, node, &local);
                super::frame::attribute_changed(scope, node, &local);
                super::svg::attribute_changed(scope, node, &local);
                super::interfaces::form_control_attribute_changed(scope, node, &local);
            }
            if observing {
                mutation::announce_attribute(
                    scope,
                    node,
                    &name.to_ascii_lowercase(),
                    old.as_deref(),
                );
            }
            return_value.set(v8::Boolean::new(scope, true).into());
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}
