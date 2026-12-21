
  (globalThis as unknown as { Navigation: unknown }).Navigation = Navigation;
  (globalThis as unknown as { NavigationHistoryEntry: unknown }).NavigationHistoryEntry = NavigationHistoryEntry;
  (globalThis as unknown as { NavigateEvent: unknown }).NavigateEvent = NavigateEvent;
  (globalThis as unknown as { NavigationCurrentEntryChangeEvent: unknown }).NavigationCurrentEntryChangeEvent = NavigationCurrentEntryChangeEvent;
  (globalThis as unknown as { NavigationDestination: unknown }).NavigationDestination = NavigationDestination;
  (globalThis as unknown as { NavigationTransition: unknown }).NavigationTransition = NavigationTransition;

  var instance = new Navigation();

  function syncHistoryEntry(url: unknown, state: unknown, type: string) {
    if (typeof globalThis.__zipHistorySync !== 'function') return;
    try {
      globalThis.__zipHistorySync(url, state === undefined ? null : state, type);
    } catch (error) {}
  }

  function dispatchHashChange(oldURL: string, newURL: string) {
    if (typeof setTimeout !== 'function') return;
    setTimeout(function () {
      var EventCtor = typeof globalThis.HashChangeEvent === 'function'
        ? globalThis.HashChangeEvent
        : (globalThis.__zipEventClass || globalThis.Event);
      if (typeof EventCtor !== 'function') return;
      var event = trustEvent(new (EventCtor as unknown as new (type: string, init?: EventInit) => Event)('hashchange', { bubbles: false, cancelable: false }));
      try {
        Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
        Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
      } catch (error) {}
      globalThis.dispatchEvent(event);
    }, 0);
  }

  function navigateFrameElement(frameElement: Element | null | undefined, url: string, options: unknown) {
    var parentGlobal = (globalThis as unknown as { parent?: typeof globalThis }).parent;
    if (parentGlobal !== null && parentGlobal !== undefined &&
        parentGlobal !== globalThis &&
        typeof (parentGlobal as unknown as { __zipNavigateFrameElement?: unknown }).__zipNavigateFrameElement === 'function') {
      (parentGlobal as unknown as { __zipNavigateFrameElement: (frameElement: unknown, url: unknown, options: unknown) => void }).__zipNavigateFrameElement(frameElement, url, options);
      return true;
    }
    if (typeof globalThis.__zipNavigateFrameElement === 'function') {
      globalThis.__zipNavigateFrameElement(frameElement, url, options);
      return true;
    }
    return false;
  }

  function navigateFromEnvironment(url: unknown, state: unknown, type: string, userInitiated: boolean, flags: NavFlags) {
    abortOngoing();
    var generation = ++navigationGeneration;
    flags = flags || {};
    var referrerPolicy = '';
    if (flags.sourceElement !== undefined && flags.sourceElement !== null &&
        typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try {
        referrerPolicy = globalThis.__zipReferrerPolicyOf(flags.sourceElement) as string;
      } catch (error) {}
    }
    if (referrerPolicy === '' && globalThis.frameElement &&
        typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try {
        referrerPolicy = globalThis.__zipReferrerPolicyOf(globalThis.document) as string;
      } catch (error) {}
    }
    var kind = type === 'replace' ? 'replace' : 'push';
    var here = address();
    var resolved = resolveTarget(url, here);
    var target = resolved === null ? here : resolved.href;
    var sameDocument = flags.crossDocument === true ? false :
      (flags.sameDocument === true || sameDocumentURL(target, here));
    if (target === here && flags.historyAPI !== true && flags.forcePush !== true) {
      sameDocument = false;
    }
    if (kind === 'push' && sameDocument && flags.historyAPI !== true &&
        flags.forcePush !== true && (globalThis as unknown as { __zipDocumentLoaded?: boolean }).__zipDocumentLoaded !== true) {
      kind = 'replace';
    }
    if (flags.replace === true ||
        (!userInitiated && flags.historyAPI !== true && target === here)) {
      kind = 'replace';
    }
    var suppressChange = stripHash(here) === 'about:blank' &&
      stripHash(target) === 'about:blank';
    var hashChange = flags.hashChange === false
      ? false
      : (sameDocument && fragmentOf(target) !== fragmentOf(here));
    var before = entries[current]!;
    var beforeRecord = RECORDS.get(before)!;
    var entryState = state;
    if (entryState === undefined && flags.carryState === true && sameDocument) {
      entryState = copyState(beforeRecord.state);
    }
    var key = kind === 'replace' ? beforeRecord.key : uuid();
    var id = uuid();
    var index = kind === 'replace' ? current : current + 1;
    var destinationRecord = {
      url: target,
      key: '',
      id: '',
      index: -1,
      state: copyState(entryState),
      sameDocument: sameDocument,
      detached: false
    };
    var frameElement = globalThis.frameElement;
    var inFrame = frameElement !== undefined && frameElement !== null &&
      typeof frameElement === 'object';
    var parentHref = null;
    if (inFrame) {
      try {
        if ((globalThis as unknown as { parent?: typeof globalThis }).parent && (globalThis as unknown as { parent?: typeof globalThis }).parent !== globalThis &&
            globalThis.parent.location &&
            typeof globalThis.parent.location.href === 'string') {
          parentHref = globalThis.parent.location.href;
        }
      } catch (error) {}
    }
    if (inFrame && parentHref !== null && !sameDocument &&
        !sameOrigin(target, parentHref)) {
      if (navigateFrameElement(frameElement, target, {
        mode: kind,
        state: entryState,
        referrerPolicy: referrerPolicy,
        referrerUrl: here
      })) {
        return true;
      }
    }
    if (opaqueOriginDocument()) {
      if (!sameDocument) {
        if (inFrame && navigateFrameElement(frameElement, target, {
          mode: kind,
          state: entryState,
          referrerPolicy: referrerPolicy,
          referrerUrl: here
        })) {
          return true;
        }
        return false;
      }
      if (flags.noScroll !== true) {
        beforeRecord.scrollY = currentScrollY();
      }
      var quietEntry = createEntry(target, kind === 'replace' ? beforeRecord.key : uuid(),
        uuid(), entryState, true);
      if (kind === 'replace') {
        beforeRecord.index = -1;
        entries[current] = quietEntry;
      } else {
        truncateEntries(current + 1);
        entries.push(quietEntry);
        current = entries.length - 1;
      }
      reindex();
      commitLocation(target);
      if (flags.skipHistorySync !== true) {
        syncHistoryEntry(target, entryState, kind);
      }
      setTargetFragment(target);
      return true;
    }
    var sourceElement = flags.sourceElement === undefined ? null : flags.sourceElement;
    if (sourceElement !== null && sourceElement !== undefined &&
        sourceElement.ownerDocument) {
      try {
        var sourceView = sourceElement.ownerDocument.defaultView;
        if (sourceView && ((sourceView as unknown as { __zipOpaqueOrigin?: unknown }).__zipOpaqueOrigin === true ||
            sourceView.origin === 'null' ||
            (sourceView.location && sourceView.location.origin === 'null'))) {
          sourceElement = null;
        }
        if (sourceElement !== null && sourceView && sourceView.location &&
            typeof sourceView.location.origin === 'string' &&
            sourceView.location.origin !== originOf(here) &&
            sourceView.location.origin !== 'null') {
          sourceElement = null;
        }
        if (sourceElement !== null && sourceView && sourceView.frameElement &&
            typeof sourceView.frameElement.getAttribute === 'function' &&
            (sourceView.frameElement.getAttribute('sandbox') !== null ||
             sourceView.frameElement.getAttribute('srcdoc') !== null)) {
          sourceElement = null;
        }
      } catch (error) {}
    }
    var event = instance.__navigateEvent(kind, destinationRecord, {
      canIntercept: sameDocument || sameOrigin(target, here),
      cancelable: true,
      userInitiated: userInitiated === true,
      hashChange: hashChange,
      info: flags.info,
      sourceElement: sourceElement,
      downloadRequest: flags.downloadRequest,
      formData: flags.formData,
      fresh: true
    });
    event.__fromEntry = before;
    var outcome = instance.__dispatchNavigate(event);
    if (outcome.canceled) {
      return false;
    }
    if (generation !== navigationGeneration) {
      return false;
    }
    var intercepted = event.__intercepted === true;
    if (!intercepted && flags.downloadRequest !== undefined &&
        flags.downloadRequest !== null) {
      var downloadError = abortError('The navigation was aborted');
      if (event.__zipController !== null && event.__zipController !== undefined &&
          event.__zipController.signal.aborted !== true) {
        try { event.__zipController.abort(downloadError); } catch (ignored) {}
      }
      instance.dispatchEvent(navigateErrorEvent(downloadError, event.__zipAddress));
      return false;
    }
    if (intercepted) prepareTransition(event);
    var self = instance;
    var commitEnvironment = function () {
      var finalURL = event.__destination.__record.url;
      var finalType = event.__redirectHistory === 'push' ||
        event.__redirectHistory === 'replace' ? event.__redirectHistory : kind;
      var finalState = event.__fromAPI === true
        ? event.__destination.__record.state : entryState;
      var finalKey = finalType === kind ? key
        : (finalType === 'replace' ? beforeRecord.key : uuid());
      var finalId = finalType === kind ? id : uuid();
      var finalSuppress = stripHash(here) === 'about:blank' &&
        stripHash(finalURL) === 'about:blank';
      if (!sameDocument) {
        if (!intercepted && inFrame &&
            navigateFrameElement(frameElement, finalURL, {
              mode: finalType,
              state: finalState,
              referrerPolicy: referrerPolicy,
              referrerUrl: here,
              formSubmission: flags.formSubmission
            })) {
          return true;
        }
        if (flags.noScroll !== true) {
          beforeRecord.scrollY = currentScrollY();
        }
        var crossEntry = createEntry(finalURL, finalKey, finalId, finalState, intercepted);
        var crossRemoved: NavigationHistoryEntry[] = [];
        if (finalType === 'replace') {
          beforeRecord.index = -1;
          entries[current] = crossEntry;
          crossRemoved.push(before);
        } else {
          crossRemoved = truncateEntries(current + 1);
          entries.push(crossEntry);
          current = entries.length - 1;
        }
        reindex();
        commitLocation(finalURL);
        if (flags.skipHistorySync !== true) {
          syncHistoryEntry(finalURL, finalState, finalType);
        }
        if (intercepted && !finalSuppress) {
          dispatchCurrentEntryChange(self, finalType, before);
          disposeEntries(crossRemoved);
        }
        prepareScroll(event, finalURL, undefined, intercepted);
        self.__finishIntercept(event, entries[current]!);
        return intercepted ? 'intercepted' : true;
      }
      if (flags.noScroll !== true) {
        beforeRecord.scrollY = currentScrollY();
      }
      var entry = createEntry(finalURL, finalKey, finalId, finalState, true);
      var removed: NavigationHistoryEntry[] = [];
      if (finalType === 'replace') {
        beforeRecord.index = -1;
        entries[current] = entry;
        removed.push(before);
      } else {
        removed = truncateEntries(current + 1);
        entries.push(entry);
        current = entries.length - 1;
      }
      reindex();
      commitLocation(finalURL);
      if (flags.skipHistorySync !== true) {
        syncHistoryEntry(finalURL, finalState, finalType);
      }
      if (flags.noScroll !== true) {
        prepareScroll(event, finalURL, undefined, intercepted);
      } else {
        setTargetFragment(finalURL);
      }
      if (!finalSuppress) {
        dispatchCurrentEntryChange(self, finalType, before);
        disposeEntries(removed);
      }
      self.__finishIntercept(event, entries[current]!);
      if (hashChange && flags.noHashChangeEvent !== true) {
        dispatchHashChange(here, finalURL);
      }
      return intercepted ? 'intercepted' : true;
    };
    if (event.__hasPrecommit === true) {
      instance.__finishDeferred(event, commitEnvironment);
      return true;
    }
    return commitEnvironment();
  }

