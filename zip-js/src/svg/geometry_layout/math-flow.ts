  interface MathSides { top: number; right: number; bottom: number; left: number; }
  interface MathLayoutNode {
    element: TreeNode | null;
    width: number;
    ascent: number;
    descent: number;
    children: Array<{ node: MathLayoutNode; dx: number; dy: number }>;
    hidden?: boolean;
    lspace?: number;
    rspace?: number;
    text?: string;
    centerChildren?: boolean;
    innerAscent?: number;
    innerDescent?: number;
    innerWidth?: number;
    insetLeft?: number;
    margin?: MathSides;
    padding?: MathSides;
    border?: MathSides;
    columnX?: number;
  }
  interface FlowBox {
    kind: string;
    element: TreeNode | null;
    x: number;
    y: number;
    width: number;
    height: number;
    contentX: number;
    contentY: number;
    contentWidth: number;
    contentHeight: number;
    margin: MathSides;
    padding: MathSides;
    border: MathSides;
    heightFixed?: boolean;
    paddingBox?: { x: number; y: number; width: number; height: number };
  }
  function buildMathNode(element: TreeNode) {
    var node = buildMathNodeInner(element);
    if (node && !node.hidden && element && isMathmlElement(element)) {
      var embellishedTag = String(element.localName || '').toLowerCase();
      if (embellishedTag !== 'mo' && mathIsEmbellishedContainerTag(embellishedTag)) {
        var coreMo = mathCoreMo(element);
        if (coreMo !== null) {
          var coreFont = mathFontSize(coreMo);
          var coreL = mathLength(coreMo, coreMo.getAttribute('lspace'), coreFont);
          var coreR = mathLength(coreMo, coreMo.getAttribute('rspace'), coreFont);
          node.lspace = coreL !== null && coreL > 0 ? coreL : 0;
          node.rspace = coreR !== null && coreR > 0 ? coreR : 0;
        }
      }
    }
    return node;
  }
  function buildMathNodeInner(element: TreeNode) {
    var node: MathLayoutNode = {element: element, width: 0, ascent: 0, descent: 0, children: []};
    if (!element || !isMathmlElement(element)) return node;
    if (styleValue(element, 'display').toLowerCase() === 'none') {
      node.hidden = true;
      return node;
    }
    var tag = String(element.localName || '').toLowerCase();
    var parentTag = element.parentNode && element.parentNode.nodeType === 1
      ? String(element.parentNode.localName || '').toLowerCase() : '';
    if ((tag === 'none' && parentTag === 'mmultiscripts') ||
        tag === 'annotation' || tag === 'annotation-xml') {
      node.hidden = true;
      return node;
    }
    var fontSize = mathFontSize(element);
    var fixedChildren = tag === 'mfrac' || tag === 'mroot' || tag === 'msub' ||
      tag === 'msup' || tag === 'munder' || tag === 'mover' ? 2
      : (tag === 'msubsup' || tag === 'munderover' ? 3 : -1);
    if (fixedChildren !== -1 && mathVisibleChildren(element).length !== fixedChildren) {
      buildMathRow(element, node);
      return applyMathBox(element, node);
    }
    if (tag === 'mmultiscripts') {
      var scriptKids = mathVisibleChildren(element);
      var prescripts = 0;
      var prescriptsFirst = false;
      for (var sk = 0; sk < scriptKids.length; sk++) {
        if (String(scriptKids[sk]!.localName || '').toLowerCase() === 'mprescripts') {
          prescripts++;
          if (sk === 0) prescriptsFirst = true;
        }
      }
      var scriptsWithoutPrescripts = scriptKids.length - prescripts;
      if (prescriptsFirst || prescripts > 1 || scriptsWithoutPrescripts % 2 === 0) {
        buildMathRow(element, node);
        return applyMathBox(element, node);
      }
    }
    if (tag === 'mspace') {
      var widthAttr = mathLength(element, element.getAttribute('width'), fontSize);
      var heightAttr = mathLength(element, element.getAttribute('height'), fontSize);
      var depthAttr = mathLength(element, element.getAttribute('depth'), fontSize);
      node.width = widthAttr !== null && widthAttr > 0 ? widthAttr : 0;
      node.ascent = heightAttr !== null && heightAttr > 0 ? heightAttr : 0;
      node.descent = depthAttr !== null && depthAttr > 0 ? depthAttr : 0;
      return applyMathBox(element, node);
    }
    if (tag === 'mi' || tag === 'mn' || tag === 'mo' || tag === 'mtext' || tag === 'ms') {
      var text = element.textContent || '';
      node.width = mathTextWidth(element, text, fontSize);
      if (tag === 'ms') node.width += fontSize * 0.5;
      node.ascent = fontSize * 0.8;
      node.descent = fontSize * 0.2;
      node.text = text;
      if (tag === 'mo') {
        var l = mathLength(element, element.getAttribute('lspace'), fontSize);
        var r = mathLength(element, element.getAttribute('rspace'), fontSize);
        node.lspace = l !== null && l > 0 ? l : 0;
        node.rspace = r !== null && r > 0 ? r : 0;
      }
      return applyMathBox(element, node);
    }
    if (tag === 'mfrac') {
      node.centerChildren = true;
      var kids = mathVisibleChildren(element);
      var numerator = kids.length > 0 ? buildMathNode(kids[0]!)
        : {element: null, width: 0, ascent: 0, descent: 0, children: []};
      var denominator = kids.length > 1 ? buildMathNode(kids[1]!)
        : {element: null, width: 0, ascent: 0, descent: 0, children: []};
      var constants = mathFontConstants(element, fontSize);
      var axis = constants.axisHeight;
      var thickness = mathLinethickness(element, fontSize, constants);
      var displayStyle = styleValue(element, 'math-style').toLowerCase() !== 'compact';
      node.width = Math.max(numerator.width, denominator.width);
      var numeratorShift;
      var denominatorShift;
      if (thickness > 0) {
        var halfRule = thickness / 2;
        numeratorShift = Math.max(
          displayStyle ? constants.fractionNumeratorDisplayStyleShiftUp
            : constants.fractionNumeratorShiftUp,
          axis + halfRule +
            (displayStyle ? constants.fractionNumeratorDisplayStyleGapMin
              : constants.fractionNumeratorGapMin) + numerator.descent);
        denominatorShift = Math.max(
          displayStyle ? constants.fractionDenominatorDisplayStyleShiftDown
            : constants.fractionDenominatorShiftDown,
          halfRule +
            (displayStyle ? constants.fractionDenominatorDisplayStyleGapMin
              : constants.fractionDenominatorGapMin) +
            denominator.ascent - axis);
        node.ascent = Math.max(numeratorShift + numerator.ascent,
          -denominatorShift + denominator.ascent, axis + halfRule);
        node.descent = Math.max(-numeratorShift + numerator.descent,
          denominatorShift + denominator.descent, -axis + halfRule, 0);
      } else {
        var topShift = displayStyle ? constants.stackTopDisplayStyleShiftUp
          : constants.stackTopShiftUp;
        var bottomShift = displayStyle ? constants.stackBottomDisplayStyleShiftDown
          : constants.stackBottomShiftDown;
        var gap = (bottomShift - denominator.ascent) +
          (topShift - numerator.descent);
        var gapMin = displayStyle ? constants.stackDisplayStyleGapMin
          : constants.stackGapMin;
        if (gapMin - gap > 0) {
          var delta = gapMin - gap;
          topShift += delta / 2;
          bottomShift += delta - delta / 2;
        }
        numeratorShift = topShift;
        denominatorShift = bottomShift;
        node.ascent = Math.max(numeratorShift + numerator.ascent,
          -denominatorShift + denominator.ascent);
        node.descent = Math.max(-numeratorShift + numerator.descent,
          denominatorShift + denominator.descent, 0);
      }
      node.children.push({node: numerator, dx: (node.width - numerator.width) / 2,
        dy: -numeratorShift});
      node.children.push({node: denominator, dx: (node.width - denominator.width) / 2,
        dy: denominatorShift});
      return applyMathBox(element, node);
    }
    if (tag === 'msqrt' || tag === 'mroot') {
      var rootKids = mathVisibleChildren(element);
      var base;
      if (tag === 'msqrt' && rootKids.length > 1) {
        base = {element: null, width: 0, ascent: 0, descent: 0, children: []};
        buildMathRowChildren(element, base, rootKids);
      } else {
        base = rootKids.length > 0 ? buildMathNode(rootKids[0]!)
          : {element: null, width: 0, ascent: 0, descent: 0, children: []};
      }
      var radical = fontSize * 0.6;
      node.width = base.width + radical;
      node.ascent = base.ascent + fontSize * 0.1;
      node.descent = base.descent + fontSize * 0.05;
      node.children.push({node: base, dx: radical, dy: 0});
      if (tag === 'mroot' && rootKids.length > 1) {
        var degree = buildMathNode(rootKids[1]!);
        node.width += degree.width * 0.5;
        if (base.ascent + degree.ascent * 0.5 > node.ascent) {
          node.ascent = base.ascent + degree.ascent * 0.5;
        }
        node.children.push({node: degree, dx: radical * 0.1,
          dy: -(base.ascent + degree.descent * 0.5)});
      }
      return applyMathBox(element, node);
    }
    if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' ||
        tag === 'munder' || tag === 'mover' || tag === 'munderover') {
      buildMathScript(element, node, tag);
      return applyMathBox(element, node);
    }
    if (tag === 'mmultiscripts') {
      buildMathMultiscripts(element, node);
      return applyMathBox(element, node);
    }
    if (tag === 'mpadded') {
      buildMathRow(element, node);
      var mpaddedWidth = mathMathLength(element, element.getAttribute('width'), node.width, fontSize);
      if (mpaddedWidth !== null && mpaddedWidth >= 0) node.width = mpaddedWidth;
      var mpaddedHeight = mathMathLength(element, element.getAttribute('height'), node.ascent, fontSize);
      if (mpaddedHeight !== null && mpaddedHeight >= 0) node.ascent = mpaddedHeight;
      var mpaddedDepth = mathMathLength(element, element.getAttribute('depth'), node.descent, fontSize);
      if (mpaddedDepth !== null && mpaddedDepth >= 0) node.descent = mpaddedDepth;
      var mpaddedLspace = mathMathLength(element, element.getAttribute('lspace'), node.width, fontSize);
      var mpaddedVoffset = mathMathLength(element, element.getAttribute('voffset'), node.ascent, fontSize);
      var shiftX = 0;
      var shiftY = 0;
      if (mpaddedLspace !== null && mpaddedLspace > 0) {
        shiftX = mathDirection(element) === 'rtl'
          ? -mpaddedLspace : mpaddedLspace;
      }
      if (mpaddedVoffset !== null) shiftY = -mpaddedVoffset;
      if (shiftX !== 0 || shiftY !== 0) {
        for (var mpi = 0; mpi < node.children.length; mpi++) {
          node.children[mpi]!.dx += shiftX;
          node.children[mpi]!.dy += shiftY;
        }
      }
      return applyMathBox(element, node);
    }
    if (tag === 'mphantom') {
      buildMathRow(element, node);
      return applyMathBox(element, node);
    }
    if (tag === 'mtable') {
      buildMathTable(element, node);
      return applyMathBox(element, node);
    }
    buildMathRow(element, node);
    if (tag === 'math') node.centerChildren = true;
    return applyMathBox(element, node);
  }
  function placeMathNode(node: MathLayoutNode, x: number, baselineY: number, boxes: Map<TreeNode, FlowBox>) {
    if (!node || node.hidden) return;
    if (node.element) {
      var padding = node.padding || {top: 0, right: 0, bottom: 0, left: 0};
      var border = node.border || {top: 0, right: 0, bottom: 0, left: 0};
      var innerAscent = node.innerAscent === undefined ? node.ascent : node.innerAscent;
      var innerDescent = node.innerDescent === undefined ? node.descent : node.innerDescent;
      boxes.set(node.element, {
        kind: 'math', element: node.element,
        x: x, y: baselineY - node.ascent,
        width: node.width, height: node.ascent + node.descent,
        contentX: x + border.left + padding.left,
        contentY: baselineY - innerAscent,
        contentWidth: node.innerWidth === undefined ? node.width : node.innerWidth,
        contentHeight: innerAscent + innerDescent,
        margin: node.margin || {top: 0, right: 0, bottom: 0, left: 0},
        padding: padding, border: border,
        paddingBox: {
          x: x + border.left, y: baselineY - node.ascent + border.top,
          width: node.width - border.left - border.right,
          height: node.ascent + node.descent - border.top - border.bottom
        }
      });
    }
    var offsetX = x + (node.insetLeft || 0);
    for (var index = 0; index < node.children.length; index++) {
      var child = node.children[index]!;
      placeMathNode(child.node, offsetX + child.dx, baselineY + child.dy, boxes);
    }
  }
  function outerHintWidth(element: TreeNode, basis: number | undefined) {
    if (element.namespaceURI === MATHML_NS) {
      var mathNode = buildMathNode(element);
      var mathMargin = parseSides(element, 'margin', basis, 0);
      return mathMargin.left + mathMargin.right + mathNode.width;
    }
    if (element.namespaceURI === SVG_NS && element.localName === 'svg') {
      var margin = parseSides(element, 'margin', basis, 0);
      var padding = parseSides(element, 'padding', basis, 0);
      var border = borderSides(element, basis);
      var content = parseLength(styleValue(element, 'width'), basis);
      if (content === null) content = parseLength(element.getAttribute('width'), basis);
      if (content === null) content = 300;
      return margin.left + margin.right + padding.left + padding.right +
        border.left + border.right + Math.max(0, content);
    }
    if (element.namespaceURI === HTML_NS) {
      var ownMargin = parseSides(element, 'margin', basis, 0);
      var ownPadding = parseSides(element, 'padding', basis, 0);
      var ownBorder = borderSides(element, basis);
      var ownWidth = parseLength(styleValue(element, 'width'), basis);
      if (ownWidth === null) {
        ownWidth = 0;
        if (isInlineHtmlElement(element) &&
            typeof globalThis.__zipSvgHtmlInlineWidth === 'function') {
          ownWidth = globalThis.__zipSvgHtmlInlineWidth(element) as number;
        } else {
          var children = flatElementChildren(element);
          for (var index = 0; index < children.length; index++) {
            if (!isRendered(children[index]!)) continue;
            ownWidth = Math.max(ownWidth, outerHintWidth(children[index]!, basis));
          }
          ownWidth = Math.max(ownWidth, htmlTextSize(element).width || 0);
        }
      }
      return ownMargin.left + ownMargin.right + ownPadding.left + ownPadding.right +
        ownBorder.left + ownBorder.right + Math.max(0, ownWidth);
    }
    return 0;
  }
  function addHtmlElement(element: TreeNode, elementBox: FlowBox, boxes: Map<TreeNode, FlowBox>, viewport: ViewportSize, positionedAncestor: FlowBox | null) {
    boxes.set(element, elementBox);
    var ownPosition = styleValue(element, 'position').toLowerCase();
    var childPositioned = ownPosition === 'relative' || ownPosition === 'absolute' ||
      ownPosition === 'fixed' ? elementBox : positionedAncestor;
    var flowEnd = layoutHtmlChildren(element, elementBox,
      childPositioned, boxes, viewport);
    elementBox.contentHeight = Math.max(0, flowEnd - elementBox.contentY);
    if (elementBox.heightFixed === undefined || !elementBox.heightFixed) {
      elementBox.height = elementBox.contentHeight + elementBox.padding.top +
        elementBox.padding.bottom + elementBox.border.top + elementBox.border.bottom;
    }
    if (elementBox.paddingBox) {
      elementBox.paddingBox.height = elementBox.height -
        elementBox.border.top - elementBox.border.bottom;
    }
  }
  function objectSizing(element: TreeNode, parentBox: FlowBox, cssWidth: number | null, cssHeight: number | null, margin: SideValues) {
    var root = null;
    try {
      var content = element.contentDocument;
      if (content !== null && content !== undefined) root = content.documentElement;
    } catch (error) {}
    if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg') return null;
    var ratio = null;
    var viewBox = root.getAttribute('viewBox');
    if (viewBox !== null && viewBox !== undefined) {
      var parts = String(viewBox).trim().split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = parseLength(parts[2], 0), vh = parseLength(parts[3], 0);
        if (vw !== null && vh !== null && vw > 0 && vh > 0) ratio = vw / vh;
      }
    }
    var attrWidth = parseLength(root.getAttribute('width'), parentBox.contentWidth);
    var attrHeight = parseLength(root.getAttribute('height'), parentBox.contentHeight);
    var explicitWidth = cssWidth !== null ? cssWidth : attrWidth;
    var explicitHeight = cssHeight !== null ? cssHeight : attrHeight;
    var usedWidth, usedHeight;
    if (explicitWidth !== null && explicitHeight !== null) {
      usedWidth = explicitWidth;
      usedHeight = explicitHeight;
    } else if (explicitWidth !== null) {
      usedWidth = explicitWidth;
      usedHeight = ratio !== null ? usedWidth / ratio : 150;
    } else if (explicitHeight !== null) {
      usedHeight = explicitHeight;
      usedWidth = ratio !== null ? usedHeight * ratio : 300;
    } else if (ratio !== null) {
      usedWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right);
      usedHeight = usedWidth / ratio;
    } else {
      usedWidth = 300;
      usedHeight = 150;
    }
    return {width: Math.max(0, usedWidth), height: Math.max(0, usedHeight)};
  }
  function shiftBoxBy(box: FlowBox, dx: number, dy: number) {
    box.x += dx; box.y += dy;
    if (box.contentX !== undefined) box.contentX += dx;
    if (box.contentY !== undefined) box.contentY += dy;
    if (box.paddingBox) {
      box.paddingBox.x += dx; box.paddingBox.y += dy;
    }
  }
  function shiftSubtree(element: TreeNode, dx: number, dy: number, boxes: Map<TreeNode, FlowBox>) {
    var box = boxes.get(element);
    if (box !== undefined) shiftBoxBy(box, dx, dy);
    var children = element.children;
    if (!children) return;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (styleValue(child, 'position').toLowerCase() === 'fixed') continue;
      shiftSubtree(child, dx, dy, boxes);
    }
  }
  function layoutBlock(element: TreeNode, parentBox: FlowBox, flowY: number, positionedAncestor: FlowBox | null, boxes: Map<TreeNode, FlowBox>, viewport: ViewportSize) {
    var basis = parentBox.contentWidth;
    var margin = parseSides(element, 'margin', basis, 0);
    if (element.namespaceURI === HTML_NS && element.localName === 'body' &&
        !hasMarginDeclaration(element)) {
      margin = {top: 8, right: 8, bottom: 8, left: 8};
    }
    var padding = parseSides(element, 'padding', basis, 0);
    var border = borderSides(element, basis);
    var position = styleValue(element, 'position').toLowerCase();
    if (position === '' && element.namespaceURI === HTML_NS &&
        element.localName === 'dialog') {
      position = 'absolute';
    }
    var absolute = position === 'absolute' || position === 'fixed';
    var width = parseLength(styleValue(element, 'width'), basis);
    var heightBasis = parentBox.contentHeight;
    var height = parseLength(styleValue(element, 'height'), heightBasis);
    var contentWidth;
    var borderX;
    var borderY;
    if (absolute) {
      var fixedContains = positionedAncestor !== null && positionedAncestor !== undefined &&
        positionedAncestor.kind === 'foreignObject';
      var cb = position === 'fixed' && !fixedContains ? viewport :
        (positionedAncestor ? positionedAncestor.paddingBox! : viewport);
      heightBasis = cb.height;
      height = parseLength(styleValue(element, 'height'), heightBasis);
      var left = parseLength(styleValue(element, 'left'), cb.width);
      var top = parseLength(styleValue(element, 'top'), cb.height);
      if (left === null || top === null) {
        var inset = styleValue(element, 'inset');
        if (inset !== '') {
          var insetParts = splitSides(inset);
          if (left === null) left = parseLength(insetParts[3], cb.width);
          if (top === null) top = parseLength(insetParts[0], cb.height);
        }
      }
      if (left === null) left = 0;
      if (top === null) top = 0;
      borderX = cb.x + left + margin.left;
      borderY = cb.y + top + margin.top;
      if (width === null) {
        contentWidth = 0;
        var children = flatElementChildren(element);
        for (var index = 0; index < children.length; index++) {
          if (!isRendered(children[index]!)) continue;
          contentWidth = Math.max(contentWidth,
            outerHintWidth(children[index]!, cb.width));
        }
        if (element.namespaceURI === HTML_NS) {
          contentWidth = Math.max(contentWidth, htmlTextSize(element).width || 0);
        }
      } else {
        contentWidth = Math.max(0, width);
      }
    } else {
      borderX = parentBox.contentX + margin.left;
      borderY = flowY + margin.top;
      if (width === null) {
        contentWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right -
          padding.left - padding.right - border.left - border.right);
      } else {
        contentWidth = Math.max(0, width);
      }
    }
    if (element.namespaceURI === HTML_NS) {
      var maxWidthLimit = parseLength(styleValue(element, 'max-width'), basis);
      if (maxWidthLimit !== null && maxWidthLimit >= 0 && contentWidth > maxWidthLimit) {
        contentWidth = maxWidthLimit;
      }
      if (height !== null) {
        var maxHeightLimit = parseLength(styleValue(element, 'max-height'), heightBasis);
        if (maxHeightLimit !== null && maxHeightLimit >= 0 && height > maxHeightLimit) {
          height = maxHeightLimit;
        }
      }
    }
    if (element.namespaceURI === HTML_NS && element.localName === 'object') {
      var replacedObject = objectSizing(element, parentBox, width, height, margin);
      if (replacedObject !== null) {
        contentWidth = replacedObject.width;
        height = replacedObject.height;
      }
    }
    var box: FlowBox = {
      kind: 'block', element: element, x: borderX, y: borderY,
      width: contentWidth + padding.left + padding.right + border.left + border.right,
      height: 0, contentX: borderX + border.left + padding.left,
      contentY: borderY + border.top + padding.top,
      contentWidth: contentWidth, contentHeight: 0,
      margin: margin, padding: padding, border: border,
      heightFixed: height !== null
    };
    box.paddingBox = {
      x: borderX + border.left, y: borderY + border.top,
      width: box.width - border.left - border.right, height: 0
    };
    addHtmlElement(element, box, boxes, viewport, positionedAncestor);
    if (height !== null) {
      box.contentHeight = Math.max(0, height);
      box.height = height + padding.top + padding.bottom + border.top + border.bottom;
      box.paddingBox.height = box.height - border.top - border.bottom;
    }
    if (element.namespaceURI === HTML_NS && element.localName === 'dialog' &&
        absolute) {
      var hasLeft = styleValue(element, 'left') !== '' ||
        styleValue(element, 'inset') !== '' ||
        styleValue(element, 'inset-inline-start') !== '';
      var hasTop = styleValue(element, 'top') !== '' ||
        styleValue(element, 'inset') !== '' ||
        styleValue(element, 'inset-block-start') !== '';
      var modalDialog = typeof element.matches === 'function' &&
        element.matches(':modal') === true;
      var dialogDx = hasLeft ? 0 : (viewport.width - box.width) / 2 - box.x;
      var dialogDy = 0;
      if (!hasTop && modalDialog) {
        dialogDy = (viewport.height - box.height) / 2 - box.y;
      }
      if (dialogDx !== 0 || dialogDy !== 0) {
        shiftSubtree(element, dialogDx, dialogDy, boxes);
      }
    }
    if (position === 'relative') {
      var relLeft = parseLength(styleValue(element, 'left'), parentBox.contentWidth);
      var relRight = parseLength(styleValue(element, 'right'), parentBox.contentWidth);
      var relTop = parseLength(styleValue(element, 'top'), parentBox.contentHeight);
      var relBottom = parseLength(styleValue(element, 'bottom'), parentBox.contentHeight);
      var relDx = relLeft !== null ? relLeft : (relRight !== null ? -relRight : 0);
      var relDy = relTop !== null ? relTop : (relBottom !== null ? -relBottom : 0);
      if (relDx !== 0 || relDy !== 0) shiftSubtree(element, relDx, relDy, boxes);
    }
    return flowY + margin.top + box.height + margin.bottom;
  }
  function layoutSvgChildren(parent: TreeNode, parentBox: FlowBox, boxes: Map<TreeNode, FlowBox>, viewport: ViewportSize) {
    var children = parent.children;
    if (!children) return;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.namespaceURI !== SVG_NS || !isRendered(child)) continue;
      var name = child.localName;
      if (name !== 'svg' && name !== 'foreignObject') continue;
      var basisWidth = parentBox.contentWidth;
      var basisHeight = parentBox.contentHeight;
      var childX = parseLength(child.getAttribute('x'), basisWidth) || 0;
      var childY = parseLength(child.getAttribute('y'), basisHeight) || 0;
      if (name === 'svg') {
        var nested = makeSvgBox(child, parentBox.contentX + childX,
          parentBox.contentY + childY, basisWidth, basisHeight, viewport, false);
        boxes.set(child, nested);
        layoutSvgChildren(child, nested, boxes, viewport);
      } else {
        var margin = parseSides(child, 'margin', basisWidth, 0);
        var padding = parseSides(child, 'padding', basisWidth, 0);
        var border = borderSides(child, basisWidth);
        var width = parseLength(styleValue(child, 'width'), basisWidth);
        var height = parseLength(styleValue(child, 'height'), basisHeight);
        if (width === null) width = parseLength(child.getAttribute('width'), basisWidth);
        if (height === null) height = parseLength(child.getAttribute('height'), basisHeight);
        width = Math.max(0, width === null ? 0 : width);
        height = Math.max(0, height === null ? 0 : height);
        var x = parentBox.contentX + childX + margin.left;
        var y = parentBox.contentY + childY + margin.top;
        var foWidth = width + padding.left + padding.right + border.left + border.right;
        var foHeight = height + padding.top + padding.bottom + border.top + border.bottom;
        var fo: FlowBox = {
          kind: 'foreignObject', element: child, x: x, y: y,
          width: foWidth, height: foHeight,
          contentX: x + border.left + padding.left,
          contentY: y + border.top + padding.top,
          contentWidth: width, contentHeight: height,
          margin: margin, padding: padding, border: border
        };
        fo.paddingBox = {
          x: x + border.left, y: y + border.top,
          width: foWidth - border.left - border.right,
          height: foHeight - border.top - border.bottom
        };
        boxes.set(child, fo);
        layoutHtmlChildren(child, fo, fo, boxes, viewport);
      }
    }
  }
  var BLOCK_HTML: Record<string, boolean> = {
    div: true, p: true, ul: true, ol: true, li: true, h1: true, h2: true, h3: true,
    h4: true, h5: true, h6: true, section: true, article: true, header: true,
    footer: true, nav: true, main: true, aside: true, form: true, table: true,
    pre: true, blockquote: true, figure: true, figcaption: true, hr: true,
    fieldset: true, dl: true, dt: true, dd: true, address: true, details: true,
    summary: true, body: true, html: true, head: true, style: true, script: true
  };
  function isInlineHtmlElement(element: TreeNode) {
    if (element.namespaceURI !== HTML_NS) return false;
    var display = styleValue(element, 'display').toLowerCase();
    if (display === 'inline' || display === 'inline-block' ||
        display === 'inline-flex' || display === 'inline-grid') return true;
    if (display !== '') return false;
    return BLOCK_HTML[element.localName] !== true;
  }
  var INLINE_EDGE_CACHE = new WeakMap();
  function inlineEdges(child: TreeNode, basis: number | undefined) {
    var signature = (child.getAttribute('class') || '') + '\u0001' +
      (child.getAttribute('style') || '') + '\u0001' +
      (child.getAttribute('dir') || '') + '\u0001' + basis;
    var cached = INLINE_EDGE_CACHE.get(child);
    if (cached !== undefined && cached.signature === signature) return cached.edges;
    var edges = {
      margin: parseSides(child, 'margin', basis, 0),
      padding: parseSides(child, 'padding', basis, 0),
      border: borderSides(child, basis)
    };
    INLINE_EDGE_CACHE.set(child, {signature: signature, edges: edges});
    return edges;
  }
  function shiftBoxY(element: TreeNode, delta: number, boxes: Map<TreeNode, FlowBox>) {
    if (delta === 0) return;
    var box = boxes.get(element);
    if (box !== undefined) {
      box.y += delta;
      box.contentY += delta;
      if (box.paddingBox !== undefined) box.paddingBox.y += delta;
    }
    var kids = flatElementChildren(element);
    for (var index = 0; index < kids.length; index++) {
      shiftBoxY(kids[index]!, delta, boxes);
    }
  }
  function placeInlineHtml(child: TreeNode, parentBox: FlowBox, flowY: number, line: LineState, positionedAncestor: FlowBox | null, boxes: Map<TreeNode, FlowBox>, viewport: ViewportSize) {
    var basis = parentBox.contentWidth;
    var edges = inlineEdges(child, basis);
    var margin = edges.margin;
    var padding = edges.padding;
    var border = edges.border;
    var layout = (typeof globalThis.__zipSvgHtmlTextLayout === 'function'
      ? globalThis.__zipSvgHtmlTextLayout(child) : {width: 0, height: 0}) as
      { width?: number; height?: number };
    var contentWidth = Math.max(0, layout.width || 0);
    var contentHeight = Math.max(0, layout.height || 0);
    var inlineCssWidth = parseLength(styleValue(child, 'width'), basis);
    var inlineCssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
    if (inlineCssWidth !== null && inlineCssWidth >= 0) contentWidth = inlineCssWidth;
    if (inlineCssHeight !== null && inlineCssHeight >= 0) contentHeight = inlineCssHeight;
    if (child.localName === 'object') {
      var cssWidth = parseLength(styleValue(child, 'width'), basis);
      var cssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
      var replaced = objectSizing(child, parentBox, cssWidth, cssHeight, margin);
      if (replaced !== null) {
        contentWidth = replaced.width;
        contentHeight = replaced.height;
      }
    } else if (child.localName === 'iframe' || child.localName === 'frame') {
      var frameWidth = parseLength(styleValue(child, 'width'), basis);
      var frameHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
      if (frameWidth === null) frameWidth = parseLength(child.getAttribute('width'), basis);
      if (frameHeight === null) frameHeight = parseLength(child.getAttribute('height'), parentBox.contentHeight);
      contentWidth = Math.max(0, frameWidth === null ? 300 : frameWidth);
      contentHeight = Math.max(0, frameHeight === null ? 150 : frameHeight);
    }
    if (child.namespaceURI === HTML_NS) {
      var inlineMathKids = flatElementChildren(child);
      var hasInlineMath = false;
      for (var im = 0; im < inlineMathKids.length; im++) {
        if (isMathmlElement(inlineMathKids[im]!)) { hasInlineMath = true; break; }
      }
      if (hasInlineMath && String(child.textContent || '').trim() === '') {
        contentWidth = 0;
      }
      for (var im = 0; im < inlineMathKids.length; im++) {
        if (!isMathmlElement(inlineMathKids[im]!)) continue;
        var inlineMathNode = buildMathNode(inlineMathKids[im]!);
        var inlineMathMargin = parseSides(inlineMathKids[im]!, 'margin', basis, 0);
        contentWidth = Math.max(contentWidth,
          inlineMathNode.width + inlineMathMargin.left + inlineMathMargin.right);
        contentHeight = Math.max(contentHeight,
          inlineMathNode.ascent + inlineMathNode.descent +
          inlineMathMargin.top + inlineMathMargin.bottom);
      }
    }
    var width = contentWidth + padding.left + padding.right + border.left + border.right;
    var height = contentHeight + padding.top + padding.bottom + border.top + border.bottom;
    var childDisplay = styleValue(child, 'display').toLowerCase();
    var isEmpty = String(child.textContent || '').trim() === '' &&
      flatElementChildren(child).length === 0;
    var bottomBaseline = isEmpty &&
      (childDisplay === 'inline-block' || childDisplay === 'inline-flex' ||
       childDisplay === 'inline-grid' || child.localName === 'object' ||
       child.localName === 'iframe' || child.localName === 'frame');
    var itemAscent;
    var itemDescent;
    if (bottomBaseline) {
      itemAscent = margin.top + height + margin.bottom;
      itemDescent = 0;
    } else {
      var contentBaseline = contentHeight * 0.8;
      itemAscent = margin.top + border.top + padding.top + contentBaseline;
      itemDescent = margin.bottom + border.bottom + padding.bottom +
        (contentHeight - contentBaseline);
    }
    if (itemAscent > line.ascent) {
      var delta = itemAscent - line.ascent;
      for (var li = 0; li < line.items.length; li++) {
        shiftBoxY(line.items[li]!, delta, boxes);
      }
      line.ascent = itemAscent;
    }
    if (itemDescent > line.descent) line.descent = itemDescent;
    var boxTop = flowY + (line.ascent - itemAscent);
    var x = parentBox.contentX + line.cursor + margin.left;
    var y = boxTop + margin.top;
    var box: FlowBox = {
      kind: 'inline', element: child, x: x, y: y, width: width, height: height,
      contentX: x + border.left + padding.left,
      contentY: y + border.top + padding.top,
      contentWidth: contentWidth, contentHeight: contentHeight,
      margin: margin, padding: padding, border: border
    };
    box.paddingBox = {
      x: x + border.left, y: y + border.top,
      width: width - border.left - border.right,
      height: height - border.top - border.bottom
    };
    boxes.set(child, box);
    line.items.push(child);
    line.cursor += margin.left + width + margin.right;
    var childPosition = styleValue(child, 'position').toLowerCase();
    var childPositioned = childPosition === 'relative' ? box : positionedAncestor;
    layoutHtmlChildren(child, box, childPositioned, boxes, viewport);
  }
