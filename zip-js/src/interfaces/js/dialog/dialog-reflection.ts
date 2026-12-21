  function dialogAttributeChanged(dialog: El, attribute: string) {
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
        dialog.dispatchEvent((trustedEvent('close', { bubbles: false, cancelable: false }) as unknown as Event));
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
