(function () {
    'use strict';
    if (globalThis.__zipNavigationInstalled === true) {
        return;
    }
    if (typeof EventTarget !== 'function' || typeof Event !== 'function') {
        return;
    }
    globalThis.__zipNavigationInstalled = true;
    var INTERNAL = Symbol('NavigationHistoryEntry');
    function isUnserializableState(state) {
        if (state === null || typeof state !== 'object')
            return false;
        if (typeof state.nodeType === 'number' &&
            typeof state.nodeName === 'string')
            return true;
        if (typeof state.window === 'object' &&
            typeof state.document === 'object')
            return true;
        if (typeof WritableStream === 'function' && state instanceof WritableStream)
            return true;
        if (typeof SharedArrayBuffer === 'function' && state instanceof SharedArrayBuffer)
            return true;
        var tag = Object.prototype.toString.call(state);
        return tag === '[object WritableStream]' || tag === '[object ReadableStream]' ||
            tag === '[object SharedArrayBuffer]';
    }
    function copyState(state) {
        if (state === undefined) {
            return undefined;
        }
        if (typeof structuredClone === 'function') {
            try {
                return structuredClone(state);
            }
            catch (error) { }
        }
        try {
            return JSON.parse(JSON.stringify(state));
        }
        catch (error) {
            return state;
        }
    }
    function address() {
        var document_ = globalThis.document;
        var url = document_ === null || document_ === undefined ? null : document_.URL;
        if (typeof url === 'string' && url !== '') {
            return url;
        }
        var location = globalThis.location;
        if (location && typeof location.href === 'string' && location.href !== '') {
            return location.href;
        }
        return 'about:blank';
    }
    function stripHash(url) {
        var hash = url.indexOf('#');
        return hash < 0 ? url : url.slice(0, hash);
    }
    function fragmentOf(url) {
        var hash = url.indexOf('#');
        return hash < 0 ? '' : url.slice(hash);
    }
    function fragmentText(url) {
        var hash = url.indexOf('#');
        return hash < 0 ? '' : url.slice(hash + 1);
    }
    function sameDocumentURL(left, right) {
        return stripHash(String(left)) === stripHash(String(right));
    }
    function originOf(url) {
        try {
            return new URL(String(url)).origin;
        }
        catch (error) {
            return '';
        }
    }
    function sameOrigin(left, right) {
        return originOf(left) === originOf(right);
    }
    // Resolves a URL and keeps a trailing empty fragment marker, as the URL
    // parser of the engine drops it and navigating to an empty fragment must
    // differ from the current URL without a fragment.
    function resolveTarget(value, base) {
        var text = String(value);
        var url = null;
        try {
            url = new URL(text, base);
        }
        catch (error) {
            var fallback = null;
            try {
                if (globalThis.document && typeof globalThis.document.baseURI === 'string' &&
                    globalThis.document.baseURI !== '' &&
                    globalThis.document.baseURI !== 'about:blank') {
                    fallback = globalThis.document.baseURI;
                }
            }
            catch (inner) { }
            if (fallback === null) {
                try {
                    if (globalThis.parent && globalThis.parent !== globalThis &&
                        globalThis.parent.location &&
                        typeof globalThis.parent.location.href === 'string') {
                        fallback = globalThis.parent.location.href;
                    }
                }
                catch (inner) { }
            }
            if (fallback === null)
                return null;
            try {
                url = new URL(text, fallback);
            }
            catch (inner) {
                return null;
            }
        }
        var href = url.href;
        if (href.indexOf('#') < 0 && text.length > 0 &&
            text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
            href = href + '#';
        }
        return { url: url, href: href };
    }
    function uuid() {
        var bytes = [];
        if (typeof crypto !== 'undefined' && crypto !== null &&
            typeof crypto.getRandomValues === 'function') {
            try {
                var raw = new Uint8Array(16);
                crypto.getRandomValues(raw);
                for (var at = 0; at < 16; at++)
                    bytes.push(raw[at]);
            }
            catch (error) {
                bytes = [];
            }
        }
        while (bytes.length < 16) {
            bytes.push(Math.floor(Math.random() * 256));
        }
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        var hex = '';
        for (var index = 0; index < 16; index++) {
            var part = bytes[index].toString(16);
            if (part.length < 2)
                part = '0' + part;
            hex += part;
            if (index === 3 || index === 5 || index === 7 || index === 9)
                hex += '-';
        }
        return hex;
    }
    function trustEvent(event) {
        if (typeof globalThis.__zipTrustEvent === 'function') {
            try {
                globalThis.__zipTrustEvent(event);
            }
            catch (error) { }
        }
        return event;
    }
    function navigateErrorEvent(error, filename) {
        var message = error !== null && error !== undefined &&
            error.name !== undefined && error.message !== undefined
            ? String(error.name) + ': ' + String(error.message)
            : String(error);
        return trustEvent(new ErrorEvent('navigateerror', {
            message: message,
            filename: typeof filename === 'string' && filename !== '' ? filename : address(),
            lineno: 1,
            colno: 1,
            error: error
        }));
    }
    function hashTextOf(href) {
        var fragment = fragmentOf(href);
        return fragment === '#' ? '' : fragment;
    }
    // Scroll state of the document. The bindings have no layout, so the offset
    // of a fragment target comes from the heights of the siblings before it.
    var scrollX = 0;
    var scrollY = 0;
    var scrollAnchor = null;
    var scrollGeneration = 0;
    var targetFragment = null;
    function overflowAnchorNone() {
        try {
            var document_ = globalThis.document;
            if (document_ === null || document_ === undefined ||
                typeof document_.querySelectorAll !== 'function') {
                return false;
            }
            var styles = document_.querySelectorAll('style');
            for (var index = 0; index < styles.length; index++) {
                var text = String(styles[index].textContent || '');
                if (/overflow-anchor\s*:\s*none/i.test(text)) {
                    return true;
                }
            }
        }
        catch (error) { }
        return false;
    }
    function heightPx(element) {
        try {
            var style = typeof element.getAttribute === 'function'
                ? element.getAttribute('style') : null;
            if (typeof style !== 'string')
                return 0;
            var match = /(?:^|;)\s*height\s*:\s*([0-9.]+)(px|vh|vw|%)?/i.exec(style);
            if (match === null)
                return 0;
            var number = parseFloat(match[1]);
            var unit = match[2] || 'px';
            var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
            var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
            if (unit === 'vh')
                return number * vh / 100;
            if (unit === 'vw')
                return number * vw / 100;
            return number;
        }
        catch (error) {
            return 0;
        }
    }
    function offsetTop(element) {
        var total = 0;
        var node = element;
        while (node !== null && node !== undefined && node.nodeType === 1) {
            var name = String(node.localName || '').toLowerCase();
            if (name === 'body' || name === 'html')
                break;
            for (var sibling = node.previousElementSibling; sibling !== null &&
                sibling !== undefined; sibling = sibling.previousElementSibling) {
                total += heightPx(sibling);
            }
            node = node.parentElement;
        }
        return total;
    }
    function currentScrollY() {
        if (scrollAnchor !== null && scrollAnchor.element !== null &&
            scrollAnchor.element !== undefined && scrollAnchor.element.isConnected !== false &&
            !overflowAnchorNone()) {
            return Math.max(0, offsetTop(scrollAnchor.element) + scrollAnchor.delta);
        }
        return Math.max(0, scrollY);
    }
    function setScrollY(value, anchor) {
        scrollY = Number(value) || 0;
        scrollAnchor = anchor || null;
    }
    function scrollToFragment(fragment) {
        var decoded = fragment;
        try {
            decoded = decodeURIComponent(fragment);
        }
        catch (error) { }
        var element = null;
        if (decoded !== '' && globalThis.document &&
            typeof globalThis.document.getElementById === 'function') {
            try {
                element = globalThis.document.getElementById(decoded);
            }
            catch (error) { }
        }
        if (element !== null && element !== undefined) {
            setScrollY(offsetTop(element), { element: element, delta: 0 });
        }
        else {
            setScrollY(0, null);
        }
        scrollGeneration += 1;
    }
    function setTargetFragment(url) {
        var fragment = fragmentText(String(url));
        var decoded = fragment;
        try {
            decoded = decodeURIComponent(fragment);
        }
        catch (error) { }
        targetFragment = decoded;
        globalThis.__zipTargetFragment = decoded;
    }
    function applyScrollForURL(url, restoreY) {
        if (restoreY !== undefined && restoreY !== null) {
            setScrollY(restoreY, null);
            scrollGeneration += 1;
        }
        else {
            scrollToFragment(fragmentText(String(url)));
        }
        setTargetFragment(url);
    }
    function installScrollSurface() {
        function define(name, value) {
            try {
                Object.defineProperty(globalThis, name, {
                    value: value, writable: true, configurable: true
                });
            }
            catch (error) { }
        }
        function defineGetter(name, getter) {
            try {
                Object.defineProperty(globalThis, name, {
                    get: getter, configurable: true
                });
            }
            catch (error) { }
        }
        defineGetter('scrollX', function () { return scrollX; });
        defineGetter('scrollY', function () { return currentScrollY(); });
        defineGetter('pageXOffset', function () { return scrollX; });
        defineGetter('pageYOffset', function () { return currentScrollY(); });
        define('scrollTo', function scrollTo(x, y) {
            if (x !== null && typeof x === 'object') {
                if (typeof x.left === 'number')
                    scrollX = x.left;
                if (typeof x.top === 'number')
                    scrollY = x.top;
            }
            else {
                scrollX = Number(x) || 0;
                scrollY = Number(y) || 0;
            }
            scrollAnchor = null;
            scrollGeneration += 1;
        });
        define('scrollBy', function scrollBy(x, y) {
            var dx = 0;
            var dy = 0;
            if (x !== null && typeof x === 'object') {
                dx = Number(x.left) || 0;
                dy = Number(x.top) || 0;
            }
            else {
                dx = Number(x) || 0;
                dy = Number(y) || 0;
            }
            scrollX += dx;
            if (scrollAnchor !== null && !overflowAnchorNone()) {
                scrollAnchor.delta += dy;
            }
            else {
                scrollY += dy;
            }
            scrollGeneration += 1;
        });
        define('scroll', function scroll(x, y) {
            globalThis.scrollTo(x, y);
        });
    }
    function commitLocation(url) {
        var resolved = resolveTarget(url, address());
        var href = resolved === null ? String(url) : resolved.href;
        var location = globalThis.location;
        if (location !== null && typeof location === 'object') {
            if (typeof location.__zipSetCommittedURL === 'function') {
                location.__zipSetCommittedURL(href);
            }
            else {
                location.href = href;
                location.hash = hashTextOf(href);
            }
        }
        globalThis.__zipRealmDocumentUrl = href;
    }
    class NavigationHistoryEntry extends EventTarget {
        constructor(token) {
            if (token !== INTERNAL) {
                throw new TypeError('Illegal constructor');
            }
            super();
        }
        get url() {
            var record = recordOf(this);
            return entryURL(record);
        }
        get key() {
            var record = recordOf(this);
            return record.detached ? '' : record.key;
        }
        get id() {
            var record = recordOf(this);
            return record.detached ? '' : record.id;
        }
        get index() {
            var record = recordOf(this);
            return record.detached ? -1 : record.index;
        }
        get sameDocument() {
            var record = recordOf(this);
            return record.detached ? false : record.sameDocument !== false;
        }
        getState() { return copyState(recordOf(this).state); }
        dispose() {
            recordOf(this);
            return Promise.resolve(true);
        }
        get ondispose() {
            return this.__zipOnDispose || null;
        }
        set ondispose(value) {
            if (this.__zipDisposeHandler) {
                this.removeEventListener('dispose', this.__zipDisposeHandler);
            }
            this.__zipOnDispose = typeof value === 'function' ? value : null;
            this.__zipDisposeHandler = this.__zipOnDispose;
            if (this.__zipOnDispose) {
                this.addEventListener('dispose', this.__zipOnDispose);
            }
        }
    }
    Object.defineProperty(NavigationHistoryEntry.prototype, Symbol.toStringTag, {
        value: 'NavigationHistoryEntry', configurable: true
    });
    var RECORDS = new WeakMap();
    function recordOf(entry) {
        var record = RECORDS.get(entry);
        if (record === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return record;
    }
    function currentDocumentPolicy() {
        try {
            if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
                return globalThis.__zipReferrerPolicyOf(globalThis.document);
            }
            if (globalThis.document &&
                typeof globalThis.document.__zipReferrerPolicy === 'string' &&
                globalThis.document.__zipReferrerPolicy !== '') {
                return globalThis.document.__zipReferrerPolicy;
            }
        }
        catch (error) { }
        return '';
    }
    function entryURL(record) {
        if (record.detached)
            return '';
        if (record.referrerPolicy === 'no-referrer' &&
            record.documentId !== undefined &&
            record.documentId !== currentDocumentId) {
            return null;
        }
        return record.url;
    }
    function createEntry(url, key, id, state, sameDocument) {
        var entry = new NavigationHistoryEntry(INTERNAL);
        RECORDS.set(entry, {
            url: String(url),
            key: String(key),
            id: String(id),
            index: 0,
            state: copyState(state),
            sameDocument: sameDocument !== false,
            detached: false,
            scrollY: undefined,
            documentId: currentDocumentId,
            referrerPolicy: currentDocumentPolicy()
        });
        return entry;
    }
    class NavigationCurrentEntryChangeEvent extends Event {
        constructor(type, eventInitDict) {
            if (eventInitDict === undefined || eventInitDict === null ||
                typeof eventInitDict !== 'object') {
                throw new TypeError('NavigationCurrentEntryChangeEventInit is required');
            }
            if (eventInitDict.from === undefined) {
                throw new TypeError('The from member is required');
            }
            var navigationType = eventInitDict.navigationType === undefined
                ? null : eventInitDict.navigationType;
            if (navigationType !== null && navigationType !== 'push' &&
                navigationType !== 'replace' && navigationType !== 'traverse' &&
                navigationType !== 'reload') {
                throw new TypeError('Invalid navigationType');
            }
            super(type, eventInitDict);
            this.__navigationType = navigationType;
            this.__from = eventInitDict.from;
        }
        get navigationType() { return this.__navigationType; }
        get from() { return this.__from; }
    }
    Object.defineProperty(NavigationCurrentEntryChangeEvent.prototype, Symbol.toStringTag, {
        value: 'NavigationCurrentEntryChangeEvent', configurable: true
    });
    class NavigationActivation {
        constructor(entry, from, navigationType) {
            this.__entry = entry;
            this.__from = from;
            this.__navigationType = navigationType;
        }
        get entry() { return this.__entry; }
        get from() { return this.__from; }
        get navigationType() { return this.__navigationType; }
    }
    Object.defineProperty(NavigationActivation.prototype, Symbol.toStringTag, {
        value: 'NavigationActivation', configurable: true
    });
    class NavigationDestination {
        constructor(record) {
            this.__record = record;
        }
        get url() { return this.__record.url; }
        get key() { return this.__record.detached ? '' : this.__record.key; }
        get id() { return this.__record.detached ? '' : this.__record.id; }
        get index() { return this.__record.detached ? -1 : this.__record.index; }
        get sameDocument() { return this.__record.sameDocument !== false; }
        getState() { return copyState(this.__record.state); }
    }
    Object.defineProperty(NavigationDestination.prototype, Symbol.toStringTag, {
        value: 'NavigationDestination', configurable: true
    });
    class NavigateEvent extends Event {
        constructor(type, eventInitDict) {
            if (eventInitDict === undefined || eventInitDict === null ||
                typeof eventInitDict !== 'object') {
                throw new TypeError('NavigateEventInit is required');
            }
            if (eventInitDict.destination === undefined) {
                throw new TypeError('The destination member is required');
            }
            if (eventInitDict.signal === undefined) {
                throw new TypeError('The signal member is required');
            }
            var init = eventInitDict;
            var navigationType = init.navigationType === undefined ? 'push' : init.navigationType;
            if (navigationType !== 'push' && navigationType !== 'replace' &&
                navigationType !== 'traverse' && navigationType !== 'reload') {
                throw new TypeError('Invalid navigationType');
            }
            super(type, init);
            this.__navigationType = navigationType;
            this.__destination = init.destination;
            this.__canIntercept = init.canIntercept === true;
            this.__cancelable = init.cancelable === true;
            this.__userInitiated = init.userInitiated === true;
            this.__hashChange = init.hashChange === true;
            this.__signal = init.signal;
            this.__formData = init.formData === undefined ? null : init.formData;
            this.__downloadRequest = init.downloadRequest === undefined ? null : init.downloadRequest;
            this.__info = init.info;
            this.__sourceElement = init.sourceElement === undefined ? null : init.sourceElement;
            this.__hasUAVisualTransition = init.hasUAVisualTransition === true;
            this.__intercepted = false;
            this.__handled = Promise.resolve();
            this.__handlers = [];
            this.__precommitHandlers = [];
            this.__precommitPromises = [];
            this.__hasPrecommit = false;
            this.__precommitOpen = false;
            this.__focusReset = 'after-transition';
            this.__focusGeneration = 0;
            this.__fromAPI = false;
            this.__fromEntry = null;
            this.__redirectHistory = null;
            this.__scroll = null;
            this.__scrollMode = 'auto';
            this.__scrollDone = false;
            this.__scrollRestore = undefined;
            this.__scrollGeneration = 0;
            this.__dispatchComplete = false;
            this.__finished = false;
            this.__trusted = false;
        }
        get navigationType() { return this.__navigationType; }
        get destination() { return this.__destination; }
        get canIntercept() { return this.__canIntercept; }
        get userInitiated() { return this.__userInitiated; }
        get hashChange() { return this.__hashChange; }
        get signal() { return this.__signal; }
        get formData() { return this.__formData; }
        get downloadRequest() { return this.__downloadRequest; }
        get info() { return this.__info; }
        get sourceElement() { return this.__sourceElement; }
        get hasUAVisualTransition() { return this.__hasUAVisualTransition; }
        intercept(options) {
            if (this.__canIntercept !== true) {
                throw new DOMException('The navigation cannot be intercepted', 'SecurityError');
            }
            if (this.__dispatchComplete === true) {
                throw new DOMException('The navigation event is no longer being dispatched', 'InvalidStateError');
            }
            var owner = this.__zipWindow;
            if (owner !== undefined && owner !== null &&
                owner.frameElement !== undefined && owner.frameElement !== null &&
                owner.frameElement.isConnected === false) {
                throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
            }
            if (this.defaultPrevented) {
                throw new DOMException('The navigation is already canceled', 'InvalidStateError');
            }
            this.__intercepted = true;
            var init = options && typeof options === 'object' ? options : {};
            if ('handler' in init && init.handler === null) {
                throw new TypeError('The handler must be a function, "manual", or undefined');
            }
            if (typeof init.scroll === 'string') {
                this.__scrollMode = init.scroll;
            }
            else if (typeof init.scroll === 'function') {
                this.__scroll = init.scroll;
            }
            if (init.focusReset === 'manual' || init.focusReset === 'after-transition') {
                this.__focusReset = init.focusReset;
            }
            else if (init.focusReset !== undefined) {
                throw new TypeError('Invalid focusReset value');
            }
            if (init.precommitHandler !== undefined && init.precommitHandler !== null) {
                if (typeof init.precommitHandler !== 'function') {
                    throw new TypeError('The precommitHandler must be a function');
                }
                if (this.__cancelable !== true) {
                    throw new DOMException('The navigation cannot be intercepted', 'InvalidStateError');
                }
                this.__hasPrecommit = true;
                this.__precommitHandlers.push(init.precommitHandler);
            }
            if (init.handler === 'manual') {
                var resolve;
                var manual = new Promise(function (done) { resolve = done; });
                this.__handlers.push(function () { return manual; });
                return resolve;
            }
            if (typeof init.handler === 'function') {
                this.__handlers.push(init.handler);
            }
            return undefined;
        }
        scroll() {
            if (this.__trusted !== true) {
                throw new DOMException('The event is not trusted', 'SecurityError');
            }
            if (this.__intercepted !== true || this.defaultPrevented) {
                throw new DOMException('The navigation is not intercepted', 'InvalidStateError');
            }
            if (this.__dispatchComplete !== true || this.__precommitOpen === true ||
                this.__scrollDone === true || this.__finished === true) {
                throw new DOMException('The navigation cannot scroll now', 'InvalidStateError');
            }
            this.__scrollDone = true;
            applyScrollForURL(this.__destination.url, this.__scrollRestore);
            if (this.__scroll !== null) {
                this.__scroll();
            }
        }
    }
    Object.defineProperty(NavigateEvent.prototype, Symbol.toStringTag, {
        value: 'NavigateEvent', configurable: true
    });
    function handlerProperty(prototype, type) {
        Object.defineProperty(prototype, 'on' + type, {
            get: function () {
                var table = this.__zipHandlers;
                return table && table[type] ? table[type] : null;
            },
            set: function (value) {
                if (this.__zipHandlers === undefined) {
                    Object.defineProperty(this, '__zipHandlers', { value: {}, configurable: true });
                }
                var table = this.__zipHandlers;
                if (typeof table[type] === 'function') {
                    this.removeEventListener(type, table[type]);
                }
                table[type] = typeof value === 'function' ? value : null;
                if (table[type] !== null) {
                    this.addEventListener(type, table[type]);
                }
            },
            configurable: true,
            enumerable: true
        });
    }
    var entries = [];
    var current = 0;
    var currentDocumentId = uuid();
    var activeIntercept = null;
    var navigationGeneration = 0;
    var activationState = null;
    var activationInitialized = false;
    function fireDispose(entry) {
        try {
            entry.dispatchEvent(new Event('dispose'));
        }
        catch (error) { }
    }
    function truncateEntries(length) {
        var removed = [];
        for (var index = length; index < entries.length; index++) {
            var entry = entries[index];
            var record = RECORDS.get(entry);
            if (record !== undefined)
                record.index = -1;
            removed.push(entry);
        }
        entries.length = length;
        return removed;
    }
    function disposeEntries(list) {
        for (var index = 0; index < list.length; index++) {
            fireDispose(list[index]);
        }
    }
    function fireBeforeUnload() {
        try {
            globalThis.__zipBeforeUnloadFired = true;
            var event = new Event('beforeunload', { cancelable: true });
            event.returnValue = '';
            globalThis.dispatchEvent(event);
        }
        catch (error) { }
    }
    function abortOngoing() {
        if (currentNavigateEvent !== null && currentNavigateEvent !== undefined &&
            currentNavigateEvent.__finished !== true) {
            try {
                if (currentNavigateEvent.cancelable === true) {
                    currentNavigateEvent.preventDefault();
                }
                if (currentNavigateEvent.defaultPrevented !== true) {
                    Object.defineProperty(currentNavigateEvent, 'defaultPrevented', {
                        value: true, configurable: true
                    });
                }
            }
            catch (ignored) { }
            var activeController = currentNavigateEvent.__zipController;
            if (activeController !== null && activeController !== undefined &&
                activeController.signal.aborted !== true) {
                try {
                    activeController.abort(abortError('The navigation was aborted'));
                }
                catch (ignored) { }
            }
        }
        var guard = 0;
        while (activeIntercept !== null && !activeIntercept.done && guard++ < 1000) {
            var record = activeIntercept;
            activeIntercept = null;
            record.done = true;
            var event = record.event;
            var addressText = address();
            if (event !== null && event !== undefined) {
                event.__finished = true;
                event.__precommitOpen = false;
                if (event.__zipAddress !== undefined)
                    addressText = event.__zipAddress;
                clearTransition(event);
            }
            var error = abortError('The navigation was aborted');
            if (event !== null && event !== undefined &&
                event.__zipController !== null && event.__zipController !== undefined) {
                try {
                    event.__zipController.abort(error);
                }
                catch (ignored) { }
            }
            if (typeof record.rejectCommitted === 'function') {
                try {
                    record.rejectCommitted(error);
                }
                catch (ignored) { }
            }
            if (event !== null && event !== undefined) {
                try {
                    instance.dispatchEvent(navigateErrorEvent(error, addressText));
                }
                catch (ignored) { }
            }
            if (typeof record.reject === 'function') {
                try {
                    record.reject(error);
                }
                catch (ignored) { }
            }
            if (event !== null && event !== undefined) {
                try {
                    rejectTransitionCommitted(event, error);
                }
                catch (ignored) { }
            }
            if (event !== null && event !== undefined &&
                typeof event.__transitionReject === 'function') {
                try {
                    event.__transitionReject(error);
                }
                catch (ignored) { }
            }
        }
    }
    function abortActiveIntercept() {
        abortOngoing();
    }
    var enforcingHistoryLimit = false;
    function reindex() {
        for (var index = 0; index < entries.length; index++) {
            var record = RECORDS.get(entries[index]);
            record.index = index;
        }
        if (!enforcingHistoryLimit && entries.length > 50) {
            enforcingHistoryLimit = true;
            var removed = [];
            try {
                while (entries.length > 50) {
                    var oldest = entries.shift();
                    current = current > 0 ? current - 1 : 0;
                    var oldestRecord = RECORDS.get(oldest);
                    if (oldestRecord !== undefined)
                        oldestRecord.index = -1;
                    removed.push(oldest);
                }
                for (var at = 0; at < entries.length; at++) {
                    RECORDS.get(entries[at]).index = at;
                }
            }
            finally {
                enforcingHistoryLimit = false;
            }
            disposeEntries(removed);
        }
    }
    function seed() {
        var length = 1;
        if (typeof globalThis.__zipHistoryLength === 'function') {
            length = Number(globalThis.__zipHistoryLength());
            if (!(length >= 1)) {
                length = 1;
            }
        }
        var here = address();
        for (var slot = 0; slot < length; slot++) {
            entries.push(createEntry(here, uuid(), uuid(), undefined, true));
        }
        current = entries.length - 1;
        reindex();
    }
    seed();
    setTargetFragment(address());
    function abortError(message) {
        return new DOMException(message, 'AbortError');
    }
    function dispatchCurrentEntryChange(navigation, type, from) {
        var event = trustEvent(new NavigationCurrentEntryChangeEvent('currententrychange', {
            navigationType: type,
            from: from
        }));
        navigation.dispatchEvent(event);
    }
    function scrollModeOf(event) {
        return event.__scrollMode === 'manual' || event.__scrollMode === 'after-transition'
            ? event.__scrollMode : 'auto';
    }
    function prepareScroll(event, url, restoreY, intercepted) {
        event.__scrollRestore = restoreY;
        event.__scrollGeneration = scrollGeneration;
        var mode = scrollModeOf(event);
        if (intercepted && (mode === 'manual' || mode === 'after-transition')) {
            return;
        }
        applyScrollForURL(url, restoreY);
    }
    var transitionState = null;
    var currentNavigateEvent = null;
    class NavigationTransition {
        constructor(from, to, navigationType, finished, committed) {
            this.__from = from;
            this.__to = to;
            this.__navigationType = navigationType;
            this.__finished = finished;
            this.__committed = committed;
        }
        get from() { return this.__from; }
        get to() { return this.__to; }
        get navigationType() { return this.__navigationType; }
        get finished() { return this.__finished; }
        get committed() { return this.__committed; }
    }
    Object.defineProperty(NavigationTransition.prototype, Symbol.toStringTag, {
        value: 'NavigationTransition', configurable: true
    });
    function prepareTransition(event) {
        if (event.__intercepted !== true)
            return null;
        if (event.__transition !== undefined)
            return event.__transition;
        var resolveFinished;
        var rejectFinished;
        var finished = new Promise(function (resolve, reject) {
            resolveFinished = resolve;
            rejectFinished = reject;
        });
        finished.catch(function () { });
        var resolveCommitted;
        var rejectCommitted;
        var committed = new Promise(function (resolve, reject) {
            resolveCommitted = resolve;
            rejectCommitted = reject;
        });
        committed.catch(function () { });
        var transition = new NavigationTransition(event.__fromEntry || null, event.__destination, event.__navigationType, finished, committed);
        event.__transition = transition;
        event.__transitionResolve = resolveFinished;
        event.__transitionReject = rejectFinished;
        event.__transitionResolveCommitted = resolveCommitted;
        event.__transitionRejectCommitted = rejectCommitted;
        transitionState = transition;
        return transition;
    }
    function resolveTransitionCommitted(event, entry) {
        if (event !== null && event !== undefined &&
            typeof event.__transitionResolveCommitted === 'function') {
            (event.__transitionResolveCommitted)(entry);
        }
    }
    function rejectTransitionCommitted(event, error) {
        if (event !== null && event !== undefined &&
            typeof event.__transitionRejectCommitted === 'function') {
            (event.__transitionRejectCommitted)(error);
        }
    }
    function clearTransition(event) {
        if (event.__transition !== undefined && transitionState === event.__transition) {
            transitionState = null;
        }
    }
    function focusGenerationNow() {
        if (typeof globalThis.__zipFocusGeneration === 'function') {
            return Number(globalThis.__zipFocusGeneration()) || 0;
        }
        return 0;
    }
    function resetFocusForEvent(event) {
        if (event.__intercepted !== true || event.__focusReset === 'manual') {
            return;
        }
        if (event.__focusGeneration !== focusGenerationNow()) {
            return;
        }
        var document_ = globalThis.document;
        if (document_ === null || document_ === undefined)
            return;
        var active = null;
        try {
            active = document_.activeElement;
        }
        catch (error) { }
        if (active === null || active === undefined || active === document_.body) {
            return;
        }
        if (typeof globalThis.__zipSetFocus === 'function') {
            try {
                globalThis.__zipSetFocus(active, false);
            }
            catch (error) { }
        }
    }
    function detachedNavigationWindow() {
        var frameElement = globalThis.frameElement;
        return frameElement !== undefined && frameElement !== null &&
            typeof frameElement === 'object' && frameElement.isConnected === false;
    }
    function opaqueOriginDocument() {
        if (globalThis.__zipOpaqueOrigin === true)
            return true;
        try {
            var location = globalThis.location;
            var href = location && typeof location.href === 'string'
                ? location.href : address();
            if (/^data:/i.test(href))
                return true;
            if (/^(about|blob):/i.test(href))
                return false;
            if (location && location.origin === 'null')
                return true;
            if (globalThis.origin === 'null')
                return true;
        }
        catch (error) { }
        return false;
    }
    function navigationBaseURL() {
        try {
            var document_ = globalThis.document;
            if (document_ && typeof document_.baseURI === 'string' &&
                document_.baseURI !== '' && document_.baseURI !== 'about:blank') {
                return document_.baseURI;
            }
        }
        catch (error) { }
        return address();
    }
    function navigationBlocked() {
        if (detachedNavigationWindow())
            return true;
        try {
            return typeof globalThis.__zipUnloading === 'function' &&
                globalThis.__zipUnloading() === true;
        }
        catch (error) {
            return false;
        }
    }
    function blockedResult() {
        return rejectedResult(new DOMException('The document is not fully active', 'InvalidStateError'));
    }
    function applyPrecommitHandlers(event) {
        if (event.__hasPrecommit !== true)
            return;
        event.__precommitOpen = true;
        event.__precommitPromises = [];
        var closed = false;
        var controller = {
            redirect: function (url, options) {
                if (event.__precommitOpen !== true) {
                    throw new DOMException('The navigation is no longer waiting to commit', 'InvalidStateError');
                }
                if (detachedNavigationWindow()) {
                    throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
                }
                if (event.__navigationType === 'traverse' ||
                    event.__navigationType === 'reload') {
                    throw new DOMException('This navigation cannot be redirected', 'InvalidStateError');
                }
                var resolved = resolveTarget(url, navigationBaseURL());
                if (resolved === null) {
                    throw new DOMException('The URL is not valid', 'SyntaxError');
                }
                if (!sameOrigin(resolved.href, address())) {
                    throw new DOMException('The URL is not same origin with the document', 'SecurityError');
                }
                var record = event.__destination.__record;
                var newInfo = undefined;
                var hasNewInfo = false;
                var newState = undefined;
                var hasNewState = false;
                var newHistory = undefined;
                if (options && typeof options === 'object') {
                    if ('info' in options && options.info !== undefined) {
                        newInfo = options.info;
                        hasNewInfo = true;
                    }
                    if ('state' in options && options.state !== undefined) {
                        if ((typeof WritableStream === 'function' &&
                            options.state instanceof WritableStream) ||
                            (typeof SharedArrayBuffer === 'function' &&
                                options.state instanceof SharedArrayBuffer)) {
                            throw new DOMException('The state could not be cloned', 'DataCloneError');
                        }
                        if (typeof structuredClone === 'function') {
                            try {
                                newState = structuredClone(options.state);
                            }
                            catch (error) {
                                throw new DOMException('The state could not be cloned', 'DataCloneError');
                            }
                        }
                        else {
                            newState = copyState(options.state);
                        }
                        hasNewState = true;
                    }
                    if (options.history === 'push' || options.history === 'replace') {
                        newHistory = options.history;
                    }
                    else if (options.history !== undefined) {
                        throw new TypeError('Invalid history value');
                    }
                }
                if (resolved.href === address()) {
                    throw new DOMException('The URL is the same as the current URL', 'InvalidStateError');
                }
                record.url = resolved.href;
                if (hasNewInfo) {
                    event.__info = newInfo;
                }
                if (hasNewState) {
                    record.state = newState;
                    if (event.__fromAPI === true) {
                        event.__redirectState = newState;
                    }
                }
                if (newHistory !== undefined) {
                    event.__redirectHistory = newHistory;
                }
            },
            addHandler: function (handler) {
                if (event.__precommitOpen !== true) {
                    throw new DOMException('The navigation is no longer waiting to commit', 'InvalidStateError');
                }
                if (detachedNavigationWindow()) {
                    throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
                }
                if (typeof handler !== 'function') {
                    throw new TypeError('The handler must be a function');
                }
                event.__handlers.push(handler);
                return Promise.resolve();
            }
        };
        var list = event.__precommitHandlers.slice();
        for (var index = 0; index < list.length; index++) {
            var detachedPrecommit = detachedRealmError(list[index] || detachedNavigationWindow());
            if (detachedPrecommit !== null) {
                event.__precommitPromises.push(Promise.reject(detachedPrecommit));
                continue;
            }
            try {
                var result = list[index].call(undefined, controller);
                if (result !== undefined) {
                    event.__precommitPromises.push(Promise.resolve(result));
                }
            }
            catch (error) {
                event.__precommitPromises.push(Promise.reject(error));
            }
        }
    }
    function detachedRealmError(handler) {
        if (handler === true) {
            return new Error('The navigation window is detached');
        }
        if (typeof handler !== 'function')
            return null;
        if (detachedNavigationWindow()) {
            return new Error('The navigation window is detached');
        }
        try {
            var list = globalThis.__zipDetachedWindows;
            if (!Array.isArray(list))
                return null;
            for (var index = 0; index < list.length; index++) {
                var view = list[index];
                if (view === null || view === undefined)
                    continue;
                var detached = view.__zipFrameActive === false;
                if (!detached) {
                    try {
                        detached = view.frameElement !== null &&
                            view.frameElement !== undefined &&
                            view.frameElement.isConnected === false;
                    }
                    catch (error) {
                        detached = true;
                    }
                }
                if (!detached)
                    continue;
                try {
                    if (typeof view.Function === 'function' && handler instanceof view.Function) {
                        return new Error('The handler belongs to a detached window');
                    }
                }
                catch (error) { }
            }
        }
        catch (error) { }
        return null;
    }
    function runHandlers(handlers) {
        if (handlers.length === 0)
            return Promise.resolve();
        var index = 0;
        function next() {
            while (index < handlers.length) {
                var handler = handlers[index++];
                var detached = detachedRealmError(handler);
                if (detached !== null) {
                    return Promise.reject(detached);
                }
                var result;
                try {
                    result = handler.call(undefined);
                }
                catch (error) {
                    return Promise.reject(error);
                }
                if (result !== undefined && result !== null &&
                    (typeof result === 'object' || typeof result === 'function') &&
                    typeof result.then === "function") {
                    return Promise.resolve(result).then(next);
                }
            }
            return Promise.resolve();
        }
        return next();
    }
    class Navigation extends EventTarget {
        constructor() {
            super();
        }
        get currentEntry() {
            if (opaqueOriginDocument())
                return null;
            return entries[current] || null;
        }
        get activation() {
            if (!activationInitialized) {
                activationInitialized = true;
                var frameElement = globalThis.frameElement;
                if (frameElement === undefined || frameElement === null) {
                    activationState = new NavigationActivation(entries[current] || null, null, 'push');
                }
                else if (globalThis.__zipInitialJavascriptUrl === true) {
                    activationState = new NavigationActivation(entries[current] || null, null, 'replace');
                }
            }
            return activationState;
        }
        entries() {
            if (opaqueOriginDocument())
                return [];
            return entries.slice();
        }
        get canGoBack() {
            return !opaqueOriginDocument() && current > 0;
        }
        get canGoForward() {
            return !opaqueOriginDocument() && current < entries.length - 1;
        }
        get transition() {
            return transitionState;
        }
        updateCurrentEntry(options) {
            if (options === null || typeof options !== 'object' || !('state' in options)) {
                throw new TypeError("Failed to execute 'updateCurrentEntry': state is required");
            }
            var doc = globalThis.document;
            var frameElement = globalThis.frameElement;
            var frameDetached = frameElement !== undefined && frameElement !== null &&
                typeof frameElement === 'object' && frameElement.isConnected === false;
            var originText = typeof globalThis.origin === 'string' ? globalThis.origin : '';
            var locationOrigin = globalThis.location && typeof globalThis.location.origin === 'string'
                ? globalThis.location.origin : '';
            if (globalThis.__zipFrameActive === false || frameDetached ||
                globalThis.__zipOpaqueOrigin === true || opaqueOriginDocument() ||
                originText === 'null' || locationOrigin === 'null' ||
                (doc && typeof doc.URL === 'string' && doc.URL === 'about:blank')) {
                throw new DOMException('The document cannot update its navigation entry', 'InvalidStateError');
            }
            var state = options.state;
            if (isUnserializableState(state)) {
                throw new DOMException('The state could not be cloned', 'DataCloneError');
            }
            var cloned = state;
            if (typeof structuredClone === 'function') {
                try {
                    cloned = structuredClone(state);
                }
                catch (error) {
                    throw new DOMException('The state could not be cloned', 'DataCloneError');
                }
            }
            var entry = entries[current];
            var before = entry;
            RECORDS.get(entry).state = cloned;
            dispatchCurrentEntryChange(this, null, before);
        }
        navigate(url, options) {
            var init = options && typeof options === 'object' ? options : {};
            if (opaqueOriginDocument()) {
                abortOngoing();
                return neverResult();
            }
            var resolved = resolveTarget(url, navigationBaseURL());
            if (resolved === null) {
                return rejectedResult(new DOMException("Failed to execute 'navigate': Invalid URL", 'SyntaxError'));
            }
            if (resolved.url.protocol === 'file:' &&
                String(address()).slice(0, 5).toLowerCase() !== 'file:') {
                return rejectedResult(abortError('The navigation to the file URL was blocked'));
            }
            if (initialAboutBlankDocument()) {
                if (init.history === 'push') {
                    return rejectedResult(new DOMException('Cannot push a navigation on the initial about:blank document', 'NotSupportedError'));
                }
                abortOngoing();
                var here = address();
                var rawTarget = String(url);
                var fragmentOnly = rawTarget.length > 0 && rawTarget.charAt(0) === '#';
                var sameDoc = fragmentOnly || (sameDocumentURL(resolved.href, here) &&
                    !(resolved.href === here && fragmentOf(here) === ''));
                if (!sameDoc) {
                    var blankFrame = globalThis.frameElement;
                    if (blankFrame !== undefined && blankFrame !== null &&
                        typeof blankFrame === 'object') {
                        navigateFrameElement(blankFrame, resolved.href, { mode: 'replace' });
                    }
                }
                return neverResult();
            }
            return this.__move('push', resolved.href, init);
        }
        back(options) {
            var init = options && typeof options === 'object' ? options : {};
            if (opaqueOriginDocument()) {
                return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
            }
            if (current === 0) {
                return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
            }
            return this.__traverse(current - 1, init);
        }
        reload(options) {
            var init = options && typeof options === 'object'
                ? options
                : {};
            if (opaqueOriginDocument()) {
                abortOngoing();
                return neverResult();
            }
            var hasState = 'state' in init && init.state !== undefined;
            var suppliedState;
            if (hasState) {
                if (isUnserializableState(init.state)) {
                    return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
                }
                try {
                    suppliedState = typeof structuredClone === 'function'
                        ? structuredClone(init.state) : copyState(init.state);
                }
                catch (error) {
                    return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
                }
            }
            else if (isUnserializableState(init.state)) {
                return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
            }
            if (navigationBlocked())
                return blockedResult();
            if (initialAboutBlankDocument()) {
                abortOngoing();
                return neverResult();
            }
            abortOngoing();
            var generation = ++navigationGeneration;
            var entry = entries[current];
            var record = RECORDS.get(entry);
            var here = address();
            var destinationRecord = {
                url: here,
                key: '',
                id: '',
                index: -1,
                state: hasState ? copyState(suppliedState) : copyState(record.state),
                sameDocument: false,
                detached: false
            };
            var event = this.__navigateEvent('reload', destinationRecord, {
                canIntercept: true,
                cancelable: true,
                userInitiated: init.userInitiated === true,
                hashChange: false,
                info: init.info,
                fresh: true
            });
            event.__fromAPI = true;
            event.__fromEntry = entry;
            var outcome = this.__dispatchNavigate(event);
            if (outcome.canceled) {
                return rejectedResult(outcome.error);
            }
            if (generation !== navigationGeneration) {
                return rejectedResult(abortError('The navigation was aborted'));
            }
            var intercepted = event.__intercepted === true;
            if (intercepted)
                prepareTransition(event);
            var self = this;
            if (event.__hasPrecommit === true) {
                return this.__finishDeferred(event, function () {
                    if (intercepted)
                        dispatchCurrentEntryChange(self, 'reload', entry);
                    prepareScroll(event, here, undefined, intercepted);
                    return entry;
                });
            }
            if (intercepted) {
                if (hasState)
                    record.state = copyState(suppliedState);
                dispatchCurrentEntryChange(this, 'reload', entry);
            }
            var frameElement = globalThis.frameElement;
            var inFrame = frameElement !== undefined && frameElement !== null &&
                typeof frameElement === 'object';
            if (!intercepted && inFrame &&
                navigateFrameElement(frameElement, here, {
                    mode: 'reload',
                    hasState: hasState,
                    state: hasState ? copyState(suppliedState) : undefined
                })) {
                return pendingResult(event);
            }
            prepareScroll(event, here, undefined, intercepted);
            return this.__finishIntercept(event, entry);
        }
        forward(options) {
            var init = options && typeof options === 'object' ? options : {};
            if (opaqueOriginDocument()) {
                return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
            }
            if (current >= entries.length - 1) {
                return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
            }
            return this.__traverse(current + 1, init);
        }
        traverseTo(key, options) {
            var init = options && typeof options === 'object' ? options : {};
            if (opaqueOriginDocument()) {
                return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
            }
            for (var index = 0; index < entries.length; index++) {
                if (RECORDS.get(entries[index]).key === String(key)) {
                    return this.__traverse(index, init);
                }
            }
            return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
        }
        __traverse(index, init) {
            if (navigationBlocked())
                return blockedResult();
            if (activeIntercept !== null && !activeIntercept.done &&
                activeIntercept.traverseIndex === index &&
                activeIntercept.committed && activeIntercept.finished) {
                return {
                    committed: activeIntercept.committed,
                    finished: activeIntercept.finished
                };
            }
            abortOngoing();
            var self = this;
            var resolveCommitted;
            var rejectCommitted;
            var resolveFinished;
            var rejectFinished;
            var committed = new Promise(function (resolve, reject) {
                resolveCommitted = resolve;
                rejectCommitted = reject;
            });
            var finished = new Promise(function (resolve, reject) {
                resolveFinished = resolve;
                rejectFinished = reject;
            });
            committed.catch(function () { });
            finished.catch(function () { });
            var record = {
                event: null,
                resolve: resolveFinished,
                reject: rejectFinished,
                rejectCommitted: rejectCommitted,
                committed: committed,
                finished: finished,
                traverseIndex: index,
                done: false,
                pending: true,
                scheduled: true
            };
            activeIntercept = record;
            var pre = {
                committed: committed,
                finished: finished,
                resolveCommitted: resolveCommitted,
                rejectCommitted: rejectCommitted,
                resolveFinished: resolveFinished,
                rejectFinished: rejectFinished,
                record: record
            };
            var begin = function () {
                if (record.done)
                    return;
                var generation = ++navigationGeneration;
                var destination = entries[index];
                var rec = RECORDS.get(destination);
                var before = entries[current];
                var beforeRecord = RECORDS.get(before);
                var frameElement = globalThis.frameElement;
                var inFrame = frameElement !== undefined && frameElement !== null &&
                    typeof frameElement === 'object';
                var sameDocument = rec.sameDocument !== false &&
                    beforeRecord.sameDocument !== false;
                var hashChange = sameDocument &&
                    fragmentOf(rec.url) !== fragmentOf(beforeRecord.url);
                if (!sameDocument)
                    fireBeforeUnload();
                var traverseDestination = rec;
                if (rec.state !== undefined) {
                    traverseDestination = {
                        url: rec.url,
                        key: '',
                        id: '',
                        index: -1,
                        state: copyState(rec.state),
                        sameDocument: rec.sameDocument,
                        detached: false
                    };
                }
                var event = self.__navigateEvent('traverse', traverseDestination, {
                    canIntercept: sameDocument,
                    cancelable: sameDocument && !inFrame,
                    userInitiated: init.userInitiated === true,
                    hashChange: hashChange,
                    info: init.info
                });
                event.__fromAPI = true;
                event.__fromEntry = before;
                record.event = event;
                var outcome = self.__dispatchNavigate(event);
                if (outcome.canceled) {
                    if (!record.done) {
                        record.done = true;
                        if (activeIntercept === record)
                            activeIntercept = null;
                        rejectCommitted(outcome.error);
                        rejectFinished(outcome.error);
                    }
                    return;
                }
                if (record.done)
                    return;
                if (generation !== navigationGeneration) {
                    record.done = true;
                    if (activeIntercept === record)
                        activeIntercept = null;
                    var aborted = abortError('The navigation was aborted');
                    rejectCommitted(aborted);
                    rejectFinished(aborted);
                    return;
                }
                var intercepted = event.__intercepted === true;
                if (intercepted)
                    prepareTransition(event);
                if (!sameDocument && !intercepted && inFrame &&
                    navigateFrameElement(frameElement, rec.url, {
                        mode: 'traverse',
                        targetIndex: index
                    })) {
                    record.event = event;
                    activeIntercept = record;
                    return;
                }
                var commitTraverse = function () {
                    if (!sameDocument) {
                        beforeRecord.scrollY = currentScrollY();
                        current = index;
                        reindex();
                        commitLocation(rec.url);
                        if (intercepted) {
                            prepareScroll(event, rec.url, rec.scrollY, intercepted);
                            dispatchCurrentEntryChange(self, 'traverse', before);
                        }
                        else {
                            setTargetFragment(rec.url);
                        }
                        return destination;
                    }
                    beforeRecord.scrollY = currentScrollY();
                    current = index;
                    reindex();
                    commitLocation(rec.url);
                    if (typeof globalThis.__zipHistorySetIndex === 'function') {
                        globalThis.__zipHistorySetIndex(index);
                    }
                    if (intercepted) {
                        if (typeof pre.resolveCommitted === 'function') {
                            pre.resolveCommitted(destination);
                        }
                        resolveTransitionCommitted(event, destination);
                        dispatchCurrentEntryChange(self, 'traverse', before);
                    }
                    var stateText = typeof globalThis.__zipHistoryCurrentStateText === 'function'
                        ? globalThis.__zipHistoryCurrentStateText() : '';
                    if (typeof globalThis.__zipDispatchPopState === 'function') {
                        globalThis.__zipDispatchPopState(stateText);
                    }
                    prepareScroll(event, rec.url, rec.scrollY, intercepted);
                    if (hashChange) {
                        dispatchHashChange(beforeRecord.url, rec.url);
                    }
                    if (!intercepted) {
                        Promise.resolve().then(function () {
                            dispatchCurrentEntryChange(self, 'traverse', before);
                        });
                    }
                    return destination;
                };
                if (event.__hasPrecommit === true) {
                    self.__finishDeferred(event, commitTraverse, pre);
                    return;
                }
                var entry = commitTraverse();
                self.__finishIntercept(event, entry, pre);
            };
            if (typeof setTimeout === 'function') {
                setTimeout(begin, 0);
            }
            else {
                Promise.resolve().then(begin);
            }
            return { committed: committed, finished: finished };
        }
        __startFinish(event, entry, record, resolveFinished, rejectFinished) {
            var self = this;
            function success() {
                if (record.done)
                    return;
                record.done = true;
                if (activeIntercept === record)
                    activeIntercept = null;
                if (event.__scrollMode === 'after-transition' && event.__scrollDone !== true &&
                    event.__scrollGeneration === scrollGeneration) {
                    event.__scrollDone = true;
                    applyScrollForURL(event.__destination.url, event.__scrollRestore);
                }
                resetFocusForEvent(event);
                event.__finished = true;
                self.dispatchEvent(trustEvent(new Event('navigatesuccess')));
                clearTransition(event);
                if (typeof event.__resolveCommitted === 'function') {
                    event.__resolveCommitted(entry);
                }
                resolveFinished(entry);
                if (typeof event.__transitionResolve === 'function') {
                    event.__transitionResolve(undefined);
                }
            }
            function failure(error) {
                if (record.done)
                    return;
                record.done = true;
                if (activeIntercept === record)
                    activeIntercept = null;
                event.__finished = true;
                if (event.__zipController !== null && event.__zipController !== undefined &&
                    event.__zipController.signal.aborted !== true) {
                    try {
                        event.__zipController.abort(error);
                    }
                    catch (ignored) { }
                }
                resetFocusForEvent(event);
                self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
                clearTransition(event);
                if (typeof event.__rejectCommitted === 'function') {
                    event.__rejectCommitted(error);
                }
                rejectFinished(error);
                if (typeof event.__transitionReject === 'function') {
                    event.__transitionReject(error);
                }
            }
            var handlers = event.__handlers || [];
            if (event.__intercepted === true || event.__hasPrecommit === true) {
                if (handlers.length > 0) {
                    var chain;
                    try {
                        chain = runHandlers(handlers);
                    }
                    catch (error) {
                        chain = Promise.reject(error);
                    }
                    Promise.resolve(chain).then(success, failure);
                }
                else {
                    Promise.resolve().then(success);
                }
            }
            else {
                Promise.resolve().then(success);
            }
        }
        __finishIntercept(event, entry, pre) {
            if (pre === undefined || pre === null) {
                if (isCrossDocumentNonIntercept(event)) {
                    return pendingResult(event);
                }
            }
            var committed;
            var finished;
            var resolveFinished;
            var rejectFinished;
            var record;
            if (pre !== undefined && pre !== null) {
                committed = pre.committed;
                finished = pre.finished;
                resolveFinished = pre.resolveFinished;
                rejectFinished = pre.rejectFinished;
                record = pre.record;
                record.event = event;
                if (record.done)
                    return { committed: committed, finished: finished };
                activeIntercept = record;
                record.pending = false;
                prepareTransition(event);
                pre.resolveCommitted(entry);
                resolveTransitionCommitted(event, entry);
            }
            else {
                finished = new Promise(function (resolve, reject) {
                    resolveFinished = resolve;
                    rejectFinished = reject;
                });
                finished.catch(function () { });
                var rejectCommitted;
                if (event.__intercepted === true) {
                    committed = Promise.resolve(entry);
                }
                else {
                    var resolveCommitted;
                    committed = new Promise(function (resolve, reject) {
                        resolveCommitted = resolve;
                        rejectCommitted = reject;
                    });
                    committed.catch(function () { });
                    event.__resolveCommitted = resolveCommitted;
                    event.__rejectCommitted = rejectCommitted;
                    if (!isCrossDocumentNonIntercept(event)) {
                        resolveCommitted(entry);
                    }
                }
                prepareTransition(event);
                if (event.__intercepted === true) {
                    resolveTransitionCommitted(event, entry);
                }
                record = {
                    event: event,
                    resolve: resolveFinished,
                    reject: rejectFinished,
                    rejectCommitted: rejectCommitted,
                    done: false
                };
                activeIntercept = record;
            }
            this.__startFinish(event, entry, record, resolveFinished, rejectFinished);
            return { committed: committed, finished: finished };
        }
        __finishDeferred(event, commit, pre) {
            var self = this;
            var resolveCommitted;
            var rejectCommitted;
            var resolveFinished;
            var rejectFinished;
            var committed;
            var finished;
            var record;
            if (pre !== undefined && pre !== null) {
                committed = pre.committed;
                finished = pre.finished;
                resolveCommitted = pre.resolveCommitted;
                rejectCommitted = pre.rejectCommitted;
                resolveFinished = pre.resolveFinished;
                rejectFinished = pre.rejectFinished;
                record = pre.record;
                record.event = event;
                record.pending = true;
                if (record.done)
                    return { committed: committed, finished: finished };
                activeIntercept = record;
                prepareTransition(event);
            }
            else {
                committed = new Promise(function (resolve, reject) {
                    resolveCommitted = resolve;
                    rejectCommitted = reject;
                });
                finished = new Promise(function (resolve, reject) {
                    resolveFinished = resolve;
                    rejectFinished = reject;
                });
                committed.catch(function () { });
                finished.catch(function () { });
                prepareTransition(event);
                record = {
                    event: event,
                    resolve: resolveFinished,
                    reject: rejectFinished,
                    rejectCommitted: rejectCommitted,
                    done: false,
                    pending: true
                };
                activeIntercept = record;
            }
            var promises = event.__precommitPromises || [];
            var wait = promises.length === 0 ? Promise.resolve() : Promise.all(promises);
            wait.then(function () {
                if (record.done)
                    return;
                var entry;
                try {
                    entry = commit();
                }
                catch (error) {
                    record.done = true;
                    if (activeIntercept === record)
                        activeIntercept = null;
                    event.__precommitOpen = false;
                    event.__finished = true;
                    resetFocusForEvent(event);
                    self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
                    rejectCommitted(error);
                    rejectTransitionCommitted(event, error);
                    rejectFinished(error);
                    return;
                }
                event.__precommitOpen = false;
                record.pending = false;
                if (record.done)
                    return;
                resolveCommitted(entry);
                resolveTransitionCommitted(event, entry);
                self.__startFinish(event, entry, record, resolveFinished, rejectFinished);
            }, function (error) {
                if (record.done)
                    return;
                record.done = true;
                if (activeIntercept === record)
                    activeIntercept = null;
                event.__precommitOpen = false;
                event.__finished = true;
                if (event.__zipController !== null && event.__zipController !== undefined) {
                    try {
                        event.__zipController.abort(error);
                    }
                    catch (ignored) { }
                }
                resetFocusForEvent(event);
                self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
                rejectCommitted(error);
                rejectTransitionCommitted(event, error);
                rejectFinished(error);
            });
            return { committed: committed, finished: finished };
        }
        __move(type, url, init) {
            if (isUnserializableState(init.state)) {
                return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
            }
            if (navigationBlocked())
                return blockedResult();
            abortOngoing();
            var generation = ++navigationGeneration;
            var before = entries[current];
            var beforeRecord = RECORDS.get(before);
            var here = address();
            var sameDocument = sameDocumentURL(url, here) &&
                !(url === here && fragmentOf(here) === '');
            var mode = init.history === 'replace' || init.history === 'push'
                ? init.history : 'auto';
            if (mode === 'auto') {
                mode = url === beforeRecord.url ||
                    (sameDocument && globalThis.__zipDocumentLoaded !== true) ? 'replace' : 'push';
            }
            var history = mode === 'replace' ? 'replace' : 'push';
            var navigationType = history;
            var key = history === 'replace' ? beforeRecord.key : uuid();
            var id = uuid();
            var index = history === 'replace' ? current : current + 1;
            var provisional = createEntry(url, key, id, init.state, sameDocument);
            if (navigationBlocked())
                return blockedResult();
            var provisionalRecord = RECORDS.get(provisional);
            provisionalRecord.index = index;
            var destinationRecord = {
                url: url,
                key: '',
                id: '',
                index: -1,
                state: copyState(init.state),
                sameDocument: sameDocument,
                detached: false
            };
            var event = this.__navigateEvent(navigationType, destinationRecord, {
                canIntercept: sameDocument || sameOrigin(url, here),
                cancelable: true,
                userInitiated: init.userInitiated === true,
                hashChange: sameDocument && fragmentOf(url) !== fragmentOf(here),
                info: init.info,
                sourceElement: init.sourceElement,
                downloadRequest: init.downloadRequest,
                formData: init.formData,
                fresh: true
            });
            event.__fromAPI = true;
            event.__fromEntry = before;
            var outcome = this.__dispatchNavigate(event);
            if (outcome.canceled) {
                return rejectedResult(outcome.error);
            }
            if (detachedNavigationWindow()) {
                var detachedError = abortError('The navigation was aborted');
                if (event.__zipController !== null && event.__zipController !== undefined &&
                    event.__zipController.signal.aborted !== true) {
                    try {
                        event.__zipController.abort(detachedError);
                    }
                    catch (ignored) { }
                }
                this.dispatchEvent(navigateErrorEvent(detachedError, event.__zipAddress));
                return rejectedResult(detachedError);
            }
            if (generation !== navigationGeneration) {
                return rejectedResult(abortError('The navigation was aborted'));
            }
            var intercepted = event.__intercepted === true;
            if (intercepted)
                prepareTransition(event);
            var self = this;
            var commitMove = function () {
                var finalURL = event.__destination.__record.url;
                var finalType = event.__redirectHistory === 'push' ||
                    event.__redirectHistory === 'replace' ? event.__redirectHistory : history;
                var finalState = event.__fromAPI === true
                    ? event.__destination.__record.state : init.state;
                var finalKey = finalType === history ? key
                    : (finalType === 'replace' ? beforeRecord.key : uuid());
                var finalId = finalType === history ? id : uuid();
                if (!sameDocument) {
                    var frameElement = globalThis.frameElement;
                    var inFrame = frameElement !== undefined && frameElement !== null &&
                        typeof frameElement === 'object';
                    if (!intercepted && inFrame &&
                        navigateFrameElement(frameElement, finalURL, {
                            mode: finalType,
                            state: finalState
                        })) {
                        return provisional;
                    }
                    beforeRecord.scrollY = currentScrollY();
                    var crossEntry = createEntry(finalURL, finalKey, finalId, finalState, intercepted);
                    var crossRemoved = [];
                    if (finalType === 'replace') {
                        beforeRecord.index = -1;
                        entries[current] = crossEntry;
                        crossRemoved.push(before);
                    }
                    else {
                        crossRemoved = truncateEntries(current + 1);
                        entries.push(crossEntry);
                        current = entries.length - 1;
                    }
                    reindex();
                    commitLocation(finalURL);
                    syncHistoryEntry(finalURL, finalState, finalType);
                    if (intercepted) {
                        dispatchCurrentEntryChange(self, finalType, before);
                        disposeEntries(crossRemoved);
                    }
                    prepareScroll(event, finalURL, undefined, intercepted);
                    return entries[current];
                }
                beforeRecord.scrollY = currentScrollY();
                var entry = createEntry(finalURL, finalKey, finalId, finalState, true);
                var removed = [];
                if (finalType === 'replace') {
                    beforeRecord.index = -1;
                    entries[current] = entry;
                    removed.push(before);
                }
                else {
                    removed = truncateEntries(current + 1);
                    entries.push(entry);
                    current = entries.length - 1;
                }
                reindex();
                commitLocation(finalURL);
                syncHistoryEntry(finalURL, finalState, finalType);
                prepareScroll(event, finalURL, undefined, intercepted);
                dispatchCurrentEntryChange(self, finalType, before);
                disposeEntries(removed);
                return entries[current];
            };
            if (event.__hasPrecommit === true) {
                return this.__finishDeferred(event, commitMove);
            }
            var entry = commitMove();
            return this.__finishIntercept(event, entry);
        }
        __navigateEvent(navigationType, record, fields) {
            var controller = typeof AbortController === 'function' ? new AbortController() : null;
            var destination = new NavigationDestination(record);
            var event = new NavigateEvent('navigate', {
                cancelable: fields.cancelable,
                navigationType: navigationType,
                destination: destination,
                canIntercept: fields.canIntercept,
                userInitiated: fields.userInitiated,
                hashChange: fields.hashChange,
                signal: controller === null ? undefined : controller.signal,
                info: fields.info,
                sourceElement: fields.sourceElement,
                downloadRequest: fields.downloadRequest,
                formData: fields.formData
            });
            event.__trusted = true;
            event.__focusGeneration = focusGenerationNow();
            trustEvent(event);
            Object.defineProperty(event, '__zipController', { value: controller, configurable: true });
            Object.defineProperty(event, '__zipWindow', { value: globalThis, configurable: true });
            Object.defineProperty(event, '__zipAddress', { value: address(), configurable: true });
            return event;
        }
        __dispatchNavigate(event) {
            var controller = event.__zipController;
            currentNavigateEvent = event;
            try {
                this.dispatchEvent(event);
            }
            finally {
                currentNavigateEvent = null;
            }
            event.__dispatchComplete = true;
            if (event.defaultPrevented) {
                if (controller !== null) {
                    controller.abort();
                }
                var reason = abortError('The navigation was aborted');
                var self = this;
                var addressText = event.__zipAddress;
                Promise.resolve().then(function () {
                    self.dispatchEvent(navigateErrorEvent(reason, addressText));
                });
                return { canceled: true, error: reason };
            }
            applyPrecommitHandlers(event);
            return { canceled: false };
        }
    }
    handlerProperty(Navigation.prototype, 'navigate');
    handlerProperty(Navigation.prototype, 'navigatesuccess');
    handlerProperty(Navigation.prototype, 'navigateerror');
    handlerProperty(Navigation.prototype, 'currententrychange');
    Object.defineProperty(Navigation.prototype, Symbol.toStringTag, {
        value: 'Navigation', configurable: true
    });
    function pendingResult(event) {
        var resolveCommitted;
        var rejectCommitted;
        var resolveFinished;
        var rejectFinished;
        var committed = new Promise(function (resolve, reject) {
            resolveCommitted = resolve;
            rejectCommitted = reject;
        });
        var finished = new Promise(function (resolve, reject) {
            resolveFinished = resolve;
            rejectFinished = reject;
        });
        committed.catch(function () { });
        finished.catch(function () { });
        var record = {
            event: event,
            resolve: resolveFinished,
            reject: rejectFinished,
            rejectCommitted: rejectCommitted,
            done: false
        };
        activeIntercept = record;
        return { committed: committed, finished: finished };
    }
    function isCrossDocumentNonIntercept(event) {
        return event.__intercepted !== true && event.__destination !== undefined &&
            event.__destination !== null && event.__destination.sameDocument === false;
    }
    function neverResult() {
        var never = function () { };
        return { committed: new Promise(never), finished: new Promise(never) };
    }
    function initialAboutBlankDocument() {
        return globalThis.__zipInitialAboutBlank === true;
    }
    function rejectedResult(error) {
        var committed = Promise.reject(error);
        var finished = Promise.reject(error);
        committed.catch(function () { });
        finished.catch(function () { });
        return { committed: committed, finished: finished };
    }
    globalThis.Navigation = Navigation;
    globalThis.NavigationHistoryEntry = NavigationHistoryEntry;
    globalThis.NavigateEvent = NavigateEvent;
    globalThis.NavigationCurrentEntryChangeEvent = NavigationCurrentEntryChangeEvent;
    globalThis.NavigationDestination = NavigationDestination;
    globalThis.NavigationTransition = NavigationTransition;
    var instance = new Navigation();
    function syncHistoryEntry(url, state, type) {
        if (typeof globalThis.__zipHistorySync !== 'function')
            return;
        try {
            globalThis.__zipHistorySync(url, state === undefined ? null : state, type);
        }
        catch (error) { }
    }
    function dispatchHashChange(oldURL, newURL) {
        if (typeof setTimeout !== 'function')
            return;
        setTimeout(function () {
            var EventCtor = typeof globalThis.HashChangeEvent === 'function'
                ? globalThis.HashChangeEvent
                : (globalThis.__zipEventClass || globalThis.Event);
            if (typeof EventCtor !== 'function')
                return;
            var event = trustEvent(new EventCtor('hashchange', { bubbles: false, cancelable: false }));
            try {
                Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
                Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
            }
            catch (error) { }
            globalThis.dispatchEvent(event);
        }, 0);
    }
    function navigateFrameElement(frameElement, url, options) {
        var parentGlobal = globalThis.parent;
        if (parentGlobal !== null && parentGlobal !== undefined &&
            parentGlobal !== globalThis &&
            typeof parentGlobal.__zipNavigateFrameElement === 'function') {
            parentGlobal.__zipNavigateFrameElement(frameElement, url, options);
            return true;
        }
        if (typeof globalThis.__zipNavigateFrameElement === 'function') {
            globalThis.__zipNavigateFrameElement(frameElement, url, options);
            return true;
        }
        return false;
    }
    function navigateFromEnvironment(url, state, type, userInitiated, flags) {
        abortOngoing();
        var generation = ++navigationGeneration;
        flags = flags || {};
        var referrerPolicy = '';
        if (flags.sourceElement !== undefined && flags.sourceElement !== null &&
            typeof globalThis.__zipReferrerPolicyOf === 'function') {
            try {
                referrerPolicy = globalThis.__zipReferrerPolicyOf(flags.sourceElement);
            }
            catch (error) { }
        }
        if (referrerPolicy === '' && globalThis.frameElement &&
            typeof globalThis.__zipReferrerPolicyOf === 'function') {
            try {
                referrerPolicy = globalThis.__zipReferrerPolicyOf(globalThis.document);
            }
            catch (error) { }
        }
        var kind = type === 'replace' ? 'replace' : 'push';
        var here = address();
        var resolved = resolveTarget(url, here);
        var target = resolved === null ? here : resolved.href;
        var sameDocument = flags.crossDocument === true ? false :
            (flags.sameDocument === true || sameDocumentURL(target, here));
        if (target === here && flags.historyAPI !== true && flags.forcePush !== true) {
            sameDocument = false;
        }
        if (kind === 'push' && sameDocument && flags.historyAPI !== true &&
            flags.forcePush !== true && globalThis.__zipDocumentLoaded !== true) {
            kind = 'replace';
        }
        if (flags.replace === true ||
            (!userInitiated && flags.historyAPI !== true && target === here)) {
            kind = 'replace';
        }
        var suppressChange = stripHash(here) === 'about:blank' &&
            stripHash(target) === 'about:blank';
        var hashChange = flags.hashChange === false
            ? false
            : (sameDocument && fragmentOf(target) !== fragmentOf(here));
        var before = entries[current];
        var beforeRecord = RECORDS.get(before);
        var entryState = state;
        if (entryState === undefined && flags.carryState === true && sameDocument) {
            entryState = copyState(beforeRecord.state);
        }
        var key = kind === 'replace' ? beforeRecord.key : uuid();
        var id = uuid();
        var index = kind === 'replace' ? current : current + 1;
        var destinationRecord = {
            url: target,
            key: '',
            id: '',
            index: -1,
            state: copyState(entryState),
            sameDocument: sameDocument,
            detached: false
        };
        var frameElement = globalThis.frameElement;
        var inFrame = frameElement !== undefined && frameElement !== null &&
            typeof frameElement === 'object';
        var parentHref = null;
        if (inFrame) {
            try {
                if (globalThis.parent && globalThis.parent !== globalThis &&
                    globalThis.parent.location &&
                    typeof globalThis.parent.location.href === 'string') {
                    parentHref = globalThis.parent.location.href;
                }
            }
            catch (error) { }
        }
        if (inFrame && parentHref !== null && !sameDocument &&
            !sameOrigin(target, parentHref)) {
            if (navigateFrameElement(frameElement, target, {
                mode: kind,
                state: entryState,
                referrerPolicy: referrerPolicy,
                referrerUrl: here
            })) {
                return true;
            }
        }
        if (opaqueOriginDocument()) {
            if (!sameDocument) {
                if (inFrame && navigateFrameElement(frameElement, target, {
                    mode: kind,
                    state: entryState,
                    referrerPolicy: referrerPolicy,
                    referrerUrl: here
                })) {
                    return true;
                }
                return false;
            }
            if (flags.noScroll !== true) {
                beforeRecord.scrollY = currentScrollY();
            }
            var quietEntry = createEntry(target, kind === 'replace' ? beforeRecord.key : uuid(), uuid(), entryState, true);
            if (kind === 'replace') {
                beforeRecord.index = -1;
                entries[current] = quietEntry;
            }
            else {
                truncateEntries(current + 1);
                entries.push(quietEntry);
                current = entries.length - 1;
            }
            reindex();
            commitLocation(target);
            if (flags.skipHistorySync !== true) {
                syncHistoryEntry(target, entryState, kind);
            }
            setTargetFragment(target);
            return true;
        }
        var sourceElement = flags.sourceElement === undefined ? null : flags.sourceElement;
        if (sourceElement !== null && sourceElement !== undefined &&
            sourceElement.ownerDocument) {
            try {
                var sourceView = sourceElement.ownerDocument.defaultView;
                if (sourceView && (sourceView.__zipOpaqueOrigin === true ||
                    sourceView.origin === 'null' ||
                    (sourceView.location && sourceView.location.origin === 'null'))) {
                    sourceElement = null;
                }
                if (sourceElement !== null && sourceView && sourceView.location &&
                    typeof sourceView.location.origin === 'string' &&
                    sourceView.location.origin !== originOf(here) &&
                    sourceView.location.origin !== 'null') {
                    sourceElement = null;
                }
                if (sourceElement !== null && sourceView && sourceView.frameElement &&
                    typeof sourceView.frameElement.getAttribute === 'function' &&
                    (sourceView.frameElement.getAttribute('sandbox') !== null ||
                        sourceView.frameElement.getAttribute('srcdoc') !== null)) {
                    sourceElement = null;
                }
            }
            catch (error) { }
        }
        var event = instance.__navigateEvent(kind, destinationRecord, {
            canIntercept: sameDocument || sameOrigin(target, here),
            cancelable: true,
            userInitiated: userInitiated === true,
            hashChange: hashChange,
            info: flags.info,
            sourceElement: sourceElement,
            downloadRequest: flags.downloadRequest,
            formData: flags.formData,
            fresh: true
        });
        event.__fromEntry = before;
        var outcome = instance.__dispatchNavigate(event);
        if (outcome.canceled) {
            return false;
        }
        if (generation !== navigationGeneration) {
            return false;
        }
        var intercepted = event.__intercepted === true;
        if (!intercepted && flags.downloadRequest !== undefined &&
            flags.downloadRequest !== null) {
            var downloadError = abortError('The navigation was aborted');
            if (event.__zipController !== null && event.__zipController !== undefined &&
                event.__zipController.signal.aborted !== true) {
                try {
                    event.__zipController.abort(downloadError);
                }
                catch (ignored) { }
            }
            instance.dispatchEvent(navigateErrorEvent(downloadError, event.__zipAddress));
            return false;
        }
        if (intercepted)
            prepareTransition(event);
        var self = instance;
        var commitEnvironment = function () {
            var finalURL = event.__destination.__record.url;
            var finalType = event.__redirectHistory === 'push' ||
                event.__redirectHistory === 'replace' ? event.__redirectHistory : kind;
            var finalState = event.__fromAPI === true
                ? event.__destination.__record.state : entryState;
            var finalKey = finalType === kind ? key
                : (finalType === 'replace' ? beforeRecord.key : uuid());
            var finalId = finalType === kind ? id : uuid();
            var finalSuppress = stripHash(here) === 'about:blank' &&
                stripHash(finalURL) === 'about:blank';
            if (!sameDocument) {
                if (!intercepted && inFrame &&
                    navigateFrameElement(frameElement, finalURL, {
                        mode: finalType,
                        state: finalState,
                        referrerPolicy: referrerPolicy,
                        referrerUrl: here,
                        formSubmission: flags.formSubmission
                    })) {
                    return true;
                }
                if (flags.noScroll !== true) {
                    beforeRecord.scrollY = currentScrollY();
                }
                var crossEntry = createEntry(finalURL, finalKey, finalId, finalState, intercepted);
                var crossRemoved = [];
                if (finalType === 'replace') {
                    beforeRecord.index = -1;
                    entries[current] = crossEntry;
                    crossRemoved.push(before);
                }
                else {
                    crossRemoved = truncateEntries(current + 1);
                    entries.push(crossEntry);
                    current = entries.length - 1;
                }
                reindex();
                commitLocation(finalURL);
                if (flags.skipHistorySync !== true) {
                    syncHistoryEntry(finalURL, finalState, finalType);
                }
                if (intercepted && !finalSuppress) {
                    dispatchCurrentEntryChange(self, finalType, before);
                    disposeEntries(crossRemoved);
                }
                prepareScroll(event, finalURL, undefined, intercepted);
                self.__finishIntercept(event, entries[current]);
                return intercepted ? 'intercepted' : true;
            }
            if (flags.noScroll !== true) {
                beforeRecord.scrollY = currentScrollY();
            }
            var entry = createEntry(finalURL, finalKey, finalId, finalState, true);
            var removed = [];
            if (finalType === 'replace') {
                beforeRecord.index = -1;
                entries[current] = entry;
                removed.push(before);
            }
            else {
                removed = truncateEntries(current + 1);
                entries.push(entry);
                current = entries.length - 1;
            }
            reindex();
            commitLocation(finalURL);
            if (flags.skipHistorySync !== true) {
                syncHistoryEntry(finalURL, finalState, finalType);
            }
            if (flags.noScroll !== true) {
                prepareScroll(event, finalURL, undefined, intercepted);
            }
            else {
                setTargetFragment(finalURL);
            }
            if (!finalSuppress) {
                dispatchCurrentEntryChange(self, finalType, before);
                disposeEntries(removed);
            }
            self.__finishIntercept(event, entries[current]);
            if (hashChange && flags.noHashChangeEvent !== true) {
                dispatchHashChange(here, finalURL);
            }
            return intercepted ? 'intercepted' : true;
        };
        if (event.__hasPrecommit === true) {
            instance.__finishDeferred(event, commitEnvironment);
            return true;
        }
        return commitEnvironment();
    }
    globalThis.__zipNavigationHistoryChange = function (url, state, type) {
        return navigateFromEnvironment(url, undefined, type, false, {
            sameDocument: true,
            hashChange: false,
            skipHistorySync: true,
            historyAPI: true,
            noScroll: true
        });
    };
    globalThis.__zipNavigationHashChange = function (url, type, userInitiated, flags) {
        return navigateFromEnvironment(url, undefined, type, userInitiated === true, flags || {});
    };
    globalThis.__zipNavigationNavigate = function (url, options) {
        options = options && typeof options === 'object' ? options : {};
        return navigateFromEnvironment(url, options.state, options.type || 'push', options.userInitiated === true, {
            sourceElement: options.sourceElement === undefined ? null : options.sourceElement,
            downloadRequest: options.downloadRequest === undefined ? null : options.downloadRequest,
            formData: options.formData === undefined ? null : options.formData,
            formSubmission: options.formSubmission === undefined ? null : options.formSubmission,
            sameDocument: options.sameDocument,
            crossDocument: options.crossDocument === true,
            replace: options.replace === true,
            forcePush: options.forcePush === true,
            carryState: options.carryState === true,
            noHashChangeEvent: options.noHashChangeEvent === true,
            skipHistorySync: options.skipHistorySync === true,
            noScroll: options.noScroll === true
        });
    };
    globalThis.__zipNavigationHistoryReload = function () {
        return instance.reload();
    };
    globalThis.__zipNavigationSrcdoc = function (url) {
        abortOngoing();
        var destinationRecord = {
            url: String(url),
            key: '',
            id: '',
            index: -1,
            state: undefined,
            sameDocument: false,
            detached: false
        };
        var event = instance.__navigateEvent('push', destinationRecord, {
            canIntercept: false,
            cancelable: true,
            userInitiated: false,
            hashChange: false,
            info: undefined,
            sourceElement: null,
            downloadRequest: null,
            formData: null,
            fresh: true
        });
        var outcome = instance.__dispatchNavigate(event);
        return !outcome.canceled;
    };
    globalThis.__zipNavigationHistoryTraverse = function (index, url, state) {
        abortOngoing();
        if (!(index >= 0 && index < entries.length))
            return true;
        var destination = entries[index];
        var record = RECORDS.get(destination);
        if (typeof url === 'string' && url !== '' && record.url !== url) {
            var resolved = resolveTarget(url, record.url);
            if (resolved !== null)
                record.url = resolved.href;
        }
        var before = entries[current];
        var beforeRecord = RECORDS.get(before);
        var frameElement = globalThis.frameElement;
        var inFrame = frameElement !== undefined && frameElement !== null &&
            typeof frameElement === 'object';
        var sameDocument = record.sameDocument !== false &&
            beforeRecord.sameDocument !== false;
        if (opaqueOriginDocument()) {
            if (!sameDocument) {
                if (inFrame && navigateFrameElement(frameElement, record.url, {
                    mode: 'traverse',
                    targetIndex: index
                })) {
                    return true;
                }
            }
            if (sameDocument && fragmentOf(record.url) !== fragmentOf(beforeRecord.url)) {
                dispatchHashChange(beforeRecord.url, record.url);
            }
            beforeRecord.scrollY = currentScrollY();
            current = index;
            reindex();
            commitLocation(record.url);
            setTargetFragment(record.url);
            return true;
        }
        var hashChange = sameDocument &&
            fragmentOf(record.url) !== fragmentOf(beforeRecord.url);
        if (!sameDocument)
            fireBeforeUnload();
        var event = instance.__navigateEvent('traverse', record, {
            canIntercept: sameDocument,
            cancelable: sameDocument && !inFrame,
            userInitiated: false,
            hashChange: hashChange,
            info: undefined
        });
        event.__fromEntry = before;
        var outcome = instance.__dispatchNavigate(event);
        if (outcome.canceled) {
            return false;
        }
        var intercepted = event.__intercepted === true;
        if (!sameDocument) {
            var traverseOptions = {
                mode: 'traverse',
                targetIndex: index
            };
            if (record.url === 'about:blank' || record.url === 'about:srcdoc') {
                traverseOptions.historyPolicy = record.referrerPolicy;
                if (typeof record.srcdoc === 'string') {
                    traverseOptions.historySrcdoc = record.srcdoc;
                }
            }
            if (!intercepted && inFrame &&
                navigateFrameElement(frameElement, record.url, traverseOptions)) {
                return true;
            }
            beforeRecord.scrollY = currentScrollY();
            current = index;
            reindex();
            commitLocation(record.url);
            if (intercepted) {
                prepareScroll(event, record.url, record.scrollY, intercepted);
                dispatchCurrentEntryChange(instance, 'traverse', before);
            }
            else {
                setTargetFragment(record.url);
            }
            instance.__finishIntercept(event, entries[current]);
            return true;
        }
        beforeRecord.scrollY = currentScrollY();
        current = index;
        reindex();
        commitLocation(record.url);
        prepareScroll(event, record.url, record.scrollY, intercepted);
        dispatchCurrentEntryChange(instance, 'traverse', before);
        instance.__finishIntercept(event, entries[current]);
        return true;
    };
    globalThis.__zipNavigationStop = function () {
        if (currentNavigateEvent !== null && currentNavigateEvent !== undefined) {
            try {
                currentNavigateEvent.preventDefault();
            }
            catch (ignored) { }
            var controller = currentNavigateEvent.__zipController;
            if (controller !== null && controller !== undefined) {
                try {
                    controller.abort(abortError('The navigation was aborted'));
                }
                catch (ignored) { }
            }
        }
        if (activeIntercept !== null && !activeIntercept.done) {
            abortOngoing();
        }
    };
    globalThis.__zipNavigationPruneForward = function () {
        if (current >= entries.length - 1)
            return;
        var removed = [];
        var removedKeys = {};
        for (var index = current + 1; index < entries.length; index++) {
            var entry = entries[index];
            var record = RECORDS.get(entry);
            if (record !== undefined)
                removedKeys[record.key] = true;
            removed.push(entry);
        }
        var abort = false;
        if (activeIntercept !== null && !activeIntercept.done &&
            activeIntercept.event !== null && activeIntercept.event !== undefined &&
            activeIntercept.event.__destination !== undefined) {
            var key = activeIntercept.event.__destination.key;
            if (key !== '' && removedKeys[key] === true)
                abort = true;
        }
        if (abort)
            abortOngoing();
        for (var index = 0; index < removed.length; index++) {
            var record = RECORDS.get(removed[index]);
            if (record !== undefined)
                record.index = -1;
        }
        entries.length = current + 1;
        for (var index = 0; index < removed.length; index++) {
            fireDispose(removed[index]);
        }
    };
    globalThis.__zipNavigationMarkCrossDocument = function () {
        for (var index = 0; index < entries.length; index++) {
            RECORDS.get(entries[index]).sameDocument = false;
        }
    };
    globalThis.__zipNavigationDetach = function (keepPending) {
        if (keepPending !== true)
            abortOngoing();
        for (var index = 0; index < entries.length; index++) {
            var record = RECORDS.get(entries[index]);
            record.detached = true;
            record.index = -1;
            record.sameDocument = false;
        }
        entries.length = 0;
        current = 0;
        activationState = null;
        activationInitialized = true;
    };
    globalThis.__zipNavigationExport = function () {
        var currentRecord = RECORDS.get(entries[current]);
        if (currentRecord !== undefined) {
            if (currentRecord.referrerPolicy === undefined) {
                var entryPolicy = '';
                try {
                    if (globalThis.document &&
                        typeof globalThis.document.__zipEntryReferrerPolicy === 'string') {
                        entryPolicy = globalThis.document.__zipEntryReferrerPolicy;
                    }
                }
                catch (error) { }
                currentRecord.referrerPolicy = entryPolicy;
            }
            if (currentRecord.srcdoc === undefined) {
                try {
                    var frameElement = globalThis.frameElement;
                    if (frameElement && typeof frameElement.getAttribute === 'function') {
                        var srcdoc = frameElement.getAttribute('srcdoc');
                        if (srcdoc !== null)
                            currentRecord.srcdoc = String(srcdoc);
                    }
                }
                catch (error) { }
            }
        }
        var list = [];
        for (var index = 0; index < entries.length; index++) {
            var record = RECORDS.get(entries[index]);
            list.push({
                url: record.url,
                key: record.key,
                id: record.id,
                state: copyState(record.state),
                sameDocument: record.sameDocument !== false,
                scrollY: record.scrollY,
                referrerPolicy: record.referrerPolicy,
                srcdoc: record.srcdoc,
                documentId: record.documentId
            });
        }
        var oldActivation = activationInitialized ? activationState : null;
        if (!activationInitialized) {
            var frameElement = globalThis.frameElement;
            if (frameElement !== undefined && frameElement !== null &&
                address() !== 'about:blank') {
                oldActivation = new NavigationActivation(entries[current] || null, null, 'replace');
            }
        }
        return {
            entries: list,
            current: current,
            scrollY: currentScrollY(),
            activation: oldActivation
        };
    };
    globalThis.__zipNavigationImport = function (transfer, url, mode, targetIndex) {
        if (transfer === null || transfer === undefined ||
            transfer.entries === null || transfer.entries === undefined ||
            typeof transfer.entries.length !== 'number' || transfer.entries.length === 0) {
            return;
        }
        var oldActivation = transfer.activation === undefined ? null : transfer.activation;
        var oldCurrentItem = transfer.entries[transfer.current] || null;
        if (oldActivation === null && mode === 'push')
            mode = 'replace';
        var newOrigin = originOf(url);
        var parentOrigin = '';
        try {
            if (globalThis.parent && globalThis.parent !== globalThis &&
                globalThis.parent.location &&
                typeof globalThis.parent.location.href === 'string') {
                parentOrigin = originOf(globalThis.parent.location.href);
            }
        }
        catch (error) { }
        if (mode === 'javascript' && oldCurrentItem !== null) {
            newOrigin = originOf(oldCurrentItem.url);
        }
        if (url === 'about:blank' || url === 'about:srcdoc') {
            if (parentOrigin !== '')
                newOrigin = parentOrigin;
            else if (oldCurrentItem !== null)
                newOrigin = originOf(oldCurrentItem.url);
        }
        else if (url.slice(0, 5) === 'blob:' && oldCurrentItem !== null) {
            newOrigin = originOf(oldCurrentItem.url);
        }
        var kept = [];
        for (var index = 0; index < transfer.entries.length; index++) {
            var item = transfer.entries[index];
            var itemOrigin = originOf(item.url);
            if (item.url === 'about:blank' || item.url === 'about:srcdoc') {
                itemOrigin = parentOrigin;
            }
            if (mode === 'javascript' || itemOrigin === newOrigin) {
                kept.push(item);
            }
        }
        if (kept.length === 0 && (mode === 'reload' || mode === 'traverse')) {
            kept.push({
                url: url, key: uuid(), id: uuid(), state: undefined,
                sameDocument: false, scrollY: undefined
            });
        }
        entries.length = 0;
        current = 0;
        for (var keptIndex = 0; keptIndex < kept.length; keptIndex++) {
            var keptItem = kept[keptIndex];
            var entry = createEntry(keptItem.url, keptItem.key, keptItem.id, keptItem.state, false);
            var record = RECORDS.get(entry);
            record.scrollY = keptItem.scrollY;
            if (typeof keptItem.documentId === 'string') {
                record.documentId = keptItem.documentId;
            }
            if (typeof keptItem.referrerPolicy === 'string') {
                record.referrerPolicy = keptItem.referrerPolicy;
            }
            if (typeof keptItem.srcdoc === 'string') {
                record.srcdoc = keptItem.srcdoc;
            }
            entries.push(entry);
        }
        var at = Number(transfer.current);
        if (!(at >= 0 && at < entries.length))
            at = entries.length - 1;
        if (entries.length === 0)
            at = 0;
        current = at;
        if (mode === 'reload') {
            var sameOriginReload = oldCurrentItem !== null &&
                originOf(oldCurrentItem.url) === newOrigin;
            if (entries.length > 0) {
                var reloadRecord = RECORDS.get(entries[current]);
                reloadRecord.sameDocument = true;
                reloadRecord.documentId = currentDocumentId;
                reloadRecord.referrerPolicy = currentDocumentPolicy();
            }
            if (sameOriginReload && transfer.hasReloadState === true && entries.length > 0) {
                RECORDS.get(entries[current]).state = copyState(transfer.reloadState);
            }
        }
        else if (mode === 'traverse') {
            var target = Number(targetIndex);
            if (target >= 0 && target < transfer.entries.length) {
                var wantedKey = transfer.entries[target].key;
                for (var findIndex = 0; findIndex < entries.length; findIndex++) {
                    if (RECORDS.get(entries[findIndex]).key === wantedKey) {
                        current = findIndex;
                        break;
                    }
                }
            }
            if (entries.length > 0) {
                var traverseRecord = RECORDS.get(entries[current]);
                traverseRecord.sameDocument = true;
                if (typeof traverseRecord.documentId === 'string') {
                    currentDocumentId = traverseRecord.documentId;
                }
                for (var sameIndex = 0; sameIndex < entries.length; sameIndex++) {
                    var sameRecord = RECORDS.get(entries[sameIndex]);
                    sameRecord.sameDocument =
                        sameRecord.documentId === currentDocumentId;
                }
            }
        }
        else if (mode === 'replace') {
            var sameOriginReplace = oldCurrentItem !== null &&
                originOf(oldCurrentItem.url) === newOrigin;
            var replacedKey = sameOriginReplace ? oldCurrentItem.key : uuid();
            var replaced = createEntry(url, replacedKey, uuid(), sameOriginReplace ? oldCurrentItem.state : undefined, true);
            var replacedRecord = RECORDS.get(replaced);
            if (sameOriginReplace && oldCurrentItem !== null &&
                typeof oldCurrentItem.documentId === 'string') {
                replacedRecord.documentId = oldCurrentItem.documentId;
                replacedRecord.referrerPolicy = oldCurrentItem.referrerPolicy;
            }
            entries[current] = replaced;
        }
        else if (mode === 'javascript') {
            if (entries.length > 0) {
                var jsRecord = RECORDS.get(entries[current]);
                entries[current] = createEntry(jsRecord.url, jsRecord.key, uuid(), jsRecord.state, true);
            }
        }
        else {
            var added = createEntry(url, uuid(), uuid(), undefined, true);
            if (entries.length === 0) {
                entries.push(added);
                current = 0;
            }
            else {
                entries.length = current + 1;
                entries.push(added);
                current = entries.length - 1;
            }
        }
        reindex();
        var activationFrom = null;
        if (oldActivation === null) {
            activationState = new NavigationActivation(entries[current] || null, null, 'replace');
        }
        else if (mode === 'reload') {
            activationState = new NavigationActivation(entries[current] || null, entries[current] || null, 'reload');
        }
        else if (mode === 'traverse') {
            if (oldCurrentItem !== null) {
                for (var fromIndex = 0; fromIndex < entries.length; fromIndex++) {
                    if (RECORDS.get(entries[fromIndex]).key === oldCurrentItem.key) {
                        activationFrom = entries[fromIndex];
                        break;
                    }
                }
            }
            activationState = new NavigationActivation(entries[current] || null, activationFrom, 'traverse');
        }
        else if (mode === 'replace' || mode === 'javascript') {
            if (oldCurrentItem !== null && originOf(oldCurrentItem.url) === newOrigin) {
                activationFrom = createEntry(oldCurrentItem.url, oldCurrentItem.key, oldCurrentItem.id, oldCurrentItem.state, false);
                var fromRecord = RECORDS.get(activationFrom);
                fromRecord.index = -1;
                if (typeof oldCurrentItem.documentId === 'string') {
                    fromRecord.documentId = oldCurrentItem.documentId;
                }
                if (typeof oldCurrentItem.referrerPolicy === 'string') {
                    fromRecord.referrerPolicy = oldCurrentItem.referrerPolicy;
                }
            }
            activationState = new NavigationActivation(entries[current] || null, activationFrom, 'replace');
        }
        else {
            if (oldCurrentItem !== null) {
                for (var fromIndex = 0; fromIndex < entries.length; fromIndex++) {
                    if (RECORDS.get(entries[fromIndex]).key === oldCurrentItem.key) {
                        activationFrom = entries[fromIndex];
                        break;
                    }
                }
            }
            activationState = new NavigationActivation(entries[current] || null, activationFrom, 'push');
        }
        activationInitialized = true;
        if (typeof globalThis.__zipHistoryRestore === 'function') {
            var urls = [];
            var states = [];
            for (var slot = 0; slot < entries.length; slot++) {
                var rec = RECORDS.get(entries[slot]);
                urls.push(rec.url);
                states.push(rec.state === undefined ? null : rec.state);
            }
            try {
                globalThis.__zipHistoryRestore(urls, states, current);
            }
            catch (error) { }
        }
    };
    globalThis.__zipNavigationReset = function (length) {
        var count = Number(length);
        if (!(count >= 1))
            count = 1;
        entries.length = 0;
        current = 0;
        var here = address();
        for (var slot = 0; slot < count; slot++) {
            entries.push(createEntry(here, uuid(), uuid(), undefined, true));
        }
        current = entries.length - 1;
        reindex();
    };
    globalThis.__zipNavigationReuse = function (key, id) {
        var record = RECORDS.get(entries[current]);
        if (record === undefined)
            return;
        if (typeof key === 'string' && key !== '')
            record.key = key;
        if (typeof id === 'string' && id !== '')
            record.id = id;
    };
    globalThis.__zipNavigationAbort = function () {
        if (currentNavigateEvent !== null && currentNavigateEvent !== undefined) {
            try {
                if (currentNavigateEvent.cancelable === true) {
                    currentNavigateEvent.preventDefault();
                }
                if (currentNavigateEvent.defaultPrevented !== true) {
                    Object.defineProperty(currentNavigateEvent, 'defaultPrevented', {
                        value: true, configurable: true
                    });
                }
            }
            catch (ignored) { }
            var controller = currentNavigateEvent.__zipController;
            if (controller !== null && controller !== undefined &&
                controller.signal.aborted !== true) {
                try {
                    controller.abort(abortError('The navigation was aborted'));
                }
                catch (ignored) { }
            }
        }
        var pending = instance.__zipPending || [];
        instance.__zipPending = [];
        for (var index = 0; index < pending.length; index++) {
            var error = abortError('The navigation was aborted');
            instance.dispatchEvent(navigateErrorEvent(error));
            pending[index].reject(error);
        }
    };
    var LOCATION = null;
    function wrapLocation(object) {
        if (object === null || typeof object !== 'object')
            return object;
        if (object.__zipLocationWrapped === true)
            return object;
        if (typeof object.__zipSetCommittedURL === 'function') {
            try {
                Object.defineProperty(object, '__zipLocationWrapped', {
                    value: true, configurable: true
                });
            }
            catch (error) { }
            return object;
        }
        var initialValue = typeof object.href === 'string' && object.href !== ''
            ? object.href : address();
        var initial = resolveTarget(initialValue, address());
        if (initial === null)
            return object;
        var hereHref = initial.href;
        var hereUrl = initial.url;
        var searchValue = hereUrl.search;
        function sync(value) {
            var resolved = resolveTarget(value, hereHref);
            if (resolved === null)
                return;
            hereHref = resolved.href;
            hereUrl = resolved.url;
            searchValue = hereUrl.search;
            try {
                object.origin = hereUrl.origin;
                object.protocol = hereUrl.protocol;
                object.host = hereUrl.host;
                object.hostname = hereUrl.hostname;
                object.port = hereUrl.port;
                object.pathname = hereUrl.pathname;
            }
            catch (error) { }
        }
        function go(value, kind) {
            var resolved = resolveTarget(value, hereHref);
            if (resolved === null)
                return;
            var nextHref = resolved.href;
            if (nextHref === hereHref)
                return;
            if (!sameDocumentURL(nextHref, hereHref)) {
                if (typeof globalThis.__zipNavigationNavigate === 'function') {
                    globalThis.__zipNavigationNavigate(nextHref, { type: kind, userInitiated: false });
                    return;
                }
                sync(nextHref);
                globalThis.__zipRealmDocumentUrl = nextHref;
                return;
            }
            if (globalThis.__zipSuppressLocationNavigation === true) {
                sync(nextHref);
                globalThis.__zipRealmDocumentUrl = nextHref;
                return;
            }
            navigateFromEnvironment(nextHref, undefined, kind, false, { carryState: true });
        }
        Object.defineProperty(object, 'href', {
            get: function () { return hereHref; },
            set: function (value) { go(value, 'push'); },
            enumerable: true,
            configurable: true
        });
        Object.defineProperty(object, 'hash', {
            get: function () { return hashTextOf(hereHref); },
            set: function (value) {
                var text = String(value);
                if (text !== '' && text.charAt(0) !== '#')
                    text = '#' + text;
                if (text === '#')
                    text = '';
                var base = stripHash(hereHref);
                var target = text === '' ? base : base + text;
                go(target, 'push');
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
                    url = new URL(hereHref);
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
            value: function (value) { sync(value); },
            configurable: true
        });
        try {
            Object.defineProperty(object, '__zipLocationWrapped', {
                value: true, configurable: true
            });
        }
        catch (error) { }
        object.assign = function (value) { go(value, 'push'); };
        object.replace = function (value) { go(value, 'replace'); };
        object.reload = function () {
            if (instance && typeof instance.reload === 'function') {
                instance.reload();
            }
        };
        object.toString = function () { return hereHref; };
        sync(hereHref);
        return object;
    }
    function adoptLocation(value) {
        if (typeof value === 'string') {
            if (LOCATION !== null && typeof LOCATION === 'object') {
                try {
                    LOCATION.href = value;
                }
                catch (error) { }
                return;
            }
            var resolved = resolveTarget(value, address());
            var href = resolved === null ? address() : resolved.href;
            LOCATION = wrapLocation({ href: href });
            return;
        }
        if (value !== null && typeof value === 'object') {
            LOCATION = wrapLocation(value);
        }
    }
    var existingLocation = null;
    var locationDescriptor = null;
    try {
        existingLocation = globalThis.location;
        locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
    }
    catch (error) { }
    if (locationDescriptor === undefined || locationDescriptor.configurable !== false) {
        if (existingLocation !== undefined && existingLocation !== null) {
            LOCATION = wrapLocation(existingLocation);
        }
        Object.defineProperty(globalThis, 'location', {
            get: function () { return LOCATION; },
            set: adoptLocation,
            enumerable: true,
            configurable: true
        });
    }
    Object.defineProperty(globalThis, 'navigation', {
        value: instance,
        writable: false,
        configurable: true,
        enumerable: true
    });
    installScrollSurface();
})();
