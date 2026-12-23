// The Generic Sensor base interfaces (`Sensor`, `SensorErrorEvent`) and the
// `ProximitySensor` and `Accelerometer` interfaces.
//
// The page side models the spec state machine: permission checks on `start()`,
// frequency capping, one shared platform sensor per sensor type, the sensor
// event handlers and the reading attributes. Readings come from a host source
// that lives on the top window state (`virtualSensors` and
// `sensorReadingUpdated`). The WPT harness fills that source with a virtual
// sensor; the headless engine and CLI have none, so `start()` fires
// `NotReadableError`. All four interfaces are `[SecureContext]`, so the module
// installs nothing outside a secure context. What the engine lacks (a real
// sensor source, a permission prompt, worker exposure) is recorded in
// `docs/conformance/gaps.md`.
import { windowState } from './shared/window-state';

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

  // ---- sensor runtime ----------------------------------------------------

  interface Reading {
    [key: string]: unknown;
  }

  interface SensorInfo {
    typeName: string;
    virtualType: string;
    permissionName: string;
    attributes: string[];
    spatial: boolean;
    frequency: number | null;
    referenceFrame: string;
    activated: boolean;
    starting: boolean;
    hasReading: boolean;
    timestamp: number | null;
    reading: Reading | null;
    stashed: { reading: Reading; timestamp: number } | null;
  }

  interface VirtualSensorRecord {
    connected: boolean;
    minSamplingFrequency: number;
    maxSamplingFrequency: number;
    reading: unknown;
    timestamp: number | null;
    requestedSamplingFrequency: number;
  }

  interface ActiveEntry {
    virtualType: string;
    info: SensorInfo;
    owner: object;
  }

  interface TopState extends Record<string, unknown> {
    virtualSensors?: Record<string, VirtualSensorRecord>;
    sensorActive?: ActiveEntry[];
  }

  var infos = new WeakMap<object, SensorInfo>();

  function topWindow(): unknown {
    try {
      var top = (globalThis as unknown as { top?: unknown }).top;
      if (top !== null && top !== undefined) return top;
    } catch (error) {}
    return globalThis;
  }

  function topState(): TopState {
    return windowState(topWindow()) as TopState;
  }

  function localState(): Record<string, unknown> {
    return windowState(globalThis);
  }

  function nowMs(): number {
    var perf = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
    if (perf !== undefined && typeof perf.now === 'function') {
      return perf.now();
    }
    return Date.now();
  }

  function fire(target: object, event: unknown): void {
    var dispatch = (target as { dispatchEvent?: (value: unknown) => boolean }).dispatchEvent;
    if (typeof dispatch !== 'function') return;
    try {
      dispatch.call(target, event);
    } catch (error) {}
  }

  function newEvent(type: string): unknown {
    var Ctor = (globalThis as unknown as { Event: new (name: string) => unknown }).Event;
    return new Ctor(type);
  }

  function domException(message: string, name: string): unknown {
    var Ctor = (
      globalThis as unknown as {
        DOMException?: new (text: string, errorName: string) => unknown;
      }
    ).DOMException;
    if (typeof Ctor === 'function') return new Ctor(message, name);
    var fallback = new Error(message);
    fallback.name = name;
    return fallback;
  }

  function permissionStateFor(name: string): string {
    var local = localState();
    var get = local['permissionGet'];
    if (typeof get === 'function') {
      try {
        return String((get as (permissionName: string) => unknown)(name));
      } catch (error) {}
    }
    try {
      var top = (globalThis as unknown as { top?: unknown }).top;
      if (top !== null && top !== undefined && top !== globalThis) {
        var state = windowState(top);
        var topGet = state['permissionGet'];
        if (typeof topGet === 'function') {
          return String((topGet as (permissionName: string) => unknown)(name));
        }
      }
    } catch (error) {}
    return 'prompt';
  }

  // Permissions policy of the embedding iframe: the `allow` attribute lists
  // features separated by `;`. The feature default allowlist of the sensors is
  // 'self', so a same-origin or srcdoc frame is allowed when the feature is
  // absent; an explicit `'none'` in the allowlist disallows it.
  function policyAllows(feature: string): boolean {
    var frame: unknown = null;
    try {
      frame = (globalThis as unknown as { frameElement?: unknown }).frameElement;
    } catch (error) {}
    if (frame === null || frame === undefined || typeof frame !== 'object') return true;
    var allow: string | null = null;
    try {
      var getAttribute = (frame as { getAttribute?: (name: string) => string | null }).getAttribute;
      if (typeof getAttribute === 'function') allow = getAttribute.call(frame, 'allow');
    } catch (error) {}
    if (allow === null || allow === undefined) return true;
    var entries = String(allow).split(';');
    for (var index = 0; index < entries.length; index += 1) {
      var tokens = entries[index]!.trim().split(/\s+/);
      if (tokens.length === 0 || tokens[0] === '') continue;
      if (tokens[0] !== feature) continue;
      var list = tokens.slice(1);
      if (list.length === 0) return true;
      if (list.length === 1 && list[0]!.toLowerCase() === "'none'") return false;
      if (list.indexOf("'none'") >= 0 && list.length === 1) return false;
      return true;
    }
    return true;
  }

  function virtualSensors(): Record<string, VirtualSensorRecord> | null {
    var state = topState();
    var store = state.virtualSensors;
    if (store !== undefined && store !== null && typeof store === 'object') {
      return store as Record<string, VirtualSensorRecord>;
    }
    return null;
  }

  function activeEntries(): ActiveEntry[] {
    var state = topState();
    var entries = state.sensorActive;
    if (Array.isArray(entries)) return entries as ActiveEntry[];
    var created: ActiveEntry[] = [];
    state.sensorActive = created;
    return created;
  }

  function clampFrequency(frequency: number | null, record: VirtualSensorRecord): number {
    var value = frequency === null ? 60 : frequency;
    var minimum = typeof record.minSamplingFrequency === 'number' ? record.minSamplingFrequency : 1;
    var maximum =
      typeof record.maxSamplingFrequency === 'number' ? record.maxSamplingFrequency : 60;
    if (value < minimum) value = minimum;
    if (value > maximum) value = maximum;
    return value;
  }

  function refreshPlatformFrequency(virtualType: string): void {
    var store = virtualSensors();
    if (store === null) return;
    var record = store[virtualType];
    if (record === undefined || record === null) return;
    var entries = activeEntries();
    var highest = 0;
    for (var index = 0; index < entries.length; index += 1) {
      var entry = entries[index]!;
      if (entry.virtualType !== virtualType) continue;
      var clamped = clampFrequency(entry.info.frequency, record);
      if (clamped > highest) highest = clamped;
    }
    record.requestedSamplingFrequency = highest;
  }

  function roundReadingValue(value: unknown): unknown {
    if (typeof value === 'number' && isFinite(value)) {
      return Math.round(value * 10) / 10;
    }
    return value;
  }

  function screenAngle(): number {
    try {
      var screen = (globalThis as unknown as { screen?: { orientation?: { angle?: unknown } } })
        .screen;
      if (screen !== undefined && screen.orientation !== undefined) {
        var angle = Number(screen.orientation.angle);
        if (isFinite(angle)) return angle;
      }
    } catch (error) {}
    return 0;
  }

  function transformReading(info: SensorInfo, raw: unknown): Reading {
    var out: Reading = {};
    if (Array.isArray(raw)) {
      // Proximity readings arrive as [distance, max, near].
      var names = info.attributes;
      for (var at = 0; at < names.length; at += 1) {
        var item = raw[at];
        if (names[at] === 'near') {
          out['near'] = item === undefined || item === null ? null : Boolean(item);
        } else {
          out[names[at]!] = roundReadingValue(item);
        }
      }
      return out;
    }
    var source =
      raw !== null && raw !== undefined && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : {};
    for (var index = 0; index < info.attributes.length; index += 1) {
      var attribute = info.attributes[index]!;
      out[attribute] = roundReadingValue(source[attribute]);
    }
    if (
      info.referenceFrame === 'screen' &&
      info.spatial &&
      typeof out['x'] === 'number' &&
      typeof out['y'] === 'number'
    ) {
      var x = out['x'] as number;
      var y = out['y'] as number;
      var angle = screenAngle();
      if (angle === 90) {
        out['x'] = -y;
        out['y'] = x;
      } else if (angle === 180) {
        out['x'] = -x;
        out['y'] = -y;
      } else if (angle === 270) {
        out['x'] = y;
        out['y'] = -x;
      }
    }
    return out;
  }

  function isHidden(): boolean {
    try {
      if (localState()['documentHidden'] === true) return true;
      var top = (globalThis as unknown as { top?: unknown }).top;
      if (top !== null && top !== undefined) {
        return windowState(top)['documentHidden'] === true;
      }
    } catch (error) {}
    return false;
  }

  function deliver(info: SensorInfo, owner: object, raw: unknown, timestamp: number): void {
    if (!info.activated) return;
    if (isHidden()) {
      info.stashed = { reading: { raw: raw } as Reading, timestamp: timestamp };
      return;
    }
    info.reading = transformReading(info, raw);
    info.timestamp = timestamp;
    info.hasReading = true;
    fire(owner, newEvent('reading'));
  }

  function deliverStashed(info: SensorInfo, owner: object): void {
    var stashed = info.stashed;
    if (stashed === null || !info.activated) return;
    info.stashed = null;
    info.reading = transformReading(info, stashed.reading['raw']);
    info.timestamp = stashed.timestamp;
    info.hasReading = true;
    // The reading event follows the `visibilitychange` event in a later turn,
    // so its timeStamp is strictly greater than the one of `visibilitychange`.
    var deliveredTimestamp = stashed.timestamp;
    setTimeout(function () {
      if (info.activated && info.hasReading && info.timestamp === deliveredTimestamp) {
        fire(owner, newEvent('reading'));
      }
    }, 0);
  }

  function ensureHooks(): void {
    var state = topState();
    state['sensorReadingUpdated'] = function (virtualType: unknown): void {
      var name = String(virtualType);
      var store = virtualSensors();
      if (store === null) return;
      var record = store[name];
      if (record === undefined || record === null) return;
      var entries = activeEntries().slice();
      for (var index = 0; index < entries.length; index += 1) {
        var entry = entries[index]!;
        if (entry.virtualType !== name) continue;
        var timestamp = typeof record.timestamp === 'number' ? record.timestamp : nowMs();
        deliver(entry.info, entry.owner, record.reading, timestamp);
      }
    };
    var top = windowState(topWindow());
    top['sensorsVisibilityRestored'] = function (): void {
      var entries = activeEntries().slice();
      for (var index = 0; index < entries.length; index += 1) {
        var entry = entries[index]!;
        deliverStashed(entry.info, entry.owner);
      }
    };
  }

  function unregister(owner: object): void {
    var entries = activeEntries();
    for (var index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index]!.owner === owner) {
        var virtualType = entries[index]!.virtualType;
        entries.splice(index, 1);
        refreshPlatformFrequency(virtualType);
      }
    }
  }

  function register(owner: object, info: SensorInfo, record: VirtualSensorRecord): void {
    var entries = activeEntries();
    entries.push({ virtualType: info.virtualType, info: info, owner: owner });
    refreshPlatformFrequency(info.virtualType);
    void record;
  }

  function sensorErrorEvent(error: unknown): unknown {
    var Ctor = SensorErrorEvent as unknown as new (type: string, init: unknown) => unknown;
    return new Ctor('error', { error: error });
  }

  function startSensor(owner: object, info: SensorInfo): void {
    if (info.activated || info.starting) return;
    info.starting = true;
    Promise.resolve().then(function () {
      info.starting = false;
      if (info.activated) return;
      var permission = permissionStateFor(info.permissionName);
      if (permission === 'denied') {
        fire(
          owner,
          sensorErrorEvent(
            domException(
              "Failed to start '" + info.typeName + "': permission denied.",
              'NotAllowedError',
            ),
          ),
        );
        return;
      }
      var store = virtualSensors();
      var record = store === null ? null : store[info.virtualType];
      if (record === null || record === undefined || record.connected === false) {
        fire(
          owner,
          sensorErrorEvent(
            domException(
              "Failed to start '" + info.typeName + "': no sensor source.",
              'NotReadableError',
            ),
          ),
        );
        return;
      }
      info.activated = true;
      register(owner, info, record);
      var hasStored =
        record.reading !== null &&
        record.reading !== undefined &&
        !(Array.isArray(record.reading) && record.reading.length === 0);
      if (hasStored) {
        // The reading is already visible when `activate` fires, then the
        // `reading` event reports the same value in a later task, after the
        // listener of `activate` has run and the test can wait for it.
        info.reading = transformReading(info, record.reading);
        info.timestamp = typeof record.timestamp === 'number' ? record.timestamp : nowMs();
        info.hasReading = true;
        var deliveredTimestamp = info.timestamp;
        fire(owner, newEvent('activate'));
        setTimeout(function () {
          if (info.activated && info.hasReading && info.timestamp === deliveredTimestamp) {
            fire(owner, newEvent('reading'));
          }
        }, 0);
      } else {
        fire(owner, newEvent('activate'));
      }
    });
  }

  function stopSensor(owner: object, info: SensorInfo): void {
    if (!info.activated && !info.starting) return;
    info.activated = false;
    info.starting = false;
    info.hasReading = false;
    info.timestamp = null;
    info.reading = null;
    info.stashed = null;
    unregister(owner);
  }

  function infoOf(self: unknown, parent: Function): SensorInfo {
    if (!(self instanceof (parent as unknown as new () => object))) {
      throw new TypeError('Illegal invocation');
    }
    var info = infos.get(self as object);
    if (info === undefined) {
      // A base `Sensor` prototype method called on a sensor without a record.
      throw new TypeError('Illegal invocation');
    }
    return info;
  }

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

  function sensorBool(attribute: string): (this: unknown) => boolean {
    var getter = function (this: unknown): boolean {
      var info = infoOf(this, Sensor);
      return attribute === 'activated' ? info.activated : info.hasReading;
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

  var getTimestamp = function (this: unknown): number | null {
    var info = infoOf(this, Sensor);
    return info.timestamp;
  };
  label(getTimestamp, 'get timestamp', 0);
  Object.defineProperty(sensorProto, 'timestamp', {
    get: getTimestamp,
    enumerable: true,
    configurable: true,
  });

  var start = function (this: unknown): undefined {
    var info = infoOf(this, Sensor);
    startSensor(this as object, info);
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
    var info = infoOf(this, Sensor);
    stopSensor(this as object, info);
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
    var domExceptionCtor = (globalThis as unknown as { DOMException?: unknown }).DOMException;
    if (
      typeof domExceptionCtor === 'function' &&
      !(detail instanceof (domExceptionCtor as new () => object))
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

  // ---- sensor options ---------------------------------------------------

  function optionsFrequency(options: unknown, name: string): number | null {
    if (options === undefined || options === null) return null;
    if (typeof options !== 'object' && typeof options !== 'function') {
      throw new TypeError(
        "Failed to construct '" + name + "': The provided value is not of type 'SensorOptions'.",
      );
    }
    var frequency = (options as Record<string, unknown>)['frequency'];
    if (frequency === undefined) return null;
    var value = Number(frequency);
    if (!isFinite(value)) {
      throw new TypeError(
        "Failed to construct '" + name + "': The provided frequency is not a finite number.",
      );
    }
    return value;
  }

  function defineReadingAttribute(
    proto: object,
    attribute: string,
    require: (self: unknown) => void,
  ): void {
    var getter = function (this: unknown): unknown {
      require(this);
      var info = infoOf(this, Sensor);
      if (!info.hasReading || info.reading === null) return null;
      var value = info.reading[attribute];
      return value === undefined ? null : value;
    };
    label(getter, 'get ' + attribute, 0);
    Object.defineProperty(proto, attribute, {
      get: getter,
      enumerable: true,
      configurable: true,
    });
  }

  // ---- ProximitySensor --------------------------------------------------

  function ProximitySensor(this: object, sensorOptions?: unknown) {
    if (!(this instanceof ProximitySensor)) {
      throw new TypeError("Failed to construct 'ProximitySensor': Please use the 'new' operator.");
    }
    var frequency = optionsFrequency(sensorOptions, 'ProximitySensor');
    if (!policyAllows('proximity')) {
      throw domException(
        "Failed to construct 'ProximitySensor': disabled by permissions policy.",
        'SecurityError',
      );
    }
    infos.set(this, {
      typeName: 'ProximitySensor',
      virtualType: 'proximity',
      permissionName: 'proximity',
      attributes: ['distance', 'max', 'near'],
      spatial: false,
      frequency: frequency,
      referenceFrame: 'device',
      activated: false,
      starting: false,
      hasReading: false,
      timestamp: null,
      reading: null,
      stashed: null,
    });
  }
  label(ProximitySensor, 'ProximitySensor', 0);
  var proximityProto = Object.create(sensorProto) as object;
  lockInterface(ProximitySensor, proximityProto, 'ProximitySensor', Sensor);

  function requireProximity(self: unknown): void {
    if (!(self instanceof ProximitySensor)) {
      throw new TypeError('Illegal invocation');
    }
  }
  ['distance', 'max', 'near'].forEach(function (attribute) {
    defineReadingAttribute(proximityProto, attribute, requireProximity);
  });

  // ---- Accelerometer ----------------------------------------------------

  function Accelerometer(this: object, options?: unknown) {
    if (!(this instanceof Accelerometer)) {
      throw new TypeError("Failed to construct 'Accelerometer': Please use the 'new' operator.");
    }
    var frequency = optionsFrequency(options, 'Accelerometer');
    var referenceFrame = 'device';
    if (options !== undefined && options !== null && typeof options === 'object') {
      var rawFrame = (options as Record<string, unknown>)['referenceFrame'];
      if (rawFrame !== undefined) {
        referenceFrame = String(rawFrame);
        if (referenceFrame !== 'device' && referenceFrame !== 'screen') {
          throw new TypeError(
            "Failed to construct 'Accelerometer': The provided referenceFrame is not a valid enum value.",
          );
        }
      }
    }
    if (!policyAllows('accelerometer')) {
      throw domException(
        "Failed to construct 'Accelerometer': disabled by permissions policy.",
        'SecurityError',
      );
    }
    infos.set(this, {
      typeName: 'Accelerometer',
      virtualType: 'accelerometer',
      permissionName: 'accelerometer',
      attributes: ['x', 'y', 'z'],
      spatial: true,
      frequency: frequency,
      referenceFrame: referenceFrame,
      activated: false,
      starting: false,
      hasReading: false,
      timestamp: null,
      reading: null,
      stashed: null,
    });
  }
  label(Accelerometer, 'Accelerometer', 0);
  var accelerometerProto = Object.create(sensorProto) as object;
  lockInterface(Accelerometer, accelerometerProto, 'Accelerometer', Sensor);

  function requireAccelerometer(self: unknown): void {
    if (!(self instanceof Accelerometer)) {
      throw new TypeError('Illegal invocation');
    }
  }
  ['x', 'y', 'z'].forEach(function (attribute) {
    defineReadingAttribute(accelerometerProto, attribute, requireAccelerometer);
  });

  // ---- globals ----------------------------------------------------------

  ensureHooks();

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
