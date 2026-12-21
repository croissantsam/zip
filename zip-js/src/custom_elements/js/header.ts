(function () {
  'use strict';

  if (
    (globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses ===
    true
  ) {
    return;
  }
  (globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses =
    true;

  interface CustomNode {
    nodeType?: number;
    namespaceURI?: string;
    localName?: string;
    firstChild: CustomNode | null;
    nextSibling: CustomNode | null;
    parentNode?: CustomNode | null;
    ownerDocument?: CustomDoc | null;
    content?: CustomNode | null;
    __zipDefaultRegistry?: CustomNode | null;
    getAttribute?: (name: string) => string | null;
    isConnected?: boolean;
    setAttribute: (name: string, value: string) => void;
  }
  interface CustomDoc extends CustomNode {
    defaultView?: CustomView | null;
  }
  interface CustomView {
    customElements?: unknown;
    __zipCustomElementUpgradeCandidate?: (element: CustomNode) => CustomState | undefined;
  }
  interface CustomCallback {
    (this: CustomNode): unknown;
  }
  interface CustomCallbacks {
    connected: CustomCallback | null;
    disconnected: CustomCallback | null;
    connectedMove: CustomCallback | null;
    attributeChanged: CustomCallback | null;
  }
  interface CustomDefinition {
    name: string;
    ctor: { prototype: object; formAssociated?: boolean };
    extends: string | null;
    registry: object;
    callbacks: CustomCallbacks;
  }
  interface CustomState {
    state: string;
    def: CustomDefinition | undefined;
    registry: object;
    connected?: boolean;
  }
  interface CustomRegistryRecord {
    registry: object;
    definitions: Map<string, CustomDefinition>;
    constructors: Map<unknown, CustomDefinition>;
    waiting: Map<string, ((ctor: unknown) => void)[]>;
    roots: Set<CustomNode>;
  }

  var XHTML = 'http://www.w3.org/1999/xhtml';

  // A valid custom element name: a lowercase ASCII letter, one hyphen, and no
  // uppercase ASCII letter anywhere.
  var VALID = /^[a-z][^A-Z]*-[^A-Z]*$/;
  // The names the standard keeps for its own use.
  var RESERVED: Record<string, boolean> = {
    'annotation-xml': true,
    'color-profile': true,
    'font-face': true,
    'font-face-src': true,
    'font-face-uri': true,
    'font-face-format': true,
    'font-face-name': true,
    'missing-glyph': true,
  };

  // The HTML tags that a customized built-in can extend.
  var BUILTIN: Record<string, boolean> = {
    a: true,
    abbr: true,
    address: true,
    area: true,
    article: true,
    aside: true,
    audio: true,
    b: true,
    base: true,
    bdi: true,
    bdo: true,
    blockquote: true,
    body: true,
    br: true,
    button: true,
    canvas: true,
    caption: true,
    cite: true,
    code: true,
    col: true,
    colgroup: true,
    data: true,
    datalist: true,
    dd: true,
    del: true,
    details: true,
    dfn: true,
    dialog: true,
    div: true,
    dl: true,
    dt: true,
    em: true,
    embed: true,
    fieldset: true,
    figcaption: true,
    figure: true,
    footer: true,
    form: true,
    h1: true,
    h2: true,
    h3: true,
    h4: true,
    h5: true,
    h6: true,
    head: true,
    header: true,
    hgroup: true,
    hr: true,
    html: true,
    i: true,
    iframe: true,
    img: true,
    input: true,
    ins: true,
    kbd: true,
    label: true,
    legend: true,
    li: true,
    link: true,
    main: true,
    map: true,
    mark: true,
    menu: true,
    meta: true,
    meter: true,
    nav: true,
    noscript: true,
    object: true,
    ol: true,
    optgroup: true,
    option: true,
    output: true,
    p: true,
    picture: true,
    pre: true,
    progress: true,
    q: true,
    rp: true,
    rt: true,
    ruby: true,
    s: true,
    samp: true,
    script: true,
    search: true,
    section: true,
    select: true,
    slot: true,
    small: true,
    source: true,
    span: true,
    strong: true,
    style: true,
    sub: true,
    summary: true,
    sup: true,
    table: true,
    tbody: true,
    td: true,
    template: true,
    textarea: true,
    tfoot: true,
    th: true,
    thead: true,
    time: true,
    title: true,
    tr: true,
    track: true,
    u: true,
    ul: true,
    var: true,
    video: true,
    wbr: true,
  };

  function isValidName(name: unknown): boolean {
    return typeof name === 'string' && VALID.test(name) && RESERVED[name] !== true;
  }

  function syntaxError(message: unknown): DOMException {
    return new DOMException(String(message), 'SyntaxError');
  }

  // element -> {state: 'custom' | 'undefined' | 'failed', def, registry}
  var STATES = new WeakMap<CustomNode, CustomState>();
  // element -> the registry an element took from a createElement option
  var ELEMENT_REGISTRY = new WeakMap<CustomNode, unknown>();
  // shadow root -> the registry its attachShadow option gave it
  var ROOT_REGISTRY = new WeakMap<CustomNode, unknown>();
  // registry object -> {definitions, constructors, waiting, roots}
  var REGISTRIES = new WeakMap<object, CustomRegistryRecord>();
  // constructor -> definition, for `new MyElement()`
  var CTOR_DEFS = new Map<unknown, CustomDefinition>();

  function report(error: unknown): void {
    if (typeof globalThis.reportError === 'function') {
      try {
        globalThis.reportError(error);
      } catch (ignored) {}
    }
  }

  // Returns the state record of one registry object.
  function recordOf(registry: object): CustomRegistryRecord {
    var record = REGISTRIES.get(registry);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function activateLocal() {
    (globalThis as unknown as { __zipCustomElementsActive: boolean }).__zipCustomElementsActive =
      true;
    if (typeof globalThis.__zipMarkCustomElements === 'function') {
      globalThis.__zipMarkCustomElements();
    }
  }

  function CustomElementRegistry(this: object) {
    if (new.target === undefined) {
      throw new TypeError(
        "Class constructor CustomElementRegistry cannot be invoked without 'new'",
      );
    }
    var record: CustomRegistryRecord = {
      registry: this,
      definitions: new Map<string, CustomDefinition>(),
      constructors: new Map<unknown, CustomDefinition>(),
      waiting: new Map<string, ((ctor: unknown) => void)[]>(),
      roots: new Set<CustomNode>(),
    };
    REGISTRIES.set(this, record);
  }
  Object.defineProperty(CustomElementRegistry.prototype, Symbol.toStringTag, {
    value: 'CustomElementRegistry',
    configurable: true,
  });

  CustomElementRegistry.prototype.define = function define(
    this: object,
    name: unknown,
    constructor: unknown,
    options?: unknown,
  ) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'define': 2 arguments required.");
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
      throw new DOMException("the name '" + key + "' is already defined", 'NotSupportedError');
    }
    if (record.constructors.has(constructor)) {
      throw new DOMException('the constructor is already registered', 'NotSupportedError');
    }
    var extendsName = null;
    if (options !== undefined && options !== null) {
      var ext = (options as Record<string, unknown>)['extends'];
      if (ext !== undefined) {
        var extName = String(ext);
        if (BUILTIN[extName] !== true) {
          throw new DOMException(
            "'" + extName + "' is not a valid built-in element to extend",
            'NotSupportedError',
          );
        }
        extendsName = extName;
      }
    }
    var prototype = (constructor as { prototype: unknown }).prototype;
    if (prototype === null || (typeof prototype !== 'object' && typeof prototype !== 'function')) {
      throw new TypeError('The constructor has no prototype');
    }
    function callback(name: string): CustomCallback | null {
      var value = (prototype as Record<string, unknown>)[name];
      return typeof value === 'function' ? (value as CustomCallback) : null;
    }
    var definition: CustomDefinition = {
      name: key,
      ctor: constructor as CustomDefinition['ctor'],
      extends: extendsName,
      registry: this,
      callbacks: {
        connected: callback('connectedCallback'),
        disconnected: callback('disconnectedCallback'),
        connectedMove: callback('connectedMoveCallback'),
        attributeChanged: callback('attributeChangedCallback'),
      },
    };
    activateLocal();
    record.definitions.set(key, definition);
    record.constructors.set(constructor, definition);
    CTOR_DEFS.set(constructor, definition);
    if (extendsName !== null && typeof globalThis.__zipCustomElementDefineNote === 'function') {
      globalThis.__zipCustomElementDefineNote(key, extendsName);
    }

    // Upgrade the elements that already exist in the document, or in a shadow
    // root whose registry this one is.
    var found: CustomNode[] = [];
    if (this === GLOBAL) {
      collectUpgrades(globalThis.document as unknown as CustomNode, definition, this, found);
    }
    record.roots.forEach(function (this: object, root: CustomNode) {
      collectUpgrades(root, definition, this, found);
    }, this);
    var upgraded = [];
    for (var index = 0; index < found.length; index++) {
      var element = found[index]!;
      if (upgrade(element, definition, this) === true) {
        upgraded.push(element);
      }
    }
    for (var second = 0; second < upgraded.length; second++) {
      var connected = upgraded[second]!;
      if (connected.isConnected === true) {
        callCallback(definition.callbacks.connected, connected);
      }
    }

    var waiting = record.waiting.get(key);
    if (waiting !== undefined) {
      record.waiting.delete(key);
      for (var waiter = 0; waiter < waiting.length; waiter++) {
        waiting[waiter]!(constructor);
      }
    }
  };

  CustomElementRegistry.prototype.get = function get(this: object, name: unknown) {
    var record = recordOf(this);
    var definition = record.definitions.get(String(name));
    return definition === undefined ? undefined : definition.ctor;
  };

  CustomElementRegistry.prototype.getName = function getName(this: object, constructor: unknown) {
    var record = recordOf(this);
    var definition = record.constructors.get(constructor);
    return definition === undefined ? null : definition.name;
  };

  CustomElementRegistry.prototype.whenDefined = function whenDefined(this: object, name: unknown) {
    var record = recordOf(this);
    var key = String(name);
    if (!isValidName(key)) {
      return Promise.reject(syntaxError("'" + key + "' is not a valid custom element name"));
    }
    var defined = record.definitions.get(key);
    if (defined !== undefined) {
      return Promise.resolve(defined.ctor);
    }
    return new Promise(function (resolve: (value: unknown) => void) {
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
      if (node.localName === 'template' && node.content !== null && node.content !== undefined) {
        return;
      }
      if (shadowRootOf === null && typeof globalThis.__zipShadowRootOf === 'function') {
        shadowRootOf = globalThis.__zipShadowRootOf as unknown as (
          node: CustomNode,
        ) => CustomNode | null;
      }
      var shadow = shadowRootOf === null ? null : shadowRootOf(node);
      if (shadow !== null && shadow !== undefined) {
        for (
          var shadowChild = shadow.firstChild;
          shadowChild !== null;
          shadowChild = shadowChild.nextSibling
        ) {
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
    if (
      element === null ||
      typeof element !== 'object' ||
      element.nodeType !== 1 ||
      element.namespaceURI !== XHTML
    ) {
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
    if (
      element === null ||
      typeof element !== 'object' ||
      element.nodeType !== 1 ||
      element.namespaceURI !== XHTML
    ) {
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
  var CONSTRUCTING: {
    ctor: unknown;
    element: CustomNode;
    def: CustomDefinition;
    used: boolean;
  } | null = null;

  // Upgrades `element` to `definition`. Returns true when the constructor ran.
  function upgrade(element: CustomNode, definition: CustomDefinition, registry: object): boolean {
    var existing = STATES.get(element);
    if (existing !== undefined && existing.state === 'custom') {
      return false;
    }
    STATES.set(element, { state: 'custom', def: definition, registry: registry, connected: false });
    if (Object.getPrototypeOf(element) !== definition.ctor.prototype) {
      Object.setPrototypeOf(element, definition.ctor.prototype);
    }
    var frame = { ctor: definition.ctor, element: element, def: definition, used: false };
    var previous = CONSTRUCTING;
    CONSTRUCTING = frame;
    try {
      Reflect.construct(
        definition.ctor as unknown as Function,
        [],
        definition.ctor as unknown as Function,
      );
    } catch (error) {
      STATES.set(element, { state: 'failed', def: definition, registry: registry });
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
    if (
      view !== null &&
      (view as unknown) !== globalThis &&
      typeof view.__zipCustomElementUpgradeCandidate === 'function'
    ) {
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
          state: 'undefined',
          def: undefined,
          registry: registryFor(element),
        });
      }
      return STATES.get(element);
    }
    upgrade(element, definition, definition.registry);
    return STATES.get(element);
  }

  // Finds the unknown candidate elements of a registered definition under
  // `root`, in shadow-including tree order.
  function collectUpgrades(
    root: CustomNode | null | undefined,
    definition: CustomDefinition,
    registry: object,
    found: CustomNode[],
  ): void {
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
        var raw = typeof element.getAttribute === 'function' ? element.getAttribute('is') : null;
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
    if (CONSTRUCTING !== null && CONSTRUCTING.ctor === new.target && CONSTRUCTING.used === false) {
      CONSTRUCTING.used = true;
      Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
      return CONSTRUCTING.element;
    }
    var definition = CTOR_DEFS.get(new.target);
    if (definition === undefined) {
      throw new TypeError('Illegal constructor');
    }
    var localName = definition.extends !== null ? definition.extends : definition.name;
    var element =
      typeof globalThis.__zipCustomCreate === 'function'
        ? (globalThis.__zipCustomCreate(localName) as unknown as CustomNode)
        : undefined;
    if (element === undefined || element === null) {
      throw new TypeError('Illegal constructor');
    }
    if (definition.extends !== null) {
      element.setAttribute('is', definition.name);
    }
    STATES.set(element, {
      state: 'custom',
      def: definition,
      registry: definition.registry,
      connected: false,
    });
    Object.setPrototypeOf(element, definition.ctor.prototype);
    return element;
  }
  Object.defineProperty(HTMLElement, 'name', { value: 'HTMLElement', configurable: true });
  Object.defineProperty(HTMLElement, 'length', { value: 0, configurable: true });
  HTMLElement.prototype = NativeHTMLElement.prototype;
  var hasInstance = Object.getOwnPropertyDescriptor(NativeHTMLElement, Symbol.hasInstance);
  if (hasInstance !== undefined) {
    // A parsed element keeps `Element.prototype`, so the interface check of
    // `HTMLElement` must still read the node kind when `this` is the wrapper
    // below. A subclass keeps the prototype-chain check.
    Object.defineProperty(HTMLElement, Symbol.hasInstance, {
      value: function (this: unknown, value: unknown) {
        if (this === HTMLElement || this === NativeHTMLElement) {
          return hasInstance!.value.call(NativeHTMLElement, value);
        }
        return Function.prototype[Symbol.hasInstance].call(this, value);
      },
      configurable: true,
    });
  }
  Object.defineProperty(HTMLElement.prototype, 'constructor', {
    value: HTMLElement,
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as { HTMLElement: unknown }).HTMLElement = HTMLElement;

  // A custom element is not an HTMLUnknownElement.
  var Unknown = globalThis.HTMLUnknownElement;
  if (Unknown !== undefined && Unknown !== null) {
    var unknownInstance = Object.getOwnPropertyDescriptor(Unknown, Symbol.hasInstance);
    if (unknownInstance !== undefined && typeof unknownInstance.value === 'function') {
      var previousInstance = unknownInstance.value;
      Object.defineProperty(Unknown, Symbol.hasInstance, {
        value: function (this: unknown, value: CustomNode) {
          var state = STATES.get(value);
          if (state !== undefined && state.state === 'custom') {
            return false;
          }
          return previousInstance.call(this, value);
        },
        configurable: true,
      });
    }
  }

  // Backs `super()` in a class that extends a built-in HTML interface. The
  // interface constructor calls this with the derived constructor and its tag.

  interface CustomHookElement extends CustomNode {}
  interface CustomHookOptions {
    customElementRegistry?: unknown;
    is?: unknown;
  }
  interface CustomHookNodes {
    length: number;
    [index: number]: CustomHookElement | object | null | undefined;
  }
  (globalThis as unknown as { __zipCustomConstruct: unknown }).__zipCustomConstruct = function (
    target: unknown,
    localName: unknown,
  ) {
    if (CONSTRUCTING !== null && CONSTRUCTING.ctor === target && CONSTRUCTING.used === false) {
      CONSTRUCTING.used = true;
      Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
      return CONSTRUCTING.element;
    }
    var definition = CTOR_DEFS.get(target);
    if (
      definition === undefined ||
      definition.extends === null ||
      definition.extends !== localName
    ) {
      return undefined;
    }
    var element =
      typeof globalThis.__zipCustomCreate === 'function'
        ? (globalThis.__zipCustomCreate(localName) as unknown as CustomHookElement)
        : undefined;
    if (element === undefined || element === null) {
      return undefined;
    }
    element.setAttribute('is', definition.name);
    STATES.set(element, {
      state: 'custom',
      def: definition,
      registry: definition.registry,
      connected: false,
    });
    Object.setPrototypeOf(element, definition.ctor.prototype);
    return element;
  };

  // Creates the global registry.
  var GLOBAL: object = new (CustomElementRegistry as unknown as new () => object)();
  Object.defineProperty(globalThis, 'customElements', {
    value: GLOBAL,
    writable: false,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { CustomElementRegistry: unknown }).CustomElementRegistry =
    CustomElementRegistry;

  // Element.customElementRegistry.
  Object.defineProperty(Element.prototype, 'customElementRegistry', {
    get: function (this: CustomNode) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        return undefined;
      }
      return registryFor(this);
    },
    configurable: true,
  });

  // ShadowRoot.customElementRegistry.
  if (globalThis.ShadowRoot !== undefined) {
    Object.defineProperty(globalThis.ShadowRoot.prototype, 'customElementRegistry', {
      get: function (this: CustomNode) {
        if (this === null || typeof this !== 'object') {
          return undefined;
        }
        return registryFor(this);
      },
      configurable: true,
    });
  }

  (
    globalThis as unknown as { __zipCustomElementUpgradeCandidate: unknown }
  ).__zipCustomElementUpgradeCandidate = function (element: CustomNode) {
    return upgradeCandidateLocal(element);
  };

  // The hook of `document.createElement` and `createElementNS`: an element the
  // creator made takes its `is` and registry options and upgrades at once.
  (globalThis as unknown as { __zipCustomElementCreated: unknown }).__zipCustomElementCreated =
    function (element: CustomHookElement | null, options?: CustomHookOptions | null): void {
      if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
        return;
      }
      if (element.namespaceURI !== XHTML) {
        return;
      }
      var registryOption;
      if (
        options !== undefined &&
        options !== null &&
        (typeof options === 'object' || typeof options === 'function')
      ) {
        registryOption = options.customElementRegistry;
        if (registryOption !== undefined && registryOption !== null) {
          activateLocal();
        }
        var isOption = options.is;
        if (isOption !== undefined && isOption !== null) {
          element.setAttribute('is', String(isOption));
        }
      }
      ELEMENT_REGISTRY.set(
        element,
        registryOption === undefined ? documentRegistry(element) : (registryOption as object),
      );
      upgradeCandidate(element);
    };

  // The hook of `attachShadow`: a shadow root with a scoped registry.
  (
    globalThis as unknown as { __zipCustomElementShadowRoot: unknown }
  ).__zipCustomElementShadowRoot = function (root: object | null, registry?: object): void {
    if (root === null || typeof root !== 'object') {
      return;
    }
    ROOT_REGISTRY.set(root as CustomNode, registry === undefined ? null : registry);
    var record = REGISTRIES.get(registry as object);
    if (record !== undefined) {
      record.roots.add(root as CustomNode);
    }
  };

  // The hook after an insertion: a newly connected element upgrades and runs
  // its `connectedCallback`.
  (globalThis as unknown as { __zipCustomElementConnected: unknown }).__zipCustomElementConnected =
    function (nodes: CustomHookNodes | null | undefined, connectedFlag?: unknown): void {
      if (
        (globalThis as unknown as { __zipCustomElementsActive?: boolean })
          .__zipCustomElementsActive !== true
      ) {
        return;
      }
      if (nodes === null || nodes === undefined) {
        return;
      }
      var hasFlag = arguments.length > 1;
      for (var index = 0; index < nodes.length; index++) {
        walk(nodes[index] as CustomNode | null | undefined, function (element: CustomHookElement) {
          if (element.nodeType !== 1) {
            return;
          }
          var connected = hasFlag ? connectedFlag === true : element.isConnected === true;
          if (!connected) {
            return;
          }
          var state = upgradeCandidate(element);
          if (state !== undefined && state.state === 'custom' && state.connected !== true) {
            state.connected = true;
            callCallback(state.def!.callbacks.connected, element);
          }
        });
      }
    };

  // Upgrades candidate elements even while their target is disconnected.
  (globalThis as unknown as { __zipCustomElementUpgrade: unknown }).__zipCustomElementUpgrade =
    function (nodes: CustomHookNodes | null | undefined): void {
      if (nodes === null || nodes === undefined) {
        return;
      }
      for (var index = 0; index < nodes.length; index++) {
        walk(nodes[index] as CustomNode | null | undefined, function (element: CustomHookElement) {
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
  (
    globalThis as unknown as { __zipCustomElementDisconnectForced: unknown }
  ).__zipCustomElementDisconnectForced = function (
    nodes: CustomHookNodes | null | undefined,
  ): void {
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index] as CustomHookElement | null | undefined;
      if (node === null || typeof node !== 'object') {
        continue;
      }
      walk(node, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = STATES.get(element);
        if (state !== undefined && state.state === 'custom' && state.connected === true) {
          state.connected = false;
          callCallback(state.def!.callbacks.disconnected, element);
        }
      });
    }
  };

  // The hook before a removal: the disconnected callbacks of a connected
  // subtree run while the subtree is still connected, as the standard says.
  (
    globalThis as unknown as { __zipCustomElementDisconnect: unknown }
  ).__zipCustomElementDisconnect = function (nodes: CustomHookNodes | null | undefined): void {
    if (
      (globalThis as unknown as { __zipSuppressConnection?: boolean }).__zipSuppressConnection ===
        true ||
      (globalThis as unknown as { __zipCustomElementsActive?: boolean })
        .__zipCustomElementsActive !== true
    ) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index] as CustomHookElement | null | undefined;
      if (node === null || typeof node !== 'object' || node.isConnected !== true) {
        continue;
      }
      walk(node, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = STATES.get(element);
        if (state !== undefined && state.state === 'custom') {
          state.connected = false;
          callCallback(state.def!.callbacks.disconnected, element);
        }
      });
    }
  };

  // The hook after `moveBefore`: the moved node stays connected, and each
  // custom element in its shadow-including subtree runs `connectedMoveCallback`
  // when it has one, otherwise `disconnectedCallback` then `connectedCallback`.
  (globalThis as unknown as { __zipCustomElementMoved: unknown }).__zipCustomElementMoved =
    function (node: CustomHookElement | null): void {
      if (node === null || typeof node !== 'object' || node.isConnected !== true) {
        return;
      }
      walk(node, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = upgradeCandidate(element);
        if (state === undefined || state.state !== 'custom') {
          return;
        }
        state.connected = true;
        var callbacks = state.def!.callbacks;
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
  (globalThis as unknown as { __zipCustomElementCallbacks: unknown }).__zipCustomElementCallbacks =
    function (element: CustomNode) {
      var state = STATES.get(element);
      return state === undefined || state.state !== 'custom' ? null : state.def!.callbacks;
    };
  (
    globalThis as unknown as { __zipCustomElementFormAssociated: unknown }
  ).__zipCustomElementFormAssociated = function (element: CustomHookElement | null): boolean {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
      return false;
    }
    var state = STATES.get(element);
    var definition =
      state !== undefined && state.def !== undefined ? state.def! : definitionFor(element);
    if (definition === undefined) return false;
    try {
      return definition.ctor.formAssociated === true;
    } catch (error) {
      return false;
    }
  };
})();
