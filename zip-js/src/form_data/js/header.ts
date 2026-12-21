(function () {
  'use strict';

  if ((globalThis.__zipFormDataClasses as unknown as boolean) === true) {
    return;
  }
  (globalThis as unknown as { __zipFormDataClasses: boolean }).__zipFormDataClasses = true;

  interface FormOption {
    selected?: boolean;
    value?: unknown;
  }
  interface FileListLike {
    length: number;
    [index: number]: unknown;
  }
  interface FormOwnerDocument {
    URL?: string;
    baseURI?: string;
    characterSet?: string;
  }
  interface FormControlLike {
    value?: unknown;
    checked?: boolean;
    disabled?: boolean;
    name?: string | null;
    type?: string | null;
    localName?: string | null;
    nodeName?: string | null;
    textContent?: string | null;
    nodeType?: number;
    parentNode?: FormControlLike | null;
    getAttribute?: (name: string) => unknown;
    form?: FormControlLike | null;
    files?: FileListLike | null;
    options?: FormOption[] | ArrayLike<FormOption> | null;
    selected?: boolean;
    elements?: ArrayLike<FormControlLike> | null;
    querySelectorAll?: (selector: string) => ArrayLike<FormControlLike> | null;
    contains?: (node: unknown) => boolean;
    id?: string;
    dispatchEvent?: (event: unknown) => boolean;
    ownerDocument?: FormOwnerDocument | null;
    acceptCharset?: string;
    enctype?: string;
    method?: string | null;
    target?: string | null;
  }
  type FormEntry = [string, unknown];
  interface FormEntryIterator {
    next(): { done: boolean; value: FormEntry };
  }
  interface FormDataLike {
    entries(): FormEntryIterator;
    get(name: string): unknown;
    append(name: unknown, value: unknown): void;
  }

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
    var lastModified = typeof blob.lastModified === 'number' ? blob.lastModified : Date.now();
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
        throw new TypeError('Failed to execute: a form-built FormData takes no filename');
      }
      return fileFrom(value, usvString(filename));
    }
    if (filename !== undefined) {
      throw new TypeError('Failed to execute: a filename needs a Blob value');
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
      value = typeof control.getAttribute === 'function' ? control.getAttribute('value') || '' : '';
    }
    return usvString(value);
  }

  // `dirname` adds one entry that names the directionality of its control. It
  // applies to a hidden or text-like input, a submit button and a textarea.
  var DIRNAME_TYPES = {
    hidden: true,
    text: true,
    search: true,
    tel: true,
    url: true,
    email: true,
    password: true,
    submit: true,
  };

  function dirnameAttribute(control: FormControlLike | null | undefined): string | null {
    if (control === null || control === undefined || typeof control.getAttribute !== 'function') {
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
      if (
        (code >= 0x0590 && code <= 0x08ff) ||
        (code >= 0xfb1d && code <= 0xfdff) ||
        (code >= 0xfe70 && code <= 0xfeff)
      ) {
        return 'rtl';
      }
      if (
        (code >= 0x41 && code <= 0x5a) ||
        (code >= 0x61 && code <= 0x7a) ||
        (code >= 0x00c0 && code <= 0x024f) ||
        (code >= 0x0370 && code <= 0x058f)
      ) {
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

  function appendDirname(
    entries: FormEntry[],
    control: FormControlLike,
    type: string,
    text: string,
  ): void {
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

  function appendControl(
    entries: FormEntry[],
    control: FormControlLike | null | undefined,
    form: FormControlLike | null | undefined,
    charset: unknown,
  ): void {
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
    if (
      (name === undefined || name === null || String(name) === '') &&
      typeof control.getAttribute === 'function'
    ) {
      name = control.getAttribute('name') as string | null | undefined;
    }
    if (name === undefined || name === null || String(name) === '' || control.disabled === true) {
      return;
    }
    name = usvString(name);
    var type = control.type;
    if (type === undefined || type === null) {
      type = (typeof control.getAttribute === 'function' ? control.getAttribute('type') : '') as
        | string
        | null
        | undefined;
    }
    type = String(type || '').toLowerCase();
    // The default type of a `button` is `submit`.
    if (
      type === '' &&
      typeof control.nodeName === 'string' &&
      control.nodeName.toLowerCase() === 'button'
    ) {
      type = 'submit';
    }
    var loweredName = String(name).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
    if (type === 'hidden' && loweredName === '_charset_') {
      var explicit =
        typeof control.getAttribute === 'function' ? control.getAttribute('value') : null;
      if (explicit === null) {
        entries.push([
          String(name),
          charset === undefined || charset === null ? 'UTF-8' : String(charset),
        ]);
        return;
      }
    }
    if (type === 'submit' || type === 'button' || type === 'image' || type === 'reset') {
      return;
    }
    if (type === 'checkbox' || type === 'radio') {
      if (control.checked === true) {
        entries.push([String(name), usvString(control.value === undefined ? 'on' : control.value)]);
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
    var kind = String(
      submitter.type === undefined || submitter.type === null ? '' : submitter.type,
    ).toLowerCase();
    if (kind === 'image') {
      var prefix = name === '' ? '' : name + '.';
      return [
        [prefix + 'x', '0'],
        [prefix + 'y', '0'],
      ];
    }
    if (name === '') {
      return [];
    }
    return [[name, controlValue(submitter)]];
  }

  // A `FormData` built from a form takes no filename in `append` or `set`.
  var FORM_BUILT = new WeakSet<object>();

  function FormData(
    this: object,
    form: FormControlLike | null | undefined,
    submitter: FormControlLike | null | undefined,
  ) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'FormData': use 'new'");
    }
    if (
      arguments.length > 0 &&
      form !== undefined &&
      (form === null || (typeof form !== 'object' && typeof form !== 'function'))
    ) {
      throw new TypeError("Failed to construct 'FormData': the form is not an element");
    }
    if (form !== undefined && form !== null && FIRING_FORM.has(form)) {
      throw invalidState("Failed to construct 'FormData': a formdata event is already running");
    }
    var encoding =
      arguments.length > 2 && typeof arguments[2] === 'string' ? arguments[2] : 'UTF-8';
    var entries: FormEntry[] = [];
    var controls: FormControlLike[] = [];
    if (form !== undefined && form !== null) {
      // `form.elements` also holds a control outside the form that names it
      // through its `form` attribute, which a descendant query misses.
      var found: ArrayLike<FormControlLike> | null | undefined =
        form.elements !== undefined && form.elements !== null
          ? form.elements
          : typeof form.querySelectorAll === 'function'
            ? form.querySelectorAll('input, select, textarea, button')
            : null;
      if (found !== null && found !== undefined) {
        for (var index = 0; index < found.length; index++) {
          var foundControl = found[index]!;
          var tag = String(
            foundControl.nodeName === undefined ? '' : foundControl.nodeName,
          ).toUpperCase();
          if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
            controls.push(foundControl);
          }
        }
      }
    }
    var submitterEntries: FormEntry[] | null = null;
    if (submitter !== undefined && submitter !== null) {
      var owner = submitter.form;
      var owned: boolean | undefined;
      if (owner === undefined || owner === null) {
        // A submit button that names the form from outside it owns it too.
        var named =
          typeof submitter.getAttribute === 'function' ? submitter.getAttribute('form') : null;
        if (typeof named === 'string' && form !== undefined && form !== null) {
          owned =
            form.id === named ||
            (typeof form.getAttribute === 'function' && form.getAttribute('id') === named);
        } else {
          owned =
            form !== undefined &&
            form !== null &&
            typeof form.contains === 'function' &&
            form.contains(submitter);
        }
      } else {
        owned = owner === form;
      }
      if (owned !== true) {
        throw notFound("Failed to construct 'FormData': the submitter is not owned by the form");
      }
      var kind = String(
        submitter.type === undefined || submitter.type === null ? '' : submitter.type,
      ).toLowerCase();
      // A `button` with no type attribute is a submit button.
      if (
        kind === '' &&
        typeof submitter.nodeName === 'string' &&
        submitter.nodeName.toLowerCase() === 'button'
      ) {
        kind = 'submit';
      }
      if (kind !== 'submit' && kind !== 'image') {
        throw new TypeError("Failed to construct 'FormData': the submitter is not a submit button");
      }
      submitterEntries = submitterEntriesFor(submitter);
    }
    for (var index = 0; index < controls.length; index++) {
      if (
        submitterEntries !== null &&
        submitterEntries.length > 0 &&
        controls[index] === submitter
      ) {
        for (var position = 0; position < submitterEntries.length; position++) {
          entries.push(submitterEntries[position]!);
        }
        if (submitterEntries[0]![0] === String(submitter!.name)) {
          appendDirname(entries, submitter!, 'submit', controlValue(submitter!));
        }
        submitterEntries = null;
      }
      appendControl(entries, controls[index]!, form, encoding);
    }
    // A button that names the form from outside it comes before the controls.
    if (submitterEntries !== null && submitterEntries.length > 0) {
      for (var before = submitterEntries.length - 1; before >= 0; before--) {
        entries.unshift(submitterEntries[before]!);
      }
      if (submitterEntries[0]![0] === String(submitter!.name)) {
        appendDirname(entries, submitter!, 'submit', controlValue(submitter!));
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
      var finished: FormEntry[] = [];
      for (var index = 0; index < collected.length; index++) {
        var collectedEntry = collected[index]!;
        finished.push([collectedEntry[0], collectedEntry[1]]);
      }
      ENTRIES.set(this, finished);
    }
  }

  // A FormData that shares the entries of `entries` as a copy of each pair.
  function copyOf(entries: FormEntry[]): FormDataLike {
    var copy = Object.create(FormData.prototype) as FormDataLike;
    var list: FormEntry[] = [];
    for (var index = 0; index < entries.length; index++) {
      var entry = entries[index]!;
      list.push([entry[0], entry[1]]);
    }
    ENTRIES.set(copy, list);
    return copy;
  }

  // The `formdata` event. `FormDataEvent` and `Event` are installed after this
  // module, so the call reads them when a page constructs the data.
  function fireFormData(form: FormControlLike, data: FormDataLike): void {
    if (
      typeof globalThis.FormDataEvent !== 'function' ||
      typeof form.dispatchEvent !== 'function'
    ) {
      return;
    }
    FIRING_FORM.add(form);
    try {
      form.dispatchEvent!(
        new (globalThis.FormDataEvent as unknown as new (type: string, init: unknown) => unknown)(
          'formdata',
          {
            formData: data,
            bubbles: true,
            cancelable: false,
          },
        ),
      );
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

  function submitterAttribute(
    submitter: FormControlLike | null | undefined,
    name: string,
  ): string | null {
    if (
      submitter === null ||
      submitter === undefined ||
      typeof submitter.getAttribute !== 'function'
    )
      return null;
    var value = submitter.getAttribute(name);
    return value === null ? null : String(value);
  }

  function submissionMethod(
    form: FormControlLike,
    submitter: FormControlLike | null | undefined,
  ): string {
    var override = submitterAttribute(submitter, 'formmethod');
    var text =
      override !== null
        ? override
        : String(form.method === undefined || form.method === null ? 'get' : form.method);
    text = text.toLowerCase();
    return text === 'post' || text === 'dialog' ? text : 'get';
  }

  function submissionTarget(
    form: FormControlLike,
    submitter: FormControlLike | null | undefined,
  ): string {
    var override = submitterAttribute(submitter, 'formtarget');
    if (override !== null) return override;
    return String(form.target === undefined || form.target === null ? '' : form.target);
  }

  // The address of a submission, as the page writes it. A relative action
  // stays relative, so the frame loader resolves it against the address of the
  // page, as a browser does. A missing or empty action is the document itself.
  function submissionAddress(
    form: FormControlLike,
    submitter: FormControlLike | null | undefined,
  ): string {
    var attribute = submitterAttribute(submitter, 'formaction');
    if (attribute === null && typeof form.getAttribute === 'function') {
      attribute = form.getAttribute!('action') as string | null;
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
  function absoluteAddress(form: FormControlLike, url: string): string {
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

  function canonicalEncoding(label: unknown): string {
    var lower = asciiLowerText(String(label).trim());
    if (lower === '' || lower === 'utf-8' || lower === 'utf8' || lower === 'unicode-1-1-utf-8')
      return 'UTF-8';
    if (
      lower === 'iso-8859-1' ||
      lower === 'latin1' ||
      lower === 'iso8859-1' ||
      lower === 'windows-1252' ||
      lower === 'cp1252' ||
      lower === 'us-ascii' ||
      lower === 'ascii'
    )
      return 'windows-1252';
    return String(label).trim();
  }

  function submissionEncoding(form: FormControlLike | null | undefined): string {
    if (form === null || form === undefined) return 'UTF-8';
    var raw = typeof form.acceptCharset === 'string' ? form.acceptCharset : '';
    var labels = raw.split(',');
    for (var index = 0; index < labels.length; index++) {
      var label = labels[index]!;
      if (label.trim() !== '') return canonicalEncoding(label);
    }
    var document_ = form.ownerDocument;
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.characterSet === 'string' &&
      document_.characterSet !== ''
    ) {
      return canonicalEncoding(document_.characterSet);
    }
    return 'UTF-8';
  }

  var CP1252_HIGH: Record<number, number> = {
    0x20ac: 0x80,
    0x201a: 0x82,
    0x0192: 0x83,
    0x201e: 0x84,
    0x2026: 0x85,
    0x2020: 0x86,
    0x2021: 0x87,
    0x02c6: 0x88,
    0x2030: 0x89,
    0x0160: 0x8a,
    0x2039: 0x8b,
    0x0152: 0x8c,
    0x017d: 0x8e,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95,
    0x2013: 0x96,
    0x2014: 0x97,
    0x02dc: 0x98,
    0x2122: 0x99,
    0x0161: 0x9a,
    0x203a: 0x9b,
    0x0153: 0x9c,
    0x017e: 0x9e,
    0x0178: 0x9f,
  };

  function encodingKey(encoding: unknown): string {
    var lower = asciiLowerText(
      String(encoding === undefined || encoding === null ? 'UTF-8' : encoding).trim(),
    );
    if (
      lower === 'windows-1252' ||
      lower === 'iso-8859-1' ||
      lower === 'latin1' ||
      lower === 'cp1252' ||
      lower === 'iso8859-1'
    )
      return 'windows-1252';
    return 'utf-8';
  }

  function normalizeLineEndings(text: unknown): string {
    return String(text).replace(/\r\n|\r|\n/g, '\r\n');
  }

  function utf8Bytes(text: unknown): number[] {
    var value = usvString(text);
    var bytes: number[] = [];
    for (var index = 0; index < value.length; index++) {
      var code = value.codePointAt(index)!;
      if (code > 0xffff) index += 1;
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      } else {
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      }
    }
    return bytes;
  }

  function charsetBytes(text: unknown, encoding: unknown): number[] {
    if (encodingKey(encoding) === 'utf-8') return utf8Bytes(text);
    var value = usvString(text);
    var bytes: number[] = [];
    for (var index = 0; index < value.length; index++) {
      var code = value.codePointAt(index)!;
      if (code > 0xffff) index += 1;
      var byte = null;
      if (code <= 0xff) byte = code;
      else if (CP1252_HIGH[code] !== undefined) byte = CP1252_HIGH[code]!;
      if (byte === null) {
        var reference = '&#' + code + ';';
        for (var at = 0; at < reference.length; at++) {
          bytes.push(reference.charCodeAt(at));
        }
      } else {
        bytes.push(byte);
      }
    }
    return bytes;
  }

  function binaryString(bytes: number[]): string {
    var out = '';
    for (var index = 0; index < bytes.length; index += 0x2000) {
      var chunk = bytes.slice(index, Math.min(index + 0x2000, bytes.length));
      out += String.fromCharCode.apply(null, chunk);
    }
    return out;
  }

  // One component of a urlencoded body. A space is a `+`, as the encoding says.
  function encodeComponent(text: unknown, encoding: unknown): string {
    var bytes = charsetBytes(normalizeLineEndings(String(text)), encoding);
    var out = '';
    for (var index = 0; index < bytes.length; index++) {
      var byte = bytes[index]!;
      if (byte === 0x20) {
        out += '+';
      } else if (
        (byte >= 0x30 && byte <= 0x39) ||
        (byte >= 0x41 && byte <= 0x5a) ||
        (byte >= 0x61 && byte <= 0x7a) ||
        byte === 0x2a ||
        byte === 0x2d ||
        byte === 0x2e ||
        byte === 0x5f
      ) {
        out += String.fromCharCode(byte);
      } else {
        out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
      }
    }
    return out;
  }

  // A file entry travels as its name in the urlencoded form.
  function entryText(value: unknown): string {
    if (
      value !== null &&
      typeof value === 'object' &&
      typeof (value as { name?: unknown }).name === 'string' &&
      typeof (value as { size?: unknown }).size === 'number'
    ) {
      return String((value as { name?: unknown }).name);
    }
    return String(value);
  }

  function queryOf(data: FormDataLike, encoding: unknown): string {
    var parts: string[] = [];
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      parts.push(
        encodeComponent(step.value[0], encoding) +
          '=' +
          encodeComponent(entryText(step.value[1]), encoding),
      );
    }
    return parts.join('&');
  }

  function normalizeEntryText(value: unknown): string {
    if (
      value !== null &&
      typeof value === 'object' &&
      typeof (value as { name?: unknown }).name === 'string' &&
      typeof (value as { size?: unknown }).size === 'number'
    ) {
      return normalizeLineEndings(String((value as { name?: unknown }).name));
    }
    return normalizeLineEndings(String(value));
  }

  function escapeMultipartName(text: unknown, normalize: boolean): string {
    var value = normalize ? normalizeLineEndings(String(text)) : String(text);
    return value.replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
  }

  function multipartBody(
    data: FormDataLike,
    encoding: unknown,
  ): { contentType: string; body: string } {
    var boundary = '----ZipFormBoundary7MA4YWxkTrZu0gW';
    var bytes: number[] = [];
    function pushText(text: unknown): void {
      var encoded = charsetBytes(String(text), encoding);
      for (var at = 0; at < encoded.length; at++) bytes.push(encoded[at]!);
    }
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      var name = step.value[0];
      var value = step.value[1];
      pushText('--' + boundary + '\r\n');
      if (typeof Blob === 'function' && value instanceof Blob) {
        var isFile = typeof File !== 'undefined' && value instanceof File;
        var filename = isFile
          ? String(
              (value as unknown as { name?: unknown }).name === undefined ||
                (value as unknown as { name?: unknown }).name === null
                ? ''
                : (value as unknown as { name?: unknown }).name,
            )
          : 'blob';
        var type =
          typeof value.type === 'string' && value.type !== ''
            ? value.type
            : 'application/octet-stream';
        pushText(
          'Content-Disposition: form-data; name="' +
            escapeMultipartName(name, true) +
            '"; filename="' +
            escapeMultipartName(filename, false) +
            '"\r\nContent-Type: ' +
            type +
            '\r\n\r\n',
        );
        if (
          typeof (Blob as unknown as { __bytes?: (blob: unknown) => ArrayLike<unknown> })
            .__bytes === 'function'
        ) {
          var fileBytes = (
            Blob as unknown as { __bytes: (blob: unknown) => ArrayLike<unknown> }
          ).__bytes(value);
          for (var at = 0; at < fileBytes.length; at++) bytes.push(Number(fileBytes[at]) & 0xff);
        }
        pushText('\r\n');
      } else {
        pushText(
          'Content-Disposition: form-data; name="' + escapeMultipartName(name, true) + '"\r\n\r\n',
        );
        pushText(normalizeLineEndings(String(value)));
        pushText('\r\n');
      }
    }
    pushText('--' + boundary + '--\r\n');
    return {
      contentType: 'multipart/form-data; boundary=' + boundary,
      body: binaryString(bytes),
    };
  }

  function submissionPayload(
    form: FormControlLike,
    data: FormDataLike,
    encoding: unknown,
  ): { contentType: string; body: string } {
    var enctype = String(enctypeOf(form)).toLowerCase();
    if (enctype === 'multipart/form-data') return multipartBody(data, encoding);
    if (enctype === 'text/plain') {
      var lines: string[] = [];
      var list = data.entries();
      for (var step = list.next(); step.done !== true; step = list.next()) {
        var name = normalizeEntryText(step.value[0]);
        var value = normalizeEntryText(entryText(step.value[1]));
        lines.push(name + '=' + value);
      }
      var text = lines.length === 0 ? '' : lines.join('\r\n') + '\r\n';
      return { contentType: 'text/plain', body: binaryString(charsetBytes(text, encoding)) };
    }
    return {
      contentType: 'application/x-www-form-urlencoded',
      body: queryOf(data, encoding),
    };
  }

  function encodeActionUrl(address: unknown, encoding: unknown): string {
    if (encodingKey(encoding) === 'utf-8') return String(address);
    // Percent-encoded UTF-8 bytes of the action URL decode to characters and
    // encode again in the submission encoding.
    var source = String(address).replace(/(?:%[89A-Fa-f][0-9A-Fa-f])+/g, function (sequence) {
      try {
        return decodeURIComponent(sequence);
      } catch (error) {
        return sequence;
      }
    });
    var text = usvString(source);
    var out = '';
    for (var index = 0; index < text.length; index++) {
      var code = text.codePointAt(index)!;
      if (code > 0xffff) index += 1;
      if (code < 0x80) {
        out += String.fromCharCode(code);
      } else {
        var bytes = charsetBytes(String.fromCodePoint(code), encoding);
        for (var at = 0; at < bytes.length; at++) {
          var byte = bytes[at]!;
          out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
        }
      }
    }
    return out;
  }

  // The query goes before the fragment, and joins the query of the action.
  // A GET submission replaces the query of the action URL with the entry list,
  // even when the action URL already carries a query.
  function withQuery(address: string, query: string): string {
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
  function enctypeOf(form: FormControlLike): string {
    var value = form.enctype;
    return typeof value === 'string' && value !== '' ? value : 'application/x-www-form-urlencoded';
  }

  // A submission the realm cannot perform alone reaches the host through this
  // hook. A host with no navigation refuses, and the realm keeps the fallbacks.
  function submitToHost(
    form: FormControlLike,
    data: FormDataLike,
    method: string,
    target: string,
    url: string,
    encoding: unknown,
  ): boolean {
    if (typeof globalThis.__zipFormSubmitRequest !== 'function') return false;
    return (
      globalThis.__zipFormSubmitRequest(
        url,
        method,
        target,
        enctypeOf(form),
        queryOf(data, encoding),
      ) === true
    );
  }

  function formNavigationWindow(target: string): unknown {
    if (
      target === '' ||
      target === '_self' ||
      target === '_top' ||
      target === '_parent' ||
      target === '_blank'
    ) {
      return globalThis;
    }
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.querySelectorAll !== 'function'
    ) {
      return null;
    }
    var frames = document_.querySelectorAll('iframe,frame');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index] as unknown as {
        getAttribute?: (name: string) => string | null;
        contentWindow?: unknown;
      };
      var name = typeof frame.getAttribute === 'function' ? frame.getAttribute('name') : null;
      if (
        name !== null &&
        String(name) === target &&
        frame.contentWindow !== null &&
        frame.contentWindow !== undefined
      ) {
        return frame.contentWindow;
      }
    }
    return null;
  }

  // The referrer that a form submission sends, as the policy of the form's
  // document gives it.
  function submissionReferrer(form: FormControlLike, address: string): string {
    var document_ = form.ownerDocument;
    var page = '';
    if (
      document_ &&
      typeof document_.URL === 'string' &&
      document_.URL !== '' &&
      document_.URL !== 'about:blank' &&
      document_.URL !== 'about:srcdoc'
    ) {
      page = document_.URL;
    }
    if (
      page === '' &&
      typeof globalThis.location === 'object' &&
      globalThis.location !== null &&
      typeof globalThis.location.href === 'string' &&
      globalThis.location.href !== 'about:blank' &&
      globalThis.location.href !== 'about:srcdoc'
    ) {
      page = globalThis.location.href;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try {
        policy = String(globalThis.__zipReferrerPolicyOf(form) || '');
      } catch (error) {}
    }
    if (page !== '' && typeof globalThis.__zipReferrerFor === 'function') {
      return String(
        globalThis.__zipReferrerFor(
          page,
          policy === '' ? 'strict-origin-when-cross-origin' : policy,
          address,
        ) || '',
      );
    }
    return '';
  }

  // A submission whose target names no frame opens a new top-level window of
  // that name, as a browser does, with the referrer of the form's document.
  function openNamedTarget(form: FormControlLike, target: string, address: string): boolean {
    if (
      target === '' ||
      target === '_self' ||
      target === '_parent' ||
      target === '_top' ||
      target === '_blank'
    ) {
      return false;
    }
    var topWindow = (globalThis.top || globalThis) as unknown as {
      __zipNavigateFrame?: (target: unknown, address: unknown) => unknown;
      __zipOpenFormTarget?: (
        target: unknown,
        address: unknown,
        referrer: unknown,
        policy: unknown,
      ) => unknown;
    };
    if (
      topWindow !== globalThis &&
      typeof topWindow.__zipNavigateFrame === 'function' &&
      topWindow.__zipNavigateFrame(target, address) === true
    ) {
      return true;
    }
    if (typeof topWindow.__zipOpenFormTarget !== 'function') {
      return false;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try {
        policy = String(globalThis.__zipReferrerPolicyOf(form) || '');
      } catch (error) {}
    }
    var referrer = submissionReferrer(form, address);
    return topWindow.__zipOpenFormTarget(target, address, referrer, policy) !== null;
  }

  function submitForm(
    form: FormControlLike | null | undefined,
    submitter: FormControlLike | null | undefined,
  ): void {
    if (form === null || form === undefined) return;
    var encoding = submissionEncoding(form);
    var data = new (FormData as unknown as {
      new (form: unknown, submitter: unknown, encoding: string): FormDataLike;
    })(form, submitter, encoding);
    var method = submissionMethod(form, submitter);
    // A dialog submission closes the ancestor dialog.
    if (method === 'dialog') {
      var dialog = form.parentNode;
      while (
        dialog !== null &&
        dialog !== undefined &&
        (dialog.nodeType !== 1 || dialog.localName !== 'dialog')
      ) {
        dialog = dialog.parentNode;
      }
      if (
        dialog !== null &&
        dialog !== undefined &&
        typeof globalThis.__zipDialogSubmit === 'function'
      ) {
        globalThis.__zipDialogSubmit(dialog, submitter || null);
      }
      return;
    }
    var target = submissionTarget(form, submitter);
    var address = submissionAddress(form, submitter);
    var policyDocument = form.ownerDocument || globalThis.document;
    if (
      policyDocument !== null &&
      policyDocument !== undefined &&
      typeof globalThis.__zipCSPAllowFetch === 'function'
    ) {
      var actionUrl = absoluteAddress(form, address);
      if (
        globalThis.__zipCSPAllowFetch(policyDocument, 'form-action', actionUrl, {
          effective: 'form-action',
          element: form,
        }) === false
      ) {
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
    var replace = method === 'get' && (actionAttribute === null || String(actionAttribute) === '');
    var navigationWindow = (target === '_blank' ? null : formNavigationWindow(target)) as {
      __zipNavigationNavigate?: (...args: unknown[]) => unknown;
    } | null;
    if (
      navigationWindow !== null &&
      navigationWindow !== undefined &&
      typeof navigationWindow.__zipNavigationNavigate === 'function'
    ) {
      var sourceElement = submitter !== null && submitter !== undefined ? submitter : form;
      navigationWindow.__zipNavigationNavigate(url, {
        type: replace ? 'replace' : 'push',
        replace: replace,
        crossDocument: true,
        userInitiated: (globalThis.__zipUserInitiatedClick as unknown as boolean) === true,
        sourceElement: sourceElement,
        formData: method === 'post' ? data : null,
        formSubmission: payload,
      });
      return;
    }
    if (target === '_blank') {
      if (typeof globalThis.open === 'function') {
        globalThis.open(url, '_blank');
      }
      return;
    }
    var hostTarget =
      target === '' || target === '_self' || target === '_parent' || target === '_top';
    // A `POST` carries a body the frame loader cannot send, and a navigation of
    // the page itself needs the engine, so both ask the host first.
    if (method === 'post' || hostTarget) {
      if (submitToHost(form, data, method, target, url, encoding)) return;
      if (method === 'post') return;
    }
    if (
      !hostTarget &&
      typeof globalThis.__zipNavigateFrame === 'function' &&
      globalThis.__zipNavigateFrame(target, url) === true
    ) {
      return;
    }
    if (openNamedTarget(form, target, url)) {
      return;
    }
    // `_self`, `_parent` and `_top` need the navigation of the host.
  }

  (globalThis as unknown as { __zipFormSubmit: unknown }).__zipFormSubmit = function (
    form: FormControlLike | null | undefined,
    submitter: FormControlLike | null | undefined,
  ) {
    submitForm(form, submitter === undefined ? null : submitter);
  };

  FormData.prototype.append = function append(this: object, name: unknown, value: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'append': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    entriesOf(this).push([usvString(name), entryValue(value, filename, FORM_BUILT.has(this))]);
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
      [Symbol.iterator]: function () {
        return this;
      },
    };
  };

  FormData.prototype.keys = function keys() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[0] };
      },
      [Symbol.iterator]: function () {
        return this;
      },
    };
  };

  FormData.prototype.values = function values() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[1] };
      },
      [Symbol.iterator]: function () {
        return this;
      },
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
    value: FormData.prototype.entries,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(FormData.prototype, Symbol.toStringTag, {
    value: 'FormData',
    configurable: true,
  });

  (globalThis as unknown as { FormData: unknown }).FormData = FormData;

  // `FormDataEvent` is an `Event` with one extra member. `Event` is installed
  // after this module in a realm, so the constructor reads it when a page makes
  // the event, not when the realm opens.
  function FormDataEvent(type: unknown, init: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'FormDataEvent': use 'new'");
    }
    if (arguments.length < 2 || init === null || typeof init !== 'object') {
      throw new TypeError("Failed to construct 'FormDataEvent': a dictionary is required");
    }
    var dict = init as { formData?: unknown };
    if (
      dict.formData === null ||
      dict.formData === undefined ||
      !(dict.formData instanceof FormData)
    ) {
      throw new TypeError("Failed to construct 'FormDataEvent': formData is not a FormData");
    }
    if (Object.getPrototypeOf(FormDataEvent.prototype) !== Event.prototype) {
      Object.setPrototypeOf(FormDataEvent.prototype, Event.prototype);
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, 'formData', {
      value: dict.formData,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  Object.defineProperty(FormDataEvent.prototype, Symbol.toStringTag, {
    value: 'FormDataEvent',
    configurable: true,
  });
  (globalThis as unknown as { FormDataEvent: unknown }).FormDataEvent = FormDataEvent;

  function SubmitEvent(type: unknown, init: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'SubmitEvent': use 'new'");
    }
    if (arguments.length < 1) {
      throw new TypeError("Failed to construct 'SubmitEvent': 1 argument required");
    }
    if (Object.getPrototypeOf(SubmitEvent.prototype) !== Event.prototype) {
      Object.setPrototypeOf(SubmitEvent.prototype, Event.prototype);
    }
    var submitter: unknown = null;
    var dict = init as { submitter?: unknown } | null | undefined;
    if (
      dict !== null &&
      dict !== undefined &&
      typeof dict === 'object' &&
      dict.submitter !== null &&
      dict.submitter !== undefined
    ) {
      var candidate = dict.submitter as { nodeType?: unknown };
      if (typeof candidate !== 'object' || candidate.nodeType !== 1) {
        throw new TypeError("Failed to construct 'SubmitEvent': submitter is not an element");
      }
      submitter = dict.submitter;
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, 'submitter', {
      value: submitter,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  Object.defineProperty(SubmitEvent.prototype, Symbol.toStringTag, {
    value: 'SubmitEvent',
    configurable: true,
  });
  (globalThis as unknown as { SubmitEvent: unknown }).SubmitEvent = SubmitEvent;
})();
