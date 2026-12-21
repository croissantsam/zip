    if (given < required) {
      throw new TypeError(
        "Failed to execute '" + name + "': " + required +
        ' arguments required, but only ' + given + ' present.'
      );
    }
  }

  function staticList(nodes: NodeRecord[]): object {
    var list = Object.create(NodeList.prototype);
    for (var index = 0; index < nodes.length; index++) {
      Object.defineProperty(list, index, {
        value: nodes[index], writable: false, enumerable: true, configurable: true
      });
    }
    staticNodes.set(list, nodes);
    return list;
  }

  var parentNodeMethods = {
    querySelector: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelector', 1, arguments.length);
      var found = globalThis.__zipQuerySelector(this, String(selector));
      return found === undefined ? null : found;
    },
    querySelectorAll: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelectorAll', 1, arguments.length);
      return staticList(globalThis.__zipQueryAll(this, String(selector)) as NodeRecord[]);
    },
    append: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), null);
    },
    prepend: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), this.firstChild);
    },
    // "Replace all with node within this": every child goes, then the one node
    // lands, under one mutation record. The host removes the children at once,
    // so an observer sees one record and not one per child.
    replaceChildren: function (this: NodeRecord) {
      var nodes = convertNodes(this, arguments);
      var node: NodeRecord | null = null;
      if (nodes.length === 1) {
        node = nodes[0]!;
      } else if (nodes.length > 1) {
        node = collectNodes(this, nodes);
      }
      globalThis.__zipReplaceAll(this, node);
    }
  };
  (globalThis as unknown as { __zipParentNode: unknown }).__zipParentNode = parentNodeMethods;
  var PARENT_NODE_NAMES = ['querySelector', 'querySelectorAll', 'append', 'prepend', 'replaceChildren'];
  for (var parentName = 0; parentName < PARENT_NODE_NAMES.length; parentName++) {
    Object.defineProperty(Element.prototype, PARENT_NODE_NAMES[parentName]!, {
      value: (parentNodeMethods as Record<string, unknown>)[PARENT_NODE_NAMES[parentName]!],
      writable: true, configurable: true
    });
  }

  // A document fragment is a ParentNode too. Its object is built by the host,
  // which copies only the names of its own table, and a clone or a shadow root
  // never goes through that copy, so the whole set belongs on the prototype.
  PARENT_NODE_NAMES.forEach(function (name: string) {
    Object.defineProperty(DocumentFragment.prototype, name, {
      value: (parentNodeMethods as Record<string, unknown>)[name], writable: true, configurable: true
    });
  });

  // The position of an `insertAdjacent` call, checked before anything else.
  function adjacentPosition(position: unknown): string {
    var where = String(position).toLowerCase();
    if (where !== 'beforebegin' && where !== 'afterbegin' &&
        where !== 'beforeend' && where !== 'afterend') {
      throw new (DOMException as unknown as new (message: string, name: string) => Error)(
        "The value provided ('" + position + "') is not one of 'beforeBegin', " +
        "'afterBegin', 'beforeEnd', or 'afterEnd'.", 'SyntaxError'
      );
    }
    return where;
  }

  // Inserts `node` at one of the four positions around `context`. An element
  // with no parent has nowhere to insert, so the call inserts nothing.
  function insertAdjacentNode(context: NodeRecord, where: string, node: NodeRecord): NodeRecord | null {
    var parent: NodeRecord | null | undefined;
    var reference: NodeRecord | null | undefined;
    if (where === 'beforebegin' || where === 'afterend') {
      parent = context.parentNode;
      if (parent === null || parent === undefined) {
        return null;
      }
      reference = where === 'beforebegin' ? context : context.nextSibling;
    } else {
      parent = context;
      reference = where === 'afterbegin' ? context.firstChild : null;
    }
    // The pre-insertion checks still apply, so a document parent refuses a
    // second element or a text node with a HierarchyRequestError.
    parent!.insertBefore(node, reference as NodeRecord | null);
    return node;
  }

  var elementMethods = {
    matches: function (this: NodeRecord, selector: unknown) {
      requireArguments('matches', 1, arguments.length);
      return globalThis.__zipMatches(this, String(selector)) === true;
    },
    insertAdjacentElement: function (this: NodeRecord, position: unknown, element: unknown) {
      requireArguments('insertAdjacentElement', 2, arguments.length);
      var where = adjacentPosition(position);
      if (!(element instanceof Element)) {
        throw new TypeError(
          "Failed to execute 'insertAdjacentElement': The provided value is " +
          "not of type 'Element'."
        );
      }
      return insertAdjacentNode(this, where, element as NodeRecord);
    },
    insertAdjacentText: function (this: NodeRecord, position: unknown, data: unknown) {
      requireArguments('insertAdjacentText', 2, arguments.length);
      var where = adjacentPosition(position);
      insertAdjacentNode(this, where, documentOf(this).createTextNode(String(data)));
    },
    closest: function (this: NodeRecord, selector: unknown) {
      requireArguments('closest', 1, arguments.length);
      var found = globalThis.__zipClosest(this, String(selector));
      return found === undefined ? null : found;
    }
  };
  Object.defineProperty(Element.prototype, 'matches', {
    value: elementMethods.matches, writable: true, configurable: true
  });
  Object.defineProperty(Element.prototype, 'webkitMatchesSelector', {
    value: elementMethods.matches, writable: true, configurable: true
  });
  Object.defineProperty(Element.prototype, 'closest', {
    value: elementMethods.closest, writable: true, configurable: true
  });
  ['insertAdjacentElement', 'insertAdjacentText'].forEach(function (name: string) {
    Object.defineProperty(Element.prototype, name, {
      value: (elementMethods as Record<string, unknown>)[name], writable: true, configurable: true
    });
  });

