  var DATA_GETTERS = ['data', 'nodeValue', 'textContent'];
  for (var index = 0; index < DATA_GETTERS.length; index++) {
    Object.defineProperty(CharacterData.prototype, DATA_GETTERS[index]!, {
      get: function (this: NodeRecord) { return characterData(this); },
      set: function (this: NodeRecord, value: unknown) {
        setCharacterData(this, value === null ? '' : String(value));
      },
      configurable: true
    });
  }
  Object.defineProperty(CharacterData.prototype, 'length', {
    get: function (this: NodeRecord) { return characterData(this).length; },
    configurable: true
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
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'appendData', {
    value: function (this: NodeRecord, data: unknown) {
      requireArguments('appendData', 1, arguments.length);
      setCharacterData(this, characterData(this) + String(data));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'insertData', {
    value: function (this: NodeRecord, offset: unknown, data: unknown) {
      requireArguments('insertData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), 0, String(data));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'deleteData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown) {
      requireArguments('deleteData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), '');
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'replaceData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown, data: unknown) {
      requireArguments('replaceData', 3, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), String(data));
    },
    writable: true, configurable: true
  });

  Object.defineProperty(Node.prototype, 'hasChildNodes', {
    value: function () { return this.childNodes.length > 0; },
    writable: true,
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () { return globalThis.document; },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'nodeValue', {
    get: function () { return globalThis.__zipNodeRead(this, 'nodeValue'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'parentElement', {
    get: function () { return globalThis.__zipNodeRead(this, 'parentElement'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'previousSibling', {
    get: function () { return globalThis.__zipNodeRead(this, 'previousSibling'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'nextSibling', {
    get: function () { return globalThis.__zipNodeRead(this, 'nextSibling'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'textContent', {
    get: function () { return globalThis.__zipNodeRead(this, 'textContent'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function () { return globalThis.__zipNodeRead(this, 'isConnected'); },
    configurable: true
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
          return { value: globalThis.__zipChildCount(node) as number, writable: false,
                   enumerable: false, configurable: true };
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var index = Number(key);
          if (index >= (globalThis.__zipChildCount(node) as number)) {
            return undefined;
          }
          return { value: globalThis.__zipChildAt(node, index), writable: false,
                   enumerable: true, configurable: true };
        }
        return Object.getOwnPropertyDescriptor(object, key);
      },
      ownKeys: function (object) {
