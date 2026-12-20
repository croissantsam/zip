  // ----- SVG animation methods -------------------------------------------

  function requireAnimation(element) {
    if (!isElement(element) || !isAnimationElement(element)) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  function beginElementAt(animation, offset) {
    requireAnimation(animation);
    var root = svgRootFor(animation);
    if (root === null) return;
    var runtime = runtimeOf(animation);
    var restart = (animation.getAttribute('restart') || 'always').toLowerCase();
    var time = currentTime(root) + (Number(offset) || 0);
    if (restart === 'never') {
      var existing = intervalAt(animation, root, currentTime(root), 0, false);
      if (existing !== null && time >= existing.start) return;
    }
    if (restart === 'whennotactive') {
      var current = intervalAt(animation, root, currentTime(root), 0, false);
      if (current !== null && current.start <= currentTime(root) &&
          currentTime(root) < current.end) return;
    }
    runtime.begins.push(time);
    bumpTimeline();
    scheduleTicker();
  }

  function endElementAt(animation, offset) {
    requireAnimation(animation);
    var root = svgRootFor(animation);
    if (root === null) return;
    var time = currentTime(root) + (Number(offset) || 0);
    var info = intervalAt(animation, root, currentTime(root), 0, false);
    if (info === null || currentTime(root) < info.start || currentTime(root) >= info.end) {
      return;
    }
    runtimeOf(animation).ends.push(time);
    bumpTimeline();
    scheduleTicker();
  }

  function installMethods() {
    var proto = Element.prototype as unknown as Record<string, unknown>;
    Object.defineProperty(proto, 'pauseAnimations', {
      configurable: true, writable: true,
      value: function () {
        if (!isElement(this) || this.localName !== 'svg') return;
        var state = stateOf(this);
        if (!state.paused) {
          state.time = currentTime(this);
          state.paused = true;
        }
      }
    });
    Object.defineProperty(proto, 'unpauseAnimations', {
      configurable: true, writable: true,
      value: function () {
        if (!isElement(this) || this.localName !== 'svg') return;
        var state = stateOf(this);
        if (state.paused) {
          state.paused = false;
          state.baseTime = state.time;
          state.baseReal = now();
          state.lastCheck = state.time;
          scheduleTicker();
        }
      }
    });
    Object.defineProperty(proto, 'animationsPaused', {
      configurable: true, writable: true,
      value: function () {
        if (!isElement(this) || this.localName !== 'svg') return false;
        return stateOf(this).paused;
      }
    });
    Object.defineProperty(proto, 'getCurrentTime', {
      configurable: true, writable: true,
      value: function () {
        if (!isElement(this) || this.localName !== 'svg') return 0;
        return currentTime(this);
      }
    });
    Object.defineProperty(proto, 'setCurrentTime', {
      configurable: true, writable: true,
      value: function (seconds) {
        if (!isElement(this) || this.localName !== 'svg') return;
        var state = stateOf(this);
        var oldTime = currentTime(this);
        var target = Number(seconds);
        if (!isFinite(target)) target = 0;
        state.time = target;
        if (!state.paused) {
          state.baseTime = target;
          state.baseReal = now();
        }
        seekEvents(this, oldTime, target);
        state.lastCheck = target;
      }
    });
    var animationNames = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
    function onAnimation(name, value) {
      Object.defineProperty(proto, name, {
        configurable: true, writable: true,
        value: function () {
          if (!isElement(this) || animationNames.indexOf(this.localName) === -1) return;
          return value.apply(this, arguments);
        }
      });
    }
    onAnimation('beginElement', function () { beginElementAt(this, 0); });
    onAnimation('beginElementAt', function (offset) { beginElementAt(this, offset); });
    onAnimation('endElement', function () { endElementAt(this, 0); });
    onAnimation('endElementAt', function (offset) { endElementAt(this, offset); });
    onAnimation('getStartTime', function () {
      var root = svgRootFor(this);
      if (root === null) throw new DOMException('No current interval', 'InvalidStateError');
      var time = currentTime(root);
      var info = intervalAt(this, root, time, 0, true);
      if (info === null || !isFinite(info.start)) {
        throw new DOMException('No current interval', 'InvalidStateError');
      }
      if (isFinite(info.end) && time >= info.end) {
        var starts = beginTimes(this, root, time, 0);
        var nextStart = Infinity;
        for (var si = 0; si < starts.length; si++) {
          if (starts[si] > time && starts[si] < nextStart) nextStart = starts[si];
        }
        if (!isFinite(nextStart)) {
          throw new DOMException('No current interval', 'InvalidStateError');
        }
        return nextStart;
      }
      return info.start;
    });
    onAnimation('getSimpleDuration', function () {
      var dur = parseDuration(this);
      if (!isFinite(dur)) {
        throw new DOMException('No simple duration', 'NotSupportedError');
      }
      return Math.fround(dur);
    });
    Object.defineProperty(proto, 'targetElement', {
      configurable: true, enumerable: true,
      get: function () {
        if (!isAnimationElement(this)) return null;
        return targetOf(this);
      }
    });
    onAnimation('getTargetElement', function () { return targetOf(this); });
    (globalThis as unknown as { __zipSmilMethods: Record<string, unknown> }).__zipSmilMethods = {
      pauseAnimations: proto.pauseAnimations,
      unpauseAnimations: proto.unpauseAnimations,
      animationsPaused: proto.animationsPaused,
      getCurrentTime: proto.getCurrentTime,
      setCurrentTime: proto.setCurrentTime,
      beginElement: proto.beginElement,
      beginElementAt: proto.beginElementAt,
      endElement: proto.endElement,
      endElementAt: proto.endElementAt,
      getStartTime: proto.getStartTime,
      getSimpleDuration: proto.getSimpleDuration
    };
    globalThis.__zipSmilTargetOf = targetOf;
  }

  // Listen for SMIL event listeners so a running timeline only ticks when
  // something waits for an event.
  type MarkedFunction = Function & {
    __zipSmilListener?: boolean;
    __zipSmilEventHook?: boolean;
    __zipSmilHook?: boolean;
  };
  function trackListeners() {
    if (typeof EventTarget !== 'function') return;
    var prototypes = [EventTarget.prototype];
    if (typeof Node === 'function' &&
        Object.prototype.hasOwnProperty.call(Node.prototype, 'addEventListener')) {
      prototypes.push(Node.prototype);
    }
    for (var p = 0; p < prototypes.length; p++) {
      var prototype = prototypes[p];
      var original: MarkedFunction = prototype.addEventListener;
      if (typeof original !== 'function' || original.__zipSmilListener === true) continue;
      var wrapped: MarkedFunction = (function (base) {
        return function (type) {
          if (type === 'beginEvent' || type === 'repeatEvent' || type === 'endEvent') {
            if (this && WATCHED && !WATCHED.has(stateKey(this))) {
              WATCHED.add(stateKey(this));
              scheduleTicker();
            }
          }
          return base.apply(this, arguments);
        };
      })(original);
      wrapped.__zipSmilListener = true;
      (prototype as unknown as { addEventListener: unknown }).addEventListener = wrapped;
      var originalDispatch: MarkedFunction = prototype.dispatchEvent;
      if (typeof originalDispatch === 'function' && originalDispatch.__zipSmilEventHook !== true) {
        var wrappedDispatch: MarkedFunction = (function (baseDispatch) {
          return function (event) {
            var type = event && event.type !== undefined ? String(event.type) : '';
            if (type !== '') {
              try { recordEventTime(this, type); } catch (error) {}
            }
            return baseDispatch.apply(this, arguments);
          };
        })(originalDispatch);
        wrappedDispatch.__zipSmilEventHook = true;
        (prototype as unknown as { dispatchEvent: unknown }).dispatchEvent = wrappedDispatch;
      }
    }
  }

  function installAttributeHook() {
    var original: MarkedFunction = globalThis.__zipAttributeSet;
    if (typeof original !== 'function' || original.__zipSmilHook === true) return;
    var wrapped: MarkedFunction = function (element, name, value) {
      var result = original.apply(this, arguments);
      if (isElement(element)) {
        if (isAnimationElement(element) || element.localName === 'svg') {
          bumpTimeline();
          var root = svgRootFor(element);
          if (root !== null) {
            var state = ROOT_STATE.get(stateKey(root));
            if (state !== undefined && state.paused) {
              state.paused = state.paused;
            }
            scheduleTicker();
          }
        }
      }
      return result;
    };
    wrapped.__zipSmilHook = true;
    (globalThis as unknown as { __zipAttributeSet: unknown }).__zipAttributeSet = wrapped;
  }

  globalThis.__zipSvgAnimatedValue = function (element, name) {
    var value = null;
    try {
      value = smilValue(element, name);
    } catch (error) {
      value = null;
    }
    if (value !== null && value !== undefined) return value;
    return PREVIOUS.apply(this, arguments);
  };

  globalThis.__zipSvgInterpolatePathData = interpolatePathData;
  globalThis.__zipSmilTrackListeners = trackListeners;
  globalThis.__zipSmilScheduleTicker = scheduleTicker;
  globalThis.__zipSmilScheduleFor = function (target) {
    if (isAnimationElement(target)) scheduleTicker();
  };
  globalThis.__zipSmilCacheKey = function (element) {
    var root = svgRootFor(element);
    if (root === null) return '';
    var animations = allAnimations(root);
    if (animations.length === 0) return '';
    return 'smil:' + String(currentTime(root));
  };

  installMethods();
  trackListeners();
  installAttributeHook();
})();
