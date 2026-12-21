  function submitForm(form: FormControlLike | null | undefined, submitter: FormControlLike | null | undefined): void {
    if (form === null || form === undefined) return;
    var encoding = submissionEncoding(form);
    var data = new (FormData as unknown as { new (form: unknown, submitter: unknown, encoding: string): FormDataLike })(form, submitter, encoding);
    var method = submissionMethod(form, submitter);
    // A dialog submission closes the ancestor dialog.
    if (method === 'dialog') {
      var dialog = form.parentNode;
      while (dialog !== null && dialog !== undefined &&
          (dialog.nodeType !== 1 || dialog.localName !== 'dialog')) {
        dialog = dialog.parentNode;
      }
      if (dialog !== null && dialog !== undefined &&
          typeof globalThis.__zipDialogSubmit === 'function') {
        globalThis.__zipDialogSubmit(dialog, submitter || null);
      }
      return;
    }
    var target = submissionTarget(form, submitter);
    var address = submissionAddress(form, submitter);
    var policyDocument = form.ownerDocument || globalThis.document;
    if (policyDocument !== null && policyDocument !== undefined &&
        typeof globalThis.__zipCSPAllowFetch === 'function') {
      var actionUrl = absoluteAddress(form, address);
      if (globalThis.__zipCSPAllowFetch(policyDocument, 'form-action',
            actionUrl, {effective: 'form-action', element: form}) === false) {
        return;
      }
    }
    var query = queryOf(data, encoding);
    var payload = method === 'post' ? submissionPayload(form, data, encoding) : null;
    var url: string;
    if (method === 'get') {
      url = withQuery(address, query);
      if (query === '' && url.indexOf('?') < 0) {
        var hash = url.indexOf('#');
        if (hash < 0) url = url + '?';
        else url = url.slice(0, hash) + '?' + url.slice(hash);
      }
    } else {
      url = address;
    }
    url = encodeActionUrl(absoluteAddress(form, url), encoding);
    var actionAttribute = submitterAttribute(submitter, 'formaction');
    if (actionAttribute === null && typeof form.getAttribute === 'function') {
      actionAttribute = form.getAttribute('action') as string | null;
    }
    var replace = method === 'get' &&
      (actionAttribute === null || String(actionAttribute) === '');
    var navigationWindow = (target === '_blank' ? null : formNavigationWindow(target)) as { __zipNavigationNavigate?: (...args: unknown[]) => unknown } | null;
    if (navigationWindow !== null && navigationWindow !== undefined &&
        typeof navigationWindow.__zipNavigationNavigate === 'function') {
      var sourceElement = submitter !== null && submitter !== undefined
        ? submitter : form;
      navigationWindow.__zipNavigationNavigate(
        url, {
          type: replace ? 'replace' : 'push',
          replace: replace,
          crossDocument: true,
          userInitiated: (globalThis.__zipUserInitiatedClick as unknown as boolean) === true,
          sourceElement: sourceElement,
          formData: method === 'post' ? data : null,
          formSubmission: payload
        });
      return;
    }
    if (target === '_blank') {
      if (typeof globalThis.open === 'function') {
        globalThis.open(url, '_blank');
      }
      return;
    }
    var hostTarget = target === '' || target === '_self' ||
      target === '_parent' || target === '_top';
    // A `POST` carries a body the frame loader cannot send, and a navigation of
    // the page itself needs the engine, so both ask the host first.
    if (method === 'post' || hostTarget) {
      if (submitToHost(form, data, method, target, url, encoding)) return;
      if (method === 'post') return;
    }
    if (!hostTarget && typeof globalThis.__zipNavigateFrame === 'function' &&
        globalThis.__zipNavigateFrame(target, url) === true) {
      return;
    }
    if (openNamedTarget(form, target, url)) {
      return;
    }
    // `_self`, `_parent` and `_top` need the navigation of the host.
  }

  (globalThis as unknown as { __zipFormSubmit: unknown }).__zipFormSubmit = function (form: FormControlLike | null | undefined, submitter: FormControlLike | null | undefined) {
    submitForm(form, submitter === undefined ? null : submitter);
  };

  FormData.prototype.append = function append(this: object, name: unknown, value: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'append': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    entriesOf(this).push([usvString(name),
                          entryValue(value, filename, FORM_BUILT.has(this))]);
  };

  FormData.prototype.delete = function remove(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'delete': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = entries.length - 1; index >= 0; index--) {
      if (entries[index]![0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.get = function get(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'get': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        return entries[index]![1];
      }
    }
    return null;
  };

  FormData.prototype.getAll = function getAll(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'getAll': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    var values: unknown[] = [];
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        values.push(entries[index]![1]);
      }
    }
    return values;
  };

  FormData.prototype.has = function has(this: FormDataLike, name: string) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'has': 1 argument required");
    }
    return this.get(name) !== null;
  };

  FormData.prototype.set = function set(this: object, name: unknown, value: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'set': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    var wanted = usvString(name);
    var next = entryValue(value, filename, FORM_BUILT.has(this));
    var entries = entriesOf(this);
    var first = -1;
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        if (first < 0) {
          first = index;
        }
      }
    }
    if (first < 0) {
      entries.push([wanted, next]);
      return;
    }
    entries[first]![1] = next;
    for (index = entries.length - 1; index > first; index--) {
      if (entries[index]![0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.entries = function entries(this: object) {
    var list = entriesOf(this);
    var index = 0;
    return {
      next: function () {
        if (index >= list.length) {
          return { done: true, value: undefined };
        }
        var entry = list[index++]!;
        return { done: false, value: [entry[0], entry[1]] };
      },
      [Symbol.iterator]: function () { return this; }
    };
  };

  FormData.prototype.keys = function keys() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[0] };
      },
      [Symbol.iterator]: function () { return this; }
    };
  };

  FormData.prototype.values = function values() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[1] };
      },
      [Symbol.iterator]: function () { return this; }
    };
  };

  FormData.prototype.forEach = function forEach(this: object, callback: unknown, thisArg: unknown) {
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to execute 'forEach': the callback is not a function");
    }
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      callback.call(thisArg, entries[index]![1], entries[index]![0], this);
    }
  };

  Object.defineProperty(FormData.prototype, Symbol.iterator, {
    value: FormData.prototype.entries, configurable: true, writable: true
  });
  Object.defineProperty(FormData.prototype, Symbol.toStringTag, {
    value: 'FormData', configurable: true
  });
