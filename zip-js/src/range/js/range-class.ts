  interface RangeClientRectList extends Array<unknown> { item?: (index: number) => unknown; }
  interface StaticRangeInit { startContainer?: unknown; endContainer?: unknown; startOffset?: unknown; endOffset?: unknown; }
  interface RangeSelf extends RangeStateLike {
    setStart(node: Node, offset: number): void;
    setEnd(node: Node, offset: number): void;
    extractContents(): Node;
    insertNode(node: Node): void;
    collapsed: boolean;
    startContainer: Node;
    getBoundingClientRect(): { x: number; y: number; width: number; height: number; top: number; right: number; bottom: number; left: number };
  }

  function selectNode(range: RangeStateLike, node: Node) {
    var parent = node.parentNode;
    if (parent === null) {
      throw fail('InvalidNodeTypeError', 'The node has no parent.');
    }
    var index = indexOf(node);
    at(range, 'start', parent, index);
    at(range, 'end', parent, index + 1);
  }

  function Range(this: RangeSelf) {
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
    get: function (this: RangeSelf) { sync(this); return this.__start.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'startOffset', {
    get: function (this: RangeSelf) { sync(this); return this.__start.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endContainer', {
    get: function (this: RangeSelf) { sync(this); return this.__end.node; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'endOffset', {
    get: function (this: RangeSelf) { sync(this); return this.__end.offset; }, configurable: true
  });
  Object.defineProperty(Range.prototype, 'collapsed', {
    get: function (this: RangeSelf) {
      sync(this);
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });
  Object.defineProperty(Range.prototype, 'commonAncestorContainer', {
    get: function (this: RangeSelf) { sync(this); return commonAncestor(this); }, configurable: true
  });
  function rangeZeroRect() {
    return {
      x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0,
      toJSON: function () {
        return {x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0};
      }
    };
  }
  function rangeClientRect(range: RangeStateLike) {
    sync(range);
    var hook = globalThis.__zipSvgRangeClientRect as unknown as ((...args: unknown[]) => { x: number; y: number; width: number; height: number } | null | undefined) | undefined;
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
    value: function (this: RangeSelf) { return rangeClientRect(this); },
    writable: true, enumerable: true, configurable: true
  });
  Object.defineProperty(Range.prototype, 'getClientRects', {
    value: function (this: RangeSelf) {
      var rect = rangeClientRect(this);
      var list: RangeClientRectList = [rect];
      list.item = function (this: RangeClientRectList, index: number) { return this[index] || null; };
      return list;
    },
    writable: true, enumerable: true, configurable: true
  });

  var CONSTANTS: [string, number][] = [
    ['START_TO_START', 0], ['START_TO_END', 1],
    ['END_TO_END', 2], ['END_TO_START', 3]
  ];
  CONSTANTS.forEach(function (constant: [string, number]) {
    [Range, Range.prototype].forEach(function (target: unknown) {
      Object.defineProperty(target, constant[0]!, {
        value: constant[1]!, writable: false, enumerable: true, configurable: false
      });
    });
  });

  var METHODS = {
    setStart: function (this: RangeSelf, node: unknown, offset: number) {
      sync(this);
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        at(this, 'start', point.node!, point.offset);
        at(this, 'end', point.node!, point.offset);
        return;
      }
      if (comparePoints(container, offset, this.__end.node, this.__end.offset) > 0) {
        at(this, 'end', point.node!, point.offset);
      }
      at(this, 'start', point.node!, point.offset);
    },
    setEnd: function (this: RangeSelf, node: unknown, offset: number) {
      sync(this);
      var container = classify(node);
      offset = toUnsignedLong(offset);
      checkBoundaryPoint(container, offset);
      var point = { node: container, offset: offset };
      if (rootOf(this.__start.node) !== rootOf(container)) {
        at(this, 'start', point.node!, point.offset);
        at(this, 'end', point.node!, point.offset);
        return;
      }
      if (comparePoints(container, offset, this.__start.node, this.__start.offset) < 0) {
        at(this, 'start', point.node!, point.offset);
      }
      at(this, 'end', point.node!, point.offset);
    },
    setStartBefore: function (this: RangeSelf, node: unknown) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setStart(parent, indexOf(container));
    },
    setStartAfter: function (this: RangeSelf, node: unknown) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setStart(parent, indexOf(container) + 1);
    },
    setEndBefore: function (this: RangeSelf, node: unknown) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setEnd(parent, indexOf(container));
    },
    setEndAfter: function (this: RangeSelf, node: unknown) {
      var container = classify(node);
      var parent = container.parentNode;
      if (parent === null) {
        throw fail('InvalidNodeTypeError', 'The node has no parent.');
      }
      this.setEnd(parent, indexOf(container) + 1);
    },
    collapse: function (this: RangeSelf, toStart: unknown) {
      if (toStart === true) {
        at(this, 'end', this.__start.node, this.__start.offset);
      } else {
        at(this, 'start', this.__end.node, this.__end.offset);
      }
    },
    selectNode: function (this: RangeSelf, node: unknown) {
      selectNode(this, classify(node));
    },
    selectNodeContents: function (this: RangeSelf, node: unknown) {
      var container = classify(node);
      if (container.nodeType === 10) {
        throw fail('InvalidNodeTypeError', 'The node is a doctype.');
      }
      at(this, 'start', container, 0);
      at(this, 'end', container, nodeLength(container));
    },
    comparePoint: function (this: RangeSelf, node: unknown, offset: number) {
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
    compareBoundaryPoints: function (this: RangeStateLike, how: unknown, sourceRange: RangeStateLike) {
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
      var thisPoint: RangeBoundaryPoint;
      var otherPoint: RangeBoundaryPoint;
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
    isPointInRange: function (this: RangeSelf, node: unknown, offset: number) {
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
    intersectsNode: function (this: RangeSelf, node: unknown) {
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
    deleteContents: function (this: RangeSelf) {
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
            startNode.removeChild(children[index]!);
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
      containedChildren(this, parts.common!, parts.first, parts.last).forEach(function (this: RangeSelf, child: Node) {
        parts.common!.removeChild(child);
      });
      at(this, 'start', point.node!, point.offset);
      at(this, 'end', point.node!, point.offset);
    },
    extractContents: function (this: RangeSelf) {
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
            fragment.appendChild(children[startOffset]!);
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
      containedChildren(this, parts.common!, parts.first, parts.last).forEach(function (this: RangeSelf, child: Node) {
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
      at(this, 'start', point.node!, point.offset);
      at(this, 'end', point.node!, point.offset);
      return fragment;
    },
    cloneContents: function (this: RangeSelf) {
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
            fragment.appendChild(children[index]!.cloneNode(true));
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
      containedChildren(this, parts.common!, parts.first, parts.last).forEach(function (this: RangeSelf, child: Node) {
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
    insertNode: function (this: RangeSelf, node: unknown) {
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
      var parent: Node = (referenceNode !== null ? referenceNode.parentNode : startNode)!;
      var failure = preInsertFailure(inserted, parent, referenceNode);
      if (failure !== null) {
        throw fail(failure, 'The node cannot be inserted there.');
      }
      if (isText(startNode)) {
        referenceNode = splitAt(startNode, startOffset);
        // The split moved this range's boundary points that sat past the cut.
        sync(this);
        parent = referenceNode.parentNode!;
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
    surroundContents: function (this: RangeSelf, newParent: unknown) {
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
    cloneRange: function (this: RangeSelf) {
      sync(this);
      return makeRangeLike(this, this.__start, this.__end);
    },
    detach: function (this: RangeSelf) {},
    expand: function (this: RangeSelf, unit: unknown) {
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
        var isWord = function (character: string) {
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
    toString: function (this: RangeSelf) {
      sync(this);
      var output = '';
      var root = rootOf(this.__start.node);
      var node: Node | null = root;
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
  Object.keys(METHODS).forEach(function (name: string) {
    Object.defineProperty(Range.prototype, name, {
      value: (METHODS as Record<string, unknown>)[name], writable: true, configurable: true
    });
  });

  // The fragment parses in the context of the start node, or of the element
  // around it when that node is not an element, and belongs to its document.
  Object.defineProperty(Range.prototype, 'createContextualFragment', {
    value: function (this: RangeSelf, html: unknown) {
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

  function StaticRange(this: RangeSelf, init: StaticRangeInit) {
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
  ['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (this: RangeSelf, name) {
    Object.defineProperty(StaticRange.prototype, name, {
      get: function (this: RangeSelf) {
        return name === 'startContainer' || name === 'startOffset'
          ? this.__start[name === 'startContainer' ? 'node' : 'offset']
          : this.__end[name === 'endContainer' ? 'node' : 'offset'];
      },
      configurable: true
    });
  });
  Object.defineProperty(StaticRange.prototype, 'collapsed', {
    get: function (this: RangeSelf) {
      sync(this);
      return this.__start.node === this.__end.node &&
             this.__start.offset === this.__end.offset;
    },
    configurable: true
  });

  // `document.createRange` roots the range at the document it was called on,
  // which is not always the page document: a test makes one per document.
  globalThis.__zipCreateRange = function (this: unknown) {
    var made = new (Range as unknown as new () => RangeStateLike)();
    var doc: unknown = this;
    if (doc === null || doc === undefined || typeof doc !== 'object' || (doc as { nodeType?: number }).nodeType !== 9) {
      doc = document;
    }
    at(made, 'start', doc as unknown as Node, 0);
    at(made, 'end', doc as unknown as Node, 0);
    return made;
  };
  (globalThis as unknown as { Range: unknown }).Range = Range;
  (globalThis as unknown as { StaticRange: unknown }).StaticRange = StaticRange;
})();
