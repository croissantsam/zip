  // The dialog element: open state, return value, closedby reflection, the
  // modal flag and the cancel/close/toggle events.
  var DIALOG_RETURN = new WeakMap();
  var DIALOG_MODAL = new WeakSet();
  var DIALOG_CHANGING = new WeakSet();
  var DIALOG_REQUESTING = new WeakSet();
  var DIALOG_TOGGLE_PENDING = new WeakMap();
  var DIALOG_DOCUMENTS = new WeakSet();
  var DIALOG_PREVIOUS_FOCUS = new WeakMap();
  var DIALOG_SHOWN = new WeakSet();
  var DIALOG_CLOSING_MODELESS = new WeakSet();
  var DETAILS_TOGGLE_PENDING = new WeakMap();
  var DETAILS_OPEN_STATE = new WeakMap();
  var DETAILS_TOGGLE_SOURCE = new WeakMap();

  function queueDetailsToggle(details, oldState, newState, source) {
    var pending = DETAILS_TOGGLE_PENDING.get(details);
    if (pending !== undefined) {
      pending.newState = newState;
      if (source !== undefined && source !== null) pending.source = source;
      return;
    }
    pending = { oldState: oldState, newState: newState,
      source: source === undefined ? null : source };
    DETAILS_TOGGLE_PENDING.set(details, pending);
    queueDialogTask(function () {
      DETAILS_TOGGLE_PENDING.delete(details);
      details.dispatchEvent(dialogToggleEvent('toggle', pending.oldState,
        pending.newState, false, pending.source));
    });
  }

  function detailsName(details) {
    var raw = plainGet(details, 'name');
    if (raw === null || raw === undefined) return null;
    var text = String(raw);
    return text === '' ? null : text;
  }
  function detailsScope(details) {
    try {
      if (typeof details.getRootNode === 'function') return details.getRootNode();
    } catch (error) {}
    return details.ownerDocument || null;
  }
  function detailsInScope(details) {
    var scope = detailsScope(details);
    var list = [];
    if (scope === null || scope === undefined) return list;
    if (scope.nodeType === 1 && scope.localName === 'details') list.push(scope);
    if (typeof scope.querySelectorAll === 'function') {
      var found = scope.querySelectorAll('details');
      for (var index = 0; index < found.length; index++) {
        if (list.indexOf(found[index]) === -1) list.push(found[index]);
      }
    }
    return list;
  }
  function closeOtherDetailsInGroup(details) {
    var name = detailsName(details);
    if (name === null) return;
    var scope = detailsScope(details);
    var all = detailsInScope(details);
    for (var index = 0; index < all.length; index++) {
      var other = all[index];
      if (other === details) continue;
      if (detailsScope(other) !== scope) continue;
      if (detailsName(other) !== name) continue;
      if (!plainHas(other, 'open')) continue;
      other.removeAttribute('open');
    }
  }
  function detailsNameChanged(details) {
    if (!plainHas(details, 'open')) return;
    var name = detailsName(details);
    if (name === null) return;
    var scope = detailsScope(details);
    var all = detailsInScope(details);
    for (var index = 0; index < all.length; index++) {
      var other = all[index];
      if (other === details) continue;
      if (detailsScope(other) !== scope) continue;
      if (detailsName(other) !== name) continue;
      if (!plainHas(other, 'open')) continue;
      details.removeAttribute('open');
      return;
    }
  }
  function detailsOpenAttributeChanged(details) {
    var isOpen = plainHas(details, 'open');
    var newState = isOpen ? 'open' : 'closed';
    var oldState = DETAILS_OPEN_STATE.has(details)
      ? DETAILS_OPEN_STATE.get(details) : (isOpen ? 'closed' : 'open');
    DETAILS_OPEN_STATE.set(details, newState);
    if (oldState === newState) return;
    var source = DETAILS_TOGGLE_SOURCE.get(details);
    DETAILS_TOGGLE_SOURCE.delete(details);
    queueDetailsToggle(details, oldState, newState, source);
    if (newState === 'open') closeOtherDetailsInGroup(details);
  }
  function detailsInserted(node) {
    if (node === null || typeof node !== 'object') return;
    var inserted = [];
    if (node.nodeType === 1 && isHtmlTag(node, 'details')) inserted.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('details');
      for (var index = 0; index < found.length; index++) {
        if (isHtmlTag(found[index], 'details') && inserted.indexOf(found[index]) === -1) {
          inserted.push(found[index]);
        }
      }
    }
    for (var at = 0; at < inserted.length; at++) {
      var details = inserted[at];
      if (!plainHas(details, 'open')) continue;
      var name = detailsName(details);
      if (name === null) continue;
      var scope = detailsScope(details);
      var all = detailsInScope(details);
      if (all.indexOf(details) === -1) all = inserted;
      var conflict = false;
      for (var otherAt = 0; otherAt < all.length; otherAt++) {
        var other = all[otherAt];
        if (other === details || !plainHas(other, 'open')) continue;
        if (detailsScope(other) !== scope) continue;
        if (detailsName(other) !== name) continue;
        var otherInserted = inserted.indexOf(other);
        if (otherInserted === -1 || all.indexOf(other) < all.indexOf(details)) {
          conflict = true;
          break;
        }
      }
      if (conflict) details.removeAttribute('open');
    }
  }
  globalThis.__zipDetailsInserted = detailsInserted;
  globalThis.__zipDetailsParse = function (document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return;
    }
    var all = document_.querySelectorAll('details');
    for (var index = 0; index < all.length; index++) {
      var details = all[index];
      if (!isHtmlTag(details, 'details')) continue;
      if (!plainHas(details, 'open')) continue;
      if (DETAILS_OPEN_STATE.has(details)) continue;
      DETAILS_OPEN_STATE.set(details, 'open');
      queueDetailsToggle(details, 'closed', 'open', null);
    }
    var seen = [];
    for (var at = 0; at < all.length; at++) {
      var element = all[at];
      if (!isHtmlTag(element, 'details') || !plainHas(element, 'open')) continue;
      var name = detailsName(element);
      if (name === null) continue;
      var scope = detailsScope(element);
      var duplicate = false;
      for (var s = 0; s < seen.length; s++) {
        if (seen[s].scope === scope && seen[s].name === name) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) element.removeAttribute('open');
      else seen.push({ scope: scope, name: name });
    }
  };
  var DIALOG_TOP_LAYER = [];
  globalThis.__zipDialogTopLayer = DIALOG_TOP_LAYER;
  var POPOVER_OPEN = new WeakSet();
  var POPOVER_TOP_LAYER = [];
  var POPOVER_TOGGLE_PENDING = new WeakMap();
  var POPOVER_PREVIOUS_FOCUS = new WeakMap();
  var TOP_ORDER = 0;
  var TOP_ORDER_OF = new WeakMap();
  globalThis.__zipPopoverTopLayer = POPOVER_TOP_LAYER;

  function popoverType(element) {
    if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
      return null;
    }
    var value = element.getAttribute('popover');
    if (value === null || value === undefined) return null;
    return asciiLower(String(value)) === 'manual' ? 'manual' : 'auto';
  }

  function flatTreeParent(node) {
    if (node === null || node === undefined) return null;
    if (node.assignedSlot !== null && node.assignedSlot !== undefined) return node.assignedSlot;
    var parent = node.parentNode;
    if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
        parent.host !== null && parent.host !== undefined) return parent.host;
    return parent;
  }

  function composedContains(ancestor, node) {
    if (ancestor === null || ancestor === undefined || node === null || node === undefined) {
      return false;
    }
    var current = node;
    var depth = 0;
    while (current !== null && current !== undefined && depth < 256) {
      if (current === ancestor) return true;
      current = flatTreeParent(current);
      depth++;
    }
    return false;
  }

  function popoverTopLayerRemove(popover) {
    var at = POPOVER_TOP_LAYER.indexOf(popover);
    if (at !== -1) POPOVER_TOP_LAYER.splice(at, 1);
  }

  function queuePopoverToggle(popover, oldState, newState) {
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

  function hidePopoverFor(popover) {
    if (!POPOVER_OPEN.has(popover)) return;
    fireDialogBeforeToggle(popover, 'open', 'closed', false, null);
    if (!POPOVER_OPEN.has(popover)) return;
    POPOVER_OPEN.delete(popover);
    popoverTopLayerRemove(popover);
    TOP_ORDER_OF.delete(popover);
    queuePopoverToggle(popover, 'open', 'closed');
  }

  function showPopoverFor(popover) {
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
      var open = POPOVER_TOP_LAYER.slice();
      for (var index = open.length - 1; index >= 0; index--) {
        var other = open[index];
        if (other === popover || !POPOVER_OPEN.has(other)) continue;
        if (composedContains(other, popover)) continue;
        if (popoverType(other) === 'auto') hidePopoverFor(other);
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

  function dialogTopLayerAdd(dialog) {
    var at = DIALOG_TOP_LAYER.indexOf(dialog);
    if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
    DIALOG_TOP_LAYER.push(dialog);
  }

  function dialogTopLayerRemove(dialog) {
    var at = DIALOG_TOP_LAYER.indexOf(dialog);
    if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
  }

  function isDialog(element) {
    return element !== null && typeof element === 'object' && element.nodeType === 1 &&
      element.localName === 'dialog';
  }

  function dialogOpen(dialog) {
    return plainHas(dialog, 'open');
  }

  function dialogReturnValue(dialog) {
    var value = DIALOG_RETURN.get(dialog);
    return value === undefined ? '' : value;
  }

  function dialogClosedBy(dialog) {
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

  function dialogToggleEvent(type, oldState, newState, cancelable, source) {
    var init = {
      bubbles: false, cancelable: cancelable === true,
      oldState: oldState, newState: newState,
      source: source === undefined ? null : source
    };
    if (typeof globalThis.__zipTrustedEvent === 'function') {
      var trusted = globalThis.__zipTrustedEvent('toggle', type, init);
      if (trusted !== undefined && trusted !== null) return trusted;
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

  function queueDialogTask(callback) {
    if (typeof Promise === 'function') {
      Promise.resolve().then(callback);
      return;
    }
    globalThis.setTimeout(callback, 0);
  }

  function queueDialogToggle(dialog, oldState, newState, source) {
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

  function fireDialogBeforeToggle(dialog, oldState, newState, cancelable, source) {
    var event = dialogToggleEvent('beforetoggle', oldState, newState, cancelable, source);
    var allowed = dialog.dispatchEvent(event);
    return cancelable === true ? allowed : true;
  }

  function collectOpenDialogs(root, out, depth) {
    if (root === null || root === undefined || depth > 32 ||
        typeof root.querySelectorAll !== 'function') return;
    var all = root.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      var element = all[index];
      if (element === null || element === undefined || element.nodeType !== 1) continue;
      if (isDialog(element) && dialogOpen(element)) out.push(element);
      if (element.shadowRoot !== null && element.shadowRoot !== undefined) {
        collectOpenDialogs(element.shadowRoot, out, depth + 1);
      }
    }
  }
  function dialogTop(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return null;
    }
    var open = [];
    collectOpenDialogs(document_, open, 0);
    if (open.length === 0) return null;
    var best = open[0];
    var bestOrder = TOP_ORDER_OF.get(best) || 0;
    for (var index = 1; index < open.length; index++) {
      var order = TOP_ORDER_OF.get(open[index]) || 0;
      if (order >= bestOrder) {
        best = open[index];
        bestOrder = order;
      }
    }
    return best;
  }

  function ensureDialogDocumentFor(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.addEventListener !== 'function' ||
        DIALOG_DOCUMENTS.has(document_)) {
      return;
    }
    DIALOG_DOCUMENTS.add(document_);
    var keyHandler = function (event) {
      var key = event === null || event === undefined ? null : event.key;
      if (key !== 'Escape' && key !== '\uE00C') return;
      if (event.isTrusted !== true) return;
      if (event.defaultPrevented === true) return;
      Promise.resolve().then(function () {
        if (event.defaultPrevented === true) return;
        var top = dialogTop(document_);
        var topPopover = null;
        for (var pi = POPOVER_TOP_LAYER.length - 1; pi >= 0; pi--) {
          var candidatePopover = POPOVER_TOP_LAYER[pi];
          if (candidatePopover.isConnected === true && POPOVER_OPEN.has(candidatePopover) &&
              popoverType(candidatePopover) === 'auto') {
            topPopover = candidatePopover;
            break;
          }
        }
        if (topPopover !== null) {
          var popoverOrder = TOP_ORDER_OF.get(topPopover) || 0;
          var dialogOrder = top !== null ? (TOP_ORDER_OF.get(top) || 0) : -1;
          if (top === null || popoverOrder > dialogOrder) {
            hidePopoverFor(topPopover);
            return;
          }
        }
        if (top === null || dialogClosedBy(top) === 'none') return;
        requestDialogClose(top, undefined, false, true);
      });
    };
    var keyView = document_.defaultView || globalThis;
    if (keyView && keyView !== document_ && typeof keyView.addEventListener === 'function') {
      keyView.addEventListener('keydown', keyHandler, false);
    } else {
      document_.addEventListener('keydown', keyHandler, false);
    }
    var originalTarget = function (event) {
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
    document_.addEventListener('pointerdown', function (event) {
      pointerDownTargets.set(document_, originalTarget(event));
    }, true);
    document_.addEventListener('click', function (event) {
      var top = dialogTop(document_);
      var down = pointerDownTargets.get(document_);
      pointerDownTargets.delete(document_);
      var target = originalTarget(event);
      var modalTop = top !== null && typeof top.matches === 'function' &&
        top.matches(':modal') === true ? top : null;
      var openPopovers = POPOVER_TOP_LAYER.slice();
      for (var pi = openPopovers.length - 1; pi >= 0; pi--) {
        var popover = openPopovers[pi];
        if (!POPOVER_OPEN.has(popover) || popoverType(popover) !== 'auto') continue;
        if (target !== null && target !== undefined &&
            composedContains(popover, target)) continue;
        if (down !== null && down !== undefined &&
            composedContains(popover, down)) continue;
        if (modalTop !== null && !composedContains(modalTop, popover)) continue;
        hidePopoverFor(popover);
      }
      if (top === null || dialogClosedBy(top) !== 'any') return;
      if (target === top) return;
      if (target !== null && target !== undefined && composedContains(top, target)) return;
      if (down !== null && down !== undefined && composedContains(top, down)) return;
      requestDialogClose(top, undefined, false, true);
    }, true);
  }

  function ensureDialogDocument(dialog) {
    ensureDialogDocumentFor(dialog.ownerDocument);
  }

  function dialogAutofocusCandidate(candidate, dialog) {
    if (candidate === null || candidate === undefined || candidate.nodeType !== 1) return false;
    if (candidate.disabled === true) return false;
    if (plainHas(candidate, 'hidden')) return false;
    if (isInertNode(candidate)) return false;
    var parent = candidate.parentNode;
    while (parent !== null && parent !== undefined && parent.nodeType === 1) {
      if (isDialog(parent) && parent !== dialog && !dialogOpen(parent)) return false;
      parent = parent.parentNode;
    }
    return focusableInShadow(candidate, true);
  }

  function dialogFocus(dialog, modal) {
    if (dialog.isConnected !== true) return;
    if (isInertForFocus(dialog)) return;
    var target = null;
    if (plainHas(dialog, 'autofocus')) {
      target = dialog;
    } else if (typeof dialog.querySelectorAll === 'function') {
      var autofocus = [];
      try { autofocus = dialog.querySelectorAll('[autofocus]'); } catch (error) { autofocus = []; }
      for (var af = 0; af < autofocus.length; af++) {
        if (dialogAutofocusCandidate(autofocus[af], dialog)) {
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
        if (candidate.disabled === true) continue;
        if (isDialog(candidate) && !dialogOpen(candidate)) continue;
        if (!focusableInShadow(candidate, false)) continue;
        var insideClosedDialog = false;
        var parentNode = candidate.parentNode;
        while (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
          if (isDialog(parentNode) && parentNode !== dialog && !dialogOpen(parentNode)) {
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
    if (typeof target.focus === 'function') target.focus();
  }

  function showDialog(dialog, modal, source) {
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
    globalThis.__zipDialogShownAny = true;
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

  function closeDialog(dialog, result, hasResult, source) {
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
      dialog.dispatchEvent(trustedEvent('close', { bubbles: false, cancelable: false }));
    });
    var previous = DIALOG_PREVIOUS_FOCUS.get(dialog);
    DIALOG_PREVIOUS_FOCUS.delete(dialog);
    var owner = dialog.ownerDocument;
    var body = owner !== null && owner !== undefined ? owner.body : null;
    var root = owner !== null && owner !== undefined ? owner.documentElement : null;
    var activeNow = owner !== null && owner !== undefined ? activeOf(owner) : null;
    var activeInside = activeNow === dialog || composedContains(dialog, activeNow);
    var framePrevious = null;
    if (wasModal && owner !== null && owner !== undefined) {
      var ownerView = owner.defaultView;
      if (ownerView !== null && ownerView !== undefined &&
          ownerView.frameElement !== null && ownerView.frameElement !== undefined &&
          ownerView.__zipFramePreviousFocus !== null && ownerView.__zipFramePreviousFocus !== undefined) {
        var savedFrame = ownerView.__zipFramePreviousFocus;
        if (savedFrame.element !== null && savedFrame.element !== undefined &&
            savedFrame.element.isConnected === true) {
          framePrevious = savedFrame;
        }
        try { ownerView.__zipFramePreviousFocus = undefined; } catch (error) {}
      }
    }
    if (framePrevious !== null && (previous === null || previous === undefined ||
        previous === body || previous === root)) {
      if (typeof globalThis.__zipSetFocus === 'function') globalThis.__zipSetFocus(dialog, false);
      if (framePrevious.view !== null && framePrevious.view !== undefined &&
          typeof framePrevious.view.__zipSetFocus === 'function') {
        framePrevious.view.__zipSetFocus(framePrevious.element, true);
      } else if (typeof framePrevious.element.focus === 'function') {
        framePrevious.element.focus();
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

  function requestDialogClose(dialog, result, hasResult, fromUser, source) {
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

  function dialogAttributeChanged(dialog, attribute) {
    if (attribute !== 'open' || DIALOG_CHANGING.has(dialog)) return;
    if (dialogOpen(dialog)) {
      ensureDialogDocument(dialog);
      dialogFocus(dialog);
      return;
    }
    DIALOG_MODAL.delete(dialog);
    DIALOG_PREVIOUS_FOCUS.delete(dialog);
    dialogTopLayerRemove(dialog);
    queueDialogToggle(dialog, 'open', 'closed');
    if (DIALOG_SHOWN.has(dialog)) {
      DIALOG_SHOWN.delete(dialog);
      queueDialogTask(function () {
        dialog.dispatchEvent(trustedEvent('close', { bubbles: false, cancelable: false }));
      });
    }
  }

  getter(Element.prototype, 'returnValue', function () {
    if (!isDialog(this)) return undefined;
    return dialogReturnValue(this);
  });
  setter(Element.prototype, 'returnValue', function (value) {
    if (!isDialog(this)) return;
    DIALOG_RETURN.set(this, String(value));
  });
  getter(Element.prototype, 'closedBy', function () {
    if (!isDialog(this)) return undefined;
    return dialogClosedBy(this);
  });
  setter(Element.prototype, 'closedBy', function (value) {
    if (!isDialog(this)) return;
    var text = value === null || value === undefined ? '' : String(value);
    if (asciiLower(text) === 'auto') this.removeAttribute('closedby');
    else this.setAttribute('closedby', text);
  });
  define(Element.prototype, 'show', function show() {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    showDialog(this, false);
  });
  define(Element.prototype, 'showModal', function showModal(options) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    var source = options !== null && typeof options === 'object' ? options.source : undefined;
    showDialog(this, true, source === undefined ? null : source);
  });
  define(Element.prototype, 'close', function close(result) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    closeDialog(this, result, arguments.length > 0 && result !== undefined);
  });
  define(Element.prototype, 'requestClose', function requestClose(result) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    requestDialogClose(this, result, arguments.length > 0 && result !== undefined, false);
  });

  getter(Element.prototype, 'popover', function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return undefined;
    var value = plainGet(this, 'popover');
    if (value === null) return null;
    var lowered = asciiLower(String(value));
    return lowered === '' || lowered === 'auto' ? 'auto' : 'manual';
  });
  setter(Element.prototype, 'popover', function (value) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    if (value === null || value === undefined) {
      this.removeAttribute('popover');
      return;
    }
    var lowered = asciiLower(String(value));
    if (lowered === 'auto') this.setAttribute('popover', 'auto');
    else if (lowered === 'manual') this.setAttribute('popover', 'manual');
    else this.setAttribute('popover', String(value));
  });
  define(Element.prototype, 'showPopover', function showPopover() {
    showPopoverFor(this);
  });
  define(Element.prototype, 'hidePopover', function hidePopover() {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    hidePopoverFor(this);
  });
  define(Element.prototype, 'togglePopover', function togglePopover(force) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    if (force === true) showPopoverFor(this);
    else if (force === false) hidePopoverFor(this);
    else if (POPOVER_OPEN.has(this)) hidePopoverFor(this);
    else showPopoverFor(this);
  });

  globalThis.__zipDialogSubmit = function (dialog, submitter) {
    if (!isDialog(dialog)) return;
    var value = '';
    var hasValue = submitter === null || submitter === undefined;
    if (submitter !== null && submitter !== undefined && submitter.nodeType === 1) {
      if (submitter.localName === 'input' && inputType(submitter) === 'image') {
        hasValue = true;
        value = '0,0';
      } else if (typeof submitter.hasAttribute === 'function' &&
          submitter.hasAttribute('value')) {
        hasValue = true;
        value = submitter.value === undefined
          ? plainGet(submitter, 'value') : String(submitter.value);
      }
    }
    closeDialog(dialog, value, hasValue);
  };

  globalThis.__zipDialogDocumentReady = function (document_) {
    ensureDialogDocumentFor(document_);
  };

  // A radio button that joins a group, or changes form owner while checked,
  // clears the checkedness of the other radios in its new group.
  globalThis.__zipFormControlAttributeChanged = function (node, name) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
    var attribute = String(name).toLowerCase();
    if (node.localName === 'dialog') {
      dialogAttributeChanged(node, attribute);
      if (attribute !== 'popover') return;
    }
    if (attribute === 'popover' && POPOVER_OPEN.has(node)) {
      hidePopoverFor(node);
    }
    if (node.localName === 'details' && attribute === 'open') {
      detailsOpenAttributeChanged(node);
    }
    if (node.localName === 'details' && attribute === 'name') {
      detailsNameChanged(node);
    }
    if (attribute === 'form') {
      PARSER_FORMS.delete(node);
      if (typeof globalThis.__zipPastNamesForget === 'function') {
        globalThis.__zipPastNamesForget(node);
      }
    }
    if (node.localName === 'input') {
      if (attribute === 'form' || attribute === 'name' || attribute === 'type') {
        if (inputType(node) === 'radio' && checkedOf(node)) uncheckRadioGroup(node);
      } else if (attribute === 'checked') {
        if (inputType(node) === 'radio' && CHECKED.get(node) === undefined &&
            plainHas(node, 'checked')) {
          uncheckRadioGroup(node);
        }
      } else if (attribute === 'alpha' || attribute === 'colorspace') {
        if (inputType(node) === 'color' && VALUES.has(node)) {
          VALUES.set(node, sanitizeInputValue(node, VALUES.get(node)));
        }
      }
      return;
    }
    if (node.localName === 'form' && attribute === 'id') {
      var doc = node.ownerDocument;
      if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') {
        return;
      }
      var all = doc.querySelectorAll('input');
      for (var index = 0; index < all.length; index += 1) {
        var input = all[index];
        if (inputType(input) !== 'radio') continue;
        var formId = plainGet(input, 'form');
        if (formId === null || formId === '') continue;
        if (checkedOf(input)) uncheckRadioGroup(input);
      }
    }
  };
})();
