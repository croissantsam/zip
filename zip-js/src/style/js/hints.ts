  // Maps the presentational HTML attributes of one element to declarations.
  // They come from the rendering section of the HTML standard: dimension
  // attributes, pixel lengths and the spacing attributes.
  function presentationalHints(element: Element): [string, unknown][] {
    var tag = String(element.localName || '');
    var hints: [string, unknown][] = [];
    function add(name: string, value: unknown): void {
      if (value !== null && value !== undefined) hints.push([name, value] as unknown as [string, unknown]);
    }
    if (element.namespaceURI === MATHML_NS) return mathmlHints(element) as [string, unknown][];
    if ((tag === 'a' || tag === 'area') &&
        typeof element.hasAttribute === 'function' && element.hasAttribute('href')) {
      add('cursor', 'pointer');
    }
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return hints;
    if ((tag === 'bdi' || htmlAttribute(element, 'dir') !== null) &&
        typeof globalThis.__zipDirectionality === 'function') {
      add('direction', globalThis.__zipDirectionality(element));
    }
    if (tag === 'del') add('text-decoration-line', 'line-through');
    if (tag === 'ins') add('text-decoration-line', 'underline');
    var DIMENSIONS: Record<string, Record<string, boolean>> = {
      hr: {width: true},
      iframe: {width: true, height: true},
      marquee: {width: true, height: true},
      video: {width: true, height: true},
      object: {width: true, height: true},
      embed: {width: true, height: true},
      img: {width: true, height: true},
      td: {width: false, height: false},
      table: {width: false, height: true},
      tr: {height: true},
      col: {width: true}
    };
    var dimensions = DIMENSIONS[tag];
    if (dimensions !== undefined) {
      for (var property in dimensions) {
        var raw = htmlAttribute(element, property);
        if (raw !== null) add(property, dimensionValue(raw, dimensions[property]!));
      }
    }
    var inputImage = tag === 'input' &&
      asciiLower(htmlAttribute(element, 'type') || '') === 'image';
    if (inputImage) {
      var inputWidth = htmlAttribute(element, 'width');
      if (inputWidth !== null) add('width', dimensionValue(inputWidth, true));
      var inputHeight = htmlAttribute(element, 'height');
      if (inputHeight !== null) add('height', dimensionValue(inputHeight, true));
    }
    // A `<source width|height>` inside `<picture>` maps to the image beside
    // it when the image has no own value for the property.
    if (tag === 'img' && element.parentNode !== null &&
        element.parentNode !== undefined && (element.parentNode as Element).localName === 'picture') {
      var sibling = element.previousElementSibling;
      while (sibling !== null && sibling !== undefined && sibling.localName === 'source') {
        if (htmlAttribute(element, 'width') === null) {
          var sourceWidth = htmlAttribute(sibling, 'width');
          if (sourceWidth !== null) add('width', dimensionValue(sourceWidth, true));
        }
        if (htmlAttribute(element, 'height') === null) {
          var sourceHeight = htmlAttribute(sibling, 'height');
          if (sourceHeight !== null) add('height', dimensionValue(sourceHeight, true));
        }
        break;
      }
    }
    // `hspace` and `vspace` map to margins on embedded content and marquees.
    if (tag === 'embed' || tag === 'img' || tag === 'object' || tag === 'marquee' ||
        (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
      var hspace = htmlAttribute(element, 'hspace');
      if (hspace !== null) {
        var horizontal = dimensionValue(hspace, true);
        add('margin-left', horizontal);
        add('margin-right', horizontal);
      }
      var vspace = htmlAttribute(element, 'vspace');
      if (vspace !== null) {
        var vertical = dimensionValue(vspace, true);
        add('margin-top', vertical);
        add('margin-bottom', vertical);
      }
    }
    // The spacing and border attributes that map to pixel lengths.
    if (tag === 'img' || tag === 'object' ||
        (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
      var border = htmlAttribute(element, 'border');
      if (border !== null) {
        var width = pixelLengthValue(border);
        if (width !== null) {
          add('border-top-width', width);
          add('border-right-width', width);
          add('border-bottom-width', width);
          add('border-left-width', width);
        }
      }
    }
    if (tag === 'body') {
      var marginWidth = htmlAttribute(element, 'marginwidth');
      if (marginWidth !== null) {
        var mw = pixelLengthValue(marginWidth);
        add('margin-left', mw);
        add('margin-right', mw);
      }
      var leftMargin = htmlAttribute(element, 'leftmargin');
      if (leftMargin !== null) add('margin-left', pixelLengthValue(leftMargin));
      var marginHeight = htmlAttribute(element, 'marginheight');
      if (marginHeight !== null) {
        var mh = pixelLengthValue(marginHeight);
        add('margin-top', mh);
        add('margin-bottom', mh);
      }
      var topMargin = htmlAttribute(element, 'topmargin');
      if (topMargin !== null) add('margin-top', pixelLengthValue(topMargin));
      // The margin attributes of a frame or an iframe map to its document body.
      var ownerDocument = element.ownerDocument;
      var view = ownerDocument === null || ownerDocument === undefined
        ? null : ownerDocument.defaultView;
      var frame = view === null || view === undefined ? null : view.frameElement;
      if (frame !== null && frame !== undefined &&
          (frame.localName === 'iframe' || frame.localName === 'frame')) {
        var frameWidth = htmlAttribute(frame, 'marginwidth');
        if (frameWidth !== null) {
          var fw = pixelLengthValue(frameWidth);
          add('margin-left', fw);
          add('margin-right', fw);
        }
        var frameHeight = htmlAttribute(frame, 'marginheight');
        if (frameHeight !== null) {
          var fh = pixelLengthValue(frameHeight);
          add('margin-top', fh);
          add('margin-bottom', fh);
        }
      }
    }
    return hints;
  }

  function parentElementOf(element: Element | null | undefined): Element | null {
    var parent = element ? element.parentNode : null;
    return parent !== null && parent !== undefined && parent.nodeType === 1
      ? parent as Element : null;
  }
  function resolveAttrFunction(element: Element, raw: string): string | null {
    var match = /^attr\(\s*([^,\s)]+)(?:\s+([^,)]+))?(?:\s*,\s*([^)]+))?\s*\)$/i.exec(String(raw).trim());
    if (match === null) return raw;
    var attrName = match[1];
    var unit = match[2] === undefined ? '' : String(match[2]).trim();
    var fallback = match[3] === undefined ? null : String(match[3]).trim();
    var value = typeof element.getAttribute === 'function'
      ? element.getAttribute(attrName!) : null;
    if (value === null || value === undefined || String(value).trim() === '') {
      return fallback;
    }
    value = String(value).trim();
    if (unit !== '' && !/[a-z%]$/i.test(value)) return value + unit;
    return value;
  }
  var SKIP_ANIMATED_LOOKUP = false;
  function elementRaw(element: Element | null | undefined, name: string, includeAttribute: boolean): { raw: string; source: string } | null {
    if (element === null || element === undefined || element.nodeType !== 1) return null;
    if (!SKIP_ANIMATED_LOOKUP && typeof globalThis.__zipSvgAnimatedValue === 'function' &&
        elementHasAnimations(element)) {
      try {
        var animated = globalThis.__zipSvgAnimatedValue(element, name === 'path-length' ? 'pathLength' : name);
        if (animated !== null && animated !== undefined) {
          return {raw: String(animated), source: 'animation'};
        }
      } catch (error) {}
    }
    var attribute = null;
    if (includeAttribute && element.namespaceURI === SVG_NS &&
        typeof element.getAttribute === 'function') {
      var attributeName = name === 'path-length' ? 'pathLength' : name;
      if (name === 'transform') {
        var localName = String(element.localName || '');
        if (localName === 'pattern') attributeName = 'patternTransform';
        else if (localName === 'linearGradient' || localName === 'radialGradient') {
          attributeName = 'gradientTransform';
        }
      }
      var rawAttribute = element.getAttribute(attributeName);
      if (rawAttribute !== null && rawAttribute !== undefined) {
        attribute = {raw: String(rawAttribute), source: 'attr'};
      }
    }
    var inlineItems = inlineItemsFor(element);
    var inlinePosition = find(inlineItems, name);
    if (inlinePosition !== -1) {
      var inlineValue: string | null = inlineItems[inlinePosition]!.value;
      if (/^attr\(/i.test(inlineValue.trim())) {
        inlineValue = resolveAttrFunction(element, inlineValue);
        if (inlineValue === null) return null;
      }
      return {raw: inlineValue, source: 'inline'};
    }
    var sheetItems = stylesheetItems(element);
    var sheetPosition = find(sheetItems, name);
    if (sheetPosition !== -1) {
      var sheetValue: string | null = sheetItems[sheetPosition]!.value;
      if (/^attr\(/i.test(sheetValue.trim())) {
        sheetValue = resolveAttrFunction(element, sheetValue);
        if (sheetValue === null) return null;
      }
      return {raw: sheetValue, source: 'sheet'};
    }
    return attribute;
  }
  function metaColorSchemeValue(element: Element): string {
    var document_ = element && element.ownerDocument
      ? element.ownerDocument : globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') return 'light';
    var metas: NodeListOf<Element>;
    try { metas = document_.querySelectorAll('meta'); } catch (error) { return 'light'; }
    for (var index = 0; index < metas.length; index++) {
      var meta = metas[index];
      if (meta === null || meta === undefined || meta.nodeType !== 1) continue;
      if (meta.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      var name = meta.getAttribute('name');
      if (name === null || name === undefined) continue;
      if (String(name).trim().toLowerCase() !== 'color-scheme') continue;
      var content = meta.getAttribute('content');
      if (content === null || content === undefined) continue;
      var tokens = String(content).trim().toLowerCase().split(/[\t\n\f\r ]+/);
      var valid = tokens.length > 0;
      var hasLight = false;
      var hasDark = false;
      for (var at = 0; at < tokens.length; at++) {
        var token = tokens[at];
        if (token === 'light') hasLight = true;
        else if (token === 'dark') hasDark = true;
        else if (token !== 'only' && token !== 'normal') { valid = false; break; }
      }
      if (!valid || (!hasLight && !hasDark && tokens.indexOf('normal') === -1)) continue;
      return hasDark && !hasLight ? 'dark' : 'light';
    }
    return 'light';
  }
  function colorSchemeOf(element: Element): string {
    var node: Node | null = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var found = elementRaw(node as Element, 'color-scheme', false);
      if (found !== null) {
        var lower = String(found.raw).trim().toLowerCase();
        if (lower === 'normal') return metaColorSchemeValue(node as Element);
        if (lower.indexOf('dark') !== -1 && lower.indexOf('light') === -1) return 'dark';
        if (lower.indexOf('light') !== -1) return 'light';
      }
      node = node.parentNode;
    }
    return metaColorSchemeValue(element);
  }
  function canvasTextColor(element: Element): string {
    return colorSchemeOf(element) === 'dark'
      ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
  }
  function canvasColor(element: Element): string {
    return colorSchemeOf(element) === 'dark'
      ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';
  }
  function computedColorOf(element: Element | null | undefined, depth: number): string {
    if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
      return 'rgb(0, 0, 0)';
    }
    var found = elementRaw(element, 'color', true);
    if (found !== null) {
      var lower = String(found.raw).trim().toLowerCase();
      if (lower === 'canvastext') return canvasTextColor(element);
      if (lower === 'initial') return 'rgb(0, 0, 0)';
      if (lower === 'inherit' || lower === 'unset' || lower === 'revert' ||
          lower === 'currentcolor') {
        return computedColorOf(element.parentNode as Element | null, depth + 1);
      }
      if (typeof globalThis.__zipParseColorValue === 'function' &&
          typeof globalThis.__zipSerializeCssColor === 'function' &&
          /\bfrom\b/i.test(String(found.raw))) {
        var relative = globalThis.__zipParseColorValue(String(found.raw), element);
        if (relative !== null) {
          return globalThis.__zipSerializeCssColor(relative, true) as string;
        }
      }
      var normalized = normalizeColor(found.raw);
      if (normalized !== null && normalized !== 'currentcolor' &&
          CMS_KEYWORDS[normalized] !== true) {
        var named = namedColorToRgb(normalized);
        if (named !== null) return named;
        return normalized;
      }
    }
    if (element.namespaceURI === MATHML_NS) {
      var mathcolor = mathmlAttribute(element, 'mathcolor');
      if (mathcolor !== null && mathcolor !== '') {
        var mathNormalized = normalizeColor(mathcolor);
        if (mathNormalized !== null && mathNormalized !== 'currentcolor' &&
            CMS_KEYWORDS[mathNormalized] !== true) {
          var mathNamed = namedColorToRgb(mathNormalized);
          if (mathNamed !== null) return mathNamed;
          return mathNormalized;
        }
      }
    }
    if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        element.localName === 'hr') {
      return 'gray';
    }
    if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        element.localName === 'dialog') {
      return canvasTextColor(element);
    }
    var parentColorNode = element.parentNode;
    if (parentColorNode === null || parentColorNode === undefined ||
        parentColorNode.nodeType !== 1) {
      return canvasTextColor(element);
    }
    return computedColorOf(parentColorNode as Element, depth + 1);
  }
  function fontSizeValue(raw: unknown, parentSize: number): number | null {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (lower === 'inherit' || lower === 'unset') return parentSize;
    if (lower === 'initial') return 16;
    var match = numericToken(text);
    if (match === null) return null;
    var number = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    if (unit === '' || unit === 'px') return number;
    if (unit === '%') return parentSize * number / 100;
    if (unit === 'em') return parentSize * number;
    if (unit === 'rem') return 16 * number;
    if (unit === 'ex' || unit === 'ch') return parentSize * number * 0.5;
    var factor = LENGTH_FACTORS[unit];
    if (factor !== undefined) return number * factor;
    return null;
  }
  function computedFontSizeFor(element: Element): number {
    var chain: Element[] = [];
    var node: Node | null = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
      chain.push(node as Element);
      node = node.parentNode;
      depth++;
    }
    var size = 16;
    for (var index = chain.length - 1; index >= 0; index--) {
      var current = chain[index];
      var found = elementRaw(current, 'font-size', current!.namespaceURI === SVG_NS);
      var rawSize = found === null ? null : found.raw;
      if (rawSize === null) {
        var shorthandFound = elementRaw(current, 'font', current!.namespaceURI === SVG_NS);
        if (shorthandFound !== null) {
          var shorthandText = String(shorthandFound.raw).trim();
          var sizeMatch = /(?:^|\s)([0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s|\/|$)/i.exec(shorthandText);
          if (sizeMatch !== null) rawSize = sizeMatch[1]!;
        }
      }
      var mathmlNode = current!.namespaceURI === MATHML_NS;
      if (rawSize === null && mathmlNode) {
        var mathsize = mathmlAttribute(current, 'mathsize');
        if (mathsize !== null && mathsize !== '') {
          rawSize = normalizeMathSize(mathsize);
        }
      }
      if (rawSize === null) {
        if (mathmlNode) {
          var nodeDepth = mathDepthFor(current!);
          var parentDepth = isMathmlElement(current!.parentNode as Element)
            ? mathDepthFor(current!.parentNode as Element) : 0;
          var depthDelta = nodeDepth - parentDepth;
          if (depthDelta !== 0) size = size * Math.pow(0.71, depthDelta);
        }
        continue;
      }
      var value = fontSizeValue(rawSize, size);
      if (value !== null && value > 0) size = value;
    }
    return size;
  }
  function computedMathLength(raw: unknown, fontSize: number, allowNormal: boolean): string | null {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (lower === 'normal') return allowNormal ? 'normal' : null;
    if (lower === 'inherit' || lower === 'unset') return null;
    var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
    if (match === null) return null;
    var number = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    var factor = 1;
    if (unit === '' || unit === 'px') factor = 1;
    else if (unit === 'em') factor = fontSize;
    else if (unit === 'rem') factor = 16;
    else if (unit === '%') factor = fontSize / 100;
    else if (LENGTH_FACTORS[unit] !== undefined) factor = LENGTH_FACTORS[unit]!;
    else return null;
    return fmtNum(number * factor) + 'px';
  }
  function mathRootProperty(name: string, raw: unknown, fontSize: number): string | null {
    var text = String(raw).trim();
    var lower = text.toLowerCase();
    if (name === 'font-family') return text === '' ? null : text;
    if (name === 'direction') return lower === 'rtl' ? 'rtl' : 'ltr';
    if (name === 'writing-mode') return 'horizontal-tb';
    if (name === 'font-style') {
      if (lower === 'italic' || lower === 'oblique' || lower === 'normal') return lower;
      return 'normal';
    }
    if (name === 'font-weight') {
      if (lower === 'bold') return '700';
      if (lower === 'normal') return '400';
      if (/^[1-9][0-9]{0,2}$/.test(lower)) return lower;
      return '400';
    }
    if (name === 'line-height') {
      if (lower === 'normal') return 'normal';
      if (/^[0-9]*\.?[0-9]+$/.test(lower)) {
        return fmtNum(Number(lower) * fontSize) + 'px';
      }
      return computedMathLength(text, fontSize, false);
    }
    return computedMathLength(text, fontSize,
      name === 'letter-spacing' || name === 'word-spacing');
  }
  function mathRootDefaults(items: StyleItem[], fontSize: number): void {
    var defaults: Record<string, string> = {
      'direction': 'ltr',
      'writing-mode': 'horizontal-tb',
      'font-family': 'math',
      'text-indent': '0px',
      'letter-spacing': 'normal',
      'line-height': 'normal',
      'word-spacing': '0px',
      'font-style': 'normal',
      'font-weight': '400'
    };
    var names = Object.keys(defaults);
    for (var index = 0; index < names.length; index++) {
      var name = names[index];
      var value = defaults[name!];
      var position = find(items, name!);
      if (position !== -1) {
        var computed = mathRootProperty(name!, items[position]!.value, fontSize);
        if (computed !== null) value = computed;
        put(items, name!, value!, items[position]!.important);
      } else {
        put(items, name!, value!, false);
      }
    }
  }
  function svgViewportSize(element: Element): { width: number; height: number } {
    var node: Node | null = element;
    var svg: Element | null = null;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
      if ((node as Element).namespaceURI === SVG_NS && (node as Element).localName === 'svg') {
        svg = node as Element;
        break;
      }
      node = node.parentNode;
      depth++;
    }
    if (svg === null) {
      return {width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768};
    }
    function dimension(name: string, fallback: number): number {
      if (svg === null || typeof svg.getAttribute !== 'function') return fallback;
      var raw = svg.getAttribute(name);
      if (raw === null || raw === undefined) return fallback;
      var match = numericToken(String(raw).trim());
      if (match === null) return fallback;
      var number = Number(match[1]);
      var unit = match[2]!.toLowerCase();
      if (unit === '' || unit === 'px') return number > 0 ? number : fallback;
      if (unit === '%') {
        var extent = name === 'width' ? (globalThis.innerWidth || 1024)
          : (globalThis.innerHeight || 768);
        return number > 0 ? number * extent / 100 : fallback;
      }
      var factor = lengthFactor(unit, {fontSize: 16});
      if (factor === null) return fallback;
      return number > 0 ? number * factor : fallback;
    }
    return {width: dimension('width', 300), height: dimension('height', 150)};
  }
  function sizingResolved(element: Element, name: string): boolean {
    if (name !== 'width' && name !== 'height') return false;
    var local = String(element.localName || '');
    return local === 'rect' || local === 'image' || local === 'foreignObject';
  }
  var SVG_NON_RENDERED: Record<string, boolean> = {
    defs: true, title: true, desc: true, metadata: true, symbol: true,
    marker: true, clipPath: true, mask: true, linearGradient: true,
    radialGradient: true, pattern: true, script: true, style: true, filter: true
  };
  function inNonRenderedSvg(element: Element): boolean {
    var node: Node | null = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      if ((node as Element).namespaceURI === SVG_NS &&
          SVG_NON_RENDERED[String((node as Element).localName || '')] === true) return true;
      node = node.parentNode;
    }
    return false;
  }
  function sizingDefFor(element: Element, name: string): SvgDef {
    if (name === 'width' || name === 'height') {
      if (sizingResolved(element, name)) return SVG_DEFS[name]!;
      return {kind: 'length', allowAuto: true, resolvePercent: false,
        initial: 'auto', axis: name === 'height' ? 'height' : 'width'};
    }
    return SVG_DEFS[name]!;
  }
  function specifiedSvgValue(element: Element, name: string, depth: number): string {
    var def = sizingDefFor(element, name);
    if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
      return def.initial;
    }
    var includeAttribute = true;
    var localName = String(element.localName || '');
    if ((name === 'width' || name === 'height') && !sizingResolved(element, name)) {
      includeAttribute = false;
    }
    if (name === 'cx' || name === 'cy') {
      includeAttribute = localName === 'circle' || localName === 'ellipse';
    } else if (name === 'r') {
      includeAttribute = localName === 'circle';
    } else if (name === 'rx' || name === 'ry') {
      includeAttribute = localName === 'ellipse' || localName === 'rect';
    } else if (name === 'd') {
      includeAttribute = localName === 'path';
    } else if (name === 'x' || name === 'y' || name === 'width' || name === 'height') {
      includeAttribute = localName === 'rect' || localName === 'image' ||
        localName === 'foreignObject' || localName === 'use';
    } else if (name === 'fill') {
      includeAttribute = localName !== 'animate' && localName !== 'animateMotion' &&
        localName !== 'animateTransform' && localName !== 'set';
    }
    var found = elementRaw(element, name, includeAttribute);
    if (found === null && name === 'font-family') {
      var fontNode: Element | null = element;
      while (fontNode !== null && fontNode !== undefined && fontNode.nodeType === 1) {
        var fontFound = elementRaw(fontNode, 'font', fontNode.namespaceURI === SVG_NS);
        if (fontFound !== null) {
          var fontText = String(fontFound.raw).trim();
          var familyMatch = /(?:^|\s)(?:[0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s*\/\s*[^\s]+)?\s+([\s\S]+)$/i.exec(fontText);
          if (familyMatch !== null) return familyMatch[1]!.trim();
        }
        fontNode = parentElementOf(fontNode);
      }
    }
    if (found === null && name === 'cursor' &&
        (localName === 'a' || localName === 'area') &&
        typeof element.hasAttribute === 'function' && element.hasAttribute('href')) {
      return 'pointer';
    }
    if (found !== null) {
      var text = String(found.raw).trim();
      var lower = text.toLowerCase();
      if (lower === 'inherit') {
        var inheritParent = parentElementOf(element);
        return inheritParent === null ? def.initial
          : specifiedSvgValue(inheritParent, name, depth + 1);
      }
      if (lower === 'initial' || lower === 'revert') return def.initial;
      if (lower === 'unset') {
        if (!def.inherited) return def.initial;
        var unsetParent = parentElementOf(element);
        return unsetParent === null ? def.initial
          : specifiedSvgValue(unsetParent, name, depth + 1);
      }
      var mode = found.source === 'attr' ||
        (found.source === 'animation' && (def.kind === 'd' || def.geom)) ? 'attribute' : 'specified';
      var normalized;
      if (name === 'width' || name === 'height') {
        normalized = normalizeLength(def, text, mode, {fontSize: 16});
      } else {
        if (name === 'path-length' && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
          text += 'px';
        }
        normalized = normalizeSvgSpecified(name, text, mode);
      }
      if (normalized !== null) return normalized;
    }
    if (def.inherited) {
      var inheritedParent = parentElementOf(element);
      if (inheritedParent !== null) {
        return specifiedSvgValue(inheritedParent, name, depth + 1);
      }
    }
    return def.initial;
  }
  function absolutizeCssUrls(value: string, element: Element): string {
    if (typeof value !== 'string' || value.toLowerCase().indexOf('url(') === -1) return value;
    var base = '';
    try {
      var document_ = element.ownerDocument || globalThis.document;
      base = document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI : (globalThis.location ? globalThis.location.href : '');
    } catch (error) { base = ''; }
    if (base === '' || typeof globalThis.URL !== 'function') return value;
    return value.replace(/url\(\s*([\"']?)([^\"')]*)\1\s*\)/gi,
      function (whole: string, quote: string, href: string): string {
        if (href === '' || href.charAt(0) === '#') return whole;
        try { return 'url(\"' + new globalThis.URL(href, base).href + '\")'; }
        catch (error) { return whole; }
      });
  }
  function absolutizeUrlValue(value: string, element: Element): string {
    if (typeof value !== 'string' || value.indexOf('url(') !== 0) return value;
    var match = /^url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(value);
    if (match === null) return value;
    var href = match[2];
    if (href === '') return value;
    try {
      var document_ = element.ownerDocument || globalThis.document;
      var base = document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI : (globalThis.location ? globalThis.location.href : '');
      if (base !== '' && typeof globalThis.URL === 'function') {
        var resolved = new globalThis.URL(href!, base).href;
        return 'url("' + resolved + '")' + value.slice(match[0].length);
      }
    } catch (error) {}
    return value;
  }
  function computedSvgValue(name: string, specified: string, element: Element, ctx: { resolvePercent?: boolean; fontSize?: number; rootFontSize?: number; viewport?: { width: number; height: number } }, colorValue: string): string {
    if (name === 'baseline-source') return 'auto';
    var def = sizingDefFor(element, name);
    if (def.kind === 'transform') {
      return parseTransformList(specified, 'computed') || 'none';
    }
    if (def.kind === 'd') {
      if (specified === 'none' || specified === '') return 'none';
      var pathText = specified;
      var wrapped = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(specified);
      if (wrapped !== null) pathText = wrapped[1]!;
      var formatted = typeof globalThis.__zipSvgPathAbsoluteString === 'function'
        ? (globalThis.__zipSvgPathAbsoluteString(pathText) as string | null) : null;
      if (formatted === null || formatted === undefined || formatted === '') return 'none';
      return 'path("' + formatted.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
    }
    if (def.kind === 'length') {
      if (sizingResolved(element, name) && inNonRenderedSvg(element)) return 'auto';
      if (specified === 'auto' && sizingResolved(element, name)) {
        return ctx.resolvePercent ? '0px' : 'auto';
      }
      return normalizeLength(def, specified, 'computed', ctx) as string;
    }
    if (def.kind === 'alpha') return normalizeAlpha(specified, 'computed') as string;
    if (def.kind === 'spacing') {
      return normalizeSvgSpecified(name, specified, 'computed') as string;
    }
    if (def.kind === 'dasharray') return normalizeDasharray(specified, 'computed', ctx) as string;
    if (def.kind === 'paint') {
      var paint = specified === 'currentcolor' ? colorValue : specified;
      if (COLOR_NAMES[paint] !== undefined) return COLOR_NAMES[paint]!;
      return absolutizeUrlValue(paint, element);
    }
    if (def.kind === 'color') {
      if (specified === 'currentcolor') return colorValue;
      if (specified === 'transparent') return 'rgba(0, 0, 0, 0)';
      if (COLOR_NAMES[specified] !== undefined) return COLOR_NAMES[specified];
      return specified;
    }
    if (def.kind === 'marker') return absolutizeUrlValue(specified, element);
    return specified;
  }

  function computedBackgroundColor(raw: string): string | null {
    var normalized = normalizeColor(raw);
    if (normalized === null) return null;
    var named = namedColorToRgb(normalized);
    if (named !== null) return named;
    if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
    return normalized;
  }

  function backgroundShorthandImage(raw: unknown): string {
    var text = String(raw);
    var depth = 0;
    var head = text;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) { head = text.slice(0, i); break; }
    }
    var match = /url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(head);
    if (match !== null) return match[0];
    if (/gradient\s*\(/i.test(head)) {
      var gradient = /([a-z-]*gradient\s*\([^)]*\))/i.exec(head);
      if (gradient !== null) return gradient[1]!;
    }
    return 'none';
  }

