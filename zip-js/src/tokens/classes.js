(function () {
    'use strict';
    var INDEX_LIMIT = 4294967295;
    var STATE = new WeakMap();
    var LISTS = new WeakMap();
    function DOMTokenList() { throw new TypeError('Illegal constructor'); }
    Object.defineProperty(DOMTokenList.prototype, Symbol.toStringTag, {
        value: 'DOMTokenList', configurable: true
    });
    function whitespace(code) {
        return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
    }
    function split(value) {
        var tokens = [];
        var start = -1;
        var i;
        function take(token) {
            if (tokens.indexOf(token) === -1) {
                tokens.push(token);
            }
        }
        for (i = 0; i < value.length; i++) {
            if (whitespace(value.charCodeAt(i))) {
                if (start >= 0) {
                    take(value.slice(start, i));
                    start = -1;
                }
            }
            else if (start < 0) {
                start = i;
            }
        }
        if (start >= 0) {
            take(value.slice(start));
        }
        return tokens;
    }
    function attribute(state) {
        var value = state.element.getAttribute(state.attribute);
        return value === null ? '' : value;
    }
    function tokensOf(state) {
        return split(attribute(state));
    }
    // The update steps: nothing to write when the attribute is absent and the
    // token set is empty; otherwise the attribute takes the serialized set.
    function update(state, tokens) {
        if (tokens.length === 0 && state.element.getAttribute(state.attribute) === null) {
            return;
        }
        state.element.setAttribute(state.attribute, tokens.join(' '));
    }
    function requireList(list) {
        var state = STATE.get(list);
        if (state === undefined) {
            throw new TypeError('Illegal invocation');
        }
        return state;
    }
    function isEmpty(value) {
        return value === '';
    }
    function hasWhitespace(value) {
        for (var i = 0; i < value.length; i++) {
            if (whitespace(value.charCodeAt(i))) {
                return true;
            }
        }
        return false;
    }
    function syntaxError() {
        return new DOMException('The token provided must not be empty.', 'SyntaxError');
    }
    function invalidCharacterError() {
        return new DOMException('The token provided contains whitespace.', 'InvalidCharacterError');
    }
    function token(argument) {
        var value = String(argument);
        if (isEmpty(value)) {
            throw syntaxError();
        }
        if (hasWhitespace(value)) {
            throw invalidCharacterError();
        }
        return value;
    }
    // `replace` validates both tokens, and every empty token reports before any
    // token with whitespace.
    function tokenPair(first, second) {
        var left = String(first);
        var right = String(second);
        if (isEmpty(left) || isEmpty(right)) {
            throw syntaxError();
        }
        if (hasWhitespace(left) || hasWhitespace(right)) {
            throw invalidCharacterError();
        }
        return [left, right];
    }
    function toUnsignedLong(value) {
        var number = Number(value);
        if (!isFinite(number) || number === 0) {
            return 0;
        }
        number = Math.trunc(number) % 4294967296;
        return number < 0 ? number + 4294967296 : number;
    }
    function isIndex(key) {
        if (typeof key !== 'string') {
            return false;
        }
        if (key === '' || String(toUnsignedLong(key)) !== key) {
            return false;
        }
        return Number(key) < INDEX_LIMIT;
    }
    function item(index) {
        var tokens = tokensOf(requireList(this));
        var position = toUnsignedLong(index);
        return position < tokens.length ? tokens[position] : null;
    }
    // `contains` does not validate the token: an empty or spaced token is
    // simply absent from the list.
    function contains(argument) {
        var tokens = tokensOf(requireList(this));
        return tokens.indexOf(String(argument)) !== -1;
    }
    function add() {
        var state = requireList(this);
        var wanted = [];
        var i;
        for (i = 0; i < arguments.length; i++) {
            wanted.push(token(arguments[i]));
        }
        var next = tokensOf(state);
        for (i = 0; i < wanted.length; i++) {
            if (next.indexOf(wanted[i]) === -1) {
                next.push(wanted[i]);
            }
        }
        update(state, next);
    }
    function remove() {
        var state = requireList(this);
        var unwanted = [];
        var i;
        for (i = 0; i < arguments.length; i++) {
            unwanted.push(token(arguments[i]));
        }
        var next = tokensOf(state).filter(function (value) {
            return unwanted.indexOf(value) === -1;
        });
        update(state, next);
    }
    function toggle(argument, force) {
        var state = requireList(this);
        var value = token(argument);
        var tokens = tokensOf(state);
        var present = tokens.indexOf(value) !== -1;
        var wanted = force === undefined ? !present : Boolean(force);
        if (wanted === present) {
            return present;
        }
        var next = tokens.slice();
        if (wanted) {
            next.push(value);
        }
        else {
            next.splice(next.indexOf(value), 1);
        }
        update(state, next);
        return wanted;
    }
    function replace(argument, replacement) {
        var state = requireList(this);
        var pair = tokenPair(argument, replacement);
        var value = pair[0];
        var other = pair[1];
        var tokens = tokensOf(state);
        var position = tokens.indexOf(value);
        if (position === -1) {
            return false;
        }
        // The token takes the place of `token` in the ordered set, and the set
        // keeps the first occurrence of each name.
        var next = [];
        for (var i = 0; i < tokens.length; i++) {
            var candidate = tokens[i] === value ? other : tokens[i];
            if (next.indexOf(candidate) === -1) {
                next.push(candidate);
            }
        }
        update(state, next);
        return true;
    }
    var HTML_LINK_TYPES = [
        'alternate', 'author', 'canonical', 'dns-prefetch', 'help', 'icon', 'license',
        'manifest', 'modulepreload', 'next', 'pingback', 'preconnect', 'prefetch',
        'preload', 'prerender', 'search', 'stylesheet'
    ];
    function supports(argument) {
        var state = requireList(this);
        var element = state.element;
        var value = String(argument).toLowerCase();
        if (state.attribute === 'rel' && element &&
            element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
            (element.localName === 'link' || element.localName === 'a' ||
                element.localName === 'area')) {
            if (element.localName === 'link') {
                return HTML_LINK_TYPES.indexOf(value) !== -1;
            }
            return value === 'noreferrer' || value === 'noopener' || value === 'opener' ||
                HTML_LINK_TYPES.indexOf(value) !== -1;
        }
        if (state.attribute === 'rel' && element &&
            (element.namespaceURI === 'http://www.w3.org/2000/svg' ||
                element.namespaceURI === 'http://www.w3.org/1998/Math/MathML') &&
            element.localName === 'a') {
            return value === 'noreferrer' || value === 'noopener' || value === 'opener';
        }
        throw new TypeError('No supported tokens.');
    }
    var methods = {
        item: item,
        contains: contains,
        add: add,
        remove: remove,
        toggle: toggle,
        replace: replace,
        supports: supports,
        toString: function () { return attribute(requireList(this)); }
    };
    Object.keys(methods).forEach(function (name) {
        Object.defineProperty(DOMTokenList.prototype, name, {
            value: methods[name], writable: true, configurable: true
        });
    });
    // An iterable interface takes `entries`, `forEach`, `keys`, `values` and
    // `@@iterator` from `Array.prototype`; the proxy supplies the indices.
    var ITERABLE = ['entries', 'forEach', 'keys', 'values'];
    ITERABLE.forEach(function (name) {
        Object.defineProperty(DOMTokenList.prototype, name, {
            value: Array.prototype[name],
            writable: true, configurable: true
        });
    });
    Object.defineProperty(DOMTokenList.prototype, Symbol.iterator, {
        value: typeof Array.prototype.values === 'function'
            ? Array.prototype.values
            : Array.prototype[Symbol.iterator],
        writable: true, configurable: true
    });
    Object.defineProperty(DOMTokenList.prototype, 'length', {
        get: function () { return tokensOf(requireList(this)).length; },
        configurable: true
    });
    Object.defineProperty(DOMTokenList.prototype, 'value', {
        get: function () { return attribute(requireList(this)); },
        set: function (given) {
            var state = requireList(this);
            state.element.setAttribute(state.attribute, String(given));
        },
        configurable: true
    });
    function createList(element, name) {
        var target = Object.create(DOMTokenList.prototype);
        function live() { return tokensOf(STATE.get(list)); }
        var list = new Proxy(target, {
            get: function (self, key, receiver) {
                if (isIndex(key)) {
                    var tokens = live();
                    return Number(key) < tokens.length ? tokens[Number(key)] : undefined;
                }
                return Reflect.get(self, key, receiver);
            },
            has: function (self, key) {
                if (isIndex(key)) {
                    return Number(key) < live().length;
                }
                return Reflect.has(self, key);
            },
            set: function (self, key, value, receiver) {
                if (isIndex(key) && Number(key) < live().length) {
                    return false;
                }
                return Reflect.set(self, key, value, receiver);
            },
            deleteProperty: function (self, key) {
                if (isIndex(key) && Number(key) < live().length) {
                    return false;
                }
                return Reflect.deleteProperty(self, key);
            },
            ownKeys: function (self) {
                var keys = [];
                var tokens = live();
                for (var i = 0; i < tokens.length; i++) {
                    keys.push(String(i));
                }
                return keys.concat(Reflect.ownKeys(self));
            },
            getOwnPropertyDescriptor: function (self, key) {
                if (isIndex(key)) {
                    var tokens = live();
                    if (Number(key) < tokens.length) {
                        return {
                            value: tokens[Number(key)],
                            writable: false, enumerable: true, configurable: true
                        };
                    }
                    return undefined;
                }
                var descriptor = Reflect.getOwnPropertyDescriptor(self, key);
                if (descriptor !== undefined) {
                    descriptor.configurable = true;
                }
                return descriptor;
            }
        });
        STATE.set(list, { element: element, attribute: name });
        return list;
    }
    // The list of one element and one attribute, made on the first read and kept
    // live afterwards.
    function listOf(element, attribute) {
        var lists = LISTS.get(element);
        if (lists === undefined) {
            lists = Object.create(null);
            LISTS.set(element, lists);
        }
        var list = lists[attribute];
        if (list === undefined) {
            list = createList(element, attribute);
            lists[attribute] = list;
        }
        return list;
    }
    function defineTokenList(name, attribute, supported, reflect) {
        Object.defineProperty(globalThis.__zipPrototypes.element, name, {
            get: function () {
                // The getter is on `Element.prototype`, so an element that the
                // interface does not cover reads `undefined` and not a list.
                if (!supported(this)) {
                    return undefined;
                }
                return listOf(this, attribute);
            },
            // An assignment is ignored, so a strict-mode write does not throw,
            // unless the attribute forwards its value to the content attribute.
            set: function (value) {
                if (reflect === true && supported(this) &&
                    typeof this.setAttribute === 'function') {
                    this.setAttribute(attribute, String(value));
                }
            },
            enumerable: true,
            configurable: true
        });
    }
    var HTML = 'http://www.w3.org/1999/xhtml';
    var SVG = 'http://www.w3.org/2000/svg';
    var MATHML = 'http://www.w3.org/1998/Math/MathML';
    function isOneOf(element, names) {
        return names.indexOf(element.localName) !== -1;
    }
    // `classList` is on every element, in every namespace.
    defineTokenList('classList', 'class', function () { return true; });
    // `relList` follows the link elements of HTML, and `a` in SVG and MathML,
    // as the HTML and SVG standards split it.
    defineTokenList('relList', 'rel', function (element) {
        if (isOneOf(element, ['a']) &&
            (element.namespaceURI === SVG || element.namespaceURI === MATHML)) {
            return true;
        }
        return element.namespaceURI === HTML &&
            isOneOf(element, ['a', 'area', 'link']);
    });
    defineTokenList('htmlFor', 'for', function (element) {
        return element.namespaceURI === HTML && isOneOf(element, ['output']);
    }, true);
    defineTokenList('sandbox', 'sandbox', function (element) {
        return element.namespaceURI === HTML && isOneOf(element, ['iframe']);
    }, true);
    defineTokenList('sizes', 'sizes', function (element) {
        return element.namespaceURI === HTML && isOneOf(element, ['link']);
    });
    // The interface object is a global of its own, though a page reaches a list
    // through `classList`.
    globalThis.DOMTokenList = DOMTokenList;
    globalThis.__zipTokenListFor = function (element, attribute) {
        return listOf(element, attribute);
    };
})();
