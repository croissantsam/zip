  // The form methods. A parsed element keeps `Element.prototype`, so they live
  // there and check the tag. `submit()` runs the submission algorithm of the
  // form-data module, and `requestSubmit()` also runs the `submit` event,
  // which may cancel the submission. A click on a submit button does the same:
  // a trusted `submit` event, then the submission when nothing cancels it.
  define(Element.prototype, 'submit', function submit() {
    if (this.localName !== 'form') {
      throw new TypeError('Illegal invocation');
    }
    globalThis.__zipFormSubmit(this);
  });

  // A form runs one submission at a time. The flag stays set while the submit
  // event and the constraint validation run, so a listener cannot start a
  // second submission or validation of the same form.
  var SUBMITTING = new WeakSet();

  function formValidates(form: El, submitter: El | null) {
    if (form['noValidate'] === true) return false;
    if (submitter !== null && submitter !== undefined &&
        submitter['formNoValidate'] === true) return false;
    return true;
  }

  function submitFormFrom(form: El, submitter: El | null, trusted: boolean) {
    if (form === null || form === undefined || form.isConnected !== true) return;
    if (SUBMITTING.has(form)) return;
    SUBMITTING.add(form);
    try {
      if (formValidates(form, submitter) && checkElementValidity(form) !== true) {
        return;
      }
      var event = trusted
        ? trustedEvent('submit', {bubbles: true, cancelable: true, composed: true})
        : new Event('submit', {bubbles: true, cancelable: true, composed: true});
      Object.defineProperty(event, 'submitter', {
        value: submitter !== null && submitter !== undefined && typeof submitter === 'object'
          ? submitter : null,
        enumerable: true, configurable: true
      });
      if (form.dispatchEvent((event as unknown as Event))) {
        globalThis.__zipFormSubmit(form, submitter === null || submitter === undefined ? null : submitter);
      }
    } finally {
      SUBMITTING.delete(form);
    }
  }

  var requestSubmit = function (this: El, submitter: El | null) {
    if (this.localName !== 'form') {
      throw new TypeError('Illegal invocation');
    }
    if (submitter !== null && submitter !== undefined) {
      if (submitButton(submitter) !== true) {
        throw new TypeError(
          "Failed to execute 'requestSubmit': the submitter is not a submit button");
      }
      if (formOwner(submitter) !== this) {
        throw new DOMException(
          'The submitter is not owned by the form', 'NotFoundError');
      }
    }
    submitFormFrom(this, submitter === null || submitter === undefined ? null : submitter, false);
  };
  Object.defineProperty(requestSubmit, 'length', {value: 0, configurable: true});
  define(Element.prototype, 'requestSubmit', requestSubmit);

  // The reset algorithm puts the text controls of a form back to their default
  // values. The input checkedness and the file list go with them.
  function resetControls(form: El) {
    var document = form.ownerDocument;
    var controls = form.querySelectorAll('input, textarea, select, output');
    // A connected form also resets the controls that name it from outside it.
    if (form.isConnected === true && document !== null && document !== undefined &&
        typeof document.querySelectorAll === 'function') {
      controls = document.querySelectorAll('input, textarea, select, output');
    }
    for (var index = 0; index < controls.length; index++) {
      var control = controls[index];
      if (formOwner((control! as unknown as El)) !== form) continue;
      if (control!.localName === 'select') {
        recordSelectDefaults((control! as unknown as El));
        var options = control!.querySelectorAll('option');
        var any = false;
        for (var option = 0; option < options.length; option++) {
          var selected = SELECT_DEFAULTS.get(options[option]!) === true;
          if (selected) {
            options[option]!.setAttribute('selected', '');
            any = true;
          } else {
            options[option]!.removeAttribute('selected');
          }
        }
        // A drop-down list with nothing selected selects its first option.
        if (any === false && (control as unknown as El).multiple !== true && options.length > 0) {
          options[0]!.setAttribute('selected', '');
        }
        for (var clear = 0; clear < options.length; clear++) {
          OPTION_SELECTED_DIRTY.delete(options[clear]!);
          OPTION_SELECTED.delete(options[clear]!);
        }
        SELECT_NONE_STATE.delete(control!);
        continue;
      }
      if (control!.localName === 'output') {
        resetOutput((control as unknown as El));
        continue;
      }
      VALUES.delete(control!);
      if (control!.localName === 'input') {
        CHECKED.delete((control! as unknown as El));
        FILES.delete(control!);
        INDETERMINATE_DIRTY.delete((control! as unknown as El));
        INDETERMINATE.delete((control! as unknown as El));
      }
    }
  }
  define(Element.prototype, 'reset', function reset() {
    if (this.localName !== 'form') {
      throw new TypeError('Illegal invocation');
    }
    var event = trustedEvent('reset', {bubbles: true, cancelable: true});
    if (this.dispatchEvent((event as unknown as Event))) resetControls(this);
  });

  // A listed form element reads the form it belongs to, and the answer follows
  // a move. The getter sits on `Element.prototype` because a parsed element
  // keeps that prototype, as `focus` and `click` do. An element that is not a
  // listed form element has no `form` property at all.
  var LISTED_FORM = {
    button: true, fieldset: true, input: true, object: true, output: true,
    select: true, textarea: true
  };
  getter(Element.prototype, 'form', function () {
    if (this.localName === 'label') {
      var control = labeledControl(this);
      if (control === null || control === undefined) return null;
      var owner = (control as unknown as El).form;
      return owner === undefined ? null : owner;
    }
    if (this.localName === 'legend') {
      var parent = this.parentNode;
      if (parent === null || parent === undefined || parent.localName !== 'fieldset') {
        return null;
      }
      return formOwner(parent);
    }
    if (this.localName === 'option') {
      var node = this.parentNode;
      while (node !== null && node !== undefined) {
        if (node.localName === 'select') return formOwner(node);
        node = node.parentNode;
      }
      return null;
    }
    if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
    return formOwner(this);
  });
  getter(Element.prototype, 'control', function () {
    if (this.localName !== 'label') return undefined;
    return labeledControl(this);
  });

  // The form attributes a submission reads: `target`, `action`, `method`,
  // `enctype` and its `encoding` alias, and `name`. A parsed form keeps
  // `Element.prototype`, so the accessors live there and check the tag.
  //
  // `action` resolves against the base URL of the document, `method` and
  // `enctype` fold an unknown value onto their default, and the others reflect
  // the attribute as it is.
  function formAttribute(form: El, name: string) {
    var value = form.getAttribute(name);
    return value === null ? null : String(value);
  }

  function formBase(form: El) {
    var base = form.baseURI;
    if (typeof base === 'string' && base.length > 0) return base;
    var document = form.ownerDocument;
    if (document) {
      var own = document.baseURI;
      if (typeof own === 'string' && own.length > 0) return own;
      if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
    }
    var location = globalThis.location;
    if (location && typeof location.href === 'string') return location.href;
    return '';
  }

  function formDocumentUrl(form: El) {
    var document = form.ownerDocument;
    if (document) {
      if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
    }
    return formBase(form);
  }

  function formAbsolute(form: El, value: unknown) {
    var base = formBase(form);
    if (base.length === 0) return value;
    try {
      if (typeof URL === 'function') return new URL((value as unknown as string | URL), base).href;
    } catch (error) {}
    return value;
  }

  function formProperty(name: string, read: Function, write: Function) {
    getter(Element.prototype, name, function () {
      if (this.localName !== 'form') return undefined;
      return read(this);
    });
    setter(Element.prototype, name, function (value) {
      if (this.localName !== 'form') {
        Object.defineProperty(this, name, {
          value: value, writable: true, enumerable: true, configurable: true
        });
        return;
      }
      write(this, value);
    });
  }

  function formText(form: El, name: string) {
    var value = formAttribute(form, name);
    return value === null ? '' : value;
  }

  function formEncoding(form: El) {
    var value = formAttribute(form, 'enctype');
    if (value === null) return 'application/x-www-form-urlencoded';
    var lower = value.toLowerCase();
    if (lower === 'multipart/form-data' || lower === 'text/plain') return lower;
    return 'application/x-www-form-urlencoded';
  }

  formProperty('target', function (form: El) {
    return formText(form, 'target');
  }, function (form: El, value: unknown) {
    form.setAttribute('target', String(value));
  });

  // `name` stays the property of an element above: a form, an input and a
  // button all reflect it, and a second definition here would take the write
  // of an `input` and do nothing.

  formProperty('action', function (form: El) {
    var value = formAttribute(form, 'action');
    if (value === null || value === '') return formDocumentUrl(form);
    return formAbsolute(form, value);
  }, function (form: El, value: unknown) {
    form.setAttribute('action', String(value));
  });

  // `formAction` reflects `formaction` on a button and on an input. An absent or
  // empty attribute gives the address of the document, and a relative value
  // resolves against the base URL.
  function formActionControl(element: El) {
    return element.localName === 'button' || element.localName === 'input';
  }
  getter(Element.prototype, 'formAction', function () {
    if (!formActionControl(this)) return undefined;
    var value = formAttribute(this, 'formaction');
    if (value === null || value === '') return formDocumentUrl(this);
    return formAbsolute(this, value);
  });
  setter(Element.prototype, 'formAction', function (value) {
    if (!formActionControl(this)) return;
    this.setAttribute('formaction', String(value));
  });

  formProperty('method', function (form: El) {
    var value = formAttribute(form, 'method');
    if (value === null) return 'get';
    var lower = value.toLowerCase();
    if (lower === 'post' || lower === 'dialog') return lower;
    return 'get';
  }, function (form: El, value: unknown) {
    form.setAttribute('method', String(value));
  });

  formProperty('enctype', formEncoding, function (form: El, value: unknown) {
    form.setAttribute('enctype', String(value));
  });

  formProperty('encoding', formEncoding, function (form: El, value: unknown) {
    form.setAttribute('enctype', String(value));
  });

  var AUTOCOMPLETE_TOKENS: Record<string, boolean> = {};
  var AUTOCOMPLETE_WORDS = [
    'name', 'honorific-prefix', 'given-name', 'additional-name', 'family-name',
    'honorific-suffix', 'nickname', 'username', 'new-password',
    'current-password', 'one-time-code', 'organization-title', 'organization',
    'street-address', 'address-line1', 'address-line2', 'address-line3',
    'address-level4', 'address-level3', 'address-level2', 'address-level1',
    'country', 'country-name', 'postal-code', 'cc-name', 'cc-given-name',
    'cc-additional-name', 'cc-family-name', 'cc-number', 'cc-exp',
    'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-type',
    'transaction-currency', 'transaction-amount', 'language', 'bday',
    'bday-day', 'bday-month', 'bday-year', 'sex', 'url', 'photo', 'tel',
    'tel-country-code', 'tel-national', 'tel-area-code', 'tel-local',
    'tel-local-prefix', 'tel-local-suffix', 'tel-extension', 'email', 'impp',
    'webauthn', 'shipping', 'billing', 'home', 'work', 'mobile', 'fax', 'pager'
  ];
  for (var autocompleteIndex = 0; autocompleteIndex < AUTOCOMPLETE_WORDS.length;
       autocompleteIndex += 1) {
    AUTOCOMPLETE_TOKENS[AUTOCOMPLETE_WORDS[autocompleteIndex]!] = true;
  }
  function autocompleteOf(element: El) {
    var tag = element.localName;
    if (tag === 'input' && inputType(element) === 'hidden') return '';
    var raw = plainGet(element, 'autocomplete');
    if (raw === null) return tag === 'form' ? 'on' : '';
    var parts = String(raw).toLowerCase().split(/[\t\n\f\r ]+/);
    var tokens = [];
    for (var index = 0; index < parts.length; index += 1) {
      if (parts[index] !== '') tokens.push(parts[index]);
    }
    if (tokens.length === 0) return '';
    for (var at = 0; at < tokens.length; at += 1) {
      var token = tokens[at]!;
      if (token === 'on' || token === 'off') {
        if (tokens.length === 1) continue;
        return tag === 'form' ? 'on' : '';
      }
      if (token!.slice(0, 8) === 'section-' && token!.length > 8) continue;
      if (AUTOCOMPLETE_TOKENS[token] === true) continue;
      return tag === 'form' ? 'on' : '';
    }
    return tokens.join(' ');
  }
  getter(Element.prototype, 'autocomplete', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var tag = this.localName;
    if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
      return undefined;
    }
    return autocompleteOf(this);
  });
  setter(Element.prototype, 'autocomplete', function (value) {
    if (this === null || typeof this !== 'object') return;
    var tag = this.localName;
    if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
      return;
    }
    this.setAttribute('autocomplete', String(value));
  });

  // The value of a text control and its selection. The state lives here in
  // WeakMaps keyed by the wrapper, so no tree field carries it and a control
  // keeps its selection across a move.
  var VALUES = new WeakMap();
  var SELECTIONS = new WeakMap();
  var CUSTOM_ERRORS = new WeakMap();
  var FILES = new WeakMap();
  var FILE_LISTS = new WeakMap();

  function FileList() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(FileList.prototype, Symbol.toStringTag, {
    value: 'FileList', configurable: true
  });
  function fileListItem(list: El[]) {
    var items = FILE_LISTS.get(list);
    if (items === undefined) throw new TypeError('Illegal invocation');
    return items;
  }
  Object.defineProperty(FileList.prototype, 'length', {
    get: function () { return fileListItem(this).length; },
    enumerable: true, configurable: true
  });
  define(FileList.prototype, 'item', function item(index: number) {
    var items = fileListItem((this as unknown as El[]));
    var number = toUnsignedLong(index);
    return number < items.length ? items[number] : null;
  });
  Object.defineProperty(FileList.prototype, Symbol.iterator, {
    value: function () {
      var items = fileListItem(this);
      var index = 0;
      var iterator = {
        next: function () {
          if (index < items.length) {
            var value = items[index];
            index += 1;
            return { value: value, done: false };
          }
          return { value: undefined, done: true };
        }
      };
      (iterator as unknown as Record<symbol, unknown>)[Symbol.iterator] = function () { return iterator; };
      return iterator;
    },
    writable: true, configurable: true
  });
  function fileListIndex(key: string) {
    return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
  }
  globalThis.__zipMakeFileList = (function (files: { length: number; [index: number]: unknown } | null | undefined) {
    var items: unknown[] = [];
    if (files !== null && files !== undefined) {
      for (var index = 0; index < files.length; index += 1) items.push(files[index]);
    }
    var target = Object.create(FileList.prototype);
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') return items.length;
        if (key === 'item') return FileList.prototype.item;
        if (key === Symbol.iterator) return FileList.prototype[Symbol.iterator];
        if (fileListIndex((key as unknown as string))) {
          var at = Number(key);
          return at < items.length ? items[at] : undefined;
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item' || key === Symbol.iterator) return true;
        if (fileListIndex((key as unknown as string))) return Number(key) < items.length;
        return Reflect.has(object, key);
      },
      ownKeys: function (object: object): (string | symbol)[] {
        var keys: (string | symbol)[] = [];
        for (var index = 0; index < items.length; index += 1) keys.push(String(index));
        var extra = Reflect.ownKeys(object);
        for (var at = 0; at < extra.length; at += 1) {
          if (keys.indexOf(extra[at]!) === -1) keys.push(extra[at]!);
        }
        return keys;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (fileListIndex((key as unknown as string))) {
          var at = Number(key);
          if (at >= items.length) return undefined;
          return { value: items[at], writable: false, enumerable: true, configurable: true };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      }
    });
    FILE_LISTS.set(proxy, items);
    return proxy;
  } as unknown as (...args: unknown[]) => unknown);
  (globalThis as unknown as { FileList: unknown }).FileList = FileList;

  function isInput(element: El) {
    return element !== null && typeof element === 'object' &&
      element.localName === 'input';
  }

  function isTextarea(element: El) {
    return element !== null && typeof element === 'object' &&
      element.localName === 'textarea';
  }

  function isTextControl(element: El) {
    return isInput(element) || isTextarea(element);
  }

  function normalizeNewlines(text: string) {
    return String(text).replace(/\r\n?/g, '\n');
  }

  function childTextContent(element: El) {
    var text = '';
    var children = element.childNodes;
    if (children === undefined || children === null) return text;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child !== null && child !== undefined &&
          (child.nodeType === 3 || child.nodeType === 4)) {
        text += String((child as unknown as El)['data']);
      }
    }
    return text;
  }

  function isLeapYear(year: number) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  function daysInMonth(year: number, month: number) {
    if (month === 2) return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].indexOf(month) >= 0 ? 30 : 31;
  }

  function parseDateString(text: string) {
    var match = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12) return null;
    if (day < 1 || day > daysInMonth(year, month)) return null;
    return { year: year, month: month, day: day };
  }

  function parseMonthString(text: string) {
    var match = /^(\d{4,})-(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    if (year < 1 || month < 1 || month > 12) return null;
    return { year: year, month: month };
  }

  function weeksInYear(year: number) {
    var januaryFirst = new Date(Date.UTC(year, 0, 1)).getUTCDay();
    if (januaryFirst === 4 || (januaryFirst === 3 && isLeapYear(year))) return 53;
    return 52;
  }

  function parseWeekString(text: string) {
    var match = /^(\d{4,})-W(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var week = Number(match[2]);
    if (year < 1 || week < 1 || week > weeksInYear(year)) return null;
    return { year: year, week: week };
  }

  function parseTimeString(text: string) {
    var match = /^(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(text);
    if (match === null) return null;
    var hour = Number(match[1]);
    var minute = Number(match[2]);
    var second = match[3] === undefined ? 0 : Number(match[3]);
    if (hour > 23 || minute > 59 || second > 59) return null;
    var fraction = match[4] === undefined ? 0 : Number((match[4] + '00').slice(0, 3));
    return { hour: hour, minute: minute, second: second, millisecond: fraction };
  }

  function dateTimeSeparator(text: string) {
    var index = text.indexOf('T');
    if (index < 0) index = text.indexOf(' ');
    return index;
  }

  function parseDateTimeString(text: string) {
    var index = dateTimeSeparator(text);
    if (index <= 0 || index === text.length - 1) return null;
    var date = parseDateString(text.slice(0, index));
    if (date === null) return null;
    var time = parseTimeString(text.slice(index + 1));
    if (time === null) return null;
    return { date: date, time: time };
  }

  function isValidFloat(text: string) {
    if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) === false) return false;
    return Number.isFinite(Number(text));
  }

  function rangeBounds(element: El) {
    var minText = plainGet(element, 'min');
    var maxText = plainGet(element, 'max');
    var min = minText !== null && isValidFloat(String(minText)) ? Number(minText) : 0;
    var max = maxText !== null && isValidFloat(String(maxText)) ? Number(maxText) : 100;
    if (max < min) max = min;
    return { min: min, max: max };
  }

  function colorSpaceOf(element: El) {
    var value = plainGet(element, 'colorspace');
    if (value === null) return 'limited-srgb';
    return asciiLower(String(value)) === 'display-p3' ? 'display-p3' : 'limited-srgb';
  }

  function sanitizeInputValue(element: El, raw: unknown) {
    var kind = inputType(element);
    var text = String(raw);
    if (kind === 'text' || kind === 'search' || kind === 'tel' ||
        kind === 'password') {
      return text.replace(/[\r\n]/g, '');
    }
    if (kind === 'url') {
      return text.replace(/[\r\n]/g, '').replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    }
    if (kind === 'email') {
      var email = text.replace(/[\r\n]/g, '');
      if (plainHas(element, 'multiple')) {
        return email.split(',').map(function (part) { return part.trim(); }).join(',');
      }
      return email.trim();
    }
    if (kind === 'number') {
      return isValidFloat(text) ? text : '';
    }
    if (kind === 'range') {
      var bounds = rangeBounds(element);
      var stepText = plainGet(element, 'step');
      var step = 1;
      if (stepText !== null && String(stepText).trim() !== '') {
        var loweredStep = String(stepText).trim().replace(/[A-Z]/g, function (character) {
          return String.fromCharCode(character.charCodeAt(0) + 32);
        });
        if (loweredStep === 'any') {
          step = 0;
        } else if (isValidFloat(String(stepText)) && Number(stepText) > 0) {
          step = Number(stepText);
        }
      }
      var value = isValidFloat(text) ? Number(text)
        : bounds.min + (bounds.max - bounds.min) / 2;
      if (value < bounds.min) value = bounds.min;
      if (value > bounds.max) value = bounds.max;
      if (step > 0) {
        var lower = Math.floor((value - bounds.min) / step);
        var lowerValue = bounds.min + lower * step;
        var upperValue = lowerValue + step;
        var lowerDiff = Math.abs(value - lowerValue);
        var upperDiff = Math.abs(upperValue - value);
        if (upperValue <= bounds.max &&
            (upperDiff < lowerDiff || (upperDiff === lowerDiff && lowerDiff !== 0))) {
          value = upperValue;
        } else {
          value = lowerValue;
        }
      }
      return String(Number(value.toFixed(10)));
    }
    if (kind === 'color') {
      var parse = globalThis.__zipParseColorValue;
      var format = globalThis.__zipFormatInputColor;
      if (typeof parse === 'function' && typeof format === 'function') {
        var parsed = parse(text, null);
        if (parsed === null) parsed = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
        return format(parsed, colorSpaceOf(element), plainHas(element, 'alpha'));
      }
      var color = text.toLowerCase();
      return /^#[0-9a-f]{6}$/.test(color) ? color : '#000000';
    }
    if (kind === 'time') return parseTimeString(text) === null ? '' : text;
    if (kind === 'date' || kind === 'month' || kind === 'week') {
      var units = unitsOf(kind, text);
      return units === null ? '' : unitsText(kind, units);
    }
    if (kind === 'datetime-local') {
      var local = unitsOf(kind, text);
      return local === null ? '' : unitsText(kind, local);
    }
    return text;
  }

  function defaultValueOf(element: El) {
    if (isTextarea(element)) return childTextContent(element);
    var attribute = plainGet(element, 'value');
    return attribute === null ? '' : String(attribute);
  }

  function controlValue(element: El) {
    if (isTextarea(element)) {
      var stored = VALUES.get(element);
      if (stored === undefined) return normalizeNewlines(childTextContent(element));
      return stored;
    }
    var kind = inputType(element);
    if (kind === 'file') return '';
    var value = VALUES.get(element);
    if (value === undefined) {
      var attribute = plainGet(element, 'value');
      if (attribute === null) {
        value = (kind === 'checkbox' || kind === 'radio') ? 'on' : '';
      } else {
        value = String(attribute);
      }
    }
    return sanitizeInputValue(element, value);
  }

  var NON_SELECTABLE = {
    hidden: true, email: true, 'datetime-local': true, date: true, month: true,
    week: true, time: true, number: true, range: true, color: true,
    checkbox: true, radio: true, file: true, submit: true, image: true,
    reset: true, button: true
  };

  function selectionApplies(element: El) {
    if (isTextarea(element)) return true;
    if (!isInput(element)) return false;
    return (NON_SELECTABLE as Record<string, boolean>)[inputType(element)] !== true;
  }

  function selectionOf(element: El) {
    var selection = SELECTIONS.get(element);
    if (selection === undefined) {
      return { start: 0, end: 0, direction: 'none' };
    }
    return selection;
  }

  function toUnsignedLong(value: unknown) {
    var number = Number(value);
    if (number !== number || number === 0 || number === Infinity || number === -Infinity) {
      return 0;
    }
    number = number < 0 ? Math.ceil(number) : Math.floor(number);
    number = number % 4294967296;
    if (number < 0) number += 4294967296;
    return number;
  }

  function clamp(value: number, limit: number) {
    var number = toUnsignedLong(value);
    return number > limit ? limit : number;
  }

  function storeSelection(element: El, start: number, end: number, direction: unknown) {
    var dir = direction === 'forward' || direction === 'backward' ? direction : 'none';
    SELECTIONS.set(element, { start: start, end: end, direction: dir });
  }

  function storeValue(element: El, text: string) {
    BAD_INPUT.delete(element);
    if (isInput(element) && inputType(element) === 'file') {
      text = String(text);
      if (String(text) !== '') {
        throw new DOMException(
          'The input element accepts a filename, which may only be programmatically set to the empty string',
          'InvalidStateError');
      }
      VALUES.delete(element);
      FILES.delete(element);
      SELECTIONS.delete(element);
      return;
    }
    var previous = controlValue(element);
    var next = isTextarea(element) ? normalizeNewlines(text) : sanitizeInputValue(element, text);
    VALUES.set(element, next);
    if (selectionApplies(element) && next !== previous) {
      SELECTIONS.set(element, { start: (next as string).length, end: (next as string).length, direction: 'none' });
    }
  }

  function selectionError() {
    return new DOMException(
      'The input element type does not support selection', 'InvalidStateError');
  }

  function trustedEvent(type: string, init: unknown): Event {
    if (typeof globalThis.__zipTrustedEvent === 'function') {
      return globalThis.__zipTrustedEvent('event', type, init) as Event;
    }
    return new Event(type, (init as unknown as EventInit | undefined));
  }

  var SELECT_PENDING = new WeakMap();
  var SELECT_NOTIFIED = new WeakMap();

  function selectionKey(selection: { start: number; end: number; direction: string }) {
    return selection.start + ':' + selection.end + ':' + selection.direction;
  }

  function queueSelectEvent(element: El, before: El | null) {
    var after = selectionOf(element);
    if (before!['start'] === after.start && before!['end'] === after.end &&
        before!['direction'] === after.direction) {
      return;
    }
    if (SELECT_PENDING.get(element) === true) return;
    SELECT_PENDING.set(element, true);
    if (typeof globalThis.setTimeout !== 'function') return;
    globalThis.setTimeout(function () {
      SELECT_PENDING.set(element, false);
      var current = selectionOf(element);
      var key = selectionKey(current);
      if (SELECT_NOTIFIED.get(element) === key) return;
      SELECT_NOTIFIED.set(element, key);
      element.dispatchEvent((trustedEvent('select', { bubbles: true, cancelable: false }) as unknown as Event));
    }, 0);
  }

