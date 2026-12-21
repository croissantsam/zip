  // `stepUp` and `stepDown` share one algorithm: an empty value starts at the
  // step base, a value below the minimum stays as it is, a value that is not
  // aligned first moves to the nearest aligned value in the direction of the
  // step, and the result clamps to the maximum or the minimum.
  function stepBy(element: El, count: number) {
    var kind = inputType(element);
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) throw stepError();
    var step = stepSizeOf(element, kind);
    if (step === null) throw stepError();
    var minText = plainGet(element, 'min');
    var maxText = plainGet(element, 'max');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (min !== null && max !== null && min > max) return;
    var size = step * stepScale(kind);
    var base = stepBase(kind, minText);
    // An empty value steps from zero, not from the step base: a `stepDown`
    // with no minimum gives -1, and a minimum below zero clamps it.
    var current = unitsOf(kind, controlValue(element));
    if (current === null) current = 0;
    else if (min !== null && current < min) return;
    var target;
    var offset = current - base;
    var remainder = offset % size;
    if (Math.abs(remainder) > 1e-9) {
      target = count >= 0 ? current + (size - remainder) : current - remainder;
    } else {
      target = current + count * size;
    }
    if (max !== null && target > max) {
      target = base + Math.floor((max - base) / size) * size;
    }
    if (min !== null && target < min) {
      target = base + Math.ceil((min - base) / size) * size;
    }
    if (kind === 'number' || kind === 'range') {
      target = Number(target.toPrecision(15));
    }
    storeValue(element, unitsText(kind, target));
  }

  define(Element.prototype, 'stepUp', function stepUp(count?: number) {
    if (this === null || typeof this !== 'object' || !isInput(this)) {
      throw new TypeError('Illegal invocation');
    }
    stepBy(this, count === undefined ? 1 : Number(count));
  });

  define(Element.prototype, 'stepDown', function stepDown(count?: number) {
    if (this === null || typeof this !== 'object' || !isInput(this)) {
      throw new TypeError('Illegal invocation');
    }
    stepBy(this, count === undefined ? -1 : -Number(count));
  });

  function rangeOverflowOf(element: El) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
    var maxText = plainGet(element, 'max');
    if (maxText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var max = unitsOf(kind, String(maxText));
    if (value === null || max === null) return false;
    var minText = plainGet(element, 'min');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    if (min !== null && max < min) return value > max && value < min;
    return value > max;
  }

  function rangeUnderflowOf(element: El) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
    var minText = plainGet(element, 'min');
    if (minText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var min = unitsOf(kind, String(minText));
    if (value === null || min === null) return false;
    var maxText = plainGet(element, 'max');
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (max !== null && max < min) return value > max && value < min;
    return value < min;
  }

  function parseDecimal(text: string) {
    var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
    if (match === null) return null;
    var whole = match[2] || '';
    var fraction = match[3] || '';
    if (whole === '' && fraction === '') return null;
    var digits = (whole + fraction).replace(/^0+(?=\d)/, '');
    var exponent = (match[4] === undefined ? 0 : Number(match[4])) - fraction.length;
    var value = BigInt(digits === '' ? '0' : digits);
    if (match[1] === '-') value = -value;
    return { value: value, exponent: exponent };
  }

  // Checks that `value - base` is an integral multiple of `step * scale`,
  // using exact decimal arithmetic so a tiny step does not lose precision.
  function stepAligned(valueText: string | null, baseText: string | null, stepText: string | null, scale: number) {
    var value = parseDecimal((valueText as unknown as string));
    var base = parseDecimal((baseText as unknown as string));
    var step = parseDecimal((stepText as unknown as string));
    if (value === null || base === null || step === null) return null;
    var divisor = step.value * BigInt((scale as unknown as string | number | bigint | boolean));
    if (divisor === 0n) return null;
    var exponent = Math.min(value.exponent, base.exponent, step.exponent);
    var valueInt = value.value * (10n ** BigInt(value.exponent - exponent));
    var baseInt = base.value * (10n ** BigInt(base.exponent - exponent));
    var stepInt = divisor * (10n ** BigInt(step.exponent - exponent));
    var difference = valueInt - baseInt;
    if (stepInt < 0n) {
      difference = -difference;
      stepInt = -stepInt;
    }
    return difference % stepInt === 0n;
  }

  function stepMismatchOf(element: El) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
    var stepText = plainGet(element, 'step');
    if (stepText !== null && asciiLower(String(stepText).trim()) === 'any') return false;
    var valueText;
    var baseText;
    if (kind === 'number' || kind === 'range') {
      valueText = controlValue(element);
      if (valueText === '' || isValidFloat(valueText) === false) return false;
      var minText = plainGet(element, 'min');
      if (minText !== null && isValidFloat(String(minText).trim())) {
        baseText = String(minText).trim();
      } else {
        var baseAttribute = plainGet(element, 'value');
        baseText = baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
          ? String(baseAttribute).trim() : '0';
      }
    } else {
      var value = unitsOf(kind, controlValue(element));
      if (value === null) return false;
      valueText = String(value);
      baseText = String(stepBase(kind, plainGet(element, 'min')));
    }
    var step: string | number = defaultStep(kind);
    if (stepText !== null && isValidFloat(String(stepText).trim())) {
      var parsed = Number(stepText);
      if (parsed > 0) step = (stepText as string).trim();
    }
    var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
    if (aligned !== null) return !aligned;
    var number = Number(valueText);
    var stepSize = Number(step) * stepScale(kind);
    if (stepSize <= 0) return false;
    var remainder = (number - Number(baseText)) % stepSize;
    var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
    return Math.abs(remainder) > tolerance &&
      Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance;
  }

  function tooShortOf(element: El) {
    if (!isTextControl(element) || !USER_MODIFIED.has(element)) return false;
    if (isInput(element)) {
      var kind = inputType(element);
      if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
          kind !== 'tel' && kind !== 'email' && kind !== 'password') {
        return false;
      }
    }
    var raw = plainGet(element, 'minlength');
    if (raw === null) return false;
    var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
    if (match === null) return false;
    var value = controlValue(element);
    if (value === '') return false;
    return Array.from(value).length < Number(match[1]);
  }

  function customErrorOf(element: El) {
    var message = CUSTOM_ERRORS.get(element);
    return message !== undefined && message !== '';
  }

  function isValidControl(element: El) {
    return !(BAD_INPUT.has(element) ||
      valueMissingOf(element) || typeMismatchOf(element) ||
      patternMismatchOf(element) || tooShortOf(element) || rangeUnderflowOf(element) ||
      rangeOverflowOf(element) || stepMismatchOf(element) || customErrorOf(element));
  }

  function ValidityState() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(ValidityState.prototype, Symbol.toStringTag, {
    value: 'ValidityState', configurable: true
  });
  var VALIDITY_OWNERS = new WeakMap();
  var VALIDITY_STATES = new WeakMap();

  function validityElementOf(state: unknown) {
    var element = VALIDITY_OWNERS.get((state as unknown as WeakKey));
    if (element === undefined) throw new TypeError('Illegal invocation');
    return element;
  }

  function validityStateOf(element: El) {
    var state = VALIDITY_STATES.get(element);
    if (state === undefined) {
      state = Object.create(ValidityState.prototype);
      VALIDITY_STATES.set(element, state);
      VALIDITY_OWNERS.set(state, element);
    }
    return state;
  }

  function validityFlag(name: string, read: Function) {
    Object.defineProperty(ValidityState.prototype, name, {
      get: function () { return read(validityElementOf(this)); },
      enumerable: true, configurable: true
    });
  }
  validityFlag('valueMissing', valueMissingOf);
  validityFlag('typeMismatch', typeMismatchOf);
  validityFlag('patternMismatch', patternMismatchOf);
  validityFlag('tooLong', function () { return false; });
  validityFlag('badInput', function (element: El) { return BAD_INPUT.has(element); });
  validityFlag('tooShort', tooShortOf);
  validityFlag('rangeUnderflow', rangeUnderflowOf);
  validityFlag('rangeOverflow', rangeOverflowOf);
  validityFlag('stepMismatch', stepMismatchOf);
  validityFlag('customError', customErrorOf);
  validityFlag('valid', isValidControl);
  (globalThis as unknown as { ValidityState: unknown }).ValidityState = ValidityState;

  getter(Element.prototype, 'validity', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
    return validityStateOf(this);
  });
  getter(Element.prototype, 'willValidate', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
    if (!isValidationCandidate(this)) return false;
    if (isDisabledControl(this)) return false;
    if (isTextControl(this) && plainHas(this, 'readonly')) return false;
    return !hasDatalistAncestor(this);
  });
  getter(Element.prototype, 'validationMessage', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
    if (this['willValidate'] !== true) return '';
    var custom = CUSTOM_ERRORS.get(this);
    if (custom !== undefined && custom !== '') return custom;
    if (valueMissingOf(this)) return 'Please fill out this field.';
    if (typeMismatchOf(this) || patternMismatchOf(this)) {
      return 'Please match the requested format.';
    }
    if (rangeUnderflowOf(this) || rangeOverflowOf(this) || stepMismatchOf(this)) {
      return 'Please enter a valid value.';
    }
    return '';
  });
  define(Element.prototype, 'setCustomValidity', function setCustomValidity(message: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'setCustomValidity': 1 argument required, but only 0 present.");
    }
    if (this === null || typeof this !== 'object' ||
        (LISTED_FORM as Record<string, boolean>)[this.localName] !== true) {
      throw new TypeError('Illegal invocation');
    }
    CUSTOM_ERRORS.set(this, normalizeNewlines(String(message)));
  });

  function fireInvalid(element: El) {
    element.dispatchEvent(new Event('invalid', { bubbles: false, cancelable: true }));
  }

  function formValidationControls(form: El) {
    var controls: El[] = [];
    var document = form.ownerDocument;
    var root = document === null || document === undefined ? form : document;
    var found = [];
    if (typeof form.querySelectorAll === 'function') {
      var inside = form.querySelectorAll('button, fieldset, input, object, output, select, textarea');
      for (var index = 0; index < inside.length; index++) found.push(inside[index]);
    }
    if (typeof root.querySelectorAll === 'function' && root !== form) {
      var all = root.querySelectorAll('button, input, object, output, select, textarea');
      for (var extra = 0; extra < all.length; extra++) {
        if (found.indexOf(all[extra]) < 0) found.push(all[extra]);
      }
    }
    for (var item = 0; item < found.length; item++) {
      var element = found[item];
      if ((LISTED_FORM as Record<string, boolean>)[element!.localName!] !== true) continue;
      if (formOwner((element! as unknown as El)) !== form) continue;
      if (controls.indexOf((element as unknown as El)) < 0) controls.push((element as unknown as El));
    }
    return controls;
  }

  function checkElementValidity(element: El) {
    if (element.localName === 'form') {
      var controls = formValidationControls(element);
      var valid = true;
      for (var index = 0; index < controls.length; index++) {
        var control = controls[index];
        if (control!.willValidate !== true) continue;
        if (control!.validity!.valid === false) {
          fireInvalid(control!);
          valid = false;
        }
      }
      return valid;
    }
    if ((LISTED_FORM as Record<string, boolean>)[element.localName] !== true) return true;
    if (element['willValidate'] !== true) return true;
    if (element['validity']!.valid === true) return true;
    fireInvalid(element);
    return false;
  }

  define(Element.prototype, 'checkValidity', function checkValidity() {
    if (this === null || typeof this !== 'object') {
      throw new TypeError('Illegal invocation');
    }
    return checkElementValidity(this);
  });
  define(Element.prototype, 'reportValidity', function reportValidity() {
    if (this === null || typeof this !== 'object') {
      throw new TypeError('Illegal invocation');
    }
    return checkElementValidity(this);
  });

