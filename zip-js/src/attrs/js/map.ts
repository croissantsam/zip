  // ----- NamedNodeMap -----

  function NamedNodeMap() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(NamedNodeMap.prototype, 'constructor', {
    value: NamedNodeMap, writable: true, configurable: true
  });
  Object.defineProperty(NamedNodeMap.prototype, Symbol.toStringTag, {
    value: 'NamedNodeMap', configurable: true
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
    return findAttribute(element, requireElement(element), attributeName(element, String(name)), true);
  });

  method(NamedNodeMap.prototype, 'getNamedItemNS', function (this: ElementLike, namespace: unknown, localName: unknown) {
    var element = mapElement(this);
    if (namespace === null || namespace === '') {
      return findAttribute(element, requireElement(element), String(localName), true);
    }
    return null;
  });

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
      ? (NamedNodeMap.prototype as { getNamedItemNS: (this: object, namespace: unknown, localName: unknown) => AttrLike | null }).getNamedItemNS.call(map, namespace, localName)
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

  method(NamedNodeMap.prototype, 'removeNamedItem', function (this: ElementLike, name: unknown) {
    return removeNamed(this, null, name, false);
  });

  method(NamedNodeMap.prototype, 'removeNamedItemNS', function (this: ElementLike, namespace: unknown, localName: unknown) {
    return removeNamed(this, namespace, localName, true);
  });

  method(NamedNodeMap.prototype, 'forEach', function (this: ElementLike, callback: unknown, thisArg: unknown) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback is not a function.');
    }
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      callback.call(thisArg, attributeFor(element, rows[index]!), index, this);
    }
  });

  method(NamedNodeMap.prototype, Symbol.iterator, function (this: ElementLike) {
    var items: AttrLike[] = [];
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      items.push(attributeFor(element, rows[index]!)!);
    }
    return items[Symbol.iterator]();
  });

  accessor(NamedNodeMap.prototype, 'length', function (this: ElementLike) { return mapRows(this).length; });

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
          writable: false, enumerable: true, configurable: true
        };
      }
      var found = findAttribute(element!, rows, key as unknown as string, false);
      if (found === null) {
        return undefined;
      }
      return { value: found, writable: false, enumerable: false, configurable: true };
    }
  };

  function proxyOf(target: object): object | null {
    var element = ELEMENTS.get(target);
    return element === undefined ? null : MAPS.get(element) ?? null;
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
