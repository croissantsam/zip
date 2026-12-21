(function () {
  'use strict';

  globalThis.__zipSvgInterfaceNamed('SVGLengthList');
  globalThis.__zipSvgInterfaceNamed('SVGNumberList');
  globalThis.__zipSvgInterfaceNamed('SVGPointList');
  globalThis.__zipSvgInterfaceNamed('SVGStringList');
  globalThis.__zipSvgInterfaceNamed('SVGTransformList');

  interface ListItem {
    [key: string]: unknown;
    valueAsString?: string;
    value?: number;
    x?: number;
    y?: number;
  }
  interface ListState {
    kind: string;
    object: Record<string, unknown>;
    element: Element | null;
    attr: string | null;
    readonly: boolean;
    lastRaw: string | null | undefined;
    items: ListItem[];
    indexCount: number;
    registered: boolean;
  }
  interface ListKind {
    parse(raw: unknown, attr?: string): unknown[];
    constructor?: () => new (...args: unknown[]) => object;
    make?: (value: unknown) => ListItem;
    write?: (item: ListItem, value: unknown) => void;
    clone?: (item: ListItem) => ListItem;
    bind?: (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) => void;
    format?: (item: ListItem) => string;
  }
  interface TransformPart {
    type: number;
    angle: number;
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
  }

  var formatNumber = function (value: number): string {
    return globalThis.__zipSvgFormatNumber(value) as string;
  };
  var parseNumber = function (text: unknown): number | null {
    return globalThis.__zipSvgParseNumber(text) as number | null;
  };

  function domError(name: string, message: string): DOMException {
    return new globalThis.DOMException(message, name);
  }
  function throwReadOnly(): void {
    throw domError('NoModificationAllowedError', 'The list is read only.');
  }
  function throwIndex(): void {
    throw domError('IndexSizeError', 'The index is outside the list.');
  }
  function toIndex(value: unknown): number {
    var number = Number(value);
    if (!Number.isFinite(number) || number === 0) return 0;
    return Math.trunc(number);
  }

  // ----- Attribute grammars ----------------------------------------------

  function tokens(raw: unknown): string[] {
    if (raw === null || raw === undefined) return [];
    var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    if (text === '') return [];
    return text.split(/[\s,]+/);
  }

  function parseNumberList(raw: unknown): number[] {
    var parts = tokens(raw);
    var values: number[] = [];
    for (var index = 0; index < parts.length; index++) {
      var value = parseNumber(parts[index]!);
      if (value === null) return [];
      values.push(value);
    }
    return values;
  }

  function parseLengthList(raw: unknown): SVGLength[] {
    var parts = tokens(raw);
    var values: SVGLength[] = [];
    for (var index = 0; index < parts.length; index++) {
      var value = globalThis.__zipSvgParseLength(parts[index]!);
      if (value === null) return [];
      values.push(value as SVGLength);
    }
    return values;
  }

  function parseStringList(raw: unknown, attr?: string): string[] {
    if (attr === 'systemLanguage') {
      if (raw === null || raw === undefined) return [];
      return String(raw)
        .split(',')
        .map(function (part: string): string {
          return part.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
        });
    }
    return tokens(raw);
  }

  function parsePointList(raw: unknown): Array<{ x: number; y: number }> {
    if (raw === null || raw === undefined) return [];
    var text = String(raw);
    var numbers: number[] = [];
    var index = 0;
    var length = text.length;
    var lastWasNumber = false;
    var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
    while (index < length) {
      while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
      if (index >= length) break;
      if (text[index] === ',') {
        if (!lastWasNumber) return [];
        index++;
        lastWasNumber = false;
        while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
        if (index >= length) break;
      }
      var match = NUMBER.exec(text.slice(index));
      if (match === null) return [];
      var number = Number(match[0]);
      if (!Number.isFinite(number)) return [];
      numbers.push(number);
      index += match[0].length;
      lastWasNumber = true;
    }
    if (numbers.length % 2 === 1) numbers.pop();
    var points: Array<{ x: number; y: number }> = [];
    for (var pair = 0; pair < numbers.length; pair += 2) {
      points.push({ x: numbers[pair]!, y: numbers[pair + 1]! });
    }
    return points;
  }

  function parseTransformList(raw: unknown): TransformPart[] {
    if (raw === null || raw === undefined) return [];
    var text = String(raw);
    var index = 0;
    var length = text.length;
    var result: TransformPart[] = [];
    var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
    function skipSpace() {
      while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
    }
    skipSpace();
    if (index >= length) return [];
    while (index < length) {
      var nameMatch = /^[a-zA-Z]+/.exec(text.slice(index));
      if (nameMatch === null) return [];
      var name = nameMatch[0]!;
      index += name.length;
      skipSpace();
      if (text[index] !== '(') return [];
      index++;
      var args: number[] = [];
      while (true) {
        skipSpace();
        if (index < length && text[index] === ')') {
          index++;
          break;
        }
        if (index < length && text[index] === ',') {
          index++;
          skipSpace();
          continue;
        }
        var numberMatch = NUMBER.exec(text.slice(index));
        if (numberMatch === null) return [];
        var number = Number(numberMatch[0]!);
        if (!Number.isFinite(number)) return [];
        args.push(number);
        index += numberMatch[0]!.length;
      }
      var parsed = transformFromFunction(name, args);
      if (parsed === null) return [];
      result.push(parsed);
      skipSpace();
      if (index < length && text[index] === ',') {
        index++;
        skipSpace();
        if (index >= length) return [];
      }
    }
    return result;
  }

  function transformFromFunction(name: string, args: number[]): TransformPart | null {
    if (name === 'matrix') {
      if (args.length !== 6) return null;
      return {
        type: 1,
        angle: 0,
        a: args[0]!,
        b: args[1]!,
        c: args[2]!,
        d: args[3]!,
        e: args[4]!,
        f: args[5]!,
      };
    }
    if (name === 'translate') {
      if (args.length !== 1 && args.length !== 2) return null;
      var tx = args[0]!,
        ty = args.length === 2 ? args[1]! : 0;
      return { type: 2, angle: 0, a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
    }
    if (name === 'scale') {
      if (args.length !== 1 && args.length !== 2) return null;
      var sx = args[0]!,
        sy = args.length === 2 ? args[1]! : sx;
      return { type: 3, angle: 0, a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
    }
    if (name === 'rotate') {
      if (args.length !== 1 && args.length !== 3) return null;
      var angle = args[0]!;
      var cx = args.length === 3 ? args[1]! : 0;
      var cy = args.length === 3 ? args[2]! : 0;
      var radians = (angle * Math.PI) / 180;
      var cos = Math.cos(radians),
        sin = Math.sin(radians);
      return {
        type: 4,
        angle: angle,
        a: cos,
        b: sin,
        c: -sin,
        d: cos,
        e: cx - cos * cx + sin * cy,
        f: cy - sin * cx - cos * cy,
      };
    }
    if (name === 'skewX') {
      if (args.length !== 1) return null;
      return {
        type: 5,
        angle: args[0]!,
        a: 1,
        b: 0,
        c: Math.tan((args[0]! * Math.PI) / 180),
        d: 1,
        e: 0,
        f: 0,
      };
    }
    if (name === 'skewY') {
      if (args.length !== 1) return null;
      return {
        type: 6,
        angle: args[0]!,
        a: 1,
        b: Math.tan((args[0]! * Math.PI) / 180),
        c: 0,
        d: 1,
        e: 0,
        f: 0,
      };
    }
    return null;
  }

  // ----- Item adapters ---------------------------------------------------

  var KINDS: Record<string, ListKind> = {
    number: {
      parse: parseNumberList,
      constructor: function () {
        return globalThis.SVGNumber as unknown as new (...args: unknown[]) => object;
      },
      make: function (value: unknown) {
        return globalThis.__zipSvgMakeNumber(value) as ListItem;
      },
      write: function (item: ListItem, value: unknown) {
        globalThis.__zipSvgNumberWriteRaw(item, value);
      },
      clone: function (item: ListItem) {
        return globalThis.__zipSvgNumberClone(item) as ListItem;
      },
      bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
        globalThis.__zipSvgNumberBind(item, guard, changed);
      },
      format: function (item: ListItem) {
        return formatNumber(globalThis.__zipSvgNumberRead(item) as number);
      },
    },
    length: {
      parse: parseLengthList,
      constructor: function () {
        return globalThis.SVGLength as unknown as new (...args: unknown[]) => object;
      },
      make: function (value: unknown) {
        return globalThis.__zipSvgMakeLength(value) as ListItem;
      },
      write: function (item: ListItem, value: unknown) {
        globalThis.__zipSvgLengthWriteRaw(item, value);
      },
      clone: function (item: ListItem) {
        return globalThis.__zipSvgLengthClone(item) as ListItem;
      },
      bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
        globalThis.__zipSvgLengthBind(item, guard, changed);
      },
      format: function (item: ListItem) {
        return String(item.valueAsString);
      },
    },
    point: {
      parse: parsePointList,
      constructor: function () {
        return globalThis.SVGPoint as unknown as new (...args: unknown[]) => object;
      },
      make: function (value: unknown) {
        return globalThis.__zipSvgMakePoint(
          (value as { x: unknown; y: unknown }).x,
          (value as { x: unknown; y: unknown }).y,
        ) as ListItem;
      },
      write: function (item: ListItem, value: unknown) {
        globalThis.__zipSvgPointWriteRaw(item, value);
      },
      clone: function (item: ListItem) {
        return globalThis.__zipSvgPointClone(item) as ListItem;
      },
      bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
        globalThis.__zipSvgPointBind(item, guard, changed);
      },
      format: function (item: ListItem) {
        var point = globalThis.__zipSvgPointRead(item) as { x: number; y: number };
        return formatNumber(point.x) + ',' + formatNumber(point.y);
      },
    },
    transform: {
      parse: parseTransformList,
      constructor: function () {
        return globalThis.SVGTransform as unknown as new (...args: unknown[]) => object;
      },
      make: function (value: unknown) {
        var item = globalThis.__zipSvgMakeTransform() as ListItem;
        globalThis.__zipSvgTransformWriteRaw(item, value);
        return item;
      },
      write: function (item: ListItem, value: unknown) {
        globalThis.__zipSvgTransformWriteRaw(item, value);
      },
      clone: function (item: ListItem) {
        return globalThis.__zipSvgTransformClone(item) as ListItem;
      },
      bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
        globalThis.__zipSvgTransformBind(item, guard, changed);
      },
      format: function (item: ListItem) {
        var raw = globalThis.__zipSvgTransformRead(item) as {
          a: number;
          b: number;
          c: number;
          d: number;
          e: number;
          f: number;
        };
        return (
          'matrix(' + [raw.a, raw.b, raw.c, raw.d, raw.e, raw.f].map(formatNumber).join(',') + ')'
        );
      },
    },
    string: {
      parse: parseStringList,
    } as ListKind,
  };

  var LIST_STATE = new WeakMap<object, ListState>();
  var ATTACHED = new WeakMap<object, ListState>();
  var REGISTRY = new WeakMap<object, Record<string, ListItem[]>>();
  var CACHE = new WeakMap<object, Record<string, unknown>>();

  function listState(list: unknown): ListState {
    var state = LIST_STATE.get(list as object);
    if (state === undefined) throw new TypeError('Illegal invocation');
    return state;
  }

  function register(state: ListState): void {
    if (!state.element || state.registered) return;
    var map = REGISTRY.get(state.element);
    if (map === undefined) {
      map = Object.create(null) as Record<string, ListItem[]>;
      REGISTRY.set(state.element, map);
    }
    var key = (state.attr as string).toLowerCase();
    if (map[key] === undefined) map[key] = [];
    map[key]!.push(state.object as unknown as ListItem);
    state.registered = true;
  }

  function bindItem(state: ListState, item: ListItem): void {
    var kind = KINDS[state.kind]!;
    var guard = state.readonly ? throwReadOnly : null;
    var changed = state.readonly
      ? null
      : function () {
          itemChanged(state, item);
        };
    kind.bind!(item, guard, changed);
    if (
      state.kind === 'length' &&
      state.element &&
      typeof globalThis.__zipSvgLengthSetContext === 'function'
    ) {
      globalThis.__zipSvgLengthSetContext(item, state.element, state.attr);
    }
    ATTACHED.set(item as unknown as object, state);
  }

  function detachItem(state: ListState, item: ListItem): void {
    if (state.kind === 'string') return;
    KINDS[state.kind]!.bind!(item, null, null);
    ATTACHED.delete(item as unknown as object);
  }

  function serialize(state: ListState): string {
    if (state.kind === 'string') return state.items.join(' ');
    var kind = KINDS[state.kind]!;
    return state.items.map(kind.format!).join(' ');
  }

  function writeList(state: ListState): void {
    if (!state.element) return;
    var text = serialize(state);
    state.lastRaw = text;
    state.element.setAttribute(state.attr as string, text);
  }

  function itemChanged(state: ListState, item: ListItem): void {
    writeList(state);
  }

  function syncIndices(state: ListState): void {
    var list = state.object;
    var count = state.items.length;
    for (var old = state.indexCount - 1; old >= count; old--) {
      Reflect.deleteProperty(list, String(old));
    }
    for (var index = 0; index < count; index++) {
      if (Object.prototype.hasOwnProperty.call(list, String(index))) continue;
      (function (slot: number) {
        Object.defineProperty(list, String(slot), {
          configurable: true,
          enumerable: true,
          get: function () {
            return publicGetItem(state.object, slot);
          },
          set: function (value: unknown) {
            publicReplaceItem(state.object, value, slot);
          },
        });
      })(index);
    }
    state.indexCount = count;
  }

  function synchronize(state: ListState): void {
    if (!state.element) return;
    var raw: string | null = null;
    if (state.readonly && typeof globalThis.__zipSvgAnimatedValue === 'function') {
      try {
        var animated = globalThis.__zipSvgAnimatedValue(state.element, state.attr);
        if (animated !== null && animated !== undefined) raw = String(animated);
      } catch (error) {}
    }
    if (raw === null) raw = state.element.getAttribute(state.attr as string);
    if (raw === state.lastRaw) return;
    state.lastRaw = raw;
    var parsed = KINDS[state.kind]!.parse(raw, state.attr as string);
    if (state.kind === 'string') {
      state.items = parsed as ListItem[];
      syncIndices(state);
      return;
    }
    var items = state.items;
    var oldCount = items.length;
    var newCount = parsed.length;
    var shared = Math.min(oldCount, newCount);
    for (var index = 0; index < shared; index++) {
      KINDS[state.kind]!.write!(items[index]!, parsed[index]);
    }
    if (newCount < oldCount) {
      for (var removed = newCount; removed < oldCount; removed++) {
        detachItem(state, items[removed]!);
      }
      items.length = newCount;
    } else if (newCount > oldCount) {
      for (var added = oldCount; added < newCount; added++) {
        var item = KINDS[state.kind]!.make!(parsed[added]);
        bindItem(state, item);
        items.push(item);
      }
    }
    syncIndices(state);
  }

  function makeList(
    kind: string,
    prototype: object,
    element: unknown,
    attr: unknown,
    readonly: unknown,
  ): object {
    var list = Object.create(prototype) as Record<string, unknown>;
    var state: ListState = {
      kind: kind,
      object: list,
      element: (element as Element | null | undefined) || null,
      attr: (attr as string | null | undefined) || null,
      readonly: !!readonly,
      lastRaw: undefined,
      items: [],
      indexCount: 0,
      registered: false,
    };
    LIST_STATE.set(list, state);
    register(state);
    synchronize(state);
    return list;
  }

  function syncList(list: unknown): void {
    var state = LIST_STATE.get(list as object);
    if (state !== undefined) synchronize(state);
  }

  // ----- Argument conversion and list operations -------------------------

  function convertItem(state: ListState, value: unknown): ListItem {
    var kind = KINDS[state.kind]!;
    if (state.kind === 'string') return String(value) as unknown as ListItem;
    var constructor = kind.constructor!();
    if (!(value instanceof constructor)) {
      throw new TypeError('The value is not an item of this list.');
    }
    return value as ListItem;
  }

  function prepareItem(state: ListState, value: unknown): ListItem {
    var item = convertItem(state, value);
    if (state.kind === 'string') return item;
    if (ATTACHED.has(item as unknown as object)) return KINDS[state.kind]!.clone!(item);
    return item;
  }

  function publicGetItem(list: unknown, rawIndex: unknown): ListItem | undefined {
    var state = listState(list);
    synchronize(state);
    var index = toIndex(rawIndex);
    if (index < 0 || index >= state.items.length) throwIndex();
    return state.items[index];
  }
  function publicClear(list: unknown): void {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    for (var index = 0; index < state.items.length; index++) {
      detachItem(state, state.items[index]!);
    }
    state.items = [];
    syncIndices(state);
    writeList(state);
  }
  function publicInitialize(list: unknown, value: unknown): ListItem {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    if (arguments.length < 2) throw new TypeError('initialize needs 1 argument.');
    var item = prepareItem(state, value);
    for (var index = 0; index < state.items.length; index++) {
      detachItem(state, state.items[index]!);
    }
    state.items = [item];
    if (state.kind !== 'string') bindItem(state, item);
    syncIndices(state);
    writeList(state);
    return item;
  }
  function publicInsertItemBefore(list: unknown, value: unknown, rawIndex: unknown): ListItem {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    if (arguments.length < 2) throw new TypeError('insertItemBefore needs 1 argument.');
    var item = prepareItem(state, value);
    var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
    if (index < 0) index = 0;
    if (index > state.items.length) index = state.items.length;
    if (state.kind !== 'string') bindItem(state, item);
    state.items.splice(index, 0, item);
    syncIndices(state);
    writeList(state);
    return item;
  }
  function publicReplaceItem(list: unknown, value: unknown, rawIndex: unknown): ListItem {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    if (arguments.length < 2) throw new TypeError('replaceItem needs 1 argument.');
    var item = prepareItem(state, value);
    var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
    if (index < 0 || index >= state.items.length) throwIndex();
    var old = state.items[index]!;
    if (old !== item) detachItem(state, old);
    if (state.kind !== 'string') bindItem(state, item);
    state.items[index] = item;
    syncIndices(state);
    writeList(state);
    return item;
  }
  function publicRemoveItem(list: unknown, rawIndex: unknown): ListItem | undefined {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    var index = toIndex(arguments.length >= 2 ? rawIndex : 0);
    if (index < 0 || index >= state.items.length) throwIndex();
    var removed = state.items.splice(index, 1)[0];
    detachItem(state, removed!);
    syncIndices(state);
    writeList(state);
    return removed;
  }
  function publicAppendItem(list: unknown, value: unknown): ListItem {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    if (arguments.length < 2) throw new TypeError('appendItem needs 1 argument.');
    var item = prepareItem(state, value);
    if (state.kind !== 'string') bindItem(state, item);
    state.items.push(item);
    syncIndices(state);
    writeList(state);
    return item;
  }
  function publicConsolidate(list: unknown): ListItem | null {
    var state = listState(list);
    synchronize(state);
    if (state.readonly) throwReadOnly();
    if (state.kind !== 'transform') return null;
    if (state.items.length === 0) return null;
    var matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    for (var index = 0; index < state.items.length; index++) {
      var raw = globalThis.__zipSvgTransformRead(state.items[index]!) as {
        a: number;
        b: number;
        c: number;
        d: number;
        e: number;
        f: number;
      };
      matrix = {
        a: matrix.a * raw.a + matrix.c * raw.b,
        b: matrix.b * raw.a + matrix.d * raw.b,
        c: matrix.a * raw.c + matrix.c * raw.d,
        d: matrix.b * raw.c + matrix.d * raw.d,
        e: matrix.a * raw.e + matrix.c * raw.f + matrix.e,
        f: matrix.b * raw.e + matrix.d * raw.f + matrix.f,
      };
    }
    for (var old = 0; old < state.items.length; old++) {
      detachItem(state, state.items[old]!);
    }
    var item = KINDS['transform']!.make!({
      type: 1,
      angle: 0,
      a: matrix.a,
      b: matrix.b,
      c: matrix.c,
      d: matrix.d,
      e: matrix.e,
      f: matrix.f,
    });
    bindItem(state, item);
    state.items = [item];
    syncIndices(state);
    writeList(state);
    return item;
  }

  function namedFunction(
    name: string,
    length: number,
    body: (this: unknown, ...args: unknown[]) => unknown,
  ): (...args: unknown[]) => unknown {
    var wrapper = function (this: unknown): unknown {
      return body.apply(this, arguments as unknown as unknown[]);
    };
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    return wrapper;
  }
  function define(target: object, name: string, value: unknown): void {
    if (typeof value === 'function') {
      if (value.name !== name) {
        try {
          Object.defineProperty(value, 'name', { value: name, configurable: true });
        } catch (error) {}
      }
      Object.defineProperty(target, name, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      return;
    }
    Object.defineProperty(target, name, {
      value: value,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  }
  function accessor(
    target: object,
    name: string,
    read: (this: unknown, ...args: unknown[]) => unknown,
  ): void {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: namedFunction('get ' + name, 0, read) as unknown as () => unknown,
    });
  }
  function defineListMethods(prototype: object, kind: string): void {
    accessor(prototype, 'numberOfItems', function (this: unknown) {
      var state = listState(this);
      synchronize(state);
      return state.items.length;
    });
    accessor(prototype, 'length', function (this: unknown) {
      var state = listState(this);
      synchronize(state);
      return state.items.length;
    });
    define(prototype, 'clear', function (this: unknown) {
      publicClear(this);
    });
    define(prototype, 'initialize', function (this: unknown, value: unknown) {
      if (arguments.length < 1) throw new TypeError('initialize needs 1 argument.');
      return publicInitialize(this, value);
    });
    define(prototype, 'getItem', function (this: unknown, index: unknown) {
      if (arguments.length < 1) throw new TypeError('getItem needs 1 argument.');
      return publicGetItem(this, index);
    });
    define(prototype, 'insertItemBefore', function (this: unknown, value: unknown, index: unknown) {
      if (arguments.length < 2) throw new TypeError('insertItemBefore needs 2 arguments.');
      return publicInsertItemBefore(this, value, index);
    });
    define(prototype, 'replaceItem', function (this: unknown, value: unknown, index: unknown) {
      if (arguments.length < 2) throw new TypeError('replaceItem needs 2 arguments.');
      return publicReplaceItem(this, value, index);
    });
    define(prototype, 'removeItem', function (this: unknown, index: unknown) {
      if (arguments.length < 1) throw new TypeError('removeItem needs 1 argument.');
      return publicRemoveItem(this, index);
    });
    define(prototype, 'appendItem', function (this: unknown, value: unknown) {
      if (arguments.length < 1) throw new TypeError('appendItem needs 1 argument.');
      return publicAppendItem(this, value);
    });
    if (kind === 'transform') {
      define(prototype, 'consolidate', function (this: unknown) {
        return publicConsolidate(this);
      });
      define(prototype, 'createSVGTransformFromMatrix', function (this: unknown) {
        listState(this);
        var matrix = arguments.length > 0 ? arguments[0] : undefined;
        return globalThis.__zipSvgMakeTransform(matrix);
      });
    }
  }

  defineListMethods(globalThis.SVGLengthList.prototype, 'length');
  defineListMethods(globalThis.SVGNumberList.prototype, 'number');
  defineListMethods(globalThis.SVGPointList.prototype, 'point');
  defineListMethods(globalThis.SVGStringList.prototype, 'string');
  defineListMethods(globalThis.SVGTransformList.prototype, 'transform');

  // ----- Reflected list properties ---------------------------------------

  function cacheFor(object: unknown, key: string, make: () => unknown): unknown {
    var map = CACHE.get(object as object);
    if (map === undefined) {
      map = Object.create(null) as Record<string, unknown>;
      CACHE.set(object as object, map);
    }
    if (map[key] === undefined) map[key] = make();
    return map[key];
  }

  var ANIMATED_LIST_STATE = new WeakMap<object, { base: object; anim: object }>();
  function installAnimatedList(
    prototype: object,
    kind: string,
    listPrototype: object,
  ): (element: unknown, attr: unknown) => unknown {
    accessor(prototype, 'baseVal', function (this: unknown) {
      var state = ANIMATED_LIST_STATE.get(this as object)!;
      synchronize(LIST_STATE.get(state.base)!);
      return state.base;
    });
    accessor(prototype, 'animVal', function (this: unknown) {
      var state = ANIMATED_LIST_STATE.get(this as object)!;
      synchronize(LIST_STATE.get(state.anim)!);
      return state.anim;
    });
    return function (element: unknown, attr: unknown) {
      var map = CACHE.get(element as object);
      var key = 'animated:' + kind + ':' + attr;
      if (map !== undefined && map[key] !== undefined) return map[key];
      var wrapper = Object.create(prototype) as object;
      var base = makeList(kind, listPrototype, element, attr, false);
      var anim = makeList(kind, listPrototype, element, attr, true);
      ANIMATED_LIST_STATE.set(wrapper, { base: base, anim: anim });
      return cacheFor(element, key, function () {
        return wrapper;
      });
    };
  }

  globalThis.__zipSvgAnimatedLengthList = installAnimatedList(
    globalThis.SVGAnimatedLengthList.prototype,
    'length',
    globalThis.SVGLengthList.prototype,
  );
  globalThis.__zipSvgAnimatedNumberList = installAnimatedList(
    globalThis.SVGAnimatedNumberList.prototype,
    'number',
    globalThis.SVGNumberList.prototype,
  );
  globalThis.__zipSvgAnimatedTransformList = installAnimatedList(
    globalThis.SVGAnimatedTransformList.prototype,
    'transform',
    globalThis.SVGTransformList.prototype,
  );

  globalThis.__zipSvgPointList = function (element: unknown, attr: unknown) {
    return cacheFor(element, 'points:' + attr, function () {
      return makeList('point', globalThis.SVGPointList.prototype, element, attr, false);
    });
  };
  globalThis.__zipSvgAnimatedPointList = function (element: unknown, attr: unknown) {
    return cacheFor(element, 'animatedPoints:' + attr, function () {
      return makeList('point', globalThis.SVGPointList.prototype, element, attr, true);
    });
  };
  globalThis.__zipSvgStringList = function (element: unknown, attr: unknown) {
    return cacheFor(element, 'stringList:' + attr, function () {
      return makeList('string', globalThis.SVGStringList.prototype, element, attr, false);
    });
  };
  globalThis.__zipSvgSyncList = syncList;

  globalThis.__zipSvgAttributeChanged = function (element: unknown, name: unknown) {
    var map = REGISTRY.get(element as object);
    if (map === undefined) return;
    var lists = map[String(name).toLowerCase()];
    if (lists === undefined) return;
    var copy = lists.slice();
    for (var index = 0; index < copy.length; index++) {
      synchronize(LIST_STATE.get(copy[index] as unknown as object)!);
    }
  };
})();
