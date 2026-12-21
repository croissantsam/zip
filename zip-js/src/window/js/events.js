(function () {
    'use strict';
    if (globalThis.__zipWindowInstalled === true) {
        return;
    }
    globalThis.__zipWindowInstalled = true;
    var view = globalThis;
    var closedHere = false;
    // The listeners of a window proxy. A proxy is not an EventTarget of the
    // bindings, because those need a node of the tree, so it keeps its own list.
    var LISTENERS = new WeakMap();
    function listenersOf(target, type) {
        var byType = LISTENERS.get(target);
        if (byType === undefined) {
            byType = Object.create(null);
            LISTENERS.set(target, byType);
        }
        var key = String(type);
        var list = byType[key];
        if (list === undefined) {
            list = [];
            byType[key] = list;
        }
        return list;
    }
    function dispatchWindowEvent(target, type, event) {
        var list = listenersOf(target, type).slice();
        for (var index = 0; index < list.length; index++) {
            var listener = list[index];
            try {
                if (typeof listener === 'function')
                    listener.call(target, event);
                else if (listener !== null && typeof listener === 'object' &&
                    typeof listener.handleEvent === 'function') {
                    listener.handleEvent(event);
                }
            }
            catch (error) { }
        }
        var property = target['__zipOn' + type];
        if (typeof property === 'function') {
            try {
                property.call(target, event);
            }
            catch (error) { }
        }
    }
    function dispatchMessage(target, event) {
        dispatchWindowEvent(target, 'message', event);
    }
    // Never-rendered SVG elements cannot take focus, even with a tabindex.
    var SVG_NEVER_RENDERED = {
        defs: true, desc: true, metadata: true, title: true, symbol: true,
        pattern: true, marker: true, mask: true, clipPath: true, filter: true,
        linearGradient: true, radialGradient: true, style: true, script: true,
        animate: true, animateMotion: true, animateTransform: true, set: true
    };
    function isFocusable(element) {
        if (element === null || element === undefined || element.nodeType !== 1) {
            return false;
        }
        var ns = element.namespaceURI;
        var localName = element.localName;
        if (ns === 'http://www.w3.org/2000/svg' &&
            SVG_NEVER_RENDERED[localName] === true) {
            return false;
        }
        if (typeof element.hasAttribute === 'function' &&
            element.hasAttribute('tabindex')) {
            return true;
        }
        var name = localName;
        if (name === 'a' || name === 'area') {
            return typeof element.hasAttribute === 'function' &&
                element.hasAttribute('href');
        }
        if (ns === 'http://www.w3.org/2000/svg')
            return false;
        return name === 'button' || name === 'input' || name === 'select' ||
            name === 'textarea' || name === 'iframe' || name === 'summary';
    }
    var AUTOFOCUS_SEEN = new WeakSet();
    // Applies the autofocus attribute of a connected element once its document
    // has reached a stable state, as a browser does before the first frame.
    function processAutofocus(document) {
        if (document === null || document === undefined ||
            typeof document.querySelectorAll !== 'function') {
            return;
        }
        var candidates = [];
        try {
            candidates = document.querySelectorAll('[autofocus]');
        }
        catch (error) {
            return;
        }
        for (var index = 0; index < candidates.length; index++) {
            var element = candidates[index];
            if (AUTOFOCUS_SEEN.has(element))
                continue;
            if (element.isConnected !== true || !isFocusable(element))
                continue;
            AUTOFOCUS_SEEN.add(element);
            if (typeof element.focus === 'function') {
                element.focus();
            }
            return;
        }
    }
    globalThis.__zipProcessAutofocus = processAutofocus;
    // The text of a `data:text/html` address, or null for any other address.
    function dataText(href) {
        var text = String(href);
        if (text.slice(0, 5).toLowerCase() !== 'data:')
            return null;
        var comma = text.indexOf(',');
        if (comma < 0)
            return null;
        var meta = text.slice(5, comma).toLowerCase();
        if (meta.indexOf('text/html') < 0)
            return null;
        var body = text.slice(comma + 1);
        try {
            if (meta.slice(-7) === ';base64') {
                var raw = atob(body);
                var bytes = new Uint8Array(raw.length);
                for (var index = 0; index < raw.length; index++) {
                    bytes[index] = raw.charCodeAt(index);
                }
                return new TextDecoder().decode(bytes);
            }
            return decodeURIComponent(body);
        }
        catch (error) {
            return null;
        }
    }
    // The document of a window that the engine did not make: `about:blank` and a
    // `data:text/html` address parse here, in the realm that opened it. Another
    // address gives no document, as a cross-origin window does.
    function windowDocument(href) {
        var page = globalThis.document;
        if (page === null || page === undefined)
            return null;
        var text = dataText(href);
        if (text === null) {
            var lowered = String(href).toLowerCase();
            if (lowered !== '' && lowered !== 'about:blank') {
                var path = lowered.split('#')[0].split('?')[0];
                if (path.length > 4 && path.slice(-4) === '.svg') {
                    try {
                        return page.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
                    }
                    catch (error) {
                        return null;
                    }
                }
                return null;
            }
            try {
                return page.implementation.createHTMLDocument('');
            }
            catch (error) {
                return null;
            }
        }
        if (typeof DOMParser !== 'function')
            return null;
        try {
            return new DOMParser().parseFromString(text, 'text/html');
        }
        catch (error) {
            return null;
        }
    }
    function popupDocument(href, referrer, policy) {
        var lowered = String(href).toLowerCase();
        var path = lowered.split('#')[0].split('?')[0];
        if (path !== '' && path !== 'about:blank')
            return null;
        var page = globalThis.document;
        if (page === null || page === undefined ||
            typeof page.createElement !== 'function') {
            return null;
        }
        var host = page.body || page.documentElement;
        if (host === null || host === undefined ||
            typeof host.appendChild !== 'function') {
            return null;
        }
        try {
            var frame = page.createElement('iframe');
            frame.__zipPopup = true;
            frame.__zipPopupOpener = view;
            if (typeof referrer === 'string')
                frame.__zipPopupReferrer = referrer;
            if (typeof policy === 'string')
                frame.__zipPopupPolicy = policy;
            host.appendChild(frame);
            return frame.contentDocument;
        }
        catch (error) {
            return null;
        }
    }
    function count(value) {
        var number = Number(value);
        return number === number && number > 0 ? number : 0;
    }
    // A window a page opened, as far as this realm can see it: its name, whether
    // it is closed, and the window that opened it. The engine owns its documents.
    function WindowProxy(id, href, name, opener, referrer, policy) {
        Object.defineProperty(this, '__zipWindowId', { value: id, configurable: true });
        if (typeof referrer === 'string') {
            Object.defineProperty(this, '__zipPopupReferrer', { value: referrer, configurable: true });
        }
        if (typeof policy === 'string') {
            Object.defineProperty(this, '__zipPopupPolicy', { value: policy, configurable: true });
        }
        Object.defineProperty(this, '__zipWindowName', { value: name, configurable: true });
        Object.defineProperty(this, '__zipWindowOpener', { value: opener, configurable: true });
        Object.defineProperty(this, 'location', {
            value: {
                href: href,
                toString: function () { return href; }
            },
            writable: false,
            configurable: true
        });
        // The `opener` of a window proxy is an own accessor, and the first write
        // replaces it with a data property, as the WindowProxy object does.
        Object.defineProperty(this, 'opener', {
            get: function () { return this.__zipWindowOpener; },
            enumerable: true,
            configurable: true
        });
        // The document of an empty window or of a `data:` address lives in this
        // realm, and the first read builds it. Another address has no document.
        var proxy = this;
        Object.defineProperty(this, 'document', {
            get: function () {
                if (proxy.__zipDocument === undefined) {
                    var made = popupDocument(href, proxy.__zipPopupReferrer, proxy.__zipPopupPolicy);
                    if (made === null || made === undefined) {
                        made = windowDocument(href);
                        if (made !== null && made !== undefined) {
                            try {
                                made.__zipDefaultView = proxy;
                            }
                            catch (error) { }
                        }
                    }
                    proxy.__zipDocument = made;
                }
                return proxy.__zipDocument;
            },
            configurable: true
        });
        // A proxy delivers `message` to its own listeners: the page that holds it
        // is the only realm it has.
        Object.defineProperty(this, 'postMessage', {
            value: function postMessage(data, targetOrigin) {
                var init = {
                    data: data,
                    origin: targetOrigin === undefined || targetOrigin === null
                        ? '' : String(targetOrigin),
                    source: view
                };
                var deliver = function () {
                    var event = new MessageEvent('message', init);
                    dispatchMessage(proxy, event);
                };
                if (typeof setTimeout === 'function')
                    setTimeout(deliver, 0);
                else
                    deliver();
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(this, 'addEventListener', {
            value: function addEventListener(type, listener) {
                if (listener === null || listener === undefined)
                    return;
                var list = listenersOf(proxy, type);
                if (list.indexOf(listener) < 0)
                    list.push(listener);
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(this, 'removeEventListener', {
            value: function removeEventListener(type, listener) {
                var list = listenersOf(proxy, type);
                var index = list.indexOf(listener);
                if (index >= 0)
                    list.splice(index, 1);
            },
            writable: true,
            configurable: true
        });
        Object.defineProperty(this, 'onmessage', {
            get: function () { return proxy.__zipOnMessage; },
            set: function (value) { proxy.__zipOnMessage = value; },
            enumerable: true,
            configurable: true
        });
        Object.defineProperty(this, 'onload', {
            get: function () { return proxy.__zipOnload; },
            set: function (value) { proxy.__zipOnload = value; },
            enumerable: true,
            configurable: true
        });
        // The document of an opened window finishes loading in a later task.
        if (typeof setTimeout === 'function') {
            setTimeout(function () {
                if (proxy.__zipClosed === true)
                    return;
                var event;
                try {
                    event = new Event('load');
                }
                catch (error) {
                    event = { type: 'load', target: proxy };
                }
                try {
                    Object.defineProperty(event, 'target', { value: proxy });
                }
                catch (error) { }
                dispatchWindowEvent(proxy, 'load', event);
            }, 0);
        }
    }
    // The window proxy semantics a plain object cannot carry: a write of `opener`
    // replaces the accessor of the object with the value.
    function windowProxy(object) {
        return new Proxy(object, {
            set: function (target, key, value) {
                if (key === 'opener') {
                    Object.defineProperty(target, 'opener', {
                        value: value, writable: true, enumerable: true, configurable: true
                    });
                    return true;
                }
                target[key] = value;
                return true;
            }
        });
    }
    ['window', 'self', 'top', 'parent'].forEach(function (name) {
        Object.defineProperty(WindowProxy.prototype, name, {
            get: function () { return this; },
            configurable: true
        });
    });
    Object.defineProperty(WindowProxy.prototype, 'closed', {
        get: function () {
            if (this.__zipClosed === true)
                return true;
            return globalThis.__zipWindowClosed(this.__zipWindowId) === true;
        },
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'name', {
        get: function () { return this.__zipWindowName; },
        set: function (value) { this.__zipWindowName = String(value); },
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'opener', {
        get: function () { return this.__zipWindowOpener; },
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'length', {
        get: function () { return 0; },
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'open', {
        value: function open(url, target, features) {
            return globalThis.open(url, target, features);
        },
        writable: true,
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'close', {
        value: function close() {
            this.__zipClosed = true;
            globalThis.__zipWindowClose(this.__zipWindowId);
        },
        writable: true,
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'focus', {
        value: function focus() { },
        writable: true,
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'blur', {
        value: function blur() { },
        writable: true,
        configurable: true
    });
    Object.defineProperty(view, 'focus', {
        value: function focus() { },
        writable: true,
        configurable: true
    });
    Object.defineProperty(view, 'blur', {
        value: function blur() { },
        writable: true,
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'requestAnimationFrame', {
        value: function requestAnimationFrame(callback) {
            var target = this;
            var run = function (time) {
                try {
                    processAutofocus(target.document);
                }
                catch (error) { }
                if (typeof callback === 'function')
                    callback.call(globalThis, time);
            };
            if (typeof globalThis.requestAnimationFrame === 'function') {
                return globalThis.requestAnimationFrame(run);
            }
            if (typeof setTimeout === 'function') {
                return setTimeout(function () { run(Date.now()); }, 0);
            }
            run(Date.now());
            return 0;
        },
        writable: true,
        configurable: true
    });
    Object.defineProperty(WindowProxy.prototype, 'cancelAnimationFrame', {
        value: function cancelAnimationFrame(id) {
            if (typeof globalThis.cancelAnimationFrame === 'function') {
                globalThis.cancelAnimationFrame(id);
            }
        },
        writable: true,
        configurable: true
    });
    Object.defineProperty(view, 'name', {
        get: function () { return String(globalThis.__zipWindowName()); },
        set: function (value) { globalThis.__zipSetWindowName(String(value)); },
        configurable: true
    });
    Object.defineProperty(view, 'closed', {
        get: function () {
            if (closedHere) {
                return true;
            }
            return globalThis.__zipWindowClosed(-1) === true;
        },
        configurable: true
    });
    Object.defineProperty(view, 'opener', {
        get: function () {
            // The getter of the page also serves a window proxy: called on one, it
            // answers the opener the proxy keeps inside it.
            if (this !== null && this !== undefined && this.__zipWindowId !== undefined) {
                return this.__zipWindowOpener;
            }
            var id = Number(globalThis.__zipWindowOpener());
            if (!(id >= 0)) {
                return null;
            }
            return windowProxy(new WindowProxy(id, '', '', null));
        },
        configurable: true
    });
    // `window.length` is [Replaceable]: a page may assign to it and read the
    // value back, as the SVGLength cases do to keep a length in a short name.
    var lengthOverride;
    Object.defineProperty(view, 'length', {
        get: function () {
            if (lengthOverride !== undefined)
                return lengthOverride;
            if (typeof globalThis.__zipDocumentFrameCount === 'function') {
                return count(globalThis.__zipDocumentFrameCount());
            }
            return count(globalThis.__zipFrameCount());
        },
        set: function (value) { lengthOverride = value; },
        configurable: true
    });
    // The four target keywords, and only them: any other name that starts with
    // `_` names a window, so `_current` is a normal name.
    var RESERVED_TARGETS = {
        '_blank': true, '_self': true, '_parent': true, '_top': true
    };
    // A named window that this page opened answers the same proxy object on a
    // later call with the same name, as a browsing context group does.
    var OPENED = Object.create(null);
    Object.defineProperty(view, 'open', {
        value: function open(url, target, features) {
            if (typeof globalThis.__zipUnloading === 'function' &&
                globalThis.__zipUnloading()) {
                return null;
            }
            var href = url === undefined || url === null ? 'about:blank' : String(url);
            var name = target === undefined || target === null ? '_blank' : String(target);
            var windowFeatures = features === undefined || features === null ? '' : String(features);
            var lowered = name.toLowerCase();
            var trimmedHref = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
            if (trimmedHref.slice(0, 11).toLowerCase() === 'javascript:') {
                var cspDocument = globalThis.document || null;
                if (cspDocument && typeof globalThis.__zipCSPAllowInline === 'function' &&
                    globalThis.__zipCSPAllowInline(cspDocument, 'javascript', null, trimmedHref, { sample: trimmedHref }) === false) {
                    return null;
                }
                var jsSource = trimmedHref.slice(11);
                try {
                    jsSource = decodeURIComponent(jsSource);
                }
                catch (error) { }
                try {
                    var trusted = globalThis.__zipEvalTrusted;
                    if (typeof trusted === 'function') {
                        var openerFunction = trusted('(function(opener){' + jsSource + '\n})');
                        if (typeof openerFunction === 'function') {
                            openerFunction.call(view, view);
                        }
                    }
                    else {
                        (0, eval)(jsSource);
                    }
                }
                catch (error) { }
                return view;
            }
            if (RESERVED_TARGETS[lowered] === true) {
                // With no parent, `_self`, `_parent` and `_top` all name this window.
                if (lowered !== '_blank') {
                    var targetWindow = view;
                    if (lowered === '_parent' && view.parent && view.parent !== view) {
                        targetWindow = view.parent;
                    }
                    else if (lowered === '_top' && view.top && view.top !== view) {
                        targetWindow = view.top;
                    }
                    if (targetWindow !== view &&
                        typeof targetWindow.__zipNavigationNavigate === 'function') {
                        var targetHref = href;
                        try {
                            if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                                typeof globalThis.location.href === 'string' &&
                                globalThis.location.href !== '') {
                                targetHref = new globalThis.URL(href, globalThis.location.href).href;
                            }
                        }
                        catch (error) { }
                        targetWindow.__zipNavigationNavigate(targetHref, {
                            type: 'push',
                            forcePush: true,
                            carryState: true,
                            userInitiated: false,
                            sourceElement: null
                        });
                    }
                    else if (typeof view.__zipNavigationNavigate === 'function' &&
                        url !== undefined && url !== null) {
                        var selfHref = href;
                        try {
                            if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                                typeof globalThis.location.href === 'string' &&
                                globalThis.location.href !== '') {
                                selfHref = new globalThis.URL(href, globalThis.location.href).href;
                            }
                        }
                        catch (error) { }
                        view.__zipNavigationNavigate(selfHref, {
                            type: 'push',
                            forcePush: true,
                            carryState: true,
                            userInitiated: false,
                            sourceElement: null
                        });
                    }
                    return targetWindow;
                }
            }
            else {
                var opened = OPENED[name];
                if (opened !== undefined && opened.closed !== true)
                    return opened;
                if (typeof globalThis.__zipFrameWindowByName === 'function') {
                    var frameWindow = globalThis.__zipFrameWindowByName(name);
                    if (frameWindow !== null && frameWindow !== undefined) {
                        var absolute = href;
                        try {
                            if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                                typeof globalThis.location.href === 'string' &&
                                globalThis.location.href !== '') {
                                absolute = new globalThis.URL(href, globalThis.location.href).href;
                            }
                        }
                        catch (error) { }
                        if (typeof frameWindow.__zipNavigationNavigate === 'function') {
                            frameWindow.__zipNavigationNavigate(absolute, {
                                type: 'push',
                                forcePush: true,
                                carryState: true,
                                userInitiated: false,
                                sourceElement: null
                            });
                        }
                        else if (frameWindow.location) {
                            frameWindow.location.href = absolute;
                        }
                        return frameWindow;
                    }
                }
            }
            var id = Number(globalThis.__zipWindowOpen(href, name, windowFeatures));
            if (!(id >= 0)) {
                return null;
            }
            // A reserved target such as `_blank` never names a window.
            var windowName = lowered === '_blank' ? '' : name;
            var proxy = windowProxy(new WindowProxy(id, href, windowName, view));
            if (lowered !== '_blank')
                OPENED[name] = proxy;
            return proxy;
        },
        writable: true,
        configurable: true
    });
    // Opens or reuses the top-level window that a form submission names with a
    // non-reserved target. The window remembers the referrer of the navigation
    // request that created it, as a form submission's request does.
    Object.defineProperty(view, '__zipOpenFormTarget', {
        value: function openFormTarget(target, href, referrer, policy) {
            var name = String(target);
            var opened = OPENED[name];
            if (opened !== undefined && opened.closed !== true)
                return opened;
            var id = Number(globalThis.__zipWindowOpen(href, name, ''));
            if (!(id >= 0))
                return null;
            var proxy = windowProxy(new WindowProxy(id, href, name, view, referrer, policy));
            OPENED[name] = proxy;
            return proxy;
        },
        writable: false,
        configurable: true
    });
    Object.defineProperty(view, 'close', {
        value: function close() {
            closedHere = true;
            globalThis.__zipWindowClose(-1);
        },
        writable: true,
        configurable: true
    });
    // `navigator.cookieEnabled` says whether the document may store a cookie.
    // A frame without cookie access keeps the legacy answer, true, because its
    // write is refused by the sandbox rather than ignored.
    if (globalThis.navigator === undefined) {
        Object.defineProperty(view, 'navigator', {
            value: {},
            writable: true,
            configurable: true
        });
    }
    Object.defineProperty(globalThis.navigator, 'cookieEnabled', {
        get: function () { return true; },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(globalThis.navigator, 'sendBeacon', {
        value: function sendBeacon(url) {
            if (typeof globalThis.__zipSendBeacon === 'function') {
                return globalThis.__zipSendBeacon(url);
            }
            return false;
        },
        writable: true,
        configurable: true
    });
    // The window is an instance of `Window`, whose prototype inherits
    // `EventTarget`, as the interfaces of a browser chain.
    var WindowProto = Object.create(Object.getPrototypeOf(globalThis));
    var Window = function Window() { };
    Window.prototype = WindowProto;
    Object.defineProperty(WindowProto, 'constructor', {
        value: Window, writable: true, configurable: true
    });
    Object.setPrototypeOf(globalThis, WindowProto);
    Object.defineProperty(globalThis, 'Window', {
        value: Window, writable: true, configurable: true
    });
    // `window.stop()` stops the open loads of the document; the asynchronous
    // requests of the page receive their abort events in a later task.
    Object.defineProperty(view, 'stop', {
        value: function stop() {
            if (typeof globalThis.__zipXhrStopAll === 'function') {
                globalThis.__zipXhrStopAll();
            }
            if (typeof globalThis.__zipNavigationStop === 'function') {
                globalThis.__zipNavigationStop();
            }
        },
        writable: true,
        configurable: true
    });
})();
