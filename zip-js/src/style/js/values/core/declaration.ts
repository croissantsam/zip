import { DECLS, ELEMENTS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS, SVG_NS } from './state';
import { normalizeSvgSpecified } from './normalize-svg';
import { find, put, toUnsignedLong } from './properties';
import type { StyleItem } from './computed-values';
import { itemsOf } from './computed-items';

export function CSSStyleDeclaration() {
  throw new TypeError('Illegal constructor');
}

export function accessor(
  name: string,
  get: (this: CSSStyleDeclaration) => unknown,
  set?: (this: CSSStyleDeclaration, value: unknown) => void,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    get: get,
    set: set,
    enumerable: true,
    configurable: true,
  } as PropertyDescriptor);
}

export function method(
  name: string,
  value: (this: CSSStyleDeclaration, ...args: unknown[]) => unknown,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    value: value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export var handler: ProxyHandler<CSSStyleDeclaration> = {
  get: function (target: CSSStyleDeclaration, key: string | symbol, receiver: CSSStyleDeclaration) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = itemsOf(receiver);
      var position = toUnsignedLong(key);
      return position >= items.length ? undefined : items[position]!.name;
    }
    var value = Reflect.get(target, key, receiver);
    if (value === undefined && typeof key === 'string' && SVG_DEFS[key] !== undefined) {
      var method = target.getPropertyValue;
      if (typeof method === 'function') {
        return method.call(receiver, key);
      }
    }
    return value;
  },
  has: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      return toUnsignedLong(key) < itemsOf(target).length;
    }
    if (typeof key === 'string' && SVG_DEFS[key] !== undefined) return true;
    return Reflect.has(target, key);
  },
  set: function (
    target: CSSStyleDeclaration,
    key: string | symbol,
    value: unknown,
    receiver: CSSStyleDeclaration,
  ) {
    return Reflect.set(target, key, value, receiver);
  },
  getOwnPropertyDescriptor: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = itemsOf(target);
      var position = toUnsignedLong(key);
      if (position >= items.length) {
        return undefined;
      }
      return {
        value: items[position]!.name,
        writable: false,
        enumerable: true,
        configurable: true,
      };
    }
    return Reflect.getOwnPropertyDescriptor(target, key);
  },
};

export function prepareDeclaration(
  name: string,
  raw: unknown,
  element: Element | null,
): string | null {
  var text = String(raw).trim();
  if (text === '') return text;
  if (name === 'glyph-orientation-horizontal') return null;
  if (name === 'baseline-source') return 'auto';
  if (name === 'math-style' || name === 'math-shift') {
    var keyword = text.toLowerCase();
    return keyword === 'normal' || keyword === 'compact' ? keyword : null;
  }
  if (name === 'math-depth') {
    var depthText = text.toLowerCase();
    if (depthText === 'auto-add') return depthText;
    var addValue = /^add\((\d+)\)$/.exec(depthText);
    if (addValue !== null) return 'add(' + String(parseInt(addValue[1]!, 10)) + ')';
    if (/^\d+$/.test(depthText)) return String(parseInt(depthText, 10));
    return null;
  }
  var def = SVG_DEFS[name];
  if (def === undefined) return text;
  var isSvg = element !== null && element !== undefined && element.namespaceURI === SVG_NS;
  if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') && !isSvg) {
    return text;
  }
  var normalized = normalizeSvgSpecified(name, text, 'specified');
  return normalized === null ? null : normalized;
}

export function markerFromItems(items: StyleItem[]): string {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var first = null;
  for (var index = 0; index < names.length; index++) {
    var position = find(items, names[index]!);
    if (position === -1) return '';
    if (first === null) first = items[position]!.value;
    else if (items[position]!.value !== first) return '';
  }
  return first === null ? '' : first;
}

export function setMarkerShorthand(items: StyleItem[], text: string): void {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var markerPosition = find(items, 'marker');
  if (markerPosition !== -1) items.splice(markerPosition, 1);
  if (text === '') {
    for (var remove = 0; remove < names.length; remove++) {
      var removePosition = find(items, names[remove]!);
      if (removePosition !== -1) items.splice(removePosition, 1);
    }
    return;
  }
  for (var index = 0; index < names.length; index++) {
    put(items, names[index]!, text, false);
  }
}

export function ruleDeclaration(rule: object, items: StyleItem[]): CSSStyleDeclaration {
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  RULE_DECLS.set(proxy, items);
  RULE_DECLS.set(target, items);
  RULE_DECL_RULES.set(proxy, rule);
  RULE_DECL_RULES.set(target, rule);
  return proxy;
}

export function declarationFor(element: Element): CSSStyleDeclaration {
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
