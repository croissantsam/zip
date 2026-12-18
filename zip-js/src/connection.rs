//! The post-connection steps of DOM insertion.
//!
//! When a tree write puts a script element into a connected tree, the script
//! runs at once, after the DOM insertion is complete. A write into a connected
//! script element is the standard's "children changed steps": the script runs
//! when it has text and has not started yet. The script runs in the realm of
//! its document, so a script of a frame runs in the frame.
//!
//! The host calls [`post_connection`] after a successful tree write, with the
//! parent and the nodes that landed. The JavaScript of this module walks the
//! shadow-including subtree, so a script in a shadow tree runs when its host
//! becomes connected.
//!
//! This module also carries `innerText`, which the insertion cases set on a
//! script element: the write replaces the text of the element.

use super::bindings::{error, node_from_object, node_object, string};
use crate::ScriptError;
use std::cell::RefCell;
use std::collections::HashSet;
use v8::{Array, FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::{Namespace, NodeId};
use zip_net::{DataUrl, Url};

/// The script elements that already started, by node id. A script of a
/// parsed document started when its host ran it, so a later tree write
/// must not run it again.
static STARTED_SCRIPTS: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The script elements whose force async flag is set, by node id. A
/// script that a fragment parser made keeps it, so an external script
/// without the async attribute still runs asynchronously.
static FORCE_ASYNC_SCRIPTS: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// The JavaScript side: the hook the host calls and the `innerText` accessor.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipConnectionClasses === true) {
    return;
  }
  globalThis.__zipConnectionClasses = true;

  var CURRENT_SCRIPT_VALUES = new WeakMap();
  var CURRENT_SCRIPT_FRAMES = new WeakMap();
  var CURRENT_SCRIPT_STACK = [];
  function enterCurrentScript(node) {
    var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
    if (doc === null || doc === undefined) return null;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined) {
      frames = [];
      CURRENT_SCRIPT_FRAMES.set(doc, frames);
    }
    frames.push({ had: CURRENT_SCRIPT_VALUES.has(doc), value: CURRENT_SCRIPT_VALUES.get(doc) });
    var value = null;
    try {
      var root = typeof node.getRootNode === 'function' ? node.getRootNode() : doc;
      value = root === doc ? node : null;
    } catch (error) {}
    CURRENT_SCRIPT_VALUES.set(doc, value);
    return doc;
  }
  function leaveCurrentScript(doc) {
    if (doc === null || doc === undefined) return;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined || frames.length === 0) return;
    var frame = frames.pop();
    if (frame.had) CURRENT_SCRIPT_VALUES.set(doc, frame.value);
    else CURRENT_SCRIPT_VALUES.delete(doc);
    if (frames.length === 0) CURRENT_SCRIPT_FRAMES.delete(doc);
  }
  globalThis.__zipEnterCurrentScript = enterCurrentScript;
  globalThis.__zipLeaveCurrentScript = leaveCurrentScript;
  globalThis.__zipCurrentScriptOf = function (doc) {
    if (doc === null || doc === undefined) return null;
    var value = CURRENT_SCRIPT_VALUES.get(doc);
    return value === undefined ? null : value;
  };
  globalThis.__zipPushCurrentScript = function (node) {
    CURRENT_SCRIPT_STACK.push(enterCurrentScript(node));
  };
  globalThis.__zipPopCurrentScript = function () {
    leaveCurrentScript(CURRENT_SCRIPT_STACK.pop());
  };

  var XHTML = 'http://www.w3.org/1999/xhtml';
  var SVG = 'http://www.w3.org/2000/svg';
  // External scripts that a DOM write added while the parser was running run
  // after it finishes, so the tree of the page exists when they execute.
  var DEFERRED_EXTERNAL = [];
  var PARSING = 0;
  globalThis.__zipBeginParse = function () {
    PARSING += 1;
  };
  globalThis.__zipIsParsing = function () {
    return PARSING > 0;
  };
  globalThis.__zipEndParse = function () {
    if (PARSING > 0) {
      PARSING -= 1;
    }
    if (PARSING > 0) {
      return;
    }
    while (DEFERRED_EXTERNAL.length > 0) {
      var task = DEFERRED_EXTERNAL.shift();
      try {
        task();
      } catch (error) {
        report(error, null);
      }
    }
  };
  // The types of a classic script. A type the list does not name is a data
  // block, and a module waits for the module loader.
  var CLASSIC = {
    '': true,
    'text/javascript': true,
    'application/javascript': true,
    'application/ecmascript': true,
    'application/x-ecmascript': true,
    'application/x-javascript': true,
    'text/ecmascript': true,
    'text/javascript1.0': true,
    'text/javascript1.1': true,
    'text/javascript1.2': true,
    'text/javascript1.3': true,
    'text/javascript1.4': true,
    'text/javascript1.5': true,
    'text/jscript': true,
    'text/livescript': true,
    'text/x-ecmascript': true,
    'text/x-javascript': true
  };

  // The text of a script element is the text of its own text children. A
  // nested script element keeps its text for itself.
  function scriptText(node) {
    var text = '';
    var children = node.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child.nodeType === 3 || child.nodeType === 4) {
        text += child.data;
      }
    }
    return text;
  }

  // The legacy `language` values that a script with no `type` runs. The
  // value is compared as written, without whitespace trimming.
  var LANGUAGE_JS = {
    '': true,
    'javascript': true,
    'ecmascript': true,
    'javascript1.0': true,
    'javascript1.1': true,
    'javascript1.2': true,
    'javascript1.3': true,
    'javascript1.4': true,
    'javascript1.5': true,
    'jscript': true,
    'livescript': true,
    'x-ecmascript': true,
    'x-javascript': true
  };

  function classicType(node) {
    var type = node.getAttribute('type');
    if (type === null) {
      var language = node.getAttribute('language');
      if (language === null) {
        return true;
      }
      // An SVG script ignores `language`, as the browser suites expect.
      if (node.namespaceURI === 'http://www.w3.org/2000/svg') {
        return true;
      }
      return LANGUAGE_JS[String(language).toLowerCase()] === true;
    }
    var raw = String(type);
    if (raw === '') {
      return true;
    }
    // Strip ASCII whitespace around a MIME type. A value that is only
    // whitespace has no type and is not the empty string, so it blocks.
    var name = raw.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase();
    if (name === '') {
      return false;
    }
    return CLASSIC[name] === true;
  }

  function moduleType(node) {
    var type = node.getAttribute('type');
    if (type === null) {
      return false;
    }
    var raw = String(type);
    if (raw === '') {
      return false;
    }
    var name = raw.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase();
    return name === 'module';
  }

  function javascriptMime(essence) {
    return essence !== '' && CLASSIC[essence] === true;
  }

  // Reports whether the MIME type of a response blocks a classic script. An
  // image, audio or video type and text/csv always block it. A type that is
  // not JavaScript blocks a response with nosniff, while text/html and
  // text/plain load without that field, as the HTML standard says. A response
  // with nosniff and no usable MIME type blocks too.
  function blockedByMime(contentType, nosniff) {
    var extracted = typeof globalThis.__zipExtractMimeType === 'function'
      ? globalThis.__zipExtractMimeType(contentType) : String(contentType || '');
    var essence = extracted.split(';')[0].trim().toLowerCase();
    if (nosniff === true && (essence === '' || !javascriptMime(essence))) {
      return true;
    }
    if (essence === '') {
      return false;
    }
    if (javascriptMime(essence)) {
      return false;
    }
    if (essence === 'text/csv' || essence.indexOf('image/') === 0 ||
        essence.indexOf('audio/') === 0 || essence.indexOf('video/') === 0) {
      return true;
    }
    return nosniff === true;
  }

  // The first item of a comma-separated `X-Content-Type-Options` value is the
  // only one that counts, as "determine nosniff" says.
  function determineNosniff(value) {
    if (value === null || value === undefined) return false;
    var first = String(value).split(',')[0].replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
    return first.toLowerCase() === 'nosniff';
  }

  function scriptCharset(contentType) {
    if (typeof globalThis.__zipMimeCharset === 'function') {
      return globalThis.__zipMimeCharset(contentType);
    }
    var match = /;\s*charset\s*=\s*(?:"([^"]*)"|([^;\s]*))/i.exec(String(contentType || ''));
    return match === null ? null : (match[1] !== undefined ? match[1] : match[2]);
  }

  function decodeWindows1252(bytes) {
    var high = {
      0x80: '\u20ac', 0x82: '\u201a', 0x83: '\u0192', 0x84: '\u201e',
      0x85: '\u2026', 0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02c6',
      0x89: '\u2030', 0x8a: '\u0160', 0x8b: '\u2039', 0x8c: '\u0152',
      0x8e: '\u017d', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201c',
      0x94: '\u201d', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
      0x98: '\u02dc', 0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203a',
      0x9c: '\u0153', 0x9e: '\u017e', 0x9f: '\u0178'
    };
    var text = '';
    for (var index = 0; index < bytes.length; index++) {
      var byte = bytes[index];
      text += high[byte] !== undefined ? high[byte] : String.fromCharCode(byte);
    }
    return text;
  }

  function decodeScriptBytes(bytes, contentType) {
    var label = scriptCharset(contentType);
    if (label !== null && label !== '') {
      if (/^(windows-1252|cp1252|iso-8859-1|latin1|us-ascii|ascii)$/i.test(label)) {
        return decodeWindows1252(bytes);
      }
      try {
        return new globalThis.TextDecoder(label).decode(bytes);
      } catch (error) {}
    }
    return new globalThis.TextDecoder('utf-8').decode(bytes);
  }

  // Fires the `load` or `error` event of a script element. The event module
  // leaves `onload` of an element to its driver, so this calls that handler
  // itself, as the frame module does for a frame.
  function fireScriptErrorLater(node) {
    setTimeout(function () { fireScriptEvent(node, 'error'); }, 0);
  }

  function fireScriptEvent(node, type) {
    var document = node.ownerDocument || globalThis.document;
    var view = document === null || document === undefined
      ? null : document.defaultView;
    if (typeof node.dispatchEvent !== 'function') {
      return;
    }
    var event = new Event(type);
    node.dispatchEvent(event);
    if (type === 'load') {
      var handler = node.onload;
      if (typeof handler === 'function') {
        try {
          if (typeof globalThis.__zipInvokeEventHandler === 'function') {
            globalThis.__zipInvokeEventHandler(handler, node, event);
          } else {
            handler.call(node, event);
          }
        } catch (error) {
          report(error, view);
        }
      }
    }
  }

  // The referrer policies a document, a meta element or an element attribute
  // may name. The legacy meta value `origin-when-crossorigin` is the
  // `origin-when-cross-origin` policy, as the referrer policy standard says.
  var REFERRER_POLICIES = ['no-referrer', 'no-referrer-when-downgrade',
    'origin', 'origin-when-cross-origin', 'same-origin', 'strict-origin',
    'strict-origin-when-cross-origin', 'unsafe-url'];

  function parseReferrerPolicyText(text) {
    if (text === null || text === undefined) return null;
    var value = String(text).trim().toLowerCase();
    if (value === 'origin-when-crossorigin') value = 'origin-when-cross-origin';
    return REFERRER_POLICIES.indexOf(value) === -1 ? null : value;
  }

  // One `Referrer-Policy` field is a comma separated list of tokens: the last
  // recognized token wins, unknown tokens are skipped, and a token that is not
  // a valid HTTP token rejects the whole field.
  function parseReferrerPolicyList(text) {
    if (text === null || text === undefined) return null;
    var parts = String(text).split(',');
    var chosen = null;
    for (var index = 0; index < parts.length; index++) {
      var token = parts[index].trim();
      if (token === '') continue;
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(token)) return null;
      var parsed = parseReferrerPolicyText(token);
      if (parsed !== null) chosen = parsed;
    }
    return chosen;
  }

  function documentReferrerPolicy(document_) {
    if (document_ && typeof document_.__zipReferrerPolicy === 'string' &&
        document_.__zipReferrerPolicy !== '') {
      var parsed = parseReferrerPolicyList(document_.__zipReferrerPolicy);
      if (parsed !== null) return parsed;
    }
    return 'strict-origin-when-cross-origin';
  }

  function policyPageUrl(document_) {
    if (document_ && typeof document_.URL === 'string' && document_.URL !== '' &&
        document_.URL !== 'about:blank' && document_.URL !== 'about:srcdoc') {
      return document_.URL;
    }
    var here = globalThis.location && globalThis.location.href;
    if (typeof here === 'string' && here !== '' && here !== 'about:blank' &&
        here !== 'about:srcdoc') {
      return here;
    }
    var realm = globalThis.__zipRealmDocumentUrl;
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
  function referrerPolicyFor(node) {
    var document_ = node && node.nodeType === 9 ? node
      : (node && node.ownerDocument || globalThis.document);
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

  globalThis.__zipParseReferrerPolicy = parseReferrerPolicyText;
  globalThis.__zipReferrerPolicyOf = referrerPolicyFor;
  globalThis.__zipPolicyPageUrl = policyPageUrl;
  globalThis.__zipModuleImportContext = function () {
    var doc = typeof document === 'undefined' ? null : document;
    var policy = referrerPolicyFor(doc);
    if (typeof globalThis.__zipScriptImportPolicy === 'string' &&
        globalThis.__zipScriptImportPolicy !== '') {
      policy = globalThis.__zipScriptImportPolicy;
    }
    return [policyPageUrl(doc), policy];
  };

  // Parses a document that the engine built from source text (a frame, a
  // `srcdoc` frame, a parsed document): every `<meta name=referrer>` in tree
  // order updates the policy of its own document.
  globalThis.__zipProcessDocumentMetas = function (document_) {
    if (!document_ || typeof document_.querySelectorAll !== 'function') return;
    var metas = document_.querySelectorAll('meta');
    for (var index = 0; index < metas.length; index++) {
      processMeta(metas[index]);
    }
  };

  globalThis.__zipParserElementConnected = function (node) {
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
  function processMeta(node) {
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
          var langDocument = node.ownerDocument || globalThis.document;
          if (langDocument !== null && langDocument !== undefined) {
            langDocument.__zipContentLanguage = langValue;
          }
        }
      }
    }
    if (equivValue === 'content-security-policy') {
      var cspDocument = node.ownerDocument || globalThis.document;
      var cspContent = node.getAttribute('content');
      if (cspContent !== null && cspDocument !== null &&
          cspDocument !== undefined &&
          typeof globalThis.__zipCSPAddPolicy === 'function') {
        var inHead = false;
        var ancestor = node.parentNode;
        while (ancestor !== null && ancestor !== undefined) {
          if (ancestor === cspDocument.head) {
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
      var document_ = node.ownerDocument || globalThis.document;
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
    var document = node.ownerDocument || globalThis.document;
    if (document !== null && document !== undefined) {
      document.__zipReferrerPolicy = policy;
    }
  }

  // The resolved address of a script element that names a source, or null
  // when the element has no `src` or it is empty.
  function externalSource(node) {
    var src = node.getAttribute('src');
    if ((src === null || String(src).trim() === '') &&
        node.namespaceURI === SVG && node.localName === 'script') {
      src = node.getAttribute('href');
      if (src === null || src === undefined) {
        try {
          src = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        } catch (error) { src = null; }
      }
      if (src === null || src === undefined) src = node.getAttribute('xlink:href');
    }
    if (src === null || src === undefined || String(src).trim() === '') {
      return null;
    }
    var source = String(src).trim();
    try {
      var document = node.ownerDocument || globalThis.document;
      var base = document === null || document === undefined
        ? undefined : document.baseURI;
      if (typeof base !== 'string' || base === '') {
        base = globalThis.location && globalThis.location.href;
      }
      if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
        return new URL(source, base).href;
      }
    } catch (error) {}
    return source;
  }

  // Returns the source text of a parser-inserted script element. An external
  // script asks the host loader synchronously; a type that blocks execution,
  // a missing source and an empty body give null. Used by the live parser,
  // which has to run a classic script before it reads the next token.
  //
  // Returns an object with { text, isModule } for module scripts, or just the
  // text string for classic scripts, or null if the script doesn't run.
  globalThis.__zipParserScriptText = function (node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
        node.localName !== 'script') {
      return null;
    }
    node.__zipParserInserted = true;
    var space = node.namespaceURI;
    if (space !== XHTML && space !== SVG) {
      return null;
    }
    var isModule = moduleType(node);
    if (!classicType(node) && !isModule) {
      return null;
    }
    if (node.isConnected !== true) {
      return null;
    }
    var external = externalSource(node);
    if (external !== null) {
      if (typeof globalThis.__zipCSPAllowScript === 'function' &&
          globalThis.__zipCSPAllowScript(node, external, null) === false) {
        if (typeof globalThis.__zipScriptMarkStarted === 'function') {
          globalThis.__zipScriptMarkStarted(node);
        }
        fireScriptErrorLater(node);
        return null;
      }
      // An asynchronous or deferred external script does not block the parser.
      // Start the load now for `async`, and wait for the end of the parse for
      // `defer`.
      var hasAsync = typeof node.hasAttribute === 'function' &&
        node.hasAttribute('async');
      var hasDefer = typeof node.hasAttribute === 'function' &&
        node.hasAttribute('defer');
      if (hasAsync || hasDefer) {
        if (globalThis.__zipScriptHasStarted(node) === true) {
          return null;
        }
        globalThis.__zipScriptMarkStarted(node);
        var task = externalTask(node);
        if (hasAsync) {
          task();
        } else if (PARSING > 0) {
          DEFERRED_EXTERNAL.push(task);
        } else {
          Promise.resolve().then(task);
        }
        return null;
      }
      var scriptDocument = node.ownerDocument || globalThis.document;
      var loaded = typeof globalThis.__zipLoadScriptSource === 'function'
        ? globalThis.__zipLoadScriptSource(external,
            policyPageUrl(scriptDocument), referrerPolicyFor(node))
        : undefined;
      if (loaded === null || loaded === undefined) {
        return null;
      }
      var text = loaded[0];
      if (typeof text !== 'string' || blockedByMime(loaded[1], loaded[2] === true)) {
        return null;
      }
      if (typeof loaded[3] === 'string' && loaded[3] !== '' &&
          typeof globalThis.__zipCSPAllowScript === 'function' &&
          globalThis.__zipCSPAllowScript(node, loaded[3], null) === false) {
        if (typeof globalThis.__zipScriptMarkStarted === 'function') {
          globalThis.__zipScriptMarkStarted(node);
        }
        fireScriptErrorLater(node);
        return null;
      }
      return { text: text === '' ? null : text, isModule: isModule };
    }
    var inline = scriptText(node);
    if (inline === '') return null;
    if (typeof globalThis.__zipCSPAllowScript === 'function' &&
        globalThis.__zipCSPAllowScript(node, null, inline) === false) {
      if (typeof globalThis.__zipScriptMarkStarted === 'function') {
        globalThis.__zipScriptMarkStarted(node);
      }
      fireScriptErrorLater(node);
      return null;
    }
    var scriptDocument = node.ownerDocument || globalThis.document;
    if (scriptDocument !== null && scriptDocument !== undefined) {
      var position = node.__zipCSPInlinePosition;
      if (!position && typeof globalThis.__zipCSPInlinePosition === 'function') {
        position = globalThis.__zipCSPInlinePosition(scriptDocument, inline);
      }
      if (position) scriptDocument.__zipCurrentScriptPosition = position;
    }
    return { text: inline, isModule: isModule };
  };

  // The fetch options of a subresource whose element reflects `crossorigin`.
  // An element without the attribute makes a no-cors request; the attribute
  // names a cors request, with credentials only for `use-credentials`.
  function corsRequestInit(node) {
    var crossorigin = typeof node.getAttribute === 'function'
      ? node.getAttribute('crossorigin') : null;
    var referrerPolicy = referrerPolicyFor(node);
    if (crossorigin === null || crossorigin === undefined) {
      return {mode: 'no-cors', credentials: 'same-origin',
              referrerPolicy: referrerPolicy};
    }
    return {
      mode: 'cors',
      credentials: String(crossorigin).trim().toLowerCase() === 'use-credentials'
        ? 'include' : 'same-origin',
      referrerPolicy: referrerPolicy
    };
  }

  // Loads the text of an external script without blocking. The host loader
  // serves a data: URL; a network URL goes through fetch, so a slow reply
  // never holds back a script that already arrived.
  function loadExternalScript(url, callback, options, node) {
    var settled = false;
    var done = function (text, contentType, nosniff, finalUrl) {
      if (settled) return;
      settled = true;
      callback(text, contentType, nosniff, finalUrl);
    };
    if (url.indexOf('data:') === 0 || typeof globalThis.fetch !== 'function') {
      var scriptDocument = node && (node.ownerDocument || globalThis.document);
      var loaded = typeof globalThis.__zipLoadScriptSource === 'function'
        ? globalThis.__zipLoadScriptSource(url, policyPageUrl(scriptDocument),
            options && options.referrerPolicy ? options.referrerPolicy :
            referrerPolicyFor(node))
        : undefined;
      if (loaded === null || loaded === undefined) {
        Promise.resolve().then(function () { done(null, null, false); });
        return;
      }
      var text = typeof loaded[0] === 'string' ? loaded[0] : null;
      var type = loaded[1] !== undefined ? loaded[1] : null;
      var nosniff = loaded[2] === true;
      var finalUrl = typeof loaded[3] === 'string' ? loaded[3] : '';
      Promise.resolve().then(function () { done(text, type, nosniff, finalUrl); });
      return;
    }
    try {
      // A node of a frame may submit a load while the code that connected it
      // runs in the page realm. The request belongs to the document of the
      // node, so its fetch and its referrer come from that document's realm.
      var scriptView = node && node.ownerDocument
        ? node.ownerDocument.defaultView : null;
      var realm = scriptView && scriptView !== globalThis
        ? scriptView : globalThis;
      var fetcher = typeof realm.__zipFetchScript === 'function'
        ? realm.__zipFetchScript
        : (typeof realm.__zipFetchReadable === 'function'
          ? realm.__zipFetchReadable : realm.fetch);
      var redirectCheck = function (nextUrl) {
        if (typeof globalThis.__zipCSPAllowScript === 'function' &&
            globalThis.__zipCSPAllowScript(node, nextUrl, null) === false) {
          return false;
        }
        return true;
      };
      var request = typeof realm.__zipFetchScript === 'function'
        ? fetcher(url, options, redirectCheck)
        : fetcher(url, options);
      request.then(function (response) {
        if (!response || response.ok === false) {
          done(null, null, false);
          return;
        }
        var contentType = null;
        var nosniff = false;
        try {
          if (response.headers && response.headers.get) {
            contentType = response.headers.get('content-type');
            nosniff = determineNosniff(response.headers.get('x-content-type-options'));
          }
        } catch (ignored) {}
        var finalUrl = typeof response.url === 'string' ? response.url : '';
        response.arrayBuffer().then(function (buffer) {
          done(decodeScriptBytes(new Uint8Array(buffer), contentType), contentType, nosniff, finalUrl);
        }, function () {
          done(null, null, false, '');
        });
      }, function () {
        done(null, null, false);
      });
    } catch (error) {
      Promise.resolve().then(function () { done(null, null, false); });
    }
  }

  // Returns the task that loads and runs the external source of `node`.
  function externalTask(node) {
    return function () {
      var external = externalSource(node);
      if (external === null) {
        return;
      }
      // A script of a frame that left the document never runs: a browser
      // destroys the document and its script thread when the frame goes.
      var scriptDocument = node.ownerDocument;
      var scriptView = scriptDocument === null || scriptDocument === undefined
        ? null : scriptDocument.defaultView;
      if (scriptView !== null && scriptView !== undefined &&
          scriptView.frameElement !== null && scriptView.frameElement !== undefined &&
          scriptView.frameElement.isConnected === false) {
        return;
      }
      if (scriptView !== null && scriptView !== undefined &&
          scriptView.__zipFrameActive === false) {
        return;
      }
      loadExternalScript(external, function (text, contentType, nosniff, finalUrl) {
        if (externalSource(node) === null) {
          return;
        }
        if (text === null || text === undefined) {
          fireScriptEvent(node, 'error');
          return;
        }
        if (typeof text !== 'string' || blockedByMime(contentType, nosniff === true)) {
          fireScriptEvent(node, 'error');
          return;
        }
        if (typeof finalUrl === 'string' && finalUrl !== '' &&
            typeof globalThis.__zipCSPAllowScript === 'function' &&
            globalThis.__zipCSPAllowScript(node, finalUrl, null) === false) {
          fireScriptEvent(node, 'error');
          return;
        }
        if (scriptDocument !== null && scriptDocument !== undefined) {
          scriptDocument.__zipCurrentScriptURL = external;
          var externalSourceFile = external;
          if (externalSourceFile.slice(0, 5) === 'data:') externalSourceFile = 'data';
          else if (externalSourceFile.slice(0, 5) === 'blob:') externalSourceFile = 'blob';
          scriptDocument.__zipCurrentScriptPosition = {
            lineNumber: 1, columnNumber: 1, sourceFile: externalSourceFile,
            sourceText: text
          };
        }
        run(node, text);
        if (scriptDocument !== null && scriptDocument !== undefined) {
          scriptDocument.__zipCurrentScriptURL = '';
          delete scriptDocument.__zipCurrentScriptPosition;
        }
        fireScriptEvent(node, 'load');
      }, corsRequestInit(node), node);
    };
  }

  // Runs a connected script element that has not started yet: a source from
  // the host when it has a `src`, and its own text otherwise.
  function prepare(node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1) {
      return;
    }
    if (node.localName !== 'script') {
      return;
    }
    var space = node.namespaceURI;
    if (space !== XHTML && space !== SVG) {
      return;
    }
    if (globalThis.__zipScriptHasStarted(node) === true) {
      return;
    }
    if (node.isConnected !== true) {
      return;
    }
    if (typeof globalThis.__zipStreamPrepareScript === 'function' &&
        globalThis.__zipStreamPrepareScript(node) === true) {
      return;
    }
    var isModule = moduleType(node);
    if (!classicType(node) && !isModule) {
      return;
    }
    var external = externalSource(node);
    if (external !== null) {
      if (typeof globalThis.__zipCSPAllowScript === 'function' &&
          globalThis.__zipCSPAllowScript(node, external, null) === false) {
        globalThis.__zipScriptMarkStarted(node);
        fireScriptErrorLater(node);
        return;
      }
      // A script with a source loads and runs asynchronously, not inside the
      // tree write: a synchronous XHR that follows the insertion still reaches
      // its end before the script runs. While the parser runs, the load waits
      // for the end of the parse so the body and the elements after the
      // script exist when it executes.
      globalThis.__zipScriptMarkStarted(node);
      var task = externalTask(node);
      if (PARSING > 0) {
        DEFERRED_EXTERNAL.push(task);
      } else {
        task();
      }
      return;
    }
    var text = scriptText(node);
    if (text === '') {
      return;
    }
    globalThis.__zipScriptMarkStarted(node);
    if (typeof globalThis.__zipCSPAllowScript === 'function' &&
        globalThis.__zipCSPAllowScript(node, null, text) === false) {
      fireScriptErrorLater(node);
      return;
    }
    var inlineDocument = node.ownerDocument || globalThis.document;
    if (inlineDocument !== null && inlineDocument !== undefined) {
      inlineDocument.__zipCurrentScriptURL = '';
    }
    if (isModule) {
      runModule(node, text, inlineDocument);
    } else {
      run(node, text);
    }
  }

  // Runs the text as a module script of the realm of the document of `node`.
  // A module script that throws leaves the rest of the insertion alone.
  function runModule(node, text, document) {
    var view = document === null || document === undefined
      ? null : document.defaultView;
    var savedImportPolicy = globalThis.__zipScriptImportPolicy;
    var ownImportPolicy = '';
    try {
      ownImportPolicy = referrerPolicyFor(node);
    } catch (error) {}
    globalThis.__zipScriptImportPolicy = ownImportPolicy;
    var scriptDocument = null;
    if (document !== null && document !== undefined &&
        typeof globalThis.__zipEnterCurrentScript === 'function') {
      scriptDocument = globalThis.__zipEnterCurrentScript(node);
    }
    try {
      // Get the base URL for resolving imports
      var base = document && document.baseURI ? document.baseURI : '';
      if (!base && typeof globalThis.location === 'object' && globalThis.location.href) {
        base = globalThis.location.href;
      }
      // Get the page URL
      var page = document && document.URL ? document.URL : '';
      if (!page && typeof globalThis.location === 'object' && globalThis.location.href) {
        page = globalThis.location.href;
      }
      var runner = globalThis.__zipEvalModuleScript;
      if (typeof runner === 'function') {
        var result = runner(node, text, base, page, ownImportPolicy);
        if (result !== undefined && result !== null) {
          throw new Error(String(result));
        }
      } else {
        throw new Error('Module evaluation not supported');
      }
    } catch (error) {
      report(error, view);
    } finally {
      if (scriptDocument !== null &&
          typeof globalThis.__zipLeaveCurrentScript === 'function') {
        globalThis.__zipLeaveCurrentScript(scriptDocument);
      }
      if (savedImportPolicy === undefined) {
        delete globalThis.__zipScriptImportPolicy;
      } else {
        globalThis.__zipScriptImportPolicy = savedImportPolicy;
      }
    }
  }

  // Runs the text as a classic script of the realm of the document of `node`.
  // A script that throws leaves the rest of the insertion alone.
  function run(node, text) {
    var document = node.ownerDocument || globalThis.document;
    var view = document === null || document === undefined
      ? null : document.defaultView;
    var savedImportPolicy = globalThis.__zipScriptImportPolicy;
    var ownImportPolicy = '';
    try {
      ownImportPolicy = referrerPolicyFor(node);
    } catch (error) {}
    globalThis.__zipScriptImportPolicy = ownImportPolicy;
    var scriptDocument = null;
    if (document !== null && document !== undefined &&
        typeof globalThis.__zipEnterCurrentScript === 'function') {
      scriptDocument = globalThis.__zipEnterCurrentScript(node);
    }
    try {
      var runner = globalThis.__zipEvalTrusted;
      if (typeof runner === 'function') {
        runner(text);
      } else if (view !== null && view !== undefined && typeof view.eval === 'function') {
        view.eval(text);
      } else {
        (0, eval)(text);
      }
    } catch (error) {
      report(error, view);
    } finally {
      if (scriptDocument !== null &&
          typeof globalThis.__zipLeaveCurrentScript === 'function') {
        globalThis.__zipLeaveCurrentScript(scriptDocument);
      }
      if (savedImportPolicy === undefined) {
        delete globalThis.__zipScriptImportPolicy;
      } else {
        globalThis.__zipScriptImportPolicy = savedImportPolicy;
      }
    }
  }

  function report(error, view) {
    if (typeof globalThis.reportError === 'function') {
      try {
        globalThis.reportError(error);
        return;
      } catch (ignored) {}
    }
    if (view !== null && view !== undefined && typeof view.reportError === 'function') {
      try {
        view.reportError(error);
      } catch (ignored) {}
    }
  }

  // Walks `node` and its shadow-including descendants in tree order. The
  // contents of a template never connect, so the walk does not enter them.
  var shadowRootOf = null;
  function walk(node, visit) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    visit(node);
    var type = node.nodeType;
    if (type !== 1 && type !== 9 && type !== 11) {
      return;
    }
    if (type === 1) {
      if (node.localName === 'template' && node.content !== null &&
          node.content !== undefined) {
        return;
      }
      if (shadowRootOf === null && typeof globalThis.__zipShadowRootOf === 'function') {
        shadowRootOf = globalThis.__zipShadowRootOf;
      }
      var shadow = shadowRootOf === null ? null : shadowRootOf(node);
      if (shadow !== null && shadow !== undefined) {
        for (var shadowChild = shadow.firstChild; shadowChild !== null;
             shadowChild = shadowChild.nextSibling) {
          walk(shadowChild, visit);
        }
      }
    }
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      walk(child, visit);
    }
  }

  // Image resource loading. The engine decodes no image itself; the request
  // runs through fetch and the element reports load or error like a browser.
  var IMAGE_STATE = new WeakMap();
  var IMAGE_CURRENT_SRC = new WeakMap();
  var IMAGE_PENDING = new WeakSet();
  function fireImageEvent(node, type) {
    var document = node.ownerDocument || globalThis.document;
    var view = document === null || document === undefined
      ? null : document.defaultView;
    if (typeof node.dispatchEvent === 'function') {
      node.dispatchEvent(new Event(type));
    }
    if (type === 'load') {
      var handler = node.onload;
      if (typeof handler === 'function') {
        try {
          if (typeof globalThis.__zipInvokeEventHandler === 'function') {
            globalThis.__zipInvokeEventHandler(handler, node, new Event('load'));
          } else {
            handler.call(node, new Event('load'));
          }
        } catch (error) {
          report(error, view);
        }
      }
    }
  }
  // Reports whether a `loading=lazy` image is not rendered or lies below the
  // viewport, so its request waits for a later scroll or render change.
  function lazyImageDeferred(node) {
    var loading = node.getAttribute('loading');
    if (loading === null || String(loading).trim().toLowerCase() !== 'lazy') {
      return false;
    }
    // A disconnected lazy image waits until a later connection or scroll.
    if (node.isConnected !== true) {
      return true;
    }
    var document = node.ownerDocument || globalThis.document;
    var view = document && document.defaultView ? document.defaultView : globalThis;
    function styleOf(el) {
      try {
        var getter = view && typeof view.getComputedStyle === 'function'
          ? view.getComputedStyle : globalThis.getComputedStyle;
        return typeof getter === 'function' ? getter.call(view, el) : null;
      } catch (error) {
        return null;
      }
    }
    function notRendered(el) {
      if (el === null || el === undefined || el.nodeType !== 1) return false;
      var style = styleOf(el);
      return style !== null && String(style.display).toLowerCase() === 'none';
    }
    var current = node;
    while (current && current.nodeType === 1) {
      if (notRendered(current)) return true;
      current = current.parentElement;
    }
    var frame = view && view.frameElement;
    while (frame && frame.nodeType === 1) {
      var frameView = frame.ownerDocument && frame.ownerDocument.defaultView;
      if (frameView && frameView !== view && typeof frameView.getComputedStyle === 'function') {
        var frameStyle = null;
        try { frameStyle = frameView.getComputedStyle(frame); } catch (error) {}
        if (frameStyle !== null && String(frameStyle.display).toLowerCase() === 'none') {
          return true;
        }
      }
      if (notRendered(frame)) return true;
      frame = frameView && frameView.frameElement;
    }
    var offset = 0;
    var element = node;
    while (element && element.nodeType === 1) {
      var sibling = element.previousElementSibling;
      while (sibling) {
        var style = styleOf(sibling);
        if (style !== null) {
          var display = String(style.display || '').toLowerCase();
          // Inline-level siblings share lines rather than stacking, so their
          // heights do not push the image past the viewport.
          if (display !== 'inline' && display !== 'inline-block' &&
              display !== 'inline-flex' && display !== 'inline-grid') {
            var height = parseFloat(style.height);
            if (height > 0) offset += height;
          }
        }
        sibling = sibling.previousElementSibling;
      }
      element = element.parentElement;
    }
    var viewport = view && typeof view.innerHeight === 'number' ? view.innerHeight : 768;
    return offset > viewport;
  }
  function loadedImageMap() {
    var root = globalThis;
    try {
      if (globalThis.top && globalThis.top !== globalThis) root = globalThis.top;
    } catch (error) {}
    var map = root.__zipLoadedImages;
    if (map === undefined || map === null || typeof map !== 'object') {
      map = Object.create(null);
      try { root.__zipLoadedImages = map; } catch (error) {}
    }
    return map;
  }
  // SVG `use` external references: a local `#id` reference reports nothing,
  // while an external SVG that parses reports `load` and a missing or broken
  // one reports `error`.
  var USE_STATE = new WeakMap();
  var USE_SEQ = 0;
  function svgUseHref(node) {
    var href = null;
    try { href = node.getAttribute('href'); } catch (error) { href = null; }
    if (href === null || href === undefined) {
      try {
        href = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      } catch (error) { href = null; }
    }
    if (href === null || href === undefined) {
      try { href = node.getAttribute('xlink:href'); } catch (error) { href = null; }
    }
    if (href === null || href === undefined) return null;
    return String(href).trim();
  }
  function fireUseEvent(node, type) {
    var document_ = node.ownerDocument || globalThis.document;
    var view = document_ === null || document_ === undefined
      ? null : document_.defaultView;
    try {
      if (typeof node.dispatchEvent === 'function') {
        node.dispatchEvent(new Event(type));
      }
    } catch (error) { report(error, view); }
    var handler = node['on' + type];
    if (typeof handler === 'function') {
      try {
        if (typeof globalThis.__zipInvokeEventHandler === 'function') {
          globalThis.__zipInvokeEventHandler(handler, node, new Event(type));
        } else {
          handler.call(node, new Event(type));
        }
      } catch (error) { report(error, view); }
    }
  }
  function startUseLoad(node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
        node.localName !== 'use' || node.namespaceURI !== SVG) {
      return;
    }
    if (node.isConnected !== true) return;
    var href = svgUseHref(node);
    USE_SEQ += 1;
    var seq = USE_SEQ;
    USE_STATE.set(node, seq);
    function current() { return USE_STATE.get(node) === seq; }
    if (href === null || href === '' || href.charAt(0) === '#') {
      return;
    }
    var document_ = node.ownerDocument || globalThis.document;
    var base = document_ && document_.baseURI ? document_.baseURI :
      (globalThis.location && globalThis.location.href ? globalThis.location.href : '');
    function scheduleEvent(type) {
      // A document that changes the reference in the same task cancels the
      // event of the request that was in flight.
      setTimeout(function () {
        if (current()) fireUseEvent(node, type);
      }, 0);
    }
    var url = null;
    try { url = new URL(href, base).href; } catch (error) {
      scheduleEvent('error');
      return;
    }
    if (url.indexOf('data:') === 0) {
      Promise.resolve().then(function () { scheduleEvent('error'); });
      return;
    }
    if (typeof globalThis.fetch !== 'function') {
      scheduleEvent('error');
      return;
    }
    try {
      fetch(url).then(function (response) {
        if (!current()) return;
        if (!response || !response.ok) {
          scheduleEvent('error');
          return;
        }
        var contentType = '';
        try {
          contentType = response.headers && typeof response.headers.get === 'function'
            ? String(response.headers.get('content-type') || '') : '';
        } catch (error) { contentType = ''; }
        if (contentType.toLowerCase().indexOf('image/svg+xml') < 0) {
          scheduleEvent('error');
          return;
        }
        if (typeof response.text === 'function') {
          return response.text().then(function (text) {
            if (!current()) return;
            if (String(text).indexOf('<svg') < 0) scheduleEvent('error');
            else scheduleEvent('load');
          }, function () {
            if (current()) scheduleEvent('error');
          });
        }
        scheduleEvent('load');
      }, function () {
        if (current()) scheduleEvent('error');
      });
    } catch (error) {
      if (current()) scheduleEvent('error');
    }
  }

  function startImageLoad(node, retried, reuse) {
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
      var fetcher = typeof globalThis.__zipFetchImage === 'function'
        ? function (target, init) {
            return globalThis.__zipFetchImage(target, init, node, cspStack);
          }
        : (typeof globalThis.__zipFetchReadable === 'function'
          ? globalThis.__zipFetchReadable : globalThis.fetch);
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
  globalThis.__zipImageStoredCurrentSrc = function (node) {
    return IMAGE_CURRENT_SRC.has(node) ? IMAGE_CURRENT_SRC.get(node) : null;
  };
  globalThis.__zipImageReload = function (node) {
    startImageLoad(node);
  };
  globalThis.__zipImageComplete = function (node) {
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
  globalThis.__zipImageConnected = function (nodes) {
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
  globalThis.__zipDocumentConnected = function (document_) {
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
  globalThis.__zipDocumentOpened = function (document) {
    if (document !== null && typeof document === 'object') {
      var epoch = document.__zipLoadEpoch;
      document.__zipLoadEpoch = (typeof epoch === 'number' ? epoch : 0) + 1;
    }
  };

  // `moveBefore` moves a node without the insertion steps of `insertBefore`,
  // so the host sets this flag around the tree writes of a move.
  globalThis.__zipSuppressConnection = false;

  // Prepares the scripts under `nodes` after an insertion other than a plain
  // tree write. A disconnected script waits for its connection.
  globalThis.__zipPrepareScripts = function (nodes) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (child.nodeType === 1 && child.localName === 'script') {
          prepare(child);
        }
      });
    }
  };

  globalThis.__zipPostConnection = function (parent, nodes) {
    if (globalThis.__zipSuppressConnection === true) {
      return;
    }
    if (parent !== null && parent !== undefined && parent.nodeType === 1 &&
        parent.localName === 'script') {
      prepare(parent);
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (child.nodeType === 1) {
          var styleValue = typeof child.getAttribute === 'function'
            ? child.getAttribute('style') : null;
          if (styleValue !== null && styleValue !== undefined &&
              typeof globalThis.__zipStyleAttributeSet === 'function' &&
              child.__zipCSPBlockedStyleAttr !== String(styleValue) &&
              child.__zipCSSOMStyleAttr !== String(styleValue)) {
            globalThis.__zipStyleAttributeSet(child, 'style', String(styleValue));
          }
        }
        if (child.nodeType === 1 &&
            (child.localName === 'iframe' || child.localName === 'frame' ||
           child.localName === 'object' || child.localName === 'embed') &&
            typeof globalThis.__zipFrameInsert === 'function') {
          globalThis.__zipFrameInsert(child);
        }
        if (child.nodeType === 1 && child.localName === 'meta') {
          processMeta(child);
        }
        if (child.nodeType === 1 && child.localName === 'link' &&
            typeof globalThis.__zipProcessLink === 'function') {
          globalThis.__zipProcessLink(child);
        }
        if (child.nodeType === 1 && child.localName === 'style' &&
            typeof globalThis.__zipProcessStyle === 'function') {
          globalThis.__zipProcessStyle(child);
        }
        if (child.nodeType === 7 &&
            typeof globalThis.__zipProcessStylesheetPI === 'function') {
          globalThis.__zipProcessStylesheetPI(child);
        }
        if (child.nodeType === 1 && child.localName === 'script') {
          prepare(child);
        }
        if (child.nodeType === 1 &&
            typeof globalThis.__zipCSPCheckElementHandlers === 'function') {
          globalThis.__zipCSPCheckElementHandlers(child, false);
        }
        if (child.nodeType === 1 && (child.localName === 'img' ||
            (child.localName === 'image' && child.namespaceURI === 'http://www.w3.org/2000/svg'))) {
          startImageLoad(child);
        }
        if (child.nodeType === 1 &&
            (child.localName === 'audio' || child.localName === 'video')) {
          if (typeof globalThis.__zipStartMediaLoad === 'function') {
            globalThis.__zipStartMediaLoad(child);
          }
        } else if (child.nodeType === 1 && child.localName === 'source' &&
            child.parentNode !== null && child.parentNode !== undefined &&
            (child.parentNode.localName === 'audio' ||
             child.parentNode.localName === 'video') &&
            typeof globalThis.__zipStartMediaLoad === 'function') {
          globalThis.__zipStartMediaLoad(child.parentNode);
        }
        if (child.nodeType === 1 && child.localName === 'use' &&
            child.namespaceURI === 'http://www.w3.org/2000/svg') {
          startUseLoad(child);
        }
      });
    }
    // Elements that became connected upgrade and run `connectedCallback`.
    if (globalThis.__zipCustomElementsActive === true &&
        typeof globalThis.__zipCustomElementConnected === 'function') {
      globalThis.__zipCustomElementConnected(nodes);
    }
  };

  // An attribute change of a script element can make it runnable: removing a
  // data-block `type` turns a connected script with a source into a classic
  // one, and the standard prepares that script now.
  globalThis.__zipScriptAttributeChanged = function (node, name) {
    var attribute = name === undefined || name === null ? '' : String(name).toLowerCase();
    if ((attribute === 'type' || attribute === 'language') &&
        externalSource(node) === null) {
      // An inline script waits for a text write before it runs: changing its
      // type alone does not prepare it.
      return;
    }
    prepare(node);
  };

  // Changing `name` or `content` of a connected referrer meta updates the
  // policy of its own document, as a new insertion does.
  globalThis.__zipMetaAttributeChanged = function (node) {
    if (node !== null && typeof node === 'object' && node.nodeType === 1 &&
        node.localName === 'meta' && node.isConnected === true) {
      processMeta(node);
    }
  };

  // `script.text` reflects the child text content of the script element, as
  // the HTML standard says. A parsed script keeps `Element.prototype`, so the
  // accessor goes there and checks the tag. Another element's `text` (the
  // obsolete `body.text`, for example) comes from the attribute reflection
  // module, which installed its accessor first; this one keeps it reachable
  // for every tag that is not a script.
  // (The accessor is installed after the node surface, so it reads the
  // `textContent` accessor that the bindings installed.)
  var previousText = Object.getOwnPropertyDescriptor(Element.prototype, 'text');
  var scriptTextDescriptor = {
    get: function () {
      if (this.localName !== 'script') {
        if (previousText !== undefined && typeof previousText.get === 'function') {
          return previousText.get.call(this);
        }
        return undefined;
      }
      var text = globalThis.__zipNodeRead(this, 'textContent');
      return typeof text === 'string' ? text : '';
    },
    set: function (value) {
      if (this.localName !== 'script') {
        if (previousText !== undefined && typeof previousText.set === 'function') {
          previousText.set.call(this, value);
        }
        return;
      }
      globalThis.__zipSetTextContent(
        this, value === null || value === undefined ? '' : String(value));
    },
    configurable: true, enumerable: true
  };
  // `text` belongs to script and body, not to every Element: SVG elements
  // keep `Element.prototype`, so the accessor sits on the HTML prototypes.
  if (typeof globalThis.HTMLScriptElement === 'function') {
    Object.defineProperty(globalThis.HTMLScriptElement.prototype, 'text', scriptTextDescriptor);
  }
  if (previousText !== undefined && typeof globalThis.HTMLBodyElement === 'function') {
    Object.defineProperty(globalThis.HTMLBodyElement.prototype, 'text', previousText);
  }
  // The option element keeps its own `text` accessor on Element.prototype,
  // which returns undefined for every other tag.
})();
"#;

/// The image source selection: the `srcset` and `sizes` parser and the
/// candidate selection used by the image loader above.
const IMAGE_SOURCE: &str = include_str!("image_source.js");

/// Installs the post-connection hook into the realm.
///
/// The `innerText` and `outerText` accessors belong to the `interfaces`
/// module, which installs them before this one.
///
/// Compiles the JavaScript of the module. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the connection classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the connection classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the connection classes"))?;
    let image_source = string(scope, IMAGE_SOURCE)
        .ok_or_else(|| error("cannot allocate the image source module"))?;
    let image_script = v8::Script::compile(scope, image_source, None)
        .ok_or_else(|| error("cannot compile the image source module"))?;
    image_script
        .run(scope)
        .ok_or_else(|| error("cannot install the image source module"))?;
    let global = scope.get_current_context().global(scope);
    super::bindings::set_function(scope, global, "__zipScriptHasStarted", script_has_started);
    super::bindings::set_function(scope, global, "__zipScriptMarkStarted", script_mark_started);
    super::bindings::set_function(scope, global, "__zipScriptForceAsync", script_force_async);
    super::bindings::set_function(
        scope,
        global,
        "__zipScriptSetForceAsync",
        script_set_force_async,
    );
    super::bindings::set_function(scope, global, "__zipLoadScriptSource", load_script_source);
    super::bindings::set_function(scope, global, "__zipEvalModuleScript", eval_module_script);
    Ok(())
}

/// Runs `__zipLoadScriptSource`: the text, MIME type and nosniff flag of an
/// external script, or undefined.
///
/// A `data:` URL is decoded here; any other URL comes from the host script
/// loader. The engine reads no file and opens no socket itself.
fn load_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let (text, content_type, nosniff, final_url) = if url.starts_with("data:") {
        let data = Url::parse(&url)
            .ok()
            .and_then(|parsed| DataUrl::parse(&parsed).ok().flatten());
        match data {
            Some(data) => (
                String::from_utf8(data.bytes().to_vec()).ok(),
                Some(data.content_type().to_owned()),
                false,
                String::new(),
            ),
            None => (None, None, false, String::new()),
        }
    } else {
        let request = crate::ScriptRequest {
            url,
            referrer: (!page.is_empty()).then_some(page),
            referrer_policy: if policy.is_empty() {
                "strict-origin-when-cross-origin".to_owned()
            } else {
                policy
            },
        };
        match crate::load_script_resource(&request) {
            Some(source) => (
                Some(source.text),
                source.content_type,
                source.nosniff,
                source.url,
            ),
            None => (None, None, false, String::new()),
        }
    };
    let Some(text) = text else {
        return;
    };
    let Some(text_value) = string(scope, &text) else {
        return;
    };
    let array = Array::new(scope, 4);
    array.set_index(scope, 0, text_value.into());
    if let Some(content_type) = content_type
        && let Some(value) = string(scope, &content_type)
    {
        array.set_index(scope, 1, value.into());
    }
    array.set_index(scope, 2, v8::Boolean::new(scope, nosniff).into());
    if !final_url.is_empty()
        && let Some(value) = string(scope, &final_url)
    {
        array.set_index(scope, 3, value.into());
    }
    return_value.set(array.into());
}

/// Evaluates an inline module script in the current realm.
///
/// Arguments:
/// - 0: the script element (Node wrapper)
/// - 1: the module source text (string)
///
/// The function reads baseURI, URL, and referrer policy from the document
/// of the script element.
///
/// Returns an error message string if evaluation fails, or undefined on success.
fn eval_module_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = arguments.get(0);
    let source = arguments.get(1).to_rust_string_lossy(scope);

    // Get the document of the script element
    let global = scope.get_current_context().global(scope);
    let document_obj = if let Some(node_obj) = node.to_object(scope) {
        super::bindings::string(scope, "ownerDocument")
            .and_then(|key| node_obj.get(scope, key.into()))
    } else {
        None
    }
    .or_else(|| {
        super::bindings::string(scope, "document").and_then(|key| global.get(scope, key.into()))
    })
    .and_then(|v| v.to_object(scope));

    let (base, page, policy) = if let Some(document) = document_obj {
        let base = super::bindings::string(scope, "baseURI")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty())
            .unwrap_or_default();

        let page = super::bindings::string(scope, "URL")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty() && s != "about:blank")
            .unwrap_or_else(|| base.clone());

        let policy = super::bindings::string(scope, "__zipReferrerPolicy")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "strict-origin-when-cross-origin".to_string());

        (base, page, policy)
    } else {
        (
            "".to_string(),
            "".to_string(),
            "strict-origin-when-cross-origin".to_string(),
        )
    };

    let result = crate::es_modules::evaluate_module(scope, &source, &base, &page, &policy);
    if let Err(error) = result {
        if let Some(msg) = string(scope, &error.message) {
            return_value.set(msg.into());
        }
    }
}
fn script_has_started(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let started = STARTED_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()));
    return_value.set(v8::Boolean::new(scope, started).into());
}

/// Marks a script element as started.
fn script_mark_started(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    STARTED_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Returns whether a script element has the force async flag set.
fn script_force_async(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let forced = FORCE_ASYNC_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()));
    return_value.set(v8::Boolean::new(scope, forced).into());
}

/// Sets or clears the force async flag of a script element.
fn script_set_force_async(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let value = arguments.get(1).boolean_value(scope);
    FORCE_ASYNC_SCRIPTS.with(|cell| {
        let mut forced = cell.borrow_mut();
        if value {
            forced.insert(node.get());
        } else {
            forced.remove(&node.get());
        }
    });
}

/// Marks a script element as having the force async flag set.
pub(crate) fn mark_script_force_async(node: NodeId) {
    FORCE_ASYNC_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Returns whether a script element has the force async flag set.
pub(crate) fn script_has_force_async(node: NodeId) -> bool {
    FORCE_ASYNC_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()))
}

/// Marks every script element under `root` as already started.
///
/// A host runs the scripts of a parsed document itself, so a later tree write
/// that connects such a script must not run it a second time.
pub(crate) fn mark_subtree(root: NodeId) {
    let scripts = super::with_session(|session| {
        let document = &session.document;
        let mut scripts = Vec::new();
        let mut stack = vec![root];
        while let Some(current) = stack.pop() {
            let Some(node) = document.node(current) else {
                continue;
            };
            if let Some(element) = node.data().as_element()
                && element.name() == "script"
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
            {
                // An empty script without a source did not start: a later
                // write of text into it still runs it.
                let has_source = element.attributes().iter().any(|attribute| {
                    attribute.name() == "src"
                        || (element.namespace() == Namespace::Svg && attribute.name() == "href")
                });
                let has_text = !document
                    .text_content(current)
                    .unwrap_or_default()
                    .is_empty();
                if has_source || has_text {
                    scripts.push(current.get());
                }
            }
            if matches!(node.data(), zip_dom::NodeData::TemplateContents) {
                continue;
            }
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
        scripts
    })
    .unwrap_or_default();
    STARTED_SCRIPTS.with(|cell| {
        let mut started = cell.borrow_mut();
        for id in scripts {
            started.insert(id);
        }
    });
}

/// Returns whether a script element already started.
pub(crate) fn script_started(node: NodeId) -> bool {
    STARTED_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()))
}

/// Marks a cloned script element as already started.
pub(crate) fn mark_script_started(node: NodeId) {
    STARTED_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Drops the started and force async sets with the realms of the page.
pub(crate) fn clear() {
    STARTED_SCRIPTS.clear_active();
    FORCE_ASYNC_SCRIPTS.clear_active();
}

/// Tells the connection module that an attribute of an image or a `source`
/// element changed, so the element selects its source again and loads it.
///
/// Only the attributes that take part in source selection reach the
/// JavaScript hook; every other attribute write returns after the name check.
pub(crate) fn image_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !(name.eq_ignore_ascii_case("src")
        || name.eq_ignore_ascii_case("srcset")
        || name.eq_ignore_ascii_case("sizes")
        || name.eq_ignore_ascii_case("loading")
        || name.eq_ignore_ascii_case("media")
        || name.eq_ignore_ascii_case("type")
        || name.eq_ignore_ascii_case("href")
        || name.eq_ignore_ascii_case("xlink:href"))
    {
        return;
    }
    let is_image = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "img" | "source")
                    || (element.name() == "image" && element.namespace() == zip_dom::Namespace::Svg)
                    || (element.name() == "use" && element.namespace() == zip_dom::Namespace::Svg)
            })
    })
    .unwrap_or(false);
    if !is_image {
        return;
    }
    let media = super::with_session(|session| {
        let document = &session.document;
        let element = document
            .node(node)
            .and_then(|node| node.data().as_element())?;
        if matches!(element.name(), "audio" | "video") {
            return Some(node);
        }
        if element.name() == "source" {
            let parent = document.node(node)?.parent()?;
            let parent_element = document.node(parent)?.data().as_element()?;
            if matches!(parent_element.name(), "audio" | "video") {
                return Some(parent);
            }
        }
        None
    })
    .flatten();
    if let Some(media_node) = media {
        let global = scope.get_current_context().global(scope);
        let Some(key) = string(scope, "__zipStartMediaLoad") else {
            return;
        };
        let Some(hook) = global
            .get(scope, key.into())
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
        else {
            return;
        };
        let object = node_object(scope, media_node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        hook.call(&try_catch, global.into(), &[object.into()]);
        return;
    }
    let global = scope.get_current_context().global(scope);
    let is_use = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.name() == "use" && element.namespace() == zip_dom::Namespace::Svg
            })
    })
    .unwrap_or(false);
    let hook_name = if is_use {
        "__zipUseSourceChanged"
    } else if name.eq_ignore_ascii_case("loading") {
        "__zipImageResume"
    } else {
        "__zipImageSourceChanged"
    };
    let Some(key) = string(scope, hook_name) else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the connection module that `name` or `content` of a meta element
/// changed, so a connected `<meta name=referrer>` updates its document policy.
///
/// Only a meta element reaches the JavaScript hook, so ordinary attribute
/// writes pay one session lookup.
pub(crate) fn meta_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.eq_ignore_ascii_case("name")
        && !name.eq_ignore_ascii_case("content")
        && !name.eq_ignore_ascii_case("http-equiv")
    {
        return;
    }
    let is_meta = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "meta")
    })
    .unwrap_or(false);
    if !is_meta {
        return;
    }
    invoke_meta_hook(scope, node);
}

/// Calls the parser element hook with the wrapper of one node.
pub(crate) fn parser_element_connected(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipParserElementConnected") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Calls the JavaScript meta hook with the wrapper of one node.
fn invoke_meta_hook(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipMetaAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the connection module that an attribute of a script element changed.
///
/// The standard prepares a script when its `src`, `type` or `language`
/// attribute changes, including removal. Only a script element reaches the
/// JavaScript hook, so ordinary attribute writes pay one session lookup.
pub(crate) fn script_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if name.eq_ignore_ascii_case("nonce") {
        let global = scope.get_current_context().global(scope);
        if let Some(key) = string(scope, "__zipSyncNonceFromAttribute")
            && let Some(hook) = global
                .get(scope, key.into())
                .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
        {
            let object = node_object(scope, node);
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            let _ = hook.call(&try_catch, global.into(), &[object.into()]);
        }
    }
    if !name.eq_ignore_ascii_case("src")
        && !name.eq_ignore_ascii_case("type")
        && !name.eq_ignore_ascii_case("language")
        && !name.eq_ignore_ascii_case("href")
        && !name.eq_ignore_ascii_case("xlink:href")
    {
        return;
    }
    let is_script = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "script")
    })
    .unwrap_or(false);
    if !is_script {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipScriptAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}

/// Prepares the scripts of the nodes one insertion put in the tree.
pub(crate) fn prepare_scripts(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipPrepareScripts") else {
        return;
    };
    let Some(hook) = global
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
    hook.call(&try_catch, global.into(), &[array.into()]);
}

/// Runs the post-connection steps of a tree write.
///
/// `parent` is the node the write landed in, and `nodes` are the nodes that
/// landed, in tree order. A frame with no script hook does nothing.
/// Reports whether one subtree can hold a node with post-connection work.
fn subtree_needs_connection(
    document: &zip_dom::Document,
    root: NodeId,
    custom_or_shadow: bool,
) -> bool {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            return true;
        };
        if matches!(node.data(), zip_dom::NodeData::TemplateContents) {
            continue;
        }
        if matches!(node.data(), zip_dom::NodeData::ProcessingInstruction(_)) {
            return true;
        }
        if let Some(element) = node.data().as_element() {
            if custom_or_shadow {
                return true;
            }
            if element
                .attributes()
                .iter()
                .any(|attribute| attribute.name() == "style")
            {
                return true;
            }
            let name = element.name();
            if matches!(
                name,
                "script"
                    | "iframe"
                    | "frame"
                    | "meta"
                    | "link"
                    | "img"
                    | "style"
                    | "audio"
                    | "video"
                    | "source"
            ) {
                return true;
            }
            if matches!(name, "image" | "use") && element.namespace() == zip_dom::Namespace::Svg {
                return true;
            }
            if name == "template" {
                continue;
            }
        }
        for child in node.children() {
            stack.push(*child);
        }
    }
    false
}

/// Reports whether a tree write can need the JavaScript post-connection hook.
fn needs_post_connection(parent: NodeId, nodes: &[NodeId]) -> bool {
    let custom_or_shadow = super::custom_elements::active() || super::shadow::active();
    super::with_session(|session| {
        let document = &session.document;
        let parent_is_script = document
            .node(parent)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "script");
        if parent_is_script {
            return true;
        }
        nodes
            .iter()
            .any(|node| subtree_needs_connection(document, *node, custom_or_shadow))
    })
    .unwrap_or(true)
}

pub(crate) fn post_connection(scope: &mut PinScope<'_, '_>, parent: NodeId, nodes: &[NodeId]) {
    if !needs_post_connection(parent, nodes) {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipPostConnection") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let parent_object = node_object(scope, parent);
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[parent_object.into(), array.into()],
    );
}
