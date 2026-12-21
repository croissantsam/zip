  // A declarative shadow root: a `<template shadowrootmode>` in inserted markup
  // becomes the shadow root of its parent element, and the template leaves the
  // tree. A root inside the new shadow tree is attached too, because the walk
  // continues over the moved children.
  function attachDeclarativeChildren(parent: ShadowElement): void {
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      attachDeclarativeIn(children[index]!);
    }
  }

  function attachDeclarativeIn(node: ShadowElement | null | undefined, skipHost?: boolean): void {
    if (node === null || typeof node !== 'object') {
      return;
    }
    var el = node as ShadowElement;
    if (skipHost !== true && el.nodeType === 1 && el.localName === 'template') {
      var mode = el.getAttribute('shadowrootmode');
      var host = el.parentNode;
      if ((mode === OPEN || mode === CLOSED) &&
          host !== null && host !== undefined && host.nodeType === 1) {
        if (hostRecord(host) !== undefined) {
          return;
        }
        var init: { mode: unknown; delegatesFocus?: boolean; clonable?: boolean; serializable?: boolean; slotAssignment?: string } = { mode: mode };
        if (el.hasAttribute('shadowrootdelegatesfocus')) init.delegatesFocus = true;
        if (el.hasAttribute('shadowrootclonable')) init.clonable = true;
        if (el.hasAttribute('shadowrootserializable')) init.serializable = true;
        var assignment = el.getAttribute('shadowrootslotassignment');
        if (assignment !== null && templateLower(assignment) === 'manual') {
          init.slotAssignment = 'manual';
        }
        var root: ShadowElement | null = null;
        try {
          root = host.attachShadow(init as unknown);
        } catch (error) {
          root = null;
        }
        if (root === null) {
          return;
        }
        if (el.hasAttribute('shadowrootcustomelementregistry') &&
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
        if (el.content !== null && el.content !== undefined) {
          root.appendChild(el.content);
        }
        if (typeof globalThis.__zipAdoptTree === 'function') {
          globalThis.__zipAdoptTree(root);
        }
        el.__zipDeclarativeRoot = root;
        el.__zipDeclarativeHost = host;
        host.removeChild(el);
        attachDeclarativeChildren(root);
        return;
      }
    }
    attachDeclarativeChildren(el);
    if (el.nodeType === 1 && el.localName === 'template' &&
        el.content !== null && el.content !== undefined) {
      attachDeclarativeChildren(el.content);
    }
  }

  (globalThis as unknown as { __zipAttachDeclarativeShadowRoots: unknown }).__zipAttachDeclarativeShadowRoots = function (nodes: ArrayLike<ShadowElement>) {
    for (var index = 0; index < nodes.length; index++) {
      attachDeclarativeIn(nodes[index], true);
    }
  };

