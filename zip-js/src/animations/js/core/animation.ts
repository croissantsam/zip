// The Animation class, Element.animate and getAnimations.

import { host as zipHost } from 'zip:host';
import { WA, bumpAnimationVersion, rememberAnimatedProperties } from './state';
import { KeyframeEffect, computedTimingFor, type EffectInstance } from './effect';
import {
  timelineForDocument,
  installTimelines,
  installDocumentTimelineSurface,
  onAnimationFrame,
  syncFrameTime,
  type AnimationTimelineInstance,
} from './timeline';

export interface AnimationInternal {
  _effect: EffectInstance | null;
  _timeline: AnimationTimelineInstance | null;
  _startTime: number | null;
  _holdTime: number | null;
  _playbackRate: number;
  _state: string;
  _pending: boolean;
  _pendingKind: string | null;
  _pendingPlaybackRate: number | null;
  _finishTimer?: unknown;
  _finishNotifyToken?: unknown;
  _didSeek?: boolean;
  _listeners?: Record<string, Array<(event: unknown) => void>>;
  _readyResolve: (() => void) | null;
  _readyReject: ((error: unknown) => void) | null;
  _finishedResolve: ((value: unknown) => void) | null;
  _finishedReject: ((error: unknown) => void) | null;
  _finishedSettled: boolean;
  _readyPromise: Promise<unknown>;
  _finishedPromise: Promise<unknown>;
  _onTargetChange: (oldTarget: unknown, newTarget: unknown) => void;
  _id?: string;
  currentTime: number | null;
  startTime: number | null;
  playbackRate: number;
  pending: boolean;
  playState: string;
  ready: Promise<unknown>;
  finished: Promise<unknown>;
  id: string;
  play(): void;
  pause(): void;
  cancel(): void;
  finish(): void;
  reverse(): void;
  updatePlaybackRate(rate: unknown): void;
}

var ALL_ANIMATIONS: AnimationInternal[] = [];

export function allAnimations(): AnimationInternal[] {
  return ALL_ANIMATIONS;
}

function timelineNow(timeline: AnimationTimelineInstance | null): number | null {
  if (timeline === null || timeline === undefined) return null;
  var value = (timeline as unknown as { currentTime?: unknown }).currentTime;
  return typeof value === 'number' && isFinite(value) ? value : null;
}

function newReady(animation: AnimationInternal): void {
  animation._pending = true;
  animation._readyPromise = new Promise<unknown>(function (resolve, reject) {
    animation._readyResolve = function () {
      resolve(animation);
    };
    animation._readyReject = reject;
  });
}

function settleReady(animation: AnimationInternal): void {
  if (animation._pending) animation._pending = false;
  var resolve = animation._readyResolve;
  animation._readyResolve = null;
  animation._readyReject = null;
  if (resolve !== null) resolve();
}

function newFinished(animation: AnimationInternal): void {
  animation._finishedSettled = false;
  animation._finishedPromise = new Promise<unknown>(function (resolve, reject) {
    animation._finishedResolve = resolve;
    animation._finishedReject = reject;
  });
}

function settleFinished(animation: AnimationInternal, rejected: boolean): void {
  if (animation._finishedSettled) return;
  animation._finishedSettled = true;
  var resolve = animation._finishedResolve;
  var reject = animation._finishedReject;
  animation._finishedResolve = null;
  animation._finishedReject = null;
  if (rejected) {
    if (reject !== null) reject(new DOMException('The user aborted a request.', 'AbortError'));
  } else if (resolve !== null) resolve(animation);
}

function registerTarget(animation: AnimationInternal, target: unknown): void {
  bumpAnimationVersion();
  if (target === null || target === undefined || typeof target !== 'object') return;
  var records = WA.get(target as object);
  if (records === undefined) {
    records = [];
    WA.set(target as object, records);
  }
  var list = records as unknown as AnimationInternal[];
  if (list.indexOf(animation) === -1) list.push(animation);
}

function unregisterTarget(animation: AnimationInternal, target: unknown): void {
  bumpAnimationVersion();
  if (target === null || target === undefined || typeof target !== 'object') return;
  var records = WA.get(target as object);
  if (records === undefined) return;
  var list = records as unknown as AnimationInternal[];
  var index = list.indexOf(animation);
  if (index !== -1) list.splice(index, 1);
}

function attachEffect(animation: AnimationInternal, effect: EffectInstance | null): void {
  var old = animation._effect;
  if (old !== null) {
    unregisterTarget(animation, old._target);
    if (old._animation === animation) old._animation = null;
  }
  animation._effect = effect;
  if (
    effect !== null &&
    animation._pending &&
    animation._pendingKind === 'play' &&
    animation._state === 'finished'
  ) {
    animation._state = 'running';
  }
  if (
    old !== null &&
    effect === null &&
    !(animation._pending && animation._pendingKind === 'pause') &&
    (animation._startTime !== null ||
      animation._holdTime !== null ||
      animation._pending ||
      animation._state === 'running')
  ) {
    animation._state = 'finished';
  }
  if (effect !== null) {
    var previous = effect._animation as AnimationInternal | null;
    if (previous !== null && previous !== undefined && previous !== animation) {
      previous._effect = null;
      previous._holdTime = 0;
      previous._startTime = null;
      previous._state = 'finished';
      previous._pending = false;
      settleReady(previous);
      settleFinished(previous, false);
    }
    effect._animation = animation;
    rememberAnimatedProperties(effect._target, effect._byProperty);
    bumpAnimationVersion();
    registerTarget(animation, effect._target);
  }
}

function endTimeOf(animation: AnimationInternal): number {
  if (animation._effect === null) return 0;
  return computedTimingFor(animation._effect, 0).endTime;
}

export function Animation(this: AnimationInternal, effect?: unknown, timeline?: unknown) {
  if (!(this instanceof Animation)) {
    throw new TypeError("Failed to construct 'Animation': Please use the 'new' operator.");
  }
  this._effect = null;
  this._timeline = null;
  this._startTime = null;
  this._holdTime = null;
  this._playbackRate = 1;
  this._state = 'idle';
  this._pending = false;
  this._pendingKind = null;
  this._pendingPlaybackRate = null;
  this._finishTimer = null;
  this._finishNotifyToken = null;
  this._didSeek = false;
  this._readyResolve = null;
  this._readyReject = null;
  this._finishedResolve = null;
  this._finishedReject = null;
  this._finishedSettled = false;
  this._readyPromise = Promise.resolve();
  newFinished(this);
  this._onTargetChange = function (oldTarget: unknown, newTarget: unknown) {
    unregisterTarget(this, oldTarget);
    registerTarget(this, newTarget);
  };
  var chosen: AnimationTimelineInstance | null;
  if (timeline === undefined) {
    chosen = timelineForDocument((globalThis as unknown as { document?: Document }).document);
  } else if (timeline === null) {
    chosen = null;
  } else {
    chosen = timeline as AnimationTimelineInstance;
  }
  this._timeline = chosen;
  if (effect !== null && effect !== undefined) {
    if (typeof effect !== 'object') {
      throw new TypeError("Failed to construct 'Animation': effect is not an AnimationEffect.");
    }
    attachEffect(this, effect as EffectInstance);
  }
  ALL_ANIMATIONS.push(this);
}

Object.defineProperty(Animation.prototype, 'effect', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._effect;
  },
  set: function (this: AnimationInternal, value: unknown) {
    attachEffect(this, value === null || value === undefined ? null : (value as EffectInstance));
  },
});

Object.defineProperty(Animation.prototype, 'timeline', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._timeline;
  },
  set: function (this: AnimationInternal, value: unknown) {
    this._timeline =
      value === null || value === undefined ? null : (value as AnimationTimelineInstance);
    if (this._timeline !== null && this._pending) {
      var pendingAnimation = this;
      if (this._pendingKind === 'play') {
        Promise.resolve().then(function () {
          resolvePendingPlay(pendingAnimation);
        });
      } else if (this._pendingKind === 'pause') {
        Promise.resolve().then(function () {
          if (
            pendingAnimation._pending &&
            pendingAnimation._pendingKind === 'pause' &&
            pendingAnimation._timeline !== null
          ) {
            pendingAnimation._pending = false;
            pendingAnimation._pendingKind = null;
            if (pendingAnimation._pendingPlaybackRate !== null) {
              pendingAnimation._playbackRate = pendingAnimation._pendingPlaybackRate;
              pendingAnimation._pendingPlaybackRate = null;
            }
            if (pendingAnimation._holdTime !== null) pendingAnimation._startTime = null;
            settleReady(pendingAnimation);
            bumpAnimationVersion();
          }
        });
      }
    }
    bumpAnimationVersion();
  },
});

Object.defineProperty(Animation.prototype, 'currentTime', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal): number | null {
    if (this._holdTime !== null) return this._holdTime;
    if (this._startTime === null) return null;
    var now = timelineNow(this._timeline);
    if (now === null) return null;
    var computedTime = (now - this._startTime) * this._playbackRate;
    return computedTime === 0 ? 0 : computedTime;
  },
  set: function (this: AnimationInternal, value: unknown) {
    if (value === null || value === undefined) {
      if (this.currentTime === null) {
        this._holdTime = null;
        bumpAnimationVersion();
        return;
      }
      throw new TypeError('currentTime must be a finite number');
    }
    var number = timeValue(value);
    if (!isFinite(number)) {
      throw new TypeError('currentTime must be a finite number');
    }
    var wasFinishedCurrent = this.playState === 'finished';
    if (this._pendingPlaybackRate !== null) {
      this._playbackRate = this._pendingPlaybackRate;
      this._pendingPlaybackRate = null;
    }
    var wasPendingCurrent = this._pending;
    this._didSeek = true;
    if (this._startTime !== null && this._pendingKind !== 'pause' && this._playbackRate !== 0) {
      var now = timelineNow(this._timeline);
      if (now !== null) {
        this._startTime = now - number / this._playbackRate;
        this._holdTime = null;
        if (this._effect !== null) {
          this._state = stateForCurrent(this, number);
          if (this._state === 'finished') {
            this._holdTime = number;
            this._startTime = null;
            scheduleFinishNotification(this);
          } else {
            if (wasFinishedCurrent) newFinished(this);
            scheduleFinishTimer(this);
          }
        }
        bumpAnimationVersion();
        return;
      }
    }
    if (
      this._startTime !== null &&
      this._playbackRate === 0 &&
      !(this._pending && this._pendingKind === 'pause')
    ) {
      this._holdTime = number;
      if (this._state === 'finished') this._state = 'running';
      bumpAnimationVersion();
      return;
    }
    if (this._pendingKind === 'play' && this._pending) {
      this._holdTime = number;
      if (this._state === 'finished') this._state = 'running';
      bumpAnimationVersion();
      return;
    }
    if (this._state === 'idle' || this._state === 'finished') this._state = 'paused';
    this._startTime = null;
    this._holdTime = number;
    this._pending = false;
    this._pendingKind = null;
    if (
      this._state === 'finished' &&
      (this._effect === null || stateForCurrent(this, number) !== 'finished')
    ) {
      this._state = 'running';
    }
    if (wasPendingCurrent) settleReady(this);
    if (wasFinishedCurrent) newFinished(this);
    bumpAnimationVersion();
  },
});

Object.defineProperty(Animation.prototype, 'startTime', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._startTime;
  },
  set: function (this: AnimationInternal, value: unknown) {
    if (value === null || value === undefined) {
      var heldCurrent = this.currentTime;
      this._startTime = null;
      if (this._holdTime === null) this._holdTime = heldCurrent;
      if (this._pending) {
        this._pending = false;
        this._pendingKind = null;
        settleReady(this);
      }
      bumpAnimationVersion();
      return;
    }
    var number = timeValue(value);
    if (!isFinite(number)) throw new TypeError('startTime must be a finite number');
    if (this._pendingPlaybackRate !== null) {
      this._playbackRate = this._pendingPlaybackRate;
      this._pendingPlaybackRate = null;
    }
    var wasPendingStart = this._pending;
    this._didSeek = true;
    this._startTime = number;
    this._holdTime = null;
    this._pending = false;
    this._pendingKind = null;
    if (wasPendingStart) settleReady(this);
    if (this._effect !== null && this._timeline !== null) {
      var startCurrent = this.currentTime;
      if (startCurrent !== null && stateForCurrent(this, startCurrent) === 'finished') {
        this._holdTime = startCurrent;
      }
    }
    bumpAnimationVersion();
  },
});

Object.defineProperty(Animation.prototype, 'playbackRate', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._playbackRate;
  },
  set: function (this: AnimationInternal, value: unknown) {
    var number = Number(value);
    if (isNaN(number)) throw new TypeError('playbackRate must be a number');
    this._pendingPlaybackRate = null;
    if (this._state === 'finished') {
      var finishedCurrent = this.currentTime;
      if (finishedCurrent === null) finishedCurrent = this._holdTime;
      this._playbackRate = number;
      this._state = 'running';
      var finishedNow = timelineNow(this._timeline);
      if (finishedCurrent !== null && finishedNow !== null && number !== 0) {
        this._startTime = finishedNow - finishedCurrent / number;
        this._holdTime = null;
      }
      bumpAnimationVersion();
      return;
    }
    if (this._startTime !== null || (this._pending && this._pendingKind === 'play')) {
      var current = this.currentTime;
      if (current === null && this._pendingKind === 'play') current = this._holdTime;
      this._playbackRate = number;
      var now = timelineNow(this._timeline);
      if (current !== null && now !== null) {
        if (number === 0) {
          if (this._startTime === null) this._startTime = now;
          this._holdTime = current;
        } else {
          this._startTime = now - current / number;
          this._holdTime = null;
        }
      }
    } else {
      this._playbackRate = number;
    }
    bumpAnimationVersion();
  },
});

Object.defineProperty(Animation.prototype, 'pending', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._pending;
  },
});

Object.defineProperty(Animation.prototype, 'playState', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    if (this._state === 'finished') return 'finished';
    if (this._pending && this._pendingKind === 'pause') return 'paused';
    if (this._pending && this._pendingKind === 'play') {
      return stateForCurrent(this, this._holdTime !== null ? this._holdTime : 0);
    }
    if (this._startTime !== null && this._timeline === null) return 'running';
    if (this._startTime !== null) return stateForCurrent(this, this.currentTime);
    if (this._holdTime !== null) return 'paused';
    return 'idle';
  },
});

Object.defineProperty(Animation.prototype, 'ready', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._readyPromise;
  },
});

Object.defineProperty(Animation.prototype, 'finished', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal) {
    return this._finishedPromise;
  },
});

Object.defineProperty(Animation.prototype, 'id', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationInternal & { _id?: string }) {
    return this._id || '';
  },
  set: function (this: AnimationInternal & { _id?: string }, value: unknown) {
    if (!(this instanceof Animation)) {
      throw new TypeError('Illegal invocation');
    }
    this._id = String(value);
  },
});

Object.defineProperty(Animation.prototype, '_byProperty', {
  configurable: true,
  get: function (this: AnimationInternal) {
    return this._effect === null ? undefined : this._effect._byProperty;
  },
});

Object.defineProperty(Animation.prototype, '_cancelled', {
  configurable: true,
  get: function (this: AnimationInternal) {
    return this._state === 'idle';
  },
});

function timeValue(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value !== null && typeof value === 'object') {
    var numeric = value as { value?: unknown; unit?: unknown };
    if (numeric.value !== undefined && numeric.unit !== undefined) {
      var unit = String(numeric.unit);
      var amount = Number(numeric.value);
      if (unit === 'number' || unit === '') return amount;
      if (unit === 'ms') return amount;
      if (unit === 's') return amount * 1000;
      throw new TypeError('Unsupported unit for animation time: ' + unit);
    }
  }
  return Number(value);
}

function stateForCurrent(animation: AnimationInternal, current: number | null): string {
  if (animation._effect !== null && current !== null) {
    var rate =
      animation._pendingPlaybackRate !== null
        ? animation._pendingPlaybackRate
        : animation._playbackRate;
    if (rate !== 0) {
      var end = endTimeOf(animation);
      if (rate > 0 && current >= end) return 'finished';
      if (rate < 0 && current <= 0) return 'finished';
    }
  }
  return 'running';
}

function scheduleFinishNotification(animation: AnimationInternal): void {
  if (animation._finishNotifyToken !== null && animation._finishNotifyToken !== undefined) return;
  var token = {};
  animation._finishNotifyToken = token;
  setTimeout(function () {
    if (animation._finishNotifyToken !== token) return;
    animation._finishNotifyToken = null;
    settleFinished(animation, false);
    bumpAnimationVersion();
    setTimeout(function () {
      fireAnimationEvent(animation, 'finish');
    }, 0);
  }, 0);
}

function scheduleFinishTimer(animation: AnimationInternal): void {
  if (animation._finishTimer !== null && animation._finishTimer !== undefined) {
    clearTimeout(animation._finishTimer as never);
    animation._finishTimer = null;
  }
  if (animation._pending || animation._effect === null) return;
  var rate = animation._playbackRate;
  if (rate <= 0) return;
  var current = animation.currentTime;
  if (current === null) return;
  var end = endTimeOf(animation);
  if (!isFinite(end)) return;
  var remaining = Math.max(0, ((end - current) / rate) * 1) + 1;
  var token = {};
  animation._finishTimer = token;
  setTimeout(function () {
    if (animation._finishTimer !== token) return;
    animation._finishTimer = null;
    if (animation._finishedSettled || animation._pending) return;
    syncFrameTime();
    if (animation.playState === 'finished') {
      if (
        animation._holdTime === null &&
        animation._startTime !== null &&
        animation._effect !== null
      ) {
        var clampTarget = animation._playbackRate < 0 ? 0 : endTimeOf(animation);
        if (isFinite(clampTarget)) {
          animation._holdTime = clampTarget;
          animation._startTime = null;
          animation._state = 'finished';
        }
      }
      scheduleFinishNotification(animation);
      bumpAnimationVersion();
    }
  }, remaining);
}

function resolvePendingPlay(animation: AnimationInternal): void {
  if (!(animation._pending && animation._pendingKind === 'play')) return;
  var now = timelineNow(animation._timeline);
  if (animation._timeline !== null && now === null) return;
  animation._didSeek = false;
  if (animation._pendingPlaybackRate !== null) {
    animation._playbackRate = animation._pendingPlaybackRate;
    animation._pendingPlaybackRate = null;
  }
  if (animation._startTime === null) {
    var held = animation._holdTime !== null ? animation._holdTime : 0;
    if (animation._playbackRate === 0) {
      animation._startTime = now === null ? 0 : now;
    } else {
      animation._startTime = (now === null ? 0 : now) - held / animation._playbackRate;
    }
    animation._holdTime = null;
  }
  animation._pending = false;
  animation._pendingKind = null;
  if (animation._effect !== null) {
    animation._state = stateForCurrent(animation, animation.currentTime);
  }
  settleReady(animation);
  if (animation.playState === 'finished') settleFinished(animation, false);
  else scheduleFinishTimer(animation);
  bumpAnimationVersion();
}

Animation.prototype.play = function (this: AnimationInternal) {
  var shouldSchedulePending = false;
  var effectiveRate =
    this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
  if (this._state === 'finished' || this.playState === 'finished') {
    if (this._finishedSettled) newFinished(this);
    this._state = 'running';
    this._startTime = null;
    this._holdTime = effectiveRate > 0 ? 0 : endTimeOf(this);
    shouldSchedulePending = true;
  } else if (this._startTime === null && this._holdTime !== null && this._effect !== null) {
    var playEnd = endTimeOf(this);
    if (effectiveRate > 0 && this._holdTime >= playEnd) {
      this._state = 'running';
      this._holdTime = 0;
      shouldSchedulePending = true;
    } else if (effectiveRate < 0 && this._holdTime <= 0) {
      this._state = 'running';
      this._holdTime = playEnd;
      shouldSchedulePending = true;
    }
  }
  var autoCurrent = this.currentTime;
  if (autoCurrent !== null && this._effect !== null) {
    var autoEnd = endTimeOf(this);
    var needsRewind =
      autoCurrent < 0 ||
      (effectiveRate > 0 && autoCurrent >= autoEnd) ||
      (effectiveRate < 0 && autoCurrent <= 0);
    if (needsRewind && !shouldSchedulePending) {
      this._state = 'running';
      this._startTime = null;
      this._holdTime = effectiveRate > 0 ? 0 : autoEnd;
      shouldSchedulePending = true;
    }
  }
  if (this._pending && this._pendingKind === 'pause') {
    this._pendingKind = 'play';
    this._state = 'running';
    var self0 = this;
    Promise.resolve().then(function () {
      resolvePendingPlay(self0);
    });
    return;
  }
  if (this._startTime !== null && this._holdTime === null) {
    this._state = 'running';
    scheduleFinishTimer(this);
    return;
  }
  if (
    this._holdTime !== null &&
    this._startTime === null &&
    !this._pending &&
    !shouldSchedulePending
  ) {
    var now = timelineNow(this._timeline);
    if (now !== null && this._playbackRate !== 0) {
      this._startTime = now - this._holdTime / this._playbackRate;
      this._holdTime = null;
      this._state = stateForCurrent(this, this.currentTime);
      bumpAnimationVersion();
      return;
    }
  }
  if (this._holdTime === null && this._startTime === null) {
    if (effectiveRate < 0) {
      this._holdTime = endTimeOf(this);
    } else {
      this._holdTime = 0;
    }
  }
  if (this._timeline === null) {
    this._state = 'running';
    this._pending = true;
    this._pendingKind = 'play';
    newReady(this);
    return;
  }
  this._state = 'running';
  this._pending = true;
  this._pendingKind = 'play';
  newReady(this);
  var self = this;
  Promise.resolve().then(function () {
    resolvePendingPlay(self);
  });
};

Animation.prototype.pause = function (this: AnimationInternal) {
  if (this._pending && this._pendingKind === 'play') {
    this._holdTime = this._holdTime !== null ? this._holdTime : 0;
    this._startTime = null;
    this._pendingKind = 'pause';
    this._state = 'paused';
    var selfP = this;
    Promise.resolve().then(function () {
      if (selfP._pending && selfP._pendingKind === 'pause' && selfP._timeline !== null) {
        selfP._pending = false;
        selfP._pendingKind = null;
        if (selfP._pendingPlaybackRate !== null) {
          selfP._playbackRate = selfP._pendingPlaybackRate;
          selfP._pendingPlaybackRate = null;
        }
        settleReady(selfP);
        bumpAnimationVersion();
      }
    });
    return;
  }
  if (this._holdTime === null) {
    var current = this.currentTime;
    this._holdTime = current === null ? 0 : current;
  }
  this._pending = true;
  this._pendingKind = 'pause';
  this._state = 'paused';
  newReady(this);
  var self = this;
  Promise.resolve().then(function () {
    if (self._pending && self._pendingKind === 'pause' && self._timeline !== null) {
      self._pending = false;
      self._pendingKind = null;
      if (self._pendingPlaybackRate !== null) {
        self._playbackRate = self._pendingPlaybackRate;
        self._pendingPlaybackRate = null;
      }
      if (self._holdTime !== null) self._startTime = null;
      settleReady(self);
      bumpAnimationVersion();
    }
  });
};

Animation.prototype.cancel = function (this: AnimationInternal) {
  if (this.playState === 'idle') return;
  var reject = this._readyReject;
  this._state = 'idle';
  this._pending = false;
  this._pendingKind = null;
  this._startTime = null;
  this._holdTime = null;
  if (reject !== null) {
    this._readyResolve = null;
    this._readyReject = null;
    reject(new DOMException('The user aborted a request.', 'AbortError'));
  } else {
    settleReady(this);
  }
  this._readyPromise = Promise.resolve(this);
  settleFinished(this, true);
  newFinished(this);
  bumpAnimationVersion();
  var cancelled = this;
  Promise.resolve().then(function () {
    fireAnimationEvent(cancelled, 'cancel');
  });
};

Animation.prototype.finish = function (this: AnimationInternal) {
  var effectiveRate =
    this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
  if (effectiveRate === 0) {
    throw new DOMException(
      'Cannot finish an animation with a zero playback rate',
      'InvalidStateError',
    );
  }
  var end = endTimeOf(this);
  if (!isFinite(end) && effectiveRate > 0) {
    throw new DOMException(
      'Cannot finish an animation with an infinite effect end',
      'InvalidStateError',
    );
  }
  this._pending = false;
  this._pendingKind = null;
  this._state = 'finished';
  this._didSeek = false;
  this._playbackRate = effectiveRate;
  this._pendingPlaybackRate = null;
  var finishNow = timelineNow(this._timeline);
  var finishHold = effectiveRate < 0 ? 0 : end;
  if (finishNow !== null && effectiveRate !== 0) {
    this._startTime = finishNow - finishHold / effectiveRate;
    this._holdTime = null;
  } else {
    this._holdTime = finishHold;
    this._startTime = null;
  }
  if (this._finishTimer !== null && this._finishTimer !== undefined) {
    clearTimeout(this._finishTimer as never);
    this._finishTimer = null;
  }
  settleReady(this);
  settleFinished(this, false);
  bumpAnimationVersion();
  scheduleFinishNotification(this);
};

Animation.prototype.reverse = function (this: AnimationInternal) {
  if (this._timeline === null) {
    throw new DOMException('Cannot reverse an animation without a timeline', 'InvalidStateError');
  }
  var current = this.currentTime;
  var oldRate = this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
  if (oldRate === 0) return;
  if (current === null) {
    this._pendingPlaybackRate = -oldRate;
    this.play();
    return;
  }
  var end = endTimeOf(this);
  if (oldRate > 0 && current <= 0) {
    if (!isFinite(end)) {
      throw new DOMException(
        'Cannot reverse an animation with an infinite effect end',
        'InvalidStateError',
      );
    }
    current = end;
  } else if (oldRate > 0 && current >= end) current = end;
  else if (oldRate < 0 && (current <= 0 || current >= end)) current = 0;
  this._holdTime = current;
  this._startTime = null;
  this._pendingPlaybackRate = oldRate === 0 ? 0 : -oldRate;
  if (this._pending && this._pendingKind === 'play') {
    this._state = stateForCurrent(this, current);
    bumpAnimationVersion();
    return;
  }
  this._state = 'running';
  this._pending = true;
  this._pendingKind = 'play';
  newReady(this);
  var self = this;
  Promise.resolve().then(function () {
    resolvePendingPlay(self);
  });
};

Animation.prototype.updatePlaybackRate = function (this: AnimationInternal, rate: unknown) {
  var number = Number(rate);
  if (isNaN(number)) throw new TypeError('playbackRate must be a number');
  if (
    this.playState === 'idle' ||
    this.playState === 'finished' ||
    this.currentTime === null ||
    (this.playState === 'paused' && !this._pending)
  ) {
    var immediateCurrent = this.currentTime;
    this._playbackRate = number;
    this._pendingPlaybackRate = null;
    if (this._startTime !== null) {
      var immediateNow = timelineNow(this._timeline);
      if (immediateNow !== null && immediateCurrent !== null) {
        if (number === 0) {
          this._holdTime = immediateCurrent;
          this._startTime = immediateNow;
        } else {
          this._startTime = immediateNow - immediateCurrent / number;
        }
      }
    }
    bumpAnimationVersion();
    return;
  }
  this._pendingPlaybackRate = number;
  if (this._pending) {
    bumpAnimationVersion();
    return;
  }
  this._pending = true;
  this._pendingKind = 'play';
  var self = this;
  Promise.resolve().then(function () {
    if (!(self._pending && self._pendingKind === 'play')) return;
    if (self._pendingPlaybackRate !== null) {
      var current = self.currentTime;
      var now = timelineNow(self._timeline);
      var pendingRate = self._pendingPlaybackRate;
      self._pendingPlaybackRate = null;
      if (self._holdTime === null && self._startTime !== null && current !== null && now !== null) {
        self._playbackRate = pendingRate;
        if (pendingRate === 0) {
          self._holdTime = current;
        } else {
          self._startTime = now - current / pendingRate;
        }
      } else {
        self._playbackRate = pendingRate;
      }
    }
    self._pending = false;
    self._pendingKind = null;
    settleReady(self);
    bumpAnimationVersion();
  });
  bumpAnimationVersion();
};

function fireAnimationEvent(animation: AnimationInternal, type: string): void {
  var EventCtor = (globalThis as unknown as { Event?: new (type: string) => object }).Event;
  if (typeof EventCtor !== 'function') return;
  var event = new EventCtor(type);
  try {
    var timelineTime =
      animation._timeline !== null
        ? (animation._timeline as unknown as { currentTime?: unknown }).currentTime
        : null;
    Object.defineProperty(event, 'timelineTime', { value: timelineTime, configurable: true });
    Object.defineProperty(event, 'currentTime', {
      value: animation.currentTime,
      configurable: true,
    });
  } catch (error) {}
  try {
    (animation as unknown as { dispatchEvent: (value: unknown) => void }).dispatchEvent(event);
  } catch (error) {}
}

Animation.prototype.addEventListener = function (
  this: AnimationInternal,
  type: unknown,
  listener: unknown,
): void {
  if (typeof listener !== 'function' && (listener === null || typeof listener !== 'object')) return;
  if (this._listeners === undefined) this._listeners = Object.create(null);
  var listeners = this._listeners as Record<string, Array<(event: unknown) => void>>;
  var key = String(type);
  var list = listeners[key];
  if (list === undefined) {
    list = [];
    listeners[key] = list;
  }
  if (list.indexOf(listener as (event: unknown) => void) === -1)
    list.push(listener as (event: unknown) => void);
};

Animation.prototype.removeEventListener = function (
  this: AnimationInternal,
  type: unknown,
  listener: unknown,
): void {
  if (this._listeners === undefined) return;
  var listeners = this._listeners as Record<string, Array<(event: unknown) => void>>;
  var list = listeners[String(type)];
  if (list === undefined) return;
  var index = list.indexOf(listener as (event: unknown) => void);
  if (index !== -1) list.splice(index, 1);
};

Animation.prototype.dispatchEvent = function (
  this: AnimationInternal,
  event: { type?: unknown; target?: unknown; currentTarget?: unknown },
): boolean {
  var key = String(event && event.type !== undefined ? event.type : '');
  try {
    if (event.target === undefined || event.target === null)
      Object.defineProperty(event, 'target', { value: this, configurable: true });
    Object.defineProperty(event, 'currentTarget', { value: this, configurable: true });
  } catch (error) {}
  var handler = (this as unknown as Record<string, unknown>)['on' + key];
  if (typeof handler === 'function') {
    try {
      (handler as (this: unknown, event: unknown) => void).call(this, event);
    } catch (error) {}
  }
  if (this._listeners !== undefined) {
    var listeners = this._listeners;
    var list = listeners[key];
    if (list !== undefined) {
      var copy = list.slice();
      for (var i = 0; i < copy.length; i++) {
        try {
          var entry = copy[i] as unknown;
          if (typeof entry === 'function') (entry as (event: unknown) => void).call(this, event);
          else if (entry && typeof (entry as { handleEvent?: unknown }).handleEvent === 'function')
            (entry as { handleEvent: (event: unknown) => void }).handleEvent.call(entry, event);
        } catch (error) {}
      }
    }
  }
  return true;
};

Object.defineProperty(Animation.prototype, Symbol.toStringTag, {
  value: 'Animation',
  configurable: true,
});

function relevant(animation: AnimationInternal, document_: Document): boolean {
  var state = animation.playState;
  if (state === 'idle' || state === 'finished') return false;
  var effect = animation._effect;
  if (effect === null) return false;
  var target = effect._target as {
    isConnected?: boolean;
    ownerDocument?: Document;
    getRootNode?: () => unknown;
  } | null;
  if (target === null || target === undefined || target.isConnected !== true) return false;
  if (target.ownerDocument !== document_) return false;
  if (typeof target.getRootNode === 'function') return target.getRootNode() === document_;
  return true;
}

function tickAnimations(): void {
  for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
    var animation = ALL_ANIMATIONS[i]!;
    if (animation._finishedSettled) continue;
    if (animation._pending) continue;
    if (animation.playState !== 'finished') continue;
    if (
      animation._holdTime === null &&
      animation._startTime !== null &&
      animation._effect !== null
    ) {
      var clampTarget = animation._playbackRate < 0 ? 0 : endTimeOf(animation);
      if (isFinite(clampTarget)) {
        animation._holdTime = clampTarget;
        animation._startTime = null;
        animation._state = 'finished';
      }
    }
    scheduleFinishNotification(animation);
    bumpAnimationVersion();
  }
}

export function installAnimations(): void {
  installTimelines();
  onAnimationFrame(tickAnimations);
  var g = globalThis as unknown as {
    Animation?: unknown;
    KeyframeEffect?: unknown;
    Element?: { prototype?: Record<string, unknown> };
    Document?: { prototype?: Record<string, unknown> };
  } & Record<string, unknown>;
  if (typeof g['Animation'] !== 'function') g['Animation'] = Animation;
  if (typeof g['KeyframeEffect'] !== 'function') g['KeyframeEffect'] = KeyframeEffect;
  var ElementCtor = g['Element'];
  var DocumentCtor = g['Document'];

  if (
    ElementCtor &&
    ElementCtor.prototype &&
    typeof ElementCtor.prototype['animate'] !== 'function'
  ) {
    Object.defineProperty(ElementCtor.prototype, 'animate', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Element, keyframes: unknown, options: unknown) {
        var effect = new (KeyframeEffect as unknown as new (
          target: unknown,
          keyframes: unknown,
          options: unknown,
        ) => EffectInstance)(this, keyframes, options);
        var timeline = undefined as unknown;
        if (options !== null && typeof options === 'object') {
          timeline = (options as { timeline?: unknown }).timeline;
        }
        if (timeline === undefined) {
          timeline = timelineForDocument(
            (globalThis as unknown as { document?: Document }).document,
          );
        }
        var animation = new (Animation as unknown as new (
          effect: unknown,
          timeline: unknown,
        ) => AnimationInternal)(effect, timeline);
        animation.play();
        return animation;
      },
    });
  }

  function installDocumentSurface(prototype: object): void {
    installDocumentTimelineSurface(prototype);
    if (typeof (prototype as Record<string, unknown>)['getAnimations'] === 'function') return;
    Object.defineProperty(prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Document) {
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          if (relevant(ALL_ANIMATIONS[i]!, this)) out.push(ALL_ANIMATIONS[i]!);
        }
        return out;
      },
    });
  }
  (
    zipHost as unknown as { __zipInstallAnimationDocumentSurface?: unknown }
  ).__zipInstallAnimationDocumentSurface = installDocumentSurface;
  if (DocumentCtor && DocumentCtor.prototype) installDocumentSurface(DocumentCtor.prototype);

  var ShadowRootCtor = (
    globalThis as unknown as {
      ShadowRoot?: { prototype?: Record<string, unknown> };
    }
  ).ShadowRoot;
  if (
    ShadowRootCtor &&
    ShadowRootCtor.prototype &&
    typeof ShadowRootCtor.prototype['getAnimations'] !== 'function'
  ) {
    Object.defineProperty(ShadowRootCtor.prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: { getRootNode?: () => unknown }) {
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          var animation = ALL_ANIMATIONS[i]!;
          var state = animation.playState;
          if (state === 'idle' || state === 'finished') continue;
          var effect = animation._effect;
          if (effect === null) continue;
          var target = effect._target as {
            isConnected?: boolean;
            getRootNode?: () => unknown;
          } | null;
          if (target === null || target === undefined || target.isConnected !== true) continue;
          var root = typeof target.getRootNode === 'function' ? target.getRootNode() : null;
          if (root === this) out.push(animation);
        }
        return out;
      },
    });
  }

  if (
    ElementCtor &&
    ElementCtor.prototype &&
    typeof ElementCtor.prototype['getAnimations'] !== 'function'
  ) {
    Object.defineProperty(ElementCtor.prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Element, options?: unknown) {
        var subtree = false;
        if (options !== null && typeof options === 'object') {
          subtree = Boolean((options as { subtree?: unknown }).subtree);
        }
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          var animation = ALL_ANIMATIONS[i]!;
          if (animation.playState === 'idle' || animation.playState === 'finished') continue;
          var effect = animation._effect;
          if (effect === null) continue;
          var target = effect._target as {
            isConnected?: boolean;
            contains?: (node: unknown) => boolean;
          } | null;
          if (target === null || target === undefined) continue;
          var inside =
            target === this ||
            (subtree &&
              typeof (this as { contains?: (node: unknown) => boolean }).contains === 'function' &&
              (this as { contains: (node: unknown) => boolean }).contains(target));
          if (inside && target.isConnected === true) out.push(animation);
        }
        return out;
      },
    });
  }
}
