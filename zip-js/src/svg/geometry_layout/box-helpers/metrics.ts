// Element metrics, scrolling and the public geometry API.

import type { RectList, SvgGeometryAPI, TreeNode } from './types';
import { API, HTML_NS, MATHML_NS, SVG_NS } from './context';
import { parseLength, styleValue } from './style';
import { viewportRect } from './viewport';
import { inSkippedSubtree, layoutDocumentBoxes } from './layout';
export function clientRect(x: number, y: number, width: number, height: number) {
  return {
    x: x,
    y: y,
    width: width,
    height: height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON: function () {
      return {
        x: this.x,
        y: this.y,
        width: this.width,
        height: this.height,
        top: this.top,
        left: this.left,
        right: this.right,
        bottom: this.bottom,
      };
    },
  };
}
export function transformedRect(
  box: { x: number; y: number; width: number; height: number },
  matrix: { a: number; b: number; c: number; d: number; e: number; f: number },
) {
  var points: Array<[number, number]> = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  var minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (var index = 0; index < points.length; index++) {
    var x = matrix.a * points[index]![0] + matrix.c * points[index]![1] + matrix.e;
    var y = matrix.b * points[index]![0] + matrix.d * points[index]![1] + matrix.f;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return boxOf(minX, minY, maxX - minX, maxY - minY);
}
export function boxOf(x: number, y: number, width: number, height: number) {
  return { x: x, y: y, width: width, height: height };
}
export function elementClientRect(element: TreeNode) {
  if (element.isConnected !== true) return null;
  if (inSkippedSubtree(element)) return null;
  var boxes = layoutDocumentBoxes(element);
  var box = boxes.get(element);
  if (box !== undefined) {
    var resultBox = boxOf(box.x, box.y, box.width, box.height);
    var appliedCss = false;
    var transformText = styleValue(element, 'transform');
    if (
      transformText !== '' &&
      transformText.toLowerCase() !== 'none' &&
      typeof API.parseCssTransform === 'function'
    ) {
      var matrix:
        | { a: number; b: number; c: number; d: number; e: number; f: number }
        | number[]
        | null = API.parseCssTransform(transformText, resultBox);
      if (Array.isArray(matrix)) {
        matrix = {
          a: matrix[0]!,
          b: matrix[1]!,
          c: matrix[2]!,
          d: matrix[3]!,
          e: matrix[4]!,
          f: matrix[5]!,
        };
      }
      if (matrix !== null) {
        resultBox = transformedRect(resultBox, matrix);
        appliedCss = true;
      }
    }
    if (
      !appliedCss &&
      element.namespaceURI === SVG_NS &&
      typeof API.parseTransform === 'function'
    ) {
      var transformAttribute = element.getAttribute('transform');
      if (
        transformAttribute !== null &&
        transformAttribute !== undefined &&
        String(transformAttribute).trim() !== ''
      ) {
        var svgMatrix = API.parseTransform(transformAttribute);
        if (svgMatrix !== null) {
          resultBox = transformedRect(resultBox, {
            a: svgMatrix[0]!,
            b: svgMatrix[1]!,
            c: svgMatrix[2]!,
            d: svgMatrix[3]!,
            e: svgMatrix[4]!,
            f: svgMatrix[5]!,
          });
        }
      }
    }
    return resultBox;
  }
  if (element.namespaceURI !== SVG_NS) return null;
  if (typeof element.getBBox !== 'function') return null;
  var bbox = element.getBBox({ fill: true, stroke: true, markers: true });
  if (bbox === null || bbox === undefined) return null;
  var local = boxOf(bbox.x, bbox.y, bbox.width, bbox.height);
  if (typeof element.getScreenCTM === 'function') {
    var matrix:
      | { a: number; b: number; c: number; d: number; e: number; f: number }
      | number[]
      | null = element.getScreenCTM();
    if (matrix !== null && matrix !== undefined) {
      return transformedRect(
        local,
        matrix as unknown as { a: number; b: number; c: number; d: number; e: number; f: number },
      );
    }
  }
  return local;
}
export var previousRect = Object.getOwnPropertyDescriptor(
  Element.prototype,
  'getBoundingClientRect',
);
Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: function () {
    if (this !== null && typeof this === 'object' && this.nodeType === 1) {
      var box = elementClientRect(this);
      if (box !== null) return clientRect(box.x, box.y, box.width, box.height);
    }
    if (previousRect && typeof previousRect.value === 'function') {
      return previousRect.value.apply(this, arguments);
    }
    return clientRect(0, 0, 0, 0);
  },
});
export var previousRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
Object.defineProperty(Element.prototype, 'getClientRects', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: function () {
    if (this !== null && typeof this === 'object' && this.nodeType === 1) {
      if (
        this.namespaceURI === SVG_NS ||
        this.namespaceURI === HTML_NS ||
        this.namespaceURI === MATHML_NS
      ) {
        var box = elementClientRect(this);
        if (box === null) {
          var empty: RectList = [];
          empty.item = function (index) {
            return this[index]! || null;
          };
          return empty;
        }
        var rect = clientRect(box.x, box.y, box.width, box.height);
        var list: RectList = [rect];
        list.item = function (index) {
          return this[index]! || null;
        };
        return list;
      }
    }
    if (previousRects && typeof previousRects.value === 'function') {
      return previousRects.value.apply(this, arguments);
    }
    var list: RectList = [clientRect(0, 0, 0, 0)];
    list.item = function (index) {
      return this[index]! || null;
    };
    return list;
  },
});

export function offsetBox(element: TreeNode) {
  if (!element || typeof element.getBoundingClientRect !== 'function') {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  var rect = element.getBoundingClientRect();
  var parent = element.offsetParent || element.parentElement;
  var left = rect.left;
  var top = rect.top;
  if (parent && typeof parent.getBoundingClientRect === 'function') {
    var prect = parent.getBoundingClientRect();
    left -= prect.left + (parent.clientLeft || 0);
    top -= prect.top + (parent.clientTop || 0);
  }
  return { left: left, top: top, width: rect.width, height: rect.height };
}
Object.defineProperty(Element.prototype, 'offsetParent', {
  configurable: true,
  enumerable: true,
  get: function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return null;
    var ownPosition = styleValue(this, 'position').toLowerCase();
    var parent = this.parentElement;
    while (parent !== null && parent !== undefined) {
      if (parent.localName === 'foreignObject') return parent;
      var position = styleValue(parent, 'position').toLowerCase();
      if (
        ownPosition !== 'fixed' &&
        (position === 'absolute' ||
          position === 'relative' ||
          position === 'fixed' ||
          position === 'sticky' ||
          parent.localName === 'body' ||
          parent.localName === 'html')
      ) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return null;
  },
});
['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop'].forEach(function (name) {
  var prop: keyof { left: number; top: number; width: number; height: number } =
    name === 'offsetWidth'
      ? 'width'
      : name === 'offsetHeight'
        ? 'height'
        : name === 'offsetLeft'
          ? 'left'
          : 'top';
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return 0;
      var box = offsetBox(this);
      return Math.round(box[prop]!);
    },
  });
});

export function clientSize(element: TreeNode, axis: string) {
  if (element === null || typeof element !== 'object' || element.nodeType !== 1) return 0;
  if (element.localName === 'img' && typeof globalThis.__zipImageNaturalSize === 'function') {
    var natural: Record<string, number> | null = null;
    try {
      natural = globalThis.__zipImageNaturalSize(element) as Record<string, number> | null;
    } catch (error) {
      natural = null;
    }
    if (natural !== null && natural !== undefined && natural[axis]! > 0) {
      var attribute = element.getAttribute(axis === 'width' ? 'width' : 'height');
      if (attribute === null || String(attribute).trim() === '') {
        return Math.round(natural[axis]!);
      }
    }
  }
  var box = elementClientRect(element);
  if (box === null) return 0;
  return Math.round(box[axis as keyof typeof box]! || 0);
}
['clientWidth', 'clientHeight'].forEach(function (name) {
  var axis = name === 'clientWidth' ? 'width' : 'height';
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      return clientSize(this, axis);
    },
  });
});

export var SCROLL = new WeakMap();
if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')) {
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    enumerable: true,
    get: function () {
      var doc = this && this.ownerDocument;
      if (
        doc &&
        (this === doc.documentElement || this === doc.scrollingElement) &&
        typeof globalThis.scrollY === 'number'
      ) {
        return globalThis.scrollY;
      }
      var value = SCROLL.get(this);
      return value && typeof value.top === 'number' ? value.top : 0;
    },
    set: function (value) {
      var doc = this && this.ownerDocument;
      if (
        doc &&
        (this === doc.documentElement || this === doc.scrollingElement) &&
        typeof globalThis.scrollTo === 'function'
      ) {
        void globalThis.scrollTo(
          typeof globalThis.scrollX === 'number' ? globalThis.scrollX : 0,
          Number(value) || 0,
        );
        return;
      }
      var state = SCROLL.get(this) || { top: 0, left: 0 };
      state.top = Number(value) || 0;
      SCROLL.set(this, state);
    },
  });
}
if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')) {
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    configurable: true,
    enumerable: true,
    get: function () {
      var doc = this && this.ownerDocument;
      if (
        doc &&
        (this === doc.documentElement || this === doc.scrollingElement) &&
        typeof globalThis.scrollX === 'number'
      ) {
        return globalThis.scrollX;
      }
      var value = SCROLL.get(this);
      return value && typeof value.left === 'number' ? value.left : 0;
    },
    set: function (value) {
      var doc = this && this.ownerDocument;
      if (
        doc &&
        (this === doc.documentElement || this === doc.scrollingElement) &&
        typeof globalThis.scrollTo === 'function'
      ) {
        void globalThis.scrollTo(
          Number(value) || 0,
          typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0,
        );
        return;
      }
      var state = SCROLL.get(this) || { top: 0, left: 0 };
      state.left = Number(value) || 0;
      SCROLL.set(this, state);
    },
  });
}
export function scrollExtent(element: TreeNode, axis: string) {
  var row = tableRow(element);
  var own = row.get(element);
  if (!own) return 0;
  return { x: own.x, y: own.y, width: 0, height: 0 };
}
export function tableRow(element: TreeNode) {
  return new Map();
}
export function scrollSize(element: TreeNode, horizontal: boolean) {
  var origin = layoutDocumentBoxes(element).get(element);
  var baseWidth = origin !== undefined ? origin.width : 0;
  var baseHeight = origin !== undefined ? origin.height : 0;
  var extent = 0;
  var all: ArrayLike<TreeNode> =
    typeof element.querySelectorAll === 'function' ? element.querySelectorAll('*') : [];
  for (var index = 0; index < all.length; index++) {
    var childBox = elementClientRect(all[index]!);
    if (childBox === null) continue;
    if (horizontal) {
      var right = childBox.x + childBox.width;
      var left = origin !== undefined ? origin.x : 0;
      if (right - left > extent) extent = right - left;
    } else {
      var bottom = childBox.y + childBox.height;
      var top = origin !== undefined ? origin.y : 0;
      if (bottom - top > extent) extent = bottom - top;
    }
  }
  return Math.max(horizontal ? baseWidth : baseHeight, extent);
}
if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')) {
  Object.defineProperty(Element.prototype, 'scrollWidth', {
    configurable: true,
    enumerable: true,
    get: function () {
      return scrollSize(this, true);
    },
  });
}
if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')) {
  Object.defineProperty(Element.prototype, 'scrollHeight', {
    configurable: true,
    enumerable: true,
    get: function () {
      return scrollSize(this, false);
    },
  });
}
if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
      var rect = elementClientRect(this);
      if (rect === null) return;
      var node = this.parentNode;
      while (node !== null && node !== undefined && node.nodeType === 1) {
        var overflow = styleValue(node, 'overflow');
        if (overflow === '') overflow = styleValue(node, 'overflow-y');
        if (/auto|scroll|hidden/.test(overflow)) {
          var ancestor = elementClientRect(node);
          if (ancestor !== null) {
            var state = SCROLL.get(node) || { top: 0, left: 0 };
            state.top = rect.y - ancestor.y;
            SCROLL.set(node, state);
          }
        }
        node = node.parentNode;
      }
    },
  });
}

API.styleValue = styleValue as unknown as SvgGeometryAPI['styleValue'];
API.parseCssLength = parseLength;
API.layoutBoxes = layoutDocumentBoxes;
API.viewportRect = viewportRect;
API.elementClientRect = elementClientRect;
