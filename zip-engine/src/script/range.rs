//! `Range` and `StaticRange`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. This module owns no other file.
//!
//! The algorithms stay in JavaScript and read only the `Node` surface of the
//! wrappers, as `traversal` does. A range holds two boundary points, and every
//! content algorithm cuts the tree at those points: one shallow clone or one
//! cut per partially contained branch, plus the children between them.

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

/// The `Range` and `StaticRange` classes of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function isCharacter(node) {
    var type = node.nodeType;
    return type === 3 || type === 4 || type === 7 || type === 8;
  }
  function isText(node) {
    return node.nodeType === 3 || node.nodeType === 4;
  }
  function data(node) {
    return node.nodeValue === null ? '' : node.nodeValue;
  }
  function nodeLength(node) {
    return isCharacter(node) ? node.length : node.childNodes.length;
  }
  function rootOf(node) {
    var current = node;
    while (current.parentNode !== null) {
      current = current.parentNode;
    }
    return current;
  }
  function indexOf(node) {
    var parent = node.parentNode;
    if (parent === null) {
      return -1;
    }
    var siblings = parent.childNodes;
    for (var i = 0; i < siblings.length; i++) {
      if (siblings[i] === node) {
        return i;
      }
    }
    return -1;
  }
  function childAt(node, index) {
    var children = node.childNodes;
    return index < children.length ? children[index] : null;
  }
  function isInclusiveAncestor(ancestor, node) {
    var current = node;
    while (current !== null) {
      if (current === ancestor) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
  }
  function pathOf(node) {
    var path = [];
    var current = node;
    while (current !== null) {
      path.unshift(current);
      current = current.parentNode;
    }
    return path;
  }
  function isPreceding(nodeA, nodeB) {
    var pathA = pathOf(nodeA);
    var pathB = pathOf(nodeB);
    if (pathA[0] !== pathB[0]) {
      return false;
    }
    var depth = 0;
    while (depth < pathA.length && depth < pathB.length && pathA[depth] === pathB[depth]) {
      depth++;
    }
    if (depth === pathA.length || depth === pathB.length) {
      return false;
    }
    return indexOf(pathA[depth]) < indexOf(pathB[depth]);
  }
  function comparePoints(nodeA, offsetA, nodeB, offsetB) {
    if (nodeA === nodeB) {
      if (offsetA === offsetB) {
        return 0;
      }
      return offsetA < offsetB ? -1 : 1;
    }
    if (isInclusiveAncestor(nodeA, nodeB)) {
      var child = nodeB;
      while (child.parentNode !== nodeA) {
        child = child.parentNode;
      }
      return indexOf(child) < offsetA ? 1 : -1;
    }
    if (isInclusiveAncestor(nodeB, nodeA)) {
      var container = nodeA;
      while (container.parentNode !== nodeB) {
        container = container.parentNode;
      }
      return offsetB > indexOf(container) ? -1 : 1;
    }
    return isPreceding(nodeA, nodeB) ? -1 : 1;
  }
  function nextInTreeOrder(node, root) {
    if (node.firstChild !== null) {
      return node.firstChild;
    }
    var current = node;
    while (current !== null && current !== root) {
      if (current.nextSibling !== null) {
        return current.nextSibling;
      }
      current = current.parentNode;
    }
    return null;
  }
  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }
  function fail(name, message) {
    return new DOMException(message, name);
  }
  function classify(what) {
    var node = what;
    if (node === null || typeof node !== 'object' || !(node instanceof Node)) {
      throw new TypeError('The value must be a node.');
    }
    return node;
  }
  function checkBoundaryPoint(node, offset) {
    if (node.nodeType === 10) {
      throw fail('InvalidNodeTypeError', 'The node is a doctype.');
    }
    if (offset > nodeLength(node)) {
      throw fail('IndexSizeError', 'The offset is larger than the node.');
    }
  }
  function cutAfter(node, offset) {
    if (isCharacter(node)) {
      node.data = data(node).slice(0, offset);
      return;
    }
    var children = node.childNodes;
    for (var i = children.length - 1; i >= offset; i--) {
      node.removeChild(children[i]);
    }
  }
  function cutBefore(node, offset) {
    if (isCharacter(node)) {
      node.data = data(node).slice(offset);
      return;
    }
    var children = node.childNodes;
    for (var i = offset - 1; i >= 0; i--) {
      node.removeChild(children[i]);
    }
  }
  function precedingSiblings(node) {
    var siblings = [];
    var previous = node.previousSibling;
    while (previous !== null) {
      siblings.unshift(previous);
      previous = previous.previousSibling;
    }
    return siblings;
  }
  function followingSiblings(node) {
    var siblings = [];
    var next = node.nextSibling;
    while (next !== null) {
      siblings.push(next);
      next = next.nextSibling;
    }
    return siblings;
  }
  function cloneWithData(node, text) {
    var copy = node.cloneNode(false);
    copy.data = text;
    return copy;
  }

  function makeRangeLike(range, start, end) {
    var made = new Range();
    made.__start = start;
    made.__end = end;
    return made;
  }

  function commonAncestor(range) {
    var container = range.__start.node;
    while (!isInclusiveAncestor(container, range.__end.node)) {
      container = container.parentNode;
      if (container === null) {
        return null;
      }
    }
    return container;
  }

  function containedIn(node, range) {
    if (rootOf(node) !== rootOf(range.__start.node)) {
      return false;
    }
    return comparePoints(node, 0, range.__start.node, range.__start.offset) > 0 &&
           comparePoints(node, nodeLength(node), range.__end.node, range.__end.offset) < 0;
  }

  // The children of the common ancestor that contain a boundary node.
  function partialChildren(range) {
    var common = commonAncestor(range);
    var startNode = range.__start.node;
    var endNode = range.__end.node;
    var first = null;
    var last = null;
    if (startNode !== common) {
      first = startNode;
      while (first.parentNode !== common) {
        first = first.parentNode;
      }
    }
    if (endNode !== common) {
      last = endNode;
      while (last.parentNode !== common) {
        last = last.parentNode;
      }
    }
    return { common: common, first: first, last: last };
  }

  function containedChildren(range, common, first, last) {
    var children = [];
    var from = first === null ? range.__start.offset : indexOf(first) + 1;
    var to = last === null ? range.__end.offset : indexOf(last);
    var all = common.childNodes;
    for (var i = from; i < to && i < all.length; i++) {
      children.push(all[i]);
    }
    return children;
  }

  // Moves the suffix of `root` after the boundary point into `target`.
  function moveAfter(root, node, offset, target) {
    if (isCharacter(node)) {
      target.appendChild(cloneWithData(node, data(node).slice(offset)));
      node.data = data(node).slice(0, offset);
    } else {
      var children = node.childNodes;
      while (children.length > offset) {
        target.appendChild(children[offset]);
      }
    }
    var current = node;
    while (current !== root) {
      followingSiblings(current).forEach(function (sibling) {
        target.appendChild(sibling);
      });
      current = current.parentNode;
    }
  }

  // Moves the prefix of `root` before the boundary point into `target`.
  function moveBefore(root, node, offset, target) {
    var path = pathOf(node);
    var rootDepth = path.lastIndexOf(root);
    if (rootDepth === -1) {
      return;
    }
    for (var depth = rootDepth + 1; depth < path.length; depth++) {
      precedingSiblings(path[depth]).forEach(function (sibling) {
        target.appendChild(sibling);
      });
    }
    if (isCharacter(node)) {
      target.appendChild(cloneWithData(node, data(node).slice(0, offset)));
      node.data = data(node).slice(offset);
    } else {
      var children = node.childNodes;
      for (var index = 0; index < offset && children.length > 0; index++) {
        target.appendChild(children[0]);
      }
    }
  }

  function deleteAfter(root, node, offset) {
    cutAfter(node, offset);
    var current = node;
    while (current !== root) {
      followingSiblings(current).forEach(function (sibling) {
        sibling.parentNode.removeChild(sibling);
      });
      current = current.parentNode;
    }
  }

  function deleteBefore(root, node, offset) {
    cutBefore(node, offset);
    var path = pathOf(node);
    var rootDepth = path.lastIndexOf(root);
    if (rootDepth === -1) {
      return;
    }
    for (var depth = rootDepth + 1; depth < path.length; depth++) {
      precedingSiblings(path[depth]).forEach(function (sibling) {
        sibling.parentNode.removeChild(sibling);
      });
    }
  }

  function cloneAfter(root, node, offset, target) {
    if (isCharacter(node)) {
      var tail = data(node).slice(offset);
      if (tail.length > 0) {
        target.appendChild(cloneWithData(node, tail));
      }
    } else {
      var children = node.childNodes;
      for (var index = offset; index < children.length; index++) {
        target.appendChild(children[index].cloneNode(true));
      }
    }
    var current = node;
    while (current !== root) {
      followingSiblings(current).forEach(function (sibling) {
        target.appendChild(sibling.cloneNode(true));
      });
      current = current.parentNode;
    }
  }

  function cloneBefore(root, node, offset, target) {
    var path = pathOf(node);
    var rootDepth = path.lastIndexOf(root);
    if (rootDepth === -1) {
      return;
    }
    for (var depth = rootDepth + 1; depth < path.length; depth++) {
      precedingSiblings(path[depth]).forEach(function (sibling) {
        target.appendChild(sibling.cloneNode(true));
      });
    }
    if (isCharacter(node)) {
      var head = data(node).slice(0, offset);
      if (head.length > 0) {
        target.appendChild(cloneWithData(node, head));
      }
    } else {
      var children = node.childNodes;
      for (var index = 0; index < offset; index++) {
        target.appendChild(children[index].cloneNode(true));
      }
    }
  }

  function splitAt(node, offset) {
    var text = data(node);
    var tail = node.ownerDocument.createTextNode(text.slice(offset));
    node.data = text.slice(0, offset);
    if (node.parentNode !== null) {
      node.parentNode.insertBefore(tail, node.nextSibling);
    }
    return tail;
  }

  function selectNode(range, node) {
    if (node.nodeType === 10) {
      throw fail('InvalidNodeTypeError', 'The node is a doctype.');
    }
    var parent = node.parentNode;
    if (parent === null) {
      throw fail('InvalidNodeTypeError', 'The node has no parent.');
    }
    var index = indexOf(node);
    range.__start = { node: parent, offset: index };
    range.__end = { node: parent, offset: index + 1 };
  }

  function Range() {
    if (!(this instanceof Range)) {
      throw new TypeError('Illegal constructor');
    }
    this.__start = { node: document, offset: 0 };
    this.__end = { node: document, offset: 0 };
  }
  Object.defineProperty(Range.prototype, Symbol.toStringTag, {
    value: 'Range', configurable: true
  });
  Object.defineProperty(Range.prototype, 'startContainer', {
    get: function () { return this.__start.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'startOffset', {
    get: function () { return this.__start.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endContainer', {
    get: function () { return this.__end.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endOffset', {
    get: function () { return this.__end.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'collapsed', {
    get: function () {
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });
  Object.defineProperty(Range.prototype, 'commonAncestorContainer', {
    get: function () { return commonAncestor(this); }, configurable: true
  });

  var CONSTANTS = [
    ['START_TO_START', 0], ['START_TO_END', 1],
    ['END_TO_END', 2], ['END_TO_START', 3]
  ];
  CONSTANTS.forEach(function (constant) {
    [Range, Range.prototype].forEach(function (target) {
      Object.defineProperty(target, constant[0], {
        value: constant[1], writable: false, enumerable: true, configurable: false
      });
    });
  });

  var METHODS = {
    setStart: function (node, offset) {
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        this.__start = point;
        this.__end = point;
        return;
      }
      if (comparePoints(container, offset, this.__end.node, this.__end.offset) > 0) {
        this.__end = point;
      }
      this.__start = point;
    },
    setEnd: function (node, offset) {
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        this.__start = point;
        this.__end = point;
        return;
      }
      if (comparePoints(container, offset, this.__start.node, this.__start.offset) < 0) {
        this.__start = point;
      }
      this.__end = point;
    },
    setStartBefore: function (node) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setStart(parent, indexOf(container));
    },
    setStartAfter: function (node) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setStart(parent, indexOf(container) + 1);
    },
    setEndBefore: function (node) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setEnd(parent, indexOf(container));
    },
    setEndAfter: function (node) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setEnd(parent, indexOf(container) + 1);
    },
    collapse: function (toStart) {
      if (toStart === true) {
        this.__end = this.__start;
      } else {
        this.__start = this.__end;
      }
    },
    selectNode: function (node) {
      selectNode(this, classify(node));
    },
    selectNodeContents: function (node) {
      var container = classify(node);
      if (container.nodeType === 10) {
        throw fail('InvalidNodeTypeError', 'The node is a doctype.');
      }
      this.__start = { node: container, offset: 0 };
      this.__end = { node: container, offset: nodeLength(container) };
    },
    comparePoint: function (node, offset) {
      var container = classify(node);
      offset = toUnsignedLong(offset);
      if (rootOf(container) !== rootOf(this.__start.node)) {
        throw fail('WrongDocumentError', 'The node is in another tree.');
      }
      checkBoundaryPoint(container, offset);
      if (comparePoints(container, offset, this.__start.node, this.__start.offset) < 0) {
        return -1;
      }
      if (comparePoints(container, offset, this.__end.node, this.__end.offset) > 0) {
        return 1;
      }
      return 0;
    },
    compareBoundaryPoints: function (how, sourceRange) {
      if (how !== 0 && how !== 1 && how !== 2 && how !== 3) {
        throw new TypeError('The comparison value is not a valid constant.');
      }
      if (!(sourceRange instanceof Range)) {
        throw new TypeError('The source is not a Range.');
      }
      if (rootOf(this.__start.node) !== rootOf(sourceRange.__start.node)) {
        throw fail('WrongDocumentError', 'The ranges are in different trees.');
      }
      var thisPoint;
      var otherPoint;
      if (how === 0) {
        thisPoint = this.__start;
        otherPoint = sourceRange.__start;
      } else if (how === 1) {
        thisPoint = this.__end;
        otherPoint = sourceRange.__start;
      } else if (how === 2) {
        thisPoint = this.__end;
        otherPoint = sourceRange.__end;
      } else {
        thisPoint = this.__start;
        otherPoint = sourceRange.__end;
      }
      return comparePoints(
        thisPoint.node, thisPoint.offset, otherPoint.node, otherPoint.offset
      );
    },
    isPointInRange: function (node, offset) {
      var container = classify(node);
      offset = toUnsignedLong(offset);
      if (rootOf(container) !== rootOf(this.__start.node)) {
        return false;
      }
      checkBoundaryPoint(container, offset);
      return comparePoints(container, offset, this.__start.node, this.__start.offset) >= 0 &&
             comparePoints(container, offset, this.__end.node, this.__end.offset) <= 0;
    },
    intersectsNode: function (node) {
      var container = classify(node);
      if (rootOf(container) !== rootOf(this.__start.node)) {
        return false;
      }
      var parent = container.parentNode;
      if (parent === null) {
        return true;
      }
      var offset = indexOf(container);
      return comparePoints(parent, offset, this.__end.node, this.__end.offset) < 0 &&
             comparePoints(parent, offset + 1, this.__start.node, this.__start.offset) > 0;
    },
    deleteContents: function () {
      if (this.collapsed) {
        return;
      }
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      var endNode = this.__end.node;
      var endOffset = this.__end.offset;
      if (startNode === endNode) {
        if (isCharacter(startNode)) {
          startNode.data = data(startNode).slice(0, startOffset) + data(startNode).slice(endOffset);
        } else {
          var children = startNode.childNodes;
          for (var index = endOffset - 1; index >= startOffset; index--) {
            startNode.removeChild(children[index]);
          }
        }
        this.__end = { node: startNode, offset: startOffset };
        return;
      }
      var parts = partialChildren(this);
      if (parts.first !== null) {
        deleteAfter(parts.first, startNode, startOffset);
      }
      if (parts.last !== null) {
        deleteBefore(parts.last, endNode, endOffset);
      }
      containedChildren(this, parts.common, parts.first, parts.last).forEach(function (child) {
        parts.common.removeChild(child);
      });
      this.__start = { node: startNode, offset: startOffset };
      this.__end = { node: startNode, offset: startOffset };
    },
    extractContents: function () {
      var fragment = document.createDocumentFragment();
      if (this.collapsed) {
        return fragment;
      }
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      var endNode = this.__end.node;
      var endOffset = this.__end.offset;
      if (startNode === endNode) {
        if (isCharacter(startNode)) {
          fragment.appendChild(
            cloneWithData(startNode, data(startNode).slice(startOffset, endOffset))
          );
          startNode.data =
            data(startNode).slice(0, startOffset) + data(startNode).slice(endOffset);
        } else {
          var children = startNode.childNodes;
          for (var index = startOffset; index < endOffset && children.length > startOffset; index++) {
            fragment.appendChild(children[startOffset]);
          }
        }
        this.__end = { node: startNode, offset: startOffset };
        return fragment;
      }
      var parts = partialChildren(this);
      if (parts.first !== null) {
        var firstClone = parts.first.cloneNode(false);
        moveAfter(parts.first, startNode, startOffset, firstClone);
        fragment.appendChild(firstClone);
      }
      containedChildren(this, parts.common, parts.first, parts.last).forEach(function (child) {
        fragment.appendChild(child);
      });
      if (parts.last !== null) {
        var lastClone = parts.last.cloneNode(false);
        moveBefore(parts.last, endNode, endOffset, lastClone);
        fragment.appendChild(lastClone);
      }
      this.__start = { node: startNode, offset: startOffset };
      this.__end = { node: startNode, offset: startOffset };
      return fragment;
    },
    cloneContents: function () {
      var fragment = document.createDocumentFragment();
      if (this.collapsed) {
        return fragment;
      }
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      var endNode = this.__end.node;
      var endOffset = this.__end.offset;
      if (startNode === endNode) {
        if (isCharacter(startNode)) {
          fragment.appendChild(
            cloneWithData(startNode, data(startNode).slice(startOffset, endOffset))
          );
        } else {
          var children = startNode.childNodes;
          for (var index = startOffset; index < endOffset; index++) {
            fragment.appendChild(children[index].cloneNode(true));
          }
        }
        return fragment;
      }
      var parts = partialChildren(this);
      if (parts.first !== null) {
        var firstClone = parts.first.cloneNode(false);
        cloneAfter(parts.first, startNode, startOffset, firstClone);
        fragment.appendChild(firstClone);
      }
      containedChildren(this, parts.common, parts.first, parts.last).forEach(function (child) {
        fragment.appendChild(child.cloneNode(true));
      });
      if (parts.last !== null) {
        var lastClone = parts.last.cloneNode(false);
        cloneBefore(parts.last, endNode, endOffset, lastClone);
        fragment.appendChild(lastClone);
      }
      return fragment;
    },
    insertNode: function (node) {
      var inserted = classify(node);
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      if (startNode.nodeType === 7 || startNode.nodeType === 8) {
        throw fail('HierarchyRequestError', 'The start node has no data to insert into.');
      }
      if (isText(startNode) && startNode.parentNode === null) {
        throw fail('HierarchyRequestError', 'The start node has no parent.');
      }
      if (inserted.nodeType === 9) {
        throw fail('HierarchyRequestError', 'A document cannot be inserted.');
      }
      var referenceNode = isText(startNode) ? startNode : childAt(startNode, startOffset);
      var parent = referenceNode !== null ? referenceNode.parentNode : startNode;
      if (isInclusiveAncestor(inserted, parent)) {
        throw fail('HierarchyRequestError', 'The node contains the parent.');
      }
      var parentType = parent.nodeType;
      if (parentType !== 1 && parentType !== 9 && parentType !== 11) {
        throw fail('HierarchyRequestError', 'The parent cannot hold children.');
      }
      if (isText(startNode)) {
        referenceNode = splitAt(startNode, startOffset);
      }
      if (inserted === referenceNode) {
        referenceNode = referenceNode.nextSibling;
      }
      if (inserted.parentNode !== null) {
        inserted.parentNode.removeChild(inserted);
      }
      var newOffset = referenceNode === null ? nodeLength(parent) : indexOf(referenceNode);
      newOffset += inserted.nodeType === 11 ? nodeLength(inserted) : 1;
      parent.insertBefore(inserted, referenceNode);
      if (this.collapsed) {
        this.__start = { node: parent, offset: newOffset };
      }
      this.__end = { node: parent, offset: newOffset };
    },
    surroundContents: function (newParent) {
      var parent = classify(newParent);
      if (parent.nodeType === 9 || parent.nodeType === 10 || parent.nodeType === 11) {
        throw fail('InvalidNodeTypeError', 'The new parent cannot wrap content.');
      }
      var parts = partialChildren(this);
      if ((parts.first !== null && !isText(parts.first)) ||
          (parts.last !== null && !isText(parts.last))) {
        throw fail('InvalidStateError', 'A non-text node is partially contained.');
      }
      var fragment = this.extractContents();
      while (parent.firstChild !== null) {
        parent.removeChild(parent.firstChild);
      }
      this.insertNode(parent);
      parent.appendChild(fragment);
      selectNode(this, parent);
    },
    cloneRange: function () {
      return makeRangeLike(this, this.__start, this.__end);
    },
    detach: function () {},
    toString: function () {
      var output = '';
      var root = rootOf(this.__start.node);
      var node = root;
      while (node !== null) {
        if (isText(node)) {
          var low = node === this.__start.node ? this.__start.offset : 0;
          var high = node === this.__end.node ? this.__end.offset : nodeLength(node);
          if (low < high &&
              comparePoints(node, low, this.__start.node, this.__start.offset) >= 0 &&
              comparePoints(node, high, this.__end.node, this.__end.offset) <= 0) {
            output += data(node).slice(low, high);
          }
        }
        node = nextInTreeOrder(node, root);
      }
      return output;
    }
  };
  Object.keys(METHODS).forEach(function (name) {
    Object.defineProperty(Range.prototype, name, {
      value: METHODS[name], writable: true, configurable: true
    });
  });

  function StaticRange(init) {
    if (!(this instanceof StaticRange)) {
      throw new TypeError('Illegal constructor');
    }
    if (init === undefined || init === null) {
      throw new TypeError('The init member is required.');
    }
    var startContainer = init.startContainer;
    var endContainer = init.endContainer;
    if (!(startContainer instanceof Node) || !(endContainer instanceof Node)) {
      throw new TypeError('The boundary points need nodes.');
    }
    var startOffset = toUnsignedLong(init.startOffset);
    var endOffset = toUnsignedLong(init.endOffset);
    checkBoundaryPoint(startContainer, startOffset);
    checkBoundaryPoint(endContainer, endOffset);
    this.__start = { node: startContainer, offset: startOffset };
    this.__end = { node: endContainer, offset: endOffset };
  }
  Object.defineProperty(StaticRange.prototype, Symbol.toStringTag, {
    value: 'StaticRange', configurable: true
  });
  ['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (name) {
    Object.defineProperty(StaticRange.prototype, name, {
      get: function () {
        return name === 'startContainer' || name === 'startOffset'
          ? this.__start[name === 'startContainer' ? 'node' : 'offset']
          : this.__end[name === 'endContainer' ? 'node' : 'offset'];
      },
      configurable: true
    });
  });
  Object.defineProperty(StaticRange.prototype, 'collapsed', {
    get: function () {
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });

  globalThis.__zipCreateRange = function () {
    return new Range();
  };
  globalThis.Range = Range;
  globalThis.StaticRange = StaticRange;
})();
"#;

/// Installs the `Range` classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let error = || EngineError::ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the range classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds `document.createRange` to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    super::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
}
