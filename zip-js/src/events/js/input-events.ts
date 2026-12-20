  function TouchList(items) {
    for (var index = 0; index < items.length; index += 1) this[index] = items[index];
    this.length = items.length;
  }

  TouchList.prototype.item = function (index) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'item' on 'TouchList': 1 argument required, but only 0 present.");
    }
    var item = this[Number(index)];
    return item === undefined ? null : item;
  };

  function Touch(init) {
    if (!(this instanceof Touch)) {
      throw new TypeError("Failed to construct 'Touch': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('Touch');
    var dict = dictionary(init);
    // `identifier` is a required member, so a missing one is a TypeError.
    if (dict.identifier === undefined || dict.identifier === null) {
      throw new TypeError("Failed to construct 'Touch': required member identifier is undefined.");
    }
    var touch = {
      identifier: Number(dict.identifier),
      target: member(dict, 'target', null),
      clientX: numberMember(dict, 'clientX'),
      clientY: numberMember(dict, 'clientY'),
      pageX: numberMember(dict, 'pageX'),
      pageY: numberMember(dict, 'pageY'),
      screenX: numberMember(dict, 'screenX'),
      screenY: numberMember(dict, 'screenY'),
      radiusX: numberMember(dict, 'radiusX'),
      radiusY: numberMember(dict, 'radiusY'),
      rotationAngle: numberMember(dict, 'rotationAngle'),
      force: numberMember(dict, 'force'),
      altitudeAngle: numberMember(dict, 'altitudeAngle'),
      azimuthAngle: numberMember(dict, 'azimuthAngle'),
      touchType: String(member(dict, 'touchType', 'direct'))
    };
    states.set(this, touch);
  }

  ['identifier', 'target', 'clientX', 'clientY', 'pageX', 'pageY', 'screenX',
   'screenY', 'radiusX', 'radiusY', 'rotationAngle', 'force', 'altitudeAngle',
   'azimuthAngle', 'touchType'
  ].forEach(function (name) {
    getter(Touch.prototype, name, field(name));
  });

  function touchListOf(init, name) {
    var value = init[name];
    if (value === undefined || value === null) return new TouchList([]);
    return new TouchList(Array.prototype.slice.call(value));
  }

  function TouchEvent(type, eventInitDict) {
    if (!(this instanceof TouchEvent)) {
      throw new TypeError("Failed to construct 'TouchEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('TouchEvent');
    var init = dictionary(eventInitDict);
    UIEvent.call(this, type, init);
    var state = states.get(this);
    modifiers(init, state);
    state.touches = touchListOf(init, 'touches');
    state.targetTouches = touchListOf(init, 'targetTouches');
    state.changedTouches = touchListOf(init, 'changedTouches');
  }

  TouchEvent.prototype = Object.create(UIEvent.prototype);
  ['touches', 'targetTouches', 'changedTouches', 'ctrlKey', 'shiftKey', 'altKey',
   'metaKey'
  ].forEach(function (name) {
    getter(TouchEvent.prototype, name, field(name));
  });

  [['UIEvent', UIEvent], ['FocusEvent', FocusEvent], ['MouseEvent', MouseEvent],
   ['WheelEvent', WheelEvent], ['KeyboardEvent', KeyboardEvent],
   ['CompositionEvent', CompositionEvent], ['Touch', Touch],
   ['TouchList', TouchList], ['TouchEvent', TouchEvent]
  ].forEach(function (pair: Array<string | {prototype: object}>) {
    Object.defineProperty((pair[1] as {prototype: object}).prototype, 'constructor', {
      value: pair[1], writable: true, configurable: true
    });
    globalThis[pair[0] as string] = pair[1];
  });

  // The legacy init methods of the same interfaces. A call during a dispatch
  // changes nothing, as the DOM standard says of `initEvent`.
  function editableState(event, name) {
    if (arguments.length < 1) throw noType(name);
    var state = stateOf(event);
    return state.dispatching ? null : state;
  }

  UIEvent.prototype.initUIEvent = function (type, bubbles, cancelable, view, detail) {
    var state = editableState(this, 'initUIEvent');
    if (state === null) return;
    this.initEvent(type, bubbles, cancelable);
    state.view = view === undefined || view === null ? null : view;
    state.detail = detail === undefined ? 0 : Number(detail);
  };

  MouseEvent.prototype.initMouseEvent = function (type, bubbles, cancelable, view,
      detail, screenX, screenY, clientX, clientY, ctrlKey, altKey, shiftKey,
      metaKey, button, relatedTarget) {
    var state = editableState(this, 'initMouseEvent');
    if (state === null) return;
    this.initUIEvent(type, bubbles, cancelable, view, detail);
    state.screenX = Number(screenX) || 0;
    state.screenY = Number(screenY) || 0;
    state.clientX = Number(clientX) || 0;
    state.clientY = Number(clientY) || 0;
    state.ctrlKey = Boolean(ctrlKey);
    state.altKey = Boolean(altKey);
    state.shiftKey = Boolean(shiftKey);
    state.metaKey = Boolean(metaKey);
    state.button = Number(button) || 0;
    state.relatedTarget = relatedTarget === undefined ? null : relatedTarget;
  };

  KeyboardEvent.prototype.initKeyboardEvent = function (type, bubbles, cancelable,
      view, key, location, modifiers, repeat) {
    var state = editableState(this, 'initKeyboardEvent');
    if (state === null) return;
    this.initUIEvent(type, bubbles, cancelable, view, location);
    state.key = key === undefined ? '' : String(key);
    state.location = Number(location) || 0;
    state.repeat = Boolean(repeat);
    // The modifiers are a list of names, such as "Control Shift".
    var names = modifiers === undefined || modifiers === null ? '' : String(modifiers);
    state.ctrlKey = names.indexOf('Control') !== -1;
    state.shiftKey = names.indexOf('Shift') !== -1;
    state.altKey = names.indexOf('Alt') !== -1;
    state.metaKey = names.indexOf('Meta') !== -1;
  };

  // `ErrorEvent` carries the message and the thrown value of a reported
  // exception, and never bubbles.
  function ErrorEvent(type, eventInitDict) {
    if (!(this instanceof ErrorEvent)) {
      throw new TypeError("Failed to construct 'ErrorEvent': constructor requires 'new'.");
    }
    if (arguments.length < 1) throw noType('ErrorEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this);
    state.message = String(member(init, 'message', ''));
    state.filename = String(member(init, 'filename', ''));
    state.lineno = numberMember(init, 'lineno');
    state.colno = numberMember(init, 'colno');
    var error = init.error;
    state.error = error === undefined ? null : error;
  }

  ErrorEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(ErrorEvent.prototype, 'constructor', {
    value: ErrorEvent, writable: true, configurable: true
  });
  ['message', 'filename', 'lineno', 'colno', 'error'].forEach(function (name) {
    getter(ErrorEvent.prototype, name, field(name));
  });

  function ClipboardEvent(type, eventInitDict) {
    if (!(this instanceof ClipboardEvent)) {
      throw new TypeError("Failed to construct 'ClipboardEvent': Please use the 'new' operator.");
    }
    if (arguments.length < 1) throw noType('ClipboardEvent');
    var init = dictionary(eventInitDict);
    Event.call(this, type, init);
    var state = states.get(this);
    state.clipboardData = member(init, 'clipboardData', null);
  }

  ClipboardEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(ClipboardEvent.prototype, 'constructor', {
    value: ClipboardEvent, writable: true, configurable: true
  });
  Object.defineProperty(ClipboardEvent.prototype, Symbol.toStringTag, {
    value: 'ClipboardEvent', configurable: true
  });
  getter(ClipboardEvent.prototype, 'clipboardData', function () {
    return stateOf(this).clipboardData;
  });
  (globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent = ClipboardEvent;

  CustomEvent.prototype = Object.create(Event.prototype);
  Object.defineProperty(CustomEvent.prototype, 'constructor', {
    value: CustomEvent, writable: true, configurable: true
  });
  getter(CustomEvent.prototype, 'detail', function () {
    return stateOf(this).detail;
  });
  CustomEvent.prototype.initCustomEvent = function (type, bubbles, cancelable, detail) {
    if (arguments.length < 1) throw noType('initCustomEvent');
    var state = stateOf(this);
    if (state.dispatching) return;
    this.initEvent(type, bubbles, cancelable);
    state.detail = detail === undefined ? null : detail;
  };

