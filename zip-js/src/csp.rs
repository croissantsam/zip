//! Content Security Policy parsing and enforcement.
//!
//! The policy list of a document holds the parsed policies from the HTTP
//! header and from `<meta http-equiv="Content-Security-Policy">`. The module
//! offers checks for scripts, styles, images and fetch requests, and fires
//! `securitypolicyviolation` events for blocked loads.

use super::bindings::{error, node_object, string};
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// The policy model, matching and violation events.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipCSPClasses === true) {
    return;
  }
  globalThis.__zipCSPClasses = true;

  function splitPolicyList(text) {
    var parts = [];
    var current = '';
    var quote = '';
    for (var index = 0; index < text.length; index++) {
      var ch = text.charAt(index);
      if (quote !== '') {
        current += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
        continue;
      }
      if (ch === ',') {
        parts.push(current);
        current = '';
        continue;
      }
      current += ch;
    }
    parts.push(current);
    return parts;
  }

  function parsePolicy(raw, disposition) {
    var directives = Object.create(null);
    var parts = String(raw).split(';');
    for (var index = 0; index < parts.length; index++) {
      var text = parts[index].trim();
      if (text === '') continue;
      var tokens = text.split(/[\t\n\f\r ]+/);
      if (tokens.length === 0) continue;
      var name = tokens.shift().toLowerCase();
      if (name === '' || Object.prototype.hasOwnProperty.call(directives, name)) {
        continue;
      }
      var invalidValue = false;
      for (var tokenIndex = 0; tokenIndex < tokens.length && !invalidValue; tokenIndex++) {
        var tokenText = String(tokens[tokenIndex]);
        for (var charIndex = 0; charIndex < tokenText.length; charIndex++) {
          var code = tokenText.charCodeAt(charIndex);
          if (code > 0x7f || code === 0x0b) {
            invalidValue = true;
            break;
          }
        }
      }
      if (invalidValue) continue;
      directives[name] = tokens;
    }
    return {
      raw: String(raw).trim(),
      directives: directives,
      disposition: disposition === 'report-only' ? 'report-only' : 'enforce'
    };
  }

  function reportCleanBlockedUrl(value) {
    var text = String(value === undefined || value === null ? '' : value);
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return text.split('#')[0];
    try {
      var parsed = new URL(text);
      parsed.username = '';
      parsed.password = '';
      parsed.hash = '';
      return parsed.href;
    } catch (error) {
      return text.split('#')[0];
    }
  }

  var POLICY_LISTS = new WeakMap();

  function policiesOf(document_) {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object') {
      return [];
    }
    var list = null;
    try {
      list = document_.__zipCSPPolicies;
    } catch (error) {
      list = null;
    }
    if (!Array.isArray(list)) {
      list = POLICY_LISTS.get(document_);
      if (!Array.isArray(list)) list = [];
      try {
        document_.__zipCSPPolicies = list;
      } catch (error) {}
    }
    if (Array.isArray(list)) POLICY_LISTS.set(document_, list);
    return list;
  }

  globalThis.__zipCSPParse = function (text, disposition) {
    var result = [];
    if (typeof text !== 'string' || text.trim() === '') return result;
    var raws = splitPolicyList(text);
    for (var index = 0; index < raws.length; index++) {
      var raw = raws[index].trim();
      if (raw === '') continue;
      result.push(parsePolicy(raw, disposition));
    }
    return result;
  };

  globalThis.__zipCSPAddPolicy = function (document_, text, disposition, source) {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object' || typeof text !== 'string' ||
        text.trim() === '') {
      return;
    }
    if (source === 'header') document_.__zipCSPHasHeaderPolicy = true;
    var list = policiesOf(document_);
    if (!Array.isArray(list)) list = [];
    var parsed = globalThis.__zipCSPParse(text, disposition);
    if (!Array.isArray(parsed)) parsed = [];
    for (var index = 0; index < parsed.length; index++) {
      var policy = parsed[index];
      var duplicate = false;
      for (var existing = 0; existing < list.length; existing++) {
        if (list[existing].raw === policy.raw &&
            list[existing].disposition === policy.disposition) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) list.push(policy);
      if (policy.disposition !== 'report-only' &&
          Object.prototype.hasOwnProperty.call(policy.directives,
            'upgrade-insecure-requests')) {
        document_.__zipUpgradeInsecureRequests = true;
      }
      if (policy.disposition !== 'report-only' &&
          Object.prototype.hasOwnProperty.call(policy.directives,
            'block-all-mixed-content')) {
        document_.__zipBlockAllMixedContent = true;
      }
    }
  };

  function documentUrl(document_) {
    if (document_ !== null && document_ !== undefined &&
        typeof document_.URL === 'string' && document_.URL !== '' &&
        document_.URL !== 'about:blank' && document_.URL !== 'about:srcdoc') {
      return document_.URL;
    }
    try {
      if (globalThis.parent && globalThis.parent !== globalThis &&
          globalThis.parent.location &&
          typeof globalThis.parent.location.href === 'string' &&
          globalThis.parent.location.href !== 'about:blank' &&
          globalThis.parent.location.href !== 'about:srcdoc') {
        return globalThis.parent.location.href;
      }
    } catch (error) {}
    try {
      var loc = globalThis.location && globalThis.location.href;
      if (typeof loc === 'string' && loc !== '' && loc !== 'about:blank' &&
          loc !== 'about:srcdoc') {
        return loc;
      }
    } catch (error) {}
    return '';
  }

  function absoluteUrl(value, document_) {
    var text = String(value === null || value === undefined ? '' : value);
    var base = documentUrl(document_);
    try {
      if (typeof URL === 'function') {
        return base === '' ? new URL(text).href : new URL(text, base).href;
      }
    } catch (error) {}
    return text;
  }

  function originOf(value) {
    try {
      if (typeof URL === 'function') {
        var parsed = new URL(value);
        if (parsed.origin && parsed.origin !== 'null') {
          return String(parsed.origin).replace(/\/$/, '');
        }
        if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
          return 'null';
        }
        return parsed.protocol + '//' + parsed.host;
      }
    } catch (error) {}
    return '';
  }

  function defaultPort(protocol) {
    if (protocol === 'http:') return '80';
    if (protocol === 'https:') return '443';
    if (protocol === 'ws:') return '80';
    if (protocol === 'wss:') return '443';
    if (protocol === 'ftp:') return '21';
    return '';
  }

  function sameOrigin(left, right) {
    var a = originOf(left);
    var b = originOf(right);
    return a !== '' && a !== 'null' && a === b;
  }

  function lowerTrim(value) {
    return String(value).trim().toLowerCase();
  }

  function isKeyword(token) {
    return token.length >= 2 && token.charAt(0) === "'" &&
      token.charAt(token.length - 1) === "'";
  }

  function isNonceable(node) {
    var names;
    try {
      names = typeof node.getAttributeNames === 'function' ? node.getAttributeNames() : [];
    } catch (error) { return true; }
    for (var index = 0; index < names.length; index++) {
      var name = String(names[index]).toLowerCase();
      if (name.indexOf('<script') >= 0 || name.indexOf('<style') >= 0 ||
          name.indexOf('<link') >= 0) return false;
      var value;
      try {
        value = typeof node.getAttribute === 'function' ? node.getAttribute(names[index]) : null;
      } catch (error) { value = null; }
      if (value !== null && value !== undefined) {
        value = String(value).toLowerCase();
        if (value.indexOf('<script') >= 0 || value.indexOf('<style') >= 0 ||
            value.indexOf('<link') >= 0) return false;
      }
    }
    return true;
  }

  function nonceMatches(list, node) {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    if (!isNonceable(node)) return false;
    var nonce = null;
    try {
      if (typeof node.nonce === 'string') nonce = node.nonce;
      if (nonce === null && typeof node.getAttribute === 'function') {
        nonce = node.getAttribute('nonce');
      }
    } catch (error) { nonce = null; }
    if (nonce === null || nonce === undefined) return false;
    nonce = String(nonce);
    if (nonce === '') return false;
    for (var index = 0; index < list.length; index++) {
      var token = list[index];
      if (token.slice(0, 7).toLowerCase() === "'nonce-" &&
          token.slice(-1) === "'") {
        if (token.slice(7, -1) === nonce) return true;
      }
    }
    return false;
  }

  function base64ToHex(value) {
    var binary;
    try {
      var normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
      if (normalized.length % 4 !== 0) {
        normalized += '===='.slice(normalized.length % 4);
      }
      binary = atob(normalized);
    } catch (error) {
      return null;
    }
    var hex = '';
    for (var index = 0; index < binary.length; index++) {
      var code = binary.charCodeAt(index);
      hex += (code < 16 ? '0' : '') + code.toString(16);
    }
    return hex.toLowerCase();
  }

  function inlineHashMatches(list, text) {
    if (typeof text !== 'string' || typeof globalThis.__zipCSPDigest !== 'function') {
      return false;
    }
    var computed = {};
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.length < 12 || token.charAt(0) !== "'" || token.charAt(token.length - 1) !== "'") {
        continue;
      }
      var inner = token.slice(1, -1);
      var dash = inner.indexOf('-');
      if (dash < 0) continue;
      var algorithm = inner.slice(0, dash).toLowerCase();
      if (algorithm !== 'sha256' && algorithm !== 'sha384' && algorithm !== 'sha512') {
        continue;
      }
      var expected = base64ToHex(inner.slice(dash + 1));
      if (expected === null) continue;
      if (computed[algorithm] === undefined) {
        computed[algorithm] = String(globalThis.__zipCSPDigest(algorithm, text)).toLowerCase();
      }
      if (computed[algorithm] === expected) return true;
    }
    return false;
  }

  function hostMatches(token, url, document_) {
    var target;
    try {
      target = typeof URL === 'function' ? new URL(url) : null;
    } catch (error) {
      return false;
    }
    if (target === null) return false;
    var scheme = '';
    var rest = token;
    var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(rest);
    if (schemeMatch !== null) {
      scheme = schemeMatch[1].toLowerCase() + ':';
      rest = rest.slice(schemeMatch[0].length);
    } else if (rest.slice(0, 2) === '//') {
      rest = rest.slice(2);
    }
    if (scheme !== '' && target.protocol !== scheme) return false;
    var slash = rest.indexOf('/');
    var hostPort = slash < 0 ? rest : rest.slice(0, slash);
    var pathPart = slash < 0 ? '' : rest.slice(slash);
    if (hostPort === '') return false;
    var host = hostPort;
    var port = '';
    if (hostPort.charAt(0) === '[') {
      var close = hostPort.indexOf(']');
      if (close < 0) return false;
      host = hostPort.slice(0, close + 1);
      if (hostPort.charAt(close + 1) === ':') {
        port = hostPort.slice(close + 2);
      }
    } else {
      var colon = hostPort.lastIndexOf(':');
      if (colon >= 0) {
        host = hostPort.slice(0, colon);
        port = hostPort.slice(colon + 1);
      }
    }
    host = host.toLowerCase();
    if (/^[0-9]+$/.test(port)) port = port.replace(/^0+(?=[0-9])/, '');
    var wildcard = host.slice(0, 2) === '*.';
    if (wildcard) host = host.slice(2);
    var targetHost = target.hostname.toLowerCase();
    if (wildcard) {
      if (targetHost === host) {
        // `*.host` matches subdomains in the standard.
      } else if (!targetHost.endsWith('.' + host)) {
        return false;
      }
    } else if (targetHost !== host) {
      return false;
    }
    if (port === '') {
      var actualPort = target.port || defaultPort(target.protocol);
      if (actualPort !== defaultPort(target.protocol) &&
          !(scheme === '' && actualPort !== '')) {
        // A host without a port matches its default port only.
      }
      if (target.port !== '' && target.port !== defaultPort(target.protocol)) {
        return false;
      }
    } else if (port === '*') {
      // Any port matches.
    } else if ((target.port || defaultPort(target.protocol)) !== port) {
      return false;
    }
    if (pathPart !== '' && pathPart !== '/') {
      var actualPath;
      try { actualPath = target.pathname; } catch (error) { actualPath = '/'; }
      if (pathPart.charAt(pathPart.length - 1) === '/') {
        if (actualPath.indexOf(pathPart) !== 0) return false;
      } else if (actualPath !== pathPart) {
        return false;
      }
    }
    return true;
  }

  function urlMatchesSource(url, token, document_) {
    if (url === '' || token === '') return false;
    var trimmed = token.trim();
    if (trimmed === '') return false;
    var lowered = trimmed.toLowerCase();
    if (isKeyword(lowered)) {
      if (lowered === "'none'") return false;
      if (lowered === "'self'") {
        return sameOrigin(url, documentUrl(document_));
      }
      if (lowered === "'unsafe-inline'" || lowered === "'unsafe-eval'" ||
          lowered === "'strict-dynamic'" || lowered === "'unsafe-hashes'" ||
          lowered === "'report-sample'" || lowered === "'wasm-unsafe-eval'" ||
          lowered.slice(0, 9) === "'nonce-" || lowered.slice(0, 7) === "'sha256-" ||
          lowered.slice(0, 7) === "'sha384-" || lowered.slice(0, 7) === "'sha512-") {
        return false;
      }
      return false;
    }
    if (trimmed === '*') {
      return /^(https?|wss?|ftp):/i.test(url);
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(trimmed)) {
      return url.toLowerCase().slice(0, lowered.length) === lowered;
    }
    return hostMatches(trimmed, url, document_);
  }

  function directiveFor(policy, name) {
    if (Object.prototype.hasOwnProperty.call(policy.directives, name)) {
      return {name: name, list: policy.directives[name]};
    }
    return null;
  }

  function directiveList(names) {
    for (var index = 0; index < names.length; index++) {
      if (names[index] !== null && names[index] !== undefined) {
        names.push(names[index]);
      }
    }
    return names;
  }

  function fetchDirectivesFor(kind) {
    if (kind === 'img' || kind === 'img-src') return ['img-src', 'default-src'];
    if (kind === 'connect' || kind === 'connect-src') return ['connect-src', 'default-src'];
    if (kind === 'style' || kind === 'style-src') return ['style-src-elem', 'style-src', 'default-src'];
    if (kind === 'script' || kind === 'script-src') return ['script-src-elem', 'script-src', 'default-src'];
    if (kind === 'frame' || kind === 'frame-src') return ['frame-src', 'child-src', 'default-src'];
    if (kind === 'font' || kind === 'font-src') return ['font-src', 'default-src'];
    if (kind === 'media' || kind === 'media-src') return ['media-src', 'default-src'];
    if (kind === 'object' || kind === 'object-src') return ['object-src', 'default-src'];
    if (kind === 'worker' || kind === 'worker-src') return ['worker-src', 'child-src', 'script-src', 'default-src'];
    if (kind === 'base-uri') return ['base-uri'];
    if (kind === 'form-action') return ['form-action'];
    if (kind === 'frame-ancestors') return ['frame-ancestors'];
    return [kind, 'default-src'];
  }

  function controllingDirective(policy, names) {
    for (var index = 0; index < names.length; index++) {
      var found = directiveFor(policy, names[index]);
      if (found !== null) return found;
    }
    return null;
  }

  function eventProperty(event, name, value) {
    try {
      Object.defineProperty(event, name, {
        value: value,
        enumerable: true,
        configurable: true,
        writable: true
      });
    } catch (error) {}
  }

  function stackPosition(document_, extra) {
    try {
      Error.stackTraceLimit = 50;
      var error = new Error();
      var stack = extra && typeof extra.stack === 'string' && extra.stack !== ''
        ? extra.stack
        : (typeof error.stack === 'string' ? error.stack : '');
      var doc = documentUrl(document_);
      var lines = stack.split('\n');
      var base = document_ && document_.__zipCurrentScriptPosition;
      var anonymous = null;
      var source = document_ && typeof document_.__zipSourceHTML === 'string'
        ? document_.__zipSourceHTML : '';
      var totalLines = source === '' ? 0 : source.split('\n').length;
      for (var index = 0; index < lines.length; index++) {
        var match = /((?:https?|file):\/\/[^\s()]+?):(\d+):(\d+)/.exec(lines[index]);
        if (match !== null) {
          if (match[1] === doc || match[1].split('?')[0] === doc.split('?')[0]) {
            return {sourceFile: match[1], lineNumber: Number(match[2]),
                    columnNumber: Number(match[3])};
          }
          continue;
        }
        var anon = /<anonymous>:(\d+):(\d+)/.exec(lines[index]);
        if (anon !== null) {
          var candidateLine = base && typeof base.lineNumber === 'number'
            ? base.lineNumber + Number(anon[1]) - 1 : 0;
          if (anonymous === null ||
              (candidateLine > 0 && totalLines > 0 && candidateLine <= totalLines)) {
            anonymous = anon;
            if (candidateLine > 0 && totalLines > 0 && candidateLine <= totalLines) {
              break;
            }
          }
        }
      }
      if (anonymous !== null && base &&
          typeof base.lineNumber === 'number') {
        var absoluteLine = base.lineNumber + Number(anonymous[1]) - 1;
        var columnNumber = Number(anonymous[2]);
        if (source !== '') {
          var sourceLines = source.split('\n');
          if (absoluteLine >= 1 && absoluteLine <= sourceLines.length) {
            var firstNonSpace = sourceLines[absoluteLine - 1].search(/\S/);
            if (firstNonSpace >= 0) columnNumber = firstNonSpace + 1;
          }
        }
        return {
          sourceFile: doc,
          lineNumber: absoluteLine,
          columnNumber: columnNumber
        };
      }
    } catch (error) {}
    return {};
  }

  globalThis.__zipCSPInlinePosition = function (document_, text) {
    return inlinePosition(document_, text);
  };

  function fireViolation(document_, policy, effective, blockedURI, extra) {
    if (document_ === null || document_ === undefined ||
        typeof document_.dispatchEvent !== 'function') {
      return;
    }
    var event;
    try {
      event = new Event('securitypolicyviolation', {
        bubbles: true,
        cancelable: false,
        composed: false
      });
    } catch (error) {
      event = new Event('securitypolicyviolation');
    }
    var referrer = '';
    try {
      if (typeof document_.referrer === 'string') referrer = document_.referrer;
    } catch (error) {}
    var sourceFile = extra && extra.sourceFile ? String(extra.sourceFile)
      : (documentUrl(document_) || '');
    var lineNumber = extra && extra.lineNumber ? Number(extra.lineNumber) : 0;
    var columnNumber = extra && extra.columnNumber ? Number(extra.columnNumber) : 0;
    if ((!extra || (!extra.lineNumber && !extra.columnNumber)) &&
        sourceFile !== '') {
      var position = stackPosition(document_, extra);
      if (position.sourceFile !== undefined) {
        if (!(extra && extra.sourceFile !== undefined)) {
          sourceFile = position.sourceFile;
        }
        lineNumber = position.lineNumber;
        columnNumber = position.columnNumber;
      }
    }
    var sample = extra && extra.sample ? String(extra.sample) : '';
    eventProperty(event, 'documentURI', documentUrl(document_) || (document_.URL || ''));
    eventProperty(event, 'blockedURI', blockedURI);
    eventProperty(event, 'violatedDirective', effective);
    eventProperty(event, 'effectiveDirective', effective);
    eventProperty(event, 'originalPolicy', policy.raw);
    eventProperty(event, 'disposition', policy.disposition);
    eventProperty(event, 'statusCode', 200);
    eventProperty(event, 'sample', sample);
    eventProperty(event, 'referrer', referrer);
    eventProperty(event, 'sourceFile', sourceFile);
    eventProperty(event, 'lineNumber', lineNumber);
    eventProperty(event, 'columnNumber', columnNumber);
    eventProperty(event, 'referrerPolicy', document_.__zipReferrerPolicy || '');
    var target = extra && extra.element && extra.element.nodeType === 1 &&
      extra.element.isConnected === true &&
      typeof extra.element.dispatchEvent === 'function'
      ? extra.element : document_;
    target.dispatchEvent(event);
  }

  function checkUrl(document_, kind, rawUrl, extra) {
    var url = absoluteUrl(rawUrl, document_);
    var directed = extra && extra.effective ? String(extra.effective) : null;
    var names = fetchDirectivesFor(kind);
    var effective = directed || names[0];
    var policies = policiesOf(document_);
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      if (directed !== null && directive.name !== directed &&
          directive.name !== effective && directive.name !== names[0]) {
        // The explicit directive still uses the selected fallback directive.
      }
      var allowed = false;
      if (extra && extra.element && nonceMatches(directive.list, extra.element)) {
        allowed = true;
      }
      for (var tokenIndex = 0; !allowed && tokenIndex < directive.list.length; tokenIndex++) {
        if (urlMatchesSource(url, directive.list[tokenIndex], document_)) {
          allowed = true;
          break;
        }
      }
      if (!allowed) {
        var violationDirective = directed || names[0];
        fireViolation(document_, policy, violationDirective, url.split('#')[0], extra);
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  }

  globalThis.__zipCSPAllowFetch = function (document_, kind, url, extra) {
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    return checkUrl(document_, kind, url, extra || {});
  };

  function inlinePosition(document_, text) {
    if (document_ === null || document_ === undefined ||
        typeof document_.__zipSourceHTML !== 'string' ||
        typeof text !== 'string' || text === '') {
      return {};
    }
    var source = document_.__zipSourceHTML;
    var cursor = typeof document_.__zipSourceCursor === 'number'
      ? document_.__zipSourceCursor : 0;
    var index = source.indexOf(text, cursor);
    if (index < 0) index = source.indexOf(text);
    if (index < 0) return {};
    document_.__zipSourceCursor = index + text.length;
    var line = 1;
    var column = 1;
    for (var at = 0; at < index; at++) {
      if (source.charAt(at) === '\n') {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
    }
    return {lineNumber: line, columnNumber: column};
  }

  globalThis.__zipCSPAllowInline = function (document_, kind, node, text, extra) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var names = kind === 'style-attr'
      ? ['style-src-attr', 'style-src', 'default-src']
      : kind === 'style'
        ? ['style-src-elem', 'style-src', 'default-src']
        : ['script-src-elem', 'script-src', 'default-src'];
    var effective = kind === 'style-attr' ? 'style-src-attr'
      : kind === 'style' ? 'style-src-elem' : 'script-src-elem';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var allowed = false;
      for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
        var token = String(directive.list[tokenIndex]).toLowerCase();
        if (token === "'unsafe-inline'") {
          allowed = true;
          break;
        }
      }
      if (!allowed && nonceMatches(directive.list, node)) {
        allowed = true;
      }
      if (!allowed && typeof text === 'string' &&
          inlineHashMatches(directive.list, text)) {
        allowed = true;
      }
      if (!allowed) {
        fireViolation(document_, policy, effective, 'inline', extra || {});
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  };

  globalThis.__zipCSPAllowScript = function (node, url, text) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_ = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try { node.__zipCSPInlinePosition = inlineExtra; } catch (error) {}
      return globalThis.__zipCSPAllowInline(document_, 'script', node, text || '', inlineExtra);
    }
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node
    });
  };

  globalThis.__zipCSPAllowStyle = function (node, url, text, kind) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_ = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra = inlineKind === 'style-attr' ||
          (inlineKind === 'style' && node.__zipParserInserted === true)
        ? inlinePosition(document_, text || '') : {};
      inlineStyleExtra.element = node;
      return globalThis.__zipCSPAllowInline(document_, inlineKind, node, text || '', inlineStyleExtra);
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node
    });
  };

  globalThis.__zipCSPInherit = function (parentDocument, childDocument) {
    if (parentDocument === null || parentDocument === undefined ||
        childDocument === null || childDocument === undefined) {
      return;
    }
    var policies = policiesOf(parentDocument);
    if (policies.length === 0) return;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      globalThis.__zipCSPAddPolicy(childDocument, policy.raw, policy.disposition,
        parentDocument.__zipCSPHasHeaderPolicy === true ? 'header' : undefined);
    }
  };

  // ----- Source list matching helpers -----

  function hasToken(list, wanted) {
    for (var index = 0; index < list.length; index++) {
      if (String(list[index]).trim().toLowerCase() === wanted) return true;
    }
    return false;
  }

  function hasNonceSource(list) {
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.slice(0, 7).toLowerCase() === "'nonce-" && token.slice(-1) === "'") {
        return true;
      }
    }
    return false;
  }

  function hasHashSource(list) {
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.charAt(0) === "'" && token.charAt(token.length - 1) === "'") {
        var inner = token.slice(1, -1).toLowerCase();
        if (inner.indexOf('sha256-') === 0 || inner.indexOf('sha384-') === 0 ||
            inner.indexOf('sha512-') === 0) {
          return true;
        }
      }
    }
    return false;
  }

  function hasStrictDynamic(list) {
    return (hasToken(list, "'strict-dynamic'") ||
            hasToken(list, "'strict-dynamic-url'")) &&
      (hasNonceSource(list) || hasHashSource(list) ||
       hasParseableUrlHash(list));
  }

  function nonceMatches(list, node) {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    if (!isNonceable(node)) return false;
    var nonce = null;
    try {
      if (typeof node.nonce === 'string') nonce = node.nonce;
      if (nonce === null && typeof node.getAttribute === 'function') {
        nonce = node.getAttribute('nonce');
      }
    } catch (error) { nonce = null; }
    if (nonce === null || nonce === undefined) return false;
    nonce = String(nonce).trim();
    if (nonce === '') return false;
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.slice(0, 7).toLowerCase() === "'nonce-" &&
          token.slice(-1) === "'") {
        if (token.slice(7, -1) === nonce) return true;
      }
    }
    return false;
  }

  function effectivePortValue(protocol) {
    if (protocol === 'http:' || protocol === 'ws:') return '80';
    if (protocol === 'https:' || protocol === 'wss:') return '443';
    if (protocol === 'ftp:') return '21';
    return '';
  }

  function effectivePortOf(url) {
    if (url.port !== '') return String(url.port);
    return effectivePortValue(url.protocol);
  }

  function schemeMatches(sourceScheme, targetScheme) {
    if (sourceScheme === targetScheme) return true;
    if (sourceScheme === 'http:' && targetScheme === 'https:') return true;
    if (sourceScheme === 'ws:' && targetScheme === 'wss:') return true;
    return false;
  }

  function selfMatches(url, document_) {
    var docValue = documentUrl(document_);
    if (docValue === '') return false;
    var target;
    var docUrl;
    try {
      target = new URL(url);
      docUrl = new URL(docValue);
    } catch (error) {
      return false;
    }
    var targetProtocol = target.protocol;
    var docProtocol = docUrl.protocol;
    if (targetProtocol === 'data:' || targetProtocol === 'blob:' ||
        targetProtocol === 'filesystem:' || targetProtocol === 'javascript:' ||
        targetProtocol === 'about:') {
      return false;
    }
    if (docProtocol === 'data:' || docProtocol === 'blob:' ||
        docProtocol === 'filesystem:' || docProtocol === 'about:') {
      return false;
    }
    if (target.hostname.toLowerCase() !== docUrl.hostname.toLowerCase()) {
      return false;
    }
    if (effectivePortOf(target) !== effectivePortOf(docUrl)) return false;
    if (targetProtocol === docProtocol) return true;
    function base(scheme) {
      if (scheme === 'ws:') return 'http:';
      if (scheme === 'wss:') return 'https:';
      return scheme;
    }
    var targetBase = base(targetProtocol);
    var docBase = base(docProtocol);
    if (targetBase === docBase) return true;
    if (docBase === 'http:' && targetBase === 'https:') return true;
    return false;
  }

  function hostMatches(token, url, document_) {
    var target;
    try {
      target = new URL(url);
    } catch (error) {
      return false;
    }
    var scheme = '';
    var rest = String(token);
    var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(rest);
    if (schemeMatch !== null) {
      scheme = schemeMatch[1].toLowerCase() + ':';
      rest = rest.slice(schemeMatch[0].length);
    } else if (rest.slice(0, 2) === '//') {
      rest = rest.slice(2);
    }
    if (scheme !== '') {
      if (!schemeMatches(scheme, target.protocol)) return false;
    } else {
      var docScheme = '';
      try {
        docScheme = new URL(documentUrl(document_)).protocol;
      } catch (error) { docScheme = ''; }
      if (docScheme !== '') {
        if (!schemeMatches(docScheme, target.protocol)) {
          if (!(docScheme === 'http:' &&
                (target.protocol === 'ws:' || target.protocol === 'wss:')) &&
              !(docScheme === 'https:' && target.protocol === 'wss:')) {
            return false;
          }
        }
      }
    }
    var slash = rest.indexOf('/');
    var hostPort = slash < 0 ? rest : rest.slice(0, slash);
    var pathPart = slash < 0 ? '' : rest.slice(slash);
    if (hostPort === '') return false;
    var host = hostPort;
    var port = '';
    if (hostPort.charAt(0) === '[') {
      var close = hostPort.indexOf(']');
      if (close < 0) return false;
      host = hostPort.slice(0, close + 1);
      if (hostPort.charAt(close + 1) === ':') {
        port = hostPort.slice(close + 2);
      }
    } else {
      var colon = hostPort.lastIndexOf(':');
      if (colon >= 0) {
        host = hostPort.slice(0, colon);
        port = hostPort.slice(colon + 1);
      }
    }
    host = host.toLowerCase();
    if (/^[0-9]+$/.test(port)) port = port.replace(/^0+(?=[0-9])/, '');
    var targetHost = target.hostname.toLowerCase();
    if (host === '*') {
      // Any host matches.
    } else if (host.slice(0, 2) === '*.' ) {
      var suffix = host.slice(1);
      if (targetHost.length <= suffix.length ||
          targetHost.slice(targetHost.length - suffix.length) !== suffix) {
        return false;
      }
    } else if (targetHost !== host) {
      return false;
    }
    if (port === '*') {
      // Any port matches.
    } else if (port === '') {
      if (target.port !== '' && target.port !== effectivePortValue(target.protocol)) {
        return false;
      }
    } else if (effectivePortOf(target) !== port) {
      return false;
    }
    if (pathPart !== '' && pathPart !== '/') {
      var actualPath;
      try { actualPath = target.pathname; } catch (error) { actualPath = '/'; }
      if (pathPart.charAt(pathPart.length - 1) === '/') {
        if (actualPath.indexOf(pathPart) !== 0) return false;
      } else if (actualPath !== pathPart) {
        return false;
      }
    }
    return true;
  }

  function urlMatchesSource(url, token, document_) {
    if (url === '' || token === null || token === undefined) return false;
    var trimmed = String(token).trim();
    if (trimmed === '') return false;
    var lowered = trimmed.toLowerCase();
    if (isKeyword(lowered)) {
      if (lowered === "'none'") return false;
      if (lowered === "'self'") return selfMatches(url, document_);
      return false;
    }
    if (trimmed === '*') {
      return /^(https?|wss?|ftp):/i.test(url);
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(trimmed)) {
      try {
        var parsed = new URL(url);
        return schemeMatches(lowered, parsed.protocol);
      } catch (error) {
        return false;
      }
    }
    return hostMatches(trimmed, url, document_);
  }

  function stackPosition(document_, extra) {
    try {
      Error.stackTraceLimit = 50;
      var error = new Error();
      var stack = extra && typeof extra.stack === 'string' && extra.stack !== ''
        ? extra.stack
        : (typeof error.stack === 'string' ? error.stack : '');
      var doc = documentUrl(document_);
      var lines = stack.split('\n');
      var base = document_ && document_.__zipCurrentScriptPosition;
      var anonymous = null;
      var sourceDocument = document_;
      try {
        if (globalThis.document &&
            globalThis.document.__zipCurrentScriptPosition) {
          sourceDocument = globalThis.document;
        }
      } catch (error) {}
      if (sourceDocument !== document_) {
        base = sourceDocument.__zipCurrentScriptPosition;
        doc = documentUrl(sourceDocument);
      }
      if (!base) {
        try {
          var parentWindow = globalThis.parent;
          if (parentWindow && parentWindow !== globalThis &&
              parentWindow.document &&
              parentWindow.document.__zipCurrentScriptPosition) {
            sourceDocument = parentWindow.document;
            base = sourceDocument.__zipCurrentScriptPosition;
            doc = documentUrl(sourceDocument);
          }
        } catch (error) {}
      }
      var source = sourceDocument && typeof sourceDocument.__zipSourceHTML === 'string'
        ? sourceDocument.__zipSourceHTML : '';
      var totalLines = source === '' ? 0 : source.split('\n').length;
      if (base && typeof base.lineNumber === 'number') {
        for (var index = 0; index < lines.length; index++) {
          var match = /((?:https?|file|data|blob):[^\s()]+?):(\d+):(\d+)/.exec(lines[index]);
          if (match !== null) {
            var sourceFile = match[1];
            if (sourceFile.slice(0, 5) === 'data:') sourceFile = 'data';
            else if (sourceFile.slice(0, 5) === 'blob:') sourceFile = 'blob';
            else if (sourceDocument && typeof sourceDocument.__zipCurrentScriptURL === 'string') {
              var currentUrl = sourceDocument.__zipCurrentScriptURL;
              if (currentUrl.slice(0, 5) === 'data:') sourceFile = 'data';
              else if (currentUrl.slice(0, 5) === 'blob:') sourceFile = 'blob';
            }
            return {sourceFile: sourceFile, lineNumber: Number(match[2]),
                    columnNumber: Number(match[3])};
          }
          var anon = /<anonymous>:(\d+):(\d+)/.exec(lines[index]);
          if (anon !== null) {
            var candidateLine = base.lineNumber + Number(anon[1]) - 1;
            if (candidateLine > 0 &&
                (totalLines === 0 || candidateLine <= totalLines)) {
              anonymous = anon;
              break;
            }
          }
        }
      }
      if (anonymous !== null && base &&
          typeof base.lineNumber === 'number') {
        var relativeLine = Number(anonymous[1]);
        var relativeColumn = Number(anonymous[2]);
        var absoluteLine = base.lineNumber + relativeLine - 1;
        var columnNumber = relativeColumn;
        if (relativeLine === 1 && typeof base.columnNumber === 'number' &&
            base.columnNumber > 0) {
          columnNumber = base.columnNumber + relativeColumn - 1;
        }
        var columnSource = base && typeof base.sourceText === 'string'
          ? base.sourceText
          : (base && typeof base.sourceFile === 'string' ? '' : source);
        if (columnSource !== '') {
          var sourceLines = columnSource.split('\n');
          if (absoluteLine >= 1 && absoluteLine <= sourceLines.length) {
            var lineText = sourceLines[absoluteLine - 1];
            var firstNonSpace = lineText.search(/\S/);
            var atColumn = lineText.charAt(columnNumber - 1);
            if (firstNonSpace >= 0 &&
                (atColumn === '=' || atColumn === ' ' || atColumn === '\t')) {
              columnNumber = firstNonSpace + 1;
            }
          }
        }
        return {
          sourceFile: base && typeof base.sourceFile === 'string' && base.sourceFile !== ''
            ? base.sourceFile : doc,
          lineNumber: absoluteLine,
          columnNumber: columnNumber
        };
      }
    } catch (error) {}
    return {};
  }

  function urlHashSourceParts(token) {
    var text = String(token).trim();
    if (text.length < 4 || text.charAt(0) !== "'" ||
        text.charAt(text.length - 1) !== "'") return null;
    var inner = text.slice(1, -1);
    var match = /^(url-(sha256|sha384|sha512))-(.+)$/i.exec(inner);
    if (match === null) return null;
    var algorithm = match[2].toLowerCase();
    var encoded = match[3];
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded)) return null;
    var hex = base64ToHex(encoded);
    if (hex === null) return null;
    var wanted = algorithm === 'sha256' ? 64
      : algorithm === 'sha384' ? 96 : 128;
    if (hex.length !== wanted) return null;
    return {algorithm: algorithm, hex: hex};
  }

  function hasParseableUrlHash(list) {
    if (!list) return false;
    for (var index = 0; index < list.length; index++) {
      if (urlHashSourceParts(list[index]) !== null) return true;
    }
    return false;
  }

  function urlHashMatches(list, urlString) {
    if (typeof urlString !== 'string' || urlString === '' ||
        typeof globalThis.__zipCSPDigest !== 'function') return false;
    var computed = {};
    for (var index = 0; index < list.length; index++) {
      var parts = urlHashSourceParts(list[index]);
      if (parts === null) continue;
      if (computed[parts.algorithm] === undefined) {
        computed[parts.algorithm] = String(
          globalThis.__zipCSPDigest(parts.algorithm, urlString)).toLowerCase();
      }
      if (computed[parts.algorithm] === parts.hex) return true;
    }
    return false;
  }

  function hexToBase64(hex) {
    var binary = '';
    for (var index = 0; index + 1 < hex.length; index += 2) {
      binary += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
    }
    try { return btoa(binary); } catch (error) { return ''; }
  }

  function urlHashForReport(urlString) {
    if (typeof globalThis.__zipCSPDigest !== 'function') return '';
    var hex = String(globalThis.__zipCSPDigest('sha256', urlString)).toLowerCase();
    return 'url-sha256-' + hexToBase64(hex);
  }

  function directiveHasReportSample(policy, directiveName) {
    if (!policy || !policy.directives || !directiveName) return false;
    var list = policy.directives[String(directiveName).toLowerCase()];
    if (!list) return false;
    return hasToken(list, "'report-sample'");
  }

  function stripReportToken(token) {
    var text = String(token).trim();
    if (text.length >= 2 &&
        ((text.charAt(0) === '"' && text.charAt(text.length - 1) === '"') ||
         (text.charAt(0) === "'" && text.charAt(text.length - 1) === "'"))) {
      text = text.slice(1, -1);
    }
    return text;
  }

  function parseReportingEndpointsHeader(text) {
    var map = {};
    if (typeof text !== 'string' || text === '') return map;
    var pattern = /([A-Za-z0-9_.-]+)\s*=\s*"([^"]*)"/g;
    var match;
    while ((match = pattern.exec(text)) !== null) {
      map[match[1]] = match[2];
    }
    return map;
  }

  function parseReportToHeader(text) {
    var entries = [];
    if (typeof text !== 'string' || text.trim() === '') return entries;
    try {
      var value = JSON.parse(text);
      if (Array.isArray(value)) {
        for (var index = 0; index < value.length; index++) {
          if (value[index] && typeof value[index] === 'object') {
            entries.push(value[index]);
          }
        }
      } else if (value && typeof value === 'object') {
        entries.push(value);
      }
    } catch (error) {}
    return entries;
  }

  function reportingEndpointUrls(document_, groupName) {
    var urls = [];
    if (typeof groupName !== 'string' || groupName === '') return urls;
    var endpoints = parseReportingEndpointsHeader(
      document_ && typeof document_.__zipReportingEndpoints === 'string'
        ? document_.__zipReportingEndpoints : '');
    if (Object.prototype.hasOwnProperty.call(endpoints, groupName) &&
        endpoints[groupName] !== '') {
      var direct = absoluteUrl(endpoints[groupName], document_);
      if (/^https?:/i.test(direct)) urls.push(direct);
    }
    if (urls.length > 0) return urls;
    var groups = parseReportToHeader(
      document_ && typeof document_.__zipReportTo === 'string'
        ? document_.__zipReportTo : '');
    for (var index = 0; index < groups.length; index++) {
      var group = groups[index];
      if (String(group.group || '') !== groupName) continue;
      var list = Array.isArray(group.endpoints) ? group.endpoints : [];
      for (var endpointIndex = 0; endpointIndex < list.length; endpointIndex++) {
        var endpoint = list[endpointIndex];
        if (!endpoint || typeof endpoint.url !== 'string' || endpoint.url === '') continue;
        var target = absoluteUrl(endpoint.url, document_);
        if (/^https?:/i.test(target)) urls.push(target);
      }
    }
    return urls;
  }

  function reportingApiBody(policy, fields, position, statusCode) {
    var info = position || {};
    return {
      blockedURL: fields.blockedURI,
      columnNumber: info.columnNumber !== undefined ? info.columnNumber : null,
      disposition: fields.disposition,
      documentURL: fields.documentURI,
      effectiveDirective: fields.effectiveDirective,
      lineNumber: info.lineNumber !== undefined ? info.lineNumber : null,
      originalPolicy: policy.raw,
      referrer: fields.referrer,
      sample: fields.sample || '',
      sourceFile: info.sourceFile !== undefined ? info.sourceFile : null,
      statusCode: statusCode
    };
  }

  function sendViolationReports(document_, policy, fields, position) {
    if (policy === null || policy === undefined || !policy.directives ||
        typeof globalThis.__zipFetchSync !== 'function') {
      return;
    }
    var sentStore = document_.__zipCSPSentReports;
    if (sentStore === undefined || sentStore === null) {
      sentStore = {};
      try {
        Object.defineProperty(document_, '__zipCSPSentReports', {
          value: sentStore, configurable: true
        });
      } catch (error) { return; }
    }
    var dedupeKey;
    try {
      dedupeKey = JSON.stringify([
        policy.raw, fields.effectiveDirective, fields.blockedURI,
        fields.sourceFile, fields.lineNumber, fields.columnNumber,
        fields.disposition, fields.dedupeSample || '', fields.referrer
      ]);
    } catch (error) { return; }
    if (sentStore[dedupeKey] === true) return;
    sentStore[dedupeKey] = true;
    var reportToList = policy.directives['report-to'];
    var useReportTo = !!reportToList && reportToList.length > 0;
    var targets = [];
    if (useReportTo) {
      var group = stripReportToken(reportToList[0]);
      targets = reportingEndpointUrls(document_, group);
      if (targets.length === 0) return;
    } else {
      var list = policy.directives['report-uri'];
      if (!list || list.length === 0) return;
      for (var listIndex = 0; listIndex < list.length; listIndex++) {
        var token = stripReportToken(list[listIndex]);
        if (token === '') continue;
        var resolved = absoluteUrl(token, document_);
        if (/^https?:/i.test(resolved)) targets.push(resolved);
      }
    }
    if (targets.length === 0) return;
    var payload;
    var contentType = 'application/csp-report';
    if (useReportTo) {
      contentType = 'application/reports+json';
      var entry = {
        type: 'csp-violation',
        url: fields.documentURI,
        body: reportingApiBody(policy, fields, position, 200)
      };
      try { payload = JSON.stringify([entry]); } catch (error) { return; }
    } else {
      var report = {
        'document-uri': fields.documentURI,
        'referrer': fields.referrer,
        'violated-directive': fields.effectiveDirective,
        'effective-directive': fields.effectiveDirective,
        'original-policy': policy.raw,
        'blocked-uri': fields.blockedURI,
        'source-file': fields.sourceFile,
        'line-number': fields.lineNumber,
        'column-number': fields.columnNumber,
        'status-code': 200,
        'disposition': fields.disposition
      };
      if (fields.sample !== '') report['script-sample'] = fields.sample;
      try { payload = JSON.stringify({ 'csp-report': report }); } catch (error) { return; }
    }
    var documentOrigin = originOf(fields.documentURI);
    var headers = 'content-type\0' + contentType + '\n';
    if (documentOrigin !== '' && documentOrigin !== 'null') {
      headers += 'origin\0' + documentOrigin + '\n';
    }
    for (var index = 0; index < targets.length; index++) {
      try {
        globalThis.__zipFetchSync('POST', targets[index], headers, payload, 'follow',
          fields.referrer, document_.__zipReferrerPolicy || '', 'no-store',
          'same-origin', 'no-cors', false, false, fields.documentURI || '');
      } catch (error) {}
    }
  }

  function fireViolation(document_, policy, effective, blockedURI, extra) {
    if (document_ === null || document_ === undefined ||
        typeof document_.dispatchEvent !== 'function') {
      return;
    }
    var referrer = '';
    try {
      if (typeof document_.referrer === 'string') referrer = document_.referrer;
    } catch (error) {}
    var sourceFile = extra && extra.sourceFile !== undefined
      ? String(extra.sourceFile) : '';
    var lineNumber = 0;
    var columnNumber = 0;
    var hasPosition = false;
    var explicit = extra &&
      (Object.prototype.hasOwnProperty.call(extra, 'lineNumber') ||
       Object.prototype.hasOwnProperty.call(extra, 'columnNumber'));
    if (explicit) {
      if (extra.lineNumber !== undefined) lineNumber = Number(extra.lineNumber) || 0;
      if (extra.columnNumber !== undefined) columnNumber = Number(extra.columnNumber) || 0;
      hasPosition = lineNumber > 0 || columnNumber > 0;
    } else if (!(extra && extra.noPosition === true)) {
      var position = stackPosition(document_, extra);
      if (position.sourceFile !== undefined) {
        if (!(extra && extra.sourceFile !== undefined)) {
          sourceFile = position.sourceFile;
        }
        lineNumber = position.lineNumber;
        columnNumber = position.columnNumber;
        hasPosition = true;
      }
    }
    var sample = '';
    if (extra && extra.sample !== undefined &&
        directiveHasReportSample(policy, extra.directiveName)) {
      sample = String(extra.sample).slice(0, 40);
    }
    var disposition = policy.disposition === 'report-only' ? 'report' : 'enforce';
    var cleanDocumentURI = (documentUrl(document_) || (document_.URL || '')).split('#')[0];
    var init = {
      documentURI: cleanDocumentURI,
      referrer: referrer,
      blockedURI: reportCleanBlockedUrl(blockedURI),
      effectiveDirective: String(effective),
      violatedDirective: String(effective),
      originalPolicy: policy.raw,
      sourceFile: sourceFile,
      sample: sample,
      disposition: disposition,
      statusCode: 200,
      lineNumber: lineNumber,
      columnNumber: columnNumber,
      bubbles: true,
      cancelable: false,
      composed: true
    };
    var event = null;
    try {
      var Ctor = globalThis.SecurityPolicyViolationEvent;
      if (typeof Ctor === 'function') {
        event = new Ctor('securitypolicyviolation', init);
      } else {
        event = new Event('securitypolicyviolation', init);
      }
    } catch (error) {
      try { event = new Event('securitypolicyviolation', init); }
      catch (fallback) { event = new Event('securitypolicyviolation'); }
    }
    eventProperty(event, 'referrerPolicy', document_.__zipReferrerPolicy || '');
    eventProperty(event, 'urlHash',
      extra && typeof extra.urlHash === 'string' ? extra.urlHash : '');
    eventProperty(event, 'evalHash',
      extra && typeof extra.evalHash === 'string' ? extra.evalHash : '');
    var violationFields = {
      documentURI: init.documentURI, referrer: init.referrer,
      effectiveDirective: init.effectiveDirective,
      blockedURI: init.blockedURI, sourceFile: init.sourceFile,
      lineNumber: init.lineNumber, columnNumber: init.columnNumber,
      sample: init.sample, disposition: init.disposition,
      dedupeSample: extra && extra.sample !== undefined
        ? String(extra.sample) : ''
    };
    var reportPosition = {
      sourceFile: hasPosition ? sourceFile : null,
      lineNumber: hasPosition && lineNumber > 0 ? lineNumber : null,
      columnNumber: hasPosition && columnNumber > 0 ? columnNumber : null
    };
    sendViolationReports(document_, policy, violationFields, reportPosition);
    if (typeof document_.__zipCSPNotifyObservers === 'function' &&
        document_ !== globalThis.document) {
      try {
        document_.__zipCSPNotifyObservers(policy, violationFields, reportPosition);
      } catch (error) {}
    } else {
      notifyReportingObservers(policy, violationFields, reportPosition);
    }
    var element = extra && extra.element && extra.element.nodeType === 1
      ? extra.element : null;
    var realm = null;
    try {
      if (element !== null && element.ownerDocument &&
          element.ownerDocument.defaultView) {
        realm = element.ownerDocument.defaultView;
      }
    } catch (error) { realm = null; }
    var view = null;
    try { view = document_.defaultView || null; } catch (error) { view = null; }
    var dispatch = function () {
      var target = document_;
      if (element !== null && element.isConnected === true &&
          element.ownerDocument === document_ &&
          typeof element.dispatchEvent === 'function') {
        target = element;
      }
      try { target.dispatchEvent(event); } catch (error) {}
    };
    try {
      var timer = null;
      if (realm !== null && typeof realm.setTimeout === 'function') {
        timer = realm.setTimeout;
      } else if (view !== null && typeof view.setTimeout === 'function') {
        timer = view.setTimeout;
      } else if (typeof setTimeout === 'function') {
        timer = setTimeout;
      }
      if (timer !== null) {
        timer.call(realm || view || globalThis, dispatch, 0);
        return;
      }
    } catch (error) {}
    dispatch();
  }

  function checkUrl(document_, kind, rawUrl, extra) {
    var url = absoluteUrl(rawUrl, document_);
    var names = fetchDirectivesFor(kind);
    var effective = extra && extra.effective ? String(extra.effective) : names[0];
    var policies = policiesOf(document_);
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var list = directive.list;
      var allowed = false;
      var element = extra && extra.element && extra.element.nodeType === 1
        ? extra.element : null;
      if (element !== null && nonceMatches(list, element)) allowed = true;
      if (!allowed && kind === 'script' && element !== null) {
        var integrity = null;
        try {
          integrity = typeof element.getAttribute === 'function'
            ? element.getAttribute('integrity') : null;
        } catch (error) { integrity = null; }
        if (typeof integrity === 'string' && integrity.trim() !== '') {
          var metadata = integrity.trim().split(/\s+/);
          var hashes = [];
          for (var item = 0; item < metadata.length; item++) {
            if (/^sha(256|384|512)-/i.test(metadata[item])) {
              hashes.push(metadata[item].toLowerCase());
            }
          }
          if (hashes.length > 0) {
            var allMatch = true;
            for (var hashIndex = 0; hashIndex < hashes.length; hashIndex++) {
              var candidate = hashes[hashIndex];
              var found = false;
              for (var tokenIndex = 0; tokenIndex < list.length; tokenIndex++) {
                var token = String(list[tokenIndex]).trim();
                if (token.charAt(0) === "'" && token.slice(-1) === "'" &&
                    /^'(sha256|sha384|sha512)-/i.test(token) &&
                    token.slice(1, -1).toLowerCase() === candidate) {
                  found = true;
                  break;
                }
              }
              if (!found) {
                allMatch = false;
                break;
              }
            }
            if (allMatch) allowed = true;
          }
        }
      }
      var webTransportBlocked = false;
      if (extra && extra.requireWebTransportHashes === true) {
        webTransportBlocked = true;
        for (var wh = 0; wh < list.length; wh++) {
          if (String(list[wh]).trim().toLowerCase() === "'unsafe-webtransport-hashes'") {
            webTransportBlocked = false;
            allowed = true;
            break;
          }
        }
      }
      var hasUrlHashes = hasParseableUrlHash(list);
      var rawForHash = extra && typeof extra.rawURL === 'string'
        ? extra.rawURL : String(rawUrl);
      if (!allowed && kind === 'script' && hasUrlHashes) {
        if (urlHashMatches(list, rawForHash) ||
            (rawForHash !== url && urlHashMatches(list, url))) {
          allowed = true;
        }
      }
      var strict = kind === 'script' && hasStrictDynamic(list);
      if (webTransportBlocked) {
        allowed = false;
      } else if (!allowed && strict) {
        var parserInserted = element !== null && element.__zipParserInserted === true;
        if (!parserInserted) allowed = true;
      } else if (!allowed && !hasUrlHashes) {
        for (var ti = 0; ti < list.length; ti++) {
          if (urlMatchesSource(url, list[ti], document_)) {
            allowed = true;
            break;
          }
        }
      }
      if (!allowed) {
        var violationExtra = extra || {};
        violationExtra.directiveName = directive.name;
        if (kind === 'script' || kind === 'script-src' ||
            kind === 'script-src-elem' || kind === 'worker-src') {
          violationExtra.urlHash = urlHashForReport(rawForHash);
        }
        var blockedUrl = reportCleanBlockedUrl(url);
        if (extra && typeof extra.blockedURI === 'string' && extra.blockedURI !== '') {
          blockedUrl = reportCleanBlockedUrl(absoluteUrl(extra.blockedURI, document_));
        }
        if (kind === 'frame-ancestors') {
          var frameOrigin = originOf(url);
          if (frameOrigin !== '' && frameOrigin !== 'null') blockedUrl = frameOrigin;
        }
        if (kind === 'frame-src' || kind === 'child-src') {
          var resourceOrigin = originOf(url);
          if (resourceOrigin !== '' && resourceOrigin !== 'null' &&
              !sameOrigin(url, documentUrl(document_))) {
            blockedUrl = resourceOrigin;
          }
        }
        fireViolation(document_, policy, effective, blockedUrl, violationExtra);
        if (policy.disposition !== 'report-only') {
          blocked = true;
        }
      }
    }
    return !blocked;
  }

  function inlineAllowedForDocument(document_, kind, node, text, extra) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var isElement = kind === 'script' || kind === 'style';
    var names = kind === 'style-attr'
      ? ['style-src-attr', 'style-src', 'default-src']
      : kind === 'script-attr'
        ? ['script-src-attr', 'script-src', 'default-src']
        : kind === 'style'
          ? ['style-src-elem', 'style-src', 'default-src']
          : ['script-src-elem', 'script-src', 'default-src'];
    var effective = kind === 'style-attr' ? 'style-src-attr'
      : kind === 'script-attr' ? 'script-src-attr'
      : kind === 'style' ? 'style-src-elem' : 'script-src-elem';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var list = directive.list;
      var allowed = false;
      var hasNonceOrHash = hasNonceSource(list) || hasHashSource(list);
      var unsafeInline = hasToken(list, "'unsafe-inline'");
      var unsafeHashes = hasToken(list, "'unsafe-hashes'");
      var hashOk = typeof text === 'string' && inlineHashMatches(list, text);
      if (isElement) {
        if (nonceMatches(list, node)) allowed = true;
        if (!allowed && hashOk) allowed = true;
        if (!allowed && kind === 'script' && hasStrictDynamic(list)) {
          var parserInserted = node !== null && node !== undefined &&
            node.nodeType === 1 && node.__zipParserInserted === true;
          if (!parserInserted) allowed = true;
        }
        if (!allowed && unsafeInline && !hasNonceOrHash) allowed = true;
      } else {
        if (unsafeInline && !hasNonceOrHash) allowed = true;
        if (!allowed && unsafeHashes && hashOk) allowed = true;
      }
      if (!allowed) {
        var violationExtra = extra || {};
        violationExtra.element = node;
        violationExtra.directiveName = directive.name;
        if ((!violationExtra.sample || violationExtra.sample === '') &&
            typeof text === 'string') {
          violationExtra.sample = text;
        }
        fireViolation(document_, policy, effective, 'inline', violationExtra);
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  }

  globalThis.__zipCSPAllowInline = function (document_, kind, node, text, extra) {
    return inlineAllowedForDocument(document_, kind, node, text || '', extra || {});
  };

  globalThis.__zipCSPAllowScript = function (node, url, text) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_ = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try { node.__zipCSPInlinePosition = inlineExtra; } catch (error) {}
      return inlineAllowedForDocument(document_, 'script', node, text || '', inlineExtra);
    }
    var rawURL = String(url);
    try {
      if (typeof node.getAttribute === 'function') {
        var sourceAttr = node.getAttribute('src');
        if ((sourceAttr === null || sourceAttr === undefined ||
             String(sourceAttr).trim() === '') && node.namespaceURI ===
             'http://www.w3.org/2000/svg') {
          sourceAttr = node.getAttribute('href');
          if (sourceAttr === null || sourceAttr === undefined) {
            sourceAttr = node.getAttribute('xlink:href');
          }
        }
        if (sourceAttr !== null && sourceAttr !== undefined &&
            String(sourceAttr).trim() !== '') {
          rawURL = String(sourceAttr).trim();
        }
      }
    } catch (error) {}
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node,
      rawURL: rawURL
    });
  };

  globalThis.__zipCSPAllowStyle = function (node, url, text, kind) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_ = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra = inlineKind === 'style-attr' ||
          (inlineKind === 'style' && node.__zipParserInserted === true)
        ? inlinePosition(document_, text || '') : {};
      inlineStyleExtra.element = node;
      return inlineAllowedForDocument(document_, inlineKind, node, text || '', inlineStyleExtra);
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node
    });
  };

  // ----- Inline event handlers -----

  function checkHandlerAttribute(element, name, explicitPosition, directSource) {
    if (element === null || element === undefined || element.nodeType !== 1) return true;
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    var value = null;
    try { value = element.getAttribute(name); } catch (error) { value = null; }
    if ((value === null || value === undefined) &&
        typeof directSource === 'string') {
      return inlineAllowedForDocument(
        document_, 'script-attr', element, directSource, {element: element});
    }
    if (value === null || value === undefined) return true;
    var key = String(name).toLowerCase();
    var cache = null;
    try { cache = element.__zipCSPHandlers || null; } catch (error) { cache = null; }
    if (cache !== null && cache[key] === String(value)) {
      return cache[key + ':allowed'] !== false;
    }
    var extra = {element: element};
    if (explicitPosition === true) {
      extra.lineNumber = 0;
      extra.columnNumber = 0;
    }
    var allowed = inlineAllowedForDocument(
      document_, 'script-attr', element, String(value), extra);
    if (cache === null) {
      try {
        element.__zipCSPHandlers = {};
        cache = element.__zipCSPHandlers;
      } catch (error) { cache = null; }
    }
    if (cache !== null) {
      cache[key] = String(value);
      cache[key + ':allowed'] = allowed;
    }
    return allowed;
  }

  globalThis.__zipCSPHandlerAllowed = function (element, name, source) {
    return checkHandlerAttribute(element, name, false, source);
  };

  globalThis.__zipCSPHandlerAttributeChanged = function (element, name) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var attribute = String(name === undefined || name === null ? '' : name).toLowerCase();
    if (attribute.slice(0, 2) !== 'on' || attribute.length <= 2) return;
    checkHandlerAttribute(element, attribute, false);
  };

  globalThis.__zipCSPCheckElementHandlers = function (element, parserPosition) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var names = null;
    try {
      names = typeof element.getAttributeNames === 'function'
        ? element.getAttributeNames() : null;
    } catch (error) { names = null; }
    if (names === null || names === undefined) return;
    for (var index = 0; index < names.length; index++) {
      var attribute = String(names[index]).toLowerCase();
      if (attribute.slice(0, 2) === 'on' && attribute.length > 2) {
        checkHandlerAttribute(element, attribute, parserPosition === true);
      }
    }
  };

  globalThis.__zipCSPCheckDocumentHandlers = function (document_) {
    if (document_ === null || document_ === undefined) return;
    if (policiesOf(document_).length === 0) return;
    function visit(node) {
      if (node === null || node === undefined) return;
      if (node.nodeType === 1) {
        globalThis.__zipCSPCheckElementHandlers(node, true);
        var shadow = null;
        try {
          if (typeof globalThis.__zipShadowRootOf === 'function') {
            shadow = globalThis.__zipShadowRootOf(node);
          }
          if (!shadow) shadow = node.shadowRoot || null;
        } catch (error) { shadow = null; }
        if (shadow !== null && shadow !== undefined) visit(shadow);
      }
      var child = null;
      try { child = node.firstChild || null; } catch (error) { child = null; }
      while (child !== null) {
        visit(child);
        try { child = child.nextSibling || null; } catch (error) { child = null; }
      }
    }
    visit(document_);
  };

  // ----- eval and WebAssembly -----

  function evalHashMatches(list, text) {
    if (typeof text !== 'string' ||
        typeof globalThis.__zipCSPDigest !== 'function') {
      return false;
    }
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.length < 14 || token.charAt(0) !== "'" ||
          token.charAt(token.length - 1) !== "'") {
        continue;
      }
      var inner = token.slice(1, -1);
      if (inner.slice(0, 5).toLowerCase() !== 'eval-') continue;
      var rest = inner.slice(5);
      var dash = rest.indexOf('-');
      if (dash < 0) continue;
      var algorithm = rest.slice(0, dash).toLowerCase();
      if (algorithm !== 'sha256' && algorithm !== 'sha384' &&
          algorithm !== 'sha512') {
        continue;
      }
      var expected = base64ToHex(rest.slice(dash + 1));
      if (expected === null) continue;
      var computed = String(
        globalThis.__zipCSPDigest(algorithm, text)).toLowerCase();
      if (computed === expected) return true;
    }
    return false;
  }

  function evalAllowed(document_, text, wasm) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var effective = 'script-src';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = controllingDirective(policy, ['script-src', 'default-src']);
      if (directive === null) continue;
      var allowed = false;
      var hasEvalHashes = false;
      for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
        var token = String(directive.list[tokenIndex]).trim().toLowerCase();
        if (token.slice(0, 6) === "'eval-") hasEvalHashes = true;
      }
      if (hasEvalHashes) {
        allowed = evalHashMatches(directive.list, text);
      } else {
        for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
          var token = String(directive.list[tokenIndex]).trim().toLowerCase();
          if (token === "'unsafe-eval'") allowed = true;
          if (wasm === true && token === "'wasm-unsafe-eval'") allowed = true;
        }
      }
      if (!allowed) {
        fireViolation(document_, policy, effective,
          wasm === true ? 'wasm-eval' : 'eval', {
            sample: typeof text === 'string' ? text : '',
            directiveName: directive.name
          });
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  }

  globalThis.__zipCSPAllowEval = function (document_, text) {
    return evalAllowed(document_, text, false);
  };

  globalThis.__zipCSPAllowWasmEval = function (document_, text) {
    return evalAllowed(document_, text, true);
  };

  globalThis.__zipCSPBypassOnce = false;

  globalThis.__zipEvalTrusted = function (source) {
    var native = globalThis.__zipEvalScriptSource;
    if (typeof native === 'function') {
      return native(String(source));
    }
    var previous = globalThis.__zipCSPBypassOnce;
    globalThis.__zipCSPBypassOnce = true;
    try {
      return (0, eval)(String(source));
    } finally {
      globalThis.__zipCSPBypassOnce = previous;
    }
  };

  // ----- SecurityPolicyViolationEvent -----

  globalThis.__zipCSPInstallViolationEvent = function () {
    if (globalThis.__zipCSPViolationInstalled === true) return;
    var Base = globalThis.Event;
    if (typeof Base !== 'function') return;
    globalThis.__zipCSPViolationInstalled = true;
    var VALUES = new WeakMap();
    function fieldValues(receiver) {
      var values = VALUES.get(receiver);
      if (values === undefined) {
        throw new TypeError('Illegal invocation');
      }
      return values;
    }
    var TEXT_FIELDS = ['documentURI', 'referrer', 'blockedURI',
      'effectiveDirective', 'violatedDirective', 'originalPolicy', 'sourceFile',
      'sample'];
    var NUMBER_FIELDS = ['statusCode', 'lineNumber', 'columnNumber'];
    function SecurityPolicyViolationEvent(type, init) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "1 argument required, but only 0 present.");
      }
      if (!new.target) {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "Please use the 'new' operator, this DOM object constructor cannot be called as a function.");
      }
      var dictionary = init === null || init === undefined ? {} : Object(init);
      var eventInit = {
        bubbles: Boolean(dictionary.bubbles),
        cancelable: Boolean(dictionary.cancelable),
        composed: Boolean(dictionary.composed)
      };
      var event = Reflect.construct(Base, [String(type), eventInit], new.target);
      var violated = dictionary.violatedDirective === undefined
        ? '' : String(dictionary.violatedDirective);
      var effective = dictionary.effectiveDirective === undefined
        ? '' : String(dictionary.effectiveDirective);
      var disposition = dictionary.disposition === undefined
        ? 'enforce' : String(dictionary.disposition);
      if (disposition !== 'enforce' && disposition !== 'report') {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "The provided value '" + disposition + "' is not a valid enum value of type SecurityPolicyViolationEventDisposition.");
      }
      var values = {
        documentURI: dictionary.documentURI === undefined ? '' : String(dictionary.documentURI),
        referrer: dictionary.referrer === undefined ? '' : String(dictionary.referrer),
        blockedURI: dictionary.blockedURI === undefined ? '' : String(dictionary.blockedURI),
        effectiveDirective: effective,
        violatedDirective: violated,
        originalPolicy: dictionary.originalPolicy === undefined ? '' : String(dictionary.originalPolicy),
        sourceFile: dictionary.sourceFile === undefined ? '' : String(dictionary.sourceFile),
        sample: dictionary.sample === undefined ? '' : String(dictionary.sample),
        disposition: disposition,
        statusCode: dictionary.statusCode === undefined
          ? 0 : (Number(dictionary.statusCode) & 0xffff),
        lineNumber: dictionary.lineNumber === undefined
          ? 0 : (Number(dictionary.lineNumber) >>> 0),
        columnNumber: dictionary.columnNumber === undefined
          ? 0 : (Number(dictionary.columnNumber) >>> 0)
      };
      VALUES.set(event, values);
      return event;
    }
    var violationPrototype = Object.create(Base.prototype, {
      constructor: {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true
      }
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'prototype', {
      value: violationPrototype,
      writable: false,
      enumerable: false,
      configurable: false
    });
    Object.setPrototypeOf(SecurityPolicyViolationEvent, Base);
    Object.defineProperty(violationPrototype, Symbol.toStringTag, {
      value: 'SecurityPolicyViolationEvent', configurable: true
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'length', {
      value: 1, configurable: true
    });
    function namedAccessor(field, reader) {
      var getter = function () { return reader(this); };
      Object.defineProperty(getter, 'name', {
        value: 'get ' + field, configurable: true
      });
      return {
        get: getter,
        enumerable: true,
        configurable: true
      };
    }
    for (var index = 0; index < TEXT_FIELDS.length; index++) {
      (function (field) {
        Object.defineProperty(SecurityPolicyViolationEvent.prototype, field,
          namedAccessor(field, function (receiver) {
            return fieldValues(receiver)[field];
          }));
      })(TEXT_FIELDS[index]);
    }
    for (var numberIndex = 0; numberIndex < NUMBER_FIELDS.length; numberIndex++) {
      (function (field) {
        Object.defineProperty(SecurityPolicyViolationEvent.prototype, field,
          namedAccessor(field, function (receiver) {
            return fieldValues(receiver)[field];
          }));
      })(NUMBER_FIELDS[numberIndex]);
    }
    Object.defineProperty(SecurityPolicyViolationEvent.prototype, 'disposition',
      namedAccessor('disposition', function (receiver) {
        return fieldValues(receiver).disposition;
      }));
    try {
      Object.defineProperty(globalThis, 'SecurityPolicyViolationEvent', {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
        enumerable: false
      });
    } catch (error) {
      globalThis.SecurityPolicyViolationEvent = SecurityPolicyViolationEvent;
    }
  };

  globalThis.__zipCSPHasPolicies = function (document_) {
    return policiesOf(document_).length > 0;
  };

  globalThis.__zipCSPAllowModule = function (url, kind) {
    var doc = typeof document === 'undefined' ? null : document;
    if (doc === null || doc === undefined) return true;
    if (kind === 'css') {
      return checkUrl(doc, 'style', url, {effective: 'style-src-elem'});
    }
    if (kind === 'json' || kind === 'text') {
      return checkUrl(doc, 'connect', url, {effective: 'connect-src'});
    }
    return checkUrl(doc, 'script', url, {effective: 'script-src-elem'});
  };

  var REPORTING_OBSERVERS = [];
  var REPORTING_DELIVERY_PENDING = false;

  function notificationObserversFor(type) {
    var observers = [];
    for (var index = 0; index < REPORTING_OBSERVERS.length; index++) {
      var observer = REPORTING_OBSERVERS[index];
      if (!observer.__zipObserved) continue;
      if (observer.__zipTypes !== null &&
          observer.__zipTypes.indexOf(type) < 0) continue;
      observers.push(observer);
    }
    return observers;
  }

  function scheduleReportingDelivery() {
    if (REPORTING_DELIVERY_PENDING) return;
    REPORTING_DELIVERY_PENDING = true;
    var flush = function () {
      REPORTING_DELIVERY_PENDING = false;
      var observers = REPORTING_OBSERVERS.slice();
      for (var index = 0; index < observers.length; index++) {
        var observer = observers[index];
        if (!observer.__zipObserved || observer.__zipQueue.length === 0) continue;
        var reports = observer.__zipQueue.splice(0, observer.__zipQueue.length);
        try {
          observer.__zipCallback.call(observer, reports, observer);
        } catch (error) {}
      }
      for (var again = 0; again < REPORTING_OBSERVERS.length; again++) {
        if (REPORTING_OBSERVERS[again].__zipObserved &&
            REPORTING_OBSERVERS[again].__zipQueue.length > 0) {
          scheduleReportingDelivery();
          break;
        }
      }
    };
    if (typeof setTimeout === 'function') setTimeout(flush, 0);
    else flush();
  }

  function notifyReportingObservers(policy, fields, position) {
    var observers = notificationObserversFor('csp-violation');
    if (observers.length === 0) return;
    var body = {
      blockedURL: fields.blockedURI,
      columnNumber: position.columnNumber,
      disposition: fields.disposition,
      documentURL: fields.documentURI,
      effectiveDirective: fields.effectiveDirective,
      lineNumber: position.lineNumber,
      originalPolicy: policy.raw,
      referrer: fields.referrer,
      sample: fields.sample,
      sourceFile: position.sourceFile,
      statusCode: 200
    };
    var report = {
      type: 'csp-violation',
      url: fields.documentURI,
      body: body
    };
    for (var index = 0; index < observers.length; index++) {
      observers[index].__zipQueue.push(report);
    }
    scheduleReportingDelivery();
  }

  function ZipReportingObserver(callback, options) {
    if (!(this instanceof ZipReportingObserver)) {
      throw new TypeError("Failed to construct 'ReportingObserver': use 'new'");
    }
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to construct 'ReportingObserver': callback is not a function");
    }
    try {
      var observerDocument = globalThis.document;
      if (observerDocument &&
          typeof observerDocument.__zipCSPNotifyObservers !== 'function') {
        Object.defineProperty(observerDocument, '__zipCSPNotifyObservers', {
          value: function (policy, fields, position) {
            notifyReportingObservers(policy, fields, position);
          },
          configurable: true
        });
      }
    } catch (error) {}
    this.__zipCallback = callback;
    this.__zipObserved = false;
    this.__zipQueue = [];
    this.__zipTypes = null;
    if (options && typeof options === 'object' &&
        Array.isArray(options.types)) {
      this.__zipTypes = [];
      for (var index = 0; index < options.types.length; index++) {
        this.__zipTypes.push(String(options.types[index]));
      }
    }
  }

  ZipReportingObserver.prototype.observe = function (options) {
    if (!this.__zipObserved) {
      this.__zipObserved = true;
      REPORTING_OBSERVERS.push(this);
    }
  };

  ZipReportingObserver.prototype.disconnect = function () {
    this.__zipObserved = false;
    var at = REPORTING_OBSERVERS.indexOf(this);
    if (at >= 0) REPORTING_OBSERVERS.splice(at, 1);
  };

  ZipReportingObserver.prototype.takeRecords = function () {
    return this.__zipQueue.splice(0, this.__zipQueue.length);
  };

  if (typeof globalThis.ReportingObserver !== 'function') {
    globalThis.ReportingObserver = ZipReportingObserver;
  }

  globalThis.__zipCSPReportFrameAncestors = function (policyText, disposition, childUrl, ancestorUrl, reportingEndpoints, reportTo) {
    if (typeof policyText !== 'string' || policyText.trim() === '' ||
        typeof globalThis.__zipFetchSync !== 'function') return;
    var policies = globalThis.__zipCSPParse(policyText, disposition || 'enforce');
    var fakeDoc = {
      URL: childUrl || '', baseURI: childUrl || '',
      __zipReportingEndpoints: typeof reportingEndpoints === 'string' ? reportingEndpoints : '',
      __zipReportTo: typeof reportTo === 'string' ? reportTo : ''
    };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      var fields = {
        documentURI: childUrl || '', referrer: '', effectiveDirective: 'frame-ancestors',
        blockedURI: ancestorUrl || '',
        disposition: policy.disposition === 'report-only' ? 'report' : 'enforce'
      };
      var reportToList = policy.directives['report-to'];
      var useReportTo = !!reportToList && reportToList.length > 0;
      var targets = [];
      if (useReportTo) {
        var group = stripReportToken(reportToList[0]);
        targets = reportingEndpointUrls(fakeDoc, group);
        if (targets.length === 0) continue;
      } else {
        var list = policy.directives['report-uri'];
        if (!list || list.length === 0) continue;
        for (var listIndex = 0; listIndex < list.length; listIndex++) {
          var token = stripReportToken(list[listIndex]);
          if (token === '') continue;
          var resolved = absoluteUrl(token, fakeDoc);
          if (/^https?:/i.test(resolved)) targets.push(resolved);
        }
      }
      if (targets.length === 0) continue;
      var payload;
      var contentType = 'application/csp-report';
      if (useReportTo) {
        contentType = 'application/reports+json';
        var body = reportingApiBody(policy, {
          documentURI: fields.documentURI, referrer: fields.referrer,
          effectiveDirective: 'frame-ancestors', blockedURI: fields.blockedURI,
          sample: '', disposition: fields.disposition
        }, {}, 0);
        try {
          payload = JSON.stringify([{
            type: 'csp-violation', url: fields.documentURI, body: body
          }]);
        } catch (error) { continue; }
      } else {
        var report = {
          'document-uri': childUrl || '',
          'referrer': '',
          'violated-directive': 'frame-ancestors',
          'effective-directive': 'frame-ancestors',
          'original-policy': policy.raw,
          'blocked-uri': ancestorUrl || '',
          'status-code': 0,
          'disposition': fields.disposition
        };
        try { payload = JSON.stringify({'csp-report': report}); } catch (error) { continue; }
      }
      var documentOrigin = originOf(childUrl || '');
      var headers = 'content-type\0' + contentType + '\n';
      if (documentOrigin !== '' && documentOrigin !== 'null') {
        headers += 'origin\0' + documentOrigin + '\n';
      }
      for (var tokenIndex = 0; tokenIndex < targets.length; tokenIndex++) {
        try {
          globalThis.__zipFetchSync('POST', targets[tokenIndex], headers, payload, 'follow',
            '', '', 'no-store', 'omit', 'no-cors', false, false, childUrl || '');
        } catch (error) {}
      }
    }
  };

  globalThis.__zipCSPFrameAncestorsAllowed = function (policyText, ancestors, childUrl) {
    if (typeof policyText !== 'string' || policyText.trim() === '') return true;
    if (!ancestors || ancestors.length === 0) return true;
    var policies = globalThis.__zipCSPParse(policyText, 'enforce');
    var fakeDoc = {URL: childUrl || '', baseURI: childUrl || ''};
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index];
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      for (var a = 0; a < ancestors.length; a++) {
        var ancestor = String(ancestors[a] || '');
        var allowed = false;
        if (ancestor !== 'null' && ancestor !== '') {
          for (var t = 0; t < directive.list.length; t++) {
            if (urlMatchesSource(ancestor, directive.list[t], fakeDoc)) {
              allowed = true;
              break;
            }
          }
        }
        if (!allowed) return false;
      }
    }
    return true;
  };
})();
"#;

/// Installs the CSP globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the CSP classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the CSP classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the CSP classes"))?;
    let global = scope.get_current_context().global(scope);
    crate::bindings::set_function(scope, global, "__zipCSPDigest", csp_digest);
    crate::bindings::set_function(scope, global, "__zipEvalScriptSource", eval_script_source);
    Ok(())
}

/// Evaluates one classic script source in the current realm.
///
/// Unlike `eval`, a top-level lexical declaration stays in the global lexical
/// environment, so a later script or a direct `eval` sees it. The CSP bypass
/// covers the compilation only; an `eval` inside the running script is checked.
fn eval_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let global = scope.get_current_context().global(scope);
    let bypass_key = crate::bindings::string(scope, "__zipCSPBypassOnce");
    let previous = bypass_key.and_then(|key| {
        let value = global.get(scope, key.into())?;
        let _ = global.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        Some((key, value))
    });
    let compiled = crate::bindings::string(scope, &text)
        .and_then(|source| v8::Script::compile(scope, source, None));
    if let Some((key, value)) = previous {
        let _ = global.set(scope, key.into(), value);
    }
    if let Some(value) = compiled.and_then(|script| script.run(scope)) {
        return_value.set(value);
    }
}

/// Installs the isolate callbacks that enforce CSP on `eval`, `Function` and
/// WebAssembly code generation.
pub(crate) fn install_codegen_callbacks(isolate: &mut v8::Isolate) {
    isolate.set_modify_code_generation_from_strings_callback(modify_code_generation);
    isolate.set_allow_wasm_code_generation_callback(allow_wasm_code_generation);
}

/// Decides whether `eval` or the `Function` constructor may compile `source`.
fn modify_code_generation<'s>(
    scope: &mut PinScope<'s, '_>,
    source: v8::Local<'s, v8::Value>,
    _is_code_like: bool,
) -> v8::ModifyCodeGenerationFromStringsResult<'s> {
    let allowed = if source.is_string() {
        let text = source.to_rust_string_lossy(scope);
        eval_decision(scope, "__zipCSPAllowEval", &text).unwrap_or(true)
    } else {
        true
    };
    v8::ModifyCodeGenerationFromStringsResult {
        codegen_allowed: allowed,
        modified_source: None,
    }
}

/// Decides whether WebAssembly may compile its module source.
extern "C" fn allow_wasm_code_generation(
    context: v8::Local<v8::Context>,
    _source: v8::Local<v8::String>,
) -> bool {
    v8::callback_scope!(unsafe scope, context);
    eval_decision(scope, "__zipCSPAllowWasmEval", "").unwrap_or(true)
}

/// Consumes the trusted-eval bypass flag or asks the CSP module of the realm.
fn eval_decision(scope: &mut PinScope<'_, '_>, hook: &str, text: &str) -> Option<bool> {
    let global = scope.get_current_context().global(scope);
    let bypass_key = string(scope, "__zipCSPBypassOnce")?;
    if let Some(value) = global.get(scope, bypass_key.into())
        && value.is_true()
    {
        global.set(
            scope,
            bypass_key.into(),
            v8::Boolean::new(scope, false).into(),
        );
        return Some(true);
    }
    let document_key = string(scope, "document")?;
    let document = global.get(scope, document_key.into())?;
    if document.is_null() || document.is_undefined() {
        return Some(true);
    }
    let hook_key = string(scope, hook)?;
    let function = global.get(scope, hook_key.into())?;
    let function = v8::Local::<v8::Function>::try_from(function).ok()?;
    let text_value = string(scope, text)?;
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(&try_catch, global.into(), &[document, text_value.into()]);
    if try_catch.has_caught() {
        return Some(true);
    }
    result.map(|value| value.is_true())
}

/// Tells the CSP module that an attribute of an element changed, so an event
/// handler attribute can be checked against `script-src-attr`.
pub(crate) fn handler_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.to_ascii_lowercase().starts_with("on") || name.len() <= 2 {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipCSPHandlerAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}

/// Returns the lowercase hex digest of a UTF-8 string for CSP source hashes.
fn csp_digest(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let algorithm = arguments.get(0).to_rust_string_lossy(scope).to_lowercase();
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let bytes = text.as_bytes();
    let hex = match algorithm.as_str() {
        "sha256" => hex_bytes(&sha256(bytes)),
        "sha384" => hex_bytes(&sha512(bytes, true)),
        "sha512" => hex_bytes(&sha512(bytes, false)),
        _ => String::new(),
    };
    if let Some(value) = v8::String::new(scope, &hex) {
        return_value.set(value.into());
    }
}

fn hex_bytes(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    out
}

fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut message = data.to_vec();
    let bit_length = (data.len() as u64).wrapping_mul(8);
    message.push(0x80);
    while message.len() % 64 != 56 {
        message.push(0);
    }
    message.extend_from_slice(&bit_length.to_be_bytes());
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    for chunk in message.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (index, word) in w[..16].iter_mut().enumerate() {
            let at = index * 4;
            *word = u32::from_be_bytes([chunk[at], chunk[at + 1], chunk[at + 2], chunk[at + 3]]);
        }
        for index in 16..64 {
            let s0 = w[index - 15].rotate_right(7)
                ^ w[index - 15].rotate_right(18)
                ^ (w[index - 15] >> 3);
            let s1 = w[index - 2].rotate_right(17)
                ^ w[index - 2].rotate_right(19)
                ^ (w[index - 2] >> 10);
            w[index] = w[index - 16]
                .wrapping_add(s0)
                .wrapping_add(w[index - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for index in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ (!e & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[index])
                .wrapping_add(w[index]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        let add = [a, b, c, d, e, f, g, hh];
        for index in 0..8 {
            h[index] = h[index].wrapping_add(add[index]);
        }
    }
    let mut out = [0u8; 32];
    for (index, word) in h.iter().enumerate() {
        out[index * 4..index * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn sha512(data: &[u8], is384: bool) -> Vec<u8> {
    const K: [u64; 80] = [
        0x428a2f98d728ae22,
        0x7137449123ef65cd,
        0xb5c0fbcfec4d3b2f,
        0xe9b5dba58189dbbc,
        0x3956c25bf348b538,
        0x59f111f1b605d019,
        0x923f82a4af194f9b,
        0xab1c5ed5da6d8118,
        0xd807aa98a3030242,
        0x12835b0145706fbe,
        0x243185be4ee4b28c,
        0x550c7dc3d5ffb4e2,
        0x72be5d74f27b896f,
        0x80deb1fe3b1696b1,
        0x9bdc06a725c71235,
        0xc19bf174cf692694,
        0xe49b69c19ef14ad2,
        0xefbe4786384f25e3,
        0x0fc19dc68b8cd5b5,
        0x240ca1cc77ac9c65,
        0x2de92c6f592b0275,
        0x4a7484aa6ea6e483,
        0x5cb0a9dcbd41fbd4,
        0x76f988da831153b5,
        0x983e5152ee66dfab,
        0xa831c66d2db43210,
        0xb00327c898fb213f,
        0xbf597fc7beef0ee4,
        0xc6e00bf33da88fc2,
        0xd5a79147930aa725,
        0x06ca6351e003826f,
        0x142929670a0e6e70,
        0x27b70a8546d22ffc,
        0x2e1b21385c26c926,
        0x4d2c6dfc5ac42aed,
        0x53380d139d95b3df,
        0x650a73548baf63de,
        0x766a0abb3c77b2a8,
        0x81c2c92e47edaee6,
        0x92722c851482353b,
        0xa2bfe8a14cf10364,
        0xa81a664bbc423001,
        0xc24b8b70d0f89791,
        0xc76c51a30654be30,
        0xd192e819d6ef5218,
        0xd69906245565a910,
        0xf40e35855771202a,
        0x106aa07032bbd1b8,
        0x19a4c116b8d2d0c8,
        0x1e376c085141ab53,
        0x2748774cdf8eeb99,
        0x34b0bcb5e19b48a8,
        0x391c0cb3c5c95a63,
        0x4ed8aa4ae3418acb,
        0x5b9cca4f7763e373,
        0x682e6ff3d6b2b8a3,
        0x748f82ee5defb2fc,
        0x78a5636f43172f60,
        0x84c87814a1f0ab72,
        0x8cc702081a6439ec,
        0x90befffa23631e28,
        0xa4506cebde82bde9,
        0xbef9a3f7b2c67915,
        0xc67178f2e372532b,
        0xca273eceea26619c,
        0xd186b8c721c0c207,
        0xeada7dd6cde0eb1e,
        0xf57d4f7fee6ed178,
        0x06f067aa72176fba,
        0x0a637dc5a2c898a6,
        0x113f9804bef90dae,
        0x1b710b35131c471b,
        0x28db77f523047d84,
        0x32caab7b40c72493,
        0x3c9ebe0a15c9bebc,
        0x431d67c49c100d4c,
        0x4cc5d4becb3e42b6,
        0x597f299cfc657e2a,
        0x5fcb6fab3ad6faec,
        0x6c44198c4a475817,
    ];
    let mut h: [u64; 8] = if is384 {
        [
            0xcbbb9d5dc1059ed8,
            0x629a292a367cd507,
            0x9159015a3070dd17,
            0x152fecd8f70e5939,
            0x67332667ffc00b31,
            0x8eb44a8768581511,
            0xdb0c2e0d64f98fa7,
            0x47b5481dbefa4fa4,
        ]
    } else {
        [
            0x6a09e667f3bcc908,
            0xbb67ae8584caa73b,
            0x3c6ef372fe94f82b,
            0xa54ff53a5f1d36f1,
            0x510e527fade682d1,
            0x9b05688c2b3e6c1f,
            0x1f83d9abfb41bd6b,
            0x5be0cd19137e2179,
        ]
    };
    let mut message = data.to_vec();
    let bit_length = (data.len() as u128).wrapping_mul(8);
    let high = (bit_length >> 64) as u64;
    let low = bit_length as u64;
    message.push(0x80);
    while message.len() % 128 != 112 {
        message.push(0);
    }
    message.extend_from_slice(&high.to_be_bytes());
    message.extend_from_slice(&low.to_be_bytes());
    for chunk in message.chunks_exact(128) {
        let mut w = [0u64; 80];
        for (index, word) in w[..16].iter_mut().enumerate() {
            let at = index * 8;
            *word = u64::from_be_bytes([
                chunk[at],
                chunk[at + 1],
                chunk[at + 2],
                chunk[at + 3],
                chunk[at + 4],
                chunk[at + 5],
                chunk[at + 6],
                chunk[at + 7],
            ]);
        }
        for index in 16..80 {
            let s0 = w[index - 15].rotate_right(1)
                ^ w[index - 15].rotate_right(8)
                ^ (w[index - 15] >> 7);
            let s1 =
                w[index - 2].rotate_right(19) ^ w[index - 2].rotate_right(61) ^ (w[index - 2] >> 6);
            w[index] = w[index - 16]
                .wrapping_add(s0)
                .wrapping_add(w[index - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for index in 0..80 {
            let s1 = e.rotate_right(14) ^ e.rotate_right(18) ^ e.rotate_right(41);
            let ch = (e & f) ^ (!e & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[index])
                .wrapping_add(w[index]);
            let s0 = a.rotate_right(28) ^ a.rotate_right(34) ^ a.rotate_right(39);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        let add = [a, b, c, d, e, f, g, hh];
        for index in 0..8 {
            h[index] = h[index].wrapping_add(add[index]);
        }
    }
    let mut out = Vec::with_capacity(64);
    for word in h {
        out.extend_from_slice(&word.to_be_bytes());
    }
    out.truncate(if is384 { 48 } else { 64 });
    out
}
