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

use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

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
  // Replaces the data through the binding, so the mutation is announced even
  // when the page has replaced a data accessor on a node or its prototype.
  function replaceData(node, text) {
    var before = data(node).length;
    globalThis.__zipSetData(node, text);
    globalThis.__zipRangeUpdates.replacedData(node, 0, before, text.length);
  }
  // A processing instruction and a comment are character data too, and their
  // `length` is the length of their data. A document type has none, so the
  // data read is the one that every character-data node shares.
  function nodeLength(node) {
    return isCharacter(node) ? data(node).length : node.childNodes.length;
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
  function isElement(node) {
    return node.nodeType === 1;
  }
  function isDoctype(node) {
    return node.nodeType === 10;
  }
  function childrenWhere(node, test) {
    var children = node.childNodes;
    var found = [];
    for (var i = 0; i < children.length; i++) {
      if (test(children[i])) {
        found.push(children[i]);
      }
    }
    return found;
  }
  // The pre-insertion validity of the standard, in its order, so a rejection
  // happens before the tree changes. `insertBefore` runs the same checks in the
  // same order; this copy exists only because `insertNode` splits a text node
  // before it inserts, and a split is a change.
  function preInsertFailure(node, parent, child) {
    var parentType = parent.nodeType;
    if (parentType !== 1 && parentType !== 9 && parentType !== 11) {
      return 'HierarchyRequestError';
    }
    if (isInclusiveAncestor(node, parent)) {
      return 'HierarchyRequestError';
    }
    if (child !== null && child.parentNode !== parent) {
      return 'NotFoundError';
    }
    var type = node.nodeType;
    if (type !== 1 && type !== 3 && type !== 4 && type !== 7 && type !== 8 &&
        type !== 10 && type !== 11) {
      return 'HierarchyRequestError';
    }
    if ((isText(node) && parentType === 9) || (type === 10 && parentType !== 9)) {
      return 'HierarchyRequestError';
    }
    if (parentType !== 9) {
      return null;
    }
    var trailing = function () {
      if (child === null) {
        return [];
      }
      var siblings = parent.childNodes;
      var after = [];
      for (var i = indexOf(child) + 1; i < siblings.length; i++) {
        after.push(siblings[i]);
      }
      return after;
    };
    if (type === 11) {
      if (childrenWhere(node, isElement).length > 1) {
        return 'HierarchyRequestError';
      }
      if (childrenWhere(node, isText).length > 0) {
        return 'HierarchyRequestError';
      }
      if (childrenWhere(node, isElement).length === 1) {
        if (childrenWhere(parent, isElement).length > 0) {
          return 'HierarchyRequestError';
        }
        if (child !== null && isDoctype(child)) {
          return 'HierarchyRequestError';
        }
        if (trailing().some(isDoctype)) {
          return 'HierarchyRequestError';
        }
      }
    } else if (type === 1) {
      if (childrenWhere(parent, isElement).length > 0) {
        return 'HierarchyRequestError';
      }
      if (child !== null && isDoctype(child)) {
        return 'HierarchyRequestError';
      }
      if (trailing().some(isDoctype)) {
        return 'HierarchyRequestError';
      }
    } else if (type === 10) {
      if (childrenWhere(parent, isDoctype).length > 0) {
        return 'HierarchyRequestError';
      }
      if (child !== null && childrenWhere(parent, isElement).length > 0) {
        return 'HierarchyRequestError';
      }
    }
    return null;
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
  // WebIDL converts an `unsigned short` argument this way: NaN, the zeros and
  // the infinities become +0, and the other numbers wrap modulo 2^16.
  function toUnsignedShort(value) {
    var number = Number(value);
    if (!isFinite(number) || number === 0) {
      return 0;
    }
    number = Math.trunc(number) % 65536;
    return number < 0 ? number + 65536 : number;
  }
  function fail(name, message) {
    return new DOMException(message, name);
  }
  // A node is a node in every realm: a page that holds a node of a frame, or a
  // frame that holds a node of the page, gets the wrapper of the other realm,
  // and `instanceof` answers false for it. The node type is the portable test.
  function isNodeValue(value) {
    if (value === null || typeof value !== 'object') {
      return false;
    }
    if (value instanceof Node) {
      return true;
    }
    var type = value.nodeType;
    return typeof type === 'number' && type >= 1 && type <= 12;
  }
  function classify(what) {
    var node = what;
    if (!isNodeValue(node)) {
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
      replaceData(node, data(node).slice(0, offset));
      return;
    }
    var children = node.childNodes;
    for (var i = children.length - 1; i >= offset; i--) {
      node.removeChild(children[i]);
    }
  }
  function cutBefore(node, offset) {
    if (isCharacter(node)) {
      replaceData(node, data(node).slice(offset));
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
    replaceData(copy, text);
    return copy;
  }

  function makeRangeLike(range, start, end) {
    var made = new Range();
    at(made, 'start', start.node, start.offset);
    at(made, 'end', end.node, end.offset);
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

  // The containers of the levels below `root`, one per ancestor of the
  // boundary node, nested from `target` down to the level of the boundary.
  //
  // A boundary that sits inside a chain of elements keeps that chain in the
  // fragment: the standard wraps the content of each level in a shallow clone
  // of the ancestor of that level. One flat container drops the ancestors
  // between the partially contained child and the boundary node.
  function levelContainers(root, node, target) {
    var path = pathOf(node);
    var rootDepth = path.lastIndexOf(root);
    if (rootDepth === -1) {
      return null;
    }
    // A character-data node holds no child, so its clone is the data of the
    // boundary slice and the levels stop at its parent.
    var limit = isCharacter(node) ? path.length - 1 : path.length;
    var containers = [target];
    for (var depth = rootDepth + 1; depth < limit; depth++) {
      var clone = path[depth].cloneNode(false);
      containers[containers.length - 1].appendChild(clone);
      containers.push(clone);
    }
    return { path: path, rootDepth: rootDepth, containers: containers };
  }

  // Moves the suffix of `root` after the boundary point into `target`.
  function moveAfter(root, node, offset, target) {
    var levels = levelContainers(root, node, target);
    if (levels === null) {
      return;
    }
    var deepest = levels.containers[levels.containers.length - 1];
    if (isCharacter(node)) {
      deepest.appendChild(cloneWithData(node, data(node).slice(offset)));
      replaceData(node, data(node).slice(0, offset));
    } else {
      var children = node.childNodes;
      while (children.length > offset) {
        deepest.appendChild(children[offset]);
      }
    }
    for (var level = levels.path.length - 1; level > levels.rootDepth; level--) {
      var container = levels.containers[level - levels.rootDepth - 1];
      followingSiblings(levels.path[level]).forEach(function (sibling) {
        container.appendChild(sibling);
      });
    }
  }

  // The container of the prefix side of a boundary: the siblings of each level
  // come before the clone of the element of that level, so the levels are built
  // in order. The prefix side cannot use [`levelContainers`]: it would put the
  // clone of the boundary ancestor ahead of the siblings that come before it.
  function prefixContainer(root, node, target, move) {
    var path = pathOf(node);
    var rootDepth = path.lastIndexOf(root);
    if (rootDepth === -1) {
      return null;
    }
    var container = target;
    for (var depth = rootDepth + 1; depth < path.length; depth++) {
      precedingSiblings(path[depth]).forEach(function (sibling) {
        container.appendChild(move ? sibling : sibling.cloneNode(true));
      });
      // The boundary content belongs to the container of its parent, so a
      // character-data node adds no level of its own.
      if (isCharacter(node) && depth === path.length - 1) {
        break;
      }
      var clone = path[depth].cloneNode(false);
      container.appendChild(clone);
      container = clone;
    }
    return container;
  }

  // Moves the prefix of `root` before the boundary point into `target`.
  function moveBefore(root, node, offset, target) {
    var container = prefixContainer(root, node, target, true);
    if (container === null) {
      return;
    }
    if (isCharacter(node)) {
      container.appendChild(cloneWithData(node, data(node).slice(0, offset)));
      replaceData(node, data(node).slice(offset));
    } else {
      for (var index = 0; index < offset && node.childNodes.length > 0; index++) {
        container.appendChild(node.childNodes[0]);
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

  // A boundary character-data node is cloned even when the slice is empty.
  //
  // The standard clones the partially contained child and sets its data to the
  // substring, and a substring of length zero is still a node: a range that
  // ends at offset 0 of a text node leaves an empty text node in the fragment,
  // as the suite checks. Dropping it changes the child count of the clone.
  function cloneAfter(root, node, offset, target) {
    var levels = levelContainers(root, node, target);
    if (levels === null) {
      return;
    }
    var deepest = levels.containers[levels.containers.length - 1];
    if (isCharacter(node)) {
      deepest.appendChild(cloneWithData(node, data(node).slice(offset)));
    } else {
      var children = node.childNodes;
      for (var index = offset; index < children.length; index++) {
        deepest.appendChild(children[index].cloneNode(true));
      }
    }
    for (var level = levels.path.length - 1; level > levels.rootDepth; level--) {
      var container = levels.containers[level - levels.rootDepth - 1];
      followingSiblings(levels.path[level]).forEach(function (sibling) {
        container.appendChild(sibling.cloneNode(true));
      });
    }
  }

  function cloneBefore(root, node, offset, target) {
    var container = prefixContainer(root, node, target, false);
    if (container === null) {
      return;
    }
    if (isCharacter(node)) {
      container.appendChild(cloneWithData(node, data(node).slice(0, offset)));
    } else {
      var children = node.childNodes;
      for (var index = 0; index < offset; index++) {
        container.appendChild(children[index].cloneNode(true));
      }
    }
  }

  // The point a range collapses to once its content is removed.
  //
  // The standard keeps the start when the start node is an ancestor container
  // of the end node, and otherwise names the ancestor of the start node that
  // sits just above the end node. The point is read before the tree changes.
  function collapsePoint(startNode, startOffset, endNode) {
    if (startNode === endNode || isInclusiveAncestor(startNode, endNode)) {
      return { node: startNode, offset: startOffset };
    }
    var reference = startNode;
    while (reference.parentNode !== null &&
           !isInclusiveAncestor(reference.parentNode, endNode)) {
      reference = reference.parentNode;
    }
    return { node: reference.parentNode, offset: indexOf(reference) + 1 };
  }
  // Splits a character-data node the way the standard does.
  //
  // `splitText` owns the move of every live boundary point past the cut; a
  // manual data write would report a data replacement instead, and that record
  // collapses a point that sits past the cut to the offset of the write, which
  // is 0 here.
  function splitAt(node, offset) {
    if (typeof node.splitText === 'function') {
      return node.splitText(offset);
    }
    var text = data(node);
    var tail = node.ownerDocument.createTextNode(text.slice(offset));
    replaceData(node, text.slice(0, offset));
    if (node.parentNode !== null) {
      node.parentNode.insertBefore(tail, node.nextSibling);
    }
    return tail;
  }

  // Live ranges. Each mutation is appended to one log, and a range applies the
  // records that happened since its last read. Cost then follows the reads of a
  // range, not the number of ranges alive at the same time, which the range
  // matrices make very large.
  var log = [];
  // The log is capped, so one long script cannot grow it without bound. `base`
  // is the absolute index of `log[0]`: a range counts records with one absolute
  // number, so dropping the oldest records costs it nothing but the records it
  // never read, which is the documented limit of the module. Counting from a
  // per-generation zero instead would make every range replay the whole log
  // after each drop.
  var base = 0;
  var LOG_LIMIT = 8000;

  // The number of ranges that have read the log at least once. Until one
  // exists, no range can observe a record: a new range starts its sync at the
  // end of the log, so an older record is unreadable for it. A page that never
  // reads a range therefore stores nothing, and moving a fragment of 10,000
  // children costs no record at all.
  var watching = 0;

  function watch(range) {
    if (range.__sync === undefined) {
      watching += 1;
    }
  }

  function push(record) {
    if (watching === 0) {
      return;
    }
    log.push(record);
    if (log.length >= LOG_LIMIT) {
      log.length = 0;
      base += LOG_LIMIT;
    }
  }

  function inserted(parent, index, count) {
    push({ kind: 1, parent: parent, index: index, count: count });
  }

  function removed(parent, index, node) {
    push({ kind: 2, parent: parent, index: index, node: node });
  }

  function replacedData(node, offset, count, added) {
    push({ kind: 3, node: node, offset: offset, count: count, added: added });
  }

  function splitted(node, offset, tail, parent, index) {
    push({
      kind: 4, node: node, offset: offset, tail: tail,
      parent: parent, index: index
    });
  }

  function merged(node, sibling, offset, parent, index) {
    push({
      kind: 5, node: node, sibling: sibling, offset: offset,
      parent: parent, index: index
    });
  }

  function applyInserted(range, record) {
    var parent = record.parent;
    if (range.__start.node === parent && range.__start.offset > record.index) {
      range.__start.offset += record.count;
    }
    if (range.__end.node === parent && range.__end.offset > record.index) {
      range.__end.offset += record.count;
    }
  }

  function applyRemoved(range, record) {
    var parent = record.parent;
    var index = record.index;
    var collapse = function (point) {
      if (isInclusiveAncestor(record.node, point.node)) {
        point.node = parent;
        point.offset = index;
        return;
      }
      if (point.node === parent && point.offset > index) {
        point.offset -= 1;
      }
    };
    collapse(range.__start);
    collapse(range.__end);
  }

  function applyData(range, record) {
    var adjust = function (point) {
      if (point.node !== record.node || point.offset <= record.offset) {
        return;
      }
      if (point.offset <= record.offset + record.count) {
        point.offset = record.offset;
        return;
      }
      point.offset = point.offset - record.count + record.added;
    };
    adjust(range.__start);
    adjust(range.__end);
  }

  function applySplit(range, record) {
    var move = function (point) {
      if (point.node === record.node && point.offset > record.offset) {
        // A split that inserted its tail moves the point into the tail. A
        // split of a detached node inserts nothing, so the point stays on the
        // node and its offset clamps to the split point, as replaceData does.
        if (record.tail === null) {
          point.offset = record.offset;
        } else {
          point.node = record.tail;
          point.offset -= record.offset;
        }
        return;
      }
      // The tail takes the place just after the split node, so a point of the
      // parent that sits right after that node moves one place further.
      if (record.tail !== null && point.node === record.parent &&
          point.offset === record.index + 1) {
        point.offset += 1;
      }
    };
    move(range.__start);
    move(range.__end);
  }

  function applyMerged(range, record) {
    var move = function (point) {
      if (point.node === record.sibling) {
        point.node = record.node;
        point.offset += record.offset;
        return;
      }
      // A point of the parent that sits at the boundary the merged text now
      // covers moves into the kept text, at the offset it names.
      if (record.parent !== undefined && record.parent !== null &&
          point.node === record.parent && point.offset === record.index) {
        point.node = record.node;
        point.offset = record.offset;
      }
    };
    move(range.__start);
    move(range.__end);
  }

  // Applies the mutations that happened since the last read of `range`.
  function sync(range) {
    var end = base + log.length;
    if (range.__sync === undefined) {
      watch(range);
      range.__sync = end;
      return;
    }
    if (range.__sync < base) {
      // The records this range never read are gone; it starts at the oldest
      // record that is still here.
      range.__sync = base;
    }
    while (range.__sync < end) {
      var record = log[range.__sync - base];
      range.__sync += 1;
      if (record.kind === 1) {
        applyInserted(range, record);
      } else if (record.kind === 2) {
        applyRemoved(range, record);
      } else if (record.kind === 3) {
        applyData(range, record);
      } else if (record.kind === 4) {
        applySplit(range, record);
      } else {
        applyMerged(range, record);
      }
    }
  }

  // Sets one boundary point, after the mutations that the caller already saw.
  // The records up to this point are dropped for this range.
  function at(range, which, node, offset) {
    watch(range);
    if (which === 'start') {
      range.__start = { node: node, offset: offset };
    } else {
      range.__end = { node: node, offset: offset };
    }
    range.__sync = base + log.length;
  }

  globalThis.__zipRangeUpdates = {
    // True while at least one range reads the log, so a wrapper can skip its
    // own bookkeeping when none does.
    active: function () { return watching > 0; },
    inserted: inserted,
    removed: removed,
    replacedData: replacedData,
    splitted: splitted,
    merged: merged
  };

  // A doctype may be selected: the boundary points land in its parent, so no
  // point is ever inside the doctype itself.
  function selectNode(range, node) {
    var parent = node.parentNode;
    if (parent === null) {
      throw fail('InvalidNodeTypeError', 'The node has no parent.');
    }
    var index = indexOf(node);
    at(range, 'start', parent, index);
    at(range, 'end', parent, index + 1);
  }

  function Range() {
    if (!(this instanceof Range)) {
      throw new TypeError('Illegal constructor');
    }
    at(this, 'start', document, 0);
    at(this, 'end', document, 0);
  }
  Object.defineProperty(Range.prototype, Symbol.toStringTag, {
    value: 'Range', configurable: true
  });
  Object.defineProperty(Range.prototype, 'startContainer', {
    get: function () { sync(this); return this.__start.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'startOffset', {
    get: function () { sync(this); return this.__start.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endContainer', {
    get: function () { sync(this); return this.__end.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endOffset', {
    get: function () { sync(this); return this.__end.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'collapsed', {
    get: function () {
      sync(this);
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });
  Object.defineProperty(Range.prototype, 'commonAncestorContainer', {
    get: function () { sync(this); return commonAncestor(this); }, configurable: true
  });
  function rangeZeroRect() {
    return {
      x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0,
      toJSON: function () {
        return {x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0};
      }
    };
  }
  function rangeClientRect(range) {
    sync(range);
    var hook = globalThis.__zipSvgRangeClientRect;
    if (typeof hook === 'function') {
      try {
        var box = hook(range.__start.node, range.__start.offset,
                       range.__end.node, range.__end.offset);
        if (box !== null && box !== undefined) {
          return {
            x: box.x, y: box.y, width: box.width, height: box.height,
            top: box.y, left: box.x, right: box.x + box.width,
            bottom: box.y + box.height,
            toJSON: function () {
              return {x: this.x, y: this.y, width: this.width, height: this.height,
                      top: this.top, left: this.left, right: this.right, bottom: this.bottom};
            }
          };
        }
      } catch (error) {}
    }
    return rangeZeroRect();
  }
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    value: function () { return rangeClientRect(this); },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(Range.prototype, 'getClientRects', {
    value: function () {
      var rect = rangeClientRect(this);
      var list = [rect];
      list.item = function (index) { return this[index] || null; };
      return list;
    },
    writable: true, enumerable: true, configurable: true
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
      sync(this);
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        at(this, 'start', point.node, point.offset);
        at(this, 'end', point.node, point.offset);
        return;
      }
      if (comparePoints(container, offset, this.__end.node, this.__end.offset) > 0) {
        at(this, 'end', point.node, point.offset);
      }
      at(this, 'start', point.node, point.offset);
    },
    setEnd: function (node, offset) {
      sync(this);
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        at(this, 'start', point.node, point.offset);
        at(this, 'end', point.node, point.offset);
        return;
      }
      if (comparePoints(container, offset, this.__start.node, this.__start.offset) < 0) {
        at(this, 'start', point.node, point.offset);
      }
      at(this, 'end', point.node, point.offset);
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
        at(this, 'end', this.__start.node, this.__start.offset);
      } else {
        at(this, 'start', this.__end.node, this.__end.offset);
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
      at(this, 'start', container, 0);
      at(this, 'end', container, nodeLength(container));
    },
    comparePoint: function (node, offset) {
      sync(this);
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
      if (!(sourceRange instanceof Range)) {
        throw new TypeError('The source is not a Range.');
      }
      sync(this);
      sync(sourceRange);
      how = toUnsignedShort(how);
      if (how !== 0 && how !== 1 && how !== 2 && how !== 3) {
        throw fail(
          'NotSupportedError',
          'The comparison value is not one of the four constants.'
        );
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
      sync(this);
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
      sync(this);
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
      sync(this);
      if (this.collapsed) {
        return;
      }
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      var endNode = this.__end.node;
      var endOffset = this.__end.offset;
      if (startNode === endNode) {
        if (isCharacter(startNode)) {
          replaceData(
            startNode,
            data(startNode).slice(0, startOffset) + data(startNode).slice(endOffset)
          );
        } else {
          var children = startNode.childNodes;
          for (var index = endOffset - 1; index >= startOffset; index--) {
            startNode.removeChild(children[index]);
          }
        }
        // The standard collapses the range at the start, after the change.
        at(this, 'start', startNode, startOffset);
        at(this, 'end', startNode, startOffset);
        return;
      }
      var point = collapsePoint(startNode, startOffset, endNode);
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
      at(this, 'start', point.node, point.offset);
      at(this, 'end', point.node, point.offset);
    },
    extractContents: function () {
      sync(this);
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
          replaceData(
            startNode,
            data(startNode).slice(0, startOffset) + data(startNode).slice(endOffset)
          );
        } else {
          var children = startNode.childNodes;
          for (var index = startOffset; index < endOffset && children.length > startOffset; index++) {
            fragment.appendChild(children[startOffset]);
          }
        }
        // The standard collapses the range at the start, after the change.
        at(this, 'start', startNode, startOffset);
        at(this, 'end', startNode, startOffset);
        return fragment;
      }
      var point = collapsePoint(startNode, startOffset, endNode);
      var parts = partialChildren(this);
      if (parts.first !== null) {
        // A partially contained character-data node is cloned into the
        // fragment with only its tail: it can hold no child of its own.
        if (isCharacter(parts.first)) {
          fragment.appendChild(
            cloneWithData(parts.first, data(parts.first).slice(startOffset))
          );
          replaceData(parts.first, data(parts.first).slice(0, startOffset));
        } else {
          var firstClone = parts.first.cloneNode(false);
          moveAfter(parts.first, startNode, startOffset, firstClone);
          fragment.appendChild(firstClone);
        }
      }
      containedChildren(this, parts.common, parts.first, parts.last).forEach(function (child) {
        fragment.appendChild(child);
      });
      if (parts.last !== null) {
        if (isCharacter(parts.last)) {
          fragment.appendChild(
            cloneWithData(parts.last, data(parts.last).slice(0, endOffset))
          );
          replaceData(parts.last, data(parts.last).slice(endOffset));
        } else {
          var lastClone = parts.last.cloneNode(false);
          moveBefore(parts.last, endNode, endOffset, lastClone);
          fragment.appendChild(lastClone);
        }
      }
      at(this, 'start', point.node, point.offset);
      at(this, 'end', point.node, point.offset);
      return fragment;
    },
    cloneContents: function () {
      sync(this);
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
        if (isCharacter(parts.first)) {
          fragment.appendChild(
            cloneWithData(parts.first, data(parts.first).slice(startOffset))
          );
        } else {
          var firstClone = parts.first.cloneNode(false);
          cloneAfter(parts.first, startNode, startOffset, firstClone);
          fragment.appendChild(firstClone);
        }
      }
      containedChildren(this, parts.common, parts.first, parts.last).forEach(function (child) {
        fragment.appendChild(child.cloneNode(true));
      });
      if (parts.last !== null) {
        if (isCharacter(parts.last)) {
          fragment.appendChild(
            cloneWithData(parts.last, data(parts.last).slice(0, endOffset))
          );
        } else {
          var lastClone = parts.last.cloneNode(false);
          cloneBefore(parts.last, endNode, endOffset, lastClone);
          fragment.appendChild(lastClone);
        }
      }
      return fragment;
    },
    insertNode: function (node) {
      sync(this);
      var inserted = classify(node);
      var startNode = this.__start.node;
      var startOffset = this.__start.offset;
      if (startNode.nodeType === 7 || startNode.nodeType === 8) {
        throw fail('HierarchyRequestError', 'The start node has no data to insert into.');
      }
      if (isText(startNode) && startNode.parentNode === null) {
        throw fail('HierarchyRequestError', 'The start node has no parent.');
      }
      // The start node itself is the one case the pre-insertion check cannot
      // see: the node splits it and then moves into its own parent.
      if (inserted === startNode) {
        throw fail('HierarchyRequestError', 'The node is the start node.');
      }
      var referenceNode = isText(startNode) ? startNode : childAt(startNode, startOffset);
      var parent = referenceNode !== null ? referenceNode.parentNode : startNode;
      var failure = preInsertFailure(inserted, parent, referenceNode);
      if (failure !== null) {
        throw fail(failure, 'The node cannot be inserted there.');
      }
      if (isText(startNode)) {
        referenceNode = splitAt(startNode, startOffset);
        // The split moved this range's boundary points that sat past the cut.
        sync(this);
        parent = referenceNode.parentNode;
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
      // A range that is collapsed here moves its end only: the start stays on
      // the head of a split text node, as the standard says. The test is the
      // one of the standard, after the removal and the insertion.
      if (this.collapsed) {
        at(this, 'end', parent, newOffset);
      }
    },
    surroundContents: function (newParent) {
      sync(this);
      var parent = classify(newParent);
      // The standard tests the range before it tests the new parent: a range
      // with a partially contained element answers InvalidStateError even when
      // the new parent is a document, a doctype or a fragment, which answers
      // InvalidNodeTypeError on its own.
      var parts = partialChildren(this);
      if ((parts.first !== null && !isText(parts.first)) ||
          (parts.last !== null && !isText(parts.last))) {
        throw fail('InvalidStateError', 'A non-text node is partially contained.');
      }
      if (parent.nodeType === 9 || parent.nodeType === 10 || parent.nodeType === 11) {
        throw fail('InvalidNodeTypeError', 'The new parent cannot wrap content.');
      }
      var fragment = this.extractContents();
      while (parent.firstChild !== null) {
        parent.removeChild(parent.firstChild);
      }
      this.insertNode(parent);
      // The standard appends the fragment here, and a node that cannot hold
      // children throws then. The check raises the same error as the append,
      // in the realm of the range, and leaves the tree in the same state.
      var parentType = parent.nodeType;
      if (parentType !== 1 && parentType !== 11) {
        throw fail('HierarchyRequestError', 'The new parent cannot hold the content.');
      }
      parent.appendChild(fragment);
      selectNode(this, parent);
    },
    cloneRange: function () {
      sync(this);
      return makeRangeLike(this, this.__start, this.__end);
    },
    detach: function () {},
    expand: function (unit) {
      sync(this);
      var node = this.__start.node;
      if (!isText(node)) {
        return;
      }
      var text = data(node);
      var offset = this.__start.offset;
      if (unit !== 'word' && unit !== 'sentence' &&
          unit !== 'block' && unit !== 'document') {
        throw new TypeError('Unknown range unit: ' + unit);
      }
      var start = 0;
      var end = text.length;
      if (unit === 'word') {
        var isWord = function (character) {
          return /[\p{L}\p{N}_']/u.test(character);
        };
        start = offset;
        end = offset;
        while (start > 0 && isWord(text.charAt(start - 1))) start--;
        while (end < text.length && isWord(text.charAt(end))) end++;
        // A collapsed point next to a word joins that word when the point
        // touches it; otherwise the range stays collapsed on the text.
        if (start === end && offset < text.length && isWord(text.charAt(offset))) {
          end = offset + 1;
          while (end < text.length && isWord(text.charAt(end))) end++;
        }
      } else if (unit === 'sentence') {
        start = 0;
        while (start < offset && !/[.!?]/.test(text.charAt(start))) start++;
        if (start < offset && /[.!?]/.test(text.charAt(start))) start++;
        while (start < offset && /\s/.test(text.charAt(start))) start++;
        end = start;
        while (end < text.length && !/[.!?]/.test(text.charAt(end))) end++;
        if (end < text.length) end++;
        while (end > start && /\s/.test(text.charAt(end - 1))) end--;
      }
      this.setStart(node, start);
      this.setEnd(node, end);
    },
    toString: function () {
      sync(this);
      var output = '';
      var root = rootOf(this.__start.node);
      var node = root;
      while (node !== null) {
        if (isText(node)) {
          if (typeof globalThis.__zipIsNodeInert === 'function' &&
              globalThis.__zipIsNodeInert(node)) {
            node = nextInTreeOrder(node, root);
            continue;
          }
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

  // The fragment parses in the context of the start node, or of the element
  // around it when that node is not an element, and belongs to its document.
  Object.defineProperty(Range.prototype, 'createContextualFragment', {
    value: function (html) {
      if (arguments.length === 0) {
        throw new TypeError('createContextualFragment needs a markup argument');
      }
      if (!(this instanceof Range)) {
        throw new TypeError('Illegal invocation');
      }
      return globalThis.__zipContextualFragment(
        this.startContainer, String(html));
    },
    writable: true, enumerable: true, configurable: true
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
    // Every member of the dictionary is required: an absent one is a conversion
    // failure, which is a TypeError, and not the zero a missing number becomes.
    if (init.startOffset === undefined || init.endOffset === undefined) {
      throw new TypeError('The boundary points need offsets.');
    }
    var startOffset = toUnsignedLong(init.startOffset);
    var endOffset = toUnsignedLong(init.endOffset);
    // A static range is a pair of numbers, not a live boundary point: the
    // standard takes the offsets as they come, and only a live range checks
    // them against the node it reads. The node type is still checked, because
    // a doctype or an attribute is no container at all.
    if (startContainer.nodeType === 2 || startContainer.nodeType === 10 ||
        endContainer.nodeType === 2 || endContainer.nodeType === 10) {
      throw fail('InvalidNodeTypeError', 'The container cannot hold a boundary point.');
    }
    at(this, 'start', startContainer, startOffset);
    at(this, 'end', endContainer, endOffset);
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
      sync(this);
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });

  // `document.createRange` roots the range at the document it was called on,
  // which is not always the page document: a test makes one per document.
  globalThis.__zipCreateRange = function () {
    var made = new Range();
    var doc = this;
    if (doc === null || doc === undefined || typeof doc !== 'object' || doc.nodeType !== 9) {
      doc = document;
    }
    at(made, 'start', doc, 0);
    at(made, 'end', doc, 0);
    return made;
  };
  globalThis.Range = Range;
  globalThis.StaticRange = StaticRange;
})();
"#;

/// Wires the live range updates into the tree and data methods.
///
/// The wrappers run after the real method, so a boundary point sees the tree
/// as it is once the change happened. They chain over the wrappers that the
/// iterator module installs, because `install_document` runs after it.
const LIVE: &str = r#"
(function () {
  'use strict';

  var updates = globalThis.__zipRangeUpdates;
  var prototypes = globalThis.__zipPrototypes;
  if (!updates || !prototypes) {
    return;
  }
  var nodeProto = prototypes.node;
  var characterProto = Object.getPrototypeOf(prototypes.text);
  var textProto = prototypes.text;

  function indexOf(node) {
    var parent = node.parentNode;
    if (parent === null) {
      return -1;
    }
    var siblings = parent.childNodes;
    for (var index = 0; index < siblings.length; index++) {
      if (siblings[index] === node) {
        return index;
      }
    }
    return -1;
  }

  // `indexOf` walks the live child list, so a node that is first or last costs
  // one read instead. Appending 10 000 children one by one otherwise walks
  // every earlier sibling for each of them.
  function fastIndexOf(parent, node) {
    if (parent.firstChild === node) {
      return 0;
    }
    if (parent.lastChild === node) {
      return parent.childNodes.length - 1;
    }
    return indexOf(node);
  }

  function movingNodes(node) {
    if (!node || typeof node !== 'object') {
      return [];
    }
    if (node.nodeType === 11) {
      var children = [];
      var child = node.firstChild;
      while (child !== null) {
        children.push(child);
        child = child.nextSibling;
      }
      return children;
    }
    return [node];
  }

  function wrapTree(name, before, after) {
    var original = nodeProto[name];
    if (typeof original !== 'function' || original.__zipRangeWrap) {
      return;
    }
    var wrapped = function () {
      // A page that never read a range has no range to update, so the wrappers
      // stay out of the way and a large move costs no bookkeeping.
      if (typeof updates.active === 'function' && !updates.active()) {
        return original.apply(this, arguments);
      }
      var state = before ? before(this, arguments) : null;
      var result = original.apply(this, arguments);
      if (after) {
        after(this, arguments, state);
      }
      return result;
    };
    wrapped.__zipRangeWrap = true;
    // A case reads `length` to count the arguments of a method, as
    // `parent.insertBefore.length > 1` does, so the wrapper repeats the count
    // of the method it wraps.
    Object.defineProperty(wrapped, 'length', {
      value: original.length, configurable: true
    });
    Object.defineProperty(nodeProto, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  // A move is a removal and then an insertion, and the spec updates live
  // ranges for both steps: a point inside the moved node collapses to its old
  // parent before the insertion shifts the offsets of the new one.
  // The position of each moved node in its old parent, read once per parent.
  //
  // The first loop counts how many moved nodes each old parent has. A single
  // move then uses `fastIndexOf`, which is constant time at either end, and
  // only a parent that loses several children pays for one walk of its child
  // list. A fragment of n children used to ask for each position on its own,
  // which cost n squared steps of `nextSibling`.
  function movingState(node) {
    var moved = movingNodes(node);
    var removed = [];
    var counts = new Map();
    for (var index = 0; index < moved.length; index++) {
      var parent = moved[index].parentNode;
      if (parent !== null) {
        counts.set(parent, (counts.get(parent) || 0) + 1);
      }
    }
    var positions = new Map();
    for (var index = 0; index < moved.length; index++) {
      var parent = moved[index].parentNode;
      if (parent === null) {
        continue;
      }
      var at;
      if (counts.get(parent) === 1) {
        at = fastIndexOf(parent, moved[index]);
      } else {
        var inParent = positions.get(parent);
        if (inParent === undefined) {
          inParent = new Map();
          var position = 0;
          for (var child = parent.firstChild; child !== null; child = child.nextSibling) {
            inParent.set(child, position);
            position += 1;
          }
          positions.set(parent, inParent);
        }
        at = inParent.get(moved[index]);
        if (at === undefined) {
          at = fastIndexOf(parent, moved[index]);
        }
      }
      removed.push({ parent: parent, index: at, node: moved[index] });
    }
    return { moved: moved, removed: removed };
  }

  function afterInsert(self, args, state) {
    if (!state) {
      return;
    }
    for (var step = 0; step < state.removed.length; step++) {
      var record = state.removed[step];
      updates.removed(record.parent, record.index, record.node);
    }
    if (state.moved.length === 0) {
      return;
    }
    var index = fastIndexOf(self, state.moved[0]);
    if (index >= 0) {
      updates.inserted(self, index, state.moved.length);
    }
  }

  wrapTree('appendChild', function (self, args) {
    return movingState(args[0]);
  }, afterInsert);
  wrapTree('insertBefore', function (self, args) {
    return movingState(args[0]);
  }, afterInsert);
  wrapTree('removeChild', function (self, args) {
    return { index: fastIndexOf(self, args[0]), node: args[0] };
  }, function (self, args, state) {
    if (state.index >= 0) {
      updates.removed(self, state.index, state.node);
    }
  });
  wrapTree('remove', function (self) {
    var parent = self.parentNode;
    return parent === null
      ? null
      : { parent: parent, index: fastIndexOf(parent, self), node: self };
  }, function (self, args, state) {
    if (state) {
      updates.removed(state.parent, state.index, state.node);
    }
  });
  wrapTree('replaceChild', function (self, args) {
    var index = fastIndexOf(self, args[1]);
    // A replacement removes the old child and then inserts the new one, even
    // when both are the same node: the removal collapses the points inside it
    // to the parent, and the insertion does not put them back.
    var state = movingState(args[0]);
    state.index = index;
    state.replaced = args[1];
    // A replacement with the same node on both sides removes that node once.
    // Recording its move a second time would shift the points twice.
    if (args[0] === args[1]) {
      state.removed = [];
    }
    return state;
  }, function (self, args, state) {
    if (state.index < 0) {
      return;
    }
    // The replaced child leaves first, then the inserted node leaves its old
    // parent, then it arrives.
    updates.removed(self, state.index, state.replaced);
    for (var step = 0; step < state.removed.length; step++) {
      var record = state.removed[step];
      updates.removed(record.parent, record.index, record.node);
    }
    if (state.moved.length > 0) {
      updates.inserted(self, state.index, state.moved.length);
    }
  });

  function toCount(value) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function wrapData(name, describe) {
    var original = characterProto[name];
    if (typeof original !== 'function' || original.__zipRangeWrap) {
      return;
    }
    var wrapped = function () {
      var state = describe(this, arguments);
      var result = original.apply(this, arguments);
      updates.replacedData(this, state.offset, state.count, state.added);
      return result;
    };
    wrapped.__zipRangeWrap = true;
    Object.defineProperty(characterProto, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  wrapData('insertData', function (self, args) {
    return { offset: toCount(args[0]), count: 0, added: String(args[1]).length };
  });
  wrapData('deleteData', function (self, args) {
    return { offset: toCount(args[0]), count: toCount(args[1]), added: 0 };
  });
  wrapData('replaceData', function (self, args) {
    return {
      offset: toCount(args[0]),
      count: toCount(args[1]),
      added: String(args[2]).length
    };
  });
  wrapData('appendData', function (self) {
    return { offset: self.length, count: 0, added: String(arguments[1]).length };
  });

  // `data`, `nodeValue` and `textContent` replace the whole data of a character
  // data node, so the journal needs the old length and the new one. Each one is
  // an own accessor of `CharacterData.prototype`, so each one is wrapped: a
  // write through `nodeValue` or `textContent` used to move no range.
  function wrapDataAccessor(name) {
    var descriptor = Object.getOwnPropertyDescriptor(characterProto, name);
    if (!descriptor || typeof descriptor.set !== 'function' || descriptor.set.__zipRangeWrap) {
      return;
    }
    var setter = function (value) {
      var before = this.length;
      descriptor.set.call(this, value);
      updates.replacedData(this, 0, before, value === null ? 0 : String(value).length);
    };
    setter.__zipRangeWrap = true;
    Object.defineProperty(characterProto, name, {
      get: descriptor.get,
      set: setter,
      enumerable: descriptor.enumerable,
      configurable: true
    });
  }
  wrapDataAccessor('data');
  wrapDataAccessor('nodeValue');
  wrapDataAccessor('textContent');

  if (typeof textProto.splitText !== 'function') {
    // A CDATA section is character data too, and it inherits `splitText` from
    // `Text`, so it splits the same way. The tail is a text node, which the
    // document of the node can always make: a section made by another document
    // can sit in an HTML tree, where `createCDATASection` throws.
    Object.defineProperty(textProto, 'splitText', {
      value: function (offset) {
        if (this.nodeType !== 3 && this.nodeType !== 4) {
          throw new TypeError('The node is not a text node.');
        }
        var index = toCount(offset);
        if (index > this.length) {
          throw new DOMException('The offset is larger than the data.', 'IndexSizeError');
        }
        var text = this.data;
        var parent = this.parentNode;
        var position = indexOf(this);
        var tail = this.ownerDocument.createTextNode(text.slice(index));
        globalThis.__zipSetData(this, text.slice(0, index));
        if (parent !== null) {
          this.parentNode.insertBefore(tail, this.nextSibling);
          updates.splitted(this, index, tail, parent, position);
        } else {
          updates.splitted(this, index, null, null, 0);
        }
        return tail;
      }, writable: true, configurable: true
    });
  }

  if (typeof nodeProto.normalize !== 'function') {
    var normalizeNode = function (context) {
      var node = context.firstChild;
      while (node !== null) {
        if (node.nodeType === 3) {
          if (node.length === 0) {
            var nextEmpty = node.nextSibling;
            context.removeChild(node);
            node = nextEmpty;
            continue;
          }
          var next = node.nextSibling;
          if (next !== null && next.nodeType === 3) {
            // An empty text node is removed, not merged: a point inside it
            // collapses to the parent, as the suite measures.
            if (next.length === 0) {
              context.removeChild(next);
              continue;
            }
            var length = node.length;
            var index = indexOf(next);
            globalThis.__zipSetData(node, node.data + next.data);
            updates.merged(node, next, length, context, index);
            context.removeChild(next);
            continue;
          }
          node = next;
          continue;
        }
        if (node.nodeType === 1 || node.nodeType === 11) {
          normalizeNode(node);
        }
        node = node.nextSibling;
      }
    };
    Object.defineProperty(nodeProto, 'normalize', {
      value: function () { normalizeNode(this); },
      writable: true, configurable: true
    });
  }
})();
"#;

/// The `OpaqueRange` of a text control, behind `element.createValueRange`.
///
/// The range lives in the value of the control, not in the tree, so its two
/// containers are undefined and its two offsets name code units of that value.
/// A `value` assignment replaces the whole text, which collapses every range of
/// the element to the start of the value, while `setRangeText` moves the offsets
/// by the rules a data change gives a `Range`: an offset after the replaced
/// segment shifts by the net delta, and an offset inside it moves to its start.
///
/// An element that leaves the document, changes its owner document or stops
/// being a text control drops its ranges on the next read, so a range never
/// outlives the control it measures.
const OPAQUE: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipOpaqueRanges === true) {
    return;
  }
  globalThis.__zipOpaqueRanges = true;

  var elementProto = globalThis.Element.prototype;
  var rangeProto = globalThis.Range.prototype;
  var staticProto = globalThis.StaticRange === undefined
    ? null
    : globalThis.StaticRange.prototype;

  // The two range kinds share one interface, as the DOM standard says.
  function AbstractRange() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(AbstractRange.prototype, Symbol.toStringTag, {
    value: 'AbstractRange', configurable: true
  });
  ['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (name) {
    Object.defineProperty(AbstractRange.prototype, name, {
      get: function () { return undefined; }, configurable: true
    });
  });
  Object.defineProperty(AbstractRange.prototype, 'collapsed', {
    get: function () { return this.startOffset === this.endOffset; },
    configurable: true
  });
  globalThis.AbstractRange = AbstractRange;
  if (Object.getPrototypeOf(rangeProto) !== AbstractRange.prototype) {
    Object.setPrototypeOf(rangeProto, AbstractRange.prototype);
  }
  if (staticProto !== null && Object.getPrototypeOf(staticProto) !== AbstractRange.prototype) {
    Object.setPrototypeOf(staticProto, AbstractRange.prototype);
  }

  // The input types that carry a selection, from the HTML standard.
  var TYPES = ['text', 'search', 'url', 'tel', 'password'];
  var ELEMENT_RANGES = new WeakMap();

  function controlType(element) {
    var local = element.localName;
    if (local === 'textarea') {
      return 'textarea';
    }
    if (local !== 'input') {
      return null;
    }
    var type = element.type;
    type = type === undefined || type === null ? 'text' : String(type).toLowerCase();
    return TYPES.indexOf(type) >= 0 ? type : null;
  }

  function lengthOf(element) {
    var value = element.value;
    return value === undefined || value === null ? 0 : String(value).length;
  }

  function toIndex(value) {
    var index = Math.floor(Number(value));
    if (index !== index || index < 0) {
      return 0;
    }
    return index;
  }

  function rangesOf(element) {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      list = [];
      ELEMENT_RANGES.set(element, list);
    }
    return list;
  }

  // Drops a range from its control and puts it back at the empty value.
  function forget(range) {
    range.__element = null;
    range.__start = 0;
    range.__end = 0;
  }

  // Reads the state of the control the range measures, and disconnects the
  // range when that control is gone, adopted or no longer a text control.
  function refresh(range) {
    var element = range.__element;
    if (element === null || element === undefined) {
      return;
    }
    if (element.ownerDocument !== range.__document ||
        (range.__connected && element.isConnected !== true)) {
      forget(range);
      return;
    }
    if (controlType(element) !== range.__type) {
      forget(range);
      return;
    }
    var length = lengthOf(element);
    if (range.__start > length) {
      range.__start = length;
    }
    if (range.__end > length) {
      range.__end = length;
    }
  }

  function OpaqueRange() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(OpaqueRange.prototype, AbstractRange.prototype);
  Object.defineProperty(OpaqueRange.prototype, Symbol.toStringTag, {
    value: 'OpaqueRange', configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'startContainer', {
    get: function () { return undefined; }, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'endContainer', {
    get: function () { return undefined; }, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'startOffset', {
    get: function () { refresh(this); return this.__start; }, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'endOffset', {
    get: function () { refresh(this); return this.__end; }, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'collapsed', {
    get: function () { refresh(this); return this.__start === this.__end; },
    configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'disconnect', {
    value: function () { forget(this); },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'getClientRects', {
    value: function () { return []; },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(OpaqueRange.prototype, 'getBoundingClientRect', {
    value: function () {
      return {
        x: 0, y: 0, width: 0, height: 0,
        top: 0, right: 0, bottom: 0, left: 0
      };
    },
    writable: true, enumerable: true, configurable: true
  });
  globalThis.OpaqueRange = OpaqueRange;

  Object.defineProperty(elementProto, 'createValueRange', {
    value: function createValueRange(start, end) {
      if (this === null || typeof this !== 'object') {
        throw new TypeError('Illegal invocation');
      }
      var type = controlType(this);
      if (type === null) {
        throw new DOMException(
          'The element has no value range.', 'NotSupportedError');
      }
      var length = lengthOf(this);
      var first = toIndex(start === undefined ? 0 : start);
      var last = toIndex(end === undefined ? first : end);
      if (first > length || last > length) {
        throw new DOMException(
          'The offset is past the end of the value.', 'IndexSizeError');
      }
      if (last < first) {
        last = first;
      }
      var range = Object.create(OpaqueRange.prototype);
      range.__element = this;
      range.__start = first;
      range.__end = last;
      range.__document = this.ownerDocument;
      range.__type = type;
      range.__connected = this.isConnected === true;
      rangesOf(this).push(range);
      return range;
    },
    writable: true, enumerable: true, configurable: true
  });

  var valueDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'value');
  var readValue = valueDescriptor !== undefined && typeof valueDescriptor.get === 'function'
    ? function (element) { return valueDescriptor.get.call(element); }
    : function () { return undefined; };

  // A `value` assignment replaces the whole text of the control.
  function collapsedByValue(element) {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      return;
    }
    for (var index = 0; index < list.length; index += 1) {
      forget(list[index]);
    }
  }

  // An offset that sits after the replaced segment shifts by the net delta, and
  // one that sits inside it moves to the start of the segment, as a data change
  // moves the boundary point of a `Range`.
  function shifted(offset, start, oldEnd, delta) {
    if (offset > oldEnd) {
      return offset + delta;
    }
    if (offset > start) {
      return start;
    }
    return offset;
  }

  function moved(element, before, after) {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      return;
    }
    var shorter = before.length < after.length ? before.length : after.length;
    var start = 0;
    while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) {
      start += 1;
    }
    var tail = 0;
    while (tail < shorter - start &&
           before.charCodeAt(before.length - 1 - tail) ===
             after.charCodeAt(after.length - 1 - tail)) {
      tail += 1;
    }
    var oldEnd = before.length - tail;
    var delta = (after.length - tail) - oldEnd;
    for (var index = 0; index < list.length; index += 1) {
      var range = list[index];
      if (range.__element === null) {
        continue;
      }
      range.__start = shifted(range.__start, start, oldEnd, delta);
      range.__end = shifted(range.__end, start, oldEnd, delta);
    }
  }

  if (valueDescriptor !== undefined && typeof valueDescriptor.set === 'function') {
    Object.defineProperty(elementProto, 'value', {
      get: valueDescriptor.get,
      set: function (value) {
        var before = readValue(this);
        valueDescriptor.set.call(this, value);
        var after = readValue(this);
        if (before !== after) {
          collapsedByValue(this);
        }
      },
      enumerable: valueDescriptor.enumerable,
      configurable: true
    });
  }

  var textDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'setRangeText');
  if (textDescriptor !== undefined && typeof textDescriptor.value === 'function') {
    var setRangeText = textDescriptor.value;
    Object.defineProperty(elementProto, 'setRangeText', {
      value: function () {
        var before = readValue(this);
        var result = setRangeText.apply(this, arguments);
        var after = readValue(this);
        if (typeof before === 'string' && typeof after === 'string' && before !== after) {
          moved(this, before, after);
        }
        return result;
      },
      writable: textDescriptor.writable,
      enumerable: textDescriptor.enumerable,
      configurable: true
    });
  }

  // Highlights and the CSS.highlights registry.
  var HIGHLIGHT_RANGES = new WeakMap();
  function Highlight() {
    if (!(this instanceof Highlight)) {
      throw new TypeError("Failed to construct 'Highlight': constructor requires 'new'.");
    }
    var ranges = new Set();
    for (var index = 0; index < arguments.length; index++) {
      var range = arguments[index];
      if (!(range instanceof AbstractRange)) {
        throw new TypeError('The value is not an AbstractRange');
      }
      ranges.add(range);
    }
    HIGHLIGHT_RANGES.set(this, ranges);
  }
  function highlightSet(highlight) {
    var set = HIGHLIGHT_RANGES.get(highlight);
    if (set === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return set;
  }
  Object.defineProperty(Highlight.prototype, Symbol.toStringTag, {
    value: 'Highlight', configurable: true
  });
  Object.defineProperty(Highlight.prototype, 'size', {
    get: function () { return highlightSet(this).size; },
    configurable: true
  });
  Highlight.prototype.add = function (range) {
    if (!(range instanceof AbstractRange)) {
      throw new TypeError('The value is not an AbstractRange');
    }
    highlightSet(this).add(range);
    return this;
  };
  Highlight.prototype.delete = function (range) {
    return highlightSet(this).delete(range);
  };
  Highlight.prototype.has = function (range) {
    return highlightSet(this).has(range);
  };
  Highlight.prototype.clear = function () {
    highlightSet(this).clear();
  };
  Highlight.prototype.forEach = function (callback, thisArg) {
    highlightSet(this).forEach(callback, thisArg);
  };
  Highlight.prototype.values = function () {
    return highlightSet(this).values();
  };
  Highlight.prototype.keys = function () {
    return highlightSet(this).keys();
  };
  Highlight.prototype.entries = function () {
    return highlightSet(this).entries();
  };
  Highlight.prototype[Symbol.iterator] = Highlight.prototype.values;
  globalThis.Highlight = Highlight;

  function HighlightRegistry() {
    throw new TypeError('Illegal constructor');
  }
  var HIGHLIGHTS = new Map();
  Object.defineProperty(HighlightRegistry.prototype, Symbol.toStringTag, {
    value: 'HighlightRegistry', configurable: true
  });
  Object.defineProperty(HighlightRegistry.prototype, 'size', {
    get: function () { return HIGHLIGHTS.size; },
    configurable: true
  });
  HighlightRegistry.prototype.set = function (name, highlight) {
    if (!(highlight instanceof Highlight)) {
      throw new TypeError('The value is not a Highlight');
    }
    HIGHLIGHTS.set(String(name), highlight);
    return this;
  };
  HighlightRegistry.prototype.clear = function () { HIGHLIGHTS.clear(); };
  HighlightRegistry.prototype.delete = function (name) {
    return HIGHLIGHTS.delete(String(name));
  };
  HighlightRegistry.prototype.get = function (name) {
    return HIGHLIGHTS.get(String(name));
  };
  HighlightRegistry.prototype.has = function (name) {
    return HIGHLIGHTS.has(String(name));
  };
  HighlightRegistry.prototype.forEach = function (callback, thisArg) {
    HIGHLIGHTS.forEach(function (highlight, name) {
      callback.call(thisArg, highlight, name, this);
    }, this);
  };
  HighlightRegistry.prototype.keys = function () { return HIGHLIGHTS.keys(); };
  HighlightRegistry.prototype.values = function () { return HIGHLIGHTS.values(); };
  HighlightRegistry.prototype.entries = function () { return HIGHLIGHTS.entries(); };
  HighlightRegistry.prototype[Symbol.iterator] = HighlightRegistry.prototype.entries;
  HighlightRegistry.prototype.highlightsFromPoint = function () { return []; };
  globalThis.HighlightRegistry = HighlightRegistry;
  if (globalThis.CSS === undefined || globalThis.CSS === null) {
    globalThis.CSS = {};
  }
  if (globalThis.CSS.highlights === undefined) {
    Object.defineProperty(globalThis.CSS, 'highlights', {
      value: Object.create(HighlightRegistry.prototype),
      writable: true, enumerable: true, configurable: true
    });
  }
})();
"#;

/// Runs `Range.createContextualFragment`: the parsed nodes go into a new
/// fragment of the reference node's document.
fn contextual_fragment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0);
    if value.is_null_or_undefined() {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    }
    let Some(object) = value.to_object(scope) else {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(reference) = super::bindings::node_from_object(scope, object) else {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let xml = owner_is_xml(scope, object, reference);
    match super::with_session_mut(|session| {
        super::dom::contextual_fragment(&mut session.document, reference, &html, xml)
    }) {
        Some(Ok(fragment)) => {
            return_value.set(super::bindings::node_object(scope, fragment).into());
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Returns whether the document that made the wrapper of `object` is an XML
/// document.
///
/// A detached node has no root to ask, so the wrapper records the document it
/// came from as `__zipOwner`; without it the tree answers, and a tree nobody
/// knows keeps the HTML rule.
fn owner_is_xml(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    reference: zip_dom::NodeId,
) -> bool {
    let owner = v8::String::new(scope, "__zipOwner")
        .and_then(|key| object.get(scope, key.into()))
        .filter(|value| value.is_object())
        .and_then(|value| value.to_object(scope))
        .and_then(|owner| super::bindings::node_from_object(scope, owner))
        .unwrap_or(reference);
    super::with_session(|session| {
        session
            .document
            .document_of(owner)
            .is_some_and(|root| !session.document.is_html_document(root))
    })
    .unwrap_or(false)
}

/// Installs the `Range` classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the range classes".to_owned(),
    };
    let global = scope.get_current_context().global(scope);
    if let Some(name) = v8::String::new(scope, "__zipContextualFragment") {
        let function = v8::Function::new(scope, contextual_fragment).ok_or_else(error)?;
        global.set(scope, name.into(), function.into());
    }
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds `document.createRange` to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    if let Some(source) = v8::String::new(scope, LIVE) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    // The value range reads `Element.prototype.value` and `setRangeText`, which
    // the interface module installed before this call.
    if let Some(source) = v8::String::new(scope, OPAQUE) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    super::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
}
