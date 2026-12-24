// HTML, SVG and MathML flow layout inside a box.

import { host as zipHost } from 'zip:host';
import type { FlowBox, LineState, SideValues, TreeNode, ViewportSize } from './types';
import { HTML_NS, MATHML_NS, SVG_NS } from './context';
import {
  borderSides,
  hasMarginDeclaration,
  isRendered,
  parseLength,
  parseSides,
  splitSides,
  styleValue,
} from './style';
import { flatElementChildren, htmlTextSize, makeSvgBox } from './viewport';
import { isMathmlElement } from './math-font';
import { buildMathNode, placeMathNode } from './math-node';
import { resetMathLayoutCaches } from './math-row';
// The fallback content box of a form control, matching the text pass of the
// engine: a control holds no text of its own, so its size is fixed.
function fallbackControlSize(element: TreeNode): { width: number; height: number } | null {
  if (element.namespaceURI !== HTML_NS) return null;
  var tag = (element.localName || '').toLowerCase();
  if (tag === 'input') {
    var type = '';
    try {
      var raw = element.getAttribute('type');
      if (raw !== null && raw !== undefined) type = String(raw).trim().toLowerCase();
    } catch (error) {}
    if (type === 'checkbox' || type === 'radio') return { width: 13, height: 13 };
    if (type === 'color') return { width: 44, height: 23 };
    if (type === '' || type === 'text' || type === 'search' || type === 'range')
      return { width: 130, height: 20 };
    if (type === 'button' || type === 'submit' || type === 'reset')
      return { width: 50, height: 20 };
    return null;
  }
  if (tag === 'meter') return { width: 80, height: 16 };
  if (tag === 'progress') return { width: 160, height: 16 };
  if (tag === 'button') {
    if (flatElementChildren(element).length === 0 && String(element.textContent || '').trim() === '')
      return { width: 50, height: 20 };
  }
  return null;
}

export function outerHintWidth(element: TreeNode, basis: number | undefined) {
  if (element.namespaceURI === MATHML_NS) {
    resetMathLayoutCaches();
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
    return (
      margin.left +
      margin.right +
      padding.left +
      padding.right +
      border.left +
      border.right +
      Math.max(0, content)
    );
  }
  if (element.namespaceURI === HTML_NS) {
    var ownMargin = parseSides(element, 'margin', basis, 0);
    var ownPadding = parseSides(element, 'padding', basis, 0);
    var ownBorder = borderSides(element, basis);
    var ownWidth = parseLength(styleValue(element, 'width'), basis);
    if (ownWidth === null) {
      ownWidth = 0;
      var control = fallbackControlSize(element);
      if (control !== null) {
        ownWidth = control.width;
      } else if (
        isInlineHtmlElement(element) &&
        typeof zipHost.__zipSvgHtmlInlineWidth === 'function'
      ) {
        ownWidth = zipHost.__zipSvgHtmlInlineWidth(element) as number;
      } else {
        var children = flatElementChildren(element);
        for (var index = 0; index < children.length; index++) {
          if (!isRendered(children[index]!)) continue;
          ownWidth = Math.max(ownWidth, outerHintWidth(children[index]!, basis));
        }
        ownWidth = Math.max(ownWidth, htmlTextSize(element).width || 0);
      }
    }
    return (
      ownMargin.left +
      ownMargin.right +
      ownPadding.left +
      ownPadding.right +
      ownBorder.left +
      ownBorder.right +
      Math.max(0, ownWidth)
    );
  }
  return 0;
}
export function addHtmlElement(
  element: TreeNode,
  elementBox: FlowBox,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
  positionedAncestor: FlowBox | null,
) {
  boxes.set(element, elementBox);
  var ownPosition = styleValue(element, 'position').toLowerCase();
  var childPositioned =
    ownPosition === 'relative' || ownPosition === 'absolute' || ownPosition === 'fixed'
      ? elementBox
      : positionedAncestor;
  var flowEnd = layoutHtmlChildren(element, elementBox, childPositioned, boxes, viewport);
  elementBox.contentHeight = Math.max(0, flowEnd - elementBox.contentY);
  if (elementBox.heightFixed === undefined || !elementBox.heightFixed) {
    elementBox.height =
      elementBox.contentHeight +
      elementBox.padding.top +
      elementBox.padding.bottom +
      elementBox.border.top +
      elementBox.border.bottom;
  }
  if (elementBox.paddingBox) {
    elementBox.paddingBox.height =
      elementBox.height - elementBox.border.top - elementBox.border.bottom;
  }
}
export function objectSizing(
  element: TreeNode,
  parentBox: FlowBox,
  cssWidth: number | null,
  cssHeight: number | null,
  margin: SideValues,
) {
  var root = null;
  try {
    var content = element.contentDocument;
    if (content !== null && content !== undefined) root = content.documentElement;
  } catch (error) {}
  if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg') return null;
  var ratio = null;
  var viewBox = root.getAttribute('viewBox');
  if (viewBox !== null && viewBox !== undefined) {
    var parts = String(viewBox)
      .trim()
      .split(/[\s,]+/);
    if (parts.length === 4) {
      var vw = parseLength(parts[2], 0),
        vh = parseLength(parts[3], 0);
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
  return { width: Math.max(0, usedWidth), height: Math.max(0, usedHeight) };
}
export function shiftBoxBy(box: FlowBox, dx: number, dy: number) {
  box.x += dx;
  box.y += dy;
  if (box.contentX !== undefined) box.contentX += dx;
  if (box.contentY !== undefined) box.contentY += dy;
  if (box.paddingBox) {
    box.paddingBox.x += dx;
    box.paddingBox.y += dy;
  }
}
export function shiftSubtree(
  element: TreeNode,
  dx: number,
  dy: number,
  boxes: Map<TreeNode, FlowBox>,
) {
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
export function layoutBlock(
  element: TreeNode,
  parentBox: FlowBox,
  flowY: number,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var basis = parentBox.contentWidth;
  var margin = parseSides(element, 'margin', basis, 0);
  if (
    element.namespaceURI === HTML_NS &&
    element.localName === 'body' &&
    !hasMarginDeclaration(element)
  ) {
    margin = { top: 8, right: 8, bottom: 8, left: 8 };
  }
  var padding = parseSides(element, 'padding', basis, 0);
  var border = borderSides(element, basis);
  var position = styleValue(element, 'position').toLowerCase();
  if (position === '' && element.namespaceURI === HTML_NS && element.localName === 'dialog') {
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
    var fixedContains =
      positionedAncestor !== null &&
      positionedAncestor !== undefined &&
      positionedAncestor.kind === 'foreignObject';
    var cb =
      position === 'fixed' && !fixedContains
        ? viewport
        : positionedAncestor
          ? positionedAncestor.paddingBox!
          : viewport;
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
        contentWidth = Math.max(contentWidth, outerHintWidth(children[index]!, cb.width));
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
      contentWidth = Math.max(
        0,
        parentBox.contentWidth -
          margin.left -
          margin.right -
          padding.left -
          padding.right -
          border.left -
          border.right,
      );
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
  if (!absolute && width !== null && styleValue(element, 'direction').toLowerCase() === 'rtl') {
    // An over-constrained block in RTL keeps its right margin edge on the
    // containing block's content edge, so its left margin becomes negative.
    var totalBlockWidth = contentWidth + padding.left + padding.right + border.left + border.right;
    borderX =
      parentBox.contentX + parentBox.contentWidth - margin.right - totalBlockWidth;
  }
  var box: FlowBox = {
    kind: 'block',
    element: element,
    x: borderX,
    y: borderY,
    width: contentWidth + padding.left + padding.right + border.left + border.right,
    height: 0,
    contentX: borderX + border.left + padding.left,
    contentY: borderY + border.top + padding.top,
    contentWidth: contentWidth,
    contentHeight: 0,
    margin: margin,
    padding: padding,
    border: border,
    heightFixed: height !== null,
  };
  box.paddingBox = {
    x: borderX + border.left,
    y: borderY + border.top,
    width: box.width - border.left - border.right,
    height: 0,
  };
  addHtmlElement(element, box, boxes, viewport, positionedAncestor);
  if (height !== null) {
    box.contentHeight = Math.max(0, height);
    box.height = height + padding.top + padding.bottom + border.top + border.bottom;
    box.paddingBox.height = box.height - border.top - border.bottom;
  }
  if (element.namespaceURI === HTML_NS && element.localName === 'dialog' && absolute) {
    var hasLeft =
      styleValue(element, 'left') !== '' ||
      styleValue(element, 'inset') !== '' ||
      styleValue(element, 'inset-inline-start') !== '';
    var hasTop =
      styleValue(element, 'top') !== '' ||
      styleValue(element, 'inset') !== '' ||
      styleValue(element, 'inset-block-start') !== '';
    var modalDialog = typeof element.matches === 'function' && element.matches(':modal') === true;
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
    var relDx = relLeft !== null ? relLeft : relRight !== null ? -relRight : 0;
    var relDy = relTop !== null ? relTop : relBottom !== null ? -relBottom : 0;
    if (relDx !== 0 || relDy !== 0) shiftSubtree(element, relDx, relDy, boxes);
  }
  return flowY + margin.top + box.height + margin.bottom;
}
export function layoutSvgChildren(
  parent: TreeNode,
  parentBox: FlowBox,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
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
      var nested = makeSvgBox(
        child,
        parentBox.contentX + childX,
        parentBox.contentY + childY,
        basisWidth,
        basisHeight,
        viewport,
        false,
      );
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
        kind: 'foreignObject',
        element: child,
        x: x,
        y: y,
        width: foWidth,
        height: foHeight,
        contentX: x + border.left + padding.left,
        contentY: y + border.top + padding.top,
        contentWidth: width,
        contentHeight: height,
        margin: margin,
        padding: padding,
        border: border,
      };
      fo.paddingBox = {
        x: x + border.left,
        y: y + border.top,
        width: foWidth - border.left - border.right,
        height: foHeight - border.top - border.bottom,
      };
      boxes.set(child, fo);
      layoutHtmlChildren(child, fo, fo, boxes, viewport);
    }
  }
}
export var BLOCK_HTML: Record<string, boolean> = {
  div: true,
  p: true,
  ul: true,
  ol: true,
  li: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  section: true,
  article: true,
  header: true,
  footer: true,
  nav: true,
  main: true,
  aside: true,
  form: true,
  table: true,
  pre: true,
  blockquote: true,
  figure: true,
  figcaption: true,
  hr: true,
  fieldset: true,
  dl: true,
  dt: true,
  dd: true,
  address: true,
  details: true,
  summary: true,
  body: true,
  html: true,
  head: true,
  style: true,
  script: true,
};
export function isInlineHtmlElement(element: TreeNode) {
  if (element.namespaceURI !== HTML_NS) return false;
  var display = styleValue(element, 'display').toLowerCase();
  if (
    display === 'inline' ||
    display === 'inline-block' ||
    display === 'inline-flex' ||
    display === 'inline-grid'
  )
    return true;
  if (display !== '') return false;
  return BLOCK_HTML[element.localName] !== true;
}
export var INLINE_EDGE_CACHE = new WeakMap();
export function inlineEdges(child: TreeNode, basis: number | undefined) {
  var signature =
    (child.getAttribute('class') || '') +
    '\u0001' +
    (child.getAttribute('style') || '') +
    '\u0001' +
    (child.getAttribute('dir') || '') +
    '\u0001' +
    basis;
  var cached = INLINE_EDGE_CACHE.get(child);
  if (cached !== undefined && cached.signature === signature) return cached.edges;
  var edges = {
    margin: parseSides(child, 'margin', basis, 0),
    padding: parseSides(child, 'padding', basis, 0),
    border: borderSides(child, basis),
  };
  INLINE_EDGE_CACHE.set(child, { signature: signature, edges: edges });
  return edges;
}
export function shiftBoxY(element: TreeNode, delta: number, boxes: Map<TreeNode, FlowBox>) {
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
export function placeInlineHtml(
  child: TreeNode,
  parentBox: FlowBox,
  flowY: number,
  line: LineState,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var basis = parentBox.contentWidth;
  var edges = inlineEdges(child, basis);
  var margin = edges.margin;
  var padding = edges.padding;
  var border = edges.border;
  var layout = (
    typeof zipHost.__zipSvgHtmlTextLayout === 'function'
      ? zipHost.__zipSvgHtmlTextLayout(child)
      : { width: 0, height: 0 }
  ) as { width?: number; height?: number };
  var contentWidth = Math.max(0, layout.width || 0);
  var contentHeight = Math.max(0, layout.height || 0);
  var controlSize = fallbackControlSize(child);
  if (controlSize !== null) {
    contentWidth = controlSize.width;
    contentHeight = controlSize.height;
  }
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
    if (frameHeight === null)
      frameHeight = parseLength(child.getAttribute('height'), parentBox.contentHeight);
    contentWidth = Math.max(0, frameWidth === null ? 300 : frameWidth);
    contentHeight = Math.max(0, frameHeight === null ? 150 : frameHeight);
  }
  if (child.namespaceURI === HTML_NS) {
    var inlineMathKids = flatElementChildren(child);
    var hasInlineMath = false;
    for (var im = 0; im < inlineMathKids.length; im++) {
      if (isMathmlElement(inlineMathKids[im]!)) {
        hasInlineMath = true;
        break;
      }
    }
    if (hasInlineMath) {
      var outsideText = '';
      var outsideNodes = child.childNodes;
      for (var on = 0; outsideNodes && on < outsideNodes.length; on++) {
        var outsideNode = outsideNodes[on]!;
        if (outsideNode.nodeType === 3) outsideText += String(outsideNode.textContent || '');
        else if (outsideNode.nodeType === 1 && !isMathmlElement(outsideNode)) {
          outsideText += String(outsideNode.textContent || '');
        }
      }
      if (outsideText.trim() === '') contentWidth = 0;
    }
    for (var im = 0; im < inlineMathKids.length; im++) {
      if (!isMathmlElement(inlineMathKids[im]!)) continue;
      resetMathLayoutCaches();
      var inlineMathNode = buildMathNode(inlineMathKids[im]!);
      var inlineMathMargin = parseSides(inlineMathKids[im]!, 'margin', basis, 0);
      contentWidth = Math.max(
        contentWidth,
        inlineMathNode.width + inlineMathMargin.left + inlineMathMargin.right,
      );
      contentHeight = Math.max(
        contentHeight,
        inlineMathNode.ascent +
          inlineMathNode.descent +
          inlineMathMargin.top +
          inlineMathMargin.bottom,
      );
    }
  }
  var width = contentWidth + padding.left + padding.right + border.left + border.right;
  var height = contentHeight + padding.top + padding.bottom + border.top + border.bottom;
  var childDisplay = styleValue(child, 'display').toLowerCase();
  var isEmpty =
    String(child.textContent || '').trim() === '' && flatElementChildren(child).length === 0;
  var bottomBaseline =
    isEmpty &&
    (childDisplay === 'inline-block' ||
      childDisplay === 'inline-flex' ||
      childDisplay === 'inline-grid' ||
      child.localName === 'object' ||
      child.localName === 'iframe' ||
      child.localName === 'frame');
  var itemAscent;
  var itemDescent;
  if (bottomBaseline) {
    itemAscent = margin.top + height + margin.bottom;
    itemDescent = 0;
  } else {
    var contentBaseline = contentHeight * 0.8;
    itemAscent = margin.top + border.top + padding.top + contentBaseline;
    itemDescent =
      margin.bottom + border.bottom + padding.bottom + (contentHeight - contentBaseline);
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
    kind: 'inline',
    element: child,
    x: x,
    y: y,
    width: width,
    height: height,
    contentX: x + border.left + padding.left,
    contentY: y + border.top + padding.top,
    contentWidth: contentWidth,
    contentHeight: contentHeight,
    margin: margin,
    padding: padding,
    border: border,
  };
  box.paddingBox = {
    x: x + border.left,
    y: y + border.top,
    width: width - border.left - border.right,
    height: height - border.top - border.bottom,
  };
  boxes.set(child, box);
  line.items.push(child);
  line.cursor += margin.left + width + margin.right;
  var childPosition = styleValue(child, 'position').toLowerCase();
  var childPositioned = childPosition === 'relative' ? box : positionedAncestor;
  layoutHtmlChildren(child, box, childPositioned, boxes, viewport);
}

export function layoutHtmlChildren(
  parent: TreeNode,
  parentBox: FlowBox,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var flowY = parentBox.contentY;
  var previousBottom = 0;
  var havePrevious = false;
  var line: LineState = { cursor: 0, ascent: 0, descent: 0, items: [] };
  function flushLine() {
    var height = line.ascent + line.descent;
    if (height > 0) flowY += height;
    line = { cursor: 0, ascent: 0, descent: 0, items: [] };
  }
  var children = flatElementChildren(parent);
  if (!children) return flowY;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (!isRendered(child)) continue;
    if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
      flushLine();
      var svgPosition = styleValue(child, 'position').toLowerCase();
      var svgX = parentBox.contentX;
      var svgY = flowY;
      if (svgPosition === 'absolute' || svgPosition === 'fixed') {
        var svgCb =
          svgPosition === 'fixed'
            ? viewport
            : positionedAncestor
              ? positionedAncestor.paddingBox!
              : viewport;
        var svgLeft = parseLength(styleValue(child, 'left'), svgCb.width);
        var svgTop = parseLength(styleValue(child, 'top'), svgCb.height);
        svgX = svgCb.x + (svgLeft === null ? 0 : svgLeft);
        svgY = svgCb.y + (svgTop === null ? 0 : svgTop);
      }
      var svgBox = makeSvgBox(
        child,
        svgX,
        svgY,
        parentBox.contentWidth,
        parentBox.contentHeight,
        viewport,
        false,
      );
      boxes.set(child, svgBox);
      layoutSvgChildren(child, svgBox, boxes, viewport);
      if (svgPosition !== 'absolute' && svgPosition !== 'fixed') {
        flowY = flowY + svgBox.margin.top + svgBox.height + svgBox.margin.bottom;
      }
    } else if (child.namespaceURI === MATHML_NS) {
      var mathDisplay = styleValue(child, 'display').toLowerCase();
      var mathPositionValue = styleValue(child, 'position').toLowerCase();
      var mathOutOfFlow = mathPositionValue === 'absolute' || mathPositionValue === 'fixed';
      var mathChildMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
      resetMathLayoutCaches();
      var mathChildNode = buildMathNode(child);
      if (mathDisplay === 'block' || mathOutOfFlow) {
        flushLine();
      }
      if (mathDisplay === 'block' && !mathOutOfFlow) {
        var mathWidthStyle = parseLength(styleValue(child, 'width'), parentBox.contentWidth);
        if (mathWidthStyle === null)
          mathWidthStyle = parseLength(styleValue(child, 'inline-size'), parentBox.contentWidth);
        if (mathWidthStyle === null) {
          var mathAvailable = parentBox.contentWidth - mathChildMargin.left - mathChildMargin.right;
          var mathExtra = mathAvailable - mathChildNode.width;
          if (mathExtra > 0) {
            for (var mathShift = 0; mathShift < mathChildNode.children.length; mathShift++) {
              mathChildNode.children[mathShift]!.dx += mathExtra / 2;
            }
            mathChildNode.innerWidth =
              (mathChildNode.innerWidth === undefined
                ? mathChildNode.width
                : mathChildNode.innerWidth) + mathExtra;
            mathChildNode.width += mathExtra;
          }
        }
      }
      var inlineMath = mathDisplay !== 'block' && !mathOutOfFlow;
      if (inlineMath) {
        var mathAscent = mathChildMargin.top + mathChildNode.ascent;
        var mathDescent = mathChildMargin.bottom + mathChildNode.descent;
        if (mathAscent > line.ascent) {
          var mathDelta = mathAscent - line.ascent;
          for (var mi = 0; mi < line.items.length; mi++) {
            shiftBoxY(line.items[mi]!, mathDelta, boxes);
          }
          line.ascent = mathAscent;
        }
        if (mathDescent > line.descent) line.descent = mathDescent;
        var inlineMathX = parentBox.contentX + line.cursor + mathChildMargin.left;
        placeMathNode(mathChildNode, inlineMathX, flowY + line.ascent, boxes);
        line.cursor += mathChildMargin.left + mathChildNode.width + mathChildMargin.right;
        line.items.push(child);
      } else {
        var mathX = parentBox.contentX + mathChildMargin.left;
        var mathY = flowY + mathChildMargin.top;
        placeMathNode(mathChildNode, mathX, mathY + mathChildNode.ascent, boxes);
        if (!mathOutOfFlow) {
          flowY = mathY + mathChildNode.ascent + mathChildNode.descent + mathChildMargin.bottom;
        }
      }
    } else if (child.namespaceURI === HTML_NS) {
      if (child.localName === 'br') {
        flushLine();
        continue;
      }
      var childPosition = styleValue(child, 'position').toLowerCase();
      var childOutOfFlow = childPosition === 'absolute' || childPosition === 'fixed';
      if (!childOutOfFlow && isInlineHtmlElement(child)) {
        placeInlineHtml(child, parentBox, flowY, line, positionedAncestor, boxes, viewport);
        continue;
      }
      flushLine();
      if (!childOutOfFlow) {
        var childMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
        if (child.localName === 'body' && !hasMarginDeclaration(child)) {
          childMargin = { top: 8, right: 8, bottom: 8, left: 8 };
        }
        if (havePrevious) {
          flowY -= Math.min(previousBottom, childMargin.top);
        }
      }
      var nextFlowY = layoutBlock(child, parentBox, flowY, positionedAncestor, boxes, viewport);
      if (!childOutOfFlow) {
        flowY = nextFlowY;
        var ownMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
        if (child.localName === 'body' && !hasMarginDeclaration(child)) {
          ownMargin = { top: 8, right: 8, bottom: 8, left: 8 };
        }
        previousBottom = ownMargin.bottom;
        havePrevious = true;
      }
    }
  }
  var directText = false;
  if (parent.namespaceURI === HTML_NS && parent.childNodes) {
    for (var ti = 0; ti < parent.childNodes.length; ti++) {
      var textNode = parent.childNodes[ti]!;
      if (
        textNode.nodeType === 3 &&
        /\S/.test(String(textNode.data || textNode.textContent || ''))
      ) {
        directText = true;
        break;
      }
    }
  }
  if (directText) {
    var textHeight = htmlTextSize(parent).height || 0;
    if (textHeight > 0) {
      var lineHeight = line.ascent + line.descent;
      if (lineHeight > 0) {
        flowY += Math.max(lineHeight, textHeight);
        line = { cursor: 0, ascent: 0, descent: 0, items: [] };
      } else {
        flowY += textHeight;
      }
    }
  }
  flushLine();
  return flowY;
}
