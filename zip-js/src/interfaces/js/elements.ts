  // The default value of an `output` is its text in the default mode; once
  // `value` is written, the default stays behind in the map.
  var OUTPUT_VALUE_MODE = new WeakSet<El>();
  var OUTPUT_DEFAULT = new WeakMap<El, string>();

  function outputText(output: El) {
    var text = output.textContent;
    return text === null || text === undefined ? '' : String(text);
  }

  function outputValueSet(output: El, text: string) {
    if (OUTPUT_VALUE_MODE.has(((output as unknown as WeakKey as unknown as El))) !== true) {
      OUTPUT_DEFAULT.set(((output as unknown as WeakKey as unknown as El)), outputText(output));
      OUTPUT_VALUE_MODE.add(((output as unknown as WeakKey as unknown as El)));
    }
    output.textContent = text;
  }

  function resetOutput(output: El) {
    var value = OUTPUT_VALUE_MODE.has(((output as unknown as WeakKey as unknown as El))) === true
      ? OUTPUT_DEFAULT.get(((output as unknown as WeakKey as unknown as El))) : outputText(output);
    OUTPUT_VALUE_MODE.delete(((output as unknown as WeakKey as unknown as El)));
    OUTPUT_DEFAULT.delete(((output as unknown as WeakKey as unknown as El)));
    output.textContent = value === undefined ? '' : String(value);
  }

  getter(Element.prototype, 'defaultValue', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName === 'output') {
      if (OUTPUT_VALUE_MODE.has(this) === true) {
        var stored = OUTPUT_DEFAULT.get(this);
        return stored === undefined ? '' : String(stored);
      }
      return outputText(this);
    }
    if (!isTextControl(this)) return undefined;
    return defaultValueOf(this);
  });
  setter(Element.prototype, 'defaultValue', function (value) {
    if (this === null || typeof this !== 'object') return;
    var text = value === null || value === undefined ? '' : String(value);
    if (this.localName === 'output') {
      if (OUTPUT_VALUE_MODE.has(this) === true) OUTPUT_DEFAULT.set(this, text);
      else this.textContent = text;
    }
    else if (isTextarea(this)) this.textContent = text;
    else if (isInput(this)) this.setAttribute('value', text);
  });
  // `dirName` reflects the `dirname` attribute of an input or a textarea.
  getter(Element.prototype, 'dirName', function () {
    if (this.localName !== 'input' && this.localName !== 'textarea') return undefined;
    var value = plainGet(this, 'dirname');
    return value === null ? '' : String(value);
  });
  setter(Element.prototype, 'dirName', function (value) {
    if (this.localName !== 'input' && this.localName !== 'textarea') return;
    this.setAttribute('dirname', String(value));
  });
  // Zip binds no layout box to a script, so an element reads the geometry of
  // one with no box: a zero rectangle. The first rectangle exists because the
  // suite's driver clicks its centre and reads it without a check.
  function zeroRect() {
    return {
      x: 0, y: 0, width: 0, height: 0,
      top: 0, right: 0, bottom: 0, left: 0,
      toJSON: function () {
        return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
      }
    };
  }
  define(Element.prototype, 'getBoundingClientRect', function getBoundingClientRect() {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    return zeroRect();
  });
  define(Element.prototype, 'getClientRects', function getClientRects() {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    interface ClientRectList extends Array<unknown> {
      item?: (index: number) => unknown;
    }
    var list: ClientRectList = [zeroRect()];
    list.item = function item(this: ClientRectList, index: number) {
      var at = Number(index);
      return at >= 0 && at < this.length ? this[at] : null;
    };
    return list;
  });
  getter(Element.prototype, 'files', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isInput(this)) return undefined;
    if (inputType(this) !== 'file') return null;
    var stored = FILES.get(this);
    if (stored === undefined) {
      stored = globalThis.__zipMakeFileList([]);
      FILES.set(this, stored);
    }
    return stored;
  });
  setter(Element.prototype, 'files', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (!isInput(this) || inputType(this) !== 'file') return;
    if (value === null || value === undefined) return;
    if (FILE_LISTS.get(value) === undefined) {
      throw new TypeError('The provided value is not of type FileList');
    }
    FILES.set(this, value);
  });
  getter(Element.prototype, 'textLength', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    return controlValue(this).length;
  });
  getter(Element.prototype, 'selectionStart', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).start;
  });
  setter(Element.prototype, 'selectionStart', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    var start = clamp((value as unknown as number), controlValue(this).length);
    storeSelection(this, (start as unknown as number), Math.max(selection.end, (start as unknown as number)), selection.direction);
    queueSelectEvent(this, selection);
  });
  getter(Element.prototype, 'selectionEnd', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).end;
  });
  setter(Element.prototype, 'selectionEnd', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    var end = clamp((value as unknown as number), controlValue(this).length);
    storeSelection(this, Math.min(selection.start, (end as unknown as number)), (end as unknown as number), selection.direction);
    queueSelectEvent(this, selection);
  });
  getter(Element.prototype, 'selectionDirection', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).direction;
  });
  setter(Element.prototype, 'selectionDirection', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    storeSelection(this, selection.start, selection.end, value);
    queueSelectEvent(this, selection);
  });
  define(Element.prototype, 'setSelectionRange', function setSelectionRange(start: number, end: number, direction: unknown) {
    if (this === null || typeof this !== 'object' || !isTextControl(this)) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 2) {
      throw new TypeError(
        '2 arguments required, but only ' + arguments.length + ' present.');
    }
    if (!selectionApplies(this)) throw selectionError();
    var length = controlValue(this).length;
    var startIndex = clamp(start, length);
    var endIndex = clamp(end, length);
    if (endIndex <= startIndex) startIndex = endIndex;
    var previous = selectionOf(this);
    storeSelection(this, (startIndex as unknown as number), (endIndex as unknown as number), direction);
    queueSelectEvent(this, previous);
  });
  define(Element.prototype, 'select', function select() {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) return;
    var length = controlValue(this).length;
    var previous = selectionOf(this);
    storeSelection(this, 0, length, 'none');
    if (previous.start !== 0 || previous.end !== length) {
      queueSelectEvent(this, previous);
    }
  });

  function maxLengthOf(element: El) {
    var raw = plainGet(element, 'maxlength');
    if (raw === null) return -1;
    var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
    return match === null ? -1 : Number(match[1]);
  }

  function limitedInsertion(element: El, value: string, start: number, end: number, data: string) {
    var max = maxLengthOf(element);
    if (max < 0) return data;
    if (isInput(element)) {
      var kind = inputType(element);
      if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
          kind !== 'tel' && kind !== 'email' && kind !== 'password') {
        return data;
      }
    }
    var allowed = max - (value.length - (end - start));
    if (allowed <= 0) return '';
    var out = '';
    var units = 0;
    for (var character of data) {
      if (units + character.length > allowed) break;
      out += character;
      units += character.length;
    }
    return out;
  }

  // `document.execCommand('insertText')` inserts at the caret of a text
  // control and fires a trusted `beforeinput` first. A listener that cancels
  // the event leaves the value alone, and the `input` event follows the write.
  globalThis.__zipInsertText = (function (element: El, text: string) {
    if (!isTextControl(element)) return false;
    var value = controlValue(element);
    var selection = selectionOf(element);
    var start = clamp(selection.start, value.length);
    var end = clamp(selection.end, value.length);
    if (end < start) start = end;
    var data = String(text);
    var before = trustedEvent('beforeinput', { bubbles: true, cancelable: true });
    try {
      Object.defineProperty(before, 'inputType', { value: 'insertText' });
    } catch (error) {}
    try {
      Object.defineProperty(before, 'data', { value: data });
    } catch (error) {}
    if (!element.dispatchEvent(before as Event)) return false;
    var inserted = limitedInsertion(element, value, (start as unknown as number), (end as unknown as number), data);
    storeValue(element, value.slice(0, start) + inserted + value.slice(end));
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
    storeSelection(element, start + inserted.length, start + inserted.length, 'none');
    element.dispatchEvent(trustedEvent('input', { bubbles: true, cancelable: false, composed: true }) as Event);
    return true;
  } as unknown as (...args: unknown[]) => unknown);
  define(Element.prototype, 'setRangeText', function setRangeText() {
    if (this === null || typeof this !== 'object' || !isTextControl(this)) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 1) {
      throw new TypeError(
        '1 argument required, but only 0 present.');
    }
    if (!selectionApplies(this)) throw selectionError();
    var replacement = String(arguments[0]);
    var value = controlValue(this);
    var selection = selectionOf(this);
    var selectionStartBefore = selection.start;
    var selectionEndBefore = selection.end;
    var start;
    var end;
    var mode = 'preserve';
    if (arguments.length < 2) {
      start = selectionStartBefore;
      end = selectionEndBefore;
    } else {
      start = toUnsignedLong(arguments[1]);
      end = arguments.length < 3 ? start : toUnsignedLong(arguments[2]);
      if (arguments.length >= 4) mode = String(arguments[3]);
    }
    if (start > end) {
      throw new DOMException('The start is after the end', 'IndexSizeError');
    }
    if (start > value.length) start = value.length;
    if (end > value.length) end = value.length;
    var next = value.slice(0, start) + replacement + value.slice(end);
    VALUES.set(this, next);
    USER_EDIT.add(this);
    USER_MODIFIED.add(this);
    if (mode === 'select') {
      storeSelection(this, start, start + replacement.length, 'none');
    } else if (mode === 'start') {
      storeSelection(this, start, start, 'none');
    } else if (mode === 'end') {
      storeSelection(this, start + replacement.length, start + replacement.length, 'none');
    } else {
      var newStart = selectionStartBefore > start ? start : selectionStartBefore;
      var newEnd;
      if (selectionEndBefore > end) {
        newEnd = selectionEndBefore + replacement.length - (end - start);
      } else if (selectionEndBefore > start) {
        newEnd = start + replacement.length;
      } else {
        newEnd = selectionEndBefore;
      }
      storeSelection(this, newStart, newEnd, selection.direction);
    }
    queueSelectEvent(this, selection);
  });

