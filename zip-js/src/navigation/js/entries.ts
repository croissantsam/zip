  interface NavigationRecord {
    url: string;
    key: string;
    id: string;
    index: number;
    state: unknown;
    sameDocument: boolean;
    detached: boolean;
    scrollY?: number | undefined;
    documentId?: unknown;
    referrerPolicy?: string;
    srcdoc?: string;
    [key: string]: unknown;
  }
  interface NavCurrentEntryChangeInit {
    from?: unknown;
    navigationType?: string | null;
    [key: string]: unknown;
  }
  interface NavigateEventInit {
    destination?: NavigationDestination | undefined;
    signal?: AbortSignal | undefined;
    navigationType?: string | undefined;
    canIntercept?: boolean | undefined;
    cancelable?: boolean | undefined;
    userInitiated?: boolean | undefined;
    hashChange?: boolean | undefined;
    formData?: unknown;
    downloadRequest?: unknown;
    info?: unknown;
    sourceElement?: Element | null | undefined;
    hasUAVisualTransition?: boolean | undefined;
    [key: string]: unknown;
  }
  interface NavigateEventOptions {
    handler?: unknown;
    scroll?: string | (() => void);
    focusReset?: string;
    precommitHandler?: unknown;
    [key: string]: unknown;
  }
  var RECORDS = new WeakMap<object, NavigationRecord>();
  function recordOf(entry: unknown): NavigationRecord {
    var record = RECORDS.get(entry as object);
    if (record === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return record;
  }

  function currentDocumentPolicy() {
    try {
      if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
        return globalThis.__zipReferrerPolicyOf(globalThis.document) as string;
      }
      if (globalThis.document &&
          typeof (globalThis.document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy === 'string' &&
          (globalThis.document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy !== '') {
        return (globalThis.document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy as string;
      }
    } catch (error) {}
    return '';
  }

  function entryURL(record: NavigationRecord): string | null {
    if (record.detached) return '';
    if (record.referrerPolicy === 'no-referrer' &&
        record.documentId !== undefined &&
        record.documentId !== currentDocumentId) {
      return null;
    }
    return record.url;
  }

  function createEntry(url: unknown, key: unknown, id: unknown, state: unknown, sameDocument: boolean) {
    var entry = new NavigationHistoryEntry(INTERNAL);
    RECORDS.set(entry, {
      url: String(url),
      key: String(key),
      id: String(id),
      index: 0,
      state: copyState(state),
      sameDocument: sameDocument !== false,
      detached: false,
      scrollY: undefined,
      documentId: currentDocumentId,
      referrerPolicy: currentDocumentPolicy()
    });
    return entry;
  }

  class NavigationCurrentEntryChangeEvent extends Event {
    declare __navigationType: string | null;
    declare __from: unknown;
    constructor(type: string, eventInitDict: NavCurrentEntryChangeInit) {
      if (eventInitDict === undefined || eventInitDict === null ||
          typeof eventInitDict !== 'object') {
        throw new TypeError('NavigationCurrentEntryChangeEventInit is required');
      }
      if (eventInitDict.from === undefined) {
        throw new TypeError('The from member is required');
      }
      var navigationType = eventInitDict.navigationType === undefined
        ? null : eventInitDict.navigationType;
      if (navigationType !== null && navigationType !== 'push' &&
          navigationType !== 'replace' && navigationType !== 'traverse' &&
          navigationType !== 'reload') {
        throw new TypeError('Invalid navigationType');
      }
      super(type, eventInitDict as EventInit);
      this.__navigationType = navigationType;
      this.__from = eventInitDict.from;
    }
    get navigationType() { return this.__navigationType; }
    get from() { return this.__from; }
  }
  Object.defineProperty(NavigationCurrentEntryChangeEvent.prototype, Symbol.toStringTag, {
    value: 'NavigationCurrentEntryChangeEvent', configurable: true
  });

  class NavigationActivation {
    declare __entry: NavigationHistoryEntry | null;
    declare __from: NavigationHistoryEntry | null;
    declare __navigationType: string | null;
    constructor(entry: NavigationHistoryEntry | null, from: NavigationHistoryEntry | null, navigationType: string | null) {
      this.__entry = entry;
      this.__from = from;
      this.__navigationType = navigationType;
    }
    get entry() { return this.__entry; }
    get from() { return this.__from; }
    get navigationType() { return this.__navigationType; }
  }
  Object.defineProperty(NavigationActivation.prototype, Symbol.toStringTag, {
    value: 'NavigationActivation', configurable: true
  });

  class NavigationDestination {
    declare __record: NavigationRecord;
    constructor(record: NavigationRecord) {
      this.__record = record;
    }
    get url() { return this.__record.url; }
    get key() { return this.__record.detached ? '' : this.__record.key; }
    get id() { return this.__record.detached ? '' : this.__record.id; }
    get index() { return this.__record.detached ? -1 : this.__record.index; }
    get sameDocument() { return this.__record.sameDocument !== false; }
    getState() { return copyState(this.__record.state); }
  }
  Object.defineProperty(NavigationDestination.prototype, Symbol.toStringTag, {
    value: 'NavigationDestination', configurable: true
  });

  class NavigateEvent extends Event {
    declare __navigationType: string;
    declare __destination: NavigationDestination;
    declare __canIntercept: boolean;
    declare __cancelable: boolean;
    declare __userInitiated: boolean;
    declare __hashChange: boolean;
    declare __signal: AbortSignal;
    declare __formData: unknown;
    declare __downloadRequest: unknown;
    declare __info: unknown;
    declare __sourceElement: Element | null;
    declare __hasUAVisualTransition: boolean;
    declare __intercepted: boolean;
    declare __handled: Promise<unknown>;
    declare __handlers: Array<(...args: unknown[]) => unknown>;
    declare __precommitHandlers: Array<(...args: unknown[]) => unknown>;
    declare __precommitPromises: Array<Promise<unknown>>;
    declare __hasPrecommit: boolean;
    declare __precommitOpen: boolean;
    declare __focusReset: string;
    declare __focusGeneration: number;
    declare __fromAPI: boolean;
    declare __fromEntry: unknown;
    declare __redirectHistory: unknown;
    declare __scroll: (() => void) | null;
    declare __scrollMode: string;
    declare __scrollDone: boolean;
    declare __scrollRestore: unknown;
    declare __scrollGeneration: number;
    declare __dispatchComplete: boolean;
    declare __finished: boolean;
    declare __trusted: boolean;
    declare __zipWindow: Window | undefined;
    declare __zipController: AbortController | null | undefined;
    declare __zipAddress: string | undefined;
    declare __transitionReject: ((error: unknown) => void) | null;
    declare __transition?: NavigationTransition;
    declare __transitionResolve?: ((value: unknown) => void) | undefined;
    declare __transitionResolveCommitted?: ((entry: unknown) => void) | undefined;
    declare __transitionRejectCommitted?: ((error: unknown) => void) | undefined;
    declare __resolveCommitted?: ((entry: NavigationHistoryEntry) => void) | undefined;
    declare __rejectCommitted?: ((error: unknown) => void) | undefined;
    constructor(type: string, eventInitDict: NavigateEventInit) {
      if (eventInitDict === undefined || eventInitDict === null ||
          typeof eventInitDict !== 'object') {
        throw new TypeError('NavigateEventInit is required');
      }
      if (eventInitDict.destination === undefined) {
        throw new TypeError('The destination member is required');
      }
      if (eventInitDict.signal === undefined) {
        throw new TypeError('The signal member is required');
      }
      var init = eventInitDict;
      var navigationType = init.navigationType === undefined ? 'push' : init.navigationType;
      if (navigationType !== 'push' && navigationType !== 'replace' &&
          navigationType !== 'traverse' && navigationType !== 'reload') {
        throw new TypeError('Invalid navigationType');
      }
      super(type, init as EventInit);
      this.__navigationType = navigationType;
      this.__destination = init.destination!;
      this.__canIntercept = init.canIntercept === true;
      this.__cancelable = init.cancelable === true;
      this.__userInitiated = init.userInitiated === true;
      this.__hashChange = init.hashChange === true;
      this.__signal = init.signal!;
      this.__formData = init.formData === undefined ? null : init.formData;
      this.__downloadRequest = init.downloadRequest === undefined ? null : init.downloadRequest;
      this.__info = init.info;
      this.__sourceElement = init.sourceElement === undefined ? null : init.sourceElement;
      this.__hasUAVisualTransition = init.hasUAVisualTransition === true;
      this.__intercepted = false;
      this.__handled = Promise.resolve();
      this.__handlers = [];
      this.__precommitHandlers = [];
      this.__precommitPromises = [];
      this.__hasPrecommit = false;
      this.__precommitOpen = false;
      this.__focusReset = 'after-transition';
      this.__focusGeneration = 0;
      this.__fromAPI = false;
      this.__fromEntry = null;
      this.__redirectHistory = null;
      this.__scroll = null;
      this.__scrollMode = 'auto';
      this.__scrollDone = false;
      this.__scrollRestore = undefined;
      this.__scrollGeneration = 0;
      this.__dispatchComplete = false;
      this.__finished = false;
      this.__trusted = false;
    }
    get navigationType() { return this.__navigationType; }
    get destination() { return this.__destination; }
    get canIntercept() { return this.__canIntercept; }
    get userInitiated() { return this.__userInitiated; }
    get hashChange() { return this.__hashChange; }
    get signal() { return this.__signal; }
    get formData() { return this.__formData; }
    get downloadRequest() { return this.__downloadRequest; }
    get info() { return this.__info; }
    get sourceElement() { return this.__sourceElement; }
    get hasUAVisualTransition() { return this.__hasUAVisualTransition; }
    intercept(options?: NavigateEventOptions) {
      if (this.__canIntercept !== true) {
        throw new DOMException('The navigation cannot be intercepted', 'SecurityError');
      }
      if (this.__dispatchComplete === true) {
        throw new DOMException('The navigation event is no longer being dispatched', 'InvalidStateError');
      }
      var owner = this.__zipWindow;
      if (owner !== undefined && owner !== null &&
          owner.frameElement !== undefined && owner.frameElement !== null &&
          owner.frameElement.isConnected === false) {
        throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
      }
      if (this.defaultPrevented) {
        throw new DOMException('The navigation is already canceled', 'InvalidStateError');
      }
      this.__intercepted = true;
      var init = options && typeof options === 'object' ? options : {};
      if ('handler' in init && init.handler === null) {
        throw new TypeError('The handler must be a function, "manual", or undefined');
      }
      if (typeof init.scroll === 'string') {
        this.__scrollMode = init.scroll;
      } else if (typeof init.scroll === 'function') {
        this.__scroll = init.scroll;
      }
      if (init.focusReset === 'manual' || init.focusReset === 'after-transition') {
        this.__focusReset = init.focusReset;
      } else if (init.focusReset !== undefined) {
        throw new TypeError('Invalid focusReset value');
      }
      if (init.precommitHandler !== undefined && init.precommitHandler !== null) {
        if (typeof init.precommitHandler !== 'function') {
          throw new TypeError('The precommitHandler must be a function');
        }
        if (this.__cancelable !== true) {
          throw new DOMException(
            'The navigation cannot be intercepted', 'InvalidStateError');
        }
        this.__hasPrecommit = true;
        this.__precommitHandlers.push(init.precommitHandler as (...args: unknown[]) => unknown);
      }
      if (init.handler === 'manual') {
        var resolve: ((value: unknown) => void) | undefined;
        var manual = new Promise(function (done) { resolve = done; });
        this.__handlers.push(function () { return manual; });
        return resolve;
      }
      if (typeof init.handler === 'function') {
        this.__handlers.push(init.handler as (...args: unknown[]) => unknown);
      }
      return undefined;
    }
    scroll() {
      if (this.__trusted !== true) {
        throw new DOMException('The event is not trusted', 'SecurityError');
      }
      if (this.__intercepted !== true || this.defaultPrevented) {
        throw new DOMException('The navigation is not intercepted', 'InvalidStateError');
      }
      if (this.__dispatchComplete !== true || this.__precommitOpen === true ||
          this.__scrollDone === true || this.__finished === true) {
        throw new DOMException('The navigation cannot scroll now', 'InvalidStateError');
      }
      this.__scrollDone = true;
      applyScrollForURL(this.__destination.url, this.__scrollRestore);
      if (this.__scroll !== null) {
        this.__scroll();
      }
    }
  }
  Object.defineProperty(NavigateEvent.prototype, Symbol.toStringTag, {
    value: 'NavigateEvent', configurable: true
  });

  function handlerProperty(prototype: object, type: string) {
    Object.defineProperty(prototype, 'on' + type, {
      get: function () {
        var table = this.__zipHandlers;
        return table && table[type] ? table[type] : null;
      },
      set: function (value) {
        if (this.__zipHandlers === undefined) {
          Object.defineProperty(this, '__zipHandlers', { value: {}, configurable: true });
        }
        var table = this.__zipHandlers;
        if (typeof table[type] === 'function') {
          this.removeEventListener(type, table[type]);
        }
        table[type] = typeof value === 'function' ? value : null;
        if (table[type] !== null) {
          this.addEventListener(type, table[type]);
        }
      },
      configurable: true,
      enumerable: true
    });
  }

  var entries: NavigationHistoryEntry[] = [];
  var current = 0;
  var currentDocumentId = uuid();
  var activeIntercept: NavActiveIntercept | null = null;
  var navigationGeneration = 0;
  var activationState: unknown = null;
  var activationInitialized = false;

  function fireDispose(entry: NavigationHistoryEntry) {
    try {
      entry.dispatchEvent(new Event('dispose'));
    } catch (error) {}
  }
  function truncateEntries(length: number) {
    var removed: NavigationHistoryEntry[] = [];
    for (var index = length; index < entries.length; index++) {
      var entry = entries[index]!;
      var record = RECORDS.get(entry);
      if (record !== undefined) record.index = -1;
      removed.push(entry);
    }
    entries.length = length;
    return removed;
  }

  function disposeEntries(list: NavigationHistoryEntry[]) {
    for (var index = 0; index < list.length; index++) {
      fireDispose(list[index]!);
    }
  }

  function fireBeforeUnload() {
    try {
      (globalThis as unknown as { __zipBeforeUnloadFired: boolean }).__zipBeforeUnloadFired = true;
      var event = new Event('beforeunload', { cancelable: true });
      (event as unknown as { returnValue: string }).returnValue = '';
      globalThis.dispatchEvent(event);
    } catch (error) {}
  }

  function abortOngoing() {
    if (currentNavigateEvent !== null && currentNavigateEvent !== undefined &&
        currentNavigateEvent!.__finished !== true) {
      try {
        if (currentNavigateEvent!.cancelable === true) {
          currentNavigateEvent!.preventDefault();
        }
        if (currentNavigateEvent!.defaultPrevented !== true) {
          Object.defineProperty(currentNavigateEvent!, 'defaultPrevented', {
            value: true, configurable: true
          });
        }
      } catch (ignored) {}
      var activeController = currentNavigateEvent!.__zipController;
      if (activeController !== null && activeController !== undefined &&
          activeController.signal.aborted !== true) {
        try {
          activeController.abort(abortError('The navigation was aborted'));
        } catch (ignored) {}
      }
    }
    var guard = 0;
    while (activeIntercept !== null && !activeIntercept!.done && guard++ < 1000) {
      var record = activeIntercept!;
      activeIntercept = null;
      record.done = true;
      var event = record.event;
      var addressText = address();
      if (event !== null && event !== undefined) {
        event.__finished = true;
        event.__precommitOpen = false;
        if (event.__zipAddress !== undefined) addressText = event.__zipAddress;
        clearTransition(event);
      }
      var error = abortError('The navigation was aborted');
      if (event !== null && event !== undefined &&
          event.__zipController !== null && event.__zipController !== undefined) {
        try {
          event.__zipController.abort(error);
        } catch (ignored) {}
      }
      if (typeof record.rejectCommitted === 'function') {
        try { record.rejectCommitted(error); } catch (ignored) {}
      }
      if (event !== null && event !== undefined) {
        try {
          instance.dispatchEvent(navigateErrorEvent(error, addressText));
        } catch (ignored) {}
      }
      if (typeof record.reject === 'function') {
        try { record.reject(error); } catch (ignored) {}
      }
      if (event !== null && event !== undefined) {
        try { rejectTransitionCommitted(event, error); } catch (ignored) {}
      }
      if (event !== null && event !== undefined &&
          typeof event.__transitionReject === 'function') {
        try { event.__transitionReject(error); } catch (ignored) {}
      }
    }
  }

  function abortActiveIntercept() {
    abortOngoing();
  }

  var enforcingHistoryLimit = false;

  function reindex() {
    for (var index = 0; index < entries.length; index++) {
      var record = RECORDS.get(entries[index]!)!;
      record.index = index;
    }
    if (!enforcingHistoryLimit && entries.length > 50) {
      enforcingHistoryLimit = true;
      var removed: NavigationHistoryEntry[] = [];
      try {
        while (entries.length > 50) {
          var oldest = entries.shift()!;
          current = current > 0 ? current - 1 : 0;
          var oldestRecord = RECORDS.get(oldest);
          if (oldestRecord !== undefined) oldestRecord.index = -1;
          removed.push(oldest);
        }
        for (var at = 0; at < entries.length; at++) {
          RECORDS.get(entries[at]!)!.index = at;
        }
      } finally {
        enforcingHistoryLimit = false;
      }
      disposeEntries(removed);
    }
  }

  function seed() {
    var length = 1;
    if (typeof globalThis.__zipHistoryLength === 'function') {
      length = Number(globalThis.__zipHistoryLength());
      if (!(length >= 1)) {
        length = 1;
      }
    }
    var here = address();
    for (var slot = 0; slot < length; slot++) {
      entries.push(createEntry(here, uuid(), uuid(), undefined, true));
    }
    current = entries.length - 1;
    reindex();
  }
  seed();
  setTargetFragment(address());

