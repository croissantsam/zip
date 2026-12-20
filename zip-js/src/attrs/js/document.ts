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
  globalThis.__zipWrapImportNode = function (document_: {
    importNode: (this: unknown, node: unknown, options?: unknown) => unknown;
  }) {
    var host = document_.importNode;
    document_.importNode = function importNode(node: unknown, options?: unknown) {
      if (node !== null && typeof node === 'object' && ATTR_BRAND.has(node)) {
        return (node as { cloneNode(): unknown }).cloneNode();
      }
      return host.call(this, node, options);
    };
  };

  // An attribute is a node outside the tree, so a tree write refuses it with
  // `HierarchyRequestError` instead of calling it no node at all.
  globalThis.__zipIsAttribute = function (value) {
    return value !== null && typeof value === 'object' && ATTR_BRAND.has(value);
  };
  globalThis.__zipAttributeFor = function (element, row, delegated?: boolean) {
    return attributeFor(element, row, delegated);
  };
})();
