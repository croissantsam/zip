  function isMathmlElement(element: TreeNode) {
    return element !== null && element !== undefined && element.nodeType === 1 &&
      element.namespaceURI === MATHML_NS;
  }
  function mathFontSize(element: TreeNode) {
    var size = parseLength(styleValue(element, 'font-size'), 16);
    return size !== null && size > 0 ? size : 16;
  }
  function mathFontFamily(element: TreeNode) {
    var node: TreeNode | null = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
      var family = styleValue(node, 'font-family');
      if (family !== '') return family;
      node = node.parentNode;
      depth++;
    }
    return '';
  }
  function mathUsesAhem(element: TreeNode) {
    return /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mathFontFamily(element));
  }
  function mathFirstFamily(element: TreeNode) {
    var family = mathFontFamily(element);
    if (family === '') return '';
    return family.split(',')[0]!.trim().replace(/^['"]+|['"]+$/g, '').toLowerCase();
  }
  interface MathFontConstants {
    axisHeight: number; fractionRuleThickness: number;
    fractionNumeratorGapMin: number; fractionDenominatorGapMin: number;
    fractionNumeratorDisplayStyleGapMin: number; fractionDenominatorDisplayStyleGapMin: number;
    fractionNumeratorShiftUp: number; fractionNumeratorDisplayStyleShiftUp: number;
    fractionDenominatorShiftDown: number; fractionDenominatorDisplayStyleShiftDown: number;
    stackTopShiftUp: number; stackTopDisplayStyleShiftUp: number;
    stackBottomShiftDown: number; stackBottomDisplayStyleShiftDown: number;
    stackGapMin: number; stackDisplayStyleGapMin: number;
  }
  function mathFontConstants(element: TreeNode, fontSize: number): MathFontConstants {
    var family = mathFirstFamily(element);
    var tables = (globalThis.__zipMathFonts || {}) as unknown as Record<string, { hasMath?: boolean; unitsPerEm?: number; [key: string]: unknown }>;
    var metrics = tables[family]!;
    var hasMath = metrics !== undefined && metrics !== null && (metrics.hasMath as boolean);
    var units = hasMath && metrics.unitsPerEm! > 0 ? metrics.unitsPerEm! : 1000;
    var scale = fontSize / units;
    var ahem = family === 'ahem' || mathUsesAhem(element);
    function read(name: string, fallback: number) {
      if (hasMath) {
        var value = metrics[name]!;
        if (typeof value === 'number' && isFinite(value)) return value * scale;
      }
      return fallback;
    }
    var axis = read('axisHeight', ahem ? 0.4 * fontSize : 0.25 * fontSize);
    var rule = read('fractionRuleThickness', ahem ? 0.02 * fontSize : 0.05 * fontSize);
    var gap = read('fractionNumeratorGapMin', ahem ? rule : 3 * rule);
    var denGap = read('fractionDenominatorGapMin', gap);
    var displayGap = read('fractionNumeratorDisplayStyleGapMin', 3 * rule);
    var denDisplayGap = read('fractionDenominatorDisplayStyleGapMin', displayGap);
    var stackGap = read('stackGapMin', 3 * rule);
    var stackDisplayGap = read('stackDisplayStyleGapMin', 7 * rule);
    return {
      axisHeight: axis,
      fractionRuleThickness: rule,
      fractionNumeratorGapMin: gap,
      fractionDenominatorGapMin: denGap,
      fractionNumeratorDisplayStyleGapMin: displayGap,
      fractionDenominatorDisplayStyleGapMin: denDisplayGap,
      fractionNumeratorShiftUp: read('fractionNumeratorShiftUp', 0),
      fractionNumeratorDisplayStyleShiftUp: read('fractionNumeratorDisplayStyleShiftUp', 0),
      fractionDenominatorShiftDown: read('fractionDenominatorShiftDown', 0),
      fractionDenominatorDisplayStyleShiftDown: read('fractionDenominatorDisplayStyleShiftDown', 0),
      stackTopShiftUp: read('stackTopShiftUp', 0),
      stackTopDisplayStyleShiftUp: read('stackTopDisplayStyleShiftUp', 0),
      stackBottomShiftDown: read('stackBottomShiftDown', 0),
      stackBottomDisplayStyleShiftDown: read('stackBottomDisplayStyleShiftDown', 0),
      stackGapMin: stackGap,
      stackDisplayStyleGapMin: stackDisplayGap
    };
  }
  function mathLinethickness(element: TreeNode, fontSize: number, constants: MathFontConstants) {
    var raw = element.getAttribute('linethickness');
    if (raw === null || raw === undefined) return constants.fractionRuleThickness;
    var text = String(raw).replace(/^\s+|\s+$/g, '');
    var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
    if (match === null) return constants.fractionRuleThickness;
    var value = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    var thickness;
    if (unit === '%') thickness = constants.fractionRuleThickness * value / 100;
    else {
      thickness = mathLength(element, text, fontSize);
      if (thickness === null) return constants.fractionRuleThickness;
    }
    return thickness > 0 ? thickness : 0;
  }
  function mathStretchyOperator(element: TreeNode) {
    var attr = element.getAttribute('stretchy');
    if (attr !== null && attr !== undefined) {
      var value = String(attr).trim().toLowerCase();
      if (value === 'false') return false;
      if (value === 'true') return true;
    }
    var text = String(element.textContent || '').trim();
    if (text.length === 0) return false;
    var code = text.charCodeAt(0);
    if (code >= 0x2190 && code <= 0x21FF) return true;
    if (code === 0x2A00 || code === 0x2A0C || code === 0x2A0E) return false;
    var stretchy = '()[]{}|/\\<>\u27E8\u27E9\u2308\u2309\u230A\u230B\u2016\u222B\u2211\u220F';
    return stretchy.indexOf(text.charAt(0)) >= 0;
  }
  function mathStretchRowOperators(node: MathLayoutNode) {
    for (var index = 0; index < node.children.length; index++) {
      var entry = node.children[index]!!;
      var child = entry.node;
      if (!child || !child.element || child.hidden) continue;
      var tag = String(child.element.localName || '').toLowerCase();
      if (tag !== 'mo' || child.width <= 0) continue;
      if (!mathStretchyOperator(child.element)) continue;
      var fontSize = mathFontSize(child.element);
      var constants = mathFontConstants(child.element, fontSize);
      var axis = constants.axisHeight;
      var symmetricAttr = child.element.getAttribute('symmetric');
      var symmetric = symmetricAttr === null || symmetricAttr === undefined ||
        String(symmetricAttr).trim().toLowerCase() !== 'false';
      if (symmetric) {
        var half = Math.max(node.ascent - axis, node.descent + axis);
        if (half > 0) {
          child.ascent = axis + half;
          child.descent = half - axis;
          if (child.descent < 0) child.descent = 0;
        }
      } else {
        if (node.ascent > child.ascent) child.ascent = node.ascent;
        if (node.descent > child.descent) child.descent = node.descent;
      }
    }
  }
  function mathLength(element: TreeNode, raw: unknown, basis: number | undefined) {
    if (raw === null || raw === undefined) return null;
    var text = String(raw).replace(/^\s+|\s+$/g, '');
    if (text === '') return null;
    var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
    if (match === null) return null;
    var number = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    var fontSize = element ? mathFontSize(element) : 16;
    var viewport = viewportRect();
    var factor;
    if (unit === '' || unit === 'px') factor = 1;
    else if (unit === 'em') factor = fontSize;
    else if (unit === 'ex') factor = fontSize * 0.5;
    else if (unit === 'ch') factor = fontSize * 0.5;
    else if (unit === 'cap') factor = fontSize * 0.7;
    else if (unit === 'ic') factor = fontSize;
    else if (unit === 'rem') factor = 16;
    else if (unit === 'cm') factor = 96 / 2.54;
    else if (unit === 'mm') factor = 96 / 25.4;
    else if (unit === 'q') factor = 96 / 101.6;
    else if (unit === 'in') factor = 96;
    else if (unit === 'pt') factor = 96 / 72;
    else if (unit === 'pc') factor = 16;
    else if (unit === 'vw' || unit === 'vi') factor = viewport.width / 100;
    else if (unit === 'vh' || unit === 'vb') factor = viewport.height / 100;
    else if (unit === 'vmin') factor = Math.min(viewport.width, viewport.height) / 100;
    else if (unit === 'vmax') factor = Math.max(viewport.width, viewport.height) / 100;
    else if (unit === '%') factor = (basis === undefined ? fontSize : basis) / 100;
    else if (unit === 'lh' || unit === 'rlh') {
      var lineElement: TreeNode | null = unit === 'lh' ? element :
        (element && element.ownerDocument ? (element.ownerDocument.documentElement as unknown as TreeNode) : null);
      var lineSize = lineElement ? parseLength(styleValue(lineElement, 'line-height'),
        lineElement === element ? fontSize : 16) : null;
      factor = lineSize !== null && lineSize > 0 ? lineSize :
        (unit === 'lh' ? fontSize * 1.2 : 19.2);
    } else return null;
    return number * factor;
  }
  function mathMathLength(element: TreeNode, raw: unknown, basis: number | undefined, fontSize: number) {
    if (raw === null || raw === undefined) return null;
    var text = String(raw).replace(/^\s+|\s+$/g, '');
    if (text === '' || text.indexOf('%') !== -1) return null;
    return mathLength(element, text, basis);
  }
  function mathTextWidth(element: TreeNode, text: string, fontSize: number) {
    var ahem = mathUsesAhem(element);
    var width = 0;
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (ahem) width += fontSize;
      else if (code === 32) width += fontSize * 0.25;
      else if (code >= 0x41 && code <= 0x5A) width += fontSize * 0.72;
      else if (code >= 0x61 && code <= 0x7A) width += fontSize * 0.5;
      else if (code >= 0x30 && code <= 0x39) width += fontSize * 0.5;
      else if (code >= 0x391) width += fontSize * 0.65;
      else width += fontSize * 0.55;
    }
    return width;
  }
  function mathDirection(element: TreeNode) {
    var own = styleValue(element, 'direction').toLowerCase();
    if (own === 'rtl') return 'rtl';
    var rawStyle = element.getAttribute ? String(element.getAttribute('style') || '') : '';
    if (/(?:^|;)\s*direction\s*:\s*ltr\b/i.test(rawStyle)) return 'ltr';
    var ownDir = element.getAttribute ? element.getAttribute('dir') : null;
    if (ownDir !== null && ownDir !== undefined && String(ownDir).trim().toLowerCase() === 'ltr') {
      return 'ltr';
    }
    var node: TreeNode | null = element;
    var guard = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
      var attr = typeof node.getAttribute === 'function' ? node.getAttribute('dir') : null;
      if (attr !== null && attr !== undefined && String(attr).trim().toLowerCase() === 'rtl') {
        return 'rtl';
      }
      if (styleValue(node, 'direction').toLowerCase() === 'rtl') return 'rtl';
      node = node.parentNode;
      guard++;
    }
    return own === 'ltr' ? 'ltr' : 'ltr';
  }
  function mathVisibleChildren(element: TreeNode): TreeNode[] {
    var children = flatElementChildren(element);
    var out: TreeNode[] = [];
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (!isMathmlElement(child)) continue;
      if (styleValue(child, 'display').toLowerCase() === 'none') continue;
      var position = styleValue(child, 'position').toLowerCase();
      if (position === 'absolute' || position === 'fixed') continue;
      out.push(child);
    }
    return out;
  }
  function applyMathBox(element: TreeNode, node: MathLayoutNode) {
    var basis = node.width;
    var boxTag = String(element.localName || '').toLowerCase();
    var attrAscent = node.ascent;
    var intrinsicWidth = node.width;
    var widthStyle = parseLength(styleValue(element, 'width'), basis);
    if (widthStyle === null) widthStyle = parseLength(styleValue(element, 'inline-size'), basis);
    var heightStyle = parseLength(styleValue(element, 'height'), basis);
    if (heightStyle === null) heightStyle = parseLength(styleValue(element, 'block-size'), basis);
    var contentWidth = node.width;
    var contentHeight = node.ascent + node.descent;
    if (widthStyle !== null && widthStyle >= 0) contentWidth = widthStyle;
    if (heightStyle !== null && heightStyle >= 0) contentHeight = heightStyle;
    var contain = styleValue(element, 'contain').toLowerCase();
    if (/(^|\s)size(\s|$)/.test(contain)) {
      var intrinsic = parseLength(styleValue(element, 'contain-intrinsic-inline-size'), contentWidth);
      if (intrinsic !== null && intrinsic >= 0) contentWidth = intrinsic;
    }
    var maxW = parseLength(styleValue(element, 'max-width'), basis);
    if (maxW === null) maxW = parseLength(styleValue(element, 'max-inline-size'), basis);
    if (maxW !== null && maxW >= 0 && contentWidth > maxW) contentWidth = maxW;
    var minW = parseLength(styleValue(element, 'min-width'), basis);
    if (minW === null) minW = parseLength(styleValue(element, 'min-inline-size'), basis);
    if (minW !== null && minW >= 0 && contentWidth < minW) contentWidth = minW;
    var maxH = parseLength(styleValue(element, 'max-height'), basis);
    if (maxH === null) maxH = parseLength(styleValue(element, 'max-block-size'), basis);
    if (maxH !== null && maxH >= 0 && contentHeight > maxH) contentHeight = maxH;
    var minH = parseLength(styleValue(element, 'min-height'), basis);
    if (minH === null) minH = parseLength(styleValue(element, 'min-block-size'), basis);
    if (minH !== null && minH >= 0 && contentHeight < minH) contentHeight = minH;
    var ascent = node.ascent;
    var descent = node.descent;
    var total = ascent + descent;
    if (boxTag === 'mspace' && heightStyle !== null && heightStyle >= 0) {
      ascent = attrAscent;
      descent = contentHeight - ascent;
    } else if ((heightStyle !== null && heightStyle >= 0) ||
        (maxH !== null && maxH >= 0 && total > maxH) ||
        (minH !== null && minH >= 0 && total < minH)) {
      if (total > 0) {
        var ratio = ascent / total;
        ascent = contentHeight * ratio;
        descent = contentHeight - ascent;
      } else {
        ascent = contentHeight;
        descent = 0;
      }
    }
    if (node.centerChildren && contentWidth !== intrinsicWidth) {
      var adjustX = (contentWidth - intrinsicWidth) / 2;
      for (var ca = 0; ca < node.children.length; ca++) {
        node.children[ca]!!.dx += adjustX;
      }
    }
    node.margin = parseSides(element, 'margin', basis, 0);
    var padding = parseSides(element, 'padding', basis, 0);
    var border = borderSides(element, basis);
    node.innerWidth = contentWidth;
    node.innerAscent = ascent;
    node.innerDescent = descent;
    node.insetLeft = border.left + padding.left;
    node.padding = padding;
    node.border = border;
    node.width = contentWidth + padding.left + padding.right + border.left + border.right;
    node.ascent = ascent + padding.top + border.top;
    node.descent = descent + padding.bottom + border.bottom;
    return node;
  }
  function buildMathRow(element: TreeNode, node: MathLayoutNode) {
    buildMathRowChildren(element, node, mathVisibleChildren(element));
  }
  function mathIsMrowLikeTag(tag: string) {
    return tag === 'mrow' || tag === 'mstyle' || tag === 'mphantom' ||
      tag === 'mpadded' || tag === 'merror' || tag === 'maction' ||
      tag === 'semantics' || tag === 'a' || tag === 'unknown' ||
      tag === 'mfenced' || tag === 'none' || tag === 'mprescripts';
  }
  function mathIsSpaceLikeElement(element: TreeNode) {
    if (!element || !isMathmlElement(element)) return false;
    var tag = String(element.localName || '').toLowerCase();
    if (tag === 'mspace' || tag === 'mtext' || tag === 'none' ||
        tag === 'mprescripts' || tag === 'annotation' || tag === 'annotation-xml') {
      return true;
    }
    if (!mathIsMrowLikeTag(tag)) return false;
    var kids = mathVisibleChildren(element);
    for (var si = 0; si < kids.length; si++) {
      if (!mathIsSpaceLikeElement(kids[si]!!)) return false;
    }
    return true;
  }
  function mathIsEmbellishedContainerTag(tag: string) {
    return mathIsMrowLikeTag(tag) || tag === 'mfrac' ||
      tag === 'msub' || tag === 'msup' ||
      tag === 'msubsup' || tag === 'munder' || tag === 'mover' ||
      tag === 'munderover' || tag === 'mmultiscripts' || tag === 'menclose';
  }
  function mathCoreMo(element: TreeNode): TreeNode | null {
    if (!element || !isMathmlElement(element)) return null;
    var tag = String(element.localName || '').toLowerCase();
    if (tag === 'mo') return element;
    if (!mathIsEmbellishedContainerTag(tag)) return null;
    var kids = mathVisibleChildren(element);
    if (kids.length === 0) return null;
    if (mathIsMrowLikeTag(tag)) {
      var core = null;
      for (var ci = 0; ci < kids.length; ci++) {
        if (mathIsSpaceLikeElement(kids[ci]!!)) continue;
        if (core !== null) return null;
        core = mathCoreMo(kids[ci]!!);
        if (core === null) return null;
      }
      return core;
    }
    return mathCoreMo(kids[0]!);
  }
  function buildMathRowChildren(element: TreeNode, node: MathLayoutNode, children: TreeNode[]) {
    var cursor = 0;
    var ascent = 0;
    var descent = 0;
    var tag = String(element.localName || '').toLowerCase();
    var suppressSpacing = mathIsMrowLikeTag(tag) &&
      mathCoreMo(element) !== null;
    for (var index = 0; index < children.length; index++) {
      var childNode = buildMathNode(children[index]!!);
      if (childNode.hidden) continue;
      var childMargin = childNode.margin || {top: 0, right: 0, bottom: 0, left: 0};
      var lspace = suppressSpacing ? 0 : (childNode.lspace || 0) + childMargin.left;
      var rspace = suppressSpacing ? 0 : (childNode.rspace || 0) + childMargin.right;
      cursor += lspace;
      node.children.push({node: childNode, dx: cursor, dy: 0});
      cursor += childNode.width + rspace;
      if (childNode.ascent + childMargin.top > ascent) {
        ascent = childNode.ascent + childMargin.top;
      }
      if (childNode.descent + childMargin.bottom > descent) {
        descent = childNode.descent + childMargin.bottom;
      }
    }
    node.width = cursor;
    node.ascent = ascent;
    node.descent = descent;
    mathStretchRowOperators(node);
    return node;
  }
  function buildMathScript(element: TreeNode, node: MathLayoutNode, tag: string) {
    var kids = mathVisibleChildren(element);
    var base: MathLayoutNode = kids.length > 0 ? buildMathNode(kids[0]!)
      : {element: null, width: 0, ascent: 0, descent: 0, children: []};
    var scripts = [];
    for (var index = 1; index < kids.length; index++) {
      scripts.push(buildMathNode(kids[index]!));
    }
    var baseFont = kids.length > 0 ? mathFontSize(kids[0]!) : mathFontSize(element);
    var movable = false;
    if (tag === 'munder' || tag === 'mover' || tag === 'munderover') {
      var baseElement: TreeNode | null = kids.length > 0 ? kids[0]! : null;
      var limits = baseElement ? String(baseElement.getAttribute('movablelimits') || '').toLowerCase() : '';
      movable = limits === 'true' &&
        styleValue(baseElement!, 'math-style').toLowerCase() !== 'normal';
    }
    if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' || (movable && scripts.length > 0)) {
      var sub = null;
      var sup = null;
      if (tag === 'msub' || tag === 'munder') sub = scripts[0] || null;
      else if (tag === 'msup' || tag === 'mover') sup = scripts[0] || null;
      else {
        sub = scripts[0] || null;
        sup = scripts[1] || null;
      }
      var shifts = mathScriptShifts(base, sub, sup, baseFont);
      node.width = base.width;
      node.children.push({node: base, dx: 0, dy: 0});
      node.ascent = base.ascent;
      node.descent = base.descent;
      var scriptX = base.width;
      if (sub !== null && !sub.hidden) {
        node.children.push({node: sub, dx: scriptX, dy: shifts.sub});
        if (sub.width > node.width - base.width) node.width = base.width + sub.width;
        if (sub.ascent - shifts.sub > node.ascent) node.ascent = sub.ascent - shifts.sub;
        if (sub.descent + shifts.sub > node.descent) node.descent = sub.descent + shifts.sub;
      }
      if (sup !== null && !sup.hidden) {
        node.children.push({node: sup, dx: scriptX, dy: shifts.sup});
        if (sup.width > node.width - base.width) node.width = base.width + sup.width;
        if (sup.ascent - shifts.sup > node.ascent) node.ascent = sup.ascent - shifts.sup;
        if (sup.descent + shifts.sup > node.descent) node.descent = sup.descent + shifts.sup;
      }
      return;
    }
    node.centerChildren = true;
    var maxWidth = base.width;
    for (var w = 0; w < scripts.length; w++) {
      if (scripts[w]!.width > maxWidth) maxWidth = scripts[w]!.width;
    }
    var gap = baseFont * 0.05;
    var under = null;
    var over = null;
    if (tag === 'munder' || tag === 'munderover') {
      under = scripts[0] || null;
      if (tag === 'munderover') over = scripts[1] || null;
    } else if (tag === 'mover') over = scripts[0] || null;
    node.ascent = base.ascent;
    node.descent = base.descent;
    if (over !== null) {
      node.children.push({node: over, dx: (maxWidth - over.width) / 2,
        dy: -(base.ascent + gap + over.descent)});
      node.ascent = base.ascent + gap + over.ascent + over.descent;
    }
    if (under !== null) {
      node.children.push({node: under, dx: (maxWidth - under.width) / 2,
        dy: base.descent + gap + under.ascent});
      node.descent = base.descent + gap + under.ascent + under.descent;
    }
    node.children.unshift({node: base, dx: (maxWidth - base.width) / 2, dy: 0});
    node.width = maxWidth;
  }
  interface MathRow { element: TreeNode; cells: MathLayoutNode[]; ascent: number; descent: number; }
  function buildMathTable(element: TreeNode, node: MathLayoutNode) {
    var rows: MathRow[] = [];
    var children = mathVisibleChildren(element);
    for (var r = 0; r < children.length; r++) {
      if (String(children[r]!.localName || '').toLowerCase() !== 'mtr') continue;
      var cells: MathLayoutNode[] = [];
      var rowKids = mathVisibleChildren(children[r]!!);
      for (var c = 0; c < rowKids.length; c++) {
        if (String(rowKids[c]!!.localName || '').toLowerCase() !== 'mtd') continue;
        cells.push(buildMathNode(rowKids[c]!!));
      }
      rows.push({element: children[r]!!, cells: cells, ascent: 0, descent: 0});
    }
    var columnWidths: number[] = [];
    for (var r2 = 0; r2 < rows.length; r2++) {
      for (var c2 = 0; c2 < rows[r2]!!.cells.length; c2++) {
        var width = rows[r2]!!.cells[c2]!!.width;
        if (!(columnWidths[c2]! >= width)) columnWidths[c2]! = width;
      }
    }
    var totalWidth = 0;
    for (var ci = 0; ci < columnWidths.length; ci++) totalWidth += columnWidths[ci]! || 0;
    for (var r3 = 0; r3 < rows.length; r3++) {
      var rowAscent = 0;
      var rowDescent = 0;
      for (var c3 = 0; c3 < rows[r3]!!.cells.length; c3++) {
        var cell = rows[r3]!!.cells[c3]!!;
        var colWidth = columnWidths[c3]! || 0;
        if (colWidth > cell.width) {
          var extra = colWidth - cell.width;
          cell.width = colWidth;
          cell.innerWidth = (cell.innerWidth === undefined ? cell.width - extra : cell.innerWidth) + extra;
          cell.insetLeft = (cell.insetLeft || 0) + extra / 2;
        }
        if (cell.ascent > rowAscent) rowAscent = cell.ascent;
        if (cell.descent > rowDescent) rowDescent = cell.descent;
      }
      rows[r3]!!.ascent = rowAscent;
      rows[r3]!!.descent = rowDescent;
      rows[r3]!!.cells.forEach(function (cellNode: MathLayoutNode, index: number) {
        cellNode.columnX = 0;
      });
    }
    var yCursor = 0;
    var first = true;
    var minTop = 0;
    var maxBottom = 0;
    for (var r4 = 0; r4 < rows.length; r4++) {
      var row4 = rows[r4]!!;
      var baseline = first ? 0 : yCursor + row4.ascent;
      first = false;
      yCursor = baseline + row4.descent;
      if (baseline - row4.ascent < minTop) minTop = baseline - row4.ascent;
      if (baseline + row4.descent > maxBottom) maxBottom = baseline + row4.descent;
      var rowNode: MathLayoutNode = {element: row4.element, width: totalWidth,
        ascent: row4.ascent, descent: row4.descent, children: []};
      var colX = 0;
      for (var c4 = 0; c4 < row4.cells.length; c4++) {
        rowNode.children.push({node: row4.cells[c4]!!, dx: colX, dy: 0});
        colX += columnWidths[c4]! || 0;
      }
      node.children.push({node: rowNode, dx: 0, dy: baseline});
    }
    node.width = totalWidth;
    node.ascent = -minTop;
    node.descent = maxBottom;
  }
  function mathScriptShifts(base: MathLayoutNode, sub: MathLayoutNode | null, sup: MathLayoutNode | null, fontSize: number) {
    var gap = fontSize * 0.1;
    var result = {sub: 0, sup: 0};
    if (sub !== null && !sub.hidden) {
      result.sub = Math.max(base.descent,
        sub.ascent - base.ascent + gap);
    }
    if (sup !== null && !sup.hidden) {
      result.sup = -Math.max(base.ascent,
        sup.descent - base.descent + gap);
    }
    if (sub !== null && !sub.hidden && sup !== null && !sup.hidden) {
      var subTop = result.sub - sub.ascent;
      var supBottom = result.sup + sup.descent;
      if (subTop <= supBottom) {
        result.sub += supBottom - subTop + gap;
      }
    }
    return result;
  }
  function buildMathMultiscripts(element: TreeNode, node: MathLayoutNode) {
    var all: TreeNode[] = [];
    var rawKids = flatElementChildren(element);
    for (var i = 0; i < rawKids.length; i++) {
      var child = rawKids[i]!;
      if (!isMathmlElement(child)) continue;
      if (styleValue(child, 'display').toLowerCase() === 'none') continue;
      var pos = styleValue(child, 'position').toLowerCase();
      if (pos === 'absolute' || pos === 'fixed') continue;
      all.push(child);
    }
    var base: MathLayoutNode = all.length > 0 ? buildMathNode(all[0]!)
      : {element: null, width: 0, ascent: 0, descent: 0, children: []};
    var post: MathLayoutNode[] = [];
    var pre: MathLayoutNode[] = [];
    var current: MathLayoutNode[] = post;
    var prescriptNode: MathLayoutNode | null = null;
    for (var j = 1; j < all.length; j++) {
      var name = String(all[j]!!.localName || '').toLowerCase();
      if (name === 'mprescripts') {
        if (prescriptNode === null) prescriptNode = buildMathNode(all[j]!!);
        current = pre;
        continue;
      }
      current.push(buildMathNode(all[j]!!));
    }
    function pairs(list: MathLayoutNode[]): Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> {
      var out: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> = [];
      for (var k = 0; k < list.length; k += 2) {
        out.push({sub: list[k]! || null, sup: list[k + 1] || null});
      }
      return out;
    }
    var postPairs = pairs(post);
    var prePairs = pairs(pre);
    var fontSize = mathFontSize(element);
    function pairWidth(pair: { sub: MathLayoutNode | null; sup: MathLayoutNode | null }) {
      var width = 0;
      if (pair.sub !== null && !pair.sub.hidden && pair.sub.width > width) width = pair.sub.width;
      if (pair.sup !== null && !pair.sup.hidden && pair.sup.width > width) width = pair.sup.width;
      return width;
    }
    var preWidth = 0;
    for (var pr = 0; pr < prePairs.length; pr++) preWidth += pairWidth(prePairs[pr]!!);
    var postWidth = 0;
    for (var po = 0; po < postPairs.length; po++) postWidth += pairWidth(postPairs[po]!!);
    var baseX = preWidth;
    node.children.push({node: base, dx: baseX, dy: 0});
    node.width = preWidth + base.width + postWidth;
    node.ascent = base.ascent;
    node.descent = base.descent;
    function placePairs(list: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }>, startX: number) {
      var x = startX;
      for (var index = 0; index < list.length; index++) {
        var pair = list[index]!!;
        var width = pairWidth(pair);
        var shifts = mathScriptShifts(base, pair.sub, pair.sup, fontSize);
        if (pair.sub !== null && !pair.sub.hidden) {
          node.children.push({node: pair.sub, dx: x, dy: shifts.sub});
          if (pair.sub.ascent - shifts.sub > node.ascent) {
            node.ascent = pair.sub.ascent - shifts.sub;
          }
          if (pair.sub.descent + shifts.sub > node.descent) {
            node.descent = pair.sub.descent + shifts.sub;
          }
        }
        if (pair.sup !== null && !pair.sup.hidden) {
          node.children.push({node: pair.sup, dx: x, dy: shifts.sup});
          if (pair.sup.ascent - shifts.sup > node.ascent) {
            node.ascent = pair.sup.ascent - shifts.sup;
          }
          if (pair.sup.descent + shifts.sup > node.descent) {
            node.descent = pair.sup.descent + shifts.sup;
          }
        }
        x += width;
      }
    }
    placePairs(prePairs, 0);
    placePairs(postPairs, baseX + base.width);
    if (prescriptNode !== null) {
      var baseCenter = (base.descent - base.ascent) / 2;
      var prescriptCenter = (prescriptNode.descent - prescriptNode.ascent) / 2;
      var prescriptX = mathDirection(element) === 'rtl'
        ? baseX + base.width - prescriptNode.width : baseX;
      node.children.push({node: prescriptNode, dx: prescriptX,
        dy: baseCenter - prescriptCenter});
    }
  }
