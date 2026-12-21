// Clip-path resolution and bounding-box clipping for SVG geometry.
(function () {
    'use strict';
    var API = globalThis.__zipSvgGeometryAPI;
    var SVG_NS = API.SVG_NS;
    var XLINK_NS = API.XLINK_NS;
    var boxOf = API.boxOf;
    var parseNumberText = API.parseNumberText;
    var attrLength = API.attrLength;
    var presentation = API.presentation;
    var isDisplayNone = API.isDisplayNone;
    var unionTwo = API.unionTwo;
    var intersectBox = API.intersectBox;
    var translateBox = API.translateBox;
    var transformBox = API.transformBox;
    var elementTransform = API.elementTransform;
    var shapeFillBox = API.shapeFillBox;
    function parseUrlId(value) {
        if (value === null || value === undefined)
            return null;
        var match = /url\(\s*([^)]*?)\s*\)/i.exec(String(value));
        if (match === null)
            return null;
        var inner = match[1].replace(/^\s+|\s+$/g, '');
        if (inner.length >= 2 &&
            ((inner.charAt(0) === "'" && inner.charAt(inner.length - 1) === "'") ||
                (inner.charAt(0) === '"' && inner.charAt(inner.length - 1) === '"'))) {
            inner = inner.slice(1, -1).replace(/^\s+|\s+$/g, '');
        }
        var hash = inner.lastIndexOf('#');
        if (hash >= 0)
            inner = inner.slice(hash + 1);
        return inner === '' ? null : inner;
    }
    function findByPrefix(value) {
        if (value === null || value === undefined)
            return null;
        var text = String(value).trim();
        if (text === '')
            return null;
        var hash = text.indexOf('#');
        if (hash >= 0)
            return text.slice(hash + 1);
        return text.charAt(0) === '#' ? text.slice(1) : null;
    }
    function hrefOf(element) {
        var href = element.getAttribute('href');
        if (href !== null && href !== undefined)
            return href;
        try {
            href = element.getAttributeNS(XLINK_NS, 'href');
        }
        catch (error) {
            href = null;
        }
        if (href !== null && href !== undefined)
            return href;
        return element.getAttribute('xlink:href');
    }
    function findById(element, id) {
        var doc = element.ownerDocument ||
            globalThis.document;
        if (doc !== null && doc !== undefined && typeof doc.getElementById === 'function') {
            var found = doc.getElementById(id);
            if (found !== null && found !== undefined)
                return found;
        }
        var root = doc && doc.documentElement ? doc.documentElement : element;
        return searchTree(root, id);
    }
    function searchTree(node, id) {
        if (node === null || node === undefined || node.nodeType !== 1)
            return null;
        if (node.getAttribute('id') === id)
            return node;
        var children = node.children;
        if (children === null || children === undefined)
            return null;
        for (var index = 0; index < children.length; index++) {
            var found = searchTree(children[index], id);
            if (found !== null)
                return found;
        }
        return null;
    }
    function clipRectBox(referenceBox, value) {
        if (referenceBox === null || referenceBox === undefined)
            return null;
        var match = /^\s*rect\s*\(([^)]*)\)\s*$/i.exec(String(value));
        if (match === null)
            return null;
        var parts = match[1].split(/[\s,]+/).filter(function (item) { return item !== ''; });
        if (parts.length < 4)
            return null;
        var top = parseNumberText(parts[0]);
        var right = parseNumberText(parts[1]);
        var bottom = parseNumberText(parts[2]);
        var left = parseNumberText(parts[3]);
        if (top === null || right === null || bottom === null || left === null)
            return null;
        var x = referenceBox.x + left;
        var y = referenceBox.y + top;
        var width = right - left;
        var height = bottom - top;
        if (!(width > 0) || !(height > 0))
            return null;
        return boxOf(x, y, width, height);
    }
    function applyClipReference(element, box, referenceBox, offset, options) {
        if (box === null || box === undefined)
            return null;
        var value = presentation(element, 'clip-path');
        if (value === null || value === undefined)
            return box;
        if (/^\s*none\s*$/i.test(String(value)))
            return box;
        var id = parseUrlId(value);
        if (id === null)
            return box;
        var target = findById(element, id);
        if (target === null || target === undefined)
            return box;
        if (target.localName !== 'clipPath')
            return null;
        var clipBox = computeClipPathBox(target, referenceBox, offset, options);
        if (clipBox === null)
            return null;
        return intersectBox(box, clipBox);
    }
    function applyClipping(element, box, referenceBox, offset, options) {
        if (!options.clipped || box === null || box === undefined)
            return box;
        var clip = presentation(element, 'clip');
        if (clip !== null && clip !== undefined && !/^\s*auto\s*$/i.test(String(clip))) {
            var clipBox = clipRectBox(referenceBox, clip);
            if (clipBox === null)
                return null;
            box = intersectBox(box, clipBox);
            if (box === null)
                return null;
        }
        return applyClipReference(element, box, referenceBox, offset, options);
    }
    function computeClipChildBox(child, scale, offset, referenceBox, options) {
        if (child.namespaceURI !== SVG_NS || isDisplayNone(child))
            return null;
        var name = child.localName;
        var result = null;
        if (name === 'g') {
            var children = child.children;
            if (children !== null && children !== undefined) {
                for (var index = 0; index < children.length; index++) {
                    result = unionTwo(result, computeClipChildBox(children[index], scale, offset, referenceBox, options));
                }
            }
        }
        else if (name === 'use') {
            var href = hrefOf(child);
            var id = findByPrefix(href);
            if (id !== null) {
                var target = findById(child, id);
                if (target !== null && target !== undefined) {
                    result = shapeFillBox(target, scale);
                    if (result !== null) {
                        var ux = attrLength(child, 'x', 0) * scale.sx;
                        var uy = attrLength(child, 'y', 0) * scale.sy;
                        result = translateBox(result, ux, uy);
                    }
                }
            }
        }
        else {
            result = shapeFillBox(child, scale);
        }
        if (result === null)
            return null;
        var matrix = elementTransform(child);
        if (matrix !== null)
            result = transformBox(result, matrix);
        return applyClipReference(child, result, result, offset, options);
    }
    function computeClipPathBox(clipElement, referenceBox, offset, options) {
        var units = clipElement.getAttribute('clipPathUnits');
        var scale;
        if (units === 'objectBoundingBox') {
            if (referenceBox === null || referenceBox === undefined ||
                !(referenceBox.width > 0) || !(referenceBox.height > 0))
                return null;
            scale = { sx: referenceBox.width, sy: referenceBox.height,
                ox: referenceBox.x, oy: referenceBox.y };
        }
        else {
            scale = { sx: 1, sy: 1, ox: offset.x, oy: offset.y };
        }
        var result = null;
        var children = clipElement.children;
        if (children !== null && children !== undefined) {
            for (var index = 0; index < children.length; index++) {
                result = unionTwo(result, computeClipChildBox(children[index], scale, offset, referenceBox, options));
            }
        }
        if (result === null)
            return null;
        var clipTransform = elementTransform(clipElement);
        if (clipTransform !== null)
            result = transformBox(result, clipTransform);
        return applyClipReference(clipElement, result, referenceBox, offset, options);
    }
    API.parseUrlId = parseUrlId;
    API.findByPrefix = findByPrefix;
    API.hrefOf = hrefOf;
    API.findById = findById;
    API.applyClipReference = applyClipReference;
    API.applyClipping = applyClipping;
})();
