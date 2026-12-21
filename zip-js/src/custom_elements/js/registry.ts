  var XHTML = 'http://www.w3.org/1999/xhtml';

  // A valid custom element name: a lowercase ASCII letter, one hyphen, and no
  // uppercase ASCII letter anywhere.
  var VALID = /^[a-z][^A-Z]*-[^A-Z]*$/;
  // The names the standard keeps for its own use.
  var RESERVED: Record<string, boolean> = {
    'annotation-xml': true, 'color-profile': true, 'font-face': true,
    'font-face-src': true, 'font-face-uri': true, 'font-face-format': true,
    'font-face-name': true, 'missing-glyph': true
  };

  // The HTML tags that a customized built-in can extend.
  var BUILTIN: Record<string, boolean> = {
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
    (globalThis as unknown as { __zipCustomElementsActive: boolean }).__zipCustomElementsActive = true;
    if (typeof globalThis.__zipMarkCustomElements === 'function') {
      globalThis.__zipMarkCustomElements();
    }
  }

  function CustomElementRegistry(this: object) {
    if (new.target === undefined) {
      throw new TypeError(
        "Class constructor CustomElementRegistry cannot be invoked without 'new'");
    }
    var record: CustomRegistryRecord = {
      registry: this,
      definitions: new Map<string, CustomDefinition>(),
      constructors: new Map<unknown, CustomDefinition>(),
      waiting: new Map<string, ((ctor: unknown) => void)[]>(),
      roots: new Set<CustomNode>()
    };
    REGISTRIES.set(this, record);
  }
  Object.defineProperty(CustomElementRegistry.prototype, Symbol.toStringTag, {
    value: 'CustomElementRegistry', configurable: true
  });

  CustomElementRegistry.prototype.define = function define(this: object, name: unknown, constructor: unknown, options?: unknown) {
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
      var ext = (options as Record<string, unknown>)['extends'];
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
    var prototype = (constructor as { prototype: unknown }).prototype;
    if (prototype === null ||
        (typeof prototype !== 'object' && typeof prototype !== 'function')) {
      throw new TypeError('The constructor has no prototype');
    }
    function callback(name: string): CustomCallback | null {
      var value = (prototype as Record<string, unknown>)[name];
      return typeof value === 'function' ? value as CustomCallback : null;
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
      return Promise.reject(
        syntaxError("'" + key + "' is not a valid custom element name"));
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
