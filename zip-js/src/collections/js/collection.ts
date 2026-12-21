  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  var INDEX_LIMIT = 4294967295;

  interface CollectionNode {
    nodeType: number;
    namespaceURI: string | null;
    localName: string;
    prefix?: string | null;
    firstChild: CollectionNode | null;
    nextSibling: CollectionNode | null;
    previousSibling?: CollectionNode | null;
    parentNode?: CollectionNode | null;
    ownerDocument?: CollectionNode | null;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    contentType?: string;
    contentWindow?: unknown;
  }
  interface CollectionLookup {
    (list: CollectionNode[], name: string): CollectionNode | null;
  }
  interface CollectionIterator {
    next(): { value: CollectionNode | undefined; done: boolean };
    [Symbol.iterator]?: () => CollectionIterator;
  }

  var BRAND = new WeakSet<object>();
  var ITEMS = new WeakMap<object, () => CollectionNode[]>();
  var NAMED = new WeakMap<object, CollectionLookup>();
  var ELEMENT_CHILDREN = new WeakMap<object, object>();
  // Reads an intrinsic getter without going through a form named property.
  // Properties without a hidden alias, such as `nextSibling`, fall back to the
  // normal getter.
  function intrinsic(object: object, name: string): unknown {
    var record = object as Record<string, unknown>;
    var value = record['__zip$' + name];
    return value === undefined ? record[name] : value;
  }

  function HTMLCollection() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(HTMLCollection.prototype, Symbol.toStringTag, {
    value: 'HTMLCollection', configurable: true
  });

  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function requireArgument(name: string, given: number): void {
    if (given < 1) {
      throw new TypeError(
        "Failed to execute '" + name + "': 1 argument required, but only 0 present."
      );
    }
  }

  function itemsOf(collection: object): CollectionNode[] {
    var items = ITEMS.get(collection);
    if (!items) {
      throw new TypeError('Illegal invocation');
    }
    return items();
  }

  function namedOf(collection: object): CollectionLookup {
    var named = NAMED.get(collection);
    if (!named) {
      throw new TypeError('Illegal invocation');
    }
    return named;
  }

  function isIndex(key: unknown): boolean {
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

  function isHtmlElement(element: CollectionNode): boolean {
    return intrinsic(element, 'nodeType') === 1 && intrinsic(element, 'namespaceURI') === XHTML_NS;
  }

  function supportedNames(list: CollectionNode[]): string[] {
    var names: string[] = [];
    for (var index = 0; index < list.length; index++) {
      var element = list[index]!;
      var id = element.getAttribute('id');
      if (id && names.indexOf(id) === -1) {
        names.push(id);
      }
      if (isHtmlElement(element)) {
        var name = element.getAttribute('name');
        if (name && names.indexOf(name) === -1) {
          names.push(name);
        }
      }
    }
    return names;
  }

  function findNamed(list: CollectionNode[], name: unknown): CollectionNode | null {
    if (typeof name !== 'string' || name === '') {
      return null;
    }
    for (var index = 0; index < list.length; index++) {
      if (list[index]!.getAttribute('id') === name) {
        return list[index]!;
      }
    }
    for (var other = 0; other < list.length; other++) {
      if (isHtmlElement(list[other]!) && list[other]!.getAttribute('name') === name) {
        return list[other]!;
      }
    }
    return null;
  }

  function collectionFrom(items: () => CollectionNode[], proto?: object, named?: CollectionLookup) {
    var prototype: object = proto || HTMLCollection.prototype;
    var lookup: CollectionLookup = named || findNamed;
    var target: object = Object.create(prototype) as object;
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (receiver !== proxy) {
          var own = Reflect.getOwnPropertyDescriptor(receiver, key);
          if (own) {
            return own.value;
          }
        }
        if (key === Symbol.iterator) {
          return (prototype as { [key: symbol]: unknown })[Symbol.iterator];
        }
        if (!isIndex(key) && Reflect.getOwnPropertyDescriptor(object, key)) {
          return Reflect.get(object, key, receiver);
        }
        if (key === 'length') {
          if (!BRAND.has(receiver)) {
            throw new TypeError('Illegal invocation');
          }
          return items().length;
        }
        if (isIndex(key)) {
          var list = items();
          var index = Number(key);
          return index < list.length ? list[index] : undefined;
        }
        if (typeof key === 'string' && key !== '') {
          var found = lookup(items(), key as string);
          if (found !== null) {
            return found;
          }
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item' || key === 'namedItem') {
          return true;
        }
        if (isIndex(key)) {
          return Number(key) < items().length;
        }
        if (typeof key === 'string' && key !== '') {
          return lookup(items(), key) !== null;
        }
        return Reflect.has(object, key);
      },
      set: function (object, key, value, receiver) {
        var supported = isIndex(key) ||
          (typeof key === 'string' && lookup(items(), key as string) !== null);
        if (supported && receiver === proxy) {
          return false;
        }
        if (receiver !== proxy) {
          return Reflect.defineProperty(receiver, key, {
            value: value, writable: true, enumerable: true, configurable: true
          });
        }
        return Reflect.set(object, key, value);
      },
      deleteProperty: function (object, key) {
        // An expando set before the name appeared is an ordinary own property:
        // it hides the named property, and deleting it brings the named
        // property back.
        if (Reflect.getOwnPropertyDescriptor(object, key) !== undefined) {
          return Reflect.deleteProperty(object, key);
        }
        if (isIndex(key) && Number(key) < items().length) {
          return false;
        }
        if (typeof key === 'string' && lookup(items(), key as string) !== null) {
          return false;
        }
        return Reflect.deleteProperty(object, key);
      },
      ownKeys: function (object) {
        var list = items();
        var keys: (string | symbol)[] = [];
        var index: number;
        for (index = 0; index < list.length; index++) {
          keys.push(String(index));
        }
        var names = supportedNames(list);
        for (index = 0; index < names.length; index++) {
          keys.push(names[index]!);
        }
        var extra = Reflect.ownKeys(object);
        for (index = 0; index < extra.length; index++) {
          if (keys.indexOf(extra[index]!) === -1) {
            keys.push(extra[index]!);
          }
        }
        return keys;
      },
      getOwnPropertyDescriptor: function (object, key) {
        var own = Reflect.getOwnPropertyDescriptor(object, key);
        if (own !== undefined) {
          return own;
        }
        if (isIndex(key)) {
          var list = items();
          var index = Number(key);
          if (index >= list.length) {
            return undefined;
          }
          return {
            value: list[index], writable: false, enumerable: true, configurable: true
          };
        }
        if (typeof key === 'string' && lookup(items(), key as string) !== null) {
          return {
            value: lookup(items(), key as string), writable: false, enumerable: false,
            configurable: true
          };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      defineProperty: function (object, key, descriptor) {
        if (isIndex(key)) {
          return false;
        }
        if (typeof key === 'string' && lookup(items(), key as string) !== null) {
          return false;
        }
        return Reflect.defineProperty(object, key, descriptor);
      }
    });
    BRAND.add(proxy);
    ITEMS.set(proxy, items);
    NAMED.set(proxy, lookup);
    return proxy;
  }

  Object.defineProperty(HTMLCollection.prototype, 'length', {
    get: function (this: object) { return itemsOf(this).length; },
    enumerable: true, configurable: true
  });
  Object.defineProperty(HTMLCollection.prototype, 'item', {
    value: function (this: object, index: unknown) {
      var list = itemsOf(this);
      var number = toUnsignedLong(index);
      return number < list.length ? list[number] : null;
    },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(HTMLCollection.prototype, 'namedItem', {
    value: function (this: object, name: unknown) { return namedOf(this)(itemsOf(this), String(name)); },
    writable: true, enumerable: true, configurable: true
  });
  // The iterator reads the live list on every step, so an element inserted
  // after the iterator was made is still visited.
  Object.defineProperty(HTMLCollection.prototype, Symbol.iterator, {
    value: function (this: object) {
      var collection: object = this;
      var index = 0;
      itemsOf(collection);
      var iterator: CollectionIterator = {
        next: function () {
          var list = itemsOf(collection);
          if (index < list.length) {
            var value = list[index];
            index += 1;
            return { value: value, done: false };
          }
          return { value: undefined, done: true };
        }
      };
      iterator[Symbol.iterator] = function () { return iterator; };
      return iterator;
    },
    writable: true, configurable: true
  });

  function elementChildren(node: CollectionNode): CollectionNode[] {
    var children: CollectionNode[] = [];
    var child = intrinsic(node, 'firstChild') as CollectionNode | null;
    while (child !== null) {
      if (intrinsic(child, 'nodeType') === 1) {
        children.push(child);
      }
      child = intrinsic(child, 'nextSibling') as CollectionNode | null;
    }
    return children;
  }

  function descendants(root: CollectionNode, test: (node: CollectionNode) => boolean): CollectionNode[] {
    var found: CollectionNode[] = [];
    function walk(node: CollectionNode): void {
      var child = intrinsic(node, 'firstChild') as CollectionNode | null;
      while (child !== null) {
        if (intrinsic(child, 'nodeType') === 1 && test(child)) {
          found.push(child);
        }
        walk(child);
        child = intrinsic(child, 'nextSibling') as CollectionNode | null;
      }
    }
    walk(root);
    return found;
  }

  // `nodeName` uppercases an HTML name, so the qualified name comes from the
  // local name and the prefix.
  function qualifiedName(element: CollectionNode): string {
    var prefix = intrinsic(element, 'prefix') as string | null | undefined;
    if (prefix === null || prefix === undefined || prefix === '') {
      return intrinsic(element, 'localName') as string;
    }
    return prefix + ':' + (intrinsic(element, 'localName') as string);
  }

  // Only ASCII letters fold: a name such as `aÇ` keeps its `Ç`.
  function asciiLowercase(value: string): string {
    return value.replace(/[A-Z]/g, function (letter: string) {
      return letter.toLowerCase();
    });
  }

  // In an HTML document the argument is lowercased and an element in the HTML
  // namespace matches that name. An element in another namespace must match the
  // argument exactly, so a query keeps the case an SVG or MathML tree uses.
  function matchesTag(element: CollectionNode, wanted: string, htmlness: boolean): boolean {
    var name = qualifiedName(element);
    if (typeof name !== 'string') {
      return false;
    }
    // The argument is lowercased for an element in the HTML namespace, and only
    // while the collection was made in an HTML document. A collection keeps the
    // document it was made in, so adopting its root into an XML document does
    // not change what it already holds, and a new collection in that document
    // compares the names exactly.
    if (htmlness === true && intrinsic(element, 'namespaceURI') === XHTML_NS) {
      return name === asciiLowercase(wanted);
    }
    return name === wanted;
  }

  // An empty namespace string means the null namespace, and an element with no
  // namespace reports null.
  function matchesNamespace(element: CollectionNode, namespace: unknown): boolean {
    if (namespace === '*') {
      return true;
    }
    var actual = intrinsic(element, 'namespaceURI');
    if (actual === undefined) {
      actual = null;
    }
    if (actual === '') {
      actual = null;
    }
    if (namespace === null || namespace === undefined || namespace === '') {
      return actual === null;
    }
    return actual === String(namespace);
  }

  function matchesClasses(element: CollectionNode, tokens: string[]): boolean {
    var attribute = element.getAttribute('class');
    if (attribute === null) {
      return false;
    }
    var parts = String(attribute).split(/[\t\n\f\r ]+/);
    for (var index = 0; index < tokens.length; index++) {
      if (parts.indexOf(tokens[index]!) === -1) {
        return false;
      }
    }
    return true;
  }

  var queries = {
    getElementsByTagName: function (this: CollectionNode, name: unknown) {
      requireArgument('getElementsByTagName', arguments.length);
      var root = this;
      var wanted = String(name);
      var document = (intrinsic(root, 'nodeType') === 9 ? root : intrinsic(root, 'ownerDocument')) as CollectionNode | null;
      var htmlness = document !== null && document !== undefined
        && document.contentType === 'text/html';
      return collectionFrom(function () {
        if (wanted === '*') {
          return descendants(root, function () { return true; });
        }
        return descendants(root, function (element) {
          return matchesTag(element, wanted, htmlness);
        });
      });
    },
    getElementsByTagNameNS: function (this: CollectionNode, namespace: unknown, localName: unknown) {
      requireArgument('getElementsByTagNameNS', arguments.length);
      var root = this;
      var space = namespace === undefined ? null : namespace;
      var local = String(localName);
      return collectionFrom(function () {
        return descendants(root, function (element) {
          var named = local === '*' || intrinsic(element, 'localName') === local;
          return named && matchesNamespace(element, space);
        });
      });
    },
    getElementsByClassName: function (this: CollectionNode, names: unknown) {
      requireArgument('getElementsByClassName', arguments.length);
      var root = this;
      var tokens = String(names).split(/[\t\n\f\r ]+/).filter(function (token: string) {
        return token !== '';
      });
      return collectionFrom(function () {
        if (tokens.length === 0) {
          return [];
        }
        return descendants(root, function (element) {
          return matchesClasses(element, tokens);
        });
      });
    }
  };

  (globalThis as unknown as { __zipLiveCollection: unknown }).__zipLiveCollection = function (items: () => CollectionNode[]) {
    return collectionFrom(items);
  };

