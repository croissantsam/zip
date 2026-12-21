  interface NavigateController {
    redirect: (url: unknown, options?: unknown) => void;
    addHandler: (handler: unknown) => Promise<void>;
  }
  function abortError(message: string) {
    return new DOMException(message, 'AbortError');
  }

  function dispatchCurrentEntryChange(navigation: Navigation, type: string | null, from: unknown) {
    var event = trustEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
      navigationType: type,
      from: from
    }));
    navigation.dispatchEvent(event);
  }

  function scrollModeOf(event: NavigateEvent) {
    return event.__scrollMode === 'manual' || event.__scrollMode === 'after-transition'
      ? event.__scrollMode : 'auto';
  }

  function prepareScroll(event: NavigateEvent, url: unknown, restoreY: unknown, intercepted: boolean) {
    event.__scrollRestore = restoreY;
    event.__scrollGeneration = scrollGeneration;
    var mode = scrollModeOf(event);
    if (intercepted && (mode === 'manual' || mode === 'after-transition')) {
      return;
    }
    applyScrollForURL(url, restoreY);
  }

  var transitionState: NavigationTransition | null = null;
  var currentNavigateEvent: NavigateEvent | null = null;

  class NavigationTransition {
    declare __from: NavigationHistoryEntry | null;
    declare __to: NavigationDestination | null;
    declare __navigationType: string | null;
    declare __finished: Promise<unknown>;
    declare __committed: Promise<unknown>;
    constructor(from: NavigationHistoryEntry | null, to: NavigationDestination | null, navigationType: string | null, finished: Promise<unknown>, committed: Promise<unknown>) {
      this.__from = from;
      this.__to = to;
      this.__navigationType = navigationType;
      this.__finished = finished;
      this.__committed = committed;
    }
    get from() { return this.__from; }
    get to() { return this.__to; }
    get navigationType() { return this.__navigationType; }
    get finished() { return this.__finished; }
    get committed() { return this.__committed; }
  }
  Object.defineProperty(NavigationTransition.prototype, Symbol.toStringTag, {
    value: 'NavigationTransition', configurable: true
  });

  function prepareTransition(event: NavigateEvent) {
    if (event.__intercepted !== true) return null;
    if ((event as unknown as { __transition?: unknown }).__transition !== undefined) return (event as unknown as { __transition: NavigationTransition }).__transition;
    var resolveFinished: ((value: unknown) => void) | undefined;
    var rejectFinished: ((error: unknown) => void) | undefined;
    var finished = new Promise(function (resolve, reject) {
      resolveFinished = resolve;
      rejectFinished = reject;
    });
    finished.catch(function () {});
    var resolveCommitted: ((value: unknown) => void) | undefined;
    var rejectCommitted: ((error: unknown) => void) | undefined;
    var committed = new Promise(function (resolve, reject) {
      resolveCommitted = resolve;
      rejectCommitted = reject;
    });
    committed.catch(function () {});
    var transition = new NavigationTransition(
      (event.__fromEntry as NavigationHistoryEntry | null) || null, event.__destination, event.__navigationType,
      finished, committed);
    (event as unknown as { __transition: NavigationTransition }).__transition = transition;
    (event as unknown as { __transitionResolve: unknown }).__transitionResolve = resolveFinished;
    (event as unknown as { __transitionReject: unknown }).__transitionReject = rejectFinished;
    (event as unknown as { __transitionResolveCommitted: unknown }).__transitionResolveCommitted = resolveCommitted;
    (event as unknown as { __transitionRejectCommitted: unknown }).__transitionRejectCommitted = rejectCommitted;
    transitionState = transition;
    return transition;
  }

  function resolveTransitionCommitted(event: unknown, entry: unknown) {
    if (event !== null && event !== undefined &&
        typeof (event as { __transitionResolveCommitted?: unknown }).__transitionResolveCommitted === 'function') {
      ((event as { __transitionResolveCommitted: (value: unknown) => void }).__transitionResolveCommitted)(entry);
    }
  }

  function rejectTransitionCommitted(event: unknown, error: unknown) {
    if (event !== null && event !== undefined &&
        typeof (event as { __transitionRejectCommitted?: unknown }).__transitionRejectCommitted === 'function') {
      ((event as { __transitionRejectCommitted: (value: unknown) => void }).__transitionRejectCommitted)(error);
    }
  }

  function clearTransition(event: NavigateEvent) {
    if ((event as unknown as { __transition?: unknown }).__transition !== undefined && transitionState === (event as unknown as { __transition?: unknown }).__transition) {
      transitionState = null;
    }
  }

  function focusGenerationNow() {
    if (typeof globalThis.__zipFocusGeneration === 'function') {
      return Number(globalThis.__zipFocusGeneration()) || 0;
    }
    return 0;
  }

  function resetFocusForEvent(event: NavigateEvent) {
    if (event.__intercepted !== true || event.__focusReset === 'manual') {
      return;
    }
    if (event.__focusGeneration !== focusGenerationNow()) {
      return;
    }
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined) return;
    var active = null;
    try {
      active = document_.activeElement;
    } catch (error) {}
    if (active === null || active === undefined || active === document_.body) {
      return;
    }
    if (typeof globalThis.__zipSetFocus === 'function') {
      try {
        globalThis.__zipSetFocus(active, false);
      } catch (error) {}
    }
  }

  function detachedNavigationWindow() {
    var frameElement = globalThis.frameElement;
    return frameElement !== undefined && frameElement !== null &&
      typeof frameElement === 'object' && frameElement.isConnected === false;
  }

  function opaqueOriginDocument() {
    if ((globalThis as unknown as { __zipOpaqueOrigin?: boolean }).__zipOpaqueOrigin === true) return true;
    try {
      var location = globalThis.location;
      var href = location && typeof location.href === 'string'
        ? location.href : address();
      if (/^data:/i.test(href)) return true;
      if (/^(about|blob):/i.test(href)) return false;
      if (location && location.origin === 'null') return true;
      if (globalThis.origin === 'null') return true;
    } catch (error) {}
    return false;
  }

  function navigationBaseURL() {
    try {
      var document_ = globalThis.document;
      if (document_ && typeof document_.baseURI === 'string' &&
          document_.baseURI !== '' && document_.baseURI !== 'about:blank') {
        return document_.baseURI;
      }
    } catch (error) {}
    return address();
  }

  function navigationBlocked() {
    if (detachedNavigationWindow()) return true;
    try {
      return typeof globalThis.__zipUnloading === 'function' &&
        globalThis.__zipUnloading() === true;
    } catch (error) {
      return false;
    }
  }

  function blockedResult() {
    return rejectedResult(new DOMException(
      'The document is not fully active', 'InvalidStateError'));
  }

  function applyPrecommitHandlers(event: NavigateEvent) {
    if (event.__hasPrecommit !== true) return;
    event.__precommitOpen = true;
    event.__precommitPromises = [];
    var closed = false;
    var controller: NavigateController = {
      redirect: function (url: unknown, options?: unknown) {
        if (event.__precommitOpen !== true) {
          throw new DOMException(
            'The navigation is no longer waiting to commit', 'InvalidStateError');
        }
        if (detachedNavigationWindow()) {
          throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
        }
        if (event.__navigationType === 'traverse' ||
            event.__navigationType === 'reload') {
          throw new DOMException('This navigation cannot be redirected', 'InvalidStateError');
        }
        var resolved = resolveTarget(url, navigationBaseURL());
        if (resolved === null) {
          throw new DOMException('The URL is not valid', 'SyntaxError');
        }
        if (!sameOrigin(resolved.href, address())) {
          throw new DOMException('The URL is not same origin with the document', 'SecurityError');
        }
        var record = event.__destination.__record;
        var newInfo = undefined;
        var hasNewInfo = false;
        var newState = undefined;
        var hasNewState = false;
        var newHistory = undefined;
        if (options && typeof options === 'object') {
          if ('info' in options && options.info !== undefined) {
            newInfo = options.info;
            hasNewInfo = true;
          }
          if ('state' in options && options.state !== undefined) {
            if ((typeof WritableStream === 'function' &&
                 options.state instanceof WritableStream) ||
                (typeof SharedArrayBuffer === 'function' &&
                 options.state instanceof SharedArrayBuffer)) {
              throw new DOMException('The state could not be cloned', 'DataCloneError');
            }
            if (typeof structuredClone === 'function') {
              try {
                newState = structuredClone(options.state);
              } catch (error) {
                throw new DOMException(
                  'The state could not be cloned', 'DataCloneError');
              }
            } else {
              newState = copyState(options.state);
            }
            hasNewState = true;
          }
          if ((options as { history?: unknown }).history === 'push' || (options as { history?: unknown }).history === 'replace') {
            newHistory = (options as { history?: unknown }).history;
          } else if ((options as { history?: unknown }).history !== undefined) {
            throw new TypeError('Invalid history value');
          }
        }
        if (resolved.href === address()) {
          throw new DOMException(
            'The URL is the same as the current URL', 'InvalidStateError');
        }
        record.url = resolved.href;
        if (hasNewInfo) {
          event.__info = newInfo;
        }
        if (hasNewState) {
          record.state = newState;
          if (event.__fromAPI === true) {
            (event as unknown as { __redirectState?: unknown }).__redirectState = newState;
          }
        }
        if (newHistory !== undefined) {
          event.__redirectHistory = newHistory;
        }
      },
      addHandler: function (handler: unknown) {
        if (event.__precommitOpen !== true) {
          throw new DOMException(
            'The navigation is no longer waiting to commit', 'InvalidStateError');
        }
        if (detachedNavigationWindow()) {
          throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
        }
        if (typeof handler !== 'function') {
          throw new TypeError('The handler must be a function');
        }
        event.__handlers.push(handler as (...args: unknown[]) => unknown);
        return Promise.resolve();
      }
    };
    var list = event.__precommitHandlers.slice();
    for (var index = 0; index < list.length; index++) {
      var detachedPrecommit = detachedRealmError(list[index] || detachedNavigationWindow());
      if (detachedPrecommit !== null) {
        event.__precommitPromises.push(Promise.reject(detachedPrecommit));
        continue;
      }
      try {
        var result = ((list[index]!.call as unknown as (thisArg: undefined, controller: NavigateController) => unknown))(undefined, controller);
        if (result !== undefined) {
          event.__precommitPromises.push(Promise.resolve(result));
        }
      } catch (error) {
        event.__precommitPromises.push(Promise.reject(error));
      }
    }
  }

  function detachedRealmError(handler: unknown) {
    if (handler === true) {
      return new Error('The navigation window is detached');
    }
    if (typeof handler !== 'function') return null;
    if (detachedNavigationWindow()) {
      return new Error('The navigation window is detached');
    }
    try {
      var list = globalThis.__zipDetachedWindows;
      if (!Array.isArray(list)) return null;
      for (var index = 0; index < list.length; index++) {
        var view = list[index];
        if (view === null || view === undefined) continue;
        var detached = view.__zipFrameActive === false;
        if (!detached) {
          try {
            detached = view.frameElement !== null &&
              view.frameElement !== undefined &&
              view.frameElement.isConnected === false;
          } catch (error) { detached = true; }
        }
        if (!detached) continue;
        try {
          if (typeof view.Function === 'function' && handler instanceof view.Function) {
            return new Error('The handler belongs to a detached window');
          }
        } catch (error) {}
      }
    } catch (error) {}
    return null;
  }

