//! `HTMLCollection` and the live element children of `ParentNode`.
//!
//! The feature-module contract is in [`super`]. The collection is a `Proxy`
//! over a plain object: every read walks the tree, so the collection stays
//! live, and no node list is cached. The supported names follow the DOM
//! standard: the `id` of every element, then the `name` of every HTML element,
//! in tree order and without duplicates.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The JavaScript classes, the collection proxy and the element getters.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  var INDEX_LIMIT = 4294967295;

  var BRAND = new WeakSet();
  var ITEMS = new WeakMap();
  var ELEMENT_CHILDREN = new WeakMap();

  function HTMLCollection() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(HTMLCollection.prototype, Symbol.toStringTag, {
    value: 'HTMLCollection', configurable: true
  });

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function requireArgument(name, given) {
    if (given < 1) {
      throw new TypeError(
        "Failed to execute '" + name + "': 1 argument required, but only 0 present."
      );
    }
  }

  function itemsOf(collection) {
    var items = ITEMS.get(collection);
    if (!items) {
      throw new TypeError('Illegal invocation');
    }
    return items();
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

  function isHtmlElement(element) {
    return element.nodeType === 1 && element.namespaceURI === XHTML_NS;
  }

  function supportedNames(list) {
    var names = [];
    for (var index = 0; index < list.length; index++) {
      var element = list[index];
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

  function findNamed(list, name) {
    if (typeof name !== 'string' || name === '') {
      return null;
    }
    for (var index = 0; index < list.length; index++) {
      if (list[index].getAttribute('id') === name) {
        return list[index];
      }
    }
    for (var other = 0; other < list.length; other++) {
      if (isHtmlElement(list[other]) && list[other].getAttribute('name') === name) {
        return list[other];
      }
    }
    return null;
  }

  function collectionFrom(items) {
    var target = Object.create(HTMLCollection.prototype);
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (receiver !== proxy) {
          var own = Reflect.getOwnPropertyDescriptor(receiver, key);
          if (own) {
            return own.value;
          }
        }
        if (key === Symbol.iterator) {
          return HTMLCollection.prototype[Symbol.iterator];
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
          var found = findNamed(items(), key);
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
          return findNamed(items(), key) !== null;
        }
        return Reflect.has(object, key);
      },
      set: function (object, key, value, receiver) {
        var supported = isIndex(key) ||
          (typeof key === 'string' && findNamed(items(), key) !== null);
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
        if (typeof key === 'string' && findNamed(items(), key) !== null) {
          return false;
        }
        return Reflect.deleteProperty(object, key);
      },
      ownKeys: function (object) {
        var list = items();
        var keys = [];
        var index;
        for (index = 0; index < list.length; index++) {
          keys.push(String(index));
        }
        var names = supportedNames(list);
        for (index = 0; index < names.length; index++) {
          keys.push(names[index]);
        }
        var extra = Reflect.ownKeys(object);
        for (index = 0; index < extra.length; index++) {
          if (keys.indexOf(extra[index]) === -1) {
            keys.push(extra[index]);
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
        if (typeof key === 'string' && findNamed(items(), key) !== null) {
          return {
            value: findNamed(items(), key), writable: false, enumerable: false,
            configurable: true
          };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      defineProperty: function (object, key, descriptor) {
        if (isIndex(key)) {
          return false;
        }
        if (typeof key === 'string' && findNamed(items(), key) !== null) {
          return false;
        }
        return Reflect.defineProperty(object, key, descriptor);
      }
    });
    BRAND.add(proxy);
    ITEMS.set(proxy, items);
    return proxy;
  }

  Object.defineProperty(HTMLCollection.prototype, 'length', {
    get: function () { return itemsOf(this).length; },
    enumerable: true, configurable: true
  });
  Object.defineProperty(HTMLCollection.prototype, 'item', {
    value: function (index) {
      var list = itemsOf(this);
      var number = toUnsignedLong(index);
      return number < list.length ? list[number] : null;
    },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(HTMLCollection.prototype, 'namedItem', {
    value: function (name) { return findNamed(itemsOf(this), String(name)); },
    writable: true, enumerable: true, configurable: true
  });
  // The iterator reads the live list on every step, so an element inserted
  // after the iterator was made is still visited.
  Object.defineProperty(HTMLCollection.prototype, Symbol.iterator, {
    value: function () {
      var collection = this;
      var index = 0;
      itemsOf(collection);
      var iterator = {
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

  function elementChildren(node) {
    var children = [];
    var child = node.firstChild;
    while (child !== null) {
      if (child.nodeType === 1) {
        children.push(child);
      }
      child = child.nextSibling;
    }
    return children;
  }

  function descendants(root, test) {
    var found = [];
    function walk(node) {
      var child = node.firstChild;
      while (child !== null) {
        if (child.nodeType === 1 && test(child)) {
          found.push(child);
        }
        walk(child);
        child = child.nextSibling;
      }
    }
    walk(root);
    return found;
  }

  // `nodeName` uppercases an HTML name, so the qualified name comes from the
  // local name and the prefix.
  function qualifiedName(element) {
    var prefix = element.prefix;
    if (prefix === null || prefix === undefined || prefix === '') {
      return element.localName;
    }
    return prefix + ':' + element.localName;
  }

  // Only ASCII letters fold: a name such as `aÇ` keeps its `Ç`.
  function asciiLowercase(value) {
    return value.replace(/[A-Z]/g, function (letter) {
      return letter.toLowerCase();
    });
  }

  // In an HTML document the argument is lowercased and an element in the HTML
  // namespace matches that name. An element in another namespace must match the
  // argument exactly, so a query keeps the case an SVG or MathML tree uses.
  function matchesTag(element, wanted, htmlness) {
    var name = qualifiedName(element);
    if (typeof name !== 'string') {
      return false;
    }
    // The argument is lowercased for an element in the HTML namespace, and only
    // while the collection was made in an HTML document. A collection keeps the
    // document it was made in, so adopting its root into an XML document does
    // not change what it already holds, and a new collection in that document
    // compares the names exactly.
    if (htmlness === true && element.namespaceURI === XHTML_NS) {
      return name === asciiLowercase(wanted);
    }
    return name === wanted;
  }

  // An empty namespace string means the null namespace, and an element with no
  // namespace reports null.
  function matchesNamespace(element, namespace) {
    if (namespace === '*') {
      return true;
    }
    var actual = element.namespaceURI;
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

  function matchesClasses(element, tokens) {
    var attribute = element.getAttribute('class');
    if (attribute === null) {
      return false;
    }
    var parts = String(attribute).split(/[\t\n\f\r ]+/);
    for (var index = 0; index < tokens.length; index++) {
      if (parts.indexOf(tokens[index]) === -1) {
        return false;
      }
    }
    return true;
  }

  var queries = {
    getElementsByTagName: function (name) {
      requireArgument('getElementsByTagName', arguments.length);
      var root = this;
      var wanted = String(name);
      var document = root.nodeType === 9 ? root : root.ownerDocument;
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
    getElementsByTagNameNS: function (namespace, localName) {
      requireArgument('getElementsByTagNameNS', arguments.length);
      var root = this;
      var space = namespace === undefined ? null : namespace;
      var local = String(localName);
      return collectionFrom(function () {
        return descendants(root, function (element) {
          var named = local === '*' || element.localName === local;
          return named && matchesNamespace(element, space);
        });
      });
    },
    getElementsByClassName: function (names) {
      requireArgument('getElementsByClassName', arguments.length);
      var root = this;
      var tokens = String(names).split(/[\t\n\f\r ]+/).filter(function (token) {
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

  var NODE = globalThis.__zipPrototypes.node;
  var ELEMENT = globalThis.__zipPrototypes.element;

  Object.keys(queries).forEach(function (name) {
    Object.defineProperty(ELEMENT, name, {
      value: queries[name], writable: true, configurable: true
    });
  });

  Object.defineProperty(NODE, 'children', {
    get: function () {
      var node = this;
      var existing = ELEMENT_CHILDREN.get(node);
      if (existing) {
        return existing;
      }
      var collection = collectionFrom(function () { return elementChildren(node); });
      ELEMENT_CHILDREN.set(node, collection);
      return collection;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'childElementCount', {
    get: function () { return elementChildren(this).length; }, configurable: true
  });
  Object.defineProperty(NODE, 'firstElementChild', {
    get: function () {
      var list = elementChildren(this);
      return list.length ? list[0] : null;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'lastElementChild', {
    get: function () {
      var list = elementChildren(this);
      return list.length ? list[list.length - 1] : null;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'nextElementSibling', {
    get: function () {
      var sibling = this.nextSibling;
      while (sibling !== null && sibling.nodeType !== 1) {
        sibling = sibling.nextSibling;
      }
      return sibling;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'previousElementSibling', {
    get: function () {
      var sibling = this.previousSibling;
      while (sibling !== null && sibling.nodeType !== 1) {
        sibling = sibling.previousSibling;
      }
      return sibling;
    },
    configurable: true
  });

  // `getElementsByName` belongs to `Document` alone, so it stays out of the
  // table that becomes the method set of `Element.prototype`.
  var documentQueries = Object.create(queries);
  documentQueries.getElementsByName = function (name) {
    requireArgument('getElementsByName', arguments.length);
    var root = this;
    var wanted = String(name);
    return globalThis.__zipLiveNodeList(function () {
      return descendants(root, function (element) {
        return element.namespaceURI === XHTML_NS &&
          element.getAttribute('name') === wanted;
      });
    });
  };
  globalThis.__zipCollectionDocumentMethods = documentQueries;

  // `document.forms`: the live collection of the forms of the document. The
  // document module installs the getter, because it owns `Document.prototype`.
  globalThis.__zipDocumentForms = function (document) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return element.localName === 'form' && element.namespaceURI === XHTML_NS;
      });
    });
  };

  // `form.elements`: the live collection of the listed elements whose form
  // owner is the form, in tree order. A parsed form keeps `Element.prototype`,
  // so the accessor goes there and checks the tag.
  var LISTED = {
    button: true, fieldset: true, input: true, object: true, output: true,
    select: true, textarea: true
  };
  globalThis.__zipFormElements = function (form) {
    return collectionFrom(function () {
      // A control belongs to the form through its `form` attribute too, so the
      // walk covers the whole tree of the form, not only its descendants.
      var root = form.getRootNode === undefined ? form.ownerDocument : form.getRootNode();
      if (root === null || root === undefined) {
        root = form.ownerDocument;
      }
      if (root === null || root === undefined) {
        return [];
      }
      return descendants(root, function (element) {
        return element.namespaceURI === XHTML_NS && LISTED[element.localName] === true &&
          element.form === form;
      });
    });
  };
  Object.defineProperty(ELEMENT, 'elements', {
    get: function () {
      if (this.localName === 'form') {
        return globalThis.__zipFormElements(this);
      }
      return undefined;
    },
    configurable: true
  });

  // `document.scripts`: the live collection of the script elements of the
  // document. The document module installs the getter.
  globalThis.__zipDocumentScripts = function (document) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return element.localName === 'script' && element.namespaceURI === XHTML_NS;
      });
    });
  };

  // `document.images`: the live collection of the image elements of the
  // document.
  globalThis.__zipDocumentImages = function (document) {
    return collectionFrom(function () {
      return descendants(document, function (element) {
        return element.localName === 'img' && element.namespaceURI === XHTML_NS;
      });
    });
  };

  // `document.links`: the live collection of `a` and `area` elements that hold
  // an `href` attribute, in tree order.
  var DOCUMENT_LINKS = new WeakMap();
  globalThis.__zipDocumentLinks = function (document) {
    var existing = DOCUMENT_LINKS.get(document);
    if (existing !== undefined) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return descendants(document, function (element) {
        return element.namespaceURI === XHTML_NS &&
          (element.localName === 'a' || element.localName === 'area') &&
          element.hasAttribute('href');
      });
    });
    DOCUMENT_LINKS.set(document, collection);
    return collection;
  };

  // `document.embeds` and `document.plugins`: the same live collection of the
  // embed elements of the document.
  var DOCUMENT_EMBEDS = new WeakMap();
  globalThis.__zipDocumentEmbeds = function (document) {
    var existing = DOCUMENT_EMBEDS.get(document);
    if (existing !== undefined) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return descendants(document, function (element) {
        return element.localName === 'embed' && element.namespaceURI === XHTML_NS;
      });
    });
    DOCUMENT_EMBEDS.set(document, collection);
    return collection;
  };

  globalThis.HTMLCollection = HTMLCollection;
})();
"#;

/// Installs the collection classes and the element getters into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the collection classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the collection queries to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(table_key) = v8::String::new(scope, "__zipCollectionDocumentMethods") else {
        return;
    };
    let Some(table) = global
        .get(scope, table_key.into())
        .and_then(|it| it.to_object(scope))
    else {
        return;
    };
    for name in [
        "getElementsByTagName",
        "getElementsByTagNameNS",
        "getElementsByClassName",
        "getElementsByName",
    ] {
        let Some(key) = v8::String::new(scope, name) else {
            continue;
        };
        let Some(value) = table.get(scope, key.into()) else {
            continue;
        };
        document.set(scope, key.into(), value);
    }
}
