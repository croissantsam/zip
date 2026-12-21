// Layout boxes for SVG geometry transformations: HTML flow, positioned boxes
// and nested SVG/foreignObject boxes, in CSS pixels from the viewport origin.
(function () {
    'use strict';
    var API = globalThis.__zipSvgGeometryAPI;
    var SVG_NS = API.SVG_NS;
    var HTML_NS = 'http://www.w3.org/1999/xhtml';
    var parseNumberText = API.parseNumberText;
    var SKIP_HTML = {
        head: true, style: true, script: true, title: true, meta: true, link: true,
        template: true, base: true, param: true, source: true, track: true,
        datalist: true, area: true, noscript: true
    };
    var SKIP_SVG = {
        defs: true, symbol: true, clipPath: true, mask: true, marker: true,
        pattern: true, linearGradient: true, radialGradient: true, filter: true,
        style: true, script: true, title: true, desc: true, metadata: true,
        view: true
    };
    function getterOf(element) {
        var view = element.ownerDocument && element.ownerDocument.defaultView;
        return view && typeof view.getComputedStyle === 'function'
            ? view.getComputedStyle : globalThis.getComputedStyle;
    }
    var LAYOUT_SNAPSHOT_CACHE = new WeakMap();
    function layoutSnapshot(element) {
        var hitStyles = globalThis.__zipSvgHitStyles;
        if (hitStyles instanceof Map) {
            var cachedHit = hitStyles.get(element);
            if (cachedHit !== undefined)
                return cachedHit;
        }
        if (typeof globalThis.__zipSvgStyleSnapshot === 'function') {
            var shared = globalThis.__zipSvgStyleSnapshot(element);
            if (hitStyles instanceof Map && shared !== null)
                hitStyles.set(element, shared);
            return shared;
        }
        var signature = '';
        var node = element;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
            if (typeof node.getAttribute === 'function') {
                signature += (node.getAttribute('class') || '') + '\u0001' +
                    (node.getAttribute('style') || '') + '\u0001' +
                    (node.getAttribute('dir') || '') + '\u0001';
            }
            node = node.parentNode;
            depth++;
        }
        var cached = LAYOUT_SNAPSHOT_CACHE.get(element);
        if (cached !== undefined && cached.signature === signature)
            return cached.snapshot;
        if (typeof globalThis.__zipComputedSnapshot !== 'function')
            return null;
        var snapshot = globalThis.__zipComputedSnapshot(element);
        LAYOUT_SNAPSHOT_CACHE.set(element, { signature: signature, snapshot: snapshot });
        return snapshot;
    }
    function styleValue(element, name) {
        var snapshot = layoutSnapshot(element);
        if (snapshot !== null) {
            var snapValue = snapshot[name];
            return snapValue === undefined || snapValue === null
                ? '' : String(snapValue).replace(/^\s+|\s+$/g, '');
        }
        var getter = getterOf(element);
        if (typeof getter !== 'function')
            return '';
        try {
            var declaration = getter(element);
            if (!declaration || typeof declaration.getPropertyValue !== 'function')
                return '';
            var value = declaration.getPropertyValue(name);
            return value === null || value === undefined ? '' : String(value).replace(/^\s+|\s+$/g, '');
        }
        catch (error) {
            return '';
        }
    }
    function parseLength(text, basis) {
        if (text === null || text === undefined)
            return null;
        var trimmed = String(text).replace(/^\s+|\s+$/g, '');
        if (trimmed === '' || trimmed.toLowerCase() === 'auto')
            return null;
        return parseNumberText(trimmed, basis);
    }
    function splitSides(text) {
        var words = String(text).replace(/^\s+|\s+$/g, '').split(/\s+/);
        if (words.length === 0 || words[0] === '')
            return [];
        if (words.length === 1)
            return [words[0], words[0], words[0], words[0]];
        if (words.length === 2)
            return [words[0], words[1], words[0], words[1]];
        if (words.length === 3)
            return [words[0], words[1], words[2], words[1]];
        return [words[0], words[1], words[2], words[3]];
    }
    function parseSides(element, prefix, basis, fallback) {
        var result = { top: fallback, right: fallback, bottom: fallback, left: fallback };
        var shorthand = styleValue(element, prefix);
        if (shorthand !== '') {
            var values = splitSides(shorthand);
            var names = ['top', 'right', 'bottom', 'left'];
            for (var index = 0; index < 4; index++) {
                var parsed = parseLength(values[index], basis);
                if (parsed !== null)
                    result[names[index]] = parsed;
            }
        }
        for (var side = 0; side < 4; side++) {
            var name = ['top', 'right', 'bottom', 'left'][side];
            var single = styleValue(element, prefix + '-' + name);
            if (single !== '') {
                var value = parseLength(single, basis);
                if (value !== null)
                    result[name] = value;
            }
        }
        return result;
    }
    function borderSides(element, basis) {
        var result = { top: 0, right: 0, bottom: 0, left: 0 };
        var styles = ['top', 'right', 'bottom', 'left'];
        var globalStyle = styleValue(element, 'border-style');
        var widths = parseSides(element, 'border-width', basis, 0);
        for (var index = 0; index < 4; index++) {
            var side = styles[index];
            var visible = globalStyle !== '' && !/^(none|hidden)$/i.test(globalStyle);
            var sideStyle = styleValue(element, 'border-' + side + '-style');
            if (sideStyle !== '' && !/^(none|hidden)$/i.test(sideStyle))
                visible = true;
            var sideWidth = styleValue(element, 'border-' + side + '-width');
            var width = widths[side];
            if (sideWidth !== '') {
                var parsedSideWidth = parseLength(sideWidth, basis);
                if (parsedSideWidth !== null)
                    width = parsedSideWidth;
            }
            var shorthand = styleValue(element, 'border-' + side);
            if (shorthand === '')
                shorthand = styleValue(element, 'border');
            if (shorthand !== '') {
                var tokens = shorthand.split(/\s+/);
                for (var token = 0; token < tokens.length; token++) {
                    var part = tokens[token].toLowerCase();
                    if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/.test(part)) {
                        visible = !/^(none|hidden)$/.test(part);
                    }
                    else if (part === 'thin')
                        width = 1;
                    else if (part === 'medium')
                        width = 3;
                    else if (part === 'thick')
                        width = 5;
                    else {
                        var parsedWidth = parseLength(tokens[token], basis);
                        if (parsedWidth !== null)
                            width = parsedWidth;
                    }
                }
            }
            if (visible && width > 0)
                result[side] = width;
        }
        return result;
    }
    function hasMarginDeclaration(element) {
        var names = ['margin', 'margin-top', 'margin-right', 'margin-bottom',
            'margin-left'];
        for (var index = 0; index < names.length; index++) {
            if (styleValue(element, names[index]) !== '')
                return true;
        }
        return false;
    }
    function isRendered(element) {
        if (!element || element.nodeType !== 1)
            return false;
        var rawInline = element.getAttribute && element.getAttribute('style');
        if (rawInline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(rawInline)))
            return false;
        var name = element.localName || '';
        if (element.namespaceURI === SVG_NS) {
            if (SKIP_SVG[name])
                return false;
        }
        else if (element.namespaceURI === HTML_NS) {
            if (SKIP_HTML[name])
                return false;
        }
        else if (element.namespaceURI === MATHML_NS) {
            // MathML elements render unless their computed display is none.
        }
        else {
            return false;
        }
        var display = styleValue(element, 'display').toLowerCase();
        if (display === 'none')
            return false;
        if (typeof API.presentation === 'function') {
            var rawDisplay = API.presentation(element, 'display');
            if (rawDisplay !== null && rawDisplay !== undefined &&
                String(rawDisplay).trim().toLowerCase() === 'none')
                return false;
        }
        return true;
    }
    function frameViewportRect() {
        var frame = null;
        try {
            frame = globalThis.frameElement;
        }
        catch (error) {
            frame = null;
        }
        if (frame === null || frame === undefined)
            return null;
        try {
            if (typeof frame.getBoundingClientRect === 'function') {
                var rect = frame.getBoundingClientRect();
                if (rect.width > 0 || rect.height > 0) {
                    return { x: 0, y: 0, width: rect.width, height: rect.height };
                }
            }
        }
        catch (error) { }
        return null;
    }
    function viewportRect() {
        var frameRect = frameViewportRect();
        if (frameRect !== null)
            return frameRect;
        return { x: 0, y: 0, width: globalThis.innerWidth || 1024,
            height: globalThis.innerHeight || 768 };
    }
    function svgSize(element, basisWidth, basisHeight, viewport, fullDefault) {
        var ratio = null;
        var viewBox = element.getAttribute('viewBox');
        if (viewBox !== null && viewBox !== undefined) {
            var parts = String(viewBox).trim().split(/[\s,]+/);
            if (parts.length === 4) {
                var vw = parseLength(parts[2], 0), vh = parseLength(parts[3], 0);
                if (vw !== null && vh !== null && vw > 0 && vh > 0)
                    ratio = vw / vh;
            }
        }
        var width = parseLength(styleValue(element, 'width'), basisWidth);
        var height = parseLength(styleValue(element, 'height'), basisHeight);
        if (width === null)
            width = parseLength(element.getAttribute('width'), basisWidth);
        if (height === null)
            height = parseLength(element.getAttribute('height'), basisHeight);
        if (width === null && height === null) {
            if (ratio !== null) {
                width = fullDefault ? viewport.width : Math.max(0, basisWidth);
                height = width / ratio;
            }
            else {
                width = fullDefault ? viewport.width : 300;
                height = fullDefault ? viewport.height : 150;
            }
        }
        else if (width === null) {
            width = ratio !== null ? height * ratio : (fullDefault ? viewport.width : 300);
        }
        else if (height === null) {
            height = ratio !== null ? width / ratio : (fullDefault ? viewport.height : 150);
        }
        return { width: Math.max(0, width), height: Math.max(0, height) };
    }
    function makeSvgBox(element, marginX, marginY, basisWidth, basisHeight, viewport, fullDefault) {
        var margin = parseSides(element, 'margin', basisWidth, 0);
        var padding = parseSides(element, 'padding', basisWidth, 0);
        var border = borderSides(element, basisWidth);
        var size = svgSize(element, basisWidth, basisHeight, viewport, fullDefault);
        var x = marginX + margin.left;
        var y = marginY + margin.top;
        var width = size.width + padding.left + padding.right + border.left + border.right;
        var height = size.height + padding.top + padding.bottom + border.top + border.bottom;
        var box = {
            kind: 'svg', element: element,
            x: x, y: y, width: width, height: height,
            contentX: x + border.left + padding.left,
            contentY: y + border.top + padding.top,
            contentWidth: size.width, contentHeight: size.height,
            margin: margin, padding: padding, border: border
        };
        box.paddingBox = {
            x: x + border.left, y: y + border.top,
            width: width - border.left - border.right,
            height: height - border.top - border.bottom
        };
        return box;
    }
    function flatElementChildren(element) {
        var root = element.shadowRoot !== null && element.shadowRoot !== undefined &&
            element.shadowRoot.childNodes ? element.shadowRoot : element;
        var nodes = root.childNodes;
        var out = [];
        if (!nodes)
            return out;
        for (var index = 0; index < nodes.length; index++) {
            var node = nodes[index];
            if (node.nodeType !== 1)
                continue;
            if (node.localName === 'slot' && typeof node.assignedNodes === 'function') {
                var assigned = [];
                try {
                    assigned = node.assignedNodes({ flatten: true });
                }
                catch (error) {
                    assigned = [];
                }
                for (var ai = 0; ai < assigned.length; ai++) {
                    if (assigned[ai].nodeType === 1)
                        out.push(assigned[ai]);
                }
            }
            else {
                out.push(node);
            }
        }
        return out;
    }
    function htmlTextSize(element) {
        if (typeof globalThis.__zipSvgHtmlTextLayout !== 'function')
            return { width: 0, height: 0 };
        try {
            var layout = globalThis.__zipSvgHtmlTextLayout(element);
            return layout || { width: 0, height: 0 };
        }
        catch (error) {
            return { width: 0, height: 0 };
        }
    }
    var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
    function isMathmlElement(element) {
        return element !== null && element !== undefined && element.nodeType === 1 &&
            element.namespaceURI === MATHML_NS;
    }
    function mathFontSize(element) {
        var size = parseLength(styleValue(element, 'font-size'), 16);
        return size !== null && size > 0 ? size : 16;
    }
    function mathFontFamily(element) {
        var node = element;
        var depth = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
            var family = styleValue(node, 'font-family');
            if (family !== '')
                return family;
            node = node.parentNode;
            depth++;
        }
        return '';
    }
    function mathUsesAhem(element) {
        return /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mathFontFamily(element));
    }
    function mathFirstFamily(element) {
        var family = mathFontFamily(element);
        if (family === '')
            return '';
        return family.split(',')[0].trim().replace(/^['"]+|['"]+$/g, '').toLowerCase();
    }
    function mathFontConstants(element, fontSize) {
        var family = mathFirstFamily(element);
        var tables = (globalThis.__zipMathFonts || {});
        var metrics = tables[family];
        var hasMath = metrics !== undefined && metrics !== null && metrics.hasMath;
        var units = hasMath && metrics.unitsPerEm > 0 ? metrics.unitsPerEm : 1000;
        var scale = fontSize / units;
        var ahem = family === 'ahem' || mathUsesAhem(element);
        function read(name, fallback) {
            if (hasMath) {
                var value = metrics[name];
                if (typeof value === 'number' && isFinite(value))
                    return value * scale;
            }
            return fallback;
        }
        var axis = read('axisHeight', ahem ? 0.4 * fontSize : 0.25 * fontSize);
        var rule = read('fractionRuleThickness', ahem ? 0.02 * fontSize : 0.05 * fontSize);
        var gap = read('fractionNumeratorGapMin', ahem ? rule : 3 * rule);
        var denGap = read('fractionDenominatorGapMin', gap);
        var displayGap = read('fractionNumeratorDisplayStyleGapMin', 3 * rule);
        var denDisplayGap = read('fractionDenominatorDisplayStyleGapMin', displayGap);
        var stackGap = read('stackGapMin', 3 * rule);
        var stackDisplayGap = read('stackDisplayStyleGapMin', 7 * rule);
        return {
            axisHeight: axis,
            fractionRuleThickness: rule,
            fractionNumeratorGapMin: gap,
            fractionDenominatorGapMin: denGap,
            fractionNumeratorDisplayStyleGapMin: displayGap,
            fractionDenominatorDisplayStyleGapMin: denDisplayGap,
            fractionNumeratorShiftUp: read('fractionNumeratorShiftUp', 0),
            fractionNumeratorDisplayStyleShiftUp: read('fractionNumeratorDisplayStyleShiftUp', 0),
            fractionDenominatorShiftDown: read('fractionDenominatorShiftDown', 0),
            fractionDenominatorDisplayStyleShiftDown: read('fractionDenominatorDisplayStyleShiftDown', 0),
            stackTopShiftUp: read('stackTopShiftUp', 0),
            stackTopDisplayStyleShiftUp: read('stackTopDisplayStyleShiftUp', 0),
            stackBottomShiftDown: read('stackBottomShiftDown', 0),
            stackBottomDisplayStyleShiftDown: read('stackBottomDisplayStyleShiftDown', 0),
            stackGapMin: stackGap,
            stackDisplayStyleGapMin: stackDisplayGap
        };
    }
    function mathLinethickness(element, fontSize, constants) {
        var raw = element.getAttribute('linethickness');
        if (raw === null || raw === undefined)
            return constants.fractionRuleThickness;
        var text = String(raw).replace(/^\s+|\s+$/g, '');
        var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
        if (match === null)
            return constants.fractionRuleThickness;
        var value = Number(match[1]);
        var unit = match[2].toLowerCase();
        var thickness;
        if (unit === '%')
            thickness = constants.fractionRuleThickness * value / 100;
        else {
            thickness = mathLength(element, text, fontSize);
            if (thickness === null)
                return constants.fractionRuleThickness;
        }
        return thickness > 0 ? thickness : 0;
    }
    function mathStretchyOperator(element) {
        var attr = element.getAttribute('stretchy');
        if (attr !== null && attr !== undefined) {
            var value = String(attr).trim().toLowerCase();
            if (value === 'false')
                return false;
            if (value === 'true')
                return true;
        }
        var text = String(element.textContent || '').trim();
        if (text.length === 0)
            return false;
        var code = text.charCodeAt(0);
        if (code >= 0x2190 && code <= 0x21FF)
            return true;
        if (code === 0x2A00 || code === 0x2A0C || code === 0x2A0E)
            return false;
        var stretchy = '()[]{}|/\\<>\u27E8\u27E9\u2308\u2309\u230A\u230B\u2016\u222B\u2211\u220F';
        return stretchy.indexOf(text.charAt(0)) >= 0;
    }
    function mathStretchRowOperators(node) {
        for (var index = 0; index < node.children.length; index++) {
            var entry = node.children[index];
            var child = entry.node;
            if (!child || !child.element || child.hidden)
                continue;
            var tag = String(child.element.localName || '').toLowerCase();
            if (tag !== 'mo' || child.width <= 0)
                continue;
            if (!mathStretchyOperator(child.element))
                continue;
            var fontSize = mathFontSize(child.element);
            var constants = mathFontConstants(child.element, fontSize);
            var axis = constants.axisHeight;
            var symmetricAttr = child.element.getAttribute('symmetric');
            var symmetric = symmetricAttr === null || symmetricAttr === undefined ||
                String(symmetricAttr).trim().toLowerCase() !== 'false';
            if (symmetric) {
                var half = Math.max(node.ascent - axis, node.descent + axis);
                if (half > 0) {
                    child.ascent = axis + half;
                    child.descent = half - axis;
                    if (child.descent < 0)
                        child.descent = 0;
                }
            }
            else {
                if (node.ascent > child.ascent)
                    child.ascent = node.ascent;
                if (node.descent > child.descent)
                    child.descent = node.descent;
            }
        }
    }
    function mathLength(element, raw, basis) {
        if (raw === null || raw === undefined)
            return null;
        var text = String(raw).replace(/^\s+|\s+$/g, '');
        if (text === '')
            return null;
        var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
        if (match === null)
            return null;
        var number = Number(match[1]);
        var unit = match[2].toLowerCase();
        var fontSize = element ? mathFontSize(element) : 16;
        var viewport = viewportRect();
        var factor;
        if (unit === '' || unit === 'px')
            factor = 1;
        else if (unit === 'em')
            factor = fontSize;
        else if (unit === 'ex')
            factor = fontSize * 0.5;
        else if (unit === 'ch')
            factor = fontSize * 0.5;
        else if (unit === 'cap')
            factor = fontSize * 0.7;
        else if (unit === 'ic')
            factor = fontSize;
        else if (unit === 'rem')
            factor = 16;
        else if (unit === 'cm')
            factor = 96 / 2.54;
        else if (unit === 'mm')
            factor = 96 / 25.4;
        else if (unit === 'q')
            factor = 96 / 101.6;
        else if (unit === 'in')
            factor = 96;
        else if (unit === 'pt')
            factor = 96 / 72;
        else if (unit === 'pc')
            factor = 16;
        else if (unit === 'vw' || unit === 'vi')
            factor = viewport.width / 100;
        else if (unit === 'vh' || unit === 'vb')
            factor = viewport.height / 100;
        else if (unit === 'vmin')
            factor = Math.min(viewport.width, viewport.height) / 100;
        else if (unit === 'vmax')
            factor = Math.max(viewport.width, viewport.height) / 100;
        else if (unit === '%')
            factor = (basis === undefined ? fontSize : basis) / 100;
        else if (unit === 'lh' || unit === 'rlh') {
            var lineElement = unit === 'lh' ? element :
                (element && element.ownerDocument ? element.ownerDocument.documentElement : null);
            var lineSize = lineElement ? parseLength(styleValue(lineElement, 'line-height'), lineElement === element ? fontSize : 16) : null;
            factor = lineSize !== null && lineSize > 0 ? lineSize :
                (unit === 'lh' ? fontSize * 1.2 : 19.2);
        }
        else
            return null;
        return number * factor;
    }
    function mathMathLength(element, raw, basis, fontSize) {
        if (raw === null || raw === undefined)
            return null;
        var text = String(raw).replace(/^\s+|\s+$/g, '');
        if (text === '' || text.indexOf('%') !== -1)
            return null;
        return mathLength(element, text, basis);
    }
    function mathTextWidth(element, text, fontSize) {
        var ahem = mathUsesAhem(element);
        var width = 0;
        for (var index = 0; index < text.length; index++) {
            var code = text.charCodeAt(index);
            if (ahem)
                width += fontSize;
            else if (code === 32)
                width += fontSize * 0.25;
            else if (code >= 0x41 && code <= 0x5A)
                width += fontSize * 0.72;
            else if (code >= 0x61 && code <= 0x7A)
                width += fontSize * 0.5;
            else if (code >= 0x30 && code <= 0x39)
                width += fontSize * 0.5;
            else if (code >= 0x391)
                width += fontSize * 0.65;
            else
                width += fontSize * 0.55;
        }
        return width;
    }
    function mathDirection(element) {
        var own = styleValue(element, 'direction').toLowerCase();
        if (own === 'rtl')
            return 'rtl';
        var rawStyle = element.getAttribute ? String(element.getAttribute('style') || '') : '';
        if (/(?:^|;)\s*direction\s*:\s*ltr\b/i.test(rawStyle))
            return 'ltr';
        var ownDir = element.getAttribute ? element.getAttribute('dir') : null;
        if (ownDir !== null && ownDir !== undefined && String(ownDir).trim().toLowerCase() === 'ltr') {
            return 'ltr';
        }
        var node = element;
        var guard = 0;
        while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
            var attr = typeof node.getAttribute === 'function' ? node.getAttribute('dir') : null;
            if (attr !== null && attr !== undefined && String(attr).trim().toLowerCase() === 'rtl') {
                return 'rtl';
            }
            if (styleValue(node, 'direction').toLowerCase() === 'rtl')
                return 'rtl';
            node = node.parentNode;
            guard++;
        }
        return own === 'ltr' ? 'ltr' : 'ltr';
    }
    function mathVisibleChildren(element) {
        var children = flatElementChildren(element);
        var out = [];
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (!isMathmlElement(child))
                continue;
            if (styleValue(child, 'display').toLowerCase() === 'none')
                continue;
            var position = styleValue(child, 'position').toLowerCase();
            if (position === 'absolute' || position === 'fixed')
                continue;
            out.push(child);
        }
        return out;
    }
    function applyMathBox(element, node) {
        var basis = node.width;
        var boxTag = String(element.localName || '').toLowerCase();
        var attrAscent = node.ascent;
        var intrinsicWidth = node.width;
        var widthStyle = parseLength(styleValue(element, 'width'), basis);
        if (widthStyle === null)
            widthStyle = parseLength(styleValue(element, 'inline-size'), basis);
        var heightStyle = parseLength(styleValue(element, 'height'), basis);
        if (heightStyle === null)
            heightStyle = parseLength(styleValue(element, 'block-size'), basis);
        var contentWidth = node.width;
        var contentHeight = node.ascent + node.descent;
        if (widthStyle !== null && widthStyle >= 0)
            contentWidth = widthStyle;
        if (heightStyle !== null && heightStyle >= 0)
            contentHeight = heightStyle;
        var contain = styleValue(element, 'contain').toLowerCase();
        if (/(^|\s)size(\s|$)/.test(contain)) {
            var intrinsic = parseLength(styleValue(element, 'contain-intrinsic-inline-size'), contentWidth);
            if (intrinsic !== null && intrinsic >= 0)
                contentWidth = intrinsic;
        }
        var maxW = parseLength(styleValue(element, 'max-width'), basis);
        if (maxW === null)
            maxW = parseLength(styleValue(element, 'max-inline-size'), basis);
        if (maxW !== null && maxW >= 0 && contentWidth > maxW)
            contentWidth = maxW;
        var minW = parseLength(styleValue(element, 'min-width'), basis);
        if (minW === null)
            minW = parseLength(styleValue(element, 'min-inline-size'), basis);
        if (minW !== null && minW >= 0 && contentWidth < minW)
            contentWidth = minW;
        var maxH = parseLength(styleValue(element, 'max-height'), basis);
        if (maxH === null)
            maxH = parseLength(styleValue(element, 'max-block-size'), basis);
        if (maxH !== null && maxH >= 0 && contentHeight > maxH)
            contentHeight = maxH;
        var minH = parseLength(styleValue(element, 'min-height'), basis);
        if (minH === null)
            minH = parseLength(styleValue(element, 'min-block-size'), basis);
        if (minH !== null && minH >= 0 && contentHeight < minH)
            contentHeight = minH;
        var ascent = node.ascent;
        var descent = node.descent;
        var total = ascent + descent;
        if (boxTag === 'mspace' && heightStyle !== null && heightStyle >= 0) {
            ascent = attrAscent;
            descent = contentHeight - ascent;
        }
        else if ((heightStyle !== null && heightStyle >= 0) ||
            (maxH !== null && maxH >= 0 && total > maxH) ||
            (minH !== null && minH >= 0 && total < minH)) {
            if (total > 0) {
                var ratio = ascent / total;
                ascent = contentHeight * ratio;
                descent = contentHeight - ascent;
            }
            else {
                ascent = contentHeight;
                descent = 0;
            }
        }
        if (node.centerChildren && contentWidth !== intrinsicWidth) {
            var adjustX = (contentWidth - intrinsicWidth) / 2;
            for (var ca = 0; ca < node.children.length; ca++) {
                node.children[ca].dx += adjustX;
            }
        }
        node.margin = parseSides(element, 'margin', basis, 0);
        var padding = parseSides(element, 'padding', basis, 0);
        var border = borderSides(element, basis);
        node.innerWidth = contentWidth;
        node.innerAscent = ascent;
        node.innerDescent = descent;
        node.insetLeft = border.left + padding.left;
        node.padding = padding;
        node.border = border;
        node.width = contentWidth + padding.left + padding.right + border.left + border.right;
        node.ascent = ascent + padding.top + border.top;
        node.descent = descent + padding.bottom + border.bottom;
        return node;
    }
    function buildMathRow(element, node) {
        buildMathRowChildren(element, node, mathVisibleChildren(element));
    }
    function mathIsMrowLikeTag(tag) {
        return tag === 'mrow' || tag === 'mstyle' || tag === 'mphantom' ||
            tag === 'mpadded' || tag === 'merror' || tag === 'maction' ||
            tag === 'semantics' || tag === 'a' || tag === 'unknown' ||
            tag === 'mfenced' || tag === 'none' || tag === 'mprescripts';
    }
    function mathIsSpaceLikeElement(element) {
        if (!element || !isMathmlElement(element))
            return false;
        var tag = String(element.localName || '').toLowerCase();
        if (tag === 'mspace' || tag === 'mtext' || tag === 'none' ||
            tag === 'mprescripts' || tag === 'annotation' || tag === 'annotation-xml') {
            return true;
        }
        if (!mathIsMrowLikeTag(tag))
            return false;
        var kids = mathVisibleChildren(element);
        for (var si = 0; si < kids.length; si++) {
            if (!mathIsSpaceLikeElement(kids[si]))
                return false;
        }
        return true;
    }
    function mathIsEmbellishedContainerTag(tag) {
        return mathIsMrowLikeTag(tag) || tag === 'mfrac' ||
            tag === 'msub' || tag === 'msup' ||
            tag === 'msubsup' || tag === 'munder' || tag === 'mover' ||
            tag === 'munderover' || tag === 'mmultiscripts' || tag === 'menclose';
    }
    function mathCoreMo(element) {
        if (!element || !isMathmlElement(element))
            return null;
        var tag = String(element.localName || '').toLowerCase();
        if (tag === 'mo')
            return element;
        if (!mathIsEmbellishedContainerTag(tag))
            return null;
        var kids = mathVisibleChildren(element);
        if (kids.length === 0)
            return null;
        if (mathIsMrowLikeTag(tag)) {
            var core = null;
            for (var ci = 0; ci < kids.length; ci++) {
                if (mathIsSpaceLikeElement(kids[ci]))
                    continue;
                if (core !== null)
                    return null;
                core = mathCoreMo(kids[ci]);
                if (core === null)
                    return null;
            }
            return core;
        }
        return mathCoreMo(kids[0]);
    }
    function buildMathRowChildren(element, node, children) {
        var cursor = 0;
        var ascent = 0;
        var descent = 0;
        var tag = String(element.localName || '').toLowerCase();
        var suppressSpacing = mathIsMrowLikeTag(tag) &&
            mathCoreMo(element) !== null;
        for (var index = 0; index < children.length; index++) {
            var childNode = buildMathNode(children[index]);
            if (childNode.hidden)
                continue;
            var childMargin = childNode.margin || { top: 0, right: 0, bottom: 0, left: 0 };
            var lspace = suppressSpacing ? 0 : (childNode.lspace || 0) + childMargin.left;
            var rspace = suppressSpacing ? 0 : (childNode.rspace || 0) + childMargin.right;
            cursor += lspace;
            node.children.push({ node: childNode, dx: cursor, dy: 0 });
            cursor += childNode.width + rspace;
            if (childNode.ascent + childMargin.top > ascent) {
                ascent = childNode.ascent + childMargin.top;
            }
            if (childNode.descent + childMargin.bottom > descent) {
                descent = childNode.descent + childMargin.bottom;
            }
        }
        node.width = cursor;
        node.ascent = ascent;
        node.descent = descent;
        mathStretchRowOperators(node);
        return node;
    }
    function buildMathScript(element, node, tag) {
        var kids = mathVisibleChildren(element);
        var base = kids.length > 0 ? buildMathNode(kids[0])
            : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
        var scripts = [];
        for (var index = 1; index < kids.length; index++) {
            scripts.push(buildMathNode(kids[index]));
        }
        var baseFont = kids.length > 0 ? mathFontSize(kids[0]) : mathFontSize(element);
        var movable = false;
        if (tag === 'munder' || tag === 'mover' || tag === 'munderover') {
            var baseElement = kids.length > 0 ? kids[0] : null;
            var limits = baseElement ? String(baseElement.getAttribute('movablelimits') || '').toLowerCase() : '';
            movable = limits === 'true' &&
                styleValue(baseElement, 'math-style').toLowerCase() !== 'normal';
        }
        if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' || (movable && scripts.length > 0)) {
            var sub = null;
            var sup = null;
            if (tag === 'msub' || tag === 'munder')
                sub = scripts[0] || null;
            else if (tag === 'msup' || tag === 'mover')
                sup = scripts[0] || null;
            else {
                sub = scripts[0] || null;
                sup = scripts[1] || null;
            }
            var shifts = mathScriptShifts(base, sub, sup, baseFont);
            node.width = base.width;
            node.children.push({ node: base, dx: 0, dy: 0 });
            node.ascent = base.ascent;
            node.descent = base.descent;
            var scriptX = base.width;
            if (sub !== null && !sub.hidden) {
                node.children.push({ node: sub, dx: scriptX, dy: shifts.sub });
                if (sub.width > node.width - base.width)
                    node.width = base.width + sub.width;
                if (sub.ascent - shifts.sub > node.ascent)
                    node.ascent = sub.ascent - shifts.sub;
                if (sub.descent + shifts.sub > node.descent)
                    node.descent = sub.descent + shifts.sub;
            }
            if (sup !== null && !sup.hidden) {
                node.children.push({ node: sup, dx: scriptX, dy: shifts.sup });
                if (sup.width > node.width - base.width)
                    node.width = base.width + sup.width;
                if (sup.ascent - shifts.sup > node.ascent)
                    node.ascent = sup.ascent - shifts.sup;
                if (sup.descent + shifts.sup > node.descent)
                    node.descent = sup.descent + shifts.sup;
            }
            return;
        }
        node.centerChildren = true;
        var maxWidth = base.width;
        for (var w = 0; w < scripts.length; w++) {
            if (scripts[w].width > maxWidth)
                maxWidth = scripts[w].width;
        }
        var gap = baseFont * 0.05;
        var under = null;
        var over = null;
        if (tag === 'munder' || tag === 'munderover') {
            under = scripts[0] || null;
            if (tag === 'munderover')
                over = scripts[1] || null;
        }
        else if (tag === 'mover')
            over = scripts[0] || null;
        node.ascent = base.ascent;
        node.descent = base.descent;
        if (over !== null) {
            node.children.push({ node: over, dx: (maxWidth - over.width) / 2,
                dy: -(base.ascent + gap + over.descent) });
            node.ascent = base.ascent + gap + over.ascent + over.descent;
        }
        if (under !== null) {
            node.children.push({ node: under, dx: (maxWidth - under.width) / 2,
                dy: base.descent + gap + under.ascent });
            node.descent = base.descent + gap + under.ascent + under.descent;
        }
        node.children.unshift({ node: base, dx: (maxWidth - base.width) / 2, dy: 0 });
        node.width = maxWidth;
    }
    function buildMathTable(element, node) {
        var rows = [];
        var children = mathVisibleChildren(element);
        for (var r = 0; r < children.length; r++) {
            if (String(children[r].localName || '').toLowerCase() !== 'mtr')
                continue;
            var cells = [];
            var rowKids = mathVisibleChildren(children[r]);
            for (var c = 0; c < rowKids.length; c++) {
                if (String(rowKids[c].localName || '').toLowerCase() !== 'mtd')
                    continue;
                cells.push(buildMathNode(rowKids[c]));
            }
            rows.push({ element: children[r], cells: cells, ascent: 0, descent: 0 });
        }
        var columnWidths = [];
        for (var r2 = 0; r2 < rows.length; r2++) {
            for (var c2 = 0; c2 < rows[r2].cells.length; c2++) {
                var width = rows[r2].cells[c2].width;
                if (!(columnWidths[c2] >= width))
                    columnWidths[c2] = width;
            }
        }
        var totalWidth = 0;
        for (var ci = 0; ci < columnWidths.length; ci++)
            totalWidth += columnWidths[ci] || 0;
        for (var r3 = 0; r3 < rows.length; r3++) {
            var rowAscent = 0;
            var rowDescent = 0;
            for (var c3 = 0; c3 < rows[r3].cells.length; c3++) {
                var cell = rows[r3].cells[c3];
                var colWidth = columnWidths[c3] || 0;
                if (colWidth > cell.width) {
                    var extra = colWidth - cell.width;
                    cell.width = colWidth;
                    cell.innerWidth = (cell.innerWidth === undefined ? cell.width - extra : cell.innerWidth) + extra;
                    cell.insetLeft = (cell.insetLeft || 0) + extra / 2;
                }
                if (cell.ascent > rowAscent)
                    rowAscent = cell.ascent;
                if (cell.descent > rowDescent)
                    rowDescent = cell.descent;
            }
            rows[r3].ascent = rowAscent;
            rows[r3].descent = rowDescent;
            rows[r3].cells.forEach(function (cellNode, index) {
                cellNode.columnX = 0;
            });
        }
        var yCursor = 0;
        var first = true;
        var minTop = 0;
        var maxBottom = 0;
        for (var r4 = 0; r4 < rows.length; r4++) {
            var row4 = rows[r4];
            var baseline = first ? 0 : yCursor + row4.ascent;
            first = false;
            yCursor = baseline + row4.descent;
            if (baseline - row4.ascent < minTop)
                minTop = baseline - row4.ascent;
            if (baseline + row4.descent > maxBottom)
                maxBottom = baseline + row4.descent;
            var rowNode = { element: row4.element, width: totalWidth,
                ascent: row4.ascent, descent: row4.descent, children: [] };
            var colX = 0;
            for (var c4 = 0; c4 < row4.cells.length; c4++) {
                rowNode.children.push({ node: row4.cells[c4], dx: colX, dy: 0 });
                colX += columnWidths[c4] || 0;
            }
            node.children.push({ node: rowNode, dx: 0, dy: baseline });
        }
        node.width = totalWidth;
        node.ascent = -minTop;
        node.descent = maxBottom;
    }
    function mathScriptShifts(base, sub, sup, fontSize) {
        var gap = fontSize * 0.1;
        var result = { sub: 0, sup: 0 };
        if (sub !== null && !sub.hidden) {
            result.sub = Math.max(base.descent, sub.ascent - base.ascent + gap);
        }
        if (sup !== null && !sup.hidden) {
            result.sup = -Math.max(base.ascent, sup.descent - base.descent + gap);
        }
        if (sub !== null && !sub.hidden && sup !== null && !sup.hidden) {
            var subTop = result.sub - sub.ascent;
            var supBottom = result.sup + sup.descent;
            if (subTop <= supBottom) {
                result.sub += supBottom - subTop + gap;
            }
        }
        return result;
    }
    function buildMathMultiscripts(element, node) {
        var all = [];
        var rawKids = flatElementChildren(element);
        for (var i = 0; i < rawKids.length; i++) {
            var child = rawKids[i];
            if (!isMathmlElement(child))
                continue;
            if (styleValue(child, 'display').toLowerCase() === 'none')
                continue;
            var pos = styleValue(child, 'position').toLowerCase();
            if (pos === 'absolute' || pos === 'fixed')
                continue;
            all.push(child);
        }
        var base = all.length > 0 ? buildMathNode(all[0])
            : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
        var post = [];
        var pre = [];
        var current = post;
        var prescriptNode = null;
        for (var j = 1; j < all.length; j++) {
            var name = String(all[j].localName || '').toLowerCase();
            if (name === 'mprescripts') {
                if (prescriptNode === null)
                    prescriptNode = buildMathNode(all[j]);
                current = pre;
                continue;
            }
            current.push(buildMathNode(all[j]));
        }
        function pairs(list) {
            var out = [];
            for (var k = 0; k < list.length; k += 2) {
                out.push({ sub: list[k] || null, sup: list[k + 1] || null });
            }
            return out;
        }
        var postPairs = pairs(post);
        var prePairs = pairs(pre);
        var fontSize = mathFontSize(element);
        function pairWidth(pair) {
            var width = 0;
            if (pair.sub !== null && !pair.sub.hidden && pair.sub.width > width)
                width = pair.sub.width;
            if (pair.sup !== null && !pair.sup.hidden && pair.sup.width > width)
                width = pair.sup.width;
            return width;
        }
        var preWidth = 0;
        for (var pr = 0; pr < prePairs.length; pr++)
            preWidth += pairWidth(prePairs[pr]);
        var postWidth = 0;
        for (var po = 0; po < postPairs.length; po++)
            postWidth += pairWidth(postPairs[po]);
        var baseX = preWidth;
        node.children.push({ node: base, dx: baseX, dy: 0 });
        node.width = preWidth + base.width + postWidth;
        node.ascent = base.ascent;
        node.descent = base.descent;
        function placePairs(list, startX) {
            var x = startX;
            for (var index = 0; index < list.length; index++) {
                var pair = list[index];
                var width = pairWidth(pair);
                var shifts = mathScriptShifts(base, pair.sub, pair.sup, fontSize);
                if (pair.sub !== null && !pair.sub.hidden) {
                    node.children.push({ node: pair.sub, dx: x, dy: shifts.sub });
                    if (pair.sub.ascent - shifts.sub > node.ascent) {
                        node.ascent = pair.sub.ascent - shifts.sub;
                    }
                    if (pair.sub.descent + shifts.sub > node.descent) {
                        node.descent = pair.sub.descent + shifts.sub;
                    }
                }
                if (pair.sup !== null && !pair.sup.hidden) {
                    node.children.push({ node: pair.sup, dx: x, dy: shifts.sup });
                    if (pair.sup.ascent - shifts.sup > node.ascent) {
                        node.ascent = pair.sup.ascent - shifts.sup;
                    }
                    if (pair.sup.descent + shifts.sup > node.descent) {
                        node.descent = pair.sup.descent + shifts.sup;
                    }
                }
                x += width;
            }
        }
        placePairs(prePairs, 0);
        placePairs(postPairs, baseX + base.width);
        if (prescriptNode !== null) {
            var baseCenter = (base.descent - base.ascent) / 2;
            var prescriptCenter = (prescriptNode.descent - prescriptNode.ascent) / 2;
            var prescriptX = mathDirection(element) === 'rtl'
                ? baseX + base.width - prescriptNode.width : baseX;
            node.children.push({ node: prescriptNode, dx: prescriptX,
                dy: baseCenter - prescriptCenter });
        }
    }
    function buildMathNode(element) {
        var node = buildMathNodeInner(element);
        if (node && !node.hidden && element && isMathmlElement(element)) {
            var embellishedTag = String(element.localName || '').toLowerCase();
            if (embellishedTag !== 'mo' && mathIsEmbellishedContainerTag(embellishedTag)) {
                var coreMo = mathCoreMo(element);
                if (coreMo !== null) {
                    var coreFont = mathFontSize(coreMo);
                    var coreL = mathLength(coreMo, coreMo.getAttribute('lspace'), coreFont);
                    var coreR = mathLength(coreMo, coreMo.getAttribute('rspace'), coreFont);
                    node.lspace = coreL !== null && coreL > 0 ? coreL : 0;
                    node.rspace = coreR !== null && coreR > 0 ? coreR : 0;
                }
            }
        }
        return node;
    }
    function buildMathNodeInner(element) {
        var node = { element: element, width: 0, ascent: 0, descent: 0, children: [] };
        if (!element || !isMathmlElement(element))
            return node;
        if (styleValue(element, 'display').toLowerCase() === 'none') {
            node.hidden = true;
            return node;
        }
        var tag = String(element.localName || '').toLowerCase();
        var parentTag = element.parentNode && element.parentNode.nodeType === 1
            ? String(element.parentNode.localName || '').toLowerCase() : '';
        if ((tag === 'none' && parentTag === 'mmultiscripts') ||
            tag === 'annotation' || tag === 'annotation-xml') {
            node.hidden = true;
            return node;
        }
        var fontSize = mathFontSize(element);
        var fixedChildren = tag === 'mfrac' || tag === 'mroot' || tag === 'msub' ||
            tag === 'msup' || tag === 'munder' || tag === 'mover' ? 2
            : (tag === 'msubsup' || tag === 'munderover' ? 3 : -1);
        if (fixedChildren !== -1 && mathVisibleChildren(element).length !== fixedChildren) {
            buildMathRow(element, node);
            return applyMathBox(element, node);
        }
        if (tag === 'mmultiscripts') {
            var scriptKids = mathVisibleChildren(element);
            var prescripts = 0;
            var prescriptsFirst = false;
            for (var sk = 0; sk < scriptKids.length; sk++) {
                if (String(scriptKids[sk].localName || '').toLowerCase() === 'mprescripts') {
                    prescripts++;
                    if (sk === 0)
                        prescriptsFirst = true;
                }
            }
            var scriptsWithoutPrescripts = scriptKids.length - prescripts;
            if (prescriptsFirst || prescripts > 1 || scriptsWithoutPrescripts % 2 === 0) {
                buildMathRow(element, node);
                return applyMathBox(element, node);
            }
        }
        if (tag === 'mspace') {
            var widthAttr = mathLength(element, element.getAttribute('width'), fontSize);
            var heightAttr = mathLength(element, element.getAttribute('height'), fontSize);
            var depthAttr = mathLength(element, element.getAttribute('depth'), fontSize);
            node.width = widthAttr !== null && widthAttr > 0 ? widthAttr : 0;
            node.ascent = heightAttr !== null && heightAttr > 0 ? heightAttr : 0;
            node.descent = depthAttr !== null && depthAttr > 0 ? depthAttr : 0;
            return applyMathBox(element, node);
        }
        if (tag === 'mi' || tag === 'mn' || tag === 'mo' || tag === 'mtext' || tag === 'ms') {
            var text = element.textContent || '';
            node.width = mathTextWidth(element, text, fontSize);
            if (tag === 'ms')
                node.width += fontSize * 0.5;
            node.ascent = fontSize * 0.8;
            node.descent = fontSize * 0.2;
            node.text = text;
            if (tag === 'mo') {
                var l = mathLength(element, element.getAttribute('lspace'), fontSize);
                var r = mathLength(element, element.getAttribute('rspace'), fontSize);
                node.lspace = l !== null && l > 0 ? l : 0;
                node.rspace = r !== null && r > 0 ? r : 0;
            }
            return applyMathBox(element, node);
        }
        if (tag === 'mfrac') {
            node.centerChildren = true;
            var kids = mathVisibleChildren(element);
            var numerator = kids.length > 0 ? buildMathNode(kids[0])
                : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
            var denominator = kids.length > 1 ? buildMathNode(kids[1])
                : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
            var constants = mathFontConstants(element, fontSize);
            var axis = constants.axisHeight;
            var thickness = mathLinethickness(element, fontSize, constants);
            var displayStyle = styleValue(element, 'math-style').toLowerCase() !== 'compact';
            node.width = Math.max(numerator.width, denominator.width);
            var numeratorShift;
            var denominatorShift;
            if (thickness > 0) {
                var halfRule = thickness / 2;
                numeratorShift = Math.max(displayStyle ? constants.fractionNumeratorDisplayStyleShiftUp
                    : constants.fractionNumeratorShiftUp, axis + halfRule +
                    (displayStyle ? constants.fractionNumeratorDisplayStyleGapMin
                        : constants.fractionNumeratorGapMin) + numerator.descent);
                denominatorShift = Math.max(displayStyle ? constants.fractionDenominatorDisplayStyleShiftDown
                    : constants.fractionDenominatorShiftDown, halfRule +
                    (displayStyle ? constants.fractionDenominatorDisplayStyleGapMin
                        : constants.fractionDenominatorGapMin) +
                    denominator.ascent - axis);
                node.ascent = Math.max(numeratorShift + numerator.ascent, -denominatorShift + denominator.ascent, axis + halfRule);
                node.descent = Math.max(-numeratorShift + numerator.descent, denominatorShift + denominator.descent, -axis + halfRule, 0);
            }
            else {
                var topShift = displayStyle ? constants.stackTopDisplayStyleShiftUp
                    : constants.stackTopShiftUp;
                var bottomShift = displayStyle ? constants.stackBottomDisplayStyleShiftDown
                    : constants.stackBottomShiftDown;
                var gap = (bottomShift - denominator.ascent) +
                    (topShift - numerator.descent);
                var gapMin = displayStyle ? constants.stackDisplayStyleGapMin
                    : constants.stackGapMin;
                if (gapMin - gap > 0) {
                    var delta = gapMin - gap;
                    topShift += delta / 2;
                    bottomShift += delta - delta / 2;
                }
                numeratorShift = topShift;
                denominatorShift = bottomShift;
                node.ascent = Math.max(numeratorShift + numerator.ascent, -denominatorShift + denominator.ascent);
                node.descent = Math.max(-numeratorShift + numerator.descent, denominatorShift + denominator.descent, 0);
            }
            node.children.push({ node: numerator, dx: (node.width - numerator.width) / 2,
                dy: -numeratorShift });
            node.children.push({ node: denominator, dx: (node.width - denominator.width) / 2,
                dy: denominatorShift });
            return applyMathBox(element, node);
        }
        if (tag === 'msqrt' || tag === 'mroot') {
            var rootKids = mathVisibleChildren(element);
            var base;
            if (tag === 'msqrt' && rootKids.length > 1) {
                base = { element: null, width: 0, ascent: 0, descent: 0, children: [] };
                buildMathRowChildren(element, base, rootKids);
            }
            else {
                base = rootKids.length > 0 ? buildMathNode(rootKids[0])
                    : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
            }
            var radical = fontSize * 0.6;
            node.width = base.width + radical;
            node.ascent = base.ascent + fontSize * 0.1;
            node.descent = base.descent + fontSize * 0.05;
            node.children.push({ node: base, dx: radical, dy: 0 });
            if (tag === 'mroot' && rootKids.length > 1) {
                var degree = buildMathNode(rootKids[1]);
                node.width += degree.width * 0.5;
                if (base.ascent + degree.ascent * 0.5 > node.ascent) {
                    node.ascent = base.ascent + degree.ascent * 0.5;
                }
                node.children.push({ node: degree, dx: radical * 0.1,
                    dy: -(base.ascent + degree.descent * 0.5) });
            }
            return applyMathBox(element, node);
        }
        if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' ||
            tag === 'munder' || tag === 'mover' || tag === 'munderover') {
            buildMathScript(element, node, tag);
            return applyMathBox(element, node);
        }
        if (tag === 'mmultiscripts') {
            buildMathMultiscripts(element, node);
            return applyMathBox(element, node);
        }
        if (tag === 'mpadded') {
            buildMathRow(element, node);
            var mpaddedWidth = mathMathLength(element, element.getAttribute('width'), node.width, fontSize);
            if (mpaddedWidth !== null && mpaddedWidth >= 0)
                node.width = mpaddedWidth;
            var mpaddedHeight = mathMathLength(element, element.getAttribute('height'), node.ascent, fontSize);
            if (mpaddedHeight !== null && mpaddedHeight >= 0)
                node.ascent = mpaddedHeight;
            var mpaddedDepth = mathMathLength(element, element.getAttribute('depth'), node.descent, fontSize);
            if (mpaddedDepth !== null && mpaddedDepth >= 0)
                node.descent = mpaddedDepth;
            var mpaddedLspace = mathMathLength(element, element.getAttribute('lspace'), node.width, fontSize);
            var mpaddedVoffset = mathMathLength(element, element.getAttribute('voffset'), node.ascent, fontSize);
            var shiftX = 0;
            var shiftY = 0;
            if (mpaddedLspace !== null && mpaddedLspace > 0) {
                shiftX = mathDirection(element) === 'rtl'
                    ? -mpaddedLspace : mpaddedLspace;
            }
            if (mpaddedVoffset !== null)
                shiftY = -mpaddedVoffset;
            if (shiftX !== 0 || shiftY !== 0) {
                for (var mpi = 0; mpi < node.children.length; mpi++) {
                    node.children[mpi].dx += shiftX;
                    node.children[mpi].dy += shiftY;
                }
            }
            return applyMathBox(element, node);
        }
        if (tag === 'mphantom') {
            buildMathRow(element, node);
            return applyMathBox(element, node);
        }
        if (tag === 'mtable') {
            buildMathTable(element, node);
            return applyMathBox(element, node);
        }
        buildMathRow(element, node);
        if (tag === 'math')
            node.centerChildren = true;
        return applyMathBox(element, node);
    }
    function placeMathNode(node, x, baselineY, boxes) {
        if (!node || node.hidden)
            return;
        if (node.element) {
            var padding = node.padding || { top: 0, right: 0, bottom: 0, left: 0 };
            var border = node.border || { top: 0, right: 0, bottom: 0, left: 0 };
            var innerAscent = node.innerAscent === undefined ? node.ascent : node.innerAscent;
            var innerDescent = node.innerDescent === undefined ? node.descent : node.innerDescent;
            boxes.set(node.element, {
                kind: 'math', element: node.element,
                x: x, y: baselineY - node.ascent,
                width: node.width, height: node.ascent + node.descent,
                contentX: x + border.left + padding.left,
                contentY: baselineY - innerAscent,
                contentWidth: node.innerWidth === undefined ? node.width : node.innerWidth,
                contentHeight: innerAscent + innerDescent,
                margin: node.margin || { top: 0, right: 0, bottom: 0, left: 0 },
                padding: padding, border: border,
                paddingBox: {
                    x: x + border.left, y: baselineY - node.ascent + border.top,
                    width: node.width - border.left - border.right,
                    height: node.ascent + node.descent - border.top - border.bottom
                }
            });
        }
        var offsetX = x + (node.insetLeft || 0);
        for (var index = 0; index < node.children.length; index++) {
            var child = node.children[index];
            placeMathNode(child.node, offsetX + child.dx, baselineY + child.dy, boxes);
        }
    }
    function outerHintWidth(element, basis) {
        if (element.namespaceURI === MATHML_NS) {
            var mathNode = buildMathNode(element);
            var mathMargin = parseSides(element, 'margin', basis, 0);
            return mathMargin.left + mathMargin.right + mathNode.width;
        }
        if (element.namespaceURI === SVG_NS && element.localName === 'svg') {
            var margin = parseSides(element, 'margin', basis, 0);
            var padding = parseSides(element, 'padding', basis, 0);
            var border = borderSides(element, basis);
            var content = parseLength(styleValue(element, 'width'), basis);
            if (content === null)
                content = parseLength(element.getAttribute('width'), basis);
            if (content === null)
                content = 300;
            return margin.left + margin.right + padding.left + padding.right +
                border.left + border.right + Math.max(0, content);
        }
        if (element.namespaceURI === HTML_NS) {
            var ownMargin = parseSides(element, 'margin', basis, 0);
            var ownPadding = parseSides(element, 'padding', basis, 0);
            var ownBorder = borderSides(element, basis);
            var ownWidth = parseLength(styleValue(element, 'width'), basis);
            if (ownWidth === null) {
                ownWidth = 0;
                if (isInlineHtmlElement(element) &&
                    typeof globalThis.__zipSvgHtmlInlineWidth === 'function') {
                    ownWidth = globalThis.__zipSvgHtmlInlineWidth(element);
                }
                else {
                    var children = flatElementChildren(element);
                    for (var index = 0; index < children.length; index++) {
                        if (!isRendered(children[index]))
                            continue;
                        ownWidth = Math.max(ownWidth, outerHintWidth(children[index], basis));
                    }
                    ownWidth = Math.max(ownWidth, htmlTextSize(element).width || 0);
                }
            }
            return ownMargin.left + ownMargin.right + ownPadding.left + ownPadding.right +
                ownBorder.left + ownBorder.right + Math.max(0, ownWidth);
        }
        return 0;
    }
    function addHtmlElement(element, elementBox, boxes, viewport, positionedAncestor) {
        boxes.set(element, elementBox);
        var ownPosition = styleValue(element, 'position').toLowerCase();
        var childPositioned = ownPosition === 'relative' || ownPosition === 'absolute' ||
            ownPosition === 'fixed' ? elementBox : positionedAncestor;
        var flowEnd = layoutHtmlChildren(element, elementBox, childPositioned, boxes, viewport);
        elementBox.contentHeight = Math.max(0, flowEnd - elementBox.contentY);
        if (elementBox.heightFixed === undefined || !elementBox.heightFixed) {
            elementBox.height = elementBox.contentHeight + elementBox.padding.top +
                elementBox.padding.bottom + elementBox.border.top + elementBox.border.bottom;
        }
        if (elementBox.paddingBox) {
            elementBox.paddingBox.height = elementBox.height -
                elementBox.border.top - elementBox.border.bottom;
        }
    }
    function objectSizing(element, parentBox, cssWidth, cssHeight, margin) {
        var root = null;
        try {
            var content = element.contentDocument;
            if (content !== null && content !== undefined)
                root = content.documentElement;
        }
        catch (error) { }
        if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg')
            return null;
        var ratio = null;
        var viewBox = root.getAttribute('viewBox');
        if (viewBox !== null && viewBox !== undefined) {
            var parts = String(viewBox).trim().split(/[\s,]+/);
            if (parts.length === 4) {
                var vw = parseLength(parts[2], 0), vh = parseLength(parts[3], 0);
                if (vw !== null && vh !== null && vw > 0 && vh > 0)
                    ratio = vw / vh;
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
        }
        else if (explicitWidth !== null) {
            usedWidth = explicitWidth;
            usedHeight = ratio !== null ? usedWidth / ratio : 150;
        }
        else if (explicitHeight !== null) {
            usedHeight = explicitHeight;
            usedWidth = ratio !== null ? usedHeight * ratio : 300;
        }
        else if (ratio !== null) {
            usedWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right);
            usedHeight = usedWidth / ratio;
        }
        else {
            usedWidth = 300;
            usedHeight = 150;
        }
        return { width: Math.max(0, usedWidth), height: Math.max(0, usedHeight) };
    }
    function shiftBoxBy(box, dx, dy) {
        box.x += dx;
        box.y += dy;
        if (box.contentX !== undefined)
            box.contentX += dx;
        if (box.contentY !== undefined)
            box.contentY += dy;
        if (box.paddingBox) {
            box.paddingBox.x += dx;
            box.paddingBox.y += dy;
        }
    }
    function shiftSubtree(element, dx, dy, boxes) {
        var box = boxes.get(element);
        if (box !== undefined)
            shiftBoxBy(box, dx, dy);
        var children = element.children;
        if (!children)
            return;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (styleValue(child, 'position').toLowerCase() === 'fixed')
                continue;
            shiftSubtree(child, dx, dy, boxes);
        }
    }
    function layoutBlock(element, parentBox, flowY, positionedAncestor, boxes, viewport) {
        var basis = parentBox.contentWidth;
        var margin = parseSides(element, 'margin', basis, 0);
        if (element.namespaceURI === HTML_NS && element.localName === 'body' &&
            !hasMarginDeclaration(element)) {
            margin = { top: 8, right: 8, bottom: 8, left: 8 };
        }
        var padding = parseSides(element, 'padding', basis, 0);
        var border = borderSides(element, basis);
        var position = styleValue(element, 'position').toLowerCase();
        if (position === '' && element.namespaceURI === HTML_NS &&
            element.localName === 'dialog') {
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
            var fixedContains = positionedAncestor !== null && positionedAncestor !== undefined &&
                positionedAncestor.kind === 'foreignObject';
            var cb = position === 'fixed' && !fixedContains ? viewport :
                (positionedAncestor ? positionedAncestor.paddingBox : viewport);
            heightBasis = cb.height;
            height = parseLength(styleValue(element, 'height'), heightBasis);
            var left = parseLength(styleValue(element, 'left'), cb.width);
            var top = parseLength(styleValue(element, 'top'), cb.height);
            if (left === null || top === null) {
                var inset = styleValue(element, 'inset');
                if (inset !== '') {
                    var insetParts = splitSides(inset);
                    if (left === null)
                        left = parseLength(insetParts[3], cb.width);
                    if (top === null)
                        top = parseLength(insetParts[0], cb.height);
                }
            }
            if (left === null)
                left = 0;
            if (top === null)
                top = 0;
            borderX = cb.x + left + margin.left;
            borderY = cb.y + top + margin.top;
            if (width === null) {
                contentWidth = 0;
                var children = flatElementChildren(element);
                for (var index = 0; index < children.length; index++) {
                    if (!isRendered(children[index]))
                        continue;
                    contentWidth = Math.max(contentWidth, outerHintWidth(children[index], cb.width));
                }
                if (element.namespaceURI === HTML_NS) {
                    contentWidth = Math.max(contentWidth, htmlTextSize(element).width || 0);
                }
            }
            else {
                contentWidth = Math.max(0, width);
            }
        }
        else {
            borderX = parentBox.contentX + margin.left;
            borderY = flowY + margin.top;
            if (width === null) {
                contentWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right -
                    padding.left - padding.right - border.left - border.right);
            }
            else {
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
        var box = {
            kind: 'block', element: element, x: borderX, y: borderY,
            width: contentWidth + padding.left + padding.right + border.left + border.right,
            height: 0, contentX: borderX + border.left + padding.left,
            contentY: borderY + border.top + padding.top,
            contentWidth: contentWidth, contentHeight: 0,
            margin: margin, padding: padding, border: border,
            heightFixed: height !== null
        };
        box.paddingBox = {
            x: borderX + border.left, y: borderY + border.top,
            width: box.width - border.left - border.right, height: 0
        };
        addHtmlElement(element, box, boxes, viewport, positionedAncestor);
        if (height !== null) {
            box.contentHeight = Math.max(0, height);
            box.height = height + padding.top + padding.bottom + border.top + border.bottom;
            box.paddingBox.height = box.height - border.top - border.bottom;
        }
        if (element.namespaceURI === HTML_NS && element.localName === 'dialog' &&
            absolute) {
            var hasLeft = styleValue(element, 'left') !== '' ||
                styleValue(element, 'inset') !== '' ||
                styleValue(element, 'inset-inline-start') !== '';
            var hasTop = styleValue(element, 'top') !== '' ||
                styleValue(element, 'inset') !== '' ||
                styleValue(element, 'inset-block-start') !== '';
            var modalDialog = typeof element.matches === 'function' &&
                element.matches(':modal') === true;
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
            var relDx = relLeft !== null ? relLeft : (relRight !== null ? -relRight : 0);
            var relDy = relTop !== null ? relTop : (relBottom !== null ? -relBottom : 0);
            if (relDx !== 0 || relDy !== 0)
                shiftSubtree(element, relDx, relDy, boxes);
        }
        return flowY + margin.top + box.height + margin.bottom;
    }
    function layoutSvgChildren(parent, parentBox, boxes, viewport) {
        var children = parent.children;
        if (!children)
            return;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.namespaceURI !== SVG_NS || !isRendered(child))
                continue;
            var name = child.localName;
            if (name !== 'svg' && name !== 'foreignObject')
                continue;
            var basisWidth = parentBox.contentWidth;
            var basisHeight = parentBox.contentHeight;
            var childX = parseLength(child.getAttribute('x'), basisWidth) || 0;
            var childY = parseLength(child.getAttribute('y'), basisHeight) || 0;
            if (name === 'svg') {
                var nested = makeSvgBox(child, parentBox.contentX + childX, parentBox.contentY + childY, basisWidth, basisHeight, viewport, false);
                boxes.set(child, nested);
                layoutSvgChildren(child, nested, boxes, viewport);
            }
            else {
                var margin = parseSides(child, 'margin', basisWidth, 0);
                var padding = parseSides(child, 'padding', basisWidth, 0);
                var border = borderSides(child, basisWidth);
                var width = parseLength(styleValue(child, 'width'), basisWidth);
                var height = parseLength(styleValue(child, 'height'), basisHeight);
                if (width === null)
                    width = parseLength(child.getAttribute('width'), basisWidth);
                if (height === null)
                    height = parseLength(child.getAttribute('height'), basisHeight);
                width = Math.max(0, width === null ? 0 : width);
                height = Math.max(0, height === null ? 0 : height);
                var x = parentBox.contentX + childX + margin.left;
                var y = parentBox.contentY + childY + margin.top;
                var foWidth = width + padding.left + padding.right + border.left + border.right;
                var foHeight = height + padding.top + padding.bottom + border.top + border.bottom;
                var fo = {
                    kind: 'foreignObject', element: child, x: x, y: y,
                    width: foWidth, height: foHeight,
                    contentX: x + border.left + padding.left,
                    contentY: y + border.top + padding.top,
                    contentWidth: width, contentHeight: height,
                    margin: margin, padding: padding, border: border
                };
                fo.paddingBox = {
                    x: x + border.left, y: y + border.top,
                    width: foWidth - border.left - border.right,
                    height: foHeight - border.top - border.bottom
                };
                boxes.set(child, fo);
                layoutHtmlChildren(child, fo, fo, boxes, viewport);
            }
        }
    }
    var BLOCK_HTML = {
        div: true, p: true, ul: true, ol: true, li: true, h1: true, h2: true, h3: true,
        h4: true, h5: true, h6: true, section: true, article: true, header: true,
        footer: true, nav: true, main: true, aside: true, form: true, table: true,
        pre: true, blockquote: true, figure: true, figcaption: true, hr: true,
        fieldset: true, dl: true, dt: true, dd: true, address: true, details: true,
        summary: true, body: true, html: true, head: true, style: true, script: true
    };
    function isInlineHtmlElement(element) {
        if (element.namespaceURI !== HTML_NS)
            return false;
        var display = styleValue(element, 'display').toLowerCase();
        if (display === 'inline' || display === 'inline-block' ||
            display === 'inline-flex' || display === 'inline-grid')
            return true;
        if (display !== '')
            return false;
        return BLOCK_HTML[element.localName] !== true;
    }
    var INLINE_EDGE_CACHE = new WeakMap();
    function inlineEdges(child, basis) {
        var signature = (child.getAttribute('class') || '') + '\u0001' +
            (child.getAttribute('style') || '') + '\u0001' +
            (child.getAttribute('dir') || '') + '\u0001' + basis;
        var cached = INLINE_EDGE_CACHE.get(child);
        if (cached !== undefined && cached.signature === signature)
            return cached.edges;
        var edges = {
            margin: parseSides(child, 'margin', basis, 0),
            padding: parseSides(child, 'padding', basis, 0),
            border: borderSides(child, basis)
        };
        INLINE_EDGE_CACHE.set(child, { signature: signature, edges: edges });
        return edges;
    }
    function shiftBoxY(element, delta, boxes) {
        if (delta === 0)
            return;
        var box = boxes.get(element);
        if (box !== undefined) {
            box.y += delta;
            box.contentY += delta;
            if (box.paddingBox !== undefined)
                box.paddingBox.y += delta;
        }
        var kids = flatElementChildren(element);
        for (var index = 0; index < kids.length; index++) {
            shiftBoxY(kids[index], delta, boxes);
        }
    }
    function placeInlineHtml(child, parentBox, flowY, line, positionedAncestor, boxes, viewport) {
        var basis = parentBox.contentWidth;
        var edges = inlineEdges(child, basis);
        var margin = edges.margin;
        var padding = edges.padding;
        var border = edges.border;
        var layout = (typeof globalThis.__zipSvgHtmlTextLayout === 'function'
            ? globalThis.__zipSvgHtmlTextLayout(child) : { width: 0, height: 0 });
        var contentWidth = Math.max(0, layout.width || 0);
        var contentHeight = Math.max(0, layout.height || 0);
        var inlineCssWidth = parseLength(styleValue(child, 'width'), basis);
        var inlineCssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
        if (inlineCssWidth !== null && inlineCssWidth >= 0)
            contentWidth = inlineCssWidth;
        if (inlineCssHeight !== null && inlineCssHeight >= 0)
            contentHeight = inlineCssHeight;
        if (child.localName === 'object') {
            var cssWidth = parseLength(styleValue(child, 'width'), basis);
            var cssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
            var replaced = objectSizing(child, parentBox, cssWidth, cssHeight, margin);
            if (replaced !== null) {
                contentWidth = replaced.width;
                contentHeight = replaced.height;
            }
        }
        else if (child.localName === 'iframe' || child.localName === 'frame') {
            var frameWidth = parseLength(styleValue(child, 'width'), basis);
            var frameHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
            if (frameWidth === null)
                frameWidth = parseLength(child.getAttribute('width'), basis);
            if (frameHeight === null)
                frameHeight = parseLength(child.getAttribute('height'), parentBox.contentHeight);
            contentWidth = Math.max(0, frameWidth === null ? 300 : frameWidth);
            contentHeight = Math.max(0, frameHeight === null ? 150 : frameHeight);
        }
        if (child.namespaceURI === HTML_NS) {
            var inlineMathKids = flatElementChildren(child);
            var hasInlineMath = false;
            for (var im = 0; im < inlineMathKids.length; im++) {
                if (isMathmlElement(inlineMathKids[im])) {
                    hasInlineMath = true;
                    break;
                }
            }
            if (hasInlineMath && String(child.textContent || '').trim() === '') {
                contentWidth = 0;
            }
            for (var im = 0; im < inlineMathKids.length; im++) {
                if (!isMathmlElement(inlineMathKids[im]))
                    continue;
                var inlineMathNode = buildMathNode(inlineMathKids[im]);
                var inlineMathMargin = parseSides(inlineMathKids[im], 'margin', basis, 0);
                contentWidth = Math.max(contentWidth, inlineMathNode.width + inlineMathMargin.left + inlineMathMargin.right);
                contentHeight = Math.max(contentHeight, inlineMathNode.ascent + inlineMathNode.descent +
                    inlineMathMargin.top + inlineMathMargin.bottom);
            }
        }
        var width = contentWidth + padding.left + padding.right + border.left + border.right;
        var height = contentHeight + padding.top + padding.bottom + border.top + border.bottom;
        var childDisplay = styleValue(child, 'display').toLowerCase();
        var isEmpty = String(child.textContent || '').trim() === '' &&
            flatElementChildren(child).length === 0;
        var bottomBaseline = isEmpty &&
            (childDisplay === 'inline-block' || childDisplay === 'inline-flex' ||
                childDisplay === 'inline-grid' || child.localName === 'object' ||
                child.localName === 'iframe' || child.localName === 'frame');
        var itemAscent;
        var itemDescent;
        if (bottomBaseline) {
            itemAscent = margin.top + height + margin.bottom;
            itemDescent = 0;
        }
        else {
            var contentBaseline = contentHeight * 0.8;
            itemAscent = margin.top + border.top + padding.top + contentBaseline;
            itemDescent = margin.bottom + border.bottom + padding.bottom +
                (contentHeight - contentBaseline);
        }
        if (itemAscent > line.ascent) {
            var delta = itemAscent - line.ascent;
            for (var li = 0; li < line.items.length; li++) {
                shiftBoxY(line.items[li], delta, boxes);
            }
            line.ascent = itemAscent;
        }
        if (itemDescent > line.descent)
            line.descent = itemDescent;
        var boxTop = flowY + (line.ascent - itemAscent);
        var x = parentBox.contentX + line.cursor + margin.left;
        var y = boxTop + margin.top;
        var box = {
            kind: 'inline', element: child, x: x, y: y, width: width, height: height,
            contentX: x + border.left + padding.left,
            contentY: y + border.top + padding.top,
            contentWidth: contentWidth, contentHeight: contentHeight,
            margin: margin, padding: padding, border: border
        };
        box.paddingBox = {
            x: x + border.left, y: y + border.top,
            width: width - border.left - border.right,
            height: height - border.top - border.bottom
        };
        boxes.set(child, box);
        line.items.push(child);
        line.cursor += margin.left + width + margin.right;
        var childPosition = styleValue(child, 'position').toLowerCase();
        var childPositioned = childPosition === 'relative' ? box : positionedAncestor;
        layoutHtmlChildren(child, box, childPositioned, boxes, viewport);
    }
    function layoutHtmlChildren(parent, parentBox, positionedAncestor, boxes, viewport) {
        var flowY = parentBox.contentY;
        var previousBottom = 0;
        var havePrevious = false;
        var line = { cursor: 0, ascent: 0, descent: 0, items: [] };
        function flushLine() {
            var height = line.ascent + line.descent;
            if (height > 0)
                flowY += height;
            line = { cursor: 0, ascent: 0, descent: 0, items: [] };
        }
        var children = flatElementChildren(parent);
        if (!children)
            return flowY;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (!isRendered(child))
                continue;
            if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
                flushLine();
                var svgPosition = styleValue(child, 'position').toLowerCase();
                var svgX = parentBox.contentX;
                var svgY = flowY;
                if (svgPosition === 'absolute' || svgPosition === 'fixed') {
                    var svgCb = svgPosition === 'fixed'
                        ? viewport
                        : (positionedAncestor ? positionedAncestor.paddingBox : viewport);
                    var svgLeft = parseLength(styleValue(child, 'left'), svgCb.width);
                    var svgTop = parseLength(styleValue(child, 'top'), svgCb.height);
                    svgX = svgCb.x + (svgLeft === null ? 0 : svgLeft);
                    svgY = svgCb.y + (svgTop === null ? 0 : svgTop);
                }
                var svgBox = makeSvgBox(child, svgX, svgY, parentBox.contentWidth, parentBox.contentHeight, viewport, false);
                boxes.set(child, svgBox);
                layoutSvgChildren(child, svgBox, boxes, viewport);
                if (svgPosition !== 'absolute' && svgPosition !== 'fixed') {
                    flowY = flowY + svgBox.margin.top + svgBox.height + svgBox.margin.bottom;
                }
            }
            else if (child.namespaceURI === MATHML_NS) {
                var mathDisplay = styleValue(child, 'display').toLowerCase();
                var mathPositionValue = styleValue(child, 'position').toLowerCase();
                var mathOutOfFlow = mathPositionValue === 'absolute' || mathPositionValue === 'fixed';
                var mathChildMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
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
                                mathChildNode.children[mathShift].dx += mathExtra / 2;
                            }
                            mathChildNode.innerWidth = (mathChildNode.innerWidth === undefined
                                ? mathChildNode.width : mathChildNode.innerWidth) + mathExtra;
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
                            shiftBoxY(line.items[mi], mathDelta, boxes);
                        }
                        line.ascent = mathAscent;
                    }
                    if (mathDescent > line.descent)
                        line.descent = mathDescent;
                    var inlineMathX = parentBox.contentX + line.cursor + mathChildMargin.left;
                    placeMathNode(mathChildNode, inlineMathX, flowY + line.ascent, boxes);
                    line.cursor += mathChildMargin.left + mathChildNode.width + mathChildMargin.right;
                    line.items.push(child);
                }
                else {
                    var mathX = parentBox.contentX + mathChildMargin.left;
                    var mathY = flowY + mathChildMargin.top;
                    placeMathNode(mathChildNode, mathX, mathY + mathChildNode.ascent, boxes);
                    if (!mathOutOfFlow) {
                        flowY = mathY + mathChildNode.ascent + mathChildNode.descent + mathChildMargin.bottom;
                    }
                }
            }
            else if (child.namespaceURI === HTML_NS) {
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
                var textNode = parent.childNodes[ti];
                if (textNode.nodeType === 3 && /\S/.test(String(textNode.data || textNode.textContent || ''))) {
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
                }
                else {
                    flowY += textHeight;
                }
            }
        }
        flushLine();
        return flowY;
    }
    var LAYOUT_CACHE = new WeakMap();
    var LAYOUT_ATTRS = ['width', 'height', 'x', 'y', 'rx', 'ry', 'cx', 'cy', 'r',
        'viewBox', 'preserveAspectRatio', 'transform', 'style', 'class', 'hidden',
        'open', 'popover',
        'display', 'position', 'top', 'left', 'right', 'bottom', 'margin',
        'padding', 'border', 'font', 'font-size', 'depth', 'lspace', 'rspace',
        'displaystyle', 'scriptlevel', 'mathsize', 'mathvariant', 'movablelimits',
        'accent', 'accentunder', 'linethickness', 'stretchy', 'symmetric',
        'largeop', 'maxsize', 'minsize', 'voffset'];
    function layoutSignature(root) {
        var parts = [];
        function walk(element) {
            if (element === null || element === undefined || element.nodeType !== 1)
                return;
            var name = element.localName || '';
            if (element.namespaceURI === HTML_NS && SKIP_HTML[name] && name !== 'style')
                return;
            if (element.namespaceURI === SVG_NS && SKIP_SVG[name] && name !== 'style')
                return;
            if (element !== root) {
                var inlineStyle = element.getAttribute ? element.getAttribute('style') : null;
                if (inlineStyle && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inlineStyle)))
                    return;
                if (element.hasAttribute && element.hasAttribute('hidden'))
                    return;
            }
            parts.push(name);
            if (typeof element.getAttribute === 'function') {
                for (var a = 0; a < LAYOUT_ATTRS.length; a++) {
                    var value = element.getAttribute(LAYOUT_ATTRS[a]);
                    if (value !== null && value !== undefined)
                        parts.push(LAYOUT_ATTRS[a] + '=' + value);
                }
            }
            if (name === 'dialog' && typeof element.matches === 'function') {
                try {
                    parts.push('modal=' + (element.matches(':modal') ? '1' : '0'));
                }
                catch (error) { }
            }
            if (typeof element.matches === 'function') {
                try {
                    parts.push('popoveropen=' + (element.matches(':popover-open') ? '1' : '0'));
                }
                catch (error) { }
            }
            if (name === 'style' && element.textContent)
                parts.push('t=' + element.textContent.length + ':' + element.textContent.slice(0, 4096));
            if (name === 'object') {
                try {
                    var content = element.contentDocument;
                    var contentRoot = content && content.documentElement;
                    if (contentRoot) {
                        parts.push('cd=' + String(contentRoot.getAttribute('width')) + '|' +
                            String(contentRoot.getAttribute('height')) + '|' +
                            String(contentRoot.getAttribute('viewBox')));
                    }
                }
                catch (error) { }
            }
            var children = flatElementChildren(element);
            parts.push('[');
            for (var c = 0; c < children.length; c++)
                walk(children[c]);
            parts.push(']');
        }
        walk(root);
        return parts.join('\u0001');
    }
    function layoutDocumentBoxes(target) {
        var document_ = target.ownerDocument || globalThis.document;
        var root = document_ && document_.documentElement;
        if (!root)
            return new Map();
        var viewport = viewportRect();
        var signature = viewport.width + 'x' + viewport.height + '|' + layoutSignature(root);
        var layoutCached = LAYOUT_CACHE.get(root);
        if (layoutCached !== undefined && layoutCached.signature === signature) {
            return layoutCached.boxes;
        }
        var boxes = new Map();
        if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
            var rootBox;
            if (frameViewportRect() !== null) {
                rootBox = {
                    kind: 'svg', element: root, x: 0, y: 0,
                    width: viewport.width, height: viewport.height,
                    contentX: 0, contentY: 0,
                    contentWidth: viewport.width, contentHeight: viewport.height,
                    margin: { top: 0, right: 0, bottom: 0, left: 0 },
                    padding: { top: 0, right: 0, bottom: 0, left: 0 },
                    border: { top: 0, right: 0, bottom: 0, left: 0 },
                    paddingBox: { x: 0, y: 0, width: viewport.width, height: viewport.height }
                };
            }
            else {
                rootBox = makeSvgBox(root, 0, 0, viewport.width, viewport.height, viewport, true);
            }
            boxes.set(root, rootBox);
            layoutSvgChildren(root, rootBox, boxes, viewport);
            LAYOUT_CACHE.set(root, { signature: signature, boxes: boxes });
            return boxes;
        }
        var htmlBox = {
            kind: 'root', element: root, x: 0, y: 0,
            width: viewport.width, height: viewport.height,
            contentX: 0, contentY: 0,
            contentWidth: viewport.width, contentHeight: viewport.height,
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            border: { top: 0, right: 0, bottom: 0, left: 0 },
            paddingBox: { x: 0, y: 0, width: viewport.width, height: viewport.height }
        };
        boxes.set(root, htmlBox);
        layoutHtmlChildren(root, htmlBox, null, boxes, viewport);
        LAYOUT_CACHE.set(root, { signature: signature, boxes: boxes });
        return boxes;
    }
    function inSkippedSubtree(element) {
        var node = element;
        while (node && node.nodeType === 1) {
            var name = node.localName || '';
            if (node.namespaceURI === SVG_NS && SKIP_SVG[name])
                return true;
            var display = styleValue(node, 'display').toLowerCase();
            if (display === 'none')
                return true;
            if (typeof API.presentation === 'function') {
                var rawDisplay = API.presentation(node, 'display');
                if (rawDisplay !== null && rawDisplay !== undefined &&
                    String(rawDisplay).trim().toLowerCase() === 'none')
                    return true;
            }
            node = node.parentNode;
        }
        return false;
    }
    function clientRect(x, y, width, height) {
        return {
            x: x, y: y, width: width, height: height,
            top: y, left: x, right: x + width, bottom: y + height,
            toJSON: function () {
                return { x: this.x, y: this.y, width: this.width, height: this.height,
                    top: this.top, left: this.left, right: this.right, bottom: this.bottom };
            }
        };
    }
    function transformedRect(box, matrix) {
        var points = [
            [box.x, box.y],
            [box.x + box.width, box.y],
            [box.x, box.y + box.height],
            [box.x + box.width, box.y + box.height]
        ];
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var index = 0; index < points.length; index++) {
            var x = matrix.a * points[index][0] + matrix.c * points[index][1] + matrix.e;
            var y = matrix.b * points[index][0] + matrix.d * points[index][1] + matrix.f;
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
    function boxOf(x, y, width, height) {
        return { x: x, y: y, width: width, height: height };
    }
    function elementClientRect(element) {
        if (element.isConnected !== true)
            return null;
        if (inSkippedSubtree(element))
            return null;
        var boxes = layoutDocumentBoxes(element);
        var box = boxes.get(element);
        if (box !== undefined) {
            var resultBox = boxOf(box.x, box.y, box.width, box.height);
            var appliedCss = false;
            var transformText = styleValue(element, 'transform');
            if (transformText !== '' && transformText.toLowerCase() !== 'none' &&
                typeof API.parseCssTransform === 'function') {
                var matrix = API.parseCssTransform(transformText, resultBox);
                if (Array.isArray(matrix)) {
                    matrix = { a: matrix[0], b: matrix[1], c: matrix[2],
                        d: matrix[3], e: matrix[4], f: matrix[5] };
                }
                if (matrix !== null) {
                    resultBox = transformedRect(resultBox, matrix);
                    appliedCss = true;
                }
            }
            if (!appliedCss && element.namespaceURI === SVG_NS &&
                typeof API.parseTransform === 'function') {
                var transformAttribute = element.getAttribute('transform');
                if (transformAttribute !== null && transformAttribute !== undefined &&
                    String(transformAttribute).trim() !== '') {
                    var svgMatrix = API.parseTransform(transformAttribute);
                    if (svgMatrix !== null) {
                        resultBox = transformedRect(resultBox, { a: svgMatrix[0], b: svgMatrix[1], c: svgMatrix[2],
                            d: svgMatrix[3], e: svgMatrix[4], f: svgMatrix[5] });
                    }
                }
            }
            return resultBox;
        }
        if (element.namespaceURI !== SVG_NS)
            return null;
        if (typeof element.getBBox !== 'function')
            return null;
        var bbox = element.getBBox({ fill: true, stroke: true, markers: true });
        if (bbox === null || bbox === undefined)
            return null;
        var local = boxOf(bbox.x, bbox.y, bbox.width, bbox.height);
        if (typeof element.getScreenCTM === 'function') {
            var matrix = element.getScreenCTM();
            if (matrix !== null && matrix !== undefined) {
                return transformedRect(local, matrix);
            }
        }
        return local;
    }
    var previousRect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
        configurable: true, enumerable: true, writable: true,
        value: function () {
            if (this !== null && typeof this === 'object' && this.nodeType === 1) {
                var box = elementClientRect(this);
                if (box !== null)
                    return clientRect(box.x, box.y, box.width, box.height);
            }
            if (previousRect && typeof previousRect.value === 'function') {
                return previousRect.value.apply(this, arguments);
            }
            return clientRect(0, 0, 0, 0);
        }
    });
    var previousRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
    Object.defineProperty(Element.prototype, 'getClientRects', {
        configurable: true, enumerable: true, writable: true,
        value: function () {
            if (this !== null && typeof this === 'object' && this.nodeType === 1) {
                if (this.namespaceURI === SVG_NS || this.namespaceURI === HTML_NS ||
                    this.namespaceURI === MATHML_NS) {
                    var box = elementClientRect(this);
                    if (box === null) {
                        var empty = [];
                        empty.item = function (index) { return this[index] || null; };
                        return empty;
                    }
                    var rect = clientRect(box.x, box.y, box.width, box.height);
                    var list = [rect];
                    list.item = function (index) { return this[index] || null; };
                    return list;
                }
            }
            if (previousRects && typeof previousRects.value === 'function') {
                return previousRects.value.apply(this, arguments);
            }
            var list = [clientRect(0, 0, 0, 0)];
            list.item = function (index) { return this[index] || null; };
            return list;
        }
    });
    function offsetBox(element) {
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
        configurable: true, enumerable: true,
        get: function () {
            if (this === null || typeof this !== 'object' || this.nodeType !== 1)
                return null;
            var ownPosition = styleValue(this, 'position').toLowerCase();
            var parent = this.parentElement;
            while (parent !== null && parent !== undefined) {
                if (parent.localName === 'foreignObject')
                    return parent;
                var position = styleValue(parent, 'position').toLowerCase();
                if (ownPosition !== 'fixed' &&
                    (position === 'absolute' || position === 'relative' ||
                        position === 'fixed' || position === 'sticky' ||
                        parent.localName === 'body' || parent.localName === 'html')) {
                    return parent;
                }
                parent = parent.parentElement;
            }
            return null;
        }
    });
    ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop'].forEach(function (name) {
        var prop = name === 'offsetWidth' ? 'width' : name === 'offsetHeight' ? 'height'
            : name === 'offsetLeft' ? 'left' : 'top';
        Object.defineProperty(Element.prototype, name, {
            configurable: true, enumerable: true,
            get: function () {
                if (this === null || typeof this !== 'object' || this.nodeType !== 1)
                    return 0;
                var box = offsetBox(this);
                return Math.round(box[prop]);
            }
        });
    });
    function clientSize(element, axis) {
        if (element === null || typeof element !== 'object' || element.nodeType !== 1)
            return 0;
        if (element.localName === 'img' &&
            typeof globalThis.__zipImageNaturalSize === 'function') {
            var natural = null;
            try {
                natural = globalThis.__zipImageNaturalSize(element);
            }
            catch (error) {
                natural = null;
            }
            if (natural !== null && natural !== undefined && natural[axis] > 0) {
                var attribute = element.getAttribute(axis === 'width' ? 'width' : 'height');
                if (attribute === null || String(attribute).trim() === '') {
                    return Math.round(natural[axis]);
                }
            }
        }
        var box = elementClientRect(element);
        if (box === null)
            return 0;
        return Math.round(box[axis] || 0);
    }
    ['clientWidth', 'clientHeight'].forEach(function (name) {
        var axis = name === 'clientWidth' ? 'width' : 'height';
        Object.defineProperty(Element.prototype, name, {
            configurable: true, enumerable: true,
            get: function () { return clientSize(this, axis); }
        });
    });
    var SCROLL = new WeakMap();
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')) {
        Object.defineProperty(Element.prototype, 'scrollTop', {
            configurable: true, enumerable: true,
            get: function () {
                var doc = this && this.ownerDocument;
                if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
                    typeof globalThis.scrollY === 'number') {
                    return globalThis.scrollY;
                }
                var value = SCROLL.get(this);
                return value && typeof value.top === 'number' ? value.top : 0;
            },
            set: function (value) {
                var doc = this && this.ownerDocument;
                if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
                    typeof globalThis.scrollTo === 'function') {
                    globalThis.scrollTo(typeof globalThis.scrollX === 'number' ? globalThis.scrollX : 0, Number(value) || 0);
                    return;
                }
                var state = SCROLL.get(this) || { top: 0, left: 0 };
                state.top = Number(value) || 0;
                SCROLL.set(this, state);
            }
        });
    }
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')) {
        Object.defineProperty(Element.prototype, 'scrollLeft', {
            configurable: true, enumerable: true,
            get: function () {
                var doc = this && this.ownerDocument;
                if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
                    typeof globalThis.scrollX === 'number') {
                    return globalThis.scrollX;
                }
                var value = SCROLL.get(this);
                return value && typeof value.left === 'number' ? value.left : 0;
            },
            set: function (value) {
                var doc = this && this.ownerDocument;
                if (doc && (this === doc.documentElement || this === doc.scrollingElement) &&
                    typeof globalThis.scrollTo === 'function') {
                    globalThis.scrollTo(Number(value) || 0, typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0);
                    return;
                }
                var state = SCROLL.get(this) || { top: 0, left: 0 };
                state.left = Number(value) || 0;
                SCROLL.set(this, state);
            }
        });
    }
    function scrollExtent(element, axis) {
        var row = tableRow(element);
        var own = row.get(element);
        if (!own)
            return 0;
        return { x: own.x, y: own.y, width: 0, height: 0 };
    }
    function tableRow(element) { return new Map(); }
    function scrollSize(element, horizontal) {
        var origin = layoutDocumentBoxes(element).get(element);
        var baseWidth = origin !== undefined ? origin.width : 0;
        var baseHeight = origin !== undefined ? origin.height : 0;
        var extent = 0;
        var all = typeof element.querySelectorAll === 'function'
            ? element.querySelectorAll('*') : [];
        for (var index = 0; index < all.length; index++) {
            var childBox = elementClientRect(all[index]);
            if (childBox === null)
                continue;
            if (horizontal) {
                var right = childBox.x + childBox.width;
                var left = origin !== undefined ? origin.x : 0;
                if (right - left > extent)
                    extent = right - left;
            }
            else {
                var bottom = childBox.y + childBox.height;
                var top = origin !== undefined ? origin.y : 0;
                if (bottom - top > extent)
                    extent = bottom - top;
            }
        }
        return Math.max(horizontal ? baseWidth : baseHeight, extent);
    }
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')) {
        Object.defineProperty(Element.prototype, 'scrollWidth', {
            configurable: true, enumerable: true,
            get: function () { return scrollSize(this, true); }
        });
    }
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')) {
        Object.defineProperty(Element.prototype, 'scrollHeight', {
            configurable: true, enumerable: true,
            get: function () { return scrollSize(this, false); }
        });
    }
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', {
            configurable: true, enumerable: true, writable: true,
            value: function () {
                if (this === null || typeof this !== 'object' || this.nodeType !== 1)
                    return;
                var rect = elementClientRect(this);
                if (rect === null)
                    return;
                var node = this.parentNode;
                while (node !== null && node !== undefined && node.nodeType === 1) {
                    var overflow = styleValue(node, 'overflow');
                    if (overflow === '')
                        overflow = styleValue(node, 'overflow-y');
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
            }
        });
    }
    API.styleValue = styleValue;
    API.parseCssLength = parseLength;
    API.layoutBoxes = layoutDocumentBoxes;
    API.viewportRect = viewportRect;
    API.elementClientRect = elementClientRect;
})();
