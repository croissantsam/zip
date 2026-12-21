(function () {
  'use strict';
  interface TreeNodeLike {
    nodeType?: number;
    parentNode?: TreeNodeLike | null;
  }
  interface El extends Element {
    [key: string]: unknown;
    parentNode: El | null;
    host?: El | null;
    assignedNodes?: (options?: { flatten?: boolean }) => El[];
    disabled?: boolean;
    willValidate?: boolean;
    validity?: { valid: boolean };
    contentDocument?: Document | null;
    __zipContentLanguage?: string;
    focus?: () => void;
    multiple?: boolean;
    getElementById?: (id: string) => El | null;
    data?: string;
    form?: El | null;
    click?: () => void;
  }
  interface Doc extends Document { __zipContentLanguage?: string; }
  interface Win extends Window {
    [key: string]: unknown;
  }
  // HTML attributes of the reflection list are the null-namespace ones;
  // a namespaced attribute of the same name is not the HTML attribute.
  function plainGet(element: Element, name: string): string | null {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name) as string | null;
    }
    return element.getAttribute(name);
  }
  function plainHas(element: Element, name: string) {
    return plainGet(element, name) !== null;
  }
  function isInertNode(node: Element) {
    var current: El | null = node as El;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      if (plainHas(current, 'inert')) return true;
      current = current.parentNode;
    }
    return false;
  }
  function modalTopDialog(document_: Document) {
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
  function isInertForFocus(element: Element) {
    if (isInertNode(element)) return true;
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return false;
    var top = modalTopDialog(document_);
    if (top === null) return false;
    if (element === top) return false;
    if (typeof top.contains === 'function' && top.contains(element)) return false;
    return true;
  }
  globalThis.__zipIsNodeInert = (function (node: TreeNodeLike) {
    var current: TreeNodeLike | null | undefined = node;
    while (current !== null && current !== undefined && current.nodeType !== 1) {
      current = current.parentNode;
    }
    if (current === null || current === undefined) return false;
    return isInertForFocus(current as unknown as Element);
  }) as unknown as (...args: unknown[]) => unknown;

