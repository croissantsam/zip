// dialog-open module of the DOM interface helpers.
import { asciiLower } from './tables-data';
import { trustedEvent } from './form-state';
import { DIALOG_MODAL } from './validity-state';
import type { El } from './focus-inert';
import { dialogOpen, isInertNode } from './focus-inert';
import { activeOf } from './focus-helpers';
import { toggleDetails } from './links-activation';
import { commandTarget } from './forms-submit';
import {
  DETAILS_TOGGLE_SOURCE,
  DIALOG_CHANGING,
  DIALOG_CLOSING_MODELESS,
  DIALOG_PREVIOUS_FOCUS,
  DIALOG_SHOWN,
} from './validity-details';
import {
  POPOVER_OPEN,
  TOP_ORDER,
  TOP_ORDER_OF,
  updateTopOrder,
  dialogTopLayerAdd,
  dialogTopLayerRemove,
  fireDialogBeforeToggle,
  queueDialogTask,
  queueDialogToggle,
} from './popovers-dialog';
import { closeDialog, dialogFocus, ensureDialogDocument, requestDialogClose } from './dialog-close';
import { windowState } from '../../../shared/window-state';

export function performCommand(button: El) {
  var name = button.getAttribute('command');
  if (name === null || name === undefined) return;
  name = asciiLower(String(name).trim());
  var target = commandTarget(button) as unknown as El | null;
  if (target === null || target === undefined) return;
  if (target.localName === 'dialog') {
    if (name === 'show-modal') {
      if (target.isConnected === true) showDialog(target, true, button);
    } else if (name === 'close') {
      if (dialogOpen(target)) closeDialog(target, undefined, false, button);
    } else if (name === 'request-close') {
      if (dialogOpen(target)) requestDialogClose(target, undefined, false, false, button);
    } else if (name === 'toggle-open') {
      if (dialogOpen(target)) closeDialog(target, undefined, false, button);
      else if (target.isConnected === true) showDialog(target, true, button);
    }
  }
  if (name === 'show-popover' && typeof target['showPopover'] === 'function') {
    target['showPopover']();
  } else if (name === 'hide-popover' && typeof target['hidePopover'] === 'function') {
    target['hidePopover']();
  } else if (name === 'toggle-popover' && typeof target['togglePopover'] === 'function') {
    target['togglePopover']();
  }
  if (name === 'toggle' && target.localName === 'details') {
    DETAILS_TOGGLE_SOURCE.set(target, button);
    toggleDetails(target);
  }
}

export function showDialog(dialog: El, modal: boolean, source?: unknown) {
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
  if (
    modal &&
    (document_ === null ||
      document_ === undefined ||
      document_.defaultView === null ||
      document_.defaultView === undefined)
  ) {
    throw new DOMException('The document is not active', 'InvalidStateError');
  }
  ensureDialogDocument(dialog);
  var previous = document_ !== null && document_ !== undefined ? activeOf(document_) : null;
  if (!fireDialogBeforeToggle(dialog, 'closed', 'open', true, source)) return;
  if (dialogOpen(dialog)) {
    if (modal) DIALOG_MODAL.add(dialog);
    return;
  }
  if (modal && POPOVER_OPEN.has(dialog)) return;
  if (modal && dialog.isConnected !== true) return;
  var nextOrder = TOP_ORDER + 1;
  updateTopOrder(nextOrder);
  TOP_ORDER_OF.set(dialog, nextOrder);
  if (modal) DIALOG_MODAL.add(dialog);
  else DIALOG_MODAL.delete(dialog);
  DIALOG_SHOWN.add(dialog);
  windowState(globalThis)['dialogShownAny'] = true;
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
      var setFocus = windowState(globalThis)['setFocus'];
      if (typeof setFocus === 'function') {
        (setFocus as (...args: unknown[]) => unknown)(document_.body, true);
      }
    }
  } else {
    dialogFocus(dialog, modal);
  }
  queueDialogToggle(dialog, 'closed', 'open', source);
}

export function dialogAttributeChanged(dialog: El, attribute: string) {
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
      dialog.dispatchEvent(
        trustedEvent('close', { bubbles: false, cancelable: false }) as unknown as Event,
      );
    });
  }
}
