// ServiceWorkerGlobalScope for a service worker realm: the global prototype,
// lifecycle event dispatch, ExtendableEvent.waitUntil bookkeeping and the
// clients/registration/serviceWorker surfaces.

import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface WorkerDataLike {
    state: string;
    scriptURL: string;
    scope: string;
    key: number;
  }
  interface RegistrationDataLike {
    scope: string;
    [key: string]: unknown;
  }
  interface SwInternal {
    workerData: () => WorkerDataLike | null;
    workerWrapper: (data: WorkerDataLike) => object;
    registrationWrapper: (record: RegistrationDataLike) => object;
    skipWaiting: (data: WorkerDataLike) => Promise<undefined>;
    clientsClaim: () => Promise<undefined>;
    matchAllClients: (includeUncontrolled: boolean) => object[];
    getClient: (id: unknown) => object | undefined;
    newEvent: (type: string) => Event;
  }
  interface SwHost {
    __zipWorkerService?: boolean;
    __zipWorkerUrl?: string;
    __zipSwScope?: string;
    __zipSwWorkerKey?: number;
    __zipSwInternal?: SwInternal;
  }

  var host = zipHost as unknown as SwHost;
  if (host.__zipWorkerService !== true) return;
  var internal = host.__zipSwInternal;
  var workerScope = (globalThis as { WorkerGlobalScope?: { prototype: object } }).WorkerGlobalScope;
  if (internal === undefined || workerScope === undefined) return;
  var eventCtor = globalThis.Event as unknown as { prototype: object };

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
    Object.defineProperty(globalThis, name, {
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
  function defineHandler(proto: object, handlers: WeakMap<object, unknown>, name: string): void {
    var type = name.slice(2);
    Object.defineProperty(proto, name, {
      get: function (this: object) {
        var handler = handlers.get(this);
        return handler === undefined ? null : handler;
      },
      set: function (this: object, value: unknown) {
        var previous = handlers.get(this);
        if (typeof previous === 'function') {
          try {
            globalThis.removeEventListener(type, previous as EventListener);
          } catch (error) {}
        }
        if (typeof value === 'function') {
          handlers.set(this, value);
          try {
            globalThis.addEventListener(type, value as EventListener);
          } catch (error) {}
        } else {
          handlers.set(this, null);
        }
      },
      enumerable: true,
      configurable: true,
    });
  }

  // ---- ExtendableEvent / InstallEvent --------------------------------------
  interface LifecycleRecord {
    pending: number;
  }
  var lifecycleRecords = new WeakMap<object, LifecycleRecord>();
  var pendingCount = 0;
  var waitFailed = false;

  function trackWaitUntil(self: object, f: unknown): void {
    var found = lifecycleRecords.get(self);
    if (found === undefined) {
      lifecycleRecords.set(self, { pending: 0 });
      found = lifecycleRecords.get(self)!;
    }
    found.pending += 1;
    pendingCount += 1;
    var record = found;
    var settle = function (): void {
      if (record.pending > 0) record.pending -= 1;
      if (pendingCount > 0) pendingCount -= 1;
    };
    var reject = function (): void {
      waitFailed = true;
      settle();
    };
    Promise.resolve(f as PromiseLike<unknown>).then(settle, reject);
  }
  function ExtendableEvent() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ExtendableEvent', ExtendableEvent, eventCtor);
  defineMethod(
    ExtendableEvent.prototype,
    'waitUntil',
    function waitUntil(this: object, f: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'waitUntil' on 'ExtendableEvent': 1 argument required.",
        );
      }
      var found = lifecycleRecords.get(this);
      if (found === undefined) {
        throw new TypeError(
          "Failed to execute 'waitUntil' on 'ExtendableEvent': Illegal invocation.",
        );
      }
      trackWaitUntil(this, f);
    },
  );
  // ---- ExtendableMessageEvent ----------------------------------------------
  var messageEventCtor = (globalThis as { MessageEvent?: Function }).MessageEvent;
  function isMessagePortValue(value: unknown): boolean {
    var portCtor = (globalThis as { MessagePort?: Function }).MessagePort;
    if (typeof portCtor !== 'function' || value === null || typeof value !== 'object') return false;
    try {
      return value instanceof (portCtor as unknown as new (...args: unknown[]) => unknown);
    } catch (error) {
      return false;
    }
  }
  function ExtendableMessageEvent(this: object, type: unknown, init?: unknown): void {
    if (!(this instanceof ExtendableMessageEvent)) {
      throw new TypeError(
        "Failed to construct 'ExtendableMessageEvent': constructor requires 'new'.",
      );
    }
    if (arguments.length < 1) {
      throw new TypeError("Failed to construct 'ExtendableMessageEvent': 1 argument required.");
    }
    var dict: Record<string, unknown> =
      init === undefined || init === null ? {} : (init as Record<string, unknown>);
    if (typeof dict !== 'object' && typeof dict !== 'function') {
      throw new TypeError("Failed to construct 'ExtendableMessageEvent': invalid initializer.");
    }
    var dataValue = dict['data'] === undefined ? null : dict['data'];
    var originValue = dict['origin'] === undefined ? '' : String(dict['origin']);
    var lastEventIdValue = dict['lastEventId'] === undefined ? '' : String(dict['lastEventId']);
    var rawSource = dict['source'] === undefined ? null : dict['source'];
    if (rawSource !== null) {
      var sourceOk = isMessagePortValue(rawSource) || rawSource === selfWorker;
      if (!sourceOk && typeof rawSource === 'object') {
        var ctorName = tryConstructorName(rawSource);
        sourceOk =
          ctorName === 'WindowClient' ||
          ctorName === 'Client' ||
          ctorName === 'ServiceWorker' ||
          ctorName === 'MessagePort';
      }
      if (!sourceOk) {
        throw new TypeError("Failed to construct 'ExtendableMessageEvent': invalid source.");
      }
    }
    var portsValue = dict['ports'];
    var portsList: unknown[] = [];
    if (portsValue !== undefined) {
      if (
        portsValue === null ||
        (typeof portsValue !== 'object' && typeof portsValue !== 'function')
      ) {
        throw new TypeError("Failed to construct 'ExtendableMessageEvent': invalid ports.");
      }
      var iterator = (portsValue as { [Symbol.iterator]?: unknown })[Symbol.iterator];
      if (typeof iterator !== 'function') {
        throw new TypeError("Failed to construct 'ExtendableMessageEvent': invalid ports.");
      }
      var iteratorResult = (iterator as () => Iterator<unknown>).call(portsValue);
      var next: IteratorResult<unknown>;
      while (!(next = iteratorResult.next()).done) {
        if (!isMessagePortValue(next.value)) {
          throw new TypeError("Failed to construct 'ExtendableMessageEvent': invalid ports.");
        }
        portsList.push(next.value);
      }
    }
    var normalized = {
      bubbles: dict['bubbles'] === true,
      cancelable: dict['cancelable'] === true,
      data: dataValue,
      origin: originValue,
      lastEventId: lastEventIdValue,
      source: rawSource,
      ports: portsList,
    };
    if (typeof messageEventCtor === 'function') {
      messageEventCtor.call(this, type, normalized);
    }
  }
  function tryConstructorName(value: unknown): string {
    try {
      var proto = Object.getPrototypeOf(value as object);
      var ctor = proto && (proto as { constructor?: { name?: unknown } }).constructor;
      return ctor && typeof ctor.name === 'string' ? ctor.name : '';
    } catch (error) {
      return '';
    }
  }
  if (typeof messageEventCtor === 'function') {
    var extendableMessageProto = Object.create(
      (messageEventCtor as { prototype: object }).prototype,
    );
    Object.defineProperty(ExtendableMessageEvent, 'prototype', {
      value: extendableMessageProto,
      writable: false,
    });
    Object.defineProperty(extendableMessageProto, 'constructor', {
      value: ExtendableMessageEvent,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(extendableMessageProto, Symbol.toStringTag, {
      value: 'ExtendableMessageEvent',
      configurable: true,
    });
    Object.defineProperty(globalThis, 'ExtendableMessageEvent', {
      value: ExtendableMessageEvent,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
  Object.defineProperty(globalThis, '__zipSwAdaptMessage', {
    value: function (event: object): void {
      if (lifecycleRecords.has(event) || Object.prototype.hasOwnProperty.call(event, 'waitUntil')) {
        return;
      }
      if (
        typeof messageEventCtor === 'function' &&
        (event as { type?: unknown }).type === 'message' &&
        !(
          event instanceof
          (ExtendableMessageEvent as unknown as new (...args: unknown[]) => unknown)
        )
      ) {
        Object.setPrototypeOf(event, ExtendableMessageEvent.prototype);
        var messageEvent = event as unknown as {
          origin?: unknown;
          source?: unknown;
        };
        if (typeof messageEvent.origin === 'string' && messageEvent.origin === '') {
          var sourceValue = messageEvent.source as { url?: unknown } | null | undefined;
          var sourceUrl =
            sourceValue !== null && sourceValue !== undefined && typeof sourceValue.url === 'string'
              ? sourceValue.url
              : '';
          var originValue = '';
          if (sourceUrl !== '') {
            try {
              originValue = new URL(sourceUrl).origin;
            } catch (error) {}
          }
          if (originValue === '' && scope !== '') {
            try {
              originValue = new URL(scope).origin;
            } catch (error) {}
          }
          Object.defineProperty(event, 'origin', {
            value: originValue,
            writable: false,
            enumerable: true,
            configurable: true,
          });
        }
        if (
          messageEvent.source !== null &&
          messageEvent.source !== undefined &&
          typeof messageEvent.source === 'object' &&
          tryConstructorName(messageEvent.source) !== 'WindowClient' &&
          tryConstructorName(messageEvent.source) !== 'ServiceWorker' &&
          !isMessagePortValue(messageEvent.source)
        ) {
          var rawSource = messageEvent.source as Record<string, unknown>;
          if (typeof rawSource['postMessage'] === 'function') {
            var wrappedClient = Object.create(windowClientProto) as Record<string, unknown>;
            var keys = [
              'id',
              'url',
              'type',
              'frameType',
              'visibilityState',
              'focused',
              'postMessage',
            ];
            for (var keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
              var key = keys[keyIndex]!;
              if (key in rawSource) {
                Object.defineProperty(wrappedClient, key, {
                  value: rawSource[key],
                  writable: false,
                  enumerable: true,
                  configurable: true,
                });
              }
            }
            Object.defineProperty(event, 'source', {
              value: wrappedClient,
              writable: false,
              enumerable: true,
              configurable: true,
            });
          }
        }
      }
      Object.defineProperty(event, 'waitUntil', {
        value: function (this: object, f: unknown) {
          if (arguments.length < 1) {
            throw new TypeError(
              "Failed to execute 'waitUntil' on 'ExtendableEvent': 1 argument required.",
            );
          }
          trackWaitUntil(event, f);
        },
        writable: true,
        enumerable: true,
        configurable: true,
      });
      lifecycleRecords.set(event, { pending: 0 });
    },
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function InstallEvent() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('InstallEvent', InstallEvent, ExtendableEvent);
  defineMethod(
    InstallEvent.prototype,
    'addRoutes',
    function addRoutes(this: object, rules: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'addRoutes' on 'InstallEvent': 1 argument required.",
        );
      }
      void rules;
      return Promise.resolve(undefined);
    },
  );

  function makeLifecycleEvent(kind: string): object {
    var event = internal!.newEvent(kind) as object;
    var proto = kind === 'install' ? InstallEvent.prototype : ExtendableEvent.prototype;
    Object.setPrototypeOf(event, proto);
    lifecycleRecords.set(event, { pending: 0 });
    return event;
  }

  // ---- Clients -------------------------------------------------------------
  function Client() {
    throw new TypeError('Illegal constructor');
  }
  var clientProto = installInterface('Client', Client, null);
  defineGetter(clientProto, 'url', function () {
    return '';
  });
  defineGetter(clientProto, 'frameType', function () {
    return 'none';
  });
  defineGetter(clientProto, 'id', function () {
    return '';
  });
  defineGetter(clientProto, 'type', function () {
    return 'window';
  });

  function WindowClient() {
    throw new TypeError('Illegal constructor');
  }
  var windowClientProto = installInterface('WindowClient', WindowClient, Client);
  defineGetter(windowClientProto, 'visibilityState', function () {
    return 'visible';
  });
  defineGetter(windowClientProto, 'focused', function () {
    return false;
  });
  defineGetter(windowClientProto, 'ancestorOrigins', function () {
    return [];
  });

  function Clients() {
    throw new TypeError('Illegal constructor');
  }
  var clientsProto = installInterface('Clients', Clients, null);
  defineMethod(clientsProto, 'get', function get(id: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'get' on 'Clients': 1 argument required.");
    }
    return Promise.resolve(internal!.getClient(id));
  });
  defineMethod(
    clientsProto,
    'matchAll',
    function matchAll(options: unknown) {
      var includeUncontrolled = false;
      if (options !== undefined && options !== null && typeof options === 'object') {
        includeUncontrolled =
          (options as { includeUncontrolled?: unknown }).includeUncontrolled === true;
      }
      return Promise.resolve(internal!.matchAllClients(includeUncontrolled));
    },
    0,
  );
  defineMethod(clientsProto, 'openWindow', function openWindow(url: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'openWindow' on 'Clients': 1 argument required.");
    }
    void url;
    return Promise.resolve(null);
  });
  defineMethod(clientsProto, 'claim', function claim() {
    return internal!.clientsClaim();
  });
  var clients = Object.create(clientsProto) as object;

  // ---- ServiceWorkerGlobalScope --------------------------------------------
  var data = internal.workerData();
  var scope = String(host.__zipSwScope || '');
  var scriptURL = String(host.__zipWorkerUrl || '');
  var selfWorker = data !== null ? internal.workerWrapper(data) : null;
  var registration =
    data !== null
      ? internal.registrationWrapper((data as unknown as { record: RegistrationDataLike }).record)
      : null;
  var handlers = new WeakMap<object, unknown>();

  function ServiceWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  var swProto = installInterface('ServiceWorkerGlobalScope', ServiceWorkerGlobalScope, workerScope);
  function globalGetter(name: string, get: () => unknown): void {
    if (get.name !== 'get ' + name) {
      Object.defineProperty(get, 'name', { value: 'get ' + name, configurable: true });
    }
    Object.defineProperty(globalThis, name, {
      get: get,
      enumerable: true,
      configurable: true,
    });
  }
  globalGetter('clients', function () {
    return clients;
  });
  globalGetter('registration', function () {
    return registration;
  });
  globalGetter('serviceWorker', function () {
    return selfWorker;
  });
  defineMethod(swProto, 'skipWaiting', function skipWaiting() {
    if (data === null) return Promise.resolve(undefined);
    return internal!.skipWaiting(data);
  });
  function installGlobalHandler(name: string): void {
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
            globalThis.removeEventListener(type, previous as EventListener);
          } catch (error) {}
        }
        if (typeof value === 'function') {
          handlers.set(globalThis as object, value);
          try {
            globalThis.addEventListener(type, value as EventListener);
          } catch (error) {}
        } else {
          handlers.set(globalThis as object, null);
        }
      },
      enumerable: true,
      configurable: true,
    });
  }
  defineHandler(swProto, handlers, 'oninstall');
  defineHandler(swProto, handlers, 'onactivate');
  defineHandler(swProto, handlers, 'onfetch');
  defineHandler(swProto, handlers, 'onmessage');
  defineHandler(swProto, handlers, 'onmessageerror');
  installGlobalHandler('oninstall');
  installGlobalHandler('onactivate');
  installGlobalHandler('onfetch');
  installGlobalHandler('onmessage');
  installGlobalHandler('onmessageerror');
  Object.setPrototypeOf(globalThis, swProto);
  try {
    delete (globalThis as { close?: unknown }).close;
    delete (workerScope as unknown as { close?: unknown }).close;
  } catch (error) {}

  function dispatchLocal(type: string, event: Event): void {
    var target = globalThis as unknown as {
      dispatchEvent?: (event: Event) => boolean;
    };
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    void type;
  }

  var dispatchLifecycle = function (kind: string): void {
    if (kind === 'install' || kind === 'activate') {
      var event = makeLifecycleEvent(kind);
      dispatchLocal(kind, event as unknown as Event);
      return;
    }
  };
  var pendingReporter = function (): number {
    if (waitFailed) return -1;
    return pendingCount;
  };
  Object.defineProperty(globalThis, '__zipSwDispatchLifecycle', {
    value: dispatchLifecycle,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(globalThis, '__zipSwPendingCount', {
    value: pendingReporter,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  void scope;
  void scriptURL;
})();
