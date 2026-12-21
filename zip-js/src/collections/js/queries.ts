  var NODE = (globalThis.__zipPrototypes as unknown as { node: object }).node;
  var ELEMENT = (globalThis.__zipPrototypes as unknown as { element: object }).element;

  Object.keys(queries).forEach(function (name: string) {
    Object.defineProperty(ELEMENT, name, {
      value: (queries as Record<string, unknown>)[name], writable: true, configurable: true
    });
  });

  Object.defineProperty(NODE, 'children', {
    get: function (this: CollectionNode) {
      var node: CollectionNode = this;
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
    get: function (this: CollectionNode) { return elementChildren(this).length; }, configurable: true
  });
  Object.defineProperty(NODE, 'firstElementChild', {
    get: function (this: CollectionNode) {
      var list = elementChildren(this);
      return list.length ? list[0] : null;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'lastElementChild', {
    get: function (this: CollectionNode) {
      var list = elementChildren(this);
      return list.length ? list[list.length - 1] : null;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'nextElementSibling', {
    get: function (this: CollectionNode) {
      var sibling = intrinsic(this, 'nextSibling') as CollectionNode | null;
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'nextSibling') as CollectionNode | null;
      }
      return sibling;
    },
    configurable: true
  });
  Object.defineProperty(NODE, 'previousElementSibling', {
    get: function (this: CollectionNode) {
      var sibling = intrinsic(this, 'previousSibling') as CollectionNode | null;
      while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
        sibling = intrinsic(sibling, 'previousSibling') as CollectionNode | null;
      }
      return sibling;
    },
    configurable: true
  });

  // `getElementsByName` belongs to `Document` alone, so it stays out of the
  // table that becomes the method set of `Element.prototype`.
  var documentQueries: Record<string, unknown> = Object.create(queries) as Record<string, unknown>;
  documentQueries['getElementsByName'] = function (this: CollectionNode, name: unknown) {
    requireArgument('getElementsByName', arguments.length);
    var root: CollectionNode = this;
    var wanted = String(name);
    return (globalThis.__zipLiveNodeList as unknown as (items: () => CollectionNode[]) => unknown)(function () {
      return descendants(root, function (element) {
        return intrinsic(element, 'namespaceURI') === XHTML_NS &&
          element.getAttribute('name') === wanted;
      });
    });
  };
  (globalThis as unknown as { __zipCollectionDocumentMethods: unknown }).__zipCollectionDocumentMethods = documentQueries;

  // `document.forms`: the live collection of the forms of the document. The
  // document module installs the getter, because it owns `Document.prototype`.
