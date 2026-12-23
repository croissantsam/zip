import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import {
  checkTransferPort,
  cloneNeedsFileList,
  commitTransferPorts,
  isTransferablePlatformObject,
  prepareCloneMessage,
  restoreFileLists,
} from './transfer';
(function () {
  'use strict';
  if ((zipHost.__zipWorkerPageInstalled as unknown) === true) {
    return;
  }
  (zipHost as unknown as Record<string, unknown>)['__zipWorkerPageInstalled'] = true;
  interface WorkerRecord {
    __zipWorkerId: number;
    __zipOnMessage: ((event: MessageEvent) => unknown) | null;
    __zipOnError:
      | ((
          message: string,
          source: string,
          lineno: number,
          colno: number,
          error: unknown,
        ) => unknown)
      | null;
    __zipPort?: SharedWorkerPortRecord | undefined;
    __zipShared?: boolean;
    port?: SharedWorkerPortRecord | undefined;
    dispatchEvent?: (event: Event) => boolean;
  }
  interface SharedWorkerPortRecord {
    __zipWorkerId: number;
    __zipClientId?: number;
    __zipOnMessage: ((event: MessageEvent) => unknown) | null;
    dispatchEvent?: (event: Event) => boolean;
  }
  interface WorkerCreateResult {
    id: number;
    clientId: number;
    mismatch: boolean;
  }
  interface WorkerTimer {
    handle: number;
    worker: unknown;
    repeat: boolean;
  }
  var workers = new Map<unknown, WorkerRecord>();
  var timers = new Map<unknown, WorkerTimer>();
  var sharedClients = new Map<number, SharedWorkerPortRecord>();

  function documentCharset(): string {
    if (typeof document !== 'undefined' && document !== null) {
      var charset = (document as unknown as { characterSet?: unknown }).characterSet;
      if (typeof charset === 'string') return charset.toLowerCase();
      var legacy = (document as unknown as { charset?: unknown }).charset;
      if (typeof legacy === 'string') return legacy.toLowerCase();
    }
    return 'utf-8';
  }
  var windows1252: Record<number, number> = {
    0x20ac: 0x80,
    0x201a: 0x82,
    0x0192: 0x83,
    0x201e: 0x84,
    0x2026: 0x85,
    0x2020: 0x86,
    0x2021: 0x87,
    0x02c6: 0x88,
    0x2030: 0x89,
    0x0160: 0x8a,
    0x2039: 0x8b,
    0x0152: 0x8c,
    0x017d: 0x8e,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95,
    0x2013: 0x96,
    0x2014: 0x97,
    0x02dc: 0x98,
    0x2122: 0x99,
    0x0161: 0x9a,
    0x203a: 0x9b,
    0x0153: 0x9c,
    0x017e: 0x9e,
    0x0178: 0x9f,
  };
  function legacyByte(code: number, charset: string): number | null {
    if (code <= 0x7f) return code;
    if (charset === 'windows-1252' || charset === 'cp1252') {
      if (windows1252[code] !== undefined) return windows1252[code]!;
      if (code >= 0xa0 && code <= 0xff) return code;
      return null;
    }
    if (charset === 'iso-8859-1' || charset === 'latin1' || charset === 'windows-1252') {
      return code <= 0xff ? code : null;
    }
    return null;
  }
  function encodeForDocumentEncoding(href: string): string {
    var charset = documentCharset();
    if (charset === '' || charset === 'utf-8') return href;
    var mark = href.indexOf('?');
    if (mark < 0) return href;
    var hashAt = href.indexOf('#', mark);
    var query = hashAt < 0 ? href.slice(mark + 1) : href.slice(mark + 1, hashAt);
    var tail = hashAt < 0 ? '' : href.slice(hashAt);
    var decoded: string;
    try {
      decoded = decodeURIComponent(query);
    } catch (error) {
      return href;
    }
    var out = '';
    for (var index = 0; index < decoded.length; index += 1) {
      var code = decoded.charCodeAt(index);
      if (code <= 0x7f) {
        out += decoded.charAt(index);
        continue;
      }
      var byte = legacyByte(code, charset);
      if (byte === null) {
        out += encodeURIComponent(decoded.charAt(index));
      } else {
        out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
      }
    }
    return href.slice(0, mark + 1) + out + tail;
  }

  function pageUrl() {
    if (
      typeof document !== 'undefined' &&
      typeof document.baseURI === 'string' &&
      document.baseURI !== ''
    ) {
      return document.baseURI;
    }
    if (
      typeof document !== 'undefined' &&
      typeof document.URL === 'string' &&
      document.URL !== ''
    ) {
      return document.URL;
    }
    if (typeof location !== 'undefined' && typeof location.href === 'string') {
      return location.href;
    }
    return '';
  }

  function pageOrigin(): string {
    if (windowState(globalThis)['opaqueOrigin'] === true) return 'null';
    var base = pageUrl();
    if (base.indexOf('data:') === 0) return 'null';
    if (typeof globalThis.URL === 'function') {
      try {
        return new globalThis.URL(base).origin || 'null';
      } catch (error) {
        return 'null';
      }
    }
    return 'null';
  }

  function partitionSite(): string {
    try {
      if (
        typeof globalThis.top !== 'undefined' &&
        globalThis.top !== null &&
        globalThis.top !== globalThis
      ) {
        var topUrl = String(globalThis.top.location.href);
        if (topUrl !== '') return new globalThis.URL(topUrl).origin || 'null';
      }
    } catch (error) {
      return pageOrigin();
    }
    return pageOrigin();
  }

  function crossOriginScript(href: string): boolean {
    if (href.indexOf('data:') === 0 || href.indexOf('blob:') === 0) return false;
    if (typeof globalThis.URL !== 'function') return false;
    var target: string;
    try {
      target = new globalThis.URL(href).origin || 'null';
    } catch (error) {
      return true;
    }
    var origin = pageOrigin();
    return origin === 'null' || origin !== target;
  }

  function resolveUrl(input: unknown): string {
    var text = String(input);
    if (text.indexOf('blob:') === 0) return text;
    var base = pageUrl();
    if (typeof globalThis.URL === 'function') {
      try {
        return encodeForDocumentEncoding(new globalThis.URL(text, base).href);
      } catch (error) {
        throw new globalThis.DOMException('Invalid URL', 'SyntaxError');
      }
    }
    return text;
  }

  function blobSource(href: string): string | null {
    if (href.indexOf('blob:') !== 0) return null;
    var blob =
      typeof zipHost.__zipObjectUrl === 'function' ? zipHost.__zipObjectUrl(href) : undefined;
    if (
      blob !== undefined &&
      blob !== null &&
      typeof globalThis.Blob === 'function' &&
      typeof (globalThis.Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
    ) {
      try {
        var bytes = new Uint8Array(
          (globalThis.Blob as unknown as { __bytes: (value: unknown) => ArrayBufferLike }).__bytes(
            blob,
          ),
        );
        return new globalThis.TextDecoder('utf-8').decode(bytes);
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  (zipHost as unknown as Record<string, unknown>)['__zipModuleLoadBlob'] = blobSource;
  function createWorker(
    name: string,
    isNew: boolean,
    count: number,
    url: unknown,
    shared: boolean,
    options: unknown,
  ): WorkerCreateResult {
    if (!isNew) {
      throw new TypeError("Failed to construct '" + name + "': use 'new'");
    }
    if (count < 1) {
      throw new TypeError("Failed to construct '" + name + "': 1 argument required");
    }
    var href = resolveUrl(url);
    var source = blobSource(href);
    var optionsRecord = options as { type?: unknown; name?: unknown };
    var typeValue =
      options !== null && typeof options === 'object' ? optionsRecord.type : undefined;
    var isModule = false;
    if (typeValue !== undefined) {
      var typeText = String(typeValue);
      if (typeText !== 'classic' && typeText !== 'module') {
        throw new TypeError('The provided value is not a valid WorkerType.');
      }
      isModule = typeText === 'module';
    }
    var page =
      typeof zipHost.__zipPolicyPageUrl === 'function'
        ? zipHost.__zipPolicyPageUrl(typeof document === 'undefined' ? null : document)
        : '';
    var policy =
      typeof zipHost.__zipReferrerPolicyOf === 'function'
        ? zipHost.__zipReferrerPolicyOf(typeof document === 'undefined' ? null : document)
        : 'strict-origin-when-cross-origin';
    var workerName =
      options !== null &&
      typeof options === 'object' &&
      optionsRecord.name !== undefined &&
      optionsRecord.name !== null
        ? String(optionsRecord.name)
        : shared && options !== null && options !== undefined && typeof options !== 'object'
          ? String(options)
          : '';
    var cspDocument =
      typeof document !== 'undefined' && document !== null
        ? document
        : zipHost.__zipCSPWorkerDocument || null;
    if (typeof zipHost.__zipMixedContentURL === 'function') {
      var mixedWorker = zipHost.__zipMixedContentURL(href, 'worker', cspDocument) as string | null;
      if (mixedWorker === null) {
        throw new TypeError('Failed to load worker script');
      }
      href = mixedWorker;
    }
    if (cspDocument !== null && typeof zipHost.__zipCSPAllowFetch === 'function') {
      if (zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', href, {}) === false) {
        throw new TypeError('Failed to load worker script');
      }
      var importMatch = /[?&]import_url=([^&#]*)/.exec(href);
      if (importMatch) {
        var importTarget: string | null = null;
        try {
          importTarget = decodeURIComponent(importMatch[1]!);
        } catch (error) {
          importTarget = null;
        }
        if (importTarget !== null && typeof zipHost.__zipMixedContentURL === 'function') {
          var mixedImport = zipHost.__zipMixedContentURL(importTarget, 'script', cspDocument) as
            | string
            | null;
          if (mixedImport === null) {
            throw new TypeError('Failed to load worker script');
          }
          importTarget = mixedImport;
        }
        if (
          importTarget !== null &&
          zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', importTarget, {}) === false
        ) {
          throw new TypeError('Failed to load worker script');
        }
        if (importTarget !== null && typeof zipHost.__zipFetchSync === 'function') {
          var current = importTarget;
          var allowed = false;
          for (var hops = 0; hops < 20; hops++) {
            var answer = zipHost.__zipFetchSync(
              'GET',
              current,
              '',
              null,
              'manual',
              page,
              policy,
              '',
              'same-origin',
              'no-cors',
              false,
              false,
              page,
            ) as unknown[] | null;
            if (!answer) break;
            var status = answer[1] as number;
            if (status >= 300 && status <= 399) {
              var location = '';
              var rows = String(answer[3] || '').split('\n');
              for (var row = 0; row < rows.length; row++) {
                var parts = rows[row]!.split('\u0000');
                if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
                  location = parts[1]!;
                  break;
                }
              }
              if (!location) break;
              var next = new URL(location, current).href;
              if (zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', next, {}) === false) {
                break;
              }
              current = next;
              continue;
            }
            allowed = status >= 200 && status < 300;
            break;
          }
          if (!allowed) throw new TypeError('Failed to load worker script');
        }
      }
    }
    var secureContextOf = windowState(globalThis)['secureContextOf'] as
      | ((doc?: unknown) => boolean | null)
      | undefined;
    var workerSecure = typeof secureContextOf === 'function' ? secureContextOf(cspDocument) : true;
    var perfBase =
      typeof globalThis.performance === 'object' &&
      globalThis.performance !== null &&
      typeof globalThis.performance.now === 'function'
        ? Number(globalThis.performance.now()) || 0
        : 0;
    var dateBase = Date.now();
    var forceFailure = crossOriginScript(href);
    var sharedKey = '';
    var credentials = 'same-origin';
    var extendedLifetime = false;
    var credentialsValue =
      options !== null && typeof options === 'object'
        ? (options as { credentials?: unknown }).credentials
        : undefined;
    if (credentialsValue !== undefined) {
      credentials = String(credentialsValue);
      if (credentials !== 'omit' && credentials !== 'same-origin' && credentials !== 'include') {
        throw new TypeError('The provided value is not a valid RequestCredentials.');
      }
    }
    var credentialOption = credentials;
    if (!isModule) {
      credentials = 'same-origin';
    }
    if (shared) {
      var extendedValue =
        options !== null && typeof options === 'object'
          ? (options as { extendedLifetime?: unknown }).extendedLifetime
          : undefined;
      extendedLifetime = extendedValue === true;
      sharedKey = partitionSite() + '\n' + pageOrigin() + '\n' + href + '\n' + workerName;
      var existing = zipHost.__zipSharedWorkerLookup(
        sharedKey,
        isModule,
        credentialOption,
        extendedLifetime,
      ) as unknown[] | null | undefined;
      if (existing !== null && existing !== undefined) {
        var existingId = Number(existing[0]) || 0;
        if (Number(existing[1]) !== 0) {
          return { id: 0, clientId: 0, mismatch: true };
        }
        var existingClient = Number(zipHost.__zipWorkerAddClient(existingId)) || 0;
        return { id: existingId, clientId: existingClient, mismatch: false };
      }
    }
    var allowHid = (globalThis as unknown as Record<string, unknown>)['__zipPolicyAllowsHid'];
    var hidAllowed =
      typeof allowHid === 'function' ? (allowHid as () => boolean)() === true : false;
    var id = zipHost.__zipWorkerCreate(
      href,
      forceFailure ? null : source,
      shared,
      page,
      policy,
      isModule,
      cspDocument,
      workerSecure,
      workerName,
      perfBase,
      dateBase,
      forceFailure,
      credentials,
      (function () {
        var topObject = (globalThis as { top?: unknown }).top;
        if (topObject === undefined) {
          return (
            (zipHost as unknown as { __zipWorkerTopLevel?: boolean }).__zipWorkerTopLevel === true
          );
        }
        return topObject === globalThis;
      })(),
      hidAllowed,
    ) as number;
    if (!(id > 0)) {
      throw new TypeError('Failed to load worker script');
    }
    if (shared) {
      var createdClient = Number(zipHost.__zipWorkerAddClient(id)) || 0;
      zipHost.__zipSharedWorkerRegister(
        sharedKey,
        id,
        isModule,
        credentialOption,
        extendedLifetime,
      );
      return { id: id, clientId: createdClient, mismatch: false };
    }
    return { id: id, clientId: 0, mismatch: false };
  }

  function portPeersOf(): WeakMap<object, unknown> | null {
    var peers = (zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'];
    if (peers !== undefined && peers !== null) return peers as WeakMap<object, unknown>;
    var globalPeers = (globalThis as unknown as Record<string, unknown>)['__zipMessagePortPeers'];
    if (globalPeers !== undefined && globalPeers !== null)
      return globalPeers as WeakMap<object, unknown>;
    return null;
  }
  function transferPorts(transfer: unknown): unknown[] {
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
    if (!isFinite(length) || length < 0) {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var peers = portPeersOf();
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
        (typeof globalThis.ArrayBuffer === 'function' && item instanceof globalThis.ArrayBuffer) ||
        (typeof globalThis.ArrayBuffer === 'function' &&
          typeof globalThis.ArrayBuffer.isView === 'function' &&
          globalThis.ArrayBuffer.isView(item))
      ) {
        continue;
      }
      if (typeof globalThis.DOMException === 'function') {
        throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
      }
      throw new TypeError('The object cannot be transferred.');
    }
    return ports;
  }

  function Worker(this: WorkerRecord, url: unknown, options: unknown) {
    var created = createWorker(
      'Worker',
      new.target !== undefined,
      arguments.length,
      url,
      false,
      options,
    );
    var id = created.id;
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
    this.__zipOnError = null;
    this.__zipShared = false;
    workers.set(id, this);
  }

  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(Worker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(Worker.prototype, 'constructor', {
    value: Worker,
    writable: true,
    configurable: true,
  });
  Worker.prototype.postMessage = function postMessage(
    this: WorkerRecord,
    message: unknown,
    transfer: unknown,
  ) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
      );
    }
    var ports = transferPorts(arguments.length > 1 ? transfer : undefined);
    var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
    try {
      zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, outgoing, transfer, ports);
      commitTransferPorts(ports);
    } catch (error) {
      if (cloneNeedsFileList(error)) {
        try {
          zipHost.__zipWorkerPostToWorker(
            this.__zipWorkerId,
            prepareCloneMessage(message, ports),
            transfer,
            ports,
          );
          commitTransferPorts(ports);
          return;
        } catch (retryError) {
          throw cloneError(retryError);
        }
      }
      throw cloneError(error);
    }
  };
  function isCloneFailure(text: string): boolean {
    return (
      text.indexOf('DataCloneError') >= 0 ||
      text.indexOf('could not be cloned') >= 0 ||
      text.indexOf('cannot be transferred') >= 0 ||
      text.indexOf('could not be serialized') >= 0
    );
  }
  function cloneError(error: unknown): unknown {
    if (typeof globalThis.DOMException === 'function' && error instanceof globalThis.DOMException) {
      return error;
    }
    var text =
      error && (error as { message?: unknown }).message !== undefined
        ? String((error as { message?: unknown }).message)
        : 'The object could not be cloned.';
    if (!isCloneFailure(text)) return error;
    return new globalThis.DOMException(text.replace(/^DataCloneError: /, ''), 'DataCloneError');
  }
  Worker.prototype.terminate = function terminate(this: WorkerRecord) {
    zipHost.__zipWorkerTerminate(this.__zipWorkerId);
  };
  Object.defineProperty(Worker.prototype, 'onmessage', {
    get: function (this: WorkerRecord) {
      return this.__zipOnMessage;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnMessage =
        typeof value === 'function' ? (value as (event: MessageEvent) => unknown) : null;
    },
    configurable: true,
  });
  Object.defineProperty(Worker.prototype, 'onerror', {
    get: function (this: WorkerRecord) {
      return this.__zipOnError;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnError =
        typeof value === 'function'
          ? (value as (
              message: string,
              source: string,
              lineno: number,
              colno: number,
              error: unknown,
            ) => unknown)
          : null;
    },
    configurable: true,
  });
  Object.defineProperty(Worker.prototype, Symbol.toStringTag, {
    value: 'Worker',
    configurable: true,
  });
  (globalThis as unknown as Record<string, unknown>)['Worker'] = Worker;

  function SharedWorkerPort(this: SharedWorkerPortRecord, id: number) {
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
  }
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorkerPort.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorkerPort.prototype, 'constructor', {
    value: SharedWorkerPort,
    writable: true,
    configurable: true,
  });
  SharedWorkerPort.prototype.postMessage = function postMessage(
    this: SharedWorkerPortRecord,
    message: unknown,
    transfer: unknown,
  ) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
      );
    }
    var ports = transferPorts(arguments.length > 1 ? transfer : undefined);
    var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
    var clientId = this.__zipClientId || 0;
    try {
      zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, outgoing, transfer, ports, clientId);
      commitTransferPorts(ports);
    } catch (error) {
      if (cloneNeedsFileList(error)) {
        try {
          zipHost.__zipWorkerPostToWorker(
            this.__zipWorkerId,
            prepareCloneMessage(message, ports),
            transfer,
            ports,
            clientId,
          );
          commitTransferPorts(ports);
          return;
        } catch (retryError) {
          throw cloneError(retryError);
        }
      }
      throw cloneError(error);
    }
  };
  SharedWorkerPort.prototype.start = function start(this: SharedWorkerPortRecord) {};
  SharedWorkerPort.prototype.close = function close(this: SharedWorkerPortRecord) {};
  Object.defineProperty(SharedWorkerPort.prototype, 'onmessage', {
    get: function (this: SharedWorkerPortRecord) {
      return this.__zipOnMessage;
    },
    set: function (this: SharedWorkerPortRecord, value: unknown) {
      if (typeof value === 'function') {
        this.__zipOnMessage = value as (event: MessageEvent) => unknown;
      } else if (
        value !== null &&
        typeof value === 'object' &&
        typeof (value as { handleEvent?: unknown }).handleEvent === 'function'
      ) {
        this.__zipOnMessage = value as unknown as (event: MessageEvent) => unknown;
      } else {
        this.__zipOnMessage = null;
      }
    },
    configurable: true,
  });
  Object.defineProperty(SharedWorkerPort.prototype, Symbol.toStringTag, {
    value: 'MessagePort',
    configurable: true,
  });

  function SharedWorker(this: WorkerRecord, url: unknown, options: unknown) {
    var created = createWorker(
      'SharedWorker',
      new.target !== undefined,
      arguments.length,
      url,
      true,
      options,
    );
    var id = created.id;
    this.__zipWorkerId = id;
    this.__zipShared = true;
    var port = new (SharedWorkerPort as unknown as new (id: number) => SharedWorkerPortRecord)(id);
    port.__zipClientId = created.clientId;
    this.__zipPort = port;
    workers.set(id, this);
    if (created.mismatch) {
      var self = this;
      if (typeof globalThis.setTimeout === 'function') {
        globalThis.setTimeout(function () {
          dispatchWorkerErrorEvent(self, new globalThis.Event('error'));
        }, 0);
      }
      return;
    }
    if (created.clientId > 0) sharedClients.set(created.clientId, port);
  }
  Object.defineProperty(SharedWorker.prototype, 'port', {
    get: function (this: WorkerRecord) {
      return this.__zipPort;
    },
    enumerable: true,
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorker.prototype, 'constructor', {
    value: SharedWorker,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(SharedWorker.prototype, 'onerror', {
    get: function (this: WorkerRecord) {
      return this.__zipOnError;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnError =
        typeof value === 'function' ? (value as unknown as WorkerRecord['__zipOnError']) : null;
    },
    configurable: true,
  });
  Object.defineProperty(SharedWorker.prototype, Symbol.toStringTag, {
    value: 'SharedWorker',
    configurable: true,
  });
  Object.defineProperty(globalThis, 'SharedWorker', {
    value: SharedWorker,
    writable: true,
    configurable: true,
  });

  function workerTarget(worker: WorkerRecord): WorkerRecord | SharedWorkerPortRecord {
    return worker.__zipPort !== undefined ? worker.__zipPort : worker;
  }
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliver'] = function (
    id: unknown,
    data: unknown,
    ports: unknown,
    clientId: unknown,
  ) {
    var target: WorkerRecord | SharedWorkerPortRecord | undefined;
    if (typeof clientId === 'number' && clientId > 0) {
      target = sharedClients.get(clientId);
      if (target === undefined) return;
    } else {
      var worker = workers.get(id);
      if (worker === undefined) {
        var swDeliver = (globalThis as unknown as Record<string, unknown>)['__zipSwDeliver'];
        if (typeof swDeliver === 'function') {
          (swDeliver as (id: unknown, data: unknown, ports: unknown) => void)(id, data, ports);
        }
        return;
      }
      target = workerTarget(worker);
    }
    var list = Array.isArray(ports) ? ports : [];
    var event = new globalThis.MessageEvent('message', {
      data: restoreFileLists(data, list),
      ports: list,
    });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    var handler = target.__zipOnMessage as unknown;
    if (typeof handler === 'function') {
      try {
        (handler as { call: (thisArg: unknown, event: MessageEvent) => unknown }).call(
          target,
          event,
        );
      } catch (error) {}
    } else if (
      handler !== null &&
      handler !== undefined &&
      typeof (handler as { handleEvent?: unknown }).handleEvent === 'function'
    ) {
      try {
        (handler as { handleEvent: (event: MessageEvent) => unknown }).handleEvent(event);
      } catch (error) {}
    }
  };
  function markEventTrusted(event: Event): void {
    var trust = windowState(globalThis)['trustEvent'];
    if (typeof trust === 'function') {
      (trust as (event: unknown) => unknown)(event);
    }
  }
  function dispatchWorkerErrorEvent(target: WorkerRecord, event: Event): void {
    markEventTrusted(event);
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    if (typeof target.__zipOnError === 'function') {
      try {
        var onError = target.__zipOnError as unknown as {
          call: (thisArg: unknown, event: ErrorEvent) => unknown;
        };
        if (onError.call(target, event as unknown as ErrorEvent) === true) {
          event.preventDefault();
        }
      } catch (error) {}
    }
  }
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliverError'] = function (
    id: unknown,
    message: unknown,
    filename: unknown,
    lineno: unknown,
    colno: unknown,
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var event = new globalThis.ErrorEvent('error', {
      message: String(message === undefined || message === null ? '' : message),
      filename: String(filename === undefined || filename === null ? '' : filename),
      lineno: Number(lineno) || 0,
      colno: Number(colno) || 0,
      error: null,
      cancelable: true,
    });
    dispatchWorkerErrorEvent(worker, event);
    if (typeof globalThis.dispatchEvent === 'function') {
      void Promise.resolve().then(function () {
        if (event.defaultPrevented) return;
        var windowEvent = new globalThis.ErrorEvent('error', {
          message: event.message,
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          error: null,
          cancelable: true,
        });
        markEventTrusted(windowEvent);
        try {
          globalThis.dispatchEvent(windowEvent);
        } catch (error) {}
      });
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliverPlainError'] = function (
    id: unknown,
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var event = new globalThis.Event('error');
    dispatchWorkerErrorEvent(worker, event);
    if (worker.__zipPort !== undefined) {
      dispatchWorkerErrorEvent(
        worker.__zipPort as unknown as WorkerRecord,
        new globalThis.Event('error'),
      );
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerPageSetTimer'] = function (
    workerId: unknown,
    token: unknown,
    delay: number,
    repeat: boolean,
  ) {
    var callback = function () {
      if (!repeat) timers.delete(token);
      if (typeof zipHost.__zipWorkerTimerFire === 'function') {
        zipHost.__zipWorkerTimerFire(token);
      }
    };
    var handle = repeat
      ? globalThis.setInterval(callback, delay)
      : globalThis.setTimeout(callback, delay);
    timers.set(token, { handle: handle, worker: workerId, repeat: repeat });
    return handle;
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerPageClearTimer'] = function (
    token: unknown,
  ) {
    var entry = timers.get(token);
    if (entry === undefined) return;
    timers.delete(token);
    if (entry.repeat && typeof globalThis.clearInterval === 'function') {
      globalThis.clearInterval(entry.handle);
    } else {
      globalThis.clearTimeout(entry.handle);
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerClearTimers'] = function (
    workerId: unknown,
  ) {
    var tokens: unknown[] = [];
    timers.forEach(function (entry: WorkerTimer, token: unknown) {
      if (entry.worker === workerId) tokens.push(token);
    });
    for (var index = 0; index < tokens.length; index += 1) {
      var entry = timers.get(tokens[index]);
      timers.delete(tokens[index]);
      if (entry !== undefined) globalThis.clearTimeout(entry.handle);
    }
  };
})();
