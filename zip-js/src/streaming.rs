//! The HTML streaming methods: `streamHTML`, `streamAppendHTML`,
//! `streamPrependHTML`, `streamBeforeHTML`, `streamAfterHTML`,
//! `streamReplaceWithHTML` and their `Unsafe` twins.
//!
//! One live fragment stream parses each chunk as it arrives and inserts the
//! nodes into the target document as the parser creates them. Text is held
//! until the end of a write, a script, or a structural insertion, so adjacent
//! pieces merge into one text node with one character-data record.

use super::bindings::{node_from_object, node_object, string, throw_type_error};
use super::dom;
use super::{ScriptError, with_session_mut};
use html5lib_parser::{
    FragmentContext, FragmentStream, Namespace as ParserNamespace, ParseOptions, StreamEvent,
    TreeSink,
};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use v8::{Array, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::{Document, Namespace, NodeData, NodeId};

/// The streaming classes and hooks of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipHtmlStreamClasses === true) {
    return;
  }
  globalThis.__zipHtmlStreamClasses = true;

  // --- Trusted Types -----------------------------------------------------
  var trustedPolicies = new Map();
  var TRUSTED_OPTIONS = new WeakMap();
  var STREAM_CONTROLS = new Map();

  function streamScriptInfo(node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
        node.localName !== 'script') {
      return null;
    }
    var type = node.getAttribute('type');
    var typeText = type === null ? '' : String(type).trim().toLowerCase();
    var classic = typeText === '' || typeText === 'text/javascript' ||
      typeText === 'application/javascript' || typeText === 'application/ecmascript' ||
      typeText === 'application/x-ecmascript' || typeText === 'application/x-javascript' ||
      typeText === 'text/ecmascript' || typeText === 'text/javascript1.0' ||
      typeText === 'text/javascript1.1' || typeText === 'text/javascript1.2' ||
      typeText === 'text/javascript1.3' || typeText === 'text/javascript1.4' ||
      typeText === 'text/javascript1.5' || typeText === 'text/jscript' ||
      typeText === 'text/livescript' || typeText === 'text/x-ecmascript' ||
      typeText === 'text/x-javascript';
    var module = typeText === 'module';
    var src = node.getAttribute('src');
    if ((src === null || String(src).trim() === '') &&
        node.namespaceURI === 'http://www.w3.org/2000/svg' &&
        node.localName === 'script') {
      src = node.getAttribute('href');
      if (src === null || src === undefined) {
        try {
          src = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        } catch (error) { src = null; }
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
      async: node.hasAttribute('async')
    };
  }
  globalThis.__zipStreamScriptInfo = streamScriptInfo;

  var STREAM_PENDING_SCRIPTS = new WeakSet();
  globalThis.__zipStreamNoteInserted = function (nodes) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index];
      if (node && node.nodeType === 1 && node.localName === 'script' &&
          node.isConnected !== true) {
        STREAM_PENDING_SCRIPTS.add(node);
      }
    }
  };
  globalThis.__zipStreamEvalScript = function (node, text, ignoreWrites) {
    var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
    var view = doc && doc.defaultView ? doc.defaultView : globalThis;
    var previous;
    var hadPrevious = false;
    if (doc) {
      try {
        hadPrevious = 'currentScript' in doc;
        previous = doc.currentScript;
        var root = typeof node.getRootNode === 'function' ? node.getRootNode() : doc;
        doc.currentScript = root === doc ? node : null;
      } catch (ignored) {}
    }
    var previousIgnore = globalThis.__zipIgnoreDestructiveWrites;
    if (ignoreWrites) globalThis.__zipIgnoreDestructiveWrites = true;
    try {
      var runner = globalThis.__zipEvalTrusted;
      if (typeof runner === 'function') runner(text);
      else if (view && typeof view.eval === 'function') view.eval(text);
      else (0, eval)(text);
      return null;
    } catch (error) {
      return String(error && error.message !== undefined ? error.message : error);
    } finally {
      if (ignoreWrites) globalThis.__zipIgnoreDestructiveWrites = previousIgnore;
      if (doc) {
        try {
          if (hadPrevious) doc.currentScript = previous;
          else delete doc.currentScript;
        } catch (ignored) {}
      }
    }
  };
  globalThis.__zipStreamReportError = function (message) {
    var event;
    try {
      event = new Event('error', { cancelable: true });
      event.message = String(message);
    } catch (ignored) {
      event = { type: 'error', message: String(message) };
    }
    if (typeof globalThis.dispatchEvent === 'function') {
      try { globalThis.dispatchEvent(event); } catch (ignored) {}
    }
  };
  globalThis.__zipStreamPrepareScript = function (node) {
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
    loadStreamScript(info.url, function (text, contentType, nosniff) {
      if (text === null || text === undefined || text === '') return;
      if (node.isConnected !== true) return;
      var message = globalThis.__zipStreamEvalScript(node, text, true);
      if (message !== null) globalThis.__zipStreamReportError(message);
    });
    return true;
  };

  function loadStreamScript(url, callback) {
    var settled = false;
    var timer = null;
    var done = function (text, contentType, nosniff) {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      callback(text, contentType, nosniff);
    };
    timer = setTimeout(function () { done(null, null, false); }, 1000);
    if (url.indexOf('data:') === 0) {
      var loaded = typeof globalThis.__zipLoadScriptSource === 'function'
        ? globalThis.__zipLoadScriptSource(url) : undefined;
      var text = loaded && typeof loaded[0] === 'string' ? loaded[0] : null;
      var contentType = loaded && loaded[1] !== undefined ? loaded[1] : null;
      var nosniff = loaded ? loaded[2] === true : false;
      Promise.resolve().then(function () { done(text, contentType, nosniff); });
      return;
    }
    if (typeof globalThis.fetch !== 'function') {
      Promise.resolve().then(function () { done(null, null, false); });
      return;
    }
    try {
      globalThis.fetch(url).then(function (response) {
        if (!response || response.ok === false) {
          done(null, null, false);
          return;
        }
        var contentType = null;
        try {
          contentType = response.headers && response.headers.get
            ? response.headers.get('content-type') : null;
        } catch (ignored) {}
        response.text().then(function (text) {
          done(text, contentType, false);
        }, function () {
          done(null, null, false);
        });
      }, function () {
        done(null, null, false);
      });
    } catch (error) {
      Promise.resolve().then(function () { done(null, null, false); });
    }
  }

  globalThis.__zipStreamFetchScript = function (handle, token, url) {
    loadStreamScript(url, function (text, contentType, nosniff) {
      if (typeof globalThis.__zipStreamScriptReady === 'function') {
        globalThis.__zipStreamScriptReady(handle, token, text, contentType, nosniff);
      }
    });
  };

  globalThis.__zipStreamInlineReady = function (handle, token) {
    queueMicrotask(function () {
      if (typeof globalThis.__zipStreamInlineReadyNative === 'function') {
        globalThis.__zipStreamInlineReadyNative(handle, token);
      }
    });
  };

  function streamImportMap(node) {
    var imports = {};
    try {
      var doc = node.ownerDocument;
      var maps = doc.querySelectorAll('script[type="importmap"]');
      for (var index = 0; index < maps.length; index++) {
        var parsed = JSON.parse(maps[index].text);
        var entries = parsed && parsed.imports ? parsed.imports : {};
        for (var key in entries) {
          if (Object.prototype.hasOwnProperty.call(entries, key)) imports[key] = entries[key];
        }
      }
    } catch (ignored) {}
    return imports;
  }
  function streamRewriteImports(source, imports) {
    return source.replace(/(from\s*["'])([^"']+)(["'])/g, function (match, before, specifier, after) {
      return imports[specifier] ? before + imports[specifier] + after : match;
    }).replace(/(import\s*["'])([^"']+)(["'])/g, function (match, before, specifier, after) {
      return imports[specifier] ? before + imports[specifier] + after : match;
    });
  }
  function runStreamModule(item, done) {
    var execute = function (source) {
      if (typeof source !== 'string' || source === '') { done(); return; }
      var imports = streamImportMap(item.node);
      var rewritten = streamRewriteImports(source, imports);
      var match = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/.exec(rewritten);
      if (!match) {
        var message = globalThis.__zipStreamEvalScript(item.node, rewritten, true);
        if (message !== null) globalThis.__zipStreamReportError(message);
        done();
        return;
      }
      var names = match[1].split(',').map(function (name) {
        return name.trim().split(/\s+as\s+/).pop();
      }).filter(function (name) { return name !== ''; });
      var specifier = match[2];
      var dependency = imports[specifier] || specifier;
      loadStreamScript(dependency, function (dependencySource) {
        if (typeof dependencySource !== 'string') { done(); return; }
        var exported = dependencySource.replace(
          /export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
          '$1 $2'
        );
        var values;
        try {
          values = new Function(exported + '\nreturn {' +
            names.map(function (name) { return name + ':' + name; }).join(',') + '};')();
        } catch (error) {
          globalThis.__zipStreamReportError(error && error.message ? error.message : String(error));
          done();
          return;
        }
        globalThis.__zipModuleValues = values;
        var prefix = names.map(function (name) {
          return 'var ' + name + ' = __zipModuleValues[' + JSON.stringify(name) + '];';
        }).join('');
        var rest = rewritten.replace(match[0], '');
        var result = globalThis.__zipStreamEvalScript(item.node, prefix + rest, true);
        delete globalThis.__zipModuleValues;
        if (result !== null) globalThis.__zipStreamReportError(result);
        done();
      });
    };
    if (item.url) {
      loadStreamScript(item.url, function (text) { execute(text); });
    } else {
      execute(item.node.text);
    }
  }
  globalThis.__zipStreamRunDeferred = function (items) {
    function next(index) {
      if (index >= items.length) {
        return;
      }
      var item = items[index];
      setTimeout(function () {
        if (item.node && item.node.type === 'module') {
          runStreamModule(item, function () { next(index + 1); });
          return;
        }
        loadStreamScript(item.url, function (text, contentType, nosniff) {
          if (typeof globalThis.__zipStreamDeferredReady === 'function') {
            globalThis.__zipStreamDeferredReady(item.node, text, contentType, nosniff);
          }
          next(index + 1);
        });
      }, 0);
    }
    next(0);
  };

  globalThis.__zipStreamFireScriptEvent = function (node, type) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    var event = new Event(type);
    if (typeof node.dispatchEvent === 'function') {
      node.dispatchEvent(event);
    }
  };

  globalThis.__zipStreamFinishClose = function (handle, result) {
    var pending = STREAM_CONTROLS.get(handle);
    if (pending === undefined) {
      return;
    }
    STREAM_CONTROLS.delete(handle);
    if (result !== null && typeof result === 'object' && result.__zipStreamError === true) {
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
  function installScriptAccessors(proto) {
    Object.defineProperty(proto, 'defer', {
      get: function () {
        if (this.localName !== 'script') return undefined;
        return this.getAttribute('defer') !== null;
      },
      set: function (value) {
        if (this.localName !== 'script') return;
        if (value) this.setAttribute('defer', '');
        else this.removeAttribute('defer');
      },
      configurable: true
    });
    Object.defineProperty(proto, 'async', {
      get: function () {
        if (this.localName !== 'script') return undefined;
        if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
          return this.getAttribute('async') !== null;
        }
        if (this.getAttribute('async') !== null) return true;
        if (this.isConnected !== true) return true;
        return typeof globalThis.__zipScriptForceAsync === 'function' &&
          globalThis.__zipScriptForceAsync(this) === true;
      },
      set: function (value) {
        if (this.localName !== 'script') return;
        if (typeof globalThis.__zipScriptSetForceAsync === 'function') {
          globalThis.__zipScriptSetForceAsync(this, false);
        }
        if (value) this.setAttribute('async', '');
        else this.removeAttribute('async');
      },
      configurable: true
    });
  }
  installScriptAccessors(Element.prototype);
  if (globalThis.HTMLScriptElement !== undefined) {
    installScriptAccessors(globalThis.HTMLScriptElement.prototype);
  }
  function trustedValue(kind, value) {
    this.__zipTrustedKind = kind;
    this.__zipTrustedValue = String(value);
  }
  trustedValue.prototype.toString = function () { return this.__zipTrustedValue; };
  trustedValue.prototype.valueOf = function () { return this.__zipTrustedValue; };
  function TrustedHTML(value) {
    if (!(this instanceof TrustedHTML)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedHTML', value);
  }
  TrustedHTML.prototype = Object.create(trustedValue.prototype);
  TrustedHTML.prototype.constructor = TrustedHTML;
  function TrustedScript(value) {
    if (!(this instanceof TrustedScript)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedScript', value);
  }
  TrustedScript.prototype = Object.create(trustedValue.prototype);
  TrustedScript.prototype.constructor = TrustedScript;
  function TrustedScriptURL(value) {
    if (!(this instanceof TrustedScriptURL)) throw new TypeError('Illegal constructor');
    trustedValue.call(this, 'TrustedScriptURL', value);
  }
  TrustedScriptURL.prototype = Object.create(trustedValue.prototype);
  TrustedScriptURL.prototype.constructor = TrustedScriptURL;
  function TrustedHTMLParserOptions(options) {
    if (!(this instanceof TrustedHTMLParserOptions)) throw new TypeError('Illegal constructor');
    TRUSTED_OPTIONS.set(this, options === undefined ? {} : options);
  }
  Object.defineProperty(TrustedHTMLParserOptions.prototype, Symbol.toStringTag, {
    value: 'TrustedHTMLParserOptions', configurable: true
  });
  function wrapTrusted(kind, value) {
    if (kind === 'createHTML') return new TrustedHTML(value);
    if (kind === 'createScript') return new TrustedScript(value);
    if (kind === 'createScriptURL') return new TrustedScriptURL(value);
    return new TrustedHTMLParserOptions(value);
  }
  function makePolicy(name, rules) {
    var callbacks = {};
    if (rules !== undefined && rules !== null && typeof rules === 'object') {
      var names = ['createHTML', 'createScript', 'createScriptURL', 'createParserOptions'];
      for (var index = 0; index < names.length; index++) {
        var key = names[index];
        if (typeof rules[key] === 'function') callbacks[key] = rules[key];
      }
    }
    return {
      __zipPolicyName: name,
      __zipPolicyCallbacks: callbacks,
      createHTML: function (input) {
        if (callbacks.createHTML === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createHTML");
        }
        return new TrustedHTML(callbacks.createHTML.call(undefined, String(input)));
      },
      createScript: function (input) {
        if (callbacks.createScript === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createScript");
        }
        return new TrustedScript(callbacks.createScript.call(undefined, String(input)));
      },
      createScriptURL: function (input) {
        if (callbacks.createScriptURL === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createScriptURL");
        }
        return new TrustedScriptURL(callbacks.createScriptURL.call(undefined, String(input)));
      },
      createParserOptions: function (options, type, sink) {
        if (callbacks.createParserOptions === undefined) {
          throw new TypeError("Policy '" + name + "' does not define createParserOptions");
        }
        return new TrustedHTMLParserOptions(
          callbacks.createParserOptions.call(undefined, options, type, sink));
      }
    };
  }
  var trustedTypesObject = {
    createPolicy: function (name, rules) {
      var key = String(name);
      if (trustedPolicies.has(key)) {
        throw new TypeError("Policy with name '" + key + "' already exists");
      }
      var policy = makePolicy(key, rules);
      trustedPolicies.set(key, policy);
      return policy;
    }
  };
  globalThis.trustedTypes = trustedTypesObject;
  globalThis.TrustedHTML = TrustedHTML;
  globalThis.TrustedScript = TrustedScript;
  globalThis.TrustedScriptURL = TrustedScriptURL;
  globalThis.TrustedHTMLParserOptions = TrustedHTMLParserOptions;

  function trustedTypesRequired(receiver) {
    if (globalThis.__zipTrustedTypesRequired === true) return true;
    var document = null;
    try {
      if (receiver !== null && receiver !== undefined) {
        document = receiver.nodeType === 9 ? receiver : receiver.ownerDocument;
      }
    } catch (ignored) {}
    if (document === null || document === undefined) return false;
    var metas = null;
    try {
      metas = document.getElementsByTagName('meta');
    } catch (ignored) {}
    if (metas === null || metas === undefined) return false;
    for (var index = 0; index < metas.length; index++) {
      var meta = metas[index];
      var equiv = meta.getAttribute('http-equiv');
      if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
        continue;
      }
      var content = meta.getAttribute('content');
      if (content !== null && /require-trusted-types-for\s+'script'/i.test(String(content))) {
        globalThis.__zipTrustedTypesRequired = true;
        return true;
      }
    }
    return false;
  }

  function streamSinkName(receiver, name) {
    var inside = name === 'streamHTML' || name === 'streamHTMLUnsafe' ||
      name === 'streamAppendHTML' || name === 'streamAppendHTMLUnsafe' ||
      name === 'streamPrependHTML' || name === 'streamPrependHTMLUnsafe';
    if (!inside) return 'Node ' + name;
    var shadow = false;
    try { shadow = receiver.__zipShadowRoot === true; } catch (ignored) {}
    return (shadow ? 'ShadowRoot ' : 'Element ') + name;
  }

  function trustedOptionsFor(receiver, name, options) {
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
    var wrapped = policy.createParserOptions(options, 'TrustedHTMLParserOptions', streamSinkName(receiver, name));
    return { options: TRUSTED_OPTIONS.get(wrapped), changed: false };
  }
  function partialSinkName(receiver, name) {
    var inside = name.indexOf('appendHTML') === 0 || name.indexOf('prependHTML') === 0 ||
      name.indexOf('setHTML') === 0;
    if (!inside) return 'Node ' + name;
    var shadow = false;
    try { shadow = receiver.__zipShadowRoot === true; } catch (ignored) {}
    return (shadow ? 'ShadowRoot ' : 'Element ') + name;
  }
  function needsVetting(options) {
    if (options === null || options === undefined) return false;
    if (typeof options !== 'object' && typeof options !== 'function') return false;
    try {
      if (Boolean(options.runScripts)) return true;
    } catch (ignored) {}
    var hasSanitizer = false;
    var sanitizer = undefined;
    try {
      hasSanitizer = 'sanitizer' in options;
      sanitizer = options.sanitizer;
    } catch (ignored) {}
    if (!hasSanitizer || sanitizer === undefined || sanitizer === null) return false;
    if (sanitizer.__zipSanitizerConfig !== undefined) return true;
    if (typeof sanitizer === 'string') return true;
    if (typeof sanitizer === 'object' || typeof sanitizer === 'function') {
      for (var key in sanitizer) {
        if (Object.prototype.hasOwnProperty.call(sanitizer, key)) return true;
      }
      return false;
    }
    return true;
  }
  function parserOptionsArgument(options) {
    var argument = { runScripts: false };
    if (options !== null && options !== undefined &&
        (typeof options === 'object' || typeof options === 'function')) {
      try {
        if ('runScripts' in options) argument.runScripts = Boolean(options.runScripts);
        if ('sanitizer' in options &&
            options.sanitizer !== undefined && options.sanitizer !== null) {
          argument.sanitizer = options.sanitizer;
        }
      } catch (ignored) {}
    }
    return argument;
  }
  function resolveCompliantParserOptions(receiver, name, options) {
    if (!trustedTypesRequired(receiver)) {
      return { trusted: false, options: options };
    }
    if (options instanceof TrustedHTMLParserOptions) {
      return { trusted: true, options: TRUSTED_OPTIONS.get(options) };
    }
    var policy = trustedPolicies.get('default');
    var callback = policy && policy.__zipPolicyCallbacks.createParserOptions;
    if (callback === undefined) {
      if (needsVetting(options)) {
        throw new TypeError('Trusted Types policy is required');
      }
      return { trusted: false, options: options };
    }
    var value = callback.call(
      undefined,
      parserOptionsArgument(options),
      'TrustedHTMLParserOptions',
      partialSinkName(receiver, name));
    if (value === null || value === undefined ||
        (typeof value !== 'object' && typeof value !== 'function')) {
      throw new TypeError('createParserOptions must return an object');
    }
    return { trusted: true, options: value };
  }
  function compliantHTMLInput(input, sink) {
    if (input !== null && input !== undefined && typeof input === 'object' &&
        input.__zipTrustedKind === 'TrustedHTML') {
      return input.__zipTrustedValue;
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
  globalThis.__zipResolvePartialInput = function (receiver, name, html, options) {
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
      options: resolved.options
    };
  };
  globalThis.__zipResolveParserOptions = function (receiver, name, options) {
    if (!trustedTypesRequired(receiver)) return options;
    if (options instanceof TrustedHTMLParserOptions) return TRUSTED_OPTIONS.get(options);
    var policy = trustedPolicies.get('default');
    if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
      return options;
    }
    var wrapped = policy.createParserOptions(
      options, 'TrustedHTMLParserOptions', partialSinkName(receiver, name));
    return TRUSTED_OPTIONS.get(wrapped);
  };

  function Sanitizer(config) {
    if (new.target === undefined) {
      throw new TypeError("Class constructor Sanitizer cannot be invoked without 'new'");
    }
    var source = config === undefined ? {} : config;
    if (source === null || typeof source !== 'object') {
      throw new TypeError('Sanitizer configuration must be an object');
    }
    var copy = {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        var value = source[key];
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
    value: 'Sanitizer', configurable: true
  });
  function listValues(config, key) {
    var list = config[key];
    if (!Array.isArray(list)) {
      list = [];
      config[key] = list;
    }
    return list;
  }
  Sanitizer.prototype.removeElement = function removeElement(name) {
    var config = this.__zipSanitizerConfig;
    var text = String(name);
    listValues(config, 'removeElements').push(text);
    return this;
  };
  Sanitizer.prototype.replaceElementWithChildren = function replaceElementWithChildren(name) {
    var config = this.__zipSanitizerConfig;
    listValues(config, 'replaceWithChildrenElements').push(String(name));
    return this;
  };
  Sanitizer.prototype.removeAttribute = function removeAttribute(name) {
    var config = this.__zipSanitizerConfig;
    listValues(config, 'removeAttributes').push(String(name));
    return this;
  };
  globalThis.Sanitizer = Sanitizer;

  function errorFor(receiver, result) {
    var view = null;
    try {
      if (receiver !== null && receiver !== undefined &&
          receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
        view = receiver.ownerDocument.defaultView;
      }
    } catch (ignored) {}
    var message = result.__zipErrorMessage || '';
    if (result.__zipErrorKind === 'TypeError') {
      var Type = view && view.TypeError ? view.TypeError : TypeError;
      throw new Type(message);
    }
    var Exception = view && view.DOMException ? view.DOMException : DOMException;
    throw new Exception(message, result.__zipErrorName || 'InvalidStateError');
  }

  function check(receiver, result) {
    if (result !== null && typeof result === 'object' &&
        result.__zipStreamError === true) {
      errorFor(receiver, result);
    }
    return result;
  }

  function makeMethod(name) {
    return function () {
      var options = arguments.length > 0 ? arguments[0] : undefined;
      var receiver = this;
      options = trustedOptionsFor(receiver, name, options).options;
      var result = check(receiver, globalThis.__zipStreamCreate(receiver, name, options));
      if (result.clear === true && result.clearTarget !== null &&
          result.clearTarget !== undefined) {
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
      var view = null;
      try {
        if (receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
          view = receiver.ownerDocument.defaultView;
        }
      } catch (ignored) {}
      var Stream = view && view.WritableStream ? view.WritableStream : WritableStream;
      return new Stream({
        write: function (chunk) {
          var text;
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
        close: function () {
          var outcome = globalThis.__zipStreamClose(handle);
          if (outcome !== null && typeof outcome === 'object' &&
              outcome.__zipPending === true) {
            return new Promise(function (resolve, reject) {
              STREAM_CONTROLS.set(handle, {
                resolve: resolve, reject: reject, receiver: receiver
              });
            });
          }
          check(receiver, outcome);
        },
        abort: function (reason) {
          STREAM_CONTROLS.delete(handle);
          globalThis.__zipStreamAbort(handle, reason);
        }
      });
    };
  }

  function install(target, names) {
    for (var index = 0; index < names.length; index++) {
      var name = names[index];
      var method = makeMethod(name);
      Object.defineProperty(method, 'name', { value: name, configurable: true });
      Object.defineProperty(target, name, {
        value: method, writable: true, enumerable: true, configurable: true
      });
    }
  }

  var inside = [
    'streamHTML', 'streamHTMLUnsafe',
    'streamAppendHTML', 'streamAppendHTMLUnsafe',
    'streamPrependHTML', 'streamPrependHTMLUnsafe'
  ];
  var outside = [
    'streamBeforeHTML', 'streamBeforeHTMLUnsafe',
    'streamAfterHTML', 'streamAfterHTMLUnsafe',
    'streamReplaceWithHTML', 'streamReplaceWithHTMLUnsafe'
  ];
  install(Element.prototype, inside.concat(outside));
  if (globalThis.ShadowRoot !== undefined) {
    install(ShadowRoot.prototype, inside);
  }
  install(CharacterData.prototype, outside);
})();
"#;

#[derive(Clone)]
enum NestedOp {
    Write(String),
    Close,
    Abort,
}

thread_local! {
    static STREAMS: RefCell<HashMap<u32, StreamState>> = RefCell::new(HashMap::new());
    static NEXT_HANDLE: RefCell<u32> = const { RefCell::new(1) };
    static NESTED_OPS: RefCell<HashMap<u32, Vec<NestedOp>>> = RefCell::new(HashMap::new());
    static RESUMING: RefCell<HashSet<u32>> = RefCell::new(HashSet::new());
    static ABORT_FLAGS: RefCell<HashSet<u32>> = RefCell::new(HashSet::new());
    static ASYNC_RUN_HANDLE: RefCell<Option<u32>> = const { RefCell::new(None) };
}

/// Installs the streaming methods, the `Sanitizer` class and the native hooks.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the streaming methods".to_owned(),
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipStreamCreate") {
        let function = v8::Function::new(scope, stream_create).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamWrite") {
        let function = v8::Function::new(scope, stream_write).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamClose") {
        let function = v8::Function::new(scope, stream_close).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamAbort") {
        let function = v8::Function::new(scope, stream_abort).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamInlineReadyNative") {
        let function = v8::Function::new(scope, stream_inline_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamScriptReady") {
        let function = v8::Function::new(scope, stream_script_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamDeferredReady") {
        let function = v8::Function::new(scope, stream_deferred_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    let source = string(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// A DOM error carried across the native boundary.
#[derive(Clone)]
struct StreamError {
    kind: &'static str,
    name: String,
    message: String,
}

impl StreamError {
    fn dom(name: &str, message: &str) -> Self {
        Self {
            kind: "DOMException",
            name: name.to_owned(),
            message: message.to_owned(),
        }
    }

    fn type_error(message: &str) -> Self {
        Self {
            kind: "TypeError",
            name: String::new(),
            message: message.to_owned(),
        }
    }
}

fn return_error<'s>(
    scope: &mut PinScope<'s, '_>,
    mut return_value: ReturnValue<'s, Value>,
    error: StreamError,
) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipStreamError") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    if let Some(key) = string(scope, "__zipErrorKind") {
        if let Some(text) = string(scope, error.kind) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorName") {
        if let Some(text) = string(scope, &error.name) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorMessage") {
        if let Some(text) = string(scope, &error.message) {
            object.set(scope, key.into(), text.into());
        }
    }
    return_value.set(object.into());
}

fn return_undefined<'s>(scope: &mut PinScope<'s, '_>, mut return_value: ReturnValue<'s, Value>) {
    return_value.set(v8::undefined(scope).into());
}

// ----------------------------------------------------------------- sanitizer --

#[derive(Clone, Default)]
struct ElementRules {
    attributes: Option<HashSet<String>>,
    remove_attributes: HashSet<String>,
}

#[derive(Clone)]
struct Sanitizer {
    enabled: bool,
    default_safe: bool,
    allow_elements: Option<HashSet<(String, String)>>,
    remove_elements: HashSet<(String, String)>,
    replace_elements: HashSet<(String, String)>,
    allow_attributes: Option<HashSet<String>>,
    remove_attributes: HashSet<String>,
    element_rules: HashMap<(String, String), ElementRules>,
    allow_comments: bool,
}

const HTML_NS: &str = "http://www.w3.org/1999/xhtml";
const SVG_NS: &str = "http://www.w3.org/2000/svg";
const MATHML_NS: &str = "http://www.w3.org/1998/Math/MathML";

const SAFE_ELEMENTS: &[&str] = &[
    "a",
    "abbr",
    "address",
    "article",
    "aside",
    "b",
    "bdi",
    "bdo",
    "blockquote",
    "br",
    "button",
    "caption",
    "cite",
    "code",
    "col",
    "colgroup",
    "dd",
    "del",
    "details",
    "dfn",
    "dialog",
    "div",
    "dl",
    "dt",
    "em",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "head",
    "body",
    "hr",
    "i",
    "img",
    "input",
    "ins",
    "kbd",
    "label",
    "legend",
    "li",
    "main",
    "mark",
    "menu",
    "meter",
    "nav",
    "ol",
    "optgroup",
    "option",
    "output",
    "p",
    "picture",
    "pre",
    "progress",
    "q",
    "rp",
    "rt",
    "ruby",
    "s",
    "samp",
    "search",
    "section",
    "select",
    "small",
    "span",
    "strong",
    "sub",
    "summary",
    "sup",
    "table",
    "tbody",
    "td",
    "template",
    "textarea",
    "tfoot",
    "th",
    "thead",
    "time",
    "tr",
    "track",
    "u",
    "ul",
    "var",
    "video",
    "wbr",
];

impl Sanitizer {
    fn none() -> Self {
        Self {
            enabled: false,
            default_safe: false,
            allow_elements: None,
            remove_elements: HashSet::new(),
            replace_elements: HashSet::new(),
            allow_attributes: None,
            remove_attributes: HashSet::new(),
            element_rules: HashMap::new(),
            allow_comments: true,
        }
    }

    fn default_safe() -> Self {
        let mut allow = HashSet::new();
        for name in SAFE_ELEMENTS {
            allow.insert((HTML_NS.to_owned(), (*name).to_owned()));
        }
        for name in [
            "svg",
            "g",
            "defs",
            "desc",
            "title",
            "symbol",
            "use",
            "path",
            "rect",
            "circle",
            "ellipse",
            "line",
            "polyline",
            "polygon",
            "text",
            "tspan",
            "foreignObject",
            "marker",
            "linearGradient",
            "radialGradient",
            "stop",
            "clipPath",
            "mask",
            "pattern",
        ] {
            allow.insert((SVG_NS.to_owned(), name.to_ascii_lowercase()));
        }
        for name in [
            "math",
            "mi",
            "mo",
            "mn",
            "ms",
            "mtext",
            "mspace",
            "mrow",
            "msup",
            "msub",
            "msubsup",
            "mfrac",
            "msqrt",
            "mroot",
            "mtable",
            "mtr",
            "mtd",
            "semantics",
            "annotation",
        ] {
            allow.insert((MATHML_NS.to_owned(), name.to_ascii_lowercase()));
        }
        Self {
            enabled: true,
            default_safe: true,
            allow_elements: Some(allow),
            remove_elements: HashSet::new(),
            replace_elements: HashSet::new(),
            allow_attributes: None,
            remove_attributes: HashSet::new(),
            element_rules: HashMap::new(),
            allow_comments: true,
        }
    }

    fn element_action(&self, ns: &str, name: &str) -> ElementAction {
        if !self.enabled {
            return ElementAction::Allow;
        }
        let key = (namespace_key(ns), name.to_ascii_lowercase());
        if self.remove_elements.contains(&key) {
            return ElementAction::Remove;
        }
        if self.replace_elements.contains(&key) {
            return ElementAction::Replace;
        }
        if let Some(allow) = &self.allow_elements
            && !allow.contains(&key)
        {
            return ElementAction::Remove;
        }
        ElementAction::Allow
    }

    fn attribute_allowed(&self, ns: &str, element: &str, attribute: &str) -> bool {
        if !self.enabled {
            return true;
        }
        let name = attribute.to_ascii_lowercase();
        let key = (namespace_key(ns), element.to_ascii_lowercase());
        if self.remove_attributes.contains(&name) {
            return false;
        }
        if self.default_safe {
            if name.starts_with("on") {
                return false;
            }
            if name == "shadowrootmode"
                || name == "shadowrootdelegatesfocus"
                || name == "shadowrootclonable"
                || name == "shadowrootserializable"
            {
                return false;
            }
        }
        if let Some(rules) = self.element_rules.get(&key) {
            if rules.remove_attributes.contains(&name) {
                return false;
            }
            if let Some(allow) = &rules.attributes
                && !allow.contains(&name)
            {
                return false;
            }
            return true;
        }
        if let Some(allow) = &self.allow_attributes {
            return allow.contains(&name);
        }
        true
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ElementAction {
    Allow,
    Remove,
    Replace,
}

fn namespace_key(ns: &str) -> String {
    if ns == SVG_NS || ns == MATHML_NS || ns == HTML_NS {
        ns.to_owned()
    } else if ns.is_empty() {
        HTML_NS.to_owned()
    } else {
        ns.to_owned()
    }
}

fn element_ns_uri(ns: ParserNamespace) -> &'static str {
    match ns {
        ParserNamespace::Html => HTML_NS,
        ParserNamespace::Svg => SVG_NS,
        ParserNamespace::MathMl => MATHML_NS,
    }
}

fn parser_namespace(ns: Namespace) -> ParserNamespace {
    match ns {
        Namespace::Html => ParserNamespace::Html,
        Namespace::Svg => ParserNamespace::Svg,
        Namespace::MathMl => ParserNamespace::MathMl,
    }
}

fn dom_namespace(ns: ParserNamespace) -> Namespace {
    match ns {
        ParserNamespace::Html => Namespace::Html,
        ParserNamespace::Svg => Namespace::Svg,
        ParserNamespace::MathMl => Namespace::MathMl,
    }
}

fn read_string(
    scope: &mut PinScope<'_, '_>,
    value: Local<'_, Value>,
) -> Result<String, StreamError> {
    if value.is_symbol() {
        return Err(StreamError::type_error(
            "Cannot convert a Symbol value to a string",
        ));
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(text) = value.to_string(&try_catch) else {
        let message = try_catch
            .exception()
            .map(|exception| exception.to_rust_string_lossy(&try_catch))
            .unwrap_or_else(|| "Cannot convert value to a string".to_owned());
        return Err(StreamError::type_error(&message));
    };
    if try_catch.has_caught() {
        return Err(StreamError::type_error("Cannot convert value to a string"));
    }
    Ok(text.to_rust_string_lossy(&try_catch))
}

fn read_array<'s>(
    scope: &mut PinScope<'s, '_>,
    value: Local<'s, Value>,
    name: &str,
) -> Result<Vec<Local<'s, Value>>, StreamError> {
    let Ok(array) = Local::<Array>::try_from(value) else {
        return Err(StreamError::type_error(&format!(
            "Sanitizer {name} must be a sequence"
        )));
    };
    let mut out = Vec::new();
    for index in 0..array.length() {
        if let Some(item) = array.get_index(scope, index) {
            out.push(item);
        }
    }
    Ok(out)
}

fn parse_element_entry<'s>(
    scope: &mut PinScope<'s, '_>,
    value: Local<'s, Value>,
    name: &str,
) -> Result<((String, String), Option<ElementRules>), StreamError> {
    if value.is_string() {
        let name = read_string(scope, value)?;
        return Ok(((HTML_NS.to_owned(), name.to_ascii_lowercase()), None));
    }
    let Some(object) = value.to_object(scope) else {
        return Err(StreamError::type_error(
            "Sanitizer element must be a string or object",
        ));
    };
    let Some(name_key) = string(scope, "name") else {
        return Err(StreamError::type_error("Sanitizer element name is missing"));
    };
    let Some(name_value) = object.get(scope, name_key.into()) else {
        return Err(StreamError::type_error("Sanitizer element name is missing"));
    };
    let local = read_string(scope, name_value)?;
    let mut ns = HTML_NS.to_owned();
    if let Some(ns_key) = string(scope, "namespace") {
        if let Some(ns_value) = object.get(scope, ns_key.into())
            && !ns_value.is_null_or_undefined()
        {
            let uri = read_string(scope, ns_value)?;
            if !uri.is_empty() {
                ns = uri;
            }
        }
    }
    let mut rules = ElementRules::default();
    let mut has_rules = false;
    if let Some(attr_key) = string(scope, "attributes") {
        if let Some(value) = object.get(scope, attr_key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "attributes")?;
            let mut set = HashSet::new();
            for item in items {
                let text = read_string(scope, item)?;
                set.insert(text.to_ascii_lowercase());
            }
            rules.attributes = Some(set);
            has_rules = true;
        }
    }
    if let Some(attr_key) = string(scope, "removeAttributes") {
        if let Some(value) = object.get(scope, attr_key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeAttributes")?;
            for item in items {
                let text = read_string(scope, item)?;
                rules.remove_attributes.insert(text.to_ascii_lowercase());
            }
            has_rules = true;
        }
    }
    let _ = name;
    Ok((
        (namespace_key(&ns), local.to_ascii_lowercase()),
        has_rules.then_some(rules),
    ))
}

fn parse_string_set(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    key_name: &str,
) -> Result<Option<HashSet<String>>, StreamError> {
    let Some(key) = string(scope, key_name) else {
        return Ok(None);
    };
    let Some(value) = object.get(scope, key.into()) else {
        return Ok(None);
    };
    if value.is_null_or_undefined() {
        return Ok(None);
    }
    let items = read_array(scope, value, key_name)?;
    let mut set = HashSet::new();
    for item in items {
        let text = read_string(scope, item)?;
        set.insert(text.to_ascii_lowercase());
    }
    Ok(Some(set))
}

fn parse_sanitizer_config(
    scope: &mut PinScope<'_, '_>,
    config: Local<'_, Value>,
) -> Result<Sanitizer, StreamError> {
    let Some(object) = config.to_object(scope) else {
        return Err(StreamError::type_error(
            "Sanitizer configuration must be an object",
        ));
    };
    let mut sanitizer = Sanitizer {
        enabled: true,
        default_safe: false,
        allow_elements: None,
        remove_elements: HashSet::new(),
        replace_elements: HashSet::new(),
        allow_attributes: None,
        remove_attributes: HashSet::new(),
        element_rules: HashMap::new(),
        allow_comments: true,
    };
    let mut named_elements: HashSet<(String, String)> = HashSet::new();
    if let Some(key) = string(scope, "elements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "elements")?;
            let mut allow = HashSet::new();
            for item in items {
                let (name, rules) = parse_element_entry(scope, item, "elements")?;
                if let Some(rules) = rules {
                    sanitizer.element_rules.insert(name.clone(), rules);
                }
                named_elements.insert(name.clone());
                allow.insert(name);
            }
            sanitizer.allow_elements = Some(allow);
        }
    }
    if let Some(key) = string(scope, "removeElements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeElements")?;
            for item in items {
                let (name, _) = parse_element_entry(scope, item, "removeElements")?;
                sanitizer.remove_elements.insert(name);
            }
        }
    }
    if let Some(key) = string(scope, "replaceWithChildrenElements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "replaceWithChildrenElements")?;
            for item in items {
                let (name, _) = parse_element_entry(scope, item, "replaceWithChildrenElements")?;
                sanitizer.replace_elements.insert(name);
            }
        }
    }
    if let Some(key) = string(scope, "attributes") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "attributes")?;
            let mut allow = HashSet::new();
            for item in items {
                let text = read_string(scope, item)?;
                allow.insert(text.to_ascii_lowercase());
            }
            sanitizer.allow_attributes = Some(allow);
        }
    }
    if let Some(key) = string(scope, "removeAttributes") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeAttributes")?;
            for item in items {
                let text = read_string(scope, item)?;
                sanitizer
                    .remove_attributes
                    .insert(text.to_ascii_lowercase());
            }
        }
    }
    if let Some(key) = string(scope, "comments") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            sanitizer.allow_comments = value.boolean_value(scope);
        }
    }
    // An element cannot be both allowed and removed.
    for element in &named_elements {
        if sanitizer.remove_elements.contains(element) {
            return Err(StreamError::type_error(
                "Sanitizer configuration has conflicting element rules",
            ));
        }
    }
    let _ = parse_string_set;
    Ok(sanitizer)
}

fn parse_sanitizer_option(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
) -> Result<Sanitizer, StreamError> {
    let mut sanitizer = parse_sanitizer_option_inner(scope, options, safe)?;
    if safe {
        sanitizer.enabled = true;
        for ns in [HTML_NS, SVG_NS, MATHML_NS] {
            sanitizer
                .remove_elements
                .insert((ns.to_owned(), "script".to_owned()));
        }
    }
    Ok(sanitizer)
}

fn parse_sanitizer_option_inner(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
) -> Result<Sanitizer, StreamError> {
    let Ok(options_object) = Local::<Object>::try_from(options) else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    let Some(key) = string(scope, "sanitizer") else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    let Some(value) = options_object.get(scope, key.into()) else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    if value.is_undefined() || value.is_null() {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    }
    if value.is_string() {
        let text = read_string(scope, value)?;
        if text == "default" {
            return Ok(Sanitizer::default_safe());
        }
        return Err(StreamError::type_error(
            "Sanitizer string must be 'default'",
        ));
    }
    if let Some(object) = value.to_object(scope) {
        if let Some(config_key) = string(scope, "__zipSanitizerConfig")
            && let Some(config) = object.get(scope, config_key.into())
            && !config.is_undefined()
        {
            return parse_sanitizer_config(scope, config);
        }
    }
    parse_sanitizer_config(scope, value)
}

// -------------------------------------------------------------------- sink --

#[derive(Default)]
struct NodeMeta {
    name: String,
    namespace: Option<ParserNamespace>,
    attrs: Vec<(Option<String>, String, String)>,
    text: String,
    is_contents: bool,
    is_doctype: bool,
}

#[derive(Clone)]
enum SinkEvent {
    ChildList {
        parent: NodeId,
        added: Vec<NodeId>,
        removed: Vec<NodeId>,
        previous: Option<NodeId>,
        next: Option<NodeId>,
    },
    CharData {
        node: NodeId,
        old: String,
    },
    Inserted {
        node: NodeId,
        connected: bool,
    },
    Removed {
        node: NodeId,
        was_connected: bool,
    },
}

struct TemplatePatch {
    target: NodeId,
    start: NodeId,
    end: Option<NodeId>,
    contents: Option<NodeId>,
}

struct HtmlStreamSink {
    handle: u32,
    target: NodeId,
    reference: Option<NodeId>,
    context_alias: Option<NodeId>,
    inert_target: bool,
    target_connected: bool,
    run_scripts: bool,
    sanitizer: Sanitizer,
    meta: HashMap<NodeId, NodeMeta>,
    scratch: Option<NodeId>,
    pending_text: String,
    pending_parent: Option<NodeId>,
    hoisted: HashMap<NodeId, Option<(NodeId, Option<NodeId>)>>,
    blocked: HashSet<NodeId>,
    live: HashSet<NodeId>,
    ever_live: HashSet<NodeId>,
    last_parent: HashMap<NodeId, NodeId>,
    styles: Vec<NodeId>,
    events: Vec<SinkEvent>,
    dsd_templates: Vec<NodeId>,
    redirects: HashMap<NodeId, (NodeId, Option<NodeId>)>,
    template_patches: HashMap<NodeId, TemplatePatch>,
    pending_patches: HashMap<NodeId, TemplatePatch>,
    shadow_hosts: HashMap<NodeId, NodeId>,
    deferred_upgrades: Vec<NodeId>,
    halted: bool,
}

impl HtmlStreamSink {
    fn new(
        target: NodeId,
        inert_target: bool,
        target_connected: bool,
        run_scripts: bool,
        sanitizer: Sanitizer,
    ) -> Self {
        Self {
            handle: 0,
            target,
            reference: None,
            context_alias: None,
            inert_target,
            target_connected,
            run_scripts,
            sanitizer,
            meta: HashMap::new(),
            scratch: None,
            pending_text: String::new(),
            pending_parent: None,
            hoisted: HashMap::new(),
            blocked: HashSet::new(),
            live: HashSet::new(),
            ever_live: HashSet::new(),
            last_parent: HashMap::new(),
            styles: Vec::new(),
            events: Vec::new(),
            dsd_templates: Vec::new(),
            redirects: HashMap::new(),
            template_patches: HashMap::new(),
            pending_patches: HashMap::new(),
            shadow_hosts: HashMap::new(),
            deferred_upgrades: Vec::new(),
            halted: false,
        }
    }

    fn take_declarative_templates(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.dsd_templates)
    }

    fn add_declarative_redirects(&mut self, entries: Vec<(NodeId, NodeId, NodeId)>) {
        for (contents, root, host) in entries {
            self.redirects.insert(contents, (root, None));
            self.shadow_hosts.insert(root, host);
        }
    }

    fn take_deferred_upgrades(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.deferred_upgrades)
    }

    fn deferred_upgrades(&self) -> Vec<NodeId> {
        self.deferred_upgrades.clone()
    }

    fn meta_namespace(&self, node: NodeId) -> Option<ParserNamespace> {
        if let Some(meta) = self.meta.get(&node) {
            return meta.namespace;
        }
        with_session_mut(|session| {
            session.document.node(node).and_then(|node| {
                node.data()
                    .as_element()
                    .map(|el| parser_namespace(el.namespace()))
            })
        })
        .flatten()
    }

    fn meta_name(&self, node: NodeId) -> Option<String> {
        if let Some(meta) = self.meta.get(&node) {
            if !meta.name.is_empty() {
                return Some(meta.name.clone());
            }
        }
        None
    }

    fn element_name_for(&self, node: NodeId) -> String {
        if let Some(name) = self.meta_name(node) {
            return name;
        }
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.data().as_element().map(|el| el.name().to_owned()))
        })
        .flatten()
        .unwrap_or_default()
    }

    fn reference_valid(&self, document: &Document) -> bool {
        let Some(reference) = self.reference else {
            return true;
        };
        document
            .node(reference)
            .and_then(|node| node.parent())
            .is_some_and(|parent| parent == self.target)
    }

    fn location_checks_stream_reference(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        live_parent == self.target
            && self.reference.is_some()
            && (!parent_hoisted || live_ref == self.reference)
    }

    fn insertion_failure_halts(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        if live_parent != self.target {
            return false;
        }
        !parent_hoisted || (self.reference.is_some() && live_ref == self.reference)
    }

    fn ensure_scratch(&mut self) -> NodeId {
        if let Some(scratch) = self.scratch {
            return scratch;
        }
        let scratch =
            with_session_mut(|session| session.document.create_fragment()).unwrap_or(self.target);
        self.scratch = Some(scratch);
        scratch
    }

    fn is_inert_parent(&self, parent: NodeId) -> bool {
        if self.inert_target && parent == self.target {
            return true;
        }
        with_session_mut(|session| {
            let mut current = parent;
            loop {
                let Some(node) = session.document.node(current) else {
                    return false;
                };
                if matches!(node.data(), NodeData::TemplateContents) {
                    if let Some(grand) = node.parent()
                        && let Some(grand_node) = session.document.node(grand)
                        && let Some(element) = grand_node.data().as_element()
                        && element.namespace() == Namespace::Html
                        && element.name() == "template"
                    {
                        return true;
                    }
                    return false;
                }
                match node.parent() {
                    Some(next_node) => current = next_node,
                    None => return false,
                }
            }
        })
        .unwrap_or(false)
    }

    /// Resolves where an insertion into `parent` lands in the live tree.
    /// Returns `None` when the parent is dropped or hoisted without children.
    fn live_location(
        &self,
        document: &Document,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        let parent = if self.context_alias == Some(parent) {
            self.target
        } else {
            parent
        };
        if let Some(&(target, reference)) = self.redirects.get(&parent) {
            let reference = reference.filter(|reference| {
                document
                    .node(*reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == target)
            });
            return Some((target, reference));
        }
        if self.blocked.contains(&parent) {
            return None;
        }
        if let Some(location) = self.hoisted.get(&parent) {
            return *location;
        }
        if parent == self.target {
            if let Some(reference) = explicit {
                return Some((self.target, Some(reference)));
            }
            return Some((self.target, self.reference));
        }
        if explicit.is_some() {
            Some((parent, explicit))
        } else {
            // A nested parent may itself be detached (a template content), but
            // that is a valid live insertion location.
            let _ = document;
            Some((parent, None))
        }
    }

    fn connected_location(&self, parent: NodeId) -> bool {
        if !self.target_connected {
            return false;
        }
        if parent == self.target {
            return true;
        }
        if self.is_inert_parent(parent) {
            return false;
        }
        with_session_mut(|session| {
            let mut current = Some(parent);
            while let Some(node) = current {
                if node == self.target {
                    return true;
                }
                if let Some(&host) = self.shadow_hosts.get(&node) {
                    current = Some(host);
                    continue;
                }
                current = session.document.node(node).and_then(|node| node.parent());
            }
            false
        })
        .unwrap_or(false)
    }

    fn insert_live_node(
        &mut self,
        child: NodeId,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        let mut event_info = None;
        let mut inserted = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == live_parent);
                if !valid {
                    return;
                }
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => children
                    .iter()
                    .position(|&item| item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| children.get(index).copied()),
                None => children.last().copied(),
            };
            let next = live_ref;
            let parent_is_document = document
                .node(live_parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document));
            if parent_is_document
                && document
                    .node(child)
                    .is_some_and(|node| node.data().as_element().is_some())
                && document.node(live_parent).is_some_and(|node| {
                    node.children().iter().any(|&item| {
                        document
                            .node(item)
                            .is_some_and(|child| child.data().as_element().is_some())
                    })
                })
            {
                return;
            }
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, child, Some(reference)),
                None => document.append_child(live_parent, child),
            };
            if result.is_ok() {
                inserted = true;
                event_info = Some((previous, next));
            }
        });
        if inserted {
            self.live.insert(child);
            self.ever_live.insert(child);
            self.last_parent.remove(&child);
            if let Some((previous, next)) = event_info {
                self.events.push(SinkEvent::ChildList {
                    parent: live_parent,
                    added: vec![child],
                    removed: Vec::new(),
                    previous,
                    next,
                });
                if !self.is_inert_parent(live_parent) {
                    let connected = self.connected_location(live_parent);
                    self.events.push(SinkEvent::Inserted {
                        node: child,
                        connected,
                    });
                }
            }
        }
        inserted
    }

    fn handle_element_insert(
        &mut self,
        parent: NodeId,
        child: NodeId,
        explicit: Option<NodeId>,
    ) -> bool {
        if self.halted {
            with_session_mut(|session| {
                let _ = session
                    .document
                    .append_child(self.ensure_scratch_inner(), child);
            });
            return true;
        }
        let (namespace, name) = {
            let ns = self.meta_namespace(child).unwrap_or(ParserNamespace::Html);
            let name = self.element_name_for(child);
            (ns, name)
        };
        let ns_uri = element_ns_uri(namespace).to_owned();
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let parent_live = self.live_location_with_session(parent, explicit);
        let location = match parent_live {
            Some(location) => location,
            None => {
                // Parent is dropped or transparent: attach the node to the
                // dropped subtree or to scratch so the parser keeps its links.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                return true;
            }
        };
        let action = self.sanitizer.element_action(&ns_uri, &name);
        // Validate the stream insertion point before the sanitizer drops a
        // node: a displaced reference still errors the stream.
        if self.location_checks_stream_reference(parent_hoisted, location.0, location.1) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                if self.ever_live.contains(&child)
                    && let Some(previous) = self.last_parent.remove(&child)
                {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(previous, child);
                    });
                    // Undo the queued removal of the existing node, because the
                    // failed move leaves it where it was.
                    let mut index = self.events.len();
                    while index > 0 {
                        index -= 1;
                        let keep = match &self.events[index] {
                            SinkEvent::Removed { node, .. } => *node != child,
                            SinkEvent::ChildList {
                                parent,
                                removed,
                                added,
                                ..
                            } => {
                                !(*parent == previous
                                    && removed.contains(&child)
                                    && added.is_empty())
                            }
                            _ => true,
                        };
                        if !keep {
                            self.events.remove(index);
                        }
                    }
                    self.live.insert(child);
                    return false;
                }
                return true;
            }
        }
        match action {
            ElementAction::Remove => {
                // Attach to scratch or to a dropped parent; never to the live
                // tree, so no custom element or resource starts.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                true
            }
            ElementAction::Replace => {
                let is_template = namespace == ParserNamespace::Html && name == "template";
                let loc = if is_template { None } else { Some(location) };
                self.hoisted.insert(child, loc);
                if loc.is_none() {
                    self.blocked.insert(child);
                }
                let scratch = self.ensure_scratch();
                with_session_mut(|session| {
                    let _ = session.document.append_child(scratch, child);
                });
                // Declarative shadow roots are not attached inside a replaced
                // ancestor; the template stays a plain template.
                true
            }
            ElementAction::Allow => {
                let mut is_dsd_candidate = false;
                let (live_parent, live_ref) = location;
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && self.try_prepare_template_patch(child, live_parent)
                {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                // A template element keeps its contents node attached even when
                // the template itself is hoisted or dropped.
                let inserted = self.insert_live_node(child, live_parent, live_ref);
                if !inserted {
                    if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                        self.halted = true;
                        return true;
                    }
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && parent != self.target
                    && !self.inert_target
                {
                    is_dsd_candidate = true;
                }
                if is_dsd_candidate {
                    self.dsd_templates.push(child);
                    self.deferred_upgrades.push(child);
                }
                true
            }
        }
    }

    fn live_location_with_session(
        &self,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        with_session_mut(|session| self.live_location(&session.document, parent, explicit))
            .flatten()
    }

    fn ensure_scratch_inner(&mut self) -> NodeId {
        self.ensure_scratch()
    }

    fn flush_pending_text(&mut self) {
        if self.pending_text.is_empty() {
            self.pending_parent = None;
            return;
        }
        let text = std::mem::take(&mut self.pending_text);
        let Some(parent) = self.pending_parent.take() else {
            return;
        };
        if self.halted {
            return;
        }
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let location = self.live_location_with_session(parent, None);
        let Some((live_parent, live_ref)) = location else {
            if self.blocked.contains(&parent) {
                return;
            }
            return;
        };
        if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                return;
            }
        }
        if self.blocked.contains(&live_parent) {
            return;
        }
        let mut merged = None;
        let mut inserted = None;
        let mut failed = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|value| value == live_parent);
                if !valid {
                    failed = true;
                    return;
                }
            }
            if self.blocked.contains(&live_parent) {
                return;
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => {
                    let Some(index) = children.iter().position(|&item| item == reference) else {
                        failed = true;
                        return;
                    };
                    index
                        .checked_sub(1)
                        .and_then(|index| children.get(index).copied())
                }
                None => children.last().copied(),
            };
            let previous_text = previous.and_then(|id| {
                document
                    .node(id)
                    .and_then(|node| node.data().as_text().map(|old| (id, old.to_owned())))
            });
            if let Some((node, old)) = previous_text {
                let combined = format!("{old}{text}");
                if document.set_character_data(node, &combined).is_ok() {
                    merged = Some((node, old));
                    return;
                }
            }
            let node = document.create_text(&text);
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, node, Some(reference)),
                None => document.append_child(live_parent, node),
            };
            if result.is_ok() {
                inserted = Some((node, previous, live_ref));
            } else {
                failed = true;
            }
        });
        if failed {
            if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                self.halted = true;
            }
            return;
        }
        if let Some((node, old)) = merged {
            self.events.push(SinkEvent::CharData { node, old });
            return;
        }
        if let Some((node, previous, next)) = inserted {
            self.live.insert(node);
            self.ever_live.insert(node);
            self.events.push(SinkEvent::ChildList {
                parent: live_parent,
                added: vec![node],
                removed: Vec::new(),
                previous,
                next,
            });
        }
    }

    fn take_events(&mut self) -> Vec<SinkEvent> {
        std::mem::take(&mut self.events)
    }

    fn abort_requested(&self) -> bool {
        self.stream_halted() || ABORT_FLAGS.with(|cell| cell.borrow().contains(&self.handle))
    }

    fn try_prepare_template_patch(&mut self, template: NodeId, live_parent: NodeId) -> bool {
        if !self.sanitizer.attribute_allowed(HTML_NS, "template", "for") {
            return false;
        }
        let marker_name = self.meta.get(&template).and_then(|meta| {
            meta.attrs
                .iter()
                .find(|(_, name, _)| name.eq_ignore_ascii_case("for"))
                .map(|(_, _, value)| value.clone())
        });
        let Some(marker_name) = marker_name.filter(|name| !name.is_empty()) else {
            return false;
        };
        let scope = live_parent;
        let Some((start, target, end)) = with_session_mut(|session| {
            find_template_markers(&session.document, scope, &marker_name)
        })
        .flatten() else {
            return false;
        };
        if end != Some(start) {
            let children = self.children(target);
            let mut after_start = false;
            for child in children {
                if child == start {
                    after_start = true;
                    continue;
                }
                if !after_start {
                    continue;
                }
                if Some(child) == end {
                    break;
                }
                self.remove_live_node(target, child);
            }
        }
        self.pending_patches.insert(
            template,
            TemplatePatch {
                target,
                start,
                end,
                contents: None,
            },
        );
        self.deferred_upgrades.push(template);
        true
    }

    fn finish_open_templates(&mut self) {
        let mut templates: Vec<NodeId> = self.template_patches.keys().copied().collect();
        templates.extend(self.pending_patches.keys().copied());
        for template in templates {
            self.finish_template(template);
        }
    }

    fn finish_template(&mut self, template: NodeId) {
        self.flush_pending_text();
        let patch = self
            .template_patches
            .remove(&template)
            .or_else(|| self.pending_patches.remove(&template));
        let Some(patch) = patch else {
            return;
        };
        if let Some(contents) = patch.contents {
            self.redirects.remove(&contents);
        }
        if self.abort_requested() {
            return;
        }
        let parent_of = |node: NodeId| -> Option<NodeId> {
            with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
                .flatten()
        };
        if let Some(parent) = parent_of(patch.start) {
            self.remove_live_node(parent, patch.start);
        }
        if let Some(end) = patch.end
            && end != patch.start
            && let Some(parent) = parent_of(end)
        {
            self.remove_live_node(parent, end);
        }
    }

    fn remove_live_node(&mut self, parent: NodeId, child: NodeId) -> bool {
        let was_live = self.live.contains(&child);
        let was_connected = was_live && self.connected_location(parent);
        let mut removed = false;
        let mut previous = None;
        let mut next = None;
        with_session_mut(|session| {
            let document = &mut session.document;
            if document.node(child).and_then(|node| node.parent()) != Some(parent) {
                return;
            }
            let children = document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            if let Some(index) = children.iter().position(|&item| item == child) {
                previous = index
                    .checked_sub(1)
                    .and_then(|value| children.get(value).copied());
                next = children.get(index + 1).copied();
            }
            if document.remove_child(parent, child).is_ok() {
                removed = true;
            }
        });
        if !removed {
            return false;
        }
        if was_live {
            self.last_parent.insert(child, parent);
        }
        self.live.remove(&child);
        self.events.push(SinkEvent::ChildList {
            parent,
            added: Vec::new(),
            removed: vec![child],
            previous,
            next,
        });
        if was_live && !self.is_inert_parent(parent) {
            self.events.push(SinkEvent::Removed {
                node: child,
                was_connected,
            });
        }
        true
    }

    fn append_live_text(&mut self, parent: NodeId, text: &str) {
        if text.is_empty() {
            return;
        }
        if self.pending_parent != Some(parent) {
            self.flush_pending_text();
        }
        if self.pending_parent.is_none() {
            self.pending_parent = Some(parent);
        }
        self.pending_text.push_str(text);
    }

    fn append_physically(&mut self, parent: NodeId, child: NodeId) -> bool {
        with_session_mut(|session| session.document.append_child(parent, child).is_ok())
            .unwrap_or(false)
    }
}

impl TreeSink for HtmlStreamSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        with_session_mut(|session| session.document.root()).unwrap_or(self.target)
    }

    fn create_element(&mut self, namespace: ParserNamespace, name: &str) -> Self::Node {
        let node = with_session_mut(|session| {
            session
                .document
                .create_element_in(dom_namespace(namespace), name)
        })
        .unwrap_or(self.target);
        let stored_name = if namespace == ParserNamespace::Html {
            name.to_ascii_lowercase()
        } else {
            name.to_owned()
        };
        if namespace == ParserNamespace::Html && stored_name == "style" {
            self.styles.push(node);
        }
        self.meta.insert(
            node,
            NodeMeta {
                name: stored_name,
                namespace: Some(namespace),
                ..Default::default()
            },
        );
        node
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        let node =
            with_session_mut(|session| session.document.create_text(text)).unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                text: text.to_owned(),
                ..Default::default()
            },
        );
        node
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_comment(text)).unwrap_or(self.target)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        let node = with_session_mut(|session| session.document.create_doctype(doctype))
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_doctype: true,
                ..Default::default()
            },
        );
        node
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_processing_instruction(target, data))
            .unwrap_or(self.target)
    }

    fn create_contents(&mut self) -> Self::Node {
        let node = with_session_mut(|session| session.document.create_template_contents())
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_contents: true,
                ..Default::default()
            },
        );
        node
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        // Template contents belong to their template element in the store,
        // whatever happens to the element.
        if self.meta.get(&child).is_some_and(|meta| meta.is_contents) {
            if let Some(patch) = self.pending_patches.remove(&parent) {
                self.redirects.insert(child, (patch.target, patch.end));
                self.template_patches.insert(
                    parent,
                    TemplatePatch {
                        contents: Some(child),
                        ..patch
                    },
                );
            }
            return self.append_physically(parent, child);
        }
        self.flush_pending_text();
        let is_text = self
            .meta
            .get(&child)
            .is_some_and(|meta| meta.namespace.is_none() && meta.text != String::new())
            || with_session_mut(|session| {
                session
                    .document
                    .node(child)
                    .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
            })
            .unwrap_or(false);
        if is_text {
            self.flush_pending_text();
            if self.halted {
                return true;
            }
            let parent_hoisted = self.hoisted.contains_key(&parent);
            let Some((live_parent, live_ref)) = self.live_location_with_session(parent, None)
            else {
                return true;
            };
            if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                let valid = with_session_mut(|session| self.reference_valid(&session.document))
                    .unwrap_or(true);
                if !valid {
                    self.halted = true;
                    return true;
                }
            }
            if self.insert_live_node(child, live_parent, live_ref) {
                return true;
            }
            if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                self.halted = true;
            }
            return true;
        }
        if self.halted {
            if self.blocked.contains(&parent) {
                return self.append_physically(parent, child);
            }
            let scratch = self.ensure_scratch();
            let _ = self.append_physically(scratch, child);
            return true;
        }
        // Comments and doctypes have their own rules.
        let is_comment = with_session_mut(|session| {
            session
                .document
                .node(child)
                .is_some_and(|node| matches!(node.data(), NodeData::Comment(_)))
        })
        .unwrap_or(false);
        if is_comment {
            let allow = !self.sanitizer.enabled || self.sanitizer.allow_comments;
            if !allow {
                return true;
            }
            let parent_hoisted = self.hoisted.contains_key(&parent);
            if let Some((live_parent, live_ref)) = self.live_location_with_session(parent, None) {
                if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                    let valid = with_session_mut(|session| self.reference_valid(&session.document))
                        .unwrap_or(true);
                    if !valid {
                        self.halted = true;
                        return true;
                    }
                }
                if self.insert_live_node(child, live_parent, live_ref) {
                    return true;
                }
                if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                    self.halted = true;
                }
                return true;
            }
            return true;
        }
        self.handle_element_insert(parent, child, None)
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        if self.halted {
            return Some(parent);
        }
        // Text of a blocked/dropped subtree is dropped, but the parser gets a
        // valid handle. Text of a hoisted element goes to its hoisted location.
        self.append_live_text(parent, text);
        Some(parent)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        if self.meta.get(&child).is_some_and(|meta| meta.is_contents) {
            return self.append_physically(parent, child);
        }
        self.flush_pending_text();
        if self.halted {
            return true;
        }
        let is_text = with_session_mut(|session| {
            session
                .document
                .node(child)
                .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
        })
        .unwrap_or(false);
        if is_text {
            // A text node created by `create_text` for a fostered run.
            let parent_hoisted = self.hoisted.contains_key(&parent);
            if let Some((live_parent, live_ref)) =
                self.live_location_with_session(parent, reference)
            {
                if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                    let valid = with_session_mut(|session| self.reference_valid(&session.document))
                        .unwrap_or(true);
                    if !valid {
                        self.halted = true;
                        return true;
                    }
                }
                // Foster text: remove any existing text at that spot merged by
                // the parser's own rules; insert the node as-is.
                let inserted = self.insert_live_node(child, live_parent, live_ref);
                if inserted {
                    return true;
                }
                if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                    self.halted = true;
                }
                return true;
            }
            return true;
        }
        self.handle_element_insert(parent, child, reference)
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        self.flush_pending_text();
        let was_live = self.live.contains(&child);
        let was_connected = was_live && self.connected_location(parent);
        let mut removed = false;
        let mut previous = None;
        let mut next = None;
        with_session_mut(|session| {
            let document = &mut session.document;
            let current_parent = document.node(child).and_then(|node| node.parent());
            if current_parent != Some(parent) {
                return;
            }
            let children = document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            if let Some(index) = children.iter().position(|&item| item == child) {
                previous = index
                    .checked_sub(1)
                    .and_then(|value| children.get(value).copied());
                next = children.get(index + 1).copied();
            }
            if document.remove_child(parent, child).is_ok() {
                removed = true;
            }
        });
        if removed {
            if was_live {
                self.last_parent.insert(child, parent);
            }
            self.live.remove(&child);
            self.events.push(SinkEvent::ChildList {
                parent,
                added: Vec::new(),
                removed: vec![child],
                previous,
                next,
            });
            if was_live && !self.is_inert_parent(parent) {
                self.events.push(SinkEvent::Removed {
                    node: child,
                    was_connected,
                });
            }
            true
        } else {
            // A node that was never attached to its parser parent (dropped or
            // hoisted) is unlinked from scratch instead.
            with_session_mut(|session| {
                if session.document.remove_child(parent, child).is_ok() {
                    return true;
                }
                if let Some(scratch) = self.scratch
                    && session.document.remove_child(scratch, child).is_ok()
                {
                    return true;
                }
                false
            })
            .unwrap_or(false)
        }
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let meta = self.meta.entry(node).or_default();
        let mut replaced = false;
        for (existing_prefix, existing_name, existing_value) in &mut meta.attrs {
            if existing_name.eq_ignore_ascii_case(name) && existing_prefix.as_deref() == prefix {
                *existing_value = value.to_owned();
                replaced = true;
                break;
            }
        }
        if !replaced {
            meta.attrs
                .push((prefix.map(str::to_owned), name.to_owned(), value.to_owned()));
        }
        let namespace = self.meta_namespace(node).unwrap_or(ParserNamespace::Html);
        let element_name = self.element_name_for(node);
        let ns_uri = element_ns_uri(namespace);
        if !self
            .sanitizer
            .attribute_allowed(ns_uri, &element_name, name)
        {
            return true;
        }
        with_session_mut(|session| match prefix {
            Some(prefix) => session
                .document
                .set_attribute_with_prefix(node, prefix, name, value)
                .is_ok(),
            None => session
                .document
                .set_attribute_preserving_case(node, name, value)
                .is_ok(),
        })
        .unwrap_or(false)
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
            .flatten()
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
        })
        .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        if let Some(meta) = self.meta.get(&node)
            && !meta.name.is_empty()
        {
            return Some(meta.name.as_str());
        }
        None
    }

    fn element_namespace(&self, node: Self::Node) -> Option<ParserNamespace> {
        self.meta_namespace(node)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        let meta = self.meta.get(&node)?;
        meta.attrs
            .iter()
            .find(|(_, attr_name, _)| attr_name.eq_ignore_ascii_case(name))
            .map(|(_, _, value)| value.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(meta) = self.meta.get(&node) else {
            return Vec::new();
        };
        meta.attrs
            .iter()
            .map(|(prefix, name, value)| (prefix.as_deref(), name.as_str(), value.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        self.meta.get(&node).map(|meta| meta.text.as_str())
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_doctype)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().as_doctype().is_some())
            })
            .unwrap_or(false)
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_contents)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().is_template_contents())
            })
            .unwrap_or(false)
    }

    fn stream_halted(&self) -> bool {
        if self.halted {
            return true;
        }
        ASYNC_RUN_HANDLE.with(|cell| {
            cell.borrow().is_some_and(|handle| {
                handle == self.handle && ABORT_FLAGS.with(|flags| flags.borrow().contains(&handle))
            })
        })
    }

    fn stream_checkpoint(&self) -> bool {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow() == Some(self.handle))
    }

    fn stream_finish_template(&mut self, template: Self::Node) {
        self.finish_template(template);
    }
}

// ------------------------------------------------------------------- state --

#[derive(Clone, Copy)]
struct ScriptTask {
    node: NodeId,
    blocking: bool,
}

struct StreamState {
    parser: FragmentStream<HtmlStreamSink>,
    handle: u32,
    safe: bool,
    run_scripts: bool,
    finished: bool,
    template_target: bool,
    intended_document: Option<NodeId>,
    queued_input: std::collections::VecDeque<String>,
    blocked: Option<u32>,
    tasks: HashMap<u32, ScriptTask>,
    next_task: u32,
    deferred: Vec<(NodeId, String)>,
    close_requested: bool,
    abort_requested: bool,
}

fn stream_state_take(handle: u32) -> Option<StreamState> {
    STREAMS.with(|cell| cell.borrow_mut().remove(&handle))
}

fn stream_state_put(state: StreamState) {
    STREAMS.with(|cell| {
        cell.borrow_mut().insert(state.handle, state);
    });
}

fn node_is_connected(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    if with_session_mut(|session| dom::is_connected(&session.document, node)).unwrap_or(false) {
        return true;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "isConnected")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return true;
    }
    // A shadow root is detached in the DOM arena; its host gives connection.
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipShadowHost")
        && let Some(hook) = global.get(scope, key.into())
        && hook.is_function()
    {
        let hook = hook.cast::<v8::Function>();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        if let Some(host) = hook.call(&try_catch, global.into(), &[object.into()])
            && !host.is_null_or_undefined()
            && let Some(host_object) = host.to_object(&try_catch)
            && let Some(host_node) = node_from_object(&try_catch, host_object)
        {
            return with_session_mut(|session| dom::is_connected(&session.document, host_node))
                .unwrap_or(false);
        }
    }
    false
}

fn target_is_connected(scope: &mut PinScope<'_, '_>, target: NodeId) -> bool {
    node_is_connected(scope, target)
}

fn option_flag(scope: &mut PinScope<'_, '_>, options: Local<'_, Value>, name: &str) -> bool {
    let Ok(object) = Local::<Object>::try_from(options) else {
        return false;
    };
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return false;
    };
    value.boolean_value(scope)
}

fn is_script_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.name().eq_ignore_ascii_case("script")
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
        })
}

fn is_html_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| element.namespace() == Namespace::Html && element.name() == "html")
}

fn is_plain_document_fragment(
    scope: &mut PinScope<'_, '_>,
    document: &Document,
    node: NodeId,
) -> bool {
    let is_fragment = document
        .node(node)
        .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
    if !is_fragment {
        return false;
    }
    // Template contents have a template parent in the store; a shadow root
    // has the hidden flag on its wrapper.
    if document
        .node(node)
        .and_then(|node| node.parent())
        .is_some_and(|parent| {
            document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
        })
    {
        return false;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "__zipShadowRoot")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return false;
    }
    true
}

fn template_content(document: &Document, node: NodeId) -> Option<NodeId> {
    let element = document.node(node)?.data().as_element()?;
    if element.namespace() != Namespace::Html || element.name() != "template" {
        return None;
    }
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents))
        })
}

/// Reads one pseudo-attribute from the data of a processing instruction.
fn processing_instruction_attribute(data: &str, wanted: &str) -> Option<String> {
    let mut rest = data.trim_start();
    while !rest.is_empty() {
        let name_end = rest
            .find(|character: char| character.is_whitespace() || character == '=')
            .unwrap_or(rest.len());
        if name_end == 0 {
            rest = rest[1..].trim_start();
            continue;
        }
        let name = &rest[..name_end];
        rest = rest[name_end..].trim_start();
        let Some(after_equals) = rest.strip_prefix('=') else {
            continue;
        };
        rest = after_equals.trim_start();
        let (value, remainder) = match rest.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                let after_quote = &rest[quote.len_utf8()..];
                match after_quote.find(quote) {
                    Some(end) => (
                        after_quote[..end].to_string(),
                        &after_quote[end + quote.len_utf8()..],
                    ),
                    None => (after_quote.to_string(), ""),
                }
            }
            Some(_) => {
                let end = rest
                    .find(|character: char| character.is_whitespace())
                    .unwrap_or(rest.len());
                (rest[..end].to_string(), &rest[end..])
            }
            None => {
                if name.eq_ignore_ascii_case(wanted) {
                    return Some(String::new());
                }
                break;
            }
        };
        if name.eq_ignore_ascii_case(wanted) {
            return Some(value);
        }
        rest = remainder.trim_start();
    }
    None
}

/// Finds the first content patching markers below `scope` for `marker_name`.
///
/// Returns the start marker, its parent, and the matching end marker.
fn find_template_markers(
    document: &Document,
    scope: NodeId,
    marker_name: &str,
) -> Option<(NodeId, NodeId, Option<NodeId>)> {
    let mut stack = document
        .node(scope)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(data) = document.node(node).map(|current| current.data()) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = data {
            let name = processing_instruction_attribute(instruction.data(), "name");
            if instruction.target() == "marker" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                return Some((node, target, Some(node)));
            }
            if instruction.target() == "start" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                let siblings = document
                    .node(target)
                    .map(|current| current.children().to_vec())
                    .unwrap_or_default();
                let mut level = 0usize;
                let mut after = false;
                let mut end = None;
                for sibling in siblings {
                    if sibling == node {
                        after = true;
                        continue;
                    }
                    if !after {
                        continue;
                    }
                    let Some(NodeData::ProcessingInstruction(instruction)) =
                        document.node(sibling).map(|current| current.data())
                    else {
                        continue;
                    };
                    if instruction.target() == "start" {
                        level += 1;
                    } else if instruction.target() == "end" {
                        if level == 0 {
                            end = Some(sibling);
                            break;
                        }
                        level -= 1;
                    }
                }
                return Some((node, target, end));
            }
        }
        if let Some(children) = document
            .node(node)
            .map(|current| current.children().to_vec())
        {
            for child in children.into_iter().rev() {
                stack.push(child);
            }
        }
    }
    None
}

fn scripting_enabled_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = super::realm::node_document_of(node) else {
        return true;
    };
    let document_object = node_object(scope, document);
    let Some(view_key) = string(scope, "defaultView") else {
        return true;
    };
    let Some(view_value) = document_object.get(scope, view_key.into()) else {
        return false;
    };
    if view_value.is_null_or_undefined() {
        return false;
    }
    let Some(view) = view_value.to_object(scope) else {
        return true;
    };
    let Some(frame_key) = string(scope, "frameElement") else {
        return true;
    };
    let Some(frame_value) = view.get(scope, frame_key.into()) else {
        return true;
    };
    if frame_value.is_null_or_undefined() {
        return true;
    }
    let Some(frame) = frame_value.to_object(scope) else {
        return true;
    };
    let Some(attribute_key) = string(scope, "getAttribute") else {
        return true;
    };
    let Some(attribute_fn) = frame
        .get(scope, attribute_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return true;
    };
    let Some(sandbox_key) = string(scope, "sandbox") else {
        return true;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(value) = attribute_fn.call(&try_catch, frame.into(), &[sandbox_key.into()]) else {
        return true;
    };
    if value.is_null_or_undefined() {
        return true;
    }
    let sandbox = value.to_rust_string_lossy(&try_catch);
    sandbox
        .split('\t')
        .flat_map(str::split_whitespace)
        .any(|token| token.eq_ignore_ascii_case("allow-scripts"))
}

fn quirks_mode_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = super::realm::node_document_of(node) else {
        return false;
    };
    let document_object = node_object(scope, document);
    let Some(key) = string(scope, "compatMode") else {
        return false;
    };
    document_object.get(scope, key.into()).is_some_and(|value| {
        !value.is_null_or_undefined() && value.to_rust_string_lossy(scope) == "BackCompat"
    })
}

fn element_name_and_ns(document: &Document, node: NodeId) -> Option<(String, ParserNamespace)> {
    let element = document.node(node)?.data().as_element()?;
    Some((
        element.name().to_owned(),
        parser_namespace(element.namespace()),
    ))
}

fn stream_create<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'s, Value>,
) {
    let value = arguments.get(0);
    let Some(object) = value.to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(receiver) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let options = arguments.get(2);
    let safe = !name.ends_with("Unsafe");
    let run_scripts = !safe && option_flag(scope, options, "runScripts");

    let is_shadow = object
        .get(
            scope,
            match string(scope, "__zipShadowRoot") {
                Some(key) => key.into(),
                None => {
                    return_undefined(scope, return_value);
                    return;
                }
            },
        )
        .is_some_and(|value| value.boolean_value(scope));

    let inside = matches!(
        name.as_str(),
        "streamHTML"
            | "streamHTMLUnsafe"
            | "streamAppendHTML"
            | "streamAppendHTMLUnsafe"
            | "streamPrependHTML"
            | "streamPrependHTMLUnsafe"
    );
    let replace_method = name.starts_with("streamReplaceWithHTML");
    let clear = name == "streamHTML" || name == "streamHTMLUnsafe";

    // Work out the structural parent and context. Hierarchy errors come before
    // script-context errors and sanitizer validation.
    let mut error: Option<StreamError> = None;
    let mut target = receiver;
    let mut context = receiver;
    let mut insertion_parent: Option<NodeId> = None;
    let mut reference: Option<NodeId> = None;
    let mut remove_receiver = false;
    let mut inert_target = false;
    let mut clear_target = None;

    let setup = with_session_mut(|session| {
        let document = &mut session.document;
        let receiver_kind_element = document
            .node(receiver)
            .and_then(|node| node.data().as_element())
            .is_some();
        if inside {
            if is_shadow {
                let host = {
                    let object = node_object(scope, receiver);
                    let Some(key) = string(scope, "host") else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_value) = object.get(scope, key.into()) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_object) = host_value.to_object(scope) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    node_from_object(scope, host_object)
                };
                let Some(host) = host else {
                    return Err(StreamError::dom(
                        "NotSupportedError",
                        "the shadow root has no host",
                    ));
                };
                target = receiver;
                context = host;
                if (name.starts_with("streamAppendHTML") || name.starts_with("streamPrependHTML"))
                    && is_html_element(document, host)
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot insert into the html element",
                    ));
                }
            } else {
                if !receiver_kind_element {
                    return Err(StreamError::type_error("target is not an element"));
                }
                let is_template = document
                    .node(receiver)
                    .and_then(|node| node.data().as_element())
                    .is_some_and(|element| {
                        element.namespace() == Namespace::Html && element.name() == "template"
                    });
                let contents = if is_template {
                    template_content(document, receiver).or_else(|| {
                        let fragment = document.create_template_contents();
                        document.append_child(receiver, fragment).ok()?;
                        Some(fragment)
                    })
                } else {
                    None
                };
                if let Some(contents) = contents {
                    target = contents;
                    context = receiver;
                    inert_target = true;
                } else {
                    target = receiver;
                    context = receiver;
                }
                let html = is_html_element(document, context);
                if html
                    && (name.starts_with("streamAppendHTML")
                        || name.starts_with("streamPrependHTML"))
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot append or prepend to the html element",
                    ));
                }
            }
            if clear {
                clear_target = Some(target);
            }
            if name.starts_with("streamPrependHTML") {
                reference = document
                    .node(target)
                    .and_then(|node| node.children().first().copied());
            }
        } else {
            // Sibling positions on an element or character data node.
            let parent = document.node(receiver).and_then(|node| node.parent());
            let Some(parent) = parent else {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the node has no parent",
                ));
            };
            if document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document))
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document",
                ));
            }
            if is_plain_document_fragment(scope, document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document fragment",
                ));
            }
            if is_html_element(document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is the html element",
                ));
            }
            if document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a template element",
                ));
            }
            target = parent;
            context = parent;
            let parent_is_contents = document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
            if parent_is_contents {
                let grandparent = document.node(parent).and_then(|node| node.parent());
                let template_parent = grandparent.is_some_and(|grandparent| {
                    document
                        .node(grandparent)
                        .and_then(|node| node.data().as_element())
                        .is_some_and(|element| {
                            element.namespace() == Namespace::Html && element.name() == "template"
                        })
                });
                if template_parent {
                    if let Some(grandparent) = grandparent {
                        context = grandparent;
                    }
                } else {
                    let object = node_object(scope, parent);
                    let is_shadow = string(scope, "__zipShadowRoot").is_some_and(|key| {
                        object
                            .get(scope, key.into())
                            .is_some_and(|value| value.boolean_value(scope))
                    });
                    if is_shadow
                        && let Some(key) = string(scope, "host")
                        && let Some(host_value) = object.get(scope, key.into())
                        && let Some(host_object) = host_value.to_object(scope)
                        && let Some(host) = node_from_object(scope, host_object)
                    {
                        context = host;
                    }
                }
            }
            insertion_parent = Some(parent);
            if name.starts_with("streamBeforeHTML") {
                reference = Some(receiver);
            } else if name.starts_with("streamAfterHTML") {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
            } else if replace_method {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
                remove_receiver = true;
            }
            // Keep the insertion target in `reference` when present; otherwise
            // appends go to the end of the parent.
        }
        let _ = insertion_parent;
        Ok(())
    })
    .unwrap_or_else(|| Err(StreamError::type_error("no open session")));
    if let Err(err) = setup {
        error = Some(err);
    }

    // Script context: a streaming setter whose parse context is an HTML or SVG
    // script element is not supported, and this is checked before the options.
    if error.is_none() {
        let script_context =
            with_session_mut(|session| is_script_element(&session.document, context))
                .unwrap_or(false);
        if script_context {
            error = Some(StreamError::dom(
                "NotSupportedError",
                "cannot stream into a script element",
            ));
        }
    }

    let sanitizer = if error.is_none() {
        match parse_sanitizer_option(scope, options, safe) {
            Ok(sanitizer) => sanitizer,
            Err(err) => {
                error = Some(err);
                Sanitizer::none()
            }
        }
    } else {
        Sanitizer::none()
    };

    if let Some(error) = error {
        return_error(scope, return_value, error);
        return;
    }

    let handle = NEXT_HANDLE.with(|cell| {
        let mut cell = cell.borrow_mut();
        let value = *cell;
        *cell = cell.wrapping_add(1).max(1);
        value
    });
    let connected = target_is_connected(scope, target);
    let mut sink = HtmlStreamSink::new(target, inert_target, connected, run_scripts, sanitizer);
    sink.handle = handle;
    sink.reference = reference;
    if context != target {
        sink.context_alias = Some(context);
    }
    let context_info = with_session_mut(|session| {
        let (name, namespace) = element_name_and_ns(&session.document, context)?;
        let contents = if namespace == ParserNamespace::Html && name == "template" {
            template_content(&session.document, context)
        } else {
            None
        };
        Some((name, namespace, contents))
    })
    .flatten();
    let Some((context_name, context_ns, contents)) = context_info else {
        return_error(
            scope,
            return_value,
            StreamError::type_error("invalid parse context"),
        );
        return;
    };
    let context_scripting = scripting_enabled_for_context(scope, context);
    let run_scripts = run_scripts && context_scripting;
    let parse_options = ParseOptions {
        scripting: context_scripting,
        quirks: quirks_mode_for_context(scope, context),
    };
    let parser = FragmentStream::new(
        sink,
        FragmentContext {
            namespace: context_ns,
            name: context_name,
            node: context,
            contents,
        },
        parse_options,
    );
    let template_target = inert_target;
    let intended_document = super::realm::node_document_of(target);
    stream_state_put(StreamState {
        parser,
        handle,
        safe,
        run_scripts,
        finished: false,
        template_target,
        intended_document,
        queued_input: std::collections::VecDeque::new(),
        blocked: None,
        tasks: HashMap::new(),
        next_task: 0,
        deferred: Vec::new(),
        close_requested: false,
        abort_requested: false,
    });

    let result = Object::new(scope);
    if let Some(key) = string(scope, "handle") {
        result.set(
            scope,
            key.into(),
            v8::Number::new(scope, handle as f64).into(),
        );
    }
    if let Some(key) = string(scope, "clear") {
        result.set(scope, key.into(), v8::Boolean::new(scope, clear).into());
    }
    if let Some(key) = string(scope, "clearTarget") {
        match clear_target {
            Some(node) => {
                let target_object = node_object(scope, node);
                result.set(scope, key.into(), target_object.into());
            }
            None => {
                result.set(scope, key.into(), v8::null(scope).into());
            }
        }
    }
    if let Some(key) = string(scope, "removeReceiver") {
        result.set(
            scope,
            key.into(),
            v8::Boolean::new(scope, remove_receiver).into(),
        );
    }
    return_value.set(result.into());
}

fn report_script_error(scope: &mut PinScope<'_, '_>, message: &str) {
    let Some(message_value) = string(scope, message) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipStreamReportError") {
        if let Some(value) = global.get(scope, key.into()) {
            if value.is_function() {
                let function = value.cast::<v8::Function>();
                let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                let try_catch = try_catch.init();
                let _ = function.call(&try_catch, global.into(), &[message_value.into()]);
                return;
            }
        }
    }
    let Some(key) = string(scope, "__zipHarness") else {
        return;
    };
    let Some(harness) = global.get(scope, key.into()) else {
        return;
    };
    let Some(object) = harness.to_object(scope) else {
        return;
    };
    let Some(key) = string(scope, "scriptError") else {
        return;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, harness, &[message_value.into()]);
}

fn parser_script_text(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    fallback: &str,
) -> Option<String> {
    let global = scope.get_current_context().global(scope);
    let function = string(scope, "__zipParserScriptText")
        .and_then(|key| global.get(scope, key.into()))
        .filter(|value| value.is_function());
    let Some(function) = function else {
        return Some(fallback.to_owned());
    };
    let wrapper = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[wrapper.into()]);
    if try_catch.has_caught() {
        return None;
    }
    let result = result?;
    if result.is_null() || result.is_undefined() {
        return None;
    }
    Some(result.to_rust_string_lossy(&try_catch))
}

fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[array.into()]);
}

fn call_nodes_hook_flag(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId], flag: bool) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(
        &try_catch,
        global.into(),
        &[array.into(), v8::Boolean::new(&try_catch, flag).into()],
    );
}

fn call_global(scope: &mut PinScope<'_, '_>, name: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[]);
}

fn update_style_pending(scope: &mut PinScope<'_, '_>, state: &StreamState, clear_all: bool) {
    let styles = state.parser.sink().styles.clone();
    if styles.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook_key) = string(scope, "__zipSetStylePending") else {
        return;
    };
    let Some(hook) = global
        .get(scope, hook_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let open: HashSet<NodeId> = if clear_all {
        HashSet::new()
    } else {
        state.parser.open_nodes().into_iter().collect()
    };
    for node in styles {
        let pending = open.contains(&node);
        let object = node_object(scope, node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(
            &try_catch,
            global.into(),
            &[object.into(), v8::Boolean::new(&try_catch, pending).into()],
        );
    }
}

fn drain_events(scope: &mut PinScope<'_, '_>, events: Vec<SinkEvent>, deferred: &[NodeId]) {
    if events.is_empty() {
        return;
    }
    let has_mutation = events.iter().any(|event| {
        matches!(
            event,
            SinkEvent::ChildList { .. } | SinkEvent::CharData { .. }
        )
    });
    if has_mutation {
        call_global(scope, "__zipBeginMutationBatch");
    }
    for event in events {
        match event {
            SinkEvent::ChildList {
                parent,
                added,
                removed,
                previous,
                next,
            } => {
                super::mutation::announce_child_list_exact(
                    scope, parent, &added, &removed, previous, next,
                );
            }
            SinkEvent::CharData { node, old } => {
                super::mutation::announce_character_data(scope, node, Some(&old));
            }
            SinkEvent::Inserted { node, connected } => {
                call_nodes_hook(scope, "__zipStreamNoteInserted", &[node]);
                if deferred.contains(&node) {
                    if connected {
                        call_nodes_hook(scope, "__zipImageConnected", &[node]);
                    }
                    continue;
                }
                call_nodes_hook(scope, "__zipCustomElementUpgrade", &[node]);
                call_nodes_hook_flag(scope, "__zipCustomElementConnected", &[node], connected);
                if connected {
                    call_nodes_hook(scope, "__zipImageConnected", &[node]);
                }
            }
            SinkEvent::Removed {
                node,
                was_connected,
            } => {
                if was_connected {
                    call_nodes_hook(scope, "__zipCustomElementDisconnectForced", &[node]);
                }
            }
        }
    }
    if has_mutation {
        call_global(scope, "__zipEndMutationBatch");
    }
}

fn attach_declarative_roots(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    templates: &[NodeId],
) {
    if templates.is_empty() {
        return;
    }
    call_nodes_hook(scope, "__zipAttachDeclarativeShadowRoots", templates);
    let Some(root_key) = string(scope, "__zipDeclarativeRoot") else {
        return;
    };
    let Some(host_key) = string(scope, "__zipDeclarativeHost") else {
        return;
    };
    let mut entries = Vec::new();
    for &template in templates {
        let object = node_object(scope, template);
        let root = object
            .get(scope, root_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|root| node_from_object(scope, root));
        let host = object
            .get(scope, host_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|host| node_from_object(scope, host));
        let (Some(root), Some(host)) = (root, host) else {
            continue;
        };
        let contents =
            with_session_mut(|session| template_content(&session.document, template)).flatten();
        if let Some(contents) = contents {
            entries.push((contents, root, host));
        }
    }
    state.parser.sink_mut().add_declarative_redirects(entries);
}

fn run_deferred_upgrades(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    let nodes = state.parser.sink_mut().take_deferred_upgrades();
    if !nodes.is_empty() {
        call_nodes_hook(scope, "__zipCustomElementUpgrade", &nodes);
    }
}

fn flush_sink(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    state.parser.sink_mut().flush_pending_text();
    let dsd = state.parser.sink_mut().take_declarative_templates();
    attach_declarative_roots(scope, state, &dsd);
    let deferred = state.parser.sink().deferred_upgrades();
    let events = state.parser.sink_mut().take_events();
    drain_events(scope, events, &deferred);
}

#[derive(Clone)]
struct ScriptInfo {
    external: bool,
    url: String,
    classic: bool,
    module: bool,
    defer: bool,
    async_attr: bool,
}

fn script_info(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<ScriptInfo> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipStreamScriptInfo")?;
    let value = global.get(scope, key.into())?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let object = node_object(scope, node);
    let result = {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let value = function.call(&try_catch, global.into(), &[object.into()])?;
        value.to_object(&try_catch)?
    };
    let flag = |scope: &mut PinScope<'_, '_>, name: &str| -> bool {
        let Some(key) = string(scope, name) else {
            return false;
        };
        let Some(value) = result.get(scope, key.into()) else {
            return false;
        };
        value.boolean_value(scope)
    };
    let string_field = |scope: &mut PinScope<'_, '_>, name: &str| -> String {
        let Some(key) = string(scope, name) else {
            return String::new();
        };
        result
            .get(scope, key.into())
            .map(|value| value.to_rust_string_lossy(scope))
            .unwrap_or_default()
    };
    Some(ScriptInfo {
        external: flag(scope, "external"),
        url: string_field(scope, "url"),
        classic: flag(scope, "classic"),
        module: flag(scope, "module"),
        defer: flag(scope, "defer"),
        async_attr: flag(scope, "async"),
    })
}

fn call_global_with_values(scope: &mut PinScope<'_, '_>, name: &str, args: &[Local<'_, Value>]) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), args);
}

fn start_script_fetch(scope: &mut PinScope<'_, '_>, handle: u32, token: u32, url: &str) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    let token_value = v8::Integer::new(scope, token as i32);
    let Some(url_value) = string(scope, url) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFetchScript",
        &[handle_value.into(), token_value.into(), url_value.into()],
    );
}

fn fire_script_event(scope: &mut PinScope<'_, '_>, node: NodeId, kind: &str) {
    let object = node_object(scope, node);
    let Some(kind_value) = string(scope, kind) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFireScriptEvent",
        &[object.into(), kind_value.into()],
    );
}

fn return_pending<'s>(scope: &mut PinScope<'s, '_>, mut return_value: ReturnValue<'s, Value>) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipPending") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    return_value.set(object.into());
}

fn settle_pending_close(scope: &mut PinScope<'_, '_>, handle: u32, error: Option<StreamError>) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    match error {
        None => {
            let null = v8::null(scope);
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), null.into()],
            );
        }
        Some(error) => {
            let object = Object::new(scope);
            if let Some(key) = string(scope, "__zipStreamError") {
                object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
            }
            if let Some(key) = string(scope, "__zipErrorKind") {
                if let Some(text) = string(scope, error.kind) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorName") {
                if let Some(text) = string(scope, &error.name) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorMessage") {
                if let Some(text) = string(scope, &error.message) {
                    object.set(scope, key.into(), text.into());
                }
            }
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), object.into()],
            );
        }
    }
}

fn schedule_inline_ready(scope: &mut PinScope<'_, '_>, handle: u32, token: u32) {
    call_global_with_values(
        scope,
        "__zipStreamInlineReady",
        &[
            v8::Integer::new(scope, handle as i32).into(),
            v8::Integer::new(scope, token as i32).into(),
        ],
    );
}

fn schedule_deferred(scope: &mut PinScope<'_, '_>, items: Vec<(NodeId, String)>) {
    if items.is_empty() {
        return;
    }
    let array = Array::new(scope, items.len() as i32);
    for (index, (node, url)) in items.iter().enumerate() {
        let object = Object::new(scope);
        let node_value = node_object(scope, *node);
        if let Some(key) = string(scope, "node") {
            object.set(scope, key.into(), node_value.into());
        }
        if let Some(key) = string(scope, "url") {
            if let Some(text) = string(scope, url) {
                object.set(scope, key.into(), text.into());
            }
        }
        array.set_index(scope, index as u32, object.into());
    }
    call_global_with_values(scope, "__zipStreamRunDeferred", &[array.into()]);
}

fn drain_nested_ops(state: &mut StreamState, handle: u32) {
    let ops = NESTED_OPS.with(|cell| cell.borrow_mut().remove(&handle));
    if let Some(ops) = ops {
        for op in ops {
            match op {
                NestedOp::Write(text) => state.queued_input.push_back(text),
                NestedOp::Close => state.close_requested = true,
                NestedOp::Abort => state.abort_requested = true,
            }
        }
    }
}

fn mark_live_scripts_started(state: &StreamState) {
    let scripts: Vec<NodeId> = state.parser.sink().live.iter().copied().collect();
    for node in scripts {
        let is_script =
            with_session_mut(|session| is_script_element(&session.document, node)).unwrap_or(false);
        if is_script {
            super::connection::mark_script_started(node);
        }
    }
}

fn abort_state(scope: &mut PinScope<'_, '_>, state: StreamState) {
    mark_live_scripts_started(&state);
    ABORT_FLAGS.with(|cell| {
        cell.borrow_mut().remove(&state.handle);
    });
    update_style_pending(scope, &state, true);
}

fn script_node_runnable(scope: &mut PinScope<'_, '_>, state: &StreamState, node: NodeId) -> bool {
    if !state.run_scripts || state.safe || !state.parser.sink().run_scripts {
        return false;
    }
    if state.template_target {
        return false;
    }
    if !state.parser.sink().live.contains(&node) {
        return false;
    }
    let same_document = state
        .intended_document
        .is_some_and(|document| super::realm::node_document_of(node) == Some(document));
    if !same_document {
        return false;
    }
    node_is_connected(scope, node)
}

fn eval_script_via_js(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    text: &str,
    ignore_writes: bool,
) -> Option<String> {
    let object = node_object(scope, node);
    let text_value = string(scope, text)?;
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipStreamEvalScript")?;
    let value = global.get(scope, key.into())?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(
        &try_catch,
        global.into(),
        &[
            object.into(),
            text_value.into(),
            v8::Boolean::new(&try_catch, ignore_writes).into(),
        ],
    )?;
    if result.is_null_or_undefined() {
        return None;
    }
    Some(result.to_rust_string_lossy(&try_catch))
}

fn eval_stream_script_resuming(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    text: &str,
    external: bool,
) {
    if text.is_empty() {
        return;
    }
    super::connection::mark_script_started(node);
    let handle = state.handle;
    RESUMING.with(|cell| {
        cell.borrow_mut().insert(handle);
    });
    let result = eval_script_via_js(scope, node, text, external);
    RESUMING.with(|cell| {
        cell.borrow_mut().remove(&handle);
    });
    drain_nested_ops(state, handle);
    if let Some(message) = result {
        report_script_error(scope, &message);
    }
}

fn eval_inline_script(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    source: &str,
    async_run: bool,
) {
    if !async_run {
        let text = parser_script_text(scope, node, source);
        let Some(text) = text else {
            super::connection::mark_script_started(node);
            return;
        };
        if text.is_empty() {
            super::connection::mark_script_started(node);
            return;
        }
        super::connection::mark_script_started(node);
        if let Some(message) = eval_script_via_js(scope, node, &text, false) {
            report_script_error(scope, &message);
        }
        return;
    }
    eval_stream_script_resuming(scope, state, node, source, false);
}

fn finalize_stream_tail(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    settle_js: Option<Result<(), StreamError>>,
) {
    flush_sink(scope, state);
    update_style_pending(scope, state, true);
    let deferred = std::mem::take(&mut state.deferred);
    let failed = settle_js.as_ref().is_some_and(|result| result.is_err());
    if !failed {
        schedule_deferred(scope, deferred);
    }
    if let Some(result) = settle_js {
        settle_pending_close(scope, state.handle, result.err());
    }
}

enum DriveStatus {
    NeedMore,
    Paused,
    Finished,
    Aborted,
}

struct AsyncRunGuard(Option<u32>);

impl Drop for AsyncRunGuard {
    fn drop(&mut self) {
        if let Some(handle) = self.0 {
            ASYNC_RUN_HANDLE.with(|cell| {
                if *cell.borrow() == Some(handle) {
                    *cell.borrow_mut() = None;
                }
            });
        }
    }
}

fn halted_result(state: &StreamState, async_run: bool) -> Result<DriveStatus, StreamError> {
    if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
        Ok(DriveStatus::Aborted)
    } else {
        Err(StreamError::dom(
            "HierarchyRequestError",
            "the stream insertion point is no longer valid",
        ))
    }
}

fn drive_stream(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    mut event: StreamEvent<HtmlStreamSink>,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let _guard = if async_run {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
        Some(AsyncRunGuard(Some(state.handle)))
    } else {
        None
    };
    loop {
        if state.abort_requested {
            return Ok(DriveStatus::Aborted);
        }
        match event {
            StreamEvent::Script {
                node,
                source,
                at_eof,
            } => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                let live = state.parser.sink().live.contains(&node);
                let same_document = state
                    .intended_document
                    .is_some_and(|document| super::realm::node_document_of(node) == Some(document));
                if !live
                    || !same_document
                    || !state.parser.sink().run_scripts
                    || !state.run_scripts
                    || state.safe
                    || state.template_target
                    || at_eof
                {
                    super::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let info = script_info(scope, node);
                let external = info.as_ref().is_some_and(|info| info.external);
                let classic = info.as_ref().is_some_and(|info| info.classic);
                let module = info.as_ref().is_some_and(|info| info.module);
                let defer = info.as_ref().is_some_and(|info| info.defer);
                let async_attr = info.as_ref().is_some_and(|info| info.async_attr);
                if !classic && !module {
                    super::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let connected = node_is_connected(scope, node);
                if !external {
                    if !connected {
                        event = state.parser.resume(None);
                        continue;
                    }
                    if module {
                        // An inline module script runs after the parse; treat it
                        // as a deferred script with its own text.
                        super::connection::mark_script_started(node);
                        state.deferred.push((node, String::new()));
                        event = state.parser.resume(None);
                        continue;
                    }
                    if async_run {
                        let token = state.next_task;
                        state.next_task = state.next_task.wrapping_add(1).max(1);
                        state.tasks.insert(
                            token,
                            ScriptTask {
                                node,
                                blocking: false,
                            },
                        );
                        state.blocked = Some(token);
                        schedule_inline_ready(scope, state.handle, token);
                        return Ok(DriveStatus::Paused);
                    }
                    eval_inline_script(scope, state, node, &source, false);
                    if state.abort_requested {
                        return Ok(DriveStatus::Aborted);
                    }
                    event = state.parser.resume(None);
                    continue;
                }
                let url = info
                    .as_ref()
                    .map(|info| info.url.clone())
                    .unwrap_or_default();
                if !connected {
                    event = state.parser.resume(None);
                    continue;
                }
                if module || defer {
                    super::connection::mark_script_started(node);
                    state.deferred.push((node, url));
                    event = state.parser.resume(None);
                    continue;
                }
                if async_attr {
                    super::connection::mark_script_started(node);
                    let token = state.next_task;
                    state.next_task = state.next_task.wrapping_add(1).max(1);
                    state.tasks.insert(
                        token,
                        ScriptTask {
                            node,
                            blocking: false,
                        },
                    );
                    start_script_fetch(scope, state.handle, token, &url);
                    event = state.parser.resume(None);
                    continue;
                }
                super::connection::mark_script_started(node);
                let token = state.next_task;
                state.next_task = state.next_task.wrapping_add(1).max(1);
                state.tasks.insert(
                    token,
                    ScriptTask {
                        node,
                        blocking: true,
                    },
                );
                state.blocked = Some(token);
                start_script_fetch(scope, state.handle, token, &url);
                return Ok(DriveStatus::Paused);
            }
            StreamEvent::Checkpoint => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                scope.perform_microtask_checkpoint();
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                event = state.parser.resume(None);
            }
            StreamEvent::NeedMore => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if let Some(chunk) = state.queued_input.pop_front() {
                    event = state.parser.feed(&chunk);
                    continue;
                }
                return Ok(DriveStatus::NeedMore);
            }
            StreamEvent::Finished => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.parser.sink_mut().finish_open_templates();
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.finished = true;
                return Ok(DriveStatus::Finished);
            }
            StreamEvent::Halted => {
                flush_sink(scope, state);
                if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the stream insertion point is no longer valid",
                ));
            }
        }
    }
}

fn finish_parser_and_drive(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let event = state.parser.finish();
    drive_stream(scope, state, event, async_run)
}

fn stream_script_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let text_value = arguments.get(2);
    let text = if text_value.is_null_or_undefined() {
        None
    } else {
        Some(text_value.to_rust_string_lossy(scope))
    };
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    let was_blocked = state.blocked == Some(token);
    if was_blocked {
        state.blocked = None;
    }
    let runnable = script_node_runnable(scope, &state, task.node);
    if runnable {
        match text {
            Some(text) if !text.is_empty() => {
                eval_stream_script_resuming(scope, &mut state, task.node, &text, true);
            }
            _ => {
                if task.blocking {
                    fire_script_event(scope, task.node, "error");
                }
            }
        }
    }
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    if !was_blocked {
        if state.tasks.is_empty() && state.close_requested {
            finalize_stream_tail(scope, &mut state, Some(Ok(())));
        } else {
            stream_state_put(state);
        }
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            let pending = state.close_requested;
            abort_state(scope, state);
            let _ = pending;
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

fn stream_inline_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    if state.blocked == Some(token) {
        state.blocked = None;
    }
    let text = parser_script_text(scope, task.node, "").unwrap_or_default();
    eval_stream_script_resuming(scope, &mut state, task.node, &text, false);
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

fn stream_deferred_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let text_value = arguments.get(1);
    if text_value.is_null_or_undefined() {
        return;
    }
    let text = text_value.to_rust_string_lossy(scope);
    if text.is_empty() {
        return;
    }
    if !node_is_connected(scope, node) {
        return;
    }
    super::connection::mark_script_started(node);
    if let Some(message) = eval_script_via_js(scope, node, &text, true) {
        report_script_error(scope, &message);
    }
}

fn stream_write<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let resuming = RESUMING.with(|cell| cell.borrow().contains(&handle));
    if resuming {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Write(text));
        });
        return_undefined(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        stream_state_put(state);
        return_error(
            scope,
            return_value,
            StreamError::dom("InvalidStateError", "the stream has finished"),
        );
        return;
    }
    let invalid_reference = {
        let sink = state.parser.sink();
        sink.reference.is_some()
            && !with_session_mut(|session| sink.reference_valid(&session.document)).unwrap_or(true)
    };
    if invalid_reference {
        abort_state(scope, state);
        return_error(
            scope,
            return_value,
            StreamError::dom(
                "HierarchyRequestError",
                "the stream insertion point is no longer valid",
            ),
        );
        return;
    }
    if state.blocked.is_some() {
        state.queued_input.push_back(text);
        stream_state_put(state);
        return_undefined(scope, return_value);
        return;
    }
    let event = state.parser.feed(&text);
    match drive_stream(scope, &mut state, event, false) {
        Ok(DriveStatus::Paused) => {
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            let aborted = ABORT_FLAGS.with(|cell| cell.borrow_mut().remove(&handle));
            if aborted {
                abort_state(scope, state);
                return_undefined(scope, return_value);
                return;
            }
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

fn stream_close<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Close);
        });
        return_pending(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        return_undefined(scope, return_value);
        return;
    }
    if !state.tasks.is_empty() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    if state.blocked.is_some() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    match finish_parser_and_drive(scope, &mut state, false) {
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Paused) => {
            state.close_requested = true;
            stream_state_put(state);
            return_pending(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

fn stream_abort(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Abort);
        });
        return;
    }
    let Some(state) = stream_state_take(handle) else {
        ABORT_FLAGS.with(|cell| {
            cell.borrow_mut().insert(handle);
        });
        return;
    };
    abort_state(scope, state);
}
