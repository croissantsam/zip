import { host as zipHost } from 'zip:host';
import { RULE_DECL_RULES, RULE_DECLS, S, SHEETS } from './state';
import { find, parse, put, serialize, toUnsignedLong } from './properties';
import type { StyleItem } from './computed-values';
import { parseRules } from './counter-rules';
import { canonicalSelector } from './selector-text';
import { CSSOM_NAMES, makeRule } from './cssom-rules';
export { makeRule } from './cssom-rules';
import { installAdoptedStyleSheets, installStyleDisabled } from './cssom-adopted';
import { itemsOf } from './computed-items';
import type { ParsedRule } from './counter-rules';
import { CSSCounterStyleRule } from './counter-rules';
import { CSSStyleDeclaration, ruleDeclaration } from './declaration';
import { CSSImportRule, CSSStyleSheet, styleSheetFor } from './stylesheets';

export interface RuleExtra {
  condition?: string;
  mediaList?: object;
  media?: string;
  containerName?: string;
  containerQuery?: string;
  uri?: string;
  prefix?: string;
  name?: string;
  names?: string[];
  start?: string;
  end?: string;
  syntax?: string;
  inherits?: string;
  initialValue?: string;
  importRule?: object;
}

export interface RuleState {
  kind: string;
  type: number;
  rawCss: string;
  prelude: string;
  body: string;
  selectorText?: string | undefined;
  items?: StyleItem[] | undefined;
  decl?: CSSStyleDeclaration | undefined;
  dirty?: boolean | undefined;
  parentRule: object | null;
  parentStyleSheet: object | null;
  children?: object[] | undefined;
  childList?: object | undefined;
  extra?: RuleExtra;
}

export var RULE_STATE = new WeakMap<object, RuleState>();
var LIST_RULES = new WeakMap<object, object[]>();
var MEDIA_TEXT = new WeakMap<object, { text: string }>();

export function ruleState(rule: object): RuleState {
  var state = RULE_STATE.get(rule);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}

export function CSSRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSStyleRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSGroupingRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSConditionRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSMediaRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSSupportsRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSContainerRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSNamespaceRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSFontFaceRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSPageRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSMarginRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSKeyframesRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSKeyframeRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSLayerBlockRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSLayerStatementRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSScopeRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSPropertyRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSRuleList(): void {
  throw new TypeError('Illegal constructor');
}

export function MediaList(): void {
  throw new TypeError('Illegal constructor');
}

export function makeRuleList(rules: object[]): object {
  var target = Object.create(CSSRuleList.prototype);
  var proxy = new Proxy(target, {
    get: function (t, key, receiver) {
      if (key === 'length') return rules.length;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        return position < rules.length ? rules[position] : undefined;
      }
      return Reflect.get(t, key, receiver);
    },
    has: function (t, key) {
      if (key === 'length') return true;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        return Number(key) < rules.length;
      }
      return Reflect.has(t, key);
    },
    ownKeys: function () {
      var keys: (string | symbol)[] = [];
      for (var index = 0; index < rules.length; index++) keys.push(String(index));
      keys.push('length');
      return keys;
    },
    getOwnPropertyDescriptor: function (t, key) {
      if (key === 'length') {
        return { value: rules.length, writable: false, enumerable: false, configurable: true };
      }
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        if (position < rules.length) {
          return { value: rules[position], writable: false, enumerable: true, configurable: true };
        }
      }
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  LIST_RULES.set(target, rules);
  LIST_RULES.set(proxy, rules);
  return proxy;
}

function refreshList(rule: object): void {
  var state = ruleState(rule);
  delete state.childList;
  S.CSSOM_EPOCH += 1;
}

export function mediaList(text: string): object {
  var target = Object.create(MediaList.prototype);
  var proxy = new Proxy(target, {
    get: function (t, key, receiver) {
      var state = MEDIA_TEXT.get(target)!;
      var parts = splitMedia(state.text);
      if (key === 'length') return parts.length;
      if (key === 'mediaText') return state.text;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        return position < parts.length ? parts[position] : undefined;
      }
      return Reflect.get(t, key, receiver);
    },
    set: function (t, key, value, receiver) {
      if (key === 'mediaText') {
        var state = MEDIA_TEXT.get(target)!;
        state.text = String(value).trim();
        return true;
      }
      return Reflect.set(t, key, value, receiver);
    },
  });
  MEDIA_TEXT.set(target, { text: text });
  MEDIA_TEXT.set(proxy, { text: text });
  return proxy;
}

function splitMedia(text: string): string[] {
  if (String(text).trim() === '') return [];
  return String(text)
    .split(',')
    .map(function (part) {
      return part.trim();
    });
}

export function mediaTextOf(list: object): string {
  var state = MEDIA_TEXT.get(list);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state.text;
}

function declItemsFor(rule: object, state: RuleState, body: string): StyleItem[] {
  if (state.items === undefined) {
    state.items = parse(body);
  }
  return state.items;
}

function styleForRule(rule: object, state: RuleState, body: string): CSSStyleDeclaration {
  if (state.decl === undefined) {
    state.decl = ruleDeclaration(rule, declItemsFor(rule, state, body));
  }
  return state.decl;
}

function ruleCssText(rule: object): string {
  var state = ruleState(rule);
  if (state.kind === 'style') {
    if (state.items === undefined) state.items = parse('');
    var bodyText = serialize(state.items);
    if (bodyText === '') return (state.selectorText || '') + ' { }';
    return (state.selectorText || '') + ' { ' + bodyText + ' }';
  }
  if (state.kind === 'keyframe') {
    var items = declItemsFor(rule, state, state.body);
    var keyBody = serialize(items);
    if (keyBody === '') return (state.selectorText || '') + ' { }';
    return (state.selectorText || '') + ' { ' + keyBody + ' }';
  }
  if (state.dirty === true) {
    if (state.kind === 'page') {
      return (
        '@page' +
        (state.selectorText ? ' ' + state.selectorText : '') +
        ' { ' +
        serialize(declItemsFor(rule, state, state.body)) +
        ' }'
      );
    }
    if (state.kind === 'font-face') {
      return '@font-face { ' + serialize(declItemsFor(rule, state, state.body)) + ' }';
    }
    if (state.kind === 'media') {
      return (
        '@media ' +
        (ruleState(rule).extra!.condition as string) +
        ' { ' +
        childrenCssText(rule) +
        ' }'
      );
    }
    if (state.kind === 'supports') {
      return (
        '@supports ' +
        (ruleState(rule).extra!.condition as string) +
        ' { ' +
        childrenCssText(rule) +
        ' }'
      );
    }
  }
  return state.rawCss;
}

function childrenCssText(rule: object): string {
  var children = ruleState(rule).children || [];
  var parts: string[] = [];
  for (var index = 0; index < children.length; index++) parts.push(ruleCssText(children[index]!));
  return parts.join('');
}

function setRuleCssText(rule: object, value: unknown): void {
  var state = ruleState(rule);
  var parsed = parseRules(String(value));
  if (parsed.length === 0) return;
  var replacement = makeRule(parsed[0]!, state.parentRule, state.parentStyleSheet);
  var incoming = ruleState(replacement);
  state.rawCss = parsed[0]!.cssText || String(value);
  state.prelude = incoming.prelude;
  state.body = incoming.body;
  state.selectorText = incoming.selectorText || '';
  state.items = incoming.items || parse('');
  if (incoming.extra) state.extra = incoming.extra;
  if (state.decl !== undefined && state.items !== undefined) {
    var stored = RULE_DECLS.get(state.decl);
    if (stored !== undefined) {
      stored.splice(0, stored.length);
      for (var index = 0; index < state.items.length; index++) stored.push(state.items[index]!);
    }
  }
  state.dirty = false;
  S.CSSOM_EPOCH += 1;
}

function defineAccessor(
  proto: object,
  name: string,
  getter: (this: object) => unknown,
  setter?: (this: object, value: unknown) => void,
): void {
  var descriptor: PropertyDescriptor = {
    get: getter,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) descriptor.set = setter;
  Object.defineProperty(proto, name, descriptor);
}

function childRules(thisRule: object): object[] {
  var state = ruleState(thisRule);
  if (state.children === undefined) state.children = [];
  return state.children;
}

function ownDeclaration(thisRule: object): { state: RuleState; decl: CSSStyleDeclaration } {
  var state = ruleState(thisRule);
  var decl = styleForRule(thisRule, state, state.body);
  if (state.kind === 'font-face' && state.decl !== undefined) {
    var existing = Object.getOwnPropertyDescriptor(decl, Symbol.toStringTag);
    if (existing === undefined) {
      Object.defineProperty(decl, Symbol.toStringTag, {
        value: 'CSSFontFaceDescriptors',
        configurable: true,
      });
    }
  }
  return { state: state, decl: decl };
}

export function installCssom(): void {
  (
    globalThis as unknown as { __zipRuleDeclarationChanged?: (rule: object) => void }
  ).__zipRuleDeclarationChanged = function (rule: object) {
    var state = RULE_STATE.get(rule);
    if (state === undefined) return;
    state.dirty = true;
    S.CSSOM_EPOCH += 1;
  };

  Object.setPrototypeOf(CSSStyleRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSGroupingRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSConditionRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSMediaRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSSupportsRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSContainerRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSNamespaceRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSFontFaceRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSPageRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSMarginRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSKeyframesRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSKeyframeRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSLayerBlockRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSLayerStatementRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSScopeRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSPropertyRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSCounterStyleRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSImportRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSRule.prototype, Object.prototype);

  for (var nameIndex = 0; nameIndex < CSSOM_NAMES.length; nameIndex++) {
    var entry = CSSOM_NAMES[nameIndex]!;
    var ctor = entry.ctor as { prototype: object };
    Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
      value: entry.name,
      configurable: true,
    });
    (globalThis as unknown as Record<string, unknown>)[entry.name] = ctor;
  }

  var constants: Record<string, number> = {
    STYLE_RULE: 1,
    CHARSET_RULE: 2,
    IMPORT_RULE: 3,
    MEDIA_RULE: 4,
    FONT_FACE_RULE: 5,
    PAGE_RULE: 6,
    KEYFRAMES_RULE: 7,
    KEYFRAME_RULE: 8,
    MARGIN_RULE: 9,
    NAMESPACE_RULE: 10,
    COUNTER_STYLE_RULE: 11,
    SUPPORTS_RULE: 12,
    FONT_FEATURE_VALUES_RULE: 14,
    VIEW_TRANSITION_RULE: 15,
  };
  var constantNames = Object.keys(constants);
  for (var side = 0; side < 2; side++) {
    var target = side === 0 ? CSSRule : CSSRule.prototype;
    for (var ci = 0; ci < constantNames.length; ci++) {
      var key = constantNames[ci]!;
      Object.defineProperty(target, key, {
        value: constants[key],
        enumerable: true,
        writable: false,
        configurable: false,
      });
    }
  }

  defineAccessor(CSSRule.prototype, 'type', function () {
    return ruleState(this).type;
  });
  defineAccessor(CSSRule.prototype, 'parentRule', function () {
    return ruleState(this).parentRule;
  });
  defineAccessor(CSSRule.prototype, 'parentStyleSheet', function () {
    return ruleState(this).parentStyleSheet;
  });
  defineAccessor(
    CSSRule.prototype,
    'cssText',
    function () {
      var state = ruleState(this);
      if (state.kind === 'counter-style')
        return (this as { __zipCounter?: unknown }).__zipCounter !== undefined
          ? String(
              Object.getOwnPropertyDescriptor(CSSCounterStyleRule.prototype, 'cssText')?.get?.call(
                this,
              ),
            )
          : '';
      return ruleCssText(this);
    },
    function (value) {
      setRuleCssText(this, value);
    },
  );

  defineAccessor(
    CSSStyleRule.prototype,
    'selectorText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var canonical = canonicalSelector(String(value));
      // An invalid selector leaves the rule unchanged.
      if (canonical === null) return;
      var state = ruleState(this);
      state.selectorText = canonical;
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(
    CSSStyleRule.prototype,
    'style',
    function () {
      return ownDeclaration(this).decl;
    },
    function (value) {
      ownDeclaration(this).decl.cssText = value as string;
    },
  );
  defineAccessor(CSSStyleRule.prototype, 'declarations', function () {
    var parts = ownDeclaration(this);
    return parts.state.items!;
  });
  defineAccessor(CSSStyleRule.prototype, 'cssRules', function () {
    return makeRuleList([]);
  });

  defineAccessor(CSSGroupingRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  Object.defineProperty(CSSGroupingRule.prototype, 'insertRule', {
    value: function (this: object, ruleText: unknown, index?: unknown): number {
      var rules = childRules(this);
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      var parsed = parseRules(String(ruleText));
      if (parsed.length === 0) throw new DOMException('Invalid rule', 'SyntaxError');
      var state = ruleState(this);
      var inserted: object[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        inserted.push(makeRule(parsed[ri]!, this, state.parentStyleSheet));
      }
      Array.prototype.splice.apply(
        rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      refreshList(this);
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSGroupingRule.prototype, 'deleteRule', {
    value: function (this: object, index: unknown): void {
      var rules = childRules(this);
      var position = toUnsignedLong(index);
      if (position >= rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      rules.splice(position, 1);
      refreshList(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  defineAccessor(CSSConditionRule.prototype, 'conditionText', function () {
    return (ruleState(this).extra!.condition as string) || '';
  });
  defineAccessor(CSSMediaRule.prototype, 'media', function () {
    var extra = ruleState(this).extra!;
    if (extra.mediaList === undefined)
      extra.mediaList = mediaList((extra.condition as string) || '');
    return extra.mediaList;
  });
  defineAccessor(
    CSSMediaRule.prototype,
    'conditionText',
    function () {
      return (ruleState(this).extra!.condition as string) || '';
    },
    function (value) {
      ruleState(this).extra!.condition = String(value).trim();
    },
  );
  defineAccessor(CSSContainerRule.prototype, 'containerName', function () {
    return (ruleState(this).extra!.containerName as string) || '';
  });
  defineAccessor(CSSContainerRule.prototype, 'containerQuery', function () {
    return (ruleState(this).extra!.containerQuery as string) || '';
  });

  defineAccessor(CSSNamespaceRule.prototype, 'namespaceURI', function () {
    return (ruleState(this).extra!.uri as string) || '';
  });
  defineAccessor(CSSNamespaceRule.prototype, 'prefix', function () {
    return (ruleState(this).extra!.prefix as string) || '';
  });

  defineAccessor(CSSFontFaceRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });
  defineAccessor(
    CSSPageRule.prototype,
    'selectorText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var state = ruleState(this);
      state.selectorText = String(value);
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSPageRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });
  defineAccessor(CSSMarginRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSMarginRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });

  defineAccessor(
    CSSKeyframesRule.prototype,
    'name',
    function () {
      return (ruleState(this).extra!.name as string) || '';
    },
    function (value) {
      var text = String(value).trim();
      if (text === '' || text === 'none') return;
      ruleState(this).extra!.name = text;
      ruleState(this).dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSKeyframesRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'appendRule', {
    value: function (this: object, ruleText: unknown): void {
      var rules = childRules(this);
      var parsed = parseRules(String(ruleText), false);
      for (var index = 0; index < parsed.length; index++) {
        var item = parsed[index]!;
        if (item.selectorText === undefined) continue;
        var rule = Object.create(CSSKeyframeRule.prototype);
        RULE_STATE.set(rule, {
          kind: 'keyframe',
          type: 8,
          rawCss: item.cssText || '',
          prelude: item.selectorText,
          body: '',
          selectorText: item.selectorText,
          items: item.declarations ? item.declarations.slice() : parse(''),
          parentRule: this,
          parentStyleSheet: ruleState(this).parentStyleSheet,
        });
        rules.push(rule);
      }
      refreshList(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'deleteRule', {
    value: function (this: object, selector: unknown): void {
      var rules = childRules(this);
      var key = String(selector).trim();
      for (var index = 0; index < rules.length; index++) {
        if ((ruleState(rules[index]!).selectorText || '').trim() === key) {
          rules.splice(index, 1);
          refreshList(this);
          return;
        }
      }
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'findRule', {
    value: function (this: object, selector: unknown): object | null {
      var rules = childRules(this);
      var key = String(selector).trim();
      for (var index = 0; index < rules.length; index++) {
        if ((ruleState(rules[index]!).selectorText || '').trim() === key) return rules[index]!;
      }
      return null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  defineAccessor(
    CSSKeyframeRule.prototype,
    'keyText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var state = ruleState(this);
      state.selectorText = String(value);
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSKeyframeRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });

  defineAccessor(CSSImportRule.prototype, 'media', function () {
    var extra = ruleState(this).extra!;
    if (extra.mediaList === undefined) {
      var text = (extra.media as string) || '';
      extra.mediaList = mediaList(text);
    }
    return extra.mediaList;
  });
  defineAccessor(CSSImportRule.prototype, 'layerName', function () {
    var state = ruleState(this);
    var match = /^@import[\s\S]*?\blayer(?:\(\s*([^)]*)\))?/i.exec(state.prelude);
    if (match === null) return null;
    return match[1] ? match[1].trim() : '';
  });
  defineAccessor(CSSImportRule.prototype, 'supportsText', function () {
    return null;
  });

  defineAccessor(CSSLayerBlockRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSLayerStatementRule.prototype, 'nameList', function () {
    var names = (ruleState(this).extra!.names as string[]) || [];
    return Object.freeze(names.slice());
  });
  defineAccessor(CSSScopeRule.prototype, 'start', function () {
    return (ruleState(this).extra!.start as string) || '';
  });
  defineAccessor(CSSScopeRule.prototype, 'end', function () {
    return (ruleState(this).extra!.end as string) || '';
  });
  defineAccessor(CSSPropertyRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSPropertyRule.prototype, 'syntax', function () {
    return (ruleState(this).extra!.syntax as string) || '';
  });
  defineAccessor(CSSPropertyRule.prototype, 'inherits', function () {
    return String(ruleState(this).extra!.inherits).toLowerCase() === 'true';
  });
  defineAccessor(CSSPropertyRule.prototype, 'initialValue', function () {
    var value = ruleState(this).extra!.initialValue;
    return value === undefined ? null : value;
  });

  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.iterator, {
    value: function (this: CSSStyleDeclaration): Iterator<string> {
      var items = itemsOf(this);
      var names: string[] = [];
      for (var index = 0; index < items.length; index++) names.push(items[index]!.name);
      return names[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CSSRuleList.prototype, 'item', {
    value: function (this: object, index: unknown): object | null {
      var rules = LIST_RULES.get(this);
      if (rules === undefined) throw new TypeError('Illegal invocation');
      var position = toUnsignedLong(index);
      return position < rules.length ? rules[position]! : null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSRuleList.prototype, Symbol.iterator, {
    value: function (this: object): Iterator<object> {
      var rules = LIST_RULES.get(this);
      if (rules === undefined) throw new TypeError('Illegal invocation');
      return rules[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(MediaList.prototype, 'item', {
    value: function (this: object, index: unknown): string | null {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var parts = splitMedia(state.text);
      var position = toUnsignedLong(index);
      return position < parts.length ? parts[position]! : null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(MediaList.prototype, Symbol.iterator, {
    value: function (this: object): Iterator<string> {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return splitMedia(state.text)[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  defineAccessor(
    MediaList.prototype,
    'mediaText',
    function () {
      return mediaTextOf(this);
    },
    function (value) {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      state.text = String(value).trim();
    },
  );

  Object.defineProperty(CSSStyleSheet.prototype, 'media', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var value = state.mediaValue === undefined ? '' : String(state.mediaValue);
      if (state.mediaListText !== value || state.mediaList === undefined) {
        state.mediaListText = value;
        state.mediaList = mediaList(value);
      }
      return state.mediaList;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', {
    value: function (this: object, text: unknown): object {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var source = String(text);
      if (state.constructed !== true) {
        throw new DOMException('Not a constructed stylesheet', 'NotAllowedError');
      }
      var parsed = parseRules(source);
      var rules: object[] = [];
      for (var index = 0; index < parsed.length; index++) {
        if (parsed[index]!.importPrelude !== undefined) {
          throw new DOMException('@import is not allowed in replaceSync', 'NotAllowedError');
        }
        rules.push(makeRule(parsed[index]!, null, this));
      }
      state.rules = rules;
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return this;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replace', {
    value: function (this: object, text: unknown): Promise<object> {
      var sheet = this;
      try {
        (
          CSSStyleSheet.prototype as unknown as { replaceSync: (t: unknown) => object }
        ).replaceSync.call(sheet, text);
        return Promise.resolve(sheet);
      } catch (error) {
        return Promise.reject(error as Error);
      }
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (state.list === undefined) state.list = makeRuleList(state.rules);
      return state.list;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'insertRule', {
    value: function (this: object, ruleText: unknown, index?: unknown): number {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (ruleText === undefined) throw new TypeError('1 argument required, but only 0 present.');
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var parsed = parseRules(String(ruleText));
      if (parsed.length === 0) {
        throw new DOMException('The rule is not valid.', 'SyntaxError');
      }
      var inserted: object[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        inserted.push(makeRule(parsed[ri]!, null, this));
      }
      Array.prototype.splice.apply(
        state.rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(CSSStyleSheet.prototype, 'removeRule', {
    value: function (this: object, index?: unknown): void {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position >= state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      state.rules.splice(position, 1);
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'addRule', {
    value: function (this: object, selector?: unknown, style?: unknown, index?: unknown): number {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var selectorText = selector === undefined ? 'undefined' : String(selector);
      var styleText = style === undefined ? '' : String(style);
      var position = index === undefined ? state.rules.length : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var parsed = parseRules(selectorText + ' { ' + styleText + ' }');
      if (parsed.length === 0) return -1;
      var inserted: object[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        inserted.push(makeRule(parsed[ri]!, null, this));
      }
      Array.prototype.splice.apply(
        state.rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return -1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'rules', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (state.list === undefined) state.list = makeRuleList(state.rules);
      return state.list;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
    value: function (this: object, index?: unknown): void {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (index === undefined) throw new TypeError('1 argument required, but only 0 present.');
      var position = toUnsignedLong(index);
      if (position >= state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      state.rules.splice(position, 1);
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  installStyleDisabled();
  installAdoptedStyleSheets();
}
