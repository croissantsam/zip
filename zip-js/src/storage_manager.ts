// `navigator.storage`, `navigator.storageBuckets` and the bounded stores that
// feed their usage numbers.
//
// One state object is shared by every realm of a page through the host
// (`__zipStorageManagerState`). Records are keyed by the storage key (top-level
// origin + document origin) so same-origin frames share them and a cross-site
// window starts at zero. The module owns StorageManager, StorageBucketManager
// and StorageBucket, the `persistent-storage` flag of this API, a minimal
// IndexedDB store (open, deleteDatabase, object stores, transactions, quota
// abort) and the bucket CacheStorage view. Cache Storage and service worker
// registrations live in their own modules and report bytes to this one.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

interface UsageRecord {
  caches?: number;
  indexedDB?: number;
  serviceWorkerRegistrations?: number;
}

interface IdbEntry {
  size: number;
  value: unknown;
}

interface IdbStoreRecord {
  entries: Record<string, IdbEntry>;
}

interface IdbDatabaseRecord {
  name: string;
  version: number;
  stores: Record<string, IdbStoreRecord>;
  size: number;
}

interface BucketRecord {
  id: string;
  name: string;
  quota: number | null;
  durability: string;
  expires: number | null;
  persisted: boolean;
  deleted: boolean;
  cacheBytes: number;
  caches: Record<string, Record<string, number>>;
}

interface SharedState {
  persisted: Record<string, boolean>;
  usage: Record<string, UsageRecord>;
  buckets: Record<string, Record<string, BucketRecord>>;
  idb: Record<string, Record<string, IdbDatabaseRecord>>;
  seq: number;
}

(function () {
  'use strict';

  var host = zipHost as unknown as Record<string, unknown>;
  var shared = host['__zipStorageManagerState'] as SharedState;
  if (shared === null || shared === undefined || typeof shared !== 'object') {
    shared = {} as SharedState;
  }
  if (shared.persisted === null || shared.persisted === undefined) shared.persisted = {};
  if (shared.usage === null || shared.usage === undefined) shared.usage = {};
  if (shared.buckets === null || shared.buckets === undefined) shared.buckets = {};
  if (shared.idb === null || shared.idb === undefined) shared.idb = {};
  if (typeof shared.seq !== 'number') shared.seq = 0;

  var ORIGIN_QUOTA = 10 * 1024 * 1024 * 1024;
  var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';

  function originOfHref(href: string): string {
    try {
      return new URL(href).origin;
    } catch (error) {
      return '';
    }
  }

  interface Partition {
    key: string;
    origin: string;
    top: string;
    opaque: boolean;
  }

  function partition(): Partition {
    var state = windowState(globalThis) as Record<string, unknown>;
    var origin = '';
    var top = '';
    if (origin === '') {
      var read = state['storageAccessContext'];
      if (typeof read === 'function') {
        try {
          var context = (read as () => { topLevelOrigin?: unknown; origin?: unknown })();
          if (context !== null && typeof context === 'object') {
            var contextOrigin = String(context.origin || '');
            var contextTop = String(context.topLevelOrigin || '');
            if (contextOrigin !== '') {
              origin = contextOrigin;
              top = contextTop !== '' ? contextTop : contextOrigin;
            }
          }
        } catch (error) {}
      }
    }
    if (origin === '') {
      var href = '';
      try {
        var locationObject = (globalThis as { location?: { href?: unknown } }).location;
        if (locationObject !== undefined && locationObject !== null && typeof locationObject.href === 'string') {
          href = locationObject.href;
        }
      } catch (error) {}
      if (href === '' && typeof state['realmDocumentUrl'] === 'string') {
        href = state['realmDocumentUrl'] as string;
      }
      origin = href !== '' ? originOfHref(href) : '';
      top = origin;
    }
    var originValue = '';
    try {
      originValue = String((globalThis as { origin?: unknown }).origin || '');
    } catch (error) {}
    var opaque =
      origin === '' ||
      origin === 'null' ||
      top === '' ||
      top === 'null' ||
      originValue === 'null' ||
      state['opaqueOrigin'] === true;
    return {
      key: top + '\u001f' + origin,
      origin: origin,
      top: top,
      opaque: opaque,
    };
  }

  function currentKey(): string {
    var part = partition();
    return part.opaque ? '' : part.key;
  }

  function detached(): boolean {
    if (!hasDocument) return false;
    try {
      var frame = (globalThis as { frameElement?: { isConnected?: unknown } | null }).frameElement;
      if (frame !== null && frame !== undefined && frame.isConnected === false) return true;
    } catch (error) {}
    return false;
  }

  function quotaError(): Error {
    var QuotaError = (globalThis as { QuotaExceededError?: unknown }).QuotaExceededError;
    if (typeof QuotaError === 'function') {
      return new (QuotaError as new (message: string) => Error)('The quota has been exceeded.');
    }
    return new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  }

  function unknownError(): Error {
    return new DOMException('The bucket no longer exists.', 'UnknownError');
  }

  function securityError(): Error {
    return new DOMException('The operation is insecure.', 'SecurityError');
  }

  function usageFor(key: string): UsageRecord {
    var record = shared.usage[key];
    if (record === null || record === undefined) {
      record = {};
      shared.usage[key] = record;
    }
    return record;
  }

  function namespaceSize(namespace: string): number {
    var dbs = shared.idb[namespace];
    if (dbs === null || dbs === undefined) return 0;
    var total = 0;
    var names = Object.keys(dbs);
    for (var index = 0; index < names.length; index += 1) {
      total += dbs[names[index]!]!.size;
    }
    return total;
  }

  function serviceWorkerUsage(key: string): number {
    var registry = host['__zipSwRegistry'] as
      | { records?: Record<string, unknown> }
      | undefined;
    if (registry === null || registry === undefined || registry.records === undefined) return 0;
    var records = registry.records;
    var names = Object.keys(records);
    var total = 0;
    for (var index = 0; index < names.length; index += 1) {
      var record = records[names[index]!] as { unregistered?: unknown; storageKey?: unknown; size?: unknown } | undefined;
      if (record === null || record === undefined) continue;
      if (record.unregistered === true) continue;
      if (String(record.storageKey || '') !== key) continue;
      total += Number(record.size || 0);
    }
    return total;
  }

  function estimateFor(key: string): {
    usage: number;
    quota: number;
    usageDetails: Record<string, number>;
  } {
    var record = usageFor(key);
    var caches = Math.max(0, Number(record.caches || 0));
    var indexedDB = Math.max(0, namespaceSize(key));
    var serviceWorkers = Math.max(0, serviceWorkerUsage(key));
    var details: Record<string, number> = {};
    if (caches > 0) details['caches'] = caches;
    if (indexedDB > 0) details['indexedDB'] = indexedDB;
    if (serviceWorkers > 0) details['serviceWorkerRegistrations'] = serviceWorkers;
    var usage = 0;
    var detailNames = Object.keys(details);
    for (var index = 0; index < detailNames.length; index += 1) {
      usage += details[detailNames[index]!]!;
    }
    return { usage: usage, quota: ORIGIN_QUOTA, usageDetails: details };
  }

  function defineInterface(name: string, ctor: unknown): void {
    try {
      Object.defineProperty(ctor as object, 'prototype', { writable: false });
    } catch (error) {}
    Object.defineProperty(globalThis, name, {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  function defineMethod(proto: object, name: string, fn: unknown): void {
    Object.defineProperty(proto, name, {
      value: fn,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function nameGetter(getter: unknown, name: string): void {
    try {
      if ((getter as { name?: string }).name !== name) {
        Object.defineProperty(getter as object, 'name', { value: name, configurable: true });
      }
    } catch (error) {}
  }

  function defineAttribute(proto: object, name: string, getter: unknown): void {
    nameGetter(getter, 'get ' + name);
    Object.defineProperty(proto, name, {
      get: getter,
      enumerable: true,
      configurable: true,
    });
  }

  function defineGetterMixin(proto: object | undefined, name: string, getter: unknown): void {
    if (proto === undefined || proto === null) return;
    nameGetter(getter, 'get ' + name);
    Object.defineProperty(proto, name, {
      get: getter,
      enumerable: true,
      configurable: true,
    });
  }

  // ---- StorageManager -----------------------------------------------------

  function StorageManager(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StorageManager.prototype, Symbol.toStringTag, {
    value: 'StorageManager',
    configurable: true,
  });

  defineMethod(
    StorageManager.prototype,
    'persisted',
    function persisted(this: unknown) {
      if (!(this instanceof StorageManager)) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var part = partition();
      if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
      return Promise.resolve(shared.persisted[part.key] === true);
    },
  );

  defineMethod(
    StorageManager.prototype,
    'estimate',
    function estimate(this: unknown) {
      if (!(this instanceof StorageManager)) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var part = partition();
      if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
      return Promise.resolve(estimateFor(part.key));
    },
  );

  if (hasDocument) {
    defineMethod(
      StorageManager.prototype,
      'persist',
      function persist(this: unknown) {
        if (!(this instanceof StorageManager)) {
          return Promise.reject(new TypeError('Illegal invocation'));
        }
        var part = partition();
        if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
        var state = 'prompt';
        try {
          var read = windowState(globalThis)['permissionGet'];
          if (typeof read === 'function') {
            state = String((read as (name: string) => unknown)('persistent-storage') || 'prompt');
          }
        } catch (error) {}
        if (state === 'denied') {
          return Promise.resolve(false);
        }
        shared.persisted[part.key] = true;
        return Promise.resolve(true);
      },
    );
  }

  defineInterface('StorageManager', StorageManager);
  var storageManager = Object.create(StorageManager.prototype) as object;

  // ---- IndexedDB (the bounded surface the storage cases use) --------------

  function bytesOf(value: unknown): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'object') {
      var sized = value as { size?: unknown; byteLength?: unknown };
      if (typeof sized.size === 'number') return sized.size;
      if (typeof sized.byteLength === 'number') return sized.byteLength;
      if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value as ArrayBufferView)) {
        return (value as ArrayBufferView).byteLength;
      }
      if (typeof value === 'string') return value.length * 2;
      try {
        return JSON.stringify(value).length * 2;
      } catch (error) {
        return 0;
      }
    }
    if (typeof value === 'string') return value.length * 2;
    return String(value).length * 2;
  }

  function later(callback: () => void): void {
    Promise.resolve().then(callback);
  }

  function fire(target: Record<string, unknown>, name: string, event: unknown): void {
    var handler = target['on' + name];
    if (typeof handler === 'function') {
      try {
        (handler as (event: unknown) => void).call(target, event);
      } catch (error) {}
    }
  }

  function createRequest(): Record<string, unknown> {
    return {
      result: undefined,
      error: null,
      readyState: 'pending',
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    };
  }

  function makeDb(
    namespace: string,
    record: IdbDatabaseRecord,
    quota: { get: () => number | null },
  ): Record<string, unknown> {
    var db: Record<string, unknown> = {
      name: record.name,
      version: record.version,
      objectStoreNames: {
        contains: function (name: unknown): boolean {
          return Object.prototype.hasOwnProperty.call(record.stores, String(name));
        },
        length: Object.keys(record.stores).length,
      },
      createObjectStore: function createObjectStore(name: unknown, options?: unknown) {
        var storeName = String(name);
        if (Object.prototype.hasOwnProperty.call(record.stores, storeName)) {
          throw new DOMException('The object store already exists.', 'ConstraintError');
        }
        var storeRecord: IdbStoreRecord = { entries: {} };
        record.stores[storeName] = storeRecord;
        record.size += 1024;
        void options;
        return {
          name: storeName,
          autoIncrement: false,
          keyPath: null,
          indexNames: { contains: function () { return false; } },
        };
      },
      deleteObjectStore: function deleteObjectStore(name: unknown) {
        var storeName = String(name);
        var removed = record.stores[storeName];
        if (removed !== undefined) {
          var entries = Object.keys(removed.entries);
          for (var index = 0; index < entries.length; index += 1) {
            record.size = Math.max(0, record.size - removed.entries[entries[index]!]!.size);
          }
          record.size = Math.max(0, record.size - 1024);
          delete record.stores[storeName];
        }
      },
      transaction: function transaction(stores: unknown, mode?: unknown) {
        return makeTransaction(namespace, record, stores, mode, quota);
      },
      close: function close() {},
    };
    void namespace;
    return db;
  }

  function makeTransaction(
    namespace: string,
    record: IdbDatabaseRecord,
    stores: unknown,
    mode: unknown,
    quota: { get: () => number | null },
  ): Record<string, unknown> {
    var pending: Array<{ store: string; key: string; value: unknown; size: number; request: Record<string, unknown> }> = [];
    var scheduled = false;
    var finished = false;
    var names: string[] = [];
    if (typeof stores === 'string') {
      names.push(stores);
    } else if (stores !== null && stores !== undefined && typeof (stores as { length?: unknown }).length === 'number') {
      for (var index = 0; index < (stores as { length: number }).length; index += 1) {
        names.push(String((stores as Record<number, unknown>)[index]));
      }
    }
    var txn: Record<string, unknown> = {
      error: null,
      mode: mode === 'readwrite' ? 'readwrite' : 'readonly',
      oncomplete: null,
      onabort: null,
      onerror: null,
      db: null,
      objectStore: function objectStore(name: unknown) {
        var storeName = String(name);
        if (!Object.prototype.hasOwnProperty.call(record.stores, storeName)) {
          throw new DOMException('The object store was not found.', 'NotFoundError');
        }
        return makeObjectStore(storeName);
      },
      abort: function abort() {
        if (finished) return;
        finished = true;
        txn['error'] = new DOMException('The transaction was aborted.', 'AbortError');
        later(function () {
          fire(txn, 'abort', { target: txn, currentTarget: txn });
        });
      },
    };

    function scheduleFlush(): void {
      if (scheduled || finished) return;
      scheduled = true;
      later(flush);
    }

    function flush(): void {
      scheduled = false;
      if (finished) return;
      var simulated = record.size;
      var changed: Record<string, Record<string, number>> = {};
      for (var index = 0; index < pending.length; index += 1) {
        var operation = pending[index]!;
        var storeRecord = record.stores[operation.store];
        if (storeRecord === undefined) continue;
        var previous = storeRecord.entries[operation.key];
        var previousSize = previous !== undefined ? previous.size : 0;
        simulated -= previousSize;
        var changedStore = changed[operation.store];
        if (changedStore === undefined) {
          changedStore = {};
          changed[operation.store] = changedStore;
        }
        var earlier = changedStore[operation.key];
        if (earlier !== undefined) simulated -= earlier;
        simulated += operation.size;
        changedStore[operation.key] = operation.size;
      }
      var limit = quota.get();
      if (limit !== null && limit !== undefined && simulated > limit) {
        finished = true;
        txn['error'] = quotaError();
        for (var errorIndex = 0; errorIndex < pending.length; errorIndex += 1) {
          var request = pending[errorIndex]!.request;
          request['error'] = txn['error'];
          request['readyState'] = 'done';
          fire(request, 'error', { target: request, currentTarget: request });
        }
        later(function () {
          fire(txn, 'error', { target: txn, currentTarget: txn });
          fire(txn, 'abort', { target: txn, currentTarget: txn });
        });
        return;
      }
      finished = true;
      for (var applyIndex = 0; applyIndex < pending.length; applyIndex += 1) {
        var applied = pending[applyIndex]!;
        var targetStore = record.stores[applied.store];
        if (targetStore === undefined) continue;
        targetStore.entries[applied.key] = { size: applied.size, value: applied.value };
        applied.request['result'] = applied.key;
        applied.request['readyState'] = 'done';
        fire(applied.request, 'success', { target: applied.request, currentTarget: applied.request });
      }
      record.size = simulated;
      later(function () {
        fire(txn, 'complete', { target: txn, currentTarget: txn });
      });
    }

    function makeObjectStore(storeName: string): Record<string, unknown> {
      function add(value: unknown, key?: unknown): Record<string, unknown> {
        var request = createRequest();
        if (finished) {
          request['error'] = new DOMException('The transaction has finished.', 'TransactionInactiveError');
          request['readyState'] = 'done';
          later(function () {
            fire(request, 'error', { target: request, currentTarget: request });
          });
          return request;
        }
        var entryKey = key === undefined || key === null ? String(pending.length + 1) : String(key);
        pending.push({
          store: storeName,
          key: entryKey,
          value: value,
          size: bytesOf(value),
          request: request,
        });
        scheduleFlush();
        return request;
      }
      return {
        name: storeName,
        add: add,
        put: add,
        get: function get(key: unknown) {
          var request = createRequest();
          later(function () {
            var storeRecord = record.stores[storeName];
            var entry = storeRecord !== undefined ? storeRecord.entries[String(key)] : undefined;
            request['result'] = entry !== undefined ? entry.value : undefined;
            request['readyState'] = 'done';
            fire(request, 'success', { target: request, currentTarget: request });
          });
          return request;
        },
        delete: function remove(key: unknown) {
          var request = createRequest();
          later(function () {
            var storeRecord = record.stores[storeName];
            if (storeRecord !== undefined) {
              var entry = storeRecord.entries[String(key)];
              if (entry !== undefined) {
                record.size = Math.max(0, record.size - entry.size);
                delete storeRecord.entries[String(key)];
              }
            }
            request['readyState'] = 'done';
            fire(request, 'success', { target: request, currentTarget: request });
          });
          return request;
        },
        clear: function clear() {
          var request = createRequest();
          later(function () {
            var storeRecord = record.stores[storeName];
            if (storeRecord !== undefined) {
              var keys = Object.keys(storeRecord.entries);
              for (var index = 0; index < keys.length; index += 1) {
                record.size = Math.max(0, record.size - storeRecord.entries[keys[index]!]!.size);
              }
              storeRecord.entries = {};
            }
            request['readyState'] = 'done';
            fire(request, 'success', { target: request, currentTarget: request });
          });
          return request;
        },
        count: function count() {
          var request = createRequest();
          later(function () {
            var storeRecord = record.stores[storeName];
            request['result'] = storeRecord !== undefined ? Object.keys(storeRecord.entries).length : 0;
            request['readyState'] = 'done';
            fire(request, 'success', { target: request, currentTarget: request });
          });
          return request;
        },
      };
    }
    void namespace;
    return txn;
  }

  function makeIndexedDB(
    namespace: string,
    quota: { get: () => number | null },
  ): Record<string, unknown> {
    return {
      open: function open(name: unknown, version?: unknown) {
        var request = createRequest();
        var databaseName = String(name);
        later(function () {
          var dbs = shared.idb[namespace];
          if (dbs === null || dbs === undefined) {
            dbs = {};
            shared.idb[namespace] = dbs;
          }
          var existing = dbs[databaseName];
          var oldVersion = 0;
          if (existing === undefined) {
            var requestedVersion =
              version === undefined || version === null ? 1 : Math.max(1, Math.floor(Number(version)));
            existing = {
              name: databaseName,
              version: isFinite(requestedVersion) && requestedVersion >= 1 ? requestedVersion : 1,
              stores: {},
              size: 0,
            };
            dbs[databaseName] = existing;
          } else {
            oldVersion = existing.version;
          }
          request['result'] = makeDb(namespace, existing, quota);
          if (oldVersion < existing.version) {
            request['readyState'] = 'done';
            fire(request, 'upgradeneeded', {
              target: request,
              currentTarget: request,
              oldVersion: oldVersion,
              newVersion: existing.version,
            });
          }
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
      deleteDatabase: function deleteDatabase(name: unknown) {
        var request = createRequest();
        var databaseName = String(name);
        later(function () {
          var dbs = shared.idb[namespace];
          if (dbs !== undefined) {
            delete dbs[databaseName];
          }
          request['result'] = undefined;
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
      databases: function databases() {
        return Promise.resolve([]);
      },
      cmp: function cmp(a: unknown, b: unknown) {
        if (a < (b as never)) return -1;
        if (a > (b as never)) return 1;
        return 0;
      },
    };
  }

  var mainQuota = { get: function (): number | null { return null; } };

  function currentIndexedDB(): Record<string, unknown> {
    var namespace = currentKey();
    if (namespace === '') return makeIndexedDB('opaque', mainQuota);
    return makeIndexedDB(namespace, mainQuota);
  }

  if ((globalThis as { indexedDB?: unknown }).indexedDB === undefined) {
    var partForIndexedDB = partition();
    if (!partForIndexedDB.opaque) {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: currentIndexedDB(),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }

  // ---- Storage Buckets ----------------------------------------------------

  function validBucketName(name: string): boolean {
    return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name);
  }

  function bucketMap(key: string): Record<string, BucketRecord> {
    var map = shared.buckets[key];
    if (map === null || map === undefined) {
      map = {};
      shared.buckets[key] = map;
    }
    return map;
  }

  var bucketRecords = new WeakMap<object, BucketRecord>();
  var bucketCacheStorage = new WeakMap<object, object>();
  var bucketFactories = new WeakMap<object, object>();

  function recordOf(receiver: unknown): BucketRecord | null {
    if (receiver === null || typeof receiver !== 'object') return null;
    var record = bucketRecords.get(receiver as object);
    return record === undefined ? null : record;
  }

  function liveRecord(receiver: unknown): BucketRecord | null {
    var record = recordOf(receiver);
    if (record === null) return null;
    if (record.deleted || bucketMap(currentKey())[record.name] !== record) return null;
    return record;
  }

  function makeBucketHandle(record: BucketRecord): object {
    var handle = Object.create(StorageBucket.prototype) as object;
    bucketRecords.set(handle, record);
    return handle;
  }

  function bucketUsage(record: BucketRecord): number {
    return Math.max(0, record.cacheBytes) + Math.max(0, namespaceSize(record.id));
  }

  function StorageBucket(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StorageBucket.prototype, Symbol.toStringTag, {
    value: 'StorageBucket',
    configurable: true,
  });

  defineAttribute(StorageBucket.prototype, 'name', function name(this: unknown) {
    var record = recordOf(this);
    if (record === null) throw new TypeError('Illegal invocation');
    return record.name;
  });

  defineMethod(
    StorageBucket.prototype,
    'persisted',
    function persisted(this: unknown) {
      var record = recordOf(this);
      if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (liveRecord(this) === null) return Promise.reject(unknownError());
      return Promise.resolve(record.persisted === true);
    },
  );

  if (hasDocument) {
    defineMethod(
      StorageBucket.prototype,
      'persist',
      function persist(this: unknown) {
        var record = recordOf(this);
        if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
        if (liveRecord(this) === null) return Promise.reject(unknownError());
        var part = partition();
        if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
        record.persisted = true;
        return Promise.resolve(true);
      },
    );
  }

  defineMethod(
    StorageBucket.prototype,
    'estimate',
    function estimate(this: unknown) {
      var record = recordOf(this);
      if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (liveRecord(this) === null) return Promise.reject(unknownError());
      var quota = record.quota !== null ? record.quota : ORIGIN_QUOTA;
      return Promise.resolve({
        usage: bucketUsage(record),
        quota: quota,
        usageDetails: {},
      });
    },
  );

  defineMethod(
    StorageBucket.prototype,
    'durability',
    function durability(this: unknown) {
      var record = recordOf(this);
      if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (liveRecord(this) === null) return Promise.reject(unknownError());
      return Promise.resolve(record.durability);
    },
  );

  defineMethod(
    StorageBucket.prototype,
    'expires',
    function expires(this: unknown) {
      var record = recordOf(this);
      if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (liveRecord(this) === null) return Promise.reject(unknownError());
      return Promise.resolve(record.expires);
    },
  );

  defineMethod(
    StorageBucket.prototype,
    'setExpires',
    function setExpires(this: unknown, expires: unknown) {
      var record = recordOf(this);
      if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (expires === undefined) {
        return Promise.reject(
          new TypeError(
            "Failed to execute 'setExpires' on 'StorageBucket': 1 argument required, but only 0 present.",
          ),
        );
      }
      if (liveRecord(this) === null) return Promise.reject(unknownError());
      var value = Number(expires);
      if (!isFinite(value)) return Promise.reject(new TypeError('Invalid expires value'));
      record.expires = value;
      return Promise.resolve(undefined);
    },
  );

  defineMethod(StorageBucket.prototype, 'getDirectory', function getDirectory() {
    return Promise.reject(new DOMException('The operation is not supported.', 'NotSupportedError'));
  });

  function CacheStorageView(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CacheStorageView.prototype, Symbol.toStringTag, {
    value: 'CacheStorage',
    configurable: true,
  });

  var cacheStorageRecords = new WeakMap<object, BucketRecord>();

  defineMethod(
    CacheStorageView.prototype,
    'open',
    function open(this: unknown, name: unknown) {
      if (this === null || typeof this !== 'object' || cacheStorageRecords.get(this as object) === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var record = cacheStorageRecords.get(this as object)!;
      if (record.deleted) return Promise.reject(unknownError());
      if (name === undefined) return Promise.reject(new TypeError('CacheStorage.open requires a name'));
      var cacheName = String(name);
      if (record.caches[cacheName] === undefined) record.caches[cacheName] = {};
      var cacheRecord = record.caches[cacheName]!;
      var cache = Object.create(CacheView.prototype) as object;
      cacheViews.set(cache as object, { record: record, cacheName: cacheName, entries: cacheRecord });
      return Promise.resolve(cache);
    },
  );

  defineMethod(CacheStorageView.prototype, 'has', function has(this: unknown, name: unknown) {
    if (this === null || typeof this !== 'object' || cacheStorageRecords.get(this as object) === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var record = cacheStorageRecords.get(this as object)!;
    return Promise.resolve(Object.prototype.hasOwnProperty.call(record.caches, String(name)));
  });

  defineMethod(CacheStorageView.prototype, 'delete', function remove(this: unknown, name: unknown) {
    if (this === null || typeof this !== 'object' || cacheStorageRecords.get(this as object) === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var record = cacheStorageRecords.get(this as object)!;
    var cacheName = String(name);
    var entries = record.caches[cacheName];
    if (entries === undefined) return Promise.resolve(false);
    var names = Object.keys(entries);
    for (var index = 0; index < names.length; index += 1) {
      record.cacheBytes = Math.max(0, record.cacheBytes - entries[names[index]!]!);
    }
    delete record.caches[cacheName];
    return Promise.resolve(true);
  });

  defineMethod(CacheStorageView.prototype, 'keys', function keys(this: unknown) {
    if (this === null || typeof this !== 'object' || cacheStorageRecords.get(this as object) === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var record = cacheStorageRecords.get(this as object)!;
    return Promise.resolve(Object.keys(record.caches));
  });

  function CacheView(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CacheView.prototype, Symbol.toStringTag, {
    value: 'Cache',
    configurable: true,
  });

  var cacheViews = new WeakMap<object, { record: BucketRecord; cacheName: string; entries: Record<string, number> }>();

  function responseSize(response: unknown): Promise<number> {
    try {
      if (response !== null && response !== undefined && typeof (response as { clone?: unknown }).clone === 'function') {
        var clone = (response as { clone: () => { text?: () => Promise<string> } }).clone();
        if (clone !== null && clone !== undefined && typeof clone.text === 'function') {
          return clone.text().then(function (text: string) {
            return text.length;
          });
        }
      }
    } catch (error) {}
    return Promise.resolve(String(response).length);
  }

  defineMethod(CacheView.prototype, 'put', function put(this: unknown, request: unknown, response: unknown) {
    var view =
      this !== null && typeof this === 'object' ? cacheViews.get(this as object) : undefined;
    if (view === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    var key = String(request);
    if (request !== null && typeof request === 'object' && typeof (request as { url?: unknown }).url === 'string') {
      key = String((request as { url: string }).url);
    }
    return responseSize(response).then(function (size: number) {
      var previous = view.entries[key] || 0;
      view.entries[key] = size;
      view.record.cacheBytes = Math.max(0, view.record.cacheBytes - previous + size);
    });
  });

  defineMethod(CacheView.prototype, 'delete', function remove(this: unknown, request: unknown) {
    var view =
      this !== null && typeof this === 'object' ? cacheViews.get(this as object) : undefined;
    if (view === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    var key = String(request);
    if (request !== null && typeof request === 'object' && typeof (request as { url?: unknown }).url === 'string') {
      key = String((request as { url: string }).url);
    }
    if (!Object.prototype.hasOwnProperty.call(view.entries, key)) return Promise.resolve(false);
    var size = view.entries[key]!;
    delete view.entries[key];
    view.record.cacheBytes = Math.max(0, view.record.cacheBytes - size);
    return Promise.resolve(true);
  });

  function bucketFactoryFor(record: BucketRecord): object {
    var existing = bucketFactories.get(record as unknown as object);
    if (existing !== undefined) return existing;
    var factory = makeIndexedDB(record.id, {
      get: function (): number | null {
        return record.quota;
      },
    });
    bucketFactories.set(record as unknown as object, factory);
    return factory;
  }

  defineAttribute(StorageBucket.prototype, 'indexedDB', function indexedDB(this: unknown) {
    var record = recordOf(this);
    if (record === null) throw new TypeError('Illegal invocation');
    if (liveRecord(this) === null) throw unknownError();
    return bucketFactoryFor(record);
  });

  defineAttribute(StorageBucket.prototype, 'caches', function caches(this: unknown) {
    var record = recordOf(this);
    if (record === null) throw new TypeError('Illegal invocation');
    if (liveRecord(this) === null) throw unknownError();
    var existing = bucketCacheStorage.get(record as unknown as object);
    if (existing !== undefined) return existing;
    var storage = Object.create(CacheStorageView.prototype) as object;
    cacheStorageRecords.set(storage, record);
    bucketCacheStorage.set(record as unknown as object, storage);
    return storage;
  });

  function StorageBucketManager(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StorageBucketManager.prototype, Symbol.toStringTag, {
    value: 'StorageBucketManager',
    configurable: true,
  });

  var bucketManager = Object.create(StorageBucketManager.prototype) as object;

  function managerRejects(receiver: unknown): Error | null {
    if (receiver !== bucketManager) return new TypeError('Illegal invocation');
    if (detached()) return new TypeError('The frame is detached.');
    if (partition().opaque) return securityError();
    return null;
  }

  defineMethod(
    StorageBucketManager.prototype,
    'open',
    function open(this: unknown, name: unknown, ...rest: unknown[]) {
      var invalid = managerRejects(this);
      if (invalid !== null) {
        return Promise.reject(invalid);
      }
      if (name === undefined) {
        return Promise.reject(
          new TypeError(
            "Failed to execute 'open' on 'StorageBucketManager': 1 argument required, but only 0 present.",
          ),
        );
      }
      var bucketName = String(name);
      if (!validBucketName(bucketName)) {
        return Promise.reject(new TypeError('Invalid bucket name'));
      }
      var options = rest.length > 0 && rest[0] !== undefined && rest[0] !== null
        ? (rest[0] as Record<string, unknown>)
        : {};
      var quotaValue: number | null = null;
      var quotaRaw = options['quota'];
      if (quotaRaw !== undefined) {
        var quotaNumber = Number(quotaRaw);
        if (
          !isFinite(quotaNumber) ||
          quotaNumber < 1 ||
          quotaNumber > Number.MAX_SAFE_INTEGER
        ) {
          return Promise.reject(new TypeError('Invalid bucket quota'));
        }
        quotaValue = Math.floor(quotaNumber);
      }
      var durabilityRaw = options['durability'];
      var durabilityValue: string | null = null;
      if (durabilityRaw !== undefined) {
        var durabilityText = String(durabilityRaw);
        if (durabilityText !== 'strict' && durabilityText !== 'relaxed') {
          return Promise.reject(new TypeError('Invalid bucket durability'));
        }
        durabilityValue = durabilityText;
      }
      var expiresValue: number | null = null;
      var expiresRaw = options['expires'];
      if (expiresRaw !== undefined) {
        var expiresNumber = Number(expiresRaw);
        if (isFinite(expiresNumber)) expiresValue = expiresNumber;
      }
      var persistedRaw = options['persisted'];
      var key = currentKey();
      var map = bucketMap(key);
      var record = map[bucketName];
      if (record === undefined) {
        shared.seq += 1;
        record = {
          id: key + '|b:' + bucketName + ':' + String(shared.seq),
          name: bucketName,
          quota: quotaValue,
          durability: durabilityValue !== null ? durabilityValue : 'relaxed',
          expires: expiresValue,
          persisted: persistedRaw === true,
          deleted: false,
          cacheBytes: 0,
          caches: {},
        };
        map[bucketName] = record;
      } else {
        if (quotaValue !== null) record.quota = quotaValue;
        if (durabilityValue !== null) record.durability = durabilityValue;
        if (expiresValue !== null) record.expires = expiresValue;
        if (persistedRaw !== undefined) record.persisted = persistedRaw === true;
      }
      return Promise.resolve(makeBucketHandle(record));
    },
  );

  defineMethod(StorageBucketManager.prototype, 'keys', function keys(this: unknown) {
    var invalid = managerRejects(this);
    if (invalid !== null) return Promise.reject(invalid);
    var map = bucketMap(currentKey());
    var names = Object.keys(map).filter(function (name) {
      return map[name] !== undefined && !map[name]!.deleted;
    });
    names.sort();
    return Promise.resolve(names);
  });

  var bucketDeleteMethod = function deleteBucket(this: unknown, name: unknown) {
    var invalid = managerRejects(this);
    if (invalid !== null) return Promise.reject(invalid);
    if (name === undefined) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'delete' on 'StorageBucketManager': 1 argument required, but only 0 present.",
        ),
      );
    }
    var bucketName = String(name);
    if (!validBucketName(bucketName)) {
      return Promise.reject(new TypeError('Invalid bucket name'));
    }
    var map = bucketMap(currentKey());
    var record = map[bucketName];
    if (record !== undefined) {
      record.deleted = true;
      delete map[bucketName];
    }
    return Promise.resolve(undefined);
  };
  nameGetter(bucketDeleteMethod, 'delete');
  defineMethod(StorageBucketManager.prototype, 'delete', bucketDeleteMethod);

  defineInterface('StorageBucketManager', StorageBucketManager);
  defineInterface('StorageBucket', StorageBucket);

  // ---- navigator.storage and navigator.storageBuckets --------------------

  var navigatorObject = (globalThis as { navigator?: object | null }).navigator;
  var navigatorPrototype: object | undefined;
  if (hasDocument) {
    var NavigatorCtor = (globalThis as { Navigator?: { prototype?: object } }).Navigator;
    navigatorPrototype = NavigatorCtor !== undefined ? NavigatorCtor.prototype : undefined;
  } else {
    var WorkerNavigatorCtor = (globalThis as { WorkerNavigator?: { prototype?: object } }).WorkerNavigator;
    navigatorPrototype = WorkerNavigatorCtor !== undefined ? WorkerNavigatorCtor.prototype : undefined;
  }

  function storageGetter(this: unknown): object {
    if (navigatorObject !== undefined && navigatorObject !== null && this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    return storageManager;
  }

  function storageBucketsGetter(this: unknown): object {
    if (navigatorObject !== undefined && navigatorObject !== null && this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    return bucketManager;
  }

  defineGetterMixin(navigatorPrototype, 'storage', storageGetter);
  defineGetterMixin(navigatorPrototype, 'storageBuckets', storageBucketsGetter);
  if (navigatorObject !== undefined && navigatorObject !== null) {
    try {
      if (navigatorPrototype === undefined || navigatorPrototype === null) {
        Object.defineProperty(navigatorObject, 'storage', {
          get: storageGetter,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(navigatorObject, 'storageBuckets', {
          get: storageBucketsGetter,
          enumerable: true,
          configurable: true,
        });
      }
    } catch (error) {}
  }

  // ---- helpers for the cache and service worker modules ------------------

  var state = windowState(globalThis) as Record<string, unknown>;
  state['storageKey'] = function (): string {
    return currentKey();
  };
  state['storageUsageAdd'] = function (kind: unknown, delta: unknown): void {
    var key = currentKey();
    if (key === '') return;
    var amount = Number(delta);
    if (!isFinite(amount) || amount === 0) return;
    var record = usageFor(key);
    var name = String(kind) as keyof UsageRecord;
    var next = Number(record[name] || 0) + amount;
    record[name] = Math.max(0, next);
  };
})();
