  function run(node: ConnNode, text: string): void {
    var document = (node.ownerDocument || globalThis.document) as ConnDocument;
    var view = document === null || document === undefined
      ? null : document.defaultView as unknown as ConnView | null;
    var savedImportPolicy = globalThis.__zipScriptImportPolicy as unknown as string | undefined;
    var ownImportPolicy = '';
    try {
      ownImportPolicy = referrerPolicyFor(node);
    } catch (error) {}
    (globalThis as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy = ownImportPolicy;
    var scriptDocument: ConnDocument | null = null;
    if (document !== null && document !== undefined &&
        typeof globalThis.__zipEnterCurrentScript === 'function') {
      scriptDocument = globalThis.__zipEnterCurrentScript(node) as ConnDocument | null;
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
        delete (globalThis as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy;
      } else {
        (globalThis as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy = savedImportPolicy;
      }
    }
  }

  function report(error: unknown, view: ConnView | null | undefined): void {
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
  var shadowRootOf: null | ((node: ConnNode) => ConnNode | null | undefined) = null;
  function walk(node: ConnNode | null | undefined, visit: (node: ConnNode) => void): void {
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
        shadowRootOf = globalThis.__zipShadowRootOf as unknown as (node: ConnNode) => ConnNode | null | undefined;
      }
      var shadow = shadowRootOf === null ? null : shadowRootOf(node);
      if (shadow !== null && shadow !== undefined) {
        for (var shadowChild = shadow.firstChild as ConnNode | null; shadowChild !== null;
             shadowChild = shadowChild.nextSibling as ConnNode | null) {
          walk(shadowChild, visit);
        }
      }
    }
    for (var child = node.firstChild as ConnNode | null; child !== null; child = child.nextSibling as ConnNode | null) {
      walk(child, visit);
    }
  }

  // Image resource loading. The engine decodes no image itself; the request
  // runs through fetch and the element reports load or error like a browser.
  var IMAGE_STATE = new WeakMap<object, { url: string; complete: boolean; document: ConnDocument | null | undefined; epoch: number }>();
  var IMAGE_CURRENT_SRC = new WeakMap<object, string>();
  var IMAGE_PENDING = new WeakSet<object>();
