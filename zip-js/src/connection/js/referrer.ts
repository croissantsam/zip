  function parseReferrerPolicyText(text: unknown): string | null {
    if (text === null || text === undefined) return null;
    var value = String(text).trim().toLowerCase();
    if (value === 'origin-when-crossorigin') value = 'origin-when-cross-origin';
    return REFERRER_POLICIES.indexOf(value) === -1 ? null : value;
  }

  // One `Referrer-Policy` field is a comma separated list of tokens: the last
  // recognized token wins, unknown tokens are skipped, and a token that is not
  // a valid HTTP token rejects the whole field.
  function parseReferrerPolicyList(text: unknown): string | null {
    if (text === null || text === undefined) return null;
    var parts = String(text).split(',');
    var chosen: string | null = null;
    for (var index = 0; index < parts.length; index++) {
      var token = parts[index]!.trim();
      if (token === '') continue;
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(token)) return null;
      var parsed = parseReferrerPolicyText(token);
      if (parsed !== null) chosen = parsed;
    }
    return chosen;
  }

  function documentReferrerPolicy(document_: ConnDocument | null | undefined): string {
    if (document_ && typeof document_.__zipReferrerPolicy === 'string' &&
        document_.__zipReferrerPolicy !== '') {
      var parsed = parseReferrerPolicyList(document_.__zipReferrerPolicy);
      if (parsed !== null) return parsed;
    }
    return 'strict-origin-when-cross-origin';
  }

  function policyPageUrl(document_: ConnDocument | null | undefined): string {
    if (document_ && typeof document_.URL === 'string' && document_.URL !== '' &&
        document_.URL !== 'about:blank' && document_.URL !== 'about:srcdoc') {
      return document_.URL;
    }
    var here = globalThis.location && globalThis.location.href;
    if (typeof here === 'string' && here !== '' && here !== 'about:blank' &&
        here !== 'about:srcdoc') {
      return here;
    }
    var realm = globalThis.__zipRealmDocumentUrl as unknown as string;
    if (typeof realm === 'string' && realm !== '' && realm !== 'about:blank' &&
        realm !== 'about:srcdoc') {
      return realm;
    }
    return typeof here === 'string' && here !== 'about:blank' ? here : '';
  }

  // The referrer policy of one request: `rel=noreferrer` sends no referrer, a
  // valid `referrerpolicy` attribute of the element overrides the document
  // policy, and the document policy is the header and meta state of the
  // document, else the default `strict-origin-when-cross-origin`.
  function referrerPolicyFor(node: ConnNode | null | undefined): string {
    var document_ = (node && node.nodeType === 9 ? node
      : (node && node.ownerDocument || globalThis.document)) as ConnDocument;
    if (node && node.nodeType === 1) {
      var tag = node.localName;
      if (tag === 'a' || tag === 'area' || tag === 'link') {
        var rel = node.getAttribute('rel');
        if (rel !== null && rel !== undefined) {
          var tokens = String(rel).trim().toLowerCase().split(/[\t\n\f\r ]+/);
          if (tokens.indexOf('noreferrer') !== -1) return 'no-referrer';
        }
      }
      if (tag !== 'object' && tag !== 'embed' && tag !== 'frame') {
        var attr = node.getAttribute('referrerpolicy');
        if (attr !== null) {
          var own = parseReferrerPolicyText(attr);
          if (own !== null) return own;
        }
      }
    }
    return documentReferrerPolicy(document_);
  }

  (globalThis as unknown as { __zipParseReferrerPolicy: (text: unknown) => string | null }).__zipParseReferrerPolicy = parseReferrerPolicyText;
  (globalThis as unknown as { __zipReferrerPolicyOf: (node: ConnNode | null | undefined) => string }).__zipReferrerPolicyOf = referrerPolicyFor;
  (globalThis as unknown as { __zipPolicyPageUrl: (document_: ConnDocument | null | undefined) => string }).__zipPolicyPageUrl = policyPageUrl;
  (globalThis as unknown as { __zipModuleImportContext: () => [string, string] }).__zipModuleImportContext = function () {
    var doc = typeof document === 'undefined' ? null : document as unknown as ConnDocument;
    var policy = referrerPolicyFor(doc as unknown as ConnNode | null);
    if (typeof (globalThis.__zipScriptImportPolicy as unknown as string | undefined) === 'string' &&
        (globalThis.__zipScriptImportPolicy as unknown as string) !== '') {
      policy = globalThis.__zipScriptImportPolicy as unknown as string;
    }
    return [policyPageUrl(doc), policy];
  };

  // Parses a document that the engine built from source text (a frame, a
  // `srcdoc` frame, a parsed document): every `<meta name=referrer>` in tree
  // order updates the policy of its own document.
  (globalThis as unknown as { __zipProcessDocumentMetas: (document_: ConnDocument | null | undefined) => void }).__zipProcessDocumentMetas = function (document_: ConnDocument | null | undefined) {
    if (!document_ || typeof document_.querySelectorAll !== 'function') return;
    var metas = document_.querySelectorAll('meta');
    for (var index = 0; index < metas.length; index++) {
      processMeta(metas[index] as unknown as ConnNode);
    }
  };

  (globalThis as unknown as { __zipParserElementConnected: (node: ConnNode) => void }).__zipParserElementConnected = function (node: ConnNode) {
    if (node === null || node === undefined || node.nodeType !== 1 ||
        node.isConnected !== true) {
      return;
    }
    var name = node.localName;
    if (name === 'meta') {
      processMeta(node);
    } else if (name === 'style') {
      node.__zipParserInserted = true;
      if (typeof globalThis.__zipProcessStyle === 'function') {
        globalThis.__zipProcessStyle(node);
      }
    } else if (name === 'link') {
      node.__zipParserInserted = true;
      if (typeof globalThis.__zipProcessLink === 'function') {
        globalThis.__zipProcessLink(node);
      }
    } else if (name === 'img' ||
        (name === 'image' && node.namespaceURI === 'http://www.w3.org/2000/svg')) {
      startImageLoad(node);
    } else if (name === 'audio' || name === 'video') {
      if (typeof globalThis.__zipStartMediaLoad === 'function') {
        globalThis.__zipStartMediaLoad(node);
      }
    } else if (name === 'use' && node.namespaceURI === 'http://www.w3.org/2000/svg') {
      startUseLoad(node);
    }
    if (name === 'script') {
      node.__zipParserInserted = true;
    }
    if (typeof globalThis.__zipCSPCheckElementHandlers === 'function') {
      globalThis.__zipCSPCheckElementHandlers(node, true);
    }
    var styleValue = typeof node.getAttribute === 'function'
      ? node.getAttribute('style') : null;
    if (styleValue !== null && styleValue !== undefined &&
        typeof globalThis.__zipStyleAttributeSet === 'function') {
      globalThis.__zipStyleAttributeSet(node, 'style', String(styleValue));
    }
  };

  // A connected `<meta name=referrer>` sets the referrer policy that later
  // requests of its document use. The last meta inserted or changed wins; an
  // invalid value and a meta of another document are ignored. Removing the
  // meta leaves the policy alone, as the standard says.
  function processMeta(node: ConnNode): void {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
        node.localName !== 'meta' || node.isConnected !== true) {
      return;
    }
    var equiv = node.getAttribute('http-equiv');
    var equivValue = equiv === null ? '' : String(equiv).trim().toLowerCase();
    if (equivValue === 'content-language') {
      var langContent = node.getAttribute('content');
      if (langContent !== null) {
        var langValue = String(langContent).trim();
        if (langValue !== '' && !/[\s,]/.test(langValue)) {
          var langDocument = node.ownerDocument || globalThis.document as ConnDocument;
          if (langDocument !== null && langDocument !== undefined) {
            langDocument.__zipContentLanguage = langValue;
          }
        }
      }
    }
    if (equivValue === 'content-security-policy') {
      var cspDocument = node.ownerDocument || globalThis.document as ConnDocument;
      var cspContent = node.getAttribute('content');
      if (cspContent !== null && cspDocument !== null &&
          cspDocument !== undefined &&
          typeof globalThis.__zipCSPAddPolicy === 'function') {
        var inHead = false;
        var ancestor = node.parentNode;
        while (ancestor !== null && ancestor !== undefined) {
          if (ancestor === (cspDocument.head as unknown as ConnNode | null)) {
            inHead = true;
            break;
          }
          ancestor = ancestor.parentNode;
        }
        if (inHead) {
          globalThis.__zipCSPAddPolicy(cspDocument, String(cspContent), 'enforce');
        }
      }
      return;
    }
    if (equiv !== null && String(equiv).trim().toLowerCase() === 'default-style') {
      var document_ = node.ownerDocument || globalThis.document as ConnDocument;
      if (document_ !== null && document_ !== undefined) {
        var title = node.getAttribute('content');
        document_.__zipDefaultStyleTitle =
          title === null ? '' : String(title).trim();
      }
      return;
    }
    var name = node.getAttribute('name');
    if (name === null || String(name).trim().toLowerCase() !== 'referrer') {
      return;
    }
    var content = node.getAttribute('content');
    if (content === null) {
      return;
    }
    var legacy = String(content).trim().toLowerCase();
    var policy = legacy === 'always' ? 'unsafe-url'
      : legacy === 'never' ? 'no-referrer'
      : legacy === 'default' ? 'strict-origin-when-cross-origin'
      : parseReferrerPolicyText(content);
    if (policy === null) {
      return;
    }
    var document = node.ownerDocument || globalThis.document as ConnDocument;
    if (document !== null && document !== undefined) {
      document.__zipReferrerPolicy = policy;
    }
  }

  // The resolved address of a script element that names a source, or null
  // when the element has no `src` or it is empty.
