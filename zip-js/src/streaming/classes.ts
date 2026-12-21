(function () {
  'use strict';

  interface StreamInfo {
    external: boolean;
    url: string;
    classic: boolean;
    module: boolean;
    defer: boolean;
    async: boolean;
  }
  interface ScriptElementLike extends Element {
    text?: string;
    type?: string;
  }
  interface EventLikeObject {
    type: string;
    message?: string;
    cancelable?: boolean;
  }
  interface DeferredItem {
    node: ScriptElementLike;
    url?: string | null;
  }
  interface StreamControl {
    resolve: (value?: unknown) => void;
    reject: (reason?: unknown) => void;
    receiver: Element;
  }
  interface TrustedBase {
    __zipTrustedKind: string;
    __zipTrustedValue: string;
  }
  interface PolicyCallbacks {
    createHTML?: (this: unknown, ...args: unknown[]) => unknown;
    createScript?: (this: unknown, ...args: unknown[]) => unknown;
    createScriptURL?: (this: unknown, ...args: unknown[]) => unknown;
    createParserOptions?: (this: unknown, ...args: unknown[]) => unknown;
    [key: string]: ((this: unknown, ...args: unknown[]) => unknown) | undefined;
  }
  interface TrustedPolicy {
    __zipPolicyName: string;
    __zipPolicyCallbacks: PolicyCallbacks;
    createHTML?: (input: unknown) => unknown;
    createScript?: (input: unknown) => unknown;
    createScriptURL?: (input: unknown) => unknown;
    createParserOptions?: (options: unknown, type: string, sink: string) => unknown;
  }
  interface SanitizerLike {
    __zipSanitizerConfig?: Record<string, unknown>;
  }

  if (
    (globalThis as unknown as { __zipHtmlStreamClasses?: boolean }).__zipHtmlStreamClasses === true
  ) {
    return;
  }
  (globalThis as unknown as { __zipHtmlStreamClasses?: boolean }).__zipHtmlStreamClasses = true;

  // --- Trusted Types -----------------------------------------------------
  var trustedPolicies = new Map();
  var TRUSTED_OPTIONS = new WeakMap();
  var STREAM_CONTROLS = new Map<unknown, StreamControl>();

  function streamScriptInfo(node: Element): StreamInfo | null {
    if (
      node === null ||
      typeof node !== 'object' ||
      node.nodeType !== 1 ||
      node.localName !== 'script'
    ) {
      return null;
    }
    var type = node.getAttribute('type');
    var typeText = type === null ? '' : String(type).trim().toLowerCase();
    var classic =
      typeText === '' ||
      typeText === 'text/javascript' ||
      typeText === 'application/javascript' ||
      typeText === 'application/ecmascript' ||
      typeText === 'application/x-ecmascript' ||
      typeText === 'application/x-javascript' ||
      typeText === 'text/ecmascript' ||
      typeText === 'text/javascript1.0' ||
      typeText === 'text/javascript1.1' ||
      typeText === 'text/javascript1.2' ||
      typeText === 'text/javascript1.3' ||
      typeText === 'text/javascript1.4' ||
      typeText === 'text/javascript1.5' ||
      typeText === 'text/jscript' ||
      typeText === 'text/livescript' ||
      typeText === 'text/x-ecmascript' ||
      typeText === 'text/x-javascript';
    var module = typeText === 'module';
    var src = node.getAttribute('src');
    if (
      (src === null || String(src).trim() === '') &&
      node.namespaceURI === 'http://www.w3.org/2000/svg' &&
      node.localName === 'script'
    ) {
      src = node.getAttribute('href');
      if (src === null || src === undefined) {
        try {
          src = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        } catch (error) {
          src = null;
        }
      }
      if (src === null || src === undefined) src = node.getAttribute('xlink:href');
    }
    var external = false;
    var url = '';
    if (src !== null && String(src).trim() !== '') {
      external = true;
      var source = String(src).trim();
      try {
        var document = node.ownerDocument || globalThis.document;
        var base = document === null || document === undefined ? undefined : document.baseURI;
        if (typeof base === 'string' && base !== '' && typeof URL === 'function') {
          url = new URL(source, base).href;
        } else if (typeof URL === 'function') {
          url = new URL(source).href;
        } else {
          url = source;
        }
      } catch (ignored) {
        url = source;
      }
    }
    return {
      external: external,
      url: url,
      classic: classic,
      module: module,
      defer: node.hasAttribute('defer'),
      async: node.hasAttribute('async'),
    };
  }
  (
    globalThis as unknown as { __zipStreamScriptInfo: (node: Element) => StreamInfo | null }
  ).__zipStreamScriptInfo = streamScriptInfo;

  var STREAM_PENDING_SCRIPTS = new WeakSet<Element>();
  (
    globalThis as unknown as {
      __zipStreamNoteInserted: (nodes: ArrayLike<Element> | null | undefined) => void;
    }
  ).__zipStreamNoteInserted = function (nodes: ArrayLike<Element> | null | undefined) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index]!;
      if (node && node.nodeType === 1 && node.localName === 'script' && node.isConnected !== true) {
        STREAM_PENDING_SCRIPTS.add(node);
      }
    }
  };
  (
    globalThis as unknown as {
      __zipStreamEvalScript: (
        node: ScriptElementLike,
        text: string,
        ignoreWrites: boolean,
      ) => string | null;
    }
  ).__zipStreamEvalScript = function (
    node: ScriptElementLike,
    text: string,
    ignoreWrites: boolean,
  ): string | null {
    var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
    var view = doc && doc.defaultView ? doc.defaultView : globalThis;
    var scriptDoc = null;
    if (doc && typeof globalThis.__zipEnterCurrentScript === 'function') {
      scriptDoc = globalThis.__zipEnterCurrentScript(node);
    }
    var previousIgnore = (
      globalThis as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
    ).__zipIgnoreDestructiveWrites;
    if (ignoreWrites)
      (
        globalThis as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
      ).__zipIgnoreDestructiveWrites = true;
    try {
      var runner = globalThis.__zipEvalTrusted;
      if (typeof runner === 'function') runner(text);
      else if (view && typeof view.eval === 'function') view.eval(text);
      else (0, eval)(text);
      return null;
    } catch (error) {
      return String(
        error && (error as { message?: unknown }).message !== undefined
          ? (error as { message?: unknown }).message
          : error,
      );
    } finally {
      if (ignoreWrites)
        (
          globalThis as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
        ).__zipIgnoreDestructiveWrites = previousIgnore;
      if (scriptDoc !== null && typeof globalThis.__zipLeaveCurrentScript === 'function') {
        globalThis.__zipLeaveCurrentScript(scriptDoc);
      }
    }
  };
  (
    globalThis as unknown as { __zipStreamReportError: (message: unknown) => void }
  ).__zipStreamReportError = function (message: unknown) {
    var event: EventLikeObject;
    try {
      event = new Event('error', { cancelable: true }) as unknown as EventLikeObject;
      event.message = String(message);
    } catch (ignored) {
      event = { type: 'error', message: String(message) };
    }
    if (typeof globalThis.dispatchEvent === 'function') {
      try {
        globalThis.dispatchEvent(event as unknown as Event);
      } catch (ignored) {}
    }
  };
  (
    globalThis as unknown as { __zipStreamPrepareScript: (node: ScriptElementLike) => boolean }
  ).__zipStreamPrepareScript = function (node: ScriptElementLike) {
    if (!STREAM_PENDING_SCRIPTS.has(node)) return false;
    STREAM_PENDING_SCRIPTS.delete(node);
    if (globalThis.__zipScriptHasStarted(node) === true) return true;
    if (node.isConnected !== true) return true;
    var info = streamScriptInfo(node);
    if (info === null || (!info.classic && !info.module)) return true;
    if (!info.external) {
      var text = node.text;
      if (typeof text === 'string' && text !== '') {
        globalThis.__zipScriptMarkStarted(node);
        var message = globalThis.__zipStreamEvalScript(node, text, false);
        if (message !== null) globalThis.__zipStreamReportError(message);
      }
      return true;
    }
    globalThis.__zipScriptMarkStarted(node);
    loadStreamScript(
      info.url,
      function (text: string | null, contentType: string | null, nosniff: boolean) {
        if (text === null || text === undefined || text === '') return;
        if (node.isConnected !== true) return;
        var message = globalThis.__zipStreamEvalScript(node, text, true);
        if (message !== null) globalThis.__zipStreamReportError(message);
      },
    );
    return true;
  };

  function loadStreamScript(
    url: string,
    callback: (text: string | null, contentType: string | null, nosniff: boolean) => void,
  ): void {
    var settled = false;
    var timer: number | null = null;
    var done = function (text: string | null, contentType: string | null, nosniff: boolean) {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      callback(text, contentType, nosniff);
    };
    timer = setTimeout(function () {
      done(null, null, false);
    }, 1000);
    if (url.indexOf('data:') === 0) {
      var loaded =
        typeof globalThis.__zipLoadScriptSource === 'function'
          ? (globalThis.__zipLoadScriptSource(url) as unknown[] | null | undefined)
          : undefined;
      var text = loaded && typeof loaded[0] === 'string' ? (loaded[0] as string) : null;
      var contentType = loaded && loaded[1] !== undefined ? (loaded[1] as string) : null;
      var nosniff = loaded ? loaded[2] === true : false;
      Promise.resolve().then(function () {
        done(text, contentType, nosniff);
      });
      return;
    }
    if (typeof globalThis.fetch !== 'function') {
      Promise.resolve().then(function () {
        done(null, null, false);
      });
      return;
    }
    try {
      globalThis.fetch(url).then(
        function (response) {
          if (!response || response.ok === false) {
            done(null, null, false);
            return;
          }
          var contentType: string | null = null;
          try {
            contentType =
              response.headers && response.headers.get
                ? response.headers.get('content-type')
                : null;
          } catch (ignored) {}
          response.text().then(
            function (text: string) {
              done(text, contentType, false);
            },
            function () {
              done(null, null, false);
            },
          );
        },
        function () {
          done(null, null, false);
        },
      );
    } catch (error) {
      Promise.resolve().then(function () {
        done(null, null, false);
      });
    }
  }

  (
    globalThis as unknown as {
      __zipStreamFetchScript: (handle: unknown, token: string, url: string) => void;
    }
  ).__zipStreamFetchScript = function (handle: unknown, token: string, url: string) {
    loadStreamScript(
      url,
      function (text: string | null, contentType: string | null, nosniff: boolean) {
        if (typeof globalThis.__zipStreamScriptReady === 'function') {
          globalThis.__zipStreamScriptReady(handle, token, text, contentType, nosniff);
        }
      },
    );
  };

  (
    globalThis as unknown as { __zipStreamInlineReady: (handle: unknown, token: string) => void }
  ).__zipStreamInlineReady = function (handle: unknown, token: string) {
    queueMicrotask(function () {
      if (typeof globalThis.__zipStreamInlineReadyNative === 'function') {
        globalThis.__zipStreamInlineReadyNative(handle, token);
      }
    });
  };

  function streamImportMap(node: Element): Record<string, string> {
    var imports: Record<string, string> = {};
    try {
      var doc = node.ownerDocument;
      var maps = doc!.querySelectorAll('script[type="importmap"]');
      for (var index = 0; index < maps.length; index++) {
        var parsed = JSON.parse((maps[index] as unknown as { text: string }).text) as {
          imports?: Record<string, string>;
        } | null;
        var entries = parsed && parsed.imports ? parsed.imports : {};
        for (var key in entries) {
          if (Object.prototype.hasOwnProperty.call(entries, key)) imports[key] = entries[key]!;
        }
      }
    } catch (ignored) {}
    return imports;
  }
  function streamRewriteImports(source: string, imports: Record<string, string>): string {
    return source
      .replace(
        /(from\s*["'])([^"']+)(["'])/g,
        function (match: string, before: string, specifier: string, after: string): string {
          return imports[specifier] ? before + imports[specifier]! + after : match;
        },
      )
      .replace(
        /(import\s*["'])([^"']+)(["'])/g,
        function (match: string, before: string, specifier: string, after: string): string {
          return imports[specifier] ? before + imports[specifier]! + after : match;
        },
      );
  }
  function runStreamModule(item: DeferredItem, done: () => void): void {
    var execute = function (source: string | null | undefined) {
      if (typeof source !== 'string' || source === '') {
        done();
        return;
      }
      var imports = streamImportMap(item.node);
      var rewritten = streamRewriteImports(source, imports);
      var match = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/.exec(rewritten);
      if (!match) {
        var message = globalThis.__zipStreamEvalScript(item.node, rewritten, true);
        if (message !== null) globalThis.__zipStreamReportError(message);
        done();
        return;
      }
      var names = match[1]!
        .split(',')
        .map(function (name: string) {
          return name
            .trim()
            .split(/\s+as\s+/)
            .pop()!;
        })
        .filter(function (name: string) {
          return name !== '';
        });
      var specifier = match[2]!;
      var dependency = imports[specifier] || specifier;
      loadStreamScript(
        dependency,
        function (dependencySource: string | null, contentType: string | null, nosniff: boolean) {
          if (typeof dependencySource !== 'string') {
            done();
            return;
          }
          var exported = dependencySource.replace(
            /export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
            '$1 $2',
          );
          var values: unknown;
          try {
            values = new Function(
              exported +
                '\nreturn {' +
                names
                  .map(function (name: string) {
                    return name + ':' + name;
                  })
                  .join(',') +
                '};',
            )();
          } catch (error) {
            globalThis.__zipStreamReportError(
              error && (error as { message?: unknown }).message
                ? (error as { message?: unknown }).message
                : String(error),
            );
            done();
            return;
          }
          (globalThis as unknown as { __zipModuleValues?: unknown }).__zipModuleValues = values;
          var prefix = names
            .map(function (name: string) {
              return 'var ' + name + ' = __zipModuleValues[' + JSON.stringify(name) + '];';
            })
            .join('');
          var rest = rewritten.replace(match![0], '');
          var result = globalThis.__zipStreamEvalScript(item.node, prefix + rest, true);
          delete (globalThis as unknown as { __zipModuleValues?: unknown }).__zipModuleValues;
          if (result !== null) globalThis.__zipStreamReportError(result);
          done();
        },
      );
    };
    if (item.url) {
      loadStreamScript(
        item.url,
        function (text: string | null, contentType: string | null, nosniff: boolean) {
          execute(text);
        },
      );
    } else {
      execute(item.node.text);
    }
  }
  (
    globalThis as unknown as { __zipStreamRunDeferred: (items: DeferredItem[]) => void }
  ).__zipStreamRunDeferred = function (items: DeferredItem[]) {
    function next(index: number): void {
      if (index >= items.length) {
        return;
      }
      var item = items[index]!;
      setTimeout(function () {
        if (item.node && item.node.type === 'module') {
          runStreamModule(item, function () {
            next(index + 1);
          });
          return;
        }
        loadStreamScript(
          item.url!,
          function (text: string | null, contentType: string | null, nosniff: boolean) {
            if (typeof globalThis.__zipStreamDeferredReady === 'function') {
              globalThis.__zipStreamDeferredReady(item.node, text, contentType, nosniff);
            }
            next(index + 1);
          },
        );
      }, 0);
    }
    next(0);
  };

  (
    globalThis as unknown as {
      __zipStreamFireScriptEvent: (node: Element | null | undefined, type: string) => void;
    }
  ).__zipStreamFireScriptEvent = function (node: Element | null | undefined, type: string) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    var event = new Event(type);
    if (typeof node.dispatchEvent === 'function') {
      node.dispatchEvent(event);
    }
  };

  (
    globalThis as unknown as { __zipStreamFinishClose: (handle: unknown, result: unknown) => void }
  ).__zipStreamFinishClose = function (handle: unknown, result: unknown) {
    var pending = STREAM_CONTROLS.get(handle);
    if (pending === undefined) {
      return;
    }
    STREAM_CONTROLS.delete(handle);
    if (
      result !== null &&
      typeof result === 'object' &&
      (result as { __zipStreamError?: boolean }).__zipStreamError === true
    ) {
      try {
        errorFor(pending.receiver, result);
      } catch (error) {
        pending.reject(error);
        return;
      }
    }
    pending.resolve(undefined);
  };

  // `async` and `defer` of a script element: a parser-created script whose
  // target is disconnected reports async as true, as the standard says. A
  // parsed element keeps `Element.prototype`, so the accessors go there too.
  function installScriptAccessors(proto: object): void {
    Object.defineProperty(proto, 'defer', {
      get: function (this: ScriptElementLike) {
        if (this.localName !== 'script') return undefined;
        return this.getAttribute('defer') !== null;
      },
      set: function (this: ScriptElementLike, value: unknown) {
        if (this.localName !== 'script') return;
        if (value) this.setAttribute('defer', '');
        else this.removeAttribute('defer');
      },
      configurable: true,
    });
    Object.defineProperty(proto, 'async', {
      get: function (this: ScriptElementLike) {
        if (this.localName !== 'script') return undefined;
        if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
          return this.getAttribute('async') !== null;
        }
        if (this.getAttribute('async') !== null) return true;
        if (this.isConnected !== true) return true;
        return (
          typeof globalThis.__zipScriptForceAsync === 'function' &&
          globalThis.__zipScriptForceAsync(this) === true
        );
      },
      set: function (this: ScriptElementLike, value: unknown) {
        if (this.localName !== 'script') return;
        if (typeof globalThis.__zipScriptSetForceAsync === 'function') {
          globalThis.__zipScriptSetForceAsync(this, false);
        }
        if (value) this.setAttribute('async', '');
        else this.removeAttribute('async');
      },
      configurable: true,
    });
  }
  installScriptAccessors(Element.prototype);
  if (globalThis.HTMLScriptElement !== undefined) {
    installScriptAccessors(globalThis.HTMLScriptElement.prototype);
  }
  function trustedValue(this: TrustedBase, kind: string, value: unknown) {
    this.__zipTrustedKind = kind;
    this.__zipTrustedValue = String(value);
  }
  trustedValue.prototype.toString = function (this: TrustedBase) {
    return this.__zipTrustedValue;
  };
  trustedValue.prototype.valueOf = function (this: TrustedBase) {
    return this.__zipTrustedValue;
  };
  function TrustedHTML(this: TrustedBase, value: unknown) {
    if (!(this instanceof TrustedHTML)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedHTML', value);
  }
  TrustedHTML.prototype = Object.create(trustedValue.prototype);
  TrustedHTML.prototype.constructor = TrustedHTML;
  function TrustedScript(this: TrustedBase, value: unknown) {
    if (!(this instanceof TrustedScript)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedScript', value);
  }
  TrustedScript.prototype = Object.create(trustedValue.prototype);
  TrustedScript.prototype.constructor = TrustedScript;
  function TrustedScriptURL(this: TrustedBase, value: unknown) {
    if (!(this instanceof TrustedScriptURL)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedScriptURL', value);
  }
  TrustedScriptURL.prototype = Object.create(trustedValue.prototype);
  TrustedScriptURL.prototype.constructor = TrustedScriptURL;
  function TrustedHTMLParserOptions(this: TrustedBase, options: unknown) {
    if (!(this instanceof TrustedHTMLParserOptions)) throw new TypeError('Illegal constructor');
    TRUSTED_OPTIONS.set(this, options === undefined ? {} : options);
  }
  Object.defineProperty(TrustedHTMLParserOptions.prototype, Symbol.toStringTag, {
    value: 'TrustedHTMLParserOptions',
    configurable: true,
  });
  function wrapTrusted(kind: string, value: unknown): TrustedBase {
    if (kind === 'createHTML')
      return new (TrustedHTML as unknown as new (value: unknown) => TrustedBase)(value);
    if (kind === 'createScript')
      return new (TrustedScript as unknown as new (value: unknown) => TrustedBase)(value);
    if (kind === 'createScriptURL')
      return new (TrustedScriptURL as unknown as new (value: unknown) => TrustedBase)(value);
    return new (TrustedHTMLParserOptions as unknown as new (value: unknown) => TrustedBase)(value);
  }
  function makePolicy(name: string, rules: unknown): TrustedPolicy {
    var callbacks: PolicyCallbacks = {};
    if (rules !== undefined && rules !== null && typeof rules === 'object') {
      var names = ['createHTML', 'createScript', 'createScriptURL', 'createParserOptions'];
      for (var index = 0; index < names.length; index++) {
        var key = names[index]!;
        if (typeof (rules as Record<string, unknown>)[key] === 'function') {
          callbacks[key] = (rules as Record<string, unknown>)[key] as (
            this: unknown,
            ...args: unknown[]
          ) => unknown;
        }
      }
    }
    return {
      __zipPolicyName: name,
      __zipPolicyCallbacks: callbacks,
      createHTML: function (input: unknown) {
        if (callbacks.createHTML === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createHTML");
        }
        return new (TrustedHTML as unknown as new (value: unknown) => TrustedBase)(
          callbacks.createHTML.call(undefined, String(input)),
        );
      },
      createScript: function (input: unknown) {
        if (callbacks.createScript === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createScript");
        }
        return new (TrustedScript as unknown as new (value: unknown) => TrustedBase)(
          callbacks.createScript.call(undefined, String(input)),
        );
      },
      createScriptURL: function (input: unknown) {
        if (callbacks.createScriptURL === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createScriptURL");
        }
        return new (TrustedScriptURL as unknown as new (value: unknown) => TrustedBase)(
          callbacks.createScriptURL.call(undefined, String(input)),
        );
      },
      createParserOptions: function (options: unknown, type: string, sink: string) {
        if (callbacks.createParserOptions === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createParserOptions");
        }
        return new (TrustedHTMLParserOptions as unknown as new (value: unknown) => TrustedBase)(
          callbacks.createParserOptions.call(undefined, options, type, sink),
        );
      },
    };
  }
  var trustedTypesObject = {
    createPolicy: function (name: unknown, rules: unknown) {
      var key = String(name);
      if (trustedPolicies.has(key)) {
        throw new TypeError("Policy with name '" + key + "' already exists");
      }
      var policy = makePolicy(key, rules);
      trustedPolicies.set(key, policy);
      return policy;
    },
  };
  (globalThis as unknown as { trustedTypes: unknown }).trustedTypes = trustedTypesObject;
  (globalThis as unknown as { TrustedHTML: unknown }).TrustedHTML = TrustedHTML;
  (globalThis as unknown as { TrustedScript: unknown }).TrustedScript = TrustedScript;
  (globalThis as unknown as { TrustedScriptURL: unknown }).TrustedScriptURL = TrustedScriptURL;
  (globalThis as unknown as { TrustedHTMLParserOptions: unknown }).TrustedHTMLParserOptions =
    TrustedHTMLParserOptions;

  function trustedTypesRequired(receiver: Element | null | undefined): boolean {
    if (
      (globalThis as unknown as { __zipTrustedTypesRequired?: boolean })
        .__zipTrustedTypesRequired === true
    )
      return true;
    var document: Document | null | undefined = null;
    try {
      if (receiver !== null && receiver !== undefined) {
        document = (receiver.nodeType === 9 ? receiver : receiver.ownerDocument) as
          | Document
          | null
          | undefined;
      }
    } catch (ignored) {}
    if (document === null || document === undefined) return false;
    var metas: HTMLCollectionOf<HTMLMetaElement> | null = null;
    try {
      metas = document.getElementsByTagName('meta');
    } catch (ignored) {}
    if (metas === null || metas === undefined) return false;
    for (var index = 0; index < metas.length; index++) {
      var meta = metas[index]!;
      var equiv = meta.getAttribute('http-equiv');
      if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
        continue;
      }
      var content = meta.getAttribute('content');
      if (content !== null && /require-trusted-types-for\s+'script'/i.test(String(content))) {
        (
          globalThis as unknown as { __zipTrustedTypesRequired?: boolean }
        ).__zipTrustedTypesRequired = true;
        return true;
      }
    }
    return false;
  }

  function streamSinkName(receiver: Element, name: string): string {
    var inside =
      name === 'streamHTML' ||
      name === 'streamHTMLUnsafe' ||
      name === 'streamAppendHTML' ||
      name === 'streamAppendHTMLUnsafe' ||
      name === 'streamPrependHTML' ||
      name === 'streamPrependHTMLUnsafe';
    if (!inside) return 'Node ' + name;
    var shadow = false;
    try {
      shadow = (receiver as unknown as { __zipShadowRoot?: boolean }).__zipShadowRoot === true;
    } catch (ignored) {}
    return (shadow ? 'ShadowRoot ' : 'Element ') + name;
  }

  function trustedOptionsFor(
    receiver: Element,
    name: string,
    options: unknown,
  ): { options: unknown; changed: boolean } {
    if (!name.endsWith('Unsafe') || !trustedTypesRequired(receiver)) {
      return { options: options, changed: false };
    }
    if (options instanceof TrustedHTMLParserOptions) {
      return { options: TRUSTED_OPTIONS.get(options), changed: false };
    }
    var policy = trustedPolicies.get('default');
    if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
      throw new TypeError('Trusted Types policy is required');
    }
    var wrapped = policy.createParserOptions(
      options,
      'TrustedHTMLParserOptions',
      streamSinkName(receiver, name),
    );
    return { options: TRUSTED_OPTIONS.get(wrapped), changed: false };
  }
  function partialSinkName(receiver: Element, name: string): string {
    var inside =
      name.indexOf('appendHTML') === 0 ||
      name.indexOf('prependHTML') === 0 ||
      name.indexOf('setHTML') === 0;
    if (!inside) return 'Node ' + name;
    var shadow = false;
    try {
      shadow = (receiver as unknown as { __zipShadowRoot?: boolean }).__zipShadowRoot === true;
    } catch (ignored) {}
    return (shadow ? 'ShadowRoot ' : 'Element ') + name;
  }
  interface VettingOptions {
    runScripts?: unknown;
    sanitizer?: unknown;
  }
  function needsVetting(options: VettingOptions | null | undefined): boolean {
    if (options === null || options === undefined) return false;
    if (typeof options !== 'object' && typeof options !== 'function') return false;
    try {
      if (Boolean(options.runScripts)) return true;
    } catch (ignored) {}
    var hasSanitizer = false;
    var sanitizer: unknown = undefined;
    try {
      hasSanitizer = 'sanitizer' in options;
      sanitizer = options.sanitizer;
    } catch (ignored) {}
    if (!hasSanitizer || sanitizer === undefined || sanitizer === null) return false;
    if ((sanitizer as { __zipSanitizerConfig?: unknown }).__zipSanitizerConfig !== undefined)
      return true;
    if (typeof sanitizer === 'string') return true;
    if (typeof sanitizer === 'object' || typeof sanitizer === 'function') {
      for (var key in sanitizer) {
        if (Object.prototype.hasOwnProperty.call(sanitizer, key)) return true;
      }
      return false;
    }
    return true;
  }
  interface ParserOptionsArgument {
    runScripts: boolean;
    sanitizer?: unknown;
  }
  function parserOptionsArgument(options: unknown): ParserOptionsArgument {
    var argument: ParserOptionsArgument = { runScripts: false };
    if (
      options !== null &&
      options !== undefined &&
      (typeof options === 'object' || typeof options === 'function')
    ) {
      try {
        if ('runScripts' in options)
          argument.runScripts = Boolean((options as { runScripts?: unknown }).runScripts);
        if (
          'sanitizer' in options &&
          (options as { sanitizer?: unknown }).sanitizer !== undefined &&
          (options as { sanitizer?: unknown }).sanitizer !== null
        ) {
          argument.sanitizer = (options as { sanitizer?: unknown }).sanitizer;
        }
      } catch (ignored) {}
    }
    return argument;
  }
  function resolveCompliantParserOptions(
    receiver: Element,
    name: string,
    options: unknown,
  ): { trusted: boolean; options: unknown } {
    if (!trustedTypesRequired(receiver)) {
      return { trusted: false, options: options };
    }
    if (options instanceof TrustedHTMLParserOptions) {
      return { trusted: true, options: TRUSTED_OPTIONS.get(options) };
    }
    var policy = trustedPolicies.get('default');
    var callback = policy && policy.__zipPolicyCallbacks.createParserOptions;
    if (callback === undefined) {
      if (needsVetting(options as VettingOptions | null | undefined)) {
        throw new TypeError('Trusted Types policy is required');
      }
      return { trusted: false, options: options };
    }
    var value = callback.call(
      undefined,
      parserOptionsArgument(options),
      'TrustedHTMLParserOptions',
      partialSinkName(receiver, name),
    );
    if (
      value === null ||
      value === undefined ||
      (typeof value !== 'object' && typeof value !== 'function')
    ) {
      throw new TypeError('createParserOptions must return an object');
    }
    return { trusted: true, options: value };
  }
  function compliantHTMLInput(input: unknown, sink: string): string {
    if (
      input !== null &&
      input !== undefined &&
      typeof input === 'object' &&
      (input as { __zipTrustedKind?: unknown }).__zipTrustedKind === 'TrustedHTML'
    ) {
      return (input as { __zipTrustedValue: string }).__zipTrustedValue;
    }
    var policy = trustedPolicies.get('default');
    var callback = policy && policy.__zipPolicyCallbacks.createHTML;
    if (callback === undefined) {
      throw new TypeError('Trusted Types policy is required');
    }
    var value = callback.call(undefined, String(input), 'TrustedHTML', sink);
    if (value === null || value === undefined) {
      throw new TypeError('createHTML must return a string');
    }
    return String(value);
  }
  (
    globalThis as unknown as {
      __zipResolvePartialInput: (
        receiver: Element,
        name: unknown,
        html: unknown,
        options: unknown,
      ) => { html: unknown; options: unknown };
    }
  ).__zipResolvePartialInput = function (
    receiver: Element,
    name: unknown,
    html: unknown,
    options: unknown,
  ) {
    if (typeof name !== 'string' || name.slice(-6) !== 'Unsafe') {
      return { html: html, options: options };
    }
    if (!trustedTypesRequired(receiver)) {
      return { html: html, options: options };
    }
    var resolved = resolveCompliantParserOptions(receiver, name, options);
    if (resolved.trusted) {
      return { html: String(html), options: resolved.options };
    }
    return {
      html: compliantHTMLInput(html, partialSinkName(receiver, name)),
      options: resolved.options,
    };
  };
  (
    globalThis as unknown as {
      __zipResolveParserOptions: (receiver: Element, name: string, options: unknown) => unknown;
    }
  ).__zipResolveParserOptions = function (receiver: Element, name: string, options: unknown) {
    if (!trustedTypesRequired(receiver)) return options;
    if (options instanceof TrustedHTMLParserOptions) return TRUSTED_OPTIONS.get(options);
    var policy = trustedPolicies.get('default');
    if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
      return options;
    }
    var wrapped = policy.createParserOptions(
      options,
      'TrustedHTMLParserOptions',
      partialSinkName(receiver, name),
    );
    return TRUSTED_OPTIONS.get(wrapped);
  };

  function Sanitizer(this: SanitizerLike, config: unknown) {
    if (new.target === undefined) {
      throw new TypeError("Class constructor Sanitizer cannot be invoked without 'new'");
    }
    var source: unknown = config === undefined ? {} : config;
    if (source === null || typeof source !== 'object') {
      throw new TypeError('Sanitizer configuration must be an object');
    }
    var copy: Record<string, unknown> = {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        var value = (source as Record<string, unknown>)[key];
        if (Array.isArray(value)) {
          copy[key] = value.slice();
        } else {
          copy[key] = value;
        }
      }
    }
    this.__zipSanitizerConfig = copy;
  }
  Object.defineProperty(Sanitizer.prototype, Symbol.toStringTag, {
    value: 'Sanitizer',
    configurable: true,
  });
  function listValues(config: Record<string, unknown>, key: string): unknown[] {
    var list = config[key];
    if (!Array.isArray(list)) {
      list = [];
      config[key] = list;
    }
    return list as unknown[];
  }
  Sanitizer.prototype.removeElement = function removeElement(this: SanitizerLike, name: unknown) {
    var config = this.__zipSanitizerConfig;
    var text = String(name);
    listValues(config!, 'removeElements').push(text);
    return this;
  };
  Sanitizer.prototype.replaceElementWithChildren = function replaceElementWithChildren(
    this: SanitizerLike,
    name: unknown,
  ) {
    var config = this.__zipSanitizerConfig;
    listValues(config!, 'replaceWithChildrenElements').push(String(name));
    return this;
  };
  Sanitizer.prototype.removeAttribute = function removeAttribute(
    this: SanitizerLike,
    name: unknown,
  ) {
    var config = this.__zipSanitizerConfig;
    listValues(config!, 'removeAttributes').push(String(name));
    return this;
  };
  (globalThis as unknown as { Sanitizer: unknown }).Sanitizer = Sanitizer;

  interface ViewGlobals {
    TypeError?: new (message: string) => Error;
    DOMException?: new (message: string, name: string) => Error;
    WritableStream?: typeof WritableStream;
  }
  function errorFor(receiver: Element | null | undefined, result: unknown): never {
    var view: ViewGlobals | null = null;
    try {
      if (
        receiver !== null &&
        receiver !== undefined &&
        receiver.ownerDocument !== null &&
        receiver.ownerDocument !== undefined
      ) {
        view = receiver.ownerDocument.defaultView as unknown as ViewGlobals;
      }
    } catch (ignored) {}
    var message = (result as { __zipErrorMessage?: string }).__zipErrorMessage || '';
    if ((result as { __zipErrorKind?: string }).__zipErrorKind === 'TypeError') {
      var Type = view && view.TypeError ? view.TypeError : TypeError;
      throw new Type(message);
    }
    var Exception = view && view.DOMException ? view.DOMException : DOMException;
    throw new Exception(
      message,
      (result as { __zipErrorName?: string }).__zipErrorName || 'InvalidStateError',
    );
  }

  function check(receiver: Element, result: unknown): unknown {
    if (
      result !== null &&
      typeof result === 'object' &&
      (result as { __zipStreamError?: boolean }).__zipStreamError === true
    ) {
      errorFor(receiver, result);
    }
    return result;
  }

  interface StreamCreateResult {
    clear?: boolean;
    clearTarget?: Element | null | undefined;
    removeReceiver?: boolean;
    handle: unknown;
  }
  function makeMethod(name: string): (this: Element) => unknown {
    return function (this: Element): unknown {
      var options = arguments.length > 0 ? arguments[0] : undefined;
      var receiver = this;
      options = trustedOptionsFor(receiver, name, options).options;
      var result = check(
        receiver,
        globalThis.__zipStreamCreate(receiver, name, options),
      ) as StreamCreateResult;
      if (
        result.clear === true &&
        result.clearTarget !== null &&
        result.clearTarget !== undefined
      ) {
        var target = result.clearTarget;
        while (target.firstChild !== null && target.firstChild !== undefined) {
          target.removeChild(target.firstChild);
        }
      }
      if (result.removeReceiver === true) {
        var parent = receiver.parentNode;
        if (parent !== null && parent !== undefined) {
          parent.removeChild(receiver);
        }
      }
      var handle = result.handle;
      var view: ViewGlobals | null = null;
      try {
        if (receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
          view = receiver.ownerDocument.defaultView as unknown as ViewGlobals;
        }
      } catch (ignored) {}
      var Stream = view && view.WritableStream ? view.WritableStream : WritableStream;
      return new (Stream as unknown as new (source: unknown) => unknown)({
        write: function (chunk: unknown) {
          var text: string;
          try {
            if (typeof chunk === 'symbol') {
              throw new TypeError('Cannot convert a Symbol value to a string');
            }
            text = String(chunk);
          } catch (error) {
            globalThis.__zipStreamAbort(handle, error);
            throw error;
          }
          var outcome = globalThis.__zipStreamWrite(handle, text);
          check(receiver, outcome);
        },
        close: function (): Promise<unknown> | void {
          var outcome = globalThis.__zipStreamClose(handle);
          if (
            outcome !== null &&
            typeof outcome === 'object' &&
            (outcome as { __zipPending?: boolean }).__zipPending === true
          ) {
            return new Promise(function (resolve, reject) {
              STREAM_CONTROLS.set(handle, {
                resolve: resolve,
                reject: reject,
                receiver: receiver,
              });
            });
          }
          check(receiver, outcome);
        },
        abort: function (reason: unknown) {
          STREAM_CONTROLS.delete(handle);
          globalThis.__zipStreamAbort(handle, reason);
        },
      });
    };
  }

  function install(target: object, names: string[]): void {
    for (var index = 0; index < names.length; index++) {
      var name = names[index]!;
      var method = makeMethod(name);
      Object.defineProperty(method, 'name', { value: name, configurable: true });
      Object.defineProperty(target, name, {
        value: method,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }

  var inside = [
    'streamHTML',
    'streamHTMLUnsafe',
    'streamAppendHTML',
    'streamAppendHTMLUnsafe',
    'streamPrependHTML',
    'streamPrependHTMLUnsafe',
  ];
  var outside = [
    'streamBeforeHTML',
    'streamBeforeHTMLUnsafe',
    'streamAfterHTML',
    'streamAfterHTMLUnsafe',
    'streamReplaceWithHTML',
    'streamReplaceWithHTMLUnsafe',
  ];
  install(Element.prototype, inside.concat(outside));
  if (globalThis.ShadowRoot !== undefined) {
    install(ShadowRoot.prototype, inside);
  }
  install(CharacterData.prototype, outside);
})();
