(function () {
  'use strict';

  interface ZipCspPolicy {
    raw: string;
    disposition: string;
    directives: Record<string, string[]>;
  }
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
    nodeType?: number;
    localName?: string;
    namespaceURI?: string | null;
    ownerDocument?: ZipCspDocument | null;
    getAttribute?: (name: string) => string | null;
    getAttributeNames?: () => string[];
    __zipCSPInlinePosition?: unknown;
    __zipParserInserted?: boolean;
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
    __zipCSPNotifyObservers?: (
      policy: ZipCspPolicy,
      fields: ZipCspFields,
      position: ZipCspReportPosition,
    ) => void;
    __zipCurrentScriptPosition?:
      | (ZipCspPosition & { sourceText?: string; sourceFile?: string })
      | null
      | undefined;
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
    __zipCSPAddPolicy?: (
      document_: unknown,
      text: unknown,
      disposition: unknown,
      source?: unknown,
    ) => void;
    __zipCSPInlinePosition?: (document_: unknown, text: unknown) => ZipCspPosition;
    __zipCSPAllowFetch?: (
      document_: unknown,
      kind: unknown,
      url: unknown,
      extra: unknown,
    ) => boolean;
    __zipCSPAllowInline?: (
      document_: unknown,
      kind: unknown,
      node: unknown,
      text: unknown,
      extra: unknown,
    ) => boolean;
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
      disposition: disposition === 'report-only' ? 'report-only' : 'enforce',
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
    if (document_ === null || document_ === undefined || typeof document_ !== 'object') {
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

  (globalThis as unknown as ZipCspAssign).__zipCSPParse = function (
    text: unknown,
    disposition: unknown,
  ) {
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

  (globalThis as unknown as ZipCspAssign).__zipCSPAddPolicy = function (
    document_: ZipCspDocument | null | undefined,
    text: unknown,
    disposition: unknown,
    source: unknown,
  ) {
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_ !== 'object' ||
      typeof text !== 'string' ||
      text.trim() === ''
    ) {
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
        if (
          list[existing]!.raw === policy.raw &&
          list[existing]!.disposition === policy.disposition
        ) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) list.push(policy);
      if (
        policy.disposition !== 'report-only' &&
        Object.prototype.hasOwnProperty.call(policy.directives, 'upgrade-insecure-requests')
      ) {
        document_.__zipUpgradeInsecureRequests = true;
      }
      if (
        policy.disposition !== 'report-only' &&
        Object.prototype.hasOwnProperty.call(policy.directives, 'block-all-mixed-content')
      ) {
        document_.__zipBlockAllMixedContent = true;
      }
    }
  };

  interface CSPInlineExtra {
    lineNumber?: number | undefined;
    columnNumber?: number | undefined;
    element?: unknown | undefined;
  }

  function documentUrl(document_: ZipCspDoc | null | undefined): string {
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.URL === 'string' &&
      document_.URL !== '' &&
      document_.URL !== 'about:blank' &&
      document_.URL !== 'about:srcdoc'
    ) {
      return document_.URL;
    }
    try {
      if (
        (globalThis as unknown as { parent?: unknown }).parent &&
        (globalThis as unknown as { parent?: unknown }).parent !== globalThis &&
        globalThis.parent.location &&
        typeof globalThis.parent.location.href === 'string' &&
        globalThis.parent.location.href !== 'about:blank' &&
        globalThis.parent.location.href !== 'about:srcdoc'
      ) {
        return globalThis.parent.location.href;
      }
    } catch (error) {}
    try {
      var loc = globalThis.location && globalThis.location.href;
      if (
        typeof loc === 'string' &&
        loc !== '' &&
        loc !== 'about:blank' &&
        loc !== 'about:srcdoc'
      ) {
        return loc;
      }
    } catch (error) {}
    return '';
  }

  function absoluteUrl(value: unknown, document_: ZipCspDoc | null | undefined): string {
    var text = String(value === null || value === undefined ? '' : value);
    var base = documentUrl(document_);
    try {
      if (typeof URL === 'function') {
        return base === '' ? new URL(text).href : new URL(text, base).href;
      }
    } catch (error) {}
    return text;
  }

  function originOf(value: unknown): string {
    try {
      if (typeof URL === 'function') {
        var parsed = new URL(value as string);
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

  function defaultPort(protocol: string): string {
    if (protocol === 'http:') return '80';
    if (protocol === 'https:') return '443';
    if (protocol === 'ws:') return '80';
    if (protocol === 'wss:') return '443';
    if (protocol === 'ftp:') return '21';
    return '';
  }

  function sameOrigin(left: unknown, right: unknown): boolean {
    var a = originOf(left);
    var b = originOf(right);
    return a !== '' && a !== 'null' && a === b;
  }

  function lowerTrim(value: unknown): string {
    return String(value).trim().toLowerCase();
  }

  function isKeyword(token: string): boolean {
    return token.length >= 2 && token.charAt(0) === "'" && token.charAt(token.length - 1) === "'";
  }

  function isNonceable(node: ZipCspNode): boolean {
    var names: string[];
    try {
      names = typeof node.getAttributeNames === 'function' ? node.getAttributeNames() : [];
    } catch (error) {
      return true;
    }
    for (var index = 0; index < names.length; index++) {
      var name = String(names[index]).toLowerCase();
      if (name.indexOf('<script') >= 0 || name.indexOf('<style') >= 0 || name.indexOf('<link') >= 0)
        return false;
      var value;
      try {
        value = typeof node.getAttribute === 'function' ? node.getAttribute(names[index]!) : null;
      } catch (error) {
        value = null;
      }
      if (value !== null && value !== undefined) {
        value = String(value).toLowerCase();
        if (
          value.indexOf('<script') >= 0 ||
          value.indexOf('<style') >= 0 ||
          value.indexOf('<link') >= 0
        )
          return false;
      }
    }
    return true;
  }

  function base64ToHex(value: unknown): string | null {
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

  function inlineHashMatches(list: ArrayLike<unknown>, text: unknown): boolean {
    if (typeof text !== 'string' || typeof globalThis.__zipCSPDigest !== 'function') {
      return false;
    }
    var computed: Record<string, string> = {};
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

  function directiveFor(
    policy: ZipCspPolicy,
    name: string,
  ): { name: string; list: string[] } | null {
    if (Object.prototype.hasOwnProperty.call(policy.directives, name)) {
      return { name: name, list: policy.directives[name]! };
    }
    return null;
  }

  function directiveList(names: unknown[]): unknown[] {
    for (var index = 0; index < names.length; index++) {
      if (names[index] !== null && names[index] !== undefined) {
        names.push(names[index]);
      }
    }
    return names;
  }

  function fetchDirectivesFor(kind: string): string[] {
    if (kind === 'img' || kind === 'img-src') return ['img-src', 'default-src'];
    if (kind === 'connect' || kind === 'connect-src') return ['connect-src', 'default-src'];
    if (kind === 'style' || kind === 'style-src')
      return ['style-src-elem', 'style-src', 'default-src'];
    if (kind === 'script' || kind === 'script-src')
      return ['script-src-elem', 'script-src', 'default-src'];
    if (kind === 'frame' || kind === 'frame-src') return ['frame-src', 'child-src', 'default-src'];
    if (kind === 'font' || kind === 'font-src') return ['font-src', 'default-src'];
    if (kind === 'media' || kind === 'media-src') return ['media-src', 'default-src'];
    if (kind === 'object' || kind === 'object-src') return ['object-src', 'default-src'];
    if (kind === 'worker' || kind === 'worker-src')
      return ['worker-src', 'child-src', 'script-src', 'default-src'];
    if (kind === 'base-uri') return ['base-uri'];
    if (kind === 'form-action') return ['form-action'];
    if (kind === 'frame-ancestors') return ['frame-ancestors'];
    return [kind, 'default-src'];
  }

  function controllingDirective(
    policy: ZipCspPolicy,
    names: string[],
  ): { name: string; list: string[] } | null {
    for (var index = 0; index < names.length; index++) {
      var found = directiveFor(policy, names[index]!);
      if (found !== null) return found;
    }
    return null;
  }

  function eventProperty(event: object, name: string, value: unknown): void {
    try {
      Object.defineProperty(event, name, {
        value: value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } catch (error) {}
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPInlinePosition = function (
    document_: ZipCspDoc,
    text: unknown,
  ) {
    return inlinePosition(document_, text);
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowFetch = function (
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    url: unknown,
    extra: unknown,
  ) {
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    return checkUrl(document_, kind, url, (extra || {}) as ZipCspExtra);
  };

  function inlinePosition(document_: ZipCspDoc, text: unknown): ZipCspPosition {
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.__zipSourceHTML !== 'string' ||
      typeof text !== 'string' ||
      text === ''
    ) {
      return {};
    }
    var source = document_.__zipSourceHTML;
    var cursor = typeof document_.__zipSourceCursor === 'number' ? document_.__zipSourceCursor : 0;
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
    return { lineNumber: line, columnNumber: column };
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowInline = function (
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    node: unknown,
    text: unknown,
    extra: unknown,
  ) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var names: string[] =
      kind === 'style-attr'
        ? ['style-src-attr', 'style-src', 'default-src']
        : kind === 'style'
          ? ['style-src-elem', 'style-src', 'default-src']
          : ['script-src-elem', 'script-src', 'default-src'];
    var effective =
      kind === 'style-attr'
        ? 'style-src-attr'
        : kind === 'style'
          ? 'style-src-elem'
          : 'script-src-elem';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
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
      if (!allowed && nonceMatches(directive.list, node as ZipCspNode | null | undefined)) {
        allowed = true;
      }
      if (!allowed && typeof text === 'string' && inlineHashMatches(directive.list, text)) {
        allowed = true;
      }
      if (!allowed) {
        fireViolation(document_, policy, effective, 'inline', (extra || {}) as ZipCspExtra);
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowScript = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra: CSPInlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try {
        node.__zipCSPInlinePosition = inlineExtra;
      } catch (error) {}
      return globalThis.__zipCSPAllowInline(
        document_,
        'script',
        node,
        text || '',
        inlineExtra,
      ) as boolean;
    }
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node,
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowStyle = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
    kind: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra: CSPInlineExtra =
        inlineKind === 'style-attr' || (inlineKind === 'style' && node.__zipParserInserted === true)
          ? inlinePosition(document_, text || '')
          : {};
      inlineStyleExtra.element = node;
      return globalThis.__zipCSPAllowInline(
        document_,
        inlineKind,
        node,
        text || '',
        inlineStyleExtra,
      ) as boolean;
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node,
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPInherit = function (
    parentDocument: ZipCspDoc | null | undefined,
    childDocument: ZipCspDoc | null | undefined,
  ) {
    if (
      parentDocument === null ||
      parentDocument === undefined ||
      childDocument === null ||
      childDocument === undefined
    ) {
      return;
    }
    var policies = policiesOf(parentDocument);
    if (policies.length === 0) return;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      globalThis.__zipCSPAddPolicy(
        childDocument,
        policy.raw,
        policy.disposition,
        parentDocument.__zipCSPHasHeaderPolicy === true ? 'header' : undefined,
      );
    }
  };

  // ----- Source list matching helpers -----

  function hasToken(list: ArrayLike<unknown>, wanted: string): boolean {
    for (var index = 0; index < list.length; index++) {
      if (String(list[index]).trim().toLowerCase() === wanted) return true;
    }
    return false;
  }

  function hasNonceSource(list: ArrayLike<unknown>): boolean {
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.slice(0, 7).toLowerCase() === "'nonce-" && token.slice(-1) === "'") {
        return true;
      }
    }
    return false;
  }

  function hasHashSource(list: ArrayLike<unknown>): boolean {
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.charAt(0) === "'" && token.charAt(token.length - 1) === "'") {
        var inner = token.slice(1, -1).toLowerCase();
        if (
          inner.indexOf('sha256-') === 0 ||
          inner.indexOf('sha384-') === 0 ||
          inner.indexOf('sha512-') === 0
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function hasStrictDynamic(list: ArrayLike<unknown>): boolean {
    return (
      (hasToken(list, "'strict-dynamic'") || hasToken(list, "'strict-dynamic-url'")) &&
      (hasNonceSource(list) || hasHashSource(list) || hasParseableUrlHash(list))
    );
  }

  function nonceMatches(list: ArrayLike<unknown>, node: ZipCspNode | null | undefined): boolean {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    if (!isNonceable(node)) return false;
    var nonce: string | null | undefined = null;
    try {
      if (typeof node.nonce === 'string') nonce = node.nonce;
      if (nonce === null && typeof node.getAttribute === 'function') {
        nonce = node.getAttribute('nonce');
      }
    } catch (error) {
      nonce = null;
    }
    if (nonce === null || nonce === undefined) return false;
    nonce = String(nonce).trim();
    if (nonce === '') return false;
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.slice(0, 7).toLowerCase() === "'nonce-" && token.slice(-1) === "'") {
        if (token.slice(7, -1) === nonce) return true;
      }
    }
    return false;
  }

  function effectivePortValue(protocol: string): string {
    if (protocol === 'http:' || protocol === 'ws:') return '80';
    if (protocol === 'https:' || protocol === 'wss:') return '443';
    if (protocol === 'ftp:') return '21';
    return '';
  }

  function effectivePortOf(url: URL): string {
    if (url.port !== '') return String(url.port);
    return effectivePortValue(url.protocol);
  }

  function schemeMatches(sourceScheme: string, targetScheme: string): boolean {
    if (sourceScheme === targetScheme) return true;
    if (sourceScheme === 'http:' && targetScheme === 'https:') return true;
    if (sourceScheme === 'ws:' && targetScheme === 'wss:') return true;
    return false;
  }

  function selfMatches(url: string, document_: ZipCspDoc | null | undefined): boolean {
    var docValue = documentUrl(document_);
    if (docValue === '') return false;
    var target: URL;
    var docUrl: URL;
    try {
      target = new URL(url);
      docUrl = new URL(docValue);
    } catch (error) {
      return false;
    }
    var targetProtocol = target.protocol;
    var docProtocol = docUrl.protocol;
    if (
      targetProtocol === 'data:' ||
      targetProtocol === 'blob:' ||
      targetProtocol === 'filesystem:' ||
      targetProtocol === 'javascript:' ||
      targetProtocol === 'about:'
    ) {
      return false;
    }
    if (
      docProtocol === 'data:' ||
      docProtocol === 'blob:' ||
      docProtocol === 'filesystem:' ||
      docProtocol === 'about:'
    ) {
      return false;
    }
    if (target.hostname.toLowerCase() !== docUrl.hostname.toLowerCase()) {
      return false;
    }
    if (effectivePortOf(target) !== effectivePortOf(docUrl)) return false;
    if (targetProtocol === docProtocol) return true;
    function base(scheme: string): string {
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

  function hostMatches(
    token: unknown,
    url: string,
    document_: ZipCspDoc | null | undefined,
  ): boolean {
    var target: URL;
    try {
      target = new URL(url);
    } catch (error) {
      return false;
    }
    var scheme = '';
    var rest = String(token);
    var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(rest);
    if (schemeMatch !== null) {
      scheme = schemeMatch[1]!.toLowerCase() + ':';
      rest = rest.slice(schemeMatch[0]!.length);
    } else if (rest.slice(0, 2) === '//') {
      rest = rest.slice(2);
    }
    if (scheme !== '') {
      if (!schemeMatches(scheme, target.protocol)) return false;
    } else {
      var docScheme = '';
      try {
        docScheme = new URL(documentUrl(document_)).protocol;
      } catch (error) {
        docScheme = '';
      }
      if (docScheme !== '') {
        if (!schemeMatches(docScheme, target.protocol)) {
          if (
            !(docScheme === 'http:' && (target.protocol === 'ws:' || target.protocol === 'wss:')) &&
            !(docScheme === 'https:' && target.protocol === 'wss:')
          ) {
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
    } else if (host.slice(0, 2) === '*.') {
      var suffix = host.slice(1);
      if (
        targetHost.length <= suffix.length ||
        targetHost.slice(targetHost.length - suffix.length) !== suffix
      ) {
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
      var actualPath: string;
      try {
        actualPath = target.pathname;
      } catch (error) {
        actualPath = '/';
      }
      if (pathPart.charAt(pathPart.length - 1) === '/') {
        if (actualPath.indexOf(pathPart) !== 0) return false;
      } else if (actualPath !== pathPart) {
        return false;
      }
    }
    return true;
  }

  function urlMatchesSource(
    url: string,
    token: unknown,
    document_: ZipCspDoc | null | undefined,
  ): boolean {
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

  function stackPosition(
    document_: ZipCspDoc | null | undefined,
    extra: ZipCspExtra | null | undefined,
  ): ZipCspPosition {
    try {
      (Error as unknown as { stackTraceLimit: number }).stackTraceLimit = 50;
      var error = new Error();
      var stack =
        extra && typeof extra.stack === 'string' && extra.stack !== ''
          ? extra.stack
          : typeof error.stack === 'string'
            ? error.stack
            : '';
      var doc = documentUrl(document_);
      var lines = stack.split('\n');
      var base = document_ ? document_.__zipCurrentScriptPosition : undefined;
      var anonymous: RegExpExecArray | null = null;
      var sourceDocument: ZipCspDoc | null | undefined = document_;
      try {
        if (
          globalThis.document &&
          (globalThis.document as unknown as ZipCspDocument).__zipCurrentScriptPosition
        ) {
          sourceDocument = globalThis.document;
        }
      } catch (error) {}
      if (sourceDocument !== document_) {
        base = sourceDocument!.__zipCurrentScriptPosition;
        doc = documentUrl(sourceDocument);
      }
      if (!base) {
        try {
          var parentWindow = (globalThis as unknown as ZipCspGlobals).parent;
          if (
            parentWindow &&
            (parentWindow as unknown) !== globalThis &&
            parentWindow.document &&
            (parentWindow.document as unknown as ZipCspDocument).__zipCurrentScriptPosition
          ) {
            sourceDocument = parentWindow.document as ZipCspDocument;
            base = sourceDocument.__zipCurrentScriptPosition;
            doc = documentUrl(sourceDocument);
          }
        } catch (error) {}
      }
      var source =
        sourceDocument && typeof sourceDocument.__zipSourceHTML === 'string'
          ? sourceDocument.__zipSourceHTML
          : '';
      var totalLines = source === '' ? 0 : source.split('\n').length;
      if (base && typeof base.lineNumber === 'number') {
        for (var index = 0; index < lines.length; index++) {
          var match = /((?:https?|file|data|blob):[^\s()]+?):(\d+):(\d+)/.exec(lines[index]!);
          if (match !== null) {
            var sourceFile = match[1]!;
            if (sourceFile.slice(0, 5) === 'data:') sourceFile = 'data';
            else if (sourceFile.slice(0, 5) === 'blob:') sourceFile = 'blob';
            else if (sourceDocument && typeof sourceDocument.__zipCurrentScriptURL === 'string') {
              var currentUrl = sourceDocument.__zipCurrentScriptURL;
              if (currentUrl.slice(0, 5) === 'data:') sourceFile = 'data';
              else if (currentUrl.slice(0, 5) === 'blob:') sourceFile = 'blob';
            }
            return {
              sourceFile: sourceFile,
              lineNumber: Number(match[2]),
              columnNumber: Number(match[3]),
            };
          }
          var anon = /<anonymous>:(\d+):(\d+)/.exec(lines[index]!);
          if (anon !== null) {
            var candidateLine = base.lineNumber! + Number(anon[1]) - 1;
            if (candidateLine > 0 && (totalLines === 0 || candidateLine <= totalLines)) {
              anonymous = anon;
              break;
            }
          }
        }
      }
      if (anonymous !== null && base && typeof base.lineNumber === 'number') {
        var relativeLine = Number(anonymous[1]);
        var relativeColumn = Number(anonymous[2]);
        var absoluteLine = base.lineNumber! + relativeLine - 1;
        var columnNumber = relativeColumn;
        if (relativeLine === 1 && typeof base.columnNumber === 'number' && base.columnNumber > 0) {
          columnNumber = base.columnNumber + relativeColumn - 1;
        }
        var columnSource =
          base && typeof base.sourceText === 'string'
            ? base.sourceText
            : base && typeof base.sourceFile === 'string'
              ? ''
              : source;
        if (columnSource !== '') {
          var sourceLines = columnSource.split('\n');
          if (absoluteLine >= 1 && absoluteLine <= sourceLines.length) {
            var lineText = sourceLines[absoluteLine - 1]!;
            var firstNonSpace = lineText.search(/\S/);
            var atColumn = lineText.charAt(columnNumber - 1);
            if (firstNonSpace >= 0 && (atColumn === '=' || atColumn === ' ' || atColumn === '\t')) {
              columnNumber = firstNonSpace + 1;
            }
          }
        }
        return {
          sourceFile:
            base && typeof base.sourceFile === 'string' && base.sourceFile !== ''
              ? base.sourceFile
              : doc,
          lineNumber: absoluteLine,
          columnNumber: columnNumber,
        };
      }
    } catch (error) {}
    return {};
  }

  function urlHashSourceParts(token: unknown): { algorithm: string; hex: string } | null {
    var text = String(token).trim();
    if (text.length < 4 || text.charAt(0) !== "'" || text.charAt(text.length - 1) !== "'")
      return null;
    var inner = text.slice(1, -1);
    var match = /^(url-(sha256|sha384|sha512))-(.+)$/i.exec(inner);
    if (match === null) return null;
    var algorithm = match[2]!.toLowerCase();
    var encoded = match[3]!;
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded)) return null;
    var hex = base64ToHex(encoded);
    if (hex === null) return null;
    var wanted = algorithm === 'sha256' ? 64 : algorithm === 'sha384' ? 96 : 128;
    if (hex.length !== wanted) return null;
    return { algorithm: algorithm, hex: hex };
  }

  function hasParseableUrlHash(list: ArrayLike<unknown> | null | undefined): boolean {
    if (!list) return false;
    for (var index = 0; index < list.length; index++) {
      if (urlHashSourceParts(list[index]) !== null) return true;
    }
    return false;
  }

  function urlHashMatches(list: ArrayLike<unknown>, urlString: unknown): boolean {
    if (
      typeof urlString !== 'string' ||
      urlString === '' ||
      typeof globalThis.__zipCSPDigest !== 'function'
    )
      return false;
    var computed: Record<string, string> = {};
    for (var index = 0; index < list.length; index++) {
      var parts = urlHashSourceParts(list[index]);
      if (parts === null) continue;
      if (computed[parts.algorithm] === undefined) {
        computed[parts.algorithm] = String(
          globalThis.__zipCSPDigest(parts.algorithm, urlString),
        ).toLowerCase();
      }
      if (computed[parts.algorithm] === parts.hex) return true;
    }
    return false;
  }

  function hexToBase64(hex: string): string {
    var binary = '';
    for (var index = 0; index + 1 < hex.length; index += 2) {
      binary += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
    }
    try {
      return btoa(binary);
    } catch (error) {
      return '';
    }
  }

  function urlHashForReport(urlString: string): string {
    if (typeof globalThis.__zipCSPDigest !== 'function') return '';
    var hex = String(globalThis.__zipCSPDigest('sha256', urlString)).toLowerCase();
    return 'url-sha256-' + hexToBase64(hex);
  }

  function directiveHasReportSample(
    policy: ZipCspPolicy | null | undefined,
    directiveName: unknown,
  ): boolean {
    if (!policy || !policy.directives || !directiveName) return false;
    var list = policy.directives[String(directiveName).toLowerCase()];
    if (!list) return false;
    return hasToken(list, "'report-sample'");
  }

  function stripReportToken(token: unknown): string {
    var text = String(token).trim();
    if (
      text.length >= 2 &&
      ((text.charAt(0) === '"' && text.charAt(text.length - 1) === '"') ||
        (text.charAt(0) === "'" && text.charAt(text.length - 1) === "'"))
    ) {
      text = text.slice(1, -1);
    }
    return text;
  }

  function parseReportingEndpointsHeader(text: unknown): Record<string, string> {
    var map: Record<string, string> = {};
    if (typeof text !== 'string' || text === '') return map;
    var pattern = /([A-Za-z0-9_.-]+)\s*=\s*"([^"]*)"/g;
    var match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      map[match[1]!] = match[2]!;
    }
    return map;
  }

  function parseReportToHeader(text: unknown): Array<Record<string, unknown>> {
    var entries: Array<Record<string, unknown>> = [];
    if (typeof text !== 'string' || text.trim() === '') return entries;
    try {
      var value = JSON.parse(text);
      if (Array.isArray(value)) {
        for (var index = 0; index < value.length; index++) {
          if (value[index] && typeof value[index] === 'object') {
            entries.push(value[index] as Record<string, unknown>);
          }
        }
      } else if (value && typeof value === 'object') {
        entries.push(value as Record<string, unknown>);
      }
    } catch (error) {}
    return entries;
  }

  function reportingEndpointUrls(
    document_: ZipCspDoc | null | undefined,
    groupName: unknown,
  ): string[] {
    var urls: string[] = [];
    if (typeof groupName !== 'string' || groupName === '') return urls;
    var endpoints = parseReportingEndpointsHeader(
      document_ && typeof document_.__zipReportingEndpoints === 'string'
        ? document_.__zipReportingEndpoints
        : '',
    );
    if (Object.prototype.hasOwnProperty.call(endpoints, groupName) && endpoints[groupName] !== '') {
      var direct = absoluteUrl(endpoints[groupName as string], document_);
      if (/^https?:/i.test(direct)) urls.push(direct);
    }
    if (urls.length > 0) return urls;
    var groups = parseReportToHeader(
      document_ && typeof document_.__zipReportTo === 'string' ? document_.__zipReportTo : '',
    );
    for (var index = 0; index < groups.length; index++) {
      var group = groups[index]!;
      if (String(group['group'] || '') !== groupName) continue;
      var list = Array.isArray(group['endpoints']) ? (group['endpoints'] as unknown[]) : [];
      for (var endpointIndex = 0; endpointIndex < list.length; endpointIndex++) {
        var endpoint = list[endpointIndex] as { url?: unknown } | null | undefined;
        if (!endpoint || typeof endpoint.url !== 'string' || endpoint.url === '') continue;
        var target = absoluteUrl(endpoint.url, document_);
        if (/^https?:/i.test(target)) urls.push(target);
      }
    }
    return urls;
  }

  function reportingApiBody(
    policy: ZipCspPolicy,
    fields: ZipCspFields,
    position: ZipCspPosition | ZipCspReportPosition | null | undefined,
    statusCode: number,
  ): Record<string, unknown> {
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
      statusCode: statusCode,
    };
  }

  function sendViolationReports(
    document_: ZipCspDoc | null | undefined,
    policy: ZipCspPolicy | null | undefined,
    fields: ZipCspFields,
    position: ZipCspPosition | ZipCspReportPosition | null | undefined,
  ): void {
    if (
      policy === null ||
      policy === undefined ||
      !policy.directives ||
      typeof globalThis.__zipFetchSync !== 'function'
    ) {
      return;
    }
    var sentStore: Record<string, boolean> | null | undefined = document_!.__zipCSPSentReports;
    if (sentStore === undefined || sentStore === null) {
      sentStore = {};
      try {
        Object.defineProperty(document_, '__zipCSPSentReports', {
          value: sentStore,
          configurable: true,
        });
      } catch (error) {
        return;
      }
    }
    var dedupeKey: string;
    try {
      dedupeKey = JSON.stringify([
        policy.raw,
        fields.effectiveDirective,
        fields.blockedURI,
        fields.sourceFile,
        fields.lineNumber,
        fields.columnNumber,
        fields.disposition,
        fields.dedupeSample || '',
        fields.referrer,
      ]) as string;
    } catch (error) {
      return;
    }
    if (sentStore[dedupeKey] === true) return;
    sentStore[dedupeKey] = true;
    var reportToList = policy.directives['report-to'];
    var useReportTo = !!reportToList && reportToList.length > 0;
    var targets = [];
    if (useReportTo) {
      var group = stripReportToken(reportToList![0]!);
      targets = reportingEndpointUrls(document_, group);
      if (targets.length === 0) return;
    } else {
      var list = policy.directives['report-uri'];
      if (!list || list.length === 0) return;
      for (var listIndex = 0; listIndex < list.length; listIndex++) {
        var token = stripReportToken(list[listIndex]!);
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
        body: reportingApiBody(policy, fields, position, 200),
      };
      try {
        payload = JSON.stringify([entry]);
      } catch (error) {
        return;
      }
    } else {
      var report: Record<string, unknown> = {
        'document-uri': fields.documentURI,
        referrer: fields.referrer,
        'violated-directive': fields.effectiveDirective,
        'effective-directive': fields.effectiveDirective,
        'original-policy': policy.raw,
        'blocked-uri': fields.blockedURI,
        'source-file': fields.sourceFile,
        'line-number': fields.lineNumber,
        'column-number': fields.columnNumber,
        'status-code': 200,
        disposition: fields.disposition,
      };
      if (fields.sample !== '') report['script-sample'] = fields.sample;
      try {
        payload = JSON.stringify({ 'csp-report': report });
      } catch (error) {
        return;
      }
    }
    var documentOrigin = originOf(fields.documentURI);
    var headers = 'content-type\0' + contentType + '\n';
    if (documentOrigin !== '' && documentOrigin !== 'null') {
      headers += 'origin\0' + documentOrigin + '\n';
    }
    for (var index = 0; index < targets.length; index++) {
      try {
        globalThis.__zipFetchSync(
          'POST',
          targets[index]!,
          headers,
          payload,
          'follow',
          fields.referrer,
          document_!.__zipReferrerPolicy || '',
          'no-store',
          'same-origin',
          'no-cors',
          false,
          false,
          fields.documentURI || '',
        );
      } catch (error) {}
    }
  }

  function fireViolation(
    document_: ZipCspDoc | null | undefined,
    policy: ZipCspPolicy,
    effective: unknown,
    blockedURI: unknown,
    extra: ZipCspExtra | null | undefined,
  ): void {
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.dispatchEvent !== 'function'
    ) {
      return;
    }
    var referrer = '';
    try {
      if (typeof document_.referrer === 'string') referrer = document_.referrer;
    } catch (error) {}
    var sourceFile = extra && extra.sourceFile !== undefined ? String(extra.sourceFile) : '';
    var lineNumber = 0;
    var columnNumber = 0;
    var hasPosition = false;
    var explicit =
      extra &&
      (Object.prototype.hasOwnProperty.call(extra, 'lineNumber') ||
        Object.prototype.hasOwnProperty.call(extra, 'columnNumber'));
    if (explicit) {
      if (extra!.lineNumber !== undefined) lineNumber = Number(extra!.lineNumber) || 0;
      if (extra!.columnNumber !== undefined) columnNumber = Number(extra!.columnNumber) || 0;
      hasPosition = lineNumber > 0 || columnNumber > 0;
    } else if (!(extra && extra.noPosition === true)) {
      var position = stackPosition(document_, extra);
      if (position.sourceFile !== undefined) {
        if (!(extra && extra.sourceFile !== undefined)) {
          sourceFile = position.sourceFile;
        }
        lineNumber = position.lineNumber!;
        columnNumber = position.columnNumber!;
        hasPosition = true;
      }
    }
    var sample = '';
    if (
      extra &&
      extra.sample !== undefined &&
      directiveHasReportSample(policy, extra.directiveName)
    ) {
      sample = String(extra.sample).slice(0, 40);
    }
    var disposition = policy.disposition === 'report-only' ? 'report' : 'enforce';
    var cleanDocumentURI = (documentUrl(document_) || document_.URL || '').split('#')[0]!;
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
      composed: true,
    };
    var event: Event | null = null;
    try {
      var Ctor = globalThis.SecurityPolicyViolationEvent;
      if (typeof Ctor === 'function') {
        event = new Ctor(
          'securitypolicyviolation',
          init as unknown as SecurityPolicyViolationEventInit,
        );
      } else {
        event = new Event('securitypolicyviolation', init);
      }
    } catch (error) {
      try {
        event = new Event('securitypolicyviolation', init);
      } catch (fallback) {
        event = new Event('securitypolicyviolation');
      }
    }
    eventProperty(event!, 'referrerPolicy', document_!.__zipReferrerPolicy || '');
    eventProperty(
      event!,
      'urlHash',
      extra && typeof extra.urlHash === 'string' ? extra.urlHash : '',
    );
    eventProperty(
      event!,
      'evalHash',
      extra && typeof extra.evalHash === 'string' ? extra.evalHash : '',
    );
    var violationFields: ZipCspFields = {
      documentURI: init.documentURI,
      referrer: init.referrer,
      effectiveDirective: init.effectiveDirective,
      blockedURI: init.blockedURI,
      sourceFile: init.sourceFile,
      lineNumber: init.lineNumber,
      columnNumber: init.columnNumber,
      sample: init.sample,
      disposition: init.disposition,
      dedupeSample: extra && extra.sample !== undefined ? String(extra.sample) : '',
    };
    var reportPosition: ZipCspReportPosition = {
      sourceFile: hasPosition ? sourceFile : null,
      lineNumber: hasPosition && lineNumber > 0 ? lineNumber : null,
      columnNumber: hasPosition && columnNumber > 0 ? columnNumber : null,
    };
    sendViolationReports(document_, policy, violationFields, reportPosition);
    if (
      typeof document_.__zipCSPNotifyObservers === 'function' &&
      document_ !== globalThis.document
    ) {
      try {
        document_.__zipCSPNotifyObservers(policy, violationFields, reportPosition);
      } catch (error) {}
    } else {
      notifyReportingObservers(policy, violationFields, reportPosition);
    }
    var element = extra && extra.element && extra.element.nodeType === 1 ? extra.element : null;
    var realm = null;
    try {
      if (element !== null && element.ownerDocument && element.ownerDocument.defaultView) {
        realm = element.ownerDocument.defaultView;
      }
    } catch (error) {
      realm = null;
    }
    var view = null;
    try {
      view = document_.defaultView || null;
    } catch (error) {
      view = null;
    }
    var dispatch = function () {
      var target: ZipCspDoc | ZipCspNode = document_;
      if (
        element !== null &&
        element.isConnected === true &&
        element.ownerDocument === document_ &&
        typeof element.dispatchEvent === 'function'
      ) {
        target = element;
      }
      try {
        (target as ZipCspDoc).dispatchEvent!(event!);
      } catch (error) {}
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

  function checkUrl(
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    rawUrl: unknown,
    extra: ZipCspExtra | null | undefined,
  ): boolean {
    var url = absoluteUrl(rawUrl, document_);
    var names = fetchDirectivesFor(kind as string);
    var effective = extra && extra.effective ? String(extra.effective) : names[0]!;
    var policies = policiesOf(document_);
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var list = directive.list;
      var allowed = false;
      var element = extra && extra.element && extra.element.nodeType === 1 ? extra.element : null;
      if (element !== null && nonceMatches(list, element)) allowed = true;
      if (!allowed && kind === 'script' && element !== null) {
        var integrity = null;
        try {
          integrity =
            typeof element.getAttribute === 'function' ? element.getAttribute('integrity') : null;
        } catch (error) {
          integrity = null;
        }
        if (typeof integrity === 'string' && integrity.trim() !== '') {
          var metadata = integrity.trim().split(/\s+/);
          var hashes: string[] = [];
          for (var item = 0; item < metadata.length; item++) {
            if (/^sha(256|384|512)-/i.test(metadata[item]!)) {
              hashes.push(metadata[item]!.toLowerCase());
            }
          }
          if (hashes.length > 0) {
            var allMatch = true;
            for (var hashIndex = 0; hashIndex < hashes.length; hashIndex++) {
              var candidate = hashes[hashIndex];
              var found = false;
              for (var tokenIndex = 0; tokenIndex < list.length; tokenIndex++) {
                var token = String(list[tokenIndex]).trim();
                if (
                  token.charAt(0) === "'" &&
                  token.slice(-1) === "'" &&
                  /^'(sha256|sha384|sha512)-/i.test(token) &&
                  token.slice(1, -1).toLowerCase() === candidate
                ) {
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
      var rawForHash = extra && typeof extra.rawURL === 'string' ? extra.rawURL : String(rawUrl);
      if (!allowed && kind === 'script' && hasUrlHashes) {
        if (urlHashMatches(list, rawForHash) || (rawForHash !== url && urlHashMatches(list, url))) {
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
        var violationExtra: ZipCspExtra = extra || {};
        violationExtra.directiveName = directive.name;
        if (
          kind === 'script' ||
          kind === 'script-src' ||
          kind === 'script-src-elem' ||
          kind === 'worker-src'
        ) {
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
          if (
            resourceOrigin !== '' &&
            resourceOrigin !== 'null' &&
            !sameOrigin(url, documentUrl(document_))
          ) {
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

  function inlineAllowedForDocument(
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    node: unknown,
    text: unknown,
    extra: ZipCspExtra | null | undefined,
  ): boolean {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var isElement = kind === 'script' || kind === 'style';
    var names: string[] =
      kind === 'style-attr'
        ? ['style-src-attr', 'style-src', 'default-src']
        : kind === 'script-attr'
          ? ['script-src-attr', 'script-src', 'default-src']
          : kind === 'style'
            ? ['style-src-elem', 'style-src', 'default-src']
            : ['script-src-elem', 'script-src', 'default-src'];
    var effective =
      kind === 'style-attr'
        ? 'style-src-attr'
        : kind === 'script-attr'
          ? 'script-src-attr'
          : kind === 'style'
            ? 'style-src-elem'
            : 'script-src-elem';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var list = directive.list;
      var allowed = false;
      var hasNonceOrHash = hasNonceSource(list) || hasHashSource(list);
      var unsafeInline = hasToken(list, "'unsafe-inline'");
      var unsafeHashes = hasToken(list, "'unsafe-hashes'");
      var hashOk = typeof text === 'string' && inlineHashMatches(list, text);
      if (isElement) {
        if (nonceMatches(list, node as ZipCspNode | null | undefined)) allowed = true;
        if (!allowed && hashOk) allowed = true;
        if (!allowed && kind === 'script' && hasStrictDynamic(list)) {
          var parserInserted =
            node !== null &&
            node !== undefined &&
            (node as ZipCspNode).nodeType === 1 &&
            (node as ZipCspNode).__zipParserInserted === true;
          if (!parserInserted) allowed = true;
        }
        if (!allowed && unsafeInline && !hasNonceOrHash) allowed = true;
      } else {
        if (unsafeInline && !hasNonceOrHash) allowed = true;
        if (!allowed && unsafeHashes && hashOk) allowed = true;
      }
      if (!allowed) {
        var violationExtra: ZipCspExtra = extra || {};
        violationExtra.element = node as ZipCspNode | null | undefined;
        violationExtra.directiveName = directive.name;
        if ((!violationExtra.sample || violationExtra.sample === '') && typeof text === 'string') {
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

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowInline = function (
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    node: unknown,
    text: unknown,
    extra: unknown,
  ) {
    return inlineAllowedForDocument(
      document_,
      kind,
      node,
      text || '',
      (extra || {}) as ZipCspExtra,
    );
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowScript = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra: CSPInlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try {
        node.__zipCSPInlinePosition = inlineExtra;
      } catch (error) {}
      return inlineAllowedForDocument(
        document_,
        'script',
        node,
        text || '',
        inlineExtra as ZipCspExtra,
      );
    }
    var rawURL = String(url);
    try {
      if (typeof node.getAttribute === 'function') {
        var sourceAttr = node.getAttribute('src');
        if (
          (sourceAttr === null || sourceAttr === undefined || String(sourceAttr).trim() === '') &&
          node.namespaceURI === 'http://www.w3.org/2000/svg'
        ) {
          sourceAttr = node.getAttribute('href');
          if (sourceAttr === null || sourceAttr === undefined) {
            sourceAttr = node.getAttribute('xlink:href');
          }
        }
        if (sourceAttr !== null && sourceAttr !== undefined && String(sourceAttr).trim() !== '') {
          rawURL = String(sourceAttr).trim();
        }
      }
    } catch (error) {}
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node,
      rawURL: rawURL,
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowStyle = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
    kind: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra: CSPInlineExtra =
        inlineKind === 'style-attr' || (inlineKind === 'style' && node.__zipParserInserted === true)
          ? inlinePosition(document_, text || '')
          : {};
      inlineStyleExtra.element = node;
      return inlineAllowedForDocument(
        document_,
        inlineKind,
        node,
        text || '',
        inlineStyleExtra as ZipCspExtra,
      );
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node,
    });
  };

  // ----- Inline event handlers -----

  function checkHandlerAttribute(
    element: ZipCspNode | null | undefined,
    name: unknown,
    explicitPosition: unknown,
    directSource?: unknown,
  ): boolean {
    if (element === null || element === undefined || element.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = element.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    var value = null;
    try {
      value = element.getAttribute!(name as string);
    } catch (error) {
      value = null;
    }
    if ((value === null || value === undefined) && typeof directSource === 'string') {
      return inlineAllowedForDocument(document_, 'script-attr', element, directSource, {
        element: element,
      });
    }
    if (value === null || value === undefined) return true;
    var key = String(name).toLowerCase();
    var cache: Record<string, string | boolean> | null = null;
    try {
      cache = element.__zipCSPHandlers || null;
    } catch (error) {
      cache = null;
    }
    if (cache !== null && cache[key] === String(value)) {
      return cache[key + ':allowed'] !== false;
    }
    var extra: ZipCspExtra = { element: element };
    if (explicitPosition === true) {
      extra.lineNumber = 0;
      extra.columnNumber = 0;
    }
    var allowed = inlineAllowedForDocument(document_, 'script-attr', element, String(value), extra);
    if (cache === null) {
      try {
        element.__zipCSPHandlers = {};
        cache = element.__zipCSPHandlers;
      } catch (error) {
        cache = null;
      }
    }
    if (cache !== null) {
      cache[key] = String(value);
      cache[key + ':allowed'] = allowed;
    }
    return allowed;
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPHandlerAllowed = function (
    element: ZipCspNode | null | undefined,
    name: unknown,
    source: unknown,
  ) {
    return checkHandlerAttribute(element, name, false, source);
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPHandlerAttributeChanged = function (
    element: ZipCspNode | null | undefined,
    name: unknown,
  ) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var attribute = String(name === undefined || name === null ? '' : name).toLowerCase();
    if (attribute.slice(0, 2) !== 'on' || attribute.length <= 2) return;
    checkHandlerAttribute(element, attribute, false);
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPCheckElementHandlers = function (
    element: ZipCspNode | null | undefined,
    parserPosition: unknown,
  ) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var names: string[] | null = null;
    try {
      names = typeof element.getAttributeNames === 'function' ? element.getAttributeNames() : null;
    } catch (error) {
      names = null;
    }
    if (names === null || names === undefined) return;
    for (var index = 0; index < names.length; index++) {
      var attribute = String(names[index]).toLowerCase();
      if (attribute.slice(0, 2) === 'on' && attribute.length > 2) {
        checkHandlerAttribute(element, attribute, parserPosition === true);
      }
    }
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPCheckDocumentHandlers = function (
    document_: ZipCspDoc | null | undefined,
  ) {
    if (document_ === null || document_ === undefined) return;
    if (policiesOf(document_).length === 0) return;
    function visit(node: ZipCspNode | null | undefined): void {
      if (node === null || node === undefined) return;
      if (node.nodeType === 1) {
        globalThis.__zipCSPCheckElementHandlers(node, true);
        var shadow: ZipCspNode | null | undefined = null;
        try {
          if (typeof globalThis.__zipShadowRootOf === 'function') {
            shadow = globalThis.__zipShadowRootOf(node) as ZipCspNode | null;
          }
          if (!shadow) shadow = node.shadowRoot || null;
        } catch (error) {
          shadow = null;
        }
        if (shadow !== null && shadow !== undefined) visit(shadow);
      }
      var child: ZipCspNode | null = null;
      try {
        child = node.firstChild || null;
      } catch (error) {
        child = null;
      }
      while (child !== null) {
        visit(child);
        try {
          child = child.nextSibling || null;
        } catch (error) {
          child = null;
        }
      }
    }
    visit(document_);
  };

  // ----- eval and WebAssembly -----

  function evalHashMatches(list: ArrayLike<unknown>, text: unknown): boolean {
    if (typeof text !== 'string' || typeof globalThis.__zipCSPDigest !== 'function') {
      return false;
    }
    for (var index = 0; index < list.length; index++) {
      var token = String(list[index]).trim();
      if (token.length < 14 || token.charAt(0) !== "'" || token.charAt(token.length - 1) !== "'") {
        continue;
      }
      var inner = token.slice(1, -1);
      if (inner.slice(0, 5).toLowerCase() !== 'eval-') continue;
      var rest = inner.slice(5);
      var dash = rest.indexOf('-');
      if (dash < 0) continue;
      var algorithm = rest.slice(0, dash).toLowerCase();
      if (algorithm !== 'sha256' && algorithm !== 'sha384' && algorithm !== 'sha512') {
        continue;
      }
      var expected = base64ToHex(rest.slice(dash + 1));
      if (expected === null) continue;
      var computed = String(globalThis.__zipCSPDigest(algorithm, text)).toLowerCase();
      if (computed === expected) return true;
    }
    return false;
  }

  function evalAllowed(
    document_: ZipCspDoc | null | undefined,
    text: unknown,
    wasm: unknown,
  ): boolean {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var effective = 'script-src';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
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
        fireViolation(document_, policy, effective, wasm === true ? 'wasm-eval' : 'eval', {
          sample: typeof text === 'string' ? text : '',
          directiveName: directive.name,
        });
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowEval = function (
    document_: ZipCspDoc | null | undefined,
    text: unknown,
  ) {
    return evalAllowed(document_, text, false);
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowWasmEval = function (
    document_: ZipCspDoc | null | undefined,
    text: unknown,
  ) {
    return evalAllowed(document_, text, true);
  };

  (globalThis as unknown as ZipCspGlobals).__zipCSPBypassOnce = false;

  (globalThis as unknown as ZipCspAssign).__zipEvalTrusted = function (source: unknown) {
    var native = globalThis.__zipEvalScriptSource;
    if (typeof native === 'function') {
      return native(String(source));
    }
    var previous = (globalThis as unknown as ZipCspGlobals).__zipCSPBypassOnce;
    (globalThis as unknown as ZipCspGlobals).__zipCSPBypassOnce = true;
    try {
      return (0, eval)(String(source));
    } finally {
      (globalThis as unknown as ZipCspGlobals).__zipCSPBypassOnce = previous;
    }
  };

  // ----- SecurityPolicyViolationEvent -----

  globalThis.__zipCSPInstallViolationEvent = function () {
    if ((globalThis as unknown as ZipCspGlobals).__zipCSPViolationInstalled === true) return;
    var Base = globalThis.Event;
    if (typeof Base !== 'function') return;
    (globalThis as unknown as ZipCspGlobals).__zipCSPViolationInstalled = true;
    interface ZipCspEventValues {
      [key: string]: string | number;
      documentURI: string;
      referrer: string;
      blockedURI: string;
      effectiveDirective: string;
      violatedDirective: string;
      originalPolicy: string;
      sourceFile: string;
      sample: string;
      disposition: string;
      statusCode: number;
      lineNumber: number;
      columnNumber: number;
    }
    var VALUES = new WeakMap<object, ZipCspEventValues>();
    function fieldValues(receiver: unknown): ZipCspEventValues {
      var values = VALUES.get(receiver as object);
      if (values === undefined) {
        throw new TypeError('Illegal invocation');
      }
      return values;
    }
    var TEXT_FIELDS = [
      'documentURI',
      'referrer',
      'blockedURI',
      'effectiveDirective',
      'violatedDirective',
      'originalPolicy',
      'sourceFile',
      'sample',
    ];
    var NUMBER_FIELDS = ['statusCode', 'lineNumber', 'columnNumber'];
    function SecurityPolicyViolationEvent(type: unknown, init: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            '1 argument required, but only 0 present.',
        );
      }
      if (!new.target) {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            "Please use the 'new' operator, this DOM object constructor cannot be called as a function.",
        );
      }
      var dictionary = init === null || init === undefined ? {} : Object(init);
      var eventInit = {
        bubbles: Boolean(dictionary.bubbles),
        cancelable: Boolean(dictionary.cancelable),
        composed: Boolean(dictionary.composed),
      };
      var event = Reflect.construct(Base, [String(type), eventInit], new.target);
      var violated =
        dictionary.violatedDirective === undefined ? '' : String(dictionary.violatedDirective);
      var effective =
        dictionary.effectiveDirective === undefined ? '' : String(dictionary.effectiveDirective);
      var disposition =
        dictionary.disposition === undefined ? 'enforce' : String(dictionary.disposition);
      if (disposition !== 'enforce' && disposition !== 'report') {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            "The provided value '" +
            disposition +
            "' is not a valid enum value of type SecurityPolicyViolationEventDisposition.",
        );
      }
      var values = {
        documentURI: dictionary.documentURI === undefined ? '' : String(dictionary.documentURI),
        referrer: dictionary.referrer === undefined ? '' : String(dictionary.referrer),
        blockedURI: dictionary.blockedURI === undefined ? '' : String(dictionary.blockedURI),
        effectiveDirective: effective,
        violatedDirective: violated,
        originalPolicy:
          dictionary.originalPolicy === undefined ? '' : String(dictionary.originalPolicy),
        sourceFile: dictionary.sourceFile === undefined ? '' : String(dictionary.sourceFile),
        sample: dictionary.sample === undefined ? '' : String(dictionary.sample),
        disposition: disposition,
        statusCode:
          dictionary.statusCode === undefined ? 0 : Number(dictionary.statusCode) & 0xffff,
        lineNumber: dictionary.lineNumber === undefined ? 0 : Number(dictionary.lineNumber) >>> 0,
        columnNumber:
          dictionary.columnNumber === undefined ? 0 : Number(dictionary.columnNumber) >>> 0,
      };
      VALUES.set(event, values);
      return event;
    }
    var violationPrototype = Object.create(Base.prototype, {
      constructor: {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
      },
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'prototype', {
      value: violationPrototype,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.setPrototypeOf(SecurityPolicyViolationEvent, Base);
    Object.defineProperty(violationPrototype, Symbol.toStringTag, {
      value: 'SecurityPolicyViolationEvent',
      configurable: true,
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'length', {
      value: 1,
      configurable: true,
    });
    function namedAccessor(
      field: string,
      reader: (receiver: unknown) => unknown,
    ): PropertyDescriptor {
      var getter = function (this: unknown) {
        return reader(this);
      };
      Object.defineProperty(getter, 'name', {
        value: 'get ' + field,
        configurable: true,
      });
      return {
        get: getter,
        enumerable: true,
        configurable: true,
      };
    }
    for (var index = 0; index < TEXT_FIELDS.length; index++) {
      (function (field: string) {
        Object.defineProperty(
          SecurityPolicyViolationEvent.prototype,
          field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }),
        );
      })(TEXT_FIELDS[index]!);
    }
    for (var numberIndex = 0; numberIndex < NUMBER_FIELDS.length; numberIndex++) {
      (function (field: string) {
        Object.defineProperty(
          SecurityPolicyViolationEvent.prototype,
          field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }),
        );
      })(NUMBER_FIELDS[numberIndex]!);
    }
    Object.defineProperty(
      SecurityPolicyViolationEvent.prototype,
      'disposition',
      namedAccessor('disposition', function (receiver: unknown) {
        return fieldValues(receiver).disposition;
      }),
    );
    try {
      Object.defineProperty(globalThis, 'SecurityPolicyViolationEvent', {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    } catch (error) {
      (
        globalThis as unknown as { SecurityPolicyViolationEvent?: unknown }
      ).SecurityPolicyViolationEvent = SecurityPolicyViolationEvent;
    }
  };

  interface ZipReport {
    type: string;
    url: string;
    body: Record<string, unknown>;
  }
  interface ZipReportingObserverInstance {
    __zipCallback: (reports: ZipReport[], observer: ZipReportingObserverInstance) => void;
    __zipObserved: boolean;
    __zipQueue: ZipReport[];
    __zipTypes: string[] | null;
  }
  (globalThis as unknown as ZipCspAssign).__zipCSPHasPolicies = function (
    document_: ZipCspDoc | null | undefined,
  ) {
    return policiesOf(document_).length > 0;
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowModule = function (
    url: unknown,
    kind: unknown,
  ) {
    var doc = typeof globalThis.document === 'undefined' ? null : globalThis.document;
    if (doc === null || doc === undefined) return true;
    if (kind === 'css') {
      return checkUrl(doc, 'style', url, { effective: 'style-src-elem' });
    }
    if (kind === 'json' || kind === 'text') {
      return checkUrl(doc, 'connect', url, { effective: 'connect-src' });
    }
    return checkUrl(doc, 'script', url, { effective: 'script-src-elem' });
  };

  var REPORTING_OBSERVERS: ZipReportingObserverInstance[] = [];
  var REPORTING_DELIVERY_PENDING = false;

  function notificationObserversFor(type: string): ZipReportingObserverInstance[] {
    var observers: ZipReportingObserverInstance[] = [];
    for (var index = 0; index < REPORTING_OBSERVERS.length; index++) {
      var observer = REPORTING_OBSERVERS[index]!;
      if (!observer.__zipObserved) continue;
      if (observer.__zipTypes !== null && observer.__zipTypes.indexOf(type) < 0) continue;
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
        var observer = observers[index]!;
        if (!observer.__zipObserved || observer.__zipQueue.length === 0) continue;
        var reports = observer.__zipQueue.splice(0, observer.__zipQueue.length);
        try {
          observer.__zipCallback.call(observer, reports, observer);
        } catch (error) {}
      }
      for (var again = 0; again < REPORTING_OBSERVERS.length; again++) {
        if (
          REPORTING_OBSERVERS[again]!.__zipObserved &&
          REPORTING_OBSERVERS[again]!.__zipQueue.length > 0
        ) {
          scheduleReportingDelivery();
          break;
        }
      }
    };
    if (typeof setTimeout === 'function') setTimeout(flush, 0);
    else flush();
  }

  function notifyReportingObservers(
    policy: ZipCspPolicy,
    fields: ZipCspFields,
    position: ZipCspReportPosition,
  ): void {
    var observers = notificationObserversFor('csp-violation');
    if (observers.length === 0) return;
    var body: Record<string, unknown> = {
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
      statusCode: 200,
    };
    var report: ZipReport = {
      type: 'csp-violation',
      url: fields.documentURI,
      body: body,
    };
    for (var index = 0; index < observers.length; index++) {
      observers[index]!.__zipQueue.push(report);
    }
    scheduleReportingDelivery();
  }

  function ZipReportingObserver(
    this: ZipReportingObserverInstance,
    callback: unknown,
    options: unknown,
  ): void {
    if (!(this instanceof ZipReportingObserver)) {
      throw new TypeError("Failed to construct 'ReportingObserver': use 'new'");
    }
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to construct 'ReportingObserver': callback is not a function");
    }
    try {
      var observerDocument = globalThis.document;
      if (
        observerDocument &&
        typeof (observerDocument as unknown as ZipCspDocument).__zipCSPNotifyObservers !==
          'function'
      ) {
        Object.defineProperty(observerDocument, '__zipCSPNotifyObservers', {
          value: function (
            policy: ZipCspPolicy,
            fields: ZipCspFields,
            position: ZipCspReportPosition,
          ) {
            notifyReportingObservers(policy, fields, position);
          },
          configurable: true,
        });
      }
    } catch (error) {}
    this.__zipCallback = callback as (
      reports: ZipReport[],
      observer: ZipReportingObserverInstance,
    ) => void;
    this.__zipObserved = false;
    this.__zipQueue = [];
    this.__zipTypes = null;
    if (
      options &&
      typeof options === 'object' &&
      Array.isArray((options as { types?: unknown }).types)
    ) {
      this.__zipTypes = [];
      for (var index = 0; index < (options as { types: unknown[] }).types.length; index++) {
        this.__zipTypes.push(String((options as { types: unknown[] }).types[index]));
      }
    }
  }

  ZipReportingObserver.prototype.observe = function (
    this: ZipReportingObserverInstance,
    options: unknown,
  ) {
    if (!this.__zipObserved) {
      this.__zipObserved = true;
      REPORTING_OBSERVERS.push(this);
    }
  };

  ZipReportingObserver.prototype.disconnect = function (this: ZipReportingObserverInstance) {
    this.__zipObserved = false;
    var at = REPORTING_OBSERVERS.indexOf(this);
    if (at >= 0) REPORTING_OBSERVERS.splice(at, 1);
  };

  ZipReportingObserver.prototype.takeRecords = function (this: ZipReportingObserverInstance) {
    return this.__zipQueue.splice(0, this.__zipQueue.length);
  };

  if (typeof globalThis.ReportingObserver !== 'function') {
    (globalThis as unknown as { ReportingObserver?: unknown }).ReportingObserver =
      ZipReportingObserver;
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPReportFrameAncestors = function (
    policyText: string,
    disposition: string,
    childUrl: string,
    ancestorUrl: string,
    reportingEndpoints: unknown,
    reportTo: unknown,
  ) {
    if (
      typeof policyText !== 'string' ||
      policyText.trim() === '' ||
      typeof globalThis.__zipFetchSync !== 'function'
    )
      return;
    var policies = globalThis.__zipCSPParse(policyText, disposition || 'enforce') as ZipCspPolicy[];
    var fakeDoc: ZipCspDoc = {
      URL: childUrl || '',
      baseURI: childUrl || '',
      __zipReportingEndpoints: typeof reportingEndpoints === 'string' ? reportingEndpoints : '',
      __zipReportTo: typeof reportTo === 'string' ? reportTo : '',
    };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      var fields = {
        documentURI: childUrl || '',
        referrer: '',
        effectiveDirective: 'frame-ancestors',
        blockedURI: ancestorUrl || '',
        disposition: policy.disposition === 'report-only' ? 'report' : 'enforce',
      };
      var reportToList = policy.directives['report-to'];
      var useReportTo = !!reportToList && reportToList.length > 0;
      var targets: string[] = [];
      if (useReportTo) {
        var group = stripReportToken(reportToList![0]!);
        targets = reportingEndpointUrls(fakeDoc, group);
        if (targets.length === 0) continue;
      } else {
        var list = policy.directives['report-uri'];
        if (!list || list.length === 0) continue;
        for (var listIndex = 0; listIndex < list.length; listIndex++) {
          var token = stripReportToken(list[listIndex]!);
          if (token === '') continue;
          var resolved = absoluteUrl(token, fakeDoc);
          if (/^https?:/i.test(resolved)) targets.push(resolved);
        }
      }
      if (targets.length === 0) continue;
      var payload: string | undefined;
      var contentType = 'application/csp-report';
      if (useReportTo) {
        contentType = 'application/reports+json';
        var body = reportingApiBody(
          policy,
          {
            documentURI: fields.documentURI,
            referrer: fields.referrer,
            effectiveDirective: 'frame-ancestors',
            blockedURI: fields.blockedURI,
            sample: '',
            disposition: fields.disposition,
          },
          {},
          0,
        );
        try {
          payload = JSON.stringify([
            {
              type: 'csp-violation',
              url: fields.documentURI,
              body: body,
            },
          ]);
        } catch (error) {
          continue;
        }
      } else {
        var report = {
          'document-uri': childUrl || '',
          referrer: '',
          'violated-directive': 'frame-ancestors',
          'effective-directive': 'frame-ancestors',
          'original-policy': policy.raw,
          'blocked-uri': ancestorUrl || '',
          'status-code': 0,
          disposition: fields.disposition,
        };
        try {
          payload = JSON.stringify({ 'csp-report': report });
        } catch (error) {
          continue;
        }
      }
      var documentOrigin = originOf(childUrl || '');
      var headers = 'content-type\0' + contentType + '\n';
      if (documentOrigin !== '' && documentOrigin !== 'null') {
        headers += 'origin\0' + documentOrigin + '\n';
      }
      for (var tokenIndex = 0; tokenIndex < targets.length; tokenIndex++) {
        try {
          globalThis.__zipFetchSync(
            'POST',
            targets[tokenIndex]!,
            headers,
            payload,
            'follow',
            '',
            '',
            'no-store',
            'omit',
            'no-cors',
            false,
            false,
            childUrl || '',
          );
        } catch (error) {}
      }
    }
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPFrameAncestorsAllowed = function (
    policyText: string,
    ancestors: ArrayLike<unknown> | null | undefined,
    childUrl: string,
  ) {
    if (typeof policyText !== 'string' || policyText.trim() === '') return true;
    if (!ancestors || ancestors.length === 0) return true;
    var policies = globalThis.__zipCSPParse(policyText, 'enforce') as ZipCspPolicy[];
    var fakeDoc = { URL: childUrl || '', baseURI: childUrl || '' };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      for (var a = 0; a < ancestors.length; a++) {
        var ancestor = String(ancestors[a] || '');
        var allowed = false;
        if (ancestor !== 'null' && ancestor !== '') {
          for (var t = 0; t < directive.list.length; t++) {
            if (urlMatchesSource(ancestor, directive.list[t]!, fakeDoc)) {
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
