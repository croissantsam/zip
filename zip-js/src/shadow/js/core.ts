
(function () {
  'use strict';

  if ((globalThis.__zipShadowClasses as unknown as boolean) === true) {
    return;
  }
  (globalThis as unknown as { __zipShadowClasses: boolean }).__zipShadowClasses = true;

  interface ShadowRecord {
    host?: ShadowElement;
    root?: ShadowElement;
    mode?: string;
    clonable?: boolean;
    delegatesFocus?: boolean;
    serializable?: boolean;
    slotAssignment?: string;
    declarative?: boolean;
    availableToInternals?: boolean;
  }
  interface ShadowElement {
    nodeType?: number;
    localName?: string;
    namespaceURI?: string;
    childNodes: ArrayLike<ShadowElement>;
    firstChild?: ShadowElement | null;
    parentNode?: ShadowElement | null;
    ownerDocument?: Document | null;
    querySelectorAll(selector: string): ArrayLike<ShadowElement>;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    setAttribute(name: string, value: string): void;
    removeAttribute(name: string): void;
    attachShadow(init: unknown): ShadowElement;
    appendChild(node: unknown): unknown;
    removeChild(node: unknown): unknown;
    cloneNode(deep?: boolean): ShadowElement;
    dispatchEvent(event: unknown): unknown;
    content?: ShadowElement | null;
    __zipShadowRoot?: boolean;
    __zipDeclarativeRoot?: ShadowElement | null;
    __zipDeclarativeHost?: ShadowElement;
    __zipShadowRecord?: ShadowRecord;
    __zipHostShadowRecord?: ShadowRecord;
  }
  interface ShadowInit {
    mode?: string;
    clonable?: boolean;
    delegatesFocus?: boolean;
    serializable?: boolean;
    slotAssignment?: string;
    customElementRegistry?: unknown;
  }
  var OPEN = 'open';
  var CLOSED = 'closed';
  // The record of one host: its root and its mode.
  var HOSTS = new WeakMap<object, ShadowRecord>();
  // The record of one root: its host and its mode.
  var ROOTS = new WeakMap<object, ShadowRecord>();
  // A shadow root and its host carry their record as a hidden property too,
  // so another realm that calls a method on them reads the same record.
  function rootRecord(root: unknown): ShadowRecord | undefined {
    if (root === null || (typeof root !== 'object' && typeof root !== 'function')) {
      return undefined;
    }
    var record = ROOTS.get(root as object);
    return record === undefined ? (root as ShadowElement).__zipShadowRecord : record;
  }
  function hostRecord(host: unknown): ShadowRecord | undefined {
    if (host === null || (typeof host !== 'object' && typeof host !== 'function')) {
      return undefined;
    }
    var record = HOSTS.get(host as object);
    return record === undefined ? (host as ShadowElement).__zipHostShadowRecord : record;
  }
  // Every shadow root of the realm, so a slot assignment pass can find them.
  var ROOT_LIST = new Set<ShadowElement>();
  // The slottables assigned to one slot, in tree order.
  var ASSIGNED = new WeakMap<object, ShadowElement[]>();
  // The slot a slottable is assigned to, or absent.
  var NODE_SLOT = new WeakMap<object, ShadowElement>();
  // The slots whose assigned nodes changed since the last notification.
  var CHANGED = new Set<ShadowElement>();
  // The fallback children of a slot, and every slot seen by a pass.
  var FALLBACK = new WeakMap<object, ShadowElement[]>();
  // The manually assigned nodes of a slot in a manual shadow root.
  var MANUAL = new WeakMap<object, ShadowElement[]>();
  var KNOWN_SLOTS = new Set<ShadowElement>();
  var SCHEDULED = false;

  function ShadowRoot() {
    throw new TypeError("ShadowRoot is not constructible");
  }
  ShadowRoot.prototype = Object.create(DocumentFragment.prototype);
  Object.defineProperty(ShadowRoot.prototype, 'constructor', {
    value: ShadowRoot, writable: true, configurable: true
  });
  Object.defineProperty(ShadowRoot.prototype, Symbol.toStringTag, {
    value: 'ShadowRoot', configurable: true
  });

  function recordOf(root: object): ShadowRecord {
    var record = rootRecord(root);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function accessor(target: object, name: PropertyKey, get: (this: ShadowElement) => unknown, set?: (this: ShadowElement, value: unknown) => void): void {
    Object.defineProperty(target, name, {
      get: get, set: set, enumerable: true, configurable: true
    } as PropertyDescriptor);
  }

  accessor(ShadowRoot.prototype, 'host', function () { return recordOf(this).host; });
  accessor(ShadowRoot.prototype, 'activeElement', function () {
    var helper = globalThis.__zipShadowRootActiveElement;
    return typeof helper === 'function' ? helper(this) : null;
  });
  accessor(ShadowRoot.prototype, 'mode', function () { return recordOf(this).mode; });
  accessor(ShadowRoot.prototype, 'clonable', function () { return recordOf(this).clonable === true; });
  accessor(ShadowRoot.prototype, 'delegatesFocus', function () { return recordOf(this).delegatesFocus === true; });
  accessor(ShadowRoot.prototype, 'serializable', function () { return recordOf(this).serializable === true; });
  accessor(ShadowRoot.prototype, 'slotAssignment', function () {
    return recordOf(this).slotAssignment === 'manual' ? 'manual' : 'named';
  });
  accessor(ShadowRoot.prototype, 'innerHTML', function () {
    recordOf(this);
    return globalThis.__zipInnerHTML(this);
  }, function (value) {
    recordOf(this);
    globalThis.__zipSetInnerHTML(this, String(value));
  });

  // Creates a shadow root in the realm of the host's node document.
  function attachShadowHere(host: ShadowElement, init: ShadowInit | null | undefined): ShadowElement {
    if (!host || host.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var mode = init === null || init === undefined ? undefined : init.mode;
    if (mode !== OPEN && mode !== CLOSED) {
      throw new TypeError("The mode must be 'open' or 'closed'");
    }
    var hostName = typeof host.localName === 'string' ? host.localName : '';
    var customHost = hostName.indexOf('-') !== -1;
    var allowedHosts: Record<string, boolean> = {
      article: true, aside: true, blockquote: true, body: true, div: true,
      footer: true, h1: true, h2: true, h3: true, h4: true, h5: true,
      h6: true, header: true, main: true, nav: true, p: true, section: true,
      span: true
    };
    if (!customHost && allowedHosts[hostName] !== true) {
      throw new DOMException(
        'This element does not support attachShadow', 'NotSupportedError');
    }
    if (customHost) {
      var features = null;
      try {
        features = (host as unknown as { constructor?: { disabledFeatures?: ArrayLike<unknown> | null } }).constructor?.disabledFeatures ?? null;
      } catch (error) {
        features = null;
      }
      if (features !== null && features !== undefined &&
          typeof features.length === 'number') {
        for (var featureIndex = 0; featureIndex < features.length; featureIndex++) {
          if (features[featureIndex] === 'shadow') {
            throw new DOMException(
              'This element does not support attachShadow', 'NotSupportedError');
          }
        }
      }
    }
    var owner = host.ownerDocument;
    if (owner === null || owner === undefined) {
      throw new DOMException(
        'The element has no document', 'NotSupportedError');
    }
    var existing = hostRecord(host);
    if (existing !== undefined) {
      if (existing.declarative !== true || existing.mode !== mode) {
        throw new DOMException(
          'The element already hosts a shadow tree', 'NotSupportedError');
      }
      existing.declarative = false;
      var existingRoot = existing.root!;
      var existingRecord = rootRecord(existingRoot);
      if (existingRecord !== undefined) existingRecord.declarative = false;
      while (existingRoot.firstChild !== null) {
        existingRoot.removeChild(existingRoot.firstChild);
      }
      return existingRoot;
    }
    var clonable = init !== null && init !== undefined && init.clonable === true;
    var delegatesFocus = init !== null && init !== undefined && init.delegatesFocus === true;
    var serializable = init !== null && init !== undefined && init.serializable === true;
    var slotAssignment = init !== null && init !== undefined && init.slotAssignment === 'manual' ? 'manual' : 'named';
    var root = owner.createDocumentFragment() as unknown as ShadowElement;
    Object.setPrototypeOf(root, ShadowRoot.prototype);
    root.__zipShadowRoot = true;
    if (init !== undefined && init !== null &&
        init!.customElementRegistry !== undefined && init!.customElementRegistry !== null &&
        typeof globalThis.__zipCustomElementShadowRoot === 'function') {
      globalThis.__zipCustomElementShadowRoot(root, init!.customElementRegistry);
    }
    var rootRecordValue = {
      host: host, mode: mode, clonable: clonable, delegatesFocus: delegatesFocus,
      serializable: serializable, slotAssignment: slotAssignment
    };
    ROOTS.set(root, rootRecordValue);
    Object.defineProperty(root, '__zipShadowRecord', {
      value: rootRecordValue, configurable: true
    });
    var hostRecordValue = {
      root: root, mode: mode, clonable: clonable, delegatesFocus: delegatesFocus,
      serializable: serializable, slotAssignment: slotAssignment
    };
    HOSTS.set(host, hostRecordValue);
    Object.defineProperty(host, '__zipHostShadowRecord', {
      value: hostRecordValue, configurable: true
    });
    ROOT_LIST.add(root);
    if (typeof globalThis.__zipMarkShadowRoot === 'function') {
      globalThis.__zipMarkShadowRoot();
    }
    scheduleSlotChange();
    return root;
  }

  (globalThis as unknown as { __zipAttachShadowHere: unknown }).__zipAttachShadowHere = attachShadowHere;

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(this: ShadowElement, init: ShadowInit | null | undefined) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var owner = this.ownerDocument;
        if (owner !== null && owner !== undefined &&
            typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
          var ownerRealm = globalThis.__zipRealmGlobalOfDocument(owner) as unknown as {
            __zipAttachShadowHere: (element: unknown, init: unknown) => unknown;
          } | null;
          if (ownerRealm !== null && ownerRealm !== undefined &&
              ownerRealm !== globalThis &&
              typeof ownerRealm.__zipAttachShadowHere === 'function') {
            return ownerRealm.__zipAttachShadowHere(this, init);
          }
        }
        return attachShadowHere(this, init);
      },
      writable: true, enumerable: true, configurable: true
    });
    Object.defineProperty(proto, 'shadowRoot', {
      get: function (this: ShadowElement) {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = hostRecord(this);
        return record === undefined || record.mode !== OPEN ? null : record.root;
      },
      enumerable: true, configurable: true
    });
  }

