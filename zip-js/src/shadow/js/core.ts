
(function () {
  'use strict';

  if ((globalThis.__zipShadowClasses as unknown as boolean) === true) {
    return;
  }
  (globalThis as unknown as { __zipShadowClasses: boolean }).__zipShadowClasses = true;

  var OPEN = 'open';
  var CLOSED = 'closed';
  // The record of one host: its root and its mode.
  var HOSTS = new WeakMap();
  // The record of one root: its host and its mode.
  var ROOTS = new WeakMap();
  // A shadow root and its host carry their record as a hidden property too,
  // so another realm that calls a method on them reads the same record.
  function rootRecord(root) {
    if (root === null || (typeof root !== 'object' && typeof root !== 'function')) {
      return undefined;
    }
    var record = ROOTS.get(root);
    return record === undefined ? root.__zipShadowRecord : record;
  }
  function hostRecord(host) {
    if (host === null || (typeof host !== 'object' && typeof host !== 'function')) {
      return undefined;
    }
    var record = HOSTS.get(host);
    return record === undefined ? host.__zipHostShadowRecord : record;
  }
  // Every shadow root of the realm, so a slot assignment pass can find them.
  var ROOT_LIST = new Set();
  // The slottables assigned to one slot, in tree order.
  var ASSIGNED = new WeakMap();
  // The slot a slottable is assigned to, or absent.
  var NODE_SLOT = new WeakMap();
  // The slots whose assigned nodes changed since the last notification.
  var CHANGED = new Set();
  // The fallback children of a slot, and every slot seen by a pass.
  var FALLBACK = new WeakMap();
  // The manually assigned nodes of a slot in a manual shadow root.
  var MANUAL = new WeakMap();
  var KNOWN_SLOTS = new Set();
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

  function recordOf(root) {
    var record = rootRecord(root);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function accessor(target, name, get, set?: (this: unknown, value: unknown) => void) {
    Object.defineProperty(target, name, {
      get: get, set: set, enumerable: true, configurable: true
    });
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
  function attachShadowHere(host, init) {
    if (!host || host.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var mode = init === null || init === undefined ? undefined : init.mode;
    if (mode !== OPEN && mode !== CLOSED) {
      throw new TypeError("The mode must be 'open' or 'closed'");
    }
    var hostName = typeof host.localName === 'string' ? host.localName : '';
    var customHost = hostName.indexOf('-') !== -1;
    var allowedHosts = {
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
        features = host.constructor && host.constructor.disabledFeatures;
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
      var existingRoot = existing.root;
      var existingRecord = rootRecord(existingRoot);
      if (existingRecord !== undefined) existingRecord.declarative = false;
      while (existingRoot.firstChild !== null) {
        existingRoot.removeChild(existingRoot.firstChild);
      }
      return existingRoot;
    }
    var clonable = init.clonable === true;
    var delegatesFocus = init.delegatesFocus === true;
    var serializable = init.serializable === true;
    var slotAssignment = init.slotAssignment === 'manual' ? 'manual' : 'named';
    var root = owner.createDocumentFragment();
    Object.setPrototypeOf(root, ShadowRoot.prototype);
    root.__zipShadowRoot = true;
    if (init !== undefined && init !== null &&
        init.customElementRegistry !== undefined && init.customElementRegistry !== null &&
        typeof globalThis.__zipCustomElementShadowRoot === 'function') {
      globalThis.__zipCustomElementShadowRoot(root, init.customElementRegistry);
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

  globalThis.__zipAttachShadowHere = attachShadowHere;

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(init) {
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
      get: function () {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = hostRecord(this);
        return record === undefined || record.mode !== OPEN ? null : record.root;
      },
      enumerable: true, configurable: true
    });
  }

