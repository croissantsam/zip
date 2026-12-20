  // ----- Inline event handlers -----

  function checkHandlerAttribute(element, name, explicitPosition, directSource?: unknown) {
    if (element === null || element === undefined || element.nodeType !== 1) return true;
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    var value = null;
    try { value = element.getAttribute(name); } catch (error) { value = null; }
    if ((value === null || value === undefined) &&
        typeof directSource === 'string') {
      return inlineAllowedForDocument(
        document_, 'script-attr', element, directSource, {element: element});
    }
    if (value === null || value === undefined) return true;
    var key = String(name).toLowerCase();
    var cache = null;
    try { cache = element.__zipCSPHandlers || null; } catch (error) { cache = null; }
    if (cache !== null && cache[key] === String(value)) {
      return cache[key + ':allowed'] !== false;
    }
    var extra: { element: unknown; lineNumber?: number; columnNumber?: number } = {element: element};
    if (explicitPosition === true) {
      extra.lineNumber = 0;
      extra.columnNumber = 0;
    }
    var allowed = inlineAllowedForDocument(
      document_, 'script-attr', element, String(value), extra);
    if (cache === null) {
      try {
        element.__zipCSPHandlers = {};
        cache = element.__zipCSPHandlers;
      } catch (error) { cache = null; }
    }
    if (cache !== null) {
      cache[key] = String(value);
      cache[key + ':allowed'] = allowed;
    }
    return allowed;
  }

  globalThis.__zipCSPHandlerAllowed = function (element, name, source) {
    return checkHandlerAttribute(element, name, false, source);
  };

  globalThis.__zipCSPHandlerAttributeChanged = function (element: ZipCspNode | null | undefined, name) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var attribute = String(name === undefined || name === null ? '' : name).toLowerCase();
    if (attribute.slice(0, 2) !== 'on' || attribute.length <= 2) return;
    checkHandlerAttribute(element, attribute, false);
  };

  globalThis.__zipCSPCheckElementHandlers = function (element: ZipCspNode | null | undefined, parserPosition) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var names = null;
    try {
      names = typeof element.getAttributeNames === 'function'
        ? element.getAttributeNames() : null;
    } catch (error) { names = null; }
    if (names === null || names === undefined) return;
    for (var index = 0; index < names.length; index++) {
      var attribute = String(names[index]).toLowerCase();
      if (attribute.slice(0, 2) === 'on' && attribute.length > 2) {
        checkHandlerAttribute(element, attribute, parserPosition === true);
      }
    }
  };

  globalThis.__zipCSPCheckDocumentHandlers = function (document_) {
    if (document_ === null || document_ === undefined) return;
    if (policiesOf(document_).length === 0) return;
    function visit(node) {
      if (node === null || node === undefined) return;
      if (node.nodeType === 1) {
        globalThis.__zipCSPCheckElementHandlers(node, true);
        var shadow = null;
        try {
          if (typeof globalThis.__zipShadowRootOf === 'function') {
            shadow = globalThis.__zipShadowRootOf(node);
          }
          if (!shadow) shadow = node.shadowRoot || null;
        } catch (error) { shadow = null; }
        if (shadow !== null && shadow !== undefined) visit(shadow);
      }
      var child = null;
      try { child = node.firstChild || null; } catch (error) { child = null; }
      while (child !== null) {
        visit(child);
        try { child = child.nextSibling || null; } catch (error) { child = null; }
      }
    }
    visit(document_);
  };

