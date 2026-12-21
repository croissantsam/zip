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
        } else if ((globalThis as unknown as { __zipInitialJavascriptUrl?: boolean }).__zipInitialJavascriptUrl === true) {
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
    updateCurrentEntry(options: UpdateCurrentEntryOptions) {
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
      if ((globalThis as unknown as { __zipFrameActive?: boolean }).__zipFrameActive === false || frameDetached ||
          (globalThis as unknown as { __zipOpaqueOrigin?: boolean }).__zipOpaqueOrigin === true || opaqueOriginDocument() ||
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
      var entry = entries[current]!;
      var before = entry;
      RECORDS.get(entry)!.state = cloned;
      dispatchCurrentEntryChange(this, null, before);
    }
