import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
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
    port?: SharedWorkerPortRecord | undefined;
    dispatchEvent?: (event: Event) => boolean;
  }
  interface SharedWorkerPortRecord {
    __zipWorkerId: number;
    __zipOnMessage: ((event: MessageEvent) => unknown) | null;
    dispatchEvent?: (event: Event) => boolean;
  }
  interface WorkerTimer {
    handle: number;
    worker: unknown;
    repeat: boolean;
  }
  var workers = new Map<unknown, WorkerRecord>();
  var timers = new Map<unknown, WorkerTimer>();

  function pageUrl() {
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

  function resolveUrl(input: unknown): string {
    var text = String(input);
    if (text.indexOf('blob:') === 0) return text;
    var base = pageUrl();
    if (typeof globalThis.URL === 'function') {
      try {
        return new globalThis.URL(text, base).href;
      } catch (error) {}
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

  function createWorker(
    name: string,
    isNew: boolean,
    count: number,
    url: unknown,
    shared: boolean,
    options: unknown,
  ): number {
    if (!isNew) {
      throw new TypeError("Failed to construct '" + name + "': use 'new'");
    }
    if (count < 1) {
      throw new TypeError("Failed to construct '" + name + "': 1 argument required");
    }
    var href = resolveUrl(url);
    var source = blobSource(href);
    var page =
      typeof zipHost.__zipPolicyPageUrl === 'function'
        ? zipHost.__zipPolicyPageUrl(typeof document === 'undefined' ? null : document)
        : '';
    var policy =
      typeof zipHost.__zipReferrerPolicyOf === 'function'
        ? zipHost.__zipReferrerPolicyOf(typeof document === 'undefined' ? null : document)
        : 'strict-origin-when-cross-origin';
    var optionsRecord = options as { type?: unknown };
    var isModule =
      options !== null &&
      typeof options === 'object' &&
      typeof optionsRecord.type === 'string' &&
      optionsRecord.type.toLowerCase() === 'module';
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
    var id = zipHost.__zipWorkerCreate(
      href,
      source,
      shared,
      page,
      policy,
      isModule,
      cspDocument,
      workerSecure,
    ) as number;
    if (!(id > 0)) {
      throw new TypeError('Failed to load worker script');
    }
    return id;
  }

  function Worker(this: WorkerRecord, url: unknown, options: unknown) {
    var id = createWorker(
      'Worker',
      new.target !== undefined,
      arguments.length,
      url,
      false,
      options,
    );
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
    this.__zipOnError = null;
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
    zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
  };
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
    zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, message, transfer);
  };
  SharedWorkerPort.prototype.start = function start(this: SharedWorkerPortRecord) {};
  SharedWorkerPort.prototype.close = function close(this: SharedWorkerPortRecord) {};
  Object.defineProperty(SharedWorkerPort.prototype, 'onmessage', {
    get: function (this: SharedWorkerPortRecord) {
      return this.__zipOnMessage;
    },
    set: function (this: SharedWorkerPortRecord, value: unknown) {
      this.__zipOnMessage =
        typeof value === 'function' ? (value as (event: MessageEvent) => unknown) : null;
    },
    configurable: true,
  });
  Object.defineProperty(SharedWorkerPort.prototype, Symbol.toStringTag, {
    value: 'MessagePort',
    configurable: true,
  });

  function SharedWorker(this: WorkerRecord, url: unknown, options: unknown) {
    var id = createWorker(
      'SharedWorker',
      new.target !== undefined,
      arguments.length,
      url,
      true,
      options,
    );
    this.__zipWorkerId = id;
    this.__zipPort = new (SharedWorkerPort as unknown as new (
      id: number,
    ) => SharedWorkerPortRecord)(id);
    this.port = this.__zipPort;
    workers.set(id, this);
  }
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorker.prototype, 'constructor', {
    value: SharedWorker,
    writable: true,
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
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var target = workerTarget(worker);
    var event = new globalThis.MessageEvent('message', { data: data });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    if (typeof target.__zipOnMessage === 'function') {
      try {
        target.__zipOnMessage(event);
      } catch (error) {}
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliverError'] = function (
    id: unknown,
    message: unknown,
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var target = workerTarget(worker) as WorkerRecord;
    var event = new globalThis.ErrorEvent('error', {
      message: String(message),
      cancelable: true,
    });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    if (target !== worker && typeof worker.dispatchEvent === 'function') {
      var workerEvent = new globalThis.ErrorEvent('error', {
        message: String(message),
        cancelable: true,
      });
      try {
        worker.dispatchEvent(workerEvent);
      } catch (error) {}
      if (typeof worker.__zipOnError === 'function') {
        try {
          worker.__zipOnError(workerEvent.message, '', 0, 0, null);
        } catch (error) {}
      }
    }
    if (typeof target.__zipOnError === 'function') {
      try {
        target.__zipOnError(event.message, '', 0, 0, null);
      } catch (error) {}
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
