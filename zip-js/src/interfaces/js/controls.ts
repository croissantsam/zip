  // A parsed element keeps `Element.prototype` and not the prototype of its
  // interface, so the accessors of a form control live there and check the tag.
  function htmlAwareText(node: El) {
    var text = '';
    var children = node.childNodes;
    if (children === null || children === undefined) return text;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child!.nodeType === 3 || child!.nodeType === 4) {
        text += String((child as unknown as El)!['data'] === undefined ? child!.nodeValue : (child as unknown as El)!['data']);
        continue;
      }
      if (child!.nodeType !== 1) continue;
      var local = String((child as unknown as El)!.localName || '').toLowerCase();
      var namespace = (child as unknown as El)!.namespaceURI;
      var htmlOrSvg = namespace === 'http://www.w3.org/1999/xhtml' ||
        namespace === 'http://www.w3.org/2000/svg';
      if (htmlOrSvg && local === 'script') continue;
      if (namespace === 'http://www.w3.org/1999/xhtml' && local === 'img') continue;
      text += htmlAwareText((child! as unknown as El));
    }
    return text;
  }

  function optionTextOf(option: El) {
    var text = htmlAwareText(option);
    return String(text)
      .replace(/[\t\n\f\r ]+/g, ' ')
      .replace(/^ /, '')
      .replace(/ $/, '');
  }

  function optionValue(option: El) {
    var value = plainGet(option, 'value');
    if (value !== null) return String(value);
    return optionTextOf(option);
  }

  var OPTION_SELECTED_DIRTY = new WeakSet();
  var OPTION_SELECTED = new WeakMap();

  function optionExplicitSelected(option: El) {
    if (OPTION_SELECTED_DIRTY.has(option)) {
      return OPTION_SELECTED.get(option) === true;
    }
    return plainHas(option, 'selected');
  }

  function optionDisabled(option: El) {
    if (plainHas(option, 'disabled')) return true;
    var parent = option.parentNode;
    while (parent !== null && parent !== undefined) {
      if (parent.localName === 'optgroup' && plainHas(parent, 'disabled')) return true;
      if (parent.localName === 'select') break;
      parent = parent.parentNode;
    }
    return false;
  }

  function selectDisplaySize(select: El) {
    var raw = plainGet(select, 'size');
    if (raw === null) return 1;
    var size = Number(String(raw).trim());
    if (!isFinite(size) || size <= 1) return 1;
    return size;
  }

  var SELECT_NONE_STATE = new WeakMap();

  function selectedOptionsFor(select: El) {
    var options = select.querySelectorAll('option');
    var multiple = plainHas(select, 'multiple');
    if (multiple) {
      var chosenMultiple = [];
      for (var at = 0; at < options.length; at++) {
        if (optionExplicitSelected((options[at]! as unknown as El))) chosenMultiple.push(options[at]);
      }
      return chosenMultiple;
    }
    var dirtyChosen = null;
    var attributeChosen = null;
    for (var index = 0; index < options.length; index++) {
      if (OPTION_SELECTED_DIRTY.has(options[index]!)) {
        if (OPTION_SELECTED.get(options[index]!) === true) dirtyChosen = options[index];
      } else if (plainHas(options[index]!, 'selected')) {
        attributeChosen = options[index];
      }
    }
    if (dirtyChosen !== null) return [dirtyChosen];
    if (attributeChosen !== null) return [attributeChosen];
    var noneState = SELECT_NONE_STATE.get(select);
    if (noneState !== undefined) {
      if (noneState.count === options.length) return [];
      SELECT_NONE_STATE.delete(select);
    }
    if (selectDisplaySize(select) === 1) {
      for (var scan = 0; scan < options.length; scan++) {
        if (!optionDisabled((options[scan]! as unknown as El))) return [options[scan]];
      }
    }
    return [];
  }

  function optionSelected(option: El) {
    var parent = option.parentNode;
    while (parent !== null && parent !== undefined && parent.localName !== 'select') {
      parent = parent.parentNode;
    }
    if (parent === null || parent === undefined) {
      return OPTION_SELECTED_DIRTY.has(option)
        ? OPTION_SELECTED.get(option) === true : plainHas(option, 'selected');
    }
    var chosen = selectedOptionsFor(parent);
    for (var index = 0; index < chosen.length; index++) {
      if ((chosen[index] as unknown) === (option as unknown)) return true;
    }
    return false;
  }

  function selectValue(select: El) {
    var chosen = selectedOptionsFor(select);
    return chosen.length > 0 ? optionValue((chosen[0]! as unknown as El)) : '';
  }

  // The selectedness of an option lives in its `selected` attribute, so a form
  // reset needs the default the markup gave it before a script changed it. The
  // map notes that default the first time a select or an option is written.
  var SELECT_DEFAULTS = new WeakMap();

  function recordSelectDefaults(select: El) {
    var options = select.querySelectorAll('option');
    for (var index = 0; index < options.length; index++) {
      if (SELECT_DEFAULTS.has(options[index]!) === false) {
        SELECT_DEFAULTS.set(options[index]!, plainHas(options[index]!, 'selected'));
      }
    }
  }

  function setSelectValue(select: El, value: unknown) {
    recordSelectDefaults(select);
    var options = select.querySelectorAll('option');
    var text = String(value);
    var matched = null;
    for (var index = 0; index < options.length; index++) {
      OPTION_SELECTED_DIRTY.add(options[index]!);
      if (matched === null && optionValue((options[index]! as unknown as El)) === text) {
        matched = options[index];
        OPTION_SELECTED.set(options[index]!, true);
      } else {
        OPTION_SELECTED.set(options[index]!, false);
      }
    }
    if (matched === null) SELECT_NONE_STATE.set(select, { count: options.length });
    else SELECT_NONE_STATE.delete(select);
  }

  getter(Element.prototype, 'value', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (isTextControl(this)) return controlValue(this);
    if (this.localName === 'select') return selectValue(this);
    if (this.localName === 'option') return optionValue(this);
    if (this.localName === 'output') return outputText(this);
    return undefined;
  });
  setter(Element.prototype, 'value', function (value) {
    if (this === null || typeof this !== 'object') return;
        var text = value === null ? '' : String(value);
    if (isTextControl(this)) {
      var valueKind = isInput(this) ? inputType(this) : '';
      if (valueKind === 'radio' || valueKind === 'checkbox') {
        this.setAttribute('value', text);
        VALUES.delete(this);
      } else {
        storeValue(this, text);
      }
    }
    else if (this.localName === 'select') setSelectValue(this, text);
    else if (this.localName === 'option') this.setAttribute('value', text);
    else if (this.localName === 'output') outputValueSet(this, text);
  });
  function optionElements(select: El) {
    var found = select.querySelectorAll('option');
    var list: El[] = [];
    for (var index = 0; index < found.length; index++) {
      var option = found[index];
      var owner: El | null = option!.parentNode as unknown as El | null;
      var group: El | null = null;
      while (owner !== null && owner !== undefined && owner.localName !== 'select') {
        if (group === null && owner.localName === 'optgroup') group = owner;
        owner = owner.parentNode;
      }
      if ((owner as unknown) !== (select as unknown)) continue;
      if (group !== null && (group.parentNode as unknown) !== (select as unknown)) continue;
      list.push(option as unknown as El);
    }
    return list;
  }

  function setSelectLength(select: El, length: number) {
    var wanted = Number(length);
    if (!isFinite(wanted) || wanted < 0) wanted = 0;
    wanted = Math.floor(wanted);
    var options = optionElements(select);
    var document_ = select.ownerDocument;
    while (options.length > wanted) {
      var last = options.pop();
      if (last!.parentNode !== null && last!.parentNode !== undefined) {
        last!.parentNode.removeChild(last!);
      }
    }
    while (options.length < wanted && document_ && typeof document_.createElement === 'function') {
      var created = document_.createElement('option');
      select.appendChild(created);
      options.push((created as unknown as El));
    }
  }

  function addOptionToSelect(select: El, element: El, before: El | null) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var reference = null;
    if (before === undefined || before === null) {
      reference = null;
    } else if (typeof before === 'number') {
      var list = optionElements(select);
      var at = Math.floor(Number(before));
      if (isFinite(at) && at >= 0 && at < list.length) reference = list[at];
    } else if (typeof before === 'object' && before.nodeType === 1) {
      if (before === element) return;
      reference = before;
    }
    if (reference !== null && reference!.parentNode === element) return;
    var parent = reference !== null ? reference!.parentNode : select;
    if (parent === null || parent === undefined) parent = select;
    if (parent !== select && element.localName === 'optgroup') parent = select;
    parent.insertBefore(element, (reference as unknown as Node | null));
  }

  var OPTIONS_COLLECTIONS = new WeakMap();

  function optionsCollection(select: El) {
    var cached = OPTIONS_COLLECTIONS.get(select);
    if (cached !== undefined) return cached;
    interface OptionLike {
      nodeType?: number;
      localName?: string;
    }
    interface OptionsCollectionTarget {
      item?: (index: number) => unknown;
      namedItem?: (name: string) => unknown;
      add?: (element: OptionLike, before?: unknown) => void;
      remove?: (index: number) => void;
      selectedIndex?: number;
    }
    var target: OptionsCollectionTarget = {};
    function items() { return optionElements(select); }
    target.item = function item(index: number) {
      var list = items();
      var at = toUnsignedLong(index);
      return at < list.length ? list[at] : null;
    };
    function optionNamed(name: string) {
      var wanted = String(name);
      if (wanted === '') return null;
      var list = items();
      for (var index = 0; index < list.length; index++) {
        var id = plainGet(list[index]!, 'id');
        var optionName = plainGet(list[index]!, 'name');
        if ((id !== null && String(id) === wanted) ||
            (optionName !== null && String(optionName) === wanted)) {
          return list[index];
        }
      }
      return null;
    }
    target.namedItem = function namedItem(name: string) {
      return optionNamed(name);
    };
    target.add = function add(element: OptionLike, before?: unknown) {
      if (element === null || typeof element !== 'object' || element.nodeType !== 1 ||
          (element.localName !== 'option' && element.localName !== 'optgroup')) {
        throw new TypeError('The element must be an option or optgroup');
      }
      addOptionToSelect(select, (element as unknown as El), (before as unknown as El | null));
    };
    target.remove = function removeOption(index: number) {
      var list = items();
      var at = Math.floor(Number(index));
      if (!isFinite(at) || at < 0 || at >= list.length) return;
      var option = list[at];
      if (option!.parentNode !== null && option!.parentNode !== undefined) {
        option!.parentNode.removeChild(option!);
      }
    };
    Object.defineProperty(target, 'selectedIndex', {
      get: function () { return selectIndex(select); },
      set: function (value) { setSelectIndex(select, value); },
      configurable: true
    });
    function isIndexKey(key: string) {
      return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
    }
    var collection = new Proxy(target, {
      get: function (object, key) {
        if (key === 'length') return items().length;
        if (key === Symbol.iterator) {
          return function () { return items()[Symbol.iterator](); };
        }
        if (isIndexKey((key as unknown as string))) return items()[Number(key)];
        if (typeof key === 'string' && !(key in object)) {
          var named = optionNamed(key);
          if (named !== null) return named;
        }
        return Reflect.get(object, key);
      },
      has: function (object, key) {
        if (key === 'length') return true;
        if (typeof key === 'string' && isIndexKey(key)) {
          return Number(key) < items().length;
        }
        return key in object;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (key === 'length') {
          return { value: items().length, writable: true, enumerable: false, configurable: false };
        }
        if (typeof key === 'string' && isIndexKey(key)) {
          var list = items();
          var at = Number(key);
          if (at < list.length) {
            return { value: list[at], writable: true, enumerable: true, configurable: true };
          }
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      set: function (object, key, value) {
        if (key === 'length') {
          setSelectLength(select, value);
          return true;
        }
        if (key === 'selectedIndex') {
          setSelectIndex(select, value);
          return true;
        }
        if (isIndexKey((key as unknown as string))) {
          var at = Number(key);
          var list = items();
          if (value === null || value === undefined) {
            if (at < list.length) {
              var gone = list[at];
              if (gone!.parentNode !== null && gone!.parentNode !== undefined) {
                gone!.parentNode.removeChild(gone!);
              }
            }
            return true;
          }
          if (value.nodeType !== 1) return true;
          if (at < list.length) {
            var old = list[at];
            if (old!.parentNode !== null && old!.parentNode !== undefined) {
              old!.parentNode.insertBefore(value, old!);
              old!.parentNode.removeChild(old!);
            }
            return true;
          }
          var document_ = select.ownerDocument;
          while (list.length < at && document_ && typeof document_.createElement === 'function') {
            var filler = document_.createElement('option');
            select.appendChild(filler);
            list.push((filler as unknown as El));
          }
          select.appendChild(value);
          return true;
        }
        (object as unknown as Record<string, unknown>)[key as unknown as string] = value;
        return true;
      }
    });
    OPTIONS_COLLECTIONS.set(select, collection);
    return collection;
  }

  var selectHookDepth = 0;
  function selectHook(select: El, key: string, named: unknown, checkOnly: unknown) {
    if (selectHookDepth > 0) return checkOnly ? false : undefined;
    selectHookDepth += 1;
    try {
      if (named) {
        var found = optionsCollection(select).namedItem(key);
        if (checkOnly) return found !== null;
        return found === null ? undefined : found;
      }
      var list = optionElements(select);
      var at = Number(key);
      var present = at >= 0 && at < list.length && at === Math.floor(at);
      if (checkOnly) return present;
      return present ? list[at] : undefined;
    } finally {
      selectHookDepth -= 1;
    }
  }
  globalThis.__zipSelectIndexedGet = (function (select: El, key: string) {
    return selectHook(select, key, false, false);
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipSelectHasIndexed = (function (select: El, key: string) {
    return selectHook(select, key, false, true);
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipSelectNamedGet = (function (select: El, key: string) {
    return selectHook(select, key, true, false);
  } as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipSelectHasNamed = (function (select: El, key: string) {
    return selectHook(select, key, true, true);
  } as unknown as (...args: unknown[]) => unknown);

  getter(Element.prototype, 'options', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName === 'select') return optionsCollection(this);
    if (this.localName === 'datalist' &&
        typeof globalThis.__zipDatalistOptions === 'function') {
      return globalThis.__zipDatalistOptions(this);
    }
    return undefined;
  });
  getter(Element.prototype, 'length', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName === 'select') return optionElements(this).length;
    if (this.localName === 'form') {
      return typeof globalThis.__zipFormLength === 'function'
        ? globalThis.__zipFormLength(this) : 0;
    }
    return undefined;
  });
  setter(Element.prototype, 'length', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') return;
    setSelectLength(this, (value as unknown as number));
  });
  var SELECTED_OPTIONS = new WeakMap();
  getter(Element.prototype, 'selectedOptions', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return undefined;
    }
    var select = this;
    var cached = SELECTED_OPTIONS.get(select);
    if (cached !== undefined) return cached;
    var collection = typeof globalThis.__zipLiveCollection === 'function'
      ? globalThis.__zipLiveCollection(function () { return selectedOptionsFor(select); })
      : selectedOptionsFor(select);
    if (typeof globalThis.__zipLiveCollection === 'function') {
      SELECTED_OPTIONS.set(select, collection);
    }
    return collection;
  });
  getter(Element.prototype, 'complete', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'img') {
      return undefined;
    }
    return typeof globalThis.__zipImageComplete === 'function'
      ? globalThis.__zipImageComplete(this) : true;
  });
  getter(Element.prototype, 'currentSrc', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'img') {
      return undefined;
    }
    return typeof globalThis.__zipImageCurrentSrc === 'function'
      ? globalThis.__zipImageCurrentSrc(this) : '';
  });
  getter(Element.prototype, 'naturalWidth', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'img') {
      return undefined;
    }
    var size: { width?: unknown; height?: unknown } | null = typeof globalThis.__zipImageNaturalSize === 'function'
      ? globalThis.__zipImageNaturalSize(this) as { width?: unknown; height?: unknown } | null : null;
    return size !== null && size !== undefined && typeof size.width === 'number'
      ? size.width : 0;
  });
  getter(Element.prototype, 'naturalHeight', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'img') {
      return undefined;
    }
    var size: { width?: unknown; height?: unknown } | null = typeof globalThis.__zipImageNaturalSize === 'function'
      ? globalThis.__zipImageNaturalSize(this) as { width?: unknown; height?: unknown } | null : null;
    return size !== null && size !== undefined && typeof size.height === 'number'
      ? size.height : 0;
  });
