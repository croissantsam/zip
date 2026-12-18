  function runHandlers(handlers) {
    if (handlers.length === 0) return Promise.resolve();
    var index = 0;
    function next() {
      while (index < handlers.length) {
        var handler = handlers[index++];
        var detached = detachedRealmError(handler);
        if (detached !== null) {
          return Promise.reject(detached);
        }
        var result;
        try {
          result = handler.call(undefined);
        } catch (error) {
          return Promise.reject(error);
        }
        if (result !== undefined && result !== null &&
            (typeof result === 'object' || typeof result === 'function') &&
            typeof result.then === 'function') {
          return Promise.resolve(result).then(next);
        }
      }
      return Promise.resolve();
    }
    return next();
  }

  class Navigation extends EventTarget {
    constructor() {
      super();
    }
    get currentEntry() {
      if (opaqueOriginDocument()) return null;
      return entries[current] || null;
    }
    get activation() {
      if (!activationInitialized) {
        activationInitialized = true;
        var frameElement = globalThis.frameElement;
        if (frameElement === undefined || frameElement === null) {
          activationState = new NavigationActivation(entries[current] || null, null, 'push');
        } else if (globalThis.__zipInitialJavascriptUrl === true) {
          activationState = new NavigationActivation(entries[current] || null, null, 'replace');
        }
      }
      return activationState;
    }
    entries() {
      if (opaqueOriginDocument()) return [];
      return entries.slice();
    }
    get canGoBack() {
      return !opaqueOriginDocument() && current > 0;
    }
    get canGoForward() {
      return !opaqueOriginDocument() && current < entries.length - 1;
    }
    get transition() {
      return transitionState;
    }
    updateCurrentEntry(options) {
      if (options === null || typeof options !== 'object' || !('state' in options)) {
        throw new TypeError("Failed to execute 'updateCurrentEntry': state is required");
      }
      var doc = globalThis.document;
      var frameElement = globalThis.frameElement;
      var frameDetached = frameElement !== undefined && frameElement !== null &&
        typeof frameElement === 'object' && frameElement.isConnected === false;
      var originText = typeof globalThis.origin === 'string' ? globalThis.origin : '';
      var locationOrigin = globalThis.location && typeof globalThis.location.origin === 'string'
        ? globalThis.location.origin : '';
      if (globalThis.__zipFrameActive === false || frameDetached ||
          globalThis.__zipOpaqueOrigin === true || opaqueOriginDocument() ||
          originText === 'null' || locationOrigin === 'null' ||
          (doc && typeof doc.URL === 'string' && doc.URL === 'about:blank')) {
        throw new DOMException(
          'The document cannot update its navigation entry', 'InvalidStateError');
      }
      var state = options.state;
      if (isUnserializableState(state)) {
        throw new DOMException('The state could not be cloned', 'DataCloneError');
      }
      var cloned = state;
      if (typeof structuredClone === 'function') {
        try {
          cloned = structuredClone(state);
        } catch (error) {
          throw new DOMException('The state could not be cloned', 'DataCloneError');
        }
      }
      var entry = entries[current];
      var before = entry;
      RECORDS.get(entry).state = cloned;
      dispatchCurrentEntryChange(this, null, before);
    }
    navigate(url, options) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        abortOngoing();
        return neverResult();
      }
      var resolved = resolveTarget(url, navigationBaseURL());
      if (resolved === null) {
        return rejectedResult(new DOMException(
          "Failed to execute 'navigate': Invalid URL", 'SyntaxError'));
      }
      if (resolved.url.protocol === 'file:' &&
          String(address()).slice(0, 5).toLowerCase() !== 'file:') {
        return rejectedResult(abortError('The navigation to the file URL was blocked'));
      }
      if (initialAboutBlankDocument()) {
        if (init.history === 'push') {
          return rejectedResult(new DOMException(
            'Cannot push a navigation on the initial about:blank document',
            'NotSupportedError'));
        }
        abortOngoing();
        var here = address();
        var rawTarget = String(url);
        var fragmentOnly = rawTarget.length > 0 && rawTarget.charAt(0) === '#';
        var sameDoc = fragmentOnly || (sameDocumentURL(resolved.href, here) &&
          !(resolved.href === here && fragmentOf(here) === ''));
        if (!sameDoc) {
          var blankFrame = globalThis.frameElement;
          if (blankFrame !== undefined && blankFrame !== null &&
              typeof blankFrame === 'object') {
            navigateFrameElement(blankFrame, resolved.href, { mode: 'replace' });
          }
        }
        return neverResult();
      }
      return this.__move('push', resolved.href, init);
    }
    back(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
      }
      if (current === 0) {
        return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
      }
      return this.__traverse(current - 1, init);
    }
    reload(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        abortOngoing();
        return neverResult();
      }
      var hasState = 'state' in init && init.state !== undefined;
      var suppliedState;
      if (hasState) {
        if (isUnserializableState(init.state)) {
          return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
        }
        try {
          suppliedState = typeof structuredClone === 'function'
            ? structuredClone(init.state) : copyState(init.state);
        } catch (error) {
          return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
        }
      } else if (isUnserializableState(init.state)) {
        return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
      }
      if (navigationBlocked()) return blockedResult();
      if (initialAboutBlankDocument()) {
        abortOngoing();
        return neverResult();
      }
      abortOngoing();
      var generation = ++navigationGeneration;
      var entry = entries[current];
      var record = RECORDS.get(entry);
      var here = address();
      var destinationRecord = {
        url: here,
        key: '',
        id: '',
        index: -1,
        state: hasState ? copyState(suppliedState) : copyState(record.state),
        sameDocument: false,
        detached: false
      };
      var event = this.__navigateEvent('reload', destinationRecord, {
        canIntercept: true,
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: false,
        info: init.info,
        fresh: true
      });
      event.__fromAPI = true;
      event.__fromEntry = entry;
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(outcome.error);
      }
      if (generation !== navigationGeneration) {
        return rejectedResult(abortError('The navigation was aborted'));
      }
      var intercepted = event.__intercepted === true;
      if (intercepted) prepareTransition(event);
      var self = this;
      if (event.__hasPrecommit === true) {
        return this.__finishDeferred(event, function () {
          if (intercepted) dispatchCurrentEntryChange(self, 'reload', entry);
          prepareScroll(event, here, undefined, intercepted);
          return entry;
        });
      }
      if (intercepted) {
        if (hasState) record.state = copyState(suppliedState);
        dispatchCurrentEntryChange(this, 'reload', entry);
      }
      var frameElement = globalThis.frameElement;
      var inFrame = frameElement !== undefined && frameElement !== null &&
        typeof frameElement === 'object';
      if (!intercepted && inFrame &&
          navigateFrameElement(frameElement, here, {
            mode: 'reload',
            hasState: hasState,
            state: hasState ? copyState(suppliedState) : undefined
          })) {
        return pendingResult(event);
      }
      prepareScroll(event, here, undefined, intercepted);
      return this.__finishIntercept(event, entry);
    }
    forward(options) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
      }
      if (current >= entries.length - 1) {
        return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
      }
      return this.__traverse(current + 1, init);
    }
    traverseTo(key, options) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
      }
      for (var index = 0; index < entries.length; index++) {
        if (RECORDS.get(entries[index]).key === String(key)) {
          return this.__traverse(index, init);
        }
      }
      return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
    }
    __traverse(index, init) {
      if (navigationBlocked()) return blockedResult();
      if (activeIntercept !== null && !activeIntercept.done &&
          activeIntercept.traverseIndex === index &&
          activeIntercept.committed && activeIntercept.finished) {
        return {
          committed: activeIntercept.committed,
          finished: activeIntercept.finished
        };
      }
      abortOngoing();
      var self = this;
      var resolveCommitted;
      var rejectCommitted;
      var resolveFinished;
      var rejectFinished;
      var committed = new Promise(function (resolve, reject) {
        resolveCommitted = resolve;
        rejectCommitted = reject;
      });
      var finished = new Promise(function (resolve, reject) {
        resolveFinished = resolve;
        rejectFinished = reject;
      });
      committed.catch(function () {});
      finished.catch(function () {});
      var record = {
        event: null,
        resolve: resolveFinished,
        reject: rejectFinished,
        rejectCommitted: rejectCommitted,
        committed: committed,
        finished: finished,
        traverseIndex: index,
        done: false,
        pending: true,
        scheduled: true
      };
      activeIntercept = record;
      var pre = {
        committed: committed,
        finished: finished,
        resolveCommitted: resolveCommitted,
        rejectCommitted: rejectCommitted,
        resolveFinished: resolveFinished,
        rejectFinished: rejectFinished,
        record: record
      };
      var begin = function () {
        if (record.done) return;
        var generation = ++navigationGeneration;
        var destination = entries[index];
        var rec = RECORDS.get(destination);
        var before = entries[current];
        var beforeRecord = RECORDS.get(before);
        var frameElement = globalThis.frameElement;
        var inFrame = frameElement !== undefined && frameElement !== null &&
          typeof frameElement === 'object';
        var sameDocument = rec.sameDocument !== false &&
          beforeRecord.sameDocument !== false;
        var hashChange = sameDocument &&
          fragmentOf(rec.url) !== fragmentOf(beforeRecord.url);
        if (!sameDocument) fireBeforeUnload();
        var traverseDestination = rec;
        if (rec.state !== undefined) {
          traverseDestination = {
            url: rec.url,
            key: '',
            id: '',
            index: -1,
            state: copyState(rec.state),
            sameDocument: rec.sameDocument,
            detached: false
          };
        }
        var event = self.__navigateEvent('traverse', traverseDestination, {
          canIntercept: sameDocument,
          cancelable: sameDocument && !inFrame,
          userInitiated: init.userInitiated === true,
          hashChange: hashChange,
          info: init.info
        });
        event.__fromAPI = true;
        event.__fromEntry = before;
        record.event = event;
        var outcome = self.__dispatchNavigate(event);
        if (outcome.canceled) {
          if (!record.done) {
            record.done = true;
            if (activeIntercept === record) activeIntercept = null;
            rejectCommitted(outcome.error);
            rejectFinished(outcome.error);
          }
          return;
        }
        if (record.done) return;
        if (generation !== navigationGeneration) {
          record.done = true;
          if (activeIntercept === record) activeIntercept = null;
          var aborted = abortError('The navigation was aborted');
          rejectCommitted(aborted);
          rejectFinished(aborted);
          return;
        }
        var intercepted = event.__intercepted === true;
        if (intercepted) prepareTransition(event);
        if (!sameDocument && !intercepted && inFrame &&
            navigateFrameElement(frameElement, rec.url, {
              mode: 'traverse',
              targetIndex: index
            })) {
          record.event = event;
          activeIntercept = record;
          return;
        }
        var commitTraverse = function () {
          if (!sameDocument) {
            beforeRecord.scrollY = currentScrollY();
            current = index;
            reindex();
            commitLocation(rec.url);
            if (intercepted) {
              prepareScroll(event, rec.url, rec.scrollY, intercepted);
              dispatchCurrentEntryChange(self, 'traverse', before);
            } else {
              setTargetFragment(rec.url);
            }
            return destination;
          }
          beforeRecord.scrollY = currentScrollY();
          current = index;
          reindex();
          commitLocation(rec.url);
          if (typeof globalThis.__zipHistorySetIndex === 'function') {
            globalThis.__zipHistorySetIndex(index);
          }
          if (intercepted) {
            if (typeof pre.resolveCommitted === 'function') {
              pre.resolveCommitted(destination);
            }
            resolveTransitionCommitted(event, destination);
            dispatchCurrentEntryChange(self, 'traverse', before);
          }
          var stateText = typeof globalThis.__zipHistoryCurrentStateText === 'function'
            ? globalThis.__zipHistoryCurrentStateText() : '';
          if (typeof globalThis.__zipDispatchPopState === 'function') {
            globalThis.__zipDispatchPopState(stateText);
          }
          prepareScroll(event, rec.url, rec.scrollY, intercepted);
          if (hashChange) {
            dispatchHashChange(beforeRecord.url, rec.url);
          }
          if (!intercepted) {
            Promise.resolve().then(function () {
              dispatchCurrentEntryChange(self, 'traverse', before);
            });
          }
          return destination;
        };
        if (event.__hasPrecommit === true) {
          self.__finishDeferred(event, commitTraverse, pre);
          return;
        }
        var entry = commitTraverse();
        self.__finishIntercept(event, entry, pre);
      };
      if (typeof setTimeout === 'function') {
        setTimeout(begin, 0);
      } else {
        Promise.resolve().then(begin);
      }
      return { committed: committed, finished: finished };
    }
    __startFinish(event, entry, record, resolveFinished, rejectFinished) {
      var self = this;
      function success() {
        if (record.done) return;
        record.done = true;
        if (activeIntercept === record) activeIntercept = null;
        if (event.__scrollMode === 'after-transition' && event.__scrollDone !== true &&
            event.__scrollGeneration === scrollGeneration) {
          event.__scrollDone = true;
          applyScrollForURL(event.__destination.url, event.__scrollRestore);
        }
        resetFocusForEvent(event);
        event.__finished = true;
        self.dispatchEvent(trustEvent(new Event('navigatesuccess')));
        clearTransition(event);
        if (typeof event.__resolveCommitted === 'function') {
          event.__resolveCommitted(entry);
        }
        resolveFinished(entry);
        if (typeof event.__transitionResolve === 'function') {
          event.__transitionResolve(undefined);
        }
      }
      function failure(error) {
        if (record.done) return;
        record.done = true;
        if (activeIntercept === record) activeIntercept = null;
        event.__finished = true;
        if (event.__zipController !== null && event.__zipController !== undefined &&
            event.__zipController.signal.aborted !== true) {
          try { event.__zipController.abort(error); } catch (ignored) {}
        }
        resetFocusForEvent(event);
        self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
        clearTransition(event);
        if (typeof event.__rejectCommitted === 'function') {
          event.__rejectCommitted(error);
        }
        rejectFinished(error);
        if (typeof event.__transitionReject === 'function') {
          event.__transitionReject(error);
        }
      }
      var handlers = event.__handlers || [];
      if (event.__intercepted === true || event.__hasPrecommit === true) {
        if (handlers.length > 0) {
          var chain;
          try {
            chain = runHandlers(handlers);
          } catch (error) {
            chain = Promise.reject(error);
          }
          Promise.resolve(chain).then(success, failure);
        } else {
          Promise.resolve().then(success);
        }
      } else {
        Promise.resolve().then(success);
      }
    }
    __finishIntercept(event, entry, pre) {
      if (pre === undefined || pre === null) {
        if (isCrossDocumentNonIntercept(event)) {
          return pendingResult(event);
        }
      }
      var committed;
      var finished;
      var resolveFinished;
      var rejectFinished;
      var record;
      if (pre !== undefined && pre !== null) {
        committed = pre.committed;
        finished = pre.finished;
        resolveFinished = pre.resolveFinished;
        rejectFinished = pre.rejectFinished;
        record = pre.record;
        record.event = event;
        if (record.done) return { committed: committed, finished: finished };
        activeIntercept = record;
        record.pending = false;
        prepareTransition(event);
        pre.resolveCommitted(entry);
        resolveTransitionCommitted(event, entry);
      } else {
        finished = new Promise(function (resolve, reject) {
          resolveFinished = resolve;
          rejectFinished = reject;
        });
        finished.catch(function () {});
        var rejectCommitted;
        if (event.__intercepted === true) {
          committed = Promise.resolve(entry);
        } else {
          var resolveCommitted;
          committed = new Promise(function (resolve, reject) {
            resolveCommitted = resolve;
            rejectCommitted = reject;
          });
          committed.catch(function () {});
          event.__resolveCommitted = resolveCommitted;
          event.__rejectCommitted = rejectCommitted;
          if (!isCrossDocumentNonIntercept(event)) {
            resolveCommitted(entry);
          }
        }
        prepareTransition(event);
        if (event.__intercepted === true) {
          resolveTransitionCommitted(event, entry);
        }
        record = {
          event: event,
          resolve: resolveFinished,
          reject: rejectFinished,
          rejectCommitted: rejectCommitted,
          done: false
        };
        activeIntercept = record;
      }
      this.__startFinish(event, entry, record, resolveFinished, rejectFinished);
      return { committed: committed, finished: finished };
    }
    __finishDeferred(event, commit, pre) {
      var self = this;
      var resolveCommitted;
      var rejectCommitted;
      var resolveFinished;
      var rejectFinished;
      var committed;
      var finished;
      var record;
      if (pre !== undefined && pre !== null) {
        committed = pre.committed;
        finished = pre.finished;
        resolveCommitted = pre.resolveCommitted;
        rejectCommitted = pre.rejectCommitted;
        resolveFinished = pre.resolveFinished;
        rejectFinished = pre.rejectFinished;
        record = pre.record;
        record.event = event;
        record.pending = true;
        if (record.done) return { committed: committed, finished: finished };
        activeIntercept = record;
        prepareTransition(event);
      } else {
        committed = new Promise(function (resolve, reject) {
          resolveCommitted = resolve;
          rejectCommitted = reject;
        });
        finished = new Promise(function (resolve, reject) {
          resolveFinished = resolve;
          rejectFinished = reject;
        });
        committed.catch(function () {});
        finished.catch(function () {});
        prepareTransition(event);
        record = {
          event: event,
          resolve: resolveFinished,
          reject: rejectFinished,
          rejectCommitted: rejectCommitted,
          done: false,
          pending: true
        };
        activeIntercept = record;
      }
      var promises = event.__precommitPromises || [];
      var wait = promises.length === 0 ? Promise.resolve() : Promise.all(promises);
      wait.then(function () {
        if (record.done) return;
        var entry;
        try {
          entry = commit();
        } catch (error) {
          record.done = true;
          if (activeIntercept === record) activeIntercept = null;
          event.__precommitOpen = false;
          event.__finished = true;
          resetFocusForEvent(event);
          self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
          rejectCommitted(error);
          rejectTransitionCommitted(event, error);
          rejectFinished(error);
          return;
        }
        event.__precommitOpen = false;
        record.pending = false;
        if (record.done) return;
        resolveCommitted(entry);
        resolveTransitionCommitted(event, entry);
        self.__startFinish(event, entry, record, resolveFinished, rejectFinished);
      }, function (error) {
        if (record.done) return;
        record.done = true;
        if (activeIntercept === record) activeIntercept = null;
        event.__precommitOpen = false;
        event.__finished = true;
        if (event.__zipController !== null && event.__zipController !== undefined) {
          try {
            event.__zipController.abort(error);
          } catch (ignored) {}
        }
        resetFocusForEvent(event);
        self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
        rejectCommitted(error);
        rejectTransitionCommitted(event, error);
        rejectFinished(error);
      });
      return { committed: committed, finished: finished };
    }
    __move(type, url, init) {
      if (isUnserializableState(init.state)) {
        return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
      }
      if (navigationBlocked()) return blockedResult();
      abortOngoing();
      var generation = ++navigationGeneration;
      var before = entries[current];
      var beforeRecord = RECORDS.get(before);
      var here = address();
      var sameDocument = sameDocumentURL(url, here) &&
        !(url === here && fragmentOf(here) === '');
      var mode = init.history === 'replace' || init.history === 'push'
        ? init.history : 'auto';
      if (mode === 'auto') {
        mode = url === beforeRecord.url ||
          (sameDocument && globalThis.__zipDocumentLoaded !== true) ? 'replace' : 'push';
      }
      var history = mode === 'replace' ? 'replace' : 'push';
      var navigationType = history;
      var key = history === 'replace' ? beforeRecord.key : uuid();
      var id = uuid();
      var index = history === 'replace' ? current : current + 1;
      var provisional = createEntry(url, key, id, init.state, sameDocument);
      if (navigationBlocked()) return blockedResult();
      var provisionalRecord = RECORDS.get(provisional);
      provisionalRecord.index = index;
      var destinationRecord = {
        url: url,
        key: '',
        id: '',
        index: -1,
        state: copyState(init.state),
        sameDocument: sameDocument,
        detached: false
      };
      var event = this.__navigateEvent(navigationType, destinationRecord, {
        canIntercept: sameDocument || sameOrigin(url, here),
        cancelable: true,
        userInitiated: init.userInitiated === true,
        hashChange: sameDocument && fragmentOf(url) !== fragmentOf(here),
        info: init.info,
        sourceElement: init.sourceElement,
        downloadRequest: init.downloadRequest,
        formData: init.formData,
        fresh: true
      });
      event.__fromAPI = true;
      event.__fromEntry = before;
      var outcome = this.__dispatchNavigate(event);
      if (outcome.canceled) {
        return rejectedResult(outcome.error);
      }
      if (detachedNavigationWindow()) {
        var detachedError = abortError('The navigation was aborted');
        if (event.__zipController !== null && event.__zipController !== undefined &&
            event.__zipController.signal.aborted !== true) {
          try { event.__zipController.abort(detachedError); } catch (ignored) {}
        }
        this.dispatchEvent(navigateErrorEvent(detachedError, event.__zipAddress));
        return rejectedResult(detachedError);
      }
      if (generation !== navigationGeneration) {
        return rejectedResult(abortError('The navigation was aborted'));
      }
      var intercepted = event.__intercepted === true;
      if (intercepted) prepareTransition(event);
      var self = this;
      var commitMove = function () {
        var finalURL = event.__destination.__record.url;
        var finalType = event.__redirectHistory === 'push' ||
          event.__redirectHistory === 'replace' ? event.__redirectHistory : history;
        var finalState = event.__fromAPI === true
          ? event.__destination.__record.state : init.state;
        var finalKey = finalType === history ? key
          : (finalType === 'replace' ? beforeRecord.key : uuid());
        var finalId = finalType === history ? id : uuid();
        if (!sameDocument) {
          var frameElement = globalThis.frameElement;
          var inFrame = frameElement !== undefined && frameElement !== null &&
            typeof frameElement === 'object';
          if (!intercepted && inFrame &&
              navigateFrameElement(frameElement, finalURL, {
                mode: finalType,
                state: finalState
              })) {
            return provisional;
          }
          beforeRecord.scrollY = currentScrollY();
          var crossEntry = createEntry(finalURL, finalKey, finalId, finalState, intercepted);
          var crossRemoved = [];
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
          syncHistoryEntry(finalURL, finalState, finalType);
          if (intercepted) {
            dispatchCurrentEntryChange(self, finalType, before);
            disposeEntries(crossRemoved);
          }
          prepareScroll(event, finalURL, undefined, intercepted);
          return entries[current];
        }
        beforeRecord.scrollY = currentScrollY();
        var entry = createEntry(finalURL, finalKey, finalId, finalState, true);
        var removed = [];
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
        syncHistoryEntry(finalURL, finalState, finalType);
        prepareScroll(event, finalURL, undefined, intercepted);
        dispatchCurrentEntryChange(self, finalType, before);
        disposeEntries(removed);
        return entries[current];
      };
      if (event.__hasPrecommit === true) {
        return this.__finishDeferred(event, commitMove);
      }
      var entry = commitMove();
      return this.__finishIntercept(event, entry);
    }
    __navigateEvent(navigationType, record, fields) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var destination = new NavigationDestination(record);
      var event = new NavigateEvent('navigate', {
        cancelable: fields.cancelable,
        navigationType: navigationType,
        destination: destination,
        canIntercept: fields.canIntercept,
        userInitiated: fields.userInitiated,
        hashChange: fields.hashChange,
        signal: controller === null ? undefined : controller.signal,
        info: fields.info,
        sourceElement: fields.sourceElement,
        downloadRequest: fields.downloadRequest,
        formData: fields.formData
      });
      event.__trusted = true;
      event.__focusGeneration = focusGenerationNow();
      trustEvent(event);
      Object.defineProperty(event, '__zipController', { value: controller, configurable: true });
      Object.defineProperty(event, '__zipWindow', { value: globalThis, configurable: true });
      Object.defineProperty(event, '__zipAddress', { value: address(), configurable: true });
      return event;
    }
    __dispatchNavigate(event) {
      var controller = event.__zipController;
      currentNavigateEvent = event;
      try {
        this.dispatchEvent(event);
      } finally {
        currentNavigateEvent = null;
      }
      event.__dispatchComplete = true;
      if (event.defaultPrevented) {
        if (controller !== null) {
          controller.abort();
        }
        var reason = abortError('The navigation was aborted');
        var self = this;
        var addressText = event.__zipAddress;
        Promise.resolve().then(function () {
          self.dispatchEvent(navigateErrorEvent(reason, addressText));
        });
        return { canceled: true, error: reason };
      }
      applyPrecommitHandlers(event);
      return { canceled: false };
    }
  }
  handlerProperty(Navigation.prototype, 'navigate');
  handlerProperty(Navigation.prototype, 'navigatesuccess');
  handlerProperty(Navigation.prototype, 'navigateerror');
  handlerProperty(Navigation.prototype, 'currententrychange');
  Object.defineProperty(Navigation.prototype, Symbol.toStringTag, {
    value: 'Navigation', configurable: true
  });

  function pendingResult(event) {
    var resolveCommitted;
    var rejectCommitted;
    var resolveFinished;
    var rejectFinished;
    var committed = new Promise(function (resolve, reject) {
      resolveCommitted = resolve;
      rejectCommitted = reject;
    });
    var finished = new Promise(function (resolve, reject) {
      resolveFinished = resolve;
      rejectFinished = reject;
    });
    committed.catch(function () {});
    finished.catch(function () {});
    var record = {
      event: event,
      resolve: resolveFinished,
      reject: rejectFinished,
      rejectCommitted: rejectCommitted,
      done: false
    };
    activeIntercept = record;
    return { committed: committed, finished: finished };
  }

  function isCrossDocumentNonIntercept(event) {
    return event.__intercepted !== true && event.__destination !== undefined &&
      event.__destination !== null && event.__destination.sameDocument === false;
  }

  function neverResult() {
    var never = function () {};
    return { committed: new Promise(never), finished: new Promise(never) };
  }

  function initialAboutBlankDocument() {
    return globalThis.__zipInitialAboutBlank === true;
  }

  function rejectedResult(error) {
    var committed = Promise.reject(error);
    var finished = Promise.reject(error);
    committed.catch(function () {});
    finished.catch(function () {});
    return { committed: committed, finished: finished };
  }
