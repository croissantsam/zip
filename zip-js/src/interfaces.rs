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

use super::bindings::{set_getter, string};
use crate::ScriptError;
use v8::{Function, Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};

/// The interface objects, their tag map and the two creator wrappers.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  function illegal(name) {
    var constructor = function () {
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
    globalThis[name] = constructor;
    return constructor;
  }

  var HTMLElement = interfaceNamed('HTMLElement', Element);
  var HTMLUnknownElement = interfaceNamed('HTMLUnknownElement', HTMLElement);
  var byInterface = Object.create(null);
  byInterface.HTMLElement = HTMLElement;

  function htmlInterface(name) {
    var constructor = byInterface[name];
    if (constructor === undefined) {
      constructor = interfaceNamed(name, HTMLElement);
      byInterface[name] = constructor;
    }
    return constructor;
  }

  // The local name of an HTML element and the interface of its prototype.
  var NAMES = {
    a: 'HTMLAnchorElement', abbr: 'HTMLElement', acronym: 'HTMLElement',
    address: 'HTMLElement', area: 'HTMLAreaElement', article: 'HTMLElement',
    aside: 'HTMLElement', audio: 'HTMLAudioElement', b: 'HTMLElement',
    base: 'HTMLBaseElement', bdi: 'HTMLElement', bdo: 'HTMLElement',
    bgsound: 'HTMLElement', big: 'HTMLElement', blockquote: 'HTMLElement',
    body: 'HTMLBodyElement', br: 'HTMLBRElement', button: 'HTMLButtonElement',
    canvas: 'HTMLCanvasElement', caption: 'HTMLTableCaptionElement',
    center: 'HTMLElement', cite: 'HTMLElement', code: 'HTMLElement',
    col: 'HTMLTableColElement', colgroup: 'HTMLTableColElement',
    data: 'HTMLDataElement', datalist: 'HTMLDataListElement', dd: 'HTMLElement',
    del: 'HTMLModElement', details: 'HTMLElement', dfn: 'HTMLElement',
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
    input: 'HTMLInputElement', ins: 'HTMLModElement', isindex: 'HTMLElement',
    kbd: 'HTMLElement', label: 'HTMLLabelElement',
    legend: 'HTMLLegendElement', li: 'HTMLLIElement', link: 'HTMLLinkElement',
    main: 'HTMLElement', map: 'HTMLMapElement', mark: 'HTMLElement',
    marquee: 'HTMLElement', menu: 'HTMLMenuElement', meta: 'HTMLMetaElement',
    meter: 'HTMLMeterElement', nav: 'HTMLElement', nobr: 'HTMLElement',
    noframes: 'HTMLElement', noscript: 'HTMLElement',
    object: 'HTMLObjectElement', ol: 'HTMLOListElement',
    optgroup: 'HTMLOptGroupElement', option: 'HTMLOptionElement',
    output: 'HTMLOutputElement', p: 'HTMLParagraphElement',
    param: 'HTMLParamElement', picture: 'HTMLPictureElement',
    pre: 'HTMLPreElement', progress: 'HTMLProgressElement',
    q: 'HTMLQuoteElement', rp: 'HTMLElement', rt: 'HTMLElement',
    ruby: 'HTMLElement', s: 'HTMLElement', samp: 'HTMLElement',
    script: 'HTMLScriptElement', search: 'HTMLElement',
    section: 'HTMLElement', select: 'HTMLSelectElement',
    slot: 'HTMLSlotElement', small: 'HTMLElement',
    source: 'HTMLSourceElement', spacer: 'HTMLElement', span: 'HTMLSpanElement',
    strike: 'HTMLElement', strong: 'HTMLElement', style: 'HTMLStyleElement',
    sub: 'HTMLElement', summary: 'HTMLElement', sup: 'HTMLElement',
    table: 'HTMLTableElement', tbody: 'HTMLTableSectionElement',
    td: 'HTMLTableCellElement', template: 'HTMLTemplateElement',
    textarea: 'HTMLTextAreaElement', tfoot: 'HTMLTableSectionElement',
    th: 'HTMLTableCellElement', thead: 'HTMLTableSectionElement',
    time: 'HTMLTimeElement', title: 'HTMLTitleElement',
    tr: 'HTMLTableRowElement', track: 'HTMLTrackElement', tt: 'HTMLElement',
    u: 'HTMLElement', ul: 'HTMLUListElement', var: 'HTMLElement',
    video: 'HTMLVideoElement', wbr: 'HTMLElement'
  };

  var PROTOTYPES = Object.create(null);
  for (var name in NAMES) {
    PROTOTYPES[name] = htmlInterface(NAMES[name]).prototype;
  }
  PROTOTYPES.__unknown = HTMLUnknownElement.prototype;

  function adopt(element) {
    if (element === null || typeof element !== 'object') {
      return;
    }
    if (element.namespaceURI !== HTML_NAMESPACE) {
      return;
    }
    var localName = element.localName;
    if (typeof localName !== 'string') {
      return;
    }
    var prototype = PROTOTYPES[localName];
    if (prototype === undefined) {
      prototype = PROTOTYPES.__unknown;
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
    var wrapper = function () {
      var element = original.apply(document, arguments);
      adopt(element);
      return element;
    };
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    define(document, method, wrapper);
  }

  // Focus is a state of the realm, not of the tree: one element per document is
  // active, and `document.activeElement` falls back to `body`. The map is a
  // WeakMap so a document that no script keeps can go away.
  var ACTIVE = new WeakMap();

  function activeOf(document) {
    var element = ACTIVE.get(document);
    return element === undefined ? document.body : element;
  }

  function fireFocusEvent(node, type, bubbles) {
    var event = new Event(type, { bubbles: bubbles, composed: true });
    node.dispatchEvent(event);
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
        fireFocusEvent(previous, 'blur', false);
        fireFocusEvent(previous, 'focusout', true);
      }
      ACTIVE.set(document, element);
      fireFocusEvent(element, 'focus', false);
      fireFocusEvent(element, 'focusin', true);
      return;
    }
    if (previous !== element) return;
    ACTIVE.delete(document);
    fireFocusEvent(element, 'blur', false);
    fireFocusEvent(element, 'focusout', true);
  };

  function focus() {
    var document = this.ownerDocument;
    // An element outside the document cannot take the focus.
    if (!document || typeof document.contains !== 'function' || !document.contains(this)) {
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

  globalThis.__zipAdoptInterfaces = function (document) {
    wrap(document, 'createElement', 'createElement', 1);
    wrap(document, 'createElementNS', 'createElementNS', 2);
  };

  // Activation: `click()` and the behavior a click event runs on the nearest
  // element that has one. The checkedness of a checkbox or radio lives here in
  // a WeakMap, keyed by the wrapper, so no tree field carries it. The events
  // module calls the two hooks from `dispatchEvent`.
  var CHECKED = new WeakMap();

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

  function inputType(element) {
    var value = element.getAttribute('type');
    if (value === null) return 'text';
    var lowered = String(value).toLowerCase();
    return lowered === '' ? 'text' : lowered;
  }

  function checkedOf(element) {
    return CHECKED.get(element) === true;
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

  // The form a listed form element belongs to: the `form` attribute names a
  // form by id in the root of the element, and an ancestor `form` is the
  // default. A move changes the answer, so the getter reads the tree each time.
  function formOwner(element) {
    var id = element.getAttribute('form');
    if (id !== null && id !== '') {
      var document = element.ownerDocument;
      var root = element.getRootNode === undefined ? document : element.getRootNode();
      if (root === null || root === undefined) return null;
      var named = root.getElementById === undefined ? null : root.getElementById(id);
      if (named !== null && named !== undefined && named.localName === 'form') {
        return named;
      }
      return null;
    }
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'form') return node;
      node = node.parentNode;
    }
    return null;
  }

  function radioGroup(element) {
    var name = element.getAttribute('name');
    var document = element.ownerDocument;
    var group = [];
    if (name === null || name === '' || document === null || document === undefined) {
      return group;
    }
    var all = document.querySelectorAll('input[type=radio]');
    var owner = formOwner(element);
    for (var index = 0; index < all.length; index += 1) {
      var other = all[index];
      if (other === element) continue;
      if (other.getAttribute('name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      group.push(other);
    }
    return group;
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
      var type = element.getAttribute('type');
      var lowered = type === null ? 'submit' : String(type).toLowerCase();
      return lowered === 'reset';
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
    var id = label.getAttribute('for');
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
    if (element.hasAttribute('open')) element.removeAttribute('open');
    else element.setAttribute('open', '');
    element.dispatchEvent(new globalThis.Event('toggle', {
      bubbles: false, cancelable: false
    }));
  }

  function submitButton(element) {
    if (element.localName === 'button') {
      var type = element.getAttribute('type');
      var lowered = type === null ? 'submit' : String(type).toLowerCase();
      return lowered === 'submit';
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
    var value = element.getAttribute('href');
    if (value !== null) return String(value);
    if (typeof element.href === 'string') {
      return element.href === '' ? null : element.href;
    }
    return null;
  }

  // `href` of a link is its attribute resolved against the base URL of the
  // document (HTML standard). A parsed element keeps `Element.prototype`, so the
  // accessors live there and check the tag, as `form` and `checked` do.
  getter(Element.prototype, 'href', function () {
    if (this.localName !== 'a' && this.localName !== 'area') return undefined;
    var value = this.getAttribute('href');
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
      var event = new globalThis.Event('hashchange', {
        bubbles: false, cancelable: false
      });
      Object.defineProperty(event, 'oldURL', {value: oldURL, configurable: true});
      Object.defineProperty(event, 'newURL', {value: newURL, configurable: true});
      globalThis.dispatchEvent(event);
    }, 0);
  }

  // The activation of a link with a `javascript:` URL: the body of the URL runs
  // as a script in the page, and the click has no other effect.
  function followLink(element) {
    var href = linkHref(element);
    if (href === null) return;
    var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
    if (text.slice(0, 11).toLowerCase() !== 'javascript:') {
      // A fragment link changes the hash of the realm; any other URL would
      // navigate, which the engine does not do yet.
      var index = text.indexOf('#');
      if (index >= 0) setHash(text.slice(index));
      return;
    }
    var source = text.slice(11);
    try {
      source = decodeURIComponent(source);
    } catch (error) {
      // A body that is not percent-encoded runs as it is.
    }
    (0, eval)(source);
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
    target.dispatchEvent(new globalThis.Event(type, {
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
    setChecked(target, true, true);
    return { target: target, kind: 'checkable', before: before };
  };

  globalThis.__zipClickFinish = function (token, event, canceled) {
    if (token === null || token === undefined) return;
    var target = token.target;
    if (token.kind === 'checkable') {
      if (canceled) {
        setChecked(target, token.before, true);
        return;
      }
      setChecked(target, true);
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
      var resetForm = formOwner(target);
      if (resetForm === null || resetForm.isConnected !== true) return;
      fire(resetForm, 'reset', true, true);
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
    var form = formOwner(target);
    if (form === null || form.isConnected !== true) return;
    // The `submit` event of an activation carries the button that ran it.
    var event = new Event('submit', {bubbles: true, cancelable: true});
    Object.defineProperty(event, 'submitter', {value: target, configurable: true});
    form.dispatchEvent(event);
  };

  getter(HTMLElement.prototype, 'disabled', function () {
    return this.hasAttribute('disabled');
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
  getter(Element.prototype, 'type', function () {
    if (this.localName === 'input') return inputType(this);
    if (this.localName === 'button') {
      var value = this.getAttribute('type');
      return value === null ? 'submit' : String(value).toLowerCase();
    }
    return undefined;
  });
  setter(Element.prototype, 'type', function (value) {
    if (this.localName !== 'input' && this.localName !== 'button') return;
    this.setAttribute('type', String(value));
  });
  getter(Element.prototype, 'name', function () {
    if (this.localName !== 'input' && this.localName !== 'button' &&
        this.localName !== 'form') {
      return undefined;
    }
    var value = this.getAttribute('name');
    return value === null ? '' : String(value);
  });
  setter(Element.prototype, 'name', function (value) {
    this.setAttribute('name', String(value));
  });
  getter(Element.prototype, 'open', function () {
    if (this.localName !== 'details') return undefined;
    return this.hasAttribute('open');
  });
  setter(Element.prototype, 'open', function (value) {
    if (this.localName !== 'details') return;
    if (value) this.setAttribute('open', '');
    else this.removeAttribute('open');
  });

  // The form methods. A parsed element keeps `Element.prototype`, so they live
  // there and check the tag. The host owns navigation: `submit()` stops after
  // the entry list and its `formdata` event, and `requestSubmit()` also runs
  // the `submit` event, which may cancel the submission.
  define(Element.prototype, 'submit', function submit() {
    if (this.localName !== 'form') {
      throw new TypeError('Illegal invocation');
    }
    globalThis.__zipFormSubmit(this);
  });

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
    var event = new Event('submit', {bubbles: true, cancelable: true});
    if (submitter !== null && submitter !== undefined && typeof submitter === 'object') {
      Object.defineProperty(event, 'submitter', {value: submitter, configurable: true});
    }
    if (this.dispatchEvent(event)) {
      globalThis.__zipFormSubmit(this);
    }
  };
  Object.defineProperty(requestSubmit, 'length', {value: 0, configurable: true});
  define(Element.prototype, 'requestSubmit', requestSubmit);

  // A listed form element reads the form it belongs to, and the answer follows
  // a move. The getter sits on `Element.prototype` because a parsed element
  // keeps that prototype, as `focus` and `click` do. An element that is not a
  // listed form element has no `form` property at all.
  var LISTED_FORM = {
    button: true, fieldset: true, input: true, object: true, output: true,
    select: true, textarea: true
  };
  getter(Element.prototype, 'form', function () {
    if (LISTED_FORM[this.localName] !== true) return undefined;
    return formOwner(this);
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
      if (this.localName !== 'form') return;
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
    if (value === null) return formBase(form);
    return formAbsolute(form, value);
  }, function (form, value) {
    form.setAttribute('action', String(value));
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

  // The value of a text control and its selection. The state lives here in
  // WeakMaps keyed by the wrapper, so no tree field carries it and a control
  // keeps its selection across a move.
  var VALUES = new WeakMap();
  var SELECTIONS = new WeakMap();

  function defaultValue(element) {
    if (element.localName === 'textarea') {
      var text = element.textContent;
      return text === null || text === undefined ? '' : String(text);
    }
    var attribute = element.getAttribute('value');
    return attribute === null ? '' : String(attribute);
  }

  function controlValue(element) {
    var stored = VALUES.get(element);
    return stored === undefined ? defaultValue(element) : stored;
  }

  function selectionOf(element) {
    var text = controlValue(element);
    var selection = SELECTIONS.get(element);
    if (selection === undefined) {
      return { start: text.length, end: text.length, direction: 'none' };
    }
    return selection;
  }

  function clamp(value, limit) {
    var number = Number(value);
    if (number !== number || number < 0) return 0;
    return number > limit ? limit : number;
  }

  function setSelection(element, start, end, direction) {
    var text = controlValue(element);
    SELECTIONS.set(element, {
      start: clamp(start, text.length),
      end: clamp(end, text.length),
      direction: direction === undefined ? 'none' : String(direction)
    });
  }

  function installControl(prototype) {
    if (prototype === undefined) return;
    getter(prototype, 'value', function () { return controlValue(this); });
    setter(prototype, 'value', function (value) {
      var text = value === null || value === undefined ? '' : String(value);
      VALUES.set(this, text);
      setSelection(this, text.length, text.length, 'none');
    });
    getter(prototype, 'selectionStart', function () {
      return selectionOf(this).start;
    });
    setter(prototype, 'selectionStart', function (value) {
      var selection = selectionOf(this);
      setSelection(this, value, Math.max(selection.end, clamp(value, controlValue(this).length)),
        selection.direction);
    });
    getter(prototype, 'selectionEnd', function () {
      return selectionOf(this).end;
    });
    setter(prototype, 'selectionEnd', function (value) {
      var selection = selectionOf(this);
      setSelection(this, Math.min(selection.start, clamp(value, controlValue(this).length)), value,
        selection.direction);
    });
    getter(prototype, 'selectionDirection', function () {
      return selectionOf(this).direction;
    });
    setter(prototype, 'selectionDirection', function (value) {
      var selection = selectionOf(this);
      setSelection(this, selection.start, selection.end, value);
    });
    define(prototype, 'setSelectionRange', function (start, end, direction) {
      if (arguments.length < 2) {
        throw new TypeError(
          '2 arguments required, but only ' + arguments.length + ' present.');
      }
      setSelection(this, start, end, direction);
    });
    define(prototype, 'select', function () {
      setSelection(this, 0, controlValue(this).length, 'none');
    });
  }

  installControl(PROTOTYPES.input);
  installControl(PROTOTYPES.textarea);

  // A parsed element keeps `Element.prototype`, so `click()` goes there as
  // `focus` and `blur` do.
  function click() {
    if (this === null || typeof this !== 'object') return;
    // A disabled form control does not dispatch (HTML standard).
    if (this.disabled === true) return;
    this.dispatchEvent(new globalThis.MouseEvent('click', {
      bubbles: true, cancelable: true, composed: true
    }));
  }

  define(Element.prototype, 'click', click);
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
