  interface CSPInlineExtra {
    lineNumber?: number | undefined;
    columnNumber?: number | undefined;
    element?: unknown | undefined;
  }

  function documentUrl(document_: ZipCspDoc | null | undefined): string {
    if (document_ !== null && document_ !== undefined &&
        typeof document_.URL === 'string' && document_.URL !== '' &&
        document_.URL !== 'about:blank' && document_.URL !== 'about:srcdoc') {
      return document_.URL;
    }
    try {
      if ((globalThis as unknown as { parent?: unknown }).parent &&
          (globalThis as unknown as { parent?: unknown }).parent !== globalThis &&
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
    return token.length >= 2 && token.charAt(0) === "'" &&
      token.charAt(token.length - 1) === "'";
  }

  function isNonceable(node: ZipCspNode): boolean {
    var names: string[];
    try {
      names = typeof node.getAttributeNames === 'function' ? node.getAttributeNames() : [];
    } catch (error) { return true; }
    for (var index = 0; index < names.length; index++) {
      var name = String(names[index]).toLowerCase();
      if (name.indexOf('<script') >= 0 || name.indexOf('<style') >= 0 ||
          name.indexOf('<link') >= 0) return false;
      var value;
      try {
        value = typeof node.getAttribute === 'function' ? node.getAttribute(names[index]!) : null;
      } catch (error) { value = null; }
      if (value !== null && value !== undefined) {
        value = String(value).toLowerCase();
        if (value.indexOf('<script') >= 0 || value.indexOf('<style') >= 0 ||
            value.indexOf('<link') >= 0) return false;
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



  function directiveFor(policy: ZipCspPolicy, name: string): {name: string; list: string[]} | null {
    if (Object.prototype.hasOwnProperty.call(policy.directives, name)) {
      return {name: name, list: policy.directives[name]!};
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

  function controllingDirective(policy: ZipCspPolicy, names: string[]): {name: string; list: string[]} | null {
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
        writable: true
      });
    } catch (error) {}
  }


  (globalThis as unknown as ZipCspAssign).__zipCSPInlinePosition = function (document_: ZipCspDoc, text: unknown) {
    return inlinePosition(document_, text);
  };



  (globalThis as unknown as ZipCspAssign).__zipCSPAllowFetch = function (document_: ZipCspDoc | null | undefined, kind: unknown, url: unknown, extra: unknown) {
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    return checkUrl(document_, kind, url, (extra || {}) as ZipCspExtra);
  };

  function inlinePosition(document_: ZipCspDoc, text: unknown): ZipCspPosition {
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

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowInline = function (document_: ZipCspDoc | null | undefined, kind: unknown, node: unknown, text: unknown, extra: unknown) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var names: string[] = kind === 'style-attr'
      ? ['style-src-attr', 'style-src', 'default-src']
      : kind === 'style'
        ? ['style-src-elem', 'style-src', 'default-src']
        : ['script-src-elem', 'script-src', 'default-src'];
    var effective = kind === 'style-attr' ? 'style-src-attr'
      : kind === 'style' ? 'style-src-elem' : 'script-src-elem';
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
      if (!allowed && typeof text === 'string' &&
          inlineHashMatches(directive.list, text)) {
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

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowScript = function (node: ZipCspNode | null | undefined, url: unknown, text: unknown) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra: CSPInlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try { node.__zipCSPInlinePosition = inlineExtra; } catch (error) {}
      return globalThis.__zipCSPAllowInline(document_, 'script', node, text || '', inlineExtra) as boolean;
    }
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowStyle = function (node: ZipCspNode | null | undefined, url: unknown, text: unknown, kind: unknown) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra: CSPInlineExtra = inlineKind === 'style-attr' ||
          (inlineKind === 'style' && node.__zipParserInserted === true)
        ? inlinePosition(document_, text || '') : {};
      inlineStyleExtra.element = node;
      return globalThis.__zipCSPAllowInline(document_, inlineKind, node, text || '', inlineStyleExtra) as boolean;
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPInherit = function (parentDocument: ZipCspDoc | null | undefined, childDocument: ZipCspDoc | null | undefined) {
    if (parentDocument === null || parentDocument === undefined ||
        childDocument === null || childDocument === undefined) {
      return;
    }
    var policies = policiesOf(parentDocument);
    if (policies.length === 0) return;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      globalThis.__zipCSPAddPolicy(childDocument, policy.raw, policy.disposition,
        parentDocument.__zipCSPHasHeaderPolicy === true ? 'header' : undefined);
    }
  };

