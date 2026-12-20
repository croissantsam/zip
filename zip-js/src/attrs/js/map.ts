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

