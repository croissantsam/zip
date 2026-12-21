  function fireViolation(document_: ZipCspDoc | null | undefined, policy: ZipCspPolicy, effective: unknown, blockedURI: unknown, extra: ZipCspExtra | null | undefined): void {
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
    if (extra && extra.sample !== undefined &&
        directiveHasReportSample(policy, extra.directiveName)) {
      sample = String(extra.sample).slice(0, 40);
    }
    var disposition = policy.disposition === 'report-only' ? 'report' : 'enforce';
    var cleanDocumentURI = (documentUrl(document_) || (document_.URL || '')).split('#')[0]!;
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
    var event: Event | null = null;
    try {
      var Ctor = globalThis.SecurityPolicyViolationEvent;
      if (typeof Ctor === 'function') {
        event = new Ctor('securitypolicyviolation', init as unknown as SecurityPolicyViolationEventInit);
      } else {
        event = new Event('securitypolicyviolation', init);
      }
    } catch (error) {
      try { event = new Event('securitypolicyviolation', init); }
      catch (fallback) { event = new Event('securitypolicyviolation'); }
    }
    eventProperty(event!, 'referrerPolicy', document_!.__zipReferrerPolicy || '');
    eventProperty(event!, 'urlHash',
      extra && typeof extra.urlHash === 'string' ? extra.urlHash : '');
    eventProperty(event!, 'evalHash',
      extra && typeof extra.evalHash === 'string' ? extra.evalHash : '');
    var violationFields: ZipCspFields = {
      documentURI: init.documentURI, referrer: init.referrer,
      effectiveDirective: init.effectiveDirective,
      blockedURI: init.blockedURI, sourceFile: init.sourceFile,
      lineNumber: init.lineNumber, columnNumber: init.columnNumber,
      sample: init.sample, disposition: init.disposition,
      dedupeSample: extra && extra.sample !== undefined
        ? String(extra.sample) : ''
    };
    var reportPosition: ZipCspReportPosition = {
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
      var target: ZipCspDoc | ZipCspNode = document_;
      if (element !== null && element.isConnected === true &&
          element.ownerDocument === document_ &&
          typeof element.dispatchEvent === 'function') {
        target = element;
      }
      try { (target as ZipCspDoc).dispatchEvent!(event!); } catch (error) {}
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

  function checkUrl(document_: ZipCspDoc | null | undefined, kind: unknown, rawUrl: unknown, extra: ZipCspExtra | null | undefined): boolean {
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
        var violationExtra: ZipCspExtra = extra || {};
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

  function inlineAllowedForDocument(document_: ZipCspDoc | null | undefined, kind: unknown, node: unknown, text: unknown, extra: ZipCspExtra | null | undefined): boolean {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var isElement = kind === 'script' || kind === 'style';
    var names: string[] = kind === 'style-attr'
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
          var parserInserted = node !== null && node !== undefined &&
            (node as ZipCspNode).nodeType === 1 && (node as ZipCspNode).__zipParserInserted === true;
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

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowInline = function (document_: ZipCspDoc | null | undefined, kind: unknown, node: unknown, text: unknown, extra: unknown) {
    return inlineAllowedForDocument(document_, kind, node, text || '', (extra || {}) as ZipCspExtra);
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
      return inlineAllowedForDocument(document_, 'script', node, text || '', inlineExtra as ZipCspExtra);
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
      return inlineAllowedForDocument(document_, inlineKind, node, text || '', inlineStyleExtra as ZipCspExtra);
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node
    });
  };

