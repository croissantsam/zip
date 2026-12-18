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

