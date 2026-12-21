  var PROGRESS: Record<string, boolean> = {
    loadstart: true, progress: true, load: true, error: true, abort: true,
    loadend: true, timeout: true
  };

  function makeEvent(type: string, target: unknown, loaded: number, total: number): Event {
    if (typeof globalThis.__zipTrustedEvent !== 'function') {
      return { type: type, target: target, currentTarget: target } as unknown as Event;
    }
    var kind = PROGRESS[type] === true ? 'progress' : 'event';
    return globalThis.__zipTrustedEvent(kind, type, {
      lengthComputable: total > 0,
      loaded: loaded,
      total: total
    }, target) as unknown as Event;
  }

  // The announced length of a response, or zero when it has no
  // `Content-Length`: a ProgressEvent then reports `lengthComputable` false.
  function responseTotal(headers: [string, string][]): number {
    for (var index = 0; index < headers.length; index++) {
      if (headers[index]![0].toLowerCase() === 'content-length') {
        var value = Number(headers[index]![1]);
        return value > 0 && isFinite(value) ? value : 0;
      }
    }
    return 0;
  }

  function reportListenerError(error: unknown): void {
    if (typeof globalThis.__zipReportException === 'function') {
      globalThis.__zipReportException(error);
    }
  }

  function fire(request: ZipXhrRequest, type: string, loaded?: number, total?: number): void {
    var state = stateOf(request);
    var bytes = loaded === undefined ? state.text.length : loaded;
    var event = makeEvent(type, request, bytes, total === undefined ? bytes : total);
    // `XMLHttpRequest` inherits `EventTarget`, so its listeners run through the
    // event system of the realm, as the standard says.
    try {
      request.dispatchEvent(event);
    } catch (error) {
      // A listener that throws has no effect on the rest of the dispatch.
    }
  }

  function clearTimeoutTimer(state: XhrState): void {
    if (state.timeout_timer !== null && state.timeout_timer !== undefined &&
        typeof globalThis.clearTimeout === 'function') {
      globalThis.clearTimeout(state.timeout_timer as number | undefined);
    }
    state.timeout_timer = null;
  }

  // Stops the network request of a page request and forgets its timer.
  function cancelNetwork(request: ZipXhrRequest): void {
    var state = stateOf(request);
    if (state.id >= 0) {
      if (typeof globalThis.__zipFetchCancel === 'function') {
        globalThis.__zipFetchCancel(state.id);
      }
      if ((globalThis as unknown as ZipXhrGlobals).__zipXhrPending !== undefined &&
          (globalThis as unknown as ZipXhrGlobals).__zipXhrPending !== null &&
          typeof (globalThis as unknown as ZipXhrGlobals).__zipXhrPending!.delete === 'function') {
        (globalThis as unknown as { __zipXhrPending: Map<number, unknown> }).__zipXhrPending.delete(state.id);
      }
      if ((globalThis as unknown as ZipXhrGlobals).__zipXhrParts !== undefined &&
          (globalThis as unknown as ZipXhrGlobals).__zipXhrParts !== null &&
          typeof (globalThis as unknown as ZipXhrGlobals).__zipXhrParts!.delete === 'function') {
        (globalThis as unknown as { __zipXhrParts: Map<number, unknown> }).__zipXhrParts.delete(state.id);
      }
      state.id = -1;
    }
    ACTIVE.delete(request);
    clearTimeoutTimer(state);
  }

  // A timeout belongs to the request on the wire, so a host that distinguishes
  // network timers gets it through its own hook; another host uses the plain
  // timer of the page.
  function scheduleTimer(callback: () => void, delay: number): unknown {
    if (typeof globalThis.__zipRequestTimer === 'function') {
      return globalThis.__zipRequestTimer(callback, delay);
    }
    return globalThis.setTimeout(callback, delay);
  }

  function armTimeout(request: ZipXhrRequest, delay: number): void {
    var state = stateOf(request);
    clearTimeoutTimer(state);
    if (!(delay > 0) || typeof globalThis.setTimeout !== 'function') {
      return;
    }
    state.timeout_timer = scheduleTimer(function () {
      var current = stateOf(request);
      if (current !== state || current.sent !== true || current.readyState === 4) {
        return;
      }
      current.timeout_timer = null;
      handleTimeout(request);
    }, delay);
  }

  function handleTimeout(request: ZipXhrRequest): void {
    var state = stateOf(request);
    if (state.sent !== true || state.readyState === 4) {
      return;
    }
    cancelNetwork(request);
    state.sent = false;
    state.failed = true;
    state.document = null;
    state.status = 0;
    state.statusText = '';
    state.text = '';
    state.headers = [];
    state.responseUrl = '';
    setReadyState(request, 4);
    if (state.upload_complete !== true) {
      state.upload_complete = true;
      if (state.upload_events === true) {
        fireUpload(request, 'timeout');
        fireUpload(request, 'loadend');
      }
    }
    fire(request, 'timeout');
    fire(request, 'loadend');
  }

  function setReadyState(request: ZipXhrRequest, value: number): void {
    stateOf(request).readyState = value;
    fire(request, 'readystatechange');
  }

  // The upload object of a request: one listener list, and the handlers that
  // the upload cases attach. It is made on the first read of `upload`, so a
  // request that never reads it does no work for it. Its prototype is the
  // interface, because the event-order helper tests `instanceof`.
  function XMLHttpRequestUpload() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'XMLHttpRequestUpload': use 'new'");
    }
  }

  function makeUpload(owner: ZipXhrRequest): XhrUpload {
    var listeners = new Map<string, ((this: unknown, event: unknown) => void)[]>();
    var handlers: Record<string, unknown> = {};
    var upload = Object.create(XMLHttpRequestUpload.prototype) as XhrUpload;
    upload.__listeners = listeners;
    ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'].forEach(function (type: string) {
      Object.defineProperty(upload, 'on' + type, {
        get: function () { return handlers[type] || null; },
        set: function (value: unknown) {
          if (typeof value === 'function') {
            handlers[type] = value;
            var ownerState = STATE.get(owner);
            if (ownerState !== undefined) {
              ownerState.upload_listeners = true;
            }
          } else {
            handlers[type] = null;
          }
        },
        configurable: true
      });
    });
    upload.addEventListener = function (type: string, listener: (this: unknown, event: unknown) => void) {
      if (typeof listener !== 'function') return;
      var ownerState = STATE.get(owner);
      if (ownerState !== undefined) {
        ownerState.upload_listeners = true;
      }
      var key = String(type);
      var list = listeners.get(key);
      if (list === undefined) {
        list = [] as ((this: unknown, event: unknown) => void)[];
        listeners.set(key, list);
      }
      list.push(listener);
    };
    upload.removeEventListener = function (type: string, listener: (this: unknown, event: unknown) => void) {
      var list = listeners.get(String(type));
      if (list === undefined) return;
      var index = list.indexOf(listener);
      if (index !== -1) list.splice(index, 1);
    };
    return upload;
  }

  function fireUpload(request: ZipXhrRequest, type: string, total?: number, loaded?: number): void {
    var upload = request.__upload;
    if (upload === undefined) {
      return;
    }
    var moved = loaded === undefined ? 0 : loaded;
    var event = makeEvent(type, upload, moved, total === undefined ? 0 : total);
    var list = upload.__listeners.get(type);
    if (list !== undefined) {
      list.slice().forEach(function (listener: (this: unknown, event: unknown) => void) {
        try {
          listener.call(upload, event);
        } catch (error) {
          // A listener that throws has no effect on the rest of the dispatch.
        }
      });
    }
    var handler = upload['on' + type];
    if (typeof handler === 'function') {
      try {
        (handler as (this: unknown, event: unknown) => void).call(upload, event);
      } catch (error) {
        // Same rule as above.
        reportListenerError(error);
      }
    }
  }

