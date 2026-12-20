  // Focus is a state of the realm, not of the tree: one element per document is
  // active, and `document.activeElement` falls back to `body`. The map is a
  // WeakMap so a document that no script keeps can go away.
  var ACTIVE = new WeakMap();
  var FOCUS_VALUE = new WeakMap();
  var USER_EDIT = new WeakSet();
  var USER_MODIFIED = new WeakSet();
  var BAD_INPUT = new WeakSet();
  // A script of another realm reads `activeElement` of this document, and its
  // getter uses the map of its own realm. The symbol property carries the
  // active element across the realms of the page, like the event state.
  var ACTIVE_KEY = Symbol.for('zip.dom.focus.active');
  var focusGeneration = 0;

  function defaultActive(document) {
    if (document === null || document === undefined) return undefined;
    return document.body !== null && document.body !== undefined
      ? document.body : null;
  }

  function activeOf(document) {
    var element = ACTIVE.get(document);
    if (element === undefined && document !== null &&
        (typeof document === 'object' || typeof document === 'function')) {
      element = document[ACTIVE_KEY];
    }
    if (element !== undefined && element.isConnected === false) {
      ACTIVE.delete(document);
      try { document[ACTIVE_KEY] = undefined; } catch (error) {}
      focusGeneration += 1;
      return defaultActive(document);
    }
    return element === undefined ? defaultActive(document) : element;
  }

  globalThis.__zipFocusGeneration = function () { return focusGeneration; };

  function fireFocusEvent(node, type, bubbles, related) {
    var event;
    if (typeof FocusEvent === 'function') {
      event = new FocusEvent(type, {
        bubbles: bubbles, composed: true,
        relatedTarget: related === undefined ? null : related
      });
    } else {
      event = new Event(type, { bubbles: bubbles, composed: true });
    }
    if (typeof globalThis.__zipTrustEvent === 'function') {
      globalThis.__zipTrustEvent(event);
    }
    node.dispatchEvent(event);
  }

  function finishValueChange(element) {
    if (!isTextControl(element)) return;
    var edited = USER_EDIT.has(element);
    var before = FOCUS_VALUE.get(element);
    USER_EDIT.delete(element);
    FOCUS_VALUE.delete(element);
    if (edited && before !== undefined && controlValue(element) !== before) {
      element.dispatchEvent(trustedEvent('change', { bubbles: true, cancelable: false }));
    }
  }

  function retargetToDocument(element) {
    var current = element;
    var guard = 0;
    while (current !== null && current !== undefined && guard < 256) {
      var host = null;
      var node = current.parentNode;
      while (node !== null && node !== undefined) {
        if (node.nodeType === 11 && node.host !== null && node.host !== undefined) {
          host = node.host;
          break;
        }
        if (node.nodeType === 11) break;
        node = node.parentNode;
      }
      if (host === null) return current;
      current = host;
      guard++;
    }
    return current;
  }

  function shadowRootActive(root) {
    if (root === null || root === undefined || root.nodeType !== 11) return null;
    var document_ = root.ownerDocument || (root.host && root.host.ownerDocument);
    if (document_ === null || document_ === undefined) return null;
    var active = activeOf(document_);
    if (active === null || active === undefined) return null;
    var current = active;
    var guard = 0;
    while (current !== null && current !== undefined && guard < 256) {
      if (current.nodeType === 11 && current.host !== null && current.host !== undefined) {
        current = current.host;
        guard++;
        continue;
      }
      if (current.parentNode === root) return current;
      if (current.parentNode === null || current.parentNode === undefined) break;
      current = current.parentNode;
      guard++;
    }
    return null;
  }
  globalThis.__zipShadowRootActiveElement = shadowRootActive;

  function flatTreeChildren(element) {
    if (element === null || element === undefined) return [];
    var source = (element.nodeType === 1 && element.shadowRoot !== null &&
      element.shadowRoot !== undefined && element.shadowRoot.childNodes)
      ? element.shadowRoot : element;
    var nodes = source.childNodes;
    var out = [];
    if (nodes === null || nodes === undefined) return out;
    for (var index = 0; index < nodes.length; index++) {
      var child = nodes[index];
      if (child.nodeType !== 1) continue;
      if (child.localName === 'slot' && typeof child.assignedNodes === 'function') {
        var assigned = [];
        try { assigned = child.assignedNodes({flatten: true}); } catch (error) { assigned = []; }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai].nodeType === 1) out.push(assigned[ai]);
        }
      } else {
        out.push(child);
      }
    }
    return out;
  }

  function flatTreeDescendants(root, allowShadowHost) {
    var out = [];
    var stack = [];
    var children = flatTreeChildren(root);
    for (var index = children.length - 1; index >= 0; index--) stack.push(children[index]);
    var guard = 0;
    while (stack.length > 0 && guard < 10000) {
      guard++;
      var element = stack.pop();
      out.push(element);
      var next = flatTreeChildren(element);
      for (var ni = next.length - 1; ni >= 0; ni--) stack.push(next[ni]);
    }
    return out;
  }

  function focusableInShadow(element, allowNegativeTabindex) {
    if (element === null || element === undefined || element.nodeType !== 1) return false;
    if (element.disabled === true) return false;
    if (plainHas(element, 'hidden')) return false;
    if (plainHas(element, 'inert')) return false;
    var name = element.localName;
    if (name === 'input' && inputType(element) === 'hidden') return false;
    var order = plainGet(element, 'tabindex');
    if (order !== null) return allowNegativeTabindex === true || Number(order) >= 0;
    if (name === 'button' || name === 'input' || name === 'select' ||
        name === 'textarea' || name === 'iframe' || name === 'summary') return true;
    if (name === 'a' && typeof element.hasAttribute === 'function' &&
        element.hasAttribute('href')) return true;
    if (typeof element.hasAttribute === 'function' &&
        element.hasAttribute('contenteditable')) return true;
    if (element.shadowRoot !== null && element.shadowRoot !== undefined &&
        element.shadowRoot.delegatesFocus === true) return true;
    return false;
  }

  function shadowFocusDelegate(root, allowNegativeTabindex) {
    var elements = flatTreeDescendants(root, true);
    for (var index = 0; index < elements.length; index++) {
      var element = elements[index];
      if (typeof element.hasAttribute === 'function' && element.hasAttribute('autofocus') &&
          focusableInShadow(element, true)) return element;
    }
    for (var second = 0; second < elements.length; second++) {
      if (focusableInShadow(elements[second], allowNegativeTabindex === true)) {
        return elements[second];
      }
    }
    return null;
  }

  var FOCUS_SCROLL_SUPPRESS = 0;
  function scrollFocusedIntoView(element) {
    if (FOCUS_SCROLL_SUPPRESS > 0) return;
    if (element === null || element === undefined || typeof element.getBoundingClientRect !== 'function') return;
    var rect = element.getBoundingClientRect();
    if (rect === null || rect === undefined) return;
    var viewHeight = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
    var currentY = typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0;
    var delta = 0;
    if (rect.bottom > viewHeight) delta = rect.bottom - viewHeight;
    else if (rect.top < 0) delta = rect.top;
    if (delta === 0) return;
    var document_ = element.ownerDocument;
    var target = Math.max(0, currentY + delta);
    if (typeof globalThis.scrollTo === 'function') globalThis.scrollTo(0, target);
    if (document_ !== null && document_ !== undefined && typeof document_.dispatchEvent === 'function') {
      try {
        document_.dispatchEvent(trustedEvent('scroll', { bubbles: false, cancelable: false }));
      } catch (error) {}
    }
  }

  function focusElementCore(element) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    if (element.shadowRoot !== null && element.shadowRoot !== undefined &&
        element.shadowRoot.delegatesFocus === true) {
      var delegate = shadowFocusDelegate(element.shadowRoot, true);
      if (delegate !== null && delegate !== element) {
        focusElementCore(delegate);
        return;
      }
    }
    globalThis.__zipSetFocus(element, true);
    scrollFocusedIntoView(element);
  }

  globalThis.__zipActiveElement = function (document_) {
    return retargetToDocument(activeOf(document_));
  };
  interface ViewLike {
    frameElement?: (Element & { ownerDocument?: Document | null }) | null;
    parent?: {
      __zipSetFocus?: (...args: unknown[]) => unknown;
      __zipActiveElement?: (...args: unknown[]) => unknown;
    } | null;
    [key: string]: unknown;
  }
  globalThis.__zipSetFocus = function (element: object & { ownerDocument?: { defaultView?: ViewLike | null } }, focused: unknown) {
    var document = element.ownerDocument;
    var previous = activeOf(document);
    var fallback = defaultActive(document);
    if (focused) {
      if (previous === element && ACTIVE.get(document) === element) return;
      // The default active element is not focusable, so it does not get a
      // `blur` when the first element takes the focus.
      if (previous !== null && previous !== undefined && previous !== fallback) {
        finishValueChange(previous);
        fireFocusEvent(previous, 'blur', false, element);
        fireFocusEvent(previous, 'focusout', true, element);
      }
      if (isTextControl(element)) {
        FOCUS_VALUE.set(element, controlValue(element));
        USER_EDIT.delete(element);
      }
      ACTIVE.set(document, element);
      try {
        Object.defineProperty(document, ACTIVE_KEY, {
          value: element, writable: true, configurable: true
        });
      } catch (error) {}
      focusGeneration += 1;
      fireFocusEvent(element, 'focus', false, previous === fallback ? null : previous);
      fireFocusEvent(element, 'focusin', true, previous === fallback ? null : previous);
      // A focused element of a child browsing context also focuses its
      // browsing context container in the parent document.
      var view = document.defaultView;
      if (view !== null && view !== undefined &&
          view.frameElement !== null && view.frameElement !== undefined) {
        var parentView = view.parent;
        if (parentView !== null && parentView !== undefined &&
            typeof parentView.__zipSetFocus === 'function') {
          var parentDocument = view.frameElement.ownerDocument;
          var parentActive = typeof parentView.__zipActiveElement === 'function'
            ? parentView.__zipActiveElement(parentDocument) : null;
          if (parentActive !== null && parentActive !== undefined &&
              parentActive !== view.frameElement &&
              parentActive !== (parentDocument !== null && parentDocument !== undefined
                ? parentDocument.body : null) &&
              parentActive !== (parentDocument !== null && parentDocument !== undefined
                ? parentDocument.documentElement : null)) {
            try {
              Object.defineProperty(view, '__zipFramePreviousFocus', {
                value: { view: parentView, element: parentActive },
                writable: true, configurable: true
              });
            } catch (error) {}
          }
          parentView.__zipSetFocus(view.frameElement, true);
        }
      }
      return;
    }
    if (previous !== element) return;
    ACTIVE.delete(document);
    try { document[ACTIVE_KEY] = undefined; } catch (error) {}
    focusGeneration += 1;
    fireFocusEvent(element, 'blur', false, null);
    fireFocusEvent(element, 'focusout', true, null);
    finishValueChange(element);
  };

  function focus() {
    var document = this.ownerDocument;
    // An element outside the document cannot take the focus. A node in a
    // shadow tree of a connected host is connected even though the document
    // does not hold it in its own tree.
    if (!document || this.isConnected !== true) {
      return;
    }
    if (this.localName === 'label') {
      var control = null;
      var forId = plainGet(this, 'for');
      if (forId !== null && forId !== '') {
        control = elementById(document, forId);
      }
      if (control === null && typeof this.querySelector === 'function') {
        control = this.querySelector('button, input, select, textarea');
      }
      if (control !== null && control !== undefined && control !== this) {
        control.focus();
        return;
      }
    }
    if (isDisabledControl(this)) {
      return;
    }
    if (isInertForFocus(this)) {
      return;
    }
    focusElementCore(this);
  }

  function blur() {
    globalThis.__zipSetFocus(this, false);
  }

  // A parsed element keeps `Element.prototype`, so the method goes there and not
  // on `HTMLElement.prototype`, where the HTML standard puts it.
  define(Element.prototype, 'focus', focus);
  define(Element.prototype, 'blur', blur);
  var POINTER_CAPTURE = new Map();
  function pointerCaptureKey(pointerId) {
    var id = Number(pointerId);
    return Number.isFinite(id) ? id : 0;
  }
  define(Element.prototype, 'setPointerCapture', function setPointerCapture(pointerId) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    POINTER_CAPTURE.set(pointerCaptureKey(pointerId), this);
  });
  define(Element.prototype, 'releasePointerCapture', function releasePointerCapture(pointerId) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var key = pointerCaptureKey(pointerId);
    if (POINTER_CAPTURE.get(key) === this) POINTER_CAPTURE.delete(key);
  });
  define(Element.prototype, 'hasPointerCapture', function hasPointerCapture(pointerId) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) === this;
  });
  globalThis.__zipPointerCaptureTarget = function (pointerId) {
    return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) || null;
  };
  globalThis.__zipReleasePointerCapture = function (pointerId) {
    POINTER_CAPTURE.delete(pointerCaptureKey(pointerId));
  };
