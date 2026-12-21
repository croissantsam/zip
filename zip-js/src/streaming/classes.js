(function () {
    'use strict';
    if (globalThis.__zipHtmlStreamClasses === true) {
        return;
    }
    globalThis.__zipHtmlStreamClasses = true;
    // --- Trusted Types -----------------------------------------------------
    var trustedPolicies = new Map();
    var TRUSTED_OPTIONS = new WeakMap();
    var STREAM_CONTROLS = new Map();
    function streamScriptInfo(node) {
        if (node === null || typeof node !== 'object' || node.nodeType !== 1 ||
            node.localName !== 'script') {
            return null;
        }
        var type = node.getAttribute('type');
        var typeText = type === null ? '' : String(type).trim().toLowerCase();
        var classic = typeText === '' || typeText === 'text/javascript' ||
            typeText === 'application/javascript' || typeText === 'application/ecmascript' ||
            typeText === 'application/x-ecmascript' || typeText === 'application/x-javascript' ||
            typeText === 'text/ecmascript' || typeText === 'text/javascript1.0' ||
            typeText === 'text/javascript1.1' || typeText === 'text/javascript1.2' ||
            typeText === 'text/javascript1.3' || typeText === 'text/javascript1.4' ||
            typeText === 'text/javascript1.5' || typeText === 'text/jscript' ||
            typeText === 'text/livescript' || typeText === 'text/x-ecmascript' ||
            typeText === 'text/x-javascript';
        var module = typeText === 'module';
        var src = node.getAttribute('src');
        if ((src === null || String(src).trim() === '') &&
            node.namespaceURI === 'http://www.w3.org/2000/svg' &&
            node.localName === 'script') {
            src = node.getAttribute('href');
            if (src === null || src === undefined) {
                try {
                    src = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
                }
                catch (error) {
                    src = null;
                }
            }
            if (src === null || src === undefined)
                src = node.getAttribute('xlink:href');
        }
        var external = false;
        var url = '';
        if (src !== null && String(src).trim() !== '') {
            external = true;
            var source = String(src).trim();
            try {
                var document = node.ownerDocument || globalThis.document;
                var base = document === null || document === undefined ? undefined : document.baseURI;
                if (typeof base === 'string' && base !== '' && typeof URL === 'function') {
                    url = new URL(source, base).href;
                }
                else if (typeof URL === 'function') {
                    url = new URL(source).href;
                }
                else {
                    url = source;
                }
            }
            catch (ignored) {
                url = source;
            }
        }
        return {
            external: external,
            url: url,
            classic: classic,
            module: module,
            defer: node.hasAttribute('defer'),
            async: node.hasAttribute('async')
        };
    }
    globalThis.__zipStreamScriptInfo = streamScriptInfo;
    var STREAM_PENDING_SCRIPTS = new WeakSet();
    globalThis.__zipStreamNoteInserted = function (nodes) {
        if (nodes === null || nodes === undefined)
            return;
        for (var index = 0; index < nodes.length; index++) {
            var node = nodes[index];
            if (node && node.nodeType === 1 && node.localName === 'script' &&
                node.isConnected !== true) {
                STREAM_PENDING_SCRIPTS.add(node);
            }
        }
    };
    globalThis.__zipStreamEvalScript = function (node, text, ignoreWrites) {
        var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
        var view = doc && doc.defaultView ? doc.defaultView : globalThis;
        var scriptDoc = null;
        if (doc && typeof globalThis.__zipEnterCurrentScript === 'function') {
            scriptDoc = globalThis.__zipEnterCurrentScript(node);
        }
        var previousIgnore = globalThis.__zipIgnoreDestructiveWrites;
        if (ignoreWrites)
            globalThis.__zipIgnoreDestructiveWrites = true;
        try {
            var runner = globalThis.__zipEvalTrusted;
            if (typeof runner === 'function')
                runner(text);
            else if (view && typeof view.eval === 'function')
                view.eval(text);
            else
                (0, eval)(text);
            return null;
        }
        catch (error) {
            return String(error && error.message !== undefined ? error.message : error);
        }
        finally {
            if (ignoreWrites)
                globalThis.__zipIgnoreDestructiveWrites = previousIgnore;
            if (scriptDoc !== null &&
                typeof globalThis.__zipLeaveCurrentScript === 'function') {
                globalThis.__zipLeaveCurrentScript(scriptDoc);
            }
        }
    };
    globalThis.__zipStreamReportError = function (message) {
        var event;
        try {
            event = new Event('error', { cancelable: true });
            event.message = String(message);
        }
        catch (ignored) {
            event = { type: 'error', message: String(message) };
        }
        if (typeof globalThis.dispatchEvent === 'function') {
            try {
                globalThis.dispatchEvent(event);
            }
            catch (ignored) { }
        }
    };
    globalThis.__zipStreamPrepareScript = function (node) {
        if (!STREAM_PENDING_SCRIPTS.has(node))
            return false;
        STREAM_PENDING_SCRIPTS.delete(node);
        if (globalThis.__zipScriptHasStarted(node) === true)
            return true;
        if (node.isConnected !== true)
            return true;
        var info = streamScriptInfo(node);
        if (info === null || (!info.classic && !info.module))
            return true;
        if (!info.external) {
            var text = node.text;
            if (typeof text === 'string' && text !== '') {
                globalThis.__zipScriptMarkStarted(node);
                var message = globalThis.__zipStreamEvalScript(node, text, false);
                if (message !== null)
                    globalThis.__zipStreamReportError(message);
            }
            return true;
        }
        globalThis.__zipScriptMarkStarted(node);
        loadStreamScript(info.url, function (text, contentType, nosniff) {
            if (text === null || text === undefined || text === '')
                return;
            if (node.isConnected !== true)
                return;
            var message = globalThis.__zipStreamEvalScript(node, text, true);
            if (message !== null)
                globalThis.__zipStreamReportError(message);
        });
        return true;
    };
    function loadStreamScript(url, callback) {
        var settled = false;
        var timer = null;
        var done = function (text, contentType, nosniff) {
            if (settled)
                return;
            settled = true;
            if (timer !== null)
                clearTimeout(timer);
            callback(text, contentType, nosniff);
        };
        timer = setTimeout(function () { done(null, null, false); }, 1000);
        if (url.indexOf('data:') === 0) {
            var loaded = typeof globalThis.__zipLoadScriptSource === 'function'
                ? globalThis.__zipLoadScriptSource(url) : undefined;
            var text = loaded && typeof loaded[0] === 'string' ? loaded[0] : null;
            var contentType = loaded && loaded[1] !== undefined ? loaded[1] : null;
            var nosniff = loaded ? loaded[2] === true : false;
            Promise.resolve().then(function () { done(text, contentType, nosniff); });
            return;
        }
        if (typeof globalThis.fetch !== 'function') {
            Promise.resolve().then(function () { done(null, null, false); });
            return;
        }
        try {
            globalThis.fetch(url).then(function (response) {
                if (!response || response.ok === false) {
                    done(null, null, false);
                    return;
                }
                var contentType = null;
                try {
                    contentType = response.headers && response.headers.get
                        ? response.headers.get('content-type') : null;
                }
                catch (ignored) { }
                response.text().then(function (text) {
                    done(text, contentType, false);
                }, function () {
                    done(null, null, false);
                });
            }, function () {
                done(null, null, false);
            });
        }
        catch (error) {
            Promise.resolve().then(function () { done(null, null, false); });
        }
    }
    globalThis.__zipStreamFetchScript = function (handle, token, url) {
        loadStreamScript(url, function (text, contentType, nosniff) {
            if (typeof globalThis.__zipStreamScriptReady === 'function') {
                globalThis.__zipStreamScriptReady(handle, token, text, contentType, nosniff);
            }
        });
    };
    globalThis.__zipStreamInlineReady = function (handle, token) {
        queueMicrotask(function () {
            if (typeof globalThis.__zipStreamInlineReadyNative === 'function') {
                globalThis.__zipStreamInlineReadyNative(handle, token);
            }
        });
    };
    function streamImportMap(node) {
        var imports = {};
        try {
            var doc = node.ownerDocument;
            var maps = doc.querySelectorAll('script[type="importmap"]');
            for (var index = 0; index < maps.length; index++) {
                var parsed = JSON.parse(maps[index].text);
                var entries = parsed && parsed.imports ? parsed.imports : {};
                for (var key in entries) {
                    if (Object.prototype.hasOwnProperty.call(entries, key))
                        imports[key] = entries[key];
                }
            }
        }
        catch (ignored) { }
        return imports;
    }
    function streamRewriteImports(source, imports) {
        return source.replace(/(from\s*["'])([^"']+)(["'])/g, function (match, before, specifier, after) {
            return imports[specifier] ? before + imports[specifier] + after : match;
        }).replace(/(import\s*["'])([^"']+)(["'])/g, function (match, before, specifier, after) {
            return imports[specifier] ? before + imports[specifier] + after : match;
        });
    }
    function runStreamModule(item, done) {
        var execute = function (source) {
            if (typeof source !== 'string' || source === '') {
                done();
                return;
            }
            var imports = streamImportMap(item.node);
            var rewritten = streamRewriteImports(source, imports);
            var match = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/.exec(rewritten);
            if (!match) {
                var message = globalThis.__zipStreamEvalScript(item.node, rewritten, true);
                if (message !== null)
                    globalThis.__zipStreamReportError(message);
                done();
                return;
            }
            var names = match[1].split(',').map(function (name) {
                return name.trim().split(/\s+as\s+/).pop();
            }).filter(function (name) { return name !== ''; });
            var specifier = match[2];
            var dependency = imports[specifier] || specifier;
            loadStreamScript(dependency, function (dependencySource, contentType, nosniff) {
                if (typeof dependencySource !== 'string') {
                    done();
                    return;
                }
                var exported = dependencySource.replace(/export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g, '$1 $2');
                var values;
                try {
                    values = new Function(exported + '\nreturn {' +
                        names.map(function (name) { return name + ':' + name; }).join(',') + '};')();
                }
                catch (error) {
                    globalThis.__zipStreamReportError(error && error.message ? error.message : String(error));
                    done();
                    return;
                }
                globalThis.__zipModuleValues = values;
                var prefix = names.map(function (name) {
                    return 'var ' + name + ' = __zipModuleValues[' + JSON.stringify(name) + '];';
                }).join('');
                var rest = rewritten.replace(match[0], '');
                var result = globalThis.__zipStreamEvalScript(item.node, prefix + rest, true);
                delete globalThis.__zipModuleValues;
                if (result !== null)
                    globalThis.__zipStreamReportError(result);
                done();
            });
        };
        if (item.url) {
            loadStreamScript(item.url, function (text, contentType, nosniff) { execute(text); });
        }
        else {
            execute(item.node.text);
        }
    }
    globalThis.__zipStreamRunDeferred = function (items) {
        function next(index) {
            if (index >= items.length) {
                return;
            }
            var item = items[index];
            setTimeout(function () {
                if (item.node && item.node.type === 'module') {
                    runStreamModule(item, function () { next(index + 1); });
                    return;
                }
                loadStreamScript(item.url, function (text, contentType, nosniff) {
                    if (typeof globalThis.__zipStreamDeferredReady === 'function') {
                        globalThis.__zipStreamDeferredReady(item.node, text, contentType, nosniff);
                    }
                    next(index + 1);
                });
            }, 0);
        }
        next(0);
    };
    globalThis.__zipStreamFireScriptEvent = function (node, type) {
        if (node === null || typeof node !== 'object') {
            return;
        }
        var event = new Event(type);
        if (typeof node.dispatchEvent === 'function') {
            node.dispatchEvent(event);
        }
    };
    globalThis.__zipStreamFinishClose = function (handle, result) {
        var pending = STREAM_CONTROLS.get(handle);
        if (pending === undefined) {
            return;
        }
        STREAM_CONTROLS.delete(handle);
        if (result !== null && typeof result === 'object' && result.__zipStreamError === true) {
            try {
                errorFor(pending.receiver, result);
            }
            catch (error) {
                pending.reject(error);
                return;
            }
        }
        pending.resolve(undefined);
    };
    // `async` and `defer` of a script element: a parser-created script whose
    // target is disconnected reports async as true, as the standard says. A
    // parsed element keeps `Element.prototype`, so the accessors go there too.
    function installScriptAccessors(proto) {
        Object.defineProperty(proto, 'defer', {
            get: function () {
                if (this.localName !== 'script')
                    return undefined;
                return this.getAttribute('defer') !== null;
            },
            set: function (value) {
                if (this.localName !== 'script')
                    return;
                if (value)
                    this.setAttribute('defer', '');
                else
                    this.removeAttribute('defer');
            },
            configurable: true
        });
        Object.defineProperty(proto, 'async', {
            get: function () {
                if (this.localName !== 'script')
                    return undefined;
                if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
                    return this.getAttribute('async') !== null;
                }
                if (this.getAttribute('async') !== null)
                    return true;
                if (this.isConnected !== true)
                    return true;
                return typeof globalThis.__zipScriptForceAsync === 'function' &&
                    globalThis.__zipScriptForceAsync(this) === true;
            },
            set: function (value) {
                if (this.localName !== 'script')
                    return;
                if (typeof globalThis.__zipScriptSetForceAsync === 'function') {
                    globalThis.__zipScriptSetForceAsync(this, false);
                }
                if (value)
                    this.setAttribute('async', '');
                else
                    this.removeAttribute('async');
            },
            configurable: true
        });
    }
    installScriptAccessors(Element.prototype);
    if (globalThis.HTMLScriptElement !== undefined) {
        installScriptAccessors(globalThis.HTMLScriptElement.prototype);
    }
    function trustedValue(kind, value) {
        this.__zipTrustedKind = kind;
        this.__zipTrustedValue = String(value);
    }
    trustedValue.prototype.toString = function () { return this.__zipTrustedValue; };
    trustedValue.prototype.valueOf = function () { return this.__zipTrustedValue; };
    function TrustedHTML(value) {
        if (!(this instanceof TrustedHTML))
            throw new TypeError('Illegal constructor');
        trustedValue.call(this, 'TrustedHTML', value);
    }
    TrustedHTML.prototype = Object.create(trustedValue.prototype);
    TrustedHTML.prototype.constructor = TrustedHTML;
    function TrustedScript(value) {
        if (!(this instanceof TrustedScript))
            throw new TypeError('Illegal constructor');
        trustedValue.call(this, 'TrustedScript', value);
    }
    TrustedScript.prototype = Object.create(trustedValue.prototype);
    TrustedScript.prototype.constructor = TrustedScript;
    function TrustedScriptURL(value) {
        if (!(this instanceof TrustedScriptURL))
            throw new TypeError('Illegal constructor');
        trustedValue.call(this, 'TrustedScriptURL', value);
    }
    TrustedScriptURL.prototype = Object.create(trustedValue.prototype);
    TrustedScriptURL.prototype.constructor = TrustedScriptURL;
    function TrustedHTMLParserOptions(options) {
        if (!(this instanceof TrustedHTMLParserOptions))
            throw new TypeError('Illegal constructor');
        TRUSTED_OPTIONS.set(this, options === undefined ? {} : options);
    }
    Object.defineProperty(TrustedHTMLParserOptions.prototype, Symbol.toStringTag, {
        value: 'TrustedHTMLParserOptions', configurable: true
    });
    function wrapTrusted(kind, value) {
        if (kind === 'createHTML')
            return new TrustedHTML(value);
        if (kind === 'createScript')
            return new TrustedScript(value);
        if (kind === 'createScriptURL')
            return new TrustedScriptURL(value);
        return new TrustedHTMLParserOptions(value);
    }
    function makePolicy(name, rules) {
        var callbacks = {};
        if (rules !== undefined && rules !== null && typeof rules === 'object') {
            var names = ['createHTML', 'createScript', 'createScriptURL', 'createParserOptions'];
            for (var index = 0; index < names.length; index++) {
                var key = names[index];
                if (typeof rules[key] === 'function') {
                    callbacks[key] = rules[key];
                }
            }
        }
        return {
            __zipPolicyName: name,
            __zipPolicyCallbacks: callbacks,
            createHTML: function (input) {
                if (callbacks.createHTML === undefined) {
                    throw new TypeError("Policy '" + name + "' does not define createHTML");
                }
                return new TrustedHTML(callbacks.createHTML.call(undefined, String(input)));
            },
            createScript: function (input) {
                if (callbacks.createScript === undefined) {
                    throw new TypeError("Policy '" + name + "' does not define createScript");
                }
                return new TrustedScript(callbacks.createScript.call(undefined, String(input)));
            },
            createScriptURL: function (input) {
                if (callbacks.createScriptURL === undefined) {
                    throw new TypeError("Policy '" + name + "' does not define createScriptURL");
                }
                return new TrustedScriptURL(callbacks.createScriptURL.call(undefined, String(input)));
            },
            createParserOptions: function (options, type, sink) {
                if (callbacks.createParserOptions === undefined) {
                    throw new TypeError("Policy '" + name + "' does not define createParserOptions");
                }
                return new TrustedHTMLParserOptions(callbacks.createParserOptions.call(undefined, options, type, sink));
            }
        };
    }
    var trustedTypesObject = {
        createPolicy: function (name, rules) {
            var key = String(name);
            if (trustedPolicies.has(key)) {
                throw new TypeError("Policy with name '" + key + "' already exists");
            }
            var policy = makePolicy(key, rules);
            trustedPolicies.set(key, policy);
            return policy;
        }
    };
    globalThis.trustedTypes = trustedTypesObject;
    globalThis.TrustedHTML = TrustedHTML;
    globalThis.TrustedScript = TrustedScript;
    globalThis.TrustedScriptURL = TrustedScriptURL;
    globalThis.TrustedHTMLParserOptions = TrustedHTMLParserOptions;
    function trustedTypesRequired(receiver) {
        if (globalThis.__zipTrustedTypesRequired === true)
            return true;
        var document = null;
        try {
            if (receiver !== null && receiver !== undefined) {
                document = (receiver.nodeType === 9 ? receiver : receiver.ownerDocument);
            }
        }
        catch (ignored) { }
        if (document === null || document === undefined)
            return false;
        var metas = null;
        try {
            metas = document.getElementsByTagName('meta');
        }
        catch (ignored) { }
        if (metas === null || metas === undefined)
            return false;
        for (var index = 0; index < metas.length; index++) {
            var meta = metas[index];
            var equiv = meta.getAttribute('http-equiv');
            if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
                continue;
            }
            var content = meta.getAttribute('content');
            if (content !== null && /require-trusted-types-for\s+'script'/i.test(String(content))) {
                globalThis.__zipTrustedTypesRequired = true;
                return true;
            }
        }
        return false;
    }
    function streamSinkName(receiver, name) {
        var inside = name === 'streamHTML' || name === 'streamHTMLUnsafe' ||
            name === 'streamAppendHTML' || name === 'streamAppendHTMLUnsafe' ||
            name === 'streamPrependHTML' || name === 'streamPrependHTMLUnsafe';
        if (!inside)
            return 'Node ' + name;
        var shadow = false;
        try {
            shadow = receiver.__zipShadowRoot === true;
        }
        catch (ignored) { }
        return (shadow ? 'ShadowRoot ' : 'Element ') + name;
    }
    function trustedOptionsFor(receiver, name, options) {
        if (!name.endsWith('Unsafe') || !trustedTypesRequired(receiver)) {
            return { options: options, changed: false };
        }
        if (options instanceof TrustedHTMLParserOptions) {
            return { options: TRUSTED_OPTIONS.get(options), changed: false };
        }
        var policy = trustedPolicies.get('default');
        if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
            throw new TypeError('Trusted Types policy is required');
        }
        var wrapped = policy.createParserOptions(options, 'TrustedHTMLParserOptions', streamSinkName(receiver, name));
        return { options: TRUSTED_OPTIONS.get(wrapped), changed: false };
    }
    function partialSinkName(receiver, name) {
        var inside = name.indexOf('appendHTML') === 0 || name.indexOf('prependHTML') === 0 ||
            name.indexOf('setHTML') === 0;
        if (!inside)
            return 'Node ' + name;
        var shadow = false;
        try {
            shadow = receiver.__zipShadowRoot === true;
        }
        catch (ignored) { }
        return (shadow ? 'ShadowRoot ' : 'Element ') + name;
    }
    function needsVetting(options) {
        if (options === null || options === undefined)
            return false;
        if (typeof options !== 'object' && typeof options !== 'function')
            return false;
        try {
            if (Boolean(options.runScripts))
                return true;
        }
        catch (ignored) { }
        var hasSanitizer = false;
        var sanitizer = undefined;
        try {
            hasSanitizer = 'sanitizer' in options;
            sanitizer = options.sanitizer;
        }
        catch (ignored) { }
        if (!hasSanitizer || sanitizer === undefined || sanitizer === null)
            return false;
        if (sanitizer.__zipSanitizerConfig !== undefined)
            return true;
        if (typeof sanitizer === 'string')
            return true;
        if (typeof sanitizer === 'object' || typeof sanitizer === 'function') {
            for (var key in sanitizer) {
                if (Object.prototype.hasOwnProperty.call(sanitizer, key))
                    return true;
            }
            return false;
        }
        return true;
    }
    function parserOptionsArgument(options) {
        var argument = { runScripts: false };
        if (options !== null && options !== undefined &&
            (typeof options === 'object' || typeof options === 'function')) {
            try {
                if ('runScripts' in options)
                    argument.runScripts = Boolean(options.runScripts);
                if ('sanitizer' in options &&
                    options.sanitizer !== undefined && options.sanitizer !== null) {
                    argument.sanitizer = options.sanitizer;
                }
            }
            catch (ignored) { }
        }
        return argument;
    }
    function resolveCompliantParserOptions(receiver, name, options) {
        if (!trustedTypesRequired(receiver)) {
            return { trusted: false, options: options };
        }
        if (options instanceof TrustedHTMLParserOptions) {
            return { trusted: true, options: TRUSTED_OPTIONS.get(options) };
        }
        var policy = trustedPolicies.get('default');
        var callback = policy && policy.__zipPolicyCallbacks.createParserOptions;
        if (callback === undefined) {
            if (needsVetting(options)) {
                throw new TypeError('Trusted Types policy is required');
            }
            return { trusted: false, options: options };
        }
        var value = callback.call(undefined, parserOptionsArgument(options), 'TrustedHTMLParserOptions', partialSinkName(receiver, name));
        if (value === null || value === undefined ||
            (typeof value !== 'object' && typeof value !== 'function')) {
            throw new TypeError('createParserOptions must return an object');
        }
        return { trusted: true, options: value };
    }
    function compliantHTMLInput(input, sink) {
        if (input !== null && input !== undefined && typeof input === 'object' &&
            input.__zipTrustedKind === 'TrustedHTML') {
            return input.__zipTrustedValue;
        }
        var policy = trustedPolicies.get('default');
        var callback = policy && policy.__zipPolicyCallbacks.createHTML;
        if (callback === undefined) {
            throw new TypeError('Trusted Types policy is required');
        }
        var value = callback.call(undefined, String(input), 'TrustedHTML', sink);
        if (value === null || value === undefined) {
            throw new TypeError('createHTML must return a string');
        }
        return String(value);
    }
    globalThis.__zipResolvePartialInput = function (receiver, name, html, options) {
        if (typeof name !== 'string' || name.slice(-6) !== 'Unsafe') {
            return { html: html, options: options };
        }
        if (!trustedTypesRequired(receiver)) {
            return { html: html, options: options };
        }
        var resolved = resolveCompliantParserOptions(receiver, name, options);
        if (resolved.trusted) {
            return { html: String(html), options: resolved.options };
        }
        return {
            html: compliantHTMLInput(html, partialSinkName(receiver, name)),
            options: resolved.options
        };
    };
    globalThis.__zipResolveParserOptions = function (receiver, name, options) {
        if (!trustedTypesRequired(receiver))
            return options;
        if (options instanceof TrustedHTMLParserOptions)
            return TRUSTED_OPTIONS.get(options);
        var policy = trustedPolicies.get('default');
        if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
            return options;
        }
        var wrapped = policy.createParserOptions(options, 'TrustedHTMLParserOptions', partialSinkName(receiver, name));
        return TRUSTED_OPTIONS.get(wrapped);
    };
    function Sanitizer(config) {
        if (new.target === undefined) {
            throw new TypeError("Class constructor Sanitizer cannot be invoked without 'new'");
        }
        var source = config === undefined ? {} : config;
        if (source === null || typeof source !== 'object') {
            throw new TypeError('Sanitizer configuration must be an object');
        }
        var copy = {};
        for (var key in source) {
            if (Object.prototype.hasOwnProperty.call(source, key)) {
                var value = source[key];
                if (Array.isArray(value)) {
                    copy[key] = value.slice();
                }
                else {
                    copy[key] = value;
                }
            }
        }
        this.__zipSanitizerConfig = copy;
    }
    Object.defineProperty(Sanitizer.prototype, Symbol.toStringTag, {
        value: 'Sanitizer', configurable: true
    });
    function listValues(config, key) {
        var list = config[key];
        if (!Array.isArray(list)) {
            list = [];
            config[key] = list;
        }
        return list;
    }
    Sanitizer.prototype.removeElement = function removeElement(name) {
        var config = this.__zipSanitizerConfig;
        var text = String(name);
        listValues(config, 'removeElements').push(text);
        return this;
    };
    Sanitizer.prototype.replaceElementWithChildren = function replaceElementWithChildren(name) {
        var config = this.__zipSanitizerConfig;
        listValues(config, 'replaceWithChildrenElements').push(String(name));
        return this;
    };
    Sanitizer.prototype.removeAttribute = function removeAttribute(name) {
        var config = this.__zipSanitizerConfig;
        listValues(config, 'removeAttributes').push(String(name));
        return this;
    };
    globalThis.Sanitizer = Sanitizer;
    function errorFor(receiver, result) {
        var view = null;
        try {
            if (receiver !== null && receiver !== undefined &&
                receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
                view = receiver.ownerDocument.defaultView;
            }
        }
        catch (ignored) { }
        var message = result.__zipErrorMessage || '';
        if (result.__zipErrorKind === 'TypeError') {
            var Type = view && view.TypeError ? view.TypeError : TypeError;
            throw new Type(message);
        }
        var Exception = view && view.DOMException ? view.DOMException : DOMException;
        throw new Exception(message, result.__zipErrorName || 'InvalidStateError');
    }
    function check(receiver, result) {
        if (result !== null && typeof result === 'object' &&
            result.__zipStreamError === true) {
            errorFor(receiver, result);
        }
        return result;
    }
    function makeMethod(name) {
        return function () {
            var options = arguments.length > 0 ? arguments[0] : undefined;
            var receiver = this;
            options = trustedOptionsFor(receiver, name, options).options;
            var result = check(receiver, globalThis.__zipStreamCreate(receiver, name, options));
            if (result.clear === true && result.clearTarget !== null &&
                result.clearTarget !== undefined) {
                var target = result.clearTarget;
                while (target.firstChild !== null && target.firstChild !== undefined) {
                    target.removeChild(target.firstChild);
                }
            }
            if (result.removeReceiver === true) {
                var parent = receiver.parentNode;
                if (parent !== null && parent !== undefined) {
                    parent.removeChild(receiver);
                }
            }
            var handle = result.handle;
            var view = null;
            try {
                if (receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
                    view = receiver.ownerDocument.defaultView;
                }
            }
            catch (ignored) { }
            var Stream = view && view.WritableStream ? view.WritableStream : WritableStream;
            return new Stream({
                write: function (chunk) {
                    var text;
                    try {
                        if (typeof chunk === 'symbol') {
                            throw new TypeError('Cannot convert a Symbol value to a string');
                        }
                        text = String(chunk);
                    }
                    catch (error) {
                        globalThis.__zipStreamAbort(handle, error);
                        throw error;
                    }
                    var outcome = globalThis.__zipStreamWrite(handle, text);
                    check(receiver, outcome);
                },
                close: function () {
                    var outcome = globalThis.__zipStreamClose(handle);
                    if (outcome !== null && typeof outcome === 'object' &&
                        outcome.__zipPending === true) {
                        return new Promise(function (resolve, reject) {
                            STREAM_CONTROLS.set(handle, {
                                resolve: resolve, reject: reject, receiver: receiver
                            });
                        });
                    }
                    check(receiver, outcome);
                },
                abort: function (reason) {
                    STREAM_CONTROLS.delete(handle);
                    globalThis.__zipStreamAbort(handle, reason);
                }
            });
        };
    }
    function install(target, names) {
        for (var index = 0; index < names.length; index++) {
            var name = names[index];
            var method = makeMethod(name);
            Object.defineProperty(method, 'name', { value: name, configurable: true });
            Object.defineProperty(target, name, {
                value: method, writable: true, enumerable: true, configurable: true
            });
        }
    }
    var inside = [
        'streamHTML', 'streamHTMLUnsafe',
        'streamAppendHTML', 'streamAppendHTMLUnsafe',
        'streamPrependHTML', 'streamPrependHTMLUnsafe'
    ];
    var outside = [
        'streamBeforeHTML', 'streamBeforeHTMLUnsafe',
        'streamAfterHTML', 'streamAfterHTMLUnsafe',
        'streamReplaceWithHTML', 'streamReplaceWithHTMLUnsafe'
    ];
    install(Element.prototype, inside.concat(outside));
    if (globalThis.ShadowRoot !== undefined) {
        install(ShadowRoot.prototype, inside);
    }
    install(CharacterData.prototype, outside);
})();
