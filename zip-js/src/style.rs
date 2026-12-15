//! `Element.style` and `window.getComputedStyle` as a small
//! `CSSStyleDeclaration`.
//!
//! The feature-module contract is in [`super`]. The declaration is a live view
//! of the `style` attribute: every read parses the attribute text and every
//! write rewrites it through the attribute host functions, so a
//! `MutationObserver` and the cascade see the same string.
//!
//! There is no CSS value parser here. A value is stored as given, and only a
//! property name is checked against the property-name grammar. A property the
//! table does not name is not exposed as a camel-case accessor, as in a browser
//! that does not implement it; `setProperty` still accepts any valid name.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The `CSSStyleDeclaration` class and the `style` getter.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var DECLS = new WeakMap();
  var ELEMENTS = new WeakMap();
  // A computed declaration: from the proxy to its pseudo-element key, and the
  // per-element cache of `getComputedStyle` results.
  var COMPUTED = new WeakMap();
  var COMPUTED_CACHE = new WeakMap();

  var PROPERTIES = (
    'align-content align-items align-self animation background background-color ' +
    'background-image border border-bottom border-collapse border-color border-left ' +
    'border-radius border-right border-spacing border-style border-top border-width ' +
    'bottom box-shadow box-sizing caption-side clear clip color column-count ' +
    'content-visibility ' +
    'column-gap content cursor display empty-cells filter flex flex-basis ' +
    'flex-direction flex-grow flex-shrink flex-wrap float font font-family font-size ' +
    'font-style font-variant font-weight gap grid grid-area grid-column grid-row ' +
    'height justify-content left letter-spacing line-height list-style ' +
    'list-style-type margin margin-bottom margin-left margin-right margin-top ' +
    'max-height max-width min-height min-width object-fit opacity order outline ' +
    'overflow overflow-x overflow-y padding padding-bottom padding-left ' +
    'padding-right padding-top perspective pointer-events position quotes resize ' +
    'right row-gap table-layout text-align text-decoration text-indent ' +
    'text-overflow text-shadow text-transform top transform transform-origin ' +
    'transition user-select vertical-align visibility white-space width word-break ' +
    'word-spacing word-wrap z-index zoom'
  ).split(' ');

  var NAME = /^(--[a-z0-9_-]+|-?-?[a-z][a-z0-9-]*)$/;

  function isName(name) {
    return NAME.test(name);
  }

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function elementOf(target) {
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  function requireElement(node) {
    if (!node || node.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    return node;
  }

  function camelCase(name) {
    return name.replace(/-([a-z])/g, function (_match, letter) {
      return letter.toUpperCase();
    });
  }

  function dashedName(name) {
    return name.replace(/[A-Z]/g, function (letter) {
      return '-' + letter.toLowerCase();
    });
  }

  function parse(text) {
    var items = [];
    var parts = String(text).split(';');
    var index;
    for (index = 0; index < parts.length; index++) {
      var part = parts[index].trim();
      if (part === '') {
        continue;
      }
      var colon = part.indexOf(':');
      if (colon < 1) {
        continue;
      }
      var name = part.slice(0, colon).trim().toLowerCase();
      if (!isName(name)) {
        continue;
      }
      var value = part.slice(colon + 1).trim();
      var important = false;
      var bang = value.toLowerCase().lastIndexOf('!important');
      if (bang !== -1 && value.slice(bang + 10).trim() === '') {
        important = true;
        value = value.slice(0, bang).trim();
      }
      if (value === '') {
        continue;
      }
      put(items, name, value, important);
    }
    return items;
  }

  function put(items, name, value, important) {
    var index;
    for (index = 0; index < items.length; index++) {
      if (items[index].name === name) {
        items[index].value = value;
        items[index].important = important;
        return;
      }
    }
    items.push({ name: name, value: value, important: important });
  }

  function find(items, name) {
    var index;
    for (index = 0; index < items.length; index++) {
      if (items[index].name === name) {
        return index;
      }
    }
    return -1;
  }

  function serializeOne(item) {
    return item.name + ': ' + item.value + (item.important ? ' !important' : '') + ';';
  }

  function serialize(items) {
    var parts = [];
    var index;
    for (index = 0; index < items.length; index++) {
      parts.push(serializeOne(items[index]));
    }
    return parts.join(' ');
  }

  function textOf(element) {
    // Only the null-namespace `style` attribute is inline style; a namespaced
    // attribute of the same name stays out of it.
    var text = globalThis.__zipGetAttributeNS !== undefined
      ? globalThis.__zipGetAttributeNS(element, '', 'style')
      : globalThis.__zipAttributeGet(element, 'style', false);
    return text === null ? '' : text;
  }

  // A computed declaration always carries `display`, `visibility` and `color`,
  // taken from the inline style first, then from an ancestor, then from the
  // defaults of the element.
  var INLINE_TAGS = {
    span: true, a: true, em: true, strong: true, b: true, i: true, u: true,
    s: true, small: true, big: true, code: true, kbd: true, samp: true,
    var: true, cite: true, q: true, abbr: true, time: true, label: true,
    sub: true, sup: true, mark: true, bdi: true, bdo: true, br: true,
    wbr: true, img: true, input: true, select: true, textarea: true,
    button: true, output: true, meter: true, progress: true, canvas: true,
    iframe: true, object: true, embed: true, video: true, audio: true, map: true,
    font: true, tt: true, del: true, ins: true
  };
  var NO_DISPLAY_TAGS = {
    head: true, script: true, style: true, meta: true, link: true, title: true,
    template: true, base: true, param: true, source: true, track: true,
    datalist: true, area: true, noscript: true
  };

  // `hidden=until-found` keeps the box and hides its content instead.
  function hiddenUntilFound(element) {
    if (typeof element.getAttribute !== 'function') return false;
    var value = element.getAttribute('hidden');
    return value !== null && String(value).toLowerCase() === 'until-found';
  }

  function defaultDisplay(element) {
    if (typeof element.hasAttribute === 'function' && element.hasAttribute('hidden') &&
        !hiddenUntilFound(element)) {
      return 'none';
    }
    var tag = String(element.localName || '').toLowerCase();
    if (NO_DISPLAY_TAGS[tag] === true) return 'none';
    if (INLINE_TAGS[tag] === true) return 'inline';
    return 'block';
  }

  function inherited(element, name, fallback) {
    var node = element;
    for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
      if (node.nodeType !== 1) break;
      var items = parse(textOf(node));
      var position = find(items, name);
      if (position !== -1 && items[position].value !== 'inherit') {
        return items[position].value;
      }
      node = node.parentNode;
    }
    return fallback;
  }

  // The width and height of a canvas are its content attributes, parsed as
  // non-negative integers, and the computed value is that size in CSS pixels.
  // A missing attribute gives the default canvas size; an attribute that does
  // not start with digits gives zero.
  function canvasDimension(element, name, fallback) {
    var text = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
    if (text === null || text === undefined) return fallback;
    var value = String(text);
    var index = 0;
    while (index < value.length) {
      var space = value.charCodeAt(index);
      if (space === 32 || space === 9 || space === 10 || space === 12 || space === 13) {
        index++;
      } else {
        break;
      }
    }
    if (value.charAt(index) === '+') index++;
    var start = index;
    while (index < value.length) {
      var code = value.charCodeAt(index);
      if (code < 48 || code > 57) break;
      index++;
    }
    if (index === start) return 0;
    var number = Number(value.slice(start, index));
    return isFinite(number) ? number : 0;
  }

  function computedItems(element, pseudo) {
    if (pseudo !== '') return [];
    var items = parse(textOf(element));
    if (find(items, 'display') === -1) {
      put(items, 'display', defaultDisplay(element), false);
    }
    if (find(items, 'visibility') === -1) {
      put(items, 'visibility', inherited(element, 'visibility', 'visible'), false);
    }
    if (find(items, 'color') === -1) {
      put(items, 'color', inherited(element, 'color', 'rgb(0, 0, 0)'), false);
    }
    if (find(items, 'content-visibility') === -1) {
      put(items, 'content-visibility', hiddenUntilFound(element) ? 'hidden' : 'visible', false);
    }
    if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        element.localName === 'canvas') {
      if (find(items, 'width') === -1) {
        put(items, 'width', canvasDimension(element, 'width', 300) + 'px', false);
      }
      if (find(items, 'height') === -1) {
        put(items, 'height', canvasDimension(element, 'height', 150) + 'px', false);
      }
    }
    return items;
  }

  function itemsOf(target) {
    if (COMPUTED.has(target)) {
      return computedItems(elementOf(target), COMPUTED.get(target));
    }
    return parse(textOf(elementOf(target)));
  }

  function commit(target, items) {
    // A computed declaration is read-only: a write does nothing.
    if (COMPUTED.has(target)) return;
    globalThis.__zipAttributeSet(elementOf(target), 'style', serialize(items));
  }

  function CSSStyleDeclaration() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.toStringTag, {
    value: 'CSSStyleDeclaration', configurable: true
  });

  function accessor(name, get, set) {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      get: get, set: set, enumerable: true, configurable: true
    });
  }

  function method(name, value) {
    Object.defineProperty(CSSStyleDeclaration.prototype, name, {
      value: value, writable: true, enumerable: true, configurable: true
    });
  }

  accessor(
    'cssText',
    function () { return serialize(itemsOf(this)); },
    function (text) {
      elementOf(this);
      commit(this, parse(String(text)));
    }
  );
  accessor('length', function () { return itemsOf(this).length; });
  accessor('parentRule', function () { elementOf(this); return null; });

  // The standard returns the property name here, not the serialized
  // declaration, and the empty string when the index is out of range.
  method('item', function (index) {
    var items = itemsOf(this);
    var position = toUnsignedLong(index);
    return position >= items.length ? '' : items[position].name;
  });

  method('getPropertyValue', function (name) {
    var items = itemsOf(this);
    var key = String(name);
    if (/[A-Z]/.test(key)) key = dashedName(key);
    var position = find(items, key.toLowerCase());
    return position === -1 ? '' : items[position].value;
  });

  method('getPropertyPriority', function (name) {
    var items = itemsOf(this);
    var position = find(items, String(name).toLowerCase());
    return position !== -1 && items[position].important ? 'important' : '';
  });

  method('setProperty', function (name, value, priority) {
    var property = String(name).toLowerCase();
    if (!isName(property)) {
      return;
    }
    var text = value === null || value === undefined ? '' : String(value).trim();
    var items = itemsOf(this);
    var position = find(items, property);
    var wanted = priority === undefined || priority === null ? '' : String(priority);
    if (text === '') {
      if (position !== -1) {
        items.splice(position, 1);
        commit(this, items);
      }
      return;
    }
    if (wanted !== '' && wanted !== 'important') {
      return;
    }
    put(items, property, text, wanted === 'important');
    commit(this, items);
  });

  method('removeProperty', function (name) {
    var items = itemsOf(this);
    var position = find(items, String(name).toLowerCase());
    if (position === -1) {
      return '';
    }
    var value = items[position].value;
    items.splice(position, 1);
    commit(this, items);
    return value;
  });

  PROPERTIES.forEach(function (name) {
    var camel = camelCase(name);
    accessor(
      camel,
      function () {
        var items = itemsOf(this);
        var position = find(items, name);
        return position === -1 ? '' : items[position].value;
      },
      function (value) {
        var text = value === null || value === undefined ? '' : String(value).trim();
        var items = itemsOf(this);
        var position = find(items, name);
        if (text === '') {
          if (position !== -1) {
            items.splice(position, 1);
            commit(this, items);
          }
          return;
        }
        put(items, name, text, false);
        commit(this, items);
      }
    );
  });

  var handler = {
    get: function (target, key, receiver) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(receiver);
        var position = toUnsignedLong(key);
        return position >= items.length ? undefined : items[position].name;
      }
      return Reflect.get(target, key, receiver);
    },
    has: function (target, key) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        return toUnsignedLong(key) < itemsOf(target).length;
      }
      return Reflect.has(target, key);
    },
    set: function (target, key, value, receiver) {
      return Reflect.set(target, key, value, receiver);
    },
    getOwnPropertyDescriptor: function (target, key) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var items = itemsOf(target);
        var position = toUnsignedLong(key);
        if (position >= items.length) {
          return undefined;
        }
        return {
          value: items[position].name,
          writable: false, enumerable: true, configurable: true
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  };

  function declarationFor(element) {
    var existing = DECLS.get(element);
    if (existing !== undefined) {
      return existing;
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    DECLS.set(element, proxy);
    return proxy;
  }

  function computedFor(element, pseudo) {
    var key = pseudo === undefined || pseudo === null ? '' : String(pseudo);
    var cache = COMPUTED_CACHE.get(element);
    if (cache === undefined) {
      cache = Object.create(null);
      COMPUTED_CACHE.set(element, cache);
    }
    if (cache[key] !== undefined) {
      return cache[key];
    }
    var target = Object.create(CSSStyleDeclaration.prototype);
    var proxy = new Proxy(target, handler);
    ELEMENTS.set(proxy, element);
    ELEMENTS.set(target, element);
    COMPUTED.set(proxy, key);
    COMPUTED.set(target, key);
    cache[key] = proxy;
    return proxy;
  }

  function getComputedStyle(element, pseudo) {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) {
      throw new TypeError(
        "Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.");
    }
    return computedFor(element, pseudo);
  }
  Object.defineProperty(getComputedStyle, 'length', { value: 1, configurable: true });
  globalThis.getComputedStyle = getComputedStyle;

  Object.defineProperty(Element.prototype, 'style', {
    get: function () { return declarationFor(requireElement(this)); },
    // The attribute is `[PutForwards=cssText]`, so a write replaces the text
    // of the `style` attribute instead of the declaration object.
    set: function (value) {
      commit(declarationFor(requireElement(this)), parse(String(value)));
    },
    enumerable: true,
    configurable: true
  });

  globalThis.CSSStyleDeclaration = CSSStyleDeclaration;
})();
"#;

/// Installs the `CSSStyleDeclaration` class and the `style` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the styles"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the styles"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the styles"))?;
    Ok(())
}

/// Adds the style hooks to the `document` object.
///
/// The declaration hangs off `Element.prototype`, so the document needs no
/// method of its own.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
