(function () {
  'use strict';
  interface TreeNodeLike {
    nodeType?: number;
    parentNode?: TreeNodeLike | null;
  }
  // HTML attributes of the reflection list are the null-namespace ones;
  // a namespaced attribute of the same name is not the HTML attribute.
  function plainGet(element, name) {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name);
    }
    return element.getAttribute(name);
  }
  function plainHas(element, name) {
    return plainGet(element, name) !== null;
  }
  function isInertNode(node) {
    var current = node;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      if (plainHas(current, 'inert')) return true;
      current = current.parentNode;
    }
    return false;
  }
  function modalTopDialog(document_) {
    var list = globalThis.__zipDialogTopLayer;
    if (!Array.isArray(list)) return null;
    for (var index = list.length - 1; index >= 0; index--) {
      var dialog = list[index];
      if (dialog !== null && dialog !== undefined && dialog.isConnected === true &&
          dialog.ownerDocument === document_ && dialogOpen(dialog) &&
          DIALOG_MODAL.has(dialog)) {
        return dialog;
      }
    }
    return null;
  }
  function isInertForFocus(element) {
    if (isInertNode(element)) return true;
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return false;
    var top = modalTopDialog(document_);
    if (top === null) return false;
    if (element === top) return false;
    if (typeof top.contains === 'function' && top.contains(element)) return false;
    return true;
  }
  globalThis.__zipIsNodeInert = function (node: TreeNodeLike) {
    var current = node;
    while (current !== null && current !== undefined && current.nodeType !== 1) {
      current = current.parentNode;
    }
    if (current === null || current === undefined) return false;
    return isInertForFocus(current);
  };

