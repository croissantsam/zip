(function () {
    'use strict';
    if (globalThis.__zipPartialUpdateClasses === true) {
        return;
    }
    globalThis.__zipPartialUpdateClasses = true;
    function make(name) {
        return function (html) {
            var options = arguments.length > 1 ? arguments[1] : undefined;
            if (name.slice(-6) === 'Unsafe' &&
                typeof globalThis.__zipResolvePartialInput === 'function') {
                var resolved = globalThis.__zipResolvePartialInput(this, name, html, options);
                html = resolved.html;
                options = resolved.options;
            }
            if (name.indexOf('before') === 0 || name.indexOf('after') === 0 ||
                name.indexOf('replaceWith') === 0) {
                rejectPlainFragment(this);
            }
            return globalThis.__zipPartialUpdate(this, name, html, options);
        };
    }
    // A sibling position on a node whose parent is a plain document fragment is a
    // hierarchy error. The content of a template and a shadow root are fragments
    // with a host, and they accept the insert.
    function rejectPlainFragment(receiver) {
        var parent = receiver.parentNode;
        if (parent === null || parent === undefined || parent.nodeType !== 11) {
            return;
        }
        if (parent.__zipIsTemplateContents === true) {
            return;
        }
        if (globalThis.ShadowRoot !== undefined && parent instanceof globalThis.ShadowRoot) {
            return;
        }
        throw new DOMException('The parent is a document fragment', 'HierarchyRequestError');
    }
    function install(target, names) {
        for (var index = 0; index < names.length; index++) {
            var name = names[index];
            var method = make(name);
            Object.defineProperty(method, 'name', { value: name, configurable: true });
            Object.defineProperty(target, name, {
                value: method, writable: true, enumerable: true, configurable: true
            });
        }
    }
    install(Element.prototype, [
        'appendHTML', 'appendHTMLUnsafe',
        'prependHTML', 'prependHTMLUnsafe',
        'beforeHTML', 'beforeHTMLUnsafe',
        'afterHTML', 'afterHTMLUnsafe',
        'replaceWithHTML', 'replaceWithHTMLUnsafe',
        'setHTML', 'setHTMLUnsafe'
    ]);
    if (globalThis.ShadowRoot !== undefined) {
        install(ShadowRoot.prototype, [
            'appendHTML', 'appendHTMLUnsafe', 'prependHTML', 'prependHTMLUnsafe',
            'setHTML', 'setHTMLUnsafe'
        ]);
    }
    install(CharacterData.prototype, [
        'beforeHTML', 'beforeHTMLUnsafe',
        'afterHTML', 'afterHTMLUnsafe',
        'replaceWithHTML', 'replaceWithHTMLUnsafe'
    ]);
    // `insertAdjacentHTML` parses its markup with the element itself as context
    // in every position, so the host owns both the parse and the insert. It is
    // not one of the partial-update methods: a sibling position on a node with no
    // parent, or on a node whose parent is a document, throws instead of doing
    // nothing.
    var insertAdjacentHTML = function (position, text) {
        if (arguments.length < 2) {
            throw new TypeError("Failed to execute 'insertAdjacentHTML': 2 arguments required, but only " +
                arguments.length + ' present.');
        }
        var options = typeof globalThis.__zipResolveParserOptions === 'function'
            ? globalThis.__zipResolveParserOptions(this, 'insertAdjacentHTML', undefined)
            : undefined;
        globalThis.__zipInsertAdjacentHTML(this, String(position), String(text), options);
    };
    Object.defineProperty(insertAdjacentHTML, 'length', { value: 2, configurable: true });
    Object.defineProperty(Element.prototype, 'insertAdjacentHTML', {
        value: insertAdjacentHTML, writable: true, enumerable: true, configurable: true
    });
})();
