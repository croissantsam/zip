// Text layout and image intrinsic sizes for the SVG geometry module.
(function () {
    'use strict';
    var API = globalThis.__zipSvgGeometryAPI;
    var SVG_NS = API.SVG_NS;
    var XLINK_NS = API.XLINK_NS;
    var parseNumberText = API.parseNumberText;
    var styleValue = API.presentation;
    var unionBox = API.unionTwo;
    var BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var LATO = globalThis.__zipSvgLatoMetrics || null;
    function firstNumberList(text, basis, fontSize) {
        if (text === null || text === undefined)
            return null;
        var parts = String(text).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
        if (parts.length === 0 || parts[0] === '')
            return null;
        var emMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(parts[0]);
        if (emMatch !== null && Number.isFinite(fontSize)) {
            return Number(emMatch[1]) * fontSize;
        }
        return parseNumberText(parts[0], basis);
    }
    var SNAPSHOT_CACHE = new WeakMap();
    var STYLE_ATTRIBUTES = ['class', 'style', 'dir', 'direction', 'open', 'popover',
        'inert', 'hidden', 'closedby', 'disabled', 'checked', 'selected',
        'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-opacity', 'stroke-width',
        'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray',
        'stroke-dashoffset', 'opacity', 'visibility', 'display', 'pointer-events',
        'color', 'paint-order', 'clip-path', 'clip-rule', 'mask', 'filter',
        'marker-start', 'marker-mid', 'marker-end', 'transform', 'd', 'points',
        'x', 'y', 'x1', 'y1', 'x2', 'y2', 'dx', 'dy', 'width', 'height', 'rx', 'ry',
        'cx', 'cy', 'r', 'viewBox', 'preserveAspectRatio', 'font', 'font-family',
        'font-size', 'font-weight', 'font-style', 'font-size-adjust', 'text-anchor',
        'dominant-baseline', 'writing-mode', 'letter-spacing', 'word-spacing',
        'text-decoration', 'textLength', 'lengthAdjust', 'startOffset', 'path', 'href'];
    function styleCacheSignature(element) {
        var parts = [];
        var node = element;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
            if (typeof node.getAttribute === 'function') {
                for (var a = 0; a < STYLE_ATTRIBUTES.length; a++) {
                    var name = STYLE_ATTRIBUTES[a];
                    var value = node.getAttribute(name);
                    if (value !== null && value !== undefined)
                        parts.push(name + '=' + value);
                }
                if (node.localName === 'dialog' && typeof node.matches === 'function') {
                    try {
                        parts.push('modal=' + (node.matches(':modal') ? '1' : '0'));
                    }
                    catch (error) { }
                }
                if (typeof node.matches === 'function') {
                    try {
                        parts.push('popoveropen=' + (node.matches(':popover-open') ? '1' : '0'));
                    }
                    catch (error) { }
                }
            }
            node = node.parentNode;
            depth++;
        }
        return parts.join('\u0001');
    }
    function styleSnapshot(element) {
        if (typeof globalThis.__zipComputedSnapshot !== 'function')
            return null;
        var signature = styleCacheSignature(element);
        var cached = SNAPSHOT_CACHE.get(element);
        if (cached !== undefined && cached.signature === signature)
            return cached.snapshot;
        var snapshot = globalThis.__zipComputedSnapshot(element);
        SNAPSHOT_CACHE.set(element, { signature: signature, snapshot: snapshot });
        return snapshot;
    }
    globalThis.__zipSvgStyleSnapshot = styleSnapshot;
    function computedStyleValue(element, name) {
        var hitStyles = globalThis.__zipSvgHitStyles;
        if (hitStyles instanceof Map) {
            var snapshot = hitStyles.get(element);
            if (snapshot === undefined) {
                snapshot = styleSnapshot(element);
                if (snapshot !== null)
                    hitStyles.set(element, snapshot);
            }
            if (snapshot !== null && snapshot !== undefined) {
                var snapValue = snapshot[name];
                if (snapValue === undefined || snapValue === null)
                    return null;
                var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
                return snapText === '' ? null : snapText;
            }
        }
        var view = element.ownerDocument && element.ownerDocument.defaultView;
        var getter = view && typeof view.getComputedStyle === 'function'
            ? view.getComputedStyle : globalThis.getComputedStyle;
        if (typeof getter !== 'function')
            return null;
        try {
            var declaration = getter(element);
            if (!declaration || typeof declaration.getPropertyValue !== 'function')
                return null;
            var value = declaration.getPropertyValue(name);
            if (value === null || value === undefined)
                return null;
            var text = String(value).replace(/^\s+|\s+$/g, '');
            return text === '' ? null : text;
        }
        catch (error) {
            return null;
        }
    }
    function parseFontShorthand(text) {
        var tokens = String(text).replace(/^\s+|\s+$/g, '').split(/\s+/);
        var size = null;
        var family = null;
        for (var index = 0; index < tokens.length; index++) {
            var token = tokens[index];
            if (/^[0-9.]+(px|pt|pc|cm|mm|in|em|rem|%)$/i.test(token)) {
                size = token;
                family = tokens.slice(index + 1).join(' ');
                break;
            }
        }
        return { size: size, family: family === '' ? null : family };
    }
    function spacingValue(element, name, fontSize, inherited) {
        var text = computedStyleValue(element, name) || styleValue(element, name);
        if (text === null || text === undefined)
            return inherited;
        text = String(text).trim().toLowerCase();
        if (text === '')
            return inherited;
        if (text === 'normal')
            return 0;
        var value = parseNumberText(text, fontSize);
        return value === null ? inherited : value;
    }
    function fontOf(element, inherited) {
        var font = { size: inherited && inherited.size !== undefined ? inherited.size : 16,
            ahem: inherited ? inherited.ahem === true : false,
            lato: inherited ? inherited.lato === true : false,
            family: inherited ? inherited.family : undefined,
            ligatures: inherited ? inherited.ligatures !== false : true,
            kerning: inherited ? inherited.kerning !== false : true,
            letterSpacing: inherited && inherited.letterSpacing !== undefined
                ? inherited.letterSpacing : 0,
            wordSpacing: inherited && inherited.wordSpacing !== undefined
                ? inherited.wordSpacing : 0 };
        var ligatureText = computedStyleValue(element, 'font-variant-ligatures') ||
            styleValue(element, 'font-variant-ligatures');
        if (ligatureText !== null && ligatureText !== undefined) {
            var ligatureLower = String(ligatureText).trim().toLowerCase();
            if (ligatureLower === 'none')
                font.ligatures = false;
            else if (ligatureLower !== '')
                font.ligatures = true;
        }
        var kerningText = computedStyleValue(element, 'font-kerning') ||
            styleValue(element, 'font-kerning');
        if (kerningText !== null && kerningText !== undefined) {
            var kerningLower = String(kerningText).trim().toLowerCase();
            if (kerningLower === 'none')
                font.kerning = false;
            else if (kerningLower === 'normal' || kerningLower === 'auto')
                font.kerning = true;
        }
        var sizeText = computedStyleValue(element, 'font-size') || styleValue(element, 'font-size');
        var family = computedStyleValue(element, 'font-family') || styleValue(element, 'font-family');
        if (sizeText === null || family === null) {
            var shorthand = computedStyleValue(element, 'font') || styleValue(element, 'font');
            if (shorthand !== null) {
                var parsedFont = parseFontShorthand(shorthand);
                if (sizeText === null)
                    sizeText = parsedFont.size;
                if (family === null)
                    family = parsedFont.family;
            }
        }
        if (sizeText !== null && String(sizeText).trim() !== '') {
            var trimmed = String(sizeText).trim();
            var value;
            if (trimmed.slice(-1) === '%') {
                value = parseNumberText(trimmed, font.size);
            }
            else {
                value = parseNumberText(trimmed);
            }
            if (value !== null && value >= 0)
                font.size = value;
        }
        var adjustText = computedStyleValue(element, 'font-size-adjust') ||
            styleValue(element, 'font-size-adjust');
        if (adjustText !== null && adjustText !== undefined) {
            var adjustNumber = Number(String(adjustText).trim());
            if (Number.isFinite(adjustNumber) && adjustNumber === 0)
                font.size = 0;
        }
        if (family !== null && String(family).trim() !== '') {
            font.family = String(family);
        }
        if (font.family !== undefined) {
            font.ahem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(font.family);
            font.lato = /(^|[\s,"'])lato(?=[,\s"']|$)/i.test(font.family);
        }
        font.letterSpacing = spacingValue(element, 'letter-spacing', font.size, font.letterSpacing);
        font.wordSpacing = spacingValue(element, 'word-spacing', font.size, font.wordSpacing);
        font.advance = font.ahem ? font.size : font.size * 0.6;
        return font;
    }
    function inheritedFont(element) {
        var chain = [];
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            chain.push(node);
            if (node.localName === 'text')
                break;
            node = node.parentNode;
        }
        var font = { size: 16, ahem: false, advance: 9.6 };
        for (var index = chain.length - 1; index >= 0; index--) {
            font = fontOf(chain[index], font);
        }
        return font;
    }
    function attributeValue(element, name) {
        if (typeof API.attributeText === 'function')
            return API.attributeText(element, name);
        return element.getAttribute(name);
    }
    function applyPosition(element, state, fontSize) {
        var x = firstNumberList(attributeValue(element, 'x'), undefined, fontSize);
        var y = firstNumberList(attributeValue(element, 'y'), undefined, fontSize);
        var dx = firstNumberList(attributeValue(element, 'dx'), undefined, fontSize);
        var dy = firstNumberList(attributeValue(element, 'dy'), undefined, fontSize);
        if (x !== null)
            state.x = x;
        if (y !== null)
            state.y = y;
        if (dx !== null)
            state.x += dx;
        if (dy !== null)
            state.y += dy;
    }
    function resolveElementById(element, id) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ && typeof document_.getElementById === 'function') {
            var found = document_.getElementById(id);
            if (found !== null && found !== undefined)
                return found;
        }
        var node = document_ && document_.documentElement;
        if (!node)
            return null;
        var stack = [node];
        while (stack.length > 0) {
            var current = stack.pop();
            if (current.nodeType === 1 && current.getAttribute('id') === id)
                return current;
            var children = current.childNodes;
            if (children) {
                for (var index = children.length - 1; index >= 0; index--)
                    stack.push(children[index]);
            }
        }
        return null;
    }
    function resolveTextPathGeometry(textPath) {
        var raw = attributeValue(textPath, 'path');
        if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
            var inline = globalThis.__zipSvgPathGeometry(String(raw));
            if (inline !== null)
                return inline;
        }
        var href = textPath.getAttribute('href');
        if (href === null || href === undefined) {
            try {
                href = textPath.getAttributeNS(XLINK_NS, 'href');
            }
            catch (error) {
                href = null;
            }
            if (href === null || href === undefined)
                href = textPath.getAttribute('xlink:href');
        }
        if (href === null || href === undefined)
            return null;
        var link = String(href).replace(/^\s+|\s+$/g, '');
        if (link.charAt(0) !== '#')
            return null;
        var target = resolveElementById(textPath, link.slice(1));
        if (target === null || typeof API.shapeGeometry !== 'function')
            return null;
        var geometry = API.shapeGeometry(target);
        if (geometry === null || geometry === undefined)
            return null;
        var matrix = typeof API.elementTransform === 'function'
            ? API.elementTransform(target) : null;
        if (matrix === null) {
            var css = computedStyleValue(target, 'transform');
            if (css !== null && css.toLowerCase() !== 'none' &&
                typeof API.parseCssTransform === 'function') {
                matrix = API.parseCssTransform(css, { x: 0, y: 0, width: 0, height: 0 });
            }
        }
        if (matrix !== null && typeof API.transformGeometry === 'function') {
            geometry = API.transformGeometry(geometry, matrix);
        }
        var declared = attributeValue(target, 'pathLength');
        if (declared !== null && declared !== undefined && String(declared).trim() !== '') {
            var declaredLength = parseNumberText(String(declared).trim());
            if (declaredLength !== null && declaredLength >= 0) {
                geometry.declaredPathLength = declaredLength;
            }
        }
        return geometry;
    }
    function geometryStartPoint(geometry) {
        if (geometry === null || geometry === undefined)
            return null;
        if (geometry.point !== undefined && geometry.point !== null &&
            Number.isFinite(geometry.point.x) && Number.isFinite(geometry.point.y)) {
            return { x: geometry.point.x, y: geometry.point.y };
        }
        var subpaths = geometry.subpaths || [];
        for (var s = 0; s < subpaths.length; s++) {
            var points = subpaths[s].points || [];
            if (points.length > 0)
                return { x: points[0].x, y: points[0].y };
            var segments = subpaths[s].segments || [];
            if (segments.length > 0)
                return { x: segments[0].x0, y: segments[0].y0 };
        }
        return null;
    }
    function geometryPointAt(geometry, distance) {
        var total = API.geometryTotal ? API.geometryTotal(geometry) : 0;
        var start = geometryStartPoint(geometry);
        if (!(total > 0))
            return start;
        var remaining = Math.min(total, Math.max(0, distance));
        var last = start;
        var subpaths = geometry.subpaths || [];
        for (var s = 0; s < subpaths.length; s++) {
            var segments = subpaths[s].segments || [];
            for (var index = 0; index < segments.length; index++) {
                var segment = segments[index];
                var length = API.segmentLength(segment);
                if (!(length > 0))
                    continue;
                last = { x: segment.x1, y: segment.y1 };
                if (remaining <= length + 1e-9) {
                    var t = Math.min(1, Math.max(0, remaining / length));
                    if (segment.type !== 'line' && segment.type !== 'arc') {
                        var low = 0, high = 1;
                        for (var step = 0; step < 20; step++) {
                            var middle = (low + high) / 2;
                            if (API.segmentRangeLength(segment, 0, middle) < remaining)
                                low = middle;
                            else
                                high = middle;
                        }
                        t = (low + high) / 2;
                    }
                    return API.segmentAt(segment, t);
                }
                remaining -= length;
            }
        }
        return last;
    }
    function geometryRotationAt(geometry, distance) {
        var before = geometryPointAt(geometry, Math.max(0, distance - 0.01));
        var after = geometryPointAt(geometry, distance + 0.01);
        if (before === null || after === null)
            return 0;
        var dx = after.x - before.x;
        var dy = after.y - before.y;
        if (dx === 0 && dy === 0)
            return 0;
        return Math.atan2(dy, dx) * 180 / Math.PI;
    }
    function glyphBox(start, end, rotation, ascent, descent) {
        var radians = rotation * Math.PI / 180;
        var nx = -Math.sin(radians), ny = Math.cos(radians);
        var points = [
            [start.x - nx * ascent, start.y - ny * ascent],
            [start.x + nx * descent, start.y + ny * descent],
            [end.x - nx * ascent, end.y - ny * ascent],
            [end.x + nx * descent, end.y + ny * descent]
        ];
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var index = 0; index < points.length; index++) {
            if (points[index][0] < minX)
                minX = points[index][0];
            if (points[index][0] > maxX)
                maxX = points[index][0];
            if (points[index][1] < minY)
                minY = points[index][1];
            if (points[index][1] > maxY)
                maxY = points[index][1];
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    function inheritedAttribute(element, name, fallback) {
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            var value = attributeValue(node, name);
            if (value !== null && value !== undefined && String(value).trim() !== '') {
                return String(value).trim();
            }
            node = node.parentNode;
        }
        return fallback;
    }
    function spacingAfter(element, character, font) {
        var letter = computedStyleValue(element, 'letter-spacing') ||
            styleValue(element, 'letter-spacing');
        var word = computedStyleValue(element, 'word-spacing') ||
            styleValue(element, 'word-spacing');
        var total = 0;
        if (letter !== null && String(letter).trim() !== '' &&
            String(letter).trim().toLowerCase() !== 'normal') {
            var letterValue = parseNumberText(String(letter).trim(), font.size);
            if (letterValue !== null)
                total += letterValue;
        }
        if (character === ' ' && word !== null && String(word).trim() !== '' &&
            String(word).trim().toLowerCase() !== 'normal') {
            var wordValue = parseNumberText(String(word).trim(), font.size);
            if (wordValue !== null)
                total += wordValue;
        }
        return total;
    }
    function notRendered(element) {
        var display = computedStyleValue(element, 'display') ||
            styleValue(element, 'display');
        return display !== null && String(display).trim().toLowerCase() === 'none';
    }
    globalThis.__zipSvgNotRendered = notRendered;
    function baselineOffset(element, font) {
        var value = computedStyleValue(element, 'dominant-baseline') ||
            styleValue(element, 'dominant-baseline') ||
            inheritedAttribute(element, 'dominant-baseline', 'auto');
        value = String(value).trim().toLowerCase();
        if (value === 'middle' || value === 'central')
            return font.size * 0.3;
        if (value === 'hanging' || value === 'text-before-edge' ||
            value === 'text-top')
            return font.size * 0.644;
        if (value === 'ideographic' || value === 'text-after-edge' ||
            value === 'text-bottom')
            return -font.size * 0.2;
        return 0;
    }
    function countCharsUnder(element) {
        var total = 0;
        var children = element.childNodes;
        if (!children)
            return 0;
        for (var index = 0; index < children.length; index++) {
            var node = children[index];
            if (node.nodeType === 3) {
                var content = node.textContent;
                if (content !== null && content !== undefined) {
                    var text = String(content).replace(/[\t\n\r ]+/g, ' ').replace(/^ +| +$/g, '');
                    total += text.length;
                }
            }
            else if (node.nodeType === 1 && node.namespaceURI === SVG_NS) {
                total += countCharsUnder(node);
            }
        }
        return total;
    }
    function isInside(node, ancestor) {
        var current = node;
        while (current !== null && current !== undefined) {
            if (current === ancestor)
                return true;
            current = current.parentNode;
        }
        return false;
    }
    function computedOrPresentation(element, name) {
        var value = computedStyleValue(element, name);
        if (value === null || value === undefined)
            value = styleValue(element, name);
        if (value === null || value === undefined)
            return null;
        var text = String(value).replace(/^\s+|\s+$/g, '');
        return text === '' ? null : text;
    }
    function numberList(element, name, fontSize) {
        var raw = attributeValue(element, name);
        if (raw === null || raw === undefined)
            return null;
        var parts = String(raw).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
        var list = [];
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index];
            if (part === '')
                continue;
            var em = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(part);
            var value;
            if (em !== null && Number.isFinite(fontSize))
                value = Number(em[1]) * fontSize;
            else
                value = parseNumberText(part, fontSize);
            if (value === null || !Number.isFinite(value))
                return null;
            list.push(value);
        }
        return list.length > 0 ? list : null;
    }
    function writingModeOf(element, inherited) {
        var text = computedOrPresentation(element, 'writing-mode');
        if (text === null)
            return inherited ? inherited.writingMode : 'horizontal-tb';
        text = text.toLowerCase();
        if (text === 'horizontal-tb' || text === 'vertical-rl' || text === 'vertical-lr' ||
            text === 'sideways-rl' || text === 'sideways-lr')
            return text;
        return inherited ? inherited.writingMode : 'horizontal-tb';
    }
    function directionOf(element, inherited) {
        var text = computedOrPresentation(element, 'direction');
        if (text === null)
            return inherited ? inherited.direction : 'ltr';
        return text.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    }
    function orientationOf(element, inherited) {
        var text = computedOrPresentation(element, 'text-orientation');
        if (text === null)
            return inherited ? inherited.orientation : 'mixed';
        text = text.toLowerCase();
        if (text === 'mixed' || text === 'upright' || text === 'sideways')
            return text;
        return inherited ? inherited.orientation : 'mixed';
    }
    function baseDirection(writingMode, direction) {
        if (writingMode === 'horizontal-tb') {
            return direction === 'rtl' ? { x: -1, y: 0 } : { x: 1, y: 0 };
        }
        if (writingMode === 'sideways-lr')
            return { x: 0, y: -1 };
        return { x: 0, y: 1 };
    }
    function isWideChar(code) {
        return (code >= 0x2e80 && code <= 0x30ff) ||
            (code >= 0x3400 && code <= 0x4dbf) ||
            (code >= 0x4e00 && code <= 0x9fff) ||
            (code >= 0xac00 && code <= 0xd7af) ||
            (code >= 0xf900 && code <= 0xfaff) ||
            (code >= 0xff00 && code <= 0xffef);
    }
    function orientationRotationFor(character, ctx) {
        var mode = ctx.writingMode;
        if (mode === 'horizontal-tb')
            return 0;
        if (mode === 'sideways-rl')
            return 90;
        if (mode === 'sideways-lr')
            return -90;
        if (ctx.orientation === 'sideways')
            return 90;
        if (ctx.orientation === 'upright')
            return 0;
        return isWideChar(character.charCodeAt(0)) ? 0 : 90;
    }
    function pathRotationDelta(character, ctx) {
        var mode = ctx.writingMode;
        if (mode === 'sideways-lr')
            return 180;
        if (mode === 'sideways-rl' || mode === 'horizontal-tb')
            return 0;
        if (isWideChar(character.charCodeAt(0)) && ctx.orientation === 'mixed')
            return -90;
        return 0;
    }
    function isCombiningMark(code) {
        return (code >= 0x0300 && code <= 0x036f) ||
            (code >= 0x1ab0 && code <= 0x1aff) ||
            (code >= 0x1dc0 && code <= 0x1dff) ||
            (code >= 0x20d0 && code <= 0x20ff) ||
            (code >= 0xfe20 && code <= 0xfe2f) ||
            (code >= 0xfe00 && code <= 0xfe0f) ||
            code === 0x200c || code === 0x200d;
    }
    function isDependentVowel(code) {
        if (code < 0x0900 || code > 0x0dff)
            return false;
        if (code >= 0x093e && code <= 0x094d)
            return true;
        if (code >= 0x094e && code <= 0x094f)
            return true;
        if (code >= 0x0951 && code <= 0x0957)
            return true;
        if (code >= 0x0962 && code <= 0x0963)
            return true;
        if (code >= 0x09be && code <= 0x09cd)
            return true;
        if (code >= 0x0a3e && code <= 0x0a4d)
            return true;
        if (code >= 0x0abe && code <= 0x0acd)
            return true;
        if (code >= 0x0b3e && code <= 0x0b4d)
            return true;
        if (code >= 0x0bbe && code <= 0x0bcd)
            return true;
        if (code >= 0x0c3e && code <= 0x0c4d)
            return true;
        if (code >= 0x0cbe && code <= 0x0ccd)
            return true;
        if (code >= 0x0d3e && code <= 0x0d4d)
            return true;
        return false;
    }
    function glyphWidth(font, character) {
        if (font.ahem)
            return font.size;
        if (font.lato && LATO !== null)
            return LATO.advance(character) * font.size;
        var code = character.charCodeAt(0);
        if (code > 0x02ff)
            return font.size * 0.55;
        if ('ijlI1.,;:!|\'`'.indexOf(character) !== -1)
            return font.size * 0.28;
        if ('frt()-[]"'.indexOf(character) !== -1)
            return font.size * 0.34;
        if ('mwMW'.indexOf(character) !== -1)
            return font.size * 0.86;
        if (character === ' ')
            return font.size * 0.28;
        return font.size * 0.55;
    }
    function textClusters(text, font) {
        var clusters = [];
        var shaping = !font.ahem && font.letterSpacing === 0;
        var latoLigatures = shaping && font.ligatures !== false && font.lato && LATO !== null;
        var legacyLigatures = shaping && font.ligatures !== false && !font.lato;
        var index = 0;
        while (index < text.length) {
            var start = index;
            var character = text.charAt(index);
            if (latoLigatures) {
                var latoMatch = null;
                var candidates = ['ffi', 'ffl', 'ff', 'fi', 'fl'];
                for (var candidate = 0; candidate < candidates.length; candidate++) {
                    var piece = candidates[candidate];
                    if (text.substr(index, piece.length) === piece) {
                        var ligatureWidth = LATO.ligature(piece);
                        if (ligatureWidth !== undefined) {
                            latoMatch = { length: piece.length, width: ligatureWidth };
                            break;
                        }
                    }
                }
                if (latoMatch !== null) {
                    clusters.push({ start: start, end: start + latoMatch.length,
                        advance: latoMatch.width * font.size });
                    index += latoMatch.length;
                    continue;
                }
            }
            else if (legacyLigatures) {
                var three = text.substr(index, 3);
                var two = text.substr(index, 2);
                if (three === 'ffi' || three === 'ffl') {
                    var threeSum = glyphWidth(font, three.charAt(0)) +
                        glyphWidth(font, three.charAt(1)) + glyphWidth(font, three.charAt(2));
                    clusters.push({ start: start, end: start + 3, advance: threeSum * 0.72 });
                    index += 3;
                    continue;
                }
                if (two === 'fi' || two === 'fl' || two === 'ff') {
                    var twoSum = glyphWidth(font, two.charAt(0)) + glyphWidth(font, two.charAt(1));
                    clusters.push({ start: start, end: start + 2, advance: twoSum * 0.72 });
                    index += 2;
                    continue;
                }
            }
            index++;
            while (index < text.length) {
                var nextCode = text.charCodeAt(index);
                if (isCombiningMark(nextCode) || isDependentVowel(nextCode)) {
                    index++;
                    continue;
                }
                break;
            }
            clusters.push({ start: start, end: index, advance: glyphWidth(font, character) });
        }
        if (shaping && font.kerning !== false && font.lato && LATO !== null) {
            for (var k = 0; k + 1 < clusters.length; k++) {
                var left = text.charAt(clusters[k].end - 1);
                var right = text.charAt(clusters[k + 1].start);
                clusters[k].advance += LATO.kerning(left, right) * font.size;
            }
        }
        return clusters;
    }
    function isRtlCharacter(character) {
        var code = character.charCodeAt(0);
        return (code >= 0x0590 && code <= 0x05ff) ||
            (code >= 0x0600 && code <= 0x08ff) ||
            (code >= 0xfb1d && code <= 0xfdff) ||
            (code >= 0xfe70 && code <= 0xfeff);
    }
    function bidiVisualOrder(clusters, text, rtl) {
        var count = clusters.length;
        var order = [];
        for (var i = 0; i < count; i++)
            order.push(i);
        if (count <= 1)
            return order;
        var classes = [];
        for (var c = 0; c < count; c++) {
            var ch = clusters[c].character !== undefined
                ? clusters[c].character : text.charAt(clusters[c].start);
            if (isRtlCharacter(ch))
                classes.push(1);
            else if (/[A-Za-z0-9\u00c0-\u02ff]/.test(ch))
                classes.push(2);
            else
                classes.push(0);
        }
        var base = rtl ? 1 : 2;
        var index = 0;
        while (index < count) {
            if (classes[index] !== 0) {
                index++;
                continue;
            }
            var start = index;
            while (index < count && classes[index] === 0)
                index++;
            var end = index;
            var before = null, after = null;
            for (var p = start - 1; p >= 0; p--) {
                if (classes[p] !== 0) {
                    before = classes[p];
                    break;
                }
            }
            for (var q = end; q < count; q++) {
                if (classes[q] !== 0) {
                    after = classes[q];
                    break;
                }
            }
            var resolved = before !== null && after !== null && before === after
                ? before : base;
            for (var r = start; r < end; r++)
                classes[r] = resolved;
        }
        function levelOf(value) {
            if (value === 1)
                return 1;
            if (rtl)
                return 2;
            return 0;
        }
        var levels = [];
        var highest = 0;
        for (var l = 0; l < count; l++) {
            var level = levelOf(classes[l]);
            levels.push(level);
            if (level > highest)
                highest = level;
        }
        for (var level = highest; level >= 1; level--) {
            var pos = 0;
            while (pos < count) {
                if (levels[order[pos]] >= level) {
                    var begin = pos;
                    while (pos < count && levels[order[pos]] >= level)
                        pos++;
                    for (var a = begin, b = pos - 1; a < b; a++, b--) {
                        var swap = order[a];
                        order[a] = order[b];
                        order[b] = swap;
                    }
                }
                else {
                    pos++;
                }
            }
        }
        return order;
    }
    function assignVisualPositions(clusters, text, rtl, lineLeft) {
        var order = bidiVisualOrder(clusters, text, rtl);
        var cursor = lineLeft;
        for (var o = 0; o < order.length; o++) {
            var cluster = clusters[order[o]];
            var advance = cluster.advance;
            var character = cluster.character !== undefined
                ? cluster.character : text.charAt(cluster.start);
            var charRtl = isRtlCharacter(character);
            cluster.visualStart = charRtl ? cursor + advance : cursor;
            cluster.visualEnd = charRtl ? cursor : cursor + advance;
            cluster.visualLeft = cursor;
            cursor += advance + (cluster.spacing || 0);
        }
    }
    function htmlDirection(element) {
        var attribute = element.getAttribute && element.getAttribute('dir');
        if (attribute !== null && attribute !== undefined && String(attribute).trim() !== '') {
            return String(attribute).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
        }
        if (typeof element.dir === 'string' && element.dir !== '') {
            return element.dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
        }
        var value = computedStyleValue(element, 'direction') || styleValue(element, 'direction');
        return value !== null && String(value).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    }
    var HTML_LAYOUT_CACHE = new WeakMap();
    var TEXT_LAYOUT_CACHE = new WeakMap();
    var LAYOUT_ATTRIBUTES = ['class', 'style', 'dir', 'direction', 'x', 'y', 'dx', 'dy',
        'rotate', 'text-anchor', 'textLength', 'lengthAdjust', 'writing-mode',
        'dominant-baseline', 'text-orientation', 'startOffset', 'href', 'path',
        'letter-spacing', 'display'];
    function elementSignaturePart(element) {
        var out = '<' + (element.localName || '');
        if (typeof element.getAttribute === 'function') {
            for (var a = 0; a < LAYOUT_ATTRIBUTES.length; a++) {
                var name = LAYOUT_ATTRIBUTES[a];
                var value = typeof API.attributeText === 'function'
                    ? API.attributeText(element, name) : element.getAttribute(name);
                if (value !== null && value !== undefined)
                    out += ' ' + name + '=' + value;
            }
        }
        return out;
    }
    function htmlLayoutSignatureOf(element) {
        var out = '';
        var ancestor = element.parentNode;
        var depth = 0;
        while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 2) {
            if (typeof ancestor.getAttribute === 'function') {
                out += (ancestor.getAttribute('class') || '') + '\u0001' +
                    (ancestor.getAttribute('style') || '') + '\u0001' +
                    (ancestor.getAttribute('dir') || '') + '\u0001' +
                    (ancestor.getAttribute('direction') || '') + '\u0002';
            }
            ancestor = ancestor.parentNode;
            depth++;
        }
        function walk(node) {
            if (node.nodeType === 3) {
                out += '|' + String(node.data === undefined ? node.textContent : node.data);
                return;
            }
            if (node.nodeType !== 1)
                return;
            if (typeof node.getAttribute === 'function') {
                out += '<' + (node.localName || '') + '\u0001' +
                    (node.getAttribute('class') || '') + '\u0001' +
                    (node.getAttribute('style') || '') + '\u0001' +
                    (node.getAttribute('dir') || '') + '\u0001' +
                    (node.getAttribute('direction') || '');
            }
            var children = node.childNodes;
            if (children !== null && children !== undefined) {
                for (var c = 0; c < children.length; c++)
                    walk(children[c]);
            }
            out += '>';
        }
        walk(element);
        return out;
    }
    function textLayoutSignatureOf(element) {
        var out = '';
        var ancestor = element.parentNode;
        var depth = 0;
        while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 8) {
            if (typeof ancestor.getAttribute === 'function') {
                out += (ancestor.getAttribute('class') || '') + '\u0001' +
                    (ancestor.getAttribute('style') || '') + '\u0001' +
                    (ancestor.getAttribute('direction') || '') + '\u0001' +
                    (ancestor.getAttribute('writing-mode') || '') + '\u0002';
            }
            ancestor = ancestor.parentNode;
            depth++;
        }
        function walk(node) {
            if (node.nodeType === 3) {
                out += '|' + String(node.data === undefined ? node.textContent : node.data);
                return;
            }
            if (node.nodeType !== 1)
                return;
            out += elementSignaturePart(node);
            if (node.localName === 'textPath') {
                var href = typeof API.attributeText === 'function'
                    ? API.attributeText(node, 'href') : node.getAttribute('href');
                if (href === null || href === undefined) {
                    try {
                        href = node.getAttributeNS(XLINK_NS, 'href');
                    }
                    catch (error) {
                        href = null;
                    }
                    if (href === null || href === undefined)
                        href = node.getAttribute('xlink:href');
                }
                if (href !== null && href !== undefined) {
                    var link = String(href).trim();
                    if (link.charAt(0) === '#') {
                        var target = resolveElementById(node, link.slice(1));
                        if (target !== null && typeof target.getAttribute === 'function') {
                            var targetAttrs = ['d', 'transform'];
                            for (var ta = 0; ta < targetAttrs.length; ta++) {
                                var targetValue = typeof API.attributeText === 'function'
                                    ? API.attributeText(target, targetAttrs[ta])
                                    : target.getAttribute(targetAttrs[ta]);
                                if (targetValue !== null && targetValue !== undefined) {
                                    out += ' ' + targetAttrs[ta] + '=' + targetValue;
                                }
                            }
                        }
                    }
                }
            }
            var children = node.childNodes;
            if (children !== null && children !== undefined) {
                for (var c = 0; c < children.length; c++)
                    walk(children[c]);
            }
            out += '>';
        }
        walk(element);
        return out;
    }
    function htmlTextLayout(element) {
        var signature = htmlLayoutSignatureOf(element);
        var cached = HTML_LAYOUT_CACHE.get(element);
        if (cached !== undefined && cached.signature === signature)
            return cached.layout;
        var font = inheritedFont(element);
        var text = String(element.textContent === null || element.textContent === undefined
            ? '' : element.textContent);
        var clusters = textClusters(text, font);
        for (var i = 0; i < clusters.length; i++) {
            var cluster = clusters[i];
            cluster.character = text.charAt(cluster.start);
            cluster.spacing = font.letterSpacing +
                (cluster.character === ' ' ? font.wordSpacing : 0);
        }
        var total = 0;
        for (var t = 0; t < clusters.length; t++)
            total += clusters[t].advance + clusters[t].spacing;
        var baseRtl = htmlDirection(element) === 'rtl';
        var order = bidiVisualOrder(clusters, text, baseRtl);
        var cursor = 0;
        var cells = new Array(text.length);
        for (var o = 0; o < order.length; o++) {
            var current = clusters[order[o]];
            var left = cursor;
            for (var ci = current.start; ci < current.end; ci++) {
                cells[ci] = { left: left, width: ci === current.start ? current.advance : 0 };
            }
            cursor += current.advance + current.spacing;
        }
        var layout = { width: total, height: font.size, font: font, cells: cells };
        HTML_LAYOUT_CACHE.set(element, { signature: signature, layout: layout });
        return layout;
    }
    function collectTextContent(element) {
        var out = '';
        function walk(node) {
            if (node === null || node === undefined)
                return;
            if (node.nodeType === 3) {
                out += normalizeTextNode(node.parentNode, node);
                return;
            }
            if (node.nodeType !== 1 && node.nodeType !== 11)
                return;
            if (node.nodeType === 1 && SKIP_CHARS[String(node.localName)] === true)
                return;
            var children = node.childNodes;
            if (children !== null && children !== undefined) {
                for (var index = 0; index < children.length; index++)
                    walk(children[index]);
            }
        }
        walk(element);
        return out;
    }
    var SKIP_CHARS = { desc: true, title: true, metadata: true };
    function normalizeTextNode(element, node) {
        var content = node.textContent;
        if (content === null || content === undefined)
            return '';
        var text = String(content).replace(/[\t\n\r ]+/g, ' ');
        var parent = node.parentNode;
        if (parent !== null && parent !== undefined) {
            var siblings = parent.childNodes;
            var hasBefore = false, hasAfter = false;
            for (var i = 0; i < siblings.length; i++) {
                var sibling = siblings[i];
                if (sibling === node)
                    continue;
                if (sibling.nodeType === 3) {
                    if (String(sibling.data === undefined ? sibling.textContent : sibling.data) !== '') {
                        if (i < indexOfNode(siblings, node))
                            hasBefore = true;
                        else
                            hasAfter = true;
                    }
                }
                else if (sibling.nodeType === 1 && SKIP_CHARS[String(sibling.localName)] !== true) {
                    if (i < indexOfNode(siblings, node))
                        hasBefore = true;
                    else
                        hasAfter = true;
                }
            }
            if (!hasBefore)
                text = text.replace(/^ +/, '');
            if (!hasAfter)
                text = text.replace(/ +$/, '');
        }
        return text;
    }
    function indexOfNode(list, node) {
        for (var i = 0; i < list.length; i++)
            if (list[i] === node)
                return i;
        return -1;
    }
    function layoutPathChildren(parent, fontContext, pathContext, runs, ctx, rotateList, counter) {
        var font = fontOf(parent, fontContext.font);
        var children = parent.childNodes;
        if (children === null || children === undefined)
            return;
        for (var index = 0; index < children.length; index++) {
            var node = children[index];
            if (node.nodeType === 3) {
                var text = normalizeTextNode(parent, node);
                if (text === '')
                    continue;
                var ascent = font.size * 0.8;
                var descent = font.size * 0.2;
                var chars = [];
                var run = { node: node, text: text, element: parent, chars: chars,
                    font: font, onPath: true };
                for (var c = 0; c < text.length; c++) {
                    var distance = pathContext.distance;
                    var glyphAdvance = pathContext.advances !== undefined &&
                        counter.index < pathContext.advances.length
                        ? pathContext.advances[counter.index]
                        : (pathContext.glyphAdvance !== undefined
                            ? pathContext.glyphAdvance : pathContext.advance);
                    var start = geometryPointAt(pathContext.geometry, distance);
                    var end = geometryPointAt(pathContext.geometry, distance + glyphAdvance);
                    if (start === null)
                        start = { x: 0, y: 0 };
                    if (end === null)
                        end = start;
                    if (pathContext.total <= 0)
                        end = start;
                    var pathAngle = pathContext.total > 0
                        ? geometryRotationAt(pathContext.geometry, distance) : 0;
                    var rotateValue = rotateList !== null && counter.index < rotateList.length
                        ? rotateList[counter.index] : 0;
                    var rotation = pathAngle + rotateValue +
                        pathRotationDelta(text.charAt(c), ctx);
                    counter.index++;
                    var box = glyphBox(start, end, rotation, ascent, descent);
                    var pathSpacing = spacingAfter(parent, text.charAt(c), font);
                    var step = glyphAdvance + pathSpacing + (pathContext.gap || 0);
                    chars.push({ char: text.charAt(c), x: start.x, y: start.y,
                        endX: end.x, endY: end.y, rotation: rotation,
                        advance: glyphAdvance, length: step,
                        box: box, run: run });
                    pathContext.distance += step;
                }
                runs.push(run);
            }
            else if (node.nodeType === 1 && node.namespaceURI === SVG_NS) {
                layoutPathChildren(node, { font: font }, pathContext, runs, ctx, rotateList, counter);
            }
        }
    }
    function applyTextLength(clusters, ctx, state, rawLength, rawAdjust) {
        if (clusters.length === 0)
            return;
        var natural = 0;
        for (var index = 0; index < clusters.length; index++)
            natural += clusters[index].advance;
        if (!(natural > 0))
            return;
        var target = parseNumberText(String(rawLength).trim(), natural);
        if (target === null || !(target >= 0))
            return;
        var glyphs = String(rawAdjust || '').trim() === 'spacingAndGlyphs';
        var directionVector = baseDirection(ctx.writingMode, ctx.direction);
        if (glyphs) {
            var scale = target / natural;
            var offset = 0;
            for (var g = 0; g < clusters.length; g++) {
                var cluster = clusters[g];
                var shift = offset * (scale - 1);
                cluster.x = cluster.x + directionVector.x * shift;
                cluster.y = cluster.y + directionVector.y * shift;
                offset += cluster.advance;
                cluster.advance *= scale;
            }
        }
        else if (clusters.length > 1) {
            var gap = (target - natural) / (clusters.length - 1);
            var moved = 0;
            for (var s = 0; s < clusters.length; s++) {
                if (s > 0)
                    moved += gap;
                clusters[s].x = clusters[s].x + directionVector.x * moved;
                clusters[s].y = clusters[s].y + directionVector.y * moved;
            }
        }
        var delta = target - natural;
        state.x += directionVector.x * delta;
        state.y += directionVector.y * delta;
    }
    function layoutChildren(element, parentCtx, state, runs) {
        var font = fontOf(element, parentCtx ? parentCtx.font : null);
        var ctx = {
            font: font,
            writingMode: writingModeOf(element, parentCtx),
            direction: directionOf(element, parentCtx),
            orientation: orientationOf(element, parentCtx)
        };
        var fontSize = font.size;
        var lists = {
            x: numberList(element, 'x', fontSize),
            y: numberList(element, 'y', fontSize),
            dx: numberList(element, 'dx', fontSize),
            dy: numberList(element, 'dy', fontSize),
            rotate: numberList(element, 'rotate', fontSize)
        };
        if (lists.x !== null)
            state.x = lists.x[0];
        if (lists.y !== null)
            state.y = lists.y[0];
        var localChars = 0;
        var clusters = [];
        var children = element.childNodes;
        if (children !== null && children !== undefined) {
            for (var index = 0; index < children.length; index++) {
                var node = children[index];
                if (node.nodeType === 3) {
                    var text = normalizeTextNode(element, node);
                    if (text === '')
                        continue;
                    var groups = textClusters(text, font);
                    var run = { node: node, text: text, element: element, font: font, chars: [], onPath: false };
                    for (var g = 0; g < groups.length; g++) {
                        var cluster = groups[g];
                        var ci = localChars + cluster.start;
                        if (lists.x !== null && ci < lists.x.length)
                            state.x = lists.x[ci];
                        if (lists.y !== null && ci < lists.y.length)
                            state.y = lists.y[ci];
                        if (lists.dx !== null && ci < lists.dx.length)
                            state.x += lists.dx[ci];
                        if (lists.dy !== null && ci < lists.dy.length)
                            state.y += lists.dy[ci];
                        var rotation = lists.rotate !== null && ci < lists.rotate.length
                            ? lists.rotate[ci] : 0;
                        cluster.x = state.x;
                        cluster.y = state.y;
                        cluster.character = text.charAt(cluster.start);
                        cluster.rotation = rotation;
                        cluster.orientationRotation = orientationRotationFor(text.charAt(cluster.start), ctx);
                        cluster.spacing = spacingAfter(element, text.charAt(cluster.start), font);
                        cluster.element = element;
                        cluster.font = font;
                        cluster.writingMode = ctx.writingMode;
                        cluster.direction = ctx.direction;
                        cluster.orientation = ctx.orientation;
                        cluster.run = run;
                        var directionVector = baseDirection(ctx.writingMode, ctx.direction);
                        var step = cluster.advance + cluster.spacing;
                        state.x += directionVector.x * step;
                        state.y += directionVector.y * step;
                        for (var inside = cluster.start + 1; inside < cluster.end; inside++) {
                            var innerIndex = localChars + inside;
                            if (lists.dx !== null && innerIndex < lists.dx.length)
                                state.x += lists.dx[innerIndex];
                            if (lists.dy !== null && innerIndex < lists.dy.length)
                                state.y += lists.dy[innerIndex];
                        }
                        clusters.push(cluster);
                        run.chars.push(cluster);
                    }
                    localChars += text.length;
                    runs.push(run);
                }
                else if (node.nodeType === 1 && node.namespaceURI === SVG_NS) {
                    if (node.localName === 'textPath') {
                        var geometry = resolveTextPathGeometry(node);
                        var total = geometry === null || !API.geometryTotal ? 0 : API.geometryTotal(geometry);
                        var startRaw = attributeValue(node, 'startOffset');
                        var startOffset = 0;
                        if (startRaw !== null && startRaw !== undefined && String(startRaw).trim() !== '') {
                            var offsetText = String(startRaw).trim();
                            var parsedOffset = parseNumberText(offsetText, total);
                            if (parsedOffset !== null) {
                                if (offsetText.charAt(offsetText.length - 1) !== '%') {
                                    var declaredLength = geometry !== null && geometry !== undefined
                                        ? geometry.declaredPathLength : undefined;
                                    if (declaredLength > 0) {
                                        parsedOffset = parsedOffset * total / declaredLength;
                                    }
                                    else if (declaredLength === 0 && parsedOffset !== 0) {
                                        parsedOffset = total;
                                    }
                                }
                                startOffset = parsedOffset;
                            }
                        }
                        var pathFont = fontOf(node, font);
                        var pathText = collectTextContent(node);
                        var charCount = pathText.length;
                        var naturalAdvance = pathFont.advance;
                        var shaped = textClusters(pathText, pathFont);
                        var advances = [];
                        for (var pc = 0; pc < charCount; pc++)
                            advances.push(0);
                        for (var sc = 0; sc < shaped.length; sc++) {
                            advances[shaped[sc].start] += shaped[sc].advance;
                        }
                        var naturalWidth = 0;
                        for (var pw = 0; pw < advances.length; pw++)
                            naturalWidth += advances[pw];
                        var textLengthRaw = attributeValue(node, 'textLength');
                        var textLength = textLengthRaw === null || textLengthRaw === undefined
                            ? null : parseNumberText(String(textLengthRaw).trim(), naturalWidth);
                        var hasTextLength = textLength !== null && textLength >= 0;
                        var adjust = String(attributeValue(node, 'lengthAdjust') || 'spacing').trim();
                        var gap = 0;
                        var renderedWidth = naturalWidth;
                        if (hasTextLength) {
                            if (adjust === 'spacingAndGlyphs') {
                                var scale = naturalWidth > 0 ? textLength / naturalWidth : 1;
                                for (var ps = 0; ps < advances.length; ps++)
                                    advances[ps] *= scale;
                                renderedWidth = textLength;
                            }
                            else if (charCount > 1) {
                                gap = (textLength - naturalWidth) / (charCount - 1);
                                renderedWidth = textLength;
                            }
                        }
                        var anchor = inheritedAttribute(node, 'text-anchor', 'start');
                        var rtl = ctx.direction === 'rtl';
                        if (anchor === 'middle')
                            startOffset -= renderedWidth / 2;
                        else if (anchor === 'start') {
                            if (rtl)
                                startOffset -= renderedWidth;
                        }
                        else if (anchor === 'end') {
                            if (!rtl)
                                startOffset -= renderedWidth;
                        }
                        var pathContext = { geometry: geometry, total: total, distance: startOffset,
                            advance: naturalAdvance, advances: advances, gap: gap };
                        layoutPathChildren(node, { font: pathFont }, pathContext, runs, ctx, lists.rotate, { index: localChars });
                        localChars += charCount;
                    }
                    else {
                        var childClusters = layoutChildren(node, ctx, state, runs);
                        clusters = clusters.concat(childClusters);
                        for (var cc = 0; cc < childClusters.length; cc++) {
                            localChars += childClusters[cc].end - childClusters[cc].start;
                        }
                    }
                }
            }
        }
        if (element.localName !== 'textPath') {
            var lengthRaw = attributeValue(element, 'textLength');
            if (lengthRaw !== null && lengthRaw !== undefined && String(lengthRaw).trim() !== '') {
                applyTextLength(clusters, ctx, state, lengthRaw, attributeValue(element, 'lengthAdjust'));
            }
        }
        return clusters;
    }
    function finalizeCluster(cluster) {
        var font = cluster.font;
        if (cluster.writingMode === 'horizontal-tb' &&
            cluster.visualStart !== undefined && !(cluster.rotation)) {
            cluster.x = cluster.visualStart;
            cluster.endX = cluster.visualEnd;
            cluster.endY = cluster.y;
            var bidiShift = baselineOffset(cluster.element, font);
            cluster.box = {
                x: Math.min(cluster.x, cluster.endX),
                y: cluster.y + bidiShift - font.size * 0.8,
                width: cluster.advance,
                height: font.size
            };
            return;
        }
        var base = baseDirection(cluster.writingMode, cluster.direction);
        var radians = (cluster.rotation || 0) * Math.PI / 180;
        var cos = Math.cos(radians), sin = Math.sin(radians);
        var dirX = base.x * cos - base.y * sin;
        var dirY = base.x * sin + base.y * cos;
        cluster.endX = cluster.x + dirX * cluster.advance;
        cluster.endY = cluster.y + dirY * cluster.advance;
        var ascent = font.size * 0.8;
        var descent = font.size * 0.2;
        if (cluster.rotation) {
            var angle = Math.atan2(dirY, dirX) * 180 / Math.PI;
            cluster.box = glyphBox({ x: cluster.x, y: cluster.y }, { x: cluster.endX, y: cluster.endY }, angle, ascent, descent);
            return;
        }
        var shift = baselineOffset(cluster.element, font);
        if (cluster.writingMode === 'horizontal-tb') {
            cluster.box = {
                x: Math.min(cluster.x, cluster.endX),
                y: cluster.y + shift - ascent,
                width: cluster.advance,
                height: ascent + descent
            };
        }
        else {
            cluster.box = {
                x: cluster.x,
                y: Math.min(cluster.y, cluster.endY),
                width: font.size,
                height: cluster.advance
            };
        }
    }
    function finalizeRuns(runs) {
        for (var r = 0; r < runs.length; r++) {
            var run = runs[r];
            if (run.onPath)
                continue;
            var chars = [];
            var text = run.text;
            for (var g = 0; g < run.chars.length; g++) {
                var cluster = run.chars[g];
                finalizeCluster(cluster);
                for (var ci = cluster.start; ci < cluster.end; ci++) {
                    chars.push({ char: text.charAt(ci),
                        x: cluster.x, y: cluster.y,
                        endX: cluster.endX, endY: cluster.endY,
                        rotation: (cluster.orientationRotation || 0) + (cluster.rotation || 0),
                        advance: cluster.advance,
                        length: ci === cluster.start
                            ? cluster.advance + (cluster.spacing || 0) : 0,
                        box: cluster.box,
                        run: run });
                }
            }
            run.chars = chars;
        }
    }
    function textAnchorOf(element) {
        var value = computedStyleValue(element, 'text-anchor') ||
            styleValue(element, 'text-anchor') || inheritedAttribute(element, 'text-anchor', 'start');
        return String(value || 'start').trim().toLowerCase();
    }
    function finishTextLayout(root, clusters) {
        if (clusters.length === 0)
            return;
        var total = 0;
        var anyRtl = false;
        var horizontal = true;
        for (var i = 0; i < clusters.length; i++) {
            total += clusters[i].advance + (clusters[i].spacing || 0);
            var character = clusters[i].character !== undefined
                ? clusters[i].character : '';
            if (isRtlCharacter(character))
                anyRtl = true;
            if (clusters[i].writingMode !== 'horizontal-tb')
                horizontal = false;
        }
        if (!horizontal)
            return;
        var baseRtl = directionOf(root, null) === 'rtl';
        var anchor = textAnchorOf(root);
        var shift = 0;
        if (anchor === 'middle')
            shift = baseRtl ? total / 2 : -total / 2;
        else if (anchor === 'end')
            shift = baseRtl ? total : -total;
        if (baseRtl || anyRtl) {
            var firstX = clusters[0].x;
            var lineLeft = baseRtl ? firstX - total : firstX;
            var synthetic = '';
            for (var c = 0; c < clusters.length; c++) {
                synthetic += clusters[c].character !== undefined
                    ? clusters[c].character : ' ';
            }
            assignVisualPositions(clusters, synthetic, baseRtl, lineLeft);
            for (var b = 0; b < clusters.length; b++) {
                clusters[b].visualStart = clusters[b].visualStart + shift;
                clusters[b].visualEnd = clusters[b].visualEnd + shift;
                clusters[b].visualLeft = clusters[b].visualLeft + shift;
            }
        }
        else if (shift !== 0) {
            for (var s = 0; s < clusters.length; s++)
                clusters[s].x = clusters[s].x + shift;
        }
    }
    function buildTextLayout(element) {
        var root = element;
        if (element.localName !== 'text') {
            var ancestor = element.parentNode;
            while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1) {
                if (ancestor.localName === 'text') {
                    root = ancestor;
                    break;
                }
                ancestor = ancestor.parentNode;
            }
        }
        var signature = textLayoutSignatureOf(root);
        var cached = TEXT_LAYOUT_CACHE.get(root);
        if (cached !== undefined && cached.signature === signature)
            return cached.layout;
        var runs = [];
        var state = { x: 0, y: 0 };
        var clusters = layoutChildren(root, null, state, runs);
        finishTextLayout(root, clusters);
        finalizeRuns(runs);
        var layout = { root: root, runs: runs };
        TEXT_LAYOUT_CACHE.set(root, { signature: signature, layout: layout });
        return layout;
    }
    function runsFor(element) {
        var layout = buildTextLayout(element);
        var selected = [];
        for (var index = 0; index < layout.runs.length; index++) {
            var run = layout.runs[index];
            if (isInside(run.node, element) || isInside(run.element, element)) {
                selected.push(run);
            }
        }
        return { layout: layout, runs: selected };
    }
    function textBox(element) {
        var selected = runsFor(element).runs;
        var result = null;
        for (var index = 0; index < selected.length; index++) {
            var chars = selected[index].chars;
            for (var c = 0; c < chars.length; c++) {
                result = unionBox(result, chars[c].box);
            }
        }
        return result;
    }
    function textChars(element) {
        var selected = runsFor(element).runs;
        var chars = [];
        for (var index = 0; index < selected.length; index++) {
            for (var c = 0; c < selected[index].chars.length; c++) {
                chars.push(selected[index].chars[c]);
            }
        }
        return chars;
    }
    function htmlTextRangeRect(startNode, startOffset, endNode, endOffset) {
        var parent = startNode.parentElement || startNode.parentNode;
        if (!parent || parent.nodeType !== 1 || parent.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
            return null;
        }
        if (startNode === endNode) {
            var layout = htmlTextLayout(parent);
            var text = String(startNode.data === undefined ? startNode.textContent : startNode.data);
            var baseOffset = 0;
            if (String(parent.textContent || '') !== text) {
                var siblings = parent.childNodes;
                var offset = 0;
                for (var s = 0; s < siblings.length; s++) {
                    if (siblings[s] === startNode)
                        break;
                    if (siblings[s].nodeType === 3) {
                        offset += String(siblings[s].data || siblings[s].textContent || '').length;
                    }
                }
                baseOffset = offset;
            }
            var start = Number(startOffset) || 0;
            var end = Number(endOffset) || 0;
            if (start > end) {
                var swap = start;
                start = end;
                end = swap;
            }
            var minLeft = Infinity, maxRight = -Infinity;
            for (var index = start; index < end; index++) {
                var cell = layout.cells[baseOffset + index];
                if (cell === undefined)
                    continue;
                if (cell.left < minLeft)
                    minLeft = cell.left;
                if (cell.left + cell.width > maxRight)
                    maxRight = cell.left + cell.width;
            }
            if (minLeft === Infinity) {
                minLeft = 0;
                maxRight = 0;
            }
            var rect = typeof parent.getBoundingClientRect === 'function'
                ? parent.getBoundingClientRect() : null;
            return {
                x: (rect ? rect.x : 0) + minLeft,
                y: rect ? rect.y : 0,
                width: maxRight - minLeft,
                height: rect && rect.height > 0 ? rect.height : layout.height
            };
        }
        var font = inheritedFont(parent);
        function measure(node, from, to) {
            var text = String(node.data === undefined ? node.textContent : node.data);
            var width = 0;
            var clusters = textClusters(text, font);
            for (var index = 0; index < clusters.length; index++) {
                var cluster = clusters[index];
                if (cluster.end <= from || cluster.start >= to)
                    continue;
                var ratio = 1;
                if (cluster.start < from || cluster.end > to) {
                    ratio = Math.max(0, Math.min(cluster.end, to) - Math.max(cluster.start, from)) /
                        (cluster.end - cluster.start);
                }
                width += cluster.advance * ratio;
            }
            return width;
        }
        var startOffsetNumber = Number(startOffset) || 0;
        var endOffsetNumber = Number(endOffset) || 0;
        var width = 0;
        width += measure(startNode, startOffsetNumber, String(startNode.data || '').length);
        width += measure(endNode, 0, endOffsetNumber);
        var parentRect = typeof parent.getBoundingClientRect === 'function'
            ? parent.getBoundingClientRect() : null;
        return {
            x: parentRect ? parentRect.x : 0,
            y: parentRect ? parentRect.y : 0,
            width: width,
            height: parentRect && parentRect.height > 0 ? parentRect.height : font.size
        };
    }
    globalThis.__zipSvgHtmlTextLayout = htmlTextLayout;
    globalThis.__zipSvgHtmlInlineWidth = function (element) {
        return htmlTextLayout(element).width;
    };
    function rangeClientRect(startNode, startOffset, endNode, endOffset) {
        if (!startNode || !endNode || startNode.nodeType !== 3 || endNode.nodeType !== 3)
            return null;
        var textElement = startNode.parentNode;
        while (textElement && textElement.nodeType === 1 && textElement.localName !== 'text') {
            textElement = textElement.parentNode;
        }
        if (!textElement || textElement.nodeType !== 1) {
            return htmlTextRangeRect(startNode, startOffset, endNode, endOffset);
        }
        var layout = buildTextLayout(textElement);
        var startIndex = -1, endIndex = -1;
        for (var index = 0; index < layout.runs.length; index++) {
            if (layout.runs[index].node === startNode)
                startIndex = index;
            if (layout.runs[index].node === endNode)
                endIndex = index;
        }
        if (startIndex < 0 || endIndex < 0 || endIndex < startIndex)
            return null;
        var result = null;
        for (var r = startIndex; r <= endIndex; r++) {
            var run = layout.runs[r];
            var from = r === startIndex ? Number(startOffset) || 0 : 0;
            var to = r === endIndex ? Number(endOffset) || 0 : run.text.length;
            if (from < 0)
                from = 0;
            if (to > run.text.length)
                to = run.text.length;
            for (var c = from; c < to; c++) {
                result = unionBox(result, run.chars[c].box);
            }
        }
        if (result === null)
            return null;
        if (typeof textElement.getScreenCTM === 'function') {
            var matrix = textElement.getScreenCTM();
            if (matrix !== null && matrix !== undefined) {
                var points = [
                    [result.x, result.y],
                    [result.x + result.width, result.y],
                    [result.x, result.y + result.height],
                    [result.x + result.width, result.y + result.height]
                ];
                var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                for (var p = 0; p < points.length; p++) {
                    var x = matrix.a * points[p][0] + matrix.c * points[p][1] + matrix.e;
                    var y = matrix.b * points[p][0] + matrix.d * points[p][1] + matrix.f;
                    if (x < minX)
                        minX = x;
                    if (x > maxX)
                        maxX = x;
                    if (y < minY)
                        minY = y;
                    if (y > maxY)
                        maxY = y;
                }
                return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
            }
        }
        return { x: result.x, y: result.y, width: result.width, height: result.height };
    }
    var INTRINSIC_CACHE = new Map();
    function byteAt(text, index) {
        return text.charCodeAt(index) & 255;
    }
    function readU32(text, index) {
        return byteAt(text, index) * 0x1000000 + byteAt(text, index + 1) * 0x10000 +
            byteAt(text, index + 2) * 0x100 + byteAt(text, index + 3);
    }
    function decodeBase64(text) {
        var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
        var out = '';
        for (var index = 0; index < clean.length; index += 4) {
            var c0 = BASE64.indexOf(clean.charAt(index));
            var c1 = BASE64.indexOf(clean.charAt(index + 1));
            var c2 = clean.charAt(index + 2) === '=' ? -1 : BASE64.indexOf(clean.charAt(index + 2));
            var c3 = clean.charAt(index + 3) === '=' ? -1 : BASE64.indexOf(clean.charAt(index + 3));
            if (c0 < 0 || c1 < 0)
                break;
            out += String.fromCharCode((c0 << 2) | (c1 >> 4));
            if (c2 >= 0)
                out += String.fromCharCode(((c1 & 15) << 4) | (c2 >> 2));
            if (c2 >= 0 && c3 >= 0)
                out += String.fromCharCode(((c2 & 3) << 6) | c3);
        }
        return out;
    }
    function parsePng(text) {
        if (text.length < 24)
            return null;
        if (byteAt(text, 0) !== 137 || byteAt(text, 1) !== 80 ||
            byteAt(text, 2) !== 78 || byteAt(text, 3) !== 71)
            return null;
        var width = readU32(text, 16);
        var height = readU32(text, 20);
        if (!(width > 0) || !(height > 0))
            return null;
        return { width: width, height: height };
    }
    function parseGif(text) {
        if (text.length < 10)
            return null;
        if (byteAt(text, 0) !== 71 || byteAt(text, 1) !== 73 || byteAt(text, 2) !== 70)
            return null;
        var width = byteAt(text, 6) | (byteAt(text, 7) << 8);
        var height = byteAt(text, 8) | (byteAt(text, 9) << 8);
        if (!(width > 0) || !(height > 0))
            return null;
        return { width: width, height: height };
    }
    function parseSvg(text) {
        var tag = /<svg\b([^>]*)>/i.exec(text);
        if (tag === null)
            return null;
        var attrs = tag[1];
        function attribute(name) {
            var pattern = new RegExp('(^|\\s)' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
            var match = pattern.exec(attrs);
            return match === null ? null : match[2];
        }
        var width = parseNumberText(attribute('width'));
        var height = parseNumberText(attribute('height'));
        if (width !== null && height !== null && width > 0 && height > 0) {
            return { width: width, height: height };
        }
        var ratio = null;
        var viewBox = attribute('viewBox') || attribute('viewbox');
        if (viewBox !== null) {
            var parts = viewBox.replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
            if (parts.length === 4) {
                var vw = Number(parts[2]), vh = Number(parts[3]);
                if (vw > 0 && vh > 0)
                    ratio = vw / vh;
            }
        }
        var hasWidth = width !== null && width > 0;
        var hasHeight = height !== null && height > 0;
        if (hasWidth && hasHeight)
            return { width: width, height: height };
        if (hasWidth) {
            return { width: width, height: ratio === null ? 150 : width / ratio };
        }
        if (hasHeight) {
            return { width: ratio === null ? 300 : height * ratio, height: height };
        }
        if (ratio === null)
            return { width: 300, height: 150, noRatio: true };
        return { width: 300, height: 300 / ratio };
    }
    function parseImageBytes(text) {
        return parsePng(text) || parseGif(text) || parseSvg(text);
    }
    function resolvedUrl(element, href) {
        try {
            var doc = element.ownerDocument || globalThis.document;
            var base = doc && typeof doc.baseURI === 'string' ? doc.baseURI : '';
            if (base === '' && globalThis.location && typeof globalThis.location.href === 'string') {
                base = globalThis.location.href;
            }
            if (typeof globalThis.URL === 'function' && base !== '') {
                return new globalThis.URL(href, base).href;
            }
        }
        catch (error) { }
        return href;
    }
    function loadText(element, href, url) {
        if (/^data:/i.test(href)) {
            var comma = href.indexOf(',');
            if (comma < 0)
                return null;
            var meta = href.slice(5, comma);
            var data = href.slice(comma + 1);
            if (/;base64/i.test(meta)) {
                if (typeof globalThis.atob === 'function') {
                    try {
                        return globalThis.atob(data.replace(/\s+/g, ''));
                    }
                    catch (error) { }
                }
                return decodeBase64(data);
            }
            if (/image\/svg\+xml/i.test(meta) || !/image\//i.test(meta)) {
                try {
                    return decodeURIComponent(data);
                }
                catch (error) {
                    return data;
                }
            }
            return null;
        }
        if (typeof globalThis.__zipFetchSync !== 'function')
            return null;
        try {
            var doc = element.ownerDocument || globalThis.document;
            var referrer = doc && typeof doc.baseURI === 'string' ? doc.baseURI : '';
            var answer = globalThis.__zipFetchSync('GET', url, '', null, 'follow', referrer, '', '', 'same-origin', 'cors', false);
            if (answer === null || answer === undefined)
                return null;
            var status = typeof answer[1] === 'number' ? answer[1] : 0;
            if (status !== 0 && (status < 200 || status >= 300))
                return null;
            return typeof answer[4] === 'string' ? answer[4] : null;
        }
        catch (error) {
            return null;
        }
    }
    function imageIntrinsic(element) {
        var href = element.getAttribute('href');
        if (href === null || href === undefined) {
            try {
                href = element.getAttributeNS(XLINK_NS, 'href');
            }
            catch (error) {
                href = null;
            }
        }
        if (href === null || href === undefined) {
            href = element.getAttribute('xlink:href');
        }
        if (href === null || href === undefined)
            return null;
        href = String(href).replace(/^\s+|\s+$/g, '');
        if (href === '')
            return null;
        var key = /^data:/i.test(href) ? href : resolvedUrl(element, href);
        if (INTRINSIC_CACHE.has(key))
            return INTRINSIC_CACHE.get(key) ?? null;
        var bytes = loadText(element, href, key);
        var size = bytes === null ? null : parseImageBytes(bytes);
        if (INTRINSIC_CACHE.size >= 64) {
            var first = INTRINSIC_CACHE.keys().next();
            if (!first.done)
                INTRINSIC_CACHE.delete(first.value);
        }
        INTRINSIC_CACHE.set(key, size);
        return size;
    }
    function invertMatrix(matrix) {
        var determinant = matrix.a * matrix.d - matrix.b * matrix.c;
        if (!(Math.abs(determinant) > 1e-12))
            return null;
        return {
            a: matrix.d / determinant,
            b: -matrix.b / determinant,
            c: -matrix.c / determinant,
            d: matrix.a / determinant,
            e: (matrix.c * matrix.f - matrix.d * matrix.e) / determinant,
            f: (matrix.b * matrix.e - matrix.a * matrix.f) / determinant
        };
    }
    function caretPositionFromPoint(clientX, clientY) {
        var document_ = globalThis.document;
        if (!document_ || typeof document_.querySelectorAll !== 'function')
            return null;
        var texts = document_.querySelectorAll('text');
        for (var t = 0; t < texts.length; t++) {
            var textElement = texts[t];
            var layout = buildTextLayout(textElement);
            var matrix = typeof textElement.getScreenCTM === 'function'
                ? textElement.getScreenCTM() : null;
            var localX = clientX, localY = clientY;
            if (matrix !== null && matrix !== undefined) {
                var inverse = invertMatrix(matrix);
                if (inverse === null)
                    continue;
                localX = inverse.a * clientX + inverse.c * clientY + inverse.e;
                localY = inverse.b * clientX + inverse.d * clientY + inverse.f;
            }
            for (var r = 0; r < layout.runs.length; r++) {
                var run = layout.runs[r];
                for (var c = 0; c < run.chars.length; c++) {
                    var box = run.chars[c].box;
                    if (localX >= box.x && localX <= box.x + box.width &&
                        localY >= box.y && localY <= box.y + box.height) {
                        return { offsetNode: run.node, offset: c };
                    }
                }
            }
        }
        return null;
    }
    globalThis.__zipSvgCaretFromPoint = caretPositionFromPoint;
    if (globalThis.document && typeof globalThis.document.caretPositionFromPoint !== 'function') {
        try {
            globalThis.document.caretPositionFromPoint = function (x, y) {
                return caretPositionFromPoint(Number(x), Number(y));
            };
        }
        catch (error) { }
    }
    if (typeof globalThis.Document === 'function' && globalThis.Document.prototype &&
        typeof globalThis.Document.prototype.caretPositionFromPoint !== 'function') {
        try {
            Object.defineProperty(globalThis.Document.prototype, 'caretPositionFromPoint', {
                configurable: true, writable: true,
                value: function (x, y) {
                    if (typeof globalThis.__zipSvgCaretFromPoint !== 'function')
                        return null;
                    return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
                }
            });
        }
        catch (error) { }
    }
    function transformPoint(matrix, x, y) {
        return {
            x: matrix.a * x + matrix.c * y + matrix.e,
            y: matrix.b * x + matrix.d * y + matrix.f
        };
    }
    function boxToClient(element, box) {
        var matrix = typeof element.getScreenCTM === 'function'
            ? element.getScreenCTM() : null;
        if (matrix === null || matrix === undefined)
            return box;
        var points = [
            [box.x, box.y], [box.x + box.width, box.y],
            [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]
        ];
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var index = 0; index < points.length; index++) {
            var point = transformPoint(matrix, points[index][0], points[index][1]);
            if (point.x < minX)
                minX = point.x;
            if (point.x > maxX)
                maxX = point.x;
            if (point.y < minY)
                minY = point.y;
            if (point.y > maxY)
                maxY = point.y;
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    globalThis.__zipSvgBoxToClient = boxToClient;
    globalThis.__zipSvgTextBox = textBox;
    globalThis.__zipSvgTextChars = textChars;
    globalThis.__zipSvgTextFont = inheritedFont;
    globalThis.__zipSvgRangeClientRect = rangeClientRect;
    globalThis.__zipSvgImageIntrinsic = imageIntrinsic;
})();
