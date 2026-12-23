// The Generic Sensor base interfaces (`Sensor`, `SensorErrorEvent`) and the
// `ProximitySensor` interface of the Proximity Sensor API.
//
// The engine has no proximity sensor, no permission prompt and no virtual
// sensor source: `new ProximitySensor()` builds a valid object, the reading
// attributes stay null, `activated` and `hasReading` stay false, and `start()`
// and `stop()` change nothing and fire no event. All three interfaces are
// `[SecureContext]`, so they are absent outside a secure context. The rest of
// the API is a recorded gap in `docs/conformance/gaps.md`.
(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['isSecureContext'] !== true) {
    return;
  }
  if (globalRecord['ProximitySensor'] !== undefined) {
    return;
  }

  interface ConstructorObject {
    prototype: object;
  }

  var eventTarget = (globalThis as unknown as { EventTarget?: ConstructorObject }).EventTarget;
  var eventCtor = (globalThis as unknown as { Event?: ConstructorObject }).Event;

  function label(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  function lockInterface(ctor: object, proto: object, name: string, parent: object | null): void {
    if (parent !== null) {
      Object.setPrototypeOf(ctor, parent);
    }
    Object.defineProperty(ctor, 'prototype', {
      value: proto,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.defineProperty(proto, 'constructor', {
      value: ctor,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(proto, Symbol.toStringTag, {
      value: name,
      configurable: true,
    });
  }

  type Handler = ((event: unknown) => void) | null;

  function defineHandlerAccessor(
    proto: object,
    attribute: string,
    require: (self: unknown) => void,
  ): void {
    var getter = function (this: unknown): unknown {
      require(this);
      var table = handlers.get(this as object);
      if (table === undefined) return null;
      var value = table[attribute];
      return value === undefined ? null : value;
    };
    label(getter, 'get ' + attribute, 0);
    var setter = function (this: unknown, value: unknown): void {
      require(this);
      var self = this as object;
      var table = handlers.get(self);
      if (table === undefined) {
        table = {};
        handlers.set(self, table);
      }
      table[attribute] = typeof value === 'function' ? (value as Handler) : null;
    };
    label(setter, 'set ' + attribute, 1);
    Object.defineProperty(proto, attribute, {
      get: getter,
      set: setter,
      enumerable: true,
      configurable: true,
    });
  }

  var handlers = new WeakMap<object, Record<string, Handler>>();
  var readings = new WeakMap<object, { activated: boolean; hasReading: boolean }>();

  // ---- Sensor -----------------------------------------------------------

  function Sensor(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  var sensorProto =
    eventTarget !== undefined && eventTarget !== null
      ? (Object.create(eventTarget.prototype) as object)
      : {};
  lockInterface(Sensor, sensorProto, 'Sensor', eventTarget === undefined ? null : eventTarget);

  function requireSensor(self: unknown): void {
    if (!(self instanceof Sensor)) {
      throw new TypeError('Illegal invocation');
    }
  }

  var sensorState = function (self: unknown): { activated: boolean; hasReading: boolean } {
    requireSensor(self);
    var state = readings.get(self as object);
    if (state === undefined) {
      state = { activated: false, hasReading: false };
      readings.set(self as object, state);
    }
    return state;
  };

  function sensorBool(attribute: string): (this: unknown) => boolean {
    var getter = function (this: unknown): boolean {
      var state = sensorState(this);
      return attribute === 'activated' ? state.activated : state.hasReading;
    };
    label(getter, 'get ' + attribute, 0);
    return getter;
  }
  Object.defineProperty(sensorProto, 'activated', {
    get: sensorBool('activated'),
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(sensorProto, 'hasReading', {
    get: sensorBool('hasReading'),
    enumerable: true,
    configurable: true,
  });

  var getTimestamp = function (this: unknown): null {
    sensorState(this);
    return null;
  };
  label(getTimestamp, 'get timestamp', 0);
  Object.defineProperty(sensorProto, 'timestamp', {
    get: getTimestamp,
    enumerable: true,
    configurable: true,
  });

  var start = function (this: unknown): undefined {
    sensorState(this);
    return undefined;
  };
  label(start, 'start', 0);
  Object.defineProperty(sensorProto, 'start', {
    value: start,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var stop = function (this: unknown): undefined {
    var state = sensorState(this);
    state.activated = false;
    state.hasReading = false;
    return undefined;
  };
  label(stop, 'stop', 0);
  Object.defineProperty(sensorProto, 'stop', {
    value: stop,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  defineHandlerAccessor(sensorProto, 'onreading', requireSensor);
  defineHandlerAccessor(sensorProto, 'onactivate', requireSensor);
  defineHandlerAccessor(sensorProto, 'onerror', requireSensor);

  // ---- SensorErrorEvent -------------------------------------------------

  var errors = new WeakMap<object, unknown>();

  function SensorErrorEvent(this: object, type: unknown, errorEventInitDict: unknown) {
    if (!(this instanceof SensorErrorEvent)) {
      throw new TypeError("Failed to construct 'SensorErrorEvent': Please use the 'new' operator.");
    }
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to construct 'SensorErrorEvent': 2 arguments required, but only " +
          String(arguments.length) +
          ' present.',
      );
    }
    if (errorEventInitDict === null || typeof errorEventInitDict !== 'object') {
      throw new TypeError(
        "Failed to construct 'SensorErrorEvent': The provided value is not of type 'SensorErrorEventInit'.",
      );
    }
    var detail = (errorEventInitDict as Record<string, unknown>)['error'];
    var domException = (globalThis as unknown as { DOMException?: unknown }).DOMException;
    if (
      typeof domException === 'function' &&
      !(detail instanceof (domException as new () => object))
    ) {
      throw new TypeError(
        "Failed to construct 'SensorErrorEvent': The provided value is not of type 'DOMException'.",
      );
    }
    (
      eventCtor as unknown as {
        call: (self: object, eventType: unknown, init: unknown) => void;
      }
    ).call(this, type, errorEventInitDict);
    errors.set(this, detail);
  }
  var eventProto =
    eventCtor !== undefined && eventCtor !== null ? eventCtor.prototype : Object.prototype;
  var sensorErrorProto = Object.create(eventProto) as object;
  lockInterface(
    SensorErrorEvent,
    sensorErrorProto,
    'SensorErrorEvent',
    eventCtor === undefined ? null : eventCtor,
  );

  var getError = function (this: unknown): unknown {
    if (!(this instanceof SensorErrorEvent)) {
      throw new TypeError('Illegal invocation');
    }
    var error = errors.get(this as object);
    return error === undefined ? null : error;
  };
  label(getError, 'get error', 0);
  Object.defineProperty(sensorErrorProto, 'error', {
    get: getError,
    enumerable: true,
    configurable: true,
  });

  // ---- ProximitySensor --------------------------------------------------

  function optionsFrequency(options: unknown, name: string): void {
    if (options === undefined || options === null) return;
    if (typeof options !== 'object' && typeof options !== 'function') {
      throw new TypeError(
        "Failed to construct '" + name + "': The provided value is not of type 'SensorOptions'.",
      );
    }
    var frequency = (options as Record<string, unknown>)['frequency'];
    if (frequency === undefined) return;
    if (!isFinite(Number(frequency))) {
      throw new TypeError(
        "Failed to construct '" + name + "': The provided frequency is not a finite number.",
      );
    }
  }

  function ProximitySensor(this: object, sensorOptions?: unknown) {
    if (!(this instanceof ProximitySensor)) {
      throw new TypeError("Failed to construct 'ProximitySensor': Please use the 'new' operator.");
    }
    optionsFrequency(sensorOptions, 'ProximitySensor');
    if (!readings.has(this)) {
      readings.set(this, { activated: false, hasReading: false });
    }
  }
  label(ProximitySensor, 'ProximitySensor', 0);
  var proximityProto = Object.create(sensorProto) as object;
  lockInterface(ProximitySensor, proximityProto, 'ProximitySensor', Sensor);

  function requireProximity(self: unknown): void {
    if (!(self instanceof ProximitySensor)) {
      throw new TypeError('Illegal invocation');
    }
  }

  function nullAttribute(attribute: string): (this: unknown) => null {
    var getter = function (this: unknown): null {
      requireProximity(this);
      return null;
    };
    label(getter, 'get ' + attribute, 0);
    return getter;
  }
  ['distance', 'max', 'near'].forEach(function (attribute) {
    Object.defineProperty(proximityProto, attribute, {
      get: nullAttribute(attribute),
      enumerable: true,
      configurable: true,
    });
  });

  // ---- Accelerometer ----------------------------------------------------

  // The `generic-sensor/idlharness.https.window.js` case builds an
  // `Accelerometer` to check the `Sensor` base interface. Only the interface
  // and its options are modelled: the axes stay null and no reading exists.
  function Accelerometer(this: object, options?: unknown) {
    if (!(this instanceof Accelerometer)) {
      throw new TypeError("Failed to construct 'Accelerometer': Please use the 'new' operator.");
    }
    optionsFrequency(options, 'Accelerometer');
    if (options !== undefined && options !== null && typeof options === 'object') {
      var referenceFrame = (options as Record<string, unknown>)['referenceFrame'];
      if (referenceFrame !== undefined) {
        var frame = String(referenceFrame);
        if (frame !== 'device' && frame !== 'screen') {
          throw new TypeError(
            "Failed to construct 'Accelerometer': The provided referenceFrame is not a valid enum value.",
          );
        }
      }
    }
    if (!readings.has(this)) {
      readings.set(this, { activated: false, hasReading: false });
    }
  }
  label(Accelerometer, 'Accelerometer', 0);
  var accelerometerProto = Object.create(sensorProto) as object;
  lockInterface(Accelerometer, accelerometerProto, 'Accelerometer', Sensor);

  function requireAccelerometer(self: unknown): void {
    if (!(self instanceof Accelerometer)) {
      throw new TypeError('Illegal invocation');
    }
  }
  function axis(attribute: string): (this: unknown) => null {
    var getter = function (this: unknown): null {
      requireAccelerometer(this);
      return null;
    };
    label(getter, 'get ' + attribute, 0);
    return getter;
  }
  ['x', 'y', 'z'].forEach(function (attribute) {
    Object.defineProperty(accelerometerProto, attribute, {
      get: axis(attribute),
      enumerable: true,
      configurable: true,
    });
  });

  // ---- globals ----------------------------------------------------------

  Object.defineProperty(globalThis, 'Accelerometer', {
    value: Accelerometer,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Sensor', {
    value: Sensor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'SensorErrorEvent', {
    value: SensorErrorEvent,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ProximitySensor', {
    value: ProximitySensor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
})();
