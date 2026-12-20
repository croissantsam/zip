  var NODE = (globalThis.__zipPrototypes as unknown as { node: object }).node;
  var ELEMENT = (globalThis.__zipPrototypes as unknown as { element: object }).element;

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
      var sibling = intrinsic(this, 'nextSibling');
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'nextSibling');
      }
      return sibling;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'previousElementSibling', {
    get: function () {
      var sibling = intrinsic(this, 'previousSibling');
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'previousSibling');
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
        return intrinsic(element, 'namespaceURI') === XHTML_NS &&
          element.getAttribute('name') === wanted;
      });
    });
  };
  globalThis.__zipCollectionDocumentMethods = documentQueries;

  // `document.forms`: the live collection of the forms of the document. The
  // document module installs the getter, because it owns `Document.prototype`.
