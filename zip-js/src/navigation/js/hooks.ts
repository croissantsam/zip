  interface HistoryNavigateOptions {
    state?: unknown;
    type?: unknown;
    userInitiated?: unknown;
    sourceElement?: Element | null | undefined;
    downloadRequest?: unknown;
    formData?: unknown;
    formSubmission?: unknown;
    sameDocument?: boolean;
    crossDocument?: unknown;
    replace?: unknown;
    forcePush?: unknown;
    carryState?: unknown;
    noHashChangeEvent?: unknown;
    skipHistorySync?: unknown;
    noScroll?: unknown;
    [key: string]: unknown;
  }
  interface TransferEntry {
    url: string;
    key: string;
    id: string;
    state?: unknown;
    documentId?: unknown;
    referrerPolicy?: unknown;
    srcdoc?: unknown;
    scrollY?: number | undefined;
    sameDocument?: boolean | undefined;
  }
  interface TransferLike {
    entries: TransferEntry[];
    current?: unknown;
    activation?: unknown;
    reloadState?: unknown;
    hasReloadState?: unknown;
  }
  (globalThis as unknown as { __zipNavigationHistoryChange: unknown }).__zipNavigationHistoryChange = function (url: unknown, state: unknown, type: string) {
    return navigateFromEnvironment(url, undefined, type, false, {
      sameDocument: true,
      hashChange: false,
      skipHistorySync: true,
      historyAPI: true,
      noScroll: true
    });
  };
  (globalThis as unknown as { __zipNavigationHashChange: unknown }).__zipNavigationHashChange = function (url: unknown, type: string, userInitiated: unknown, flags: NavFlags) {
    return navigateFromEnvironment(url, undefined, type, userInitiated === true, flags || {});
  };
  (globalThis as unknown as { __zipNavigationNavigate: Function }).__zipNavigationNavigate = function (url: unknown, options?: HistoryNavigateOptions) {
    options = options && typeof options === 'object' ? options : {};
    return navigateFromEnvironment(url, options.state, (options.type as string) || 'push',
      options.userInitiated === true, {
        sourceElement: options.sourceElement === undefined ? null : options.sourceElement,
        downloadRequest: options.downloadRequest === undefined ? null : options.downloadRequest,
        formData: options.formData === undefined ? null : options.formData,
        formSubmission: options.formSubmission === undefined ? null : options.formSubmission,
        sameDocument: options.sameDocument,
        crossDocument: options.crossDocument === true,
        replace: options.replace === true,
        forcePush: options.forcePush === true,
        carryState: options.carryState === true,
        noHashChangeEvent: options.noHashChangeEvent === true,
        skipHistorySync: options.skipHistorySync === true,
        noScroll: options.noScroll === true
      });
  };
  globalThis.__zipNavigationHistoryReload = function () {
    return instance.reload();
  };
  globalThis.__zipNavigationSrcdoc = function (url) {
    abortOngoing();
    var destinationRecord = {
      url: String(url),
      key: '',
      id: '',
      index: -1,
      state: undefined,
      sameDocument: false,
      detached: false
    };
    var event = instance.__navigateEvent('push', destinationRecord, {
      canIntercept: false,
      cancelable: true,
      userInitiated: false,
      hashChange: false,
      info: undefined,
      sourceElement: null,
      downloadRequest: null,
      formData: null,
      fresh: true
    });
    var outcome = instance.__dispatchNavigate(event);
    return !outcome.canceled;
  };
  (globalThis as unknown as { __zipNavigationHistoryTraverse: Function }).__zipNavigationHistoryTraverse = function (index: number, url: unknown, state: unknown) {
    abortOngoing();
    if (!(index >= 0 && index < entries.length)) return true;
    var destination = entries[index]!;
    var record = RECORDS.get(destination)!;
    if (typeof url === 'string' && url !== '' && record.url !== url) {
      var resolved = resolveTarget(url, record.url);
      if (resolved !== null) record.url = resolved.href;
    }
    var before = entries[current]!;
    var beforeRecord = RECORDS.get(before)!;
    var frameElement = globalThis.frameElement;
    var inFrame = frameElement !== undefined && frameElement !== null &&
      typeof frameElement === 'object';
    var sameDocument = record.sameDocument !== false &&
      beforeRecord.sameDocument !== false;
    if (opaqueOriginDocument()) {
      if (!sameDocument) {
        if (inFrame && navigateFrameElement(frameElement, record.url, {
          mode: 'traverse',
          targetIndex: index
        })) {
          return true;
        }
      }
      if (sameDocument && fragmentOf(record.url) !== fragmentOf(beforeRecord.url)) {
        dispatchHashChange(beforeRecord.url, record.url);
      }
      beforeRecord.scrollY = currentScrollY();
      current = index;
      reindex();
      commitLocation(record.url);
      setTargetFragment(record.url);
      return true;
    }
    var hashChange = sameDocument &&
      fragmentOf(record.url) !== fragmentOf(beforeRecord.url);
    if (!sameDocument) fireBeforeUnload();
    var event = instance.__navigateEvent('traverse', record, {
      canIntercept: sameDocument,
      cancelable: sameDocument && !inFrame,
      userInitiated: false,
      hashChange: hashChange,
      info: undefined
    });
    event.__fromEntry = before;
    var outcome = instance.__dispatchNavigate(event);
    if (outcome.canceled) {
      return false;
    }
    var intercepted = event.__intercepted === true;
    if (!sameDocument) {
      var traverseOptions: {
        mode: string;
        targetIndex: number;
        historyPolicy?: string | undefined;
        historySrcdoc?: string | undefined;
      } = {
        mode: 'traverse',
        targetIndex: index
      };
      if (record.url === 'about:blank' || record.url === 'about:srcdoc') {
        traverseOptions.historyPolicy = record.referrerPolicy;
        if (typeof record.srcdoc === 'string') {
          traverseOptions.historySrcdoc = record.srcdoc;
        }
      }
      if (!intercepted && inFrame &&
          navigateFrameElement(frameElement, record.url, traverseOptions)) {
        return true;
      }
      beforeRecord.scrollY = currentScrollY();
      current = index;
      reindex();
      commitLocation(record.url);
      if (intercepted) {
        prepareScroll(event, record.url, record.scrollY, intercepted);
        dispatchCurrentEntryChange(instance, 'traverse', before);
      } else {
        setTargetFragment(record.url);
      }
      instance.__finishIntercept(event, entries[current]!);
      return true;
    }
    beforeRecord.scrollY = currentScrollY();
    current = index;
    reindex();
    commitLocation(record.url);
    prepareScroll(event, record.url, record.scrollY, intercepted);
    dispatchCurrentEntryChange(instance, 'traverse', before);
    instance.__finishIntercept(event, entries[current]!);
    return true;
  };
  globalThis.__zipNavigationStop = function () {
    if (currentNavigateEvent !== null && currentNavigateEvent !== undefined) {
      try {
        currentNavigateEvent.preventDefault();
      } catch (ignored) {}
      var controller = currentNavigateEvent.__zipController;
      if (controller !== null && controller !== undefined) {
        try {
          controller.abort(abortError('The navigation was aborted'));
        } catch (ignored) {}
      }
    }
    if (activeIntercept !== null && !activeIntercept.done) {
      abortOngoing();
    }
  };
  globalThis.__zipNavigationPruneForward = function () {
    if (current >= entries.length - 1) return;
    var removed: NavigationHistoryEntry[] = [];
    var removedKeys: Record<string, boolean> = {};
    for (var index = current + 1; index < entries.length; index++) {
      var entry = entries[index]!;
      var record = RECORDS.get(entry)!;
      if (record !== undefined) removedKeys[record.key] = true;
      removed.push(entry);
    }
    var abort = false;
    if (activeIntercept !== null && !activeIntercept.done &&
        activeIntercept.event !== null && activeIntercept.event !== undefined &&
        activeIntercept.event.__destination !== undefined) {
      var key = activeIntercept.event.__destination.key;
      if (key !== '' && removedKeys[key] === true) abort = true;
    }
    if (abort) abortOngoing();
    for (var index = 0; index < removed.length; index++) {
      var record = RECORDS.get(removed[index]!)!;
      if (record !== undefined) record.index = -1;
    }
    entries.length = current + 1;
    for (var index = 0; index < removed.length; index++) {
      fireDispose(removed[index]!);
    }
  };
  globalThis.__zipNavigationMarkCrossDocument = function () {
    for (var index = 0; index < entries.length; index++) {
      RECORDS.get(entries[index]!)!.sameDocument = false;
    }
  };
  globalThis.__zipNavigationDetach = function (keepPending) {
    if (keepPending !== true) abortOngoing();
    for (var index = 0; index < entries.length; index++) {
      var record = RECORDS.get(entries[index]!)!;
      record.detached = true;
      record.index = -1;
      record.sameDocument = false;
    }
    entries.length = 0;
    current = 0;
    activationState = null;
    activationInitialized = true;
  };
  globalThis.__zipNavigationExport = function () {
    var currentRecord = RECORDS.get(entries[current]!)!;
    if (currentRecord !== undefined) {
      if (currentRecord.referrerPolicy === undefined) {
        var entryPolicy = '';
        try {
          if (globalThis.document &&
              typeof (globalThis.document as unknown as { __zipEntryReferrerPolicy?: unknown }).__zipEntryReferrerPolicy === 'string') {
            entryPolicy = (globalThis.document as unknown as { __zipEntryReferrerPolicy: string }).__zipEntryReferrerPolicy;
          }
        } catch (error) {}
        currentRecord.referrerPolicy = entryPolicy;
      }
      if (currentRecord.srcdoc === undefined) {
        try {
          var frameElement = globalThis.frameElement;
          if (frameElement && typeof frameElement.getAttribute === 'function') {
            var srcdoc = frameElement.getAttribute('srcdoc');
            if (srcdoc !== null) currentRecord.srcdoc = String(srcdoc);
          }
        } catch (error) {}
      }
    }
    var list = [];
    for (var index = 0; index < entries.length; index++) {
      var record = RECORDS.get(entries[index]!)!;
      list.push({
        url: record.url,
        key: record.key,
        id: record.id,
        state: copyState(record.state),
        sameDocument: record.sameDocument !== false,
        scrollY: record.scrollY,
        referrerPolicy: record.referrerPolicy,
        srcdoc: record.srcdoc,
        documentId: record.documentId
      });
    }
    var oldActivation = activationInitialized ? activationState : null;
    if (!activationInitialized) {
      var frameElement = globalThis.frameElement;
      if (frameElement !== undefined && frameElement !== null &&
          address() !== 'about:blank') {
        oldActivation = new NavigationActivation(entries[current]! || null, null, 'replace');
      }
    }
    return {
      entries: list,
      current: current,
      scrollY: currentScrollY(),
      activation: oldActivation
    };
  };
  (globalThis as unknown as { __zipNavigationImport: Function }).__zipNavigationImport = function (transfer: TransferLike | null | undefined, url: string, mode: string, targetIndex: unknown) {
    if (transfer === null || transfer === undefined ||
        transfer.entries === null || transfer.entries === undefined ||
        typeof transfer.entries.length !== 'number' || transfer.entries.length === 0) {
      return;
    }
    var oldActivation = transfer.activation === undefined ? null : transfer.activation;
    var oldCurrentItem = transfer.entries[transfer.current as number] || null;
    if (oldActivation === null && mode === 'push') mode = 'replace';
    var newOrigin = originOf(url);
    var parentOrigin = '';
    try {
      if ((globalThis as unknown as { parent?: typeof globalThis }).parent && (globalThis as unknown as { parent?: typeof globalThis }).parent !== globalThis &&
          globalThis.parent.location &&
          typeof globalThis.parent.location.href === 'string') {
        parentOrigin = originOf(globalThis.parent.location.href);
      }
    } catch (error) {}
    if (mode === 'javascript' && oldCurrentItem !== null) {
      newOrigin = originOf(oldCurrentItem.url);
    }
    if (url === 'about:blank' || url === 'about:srcdoc') {
      if (parentOrigin !== '') newOrigin = parentOrigin;
      else if (oldCurrentItem !== null) newOrigin = originOf(oldCurrentItem.url);
    } else if (url.slice(0, 5) === 'blob:' && oldCurrentItem !== null) {
      newOrigin = originOf(oldCurrentItem.url);
    }
    var kept = [];
    for (var index = 0; index < transfer.entries.length; index++) {
      var item = transfer.entries[index]!;
      var itemOrigin = originOf(item.url);
      if (item.url === 'about:blank' || item.url === 'about:srcdoc') {
        itemOrigin = parentOrigin;
      }
      if (mode === 'javascript' || itemOrigin === newOrigin) {
        kept.push(item);
      }
    }
    if (kept.length === 0 && (mode === 'reload' || mode === 'traverse')) {
      kept.push({
        url: url, key: uuid(), id: uuid(), state: undefined,
        sameDocument: false, scrollY: undefined
      });
    }
    entries.length = 0;
    current = 0;
    for (var keptIndex = 0; keptIndex < kept.length; keptIndex++) {
      var keptItem = kept[keptIndex]!;
      var entry = createEntry(keptItem.url, keptItem.key, keptItem.id, keptItem.state, false);
      var record = RECORDS.get(entry)!;
      record.scrollY = keptItem.scrollY;
      if (typeof keptItem.documentId === 'string') {
        record.documentId = keptItem.documentId;
      }
      if (typeof keptItem.referrerPolicy === 'string') {
        record.referrerPolicy = keptItem.referrerPolicy;
      }
      if (typeof keptItem.srcdoc === 'string') {
        record.srcdoc = keptItem.srcdoc;
      }
      entries.push(entry);
    }
    var at = Number(transfer.current);
    if (!(at >= 0 && at < entries.length)) at = entries.length - 1;
    if (entries.length === 0) at = 0;
    current = at;
    if (mode === 'reload') {
      var sameOriginReload = oldCurrentItem !== null &&
        originOf(oldCurrentItem.url) === newOrigin;
      if (entries.length > 0) {
        var reloadRecord = RECORDS.get(entries[current]!)!;
        reloadRecord.sameDocument = true;
        reloadRecord.documentId = currentDocumentId;
        reloadRecord.referrerPolicy = currentDocumentPolicy();
      }
      if (sameOriginReload && transfer.hasReloadState === true && entries.length > 0) {
        RECORDS.get(entries[current]!)!.state = copyState(transfer.reloadState);
      }
    } else if (mode === 'traverse') {
      var target = Number(targetIndex);
      if (target >= 0 && target < transfer.entries.length) {
        var wantedKey = transfer.entries[target]!.key;
        for (var findIndex = 0; findIndex < entries.length; findIndex++) {
          if (RECORDS.get(entries[findIndex]!)!.key === wantedKey) {
            current = findIndex;
            break;
          }
        }
      }
      if (entries.length > 0) {
        var traverseRecord = RECORDS.get(entries[current]!)!;
        traverseRecord.sameDocument = true;
        if (typeof traverseRecord.documentId === 'string') {
          currentDocumentId = traverseRecord.documentId;
        }
        for (var sameIndex = 0; sameIndex < entries.length; sameIndex++) {
          var sameRecord = RECORDS.get(entries[sameIndex]!)!;
          sameRecord.sameDocument =
            sameRecord.documentId === currentDocumentId;
        }
      }
    } else if (mode === 'replace') {
      var sameOriginReplace = oldCurrentItem !== null &&
        originOf(oldCurrentItem.url) === newOrigin;
      var replacedKey = sameOriginReplace ? oldCurrentItem!.key : uuid();
      var replaced = createEntry(url, replacedKey, uuid(),
        sameOriginReplace ? oldCurrentItem!.state : undefined, true);
      var replacedRecord = RECORDS.get(replaced)!;
      if (sameOriginReplace && oldCurrentItem !== null &&
          typeof oldCurrentItem.documentId === 'string') {
        replacedRecord.documentId = oldCurrentItem.documentId;
        replacedRecord.referrerPolicy = oldCurrentItem.referrerPolicy as string;
      }
      entries[current]! = replaced;
    } else if (mode === 'javascript') {
      if (entries.length > 0) {
        var jsRecord = RECORDS.get(entries[current]!)!;
        entries[current]! = createEntry(
          jsRecord.url, jsRecord.key, uuid(), jsRecord.state, true);
      }
    } else {
      var added = createEntry(url, uuid(), uuid(), undefined, true);
      if (entries.length === 0) {
        entries.push(added);
        current = 0;
      } else {
        entries.length = current + 1;
        entries.push(added);
        current = entries.length - 1;
      }
    }
    reindex();
    var activationFrom = null;
    if (oldActivation === null) {
      activationState = new NavigationActivation(entries[current]! || null, null, 'replace');
    } else if (mode === 'reload') {
      activationState = new NavigationActivation(
        entries[current]! || null, entries[current]! || null, 'reload');
    } else if (mode === 'traverse') {
      if (oldCurrentItem !== null) {
        for (var fromIndex = 0; fromIndex < entries.length; fromIndex++) {
          if (RECORDS.get(entries[fromIndex]!)!.key === oldCurrentItem.key) {
            activationFrom = entries[fromIndex]!;
            break;
          }
        }
      }
      activationState = new NavigationActivation(
        entries[current]! || null, activationFrom, 'traverse');
    } else if (mode === 'replace' || mode === 'javascript') {
      if (oldCurrentItem !== null && originOf(oldCurrentItem.url) === newOrigin) {
        activationFrom = createEntry(
          oldCurrentItem.url, oldCurrentItem.key, oldCurrentItem.id,
          oldCurrentItem.state, false);
        var fromRecord = RECORDS.get(activationFrom)!;
        fromRecord.index = -1;
        if (typeof oldCurrentItem.documentId === 'string') {
          fromRecord.documentId = oldCurrentItem.documentId;
        }
        if (typeof oldCurrentItem.referrerPolicy === 'string') {
          fromRecord.referrerPolicy = oldCurrentItem.referrerPolicy;
        }
      }
      activationState = new NavigationActivation(
        entries[current]! || null, activationFrom, 'replace');
    } else {
      if (oldCurrentItem !== null) {
        for (var fromIndex = 0; fromIndex < entries.length; fromIndex++) {
          if (RECORDS.get(entries[fromIndex]!)!.key === oldCurrentItem.key) {
            activationFrom = entries[fromIndex]!;
            break;
          }
        }
      }
      activationState = new NavigationActivation(
        entries[current]! || null, activationFrom, 'push');
    }
    activationInitialized = true;
    if (typeof globalThis.__zipHistoryRestore === 'function') {
      var urls = [];
      var states = [];
      for (var slot = 0; slot < entries.length; slot++) {
        var rec = RECORDS.get(entries[slot]!)!;
        urls.push(rec.url);
        states.push(rec.state === undefined ? null : rec.state);
      }
      try {
        globalThis.__zipHistoryRestore(urls, states, current);
      } catch (error) {}
    }
  };
  globalThis.__zipNavigationReset = function (length) {
    var count = Number(length);
    if (!(count >= 1)) count = 1;
    entries.length = 0;
    current = 0;
    var here = address();
    for (var slot = 0; slot < count; slot++) {
      entries.push(createEntry(here, uuid(), uuid(), undefined, true));
    }
    current = entries.length - 1;
    reindex();
  };
  globalThis.__zipNavigationReuse = function (key, id) {
    var record = RECORDS.get(entries[current]!)!;
    if (record === undefined) return;
    if (typeof key === 'string' && key !== '') record.key = key;
    if (typeof id === 'string' && id !== '') record.id = id;
  };
  globalThis.__zipNavigationAbort = function () {
    if (currentNavigateEvent !== null && currentNavigateEvent !== undefined) {
      try {
        if (currentNavigateEvent.cancelable === true) {
          currentNavigateEvent.preventDefault();
        }
        if (currentNavigateEvent.defaultPrevented !== true) {
          Object.defineProperty(currentNavigateEvent, 'defaultPrevented', {
            value: true, configurable: true
          });
        }
      } catch (ignored) {}
      var controller = currentNavigateEvent.__zipController;
      if (controller !== null && controller !== undefined &&
          controller.signal.aborted !== true) {
        try { controller.abort(abortError('The navigation was aborted')); } catch (ignored) {}
      }
    }
    var pending = (instance as unknown as { __zipPending?: Array<{ reject: (error: unknown) => void }> }).__zipPending || [];
    (instance as unknown as { __zipPending: unknown[] }).__zipPending = [];
    for (var index = 0; index < pending.length; index++) {
      var error = abortError('The navigation was aborted');
      instance.dispatchEvent(navigateErrorEvent(error));
      pending[index]!.reject(error);
    }
  };

