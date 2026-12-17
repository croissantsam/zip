//! `FormData` and `FormDataEvent`.
//!
//! The feature-module contract is in [`super`]. A `FormData` is an ordered
//! entry list; a form constructor copies the successful controls it can read
//! through the element wrappers. `FormDataEvent` carries that list, as the
//! form submission algorithm does.
//!
//! A submission of the form itself is here too: `__zipFormSubmit` builds the
//! entry list and the query of a GET submission, then gives a frame target to
//! the frame module and a `_blank` target to `window.open`. A POST body and a
//! navigation of the page need the host, so they stop here.

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use v8::PinScope;

/// The `FormData` and `FormDataEvent` classes of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipFormDataClasses === true) {
    return;
  }
  globalThis.__zipFormDataClasses = true;

  var ENTRIES = new WeakMap();

  function entriesOf(object) {
    var entries = ENTRIES.get(object);
    if (entries === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return entries;
  }

  // A name and a string value are `USVString`s, so an unpaired surrogate
  // becomes U+FFFD before the entry keeps it.
  function usvString(value) {
    var text = String(value);
    if (typeof text.toWellFormed === 'function') {
      return text.toWellFormed();
    }
    var out = '';
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        var low = text.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          out += text.charAt(index) + text.charAt(index + 1);
          index += 1;
          continue;
        }
      }
      out += code >= 0xd800 && code <= 0xdfff ? '\ufffd' : text.charAt(index);
    }
    return out;
  }

  // A blob becomes a File in an entry: a Blob is named `blob`, and a File with
  // a filename the author gave is a copy of it.
  function fileFrom(blob, name) {
    var type = typeof blob.type === 'string' ? blob.type : '';
    var lastModified = typeof blob.lastModified === 'number'
      ? blob.lastModified : Date.now();
    return new File([blob], name, { type: type, lastModified: lastModified });
  }

  function entryValue(value, filename, fromForm) {
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
      if (filename === undefined) {
        if (typeof File !== 'undefined' && value instanceof File) {
          return value;
        }
        return fileFrom(value, 'blob');
      }
      if (fromForm === true) {
        throw new TypeError("Failed to execute: a form-built FormData takes no filename");
      }
      return fileFrom(value, usvString(filename));
    }
    if (filename !== undefined) {
      throw new TypeError("Failed to execute: a filename needs a Blob value");
    }
    return String(value);
  }

  function notFound(message) {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'NotFoundError');
    }
    return new TypeError(message);
  }

  function invalidState(message) {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'InvalidStateError');
    }
    return new TypeError(message);
  }

  // The forms whose `formdata` event is running, so a listener cannot build a
  // second entry list for the same form while the first one is dispatched.
  var FIRING_FORM = new WeakSet();

  // The value of a form control, as the entry list keeps it.
  function controlValue(control) {
    var value = control.value;
    if (value === undefined || value === null) {
      value = typeof control.getAttribute === 'function'
        ? (control.getAttribute('value') || '') : '';
    }
    return usvString(value);
  }

  // `dirname` adds one entry that names the directionality of its control. It
  // applies to a hidden or text-like input, a submit button and a textarea.
  var DIRNAME_TYPES = {
    hidden: true, text: true, search: true, tel: true, url: true, email: true,
    password: true, submit: true
  };

  function dirnameAttribute(control) {
    if (control === null || control === undefined ||
        typeof control.getAttribute !== 'function') {
      return null;
    }
    var name = control.getAttribute('dirname');
    return name === null || String(name) === '' ? null : String(name);
  }

  function dirnameApplies(control, type) {
    if (dirnameAttribute(control) === null) return false;
    var local = typeof control.localName === 'string' ? control.localName : '';
    if (local === 'textarea') return true;
    return DIRNAME_TYPES[type] === true;
  }

  // The first strong character decides the direction, and a control whose text
  // has none is left-to-right, as the directionality algorithm says.
  function firstStrong(text) {
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if ((code >= 0x0590 && code <= 0x08FF) || (code >= 0xFB1D && code <= 0xFDFF) ||
          (code >= 0xFE70 && code <= 0xFEFF)) {
        return 'rtl';
      }
      if ((code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A) ||
          (code >= 0x00C0 && code <= 0x024F) || (code >= 0x0370 && code <= 0x058F)) {
        return 'ltr';
      }
    }
    return 'ltr';
  }

  // The directionality of a control: its own `dir`, then the `dir` of an
  // ancestor, as the directionality algorithm inherits it. `dir=auto` takes
  // the first strong character of the text of the element that carries it.
  function directionOf(control, text) {
    var node = control;
    for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
      // The document ends the walk: it carries no `dir` attribute.
      if (node.nodeType === 9) break;
      var declared = null;
      try {
        declared = typeof node.getAttribute === 'function' ? node.getAttribute('dir') : null;
      } catch (error) {
        declared = null;
      }
      if (declared !== null) {
        var lowered = String(declared).toLowerCase();
        if (lowered === 'ltr' || lowered === 'rtl') return lowered;
        if (lowered === 'auto') {
          if (node === control) return firstStrong(String(text));
          var own = '';
          try {
            own = node.textContent;
          } catch (error) {
            own = '';
          }
          return firstStrong(String(own === null || own === undefined ? '' : own));
        }
      }
      node = node.parentNode;
    }
    return firstStrong(String(text));
  }

  function appendDirname(entries, control, type, text) {
    if (!dirnameApplies(control, type)) return;
    entries.push([dirnameAttribute(control), directionOf(control, text)]);
  }

  function appendControl(entries, control, form) {
    if (control === null || control === undefined) {
      return;
    }
    // A control that names another form with `form` belongs to that form.
    if (form !== undefined && form !== null) {
      var owner = control.form;
      if (owner !== undefined && owner !== null && owner !== form) {
        return;
      }
    }
    var name = control.name;
    if ((name === undefined || name === null || String(name) === '') &&
        typeof control.getAttribute === 'function') {
      name = control.getAttribute('name');
    }
    if (name === undefined || name === null || String(name) === '' || control.disabled === true) {
      return;
    }
    if (String(name) === '_charset_') {
      entries.push(['_charset_', 'UTF-8']);
      return;
    }
    var type = control.type;
    if (type === undefined || type === null) {
      type = typeof control.getAttribute === 'function'
        ? control.getAttribute('type') : '';
    }
    type = String(type || '').toLowerCase();
    // The default type of a `button` is `submit`.
    if (type === '' && typeof control.nodeName === 'string' &&
        control.nodeName.toLowerCase() === 'button') {
      type = 'submit';
    }
    if (type === 'submit' || type === 'button' || type === 'image' || type === 'reset') {
      return;
    }
    if (type === 'checkbox' || type === 'radio') {
      if (control.checked === true) {
        entries.push([String(name),
                    String(control.value === undefined ? 'on' : control.value)]);
      }
      return;
    }
    if (type === 'file') {
      var files = control.files;
      if (files === null || files === undefined || files.length === 0) {
        if (typeof File !== 'undefined') {
          entries.push([String(name), new File([], '', { type: 'application/octet-stream' })]);
        }
        return;
      }
      for (var file = 0; file < files.length; file++) {
        entries.push([String(name), files[file]]);
      }
      return;
    }
    if (type === 'select-multiple') {
      var options = control.options;
      if (options !== null && options !== undefined) {
        for (var option = 0; option < options.length; option++) {
          if (options[option].selected === true) {
            entries.push([String(name), String(options[option].value)]);
          }
        }
      }
      return;
    }
    var text = controlValue(control);
    entries.push([String(name), text]);
    appendDirname(entries, control, type, text);
  }

  // The entries a submit button contributes. An image button sends its two
  // coordinates at the default origin, as an unactivated click does: the names
  // carry the name of the button and a dot, or just the axis when it has none.
  function submitterEntriesFor(submitter) {
    var raw = submitter.name;
    var name = raw === undefined || raw === null ? '' : String(raw);
    var kind = String(submitter.type === undefined || submitter.type === null
      ? '' : submitter.type).toLowerCase();
    if (kind === 'image') {
      var prefix = name === '' ? '' : name + '.';
      return [[prefix + 'x', '0'], [prefix + 'y', '0']];
    }
    if (name === '') {
      return [];
    }
    return [[name, controlValue(submitter)]];
  }

  // A `FormData` built from a form takes no filename in `append` or `set`.
  var FORM_BUILT = new WeakSet();

  function FormData(form, submitter) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'FormData': use 'new'");
    }
    if (arguments.length > 0 && form !== undefined &&
        (form === null || (typeof form !== 'object' && typeof form !== 'function'))) {
      throw new TypeError("Failed to construct 'FormData': the form is not an element");
    }
    if (form !== undefined && form !== null && FIRING_FORM.has(form)) {
      throw invalidState("Failed to construct 'FormData': a formdata event is already running");
    }
    var entries = [];
    var controls = [];
    if (form !== undefined && form !== null) {
      // `form.elements` also holds a control outside the form that names it
      // through its `form` attribute, which a descendant query misses.
      var found = form.elements !== undefined && form.elements !== null
        ? form.elements
        : (typeof form.querySelectorAll === 'function'
          ? form.querySelectorAll('input, select, textarea, button')
          : null);
      if (found !== null && found !== undefined) {
        for (var index = 0; index < found.length; index++) {
          var tag = String(found[index].nodeName === undefined
            ? '' : found[index].nodeName).toUpperCase();
          if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
            controls.push(found[index]);
          }
        }
      }
    }
    var submitterEntries = null;
    if (submitter !== undefined && submitter !== null) {
      var owner = submitter.form;
      var owned;
      if (owner === undefined || owner === null) {
        // A submit button that names the form from outside it owns it too.
        var named = typeof submitter.getAttribute === 'function'
          ? submitter.getAttribute('form') : null;
        if (typeof named === 'string' && form !== undefined && form !== null) {
          owned = form.id === named ||
            (typeof form.getAttribute === 'function' && form.getAttribute('id') === named);
        } else {
          owned = form !== undefined && form !== null &&
            typeof form.contains === 'function' && form.contains(submitter);
        }
      } else {
        owned = owner === form;
      }
      if (owned !== true) {
        throw notFound("Failed to construct 'FormData': the submitter is not owned by the form");
      }
      var kind = String(submitter.type === undefined || submitter.type === null
        ? '' : submitter.type).toLowerCase();
      // A `button` with no type attribute is a submit button.
      if (kind === '' && typeof submitter.nodeName === 'string' &&
          submitter.nodeName.toLowerCase() === 'button') {
        kind = 'submit';
      }
      if (kind !== 'submit' && kind !== 'image') {
        throw new TypeError("Failed to construct 'FormData': the submitter is not a submit button");
      }
      submitterEntries = submitterEntriesFor(submitter);
    }
    for (var index = 0; index < controls.length; index++) {
      if (submitterEntries !== null && submitterEntries.length > 0 &&
          controls[index] === submitter) {
        for (var position = 0; position < submitterEntries.length; position++) {
          entries.push(submitterEntries[position]);
        }
        if (submitterEntries[0][0] === String(submitter.name)) {
          appendDirname(entries, submitter, 'submit', controlValue(submitter));
        }
        submitterEntries = null;
      }
      appendControl(entries, controls[index], form);
    }
    // A button that names the form from outside it comes before the controls.
    if (submitterEntries !== null && submitterEntries.length > 0) {
      for (var before = submitterEntries.length - 1; before >= 0; before--) {
        entries.unshift(submitterEntries[before]);
      }
      if (submitterEntries[0][0] === String(submitter.name)) {
        appendDirname(entries, submitter, 'submit', controlValue(submitter));
      }
    }
    ENTRIES.set(this, entries);
    if (form !== undefined && form !== null) {
      FORM_BUILT.add(this);
      // The event gets a FormData of its own that starts with these entries.
      // Entries a listener adds during the event join the constructed data;
      // the event object and the constructed object stay different, so a later
      // change to the event object does not change the constructed data.
      var eventData = copyOf(entries);
      fireFormData(form, eventData);
      var collected = entriesOf(eventData);
      var finished = [];
      for (var index = 0; index < collected.length; index++) {
        finished.push([collected[index][0], collected[index][1]]);
      }
      ENTRIES.set(this, finished);
    }
  }

  // A FormData that shares the entries of `entries` as a copy of each pair.
  function copyOf(entries) {
    var copy = Object.create(FormData.prototype);
    var list = [];
    for (var index = 0; index < entries.length; index++) {
      list.push([entries[index][0], entries[index][1]]);
    }
    ENTRIES.set(copy, list);
    return copy;
  }

  // The `formdata` event. `FormDataEvent` and `Event` are installed after this
  // module, so the call reads them when a page constructs the data.
  function fireFormData(form, data) {
    if (typeof globalThis.FormDataEvent !== 'function' ||
        typeof form.dispatchEvent !== 'function') {
      return;
    }
    FIRING_FORM.add(form);
    try {
      form.dispatchEvent(new globalThis.FormDataEvent('formdata', {
        formData: data, bubbles: true, cancelable: false
      }));
    } finally {
      FIRING_FORM.delete(form);
    }
  }

  // The submission algorithm. A submission builds the entry list, then sends
  // it to the address of the form. The engine has no navigation for `_self`
  // yet, so the realm does what it can: a GET submission with a frame target
  // navigates that frame through the host loader, and one with `_blank` asks
  // the host for a window. A POST body, and a navigation of the page itself,
  // wait for the host.
  function submitterAttribute(submitter, name) {
    if (submitter === null || submitter === undefined ||
        typeof submitter.getAttribute !== 'function') return null;
    var value = submitter.getAttribute(name);
    return value === null ? null : String(value);
  }

  function submissionMethod(form, submitter) {
    var override = submitterAttribute(submitter, 'formmethod');
    var text = override !== null
      ? override
      : String(form.method === undefined || form.method === null ? 'get' : form.method);
    text = text.toLowerCase();
    return text === 'post' || text === 'dialog' ? text : 'get';
  }

  function submissionTarget(form, submitter) {
    var override = submitterAttribute(submitter, 'formtarget');
    if (override !== null) return override;
    return String(form.target === undefined || form.target === null ? '' : form.target);
  }

  // The address of a submission, as the page writes it. A relative action
  // stays relative, so the frame loader resolves it against the address of the
  // page, as a browser does. A missing or empty action is the document itself.
  function submissionAddress(form, submitter) {
    var attribute = submitterAttribute(submitter, 'formaction');
    if (attribute === null && typeof form.getAttribute === 'function') {
      attribute = form.getAttribute('action');
      if (attribute !== null) attribute = String(attribute);
    }
    if (attribute !== null && attribute !== '') return attribute;
    var document = form.ownerDocument;
    var url = document === null || document === undefined ? null : document.URL;
    return String(url === undefined || url === null ? '' : url);
  }

  // A window needs an absolute address. A relative action resolves against the
  // base URL of the document, while an empty or missing action is already the
  // absolute URL of the document from `submissionAddress`.
  function absoluteAddress(form, url) {
    var document = form.ownerDocument;
    var base = document === null || document === undefined ? null : document.baseURI;
    if (typeof base !== 'string' || base === '') {
      base = document === null || document === undefined ? null : document.URL;
    }
    if (typeof base !== 'string' || base === '') return url;
    try {
      return new URL(url, base).href;
    } catch (error) {
      return url;
    }
  }

  // One component of a urlencoded body. A space is a `+`, as the encoding says.
  function encodeComponent(text) {
    return encodeURIComponent(String(text)).replace(/%20/g, '+');
  }

  // A file entry travels as its name in the urlencoded form.
  function entryText(value) {
    if (value !== null && typeof value === 'object' &&
        typeof value.name === 'string' && typeof value.size === 'number') {
      return String(value.name);
    }
    return String(value);
  }

  function queryOf(data) {
    var parts = [];
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      parts.push(encodeComponent(step.value[0]) + '=' + encodeComponent(entryText(step.value[1])));
    }
    return parts.join('&');
  }

  // The query goes before the fragment, and joins the query of the action.
  // A GET submission replaces the query of the action URL with the entry list,
  // even when the action URL already carries a query.
  function withQuery(address, query) {
    var hash = address.indexOf('#');
    var fragment = hash < 0 ? '' : address.slice(hash);
    var base = hash < 0 ? address : address.slice(0, hash);
    var question = base.indexOf('?');
    if (question >= 0) base = base.slice(0, question);
    return base + '?' + query + fragment;
  }

  // The encoding a submission declares. A form with no attribute answers
  // `application/x-www-form-urlencoded`, which is also the default of the IDL
  // attribute, so the entry list below is always urlencoded.
  function enctypeOf(form) {
    var value = form.enctype;
    return typeof value === 'string' && value !== ''
      ? value : 'application/x-www-form-urlencoded';
  }

  // A submission the realm cannot perform alone reaches the host through this
  // hook. A host with no navigation refuses, and the realm keeps the fallbacks.
  function submitToHost(form, data, method, target, url) {
    if (typeof globalThis.__zipFormSubmitRequest !== 'function') return false;
    return globalThis.__zipFormSubmitRequest(
      absoluteAddress(form, url), method, target, enctypeOf(form), queryOf(data)) === true;
  }

  function formNavigationWindow(target) {
    if (target === '' || target === '_self' || target === '_top' ||
        target === '_parent' || target === '_blank') {
      return globalThis;
    }
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return null;
    }
    var frames = document_.querySelectorAll('iframe,frame');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index];
      var name = typeof frame.getAttribute === 'function'
        ? frame.getAttribute('name') : null;
      if (name !== null && String(name) === target &&
          frame.contentWindow !== null && frame.contentWindow !== undefined) {
        return frame.contentWindow;
      }
    }
    return null;
  }

  // The referrer that a form submission sends, as the policy of the form's
  // document gives it.
  function submissionReferrer(form, address) {
    var document_ = form.ownerDocument;
    var page = '';
    if (document_ && typeof document_.URL === 'string' &&
        document_.URL !== '' && document_.URL !== 'about:blank' &&
        document_.URL !== 'about:srcdoc') {
      page = document_.URL;
    }
    if (page === '' && typeof globalThis.location === 'object' &&
        globalThis.location !== null &&
        typeof globalThis.location.href === 'string' &&
        globalThis.location.href !== 'about:blank' &&
        globalThis.location.href !== 'about:srcdoc') {
      page = globalThis.location.href;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try { policy = String(globalThis.__zipReferrerPolicyOf(form) || ''); } catch (error) {}
    }
    if (page !== '' && typeof globalThis.__zipReferrerFor === 'function') {
      return String(globalThis.__zipReferrerFor(
        page, policy === '' ? 'strict-origin-when-cross-origin' : policy, address) || '');
    }
    return '';
  }

  // A submission whose target names no frame opens a new top-level window of
  // that name, as a browser does, with the referrer of the form's document.
  function openNamedTarget(form, target, address) {
    if (target === '' || target === '_self' || target === '_parent' ||
        target === '_top' || target === '_blank') {
      return false;
    }
    var topWindow = globalThis.top || globalThis;
    if (topWindow !== globalThis &&
        typeof topWindow.__zipNavigateFrame === 'function' &&
        topWindow.__zipNavigateFrame(target, address) === true) {
      return true;
    }
    if (typeof topWindow.__zipOpenFormTarget !== 'function') {
      return false;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try { policy = String(globalThis.__zipReferrerPolicyOf(form) || ''); } catch (error) {}
    }
    var referrer = submissionReferrer(form, address);
    return topWindow.__zipOpenFormTarget(
      target, address, referrer, policy) !== null;
  }

  function submitForm(form, submitter) {
    if (form === null || form === undefined) return;
    var data = new FormData(form, submitter);
    var method = submissionMethod(form, submitter);
    // A dialog submission closes a dialog, which belongs to the host.
    if (method === 'dialog') return;
    var target = submissionTarget(form, submitter);
    var address = submissionAddress(form, submitter);
    var query = queryOf(data);
    var url;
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
    var actionAttribute = submitterAttribute(submitter, 'formaction');
    if (actionAttribute === null && typeof form.getAttribute === 'function') {
      actionAttribute = form.getAttribute('action');
    }
    var replace = method === 'get' &&
      (actionAttribute === null || String(actionAttribute) === '');
    var navigationWindow = formNavigationWindow(target);
    if (navigationWindow !== null && navigationWindow !== undefined &&
        typeof navigationWindow.__zipNavigationNavigate === 'function') {
      var sourceElement = submitter !== null && submitter !== undefined
        ? submitter : form;
      navigationWindow.__zipNavigationNavigate(
        absoluteAddress(form, url), {
          type: replace ? 'replace' : 'push',
          replace: replace,
          crossDocument: true,
          userInitiated: globalThis.__zipUserInitiatedClick === true,
          sourceElement: sourceElement,
          formData: method === 'post' ? data : null
        });
      return;
    }
    var hostTarget = target === '' || target === '_self' ||
      target === '_parent' || target === '_top';
    // A `POST` carries a body the frame loader cannot send, and a navigation of
    // the page itself needs the engine, so both ask the host first.
    if (method === 'post' || hostTarget) {
      if (submitToHost(form, data, method, target, url)) return;
      if (method === 'post') return;
    }
    if (target === '_blank') {
      if (typeof globalThis.open === 'function') {
        globalThis.open(absoluteAddress(form, url), '_blank');
      }
      return;
    }
    if (!hostTarget && typeof globalThis.__zipNavigateFrame === 'function' &&
        globalThis.__zipNavigateFrame(target, url) === true) {
      return;
    }
    if (openNamedTarget(form, target, absoluteAddress(form, url))) {
      return;
    }
    // `_self`, `_parent` and `_top` need the navigation of the host.
  }

  globalThis.__zipFormSubmit = function (form, submitter) {
    submitForm(form, submitter === undefined ? null : submitter);
  };

  FormData.prototype.append = function append(name, value) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'append': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    entriesOf(this).push([usvString(name),
                          entryValue(value, filename, FORM_BUILT.has(this))]);
  };

  FormData.prototype.delete = function remove(name) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'delete': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = entries.length - 1; index >= 0; index--) {
      if (entries[index][0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.get = function get(name) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'get': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      if (entries[index][0] === wanted) {
        return entries[index][1];
      }
    }
    return null;
  };

  FormData.prototype.getAll = function getAll(name) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'getAll': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    var values = [];
    for (var index = 0; index < entries.length; index++) {
      if (entries[index][0] === wanted) {
        values.push(entries[index][1]);
      }
    }
    return values;
  };

  FormData.prototype.has = function has(name) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'has': 1 argument required");
    }
    return this.get(name) !== null;
  };

  FormData.prototype.set = function set(name, value) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'set': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    var wanted = usvString(name);
    var next = entryValue(value, filename, FORM_BUILT.has(this));
    var entries = entriesOf(this);
    var first = -1;
    for (var index = 0; index < entries.length; index++) {
      if (entries[index][0] === wanted) {
        if (first < 0) {
          first = index;
        }
      }
    }
    if (first < 0) {
      entries.push([wanted, next]);
      return;
    }
    entries[first][1] = next;
    for (index = entries.length - 1; index > first; index--) {
      if (entries[index][0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.entries = function entries() {
    var list = entriesOf(this);
    var index = 0;
    return {
      next: function () {
        if (index >= list.length) {
          return { done: true, value: undefined };
        }
        var entry = list[index++];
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

  FormData.prototype.forEach = function forEach(callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to execute 'forEach': the callback is not a function");
    }
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      callback.call(thisArg, entries[index][1], entries[index][0], this);
    }
  };

  Object.defineProperty(FormData.prototype, Symbol.iterator, {
    value: FormData.prototype.entries, configurable: true, writable: true
  });
  Object.defineProperty(FormData.prototype, Symbol.toStringTag, {
    value: 'FormData', configurable: true
  });
  globalThis.FormData = FormData;

  // `FormDataEvent` is an `Event` with one extra member. `Event` is installed
  // after this module in a realm, so the constructor reads it when a page makes
  // the event, not when the realm opens.
  function FormDataEvent(type, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'FormDataEvent': use 'new'");
    }
    if (arguments.length < 2 || init === null || typeof init !== 'object') {
      throw new TypeError("Failed to construct 'FormDataEvent': a dictionary is required");
    }
    if (init.formData === null || init.formData === undefined ||
        !(init.formData instanceof FormData)) {
      throw new TypeError("Failed to construct 'FormDataEvent': formData is not a FormData");
    }
    if (Object.getPrototypeOf(FormDataEvent.prototype) !== Event.prototype) {
      Object.setPrototypeOf(FormDataEvent.prototype, Event.prototype);
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, 'formData', {
      value: init.formData, enumerable: true, configurable: true
    });
    return event;
  }
  Object.defineProperty(FormDataEvent.prototype, Symbol.toStringTag, {
    value: 'FormDataEvent', configurable: true
  });
  globalThis.FormDataEvent = FormDataEvent;
})();
"#;

/// Runs `__zipFormSubmitRequest`: notes a form submission for the host.
///
/// The realm has built the entry list and the absolute address. The host
/// answers whether it took the submission, so the realm can fall back to the
/// frame it can navigate itself.
fn form_submit_request(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let method = arguments.get(1).to_rust_string_lossy(scope);
    let target = arguments.get(2).to_rust_string_lossy(scope);
    let enctype = arguments.get(3).to_rust_string_lossy(scope);
    let body = arguments.get(4).to_rust_string_lossy(scope);
    let taken = crate::window::with_host(
        |host| host.submit_form(&url, &method, &target, &enctype, &body),
        false,
    );
    return_value.set(v8::Boolean::new(scope, taken).into());
}

/// Installs `FormData` and `FormDataEvent` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipFormSubmitRequest", form_submit_request);
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the form data classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the form data classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the form data classes"))?;
    Ok(())
}
