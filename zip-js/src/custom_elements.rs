//! `customElements`: the registry of the defined custom element names, the
//! upgrade of an element to its custom class, and the connected and
//! disconnected callbacks.
//!
//! The registry holds one definition per name: the constructor, the local name
//! it extends (`extends` of the options, for a customized built-in) and the
//! lifecycle callbacks read from its prototype at `define` time. A registry is
//! the global `customElements`, or an instance of `CustomElementRegistry` that
//! a shadow root takes in its `customElementRegistry` option.
//!
//! An element is a custom element candidate when it is an HTML element whose
//! local name is a valid custom element name, or when it carries an `is`
//! attribute that names a definition. The upgrade sets the prototype of the
//! element to the prototype of the constructor and runs the constructor with
//! the element as `this`: the constructor of the class calls `super()`, and
//! the `HTMLElement` constructor here returns the element that is being
//! upgraded (or a fresh element for `new MyElement()`).
//!
//! The host calls the hooks after a tree write: `__zipPostConnection` walks the
//! new subtree, so a newly connected element upgrades and runs its
//! `connectedCallback`, and the [`disconnect_before`] helper runs the
//! `disconnectedCallback` of a subtree that leaves the document before the
//! write. `moveBefore` calls `__zipCustomElementMoved`, which runs
//! `connectedMoveCallback` or the disconnected/connected pair.

use super::bindings::{error, node_from_object, node_object, set_function, string};
use super::realm;
use super::with_session_mut;
use crate::ScriptError;
use std::cell::Cell;
use v8::{Array, FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Whether the realm defined a custom element, or used a custom element
/// registry. A page that does neither skips the hooks.
static ACTIVE: crate::realm_local::RealmLocal<Cell<bool>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The customized built-in definitions of the realm: name and extended tag.
static DEFINED_BUILTINS: crate::realm_local::RealmLocal<
    std::cell::RefCell<std::collections::HashSet<(String, String)>>,
> = crate::realm_local::RealmLocal::new(Default::default);

/// Reports whether any custom element definition is in use on this thread.
pub(crate) fn active() -> bool {
    ACTIVE.with(|cell| cell.get())
}

/// Clears the flag with the realms of the page.
pub(crate) fn clear() {
    ACTIVE.clear_active();
    DEFINED_BUILTINS.clear_active();
}

/// Upgrades the custom element candidates under `nodes`, even when detached.
pub(crate) fn upgrade_nodes(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if !active() || nodes.is_empty() {
        return;
    }
    call_nodes_hook(scope, "__zipCustomElementUpgrade", nodes);
}

/// Reports whether a customized built-in definition extends `local_name`.
pub(crate) fn builtin_defined(name: &str, local_name: &str) -> bool {
    DEFINED_BUILTINS.with(|set| {
        set.borrow()
            .contains(&(name.to_owned(), local_name.to_owned()))
    })
}

/// The registry, the custom element state and the hooks.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipCustomElementClasses === true) {
    return;
  }
  globalThis.__zipCustomElementClasses = true;

  var XHTML = 'http://www.w3.org/1999/xhtml';

  // A valid custom element name: a lowercase ASCII letter, one hyphen, and no
  // uppercase ASCII letter anywhere.
  var VALID = /^[a-z][^A-Z]*-[^A-Z]*$/;
  // The names the standard keeps for its own use.
  var RESERVED = {
    'annotation-xml': true, 'color-profile': true, 'font-face': true,
    'font-face-src': true, 'font-face-uri': true, 'font-face-format': true,
    'font-face-name': true, 'missing-glyph': true
  };

  // The HTML tags that a customized built-in can extend.
  var BUILTIN = {
    a: true, abbr: true, address: true, area: true, article: true,
    aside: true, audio: true, b: true, base: true, bdi: true, bdo: true,
    blockquote: true, body: true, br: true, button: true, canvas: true,
    caption: true, cite: true, code: true, col: true, colgroup: true,
    data: true, datalist: true, dd: true, del: true, details: true,
    dfn: true, dialog: true, div: true, dl: true, dt: true, em: true,
    embed: true, fieldset: true, figcaption: true, figure: true,
    footer: true, form: true, h1: true, h2: true, h3: true, h4: true,
    h5: true, h6: true, head: true, header: true, hgroup: true, hr: true,
    html: true, i: true, iframe: true, img: true, input: true,
    ins: true, kbd: true, label: true, legend: true, li: true, link: true,
    main: true, map: true, mark: true, menu: true, meta: true, meter: true,
    nav: true, noscript: true, object: true, ol: true, optgroup: true,
    option: true, output: true, p: true, picture: true, pre: true,
    progress: true, q: true, rp: true, rt: true, ruby: true, s: true,
    samp: true, script: true, search: true, section: true, select: true,
    slot: true, small: true, source: true, span: true, strong: true,
    style: true, sub: true, summary: true, sup: true, table: true,
    tbody: true, td: true, template: true, textarea: true, tfoot: true,
    th: true, thead: true, time: true, title: true, tr: true,
    track: true, u: true, ul: true, var: true, video: true, wbr: true
  };

  function isValidName(name) {
    return typeof name === 'string' && VALID.test(name) && RESERVED[name] !== true;
  }

  function syntaxError(message) {
    return new DOMException(message, 'SyntaxError');
  }

  // element -> {state: 'custom' | 'undefined' | 'failed', def, registry}
  var STATES = new WeakMap();
  // element -> the registry an element took from a createElement option
  var ELEMENT_REGISTRY = new WeakMap();
  // shadow root -> the registry its attachShadow option gave it
  var ROOT_REGISTRY = new WeakMap();
  // registry object -> {definitions, constructors, waiting, roots}
  var REGISTRIES = new WeakMap();
  // constructor -> definition, for `new MyElement()`
  var CTOR_DEFS = new Map();

  function report(error) {
    if (typeof globalThis.reportError === 'function') {
      try {
        globalThis.reportError(error);
      } catch (ignored) {}
    }
  }

  // Returns the state record of one registry object.
  function recordOf(registry) {
    var record = REGISTRIES.get(registry);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function activateLocal() {
    globalThis.__zipCustomElementsActive = true;
    if (typeof globalThis.__zipMarkCustomElements === 'function') {
      globalThis.__zipMarkCustomElements();
    }
  }

  function CustomElementRegistry() {
    if (new.target === undefined) {
      throw new TypeError(
        "Class constructor CustomElementRegistry cannot be invoked without 'new'");
    }
    var record = {
      registry: this,
      definitions: new Map(),
      constructors: new Map(),
      waiting: new Map(),
      roots: new Set()
    };
    REGISTRIES.set(this, record);
  }
  Object.defineProperty(CustomElementRegistry.prototype, Symbol.toStringTag, {
    value: 'CustomElementRegistry', configurable: true
  });

  CustomElementRegistry.prototype.define = function define(name, constructor, options) {
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'define': 2 arguments required.");
    }
    var record = recordOf(this);
    var key = String(name);
    if (!isValidName(key)) {
      throw syntaxError("'" + key + "' is not a valid custom element name");
    }
    if (typeof constructor !== 'function') {
      throw new TypeError('The constructor is not callable');
    }
    if (record.definitions.has(key)) {
      throw new DOMException(
        "the name '" + key + "' is already defined", 'NotSupportedError');
    }
    if (record.constructors.has(constructor)) {
      throw new DOMException(
        'the constructor is already registered', 'NotSupportedError');
    }
    var extendsName = null;
    if (options !== undefined && options !== null) {
      var ext = options['extends'];
      if (ext !== undefined) {
        var extName = String(ext);
        if (BUILTIN[extName] !== true) {
          throw new DOMException(
            "'" + extName + "' is not a valid built-in element to extend",
            'NotSupportedError');
        }
        extendsName = extName;
      }
    }
    var prototype = constructor.prototype;
    if (prototype === null ||
        (typeof prototype !== 'object' && typeof prototype !== 'function')) {
      throw new TypeError('The constructor has no prototype');
    }
    function callback(name) {
      var value = prototype[name];
      return typeof value === 'function' ? value : null;
    }
    var definition = {
      name: key,
      ctor: constructor,
      extends: extendsName,
      registry: this,
      callbacks: {
        connected: callback('connectedCallback'),
        disconnected: callback('disconnectedCallback'),
        connectedMove: callback('connectedMoveCallback'),
        attributeChanged: callback('attributeChangedCallback')
      }
    };
    activateLocal();
    record.definitions.set(key, definition);
    record.constructors.set(constructor, definition);
    CTOR_DEFS.set(constructor, definition);
    if (extendsName !== null &&
        typeof globalThis.__zipCustomElementDefineNote === 'function') {
      globalThis.__zipCustomElementDefineNote(key, extendsName);
    }

    // Upgrade the elements that already exist in the document, or in a shadow
    // root whose registry this one is.
    var found = [];
    if (this === GLOBAL) {
      collectUpgrades(globalThis.document, definition, this, found);
    }
    record.roots.forEach(function (root) {
      collectUpgrades(root, definition, this, found);
    }, this);
    var upgraded = [];
    for (var index = 0; index < found.length; index++) {
      var element = found[index];
      if (upgrade(element, definition, this) === true) {
        upgraded.push(element);
      }
    }
    for (var second = 0; second < upgraded.length; second++) {
      var connected = upgraded[second];
      if (connected.isConnected === true) {
        callCallback(definition.callbacks.connected, connected);
      }
    }

    var waiting = record.waiting.get(key);
    if (waiting !== undefined) {
      record.waiting.delete(key);
      for (var waiter = 0; waiter < waiting.length; waiter++) {
        waiting[waiter](constructor);
      }
    }
  };

  CustomElementRegistry.prototype.get = function get(name) {
    var record = recordOf(this);
    var definition = record.definitions.get(String(name));
    return definition === undefined ? undefined : definition.ctor;
  };

  CustomElementRegistry.prototype.getName = function getName(constructor) {
    var record = recordOf(this);
    var definition = record.constructors.get(constructor);
    return definition === undefined ? null : definition.name;
  };

  CustomElementRegistry.prototype.whenDefined = function whenDefined(name) {
    var record = recordOf(this);
    var key = String(name);
    if (!isValidName(key)) {
      return Promise.reject(
        syntaxError("'" + key + "' is not a valid custom element name"));
    }
    var defined = record.definitions.get(key);
    if (defined !== undefined) {
      return Promise.resolve(defined.ctor);
    }
    return new Promise(function (resolve) {
      var waiting = record.waiting.get(key);
      if (waiting === undefined) {
        waiting = [];
        record.waiting.set(key, waiting);
      }
      waiting.push(resolve);
    });
  };

  // Walks `node` and its shadow-including descendants in tree order. The
  // contents of a template never connect, so the walk does not enter them.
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
  var NativeHTMLElement = globalThis.HTMLElement;
  function HTMLElement() {
    if (new.target === undefined || new.target === HTMLElement) {
      throw new TypeError('Illegal constructor');
    }
    if (CONSTRUCTING !== null && CONSTRUCTING.ctor === new.target &&
        CONSTRUCTING.used === false) {
      CONSTRUCTING.used = true;
      Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
      return CONSTRUCTING.element;
    }
    var definition = CTOR_DEFS.get(new.target);
    if (definition === undefined) {
      throw new TypeError('Illegal constructor');
    }
    var localName = definition.extends !== null ? definition.extends : definition.name;
    var element = typeof globalThis.__zipCustomCreate === 'function'
      ? globalThis.__zipCustomCreate(localName) : undefined;
    if (element === undefined || element === null) {
      throw new TypeError('Illegal constructor');
    }
    if (definition.extends !== null) {
      element.setAttribute('is', definition.name);
    }
    STATES.set(element, {
      state: 'custom', def: definition, registry: definition.registry, connected: false
    });
    Object.setPrototypeOf(element, definition.ctor.prototype);
    return element;
  }
  Object.defineProperty(HTMLElement, 'name', {value: 'HTMLElement', configurable: true});
  Object.defineProperty(HTMLElement, 'length', {value: 0, configurable: true});
  HTMLElement.prototype = NativeHTMLElement.prototype;
  var hasInstance = Object.getOwnPropertyDescriptor(
    NativeHTMLElement, Symbol.hasInstance);
  if (hasInstance !== undefined) {
    // A parsed element keeps `Element.prototype`, so the interface check of
    // `HTMLElement` must still read the node kind when `this` is the wrapper
    // below. A subclass keeps the prototype-chain check.
    Object.defineProperty(HTMLElement, Symbol.hasInstance, {
      value: function (value) {
        if (this === HTMLElement || this === NativeHTMLElement) {
          return hasInstance.value.call(NativeHTMLElement, value);
        }
        return Function.prototype[Symbol.hasInstance].call(this, value);
      },
      configurable: true
    });
  }
  Object.defineProperty(HTMLElement.prototype, 'constructor', {
    value: HTMLElement, writable: true, configurable: true
  });
  globalThis.HTMLElement = HTMLElement;

  // A custom element is not an HTMLUnknownElement.
  var Unknown = globalThis.HTMLUnknownElement;
  if (Unknown !== undefined && Unknown !== null) {
    var unknownInstance = Object.getOwnPropertyDescriptor(Unknown, Symbol.hasInstance);
    if (unknownInstance !== undefined && typeof unknownInstance.value === 'function') {
      var previousInstance = unknownInstance.value;
      Object.defineProperty(Unknown, Symbol.hasInstance, {
        value: function (value) {
          var state = STATES.get(value);
          if (state !== undefined && state.state === 'custom') {
            return false;
          }
          return previousInstance.call(this, value);
        },
        configurable: true
      });
    }
  }

  // Backs `super()` in a class that extends a built-in HTML interface. The
  // interface constructor calls this with the derived constructor and its tag.
  globalThis.__zipCustomConstruct = function (target, localName) {
    if (CONSTRUCTING !== null && CONSTRUCTING.ctor === target &&
        CONSTRUCTING.used === false) {
      CONSTRUCTING.used = true;
      Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
      return CONSTRUCTING.element;
    }
    var definition = CTOR_DEFS.get(target);
    if (definition === undefined || definition.extends === null ||
        definition.extends !== localName) {
      return undefined;
    }
    var element = typeof globalThis.__zipCustomCreate === 'function'
      ? globalThis.__zipCustomCreate(localName) : undefined;
    if (element === undefined || element === null) {
      return undefined;
    }
    element.setAttribute('is', definition.name);
    STATES.set(element, {
      state: 'custom', def: definition, registry: definition.registry, connected: false
    });
    Object.setPrototypeOf(element, definition.ctor.prototype);
    return element;
  };

  // Creates the global registry.
  var GLOBAL = new CustomElementRegistry();
  Object.defineProperty(globalThis, 'customElements', {
    value: GLOBAL, writable: false, enumerable: true, configurable: true
  });
  globalThis.CustomElementRegistry = CustomElementRegistry;

  // Element.customElementRegistry.
  Object.defineProperty(Element.prototype, 'customElementRegistry', {
    get: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        return undefined;
      }
      return registryFor(this);
    },
    configurable: true
  });

  // ShadowRoot.customElementRegistry.
  if (globalThis.ShadowRoot !== undefined) {
    Object.defineProperty(globalThis.ShadowRoot.prototype, 'customElementRegistry', {
      get: function () {
        if (this === null || typeof this !== 'object') {
          return undefined;
        }
        return registryFor(this);
      },
      configurable: true
    });
  }

  globalThis.__zipCustomElementUpgradeCandidate = function (element) {
    return upgradeCandidateLocal(element);
  };

  // The hook of `document.createElement` and `createElementNS`: an element the
  // creator made takes its `is` and registry options and upgrades at once.
  globalThis.__zipCustomElementCreated = function (element, options) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
      return;
    }
    if (element.namespaceURI !== XHTML) {
      return;
    }
    var registryOption;
    if (options !== undefined && options !== null &&
        (typeof options === 'object' || typeof options === 'function')) {
      registryOption = options.customElementRegistry;
      if (registryOption !== undefined && registryOption !== null) {
        activateLocal();
      }
      var isOption = options.is;
      if (isOption !== undefined && isOption !== null) {
        element.setAttribute('is', String(isOption));
      }
    }
    ELEMENT_REGISTRY.set(element,
      registryOption === undefined ? documentRegistry(element) : registryOption);
    upgradeCandidate(element);
  };

  // The hook of `attachShadow`: a shadow root with a scoped registry.
  globalThis.__zipCustomElementShadowRoot = function (root, registry) {
    if (root === null || typeof root !== 'object') {
      return;
    }
    ROOT_REGISTRY.set(root, registry === undefined ? null : registry);
    var record = REGISTRIES.get(registry);
    if (record !== undefined) {
      record.roots.add(root);
    }
  };

  // The hook after an insertion: a newly connected element upgrades and runs
  // its `connectedCallback`.
  globalThis.__zipCustomElementConnected = function (nodes, connectedFlag) {
    if (globalThis.__zipCustomElementsActive !== true) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    var hasFlag = arguments.length > 1;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (element) {
        if (element.nodeType !== 1) {
          return;
        }
        var connected = hasFlag ? connectedFlag === true : element.isConnected === true;
        if (!connected) {
          return;
        }
        var state = upgradeCandidate(element);
        if (state !== undefined && state.state === 'custom' &&
            state.connected !== true) {
          state.connected = true;
          callCallback(state.def.callbacks.connected, element);
        }
      });
    }
  };

  // Upgrades candidate elements even while their target is disconnected.
  globalThis.__zipCustomElementUpgrade = function (nodes) {
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (element) {
        if (element.nodeType !== 1) {
          return;
        }
        if (typeof globalThis.__zipAdoptElement === 'function') {
          globalThis.__zipAdoptElement(element);
        }
        upgradeCandidate(element);
      });
    }
  };

  // Calls the disconnected callbacks of a subtree that was connected when the
  // parser unlinked it, even though it is already detached now.
  globalThis.__zipCustomElementDisconnectForced = function (nodes) {
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node === null || typeof node !== 'object') {
        continue;
      }
      walk(node, function (element) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = STATES.get(element);
        if (state !== undefined && state.state === 'custom' &&
            state.connected === true) {
          state.connected = false;
          callCallback(state.def.callbacks.disconnected, element);
        }
      });
    }
  };

  // The hook before a removal: the disconnected callbacks of a connected
  // subtree run while the subtree is still connected, as the standard says.
  globalThis.__zipCustomElementDisconnect = function (nodes) {
    if (globalThis.__zipSuppressConnection === true ||
        globalThis.__zipCustomElementsActive !== true) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node === null || typeof node !== 'object' || node.isConnected !== true) {
        continue;
      }
      walk(node, function (element) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = STATES.get(element);
        if (state !== undefined && state.state === 'custom') {
          state.connected = false;
          callCallback(state.def.callbacks.disconnected, element);
        }
      });
    }
  };

  // The hook after `moveBefore`: the moved node stays connected, and each
  // custom element in its shadow-including subtree runs `connectedMoveCallback`
  // when it has one, otherwise `disconnectedCallback` then `connectedCallback`.
  globalThis.__zipCustomElementMoved = function (node) {
    if (node === null || typeof node !== 'object' || node.isConnected !== true) {
      return;
    }
    walk(node, function (element) {
      if (element.nodeType !== 1) {
        return;
      }
      var state = upgradeCandidate(element);
      if (state === undefined || state.state !== 'custom') {
        return;
      }
      state.connected = true;
      var callbacks = state.def.callbacks;
      try {
        if (callbacks.connectedMove !== null) {
          callbacks.connectedMove.call(element);
        } else {
          if (callbacks.disconnected !== null) {
            callbacks.disconnected.call(element);
          }
          if (callbacks.connected !== null) {
            callbacks.connected.call(element);
          }
        }
      } catch (error) {
        report(error);
      }
    });
  };

  // Kept for the registry surface: the callbacks of a definition.
  globalThis.__zipCustomElementCallbacks = function (element) {
    var state = STATES.get(element);
    return state === undefined || state.state !== 'custom' ? null : state.def.callbacks;
  };
  globalThis.__zipCustomElementFormAssociated = function (element) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
      return false;
    }
    var state = STATES.get(element);
    var definition = state !== undefined && state.def !== undefined
      ? state.def : definitionFor(element);
    if (definition === undefined) return false;
    try {
      return definition.ctor.formAssociated === true;
    } catch (error) {
      return false;
    }
  };
})();
"#;

/// Runs the creation hook after `document.createElement` or
/// `createElementNS` builds an element: the element takes its options and
/// upgrades at once.
pub(crate) fn created(
    scope: &mut PinScope<'_, '_>,
    element: Local<'_, v8::Object>,
    options: Local<'_, Value>,
    owner: Local<'_, v8::Object>,
    html_namespace: bool,
) {
    if !active() && options.is_null_or_undefined() {
        if html_namespace && let Some(key) = string(scope, "__zipDefaultRegistry") {
            let _ = element.set(scope, key.into(), owner.into());
        }
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipCustomElementCreated") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let _ = hook.call(scope, global.into(), &[element.into(), options]);
}

/// Installs `customElements` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES)
        .ok_or_else(|| error("cannot allocate the custom element registry"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the custom element registry"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the custom element registry"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipCustomCreate", host_create);
    set_function(scope, global, "__zipMarkCustomElements", mark_active);
    set_function(scope, global, "__zipCustomElementDefineNote", define_note);
    Ok(())
}

/// Records a customized built-in definition that the registry created.
fn define_note(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let local_name = arguments.get(1).to_rust_string_lossy(scope);
    DEFINED_BUILTINS.with(|set| {
        set.borrow_mut().insert((name, local_name));
    });
}

/// Marks the custom element hooks active for this page.
fn mark_active(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    ACTIVE.with(|cell| cell.set(true));
}

/// Creates an element node in the document of the current realm.
///
/// The `HTMLElement` constructor of the module calls this for `new MyElement()`:
/// the element is detached, belongs to the document `document` of the realm and
/// has the prototype the module then sets.
fn host_create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let local_name = arguments.get(0).to_rust_string_lossy(scope);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "document") else {
        return;
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(root) = node_from_object(scope, document) else {
        return;
    };
    let Some(node) = with_session_mut(|session| session.document.create_element(&local_name))
    else {
        return;
    };
    let object = node_object(scope, node);
    if let Some(owner_key) = string(scope, "__zipOwner") {
        let _ = object.set(scope, owner_key.into(), document.into());
    }
    realm::remember_owner_document(node, root);
    return_value.set(object.into());
}

/// Runs the disconnected callbacks of `nodes` before a tree write removes them.
///
/// Called before the write, while the nodes are still connected: a node of a
/// detached tree reports `isConnected` false and does nothing. A move of
/// `moveBefore` sets the suppress flag, so its own hook runs the callbacks.
pub(crate) fn disconnect_before(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if !active() {
        return;
    }
    call_nodes_hook(scope, "__zipCustomElementDisconnect", nodes);
}

/// Calls one global hook with an array of node wrappers.
fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    let Some(hook) = hook(scope, name) else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let this = global(scope);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, this.into(), &[array.into()]);
}

/// Returns the global hook function of the module, when it exists.
fn hook<'s>(scope: &mut PinScope<'s, '_>, name: &str) -> Option<v8::Local<'s, v8::Function>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, name)?;
    global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
}

/// Returns the global object of the current context.
fn global<'s>(scope: &mut PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    scope.get_current_context().global(scope)
}
