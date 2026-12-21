  interface ZipReport { type: string; url: string; body: Record<string, unknown>; }
  interface ZipReportingObserverInstance {
    __zipCallback: (reports: ZipReport[], observer: ZipReportingObserverInstance) => void;
    __zipObserved: boolean;
    __zipQueue: ZipReport[];
    __zipTypes: string[] | null;
  }
  (globalThis as unknown as ZipCspAssign).__zipCSPHasPolicies = function (document_: ZipCspDoc | null | undefined) {
    return policiesOf(document_).length > 0;
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPAllowModule = function (url: unknown, kind: unknown) {
    var doc = typeof globalThis.document === 'undefined' ? null : globalThis.document;
    if (doc === null || doc === undefined) return true;
    if (kind === 'css') {
      return checkUrl(doc, 'style', url, {effective: 'style-src-elem'});
    }
    if (kind === 'json' || kind === 'text') {
      return checkUrl(doc, 'connect', url, {effective: 'connect-src'});
    }
    return checkUrl(doc, 'script', url, {effective: 'script-src-elem'});
  };

  var REPORTING_OBSERVERS: ZipReportingObserverInstance[] = [];
  var REPORTING_DELIVERY_PENDING = false;

  function notificationObserversFor(type: string): ZipReportingObserverInstance[] {
    var observers: ZipReportingObserverInstance[] = [];
    for (var index = 0; index < REPORTING_OBSERVERS.length; index++) {
      var observer = REPORTING_OBSERVERS[index]!;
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
        var observer = observers[index]!;
        if (!observer.__zipObserved || observer.__zipQueue.length === 0) continue;
        var reports = observer.__zipQueue.splice(0, observer.__zipQueue.length);
        try {
          observer.__zipCallback.call(observer, reports, observer);
        } catch (error) {}
      }
      for (var again = 0; again < REPORTING_OBSERVERS.length; again++) {
        if (REPORTING_OBSERVERS[again]!.__zipObserved &&
            REPORTING_OBSERVERS[again]!.__zipQueue.length > 0) {
          scheduleReportingDelivery();
          break;
        }
      }
    };
    if (typeof setTimeout === 'function') setTimeout(flush, 0);
    else flush();
  }

  function notifyReportingObservers(policy: ZipCspPolicy, fields: ZipCspFields, position: ZipCspReportPosition): void {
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
      statusCode: 200
    };
    var report: ZipReport = {
      type: 'csp-violation',
      url: fields.documentURI,
      body: body
    };
    for (var index = 0; index < observers.length; index++) {
      observers[index]!.__zipQueue.push(report);
    }
    scheduleReportingDelivery();
  }

  function ZipReportingObserver(this: ZipReportingObserverInstance, callback: unknown, options: unknown): void {
    if (!(this instanceof ZipReportingObserver)) {
      throw new TypeError("Failed to construct 'ReportingObserver': use 'new'");
    }
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to construct 'ReportingObserver': callback is not a function");
    }
    try {
      var observerDocument = globalThis.document;
      if (observerDocument &&
          typeof (observerDocument as unknown as ZipCspDocument).__zipCSPNotifyObservers !== 'function') {
        Object.defineProperty(observerDocument, '__zipCSPNotifyObservers', {
          value: function (policy: ZipCspPolicy, fields: ZipCspFields, position: ZipCspReportPosition) {
            notifyReportingObservers(policy, fields, position);
          },
          configurable: true
        });
      }
    } catch (error) {}
    this.__zipCallback = callback as (reports: ZipReport[], observer: ZipReportingObserverInstance) => void;
    this.__zipObserved = false;
    this.__zipQueue = [];
    this.__zipTypes = null;
    if (options && typeof options === 'object' &&
        Array.isArray((options as { types?: unknown }).types)) {
      this.__zipTypes = [];
      for (var index = 0; index < ((options as { types: unknown[] }).types).length; index++) {
        this.__zipTypes.push(String((options as { types: unknown[] }).types[index]));
      }
    }
  }

  ZipReportingObserver.prototype.observe = function (this: ZipReportingObserverInstance, options: unknown) {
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
    (globalThis as unknown as { ReportingObserver?: unknown }).ReportingObserver = ZipReportingObserver;
  }

  (globalThis as unknown as ZipCspAssign).__zipCSPReportFrameAncestors = function (policyText: string, disposition: string, childUrl: string, ancestorUrl: string, reportingEndpoints: unknown, reportTo: unknown) {
    if (typeof policyText !== 'string' || policyText.trim() === '' ||
        typeof globalThis.__zipFetchSync !== 'function') return;
    var policies = globalThis.__zipCSPParse(policyText, disposition || 'enforce') as ZipCspPolicy[];
    var fakeDoc: ZipCspDoc = {
      URL: childUrl || '', baseURI: childUrl || '',
      __zipReportingEndpoints: typeof reportingEndpoints === 'string' ? reportingEndpoints : '',
      __zipReportTo: typeof reportTo === 'string' ? reportTo : ''
    };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      var fields = {
        documentURI: childUrl || '', referrer: '', effectiveDirective: 'frame-ancestors',
        blockedURI: ancestorUrl || '',
        disposition: policy.disposition === 'report-only' ? 'report' : 'enforce'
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
          globalThis.__zipFetchSync('POST', targets[tokenIndex]!, headers, payload, 'follow',
            '', '', 'no-store', 'omit', 'no-cors', false, false, childUrl || '');
        } catch (error) {}
      }
    }
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPFrameAncestorsAllowed = function (policyText: string, ancestors: ArrayLike<unknown> | null | undefined, childUrl: string) {
    if (typeof policyText !== 'string' || policyText.trim() === '') return true;
    if (!ancestors || ancestors.length === 0) return true;
    var policies = globalThis.__zipCSPParse(policyText, 'enforce') as ZipCspPolicy[];
    var fakeDoc = {URL: childUrl || '', baseURI: childUrl || ''};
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
