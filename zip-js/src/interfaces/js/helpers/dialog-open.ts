// dialog-open module of the DOM interface helpers.
import { asciiLower } from './tables-data';
import { trustedEvent } from './form-state';
import { DIALOG_MODAL } from './validity-state';
import type { El } from './focus-inert';
import { dialogOpen, isInertNode } from './focus-inert';
import { activeOf } from './focus-helpers';
import { toggleDetails } from './links-activation';
import { commandForElementOf, commandKeywordOf } from './forms-submit';
import { menuItemSubmenu } from './menu-items';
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
  hidePopoverFor,
  queueDialogTask,
  queueDialogToggle,
  showPopoverFor,
} from './popovers-dialog';
import { closeDialog, dialogFocus, ensureDialogDocument, requestDialogClose } from './dialog-close';
import { windowState } from '../../../shared/window-state';

export function performCommand(button: El) {
  var menuItem = button.localName === 'menuitem';
  if (button.localName !== 'button' && !menuItem) return;
  // A button outside a document does not invoke its command (HTML standard).
  if (button.isConnected !== true) return;
  var name = commandKeywordOf(button);
  var target = commandForElementOf(button) as unknown as El | null;
  if (menuItem && (name === '' || target === null || target === undefined)) {
    // A menuitem names its target with command/commandfor when it has them;
    // another menuitem in a submenu opens that submenu's menulist.
    if (
      typeof button.getAttribute === 'function' &&
      (button.getAttribute('command') !== null || button.getAttribute('commandfor') !== null)
    ) {
      return;
    }
    var submenu = menuItemSubmenu(button);
    if (submenu === null) return;
    target = submenu;
    name = 'toggle-popover';
  }
  if (name === '') return;
  if (target === null || target === undefined) return;
  var custom = name.indexOf('--') === 0;
  var html = target.namespaceURI === 'http://www.w3.org/1999/xhtml' || target.namespaceURI === '';
  if (!custom) {
    if (!html) return;
    if (
      (name === 'show-modal' || name === 'request-close' || name === 'toggle-open') &&
      target.localName !== 'dialog'
    ) {
      return;
    }
    if ((name === 'open' || name === 'toggle') && target.localName !== 'details') return;
    if (name === 'close' && target.localName !== 'dialog' && target.localName !== 'details') {
      return;
    }
  }
  var CommandCtor = (globalThis as unknown as { CommandEvent?: unknown }).CommandEvent as
    | (new (type: string, init: Record<string, unknown>) => Event)
    | undefined;
  if (typeof CommandCtor === 'function') {
    var commandEvent = new CommandCtor('command', {
      bubbles: false,
      cancelable: true,
      composed: true,
      command: name,
      source: button,
    });
    var trust = windowState(globalThis)['trustEvent'];
    if (typeof trust === 'function') (trust as (event: unknown) => unknown)(commandEvent);
    if (target.dispatchEvent(commandEvent) === false) return;
  }
  // A closing command passes the button's `value` as the result. A button
  // with no `value` attribute leaves the dialog's returnValue unchanged.
  var hasResult = typeof button.hasAttribute === 'function' && button.hasAttribute('value');
  var result =
    hasResult && typeof button.getAttribute === 'function'
      ? String(button.getAttribute('value'))
      : '';
  if (target.localName === 'dialog') {
    if (name === 'show-modal') {
      if (target.isConnected === true) showDialog(target, true, button);
    } else if (name === 'close') {
      if (dialogOpen(target)) closeDialog(target, result, hasResult, button);
    } else if (name === 'request-close') {
      if (dialogOpen(target)) requestDialogClose(target, result, hasResult, false, button);
    } else if (name === 'toggle-open') {
      if (dialogOpen(target)) closeDialog(target, result, hasResult, button);
      else if (target.isConnected === true) showDialog(target, true, button);
    }
  }
  if (target.localName === 'input' && (name === 'step-up' || name === 'step-down')) {
    var stepper = target as unknown as {
      stepUp?: (n: number) => void;
      stepDown?: (n: number) => void;
    };
    try {
      if (name === 'step-up' && typeof stepper.stepUp === 'function') stepper.stepUp(1);
      else if (name === 'step-down' && typeof stepper.stepDown === 'function') stepper.stepDown(1);
    } catch (error) {
      // An input that does not support stepping ignores the command.
    }
  }
  try {
    if (name === 'show-popover') showPopoverFor(target, button);
    else if (name === 'hide-popover') hidePopoverFor(target, button);
    else if (name === 'toggle-popover') {
      if (POPOVER_OPEN.has(target)) hidePopoverFor(target, button);
      else showPopoverFor(target, button);
    }
  } catch (error) {
    // A command on an element that cannot run it changes nothing.
  }
  if (target.localName === 'details') {
    if (name === 'toggle') {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      toggleDetails(target);
    } else if (name === 'open' && !target.hasAttribute('open')) {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      target.setAttribute('open', '');
    } else if (name === 'close' && target.hasAttribute('open')) {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      target.removeAttribute('open');
    }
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
