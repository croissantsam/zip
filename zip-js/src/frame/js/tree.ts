  // True for a frame element: an `iframe`, an obsolete `frame`, and the
  // embedded browsing contexts of `object` and `embed`.
  function isFrame(frame: unknown): frame is FrameElement {
    var tag = (frame as Element).localName;
    return tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed';
  }

  // Runs the insertion steps of one frame, in the order of the tree write.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameInsert'] = function (frame: unknown): void {
    if (frame === null || frame === undefined || typeof frame !== 'object' ||
        (frame as Node).nodeType !== 1 || !isFrame(frame)) {
      return;
    }
    schedule(frame);
  };

  // Runs the unload events of the frames a tree write removes from the
  // document. The write has not run yet, so the frame is still connected and
  // its window can run the handlers a page gave it.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameDisconnect'] = function (node: unknown): void {
    if ((globalThis.__zipSuppressFrameDisconnect as unknown) === true) {
      return;
    }
    if (node === null || node === undefined || typeof node !== 'object') {
      return;
    }
    var frames: FrameElement[] = [];
    collectTree(node as Node, frames);
    var leaving: FrameWindow[] = [];
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      if (frame.isConnected !== true || frame.parentNode === null) {
        continue;
      }
      var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
      if (window_ === undefined || window_ === null ||
          window_.__zipFrameActive === false) {
        continue;
      }
      leaving.push(window_);
    }
    if (leaving.length === 0) {
      return;
    }
    // A navigation the frame intercepted fails as soon as the frame leaves the
    // document, before the tree write runs.
    for (var abortAt = 0; abortAt < leaving.length; abortAt++) {
      if (typeof leaving[abortAt]!.__zipNavigationAbort === 'function') {
        leaving[abortAt]!.__zipNavigationAbort!();
      }
      if (typeof leaving[abortAt]!.__zipNavigationDetach === 'function') {
        leaving[abortAt]!.__zipNavigationDetach!();
      }
    }
    // A move keeps the document of the frame, so it aborts the navigation
    // without running the unload events.
    if ((globalThis.__zipSuppressFrameUnload as unknown) === true) {
      return;
    }
    for (var pendingAt = 0; pendingAt < leaving.length; pendingAt++) {
      var detachedWindow = leaving[pendingAt]!;
      try {
        var registry = globalThis.__zipDetachedWindows as unknown as unknown[] | undefined;
        if (!Array.isArray(registry)) {
          registry = [];
          Object.defineProperty(globalThis, '__zipDetachedWindows', {
            value: registry, configurable: true
          });
        }
        if (registry.indexOf(detachedWindow) < 0) {
          registry.push(detachedWindow);
        }
      } catch (error) {}
      PENDING_UNLOAD.push(detachedWindow);
    }
  };
  // Fires the pending unload events after the tree write removed the frame.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameDisconnectAfter'] = function (): void {
    if (PENDING_UNLOAD.length === 0) return;
    var leaving = PENDING_UNLOAD;
    PENDING_UNLOAD = [];
    globalThis.__zipSetUnloading(true);
    try {
      for (var at = 0; at < leaving.length; at++) {
        var window_ = leaving[at]!;
        if (window_.__zipFrameActive === false) {
          continue;
        }
        fireUnload(window_ as unknown as LifecycleTarget, window_.document as unknown as LifecycleTarget | null | undefined);
        window_.__zipFrameActive = false;
      }
    } finally {
      globalThis.__zipSetUnloading(false);
    }
  };
  var PENDING_UNLOAD: FrameWindow[] = [];

  // Collects the frames a tree write brings into the document, in tree order.
  function collectTree(node: Node | null, into: FrameElement[]): void {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (node.nodeType === 1 && isFrame(node)) {
      into.push(node);
      return;
    }
    if (node.nodeType !== 11 && node.nodeType !== 1) {
      return;
    }
    // A fragment or a subtree can hold a frame; walk the children, because a
    // fragment has no selector method and no `firstElementChild`.
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === 1) {
        collectTree(child, into);
      }
    }
  }

  // The tree methods are installed after the modules, so the wrapper of this
  // module is written first and reaches the current function when it runs: the
  // wrapper of the other modules still applies, and none is lost.
  function wrapTree(target: Record<string, unknown>, name: string): void {
    var known = target[name];
    if (typeof known === 'function' && (known as { __zipFrameWrap?: boolean }).__zipFrameWrap) {
      return;
    }
    var original = typeof known === 'function' ? known : null;
    var wrapped = function (this: unknown) {
      // A fragment is empty once its children move, so its frames are read
      // before the call, in tree order. All frames are connected before any
      // insertion steps run, so a frame whose turn has not come yet stays out
      // of the frame tree.
      var brought: FrameElement[] = [];
      var count = name === 'append' || name === 'prepend'
        ? arguments.length : Math.min(1, arguments.length);
      for (var index = 0; index < count; index++) {
        collectTree(arguments[index] as Node, brought);
      }
      for (index = 0; index < brought.length; index++) {
        // A move keeps the document of a frame: only a plain
        // `insertBefore` of a connected frame reloads it.
        if (name !== 'moveBefore' && brought[index]!.isConnected === true) {
          MOVED.add(brought[index]!);
        }
        INSERTING.add(brought[index]!);
      }
      var current = TREE[name];
      var call = typeof current === 'function' ? current : original;
      if (call === null) {
        throw new TypeError(name + ' is not a function');
      }
      var result = call.apply(this, arguments);
      for (index = 0; index < brought.length; index++) {
        schedule(brought[index]!);
      }
      return result;
    };
    (wrapped as unknown as { __zipFrameWrap?: boolean }).__zipFrameWrap = true;
    // A case reads `length` to count the parameters of a method, as
    // `parent.moveBefore.length > 1` does, so the wrapper reports the count of
    // the function it wraps. It is read at call time because a module rewrites
    // the method when it installs.
    Object.defineProperty(wrapped, 'length', {
      get: function () {
        var current = TREE[name];
        var call = typeof current === 'function' ? current : original;
        return call === null ? 0 : call.length;
      },
      configurable: true
    });
    Object.defineProperty(target, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  // `src` and `srcdoc` of a frame are attributes; other elements keep their
  // current surface, where neither property exists.
  Object.defineProperty(ELEMENT, 'src', {
    get: function (this: Element) {
      return isFrame(this) ? plainGet(this, 'src') || '' : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (!isFrame(this)) {
        return;
      }
      this.setAttribute('src', String(value));
      try { (this as FrameElement).__zipForceReload = true; } catch (error) {}
      schedule(this as FrameElement);
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'srcdoc', {
    get: function (this: Element) {
      return this.localName === 'iframe' ? plainGet(this, 'srcdoc') || '' : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (this.localName !== 'iframe') {
        return;
      }
      this.setAttribute('srcdoc', String(value));
      try { (this as FrameElement).__zipForceReload = true; } catch (error) {}
      schedule(this as FrameElement);
    },
    configurable: true
  });

  function hasBrowsingContext(frame: FrameElement): boolean {
    var owner = frame.ownerDocument;
    return owner !== null && owner !== undefined &&
      owner.defaultView !== null && owner.defaultView !== undefined;
  }

  // A removed frame keeps its window and document while its unload handlers
  // run, so those handlers can still read `contentWindow` and
  // `contentDocument`; it has no browsing context after that dispatch.
  function frameHasContext(frame: FrameElement): boolean {
    if (INSERTING.has(frame) || !hasBrowsingContext(frame)) {
      return false;
    }
    if (frame.isConnected === true) {
      return true;
    }
    try {
      return typeof globalThis.__zipUnloading === 'function' &&
        globalThis.__zipUnloading() === true;
    } catch (ignored) {
      return false;
    }
  }

  Object.defineProperty(ELEMENT, 'contentDocument', {
    get: function (this: Element) {
      if (!isFrame(this)) {
        return null;
      }
      // A frame outside a document has no browsing context.
      if (!frameHasContext(this)) {
        return null;
      }
      // A cross-origin document is not exposed to the page that holds it.
      if (frameIsCrossOrigin(this as FrameElement)) {
        return null;
      }
      // A frame that reads no resource has its document; a frame with a `src`
      // reports the one its load built, or null while it loads.
      return immediate(this as FrameElement) ? documentOf(this as FrameElement) : built(this as FrameElement);
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'contentWindow', {
    get: function (this: Element) {
      if (!isFrame(this)) {
        return null;
      }
      // A frame outside a document has no browsing context. A frame that is
      // connected but waits for its insertion steps has none yet either.
      if (!frameHasContext(this as FrameElement)) {
        return null;
      }
      if ((this as FrameElement).__zipCspOpaqueBlocked === true) {
        var blocked = BLOCKED_WINDOWS.get(this) as Record<string, unknown> | undefined;
        if (blocked === undefined) {
          blocked = {};
          var securityThrow = function () {
            throw new globalThis.DOMException(
              'Blocked by content security policy', 'SecurityError');
          };
          Object.defineProperty(blocked, 'location', {
            get: securityThrow, configurable: true
          });
          Object.defineProperty(blocked, 'document', {
            get: securityThrow, configurable: true
          });
          Object.defineProperty(blocked, 'postMessage', {
            value: function () {}, configurable: true
          });
          BLOCKED_WINDOWS.set(this, blocked);
        }
        return blocked;
      }
      if (NAVIGATING.has(this) && WINDOWS.has(this)) {
        return WINDOWS.get(this);
      }
      if (immediate(this as FrameElement)) {
        documentOf(this as FrameElement);
      }
      return windowOf(this as FrameElement);
    },
    configurable: true
  });

  (globalThis as unknown as Record<string, unknown>)['__zipFrameWindowByName'] = function (name: unknown): unknown {
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return null;
    }
    var wanted = String(name);
    var frames = document_.querySelectorAll('iframe,frame,object,embed');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index] as unknown as FrameElement;
      var frameName = plainGet(frame, 'name');
      if (frameName === null || String(frameName) !== wanted) continue;
      var view = frame.contentWindow;
      if (view !== null && view !== undefined) return view;
    }
    return null;
  };

  // Navigates the frame whose `name` is `name` to `url`, as a form submission
  // with a frame target does. The frame resets its document and fires `load`,
  // so the address of the frame window follows the new source. Returns whether
  // a frame of the page took the navigation.
  (globalThis as unknown as Record<string, unknown>)['__zipNavigateFrame'] = function (name: unknown, url: unknown): boolean {
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return false;
    }
    var wanted = String(name);
    var frames = document_.querySelectorAll('iframe');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      if (String(plainGet(frame, 'name') || '') !== wanted) {
        continue;
      }
      // `srcdoc` wins over `src`, so a frame that carries one drops it.
      if (plainGet(frame, 'srcdoc') !== null) {
        frame.removeAttribute('srcdoc');
      }
      frame.src = String(url);
      return true;
    }
    return false;
  };

  // `document.defaultView` of a frame document is the window of its frame. The
  // getter in `bindings` asks here, because only this module knows the frame.
  (globalThis as unknown as Record<string, unknown>)['__zipDefaultViewOf'] = function (viewDocument: unknown): FrameWindow | null {
    var frame = FRAMES_OF.get(viewDocument as object) as FrameElement | undefined;
    if (frame === undefined) {
      return null;
    }
    return windowOf(frame);
  };

  // A direct attribute write of `src` or `srcdoc` starts a frame navigation,
  // as the wrapped attribute bridges do for reflected properties.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameAttributeChanged'] = function (element: unknown, name: unknown): void {
    noteAttribute(element, name);
  };

  // The wrappers sit on `Element.prototype`, not on `Node.prototype`: the node
  // methods are installed after the modules, so a wrapper there would be
  // replaced. Each call reads the current `Node` function, so the wrappers of
  // `range` and of `iterator` still run.
  wrapTree(ELEMENT, 'appendChild');
  wrapTree(ELEMENT, 'insertBefore');
  wrapTree(ELEMENT, 'replaceChild');
  wrapTree(ELEMENT, 'moveBefore');
  wrapTree(ELEMENT, 'append');
  wrapTree(ELEMENT, 'prepend');
  wrapTree(FRAGMENT, 'appendChild');
  wrapTree(FRAGMENT, 'insertBefore');
  wrapTree(FRAGMENT, 'replaceChild');
  wrapTree(FRAGMENT, 'append');
  wrapTree(FRAGMENT, 'prepend');

  // A write of `src` or `srcdoc` on a frame starts its navigation, whether it
  // comes from the property, from `setAttribute` or from the reflection of a
  // content attribute. The attribute bridges exist before this module, and the
  // reflection module reads them after it, so it sees these wrappers.
  function noteAttribute(element: unknown, name: unknown): void {
    if (element === null || typeof element !== 'object' || (element as Node).nodeType !== 1) {
      return;
    }
    var sourceName = (element as Element).localName === 'object' ? 'data' : 'src';
    if (!isFrame(element) || (name !== sourceName && name !== 'srcdoc')) {
      return;
    }
    if (name === 'srcdoc') {
      if (plainGet(element, 'srcdoc') === null) {
        return;
      }
      var window_ = WINDOWS.get(element) as FrameWindow | undefined;
      if (window_ !== undefined && window_ !== null &&
          typeof window_.__zipNavigationSrcdoc === 'function') {
        if (window_.__zipNavigationSrcdoc('about:srcdoc') === false) {
          SRCDOC_BLOCKED.add(element);
          try {
            element.removeAttribute('srcdoc');
          } catch (error) {}
          return;
        }
      }
    }
    try { element.__zipForceReload = true; } catch (error) {}
    schedule(element);
  }
  function wrapAttribute(name: string, read: (args: unknown[]) => unknown): void {
    var original = (globalThis as unknown as Record<string, unknown>)[name];
    if (typeof original !== 'function' || (original as { __zipFrameAttribute?: boolean }).__zipFrameAttribute === true) {
      return;
    }
    var wrapped = function (this: unknown) {
      var result = (original as (...args: unknown[]) => unknown).apply(this, arguments as unknown as unknown[]);
      noteAttribute(arguments[0], read(arguments as unknown as unknown[]));
      return result;
    };
    (wrapped as unknown as { __zipFrameAttribute?: boolean }).__zipFrameAttribute = true;
    (globalThis as unknown as Record<string, unknown>)[name] = wrapped;
  }
  wrapAttribute('__zipAttributeSet', function (args: unknown[]) { return args[1]; });
  wrapAttribute('__zipAttributeSetNS', function (args: unknown[]) { return args[3]; });
  wrapAttribute('__zipAttributeSetNode', function (args: unknown[]) { return args[1]; });
  wrapAttribute('__zipAttributeRemove', function (args: unknown[]) { return args[1]; });
})();

