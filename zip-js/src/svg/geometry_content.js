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

  function firstNumberList(text, basis, fontSize) {
    if (text === null || text === undefined) return null;
    var parts = String(text).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
    if (parts.length === 0 || parts[0] === '') return null;
    var emMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(parts[0]);
    if (emMatch !== null && Number.isFinite(fontSize)) {
      return Number(emMatch[1]) * fontSize;
    }
    return parseNumberText(parts[0], basis);
  }
  function computedStyleValue(element, name) {
    var hitStyles = globalThis.__zipSvgHitStyles;
    if (hitStyles instanceof Map) {
      var snapshot = hitStyles.get(element);
      if (snapshot === undefined) {
        snapshot = typeof globalThis.__zipComputedSnapshot === 'function'
          ? globalThis.__zipComputedSnapshot(element) : null;
        if (snapshot !== null) hitStyles.set(element, snapshot);
      }
      if (snapshot !== null) {
        var snapValue = snapshot[name];
        if (snapValue === undefined || snapValue === null) return null;
        var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
        return snapText === '' ? null : snapText;
      }
    }
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    var getter = view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle : globalThis.getComputedStyle;
    if (typeof getter !== 'function') return null;
    try {
      var declaration = getter(element);
      if (!declaration || typeof declaration.getPropertyValue !== 'function') return null;
      var value = declaration.getPropertyValue(name);
      if (value === null || value === undefined) return null;
      var text = String(value).replace(/^\s+|\s+$/g, '');
      return text === '' ? null : text;
    } catch (error) {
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
    return {size: size, family: family === '' ? null : family};
  }

  function fontOf(element, inherited) {
    var font = {size: inherited ? inherited.size : 16, ahem: inherited ? inherited.ahem : false};
    var sizeText = computedStyleValue(element, 'font-size') || styleValue(element, 'font-size');
    var family = computedStyleValue(element, 'font-family') || styleValue(element, 'font-family');
    if (sizeText === null || family === null) {
      var shorthand = computedStyleValue(element, 'font') || styleValue(element, 'font');
      if (shorthand !== null) {
        var parsedFont = parseFontShorthand(shorthand);
        if (sizeText === null) sizeText = parsedFont.size;
        if (family === null) family = parsedFont.family;
      }
    }
    if (sizeText !== null && String(sizeText).trim() !== '') {
      var trimmed = String(sizeText).trim();
      var value;
      if (trimmed.slice(-1) === '%') {
        value = parseNumberText(trimmed, font.size);
      } else {
        value = parseNumberText(trimmed);
      }
      if (value !== null && value > 0) font.size = value;
    }
    if (family !== null && String(family).trim() !== '') {
      font.family = String(family);
    } else if (inherited && inherited.family !== undefined) {
      font.family = inherited.family;
    }
    if (font.family !== undefined) {
      font.ahem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(font.family);
    }
    font.advance = font.ahem ? font.size : font.size * 0.6;
    return font;
  }

  function inheritedFont(element) {
    var chain = [];
    var node = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      chain.push(node);
      if (node.localName === 'text') break;
      node = node.parentNode;
    }
    var font = {size: 16, ahem: false, advance: 9.6};
    for (var index = chain.length - 1; index >= 0; index--) {
      font = fontOf(chain[index], font);
    }
    return font;
  }

  function attributeValue(element, name) {
    if (typeof API.attributeText === 'function') return API.attributeText(element, name);
    return element.getAttribute(name);
  }
  function applyPosition(element, state, fontSize) {
    var x = firstNumberList(attributeValue(element, 'x'), undefined, fontSize);
    var y = firstNumberList(attributeValue(element, 'y'), undefined, fontSize);
    var dx = firstNumberList(attributeValue(element, 'dx'), undefined, fontSize);
    var dy = firstNumberList(attributeValue(element, 'dy'), undefined, fontSize);
    if (x !== null) state.x = x;
    if (y !== null) state.y = y;
    if (dx !== null) state.x += dx;
    if (dy !== null) state.y += dy;
  }

  function resolveElementById(element, id) {
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ && typeof document_.getElementById === 'function') {
      var found = document_.getElementById(id);
      if (found !== null && found !== undefined) return found;
    }
    var node = document_ && document_.documentElement;
    if (!node) return null;
    var stack = [node];
    while (stack.length > 0) {
      var current = stack.pop();
      if (current.nodeType === 1 && current.getAttribute('id') === id) return current;
      var children = current.childNodes;
      if (children) {
        for (var index = children.length - 1; index >= 0; index--) stack.push(children[index]);
      }
    }
    return null;
  }
  function resolveTextPathGeometry(textPath) {
    var raw = textPath.getAttribute('path');
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      var inline = globalThis.__zipSvgPathGeometry(String(raw));
      if (inline !== null) return inline;
    }
    var href = textPath.getAttribute('href');
    if (href === null || href === undefined) {
      try { href = textPath.getAttributeNS(XLINK_NS, 'href'); } catch (error) { href = null; }
      if (href === null || href === undefined) href = textPath.getAttribute('xlink:href');
    }
    if (href === null || href === undefined) return null;
    var link = String(href).replace(/^\s+|\s+$/g, '');
    if (link.charAt(0) !== '#') return null;
    var target = resolveElementById(textPath, link.slice(1));
    if (target === null || typeof API.shapeGeometry !== 'function') return null;
    return API.shapeGeometry(target);
  }
  function geometryStartPoint(geometry) {
    if (geometry === null || geometry === undefined) return null;
    if (geometry.point !== undefined && geometry.point !== null &&
        Number.isFinite(geometry.point.x) && Number.isFinite(geometry.point.y)) {
      return {x: geometry.point.x, y: geometry.point.y};
    }
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var points = subpaths[s].points || [];
      if (points.length > 0) return {x: points[0].x, y: points[0].y};
      var segments = subpaths[s].segments || [];
      if (segments.length > 0) return {x: segments[0].x0, y: segments[0].y0};
    }
    return null;
  }
  function geometryPointAt(geometry, distance) {
    var total = API.geometryTotal ? API.geometryTotal(geometry) : 0;
    var start = geometryStartPoint(geometry);
    if (!(total > 0)) return start;
    var remaining = Math.min(total, Math.max(0, distance));
    var last = start;
    var subpaths = geometry.subpaths || [];
    for (var s = 0; s < subpaths.length; s++) {
      var segments = subpaths[s].segments || [];
      for (var index = 0; index < segments.length; index++) {
        var segment = segments[index];
        var length = API.segmentLength(segment);
        if (!(length > 0)) continue;
        last = {x: segment.x1, y: segment.y1};
        if (remaining <= length + 1e-9) {
          var t = Math.min(1, Math.max(0, remaining / length));
          if (segment.type !== 'line' && segment.type !== 'arc') {
            var low = 0, high = 1;
            for (var step = 0; step < 20; step++) {
              var middle = (low + high) / 2;
              if (API.segmentRangeLength(segment, 0, middle) < remaining) low = middle;
              else high = middle;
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
    if (before === null || after === null) return 0;
    var dx = after.x - before.x;
    var dy = after.y - before.y;
    if (dx === 0 && dy === 0) return 0;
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
      if (points[index][0] < minX) minX = points[index][0];
      if (points[index][0] > maxX) maxX = points[index][0];
      if (points[index][1] < minY) minY = points[index][1];
      if (points[index][1] > maxY) maxY = points[index][1];
    }
    return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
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
      if (letterValue !== null) total += letterValue;
    }
    if (character === ' ' && word !== null && String(word).trim() !== '' &&
        String(word).trim().toLowerCase() !== 'normal') {
      var wordValue = parseNumberText(String(word).trim(), font.size);
      if (wordValue !== null) total += wordValue;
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
    if (value === 'middle' || value === 'central') return font.size * 0.3;
    if (value === 'hanging' || value === 'text-before-edge' ||
        value === 'text-top') return font.size * 0.8;
    if (value === 'ideographic' || value === 'text-after-edge' ||
        value === 'text-bottom') return -font.size * 0.2;
    return 0;
  }
  function countCharsUnder(element) {
    var total = 0;
    var children = element.childNodes;
    if (!children) return 0;
    for (var index = 0; index < children.length; index++) {
      var node = children[index];
      if (node.nodeType === 3) {
        var content = node.textContent;
        if (content !== null && content !== undefined) {
          var text = String(content).replace(/[\t\n\r ]+/g, ' ').replace(/^ +| +$/g, '');
          total += text.length;
        }
      } else if (node.nodeType === 1 && node.namespaceURI === SVG_NS) {
        total += countCharsUnder(node);
      }
    }
    return total;
  }
  function isInside(node, ancestor) {
    var current = node;
    while (current !== null && current !== undefined) {
      if (current === ancestor) return true;
      current = current.parentNode;
    }
    return false;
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
    var runs = [];
    var state = {x: 0, y: 0};
    var rootFont = inheritedFont(root);
    applyPosition(root, state, rootFont.size);
    function walk(parent, font, pathContext) {
      var children = parent.childNodes;
      if (children === null || children === undefined) return;
      for (var index = 0; index < children.length; index++) {
        var node = children[index];
        if (node.nodeType === 3) {
          var content = node.textContent;
          if (content === null || content === undefined) continue;
          var text = String(content).replace(/[\t\n\r ]+/g, ' ').replace(/^ +| +$/g, '');
          if (text === '') continue;
          var ascent = font.size * 0.8;
          var descent = font.size * 0.2;
          var chars = [];
          var run = {node: node, text: text, element: parent, chars: chars,
                     font: font, onPath: pathContext !== null};
          if (pathContext !== null) {
            for (var c = 0; c < text.length; c++) {
              var distance = pathContext.distance;
              var start = geometryPointAt(pathContext.geometry, distance);
              var end = geometryPointAt(pathContext.geometry, distance + pathContext.advance);
              if (start === null) start = {x: 0, y: 0};
              if (end === null) end = start;
              if (pathContext.total <= 0) end = start;
              var rotation = pathContext.total > 0
                ? geometryRotationAt(pathContext.geometry, distance) : 0;
              var box = glyphBox(start, end, rotation, ascent, descent);
              var pathSpacing = spacingAfter(parent, text.charAt(c), font);
              chars.push({char: text.charAt(c), x: start.x, y: start.y,
                          endX: end.x, endY: end.y, rotation: rotation,
                          advance: pathContext.advance,
                          length: pathContext.advance + pathSpacing,
                          box: box, run: run});
              pathContext.distance += pathContext.advance + pathSpacing;
            }
          } else {
            var advance = font.advance;
            var cursor = state.x;
            var shift = baselineOffset(parent, font);
            for (var k = 0; k < text.length; k++) {
              var glyph = {x: cursor, y: state.y + shift - ascent, width: advance,
                           height: ascent + descent};
              var letterStep = advance + spacingAfter(parent, text.charAt(k), font);
              chars.push({char: text.charAt(k), x: cursor, y: state.y,
                          endX: cursor + advance, endY: state.y, rotation: 0,
                          advance: advance, length: letterStep,
                          box: glyph, run: run});
              cursor += letterStep;
            }
            state.x = cursor;
          }
          runs.push(run);
        } else if (node.nodeType === 1 && node.namespaceURI === SVG_NS) {
          var childFont = fontOf(node, font);
          if (node.localName === 'textPath') {
            var geometry = resolveTextPathGeometry(node);
            var total = geometry === null || !API.geometryTotal ? 0 : API.geometryTotal(geometry);
            var startRaw = attributeValue(node, 'startOffset');
            var startOffset = 0;
            if (startRaw !== null && startRaw !== undefined && String(startRaw).trim() !== '') {
              var parsedOffset = parseNumberText(String(startRaw).trim(), total);
              if (parsedOffset !== null) startOffset = parsedOffset;
            }
            var charCount = countCharsUnder(node);
            var naturalAdvance = childFont.advance;
            var naturalWidth = charCount * naturalAdvance;
            var textLengthRaw = attributeValue(node, 'textLength');
            var textLength = textLengthRaw === null || textLengthRaw === undefined
              ? null : parseNumberText(String(textLengthRaw).trim(), naturalWidth);
            var effectiveWidth = textLength !== null && textLength >= 0
              ? textLength : naturalWidth;
            var perChar = charCount > 0 ? effectiveWidth / charCount : naturalAdvance;
            var anchor = inheritedAttribute(node, 'text-anchor', 'start');
            if (anchor === 'middle') startOffset -= effectiveWidth / 2;
            else if (anchor === 'end') startOffset -= effectiveWidth;
            var context = {geometry: geometry, total: total, distance: startOffset,
                           advance: perChar};
            walk(node, childFont, context);
          } else {
            if (node.localName === 'tspan' || node.localName === 'a') {
              applyPosition(node, state, childFont.size);
            }
            walk(node, childFont, pathContext);
          }
        }
      }
    }
    walk(root, rootFont, null);
    return {root: root, runs: runs};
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
    return {layout: layout, runs: selected};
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
  function rangeClientRect(startNode, startOffset, endNode, endOffset) {
    if (!startNode || !endNode || startNode.nodeType !== 3 || endNode.nodeType !== 3) return null;
    var textElement = startNode.parentNode;
    while (textElement && textElement.nodeType === 1 && textElement.localName !== 'text') {
      textElement = textElement.parentNode;
    }
    if (!textElement || textElement.nodeType !== 1) return null;
    var layout = buildTextLayout(textElement);
    var startIndex = -1, endIndex = -1;
    for (var index = 0; index < layout.runs.length; index++) {
      if (layout.runs[index].node === startNode) startIndex = index;
      if (layout.runs[index].node === endNode) endIndex = index;
    }
    if (startIndex < 0 || endIndex < 0 || endIndex < startIndex) return null;
    var result = null;
    for (var r = startIndex; r <= endIndex; r++) {
      var run = layout.runs[r];
      var from = r === startIndex ? Number(startOffset) || 0 : 0;
      var to = r === endIndex ? Number(endOffset) || 0 : run.text.length;
      if (from < 0) from = 0;
      if (to > run.text.length) to = run.text.length;
      for (var c = from; c < to; c++) {
        result = unionBox(result, run.chars[c].box);
      }
    }
    if (result === null) return null;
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
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
      }
    }
    return {x: result.x, y: result.y, width: result.width, height: result.height};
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
      if (c0 < 0 || c1 < 0) break;
      out += String.fromCharCode((c0 << 2) | (c1 >> 4));
      if (c2 >= 0) out += String.fromCharCode(((c1 & 15) << 4) | (c2 >> 2));
      if (c2 >= 0 && c3 >= 0) out += String.fromCharCode(((c2 & 3) << 6) | c3);
    }
    return out;
  }
  function parsePng(text) {
    if (text.length < 24) return null;
    if (byteAt(text, 0) !== 137 || byteAt(text, 1) !== 80 ||
        byteAt(text, 2) !== 78 || byteAt(text, 3) !== 71) return null;
    var width = readU32(text, 16);
    var height = readU32(text, 20);
    if (!(width > 0) || !(height > 0)) return null;
    return {width: width, height: height};
  }
  function parseGif(text) {
    if (text.length < 10) return null;
    if (byteAt(text, 0) !== 71 || byteAt(text, 1) !== 73 || byteAt(text, 2) !== 70) return null;
    var width = byteAt(text, 6) | (byteAt(text, 7) << 8);
    var height = byteAt(text, 8) | (byteAt(text, 9) << 8);
    if (!(width > 0) || !(height > 0)) return null;
    return {width: width, height: height};
  }
  function parseSvg(text) {
    var tag = /<svg\b([^>]*)>/i.exec(text);
    if (tag === null) return null;
    var attrs = tag[1];
    function attribute(name) {
      var pattern = new RegExp('(^|\\s)' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
      var match = pattern.exec(attrs);
      return match === null ? null : match[2];
    }
    var width = parseNumberText(attribute('width'));
    var height = parseNumberText(attribute('height'));
    if (width !== null && height !== null && width > 0 && height > 0) {
      return {width: width, height: height};
    }
    var ratio = null;
    var viewBox = attribute('viewBox') || attribute('viewbox');
    if (viewBox !== null) {
      var parts = viewBox.replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = Number(parts[2]), vh = Number(parts[3]);
        if (vw > 0 && vh > 0) ratio = vw / vh;
      }
    }
    var hasWidth = width !== null && width > 0;
    var hasHeight = height !== null && height > 0;
    if (hasWidth && hasHeight) return {width: width, height: height};
    if (hasWidth) {
      return {width: width, height: ratio === null ? 150 : width / ratio};
    }
    if (hasHeight) {
      return {width: ratio === null ? 300 : height * ratio, height: height};
    }
    if (ratio === null) return {width: 300, height: 150, noRatio: true};
    return {width: 300, height: 300 / ratio};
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
    } catch (error) {}
    return href;
  }
  function loadText(element, href, url) {
    if (/^data:/i.test(href)) {
      var comma = href.indexOf(',');
      if (comma < 0) return null;
      var meta = href.slice(5, comma);
      var data = href.slice(comma + 1);
      if (/;base64/i.test(meta)) {
        if (typeof globalThis.atob === 'function') {
          try { return globalThis.atob(data.replace(/\s+/g, '')); } catch (error) {}
        }
        return decodeBase64(data);
      }
      if (/image\/svg\+xml/i.test(meta) || !/image\//i.test(meta)) {
        try { return decodeURIComponent(data); } catch (error) { return data; }
      }
      return null;
    }
    if (typeof globalThis.__zipFetchSync !== 'function') return null;
    try {
      var doc = element.ownerDocument || globalThis.document;
      var referrer = doc && typeof doc.baseURI === 'string' ? doc.baseURI : '';
      var answer = globalThis.__zipFetchSync('GET', url, '', null, 'follow',
        referrer, '', '', 'same-origin', 'cors', false);
      if (answer === null || answer === undefined) return null;
      var status = typeof answer[1] === 'number' ? answer[1] : 0;
      if (status !== 0 && (status < 200 || status >= 300)) return null;
      return typeof answer[4] === 'string' ? answer[4] : null;
    } catch (error) {
      return null;
    }
  }

  function imageIntrinsic(element) {
    var href = element.getAttribute('href');
    if (href === null || href === undefined) {
      try {
        href = element.getAttributeNS(XLINK_NS, 'href');
      } catch (error) {
        href = null;
      }
    }
    if (href === null || href === undefined) {
      href = element.getAttribute('xlink:href');
    }
    if (href === null || href === undefined) return null;
    href = String(href).replace(/^\s+|\s+$/g, '');
    if (href === '') return null;
    var key = /^data:/i.test(href) ? href : resolvedUrl(element, href);
    if (INTRINSIC_CACHE.has(key)) return INTRINSIC_CACHE.get(key);
    var bytes = loadText(element, href, key);
    var size = bytes === null ? null : parseImageBytes(bytes);
    if (INTRINSIC_CACHE.size >= 64) {
      var first = INTRINSIC_CACHE.keys().next();
      if (!first.done) INTRINSIC_CACHE.delete(first.value);
    }
    INTRINSIC_CACHE.set(key, size);
    return size;
  }

  function invertMatrix(matrix) {
    var determinant = matrix.a * matrix.d - matrix.b * matrix.c;
    if (!(Math.abs(determinant) > 1e-12)) return null;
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
    if (!document_ || typeof document_.querySelectorAll !== 'function') return null;
    var texts = document_.querySelectorAll('text');
    for (var t = 0; t < texts.length; t++) {
      var textElement = texts[t];
      var layout = buildTextLayout(textElement);
      var matrix = typeof textElement.getScreenCTM === 'function'
        ? textElement.getScreenCTM() : null;
      var localX = clientX, localY = clientY;
      if (matrix !== null && matrix !== undefined) {
        var inverse = invertMatrix(matrix);
        if (inverse === null) continue;
        localX = inverse.a * clientX + inverse.c * clientY + inverse.e;
        localY = inverse.b * clientX + inverse.d * clientY + inverse.f;
      }
      for (var r = 0; r < layout.runs.length; r++) {
        var run = layout.runs[r];
        for (var c = 0; c < run.chars.length; c++) {
          var box = run.chars[c].box;
          if (localX >= box.x && localX <= box.x + box.width &&
              localY >= box.y && localY <= box.y + box.height) {
            return {offsetNode: run.node, offset: c};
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
    } catch (error) {}
  }
  if (typeof globalThis.Document === 'function' && globalThis.Document.prototype &&
      typeof globalThis.Document.prototype.caretPositionFromPoint !== 'function') {
    try {
      Object.defineProperty(globalThis.Document.prototype, 'caretPositionFromPoint', {
        configurable: true, writable: true,
        value: function (x, y) {
          if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
          return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
        }
      });
    } catch (error) {}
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
    if (matrix === null || matrix === undefined) return box;
    var points = [
      [box.x, box.y], [box.x + box.width, box.y],
      [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]
    ];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var index = 0; index < points.length; index++) {
      var point = transformPoint(matrix, points[index][0], points[index][1]);
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
    return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
  }
  globalThis.__zipSvgBoxToClient = boxToClient;

  globalThis.__zipSvgTextBox = textBox;
  globalThis.__zipSvgTextChars = textChars;
  globalThis.__zipSvgTextFont = inheritedFont;
  globalThis.__zipSvgRangeClientRect = rangeClientRect;
  globalThis.__zipSvgImageIntrinsic = imageIntrinsic;
})();
