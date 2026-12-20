
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WA = new WeakMap();
  var TRANSITIONS = new WeakMap();
  var LAST = new WeakMap();
  var CSS_START = new WeakMap();

  function now() {
    return Date.now();
  }

  function svgElement(value) {
    return value !== null && value !== undefined &&
      typeof value === 'object' && value.nodeType === 1 &&
      value.namespaceURI === SVG_NS;
  }

  function dashedName(name) {
    if (name === 'cssFloat') return 'float';
    if (name === 'cssOffset') return 'offset';
    return String(name).replace(/[A-Z]/g, function (letter) {
      return '-' + letter.toLowerCase();
    });
  }

  function hookName(name) {
    var key = String(name);
    if (key === 'pathLength') return 'path-length';
    return dashedName(key);
  }

  function parseDeclarations(text) {
    var result = Object.create(null);
    var source = String(text || '');
    var current = '';
    var quote = '';
    var depth = 0;
    var parts = [];
    for (var index = 0; index < source.length; index++) {
      var ch = source.charAt(index);
      if (quote !== '') {
        current += ch;
        if (ch === '\\') {
          if (index + 1 < source.length) current += source.charAt(++index);
        } else if (ch === quote) {
          quote = '';
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      if (ch === ';' && depth === 0) {
        parts.push(current);
        current = '';
        continue;
      }
      current += ch;
    }
    if (current !== '') parts.push(current);
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      var colon = part.indexOf(':');
      if (colon === -1) continue;
      var name = part.slice(0, colon).trim().toLowerCase();
      if (name === '') continue;
      var value = part.slice(colon + 1).trim();
      var important = /!\s*important\s*$/i;
      if (important.test(value)) value = value.replace(important, '').trim();
      result[name] = value;
    }
    return result;
  }

  function inlineMap(element) {
    if (!element || typeof element.getAttribute !== 'function') return Object.create(null);
    return parseDeclarations(element.getAttribute('style') || '');
  }

  function inlineValue(element, name) {
    var map = inlineMap(element);
    return map[name] !== undefined ? map[name] : '';
  }

  function attributeOrInline(element, name) {
    var map = inlineMap(element);
    if (map[name] !== undefined) return map[name];
    if (svgElement(element) && typeof element.getAttribute === 'function') {
      var raw = element.getAttribute(name === 'path-length' ? 'pathLength' : name);
      if (raw !== null && raw !== undefined) return String(raw);
    }
    return '';
  }

