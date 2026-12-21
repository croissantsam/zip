  interface ClickToken {
    target: El & { disabled?: boolean };
    kind?: string;
    before?: unknown;
    beforeIndeterminate?: unknown;
    previousChecked?: El | null;
  }
  function hasActivation(element: El) {
    return checkable(element) || submitButton(element) || resetButton(element) ||
      toggles(element) || forwardsToControl(element) || followsLink(element) ||
      isCommandButton(element);
  }

  function forwardsToControl(element: El) {
    return element.localName === 'label' && labeledControl(element) !== null;
  }

  // The target itself, and its ancestors only when the event bubbles.
  function activationTarget(path: El[], bubbles: boolean) {
    for (var index = 0; index < path.length; index += 1) {
      if (index > 0 && bubbles !== true) break;
      var node = path[index];
      if (node === null || typeof node !== 'object') continue;
      if (typeof node.localName !== 'string') continue;
      if ((DISABLEABLE as Record<string, boolean>)[node.localName] === true && isDisabledControl(node)) return null;
      if (hasActivation(node)) return node;
    }
    return null;
  }

  function fire(target: El, type: string, bubbles: boolean, cancelable: boolean) {
    target.dispatchEvent(trustedEvent(type, {
      bubbles: bubbles, cancelable: cancelable
    }));
  }

  globalThis.__zipClickSetup = (function (path: El[], bubbles: boolean, event: Event) {
    if (typeof globalThis.MouseEvent !== 'function') return null;
    if (!(event instanceof globalThis.MouseEvent)) return null;
    var target = activationTarget(path, bubbles);
    if (target === null) return null;
    if (!checkable(target)) {
      var kind = 'none';
      if (followsLink(target)) kind = 'follow';
      else if (isCommandButton(target)) kind = 'command';
      else if (submitButton(target)) kind = 'submit';
      else if (resetButton(target)) kind = 'reset';
      else if (toggles(target)) kind = 'toggle';
      else if (forwardsToControl(target)) {
        // A click on interactive content inside the label does nothing.
        kind = interactiveContent((path[0] as unknown as El)) && path[0] !== target ? 'none' : 'label';
      }
      return { target: target, kind: kind, before: false };
    }
    if (event.defaultPrevented) return { target: target, kind: 'none', before: false };
    var before = checkedOf(target);
    var kind = inputType(target);
    var beforeIndeterminate = kind === 'checkbox' ? indeterminateOf(target) : false;
    var previousChecked = null;
    if (kind === 'radio') {
      var group = radioGroup(target);
      for (var index = 0; index < group.length; index += 1) {
        if (checkedOf((group[index] as unknown as El)) && previousChecked === null) previousChecked = group[index];
        CHECKED.set((group[index] as unknown as El), false);
      }
    }
    setChecked(target, kind === 'checkbox' ? before !== true : true, true);
    if (kind === 'checkbox') {
      INDETERMINATE_DIRTY.add(target);
      INDETERMINATE.set(target, false);
    }
    return {
      target: target, kind: 'checkable', before: before,
      beforeIndeterminate: beforeIndeterminate, previousChecked: previousChecked
    };
  } as unknown as (...args: unknown[]) => unknown);

  globalThis.__zipClickFinish = (function (token: ClickToken | null | undefined, event: Event, canceled: unknown) {
    if (token === null || token === undefined) return;
    var target = token.target;
    if (token.kind === 'checkable') {
      if (canceled) {
        setChecked(target, token.before, true);
        if (inputType(target) === 'checkbox') {
          INDETERMINATE_DIRTY.add(target);
          INDETERMINATE.set(target, token.beforeIndeterminate === true);
        } else if (token.previousChecked !== null && token.previousChecked !== undefined &&
                   token.previousChecked !== target) {
          setChecked(token.previousChecked, true, true);
        }
        return;
      }
      if (inputType(target) === 'checkbox' && token.before === true) {
        setChecked(target, false);
      } else {
        setChecked(target, true);
      }
      // The input and change events follow only a rendered control (HTML standard).
      if (token.before !== true && rendered(target)) {
        fire(target, 'input', true, false);
        fire(target, 'change', true, false);
      }
      return;
    }
    if (token.kind === 'follow') {
      if (!canceled) followLink(target);
      return;
    }
    if (token.kind === 'reset') {
      if (canceled || target.disabled === true) return;
      var owner = formOwner(target);
      if (owner === null || owner.isConnected !== true) return;
      var event = trustedEvent('reset', {bubbles: true, cancelable: true});
      if (owner.dispatchEvent(event)) resetControls(owner);
      return;
    }
    if (token.kind === 'toggle') {
      if (!canceled) toggleDetails(target);
      return;
    }
    if (token.kind === 'command') {
      if (canceled || target.disabled === true) return;
      performCommand(target);
      return;
    }
    if (token.kind === 'label') {
      if (canceled) return;
      var control = labeledControl(target);
      if (control !== null && control !== undefined && typeof (control as unknown as El).click === 'function') {
        (control as unknown as El).click!();
      }
      return;
    }
    if (token.kind !== 'submit' || canceled) return;
    if (target.disabled === true) return;
    submitFormFrom(formOwner(target), target, true);
  } as unknown as (...args: unknown[]) => unknown);

  // `hidden` reflects the `hidden` attribute: `until-found` in any ASCII case
  // is that string, another value is true, and an absent attribute is false.
  getter(Element.prototype, 'hidden', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var value = plainGet(this, 'hidden');
    if (value === null) return false;
    if (asciiLower((value! as unknown as string)) === 'until-found') return 'until-found';
    return true;
  });
  setter(Element.prototype, 'hidden', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (typeof value === 'string') {
      if (asciiLower(value) === 'until-found') {
        this.setAttribute('hidden', 'until-found');
        return;
      }
      if (value === '') {
        this.removeAttribute('hidden');
        return;
      }
      this.setAttribute('hidden', '');
      return;
    }
    if (value) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  });

  getter(HTMLElement.prototype, 'disabled', function () {
    return plainHas(this, 'disabled');
  });
  setter(HTMLElement.prototype, 'disabled', function (value) {
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });

  // A parsed element keeps `Element.prototype` and not the prototype of its
  // interface, so these properties live there and check the tag, as `form`
  // does. An element a creator made inherits them through its interface, so
  // one install serves both kinds.
  getter(Element.prototype, 'checked', function () {
    if (this.localName !== 'input') return undefined;
    return checkedOf(this);
  });
  setter(Element.prototype, 'checked', function (value) {
    if (this.localName !== 'input') return;
    setChecked(this, value);
  });
  // `Option` builds an option element, as the HTML standard says, so a test
  // can fill a select before the validation API runs.
  function Option(text: string, value: unknown, defaultSelected: boolean, selected: boolean) {
    var document = globalThis.document;
    if (document === null || document === undefined) {
      throw new TypeError('Option needs a document');
    }
    var option = document.createElement('option');
    if (arguments.length > 0) {
      option.textContent = text === null || text === undefined ? '' : String(text);
    }
    if (arguments.length > 1) option.setAttribute('value', String(value));
    if (arguments.length > 2 && defaultSelected) option.setAttribute('selected', '');
    if (arguments.length > 3 && selected) option.setAttribute('selected', '');
    return option;
  }
  if (globalThis.HTMLOptionElement !== undefined) {
    Option.prototype = globalThis.HTMLOptionElement.prototype;
  }
  Object.defineProperty(Option, 'length', { value: 0, configurable: true });
  (globalThis as unknown as { Option: unknown }).Option = Option;

  var selectPrototype = PROTOTYPES.select;
  define(selectPrototype, 'add', function add(element: El, before: El | null) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      throw new TypeError('Illegal invocation');
    }
    if (element === null || typeof element !== 'object') {
      throw new TypeError('The element is not a node');
    }
    addOptionToSelect(this, element, before);
  });
  define(selectPrototype, 'namedItem', function namedItem(name: string) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return null;
    }
    return optionsCollection(this).namedItem(name);
  });
  define(selectPrototype, 'item', function item(index: number) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return null;
    }
    return optionsCollection(this).item(index);
  });
  var previousRemove = Element.prototype.remove;
  define(Element.prototype, 'remove', function remove(index: number) {
    if (this !== null && typeof this === 'object' && this.localName === 'select' &&
        arguments.length > 0) {
      optionsCollection(this).remove(index);
      return;
    }
    if (typeof previousRemove === 'function') {
      previousRemove.apply(this, (arguments as unknown as []));
      return;
    }
    var parent = this.parentNode;
    if (parent !== null && parent !== undefined &&
        typeof parent.removeChild === 'function') {
      parent.removeChild(this);
    }
  });

  getter(Element.prototype, 'type', function () {
    if (this.localName === 'input') return inputType(this);
    if (this.localName === 'button') return buttonTypeOf(this);
    if (this.localName === 'textarea') return 'textarea';
    if (this.localName === 'output') return 'output';
    if (this.localName === 'fieldset') return 'fieldset';
    if (this.localName === 'select') {
      return plainHas(this, 'multiple') ? 'select-multiple' : 'select-one';
    }
    return undefined;
  });
  setter(Element.prototype, 'type', function (value) {
    if (this.localName !== 'input' && this.localName !== 'button') return;
    if (this.localName === 'button') {
      this.setAttribute('type', String(value));
      return;
    }
    var before = inputType(this);
    var wasSelectable = (NON_SELECTABLE as Record<string, boolean>)[before] !== true;
    this.setAttribute('type', String(value));
    var after = inputType(this);
    if (before === after) return;
    if (after === 'file') {
      VALUES.delete(this);
      FILES.delete(this);
      SELECTIONS.delete(this);
    } else {
      if (before === 'file') {
        VALUES.delete(this);
        FILES.delete(this);
      } else if (VALUES.has(this)) {
        var nextValue = sanitizeInputValue(this, VALUES.get(this));
        if ((after === 'checkbox' || after === 'radio') && nextValue === '' &&
            plainGet(this, 'value') === null) {
          nextValue = 'on';
        }
        VALUES.set(this, nextValue);
      }
      if (selectionApplies(this)) {
        if (!wasSelectable) {
          SELECTIONS.set(this, { start: 0, end: 0, direction: 'none' });
        }
      } else {
        SELECTIONS.delete(this);
      }
    }
  });
  getter(Element.prototype, 'alpha', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') {
      return undefined;
    }
    return plainHas(this, 'alpha');
  });
  setter(Element.prototype, 'alpha', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
    if (value) this.setAttribute('alpha', '');
    else this.removeAttribute('alpha');
  });
  getter(Element.prototype, 'colorSpace', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') {
      return undefined;
    }
    return colorSpaceOf(this);
  });
  setter(Element.prototype, 'colorSpace', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
    this.setAttribute('colorspace', String(value));
  });
  // `disabled` belongs to several form controls. A parsed element keeps
  // `Element.prototype`, so the accessor also lives there, guarded by the tag.
  var DISABLEABLE = {
    button: true, fieldset: true, input: true, optgroup: true, option: true,
    select: true, textarea: true
  };
  function isCustomFormAssociated(element: El) {
    return typeof globalThis.__zipCustomElementFormAssociated === 'function' &&
      globalThis.__zipCustomElementFormAssociated(element) === true;
  }
  getter(Element.prototype, 'disabled', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if ((DISABLEABLE as Record<string, boolean>)[this.localName] !== true && !isCustomFormAssociated(this)) return undefined;
    return plainHas(this, 'disabled');
  });
  setter(Element.prototype, 'disabled', function (value) {
    if (this === null || typeof this !== 'object') return;
    if ((DISABLEABLE as Record<string, boolean>)[this.localName] !== true && !isCustomFormAssociated(this)) return;
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });
  // `draggable` reads its keyword, then falls back to the element default:
  // an `img` and a link with `href` are draggable, other elements are not.
  getter(Element.prototype, 'draggable', function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      return undefined;
    }
    var value = plainGet(this, 'draggable');
    if (value !== null) {
      var lowered = asciiLower((value! as unknown as string));
      if (lowered === 'true') return true;
      if (lowered === 'false') return false;
    }
    if (this.localName === 'img') return true;
    if (this.localName === 'a' && plainHas(this, 'href')) return true;
    return false;
  });
  setter(Element.prototype, 'draggable', function (value) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    this.setAttribute('draggable', value ? 'true' : 'false');
  });
  getter(Element.prototype, 'open', function () {
    if (this.localName !== 'details') return undefined;
    return plainHas(this, 'open');
  });
  setter(Element.prototype, 'open', function (value) {
    if (this.localName !== 'details') return;
    if (value) this.setAttribute('open', '');
    else this.removeAttribute('open');
  });

