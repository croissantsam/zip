  // A parsed element keeps `Element.prototype`, so `click()` goes there as
  // `focus` and `blur` do.
  interface FormNode extends Element {
    __zipCSSOMStyleAttr?: string;
  }
  var CLICKING = new WeakSet();
  function click() {
    if (this === null || typeof this !== 'object') return;
    // A disabled form control does not dispatch (HTML standard). A disabled
    // fieldset itself still dispatches click events.
    if (this.disabled === true && this.localName !== 'fieldset') return;
    // A click() call during the click event of this element is ignored.
    if (CLICKING.has(this)) return;
    var event = new globalThis.MouseEvent('click', {
      bubbles: true, cancelable: true, composed: true
    });
    CLICKING.add(this);
    globalThis.__zipClickInProgress = this;
    try {
      this.dispatchEvent(event);
    } finally {
      globalThis.__zipClickInProgress = null;
      CLICKING.delete(this);
    }
  }

  define(Element.prototype, 'click', click);

  // Copies the state of form controls to their clones: value and its dirty
  // marker, selection, custom error, selected files and checkedness.
  globalThis.__zipCopyCloneState = function (source: FormNode | null, copy: FormNode | null) {
    if (source === null || typeof source !== 'object' ||
        copy === null || typeof copy !== 'object') return;
    if (source.nodeType === 1 && copy.nodeType === 1) {
      if (typeof source.__zipCSSOMStyleAttr === 'string') {
        copy.__zipCSSOMStyleAttr = source.__zipCSSOMStyleAttr;
      }
      if (VALUES.has(source)) VALUES.set(copy, VALUES.get(source));
      if (SELECTIONS.has(source)) SELECTIONS.set(copy, SELECTIONS.get(source));
      if (CUSTOM_ERRORS.has(source)) CUSTOM_ERRORS.set(copy, CUSTOM_ERRORS.get(source));
      if (FILES.has(source)) FILES.set(copy, FILES.get(source));
      if (CHECKED.has(source)) CHECKED.set(copy, CHECKED.get(source));
      if (INDETERMINATE_DIRTY.has(source)) {
        INDETERMINATE_DIRTY.add(copy);
        INDETERMINATE.set(copy, INDETERMINATE.get(source));
      }
    }
    var from = source.firstChild;
    var to = copy.firstChild;
    while (from !== null && from !== undefined && to !== null && to !== undefined) {
      globalThis.__zipCopyCloneState(from, to);
      from = from.nextSibling;
      to = to.nextSibling;
    }
  };

  // A subtree move can change the form owner of the radios inside it. The
  // checked ones clear the other checked radios of their new group.
  function resetParserFormOwner(node) {
    if (node === null || typeof node !== 'object') return;
    var name = rawProperty(node, 'localName');
    if (name === 'button' || name === 'fieldset' || name === 'img' || name === 'input' ||
        name === 'object' || name === 'output' || name === 'select' || name === 'textarea') {
      PARSER_FORMS.delete(node);
    }
    if (name === 'form') {
      PARSER_FORMS.forEach(function (owner, control) {
        if (owner === node) PARSER_FORMS.delete(control);
      });
    }
  }
  globalThis.__zipFormOwnerReset = function (node: FormNode | null | undefined) {
    resetParserFormOwner(node);
    if (typeof detailsInserted === 'function') detailsInserted(node);
    if (node === null || typeof node !== 'object') return;
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    for (var at = inputs.length - 1; at >= 0; at -= 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      if (formOwner(input) !== null) uncheckRadioGroup(input);
    }
  };
  globalThis.__zipFormTreeChanged = function (node: FormNode | null | undefined) {
    if (node === null || typeof node !== 'object') return;
    if (node.nodeType === 1 && node.isConnected !== true) {
      if (node.ownerDocument !== null && node.ownerDocument !== undefined) {
        activeOf(node.ownerDocument);
      }
      if (node.localName === 'dialog' && DIALOG_MODAL.has(node)) {
        DIALOG_MODAL.delete(node);
        dialogTopLayerRemove(node);
      }
      if (POPOVER_OPEN.has(node)) hidePopoverFor(node);
      if (typeof node.querySelectorAll === 'function') {
        var openInside = node.querySelectorAll('[popover]');
        for (var oi = 0; oi < openInside.length; oi++) {
          if (POPOVER_OPEN.has(openInside[oi])) hidePopoverFor(openInside[oi]);
        }
      }
    }
    resetParserFormOwner(node);
    if (typeof globalThis.__zipPastNamesForget === 'function') {
      globalThis.__zipPastNamesForget(node);
    }
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    var root = node.getRootNode === undefined ? node.ownerDocument : node.getRootNode();
    var pending = [];
    for (var at = 0; at < inputs.length; at += 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      var formId = plainGet(input, 'form');
      if (formId !== null && formId !== '' && elementById(root, formId) === null) {
        uncheckRadioGroup(input);
      } else {
        pending.push(input);
      }
    }
    for (var back = pending.length - 1; back >= 0; back -= 1) {
      if (checkedOf(pending[back])) uncheckRadioGroup(pending[back]);
    }
  };

