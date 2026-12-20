
  var PREVIOUS = {};
  // A nonce lives in an internal slot: the IDL setter never writes the
  // content attribute, so the attribute keeps the value of the markup.
  var NONCE = new WeakMap();

  function nonceRead(element) {
    if (NONCE.has(element)) return NONCE.get(element);
    var raw = getAttr(element, 'nonce');
    return raw === null ? '' : String(raw);
  }

  interface ReflectElement {
    nodeType?: number;
    ownerDocument?: (Document & { __zipCSPHasHeaderPolicy?: boolean }) | null;
  }
  globalThis.__zipHideNonceElement = function (element: ReflectElement | null | undefined) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) return;
    var doc = element.ownerDocument;
    if (!doc || doc.__zipCSPHasHeaderPolicy !== true) return;
    var raw = getAttr(element, 'nonce');
    if (raw === null) return;
    if (String(raw) === '' && NONCE.has(element)) return;
    var value = String(raw);
    writeReflected(element, 'nonce', '');
    NONCE.set(element, value);
  };

  globalThis.__zipSyncNonceFromAttribute = function (element: ReflectElement | null | undefined) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) return;
    var raw = getAttr(element, 'nonce');
    NONCE.set(element, raw === null ? '' : String(raw));
  };

  globalThis.__zipCopyNonce = function (source, copy) {
    if (source !== null && typeof source === 'object' && copy !== null &&
        typeof copy === 'object' && NONCE.has(source)) {
      NONCE.set(copy, NONCE.get(source));
    }
  };
  // A nullable enumerated attribute that the page set to null or undefined
  // answers null, even when its missing value default is a keyword.
  var ENUM_NULL = new WeakMap();

  function nullMarked(element, name) {
    var marked = ENUM_NULL.get(element);
    return marked !== undefined && marked[name] === true;
  }

  function markNull(element, name) {
    var marked = ENUM_NULL.get(element);
    if (marked === undefined) {
      marked = Object.create(null);
      ENUM_NULL.set(element, marked);
    }
    marked[name] = true;
  }

  function clearNull(element, name) {
    var marked = ENUM_NULL.get(element);
    if (marked !== undefined) delete marked[name];
  }

  // An HTML content attribute name is lowercase.
  function contentName(name, spec) {
    return (spec.a !== undefined ? spec.a : name).toLowerCase();
  }

