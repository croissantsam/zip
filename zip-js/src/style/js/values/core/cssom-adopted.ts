import { host as zipHost } from 'zip:host';
import { S, SHEETS } from './state';
import { CSSStyleSheet, styleSheetFor } from './stylesheets';

var ADOPTED = new WeakMap<object, object[]>();

export function adoptedGetter(this: object): object[] {
  var list = ADOPTED.get(this);
  if (list === undefined) {
    list = [];
    ADOPTED.set(this, list);
  }
  return Object.freeze(list.slice()) as object[];
}

function adoptedSetter(this: object, value: unknown): void {
  if (!Array.isArray(value)) throw new TypeError('adoptedStyleSheets must be a sequence');
  var next: object[] = [];
  for (var index = 0; index < value.length; index++) {
    var sheet = value[index];
    if (!(sheet instanceof CSSStyleSheet)) throw new TypeError('Not a CSSStyleSheet');
    if (next.indexOf(sheet as object) !== -1) throw new TypeError('Duplicate stylesheet');
    if (SHEETS.get(sheet)?.ownerNode)
      throw new DOMException('Sheet has an owner node', 'NotAllowedError');
    next.push(sheet as object);
  }
  ADOPTED.set(this, next);
  S.CSSOM_EPOCH += 1;
}

export function installAdoptedStyleSheets(): void {
  (zipHost as unknown as Record<string, unknown>)['__zipGetAdoptedStyleSheets'] = adoptedGetter;
  (zipHost as unknown as Record<string, unknown>)['__zipSetAdoptedStyleSheets'] = adoptedSetter;
  var globals = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var shadow = globals['ShadowRoot'];
  if (shadow !== undefined && shadow.prototype !== undefined) {
    if (Object.getOwnPropertyDescriptor(shadow.prototype, 'adoptedStyleSheets') === undefined) {
      Object.defineProperty(shadow.prototype, 'adoptedStyleSheets', {
        get: adoptedGetter,
        set: adoptedSetter,
        enumerable: true,
        configurable: true,
      });
    }
  }
}

export function installStyleDisabled(): void {
  function getter(this: Element): unknown {
    if (this !== null && typeof this === 'object' && this.localName === 'style') {
      var sheet = styleSheetFor(this);
      if (sheet === null) return false;
      var state = SHEETS.get(sheet);
      return state !== undefined && state.disabled === true;
    }
    return undefined;
  }
  function setter(this: Element, value: unknown): void {
    if (this !== null && typeof this === 'object' && this.localName === 'style') {
      var sheet = styleSheetFor(this);
      if (sheet !== null) {
        var state = SHEETS.get(sheet);
        if (state !== undefined) state.disabled = Boolean(value);
      }
      return;
    }
  }
  var globals = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var styleCtor = globals['HTMLStyleElement'];
  if (styleCtor !== undefined && styleCtor.prototype !== undefined) {
    Object.defineProperty(styleCtor.prototype, 'disabled', {
      get: getter,
      set: setter,
      enumerable: true,
      configurable: true,
    });
  }
  if (typeof Element === 'function') {
    var existing = Object.getOwnPropertyDescriptor(Element.prototype, 'disabled');
    if (existing !== undefined && existing.get !== undefined && existing.set !== undefined) {
      var oldGet = existing.get;
      var oldSet = existing.set;
      Object.defineProperty(Element.prototype, 'disabled', {
        get: function (this: Element) {
          if (this !== null && typeof this === 'object' && this.localName === 'style') {
            return getter.call(this);
          }
          return oldGet.call(this) as unknown;
        },
        set: function (this: Element, value: unknown) {
          if (this !== null && typeof this === 'object' && this.localName === 'style') {
            setter.call(this, value);
            return;
          }
          oldSet.call(this, value);
        },
        enumerable: existing.enumerable === true,
        configurable: true,
      });
    }
  }
}
