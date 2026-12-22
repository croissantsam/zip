import { viewportOf } from '../../../shared/viewport';
import type { ViewportRecord } from '../../../shared/viewport';

// `window.visualViewport`: the same object for the life of a window. Its size
// and scale read the viewport record of the window state, and `pageLeft` and
// `pageTop` read the scroll offset of the window.

type HandlerMap = Record<string, unknown>;
type TargetLike = {
  addEventListener?: (type: string, listener: (this: object, event: unknown) => void) => void;
};

var WINDOWS = new WeakMap<object, unknown>();
var HANDLERS = new WeakMap<object, HandlerMap>();

export function VisualViewport(this: unknown): void {
  throw new TypeError('Illegal constructor');
}

function targetPrototype(): object {
  var target = (globalThis as unknown as { EventTarget?: { prototype?: object } }).EventTarget;
  if (target === undefined || target === null || typeof target.prototype !== 'object') {
    throw new TypeError('EventTarget is not installed');
  }
  return target.prototype;
}

Object.setPrototypeOf(VisualViewport.prototype, targetPrototype());
Object.defineProperty(VisualViewport.prototype, 'constructor', {
  value: VisualViewport,
  writable: true,
  configurable: true,
});
Object.defineProperty(VisualViewport.prototype, Symbol.toStringTag, {
  value: 'VisualViewport',
  configurable: true,
});

function recordOf(instance: object): ViewportRecord {
  var windowObject = WINDOWS.get(instance);
  if (windowObject === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return viewportOf(windowObject);
}

function scrollOffset(windowObject: unknown, name: string): number {
  try {
    var value = (windowObject as Record<string, unknown>)[name];
    if (typeof value === 'number' && isFinite(value)) return value;
  } catch (error) {}
  return 0;
}

function accessor(name: string, read: (instance: object) => unknown): void {
  Object.defineProperty(VisualViewport.prototype, name, {
    get: function (this: object): unknown {
      return read(this);
    },
    enumerable: true,
    configurable: true,
  });
}

accessor('width', function (instance) {
  return recordOf(instance).width;
});
accessor('height', function (instance) {
  return recordOf(instance).height;
});
accessor('scale', function (instance) {
  return recordOf(instance).scale;
});
accessor('offsetLeft', function (instance) {
  return recordOf(instance).offsetLeft;
});
accessor('offsetTop', function (instance) {
  return recordOf(instance).offsetTop;
});
accessor('pageLeft', function (instance) {
  var windowObject = WINDOWS.get(instance);
  return windowObject === undefined ? 0 : scrollOffset(windowObject, 'scrollX');
});
accessor('pageTop', function (instance) {
  var windowObject = WINDOWS.get(instance);
  return windowObject === undefined ? 0 : scrollOffset(windowObject, 'scrollY');
});

function installHandlerAttribute(type: string): void {
  Object.defineProperty(VisualViewport.prototype, 'on' + type, {
    get: function (this: object): unknown {
      var map = HANDLERS.get(this);
      var value = map === undefined ? undefined : map[type];
      return typeof value === 'function' ? value : null;
    },
    set: function (this: object, value: unknown): void {
      var map = HANDLERS.get(this);
      if (map === undefined) {
        map = {};
        HANDLERS.set(this, map);
      }
      map[type] = typeof value === 'function' ? value : null;
      if (map[type] === null || map['listener:' + type] === true) return;
      var target = this as TargetLike;
      if (typeof target.addEventListener !== 'function') return;
      map['listener:' + type] = true;
      target.addEventListener(type, function (this: object, event: unknown): void {
        var current = HANDLERS.get(this);
        var handler = current === undefined ? undefined : current[type];
        if (typeof handler === 'function') {
          (handler as (this: object, event: unknown) => unknown).call(this, event);
        }
      });
    },
    enumerable: true,
    configurable: true,
  });
}

installHandlerAttribute('resize');
installHandlerAttribute('scroll');

export function createVisualViewport(windowObject: unknown): object {
  var instance = Object.create(VisualViewport.prototype) as object;
  WINDOWS.set(instance, windowObject);
  return instance;
}
