//! `FormData` and `FormDataEvent`.
//!
//! The feature-module contract is in [`super`]. A `FormData` is an ordered
//! entry list; a form constructor copies the successful controls it can read
//! through the element wrappers. `FormDataEvent` carries that list, as the
//! form submission algorithm does.

use crate::ScriptError;
use crate::bindings::{error, string};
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

  function directionOf(control, text) {
    var declared = typeof control.getAttribute === 'function'
      ? control.getAttribute('dir') : null;
    if (declared !== null) {
      var lowered = String(declared).toLowerCase();
      if (lowered === 'ltr' || lowered === 'rtl') return lowered;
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

  // The entry a submit button contributes. An image button sends one
  // coordinate pair at the default origin, as an unactivated click does.
  function submitterEntryFor(submitter) {
    var name = submitter.name;
    if (name === undefined || name === null || String(name) === '') {
      return null;
    }
    var kind = String(submitter.type === undefined || submitter.type === null
      ? '' : submitter.type).toLowerCase();
    if (kind === 'image') {
      return [String(name) + '.x', '0'];
    }
    return [String(name), controlValue(submitter)];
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
    var entries = [];
    var controls = [];
    if (form !== undefined && form !== null) {
      var found = typeof form.querySelectorAll === 'function'
        ? form.querySelectorAll('input, select, textarea, button')
        : form.elements;
      if (found !== null && found !== undefined) {
        for (var index = 0; index < found.length; index++) {
          controls.push(found[index]);
        }
      }
    }
    var entry = null;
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
      entry = submitterEntryFor(submitter);
    }
    for (var index = 0; index < controls.length; index++) {
      if (entry !== null && controls[index] === submitter) {
        entries.push(entry);
        if (entry[0] === String(submitter.name)) {
          appendDirname(entries, submitter, 'submit', controlValue(submitter));
        }
        entry = null;
      }
      appendControl(entries, controls[index], form);
    }
    // A button that names the form from outside it comes before the controls.
    if (entry !== null) {
      entries.unshift(entry);
      if (entry[0] === String(submitter.name)) {
        appendDirname(entries, submitter, 'submit', controlValue(submitter));
      }
    }
    ENTRIES.set(this, entries);
    if (form !== undefined && form !== null) {
      FORM_BUILT.add(this);
      // The event carries a FormData of its own, with the same entries, so a
      // listener that adds one changes the copy and not the constructed data.
      fireFormData(form, copyOf(entries));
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
    form.dispatchEvent(new globalThis.FormDataEvent('formdata', {
      formData: data, bubbles: true, cancelable: false
    }));
  }

  // The prefix that `form.submit()` and `form.requestSubmit()` share with the
  // constructor: build the entry list, then fire `formdata`. The host owns
  // navigation, so a submission stops there.
  globalThis.__zipFormSubmit = function (form) {
    if (form === null || form === undefined) {
      return;
    }
    new FormData(form);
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

/// Installs `FormData` and `FormDataEvent` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the form data classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the form data classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the form data classes"))?;
    Ok(())
}
