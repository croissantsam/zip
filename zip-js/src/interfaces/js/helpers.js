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
    function isInertNode(node) {
        var current = node;
        while (current !== null && current !== undefined && current.nodeType === 1) {
            if (plainHas(current, 'inert'))
                return true;
            current = current.parentNode;
        }
        return false;
    }
    function modalTopDialog(document_) {
        var list = globalThis.__zipDialogTopLayer;
        if (!Array.isArray(list))
            return null;
        for (var index = list.length - 1; index >= 0; index--) {
            var dialog = list[index];
            if (dialog !== null && dialog !== undefined && dialog.isConnected === true &&
                dialog.ownerDocument === document_ && dialogOpen(dialog) &&
                DIALOG_MODAL.has(dialog)) {
                return dialog;
            }
        }
        return null;
    }
    function isInertForFocus(element) {
        if (isInertNode(element))
            return true;
        var document_ = element.ownerDocument;
        if (document_ === null || document_ === undefined)
            return false;
        var top = modalTopDialog(document_);
        if (top === null)
            return false;
        if (element === top)
            return false;
        if (typeof top.contains === 'function' && top.contains(element))
            return false;
        return true;
    }
    globalThis.__zipIsNodeInert = (function (node) {
        var current = node;
        while (current !== null && current !== undefined && current.nodeType !== 1) {
            current = current.parentNode;
        }
        if (current === null || current === undefined)
            return false;
        return isInertForFocus(current);
    });
    var SELECTION_DRAG = null;
    function selectionUserSelectNone(element) {
        var current = element;
        while (current !== null && current !== undefined && current.nodeType === 1) {
            var value = null;
            try {
                if (typeof globalThis.getComputedStyle === 'function') {
                    var style = globalThis.getComputedStyle(current);
                    if (style !== null && style !== undefined) {
                        if (style.userSelect !== undefined && style.userSelect !== null)
                            value = style.userSelect;
                        else if (typeof style.getPropertyValue === 'function') {
                            value = style.getPropertyValue('user-select');
                        }
                    }
                }
            }
            catch (error) { }
            if (value === 'none')
                return true;
            current = current.parentElement;
        }
        return false;
    }
    function selectionPoint(element, x, y) {
        if (element === null || element === undefined)
            return null;
        if (element.nodeType !== 1)
            element = element.parentElement;
        if (element === null || element === undefined)
            return null;
        if (typeof globalThis.__zipIsNodeInert === 'function' && globalThis.__zipIsNodeInert(element))
            return null;
        if (selectionUserSelectNone(element))
            return null;
        var textNode = null;
        var text = '';
        for (var child = element.firstChild; child !== null && child !== undefined; child = child.nextSibling) {
            if (child.nodeType === 3 && typeof child['data'] === 'string') {
                if (textNode === null)
                    textNode = child;
                text += child['data'];
            }
        }
        if (textNode === null || text.length === 0)
            return null;
        if (typeof element.getBoundingClientRect !== 'function')
            return null;
        var rect = element.getBoundingClientRect();
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)
            return null;
        var padLeft = 0, padRight = 0, padTop = 0, padBottom = 0;
        var borderLeft = 0, borderRight = 0, borderTop = 0, borderBottom = 0;
        try {
            if (typeof globalThis.getComputedStyle === 'function') {
                var style = globalThis.getComputedStyle(element);
                padLeft = parseFloat(style.paddingLeft) || 0;
                padRight = parseFloat(style.paddingRight) || 0;
                padTop = parseFloat(style.paddingTop) || 0;
                padBottom = parseFloat(style.paddingBottom) || 0;
                borderLeft = parseFloat(style.borderLeftWidth) || 0;
                borderRight = parseFloat(style.borderRightWidth) || 0;
                borderTop = parseFloat(style.borderTopWidth) || 0;
                borderBottom = parseFloat(style.borderBottomWidth) || 0;
            }
        }
        catch (error) { }
        var contentLeft = rect.left + padLeft + borderLeft;
        var contentRight = rect.right - padRight - borderRight;
        var contentTop = rect.top + padTop + borderTop;
        var contentBottom = rect.bottom - padBottom - borderBottom;
        if (contentRight <= contentLeft)
            return null;
        if (y < contentTop || y > contentBottom)
            return null;
        var fraction = (x - contentLeft) / (contentRight - contentLeft);
        var offset = Math.round(fraction * text.length);
        if (offset < 0)
            offset = 0;
        if (offset > text.length)
            offset = text.length;
        return { node: textNode, offset: offset, text: text };
    }
    globalThis.__zipSelectionPointerDown = function (x, y, target) {
        SELECTION_DRAG = null;
        var point = selectionPoint(target, x, y);
        if (point === null)
            return;
        SELECTION_DRAG = { node: point.node, anchor: point.offset };
        var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
        if (selection !== null && selection !== undefined) {
            try {
                selection.removeAllRanges();
                var range = globalThis.document.createRange();
                range.setStart(point.node, point.offset);
                range.setEnd(point.node, point.offset);
                selection.addRange(range);
            }
            catch (error) { }
        }
    };
    globalThis.__zipSelectionPointerMove = function (x, y, target) {
        if (SELECTION_DRAG === null)
            return;
        var point = selectionPoint(target, x, y);
        if (point === null)
            return;
        if (point.node !== SELECTION_DRAG.node)
            return;
        var start = Math.min(SELECTION_DRAG.anchor, point.offset);
        var end = Math.max(SELECTION_DRAG.anchor, point.offset);
        var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
        if (selection === null || selection === undefined)
            return;
        try {
            selection.removeAllRanges();
            var range = globalThis.document.createRange();
            range.setStart(point.node, start);
            range.setEnd(point.node, end);
            selection.addRange(range);
        }
        catch (error) { }
    };
    globalThis.__zipSelectionPointerUp = function () {
        SELECTION_DRAG = null;
    };
    function rawProperty(object, name) {
        if (object === null || object === undefined)
            return undefined;
        var value = object['__zip$' + name];
        return value === undefined ? object[name] : value;
    }
    var PARSER_FORMS = new Map();
    var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
    function illegal(name) {
        var constructor = function () {
            var target = new.target;
            if (target !== undefined && target !== constructor &&
                typeof globalThis.__zipCustomConstruct === 'function' &&
                typeof NAMES === 'object' && NAMES !== null) {
                var tag = null;
                for (var local in NAMES) {
                    if (NAMES[local] === name) {
                        tag = local;
                        break;
                    }
                }
                if (tag !== null) {
                    var built = globalThis.__zipCustomConstruct(target, tag);
                    if (built !== undefined)
                        return built;
                }
            }
            throw new TypeError('Illegal constructor');
        };
        Object.defineProperty(constructor, 'name', { value: name, configurable: true });
        Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
        return constructor;
    }
    function define(target, name, value) {
        Object.defineProperty(target, name, {
            value: value, writable: true, configurable: true
        });
    }
    function namedAccessor(fn, name) {
        Object.defineProperty(fn, 'name', { value: name, configurable: true });
        return fn;
    }
    function interfaceNamed(name, parent) {
        var constructor = illegal(name);
        Object.setPrototypeOf(constructor, parent);
        var prototype = Object.create(parent.prototype);
        Object.defineProperty(constructor, 'prototype', {
            value: prototype, writable: false, enumerable: false, configurable: false
        });
        define(prototype, 'constructor', constructor);
        Object.defineProperty(prototype, Symbol.toStringTag, {
            value: name, configurable: true
        });
        Object.defineProperty(constructor, '__zipRealmGlobal', {
            value: globalThis, configurable: true
        });
        // A parsed element keeps `Element.prototype`, so `instanceof` reads the
        // namespace and the local name instead of the prototype chain. The tag map
        // is filled below, and a call reads it after this block has run.
        Object.defineProperty(constructor, Symbol.hasInstance, {
            value: function (value) {
                if (this !== constructor) {
                    return Function.prototype[Symbol.hasInstance].call(this, value);
                }
                if (value === null || typeof value !== 'object')
                    return false;
                var own = Object.getOwnPropertyDescriptor(value, 'constructor');
                if (own !== undefined && typeof own.value === 'function' &&
                    own.value.__zipRealmGlobal !== undefined &&
                    own.value.__zipRealmGlobal !== globalThis) {
                    return false;
                }
                if (value.nodeType !== 1)
                    return false;
                if (name === 'MathMLElement' || name === 'MathMLAnchorElement') {
                    if (value.namespaceURI !== 'http://www.w3.org/1998/Math/MathML')
                        return false;
                    if (name === 'MathMLElement')
                        return true;
                    return value.localName === 'a';
                }
                if (value.namespaceURI !== HTML_NAMESPACE)
                    return false;
                if (name === 'HTMLElement')
                    return true;
                var localName = value.localName;
                var expected = typeof NAMES === 'object' && NAMES !== null &&
                    Object.prototype.hasOwnProperty.call(NAMES, localName)
                    ? NAMES[localName] : undefined;
                if (expected === undefined) {
                    expected = typeof isCustomElementName === 'function' &&
                        isCustomElementName(localName) ? 'HTMLElement' : 'HTMLUnknownElement';
                }
                if (name === 'HTMLMediaElement') {
                    return expected === 'HTMLAudioElement' || expected === 'HTMLVideoElement';
                }
                return expected === name;
            },
            configurable: true
        });
        globalThis[name] = constructor;
        return constructor;
    }
    var HTMLElement = interfaceNamed('HTMLElement', Element);
    var HTMLUnknownElement = interfaceNamed('HTMLUnknownElement', HTMLElement);
    var HTMLMediaElement = interfaceNamed('HTMLMediaElement', HTMLElement);
    var MathMLElement = interfaceNamed('MathMLElement', Element);
    var MathMLAnchorElement = interfaceNamed('MathMLAnchorElement', MathMLElement);
    function mathmlAnchorReceiver(receiver) {
        if (receiver === null || typeof receiver !== 'object' ||
            receiver.nodeType !== 1 || receiver.localName !== 'a' ||
            receiver.namespaceURI !== 'http://www.w3.org/1998/Math/MathML') {
            throw new TypeError('Illegal invocation');
        }
        return receiver;
    }
    function mathmlAnchorUrl(element) {
        var raw = plainGet(element, 'href');
        if (raw === null)
            return null;
        var base = '';
        try {
            var doc = element.ownerDocument;
            if (doc)
                base = String(doc.baseURI || doc.URL || '');
        }
        catch (error) { }
        try {
            if (typeof URL === 'function')
                return new URL(String(raw), base);
        }
        catch (error) { }
        return null;
    }
    ['protocol', 'username', 'password', 'host', 'hostname', 'port',
        'pathname', 'search', 'hash'].forEach(function (part) {
        Object.defineProperty(MathMLAnchorElement.prototype, part, {
            configurable: true, enumerable: true,
            get: namedAccessor(function () {
                var url = mathmlAnchorUrl(mathmlAnchorReceiver(this));
                if (url === null)
                    return part === 'protocol' ? ':' : '';
                return String(url[part]);
            }, 'get ' + part),
            set: namedAccessor(function (value) {
                var element = mathmlAnchorReceiver(this);
                var url = mathmlAnchorUrl(element);
                if (url === null)
                    return;
                try {
                    url[part] = String(value);
                    element.setAttribute('href', url.href);
                }
                catch (error) { }
            }, 'set ' + part)
        });
    });
    Object.defineProperty(MathMLAnchorElement.prototype, 'origin', {
        configurable: true, enumerable: true,
        get: namedAccessor(function () {
            var url = mathmlAnchorUrl(mathmlAnchorReceiver(this));
            return url === null ? '' : String(url.origin);
        }, 'get origin')
    });
    Object.defineProperty(MathMLAnchorElement.prototype, 'href', {
        configurable: true, enumerable: true,
        get: namedAccessor(function () {
            var element = mathmlAnchorReceiver(this);
            var raw = plainGet(element, 'href');
            if (raw === null)
                return '';
            var url = mathmlAnchorUrl(element);
            return url === null ? String(raw) : url.href;
        }, 'get href'),
        set: namedAccessor(function (value) {
            mathmlAnchorReceiver(this).setAttribute('href', String(value));
        }, 'set href')
    });
    Object.defineProperty(MathMLAnchorElement.prototype, 'target', {
        configurable: true, enumerable: true,
        get: namedAccessor(function () {
            var raw = plainGet(mathmlAnchorReceiver(this), 'target');
            return raw === null ? '' : String(raw);
        }, 'get target'),
        set: namedAccessor(function (value) {
            mathmlAnchorReceiver(this).setAttribute('target', String(value));
        }, 'set target')
    });
    define(HTMLMediaElement, 'NETWORK_EMPTY', 0);
    define(HTMLMediaElement, 'NETWORK_IDLE', 1);
    define(HTMLMediaElement, 'NETWORK_LOADING', 2);
    define(HTMLMediaElement, 'NETWORK_NO_SOURCE', 3);
    // The constants sit on the interface prototype too, so an element reads
    // `media.NETWORK_EMPTY`. A parsed media element keeps `Element.prototype`,
    // so the four also go there, as the `networkState` accessor does.
    ['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'].forEach(function (name, index) {
        define(HTMLMediaElement.prototype, name, index);
        define(Element.prototype, name, index);
    });
    // The network state of a media element follows the resource selection
    // algorithm: a `src` attribute or a `source` child gives NETWORK_NO_SOURCE,
    // and the element falls back to NETWORK_EMPTY at the next stable state.
    var MEDIA_STATE = new WeakMap();
    var MEDIA_SETTLE = new WeakSet();
    function mediaBaseState(element) {
        if (element.hasAttribute && element.hasAttribute('src')) {
            return 3;
        }
        var children = element.childNodes;
        for (var index = 0; children !== undefined && index < children.length; index++) {
            var child = children[index];
            if (child !== null && child !== undefined && child.nodeType === 1 &&
                child.localName === 'source') {
                return 3;
            }
        }
        return 0;
    }
    function mediaNetworkState() {
        if (this === null || typeof this !== 'object' ||
            !(this instanceof HTMLMediaElement)) {
            throw new TypeError('Illegal invocation');
        }
        var element = this;
        var base = mediaBaseState(element);
        var state = MEDIA_STATE.get(element) || 0;
        if (base > state) {
            state = base;
            MEDIA_STATE.set(element, state);
        }
        if (state === 3 && !MEDIA_SETTLE.has(element)) {
            MEDIA_SETTLE.add(element);
            Promise.resolve().then(function () {
                MEDIA_SETTLE.delete(element);
                MEDIA_STATE.set(element, mediaBaseState(element));
            });
        }
        return state;
    }
    var networkStateGet = { get: mediaNetworkState, enumerable: true, configurable: true };
    Object.defineProperty(HTMLMediaElement.prototype, 'networkState', networkStateGet);
    // A parsed media element keeps `Element.prototype`, so the accessor also
    // sits there and checks the element kind itself.
    Object.defineProperty(Element.prototype, 'networkState', networkStateGet);
    var byInterface = Object.create(null);
    byInterface.HTMLElement = HTMLElement;
    byInterface.HTMLMediaElement = HTMLMediaElement;
    byInterface.HTMLUnknownElement = HTMLUnknownElement;
    function htmlInterface(name) {
        var constructor = byInterface[name];
        if (constructor === undefined) {
            var parent = name === 'HTMLAudioElement' || name === 'HTMLVideoElement'
                ? HTMLMediaElement : HTMLElement;
            constructor = interfaceNamed(name, parent);
            byInterface[name] = constructor;
        }
        return constructor;
    }
    // The local name of an HTML element and the interface of its prototype.
    var NAMES = {
        a: 'HTMLAnchorElement', abbr: 'HTMLElement', acronym: 'HTMLElement',
        address: 'HTMLElement', area: 'HTMLAreaElement', article: 'HTMLElement',
        aside: 'HTMLElement', audio: 'HTMLAudioElement', b: 'HTMLElement',
        base: 'HTMLBaseElement', basefont: 'HTMLElement', bdi: 'HTMLElement',
        bdo: 'HTMLElement', bgsound: 'HTMLUnknownElement', big: 'HTMLElement',
        blockquote: 'HTMLQuoteElement',
        body: 'HTMLBodyElement', br: 'HTMLBRElement', button: 'HTMLButtonElement',
        canvas: 'HTMLCanvasElement', caption: 'HTMLTableCaptionElement',
        center: 'HTMLElement', cite: 'HTMLElement', code: 'HTMLElement',
        col: 'HTMLTableColElement', colgroup: 'HTMLTableColElement',
        data: 'HTMLDataElement', datalist: 'HTMLDataListElement', dd: 'HTMLElement',
        del: 'HTMLModElement', details: 'HTMLDetailsElement', dfn: 'HTMLElement',
        dialog: 'HTMLDialogElement', dir: 'HTMLDirectoryElement',
        div: 'HTMLDivElement', dl: 'HTMLDListElement', dt: 'HTMLElement',
        em: 'HTMLElement', embed: 'HTMLEmbedElement',
        fieldset: 'HTMLFieldSetElement', figcaption: 'HTMLElement',
        figure: 'HTMLElement', font: 'HTMLFontElement', footer: 'HTMLElement',
        form: 'HTMLFormElement', frame: 'HTMLFrameElement',
        frameset: 'HTMLFrameSetElement', h1: 'HTMLHeadingElement',
        h2: 'HTMLHeadingElement', h3: 'HTMLHeadingElement',
        h4: 'HTMLHeadingElement', h5: 'HTMLHeadingElement',
        h6: 'HTMLHeadingElement', head: 'HTMLHeadElement', header: 'HTMLElement',
        hgroup: 'HTMLElement', hr: 'HTMLHRElement', html: 'HTMLHtmlElement',
        i: 'HTMLElement', iframe: 'HTMLIFrameElement', img: 'HTMLImageElement',
        input: 'HTMLInputElement', ins: 'HTMLModElement', isindex: 'HTMLUnknownElement',
        kbd: 'HTMLElement', label: 'HTMLLabelElement',
        legend: 'HTMLLegendElement', li: 'HTMLLIElement', link: 'HTMLLinkElement',
        listing: 'HTMLPreElement',
        main: 'HTMLElement', map: 'HTMLMapElement', mark: 'HTMLElement',
        marquee: 'HTMLMarqueeElement', menu: 'HTMLMenuElement', meta: 'HTMLMetaElement',
        meter: 'HTMLMeterElement', nav: 'HTMLElement', nobr: 'HTMLElement',
        noembed: 'HTMLElement', noframes: 'HTMLElement', noscript: 'HTMLElement',
        object: 'HTMLObjectElement', ol: 'HTMLOListElement',
        optgroup: 'HTMLOptGroupElement', option: 'HTMLOptionElement',
        output: 'HTMLOutputElement', p: 'HTMLParagraphElement',
        param: 'HTMLParamElement', picture: 'HTMLPictureElement',
        plaintext: 'HTMLElement',
        pre: 'HTMLPreElement', progress: 'HTMLProgressElement',
        q: 'HTMLQuoteElement', rb: 'HTMLElement', rp: 'HTMLElement', rt: 'HTMLElement',
        rtc: 'HTMLElement',
        ruby: 'HTMLElement', s: 'HTMLElement', samp: 'HTMLElement',
        script: 'HTMLScriptElement', search: 'HTMLElement',
        section: 'HTMLElement', select: 'HTMLSelectElement',
        slot: 'HTMLSlotElement', small: 'HTMLElement',
        source: 'HTMLSourceElement', spacer: 'HTMLUnknownElement', span: 'HTMLSpanElement',
        strike: 'HTMLElement', strong: 'HTMLElement', style: 'HTMLStyleElement',
        sub: 'HTMLElement', summary: 'HTMLElement', sup: 'HTMLElement',
        table: 'HTMLTableElement', tbody: 'HTMLTableSectionElement',
        td: 'HTMLTableCellElement', template: 'HTMLTemplateElement',
        textarea: 'HTMLTextAreaElement', tfoot: 'HTMLTableSectionElement',
        th: 'HTMLTableCellElement', thead: 'HTMLTableSectionElement',
        time: 'HTMLTimeElement', title: 'HTMLTitleElement',
        tr: 'HTMLTableRowElement', track: 'HTMLTrackElement', tt: 'HTMLElement',
        u: 'HTMLElement', ul: 'HTMLUListElement', var: 'HTMLElement',
        video: 'HTMLVideoElement', wbr: 'HTMLElement', xmp: 'HTMLPreElement'
    };
    var PROTOTYPES = Object.create(null);
    for (var name in NAMES) {
        PROTOTYPES[name] = htmlInterface(NAMES[name]).prototype;
    }
    PROTOTYPES.__unknown = HTMLUnknownElement.prototype;
    PROTOTYPES.__htmlelement = HTMLElement.prototype;
    function getSVGDocument() {
        var document_ = this['contentDocument'];
        if (document_ === null || document_ === undefined)
            return null;
        var root = document_.documentElement;
        if (root === null || root === undefined)
            return null;
        if (root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
            root.localName !== 'svg')
            return null;
        return document_;
    }
    ['embed', 'object', 'iframe'].forEach(function (name) {
        Object.defineProperty(PROTOTYPES[name], 'getSVGDocument', {
            value: getSVGDocument,
            writable: true,
            configurable: true
        });
    });
    // A parsed element keeps `Element.prototype`, so the method also sits there
    // and checks the element kind itself.
    Object.defineProperty(Element.prototype, 'getSVGDocument', {
        value: getSVGDocument,
        writable: true,
        configurable: true
    });
    // The names the standard reserves, which cannot become a custom element.
    var RESERVED = {
        'annotation-xml': true, 'color-profile': true, 'font-face': true,
        'font-face-src': true, 'font-face-uri': true, 'font-face-format': true,
        'font-face-name': true, 'missing-glyph': true
    };
    function isCustomElementName(name) {
        if (name.length === 0 || RESERVED[name] === true)
            return false;
        var first = name.charCodeAt(0);
        if (first < 97 || first > 122)
            return false;
        if (name.indexOf('-') < 0)
            return false;
        for (var index = 0; index < name.length; index++) {
            var code = name.codePointAt(index);
            if (code > 0xffff)
                index++;
            var allowed = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) ||
                code === 45 || code === 46 || code === 95 || code === 0xb7 ||
                (code >= 0xc0 && code <= 0xd6) || (code >= 0xd8 && code <= 0xf6) ||
                (code >= 0xf8 && code <= 0x37d) || (code >= 0x37f && code <= 0x1fff) ||
                (code >= 0x200c && code <= 0x200d) || (code >= 0x203f && code <= 0x2040) ||
                (code >= 0x2070 && code <= 0x218f) || (code >= 0x2c00 && code <= 0x2fef) ||
                (code >= 0x3001 && code <= 0xd7ff) || (code >= 0xf900 && code <= 0xfdcf) ||
                (code >= 0xfdf0 && code <= 0xfffd) || (code >= 0x10000 && code <= 0xeffff);
            if (!allowed)
                return false;
        }
        return true;
    }
    globalThis.__zipElementInterfaceConstructor = function (element) {
        if (element === null || typeof element !== 'object') {
            return null;
        }
        if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
            typeof globalThis.__zipSvgInterfaceConstructor === 'function') {
            return globalThis.__zipSvgInterfaceConstructor(element);
        }
        if (element.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
            return element.localName === 'a' ? MathMLAnchorElement : MathMLElement;
        }
        if (element.namespaceURI !== HTML_NAMESPACE) {
            return null;
        }
        var localName = element.localName;
        if (typeof localName !== 'string') {
            return null;
        }
        var name = Object.prototype.hasOwnProperty.call(NAMES, localName)
            ? NAMES[localName] : undefined;
        if (name === undefined) {
            // A valid custom element name has HTMLElement as its interface until a
            // definition upgrades it; any other unknown name is an unknown element.
            return isCustomElementName(localName) ? HTMLElement : HTMLUnknownElement;
        }
        return htmlInterface(name);
    };
    function adopt(element) {
        if (element === null || typeof element !== 'object') {
            return;
        }
        if (element.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
            if (Object.getPrototypeOf(element) === Element.prototype) {
                Object.setPrototypeOf(element, element.localName === 'a'
                    ? MathMLAnchorElement.prototype : MathMLElement.prototype);
                wrapClone(element);
            }
            return;
        }
        if (element.namespaceURI !== HTML_NAMESPACE) {
            return;
        }
        if (Object.getPrototypeOf(element) !== Element.prototype) {
            wrapClone(element);
            return;
        }
        var localName = element.localName;
        if (typeof localName !== 'string') {
            return;
        }
        var prototype = PROTOTYPES[localName];
        if (prototype === undefined) {
            // A valid custom element name is an HTMLElement, as the class string
            // says; any other unknown name is an unknown element.
            prototype = isCustomElementName(localName)
                ? PROTOTYPES.__htmlelement : PROTOTYPES.__unknown;
        }
        Object.setPrototypeOf(element, prototype);
        wrapClone(element);
    }
    // A clone is a new node, so the host makes a wrapper with the plain Element
    // prototype. Wrap the copy of an element this module adopted, and give the
    // copies of its subtree the same treatment.
    function adoptTree(node) {
        if (node === null || typeof node !== 'object') {
            return;
        }
        adopt(node);
        var children = node.childNodes;
        if (children === undefined || children === null) {
            return;
        }
        for (var index = 0; index < children.length; index++) {
            adoptTree(children[index]);
        }
    }
    function wrapClone(element) {
        var original = element.cloneNode;
        if (typeof original !== 'function' || original.__zipAdopts === true) {
            return;
        }
        var wrapper = function (deep) {
            var copy = original.call(this, deep);
            if (typeof globalThis.__zipCopyCloneState === 'function') {
                globalThis.__zipCopyCloneState(this, copy);
            }
            adoptTree(copy);
            return copy;
        };
        Object.defineProperty(wrapper, '__zipAdopts', { value: true });
        Object.defineProperty(wrapper, 'name', { value: 'cloneNode', configurable: true });
        Object.defineProperty(wrapper, 'length', { value: 0, configurable: true });
        define(element, 'cloneNode', wrapper);
    }
    function wrap(document, method, name, length) {
        var original = document[method];
        // A document object can be built again for another realm, and the element
        // of a call takes the interface of that realm. Wrapping once per realm
        // keeps the last realm outermost and stops a second wrap on the same
        // realm, which would make the wrapper call itself many times.
        if (typeof original !== 'function' || original.__zipAdoptRealm === globalThis) {
            return;
        }
        var wrapper = function () {
            var element = original.apply(document, arguments);
            adopt(element);
            return element;
        };
        Object.defineProperty(wrapper, '__zipAdoptRealm', { value: globalThis });
        Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
        Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
        define(document, method, wrapper);
    }
    // Focus is a state of the realm, not of the tree: one element per document is
    // active, and `document.activeElement` falls back to `body`. The map is a
    // WeakMap so a document that no script keeps can go away.
    var ACTIVE = new WeakMap();
    var FOCUS_VALUE = new WeakMap();
    var USER_EDIT = new WeakSet();
    var USER_MODIFIED = new WeakSet();
    var BAD_INPUT = new WeakSet();
    // A script of another realm reads `activeElement` of this document, and its
    // getter uses the map of its own realm. The symbol property carries the
    // active element across the realms of the page, like the event state.
    var ACTIVE_KEY = Symbol.for('zip.dom.focus.active');
    var focusGeneration = 0;
    function defaultActive(document) {
        if (document === null || document === undefined)
            return undefined;
        return document.body !== null && document.body !== undefined
            ? document.body : null;
    }
    function activeOf(document) {
        var element = ACTIVE.get(document);
        if (element === undefined && document !== null &&
            (typeof document === 'object' || typeof document === 'function')) {
            element = document[ACTIVE_KEY];
        }
        if (element !== undefined && element.isConnected === false) {
            ACTIVE.delete(document);
            try {
                document[ACTIVE_KEY] = undefined;
            }
            catch (error) { }
            focusGeneration += 1;
            return defaultActive(document);
        }
        return element === undefined ? defaultActive(document) : element;
    }
    globalThis.__zipFocusGeneration = function () { return focusGeneration; };
    function fireFocusEvent(node, type, bubbles, related) {
        var event;
        if (typeof FocusEvent === 'function') {
            event = new FocusEvent(type, {
                bubbles: bubbles, composed: true,
                relatedTarget: related === undefined ? null : related
            });
        }
        else {
            event = new Event(type, { bubbles: bubbles, composed: true });
        }
        if (typeof globalThis.__zipTrustEvent === 'function') {
            globalThis.__zipTrustEvent(event);
        }
        node.dispatchEvent(event);
    }
    function finishValueChange(element) {
        if (!isTextControl(element))
            return;
        var edited = USER_EDIT.has(element);
        var before = FOCUS_VALUE.get(element);
        USER_EDIT.delete(element);
        FOCUS_VALUE.delete(element);
        if (edited && before !== undefined && controlValue(element) !== before) {
            element.dispatchEvent(trustedEvent('change', { bubbles: true, cancelable: false }));
        }
    }
    function retargetToDocument(element) {
        var current = element;
        var guard = 0;
        while (current !== null && current !== undefined && guard < 256) {
            var host = null;
            var node = current.parentNode;
            while (node !== null && node !== undefined) {
                if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
                    host = node['host'];
                    break;
                }
                if (node.nodeType === 11)
                    break;
                node = node.parentNode;
            }
            if (host === null)
                return current;
            current = host;
            guard++;
        }
        return current;
    }
    function shadowRootActive(root) {
        if (root === null || root === undefined || root.nodeType !== 11)
            return null;
        var document_ = root.ownerDocument || (root['host'] && root['host'].ownerDocument);
        if (document_ === null || document_ === undefined)
            return null;
        var active = activeOf(document_);
        if (active === null || active === undefined)
            return null;
        var current = active;
        var guard = 0;
        while (current !== null && current !== undefined && guard < 256) {
            if (current.nodeType === 11 && current.host !== null && current.host !== undefined) {
                current = current.host;
                guard++;
                continue;
            }
            if (current.parentNode === root)
                return current;
            if (current.parentNode === null || current.parentNode === undefined)
                break;
            current = current.parentNode;
            guard++;
        }
        return null;
    }
    globalThis.__zipShadowRootActiveElement = shadowRootActive;
    function flatTreeChildren(element) {
        if (element === null || element === undefined)
            return [];
        var source = (element.nodeType === 1 && element.shadowRoot !== null &&
            element.shadowRoot !== undefined && element.shadowRoot.childNodes)
            ? element.shadowRoot : element;
        var nodes = source.childNodes;
        var out = [];
        if (nodes === null || nodes === undefined)
            return out;
        for (var index = 0; index < nodes.length; index++) {
            var child = nodes[index];
            if (child.nodeType !== 1)
                continue;
            if (child.localName === 'slot' && typeof child['assignedNodes'] === 'function') {
                var assigned = [];
                try {
                    assigned = child['assignedNodes']({ flatten: true });
                }
                catch (error) {
                    assigned = [];
                }
                for (var ai = 0; ai < assigned.length; ai++) {
                    if (assigned[ai].nodeType === 1)
                        out.push(assigned[ai]);
                }
            }
            else {
                out.push(child);
            }
        }
        return out;
    }
    function flatTreeDescendants(root, allowShadowHost) {
        var out = [];
        var stack = [];
        var children = flatTreeChildren(root);
        for (var index = children.length - 1; index >= 0; index--)
            stack.push(children[index]);
        var guard = 0;
        while (stack.length > 0 && guard < 10000) {
            guard++;
            var element = stack.pop();
            out.push(element);
            var next = flatTreeChildren(element);
            for (var ni = next.length - 1; ni >= 0; ni--)
                stack.push(next[ni]);
        }
        return out;
    }
    function focusableInShadow(element, allowNegativeTabindex) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return false;
        if (element['disabled'] === true)
            return false;
        if (plainHas(element, 'hidden'))
            return false;
        if (plainHas(element, 'inert'))
            return false;
        var name = element.localName;
        if (name === 'input' && inputType(element) === 'hidden')
            return false;
        var order = plainGet(element, 'tabindex');
        if (order !== null)
            return allowNegativeTabindex === true || Number(order) >= 0;
        if (name === 'button' || name === 'input' || name === 'select' ||
            name === 'textarea' || name === 'iframe' || name === 'summary')
            return true;
        if (name === 'a' && typeof element.hasAttribute === 'function' &&
            element.hasAttribute('href'))
            return true;
        if (typeof element.hasAttribute === 'function' &&
            element.hasAttribute('contenteditable'))
            return true;
        if (element.shadowRoot !== null && element.shadowRoot !== undefined &&
            element.shadowRoot.delegatesFocus === true)
            return true;
        return false;
    }
    function shadowFocusDelegate(root, allowNegativeTabindex) {
        var elements = flatTreeDescendants(root, true);
        for (var index = 0; index < elements.length; index++) {
            var element = elements[index];
            if (typeof element.hasAttribute === 'function' && element.hasAttribute('autofocus') &&
                focusableInShadow(element, true))
                return element;
        }
        for (var second = 0; second < elements.length; second++) {
            if (focusableInShadow(elements[second], allowNegativeTabindex === true)) {
                return elements[second];
            }
        }
        return null;
    }
    var FOCUS_SCROLL_SUPPRESS = 0;
    function scrollFocusedIntoView(element) {
        if (FOCUS_SCROLL_SUPPRESS > 0)
            return;
        if (element === null || element === undefined || typeof element.getBoundingClientRect !== 'function')
            return;
        var rect = element.getBoundingClientRect();
        if (rect === null || rect === undefined)
            return;
        var viewHeight = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
        var currentY = typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0;
        var delta = 0;
        if (rect.bottom > viewHeight)
            delta = rect.bottom - viewHeight;
        else if (rect.top < 0)
            delta = rect.top;
        if (delta === 0)
            return;
        var document_ = element.ownerDocument;
        var target = Math.max(0, currentY + delta);
        if (typeof globalThis.scrollTo === 'function')
            globalThis.scrollTo(0, target);
        if (document_ !== null && document_ !== undefined && typeof document_.dispatchEvent === 'function') {
            try {
                document_.dispatchEvent(trustedEvent('scroll', { bubbles: false, cancelable: false }));
            }
            catch (error) { }
        }
    }
    function focusElementCore(element) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return;
        if (element.shadowRoot !== null && element.shadowRoot !== undefined &&
            element.shadowRoot.delegatesFocus === true) {
            var delegate = shadowFocusDelegate(element.shadowRoot, true);
            if (delegate !== null && delegate !== element) {
                focusElementCore(delegate);
                return;
            }
        }
        globalThis.__zipSetFocus(element, true);
        scrollFocusedIntoView(element);
    }
    globalThis.__zipActiveElement = function (document_) {
        return retargetToDocument(activeOf(document_));
    };
    globalThis.__zipSetFocus = function (element, focused) {
        var document = element.ownerDocument;
        var previous = activeOf(document);
        var fallback = defaultActive(document);
        if (focused) {
            if (previous === element && ACTIVE.get(document) === element)
                return;
            // The default active element is not focusable, so it does not get a
            // `blur` when the first element takes the focus.
            if (previous !== null && previous !== undefined && previous !== fallback) {
                finishValueChange(previous);
                fireFocusEvent(previous, 'blur', false, element);
                fireFocusEvent(previous, 'focusout', true, element);
            }
            if (isTextControl(element)) {
                FOCUS_VALUE.set(element, controlValue(element));
                USER_EDIT.delete(element);
            }
            ACTIVE.set(document, element);
            try {
                Object.defineProperty(document, ACTIVE_KEY, {
                    value: element, writable: true, configurable: true
                });
            }
            catch (error) { }
            focusGeneration += 1;
            fireFocusEvent(element, 'focus', false, (previous === fallback ? null : previous));
            fireFocusEvent(element, 'focusin', true, (previous === fallback ? null : previous));
            // A focused element of a child browsing context also focuses its
            // browsing context container in the parent document.
            var view = document.defaultView;
            if (view !== null && view !== undefined &&
                view.frameElement !== null && view.frameElement !== undefined) {
                var parentView = view.parent;
                if (parentView !== null && parentView !== undefined &&
                    typeof parentView.__zipSetFocus === 'function') {
                    var parentDocument = view.frameElement.ownerDocument;
                    var parentActive = typeof parentView.__zipActiveElement === 'function'
                        ? parentView.__zipActiveElement(parentDocument) : null;
                    if (parentActive !== null && parentActive !== undefined &&
                        parentActive !== view.frameElement &&
                        parentActive !== (parentDocument !== null && parentDocument !== undefined
                            ? parentDocument.body : null) &&
                        parentActive !== (parentDocument !== null && parentDocument !== undefined
                            ? parentDocument.documentElement : null)) {
                        try {
                            Object.defineProperty(view, '__zipFramePreviousFocus', {
                                value: { view: parentView, element: parentActive },
                                writable: true, configurable: true
                            });
                        }
                        catch (error) { }
                    }
                    parentView.__zipSetFocus(view.frameElement, true);
                }
            }
            return;
        }
        if (previous !== element)
            return;
        ACTIVE.delete(document);
        try {
            document[ACTIVE_KEY] = undefined;
        }
        catch (error) { }
        focusGeneration += 1;
        fireFocusEvent(element, 'blur', false, null);
        fireFocusEvent(element, 'focusout', true, null);
        finishValueChange(element);
    };
    function focus() {
        var document = this.ownerDocument;
        // An element outside the document cannot take the focus. A node in a
        // shadow tree of a connected host is connected even though the document
        // does not hold it in its own tree.
        if (!document || this.isConnected !== true) {
            return;
        }
        if (this.localName === 'label') {
            var control = null;
            var forId = plainGet(this, 'for');
            if (forId !== null && forId !== '') {
                control = elementById(document, forId);
            }
            if (control === null && typeof this.querySelector === 'function') {
                control = this.querySelector('button, input, select, textarea');
            }
            if (control !== null && control !== undefined && control !== this) {
                control['focus']();
                return;
            }
        }
        if (isDisabledControl(this)) {
            return;
        }
        if (isInertForFocus(this)) {
            return;
        }
        focusElementCore(this);
    }
    function blur() {
        globalThis.__zipSetFocus(this, false);
    }
    // A parsed element keeps `Element.prototype`, so the method goes there and not
    // on `HTMLElement.prototype`, where the HTML standard puts it.
    define(Element.prototype, 'focus', focus);
    define(Element.prototype, 'blur', blur);
    var POINTER_CAPTURE = new Map();
    function pointerCaptureKey(pointerId) {
        var id = Number(pointerId);
        return Number.isFinite(id) ? id : 0;
    }
    define(Element.prototype, 'setPointerCapture', function setPointerCapture(pointerId) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        POINTER_CAPTURE.set(pointerCaptureKey(pointerId), this);
    });
    define(Element.prototype, 'releasePointerCapture', function releasePointerCapture(pointerId) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        var key = pointerCaptureKey(pointerId);
        if (POINTER_CAPTURE.get(key) === this)
            POINTER_CAPTURE.delete(key);
    });
    define(Element.prototype, 'hasPointerCapture', function hasPointerCapture(pointerId) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) === this;
    });
    globalThis.__zipPointerCaptureTarget = function (pointerId) {
        return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) || null;
    };
    globalThis.__zipReleasePointerCapture = function (pointerId) {
        POINTER_CAPTURE.delete(pointerCaptureKey(pointerId));
    };
    function selectorReadOnly(element) {
        var name = element.localName;
        if (name === 'input' || name === 'textarea') {
            return isDisabledControl(element) || plainHas(element, 'readonly');
        }
        if (name === 'select' || name === 'button' || name === 'fieldset') {
            return isDisabledControl(element);
        }
        return true;
    }
    function selectorValid(element) {
        var name = element.localName;
        if (name === 'form' || name === 'fieldset') {
            var controls = name === 'form' ? formValidationControls(element)
                : (typeof element.querySelectorAll === 'function'
                    ? element.querySelectorAll('button, input, object, output, select, textarea') : []);
            for (var index = 0; index < controls.length; index++) {
                var control = controls[index];
                if (LISTED_FORM[control.localName] !== true)
                    continue;
                if (control.willValidate !== true)
                    continue;
                if (isValidControl(control) !== true)
                    return false;
            }
            return true;
        }
        if (LISTED_FORM[name] !== true)
            return true;
        if (element['willValidate'] !== true)
            return true;
        return isValidControl(element);
    }
    function valueMatchesValid(element) {
        return element.localName !== 'output' && selectorValid(element);
    }
    function valueMatchesInvalid(element) {
        return element.localName !== 'output' && !selectorValid(element);
    }
    function languageMatches(value, language) {
        var actual = String(value).toLowerCase();
        var wanted = String(language).trim().toLowerCase();
        if (wanted === '' || actual === wanted)
            return actual === wanted;
        return actual.indexOf(wanted + '-') === 0;
    }
    function elementLanguage(element) {
        var current = element;
        while (current !== null && current !== undefined && current.nodeType === 1) {
            var value = null;
            if (typeof current.getAttribute === 'function') {
                var isHtml = current.namespaceURI === 'http://www.w3.org/1999/xhtml';
                if (isHtml) {
                    value = current.getAttribute('lang');
                }
                if (value === null || value === undefined) {
                    value = current.getAttributeNS && current.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang');
                }
            }
            if (value !== null && value !== undefined) {
                return String(value);
            }
            var parent = current.parentElement;
            if (parent === null || parent === undefined) {
                var parentNode = current.parentNode;
                if (parentNode !== null && parentNode !== undefined &&
                    parentNode.nodeType === 11 && parentNode['host']) {
                    parent = parentNode['host'];
                }
            }
            current = parent;
        }
        var document_ = (element.ownerDocument || globalThis.document);
        if (document_ !== null && document_ !== undefined &&
            typeof document_.__zipContentLanguage === 'string') {
            return document_.__zipContentLanguage;
        }
        return null;
    }
    function languageCondition(element, argument) {
        var language = elementLanguage(element);
        if (language === null)
            return false;
        var parts = String(argument).split(',');
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index].trim();
            if (part.length >= 2 &&
                ((part.charAt(0) === '"' && part.charAt(part.length - 1) === '"') ||
                    (part.charAt(0) === "'" && part.charAt(part.length - 1) === "'"))) {
                part = part.slice(1, -1);
            }
            else {
                part = part.split(/\s+/)[0];
            }
            if (languageMatches(language, part))
                return true;
        }
        return false;
    }
    function strongDirectionOfText(text) {
        var value = String(text);
        for (var index = 0; index < value.length; index++) {
            var code = value.charCodeAt(index);
            if (code === 0x200F)
                return 'rtl';
            if (code === 0x200E)
                return 'ltr';
            if ((code >= 0x0590 && code <= 0x08FF) ||
                (code >= 0xFB1D && code <= 0xFDFF) ||
                (code >= 0xFE70 && code <= 0xFEFF)) {
                return 'rtl';
            }
            var character = value.charAt(index);
            if (character.toLowerCase() !== character.toUpperCase())
                return 'ltr';
        }
        return null;
    }
    function firstStrongInChildren(element) {
        var children = element.childNodes;
        if (!children)
            return null;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child === null || child === undefined)
                continue;
            if (child.nodeType === 1) {
                var name = String(child.localName || '').toLowerCase();
                var namespace = child.namespaceURI;
                if (name === 'template')
                    continue;
                if (namespace === 'http://www.w3.org/1999/xhtml' &&
                    (name === 'script' || name === 'style' || name === 'textarea' ||
                        name === 'bdi')) {
                    continue;
                }
                var childDir = plainGet(child, 'dir');
                var childDirValue = null;
                if (childDir !== null && childDir !== undefined) {
                    childDirValue = String(childDir).trim().toLowerCase();
                    if (childDirValue === 'ltr' || childDirValue === 'rtl' ||
                        childDirValue === 'auto')
                        continue;
                }
                if (isHtmlTag(child, 'slot'))
                    return slotDirectionality(child);
                var nested = firstStrongInChildren(child);
                if (nested !== null)
                    return nested;
            }
            else if (child.nodeType === 3 || child.nodeType === 4) {
                var direction = strongDirectionOfText(child['data']);
                if (direction !== null)
                    return direction;
            }
        }
        return null;
    }
    var DIRECTIONLESS_INPUT_TYPES = {
        date: true, month: true, week: true, time: true, 'datetime-local': true,
        number: true, range: true, color: true, checkbox: true, radio: true,
        file: true, image: true
    };
    function slotHostOf(slot) {
        try {
            var root = (typeof slot.getRootNode === 'function' ? slot.getRootNode() : null);
            if (root !== null && root !== undefined && root.host !== null &&
                root.host !== undefined)
                return root.host;
        }
        catch (error) { }
        return null;
    }
    function slotDirectionality(slot) {
        var assigned = null;
        if (typeof slot['assignedNodes'] === 'function') {
            try {
                assigned = slot['assignedNodes']({ flatten: true });
                if (assigned === null || assigned === undefined || assigned.length === 0) {
                    assigned = slot['assignedNodes']();
                }
            }
            catch (error) {
                assigned = null;
            }
        }
        if (assigned !== null && assigned !== undefined) {
            for (var index = 0; index < assigned.length; index++) {
                var node = assigned[index];
                if (node.nodeType === 1) {
                    if (isHtmlTag(node, 'slot'))
                        return slotDirectionality(node);
                    return directionalityOf(node);
                }
                if (node.nodeType === 3 || node.nodeType === 4) {
                    var host = slotHostOf(slot);
                    return host === null ? 'ltr' : directionalityOf(host);
                }
            }
        }
        var fallbackHost = slotHostOf(slot);
        return fallbackHost === null ? 'ltr' : directionalityOf(fallbackHost);
    }
    function autoDirectionality(element) {
        if (isInput(element)) {
            if (DIRECTIONLESS_INPUT_TYPES[inputType(element)] === true)
                return 'ltr';
            return strongDirectionOfText(controlValue(element)) || 'ltr';
        }
        if (isTextarea(element)) {
            return strongDirectionOfText(controlValue(element)) || 'ltr';
        }
        if (isHtmlTag(element, 'slot') && typeof element['assignedNodes'] === 'function') {
            var assigned = null;
            try {
                assigned = element['assignedNodes']();
            }
            catch (error) {
                assigned = null;
            }
            if (assigned === null || assigned === undefined || assigned.length === 0) {
                assigned = [];
                var fallbackChildren = element.childNodes;
                if (fallbackChildren) {
                    for (var fallbackIndex = 0; fallbackIndex < fallbackChildren.length; fallbackIndex++) {
                        var fallbackChild = fallbackChildren[fallbackIndex];
                        if (fallbackChild.nodeType === 1 && isHtmlTag(fallbackChild, 'slot'))
                            continue;
                        assigned.push(fallbackChild);
                    }
                }
            }
            if (assigned !== null && assigned !== undefined) {
                for (var index = 0; index < assigned.length; index++) {
                    var node = assigned[index];
                    if (node.nodeType === 3 || node.nodeType === 4) {
                        var direction = strongDirectionOfText(node.data);
                        if (direction !== null)
                            return direction;
                    }
                    else if (node.nodeType === 1) {
                        if (isHtmlTag(node, 'bdi'))
                            continue;
                        if (isHtmlTag(node, 'slot') && node.parentNode === element)
                            continue;
                        var assignedDir = plainGet(node, 'dir');
                        if (assignedDir !== null && assignedDir !== undefined) {
                            var assignedDirValue = String(assignedDir).trim().toLowerCase();
                            if (assignedDirValue === 'ltr' || assignedDirValue === 'rtl' ||
                                assignedDirValue === 'auto')
                                continue;
                        }
                        if (isHtmlTag(node, 'slot')) {
                            var slotDirection = slotDirectionality(node);
                            if (slotDirection !== null)
                                return slotDirection;
                        }
                        var nested = firstStrongInChildren(node);
                        if (nested !== null)
                            return nested;
                    }
                }
                return 'ltr';
            }
        }
        return firstStrongInChildren(element) || 'ltr';
    }
    function directionalityOf(element) {
        var current = element;
        while (current !== null && current !== undefined && current.nodeType === 1) {
            var raw = null;
            try {
                raw = plainGet(current, 'dir');
            }
            catch (error) {
                raw = null;
            }
            if (raw !== null && raw !== undefined) {
                var value = String(raw).trim().toLowerCase();
                if (value === 'rtl')
                    return 'rtl';
                if (value === 'ltr')
                    return 'ltr';
                if (value === 'auto')
                    return autoDirectionality(current);
            }
            if (isHtmlTag(current, 'bdi'))
                return autoDirectionality(current);
            if (isInput(current) && inputType(current) === 'tel')
                return 'ltr';
            if (isHtmlTag(current, 'slot')) {
                var slotDirection = slotDirectionality(current);
                if (slotDirection !== null)
                    return slotDirection;
            }
            var parent = current.parentNode;
            if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
                parent['host'] !== null && parent['host'] !== undefined) {
                current = parent['host'];
                continue;
            }
            if (parent === null || parent === undefined || parent.nodeType !== 1)
                break;
            current = parent;
        }
        return 'ltr';
    }
    globalThis.__zipDirectionality = directionalityOf;
    getter(Element.prototype, 'dir', function () {
        var raw = plainGet(this, 'dir');
        if (raw === null || raw === undefined)
            return '';
        var value = String(raw).toLowerCase();
        return value === 'ltr' || value === 'rtl' || value === 'auto' ? value : '';
    });
    setter(Element.prototype, 'dir', function (value) {
        var text = String(value);
        if (text === '')
            this.removeAttribute('dir');
        else
            this.setAttribute('dir', text);
    });
    function headingOffsetOf(element) {
        var raw = plainGet(element, 'headingoffset');
        if (raw === null || raw === undefined || String(raw).trim() === '')
            return 0;
        var number = parseInt(String(raw).trim(), 10);
        if (!isFinite(number) || number < 1)
            return 0;
        return number;
    }
    function headingLevelOf(element) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return null;
        if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml')
            return null;
        var name = element.localName;
        if (name !== 'h1' && name !== 'h2' && name !== 'h3' &&
            name !== 'h4' && name !== 'h5' && name !== 'h6')
            return null;
        var base = Number(name.charAt(1));
        var chain = [];
        var node = element;
        var guard = 0;
        while (node !== null && node !== undefined && guard < 512) {
            guard++;
            chain.push(node);
            if (node.parentNode !== null && node.parentNode !== undefined) {
                node = node.parentNode;
            }
            else if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
                node = node['host'];
            }
            else {
                break;
            }
        }
        var offset = 0;
        for (var index = chain.length - 1; index >= 0; index--) {
            var current = chain[index];
            if (current === null || current === undefined || current.nodeType !== 1)
                continue;
            if (plainHas(current, 'headingreset'))
                offset = 0;
            offset += headingOffsetOf(current);
        }
        var level = base + offset;
        if (level > 9)
            level = 9;
        if (level < 1)
            level = 1;
        return level;
    }
    getter(Element.prototype, 'headingOffset', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        return headingOffsetOf(this);
    });
    setter(Element.prototype, 'headingOffset', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        var number = Number(value);
        if (!isFinite(number) || number < 0)
            number = 0;
        number = Math.floor(number);
        this.setAttribute('headingoffset', String(number));
    });
    getter(Element.prototype, 'headingReset', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        return plainHas(this, 'headingreset');
    });
    setter(Element.prototype, 'headingReset', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        if (value)
            this.setAttribute('headingreset', '');
        else
            this.removeAttribute('headingreset');
    });
    function pseudoCondition(element, pseudo, argument) {
        if (pseudo === 'heading') {
            var noHeading = headingLevelOf(element);
            if (noHeading === null)
                return false;
            var wantedHeading = String(argument).trim();
            if (wantedHeading === '')
                return true;
            return Number(wantedHeading) === noHeading;
        }
        if (pseudo === 'valid')
            return valueMatchesValid(element);
        if (pseudo === 'invalid')
            return valueMatchesInvalid(element);
        if (pseudo === 'read-only')
            return selectorReadOnly(element);
        if (pseudo === 'read-write')
            return !selectorReadOnly(element);
        if (pseudo === 'lang')
            return languageCondition(element, argument);
        if (pseudo === 'dir') {
            var wanted = String(argument).trim().toLowerCase();
            return wanted === directionalityOf(element);
        }
        return false;
    }
    var PSEUDO_TOKEN = /:(invalid|valid|read-only|read-write)(?![-\w(])/;
    var LANG_TOKEN = /:lang\(([^)]*)\)/i;
    var DIR_TOKEN = /:dir\(([^)]*)\)/i;
    var HEADING_TOKEN = /:heading(?:\(([^)]*)\))?(?![\w-])/i;
    function parsePseudoSelector(selector) {
        var text = String(selector).trim();
        var match = PSEUDO_TOKEN.exec(text);
        if (match !== null) {
            var base = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
            if (PSEUDO_TOKEN.test(base))
                return null;
            return { base: base === '' ? '*' : base, pseudo: match[1], argument: '' };
        }
        match = LANG_TOKEN.exec(text);
        if (match !== null) {
            var langBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
            if (LANG_TOKEN.test(langBase))
                return null;
            return { base: langBase === '' ? '*' : langBase, pseudo: 'lang', argument: match[1] };
        }
        match = DIR_TOKEN.exec(text);
        if (match !== null) {
            var dirBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
            if (DIR_TOKEN.test(dirBase))
                return null;
            return { base: dirBase === '' ? '*' : dirBase, pseudo: 'dir', argument: match[1] };
        }
        match = HEADING_TOKEN.exec(text);
        if (match !== null) {
            var headingBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
            if (HEADING_TOKEN.test(headingBase))
                return null;
            return {
                base: headingBase === '' ? '*' : headingBase, pseudo: 'heading',
                argument: match[1] === undefined ? '' : match[1]
            };
        }
        return null;
    }
    var previousMatches = Element.prototype.matches;
    if (typeof previousMatches === 'function') {
        define(Element.prototype, 'matches', function (selector) {
            var text = String(selector).trim();
            if (text === ':focus') {
                var document_ = this.ownerDocument;
                if (document_ === null || document_ === undefined)
                    return false;
                var active = activeOf(document_);
                return active === this || retargetToDocument(active) === this;
            }
            if (text === ':active') {
                return this === globalThis.__zipActivePointerTarget;
            }
            if (text === ':modal') {
                return isDialog(this) && dialogOpen(this) && this.isConnected === true &&
                    DIALOG_MODAL.has(this);
            }
            if (text === ':open') {
                return isDialog(this) && dialogOpen(this);
            }
            if (text === ':popover-open') {
                return this !== null && typeof this === 'object' && POPOVER_OPEN.has(this);
            }
            if (text === ':indeterminate') {
                return isInput(this) && indeterminateOf(this);
            }
            if (text === ':checked') {
                if (isInput(this))
                    return checkedOf(this);
                if (this.localName === 'option')
                    return plainHas(this, 'selected');
            }
            if (text === ':valid')
                return valueMatchesValid(this);
            if (text === ':invalid')
                return valueMatchesInvalid(this);
            if (text === ':read-only')
                return selectorReadOnly(this);
            if (text === ':read-write')
                return !selectorReadOnly(this);
            var parsed = parsePseudoSelector(text);
            if (parsed !== null) {
                return previousMatches.call(this, parsed.base) &&
                    pseudoCondition(this, parsed.pseudo, parsed.argument);
            }
            return previousMatches.apply(this, arguments);
        });
    }
    function selectWithPseudo(root, selector, queryAll) {
        var text = String(selector);
        var parts = text.split(',');
        var parsedParts = [];
        var hasPseudo = false;
        var sanitized = [];
        for (var index = 0; index < parts.length; index++) {
            var parsed = parsePseudoSelector(parts[index]);
            if (parsed !== null) {
                hasPseudo = true;
                parsedParts.push(parsed);
                sanitized.push(parsed.base);
            }
            else {
                parsedParts.push(null);
                sanitized.push(parts[index]);
            }
        }
        if (!hasPseudo)
            return null;
        // Validate the whole selector first, so a bad selector still throws.
        queryAll.call(root, sanitized.join(', '));
        var candidates = queryAll.call(root, '*');
        var found = [];
        for (var at = 0; at < candidates.length; at++) {
            var element = candidates[at];
            for (var branch = 0; branch < parts.length; branch++) {
                var rule = parsedParts[branch];
                var matched = rule !== null
                    ? (previousMatches.call(element, rule.base) &&
                        pseudoCondition(element, rule.pseudo, rule.argument))
                    : previousMatches.call(element, parts[branch]);
                if (matched) {
                    found.push(element);
                    break;
                }
            }
        }
        return found;
    }
    if (typeof globalThis.__zipLiveNodeList === 'function') {
        var wrapSelectors = function (prototype) {
            if (prototype === null || prototype === undefined)
                return;
            var all = prototype.querySelectorAll;
            var one = prototype.querySelector;
            if (typeof all === 'function') {
                define(prototype, 'querySelectorAll', function (selector) {
                    var found = selectWithPseudo(this, selector, all);
                    if (found === null)
                        return all.apply(this, arguments);
                    return globalThis.__zipLiveNodeList(function () { return found; });
                });
            }
            if (typeof one === 'function') {
                define(prototype, 'querySelector', function (selector) {
                    var found = selectWithPseudo(this, selector, all);
                    if (found === null)
                        return one.apply(this, arguments);
                    return found.length === 0 ? null : found[0];
                });
            }
        };
        wrapSelectors(Element.prototype);
        if (globalThis.__zipParentNode !== null &&
            typeof globalThis.__zipParentNode === 'object') {
            wrapSelectors(globalThis.__zipParentNode);
        }
        if (typeof globalThis.Document === 'function') {
            wrapSelectors(globalThis.Document.prototype);
        }
        if (typeof globalThis.DocumentFragment === 'function') {
            wrapSelectors(globalThis.DocumentFragment.prototype);
        }
    }
    globalThis.__zipAdoptInterfaces = function (document) {
        wrap(document, 'createElement', 'createElement', 1);
        wrap(document, 'createElementNS', 'createElementNS', 2);
    };
    globalThis.__zipAdoptElement = adopt;
    globalThis.__zipAdoptTree = adoptTree;
    // Activation: `click()` and the behavior a click event runs on the nearest
    // element that has one. The checkedness of a checkbox or radio lives here in
    // a WeakMap, keyed by the wrapper, so no tree field carries it. The events
    // module calls the two hooks from `dispatchEvent`.
    var CHECKED = new WeakMap();
    var INDETERMINATE = new WeakMap();
    var INDETERMINATE_DIRTY = new WeakSet();
    var TABLE_COLLECTIONS = new WeakMap();
    function getter(object, name, read) {
        Object.defineProperty(object, name, { get: read, configurable: true });
    }
    function setter(object, name, write) {
        Object.defineProperty(object, name, { set: write, configurable: true });
    }
    function reflect(prototype, name, fallback) {
        getter(prototype, name, function () {
            var value = this.getAttribute(name);
            return value === null ? fallback : String(value).toLowerCase();
        });
        setter(prototype, name, function (value) {
            this.setAttribute(name, String(value));
        });
    }
    var INPUT_TYPES = {
        hidden: true, text: true, search: true, tel: true, url: true, email: true,
        password: true, date: true, month: true, week: true, time: true,
        'datetime-local': true, number: true, range: true, color: true,
        checkbox: true, radio: true, file: true, submit: true, image: true,
        reset: true, button: true
    };
    function asciiLower(text) {
        return String(text).replace(/[A-Z]/g, function (character) {
            return String.fromCharCode(character.charCodeAt(0) + 32);
        });
    }
    function inputType(element) {
        var value = plainGet(element, 'type');
        if (value === null)
            return 'text';
        var lowered = asciiLower(value);
        return INPUT_TYPES[lowered] === true ? lowered : 'text';
    }
    function buttonTypeOf(element) {
        var value = plainGet(element, 'type');
        if (value === null)
            return 'submit';
        var lowered = asciiLower(value);
        if (lowered === 'reset' || lowered === 'button')
            return lowered;
        return 'submit';
    }
    function checkedOf(element) {
        var stored = CHECKED.get(element);
        if (stored !== undefined)
            return stored === true;
        return plainHas(element, 'checked');
    }
    // An element is rendered when it is in the document, also inside a shadow
    // tree whose host is in the document.
    function rendered(element) {
        if (element.isConnected === true)
            return true;
        var node = element;
        while (node.parentNode !== null && node.parentNode !== undefined) {
            node = node.parentNode;
        }
        var host = node['host'];
        return host !== null && host !== undefined && host.isConnected === true;
    }
    function treeRoot(node) {
        var current = node;
        while (true) {
            var parent = current.parentNode;
            if (parent === null || parent === undefined)
                return current;
            current = parent;
        }
    }
    function nearestAncestorForm(element) {
        var node = element.parentNode;
        while (node !== null && node !== undefined) {
            if (rawProperty(node, 'localName') === 'form')
                return node;
            node = node.parentNode;
        }
        return null;
    }
    // The form a listed form element belongs to: the `form` attribute names a
    // form by id in the root of the element, and an ancestor `form` is the
    // default. A move changes the answer, so the getter reads the tree each time.
    function formOwner(element) {
        var id = plainGet(element, 'form');
        if (id === '')
            return null;
        if (id !== null) {
            if (element.isConnected === true) {
                var document = element.ownerDocument;
                var root = element.getRootNode === undefined ? document : element.getRootNode();
                if (root === null || root === undefined)
                    return null;
                var named = elementById(root, id);
                if (named !== null && rawProperty(named, 'localName') === 'form')
                    return named;
                return null;
            }
        }
        else {
            var parserForm = PARSER_FORMS.get(element);
            if (parserForm !== undefined && treeRoot(parserForm) === treeRoot(element)) {
                return parserForm;
            }
        }
        return nearestAncestorForm(element);
    }
    globalThis.__zipUserInputValue = function (element, raw) {
        if (element === null || typeof element !== 'object')
            return;
        var text = String(raw);
        if (inputType(element) === 'number' && isValidFloat(text) === false) {
            if (/^[+-]?\d+\.$/.test(text) && isValidFloat(text.slice(0, -1))) {
                storeValue(element, text.slice(0, -1));
            }
            else {
                BAD_INPUT.add(element);
                VALUES.set(element, '');
            }
        }
        else {
            storeValue(element, raw);
        }
        USER_EDIT.add(element);
        USER_MODIFIED.add(element);
    };
    globalThis.__zipFormOwnerFor = function (element) {
        if (element === null || typeof element !== 'object')
            return null;
        return formOwner(element);
    };
    globalThis.__zipParserAssociate = function (control, form) {
        if (control === null || typeof control !== 'object')
            return;
        if (form === null || typeof form !== 'object')
            return;
        PARSER_FORMS.set(control, form);
    };
    // `getElementById` also matches a namespaced `id` attribute; the `form`
    // attribute only names a form through a null-namespace id.
    function elementById(root, id) {
        if (root === null || root === undefined)
            return null;
        if (root.nodeType === 1 && plainGet(root, 'id') === id)
            return root;
        if (typeof root.querySelectorAll !== 'function')
            return null;
        var all = root.querySelectorAll('*');
        for (var index = 0; index < all.length; index += 1) {
            if (plainGet(all[index], 'id') === id)
                return all[index];
        }
        return null;
    }
    function radioGroup(element) {
        var name = plainGet(element, 'name');
        var document = element.ownerDocument;
        var group = [];
        if (name === null || name === '' || document === null || document === undefined) {
            return group;
        }
        var root = (element.getRootNode === undefined ? document : element.getRootNode());
        if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
            root = document;
        }
        var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('input') : [];
        var owner = formOwner(element);
        for (var index = 0; index < all.length; index += 1) {
            var other = all[index];
            if (other === element)
                continue;
            if (inputType(other) !== 'radio')
                continue;
            if (plainGet(other, 'name') !== name)
                continue;
            if (formOwner(other) !== owner)
                continue;
            group.push(other);
        }
        return group;
    }
    function uncheckRadioGroup(element) {
        if (inputType(element) !== 'radio')
            return;
        var group = radioGroup(element);
        for (var index = 0; index < group.length; index += 1) {
            CHECKED.set(group[index], false);
        }
    }
    // A radio clears the other members of its group. The pre-activation state of
    // a click keeps the group, so a canceled click leaves the old radio checked.
    function setChecked(element, value, keepGroup) {
        var on = Boolean(value);
        CHECKED.set(element, on);
        if (!on || keepGroup === true || inputType(element) !== 'radio')
            return;
        var group = radioGroup(element);
        for (var index = 0; index < group.length; index += 1) {
            CHECKED.set(group[index], false);
        }
    }
    function checkable(element) {
        if (element.localName !== 'input')
            return false;
        var kind = inputType(element);
        return kind === 'checkbox' || kind === 'radio';
    }
    function resetButton(element) {
        if (element.localName === 'button') {
            return buttonTypeOf(element) === 'reset';
        }
        return element.localName === 'input' && inputType(element) === 'reset';
    }
    // The elements a `label` can name, and the control it labels: the `for`
    // attribute names one by id, and the first labelable descendant is the
    // default.
    var LABELABLE = {
        button: true, input: true, meter: true, output: true, progress: true,
        select: true, textarea: true
    };
    function labeledControl(label) {
        var id = plainGet(label, 'for');
        if (id !== null && id !== '') {
            var document = label.ownerDocument;
            var root = (label.getRootNode === undefined ? document : label.getRootNode());
            var named = root === null || root === undefined || root.getElementById === undefined
                ? null : root.getElementById(id);
            if (named !== null && named !== undefined && LABELABLE[named.localName] === true) {
                return named;
            }
            return null;
        }
        if (typeof label.querySelectorAll !== 'function')
            return null;
        var found = label.querySelectorAll('button, input, meter, output, progress, select, textarea');
        return found.length > 0 ? found[0] : null;
    }
    getter(Element.prototype, 'list', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (this.localName !== 'input')
            return undefined;
        var id = plainGet(this, 'list');
        if (id === null)
            return null;
        var root = this.getRootNode === undefined ? this.ownerDocument : this.getRootNode();
        if (root === null || root === undefined)
            return null;
        var found = elementById(root, String(id));
        return found !== null && found !== undefined && found.localName === 'datalist' ? found : null;
    });
    getter(Element.prototype, 'labels', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (LABELABLE[this.localName] !== true)
            return null;
        if (this.localName === 'input' && inputType(this) === 'hidden')
            return null;
        var element = this;
        function collect() {
            var found = [];
            var root = (element.getRootNode === undefined ? element.ownerDocument : element.getRootNode());
            if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
                return found;
            }
            var all = root.querySelectorAll('label');
            for (var index = 0; index < all.length; index++) {
                if (labeledControl(all[index]) === element)
                    found.push(all[index]);
            }
            return found;
        }
        return typeof globalThis.__zipLiveNodeList === 'function'
            ? globalThis.__zipLiveNodeList(collect) : collect();
    });
    // Interactive content does not forward from its label: a click on a button
    // inside a label leaves the label alone.
    var INTERACTIVE = {
        a: true, audio: true, button: true, details: true, embed: true, iframe: true,
        img: true, input: true, label: true, object: true, select: true,
        textarea: true, video: true
    };
    function interactiveContent(node) {
        return node !== null && typeof node === 'object' &&
            typeof node.localName === 'string' && INTERACTIVE[node.localName] === true;
    }
    // A click on the summary of a details, or on the details itself, opens or
    // closes it, and the `toggle` event follows.
    function toggles(element) {
        return element.localName === 'details';
    }
    function toggleDetails(element) {
        if (plainHas(element, 'open'))
            element.removeAttribute('open');
        else
            element.setAttribute('open', '');
    }
    function submitButton(element) {
        if (element.localName === 'button') {
            return buttonTypeOf(element) === 'submit';
        }
        if (element.localName === 'input') {
            var kind = inputType(element);
            return kind === 'submit' || kind === 'image';
        }
        return false;
    }
    // A link follows its `href`. Only a `javascript:` URL has an effect here:
    // the engine does not navigate, so another URL changes nothing.
    // The SVG `<a>` an SVG `<use>` element instantiates, when its `href` is a
    // local `#id` reference. A click on the `<use>` element follows that link.
    function useLinkAnchor(element) {
        if (element.namespaceURI !== 'http://www.w3.org/2000/svg')
            return null;
        if (element.localName !== 'a' && element.localName !== 'use')
            return null;
        if (element.localName !== 'use')
            return null;
        var href = svgLinkHref(element);
        if (href === null || href.charAt(0) !== '#')
            return null;
        var id = href.slice(1);
        if (id === '')
            return null;
        var target = null;
        var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null);
        if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
            target = root.getElementById(id);
        }
        if ((target === null || target === undefined) && element.ownerDocument &&
            typeof element.ownerDocument.getElementById === 'function') {
            target = element.ownerDocument.getElementById(id);
        }
        if (target === null || target === undefined)
            return null;
        if (target.namespaceURI !== 'http://www.w3.org/2000/svg' || target.localName !== 'a') {
            return null;
        }
        return target;
    }
    function svgLinkHref(element) {
        if (element.namespaceURI !== 'http://www.w3.org/2000/svg')
            return null;
        var value = null;
        if (typeof element.getAttribute === 'function') {
            value = element.getAttribute('href');
            if (value === null || value === undefined) {
                value = typeof element.getAttributeNS === 'function'
                    ? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') : null;
                if (value === null || value === undefined)
                    value = element.getAttribute('xlink:href');
            }
        }
        if (value === null || value === undefined)
            return null;
        value = String(value);
        return value === '' ? null : value;
    }
    function followsLink(element) {
        if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
            if (element.localName === 'a')
                return svgLinkHref(element) !== null;
            if (element.localName === 'use') {
                var anchor = useLinkAnchor(element);
                return anchor !== null && svgLinkHref(anchor) !== null;
            }
            return false;
        }
        if (element.localName !== 'a' && element.localName !== 'area')
            return false;
        return linkHref(element) !== null;
    }
    // The `href` of a link. The attribute is the usual source. A script can leave
    // an own `href` property on an element of another namespace, and that value
    // counts too; an empty one names no link.
    function linkHref(element) {
        if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
            return svgLinkHref(element);
        }
        var value = plainGet(element, 'href');
        if (value !== null)
            return String(value);
        if (typeof element['href'] === 'string') {
            return element['href'] === '' ? null : element['href'];
        }
        return null;
    }
    // `href` of a link is its attribute resolved against the base URL of the
    // document (HTML standard). A parsed element keeps `Element.prototype`, so the
    // accessors live there and check the tag, as `form` and `checked` do.
    var SVG_HREF = new WeakMap();
    function svgHrefObject(element) {
        var existing = SVG_HREF.get(element);
        if (existing !== undefined)
            return existing;
        var object = {
            get baseVal() {
                var value = plainGet(element, 'href');
                return value === null ? '' : String(value);
            },
            set baseVal(value) {
                element.setAttribute('href', String(value));
            },
            get animVal() {
                var value = plainGet(element, 'href');
                return value === null ? '' : String(value);
            }
        };
        SVG_HREF.set(element, object);
        return object;
    }
    getter(Element.prototype, 'href', function () {
        if (this.localName !== 'a' && this.localName !== 'area')
            return undefined;
        if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
            return svgHrefObject(this);
        }
        var value = plainGet(this, 'href');
        if (value === null)
            return '';
        var text = String(value);
        var base = formBase(this);
        if (base.length === 0)
            return text;
        try {
            if (typeof URL === 'function')
                return new URL(text, base).href;
        }
        catch (error) {
            // A value that does not parse reads back as it is written.
        }
        return text;
    });
    setter(Element.prototype, 'href', function (value) {
        if (this.localName !== 'a' && this.localName !== 'area')
            return;
        this.setAttribute('href', String(value));
    });
    // The engine does not navigate, so a link with a fragment only changes the
    // hash of the realm, and `hashchange` follows as a task. The host gives the
    // page its `location` object; the hash is the part that changes here.
    var HASH = '';
    function documentURL() {
        var page = globalThis.document;
        if (page === null || page === undefined)
            return '';
        var url = page.URL;
        return url === null || url === undefined ? '' : String(url);
    }
    function locationObject() {
        var location = globalThis.location;
        return location !== null && typeof location === 'object' ? location : null;
    }
    function baseURL() {
        var document_ = globalThis.document;
        if (document_ !== null && document_ !== undefined &&
            typeof document_.baseURI === 'string' && document_.baseURI !== '') {
            var base = document_.baseURI;
            var hashAt = base.indexOf('#');
            return hashAt < 0 ? base : base.slice(0, hashAt);
        }
        var location = locationObject();
        var href = location !== null && location.href ? String(location.href) : documentURL();
        var index = href.indexOf('#');
        return index < 0 ? href : href.slice(0, index);
    }
    function currentHash() {
        var location = locationObject();
        if (location !== null && typeof location.hash === 'string')
            return location.hash;
        return HASH;
    }
    function setHash(value) {
        var text = value === null || value === undefined ? '' : String(value);
        if (text !== '' && text.charAt(0) !== '#')
            text = '#' + text;
        if (text === '#')
            text = '';
        if (text === currentHash())
            return;
        var oldURL = baseURL() + currentHash();
        var location = locationObject();
        if (location !== null) {
            try {
                location.hash = text;
            }
            catch (error) {
                HASH = text;
            }
        }
        else {
            HASH = text;
        }
        var newURL = baseURL() + currentHash();
        if (typeof globalThis.setTimeout !== 'function')
            return;
        globalThis.setTimeout(function () {
            var event = new (globalThis.__zipEventClass || globalThis.Event)('hashchange', {
                bubbles: false, cancelable: false
            });
            Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
            Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
            globalThis.dispatchEvent(event);
        }, 0);
    }
    // Sends one POST `PING` request for each URL of an anchor's `ping` list and
    // records a resource timing entry of type `ping` when the request settles.
    function sendPings(value) {
        if (typeof globalThis.fetch !== 'function')
            return;
        var urls = String(value).split(/[\t\n\f\r ]+/);
        for (var index = 0; index < urls.length; index += 1) {
            var raw = urls[index];
            if (raw === '')
                continue;
            var resolved = null;
            try {
                resolved = typeof URL === 'function' ? new URL(raw, baseURL()).href : raw;
            }
            catch (error) {
                continue;
            }
            (function (target) {
                var started = typeof Date.now === 'function' ? Date.now() : 0;
                function record() {
                    if (typeof globalThis.__zipReportResourceTiming !== 'function')
                        return;
                    var now = typeof Date.now === 'function' ? Date.now() : started;
                    var duration = now - started;
                    if (!(duration >= 0))
                        duration = 0;
                    try {
                        globalThis.__zipReportResourceTiming(target, 'ping', duration);
                    }
                    catch (error) { }
                }
                try {
                    globalThis.fetch(target, {
                        method: 'POST',
                        body: 'PING',
                        headers: { 'Content-Type': 'text/ping' },
                        keepalive: true
                    }).then(record, record);
                }
                catch (error) {
                    record();
                }
            })(resolved);
        }
    }
    // The activation of a link: a `javascript:` URL runs as a script, and any
    // other URL sends a navigate event to the window that owns the link or to
    // the frame its `target` names.
    function followLink(element) {
        var linkElement = element;
        if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
            element.localName === 'use') {
            var anchor = useLinkAnchor(element);
            if (anchor === null)
                return;
            linkElement = anchor;
        }
        var href = linkHref(linkElement);
        if (href === null)
            return;
        var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
        var earlyTarget = '';
        if (typeof linkElement.getAttribute === 'function') {
            var earlyTargetValue = linkElement.getAttribute('target');
            if (earlyTargetValue !== null)
                earlyTarget = String(earlyTargetValue);
        }
        if (text.slice(0, 11).toLowerCase() === 'javascript:') {
            var source = text.slice(11);
            try {
                source = decodeURIComponent(source);
            }
            catch (error) { }
            var cspDocument = linkElement.ownerDocument || globalThis.document;
            if (cspDocument && typeof globalThis.__zipCSPAllowInline === 'function' &&
                globalThis.__zipCSPAllowInline(cspDocument, 'javascript', linkElement, text, { element: linkElement, sample: text }) === false) {
                return;
            }
            var trusted = globalThis.__zipEvalTrusted;
            if (earlyTarget === '_blank') {
                if (typeof trusted === 'function') {
                    var openerFunction = trusted('(function(opener){' + source + '\n})');
                    if (typeof openerFunction === 'function') {
                        openerFunction.call(globalThis, globalThis);
                    }
                }
                else {
                    var fallbackFunction = new Function('opener', source);
                    fallbackFunction.call(globalThis, globalThis);
                }
            }
            else if (typeof trusted === 'function') {
                trusted(source);
            }
            else {
                (0, eval)(source);
            }
            return;
        }
        var resolved = null;
        try {
            resolved = new URL(text, baseURL());
        }
        catch (error) {
            return;
        }
        var target = resolved.href;
        if (target.indexOf('#') < 0 && text.length > 0 &&
            text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
            target = target + '#';
        }
        var hereDocument = baseURL() + currentHash();
        var sameFragmentNavigation = text.indexOf('#') >= 0 &&
            target.split('#')[0] === hereDocument.split('#')[0];
        var download = null;
        var targetName = '';
        if (typeof linkElement.getAttribute === 'function') {
            var downloadValue = linkElement.getAttribute('download');
            if (downloadValue !== null)
                download = String(downloadValue);
            var targetValue = linkElement.getAttribute('target');
            if (targetValue !== null)
                targetName = String(targetValue);
        }
        var pingValue = null;
        if (typeof linkElement.getAttribute === 'function') {
            pingValue = linkElement.getAttribute('ping');
        }
        if (pingValue !== null && pingValue !== undefined &&
            String(pingValue).trim() !== '') {
            sendPings(String(pingValue));
        }
        var sourceElement = element;
        try {
            var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null);
            if (root !== null && root !== undefined && root.host !== undefined &&
                root.host !== null) {
                sourceElement = root.host;
            }
        }
        catch (error) { }
        if (globalThis.__zipOpaqueOrigin === true || globalThis.origin === 'null' ||
            (globalThis.location && globalThis.location.origin === 'null')) {
            sourceElement = null;
        }
        try {
            var frameElement = globalThis.frameElement;
            if (frameElement !== null && frameElement !== undefined &&
                typeof frameElement.getAttribute === 'function') {
                var sandbox = frameElement.getAttribute('sandbox');
                var documentUrl = globalThis.document && globalThis.document.URL;
                if ((sandbox !== null &&
                    String(sandbox).toLowerCase().indexOf('allow-same-origin') < 0) ||
                    frameElement.getAttribute('srcdoc') !== null ||
                    documentUrl === 'about:blank') {
                    sourceElement = null;
                }
            }
        }
        catch (error) { }
        var userInitiated = globalThis.__zipUserInitiatedClick === true;
        if (targetName === '_blank') {
            if (typeof globalThis.open === 'function') {
                var relValue = '';
                if (typeof linkElement.getAttribute === 'function') {
                    var relAttribute = linkElement.getAttribute('rel');
                    if (relAttribute !== null)
                        relValue = String(relAttribute);
                }
                globalThis.open(target, '_blank', undefined, relValue);
            }
            return;
        }
        var navigationWindow = globalThis;
        if (targetName === '_top' && globalThis.top) {
            navigationWindow = globalThis.top;
        }
        else if (targetName === '_parent' && globalThis.parent) {
            navigationWindow = globalThis.parent;
        }
        else if (targetName !== '' && targetName !== '_self') {
            var document_ = globalThis.document;
            if (document_ !== null && document_ !== undefined &&
                typeof document_.querySelectorAll === 'function') {
                var frames = document_.querySelectorAll('iframe,frame');
                for (var index = 0; index < frames.length; index++) {
                    var frame = frames[index];
                    var name = typeof frame.getAttribute === 'function'
                        ? frame.getAttribute('name') : null;
                    if (name !== null && String(name) === targetName &&
                        frame.contentWindow !== null &&
                        frame.contentWindow !== undefined) {
                        navigationWindow = frame.contentWindow;
                        break;
                    }
                }
            }
        }
        if (navigationWindow !== globalThis &&
            typeof navigationWindow.__zipNavigationNavigate === 'function') {
            navigationWindow.__zipNavigationNavigate(target, {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: userInitiated,
                sourceElement: sourceElement,
                downloadRequest: download,
                crossDocument: !sameFragmentNavigation
            });
            return;
        }
        if (typeof globalThis.__zipNavigationNavigate === 'function') {
            globalThis.__zipNavigationNavigate(target, {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: userInitiated,
                sourceElement: sourceElement,
                downloadRequest: download,
                crossDocument: !sameFragmentNavigation
            });
            return;
        }
        var hashIndex = text.indexOf('#');
        if (hashIndex >= 0) {
            setHash(text.slice(hashIndex));
        }
    }
    function isCommandButton(element) {
        if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
            return false;
        }
        if (element.localName !== 'button' &&
            !(element.localName === 'input' && inputType(element) === 'button'))
            return false;
        var commandFor = element.getAttribute('commandfor');
        var command = element.getAttribute('command');
        return commandFor !== null && commandFor !== '' &&
            command !== null && command !== '';
    }
    function commandTarget(element) {
        if (typeof element.getAttribute !== 'function')
            return null;
        var id = element.getAttribute('commandfor');
        if (id === null || id === undefined || id === '')
            return null;
        var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null);
        if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
            var found = root.getElementById(String(id));
            if (found !== null && found !== undefined)
                return found;
        }
        var document_ = element.ownerDocument;
        if (document_ !== null && document_ !== undefined &&
            typeof document_.getElementById === 'function') {
            var fromDocument = document_.getElementById(String(id));
            if (fromDocument !== null && fromDocument !== undefined)
                return fromDocument;
        }
        return null;
    }
    function performCommand(button) {
        var name = button.getAttribute('command');
        if (name === null || name === undefined)
            return;
        name = asciiLower(String(name).trim());
        var target = commandTarget(button);
        if (target === null || target === undefined)
            return;
        if (target.localName === 'dialog') {
            if (name === 'show-modal') {
                if (target.isConnected === true)
                    showDialog(target, true, button);
            }
            else if (name === 'close') {
                if (dialogOpen(target))
                    closeDialog(target, undefined, false, button);
            }
            else if (name === 'request-close') {
                if (dialogOpen(target))
                    requestDialogClose(target, undefined, false, false, button);
            }
            else if (name === 'toggle-open') {
                if (dialogOpen(target))
                    closeDialog(target, undefined, false, button);
                else if (target.isConnected === true)
                    showDialog(target, true, button);
            }
        }
        if (name === 'show-popover' && typeof target['showPopover'] === 'function') {
            target['showPopover']();
        }
        else if (name === 'hide-popover' && typeof target['hidePopover'] === 'function') {
            target['hidePopover']();
        }
        else if (name === 'toggle-popover' && typeof target['togglePopover'] === 'function') {
            target['togglePopover']();
        }
        if (name === 'toggle' && target.localName === 'details') {
            DETAILS_TOGGLE_SOURCE.set(target, button);
            toggleDetails(target);
        }
    }
    function hasActivation(element) {
        return checkable(element) || submitButton(element) || resetButton(element) ||
            toggles(element) || forwardsToControl(element) || followsLink(element) ||
            isCommandButton(element);
    }
    function forwardsToControl(element) {
        return element.localName === 'label' && labeledControl(element) !== null;
    }
    // The target itself, and its ancestors only when the event bubbles.
    function activationTarget(path, bubbles) {
        for (var index = 0; index < path.length; index += 1) {
            if (index > 0 && bubbles !== true)
                break;
            var node = path[index];
            if (node === null || typeof node !== 'object')
                continue;
            if (typeof node.localName !== 'string')
                continue;
            if (DISABLEABLE[node.localName] === true && isDisabledControl(node))
                return null;
            if (hasActivation(node))
                return node;
        }
        return null;
    }
    function fire(target, type, bubbles, cancelable) {
        target.dispatchEvent(trustedEvent(type, {
            bubbles: bubbles, cancelable: cancelable
        }));
    }
    globalThis.__zipClickSetup = function (path, bubbles, event) {
        if (typeof globalThis.MouseEvent !== 'function')
            return null;
        if (!(event instanceof globalThis.MouseEvent))
            return null;
        var target = activationTarget(path, bubbles);
        if (target === null)
            return null;
        if (!checkable(target)) {
            var kind = 'none';
            if (followsLink(target))
                kind = 'follow';
            else if (isCommandButton(target))
                kind = 'command';
            else if (submitButton(target))
                kind = 'submit';
            else if (resetButton(target))
                kind = 'reset';
            else if (toggles(target))
                kind = 'toggle';
            else if (forwardsToControl(target)) {
                // A click on interactive content inside the label does nothing.
                kind = interactiveContent(path[0]) && path[0] !== target ? 'none' : 'label';
            }
            return { target: target, kind: kind, before: false };
        }
        if (event.defaultPrevented)
            return { target: target, kind: 'none', before: false };
        var before = checkedOf(target);
        var kind = inputType(target);
        var beforeIndeterminate = kind === 'checkbox' ? indeterminateOf(target) : false;
        var previousChecked = null;
        if (kind === 'radio') {
            var group = radioGroup(target);
            for (var index = 0; index < group.length; index += 1) {
                if (checkedOf(group[index]) && previousChecked === null)
                    previousChecked = group[index];
                CHECKED.set(group[index], false);
            }
        }
        setChecked(target, kind === 'checkbox' ? before !== true : true, true);
        if (kind === 'checkbox') {
            INDETERMINATE_DIRTY.add(target);
            INDETERMINATE.set(target, false);
        }
        return {
            target: target, kind: 'checkable', before: before,
            beforeIndeterminate: beforeIndeterminate, previousChecked: previousChecked
        };
    };
    globalThis.__zipClickFinish = function (token, event, canceled) {
        if (token === null || token === undefined)
            return;
        var target = token.target;
        if (token.kind === 'checkable') {
            if (canceled) {
                setChecked(target, token.before, true);
                if (inputType(target) === 'checkbox') {
                    INDETERMINATE_DIRTY.add(target);
                    INDETERMINATE.set(target, token.beforeIndeterminate === true);
                }
                else if (token.previousChecked !== null && token.previousChecked !== undefined &&
                    token.previousChecked !== target) {
                    setChecked(token.previousChecked, true, true);
                }
                return;
            }
            if (inputType(target) === 'checkbox' && token.before === true) {
                setChecked(target, false);
            }
            else {
                setChecked(target, true);
            }
            // The input and change events follow only a rendered control (HTML standard).
            if (token.before !== true && rendered(target)) {
                fire(target, 'input', true, false);
                fire(target, 'change', true, false);
            }
            return;
        }
        if (token.kind === 'follow') {
            if (!canceled)
                followLink(target);
            return;
        }
        if (token.kind === 'reset') {
            if (canceled || target.disabled === true)
                return;
            var owner = formOwner(target);
            if (owner === null || owner.isConnected !== true)
                return;
            var event = trustedEvent('reset', { bubbles: true, cancelable: true });
            if (owner.dispatchEvent(event))
                resetControls(owner);
            return;
        }
        if (token.kind === 'toggle') {
            if (!canceled)
                toggleDetails(target);
            return;
        }
        if (token.kind === 'command') {
            if (canceled || target.disabled === true)
                return;
            performCommand(target);
            return;
        }
        if (token.kind === 'label') {
            if (canceled)
                return;
            var control = labeledControl(target);
            if (control !== null && control !== undefined && typeof control.click === 'function') {
                control.click();
            }
            return;
        }
        if (token.kind !== 'submit' || canceled)
            return;
        if (target.disabled === true)
            return;
        submitFormFrom(formOwner(target), target, true);
    };
    // `hidden` reflects the `hidden` attribute: `until-found` in any ASCII case
    // is that string, another value is true, and an absent attribute is false.
    getter(Element.prototype, 'hidden', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        var value = plainGet(this, 'hidden');
        if (value === null)
            return false;
        if (asciiLower(value) === 'until-found')
            return 'until-found';
        return true;
    });
    setter(Element.prototype, 'hidden', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        if (typeof value === 'string') {
            if (asciiLower(value) === 'until-found') {
                this.setAttribute('hidden', 'until-found');
                return;
            }
            if (value === '') {
                this.removeAttribute('hidden');
                return;
            }
            this.setAttribute('hidden', '');
            return;
        }
        if (value)
            this.setAttribute('hidden', '');
        else
            this.removeAttribute('hidden');
    });
    getter(HTMLElement.prototype, 'disabled', function () {
        return plainHas(this, 'disabled');
    });
    setter(HTMLElement.prototype, 'disabled', function (value) {
        if (value)
            this.setAttribute('disabled', '');
        else
            this.removeAttribute('disabled');
    });
    // A parsed element keeps `Element.prototype` and not the prototype of its
    // interface, so these properties live there and check the tag, as `form`
    // does. An element a creator made inherits them through its interface, so
    // one install serves both kinds.
    getter(Element.prototype, 'checked', function () {
        if (this.localName !== 'input')
            return undefined;
        return checkedOf(this);
    });
    setter(Element.prototype, 'checked', function (value) {
        if (this.localName !== 'input')
            return;
        setChecked(this, value);
    });
    // `Option` builds an option element, as the HTML standard says, so a test
    // can fill a select before the validation API runs.
    function Option(text, value, defaultSelected, selected) {
        var document = globalThis.document;
        if (document === null || document === undefined) {
            throw new TypeError('Option needs a document');
        }
        var option = document.createElement('option');
        if (arguments.length > 0) {
            option.textContent = text === null || text === undefined ? '' : String(text);
        }
        if (arguments.length > 1)
            option.setAttribute('value', String(value));
        if (arguments.length > 2 && defaultSelected)
            option.setAttribute('selected', '');
        if (arguments.length > 3 && selected)
            option.setAttribute('selected', '');
        return option;
    }
    if (globalThis.HTMLOptionElement !== undefined) {
        Option.prototype = globalThis.HTMLOptionElement.prototype;
    }
    Object.defineProperty(Option, 'length', { value: 0, configurable: true });
    globalThis.Option = Option;
    var selectPrototype = PROTOTYPES.select;
    define(selectPrototype, 'add', function add(element, before) {
        if (this === null || typeof this !== 'object' || this.localName !== 'select') {
            throw new TypeError('Illegal invocation');
        }
        if (element === null || typeof element !== 'object') {
            throw new TypeError('The element is not a node');
        }
        addOptionToSelect(this, element, before);
    });
    define(selectPrototype, 'namedItem', function namedItem(name) {
        if (this === null || typeof this !== 'object' || this.localName !== 'select') {
            return null;
        }
        return optionsCollection(this).namedItem(name);
    });
    define(selectPrototype, 'item', function item(index) {
        if (this === null || typeof this !== 'object' || this.localName !== 'select') {
            return null;
        }
        return optionsCollection(this).item(index);
    });
    var previousRemove = Element.prototype.remove;
    define(Element.prototype, 'remove', function remove(index) {
        if (this !== null && typeof this === 'object' && this.localName === 'select' &&
            arguments.length > 0) {
            optionsCollection(this).remove(index);
            return;
        }
        if (typeof previousRemove === 'function') {
            previousRemove.apply(this, arguments);
            return;
        }
        var parent = this.parentNode;
        if (parent !== null && parent !== undefined &&
            typeof parent.removeChild === 'function') {
            parent.removeChild(this);
        }
    });
    getter(Element.prototype, 'type', function () {
        if (this.localName === 'input')
            return inputType(this);
        if (this.localName === 'button')
            return buttonTypeOf(this);
        if (this.localName === 'textarea')
            return 'textarea';
        if (this.localName === 'output')
            return 'output';
        if (this.localName === 'fieldset')
            return 'fieldset';
        if (this.localName === 'select') {
            return plainHas(this, 'multiple') ? 'select-multiple' : 'select-one';
        }
        return undefined;
    });
    setter(Element.prototype, 'type', function (value) {
        if (this.localName !== 'input' && this.localName !== 'button')
            return;
        if (this.localName === 'button') {
            this.setAttribute('type', String(value));
            return;
        }
        var before = inputType(this);
        var wasSelectable = NON_SELECTABLE[before] !== true;
        this.setAttribute('type', String(value));
        var after = inputType(this);
        if (before === after)
            return;
        if (after === 'file') {
            VALUES.delete(this);
            FILES.delete(this);
            SELECTIONS.delete(this);
        }
        else {
            if (before === 'file') {
                VALUES.delete(this);
                FILES.delete(this);
            }
            else if (VALUES.has(this)) {
                var nextValue = sanitizeInputValue(this, VALUES.get(this));
                if ((after === 'checkbox' || after === 'radio') && nextValue === '' &&
                    plainGet(this, 'value') === null) {
                    nextValue = 'on';
                }
                VALUES.set(this, nextValue);
            }
            if (selectionApplies(this)) {
                if (!wasSelectable) {
                    SELECTIONS.set(this, { start: 0, end: 0, direction: 'none' });
                }
            }
            else {
                SELECTIONS.delete(this);
            }
        }
    });
    getter(Element.prototype, 'alpha', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'input') {
            return undefined;
        }
        return plainHas(this, 'alpha');
    });
    setter(Element.prototype, 'alpha', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'input')
            return;
        if (value)
            this.setAttribute('alpha', '');
        else
            this.removeAttribute('alpha');
    });
    getter(Element.prototype, 'colorSpace', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'input') {
            return undefined;
        }
        return colorSpaceOf(this);
    });
    setter(Element.prototype, 'colorSpace', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'input')
            return;
        this.setAttribute('colorspace', String(value));
    });
    // `disabled` belongs to several form controls. A parsed element keeps
    // `Element.prototype`, so the accessor also lives there, guarded by the tag.
    var DISABLEABLE = {
        button: true, fieldset: true, input: true, optgroup: true, option: true,
        select: true, textarea: true
    };
    function isCustomFormAssociated(element) {
        return typeof globalThis.__zipCustomElementFormAssociated === 'function' &&
            globalThis.__zipCustomElementFormAssociated(element) === true;
    }
    getter(Element.prototype, 'disabled', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (DISABLEABLE[this.localName] !== true && !isCustomFormAssociated(this))
            return undefined;
        return plainHas(this, 'disabled');
    });
    setter(Element.prototype, 'disabled', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        if (DISABLEABLE[this.localName] !== true && !isCustomFormAssociated(this))
            return;
        if (value)
            this.setAttribute('disabled', '');
        else
            this.removeAttribute('disabled');
    });
    // `draggable` reads its keyword, then falls back to the element default:
    // an `img` and a link with `href` are draggable, other elements are not.
    getter(Element.prototype, 'draggable', function () {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            return undefined;
        }
        var value = plainGet(this, 'draggable');
        if (value !== null) {
            var lowered = asciiLower(value);
            if (lowered === 'true')
                return true;
            if (lowered === 'false')
                return false;
        }
        if (this.localName === 'img')
            return true;
        if (this.localName === 'a' && plainHas(this, 'href'))
            return true;
        return false;
    });
    setter(Element.prototype, 'draggable', function (value) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1)
            return;
        this.setAttribute('draggable', value ? 'true' : 'false');
    });
    getter(Element.prototype, 'open', function () {
        if (this.localName !== 'details')
            return undefined;
        return plainHas(this, 'open');
    });
    setter(Element.prototype, 'open', function (value) {
        if (this.localName !== 'details')
            return;
        if (value)
            this.setAttribute('open', '');
        else
            this.removeAttribute('open');
    });
    // The form methods. A parsed element keeps `Element.prototype`, so they live
    // there and check the tag. `submit()` runs the submission algorithm of the
    // form-data module, and `requestSubmit()` also runs the `submit` event,
    // which may cancel the submission. A click on a submit button does the same:
    // a trusted `submit` event, then the submission when nothing cancels it.
    define(Element.prototype, 'submit', function submit() {
        if (this.localName !== 'form') {
            throw new TypeError('Illegal invocation');
        }
        globalThis.__zipFormSubmit(this);
    });
    // A form runs one submission at a time. The flag stays set while the submit
    // event and the constraint validation run, so a listener cannot start a
    // second submission or validation of the same form.
    var SUBMITTING = new WeakSet();
    function formValidates(form, submitter) {
        if (form['noValidate'] === true)
            return false;
        if (submitter !== null && submitter !== undefined &&
            submitter['formNoValidate'] === true)
            return false;
        return true;
    }
    function submitFormFrom(form, submitter, trusted) {
        if (form === null || form === undefined || form.isConnected !== true)
            return;
        if (SUBMITTING.has(form))
            return;
        SUBMITTING.add(form);
        try {
            if (formValidates(form, submitter) && checkElementValidity(form) !== true) {
                return;
            }
            var event = trusted
                ? trustedEvent('submit', { bubbles: true, cancelable: true, composed: true })
                : new Event('submit', { bubbles: true, cancelable: true, composed: true });
            Object.defineProperty(event, 'submitter', {
                value: submitter !== null && submitter !== undefined && typeof submitter === 'object'
                    ? submitter : null,
                enumerable: true, configurable: true
            });
            if (form.dispatchEvent(event)) {
                globalThis.__zipFormSubmit(form, submitter === null || submitter === undefined ? null : submitter);
            }
        }
        finally {
            SUBMITTING.delete(form);
        }
    }
    var requestSubmit = function (submitter) {
        if (this.localName !== 'form') {
            throw new TypeError('Illegal invocation');
        }
        if (submitter !== null && submitter !== undefined) {
            if (submitButton(submitter) !== true) {
                throw new TypeError("Failed to execute 'requestSubmit': the submitter is not a submit button");
            }
            if (formOwner(submitter) !== this) {
                throw new DOMException('The submitter is not owned by the form', 'NotFoundError');
            }
        }
        submitFormFrom(this, submitter === null || submitter === undefined ? null : submitter, false);
    };
    Object.defineProperty(requestSubmit, 'length', { value: 0, configurable: true });
    define(Element.prototype, 'requestSubmit', requestSubmit);
    // The reset algorithm puts the text controls of a form back to their default
    // values. The input checkedness and the file list go with them.
    function resetControls(form) {
        var document = form.ownerDocument;
        var controls = form.querySelectorAll('input, textarea, select, output');
        // A connected form also resets the controls that name it from outside it.
        if (form.isConnected === true && document !== null && document !== undefined &&
            typeof document.querySelectorAll === 'function') {
            controls = document.querySelectorAll('input, textarea, select, output');
        }
        for (var index = 0; index < controls.length; index++) {
            var control = controls[index];
            if (formOwner(control) !== form)
                continue;
            if (control.localName === 'select') {
                recordSelectDefaults(control);
                var options = control.querySelectorAll('option');
                var any = false;
                for (var option = 0; option < options.length; option++) {
                    var selected = SELECT_DEFAULTS.get(options[option]) === true;
                    if (selected) {
                        options[option].setAttribute('selected', '');
                        any = true;
                    }
                    else {
                        options[option].removeAttribute('selected');
                    }
                }
                // A drop-down list with nothing selected selects its first option.
                if (any === false && control.multiple !== true && options.length > 0) {
                    options[0].setAttribute('selected', '');
                }
                for (var clear = 0; clear < options.length; clear++) {
                    OPTION_SELECTED_DIRTY.delete(options[clear]);
                    OPTION_SELECTED.delete(options[clear]);
                }
                SELECT_NONE_STATE.delete(control);
                continue;
            }
            if (control.localName === 'output') {
                resetOutput(control);
                continue;
            }
            VALUES.delete(control);
            if (control.localName === 'input') {
                CHECKED.delete(control);
                FILES.delete(control);
                INDETERMINATE_DIRTY.delete(control);
                INDETERMINATE.delete(control);
            }
        }
    }
    define(Element.prototype, 'reset', function reset() {
        if (this.localName !== 'form') {
            throw new TypeError('Illegal invocation');
        }
        var event = trustedEvent('reset', { bubbles: true, cancelable: true });
        if (this.dispatchEvent(event))
            resetControls(this);
    });
    // A listed form element reads the form it belongs to, and the answer follows
    // a move. The getter sits on `Element.prototype` because a parsed element
    // keeps that prototype, as `focus` and `click` do. An element that is not a
    // listed form element has no `form` property at all.
    var LISTED_FORM = {
        button: true, fieldset: true, input: true, object: true, output: true,
        select: true, textarea: true
    };
    getter(Element.prototype, 'form', function () {
        if (this.localName === 'label') {
            var control = labeledControl(this);
            if (control === null || control === undefined)
                return null;
            var owner = control.form;
            return owner === undefined ? null : owner;
        }
        if (this.localName === 'legend') {
            var parent = this.parentNode;
            if (parent === null || parent === undefined || parent.localName !== 'fieldset') {
                return null;
            }
            return formOwner(parent);
        }
        if (this.localName === 'option') {
            var node = this.parentNode;
            while (node !== null && node !== undefined) {
                if (node.localName === 'select')
                    return formOwner(node);
                node = node.parentNode;
            }
            return null;
        }
        if (LISTED_FORM[this.localName] !== true)
            return undefined;
        return formOwner(this);
    });
    getter(Element.prototype, 'control', function () {
        if (this.localName !== 'label')
            return undefined;
        return labeledControl(this);
    });
    // The form attributes a submission reads: `target`, `action`, `method`,
    // `enctype` and its `encoding` alias, and `name`. A parsed form keeps
    // `Element.prototype`, so the accessors live there and check the tag.
    //
    // `action` resolves against the base URL of the document, `method` and
    // `enctype` fold an unknown value onto their default, and the others reflect
    // the attribute as it is.
    function formAttribute(form, name) {
        var value = form.getAttribute(name);
        return value === null ? null : String(value);
    }
    function formBase(form) {
        var base = form.baseURI;
        if (typeof base === 'string' && base.length > 0)
            return base;
        var document = form.ownerDocument;
        if (document) {
            var own = document.baseURI;
            if (typeof own === 'string' && own.length > 0)
                return own;
            if (typeof document.URL === 'string' && document.URL.length > 0)
                return document.URL;
        }
        var location = globalThis.location;
        if (location && typeof location.href === 'string')
            return location.href;
        return '';
    }
    function formDocumentUrl(form) {
        var document = form.ownerDocument;
        if (document) {
            if (typeof document.URL === 'string' && document.URL.length > 0)
                return document.URL;
        }
        return formBase(form);
    }
    function formAbsolute(form, value) {
        var base = formBase(form);
        if (base.length === 0)
            return value;
        try {
            if (typeof URL === 'function')
                return new URL(value, base).href;
        }
        catch (error) { }
        return value;
    }
    function formProperty(name, read, write) {
        getter(Element.prototype, name, function () {
            if (this.localName !== 'form')
                return undefined;
            return read(this);
        });
        setter(Element.prototype, name, function (value) {
            if (this.localName !== 'form') {
                Object.defineProperty(this, name, {
                    value: value, writable: true, enumerable: true, configurable: true
                });
                return;
            }
            write(this, value);
        });
    }
    function formText(form, name) {
        var value = formAttribute(form, name);
        return value === null ? '' : value;
    }
    function formEncoding(form) {
        var value = formAttribute(form, 'enctype');
        if (value === null)
            return 'application/x-www-form-urlencoded';
        var lower = value.toLowerCase();
        if (lower === 'multipart/form-data' || lower === 'text/plain')
            return lower;
        return 'application/x-www-form-urlencoded';
    }
    formProperty('target', function (form) {
        return formText(form, 'target');
    }, function (form, value) {
        form.setAttribute('target', String(value));
    });
    // `name` stays the property of an element above: a form, an input and a
    // button all reflect it, and a second definition here would take the write
    // of an `input` and do nothing.
    formProperty('action', function (form) {
        var value = formAttribute(form, 'action');
        if (value === null || value === '')
            return formDocumentUrl(form);
        return formAbsolute(form, value);
    }, function (form, value) {
        form.setAttribute('action', String(value));
    });
    // `formAction` reflects `formaction` on a button and on an input. An absent or
    // empty attribute gives the address of the document, and a relative value
    // resolves against the base URL.
    function formActionControl(element) {
        return element.localName === 'button' || element.localName === 'input';
    }
    getter(Element.prototype, 'formAction', function () {
        if (!formActionControl(this))
            return undefined;
        var value = formAttribute(this, 'formaction');
        if (value === null || value === '')
            return formDocumentUrl(this);
        return formAbsolute(this, value);
    });
    setter(Element.prototype, 'formAction', function (value) {
        if (!formActionControl(this))
            return;
        this.setAttribute('formaction', String(value));
    });
    formProperty('method', function (form) {
        var value = formAttribute(form, 'method');
        if (value === null)
            return 'get';
        var lower = value.toLowerCase();
        if (lower === 'post' || lower === 'dialog')
            return lower;
        return 'get';
    }, function (form, value) {
        form.setAttribute('method', String(value));
    });
    formProperty('enctype', formEncoding, function (form, value) {
        form.setAttribute('enctype', String(value));
    });
    formProperty('encoding', formEncoding, function (form, value) {
        form.setAttribute('enctype', String(value));
    });
    var AUTOCOMPLETE_TOKENS = {};
    var AUTOCOMPLETE_WORDS = [
        'name', 'honorific-prefix', 'given-name', 'additional-name', 'family-name',
        'honorific-suffix', 'nickname', 'username', 'new-password',
        'current-password', 'one-time-code', 'organization-title', 'organization',
        'street-address', 'address-line1', 'address-line2', 'address-line3',
        'address-level4', 'address-level3', 'address-level2', 'address-level1',
        'country', 'country-name', 'postal-code', 'cc-name', 'cc-given-name',
        'cc-additional-name', 'cc-family-name', 'cc-number', 'cc-exp',
        'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-type',
        'transaction-currency', 'transaction-amount', 'language', 'bday',
        'bday-day', 'bday-month', 'bday-year', 'sex', 'url', 'photo', 'tel',
        'tel-country-code', 'tel-national', 'tel-area-code', 'tel-local',
        'tel-local-prefix', 'tel-local-suffix', 'tel-extension', 'email', 'impp',
        'webauthn', 'shipping', 'billing', 'home', 'work', 'mobile', 'fax', 'pager'
    ];
    for (var autocompleteIndex = 0; autocompleteIndex < AUTOCOMPLETE_WORDS.length; autocompleteIndex += 1) {
        AUTOCOMPLETE_TOKENS[AUTOCOMPLETE_WORDS[autocompleteIndex]] = true;
    }
    function autocompleteOf(element) {
        var tag = element.localName;
        if (tag === 'input' && inputType(element) === 'hidden')
            return '';
        var raw = plainGet(element, 'autocomplete');
        if (raw === null)
            return tag === 'form' ? 'on' : '';
        var parts = String(raw).toLowerCase().split(/[\t\n\f\r ]+/);
        var tokens = [];
        for (var index = 0; index < parts.length; index += 1) {
            if (parts[index] !== '')
                tokens.push(parts[index]);
        }
        if (tokens.length === 0)
            return '';
        for (var at = 0; at < tokens.length; at += 1) {
            var token = tokens[at];
            if (token === 'on' || token === 'off') {
                if (tokens.length === 1)
                    continue;
                return tag === 'form' ? 'on' : '';
            }
            if (token.slice(0, 8) === 'section-' && token.length > 8)
                continue;
            if (AUTOCOMPLETE_TOKENS[token] === true)
                continue;
            return tag === 'form' ? 'on' : '';
        }
        return tokens.join(' ');
    }
    getter(Element.prototype, 'autocomplete', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        var tag = this.localName;
        if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
            return undefined;
        }
        return autocompleteOf(this);
    });
    setter(Element.prototype, 'autocomplete', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        var tag = this.localName;
        if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
            return;
        }
        this.setAttribute('autocomplete', String(value));
    });
    // The value of a text control and its selection. The state lives here in
    // WeakMaps keyed by the wrapper, so no tree field carries it and a control
    // keeps its selection across a move.
    var VALUES = new WeakMap();
    var SELECTIONS = new WeakMap();
    var CUSTOM_ERRORS = new WeakMap();
    var FILES = new WeakMap();
    var FILE_LISTS = new WeakMap();
    function FileList() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(FileList.prototype, Symbol.toStringTag, {
        value: 'FileList', configurable: true
    });
    function fileListItem(list) {
        var items = FILE_LISTS.get(list);
        if (items === undefined)
            throw new TypeError('Illegal invocation');
        return items;
    }
    Object.defineProperty(FileList.prototype, 'length', {
        get: function () { return fileListItem(this).length; },
        enumerable: true, configurable: true
    });
    define(FileList.prototype, 'item', function item(index) {
        var items = fileListItem(this);
        var number = toUnsignedLong(index);
        return number < items.length ? items[number] : null;
    });
    Object.defineProperty(FileList.prototype, Symbol.iterator, {
        value: function () {
            var items = fileListItem(this);
            var index = 0;
            var iterator = {
                next: function () {
                    if (index < items.length) {
                        var value = items[index];
                        index += 1;
                        return { value: value, done: false };
                    }
                    return { value: undefined, done: true };
                }
            };
            iterator[Symbol.iterator] = function () { return iterator; };
            return iterator;
        },
        writable: true, configurable: true
    });
    function fileListIndex(key) {
        return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
    }
    globalThis.__zipMakeFileList = function (files) {
        var items = [];
        if (files !== null && files !== undefined) {
            for (var index = 0; index < files.length; index += 1)
                items.push(files[index]);
        }
        var target = Object.create(FileList.prototype);
        var proxy = new Proxy(target, {
            get: function (object, key, receiver) {
                if (key === 'length')
                    return items.length;
                if (key === 'item')
                    return FileList.prototype.item;
                if (key === Symbol.iterator)
                    return FileList.prototype[Symbol.iterator];
                if (fileListIndex(key)) {
                    var at = Number(key);
                    return at < items.length ? items[at] : undefined;
                }
                return Reflect.get(object, key, receiver);
            },
            has: function (object, key) {
                if (key === 'length' || key === 'item' || key === Symbol.iterator)
                    return true;
                if (fileListIndex(key))
                    return Number(key) < items.length;
                return Reflect.has(object, key);
            },
            ownKeys: function (object) {
                var keys = [];
                for (var index = 0; index < items.length; index += 1)
                    keys.push(String(index));
                var extra = Reflect.ownKeys(object);
                for (var at = 0; at < extra.length; at += 1) {
                    if (keys.indexOf(extra[at]) === -1)
                        keys.push(extra[at]);
                }
                return keys;
            },
            getOwnPropertyDescriptor: function (object, key) {
                if (fileListIndex(key)) {
                    var at = Number(key);
                    if (at >= items.length)
                        return undefined;
                    return { value: items[at], writable: false, enumerable: true, configurable: true };
                }
                return Reflect.getOwnPropertyDescriptor(object, key);
            }
        });
        FILE_LISTS.set(proxy, items);
        return proxy;
    };
    globalThis.FileList = FileList;
    function isInput(element) {
        return element !== null && typeof element === 'object' &&
            element.localName === 'input';
    }
    function isTextarea(element) {
        return element !== null && typeof element === 'object' &&
            element.localName === 'textarea';
    }
    function isTextControl(element) {
        return isInput(element) || isTextarea(element);
    }
    function normalizeNewlines(text) {
        return String(text).replace(/\r\n?/g, '\n');
    }
    function childTextContent(element) {
        var text = '';
        var children = element.childNodes;
        if (children === undefined || children === null)
            return text;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child !== null && child !== undefined &&
                (child.nodeType === 3 || child.nodeType === 4)) {
                text += String(child['data']);
            }
        }
        return text;
    }
    function isLeapYear(year) {
        return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    }
    function daysInMonth(year, month) {
        if (month === 2)
            return isLeapYear(year) ? 29 : 28;
        return [4, 6, 9, 11].indexOf(month) >= 0 ? 30 : 31;
    }
    function parseDateString(text) {
        var match = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(text);
        if (match === null)
            return null;
        var year = Number(match[1]);
        var month = Number(match[2]);
        var day = Number(match[3]);
        if (year < 1 || month < 1 || month > 12)
            return null;
        if (day < 1 || day > daysInMonth(year, month))
            return null;
        return { year: year, month: month, day: day };
    }
    function parseMonthString(text) {
        var match = /^(\d{4,})-(\d\d)$/.exec(text);
        if (match === null)
            return null;
        var year = Number(match[1]);
        var month = Number(match[2]);
        if (year < 1 || month < 1 || month > 12)
            return null;
        return { year: year, month: month };
    }
    function weeksInYear(year) {
        var januaryFirst = new Date(Date.UTC(year, 0, 1)).getUTCDay();
        if (januaryFirst === 4 || (januaryFirst === 3 && isLeapYear(year)))
            return 53;
        return 52;
    }
    function parseWeekString(text) {
        var match = /^(\d{4,})-W(\d\d)$/.exec(text);
        if (match === null)
            return null;
        var year = Number(match[1]);
        var week = Number(match[2]);
        if (year < 1 || week < 1 || week > weeksInYear(year))
            return null;
        return { year: year, week: week };
    }
    function parseTimeString(text) {
        var match = /^(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(text);
        if (match === null)
            return null;
        var hour = Number(match[1]);
        var minute = Number(match[2]);
        var second = match[3] === undefined ? 0 : Number(match[3]);
        if (hour > 23 || minute > 59 || second > 59)
            return null;
        var fraction = match[4] === undefined ? 0 : Number((match[4] + '00').slice(0, 3));
        return { hour: hour, minute: minute, second: second, millisecond: fraction };
    }
    function dateTimeSeparator(text) {
        var index = text.indexOf('T');
        if (index < 0)
            index = text.indexOf(' ');
        return index;
    }
    function parseDateTimeString(text) {
        var index = dateTimeSeparator(text);
        if (index <= 0 || index === text.length - 1)
            return null;
        var date = parseDateString(text.slice(0, index));
        if (date === null)
            return null;
        var time = parseTimeString(text.slice(index + 1));
        if (time === null)
            return null;
        return { date: date, time: time };
    }
    function isValidFloat(text) {
        if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) === false)
            return false;
        return Number.isFinite(Number(text));
    }
    function rangeBounds(element) {
        var minText = plainGet(element, 'min');
        var maxText = plainGet(element, 'max');
        var min = minText !== null && isValidFloat(String(minText)) ? Number(minText) : 0;
        var max = maxText !== null && isValidFloat(String(maxText)) ? Number(maxText) : 100;
        if (max < min)
            max = min;
        return { min: min, max: max };
    }
    function colorSpaceOf(element) {
        var value = plainGet(element, 'colorspace');
        if (value === null)
            return 'limited-srgb';
        return asciiLower(String(value)) === 'display-p3' ? 'display-p3' : 'limited-srgb';
    }
    function sanitizeInputValue(element, raw) {
        var kind = inputType(element);
        var text = String(raw);
        if (kind === 'text' || kind === 'search' || kind === 'tel' ||
            kind === 'password') {
            return text.replace(/[\r\n]/g, '');
        }
        if (kind === 'url') {
            return text.replace(/[\r\n]/g, '').replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
        }
        if (kind === 'email') {
            var email = text.replace(/[\r\n]/g, '');
            if (plainHas(element, 'multiple')) {
                return email.split(',').map(function (part) { return part.trim(); }).join(',');
            }
            return email.trim();
        }
        if (kind === 'number') {
            return isValidFloat(text) ? text : '';
        }
        if (kind === 'range') {
            var bounds = rangeBounds(element);
            var stepText = plainGet(element, 'step');
            var step = 1;
            if (stepText !== null && String(stepText).trim() !== '') {
                var loweredStep = String(stepText).trim().replace(/[A-Z]/g, function (character) {
                    return String.fromCharCode(character.charCodeAt(0) + 32);
                });
                if (loweredStep === 'any') {
                    step = 0;
                }
                else if (isValidFloat(String(stepText)) && Number(stepText) > 0) {
                    step = Number(stepText);
                }
            }
            var value = isValidFloat(text) ? Number(text)
                : bounds.min + (bounds.max - bounds.min) / 2;
            if (value < bounds.min)
                value = bounds.min;
            if (value > bounds.max)
                value = bounds.max;
            if (step > 0) {
                var lower = Math.floor((value - bounds.min) / step);
                var lowerValue = bounds.min + lower * step;
                var upperValue = lowerValue + step;
                var lowerDiff = Math.abs(value - lowerValue);
                var upperDiff = Math.abs(upperValue - value);
                if (upperValue <= bounds.max &&
                    (upperDiff < lowerDiff || (upperDiff === lowerDiff && lowerDiff !== 0))) {
                    value = upperValue;
                }
                else {
                    value = lowerValue;
                }
            }
            return String(Number(value.toFixed(10)));
        }
        if (kind === 'color') {
            var parse = globalThis.__zipParseColorValue;
            var format = globalThis.__zipFormatInputColor;
            if (typeof parse === 'function' && typeof format === 'function') {
                var parsed = parse(text, null);
                if (parsed === null)
                    parsed = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
                return format(parsed, colorSpaceOf(element), plainHas(element, 'alpha'));
            }
            var color = text.toLowerCase();
            return /^#[0-9a-f]{6}$/.test(color) ? color : '#000000';
        }
        if (kind === 'time')
            return parseTimeString(text) === null ? '' : text;
        if (kind === 'date' || kind === 'month' || kind === 'week') {
            var units = unitsOf(kind, text);
            return units === null ? '' : unitsText(kind, units);
        }
        if (kind === 'datetime-local') {
            var local = unitsOf(kind, text);
            return local === null ? '' : unitsText(kind, local);
        }
        return text;
    }
    function defaultValueOf(element) {
        if (isTextarea(element))
            return childTextContent(element);
        var attribute = plainGet(element, 'value');
        return attribute === null ? '' : String(attribute);
    }
    function controlValue(element) {
        if (isTextarea(element)) {
            var stored = VALUES.get(element);
            if (stored === undefined)
                return normalizeNewlines(childTextContent(element));
            return stored;
        }
        var kind = inputType(element);
        if (kind === 'file')
            return '';
        var value = VALUES.get(element);
        if (value === undefined) {
            var attribute = plainGet(element, 'value');
            if (attribute === null) {
                value = (kind === 'checkbox' || kind === 'radio') ? 'on' : '';
            }
            else {
                value = String(attribute);
            }
        }
        return sanitizeInputValue(element, value);
    }
    var NON_SELECTABLE = {
        hidden: true, email: true, 'datetime-local': true, date: true, month: true,
        week: true, time: true, number: true, range: true, color: true,
        checkbox: true, radio: true, file: true, submit: true, image: true,
        reset: true, button: true
    };
    function selectionApplies(element) {
        if (isTextarea(element))
            return true;
        if (!isInput(element))
            return false;
        return NON_SELECTABLE[inputType(element)] !== true;
    }
    function selectionOf(element) {
        var selection = SELECTIONS.get(element);
        if (selection === undefined) {
            return { start: 0, end: 0, direction: 'none' };
        }
        return selection;
    }
    function toUnsignedLong(value) {
        var number = Number(value);
        if (number !== number || number === 0 || number === Infinity || number === -Infinity) {
            return 0;
        }
        number = number < 0 ? Math.ceil(number) : Math.floor(number);
        number = number % 4294967296;
        if (number < 0)
            number += 4294967296;
        return number;
    }
    function clamp(value, limit) {
        var number = toUnsignedLong(value);
        return number > limit ? limit : number;
    }
    function storeSelection(element, start, end, direction) {
        var dir = direction === 'forward' || direction === 'backward' ? direction : 'none';
        SELECTIONS.set(element, { start: start, end: end, direction: dir });
    }
    function storeValue(element, text) {
        BAD_INPUT.delete(element);
        if (isInput(element) && inputType(element) === 'file') {
            text = String(text);
            if (String(text) !== '') {
                throw new DOMException('The input element accepts a filename, which may only be programmatically set to the empty string', 'InvalidStateError');
            }
            VALUES.delete(element);
            FILES.delete(element);
            SELECTIONS.delete(element);
            return;
        }
        var previous = controlValue(element);
        var next = isTextarea(element) ? normalizeNewlines(text) : sanitizeInputValue(element, text);
        VALUES.set(element, next);
        if (selectionApplies(element) && next !== previous) {
            SELECTIONS.set(element, { start: next.length, end: next.length, direction: 'none' });
        }
    }
    function selectionError() {
        return new DOMException('The input element type does not support selection', 'InvalidStateError');
    }
    function trustedEvent(type, init) {
        if (typeof globalThis.__zipTrustedEvent === 'function') {
            return globalThis.__zipTrustedEvent('event', type, init);
        }
        return new Event(type, init);
    }
    var SELECT_PENDING = new WeakMap();
    var SELECT_NOTIFIED = new WeakMap();
    function selectionKey(selection) {
        return selection.start + ':' + selection.end + ':' + selection.direction;
    }
    function queueSelectEvent(element, before) {
        var after = selectionOf(element);
        if (before['start'] === after.start && before['end'] === after.end &&
            before['direction'] === after.direction) {
            return;
        }
        if (SELECT_PENDING.get(element) === true)
            return;
        SELECT_PENDING.set(element, true);
        if (typeof globalThis.setTimeout !== 'function')
            return;
        globalThis.setTimeout(function () {
            SELECT_PENDING.set(element, false);
            var current = selectionOf(element);
            var key = selectionKey(current);
            if (SELECT_NOTIFIED.get(element) === key)
                return;
            SELECT_NOTIFIED.set(element, key);
            element.dispatchEvent(trustedEvent('select', { bubbles: true, cancelable: false }));
        }, 0);
    }
    // A parsed element keeps `Element.prototype` and not the prototype of its
    // interface, so the accessors of a form control live there and check the tag.
    function htmlAwareText(node) {
        var text = '';
        var children = node.childNodes;
        if (children === null || children === undefined)
            return text;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.nodeType === 3 || child.nodeType === 4) {
                text += String(child['data'] === undefined ? child.nodeValue : child['data']);
                continue;
            }
            if (child.nodeType !== 1)
                continue;
            var local = String(child.localName || '').toLowerCase();
            var namespace = child.namespaceURI;
            var htmlOrSvg = namespace === 'http://www.w3.org/1999/xhtml' ||
                namespace === 'http://www.w3.org/2000/svg';
            if (htmlOrSvg && local === 'script')
                continue;
            if (namespace === 'http://www.w3.org/1999/xhtml' && local === 'img')
                continue;
            text += htmlAwareText(child);
        }
        return text;
    }
    function optionTextOf(option) {
        var text = htmlAwareText(option);
        return String(text)
            .replace(/[\t\n\f\r ]+/g, ' ')
            .replace(/^ /, '')
            .replace(/ $/, '');
    }
    function optionValue(option) {
        var value = plainGet(option, 'value');
        if (value !== null)
            return String(value);
        return optionTextOf(option);
    }
    var OPTION_SELECTED_DIRTY = new WeakSet();
    var OPTION_SELECTED = new WeakMap();
    function optionExplicitSelected(option) {
        if (OPTION_SELECTED_DIRTY.has(option)) {
            return OPTION_SELECTED.get(option) === true;
        }
        return plainHas(option, 'selected');
    }
    function optionDisabled(option) {
        if (plainHas(option, 'disabled'))
            return true;
        var parent = option.parentNode;
        while (parent !== null && parent !== undefined) {
            if (parent.localName === 'optgroup' && plainHas(parent, 'disabled'))
                return true;
            if (parent.localName === 'select')
                break;
            parent = parent.parentNode;
        }
        return false;
    }
    function selectDisplaySize(select) {
        var raw = plainGet(select, 'size');
        if (raw === null)
            return 1;
        var size = Number(String(raw).trim());
        if (!isFinite(size) || size <= 1)
            return 1;
        return size;
    }
    var SELECT_NONE_STATE = new WeakMap();
    function selectedOptionsFor(select) {
        var options = select.querySelectorAll('option');
        var multiple = plainHas(select, 'multiple');
        if (multiple) {
            var chosenMultiple = [];
            for (var at = 0; at < options.length; at++) {
                if (optionExplicitSelected(options[at]))
                    chosenMultiple.push(options[at]);
            }
            return chosenMultiple;
        }
        var dirtyChosen = null;
        var attributeChosen = null;
        for (var index = 0; index < options.length; index++) {
            if (OPTION_SELECTED_DIRTY.has(options[index])) {
                if (OPTION_SELECTED.get(options[index]) === true)
                    dirtyChosen = options[index];
            }
            else if (plainHas(options[index], 'selected')) {
                attributeChosen = options[index];
            }
        }
        if (dirtyChosen !== null)
            return [dirtyChosen];
        if (attributeChosen !== null)
            return [attributeChosen];
        var noneState = SELECT_NONE_STATE.get(select);
        if (noneState !== undefined) {
            if (noneState.count === options.length)
                return [];
            SELECT_NONE_STATE.delete(select);
        }
        if (selectDisplaySize(select) === 1) {
            for (var scan = 0; scan < options.length; scan++) {
                if (!optionDisabled(options[scan]))
                    return [options[scan]];
            }
        }
        return [];
    }
    function optionSelected(option) {
        var parent = option.parentNode;
        while (parent !== null && parent !== undefined && parent.localName !== 'select') {
            parent = parent.parentNode;
        }
        if (parent === null || parent === undefined) {
            return OPTION_SELECTED_DIRTY.has(option)
                ? OPTION_SELECTED.get(option) === true : plainHas(option, 'selected');
        }
        var chosen = selectedOptionsFor(parent);
        for (var index = 0; index < chosen.length; index++) {
            if (chosen[index] === option)
                return true;
        }
        return false;
    }
    function selectValue(select) {
        var chosen = selectedOptionsFor(select);
        return chosen.length > 0 ? optionValue(chosen[0]) : '';
    }
    // The selectedness of an option lives in its `selected` attribute, so a form
    // reset needs the default the markup gave it before a script changed it. The
    // map notes that default the first time a select or an option is written.
    var SELECT_DEFAULTS = new WeakMap();
    function recordSelectDefaults(select) {
        var options = select.querySelectorAll('option');
        for (var index = 0; index < options.length; index++) {
            if (SELECT_DEFAULTS.has(options[index]) === false) {
                SELECT_DEFAULTS.set(options[index], plainHas(options[index], 'selected'));
            }
        }
    }
    function setSelectValue(select, value) {
        recordSelectDefaults(select);
        var options = select.querySelectorAll('option');
        var text = String(value);
        var matched = null;
        for (var index = 0; index < options.length; index++) {
            OPTION_SELECTED_DIRTY.add(options[index]);
            if (matched === null && optionValue(options[index]) === text) {
                matched = options[index];
                OPTION_SELECTED.set(options[index], true);
            }
            else {
                OPTION_SELECTED.set(options[index], false);
            }
        }
        if (matched === null)
            SELECT_NONE_STATE.set(select, { count: options.length });
        else
            SELECT_NONE_STATE.delete(select);
    }
    getter(Element.prototype, 'value', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (isTextControl(this))
            return controlValue(this);
        if (this.localName === 'select')
            return selectValue(this);
        if (this.localName === 'option')
            return optionValue(this);
        if (this.localName === 'output')
            return outputText(this);
        return undefined;
    });
    setter(Element.prototype, 'value', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        var text = value === null ? '' : String(value);
        if (isTextControl(this)) {
            var valueKind = isInput(this) ? inputType(this) : '';
            if (valueKind === 'radio' || valueKind === 'checkbox') {
                this.setAttribute('value', text);
                VALUES.delete(this);
            }
            else {
                storeValue(this, text);
            }
        }
        else if (this.localName === 'select')
            setSelectValue(this, text);
        else if (this.localName === 'option')
            this.setAttribute('value', text);
        else if (this.localName === 'output')
            outputValueSet(this, text);
    });
    function optionElements(select) {
        var found = select.querySelectorAll('option');
        var list = [];
        for (var index = 0; index < found.length; index++) {
            var option = found[index];
            var owner = option.parentNode;
            var group = null;
            while (owner !== null && owner !== undefined && owner.localName !== 'select') {
                if (group === null && owner.localName === 'optgroup')
                    group = owner;
                owner = owner.parentNode;
            }
            if (owner !== select)
                continue;
            if (group !== null && group.parentNode !== select)
                continue;
            list.push(option);
        }
        return list;
    }
    function setSelectLength(select, length) {
        var wanted = Number(length);
        if (!isFinite(wanted) || wanted < 0)
            wanted = 0;
        wanted = Math.floor(wanted);
        var options = optionElements(select);
        var document_ = select.ownerDocument;
        while (options.length > wanted) {
            var last = options.pop();
            if (last.parentNode !== null && last.parentNode !== undefined) {
                last.parentNode.removeChild(last);
            }
        }
        while (options.length < wanted && document_ && typeof document_.createElement === 'function') {
            var created = document_.createElement('option');
            select.appendChild(created);
            options.push(created);
        }
    }
    function addOptionToSelect(select, element, before) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return;
        var reference = null;
        if (before === undefined || before === null) {
            reference = null;
        }
        else if (typeof before === 'number') {
            var list = optionElements(select);
            var at = Math.floor(Number(before));
            if (isFinite(at) && at >= 0 && at < list.length)
                reference = list[at];
        }
        else if (typeof before === 'object' && before.nodeType === 1) {
            if (before === element)
                return;
            reference = before;
        }
        if (reference !== null && reference.parentNode === element)
            return;
        var parent = reference !== null ? reference.parentNode : select;
        if (parent === null || parent === undefined)
            parent = select;
        if (parent !== select && element.localName === 'optgroup')
            parent = select;
        parent.insertBefore(element, reference);
    }
    var OPTIONS_COLLECTIONS = new WeakMap();
    function optionsCollection(select) {
        var cached = OPTIONS_COLLECTIONS.get(select);
        if (cached !== undefined)
            return cached;
        var target = {};
        function items() { return optionElements(select); }
        target.item = function item(index) {
            var list = items();
            var at = toUnsignedLong(index);
            return at < list.length ? list[at] : null;
        };
        function optionNamed(name) {
            var wanted = String(name);
            if (wanted === '')
                return null;
            var list = items();
            for (var index = 0; index < list.length; index++) {
                var id = plainGet(list[index], 'id');
                var optionName = plainGet(list[index], 'name');
                if ((id !== null && String(id) === wanted) ||
                    (optionName !== null && String(optionName) === wanted)) {
                    return list[index];
                }
            }
            return null;
        }
        target.namedItem = function namedItem(name) {
            return optionNamed(name);
        };
        target.add = function add(element, before) {
            if (element === null || typeof element !== 'object' || element.nodeType !== 1 ||
                (element.localName !== 'option' && element.localName !== 'optgroup')) {
                throw new TypeError('The element must be an option or optgroup');
            }
            addOptionToSelect(select, element, before);
        };
        target.remove = function removeOption(index) {
            var list = items();
            var at = Math.floor(Number(index));
            if (!isFinite(at) || at < 0 || at >= list.length)
                return;
            var option = list[at];
            if (option.parentNode !== null && option.parentNode !== undefined) {
                option.parentNode.removeChild(option);
            }
        };
        Object.defineProperty(target, 'selectedIndex', {
            get: function () { return selectIndex(select); },
            set: function (value) { setSelectIndex(select, value); },
            configurable: true
        });
        function isIndexKey(key) {
            return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
        }
        var collection = new Proxy(target, {
            get: function (object, key) {
                if (key === 'length')
                    return items().length;
                if (key === Symbol.iterator) {
                    return function () { return items()[Symbol.iterator](); };
                }
                if (isIndexKey(key))
                    return items()[Number(key)];
                if (typeof key === 'string' && !(key in object)) {
                    var named = optionNamed(key);
                    if (named !== null)
                        return named;
                }
                return Reflect.get(object, key);
            },
            has: function (object, key) {
                if (key === 'length')
                    return true;
                if (typeof key === 'string' && isIndexKey(key)) {
                    return Number(key) < items().length;
                }
                return key in object;
            },
            getOwnPropertyDescriptor: function (object, key) {
                if (key === 'length') {
                    return { value: items().length, writable: true, enumerable: false, configurable: false };
                }
                if (typeof key === 'string' && isIndexKey(key)) {
                    var list = items();
                    var at = Number(key);
                    if (at < list.length) {
                        return { value: list[at], writable: true, enumerable: true, configurable: true };
                    }
                }
                return Reflect.getOwnPropertyDescriptor(object, key);
            },
            set: function (object, key, value) {
                if (key === 'length') {
                    setSelectLength(select, value);
                    return true;
                }
                if (key === 'selectedIndex') {
                    setSelectIndex(select, value);
                    return true;
                }
                if (isIndexKey(key)) {
                    var at = Number(key);
                    var list = items();
                    if (value === null || value === undefined) {
                        if (at < list.length) {
                            var gone = list[at];
                            if (gone.parentNode !== null && gone.parentNode !== undefined) {
                                gone.parentNode.removeChild(gone);
                            }
                        }
                        return true;
                    }
                    if (value.nodeType !== 1)
                        return true;
                    if (at < list.length) {
                        var old = list[at];
                        if (old.parentNode !== null && old.parentNode !== undefined) {
                            old.parentNode.insertBefore(value, old);
                            old.parentNode.removeChild(old);
                        }
                        return true;
                    }
                    var document_ = select.ownerDocument;
                    while (list.length < at && document_ && typeof document_.createElement === 'function') {
                        var filler = document_.createElement('option');
                        select.appendChild(filler);
                        list.push(filler);
                    }
                    select.appendChild(value);
                    return true;
                }
                object[key] = value;
                return true;
            }
        });
        OPTIONS_COLLECTIONS.set(select, collection);
        return collection;
    }
    var selectHookDepth = 0;
    function selectHook(select, key, named, checkOnly) {
        if (selectHookDepth > 0)
            return checkOnly ? false : undefined;
        selectHookDepth += 1;
        try {
            if (named) {
                var found = optionsCollection(select).namedItem(key);
                if (checkOnly)
                    return found !== null;
                return found === null ? undefined : found;
            }
            var list = optionElements(select);
            var at = Number(key);
            var present = at >= 0 && at < list.length && at === Math.floor(at);
            if (checkOnly)
                return present;
            return present ? list[at] : undefined;
        }
        finally {
            selectHookDepth -= 1;
        }
    }
    globalThis.__zipSelectIndexedGet = function (select, key) {
        return selectHook(select, key, false, false);
    };
    globalThis.__zipSelectHasIndexed = function (select, key) {
        return selectHook(select, key, false, true);
    };
    globalThis.__zipSelectNamedGet = function (select, key) {
        return selectHook(select, key, true, false);
    };
    globalThis.__zipSelectHasNamed = function (select, key) {
        return selectHook(select, key, true, true);
    };
    getter(Element.prototype, 'options', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (this.localName === 'select')
            return optionsCollection(this);
        if (this.localName === 'datalist' &&
            typeof globalThis.__zipDatalistOptions === 'function') {
            return globalThis.__zipDatalistOptions(this);
        }
        return undefined;
    });
    getter(Element.prototype, 'length', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (this.localName === 'select')
            return optionElements(this).length;
        if (this.localName === 'form') {
            return typeof globalThis.__zipFormLength === 'function'
                ? globalThis.__zipFormLength(this) : 0;
        }
        return undefined;
    });
    setter(Element.prototype, 'length', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'select')
            return;
        setSelectLength(this, value);
    });
    var SELECTED_OPTIONS = new WeakMap();
    getter(Element.prototype, 'selectedOptions', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'select') {
            return undefined;
        }
        var select = this;
        var cached = SELECTED_OPTIONS.get(select);
        if (cached !== undefined)
            return cached;
        var collection = typeof globalThis.__zipLiveCollection === 'function'
            ? globalThis.__zipLiveCollection(function () { return selectedOptionsFor(select); })
            : selectedOptionsFor(select);
        if (typeof globalThis.__zipLiveCollection === 'function') {
            SELECTED_OPTIONS.set(select, collection);
        }
        return collection;
    });
    getter(Element.prototype, 'complete', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'img') {
            return undefined;
        }
        return typeof globalThis.__zipImageComplete === 'function'
            ? globalThis.__zipImageComplete(this) : true;
    });
    getter(Element.prototype, 'currentSrc', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'img') {
            return undefined;
        }
        return typeof globalThis.__zipImageCurrentSrc === 'function'
            ? globalThis.__zipImageCurrentSrc(this) : '';
    });
    getter(Element.prototype, 'naturalWidth', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'img') {
            return undefined;
        }
        var size = typeof globalThis.__zipImageNaturalSize === 'function'
            ? globalThis.__zipImageNaturalSize(this) : null;
        return size !== null && size !== undefined && typeof size.width === 'number'
            ? size.width : 0;
    });
    getter(Element.prototype, 'naturalHeight', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'img') {
            return undefined;
        }
        var size = typeof globalThis.__zipImageNaturalSize === 'function'
            ? globalThis.__zipImageNaturalSize(this) : null;
        return size !== null && size !== undefined && typeof size.height === 'number'
            ? size.height : 0;
    });
    // `HTMLTitleElement.text` is the text of the direct text children only, so
    // a comment or an element child does not add to it.
    getter(Element.prototype, 'text', function () {
        if (!isHtmlTag(this, 'title'))
            return undefined;
        var text = '';
        var children = this.childNodes;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.nodeType === 3 || child.nodeType === 4) {
                text += String(child['data']);
            }
        }
        return text;
    });
    setter(Element.prototype, 'text', function (value) {
        if (!isHtmlTag(this, 'title'))
            return;
        while (this.firstChild !== null && this.firstChild !== undefined) {
            this.removeChild(this.firstChild);
        }
        var text = value === null || value === undefined ? '' : String(value);
        if (text !== '') {
            var document_ = this.ownerDocument;
            if (document_ !== null && document_ !== undefined &&
                typeof document_.createTextNode === 'function') {
                this.appendChild(document_.createTextNode(text));
            }
        }
    });
    // Table interfaces. A parsed table element keeps `Element.prototype`, so
    // every accessor and method also lives on `Element.prototype` and checks the
    // local name and the HTML namespace itself.
    function isHtmlTag(node, tag) {
        return node !== null && node !== undefined && node.nodeType === 1 &&
            node.namespaceURI === HTML_NAMESPACE && node.localName === tag;
    }
    function tableCollection(element, kind, compute) {
        var store = TABLE_COLLECTIONS.get(element);
        if (store === undefined) {
            store = {};
            TABLE_COLLECTIONS.set(element, store);
        }
        if (store[kind] === undefined) {
            store[kind] = globalThis.__zipLiveCollection(compute);
        }
        return store[kind];
    }
    function childElementsOf(element, filter) {
        var found = [];
        var children = element.children;
        for (var index = 0; index < children.length; index++) {
            if (filter(children[index]))
                found.push(children[index]);
        }
        return found;
    }
    function tableCaption(table) {
        var children = table.children;
        for (var index = 0; index < children.length; index++) {
            if (isHtmlTag(children[index], 'caption'))
                return children[index];
        }
        return null;
    }
    function tableHead(table) {
        var children = table.children;
        for (var index = 0; index < children.length; index++) {
            if (isHtmlTag(children[index], 'thead'))
                return children[index];
        }
        return null;
    }
    function tableFoot(table) {
        var children = table.children;
        for (var index = 0; index < children.length; index++) {
            if (isHtmlTag(children[index], 'tfoot'))
                return children[index];
        }
        return null;
    }
    function tableBodies(table) {
        return childElementsOf(table, function (child) {
            return isHtmlTag(child, 'tbody');
        });
    }
    function isTableSection(element) {
        return isHtmlTag(element, 'thead') || isHtmlTag(element, 'tbody') ||
            isHtmlTag(element, 'tfoot');
    }
    function tableRowsOf(table) {
        var head = [];
        var middle = [];
        var foot = [];
        var children = table.children;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (isHtmlTag(child, 'tr')) {
                middle.push(child);
            }
            else if (isTableSection(child)) {
                var target = isHtmlTag(child, 'thead') ? head
                    : (isHtmlTag(child, 'tfoot') ? foot : middle);
                var sectionRows = child.children;
                for (var at = 0; at < sectionRows.length; at++) {
                    if (isHtmlTag(sectionRows[at], 'tr'))
                        target.push(sectionRows[at]);
                }
            }
        }
        return head.concat(middle, foot);
    }
    function sectionRowsOf(section) {
        return childElementsOf(section, function (child) {
            return isHtmlTag(child, 'tr');
        });
    }
    function rowCellsOf(row) {
        return childElementsOf(row, function (child) {
            return isHtmlTag(child, 'td') || isHtmlTag(child, 'th');
        });
    }
    function htmlLong(value, fallback) {
        if (value === undefined)
            return fallback;
        var number = Number(value);
        if (!isFinite(number) || number === 0)
            return 0;
        return number < 0 ? Math.ceil(number) : Math.floor(number);
    }
    function indexError(index, length) {
        return new DOMException('The index provided (' + index + ') is outside the range [0, ' + length + '].', 'IndexSizeError');
    }
    function insertSectionAtTop(table, section) {
        var children = table.children;
        var reference = null;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (!isHtmlTag(child, 'caption') && !isHtmlTag(child, 'colgroup')) {
                reference = child;
                break;
            }
        }
        if (reference !== null)
            table.insertBefore(section, reference);
        else
            table.appendChild(section);
    }
    getter(Element.prototype, 'caption', function () {
        if (!isHtmlTag(this, 'table'))
            return undefined;
        return tableCaption(this);
    });
    setter(Element.prototype, 'caption', function (value) {
        if (!isHtmlTag(this, 'table'))
            return;
        var table = this;
        var existing = tableCaption(table);
        if (value === null || value === undefined) {
            if (existing !== null)
                existing.parentNode.removeChild(existing);
            return;
        }
        if (!isHtmlTag(value, 'caption')) {
            throw new TypeError("Failed to set the 'caption' property on 'HTMLTableElement': " +
                "The provided value is not of type 'HTMLTableCaptionElement'.");
        }
        if (existing !== null)
            existing.parentNode.removeChild(existing);
        table.insertBefore(value, table.firstChild);
    });
    define(Element.prototype, 'createCaption', function createCaption() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableCaption(this);
        if (existing !== null)
            return existing;
        var caption = this.ownerDocument.createElement('caption');
        this.insertBefore(caption, this.firstChild);
        return caption;
    });
    define(Element.prototype, 'deleteCaption', function deleteCaption() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableCaption(this);
        if (existing !== null)
            existing.parentNode.removeChild(existing);
    });
    getter(Element.prototype, 'tHead', function () {
        if (!isHtmlTag(this, 'table'))
            return undefined;
        return tableHead(this);
    });
    setter(Element.prototype, 'tHead', function (value) {
        if (!isHtmlTag(this, 'table'))
            return;
        var table = this;
        var existing = tableHead(table);
        if (value === null || value === undefined) {
            if (existing !== null)
                existing.parentNode.removeChild(existing);
            return;
        }
        if (!isTableSection(value)) {
            throw new TypeError("Failed to set the 'tHead' property on 'HTMLTableElement': " +
                "The provided value is not of type 'HTMLTableSectionElement'.");
        }
        if (!isHtmlTag(value, 'thead')) {
            throw new DOMException("Failed to set the 'tHead' property on 'HTMLTableElement': The provided value is not a thead element.", 'HierarchyRequestError');
        }
        if (value === existing)
            return;
        if (existing !== null)
            existing.parentNode.removeChild(existing);
        insertSectionAtTop(table, value);
    });
    define(Element.prototype, 'createTHead', function createTHead() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableHead(this);
        if (existing !== null)
            return existing;
        var head = this.ownerDocument.createElement('thead');
        insertSectionAtTop(this, head);
        return head;
    });
    define(Element.prototype, 'deleteTHead', function deleteTHead() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableHead(this);
        if (existing !== null)
            existing.parentNode.removeChild(existing);
    });
    getter(Element.prototype, 'tFoot', function () {
        if (!isHtmlTag(this, 'table'))
            return undefined;
        return tableFoot(this);
    });
    setter(Element.prototype, 'tFoot', function (value) {
        if (!isHtmlTag(this, 'table'))
            return;
        var table = this;
        var existing = tableFoot(table);
        if (value === null || value === undefined) {
            if (existing !== null)
                existing.parentNode.removeChild(existing);
            return;
        }
        if (!isTableSection(value)) {
            throw new TypeError("Failed to set the 'tFoot' property on 'HTMLTableElement': " +
                "The provided value is not of type 'HTMLTableSectionElement'.");
        }
        if (!isHtmlTag(value, 'tfoot')) {
            throw new DOMException("Failed to set the 'tFoot' property on 'HTMLTableElement': The provided value is not a tfoot element.", 'HierarchyRequestError');
        }
        if (value === existing)
            return;
        if (existing !== null)
            existing.parentNode.removeChild(existing);
        table.appendChild(value);
    });
    define(Element.prototype, 'createTFoot', function createTFoot() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableFoot(this);
        if (existing !== null)
            return existing;
        var foot = this.ownerDocument.createElement('tfoot');
        this.appendChild(foot);
        return foot;
    });
    define(Element.prototype, 'deleteTFoot', function deleteTFoot() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var existing = tableFoot(this);
        if (existing !== null)
            existing.parentNode.removeChild(existing);
    });
    define(Element.prototype, 'createTBody', function createTBody() {
        if (!isHtmlTag(this, 'table'))
            throw new TypeError('Illegal invocation');
        var body = this.ownerDocument.createElement('tbody');
        var children = this.children;
        var lastBody = null;
        for (var index = 0; index < children.length; index++) {
            if (isHtmlTag(children[index], 'tbody'))
                lastBody = children[index];
        }
        if (lastBody !== null)
            this.insertBefore(body, lastBody.nextSibling);
        else
            this.appendChild(body);
        return body;
    });
    getter(Element.prototype, 'tBodies', function () {
        if (!isHtmlTag(this, 'table'))
            return undefined;
        var table = this;
        return tableCollection(table, 'tBodies', function () {
            return tableBodies(table);
        });
    });
    getter(Element.prototype, 'rows', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        var element = this;
        if (isHtmlTag(element, 'table')) {
            return tableCollection(element, 'rows', function () {
                return tableRowsOf(element);
            });
        }
        if (isTableSection(element)) {
            return tableCollection(element, 'rows', function () {
                return sectionRowsOf(element);
            });
        }
        return undefined;
    });
    define(Element.prototype, 'insertRow', function insertRow(index) {
        if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
            throw new TypeError('Illegal invocation');
        }
        var element = this;
        var isTable = isHtmlTag(element, 'table');
        var rows = isTable ? tableRowsOf(element) : sectionRowsOf(element);
        var at = htmlLong(index, -1);
        if (at < -1 || at > rows.length)
            throw indexError(at, rows.length);
        var row = element.ownerDocument.createElement('tr');
        if (isTable) {
            if (at === -1 || at === rows.length) {
                var section = null;
                if (rows.length > 0) {
                    section = rows[rows.length - 1].parentNode;
                }
                else {
                    var bodies = tableBodies(element);
                    if (bodies.length > 0)
                        section = bodies[bodies.length - 1];
                    else {
                        section = element.ownerDocument.createElement('tbody');
                        element.appendChild(section);
                    }
                }
                section.appendChild(row);
            }
            else {
                var reference = rows[at];
                reference.parentNode.insertBefore(row, reference);
            }
        }
        else if (at === -1 || at === rows.length) {
            element.appendChild(row);
        }
        else {
            element.insertBefore(row, rows[at]);
        }
        return row;
    });
    define(Element.prototype, 'deleteRow', function deleteRow(index) {
        if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
            throw new TypeError('Illegal invocation');
        }
        var element = this;
        var rows = isHtmlTag(element, 'table')
            ? tableRowsOf(element) : sectionRowsOf(element);
        var at = htmlLong(index, 0);
        if (at < -1 || at >= rows.length)
            throw indexError(at, rows.length);
        if (at === -1) {
            if (rows.length === 0)
                return;
            at = rows.length - 1;
        }
        var row = rows[at];
        if (row.parentNode !== null && row.parentNode !== undefined) {
            row.parentNode.removeChild(row);
        }
    });
    getter(Element.prototype, 'cells', function () {
        if (!isHtmlTag(this, 'tr'))
            return undefined;
        var row = this;
        return tableCollection(row, 'cells', function () {
            return rowCellsOf(row);
        });
    });
    define(Element.prototype, 'insertCell', function insertCell(index) {
        if (!isHtmlTag(this, 'tr'))
            throw new TypeError('Illegal invocation');
        var row = this;
        var cells = rowCellsOf(row);
        var at = htmlLong(index, -1);
        if (at < -1 || at > cells.length)
            throw indexError(at, cells.length);
        var cell = row.ownerDocument.createElement('td');
        if (at === -1 || at === cells.length)
            row.appendChild(cell);
        else
            row.insertBefore(cell, cells[at]);
        return cell;
    });
    define(Element.prototype, 'deleteCell', function deleteCell(index) {
        if (!isHtmlTag(this, 'tr'))
            throw new TypeError('Illegal invocation');
        var row = this;
        var cells = rowCellsOf(row);
        var at = htmlLong(index, 0);
        if (at < -1 || at >= cells.length)
            throw indexError(at, cells.length);
        if (at === -1) {
            if (cells.length === 0)
                return;
            at = cells.length - 1;
        }
        var cell = cells[at];
        if (cell.parentNode !== null && cell.parentNode !== undefined) {
            cell.parentNode.removeChild(cell);
        }
    });
    getter(Element.prototype, 'rowIndex', function () {
        if (!isHtmlTag(this, 'tr'))
            return undefined;
        var row = this;
        var parent = row.parentNode;
        if (parent === null || parent === undefined ||
            (!isHtmlTag(parent, 'table') && !isTableSection(parent))) {
            return -1;
        }
        var table = parent;
        while (table !== null && table !== undefined && !isHtmlTag(table, 'table')) {
            table = table.parentNode;
        }
        if (table === null || table === undefined)
            return -1;
        var rows = tableRowsOf(table);
        for (var index = 0; index < rows.length; index++) {
            if (rows[index] === row)
                return index;
        }
        return -1;
    });
    getter(Element.prototype, 'sectionRowIndex', function () {
        if (!isHtmlTag(this, 'tr'))
            return undefined;
        var row = this;
        var parent = row.parentNode;
        if (parent === null || parent === undefined)
            return -1;
        var rows;
        if (isHtmlTag(parent, 'table')) {
            rows = childElementsOf(parent, function (child) {
                return isHtmlTag(child, 'tr');
            });
        }
        else if (isTableSection(parent)) {
            rows = sectionRowsOf(parent);
        }
        else {
            return -1;
        }
        for (var index = 0; index < rows.length; index++) {
            if (rows[index] === row)
                return index;
        }
        return -1;
    });
    getter(Element.prototype, 'cellIndex', function () {
        if (!isHtmlTag(this, 'td') && !isHtmlTag(this, 'th'))
            return undefined;
        var cell = this;
        var parent = cell.parentNode;
        if (!isHtmlTag(parent, 'tr'))
            return -1;
        var cells = rowCellsOf(parent);
        for (var index = 0; index < cells.length; index++) {
            if (cells[index] === cell)
                return index;
        }
        return -1;
    });
    getter(Element.prototype, 'selected', function () {
        if (this.localName !== 'option')
            return undefined;
        return optionSelected(this);
    });
    setter(Element.prototype, 'selected', function (value) {
        if (this.localName !== 'option')
            return;
        if (SELECT_DEFAULTS.has(this) === false) {
            SELECT_DEFAULTS.set(this, plainHas(this, 'selected'));
        }
        OPTION_SELECTED_DIRTY.add(this);
        OPTION_SELECTED.set(this, Boolean(value));
        if (value) {
            var parent = this.parentNode;
            while (parent !== null && parent !== undefined && parent.localName !== 'select') {
                parent = parent.parentNode;
            }
            if (parent !== null && parent !== undefined) {
                SELECT_NONE_STATE.delete(parent);
                if (plainHas(parent, 'multiple') !== true) {
                    var siblings = parent.querySelectorAll('option');
                    for (var index = 0; index < siblings.length; index++) {
                        if (siblings[index] !== this) {
                            OPTION_SELECTED_DIRTY.add(siblings[index]);
                            OPTION_SELECTED.set(siblings[index], false);
                        }
                    }
                }
            }
        }
    });
    var optionPrototype = htmlInterface('HTMLOptionElement').prototype;
    getter(optionPrototype, 'text', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'option') {
            return undefined;
        }
        return optionTextOf(this);
    });
    setter(optionPrototype, 'text', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'option')
            return;
        while (this.firstChild !== null && this.firstChild !== undefined) {
            this.removeChild(this.firstChild);
        }
        var text = value === null || value === undefined ? '' : String(value);
        if (text !== '') {
            var document_ = this.ownerDocument;
            if (document_ !== null && document_ !== undefined &&
                typeof document_.createTextNode === 'function') {
                this.appendChild(document_.createTextNode(text));
            }
        }
    });
    getter(Element.prototype, 'label', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'option') {
            return undefined;
        }
        var label = plainGet(this, 'label');
        return label !== null ? String(label) : optionTextOf(this);
    });
    setter(Element.prototype, 'label', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'option')
            return;
        this.setAttribute('label', value === null ? '' : String(value));
    });
    getter(Element.prototype, 'index', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'option') {
            return undefined;
        }
        var parent = this.parentNode;
        while (parent !== null && parent !== undefined) {
            if (parent.localName === 'select') {
                var options = parent.querySelectorAll('option');
                for (var at = 0; at < options.length; at++) {
                    if (options[at] === this)
                        return at;
                }
                return 0;
            }
            if (parent.localName === 'datalist')
                return 0;
            parent = parent.parentNode;
        }
        return 0;
    });
    getter(Element.prototype, 'defaultSelected', function () {
        if (this.localName !== 'option')
            return undefined;
        return plainHas(this, 'selected');
    });
    setter(Element.prototype, 'defaultSelected', function (value) {
        if (this.localName !== 'option')
            return;
        if (value)
            this.setAttribute('selected', '');
        else
            this.removeAttribute('selected');
    });
    getter(Element.prototype, 'defaultChecked', function () {
        if (this.localName !== 'input')
            return undefined;
        return plainHas(this, 'checked');
    });
    setter(Element.prototype, 'defaultChecked', function (value) {
        if (this.localName !== 'input')
            return;
        if (value)
            this.setAttribute('checked', '');
        else
            this.removeAttribute('checked');
    });
    function indeterminateOf(element) {
        if (INDETERMINATE_DIRTY.has(element))
            return INDETERMINATE.get(element) === true;
        return inputType(element) === 'checkbox' && plainHas(element, 'defaultindeterminate');
    }
    getter(Element.prototype, 'indeterminate', function () {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return undefined;
        return indeterminateOf(this);
    });
    setter(Element.prototype, 'indeterminate', function (value) {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return;
        INDETERMINATE_DIRTY.add(this);
        INDETERMINATE.set(this, Boolean(value));
    });
    getter(Element.prototype, 'defaultIndeterminate', function () {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return undefined;
        return plainHas(this, 'defaultindeterminate');
    });
    setter(Element.prototype, 'defaultIndeterminate', function (value) {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return;
        if (value)
            this.setAttribute('defaultindeterminate', '');
        else
            this.removeAttribute('defaultindeterminate');
    });
    function selectIndex(select) {
        var chosen = selectedOptionsFor(select);
        if (chosen.length === 0)
            return -1;
        var options = optionElements(select);
        for (var index = 0; index < options.length; index++) {
            if (options[index] === chosen[0])
                return index;
        }
        return -1;
    }
    function setSelectIndex(select, value) {
        recordSelectDefaults(select);
        var options = optionElements(select);
        var wanted = Number(value);
        var chosen = wanted >= 0 && wanted < options.length && wanted === Math.floor(wanted)
            ? wanted : -1;
        for (var index = 0; index < options.length; index++) {
            OPTION_SELECTED_DIRTY.add(options[index]);
            OPTION_SELECTED.set(options[index], index === chosen);
        }
        if (chosen < 0)
            SELECT_NONE_STATE.set(select, { count: options.length });
        else
            SELECT_NONE_STATE.delete(select);
    }
    getter(Element.prototype, 'selectedIndex', function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'select') {
            return undefined;
        }
        return selectIndex(this);
    });
    setter(Element.prototype, 'selectedIndex', function (value) {
        if (this === null || typeof this !== 'object' || this.localName !== 'select')
            return;
        setSelectIndex(this, value);
    });
    // The default value of an `output` is its text in the default mode; once
    // `value` is written, the default stays behind in the map.
    var OUTPUT_VALUE_MODE = new WeakSet();
    var OUTPUT_DEFAULT = new WeakMap();
    function outputText(output) {
        var text = output.textContent;
        return text === null || text === undefined ? '' : String(text);
    }
    function outputValueSet(output, text) {
        if (OUTPUT_VALUE_MODE.has(output) !== true) {
            OUTPUT_DEFAULT.set(output, outputText(output));
            OUTPUT_VALUE_MODE.add(output);
        }
        output.textContent = text;
    }
    function resetOutput(output) {
        var value = OUTPUT_VALUE_MODE.has(output) === true
            ? OUTPUT_DEFAULT.get(output) : outputText(output);
        OUTPUT_VALUE_MODE.delete(output);
        OUTPUT_DEFAULT.delete(output);
        output.textContent = value === undefined ? '' : String(value);
    }
    getter(Element.prototype, 'defaultValue', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (this.localName === 'output') {
            if (OUTPUT_VALUE_MODE.has(this) === true) {
                var stored = OUTPUT_DEFAULT.get(this);
                return stored === undefined ? '' : String(stored);
            }
            return outputText(this);
        }
        if (!isTextControl(this))
            return undefined;
        return defaultValueOf(this);
    });
    setter(Element.prototype, 'defaultValue', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        var text = value === null || value === undefined ? '' : String(value);
        if (this.localName === 'output') {
            if (OUTPUT_VALUE_MODE.has(this) === true)
                OUTPUT_DEFAULT.set(this, text);
            else
                this.textContent = text;
        }
        else if (isTextarea(this))
            this.textContent = text;
        else if (isInput(this))
            this.setAttribute('value', text);
    });
    // `dirName` reflects the `dirname` attribute of an input or a textarea.
    getter(Element.prototype, 'dirName', function () {
        if (this.localName !== 'input' && this.localName !== 'textarea')
            return undefined;
        var value = plainGet(this, 'dirname');
        return value === null ? '' : String(value);
    });
    setter(Element.prototype, 'dirName', function (value) {
        if (this.localName !== 'input' && this.localName !== 'textarea')
            return;
        this.setAttribute('dirname', String(value));
    });
    // Zip binds no layout box to a script, so an element reads the geometry of
    // one with no box: a zero rectangle. The first rectangle exists because the
    // suite's driver clicks its centre and reads it without a check.
    function zeroRect() {
        return {
            x: 0, y: 0, width: 0, height: 0,
            top: 0, right: 0, bottom: 0, left: 0,
            toJSON: function () {
                return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
            }
        };
    }
    define(Element.prototype, 'getBoundingClientRect', function getBoundingClientRect() {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        return zeroRect();
    });
    define(Element.prototype, 'getClientRects', function getClientRects() {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        var list = [zeroRect()];
        list.item = function item(index) {
            var at = Number(index);
            return at >= 0 && at < this.length ? this[at] : null;
        };
        return list;
    });
    getter(Element.prototype, 'files', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (!isInput(this))
            return undefined;
        if (inputType(this) !== 'file')
            return null;
        var stored = FILES.get(this);
        if (stored === undefined) {
            stored = globalThis.__zipMakeFileList([]);
            FILES.set(this, stored);
        }
        return stored;
    });
    setter(Element.prototype, 'files', function (value) {
        if (this === null || typeof this !== 'object')
            return;
        if (!isInput(this) || inputType(this) !== 'file')
            return;
        if (value === null || value === undefined)
            return;
        if (FILE_LISTS.get(value) === undefined) {
            throw new TypeError('The provided value is not of type FileList');
        }
        FILES.set(this, value);
    });
    getter(Element.prototype, 'textLength', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (!isTextControl(this))
            return undefined;
        return controlValue(this).length;
    });
    getter(Element.prototype, 'selectionStart', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (!isTextControl(this))
            return undefined;
        if (!selectionApplies(this))
            return null;
        return selectionOf(this).start;
    });
    setter(Element.prototype, 'selectionStart', function (value) {
        if (!isTextControl(this))
            return;
        if (!selectionApplies(this))
            throw selectionError();
        var selection = selectionOf(this);
        var start = clamp(value, controlValue(this).length);
        storeSelection(this, start, Math.max(selection.end, start), selection.direction);
        queueSelectEvent(this, selection);
    });
    getter(Element.prototype, 'selectionEnd', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (!isTextControl(this))
            return undefined;
        if (!selectionApplies(this))
            return null;
        return selectionOf(this).end;
    });
    setter(Element.prototype, 'selectionEnd', function (value) {
        if (!isTextControl(this))
            return;
        if (!selectionApplies(this))
            throw selectionError();
        var selection = selectionOf(this);
        var end = clamp(value, controlValue(this).length);
        storeSelection(this, Math.min(selection.start, end), end, selection.direction);
        queueSelectEvent(this, selection);
    });
    getter(Element.prototype, 'selectionDirection', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (!isTextControl(this))
            return undefined;
        if (!selectionApplies(this))
            return null;
        return selectionOf(this).direction;
    });
    setter(Element.prototype, 'selectionDirection', function (value) {
        if (!isTextControl(this))
            return;
        if (!selectionApplies(this))
            throw selectionError();
        var selection = selectionOf(this);
        storeSelection(this, selection.start, selection.end, value);
        queueSelectEvent(this, selection);
    });
    define(Element.prototype, 'setSelectionRange', function setSelectionRange(start, end, direction) {
        if (this === null || typeof this !== 'object' || !isTextControl(this)) {
            throw new TypeError('Illegal invocation');
        }
        if (arguments.length < 2) {
            throw new TypeError('2 arguments required, but only ' + arguments.length + ' present.');
        }
        if (!selectionApplies(this))
            throw selectionError();
        var length = controlValue(this).length;
        var startIndex = clamp(start, length);
        var endIndex = clamp(end, length);
        if (endIndex <= startIndex)
            startIndex = endIndex;
        var previous = selectionOf(this);
        storeSelection(this, startIndex, endIndex, direction);
        queueSelectEvent(this, previous);
    });
    define(Element.prototype, 'select', function select() {
        if (!isTextControl(this))
            return;
        if (!selectionApplies(this))
            return;
        var length = controlValue(this).length;
        var previous = selectionOf(this);
        storeSelection(this, 0, length, 'none');
        if (previous.start !== 0 || previous.end !== length) {
            queueSelectEvent(this, previous);
        }
    });
    function maxLengthOf(element) {
        var raw = plainGet(element, 'maxlength');
        if (raw === null)
            return -1;
        var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
        return match === null ? -1 : Number(match[1]);
    }
    function limitedInsertion(element, value, start, end, data) {
        var max = maxLengthOf(element);
        if (max < 0)
            return data;
        if (isInput(element)) {
            var kind = inputType(element);
            if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
                kind !== 'tel' && kind !== 'email' && kind !== 'password') {
                return data;
            }
        }
        var allowed = max - (value.length - (end - start));
        if (allowed <= 0)
            return '';
        var out = '';
        var units = 0;
        for (var character of data) {
            if (units + character.length > allowed)
                break;
            out += character;
            units += character.length;
        }
        return out;
    }
    // `document.execCommand('insertText')` inserts at the caret of a text
    // control and fires a trusted `beforeinput` first. A listener that cancels
    // the event leaves the value alone, and the `input` event follows the write.
    globalThis.__zipInsertText = function (element, text) {
        if (!isTextControl(element))
            return false;
        var value = controlValue(element);
        var selection = selectionOf(element);
        var start = clamp(selection.start, value.length);
        var end = clamp(selection.end, value.length);
        if (end < start)
            start = end;
        var data = String(text);
        var before = trustedEvent('beforeinput', { bubbles: true, cancelable: true });
        try {
            Object.defineProperty(before, 'inputType', { value: 'insertText' });
        }
        catch (error) { }
        try {
            Object.defineProperty(before, 'data', { value: data });
        }
        catch (error) { }
        if (!element.dispatchEvent(before))
            return false;
        var inserted = limitedInsertion(element, value, start, end, data);
        storeValue(element, value.slice(0, start) + inserted + value.slice(end));
        USER_EDIT.add(element);
        USER_MODIFIED.add(element);
        storeSelection(element, start + inserted.length, start + inserted.length, 'none');
        element.dispatchEvent(trustedEvent('input', { bubbles: true, cancelable: false, composed: true }));
        return true;
    };
    define(Element.prototype, 'setRangeText', function setRangeText() {
        if (this === null || typeof this !== 'object' || !isTextControl(this)) {
            throw new TypeError('Illegal invocation');
        }
        if (arguments.length < 1) {
            throw new TypeError('1 argument required, but only 0 present.');
        }
        if (!selectionApplies(this))
            throw selectionError();
        var replacement = String(arguments[0]);
        var value = controlValue(this);
        var selection = selectionOf(this);
        var selectionStartBefore = selection.start;
        var selectionEndBefore = selection.end;
        var start;
        var end;
        var mode = 'preserve';
        if (arguments.length < 2) {
            start = selectionStartBefore;
            end = selectionEndBefore;
        }
        else {
            start = toUnsignedLong(arguments[1]);
            end = arguments.length < 3 ? start : toUnsignedLong(arguments[2]);
            if (arguments.length >= 4)
                mode = String(arguments[3]);
        }
        if (start > end) {
            throw new DOMException('The start is after the end', 'IndexSizeError');
        }
        if (start > value.length)
            start = value.length;
        if (end > value.length)
            end = value.length;
        var next = value.slice(0, start) + replacement + value.slice(end);
        VALUES.set(this, next);
        USER_EDIT.add(this);
        USER_MODIFIED.add(this);
        if (mode === 'select') {
            storeSelection(this, start, start + replacement.length, 'none');
        }
        else if (mode === 'start') {
            storeSelection(this, start, start, 'none');
        }
        else if (mode === 'end') {
            storeSelection(this, start + replacement.length, start + replacement.length, 'none');
        }
        else {
            var newStart = selectionStartBefore > start ? start : selectionStartBefore;
            var newEnd;
            if (selectionEndBefore > end) {
                newEnd = selectionEndBefore + replacement.length - (end - start);
            }
            else if (selectionEndBefore > start) {
                newEnd = start + replacement.length;
            }
            else {
                newEnd = selectionEndBefore;
            }
            storeSelection(this, newStart, newEnd, selection.direction);
        }
        queueSelectEvent(this, selection);
    });
    // The reflected attributes of a form control. Each accessor lives on
    // `Element.prototype` and checks the tags that own the property, because a
    // parsed element keeps that prototype.
    function booleanAttribute(name, attribute, tags) {
        getter(Element.prototype, name, function () {
            if (this === null || typeof this !== 'object')
                return undefined;
            if (tags !== null && tags[this.localName] !== true)
                return undefined;
            return this.hasAttribute(attribute);
        });
        setter(Element.prototype, name, function (value) {
            if (this === null || typeof this !== 'object')
                return;
            if (tags !== null && tags[this.localName] !== true)
                return;
            if (value)
                this.setAttribute(attribute, '');
            else
                this.removeAttribute(attribute);
        });
    }
    function stringAttribute(name, attribute, tags, fallback) {
        getter(Element.prototype, name, function () {
            if (this === null || typeof this !== 'object')
                return undefined;
            if (tags !== null && tags[this.localName] !== true)
                return undefined;
            var value = this.getAttribute(attribute);
            return value === null ? fallback : String(value);
        });
        setter(Element.prototype, name, function (value) {
            if (this === null || typeof this !== 'object')
                return;
            if (tags !== null && tags[this.localName] !== true)
                return;
            this.setAttribute(attribute, String(value));
        });
    }
    function lengthAttribute(name, attribute, tags) {
        getter(Element.prototype, name, function () {
            if (this === null || typeof this !== 'object')
                return undefined;
            if (tags[this.localName] !== true)
                return undefined;
            var value = this.getAttribute(attribute);
            if (value === null)
                return -1;
            var match = /^[ \t\n\f\r]*(\d+)/.exec(String(value));
            return match === null ? -1 : Number(match[1]);
        });
        setter(Element.prototype, name, function (value) {
            if (this === null || typeof this !== 'object')
                return;
            if (tags[this.localName] !== true)
                return;
            this.setAttribute(attribute, String(value));
        });
    }
    var TEXT_CONTROLS = { input: true, textarea: true };
    var INPUT_ONLY = { input: true };
    booleanAttribute('required', 'required', { input: true, select: true, textarea: true });
    booleanAttribute('readOnly', 'readonly', TEXT_CONTROLS);
    booleanAttribute('multiple', 'multiple', { input: true, select: true });
    stringAttribute('pattern', 'pattern', INPUT_ONLY, '');
    lengthAttribute('minLength', 'minlength', TEXT_CONTROLS);
    lengthAttribute('maxLength', 'maxlength', TEXT_CONTROLS);
    stringAttribute('min', 'min', INPUT_ONLY, '');
    stringAttribute('max', 'max', INPUT_ONLY, '');
    stringAttribute('step', 'step', INPUT_ONLY, '');
    // Constraint validation. The state is kept in a WeakMap, so a clone starts
    // clean, and every flag reads the tree and attributes on each access.
    var STEP_TYPES = {
        number: true, range: true, date: true, month: true, week: true,
        time: true, 'datetime-local': true
    };
    var PATTERN_TYPES = {
        text: true, search: true, tel: true, url: true, email: true,
        password: true
    };
    var EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    function containsNode(ancestor, node) {
        while (node !== null && node !== undefined) {
            if (node === ancestor)
                return true;
            node = node.parentNode;
        }
        return false;
    }
    function isDisabledControl(element) {
        if (DISABLEABLE[element.localName] !== true && !isCustomFormAssociated(element))
            return false;
        if (plainHas(element, 'disabled'))
            return true;
        var node = element.parentNode;
        while (node !== null && node !== undefined) {
            if (node.localName === 'fieldset' && plainHas(node, 'disabled')) {
                var legend = null;
                var children = node.childNodes;
                if (children !== undefined && children !== null) {
                    for (var index = 0; index < children.length; index++) {
                        if (children[index].localName === 'legend') {
                            legend = children[index];
                            break;
                        }
                    }
                }
                if (legend === null || !containsNode(legend, element))
                    return true;
            }
            node = node.parentNode;
        }
        return false;
    }
    globalThis.__zipDisabledMouseTarget = function (element) {
        if (element === null || element === undefined || element.nodeType !== 1)
            return false;
        if (element.localName === 'fieldset')
            return false;
        if (DISABLEABLE[element.localName] !== true && !isCustomFormAssociated(element))
            return false;
        return isDisabledControl(element);
    };
    function hasDatalistAncestor(element) {
        var node = element.parentNode;
        while (node !== null && node !== undefined) {
            if (node.localName === 'datalist')
                return true;
            node = node.parentNode;
        }
        return false;
    }
    function isValidationCandidate(element) {
        var name = element.localName;
        if (name === 'input') {
            var kind = inputType(element);
            return kind !== 'hidden' && kind !== 'button' && kind !== 'reset';
        }
        if (name === 'button')
            return buttonTypeOf(element) === 'submit';
        return name === 'select' || name === 'textarea';
    }
    // A control is mutable when it is not disabled and not readonly. Every
    // validity flag but customError is false for a control that is not mutable.
    function isMutableControl(element) {
        if (!isValidationCandidate(element))
            return false;
        if (isDisabledControl(element))
            return false;
        if (isTextControl(element) && plainHas(element, 'readonly'))
            return false;
        return true;
    }
    function valueMissingOf(element) {
        if (!isValidationCandidate(element))
            return false;
        var name = element.localName;
        if (name === 'input' && inputType(element) === 'checkbox') {
            return plainHas(element, 'required') && checkedOf(element) !== true;
        }
        if (name === 'input' && inputType(element) === 'file') {
            if (!plainHas(element, 'required'))
                return false;
            var chosen = FILES.get(element);
            return chosen === undefined || chosen.length === 0;
        }
        if (name === 'select') {
            if (!plainHas(element, 'required'))
                return false;
            var chosenOptions = selectedOptionsFor(element);
            if (chosenOptions.length === 0)
                return true;
            var allOptions = optionElements(element);
            if (allOptions.length === 0)
                return true;
            var firstOption = allOptions[0];
            var placeholder = plainHas(element, 'multiple') !== true &&
                selectDisplaySize(element) === 1 && firstOption.parentNode === element &&
                optionValue(firstOption) === '' ? firstOption : null;
            return placeholder !== null && chosenOptions[0] === placeholder;
        }
        if (name === 'input' && inputType(element) === 'radio') {
            var radioName = plainGet(element, 'name');
            if (radioName === null || String(radioName) === '')
                return false;
            var group = radioGroup(element);
            var required = plainHas(element, 'required');
            for (var slot = 0; slot < group.length; slot++) {
                if (group[slot].hasAttribute('required'))
                    required = true;
            }
            if (!required)
                return false;
            if (checkedOf(element))
                return false;
            for (var member = 0; member < group.length; member++) {
                if (checkedOf(group[member]))
                    return false;
            }
            return true;
        }
        if (!isMutableControl(element))
            return false;
        if (!plainHas(element, 'required'))
            return false;
        if (name === 'textarea')
            return controlValue(element) === '';
        if (name !== 'input')
            return false;
        return controlValue(element) === '';
    }
    function typeMismatchOf(element) {
        if (!isValidationCandidate(element) || !isInput(element))
            return false;
        var kind = inputType(element);
        if (kind !== 'email' && kind !== 'url')
            return false;
        var value = controlValue(element);
        if (value === '')
            return false;
        if (kind === 'email') {
            var text = value.trim();
            var parts = plainHas(element, 'multiple') ? text.split(',') : [text];
            for (var index = 0; index < parts.length; index++) {
                if (EMAIL_PATTERN.test(parts[index].trim()) === false)
                    return true;
            }
            return false;
        }
        try {
            new URL(value.trim());
            return false;
        }
        catch (error) {
            return true;
        }
    }
    function compilePattern(pattern) {
        var source = String(pattern).replace(/\r?\n/g, '');
        try {
            new RegExp(source, 'v');
            return new RegExp('^(?:' + source + ')$', 'v');
        }
        catch (error) {
            // An invalid regular expression is ignored.
            return null;
        }
    }
    // A quantified group that holds another quantifier can make the backtracking
    // JavaScript engine run for an exponential time. Those patterns take the
    // memoized matcher below instead.
    function patternIsRisky(source) {
        var text = String(source);
        var groups = /\(([^()]*)\)([*+{]|\?)/g;
        var match = groups.exec(text);
        while (match !== null) {
            if (/[*+{]/.test(match[1]) || /\(.*\|/.test(match[1]))
                return true;
            match = groups.exec(text);
        }
        return false;
    }
    function parseSafePattern(source) {
        var chars = Array.from(String(source));
        var at = 0;
        var nextId = 1;
        function make(type, extra) {
            var node = { id: nextId, type: type };
            nextId += 1;
            if (extra !== undefined) {
                for (var key in extra)
                    node[key] = extra[key];
            }
            return node;
        }
        function readQuantifier() {
            if (at >= chars.length)
                return null;
            var ch = chars[at];
            var min = -1;
            var max = -1;
            if (ch === '*') {
                min = 0;
                max = Infinity;
                at += 1;
            }
            else if (ch === '+') {
                min = 1;
                max = Infinity;
                at += 1;
            }
            else if (ch === '?') {
                min = 0;
                max = 1;
                at += 1;
            }
            else if (ch === '{') {
                var scan = at + 1;
                var first = '';
                while (scan < chars.length && /[0-9]/.test(chars[scan])) {
                    first += chars[scan];
                    scan += 1;
                }
                if (first !== '') {
                    min = Number(first);
                    max = min;
                    if (chars[scan] === ',') {
                        scan += 1;
                        var second = '';
                        while (scan < chars.length && /[0-9]/.test(chars[scan])) {
                            second += chars[scan];
                            scan += 1;
                        }
                        max = second === '' ? Infinity : Number(second);
                    }
                    if (chars[scan] === '}') {
                        at = scan + 1;
                    }
                    else {
                        min = -1;
                    }
                }
            }
            if (min < 0)
                return null;
            if (at < chars.length && chars[at] === '?')
                at += 1;
            return { min: min, max: max };
        }
        function parseClass() {
            var start = at;
            at += 1;
            if (at < chars.length && chars[at] === '^')
                at += 1;
            if (at < chars.length && chars[at] === ']')
                at += 1;
            while (at < chars.length) {
                if (chars[at] === '\\') {
                    at += 2;
                }
                else if (chars[at] === '[' && at + 1 < chars.length) {
                    at += 1;
                    parseClass();
                }
                else if (chars[at] === ']') {
                    at += 1;
                    var token = chars.slice(start, at).join('');
                    try {
                        return make('class', { regex: new RegExp('^(?:' + token + ')$', 'v') });
                    }
                    catch (error) {
                        return null;
                    }
                }
                else {
                    at += 1;
                }
            }
            return null;
        }
        function parseAtom() {
            if (at >= chars.length)
                return null;
            var ch = chars[at];
            if (ch === '^') {
                at += 1;
                return make('start');
            }
            if (ch === '$') {
                at += 1;
                return make('end');
            }
            if (ch === '|')
                return null;
            var atom;
            if (ch === '(') {
                at += 1;
                if (at < chars.length && chars[at] === '?') {
                    if (chars[at + 1] === ':') {
                        at += 2;
                    }
                    else {
                        return null;
                    }
                }
                atom = parseAlternation();
                if (atom === null || chars[at] !== ')')
                    return null;
                at += 1;
            }
            else if (ch === '[') {
                atom = parseClass();
                if (atom === null)
                    return null;
            }
            else if (ch === '.') {
                at += 1;
                atom = make('class', { regex: /^.$/v });
            }
            else if (ch === '\\') {
                if (at + 1 >= chars.length)
                    return null;
                var escaped = chars[at + 1];
                if (escaped === 'b' || escaped === 'B')
                    return null;
                if (/[0-9]/.test(escaped))
                    return null;
                var escapeStart = at;
                at += 2;
                if (escaped === 'u' && chars[at] === '{') {
                    while (at < chars.length && chars[at] !== '}')
                        at += 1;
                    if (at < chars.length)
                        at += 1;
                }
                var escapeToken = chars.slice(escapeStart, at).join('');
                try {
                    atom = make('class', { regex: new RegExp('^(?:' + escapeToken + ')$', 'v') });
                }
                catch (error) {
                    return null;
                }
            }
            else {
                at += 1;
                atom = make('literal', { text: ch });
            }
            var quantifier = readQuantifier();
            if (quantifier !== null) {
                atom = make('repeat', {
                    child: atom, min: quantifier.min, max: quantifier.max
                });
            }
            return atom;
        }
        function parseSequence() {
            var items = [];
            while (at < chars.length && chars[at] !== ')' && chars[at] !== '|') {
                var atom = parseAtom();
                if (atom === null)
                    return null;
                items.push(atom);
            }
            if (items.length === 0)
                return make('empty');
            if (items.length === 1)
                return items[0];
            return make('seq', { items: items });
        }
        function parseAlternation() {
            var branches = [parseSequence()];
            if (branches[0] === null)
                return null;
            while (at < chars.length && chars[at] === '|') {
                at += 1;
                var branch = parseSequence();
                if (branch === null)
                    return null;
                branches.push(branch);
            }
            if (branches.length === 1)
                return branches[0];
            return make('alt', { branches: branches });
        }
        var root = parseAlternation();
        if (root === null || at !== chars.length)
            return null;
        return root;
    }
    function safePatternMatch(pattern, value) {
        var root = parseSafePattern(pattern);
        if (root === null)
            return null;
        var chars = Array.from(String(value));
        var length = chars.length;
        var memo = new Map();
        function ends(node, position) {
            var key = node.id + ':' + position;
            if (memo.has(key))
                return memo.get(key);
            var result = new Set();
            if (node['type'] === 'empty') {
                result.add(position);
            }
            else if (node['type'] === 'start') {
                if (position === 0)
                    result.add(position);
            }
            else if (node['type'] === 'end') {
                if (position === length)
                    result.add(position);
            }
            else if (node['type'] === 'literal') {
                if (position < length && chars[position] === node['text'])
                    result.add(position + 1);
            }
            else if (node['type'] === 'class') {
                if (position < length && node.regex.test(chars[position]))
                    result.add(position + 1);
            }
            else if (node['type'] === 'alt') {
                for (var branch = 0; branch < node.branches.length; branch++) {
                    var branchEnds = ends(node.branches[branch], position);
                    branchEnds.forEach(function (end) { result.add(end); });
                }
            }
            else if (node['type'] === 'seq') {
                var positions = new Set([position]);
                for (var item = 0; item < node.items.length && positions.size > 0; item++) {
                    var next = new Set();
                    positions.forEach(function (pos) {
                        ends(node.items[item], pos).forEach(function (end) { next.add(end); });
                    });
                    positions = next;
                }
                positions.forEach(function (end) { result.add(end); });
            }
            else if (node['type'] === 'repeat') {
                var limit = node.max === Infinity ? length - position + node.min + 2 : node.max;
                var frontier = new Set([position]);
                for (var count = 0; count <= limit && frontier.size > 0; count++) {
                    if (count >= node.min) {
                        frontier.forEach(function (end) { result.add(end); });
                    }
                    if (count === limit)
                        break;
                    var forward = new Set();
                    frontier.forEach(function (pos) {
                        ends(node.child, pos).forEach(function (end) { forward.add(end); });
                    });
                    if (forward.size === 1 && forward.has(position) && count > node.min)
                        break;
                    frontier = forward;
                }
            }
            memo.set(key, result);
            return result;
        }
        return ends(root, 0).has(length);
    }
    function patternMismatchValue(pattern, regex, value) {
        if (patternIsRisky(pattern)) {
            var safe = safePatternMatch(pattern, value);
            if (safe !== null)
                return safe === false;
            if (value.length > 12)
                return true;
        }
        return regex.test(value) === false;
    }
    function patternMismatchOf(element) {
        if (!isValidationCandidate(element) || !isInput(element))
            return false;
        var kind = inputType(element);
        var pattern = plainGet(element, 'pattern');
        if (pattern === null)
            return false;
        var value = controlValue(element);
        if (value === '')
            return false;
        if (kind === 'email' && plainHas(element, 'multiple')) {
            var regexMultiple = compilePattern(pattern);
            if (regexMultiple === null)
                return false;
            var parts = value.split(',');
            for (var token = 0; token < parts.length; token++) {
                if (patternMismatchValue(pattern, regexMultiple, parts[token].trim()))
                    return true;
            }
            return false;
        }
        if (PATTERN_TYPES[kind] !== true)
            return false;
        var regex = compilePattern(pattern);
        if (regex === null)
            return false;
        return patternMismatchValue(pattern, regex, value);
    }
    function unitsOf(kind, text) {
        if (kind === 'number' || kind === 'range') {
            if (isValidFloat(text) === false)
                return null;
            return Number(text);
        }
        if (kind === 'date') {
            var date = parseDateString(text);
            if (date === null)
                return null;
            return Date.UTC(date.year, date.month - 1, date.day);
        }
        if (kind === 'month') {
            var month = parseMonthString(text);
            if (month === null)
                return null;
            return (month.year - 1970) * 12 + (month.month - 1);
        }
        if (kind === 'week') {
            var week = parseWeekString(text);
            if (week === null)
                return null;
            var januaryFourth = Date.UTC(week.year, 0, 4);
            var weekday = new Date(januaryFourth).getUTCDay();
            var monday = januaryFourth - ((weekday + 6) % 7) * 86400000;
            return monday + (week.week - 1) * 7 * 86400000;
        }
        if (kind === 'time') {
            var time = parseTimeString(text);
            if (time === null)
                return null;
            return ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond;
        }
        if (kind === 'datetime-local') {
            var parts = parseDateTimeString(text);
            if (parts === null)
                return null;
            var t = parts.time;
            return Date.UTC(parts.date.year, parts.date.month - 1, parts.date.day) +
                ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + t.millisecond;
        }
        return null;
    }
    function stepScale(kind) {
        if (kind === 'date')
            return 86400000;
        if (kind === 'week')
            return 604800000;
        if (kind === 'time' || kind === 'datetime-local')
            return 1000;
        return 1;
    }
    function defaultStep(kind) {
        if (kind === 'time' || kind === 'datetime-local')
            return 60;
        return 1;
    }
    function stepBase(kind, minText) {
        if (minText !== null) {
            var min = unitsOf(kind, String(minText));
            if (min !== null)
                return min;
        }
        if (kind === 'week')
            return -259200000;
        return 0;
    }
    // The canonical text of a number of steps: a date, a month, a week, a time
    // or a plain number. The setters of `valueAsNumber` and `valueAsDate`, and
    // the two stepping methods, write the value of a field through it.
    function pad(value, width) {
        var text = String(Math.abs(value));
        while (text.length < width)
            text = '0' + text;
        return (value < 0 ? '-' : '') + text;
    }
    function dateText(ms) {
        var date = new Date(ms);
        if (Number.isNaN(date.getTime()))
            return '';
        var year = date.getUTCFullYear();
        if (year < 1)
            return '';
        return pad(year, 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' +
            pad(date.getUTCDate(), 2);
    }
    function monthText(months) {
        var year = 1970 + Math.floor(months / 12);
        var month = months - Math.floor(months / 12) * 12 + 1;
        if (year < 1)
            return '';
        return pad(year, 4) + '-' + pad(month, 2);
    }
    // The ISO week-year and week number of a date, as a `week` field writes it.
    function weekText(ms) {
        var monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
        var thursday = monday + 3 * 86400000;
        var year = new Date(thursday).getUTCFullYear();
        if (year < 1)
            return '';
        var week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86400000)) + 1;
        return pad(year, 4) + '-W' + pad(week, 2);
    }
    function timeText(ms) {
        var day = 86400000;
        var rest = ((ms % day) + day) % day;
        var second = Math.floor(rest / 1000);
        var millisecond = rest - second * 1000;
        var text = pad(Math.floor(second / 3600), 2) + ':' +
            pad(Math.floor((second % 3600) / 60), 2);
        var seconds = second % 60;
        if (seconds !== 0 || millisecond !== 0) {
            text += ':' + pad(seconds, 2);
            if (millisecond !== 0)
                text += '.' + pad(millisecond, 3).replace(/0+$/, '');
        }
        return text;
    }
    function unitsText(kind, number) {
        if (kind === 'number' || kind === 'range')
            return String(number);
        if (kind === 'date')
            return dateText(number);
        if (kind === 'month')
            return monthText(number);
        if (kind === 'week')
            return weekText(number);
        if (kind === 'time')
            return timeText(number);
        if (kind === 'datetime-local') {
            var date = dateText(number);
            return date === '' ? '' : date + 'T' + timeText(number);
        }
        return '';
    }
    var DATE_KINDS = { date: true, month: true, week: true, time: true };
    // `valueAsNumber` reads the value in the unit of its type: a number for
    // `number` and `range`, milliseconds since the epoch or midnight for the
    // date types, and months since 1970 for `month`. An empty or invalid value
    // gives NaN.
    getter(Element.prototype, 'valueAsNumber', function () {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return undefined;
        var kind = inputType(this);
        if (STEP_TYPES[kind] !== true)
            return NaN;
        var units = unitsOf(kind, controlValue(this));
        return units === null ? NaN : units;
    });
    setter(Element.prototype, 'valueAsNumber', function (value) {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return;
        var number = Number(value);
        if (Number.isNaN(number)) {
            storeValue(this, '');
            return;
        }
        if (Number.isFinite(number) === false) {
            throw new TypeError('The value is not a finite number');
        }
        var kind = inputType(this);
        if (STEP_TYPES[kind] !== true)
            throw stepError();
        storeValue(this, unitsText(kind, number));
    });
    // `valueAsDate` reads the value as a Date for the four date types that hold
    // one. A `datetime-local` field has none, so its getter answers null and its
    // setter throws.
    getter(Element.prototype, 'valueAsDate', function () {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return undefined;
        var kind = inputType(this);
        if (DATE_KINDS[kind] !== true)
            return null;
        var units = unitsOf(kind, controlValue(this));
        if (units === null)
            return null;
        // A `month` counts months since 1970, so its Date is the first day of
        // that month, not the millisecond after the epoch.
        return kind === 'month' ? new Date(Date.UTC(1970, units)) : new Date(units);
    });
    setter(Element.prototype, 'valueAsDate', function (value) {
        if (this === null || typeof this !== 'object' || !isInput(this))
            return;
        var kind = inputType(this);
        if (DATE_KINDS[kind] !== true)
            throw stepError();
        if (value === null || value === undefined) {
            storeValue(this, '');
            return;
        }
        if (typeof value !== 'object' || typeof value.getTime !== 'function') {
            throw new TypeError('The value is not a Date');
        }
        var ms = Number(value.getTime());
        if (Number.isNaN(ms)) {
            storeValue(this, '');
            return;
        }
        if (kind === 'month') {
            var date = new Date(ms);
            storeValue(this, monthText((date.getUTCFullYear() - 1970) * 12 + date.getUTCMonth()));
            return;
        }
        if (kind === 'time') {
            storeValue(this, timeText(ms));
            return;
        }
        if (kind === 'week') {
            storeValue(this, weekText(ms));
            return;
        }
        storeValue(this, dateText(ms));
    });
    function stepError() {
        return new DOMException('The input type does not support stepping', 'InvalidStateError');
    }
    // The step of a field in the unit of its type, or null for `any`. An empty,
    // negative or unparsable step attribute falls back to the default of the
    // type, as the standard says.
    function stepSizeOf(element, kind) {
        var text = plainGet(element, 'step');
        if (text !== null) {
            var trimmed = String(text).trim();
            if (asciiLower(trimmed) === 'any')
                return null;
            if (isValidFloat(trimmed) && Number(trimmed) > 0)
                return Number(trimmed);
        }
        return defaultStep(kind);
    }
    // `stepUp` and `stepDown` share one algorithm: an empty value starts at the
    // step base, a value below the minimum stays as it is, a value that is not
    // aligned first moves to the nearest aligned value in the direction of the
    // step, and the result clamps to the maximum or the minimum.
    function stepBy(element, count) {
        var kind = inputType(element);
        if (STEP_TYPES[kind] !== true)
            throw stepError();
        var step = stepSizeOf(element, kind);
        if (step === null)
            throw stepError();
        var minText = plainGet(element, 'min');
        var maxText = plainGet(element, 'max');
        var min = minText === null ? null : unitsOf(kind, String(minText));
        var max = maxText === null ? null : unitsOf(kind, String(maxText));
        if (min !== null && max !== null && min > max)
            return;
        var size = step * stepScale(kind);
        var base = stepBase(kind, minText);
        // An empty value steps from zero, not from the step base: a `stepDown`
        // with no minimum gives -1, and a minimum below zero clamps it.
        var current = unitsOf(kind, controlValue(element));
        if (current === null)
            current = 0;
        else if (min !== null && current < min)
            return;
        var target;
        var offset = current - base;
        var remainder = offset % size;
        if (Math.abs(remainder) > 1e-9) {
            target = count >= 0 ? current + (size - remainder) : current - remainder;
        }
        else {
            target = current + count * size;
        }
        if (max !== null && target > max) {
            target = base + Math.floor((max - base) / size) * size;
        }
        if (min !== null && target < min) {
            target = base + Math.ceil((min - base) / size) * size;
        }
        if (kind === 'number' || kind === 'range') {
            target = Number(target.toPrecision(15));
        }
        storeValue(element, unitsText(kind, target));
    }
    define(Element.prototype, 'stepUp', function stepUp(count) {
        if (this === null || typeof this !== 'object' || !isInput(this)) {
            throw new TypeError('Illegal invocation');
        }
        stepBy(this, count === undefined ? 1 : Number(count));
    });
    define(Element.prototype, 'stepDown', function stepDown(count) {
        if (this === null || typeof this !== 'object' || !isInput(this)) {
            throw new TypeError('Illegal invocation');
        }
        stepBy(this, count === undefined ? -1 : -Number(count));
    });
    function rangeOverflowOf(element) {
        if (!isValidationCandidate(element) || !isInput(element))
            return false;
        var kind = inputType(element);
        if (STEP_TYPES[kind] !== true)
            return false;
        var maxText = plainGet(element, 'max');
        if (maxText === null)
            return false;
        var value = unitsOf(kind, controlValue(element));
        var max = unitsOf(kind, String(maxText));
        if (value === null || max === null)
            return false;
        var minText = plainGet(element, 'min');
        var min = minText === null ? null : unitsOf(kind, String(minText));
        if (min !== null && max < min)
            return value > max && value < min;
        return value > max;
    }
    function rangeUnderflowOf(element) {
        if (!isValidationCandidate(element) || !isInput(element))
            return false;
        var kind = inputType(element);
        if (STEP_TYPES[kind] !== true)
            return false;
        var minText = plainGet(element, 'min');
        if (minText === null)
            return false;
        var value = unitsOf(kind, controlValue(element));
        var min = unitsOf(kind, String(minText));
        if (value === null || min === null)
            return false;
        var maxText = plainGet(element, 'max');
        var max = maxText === null ? null : unitsOf(kind, String(maxText));
        if (max !== null && max < min)
            return value > max && value < min;
        return value < min;
    }
    function parseDecimal(text) {
        var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
        if (match === null)
            return null;
        var whole = match[2] || '';
        var fraction = match[3] || '';
        if (whole === '' && fraction === '')
            return null;
        var digits = (whole + fraction).replace(/^0+(?=\d)/, '');
        var exponent = (match[4] === undefined ? 0 : Number(match[4])) - fraction.length;
        var value = BigInt(digits === '' ? '0' : digits);
        if (match[1] === '-')
            value = -value;
        return { value: value, exponent: exponent };
    }
    // Checks that `value - base` is an integral multiple of `step * scale`,
    // using exact decimal arithmetic so a tiny step does not lose precision.
    function stepAligned(valueText, baseText, stepText, scale) {
        var value = parseDecimal(valueText);
        var base = parseDecimal(baseText);
        var step = parseDecimal(stepText);
        if (value === null || base === null || step === null)
            return null;
        var divisor = step.value * BigInt(scale);
        if (divisor === 0n)
            return null;
        var exponent = Math.min(value.exponent, base.exponent, step.exponent);
        var valueInt = value.value * (10n ** BigInt(value.exponent - exponent));
        var baseInt = base.value * (10n ** BigInt(base.exponent - exponent));
        var stepInt = divisor * (10n ** BigInt(step.exponent - exponent));
        var difference = valueInt - baseInt;
        if (stepInt < 0n) {
            difference = -difference;
            stepInt = -stepInt;
        }
        return difference % stepInt === 0n;
    }
    function stepMismatchOf(element) {
        if (!isValidationCandidate(element) || !isInput(element))
            return false;
        var kind = inputType(element);
        if (STEP_TYPES[kind] !== true)
            return false;
        var stepText = plainGet(element, 'step');
        if (stepText !== null && asciiLower(String(stepText).trim()) === 'any')
            return false;
        var valueText;
        var baseText;
        if (kind === 'number' || kind === 'range') {
            valueText = controlValue(element);
            if (valueText === '' || isValidFloat(valueText) === false)
                return false;
            var minText = plainGet(element, 'min');
            if (minText !== null && isValidFloat(String(minText).trim())) {
                baseText = String(minText).trim();
            }
            else {
                var baseAttribute = plainGet(element, 'value');
                baseText = baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
                    ? String(baseAttribute).trim() : '0';
            }
        }
        else {
            var value = unitsOf(kind, controlValue(element));
            if (value === null)
                return false;
            valueText = String(value);
            baseText = String(stepBase(kind, plainGet(element, 'min')));
        }
        var step = defaultStep(kind);
        if (stepText !== null && isValidFloat(String(stepText).trim())) {
            var parsed = Number(stepText);
            if (parsed > 0)
                step = stepText.trim();
        }
        var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
        if (aligned !== null)
            return !aligned;
        var number = Number(valueText);
        var stepSize = Number(step) * stepScale(kind);
        if (stepSize <= 0)
            return false;
        var remainder = (number - Number(baseText)) % stepSize;
        var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
        return Math.abs(remainder) > tolerance &&
            Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance;
    }
    function tooShortOf(element) {
        if (!isTextControl(element) || !USER_MODIFIED.has(element))
            return false;
        if (isInput(element)) {
            var kind = inputType(element);
            if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
                kind !== 'tel' && kind !== 'email' && kind !== 'password') {
                return false;
            }
        }
        var raw = plainGet(element, 'minlength');
        if (raw === null)
            return false;
        var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
        if (match === null)
            return false;
        var value = controlValue(element);
        if (value === '')
            return false;
        return Array.from(value).length < Number(match[1]);
    }
    function customErrorOf(element) {
        var message = CUSTOM_ERRORS.get(element);
        return message !== undefined && message !== '';
    }
    function isValidControl(element) {
        return !(BAD_INPUT.has(element) ||
            valueMissingOf(element) || typeMismatchOf(element) ||
            patternMismatchOf(element) || tooShortOf(element) || rangeUnderflowOf(element) ||
            rangeOverflowOf(element) || stepMismatchOf(element) || customErrorOf(element));
    }
    function ValidityState() {
        throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(ValidityState.prototype, Symbol.toStringTag, {
        value: 'ValidityState', configurable: true
    });
    var VALIDITY_OWNERS = new WeakMap();
    var VALIDITY_STATES = new WeakMap();
    function validityElementOf(state) {
        var element = VALIDITY_OWNERS.get(state);
        if (element === undefined)
            throw new TypeError('Illegal invocation');
        return element;
    }
    function validityStateOf(element) {
        var state = VALIDITY_STATES.get(element);
        if (state === undefined) {
            state = Object.create(ValidityState.prototype);
            VALIDITY_STATES.set(element, state);
            VALIDITY_OWNERS.set(state, element);
        }
        return state;
    }
    function validityFlag(name, read) {
        Object.defineProperty(ValidityState.prototype, name, {
            get: function () { return read(validityElementOf(this)); },
            enumerable: true, configurable: true
        });
    }
    validityFlag('valueMissing', valueMissingOf);
    validityFlag('typeMismatch', typeMismatchOf);
    validityFlag('patternMismatch', patternMismatchOf);
    validityFlag('tooLong', function () { return false; });
    validityFlag('badInput', function (element) { return BAD_INPUT.has(element); });
    validityFlag('tooShort', tooShortOf);
    validityFlag('rangeUnderflow', rangeUnderflowOf);
    validityFlag('rangeOverflow', rangeOverflowOf);
    validityFlag('stepMismatch', stepMismatchOf);
    validityFlag('customError', customErrorOf);
    validityFlag('valid', isValidControl);
    globalThis.ValidityState = ValidityState;
    getter(Element.prototype, 'validity', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (LISTED_FORM[this.localName] !== true)
            return undefined;
        return validityStateOf(this);
    });
    getter(Element.prototype, 'willValidate', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (LISTED_FORM[this.localName] !== true)
            return undefined;
        if (!isValidationCandidate(this))
            return false;
        if (isDisabledControl(this))
            return false;
        if (isTextControl(this) && plainHas(this, 'readonly'))
            return false;
        return !hasDatalistAncestor(this);
    });
    getter(Element.prototype, 'validationMessage', function () {
        if (this === null || typeof this !== 'object')
            return undefined;
        if (LISTED_FORM[this.localName] !== true)
            return undefined;
        if (this['willValidate'] !== true)
            return '';
        var custom = CUSTOM_ERRORS.get(this);
        if (custom !== undefined && custom !== '')
            return custom;
        if (valueMissingOf(this))
            return 'Please fill out this field.';
        if (typeMismatchOf(this) || patternMismatchOf(this)) {
            return 'Please match the requested format.';
        }
        if (rangeUnderflowOf(this) || rangeOverflowOf(this) || stepMismatchOf(this)) {
            return 'Please enter a valid value.';
        }
        return '';
    });
    define(Element.prototype, 'setCustomValidity', function setCustomValidity(message) {
        if (arguments.length < 1) {
            throw new TypeError("Failed to execute 'setCustomValidity': 1 argument required, but only 0 present.");
        }
        if (this === null || typeof this !== 'object' ||
            LISTED_FORM[this.localName] !== true) {
            throw new TypeError('Illegal invocation');
        }
        CUSTOM_ERRORS.set(this, normalizeNewlines(String(message)));
    });
    function fireInvalid(element) {
        element.dispatchEvent(new Event('invalid', { bubbles: false, cancelable: true }));
    }
    function formValidationControls(form) {
        var controls = [];
        var document = form.ownerDocument;
        var root = document === null || document === undefined ? form : document;
        var found = [];
        if (typeof form.querySelectorAll === 'function') {
            var inside = form.querySelectorAll('button, fieldset, input, object, output, select, textarea');
            for (var index = 0; index < inside.length; index++)
                found.push(inside[index]);
        }
        if (typeof root.querySelectorAll === 'function' && root !== form) {
            var all = root.querySelectorAll('button, input, object, output, select, textarea');
            for (var extra = 0; extra < all.length; extra++) {
                if (found.indexOf(all[extra]) < 0)
                    found.push(all[extra]);
            }
        }
        for (var item = 0; item < found.length; item++) {
            var element = found[item];
            if (LISTED_FORM[element.localName] !== true)
                continue;
            if (formOwner(element) !== form)
                continue;
            if (controls.indexOf(element) < 0)
                controls.push(element);
        }
        return controls;
    }
    function checkElementValidity(element) {
        if (element.localName === 'form') {
            var controls = formValidationControls(element);
            var valid = true;
            for (var index = 0; index < controls.length; index++) {
                var control = controls[index];
                if (control.willValidate !== true)
                    continue;
                if (control.validity.valid === false) {
                    fireInvalid(control);
                    valid = false;
                }
            }
            return valid;
        }
        if (LISTED_FORM[element.localName] !== true)
            return true;
        if (element['willValidate'] !== true)
            return true;
        if (element['validity'].valid === true)
            return true;
        fireInvalid(element);
        return false;
    }
    define(Element.prototype, 'checkValidity', function checkValidity() {
        if (this === null || typeof this !== 'object') {
            throw new TypeError('Illegal invocation');
        }
        return checkElementValidity(this);
    });
    define(Element.prototype, 'reportValidity', function reportValidity() {
        if (this === null || typeof this !== 'object') {
            throw new TypeError('Illegal invocation');
        }
        return checkElementValidity(this);
    });
    var CLICKING = new WeakSet();
    function click() {
        if (this === null || typeof this !== 'object')
            return;
        // A disabled form control does not dispatch (HTML standard). A disabled
        // fieldset itself still dispatches click events.
        if (this['disabled'] === true && this.localName !== 'fieldset')
            return;
        // A click() call during the click event of this element is ignored.
        if (CLICKING.has(this))
            return;
        var event = new globalThis.MouseEvent('click', {
            bubbles: true, cancelable: true, composed: true
        });
        CLICKING.add(this);
        globalThis.__zipClickInProgress = this;
        try {
            this.dispatchEvent(event);
        }
        finally {
            globalThis.__zipClickInProgress = null;
            CLICKING.delete(this);
        }
    }
    define(Element.prototype, 'click', click);
    // Copies the state of form controls to their clones: value and its dirty
    // marker, selection, custom error, selected files and checkedness.
    globalThis.__zipCopyCloneState = function (source, copy) {
        if (source === null || typeof source !== 'object' ||
            copy === null || typeof copy !== 'object')
            return;
        if (source.nodeType === 1 && copy.nodeType === 1) {
            if (typeof source.__zipCSSOMStyleAttr === 'string') {
                copy.__zipCSSOMStyleAttr = source.__zipCSSOMStyleAttr;
            }
            if (VALUES.has(source))
                VALUES.set(copy, VALUES.get(source));
            if (SELECTIONS.has(source))
                SELECTIONS.set(copy, SELECTIONS.get(source));
            if (CUSTOM_ERRORS.has(source))
                CUSTOM_ERRORS.set(copy, CUSTOM_ERRORS.get(source));
            if (FILES.has(source))
                FILES.set(copy, FILES.get(source));
            if (CHECKED.has(source))
                CHECKED.set(copy, CHECKED.get(source));
            if (INDETERMINATE_DIRTY.has(source)) {
                INDETERMINATE_DIRTY.add(copy);
                INDETERMINATE.set(copy, INDETERMINATE.get(source));
            }
        }
        var from = source.firstChild;
        var to = copy.firstChild;
        while (from !== null && from !== undefined && to !== null && to !== undefined) {
            globalThis.__zipCopyCloneState(from, to);
            from = from.nextSibling;
            to = to.nextSibling;
        }
    };
    // A subtree move can change the form owner of the radios inside it. The
    // checked ones clear the other checked radios of their new group.
    function resetParserFormOwner(node) {
        if (node === null || typeof node !== 'object')
            return;
        var name = rawProperty(node, 'localName');
        if (name === 'button' || name === 'fieldset' || name === 'img' || name === 'input' ||
            name === 'object' || name === 'output' || name === 'select' || name === 'textarea') {
            PARSER_FORMS.delete(node);
        }
        if (name === 'form') {
            PARSER_FORMS.forEach(function (owner, control) {
                if (owner === node)
                    PARSER_FORMS.delete(control);
            });
        }
    }
    globalThis.__zipFormOwnerReset = function (node) {
        resetParserFormOwner(node);
        if (typeof detailsInserted === 'function')
            detailsInserted(node);
        if (node === null || typeof node !== 'object')
            return;
        var inputs = [];
        if (node.nodeType === 1 && node.localName === 'input')
            inputs.push(node);
        if (typeof node.querySelectorAll === 'function') {
            var found = node.querySelectorAll('input');
            for (var index = 0; index < found.length; index += 1)
                inputs.push(found[index]);
        }
        for (var at = inputs.length - 1; at >= 0; at -= 1) {
            var input = inputs[at];
            if (inputType(input) !== 'radio' || !checkedOf(input))
                continue;
            if (formOwner(input) !== null)
                uncheckRadioGroup(input);
        }
    };
    globalThis.__zipFormTreeChanged = function (node) {
        if (node === null || typeof node !== 'object')
            return;
        if (node.nodeType === 1 && node.isConnected !== true) {
            if (node.ownerDocument !== null && node.ownerDocument !== undefined) {
                activeOf(node.ownerDocument);
            }
            if (node.localName === 'dialog' && DIALOG_MODAL.has(node)) {
                DIALOG_MODAL.delete(node);
                dialogTopLayerRemove(node);
            }
            if (POPOVER_OPEN.has(node))
                hidePopoverFor(node);
            if (typeof node.querySelectorAll === 'function') {
                var openInside = node.querySelectorAll('[popover]');
                for (var oi = 0; oi < openInside.length; oi++) {
                    if (POPOVER_OPEN.has(openInside[oi]))
                        hidePopoverFor(openInside[oi]);
                }
            }
        }
        resetParserFormOwner(node);
        if (typeof globalThis.__zipPastNamesForget === 'function') {
            globalThis.__zipPastNamesForget(node);
        }
        var inputs = [];
        if (node.nodeType === 1 && node.localName === 'input')
            inputs.push(node);
        if (typeof node.querySelectorAll === 'function') {
            var found = node.querySelectorAll('input');
            for (var index = 0; index < found.length; index += 1)
                inputs.push(found[index]);
        }
        var root = node.getRootNode === undefined ? node.ownerDocument : node.getRootNode();
        var pending = [];
        for (var at = 0; at < inputs.length; at += 1) {
            var input = inputs[at];
            if (inputType(input) !== 'radio' || !checkedOf(input))
                continue;
            var formId = plainGet(input, 'form');
            if (formId !== null && formId !== '' && elementById(root, formId) === null) {
                uncheckRadioGroup(input);
            }
            else {
                pending.push(input);
            }
        }
        for (var back = pending.length - 1; back >= 0; back -= 1) {
            if (checkedOf(pending[back]))
                uncheckRadioGroup(pending[back]);
        }
    };
    // The dialog element: open state, return value, closedby reflection, the
    // modal flag and the cancel/close/toggle events.
    var DIALOG_RETURN = new WeakMap();
    var DIALOG_MODAL = new WeakSet();
    var DIALOG_CHANGING = new WeakSet();
    var DIALOG_REQUESTING = new WeakSet();
    var DIALOG_TOGGLE_PENDING = new WeakMap();
    var DIALOG_DOCUMENTS = new WeakSet();
    var DIALOG_PREVIOUS_FOCUS = new WeakMap();
    var DIALOG_SHOWN = new WeakSet();
    var DIALOG_CLOSING_MODELESS = new WeakSet();
    var DETAILS_TOGGLE_PENDING = new WeakMap();
    var DETAILS_OPEN_STATE = new WeakMap();
    var DETAILS_TOGGLE_SOURCE = new WeakMap();
    function queueDetailsToggle(details, oldState, newState, source) {
        var pending = DETAILS_TOGGLE_PENDING.get(details);
        if (pending !== undefined) {
            pending.newState = newState;
            if (source !== undefined && source !== null)
                pending.source = source;
            return;
        }
        pending = { oldState: oldState, newState: newState,
            source: source === undefined ? null : source };
        DETAILS_TOGGLE_PENDING.set(details, pending);
        queueDialogTask(function () {
            DETAILS_TOGGLE_PENDING.delete(details);
            details.dispatchEvent(dialogToggleEvent('toggle', pending.oldState, pending.newState, false, pending.source));
        });
    }
    function detailsName(details) {
        var raw = plainGet(details, 'name');
        if (raw === null || raw === undefined)
            return null;
        var text = String(raw);
        return text === '' ? null : text;
    }
    function detailsScope(details) {
        try {
            if (typeof details.getRootNode === 'function')
                return details.getRootNode();
        }
        catch (error) { }
        return details.ownerDocument || null;
    }
    function detailsInScope(details) {
        var scope = detailsScope(details);
        var list = [];
        if (scope === null || scope === undefined)
            return list;
        if (scope.nodeType === 1 && scope.localName === 'details')
            list.push(scope);
        if (typeof scope.querySelectorAll === 'function') {
            var found = scope.querySelectorAll('details');
            for (var index = 0; index < found.length; index++) {
                if (list.indexOf(found[index]) === -1)
                    list.push(found[index]);
            }
        }
        return list;
    }
    function closeOtherDetailsInGroup(details) {
        var name = detailsName(details);
        if (name === null)
            return;
        var scope = detailsScope(details);
        var all = detailsInScope(details);
        for (var index = 0; index < all.length; index++) {
            var other = all[index];
            if (other === details)
                continue;
            if (detailsScope(other) !== scope)
                continue;
            if (detailsName(other) !== name)
                continue;
            if (!plainHas(other, 'open'))
                continue;
            other.removeAttribute('open');
        }
    }
    function detailsNameChanged(details) {
        if (!plainHas(details, 'open'))
            return;
        var name = detailsName(details);
        if (name === null)
            return;
        var scope = detailsScope(details);
        var all = detailsInScope(details);
        for (var index = 0; index < all.length; index++) {
            var other = all[index];
            if (other === details)
                continue;
            if (detailsScope(other) !== scope)
                continue;
            if (detailsName(other) !== name)
                continue;
            if (!plainHas(other, 'open'))
                continue;
            details.removeAttribute('open');
            return;
        }
    }
    function detailsOpenAttributeChanged(details) {
        var isOpen = plainHas(details, 'open');
        var newState = isOpen ? 'open' : 'closed';
        var oldState = DETAILS_OPEN_STATE.has(details)
            ? DETAILS_OPEN_STATE.get(details) : (isOpen ? 'closed' : 'open');
        DETAILS_OPEN_STATE.set(details, newState);
        if (oldState === newState)
            return;
        var source = DETAILS_TOGGLE_SOURCE.get(details);
        DETAILS_TOGGLE_SOURCE.delete(details);
        queueDetailsToggle(details, oldState, newState, source);
        if (newState === 'open')
            closeOtherDetailsInGroup(details);
    }
    function detailsInserted(node) {
        if (node === null || typeof node !== 'object')
            return;
        var inserted = [];
        if (node.nodeType === 1 && isHtmlTag(node, 'details'))
            inserted.push(node);
        if (typeof node.querySelectorAll === 'function') {
            var found = node.querySelectorAll('details');
            for (var index = 0; index < found.length; index++) {
                if (isHtmlTag(found[index], 'details') && inserted.indexOf(found[index]) === -1) {
                    inserted.push(found[index]);
                }
            }
        }
        for (var at = 0; at < inserted.length; at++) {
            var details = inserted[at];
            if (!plainHas(details, 'open'))
                continue;
            var name = detailsName(details);
            if (name === null)
                continue;
            var scope = detailsScope(details);
            var all = detailsInScope(details);
            if (all.indexOf(details) === -1)
                all = inserted;
            var conflict = false;
            for (var otherAt = 0; otherAt < all.length; otherAt++) {
                var other = all[otherAt];
                if (other === details || !plainHas(other, 'open'))
                    continue;
                if (detailsScope(other) !== scope)
                    continue;
                if (detailsName(other) !== name)
                    continue;
                var otherInserted = inserted.indexOf(other);
                if (otherInserted === -1 || all.indexOf(other) < all.indexOf(details)) {
                    conflict = true;
                    break;
                }
            }
            if (conflict)
                details.removeAttribute('open');
        }
    }
    globalThis.__zipDetailsInserted = detailsInserted;
    globalThis.__zipDetailsParse = function (document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return;
        }
        var all = document_.querySelectorAll('details');
        for (var index = 0; index < all.length; index++) {
            var details = all[index];
            if (!isHtmlTag(details, 'details'))
                continue;
            if (!plainHas(details, 'open'))
                continue;
            if (DETAILS_OPEN_STATE.has(details))
                continue;
            DETAILS_OPEN_STATE.set(details, 'open');
            queueDetailsToggle(details, 'closed', 'open', null);
        }
        var seen = [];
        for (var at = 0; at < all.length; at++) {
            var element = all[at];
            if (!isHtmlTag(element, 'details') || !plainHas(element, 'open'))
                continue;
            var name = detailsName(element);
            if (name === null)
                continue;
            var scope = detailsScope(element);
            var duplicate = false;
            for (var s = 0; s < seen.length; s++) {
                if (seen[s].scope === scope && seen[s].name === name) {
                    duplicate = true;
                    break;
                }
            }
            if (duplicate)
                element.removeAttribute('open');
            else
                seen.push({ scope: scope, name: name });
        }
    };
    var DIALOG_TOP_LAYER = [];
    globalThis.__zipDialogTopLayer = DIALOG_TOP_LAYER;
    var POPOVER_OPEN = new WeakSet();
    var POPOVER_TOP_LAYER = [];
    var POPOVER_TOGGLE_PENDING = new WeakMap();
    var POPOVER_PREVIOUS_FOCUS = new WeakMap();
    var TOP_ORDER = 0;
    var TOP_ORDER_OF = new WeakMap();
    globalThis.__zipPopoverTopLayer = POPOVER_TOP_LAYER;
    function popoverType(element) {
        if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
            return null;
        }
        var value = element.getAttribute('popover');
        if (value === null || value === undefined)
            return null;
        return asciiLower(String(value)) === 'manual' ? 'manual' : 'auto';
    }
    function flatTreeParent(node) {
        if (node === null || node === undefined)
            return null;
        if (node.assignedSlot !== null && node.assignedSlot !== undefined)
            return node.assignedSlot;
        var parent = node.parentNode;
        if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
            parent['host'] !== null && parent['host'] !== undefined)
            return parent['host'];
        return parent;
    }
    function composedContains(ancestor, node) {
        if (ancestor === null || ancestor === undefined || node === null || node === undefined) {
            return false;
        }
        var current = node;
        var depth = 0;
        while (current !== null && current !== undefined && depth < 256) {
            if (current === ancestor)
                return true;
            current = flatTreeParent(current);
            depth++;
        }
        return false;
    }
    function popoverTopLayerRemove(popover) {
        var at = POPOVER_TOP_LAYER.indexOf(popover);
        if (at !== -1)
            POPOVER_TOP_LAYER.splice(at, 1);
    }
    function queuePopoverToggle(popover, oldState, newState) {
        var pending = POPOVER_TOGGLE_PENDING.get(popover);
        if (pending !== undefined) {
            pending.newState = newState;
            return;
        }
        pending = { oldState: oldState, newState: newState };
        POPOVER_TOGGLE_PENDING.set(popover, pending);
        queueDialogTask(function () {
            POPOVER_TOGGLE_PENDING.delete(popover);
            popover.dispatchEvent(dialogToggleEvent('toggle', pending.oldState, pending.newState, false, null));
        });
    }
    function hidePopoverFor(popover) {
        if (!POPOVER_OPEN.has(popover))
            return;
        fireDialogBeforeToggle(popover, 'open', 'closed', false, null);
        if (!POPOVER_OPEN.has(popover))
            return;
        POPOVER_OPEN.delete(popover);
        popoverTopLayerRemove(popover);
        TOP_ORDER_OF.delete(popover);
        queuePopoverToggle(popover, 'open', 'closed');
    }
    function showPopoverFor(popover) {
        if (popover === null || popover === undefined || popover.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        if (typeof popover.hasAttribute !== 'function' || !popover.hasAttribute('popover')) {
            throw new DOMException('The element does not have a popover attribute', 'NotSupportedError');
        }
        if (popover.isConnected !== true) {
            throw new DOMException('The element is not connected', 'InvalidStateError');
        }
        if (POPOVER_OPEN.has(popover))
            return;
        if (popoverType(popover) === 'auto') {
            var open = POPOVER_TOP_LAYER.slice();
            for (var index = open.length - 1; index >= 0; index--) {
                var other = open[index];
                if (other === popover || !POPOVER_OPEN.has(other))
                    continue;
                if (composedContains(other, popover))
                    continue;
                if (popoverType(other) === 'auto')
                    hidePopoverFor(other);
            }
        }
        var document_ = popover.ownerDocument;
        if (document_ !== null && document_ !== undefined) {
            var previous = activeOf(document_);
            if (previous !== null && previous !== undefined) {
                POPOVER_PREVIOUS_FOCUS.set(popover, previous);
            }
        }
        if (!fireDialogBeforeToggle(popover, 'closed', 'open', true, null))
            return;
        if (POPOVER_OPEN.has(popover))
            return;
        POPOVER_OPEN.add(popover);
        TOP_ORDER_OF.set(popover, ++TOP_ORDER);
        POPOVER_TOP_LAYER.push(popover);
        queuePopoverToggle(popover, 'closed', 'open');
    }
    function dialogTopLayerAdd(dialog) {
        var at = DIALOG_TOP_LAYER.indexOf(dialog);
        if (at !== -1)
            DIALOG_TOP_LAYER.splice(at, 1);
        DIALOG_TOP_LAYER.push(dialog);
    }
    function dialogTopLayerRemove(dialog) {
        var at = DIALOG_TOP_LAYER.indexOf(dialog);
        if (at !== -1)
            DIALOG_TOP_LAYER.splice(at, 1);
    }
    function isDialog(element) {
        return element !== null && typeof element === 'object' && element.nodeType === 1 &&
            element.localName === 'dialog';
    }
    function dialogOpen(dialog) {
        return plainHas(dialog, 'open');
    }
    function dialogReturnValue(dialog) {
        var value = DIALOG_RETURN.get(dialog);
        return value === undefined ? '' : value;
    }
    function dialogClosedBy(dialog) {
        var attribute = plainGet(dialog, 'closedby');
        if (attribute !== null) {
            var lowered = asciiLower(String(attribute));
            if (lowered === 'any' || lowered === 'closerequest' || lowered === 'none') {
                return lowered;
            }
        }
        if (dialogOpen(dialog) && DIALOG_MODAL.has(dialog))
            return 'closerequest';
        return 'none';
    }
    function dialogToggleEvent(type, oldState, newState, cancelable, source) {
        var init = {
            bubbles: false, cancelable: cancelable === true,
            oldState: oldState, newState: newState,
            source: (source === undefined ? null : source)
        };
        if (typeof globalThis.__zipTrustedEvent === 'function') {
            var trusted = globalThis.__zipTrustedEvent('toggle', type, init);
            if (trusted !== undefined && trusted !== null)
                return trusted;
        }
        if (typeof globalThis.ToggleEvent === 'function') {
            return new globalThis.ToggleEvent(type, init);
        }
        var event = trustedEvent(type, init);
        try {
            Object.defineProperty(event, 'oldState', {
                value: oldState, enumerable: true, configurable: true
            });
            Object.defineProperty(event, 'newState', {
                value: newState, enumerable: true, configurable: true
            });
            Object.defineProperty(event, 'source', {
                value: init.source, enumerable: true, configurable: true
            });
        }
        catch (error) { }
        return event;
    }
    function queueDialogTask(callback) {
        if (typeof Promise === 'function') {
            Promise.resolve().then(callback);
            return;
        }
        globalThis.setTimeout(callback, 0);
    }
    function queueDialogToggle(dialog, oldState, newState, source) {
        var pending = DIALOG_TOGGLE_PENDING.get(dialog);
        if (pending !== undefined) {
            pending.newState = newState;
            pending.source = source === undefined ? null : source;
            return;
        }
        pending = { oldState: oldState, newState: newState,
            source: source === undefined ? null : source };
        DIALOG_TOGGLE_PENDING.set(dialog, pending);
        queueDialogTask(function () {
            DIALOG_TOGGLE_PENDING.delete(dialog);
            dialog.dispatchEvent(dialogToggleEvent('toggle', pending.oldState, pending.newState, false, pending.source));
        });
    }
    function fireDialogBeforeToggle(dialog, oldState, newState, cancelable, source) {
        var event = dialogToggleEvent('beforetoggle', oldState, newState, cancelable, source);
        var allowed = dialog.dispatchEvent(event);
        return cancelable === true ? allowed : true;
    }
    function collectOpenDialogs(root, out, depth) {
        if (root === null || root === undefined || depth > 32 ||
            typeof root.querySelectorAll !== 'function')
            return;
        var all = root.querySelectorAll('*');
        for (var index = 0; index < all.length; index++) {
            var element = all[index];
            if (element === null || element === undefined || element.nodeType !== 1)
                continue;
            if (isDialog(element) && dialogOpen(element))
                out.push(element);
            if (element.shadowRoot !== null && element.shadowRoot !== undefined) {
                collectOpenDialogs(element.shadowRoot, out, depth + 1);
            }
        }
    }
    function dialogTop(document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function') {
            return null;
        }
        var open = [];
        collectOpenDialogs(document_, open, 0);
        if (open.length === 0)
            return null;
        var best = open[0];
        var bestOrder = TOP_ORDER_OF.get(best) || 0;
        for (var index = 1; index < open.length; index++) {
            var order = TOP_ORDER_OF.get(open[index]) || 0;
            if (order >= bestOrder) {
                best = open[index];
                bestOrder = order;
            }
        }
        return best;
    }
    function ensureDialogDocumentFor(document_) {
        if (document_ === null || document_ === undefined ||
            typeof document_.addEventListener !== 'function' ||
            DIALOG_DOCUMENTS.has(document_)) {
            return;
        }
        DIALOG_DOCUMENTS.add(document_);
        var keyHandler = function (event) {
            var key = event === null || event === undefined ? null : event.key;
            if (key !== 'Escape' && key !== '\uE00C')
                return;
            if (event.isTrusted !== true)
                return;
            if (event.defaultPrevented === true)
                return;
            Promise.resolve().then(function () {
                if (event.defaultPrevented === true)
                    return;
                var top = dialogTop(document_);
                var topPopover = null;
                for (var pi = POPOVER_TOP_LAYER.length - 1; pi >= 0; pi--) {
                    var candidatePopover = POPOVER_TOP_LAYER[pi];
                    if (candidatePopover.isConnected === true && POPOVER_OPEN.has(candidatePopover) &&
                        popoverType(candidatePopover) === 'auto') {
                        topPopover = candidatePopover;
                        break;
                    }
                }
                if (topPopover !== null) {
                    var popoverOrder = TOP_ORDER_OF.get(topPopover) || 0;
                    var dialogOrder = top !== null ? (TOP_ORDER_OF.get(top) || 0) : -1;
                    if (top === null || popoverOrder > dialogOrder) {
                        hidePopoverFor(topPopover);
                        return;
                    }
                }
                if (top === null || dialogClosedBy(top) === 'none')
                    return;
                requestDialogClose(top, undefined, false, true);
            });
        };
        var keyView = (document_.defaultView || globalThis);
        if (keyView && keyView !== document_ && typeof keyView.addEventListener === 'function') {
            keyView.addEventListener('keydown', keyHandler, false);
        }
        else {
            document_.addEventListener('keydown', keyHandler, false);
        }
        var originalTarget = function (event) {
            if (event === null || event === undefined)
                return null;
            if (typeof event.composedPath === 'function') {
                try {
                    var path = event.composedPath();
                    if (path !== null && path !== undefined && path.length > 0)
                        return path[0];
                }
                catch (error) { }
            }
            return event.target;
        };
        var pointerDownTargets = new WeakMap();
        document_.addEventListener('pointerdown', function (event) {
            pointerDownTargets.set(document_, originalTarget(event));
        }, true);
        document_.addEventListener('click', function (event) {
            var top = dialogTop(document_);
            var down = pointerDownTargets.get(document_);
            pointerDownTargets.delete(document_);
            var target = originalTarget(event);
            var modalTop = top !== null && typeof top.matches === 'function' &&
                top.matches(':modal') === true ? top : null;
            var openPopovers = POPOVER_TOP_LAYER.slice();
            for (var pi = openPopovers.length - 1; pi >= 0; pi--) {
                var popover = openPopovers[pi];
                if (!POPOVER_OPEN.has(popover) || popoverType(popover) !== 'auto')
                    continue;
                if (target !== null && target !== undefined &&
                    composedContains(popover, target))
                    continue;
                if (down !== null && down !== undefined &&
                    composedContains(popover, down))
                    continue;
                if (modalTop !== null && !composedContains(modalTop, popover))
                    continue;
                hidePopoverFor(popover);
            }
            if (top === null || dialogClosedBy(top) !== 'any')
                return;
            if (target === top)
                return;
            if (target !== null && target !== undefined && composedContains(top, target))
                return;
            if (down !== null && down !== undefined && composedContains(top, down))
                return;
            requestDialogClose(top, undefined, false, true);
        }, true);
    }
    function ensureDialogDocument(dialog) {
        ensureDialogDocumentFor(dialog.ownerDocument);
    }
    function dialogAutofocusCandidate(candidate, dialog) {
        if (candidate === null || candidate === undefined || candidate.nodeType !== 1)
            return false;
        if (candidate['disabled'] === true)
            return false;
        if (plainHas(candidate, 'hidden'))
            return false;
        if (isInertNode(candidate))
            return false;
        var parent = candidate.parentNode;
        while (parent !== null && parent !== undefined && parent.nodeType === 1) {
            if (isDialog(parent) && parent !== dialog && !dialogOpen(parent))
                return false;
            parent = parent.parentNode;
        }
        return focusableInShadow(candidate, true);
    }
    function dialogFocus(dialog, modal) {
        if (dialog.isConnected !== true)
            return;
        if (isInertForFocus(dialog))
            return;
        var target = null;
        if (plainHas(dialog, 'autofocus')) {
            target = dialog;
        }
        else if (typeof dialog.querySelectorAll === 'function') {
            var autofocus = [];
            try {
                autofocus = dialog.querySelectorAll('[autofocus]');
            }
            catch (error) {
                autofocus = [];
            }
            for (var af = 0; af < autofocus.length; af++) {
                if (dialogAutofocusCandidate(autofocus[af], dialog)) {
                    target = autofocus[af];
                    break;
                }
            }
        }
        if (target === null || target === undefined) {
            var candidates = typeof dialog.querySelectorAll === 'function'
                ? dialog.querySelectorAll('*') : [];
            for (var index = 0; index < candidates.length; index++) {
                var candidate = candidates[index];
                if (candidate['disabled'] === true)
                    continue;
                if (isDialog(candidate) && !dialogOpen(candidate))
                    continue;
                if (!focusableInShadow(candidate, false))
                    continue;
                var insideClosedDialog = false;
                var parentNode = candidate.parentNode;
                while (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
                    if (isDialog(parentNode) && parentNode !== dialog && !dialogOpen(parentNode)) {
                        insideClosedDialog = true;
                        break;
                    }
                    parentNode = parentNode.parentNode;
                }
                if (insideClosedDialog)
                    continue;
                target = candidate;
                break;
            }
        }
        if (target === null || target === undefined)
            target = dialog;
        if (typeof target.focus === 'function')
            target.focus();
    }
    function showDialog(dialog, modal, source) {
        if (modal && DIALOG_CLOSING_MODELESS.has(dialog)) {
            throw new DOMException('The dialog is closing', 'InvalidStateError');
        }
        if (dialogOpen(dialog)) {
            if (modal && !DIALOG_MODAL.has(dialog)) {
                throw new DOMException('The dialog is already open', 'InvalidStateError');
            }
            if (!modal && DIALOG_MODAL.has(dialog)) {
                throw new DOMException('The dialog is already open as a modal', 'InvalidStateError');
            }
            return;
        }
        if (dialog.isConnected !== true && modal) {
            throw new DOMException('The dialog is not connected', 'InvalidStateError');
        }
        var document_ = dialog.ownerDocument;
        if (modal && (document_ === null || document_ === undefined ||
            document_.defaultView === null || document_.defaultView === undefined)) {
            throw new DOMException('The document is not active', 'InvalidStateError');
        }
        ensureDialogDocument(dialog);
        var previous = document_ !== null && document_ !== undefined
            ? activeOf(document_) : null;
        if (!fireDialogBeforeToggle(dialog, 'closed', 'open', true, source))
            return;
        if (dialogOpen(dialog)) {
            if (modal)
                DIALOG_MODAL.add(dialog);
            return;
        }
        if (modal && POPOVER_OPEN.has(dialog))
            return;
        if (modal && dialog.isConnected !== true)
            return;
        TOP_ORDER_OF.set(dialog, ++TOP_ORDER);
        if (modal)
            DIALOG_MODAL.add(dialog);
        else
            DIALOG_MODAL.delete(dialog);
        DIALOG_SHOWN.add(dialog);
        globalThis.__zipDialogShownAny = true;
        if (modal)
            dialogTopLayerAdd(dialog);
        if (previous !== null && previous !== undefined) {
            DIALOG_PREVIOUS_FOCUS.set(dialog, previous);
        }
        DIALOG_CHANGING.add(dialog);
        try {
            dialog.setAttribute('open', '');
        }
        finally {
            DIALOG_CHANGING.delete(dialog);
        }
        if (modal && isInertNode(dialog)) {
            if (document_ !== null && document_ !== undefined && document_.body) {
                globalThis.__zipSetFocus(document_.body, true);
            }
        }
        else {
            dialogFocus(dialog, modal);
        }
        queueDialogToggle(dialog, 'closed', 'open', source);
    }
    function closeDialog(dialog, result, hasResult, source) {
        if (!dialogOpen(dialog))
            return;
        fireDialogBeforeToggle(dialog, 'open', 'closed', false, source);
        if (!dialogOpen(dialog))
            return;
        if (hasResult)
            DIALOG_RETURN.set(dialog, String(result));
        var wasModal = DIALOG_MODAL.has(dialog);
        DIALOG_MODAL.delete(dialog);
        DIALOG_SHOWN.delete(dialog);
        dialogTopLayerRemove(dialog);
        DIALOG_CHANGING.add(dialog);
        try {
            dialog.removeAttribute('open');
        }
        finally {
            DIALOG_CHANGING.delete(dialog);
        }
        queueDialogToggle(dialog, 'open', 'closed', source);
        queueDialogTask(function () {
            dialog.dispatchEvent(trustedEvent('close', { bubbles: false, cancelable: false }));
        });
        var previous = DIALOG_PREVIOUS_FOCUS.get(dialog);
        DIALOG_PREVIOUS_FOCUS.delete(dialog);
        var owner = dialog.ownerDocument;
        var body = owner !== null && owner !== undefined ? owner.body : null;
        var root = owner !== null && owner !== undefined ? owner.documentElement : null;
        var activeNow = owner !== null && owner !== undefined ? activeOf(owner) : null;
        var activeInside = activeNow === dialog || composedContains(dialog, activeNow);
        var framePrevious = null;
        if (wasModal && owner !== null && owner !== undefined) {
            var ownerView = owner.defaultView;
            if (ownerView !== null && ownerView !== undefined &&
                ownerView.frameElement !== null && ownerView.frameElement !== undefined &&
                ownerView.__zipFramePreviousFocus !== null && ownerView.__zipFramePreviousFocus !== undefined) {
                var savedFrame = ownerView.__zipFramePreviousFocus;
                if (savedFrame.element !== null && savedFrame.element !== undefined &&
                    savedFrame.element.isConnected === true) {
                    framePrevious = savedFrame;
                }
                try {
                    ownerView.__zipFramePreviousFocus = undefined;
                }
                catch (error) { }
            }
        }
        if (framePrevious !== null && (previous === null || previous === undefined ||
            previous === body || previous === root)) {
            if (typeof globalThis.__zipSetFocus === 'function')
                globalThis.__zipSetFocus(dialog, false);
            if (framePrevious.view !== null && framePrevious.view !== undefined &&
                typeof framePrevious.view.__zipSetFocus === 'function') {
                framePrevious.view.__zipSetFocus(framePrevious.element, true);
            }
            else if (typeof framePrevious.element['focus'] === 'function') {
                framePrevious.element['focus']();
            }
            return;
        }
        if (previous !== null && previous !== undefined &&
            previous !== body && previous !== root && previous.isConnected === true &&
            typeof previous.focus === 'function' && (wasModal || activeInside)) {
            if (!wasModal)
                DIALOG_CLOSING_MODELESS.add(dialog);
            FOCUS_SCROLL_SUPPRESS++;
            try {
                previous.focus();
            }
            finally {
                FOCUS_SCROLL_SUPPRESS--;
                DIALOG_CLOSING_MODELESS.delete(dialog);
            }
        }
        else if (wasModal) {
            var fixup = function () {
                if (owner === null || owner === undefined)
                    return;
                var active = activeOf(owner);
                if (active !== null && active !== undefined && active !== body &&
                    dialog.contains(active) && body && typeof body.focus === 'function') {
                    body.focus();
                }
            };
            if (typeof globalThis.requestAnimationFrame === 'function') {
                globalThis.requestAnimationFrame(fixup);
            }
            else {
                setTimeout(fixup, 0);
            }
        }
    }
    function requestDialogClose(dialog, result, hasResult, fromUser, source) {
        if (!dialogOpen(dialog))
            return;
        if (dialog.isConnected !== true)
            return;
        var document_ = dialog.ownerDocument;
        if (document_ === null || document_ === undefined ||
            document_.defaultView === null || document_.defaultView === undefined) {
            return;
        }
        if (fromUser && dialogClosedBy(dialog) === 'none')
            return;
        if (DIALOG_REQUESTING.has(dialog))
            return;
        DIALOG_REQUESTING.add(dialog);
        var allowed = true;
        try {
            allowed = dialog.dispatchEvent(trustedEvent('cancel', {
                bubbles: false, cancelable: true
            }));
        }
        finally {
            DIALOG_REQUESTING.delete(dialog);
        }
        if (!allowed)
            return;
        closeDialog(dialog, result, hasResult, source);
    }
    function dialogAttributeChanged(dialog, attribute) {
        if (attribute !== 'open' || DIALOG_CHANGING.has(dialog))
            return;
        if (dialogOpen(dialog)) {
            ensureDialogDocument(dialog);
            dialogFocus(dialog);
            return;
        }
        DIALOG_MODAL.delete(dialog);
        DIALOG_PREVIOUS_FOCUS.delete(dialog);
        dialogTopLayerRemove(dialog);
        queueDialogToggle(dialog, 'open', 'closed');
        if (DIALOG_SHOWN.has(dialog)) {
            DIALOG_SHOWN.delete(dialog);
            queueDialogTask(function () {
                dialog.dispatchEvent(trustedEvent('close', { bubbles: false, cancelable: false }));
            });
        }
    }
    getter(Element.prototype, 'returnValue', function () {
        if (!isDialog(this))
            return undefined;
        return dialogReturnValue(this);
    });
    setter(Element.prototype, 'returnValue', function (value) {
        if (!isDialog(this))
            return;
        DIALOG_RETURN.set(this, String(value));
    });
    getter(Element.prototype, 'closedBy', function () {
        if (!isDialog(this))
            return undefined;
        return dialogClosedBy(this);
    });
    setter(Element.prototype, 'closedBy', function (value) {
        if (!isDialog(this))
            return;
        var text = value === null || value === undefined ? '' : String(value);
        if (asciiLower(text) === 'auto')
            this.removeAttribute('closedby');
        else
            this.setAttribute('closedby', text);
    });
    define(Element.prototype, 'show', function show() {
        if (!isDialog(this))
            throw new TypeError('Illegal invocation');
        showDialog(this, false);
    });
    define(Element.prototype, 'showModal', function showModal(options) {
        if (!isDialog(this))
            throw new TypeError('Illegal invocation');
        var source = options !== null && typeof options === 'object' ? options.source : undefined;
        showDialog(this, true, source === undefined ? null : source);
    });
    define(Element.prototype, 'close', function close(result) {
        if (!isDialog(this))
            throw new TypeError('Illegal invocation');
        closeDialog(this, result, arguments.length > 0 && result !== undefined);
    });
    define(Element.prototype, 'requestClose', function requestClose(result) {
        if (!isDialog(this))
            throw new TypeError('Illegal invocation');
        requestDialogClose(this, result, arguments.length > 0 && result !== undefined, false);
    });
    getter(Element.prototype, 'popover', function () {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1)
            return undefined;
        var value = plainGet(this, 'popover');
        if (value === null)
            return null;
        var lowered = asciiLower(String(value));
        return lowered === '' || lowered === 'auto' ? 'auto' : 'manual';
    });
    setter(Element.prototype, 'popover', function (value) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1)
            return;
        if (value === null || value === undefined) {
            this.removeAttribute('popover');
            return;
        }
        var lowered = asciiLower(String(value));
        if (lowered === 'auto')
            this.setAttribute('popover', 'auto');
        else if (lowered === 'manual')
            this.setAttribute('popover', 'manual');
        else
            this.setAttribute('popover', String(value));
    });
    define(Element.prototype, 'showPopover', function showPopover() {
        showPopoverFor(this);
    });
    define(Element.prototype, 'hidePopover', function hidePopover() {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        hidePopoverFor(this);
    });
    define(Element.prototype, 'togglePopover', function togglePopover(force) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        if (force === true)
            showPopoverFor(this);
        else if (force === false)
            hidePopoverFor(this);
        else if (POPOVER_OPEN.has(this))
            hidePopoverFor(this);
        else
            showPopoverFor(this);
    });
    globalThis.__zipDialogSubmit = function (dialog, submitter) {
        if (!isDialog(dialog))
            return;
        var value = '';
        var hasValue = submitter === null || submitter === undefined;
        if (submitter !== null && submitter !== undefined && submitter.nodeType === 1) {
            if (submitter.localName === 'input' && inputType(submitter) === 'image') {
                hasValue = true;
                value = '0,0';
            }
            else if (typeof submitter.hasAttribute === 'function' &&
                submitter.hasAttribute('value')) {
                hasValue = true;
                value = submitter.value === undefined
                    ? plainGet(submitter, 'value') : submitter.value;
            }
        }
        closeDialog(dialog, value, hasValue);
    };
    globalThis.__zipDialogDocumentReady = function (document_) {
        ensureDialogDocumentFor(document_);
    };
    // A radio button that joins a group, or changes form owner while checked,
    // clears the checkedness of the other radios in its new group.
    globalThis.__zipFormControlAttributeChanged = function (node, name) {
        if (node === null || typeof node !== 'object' || node.nodeType !== 1)
            return;
        var attribute = String(name).toLowerCase();
        if (node.localName === 'dialog') {
            dialogAttributeChanged(node, attribute);
            if (attribute !== 'popover')
                return;
        }
        if (attribute === 'popover' && POPOVER_OPEN.has(node)) {
            hidePopoverFor(node);
        }
        if (node.localName === 'details' && attribute === 'open') {
            detailsOpenAttributeChanged(node);
        }
        if (node.localName === 'details' && attribute === 'name') {
            detailsNameChanged(node);
        }
        if (attribute === 'form') {
            PARSER_FORMS.delete(node);
            if (typeof globalThis.__zipPastNamesForget === 'function') {
                globalThis.__zipPastNamesForget(node);
            }
        }
        if (node.localName === 'input') {
            if (attribute === 'form' || attribute === 'name' || attribute === 'type') {
                if (inputType(node) === 'radio' && checkedOf(node))
                    uncheckRadioGroup(node);
            }
            else if (attribute === 'checked') {
                if (inputType(node) === 'radio' && CHECKED.get(node) === undefined &&
                    plainHas(node, 'checked')) {
                    uncheckRadioGroup(node);
                }
            }
            else if (attribute === 'alpha' || attribute === 'colorspace') {
                if (inputType(node) === 'color' && VALUES.has(node)) {
                    VALUES.set(node, sanitizeInputValue(node, VALUES.get(node)));
                }
            }
            return;
        }
        if (node.localName === 'form' && attribute === 'id') {
            var doc = node.ownerDocument;
            if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') {
                return;
            }
            var all = doc.querySelectorAll('input');
            for (var index = 0; index < all.length; index += 1) {
                var input = all[index];
                if (inputType(input) !== 'radio')
                    continue;
                var formId = plainGet(input, 'form');
                if (formId === null || formId === '')
                    continue;
                if (checkedOf(input))
                    uncheckRadioGroup(input);
            }
        }
    };
})();
