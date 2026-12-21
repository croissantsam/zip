(function () {
  'use strict';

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

  function HTMLCollection() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(HTMLCollection.prototype, Symbol.toStringTag, {
    value: 'HTMLCollection',
    configurable: true,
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
        "Failed to execute '" + name + "': 1 argument required, but only 0 present.",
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
        var supported =
          isIndex(key) || (typeof key === 'string' && lookup(items(), key as string) !== null);
        if (supported && receiver === proxy) {
          return false;
        }
        if (receiver !== proxy) {
          return Reflect.defineProperty(receiver, key, {
            value: value,
            writable: true,
            enumerable: true,
            configurable: true,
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
            value: list[index],
            writable: false,
            enumerable: true,
            configurable: true,
          };
        }
        if (typeof key === 'string' && lookup(items(), key as string) !== null) {
          return {
            value: lookup(items(), key as string),
            writable: false,
            enumerable: false,
            configurable: true,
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
      },
    });
    BRAND.add(proxy);
    ITEMS.set(proxy, items);
    NAMED.set(proxy, lookup);
    return proxy;
  }

  Object.defineProperty(HTMLCollection.prototype, 'length', {
    get: function (this: object) {
      return itemsOf(this).length;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(HTMLCollection.prototype, 'item', {
    value: function (this: object, index: unknown) {
      var list = itemsOf(this);
      var number = toUnsignedLong(index);
      return number < list.length ? list[number] : null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(HTMLCollection.prototype, 'namedItem', {
    value: function (this: object, name: unknown) {
      return namedOf(this)(itemsOf(this), String(name));
    },
    writable: true,
    enumerable: true,
    configurable: true,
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
        },
      };
      iterator[Symbol.iterator] = function () {
        return iterator;
      };
      return iterator;
    },
    writable: true,
    configurable: true,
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

  function descendants(
    root: CollectionNode,
    test: (node: CollectionNode) => boolean,
  ): CollectionNode[] {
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
      var document = (
        intrinsic(root, 'nodeType') === 9 ? root : intrinsic(root, 'ownerDocument')
      ) as CollectionNode | null;
      var htmlness =
        document !== null && document !== undefined && document.contentType === 'text/html';
      return collectionFrom(function () {
        if (wanted === '*') {
          return descendants(root, function () {
            return true;
          });
        }
        return descendants(root, function (element) {
          return matchesTag(element, wanted, htmlness);
        });
      });
    },
    getElementsByTagNameNS: function (
      this: CollectionNode,
      namespace: unknown,
      localName: unknown,
    ) {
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
      var tokens = String(names)
        .split(/[\t\n\f\r ]+/)
        .filter(function (token: string) {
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
    },
  };

  (globalThis as unknown as { __zipLiveCollection: unknown }).__zipLiveCollection = function (
    items: () => CollectionNode[],
  ) {
    return collectionFrom(items);
  };

  var NODE = (globalThis.__zipPrototypes as unknown as { node: object }).node;
  var ELEMENT = (globalThis.__zipPrototypes as unknown as { element: object }).element;

  Object.keys(queries).forEach(function (name: string) {
    Object.defineProperty(ELEMENT, name, {
      value: (queries as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });

  Object.defineProperty(NODE, 'children', {
    get: function (this: CollectionNode) {
      var node: CollectionNode = this;
      var existing = ELEMENT_CHILDREN.get(node);
      if (existing) {
        return existing;
      }
      var collection = collectionFrom(function () {
        return elementChildren(node);
      });
      ELEMENT_CHILDREN.set(node, collection);
      return collection;
    },
    configurable: true,
  });
  Object.defineProperty(NODE, 'childElementCount', {
    get: function (this: CollectionNode) {
      return elementChildren(this).length;
    },
    configurable: true,
  });
  Object.defineProperty(NODE, 'firstElementChild', {
    get: function (this: CollectionNode) {
      var list = elementChildren(this);
      return list.length ? list[0] : null;
    },
    configurable: true,
  });
  Object.defineProperty(NODE, 'lastElementChild', {
    get: function (this: CollectionNode) {
      var list = elementChildren(this);
      return list.length ? list[list.length - 1] : null;
    },
    configurable: true,
  });
  Object.defineProperty(NODE, 'nextElementSibling', {
    get: function (this: CollectionNode) {
      var sibling = intrinsic(this, 'nextSibling') as CollectionNode | null;
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'nextSibling') as CollectionNode | null;
      }
      return sibling;
    },
    configurable: true,
  });
  Object.defineProperty(NODE, 'previousElementSibling', {
    get: function (this: CollectionNode) {
      var sibling = intrinsic(this, 'previousSibling') as CollectionNode | null;
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'previousSibling') as CollectionNode | null;
      }
      return sibling;
    },
    configurable: true,
  });

  // `getElementsByName` belongs to `Document` alone, so it stays out of the
  // table that becomes the method set of `Element.prototype`.
  var documentQueries: Record<string, unknown> = Object.create(queries) as Record<string, unknown>;
  documentQueries['getElementsByName'] = function (this: CollectionNode, name: unknown) {
    requireArgument('getElementsByName', arguments.length);
    var root: CollectionNode = this;
    var wanted = String(name);
    return (globalThis.__zipLiveNodeList as unknown as (items: () => CollectionNode[]) => unknown)(
      function () {
        return descendants(root, function (element) {
          return (
            intrinsic(element, 'namespaceURI') === XHTML_NS &&
            element.getAttribute('name') === wanted
          );
        });
      },
    );
  };
  (
    globalThis as unknown as { __zipCollectionDocumentMethods: unknown }
  ).__zipCollectionDocumentMethods = documentQueries;

  // `document.forms`: the live collection of the forms of the document. The
  // document module installs the getter, because it owns `Document.prototype`.

  interface FormNode extends CollectionNode {
    type?: string;
    checked?: boolean;
    value?: string;
    form?: unknown;
    ownerDocument?: FormNode | null;
    getRootNode?: () => FormNode | null;
    querySelectorAll?: (selector: string) => ArrayLike<FormNode>;
  }
  (globalThis as unknown as { __zipDocumentForms: unknown }).__zipDocumentForms = function (
    document: CollectionNode,
  ) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return (
          intrinsic(element, 'localName') === 'form' &&
          intrinsic(element, 'namespaceURI') === XHTML_NS
        );
      });
    });
  };

  function HTMLFormControlsCollection() {
    throw new TypeError('Illegal constructor');
  }
  HTMLFormControlsCollection.prototype = Object.create(HTMLCollection.prototype);
  Object.defineProperty(HTMLFormControlsCollection.prototype, 'constructor', {
    value: HTMLFormControlsCollection,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(HTMLFormControlsCollection.prototype, Symbol.toStringTag, {
    value: 'HTMLFormControlsCollection',
    configurable: true,
  });
  (globalThis as unknown as { HTMLFormControlsCollection: unknown }).HTMLFormControlsCollection =
    HTMLFormControlsCollection;

  function RadioNodeList() {
    throw new TypeError('Illegal constructor');
  }
  RadioNodeList.prototype = Object.create(NodeList.prototype);
  Object.defineProperty(RadioNodeList.prototype, 'constructor', {
    value: RadioNodeList,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(RadioNodeList.prototype, Symbol.toStringTag, {
    value: 'RadioNodeList',
    configurable: true,
  });
  (globalThis as unknown as { RadioNodeList: unknown }).RadioNodeList = RadioNodeList;

  function radioNodeListFrom(items: () => FormNode[]) {
    var target: object = Object.create(RadioNodeList.prototype) as object;
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') return items().length;
        if (key === 'item') {
          return function item(index: unknown) {
            var list = items();
            var number = toUnsignedLong(index);
            return number < list.length ? list[number] : null;
          };
        }
        if (key === 'value') {
          var list = items();
          for (var index = 0; index < list.length; index++) {
            var element = list[index]!;
            if (
              intrinsic(element, 'localName') === 'input' &&
              element.type === 'radio' &&
              element.checked === true
            ) {
              return element.value;
            }
          }
          return '';
        }
        if (isIndex(key)) {
          var nodes = items();
          var at = Number(key);
          return at < nodes.length ? nodes[at] : undefined;
        }
        if (key === Symbol.iterator) return Array.prototype[Symbol.iterator];
        return Reflect.get(object, key, receiver);
      },
      set: function (object, key, value) {
        if (key === 'value') {
          var list = items();
          var wanted = String(value);
          for (var index = 0; index < list.length; index++) {
            var element = list[index]!;
            if (
              intrinsic(element, 'localName') === 'input' &&
              element.type === 'radio' &&
              element.value === wanted
            ) {
              element.checked = true;
              return true;
            }
          }
          return true;
        }
        (object as Record<PropertyKey, unknown>)[key] = value;
        return true;
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item') return true;
        if (isIndex(key)) return Number(key) < items().length;
        return Reflect.has(object, key);
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (isIndex(key)) {
          var nodes = items();
          var at = Number(key);
          if (at >= nodes.length) return undefined;
          return {
            value: nodes[at],
            writable: false,
            enumerable: true,
            configurable: true,
          };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      ownKeys: function () {
        var nodes = items();
        var keys = [];
        for (var index = 0; index < nodes.length; index++) keys.push(String(index));
        return keys;
      },
    });
    return proxy;
  }

  // `form.elements`: the live collection of the listed elements whose form
  // owner is the form, in tree order. A parsed form keeps `Element.prototype`,
  // so the accessor goes there and checks the tag.
  var LISTED: Record<string, boolean> = {
    button: true,
    fieldset: true,
    input: true,
    object: true,
    output: true,
    select: true,
    textarea: true,
  };
  var FORM_COLLECTIONS = new WeakMap<object, object>();
  var RADIO_LISTS = new WeakMap<object, Record<string, unknown>>();
  var PAST_NAMES = new WeakMap<object, Map<string, FormNode>>();
  var PAST_ENTRIES = new WeakMap<FormNode, { form: object; name: string }[]>();

  function rememberPastName(form: FormNode, element: FormNode, name: unknown): void {
    if (typeof name !== 'string' || name === '') return;
    var map = PAST_NAMES.get(form);
    if (map === undefined) {
      map = new Map<string, FormNode>();
      PAST_NAMES.set(form, map);
    }
    if (map.get(name) === element) return;
    map.set(name, element);
    var entries = PAST_ENTRIES.get(element);
    if (entries === undefined) {
      entries = [];
      PAST_ENTRIES.set(element, entries);
    }
    entries.push({ form: form, name: name });
  }

  function recordPastNames(form: FormNode, list: FormNode[]): void {
    for (var index = 0; index < list.length; index++) {
      var element = list[index]!;
      rememberPastName(form, element, element.getAttribute('name'));
      rememberPastName(form, element, element.getAttribute('id'));
    }
  }

  function forgetPastNamesForElement(element: FormNode): void {
    var entries = PAST_ENTRIES.get(element);
    if (entries === undefined) return;
    for (var index = 0; index < entries.length; index++) {
      var entry = entries[index]!;
      var map = PAST_NAMES.get(entry.form);
      if (map !== undefined && map.get(entry.name) === element) {
        map.delete(entry.name);
      }
    }
    PAST_ENTRIES.delete(element);
  }

  (globalThis as unknown as { __zipPastNamesForget: unknown }).__zipPastNamesForget = function (
    node: FormNode | null,
  ) {
    if (node === null || typeof node !== 'object') return;
    if (intrinsic(node, 'nodeType') === 1) forgetPastNamesForElement(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('*');
      for (var index = 0; index < found.length; index++) {
        forgetPastNamesForElement(found[index]!);
      }
    }
  };
  function namedRadioList(form: FormNode, name: string, items: () => FormNode[]): unknown {
    var table = RADIO_LISTS.get(form);
    if (table === undefined) {
      table = Object.create(null) as Record<string, unknown>;
      RADIO_LISTS.set(form, table);
    }
    var list = table[name];
    if (list === undefined) {
      list = radioNodeListFrom(items);
      table[name] = list;
    }
    return list;
  }
  function formItems(form: FormNode): FormNode[] {
    // A control belongs to the form through its `form` attribute too, so the
    // walk covers the whole tree of the form, not only its descendants.
    var root = form.getRootNode === undefined ? form.ownerDocument : form.getRootNode();
    if (root === null || root === undefined) {
      root = form.ownerDocument;
    }
    if (root === null || root === undefined) {
      return [];
    }
    var all: ArrayLike<FormNode> =
      typeof root.querySelectorAll === 'function'
        ? root.querySelectorAll('button, fieldset, input, object, output, select, textarea')
        : descendants(root, function (element) {
            return (
              intrinsic(element, 'namespaceURI') === XHTML_NS &&
              LISTED[intrinsic(element, 'localName') as string] === true
            );
          });
    var found: FormNode[] = [];
    for (var index = 0; index < all.length; index += 1) {
      var element = all[index]!;
      if (intrinsic(element, 'namespaceURI') !== XHTML_NS) continue;
      if (LISTED[intrinsic(element, 'localName') as string] !== true) continue;
      if (intrinsic(element, 'localName') === 'input' && element.type === 'image') continue;
      if (element.form !== form) continue;
      found.push(element);
    }
    return found;
  }
  (globalThis as unknown as { __zipFormLength: unknown }).__zipFormLength = function (
    form: FormNode,
  ) {
    return formItems(form).length;
  };
  function formMatches(form: FormNode, name: string): FormNode[] {
    var all = formItems(form);
    var found: FormNode[] = [];
    for (var at = 0; at < all.length; at += 1) {
      if (all[at]!.getAttribute('id') === name || all[at]!.getAttribute('name') === name)
        found.push(all[at]!);
    }
    return found;
  }
  function formNamed(form: FormNode) {
    return function (list: FormNode[], name: unknown) {
      if (typeof name !== 'string' || name === '') return null;
      var matches = formMatches(form, name);
      if (matches.length === 0) return null;
      if (matches.length === 1) return matches[0];
      return namedRadioList(form, name, function () {
        return formMatches(form, name);
      });
    };
  }
  (globalThis as unknown as { __zipFormElements: unknown }).__zipFormElements = function (
    form: FormNode,
  ) {
    var cached = FORM_COLLECTIONS.get(form);
    if (cached !== undefined) return cached;
    var collection = collectionFrom(
      function () {
        return formItems(form);
      },
      HTMLFormControlsCollection.prototype,
      formNamed(form) as unknown as CollectionLookup,
    );
    FORM_COLLECTIONS.set(form, collection);
    return collection;
  };
  var FIELDSET_COLLECTIONS = new WeakMap<object, object>();
  (globalThis as unknown as { __zipFieldsetElements: unknown }).__zipFieldsetElements = function (
    fieldset: FormNode,
  ) {
    var cached = FIELDSET_COLLECTIONS.get(fieldset);
    if (cached !== undefined) return cached;
    var collection = collectionFrom(function () {
      var found: ArrayLike<FormNode> =
        typeof fieldset.querySelectorAll === 'function'
          ? fieldset.querySelectorAll('button, fieldset, input, object, output, select, textarea')
          : [];
      var list: FormNode[] = [];
      for (var index = 0; index < found.length; index++) {
        var element = found[index]!;
        if (intrinsic(element, 'namespaceURI') !== XHTML_NS) continue;
        if (LISTED[intrinsic(element, 'localName') as string] !== true) continue;
        list.push(element);
      }
      return list;
    }, HTMLCollection.prototype);
    FIELDSET_COLLECTIONS.set(fieldset, collection);
    return collection;
  };
  var DATALIST_COLLECTIONS = new WeakMap<object, object>();
  (globalThis as unknown as { __zipDatalistOptions: unknown }).__zipDatalistOptions = function (
    datalist: CollectionNode,
  ) {
    var cached = DATALIST_COLLECTIONS.get(datalist);
    if (cached !== undefined) return cached;
    var collection = collectionFrom(function () {
      var found = descendants(datalist as CollectionNode, function (element) {
        return (
          intrinsic(element, 'localName') === 'option' &&
          intrinsic(element, 'namespaceURI') === XHTML_NS
        );
      });
      return found;
    }, HTMLCollection.prototype);
    DATALIST_COLLECTIONS.set(datalist, collection);
    return collection;
  };
  Object.defineProperty(ELEMENT, 'elements', {
    get: function () {
      var name = intrinsic(this, 'localName');
      if (name === 'form') return globalThis.__zipFormElements(this);
      if (name === 'fieldset') return globalThis.__zipFieldsetElements(this);
      return undefined;
    },
    configurable: true,
  });
  Object.defineProperty(ELEMENT, 'length', {
    get: function () {
      if (intrinsic(this, 'localName') === 'form') {
        return (globalThis.__zipFormElements(this) as ArrayLike<object>).length;
      }
      return undefined;
    },
    configurable: true,
  });

  function formNamedImages(form: FormNode): FormNode[] {
    var root = form;
    while (true) {
      var parent = intrinsic(root, 'parentNode') as FormNode | null | undefined;
      if (parent === null || parent === undefined) break;
      root = parent;
    }
    if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
      return [];
    }
    var all = root.querySelectorAll('img');
    var found: FormNode[] = [];
    if (typeof globalThis.__zipFormOwnerFor !== 'function') return found;
    for (var index = 0; index < all.length; index++) {
      if (
        (globalThis.__zipFormOwnerFor as unknown as (el: FormNode) => unknown)(all[index]!) === form
      )
        found.push(all[index]!);
    }
    return found;
  }

  function formNamedValue(form: FormNode, name: unknown): unknown {
    if (typeof name !== 'string' || name === '') return undefined;
    var list = formItems(form);
    recordPastNames(form, list);
    for (var index = 0; index < list.length; index++) {
      if (list[index]!.getAttribute('id') === name) return list[index]!;
    }
    var matches: FormNode[] = [];
    for (var at = 0; at < list.length; at++) {
      if (list[at]!.getAttribute('name') === name) matches.push(list[at]!);
    }
    var images = formNamedImages(form);
    for (var image = 0; image < images.length; image++) {
      if (
        images[image]!.getAttribute('id') === name ||
        images[image]!.getAttribute('name') === name
      ) {
        matches.push(images[image]!);
      }
    }
    if (matches.length === 0) {
      var past = PAST_NAMES.get(form);
      if (past !== undefined) {
        var element = past.get(name);
        if (element !== undefined) return element;
      }
      return undefined;
    }
    if (matches.length === 1) return matches[0];
    return namedRadioList(form, name, function () {
      var current = formItems(form);
      var named: FormNode[] = [];
      for (var position = 0; position < current.length; position++) {
        if (current[position]!.getAttribute('name') === name) named.push(current[position]!);
      }
      var more = formNamedImages(form);
      for (var moreIndex = 0; moreIndex < more.length; moreIndex++) {
        var image = more[moreIndex]!;
        if (
          (image.getAttribute('id') === name || image.getAttribute('name') === name) &&
          named.indexOf(image) === -1
        ) {
          named.push(image);
        }
      }
      return named;
    });
  }
  (globalThis as unknown as { __zipFormNamedGet: unknown }).__zipFormNamedGet = function (
    form: FormNode,
    name: unknown,
  ) {
    try {
      return formNamedValue(form, name);
    } catch (error) {
      return undefined;
    }
  };
  (globalThis as unknown as { __zipFormHasNamed: unknown }).__zipFormHasNamed = function (
    form: FormNode,
    name: unknown,
  ) {
    try {
      return formNamedValue(form, name) !== undefined;
    } catch (error) {
      return false;
    }
  };
  (globalThis as unknown as { __zipFormIndexedGet: unknown }).__zipFormIndexedGet = function (
    form: FormNode,
    index: unknown,
  ) {
    var list = formItems(form);
    var number = Number(index);
    if (number < 0 || number >= list.length || number !== Math.floor(number)) {
      return undefined;
    }
    return list[number];
  };
  (globalThis as unknown as { __zipFormHasIndexed: unknown }).__zipFormHasIndexed = function (
    form: FormNode,
    index: unknown,
  ) {
    var list = formItems(form);
    var number = Number(index);
    return number >= 0 && number < list.length && number === Math.floor(number);
  };

  // `document.scripts`: the live collection of the script elements of the
  // document. The document module installs the getter.

  (globalThis as unknown as { __zipDocumentScripts: unknown }).__zipDocumentScripts = function (
    document: CollectionNode,
  ) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return (
          intrinsic(element, 'localName') === 'script' &&
          intrinsic(element, 'namespaceURI') === XHTML_NS
        );
      });
    });
  };

  // `document.images`: the live collection of the image elements of the
  // document.
  (globalThis as unknown as { __zipDocumentImages: unknown }).__zipDocumentImages = function (
    document: CollectionNode,
  ) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return (
          intrinsic(element, 'localName') === 'img' &&
          intrinsic(element, 'namespaceURI') === XHTML_NS
        );
      });
    });
  };

  // `document.links`: the live collection of `a` and `area` elements that hold
  // an `href` attribute, in tree order.
  var DOCUMENT_LINKS = new WeakMap<object, object>();
  (globalThis as unknown as { __zipDocumentLinks: unknown }).__zipDocumentLinks = function (
    document: CollectionNode,
  ) {
    var existing = DOCUMENT_LINKS.get(document);
    if (existing !== undefined) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return descendants(document, function (element) {
        return (
          intrinsic(element, 'namespaceURI') === XHTML_NS &&
          (intrinsic(element, 'localName') === 'a' || intrinsic(element, 'localName') === 'area') &&
          element.hasAttribute('href')
        );
      });
    });
    DOCUMENT_LINKS.set(document, collection);
    return collection;
  };

  // `document.embeds` and `document.plugins`: the same live collection of the
  // embed elements of the document.
  var DOCUMENT_EMBEDS = new WeakMap<object, object>();
  (globalThis as unknown as { __zipDocumentEmbeds: unknown }).__zipDocumentEmbeds = function (
    document: CollectionNode,
  ) {
    var existing = DOCUMENT_EMBEDS.get(document);
    if (existing !== undefined) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return descendants(document, function (element) {
        return (
          intrinsic(element, 'localName') === 'embed' &&
          intrinsic(element, 'namespaceURI') === XHTML_NS
        );
      });
    });
    DOCUMENT_EMBEDS.set(document, collection);
    return collection;
  };

  // Named properties of a Document: the named elements of the HTML standard.
  var DOCUMENT_NAMED_COLLECTIONS = new WeakMap<object, Map<string, object>>();
  function isNamedElementType(element: CollectionNode): boolean {
    if (!isHtmlElement(element)) {
      return false;
    }
    var local = intrinsic(element, 'localName');
    return (
      local === 'embed' ||
      local === 'form' ||
      local === 'iframe' ||
      local === 'img' ||
      local === 'object'
    );
  }
  function isNamedElementWith(element: CollectionNode, name: unknown): boolean {
    if (typeof name !== 'string' || name === '' || !isNamedElementType(element)) {
      return false;
    }
    if (element.getAttribute('name') === name) {
      return true;
    }
    var local = intrinsic(element, 'localName');
    if (local === 'object' && element.getAttribute('id') === name) {
      return true;
    }
    if (local === 'img') {
      var attr = element.getAttribute('name');
      if (
        attr !== null &&
        attr !== undefined &&
        attr !== '' &&
        element.getAttribute('id') === name
      ) {
        return true;
      }
    }
    return false;
  }
  function documentNamedElements(doc: CollectionNode, name: unknown): CollectionNode[] {
    return descendants(doc, function (element) {
      return isNamedElementWith(element, name);
    });
  }
  function documentNamedNames(doc: CollectionNode): string[] {
    var names: string[] = [];
    var elements = descendants(doc, isNamedElementType);
    for (var index = 0; index < elements.length; index++) {
      var element = elements[index]!;
      var id = element.getAttribute('id');
      if (id && isNamedElementWith(element, id) && names.indexOf(id) === -1) {
        names.push(id);
      }
      var name = element.getAttribute('name');
      if (name && isNamedElementWith(element, name) && names.indexOf(name) === -1) {
        names.push(name);
      }
    }
    return names;
  }
  function documentNamedCollection(doc: CollectionNode, name: string): object {
    var perDocument = DOCUMENT_NAMED_COLLECTIONS.get(doc);
    if (!perDocument) {
      perDocument = new Map<string, object>();
      DOCUMENT_NAMED_COLLECTIONS.set(doc, perDocument);
    }
    var existing = perDocument.get(name);
    if (existing) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return documentNamedElements(doc, name);
    });
    perDocument.set(name, collection);
    return collection;
  }
  (globalThis as unknown as { __zipDocumentNamedGet: unknown }).__zipDocumentNamedGet = function (
    doc: CollectionNode,
    name: unknown,
  ) {
    var elements = documentNamedElements(doc, name);
    if (elements.length === 0) {
      return undefined;
    }
    if (elements.length === 1) {
      var element = elements[0]!;
      if (intrinsic(element, 'localName') === 'iframe') {
        var view = element.contentWindow;
        if (view !== null && view !== undefined) {
          return view;
        }
      }
      return element;
    }
    return documentNamedCollection(doc, String(name));
  };
  (globalThis as unknown as { __zipDocumentNamedHas: unknown }).__zipDocumentNamedHas = function (
    doc: CollectionNode,
    name: unknown,
  ) {
    return documentNamedElements(doc, name).length > 0;
  };
  (globalThis as unknown as { __zipDocumentNamedKeys: unknown }).__zipDocumentNamedKeys = function (
    doc: CollectionNode,
  ) {
    return documentNamedNames(doc);
  };

  // HTMLAllCollection and the legacy `document.all` collection.

  function HTMLAllCollection() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(HTMLAllCollection.prototype, Symbol.toStringTag, {
    value: 'HTMLAllCollection',
    configurable: true,
  });
  (globalThis as unknown as { HTMLAllCollection: unknown }).HTMLAllCollection = HTMLAllCollection;
  var ALL_DOCS = new WeakMap<object, CollectionNode>();
  var DOCUMENT_ALL = new WeakMap<object, object>();
  var ALL_NAMED_TAGS: Record<string, boolean> = {
    a: true,
    applet: true,
    area: true,
    embed: true,
    form: true,
    frameset: true,
    iframe: true,
    img: true,
    meta: true,
    object: true,
  };
  function allElements(doc: CollectionNode): CollectionNode[] {
    return descendants(doc, function (element) {
      return intrinsic(element, 'nodeType') === 1;
    });
  }
  function allNamedElements(doc: CollectionNode, name: unknown): CollectionNode[] {
    return descendants(doc, function (element) {
      if (intrinsic(element, 'nodeType') !== 1) return false;
      if (element.getAttribute('id') === name) return true;
      if (!isHtmlElement(element)) return false;
      if (ALL_NAMED_TAGS[intrinsic(element, 'localName') as string] !== true) return false;
      return element.getAttribute('name') === name;
    });
  }
  function allNamed(doc: CollectionNode, name: unknown): unknown {
    if (typeof name !== 'string' || name === '') return null;
    var elements = allNamedElements(doc, name);
    if (elements.length === 0) return null;
    if (elements.length === 1) return elements[0];
    return collectionFrom(function () {
      return allNamedElements(doc, name);
    });
  }
  function allIndexed(doc: CollectionNode, value: number): CollectionNode | null | undefined {
    var list = allElements(doc);
    if (value < 0 || value >= list.length || Math.floor(value) !== value) return null;
    return list[value];
  }
  function allItem(doc: CollectionNode, args: ArrayLike<unknown>): unknown {
    if (args.length < 1) return null;
    var name = args[0];
    if (name === undefined) return null;
    if (typeof name === 'number') {
      if (!isFinite(name)) return null;
      return allIndexed(doc, name);
    }
    if (typeof name === 'string' && isIndex(name)) return allIndexed(doc, Number(name));
    return allNamed(doc, String(name));
  }
  function allDocumentOf(object: object): CollectionNode {
    var doc = ALL_DOCS.get(object);
    return doc === undefined ? (globalThis.document as unknown as CollectionNode) : doc;
  }
  Object.defineProperty(HTMLAllCollection.prototype, 'item', {
    value: function item(this: object) {
      return allItem(allDocumentOf(this), arguments);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(HTMLAllCollection.prototype, 'namedItem', {
    value: function namedItem(this: object, name: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'namedItem': 1 argument required, but only 0 present.",
        );
      }
      return allNamed(allDocumentOf(this), String(name));
    },
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as { __zipDocumentAll: unknown }).__zipDocumentAll = function (
    doc: CollectionNode,
  ) {
    var cached = DOCUMENT_ALL.get(doc);
    if (cached !== undefined) return cached;
    var target = (...args: unknown[]) => allItem(doc, args);
    Object.setPrototypeOf(target, HTMLAllCollection.prototype);
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') return allElements(doc).length;
        if (key === Symbol.iterator) {
          return function () {
            return allElements(doc)[Symbol.iterator]();
          };
        }
        if (typeof key === 'string' && isIndex(key)) {
          var list = allElements(doc);
          var at = Number(key);
          return at < list.length ? list[at] : undefined;
        }
        if (typeof key === 'string' && key !== '') {
          var existing = Reflect.get(object, key, receiver);
          if (existing !== undefined || key in object) return existing;
          var named = allNamed(doc, key);
          return named === null ? undefined : named;
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length') return true;
        if (typeof key === 'string' && isIndex(key)) {
          return Number(key) < allElements(doc).length;
        }
        if (typeof key === 'string' && key !== '' && allNamedElements(doc, key).length > 0)
          return true;
        return Reflect.has(object, key);
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (key === 'length') {
          return {
            value: allElements(doc).length,
            writable: false,
            enumerable: false,
            configurable: true,
          };
        }
        if (typeof key === 'string' && isIndex(key)) {
          var list = allElements(doc);
          var at = Number(key);
          if (at < list.length) {
            return { value: list[at], writable: false, enumerable: true, configurable: true };
          }
          return undefined;
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
    });
    ALL_DOCS.set(proxy, doc);
    DOCUMENT_ALL.set(doc, proxy);
    return proxy;
  };

  (globalThis as unknown as { HTMLCollection: unknown }).HTMLCollection = HTMLCollection;
})();
