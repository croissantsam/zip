(function () {
    'use strict';
    // HTML attributes of the reflection list are the null-namespace ones;
    // a namespaced attribute of the same name is not the HTML attribute.
    function plainGet(element, name) {
        if (globalThis.__zipGetAttributeNS !== undefined) {
            return globalThis.__zipGetAttributeNS(element, '', name);
        }
        return element.getAttribute(name);
    }
    function plainHas(element, name) {
        return plainGet(element, name) !== null;
    }
    if (globalThis.__zipFrameClasses === true) {
        return;
    }
    globalThis.__zipFrameClasses = true;
    var ELEMENT = globalThis.__zipPrototypes.element;
    var NODE = globalThis.__zipPrototypes.node;
    var FRAGMENT = globalThis.__zipPrototypes.fragment;
    var TREE = NODE;
    var DOCUMENTS = new WeakMap();
    var WINDOWS = new WeakMap();
    // The root of the document of a frame, so a script runs in its own realm.
    var ROOTS = new WeakMap();
    // The frame that built a document, so `document.defaultView` reaches the
    // window of the frame before anything else reads `contentWindow`.
    var FRAMES_OF = new WeakMap();
    var SOURCES = new WeakMap();
    var FIRED = new WeakMap();
    var PENDING = new WeakMap();
    var SCRIPTED_SCRIPTS = new WeakSet();
    // Frames whose DOM insertion is done but whose insertion steps have not
    // run yet. A batch insertion of several iframes marks all of them first.
    var INSERTING = new WeakSet();
    // Frames that were connected before a tree write moved them, so the write
    // reloads them as a browser does.
    var MOVED = new WeakSet();
    // Frames that a `location` write is navigating, whose load is a task.
    var NAVIGATING = new WeakSet();
    var SRCDOC_BLOCKED = new WeakSet();
    var SUBMISSIONS = new WeakMap();
    var FRAME_HISTORY = new WeakMap();
    var BLOCKED_WINDOWS = new WeakMap();
    // The page helpers a frame document may call. A frame realm is separate, so
    // the timers of the page are copied into it, and they run on its queue.
    var TIMERS = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
        'queueMicrotask'];
    // The source of a frame decides its content: a `srcdoc` is parsed, and a
    // `src` asks the host for the text. A source the host does not have gives an
    // empty document.
    function validRequiredCsp(text) {
        var trimmed = String(text).trim();
        if (trimmed === '')
            return '';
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
            var part = parts[index].trim();
            if (part === '')
                continue;
            var tokens = part.split(/\s+/);
            var name = tokens[0].toLowerCase();
            if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name))
                return '';
            count += 1;
        }
        return count === 0 ? '' : trimmed;
    }
    function requiredCspCount(text) {
        var count = 0;
        var parts = String(text).split(';');
        for (var index = 0; index < parts.length; index++) {
            if (parts[index].trim() !== '')
                count += 1;
        }
        return count;
    }
    function combineRequiredCsp(parent, own) {
        var first = validRequiredCsp(parent);
        var second = validRequiredCsp(own);
        if (first === '')
            return second;
        if (second === '')
            return first;
        return requiredCspCount(second) > requiredCspCount(first) ? second : first;
    }
    // ----- Embedded enforcement (iframe csp / Allow-CSP-From) -----
    function hasOwn(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }
    function parsePolicyText(text) {
        var dirs = {};
        if (typeof text !== 'string')
            return { dirs: dirs };
        var parts = text.split(';');
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index].trim();
            if (part === '')
                continue;
            var tokens = part.split(/\s+/);
            var name = tokens[0].toLowerCase();
            if (!/^[a-z][a-z0-9-]*$/.test(name))
                continue;
            if (hasOwn(dirs, name))
                continue;
            var value = [];
            for (var tokenIndex = 1; tokenIndex < tokens.length; tokenIndex++) {
                if (tokens[tokenIndex] !== '')
                    value.push(tokens[tokenIndex]);
            }
            dirs[name] = value;
        }
        return { dirs: dirs };
    }
    function originOfUrl(url) {
        try {
            var parsed = new globalThis.URL(String(url));
            if (parsed.origin && parsed.origin !== 'null')
                return parsed.origin;
        }
        catch (error) { }
        try {
            var here = globalThis.location && globalThis.location.href;
            if (here)
                return new globalThis.URL(here).origin;
        }
        catch (error) { }
        return '';
    }
    function isKeywordToken(token) {
        return /^'[^']*'$/.test(token);
    }
    function isNonceToken(token) {
        return /^'nonce-[^']*'$/i.test(token);
    }
    function isHashToken(token) {
        return /^'(?:sha256|sha384|sha512)-[^']*'$/i.test(token);
    }
    function hashKey(token) {
        var match = /^'(sha(?:256|384|512))-(.*)'$/i.exec(token);
        if (!match)
            return '';
        return match[1].toLowerCase() + '-' + match[2];
    }
    function isSchemeSource(token) {
        return /^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(token);
    }
    function normalizeHost(host) {
        var text = String(host).toLowerCase();
        var wildcard = text.indexOf('*.') === 0;
        if (wildcard)
            text = text.slice(2);
        try {
            var parsed = new globalThis.URL('http://' + text);
            if (parsed.hostname)
                text = parsed.hostname;
        }
        catch (error) { }
        return wildcard ? '*.' + text : text;
    }
    function parseHostSource(token) {
        if (typeof token !== 'string' || token === '')
            return null;
        var scheme = null;
        var rest = token;
        var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(token);
        if (schemeMatch) {
            scheme = schemeMatch[1].toLowerCase();
            rest = token.slice(schemeMatch[0].length);
        }
        else if (isSchemeSource(token)) {
            return { kind: 'scheme', scheme: token.slice(0, -1).toLowerCase() };
        }
        var slash = rest.indexOf('/');
        var authority = slash >= 0 ? rest.slice(0, slash) : rest;
        var path = slash >= 0 ? rest.slice(slash) : null;
        var host = authority;
        var port = null;
        var wildcardPort = false;
        var colon = authority.lastIndexOf(':');
        if (colon >= 0 && authority.indexOf(']') < colon) {
            var portText = authority.slice(colon + 1);
            if (portText === '*') {
                wildcardPort = true;
                host = authority.slice(0, colon);
            }
            else if (/^\d+$/.test(portText)) {
                port = portText;
                host = authority.slice(0, colon);
            }
        }
        if (host === '')
            return null;
        var lowerHost = normalizeHost(host);
        var wildcardHost = lowerHost.indexOf('*.') === 0;
        return {
            kind: 'host', scheme: scheme, host: lowerHost,
            wildcardHost: wildcardHost,
            port: port, wildcardPort: wildcardPort, path: path
        };
    }
    function defaultPortFor(scheme) {
        if (scheme === 'http' || scheme === 'ws')
            return 80;
        if (scheme === 'https' || scheme === 'wss')
            return 443;
        if (scheme === 'ftp')
            return 21;
        return null;
    }
    function schemesMatch(schemeA, schemeB) {
        if (schemeA === null || schemeA === undefined)
            return true;
        if (schemeB === null || schemeB === undefined)
            return true;
        if (schemeA === schemeB)
            return true;
        if (schemeA === 'http' && schemeB === 'https')
            return true;
        if (schemeA === 'ws' && schemeB === 'wss')
            return true;
        return false;
    }
    function hostMatchesHostPart(hostA, hostB) {
        var a = String(hostA).toLowerCase();
        var b = String(hostB).toLowerCase();
        if (a.indexOf('*.') === 0) {
            var base = a.slice(2);
            return b.length > base.length && b.slice(-(base.length + 1)) === '.' + base;
        }
        return a === b;
    }
    function pathMatchesPart(pathA, pathB) {
        var a = pathA === null || pathA === undefined || pathA === '' ? '/' : String(pathA);
        var b = pathB === null || pathB === undefined || pathB === '' ? '/' : String(pathB);
        if (a === b || a === '/')
            return true;
        if (b.indexOf(a) !== 0)
            return false;
        if (a.charAt(a.length - 1) === '/')
            return true;
        var next = b.charAt(a.length);
        return next === '' || next === '/' || next === '?';
    }
    function expandHostSourceVariants(token, output) {
        var parsed = parseHostSource(token);
        if (parsed === null)
            return;
        output.push(token);
        if (parsed.kind !== 'host' || !parsed.scheme)
            return;
        var upgradedScheme = null;
        if (parsed.scheme === 'http')
            upgradedScheme = 'https';
        if (parsed.scheme === 'ws')
            upgradedScheme = 'wss';
        if (upgradedScheme === null)
            return;
        var hostPart = parsed.host;
        var portPart = parsed.wildcardPort ? ':*' : (parsed.port !== null ? ':' + parsed.port : '');
        output.push(upgradedScheme + '://' + hostPart + portPart + (parsed.path || ''));
    }
    function effectiveSourceList(list, name, origin) {
        if (!list || list.length === 0)
            return ["'none'"];
        if (list.length === 1 && list[0].toLowerCase() === "'none'")
            return ["'none'"];
        var containsNonce = false;
        var containsHash = false;
        var containsStrict = false;
        for (var index = 0; index < list.length; index++) {
            var lower = String(list[index]).toLowerCase();
            if (isNonceToken(lower))
                containsNonce = true;
            if (isHashToken(lower))
                containsHash = true;
            if (lower === "'strict-dynamic'")
                containsStrict = true;
        }
        var originScheme = '';
        var originMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(origin || '');
        if (originMatch)
            originScheme = originMatch[1].toLowerCase();
        var scriptLike = name === 'script-src' || name === 'script-src-elem' ||
            name === 'script-src-attr';
        var styleLike = name === 'style-src' || name === 'style-src-elem' ||
            name === 'style-src-attr';
        var result = [];
        var pushUnique = function (value) {
            for (var i = 0; i < result.length; i++) {
                if (result[i].toLowerCase() === String(value).toLowerCase())
                    return;
            }
            result.push(value);
        };
        for (var itemIndex = 0; itemIndex < list.length; itemIndex++) {
            var expression = String(list[itemIndex]);
            var tokenLower = expression.toLowerCase();
            if (tokenLower === "'none'")
                continue;
            if (tokenLower === "'self'") {
                if (origin === '')
                    continue;
                if (scriptLike && containsStrict)
                    continue;
                expandHostSourceVariants(origin, result);
                continue;
            }
            if (tokenLower === "'strict-dynamic'") {
                if (scriptLike)
                    pushUnique(expression);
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
                if (scriptLike || styleLike)
                    pushUnique(expression);
                continue;
            }
            if (tokenLower === '*') {
                var schemes = ['ftp:', 'http:', 'https:', 'ws:', 'wss:'];
                if (originScheme)
                    schemes.push(originScheme + ':');
                for (var schemeIndex = 0; schemeIndex < schemes.length; schemeIndex++) {
                    pushUnique(schemes[schemeIndex]);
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
                if (lowerScheme === 'http:')
                    pushUnique('https:');
                if (lowerScheme === 'ws:')
                    pushUnique('wss:');
                continue;
            }
            if (parseHostSource(expression) !== null) {
                expandHostSourceVariants(expression, result);
                continue;
            }
            pushUnique(expression);
        }
        if (result.length === 0)
            return ["'none'"];
        var deduped = [];
        for (var resultIndex = 0; resultIndex < result.length; resultIndex++) {
            var seen = false;
            for (var previous = 0; previous < deduped.length; previous++) {
                if (deduped[previous].toLowerCase() === result[resultIndex].toLowerCase()) {
                    seen = true;
                    break;
                }
            }
            if (!seen)
                deduped.push(result[resultIndex]);
        }
        return deduped;
    }
    function sourceExpressionSubsumes(expressionA, expressionB, origin) {
        if (isNonceToken(expressionB)) {
            return isNonceToken(expressionA);
        }
        if (isHashToken(expressionB)) {
            return isHashToken(expressionA) && hashKey(expressionA) === hashKey(expressionB);
        }
        if (isKeywordToken(expressionB)) {
            return isKeywordToken(expressionA) &&
                expressionA.toLowerCase() === expressionB.toLowerCase();
        }
        if (isKeywordToken(expressionA))
            return false;
        var parsedA = parseHostSource(expressionA);
        var parsedB = parseHostSource(expressionB);
        if (parsedA === null || parsedB === null)
            return false;
        if (!schemesMatch(parsedA.scheme, parsedB.scheme))
            return false;
        if (parsedA.kind === 'scheme' || parsedB.kind === 'scheme') {
            if (parsedA.kind === 'scheme')
                return true;
            return false;
        }
        if (parsedB.wildcardHost) {
            if (!parsedA.wildcardHost)
                return false;
            var remainingB = parsedB.host.slice(2);
            var requiredBase = parsedA.host.slice(2);
            if (!(remainingB === requiredBase ||
                (remainingB.length > requiredBase.length &&
                    remainingB.slice(-(requiredBase.length + 1)) === '.' + requiredBase))) {
                return false;
            }
        }
        else if (parsedA.wildcardHost) {
            var baseA = parsedA.host.slice(2);
            if (!(parsedB.host.length > baseA.length &&
                parsedB.host.slice(-(baseA.length + 1)) === '.' + baseA)) {
                return false;
            }
        }
        else if (parsedA.host.toLowerCase() !== parsedB.host.toLowerCase()) {
            return false;
        }
        if (parsedB.wildcardPort && !parsedA.wildcardPort)
            return false;
        if (!parsedA.wildcardPort && !parsedB.wildcardPort) {
            var portA = parsedA.port;
            var portB = parsedB.port;
            if (portA === null && portB === null) {
                // Both default ports for their schemes.
            }
            else if (portA === null) {
                var numericB = Number(portB);
                var defaultB = defaultPortFor(parsedB.scheme);
                var defaultA = defaultPortFor(parsedA.scheme);
                if (!(numericB === defaultB || numericB === defaultA))
                    return false;
            }
            else if (portB === null) {
                var numericA = Number(portA);
                var defaultA2 = defaultPortFor(parsedA.scheme);
                var defaultB2 = defaultPortFor(parsedB.scheme);
                if (!(numericA === defaultA2 || numericA === defaultB2))
                    return false;
            }
            else {
                var numberA = Number(portA);
                var numberB = Number(portB);
                if (numberA !== numberB) {
                    var defaultA3 = defaultPortFor(parsedA.scheme);
                    var defaultB3 = defaultPortFor(parsedB.scheme);
                    if (!(numberA === defaultA3 && numberB === defaultB3 &&
                        schemesMatch(parsedA.scheme, parsedB.scheme))) {
                        return false;
                    }
                }
            }
        }
        if (!pathMatchesPart(parsedA.path, parsedB.path))
            return false;
        return true;
    }
    function intersectSchemes(schemeA, schemeB) {
        if (schemeA === null)
            return schemeB;
        if (schemeB === null)
            return schemeA;
        if (schemeA === schemeB)
            return schemeA;
        var pair = schemeA + '|' + schemeB;
        if (pair === 'http|https' || pair === 'https|http')
            return 'https';
        if (pair === 'ws|wss' || pair === 'wss|ws')
            return 'wss';
        return null;
    }
    function intersectHosts(hostA, hostB) {
        var wildcardA = hostA.indexOf('*.') === 0;
        var wildcardB = hostB.indexOf('*.') === 0;
        var baseA = wildcardA ? hostA.slice(2) : hostA;
        var baseB = wildcardB ? hostB.slice(2) : hostB;
        if (!wildcardA && !wildcardB) {
            return baseA === baseB ? baseA : null;
        }
        if (wildcardA && wildcardB) {
            if (baseA === baseB)
                return '*.' + baseA;
            if (baseB.length > baseA.length && baseB.slice(-(baseA.length + 1)) === '.' + baseA) {
                return '*.' + baseB;
            }
            if (baseA.length > baseB.length && baseA.slice(-(baseB.length + 1)) === '.' + baseB) {
                return '*.' + baseA;
            }
            return null;
        }
        if (wildcardA) {
            if (baseB.length > baseA.length && baseB.slice(-(baseA.length + 1)) === '.' + baseA) {
                return baseB;
            }
            return null;
        }
        if (baseA.length > baseB.length && baseA.slice(-(baseB.length + 1)) === '.' + baseB) {
            return baseA;
        }
        return null;
    }
    function intersectPorts(portA, wildcardA, schemeA, portB, wildcardB, schemeB) {
        if (wildcardA && wildcardB)
            return { ok: true, wildcard: true, port: null };
        if (wildcardA)
            return { ok: true, wildcard: false, port: portB };
        if (wildcardB)
            return { ok: true, wildcard: false, port: portA };
        var a = portA === null ? null : Number(portA);
        var b = portB === null ? null : Number(portB);
        if (a === null && b === null)
            return { ok: true, wildcard: false, port: null };
        var defaultA = defaultPortFor(schemeA);
        var defaultB = defaultPortFor(schemeB);
        if (a === null) {
            if (b === defaultB || b === defaultA)
                return { ok: true, wildcard: false, port: null };
            return { ok: false };
        }
        if (b === null) {
            if (a === defaultA || a === defaultB)
                return { ok: true, wildcard: false, port: null };
            return { ok: false };
        }
        if (a === b)
            return { ok: true, wildcard: false, port: String(a) };
        if (a === defaultA && b === defaultB && schemesMatch(schemeA, schemeB)) {
            return { ok: true, wildcard: false, port: null };
        }
        return { ok: false };
    }
    function pathString(path) {
        if (path === null || path === undefined || path === '/' || path === '')
            return null;
        return String(path);
    }
    function intersectPaths(pathA, pathB) {
        var a = pathString(pathA);
        var b = pathString(pathB);
        if (a === null)
            return { ok: true, path: b };
        if (b === null)
            return { ok: true, path: a };
        if (a === b)
            return { ok: true, path: a };
        if (b.indexOf(a) === 0 &&
            (a.charAt(a.length - 1) === '/' || b.charAt(a.length) === '/' || b.charAt(a.length) === '')) {
            return { ok: true, path: a };
        }
        if (a.indexOf(b) === 0 &&
            (b.charAt(b.length - 1) === '/' || a.charAt(b.length) === '/' || a.charAt(b.length) === '')) {
            return { ok: true, path: b };
        }
        return { ok: false };
    }
    function formatHostSource(scheme, host, wildcardPort, port, path) {
        var text = scheme ? scheme + '://' : '//';
        text += host;
        if (wildcardPort)
            text += ':*';
        else if (port !== null && port !== undefined)
            text += ':' + port;
        if (path !== null && path !== undefined && path !== '/')
            text += path;
        return text;
    }
    function sourceExpressionIntersection(expressionA, expressionB) {
        var parsedA = parseHostSource(expressionA);
        var parsedB = parseHostSource(expressionB);
        if (parsedA === null || parsedB === null)
            return null;
        var scheme = intersectSchemes(parsedA.scheme, parsedB.scheme);
        if (parsedA.scheme !== null && parsedB.scheme !== null && scheme === null)
            return null;
        if (parsedA.kind === 'scheme' && parsedB.kind === 'scheme') {
            return scheme + ':';
        }
        if (parsedA.kind === 'scheme') {
            var portInfoB = { ok: true, wildcard: parsedB.wildcardPort, port: parsedB.port };
            var pathInfoB = intersectPaths(null, parsedB.path);
            if (!pathInfoB.ok)
                return null;
            return formatHostSource(scheme, parsedB.host, portInfoB.wildcard, portInfoB.port, pathInfoB.path);
        }
        if (parsedB.kind === 'scheme') {
            var pathInfoA = intersectPaths(parsedA.path, null);
            if (!pathInfoA.ok)
                return null;
            return formatHostSource(scheme, parsedA.host, parsedA.wildcardPort, parsedA.port, pathInfoA.path);
        }
        var host = intersectHosts(parsedA.host, parsedB.host);
        if (host === null)
            return null;
        var ports = intersectPorts(parsedA.port, parsedA.wildcardPort, parsedA.scheme, parsedB.port, parsedB.wildcardPort, parsedB.scheme);
        if (!ports.ok)
            return null;
        var paths = intersectPaths(parsedA.path, parsedB.path);
        if (!paths.ok)
            return null;
        return formatHostSource(scheme, host, ports.wildcard, ports.port, paths.path);
    }
    function sourceListIntersection(listA, listB, name, origin) {
        if ((listA.length === 1 && listA[0].toLowerCase() === "'none'") ||
            (listB.length === 1 && listB[0].toLowerCase() === "'none'")) {
            return ["'none'"];
        }
        var schemes = {};
        for (var indexA = 0; indexA < listA.length; indexA++) {
            var tokenA = listA[indexA];
            if (!isSchemeSource(tokenA))
                continue;
            for (var indexB = 0; indexB < listB.length; indexB++) {
                if (tokenA.toLowerCase() === listB[indexB].toLowerCase()) {
                    schemes[tokenA.toLowerCase()] = true;
                    break;
                }
            }
        }
        var intersection = [];
        var addUnique = function (value) {
            if (value === null || value === undefined)
                return;
            for (var i = 0; i < intersection.length; i++) {
                if (intersection[i].toLowerCase() === String(value).toLowerCase())
                    return;
            }
            intersection.push(value);
        };
        for (var scheme in schemes) {
            if (!hasOwn(schemes, scheme))
                continue;
            if (scheme === 'https:' && hasOwn(schemes, 'http:'))
                continue;
            if (scheme === 'wss:' && hasOwn(schemes, 'ws:'))
                continue;
            addUnique(scheme);
        }
        for (var aIndex = 0; aIndex < listA.length; aIndex++) {
            var a = listA[aIndex];
            var aLower = a.toLowerCase();
            if (isSchemeSource(a) && hasOwn(schemes, aLower))
                continue;
            for (var bIndex = 0; bIndex < listB.length; bIndex++) {
                var b = listB[bIndex];
                var bLower = b.toLowerCase();
                if (!isSchemeSource(a) || !isSchemeSource(b)) {
                    var aKey = isKeywordToken(a) ? 'keyword' :
                        (isNonceToken(a) ? 'nonce' : (isHashToken(a) ? 'hash' :
                            (parseHostSource(a) !== null ? 'host' : 'other')));
                    var bKey = isKeywordToken(b) ? 'keyword' :
                        (isNonceToken(b) ? 'nonce' : (isHashToken(b) ? 'hash' :
                            (parseHostSource(b) !== null ? 'host' : 'other')));
                    if (aKey === 'host' && bKey === 'host') {
                        // Fall through to host intersection below.
                    }
                    else {
                        if (aKey === 'keyword' && bKey === 'keyword' && aLower === bLower &&
                            aLower !== "'none'") {
                            addUnique(a);
                        }
                        if ((aKey === 'nonce' && bKey === 'nonce') && a === b) {
                            addUnique(a);
                        }
                        if ((aKey === 'hash' && bKey === 'hash') && hashKey(a) === hashKey(b)) {
                            addUnique(a);
                        }
                        if (aKey === 'other' && bKey === 'other' && a === b) {
                            addUnique(a);
                        }
                        continue;
                    }
                }
                if (isSchemeSource(a) && isSchemeSource(b) && schemes[aLower])
                    continue;
                var parsedB = parseHostSource(b);
                if (parsedB !== null && parsedB.scheme && hasOwn(schemes, parsedB.scheme + ':')) {
                    continue;
                }
                var intersect = sourceExpressionIntersection(a, b);
                if (intersect !== null)
                    addUnique(intersect);
            }
        }
        if (intersection.length === 0)
            return ["'none'"];
        return intersection;
    }
    function sourceListSubsumes(listA, listB, directive) {
        var onlyNoneA = listA.length === 1 && listA[0].toLowerCase() === "'none'";
        var onlyNoneB = listB.length === 1 && listB[0].toLowerCase() === "'none'";
        if (onlyNoneB)
            return true;
        if (onlyNoneA)
            return false;
        var containsNonceA = false;
        var containsHashA = false;
        var containsStrictA = false;
        var containsUnsafeInlineA = false;
        var containsNonceB = false;
        var containsHashB = false;
        var containsStrictB = false;
        var containsUnsafeInlineB = false;
        var index;
        for (index = 0; index < listA.length; index++) {
            var lowerA = listA[index].toLowerCase();
            if (isNonceToken(lowerA))
                containsNonceA = true;
            if (isHashToken(lowerA))
                containsHashA = true;
            if (lowerA === "'strict-dynamic'")
                containsStrictA = true;
            if (lowerA === "'unsafe-inline'")
                containsUnsafeInlineA = true;
        }
        for (index = 0; index < listB.length; index++) {
            var lowerB = listB[index].toLowerCase();
            if (isNonceToken(lowerB))
                containsNonceB = true;
            if (isHashToken(lowerB))
                containsHashB = true;
            if (lowerB === "'strict-dynamic'")
                containsStrictB = true;
            if (lowerB === "'unsafe-inline'")
                containsUnsafeInlineB = true;
        }
        var scriptLike = directive === 'script-src' ||
            directive === 'script-src-elem' || directive === 'script-src-attr';
        var styleLike = directive === 'style-src' ||
            directive === 'style-src-elem' || directive === 'style-src-attr';
        var scriptOrStyle = scriptLike || styleLike;
        if (scriptOrStyle) {
            if (scriptLike && containsStrictB && !containsStrictA)
                return false;
            var allowsAllInlineA = containsUnsafeInlineA && !containsNonceA && !containsHashA &&
                !(scriptLike && containsStrictA);
            var allowsAllInlineB = containsUnsafeInlineB && !containsNonceB && !containsHashB &&
                !(scriptLike && containsStrictB);
            if (allowsAllInlineB && !allowsAllInlineA)
                return false;
        }
        var bIndex;
        for (bIndex = 0; bIndex < listB.length; bIndex++) {
            var expressionB = listB[bIndex];
            var lowerExpressionB = expressionB.toLowerCase();
            if (scriptOrStyle && containsHashB && containsUnsafeInlineB) {
                // Unsafe-inline is ineffective and already removed from the effective list.
            }
            var found = false;
            for (var aIndex = 0; aIndex < listA.length; aIndex++) {
                if (sourceExpressionSubsumes(listA[aIndex], expressionB)) {
                    found = true;
                    break;
                }
            }
            if (!found)
                return false;
        }
        return true;
    }
    var STANDARD_SOURCE_DIRECTIVES = [
        'script-src', 'script-src-elem', 'script-src-attr',
        'style-src', 'style-src-elem', 'style-src-attr',
        'img-src', 'font-src', 'connect-src', 'media-src', 'object-src',
        'frame-src', 'child-src', 'worker-src', 'manifest-src', 'prefetch-src',
        'base-uri', 'form-action', 'frame-ancestors', 'navigate-to'
    ];
    var DEFAULT_FALLBACK_DIRECTIVES = [
        'script-src', 'script-src-elem', 'script-src-attr',
        'style-src', 'style-src-elem', 'style-src-attr',
        'img-src', 'font-src', 'connect-src', 'media-src', 'object-src',
        'frame-src', 'child-src', 'worker-src', 'manifest-src', 'prefetch-src'
    ];
    var KNOWN_SOURCE_DIRECTIVE_SET = {};
    for (var knownIndex = 0; knownIndex < STANDARD_SOURCE_DIRECTIVES.length; knownIndex++) {
        KNOWN_SOURCE_DIRECTIVE_SET[STANDARD_SOURCE_DIRECTIVES[knownIndex]] = true;
    }
    function effectiveDirectiveValue(policy, name) {
        if (hasOwn(policy.dirs, name))
            return policy.dirs[name];
        var fallback = null;
        if (name === 'script-src-elem' || name === 'script-src-attr') {
            if (hasOwn(policy.dirs, 'script-src'))
                return policy.dirs['script-src'];
            fallback = 'default-src';
        }
        else if (name === 'style-src-elem' || name === 'style-src-attr') {
            if (hasOwn(policy.dirs, 'style-src'))
                return policy.dirs['style-src'];
            fallback = 'default-src';
        }
        else if (name === 'frame-src') {
            if (hasOwn(policy.dirs, 'child-src'))
                return policy.dirs['child-src'];
            fallback = 'default-src';
        }
        else if (name === 'worker-src') {
            if (hasOwn(policy.dirs, 'child-src'))
                return policy.dirs['child-src'];
            if (hasOwn(policy.dirs, 'script-src'))
                return policy.dirs['script-src'];
            fallback = 'default-src';
        }
        else if (name === 'child-src' || name === 'connect-src' || name === 'font-src' ||
            name === 'img-src' || name === 'manifest-src' || name === 'media-src' ||
            name === 'object-src' || name === 'script-src' || name === 'style-src' ||
            name === 'prefetch-src') {
            fallback = 'default-src';
        }
        if (fallback !== null && hasOwn(policy.dirs, fallback))
            return policy.dirs[fallback];
        return null;
    }
    function parseTrustedTypesDirective(value) {
        var names = [];
        var wildcard = false;
        var allowDuplicates = false;
        for (var index = 0; index < value.length; index++) {
            var token = String(value[index]);
            var lower = token.toLowerCase();
            if (lower === "'allow-duplicates'") {
                allowDuplicates = true;
                continue;
            }
            if (lower === "'none'")
                continue;
            if (token === '*') {
                wildcard = true;
                continue;
            }
            if (names.indexOf(token) < 0)
                names.push(token);
        }
        if (wildcard)
            return { wildcard: true, names: [], allowDuplicates: allowDuplicates };
        return { wildcard: false, names: names, allowDuplicates: allowDuplicates };
    }
    function intersectTrustedTypesDomain(a, b) {
        if (a.wildcard)
            return { wildcard: b.wildcard, names: b.names.slice() };
        if (b.wildcard)
            return { wildcard: false, names: a.names.slice() };
        var names = [];
        for (var index = 0; index < a.names.length; index++) {
            if (b.names.indexOf(a.names[index]) >= 0)
                names.push(a.names[index]);
        }
        return { wildcard: false, names: names };
    }
    function policySubsumesResponse(requiredText, responseTexts, origin) {
        var requiredPolicy = parsePolicyText(requiredText);
        var responsePolicies = [];
        for (var policyIndex = 0; policyIndex < responseTexts.length; policyIndex++) {
            if (typeof responseTexts[policyIndex] === 'string' && responseTexts[policyIndex] !== '') {
                responsePolicies.push(parsePolicyText(responseTexts[policyIndex]));
            }
        }
        if (hasOwn(requiredPolicy.dirs, 'require-trusted-types-for')) {
            var requiredValue = requiredPolicy.dirs['require-trusted-types-for'].map(function (token) {
                return token.toLowerCase();
            }).join(' ');
            var foundTrustedTypesFor = false;
            for (var rttIndex = 0; rttIndex < responsePolicies.length; rttIndex++) {
                var responsePolicy = responsePolicies[rttIndex];
                if (!hasOwn(responsePolicy.dirs, 'require-trusted-types-for'))
                    continue;
                var value = responsePolicy.dirs['require-trusted-types-for'].map(function (token) {
                    return token.toLowerCase();
                }).join(' ');
                if (value === requiredValue) {
                    foundTrustedTypesFor = true;
                    break;
                }
            }
            if (!foundTrustedTypesFor)
                return false;
        }
        if (hasOwn(requiredPolicy.dirs, 'trusted-types')) {
            var requiredTrusted = parseTrustedTypesDirective(requiredPolicy.dirs['trusted-types']);
            var intersected = null;
            var allAllowDuplicates = true;
            var foundTrusted = false;
            for (var ttIndex = 0; ttIndex < responsePolicies.length; ttIndex++) {
                var ttPolicy = responsePolicies[ttIndex];
                if (!hasOwn(ttPolicy.dirs, 'trusted-types'))
                    continue;
                foundTrusted = true;
                var parsed = parseTrustedTypesDirective(ttPolicy.dirs['trusted-types']);
                if (!parsed.allowDuplicates)
                    allAllowDuplicates = false;
                if (intersected === null) {
                    intersected = { wildcard: parsed.wildcard, names: parsed.names.slice() };
                }
                else {
                    intersected = intersectTrustedTypesDomain(intersected, parsed);
                }
            }
            if (!foundTrusted || intersected === null)
                return false;
            var requiredEmpty = !requiredTrusted.wildcard && requiredTrusted.names.length === 0;
            var returnedEmpty = !intersected.wildcard && intersected.names.length === 0;
            var requiredDup = requiredEmpty ? false : requiredTrusted.allowDuplicates;
            var returnedDup = returnedEmpty ? false : allAllowDuplicates;
            if (requiredDup !== returnedDup)
                return false;
            if (requiredTrusted.wildcard !== intersected.wildcard)
                return false;
            if (!requiredTrusted.wildcard) {
                if (requiredTrusted.names.length !== intersected.names.length)
                    return false;
                for (var nameIndex = 0; nameIndex < requiredTrusted.names.length; nameIndex++) {
                    if (intersected.names.indexOf(requiredTrusted.names[nameIndex]) < 0)
                        return false;
                }
            }
        }
        var checkNames = [];
        var checkSeen = {};
        var addCheckName = function (directiveName) {
            if (checkSeen[directiveName])
                return;
            checkSeen[directiveName] = true;
            checkNames.push(directiveName);
        };
        for (var requiredName in requiredPolicy.dirs) {
            if (!hasOwn(requiredPolicy.dirs, requiredName))
                continue;
            if (requiredName === 'default-src' || requiredName === 'report-uri' ||
                requiredName === 'report-to' || requiredName === 'plugin-types' ||
                requiredName === 'require-trusted-types-for' || requiredName === 'trusted-types') {
                continue;
            }
            if (KNOWN_SOURCE_DIRECTIVE_SET[requiredName] === true)
                addCheckName(requiredName);
        }
        if (hasOwn(requiredPolicy.dirs, 'default-src')) {
            for (var fallbackIndex = 0; fallbackIndex < DEFAULT_FALLBACK_DIRECTIVES.length; fallbackIndex++) {
                addCheckName(DEFAULT_FALLBACK_DIRECTIVES[fallbackIndex]);
            }
        }
        for (var directiveIndex = 0; directiveIndex < checkNames.length; directiveIndex++) {
            var directiveName = checkNames[directiveIndex];
            var requiredRaw = effectiveDirectiveValue(requiredPolicy, directiveName);
            if (requiredRaw === null)
                continue;
            var effectiveA = effectiveSourceList(requiredRaw, directiveName, origin);
            var responseLists = [];
            for (var responseIndex = 0; responseIndex < responsePolicies.length; responseIndex++) {
                var raw = effectiveDirectiveValue(responsePolicies[responseIndex], directiveName);
                if (raw === null)
                    continue;
                responseLists.push(effectiveSourceList(raw, directiveName, origin));
            }
            if (responseLists.length === 0)
                return false;
            var effectiveB = responseLists[0];
            for (var listIndex = 1; listIndex < responseLists.length; listIndex++) {
                effectiveB = sourceListIntersection(effectiveB, responseLists[listIndex], directiveName, origin);
            }
            if (!sourceListSubsumes(effectiveA, effectiveB, directiveName))
                return false;
        }
        return true;
    }
    function responseAllowsBlanketCsp(url, allowHeader) {
        if (/^(blob:|data:|about:)/i.test(url || ''))
            return true;
        if (typeof allowHeader !== 'string')
            return false;
        var value = allowHeader.trim();
        if (value === '*')
            return true;
        var parentOrigin = '';
        try {
            parentOrigin = globalThis.location && globalThis.location.origin;
        }
        catch (error) { }
        return value !== '' && parentOrigin !== '' && value === parentOrigin;
    }
    function requiredCspEnforced(requiredText, responseTexts, origin, finalUrl, allowHeader) {
        if (!requiredText)
            return { allowed: true, applyRequired: false };
        if (responseAllowsBlanketCsp(finalUrl, allowHeader)) {
            return { allowed: true, applyRequired: true };
        }
        if (policySubsumesResponse(requiredText, responseTexts, origin)) {
            return { allowed: true, applyRequired: false };
        }
        return { allowed: false, applyRequired: false };
    }
    function sourceOf(frame) {
        if (frame.localName === 'object') {
            var data = plainGet(frame, 'data');
            return data === null || data === '' ? '' : 'src:' + data;
        }
        var srcdoc = plainGet(frame, 'srcdoc');
        if (srcdoc !== null) {
            return 'srcdoc:' + srcdoc;
        }
        var src = plainGet(frame, 'src');
        return src === null ? '' : 'src:' + src;
    }
    function textOf(source) {
        if (source.slice(0, 7) === 'srcdoc:') {
            return source.slice(7);
        }
        if (source.slice(0, 4) !== 'src:') {
            return '';
        }
        var url = source.slice(4);
        if (url === '' || url === 'about:blank') {
            return '';
        }
        var loaded = globalThis.__zipLoadFrameSource(url);
        // A source the host does not have is not an empty document: the frame
        // keeps no document, and `contentDocument` reports null.
        return typeof loaded === 'string' ? loaded : null;
    }
    // Reads a CSS length against the viewport, for the lazy-loading check.
    function lengthPx(text, base) {
        if (text === null || text === undefined)
            return 0;
        var match = /^(-?[0-9.]+)(px|vh|vw|vmin|vmax|%)?$/.exec(String(text).trim());
        if (match === null)
            return 0;
        var number = parseFloat(match[1]);
        var unit = match[2] || 'px';
        var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
        var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
        if (unit === 'vh')
            return number * vh / 100;
        if (unit === 'vw')
            return number * vw / 100;
        if (unit === 'vmin')
            return number * Math.min(vw, vh) / 100;
        if (unit === 'vmax')
            return number * Math.max(vw, vh) / 100;
        if (unit === '%')
            return number * (base || 0) / 100;
        return number;
    }
    // Reports whether a frame is so far from the viewport that a browser delays
    // its load. The bindings have no layout, so the position comes from the
    // sizes of the siblings around the frame and its ancestors.
    function frameFarFromViewport(frame) {
        try {
            if (typeof globalThis.getComputedStyle !== 'function')
                return false;
            var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
            var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
            var x = 0;
            var y = 0;
            var node = frame;
            while (node !== null && node !== undefined && node.nodeType === 1) {
                var parent = node.parentElement;
                if (parent === null || parent === undefined || parent.nodeType !== 1)
                    break;
                var style = globalThis.getComputedStyle(parent);
                var display = String(style.getPropertyValue('display') || '');
                var direction = String(style.getPropertyValue('flex-direction') || '');
                var row = /flex/.test(display) && !/column/.test(direction);
                var width = lengthPx(style.getPropertyValue('width'), vw);
                var height = lengthPx(style.getPropertyValue('height'), vh);
                for (var sibling = node.previousElementSibling; sibling !== null &&
                    sibling !== undefined; sibling = sibling.previousElementSibling) {
                    var siblingStyle = globalThis.getComputedStyle(sibling);
                    if (row) {
                        x += lengthPx(siblingStyle.getPropertyValue('width'), width || vw);
                    }
                    else {
                        y += lengthPx(siblingStyle.getPropertyValue('height'), height || vh);
                    }
                }
                node = parent;
            }
            return x > vw + 1250 || y > vh + 1250;
        }
        catch (error) {
            return false;
        }
    }
    function lazyDeferred(frame) {
        var loading = plainGet(frame, 'loading');
        return loading !== null && String(loading).toLowerCase() === 'lazy' &&
            frameFarFromViewport(frame);
    }
    // Reports whether the source of a frame has another origin than the page.
    function frameIsCrossOrigin(frame) {
        try {
            var sandbox = plainGet(frame, 'sandbox');
            if (sandbox !== null) {
                var tokens = String(sandbox).toLowerCase().split(/[\t\n\f\r ]+/);
                if (tokens.indexOf('allow-same-origin') === -1)
                    return true;
            }
            if (plainGet(frame, 'srcdoc') !== null)
                return false;
            var src = frame.localName === 'object'
                ? plainGet(frame, 'data') : plainGet(frame, 'src');
            if (src === null || src === '' || src === 'about:blank' ||
                /^\s*javascript:/i.test(src)) {
                return false;
            }
            // A blob URL of this realm has the origin of the realm that made it.
            if (/^\s*blob:/i.test(src) &&
                typeof globalThis.__zipObjectUrl === 'function' &&
                globalThis.__zipObjectUrl(String(src).trim()) !== undefined) {
                return false;
            }
            var here = globalThis.location && globalThis.location.href;
            if (typeof here !== 'string' || here === '')
                return false;
            var resolved = new globalThis.URL(src, here);
            var base = new globalThis.URL(here);
            return resolved.origin !== base.origin;
        }
        catch (error) {
            return false;
        }
    }
    function dispatchLifecycle(target, name, view) {
        if (target === null || target === undefined ||
            typeof target.dispatchEvent !== 'function') {
            return;
        }
        try {
            var EventCtor = view && view.Event ? view.Event : globalThis.Event;
            target.dispatchEvent(new EventCtor(name));
        }
        catch (error) { }
    }
    function fireBeforeUnload(window_, document_) {
        if (window_ === null || window_ === undefined)
            return;
        dispatchLifecycle(window_, 'beforeunload', window_);
    }
    function fireUnload(window_, document_, persisted) {
        if (window_ === null || window_ === undefined)
            return;
        if (persisted === true) {
            try {
                var hideEvent = new window_.Event('pagehide');
                Object.defineProperty(hideEvent, 'persisted', { value: true, configurable: true });
                window_.dispatchEvent(hideEvent);
            }
            catch (error) { }
            return;
        }
        dispatchLifecycle(window_, 'pagehide', window_);
        if (document_ !== null && document_ !== undefined) {
            dispatchLifecycle(document_, 'visibilitychange', window_);
        }
        dispatchLifecycle(window_, 'unload', window_);
    }
    // `pagehide` and `unload` run in the task of the navigation, so a handler
    // that the page sets right after the navigation call still sees them.
    function firePendingUnload(frame, persisted) {
        var pending = null;
        try {
            pending = frame.__zipPendingUnload;
            delete frame.__zipPendingUnload;
        }
        catch (error) { }
        if (pending === null || pending === undefined)
            return;
        var oldWindow = pending.window;
        if (oldWindow === null || oldWindow === undefined ||
            oldWindow.__zipFrameActive === false) {
            return;
        }
        globalThis.__zipSetUnloading(true);
        try {
            fireUnload(oldWindow, pending.document, persisted);
        }
        finally {
            globalThis.__zipSetUnloading(false);
        }
    }
    function parseLocation(target, fallback) {
        try {
            return new globalThis.URL(String(target), fallback);
        }
        catch (error) { }
        try {
            return new globalThis.URL(fallback);
        }
        catch (error) { }
        return {
            href: String(target), origin: '', protocol: '', host: '', hostname: '',
            port: '', pathname: '', search: '', hash: ''
        };
    }
    function frameHistoryOf(frame) {
        var history = FRAME_HISTORY.get(frame);
        if (history === undefined || history === null) {
            history = { entries: [], index: -1 };
            FRAME_HISTORY.set(frame, history);
        }
        return history;
    }
    function currentHistoryEntry(frame) {
        var history = frameHistoryOf(frame);
        if (history.index < 0 || history.index >= history.entries.length) {
            return null;
        }
        return history.entries[history.index];
    }
    function recordFrameHistory(frame, window_, document_, root, source, mode, targetIndex) {
        var history = frameHistoryOf(frame);
        var url = '';
        try {
            url = typeof window_.__zipRealmDocumentUrl === 'string'
                ? window_.__zipRealmDocumentUrl : '';
        }
        catch (error) { }
        if (url === '') {
            try {
                url = String(window_.location && window_.location.href || '');
            }
            catch (error) { }
        }
        var entry = {
            url: url,
            source: source,
            window: window_,
            document: document_,
            root: root
        };
        if (history.entries.length === 0) {
            history.entries.push(entry);
            history.index = 0;
            return;
        }
        if (mode === 'traverse') {
            var at = Number(targetIndex);
            if (at >= 0 && at < history.entries.length) {
                history.entries[at] = entry;
                history.index = at;
                return;
            }
        }
        if (mode === 'replace') {
            if (history.index < 0)
                history.index = 0;
            history.entries[history.index] = entry;
            return;
        }
        if (history.index < 0)
            history.index = 0;
        history.entries.length = history.index + 1;
        history.entries.push(entry);
        history.index = history.entries.length - 1;
    }
    function restoreFrameHistoryEntry(frame, entry, index) {
        if (entry === null || entry === undefined || entry.window === undefined ||
            entry.window === null || entry.document === undefined ||
            entry.document === null) {
            return false;
        }
        var history = frameHistoryOf(frame);
        history.index = index;
        SOURCES.set(frame, entry.source);
        WINDOWS.set(frame, entry.window);
        DOCUMENTS.set(frame, entry.document);
        ROOTS.set(frame, entry.root);
        try {
            entry.window.__zipFrameActive = true;
        }
        catch (error) { }
        try {
            entry.window.__zipDocumentLoaded = true;
        }
        catch (error) { }
        try {
            var event = new entry.window.Event('pageshow');
            Object.defineProperty(event, 'persisted', { value: true, configurable: true });
            entry.window.dispatchEvent(event);
        }
        catch (error) { }
        return true;
    }
    globalThis.__zipFrameHistoryTraverse = function (frame, delta) {
        if (!isFrame(frame))
            return false;
        var history = frameHistoryOf(frame);
        var target = history.index + Number(delta);
        if (!(target >= 0 && target < history.entries.length))
            return false;
        return restoreFrameHistoryEntry(frame, history.entries[target], target);
    };
    globalThis.__zipFrameHistoryGo = function (delta) {
        var frame = globalThis.frameElement;
        if (frame !== undefined && frame !== null &&
            globalThis.parent && globalThis.parent !== globalThis &&
            typeof globalThis.parent.__zipFrameHistoryTraverse === 'function') {
            return globalThis.parent.__zipFrameHistoryTraverse(frame, delta);
        }
        return false;
    };
    function navigateFrame(frame, value, options) {
        if (!isFrame(frame))
            return;
        options = options && typeof options === 'object' ? options : {};
        if (options.mode === 'traverse') {
            var traverseHistory = frameHistoryOf(frame);
            var targetIndex = Number(options.targetIndex);
            if (!(targetIndex >= 0 && targetIndex < traverseHistory.entries.length)) {
                var wanted = String(value);
                for (var findIndex = 0; findIndex < traverseHistory.entries.length; findIndex++) {
                    if (traverseHistory.entries[findIndex].url === wanted) {
                        targetIndex = findIndex;
                        break;
                    }
                }
            }
            if (targetIndex >= 0 && targetIndex < traverseHistory.entries.length &&
                restoreFrameHistoryEntry(frame, traverseHistory.entries[targetIndex], targetIndex)) {
                return;
            }
        }
        if (options.formSubmission !== undefined && options.formSubmission !== null) {
            SUBMISSIONS.set(frame, options.formSubmission);
        }
        else {
            SUBMISSIONS.delete(frame);
        }
        if (typeof options.referrerPolicy === 'string' &&
            options.referrerPolicy !== '') {
            try {
                frame.__zipNavigationReferrerPolicy = options.referrerPolicy;
            }
            catch (error) { }
        }
        try {
            if (options.historyPolicy !== undefined) {
                frame.__zipNavigationEntryPolicy =
                    typeof options.historyPolicy === 'string' ? options.historyPolicy : '';
            }
            else {
                delete frame.__zipNavigationEntryPolicy;
            }
        }
        catch (error) { }
        try {
            if (typeof options.referrerUrl === 'string' && options.referrerUrl !== '') {
                frame.__zipNavigationReferrerUrl = options.referrerUrl;
            }
            else {
                delete frame.__zipNavigationReferrerUrl;
            }
        }
        catch (error) { }
        var oldWindow = WINDOWS.get(frame);
        var oldDocument = DOCUMENTS.get(frame);
        if (oldWindow !== undefined && oldWindow !== null &&
            oldWindow.__zipFrameActive !== false) {
            if (typeof oldWindow.__zipNavigationExport === 'function') {
                var transfer = oldWindow.__zipNavigationExport();
                transfer.mode = options.mode || 'push';
                transfer.targetIndex = options.targetIndex;
                transfer.targetUrl = String(value);
                if (options.hasState === true) {
                    transfer.hasReloadState = true;
                    transfer.reloadState = options.state;
                }
                try {
                    frame.__zipNavigationTransfer = transfer;
                }
                catch (error) { }
            }
            try {
                frame.__zipPendingUnload = { window: oldWindow, document: oldDocument };
            }
            catch (error) { }
            globalThis.__zipSetUnloading(true);
            try {
                var alreadyPrompted = oldWindow.__zipBeforeUnloadFired === true;
                if (alreadyPrompted) {
                    try {
                        delete oldWindow.__zipBeforeUnloadFired;
                    }
                    catch (error) { }
                }
                else {
                    fireBeforeUnload(oldWindow, oldDocument);
                }
            }
            finally {
                globalThis.__zipSetUnloading(false);
            }
        }
        if (typeof options.historySrcdoc === 'string') {
            NAVIGATING.add(frame);
            if (plainGet(frame, 'src') !== null)
                frame.removeAttribute('src');
            frame.setAttribute('srcdoc', options.historySrcdoc);
            try {
                frame.__zipForceReload = true;
            }
            catch (error) { }
            FIRED.delete(frame);
            PENDING.delete(frame);
            schedule(frame);
            return;
        }
        if (plainGet(frame, 'srcdoc') !== null) {
            frame.removeAttribute('srcdoc');
        }
        NAVIGATING.add(frame);
        frame.setAttribute('src', String(value));
        try {
            frame.__zipForceReload = true;
        }
        catch (error) { }
        FIRED.delete(frame);
        PENDING.delete(frame);
        schedule(frame);
    }
    globalThis.__zipNavigateFrameElement = function (frame, url, options) {
        navigateFrame(frame, url, options);
    };
    function installLocation(window_, frame, initial, base) {
        var here = initial;
        var hashValue = here.hash;
        var searchValue = here.search;
        var object = {
            origin: here.origin, protocol: here.protocol, host: here.host,
            hostname: here.hostname, port: here.port, pathname: here.pathname
        };
        try {
            Object.defineProperty(window_, 'origin', {
                get: function () {
                    return window_.__zipOpaqueOrigin === true ? 'null' : object.origin;
                },
                configurable: true
            });
        }
        catch (error) { }
        function sync(url) {
            object.origin = url.origin;
            object.protocol = url.protocol;
            object.host = url.host;
            object.hostname = url.hostname;
            object.port = url.port;
            object.pathname = url.pathname;
            searchValue = url.search;
            hashValue = url.hash;
        }
        function sameDocument(next) {
            return next.href.split('#')[0] === here.href.split('#')[0];
        }
        function fragmentChange(next) {
            var allowed = true;
            if (typeof window_.__zipNavigationHashChange === 'function') {
                allowed = window_.__zipNavigationHashChange(next.href, 'push', false, { noHashChangeEvent: true, carryState: true }) !== false;
            }
            if (!allowed)
                return;
            here = next;
            sync(next);
            window_.__zipRealmDocumentUrl = next.href;
            try {
                window_.dispatchEvent(new window_.Event('hashchange'));
            }
            catch (error) { }
        }
        function go(value, kind) {
            var base = here.href;
            try {
                var text = String(value).trim();
                if (text !== '' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text) &&
                    text.slice(0, 2) !== '//' &&
                    window_.parent && window_.parent !== window_ &&
                    window_.parent.location &&
                    typeof window_.parent.location.href === 'string' &&
                    window_.parent.location.href !== '') {
                    var hereOrigin = new globalThis.URL(here.href).origin;
                    var parentOrigin = new globalThis.URL(window_.parent.location.href).origin;
                    if (hereOrigin !== parentOrigin)
                        base = window_.parent.location.href;
                }
            }
            catch (error) { }
            var next = parseLocation(value, base);
            if (next.protocol === 'javascript:') {
                if (typeof window_.__zipNavigationStop === 'function') {
                    window_.__zipNavigationStop();
                }
                try {
                    window_.dispatchEvent(new window_.Event('pagehide'));
                }
                catch (error) { }
                var source = next.href.slice('javascript:'.length);
                try {
                    source = decodeURIComponent(source);
                }
                catch (error) { }
                var navigationDocument = window_.document || null;
                if (!javascriptUrlAllowed(navigationDocument, null, String(value))) {
                    return;
                }
                try {
                    var trusted = window_.__zipEvalTrusted;
                    var result = typeof trusted === 'function'
                        ? trusted(source) : (0, window_.eval)(source);
                    if (typeof result === 'string') {
                        try {
                            window_.document.open();
                            window_.document.write(result);
                            window_.document.close();
                        }
                        catch (error) { }
                    }
                }
                catch (error) { }
                var frameRef = frame;
                var fireLoad = function () {
                    try {
                        var loadEvent = new window_.Event('load');
                        frameRef.dispatchEvent(loadEvent);
                        if (typeof frameRef.onload === 'function') {
                            frameRef.onload.call(frameRef, loadEvent);
                        }
                    }
                    catch (error) { }
                };
                if (typeof setTimeout === 'function') {
                    setTimeout(fireLoad, 0);
                }
                else {
                    fireLoad();
                }
                return;
            }
            if (sameDocument(next)) {
                fragmentChange(next);
                return;
            }
            if (typeof window_.__zipNavigationNavigate === 'function') {
                window_.__zipNavigationNavigate(next.href, {
                    type: kind,
                    userInitiated: false
                });
                return;
            }
            if (typeof window_.__zipNavigationMarkCrossDocument === 'function') {
                window_.__zipNavigationMarkCrossDocument();
            }
            here = next;
            sync(next);
            navigateFrame(frame, next.href);
        }
        Object.defineProperty(object, 'href', {
            get: function () { return here.href; },
            set: function (value) { go(value, 'push'); },
            enumerable: true,
            configurable: true
        });
        Object.defineProperty(object, 'hash', {
            get: function () { return hashValue; },
            set: function (value) {
                var text = String(value);
                if (text !== '' && text.charAt(0) !== '#')
                    text = '#' + text;
                var base = here.href.split('#')[0];
                if (base + text === here.href)
                    return;
                object.href = base + text;
            },
            enumerable: true,
            configurable: true
        });
        Object.defineProperty(object, 'search', {
            get: function () { return searchValue; },
            set: function (value) {
                var text = String(value);
                if (text !== '' && text.charAt(0) !== '?')
                    text = '?' + text;
                var url = null;
                try {
                    url = new globalThis.URL(here.href);
                    url.search = text;
                }
                catch (error) {
                    return;
                }
                go(url.href, 'push');
            },
            enumerable: true,
            configurable: true
        });
        Object.defineProperty(object, '__zipSetCommittedURL', {
            value: function (value) {
                var next = parseLocation(value, here.href);
                here = next;
                sync(next);
            },
            configurable: true
        });
        object.assign = function (value) { go(value, 'push'); };
        object.replace = function (value) { go(value, 'replace'); };
        object.reload = function () {
            var nav = window_.navigation;
            if (nav && typeof nav.reload === 'function') {
                nav.reload();
                return;
            }
            var entry = nav && nav.currentEntry;
            if (entry) {
                try {
                    frame.__zipReloadKey = entry.key;
                    frame.__zipReloadId = entry.id;
                }
                catch (error) { }
            }
            navigateFrame(frame, here.href, { mode: 'reload' });
        };
        object.toString = function () { return object.href; };
        window_.location = object;
        return object;
    }
    // A timer of a frame that left the document never runs: a browser discards
    // the timers of a detached frame, so a callback of its realm does nothing.
    function timerFor(name, window_) {
        var original = globalThis[name];
        if (name !== 'setTimeout' && name !== 'setInterval') {
            return original;
        }
        return function (handler) {
            var receiver = this && this.document ? this : window_;
            var rest = Array.prototype.slice.call(arguments);
            var blocked = false;
            if (typeof handler !== 'function') {
                var text = String(handler);
                if (receiver.document &&
                    typeof receiver.__zipCSPAllowEval === 'function' &&
                    receiver.__zipCSPAllowEval(receiver.document, text) === false) {
                    blocked = true;
                }
                handler = function () {
                    var runner = receiver.__zipEvalTrusted;
                    if (typeof runner === 'function')
                        runner.call(receiver, text);
                    else
                        (0, receiver.eval)(text);
                };
            }
            if (blocked)
                return 0;
            rest[0] = function () {
                var frame = window_.frameElement;
                if (frame !== null && frame !== undefined && frame.isConnected === false) {
                    return;
                }
                if (typeof handler === 'function') {
                    handler.apply(receiver, Array.prototype.slice.call(arguments));
                }
                else {
                    (0, receiver.eval)(String(handler));
                }
            };
            return original.apply(receiver, rest);
        };
    }
    // The URL of the document that asks for a frame or a subresource, even when
    // that document is a `srcdoc` or empty frame: such a document uses the
    // address of the page that embeds it.
    function upgradesInsecureRequests(document_) {
        if (!document_ || typeof document_ !== 'object')
            return false;
        if (document_.__zipUpgradeInsecureRequests === true)
            return true;
        if (typeof document_.querySelectorAll !== 'function')
            return false;
        var metas = document_.querySelectorAll('meta');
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
        return false;
    }
    function referrerPageUrl() {
        if (globalThis.__zipOpaqueOrigin === true)
            return '';
        var here = globalThis.location && globalThis.location.href;
        if (typeof here === 'string' && here !== '' && here !== 'about:blank' &&
            here !== 'about:srcdoc') {
            return here;
        }
        var realm = globalThis.__zipRealmDocumentUrl;
        if (typeof realm === 'string' && realm !== '' && realm !== 'about:blank' &&
            realm !== 'about:srcdoc') {
            return realm;
        }
        if (typeof document !== 'undefined' && typeof document.URL === 'string' &&
            document.URL !== '' && document.URL !== 'about:blank' &&
            document.URL !== 'about:srcdoc') {
            return document.URL;
        }
        try {
            if (globalThis.parent && globalThis.parent !== globalThis &&
                globalThis.parent.location) {
                var parentHere = globalThis.parent.location.href;
                if (typeof parentHere === 'string' && parentHere !== '' &&
                    parentHere !== 'about:blank' && parentHere !== 'about:srcdoc') {
                    return parentHere;
                }
            }
        }
        catch (error) { }
        if (typeof here === 'string' && here !== '')
            return here;
        return '';
    }
    // The referrer policy of a frame navigation: the policy of the element that
    // started a navigation to it, else the `referrerpolicy` attribute of the
    // frame, else the policy of the document that holds the frame.
    function frameRequestPolicy(frame) {
        var pending = null;
        try {
            pending = frame.__zipNavigationReferrerPolicy;
            delete frame.__zipNavigationReferrerPolicy;
        }
        catch (error) { }
        if (typeof pending === 'string' && pending !== '')
            return pending;
        if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
            return globalThis.__zipReferrerPolicyOf(frame);
        }
        return 'strict-origin-when-cross-origin';
    }
    // Reports whether a `javascript:` URL passes the inline script check of the
    // document that navigates. The hash and sample cover the whole URL text.
    function javascriptUrlAllowed(document_, element, urlText) {
        if (document_ === null || document_ === undefined)
            return true;
        if (typeof globalThis.__zipCSPAllowInline !== 'function')
            return true;
        try {
            return globalThis.__zipCSPAllowInline(document_, 'javascript', element, urlText, { element: element, sample: urlText }) !== false;
        }
        catch (error) {
            return true;
        }
    }
    // Parses the source into a document of the session store and opens the realm
    // of the frame over it. A frame owns one realm per document, as a browser
    // gives one realm per window, so its scripts, its globals and its node
    // wrappers belong to the frame and not to the page.
    function buildFrame(frame, source) {
        var url = source.slice(0, 4) === 'src:' ? source.slice(4) : '';
        var isSrcdoc = source.slice(0, 7) === 'srcdoc:';
        var isJavascript = source.slice(0, 4) === 'src:' && /^javascript:/i.test(url);
        var path = url.split('?')[0].split('#')[0];
        var loadUrl = url;
        if (url !== '' && url !== 'about:blank' &&
            !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
            var embedding = globalThis.document && globalThis.document.baseURI;
            if (typeof embedding === 'string' && embedding !== '') {
                try {
                    loadUrl = new globalThis.URL(url, embedding).href;
                }
                catch (error) { }
            }
        }
        var pageUrl = referrerPageUrl();
        try {
            if (typeof frame.__zipNavigationReferrerUrl === 'string' &&
                frame.__zipNavigationReferrerUrl !== '') {
                if (frame.__zipNavigationReferrerUrl !== 'about:blank' &&
                    frame.__zipNavigationReferrerUrl !== 'about:srcdoc') {
                    pageUrl = frame.__zipNavigationReferrerUrl;
                }
                delete frame.__zipNavigationReferrerUrl;
            }
        }
        catch (error) { }
        var frameSandbox = plainGet(frame, 'sandbox');
        if (frameSandbox !== null) {
            var sandboxTokens = String(frameSandbox).toLowerCase().split(/[\t\n\f\r ]+/);
            if (sandboxTokens.indexOf('allow-same-origin') === -1)
                pageUrl = '';
        }
        var originalLoadUrl = loadUrl;
        var frameMixedBlocked = false;
        var popupNavigation = frame.__zipPopupOpener !== undefined &&
            frame.__zipPopupOpener !== null;
        if (!popupNavigation && typeof globalThis.__zipMixedContentURL === 'function' &&
            loadUrl !== '' && loadUrl !== 'about:blank') {
            var mixedFrameUrl = globalThis.__zipMixedContentURL(loadUrl, 'frame', frame.ownerDocument || globalThis.document);
            if (mixedFrameUrl === null) {
                frameMixedBlocked = true;
            }
            else {
                loadUrl = mixedFrameUrl;
            }
        }
        else if (!popupNavigation && /^http:\/\//i.test(loadUrl) &&
            upgradesInsecureRequests(globalThis.document)) {
            loadUrl = 'https://' + loadUrl.slice(7);
        }
        var requestPolicy = frameRequestPolicy(frame);
        var referrer = '';
        if (loadUrl !== '' && loadUrl !== 'about:blank' && pageUrl !== '' &&
            typeof globalThis.__zipReferrerFor === 'function') {
            referrer = String(globalThis.__zipReferrerFor(pageUrl, requestPolicy, loadUrl));
        }
        var submission = SUBMISSIONS.get(frame);
        SUBMISSIONS.delete(frame);
        var parentCspDocument = frame.ownerDocument || globalThis.document;
        var parentRequiredCsp = '';
        if (parentCspDocument !== null && parentCspDocument !== undefined &&
            typeof parentCspDocument.__zipRequiredCSP === 'string') {
            parentRequiredCsp = parentCspDocument.__zipRequiredCSP;
        }
        var ownRequiredCsp = '';
        try {
            var ownAttr = typeof frame.getAttribute === 'function'
                ? frame.getAttribute('csp') : null;
            if (ownAttr !== null && ownAttr !== undefined) {
                ownRequiredCsp = validRequiredCsp(String(ownAttr));
            }
        }
        catch (error) {
            ownRequiredCsp = '';
        }
        var requiredCsp = combineRequiredCsp(parentRequiredCsp, ownRequiredCsp);
        var frameCspBlocked = false;
        var frameDirective = (frame.localName === 'object' || frame.localName === 'embed')
            ? 'object-src' : 'frame-src';
        if (source.slice(0, 4) === 'src:' && url !== '' && url !== 'about:blank' &&
            !isJavascript && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            parentCspDocument !== null && parentCspDocument !== undefined) {
            var blockedOriginal = globalThis.__zipCSPAllowFetch(parentCspDocument, frameDirective, originalLoadUrl, { effective: frameDirective, element: frame }) === false;
            if (originalLoadUrl !== loadUrl) {
                frameCspBlocked = globalThis.__zipCSPAllowFetch(parentCspDocument, frameDirective, loadUrl, { effective: frameDirective, element: frame,
                    blockedURI: originalLoadUrl }) === false;
            }
            else {
                frameCspBlocked = blockedOriginal;
            }
            if (frameCspBlocked) {
                try {
                    frame.__zipCspBlocked = true;
                }
                catch (error) { }
            }
        }
        if (frameMixedBlocked) {
            frameCspBlocked = true;
            try {
                frame.__zipMixedBlocked = true;
            }
            catch (error) { }
        }
        if (!frameCspBlocked && !isJavascript && !isSrcdoc &&
            (frame.localName === 'object' || frame.localName === 'embed') &&
            (url === '' || url === 'about:blank') &&
            typeof globalThis.__zipCSPAllowFetch === 'function' &&
            parentCspDocument !== null && parentCspDocument !== undefined &&
            globalThis.__zipCSPAllowFetch(parentCspDocument, 'object-src', url, { effective: 'object-src', element: frame }) === false) {
            frameCspBlocked = true;
            try {
                frame.__zipCspBlocked = true;
            }
            catch (error) { }
        }
        var content = !frameCspBlocked &&
            typeof globalThis.__zipLoadFrameResource === 'function' &&
            source.slice(0, 4) === 'src:' && url !== '' && url !== 'about:blank'
            ? (submission !== undefined && submission !== null
                ? globalThis.__zipLoadFrameResource(loadUrl, pageUrl, requestPolicy, 'POST', submission.contentType, submission.body, requiredCsp)
                : globalThis.__zipLoadFrameResource(loadUrl, pageUrl, requestPolicy, undefined, undefined, undefined, requiredCsp)) : null;
        var text;
        var finalUrl = '';
        var responseType = null;
        var responseCharset = null;
        var responsePolicy = null;
        var responseRefresh = null;
        var responseCsp = null;
        var responseCspReportOnly = null;
        var responseAllowCspFrom = null;
        var responseReportingEndpoints = null;
        var responseReportTo = null;
        var frameAncestorsBlocked = false;
        if (source.slice(0, 4) === 'src:' && /^blob:/i.test(url) &&
            typeof globalThis.__zipObjectUrl === 'function' &&
            typeof Blob !== 'undefined' && typeof Blob.__bytes === 'function') {
            var blob = globalThis.__zipObjectUrl(url);
            if (blob === undefined || blob === null) {
                return false;
            }
            var bytes = Blob.__bytes(blob);
            text = new globalThis.TextDecoder('utf-8').decode(bytes);
            finalUrl = url;
            responseType = typeof blob.type === 'string' && blob.type !== ''
                ? blob.type : 'text/html';
        }
        else if (frameCspBlocked) {
            text = '';
            responseType = 'text/html';
            finalUrl = url;
        }
        else if (content !== null && content !== undefined) {
            if (content.text === null || content.text === undefined) {
                return false;
            }
            text = String(content.text);
            finalUrl = typeof content.url === 'string' ? content.url : '';
            if (typeof content.referrerPolicy === 'string' &&
                content.referrerPolicy !== '') {
                responsePolicy = content.referrerPolicy;
            }
            if (typeof content.refresh === 'string' && content.refresh !== '') {
                responseRefresh = content.refresh;
            }
            if (typeof content.contentSecurityPolicy === 'string' &&
                content.contentSecurityPolicy !== '') {
                responseCsp = content.contentSecurityPolicy;
            }
            if (typeof content.contentSecurityPolicyReportOnly === 'string' &&
                content.contentSecurityPolicyReportOnly !== '') {
                responseCspReportOnly = content.contentSecurityPolicyReportOnly;
            }
            if (typeof content.allowCspFrom === 'string' &&
                content.allowCspFrom !== '') {
                responseAllowCspFrom = content.allowCspFrom;
            }
            if (typeof content.reportingEndpoints === 'string' &&
                content.reportingEndpoints !== '') {
                responseReportingEndpoints = content.reportingEndpoints;
            }
            if (typeof content.reportTo === 'string' &&
                content.reportTo !== '') {
                responseReportTo = content.reportTo;
            }
            if (typeof content.contentType === 'string') {
                responseCharset = typeof globalThis.__zipMimeCharset === 'function'
                    ? globalThis.__zipMimeCharset(content.contentType) : null;
                responseType = content.contentType.split(';')[0].trim().toLowerCase();
            }
            var redirectDirective = submission !== undefined && submission !== null
                ? 'form-action' : frameDirective;
            if (finalUrl !== '' && finalUrl !== loadUrl &&
                parentCspDocument !== null && parentCspDocument !== undefined &&
                typeof globalThis.__zipCSPAllowFetch === 'function' &&
                globalThis.__zipCSPAllowFetch(parentCspDocument, redirectDirective, finalUrl, { effective: redirectDirective, element: frame,
                    blockedURI: loadUrl }) === false) {
                frameCspBlocked = true;
                try {
                    frame.__zipCspBlocked = true;
                }
                catch (error) { }
            }
        }
        else if (source.slice(0, 4) === 'src:' && /^javascript:/i.test(url)) {
            // A `javascript:` URL replaces the frame document with the text of its
            // result, parsed as HTML in the realm of the page. The URL parser first
            // removes line breaks and encodes the characters that a URL carries.
            var code = url.slice(11);
            try {
                var hereHref = globalThis.location && globalThis.location.href;
                var parsedJavascript = new globalThis.URL(url, hereHref || undefined);
                if (parsedJavascript.protocol === 'javascript:') {
                    code = parsedJavascript.href.slice('javascript:'.length);
                }
            }
            catch (error) { }
            try {
                code = decodeURIComponent(code);
            }
            catch (error) { }
            var value = '';
            var javascriptOwner = frame.ownerDocument || globalThis.document;
            if (javascriptUrlAllowed(javascriptOwner, frame, url)) {
                try {
                    var trusted = globalThis.__zipEvalTrusted;
                    if (typeof trusted === 'function') {
                        value = String(trusted(code));
                    }
                    else {
                        value = String((0, eval)(code));
                    }
                }
                catch (error) { }
            }
            else {
                frame.__zipJavascriptBlocked = true;
            }
            text = value;
            responseType = 'text/html';
        }
        else {
            text = textOf(source);
            if (text === null) {
                return false;
            }
        }
        if (!frameCspBlocked && requiredCsp !== '' &&
            ((content !== null && content !== undefined) ||
                (source.slice(0, 4) === 'src:' && /^blob:/i.test(url)))) {
            var enforcementTexts = [];
            if (responseCsp !== null) {
                var rawPolicies = responseCsp.split('\n');
                for (var rawIndex = 0; rawIndex < rawPolicies.length; rawIndex++) {
                    if (rawPolicies[rawIndex].trim() !== '') {
                        enforcementTexts.push(rawPolicies[rawIndex]);
                    }
                }
            }
            var enforcementDecision = requiredCspEnforced(requiredCsp, enforcementTexts, originOfUrl(finalUrl || loadUrl), finalUrl || loadUrl, responseAllowCspFrom);
            if (!enforcementDecision.allowed) {
                frameCspBlocked = true;
                try {
                    frame.__zipCspBlocked = true;
                    frame.__zipCspOpaqueBlocked = true;
                }
                catch (error) { }
            }
            else if (enforcementDecision.applyRequired) {
                responseCsp = responseCsp === null || responseCsp === ''
                    ? requiredCsp : responseCsp + '\n' + requiredCsp;
            }
        }
        if (frameCspBlocked) {
            text = '';
            responseType = 'text/html';
            finalUrl = url;
            responseCsp = null;
            responseCspReportOnly = null;
            responseRefresh = null;
        }
        if (frame.__zipPopup !== true &&
            (responseCsp !== null || responseCspReportOnly !== null) &&
            typeof globalThis.__zipCSPFrameAncestorsAllowed === 'function') {
            var ancestors = [];
            var ancestorWindow = globalThis;
            var ancestorGuard = 0;
            while (ancestorWindow && ancestorGuard < 32) {
                ancestorGuard += 1;
                if (ancestorWindow.__zipOpaqueOrigin === true) {
                    ancestors.push('null');
                }
                else {
                    var ancestorUrl = '';
                    try {
                        ancestorUrl = ancestorWindow.location && ancestorWindow.location.href || '';
                    }
                    catch (error) { }
                    if (ancestorUrl === '') {
                        try {
                            ancestorUrl = ancestorWindow.__zipRealmDocumentUrl || '';
                        }
                        catch (error) { }
                    }
                    ancestors.push(ancestorUrl || 'null');
                }
                var parentWindow = null;
                try {
                    parentWindow = ancestorWindow.parent;
                }
                catch (error) {
                    parentWindow = null;
                }
                if (!parentWindow || parentWindow === ancestorWindow)
                    break;
                ancestorWindow = parentWindow;
            }
            if (ancestors.length > 0) {
                var reportAncestor = ancestors.length > 0 ? ancestors[0] : '';
                if (responseCsp !== null &&
                    !globalThis.__zipCSPFrameAncestorsAllowed(responseCsp, ancestors, finalUrl || loadUrl)) {
                    frameAncestorsBlocked = true;
                    try {
                        frame.__zipCspBlocked = true;
                    }
                    catch (error) { }
                    if (typeof globalThis.__zipCSPReportFrameAncestors === 'function') {
                        globalThis.__zipCSPReportFrameAncestors(responseCsp, 'enforce', finalUrl || loadUrl, reportAncestor, responseReportingEndpoints, responseReportTo);
                    }
                }
                if (responseCspReportOnly !== null &&
                    !globalThis.__zipCSPFrameAncestorsAllowed(responseCspReportOnly, ancestors, finalUrl || loadUrl) &&
                    typeof globalThis.__zipCSPReportFrameAncestors === 'function') {
                    globalThis.__zipCSPReportFrameAncestors(responseCspReportOnly, 'report-only', finalUrl || loadUrl, reportAncestor, responseReportingEndpoints, responseReportTo);
                }
            }
        }
        if (frameAncestorsBlocked) {
            return false;
        }
        var parsed = null;
        // A text/plain resource is a text document: its markup is text, not
        // elements. The text is escaped so the HTML parser builds one text node.
        if (responseType === 'text/plain') {
            var escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            parsed = globalThis.__zipParseHTML('<!doctype html><meta charset=utf-8><body>' + escaped + '</body>');
        }
        // An XML, SVG or XHTML resource is parsed as XML, like a browser does; a
        // source that the XML parser rejects falls back to HTML, which gives the
        // document a `body` that a test can still walk.
        var xmlType = responseType !== null &&
            /(^|\/)([a-z0-9.+-]*\+)?xml$/.test(responseType);
        var wantsXml = xmlType || /\.(xml|svg|xhtml)$/i.test(path);
        if (parsed === null && wantsXml) {
            parsed = globalThis.__zipParseXML(text);
            if ((parsed === null || parsed === undefined) &&
                typeof globalThis.__zipParseXMLError === 'function') {
                parsed = globalThis.__zipParseXMLError();
            }
        }
        if (parsed === null || parsed === undefined) {
            parsed = globalThis.__zipParseHTML(text);
        }
        if (parsed === null || parsed === undefined) {
            return false;
        }
        // The realm of the frame opens first, so the one wrapper of its document is
        // built in that realm. The page and the frame then read the same object,
        // and it carries the prototypes of the frame, as a browser gives one
        // wrapper per node whichever window reads it.
        var window_ = globalThis.__zipOpenFrameRealm(parsed.__node);
        if (window_ === undefined || window_ === null) {
            return false;
        }
        var firstBuild = frame.__zipBuiltOnce !== true;
        try {
            frame.__zipBuiltOnce = true;
        }
        catch (error) { }
        if (firstBuild && !isSrcdoc && (url === '' || url === 'about:blank')) {
            window_.__zipInitialAboutBlank = true;
        }
        if (responseType !== null && responseType !== 'application/xml') {
            window_.document.__zipContentType = responseType;
        }
        if (responseCharset !== null) {
            window_.document.__zipCharset = responseCharset;
        }
        var sandbox = plainGet(frame, 'sandbox');
        if (sandbox !== null) {
            var sandboxTokens = String(sandbox).toLowerCase().split(/[\t\n\f\r ]+/);
            if (sandboxTokens.indexOf('allow-same-origin') === -1) {
                window_.__zipOpaqueOrigin = true;
            }
        }
        if (frame.__zipCspOpaqueBlocked === true) {
            window_.__zipOpaqueOrigin = true;
            window_.__zipCspOpaqueBlocked = true;
        }
        var popupFrame = frame.__zipPopup === true ||
            (frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null);
        Object.defineProperty(window_, 'parent', {
            value: popupFrame ? window_ : globalThis,
            writable: true, configurable: true
        });
        Object.defineProperty(window_, 'top', {
            value: popupFrame ? window_ : (globalThis.top || globalThis),
            writable: true, configurable: true
        });
        window_.frameElement = frame;
        for (var index = 0; index < TIMERS.length; index++) {
            var name = TIMERS[index];
            if (typeof globalThis[name] === 'function' && typeof window_[name] !== 'function') {
                window_[name] = timerFor(name, window_);
            }
        }
        if (typeof window_.requestAnimationFrame !== 'function') {
            window_.requestAnimationFrame = function (callback) {
                var frameWindow = window_;
                var run = function (time) {
                    try {
                        if (typeof globalThis.__zipProcessAutofocus === 'function') {
                            globalThis.__zipProcessAutofocus(frameWindow.document);
                        }
                    }
                    catch (error) { }
                    if (typeof callback === 'function')
                        callback.call(frameWindow, time);
                };
                if (typeof globalThis.requestAnimationFrame === 'function') {
                    return globalThis.requestAnimationFrame(run);
                }
                if (typeof setTimeout === 'function') {
                    return setTimeout(function () { run(Date.now()); }, 0);
                }
                run(Date.now());
                return 0;
            };
            window_.cancelAnimationFrame = function (id) {
                if (typeof globalThis.cancelAnimationFrame === 'function') {
                    globalThis.cancelAnimationFrame(id);
                }
            };
        }
        // A frame document has a URL of its own, and the cookie jar reads that
        // path, not the path of the page that holds the frame.
        if (url !== '' && !isJavascript) {
            try {
                var here = globalThis.location && globalThis.location.href;
                var target = finalUrl !== '' ? finalUrl : url;
                var hashAt = url.indexOf('#');
                var resolved = typeof here === 'string' && here !== ''
                    ? new globalThis.URL(target, here)
                    : new globalThis.URL(target);
                if (resolved.hash === '' && hashAt >= 0) {
                    resolved.hash = url.slice(hashAt);
                }
                window_.__zipRealmDocumentUrl = resolved.href;
                // A frame window reads the address of its own document, so a form
                // submission that navigates the frame shows its query there.
                installLocation(window_, frame, resolved, resolved.href);
            }
            catch (error) { }
        }
        else if (isSrcdoc) {
            window_.__zipRealmDocumentUrl = 'about:srcdoc';
            installLocation(window_, frame, parseLocation('about:srcdoc', 'about:srcdoc'), 'about:srcdoc');
        }
        else {
            if (isJavascript)
                window_.__zipInitialJavascriptUrl = true;
            // A frame with no source has the initial empty document, whose address
            // is `about:blank`, not the address of the page that holds it. The
            // window of the empty frame keeps the location of its page, because a
            // case that waits for a load skips `about:blank` and would never see the
            // load of its form submission.
            window_.__zipRealmDocumentUrl = 'about:blank';
            var pageHref = globalThis.location && globalThis.location.href;
            if (frame.__zipPopup === true) {
                installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
            }
            else if (typeof pageHref === 'string' && pageHref !== '') {
                installLocation(window_, frame, parseLocation(pageHref, pageHref), pageHref);
            }
            else {
                installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
            }
        }
        var document_ = window_.document;
        if (typeof text === 'string') {
            document_.__zipSourceHTML = text;
        }
        if (url !== '' && url !== 'about:blank' && !isJavascript &&
            source.slice(0, 4) === 'src:') {
            document_.__zipReferrerPolicy = responsePolicy === null ? '' : responsePolicy;
        }
        else {
            var parentDocument = frame.ownerDocument || globalThis.document;
            var inheritedPolicy = parentDocument &&
                typeof parentDocument.__zipReferrerPolicy === 'string'
                ? parentDocument.__zipReferrerPolicy : '';
            var entryPolicy = null;
            try {
                if (frame.__zipNavigationEntryPolicy !== undefined) {
                    entryPolicy = String(frame.__zipNavigationEntryPolicy);
                    delete frame.__zipNavigationEntryPolicy;
                }
            }
            catch (error) { }
            var popupPolicy = frame.__zipPopup === true &&
                typeof frame.__zipPopupPolicy === 'string' && frame.__zipPopupPolicy !== ''
                ? frame.__zipPopupPolicy : null;
            document_.__zipReferrerPolicy =
                popupPolicy !== null ? popupPolicy
                    : entryPolicy !== null ? entryPolicy : inheritedPolicy;
        }
        document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
        if (typeof window_.__zipNavigationReset === 'function') {
            window_.__zipNavigationReset(1);
        }
        if (typeof window_.__zipHistoryReset === 'function') {
            window_.__zipHistoryReset(1);
        }
        var transfer = frame.__zipNavigationTransfer;
        var performanceType = 'navigate';
        if (transfer !== undefined && transfer !== null) {
            if (transfer.mode === 'reload')
                performanceType = 'reload';
            else if (transfer.mode === 'traverse')
                performanceType = 'back_forward';
        }
        if (typeof window_.performance !== 'object' || window_.performance === null) {
            Object.defineProperty(window_, 'performance', {
                value: {
                    now: function () { return Date.now(); },
                    mark: function () { },
                    measure: function () { },
                    getEntries: function () { return []; },
                    getEntriesByName: function () { return []; },
                    getEntriesByType: function (type) {
                        if (type === 'navigation') {
                            return [{
                                    name: window_.__zipRealmDocumentUrl || '',
                                    entryType: 'navigation',
                                    type: performanceType
                                }];
                        }
                        return [];
                    }
                },
                writable: true,
                configurable: true
            });
        }
        if (transfer !== undefined && transfer !== null &&
            typeof window_.__zipNavigationImport === 'function') {
            var importUrl = finalUrl !== '' ? finalUrl : url;
            if (importUrl === '')
                importUrl = window_.__zipRealmDocumentUrl || 'about:blank';
            window_.__zipNavigationImport(transfer, importUrl, transfer.mode || 'push', transfer.targetIndex);
            try {
                delete frame.__zipNavigationTransfer;
            }
            catch (error) { }
        }
        // A document that a browsing context loads accepts declarative shadow roots
        // in its parser, and in `document.write` of later markup.
        document_.__zipAllowDeclarativeShadowRoots = true;
        document_.__zipRequiredCSP = requiredCsp;
        // An empty frame document and a `srcdoc` document inherit the base URL of
        // the page that holds them; their own URL is `about:blank`.
        if (url === '' || url === 'about:blank' || isSrcdoc || isJavascript) {
            var embeddingBase = globalThis.document && globalThis.document.baseURI;
            if (typeof embeddingBase === 'string') {
                document_.__zipBaseURL = embeddingBase;
                document_.__zipFallbackBaseURL = embeddingBase;
            }
        }
        // `document.referrer` is the referrer computed for the request that loaded
        // this document, with the policy of the loading document and the override
        // of the element that started the load. A frame that answers with its own
        // `Referrer-Policy` field uses it; an empty or `srcdoc` frame inherits the
        // policy of the document that holds it.
        if (url === '' || url === 'about:blank') {
            // An initial empty document and a `srcdoc` document take the address of
            // the document that embeds them as their referrer, unredacted, as the
            // standard says for a local scheme. A popup whose opener has already
            // navigated to `about:` has no URL to inherit.
            referrer = referrerPageUrl();
            if (frame.__zipPopup === true && referrer.indexOf('about:') === 0) {
                referrer = '';
            }
            if (frame.__zipPopup === true && typeof frame.__zipPopupReferrer === 'string') {
                referrer = frame.__zipPopupReferrer;
            }
        }
        else if (content !== null && content !== undefined && pageUrl !== '' &&
            typeof globalThis.__zipReferrerFor === 'function') {
            // Each hop of a redirect chain strips the referrer of the hop before,
            // as the network layer does, so `document.referrer` and the sent
            // `Referer` field agree.
            var hopList = typeof content.urlList === 'string' && content.urlList !== ''
                ? content.urlList.split('\n') : [finalUrl !== '' ? finalUrl : loadUrl];
            var currentReferrer = pageUrl;
            for (var hopIndex = 0; hopIndex < hopList.length; hopIndex++) {
                if (hopList[hopIndex] === '')
                    continue;
                currentReferrer = String(globalThis.__zipReferrerFor(currentReferrer, requestPolicy, hopList[hopIndex]) || '');
                if (currentReferrer === '')
                    break;
            }
            referrer = currentReferrer;
        }
        document_.__zipReferrer = typeof referrer === 'string' ? referrer : '';
        if (responseReportingEndpoints !== null) {
            document_.__zipReportingEndpoints = responseReportingEndpoints;
        }
        if (responseReportTo !== null) {
            document_.__zipReportTo = responseReportTo;
        }
        var secureParentDoc = frame.ownerDocument || globalThis.document;
        var secureInherit = isSrcdoc || url === '' || url === 'about:blank' ||
            /^blob:/i.test(url) || /^data:/i.test(url) || isJavascript;
        if (typeof window_.__zipSecureContextFromUrl === 'function') {
            if (secureInherit) {
                document_.__zipSecureContext = typeof window_.__zipSecureContextOf === 'function'
                    ? window_.__zipSecureContextOf(secureParentDoc) === true : true;
            }
            else {
                document_.__zipSecureContext =
                    window_.__zipSecureContextFromUrl(finalUrl !== '' ? finalUrl : url) === true;
            }
        }
        if (typeof window_.__zipCSPAddPolicy === 'function') {
            var policyParent = frame.ownerDocument || globalThis.document;
            var inherit = isSrcdoc || url === '' || url === 'about:blank' ||
                /^blob:/i.test(url) || /^data:/i.test(url) || isJavascript;
            if (inherit && typeof window_.__zipCSPInherit === 'function') {
                window_.__zipCSPInherit(policyParent, document_);
            }
            if (responseCsp !== null) {
                var enforceList = responseCsp.split('\n');
                for (var cspIndex = 0; cspIndex < enforceList.length; cspIndex++) {
                    if (enforceList[cspIndex] !== '') {
                        window_.__zipCSPAddPolicy(document_, enforceList[cspIndex], 'enforce', 'header');
                    }
                }
            }
            if (responseCspReportOnly !== null) {
                var reportList = responseCspReportOnly.split('\n');
                for (var reportIndex = 0; reportIndex < reportList.length; reportIndex++) {
                    if (reportList[reportIndex] !== '') {
                        window_.__zipCSPAddPolicy(document_, reportList[reportIndex], 'report-only', 'header');
                    }
                }
            }
        }
        if (typeof globalThis.__zipProcessDocumentMetas === 'function') {
            globalThis.__zipProcessDocumentMetas(document_);
        }
        document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
        if (typeof window_.__zipProcessDocumentStylesheets === 'function') {
            window_.__zipProcessDocumentStylesheets(document_);
        }
        if (responseRefresh !== null) {
            document_.__zipRefreshHeader = responseRefresh;
        }
        if (document_.__zipCompatMode === undefined) {
            document_.__zipCompatMode =
                document_.doctype === null ? 'BackCompat' : 'CSS1Compat';
        }
        FRAMES_OF.set(document_, frame);
        var frameName = plainGet(frame, 'name');
        frameName = frameName === null ? '' : String(frameName);
        Object.defineProperty(window_, 'name', {
            get: function () { return frameName; },
            set: function (value) { frameName = String(value); },
            enumerable: true,
            configurable: true
        });
        // `opener` is an own accessor on a frame window: it answers null, and the
        // first write replaces it with a data property, as a `WindowProxy` does.
        // The setter writes to the window itself, not to its `this`: a page saves
        // the accessor and calls it, as the WPT case does.
        var openerWindow = window_;
        var popupOpener = frame.__zipPopupOpener;
        var initialOpener = popupOpener === undefined ? null : popupOpener;
        Object.defineProperty(window_, 'opener', {
            get: function () { return initialOpener; },
            set: function (value) {
                Object.defineProperty(openerWindow, 'opener', {
                    value: value, writable: true, enumerable: true, configurable: true
                });
            },
            enumerable: true,
            configurable: true
        });
        window_.__zipFrameActive = true;
        WINDOWS.set(frame, window_);
        DOCUMENTS.set(frame, document_);
        ROOTS.set(frame, parsed.__node);
        if (typeof frame.__zipReloadKey === 'string' &&
            typeof window_.__zipNavigationReuse === 'function') {
            window_.__zipNavigationReuse(frame.__zipReloadKey, frame.__zipReloadId);
        }
        if (typeof window_.__zipNavigationReuse === 'function' &&
            transfer !== undefined && transfer !== null &&
            transfer.mode === 'reload') {
            var currentEntry = window_.navigation && window_.navigation.currentEntry;
            if (currentEntry) {
                window_.__zipNavigationReuse(currentEntry.key, currentEntry.id);
            }
        }
        try {
            delete frame.__zipReloadKey;
            delete frame.__zipReloadId;
        }
        catch (error) { }
        var historyMode = 'push';
        var historyTargetIndex = -1;
        if (transfer !== undefined && transfer !== null) {
            if (typeof transfer.mode === 'string' && transfer.mode !== '') {
                historyMode = transfer.mode;
            }
            if (typeof transfer.targetIndex === 'number') {
                historyTargetIndex = transfer.targetIndex;
            }
        }
        recordFrameHistory(frame, window_, document_, parsed.__node, source, historyMode, historyTargetIndex);
        runScripts(frame);
        // Child frames belong to the realm of this document, so their parent and
        // event source are this frame, not the page that built the outer frame.
        if (typeof window_.__zipPrimeFrames === 'function') {
            window_.__zipPrimeFrames(document_);
        }
        else {
            primeFrames(document_);
        }
        window_.__zipDocumentLoaded = true;
        return true;
    }
    function reset(frame, source) {
        firePendingUnload(frame, true);
        var oldWindow = WINDOWS.get(frame);
        if (oldWindow !== null && oldWindow !== undefined) {
            if (typeof oldWindow.__zipNavigationExport === 'function' &&
                (frame.__zipNavigationTransfer === undefined ||
                    frame.__zipNavigationTransfer === null)) {
                try {
                    var transfer = oldWindow.__zipNavigationExport();
                    transfer.mode = source.slice(0, 4) === 'src:' &&
                        /^javascript:/i.test(source.slice(4)) ? 'javascript' : 'push';
                    frame.__zipNavigationTransfer = transfer;
                }
                catch (error) { }
            }
            oldWindow.__zipFrameActive = false;
            if (typeof oldWindow.__zipNavigationMarkCrossDocument === 'function') {
                oldWindow.__zipNavigationMarkCrossDocument();
            }
            if (typeof oldWindow.__zipNavigationDetach === 'function') {
                oldWindow.__zipNavigationDetach(true);
            }
        }
        SOURCES.set(frame, source);
        DOCUMENTS.delete(frame);
        WINDOWS.delete(frame);
        ROOTS.delete(frame);
        FIRED.delete(frame);
    }
    // A frame that reads no resource has its document at once: a frame with no
    // `src`, an empty one, `about:blank` or a `srcdoc`. Any other frame waits for
    // its load.
    function immediate(frame) {
        if (lazyDeferred(frame)) {
            return false;
        }
        if (plainGet(frame, 'srcdoc') !== null) {
            return true;
        }
        // A host that gave a loader has the resource at once, so the frame builds
        // its document when the page reads it. A host without one navigates the
        // frame, and the document arrives with the load.
        if (typeof globalThis.__zipHasFrameLoader === 'function' &&
            globalThis.__zipHasFrameLoader()) {
            return true;
        }
        var src = plainGet(frame, 'src');
        return src === null || src === '' || src === 'about:blank';
    }
    // The document a frame already has. It never builds one, so a frame that is
    // still loading reports null. Drops the old content when the frame reached
    // another source, as a navigation would.
    function built(frame) {
        var source = sourceOf(frame);
        if (SOURCES.get(frame) !== source) {
            reset(frame, source);
        }
        var document_ = DOCUMENTS.get(frame);
        return document_ === undefined ? null : document_;
    }
    // Drops the old content when the frame reaches another source, as a
    // navigation would.
    function documentOf(frame) {
        var source = sourceOf(frame);
        if (SOURCES.get(frame) !== source) {
            reset(frame, source);
        }
        if (DOCUMENTS.get(frame) === undefined && !buildFrame(frame, source)) {
            return null;
        }
        var document_ = DOCUMENTS.get(frame);
        return document_ === undefined ? null : document_;
    }
    // Runs the scripts of a frame document once, in tree order, in the realm of
    // its frame, as the parser of a browser does. A script that throws leaves no
    // trace here: a browser reports the error and loads the document.
    function runScripts(frame) {
        var document_ = DOCUMENTS.get(frame);
        var root = ROOTS.get(frame);
        if (document_ === undefined || root === undefined) {
            return;
        }
        if (typeof document_.querySelectorAll !== 'function') {
            return;
        }
        var scripts = document_.querySelectorAll('script');
        var modules = [];
        for (var index = 0; index < scripts.length; index++) {
            var script = scripts[index];
            if (script.isConnected !== true)
                continue;
            if (SCRIPTED_SCRIPTS.has(script))
                continue;
            var type = plainGet(script, 'type');
            var isModule = type !== null && String(type).trim().toLowerCase() === 'module';
            if (type !== null && type !== '' && !isModule && !/java|ecma/i.test(type)) {
                continue;
            }
            if (isModule) {
                modules.push(script);
                continue;
            }
            var source = plainGet(script, 'src');
            var text;
            var scriptWindow = WINDOWS.get(frame);
            script.__zipParserInserted = true;
            if (source === null) {
                text = script.textContent;
                if (scriptWindow &&
                    typeof scriptWindow.__zipCSPAllowScript === 'function' &&
                    scriptWindow.__zipCSPAllowScript(script, null, text) === false) {
                    SCRIPTED_SCRIPTS.add(script);
                    continue;
                }
            }
            else {
                var resolvedSource = source;
                try {
                    var base = document_.baseURI;
                    if (typeof base === 'string' && base !== '') {
                        resolvedSource = new globalThis.URL(source, base).href;
                    }
                }
                catch (error) { }
                if (scriptWindow &&
                    typeof scriptWindow.__zipCSPAllowScript === 'function' &&
                    scriptWindow.__zipCSPAllowScript(script, resolvedSource, null) === false) {
                    SCRIPTED_SCRIPTS.add(script);
                    continue;
                }
                var framePage = referrerPageUrl();
                var framePolicy = typeof globalThis.__zipReferrerPolicyOf === 'function'
                    ? globalThis.__zipReferrerPolicyOf(document_) : 'strict-origin-when-cross-origin';
                text = globalThis.__zipLoadFrameScriptSource(resolvedSource, framePage, framePolicy);
            }
            if (typeof text !== 'string' || text.replace(/\s/g, '') === '') {
                continue;
            }
            if (source === null && scriptWindow &&
                typeof scriptWindow.__zipCSPInlinePosition === 'function') {
                var framePosition = scriptWindow.__zipCSPInlinePosition(document_, text);
                if (framePosition && framePosition.lineNumber) {
                    document_.__zipCurrentScriptPosition = framePosition;
                }
            }
            SCRIPTED_SCRIPTS.add(script);
            globalThis.__zipEvalInFrame(root, text);
        }
        for (var moduleIndex = 0; moduleIndex < modules.length; moduleIndex++) {
            var moduleScript = modules[moduleIndex];
            if (moduleScript.isConnected !== true)
                continue;
            if (SCRIPTED_SCRIPTS.has(moduleScript))
                continue;
            var moduleSource = plainGet(moduleScript, 'src');
            var moduleText;
            var moduleWindow = WINDOWS.get(frame);
            var moduleBase = document_.baseURI;
            if (typeof moduleBase !== 'string' || moduleBase === '') {
                moduleBase = moduleWindow && typeof moduleWindow.__zipRealmDocumentUrl === 'string'
                    ? moduleWindow.__zipRealmDocumentUrl : '';
            }
            var modulePage = referrerPageUrl();
            var modulePolicy = typeof globalThis.__zipReferrerPolicyOf === 'function'
                ? globalThis.__zipReferrerPolicyOf(document_) : 'strict-origin-when-cross-origin';
            if (moduleSource === null) {
                moduleText = moduleScript.textContent;
                if (moduleWindow &&
                    typeof moduleWindow.__zipCSPAllowScript === 'function' &&
                    moduleWindow.__zipCSPAllowScript(moduleScript, null, moduleText) === false) {
                    SCRIPTED_SCRIPTS.add(moduleScript);
                    continue;
                }
            }
            else {
                var resolvedModule = moduleSource;
                try {
                    if (typeof moduleBase === 'string' && moduleBase !== '') {
                        resolvedModule = new globalThis.URL(moduleSource, moduleBase).href;
                    }
                }
                catch (error) { }
                if (moduleWindow &&
                    typeof moduleWindow.__zipCSPAllowScript === 'function' &&
                    moduleWindow.__zipCSPAllowScript(moduleScript, resolvedModule, null) === false) {
                    SCRIPTED_SCRIPTS.add(moduleScript);
                    continue;
                }
                moduleBase = resolvedModule;
                moduleText = globalThis.__zipLoadFrameScriptSource(resolvedModule, modulePage, modulePolicy);
            }
            if (typeof moduleText !== 'string' || moduleText.replace(/\s/g, '') === '') {
                continue;
            }
            SCRIPTED_SCRIPTS.add(moduleScript);
            globalThis.__zipEvalModuleInFrame(root, moduleText, moduleBase, modulePage, modulePolicy);
        }
    }
    // Runs the scripts that a `document.write` added to a frame document. The
    // frame module of the page owns the frame table, so a frame realm forwards
    // the request to its parent.
    globalThis.__zipRunDocumentScripts = function (document_) {
        var frame = FRAMES_OF.get(document_);
        if (frame === undefined && globalThis.parent &&
            globalThis.parent !== globalThis &&
            typeof globalThis.parent.__zipRunDocumentScripts === 'function') {
            return globalThis.parent.__zipRunDocumentScripts(document_);
        }
        if (frame !== undefined)
            runScripts(frame);
    };
    // The window of a frame is the global object of its own realm, so its
    // `document`, its prototypes and its event target belong to the frame.
    function windowOf(frame) {
        if (built(frame) === null) {
            return null;
        }
        var window_ = WINDOWS.get(frame);
        return window_ === undefined ? null : window_;
    }
    function fire(frame, source) {
        // The load of a frame builds its document, so a handler that runs now
        // already reads it. A source the host does not have builds none, and the
        // frame stays empty.
        documentOf(frame);
        if (frame.__zipJavascriptBlocked === true) {
            delete frame.__zipJavascriptBlocked;
            return;
        }
        if (frame.__zipCspBlocked === true) {
            delete frame.__zipCspBlocked;
            // A frame blocked by CSP loads an empty document and still fires
            // `load`, so a page cannot tell it apart from a normal empty frame.
        }
        // The window of a frame is built with its own realm and its classes. A
        // frame that nobody reads, such as a clone of a page in a test, must not
        // pay for that: only an existing window hears its `load`.
        var window_ = WINDOWS.get(frame);
        if (window_ !== undefined && window_ !== null) {
            window_.__zipDocumentLoaded = true;
        }
        var event = new Event('load');
        // A handler that runs here can set the source of another frame. `load` is a
        // task in a browser, so that second frame waits for this one to finish.
        FIRING += 1;
        try {
            var frameDocument = DOCUMENTS.get(frame);
            if (frameDocument !== undefined && frameDocument !== null &&
                window_ !== undefined && window_ !== null) {
                frameDocument.__zipReadyState = 'interactive';
                frameDocument.dispatchEvent(new window_.Event('readystatechange'));
                frameDocument.dispatchEvent(new window_.Event('DOMContentLoaded'));
                frameDocument.__zipReadyState = 'complete';
                frameDocument.dispatchEvent(new window_.Event('readystatechange'));
            }
            frame.dispatchEvent(event);
            var handler = frame.onload;
            if (typeof handler === 'function') {
                var invokeHandler = globalThis.__zipInvokeEventHandler;
                if (typeof invokeHandler === 'function') {
                    invokeHandler(handler, frame, event);
                }
                else {
                    handler.call(frame, event);
                }
            }
            var finishWindowLoad = function () {
                if (window_ !== undefined) {
                    // The event belongs to the realm of the frame, so its event target
                    // knows it.
                    window_.dispatchEvent(new window_.Event('load'));
                }
                if (window_ !== undefined && typeof window_.onload === 'function') {
                    var frameLoad = new window_.Event('load');
                    var invokeWindowHandler = globalThis.__zipInvokeEventHandler;
                    if (typeof invokeWindowHandler === 'function') {
                        invokeWindowHandler(window_.onload, window_, frameLoad);
                    }
                    else {
                        window_.onload.call(window_, frameLoad);
                    }
                }
                if (window_ !== undefined && window_ !== null) {
                    window_.dispatchEvent(new window_.Event('pageshow'));
                }
                scheduleMetaRefresh(frame, window_);
            };
            var pendingImages = function () {
                if (frameDocument === undefined || frameDocument === null ||
                    typeof frameDocument.querySelectorAll !== 'function') {
                    return false;
                }
                var check = window_ !== undefined && window_ !== null &&
                    typeof window_.__zipImageComplete === 'function'
                    ? window_.__zipImageComplete
                    : (typeof globalThis.__zipImageComplete === 'function'
                        ? globalThis.__zipImageComplete : null);
                if (check === null)
                    return false;
                var images = frameDocument.querySelectorAll('img');
                for (var index = 0; index < images.length; index++) {
                    try {
                        if (check.call(window_ || globalThis, images[index]) === false) {
                            return true;
                        }
                    }
                    catch (error) { }
                }
                return false;
            };
            if (pendingImages() && typeof setTimeout === 'function') {
                var attempts = 0;
                var waitForImages = function () {
                    attempts += 1;
                    if (attempts < 20 && pendingImages()) {
                        setTimeout(waitForImages, 0);
                        return;
                    }
                    finishWindowLoad();
                };
                setTimeout(waitForImages, 0);
            }
            else {
                finishWindowLoad();
            }
        }
        finally {
            FIRING -= 1;
        }
    }
    function parseRefresh(text) {
        var match = /^(\d+(?:\.\d+)?)\s*(?:[;,]\s*url\s*=\s*(.*))?$/i.exec(String(text).trim());
        if (match === null)
            return null;
        var target = match[2] === undefined ? '' : match[2].trim();
        if (target.length >= 2 &&
            ((target.charAt(0) === '"' && target.charAt(target.length - 1) === '"') ||
                (target.charAt(0) === "'" && target.charAt(target.length - 1) === "'"))) {
            target = target.slice(1, -1);
        }
        var delay = Math.round(Number(match[1]) * 1000);
        if (!(delay >= 0))
            delay = 0;
        return { delay: delay, target: target };
    }
    // A refresh reloads the frame at its target, or reloads it in place when the
    // target is empty. The request uses the refreshing document as referrer and
    // its referrer policy.
    function scheduleRefresh(frame, window_, document_, parsed) {
        if (parsed === null)
            return;
        var delay = parsed.delay;
        var target = parsed.target;
        var reloadWindow = window_;
        var refresh = function () {
            try {
                if (frame.isConnected === false)
                    return;
                if (target === '') {
                    if (reloadWindow.navigation &&
                        typeof reloadWindow.navigation.reload === 'function') {
                        reloadWindow.navigation.reload();
                    }
                    return;
                }
                var docUrl = '';
                try {
                    if (document_ && typeof document_.URL === 'string' &&
                        document_.URL !== '' && document_.URL !== 'about:blank' &&
                        document_.URL !== 'about:srcdoc') {
                        docUrl = document_.URL;
                    }
                }
                catch (error) { }
                if (docUrl === '')
                    docUrl = referrerPageUrl();
                var resolved = target;
                try {
                    resolved = new globalThis.URL(target, docUrl || undefined).href;
                }
                catch (error) { }
                var policy = typeof globalThis.__zipReferrerPolicyOf === 'function'
                    ? globalThis.__zipReferrerPolicyOf(document_)
                    : 'strict-origin-when-cross-origin';
                navigateFrame(frame, resolved, {
                    mode: 'replace',
                    referrerUrl: docUrl,
                    referrerPolicy: policy
                });
            }
            catch (error) { }
        };
        if (typeof setTimeout === 'function') {
            setTimeout(refresh, delay);
        }
        else {
            refresh();
        }
    }
    // A meta refresh or a `Refresh` response header navigates the frame after
    // its delay.
    function scheduleMetaRefresh(frame, window_) {
        if (window_ === undefined || window_ === null)
            return;
        var document_ = DOCUMENTS.get(frame);
        if (document_ === undefined || document_ === null)
            return;
        try {
            if (typeof document_.__zipRefreshHeader === 'string') {
                var headerRefresh = document_.__zipRefreshHeader;
                delete document_.__zipRefreshHeader;
                scheduleRefresh(frame, window_, document_, parseRefresh(headerRefresh));
                return;
            }
        }
        catch (error) { }
        if (typeof document_.querySelectorAll !== 'function')
            return;
        var metas = null;
        try {
            metas = document_.querySelectorAll('meta[http-equiv]');
        }
        catch (error) {
            return;
        }
        for (var index = 0; index < metas.length; index++) {
            var meta = metas[index];
            var equiv = null;
            var content = null;
            try {
                equiv = meta.getAttribute('http-equiv');
                content = meta.getAttribute('content');
            }
            catch (error) {
                continue;
            }
            if (equiv === null || String(equiv).trim().toLowerCase() !== 'refresh') {
                continue;
            }
            if (content === null)
                continue;
            var parsed = parseRefresh(content);
            if (parsed === null)
                continue;
            scheduleRefresh(frame, window_, document_, parsed);
            return;
        }
    }
    // One `load` per source. A handler that already exists runs at once; without
    // one the event waits for a microtask, so a handler that the test sets right
    // after the insertion still sees it. A frame that leaves the document before
    // the microtask fires nothing, and fires when it comes back.
    // The number of `load` handlers that are running now.
    var FIRING = 0;
    function schedule(frame) {
        if (SRCDOC_BLOCKED.has(frame)) {
            SRCDOC_BLOCKED.delete(frame);
            return;
        }
        INSERTING.delete(frame);
        var moved = MOVED.delete(frame);
        if (moved) {
            // A frame that moved to another place in the document reloads, so its
            // old document and its old load are gone.
            var oldWindow = WINDOWS.get(frame);
            if (oldWindow !== undefined && oldWindow !== null) {
                oldWindow.__zipFrameActive = false;
            }
            DOCUMENTS.delete(frame);
            WINDOWS.delete(frame);
            ROOTS.delete(frame);
            FIRED.delete(frame);
            PENDING.delete(frame);
            SOURCES.delete(frame);
        }
        var navigating = NAVIGATING.has(frame);
        var source = sourceOf(frame);
        if (frame.__zipForceReload === true) {
            try {
                delete frame.__zipForceReload;
            }
            catch (error) { }
            SOURCES.delete(frame);
            FIRED.delete(frame);
            PENDING.delete(frame);
        }
        if (lazyDeferred(frame)) {
            return;
        }
        if (PENDING.get(frame) === source || FIRED.get(frame) === source) {
            return;
        }
        if (!frame.isConnected) {
            return;
        }
        PENDING.set(frame, source);
        var later = navigating && typeof setTimeout === 'function'
            ? function (callback) { setTimeout(callback, 0); }
            : function (callback) { Promise.resolve().then(callback); };
        later(function () {
            PENDING.delete(frame);
            NAVIGATING.delete(frame);
            if (!frame.isConnected) {
                return;
            }
            if (sourceOf(frame) !== source || FIRED.get(frame) === source) {
                return;
            }
            if (SOURCES.get(frame) !== source) {
                reset(frame, source);
            }
            FIRED.set(frame, source);
            fire(frame, source);
        });
    }
    function primeFrames(root) {
        if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
            return;
        }
        var frames = root.querySelectorAll('iframe,frame,object,embed');
        for (var index = 0; index < frames.length; index++) {
            var frame = frames[index];
            if (frame === null || frame === undefined || typeof frame !== 'object' ||
                frame.nodeType !== 1 || !isFrame(frame)) {
                continue;
            }
            schedule(frame);
        }
    }
    // Schedules the frames that the parsed document already holds. The harness
    // calls this once the page scripts have run, as a browser starts a parsed
    // frame during parsing and delivers its load later.
    globalThis.__zipPrimeFrames = function (root) {
        primeFrames(root);
    };
    // Tells every frame realm to recheck whether its embedder still renders it.
    // A style write in the page can hide an iframe or one of its ancestors, and
    // AudioContexts that the media-playback-while-not-visible policy covers
    // interrupt or resume when that happens.
    globalThis.__zipNotifyFrameVisibilityChange = function () {
        function visit(window_) {
            if (window_ === null || window_ === undefined || typeof window_ !== 'object') {
                return;
            }
            try {
                if (typeof window_.__zipSyncAudioVisibility === 'function') {
                    window_.__zipSyncAudioVisibility();
                }
            }
            catch (error) { }
            var document_ = null;
            try {
                document_ = window_.document;
            }
            catch (error) { }
            if (document_ === null || document_ === undefined ||
                typeof document_.querySelectorAll !== 'function') {
                return;
            }
            var frames = document_.querySelectorAll('iframe,frame,object,embed');
            for (var index = 0; index < frames.length; index++) {
                var child = null;
                try {
                    child = frames[index].contentWindow;
                }
                catch (error) { }
                if (child !== null && child !== undefined && child !== window_) {
                    visit(child);
                }
            }
        }
        visit(globalThis);
    };
    // True for a frame element: an `iframe`, an obsolete `frame`, and the
    // embedded browsing contexts of `object` and `embed`.
    function isFrame(frame) {
        var tag = frame.localName;
        return tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed';
    }
    // Runs the insertion steps of one frame, in the order of the tree write.
    globalThis.__zipFrameInsert = function (frame) {
        if (frame === null || frame === undefined || typeof frame !== 'object' ||
            frame.nodeType !== 1 || !isFrame(frame)) {
            return;
        }
        schedule(frame);
    };
    // Runs the unload events of the frames a tree write removes from the
    // document. The write has not run yet, so the frame is still connected and
    // its window can run the handlers a page gave it.
    globalThis.__zipFrameDisconnect = function (node) {
        if (globalThis.__zipSuppressFrameDisconnect === true) {
            return;
        }
        if (node === null || node === undefined || typeof node !== 'object') {
            return;
        }
        var frames = [];
        collectTree(node, frames);
        var leaving = [];
        for (var index = 0; index < frames.length; index++) {
            var frame = frames[index];
            if (frame.isConnected !== true || frame.parentNode === null) {
                continue;
            }
            var window_ = WINDOWS.get(frame);
            if (window_ === undefined || window_ === null ||
                window_.__zipFrameActive === false) {
                continue;
            }
            leaving.push(window_);
        }
        if (leaving.length === 0) {
            return;
        }
        // A navigation the frame intercepted fails as soon as the frame leaves the
        // document, before the tree write runs.
        for (var abortAt = 0; abortAt < leaving.length; abortAt++) {
            if (typeof leaving[abortAt].__zipNavigationAbort === 'function') {
                leaving[abortAt].__zipNavigationAbort();
            }
            if (typeof leaving[abortAt].__zipNavigationDetach === 'function') {
                leaving[abortAt].__zipNavigationDetach();
            }
        }
        // A move keeps the document of the frame, so it aborts the navigation
        // without running the unload events.
        if (globalThis.__zipSuppressFrameUnload === true) {
            return;
        }
        for (var pendingAt = 0; pendingAt < leaving.length; pendingAt++) {
            var detachedWindow = leaving[pendingAt];
            try {
                var registry = globalThis.__zipDetachedWindows;
                if (!Array.isArray(registry)) {
                    registry = [];
                    Object.defineProperty(globalThis, '__zipDetachedWindows', {
                        value: registry, configurable: true
                    });
                }
                if (registry.indexOf(detachedWindow) < 0) {
                    registry.push(detachedWindow);
                }
            }
            catch (error) { }
            PENDING_UNLOAD.push(detachedWindow);
        }
    };
    // Fires the pending unload events after the tree write removed the frame.
    globalThis.__zipFrameDisconnectAfter = function () {
        if (PENDING_UNLOAD.length === 0)
            return;
        var leaving = PENDING_UNLOAD;
        PENDING_UNLOAD = [];
        globalThis.__zipSetUnloading(true);
        try {
            for (var at = 0; at < leaving.length; at++) {
                var window_ = leaving[at];
                if (window_.__zipFrameActive === false) {
                    continue;
                }
                fireUnload(window_, window_.document);
                window_.__zipFrameActive = false;
            }
        }
        finally {
            globalThis.__zipSetUnloading(false);
        }
    };
    var PENDING_UNLOAD = [];
    // Collects the frames a tree write brings into the document, in tree order.
    function collectTree(node, into) {
        if (node === null || typeof node !== 'object') {
            return;
        }
        if (node.nodeType === 1 && isFrame(node)) {
            into.push(node);
            return;
        }
        if (node.nodeType !== 11 && node.nodeType !== 1) {
            return;
        }
        // A fragment or a subtree can hold a frame; walk the children, because a
        // fragment has no selector method and no `firstElementChild`.
        for (var child = node.firstChild; child !== null; child = child.nextSibling) {
            if (child.nodeType === 1) {
                collectTree(child, into);
            }
        }
    }
    // The tree methods are installed after the modules, so the wrapper of this
    // module is written first and reaches the current function when it runs: the
    // wrapper of the other modules still applies, and none is lost.
    function wrapTree(target, name) {
        var known = target[name];
        if (typeof known === 'function' && known.__zipFrameWrap) {
            return;
        }
        var original = typeof known === 'function' ? known : null;
        var wrapped = function () {
            // A fragment is empty once its children move, so its frames are read
            // before the call, in tree order. All frames are connected before any
            // insertion steps run, so a frame whose turn has not come yet stays out
            // of the frame tree.
            var brought = [];
            var count = name === 'append' || name === 'prepend'
                ? arguments.length : Math.min(1, arguments.length);
            for (var index = 0; index < count; index++) {
                collectTree(arguments[index], brought);
            }
            for (index = 0; index < brought.length; index++) {
                // A move keeps the document of a frame: only a plain
                // `insertBefore` of a connected frame reloads it.
                if (name !== 'moveBefore' && brought[index].isConnected === true) {
                    MOVED.add(brought[index]);
                }
                INSERTING.add(brought[index]);
            }
            var current = TREE[name];
            var call = typeof current === 'function' ? current : original;
            if (call === null) {
                throw new TypeError(name + ' is not a function');
            }
            var result = call.apply(this, arguments);
            for (index = 0; index < brought.length; index++) {
                schedule(brought[index]);
            }
            return result;
        };
        wrapped.__zipFrameWrap = true;
        // A case reads `length` to count the parameters of a method, as
        // `parent.moveBefore.length > 1` does, so the wrapper reports the count of
        // the function it wraps. It is read at call time because a module rewrites
        // the method when it installs.
        Object.defineProperty(wrapped, 'length', {
            get: function () {
                var current = TREE[name];
                var call = typeof current === 'function' ? current : original;
                return call === null ? 0 : call.length;
            },
            configurable: true
        });
        Object.defineProperty(target, name, {
            value: wrapped, writable: true, configurable: true
        });
    }
    // `src` and `srcdoc` of a frame are attributes; other elements keep their
    // current surface, where neither property exists.
    Object.defineProperty(ELEMENT, 'src', {
        get: function () {
            return isFrame(this) ? plainGet(this, 'src') || '' : undefined;
        },
        set: function (value) {
            if (!isFrame(this)) {
                return;
            }
            this.setAttribute('src', String(value));
            try {
                this.__zipForceReload = true;
            }
            catch (error) { }
            schedule(this);
        },
        configurable: true
    });
    Object.defineProperty(ELEMENT, 'srcdoc', {
        get: function () {
            return this.localName === 'iframe' ? plainGet(this, 'srcdoc') || '' : undefined;
        },
        set: function (value) {
            if (this.localName !== 'iframe') {
                return;
            }
            this.setAttribute('srcdoc', String(value));
            try {
                this.__zipForceReload = true;
            }
            catch (error) { }
            schedule(this);
        },
        configurable: true
    });
    function hasBrowsingContext(frame) {
        var owner = frame.ownerDocument;
        return owner !== null && owner !== undefined &&
            owner.defaultView !== null && owner.defaultView !== undefined;
    }
    // A removed frame keeps its window and document while its unload handlers
    // run, so those handlers can still read `contentWindow` and
    // `contentDocument`; it has no browsing context after that dispatch.
    function frameHasContext(frame) {
        if (INSERTING.has(frame) || !hasBrowsingContext(frame)) {
            return false;
        }
        if (frame.isConnected === true) {
            return true;
        }
        try {
            return typeof globalThis.__zipUnloading === 'function' &&
                globalThis.__zipUnloading() === true;
        }
        catch (ignored) {
            return false;
        }
    }
    Object.defineProperty(ELEMENT, 'contentDocument', {
        get: function () {
            if (!isFrame(this)) {
                return null;
            }
            // A frame outside a document has no browsing context.
            if (!frameHasContext(this)) {
                return null;
            }
            // A cross-origin document is not exposed to the page that holds it.
            if (frameIsCrossOrigin(this)) {
                return null;
            }
            // A frame that reads no resource has its document; a frame with a `src`
            // reports the one its load built, or null while it loads.
            return immediate(this) ? documentOf(this) : built(this);
        },
        configurable: true
    });
    Object.defineProperty(ELEMENT, 'contentWindow', {
        get: function () {
            if (!isFrame(this)) {
                return null;
            }
            // A frame outside a document has no browsing context. A frame that is
            // connected but waits for its insertion steps has none yet either.
            if (!frameHasContext(this)) {
                return null;
            }
            if (this.__zipCspOpaqueBlocked === true) {
                var blocked = BLOCKED_WINDOWS.get(this);
                if (blocked === undefined) {
                    blocked = {};
                    var securityThrow = function () {
                        throw new globalThis.DOMException('Blocked by content security policy', 'SecurityError');
                    };
                    Object.defineProperty(blocked, 'location', {
                        get: securityThrow, configurable: true
                    });
                    Object.defineProperty(blocked, 'document', {
                        get: securityThrow, configurable: true
                    });
                    Object.defineProperty(blocked, 'postMessage', {
                        value: function () { }, configurable: true
                    });
                    BLOCKED_WINDOWS.set(this, blocked);
                }
                return blocked;
            }
            if (NAVIGATING.has(this) && WINDOWS.has(this)) {
                return WINDOWS.get(this);
            }
            if (immediate(this)) {
                documentOf(this);
            }
            return windowOf(this);
        },
        configurable: true
    });
    globalThis.__zipFrameWindowByName = function (name) {
        var document_ = globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return null;
        }
        var wanted = String(name);
        var frames = document_.querySelectorAll('iframe,frame,object,embed');
        for (var index = 0; index < frames.length; index++) {
            var frame = frames[index];
            var frameName = plainGet(frame, 'name');
            if (frameName === null || String(frameName) !== wanted)
                continue;
            var view = frame.contentWindow;
            if (view !== null && view !== undefined)
                return view;
        }
        return null;
    };
    // Navigates the frame whose `name` is `name` to `url`, as a form submission
    // with a frame target does. The frame resets its document and fires `load`,
    // so the address of the frame window follows the new source. Returns whether
    // a frame of the page took the navigation.
    globalThis.__zipNavigateFrame = function (name, url) {
        var document_ = globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return false;
        }
        var wanted = String(name);
        var frames = document_.querySelectorAll('iframe');
        for (var index = 0; index < frames.length; index++) {
            var frame = frames[index];
            if (String(plainGet(frame, 'name') || '') !== wanted) {
                continue;
            }
            // `srcdoc` wins over `src`, so a frame that carries one drops it.
            if (plainGet(frame, 'srcdoc') !== null) {
                frame.removeAttribute('srcdoc');
            }
            frame.src = String(url);
            return true;
        }
        return false;
    };
    // `document.defaultView` of a frame document is the window of its frame. The
    // getter in `bindings` asks here, because only this module knows the frame.
    globalThis.__zipDefaultViewOf = function (viewDocument) {
        var frame = FRAMES_OF.get(viewDocument);
        if (frame === undefined) {
            return null;
        }
        return windowOf(frame);
    };
    // A direct attribute write of `src` or `srcdoc` starts a frame navigation,
    // as the wrapped attribute bridges do for reflected properties.
    globalThis.__zipFrameAttributeChanged = function (element, name) {
        noteAttribute(element, name);
    };
    // The wrappers sit on `Element.prototype`, not on `Node.prototype`: the node
    // methods are installed after the modules, so a wrapper there would be
    // replaced. Each call reads the current `Node` function, so the wrappers of
    // `range` and of `iterator` still run.
    wrapTree(ELEMENT, 'appendChild');
    wrapTree(ELEMENT, 'insertBefore');
    wrapTree(ELEMENT, 'replaceChild');
    wrapTree(ELEMENT, 'moveBefore');
    wrapTree(ELEMENT, 'append');
    wrapTree(ELEMENT, 'prepend');
    wrapTree(FRAGMENT, 'appendChild');
    wrapTree(FRAGMENT, 'insertBefore');
    wrapTree(FRAGMENT, 'replaceChild');
    wrapTree(FRAGMENT, 'append');
    wrapTree(FRAGMENT, 'prepend');
    // A write of `src` or `srcdoc` on a frame starts its navigation, whether it
    // comes from the property, from `setAttribute` or from the reflection of a
    // content attribute. The attribute bridges exist before this module, and the
    // reflection module reads them after it, so it sees these wrappers.
    function noteAttribute(element, name) {
        if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
            return;
        }
        var sourceName = element.localName === 'object' ? 'data' : 'src';
        if (!isFrame(element) || (name !== sourceName && name !== 'srcdoc')) {
            return;
        }
        if (name === 'srcdoc') {
            if (plainGet(element, 'srcdoc') === null) {
                return;
            }
            var window_ = WINDOWS.get(element);
            if (window_ !== undefined && window_ !== null &&
                typeof window_.__zipNavigationSrcdoc === 'function') {
                if (window_.__zipNavigationSrcdoc('about:srcdoc') === false) {
                    SRCDOC_BLOCKED.add(element);
                    try {
                        element.removeAttribute('srcdoc');
                    }
                    catch (error) { }
                    return;
                }
            }
        }
        try {
            element.__zipForceReload = true;
        }
        catch (error) { }
        schedule(element);
    }
    function wrapAttribute(name, read) {
        var original = globalThis[name];
        if (typeof original !== 'function' || original.__zipFrameAttribute === true) {
            return;
        }
        var wrapped = function () {
            var result = original.apply(this, arguments);
            noteAttribute(arguments[0], read(arguments));
            return result;
        };
        wrapped.__zipFrameAttribute = true;
        globalThis[name] = wrapped;
    }
    wrapAttribute('__zipAttributeSet', function (args) { return args[1]; });
    wrapAttribute('__zipAttributeSetNS', function (args) { return args[3]; });
    wrapAttribute('__zipAttributeSetNode', function (args) { return args[1]; });
    wrapAttribute('__zipAttributeRemove', function (args) { return args[1]; });
})();
