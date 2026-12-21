  var DIALOG_TOP_LAYER: El[] = [];
  (globalThis as unknown as { __zipDialogTopLayer: unknown }).__zipDialogTopLayer = DIALOG_TOP_LAYER;
  var POPOVER_OPEN = new WeakSet();
  var POPOVER_TOP_LAYER: El[] = [];
  var POPOVER_TOGGLE_PENDING = new WeakMap();
  var POPOVER_PREVIOUS_FOCUS = new WeakMap();
  var TOP_ORDER = 0;
  var TOP_ORDER_OF = new WeakMap();
  (globalThis as unknown as { __zipPopoverTopLayer: unknown }).__zipPopoverTopLayer = POPOVER_TOP_LAYER;

  function popoverType(element: El) {
    if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
      return null;
    }
    var value = element.getAttribute('popover');
    if (value === null || value === undefined) return null;
    return asciiLower(String(value)) === 'manual' ? 'manual' : 'auto';
  }

  function flatTreeParent(node: El): El | null {
    if (node === null || node === undefined) return null;
    if (node.assignedSlot !== null && node.assignedSlot !== undefined) return node.assignedSlot as unknown as El;
    var parent = node.parentNode;
    if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
        parent['host'] !== null && parent['host'] !== undefined) return parent['host'] as unknown as El;
    return parent;
  }

  function composedContains(ancestor: El, node: El) {
    if (ancestor === null || ancestor === undefined || node === null || node === undefined) {
      return false;
    }
    var current: El | null = node;
    var depth = 0;
    while (current !== null && current !== undefined && depth < 256) {
      if (current === ancestor) return true;
      current = flatTreeParent(current);
      depth++;
    }
    return false;
  }

  function popoverTopLayerRemove(popover: El) {
    var at = POPOVER_TOP_LAYER.indexOf(popover);
    if (at !== -1) POPOVER_TOP_LAYER.splice(at, 1);
  }

  function queuePopoverToggle(popover: El, oldState: string, newState: string) {
    var pending = POPOVER_TOGGLE_PENDING.get(popover);
    if (pending !== undefined) {
      pending.newState = newState;
      return;
    }
    pending = { oldState: oldState, newState: newState };
    POPOVER_TOGGLE_PENDING.set(popover, pending);
    queueDialogTask(function () {
      POPOVER_TOGGLE_PENDING.delete(popover);
      popover.dispatchEvent(dialogToggleEvent('toggle', pending.oldState,
        pending.newState, false, null));
    });
  }

  function hidePopoverFor(popover: El) {
    if (!POPOVER_OPEN.has(popover)) return;
    fireDialogBeforeToggle(popover, 'open', 'closed', false, null);
    if (!POPOVER_OPEN.has(popover)) return;
    POPOVER_OPEN.delete(popover);
    popoverTopLayerRemove(popover);
    TOP_ORDER_OF.delete(popover);
    queuePopoverToggle(popover, 'open', 'closed');
  }

  function showPopoverFor(popover: El) {
    if (popover === null || popover === undefined || popover.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    if (typeof popover.hasAttribute !== 'function' || !popover.hasAttribute('popover')) {
      throw new DOMException('The element does not have a popover attribute', 'NotSupportedError');
    }
    if (popover.isConnected !== true) {
      throw new DOMException('The element is not connected', 'InvalidStateError');
    }
    if (POPOVER_OPEN.has(popover)) return;
    if (popoverType(popover) === 'auto') {
      var open: El[] = POPOVER_TOP_LAYER.slice();
      for (var index = open.length - 1; index >= 0; index--) {
        var other = open[index];
        if (other === popover || !POPOVER_OPEN.has(other!)) continue;
        if (composedContains(other!, popover)) continue;
        if (popoverType(other!) === 'auto') hidePopoverFor(other!);
      }
    }
    var document_ = popover.ownerDocument;
    if (document_ !== null && document_ !== undefined) {
      var previous = activeOf(document_);
      if (previous !== null && previous !== undefined) {
        POPOVER_PREVIOUS_FOCUS.set(popover, previous);
      }
    }
    if (!fireDialogBeforeToggle(popover, 'closed', 'open', true, null)) return;
    if (POPOVER_OPEN.has(popover)) return;
    POPOVER_OPEN.add(popover);
    TOP_ORDER_OF.set(popover, ++TOP_ORDER);
    POPOVER_TOP_LAYER.push(popover);
    queuePopoverToggle(popover, 'closed', 'open');
  }

  function dialogTopLayerAdd(dialog: El) {
    var at = DIALOG_TOP_LAYER.indexOf(dialog);
    if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
    DIALOG_TOP_LAYER.push(dialog);
  }

  function dialogTopLayerRemove(dialog: El) {
    var at = DIALOG_TOP_LAYER.indexOf(dialog);
    if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
  }

  function isDialog(element: El) {
    return element !== null && typeof element === 'object' && element.nodeType === 1 &&
      element.localName === 'dialog';
  }

  function dialogOpen(dialog: El) {
    return plainHas(dialog, 'open');
  }

  function dialogReturnValue(dialog: El) {
    var value = DIALOG_RETURN.get(dialog);
    return value === undefined ? '' : value;
  }

  function dialogClosedBy(dialog: El) {
    var attribute = plainGet(dialog, 'closedby');
    if (attribute !== null) {
      var lowered = asciiLower(String(attribute));
      if (lowered === 'any' || lowered === 'closerequest' || lowered === 'none') {
        return lowered;
      }
    }
    if (dialogOpen(dialog) && DIALOG_MODAL.has(dialog)) return 'closerequest';
    return 'none';
  }

  function dialogToggleEvent(type: string, oldState: string, newState: string, cancelable: boolean, source: unknown): Event {
    var init = {
      bubbles: false, cancelable: cancelable === true,
      oldState: oldState, newState: newState,
      source: (source === undefined ? null : source) as Element | null
    };
    if (typeof globalThis.__zipTrustedEvent === 'function') {
      var trusted = globalThis.__zipTrustedEvent('toggle', type, init);
      if (trusted !== undefined && trusted !== null) return trusted as Event;
    }
    if (typeof globalThis.ToggleEvent === 'function') {
      return new globalThis.ToggleEvent(type, init);
    }
    var event = trustedEvent(type, init);
    try {
      Object.defineProperty(event, 'oldState', {
        value: oldState, enumerable: true, configurable: true
      });
      Object.defineProperty(event, 'newState', {
        value: newState, enumerable: true, configurable: true
      });
      Object.defineProperty(event, 'source', {
        value: init.source, enumerable: true, configurable: true
      });
    } catch (error) {}
    return event;
  }

  function queueDialogTask(callback: (...args: unknown[]) => unknown) {
    if (typeof Promise === 'function') {
      Promise.resolve().then(callback);
      return;
    }
    globalThis.setTimeout(callback, 0);
  }

  function queueDialogToggle(dialog: El, oldState: string, newState: string, source?: unknown) {
    var pending = DIALOG_TOGGLE_PENDING.get(dialog);
    if (pending !== undefined) {
      pending.newState = newState;
      pending.source = source === undefined ? null : source;
      return;
    }
    pending = { oldState: oldState, newState: newState,
      source: source === undefined ? null : source };
    DIALOG_TOGGLE_PENDING.set(dialog, pending);
    queueDialogTask(function () {
      DIALOG_TOGGLE_PENDING.delete(dialog);
      dialog.dispatchEvent(dialogToggleEvent('toggle', pending.oldState,
        pending.newState, false, pending.source));
    });
  }

  function fireDialogBeforeToggle(dialog: El, oldState: string, newState: string, cancelable: boolean, source: unknown) {
    var event = dialogToggleEvent('beforetoggle', oldState, newState, cancelable, source);
    var allowed = dialog.dispatchEvent((event as unknown as Event));
    return cancelable === true ? allowed : true;
  }

  function collectOpenDialogs(root: El, out: unknown[], depth: number) {
    if (root === null || root === undefined || depth > 32 ||
        typeof root.querySelectorAll !== 'function') return;
    var all = root.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      var element = all[index];
      if (element === null || element === undefined || element.nodeType !== 1) continue;
      if (isDialog((element as unknown as El)) && dialogOpen((element as unknown as El))) out.push(element);
      if (element.shadowRoot !== null && element.shadowRoot !== undefined) {
        collectOpenDialogs((element.shadowRoot as unknown as El), out, depth + 1);
      }
    }
  }
  function dialogTop(document_: Doc) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return null;
    }
    var open: El[] = [];
    collectOpenDialogs((document_ as unknown as El), open, 0);
    if (open.length === 0) return null;
    var best = open[0];
    var bestOrder = TOP_ORDER_OF.get((best as unknown as WeakKey)) || 0;
    for (var index = 1; index < open.length; index++) {
      var order = TOP_ORDER_OF.get((open[index] as unknown as WeakKey)) || 0;
      if (order >= bestOrder) {
        best = open[index];
        bestOrder = order;
      }
    }
    return best;
  }

  function ensureDialogDocumentFor(document_: Doc) {
    if (document_ === null || document_ === undefined ||
        typeof document_.addEventListener !== 'function' ||
        DIALOG_DOCUMENTS.has(document_)) {
      return;
    }
    DIALOG_DOCUMENTS.add(document_);
    var keyHandler = function (event: Event) {
      var key = event === null || event === undefined ? null : (event as unknown as { key?: string | null }).key;
      if (key !== 'Escape' && key !== '\uE00C') return;
      if (event.isTrusted !== true) return;
      if (event.defaultPrevented === true) return;
      Promise.resolve().then(function () {
        if (event.defaultPrevented === true) return;
        var top = dialogTop(document_);
        var topPopover = null;
        for (var pi = POPOVER_TOP_LAYER.length - 1; pi >= 0; pi--) {
          var candidatePopover = POPOVER_TOP_LAYER[pi];
          if (candidatePopover!.isConnected === true && POPOVER_OPEN.has(candidatePopover!) &&
              popoverType(candidatePopover!) === 'auto') {
            topPopover = candidatePopover;
            break;
          }
        }
        if (topPopover !== null) {
          var popoverOrder = TOP_ORDER_OF.get(topPopover!) || 0;
          var dialogOrder = top !== null ? (TOP_ORDER_OF.get((top as unknown as WeakKey)) || 0) : -1;
          if (top === null || popoverOrder > dialogOrder) {
            hidePopoverFor(topPopover!);
            return;
          }
        }
        if (top === null || dialogClosedBy((top as unknown as El)) === 'none') return;
        requestDialogClose((top as unknown as El), undefined, false, true);
      });
    };
    var keyView = (document_.defaultView || globalThis) as unknown as { addEventListener?: (type: string, listener: (event: Event) => void, capture: boolean) => void };
    if (keyView && (keyView as unknown) !== (document_ as unknown) && typeof keyView.addEventListener === 'function') {
      keyView.addEventListener('keydown', keyHandler, false);
    } else {
      document_.addEventListener('keydown', keyHandler, false);
    }
    var originalTarget = function (event: Event) {
      if (event === null || event === undefined) return null;
      if (typeof event.composedPath === 'function') {
        try {
          var path = event.composedPath();
          if (path !== null && path !== undefined && path.length > 0) return path[0];
        } catch (error) {}
      }
      return event.target;
    };
    var pointerDownTargets = new WeakMap();
    document_.addEventListener('pointerdown', function (event: Event) {
      pointerDownTargets.set(document_, originalTarget(event));
    }, true);
    document_.addEventListener('click', function (event: Event) {
      var top = dialogTop(document_);
      var down = pointerDownTargets.get(document_);
      pointerDownTargets.delete(document_);
      var target = originalTarget(event);
      var modalTop = top !== null && typeof top!.matches === 'function' &&
        top!.matches(':modal') === true ? top : null;
      var openPopovers = POPOVER_TOP_LAYER.slice();
      for (var pi = openPopovers.length - 1; pi >= 0; pi--) {
        var popover = openPopovers[pi];
        if (!POPOVER_OPEN.has(popover!) || popoverType(popover!) !== 'auto') continue;
        if (target !== null && target !== undefined &&
            composedContains(popover!, (target as unknown as El))) continue;
        if (down !== null && down !== undefined &&
            composedContains(popover!, down)) continue;
        if (modalTop !== null && !composedContains((modalTop as unknown as El), popover!)) continue;
        hidePopoverFor(popover!);
      }
      if (top === null || dialogClosedBy((top as unknown as El)) !== 'any') return;
      if (target === top) return;
      if (target !== null && target !== undefined && composedContains((top as unknown as El), (target as unknown as El))) return;
      if (down !== null && down !== undefined && composedContains((top as unknown as El), down)) return;
      requestDialogClose((top as unknown as El), undefined, false, true);
    }, true);
  }

  function ensureDialogDocument(dialog: El) {
    ensureDialogDocumentFor((dialog.ownerDocument as unknown as Doc));
  }

  function dialogAutofocusCandidate(candidate: El, dialog: El) {
    if (candidate === null || candidate === undefined || candidate.nodeType !== 1) return false;
    if (candidate['disabled'] === true) return false;
    if (plainHas(candidate, 'hidden')) return false;
    if (isInertNode(candidate)) return false;
    var parent = candidate.parentNode;
    while (parent !== null && parent !== undefined && parent.nodeType === 1) {
      if (isDialog(parent) && parent !== dialog && !dialogOpen(parent)) return false;
      parent = parent.parentNode;
    }
    return focusableInShadow(candidate, true);
  }

  function dialogFocus(dialog: El, modal?: boolean) {
    if (dialog.isConnected !== true) return;
    if (isInertForFocus(dialog)) return;
    var target = null;
    if (plainHas(dialog, 'autofocus')) {
      target = dialog;
    } else if (typeof dialog.querySelectorAll === 'function') {
      var autofocus: ArrayLike<Element> = [];
      try { autofocus = dialog.querySelectorAll('[autofocus]'); } catch (error) { autofocus = []; }
      for (var af = 0; af < autofocus.length; af++) {
        if (dialogAutofocusCandidate((autofocus[af] as unknown as El), dialog)) {
          target = autofocus[af];
          break;
        }
      }
    }
    if (target === null || target === undefined) {
      var candidates = typeof dialog.querySelectorAll === 'function'
        ? dialog.querySelectorAll('*') : [];
      for (var index = 0; index < candidates.length; index++) {
        var candidate = candidates[index];
        if ((candidate as unknown as El)['disabled'] === true) continue;
        if (isDialog((candidate! as unknown as El)) && !dialogOpen((candidate! as unknown as El))) continue;
        if (!focusableInShadow((candidate! as unknown as El), false)) continue;
        var insideClosedDialog = false;
        var parentNode = candidate!.parentNode;
        while (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
          if (isDialog((parentNode as unknown as El)) && parentNode !== dialog && !dialogOpen((parentNode as unknown as El))) {
            insideClosedDialog = true;
            break;
          }
          parentNode = parentNode.parentNode;
        }
        if (insideClosedDialog) continue;
        target = candidate;
        break;
      }
    }
    if (target === null || target === undefined) target = dialog;
    if (typeof (target as unknown as El).focus === 'function') (target as unknown as El).focus!();
  }

  function showDialog(dialog: El, modal: boolean, source?: unknown) {
    if (modal && DIALOG_CLOSING_MODELESS.has(dialog)) {
      throw new DOMException('The dialog is closing', 'InvalidStateError');
    }
    if (dialogOpen(dialog)) {
      if (modal && !DIALOG_MODAL.has(dialog)) {
        throw new DOMException('The dialog is already open', 'InvalidStateError');
      }
      if (!modal && DIALOG_MODAL.has(dialog)) {
        throw new DOMException('The dialog is already open as a modal', 'InvalidStateError');
      }
      return;
    }
    if (dialog.isConnected !== true && modal) {
      throw new DOMException('The dialog is not connected', 'InvalidStateError');
    }
    var document_ = dialog.ownerDocument;
    if (modal && (document_ === null || document_ === undefined ||
        document_.defaultView === null || document_.defaultView === undefined)) {
      throw new DOMException('The document is not active', 'InvalidStateError');
    }
    ensureDialogDocument(dialog);
    var previous = document_ !== null && document_ !== undefined
      ? activeOf(document_) : null;
    if (!fireDialogBeforeToggle(dialog, 'closed', 'open', true, source)) return;
    if (dialogOpen(dialog)) {
      if (modal) DIALOG_MODAL.add(dialog);
      return;
    }
    if (modal && POPOVER_OPEN.has(dialog)) return;
    if (modal && dialog.isConnected !== true) return;
    TOP_ORDER_OF.set(dialog, ++TOP_ORDER);
    if (modal) DIALOG_MODAL.add(dialog);
    else DIALOG_MODAL.delete(dialog);
    DIALOG_SHOWN.add(dialog);
    (globalThis as unknown as { __zipDialogShownAny: unknown }).__zipDialogShownAny = true;
    if (modal) dialogTopLayerAdd(dialog);
    if (previous !== null && previous !== undefined) {
      DIALOG_PREVIOUS_FOCUS.set(dialog, previous);
    }
    DIALOG_CHANGING.add(dialog);
    try {
      dialog.setAttribute('open', '');
    } finally {
      DIALOG_CHANGING.delete(dialog);
    }
    if (modal && isInertNode(dialog)) {
      if (document_ !== null && document_ !== undefined && document_.body) {
        globalThis.__zipSetFocus(document_.body, true);
      }
    } else {
      dialogFocus(dialog, modal);
    }
    queueDialogToggle(dialog, 'closed', 'open', source);
  }

  function closeDialog(dialog: El, result: unknown, hasResult: boolean, source?: unknown) {
    if (!dialogOpen(dialog)) return;
    fireDialogBeforeToggle(dialog, 'open', 'closed', false, source);
    if (!dialogOpen(dialog)) return;
    if (hasResult) DIALOG_RETURN.set(dialog, String(result));
    var wasModal = DIALOG_MODAL.has(dialog);
    DIALOG_MODAL.delete(dialog);
    DIALOG_SHOWN.delete(dialog);
    dialogTopLayerRemove(dialog);
    DIALOG_CHANGING.add(dialog);
    try {
      dialog.removeAttribute('open');
    } finally {
      DIALOG_CHANGING.delete(dialog);
    }
    queueDialogToggle(dialog, 'open', 'closed', source);
    queueDialogTask(function () {
      dialog.dispatchEvent((trustedEvent('close', { bubbles: false, cancelable: false }) as unknown as Event));
    });
    var previous = DIALOG_PREVIOUS_FOCUS.get(dialog);
    DIALOG_PREVIOUS_FOCUS.delete(dialog);
    var owner = dialog.ownerDocument;
    var body = owner !== null && owner !== undefined ? owner.body : null;
    var root = owner !== null && owner !== undefined ? owner.documentElement : null;
    var activeNow = owner !== null && owner !== undefined ? activeOf(owner) : null;
    var activeInside = activeNow === dialog || composedContains(dialog, (activeNow as unknown as El));
    interface FrameFocus { element: El; view: { __zipSetFocus?: (...args: unknown[]) => unknown } | null; }
    var framePrevious: FrameFocus | null = null;
    if (wasModal && owner !== null && owner !== undefined) {
      var ownerView = owner.defaultView;
      if (ownerView !== null && ownerView !== undefined &&
          ownerView.frameElement !== null && ownerView.frameElement !== undefined &&
          (ownerView as unknown as { __zipFramePreviousFocus?: FrameFocus | null | undefined }).__zipFramePreviousFocus !== null && (ownerView as unknown as { __zipFramePreviousFocus?: FrameFocus | null | undefined }).__zipFramePreviousFocus !== undefined) {
        var savedFrame = (ownerView as unknown as { __zipFramePreviousFocus?: FrameFocus | null | undefined }).__zipFramePreviousFocus!;
        if (savedFrame.element !== null && savedFrame.element !== undefined &&
            savedFrame.element.isConnected === true) {
          framePrevious = savedFrame;
        }
        try { (ownerView as unknown as { __zipFramePreviousFocus?: FrameFocus | null | undefined }).__zipFramePreviousFocus = undefined; } catch (error) {}
      }
    }
    if (framePrevious !== null && (previous === null || previous === undefined ||
        previous === body || previous === root)) {
      if (typeof globalThis.__zipSetFocus === 'function') globalThis.__zipSetFocus(dialog, false);
      if (framePrevious.view !== null && framePrevious.view !== undefined &&
          typeof framePrevious.view.__zipSetFocus === 'function') {
        framePrevious.view.__zipSetFocus(framePrevious.element, true);
      } else if (typeof framePrevious.element['focus'] === 'function') {
        framePrevious.element['focus']();
      }
      return;
    }
    if (previous !== null && previous !== undefined &&
        previous !== body && previous !== root && previous.isConnected === true &&
        typeof previous.focus === 'function' && (wasModal || activeInside)) {
      if (!wasModal) DIALOG_CLOSING_MODELESS.add(dialog);
      FOCUS_SCROLL_SUPPRESS++;
      try {
        previous.focus();
      } finally {
        FOCUS_SCROLL_SUPPRESS--;
        DIALOG_CLOSING_MODELESS.delete(dialog);
      }
    } else if (wasModal) {
      var fixup = function () {
        if (owner === null || owner === undefined) return;
        var active = activeOf(owner);
        if (active !== null && active !== undefined && active !== body &&
            dialog.contains(active) && body && typeof body.focus === 'function') {
          body.focus();
        }
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        globalThis.requestAnimationFrame(fixup);
      } else {
        setTimeout(fixup, 0);
      }
    }
  }

  function requestDialogClose(dialog: El, result: unknown, hasResult: boolean, fromUser: boolean, source?: unknown) {
    if (!dialogOpen(dialog)) return;
    if (dialog.isConnected !== true) return;
    var document_ = dialog.ownerDocument;
    if (document_ === null || document_ === undefined ||
        document_.defaultView === null || document_.defaultView === undefined) {
      return;
    }
    if (fromUser && dialogClosedBy(dialog) === 'none') return;
    if (DIALOG_REQUESTING.has(dialog)) return;
    DIALOG_REQUESTING.add(dialog);
    var allowed = true;
    try {
      allowed = dialog.dispatchEvent(trustedEvent('cancel', {
        bubbles: false, cancelable: true
      }));
    } finally {
      DIALOG_REQUESTING.delete(dialog);
    }
    if (!allowed) return;
    closeDialog(dialog, result, hasResult, source);
  }

