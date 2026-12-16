//! `Element.style` and `window.getComputedStyle` as a small
//! `CSSStyleDeclaration`.
//!
//! The feature-module contract is in [`super`]. The declaration is a live view
//! of the `style` attribute: every read parses the attribute text and every
//! write rewrites it through the attribute host functions, so a
//! `MutationObserver` and the cascade see the same string.
//!
//! There is no CSS value parser here. A value is stored as given, and only a
//! property name is checked against the property-name grammar. A property the
//! table does not name is not exposed as a camel-case accessor, as in a browser
//! that does not implement it; `setProperty` still accepts any valid name.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The `CSSStyleDeclaration` class and the `style` getter.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var DECLS = new WeakMap();
  var ELEMENTS = new WeakMap();
  // A computed declaration: from the proxy to its pseudo-element key, and the
  // per-element cache of `getComputedStyle` results.
  var COMPUTED = new WeakMap();
  var COMPUTED_CACHE = new WeakMap();
  var SHEETS = new WeakMap();
  var STYLE_SHEETS = new WeakMap();
  var LINK_SHEETS = new WeakMap();
  var LINK_STATE = new WeakMap();
  var STYLE_RULES = new WeakMap();
  var DOC_RULES = new WeakMap();
  var COMPUTED_ITEMS = new WeakMap();
  var NODE_KEYS = new WeakMap();
  var NEXT_NODE_KEY = 1;

  var PROPERTIES = (
    'align-content align-items align-self animation background background-color ' +
    'background-image border border-bottom border-collapse border-color border-left ' +
    'border-bottom-width border-left-width border-right-width border-top-width ' +
    'border-radius border-right border-spacing border-style border-top border-width ' +
    'bottom box-shadow box-sizing caption-side clear clip color column-count ' +
    'content-visibility ' +
    'column-gap content cursor display empty-cells filter flex flex-basis ' +
    'flex-direction flex-grow flex-shrink flex-wrap float font font-family font-size ' +
    'font-style font-variant font-weight gap grid grid-area grid-column grid-row ' +
    'height justify-content left letter-spacing line-height list-style ' +
    'list-style-type margin margin-bottom margin-left margin-right margin-top ' +
    'max-height max-width min-height min-width object-fit opacity order outline ' +
    'overflow overflow-x overflow-y padding padding-bottom padding-left ' +
    'padding-right padding-top perspective pointer-events position quotes resize ' +
    'right row-gap table-layout text-align text-decoration text-indent ' +
    'text-overflow text-shadow text-transform top transform transform-origin ' +
    'transition user-select vertical-align visibility white-space width word-break ' +
    'word-spacing word-wrap z-index zoom'
  ).split(' ');

  var NAME = /^(--[a-z0-9_-]+|-?-?[a-z][a-z0-9-]*)$/;

  function isName(name) {
    return NAME.test(name);
  }

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function elementOf(target) {
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  function requireElement(node) {
    if (!node || node.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    return node;
  }

  function camelCase(name) {
    return name.replace(/-([a-z])/g, function (_match, letter) {
      return letter.toUpperCase();
    });
  }

  function dashedName(name) {
    return name.replace(/[A-Z]/g, function (letter) {
      return '-' + letter.toLowerCase();
    });
  }

  function parse(text) {
    var items = [];
    var parts = String(text).split(';');
    var index;
    for (index = 0; index < parts.length; index++) {
      var part = parts[index].trim();
      if (part === '') {
        continue;
      }
      var colon = part.indexOf(':');
      if (colon < 1) {
        continue;
      }
      var name = part.slice(0, colon).trim().toLowerCase();
      if (!isName(name)) {
        continue;
      }
      var value = part.slice(colon + 1).trim();
      var important = false;
      var bang = value.toLowerCase().lastIndexOf('!important');
      if (bang !== -1 && value.slice(bang + 10).trim() === '') {
        important = true;
        value = value.slice(0, bang).trim();
      }
      if (value === '') {
        continue;
      }
      put(items, name, value, important);
    }
    return items;
  }

  function put(items, name, value, important) {
    var index;
    for (index = 0; index < items.length; index++) {
      if (items[index].name === name) {
        items[index].value = value;
        items[index].important = important;
        return;
      }
    }
    items.push({ name: name, value: value, important: important });
  }

  function find(items, name) {
    var index;
    for (index = 0; index < items.length; index++) {
      if (items[index].name === name) {
        return index;
      }
    }
    return -1;
  }

  function serializeOne(item) {
    return item.name + ': ' + item.value + (item.important ? ' !important' : '') + ';';
  }

  function serialize(items) {
    var parts = [];
    var index;
    for (index = 0; index < items.length; index++) {
      parts.push(serializeOne(items[index]));
    }
    return parts.join(' ');
  }

  function textOf(element) {
    // Only the null-namespace `style` attribute is inline style; a namespaced
    // attribute of the same name stays out of it.
    var text = globalThis.__zipGetAttributeNS !== undefined
      ? globalThis.__zipGetAttributeNS(element, '', 'style')
      : globalThis.__zipAttributeGet(element, 'style', false);
    return text === null ? '' : text;
  }

  // A computed declaration always carries `display`, `visibility` and `color`,
  // taken from the inline style first, then from an ancestor, then from the
  // defaults of the element.
  var INLINE_TAGS = {
    span: true, a: true, em: true, strong: true, b: true, i: true, u: true,
    s: true, small: true, big: true, code: true, kbd: true, samp: true,
    var: true, cite: true, q: true, abbr: true, time: true, label: true,
    sub: true, sup: true, mark: true, bdi: true, bdo: true, br: true,
    wbr: true, img: true, input: true, select: true, textarea: true,
    button: true, output: true, meter: true, progress: true, canvas: true,
    iframe: true, object: true, embed: true, video: true, audio: true, map: true,
    font: true, tt: true, del: true, ins: true
  };
  var NO_DISPLAY_TAGS = {
    head: true, script: true, style: true, meta: true, link: true, title: true,
    template: true, base: true, param: true, source: true, track: true,
    datalist: true, area: true, noscript: true
  };

  // `hidden=until-found` keeps the box and hides its content instead.
  function hiddenUntilFound(element) {
    if (typeof element.getAttribute !== 'function') return false;
    var value = element.getAttribute('hidden');
    return value !== null && String(value).toLowerCase() === 'until-found';
  }

  function defaultDisplay(element) {
    if (typeof element.hasAttribute === 'function' && element.hasAttribute('hidden') &&
        !hiddenUntilFound(element)) {
      return 'none';
    }
    var tag = String(element.localName || '').toLowerCase();
    if (NO_DISPLAY_TAGS[tag] === true) return 'none';
    if (tag === 'ruby') return 'ruby';
    if (tag === 'rt') return 'ruby-text';
    if (INLINE_TAGS[tag] === true) return 'inline';
    return 'block';
  }

  function inherited(element, name, fallback) {
    var node = element;
    for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
      if (node.nodeType !== 1) break;
      var items = parse(textOf(node));
      var position = find(items, name);
      if (position !== -1 && items[position].value !== 'inherit') {
        return items[position].value;
      }
      node = node.parentNode;
    }
    return fallback;
  }

  // The width and height of a canvas are its content attributes, parsed as
  // non-negative integers, and the computed value is that size in CSS pixels.
  // A missing attribute gives the default canvas size; an attribute that does
  // not start with digits gives zero.
  function canvasDimension(element, name, fallback) {
    var text = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
    if (text === null || text === undefined) return fallback;
    var value = String(text);
    var index = 0;
    while (index < value.length) {
      var space = value.charCodeAt(index);
      if (space === 32 || space === 9 || space === 10 || space === 12 || space === 13) {
        index++;
      } else {
        break;
      }
    }
    if (value.charAt(index) === '+') index++;
    var start = index;
    while (index < value.length) {
      var code = value.charCodeAt(index);
      if (code < 48 || code > 57) break;
      index++;
    }
    if (index === start) return 0;
    var number = Number(value.slice(start, index));
    return isFinite(number) ? number : 0;
  }

  // Splits a stylesheet into top-level rules. Nested blocks of an at-rule are
  // kept in the text of that rule; the selectors and declarations of plain
  // rules are parsed on demand.
  function parseRules(text) {
    var source = String(text);
    var rules = [];
    var index = 0;
    var length = source.length;
    while (index < length) {
      while (index < length) {
        var ch = source.charCodeAt(index);
        if (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13) {
          index++;
        } else if (source.slice(index, index + 2) === '/*') {
          var closeComment = source.indexOf('*/', index + 2);
          index = closeComment === -1 ? length : closeComment + 2;
        } else {
          break;
        }
      }
      if (index >= length) break;
      var start = index;
      var quote = '';
      while (index < length) {
        var code = source.charAt(index);
        if (quote !== '') {
          if (code === '\\') { index += 2; continue; }
          if (code === quote) quote = '';
          index++;
          continue;
        }
        if (code === '"' || code === "'") { quote = code; index++; continue; }
        if (source.slice(index, index + 2) === '/*') {
          var nextComment = source.indexOf('*/', index + 2);
          index = nextComment === -1 ? length : nextComment + 2;
          continue;
        }
        if (code === '{' || code === ';') break;
        index++;
      }
      if (index >= length) break;
      if (source.charAt(index) === ';') {
        index++;
        continue;
      }
      var prelude = source.slice(start, index).trim();
      var bodyStart = index + 1;
      var depth = 1;
      index = bodyStart;
      quote = '';
      while (index < length && depth > 0) {
        var bodyCode = source.charAt(index);
        if (quote !== '') {
          if (bodyCode === '\\') { index += 2; continue; }
          if (bodyCode === quote) quote = '';
          index++;
          continue;
        }
        if (bodyCode === '"' || bodyCode === "'") { quote = bodyCode; index++; continue; }
        if (source.slice(index, index + 2) === '/*') {
          var bodyComment = source.indexOf('*/', index + 2);
          index = bodyComment === -1 ? length : bodyComment + 2;
          continue;
        }
        if (bodyCode === '{') depth++;
        else if (bodyCode === '}') depth--;
        index++;
      }
      var bodyEnd = depth === 0 ? index - 1 : length;
      var body = source.slice(bodyStart, bodyEnd);
      if (prelude !== '' && prelude.charAt(0) !== '@') {
        rules.push({
          selectorText: prelude,
          cssText: prelude + ' {' + body + '}',
          declarations: parse(body)
        });
      }
    }
    return rules;
  }

  function ruleList(rules) {
    var list = {
      length: rules.length,
      item: function (index) {
        var position = toUnsignedLong(index);
        return position >= rules.length ? null : rules[position];
      }
    };
    Object.defineProperty(list, Symbol.iterator, {
      value: function () { return rules[Symbol.iterator](); },
      configurable: true
    });
    for (var index = 0; index < rules.length; index++) {
      Object.defineProperty(list, index, {
        value: rules[index], enumerable: true, configurable: true
      });
    }
    return list;
  }

  function CSSStyleSheet() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CSSStyleSheet.prototype, Symbol.toStringTag, {
    value: 'CSSStyleSheet', configurable: true
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
    get: function () {
      var rules = SHEETS.get(this);
      if (rules === undefined) {
        throw new TypeError('Illegal invocation');
      }
      if (rules.list === undefined) {
        rules.list = ruleList(rules.rules);
      }
      return rules.list;
    },
    enumerable: true,
    configurable: true
  });
  globalThis.CSSStyleSheet = CSSStyleSheet;

  function makeSheet(text) {
    var sheet = Object.create(CSSStyleSheet.prototype);
    var rules = parseRules(text);
    for (var index = 0; index < rules.length; index++) {
      Object.defineProperty(rules[index], 'type', {
        value: 1, enumerable: true, configurable: true
      });
    }
    SHEETS.set(sheet, {rules: rules});
    return sheet;
  }

  function styleSheetFor(element) {
    if (element.isConnected !== true) {
      return null;
    }
    if (element.__zipStylePending === true) {
      return null;
    }
    var text = typeof element.textContent === 'string' ? element.textContent : '';
    var cached = STYLE_SHEETS.get(element);
    if (cached !== undefined && cached.text === text) {
      return cached.sheet;
    }
    var sheet = makeSheet(text);
    STYLE_SHEETS.set(element, {text: text, sheet: sheet});
    return sheet;
  }

  function relTokens(element) {
    var raw = typeof element.getAttribute === 'function'
      ? element.getAttribute('rel') : null;
    if (raw === null || raw === undefined) return [];
    return String(raw).toLowerCase().split(/\s+/).filter(function (token) {
      return token !== '';
    });
  }

  function isStylesheetLink(element) {
    return relTokens(element).indexOf('stylesheet') !== -1;
  }

  function isAlternateLink(element) {
    return relTokens(element).indexOf('alternate') !== -1;
  }

  function linkActive(element) {
    if (element.isConnected !== true || !isStylesheetLink(element)) {
      return false;
    }
    if (!isAlternateLink(element)) {
      return true;
    }
    var title = element.getAttribute('title');
    var name = title === null || title === undefined ? '' : String(title).trim();
    if (name === '') return false;
    var document_ = element.ownerDocument || globalThis.document;
    return document_ !== null && document_ !== undefined &&
      document_.__zipDefaultStyleTitle === name;
  }

  function linkCssText(element) {
    var href = typeof element.getAttribute === 'function'
      ? element.getAttribute('href') : null;
    if (href === null || href === undefined) return '';
    var value = String(href).trim();
    if (value.slice(0, 5).toLowerCase() !== 'data:') return '';
    var comma = value.indexOf(',');
    if (comma === -1) return '';
    var header = value.slice(5, comma).toLowerCase();
    var payload = value.slice(comma + 1);
    try {
      if (header.indexOf(';base64') !== -1) {
        return atob(payload);
      }
      return decodeURIComponent(payload);
    } catch (error) {
      return payload;
    }
  }

  globalThis.__zipSetStylePending = function (element, pending) {
    if (element === null || typeof element !== 'object' ||
        element.localName !== 'style') {
      return;
    }
    if (pending) {
      element.__zipStylePending = true;
    } else if (element.__zipStylePending === true) {
      delete element.__zipStylePending;
    }
  };
  globalThis.__zipProcessLink = function (link) {
    if (link === null || typeof link !== 'object' || link.nodeType !== 1 ||
        link.localName !== 'link' || !isStylesheetLink(link)) {
      return;
    }
    var owner = link.ownerDocument;
    if (owner === null || owner === undefined ||
        owner.defaultView === null || owner.defaultView === undefined) {
      return;
    }
    if (LINK_STATE.has(link)) {
      return;
    }
    var state = {scheduled: true, sheet: null, done: false};
    LINK_STATE.set(link, state);
    Promise.resolve().then(function () {
      if (state.done) return;
      state.done = true;
      if (link.isConnected !== true) return;
      var sheet = makeSheet(linkCssText(link));
      state.sheet = sheet;
      LINK_SHEETS.set(link, sheet);
      try {
        var event = new Event('load');
        if (typeof link.dispatchEvent === 'function') {
          link.dispatchEvent(event);
        }
        var handler = link.onload;
        if (typeof handler === 'function') {
          if (typeof globalThis.__zipInvokeEventHandler === 'function') {
            globalThis.__zipInvokeEventHandler(handler, link, event);
          } else {
            handler.call(link, event);
          }
        }
      } catch (error) {}
    });
  };

  function stylesheetKey(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return '';
    }
    var nodes = document_.querySelectorAll('style,link');
    var parts = ['t=' + String(document_.__zipDefaultStyleTitle === undefined
      ? '' : document_.__zipDefaultStyleTitle)];
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node.localName === 'style') {
        parts.push('s' + (typeof node.textContent === 'string' ? node.textContent : ''));
      } else if (node.localName === 'link') {
        parts.push('l' + (linkActive(node) ? '1' : '0') +
          '\u0001' + (node.getAttribute('rel') || '') +
          '\u0001' + (node.getAttribute('title') || '') +
          '\u0001' + (node.getAttribute('href') || '') +
          '\u0001' + linkCssText(node));
      }
    }
    return parts.join('\u0000');
  }

  function styleRulesFor(node) {
    var text = typeof node.textContent === 'string' ? node.textContent : '';
    var cached = STYLE_RULES.get(node);
    if (cached !== undefined && cached.text === text) {
      return cached.rules;
    }
    var rules = parseRules(text);
    STYLE_RULES.set(node, {text: text, rules: rules});
    return rules;
  }

  function documentStylesheets(element) {
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return [];
    }
    var key = stylesheetKey(document_);
    var cached = DOC_RULES.get(document_);
    if (cached !== undefined && cached.key === key) {
      return cached.rules;
    }
    var rules = [];
    var nodes = document_.querySelectorAll('style,link');
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node.localName === 'style') {
        var styleRules = styleRulesFor(node);
        for (var at = 0; at < styleRules.length; at++) {
          rules.push(styleRules[at]);
        }
      } else if (node.localName === 'link' && linkActive(node)) {
        var linkRules = parseRules(linkCssText(node));
        for (var pos = 0; pos < linkRules.length; pos++) {
          rules.push(linkRules[pos]);
        }
      }
    }
    DOC_RULES.set(document_, {key: key, rules: rules});
    return rules;
  }

  function stylesheetItems(element) {
    var items = [];
    var rules = documentStylesheets(element);
    for (var index = 0; index < rules.length; index++) {
      var selectors = rules[index].selectorText.split(',');
      var matched = false;
      for (var at = 0; at < selectors.length; at++) {
        var selector = selectors[at].trim();
        if (selector === '') continue;
        try {
          if (typeof element.matches === 'function' && element.matches(selector)) {
            matched = true;
            break;
          }
        } catch (error) {}
      }
      if (!matched) continue;
      var declarations = rules[index].declarations;
      for (var pos = 0; pos < declarations.length; pos++) {
        put(items, declarations[pos].name, declarations[pos].value,
          declarations[pos].important);
      }
    }
    return items;
  }

  // Reads a null-namespace HTML attribute of an element.
  function htmlAttribute(element, name) {
    if (element === null || element === undefined || element.nodeType !== 1) return null;
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
    var value = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
    return value === null || value === undefined ? null : String(value);
  }

  function asciiTrim(text) {
    return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  }

  function asciiLower(text) {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  // Canonical text of a non-negative dimension number: no leading zeros and
  // no trailing dot or fractional zeros.
  function canonicalNumber(text) {
    var parts = String(text).split('.');
    var whole = parts[0].replace(/^0+(?=[0-9])/, '');
    if (parts.length === 1) return whole;
    var fraction = parts[1].replace(/0+$/, '');
    return fraction === '' ? whole : whole + '.' + fraction;
  }

  // The rules for parsing a dimension value: a non-negative number, optional
  // fraction and an optional trailing `%`. A digit must start the value.
  function dimensionValue(text, zeroAllowed) {
    var input = asciiTrim(text);
    if (!/^[0-9]/.test(input)) return null;
    var match = /^[0-9]+(?:\.[0-9]*)?/.exec(input);
    if (match === null) return null;
    var number = match[0];
    var value = Number(number);
    if (!zeroAllowed && value === 0) return null;
    var rest = input.slice(number.length);
    var textValue = canonicalNumber(number);
    if (rest.charAt(0) === '%') return textValue + '%';
    return textValue + 'px';
  }

  // The rules for parsing a pixel length: a signed non-negative integer, with
  // a fraction that truncates. A nonzero negative value is invalid.
  function pixelLengthValue(text) {
    var input = asciiTrim(text);
    var match = /^([+-]?)([0-9]+)(?:\.[0-9]*)?/.exec(input);
    if (match === null) return null;
    var value = Number(match[2]);
    if (value === 0) return '0px';
    if (match[1] === '-') return null;
    return value + 'px';
  }

  // Maps the presentational HTML attributes of one element to declarations.
  // They come from the rendering section of the HTML standard: dimension
  // attributes, pixel lengths and the spacing attributes.
  function presentationalHints(element) {
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return [];
    var tag = String(element.localName || '');
    var hints = [];
    function add(name, value) {
      if (value !== null && value !== undefined) hints.push([name, value]);
    }
    var DIMENSIONS = {
      hr: {width: true},
      iframe: {width: true, height: true},
      marquee: {width: true, height: true},
      video: {width: true, height: true},
      object: {width: true, height: true},
      embed: {width: true, height: true},
      img: {width: true, height: true},
      td: {width: false, height: false},
      table: {width: false, height: true},
      tr: {height: true},
      col: {width: true}
    };
    var dimensions = DIMENSIONS[tag];
    if (dimensions !== undefined) {
      for (var property in dimensions) {
        var raw = htmlAttribute(element, property);
        if (raw !== null) add(property, dimensionValue(raw, dimensions[property]));
      }
    }
    var inputImage = tag === 'input' &&
      asciiLower(htmlAttribute(element, 'type') || '') === 'image';
    if (inputImage) {
      var inputWidth = htmlAttribute(element, 'width');
      if (inputWidth !== null) add('width', dimensionValue(inputWidth, true));
      var inputHeight = htmlAttribute(element, 'height');
      if (inputHeight !== null) add('height', dimensionValue(inputHeight, true));
    }
    // A `<source width|height>` inside `<picture>` maps to the image beside
    // it when the image has no own value for the property.
    if (tag === 'img' && element.parentNode !== null &&
        element.parentNode !== undefined && element.parentNode.localName === 'picture') {
      var sibling = element.previousElementSibling;
      while (sibling !== null && sibling !== undefined && sibling.localName === 'source') {
        if (htmlAttribute(element, 'width') === null) {
          var sourceWidth = htmlAttribute(sibling, 'width');
          if (sourceWidth !== null) add('width', dimensionValue(sourceWidth, true));
        }
        if (htmlAttribute(element, 'height') === null) {
          var sourceHeight = htmlAttribute(sibling, 'height');
          if (sourceHeight !== null) add('height', dimensionValue(sourceHeight, true));
        }
        break;
      }
    }
    // `hspace` and `vspace` map to margins on embedded content and marquees.
    if (tag === 'embed' || tag === 'img' || tag === 'object' || tag === 'marquee' ||
        (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
      var hspace = htmlAttribute(element, 'hspace');
      if (hspace !== null) {
        var horizontal = dimensionValue(hspace, true);
        add('margin-left', horizontal);
        add('margin-right', horizontal);
      }
      var vspace = htmlAttribute(element, 'vspace');
      if (vspace !== null) {
        var vertical = dimensionValue(vspace, true);
        add('margin-top', vertical);
        add('margin-bottom', vertical);
      }
    }
    // The spacing and border attributes that map to pixel lengths.
    if (tag === 'img' || tag === 'object' ||
        (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')) {
      var border = htmlAttribute(element, 'border');
      if (border !== null) {
        var width = pixelLengthValue(border);
        if (width !== null) {
          add('border-top-width', width);
          add('border-right-width', width);
          add('border-bottom-width', width);
          add('border-left-width', width);
        }
      }
    }
    if (tag === 'body') {
      var marginWidth = htmlAttribute(element, 'marginwidth');
      if (marginWidth !== null) {
        var mw = pixelLengthValue(marginWidth);
        add('margin-left', mw);
        add('margin-right', mw);
      }
      var leftMargin = htmlAttribute(element, 'leftmargin');
      if (leftMargin !== null) add('margin-left', pixelLengthValue(leftMargin));
      var marginHeight = htmlAttribute(element, 'marginheight');
      if (marginHeight !== null) {
        var mh = pixelLengthValue(marginHeight);
        add('margin-top', mh);
        add('margin-bottom', mh);
      }
      var topMargin = htmlAttribute(element, 'topmargin');
      if (topMargin !== null) add('margin-top', pixelLengthValue(topMargin));
      // The margin attributes of a frame or an iframe map to its document body.
      var ownerDocument = element.ownerDocument;
      var view = ownerDocument === null || ownerDocument === undefined
        ? null : ownerDocument.defaultView;
      var frame = view === null || view === undefined ? null : view.frameElement;
      if (frame !== null && frame !== undefined &&
          (frame.localName === 'iframe' || frame.localName === 'frame')) {
        var frameWidth = htmlAttribute(frame, 'marginwidth');
        if (frameWidth !== null) {
          var fw = pixelLengthValue(frameWidth);
          add('margin-left', fw);
          add('margin-right', fw);
        }
        var frameHeight = htmlAttribute(frame, 'marginheight');
        if (frameHeight !== null) {
          var fh = pixelLengthValue(frameHeight);
          add('margin-top', fh);
          add('margin-bottom', fh);
        }
      }
    }
    return hints;
  }

  function computedItems(element, pseudo) {
    if (pseudo !== '') return [];
    var items = [];
    var hints = presentationalHints(element);
    for (var hint = 0; hint < hints.length; hint++) {
      put(items, hints[hint][0], hints[hint][1], false);
    }
    var sheetItems = stylesheetItems(element);
    for (var sheet = 0; sheet < sheetItems.length; sheet++) {
      put(items, sheetItems[sheet].name, sheetItems[sheet].value, sheetItems[sheet].important);
    }
    var inline = parse(textOf(element));
    for (var at = 0; at < inline.length; at++) {
      put(items, inline[at].name, inline[at].value, inline[at].important);
    }
    if (find(items, 'display') === -1) {
      put(items, 'display', defaultDisplay(element), false);
    }
    if (find(items, 'visibility') === -1) {
      put(items, 'visibility', inherited(element, 'visibility', 'visible'), false);
    }
    if (find(items, 'color') === -1) {
      var defaultColor = element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        element.localName === 'hr' ? 'gray' : inherited(element, 'color', 'rgb(0, 0, 0)');
      put(items, 'color', defaultColor, false);
    }
    var colorPosition = find(items, 'color');
    if (colorPosition !== -1) {
      var colorMatch = /^rgba\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)\s*(?:,\s*1(?:\.0+)?\s*)?\)$/i.exec(items[colorPosition].value);
      if (colorMatch !== null) {
        items[colorPosition].value = 'rgb(' + colorMatch[1] + ', ' + colorMatch[2] + ', ' + colorMatch[3] + ')';
      }
    }
    if (find(items, 'content-visibility') === -1) {
      put(items, 'content-visibility', hiddenUntilFound(element) ? 'hidden' : 'visible', false);
    }
    if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        element.localName === 'canvas') {
      if (find(items, 'width') === -1) {
        put(items, 'width', canvasDimension(element, 'width', 300) + 'px', false);
      }
      if (find(items, 'height') === -1) {
        put(items, 'height', canvasDimension(element, 'height', 150) + 'px', false);
      }
    }
    return items;
  }

  function nodeKey(node) {
    if (node === null || node === undefined) return 0;
    var key = NODE_KEYS.get(node);
    if (key === undefined) {
      key = NEXT_NODE_KEY++;
      NODE_KEYS.set(node, key);
    }
    return key;
  }

  function attributesKey(element) {
    var attrs = element.attributes;
    if (attrs === null || attrs === undefined) return '';
    var parts = [];
    for (var index = 0; index < attrs.length; index++) {
      var attr = attrs[index];
      parts.push(attr.name + '=' + attr.value);
    }
    return parts.join('\u0001');
  }

  function computedCacheKey(element) {
    var document_ = element.ownerDocument || globalThis.document;
    var parts = [
      stylesheetKey(document_),
      textOf(element),
      element.localName || '',
      element.namespaceURI || '',
      attributesKey(element),
      String(nodeKey(element.parentNode)),
      String(nodeKey(element.previousElementSibling))
    ];
    var node = element.parentNode;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
      parts.push(String(nodeKey(node)) + ':' + (node.localName || '') + ':' + attributesKey(node));
      node = node.parentNode;
      depth++;
    }
    return parts.join('\u0002');
  }

  function itemsOf(target) {
    if (COMPUTED.has(target)) {
      var element = elementOf(target);
      var key = computedCacheKey(element);
      var cached = COMPUTED_ITEMS.get(target);
      if (cached !== undefined && cached.key === key) {
        return cached.items;
      }
      var items = computedItems(element, COMPUTED.get(target));
      COMPUTED_ITEMS.set(target, {key: key, items: items});
      return items;
    }
    return parse(textOf(elementOf(target)));
  }

  function commit(target, items) {
    // A computed declaration is read-only: a write does nothing.
    if (COMPUTED.has(target)) return;
    globalThis.__zipAttributeSet(elementOf(target), 'style', serialize(items));
  }

  function CSSStyleDeclaration() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.toStringTag, {
    value: 'CSSStyleDeclaration', configurable: true
  });

  function accessor(name, get, set) {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      get: get, set: set, enumerable: true, configurable: true
    });
  }

  function method(name, value) {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      value: value, writable: true, enumerable: true, configurable: true
    });
  }

  accessor(
    'cssText',
    function () { return serialize(itemsOf(this)); },
    function (text) {
      elementOf(this);
      if (COMPUTED.has(this)) return;
      commit(this, parse(String(text)));
    }
  );
  accessor('length', function () { return itemsOf(this).length; });
  accessor('parentRule', function () { elementOf(this); return null; });

  // The standard returns the property name here, not the serialized
  // declaration, and the empty string when the index is out of range.
  method('item', function (index) {
    var items = itemsOf(this);
    var position = toUnsignedLong(index);
    return position >= items.length ? '' : items[position].name;
  });

  method('getPropertyValue', function (name) {
    var items = itemsOf(this);
    var key = String(name);
    if (/[A-Z]/.test(key)) key = dashedName(key);
    var position = find(items, key.toLowerCase());
    return position === -1 ? '' : items[position].value;
  });

  method('getPropertyPriority', function (name) {
    var items = itemsOf(this);
    var position = find(items, String(name).toLowerCase());
    return position !== -1 && items[position].important ? 'important' : '';
  });

  method('setProperty', function (name, value, priority) {
    var property = String(name).toLowerCase();
    if (!isName(property)) {
      return;
    }
    if (COMPUTED.has(this)) {
      return;
    }
    var text = value === null || value === undefined ? '' : String(value).trim();
    var items = itemsOf(this);
    var position = find(items, property);
    var wanted = priority === undefined || priority === null ? '' : String(priority);
    if (text === '') {
      if (position !== -1) {
        items.splice(position, 1);
        commit(this, items);
      }
      return;
    }
    if (wanted !== '' && wanted !== 'important') {
      return;
    }
    put(items, property, text, wanted === 'important');
    commit(this, items);
  });

  method('removeProperty', function (name) {
    var items = itemsOf(this);
    var position = find(items, String(name).toLowerCase());
    if (position === -1) {
      return '';
    }
    var value = items[position].value;
    if (!COMPUTED.has(this)) {
      items.splice(position, 1);
      commit(this, items);
    }
    return value;
  });

  PROPERTIES.forEach(function (name) {
    var camel = camelCase(name);
    accessor(
      camel,
      function () {
        var items = itemsOf(this);
        var position = find(items, name);
        return position === -1 ? '' : items[position].value;
      },
      function (value) {
        if (COMPUTED.has(this)) return;
        var text = value === null || value === undefined ? '' : String(value).trim();
        var items = itemsOf(this);
        var position = find(items, name);
        if (text === '') {
          if (position !== -1) {
            items.splice(position, 1);
            commit(this, items);
          }
          return;
        }
        put(items, name, text, false);
        commit(this, items);
      }
    );
  });

  var handler = {
    get: function (target, key, receiver) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(receiver);
        var position = toUnsignedLong(key);
        return position >= items.length ? undefined : items[position].name;
      }
      return Reflect.get(target, key, receiver);
    },
    has: function (target, key) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        return toUnsignedLong(key) < itemsOf(target).length;
      }
      return Reflect.has(target, key);
    },
    set: function (target, key, value, receiver) {
      return Reflect.set(target, key, value, receiver);
    },
    getOwnPropertyDescriptor: function (target, key) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(target);
        var position = toUnsignedLong(key);
        if (position >= items.length) {
          return undefined;
        }
        return {
          value: items[position].name,
          writable: false, enumerable: true, configurable: true
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  };

  function declarationFor(element) {
    var existing = DECLS.get(element);
    if (existing !== undefined) {
      return existing;
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    DECLS.set(element, proxy);
    return proxy;
  }

  function computedFor(element, pseudo) {
    var key = pseudo === undefined || pseudo === null ? '' : String(pseudo);
    var cache = COMPUTED_CACHE.get(element);
    if (cache === undefined) {
      cache = Object.create(null);
      COMPUTED_CACHE.set(element, cache);
    }
    if (cache[key] !== undefined) {
      return cache[key];
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    COMPUTED.set(proxy, key);
    COMPUTED.set(target, key);
    cache[key] = proxy;
    return proxy;
  }

  function getComputedStyle(element, pseudo) {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) {
      throw new TypeError(
        "Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.");
    }
    return computedFor(element, pseudo);
  }
  Object.defineProperty(getComputedStyle, 'length', { value: 1, configurable: true });
  globalThis.getComputedStyle = getComputedStyle;

  Object.defineProperty(Element.prototype, 'style', {
    get: function () { return declarationFor(requireElement(this)); },
    // The attribute is `[PutForwards=cssText]`, so a write replaces the text
    // of the `style` attribute instead of the declaration object.
    set: function (value) {
      commit(declarationFor(requireElement(this)), parse(String(value)));
    },
    enumerable: true,
    configurable: true
  });

  globalThis.CSSStyleDeclaration = CSSStyleDeclaration;

  // A parsed element keeps `Element.prototype`, so the accessor sits there
  // and checks the name of the element.
  Object.defineProperty(Element.prototype, 'sheet', {
    get: function () {
      requireElement(this);
      if (this.localName === 'style') return styleSheetFor(this);
      if (this.localName === 'link') {
        var sheet = LINK_SHEETS.get(this);
        return sheet === undefined ? null : sheet;
      }
      return null;
    },
    enumerable: true,
    configurable: true
  });
})();
"#;

/// Installs the `CSSStyleDeclaration` class and the `style` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the styles"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the styles"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the styles"))?;
    Ok(())
}

/// Adds the style hooks to the `document` object.
///
/// The declaration hangs off `Element.prototype`, so the document needs no
/// method of its own.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
