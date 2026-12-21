  // A control is mutable when it is not disabled and not readonly. Every
  // validity flag but customError is false for a control that is not mutable.
  function isMutableControl(element: El) {
    if (!isValidationCandidate(element)) return false;
    if (isDisabledControl(element)) return false;
    if (isTextControl(element) && plainHas(element, 'readonly')) return false;
    return true;
  }

  function valueMissingOf(element: El) {
    if (!isValidationCandidate(element)) return false;
    var name = element.localName;
    if (name === 'input' && inputType(element) === 'checkbox') {
      return plainHas(element, 'required') && checkedOf(element) !== true;
    }
    if (name === 'input' && inputType(element) === 'file') {
      if (!plainHas(element, 'required')) return false;
      var chosen = FILES.get(element);
      return chosen === undefined || chosen.length === 0;
    }
    if (name === 'select') {
      if (!plainHas(element, 'required')) return false;
      var chosenOptions = selectedOptionsFor(element);
      if (chosenOptions.length === 0) return true;
      var allOptions = optionElements(element);
      if (allOptions.length === 0) return true;
      var firstOption = allOptions[0];
      var placeholder = plainHas(element, 'multiple') !== true &&
        selectDisplaySize(element) === 1 && firstOption!.parentNode === element &&
        optionValue((firstOption! as unknown as El)) === '' ? firstOption : null;
      return placeholder !== null && chosenOptions[0] === placeholder;
    }
    if (name === 'input' && inputType(element) === 'radio') {
      var radioName = plainGet(element, 'name');
      if (radioName === null || String(radioName) === '') return false;
      var group = radioGroup(element);
      var required = plainHas(element, 'required');
      for (var slot = 0; slot < group.length; slot++) {
        if (group[slot]!.hasAttribute('required')) required = true;
      }
      if (!required) return false;
      if (checkedOf(element)) return false;
      for (var member = 0; member < group.length; member++) {
        if (checkedOf((group[member] as unknown as El))) return false;
      }
      return true;
    }
    if (!isMutableControl(element)) return false;
    if (!plainHas(element, 'required')) return false;
    if (name === 'textarea') return controlValue(element) === '';
    if (name !== 'input') return false;
    return controlValue(element) === '';
  }

  function typeMismatchOf(element: El) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (kind !== 'email' && kind !== 'url') return false;
    var value = controlValue(element);
    if (value === '') return false;
    if (kind === 'email') {
      var text = value.trim();
      var parts = plainHas(element, 'multiple') ? text.split(',') : [text];
      for (var index = 0; index < parts.length; index++) {
        if (EMAIL_PATTERN.test(parts[index].trim()) === false) return true;
      }
      return false;
    }
    try {
      new URL(value.trim());
      return false;
    } catch (error) {
      return true;
    }
  }

  function compilePattern(pattern: unknown) {
    var source = String(pattern).replace(/\r?\n/g, '');
    try {
      new RegExp(source, 'v');
      return new RegExp('^(?:' + source + ')$', 'v');
    } catch (error) {
      // An invalid regular expression is ignored.
      return null;
    }
  }

