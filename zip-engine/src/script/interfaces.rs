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

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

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

  globalThis.__zipAdoptInterfaces = function (document) {
    wrap(document, 'createElement', 'createElement', 1);
    wrap(document, 'createElementNS', 'createElementNS', 2);
  };
})();
"#;

/// Installs the interface classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let error = || EngineError::ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the HTML interface classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Gives the two `document` creators the interface of the element they make.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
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
