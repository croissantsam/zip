(function () {
  'use strict';

  interface ZipCspPolicy { raw: string; disposition: string; directives: Record<string, string[]>; }
  interface ZipCspPosition {
    sourceFile?: string | undefined;
    lineNumber?: number | undefined;
    columnNumber?: number | undefined;
    sourceText?: string | undefined;
  }
  interface ZipCspReportPosition {
    sourceFile: string | null;
    lineNumber: number | null;
    columnNumber: number | null;
  }
  interface ZipCspFields {
    documentURI: string;
    referrer: string;
    effectiveDirective: string;
    blockedURI: string;
    sourceFile?: string | undefined;
    lineNumber?: number | undefined;
    columnNumber?: number | undefined;
    sample?: string | undefined;
    disposition: string;
    dedupeSample?: string | undefined;
  }
  interface ZipCspExtra {
    effective?: string | undefined;
    element?: ZipCspNode | null | undefined;
    lineNumber?: number | undefined;
    columnNumber?: number | undefined;
    sourceFile?: string | undefined;
    noPosition?: boolean | undefined;
    sample?: string | undefined;
    directiveName?: string | undefined;
    urlHash?: string | undefined;
    evalHash?: string | undefined;
    blockedURI?: string | undefined;
    stack?: string | undefined;
    rawURL?: string | undefined;
    requireWebTransportHashes?: boolean | undefined;
  }
  interface ZipCspNode {
    nodeType?: number; localName?: string; namespaceURI?: string | null;
    ownerDocument?: ZipCspDocument | null;
    getAttribute?: (name: string) => string | null;
    getAttributeNames?: () => string[];
    __zipCSPInlinePosition?: unknown; __zipParserInserted?: boolean;
    __zipCSPHandlers?: Record<string, string | boolean> | undefined;
    nonce?: string | undefined;
    isConnected?: boolean;
    dispatchEvent?: (event: Event) => boolean;
    shadowRoot?: ZipCspNode | null;
    firstChild?: ZipCspNode | null;
    nextSibling?: ZipCspNode | null;
    parentNode?: ZipCspNode | null;
    value?: unknown;
  }
  interface ZipCspDocument extends Document {
    __zipCSPHasHeaderPolicy?: boolean;
    __zipUpgradeInsecureRequests?: boolean;
    __zipBlockAllMixedContent?: boolean;
    __zipCSPNotifyObservers?: (policy: ZipCspPolicy, fields: ZipCspFields, position: ZipCspReportPosition) => void;
    __zipCurrentScriptPosition?: (ZipCspPosition & { sourceText?: string; sourceFile?: string }) | null | undefined;
    __zipCurrentScriptURL?: string;
    __zipSourceHTML?: string;
    __zipSourceCursor?: number;
    __zipCSPPolicies?: ZipCspPolicy[];
    __zipCSPSentReports?: Record<string, boolean>;
    __zipReportingEndpoints?: string;
    __zipReportTo?: string;
    __zipReferrerPolicy?: string;
  }
  type ZipCspDoc = Partial<ZipCspDocument>;
  type ZipCspGlobals = {
    __zipCSPClasses?: boolean | undefined;
    __zipCSPViolationInstalled?: boolean | undefined;
    __zipCSPBypassOnce?: boolean | undefined;
    __zipCSPParse?: (text: unknown, disposition: unknown) => ZipCspPolicy[];
    __zipCSPAddPolicy?: (document_: unknown, text: unknown, disposition: unknown, source?: unknown) => void;
    __zipCSPInlinePosition?: (document_: unknown, text: unknown) => ZipCspPosition;
    __zipCSPAllowFetch?: (document_: unknown, kind: unknown, url: unknown, extra: unknown) => boolean;
    __zipCSPAllowInline?: (document_: unknown, kind: unknown, node: unknown, text: unknown, extra: unknown) => boolean;
    __zipCSPAllowScript?: (node: unknown, url: unknown, text: unknown) => boolean;
    __zipCSPAllowStyle?: (node: unknown, url: unknown, text: unknown, kind: unknown) => boolean;
    __zipCSPInherit?: (parentDocument: unknown, childDocument: unknown) => void;
    __zipCSPHasPolicies?: (document_: unknown) => boolean;
    __zipCSPAllowModule?: (url: unknown, kind: unknown) => boolean;
    document?: Document;
    Event?: typeof Event;
    parent?: (Window & { document?: ZipCspDocument }) | null;
    location?: Location;
    __zipCSPDigest?: (algorithm: string, text: string) => unknown;
    __zipFetchSync?: (...args: unknown[]) => unknown;
    __zipShadowRootOf?: (node: unknown) => ZipCspNode | null;
    __zipEvalScriptSource?: (source: string) => unknown;
    ReportingObserver?: unknown;
    SecurityPolicyViolationEvent?: unknown;
  };
  interface ZipCspAssign {
    __zipCSPParse: unknown;
    __zipCSPAddPolicy: unknown;
    __zipCSPInlinePosition: unknown;
    __zipCSPAllowFetch: unknown;
    __zipCSPAllowInline: unknown;
    __zipCSPAllowScript: unknown;
    __zipCSPAllowStyle: unknown;
    __zipCSPInherit: unknown;
    __zipCSPHandlerAllowed: unknown;
    __zipCSPHandlerAttributeChanged: unknown;
    __zipCSPCheckElementHandlers: unknown;
    __zipCSPCheckDocumentHandlers: unknown;
    __zipCSPAllowEval: unknown;
    __zipCSPAllowWasmEval: unknown;
    __zipEvalTrusted: unknown;
    __zipCSPInstallViolationEvent: unknown;
    __zipCSPHasPolicies: unknown;
    __zipCSPAllowModule: unknown;
    __zipCSPReportFrameAncestors: unknown;
    __zipCSPFrameAncestorsAllowed: unknown;
  }
  if ((globalThis as unknown as ZipCspGlobals).__zipCSPClasses === true) {
    return;
  }
  (globalThis as unknown as ZipCspGlobals).__zipCSPClasses = true;

  function splitPolicyList(text: string): string[] {
    var parts: string[] = [];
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

  function parsePolicy(raw: unknown, disposition: unknown): ZipCspPolicy {
    var directives: Record<string, string[]> = Object.create(null);
    var parts = String(raw).split(';');
    for (var index = 0; index < parts.length; index++) {
      var text = parts[index]!.trim();
      if (text === '') continue;
      var tokens = text.split(/[\t\n\f\r ]+/);
      if (tokens.length === 0) continue;
      var name = tokens.shift()!.toLowerCase();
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

  function reportCleanBlockedUrl(value: unknown): string {
    var text = String(value === undefined || value === null ? '' : value);
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return text.split('#')[0]!;
    try {
      var parsed = new URL(text);
      parsed.username = '';
      parsed.password = '';
      parsed.hash = '';
      return parsed.href;
    } catch (error) {
      return text.split('#')[0]!;
    }
  }

  var POLICY_LISTS = new WeakMap<object, ZipCspPolicy[]>();

  function policiesOf(document_: unknown): ZipCspPolicy[] {
    if (document_ === null || document_ === undefined ||
        typeof document_ !== 'object') {
      return [];
    }
    var list: unknown = null;
    try {
      list = (document_ as ZipCspDocument).__zipCSPPolicies;
    } catch (error) {
      list = null;
    }
    if (!Array.isArray(list)) {
      list = POLICY_LISTS.get(document_);
      if (!Array.isArray(list)) list = [];
      try {
        (document_ as ZipCspDocument).__zipCSPPolicies = list as ZipCspPolicy[];
      } catch (error) {}
    }
    if (Array.isArray(list)) POLICY_LISTS.set(document_, list as ZipCspPolicy[]);
    return list as ZipCspPolicy[];
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPParse = function (text: unknown, disposition: unknown) {
    var result: ZipCspPolicy[] = [];
    if (typeof text !== 'string' || text.trim() === '') return result;
    var raws = splitPolicyList(text);
    for (var index = 0; index < raws.length; index++) {
      var raw = raws[index]!.trim();
      if (raw === '') continue;
      result.push(parsePolicy(raw, disposition));
    }
    return result;
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAddPolicy = function (document_: ZipCspDocument | null | undefined, text: unknown, disposition: unknown, source: unknown) {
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
      var policy = parsed[index]!;
      var duplicate = false;
      for (var existing = 0; existing < list.length; existing++) {
        if (list[existing]!.raw === policy.raw &&
            list[existing]!.disposition === policy.disposition) {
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

