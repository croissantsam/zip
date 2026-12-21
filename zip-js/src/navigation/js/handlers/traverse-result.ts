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
        var entry: NavigationHistoryEntry;
        try {
          entry = commit() as NavigationHistoryEntry;
        } catch (error) {
          record.done = true;
          if (activeIntercept === record) activeIntercept = null;
          event.__precommitOpen = false;
          event.__finished = true;
          resetFocusForEvent(event);
          self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
          rejectCommitted!(error);
          rejectTransitionCommitted(event, error);
          rejectFinished!(error);
          return;
        }
        event.__precommitOpen = false;
        record.pending = false;
        if (record.done) return;
        resolveCommitted!(entry);
        resolveTransitionCommitted(event, entry);
        self.__startFinish(event, entry, record, resolveFinished!, rejectFinished!);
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
        rejectCommitted!(error);
        rejectTransitionCommitted(event, error);
        rejectFinished!(error);
      });
      return { committed: committed, finished: finished };
    }
    __move(type: string, url: string, init: NavigateOptions) {
      if (isUnserializableState(init.state)) {
        return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
      }
      if (navigationBlocked()) return blockedResult();
      abortOngoing();
      var generation = ++navigationGeneration;
      var before = entries[current]!;
      var beforeRecord = RECORDS.get(before)!;
      var here = address();
      var sameDocument = sameDocumentURL(url, here) &&
        !(url === here && fragmentOf(here) === '');
      var mode = init.history === 'replace' || init.history === 'push'
        ? init.history : 'auto';
      if (mode === 'auto') {
        mode = url === beforeRecord.url ||
          (sameDocument && (globalThis as unknown as { __zipDocumentLoaded?: boolean }).__zipDocumentLoaded !== true) ? 'replace' : 'push';
      }
      var history = mode === 'replace' ? 'replace' : 'push';
      var navigationType = history;
      var key = history === 'replace' ? beforeRecord.key : uuid();
      var id = uuid();
      var index = history === 'replace' ? current : current + 1;
      var provisional = createEntry(url, key, id, init.state, sameDocument);
      if (navigationBlocked()) return blockedResult();
      var provisionalRecord = RECORDS.get(provisional)!;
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
          syncHistoryEntry(finalURL, finalState, finalType);
          if (intercepted) {
            dispatchCurrentEntryChange(self, finalType, before);
            disposeEntries(crossRemoved);
          }
          prepareScroll(event, finalURL, undefined, intercepted);
          return entries[current]!;
        }
        beforeRecord.scrollY = currentScrollY();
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
        syncHistoryEntry(finalURL, finalState, finalType);
        prepareScroll(event, finalURL, undefined, intercepted);
        dispatchCurrentEntryChange(self, finalType, before);
        disposeEntries(removed);
        return entries[current]!;
      };
      if (event.__hasPrecommit === true) {
        return this.__finishDeferred(event, commitMove);
      }
      var entry = commitMove();
      return this.__finishIntercept(event, entry);
    }
    __navigateEvent(navigationType: string, record: NavigationRecord, fields: NavigateEventFields) {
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
    __dispatchNavigate(event: NavigateEvent): { canceled: boolean; error?: unknown } {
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
          controller!.abort();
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

