(function () {
    'use strict';
    if (globalThis.__zipShadowClasses === true) {
        return;
    }
    globalThis.__zipShadowClasses = true;
    var OPEN = 'open';
    var CLOSED = 'closed';
    // The record of one host: its root and its mode.
    var HOSTS = new WeakMap();
    // The record of one root: its host and its mode.
    var ROOTS = new WeakMap();
    // A shadow root and its host carry their record as a hidden property too,
    // so another realm that calls a method on them reads the same record.
    function rootRecord(root) {
        if (root === null || (typeof root !== 'object' && typeof root !== 'function')) {
            return undefined;
        }
        var record = ROOTS.get(root);
        return record === undefined ? root.__zipShadowRecord : record;
    }
    function hostRecord(host) {
        if (host === null || (typeof host !== 'object' && typeof host !== 'function')) {
            return undefined;
        }
        var record = HOSTS.get(host);
        return record === undefined ? host.__zipHostShadowRecord : record;
    }
    // Every shadow root of the realm, so a slot assignment pass can find them.
    var ROOT_LIST = new Set();
    // The slottables assigned to one slot, in tree order.
    var ASSIGNED = new WeakMap();
    // The slot a slottable is assigned to, or absent.
    var NODE_SLOT = new WeakMap();
    // The slots whose assigned nodes changed since the last notification.
    var CHANGED = new Set();
    // The fallback children of a slot, and every slot seen by a pass.
    var FALLBACK = new WeakMap();
    // The manually assigned nodes of a slot in a manual shadow root.
    var MANUAL = new WeakMap();
    var KNOWN_SLOTS = new Set();
    var SCHEDULED = false;
    function ShadowRoot() {
        throw new TypeError("ShadowRoot is not constructible");
    }
    ShadowRoot.prototype = Object.create(DocumentFragment.prototype);
    Object.defineProperty(ShadowRoot.prototype, 'constructor', {
        value: ShadowRoot, writable: true, configurable: true
    });
    Object.defineProperty(ShadowRoot.prototype, Symbol.toStringTag, {
        value: 'ShadowRoot', configurable: true
    });
    function recordOf(root) {
        var record = rootRecord(root);
        if (record === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return record;
    }
    function accessor(target, name, get, set) {
        Object.defineProperty(target, name, {
            get: get, set: set, enumerable: true, configurable: true
        });
    }
    accessor(ShadowRoot.prototype, 'host', function () { return recordOf(this).host; });
    accessor(ShadowRoot.prototype, 'activeElement', function () {
        var helper = globalThis.__zipShadowRootActiveElement;
        return typeof helper === 'function' ? helper(this) : null;
    });
    accessor(ShadowRoot.prototype, 'mode', function () { return recordOf(this).mode; });
    accessor(ShadowRoot.prototype, 'clonable', function () { return recordOf(this).clonable === true; });
    accessor(ShadowRoot.prototype, 'delegatesFocus', function () { return recordOf(this).delegatesFocus === true; });
    accessor(ShadowRoot.prototype, 'serializable', function () { return recordOf(this).serializable === true; });
    accessor(ShadowRoot.prototype, 'slotAssignment', function () {
        return recordOf(this).slotAssignment === 'manual' ? 'manual' : 'named';
    });
    accessor(ShadowRoot.prototype, 'innerHTML', function () {
        recordOf(this);
        return globalThis.__zipInnerHTML(this);
    }, function (value) {
        recordOf(this);
        globalThis.__zipSetInnerHTML(this, String(value));
    });
    // Creates a shadow root in the realm of the host's node document.
    function attachShadowHere(host, init) {
        if (!host || host.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
        }
        var mode = init === null || init === undefined ? undefined : init.mode;
        if (mode !== OPEN && mode !== CLOSED) {
            throw new TypeError("The mode must be 'open' or 'closed'");
        }
        var hostName = typeof host.localName === 'string' ? host.localName : '';
        var customHost = hostName.indexOf('-') !== -1;
        var allowedHosts = {
            article: true, aside: true, blockquote: true, body: true, div: true,
            footer: true, h1: true, h2: true, h3: true, h4: true, h5: true,
            h6: true, header: true, main: true, nav: true, p: true, section: true,
            span: true
        };
        if (!customHost && allowedHosts[hostName] !== true) {
            throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
        }
        if (customHost) {
            var features = null;
            try {
                features = host.constructor?.disabledFeatures ?? null;
            }
            catch (error) {
                features = null;
            }
            if (features !== null && features !== undefined &&
                typeof features.length === 'number') {
                for (var featureIndex = 0; featureIndex < features.length; featureIndex++) {
                    if (features[featureIndex] === 'shadow') {
                        throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
                    }
                }
            }
        }
        var owner = host.ownerDocument;
        if (owner === null || owner === undefined) {
            throw new DOMException('The element has no document', 'NotSupportedError');
        }
        var existing = hostRecord(host);
        if (existing !== undefined) {
            if (existing.declarative !== true || existing.mode !== mode) {
                throw new DOMException('The element already hosts a shadow tree', 'NotSupportedError');
            }
            existing.declarative = false;
            var existingRoot = existing.root;
            var existingRecord = rootRecord(existingRoot);
            if (existingRecord !== undefined)
                existingRecord.declarative = false;
            while (existingRoot.firstChild !== null) {
                existingRoot.removeChild(existingRoot.firstChild);
            }
            return existingRoot;
        }
        var clonable = init !== null && init !== undefined && init.clonable === true;
        var delegatesFocus = init !== null && init !== undefined && init.delegatesFocus === true;
        var serializable = init !== null && init !== undefined && init.serializable === true;
        var slotAssignment = init !== null && init !== undefined && init.slotAssignment === 'manual' ? 'manual' : 'named';
        var root = owner.createDocumentFragment();
        Object.setPrototypeOf(root, ShadowRoot.prototype);
        root.__zipShadowRoot = true;
        if (init !== undefined && init !== null &&
            init.customElementRegistry !== undefined && init.customElementRegistry !== null &&
            typeof globalThis.__zipCustomElementShadowRoot === 'function') {
            globalThis.__zipCustomElementShadowRoot(root, init.customElementRegistry);
        }
        var rootRecordValue = {
            host: host, mode: mode, clonable: clonable, delegatesFocus: delegatesFocus,
            serializable: serializable, slotAssignment: slotAssignment
        };
        ROOTS.set(root, rootRecordValue);
        Object.defineProperty(root, '__zipShadowRecord', {
            value: rootRecordValue, configurable: true
        });
        var hostRecordValue = {
            root: root, mode: mode, clonable: clonable, delegatesFocus: delegatesFocus,
            serializable: serializable, slotAssignment: slotAssignment
        };
        HOSTS.set(host, hostRecordValue);
        Object.defineProperty(host, '__zipHostShadowRecord', {
            value: hostRecordValue, configurable: true
        });
        ROOT_LIST.add(root);
        if (typeof globalThis.__zipMarkShadowRoot === 'function') {
            globalThis.__zipMarkShadowRoot();
        }
        scheduleSlotChange();
        return root;
    }
    globalThis.__zipAttachShadowHere = attachShadowHere;
    // `Element.attachShadow` and `Element.shadowRoot`.
    var proto = Element.prototype;
    if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
        Object.defineProperty(proto, 'attachShadow', {
            value: function attachShadow(init) {
                if (!this || this.nodeType !== 1) {
                    throw new TypeError('Illegal invocation');
                }
                var owner = this.ownerDocument;
                if (owner !== null && owner !== undefined &&
                    typeof globalThis.__zipRealmGlobalOfDocument === 'function') {
                    var ownerRealm = globalThis.__zipRealmGlobalOfDocument(owner);
                    if (ownerRealm !== null && ownerRealm !== undefined &&
                        ownerRealm !== globalThis &&
                        typeof ownerRealm.__zipAttachShadowHere === 'function') {
                        return ownerRealm.__zipAttachShadowHere(this, init);
                    }
                }
                return attachShadowHere(this, init);
            },
            writable: true, enumerable: true, configurable: true
        });
        Object.defineProperty(proto, 'shadowRoot', {
            get: function () {
                if (!this || this.nodeType !== 1) {
                    return null;
                }
                var record = hostRecord(this);
                return record === undefined || record.mode !== OPEN ? null : record.root;
            },
            enumerable: true, configurable: true
        });
    }
    // A declarative shadow root: a `<template shadowrootmode>` in inserted markup
    // becomes the shadow root of its parent element, and the template leaves the
    // tree. A root inside the new shadow tree is attached too, because the walk
    // continues over the moved children.
    function attachDeclarativeChildren(parent) {
        var children = parent.childNodes;
        for (var index = 0; index < children.length; index++) {
            attachDeclarativeIn(children[index]);
        }
    }
    function attachDeclarativeIn(node, skipHost) {
        if (node === null || typeof node !== 'object') {
            return;
        }
        var el = node;
        if (skipHost !== true && el.nodeType === 1 && el.localName === 'template') {
            var mode = el.getAttribute('shadowrootmode');
            var host = el.parentNode;
            if ((mode === OPEN || mode === CLOSED) &&
                host !== null && host !== undefined && host.nodeType === 1) {
                if (hostRecord(host) !== undefined) {
                    return;
                }
                var init = { mode: mode };
                if (el.hasAttribute('shadowrootdelegatesfocus'))
                    init.delegatesFocus = true;
                if (el.hasAttribute('shadowrootclonable'))
                    init.clonable = true;
                if (el.hasAttribute('shadowrootserializable'))
                    init.serializable = true;
                var assignment = el.getAttribute('shadowrootslotassignment');
                if (assignment !== null && templateLower(assignment) === 'manual') {
                    init.slotAssignment = 'manual';
                }
                var root = null;
                try {
                    root = host.attachShadow(init);
                }
                catch (error) {
                    root = null;
                }
                if (root === null) {
                    return;
                }
                if (el.hasAttribute('shadowrootcustomelementregistry') &&
                    typeof globalThis.__zipCustomElementShadowRoot === 'function') {
                    globalThis.__zipCustomElementShadowRoot(root, null);
                }
                var created = hostRecord(host);
                if (created !== undefined) {
                    created.declarative = true;
                    created.availableToInternals = true;
                }
                var createdRoot = rootRecord(root);
                if (createdRoot !== undefined) {
                    createdRoot.declarative = true;
                    createdRoot.availableToInternals = true;
                }
                if (el.content !== null && el.content !== undefined) {
                    root.appendChild(el.content);
                }
                if (typeof globalThis.__zipAdoptTree === 'function') {
                    globalThis.__zipAdoptTree(root);
                }
                el.__zipDeclarativeRoot = root;
                el.__zipDeclarativeHost = host;
                host.removeChild(el);
                attachDeclarativeChildren(root);
                return;
            }
        }
        attachDeclarativeChildren(el);
        if (el.nodeType === 1 && el.localName === 'template' &&
            el.content !== null && el.content !== undefined) {
            attachDeclarativeChildren(el.content);
        }
    }
    globalThis.__zipAttachDeclarativeShadowRoots = function (nodes) {
        for (var index = 0; index < nodes.length; index++) {
            attachDeclarativeIn(nodes[index], true);
        }
    };
    function plainAttribute(element, name) {
        if (globalThis.__zipGetAttributeNS !== undefined) {
            return globalThis.__zipGetAttributeNS(element, '', name);
        }
        return element.getAttribute(name);
    }
    // Finds the first slot with `name` in tree order below `root`.
    function firstNamedSlot(root, name) {
        var slots = root.querySelectorAll('slot');
        for (var index = 0; index < slots.length; index++) {
            var value = plainAttribute(slots[index], 'name');
            if ((value === null ? '' : String(value)) === name) {
                return slots[index];
            }
        }
        return null;
    }
    // Runs the assign slottables algorithm for every shadow root of the realm.
    // A slot whose assigned node list changed is noted for one `slotchange`.
    function sameList(first, second) {
        if (first.length !== second.length) {
            return false;
        }
        for (var index = 0; index < first.length; index++) {
            if (first[index] !== second[index]) {
                return false;
            }
        }
        return true;
    }
    function recompute() {
        var present = new Set();
        ROOT_LIST.forEach(function (root) {
            var record = rootRecord(root);
            if (record === undefined) {
                ROOT_LIST.delete(root);
                return;
            }
            var slots = root.querySelectorAll('slot');
            var assigned = new Map();
            var byName = new Map();
            for (var index = 0; index < slots.length; index++) {
                var slot = slots[index];
                present.add(slot);
                KNOWN_SLOTS.add(slot);
                var manualNodes = record.slotAssignment === 'manual' ? (MANUAL.get(slot) || []) : [];
                assigned.set(slot, manualNodes.slice());
                var nameValue = plainAttribute(slot, 'name');
                var slotName = nameValue === null ? '' : String(nameValue);
                if (byName.has(slotName) === false) {
                    byName.set(slotName, slot);
                }
            }
            var children = record.slotAssignment === 'manual' ? [] : record.host.childNodes;
            for (var childIndex = 0; childIndex < children.length; childIndex++) {
                var child = children[childIndex];
                var wanted = null;
                if (child.nodeType === 1) {
                    var value = plainAttribute(child, 'slot');
                    wanted = value === null ? '' : String(value);
                }
                else if (child.nodeType === 3) {
                    wanted = '';
                }
                if (wanted === null) {
                    continue;
                }
                var target = byName.get(wanted);
                if (target !== undefined) {
                    assigned.get(target).push(child);
                }
            }
            for (var slotIndex = 0; slotIndex < slots.length; slotIndex++) {
                var current = slots[slotIndex];
                var next = assigned.get(current) || [];
                var old = ASSIGNED.get(current);
                if (old === undefined) {
                    old = [];
                }
                var fallbackNow = [];
                var currentChildren = current.childNodes;
                for (var c = 0; c < currentChildren.length; c++) {
                    fallbackNow.push(currentChildren[c]);
                }
                var oldFallback = FALLBACK.get(current);
                if (oldFallback === undefined) {
                    oldFallback = [];
                }
                var changed = sameList(old, next) === false ||
                    sameList(oldFallback, fallbackNow) === false;
                FALLBACK.set(current, fallbackNow);
                for (var oldIndex = 0; oldIndex < old.length; oldIndex++) {
                    if (NODE_SLOT.get(old[oldIndex]) === current) {
                        NODE_SLOT.delete(old[oldIndex]);
                    }
                }
                ASSIGNED.set(current, next);
                for (var nextIndex = 0; nextIndex < next.length; nextIndex++) {
                    NODE_SLOT.set(next[nextIndex], current);
                }
                if (changed) {
                    CHANGED.add(current);
                }
            }
        });
        Array.from(KNOWN_SLOTS).forEach(function (slot) {
            if (present.has(slot)) {
                return;
            }
            KNOWN_SLOTS.delete(slot);
            var old = ASSIGNED.get(slot);
            if (old === undefined) {
                return;
            }
            for (var index = 0; index < old.length; index++) {
                if (NODE_SLOT.get(old[index]) === slot) {
                    NODE_SLOT.delete(old[index]);
                }
            }
            if (old.length > 0) {
                CHANGED.add(slot);
            }
            ASSIGNED.set(slot, []);
        });
    }
    // Schedules one assignment pass and its `slotchange` events as a microtask.
    function scheduleSlotChange() {
        if (SCHEDULED || ROOT_LIST.size === 0) {
            return;
        }
        SCHEDULED = true;
        Promise.resolve().then(function () {
            SCHEDULED = false;
            recompute();
            var changed = Array.from(CHANGED);
            CHANGED.clear();
            for (var index = 0; index < changed.length; index++) {
                var slot = changed[index];
                slot.dispatchEvent(new Event('slotchange', { bubbles: true }));
            }
        });
    }
    // A tree write calls this hook: a slot assignment may change.
    globalThis.__zipSlotMutation = function () {
        scheduleSlotChange();
    };
    Object.defineProperty(Node.prototype, 'isConnected', {
        get: function () {
            var node = this;
            for (;;) {
                if (node === null || node === undefined) {
                    return false;
                }
                var record = rootRecord(node);
                if (record !== undefined) {
                    node = record.host;
                    continue;
                }
                var parent = node.parentNode;
                if (parent === null || parent === undefined) {
                    return node.nodeType === 9;
                }
                node = parent;
            }
        },
        configurable: true
    });
    globalThis.__zipShadowHost = function (node) {
        var record = rootRecord(node);
        return record === undefined ? null : record.host;
    };
    // The shadow root of a host, open or closed, for the post-connection walk.
    globalThis.__zipShadowRootOf = function (node) {
        var record = hostRecord(node);
        return record === undefined ? null : record.root;
    };
    // Cloning a host whose shadow root is clonable gives the copy a shadow root
    // with a deep copy of the tree, as `clone a node` of the standard says.
    function cloneShadows(original, copy) {
        var record = hostRecord(original);
        var copyEl = copy;
        if (record !== undefined && record.clonable === true && hostRecord(copy) === undefined) {
            var root = copyEl.attachShadow({
                mode: record.mode,
                clonable: true,
                delegatesFocus: record.delegatesFocus === true,
                serializable: record.serializable === true,
                slotAssignment: record.slotAssignment === 'manual' ? 'manual' : 'named'
            });
            var children = record.root.childNodes;
            for (var index = 0; index < children.length; index++) {
                root.appendChild(children[index].cloneNode(true));
            }
        }
        if (original === null || typeof original !== 'object' ||
            copy === null || typeof copy !== 'object') {
            return;
        }
        var originalEl = original;
        if (originalEl.nodeType === 1 && originalEl.localName === 'template' &&
            originalEl.namespaceURI === 'http://www.w3.org/1999/xhtml') {
            if (originalEl.content && copyEl.content) {
                cloneShadows(originalEl.content, copyEl.content);
            }
            return;
        }
        var originalChildren = originalEl.childNodes;
        var copyChildren = copyEl.childNodes;
        if (originalChildren === undefined || copyChildren === undefined) {
            return;
        }
        var count = Math.min(originalChildren.length, copyChildren.length);
        for (var child = 0; child < count; child++) {
            cloneShadows(originalChildren[child], copyChildren[child]);
        }
    }
    globalThis.__zipCloneShadow = function (original, copy) {
        cloneShadows(original, copy);
    };
    var elementProto = Element.prototype;
    Object.defineProperty(elementProto, 'slot', {
        get: function () {
            var value = plainAttribute(this, 'slot');
            return value === null ? '' : String(value);
        },
        set: function (value) {
            if (typeof globalThis.__zipAttributeSet === 'function') {
                globalThis.__zipAttributeSet(this, 'slot', String(value));
            }
        },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(elementProto, 'assignedSlot', {
        get: function () {
            recompute();
            var slot = NODE_SLOT.get(this);
            return slot === undefined ? null : slot;
        },
        configurable: true
    });
    var textPrototypes = globalThis.__zipPrototypes;
    if (textPrototypes && textPrototypes.text) {
        Object.defineProperty(textPrototypes.text, 'assignedSlot', {
            get: function () {
                recompute();
                var slot = NODE_SLOT.get(this);
                return slot === undefined ? null : slot;
            },
            configurable: true
        });
    }
    function slotAssignedNodes(slot, options) {
        recompute();
        var list = ASSIGNED.get(slot) || [];
        if (list.length === 0 && options !== null && options !== undefined && options.flatten) {
            var fallback = [];
            var children = slot.childNodes;
            for (var index = 0; index < children.length; index++) {
                var child = children[index];
                if (child.nodeType === 1 && child.localName === 'slot') {
                    var nested = slotAssignedNodes(child, options);
                    for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
                        fallback.push(nested[nestedIndex]);
                    }
                }
                else {
                    fallback.push(child);
                }
            }
            return fallback;
        }
        return list.slice();
    }
    Element.prototype.assignedNodes = function (options) {
        if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
            throw new TypeError('Illegal invocation');
        }
        return slotAssignedNodes(this, options);
    };
    Element.prototype.assignedElements = function (options) {
        if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
            throw new TypeError('Illegal invocation');
        }
        return slotAssignedNodes(this, options).filter(function (node) {
            return node.nodeType === 1;
        });
    };
    Element.prototype.assign = function () {
        if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
            throw new TypeError('Illegal invocation');
        }
        var nodes = [];
        for (var index = 0; index < arguments.length; index++) {
            var node = arguments[index];
            if (node === null || node === undefined || typeof node !== 'object' || node.nodeType !== 1) {
                throw new TypeError('The assigned node must be an Element');
            }
            nodes.push(node);
        }
        MANUAL.set(this, nodes);
        recompute();
        scheduleSlotChange();
    };
    ShadowRoot.prototype.getElementById = function (id) {
        recordOf(this);
        var wanted = String(id);
        if (wanted === '') {
            return null;
        }
        var all = this.querySelectorAll('*');
        for (var index = 0; index < all.length; index++) {
            var item = all[index];
            if (item.getAttribute('id') === wanted) {
                return item;
            }
        }
        return null;
    };
    // HTMLTemplateElement's declarative shadow root attributes. A parsed element
    // keeps `Element.prototype`, so the accessors also sit there and answer only
    // for a template in the HTML namespace.
    function templateLower(text) {
        return String(text).replace(/[A-Z]/g, function (character) {
            return String.fromCharCode(character.charCodeAt(0) + 32);
        });
    }
    function templateMode(value) {
        if (value === null)
            return '';
        var lower = templateLower(value);
        return lower === OPEN || lower === CLOSED ? lower : '';
    }
    function templateReflect(prototype) {
        if (prototype === null || typeof prototype !== 'object')
            return;
        Object.defineProperty(prototype, 'shadowRootMode', {
            get: function () {
                if (!isTemplateHost(this))
                    return undefined;
                return templateMode(this.getAttribute('shadowrootmode'));
            },
            set: function (value) {
                if (!isTemplateHost(this))
                    return;
                this.setAttribute('shadowrootmode', String(value));
            },
            enumerable: true, configurable: true
        });
        Object.defineProperty(prototype, 'shadowRootSlotAssignment', {
            get: function () {
                if (!isTemplateHost(this))
                    return undefined;
                var value = this.getAttribute('shadowrootslotassignment');
                return value !== null && templateLower(value) === 'manual' ? 'manual' : 'named';
            },
            set: function (value) {
                if (!isTemplateHost(this))
                    return;
                this.setAttribute('shadowrootslotassignment', String(value));
            },
            enumerable: true, configurable: true
        });
        [['shadowRootDelegatesFocus', 'shadowrootdelegatesfocus'],
            ['shadowRootClonable', 'shadowrootclonable'],
            ['shadowRootSerializable', 'shadowrootserializable']].forEach(function (pair) {
            var idl = pair[0];
            var attr = pair[1];
            Object.defineProperty(prototype, idl, {
                get: function () {
                    if (!isTemplateHost(this))
                        return undefined;
                    return this.hasAttribute(attr);
                },
                set: function (value) {
                    if (!isTemplateHost(this))
                        return;
                    if (value)
                        this.setAttribute(attr, '');
                    else
                        this.removeAttribute(attr);
                },
                enumerable: true, configurable: true
            });
        });
    }
    function isTemplateHost(element) {
        var el = element;
        return element !== null && typeof element === 'object' && el.nodeType === 1 &&
            el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            el.localName === 'template';
    }
    templateReflect(Element.prototype);
    if (typeof globalThis.HTMLTemplateElement === 'function') {
        templateReflect(globalThis.HTMLTemplateElement.prototype);
    }
    function getHTMLOptions(options) {
        var view = { serializableShadowRoots: false, shadowRoots: new Set() };
        if (options === null || options === undefined || typeof options !== 'object') {
            return view;
        }
        var opts = options;
        view.serializableShadowRoots = opts.serializableShadowRoots === true;
        var roots = opts.shadowRoots;
        if (roots !== null && roots !== undefined && typeof roots.length === 'number') {
            for (var index = 0; index < roots.length; index++) {
                view.shadowRoots.add(roots[index]);
            }
        }
        return view;
    }
    function serializeShadowTemplate(root, view) {
        var record = rootRecord(root);
        if (record === undefined)
            return '';
        var tag = '<template shadowrootmode="' + (record.mode === CLOSED ? CLOSED : OPEN) + '"';
        if (record.delegatesFocus === true)
            tag += ' shadowrootdelegatesfocus=""';
        if (record.serializable === true)
            tag += ' shadowrootserializable=""';
        if (record.slotAssignment === 'manual')
            tag += ' shadowrootslotassignment="manual"';
        if (record.clonable === true)
            tag += ' shadowrootclonable=""';
        return tag + '>' + serializeShadowChildren(root, view) + '</template>';
    }
    function openingTagEnd(markup) {
        var quote = '';
        for (var index = 0; index < markup.length; index++) {
            var character = markup.charAt(index);
            if (quote !== '') {
                if (character === quote)
                    quote = '';
            }
            else if (character === '"' || character === "'") {
                quote = character;
            }
            else if (character === '>') {
                return index;
            }
        }
        return -1;
    }
    function serializeTextNode(node) {
        var scratch = document.createElement('div');
        scratch.appendChild(node.cloneNode(true));
        return scratch.innerHTML;
    }
    function rootIncluded(record, view) {
        if (record === undefined)
            return false;
        return view.shadowRoots.has(record.root) ||
            (view.serializableShadowRoots === true && record.serializable === true);
    }
    function serializeShadowNode(node, view) {
        if (node.nodeType === 1) {
            var record = hostRecord(node);
            var includeRoot = rootIncluded(record, view);
            if (record === undefined || includeRoot === false) {
                var rawName = typeof node.localName === 'string' ? node.localName : '';
                if (rawName === 'script' || rawName === 'style' || rawName === 'textarea' ||
                    rawName === 'title' || rawName === 'xmp' || rawName === 'iframe' ||
                    rawName === 'noembed' || rawName === 'noframes' || rawName === 'plaintext' ||
                    rawName === 'noscript') {
                    return node.outerHTML;
                }
                var hasNestedHost = false;
                var all = node.querySelectorAll('*');
                for (var at = 0; at < all.length; at++) {
                    var nestedRecord = hostRecord(all[at]);
                    if (nestedRecord !== undefined &&
                        (view.shadowRoots.has(nestedRecord.root) ||
                            (view.serializableShadowRoots === true && nestedRecord.serializable === true))) {
                        hasNestedHost = true;
                        break;
                    }
                }
                if (hasNestedHost === false) {
                    return node.outerHTML;
                }
            }
            var outer = node.outerHTML;
            var openEnd = openingTagEnd(outer);
            if (openEnd < 0)
                return outer;
            var opening = outer.slice(0, openEnd + 1);
            var closeAt = outer.lastIndexOf('</');
            var closing = closeAt > openEnd ? outer.slice(closeAt) : '';
            if (closing === '')
                return outer;
            var shadowMarkup = includeRoot ? serializeShadowTemplate(record.root, view) : '';
            return opening + shadowMarkup + serializeShadowChildren(node, view) + closing;
        }
        if (node.nodeType === 3 || node.nodeType === 8) {
            return serializeTextNode(node);
        }
        if (node.nodeType === 7) {
            var pi = node;
            return '<?' + pi.target + ' ' + pi.data + '>';
        }
        return '';
    }
    function serializeShadowChildren(parent, view) {
        var markup = '';
        var children = parent.childNodes;
        for (var index = 0; index < children.length; index++) {
            markup += serializeShadowNode(children[index], view);
        }
        return markup;
    }
    if (Object.prototype.hasOwnProperty.call(Element.prototype, 'getHTML') === false) {
        Object.defineProperty(Element.prototype, 'getHTML', {
            value: function getHTML(options) {
                if (!this || this.nodeType !== 1) {
                    throw new TypeError('Illegal invocation');
                }
                var view = getHTMLOptions(options);
                var record = hostRecord(this);
                var prefix = rootIncluded(record, view) ? serializeShadowTemplate(record.root, view) : '';
                return prefix + serializeShadowChildren(this, view);
            },
            writable: true, enumerable: true, configurable: true
        });
    }
    Object.defineProperty(ShadowRoot.prototype, 'getHTML', {
        value: function getHTML(options) {
            recordOf(this);
            var view = getHTMLOptions(options);
            return serializeShadowChildren(this, view);
        },
        writable: true, enumerable: true, configurable: true
    });
    var INTERNALS = new WeakMap();
    function ElementInternals() {
        throw new TypeError("Illegal constructor");
    }
    Object.defineProperty(ElementInternals.prototype, Symbol.toStringTag, {
        value: 'ElementInternals', configurable: true
    });
    Object.defineProperty(ElementInternals.prototype, 'shadowRoot', {
        get: function () {
            var host = this.__zipInternalsHost;
            if (host === undefined)
                return null;
            var record = hostRecord(host);
            if (record === undefined || record.availableToInternals !== true)
                return null;
            return record.root;
        },
        enumerable: true, configurable: true
    });
    Object.defineProperty(ElementInternals.prototype, 'form', {
        get: function () {
            var host = this.__zipInternalsHost;
            if (host === undefined)
                return null;
            if (typeof globalThis.__zipFormOwnerFor === 'function') {
                return globalThis.__zipFormOwnerFor(host);
            }
            return null;
        },
        enumerable: true, configurable: true
    });
    ElementInternals.prototype.setFormValue = function () { };
    ElementInternals.prototype.setValidity = function () { };
    if (Object.prototype.hasOwnProperty.call(Element.prototype, 'attachInternals') === false) {
        Object.defineProperty(Element.prototype, 'attachInternals', {
            value: function attachInternals() {
                if (!this || this.nodeType !== 1) {
                    throw new TypeError('Illegal invocation');
                }
                var name = typeof this.localName === 'string' ? this.localName : '';
                if (name.indexOf('-') === -1) {
                    throw new DOMException('This element does not support attachInternals', 'NotSupportedError');
                }
                if (INTERNALS.has(this)) {
                    throw new DOMException('This element already has element internals', 'NotSupportedError');
                }
                var internals = Object.create(ElementInternals.prototype);
                Object.defineProperty(internals, '__zipInternalsHost', {
                    value: this, configurable: true
                });
                INTERNALS.set(this, internals);
                return internals;
            },
            writable: true, enumerable: true, configurable: true
        });
    }
    globalThis.ShadowRoot = ShadowRoot;
    globalThis.ElementInternals = ElementInternals;
})();
