  function reset(frame: FrameElement, source: string): void {
    firePendingUnload(frame, true);
    var oldWindow = WINDOWS.get(frame) as FrameWindow | null | undefined;
    if (oldWindow !== null && oldWindow !== undefined) {
      if (typeof oldWindow.__zipNavigationExport === 'function' &&
          (frame.__zipNavigationTransfer === undefined ||
           frame.__zipNavigationTransfer === null)) {
        try {
          var transfer = oldWindow.__zipNavigationExport();
          transfer.mode = source.slice(0, 4) === 'src:' &&
            /^javascript:/i.test(source.slice(4)) ? 'javascript' : 'push';
          frame.__zipNavigationTransfer = transfer;
        } catch (error) {}
      }
      oldWindow.__zipFrameActive = false;
      if (typeof oldWindow.__zipNavigationMarkCrossDocument === 'function') {
        oldWindow.__zipNavigationMarkCrossDocument();
      }
      if (typeof oldWindow.__zipNavigationDetach === 'function') {
        oldWindow.__zipNavigationDetach(true);
      }
    }
    SOURCES.set(frame, source);
    DOCUMENTS.delete(frame);
    WINDOWS.delete(frame);
    ROOTS.delete(frame);
    FIRED.delete(frame);
  }

  // A frame that reads no resource has its document at once: a frame with no
  // `src`, an empty one, `about:blank` or a `srcdoc`. Any other frame waits for
  // its load.
  function immediate(frame: FrameElement): boolean {
    if (lazyDeferred(frame)) {
      return false;
    }
    if (plainGet(frame, 'srcdoc') !== null) {
      return true;
    }
    // A host that gave a loader has the resource at once, so the frame builds
    // its document when the page reads it. A host without one navigates the
    // frame, and the document arrives with the load.
    if (typeof globalThis.__zipHasFrameLoader === 'function' &&
        globalThis.__zipHasFrameLoader()) {
      return true;
    }
    var src = plainGet(frame, 'src');
    return src === null || src === '' || src === 'about:blank';
  }

  // The document a frame already has. It never builds one, so a frame that is
  // still loading reports null. Drops the old content when the frame reached
  // another source, as a navigation would.
  function built(frame: FrameElement): FrameDocument | null {
    var source = sourceOf(frame);
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
    return document_ === undefined ? null : document_;
  }

  // Drops the old content when the frame reaches another source, as a
  // navigation would.
  function documentOf(frame: FrameElement): FrameDocument | null {
    var source = sourceOf(frame);
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    if (DOCUMENTS.get(frame) === undefined && !buildFrame(frame, source)) {
      return null;
    }
    var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
    return document_ === undefined ? null : document_;
  }

  // Runs the scripts of a frame document once, in tree order, in the realm of
  // its frame, as the parser of a browser does. A script that throws leaves no
  // trace here: a browser reports the error and loads the document.
  function runScripts(frame: FrameElement): void {
    var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
    var root = ROOTS.get(frame);
    if (document_ === undefined || root === undefined) {
      return;
    }
    if (typeof document_.querySelectorAll !== 'function') {
      return;
    }
    var scripts = document_.querySelectorAll('script');
    var modules: ScriptElement[] = [];
    for (var index = 0; index < scripts.length; index++) {
      var script = scripts[index] as ScriptElement;
      if (script.isConnected !== true) continue;
      if (SCRIPTED_SCRIPTS.has(script)) continue;
      var type = plainGet(script, 'type');
      var isModule = type !== null && String(type).trim().toLowerCase() === 'module';
      if (type !== null && type !== '' && !isModule && !/java|ecma/i.test(type)) {
        continue;
      }
      if (isModule) {
        modules.push(script);
        continue;
      }
      var source = plainGet(script, 'src');
      var text;
      var scriptWindow = WINDOWS.get(frame) as FrameWindow | undefined;
      script.__zipParserInserted = true;
      if (source === null) {
        text = script.textContent;
        if (scriptWindow &&
            typeof scriptWindow.__zipCSPAllowScript === 'function' &&
            scriptWindow.__zipCSPAllowScript(script, null, text) === false) {
          SCRIPTED_SCRIPTS.add(script);
          continue;
        }
      } else {
        var resolvedSource = source;
        try {
          var base = document_.baseURI;
          if (typeof base === 'string' && base !== '') {
            resolvedSource = new globalThis.URL(source, base).href;
          }
        } catch (error) {}
        if (scriptWindow &&
            typeof scriptWindow.__zipCSPAllowScript === 'function' &&
            scriptWindow.__zipCSPAllowScript(script, resolvedSource, null) === false) {
          SCRIPTED_SCRIPTS.add(script);
          continue;
        }
        var framePage = referrerPageUrl();
        var framePolicy = typeof globalThis.__zipReferrerPolicyOf === 'function'
          ? globalThis.__zipReferrerPolicyOf(document_) : 'strict-origin-when-cross-origin';
        text = globalThis.__zipLoadFrameScriptSource(
          resolvedSource, framePage, framePolicy);
      }
      if (typeof text !== 'string' || text.replace(/\s/g, '') === '') {
        continue;
      }
      if (source === null && scriptWindow &&
          typeof scriptWindow.__zipCSPInlinePosition === 'function') {
        var framePosition = scriptWindow.__zipCSPInlinePosition(document_, text);
        if (framePosition && framePosition.lineNumber) {
          document_.__zipCurrentScriptPosition = framePosition;
        }
      }
      SCRIPTED_SCRIPTS.add(script);
      globalThis.__zipEvalInFrame(root, text);
    }
    for (var moduleIndex = 0; moduleIndex < modules.length; moduleIndex++) {
      var moduleScript = modules[moduleIndex]!;
      if (moduleScript.isConnected !== true) continue;
      if (SCRIPTED_SCRIPTS.has(moduleScript)) continue;
      var moduleSource = plainGet(moduleScript, 'src');
      var moduleText;
      var moduleWindow = WINDOWS.get(frame) as FrameWindow | undefined;
      var moduleBase = document_.baseURI;
      if (typeof moduleBase !== 'string' || moduleBase === '') {
        moduleBase = moduleWindow && typeof moduleWindow.__zipRealmDocumentUrl === 'string'
          ? moduleWindow.__zipRealmDocumentUrl : '';
      }
      var modulePage = referrerPageUrl();
      var modulePolicy = typeof globalThis.__zipReferrerPolicyOf === 'function'
        ? globalThis.__zipReferrerPolicyOf(document_) : 'strict-origin-when-cross-origin';
      if (moduleSource === null) {
        moduleText = moduleScript.textContent;
        if (moduleWindow &&
            typeof moduleWindow.__zipCSPAllowScript === 'function' &&
            moduleWindow.__zipCSPAllowScript(moduleScript, null, moduleText) === false) {
          SCRIPTED_SCRIPTS.add(moduleScript);
          continue;
        }
      } else {
        var resolvedModule = moduleSource;
        try {
          if (typeof moduleBase === 'string' && moduleBase !== '') {
            resolvedModule = new globalThis.URL(moduleSource, moduleBase).href;
          }
        } catch (error) {}
        if (moduleWindow &&
            typeof moduleWindow.__zipCSPAllowScript === 'function' &&
            moduleWindow.__zipCSPAllowScript(moduleScript, resolvedModule, null) === false) {
          SCRIPTED_SCRIPTS.add(moduleScript);
          continue;
        }
        moduleBase = resolvedModule;
        moduleText = globalThis.__zipLoadFrameScriptSource(
          resolvedModule, modulePage, modulePolicy);
      }
      if (typeof moduleText !== 'string' || moduleText.replace(/\s/g, '') === '') {
        continue;
      }
      SCRIPTED_SCRIPTS.add(moduleScript);
      globalThis.__zipEvalModuleInFrame(
        root, moduleText, moduleBase, modulePage, modulePolicy);
    }
  }

  // Runs the scripts that a `document.write` added to a frame document. The
  // frame module of the page owns the frame table, so a frame realm forwards
  // the request to its parent.
  (globalThis as unknown as Record<string, unknown>)['__zipRunDocumentScripts'] = function (document_: unknown): unknown {
    var frame = FRAMES_OF.get(document_ as object) as FrameElement | undefined;
    if (frame === undefined && globalThis.parent &&
        (globalThis.parent as unknown) !== globalThis &&
        typeof (globalThis.parent as unknown as { __zipRunDocumentScripts?: unknown }).__zipRunDocumentScripts === 'function') {
      return (globalThis.parent as unknown as { __zipRunDocumentScripts: (document_: unknown) => unknown }).__zipRunDocumentScripts(document_);
    }
    if (frame !== undefined) runScripts(frame);
    return undefined;
  };

  // The window of a frame is the global object of its own realm, so its
  // `document`, its prototypes and its event target belong to the frame.
  function windowOf(frame: FrameElement): FrameWindow | null {
    if (built(frame) === null) {
      return null;
    }
    var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
    return window_ === undefined ? null : window_;
  }

  function fire(frame: FrameElement, source: string): void {
    // The load of a frame builds its document, so a handler that runs now
    // already reads it. A source the host does not have builds none, and the
    // frame stays empty.
    documentOf(frame);
    if (frame.__zipJavascriptBlocked === true) {
      delete frame.__zipJavascriptBlocked;
      return;
    }
    if (frame.__zipCspBlocked === true) {
      delete frame.__zipCspBlocked;
      // A frame blocked by CSP loads an empty document and still fires
      // `load`, so a page cannot tell it apart from a normal empty frame.
    }
    // The window of a frame is built with its own realm and its classes. A
    // frame that nobody reads, such as a clone of a page in a test, must not
    // pay for that: only an existing window hears its `load`.
    var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
    if (window_ !== undefined && window_ !== null) {
      window_.__zipDocumentLoaded = true;
    }
    var event = new Event('load');
    // A handler that runs here can set the source of another frame. `load` is a
    // task in a browser, so that second frame waits for this one to finish.
    FIRING += 1;
    try {
      var frameDocument = DOCUMENTS.get(frame) as FrameDocument | undefined;
      if (frameDocument !== undefined && frameDocument !== null &&
          window_ !== undefined && window_ !== null) {
        frameDocument.__zipReadyState = 'interactive';
        frameDocument.dispatchEvent(new window_.Event('readystatechange'));
        frameDocument.dispatchEvent(new window_.Event('DOMContentLoaded'));
        frameDocument.__zipReadyState = 'complete';
        frameDocument.dispatchEvent(new window_.Event('readystatechange'));
      }
      frame.dispatchEvent(event);
      var handler = frame.onload;
      if (typeof handler === 'function') {
        var invokeHandler = globalThis.__zipInvokeEventHandler;
        if (typeof invokeHandler === 'function') {
          invokeHandler(handler, frame, event);
        } else {
          handler.call(frame, event);
        }
      }
      var finishWindowLoad = function () {
        if (window_ !== undefined) {
          // The event belongs to the realm of the frame, so its event target
          // knows it.
          window_.dispatchEvent(new window_.Event('load'));
        }
        if (window_ !== undefined && typeof window_.onload === 'function') {
          var frameLoad = new window_.Event('load');
          var invokeWindowHandler = globalThis.__zipInvokeEventHandler;
          if (typeof invokeWindowHandler === 'function') {
            invokeWindowHandler(window_.onload, window_, frameLoad);
          } else {
            window_.onload.call(window_, frameLoad);
          }
        }
        if (window_ !== undefined && window_ !== null) {
          window_.dispatchEvent(new window_.Event('pageshow'));
        }
        scheduleMetaRefresh(frame, window_);
      };
      var pendingImages = function () {
        if (frameDocument === undefined || frameDocument === null ||
            typeof frameDocument.querySelectorAll !== 'function') {
          return false;
        }
        var check: ((this: unknown, img: unknown) => unknown) | null = window_ !== undefined && window_ !== null &&
          typeof window_.__zipImageComplete === 'function'
          ? window_.__zipImageComplete
          : (typeof globalThis.__zipImageComplete === 'function'
            ? (globalThis.__zipImageComplete as (this: unknown, img: unknown) => unknown) : null);
        if (check === null) return false;
        var images = frameDocument.querySelectorAll('img');
        for (var index = 0; index < images.length; index++) {
          try {
            if (check.call(window_ || globalThis, images[index]) === false) {
              return true;
            }
          } catch (error) {}
        }
        return false;
      };
      if (pendingImages() && typeof setTimeout === 'function') {
        var attempts: number = 0;
        var waitForImages = function () {
          attempts += 1;
          if (attempts < 20 && pendingImages()) {
            setTimeout(waitForImages, 0);
            return;
          }
          finishWindowLoad();
        };
        setTimeout(waitForImages, 0);
      } else {
        finishWindowLoad();
      }
    } finally {
      FIRING -= 1;
    }
  }

  function parseRefresh(text: unknown): { delay: number; target: string } | null {
    var match = /^(\d+(?:\.\d+)?)\s*(?:[;,]\s*url\s*=\s*(.*))?$/i.exec(String(text).trim());
    if (match === null) return null;
    var target = match[2] === undefined ? '' : match[2]!.trim();
    if (target.length >= 2 &&
        ((target.charAt(0) === '"' && target.charAt(target.length - 1) === '"') ||
         (target.charAt(0) === "'" && target.charAt(target.length - 1) === "'"))) {
      target = target.slice(1, -1);
    }
    var delay = Math.round(Number(match[1]!) * 1000);
    if (!(delay >= 0)) delay = 0;
    return { delay: delay, target: target };
  }

  // A refresh reloads the frame at its target, or reloads it in place when the
  // target is empty. The request uses the refreshing document as referrer and
  // its referrer policy.
  function scheduleRefresh(frame: FrameElement, window_: FrameWindow, document_: FrameDocument | null | undefined, parsed: { delay: number; target: string } | null): void {
    if (parsed === null) return;
    var delay = parsed.delay;
    var target = parsed.target;
    var reloadWindow = window_;
    var refresh = function () {
      try {
        if (frame.isConnected === false) return;
        if (target === '') {
          if (reloadWindow.navigation &&
              typeof reloadWindow.navigation.reload === 'function') {
            reloadWindow.navigation.reload();
          }
          return;
        }
        var docUrl = '';
        try {
          if (document_ && typeof document_.URL === 'string' &&
              document_.URL !== '' && document_.URL !== 'about:blank' &&
              document_.URL !== 'about:srcdoc') {
            docUrl = document_.URL;
          }
        } catch (error) {}
        if (docUrl === '') docUrl = referrerPageUrl();
        var resolved = target;
        try {
          resolved = new globalThis.URL(target, docUrl || undefined).href;
        } catch (error) {}
        var policy = typeof globalThis.__zipReferrerPolicyOf === 'function'
          ? globalThis.__zipReferrerPolicyOf(document_)
          : 'strict-origin-when-cross-origin';
        navigateFrame(frame, resolved, {
          mode: 'replace',
          referrerUrl: docUrl,
          referrerPolicy: policy
        });
      } catch (error) {}
    };
    if (typeof setTimeout === 'function') {
      setTimeout(refresh, delay);
    } else {
      refresh();
    }
  }

  // A meta refresh or a `Refresh` response header navigates the frame after
  // its delay.
  function scheduleMetaRefresh(frame: FrameElement, window_: FrameWindow | null | undefined): void {
    if (window_ === undefined || window_ === null) return;
    var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
    if (document_ === undefined || document_ === null) return;
    try {
      if (typeof document_.__zipRefreshHeader === 'string') {
        var headerRefresh = document_.__zipRefreshHeader;
        delete document_.__zipRefreshHeader;
        scheduleRefresh(frame, window_, document_, parseRefresh(headerRefresh));
        return;
      }
    } catch (error) {}
    if (typeof document_.querySelectorAll !== 'function') return;
    var metas: NodeListOf<Element> | null = null;
    try {
      metas = document_.querySelectorAll('meta[http-equiv]');
    } catch (error) {
      return;
    }
    for (var index = 0; index < metas.length; index++) {
      var meta = metas[index]!;
      var equiv: string | null = null;
      var content: string | null = null;
      try {
        equiv = meta.getAttribute('http-equiv');
        content = meta.getAttribute('content');
      } catch (error) {
        continue;
      }
      if (equiv === null || String(equiv).trim().toLowerCase() !== 'refresh') {
        continue;
      }
      if (content === null) continue;
      var parsed = parseRefresh(content);
      if (parsed === null) continue;
      scheduleRefresh(frame, window_, document_, parsed);
      return;
    }
  }

  // One `load` per source. A handler that already exists runs at once; without
  // one the event waits for a microtask, so a handler that the test sets right
  // after the insertion still sees it. A frame that leaves the document before
  // the microtask fires nothing, and fires when it comes back.
  // The number of `load` handlers that are running now.
  var FIRING = 0;

  function schedule(frame: FrameElement): void {
    if (SRCDOC_BLOCKED.has(frame)) {
      SRCDOC_BLOCKED.delete(frame);
      return;
    }
    INSERTING.delete(frame);
    var moved = MOVED.delete(frame);
    if (moved) {
      // A frame that moved to another place in the document reloads, so its
      // old document and its old load are gone.
      var oldWindow = WINDOWS.get(frame) as FrameWindow | undefined;
      if (oldWindow !== undefined && oldWindow !== null) {
        oldWindow.__zipFrameActive = false;
      }
      DOCUMENTS.delete(frame);
      WINDOWS.delete(frame);
      ROOTS.delete(frame);
      FIRED.delete(frame);
      PENDING.delete(frame);
      SOURCES.delete(frame);
    }
    var navigating = NAVIGATING.has(frame);
    var source = sourceOf(frame);
    if (frame.__zipForceReload === true) {
      try { delete frame.__zipForceReload; } catch (error) {}
      SOURCES.delete(frame);
      FIRED.delete(frame);
      PENDING.delete(frame);
    }
    if (lazyDeferred(frame)) {
      return;
    }
    if (PENDING.get(frame) === source || FIRED.get(frame) === source) {
      return;
    }
    if (!frame.isConnected) {
      return;
    }
    PENDING.set(frame, source);
    var later = navigating && typeof setTimeout === 'function'
      ? function (callback: () => void) { setTimeout(callback, 0); }
      : function (callback: () => void) { Promise.resolve().then(callback); };
    later(function () {
      PENDING.delete(frame);
      NAVIGATING.delete(frame);
      if (!frame.isConnected) {
        return;
      }
      if (sourceOf(frame) !== source || FIRED.get(frame) === source) {
        return;
      }
      if (SOURCES.get(frame) !== source) {
        reset(frame, source);
      }
      FIRED.set(frame, source);
      fire(frame, source);
    });
  }

  function primeFrames(root: unknown): void {
    if (root === null || root === undefined || typeof (root as { querySelectorAll?: unknown }).querySelectorAll !== 'function') {
      return;
    }
    var frames = (root as { querySelectorAll: (selector: string) => NodeListOf<Element> }).querySelectorAll('iframe,frame,object,embed');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      if (frame === null || frame === undefined || typeof frame !== 'object' ||
          frame.nodeType !== 1 || !isFrame(frame)) {
        continue;
      }
      schedule(frame);
    }
  }

  // Schedules the frames that the parsed document already holds. The harness
  // calls this once the page scripts have run, as a browser starts a parsed
  // frame during parsing and delivers its load later.
  (globalThis as unknown as Record<string, unknown>)['__zipPrimeFrames'] = function (root: unknown) {
    primeFrames(root);
  };
  // Tells every frame realm to recheck whether its embedder still renders it.
  // A style write in the page can hide an iframe or one of its ancestors, and
  // AudioContexts that the media-playback-while-not-visible policy covers
  // interrupt or resume when that happens.
  (globalThis as unknown as Record<string, unknown>)['__zipNotifyFrameVisibilityChange'] = function () {
    function visit(window_: unknown) {
      if (window_ === null || window_ === undefined || typeof window_ !== 'object') {
        return;
      }
      try {
        if (typeof (window_ as FrameWindow).__zipSyncAudioVisibility === 'function') {
          (window_ as FrameWindow).__zipSyncAudioVisibility!();
        }
      } catch (error) {}
      var document_: Document | null = null;
      try { document_ = (window_ as FrameWindow).document; } catch (error) {}
      if (document_ === null || document_ === undefined ||
          typeof document_.querySelectorAll !== 'function') {
        return;
      }
      var frames = document_.querySelectorAll('iframe,frame,object,embed');
      for (var index = 0; index < frames.length; index++) {
        var child: FrameWindow | null = null;
        try { child = (frames[index] as HTMLIFrameElement).contentWindow as FrameWindow | null; } catch (error) {}
        if (child !== null && child !== undefined && child !== window_) {
          visit(child);
        }
      }
    }
    visit(globalThis);
  };

