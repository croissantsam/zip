// Service worker interfaces of a window or worker realm, and the page-side
// registry of service worker registrations.
//
// The registry lives in the page realm: one registration per scope URL, its
// installing/waiting/active ServiceWorker objects, and the lifecycle that
// creates a service worker realm through `__zipSwCreate`, dispatches install
// and activate events through `__zipSwDispatch`, and waits for their
// `waitUntil` promises through `__zipSwPending`.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';

(function () {
  'use strict';

  interface SwHost {
    __zipSwCreate?: (url: string, pageHref: string, scopeHref: string) => number;
    __zipSwDispatch?: (id: number, kind: string) => boolean;
    __zipSwPending?: (id: number) => number;
    __zipSwInternal?: Record<string, unknown>;
  }
  interface WorkerRecord {
    scriptURL: string;
    state: string;
    id: number;
    registration: RegistrationRecord | null;
  }
  interface PreloadState {
    enabled: boolean;
    headerValue: string;
  }
  interface RegistrationRecord {
    scope: string;
    scriptURL: string;
    updateViaCache: string;
    installing: object | null;
    waiting: object | null;
    active: object | null;
    preload: object;
    preloadState: PreloadState;
  }

  var host = zipHost as unknown as SwHost;
  var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';
  var eventTargetCtor = globalThis.EventTarget as unknown as {
    prototype: object;
  };
  var eventCtor = globalThis.Event as unknown as new (type: string) => Event;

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
      targetRecord.dispatchEvent(event);
    }
    var handler = targetRecord['on' + type];
    if (typeof handler === 'function') {
      (handler as (this: object, event: Event) => unknown).call(target, event);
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

  // ---- ServiceWorker -------------------------------------------------------
  var workerRecords = new WeakMap<object, WorkerRecord>();
  var workerHandlers = new WeakMap<object, unknown>();

  function createServiceWorker(scriptURL: string, state: string): object {
    var worker = Object.create(ServiceWorker.prototype) as object;
    workerRecords.set(worker, {
      scriptURL: scriptURL,
      state: state,
      id: 0,
      registration: null,
    });
    return worker;
  }
  function ServiceWorker() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorker', ServiceWorker, eventTargetCtor);
  defineGetter(ServiceWorker.prototype, 'scriptURL', function (this: object) {
    var record = workerRecords.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.scriptURL;
  });
  defineGetter(ServiceWorker.prototype, 'state', function (this: object) {
    var record = workerRecords.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.state;
  });
  defineMethod(
    ServiceWorker.prototype,
    'postMessage',
    function postMessage(this: object, message: unknown, options: unknown) {
      requireArgument(message, arguments.length, 'ServiceWorker.postMessage');
      if (workerRecords.get(this) === undefined) throw new TypeError('Illegal invocation');
      void options;
    },
    1,
  );
  defineHandler(
    ServiceWorker.prototype,
    workerHandlers,
    'onstatechange',
    function (target: object) {
      return workerRecords.has(target);
    },
  );

  function setWorkerState(worker: object, state: string): void {
    var record = workerRecords.get(worker);
    if (record === undefined || record.state === state) return;
    record.state = state;
    fire(worker, 'statechange');
  }

  // ---- NavigationPreloadManager -------------------------------------------
  var preloadRecords = new WeakMap<object, PreloadState>();

  function createPreload(): object {
    var manager = Object.create(NavigationPreloadManager.prototype) as object;
    preloadRecords.set(manager, { enabled: false, headerValue: '' });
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
  var registrationRecords = new WeakMap<object, RegistrationRecord>();
  var registrationHandlers = new WeakMap<object, unknown>();

  function createRegistration(
    scope: string,
    updateViaCache: string,
  ): {
    registration: object;
    record: RegistrationRecord;
  } {
    var registration = Object.create(ServiceWorkerRegistration.prototype) as object;
    var record: RegistrationRecord = {
      scope: scope,
      scriptURL: '',
      updateViaCache: updateViaCache,
      installing: null,
      waiting: null,
      active: null,
      preload: createPreload(),
      preloadState: { enabled: false, headerValue: '' },
    };
    registrationRecords.set(registration, record);
    return { registration: registration, record: record };
  }
  function ServiceWorkerRegistration() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerRegistration', ServiceWorkerRegistration, eventTargetCtor);
  function registrationRecordOf(registration: object): RegistrationRecord {
    var record = registrationRecords.get(registration);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record;
  }
  defineGetter(ServiceWorkerRegistration.prototype, 'installing', function (this: object) {
    return registrationRecordOf(this).installing;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'waiting', function (this: object) {
    return registrationRecordOf(this).waiting;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'active', function (this: object) {
    return registrationRecordOf(this).active;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'navigationPreload', function (this: object) {
    return registrationRecordOf(this).preload;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'scope', function (this: object) {
    return registrationRecordOf(this).scope;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'updateViaCache', function (this: object) {
    return registrationRecordOf(this).updateViaCache;
  });
  defineMethod(ServiceWorkerRegistration.prototype, 'update', function update(this: object) {
    var found = registrationRecords.get(this);
    if (found === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    if (typeof host.__zipSwCreate !== 'function' || found.scriptURL === '') {
      return Promise.resolve(this);
    }
    var self = this;
    var record = found;
    return new Promise(function (resolve, reject) {
      try {
        beginUpdate(self, record, resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
  });
  defineMethod(
    ServiceWorkerRegistration.prototype,
    'unregister',
    function unregister(this: object) {
      var record = registrationRecords.get(this);
      if (record === undefined) return Promise.reject(new TypeError('Illegal invocation'));
      return Promise.resolve(unregisterRecord(record));
    },
  );
  defineHandler(
    ServiceWorkerRegistration.prototype,
    registrationHandlers,
    'onupdatefound',
    function (target: object) {
      return registrationRecords.has(target);
    },
  );

  // ---- ServiceWorkerContainer ---------------------------------------------
  var containerHandlers = new WeakMap<object, unknown>();
  var records = new Map<string, RegistrationRecord>();
  var readyResolve: ((registration: object) => void) | null = null;
  var readyPromise = new Promise(function (resolve) {
    readyResolve = resolve as (registration: object) => void;
  });

  function ServiceWorkerContainer() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerContainer', ServiceWorkerContainer, eventTargetCtor);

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
  function withoutFragment(url: URL): string {
    var href = url.href;
    var hash = href.indexOf('#');
    return hash === -1 ? href : href.slice(0, hash);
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

  function dispatchLifecycle(id: number, kind: string): boolean {
    if (typeof host.__zipSwDispatch !== 'function') return false;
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
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (error) {
      return 0;
    }
  }
  function waitPending(id: number, done: () => void): void {
    var deadline = Date.now() + 10000;
    function step(): void {
      if (pendingCount(id) <= 0 || Date.now() > deadline) {
        done();
        return;
      }
      setTimeout(step, 0);
    }
    setTimeout(step, 0);
  }

  function beginInstall(
    registration: object,
    record: RegistrationRecord,
    worker: object,
    workerId: number,
  ): void {
    var workerRecord = workerRecords.get(worker);
    if (workerRecord !== undefined) workerRecord.id = workerId;
    setTimeout(function () {
      if (registrationRecords.get(registration) !== record) return;
      dispatchLifecycle(workerId, 'install');
      waitPending(workerId, function () {
        if (registrationRecords.get(registration) !== record) return;
        dispatchLifecycle(workerId, 'installed');
        if (record.installing === worker) record.installing = null;
        var previous = record.active;
        if (previous !== null && previous !== worker) {
          record.active = null;
          record.waiting = worker;
          setWorkerState(worker, 'installed');
          setWorkerState(previous, 'redundant');
        } else {
          record.waiting = worker;
          setWorkerState(worker, 'installed');
        }
        fire(registration, 'updatefound');
        setTimeout(function () {
          if (registrationRecords.get(registration) !== record) return;
          dispatchLifecycle(workerId, 'activate');
          record.installing = null;
          record.waiting = null;
          record.active = worker;
          setWorkerState(worker, 'activating');
          waitPending(workerId, function () {
            if (registrationRecords.get(registration) !== record) return;
            dispatchLifecycle(workerId, 'activated');
            record.installing = null;
            record.waiting = null;
            record.active = worker;
            setWorkerState(worker, 'activated');
            if (readyResolve !== null) {
              var resolveReady = readyResolve;
              readyResolve = null;
              resolveReady(registration);
            }
          });
        }, 0);
      });
    }, 0);
  }

  function beginUpdate(
    registration: object,
    record: RegistrationRecord,
    resolve: (value: object) => void,
    reject: (reason: unknown) => void,
  ): void {
    if (typeof host.__zipSwCreate !== 'function') {
      reject(new TypeError('Failed to update a ServiceWorker: service workers unavailable'));
      return;
    }
    var pageHref = baseHref();
    var workerId = host.__zipSwCreate(record.scriptURL, pageHref, record.scope);
    if (typeof workerId !== 'number' || workerId <= 0) {
      reject(new TypeError('Failed to update a ServiceWorker for scope ' + record.scope));
      return;
    }
    var worker = createServiceWorker(record.scriptURL, 'installing');
    workerRecords.get(worker)!.id = workerId;
    if (record.installing === null) {
      record.installing = worker;
      beginInstall(registration, record, worker, workerId);
    } else {
      record.installing = worker;
      beginInstall(registration, record, worker, workerId);
    }
    resolve(registration);
  }

  function unregisterRecord(record: RegistrationRecord): boolean {
    var entry = records.get(record.scope);
    if (entry === undefined || entry !== record) return false;
    records.delete(record.scope);
    var workers: Array<object | null> = [record.installing, record.waiting, record.active];
    record.installing = null;
    record.waiting = null;
    record.active = null;
    for (var index = 0; index < workers.length; index++) {
      var worker = workers[index];
      if (worker !== null && worker !== undefined) setWorkerState(worker, 'redundant');
    }
    return true;
  }

  var container = Object.create(ServiceWorkerContainer.prototype) as object;
  defineGetter(ServiceWorkerContainer.prototype, 'controller', function (this: object) {
    if (this !== container) throw new TypeError('Illegal invocation');
    return null;
  });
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
        if (!hasDocument && typeof host.__zipSwCreate !== 'function') {
          throw new TypeError('Failed to register a ServiceWorker: service workers unavailable');
        }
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
        var scriptHref = withoutFragment(script);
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
        var scopeHref = withoutFragment(scope);
        if (scopeHref.indexOf(scriptDirectory(scriptHref)) !== 0) {
          throw new TypeError(
            'Failed to register a ServiceWorker: scope ' +
              scopeHref +
              ' is not within script directory ' +
              scriptDirectory(scriptHref),
          );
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
        var existing = records.get(scopeHref);
        if (existing !== undefined && existing.scriptURL === scriptHref) {
          return Promise.resolve(createRegistrationView(existing));
        }
        var workerId = host.__zipSwCreate(scriptHref, baseHref(), scopeHref);
        if (workerId === -1) {
          throw new TypeError(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script threw during evaluation',
          );
        }
        if (typeof workerId !== 'number' || workerId <= 0) {
          throw new DOMException(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script failed to load or has an unsupported MIME type',
            'SecurityError',
          );
        }
        var created: RegistrationRecord;
        var registration: object;
        if (existing !== undefined) {
          var found = registrationForRecord.get(existing);
          if (found !== undefined) {
            registration = found;
            created = existing;
          } else {
            var fresh = createRegistration(scopeHref, cacheMode);
            registration = fresh.registration;
            created = fresh.record;
            registrationForRecord.set(created, registration);
          }
        } else {
          var made = createRegistration(scopeHref, cacheMode);
          registration = made.registration;
          created = made.record;
          registrationForRecord.set(created, registration);
        }
        created.scriptURL = scriptHref;
        created.updateViaCache = cacheMode;
        var worker = createServiceWorker(scriptHref, 'installing');
        workerRecords.get(worker)!.id = workerId;
        created.installing = worker;
        records.set(scopeHref, created);
        beginInstall(registration, created, worker, workerId);
        return Promise.resolve(registration);
      } catch (error) {
        return Promise.reject(error);
      }
    },
    1,
  );
  var registrationForRecord = new WeakMap<RegistrationRecord, object>();
  function createRegistrationView(record: RegistrationRecord): object {
    var registration = registrationForRecord.get(record);
    if (registration !== undefined) return registration;
    var made = createRegistration(record.scope, record.updateViaCache);
    registrationForRecord.set(record, made.registration);
    registrationRecords.set(made.registration, record);
    return made.registration;
  }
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
        var targetHref = withoutFragment(target);
        var best: RegistrationRecord | null = null;
        records.forEach(function (record) {
          if (
            targetHref.indexOf(record.scope) === 0 &&
            (best === null || record.scope.length > best.scope.length)
          ) {
            best = record;
          }
        });
        if (best === null) return Promise.resolve(undefined);
        return Promise.resolve(createRegistrationView(best));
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
      records.forEach(function (record) {
        result.push(createRegistrationView(record));
      });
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

  // ---- Navigator.serviceWorker and Window.caches ---------------------------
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

  // ---- Worker realm bridge -------------------------------------------------
  function makeWorkerPair(
    scope: string,
    scriptURL: string,
  ): { worker: object; registration: object } {
    var worker = createServiceWorker(scriptURL, 'parsing');
    var made = createRegistration(scope, 'imports');
    made.record.scriptURL = scriptURL;
    var workerRecord = workerRecords.get(worker)!;
    workerRecord.registration = made.record;
    return { worker: worker, registration: made.registration };
  }
  function workerTransition(worker: object, state: string, kind: string): void {
    var workerRecord = workerRecords.get(worker);
    if (workerRecord === undefined) return;
    workerRecord.state = state;
    var record = workerRecord.registration;
    if (record === null) return;
    if (kind === 'install') {
      record.installing = worker;
      record.waiting = null;
    } else if (kind === 'installed') {
      record.installing = null;
      record.waiting = worker;
    } else if (kind === 'activate') {
      record.installing = null;
      record.waiting = null;
      record.active = worker;
    } else if (kind === 'activated') {
      record.installing = null;
      record.waiting = null;
      record.active = worker;
    }
  }
  host.__zipSwInternal = {
    makeWorkerPair: makeWorkerPair,
    workerTransition: workerTransition,
    newEvent: newEvent,
  };
})();
