  function itemsOf(target: CSSStyleDeclaration): StyleItem[] {
    if (COMPUTED.has(target)) {
      var element = elementOf(target);
      var key = computedCacheKey(element);
      var cached = COMPUTED_ITEMS.get(target);
      if (cached !== undefined && cached.key === key) {
        return cached.items;
      }
      var items = computedItems(element, COMPUTED.get(target));
      COMPUTED_ITEMS.set(target, {key: key, items: items});
      return items;
    }
    return parse(textOf(elementOf(target)));
  }

  function commit(target: CSSStyleDeclaration, items: StyleItem[]): void {
    // A computed declaration is read-only: a write does nothing.
    if (COMPUTED.has(target)) return;
    var element = elementOf(target);
    var serialized = serialize(items);
    (globalThis as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute = true;
    try {
      globalThis.__zipAttributeSet(element, 'style', serialized);
    } finally {
      (globalThis as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute = false;
    }
    (element as unknown as { __zipCSSOMStyleAttr?: string }).__zipCSSOMStyleAttr = serialized;
  }

  function CSSStyleDeclaration() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.toStringTag, {
    value: 'CSSStyleDeclaration', configurable: true
  });

  function accessor(name: string, get: (this: CSSStyleDeclaration) => unknown, set?: (this: CSSStyleDeclaration, value: unknown) => void): void {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      get: get, set: set, enumerable: true, configurable: true
    } as PropertyDescriptor);
  }

  function method(name: string, value: (this: CSSStyleDeclaration, ...args: unknown[]) => unknown): void {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      value: value, writable: true, enumerable: true, configurable: true
    });
  }

  accessor(
    'cssText',
    function () { return serialize(itemsOf(this)); },
    function (text) {
      elementOf(this);
      if (COMPUTED.has(this)) return;
      commit(this, parse(String(text)));
    }
  );
  accessor('length', function () { return itemsOf(this).length; });
  accessor('parentRule', function () { elementOf(this); return null; });
  accessor(
    'overlay',
    function () { return this.getPropertyValue('overlay'); },
    function (value) { this.setProperty('overlay', value as string | null); }
  );

  // The standard returns the property name here, not the serialized
  // declaration, and the empty string when the index is out of range.
  method('item', function (index) {
    var items = itemsOf(this);
    var position = toUnsignedLong(index);
    return position >= items.length ? '' : items[position]!.name;
  });

  method('getPropertyValue', function (name) {
    var items = itemsOf(this);
    var key = String(name);
    if (/[A-Z]/.test(key)) key = dashedName(key);
    key = key.toLowerCase();
    var position = find(items, key);
    if (position === -1 && key === 'marker') return markerFromItems(items);
    return position === -1 ? '' : items[position]!.value;
  });

  method('getPropertyPriority', function (name) {
    var items = itemsOf(this);
    var position = find(items, String(name).toLowerCase());
    return position !== -1 && items[position]!.important ? 'important' : '';
  });

  method('setProperty', function (name, value, priority) {
    var property = String(name).toLowerCase();
    if (!isName(property)) {
      return;
    }
    if (COMPUTED.has(this)) {
      return;
    }
    var element = elementOf(this);
    var rawText = value === null || value === undefined ? '' : String(value).trim();
    var text = prepareDeclaration(property, rawText, element);
    if (text === null) {
      return;
    }
    var items = itemsOf(this);
    var position = find(items, property);
    var wanted = priority === undefined || priority === null ? '' : String(priority);
    if (text === '') {
      if (property === 'marker') {
        setMarkerShorthand(items, '');
        commit(this, items);
        return;
      }
      if (position !== -1) {
        items.splice(position, 1);
        commit(this, items);
      }
      return;
    }
    if (wanted !== '' && wanted !== 'important') {
      return;
    }
    if (property === 'marker') {
      setMarkerShorthand(items, text);
    } else {
      put(items, property, text, wanted === 'important');
    }
    commit(this, items);
  });

  method('removeProperty', function (name) {
    var items = itemsOf(this);
    var key = String(name).toLowerCase();
    if (key === 'marker') {
      var combined = markerFromItems(items);
      if (combined === '' && !COMPUTED.has(this)) {
        var markerPosition = find(items, 'marker');
        if (markerPosition === -1) return '';
        combined = items[markerPosition]!.value;
      }
      if (!COMPUTED.has(this)) {
        setMarkerShorthand(items, '');
        commit(this, items);
      }
      return combined;
    }
    var position = find(items, key);
    if (position === -1) {
      return '';
    }
    var value = items[position]!.value;
    if (!COMPUTED.has(this)) {
      items.splice(position, 1);
      commit(this, items);
    }
    return value;
  });

  PROPERTIES.forEach(function (name) {
    var camel = camelCase(name);
    var lowerCamel = camel.charAt(0).toLowerCase() + camel.slice(1);
    var names = camel === name ? [name] : [camel, name];
    if (camel[0] === '-' || name[0] === '-') {
      if (names.indexOf(lowerCamel) === -1) names.push(lowerCamel);
    }
    names.forEach(function (accessorName) {
      accessor(
        accessorName,
        function () {
          var items = itemsOf(this);
          var position = find(items, name);
          if (position === -1 && name === 'marker') return markerFromItems(items);
          return position === -1 ? '' : items[position]!.value;
        },
        function (value) {
          if (COMPUTED.has(this)) return;
          var element = elementOf(this);
          var rawText = value === null || value === undefined ? '' : String(value).trim();
          var text = prepareDeclaration(name, rawText, element);
          if (text === null) return;
          var items = itemsOf(this);
          var position = find(items, name);
          if (text === '') {
            if (name === 'marker') {
              setMarkerShorthand(items, '');
              commit(this, items);
              return;
            }
            if (position !== -1) {
              items.splice(position, 1);
              commit(this, items);
            }
            return;
          }
          if (name === 'marker') {
            setMarkerShorthand(items, text);
          } else {
            put(items, name, text, false);
          }
          commit(this, items);
        }
      );
    });
  });

  var handler: ProxyHandler<CSSStyleDeclaration> = {
    get: function (target: CSSStyleDeclaration, key: string | symbol, receiver: CSSStyleDeclaration) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(receiver);
        var position = toUnsignedLong(key);
        return position >= items.length ? undefined : items[position]!.name;
      }
      var value = Reflect.get(target, key, receiver);
      if (value === undefined && typeof key === 'string' && SVG_DEFS[key] !== undefined) {
        var method = target.getPropertyValue;
        if (typeof method === 'function') {
          return method.call(receiver, key);
        }
      }
      return value;
    },
    has: function (target: CSSStyleDeclaration, key: string | symbol) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        return toUnsignedLong(key) < itemsOf(target).length;
      }
      if (typeof key === 'string' && SVG_DEFS[key] !== undefined) return true;
      return Reflect.has(target, key);
    },
    set: function (target: CSSStyleDeclaration, key: string | symbol, value: unknown, receiver: CSSStyleDeclaration) {
      return Reflect.set(target, key, value, receiver);
    },
    getOwnPropertyDescriptor: function (target: CSSStyleDeclaration, key: string | symbol) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(target);
        var position = toUnsignedLong(key);
        if (position >= items.length) {
          return undefined;
        }
        return {
          value: items[position]!.name,
          writable: false, enumerable: true, configurable: true
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  };

  function prepareDeclaration(name: string, raw: unknown, element: Element): string | null {
    var text = String(raw).trim();
    if (text === '') return text;
    if (name === 'glyph-orientation-horizontal') return null;
    if (name === 'baseline-source') return 'auto';
    if (name === 'math-style' || name === 'math-shift') {
      var keyword = text.toLowerCase();
      return keyword === 'normal' || keyword === 'compact' ? keyword : null;
    }
    if (name === 'math-depth') {
      var depthText = text.toLowerCase();
      if (depthText === 'auto-add') return depthText;
      var addValue = /^add\((\d+)\)$/.exec(depthText);
      if (addValue !== null) return 'add(' + String(parseInt(addValue[1]!, 10)) + ')';
      if (/^\d+$/.test(depthText)) return String(parseInt(depthText, 10));
      return null;
    }
    var def = SVG_DEFS[name];
    if (def === undefined) return text;
    var isSvg = element !== null && element !== undefined &&
      element.namespaceURI === SVG_NS;
    if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') &&
        !isSvg) {
      return text;
    }
    var normalized = normalizeSvgSpecified(name, text, 'specified');
    return normalized === null ? null : normalized;
  }
  function markerFromItems(items: StyleItem[]): string {
    var names = ['marker-start', 'marker-mid', 'marker-end'];
    var first = null;
    for (var index = 0; index < names.length; index++) {
      var position = find(items, names[index]!);
      if (position === -1) return '';
      if (first === null) first = items[position]!.value;
      else if (items[position]!.value !== first) return '';
    }
    return first === null ? '' : first;
  }
  function setMarkerShorthand(items: StyleItem[], text: string): void {
    var names = ['marker-start', 'marker-mid', 'marker-end'];
    var markerPosition = find(items, 'marker');
    if (markerPosition !== -1) items.splice(markerPosition, 1);
    if (text === '') {
      for (var remove = 0; remove < names.length; remove++) {
        var removePosition = find(items, names[remove]!);
        if (removePosition !== -1) items.splice(removePosition, 1);
      }
      return;
    }
    for (var index = 0; index < names.length; index++) {
      put(items, names[index]!, text, false);
    }
  }

  function declarationFor(element: Element): CSSStyleDeclaration {
    var existing = DECLS.get(element);
    if (existing !== undefined) {
      return existing;
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    DECLS.set(element, proxy);
    return proxy;
  }

  function computedFor(element: Element, pseudo: string | null | undefined): CSSStyleDeclaration {
    var key = pseudo === undefined || pseudo === null ? '' : String(pseudo);
    var cache = COMPUTED_CACHE.get(element);
    if (cache === undefined) {
      cache = Object.create(null);
      COMPUTED_CACHE.set(element, cache);
    }
    if (cache[key] !== undefined) {
      return cache[key];
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    COMPUTED.set(proxy, key);
    COMPUTED.set(target, key);
    cache[key] = proxy;
    return proxy;
  }

  function getComputedStyle(element: Element, pseudo?: string | null): CSSStyleDeclaration {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) {
      throw new TypeError(
        "Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.");
    }
    return computedFor(element, pseudo);
  }
  globalThis.__zipComputedSnapshot = function (element: Element) {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) return null;
    var sheetMap: Map<Element, StyleItem[]> = new Map();
    var preview: StyleItem[] | null = null;
    var cache: Record<string, string> = Object.create(null);
    var colorCache: string | null = null;
    var fontSizeCache: number | null = null;
    var rootFontSizeCache: number | null = null;
    var animationsActiveCache: boolean | null = null;
    function animationsActive(): boolean {
      if (animationsActiveCache !== null) return animationsActiveCache;
      animationsActiveCache = false;
      var node = element;
      var depth = 0;
      while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
        var styleText = node.getAttribute ? node.getAttribute('style') : null;
        if (styleText !== null && styleText !== undefined &&
            /animation|transition/i.test(String(styleText))) {
          animationsActiveCache = true;
          break;
        }
        if (typeof globalThis.__zipElementHasAnimations === 'function' &&
            globalThis.__zipElementHasAnimations(node)) {
          animationsActiveCache = true;
          break;
        }
        node = node.parentNode as unknown as Element;
        depth++;
      }
      if (!animationsActiveCache) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ && typeof document_.querySelectorAll === 'function') {
          var styleNodes = document_.querySelectorAll('style');
          for (var index = 0; index < styleNodes.length; index++) {
            var content = styleNodes[index]!.textContent;
            if (content && /@keyframes|animation\s*:|transition\s*:/i.test(String(content))) {
              animationsActiveCache = true;
              break;
            }
          }
        }
      }
      return animationsActiveCache;
    }
    function withSheets(fn: () => unknown): unknown {
      var previous = SNAPSHOT_SHEETS;
      var previousSkip = SKIP_ANIMATED_LOOKUP;
      SNAPSHOT_SHEETS = sheetMap;
      if (!animationsActive()) SKIP_ANIMATED_LOOKUP = true;
      try { return fn(); } finally {
        SNAPSHOT_SHEETS = previous;
        SKIP_ANIMATED_LOOKUP = previousSkip;
      }
    }
    function ensurePreview(): StyleItem[] {
      if (preview !== null) return preview;
      preview = [];
      var hints = presentationalHints(element);
      for (var hint = 0; hint < hints.length; hint++) {
        put(preview!, hints[hint]![0], hints[hint]![1] as string, false);
      }
      withSheets(function () {
        var sheetItems = stylesheetItems(element);
        for (var sheet = 0; sheet < sheetItems.length; sheet++) {
          put(preview!, sheetItems[sheet]!.name, sheetItems[sheet]!.value, sheetItems[sheet]!.important);
        }
      });
      var inline = parse(textOf(element));
      for (var at = 0; at < inline.length; at++) {
        put(preview!, inline[at]!.name, inline[at]!.value, inline[at]!.important);
      }
      return preview;
    }
    function computeValue(name: string): string {
      if ((name === 'width' || name === 'height') &&
          element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
          inNonRenderedSvg(element)) {
        return 'auto';
      }
      if (name === 'font-size') {
        return withSheets(function () {
          return fmtNum(computedFontSizeFor(element)) + 'px';
        }) as string;
      }
      if (name === 'display') {
        var displayItems = computedItems(element, '');
        var displayPosition = find(displayItems, 'display');
        return displayPosition === -1 ? '' : displayItems[displayPosition]!.value;
      }
      if (name === 'color-scheme') {
        var schemeItems = ensurePreview();
        var schemePosition = find(schemeItems, 'color-scheme');
        if (schemePosition !== -1) return schemeItems[schemePosition]!.value;
        var fullSchemeItems = computedItems(element, '');
        var fullSchemePosition = find(fullSchemeItems, 'color-scheme');
        return fullSchemePosition === -1 ? 'normal' : fullSchemeItems[fullSchemePosition]!.value;
      }
      if (SVG_DEFS[name] !== undefined) {
        return withSheets(function () {
          var specified = specifiedSvgValue(element, name, 0);
          if (colorCache === null) colorCache = computedColorOf(element, 0);
          if (fontSizeCache === null) {
            fontSizeCache = computedFontSizeFor(element);
            var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
            rootFontSizeCache = rootElement ? computedFontSizeFor(rootElement) : 16;
          }
          var ctx = {fontSize: fontSizeCache as number, rootFontSize: rootFontSizeCache as number,
            viewport: svgViewportSize(element), resolvePercent: true};
          return computedSvgValue(name, specified, element, ctx, colorCache);
        }) as string;
      }
      var cssItems = ensurePreview();
      var cssPosition = find(cssItems, name);
      if (cssPosition !== -1) return cssItems[cssPosition]!.value;
      var fullItems = computedItems(element, '');
      var fullPosition = find(fullItems, name);
      return fullPosition === -1 ? '' : fullItems[fullPosition]!.value;
    }
    return new Proxy(cache, {
      get: function (target: Record<string, string>, name: string | symbol, receiver: CSSStyleDeclaration) {
        if (typeof name !== 'string') return undefined;
        if (name === 'overlay' && COMPUTED.get(receiver) === '::backdrop') return 'none';
        if (name in target) return target[name];
        var value = computeValue(name);
        target[name] = value;
        return value;
      },
      has: function (target: Record<string, string>, name: string | symbol) {
        return true;
      },
      set: function (target: Record<string, string>, name: string | symbol, value: string) {
        (target as Record<string | symbol, string>)[name] = value;
        return true;
      }
    });
  } as unknown as (...args: unknown[]) => unknown;
  Object.defineProperty(getComputedStyle, 'length', { value: 1, configurable: true });
  globalThis.getComputedStyle = getComputedStyle;

  Object.defineProperty(Element.prototype, 'style', {
    get: function (this: Element) { return declarationFor(requireElement(this)); },
    // The attribute is `[PutForwards=cssText]`, so a write replaces the text
    // of the `style` attribute instead of the declaration object.
    set: function (this: Element, value: unknown) {
      commit(declarationFor(requireElement(this)), parse(String(value)));
    },
    enumerable: true,
    configurable: true
  });

  globalThis.__zipComputedFontSize = computedFontSizeFor as unknown as (...args: unknown[]) => unknown;
  globalThis.__zipLengthFactor = function (unit: unknown, element: Element | null | undefined) {
    var font = 16;
    var root = 16;
    if (element && element.nodeType === 1) {
      font = computedFontSizeFor(element);
      var doc = element.ownerDocument || globalThis.document;
      var rootEl = doc && doc.documentElement;
      if (rootEl) root = computedFontSizeFor(rootEl);
    }
    return lengthFactor(unit, {
      fontSize: font, rootFontSize: root,
      viewport: {width: globalThis.innerWidth || 1024,
                 height: globalThis.innerHeight || 768}
    });
  } as unknown as (...args: unknown[]) => unknown;
  globalThis.__zipCssSupports = function (property: unknown, value: unknown) {
    var name = String(property).toLowerCase();
    var text = value === null || value === undefined ? '' : String(value).trim();
    if (text === '') return false;
    if (name === 'glyph-orientation-horizontal') return false;
    if (SVG_DEFS[name] === undefined) return PROPERTIES.indexOf(name) !== -1;
    if (name === 'marker') return normalizePaint(text, {single: true} as SvgDef) !== null;
    return normalizeSvgSpecified(name, text, 'specified') !== null;
  };
  (globalThis as unknown as { CSSStyleDeclaration: unknown }).CSSStyleDeclaration = CSSStyleDeclaration;

