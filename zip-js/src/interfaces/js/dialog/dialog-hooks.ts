  globalThis.__zipDialogSubmit = (function (dialog: El | null | undefined, submitter: (Element & { value?: unknown }) | null | undefined) {
    if (!isDialog(dialog!)) return;
    var value = '';
    var hasValue = submitter === null || submitter === undefined;
    if (submitter !== null && submitter !== undefined && submitter.nodeType === 1) {
      if (submitter.localName === 'input' && inputType((submitter as unknown as El)) === 'image') {
        hasValue = true;
        value = '0,0';
      } else if (typeof submitter.hasAttribute === 'function' &&
          submitter.hasAttribute('value')) {
        hasValue = true;
        value = submitter.value === undefined
          ? (plainGet(submitter, 'value') as string) : (submitter.value as string);
      }
    }
    closeDialog(dialog!, value, hasValue);
  } as unknown as (...args: unknown[]) => unknown);

  globalThis.__zipDialogDocumentReady = function (document_: unknown) {
    ensureDialogDocumentFor((document_ as unknown as Doc));
  };

  // A radio button that joins a group, or changes form owner while checked,
  // clears the checkedness of the other radios in its new group.
  globalThis.__zipFormControlAttributeChanged = (function (node: El | null | undefined, name: unknown) {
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
        if (inputType((input! as unknown as El)) !== 'radio') continue;
        var formId = plainGet(input!, 'form');
        if (formId === null || formId === '') continue;
        if (checkedOf((input! as unknown as El))) uncheckRadioGroup((input! as unknown as El));
      }
    }
  } as unknown as (...args: unknown[]) => unknown);
})();
