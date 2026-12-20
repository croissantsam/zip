  interface ZipImageNode {
    nodeType?: number; localName?: string; namespaceURI?: string | null; isConnected?: boolean;
    ownerDocument?: Document | null;
    getAttribute?: (name: string) => string | null;
    getAttributeNS?: (ns: string, name: string) => string | null;
    getRootNode?: () => ZipImageNode;
    parentNode?: ZipImageNode | null; parentElement?: ZipImageNode | null;
    __zipCSPBlockedStyleAttr?: unknown; __zipCSSOMStyleAttr?: unknown;
  }
  function startImageLoad(node, retried?: boolean, reuse?: boolean) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1) {
      return;
    }
    var space = node.namespaceURI;
    var svgImage = node.localName === 'image' && space === SVG;
    if (node.localName !== 'img' && !svgImage) {
      return;
    }
    if (space !== XHTML && space !== SVG) {
      return;
    }
    var ownerDocument = node.ownerDocument;
    if (ownerDocument === null || ownerDocument === undefined ||
        ownerDocument.defaultView === null || ownerDocument.defaultView === undefined) {
      return;
    }
    if (typeof node.getRootNode === 'function') {
      var root = node.getRootNode();
      if (root !== null && root !== undefined && root.nodeType === 11) {
        return;
      }
    }
    var selected = null;
    if (reuse === true) {
      var kept = IMAGE_CURRENT_SRC.get(node);
      if (typeof kept === 'string' && kept !== '') {
        selected = {url: kept};
      }
    }
    if (selected === null && svgImage) {
      var svgHref = node.getAttribute('href');
      if (svgHref === null || svgHref === undefined) {
        try {
          svgHref = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        } catch (error) { svgHref = null; }
      }
      if (svgHref === null || svgHref === undefined) {
        svgHref = node.getAttribute('xlink:href');
      }
      if (svgHref !== null && svgHref !== undefined &&
          String(svgHref).trim() !== '') {
        selected = {url: String(svgHref).trim()};
      }
    }
    if (selected === null && typeof globalThis.__zipImageSelectSource === 'function') {
      selected = globalThis.__zipImageSelectSource(node);
    }
    if (selected === null || selected === undefined ||
        typeof selected.url !== 'string' || selected.url === '') {
      IMAGE_CURRENT_SRC.set(node, '');
      if (IMAGE_STATE.get(node) !== undefined) IMAGE_STATE.delete(node);
      return;
    }
    var source = selected.url;
    var fromSrcset = selected.fromSrcset === true;
    var rawSource = null;
    try { rawSource = node.getAttribute('src'); } catch (error) { rawSource = null; }
    var cspStack = null;
    try { cspStack = (new Error()).stack; } catch (error) { cspStack = null; }
    IMAGE_CURRENT_SRC.set(node, source);
    // A source set on a detached element waits one microtask, so a script can
    // set `loading=lazy` or attach listeners before the request starts.
    if (node.isConnected !== true && retried !== true) {
      node.__zipCSPPendingStack = cspStack;
      if (!IMAGE_PENDING.has(node)) {
        IMAGE_PENDING.add(node);
        var pendingDocument = node.ownerDocument;
        var pendingEpoch = pendingDocument &&
          typeof pendingDocument.__zipLoadEpoch === 'number'
          ? pendingDocument.__zipLoadEpoch : 0;
        Promise.resolve().then(function () {
          IMAGE_PENDING.delete(node);
          var owner = node.ownerDocument || globalThis.document;
          var epoch = owner && typeof owner.__zipLoadEpoch === 'number'
            ? owner.__zipLoadEpoch : 0;
          if (owner !== pendingDocument || epoch !== pendingEpoch) return;
          startImageLoad(node, true);
        });
      }
      return;
    }
    var url = source;
    try {
      var document = node.ownerDocument || globalThis.document;
      var base = document === null || document === undefined
        ? undefined : document.baseURI;
      if (typeof base !== 'string' || base === '') {
        base = globalThis.location && globalThis.location.href;
      }
      if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
        url = new URL(source, base).href;
      }
    } catch (error) {}
    var existing = IMAGE_STATE.get(node);
    if (existing !== undefined && existing.url === url) {
      return;
    }
    if (lazyImageDeferred(node)) {
      return;
    }
    var document = node.ownerDocument || globalThis.document;
    var fetchUrl = url;
    var srcsetBlocked = false;
    if (fromSrcset && typeof globalThis.__zipMixedContentURL === 'function') {
      var mixedSrcset = globalThis.__zipMixedContentURL(url, 'image-srcset', document);
      if (mixedSrcset === null) {
        srcsetBlocked = true;
      } else {
        fetchUrl = mixedSrcset;
      }
    } else if (/^http:\/\//i.test(url) && document &&
        document.__zipUpgradeInsecureRequests === true) {
      fetchUrl = 'https://' + url.slice(7);
    } else if (/^http:\/\//i.test(url) && document &&
        typeof document.querySelectorAll === 'function') {
      var upgradeMetas = document.querySelectorAll('meta');
      for (var upgradeIndex = 0; upgradeIndex < upgradeMetas.length; upgradeIndex++) {
        var upgradeMeta = upgradeMetas[upgradeIndex];
        var upgradeEquiv = upgradeMeta.getAttribute('http-equiv');
        if (upgradeEquiv === null || String(upgradeEquiv).trim().toLowerCase() !==
            'content-security-policy') continue;
        var upgradeContent = upgradeMeta.getAttribute('content');
        if (upgradeContent !== null &&
            /(^|;|\s)upgrade-insecure-requests(;|\s|$)/i.test(String(upgradeContent))) {
          fetchUrl = 'https://' + url.slice(7);
          break;
        }
      }
    }
    var epoch = document && typeof document.__zipLoadEpoch === 'number'
      ? document.__zipLoadEpoch : 0;
    var state = {url: url, complete: false, document: document, epoch: epoch};
    IMAGE_STATE.set(node, state);
    function current() {
      if (IMAGE_STATE.get(node) !== state) return false;
      var owner = node.ownerDocument || globalThis.document;
      if (state.document !== null && state.document !== undefined &&
          owner !== state.document) return false;
      var now = owner && typeof owner.__zipLoadEpoch === 'number'
        ? owner.__zipLoadEpoch : 0;
      return now === state.epoch;
    }
    if (srcsetBlocked) {
      state.complete = true;
      if (current()) fireImageEvent(node, 'error');
      return;
    }
    if (node.__zipCSPPendingStack) {
      cspStack = node.__zipCSPPendingStack;
      delete node.__zipCSPPendingStack;
    }
    if (typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(document, 'img-src', url,
          {element: node, stack: cspStack}) === false) {
      state.complete = true;
      if (current()) fireImageEvent(node, 'error');
      return;
    }
    if (typeof globalThis.fetch !== 'function') {
      state.complete = true;
      if (current()) fireImageEvent(node, 'error');
      return;
    }
    try {
      var fetcher: (target: string, init: unknown) => Promise<Response> = typeof globalThis.__zipFetchImage === 'function'
        ? function (target, init) {
            return globalThis.__zipFetchImage(target, init, node, cspStack) as Promise<Response>;
          }
        : (typeof globalThis.__zipFetchReadable === 'function'
          ? globalThis.__zipFetchReadable as unknown as (target: string, init: unknown) => Promise<Response> : globalThis.fetch);
      fetcher(fetchUrl, corsRequestInit(node)).then(function (response) {
        if (!current()) return;
        var loaded = response && (response.ok || response.type === 'opaque');
        if (!loaded) {
          state.complete = true;
          fireImageEvent(node, 'error');
          return;
        }
        if (typeof response.arrayBuffer === 'function') {
          return response.arrayBuffer().then(function (buffer) {
            if (!current()) return;
            state.complete = true;
            try {
              var bytes = new Uint8Array(buffer);
              var map = loadedImageMap();
              map[source] = bytes;
              map[url] = bytes;
              if (typeof rawSource === 'string' && rawSource !== '') map[rawSource] = bytes;
            } catch (error) {}
            fireImageEvent(node, 'load');
          }, function () {
            if (!current()) return;
            state.complete = true;
            fireImageEvent(node, 'error');
          });
        }
        state.complete = true;
        fireImageEvent(node, 'load');
      }, function () {
        if (!current()) return;
        state.complete = true;
        fireImageEvent(node, 'error');
      });
    } catch (error) {
      state.complete = true;
      if (current()) fireImageEvent(node, 'error');
    }
  }
  globalThis.__zipImageSourceChanged = function (node) {
    startImageLoad(node);
  };
  globalThis.__zipUseSourceChanged = function (node) {
    startUseLoad(node);
  };
  globalThis.__zipImageResume = function (node) {
    startImageLoad(node, true, true);
  };
  globalThis.__zipImageStoredCurrentSrc = function (node: object) {
    return IMAGE_CURRENT_SRC.has(node) ? IMAGE_CURRENT_SRC.get(node) : null;
  };
  globalThis.__zipImageReload = function (node) {
    startImageLoad(node);
  };
  globalThis.__zipImageComplete = function (node: ZipImageNode | null) {
    if (node === null || typeof node !== 'object' || node.localName !== 'img') {
      return true;
    }
    var src = node.getAttribute('src');
    var srcset = node.getAttribute('srcset');
    var hasSrc = src !== null && String(src).trim() !== '';
    var hasSrcset = srcset !== null && String(srcset).trim() !== '';
    if (!hasSrc && !hasSrcset) return true;
    var state = IMAGE_STATE.get(node);
    return state === undefined ? false : state.complete === true;
  };
  globalThis.__zipImageConnected = function (nodes: ArrayLike<ZipImageNode> | null | undefined) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (child.nodeType === 1 && (child.localName === 'img' ||
            (child.localName === 'image' && child.namespaceURI === SVG))) {
          startImageLoad(child);
        }
        if (child.nodeType === 1 && child.localName === 'use' &&
            child.namespaceURI === SVG) {
          startUseLoad(child);
        }
      });
    }
  };
  globalThis.__zipDocumentConnected = function (document_: Document | null | undefined) {
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return;
    }
    if (typeof globalThis.__zipDetailsParse === 'function') {
      globalThis.__zipDetailsParse(document_);
    }
    var nodes;
    try {
      nodes = document_.querySelectorAll('iframe,frame,object,embed');
    } catch (error) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var child = nodes[index];
      if (child.nodeType !== 1) continue;
      var name = child.localName;
      var styleValue = typeof child.getAttribute === 'function'
        ? child.getAttribute('style') : null;
      if (styleValue !== null && styleValue !== undefined &&
          typeof globalThis.__zipStyleAttributeSet === 'function' &&
          child.__zipCSPBlockedStyleAttr !== String(styleValue) &&
          child.__zipCSSOMStyleAttr !== String(styleValue)) {
        globalThis.__zipStyleAttributeSet(child, 'style', String(styleValue));
      }
      if (name === 'style') {
        if (typeof globalThis.__zipProcessStyle === 'function') {
          globalThis.__zipProcessStyle(child);
        }
      } else if (name === 'link') {
        if (typeof globalThis.__zipProcessLink === 'function') {
          globalThis.__zipProcessLink(child);
        }
      } else if (name === 'iframe' || name === 'frame' ||
                 name === 'object' || name === 'embed') {
        if (typeof globalThis.__zipFrameInsert === 'function') {
          globalThis.__zipFrameInsert(child);
        }
      } else {
        if ((name === 'audio' || name === 'video') &&
            typeof globalThis.__zipStartMediaLoad === 'function') {
          globalThis.__zipStartMediaLoad(child);
        }
        startImageLoad(child);
      }
    }
  };
  // `document.open` replaces the document contents and cancels its pending
  // image requests, so a request started before the call fires no event.
  globalThis.__zipDocumentOpened = function (document: (Document & { __zipLoadEpoch?: number }) | null) {
    if (document !== null && typeof document === 'object') {
      var epoch = document.__zipLoadEpoch;
      document.__zipLoadEpoch = (typeof epoch === 'number' ? epoch : 0) + 1;
    }
  };

  // `moveBefore` moves a node without the insertion steps of `insertBefore`,
  // so the host sets this flag around the tree writes of a move.
