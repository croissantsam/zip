(function () {
    'use strict';
    if (globalThis.__zipMixedClasses === true) {
        return;
    }
    globalThis.__zipMixedClasses = true;
    function currentDocument() {
        if (typeof document !== 'undefined' && document !== null &&
            document !== undefined) {
            return document;
        }
        return globalThis.__zipCSPWorkerDocument || null;
    }
    function documentUrl(doc) {
        if (doc !== null && doc !== undefined) {
            if (typeof doc.URL === 'string' && doc.URL !== '' &&
                doc.URL !== 'about:blank' && doc.URL !== 'about:srcdoc') {
                return doc.URL;
            }
            if (typeof doc.__zipBaseURL === 'string' && doc.__zipBaseURL !== '') {
                return doc.__zipBaseURL;
            }
        }
        if (typeof globalThis.location === 'object' && globalThis.location !== null &&
            typeof globalThis.location.href === 'string' &&
            globalThis.location.href !== '' &&
            globalThis.location.href !== 'about:blank' &&
            globalThis.location.href !== 'about:srcdoc') {
            return globalThis.location.href;
        }
        if (typeof globalThis.__zipRealmDocumentUrl === 'string' &&
            globalThis.__zipRealmDocumentUrl !== '' &&
            globalThis.__zipRealmDocumentUrl !== 'about:blank' &&
            globalThis.__zipRealmDocumentUrl !== 'about:srcdoc') {
            return globalThis.__zipRealmDocumentUrl;
        }
        var here = globalThis.location && globalThis.location.href;
        return typeof here === 'string' && here !== '' ? here : '';
    }
    function secureFromUrl(url) {
        if (typeof url !== 'string' || url === '')
            return false;
        if (typeof globalThis.__zipTrustworthyURL === 'function') {
            return globalThis.__zipTrustworthyURL(url) === true;
        }
        try {
            if (typeof globalThis.URL === 'function') {
                var parsed = new globalThis.URL(url);
                if (parsed.protocol === 'https:' || parsed.protocol === 'wss:')
                    return true;
                if (parsed.protocol === 'http:' || parsed.protocol === 'ws:') {
                    return parsed.hostname === 'localhost' ||
                        parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
                }
            }
        }
        catch (error) { }
        return false;
    }
    function inheritedView() {
        try {
            if (globalThis.parent && globalThis.parent !== globalThis) {
                return globalThis.parent;
            }
        }
        catch (error) { }
        try {
            if (globalThis.opener && globalThis.opener !== globalThis) {
                return globalThis.opener;
            }
        }
        catch (error) { }
        return null;
    }
    function secureContextOf(doc, view) {
        if (doc === undefined)
            doc = null;
        if (doc !== null && typeof doc.__zipSecureContext === 'boolean') {
            return doc.__zipSecureContext;
        }
        if (view === undefined)
            view = globalThis;
        if (view && typeof view.__zipSecureContext === 'boolean') {
            return view.__zipSecureContext;
        }
        var url = documentUrl(doc);
        if (url !== '' && url !== 'about:blank' && url !== 'about:srcdoc' &&
            url.indexOf('data:') !== 0 && url.indexOf('blob:') !== 0 &&
            url.indexOf('javascript:') !== 0) {
            return secureFromUrl(url);
        }
        // A local-scheme document, a data: document and a blob: document inherit
        // the secure-context bit of their creator.
        if (doc !== null && doc.defaultView && doc.defaultView !== view) {
            var fromView = secureContextOf(null, doc.defaultView);
            if (fromView !== null)
                return fromView;
        }
        var parent = inheritedView();
        try {
            if (parent !== null) {
                var parentDoc = parent.document || null;
                var parentSecure = secureContextOf(parentDoc, parent);
                return parentSecure;
            }
        }
        catch (error) { }
        return false;
    }
    function hasUpgradeInsecure(doc) {
        if (doc !== null && doc !== undefined &&
            doc.__zipUpgradeInsecureRequests === true) {
            return true;
        }
        var fallback = currentDocument();
        if (fallback !== null && fallback !== doc &&
            fallback.__zipUpgradeInsecureRequests === true) {
            return true;
        }
        var sources = [doc, fallback];
        for (var s = 0; s < sources.length; s++) {
            var source = sources[s];
            if (source === null || source === undefined ||
                typeof source.querySelectorAll !== 'function') {
                continue;
            }
            try {
                var metas = source.querySelectorAll('meta');
                for (var index = 0; index < metas.length; index++) {
                    var meta = metas[index];
                    var equiv = meta.getAttribute('http-equiv');
                    if (equiv === null || String(equiv).trim().toLowerCase() !==
                        'content-security-policy') {
                        continue;
                    }
                    var content = meta.getAttribute('content');
                    if (content !== null &&
                        /(^|;|\s)upgrade-insecure-requests(;|\s|$)/i.test(String(content))) {
                        return true;
                    }
                }
            }
            catch (error) { }
        }
        return false;
    }
    function resolveTarget(url, base) {
        var text = String(url);
        if (text === '')
            return '';
        if (typeof globalThis.URL === 'function' && base !== '') {
            try {
                return new globalThis.URL(text, base).href;
            }
            catch (error) { }
        }
        return text;
    }
    globalThis.__zipSecureContextFromUrl = function (url) {
        return secureFromUrl(url);
    };
    globalThis.__zipSecureContextOf = function (doc) {
        return secureContextOf(doc === undefined ? currentDocument() : doc, globalThis);
    };
    // Returns the URL to request for `url` in `destination`, or null when mixed
    // content rules block it. An optionally blockable or upgrade-insecure
    // request returns the secure-scheme URL.
    globalThis.__zipMixedContentURL = function (url, destination, doc) {
        var source = doc === undefined || doc === null ? currentDocument() : doc;
        var base = documentUrl(source);
        var target = resolveTarget(url, base);
        if (target === '')
            return url;
        var secure = secureContextOf(source, globalThis);
        if (secure === true && /^blob:/i.test(target)) {
            var inner = target.slice(5);
            if (inner.indexOf('null/') !== 0) {
                var innerTrustworthy = typeof globalThis.__zipTrustworthyURL === 'function'
                    ? globalThis.__zipTrustworthyURL(inner) === true
                    : /^https:/i.test(inner);
                if (!innerTrustworthy)
                    return null;
            }
        }
        var upgradeAll = hasUpgradeInsecure(source);
        var action = 0;
        if (typeof globalThis.__zipMixedContentAction === 'function') {
            action = globalThis.__zipMixedContentAction(secure === true, target, String(destination || 'fetch'), upgradeAll === true);
        }
        else {
            action = 0;
        }
        if (action === 2)
            return null;
        if (action === 1) {
            if (/^http:/i.test(target)) {
                return 'https:' + target.slice(5);
            }
            if (/^ws:/i.test(target)) {
                return 'wss:' + target.slice(3);
            }
        }
        return url;
    };
    try {
        Object.defineProperty(globalThis, 'isSecureContext', {
            get: function () {
                return globalThis.__zipSecureContextOf(currentDocument());
            },
            enumerable: true,
            configurable: true
        });
    }
    catch (error) { }
})();
