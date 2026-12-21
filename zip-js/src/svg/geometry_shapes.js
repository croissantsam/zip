// Shared SVG geometry helpers: boxes, transforms, shapes, stroke and image sizing.
(function () {
    'use strict';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var XLINK_NS = 'http://www.w3.org/1999/xlink';
    var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
    var UNIT_FACTORS = {
        '': 1, px: 1, cm: 96 / 2.54, mm: 96 / 25.4, 'in': 96,
        pt: 96 / 72, pc: 16, em: 16, ex: 8
    };
    function boxOf(x, y, width, height) {
        return { x: x, y: y, width: width, height: height };
    }
    function parseNumberText(text, basis) {
        if (text === null || text === undefined)
            return null;
        var input = String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
        if (input === '')
            return null;
        var match = NUMBER.exec(input);
        if (match === null)
            return null;
        var rest = input.slice(match[0].length).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
        var value = Number(match[0]);
        if (!Number.isFinite(value))
            return null;
        if (rest === '%')
            return basis === undefined ? null : value * basis / 100;
        var factor = UNIT_FACTORS[rest.toLowerCase()];
        if (factor === undefined)
            return null;
        return value * factor;
    }
    function animatedValue(element, name) {
        var hook = globalThis.__zipSvgAnimatedValue;
        if (typeof hook !== 'function')
            return null;
        try {
            var value = hook(element, name);
            if (value === null || value === undefined)
                return null;
            return String(value);
        }
        catch (error) {
            return null;
        }
    }
    function attributeText(element, name) {
        var animated = animatedValue(element, name);
        if (animated !== null)
            return animated;
        return element.getAttribute(name);
    }
    function attrLength(element, name, fallback, basis) {
        var value = parseNumberText(attributeText(element, name), basis);
        return value === null ? fallback : value;
    }
    function presentationLength(element, name, fallback, basis) {
        var value = parseNumberText(presentation(element, name), basis);
        return value === null ? fallback : value;
    }
    function presentation(element, name) {
        var animated = animatedValue(element, name);
        if (animated !== null)
            return animated;
        var style = element.getAttribute('style');
        if (style !== null && style !== undefined) {
            var parts = String(style).split(';');
            for (var index = 0; index < parts.length; index++) {
                var colon = parts[index].indexOf(':');
                if (colon < 0)
                    continue;
                var key = parts[index].slice(0, colon).replace(/^\s+|\s+$/g, '').toLowerCase();
                if (key === name) {
                    return parts[index].slice(colon + 1).replace(/^\s+|\s+$/g, '');
                }
            }
        }
        return element.getAttribute(name);
    }
    function isDisplayNone(element) {
        var display = presentation(element, 'display');
        return display !== null && String(display).trim().toLowerCase() === 'none';
    }
    function unionTwo(first, second) {
        if (first === null || first === undefined)
            return second || null;
        if (second === null || second === undefined)
            return first;
        var minX = Math.min(first.x, second.x);
        var minY = Math.min(first.y, second.y);
        var maxX = Math.max(first.x + first.width, second.x + second.width);
        var maxY = Math.max(first.y + first.height, second.y + second.height);
        return boxOf(minX, minY, maxX - minX, maxY - minY);
    }
    function intersectBox(first, second) {
        if (first === null || first === undefined)
            return null;
        if (second === null || second === undefined)
            return null;
        var minX = Math.max(first.x, second.x);
        var minY = Math.max(first.y, second.y);
        var maxX = Math.min(first.x + first.width, second.x + second.width);
        var maxY = Math.min(first.y + first.height, second.y + second.height);
        if (maxX <= minX || maxY <= minY)
            return null;
        return boxOf(minX, minY, maxX - minX, maxY - minY);
    }
    function translateBox(box, dx, dy) {
        if (box === null || box === undefined)
            return null;
        return boxOf(box.x + dx, box.y + dy, box.width, box.height);
    }
    function scaleBox(box, sx, sy, ox, oy) {
        if (box === null || box === undefined)
            return null;
        return boxOf(ox + box.x * sx, oy + box.y * sy, box.width * sx, box.height * sy);
    }
    function multiplyMatrix(first, second) {
        return [
            first[0] * second[0] + first[2] * second[1],
            first[1] * second[0] + first[3] * second[1],
            first[0] * second[2] + first[2] * second[3],
            first[1] * second[2] + first[3] * second[3],
            first[0] * second[4] + first[2] * second[5] + first[4],
            first[1] * second[4] + first[3] * second[5] + first[5]
        ];
    }
    function parseNumbers(text) {
        var result = [];
        var pattern = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
        var input = String(text);
        var position = 0;
        while (position < input.length) {
            while (position < input.length && /[\s,]/.test(input[position]))
                position++;
            if (position >= input.length)
                break;
            var match = pattern.exec(input.slice(position));
            if (match === null)
                break;
            result.push(Number(match[0]));
            position += match[0].length;
        }
        return result;
    }
    function parseTransform(text) {
        if (text === null || text === undefined)
            return null;
        var source = String(text);
        var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
        var matrix = [1, 0, 0, 1, 0, 0];
        var found = false;
        var match;
        while ((match = pattern.exec(source)) !== null) {
            var name = match[1].toLowerCase();
            var args = parseNumbers(match[2]);
            var next = null;
            if (name === 'matrix' && args.length >= 6) {
                next = args.slice(0, 6);
            }
            else if (name === 'translate' && args.length >= 1) {
                next = [1, 0, 0, 1, args[0], args.length > 1 ? args[1] : 0];
            }
            else if (name === 'scale' && args.length >= 1) {
                var sy = args.length > 1 ? args[1] : args[0];
                next = [args[0], 0, 0, sy, 0, 0];
            }
            else if (name === 'rotate' && args.length >= 1) {
                var angle = args[0] * Math.PI / 180;
                var cos = Math.cos(angle), sin = Math.sin(angle);
                next = [cos, sin, -sin, cos, 0, 0];
                if (args.length >= 3) {
                    next = multiplyMatrix([1, 0, 0, 1, args[1], args[2]], multiplyMatrix(next, [1, 0, 0, 1, -args[1], -args[2]]));
                }
            }
            else if (name === 'skewx' && args.length >= 1) {
                next = [1, 0, Math.tan(args[0] * Math.PI / 180), 1, 0, 0];
            }
            else if (name === 'skewy' && args.length >= 1) {
                next = [1, Math.tan(args[0] * Math.PI / 180), 0, 1, 0, 0];
            }
            if (next !== null) {
                matrix = multiplyMatrix(matrix, next);
                found = true;
            }
        }
        return found ? matrix : null;
    }
    function transformBox(box, matrix) {
        if (box === null || box === undefined || matrix === null || matrix === undefined) {
            return box;
        }
        var points = [
            [box.x, box.y],
            [box.x + box.width, box.y],
            [box.x, box.y + box.height],
            [box.x + box.width, box.y + box.height]
        ];
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var index = 0; index < points.length; index++) {
            var x = matrix[0] * points[index][0] + matrix[2] * points[index][1] + matrix[4];
            var y = matrix[1] * points[index][0] + matrix[3] * points[index][1] + matrix[5];
            if (x < minX)
                minX = x;
            if (x > maxX)
                maxX = x;
            if (y < minY)
                minY = y;
            if (y > maxY)
                maxY = y;
        }
        return boxOf(minX, minY, maxX - minX, maxY - minY);
    }
    function elementTransform(element) {
        var animated = animatedValue(element, 'transform');
        if (animated !== null && animated.trim() !== '' &&
            animated.trim().toLowerCase() !== 'none') {
            var parsedAnimated = parseTransform(animated);
            if (parsedAnimated !== null)
                return parsedAnimated;
        }
        return parseTransform(element.getAttribute('transform'));
    }
    function viewportSize(element) {
        var windowWidth = globalThis.innerWidth || 1024;
        var windowHeight = globalThis.innerHeight || 768;
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1 &&
            node.namespaceURI === SVG_NS) {
            if (node.localName === 'svg') {
                var rawWidth = node.getAttribute('width');
                var rawHeight = node.getAttribute('height');
                var width = rawWidth === null || rawWidth === undefined ? windowWidth :
                    parseNumberText(rawWidth, windowWidth);
                var height = rawHeight === null || rawHeight === undefined ? windowHeight :
                    parseNumberText(rawHeight, windowHeight);
                if (width !== null && width > 0 && height !== null && height > 0) {
                    return { width: width, height: height };
                }
            }
            node = node.parentNode;
        }
        return { width: windowWidth, height: windowHeight };
    }
    function ellipseRadii(element) {
        var viewport = viewportSize(element);
        function one(text, basis) {
            if (text === null || text === undefined)
                return null;
            var trimmed = String(text).replace(/^\s+|\s+$/g, '');
            if (trimmed === '' || trimmed.toLowerCase() === 'auto')
                return null;
            var value = parseNumberText(trimmed, basis);
            return value !== null && value >= 0 ? value : null;
        }
        var rx = one(presentation(element, 'rx'), viewport.width);
        var ry = one(presentation(element, 'ry'), viewport.height);
        if (rx === null && ry === null)
            return null;
        if (rx === null)
            rx = ry;
        if (ry === null)
            ry = rx;
        if (!(rx > 0) || !(ry > 0))
            return null;
        return { rx: rx, ry: ry };
    }
    function cssPathData(element) {
        var hitStyles = globalThis.__zipSvgHitStyles;
        if (hitStyles instanceof Map) {
            var snapshot = hitStyles.get(element);
            if (snapshot === undefined) {
                snapshot = typeof globalThis.__zipComputedSnapshot === 'function'
                    ? globalThis.__zipComputedSnapshot(element) : null;
                if (snapshot !== null)
                    hitStyles.set(element, snapshot);
            }
            if (snapshot !== null) {
                var snapValue = snapshot['d'];
                if (snapValue === undefined || snapValue === null)
                    return null;
                var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
                if (snapText === '')
                    return null;
                if (snapText.toLowerCase() === 'none')
                    return { data: '' };
                var snapMatch = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(snapText);
                if (snapMatch === null)
                    return null;
                return { data: snapMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
            }
        }
        var view = element.ownerDocument && element.ownerDocument.defaultView;
        var getter = (view && typeof view.getComputedStyle === 'function'
            ? view.getComputedStyle : globalThis.getComputedStyle);
        if (typeof getter !== 'function')
            return null;
        try {
            var declaration = getter(element);
            if (!declaration || typeof declaration.getPropertyValue !== 'function')
                return null;
            var value = declaration.getPropertyValue('d');
            if (value === null || value === undefined)
                return null;
            var text = String(value).replace(/^\s+|\s+$/g, '');
            if (text === '')
                return null;
            if (text.toLowerCase() === 'none')
                return { data: '' };
            var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(text);
            if (match === null)
                return null;
            return { data: match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
        }
        catch (error) {
            return null;
        }
    }
    function pathData(element) {
        var animated = animatedValue(element, 'd');
        if (animated !== null) {
            var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(animated.trim());
            if (match !== null)
                return match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            if (animated.trim().toLowerCase() === 'none')
                return '';
            return animated;
        }
        var computed = cssPathData(element);
        if (computed !== null)
            return computed.data;
        return element.getAttribute('d');
    }
    function rectGeometry(x, y, width, height) {
        return {
            box: boxOf(x, y, width, height),
            point: { x: x, y: y },
            subpaths: [{
                    points: [{ x: x, y: y }, { x: x + width, y: y },
                        { x: x + width, y: y + height }, { x: x, y: y + height },
                        { x: x, y: y }],
                    segments: [
                        { type: 'line', x0: x, y0: y, x1: x + width, y1: y },
                        { type: 'line', x0: x + width, y0: y, x1: x + width, y1: y + height },
                        { type: 'line', x0: x + width, y0: y + height, x1: x, y1: y + height },
                        { type: 'line', x0: x, y0: y + height, x1: x, y1: y }
                    ],
                    closed: true
                }]
        };
    }
    function ellipseGeometry(cx, cy, rx, ry) {
        var segment = {
            type: 'arc', cx: cx, cy: cy, rx: rx, ry: ry, phi: 0,
            cosPhi: 1, sinPhi: 0, theta1: 0, delta: 2 * Math.PI,
            x0: cx + rx, y0: cy, x1: cx + rx, y1: cy
        };
        return {
            box: boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry),
            point: { x: cx + rx, y: cy },
            subpaths: [{
                    points: [{ x: cx + rx, y: cy }, { x: cx + rx, y: cy }],
                    segments: [segment], closed: true
                }]
        };
    }
    function pointsOf(element) {
        try {
            var list = element.points;
            var count = list.numberOfItems;
            var points = [];
            for (var index = 0; index < count; index++) {
                var item = list.getItem(index);
                points.push({ x: item.x, y: item.y });
            }
            return points;
        }
        catch (error) {
            return [];
        }
    }
    function shapeGeometry(element) {
        var name = element.localName;
        if (name === 'line') {
            return globalThis.__zipSvgLineGeometry(presentationLength(element, 'x1', 0), presentationLength(element, 'y1', 0), presentationLength(element, 'x2', 0), presentationLength(element, 'y2', 0));
        }
        if (name === 'polyline' || name === 'polygon') {
            return globalThis.__zipSvgPolyGeometry(pointsOf(element), name === 'polygon');
        }
        if (name === 'path')
            return globalThis.__zipSvgPathGeometry(pathData(element));
        if (name === 'rect') {
            var viewport = viewportSize(element);
            var x = presentationLength(element, 'x', 0, viewport.width);
            var y = presentationLength(element, 'y', 0, viewport.height);
            var width = presentationLength(element, 'width', 0, viewport.width);
            var height = presentationLength(element, 'height', 0, viewport.height);
            if (!(width > 0) || !(height > 0))
                return null;
            var radii = ellipseRadii(element);
            if (radii !== null) {
                var rx = Math.min(radii.rx, width / 2);
                var ry = Math.min(radii.ry, height / 2);
                if (rx > 0 && ry > 0) {
                    var data = 'M ' + (x + rx) + ' ' + y +
                        ' H ' + (x + width - rx) +
                        ' A ' + rx + ' ' + ry + ' 0 0 1 ' + (x + width) + ' ' + (y + ry) +
                        ' V ' + (y + height - ry) +
                        ' A ' + rx + ' ' + ry + ' 0 0 1 ' + (x + width - rx) + ' ' + (y + height) +
                        ' H ' + (x + rx) +
                        ' A ' + rx + ' ' + ry + ' 0 0 1 ' + x + ' ' + (y + height - ry) +
                        ' V ' + (y + ry) +
                        ' A ' + rx + ' ' + ry + ' 0 0 1 ' + (x + rx) + ' ' + y + ' Z';
                    var rounded = globalThis.__zipSvgPathGeometry(data);
                    if (rounded !== null)
                        return rounded;
                }
            }
            return rectGeometry(x, y, width, height);
        }
        if (name === 'circle') {
            var cx = presentationLength(element, 'cx', 0);
            var cy = presentationLength(element, 'cy', 0);
            var r = presentationLength(element, 'r', 0);
            if (!(r > 0))
                return null;
            return ellipseGeometry(cx, cy, r, r);
        }
        if (name === 'ellipse') {
            var radii = ellipseRadii(element);
            if (radii === null)
                return null;
            return ellipseGeometry(presentationLength(element, 'cx', 0), presentationLength(element, 'cy', 0), radii.rx, radii.ry);
        }
        return null;
    }
    function shapeFillBox(element, scale) {
        var sx = scale ? scale.sx : 1;
        var sy = scale ? scale.sy : 1;
        var ox = scale ? scale.ox : 0;
        var oy = scale ? scale.oy : 0;
        var name = element.localName;
        if (name === 'rect') {
            var viewport = viewportSize(element);
            var x = ox + presentationLength(element, 'x', 0, viewport.width) * sx;
            var y = oy + presentationLength(element, 'y', 0, viewport.height) * sy;
            var width = presentationLength(element, 'width', 0, viewport.width) * sx;
            var height = presentationLength(element, 'height', 0, viewport.height) * sy;
            if (width <= 0 || height <= 0)
                return null;
            return boxOf(x, y, width, height);
        }
        if (name === 'circle') {
            var cx = ox + presentationLength(element, 'cx', 0) * sx;
            var cy = oy + presentationLength(element, 'cy', 0) * sy;
            var r = presentationLength(element, 'r', 0);
            if (r <= 0)
                return null;
            var rx = r * sx, ry = r * sy;
            return boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry);
        }
        if (name === 'ellipse') {
            var ex = ox + presentationLength(element, 'cx', 0) * sx;
            var ey = oy + presentationLength(element, 'cy', 0) * sy;
            var radii = ellipseRadii(element);
            if (radii === null)
                return null;
            var erxScaled = radii.rx * sx, eryScaled = radii.ry * sy;
            return boxOf(ex - erxScaled, ey - eryScaled, 2 * erxScaled, 2 * eryScaled);
        }
        if (name === 'line') {
            var x1 = ox + presentationLength(element, 'x1', 0) * sx;
            var y1 = oy + presentationLength(element, 'y1', 0) * sy;
            var x2 = ox + presentationLength(element, 'x2', 0) * sx;
            var y2 = oy + presentationLength(element, 'y2', 0) * sy;
            return boxOf(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        }
        if (name === 'polyline' || name === 'polygon' || name === 'path') {
            var geometry = shapeGeometry(element);
            if (geometry === null || geometry.box === null)
                return null;
            return scaleBox(geometry.box, sx, sy, ox, oy);
        }
        return null;
    }
    function imageBox(element) {
        var x = attrLength(element, 'x', 0);
        var y = attrLength(element, 'y', 0);
        var widthText = presentation(element, 'width');
        var heightText = presentation(element, 'height');
        var widthSimple = widthText === null || widthText === undefined ||
            String(widthText).trim().toLowerCase() === 'auto';
        var heightSimple = heightText === null || heightText === undefined ||
            String(heightText).trim().toLowerCase() === 'auto';
        var rawWidth = widthSimple ? null : parseNumberText(widthText);
        var rawHeight = heightSimple ? null : parseNumberText(heightText);
        var widthAuto = widthSimple || rawWidth === null || rawWidth < 0;
        var heightAuto = heightSimple || rawHeight === null || rawHeight < 0;
        var width = widthAuto ? 0 : rawWidth;
        var height = heightAuto ? 0 : rawHeight;
        if (widthAuto || heightAuto) {
            var intrinsic = globalThis.__zipSvgImageIntrinsic(element);
            if (intrinsic === null || !(intrinsic.width > 0) || !(intrinsic.height > 0)) {
                if (widthAuto && heightAuto)
                    return null;
                if (widthAuto)
                    width = 0;
                if (heightAuto)
                    height = 0;
            }
            else if (widthAuto && heightAuto) {
                width = intrinsic.width;
                height = intrinsic.height;
            }
            else if (widthAuto) {
                width = intrinsic.noRatio ? intrinsic.width
                    : height * intrinsic.width / intrinsic.height;
            }
            else {
                height = intrinsic.noRatio ? intrinsic.height
                    : width * intrinsic.height / intrinsic.width;
            }
        }
        if (width <= 0 || height <= 0)
            return null;
        return boxOf(x, y, width, height);
    }
    function foreignObjectBox(element) {
        var x = attrLength(element, 'x', 0);
        var y = attrLength(element, 'y', 0);
        var width = attrLength(element, 'width', 0);
        var height = attrLength(element, 'height', 0);
        if (width <= 0 || height <= 0)
            return null;
        return boxOf(x, y, width, height);
    }
    function shapeStrokeBox(element, fillBox) {
        if (fillBox === null || fillBox === undefined)
            return null;
        var stroke = presentation(element, 'stroke');
        if (stroke === null || stroke === undefined)
            return null;
        var strokeText = String(stroke).trim().toLowerCase();
        if (strokeText === '' || strokeText === 'none' || strokeText === 'transparent')
            return null;
        var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
        if (strokeWidth === null || !(strokeWidth > 0))
            strokeWidth = 1;
        var half = strokeWidth / 2;
        var name = element.localName;
        if (name === 'line' || name === 'polyline' || name === 'polygon' || name === 'path') {
            var geometry = shapeGeometry(element);
            var linecap = presentation(element, 'stroke-linecap');
            if (linecap === null || linecap === undefined)
                linecap = 'butt';
            return globalThis.__zipSvgStrokePathBox(geometry, half, String(linecap).trim().toLowerCase());
        }
        if (name === 'rect' || name === 'circle' || name === 'ellipse' ||
            name === 'text' || name === 'tspan') {
            return boxOf(fillBox.x - half, fillBox.y - half, fillBox.width + strokeWidth, fillBox.height + strokeWidth);
        }
        return null;
    }
    var METHOD_OWNERS = {
        getBBox: ['SVGGraphicsElement', 0],
        getCTM: ['SVGGraphicsElement', 0],
        getScreenCTM: ['SVGGraphicsElement', 0],
        isPointInFill: ['SVGGeometryElement', 0],
        isPointInStroke: ['SVGGeometryElement', 0],
        getTotalLength: ['SVGGeometryElement', 0],
        getPointAtLength: ['SVGGeometryElement', 1],
        getPathData: ['SVGPathElement', 0],
        setPathData: ['SVGPathElement', 1],
        getPathSegmentAtLength: ['SVGPathElement', 1],
        getNumberOfChars: ['SVGTextContentElement', 0],
        getComputedTextLength: ['SVGTextContentElement', 0],
        getSubStringLength: ['SVGTextContentElement', 2],
        getStartPositionOfChar: ['SVGTextContentElement', 1],
        getEndPositionOfChar: ['SVGTextContentElement', 1],
        getExtentOfChar: ['SVGTextContentElement', 1],
        getRotationOfChar: ['SVGTextContentElement', 1],
        getCharNumAtPosition: ['SVGTextContentElement', 0],
        selectSubString: ['SVGTextContentElement', 2]
    };
    function installMethod(name, supported, method) {
        var owner = METHOD_OWNERS[name];
        var constructor = owner === undefined ? undefined
            : globalThis[owner[0]];
        var prototype = constructor !== undefined ? constructor.prototype : Element.prototype;
        var length = owner === undefined ? method.length : owner[1];
        var wrapper = function () {
            if (this === null || typeof this !== 'object' ||
                this.namespaceURI !== SVG_NS || !supported(this)) {
                throw new TypeError('Illegal invocation');
            }
            if (arguments.length < length) {
                throw new TypeError(name + ' needs ' + length + ' arguments.');
            }
            return method.apply(this, arguments);
        };
        Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
        Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
        Object.defineProperty(prototype, name, {
            configurable: true, enumerable: true, writable: true, value: wrapper
        });
    }
    var API = globalThis.__zipSvgGeometryAPI =
        globalThis.__zipSvgGeometryAPI ||
            {};
    API.SVG_NS = SVG_NS;
    API.XLINK_NS = XLINK_NS;
    API.NUMBER = NUMBER;
    API.boxOf = boxOf;
    API.parseNumberText = parseNumberText;
    API.attrLength = attrLength;
    API.attributeText = attributeText;
    API.presentation = presentation;
    API.isDisplayNone = isDisplayNone;
    API.unionTwo = unionTwo;
    API.intersectBox = intersectBox;
    API.translateBox = translateBox;
    API.scaleBox = scaleBox;
    API.parseNumbers = parseNumbers;
    API.parseTransform = parseTransform;
    API.multiplyMatrix = multiplyMatrix;
    API.installMethod = installMethod;
    API.transformBox = transformBox;
    API.elementTransform = elementTransform;
    API.viewportSize = viewportSize;
    API.ellipseRadii = ellipseRadii;
    API.pathData = pathData;
    API.shapeGeometry = shapeGeometry;
    API.shapeFillBox = shapeFillBox;
    API.imageBox = imageBox;
    API.foreignObjectBox = foreignObjectBox;
    API.shapeStrokeBox = shapeStrokeBox;
})();
