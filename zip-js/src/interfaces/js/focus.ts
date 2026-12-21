  // Focus is a state of the realm, not of the tree: one element per document is
  // active, and `document.activeElement` falls back to `body`. The map is a
  // WeakMap so a document that no script keeps can go away.
  var ACTIVE = new WeakMap<Doc, El>();
  var FOCUS_VALUE = new WeakMap<El, string>();
  var USER_EDIT = new WeakSet<El>();
  var USER_MODIFIED = new WeakSet<El>();
  var BAD_INPUT = new WeakSet<El>();
  // A script of another realm reads `activeElement` of this document, and its
  // getter uses the map of its own realm. The symbol property carries the
  // active element across the realms of the page, like the event state.
  var ACTIVE_KEY = Symbol.for('zip.dom.focus.active');
  var focusGeneration = 0;

  function defaultActive(document: Doc) {
    if (document === null || document === undefined) return undefined;
    return document.body !== null && document.body !== undefined
      ? document.body : null;
  }

  function activeOf(document: Doc) {
    var element = ACTIVE.get(document);
    if (element === undefined && document !== null &&
        (typeof document === 'object' || typeof document === 'function')) {
      element = (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY];
    }
    if (element !== undefined && element.isConnected === false) {
      ACTIVE.delete(document);
      try { (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined; } catch (error) {}
      focusGeneration += 1;
      return defaultActive(document);
    }
    return element === undefined ? defaultActive(document) : element;
  }

  globalThis.__zipFocusGeneration = function () { return focusGeneration; };

  function fireFocusEvent(node: El, type: string, bubbles: boolean, related: El | null) {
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

  function finishValueChange(element: El) {
    if (!isTextControl(element)) return;
    var edited = USER_EDIT.has(element);
    var before = FOCUS_VALUE.get(element);
    USER_EDIT.delete(element);
    FOCUS_VALUE.delete(element);
    if (edited && before !== undefined && controlValue(element) !== before) {
      element.dispatchEvent((trustedEvent('change', { bubbles: true, cancelable: false }) as unknown as Event));
    }
  }

  function retargetToDocument(element: El) {
    var current: El | null = element;
    var guard = 0;
    while (current !== null && current !== undefined && guard < 256) {
      var host: El | null = null;
      var node: El | null = current.parentNode;
      while (node !== null && node !== undefined) {
        if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
          host = node['host'];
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

  function shadowRootActive(root: El) {
    if (root === null || root === undefined || root.nodeType !== 11) return null;
    var document_ = root.ownerDocument || (root['host'] && root['host'].ownerDocument);
    if (document_ === null || document_ === undefined) return null;
    var active = activeOf(document_);
    if (active === null || active === undefined) return null;
    var current: El | null = active as El;
    var guard = 0;
    while (current !== null && current !== undefined && guard < 256) {
      if (current.nodeType === 11 && (current as El).host !== null && (current as El).host !== undefined) {
        current = (current as El).host!;
        guard++;
        continue;
      }
      if (current.parentNode === root) return current;
      if (current.parentNode === null || current.parentNode === undefined) break;
      current = current.parentNode as El | null;
      guard++;
    }
    return null;
  }
  globalThis.__zipShadowRootActiveElement = (shadowRootActive as unknown as (...args: unknown[]) => unknown);

  function flatTreeChildren(element: El) {
    if (element === null || element === undefined) return [];
    var source = (element.nodeType === 1 && element.shadowRoot !== null &&
      element.shadowRoot !== undefined && element.shadowRoot.childNodes)
      ? element.shadowRoot : element;
    var nodes = source.childNodes;
    var out: El[] = [];
    if (nodes === null || nodes === undefined) return out;
    for (var index = 0; index < nodes.length; index++) {
      var child = nodes[index];
      if (child!.nodeType !== 1) continue;
      if ((child as unknown as El)!.localName === 'slot' && typeof (child as unknown as El)!['assignedNodes'] === 'function') {
        var assigned: El[] = [];
        try { assigned = (child as unknown as El)!['assignedNodes']!({flatten: true}) as El[]; } catch (error) { assigned = []; }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai]!.nodeType === 1) out.push((assigned[ai] as unknown as El));
        }
      } else {
        out.push((child as unknown as El));
      }
    }
    return out;
  }

  function flatTreeDescendants(root: El, allowShadowHost: boolean) {
    var out: El[] = [];
    var stack: El[] = [];
    var children = flatTreeChildren(root);
    for (var index = children.length - 1; index >= 0; index--) stack.push((children[index] as unknown as El));
    var guard = 0;
    while (stack.length > 0 && guard < 10000) {
      guard++;
      var element = stack.pop();
      out.push((element as unknown as El));
      var next = flatTreeChildren((element as unknown as El));
      for (var ni = next.length - 1; ni >= 0; ni--) stack.push((next[ni] as unknown as El));
    }
    return out;
  }

  function focusableInShadow(element: El, allowNegativeTabindex: boolean) {
    if (element === null || element === undefined || element.nodeType !== 1) return false;
    if (element['disabled'] === true) return false;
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

  function shadowFocusDelegate(root: El, allowNegativeTabindex: boolean) {
    var elements = flatTreeDescendants(root, true);
    for (var index = 0; index < elements.length; index++) {
      var element = elements[index];
      if (typeof element!.hasAttribute === 'function' && element!.hasAttribute('autofocus') &&
          focusableInShadow((element as unknown as El), true)) return element;
    }
    for (var second = 0; second < elements.length; second++) {
      if (focusableInShadow((elements[second] as unknown as El), allowNegativeTabindex === true)) {
        return elements[second];
      }
    }
    return null;
  }

  var FOCUS_SCROLL_SUPPRESS = 0;
  function scrollFocusedIntoView(element: El) {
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
        document_.dispatchEvent((trustedEvent('scroll', { bubbles: false, cancelable: false }) as unknown as Event));
      } catch (error) {}
    }
  }

  function focusElementCore(element: El) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    if (element.shadowRoot !== null && element.shadowRoot !== undefined &&
        element.shadowRoot.delegatesFocus === true) {
      var delegate = shadowFocusDelegate((element.shadowRoot as unknown as El), true);
      if (delegate !== null && delegate !== element) {
        focusElementCore((delegate as unknown as El));
        return;
      }
    }
    globalThis.__zipSetFocus(element, true);
    scrollFocusedIntoView(element);
  }

  globalThis.__zipActiveElement = (function (document_: Doc) {
    return retargetToDocument((activeOf(document_) as unknown as El));
  } as unknown as (...args: unknown[]) => unknown);
  interface ViewLike {
    frameElement?: (Element & { ownerDocument?: Doc | null }) | null;
    parent?: {
      __zipSetFocus?: (...args: unknown[]) => unknown;
      __zipActiveElement?: (...args: unknown[]) => unknown;
    } | null;
    [key: string]: unknown;
  }
  globalThis.__zipSetFocus = (function (element: object & { ownerDocument?: { defaultView?: ViewLike | null } }, focused: unknown) {
    var document = element.ownerDocument;
    var previous = activeOf((document as unknown as Document));
    var fallback = defaultActive((document as unknown as Document));
    if (focused) {
      if (previous === element && ACTIVE.get((document! as unknown as Document)) === element) return;
      // The default active element is not focusable, so it does not get a
      // `blur` when the first element takes the focus.
      if (previous !== null && previous !== undefined && previous !== fallback) {
        finishValueChange((previous as unknown as El));
        fireFocusEvent((previous as unknown as El), 'blur', false, (element as unknown as El | null));
        fireFocusEvent((previous as unknown as El), 'focusout', true, (element as unknown as El | null));
      }
      if (isTextControl((element as unknown as El))) {
        FOCUS_VALUE.set((element as unknown as El), controlValue((element as unknown as El)));
        USER_EDIT.delete((element as unknown as El));
      }
      ACTIVE.set((document! as unknown as Document), (element as unknown as El));
      try {
        Object.defineProperty(document, ACTIVE_KEY, {
          value: element, writable: true, configurable: true
        });
      } catch (error) {}
      focusGeneration += 1;
      fireFocusEvent((element as unknown as El), 'focus', false, (previous === fallback ? null : previous as unknown as El | null));
      fireFocusEvent((element as unknown as El), 'focusin', true, (previous === fallback ? null : previous as unknown as El | null));
      // A focused element of a child browsing context also focuses its
      // browsing context container in the parent document.
      var view = document!.defaultView;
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
    ACTIVE.delete((document! as unknown as Document));
    try { (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined; } catch (error) {}
    focusGeneration += 1;
    fireFocusEvent((element as unknown as El), 'blur', false, null);
    fireFocusEvent((element as unknown as El), 'focusout', true, null);
    finishValueChange((element as unknown as El));
  } as unknown as (...args: unknown[]) => unknown);

  function focus(this: El) {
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
        control = elementById((document as unknown as El), (forId as unknown as string));
      }
      if (control === null && typeof this.querySelector === 'function') {
        control = this.querySelector('button, input, select, textarea');
      }
      if (control !== null && control !== undefined && control !== this) {
        (control as unknown as El)['focus']!();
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

  function blur(this: El) {
    globalThis.__zipSetFocus(this, false);
  }

  // A parsed element keeps `Element.prototype`, so the method goes there and not
  // on `HTMLElement.prototype`, where the HTML standard puts it.
  define(Element.prototype, 'focus', focus);
  define(Element.prototype, 'blur', blur);
  var POINTER_CAPTURE = new Map();
  function pointerCaptureKey(pointerId: number) {
    var id = Number(pointerId);
    return Number.isFinite(id) ? id : 0;
  }
  define(Element.prototype, 'setPointerCapture', function setPointerCapture(pointerId: number) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    POINTER_CAPTURE.set(pointerCaptureKey(pointerId), this);
  });
  define(Element.prototype, 'releasePointerCapture', function releasePointerCapture(pointerId: number) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var key = pointerCaptureKey(pointerId);
    if (POINTER_CAPTURE.get(key) === this) POINTER_CAPTURE.delete(key);
  });
  define(Element.prototype, 'hasPointerCapture', function hasPointerCapture(pointerId: number) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) === this;
  });
  globalThis.__zipPointerCaptureTarget = (function (pointerId: number) {
    return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) || null;
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipReleasePointerCapture = (function (pointerId: number) {
    POINTER_CAPTURE.delete(pointerCaptureKey(pointerId));
  } as unknown as (...args: unknown[]) => unknown);
