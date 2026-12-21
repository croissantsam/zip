  function htmlHitTest(doc: Document, x: number, y: number, boxes: Map<Element, Box>): Element | Document | null {
    var root = doc.documentElement;
    if (root === null || root === undefined) return null;
    var topLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(topLayer)) {
      for (var ti = topLayer.length - 1; ti >= 0; ti--) {
        var dialog = topLayer[ti] as Element | null | undefined;
        if (dialog === null || dialog === undefined || dialog.nodeType !== 1) continue;
        if (isInertElement(dialog)) continue;
        var dialogBox = boxes.get(dialog);
        if (dialogBox === undefined) continue;
        var inDialog = dialogBox !== undefined && x >= dialogBox.x && y >= dialogBox.y &&
          x < dialogBox.x + dialogBox.width && y < dialogBox.y + dialogBox.height;
        var best: Element | null = inDialog ? dialog : null;
        var descendants = flatDescendants(dialog, [], 0);
        for (var di = 0; di < descendants.length; di++) {
          var child = descendants[di];
          if (child === null || child === undefined || child.nodeType !== 1) continue;
          if (child.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
          if (isInertElement(child)) continue;
          var childBox = boxes.get(child);
          if (childBox === undefined) continue;
          if (x < childBox.x || y < childBox.y ||
              x >= childBox.x + childBox.width || y >= childBox.y + childBox.height) continue;
          best = child;
        }
        if (best !== null) return best;
        if (typeof dialog.matches === 'function' && dialog.matches(':modal') === true) return doc;
        continue;
      }
    }
    if (Array.isArray(topLayer)) {
      for (var mi = topLayer.length - 1; mi >= 0; mi--) {
        var modal = topLayer[mi] as Element | null | undefined;
        if (modal === null || modal === undefined || modal.nodeType !== 1) continue;
        if (typeof modal.matches === 'function' && modal.matches(':modal') !== true) continue;
        if (isInertElement(modal)) continue;
        var modalBox = boxes.get(modal);
        if (modalBox !== undefined && x >= modalBox.x && y >= modalBox.y &&
            x < modalBox.x + modalBox.width && y < modalBox.y + modalBox.height) {
          break;
        }
        return doc;
      }
    }
    var all = flatDescendants(root, [], 0);
    var hit: Element | null = null;
    for (var index = 0; index < all.length; index++) {
      var element = all[index];
      if (element === null || element === undefined || element.nodeType !== 1) continue;
      if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      if (isInertElement(element)) continue;
      var box = boxes.get(element);
      if (box === undefined) continue;
      if ((styleValue(element, 'display') as string).toLowerCase() === 'none') continue;
      if ((styleValue(element, 'visibility') as string).toLowerCase() === 'hidden') continue;
      if ((styleValue(element, 'pointer-events') as string).toLowerCase() === 'none') continue;
      if (x < box.x || y < box.y ||
          x >= box.x + box.width || y >= box.y + box.height) continue;
      hit = element;
    }
    return hit;
  }
  function documentHitTest(doc: Document, x: number, y: number): Element | Document | null {
    var previousHitStyles = (globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }).__zipSvgHitStyles;
    (globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }).__zipSvgHitStyles = new Map();
    try {
      return documentHitTestWithCache(doc, x, y);
    } finally {
      (globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }).__zipSvgHitStyles = previousHitStyles;
    }
  }
  function backdropCatches(dialog: Element): boolean {
    var doc = dialog.ownerDocument;
    if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') return false;
    var styles = doc.querySelectorAll('style');
    var pointerEvents: string | null = null;
    var visibility: string | null = null;
    for (var index = 0; index < styles.length; index++) {
      var text = styles[index]!.textContent;
      if (!text) continue;
      var rulePattern = /([^{}]+)\{([^{}]*)\}/g;
      var rule = rulePattern.exec(text);
      while (rule !== null) {
        if (rule[1]!.indexOf('::backdrop') >= 0) {
          var selectors = rule[1]!.split(',');
          var matchesDialog = false;
          for (var si = 0; si < selectors.length; si++) {
            var selector = selectors[si]!.trim();
            var at = selector.indexOf('::backdrop');
            if (at < 0) continue;
            var base = selector.slice(0, at).trim();
            if (base === '' || base === '*') {
              matchesDialog = true;
            } else if (typeof dialog.matches === 'function') {
              try { if (dialog.matches(base) === true) matchesDialog = true; } catch (error) {}
            }
          }
          if (matchesDialog) {
            var declarations = rule[2]!.split(';');
            for (var di = 0; di < declarations.length; di++) {
              var colon = declarations[di]!.indexOf(':');
              if (colon < 0) continue;
              var name = declarations[di]!.slice(0, colon).trim().toLowerCase();
              var value = declarations[di]!.slice(colon + 1).trim().toLowerCase();
              if (name === 'pointer-events') pointerEvents = value;
              else if (name === 'visibility') visibility = value;
            }
          }
        }
        rule = rulePattern.exec(text);
      }
    }
    if (visibility !== 'visible') return false;
    if (pointerEvents === null) return true;
    return pointerEvents !== 'none' && pointerEvents !== 'hidden';
  }
  function documentHitTestWithCache(doc: Document | null | undefined, x: number, y: number): Element | Document | null {
    if (doc === null || doc === undefined) return null;
    var clientX = Number(x);
    var clientY = Number(y);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      clientX = 0;
      clientY = 0;
    }
    var root = doc.documentElement;
    if (root === null || root === undefined) return null;
    if (typeof API.layoutBoxes !== 'function') return null;
    var boxes = API.layoutBoxes(root);
    var modalLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(modalLayer)) {
      for (var mti = modalLayer.length - 1; mti >= 0; mti--) {
        var modalDialog = modalLayer[mti] as Element | null | undefined;
        if (modalDialog === null || modalDialog === undefined || modalDialog.nodeType !== 1) continue;
        if (typeof modalDialog.matches === 'function' && modalDialog.matches(':modal') !== true) continue;
        var modalDialogBox = boxes.get(modalDialog);
        var insideModal = modalDialogBox !== undefined &&
          clientX >= modalDialogBox.x && clientY >= modalDialogBox.y &&
          clientX < modalDialogBox.x + modalDialogBox.width &&
          clientY < modalDialogBox.y + modalDialogBox.height;
        if (!insideModal && typeof modalDialog.querySelectorAll === 'function') {
          var modalDescendants = flatDescendants(modalDialog, [], 0);
          for (var mdi = 0; mdi < modalDescendants.length; mdi++) {
            var modalChild = modalDescendants[mdi];
            if (modalChild === null || modalChild === undefined || modalChild.nodeType !== 1) continue;
            var modalChildBox = boxes.get(modalChild);
            if (modalChildBox === undefined) continue;
            if (clientX >= modalChildBox.x && clientY >= modalChildBox.y &&
                clientX < modalChildBox.x + modalChildBox.width &&
                clientY < modalChildBox.y + modalChildBox.height) {
              insideModal = true;
              break;
            }
          }
        }
        if (insideModal) break;
        if (backdropCatches(modalDialog)) return modalDialog;
        return doc;
      }
    }
    var result: Element | Document | null = null;
    if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
      result = svgHitTest(root, clientX, clientY, boxes);
      if (result !== null) return result;
      return root;
    }
    var svgRoots: Element[] = [];
    if (typeof root.querySelectorAll === 'function') {
      var all = root.querySelectorAll('svg');
      for (var i = 0; i < all.length; i++) {
        var candidate = all[i]!;
        if (candidate.namespaceURI !== SVG_NS) continue;
        var parent = candidate.parentNode as Element | null | undefined;
        var nested = false;
        while (parent !== null && parent !== undefined && parent.nodeType === 1) {
          if (parent.namespaceURI === SVG_NS && parent.localName === 'svg') {
            nested = true;
            break;
          }
          parent = parent.parentNode as Element | null | undefined;
        }
        if (!nested) svgRoots.push(candidate);
      }
    }
    for (var s = 0; s < svgRoots.length; s++) {
      var hit = svgHitTest(svgRoots[s]!, clientX, clientY, boxes);
      if (hit !== null) result = hit;
    }
    if (result !== null) return result;
    var htmlHit = htmlHitTest(doc, clientX, clientY, boxes);
    if (htmlHit !== null) return htmlHit;
    if (doc.body) return doc.body;
    return root;
  }
  (globalThis as unknown as { __zipSvgElementFromPoint: (doc: Document, x: number, y: number) => Element | Document | null }).__zipSvgElementFromPoint = documentHitTest;
  (globalThis as unknown as { __zipSvgElementsFromPoint: (doc: Document, x: number, y: number) => Array<Element | Document> }).__zipSvgElementsFromPoint = function (doc: Document, x: number, y: number) {
    var hit = documentHitTest(doc, x, y);
    return hit === null ? [] : [hit];
  };
})();
