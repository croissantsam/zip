//! The HTML element interface objects: `HTMLElement`, `HTMLSpanElement` and
//! the rest.
//!
//! The feature-module contract is in [`super`]. The classes inherit from
//! `Element.prototype`, and the `document` creators give a created element the
//! prototype of its interface.
//!
//! The interface of an element follows its namespace and its local name, not
//! its case: `createElementNS(HTML, "SPAN")` keeps the local name `SPAN` and
//! gets `HTMLUnknownElement`, while `createElement("SPAN")` lowers the name
//! first and gets `HTMLSpanElement`. An element outside the XHTML namespace
//! keeps `Element.prototype`.
//!
//! The parser builds its elements before any script runs, so a parsed element
//! keeps `Element.prototype`. Only the two creators give an interface.

use super::bindings::{node_object, set_getter, string};
use crate::ScriptError;
use v8::{Function, Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::NodeId;

mod inner_text;
mod reflect;

/// The interface objects, their tag map and the two creator wrappers.
const CLASSES: &str = r#"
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
  function rawProperty(object, name) {
    if (object === null || object === undefined) return undefined;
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
          if (built !== undefined) return built;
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

  function interfaceNamed(name, parent) {
    var constructor = illegal(name);
    constructor.prototype = Object.create(parent.prototype);
    define(constructor.prototype, 'constructor', constructor);
    Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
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
        if (value === null || typeof value !== 'object') return false;
        var own = Object.getOwnPropertyDescriptor(value, 'constructor');
        if (own !== undefined && typeof own.value === 'function' &&
            own.value.__zipRealmGlobal !== undefined &&
            own.value.__zipRealmGlobal !== globalThis) {
          return false;
        }
        if (value.nodeType !== 1 || value.namespaceURI !== HTML_NAMESPACE) return false;
        if (name === 'HTMLElement') return true;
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
    var document_ = this.contentDocument;
    if (document_ === null || document_ === undefined) return null;
    var root = document_.documentElement;
    if (root === null || root === undefined) return null;
    if (root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
        root.localName !== 'svg') return null;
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
    if (name.length === 0 || RESERVED[name] === true) return false;
    var first = name.charCodeAt(0);
    if (first < 97 || first > 122) return false;
    if (name.indexOf('-') < 0) return false;
    for (var index = 0; index < name.length; index++) {
      var code = name.codePointAt(index);
      if (code > 0xffff) index++;
      var allowed = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) ||
        code === 45 || code === 46 || code === 95 || code === 0xb7 ||
        (code >= 0xc0 && code <= 0xd6) || (code >= 0xd8 && code <= 0xf6) ||
        (code >= 0xf8 && code <= 0x37d) || (code >= 0x37f && code <= 0x1fff) ||
        (code >= 0x200c && code <= 0x200d) || (code >= 0x203f && code <= 0x2040) ||
        (code >= 0x2070 && code <= 0x218f) || (code >= 0x2c00 && code <= 0x2fef) ||
        (code >= 0x3001 && code <= 0xd7ff) || (code >= 0xf900 && code <= 0xfdcf) ||
        (code >= 0xfdf0 && code <= 0xfffd) || (code >= 0x10000 && code <= 0xeffff);
      if (!allowed) return false;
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

  function activeOf(document) {
    var element = ACTIVE.get(document);
    if (element === undefined && document !== null &&
        (typeof document === 'object' || typeof document === 'function')) {
      element = document[ACTIVE_KEY];
    }
    if (element !== undefined && element.isConnected === false) {
      ACTIVE.delete(document);
      try { document[ACTIVE_KEY] = undefined; } catch (error) {}
      focusGeneration += 1;
      return document.body;
    }
    return element === undefined ? document.body : element;
  }

  globalThis.__zipFocusGeneration = function () { return focusGeneration; };

  function fireFocusEvent(node, type, bubbles, related) {
    var event;
    if (typeof FocusEvent === 'function') {
      event = new FocusEvent(type, {
        bubbles: bubbles, composed: true,
        relatedTarget: related === undefined ? null : related
      });
    } else {
      event = new Event(type, { bubbles: bubbles, composed: true });
    }
    if (typeof globalThis.__zipTrustEvent === 'function') {
      globalThis.__zipTrustEvent(event);
    }
    node.dispatchEvent(event);
  }

  function finishValueChange(element) {
    if (!isTextControl(element)) return;
    var edited = USER_EDIT.has(element);
    var before = FOCUS_VALUE.get(element);
    USER_EDIT.delete(element);
    FOCUS_VALUE.delete(element);
    if (edited && before !== undefined && controlValue(element) !== before) {
      element.dispatchEvent(trustedEvent('change', { bubbles: true, cancelable: false }));
    }
  }

  globalThis.__zipActiveElement = activeOf;
  globalThis.__zipSetFocus = function (element, focused) {
    var document = element.ownerDocument;
    var previous = activeOf(document);
    if (focused) {
      if (previous === element) return;
      // `body` is the default and is not a focusable element, so it does not
      // get a `blur` when the first element takes the focus.
      if (previous !== null && previous !== undefined && previous !== document.body) {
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
      } catch (error) {}
      focusGeneration += 1;
      fireFocusEvent(element, 'focus', false, previous === document.body ? null : previous);
      fireFocusEvent(element, 'focusin', true, previous === document.body ? null : previous);
      // A focused element of a child browsing context also focuses its
      // browsing context container in the parent document.
      var view = document.defaultView;
      if (view !== null && view !== undefined &&
          view.frameElement !== null && view.frameElement !== undefined) {
        var parentView = view.parent;
        if (parentView !== null && parentView !== undefined &&
            typeof parentView.__zipSetFocus === 'function') {
          parentView.__zipSetFocus(view.frameElement, true);
        }
      }
      return;
    }
    if (previous !== element) return;
    ACTIVE.delete(document);
    try { document[ACTIVE_KEY] = undefined; } catch (error) {}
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
    if (isDisabledControl(this)) {
      return;
    }
    globalThis.__zipSetFocus(this, true);
  }

  function blur() {
    globalThis.__zipSetFocus(this, false);
  }

  // A parsed element keeps `Element.prototype`, so the method goes there and not
  // on `HTMLElement.prototype`, where the HTML standard puts it.
  define(Element.prototype, 'focus', focus);
  define(Element.prototype, 'blur', blur);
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
        if (LISTED_FORM[control.localName] !== true) continue;
        if (control.willValidate !== true) continue;
        if (isValidControl(control) !== true) return false;
      }
      return true;
    }
    if (LISTED_FORM[name] !== true) return true;
    if (element.willValidate !== true) return true;
    return isValidControl(element);
  }

  var previousMatches = Element.prototype.matches;
  if (typeof previousMatches === 'function') {
    define(Element.prototype, 'matches', function (selector) {
      var text = String(selector).trim();
      if (text === ':focus') {
        var document_ = this.ownerDocument;
        return document_ !== null && document_ !== undefined &&
          activeOf(document_) === this;
      }
      if (text === ':indeterminate') {
        return isInput(this) && indeterminateOf(this);
      }
      if (text === ':checked') {
        if (isInput(this)) return checkedOf(this);
        if (this.localName === 'option') return plainHas(this, 'selected');
      }
      if (text === ':valid') return selectorValid(this);
      if (text === ':invalid') return !selectorValid(this);
      if (text === ':read-only') return selectorReadOnly(this);
      if (text === ':read-write') return !selectorReadOnly(this);
      return previousMatches.apply(this, arguments);
    });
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
  var ROWS = new WeakMap();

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
    if (value === null) return 'text';
    var lowered = asciiLower(value);
    return INPUT_TYPES[lowered] === true ? lowered : 'text';
  }

  function buttonTypeOf(element) {
    var value = plainGet(element, 'type');
    if (value === null) return 'submit';
    var lowered = asciiLower(value);
    if (lowered === 'reset' || lowered === 'button') return lowered;
    return 'submit';
  }

  function checkedOf(element) {
    var stored = CHECKED.get(element);
    if (stored !== undefined) return stored === true;
    return plainHas(element, 'checked');
  }

  // An element is rendered when it is in the document, also inside a shadow
  // tree whose host is in the document.
  function rendered(element) {
    if (element.isConnected === true) return true;
    var node = element;
    while (node.parentNode !== null && node.parentNode !== undefined) {
      node = node.parentNode;
    }
    var host = node.host;
    return host !== null && host !== undefined && host.isConnected === true;
  }

  function treeRoot(node) {
    var current = node;
    while (true) {
      var parent = current.parentNode;
      if (parent === null || parent === undefined) return current;
      current = parent;
    }
  }
  function nearestAncestorForm(element) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (rawProperty(node, 'localName') === 'form') return node;
      node = node.parentNode;
    }
    return null;
  }
  // The form a listed form element belongs to: the `form` attribute names a
  // form by id in the root of the element, and an ancestor `form` is the
  // default. A move changes the answer, so the getter reads the tree each time.
  function formOwner(element) {
    var id = plainGet(element, 'form');
    if (id === '') return null;
    if (id !== null) {
      if (element.isConnected === true) {
        var document = element.ownerDocument;
        var root = element.getRootNode === undefined ? document : element.getRootNode();
        if (root === null || root === undefined) return null;
        var named = elementById(root, id);
        if (named !== null && rawProperty(named, 'localName') === 'form') return named;
        return null;
      }
    } else {
      var parserForm = PARSER_FORMS.get(element);
      if (parserForm !== undefined && treeRoot(parserForm) === treeRoot(element)) {
        return parserForm;
      }
    }
    return nearestAncestorForm(element);
  }
  globalThis.__zipUserInputValue = function (element, raw) {
    if (element === null || typeof element !== 'object') return;
    var text = String(raw);
    if (inputType(element) === 'number' && isValidFloat(text) === false) {
      if (/^[+-]?\d+\.$/.test(text) && isValidFloat(text.slice(0, -1))) {
        storeValue(element, text.slice(0, -1));
      } else {
        BAD_INPUT.add(element);
        VALUES.set(element, '');
      }
    } else {
      storeValue(element, raw);
    }
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
  };
  globalThis.__zipFormOwnerFor = function (element) {
    if (element === null || typeof element !== 'object') return null;
    return formOwner(element);
  };
  globalThis.__zipParserAssociate = function (control, form) {
    if (control === null || typeof control !== 'object') return;
    if (form === null || typeof form !== 'object') return;
    PARSER_FORMS.set(control, form);
  };

  // `getElementById` also matches a namespaced `id` attribute; the `form`
  // attribute only names a form through a null-namespace id.
  function elementById(root, id) {
    if (root === null || root === undefined) return null;
    if (root.nodeType === 1 && plainGet(root, 'id') === id) return root;
    if (typeof root.querySelectorAll !== 'function') return null;
    var all = root.querySelectorAll('*');
    for (var index = 0; index < all.length; index += 1) {
      if (plainGet(all[index], 'id') === id) return all[index];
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
    var root = element.getRootNode === undefined ? document : element.getRootNode();
    if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
      root = document;
    }
    var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('input') : [];
    var owner = formOwner(element);
    for (var index = 0; index < all.length; index += 1) {
      var other = all[index];
      if (other === element) continue;
      if (inputType(other) !== 'radio') continue;
      if (plainGet(other, 'name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      group.push(other);
    }
    return group;
  }

  function uncheckRadioGroup(element) {
    if (inputType(element) !== 'radio') return;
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
    if (!on || keepGroup === true || inputType(element) !== 'radio') return;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index += 1) {
      CHECKED.set(group[index], false);
    }
  }

  function checkable(element) {
    if (element.localName !== 'input') return false;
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
      var root = label.getRootNode === undefined ? document : label.getRootNode();
      var named = root === null || root === undefined || root.getElementById === undefined
        ? null : root.getElementById(id);
      if (named !== null && named !== undefined && LABELABLE[named.localName] === true) {
        return named;
      }
      return null;
    }
    if (typeof label.querySelectorAll !== 'function') return null;
    var found = label.querySelectorAll(
      'button, input, meter, output, progress, select, textarea');
    return found.length > 0 ? found[0] : null;
  }

  getter(Element.prototype, 'list', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName !== 'input') return undefined;
    var id = plainGet(this, 'list');
    if (id === null) return null;
    var root = this.getRootNode === undefined ? this.ownerDocument : this.getRootNode();
    if (root === null || root === undefined) return null;
    var found = elementById(root, String(id));
    return found !== null && found !== undefined && found.localName === 'datalist' ? found : null;
  });
  getter(Element.prototype, 'labels', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LABELABLE[this.localName] !== true) return null;
    if (this.localName === 'input' && inputType(this) === 'hidden') return null;
    var element = this;
    function collect() {
      var found = [];
      var root = element.getRootNode === undefined ? element.ownerDocument : element.getRootNode();
      if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
        return found;
      }
      var all = root.querySelectorAll('label');
      for (var index = 0; index < all.length; index++) {
        if (labeledControl(all[index]) === element) found.push(all[index]);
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
    if (plainHas(element, 'open')) element.removeAttribute('open');
    else element.setAttribute('open', '');
    element.dispatchEvent(new (globalThis.__zipEventClass || globalThis.Event)('toggle', {
      bubbles: false, cancelable: false
    }));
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
  function followsLink(element) {
    if (element.localName !== 'a' && element.localName !== 'area') return false;
    return linkHref(element) !== null;
  }

  // The `href` of a link. The attribute is the usual source. A script can leave
  // an own `href` property on an element of another namespace, and that value
  // counts too; an empty one names no link.
  function linkHref(element) {
    var value = plainGet(element, 'href');
    if (value !== null) return String(value);
    if (typeof element.href === 'string') {
      return element.href === '' ? null : element.href;
    }
    return null;
  }

  // `href` of a link is its attribute resolved against the base URL of the
  // document (HTML standard). A parsed element keeps `Element.prototype`, so the
  // accessors live there and check the tag, as `form` and `checked` do.
  var SVG_HREF = new WeakMap();
  function svgHrefObject(element) {
    var existing = SVG_HREF.get(element);
    if (existing !== undefined) return existing;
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
    if (this.localName !== 'a' && this.localName !== 'area') return undefined;
    if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
      return svgHrefObject(this);
    }
    var value = plainGet(this, 'href');
    if (value === null) return '';
    var text = String(value);
    var base = formBase(this);
    if (base.length === 0) return text;
    try {
      if (typeof URL === 'function') return new URL(text, base).href;
    } catch (error) {
      // A value that does not parse reads back as it is written.
    }
    return text;
  });
  setter(Element.prototype, 'href', function (value) {
    if (this.localName !== 'a' && this.localName !== 'area') return;
    this.setAttribute('href', String(value));
  });

  // The engine does not navigate, so a link with a fragment only changes the
  // hash of the realm, and `hashchange` follows as a task. The host gives the
  // page its `location` object; the hash is the part that changes here.
  var HASH = '';

  function documentURL() {
    var page = globalThis.document;
    if (page === null || page === undefined) return '';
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
    if (location !== null && typeof location.hash === 'string') return location.hash;
    return HASH;
  }

  function setHash(value) {
    var text = value === null || value === undefined ? '' : String(value);
    if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
    if (text === '#') text = '';
    if (text === currentHash()) return;
    var oldURL = baseURL() + currentHash();
    var location = locationObject();
    if (location !== null) {
      try {
        location.hash = text;
      } catch (error) {
        HASH = text;
      }
    } else {
      HASH = text;
    }
    var newURL = baseURL() + currentHash();
    if (typeof globalThis.setTimeout !== 'function') return;
    globalThis.setTimeout(function () {
      var event = new (globalThis.__zipEventClass || globalThis.Event)('hashchange', {
        bubbles: false, cancelable: false
      });
      Object.defineProperty(event, 'oldURL', {value: oldURL, configurable: true});
      Object.defineProperty(event, 'newURL', {value: newURL, configurable: true});
      globalThis.dispatchEvent(event);
    }, 0);
  }

  // The activation of a link: a `javascript:` URL runs as a script, and any
  // other URL sends a navigate event to the window that owns the link or to
  // the frame its `target` names.
  function followLink(element) {
    var href = linkHref(element);
    if (href === null) return;
    var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
    if (text.slice(0, 11).toLowerCase() === 'javascript:') {
      var source = text.slice(11);
      try {
        source = decodeURIComponent(source);
      } catch (error) {}
      (0, eval)(source);
      return;
    }
    var resolved = null;
    try {
      resolved = new URL(text, baseURL());
    } catch (error) {
      return;
    }
    var target = resolved.href;
    if (target.indexOf('#') < 0 && text.length > 0 &&
        text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
      target = target + '#';
    }
    var download = null;
    var targetName = '';
    if (typeof element.getAttribute === 'function') {
      var downloadValue = element.getAttribute('download');
      if (downloadValue !== null) download = String(downloadValue);
      var targetValue = element.getAttribute('target');
      if (targetValue !== null) targetName = String(targetValue);
    }
    var sourceElement = element;
    try {
      var root = typeof element.getRootNode === 'function' ? element.getRootNode() : null;
      if (root !== null && root !== undefined && root.host !== undefined &&
          root.host !== null) {
        sourceElement = root.host;
      }
    } catch (error) {}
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
    } catch (error) {}
    var userInitiated = globalThis.__zipUserInitiatedClick === true;
    if (targetName === '_blank') {
      if (typeof globalThis.open === 'function') {
        globalThis.open(target, '_blank');
      }
      return;
    }
    var navigationWindow = globalThis;
    if (targetName === '_top' && globalThis.top) {
      navigationWindow = globalThis.top;
    } else if (targetName === '_parent' && globalThis.parent) {
      navigationWindow = globalThis.parent;
    } else if (targetName !== '' && targetName !== '_self') {
      var document_ = globalThis.document;
      if (document_ !== null && document_ !== undefined &&
          typeof document_.querySelectorAll === 'function') {
        var frames = document_.querySelectorAll('iframe,frame');
        for (var index = 0; index < frames.length; index++) {
          var frame = frames[index];
          var name = typeof frame.getAttribute === 'function'
            ? frame.getAttribute('name') : null;
          if (name !== null && String(name) === targetName &&
              frame.contentWindow !== null && frame.contentWindow !== undefined) {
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
        downloadRequest: download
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
        downloadRequest: download
      });
      return;
    }
    var hashIndex = text.indexOf('#');
    if (hashIndex >= 0) {
      setHash(text.slice(hashIndex));
    }
  }

  function hasActivation(element) {
    return checkable(element) || submitButton(element) || resetButton(element) ||
      toggles(element) || forwardsToControl(element) || followsLink(element);
  }

  function forwardsToControl(element) {
    return element.localName === 'label' && labeledControl(element) !== null;
  }

  // The target itself, and its ancestors only when the event bubbles.
  function activationTarget(path, bubbles) {
    for (var index = 0; index < path.length; index += 1) {
      if (index > 0 && bubbles !== true) break;
      var node = path[index];
      if (node === null || typeof node !== 'object') continue;
      if (typeof node.localName !== 'string') continue;
      if (hasActivation(node)) return node;
    }
    return null;
  }

  function fire(target, type, bubbles, cancelable) {
    target.dispatchEvent(trustedEvent(type, {
      bubbles: bubbles, cancelable: cancelable
    }));
  }

  globalThis.__zipClickSetup = function (path, bubbles, event) {
    if (typeof globalThis.MouseEvent !== 'function') return null;
    if (!(event instanceof globalThis.MouseEvent)) return null;
    var target = activationTarget(path, bubbles);
    if (target === null) return null;
    if (!checkable(target)) {
      var kind = 'none';
      if (followsLink(target)) kind = 'follow';
      else if (submitButton(target)) kind = 'submit';
      else if (resetButton(target)) kind = 'reset';
      else if (toggles(target)) kind = 'toggle';
      else if (forwardsToControl(target)) {
        // A click on interactive content inside the label does nothing.
        kind = interactiveContent(path[0]) && path[0] !== target ? 'none' : 'label';
      }
      return { target: target, kind: kind, before: false };
    }
    if (event.defaultPrevented) return { target: target, kind: 'none', before: false };
    var before = checkedOf(target);
    var kind = inputType(target);
    var beforeIndeterminate = kind === 'checkbox' ? indeterminateOf(target) : false;
    var previousChecked = null;
    if (kind === 'radio') {
      var group = radioGroup(target);
      for (var index = 0; index < group.length; index += 1) {
        if (checkedOf(group[index]) && previousChecked === null) previousChecked = group[index];
        CHECKED.set(group[index], false);
      }
    }
    setChecked(target, true, kind === 'checkbox');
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
    if (token === null || token === undefined) return;
    var target = token.target;
    if (token.kind === 'checkable') {
      if (canceled) {
        setChecked(target, token.before, true);
        if (inputType(target) === 'checkbox') {
          INDETERMINATE_DIRTY.add(target);
          INDETERMINATE.set(target, token.beforeIndeterminate === true);
        } else if (token.previousChecked !== null && token.previousChecked !== undefined &&
                   token.previousChecked !== target) {
          setChecked(token.previousChecked, true, true);
        }
        return;
      }
      if (inputType(target) === 'checkbox' && token.before === true) {
        setChecked(target, false);
      } else {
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
      if (!canceled) followLink(target);
      return;
    }
    if (token.kind === 'reset') {
      if (canceled || target.disabled === true) return;
      var owner = formOwner(target);
      if (owner === null || owner.isConnected !== true) return;
      var event = trustedEvent('reset', {bubbles: true, cancelable: true});
      if (owner.dispatchEvent(event)) resetControls(owner);
      return;
    }
    if (token.kind === 'toggle') {
      if (!canceled) toggleDetails(target);
      return;
    }
    if (token.kind === 'label') {
      if (canceled) return;
      var control = labeledControl(target);
      if (control !== null && control !== undefined && typeof control.click === 'function') {
        control.click();
      }
      return;
    }
    if (token.kind !== 'submit' || canceled) return;
    if (target.disabled === true) return;
    submitFormFrom(formOwner(target), target, true);
  };

  // `hidden` reflects the `hidden` attribute: `until-found` in any ASCII case
  // is that string, another value is true, and an absent attribute is false.
  getter(Element.prototype, 'hidden', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var value = plainGet(this, 'hidden');
    if (value === null) return false;
    if (asciiLower(value) === 'until-found') return 'until-found';
    return true;
  });
  setter(Element.prototype, 'hidden', function (value) {
    if (this === null || typeof this !== 'object') return;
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
    if (value) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  });

  getter(HTMLElement.prototype, 'disabled', function () {
    return plainHas(this, 'disabled');
  });
  setter(HTMLElement.prototype, 'disabled', function (value) {
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });

  // A parsed element keeps `Element.prototype` and not the prototype of its
  // interface, so these properties live there and check the tag, as `form`
  // does. An element a creator made inherits them through its interface, so
  // one install serves both kinds.
  getter(Element.prototype, 'checked', function () {
    if (this.localName !== 'input') return undefined;
    return checkedOf(this);
  });
  setter(Element.prototype, 'checked', function (value) {
    if (this.localName !== 'input') return;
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
    if (arguments.length > 1) option.setAttribute('value', String(value));
    if (arguments.length > 2 && defaultSelected) option.setAttribute('selected', '');
    if (arguments.length > 3 && selected) option.setAttribute('selected', '');
    return option;
  }
  if (globalThis.HTMLOptionElement !== undefined) {
    Option.prototype = globalThis.HTMLOptionElement.prototype;
  }
  Object.defineProperty(Option, 'length', { value: 0, configurable: true });
  globalThis.Option = Option;

  define(Element.prototype, 'add', function add(element, before) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      throw new TypeError('Illegal invocation');
    }
    if (element === null || typeof element !== 'object') {
      throw new TypeError('The element is not a node');
    }
    var reference = null;
    if (before !== undefined && before !== null) {
      if (typeof before === 'number') {
        var options = this.querySelectorAll('option');
        reference = before >= 0 && before < options.length ? options[before] : null;
      } else {
        reference = before;
      }
    }
    this.insertBefore(element, reference);
  });

  getter(Element.prototype, 'type', function () {
    if (this.localName === 'input') return inputType(this);
    if (this.localName === 'button') return buttonTypeOf(this);
    if (this.localName === 'textarea') return 'textarea';
    if (this.localName === 'select') {
      return plainHas(this, 'multiple') ? 'select-multiple' : 'select-one';
    }
    return undefined;
  });
  setter(Element.prototype, 'type', function (value) {
    if (this.localName !== 'input' && this.localName !== 'button') return;
    if (this.localName === 'button') {
      this.setAttribute('type', String(value));
      return;
    }
    var before = inputType(this);
    var wasSelectable = NON_SELECTABLE[before] !== true;
    this.setAttribute('type', String(value));
    var after = inputType(this);
    if (before === after) return;
    if (after === 'file') {
      VALUES.delete(this);
      FILES.delete(this);
      SELECTIONS.delete(this);
    } else {
      if (before === 'file') {
        VALUES.delete(this);
        FILES.delete(this);
      } else if (VALUES.has(this)) {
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
      } else {
        SELECTIONS.delete(this);
      }
    }
  });
  // `disabled` belongs to several form controls. A parsed element keeps
  // `Element.prototype`, so the accessor also lives there, guarded by the tag.
  var DISABLEABLE = {
    button: true, fieldset: true, input: true, optgroup: true, option: true,
    select: true, textarea: true
  };
  getter(Element.prototype, 'disabled', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (DISABLEABLE[this.localName] !== true) return undefined;
    return plainHas(this, 'disabled');
  });
  setter(Element.prototype, 'disabled', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (DISABLEABLE[this.localName] !== true) return;
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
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
      if (lowered === 'true') return true;
      if (lowered === 'false') return false;
    }
    if (this.localName === 'img') return true;
    if (this.localName === 'a' && plainHas(this, 'href')) return true;
    return false;
  });
  setter(Element.prototype, 'draggable', function (value) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    this.setAttribute('draggable', value ? 'true' : 'false');
  });
  getter(Element.prototype, 'open', function () {
    if (this.localName !== 'details') return undefined;
    return plainHas(this, 'open');
  });
  setter(Element.prototype, 'open', function (value) {
    if (this.localName !== 'details') return;
    if (value) this.setAttribute('open', '');
    else this.removeAttribute('open');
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
    if (form.noValidate === true) return false;
    if (submitter !== null && submitter !== undefined &&
        submitter.formNoValidate === true) return false;
    return true;
  }

  function submitFormFrom(form, submitter, trusted) {
    if (form === null || form === undefined || form.isConnected !== true) return;
    if (SUBMITTING.has(form)) return;
    SUBMITTING.add(form);
    try {
      if (formValidates(form, submitter) && checkElementValidity(form) !== true) {
        return;
      }
      var event = trusted
        ? trustedEvent('submit', {bubbles: true, cancelable: true, composed: true})
        : new Event('submit', {bubbles: true, cancelable: true, composed: true});
      Object.defineProperty(event, 'submitter', {
        value: submitter !== null && submitter !== undefined && typeof submitter === 'object'
          ? submitter : null,
        enumerable: true, configurable: true
      });
      if (form.dispatchEvent(event)) {
        globalThis.__zipFormSubmit(form, submitter === null || submitter === undefined ? null : submitter);
      }
    } finally {
      SUBMITTING.delete(form);
    }
  }

  var requestSubmit = function (submitter) {
    if (this.localName !== 'form') {
      throw new TypeError('Illegal invocation');
    }
    if (submitter !== null && submitter !== undefined) {
      if (submitButton(submitter) !== true) {
        throw new TypeError(
          "Failed to execute 'requestSubmit': the submitter is not a submit button");
      }
      if (formOwner(submitter) !== this) {
        throw new DOMException(
          'The submitter is not owned by the form', 'NotFoundError');
      }
    }
    submitFormFrom(this, submitter === null || submitter === undefined ? null : submitter, false);
  };
  Object.defineProperty(requestSubmit, 'length', {value: 0, configurable: true});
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
      if (formOwner(control) !== form) continue;
      if (control.localName === 'select') {
        recordSelectDefaults(control);
        var options = control.querySelectorAll('option');
        var any = false;
        for (var option = 0; option < options.length; option++) {
          var selected = SELECT_DEFAULTS.get(options[option]) === true;
          if (selected) {
            options[option].setAttribute('selected', '');
            any = true;
          } else {
            options[option].removeAttribute('selected');
          }
        }
        // A drop-down list with nothing selected selects its first option.
        if (any === false && control.multiple !== true && options.length > 0) {
          options[0].setAttribute('selected', '');
        }
        continue;
      }
      if (control.localName === 'output') {
        control.textContent = control.defaultValue;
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
    var event = trustedEvent('reset', {bubbles: true, cancelable: true});
    if (this.dispatchEvent(event)) resetControls(this);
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
      if (control === null || control === undefined) return null;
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
        if (node.localName === 'select') return formOwner(node);
        node = node.parentNode;
      }
      return null;
    }
    if (LISTED_FORM[this.localName] !== true) return undefined;
    return formOwner(this);
  });
  getter(Element.prototype, 'control', function () {
    if (this.localName !== 'label') return undefined;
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
    if (typeof base === 'string' && base.length > 0) return base;
    var document = form.ownerDocument;
    if (document) {
      var own = document.baseURI;
      if (typeof own === 'string' && own.length > 0) return own;
      if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
    }
    var location = globalThis.location;
    if (location && typeof location.href === 'string') return location.href;
    return '';
  }

  function formDocumentUrl(form) {
    var document = form.ownerDocument;
    if (document) {
      if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
    }
    return formBase(form);
  }

  function formAbsolute(form, value) {
    var base = formBase(form);
    if (base.length === 0) return value;
    try {
      if (typeof URL === 'function') return new URL(value, base).href;
    } catch (error) {}
    return value;
  }

  function formProperty(name, read, write) {
    getter(Element.prototype, name, function () {
      if (this.localName !== 'form') return undefined;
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
    if (value === null) return 'application/x-www-form-urlencoded';
    var lower = value.toLowerCase();
    if (lower === 'multipart/form-data' || lower === 'text/plain') return lower;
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
    if (value === null || value === '') return formDocumentUrl(form);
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
    if (!formActionControl(this)) return undefined;
    var value = formAttribute(this, 'formaction');
    if (value === null || value === '') return formDocumentUrl(this);
    return formAbsolute(this, value);
  });
  setter(Element.prototype, 'formAction', function (value) {
    if (!formActionControl(this)) return;
    this.setAttribute('formaction', String(value));
  });

  formProperty('method', function (form) {
    var value = formAttribute(form, 'method');
    if (value === null) return 'get';
    var lower = value.toLowerCase();
    if (lower === 'post' || lower === 'dialog') return lower;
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
  for (var autocompleteIndex = 0; autocompleteIndex < AUTOCOMPLETE_WORDS.length;
       autocompleteIndex += 1) {
    AUTOCOMPLETE_TOKENS[AUTOCOMPLETE_WORDS[autocompleteIndex]] = true;
  }
  function autocompleteOf(element) {
    var tag = element.localName;
    if (tag === 'input' && inputType(element) === 'hidden') return '';
    var raw = plainGet(element, 'autocomplete');
    if (raw === null) return tag === 'form' ? 'on' : '';
    var parts = String(raw).toLowerCase().split(/[\t\n\f\r ]+/);
    var tokens = [];
    for (var index = 0; index < parts.length; index += 1) {
      if (parts[index] !== '') tokens.push(parts[index]);
    }
    if (tokens.length === 0) return '';
    for (var at = 0; at < tokens.length; at += 1) {
      var token = tokens[at];
      if (token === 'on' || token === 'off') {
        if (tokens.length === 1) continue;
        return tag === 'form' ? 'on' : '';
      }
      if (token.slice(0, 8) === 'section-' && token.length > 8) continue;
      if (AUTOCOMPLETE_TOKENS[token] === true) continue;
      return tag === 'form' ? 'on' : '';
    }
    return tokens.join(' ');
  }
  getter(Element.prototype, 'autocomplete', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var tag = this.localName;
    if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
      return undefined;
    }
    return autocompleteOf(this);
  });
  setter(Element.prototype, 'autocomplete', function (value) {
    if (this === null || typeof this !== 'object') return;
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
    if (items === undefined) throw new TypeError('Illegal invocation');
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
      for (var index = 0; index < files.length; index += 1) items.push(files[index]);
    }
    var target = Object.create(FileList.prototype);
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') return items.length;
        if (key === 'item') return FileList.prototype.item;
        if (key === Symbol.iterator) return FileList.prototype[Symbol.iterator];
        if (fileListIndex(key)) {
          var at = Number(key);
          return at < items.length ? items[at] : undefined;
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item' || key === Symbol.iterator) return true;
        if (fileListIndex(key)) return Number(key) < items.length;
        return Reflect.has(object, key);
      },
      ownKeys: function (object) {
        var keys = [];
        for (var index = 0; index < items.length; index += 1) keys.push(String(index));
        var extra = Reflect.ownKeys(object);
        for (var at = 0; at < extra.length; at += 1) {
          if (keys.indexOf(extra[at]) === -1) keys.push(extra[at]);
        }
        return keys;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (fileListIndex(key)) {
          var at = Number(key);
          if (at >= items.length) return undefined;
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
    if (children === undefined || children === null) return text;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child !== null && child !== undefined &&
          (child.nodeType === 3 || child.nodeType === 4)) {
        text += String(child.data);
      }
    }
    return text;
  }

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  function daysInMonth(year, month) {
    if (month === 2) return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].indexOf(month) >= 0 ? 30 : 31;
  }

  function parseDateString(text) {
    var match = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12) return null;
    if (day < 1 || day > daysInMonth(year, month)) return null;
    return { year: year, month: month, day: day };
  }

  function parseMonthString(text) {
    var match = /^(\d{4,})-(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    if (year < 1 || month < 1 || month > 12) return null;
    return { year: year, month: month };
  }

  function weeksInYear(year) {
    var januaryFirst = new Date(Date.UTC(year, 0, 1)).getUTCDay();
    if (januaryFirst === 4 || (januaryFirst === 3 && isLeapYear(year))) return 53;
    return 52;
  }

  function parseWeekString(text) {
    var match = /^(\d{4,})-W(\d\d)$/.exec(text);
    if (match === null) return null;
    var year = Number(match[1]);
    var week = Number(match[2]);
    if (year < 1 || week < 1 || week > weeksInYear(year)) return null;
    return { year: year, week: week };
  }

  function parseTimeString(text) {
    var match = /^(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(text);
    if (match === null) return null;
    var hour = Number(match[1]);
    var minute = Number(match[2]);
    var second = match[3] === undefined ? 0 : Number(match[3]);
    if (hour > 23 || minute > 59 || second > 59) return null;
    var fraction = match[4] === undefined ? 0 : Number((match[4] + '00').slice(0, 3));
    return { hour: hour, minute: minute, second: second, millisecond: fraction };
  }

  function dateTimeSeparator(text) {
    var index = text.indexOf('T');
    if (index < 0) index = text.indexOf(' ');
    return index;
  }

  function parseDateTimeString(text) {
    var index = dateTimeSeparator(text);
    if (index <= 0 || index === text.length - 1) return null;
    var date = parseDateString(text.slice(0, index));
    if (date === null) return null;
    var time = parseTimeString(text.slice(index + 1));
    if (time === null) return null;
    return { date: date, time: time };
  }

  function isValidFloat(text) {
    if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) === false) return false;
    return Number.isFinite(Number(text));
  }

  function rangeBounds(element) {
    var minText = plainGet(element, 'min');
    var maxText = plainGet(element, 'max');
    var min = minText !== null && isValidFloat(String(minText)) ? Number(minText) : 0;
    var max = maxText !== null && isValidFloat(String(maxText)) ? Number(maxText) : 100;
    if (max < min) max = min;
    return { min: min, max: max };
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
        } else if (isValidFloat(String(stepText)) && Number(stepText) > 0) {
          step = Number(stepText);
        }
      }
      var value = isValidFloat(text) ? Number(text)
        : bounds.min + (bounds.max - bounds.min) / 2;
      if (value < bounds.min) value = bounds.min;
      if (value > bounds.max) value = bounds.max;
      if (step > 0) {
        var lower = Math.floor((value - bounds.min) / step);
        var lowerValue = bounds.min + lower * step;
        var upperValue = lowerValue + step;
        var lowerDiff = Math.abs(value - lowerValue);
        var upperDiff = Math.abs(upperValue - value);
        if (upperValue <= bounds.max &&
            (upperDiff < lowerDiff || (upperDiff === lowerDiff && lowerDiff !== 0))) {
          value = upperValue;
        } else {
          value = lowerValue;
        }
      }
      return String(Number(value.toFixed(10)));
    }
    if (kind === 'color') {
      var color = text.toLowerCase();
      return /^#[0-9a-f]{6}$/.test(color) ? color : '#000000';
    }
    if (kind === 'time') return parseTimeString(text) === null ? '' : text;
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
    if (isTextarea(element)) return childTextContent(element);
    var attribute = plainGet(element, 'value');
    return attribute === null ? '' : String(attribute);
  }

  function controlValue(element) {
    if (isTextarea(element)) {
      var stored = VALUES.get(element);
      if (stored === undefined) return normalizeNewlines(childTextContent(element));
      return stored;
    }
    var kind = inputType(element);
    if (kind === 'file') return '';
    var value = VALUES.get(element);
    if (value === undefined) {
      var attribute = plainGet(element, 'value');
      if (attribute === null) {
        value = (kind === 'checkbox' || kind === 'radio') ? 'on' : '';
      } else {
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
    if (isTextarea(element)) return true;
    if (!isInput(element)) return false;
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
    if (number < 0) number += 4294967296;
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
        throw new DOMException(
          'The input element accepts a filename, which may only be programmatically set to the empty string',
          'InvalidStateError');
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
    return new DOMException(
      'The input element type does not support selection', 'InvalidStateError');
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
    if (before.start === after.start && before.end === after.end &&
        before.direction === after.direction) {
      return;
    }
    if (SELECT_PENDING.get(element) === true) return;
    SELECT_PENDING.set(element, true);
    if (typeof globalThis.setTimeout !== 'function') return;
    globalThis.setTimeout(function () {
      SELECT_PENDING.set(element, false);
      var current = selectionOf(element);
      var key = selectionKey(current);
      if (SELECT_NOTIFIED.get(element) === key) return;
      SELECT_NOTIFIED.set(element, key);
      element.dispatchEvent(trustedEvent('select', { bubbles: true, cancelable: false }));
    }, 0);
  }

  // A parsed element keeps `Element.prototype` and not the prototype of its
  // interface, so the accessors of a form control live there and check the tag.
  function optionValue(option) {
    var value = plainGet(option, 'value');
    if (value !== null) return String(value);
    var text = option.textContent;
    return text === null || text === undefined ? '' : String(text);
  }

  function selectValue(select) {
    var options = select.querySelectorAll('option');
    for (var index = 0; index < options.length; index++) {
      if (plainHas(options[index], 'selected')) return optionValue(options[index]);
    }
    return options.length > 0 ? optionValue(options[0]) : '';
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
      if (matched === null && optionValue(options[index]) === text) {
        matched = options[index];
        options[index].setAttribute('selected', '');
      } else {
        options[index].removeAttribute('selected');
      }
    }
  }

  getter(Element.prototype, 'value', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (isTextControl(this)) return controlValue(this);
    if (this.localName === 'select') return selectValue(this);
    if (this.localName === 'option') return optionValue(this);
    if (this.localName === 'output') return outputText(this);
    return undefined;
  });
  setter(Element.prototype, 'value', function (value) {
    if (this === null || typeof this !== 'object') return;
        var text = value === null ? '' : String(value);
    if (isTextControl(this)) storeValue(this, text);
    else if (this.localName === 'select') setSelectValue(this, text);
    else if (this.localName === 'option') this.setAttribute('value', text);
    else if (this.localName === 'output') this.textContent = text;
  });
  getter(Element.prototype, 'options', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return undefined;
    }
    return this.querySelectorAll('option');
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
  getter(Element.prototype, 'rows', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var tag = this.localName;
    if (tag !== 'table' && tag !== 'thead' && tag !== 'tbody' &&
        tag !== 'tfoot' && tag !== 'tr') {
      return undefined;
    }
    var rows = ROWS.get(this);
    if (rows === undefined) {
      rows = [];
      ROWS.set(this, rows);
    }
    // The collection is live: each read refills the same array so its identity
    // stays stable while its items follow the tree.
    rows.length = 0;
    if (tag === 'table') {
      var found = this.querySelectorAll('tr');
      for (var foundIndex = 0; foundIndex < found.length; foundIndex++) {
        rows.push(found[foundIndex]);
      }
    } else {
      var children = this.children;
      for (var index = 0; index < children.length; index++) {
        if (children[index].localName === 'tr') rows.push(children[index]);
      }
    }
    return rows;
  });
  getter(Element.prototype, 'cells', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'tr') {
      return undefined;
    }
    var cells = [];
    var children = this.children;
    for (var index = 0; index < children.length; index++) {
      var name = children[index].localName;
      if (name === 'td' || name === 'th') cells.push(children[index]);
    }
    return cells;
  });
  getter(Element.prototype, 'selected', function () {
    if (this.localName !== 'option') return undefined;
    return plainHas(this, 'selected');
  });
  setter(Element.prototype, 'selected', function (value) {
    if (this.localName !== 'option') return;
    if (SELECT_DEFAULTS.has(this) === false) {
      SELECT_DEFAULTS.set(this, plainHas(this, 'selected'));
    }
    if (value) this.setAttribute('selected', '');
    else this.removeAttribute('selected');
  });
  getter(Element.prototype, 'defaultSelected', function () {
    if (this.localName !== 'option') return undefined;
    return plainHas(this, 'selected');
  });
  setter(Element.prototype, 'defaultSelected', function (value) {
    if (this.localName !== 'option') return;
    if (value) this.setAttribute('selected', '');
    else this.removeAttribute('selected');
  });
  getter(Element.prototype, 'defaultChecked', function () {
    if (this.localName !== 'input') return undefined;
    return plainHas(this, 'checked');
  });
  setter(Element.prototype, 'defaultChecked', function (value) {
    if (this.localName !== 'input') return;
    if (value) this.setAttribute('checked', '');
    else this.removeAttribute('checked');
  });
  function indeterminateOf(element) {
    if (INDETERMINATE_DIRTY.has(element)) return INDETERMINATE.get(element) === true;
    return inputType(element) === 'checkbox' && plainHas(element, 'defaultindeterminate');
  }
  getter(Element.prototype, 'indeterminate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    return indeterminateOf(this);
  });
  setter(Element.prototype, 'indeterminate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    INDETERMINATE_DIRTY.add(this);
    INDETERMINATE.set(this, Boolean(value));
  });
  getter(Element.prototype, 'defaultIndeterminate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    return plainHas(this, 'defaultindeterminate');
  });
  setter(Element.prototype, 'defaultIndeterminate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    if (value) this.setAttribute('defaultindeterminate', '');
    else this.removeAttribute('defaultindeterminate');
  });
  getter(Element.prototype, 'selectedIndex', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return undefined;
    }
    var options = this.querySelectorAll('option');
    for (var index = 0; index < options.length; index++) {
      if (plainHas(options[index], 'selected')) return index;
    }
    return -1;
  });
  setter(Element.prototype, 'selectedIndex', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') return;
    recordSelectDefaults(this);
    var options = this.querySelectorAll('option');
    var wanted = Number(value);
    var chosen = wanted >= 0 && wanted < options.length && wanted === Math.floor(wanted)
      ? wanted : -1;
    for (var index = 0; index < options.length; index++) {
      if (index === chosen) options[index].setAttribute('selected', '');
      else options[index].removeAttribute('selected');
    }
  });
  // The default value of an `output` is its text, so a reset that copies the
  // default back leaves it unchanged.
  function outputText(output) {
    var text = output.textContent;
    return text === null || text === undefined ? '' : String(text);
  }
  getter(Element.prototype, 'defaultValue', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName === 'output') return outputText(this);
    if (!isTextControl(this)) return undefined;
    return defaultValueOf(this);
  });
  setter(Element.prototype, 'defaultValue', function (value) {
    if (this === null || typeof this !== 'object') return;
    var text = value === null || value === undefined ? '' : String(value);
    if (this.localName === 'output') this.textContent = text;
    else if (isTextarea(this)) this.textContent = text;
    else if (isInput(this)) this.setAttribute('value', text);
  });
  // `dirName` reflects the `dirname` attribute of an input or a textarea.
  getter(Element.prototype, 'dirName', function () {
    if (this.localName !== 'input' && this.localName !== 'textarea') return undefined;
    var value = plainGet(this, 'dirname');
    return value === null ? '' : String(value);
  });
  setter(Element.prototype, 'dirName', function (value) {
    if (this.localName !== 'input' && this.localName !== 'textarea') return;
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
    if (this === null || typeof this !== 'object') return undefined;
    if (!isInput(this)) return undefined;
    if (inputType(this) !== 'file') return null;
    var stored = FILES.get(this);
    if (stored === undefined) {
      stored = globalThis.__zipMakeFileList([]);
      FILES.set(this, stored);
    }
    return stored;
  });
  setter(Element.prototype, 'files', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (!isInput(this) || inputType(this) !== 'file') return;
    if (value === null || value === undefined) return;
    if (FILE_LISTS.get(value) === undefined) {
      throw new TypeError('The provided value is not of type FileList');
    }
    FILES.set(this, value);
  });
  getter(Element.prototype, 'textLength', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    return controlValue(this).length;
  });
  getter(Element.prototype, 'selectionStart', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).start;
  });
  setter(Element.prototype, 'selectionStart', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    var start = clamp(value, controlValue(this).length);
    storeSelection(this, start, Math.max(selection.end, start), selection.direction);
    queueSelectEvent(this, selection);
  });
  getter(Element.prototype, 'selectionEnd', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).end;
  });
  setter(Element.prototype, 'selectionEnd', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    var end = clamp(value, controlValue(this).length);
    storeSelection(this, Math.min(selection.start, end), end, selection.direction);
    queueSelectEvent(this, selection);
  });
  getter(Element.prototype, 'selectionDirection', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (!isTextControl(this)) return undefined;
    if (!selectionApplies(this)) return null;
    return selectionOf(this).direction;
  });
  setter(Element.prototype, 'selectionDirection', function (value) {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) throw selectionError();
    var selection = selectionOf(this);
    storeSelection(this, selection.start, selection.end, value);
    queueSelectEvent(this, selection);
  });
  define(Element.prototype, 'setSelectionRange', function setSelectionRange(start, end, direction) {
    if (this === null || typeof this !== 'object' || !isTextControl(this)) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 2) {
      throw new TypeError(
        '2 arguments required, but only ' + arguments.length + ' present.');
    }
    if (!selectionApplies(this)) throw selectionError();
    var length = controlValue(this).length;
    var startIndex = clamp(start, length);
    var endIndex = clamp(end, length);
    if (endIndex <= startIndex) startIndex = endIndex;
    var previous = selectionOf(this);
    storeSelection(this, startIndex, endIndex, direction);
    queueSelectEvent(this, previous);
  });
  define(Element.prototype, 'select', function select() {
    if (!isTextControl(this)) return;
    if (!selectionApplies(this)) return;
    var length = controlValue(this).length;
    var previous = selectionOf(this);
    storeSelection(this, 0, length, 'none');
    if (previous.start !== 0 || previous.end !== length) {
      queueSelectEvent(this, previous);
    }
  });

  function maxLengthOf(element) {
    var raw = plainGet(element, 'maxlength');
    if (raw === null) return -1;
    var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
    return match === null ? -1 : Number(match[1]);
  }

  function limitedInsertion(element, value, start, end, data) {
    var max = maxLengthOf(element);
    if (max < 0) return data;
    if (isInput(element)) {
      var kind = inputType(element);
      if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
          kind !== 'tel' && kind !== 'email' && kind !== 'password') {
        return data;
      }
    }
    var allowed = max - (value.length - (end - start));
    if (allowed <= 0) return '';
    var out = '';
    var units = 0;
    for (var character of data) {
      if (units + character.length > allowed) break;
      out += character;
      units += character.length;
    }
    return out;
  }

  // `document.execCommand('insertText')` inserts at the caret of a text
  // control and fires a trusted `beforeinput` first. A listener that cancels
  // the event leaves the value alone, and the `input` event follows the write.
  globalThis.__zipInsertText = function (element, text) {
    if (!isTextControl(element)) return false;
    var value = controlValue(element);
    var selection = selectionOf(element);
    var start = clamp(selection.start, value.length);
    var end = clamp(selection.end, value.length);
    if (end < start) start = end;
    var data = String(text);
    var before = trustedEvent('beforeinput', { bubbles: true, cancelable: true });
    try {
      Object.defineProperty(before, 'inputType', { value: 'insertText' });
    } catch (error) {}
    try {
      Object.defineProperty(before, 'data', { value: data });
    } catch (error) {}
    if (!element.dispatchEvent(before)) return false;
    var inserted = limitedInsertion(element, value, start, end, data);
    storeValue(element, value.slice(0, start) + inserted + value.slice(end));
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
    storeSelection(element, start + inserted.length, start + inserted.length, 'none');
    element.dispatchEvent(trustedEvent('input', { bubbles: true, cancelable: false }));
    return true;
  };
  define(Element.prototype, 'setRangeText', function setRangeText() {
    if (this === null || typeof this !== 'object' || !isTextControl(this)) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 1) {
      throw new TypeError(
        '1 argument required, but only 0 present.');
    }
    if (!selectionApplies(this)) throw selectionError();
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
    } else {
      start = toUnsignedLong(arguments[1]);
      end = arguments.length < 3 ? start : toUnsignedLong(arguments[2]);
      if (arguments.length >= 4) mode = String(arguments[3]);
    }
    if (start > end) {
      throw new DOMException('The start is after the end', 'IndexSizeError');
    }
    if (start > value.length) start = value.length;
    if (end > value.length) end = value.length;
    var next = value.slice(0, start) + replacement + value.slice(end);
    VALUES.set(this, next);
    USER_EDIT.add(this);
    USER_MODIFIED.add(this);
    if (mode === 'select') {
      storeSelection(this, start, start + replacement.length, 'none');
    } else if (mode === 'start') {
      storeSelection(this, start, start, 'none');
    } else if (mode === 'end') {
      storeSelection(this, start + replacement.length, start + replacement.length, 'none');
    } else {
      var newStart = selectionStartBefore > start ? start : selectionStartBefore;
      var newEnd;
      if (selectionEndBefore > end) {
        newEnd = selectionEndBefore + replacement.length - (end - start);
      } else if (selectionEndBefore > start) {
        newEnd = start + replacement.length;
      } else {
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
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags[this.localName] !== true) return undefined;
      return this.hasAttribute(attribute);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags[this.localName] !== true) return;
      if (value) this.setAttribute(attribute, '');
      else this.removeAttribute(attribute);
    });
  }

  function stringAttribute(name, attribute, tags, fallback) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags[this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      return value === null ? fallback : String(value);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags[this.localName] !== true) return;
      this.setAttribute(attribute, String(value));
    });
  }

  function lengthAttribute(name, attribute, tags) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags[this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      if (value === null) return -1;
      var match = /^[ \t\n\f\r]*(\d+)/.exec(String(value));
      return match === null ? -1 : Number(match[1]);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags[this.localName] !== true) return;
      this.setAttribute(attribute, String(value));
    });
  }

  var TEXT_CONTROLS = { input: true, textarea: true };
  var INPUT_ONLY = { input: true };
  booleanAttribute('required', 'required',
    { input: true, select: true, textarea: true });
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
      if (node === ancestor) return true;
      node = node.parentNode;
    }
    return false;
  }

  function isDisabledControl(element) {
    if (plainHas(element, 'disabled')) return true;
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
        if (legend === null || !containsNode(legend, element)) return true;
      }
      node = node.parentNode;
    }
    return false;
  }

  function hasDatalistAncestor(element) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'datalist') return true;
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
    if (name === 'button') return buttonTypeOf(element) === 'submit';
    return name === 'select' || name === 'textarea';
  }

  // A control is mutable when it is not disabled and not readonly. Every
  // validity flag but customError is false for a control that is not mutable.
  function isMutableControl(element) {
    if (!isValidationCandidate(element)) return false;
    if (isDisabledControl(element)) return false;
    if (isTextControl(element) && plainHas(element, 'readonly')) return false;
    return true;
  }

  function valueMissingOf(element) {
    if (!isValidationCandidate(element)) return false;
    var name = element.localName;
    if (name === 'input' && inputType(element) === 'checkbox') {
      return plainHas(element, 'required') && checkedOf(element) !== true;
    }
    if (name === 'input' && inputType(element) === 'file') {
      if (!plainHas(element, 'required')) return false;
      var chosen = FILES.get(element);
      return chosen === undefined || chosen.length === 0;
    }
    if (name === 'select') {
      return plainHas(element, 'required') && selectValue(element) === '';
    }
    if (name === 'input' && inputType(element) === 'radio') {
      var radioName = plainGet(element, 'name');
      if (radioName === null || String(radioName) === '') return false;
      var group = radioGroup(element);
      var required = plainHas(element, 'required');
      for (var slot = 0; slot < group.length; slot++) {
        if (group[slot].hasAttribute('required')) required = true;
      }
      if (!required) return false;
      if (checkedOf(element)) return false;
      for (var member = 0; member < group.length; member++) {
        if (checkedOf(group[member])) return false;
      }
      return true;
    }
    if (!isMutableControl(element)) return false;
    if (!plainHas(element, 'required')) return false;
    if (name === 'textarea') return controlValue(element) === '';
    if (name !== 'input') return false;
    return controlValue(element) === '';
  }

  function typeMismatchOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (kind !== 'email' && kind !== 'url') return false;
    var value = controlValue(element);
    if (value === '') return false;
    if (kind === 'email') {
      var text = value.trim();
      var parts = plainHas(element, 'multiple') ? text.split(',') : [text];
      for (var index = 0; index < parts.length; index++) {
        if (EMAIL_PATTERN.test(parts[index].trim()) === false) return true;
      }
      return false;
    }
    try {
      new URL(value.trim());
      return false;
    } catch (error) {
      return true;
    }
  }

  function compilePattern(pattern) {
    var source = String(pattern).replace(/\r?\n/g, '');
    try {
      new RegExp(source, 'v');
      return new RegExp('^(?:' + source + ')$', 'v');
    } catch (error) {
      // An invalid regular expression is ignored.
      return null;
    }
  }

  function patternMismatchOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    var pattern = plainGet(element, 'pattern');
    if (pattern === null) return false;
    var value = controlValue(element);
    if (value === '') return false;
    if (kind === 'email' && plainHas(element, 'multiple')) {
      var regexMultiple = compilePattern(pattern);
      if (regexMultiple === null) return false;
      var parts = value.split(',');
      for (var token = 0; token < parts.length; token++) {
        if (regexMultiple.test(parts[token].trim()) === false) return true;
      }
      return false;
    }
    if (PATTERN_TYPES[kind] !== true) return false;
    var regex = compilePattern(pattern);
    if (regex === null) return false;
    return regex.test(value) === false;
  }

  function unitsOf(kind, text) {
    if (kind === 'number' || kind === 'range') {
      if (isValidFloat(text) === false) return null;
      return Number(text);
    }
    if (kind === 'date') {
      var date = parseDateString(text);
      if (date === null) return null;
      return Date.UTC(date.year, date.month - 1, date.day);
    }
    if (kind === 'month') {
      var month = parseMonthString(text);
      if (month === null) return null;
      return (month.year - 1970) * 12 + (month.month - 1);
    }
    if (kind === 'week') {
      var week = parseWeekString(text);
      if (week === null) return null;
      var januaryFourth = Date.UTC(week.year, 0, 4);
      var weekday = new Date(januaryFourth).getUTCDay();
      var monday = januaryFourth - ((weekday + 6) % 7) * 86400000;
      return monday + (week.week - 1) * 7 * 86400000;
    }
    if (kind === 'time') {
      var time = parseTimeString(text);
      if (time === null) return null;
      return ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond;
    }
    if (kind === 'datetime-local') {
      var parts = parseDateTimeString(text);
      if (parts === null) return null;
      var t = parts.time;
      return Date.UTC(parts.date.year, parts.date.month - 1, parts.date.day) +
        ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + t.millisecond;
    }
    return null;
  }

  function stepScale(kind) {
    if (kind === 'date') return 86400000;
    if (kind === 'week') return 604800000;
    if (kind === 'time' || kind === 'datetime-local') return 1000;
    return 1;
  }

  function defaultStep(kind) {
    if (kind === 'time' || kind === 'datetime-local') return 60;
    return 1;
  }

  function stepBase(kind, minText) {
    if (minText !== null) {
      var min = unitsOf(kind, String(minText));
      if (min !== null) return min;
    }
    if (kind === 'week') return -259200000;
    return 0;
  }

  // The canonical text of a number of steps: a date, a month, a week, a time
  // or a plain number. The setters of `valueAsNumber` and `valueAsDate`, and
  // the two stepping methods, write the value of a field through it.
  function pad(value, width) {
    var text = String(Math.abs(value));
    while (text.length < width) text = '0' + text;
    return (value < 0 ? '-' : '') + text;
  }

  function dateText(ms) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    var year = date.getUTCFullYear();
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' +
      pad(date.getUTCDate(), 2);
  }

  function monthText(months) {
    var year = 1970 + Math.floor(months / 12);
    var month = months - Math.floor(months / 12) * 12 + 1;
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(month, 2);
  }

  // The ISO week-year and week number of a date, as a `week` field writes it.
  function weekText(ms) {
    var monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
    var thursday = monday + 3 * 86400000;
    var year = new Date(thursday).getUTCFullYear();
    if (year < 1) return '';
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
      if (millisecond !== 0) text += '.' + pad(millisecond, 3).replace(/0+$/, '');
    }
    return text;
  }

  function unitsText(kind, number) {
    if (kind === 'number' || kind === 'range') return String(number);
    if (kind === 'date') return dateText(number);
    if (kind === 'month') return monthText(number);
    if (kind === 'week') return weekText(number);
    if (kind === 'time') return timeText(number);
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
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    var kind = inputType(this);
    if (STEP_TYPES[kind] !== true) return NaN;
    var units = unitsOf(kind, controlValue(this));
    return units === null ? NaN : units;
  });
  setter(Element.prototype, 'valueAsNumber', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    var number = Number(value);
    if (Number.isNaN(number)) {
      storeValue(this, '');
      return;
    }
    if (Number.isFinite(number) === false) {
      throw new TypeError('The value is not a finite number');
    }
    var kind = inputType(this);
    if (STEP_TYPES[kind] !== true) throw stepError();
    storeValue(this, unitsText(kind, number));
  });

  // `valueAsDate` reads the value as a Date for the four date types that hold
  // one. A `datetime-local` field has none, so its getter answers null and its
  // setter throws.
  getter(Element.prototype, 'valueAsDate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    var kind = inputType(this);
    if (DATE_KINDS[kind] !== true) return null;
    var units = unitsOf(kind, controlValue(this));
    if (units === null) return null;
    // A `month` counts months since 1970, so its Date is the first day of
    // that month, not the millisecond after the epoch.
    return kind === 'month' ? new Date(Date.UTC(1970, units)) : new Date(units);
  });
  setter(Element.prototype, 'valueAsDate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    var kind = inputType(this);
    if (DATE_KINDS[kind] !== true) throw stepError();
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
    return new DOMException(
      'The input type does not support stepping', 'InvalidStateError');
  }

  // The step of a field in the unit of its type, or null for `any`. An empty,
  // negative or unparsable step attribute falls back to the default of the
  // type, as the standard says.
  function stepSizeOf(element, kind) {
    var text = plainGet(element, 'step');
    if (text !== null) {
      var trimmed = String(text).trim();
      if (asciiLower(trimmed) === 'any') return null;
      if (isValidFloat(trimmed) && Number(trimmed) > 0) return Number(trimmed);
    }
    return defaultStep(kind);
  }

  // `stepUp` and `stepDown` share one algorithm: an empty value starts at the
  // step base, a value below the minimum stays as it is, a value that is not
  // aligned first moves to the nearest aligned value in the direction of the
  // step, and the result clamps to the maximum or the minimum.
  function stepBy(element, count) {
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) throw stepError();
    var step = stepSizeOf(element, kind);
    if (step === null) throw stepError();
    var minText = plainGet(element, 'min');
    var maxText = plainGet(element, 'max');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (min !== null && max !== null && min > max) return;
    var size = step * stepScale(kind);
    var base = stepBase(kind, minText);
    // An empty value steps from zero, not from the step base: a `stepDown`
    // with no minimum gives -1, and a minimum below zero clamps it.
    var current = unitsOf(kind, controlValue(element));
    if (current === null) current = 0;
    else if (min !== null && current < min) return;
    var target;
    var offset = current - base;
    var remainder = offset % size;
    if (Math.abs(remainder) > 1e-9) {
      target = count >= 0 ? current + (size - remainder) : current - remainder;
    } else {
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
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
    var maxText = plainGet(element, 'max');
    if (maxText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var max = unitsOf(kind, String(maxText));
    if (value === null || max === null) return false;
    var minText = plainGet(element, 'min');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    if (min !== null && max < min) return value > max && value < min;
    return value > max;
  }

  function rangeUnderflowOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
    var minText = plainGet(element, 'min');
    if (minText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var min = unitsOf(kind, String(minText));
    if (value === null || min === null) return false;
    var maxText = plainGet(element, 'max');
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (max !== null && max < min) return value > max && value < min;
    return value < min;
  }

  function parseDecimal(text) {
    var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
    if (match === null) return null;
    var whole = match[2] || '';
    var fraction = match[3] || '';
    if (whole === '' && fraction === '') return null;
    var digits = (whole + fraction).replace(/^0+(?=\d)/, '');
    var exponent = (match[4] === undefined ? 0 : Number(match[4])) - fraction.length;
    var value = BigInt(digits === '' ? '0' : digits);
    if (match[1] === '-') value = -value;
    return { value: value, exponent: exponent };
  }

  // Checks that `value - base` is an integral multiple of `step * scale`,
  // using exact decimal arithmetic so a tiny step does not lose precision.
  function stepAligned(valueText, baseText, stepText, scale) {
    var value = parseDecimal(valueText);
    var base = parseDecimal(baseText);
    var step = parseDecimal(stepText);
    if (value === null || base === null || step === null) return null;
    var divisor = step.value * BigInt(scale);
    if (divisor === 0n) return null;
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
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
    var stepText = plainGet(element, 'step');
    if (stepText !== null && asciiLower(String(stepText).trim()) === 'any') return false;
    var valueText;
    var baseText;
    if (kind === 'number' || kind === 'range') {
      valueText = controlValue(element);
      if (valueText === '' || isValidFloat(valueText) === false) return false;
      var minText = plainGet(element, 'min');
      if (minText !== null && isValidFloat(String(minText).trim())) {
        baseText = String(minText).trim();
      } else {
        var baseAttribute = plainGet(element, 'value');
        baseText = baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
          ? String(baseAttribute).trim() : '0';
      }
    } else {
      var value = unitsOf(kind, controlValue(element));
      if (value === null) return false;
      valueText = String(value);
      baseText = String(stepBase(kind, plainGet(element, 'min')));
    }
    var step = defaultStep(kind);
    if (stepText !== null && isValidFloat(String(stepText).trim())) {
      var parsed = Number(stepText);
      if (parsed > 0) step = stepText.trim();
    }
    var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
    if (aligned !== null) return !aligned;
    var number = Number(valueText);
    var stepSize = Number(step) * stepScale(kind);
    if (stepSize <= 0) return false;
    var remainder = (number - Number(baseText)) % stepSize;
    var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
    return Math.abs(remainder) > tolerance &&
      Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance;
  }

  function tooShortOf(element) {
    if (!isTextControl(element) || !USER_MODIFIED.has(element)) return false;
    if (isInput(element)) {
      var kind = inputType(element);
      if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
          kind !== 'tel' && kind !== 'email' && kind !== 'password') {
        return false;
      }
    }
    var raw = plainGet(element, 'minlength');
    if (raw === null) return false;
    var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
    if (match === null) return false;
    var value = controlValue(element);
    if (value === '') return false;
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
    if (element === undefined) throw new TypeError('Illegal invocation');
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
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    return validityStateOf(this);
  });
  getter(Element.prototype, 'willValidate', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    if (!isValidationCandidate(this)) return false;
    if (isDisabledControl(this)) return false;
    if (isTextControl(this) && plainHas(this, 'readonly')) return false;
    return !hasDatalistAncestor(this);
  });
  getter(Element.prototype, 'validationMessage', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    if (this.willValidate !== true) return '';
    var custom = CUSTOM_ERRORS.get(this);
    if (custom !== undefined && custom !== '') return custom;
    if (valueMissingOf(this)) return 'Please fill out this field.';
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
      throw new TypeError(
        "Failed to execute 'setCustomValidity': 1 argument required, but only 0 present.");
    }
    if (this === null || typeof this !== 'object' ||
        LISTED_FORM[this.localName] !== true) {
      throw new TypeError('Illegal invocation');
    }
    CUSTOM_ERRORS.set(this, String(message));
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
      for (var index = 0; index < inside.length; index++) found.push(inside[index]);
    }
    if (typeof root.querySelectorAll === 'function' && root !== form) {
      var all = root.querySelectorAll('button, input, object, output, select, textarea');
      for (var extra = 0; extra < all.length; extra++) {
        if (found.indexOf(all[extra]) < 0) found.push(all[extra]);
      }
    }
    for (var item = 0; item < found.length; item++) {
      var element = found[item];
      if (LISTED_FORM[element.localName] !== true) continue;
      if (formOwner(element) !== form) continue;
      if (controls.indexOf(element) < 0) controls.push(element);
    }
    return controls;
  }

  function checkElementValidity(element) {
    if (element.localName === 'form') {
      var controls = formValidationControls(element);
      var valid = true;
      for (var index = 0; index < controls.length; index++) {
        var control = controls[index];
        if (control.willValidate !== true) continue;
        if (control.validity.valid === false) {
          fireInvalid(control);
          valid = false;
        }
      }
      return valid;
    }
    if (LISTED_FORM[element.localName] !== true) return true;
    if (element.willValidate !== true) return true;
    if (element.validity.valid === true) return true;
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

  // A parsed element keeps `Element.prototype`, so `click()` goes there as
  // `focus` and `blur` do.
  var CLICKING = new WeakSet();
  function click() {
    if (this === null || typeof this !== 'object') return;
    // A disabled form control does not dispatch (HTML standard).
    if (this.disabled === true) return;
    // A click() call during the click event of this element is ignored.
    if (CLICKING.has(this)) return;
    var event = new globalThis.MouseEvent('click', {
      bubbles: true, cancelable: true, composed: true
    });
    CLICKING.add(this);
    try {
      this.dispatchEvent(event);
    } finally {
      CLICKING.delete(this);
    }
  }

  define(Element.prototype, 'click', click);

  // Copies the state of form controls to their clones: value and its dirty
  // marker, selection, custom error, selected files and checkedness.
  globalThis.__zipCopyCloneState = function (source, copy) {
    if (source === null || typeof source !== 'object' ||
        copy === null || typeof copy !== 'object') return;
    if (source.nodeType === 1 && copy.nodeType === 1) {
      if (VALUES.has(source)) VALUES.set(copy, VALUES.get(source));
      if (SELECTIONS.has(source)) SELECTIONS.set(copy, SELECTIONS.get(source));
      if (CUSTOM_ERRORS.has(source)) CUSTOM_ERRORS.set(copy, CUSTOM_ERRORS.get(source));
      if (FILES.has(source)) FILES.set(copy, FILES.get(source));
      if (CHECKED.has(source)) CHECKED.set(copy, CHECKED.get(source));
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
    if (node === null || typeof node !== 'object') return;
    var name = rawProperty(node, 'localName');
    if (name === 'button' || name === 'fieldset' || name === 'img' || name === 'input' ||
        name === 'object' || name === 'output' || name === 'select' || name === 'textarea') {
      PARSER_FORMS.delete(node);
    }
    if (name === 'form') {
      PARSER_FORMS.forEach(function (owner, control) {
        if (owner === node) PARSER_FORMS.delete(control);
      });
    }
  }
  globalThis.__zipFormOwnerReset = function (node) {
    resetParserFormOwner(node);
    if (node === null || typeof node !== 'object') return;
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    for (var at = inputs.length - 1; at >= 0; at -= 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      if (formOwner(input) !== null) uncheckRadioGroup(input);
    }
  };
  globalThis.__zipFormTreeChanged = function (node) {
    if (node === null || typeof node !== 'object') return;
    resetParserFormOwner(node);
    if (typeof globalThis.__zipPastNamesForget === 'function') {
      globalThis.__zipPastNamesForget(node);
    }
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    var root = node.getRootNode === undefined ? node.ownerDocument : node.getRootNode();
    var pending = [];
    for (var at = 0; at < inputs.length; at += 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      var formId = plainGet(input, 'form');
      if (formId !== null && formId !== '' && elementById(root, formId) === null) {
        uncheckRadioGroup(input);
      } else {
        pending.push(input);
      }
    }
    for (var back = pending.length - 1; back >= 0; back -= 1) {
      if (checkedOf(pending[back])) uncheckRadioGroup(pending[back]);
    }
  };

  // A radio button that joins a group, or changes form owner while checked,
  // clears the checkedness of the other radios in its new group.
  globalThis.__zipFormControlAttributeChanged = function (node, name) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
    var attribute = String(name).toLowerCase();
    if (attribute === 'form') {
      PARSER_FORMS.delete(node);
      if (typeof globalThis.__zipPastNamesForget === 'function') {
        globalThis.__zipPastNamesForget(node);
      }
    }
    if (node.localName === 'input') {
      if (attribute === 'form' || attribute === 'name' || attribute === 'type') {
        if (inputType(node) === 'radio' && checkedOf(node)) uncheckRadioGroup(node);
      } else if (attribute === 'checked') {
        if (inputType(node) === 'radio' && CHECKED.get(node) === undefined &&
            plainHas(node, 'checked')) {
          uncheckRadioGroup(node);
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
        if (inputType(input) !== 'radio') continue;
        var formId = plainGet(input, 'form');
        if (formId === null || formId === '') continue;
        if (checkedOf(input)) uncheckRadioGroup(input);
      }
    }
  };
})();
"#;

/// Installs the interface classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the HTML interface classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    reflect::install(scope)?;
    inner_text::install(scope)?;
    Ok(())
}

/// Reads `document.activeElement`.
///
/// The focus lives in the JavaScript of the module, so this getter asks
/// `__zipActiveElement` for the element of the document it was read from.
fn document_get_active_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let holder = arguments.holder();
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipActiveElement") else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    if !function.is_function() {
        return;
    }
    let function = function.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    if let Some(value) = function.call(&try_catch, global.into(), &[holder.into()]) {
        return_value.set(value);
    }
}

/// Gives the two `document` creators the interface of the element they make.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    set_getter(
        scope,
        document,
        "activeElement",
        document_get_active_element,
    );
    reflect::install_document(scope, document);
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipAdoptInterfaces") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[document.into()]);
}

/// Calls one JavaScript hook with two node arguments.
fn call_clone_hook(scope: &mut PinScope<'_, '_>, name: &str, source: NodeId, copy: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let source = node_object(scope, source);
    let copy = node_object(scope, copy);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[source.into(), copy.into()]);
}

/// Copies form-control state from a node to its clone.
pub(crate) fn copy_clone_state(scope: &mut PinScope<'_, '_>, source: NodeId, copy: NodeId) {
    call_clone_hook(scope, "__zipCopyCloneState", source, copy);
}

/// Tells the form-control state hook that an attribute changed.
/// Tells the form-control state hook that a node was inserted or moved.
pub(crate) fn form_inserted(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormOwnerReset") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the form-control state hook that a subtree moved or left the tree.
pub(crate) fn form_tree_changed(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormTreeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the form-control state hook that an attribute changed.
pub(crate) fn form_control_attribute_changed(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormControlAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into(), name.into()]);
}
