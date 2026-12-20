(function () {
    'use strict';
    var prototypes = globalThis.__zipPrototypes;
    if (!prototypes || !prototypes.node) {
        return;
    }
    var proto = prototypes.node;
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
        return node.parentNode ? [node] : [];
    }
    function wrap(name, collect) {
        var original = proto[name];
        if (typeof original !== 'function' || original.__zipTraversalWrap) {
            return;
        }
        var wrapped = function () {
            // With no live NodeIterator there is nothing to adjust, so the wrapper
            // stays out of the way instead of walking every moved node.
            if (globalThis.__zipIterators.length === 0) {
                return original.apply(this, arguments);
            }
            var removed = collect(this, arguments);
            for (var index = 0; index < removed.length; index++) {
                globalThis.__zipNotifyRemoval(removed[index]);
            }
            return original.apply(this, arguments);
        };
        wrapped.__zipTraversalWrap = true;
        // A case reads `length` to count the arguments of a method, so the wrapper
        // repeats the count of the method it wraps.
        Object.defineProperty(wrapped, 'length', {
            value: original.length, configurable: true
        });
        Object.defineProperty(proto, name, {
            value: wrapped, writable: true, configurable: true
        });
    }
    wrap('removeChild', function (self, args) { return [args[0]]; });
    wrap('remove', function (self) { return [self]; });
    wrap('appendChild', function (self, args) { return movingNodes(args[0]); });
    wrap('insertBefore', function (self, args) { return movingNodes(args[0]); });
    wrap('replaceChild', function (self, args) {
        return movingNodes(args[0]).concat([args[1]]);
    });
})();
