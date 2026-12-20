  // A declarative shadow root: a `<template shadowrootmode>` in inserted markup
  // becomes the shadow root of its parent element, and the template leaves the
  // tree. A root inside the new shadow tree is attached too, because the walk
  // continues over the moved children.
  function attachDeclarativeChildren(parent) {
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      attachDeclarativeIn(children[index]);
    }
  }

  function attachDeclarativeIn(node, skipHost?: boolean) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (skipHost !== true && node.nodeType === 1 && node.localName === 'template') {
      var mode = node.getAttribute('shadowrootmode');
      var host = node.parentNode;
      if ((mode === OPEN || mode === CLOSED) &&
          host !== null && host !== undefined && host.nodeType === 1) {
        if (hostRecord(host) !== undefined) {
          return;
        }
        var init: { mode: unknown; delegatesFocus?: boolean; clonable?: boolean; serializable?: boolean; slotAssignment?: string } = { mode: mode };
        if (node.hasAttribute('shadowrootdelegatesfocus')) init.delegatesFocus = true;
        if (node.hasAttribute('shadowrootclonable')) init.clonable = true;
        if (node.hasAttribute('shadowrootserializable')) init.serializable = true;
        var assignment = node.getAttribute('shadowrootslotassignment');
        if (assignment !== null && templateLower(assignment) === 'manual') {
          init.slotAssignment = 'manual';
        }
        var root = null;
        try {
          root = host.attachShadow(init);
        } catch (error) {
          root = null;
        }
        if (root === null) {
          return;
        }
        if (node.hasAttribute('shadowrootcustomelementregistry') &&
            typeof globalThis.__zipCustomElementShadowRoot === 'function') {
          globalThis.__zipCustomElementShadowRoot(root, null);
        }
        var created = hostRecord(host);
        if (created !== undefined) {
          created.declarative = true;
          created.availableToInternals = true;
        }
        var createdRoot = rootRecord(root);
        if (createdRoot !== undefined) {
          createdRoot.declarative = true;
          createdRoot.availableToInternals = true;
        }
        if (node.content !== null && node.content !== undefined) {
          root.appendChild(node.content);
        }
        if (typeof globalThis.__zipAdoptTree === 'function') {
          globalThis.__zipAdoptTree(root);
        }
        node.__zipDeclarativeRoot = root;
        node.__zipDeclarativeHost = host;
        host.removeChild(node);
        attachDeclarativeChildren(root);
        return;
      }
    }
    attachDeclarativeChildren(node);
    if (node.nodeType === 1 && node.localName === 'template' &&
        node.content !== null && node.content !== undefined) {
      attachDeclarativeChildren(node.content);
    }
  }

  globalThis.__zipAttachDeclarativeShadowRoots = function (nodes: ArrayLike<unknown>) {
    for (var index = 0; index < nodes.length; index++) {
      attachDeclarativeIn(nodes[index], true);
    }
  };

