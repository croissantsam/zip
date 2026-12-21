  interface CspPolicy { dirs: Record<string, string[]>; }
  interface TrustedTypesDomain { wildcard: boolean; names: string[]; }
  interface HostSourceScheme { kind: 'scheme'; scheme: string; }
  interface HostSourceHost { kind: 'host'; scheme: string | null; host: string; wildcardHost: boolean; port: string | null; wildcardPort: boolean; path: string | null; }
  type HostSource = HostSourceScheme | HostSourceHost;

  function validRequiredCsp(text: unknown): string {
    var trimmed = String(text).trim();
    if (trimmed === '') return '';
    if (trimmed.length > 4096 || /[\r\n]/.test(trimmed) ||
        trimmed.indexOf(',') >= 0 || trimmed.indexOf('%') >= 0) {
      return '';
    }
    if (/(^|;|\s)(report-uri|report-to)(;|\s|$)/i.test(trimmed)) {
      return '';
    }
    var parts = trimmed.split(';');
    var count = 0;
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!.trim();
      if (part === '') continue;
      var tokens = part.split(/\s+/);
      var name = tokens[0]!.toLowerCase();
      if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) return '';
      count += 1;
    }
    return count === 0 ? '' : trimmed;
  }

  function requiredCspCount(text: unknown): number {
    var count = 0;
    var parts = String(text).split(';');
    for (var index = 0; index < parts.length; index++) {
      if (parts[index]!.trim() !== '') count += 1;
    }
    return count;
  }

  function combineRequiredCsp(parent: unknown, own: unknown): string {
    var first = validRequiredCsp(parent);
    var second = validRequiredCsp(own);
    if (first === '') return second;
    if (second === '') return first;
    return requiredCspCount(second) > requiredCspCount(first) ? second : first;
  }

  // ----- Embedded enforcement (iframe csp / Allow-CSP-From) -----
  function hasOwn(object: object, key: PropertyKey): boolean {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function parsePolicyText(text: unknown): CspPolicy {
    var dirs: Record<string, string[]> = {};
    if (typeof text !== 'string') return { dirs: dirs };
    var parts = text.split(';');
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!.trim();
      if (part === '') continue;
      var tokens = part.split(/\s+/);
      var name = tokens[0]!.toLowerCase();
      if (!/^[a-z][a-z0-9-]*$/.test(name)) continue;
      if (hasOwn(dirs, name)) continue;
      var value = [];
      for (var tokenIndex = 1; tokenIndex < tokens.length; tokenIndex++) {
        if (tokens[tokenIndex]! !== '') value.push(tokens[tokenIndex]!);
      }
      dirs[name] = value;
    }
    return { dirs: dirs };
  }

  function originOfUrl(url: unknown): string {
    try {
      var parsed = new globalThis.URL(String(url));
      if (parsed.origin && parsed.origin !== 'null') return parsed.origin;
    } catch (error) {}
    try {
      var here = globalThis.location && globalThis.location.href;
      if (here) return new globalThis.URL(here).origin;
    } catch (error) {}
    return '';
  }

  function isKeywordToken(token: string): boolean {
    return /^'[^']*'$/.test(token);
  }
  function isNonceToken(token: string): boolean {
    return /^'nonce-[^']*'$/i.test(token);
  }
  function isHashToken(token: string): boolean {
    return /^'(?:sha256|sha384|sha512)-[^']*'$/i.test(token);
  }
  function hashKey(token: string): string {
    var match = /^'(sha(?:256|384|512))-(.*)'$/i.exec(token);
    if (!match) return '';
    return match[1]!.toLowerCase() + '-' + match[2]!;
  }
  function isSchemeSource(token: string): boolean {
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(token);
  }
  function normalizeHost(host: unknown): string {
    var text = String(host).toLowerCase();
    var wildcard = text.indexOf('*.') === 0;
    if (wildcard) text = text.slice(2);
    try {
      var parsed = new globalThis.URL('http://' + text);
      if (parsed.hostname) text = parsed.hostname;
    } catch (error) {}
    return wildcard ? '*.' + text : text;
  }
  function parseHostSource(token: unknown): HostSource | null {
    if (typeof token !== 'string' || token === '') return null;
    var scheme: string | null = null;
    var rest = token;
    var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(token);
    if (schemeMatch) {
      scheme = schemeMatch[1]!.toLowerCase();
      rest = token.slice(schemeMatch[0].length);
    } else if (isSchemeSource(token)) {
      return { kind: 'scheme', scheme: token.slice(0, -1).toLowerCase() };
    }
    var slash = rest.indexOf('/');
    var authority = slash >= 0 ? rest.slice(0, slash) : rest;
    var path: string | null = slash >= 0 ? rest.slice(slash) : null;
    var host = authority;
    var port: string | null = null;
    var wildcardPort = false;
    var colon = authority.lastIndexOf(':');
    if (colon >= 0 && authority.indexOf(']') < colon) {
      var portText = authority.slice(colon + 1);
      if (portText === '*') {
        wildcardPort = true;
        host = authority.slice(0, colon);
      } else if (/^\d+$/.test(portText)) {
        port = portText;
        host = authority.slice(0, colon);
      }
    }
    if (host === '') return null;
    var lowerHost = normalizeHost(host);
    var wildcardHost = lowerHost.indexOf('*.') === 0;
    return {
      kind: 'host', scheme: scheme, host: lowerHost,
      wildcardHost: wildcardHost,
      port: port, wildcardPort: wildcardPort, path: path
    };
  }
  function defaultPortFor(scheme: string | null): number | null {
    if (scheme === 'http' || scheme === 'ws') return 80;
    if (scheme === 'https' || scheme === 'wss') return 443;
    if (scheme === 'ftp') return 21;
    return null;
  }
  function schemesMatch(schemeA: string | null | undefined, schemeB: string | null | undefined): boolean {
    if (schemeA === null || schemeA === undefined) return true;
    if (schemeB === null || schemeB === undefined) return true;
    if (schemeA === schemeB) return true;
    if (schemeA === 'http' && schemeB === 'https') return true;
    if (schemeA === 'ws' && schemeB === 'wss') return true;
    return false;
  }
  function hostMatchesHostPart(hostA: unknown, hostB: unknown): boolean {
    var a = String(hostA).toLowerCase();
    var b = String(hostB).toLowerCase();
    if (a.indexOf('*.') === 0) {
      var base = a.slice(2);
      return b.length > base.length && b.slice(-(base.length + 1)) === '.' + base;
    }
    return a === b;
  }
  function pathMatchesPart(pathA: string | null | undefined, pathB: string | null | undefined): boolean {
    var a = pathA === null || pathA === undefined || pathA === '' ? '/' : String(pathA);
    var b = pathB === null || pathB === undefined || pathB === '' ? '/' : String(pathB);
    if (a === b || a === '/') return true;
    if (b.indexOf(a) !== 0) return false;
    if (a.charAt(a.length - 1) === '/') return true;
    var next = b.charAt(a.length);
    return next === '' || next === '/' || next === '?';
  }
  function expandHostSourceVariants(token: string, output: string[]): void {
    var parsed = parseHostSource(token);
    if (parsed === null) return;
    output.push(token);
    if (parsed.kind !== 'host' || !parsed.scheme) return;
    var upgradedScheme: string | null = null;
    if (parsed.scheme === 'http') upgradedScheme = 'https';
    if (parsed.scheme === 'ws') upgradedScheme = 'wss';
    if (upgradedScheme === null) return;
    var hostPart = parsed.host;
    var portPart = parsed.wildcardPort ? ':*' : (parsed.port !== null ? ':' + parsed.port : '');
    output.push(upgradedScheme + '://' + hostPart + portPart + (parsed.path || ''));
  }
  function effectiveSourceList(list: string[] | null | undefined, name: string, origin: string | null | undefined): string[] {
    if (!list || list.length === 0) return ["'none'"];
    if (list.length === 1 && list[0]!.toLowerCase() === "'none'") return ["'none'"];
    var containsNonce = false;
    var containsHash = false;
    var containsStrict = false;
    for (var index = 0; index < list.length; index++) {
      var lower = String(list[index]).toLowerCase();
      if (isNonceToken(lower)) containsNonce = true;
      if (isHashToken(lower)) containsHash = true;
      if (lower === "'strict-dynamic'") containsStrict = true;
    }
    var originScheme = '';
    var originMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(origin || '');
    if (originMatch) originScheme = originMatch[1]!.toLowerCase();
    var scriptLike = name === 'script-src' || name === 'script-src-elem' ||
      name === 'script-src-attr';
    var styleLike = name === 'style-src' || name === 'style-src-elem' ||
      name === 'style-src-attr';
    var result: string[] = [];
    var pushUnique = function (value: string) {
      for (var i = 0; i < result.length; i++) {
        if (result[i]!.toLowerCase() === String(value).toLowerCase()) return;
      }
      result.push(value);
    };
    for (var itemIndex = 0; itemIndex < list.length; itemIndex++) {
      var expression = String(list[itemIndex]);
      var tokenLower = expression.toLowerCase();
      if (tokenLower === "'none'") continue;
      if (tokenLower === "'self'") {
        if (origin === '') continue;
        if (scriptLike && containsStrict) continue;
        expandHostSourceVariants(origin as string, result);
        continue;
      }
      if (tokenLower === "'strict-dynamic'") {
        if (scriptLike) pushUnique(expression);
        continue;
      }
      if (tokenLower === "'unsafe-inline'") {
        if ((scriptLike || styleLike) &&
            (containsNonce || containsHash ||
             (scriptLike && containsStrict))) {
          continue;
        }
        pushUnique(expression);
        continue;
      }
      if (isNonceToken(tokenLower) || isHashToken(tokenLower)) {
        if (scriptLike || styleLike) pushUnique(expression);
        continue;
      }
      if (tokenLower === '*') {
        var schemes: string[] = ['ftp:', 'http:', 'https:', 'ws:', 'wss:'];
        if (originScheme) schemes.push(originScheme + ':');
        for (var schemeIndex = 0; schemeIndex < schemes.length; schemeIndex++) {
          pushUnique(schemes[schemeIndex]!);
        }
        continue;
      }
      if (scriptLike && containsStrict &&
          (isSchemeSource(expression) || parseHostSource(expression) !== null)) {
        continue;
      }
      if (isSchemeSource(expression)) {
        var lowerScheme = tokenLower;
        pushUnique(lowerScheme);
        if (lowerScheme === 'http:') pushUnique('https:');
        if (lowerScheme === 'ws:') pushUnique('wss:');
        continue;
      }
      if (parseHostSource(expression) !== null) {
        expandHostSourceVariants(expression, result);
        continue;
      }
      pushUnique(expression);
    }
    if (result.length === 0) return ["'none'"];
    var deduped: string[] = [];
    for (var resultIndex = 0; resultIndex < result.length; resultIndex++) {
      var seen = false;
      for (var previous = 0; previous < deduped.length; previous++) {
        if (deduped[previous]!.toLowerCase() === result[resultIndex]!.toLowerCase()) {
          seen = true;
          break;
        }
      }
      if (!seen) deduped.push(result[resultIndex]!);
    }
    return deduped;
  }

