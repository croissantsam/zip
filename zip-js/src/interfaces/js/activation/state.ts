  // Activation: `click()` and the behavior a click event runs on the nearest
  // element that has one. The checkedness of a checkbox or radio lives here in
  // a WeakMap, keyed by the wrapper, so no tree field carries it. The events
  // module calls the two hooks from `dispatchEvent`.
  var CHECKED = new WeakMap<El, boolean>();
  var INDETERMINATE = new WeakMap<El, boolean>();
  var INDETERMINATE_DIRTY = new WeakSet<El>();
  var TABLE_COLLECTIONS = new WeakMap<El, Record<string, unknown>>();

  function getter(object: unknown, name: string, read: (this: El) => unknown): void {
    Object.defineProperty(object, name, { get: read, configurable: true });
  }

  function setter(object: unknown, name: string, write: (this: El, value: unknown) => void): void {
    Object.defineProperty(object, name, { set: write, configurable: true });
  }

  function reflect(prototype: object, name: string, fallback: unknown) {
    getter(prototype, name, function () {
      var value = this.getAttribute(name);
      return value === null ? fallback : String(value).toLowerCase();
    });
    setter(prototype, name, function (value) {
      this.setAttribute(name, String(value));
    });
  }

  var INPUT_TYPES = {
    hidden: true, text: true, search: true, tel: true, url: true, email: true,
    password: true, date: true, month: true, week: true, time: true,
    'datetime-local': true, number: true, range: true, color: true,
    checkbox: true, radio: true, file: true, submit: true, image: true,
    reset: true, button: true
  };

  function asciiLower(text: string) {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  function inputType(element: El) {
    var value = plainGet(element, 'type');
    if (value === null) return 'text';
    var lowered = asciiLower((value! as unknown as string));
    return (INPUT_TYPES as Record<string, boolean>)[lowered] === true ? lowered : 'text';
  }

  function buttonTypeOf(element: El) {
    var value = plainGet(element, 'type');
    if (value === null) return 'submit';
    var lowered = asciiLower((value! as unknown as string));
    if (lowered === 'reset' || lowered === 'button') return lowered;
    return 'submit';
  }

  function checkedOf(element: El) {
    var stored = CHECKED.get(element);
    if (stored !== undefined) return stored === true;
    return plainHas(element, 'checked');
  }

  // An element is rendered when it is in the document, also inside a shadow
  // tree whose host is in the document.
  function rendered(element: El) {
    if (element.isConnected === true) return true;
    var node = element;
    while (node.parentNode !== null && node.parentNode !== undefined) {
      node = node.parentNode;
    }
    var host = node['host'];
    return host !== null && host !== undefined && host.isConnected === true;
  }

  function treeRoot(node: El) {
    var current = node;
    while (true) {
      var parent = current.parentNode;
      if (parent === null || parent === undefined) return current;
      current = parent;
    }
  }
  function nearestAncestorForm(element: El) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (rawProperty(node, 'localName') === 'form') return node;
      node = node.parentNode;
    }
    return null;
  }
  // The form a listed form element belongs to: the `form` attribute names a
  // form by id in the root of the element, and an ancestor `form` is the
  // default. A move changes the answer, so the getter reads the tree each time.
  function formOwner(element: El) {
    var id = plainGet(element, 'form');
    if (id === '') return null;
    if (id !== null) {
      if (element.isConnected === true) {
        var document = element.ownerDocument;
        var root = element.getRootNode === undefined ? document : element.getRootNode();
        if (root === null || root === undefined) return null;
        var named = elementById((root as unknown as El), (id as unknown as string));
        if (named !== null && rawProperty((named as unknown as Record<string, unknown> | null | undefined), 'localName') === 'form') return named;
        return null;
      }
    } else {
      var parserForm = PARSER_FORMS.get(element);
      if (parserForm !== undefined && treeRoot(parserForm) === treeRoot(element)) {
        return parserForm;
      }
    }
    return nearestAncestorForm(element);
  }
  globalThis.__zipUserInputValue = (function (element: El, raw: unknown) {
    if (element === null || typeof element !== 'object') return;
    var text = String(raw);
    if (inputType(element) === 'number' && isValidFloat(text) === false) {
      if (/^[+-]?\d+\.$/.test(text) && isValidFloat(text.slice(0, -1))) {
        storeValue(element, text.slice(0, -1));
      } else {
        BAD_INPUT.add(element);
        VALUES.set(element, '');
      }
    } else {
      storeValue(element, (raw as unknown as string));
    }
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipFormOwnerFor = (function (element: El) {
    if (element === null || typeof element !== 'object') return null;
    return formOwner(element);
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipParserAssociate = (function (control: El, form: El) {
    if (control === null || typeof control !== 'object') return;
    if (form === null || typeof form !== 'object') return;
    PARSER_FORMS.set(control, form);
  } as unknown as (...args: unknown[]) => unknown);

  // `getElementById` also matches a namespaced `id` attribute; the `form`
  // attribute only names a form through a null-namespace id.
  function elementById(root: El, id: string) {
    if (root === null || root === undefined) return null;
    if (root.nodeType === 1 && plainGet(root, 'id') === id) return root;
    if (typeof root.querySelectorAll !== 'function') return null;
    var all = root.querySelectorAll('*');
    for (var index = 0; index < all.length; index += 1) {
      if (plainGet(all[index]!, 'id') === id) return all[index];
    }
    return null;
  }

  function radioGroup(element: El) {
    var name = plainGet(element, 'name');
    var document = element.ownerDocument;
    var group: El[] = [];
    if (name === null || name === '' || document === null || document === undefined) {
      return group;
    }
    var root = (element.getRootNode === undefined ? document : element.getRootNode()) as unknown as El;
    if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
      root = document as unknown as El;
    }
    var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('input') : [];
    var owner = formOwner(element);
    for (var index = 0; index < all.length; index += 1) {
      var other = all[index] as unknown as El;
      if (other === element) continue;
      if (inputType(other) !== 'radio') continue;
      if (plainGet(other, 'name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      group.push(other);
    }
    return group;
  }

  function uncheckRadioGroup(element: El) {
    if (inputType(element) !== 'radio') return;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index += 1) {
      CHECKED.set(group[index]!, false);
    }
  }

  // A radio clears the other members of its group. The pre-activation state of
  // a click keeps the group, so a canceled click leaves the old radio checked.
  function setChecked(element: El, value: unknown, keepGroup?: boolean) {
    var on = Boolean(value);
    CHECKED.set(element, on);
    if (!on || keepGroup === true || inputType(element) !== 'radio') return;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index += 1) {
      CHECKED.set(group[index]!, false);
    }
  }

  function checkable(element: El) {
    if (element.localName !== 'input') return false;
    var kind = inputType(element);
    return kind === 'checkbox' || kind === 'radio';
  }

  function resetButton(element: El) {
    if (element.localName === 'button') {
      return buttonTypeOf(element) === 'reset';
    }
    return element.localName === 'input' && inputType(element) === 'reset';
  }

  // The elements a `label` can name, and the control it labels: the `for`
  // attribute names one by id, and the first labelable descendant is the
  // default.
  var LABELABLE = {
    button: true, input: true, meter: true, output: true, progress: true,
    select: true, textarea: true
  };

  function labeledControl(label: El) {
    var id = plainGet(label, 'for');
    if (id !== null && id !== '') {
      var document = label.ownerDocument;
      var root = (label.getRootNode === undefined ? document : label.getRootNode()) as unknown as El;
      var named = root === null || root === undefined || root.getElementById === undefined
        ? null : root.getElementById((id as unknown as string));
      if (named !== null && named !== undefined && (LABELABLE as Record<string, boolean>)[named.localName] === true) {
        return named as El;
      }
      return null;
    }
    if (typeof label.querySelectorAll !== 'function') return null;
    var found = label.querySelectorAll(
      'button, input, meter, output, progress, select, textarea');
    return found.length > 0 ? found[0] : null;
  }

  getter(Element.prototype, 'list', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName !== 'input') return undefined;
    var id = plainGet(this, 'list');
    if (id === null) return null;
    var root = this.getRootNode === undefined ? this.ownerDocument : this.getRootNode();
    if (root === null || root === undefined) return null;
    var found = elementById((root as unknown as El), String(id));
    return found !== null && found !== undefined && found.localName === 'datalist' ? found : null;
  });
  getter(Element.prototype, 'labels', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if ((LABELABLE as Record<string, boolean>)[this.localName] !== true) return null;
    if (this.localName === 'input' && inputType(this) === 'hidden') return null;
    var element = this;
    function collect() {
      var found: El[] = [];
      var root = (element.getRootNode === undefined ? element.ownerDocument : element.getRootNode()) as unknown as El;
      if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
        return found;
      }
      var all = root.querySelectorAll('label');
      for (var index = 0; index < all.length; index++) {
        if (labeledControl((all[index]! as unknown as El)) === element) found.push(all[index]! as unknown as El);
      }
      return found;
    }
    return typeof globalThis.__zipLiveNodeList === 'function'
      ? globalThis.__zipLiveNodeList(collect) : collect();
  });

