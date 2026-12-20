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
  globalThis.__zipDetailsParse = function (document_: { querySelectorAll?: (selector: string) => ArrayLike<Element> } | null | undefined) {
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
