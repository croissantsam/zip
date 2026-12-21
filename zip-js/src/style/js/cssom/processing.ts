  globalThis.__zipProcessDocumentStylesheets = function (document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object') {
      return;
    }
    function walk(node: Node): void {
      if (node === null || node === undefined || typeof node !== 'object') {
        return;
      }
      if (node.nodeType === 7) {
        globalThis.__zipProcessStylesheetPI(node);
        return;
      }
      if (node.nodeType === 1) {
        if ((node as Element).localName === 'style') {
          globalThis.__zipProcessStyle(node);
        } else if ((node as Element).localName === 'link' && isStylesheetLink(node as Element)) {
          globalThis.__zipProcessLink(node);
        }
      }
      for (var child = node.firstChild; child !== null && child !== undefined;
           child = child.nextSibling) {
        walk(child);
      }
    }
    walk(document_ as Node);
  };

  var BACKGROUND_CHECKS = typeof WeakMap === 'function' ? new WeakMap() : null;

  function checkBackgroundImageCSP(element: Element | null | undefined): void {
    if (element === null || element === undefined || element.nodeType !== 1 ||
        element.isConnected !== true ||
        typeof globalThis.__zipCSPAllowFetch !== 'function') {
      return;
    }
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return;
    var items = computedItems(element, '');
    var position = find(items, 'background-image');
    if (position === -1) return;
    var value = absolutizeCssUrls(items[position]!.value, element);
    var pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    var urls = [];
    var match;
    while ((match = pattern.exec(value)) !== null) {
      var raw = match[1] !== undefined ? match[1]
        : (match[2] !== undefined ? match[2] : match[3]);
      var url = String(raw === undefined ? '' : raw).trim();
      if (url !== '' && url !== 'none') urls.push(url);
    }
    if (urls.length === 0) return;
    var key = urls.join('\n');
    if (BACKGROUND_CHECKS !== null) {
      var seen = BACKGROUND_CHECKS.get(element);
      if (seen === key) return;
      BACKGROUND_CHECKS.set(element, key);
    }
    for (var index = 0; index < urls.length; index++) {
      globalThis.__zipCSPAllowFetch(document_, 'img-src', urls[index],
        {effective: 'img-src', element: element, noPosition: true});
    }
  }

  function triggerStyleAttribute(element: Element | null | undefined, name: unknown, value: unknown): void {
    if (element === null || typeof element !== 'object' ||
        element.nodeType !== 1) {
      return;
    }
    var key = String(name).toLowerCase();
    var text = value === null || value === undefined ? '' : String(value);
    if (element.localName === 'link' &&
        (key === 'rel' || key === 'type' || key === 'media' ||
         key === 'title' || key === 'href')) {
      if (key === 'media' || key === 'title' || key === 'type') {
        return;
      }
      if (element.isConnected !== true) {
        return;
      }
      if (LINK_STATE.has(element)) {
        LINK_STATE.delete(element);
        LINK_SHEETS.delete(element);
      }
      if (isStylesheetLink(element)) {
        globalThis.__zipProcessLink(element);
      }
      return;
    }
    if (key === 'class' || key === 'id') {
      try { checkBackgroundImageCSP(element); } catch (error) {}
      return;
    }
    if (key === 'style') {
      if ((globalThis as unknown as { __zipCSPBypassStyleAttribute: boolean | undefined }).__zipCSPBypassStyleAttribute !== true &&
          typeof globalThis.__zipCSPAllowStyle === 'function' &&
          globalThis.__zipCSPAllowStyle(element, null, text, 'style-attr') === false) {
        (element as unknown as { __zipCSPBlockedStyleAttr?: string | null }).__zipCSPBlockedStyleAttr = text;
        return;
      }
      (element as unknown as { __zipCSPBlockedStyleAttr?: string | null }).__zipCSPBlockedStyleAttr = null;
      globalThis.__zipTriggerInlineStyle(element, text);
      try { checkBackgroundImageCSP(element); } catch (error) {}
      try {
        if (typeof globalThis.__zipNotifyFrameVisibilityChange === 'function') {
          globalThis.__zipNotifyFrameVisibilityChange();
        }
      } catch (error) {}
      return;
    }
    var presentation = ['background', 'fill', 'stroke', 'filter', 'clip-path',
      'marker-start', 'marker-mid', 'marker-end', 'mask', 'mask-image'];
    if (presentation.indexOf(key) === -1) return;
    if (key === 'background' && text.indexOf('url(') === -1) {
      text = 'url(' + text + ')';
    }
    globalThis.__zipTriggerInlineStyle(element, text);
  }

  globalThis.__zipStyleAttributeSet = triggerStyleAttribute as unknown as (...args: unknown[]) => unknown;
  var previousAttributeSet = globalThis.__zipAttributeSet;
  if (typeof previousAttributeSet === 'function') {
    globalThis.__zipAttributeSet = function (element, name, value) {
      var result = previousAttributeSet.apply(this, arguments as unknown as unknown[]);
      try { triggerStyleAttribute(element as Element | null | undefined, name, value); } catch (error) {}
      return result;
    };
  }
  var previousAttributeSetNS = globalThis.__zipAttributeSetNS;
  if (typeof previousAttributeSetNS === 'function') {
    globalThis.__zipAttributeSetNS = function (element, namespace, prefix, localName, value) {
      var result = previousAttributeSetNS.apply(this, arguments as unknown as unknown[]);
      try { triggerStyleAttribute(element as Element | null | undefined, localName, value); } catch (error) {}
      return result;
    };
  }

  function rulesKey(rules: unknown[]): string {
    var parts: string[] = [];
    for (var index = 0; index < rules.length; index++) {
      parts.push(String((rules[index] as { cssText?: string }).cssText || ''));
    }
    return parts.join('\u0002');
  }

  function sheetRulesForNode(node: Element): unknown[] {
    if (node.localName === 'style') {
      var sheet = styleSheetFor(node);
      if (sheet === null) return [];
      var state = SHEETS.get(sheet);
      return state === undefined ? [] : state.rules;
    }
    if (node.localName === 'link') {
      var linkSheet = LINK_SHEETS.get(node);
      if (linkSheet !== undefined) {
        var linkState = SHEETS.get(linkSheet);
        return linkState === undefined ? [] : linkState.rules;
      }
      return parseRules(linkCssText(node));
    }
    return [];
  }

  function stylesheetKey(document_: Document): string {
    if (COMPUTED_SCOPE_KEYS !== null) {
      var scopedKey = COMPUTED_SCOPE_KEYS.get(document_);
      if (scopedKey !== undefined) return scopedKey;
    }
    var nodes = document_.querySelectorAll('style,link');
    var parts: string[] = ['t=' + String((document_ as unknown as { __zipDefaultStyleTitle?: string }).__zipDefaultStyleTitle === undefined
      ? '' : (document_ as unknown as { __zipDefaultStyleTitle?: string }).__zipDefaultStyleTitle)];
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node!.localName === 'style') {
        parts.push('s' + (styleElementTypeIsCss(node!) ? '1' : '0') +
          '\u0001' + (node!.getAttribute('media') || '') +
          '\u0001' + (styleMediaMatches(node!) ? '1' : '0') +
          '\u0001' + (typeof node!.textContent === 'string' ? node!.textContent : '') +
          '\u0001' + rulesKey(sheetRulesForNode(node!)));
      } else if (node!.localName === 'link') {
        parts.push('l' + (linkActive(node!) ? '1' : '0') +
          '\u0001' + (node!.getAttribute('media') || '') +
          '\u0001' + (styleMediaMatches(node!) ? '1' : '0') +
          '\u0001' + (node!.getAttribute('rel') || '') +
          '\u0001' + (node!.getAttribute('title') || '') +
          '\u0001' + (node!.getAttribute('href') || '') +
          '\u0001' + linkCssText(node!) +
          '\u0001' + rulesKey(sheetRulesForNode(node!)));
      }
    }
    var key = parts.join('\u0000');
    if (COMPUTED_SCOPE_KEYS !== null) COMPUTED_SCOPE_KEYS.set(document_, key);
    return key;
  }

  function styleRulesFor(node: Element): unknown[] {
    var text = typeof node.textContent === 'string' ? node.textContent : '';
    var cached = STYLE_RULES.get(node);
    if (cached !== undefined && cached.text === text) {
      return cached.rules;
    }
    var rules = parseRules(text);
    STYLE_RULES.set(node, {text: text, rules: rules});
    return rules;
  }

  function documentStylesheets(element: Element): unknown[] {
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return [];
    }
    var key = stylesheetKey(document_);
    var cached = DOC_RULES.get(document_);
    if (cached !== undefined && cached.key === key) {
      return cached.rules;
    }
    var rules = [];
    var nodes = document_.querySelectorAll('style,link');
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node!.localName === 'style') {
        if (!styleElementTypeIsCss(node!) || !styleMediaMatches(node!)) continue;
        var styleRules = sheetRulesForNode(node!);
        for (var at = 0; at < styleRules.length; at++) {
          rules.push(styleRules[at]);
        }
      } else if (node!.localName === 'link' && linkActive(node!) &&
          styleMediaMatches(node!)) {
        var linkRules = sheetRulesForNode(node!);
        for (var pos = 0; pos < linkRules.length; pos++) {
          rules.push(linkRules[pos]);
        }
      }
    }
    DOC_RULES.set(document_, {key: key, rules: rules});
    return rules;
  }

  var ANIMATION_SHEETS = new WeakMap();
  // Reports whether a document has a stylesheet with an animation or a
  // transition. The answer is cached by the stylesheet key, so the SVG
  // presentation block of `computedItems` runs for an HTML element only when
  // that element can carry an animated SVG property.
  function documentHasAnimations(document_: Document): boolean {
    var key = stylesheetKey(document_);
    var cached = ANIMATION_SHEETS.get(document_);
    if (cached !== undefined && cached.key === key) {
      return cached.value;
    }
    var value = false;
    var nodes = document_.querySelectorAll('style,link');
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      var text = node!.localName === 'style'
        ? (typeof node!.textContent === 'string' ? node!.textContent : '')
        : linkCssText(node!);
      if (text && /@keyframes|animation\s*:|transition\s*:/i.test(String(text))) {
        value = true;
        break;
      }
    }
    ANIMATION_SHEETS.set(document_, {key: key, value: value});
    return value;
  }

  function elementHasAnimations(element: Element | null | undefined): boolean {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    if (element.namespaceURI === SVG_NS) return true;
    if (typeof globalThis.__zipElementHasAnimations === 'function' &&
        globalThis.__zipElementHasAnimations(element)) {
      return true;
    }
    var styleText = textOf(element);
    if (styleText && /animation|transition/i.test(styleText)) return true;
    var document_ = element.ownerDocument || globalThis.document;
    return document_ ? documentHasAnimations(document_) : false;
  }

  var SNAPSHOT_SHEETS: Map<Element, StyleItem[]> | null = null;
  function stylesheetItems(element: Element): StyleItem[] {
    if (SNAPSHOT_SHEETS !== null) {
      var snapshotCached = SNAPSHOT_SHEETS.get(element);
      if (snapshotCached !== undefined) return snapshotCached;
    }
    if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      var scopedItems = COMPUTED_SCOPE_SHEET_ITEMS.get(element);
      if (scopedItems !== undefined) return scopedItems;
    }
    var items: StyleItem[] = [];
    var animated = !SKIP_ANIMATED_LOOKUP &&
      typeof globalThis.__zipSvgAnimatedValue === 'function' &&
      elementHasAnimations(element);
    var rules = documentStylesheets(element);
    for (var index = 0; index < rules.length; index++) {
      if (typeof (rules[index] as { selectorText?: unknown }).selectorText !== 'string') continue;
      var selectors = ((rules[index] as { selectorText: string }).selectorText).split(',');
      var matched = false;
      for (var at = 0; at < selectors.length; at++) {
        var selector = selectors[at]!.trim();
        if (selector === '') continue;
        try {
          var selectorMatched = false;
          if (selector === ':root') {
            var ownerDoc = element.ownerDocument || globalThis.document;
            selectorMatched = !!(ownerDoc && ownerDoc.documentElement === element);
          } else if (/^\[[A-Za-z_:][A-Za-z0-9_:.-]*\]$/.test(selector)) {
            var attrSelectorName = selector.slice(1, -1);
            if (element.namespaceURI === SVG_NS) {
              selectorMatched = element.hasAttribute(attrSelectorName);
            } else {
              selectorMatched = element.hasAttribute(attrSelectorName) ||
                element.hasAttribute(attrSelectorName.toLowerCase());
            }
          } else if (/^[A-Za-z][A-Za-z0-9-]*$/.test(selector)) {
            if (element.namespaceURI === SVG_NS) {
              selectorMatched = String(element.localName || '') === selector;
            } else {
              selectorMatched = String(element.localName || '').toLowerCase() ===
                selector.toLowerCase();
            }
          } else if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(selector)) {
            var classText = element.getAttribute('class');
            if (animated) {
              try {
                var animatedClass = globalThis.__zipSvgAnimatedValue(element, 'class');
                if (animatedClass !== null && animatedClass !== undefined) classText = String(animatedClass);
              } catch (error) {}
            }
            if (classText !== null && classText !== undefined) {
              var classTokens = String(classText).trim().split(/\s+/);
              selectorMatched = classTokens.indexOf(selector.slice(1)) !== -1;
            }
          } else {
            try {
              selectorMatched = typeof element.matches === 'function' && element.matches(selector);
            } catch (matchError) {
              selectorMatched = false;
            }
          }
          if (selectorMatched) {
            matched = true;
            break;
          }
        } catch (error) {}
      }
      if (!matched) continue;
      var declarations = (rules[index] as { declarations?: StyleItem[] }).declarations!;
      for (var pos = 0; pos < declarations.length; pos++) {
        put(items, declarations[pos]!.name, declarations[pos]!.value,
          declarations[pos]!.important);
      }
    }
    if (COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      COMPUTED_SCOPE_SHEET_ITEMS.set(element, items);
    }
    return items;
  }

