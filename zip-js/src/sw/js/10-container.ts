// Service worker interfaces of a window or worker realm, and the shared
// registry of service worker registrations.
//
// One registry object is shared by every realm of the page (the page, its
// frames and its workers): it holds plain data for registrations, worker
// records, lifecycle state and the per-realm hook table. Each realm creates its
// own wrapper objects for ServiceWorker and ServiceWorkerRegistration on demand
// and pushes a hook object so state changes reach the matching wrapper in that
// realm. The lifecycle state machine is driven by the realm that started the
// registration, and every realm sees the same data.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import {
  checkTransferPort,
  commitTransferPorts,
  isTransferablePlatformObject,
  prepareCloneMessage,
  restoreFileLists,
} from '../../worker/js/transfer';

(function () {
  'use strict';

  interface PreloadState {
    enabled: boolean;
    headerValue: string;
  }
  interface WorkerData {
    key: number;
    realmId: number;
    scriptURL: string;
    state: string;
    scope: string;
    skipWaiting: boolean;
    record: RegistrationData;
    skipWaiters: Array<() => void>;
    pendingSend?: number;
  }
  interface RegistrationData {
    scope: string;
    scriptURL: string;
    updateViaCache: string;
    installing: WorkerData | null;
    waiting: WorkerData | null;
    active: WorkerData | null;
    preloadState: PreloadState;
    unregistered: boolean;
    hadActive: boolean;
  }
  interface RealmHook {
    isDocument: boolean;
    documentUrl: string;
    clientMessage: (message: unknown, ports: unknown[], senderKey?: number) => void;
    workerState: (data: WorkerData, oldState: string) => void;
    updateFound: (record: RegistrationData) => void;
    registrationActivated: (record: RegistrationData, data: WorkerData) => void;
    readyActive: (record: RegistrationData, data: WorkerData) => void;
    claim: (data: WorkerData, record: RegistrationData) => void;
    controllerSwap: (record: RegistrationData, previous: WorkerData, next: WorkerData) => void;
  }
  interface RegistryData {
    records: Record<string, RegistrationData>;
    scopes: string[];
    workers: Record<string, WorkerData>;
    realmKeys: Record<string, number>;
    nextKey: number;
    nextClient: number;
    realms: RealmHook[];
    clientHooks: Record<string, RealmHook>;
    postToWorker?: (
      id: number,
      data: unknown,
      transfer: unknown,
      ports: unknown[],
      client: number,
    ) => void;
    scheduleTask?: (callback: () => void, delay: number) => unknown;
  }
  interface SwHost {
    __zipSwRegistry?: RegistryData;
    __zipSwCreate?: (
      url: string,
      pageHref: string,
      scopeHref: string,
      key: number,
      topLevel: boolean,
    ) => number;
    __zipWorkerTopLevel?: boolean;
    __zipSwDispatch?: (id: number, kind: string) => boolean;
    __zipSwPending?: (id: number) => number;
    __zipSwAllowedScope?: (url: string, referrer: string) => string | null;
    __zipWorkerPostToWorker?: (
      id: number,
      data: unknown,
      transfer: unknown,
      ports: unknown[],
      client: number,
    ) => void;
    __zipWorkerService?: boolean;
    __zipWorkerUrl?: string;
    __zipSwScope?: string;
    __zipSwWorkerId?: number;
    __zipSwWorkerKey?: number;
  }

  var host = zipHost as unknown as SwHost;
  var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';
  var isServiceWorker = host.__zipWorkerService === true;
  var eventTargetCtor = globalThis.EventTarget as unknown as { prototype: object };
  var eventCtor = globalThis.Event as unknown as new (type: string) => Event;

  var hostPostToWorker =
    typeof host.__zipWorkerPostToWorker === 'function' ? host.__zipWorkerPostToWorker : undefined;
  var registry = host.__zipSwRegistry as RegistryData | undefined;
  var dbgPage = (globalThis as unknown as { __zipSwRegistry?: Record<string, unknown> })
    .__zipSwRegistry;
  if (registry === undefined || registry === null) {
    registry = {
      records: {},
      scopes: [],
      workers: {},
      realmKeys: {},
      nextKey: 1,
      nextClient: 1,
      realms: [],
      clientHooks: {},
    } as RegistryData;
    host.__zipSwRegistry = registry;
  }
  if (registry.records === undefined) registry.records = {};
  if (registry.scopes === undefined) registry.scopes = [];
  if (registry.workers === undefined) registry.workers = {};
  if (registry.realmKeys === undefined) registry.realmKeys = {};
  if (registry.realms === undefined) registry.realms = [];
  if (registry.clientHooks === undefined) registry.clientHooks = {};
  if (typeof registry.nextKey !== 'number') registry.nextKey = 1;
  if (typeof registry.nextClient !== 'number') registry.nextClient = 1;
  if (hostPostToWorker !== undefined) registry.postToWorker = hostPostToWorker;
  if (
    registry.scheduleTask === undefined &&
    hasDocument === true &&
    (globalThis as { top?: unknown }).top === globalThis &&
    typeof globalThis.setTimeout === 'function'
  ) {
    registry.scheduleTask = globalThis.setTimeout.bind(globalThis) as (
      callback: () => void,
      delay: number,
    ) => unknown;
  }

  var myClientId = registry.nextClient++;
  function transferArrayBuffers(transfer: unknown): unknown[] {
    var result: unknown[] = [];
    if (transfer === undefined || transfer === null || typeof transfer !== 'object') return result;
    var options = transfer as { transfer?: unknown; length?: unknown };
    if (typeof options.length !== 'number' && options.transfer !== undefined) {
      transfer = options.transfer;
      if (transfer === undefined || transfer === null || typeof transfer !== 'object') {
        return result;
      }
    }
    var list = transfer as { length?: number; [index: number]: unknown };
    var length = typeof list.length === 'number' ? list.length : 0;
    for (var index = 0; index < length; index += 1) {
      var item = list[index];
      if (item instanceof ArrayBuffer) result.push(item);
    }
    return result;
  }
  function cloneClientValue(
    value: unknown,
    seen: Map<object, unknown>,
    transfers: unknown[],
    detach: unknown[],
  ): unknown {
    if (value === null || typeof value !== 'object') return value;
    var key = value as object;
    var existing = seen.get(key);
    if (existing !== undefined) return existing;
    if (value instanceof ArrayBuffer) {
      if (transfers.indexOf(value) >= 0) detach.push(value);
      var bufferCopy = value.slice(0);
      seen.set(key, bufferCopy);
      return bufferCopy;
    }
    if (ArrayBuffer.isView(value)) {
      var view = value as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      var copiedBuffer = cloneClientValue(view.buffer, seen, transfers, detach) as ArrayBuffer;
      var clonedView: unknown;
      if (Object.prototype.toString.call(value) === '[object DataView]') {
        clonedView = new DataView(copiedBuffer, view.byteOffset, view.byteLength);
      } else {
        var viewCtor = (
          value as { constructor: new (b: ArrayBuffer, o: number, l: number) => unknown }
        ).constructor;
        var viewLength = (value as { length?: number }).length;
        clonedView = new viewCtor(copiedBuffer, view.byteOffset, viewLength as number);
      }
      seen.set(key, clonedView);
      return clonedView;
    }
    if (Array.isArray(value)) {
      var copy: unknown[] = [];
      seen.set(key, copy);
      for (var index = 0; index < value.length; index += 1) {
        if (index in value) copy[index] = cloneClientValue(value[index], seen, transfers, detach);
      }
      return copy;
    }
    var proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    var plain: Record<string, unknown> = {};
    seen.set(key, plain);
    var keys = Object.keys(value as Record<string, unknown>);
    for (var keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
      var name = keys[keyIndex]!;
      plain[name] = cloneClientValue(
        (value as Record<string, unknown>)[name],
        seen,
        transfers,
        detach,
      );
    }
    return plain;
  }
  function deliverToClient(
    hook: RealmHook,
    message: unknown,
    transferOptions: unknown,
    senderKey: number | undefined,
  ): void {
    var ports = collectPorts(transferOptions);
    var transfers = transferArrayBuffers(transferOptions);
    var detach: unknown[] = [];
    var cloned = cloneClientValue(message, new Map<object, unknown>(), transfers, detach);
    var outgoing = ports.length > 0 ? prepareCloneMessage(cloned, ports) : cloned;
    hook.clientMessage(outgoing, ports, senderKey);
    var detachBuffer = (host as unknown as { __zipDetachBuffer?: (b: unknown) => void })
      .__zipDetachBuffer;
    if (typeof detachBuffer === 'function') {
      for (var index = 0; index < detach.length; index += 1) detachBuffer(detach[index]);
    }
    commitTransferPorts(ports);
  }
  function clientSourceFor(clientId: number): object {
    var id = String(clientId);
    var sender = isServiceWorker ? currentWorkerData() : null;
    var hook = registry!.clientHooks[id];
    var cast = hook as unknown as {
      clientUrl?: () => string;
      clientFrameType?: () => string;
    };
    var url = hook !== undefined && typeof cast.clientUrl === 'function' ? cast.clientUrl() : '';
    var frameType =
      hook !== undefined && typeof cast.clientFrameType === 'function'
        ? cast.clientFrameType()
        : 'nested';
    return {
      id: id,
      url: url,
      type: 'window',
      frameType: frameType,
      visibilityState: 'visible',
      focused: frameType === 'top-level',
      postMessage: function (message: unknown, transferOptions?: unknown) {
        var target = registry!.clientHooks[id];
        if (target === undefined || typeof target.clientMessage !== 'function') return;
        deliverToClient(target, message, transferOptions, sender === null ? undefined : sender.key);
      },
    };
  }
  (globalThis as unknown as Record<string, unknown>)['__zipSwClientSource'] = clientSourceFor;
  function newEvent(type: string): Event {
    return new eventCtor(type);
  }
  function fire(target: object, type: string): void {
    var targetRecord = target as unknown as {
      dispatchEvent?: (event: Event) => boolean;
      [key: string]: unknown;
    };
    var event = newEvent(type);
    if (typeof targetRecord.dispatchEvent === 'function') {
      try {
        targetRecord.dispatchEvent(event);
      } catch (error) {}
    }
    var handler = targetRecord['on' + type];
    if (typeof handler === 'function') {
      try {
        (handler as (this: object, event: Event) => unknown).call(target, event);
      } catch (error) {}
    }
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
  function defineHandler(
    proto: object,
    handlers: WeakMap<object, unknown>,
    name: string,
    valid: (target: object) => boolean,
  ): void {
    Object.defineProperty(proto, name, {
      get: Object.defineProperty(
        function (this: object) {
          if (!valid(this)) throw new TypeError('Illegal invocation');
          var handler = handlers.get(this);
          return handler === undefined ? null : handler;
        },
        'name',
        { value: 'get ' + name, configurable: true },
      ),
      set: Object.defineProperty(
        function (this: object, value: unknown) {
          if (!valid(this)) throw new TypeError('Illegal invocation');
          handlers.set(this, typeof value === 'function' ? value : null);
        },
        'name',
        { value: 'set ' + name, configurable: true },
      ),
      enumerable: true,
      configurable: true,
    });
  }
  function requireArgument(value: unknown, count: number, name: string): void {
    if (count < 1 || value === undefined) {
      throw new TypeError(
        "Failed to execute '" + name + "': 1 argument required, but only " + count + ' present.',
      );
    }
  }

  // ---- shared registry helpers --------------------------------------------
  function baseHref(): string {
    var doc = (globalThis as { document?: { baseURI?: string } }).document;
    if (
      doc !== undefined &&
      doc !== null &&
      typeof doc.baseURI === 'string' &&
      doc.baseURI !== ''
    ) {
      return doc.baseURI;
    }
    var locationObject = (globalThis as { location?: { href?: string } }).location;
    if (locationObject !== undefined && typeof locationObject.href === 'string') {
      return locationObject.href;
    }
    return '';
  }
  function withoutFragment(href: string): string {
    var hash = href.indexOf('#');
    return hash === -1 ? href : href.slice(0, hash);
  }
  function originOf(href: string): string {
    try {
      return new URL(href).origin;
    } catch (error) {
      return '';
    }
  }
  function inScope(url: string, scope: string): boolean {
    return url === scope || url.indexOf(scope) === 0;
  }
  function realmTopLevel(): boolean {
    var topObject = (globalThis as { top?: unknown }).top;
    if (topObject === undefined) return host.__zipWorkerTopLevel === true;
    return topObject === globalThis;
  }
  function currentRealmId(): number {
    return Number(host.__zipSwWorkerId) || 0;
  }
  function dispatchLifecycle(id: number, kind: string): boolean {
    if (id <= 0 || typeof host.__zipSwDispatch !== 'function') return false;
    try {
      return host.__zipSwDispatch(id, kind) === true;
    } catch (error) {
      return false;
    }
  }
  function pendingCount(id: number): number {
    if (typeof host.__zipSwPending !== 'function') return 0;
    try {
      var value = Number(host.__zipSwPending(id));
      if (!Number.isFinite(value)) return 0;
      if (value < 0) return -1;
      return value > 0 ? value : 0;
    } catch (error) {
      return 0;
    }
  }
  function waitPending(id: number, done: () => void, failed?: () => void): void {
    var deadline = Date.now() + 10000;
    function step(): void {
      var pending = pendingCount(id);
      if (pending < 0) {
        if (failed !== undefined) failed();
        else done();
        return;
      }
      if (pending <= 0 || Date.now() > deadline) {
        done();
        return;
      }
      setTimeout(step, 0);
    }
    setTimeout(step, 0);
  }
  function forEachRealm(call: (hook: RealmHook) => void): void {
    var realms = registry!.realms.slice();
    for (var index = 0; index < realms.length; index++) {
      try {
        call(realms[index]!);
      } catch (error) {}
    }
  }
  function workerByRealm(realmId: number): WorkerData | null {
    var key = registry!.realmKeys[String(realmId)];
    if (key === undefined) return null;
    return registry!.workers[String(key)] ?? null;
  }
  function setWorkerState(data: WorkerData, state: string): void {
    var old = data.state;
    if (old === state) return;
    data.state = state;
    forEachRealm(function (hook) {
      hook.workerState(data, old);
    });
  }
  function removeRecord(record: RegistrationData): void {
    if (registry!.records[record.scope] === record) {
      delete registry!.records[record.scope];
    }
    var at = registry!.scopes.indexOf(record.scope);
    if (at >= 0) registry!.scopes.splice(at, 1);
  }

  // ---- worker wrappers -----------------------------------------------------
  var workerWrappers = new WeakMap<WorkerData, object>();
  var workerByWrapper = new WeakMap<object, WorkerData>();
  var workerHandlers = new WeakMap<object, unknown>();

  function createServiceWorker(data: WorkerData): object {
    var cached = workerWrappers.get(data);
    if (cached !== undefined) return cached;
    var worker = Object.create(ServiceWorker.prototype) as object;
    workerWrappers.set(data, worker);
    workerByWrapper.set(worker, data);
    return worker;
  }
  function workerWrapperOf(data: WorkerData | null): object | null {
    if (data === null || data === undefined) return null;
    return createServiceWorker(data);
  }
  function dataOfWorker(worker: object): WorkerData {
    var data = workerByWrapper.get(worker);
    if (data === undefined) throw new TypeError('Illegal invocation');
    return data;
  }
  function ServiceWorker() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorker', ServiceWorker, eventTargetCtor);
  defineGetter(ServiceWorker.prototype, 'scriptURL', function (this: object) {
    return dataOfWorker(this).scriptURL;
  });
  defineGetter(ServiceWorker.prototype, 'state', function (this: object) {
    return dataOfWorker(this).state;
  });
  function collectPorts(transfer: unknown): unknown[] {
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var options = transfer as { transfer?: unknown; length?: unknown };
    if (typeof options.length !== 'number' && options.transfer !== undefined) {
      transfer = options.transfer;
      if (transfer === undefined || transfer === null) return [];
      if (typeof transfer !== 'object') {
        throw new TypeError('The transfer list is not a sequence.');
      }
    }
    var list = transfer as { length?: unknown; [index: number]: unknown };
    var length = typeof list.length === 'number' ? list.length : NaN;
    if (!Number.isFinite(length) || length < 0) {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var ports: unknown[] = [];
    for (var index = 0; index < length; index += 1) {
      var item = list[index];
      if (item === null || item === undefined) {
        throw new TypeError('The transfer list has a null entry.');
      }
      if (isTransferablePlatformObject(item)) {
        checkTransferPort(item);
        ports.push(item);
        continue;
      }
      if (
        typeof globalThis.ArrayBuffer === 'function' &&
        (item instanceof globalThis.ArrayBuffer || globalThis.ArrayBuffer.isView(item))
      ) {
        continue;
      }
      throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
    }
    return ports;
  }
  defineMethod(
    ServiceWorker.prototype,
    'postMessage',
    function postMessage(this: object, message: unknown, transferOptions: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'postMessage' on 'ServiceWorker': 1 argument required, but only 0 present.",
        );
      }
      var data = dataOfWorker(this);
      var ports = collectPorts(arguments.length > 1 ? transferOptions : undefined);
      var transferBuffers = transferArrayBuffers(transferOptions);
      if (data.state === 'redundant') {
        commitTransferPorts(ports);
        return;
      }
      var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
      if (data.realmId > 0 && registry!.postToWorker !== undefined) {
        var sendTo = registry!.postToWorker;
        if (data.state === 'installing' && registry!.scheduleTask !== undefined) {
          var targetId = data.realmId;
          var targetTransfer = transferBuffers;
          var targetPorts = ports;
          var sendDelay = data.pendingSend === undefined ? 0 : data.pendingSend;
          data.pendingSend = sendDelay + 1;
          registry!.scheduleTask(function () {
            sendTo(targetId, outgoing, targetTransfer, targetPorts, myClientId);
          }, sendDelay);
        } else {
          sendTo(data.realmId, outgoing, transferBuffers, ports, myClientId);
        }
      }
      commitTransferPorts(ports);
    },
    1,
  );
  defineHandler(
    ServiceWorker.prototype,
    workerHandlers,
    'onstatechange',
    function (target: object) {
      return workerByWrapper.has(target);
    },
  );

  // ---- NavigationPreloadManager -------------------------------------------
  var preloadRecords = new WeakMap<object, PreloadState>();

  function createPreload(state: PreloadState): object {
    var manager = Object.create(NavigationPreloadManager.prototype) as object;
    preloadRecords.set(manager, state);
    return manager;
  }
  function NavigationPreloadManager() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('NavigationPreloadManager', NavigationPreloadManager, null);
  function preloadStateOf(manager: object): PreloadState | null {
    return preloadRecords.get(manager) ?? null;
  }
  defineMethod(NavigationPreloadManager.prototype, 'enable', function enable(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    state.enabled = true;
    return Promise.resolve(undefined);
  });
  defineMethod(NavigationPreloadManager.prototype, 'disable', function disable(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    state.enabled = false;
    state.headerValue = '';
    return Promise.resolve(undefined);
  });
  defineMethod(
    NavigationPreloadManager.prototype,
    'setHeaderValue',
    function setHeaderValue(this: object, value: unknown) {
      var state = preloadStateOf(this);
      if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (arguments.length < 1) {
        return Promise.reject(
          new TypeError("Failed to execute 'setHeaderValue': 1 argument required."),
        );
      }
      state.headerValue = String(value);
      return Promise.resolve(undefined);
    },
  );
  defineMethod(NavigationPreloadManager.prototype, 'getState', function getState(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    return Promise.resolve({ enabled: state.enabled, headerValue: state.headerValue });
  });

  // ---- ServiceWorkerRegistration ------------------------------------------
  var registrationWrappers = new WeakMap<RegistrationData, object>();
  var registrationByWrapper = new WeakMap<object, RegistrationData>();
  var registrationHandlers = new WeakMap<object, unknown>();

  var preloadByRegistration = new WeakMap<object, object>();

  function createRegistration(record: RegistrationData): object {
    var cached = registrationWrappers.get(record);
    if (cached !== undefined) return cached;
    var registration = Object.create(ServiceWorkerRegistration.prototype) as object;
    registrationWrappers.set(record, registration);
    registrationByWrapper.set(registration, record);
    Object.defineProperty(registration, '__zipRegistrationRecord', {
      value: record,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    return registration;
  }
  function registrationWrapperOf(record: RegistrationData | null): object | null {
    if (record === null || record === undefined) return null;
    return createRegistration(record);
  }
  function recordOfRegistration(registration: object): RegistrationData {
    var record = registrationByWrapper.get(registration);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record;
  }
  function ServiceWorkerRegistration() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerRegistration', ServiceWorkerRegistration, eventTargetCtor);
  defineGetter(ServiceWorkerRegistration.prototype, 'installing', function (this: object) {
    return workerWrapperOf(recordOfRegistration(this).installing);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'waiting', function (this: object) {
    return workerWrapperOf(recordOfRegistration(this).waiting);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'active', function (this: object) {
    return workerWrapperOf(recordOfRegistration(this).active);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'navigationPreload', function (this: object) {
    var record = recordOfRegistration(this);
    var existing = preloadByRegistration.get(this);
    if (existing !== undefined) return existing;
    var manager = createPreload(record.preloadState);
    preloadByRegistration.set(this, manager);
    return manager;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'scope', function (this: object) {
    return recordOfRegistration(this).scope;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'updateViaCache', function (this: object) {
    return recordOfRegistration(this).updateViaCache;
  });
  defineMethod(ServiceWorkerRegistration.prototype, 'update', function update(this: object) {
    var found = registrationByWrapper.get(this);
    if (found === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    if (found.unregistered) {
      return Promise.reject(
        new TypeError('Failed to update a ServiceWorker: the registration is unregistered'),
      );
    }
    if (typeof host.__zipSwCreate !== 'function' || found.scriptURL === '') {
      return Promise.resolve(this);
    }
    var self = this;
    return new Promise(function (resolve, reject) {
      try {
        beginUpdate(self, found, resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
  });
  defineMethod(
    ServiceWorkerRegistration.prototype,
    'unregister',
    function unregister(this: object) {
      var record = registrationByWrapper.get(this);
      if (record === undefined) return Promise.reject(new TypeError('Illegal invocation'));
      return Promise.resolve(unregisterRecord(record));
    },
  );
  defineHandler(
    ServiceWorkerRegistration.prototype,
    registrationHandlers,
    'onupdatefound',
    function (target: object) {
      return registrationByWrapper.has(target);
    },
  );

  // ---- lifecycle -----------------------------------------------------------
  var activationPolls = new WeakMap<RegistrationData, number>();

  function resolveSkipWaiters(data: WorkerData): void {
    var waiters = data.skipWaiters || [];
    data.skipWaiters = [];
    for (var index = 0; index < waiters.length; index++) {
      try {
        waiters[index]!();
      } catch (error) {}
    }
  }

  function activateWorker(record: RegistrationData, data: WorkerData): void {
    if (record.active === data) return;
    var previous = record.active;
    record.installing = null;
    if (record.waiting === data) record.waiting = null;
    record.active = data;
    record.hadActive = true;
    setWorkerState(data, 'activating');
    dispatchLifecycle(data.realmId, 'activate');
    resolveSkipWaiters(data);
    if (previous !== null && previous !== data) {
      forEachRealm(function (hook) {
        hook.controllerSwap(record, previous, data);
      });
    }
    waitPending(data.realmId, function () {
      if (record.active !== data) return;
      if (previous !== null && previous !== data) {
        setWorkerState(previous, 'redundant');
      }
      setWorkerState(data, 'activated');
      forEachRealm(function (hook) {
        hook.registrationActivated(record, data);
        hook.readyActive(record, data);
      });
    });
  }

  function activeHasPending(record: RegistrationData): boolean {
    var active = record.active;
    if (active === null) return false;
    if (active.realmId <= 0) return false;
    return pendingCount(active.realmId) > 0;
  }

  function scheduleActivationPoll(record: RegistrationData): void {
    if (activationPolls.has(record)) return;
    var deadline = Date.now() + 15000;
    function step(): void {
      activationPolls.delete(record);
      if (record.unregistered) return;
      var waiting = record.waiting;
      if (waiting === null || record.active === waiting) return;
      if (waiting.state !== 'installed') return;
      if (record.active === null) {
        activateWorker(record, waiting);
        return;
      }
      var blocked = false;
      forEachRealm(function (hook) {
        if (hook.isDocument && hook.hasControllee !== undefined) {
          if (
            (hook as unknown as { hasControllee: (s: string) => boolean }).hasControllee(
              record.scope,
            )
          ) {
            blocked = true;
          }
        }
      });
      if (!activeHasPending(record) && (waiting.skipWaiting || !blocked)) {
        activateWorker(record, waiting);
        return;
      }
      if (Date.now() > deadline) return;
      activationPolls.set(record, setTimeout(step, 10) as unknown as number);
    }
    activationPolls.set(record, setTimeout(step, 10) as unknown as number);
  }

  function finishInstall(record: RegistrationData, data: WorkerData): void {
    if (record.installing !== data || record.unregistered) {
      setWorkerState(data, 'redundant');
      return;
    }
    record.installing = null;
    if (record.active === null) {
      setWorkerState(data, 'installed');
      activateWorker(record, data);
      return;
    }
    if (record.waiting !== null && record.waiting !== data) {
      setWorkerState(record.waiting, 'redundant');
    }
    record.waiting = data;
    setWorkerState(data, 'installed');
    scheduleActivationPoll(record);
  }

  function startInstall(record: RegistrationData, data: WorkerData): void {
    setTimeout(function () {
      if (record.unregistered || record.installing !== data) {
        if (data.state !== 'redundant') setWorkerState(data, 'redundant');
        return;
      }
      forEachRealm(function (hook) {
        hook.updateFound(record);
      });
      dispatchLifecycle(data.realmId, 'install');
      waitPending(
        data.realmId,
        function () {
          finishInstall(record, data);
        },
        function () {
          if (record.installing === data) record.installing = null;
          if (record.active === null && record.waiting === null) removeRecord(record);
          setWorkerState(data, 'redundant');
        },
      );
    }, 0);
  }

  function createWorkerData(
    record: RegistrationData,
    scriptHref: string,
    scopeHref: string,
  ): WorkerData {
    var key = registry!.nextKey++;
    var data: WorkerData = {
      key: key,
      realmId: 0,
      scriptURL: scriptHref,
      state: 'installing',
      scope: scopeHref,
      skipWaiting: false,
      record: record,
      skipWaiters: [],
    };
    registry!.workers[String(key)] = data;
    return data;
  }

  function beginUpdate(
    registration: object,
    record: RegistrationData,
    resolve: (value: object) => void,
    reject: (reason: unknown) => void,
  ): void {
    if (typeof host.__zipSwCreate !== 'function') {
      reject(new TypeError('Failed to update a ServiceWorker: service workers unavailable'));
      return;
    }
    var data = createWorkerData(record, record.scriptURL, record.scope);
    if (record.installing !== null && record.installing !== data) {
      setWorkerState(record.installing, 'redundant');
    }
    record.installing = data;
    var pageHref = baseHref();
    var workerId = host.__zipSwCreate(
      record.scriptURL,
      pageHref,
      record.scope,
      data.key,
      realmTopLevel(),
    );
    if (typeof workerId !== 'number' || workerId <= 0) {
      if (record.installing === data) record.installing = null;
      delete registry!.workers[String(data.key)];
      if (workerId === -2) {
        reject(
          new DOMException(
            'Failed to update a ServiceWorker for scope ' + record.scope + ': bad MIME type',
            'SecurityError',
          ),
        );
      } else {
        reject(new TypeError('Failed to update a ServiceWorker for scope ' + record.scope));
      }
      return;
    }
    data.realmId = workerId;
    registry!.realmKeys[String(workerId)] = data.key;
    startInstall(record, data);
    resolve(registration);
  }

  function unregisterRecord(record: RegistrationData): boolean {
    if (record.unregistered) return false;
    if (registry!.records[record.scope] !== record) return false;
    record.unregistered = true;
    removeRecord(record);
    var installing = record.installing;
    var waiting = record.waiting;
    var active = record.active;
    var finish = function (): void {
      record.installing = null;
      record.waiting = null;
      record.active = null;
      if (waiting !== null && waiting !== active) {
        setWorkerState(waiting, 'redundant');
      }
      if (installing !== null && installing !== active) {
        setWorkerState(installing, 'redundant');
      }
      if (active !== null) setWorkerState(active, 'redundant');
    };
    if (active !== null && active.realmId > 0 && pendingCount(active.realmId) > 0) {
      waitPending(active.realmId, finish);
    } else {
      setTimeout(finish, 0);
    }
    return true;
  }

  function skipWaitingFor(data: WorkerData): Promise<undefined> {
    data.skipWaiting = true;
    var record = data.record;
    if (
      record !== undefined &&
      record !== null &&
      !record.unregistered &&
      record.waiting === data &&
      record.active !== null &&
      record.active !== data &&
      data.state === 'installed'
    ) {
      return new Promise(function (resolve) {
        if (data.skipWaiters === undefined) data.skipWaiters = [];
        data.skipWaiters.push(function () {
          resolve(undefined);
        });
        scheduleActivationPoll(record);
      });
    }
    return Promise.resolve(undefined);
  }

  function clientsClaim(): Promise<undefined> {
    var data = currentWorkerData();
    if (data === null) return Promise.resolve(undefined);
    var record = data.record;
    if (record === undefined || record === null)
      return Promise.reject(new DOMException('The worker is not active', 'InvalidStateError'));
    if (record.active !== data) {
      return Promise.reject(new DOMException('The worker is not active', 'InvalidStateError'));
    }
    forEachRealm(function (hook) {
      hook.claim(data, record);
    });
    return Promise.resolve(undefined);
  }

  function currentWorkerData(): WorkerData | null {
    if (!isServiceWorker) return null;
    var key = Number(host.__zipSwWorkerKey) || 0;
    if (key > 0) {
      var found = registry!.workers[String(key)];
      if (found !== undefined) return found;
    }
    return workerByRealm(currentRealmId());
  }

  // ---- ServiceWorkerContainer ---------------------------------------------
  var containerHandlers = new WeakMap<object, unknown>();
  var controllerData: WorkerData | null = null;
  var pendingClientMessages = 0;

  function ServiceWorkerContainer() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerContainer', ServiceWorkerContainer, eventTargetCtor);

  function parseUrl(raw: unknown, label: string): URL {
    var base = baseHref();
    if (base === '') throw new TypeError('Failed to register a ServiceWorker: no base URL');
    var parsed: URL;
    try {
      parsed = new URL(String(raw), base);
    } catch (error) {
      throw new TypeError('Failed to register a ServiceWorker: ' + label + ' is not a valid URL');
    }
    return parsed;
  }
  function scriptDirectory(href: string): string {
    try {
      var parsed = new URL(href);
      var slash = parsed.pathname.lastIndexOf('/');
      parsed.pathname = parsed.pathname.slice(0, slash + 1);
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    } catch (error) {
      var slash = href.lastIndexOf('/');
      return slash === -1 ? href : href.slice(0, slash + 1);
    }
  }
  function isHttp(url: URL): boolean {
    return url.protocol === 'https:' || url.protocol === 'http:';
  }
  function hasEncodedSlash(url: URL): boolean {
    return /%2f|%5c/i.test(url.pathname);
  }

  var container = Object.create(ServiceWorkerContainer.prototype) as object;
  var initialControllerResolved = false;
  function resolveInitialController(force: boolean): void {
    if (controllerData !== null || initialControllerResolved) return;
    if (!isDocumentRealm) return;
    initialControllerResolved = true;
    void force;
    var url = withoutFragment(realmHref());
    if (url === '') return;
    documentUrl = url;
    var bestScope: string | null = null;
    var bestWorker: WorkerData | null = null;
    for (var index = 0; index < initialCandidates.length; index++) {
      var candidate = initialCandidates[index]!;
      if (originOf(url) !== originOf(candidate.scope)) continue;
      if (!inScope(url, candidate.scope)) continue;
      if (bestScope === null || candidate.scope.length > bestScope.length) {
        bestScope = candidate.scope;
        bestWorker = candidate.worker;
      }
    }
    if (bestWorker !== null) {
      controllerData = bestWorker;
      var foundRecord = registry!.records[bestScope!];
      if (foundRecord !== undefined) settleReady(foundRecord);
    }
  }
  defineGetter(ServiceWorkerContainer.prototype, 'controller', function (this: object) {
    if (this !== container) throw new TypeError('Illegal invocation');
    resolveInitialController(true);
    return workerWrapperOf(controllerData);
  });

  var readyResolve: ((registration: object | null) => void) | null = null;
  var readySettled = false;
  var readyPromise = new Promise(function (resolve) {
    readyResolve = resolve as (registration: object | null) => void;
  });

  function settleReady(record: RegistrationData | null): void {
    if (readySettled) return;
    readySettled = true;
    if (readyResolve !== null) {
      var resolveReady = readyResolve;
      readyResolve = null;
      resolveReady(registrationWrapperOf(record));
    }
  }

  defineGetter(ServiceWorkerContainer.prototype, 'ready', function (this: object) {
    if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
    return readyPromise;
  });
  defineMethod(
    ServiceWorkerContainer.prototype,
    'register',
    function register(this: object, scriptURL: unknown, options: unknown): Promise<object> {
      if (this !== container) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      if (arguments.length < 1) {
        return Promise.reject(
          new TypeError(
            "Failed to execute 'register' on 'ServiceWorkerContainer': 1 argument required.",
          ),
        );
      }
      try {
        if (typeof host.__zipSwCreate !== 'function') {
          throw new TypeError('Failed to register a ServiceWorker: service workers unavailable');
        }
        var base = parseUrl(baseHref(), 'base URL');
        var script = parseUrl(scriptURL, 'script URL');
        if (!isHttp(script)) {
          throw new TypeError('Failed to register a ServiceWorker: script URL must be http(s)');
        }
        if (script.origin !== base.origin) {
          throw new TypeError('Failed to register a ServiceWorker: script URL is not same origin');
        }
        if (hasEncodedSlash(script)) {
          throw new TypeError(
            'Failed to register a ServiceWorker: script URL must not contain an encoded slash',
          );
        }
        var scriptHref = withoutFragment(script.href);
        var setting: Record<string, unknown> =
          options === undefined || options === null ? {} : (options as Record<string, unknown>);
        var scopeRaw = setting['scope'];
        var scope = parseUrl(
          scopeRaw === undefined ? scriptDirectory(scriptHref) : scopeRaw,
          'scope URL',
        );
        if (!isHttp(scope)) {
          throw new TypeError('Failed to register a ServiceWorker: scope URL must be http(s)');
        }
        if (scope.origin !== base.origin) {
          throw new TypeError('Failed to register a ServiceWorker: scope URL is not same origin');
        }
        if (hasEncodedSlash(scope)) {
          throw new TypeError(
            'Failed to register a ServiceWorker: scope URL must not contain an encoded slash',
          );
        }
        var scopeHref = withoutFragment(scope.href);
        if (scopeHref.indexOf(scriptDirectory(scriptHref)) !== 0) {
          var allowedHref = '';
          if (typeof host.__zipSwAllowedScope === 'function') {
            var allowedRaw = host.__zipSwAllowedScope(scriptHref, baseHref());
            if (typeof allowedRaw === 'string' && allowedRaw !== '') {
              try {
                allowedHref = new URL(allowedRaw, scriptHref).href;
              } catch (error) {}
            }
          }
          if (allowedHref === '' || scopeHref.indexOf(allowedHref) !== 0) {
            throw new DOMException(
              'Failed to register a ServiceWorker: scope ' +
                scopeHref +
                ' is not within script directory ' +
                scriptDirectory(scriptHref),
              'SecurityError',
            );
          }
        }
        var typeValue = setting['type'];
        if (typeValue !== undefined && String(typeValue) !== 'classic') {
          throw new TypeError('Failed to register a ServiceWorker: unsupported worker type');
        }
        var updateViaCache = setting['updateViaCache'];
        var cacheMode = updateViaCache === undefined ? 'imports' : String(updateViaCache);
        if (cacheMode !== 'imports' && cacheMode !== 'all' && cacheMode !== 'none') {
          throw new TypeError('Failed to register a ServiceWorker: invalid updateViaCache');
        }
        var existing = registry!.records[scopeHref];
        if (
          existing !== undefined &&
          !existing.unregistered &&
          existing.scriptURL === scriptHref &&
          (existing.installing !== null || existing.waiting !== null || existing.active !== null)
        ) {
          existing.updateViaCache = cacheMode;
          return Promise.resolve(createRegistration(existing));
        }
        var record: RegistrationData;
        if (existing !== undefined && !existing.unregistered) {
          record = existing;
        } else {
          record = {
            scope: scopeHref,
            scriptURL: scriptHref,
            updateViaCache: cacheMode,
            installing: null,
            waiting: null,
            active: null,
            preloadState: { enabled: false, headerValue: '' },
            unregistered: false,
            hadActive: false,
          };
          registry!.records[scopeHref] = record;
          if (registry!.scopes.indexOf(scopeHref) === -1) registry!.scopes.push(scopeHref);
        }
        record.scriptURL = scriptHref;
        record.updateViaCache = cacheMode;
        record.unregistered = false;
        var data = createWorkerData(record, scriptHref, scopeHref);
        if (record.installing !== null && record.installing !== data) {
          setWorkerState(record.installing, 'redundant');
        }
        record.installing = data;
        var workerId = host.__zipSwCreate(
          scriptHref,
          baseHref(),
          scopeHref,
          data.key,
          realmTopLevel(),
        );
        if (workerId === -1 || workerId === -3) {
          record.installing = null;
          delete registry!.workers[String(data.key)];
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new TypeError(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script failed',
          );
        }
        if (workerId === -2) {
          record.installing = null;
          delete registry!.workers[String(data.key)];
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new DOMException(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script has an unsupported MIME type',
            'SecurityError',
          );
        }
        if (typeof workerId !== 'number' || workerId <= 0) {
          record.installing = null;
          delete registry!.workers[String(data.key)];
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new TypeError(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script failed to load',
          );
        }
        data.realmId = workerId;
        registry!.realmKeys[String(workerId)] = data.key;
        startInstall(record, data);
        return Promise.resolve(createRegistration(record));
      } catch (error) {
        return Promise.reject(error);
      }
    },
    1,
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'getRegistration',
    function getRegistration(this: object, clientURL: unknown = '') {
      if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
      try {
        var base = parseUrl(baseHref(), 'base URL');
        var target =
          clientURL === undefined || String(clientURL) === ''
            ? base
            : parseUrl(clientURL, 'client URL');
        var targetHref = withoutFragment(target.href);
        var realmOrigin = originOf(base.href);
        if (originOf(targetHref) !== realmOrigin) {
          throw new DOMException(
            'Failed to get a ServiceWorkerRegistration: the client URL is out of origin',
            'SecurityError',
          );
        }
        var best: RegistrationData | null = null;
        for (var index = 0; index < registry!.scopes.length; index++) {
          var record = registry!.records[registry!.scopes[index]!];
          if (record === undefined || record.unregistered) continue;
          if (originOf(record.scope) !== realmOrigin) continue;
          if (!inScope(targetHref, record.scope)) continue;
          if (best === null || record.scope.length > best.scope.length) best = record;
        }
        var found = best === null ? undefined : createRegistration(best);
        var body = hasDocument
          ? (globalThis as { document?: { body?: unknown } }).document?.body
          : null;
        if (hasDocument && (body === null || body === undefined)) {
          return new Promise(function (resolve) {
            setTimeout(function () {
              resolve(found);
            }, 0);
          });
        }
        return Promise.resolve(found);
      } catch (error) {
        return Promise.reject(error);
      }
    },
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'getRegistrations',
    function getRegistrations(this: object) {
      if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
      var result: object[] = [];
      var realmOrigin = originOf(realmHref());
      for (var index = 0; index < registry!.scopes.length; index++) {
        var record = registry!.records[registry!.scopes[index]!];
        if (
          record !== undefined &&
          !record.unregistered &&
          originOf(record.scope) === realmOrigin
        ) {
          result.push(createRegistration(record));
        }
      }
      return Promise.resolve(result);
    },
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'startMessages',
    function startMessages(this: object) {
      if (this !== container) throw new TypeError('Illegal invocation');
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'oncontrollerchange',
    function (target: object) {
      return target === container;
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'onmessage',
    function (target: object) {
      return target === container;
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'onmessageerror',
    function (target: object) {
      return target === container;
    },
  );

  // ---- Navigator.serviceWorker --------------------------------------------
  var navigatorObject = (globalThis as { navigator?: object }).navigator;
  var exposeServiceWorker = true;
  if (hasDocument) {
    var secureContextOf = windowState(globalThis)['secureContextOf'] as
      | ((doc?: unknown) => unknown)
      | undefined;
    var doc = (globalThis as { document?: unknown }).document;
    exposeServiceWorker =
      typeof secureContextOf === 'function' ? secureContextOf(doc) === true : true;
  }
  function serviceWorkerGetter(this: object): object {
    if (navigatorObject === undefined || this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    return container;
  }
  if (hasDocument) {
    function Navigator() {
      throw new TypeError('Illegal constructor');
    }
    installInterface('Navigator', Navigator, null);
    if (exposeServiceWorker) {
      defineGetter(Navigator.prototype, 'serviceWorker', serviceWorkerGetter);
    }
    if (navigatorObject !== undefined && navigatorObject !== null) {
      Object.setPrototypeOf(navigatorObject, Navigator.prototype);
    }
  } else {
    function WorkerNavigator() {
      throw new TypeError('Illegal constructor');
    }
    installInterface('WorkerNavigator', WorkerNavigator, null);
    defineGetter(WorkerNavigator.prototype, 'serviceWorker', serviceWorkerGetter);
    if (navigatorObject !== undefined && navigatorObject !== null) {
      Object.setPrototypeOf(navigatorObject, WorkerNavigator.prototype);
    }
  }

  // ---- realm hook ----------------------------------------------------------
  function realmHref(): string {
    var state = windowState(globalThis);
    var realmUrl = state['realmDocumentUrl'];
    if (typeof realmUrl === 'string' && realmUrl !== '') {
      return realmUrl;
    }
    var doc = (globalThis as { document?: { URL?: string } }).document;
    if (doc !== undefined && doc !== null && typeof doc.URL === 'string' && doc.URL !== '') {
      return doc.URL;
    }
    var loc = (globalThis as { location?: { href?: string } }).location;
    if (loc !== undefined && loc !== null && typeof loc.href === 'string' && loc.href !== '') {
      return loc.href;
    }
    return baseHref();
  }
  function currentDocumentUrl(): string {
    return withoutFragment(realmHref());
  }
  var documentUrl = currentDocumentUrl();
  var isDocumentRealm = hasDocument;
  var initialCandidates: Array<{ scope: string; worker: WorkerData }> = [];
  if (hasDocument) {
    for (var initialIndex = 0; initialIndex < registry!.scopes.length; initialIndex++) {
      var initialRecord = registry!.records[registry!.scopes[initialIndex]!];
      if (initialRecord === undefined || initialRecord.unregistered) continue;
      if (initialRecord.active === null) continue;
      initialCandidates.push({ scope: initialRecord.scope, worker: initialRecord.active });
    }
  }
  var realmHook: RealmHook = {
    isDocument: isDocumentRealm,
    documentUrl: documentUrl,
    clientMessage: function (message: unknown, ports: unknown[], senderKey?: number) {
      var list = Array.isArray(ports) ? ports : [];
      var source: object | null = null;
      var origin = '';
      if (senderKey !== undefined && senderKey > 0) {
        var senderData = registry!.workers[String(senderKey)];
        if (senderData !== undefined) {
          source = workerWrapperOf(senderData);
          origin = originOf(senderData.scope);
        }
      }
      var messageEventCtor = globalThis.MessageEvent as unknown as new (
        type: string,
        init: { data: unknown; ports: unknown[]; source?: unknown; origin?: string },
      ) => Event;
      var event = new messageEventCtor('message', {
        data: message,
        ports: list,
        source: source,
        origin: origin,
      });
      var schedule = registry!.scheduleTask || setTimeout;
      var delay = pendingClientMessages;
      pendingClientMessages += 1;
      schedule(function () {
        if (pendingClientMessages > 0) pendingClientMessages -= 1;
        var targetRecord = container as unknown as {
          dispatchEvent?: (event: Event) => boolean;
          onmessage?: unknown;
        };
        if (typeof targetRecord.dispatchEvent === 'function') {
          try {
            targetRecord.dispatchEvent(event);
          } catch (error) {}
        }
        var handler = containerHandlers.get(container);
        if (typeof handler === 'function') {
          try {
            (handler as (this: object, event: Event) => unknown).call(container, event);
          } catch (error) {}
        }
      }, delay);
    },
    workerState: function (data: WorkerData, oldState: string) {
      var wrapper = workerWrappers.get(data);
      if (wrapper === undefined) return;
      void oldState;
      fire(wrapper, 'statechange');
    },
    updateFound: function (record: RegistrationData) {
      var wrapper = registrationWrappers.get(record);
      if (wrapper === undefined) return;
      fire(wrapper, 'updatefound');
    },
    registrationActivated: function (record: RegistrationData, data: WorkerData) {
      void record;
      void data;
    },
    readyActive: function (record: RegistrationData, data: WorkerData) {
      void data;
      if (readySettled) return;
      if (record.active === null) return;
      var href = currentDocumentUrl();
      if (href === '' || originOf(href) !== originOf(record.scope)) return;
      if (!inScope(href, record.scope)) return;
      settleReady(record);
    },
    claim: function (data: WorkerData, record: RegistrationData) {
      if (!isDocumentRealm) return;
      var href = currentDocumentUrl();
      if (href === '' || originOf(href) !== originOf(record.scope)) return;
      if (!inScope(href, record.scope)) return;
      var realmOrigin = originOf(href);
      var best: RegistrationData | null = null;
      for (var index = 0; index < registry!.scopes.length; index++) {
        var candidate = registry!.records[registry!.scopes[index]!];
        if (candidate === undefined || candidate.unregistered) continue;
        if (originOf(candidate.scope) !== realmOrigin) continue;
        if (!inScope(href, candidate.scope)) continue;
        if (best === null || candidate.scope.length > best.scope.length) best = candidate;
      }
      if (best === null || best.scope !== record.scope) return;
      if (controllerData === data) return;
      controllerData = data;
      fire(container, 'controllerchange');
    },
    controllerSwap: function (record: RegistrationData, previous: WorkerData, next: WorkerData) {
      if (!isDocumentRealm || controllerData === null) return;
      var href = currentDocumentUrl();
      if (originOf(href) !== originOf(record.scope)) return;
      if (controllerData !== previous) return;
      controllerData = next;
      fire(container, 'controllerchange');
    },
  };
  (realmHook as unknown as { hasControllee: (scope: string) => boolean }).hasControllee = function (
    scope: string,
  ): boolean {
    if (!isDocumentRealm || controllerData === null || controllerData.scope !== scope) {
      return false;
    }
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var docObject = (globalThis as { document?: { documentElement?: { isConnected?: boolean } } })
      .document;
    if (docObject === undefined || docObject === null) return false;
    var root = docObject.documentElement;
    return root === undefined || root.isConnected !== false;
  };
  (realmHook as unknown as Record<string, unknown>)['clientId'] = myClientId;
  (realmHook as unknown as Record<string, unknown>)['clientUrl'] = function (): string {
    return currentDocumentUrl();
  };
  (realmHook as unknown as Record<string, unknown>)['clientFrameType'] = function (): string {
    var topObject = (globalThis as { top?: unknown }).top;
    return topObject === globalThis ? 'top-level' : 'nested';
  };
  (realmHook as unknown as Record<string, unknown>)['clientControllerKey'] = function (): number {
    return controllerData === null ? 0 : controllerData.key;
  };
  (realmHook as unknown as Record<string, unknown>)['clientConnected'] = function (): boolean {
    if (!isDocumentRealm) return false;
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var docObject = (globalThis as { document?: { documentElement?: { isConnected?: boolean } } })
      .document;
    if (docObject === undefined || docObject === null) return false;
    var root = docObject.documentElement;
    return root === undefined || root.isConnected !== false;
  };
  (realmHook as unknown as { clientInScope: (scope: string) => boolean }).clientInScope = function (
    scope: string,
  ): boolean {
    if (!isDocumentRealm) return false;
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var href = currentDocumentUrl();
    if (href === '' || originOf(href) !== originOf(scope)) return false;
    return inScope(href, scope);
  };
  registry.realms.push(realmHook);
  registry.clientHooks[String(myClientId)] = realmHook;
  if (isDocumentRealm) {
    setTimeout(function () {
      resolveInitialController(false);
    }, 0);
  }

  if (isServiceWorker) {
    var workerId = currentRealmId();
    var key = Number(host.__zipSwWorkerKey) || 0;
    if (workerId > 0 && key > 0) {
      registry.realmKeys[String(workerId)] = key;
    }
  }

  // ---- worker-to-page message delivery ------------------------------------
  (globalThis as unknown as Record<string, unknown>)['__zipSwDeliver'] = function (
    realmId: unknown,
    data: unknown,
    ports: unknown,
  ) {
    var id = Number(realmId) || 0;
    var target = workerByRealm(id);
    if (target === null) return;
    var wrapper = workerWrappers.get(target);
    if (wrapper === undefined) return;
    var list = Array.isArray(ports) ? ports : [];
    var payload = restoreFileLists(data, list);
    var messageEventCtor = globalThis.MessageEvent as unknown as new (
      type: string,
      init: { data: unknown; ports: unknown[]; source?: unknown; origin?: string },
    ) => Event;
    var event = new messageEventCtor('message', {
      data: payload,
      ports: list,
      source: wrapper,
      origin: originOf(target.scope),
    });
    var targetRecord = wrapper as unknown as {
      dispatchEvent?: (event: Event) => boolean;
      onmessage?: unknown;
    };
    if (typeof targetRecord.dispatchEvent === 'function') {
      try {
        targetRecord.dispatchEvent(event);
      } catch (error) {}
    }
    var handler = targetRecord.onmessage;
    if (typeof handler === 'function') {
      try {
        (handler as (this: object, event: Event) => unknown).call(wrapper, event);
      } catch (error) {}
    }
  };

  // ---- worker realm bridge -------------------------------------------------
  function makeClientObject(hook: RealmHook): object {
    var cast = hook as unknown as {
      clientId: number;
      clientUrl: () => string;
      clientFrameType: () => string;
      clientControllerKey: () => number;
    };
    var client = Object.create(
      (globalThis as unknown as { Client?: { prototype?: object } }).Client?.prototype ??
        Object.prototype,
    ) as Record<string, unknown>;
    var sender = currentWorkerData();
    Object.defineProperty(client, 'id', {
      value: String(cast.clientId),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'url', {
      value: cast.clientUrl(),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'frameType', {
      value: cast.clientFrameType(),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'type', {
      value: 'window',
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'postMessage', {
      value: function (message: unknown, transferOptions?: unknown) {
        deliverToClient(hook, message, transferOptions, sender === null ? undefined : sender.key);
      },
      writable: true,
      configurable: true,
    });
    return client;
  }
  function matchAllClients(includeUncontrolled: boolean): object[] {
    var data = currentWorkerData();
    var result: object[] = [];
    if (data === null) return result;
    var record = data.record;
    forEachRealm(function (hook) {
      if (!hook.isDocument) return;
      var cast = hook as unknown as {
        clientUrl: () => string;
        clientControllerKey: () => number;
        clientConnected: () => boolean;
      };
      if (typeof cast.clientUrl !== 'function' || !cast.clientConnected()) return;
      var url = cast.clientUrl();
      if (url === '' || originOf(url) !== originOf(record.scope)) return;
      if (!inScope(url, record.scope)) return;
      if (!includeUncontrolled) {
        var controllerKey = cast.clientControllerKey();
        var controller = controllerKey > 0 ? registry!.workers[String(controllerKey)] : undefined;
        if (controller === undefined || controller === null || controller.record !== record) return;
      }
      result.push(makeClientObject(hook));
    });
    return result;
  }
  function getClient(clientId: unknown): object | undefined {
    var id = String(clientId);
    for (var index = 0; index < registry!.realms.length; index++) {
      var hook = registry!.realms[index]!;
      if (!hook.isDocument) continue;
      var cast = hook as unknown as {
        clientId: number;
        clientConnected: () => boolean;
        clientUrl: () => string;
      };
      if (typeof cast.clientId !== 'number' || String(cast.clientId) !== id) continue;
      if (!cast.clientConnected()) return undefined;
      var data = currentWorkerData();
      if (data === null) return undefined;
      var url = cast.clientUrl();
      if (url === '' || originOf(url) !== originOf(data.record.scope)) return undefined;
      if (!inScope(url, data.record.scope)) return undefined;
      return makeClientObject(hook);
    }
    return undefined;
  }
  host.__zipSwInternal = {
    workerData: currentWorkerData,
    workerWrapper: function (data: WorkerData): object {
      return createServiceWorker(data);
    },
    registrationWrapper: function (record: RegistrationData): object {
      return createRegistration(record);
    },
    skipWaiting: skipWaitingFor,
    clientsClaim: clientsClaim,
    matchAllClients: matchAllClients,
    getClient: getClient,
    newEvent: newEvent,
    registrationRecord: function (wrapper: object): RegistrationData | null {
      return registrationByWrapper.get(wrapper) ?? null;
    },
  };
})();
