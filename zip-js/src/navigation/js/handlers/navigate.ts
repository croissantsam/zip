    navigate(url: unknown, options?: NavigateOptions) {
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
    back(options?: NavigateOptions) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
      }
      if (current === 0) {
        return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
      }
      return this.__traverse(current - 1, init);
    }
    reload(options?: unknown) {
      var init: { state?: unknown; userInitiated?: unknown; info?: unknown } =
        options && typeof options === 'object'
          ? (options as { state?: unknown; userInitiated?: unknown; info?: unknown })
          : {};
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
      var entry = entries[current]!;
      var record = RECORDS.get(entry)!;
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
    forward(options?: NavigateOptions) {
      var init = options && typeof options === 'object' ? options : {};
      if (opaqueOriginDocument()) {
        return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
      }
      if (current >= entries.length - 1) {
        return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
      }
      return this.__traverse(current + 1, init);
    }
