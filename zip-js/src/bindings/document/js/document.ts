  (globalThis as unknown as { Document: unknown }).Document = Document;
  // The HTML standard keeps HTMLDocument as a legacy alias of Document.
  (globalThis as unknown as { HTMLDocument: unknown }).HTMLDocument = Document;

  // An XML document made by `createDocument` has its own interface, and it is
  // the prototype the DOM standard gives it.
  function XMLDocument() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(XMLDocument.prototype, Document.prototype);
  Object.defineProperty(XMLDocument.prototype, Symbol.toStringTag, {
    value: 'XMLDocument', configurable: true
  });
  (globalThis as unknown as { XMLDocument: unknown }).XMLDocument = XMLDocument;

  // A doctype wrapper carries no part of its own, so the three getters read one
  // host function. `Symbol.hasInstance` follows `nodeType`, because a doctype
  // reaches the page through `firstChild` as well as through `document.doctype`.
  function DocumentType() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(DocumentType.prototype, Node.prototype);
  Object.defineProperty(DocumentType.prototype, Symbol.toStringTag, {
    value: 'DocumentType', configurable: true
  });
  ['name', 'publicId', 'systemId'].forEach(function (part) {
    Object.defineProperty(DocumentType.prototype, part, {
      get: function () { return globalThis.__zipDoctypePart(this, part); },
      configurable: true
    });
  });
  Object.defineProperty(DocumentType, Symbol.hasInstance, {
    value: function (value: unknown) {
      return typeof value === 'object' && value !== null && (value as { nodeType?: unknown }).nodeType === 10;
    },
    configurable: true
  });
  (globalThis as unknown as { DocumentType: unknown }).DocumentType = DocumentType;

  // The implementation object is shared, so it copies the document that handed
  // it out onto the node it makes. `document.implementation` records it.
  ['createDocumentType', 'createDocument', 'createHTMLDocument'].forEach(function (name: string) {
    var prototype = DOMImplementation.prototype as unknown as Record<string, (this: { __zipDocument?: unknown }, ...args: unknown[]) => unknown>;
    var original = prototype[name]!;
    prototype[name] = function (this: { __zipDocument?: unknown }) {
      var result = original.apply(this, arguments as unknown as unknown[]) as { nodeType?: unknown; __zipOwner?: unknown } | null;
      var owner = this.__zipDocument;
      if (owner !== undefined && result !== null && typeof result === 'object' &&
          result.nodeType === 10) {
        result.__zipOwner = owner;
      }
      return result;
    };
  });

  // The document of a node is the root of its tree. A node that hangs under no
  // document root keeps the document that created it, which the creators below
  // record on the wrapper, and the page document is the last fallback.
  interface DocumentHostNode {
    nodeType: number;
    parentNode: DocumentHostNode | null;
    ownerDocument?: DocumentHostNode | null;
    __zipIsTemplateContents?: unknown;
    __zipOwner?: unknown;
  }
  interface BaseElementLike {
    namespaceURI?: unknown;
    getAttribute: (name: string) => string | null;
    __zipCSPBlockedBase?: unknown;
  }
  interface DocumentHostLike {
    URL: string;
    getElementsByTagName?: (name: string) => ArrayLike<BaseElementLike>;
    __zipFallbackBaseURL?: unknown;
    __zipBaseURL?: unknown;
    __zipDocumentURL?: unknown;
    __zipDomain?: unknown;
    __zipDefaultView?: unknown;
    __zipReferrer?: unknown;
    __zipAllowDeclarativeShadowRoots?: unknown;
    defaultView?: unknown;
  }
  function documentOf(node: DocumentHostNode): DocumentHostNode | null {
    if (node.nodeType === 9) {
      return null;
    }
    // Ownership follows the root of the tree, or the template-contents
    // fragment that holds the node. The creator or `adoptNode` notes that
    // owner on the root, so a child follows the root and not its own creator.
    var current = node;
    while (current !== null && current !== undefined) {
      if (current.__zipIsTemplateContents === true) {
        break;
      }
      var parent = current.parentNode;
      if (parent === null || parent === undefined) {
        break;
      }
      current = parent;
    }
    if (current !== null && current !== undefined && current.nodeType === 9) {
      return globalThis.__zipDocumentObject(current) as DocumentHostNode;
    }
    var owner = (current === null || current === undefined ? undefined : current.__zipOwner) as DocumentHostNode | undefined;
    if (owner === undefined) {
      owner = node.__zipOwner as DocumentHostNode | undefined;
    }
    return owner === undefined ? globalThis.document as unknown as DocumentHostNode : owner;
  }

  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function (this: DocumentHostNode) { return documentOf(this); },
    configurable: true
  });

  // The base URL of a document is the URL of its first HTML `<base>` element
  // with an `href`, resolved against the URL of the document. Without one it
  // is the URL a clone copied from its source, and last the URL of the
  // document itself. An XML `<base>` in no namespace is not an HTML one and
  // does not count.
  var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  function documentHref(document: DocumentHostLike): string | null {
    if (typeof document.getElementsByTagName !== 'function') {
      return null;
    }
    var bases = document.getElementsByTagName('base');
    for (var index = 0; index < bases.length; index++) {
      var element = bases[index]!;
      if (element.namespaceURI !== XHTML_NAMESPACE) {
        continue;
      }
      var href = element.getAttribute('href');
      if (href !== null) {
        return href;
      }
    }
    return null;
  }

  function resolveHref(href: string, base: string): string | null {
    if (typeof URL !== 'function') {
      return null;
    }
    try {
      return new URL(href, base).href;
    } catch (error) {
      return null;
    }
  }

  function documentBaseURL(document: DocumentHostLike): string {
    var fallback = (typeof document.__zipFallbackBaseURL === 'string'
      ? document.__zipFallbackBaseURL : document.URL) as string;
    var copied = document.__zipBaseURL;
    var baseFallback = typeof copied === 'string' ? copied : fallback;
    if (typeof document.getElementsByTagName === 'function') {
      var bases = document.getElementsByTagName('base');
      for (var index = 0; index < bases.length; index++) {
        var element = bases[index]!;
        if (element.namespaceURI !== XHTML_NAMESPACE) continue;
        var href = element.getAttribute('href');
        if (href === null || href === undefined) continue;
        var resolved = resolveHref(href, baseFallback);
        if (resolved === null || /^(data|javascript):/i.test(resolved)) {
          return baseFallback;
        }
        var blockedKey = String(href);
        if (element.__zipCSPBlockedBase === blockedKey) continue;
        if (typeof globalThis.__zipCSPAllowFetch === 'function' &&
            typeof globalThis.__zipCSPHasPolicies === 'function' &&
            (globalThis.__zipCSPHasPolicies(document) as boolean) === true &&
            globalThis.__zipCSPAllowFetch(document, 'base-uri', resolved,
              {element: element, blockedURI: resolved}) === false) {
          try { element.__zipCSPBlockedBase = blockedKey; } catch (error) {}
          continue;
        }
        return resolved;
      }
    }
    return baseFallback;
  }

  Object.defineProperty(Node.prototype, 'baseURI', {
    get: function (this: DocumentHostNode & DocumentHostLike) {
      var document = (this.nodeType === 9 ? this : this.ownerDocument) as DocumentHostLike | null | undefined;
      return !document ? null : documentBaseURL(document);
    },
    configurable: true
  });

  // The page document is the document of the window. A document a script makes
  // has no browsing context, so its view is null. A document of an `iframe`
  // gets the window of its frame from the frame module, which knows the frame
  // that built it; the hook is absent in a realm without frames.
  Object.defineProperty(Document.prototype, 'defaultView', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDefaultView;
      if (stored !== null && stored !== undefined) {
        return stored;
      }
      if (this === globalThis.document) {
        return globalThis;
      }
      var read = globalThis.__zipDefaultViewOf;
      return typeof read === 'function' ? read(this) : null;
    },
    configurable: true
  });

  // `document.domain` starts as the host of the URL of the document. A write
  // accepts the host or a suffix of it, as the origin relaxation does, and
  // refuses anything else with `SecurityError`.
  function documentHost(document: DocumentHostLike): string {
    if (typeof URL !== 'function') {
      return '';
    }
    try {
      return new URL(document.URL).hostname;
    } catch (error) {
      return '';
    }
  }

  Object.defineProperty(Document.prototype, 'domain', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDomain;
      return typeof stored === 'string' ? stored : documentHost(this);
    },
    set: function (this: DocumentHostLike, value: unknown) {
      var host = documentHost(this);
      var wanted = String(value);
      if (wanted !== host &&
          (host === '' || host.length <= wanted.length ||
           host.slice(host.length - wanted.length - 1) !== '.' + wanted)) {
        throw new DOMException(
          'The domain is not a suffix of the host', 'SecurityError');
      }
      this.__zipDomain = wanted;
    },
    configurable: true
  });

  // `document.referrer` is the address of the page that loaded this one. A
  // document that a host loaded with no referrer answers the empty string.
  Object.defineProperty(Document.prototype, 'referrer', {
    get: function (this: DocumentHostLike) {
      var noted = this.__zipReferrer;
      return typeof noted === 'string' ? noted : '';
    },
    configurable: true
  });

  // A document cannot go through `Node.prototype.cloneNode`, which copies one
  // node into the tree it already belongs to. The copy of a document is a new
  // document root, so the host builds it.
  // The copy keeps the URL of the source and the base URL the source had when
  // the copy was made. That base URL is a snapshot: a later change to the
  // source leaves it alone, and a `<base>` inserted into the copy wins over it.
  Object.defineProperty(Document.prototype, 'cloneNode', {
    value: function (this: DocumentHostLike, deep: unknown) {
      var copy = globalThis.__zipCloneDocument(this, Boolean(deep)) as (DocumentHostLike & { __zipDocumentURL?: unknown; __zipBaseURL?: unknown; __zipFallbackBaseURL?: unknown; __zipAllowDeclarativeShadowRoots?: unknown }) | null;
      if (copy !== null && copy !== undefined) {
        var url = this.__zipDocumentURL;
        if (typeof url === 'string') {
          copy.__zipDocumentURL = url;
        }
        copy.__zipBaseURL = documentBaseURL(this);
        if (typeof this.__zipFallbackBaseURL === 'string') {
          copy.__zipFallbackBaseURL = this.__zipFallbackBaseURL;
        }
        // A clone keeps the declarative shadow root opt-in of its source; the
        // page document, whose parser allows them, passes it on.
        copy.__zipAllowDeclarativeShadowRoots =
          this.__zipAllowDeclarativeShadowRoots === true ||
          (globalThis.document !== undefined && this === globalThis.document);
      }
      return copy;
    },
    writable: true,
    configurable: true
  });

  // A document has focus only when it has a browsing context. A document made
  // by `createHTMLDocument` has no view, so it reports false.
  Object.defineProperty(Document.prototype, 'hasFocus', {
    value: function (this: DocumentHostLike) {
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    writable: true,
    configurable: true
  });

  // `Document.parseHTMLUnsafe` parses a full document and lets its declarative
  // shadow roots attach, as the parser of a page does.
  if (typeof Document === 'function' &&
      typeof (Document as unknown as { parseHTMLUnsafe?: unknown }).parseHTMLUnsafe !== 'function') {
    Object.defineProperty(Document, 'parseHTMLUnsafe', {
      value: function (input: unknown) {
        var parsed = globalThis.__zipParseHTML(String(input));
        var doc = globalThis.__zipDocumentObject(parsed) as { __zipAllowDeclarativeShadowRoots?: unknown };
        var url = globalThis.document && typeof globalThis.document.URL === 'string'
          ? globalThis.document.URL : '';
        Object.defineProperty(doc, '__zipDocumentURL', {
          value: url, configurable: true
        });
        doc.__zipAllowDeclarativeShadowRoots = true;
        if (typeof globalThis.__zipAttachDeclarativeShadowRoots === 'function') {
          globalThis.__zipAttachDeclarativeShadowRoots([doc]);
        }
        return doc;
      },
      writable: true,
      configurable: true
    });
  }
})();
