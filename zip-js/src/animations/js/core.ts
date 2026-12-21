
(function () {
  'use strict';

  interface BasicElement {
    nodeType?: number;
    namespaceURI?: string | null;
    getAttribute(name: string): string | null;
  }
  interface TransitionRecord {
    property: string;
    from: string;
    to: string;
    start: number;
    duration: number;
    delay: number;
    easing: string;
  }
  interface KeyframeRecord { offset: number; value: unknown; composite: string; }
  interface EvalFrame { offset: number; value: unknown; composite?: string | null; }
  interface KeyframeFrame { offset: number; props: Record<string, string>; composite: string | null; }
  interface AnimationInstance {
    _records: unknown[];
    _time: number;
    _playState: string;
    _cancelled: boolean;
    _duration?: number;
    _delay?: number;
    _easing?: string;
    _fill?: string;
    _byProperty?: Record<string, KeyframeRecord[]>;
    _target?: object;
  }
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WA = new WeakMap<object, AnimationInstance[]>();
  var TRANSITIONS = new WeakMap<object, TransitionRecord[]>();
  var LAST = new WeakMap<object, Record<string, string>>();
  var CSS_START = new WeakMap<object, Record<string, number>>();

  function now() {
    return Date.now();
  }

  function svgElement(value: unknown): boolean {
    return value !== null && value !== undefined &&
      typeof value === 'object' && (value as BasicElement).nodeType === 1 &&
      (value as BasicElement).namespaceURI === SVG_NS;
  }

  function dashedName(name: unknown): string {
    if (name === 'cssFloat') return 'float';
    if (name === 'cssOffset') return 'offset';
    return String(name).replace(/[A-Z]/g, function (letter) {
      return '-' + letter.toLowerCase();
    });
  }

  function hookName(name: unknown): string {
    var key = String(name);
    if (key === 'pathLength') return 'path-length';
    return dashedName(key);
  }

  function parseDeclarations(text: unknown): Record<string, string> {
    var result = Object.create(null) as Record<string, string>;
    var source = String(text || '');
    var current = '';
    var quote = '';
    var depth = 0;
    var parts: string[] = [];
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
      var part = parts[p]!;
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

  function inlineMap(element: BasicElement | null | undefined): Record<string, string> {
    if (!element || typeof element.getAttribute !== 'function') return Object.create(null);
    return parseDeclarations(element.getAttribute('style') || '');
  }

  function inlineValue(element: BasicElement | null | undefined, name: string): string {
    var map = inlineMap(element);
    return map[name] !== undefined ? map[name]! : '';
  }

  function attributeOrInline(element: BasicElement | null | undefined, name: string): string {
    var map = inlineMap(element);
    if (map[name] !== undefined) return map[name]!;
    if (svgElement(element) && typeof (element as BasicElement).getAttribute === 'function') {
      var raw = (element as BasicElement).getAttribute(name === 'path-length' ? 'pathLength' : name);
      if (raw !== null && raw !== undefined) return String(raw);
    }
    return '';
  }

