import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { COMPUTED, COMPUTED_CACHE, ELEMENTS } from './state';
import { CSSStyleDeclaration, handler, method } from './declaration';

export function computedFor(
  element: Element,
  pseudo: string | null | undefined,
): CSSStyleDeclaration {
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

export function getComputedStyle(element: Element, pseudo?: string | null): CSSStyleDeclaration {
  if (!element || typeof element !== 'object' || element.nodeType !== 1) {
    throw new TypeError(
      "Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.",
    );
  }
  return computedFor(element, pseudo);
}

export interface KeywordValue {
  value: string;
}

export interface UnitValue {
  value: number;
  unit: string;
}

export function CSSNumericValue() {
  throw new TypeError('Illegal constructor');
}

export interface StyleMap {
  _element?: Element;
}

export interface StylableElement extends Element {
  style: CSSStyleDeclaration;
}

export type UnitCtor = new (value: unknown, unit: unknown) => UnitValue;

export type KeywordCtor = new (value: unknown) => KeywordValue;

export function CSSKeywordValue(this: KeywordValue, value: unknown) {
  if (!(this instanceof CSSKeywordValue)) {
    throw new TypeError("Failed to construct 'CSSKeywordValue': Please use the 'new' operator.");
  }
  this.value = String(value);
}

export function CSSUnitValue(this: UnitValue, value: unknown, unit: unknown) {
  if (!(this instanceof CSSUnitValue)) {
    throw new TypeError("Failed to construct 'CSSUnitValue': Please use the 'new' operator.");
  }
  this.value = Number(value);
  this.unit = String(unit);
}

export function StylePropertyMap() {
  throw new TypeError('Illegal constructor');
}

export var STYLE_MAPS = new WeakMap();

export function styleMapFor(element: Element): StyleMap {
  var existing = STYLE_MAPS.get(element);
  if (existing !== undefined) return existing;
  var map = Object.create(StylePropertyMap.prototype);
  Object.defineProperty(map, '_element', { value: element, configurable: true });
  STYLE_MAPS.set(element, map);
  return map;
}

export function styleMapElement(map: unknown): StylableElement {
  if (!map || typeof map !== 'object' || (map as StyleMap)._element === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return (map as StyleMap)._element! as StylableElement;
}

export function workletDataText(href: string): string | null {
  var comma = href.indexOf(',');
  if (comma < 0) return null;
  var meta = href.slice(5, comma);
  var body = href.slice(comma + 1);
  try {
    if (meta.indexOf(';base64') >= 0) return atob(body);
    return decodeURIComponent(body);
  } catch (error) {
    return null;
  }
}

export function workletAbortError() {
  return new DOMException('The worklet module could not be loaded', 'AbortError');
}

export function workletImportsAllowed(text: unknown, base: string, doc: Document | null): boolean {
  if (typeof text !== 'string' || !doc) {
    return true;
  }
  var pattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  var match;
  while ((match = pattern.exec(text)) !== null) {
    var target;
    try {
      target = new URL(match[1]!, base).href;
    } catch (error) {
      continue;
    }
    if (
      typeof zipHost.__zipMixedContentURL === 'function' &&
      zipHost.__zipMixedContentURL(target, 'script', doc) === null
    ) {
      return false;
    }
    if (
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false
    ) {
      return false;
    }
  }
  return true;
}

export function workletFetch(href: string, doc: Document | null): PromiseLike<unknown> {
  var check = function (next: string): boolean {
    if (
      doc &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(doc, 'script-src', next, {}) === false
    ) {
      return false;
    }
    return true;
  };
  interface WorkletFetchResponse {
    ok?: boolean;
    text?: () => PromiseLike<unknown>;
  }
  var fetchScript = windowState(globalThis)['fetchScript'] as
    | ((...args: unknown[]) => Promise<WorkletFetchResponse>)
    | undefined;
  if (typeof fetchScript === 'function') {
    return (
      fetchScript(
        href,
        {
          method: 'GET',
          mode: 'cors',
          credentials: 'same-origin',
        },
        check,
        'paintworklet',
      ) as Promise<WorkletFetchResponse>
    ).then(
      function (response) {
        if (!response || response.ok === false) {
          throw workletAbortError();
        }
        if (typeof response.text === 'function') {
          return response.text().then(function (text) {
            if (!workletImportsAllowed(text, href, doc)) {
              throw workletAbortError();
            }
            return undefined;
          });
        }
        return undefined;
      },
      function () {
        throw workletAbortError();
      },
    );
  }
  return Promise.resolve();
}

export function workletAddModule(url: unknown): PromiseLike<unknown> {
  var doc = typeof document === 'undefined' ? null : document;
  var base =
    (doc && (doc.URL || doc.baseURI)) ||
    (typeof location === 'object' && location && location.href) ||
    '';
  var href: string;
  try {
    href = new URL(String(url), base).href;
  } catch (error) {
    try {
      href = new URL(String(url)).href;
    } catch (fallbackError) {
      return Promise.reject(new TypeError('Failed to load worklet module'));
    }
  }
  if (
    typeof zipHost.__zipMixedContentURL === 'function' &&
    zipHost.__zipMixedContentURL(href, 'script', doc) === null
  ) {
    return Promise.reject(workletAbortError());
  }
  if (
    doc &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    zipHost.__zipCSPAllowFetch(doc, 'script-src', href, {}) === false
  ) {
    return Promise.reject(new TypeError('Failed to load worklet module'));
  }
  if (href.indexOf('data:') === 0) {
    var text = workletDataText(href);
    if (text === null) return Promise.resolve();
    var match = /import\s+['"]([^'"]+)['"]/.exec(text);
    if (!match) return Promise.resolve();
    var target;
    try {
      target = new URL(match[1]!, base).href;
    } catch (error) {
      return Promise.reject(new TypeError('Failed to load worklet module'));
    }
    if (
      typeof zipHost.__zipMixedContentURL === 'function' &&
      zipHost.__zipMixedContentURL(target, 'script', doc) === null
    ) {
      return Promise.reject(workletAbortError());
    }
    if (
      doc &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false
    ) {
      return Promise.reject(new TypeError('Failed to load worklet module'));
    }
    return workletFetch(target, doc);
  }
  if (href.indexOf('blob:') === 0) {
    var blob =
      typeof zipHost.__zipObjectUrl === 'function'
        ? (zipHost.__zipObjectUrl(href) as { text?: () => PromiseLike<unknown> } | undefined)
        : undefined;
    if (!blob || typeof blob.text !== 'function') return Promise.resolve();
    return blob.text().then(
      function (text) {
        if (!workletImportsAllowed(text, href, doc)) {
          throw workletAbortError();
        }
        return undefined;
      },
      function () {
        throw workletAbortError();
      },
    );
  }
  return workletFetch(href, doc);
}

export function makeWorklet(name: string): { addModule: (url: unknown) => PromiseLike<unknown> } {
  var worklet = {
    addModule: function addModule(url: unknown) {
      return workletAddModule(url);
    },
  };
  Object.defineProperty(worklet, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  return worklet;
}
