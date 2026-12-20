  // ---- the tree, read through the bindings -------------------------------

  function parentOf(node) {
    if (node.nodeType === 2) {
      var owner = node.ownerElement;
      return owner === undefined ? null : owner;
    }
    var parent = node.parentNode;
    return parent === undefined ? null : parent;
  }

  function childrenOf(node) {
    var out = [];
    if (node.nodeType === 2) {
      return out;
    }
    var child = node.firstChild;
    while (child !== null && child !== undefined) {
      out.push(child);
      child = child.nextSibling;
    }
    return out;
  }

  function attributesOf(node) {
    var out = [];
    if (node.nodeType !== 1) {
      return out;
    }
    var list = node.attributes;
    if (!list) {
      return out;
    }
    for (var index = 0; index < list.length; index += 1) {
      var item = typeof list.item === 'function' ? list.item(index) : list[index];
      if (item !== null && item !== undefined) {
        out.push(item);
      }
    }
    return out;
  }

  function rootOf(node) {
    var current = node;
    for (;;) {
      var parent = parentOf(current);
      if (parent === null) {
        return current;
      }
      current = parent;
    }
  }

  function documentOf(node) {
    if (node.nodeType === 9) {
      return node;
    }
    return node.ownerDocument || node;
  }

  // ---- document order ----------------------------------------------------

  var orderState = null;

  function orderStateOf() {
    if (orderState === null) {
      orderState = {indexes: new Map(), roots: new Map(), nextRoot: 0};
    }
    return orderState;
  }

  function indexInParent(state, node) {
    var parent = parentOf(node);
    if (parent === null) {
      return 0;
    }
    var table = state.indexes.get(parent);
    if (table === undefined) {
      table = new Map();
      var index = 0;
      var child = parent.firstChild;
      while (child !== null && child !== undefined) {
        table.set(child, index);
        index += 1;
        child = child.nextSibling;
      }
      state.indexes.set(parent, table);
    }
    var found = table.get(node);
    return found === undefined ? 0 : found;
  }

  function rootId(state, root) {
    var id = state.roots.get(root);
    if (id === undefined) {
      id = state.nextRoot;
      state.nextRoot += 1;
      state.roots.set(root, id);
    }
    return id;
  }

  // An element comes before its attributes, and an attribute before the
  // children of its element: the path of an attribute is the path of its
  // element, so a shorter path sorts first, and the rank orders the attributes
  // of one element.
  function orderKey(node) {
    var state = orderStateOf();
    var path = [];
    var rank = 0;
    var current = node;
    if (node.nodeType === 2) {
      rank = 1;
      var owner = node.ownerElement;
      if (owner !== null && owner !== undefined) {
        current = owner;
      }
    }
    while (current !== null) {
      var parent = parentOf(current);
      if (parent === null) {
        break;
      }
      path.push(indexInParent(state, current));
      current = parent;
    }
    path.reverse();
    return {root: rootId(state, current), path: path, rank: rank};
  }

  function compareKeys(a, b) {
    if (a.root !== b.root) {
      return a.root - b.root;
    }
    var shared = Math.min(a.path.length, b.path.length);
    for (var index = 0; index < shared; index += 1) {
      if (a.path[index] !== b.path[index]) {
        return a.path[index] - b.path[index];
      }
    }
    if (a.path.length !== b.path.length) {
      return a.path.length - b.path.length;
    }
    return a.rank - b.rank;
  }

  function nodeSet(items) {
    var unique = [];
    var seen = new Set();
    for (var index = 0; index < items.length; index += 1) {
      var node = items[index];
      if (node && !seen.has(node)) {
        seen.add(node);
        unique.push(node);
      }
    }
    var keys = new Map();
    unique.forEach(function (item) {
      keys.set(item, orderKey(item));
    });
    unique.sort(function (left, right) {
      return compareKeys(keys.get(left), keys.get(right));
    });
    return {k: 'nodes', items: unique};
  }

