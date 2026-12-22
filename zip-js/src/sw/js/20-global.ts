// ServiceWorkerGlobalScope for a service worker realm: the global prototype,
// lifecycle event dispatch, ExtendableEvent.waitUntil bookkeeping and the
// clients/registration/serviceWorker surfaces.

import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface SwInternal {
    makeWorkerPair: (
      scope: string,
      scriptURL: string,
    ) => {
      worker: object;
      registration: object;
    };
    workerTransition: (worker: object, state: string, kind: string) => void;
    newEvent: (type: string) => Event;
  }
  interface SwHost {
    __zipWorkerService?: boolean;
    __zipWorkerUrl?: string;
    __zipSwScope?: string;
    __zipSwInternal?: SwInternal;
  }

  var host = zipHost as unknown as SwHost;
  if (host.__zipWorkerService !== true) return;
  var internal = host.__zipSwInternal;
  var workerScope = (globalThis as { WorkerGlobalScope?: { prototype: object } }).WorkerGlobalScope;
  if (internal === undefined || workerScope === undefined) return;
  var eventCtor = globalThis.Event as unknown as { prototype: object };
  var eventProto = eventCtor.prototype;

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
    Object.defineProperty(proto, name, {
      get: function (this: object) {
        var handler = handlers.get(this);
        return handler === undefined ? null : handler;
      },
      set: function (this: object, value: unknown) {
        handlers.set(this, typeof value === 'function' ? value : null);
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
      var record = found;
      record.pending += 1;
      pendingCount += 1;
      var settle = function (): void {
        if (record.pending > 0) record.pending -= 1;
        if (pendingCount > 0) pendingCount -= 1;
      };
      Promise.resolve(f as PromiseLike<unknown>).then(settle, settle);
    },
  );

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
    void id;
    return Promise.resolve(undefined);
  });
  defineMethod(
    clientsProto,
    'matchAll',
    function matchAll(options: unknown) {
      void options;
      return Promise.resolve([]);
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
    return Promise.resolve(undefined);
  });
  var clients = Object.create(clientsProto) as object;

  // ---- ServiceWorkerGlobalScope --------------------------------------------
  var scope = String(host.__zipSwScope || '');
  var scriptURL = String(host.__zipWorkerUrl || '');
  var pair = internal.makeWorkerPair(scope, scriptURL);
  var selfWorker = pair.worker;
  var registration = pair.registration;
  var handlers = new WeakMap<object, unknown>();

  function ServiceWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  var swProto = installInterface(
    'ServiceWorkerGlobalScope',
    ServiceWorkerGlobalScope,
    (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope,
  );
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
    return Promise.resolve(undefined);
  });
  defineHandler(swProto, handlers, 'oninstall');
  defineHandler(swProto, handlers, 'onactivate');
  defineHandler(swProto, handlers, 'onfetch');
  defineHandler(swProto, handlers, 'onmessage');
  defineHandler(swProto, handlers, 'onmessageerror');
  Object.setPrototypeOf(globalThis, swProto);

  function dispatchLocal(type: string, event: Event): void {
    var target = globalThis as unknown as {
      dispatchEvent?: (event: Event) => boolean;
      [key: string]: unknown;
    };
    if (typeof target.dispatchEvent === 'function') target.dispatchEvent(event);
    var handler = target['on' + type];
    if (typeof handler === 'function') {
      (handler as (this: object, event: Event) => unknown).call(globalThis, event);
    }
  }

  var dispatchLifecycle = function (kind: string): void {
    if (kind === 'install' || kind === 'activate') {
      var state = kind === 'install' ? 'installing' : 'activating';
      internal!.workerTransition(selfWorker, state, kind);
      var event = makeLifecycleEvent(kind);
      dispatchLocal(kind, event as unknown as Event);
      return;
    }
    if (kind === 'installed') {
      internal!.workerTransition(selfWorker, 'installed', 'installed');
    } else if (kind === 'activated') {
      internal!.workerTransition(selfWorker, 'activated', 'activated');
    }
  };
  var pendingReporter = function (): number {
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
})();
