import type { AnimationInstance, BasicElement, EvalFrame, KeyframeRecord } from './types';
import { WA, attributeOrInline, dashedName } from './state';
import { parseEasing } from './timing';
import { evaluateFrames } from './values';

// ----- Web Animations ---------------------------------------------------

export function Animation(this: AnimationInstance) {
  this._records = [];
  this._time = 0;
  this._playState = 'idle';
  this._cancelled = false;
}

export function keyframesByProperty(keyframes: unknown): Record<string, KeyframeRecord[]> {
  var byProperty = Object.create(null) as Record<string, KeyframeRecord[]>;
  var list: unknown[] = Array.isArray(keyframes) ? (keyframes as unknown[]) : [];
  for (var index = 0; index < list.length; index++) {
    var frame = list[index];
    if (frame === null || typeof frame !== 'object') continue;
    var offset = (frame as unknown as { offset?: unknown }).offset;
    if (offset === undefined || offset === null) {
      offset = list.length === 1 ? 0 : index / (list.length - 1);
    }
    for (var key in frame as unknown as { [key: string]: unknown }) {
      if (key === 'offset' || key === 'composite' || key === 'easing') continue;
      var prop = key.indexOf('--') === 0 ? key : dashedName(key);
      if (byProperty[prop] === undefined) byProperty[prop] = [];
      byProperty[prop]!.push({
        offset: Number(offset),
        value: (frame as unknown as { [key: string]: unknown })[key],
        composite: (frame as unknown as { composite?: string }).composite || 'replace',
      });
    }
  }
  return byProperty;
}

export function defineAnimationAccessors() {
  var descriptors = {
    currentTime: {
      get: function (this: AnimationInstance): number {
        return this._time;
      },
      set: function (this: AnimationInstance, value: unknown) {
        this._time = Number(value) || 0;
      },
    },
    playState: {
      get: function (this: AnimationInstance): string {
        return this._playState || 'running';
      },
      set: function (this: AnimationInstance, value: string) {
        this._playState = value;
      },
    },
  };
  Object.defineProperty(Animation.prototype, 'currentTime', descriptors.currentTime);
  Object.defineProperty(Animation.prototype, 'playState', {
    get: function (this: AnimationInstance): string {
      return this._playState;
    },
    set: function (this: AnimationInstance, value: string) {
      this._playState = value;
    },
    configurable: true,
  });
  Animation.prototype.pause = function (this: AnimationInstance) {
    this._playState = 'paused';
  };
  Animation.prototype.play = function (this: AnimationInstance) {
    this._playState = 'running';
  };
  Animation.prototype.finish = function (this: AnimationInstance) {
    this._time = this._duration || 0;
    this._playState = 'finished';
  };
  Animation.prototype.cancel = function (this: AnimationInstance) {
    this._cancelled = true;
    this._playState = 'idle';
  };
  Animation.prototype.reverse = function (this: AnimationInstance) {
    this._playState = 'running';
  };
}

export function installAnimate() {
  if (Object.getOwnPropertyDescriptor(Element.prototype, 'animate')) return;
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: function (this: Element, keyframes: unknown, options: unknown) {
      var animation = new (Animation as unknown as new () => AnimationInstance)();
      var settings:
        | { duration?: unknown; delay?: unknown; easing?: unknown; fill?: unknown }
        | number =
        options === undefined || options === null
          ? {}
          : (options as
              | { duration?: unknown; delay?: unknown; easing?: unknown; fill?: unknown }
              | number);
      if (typeof settings === 'number') settings = { duration: settings };
      animation._time = 0;
      animation._duration = Number(settings.duration) || 0;
      animation._delay = Number(settings.delay) || 0;
      animation._easing = (settings.easing || 'linear') as string;
      animation._fill = (settings.fill || 'none') as string;
      animation._playState = 'running';
      animation._byProperty = keyframesByProperty(keyframes);
      var records = WA.get(this);
      if (records === undefined) {
        records = [];
        WA.set(this, records);
      }
      animation._target = this;
      records.push(animation);
      return animation;
    },
  });
  if (typeof globalThis.Animation !== 'function') {
    (globalThis as unknown as { Animation: unknown }).Animation = Animation;
  }
}

export function webAnimationValue(element: BasicElement, prop: string): string | null {
  var records = WA.get(element);
  if (records === undefined) return null;
  for (var index = records.length - 1; index >= 0; index--) {
    var animation = records[index]!;
    if (animation._cancelled === true) continue;
    if (!animation._byProperty || animation._byProperty[prop] === undefined) continue;
    var duration = animation._duration!;
    var fraction = duration > 0 ? (animation._time - (animation._delay as number)) / duration : 0;
    if (fraction < 0) fraction = 0;
    if (fraction > 1 && animation._fill !== 'forwards' && animation._fill !== 'both') {
      fraction = 1;
    }
    var progress = parseEasing(animation._easing)(fraction);
    var underlying = attributeOrInline(element, prop);
    return evaluateFrames(animation._byProperty[prop]!, progress, underlying, prop);
  }
  return null;
}
