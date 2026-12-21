  function urlHashSourceParts(token: unknown): {algorithm: string; hex: string} | null {
    var text = String(token).trim();
    if (text.length < 4 || text.charAt(0) !== "'" ||
        text.charAt(text.length - 1) !== "'") return null;
    var inner = text.slice(1, -1);
    var match = /^(url-(sha256|sha384|sha512))-(.+)$/i.exec(inner);
    if (match === null) return null;
    var algorithm = match[2]!.toLowerCase();
    var encoded = match[3]!;
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded)) return null;
    var hex = base64ToHex(encoded);
    if (hex === null) return null;
    var wanted = algorithm === 'sha256' ? 64
      : algorithm === 'sha384' ? 96 : 128;
    if (hex.length !== wanted) return null;
    return {algorithm: algorithm, hex: hex};
  }

  function hasParseableUrlHash(list: ArrayLike<unknown> | null | undefined): boolean {
    if (!list) return false;
    for (var index = 0; index < list.length; index++) {
      if (urlHashSourceParts(list[index]) !== null) return true;
    }
    return false;
  }

  function urlHashMatches(list: ArrayLike<unknown>, urlString: unknown): boolean {
    if (typeof urlString !== 'string' || urlString === '' ||
        typeof globalThis.__zipCSPDigest !== 'function') return false;
    var computed: Record<string, string> = {};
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

  function hexToBase64(hex: string): string {
    var binary = '';
    for (var index = 0; index + 1 < hex.length; index += 2) {
      binary += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
    }
    try { return btoa(binary); } catch (error) { return ''; }
  }

  function urlHashForReport(urlString: string): string {
    if (typeof globalThis.__zipCSPDigest !== 'function') return '';
    var hex = String(globalThis.__zipCSPDigest('sha256', urlString)).toLowerCase();
    return 'url-sha256-' + hexToBase64(hex);
  }

  function directiveHasReportSample(policy: ZipCspPolicy | null | undefined, directiveName: unknown): boolean {
    if (!policy || !policy.directives || !directiveName) return false;
    var list = policy.directives[String(directiveName).toLowerCase()];
    if (!list) return false;
    return hasToken(list, "'report-sample'");
  }

  function stripReportToken(token: unknown): string {
    var text = String(token).trim();
    if (text.length >= 2 &&
        ((text.charAt(0) === '"' && text.charAt(text.length - 1) === '"') ||
         (text.charAt(0) === "'" && text.charAt(text.length - 1) === "'"))) {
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

  function reportingEndpointUrls(document_: ZipCspDoc | null | undefined, groupName: unknown): string[] {
    var urls: string[] = [];
    if (typeof groupName !== 'string' || groupName === '') return urls;
    var endpoints = parseReportingEndpointsHeader(
      document_ && typeof document_.__zipReportingEndpoints === 'string'
        ? document_.__zipReportingEndpoints : '');
    if (Object.prototype.hasOwnProperty.call(endpoints, groupName) &&
        endpoints[groupName] !== '') {
      var direct = absoluteUrl(endpoints[groupName as string], document_);
      if (/^https?:/i.test(direct)) urls.push(direct);
    }
    if (urls.length > 0) return urls;
    var groups = parseReportToHeader(
      document_ && typeof document_.__zipReportTo === 'string'
        ? document_.__zipReportTo : '');
    for (var index = 0; index < groups.length; index++) {
      var group = groups[index]!;
      if (String(group['group'] || '') !== groupName) continue;
      var list = Array.isArray(group['endpoints']) ? group['endpoints'] as unknown[] : [];
      for (var endpointIndex = 0; endpointIndex < list.length; endpointIndex++) {
        var endpoint = list[endpointIndex] as { url?: unknown } | null | undefined;
        if (!endpoint || typeof endpoint.url !== 'string' || endpoint.url === '') continue;
        var target = absoluteUrl(endpoint.url, document_);
        if (/^https?:/i.test(target)) urls.push(target);
      }
    }
    return urls;
  }

  function reportingApiBody(policy: ZipCspPolicy, fields: ZipCspFields, position: ZipCspPosition | ZipCspReportPosition | null | undefined, statusCode: number): Record<string, unknown> {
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

  function sendViolationReports(document_: ZipCspDoc | null | undefined, policy: ZipCspPolicy | null | undefined, fields: ZipCspFields, position: ZipCspPosition | ZipCspReportPosition | null | undefined): void {
    if (policy === null || policy === undefined || !policy.directives ||
        typeof globalThis.__zipFetchSync !== 'function') {
      return;
    }
    var sentStore: Record<string, boolean> | null | undefined = document_!.__zipCSPSentReports;
    if (sentStore === undefined || sentStore === null) {
      sentStore = {};
      try {
        Object.defineProperty(document_, '__zipCSPSentReports', {
          value: sentStore, configurable: true
        });
      } catch (error) { return; }
    }
    var dedupeKey: string;
    try {
      dedupeKey = JSON.stringify([
        policy.raw, fields.effectiveDirective, fields.blockedURI,
        fields.sourceFile, fields.lineNumber, fields.columnNumber,
        fields.disposition, fields.dedupeSample || '', fields.referrer
      ]) as string;
    } catch (error) { return; }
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
        body: reportingApiBody(policy, fields, position, 200)
      };
      try { payload = JSON.stringify([entry]); } catch (error) { return; }
    } else {
      var report: Record<string, unknown> = {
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
        globalThis.__zipFetchSync('POST', targets[index]!, headers, payload, 'follow',
          fields.referrer, document_!.__zipReferrerPolicy || '', 'no-store',
          'same-origin', 'no-cors', false, false, fields.documentURI || '');
      } catch (error) {}
    }
  }

