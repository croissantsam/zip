        var count = globalThis.__zipChildCount(node) as number;
        var keys = [];
        for (var index = 0; index < count; index++) {
          keys.push(String(index));
        }
        return keys;
      }
    });
    liveHosts.set(list, node);
    childLists.set(node, list);
    return list;
  }
  Object.defineProperty(Node.prototype, 'childNodes', {
    get: function () { return childList(this); },
    configurable: true
  });

  // A document is its own document: `ownerDocument` is null for one, and the
  // ParentNode methods of a document must still make text nodes and a fragment.
  function documentOf(node: NodeRecord): NodeRecord {
    return (node.nodeType === 9 ? node : node.ownerDocument) as NodeRecord;
  }

  function convertNodes(node: NodeRecord, args: ArrayLike<unknown>): NodeRecord[] {
    var nodes: NodeRecord[] = [];
    var document = documentOf(node);
    for (var index = 0; index < args.length; index++) {
      var value = args[index];
      // A node of another realm is still a node: `instanceof` compares the
      // prototypes of one realm, so it would turn a frame node into text.
      if (value !== null && typeof value === 'object' &&
          typeof (value as { nodeType?: unknown }).nodeType === 'number') {
        nodes.push(value as NodeRecord);
      } else {
        nodes.push(document.createTextNode(String(value)));
      }
    }
    return nodes;
  }

  function nextNotIn(node: NodeRecord, nodes: NodeRecord[]): NodeRecord | null {
    var next = node.nextSibling;
    while (next && nodes.indexOf(next) !== -1) {
      next = next.nextSibling;
    }
    return next;
  }

  // "Convert nodes into a node": one node is itself, so a single node is
  // inserted before any move happens and a refused insert leaves the tree as
  // it was. Several nodes become one fragment, which pre-inserts as a whole, so
  // a document refuses a second element before anything lands.
  function collectNodes(parent: NodeRecord, nodes: NodeRecord[]): NodeRecord {
    var fragment = documentOf(parent).createDocumentFragment();
    for (var index = 0; index < nodes.length; index++) {
      fragment.appendChild(nodes[index]!);
    }
    return fragment;
  }

  function insertNodes(parent: NodeRecord, nodes: NodeRecord[], reference: NodeRecord | null | undefined): void {
    if (nodes.length === 0) {
      return;
    }
    var node = nodes.length === 1 ? nodes[0]! : collectNodes(parent, nodes);
    parent.insertBefore(node, reference as NodeRecord | null);
  }

  Object.defineProperty(Node.prototype, 'before', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nodes.indexOf(this) === -1 ? this : nextNotIn(this, nodes);
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Node.prototype, 'after', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      insertNodes(parent, nodes, nextNotIn(this, nodes));
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Node.prototype, 'replaceWith', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nextNotIn(this, nodes);
      if (nodes.indexOf(this) === -1) {
        parent.removeChild(this);
      }
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true
  });

  function xmlOwner(node: NodeRecord): boolean {
    var owner = node.ownerDocument;
    return owner !== null && owner !== undefined &&
      typeof owner.contentType === 'string' && owner.contentType !== 'text/html';
  }
  Object.defineProperty(Element.prototype, 'innerHTML', {
    get: function (this: NodeRecord) { return globalThis.__zipInnerHTML(this, xmlOwner(this)); },
    set: function (this: NodeRecord, value: unknown) {
      globalThis.__zipSetInnerHTML(
        this, value === null ? '' : String(value), xmlOwner(this));
    },
    configurable: true
  });

  Object.defineProperty(Element.prototype, 'outerHTML', {
    get: function (this: NodeRecord) { return globalThis.__zipOuterHTML(this, xmlOwner(this)); },
    set: function (this: NodeRecord, value: unknown) {
      globalThis.__zipSetOuterHTML(this, value === null ? '' : String(value));
    },
    configurable: true
  });

  var NODE_TYPES: [string, number][] = [
    ['ELEMENT_NODE', 1], ['ATTRIBUTE_NODE', 2], ['TEXT_NODE', 3],
    ['CDATA_SECTION_NODE', 4], ['ENTITY_REFERENCE_NODE', 5], ['ENTITY_NODE', 6],
