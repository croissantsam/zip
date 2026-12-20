  function Event(type, eventInitDict?: { bubbles?: unknown; cancelable?: unknown; composed?: unknown } | null) {
    if (!(this instanceof Event)) {
      throw new TypeError("Failed to construct 'Event': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('Event');
    var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
    var created = {
      type: String(type),
      bubbles: Boolean(init.bubbles),
      cancelable: Boolean(init.cancelable),
      composed: Boolean(init.composed),
      canceled: false,
      stop: false,
      stopImmediate: false,
      passive: false,
      dispatching: false,
      initialized: true,
      target: null,
      currentTarget: null,
      phase: 0,
      path: [],
      errors: 0,
      detail: null,
      timeStamp: Date.now()
    };
    states.set(this, created);
    Object.defineProperty(this, STATE, {
      value: created, writable: true, configurable: true
    });
    // `isTrusted` is [LegacyUnforgeable]: every event carries its own accessor,
    // and all of them read through the same function.
    Object.defineProperty(this, 'isTrusted', {
      get: isTrustedGetter, enumerable: true, configurable: false
    });
  }

  // An event the agent makes for a page is trusted; one a script constructs is
  // not. `zip-js` marks the first kind when it builds the event.
  function isTrustedGetter() {
    var state = states.get(this);
    return state !== undefined && state.trusted === true;
  }

  function getter(object, name, read) {
    // A WebIDL attribute is enumerable on its prototype.
    Object.defineProperty(object, name, { get: read, configurable: true, enumerable: true });
  }

  function setter(object, name, write) {
    Object.defineProperty(object, name, { set: write, configurable: true });
  }

  function constant(object, name, value) {
    Object.defineProperty(object, name, {
      value: value, writable: false, enumerable: true, configurable: false
    });
  }

  function field(name) {
    return function () { return stateOf(this)[name]; };
  }

  getter(Event.prototype, 'type', field('type'));
  function targetGetter() {
    var state = stateOf(this);
    var target = state.target;
    var current = state.currentTarget;
    if (current === null || current === undefined ||
        target === null || target === undefined) {
      return target;
    }
    return retarget(target, current);
  }
  getter(Event.prototype, 'target', targetGetter);
  getter(Event.prototype, 'srcElement', targetGetter);
  getter(Event.prototype, 'currentTarget', field('currentTarget'));
  getter(Event.prototype, 'eventPhase', field('phase'));
  getter(Event.prototype, 'bubbles', field('bubbles'));
  getter(Event.prototype, 'cancelable', field('cancelable'));
  getter(Event.prototype, 'composed', field('composed'));
  getter(Event.prototype, 'defaultPrevented', field('canceled'));
  getter(Event.prototype, 'timeStamp', field('timeStamp'));
  getter(Event.prototype, 'isTrusted', isTrustedGetter);
  getter(Event.prototype, 'returnValue', function () {
    return !stateOf(this).canceled;
  });
  getter(Event.prototype, 'cancelBubble', field('stop'));

  Event.prototype.preventDefault = function () {
    var state = stateOf(this);
    if (state.cancelable && !state.passive) state.canceled = true;
  };
  Event.prototype.stopPropagation = function () {
    stateOf(this).stop = true;
  };
  Event.prototype.stopImmediatePropagation = function () {
    var state = stateOf(this);
    state.stop = true;
    state.stopImmediate = true;
  };
  Event.prototype.composedPath = function () {
    return stateOf(this).path.slice();
  };
  Event.prototype.initEvent = function (type, bubbles, cancelable) {
    if (arguments.length < 1) throw noType('initEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    state.initialized = true;
    state.target = null;
    state.type = String(type);
    state.bubbles = Boolean(bubbles);
    state.cancelable = Boolean(cancelable);
    state.canceled = false;
    state.stop = false;
    state.stopImmediate = false;
  };

  setter(Event.prototype, 'returnValue', function (value) {
    var state = stateOf(this);
    if (value === false && state.cancelable && !state.passive) state.canceled = true;
  });
  setter(Event.prototype, 'cancelBubble', function (value) {
    if (value) stateOf(this).stop = true;
  });

  constant(Event, 'NONE', 0);
  constant(Event, 'CAPTURING_PHASE', 1);
  constant(Event, 'AT_TARGET', 2);
  constant(Event, 'BUBBLING_PHASE', 3);
  constant(Event.prototype, 'NONE', 0);
  constant(Event.prototype, 'CAPTURING_PHASE', 1);
  constant(Event.prototype, 'AT_TARGET', 2);
  constant(Event.prototype, 'BUBBLING_PHASE', 3);
  Object.defineProperty(Event.prototype, 'constructor', {
    value: Event, writable: true, configurable: true
  });

  function CustomEvent(type, eventInitDict) {
    if (arguments.length < 1) throw noType('CustomEvent');
    Event.call(this, type, eventInitDict);
    var detail = eventInitDict === undefined || eventInitDict === null
      ? undefined
      : eventInitDict.detail;
    states.get(this).detail = detail === undefined ? null : detail;
  }

  // The UI event interface family. Each constructor validates its dictionary
  // and copies the members into the state of the base event, so a dispatch and
  // every getter keep working the same way for a subclass.
  function dictionary(init) {
    return init === undefined || init === null ? {} : init;
  }

  function member(init, name, fallback) {
    var value = init[name];
    return value === undefined ? fallback : value;
  }

  function numberMember(init, name) {
    var value = init[name];
    return value === undefined ? 0 : Number(value);
  }

  function booleanMember(init, name) {
    return Boolean(init[name]);
  }

  // A UI event view is a Window, or null.
  function windowMember(init) {
    var view = init.view;
    if (view === undefined || view === null) return null;
    if (typeof view === 'object' && view.window === view) return view;
    throw new TypeError("Failed to construct: member view is not of type 'Window'.");
  }

  function modifiers(init, state) {
    state.ctrlKey = booleanMember(init, 'ctrlKey');
    state.shiftKey = booleanMember(init, 'shiftKey');
    state.altKey = booleanMember(init, 'altKey');
    state.metaKey = booleanMember(init, 'metaKey');
  }

  function UIEvent(type, eventInitDict) {
    if (!(this instanceof UIEvent)) {
      throw new TypeError("Failed to construct 'UIEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('UIEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this);
    state.view = windowMember(init);
    state.detail = numberMember(init, 'detail');
  }

  UIEvent.prototype = Object.create(Event.prototype);
  getter(UIEvent.prototype, 'view', field('view'));
  getter(UIEvent.prototype, 'detail', field('detail'));
  UIEvent.prototype.getModifierState = function (key) {
    var state = stateOf(this);
    var name = String(key) + 'Key';
    return state[name] === true;
  };

  function FocusEvent(type, eventInitDict) {
    if (!(this instanceof FocusEvent)) {
      throw new TypeError("Failed to construct 'FocusEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('FocusEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    states.get(this).relatedTarget = member(init, 'relatedTarget', null);
  }

  FocusEvent.prototype = Object.create(UIEvent.prototype);
  getter(FocusEvent.prototype, 'relatedTarget', field('relatedTarget'));

  function MouseEvent(type, eventInitDict) {
    if (!(this instanceof MouseEvent)) {
      throw new TypeError("Failed to construct 'MouseEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('MouseEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this);
    modifiers(init, state);
    state.screenX = numberMember(init, 'screenX');
    state.screenY = numberMember(init, 'screenY');
    state.clientX = numberMember(init, 'clientX');
    state.clientY = numberMember(init, 'clientY');
    state.offsetX = 0;
    state.offsetY = 0;
    state.button = numberMember(init, 'button');
    state.buttons = numberMember(init, 'buttons');
    state.relatedTarget = member(init, 'relatedTarget', null);
  }

  MouseEvent.prototype = Object.create(UIEvent.prototype);
  ['ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'screenX', 'screenY',
   'clientX', 'clientY', 'button', 'buttons', 'relatedTarget',
   'offsetX', 'offsetY'
  ].forEach(function (name) {
    getter(MouseEvent.prototype, name, field(name));
  });
  MouseEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

  function WheelEvent(type, eventInitDict) {
    if (!(this instanceof WheelEvent)) {
      throw new TypeError("Failed to construct 'WheelEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('WheelEvent');
    var init = dictionary(eventInitDict);
    MouseEvent.call(this, type, init);
    var state = states.get(this);
    state.deltaX = numberMember(init, 'deltaX');
    state.deltaY = numberMember(init, 'deltaY');
    state.deltaZ = numberMember(init, 'deltaZ');
    state.deltaMode = numberMember(init, 'deltaMode');
  }

  WheelEvent.prototype = Object.create(MouseEvent.prototype);
  ['deltaX', 'deltaY', 'deltaZ', 'deltaMode'].forEach(function (name) {
    getter(WheelEvent.prototype, name, field(name));
  });

  function KeyboardEvent(type, eventInitDict) {
    if (!(this instanceof KeyboardEvent)) {
      throw new TypeError("Failed to construct 'KeyboardEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('KeyboardEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this);
    modifiers(init, state);
    state.key = String(member(init, 'key', ''));
    state.code = String(member(init, 'code', ''));
    state.location = numberMember(init, 'location');
    state.repeat = booleanMember(init, 'repeat');
    state.isComposing = booleanMember(init, 'isComposing');
    state.charCode = numberMember(init, 'charCode');
    state.keyCode = numberMember(init, 'keyCode');
    state.which = numberMember(init, 'which');
  }

  KeyboardEvent.prototype = Object.create(UIEvent.prototype);
  ['ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'key', 'code', 'location',
   'repeat', 'isComposing', 'charCode', 'keyCode', 'which'
  ].forEach(function (name) {
    getter(KeyboardEvent.prototype, name, field(name));
  });
  KeyboardEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

  function CompositionEvent(type, eventInitDict) {
    if (!(this instanceof CompositionEvent)) {
      throw new TypeError("Failed to construct 'CompositionEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('CompositionEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    states.get(this).data = String(member(init, 'data', ''));
  }

  CompositionEvent.prototype = Object.create(UIEvent.prototype);
  getter(CompositionEvent.prototype, 'data', field('data'));

  // `Touch` and `TouchList`: one touch point, and the list a touch event
  // carries. The engine receives no touch input, so a list comes from the init
  // dictionary alone.
