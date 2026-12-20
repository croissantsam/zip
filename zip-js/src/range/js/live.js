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
            }
            else {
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
                }
                else {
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
