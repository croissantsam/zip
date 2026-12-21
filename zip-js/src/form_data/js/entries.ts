  var ENTRIES = new WeakMap<object, FormEntry[]>();

  function entriesOf(object: object): FormEntry[] {
    var entries = ENTRIES.get(object);
    if (entries === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return entries;
  }

  // A name and a string value are `USVString`s, so an unpaired surrogate
  // becomes U+FFFD before the entry keeps it.
  function usvString(value: unknown): string {
    // A DOM string keeps a lone surrogate as a private-use code point outside
    // plane 0; a USVString turns it into the replacement character.
    var text = String(value).replace(/[\u{f0000}-\u{f07ff}]/gu, '\ufffd');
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
  function fileFrom(blob: Blob & { lastModified?: unknown }, name: string): File {
    var type = typeof blob.type === 'string' ? blob.type : '';
    var lastModified = typeof blob.lastModified === 'number'
      ? blob.lastModified : Date.now();
    return new File([blob], name, { type: type, lastModified: lastModified });
  }

  function entryValue(value: unknown, filename: unknown, fromForm: boolean): unknown {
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

  function notFound(message: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'NotFoundError');
    }
    return new TypeError(message);
  }

  function invalidState(message: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'InvalidStateError');
    }
    return new TypeError(message);
  }

  // The forms whose `formdata` event is running, so a listener cannot build a
  // second entry list for the same form while the first one is dispatched.
  var FIRING_FORM = new WeakSet<object>();

  // The value of a form control, as the entry list keeps it.
  function controlValue(control: FormControlLike): string {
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

  function dirnameAttribute(control: FormControlLike | null | undefined): string | null {
    if (control === null || control === undefined ||
        typeof control.getAttribute !== 'function') {
      return null;
    }
    var name = control.getAttribute('dirname');
    return name === null || String(name) === '' ? null : String(name);
  }

  function dirnameApplies(control: FormControlLike, type: string): boolean {
    if (dirnameAttribute(control) === null) return false;
    var local = typeof control.localName === 'string' ? control.localName : '';
    if (local === 'textarea') return true;
    return (DIRNAME_TYPES as Record<string, boolean>)[type] === true;
  }

  // The first strong character decides the direction, and a control whose text
  // has none is left-to-right, as the directionality algorithm says.
  function firstStrong(text: string): string {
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
  function directionOf(control: FormControlLike, text: unknown): string {
    var node: FormControlLike | null | undefined = control;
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
          var own: string | null | undefined = '';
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

  function appendDirname(entries: FormEntry[], control: FormControlLike, type: string, text: string): void {
    if (!dirnameApplies(control, type)) return;
    entries.push([dirnameAttribute(control)!, directionOf(control, text)]);
  }

  function asciiLowerText(text: unknown): string {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  function wrapTextareaValue(control: FormControlLike, text: string): string {
    if (control === null || control === undefined || typeof control.getAttribute !== 'function') {
      return text;
    }
    var wrap = control.getAttribute('wrap');
    if (wrap === null || asciiLowerText(String(wrap)) !== 'hard') return text;
    var colsText = control.getAttribute('cols');
    var cols = colsText === null ? 20 : Number(String(colsText).trim());
    if (!(cols > 0)) cols = 20;
    var lines = String(text).split(/\r\n?|\n/);
    var out: string[] = [];
    for (var index = 0; index < lines.length; index++) {
      var line = lines[index]!;
      if (line.length <= cols) {
        out.push(line);
        continue;
      }
      while (line.length > cols) {
        out.push(line.slice(0, cols));
        line = line.slice(cols);
      }
      out.push(line);
    }
    return out.join('\r\n');
  }

  function appendControl(entries: FormEntry[], control: FormControlLike | null | undefined, form: FormControlLike | null | undefined, charset: unknown): void {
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
      name = control.getAttribute('name') as string | null | undefined;
    }
    if (name === undefined || name === null || String(name) === '' || control.disabled === true) {
      return;
    }
    name = usvString(name);
    var type = control.type;
    if (type === undefined || type === null) {
      type = (typeof control.getAttribute === 'function'
        ? control.getAttribute('type') : '') as string | null | undefined;
    }
    type = String(type || '').toLowerCase();
    // The default type of a `button` is `submit`.
    if (type === '' && typeof control.nodeName === 'string' &&
        control.nodeName.toLowerCase() === 'button') {
      type = 'submit';
    }
    var loweredName = String(name).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
    if (type === 'hidden' && loweredName === '_charset_') {
      var explicit = typeof control.getAttribute === 'function'
        ? control.getAttribute('value') : null;
      if (explicit === null) {
        entries.push([String(name), charset === undefined || charset === null ? 'UTF-8' : String(charset)]);
        return;
      }
    }
    if (type === 'submit' || type === 'button' || type === 'image' || type === 'reset') {
      return;
    }
    if (type === 'checkbox' || type === 'radio') {
      if (control.checked === true) {
        entries.push([String(name),
                    usvString(control.value === undefined ? 'on' : control.value)]);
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
        entries.push([String(name), (files as FileListLike)[file]]);
      }
      return;
    }
    if (type === 'select-multiple') {
      var options = control.options;
      if (options !== null && options !== undefined) {
        for (var option = 0; option < options.length; option++) {
          var selectOption = options[option]!;
          if (selectOption.selected === true) {
            entries.push([String(name), usvString(selectOption.value)]);
          }
        }
      }
      return;
    }
    var text = controlValue(control);
    if (typeof control.localName === 'string' && control.localName.toLowerCase() === 'textarea') {
      text = wrapTextareaValue(control, text);
    }
    entries.push([String(name), text]);
    appendDirname(entries, control, type, text);
  }

  // The entries a submit button contributes. An image button sends its two
  // coordinates at the default origin, as an unactivated click does: the names
  // carry the name of the button and a dot, or just the axis when it has none.
  function submitterEntriesFor(submitter: FormControlLike): FormEntry[] {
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
  var FORM_BUILT = new WeakSet<object>();

