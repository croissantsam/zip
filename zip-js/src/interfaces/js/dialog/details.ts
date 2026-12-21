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
  var DETAILS_TOGGLE_PENDING = new WeakMap<El, { oldState: string; newState: string; source: unknown }>();
  var DETAILS_OPEN_STATE = new WeakMap<El, string>();
  var DETAILS_TOGGLE_SOURCE = new WeakMap<El, unknown>();

  function queueDetailsToggle(details: El, oldState: string, newState: string, source: unknown) {
    var pending = DETAILS_TOGGLE_PENDING.get(((details as unknown as WeakKey as unknown as El)));
    if (pending !== undefined) {
      pending.newState = newState;
      if (source !== undefined && source !== null) pending.source = source;
      return;
    }
    pending = { oldState: oldState, newState: newState,
      source: source === undefined ? null : source };
    DETAILS_TOGGLE_PENDING.set(((details as unknown as WeakKey as unknown as El)), pending);
    queueDialogTask(function () {
      DETAILS_TOGGLE_PENDING.delete(((details as unknown as WeakKey as unknown as El)));
      details.dispatchEvent(dialogToggleEvent('toggle', pending!.oldState,
        pending!.newState, false, pending!.source));
    });
  }

  function detailsName(details: El) {
    var raw = plainGet((details as unknown as Element), 'name');
    if (raw === null || raw === undefined) return null;
    var text = String(raw);
    return text === '' ? null : text;
  }
  function detailsScope(details: El) {
    try {
      if (typeof details.getRootNode === 'function') return details.getRootNode();
    } catch (error) {}
    return details.ownerDocument || null;
  }
  function detailsInScope(details: El) {
    var scope = detailsScope(details) as unknown as El;
    var list: El[] = [];
    if (scope === null || scope === undefined) return list;
    if (scope.nodeType === 1 && scope.localName === 'details') list.push((scope as unknown as El));
    if (typeof scope.querySelectorAll === 'function') {
      var found = scope.querySelectorAll('details');
      for (var index = 0; index < found.length; index++) {
        if (list.indexOf((found[index] as unknown as El)) === -1) list.push((found[index] as unknown as El));
      }
    }
    return list;
  }
  function closeOtherDetailsInGroup(details: El) {
    var name = detailsName(details);
    if (name === null) return;
    var scope = detailsScope(details);
    var all = detailsInScope(details);
    for (var index = 0; index < all.length; index++) {
      var other = all[index];
      if (other === details) continue;
      if (detailsScope((other as unknown as El)) !== scope) continue;
      if (detailsName((other as unknown as El)) !== name) continue;
      if (!plainHas((other as unknown as Element), 'open')) continue;
      other!.removeAttribute('open');
    }
  }
  function detailsNameChanged(details: El) {
    if (!plainHas((details as unknown as Element), 'open')) return;
    var name = detailsName(details);
    if (name === null) return;
    var scope = detailsScope(details);
    var all = detailsInScope(details);
    for (var index = 0; index < all.length; index++) {
      var other = all[index];
      if (other === details) continue;
      if (detailsScope((other as unknown as El)) !== scope) continue;
      if (detailsName((other as unknown as El)) !== name) continue;
      if (!plainHas((other as unknown as Element), 'open')) continue;
      details.removeAttribute('open');
      return;
    }
  }
  function detailsOpenAttributeChanged(details: El) {
    var isOpen = plainHas((details as unknown as Element), 'open');
    var newState = isOpen ? 'open' : 'closed';
    var oldState = DETAILS_OPEN_STATE.has(((details as unknown as WeakKey as unknown as El)))
      ? DETAILS_OPEN_STATE.get(((details as unknown as WeakKey as unknown as El))) : (isOpen ? 'closed' : 'open');
    DETAILS_OPEN_STATE.set(((details as unknown as WeakKey as unknown as El)), newState);
    if (oldState === newState) return;
    var source = DETAILS_TOGGLE_SOURCE.get(((details as unknown as WeakKey as unknown as El)));
    DETAILS_TOGGLE_SOURCE.delete(((details as unknown as WeakKey as unknown as El)));
    queueDetailsToggle(details, (oldState as unknown as string), newState, source);
    if (newState === 'open') closeOtherDetailsInGroup(details);
  }
  function detailsInserted(node: El) {
    if (node === null || typeof node !== 'object') return;
    var inserted = [];
    if (node.nodeType === 1 && isHtmlTag(node, 'details')) inserted.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('details');
      for (var index = 0; index < found.length; index++) {
        if (isHtmlTag((found[index]! as unknown as El), 'details') && inserted.indexOf(found[index]) === -1) {
          inserted.push(found[index]);
        }
      }
    }
    for (var at = 0; at < inserted.length; at++) {
      var details = inserted[at];
      if (!plainHas(details!, 'open')) continue;
      var name = detailsName((details as unknown as El));
      if (name === null) continue;
      var scope = detailsScope((details as unknown as El));
      var all = detailsInScope((details as unknown as El));
      if (all.indexOf((details as unknown as El)) === -1) all = inserted as unknown as El[];
      var conflict = false;
      for (var otherAt = 0; otherAt < all.length; otherAt++) {
        var other = all[otherAt];
        if (other === details || !plainHas((other as unknown as Element), 'open')) continue;
        if (detailsScope((other as unknown as El)) !== scope) continue;
        if (detailsName((other as unknown as El)) !== name) continue;
        var otherInserted = inserted.indexOf(other);
        if (otherInserted === -1 || all.indexOf((other as unknown as El)) < all.indexOf((details as unknown as El))) {
          conflict = true;
          break;
        }
      }
      if (conflict) details!.removeAttribute('open');
    }
  }
  globalThis.__zipDetailsInserted = (detailsInserted as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipDetailsParse = (function (document_: { querySelectorAll?: (selector: string) => ArrayLike<Element> } | null | undefined) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return;
    }
    var all = document_.querySelectorAll('details');
    for (var index = 0; index < all.length; index++) {
      var details = all[index];
      if (!isHtmlTag((details! as unknown as El), 'details')) continue;
      if (!plainHas(details!, 'open')) continue;
      if (DETAILS_OPEN_STATE.has((details! as unknown as El))) continue;
      DETAILS_OPEN_STATE.set((details! as unknown as El), 'open');
      queueDetailsToggle((details as unknown as El), 'closed', 'open', null);
    }
    var seen: Array<{ scope: unknown; name: string }> = [];
    for (var at = 0; at < all.length; at++) {
      var element = all[at];
      if (!isHtmlTag((element! as unknown as El), 'details') || !plainHas(element!, 'open')) continue;
      var name = detailsName((element as unknown as El));
      if (name === null) continue;
      var scope = detailsScope((element as unknown as El));
      var duplicate = false;
      for (var s = 0; s < seen.length; s++) {
        if (seen[s]!.scope === scope && seen[s]!.name === name) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) element!.removeAttribute('open');
      else seen.push({ scope: scope, name: name });
    }
  } as unknown as (...args: unknown[]) => unknown);
