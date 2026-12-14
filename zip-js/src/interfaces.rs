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

  // The `href` of a link. The attribute is the usual source. A script that
  // assigns `href` on an element whose interface has no such property leaves an
  // own property, so that value counts too.
  function linkHref(element) {
    var value = element.getAttribute('href');
    if (value !== null) return String(value);
    if (typeof element.href === 'string') return element.href;
    return null;
  }

  // The activation of a link with a `javascript:` URL: the body of the URL runs
  // as a script in the page, and the click has no other effect.
  function followLink(element) {
    var href = linkHref(element);
    if (href === null) return;
    var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
    if (text.slice(0, 11).toLowerCase() !== 'javascript:') return;
    var source = text.slice(11);
    try {
      source = decodeURIComponent(source);
    } catch (error) {
      // A body that is not percent-encoded runs as it is.
    }
    (0, eval)(source);
  }

  function hasActivation(element) {
    return checkable(element) || submitButton(element) || followsLink(element);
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
      return {
        target: target,
        kind: followsLink(target) ? 'follow' : 'submit',
        before: false
      };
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
    if (token.kind !== 'submit' || canceled) return;
    if (target.disabled === true) return;
    var form = formOwner(target);
    if (form === null || form.isConnected !== true) return;
    fire(form, 'submit', true, true);
  };

  getter(HTMLElement.prototype, 'disabled', function () {
    return this.hasAttribute('disabled');
  });
  setter(HTMLElement.prototype, 'disabled', function (value) {
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });

  getter(PROTOTYPES.input, 'checked', function () { return checkedOf(this); });
  setter(PROTOTYPES.input, 'checked', function (value) { setChecked(this, value); });
  reflect(PROTOTYPES.input, 'type', 'text');
  getter(PROTOTYPES.input, 'name', function () {
    var value = this.getAttribute('name');
    return value === null ? '' : String(value);
  });
  setter(PROTOTYPES.input, 'name', function (value) {
    this.setAttribute('name', String(value));
  });
  reflect(PROTOTYPES.button, 'type', 'submit');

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
