// The Push API classes: PushManager, PushSubscription, PushSubscriptionOptions,
// PushMessageData, PushEvent and PushSubscriptionChangeEvent. The browser
// state lives in Rust (`zip-js/src/push.rs`); this module maps the JS shapes
// to it and gives `window.pushManager` (secure contexts only) and
// `ServiceWorkerRegistration.pushManager` their owner keys.

import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface NodeBufferLike {
    from(text: string, encoding: string): { toString(encoding: string): string };
  }
  var nodeBuffer = (globalThis as unknown as { Buffer?: NodeBufferLike }).Buffer;

  interface SubscriptionJson {
    endpoint: string;
    userVisibleOnly: boolean;
    appServerKey: number[] | null;
    p256dh: number[];
    auth: number[];
  }

  interface WorkerDataLike {
    realmId?: number;
  }
  interface RegistrationRecordLike {
    scope: string;
    active?: WorkerDataLike | null;
    [key: string]: unknown;
  }
  interface SwInternalLike {
    registrationRecord?: (wrapper: object) => RegistrationRecordLike | null;
  }

  interface PushHost {
    __zipWorkerService?: boolean;
    __zipWorkerUrl?: string;
    __zipWorkerTopLevel?: boolean;
    __zipSwScope?: string;
    __zipSwInternal?: SwInternalLike;
    __zipPushSubscribe?: (
      owner: string,
      origin: string,
      topLevel: boolean,
      userVisibleOnly: boolean,
      hasAppKey: boolean,
      appKey: string,
      workerRealm: number,
    ) => string;
    __zipPushGetSubscription?: (owner: string, workerRealm: number) => string;
    __zipPushUnsubscribe?: (owner: string) => boolean;
    __zipPushSetWorker?: (owner: string, workerRealm: number) => boolean;
  }

  var host = zipHost as unknown as PushHost;
  if (typeof host.__zipPushSubscribe !== 'function') return;

  var globalObject = globalThis as unknown as Record<string, unknown>;
  var internal = host.__zipSwInternal;
  var EventCtor = globalThis.Event as unknown as { prototype: object } | undefined;
  var ExtendableCtor = globalObject['ExtendableEvent'] as unknown as
    | { prototype: object }
    | undefined;
  var eventParentProto =
    ExtendableCtor !== undefined && ExtendableCtor !== null
      ? ExtendableCtor.prototype
      : EventCtor !== undefined
        ? EventCtor.prototype
        : Object.prototype;

  if (typeof host.__zipSwInternal === 'undefined') {
    internal = undefined;
  }

  function installInterface(name: string, ctor: unknown, parentCtor: unknown): object {
    var parent = parentCtor as { prototype: object } | null;
    var proto = Object.create(parent === null ? Object.prototype : parent.prototype);
    (ctor as { prototype: object }).prototype = proto;
    Object.defineProperty(ctor, 'prototype', { writable: false });
    if (parent !== null) {
      Object.setPrototypeOf(ctor, parent);
    }
    Object.defineProperty(proto, 'constructor', {
      value: ctor,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(proto, Symbol.toStringTag, {
      value: name,
      configurable: true,
    });
    Object.defineProperty(globalObject, name, {
      value: ctor,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return proto;
  }

  function defineGetter(proto: object, name: string, get: () => unknown): void {
    if (get.name !== 'get ' + name) {
      Object.defineProperty(get, 'name', { value: 'get ' + name, configurable: true });
    }
    Object.defineProperty(proto, name, {
      get: get,
      enumerable: true,
      configurable: true,
    });
  }

  function defineMethod(
    proto: object,
    name: string,
    method: (...args: unknown[]) => unknown,
    length?: number,
  ): void {
    if (method.name !== name) {
      Object.defineProperty(method, 'name', { value: name, configurable: true });
    }
    if (length !== undefined && method.length !== length) {
      Object.defineProperty(method, 'length', { value: length, configurable: true });
    }
    Object.defineProperty(proto, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function domError(name: string, message: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, name);
    }
    var error = new Error(message);
    error.name = name;
    return error;
  }

  function toBytes(data: unknown): Uint8Array {
    if (data instanceof ArrayBuffer) {
      return new Uint8Array(data);
    }
    if (ArrayBuffer.isView(data)) {
      var view = data as ArrayBufferView;
      return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    }
    throw new TypeError('The data is not a BufferSource');
  }

  function bytesToBinary(bytes: Uint8Array): string {
    var out = '';
    for (var index = 0; index < bytes.length; index += 1) {
      out += String.fromCharCode(bytes[index]!);
    }
    return out;
  }

  function binaryToBytes(text: string): Uint8Array {
    var out = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index += 1) {
      out[index] = text.charCodeAt(index) & 0xff;
    }
    return out;
  }

  function toBase64Url(bytes: Uint8Array): string {
    var binary = bytesToBinary(bytes);
    var base64 =
      typeof btoa === 'function'
        ? btoa(binary)
        : nodeBuffer!.from(binary, 'binary').toString('base64');
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(text: string): Uint8Array {
    if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) {
      throw domError('InvalidCharacterError', 'The string is not valid base64url');
    }
    var body = text.replace(/=+$/, '');
    if (body.length % 4 === 1) {
      throw domError('InvalidCharacterError', 'The string is not valid base64url');
    }
    var base64 = body.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) base64 += '=';
    var binary =
      typeof atob === 'function'
        ? atob(base64)
        : nodeBuffer!.from(base64, 'base64').toString('binary');
    return binaryToBytes(binary);
  }

  function currentOrigin(): string {
    try {
      var doc = (globalThis as { document?: { URL?: string } }).document;
      var href =
        doc !== undefined && doc !== null && typeof doc.URL === 'string' && doc.URL !== ''
          ? doc.URL
          : (globalThis as { location?: { href?: string } }).location?.href;
      if (typeof href === 'string' && href !== '') {
        return new URL(href).origin;
      }
    } catch (error) {}
    return '';
  }

  function isTopLevel(): boolean {
    var topObject = (globalThis as { top?: unknown }).top;
    if (topObject === undefined) return host.__zipWorkerTopLevel === true;
    return topObject === globalThis;
  }

  function isSecure(): boolean {
    return globalObject['isSecureContext'] === true;
  }

  // ---- PushMessageData ----------------------------------------------------

  var MESSAGE_BYTES = new WeakMap<object, Uint8Array>();

  function PushMessageData() {
    throw new TypeError('Illegal constructor');
  }
  var messageProto = installInterface('PushMessageData', PushMessageData, null);
  if (host.__zipWorkerService !== true) {
    // PushMessageData is exposed in service workers only.
    try {
      delete globalObject['PushMessageData'];
    } catch (error) {}
  }

  function messageData(bytes: Uint8Array): object {
    var data = Object.create(messageProto) as object;
    MESSAGE_BYTES.set(data, bytes);
    return data;
  }

  function messageBytes(target: object): Uint8Array {
    var bytes = MESSAGE_BYTES.get(target);
    if (bytes === undefined) throw new TypeError('Illegal invocation');
    return bytes;
  }

  defineMethod(
    messageProto,
    'arrayBuffer',
    function arrayBuffer(this: object) {
      var bytes = messageBytes(this);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    0,
  );
  defineMethod(
    messageProto,
    'blob',
    function blob(this: object) {
      var bytes = messageBytes(this);
      var type = 'application/octet-stream';
      if (typeof globalThis.Blob === 'function') {
        return new globalThis.Blob([bytes], { type: type });
      }
      return {
        type: type,
        size: bytes.length,
        arrayBuffer: function () {
          return Promise.resolve(bytes.slice().buffer);
        },
      };
    },
    0,
  );
  defineMethod(
    messageProto,
    'bytes',
    function bytes(this: object) {
      return messageBytes(this).slice();
    },
    0,
  );
  defineMethod(
    messageProto,
    'json',
    function json(this: object) {
      var text =
        typeof TextDecoder === 'function'
          ? new TextDecoder('utf-8').decode(messageBytes(this))
          : bytesToBinary(messageBytes(this));
      return JSON.parse(text);
    },
    0,
  );
  defineMethod(
    messageProto,
    'text',
    function text(this: object) {
      if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8').decode(messageBytes(this));
      }
      return bytesToBinary(messageBytes(this));
    },
    0,
  );

  // ---- events -------------------------------------------------------------

  function newBaseEvent(type: string): Record<string, unknown> {
    if (EventCtor !== undefined && EventCtor !== null) {
      var event = new (globalThis.Event as unknown as new (type: string) => object)(type);
      return event as unknown as Record<string, unknown>;
    }
    return { type: type, bubbles: false, cancelable: false, isTrusted: false };
  }

  function PushEvent(type: string, init?: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'PushEvent': 1 argument required, but only 0 present.",
      );
    }
    var event = newBaseEvent(String(type)) as unknown as object;
    Object.setPrototypeOf(event, PushEvent.prototype);
    var rawData: unknown = undefined;
    if (init !== undefined && init !== null && typeof init === 'object') {
      rawData = (init as { data?: unknown }).data;
    }
    var data: object | null = null;
    if (rawData !== undefined && rawData !== null) {
      data = messageData(new Uint8Array(toBytes(rawData)));
    }
    Object.defineProperty(event, 'data', {
      value: data,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  var pushEventProto = Object.create(eventParentProto);
  (PushEvent as unknown as { prototype: object }).prototype = pushEventProto;
  Object.defineProperty(pushEventProto, 'constructor', {
    value: PushEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(pushEventProto, Symbol.toStringTag, {
    value: 'PushEvent',
    configurable: true,
  });
  if (host.__zipWorkerService === true) {
    Object.defineProperty(globalObject, 'PushEvent', {
      value: PushEvent,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function PushSubscriptionChangeEvent(type: string, init?: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'PushSubscriptionChangeEvent': 1 argument required.",
      );
    }
    var event = newBaseEvent(String(type)) as unknown as object;
    Object.setPrototypeOf(event, PushSubscriptionChangeEvent.prototype);
    var source =
      init !== undefined && init !== null && typeof init === 'object'
        ? (init as { newSubscription?: unknown; oldSubscription?: unknown })
        : ({} as { newSubscription?: unknown; oldSubscription?: unknown });
    Object.defineProperty(event, 'newSubscription', {
      value: source.newSubscription === undefined ? null : source.newSubscription,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(event, 'oldSubscription', {
      value: source.oldSubscription === undefined ? null : source.oldSubscription,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  var changeEventProto = Object.create(eventParentProto);
  (PushSubscriptionChangeEvent as unknown as { prototype: object }).prototype = changeEventProto;
  Object.defineProperty(changeEventProto, 'constructor', {
    value: PushSubscriptionChangeEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(changeEventProto, Symbol.toStringTag, {
    value: 'PushSubscriptionChangeEvent',
    configurable: true,
  });
  if (host.__zipWorkerService === true) {
    Object.defineProperty(globalObject, 'PushSubscriptionChangeEvent', {
      value: PushSubscriptionChangeEvent,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // ---- PushSubscriptionOptions -------------------------------------------

  function PushSubscriptionOptions() {
    throw new TypeError('Illegal constructor');
  }
  var optionsProto = installInterface('PushSubscriptionOptions', PushSubscriptionOptions, null);
  function optionFields(owner: object): {
    userVisibleOnly: boolean;
    applicationServerKey: ArrayBuffer | null;
  } {
    var fields = SUBSCRIPTION_FIELDS.get(owner);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return {
      userVisibleOnly: fields.userVisibleOnly,
      applicationServerKey: fields.applicationServerKey,
    };
  }
  defineGetter(optionsProto, 'userVisibleOnly', function (this: unknown) {
    return optionFields(this as object).userVisibleOnly;
  });
  defineGetter(optionsProto, 'applicationServerKey', function (this: unknown) {
    return optionFields(this as object).applicationServerKey;
  });

  // ---- PushSubscription ---------------------------------------------------

  interface SubscriptionFields {
    owner: string;
    endpoint: string;
    userVisibleOnly: boolean;
    applicationServerKey: ArrayBuffer | null;
    p256dh: Uint8Array;
    auth: Uint8Array;
    options: object;
  }

  var SUBSCRIPTION_FIELDS = new WeakMap<object, SubscriptionFields>();

  function PushSubscription() {
    throw new TypeError('Illegal constructor');
  }
  var subscriptionProto = installInterface('PushSubscription', PushSubscription, null);
  defineGetter(subscriptionProto, 'endpoint', function (this: object) {
    var fields = SUBSCRIPTION_FIELDS.get(this);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return fields.endpoint;
  });
  defineGetter(subscriptionProto, 'expirationTime', function (this: object) {
    if (!SUBSCRIPTION_FIELDS.has(this)) throw new TypeError('Illegal invocation');
    return null;
  });
  defineGetter(subscriptionProto, 'options', function (this: object) {
    var fields = SUBSCRIPTION_FIELDS.get(this);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return fields.options;
  });
  defineMethod(
    subscriptionProto,
    'getKey',
    function getKey(this: object, name: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'getKey' on 'PushSubscription': 1 argument required.",
        );
      }
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) throw new TypeError('Illegal invocation');
      var keyName = String(name);
      var bytes: Uint8Array | null =
        keyName === 'p256dh' ? fields.p256dh : keyName === 'auth' ? fields.auth : null;
      if (bytes === null) return null;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    1,
  );
  defineMethod(
    subscriptionProto,
    'toJSON',
    function toJSON(this: object) {
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) throw new TypeError('Illegal invocation');
      return {
        endpoint: fields.endpoint,
        expirationTime: null,
        keys: {
          p256dh: toBase64Url(fields.p256dh),
          auth: toBase64Url(fields.auth),
        },
      };
    },
    0,
  );
  defineMethod(
    subscriptionProto,
    'unsubscribe',
    function unsubscribe(this: object) {
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) return Promise.reject(new TypeError('Illegal invocation'));
      var result =
        typeof host.__zipPushUnsubscribe === 'function'
          ? host.__zipPushUnsubscribe(fields.owner)
          : false;
      return Promise.resolve(result === true);
    },
    0,
  );

  function makeSubscription(
    json: SubscriptionJson,
    owner: string,
    applicationServerKey: ArrayBuffer | null,
  ): object {
    var p256dh = new Uint8Array(json.p256dh);
    var auth = new Uint8Array(json.auth);
    var optionValues = {
      userVisibleOnly: json.userVisibleOnly === true,
      applicationServerKey: applicationServerKey,
    };
    var options = Object.create(optionsProto) as object;
    var subscription = Object.create(subscriptionProto) as object;
    var fields: SubscriptionFields = {
      owner: owner,
      endpoint: json.endpoint,
      userVisibleOnly: json.userVisibleOnly === true,
      applicationServerKey: applicationServerKey,
      p256dh: p256dh,
      auth: auth,
      options: options,
    };
    SUBSCRIPTION_FIELDS.set(options, fields as unknown as SubscriptionFields);
    SUBSCRIPTION_FIELDS.set(subscription, fields);
    return subscription;
  }

  // ---- owner keys ---------------------------------------------------------

  function ownerForScope(scope: string): string {
    var origin = '';
    try {
      origin = new URL(scope).origin;
    } catch (error) {}
    if (scope === origin + '/') return 'window:' + origin;
    return 'scope:' + scope;
  }

  function ownerOrigin(owner: string, fallbackScope: string): string {
    try {
      if (owner.indexOf('window:') === 0) return owner.slice('window:'.length);
      return new URL(fallbackScope).origin;
    } catch (error) {}
    return currentOrigin();
  }

  function parseAppKey(value: unknown): { hasKey: boolean; bytes: Uint8Array } {
    if (value === undefined || value === null) {
      return { hasKey: false, bytes: new Uint8Array(0) };
    }
    if (typeof value === 'string') {
      return { hasKey: true, bytes: fromBase64Url(value) };
    }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      return { hasKey: true, bytes: new Uint8Array(toBytes(value)) };
    }
    throw new TypeError('applicationServerKey is not a BufferSource or DOMString');
  }

  function parseResult(
    text: string,
  ):
    | { ok: true; json: SubscriptionJson }
    | { ok: false; error: { name: string; message: string } } {
    var parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { ok: false, error: { name: 'NotSupportedError', message: 'Bad push reply' } };
    }
    if (parsed !== null && typeof parsed === 'object' && 'error' in (parsed as object)) {
      var error = (parsed as { error: { name: string; message: string } }).error;
      return { ok: false, error: error };
    }
    return { ok: true, json: parsed as SubscriptionJson };
  }

  // ---- PushManager --------------------------------------------------------

  interface ManagerState {
    owner: string;
    origin: string;
    scope: string;
    workerRealm: () => number;
  }
  var MANAGER_STATE = new WeakMap<object, ManagerState>();
  var WINDOW_MANAGER: object | null = null;
  var REGISTRATION_MANAGERS = new WeakMap<object, object>();

  function managerState(target: object): ManagerState {
    var state = MANAGER_STATE.get(target);
    if (state === undefined) throw new TypeError('Illegal invocation manager');
    return state;
  }

  function PushManager() {
    throw new TypeError('Illegal constructor');
  }
  var managerProto = installInterface('PushManager', PushManager, null);
  var encodings = Object.freeze(['aes128gcm']);
  Object.defineProperty(PushManager, 'supportedContentEncodings', {
    get: function () {
      return encodings;
    },
    enumerable: true,
    configurable: true,
  });

  function makeManager(state: ManagerState): object {
    var manager = Object.create(managerProto) as object;
    MANAGER_STATE.set(manager, state);
    return manager;
  }

  defineMethod(
    managerProto,
    'subscribe',
    function subscribe(this: object, options?: unknown) {
      var self = this;
      return Promise.resolve().then(function () {
        var state = managerState(self);
        if (options !== undefined && options !== null && typeof options !== 'object') {
          throw new TypeError('The options argument is not a PushSubscriptionOptionsInit');
        }
        var init = (options ?? {}) as {
          userVisibleOnly?: unknown;
          applicationServerKey?: unknown;
        };
        var userVisibleOnly = init.userVisibleOnly === true;
        var key = parseAppKey(init.applicationServerKey);
        var text = host.__zipPushSubscribe!(
          state.owner,
          state.origin,
          isTopLevel(),
          userVisibleOnly,
          key.hasKey,
          bytesToBinary(key.bytes),
          state.workerRealm(),
        );
        var result = parseResult(text);
        if (!result.ok) throw domError(result.error.name, result.error.message);
        var appKeyBuffer: ArrayBuffer | null = null;
        if (result.json.appServerKey !== null) {
          appKeyBuffer = new Uint8Array(result.json.appServerKey).buffer;
        }
        return makeSubscription(result.json, state.owner, appKeyBuffer);
      });
    },
    0,
  );

  defineMethod(
    managerProto,
    'getSubscription',
    function getSubscription(this: object) {
      var self = this;
      return Promise.resolve().then(function () {
        var state = managerState(self);
        var text = host.__zipPushGetSubscription!(state.owner, state.workerRealm());
        var result = parseResult(text);
        if (!result.ok) throw domError(result.error.name, result.error.message);
        if ((result.json as unknown) === null) return null;
        var appKeyBuffer: ArrayBuffer | null = null;
        if (result.json.appServerKey !== null) {
          appKeyBuffer = new Uint8Array(result.json.appServerKey).buffer;
        }
        return makeSubscription(result.json, state.owner, appKeyBuffer);
      });
    },
    0,
  );

  defineMethod(
    managerProto,
    'permissionState',
    function permissionState(this: object, options?: unknown) {
      var self = this;
      return Promise.resolve().then(function () {
        managerState(self);
        var init = (options ?? {}) as { userVisibleOnly?: unknown };
        void init;
        var query = (
          globalThis as {
            navigator?: { permissions?: { query?: (d: unknown) => Promise<{ state: string }> } };
          }
        ).navigator?.permissions?.query;
        if (typeof query !== 'function') return 'prompt';
        return query
          .call(
            (globalThis as unknown as { navigator: { permissions: object } }).navigator.permissions,
            { name: 'push' },
          )
          .then(function (status) {
            return status.state;
          });
      });
    },
    0,
  );

  function registrationManager(registration: object): object {
    var existing = REGISTRATION_MANAGERS.get(registration);
    if (existing !== undefined) return existing;
    var record =
      internal !== undefined && typeof internal.registrationRecord === 'function'
        ? internal.registrationRecord(registration)
        : null;
    if (record === null) {
      record =
        (registration as unknown as { __zipRegistrationRecord?: RegistrationRecordLike })
          .__zipRegistrationRecord ?? null;
    }
    if (record === null) throw new TypeError('Illegal invocation record');
    var owner = ownerForScope(record.scope);
    var manager = makeManager({
      owner: owner,
      origin: ownerOrigin(owner, record.scope),
      scope: record.scope,
      workerRealm: function () {
        var active = record!.active;
        return active !== null && active !== undefined && typeof active.realmId === 'number'
          ? active.realmId
          : 0;
      },
    });
    REGISTRATION_MANAGERS.set(registration, manager);
    return manager;
  }

  // ---- installation on existing surfaces ---------------------------------

  var RegistrationCtor = globalObject['ServiceWorkerRegistration'] as
    | { prototype: object }
    | undefined;
  if (RegistrationCtor !== undefined && RegistrationCtor !== null) {
    defineGetter(RegistrationCtor.prototype, 'pushManager', function (this: object) {
      return registrationManager(this);
    });
  }

  var hasDocument =
    (globalThis as { document?: unknown }).document !== undefined &&
    (globalThis as { document?: unknown }).document !== null;
  if (hasDocument && isSecure()) {
    WINDOW_MANAGER = makeManager({
      owner: 'window:' + currentOrigin(),
      origin: currentOrigin(),
      scope: currentOrigin() + '/',
      workerRealm: function () {
        return 0;
      },
    });
    var pushManagerGetter = Object.defineProperty(
      function (this: unknown) {
        if (this === undefined || this === globalThis || this === globalObject['window']) {
          return WINDOW_MANAGER;
        }
        if (this === null || typeof this !== 'object') {
          throw new TypeError('Illegal invocation');
        }
        var candidate = this as { document?: unknown; addEventListener?: unknown };
        if (
          candidate.document !== undefined &&
          candidate.document !== null &&
          typeof candidate.addEventListener === 'function'
        ) {
          return WINDOW_MANAGER;
        }
        throw new TypeError('Illegal invocation');
      },
      'name',
      { value: 'get pushManager', configurable: true },
    );
    Object.defineProperty(globalThis, 'pushManager', {
      get: pushManagerGetter,
      enumerable: true,
      configurable: true,
    });
  }

  // ---- service worker push dispatch --------------------------------------

  if (host.__zipWorkerService === true) {
    var pushHandlers = new WeakMap<object, unknown>();
    var subscriptionsHandlers = new WeakMap<object, unknown>();
    function defineGlobalHandler(name: string, handlers: WeakMap<object, unknown>): void {
      var type = name.slice(2);
      Object.defineProperty(globalThis, name, {
        get: function () {
          var handler = handlers.get(globalThis as object);
          return handler === undefined ? null : handler;
        },
        set: function (value: unknown) {
          var previous = handlers.get(globalThis as object);
          if (typeof previous === 'function') {
            try {
              (globalThis as unknown as EventTarget).removeEventListener(
                type,
                previous as EventListener,
              );
            } catch (error) {}
          }
          if (typeof value === 'function') {
            handlers.set(globalThis as object, value);
            try {
              (globalThis as unknown as EventTarget).addEventListener(type, value as EventListener);
            } catch (error) {}
          } else {
            handlers.set(globalThis as object, null);
          }
        },
        enumerable: true,
        configurable: true,
      });
    }
    defineGlobalHandler('onpush', pushHandlers);
    defineGlobalHandler('onpushsubscriptionchange', subscriptionsHandlers);

    Object.defineProperty(globalThis, '__zipSwDispatchPush', {
      value: function (dataText: unknown): void {
        var init: { data?: Uint8Array } = {};
        if (typeof dataText === 'string') {
          init.data = binaryToBytes(dataText);
        } else {
          init = {};
        }
        var event = new (PushEvent as unknown as new (type: string, init?: unknown) => Event)(
          'push',
          init,
        );
        try {
          (globalThis as unknown as EventTarget).dispatchEvent(event);
        } catch (error) {}
      },
      writable: false,
      enumerable: false,
      configurable: false,
    });
  }
})();
