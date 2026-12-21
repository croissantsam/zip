    traverseTo(key: unknown, options?: NavigateOptions) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
      }
      for (var index = 0; index < entries.length; index++) {
        if (RECORDS.get(entries[index]!)!.key === String(key)) {
          return this.__traverse(index, init);
        }
      }
      return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
    }
    __traverse(index: number, init: NavigateOptions) {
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
      var resolveCommitted: ((value: unknown) => void) | undefined;
      var rejectCommitted: ((error: unknown) => void) | undefined;
      var resolveFinished: ((value: unknown) => void) | undefined;
      var rejectFinished: ((error: unknown) => void) | undefined;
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
      var record: NavActiveIntercept = {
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
        var destination = entries[index]!;
        var rec = RECORDS.get(destination)!;
        var before = entries[current]!;
        var beforeRecord = RECORDS.get(before)!;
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
            rejectCommitted!(outcome.error);
            rejectFinished!(outcome.error);
          }
          return;
        }
        if (record.done) return;
        if (generation !== navigationGeneration) {
          record.done = true;
          if (activeIntercept === record) activeIntercept = null;
          var aborted = abortError('The navigation was aborted');
          rejectCommitted!(aborted);
          rejectFinished!(aborted);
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
              pre.resolveCommitted!(destination);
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
    __startFinish(event: NavigateEvent, entry: NavigationHistoryEntry, record: NavActiveIntercept, resolveFinished: (value: unknown) => void, rejectFinished: (error: unknown) => void) {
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
      function failure(error: unknown) {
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
    __finishIntercept(event: NavigateEvent, entry: NavigationHistoryEntry, pre?: FinishPre) {
      if (pre === undefined || pre === null) {
        if (isCrossDocumentNonIntercept(event)) {
          return pendingResult(event);
        }
      }
      var committed: Promise<unknown>;
      var finished: Promise<unknown>;
      var resolveFinished: ((value: unknown) => void) | undefined;
      var rejectFinished: ((error: unknown) => void) | undefined;
      var record: NavActiveIntercept;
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
        pre.resolveCommitted!(entry);
        resolveTransitionCommitted(event, entry);
      } else {
        finished = new Promise(function (resolve, reject) {
          resolveFinished = resolve;
          rejectFinished = reject;
        });
        finished.catch(function () {});
        var rejectCommitted: ((error: unknown) => void) | undefined;
        if (event.__intercepted === true) {
          committed = Promise.resolve(entry);
        } else {
          var resolveCommitted: ((value: unknown) => void) | undefined;
          committed = new Promise(function (resolve, reject) {
            resolveCommitted = resolve;
            rejectCommitted = reject;
          });
          committed.catch(function () {});
          event.__resolveCommitted = resolveCommitted;
          event.__rejectCommitted = rejectCommitted;
          if (!isCrossDocumentNonIntercept(event)) {
            resolveCommitted!(entry);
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
      this.__startFinish(event, entry, record, resolveFinished!, rejectFinished!);
      return { committed: committed, finished: finished };
    }
    __finishDeferred(event: NavigateEvent, commit: () => unknown, pre?: FinishPre) {
      var self = this;
      var resolveCommitted: ((value: unknown) => void) | undefined;
      var rejectCommitted: ((error: unknown) => void) | undefined;
      var resolveFinished: ((value: unknown) => void) | undefined;
      var rejectFinished: ((error: unknown) => void) | undefined;
      var committed: Promise<unknown>;
      var finished: Promise<unknown>;
      var record: NavActiveIntercept;
      if (pre !== undefined && pre !== null) {
        committed = pre.committed;
        finished = pre.finished;
        resolveCommitted = pre.resolveCommitted;
        rejectCommitted = pre.rejectCommitted;
        resolveFinished = pre.resolveFinished;
