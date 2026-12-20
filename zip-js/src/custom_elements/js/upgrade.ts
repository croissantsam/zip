  var shadowRootOf = null;
  function walk(node, visit) {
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
        shadowRootOf = globalThis.__zipShadowRootOf;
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
  function documentRealmOf(element) {
    try {
      var document = element.ownerDocument;
      if (document === null || document === undefined) {
        return null;
      }
      var view = document.defaultView;
      return view === null || view === undefined ? null : view;
    } catch (error) {
      return null;
    }
  }

  function viewRegistry(view) {
    if (view === null || view === undefined) {
      return GLOBAL;
    }
    var registry = view.customElements;
    return registry === undefined || registry === null ? GLOBAL : registry;
  }

  // The global registry of the node document of an element.
  function documentRegistry(element) {
    return viewRegistry(documentRealmOf(element));
  }

  // The global registry of the document that created an element.
  function creationRegistry(document) {
    try {
      return viewRegistry(document.defaultView);
    } catch (error) {
      return GLOBAL;
    }
  }

  // Returns the registry of an element: its own, the one of the shadow root
  // that holds it, or the global registry of its node document.
  function registryFor(element) {
    var own = ELEMENT_REGISTRY.get(element);
    if (own !== undefined) {
      return own;
    }
    // An HTML element a creator made before any definition kept the global
    // registry of its document at creation. The note records that document,
    // so a move under a scoped registry or adoption does not change it.
    var origin = element.__zipDefaultRegistry;
    if (origin !== undefined && origin !== null) {
      return creationRegistry(origin);
    }
    var ancestor = element.parentNode;
    while (ancestor !== null && ancestor !== undefined) {
      var inherited = ELEMENT_REGISTRY.get(ancestor);
      if (inherited !== undefined) {
        return inherited;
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
          return chosen;
        }
        return documentRegistry(element);
      }
    }
    return documentRegistry(element);
  }

  // Returns the definition an element names in its registry, or undefined.
  function definitionFor(element) {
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
    var name;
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
  function isCandidate(element) {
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
  var CONSTRUCTING = null;

  // Upgrades `element` to `definition`. Returns true when the constructor ran.
  function upgrade(element, definition, registry) {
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
      Reflect.construct(definition.ctor, [], definition.ctor);
    } catch (error) {
      STATES.set(element, {state: 'failed', def: definition, registry: registry});
      report(error);
    } finally {
      CONSTRUCTING = previous;
    }
    return true;
  }

  function callCallback(callback, element) {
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
  function upgradeCandidate(element) {
    var view = documentRealmOf(element);
    if (view !== null && view !== globalThis &&
        typeof view.__zipCustomElementUpgradeCandidate === 'function') {
      return view.__zipCustomElementUpgradeCandidate(element);
    }
    return upgradeCandidateLocal(element);
  }

  function upgradeCandidateLocal(element) {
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
  function collectUpgrades(root, definition, registry, found) {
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
