  var shadowRootOf: ((node: CustomNode) => CustomNode | null) | null = null;
  function walk(node: CustomNode | null | undefined, visit: (node: CustomNode) => void): void {
    if (node === null || typeof node !== 'object') {
      return;
    }
    visit(node);
    var type = node.nodeType;
    if (type !== 1 && type !== 9 && type !== 11) {
      return;
    }
    if (type === 1) {
      if (node.localName === 'template' && node.content !== null &&
          node.content !== undefined) {
        return;
      }
      if (shadowRootOf === null && typeof globalThis.__zipShadowRootOf === 'function') {
        shadowRootOf = globalThis.__zipShadowRootOf as unknown as (node: CustomNode) => CustomNode | null;
      }
      var shadow = shadowRootOf === null ? null : shadowRootOf(node);
      if (shadow !== null && shadow !== undefined) {
        for (var shadowChild = shadow.firstChild; shadowChild !== null;
             shadowChild = shadowChild.nextSibling) {
          walk(shadowChild, visit);
        }
      }
    }
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      walk(child, visit);
    }
  }

  // The window of the node document of an element, or null when the document
  // has no browsing context.
  function documentRealmOf(element: CustomNode): CustomView | null {
    try {
      var document = element.ownerDocument as CustomDoc | null | undefined;
      if (document === null || document === undefined) {
        return null;
      }
      var view = document.defaultView;
      return view === null || view === undefined ? null : view;
    } catch (error) {
      return null;
    }
  }

  function viewRegistry(view: CustomView | null | undefined): object {
    if (view === null || view === undefined) {
      return GLOBAL;
    }
    var registry = view.customElements as object | null | undefined;
    return registry === undefined || registry === null ? GLOBAL : registry;
  }

  // The global registry of the node document of an element.
  function documentRegistry(element: CustomNode): object {
    return viewRegistry(documentRealmOf(element));
  }

  // The global registry of the document that created an element.
  function creationRegistry(document: CustomDoc): object {
    try {
      return viewRegistry(document.defaultView);
    } catch (error) {
      return GLOBAL;
    }
  }

  // Returns the registry of an element: its own, the one of the shadow root
  // that holds it, or the global registry of its node document.
  function registryFor(element: CustomNode): object {
    var own = ELEMENT_REGISTRY.get(element);
    if (own !== undefined) {
      return own as object;
    }
    // An HTML element a creator made before any definition kept the global
    // registry of its document at creation. The note records that document,
    // so a move under a scoped registry or adoption does not change it.
    var origin = element.__zipDefaultRegistry;
    if (origin !== undefined && origin !== null) {
      return creationRegistry(origin as CustomDoc);
    }
    var ancestor = element.parentNode;
    while (ancestor !== null && ancestor !== undefined) {
      var inherited = ELEMENT_REGISTRY.get(ancestor);
      if (inherited !== undefined) {
        return inherited as object;
      }
      ancestor = ancestor.parentNode;
    }
    var root = element;
    for (;;) {
      var parent = root.parentNode;
      if (parent === null || parent === undefined) {
        break;
      }
      root = parent;
    }
    if (typeof globalThis.__zipShadowHost === 'function') {
      var host = globalThis.__zipShadowHost(root);
      if (host !== null && host !== undefined) {
        var chosen = ROOT_REGISTRY.get(root);
        if (chosen !== undefined) {
          return chosen as object;
        }
        return documentRegistry(element);
      }
    }
    return documentRegistry(element);
  }

  // Returns the definition an element names in its registry, or undefined.
  function definitionFor(element: CustomNode): CustomDefinition | undefined {
    if (element === null || typeof element !== 'object' ||
        element.nodeType !== 1 || element.namespaceURI !== XHTML) {
      return undefined;
    }
    var localName = element.localName;
    if (typeof localName !== 'string') {
      return undefined;
    }
    var isValue = null;
    if (typeof element.getAttribute === 'function') {
      var raw = element.getAttribute('is');
      if (typeof raw === 'string' && raw !== '') {
        isValue = raw;
      }
    }
    var name: string;
    if (isValue !== null) {
      name = isValue;
    } else if (isValidName(localName)) {
      name = localName;
    } else {
      return undefined;
    }
    var registry = registryFor(element);
    var record = REGISTRIES.get(registry);
    if (record === undefined) {
      return undefined;
    }
    var definition = record.definitions.get(name);
    if (definition === undefined) {
      return undefined;
    }
    if (definition.extends !== null && definition.extends !== localName) {
      return undefined;
    }
    return definition;
  }

  // True when `element` is an HTML element that names a custom definition.
  function isCandidate(element: CustomNode): boolean {
    if (element === null || typeof element !== 'object' ||
        element.nodeType !== 1 || element.namespaceURI !== XHTML) {
      return false;
    }
    var localName = element.localName;
    if (typeof localName !== 'string') {
      return false;
    }
    if (typeof element.getAttribute === 'function') {
      var raw = element.getAttribute('is');
      if (typeof raw === 'string' && raw !== '') {
        return true;
      }
    }
    return isValidName(localName);
  }

  // The construction record of the upgrade in progress. The `HTMLElement`
  // constructor returns this element when the class that is being constructed
  // calls `super()`.
  var CONSTRUCTING: { ctor: unknown; element: CustomNode; def: CustomDefinition; used: boolean } | null = null;

  // Upgrades `element` to `definition`. Returns true when the constructor ran.
  function upgrade(element: CustomNode, definition: CustomDefinition, registry: object): boolean {
    var existing = STATES.get(element);
    if (existing !== undefined && existing.state === 'custom') {
      return false;
    }
    STATES.set(element, {state: 'custom', def: definition, registry: registry, connected: false});
    if (Object.getPrototypeOf(element) !== definition.ctor.prototype) {
      Object.setPrototypeOf(element, definition.ctor.prototype);
    }
    var frame = {ctor: definition.ctor, element: element, def: definition, used: false};
    var previous = CONSTRUCTING;
    CONSTRUCTING = frame;
    try {
      Reflect.construct(definition.ctor as unknown as Function, [], definition.ctor as unknown as Function);
    } catch (error) {
      STATES.set(element, {state: 'failed', def: definition, registry: registry});
      report(error);
    } finally {
      CONSTRUCTING = previous;
    }
    return true;
  }

  function callCallback(callback: CustomCallback | null | undefined, element: CustomNode): void {
    if (callback === null || callback === undefined) {
      return;
    }
    try {
      callback.call(element);
    } catch (error) {
      report(error);
    }
  }

  // Upgrades the unknown candidate `element` when its registry defines it.
  // The upgrade runs in the realm of the node document, which owns the
  // registry and the constructor of the definition.
  function upgradeCandidate(element: CustomNode): CustomState | undefined {
    var view = documentRealmOf(element);
    if (view !== null && (view as unknown) !== globalThis &&
        typeof view.__zipCustomElementUpgradeCandidate === 'function') {
      return view.__zipCustomElementUpgradeCandidate(element);
    }
    return upgradeCandidateLocal(element);
  }

  function upgradeCandidateLocal(element: CustomNode): CustomState | undefined {
    var state = STATES.get(element);
    if (state !== undefined && state.state === 'custom') {
      return state;
    }
    var definition = definitionFor(element);
    if (definition === undefined) {
      if (isCandidate(element) && state === undefined) {
        STATES.set(element, {
          state: 'undefined', def: undefined, registry: registryFor(element)
        });
      }
      return STATES.get(element);
    }
    upgrade(element, definition, definition.registry);
    return STATES.get(element);
  }

  // Finds the unknown candidate elements of a registered definition under
  // `root`, in shadow-including tree order.
  function collectUpgrades(root: CustomNode | null | undefined, definition: CustomDefinition, registry: object, found: CustomNode[]): void {
    if (root === null || root === undefined) {
      return;
    }
    walk(root, function (element) {
      if (element.nodeType !== 1 || element.namespaceURI !== XHTML) {
        return;
      }
      if (registryFor(element) !== registry) {
        return;
      }
      var state = STATES.get(element);
      if (state !== undefined && state.state !== 'undefined') {
        return;
      }
      var localName = element.localName;
      if (definition.extends === null) {
        if (localName !== definition.name) {
          return;
        }
      } else {
        if (localName !== definition.extends) {
          return;
        }
        var raw = typeof element.getAttribute === 'function'
          ? element.getAttribute('is') : null;
        if (raw !== definition.name) {
          return;
        }
      }
      found.push(element);
    });
  }

  // The constructor of `HTMLElement`: `new MyElement()` creates an element,
  // `super()` inside an upgrade returns the element that is being upgraded,
  // and a direct `new HTMLElement()` is an illegal constructor.
