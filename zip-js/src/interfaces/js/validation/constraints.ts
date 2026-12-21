  // Constraint validation. The state is kept in a WeakMap, so a clone starts
  // clean, and every flag reads the tree and attributes on each access.
  var STEP_TYPES = {
    number: true, range: true, date: true, month: true, week: true,
    time: true, 'datetime-local': true
  };
  var PATTERN_TYPES = {
    text: true, search: true, tel: true, url: true, email: true,
    password: true
  };
  var EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

  function containsNode(ancestor: El, node: El) {
    while (node !== null && node !== undefined) {
      if (node === ancestor) return true;
      node = node.parentNode as unknown as El;
    }
    return false;
  }

  function isDisabledControl(element: El) {
    if ((DISABLEABLE as Record<string, boolean>)[element.localName] !== true && !isCustomFormAssociated(element)) return false;
    if (plainHas(element, 'disabled')) return true;
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'fieldset' && plainHas(node, 'disabled')) {
        var legend = null;
        var children = node.childNodes;
        if (children !== undefined && children !== null) {
          for (var index = 0; index < children.length; index++) {
            if ((children[index] as unknown as El)!.localName === 'legend') {
              legend = children[index];
              break;
            }
          }
        }
        if (legend === null || !containsNode((legend! as unknown as El), element)) return true;
      }
      node = node.parentNode;
    }
    return false;
  }

  globalThis.__zipDisabledMouseTarget = (function (element: { nodeType?: unknown; localName?: string } | null | undefined) {
    if (element === null || element === undefined || element.nodeType !== 1) return false;
    if (element.localName === 'fieldset') return false;
    if ((DISABLEABLE as Record<string, boolean>)[element.localName!] !== true && !isCustomFormAssociated((element as unknown as El))) return false;
    return isDisabledControl((element as unknown as El));
  } as unknown as (...args: unknown[]) => unknown);

  function hasDatalistAncestor(element: El) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'datalist') return true;
      node = node.parentNode;
    }
    return false;
  }

  function isValidationCandidate(element: El) {
    var name = element.localName;
    if (name === 'input') {
      var kind = inputType(element);
      return kind !== 'hidden' && kind !== 'button' && kind !== 'reset';
    }
    if (name === 'button') return buttonTypeOf(element) === 'submit';
    return name === 'select' || name === 'textarea';
  }

