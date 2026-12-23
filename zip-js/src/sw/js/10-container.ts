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
import type {
  RealmHook,
  RegistryData,
  RegistrationData,
  SwHost,
  WorkerData,
} from './container-types';
import {
  transferArrayBuffers,
  cloneClientValue,
  newEvent,
  fire,
  installInterface,
  defineGetter,
  defineMethod,
  defineHandler,
  baseHref,
  withoutFragment,
  originOf,
  inScope,
  collectPorts,
  installServiceWorkerNavigator,
} from './container-helpers';
import { createRegistrationClasses } from './container-registration';
import { createLifecycle } from './container-lifecycle';
import { installWorkerBridge } from './container-clients';

(function () {
  'use strict';

  var host = zipHost as unknown as SwHost;
  var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';
  var isServiceWorker = host.__zipWorkerService === true;
  var eventTargetCtor = globalThis.EventTarget as unknown as { prototype: object };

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
      Reflect.deleteProperty(registry!.records, record.scope);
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

  // ---- NavigationPreloadManager and ServiceWorkerRegistration ------------
  var registrationClasses = createRegistrationClasses({
    host: host,
    eventTargetCtor: eventTargetCtor,
    workerWrapperOf: workerWrapperOf,
    beginUpdate: function (registration, record, resolve, reject) {
      lifecycle.beginUpdate(registration, record, resolve, reject);
    },
    unregisterRecord: function (record) {
      return lifecycle.unregisterRecord(record);
    },
  });
  var createRegistration = registrationClasses.createRegistration;
  var registrationWrapperOf = registrationClasses.registrationWrapperOf;
  var registrationWrappers = registrationClasses.registrationWrappers;
  var registrationByWrapper = registrationClasses.registrationByWrapper;

  // ---- lifecycle ----------------------------------------------------------
  var lifecycle = createLifecycle({
    host: host,
    registry: registry,
    isServiceWorker: isServiceWorker,
    baseHref: baseHref,
    realmTopLevel: realmTopLevel,
    currentRealmId: currentRealmId,
    workerByRealm: workerByRealm,
    setWorkerState: setWorkerState,
    dispatchLifecycle: dispatchLifecycle,
    pendingCount: pendingCount,
    waitPending: waitPending,
    forEachRealm: forEachRealm,
    removeRecord: removeRecord,
  });
  var createWorkerData = lifecycle.createWorkerData;
  var startInstall = lifecycle.startInstall;
  var skipWaitingFor = lifecycle.skipWaitingFor;
  var clientsClaim = lifecycle.clientsClaim;
  var currentWorkerData = lifecycle.currentWorkerData;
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
        try {
          var usageState = windowState(globalThis) as Record<string, unknown>;
          var keyOf = usageState['storageKey'];
          (record as unknown as Record<string, unknown>)['storageKey'] =
            typeof keyOf === 'function' ? String((keyOf as () => unknown)() || '') : '';
          (record as unknown as Record<string, unknown>)['size'] =
            (scriptHref.length + scopeHref.length) * 2 + 1024;
        } catch (error) {}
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
          Reflect.deleteProperty(registry!.workers, String(data.key));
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
          Reflect.deleteProperty(registry!.workers, String(data.key));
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
          Reflect.deleteProperty(registry!.workers, String(data.key));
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
  installServiceWorkerNavigator(container, hasDocument);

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

  // ---- worker message delivery and client bridge -------------------------
  installWorkerBridge({
    host: host,
    registry: registry,
    workerWrappers: workerWrappers,
    workerByRealm: workerByRealm,
    currentWorkerData: currentWorkerData,
    forEachRealm: forEachRealm,
    deliverToClient: deliverToClient,
    originOf: originOf,
    inScope: inScope,
    createServiceWorker: createServiceWorker,
    createRegistration: createRegistration,
    skipWaitingFor: skipWaitingFor,
    clientsClaim: clientsClaim,
    registrationByWrapper: registrationByWrapper,
    newEvent: newEvent,
  });
})();
