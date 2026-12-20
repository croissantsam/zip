(function () {
    'use strict';
    function element(value) {
        if (value === null || typeof value !== 'object' || value.nodeType !== 1) {
            throw new TypeError("The value must be an element.");
        }
        return value;
    }
    function ns(value) {
        if (value === null || value === undefined) {
            return '';
        }
        return String(value);
    }
    var setAttributeNS = globalThis.__zipSetAttributeNS;
    var getAttributeNS = globalThis.__zipGetAttributeNS;
    var removeAttributeNS = globalThis.__zipRemoveAttributeNS;
    var hasAttributeNS = globalThis.__zipHasAttributeNS;
    var lookupNamespaceURI = globalThis.__zipLookupNamespaceURI;
    var lookupPrefix = globalThis.__zipLookupPrefix;
    var isDefaultNamespace = globalThis.__zipIsDefaultNamespace;
    function define(target, name, value) {
        Object.defineProperty(target, name, {
            value: value, writable: true, configurable: true
        });
    }
    define(Element.prototype, 'setAttributeNS', function (namespace, qualifiedName, value) {
        setAttributeNS(element(this), ns(namespace), String(qualifiedName), String(value));
    });
    define(Element.prototype, 'getAttributeNS', function (namespace, localName) {
        return getAttributeNS(element(this), ns(namespace), String(localName));
    });
    define(Element.prototype, 'removeAttributeNS', function (namespace, localName) {
        removeAttributeNS(element(this), ns(namespace), String(localName));
    });
    define(Element.prototype, 'hasAttributeNS', function (namespace, localName) {
        return hasAttributeNS(element(this), ns(namespace), String(localName));
    });
    define(Element.prototype, 'getAttributeNodeNS', function (namespace, localName) {
        var node = element(this);
        var uri = ns(namespace);
        var local = String(localName);
        if (getAttributeNS(node, uri, local) === null) {
            return null;
        }
        var build = globalThis.__zipAttributeNodeNS;
        return build === undefined ? null : build(node, uri, local);
    });
    define(Node.prototype, 'lookupNamespaceURI', function (prefix) {
        var node = this;
        // An attribute is not in the tree, so the walk starts at its element. A
        // detached attribute (`ownerElement` null) has no tree and names nothing.
        if (node !== null && typeof node === 'object' && node.nodeType === 2) {
            node = node.ownerElement;
            if (node === null || node === undefined) {
                return null;
            }
        }
        return lookupNamespaceURI(node, prefix === null || prefix === undefined ? null : String(prefix));
    });
    define(Node.prototype, 'lookupPrefix', function (namespace) {
        return lookupPrefix(this, ns(namespace));
    });
    define(Node.prototype, 'isDefaultNamespace', function (namespace) {
        return isDefaultNamespace(this, ns(namespace));
    });
})();
