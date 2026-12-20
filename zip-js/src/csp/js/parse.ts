(function () {
  'use strict';

  interface ZipCspPolicy { raw: string; disposition: string; directives: Record<string, string[]>; }
  interface ZipCspNode {
    nodeType?: number; localName?: string; namespaceURI?: string | null;
    ownerDocument?: Document | null;
    getAttribute?: (name: string) => string | null;
    getAttributeNames?: () => string[];
    __zipCSPInlinePosition?: unknown; __zipParserInserted?: boolean;
  }
  interface ZipCspDocument extends Document {
    __zipCSPHasHeaderPolicy?: boolean;
    __zipUpgradeInsecureRequests?: boolean;
    __zipBlockAllMixedContent?: boolean;
    __zipCSPNotifyObservers?: (policy: unknown, fields: unknown, position: unknown) => void;
    __zipCurrentScriptPosition?: unknown;
    __zipReferrerPolicy?: unknown;
  }
  type ZipCspGlobals = {
    __zipCSPClasses?: boolean;
    __zipCSPViolationInstalled?: boolean;
    __zipCSPBypassOnce?: boolean;
  };
  if ((globalThis as unknown as ZipCspGlobals).__zipCSPClasses === true) {
    return;
  }
  (globalThis as unknown as ZipCspGlobals).__zipCSPClasses = true;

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

  globalThis.__zipCSPAddPolicy = function (document_: ZipCspDocument | null | undefined, text, disposition, source) {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object' || typeof text !== 'string' ||
        text.trim() === '') {
      return;
    }
    if (source === 'header') document_.__zipCSPHasHeaderPolicy = true;
    var list = policiesOf(document_);
    if (!Array.isArray(list)) list = [];
    var parsed = globalThis.__zipCSPParse(text, disposition) as ZipCspPolicy[];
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

