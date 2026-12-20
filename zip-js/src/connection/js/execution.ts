  function run(node, text) {
    var document = node.ownerDocument || globalThis.document;
    var view = document === null || document === undefined
      ? null : document.defaultView;
    var savedImportPolicy = globalThis.__zipScriptImportPolicy;
    var ownImportPolicy = '';
    try {
      ownImportPolicy = referrerPolicyFor(node);
    } catch (error) {}
    (globalThis as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy = ownImportPolicy;
    var scriptDocument = null;
    if (document !== null && document !== undefined &&
        typeof globalThis.__zipEnterCurrentScript === 'function') {
      scriptDocument = globalThis.__zipEnterCurrentScript(node);
    }
    try {
      var runner = globalThis.__zipEvalTrusted;
      if (typeof runner === 'function') {
        runner(text);
      } else if (view !== null && view !== undefined && typeof view.eval === 'function') {
        view.eval(text);
      } else {
        (0, eval)(text);
      }
    } catch (error) {
      report(error, view);
    } finally {
      if (scriptDocument !== null &&
          typeof globalThis.__zipLeaveCurrentScript === 'function') {
        globalThis.__zipLeaveCurrentScript(scriptDocument);
      }
      if (savedImportPolicy === undefined) {
        delete globalThis.__zipScriptImportPolicy;
      } else {
        globalThis.__zipScriptImportPolicy = savedImportPolicy;
      }
    }
  }

  function report(error, view) {
    if (typeof globalThis.reportError === 'function') {
      try {
        globalThis.reportError(error);
        return;
      } catch (ignored) {}
    }
    if (view !== null && view !== undefined && typeof view.reportError === 'function') {
      try {
        view.reportError(error);
      } catch (ignored) {}
    }
  }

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

  // Image resource loading. The engine decodes no image itself; the request
  // runs through fetch and the element reports load or error like a browser.
  var IMAGE_STATE = new WeakMap();
  var IMAGE_CURRENT_SRC = new WeakMap();
  var IMAGE_PENDING = new WeakSet();
