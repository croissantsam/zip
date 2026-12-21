  function inlineItemsFor(element: Element): StyleItem[] {
    if (COMPUTED_SCOPE_INLINE !== null) {
      var cached = COMPUTED_SCOPE_INLINE.get(element);
      if (cached !== undefined) return cached;
    }
    var items = parse(textOf(element));
    if (COMPUTED_SCOPE_INLINE !== null) COMPUTED_SCOPE_INLINE.set(element, items);
    return items;
  }

  // Reads a null-namespace HTML attribute of an element.
  function htmlAttribute(element: Element | null | undefined, name: string): string | null {
    if (element === null || element === undefined || element.nodeType !== 1) return null;
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
    var value = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
    return value === null || value === undefined ? null : String(value);
  }

  function asciiTrim(text: unknown): string {
    return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  }

  function asciiLower(text: unknown): string {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  // Canonical text of a non-negative dimension number: no leading zeros and
  // no trailing dot or fractional zeros.
  function canonicalNumber(text: unknown): string {
    var parts = String(text).split('.');
    var whole = parts[0]!.replace(/^0+(?=[0-9])/, '');
    if (parts.length === 1) return whole;
    var fraction = parts[1]!.replace(/0+$/, '');
    return fraction === '' ? whole : whole + '.' + fraction;
  }

  // The rules for parsing a dimension value: a non-negative number, optional
  // fraction and an optional trailing `%`. A digit must start the value.
  function dimensionValue(text: unknown, zeroAllowed: boolean): string | null {
    var input = asciiTrim(text);
    if (!/^[0-9]/.test(input)) return null;
    var match = /^[0-9]+(?:\.[0-9]*)?/.exec(input);
    if (match === null) return null;
    var number = match[0];
    var value = Number(number);
    if (!zeroAllowed && value === 0) return null;
    var rest = input.slice(number.length);
    var textValue = canonicalNumber(number);
    if (rest.charAt(0) === '%') return textValue + '%';
    return textValue + 'px';
  }

  // The rules for parsing a pixel length: a signed non-negative integer, with
  // a fraction that truncates. A nonzero negative value is invalid.
  function pixelLengthValue(text: unknown): string | null {
    var input = asciiTrim(text);
    var match = /^([+-]?)([0-9]+)(?:\.[0-9]*)?/.exec(input);
    if (match === null) return null;
    var value = Number(match[2]);
    if (value === 0) return '0px';
    if (match[1] === '-') return null;
    return value + 'px';
  }

  function mathmlAttribute(element: Element | Node | null | undefined, name: string): string | null {
    if (element === null || element === undefined ||
        typeof (element as Element).getAttribute !== 'function') return null;
    var value = (element as Element).getAttribute(name);
    if (value === null || value === undefined) return null;
    return String(value).trim();
  }
  function isMathmlElement(element: Node | null | undefined): element is Element {
    return element !== null && element !== undefined && element.nodeType === 1 &&
      (element as Element).namespaceURI === MATHML_NS;
  }
  function mathAccentAttr(element: Element, name: string): boolean {
    var value = mathmlAttribute(element, name);
    return value !== null && value.toLowerCase() === 'true';
  }
  function mathPositionCompact(parent: Element, child: Element): boolean {
    var parentTag = String(parent.localName || '').toLowerCase();
    var childIndex = childElementIndex(parent, child);
    if (parentTag === 'mfrac') return true;
    if (parentTag === 'mroot') return childIndex === 1;
    if (parentTag === 'msub' || parentTag === 'msup' || parentTag === 'msubsup' ||
        parentTag === 'munder' || parentTag === 'mover' || parentTag === 'munderover' ||
        parentTag === 'mmultiscripts') {
      return childIndex > 0;
    }
    return false;
  }
  function mathStyleOf(element: Element): string {
    var node: Node | null = element;
    var guard = 0;
    while (isMathmlElement(node) && guard < 64) {
      var explicit = elementRaw(node, 'math-style', false);
      if (explicit !== null) {
        var explicitValue = String(explicit.raw).trim().toLowerCase();
        if (explicitValue === 'normal' || explicitValue === 'compact') return explicitValue;
        if (explicitValue !== 'inherit' && explicitValue !== 'unset') {
          // Fall through to the presentational hint when the CSS value is not valid.
        } else {
          node = node.parentNode;
          guard++;
          continue;
        }
      }
      var displaystyle = mathmlAttribute(node, 'displaystyle');
      if (displaystyle !== null) {
        var loweredStyle = displaystyle.toLowerCase();
        if (loweredStyle === 'true') return 'normal';
        if (loweredStyle === 'false') return 'compact';
      }
      if (isMathmlElement(node.parentNode) &&
          mathPositionCompact(node.parentNode, node)) return 'compact';
      var tag = String(node.localName || '').toLowerCase();
      if (tag === 'math') {
        var display = mathmlAttribute(node, 'display');
        if (display !== null && display.toLowerCase() === 'block') return 'normal';
        return 'compact';
      }
      if (tag === 'mtable') return 'compact';
      node = node.parentNode;
      guard++;
    }
    return 'compact';
  }
  function childElementIndex(parent: Element, child: Element): number {
    var items = parent.children;
    if (items !== null && items !== undefined) {
      for (var index = 0; index < items.length; index++) {
        if (items[index] === child) return index;
      }
    }
    return -1;
  }
  function mathChildDepth(element: Element, parentDepth: number): number {
    var parent: Node | null = element.parentNode;
    var increment = 0;
    if (isMathmlElement(parent)) {
      var parentTag = String(parent.localName || '').toLowerCase();
      var childIndex = childElementIndex(parent, element);
      if (parentTag === 'mfrac') {
        increment = mathStyleOf(parent) === 'compact' ? 1 : 0;
      } else if (parentTag === 'mroot') {
        increment = childIndex === 1 ? 2 : 0;
      } else if (parentTag === 'msub' || parentTag === 'msup' ||
                 parentTag === 'msubsup') {
        increment = childIndex > 0 ? 1 : 0;
      } else if (parentTag === 'munder') {
        increment = childIndex > 0 && !mathAccentAttr(parent, 'accentunder') ? 1 : 0;
      } else if (parentTag === 'mover') {
        increment = childIndex > 0 && !mathAccentAttr(parent, 'accent') ? 1 : 0;
      } else if (parentTag === 'munderover') {
        if (childIndex === 1) {
          increment = mathAccentAttr(parent, 'accentunder') ? 0 : 1;
        } else if (childIndex === 2) {
          increment = mathAccentAttr(parent, 'accent') ? 0 : 1;
        }
      } else if (parentTag === 'mmultiscripts') {
        increment = childIndex > 0 ? 1 : 0;
      }
    }
    var depth = parentDepth + increment;
    var cssDepth = elementRaw(element, 'math-depth', false);
    var cssHandled = false;
    if (cssDepth !== null) {
      var rawDepth = String(cssDepth.raw).trim().toLowerCase();
      var addMatch = /^add\((\d+)\)$/.exec(rawDepth);
      if (rawDepth === 'auto-add') {
        cssHandled = true;
      } else if (addMatch !== null) {
        depth = parentDepth + parseInt(addMatch[1]!, 10);
        cssHandled = true;
      } else if (/^\d+$/.test(rawDepth)) {
        depth = parseInt(rawDepth, 10);
        cssHandled = true;
      }
    }
    if (!cssHandled) {
      var scriptlevel = mathmlAttribute(element, 'scriptlevel');
      if (scriptlevel !== null) {
        if (/^\d+$/.test(scriptlevel)) {
          depth = parseInt(scriptlevel, 10);
        } else if (/^[+-]\d+$/.test(scriptlevel)) {
          depth = parentDepth + parseInt(scriptlevel, 10);
        }
      }
    }
    return depth;
  }
  function mathDepthFor(element: Element): number {
    if (!isMathmlElement(element)) return 0;
    var chain: Element[] = [];
    var node: Node | null = element;
    var guard = 0;
    while (isMathmlElement(node) && guard < 64) {
      chain.push(node);
      node = node.parentNode;
      guard++;
    }
    var depth = 0;
    for (var index = chain.length - 1; index >= 0; index--) {
      depth = mathChildDepth(chain[index]!, depth);
    }
    return depth;
  }
  function normalizeMathSize(raw: string): string {
    var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(raw);
    if (match === null) return raw;
    return match[1] + match[2]!.toLowerCase();
  }
  function inheritedFontFamilyOf(element: Element): string {
    var node: Node | null = element;
    var sawMathml = false;
    var guard = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
      if (isMathmlElement(node)) sawMathml = true;
      var found = elementRaw(node as Element, 'font-family', false);
      if (found !== null) return String(found.raw).trim();
      node = node.parentNode;
      guard++;
    }
    return sawMathml ? 'math' : '';
  }
  function inheritedDirectionOf(element: Element): string {
    var node: Node | null = element.parentNode;
    var guard = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
      var dirAttr = mathmlAttribute(node, 'dir');
      if (dirAttr !== null) return dirAttr.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
      var raw = elementRaw(node as Element, 'direction', false);
      if (raw !== null) {
        var value = String(raw.raw).trim().toLowerCase();
        if (value === 'rtl' || value === 'ltr') return value;
      }
      node = node.parentNode;
      guard++;
    }
    return 'ltr';
  }
  function mathmlHints(element: Element): [string, unknown][] {
    var hints: [string, unknown][] = [];
    var tag = String(element.localName || '').toLowerCase();
    var dir = mathmlAttribute(element, 'dir');
    if (dir !== null) {
      hints.push(['direction', dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr']);
    }
    var color = mathmlAttribute(element, 'mathcolor');
    if (color !== null && color !== '') hints.push(['color', color]);
    var background = mathmlAttribute(element, 'mathbackground');
    if (background !== null && background !== '') {
      hints.push(['background-color', background]);
    }
    var size = mathmlAttribute(element, 'mathsize');
    if (size !== null && size !== '') {
      hints.push(['font-size', normalizeMathSize(size)]);
    }
    var displaystyle = mathmlAttribute(element, 'displaystyle');
    if (displaystyle !== null) {
      var loweredStyle = displaystyle.toLowerCase();
      if (loweredStyle === 'true') hints.push(['math-style', 'normal']);
      else if (loweredStyle === 'false') hints.push(['math-style', 'compact']);
    }
    var scriptlevel = mathmlAttribute(element, 'scriptlevel');
    if (scriptlevel !== null &&
        (/^\d+$/.test(scriptlevel) || /^[+-]\d+$/.test(scriptlevel))) {
      hints.push(['math-depth', String(mathDepthFor(element))]);
    }
    var mathvariant = mathmlAttribute(element, 'mathvariant');
    if (mathvariant !== null && tag === 'mi' &&
        mathvariant.toLowerCase() === 'normal') {
      hints.push(['text-transform', 'none']);
    }
    return hints;
  }

