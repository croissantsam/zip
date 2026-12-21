  function interfaceNamed(name: string, parent: unknown) {
    var constructor = illegal(name);
    Object.setPrototypeOf(constructor, parent as object | null);
    var prototype = Object.create((parent as { prototype: unknown }).prototype as object | null);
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
      value: function (value: { nodeType?: number; namespaceURI?: string; localName?: string; constructor?: { __zipRealmGlobal?: unknown } } | null) {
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
        if (value.nodeType !== 1) return false;
        if (name === 'MathMLElement' || name === 'MathMLAnchorElement') {
          if (value.namespaceURI !== 'http://www.w3.org/1998/Math/MathML') return false;
          if (name === 'MathMLElement') return true;
          return value.localName === 'a';
        }
        if (value.namespaceURI !== HTML_NAMESPACE) return false;
        if (name === 'HTMLElement') return true;
        var localName = value.localName as string;
        var expected = typeof NAMES === 'object' && NAMES !== null &&
          Object.prototype.hasOwnProperty.call(NAMES, localName)
          ? (NAMES as Record<string, string>)[localName] : undefined;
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
    (globalThis as unknown as Record<string, unknown>)[name] = constructor;
    return constructor;
  }

  var HTMLElement = interfaceNamed('HTMLElement', (Element as unknown as El));
  var HTMLUnknownElement = interfaceNamed('HTMLUnknownElement', (HTMLElement as unknown as El));
  var HTMLMediaElement = interfaceNamed('HTMLMediaElement', (HTMLElement as unknown as El));
  var MathMLElement = interfaceNamed('MathMLElement', (Element as unknown as El));
  var MathMLAnchorElement = interfaceNamed('MathMLAnchorElement', (MathMLElement as unknown as El));
  function mathmlAnchorReceiver(receiver: El): El {
    if (receiver === null || typeof receiver !== 'object' ||
        receiver.nodeType !== 1 || receiver.localName !== 'a' ||
        receiver.namespaceURI !== 'http://www.w3.org/1998/Math/MathML') {
      throw new TypeError('Illegal invocation');
    }
    return receiver;
  }
  function mathmlAnchorUrl(element: El) {
    var raw = plainGet(element, 'href');
    if (raw === null) return null;
    var base = '';
    try {
      var doc = element.ownerDocument;
      if (doc) base = String(doc.baseURI || doc.URL || '');
    } catch (error) {}
    try {
      if (typeof URL === 'function') return new URL(String(raw), base);
    } catch (error) {}
    return null;
  }
  ['protocol', 'username', 'password', 'host', 'hostname', 'port',
   'pathname', 'search', 'hash'].forEach(function (part) {
    Object.defineProperty(MathMLAnchorElement.prototype, part, {
      configurable: true, enumerable: true,
      get: namedAccessor(function (this: El) {
        var url = mathmlAnchorUrl((mathmlAnchorReceiver(this) as unknown as El));
        if (url === null) return part === 'protocol' ? ':' : '';
        return String((url as unknown as Record<string, unknown>)[part]);
      }, 'get ' + part),
      set: namedAccessor(function (this: El, value) {
        var element = mathmlAnchorReceiver(this);
        var url = mathmlAnchorUrl((element as unknown as El));
        if (url === null) return;
        try {
          (url as unknown as Record<string, unknown>)[part] = String(value);
          element.setAttribute('href', url.href);
        } catch (error) {}
      }, 'set ' + part)
    });
  });
  Object.defineProperty(MathMLAnchorElement.prototype, 'origin', {
    configurable: true, enumerable: true,
    get: namedAccessor(function (this: El) {
      var url = mathmlAnchorUrl((mathmlAnchorReceiver(this) as unknown as El));
      return url === null ? '' : String(url.origin);
    }, 'get origin')
  });
  Object.defineProperty(MathMLAnchorElement.prototype, 'href', {
    configurable: true, enumerable: true,
    get: namedAccessor(function (this: El) {
      var element = mathmlAnchorReceiver(this);
      var raw = plainGet((element as unknown as Element), 'href');
      if (raw === null) return '';
      var url = mathmlAnchorUrl((element as unknown as El));
      return url === null ? String(raw) : url.href;
    }, 'get href'),
    set: namedAccessor(function (this: El, value) {
      mathmlAnchorReceiver(this).setAttribute('href', String(value));
    }, 'set href')
  });
  Object.defineProperty(MathMLAnchorElement.prototype, 'target', {
    configurable: true, enumerable: true,
    get: namedAccessor(function (this: El) {
      var raw = plainGet((mathmlAnchorReceiver(this) as unknown as Element), 'target');
      return raw === null ? '' : String(raw);
    }, 'get target'),
    set: namedAccessor(function (this: El, value) {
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
  ['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'].forEach(function (name: string, index: number) {
    define(HTMLMediaElement.prototype, name, index);
    define(Element.prototype, name, index);
  });
  // The network state of a media element follows the resource selection
  // algorithm: a `src` attribute or a `source` child gives NETWORK_NO_SOURCE,
  // and the element falls back to NETWORK_EMPTY at the next stable state.
  var MEDIA_STATE = new WeakMap();
  var MEDIA_SETTLE = new WeakSet();
  function mediaBaseState(element: El) {
    if (element.hasAttribute && element.hasAttribute('src')) {
      return 3;
    }
    var children = element.childNodes;
    for (var index = 0; children !== undefined && index < children.length; index++) {
      var child = children[index];
      if (child !== null && child !== undefined && child.nodeType === 1 &&
          (child as unknown as El).localName === 'source') {
        return 3;
      }
    }
    return 0;
  }
  function mediaNetworkState(this: El) {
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

  function htmlInterface(name: string) {
    var constructor = byInterface[name];
    if (constructor === undefined) {
      var parent = name === 'HTMLAudioElement' || name === 'HTMLVideoElement'
        ? HTMLMediaElement : HTMLElement;
      constructor = interfaceNamed(name, (parent as unknown as El));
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
    PROTOTYPES[name] = htmlInterface(((NAMES as Record<string, string>)[name] as unknown as string)).prototype;
  }
  PROTOTYPES.__unknown = HTMLUnknownElement.prototype;
  PROTOTYPES.__htmlelement = HTMLElement.prototype;

  function getSVGDocument(this: El) {
    var document_ = this['contentDocument'] as Document | null;
    if (document_ === null || document_ === undefined) return null;
    var root = document_.documentElement;
    if (root === null || root === undefined) return null;
    if (root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
        root.localName !== 'svg') return null;
    return document_;
  }
  ['embed', 'object', 'iframe'].forEach(function (name: string) {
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
  function isCustomElementName(name: string) {
    if (name.length === 0 || (RESERVED as Record<string, boolean>)[name] === true) return false;
    var first = name.charCodeAt(0);
    if (first < 97 || first > 122) return false;
    if (name.indexOf('-') < 0) return false;
    for (var index = 0; index < name.length; index++) {
      var code = name.codePointAt(index);
      if (code! > 0xffff) index++;
      var allowed = (code! >= 97 && code! <= 122) || (code! >= 48 && code! <= 57) ||
        code === 45 || code === 46 || code === 95 || code === 0xb7 ||
        (code! >= 0xc0 && code! <= 0xd6) || (code! >= 0xd8 && code! <= 0xf6) ||
        (code! >= 0xf8 && code! <= 0x37d) || (code! >= 0x37f && code! <= 0x1fff) ||
        (code! >= 0x200c && code! <= 0x200d) || (code! >= 0x203f && code! <= 0x2040) ||
        (code! >= 0x2070 && code! <= 0x218f) || (code! >= 0x2c00 && code! <= 0x2fef) ||
        (code! >= 0x3001 && code! <= 0xd7ff) || (code! >= 0xf900 && code! <= 0xfdcf) ||
        (code! >= 0xfdf0 && code! <= 0xfffd) || (code! >= 0x10000 && code! <= 0xeffff);
      if (!allowed) return false;
    }
    return true;
  }
  globalThis.__zipElementInterfaceConstructor = (function (element: { namespaceURI?: unknown; localName?: unknown } | null | undefined) {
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
      ? (NAMES as Record<string, string>)[localName] : undefined;
    if (name === undefined) {
      // A valid custom element name has HTMLElement as its interface until a
      // definition upgrades it; any other unknown name is an unknown element.
      return isCustomElementName(localName) ? HTMLElement : HTMLUnknownElement;
    }
    return htmlInterface(name);
  } as unknown as (...args: unknown[]) => unknown);

  function adopt(element: El) {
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
  function adoptTree(node: El) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    adopt(node);
    var children = node.childNodes;
    if (children === undefined || children === null) {
      return;
    }
    for (var index = 0; index < children.length; index++) {
      adoptTree((children[index]! as unknown as El));
    }
  }

  function wrapClone(element: El) {
    var original = element.cloneNode;
    if (typeof original !== 'function' || (original as unknown as { __zipAdopts?: boolean }).__zipAdopts === true) {
      return;
    }
    var wrapper = function (this: El, deep: boolean) {
      var copy = original.call(this, deep);
      if (typeof globalThis.__zipCopyCloneState === 'function') {
        globalThis.__zipCopyCloneState(this, copy);
      }
      adoptTree((copy as unknown as El));
      return copy;
    };
    Object.defineProperty(wrapper, '__zipAdopts', { value: true });
    Object.defineProperty(wrapper, 'name', { value: 'cloneNode', configurable: true });
    Object.defineProperty(wrapper, 'length', { value: 0, configurable: true });
    define(element, 'cloneNode', wrapper);
  }

  function wrap(document: Doc, method: string, name: string, length: number) {
    var original = (document as unknown as Record<string, unknown>)[method] as (this: Doc, ...args: unknown[]) => unknown;
    // A document object can be built again for another realm, and the element
    // of a call takes the interface of that realm. Wrapping once per realm
    // keeps the last realm outermost and stops a second wrap on the same
    // realm, which would make the wrapper call itself many times.
    if (typeof original !== 'function' || (original as unknown as { __zipAdoptRealm?: unknown }).__zipAdoptRealm === globalThis) {
      return;
    }
    var wrapper = function () {
      var element = original.apply(document, arguments as unknown as unknown[]);
      adopt(element as unknown as El);
      return element;
    };
    Object.defineProperty(wrapper, '__zipAdoptRealm', { value: globalThis });
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    define(document, method, wrapper);
  }

