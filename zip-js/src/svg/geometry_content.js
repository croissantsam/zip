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

  function firstNumberList(text, basis) {
    if (text === null || text === undefined) return null;
    var parts = String(text).replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
    if (parts.length === 0 || parts[0] === '') return null;
    return parseNumberText(parts[0], basis);
  }

  function fontOf(element, inherited) {
    var font = {size: inherited ? inherited.size : 16, ahem: inherited ? inherited.ahem : false};
    var sizeText = styleValue(element, 'font-size');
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
    var family = styleValue(element, 'font-family');
    if (family !== null && String(family).trim() !== '') {
      font.family = String(family);
    } else if (inherited && inherited.family !== undefined) {
      font.family = inherited.family;
    }
    if (font.family !== undefined) {
      font.ahem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(font.family);
    }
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
    var font = {size: 16, ahem: false};
    for (var index = chain.length - 1; index >= 0; index--) {
      font = fontOf(chain[index], font);
    }
    return font;
  }

  function applyPosition(element, state) {
    var x = firstNumberList(element.getAttribute('x'));
    var y = firstNumberList(element.getAttribute('y'));
    var dx = firstNumberList(element.getAttribute('dx'));
    var dy = firstNumberList(element.getAttribute('dy'));
    if (x !== null) state.x = x;
    if (y !== null) state.y = y;
    if (dx !== null) state.x += dx;
    if (dy !== null) state.y += dy;
  }

  function textBox(element) {
    var target = element;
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
    var boxes = new Map();
    var state = {x: 0, y: 0};
    applyPosition(root, state);
    var rootFont = inheritedFont(root);
    var stack = [];

    function addBox(box) {
      for (var index = 0; index < stack.length; index++) {
        boxes.set(stack[index], unionBox(boxes.get(stack[index]), box));
      }
    }
    function walk(parent, font) {
      var children = parent.childNodes;
      if (children === null || children === undefined) return;
      for (var index = 0; index < children.length; index++) {
        var node = children[index];
        if (node.nodeType === 3) {
          var content = node.textContent;
          if (content === null || content === undefined) continue;
          var text = String(content).replace(/[\t\n\r ]+/g, ' ').replace(/^ +| +$/g, '');
          if (text === '') continue;
          var advance = font.ahem ? font.size : font.size * 0.6;
          var width = text.length * advance;
          var ascent = font.size * 0.8;
          var descent = font.size * 0.2;
          addBox({x: state.x, y: state.y - ascent, width: width,
                  height: ascent + descent});
          state.x += width;
        } else if (node.nodeType === 1 && node.namespaceURI === SVG_NS &&
                   (node.localName === 'tspan' || node.localName === 'textPath')) {
          applyPosition(node, state);
          var childFont = fontOf(node, font);
          stack.push(node);
          walk(node, childFont);
          stack.pop();
        }
      }
    }
    stack.push(root);
    walk(root, rootFont);
    stack.pop();
    var result = boxes.get(target);
    return result === undefined ? null : result;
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
    var viewBox = attribute('viewBox') || attribute('viewbox');
    if (viewBox !== null) {
      var parts = viewBox.replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = Number(parts[2]), vh = Number(parts[3]);
        if (vw > 0 && vh > 0) {
          if (width === null && height === null) return {width: vw, height: vh};
          if (width === null && height > 0) return {width: height * vw / vh, height: height};
          if (height === null && width > 0) return {width: width, height: width * vh / vw};
        }
      }
    }
    if (width > 0 && height === null) return {width: width, height: width};
    if (height > 0 && width === null) return {width: height, height: height};
    if (width === null && height === null) return {width: 300, height: 150};
    return null;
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

  globalThis.__zipSvgTextBox = textBox;
  globalThis.__zipSvgImageIntrinsic = imageIntrinsic;
})();
