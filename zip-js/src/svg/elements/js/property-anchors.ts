  interface PairState { element: Element; spec: PropertySpec }
  interface SmilMethods { [name: string]: (...args: unknown[]) => unknown }

  var PAIR_STATE = new WeakMap<object, PairState>();
  var SVGAnimatedNumberPrototype: object | null = globalThis.__zipSvgAnimatedNumberPrototype as object | null;
  function pairValue(object: object, animatedOnly: boolean): unknown {
    var state = PAIR_STATE.get(object)!;
    var spec = state.spec;
    var raw = state.element.getAttribute(spec.attr!);
    if (animatedOnly && typeof globalThis.__zipSvgAnimatedValue === 'function') {
      try {
        var animated = globalThis.__zipSvgAnimatedValue(state.element, spec.attr);
        if (animated !== null && animated !== undefined) raw = String(animated);
      } catch (error) {}
    }
    var pair = parsePair(raw, spec, animatedOnly);
    return pair[spec.index!];
  }
  (globalThis as unknown as { __zipSvgPairNumber: unknown }).__zipSvgPairNumber = function (element: Element, spec: PropertySpec) {
    var key = 'pair:' + spec.attr + ':' + spec.index;
    return pairWrapper(element, key, spec);
  };
  var PAIR_CACHE = new WeakMap<object, Record<string, unknown>>();
  function pairWrapper(element: Element, key: string, spec: PropertySpec): unknown {
    var table = PAIR_CACHE.get(element);
    if (table === undefined) {
      table = Object.create(null) as Record<string, unknown>;
      PAIR_CACHE.set(element, table);
    }
    if (table[key] === undefined) {
      var prototype = spec.kind === 'pairInteger'
        ? globalThis.__zipSvgAnimatedIntegerPrototype as object | null : SVGAnimatedNumberPrototype;
      var object = Object.create(prototype);
      PAIR_STATE.set(object, {element: element, spec: spec});
      table[key] = object;
    }
    return table[key];
  }
  (globalThis as unknown as { __zipSvgPairRead: unknown }).__zipSvgPairRead = function (object: object, animated: unknown) {
    var state = PAIR_STATE.get(object);
    if (state === undefined) return undefined;
    return pairValue(object, animated === true);
  };
  (globalThis as unknown as { __zipSvgPairWrite: unknown }).__zipSvgPairWrite = function (object: object, value: unknown) {
    var state = PAIR_STATE.get(object);
    if (state === undefined) return false;
    var number = Number(value);
    if (state.spec.kind === 'pairInteger') {
      state.element.setAttribute(state.spec.attr!, String(number | 0));
      return true;
    }
    if (!Number.isFinite(number)) throw new TypeError('Not a finite number.');
    state.element.setAttribute(state.spec.attr!, String(number));
    return true;
  };

  // HyperlinkElementUtils and tabIndex on SVG anchors.
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  function anchorHrefText(element: Element): string | null {
    var own = typeof element.getAttribute === 'function'
      ? element.getAttribute('href') : null;
    if (own !== null && own !== undefined) return String(own);
    var linked = typeof element.getAttributeNS === 'function'
      ? element.getAttributeNS(XLINK_NS, 'href') : null;
    if (linked !== null && linked !== undefined) return String(linked);
    return null;
  }
  function anchorWriteHref(element: Element, value: unknown) {
    var hasOwn = typeof element.hasAttributeNS === 'function'
      ? element.hasAttributeNS(null, 'href') : element.getAttribute('href') !== null;
    var hasXlink = typeof element.hasAttributeNS === 'function' &&
      element.hasAttributeNS(XLINK_NS, 'href');
    if (!hasOwn && hasXlink) element.setAttributeNS(XLINK_NS, 'xlink:href', String(value));
    else element.setAttribute('href', String(value));
  }
  function anchorUrl(element: Element): URL | null {
    var href = anchorHrefText(element);
    if (href === null || href === undefined) return null;
    var document_ = element.ownerDocument || globalThis.document;
    var base = document_ && document_.baseURI ? document_.baseURI :
      (globalThis.location ? globalThis.location.href : 'about:blank');
    try { return new globalThis.URL(href, base); } catch (error) { return null; }
  }
  function installAnchorUrlPart(name: string, readWrite: boolean) {
    var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
    var descriptor: PropertyDescriptor = {
      configurable: true, enumerable: true,
      get: function (this: Element) {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return readWrite ? '' : '';
          return (url as unknown as Record<string, unknown>)[name];
        }
        return previous && previous.get ? previous.get.call(this) : undefined;
      }
    };
    if (readWrite) {
      descriptor.set = function (this: Element, value: unknown) {
        if (isSvg(this) && this.localName === 'a') {
          var url = anchorUrl(this);
          if (url === null) return;
          try { (url as unknown as Record<string, unknown>)[name] = String(value); anchorWriteHref(this, url.href); }
          catch (error) {}
          return;
        }
        if (previous && previous.set) previous.set.call(this, value);
      };
    }
    Object.defineProperty(Element.prototype, name, descriptor);
  }
  ['origin'].forEach(function (name: string) { installAnchorUrlPart(name, false); });
  ['protocol', 'username', 'password', 'host', 'hostname', 'port',
   'pathname', 'search', 'hash'].forEach(function (name: string) { installAnchorUrlPart(name, true); });
  var previousTabIndex = Object.getOwnPropertyDescriptor(Element.prototype, 'tabIndex');
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  function isMathml(value: unknown): value is Element {
    return value !== null && typeof value === 'object' &&
      (value as Element).namespaceURI === MATHML_NS;
  }
  function svgDefaultTabIndex(element: Element) {
    if (element.localName === 'a' && anchorHrefText(element) !== null) return 0;
    return -1;
  }
  function mathmlDefaultTabIndex(element: Element) {
    if (element.localName === 'a') return 0;
    return -1;
  }
  function parseTabIndexRaw(raw: unknown): number | null {
    if (raw === null || raw === undefined) return null;
    var text = String(raw).replace(/^[\t\n\f\r ]+/, '');
    var sign = 1;
    if (text.charAt(0) === '-' || text.charAt(0) === '+') {
      if (text.charAt(0) === '-') sign = -1;
      text = text.slice(1);
    }
    var digits = '';
    while (digits.length < text.length && text.charCodeAt(digits.length) >= 48 &&
           text.charCodeAt(digits.length) <= 57) digits += text.charAt(digits.length);
    if (digits === '') return null;
    var value = sign * Number(digits);
    if (!Number.isFinite(value) || value > 2147483647 || value < -2147483648) return null;
    return value;
  }
  Object.defineProperty(Element.prototype, 'tabIndex', {
    configurable: true, enumerable: true,
    get: function (this: Element) {
      if (isSvg(this)) {
        var parsed = parseTabIndexRaw(this.getAttribute('tabindex'));
        return parsed === null ? svgDefaultTabIndex(this) : parsed;
      }
      if (isMathml(this)) {
        var mathParsed = parseTabIndexRaw(this.getAttribute('tabindex'));
        return mathParsed === null ? mathmlDefaultTabIndex(this) : mathParsed;
      }
      return previousTabIndex && previousTabIndex.get ? previousTabIndex.get.call(this) : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (isSvg(this) || isMathml(this)) {
        this.setAttribute('tabindex', String(value));
        return;
      }
      if (previousTabIndex && previousTabIndex.set) previousTabIndex.set.call(this, value);
    }
  });

  var NEVER_RENDERED: Record<string, boolean> = {
    defs: true, symbol: true, clipPath: true, mask: true, marker: true,
    pattern: true, linearGradient: true, radialGradient: true, filter: true,
    desc: true, metadata: true, script: true, style: true, title: true
  };
  function isNeverRenderedSvg(element: Element) {
    if (!isSvg(element)) return false;
    var name = element.localName;
    if (NEVER_RENDERED[name] === true) return true;
    if (typeof name === 'string' && name.slice(0, 2).toLowerCase() === 'fe') {
      return true;
    }
    var parent: Element | null | undefined = element.parentElement;
    while (parent !== null && parent !== undefined) {
      var parentName = parent.localName;
      if (NEVER_RENDERED[parentName] === true) return true;
      if (typeof parentName === 'string' &&
          parentName.slice(0, 2).toLowerCase() === 'fe') return true;
      parent = parent.parentElement;
    }
    return false;
  }
  function svgHasDisplayNone(element: Element) {
    var current: Element | null | undefined = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var style: CSSStyleDeclaration | null = null;
      try {
        if (typeof globalThis.getComputedStyle === 'function') {
          style = globalThis.getComputedStyle(current);
        }
      } catch (error) {}
      if (style !== null && typeof style.getPropertyValue === 'function' &&
          String(style.getPropertyValue('display')).trim() === 'none') return true;
      var inline = (current as unknown as { getAttribute?: (name: string) => string | null }).getAttribute ? current.getAttribute('style') : null;
      if (inline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inline))) {
        return true;
      }
      current = current.parentElement;
    }
    return false;
  }
  function svgFocusable(element: Element) {
    if (!isSvg(element) || element.isConnected !== true) return false;
    if (isNeverRenderedSvg(element)) return false;
    if (svgHasDisplayNone(element)) return false;
    var document_ = element.ownerDocument || globalThis.document;
    if (document_ && document_.documentElement === element) return true;
    if (parseTabIndexRaw(element.getAttribute('tabindex')) !== null) return true;
    if (element.localName === 'a' && anchorHrefText(element) !== null) return true;
    return false;
  }
  function mathmlFocusable(element: Element) {
    if (!isMathml(element) || element.isConnected !== true) return false;
    if (parseTabIndexRaw(element.getAttribute('tabindex')) !== null) return true;
    if (element.localName === 'a' && plainGet(element, 'href') !== null) return true;
    return false;
  }
  var previousFocus = (Element.prototype as unknown as { focus?: (...args: unknown[]) => unknown }).focus;
  if (typeof previousFocus === 'function') {
    Object.defineProperty(Element.prototype, 'focus', {
      configurable: true, writable: true,
      value: function (this: Element) {
        if (isSvg(this) && !svgFocusable(this)) return;
        if (isMathml(this) && !mathmlFocusable(this)) return;
        return previousFocus!.apply(this, arguments as unknown as unknown[]);
      }
    });
  }

  // ownerSVGElement
  Object.defineProperty(CONSTRUCTORS['SVGElement']!.prototype, 'ownerSVGElement', {
    configurable: true, enumerable: true,
    get: namedFunction('get ownerSVGElement', 0, function (this: Element) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      var node = this.parentNode as Element | null;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI === SVG_NS) {
          if (node.localName === 'foreignObject') return null;
          if (node.localName === 'svg') return node;
        }
        node = node.parentNode as Element | null;
      }
      return null;
    })
  });

  // viewportElement
  Object.defineProperty(CONSTRUCTORS['SVGElement']!.prototype, 'viewportElement', {
    configurable: true, enumerable: true,
    get: namedFunction('get viewportElement', 0, function (this: Element) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      var node = this.parentNode as Element | null;
      while (node && node.nodeType === 1) {
        if (node.namespaceURI !== SVG_NS) return null;
        if (node.localName === 'svg') return node;
        node = node.parentNode as Element | null;
      }
      return null;
    })
  });

  function isOutermostSvg(element: Element) {
    if (!isSvg(element) || element.localName !== 'svg') return false;
    var node = element.parentNode as Element | null;
    while (node && node.nodeType === 1) {
      if (node.namespaceURI !== SVG_NS) return true;
      if (node.localName === 'svg') return false;
      node = node.parentNode as Element | null;
    }
    return true;
  }

  var SCALE_STATE = new WeakMap();
  Object.defineProperty(CONSTRUCTORS['SVGSVGElement']!.prototype, 'currentScale', {
    configurable: true, enumerable: true,
    get: namedFunction('get currentScale', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      if (!isOutermostSvg(this)) return 1;
      var value = SCALE_STATE.get(this);
      return value === undefined ? 1 : value;
    }),
    set: namedFunction('set currentScale', 1, function (this: Element, value: unknown) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      if (!isOutermostSvg(this)) return;
      var number = Number(value);
      if (!Number.isFinite(number) || number === 0) return;
      SCALE_STATE.set(this, number);
    })
  });

  interface TranslateState { x: number; y: number; outermost: boolean }
  var TRANSLATE_STATE = new WeakMap<Element, object>();
  function translateFor(element: Element): object {
    var existing = TRANSLATE_STATE.get(element);
    if (existing !== undefined) return existing;
    var state: TranslateState = {x: 0, y: 0, outermost: isOutermostSvg(element)};
    var prototype = typeof globalThis.SVGPoint === 'function'
      ? globalThis.SVGPoint.prototype
      : (typeof globalThis.DOMPoint === 'function'
        ? globalThis.DOMPoint.prototype : Object.prototype);
    var point: object = Object.create(prototype);
    function defineAxis(name: 'x' | 'y') {
      Object.defineProperty(point, name, {
        configurable: true, enumerable: true,
        get: function () { return state[name]; },
        set: function (value: unknown) {
          if (!state.outermost) {
            throw new globalThis.DOMException('The current translate is read only.',
              'NoModificationAllowedError');
          }
          state[name] = Number(value);
        }
      });
    }
    defineAxis('x');
    defineAxis('y');
    Object.defineProperty(point, 'z', {value: 0, writable: true, enumerable: true, configurable: true});
    Object.defineProperty(point, 'w', {value: 1, writable: true, enumerable: true, configurable: true});
    TRANSLATE_STATE.set(element, point);
    return point;
  }
  Object.defineProperty(CONSTRUCTORS['SVGSVGElement']!.prototype, 'currentTranslate', {
    configurable: true, enumerable: true,
    get: namedFunction('get currentTranslate', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'svg') throw new TypeError('Illegal invocation');
      return translateFor(this);
    })
  });

  // ----- SVGSVGElement factories and methods ----------------------------

  function installPrototypeMethod(prototype: object, name: string, length: number,
      supported: (element: Element) => boolean,
      method: (this: Element, ...args: unknown[]) => unknown) {
    var wrapper = namedFunction(name, length, function (this: Element) {
      if (!isSvg(this) || !supported(this)) throw new TypeError('Illegal invocation');
      if (arguments.length < length) {
        throw new TypeError(name + ' needs ' + length + ' arguments.');
      }
      return method.apply(this, arguments as unknown as unknown[]);
    });
    Object.defineProperty(prototype, name, {
      configurable: true, enumerable: true, writable: true, value: wrapper
    });
  }
  function installSvgMethod(name: string, length: number, method: (this: Element, ...args: unknown[]) => unknown) {
    installPrototypeMethod(CONSTRUCTORS['SVGSVGElement']!.prototype, name, length,
      function (element: Element) { return element.localName === 'svg'; }, method);
  }
  installSvgMethod('createSVGLength', 0, function () {
    return globalThis.__zipSvgMakeLength();
  });
  installSvgMethod('createSVGNumber', 0, function () {
    return globalThis.__zipSvgMakeNumber();
  });
  installSvgMethod('createSVGAngle', 0, function () {
    return globalThis.__zipSvgMakeAngle();
  });
  installSvgMethod('createSVGRect', 0, function () {
    return globalThis.__zipSvgMakeRect();
  });
  installSvgMethod('createSVGPoint', 0, function () {
    return globalThis.__zipSvgMakePoint();
  });
  installSvgMethod('createSVGMatrix', 0, function () {
    return globalThis.__zipSvgMakeMatrix();
  });
  installSvgMethod('createSVGTransform', 0, function () {
    return globalThis.__zipSvgMakeTransform();
  });
  installSvgMethod('createSVGTransformFromMatrix', 0, function (matrix: unknown) {
    return globalThis.__zipSvgMakeTransform(matrix === undefined ? undefined : matrix);
  });
  installSvgMethod('getElementById', 1, function (elementId: unknown) {
    var wanted = String(elementId);
    function search(node: Element): Element | null {
      var children = node.childNodes;
      if (children === null || children === undefined) return null;
      for (var index = 0; index < children.length; index++) {
        var child = children[index] as Element;
        if (child.nodeType !== 1) continue;
        if (child.getAttribute('id') === wanted) return child;
        var found: Element | null = search(child);
        if (found !== null) return found;
      }
      return null;
    }
    return search(this);
  });
  installSvgMethod('getIntersectionList', 2, function (rect: unknown, referenceElement: unknown) {
    return [];
  });
  installSvgMethod('getEnclosureList', 2, function (rect: unknown, referenceElement: unknown) {
    return [];
  });
  installSvgMethod('checkIntersection', 2, function (element: unknown, rect: unknown) {
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkIntersection requires an Element');
    }
    return false;
  });
  installSvgMethod('checkEnclosure', 2, function (element: unknown, rect: unknown) {
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkEnclosure requires an Element');
    }
    return true;
  });
  installSvgMethod('suspendRedraw', 1, function (maxWaitMilliseconds: unknown) {
    return 1;
  });
  installSvgMethod('unsuspendRedraw', 1, function (suspendHandleID: unknown) {});
  installSvgMethod('unsuspendRedrawAll', 0, function () {});
  installSvgMethod('forceRedraw', 0, function () {});

  function installElementMethod(interfaceName: string, localNames: string[] | null,
      name: string, length: number, method: (this: Element, ...args: unknown[]) => unknown) {
    var constructor = CONSTRUCTORS[interfaceName];
    if (constructor === undefined) return;
    installPrototypeMethod(constructor.prototype, name, length,
      function (element: Element) {
        return localNames === null || localNames.indexOf(element.localName) !== -1;
      }, method);
  }
  installElementMethod('SVGMarkerElement', ['marker'], 'setOrientToAngle', 1, function (angle: unknown) {
    var raw = globalThis.__zipSvgAngleRead(angle);
    this.setAttribute('orient', globalThis.__zipSvgAngleText(raw) as string);
  });
  installElementMethod('SVGMarkerElement', ['marker'], 'setOrientToAuto', 0, function () {
    this.setAttribute('orient', 'auto');
  });
  var ANIMATION_TIME = new WeakMap<Element, number>();
  function smilMethod(name: string, receiver: unknown, arguments_: ArrayLike<unknown>): unknown {
    var methods = globalThis.__zipSmilMethods as unknown as SmilMethods | undefined;
    if (methods && typeof methods[name] === 'function') {
      return methods[name]!.apply(receiver, arguments_ as unknown as unknown[]);
    }
    return undefined;
  }
  installElementMethod('SVGSVGElement', ['svg'], 'pauseAnimations', 0, function () {
    smilMethod('pauseAnimations', this, arguments);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'unpauseAnimations', 0, function () {
    smilMethod('unpauseAnimations', this, arguments);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'setCurrentTime', 1, function (seconds: unknown) {
    if (globalThis.__zipSmilMethods as unknown) {
      smilMethod('setCurrentTime', this, arguments);
      return;
    }
    ANIMATION_TIME.set(this, Number(seconds) || 0);
  });
  installElementMethod('SVGSVGElement', ['svg'], 'getCurrentTime', 0, function () {
    if (globalThis.__zipSmilMethods as unknown) {
      return smilMethod('getCurrentTime', this, arguments);
    }
    var time = ANIMATION_TIME.get(this);
    return time === undefined ? 0 : time;
  });
  installElementMethod('SVGSVGElement', ['svg'], 'animationsPaused', 0, function () {
    if (globalThis.__zipSmilMethods as unknown) {
      return smilMethod('animationsPaused', this, arguments) === true;
    }
    return false;
  });
  var ANIMATE_ELEMENTS: string[] = ['animate', 'set', 'animateMotion', 'animateTransform'];
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS,
    'beginElement', 0, function () {
    smilMethod('beginElement', this, arguments);
  });
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS,
    'beginElementAt', 1, function (offset: unknown) {
    smilMethod('beginElementAt', this, arguments);
  });
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS,
    'endElement', 0, function () {
    smilMethod('endElement', this, arguments);
  });
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS,
    'endElementAt', 1, function (offset: unknown) {
    smilMethod('endElementAt', this, arguments);
  });
  installSvgMethod('deselectAll', 0, function () {
    var view = this.ownerDocument && this.ownerDocument.defaultView;
    var selection = view && typeof view.getSelection === 'function' ? view.getSelection() : null;
    if (!selection && typeof globalThis.getSelection === 'function') {
      selection = globalThis.getSelection();
    }
    if (selection && typeof selection.removeAllRanges === 'function') {
      selection.removeAllRanges();
    }
  });

  // ----- SVGAElement relList and Document.rootElement ------------------

  var A_PROTO = CONSTRUCTORS['SVGAElement']!.prototype;
  Object.defineProperty(A_PROTO, 'relList', {
    configurable: true, enumerable: true,
    get: namedFunction('get relList', 0, function (this: Element) {
      if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
      return globalThis.__zipTokenListFor(this, 'rel');
    }),
    set: namedFunction('set relList', 1, function (this: Element, value: unknown) {
      if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
      var list = globalThis.__zipTokenListFor(this, 'rel');
      (list as { value: unknown }).value = String(value);
    })
  });
  globalThis.__zipDefineSvgDeferredInterfaces = function () {
  if (typeof globalThis.Document === 'function' && globalThis.Document.prototype &&
      !Object.prototype.hasOwnProperty.call(globalThis.Document.prototype, 'rootElement')) {
    Object.defineProperty(globalThis.Document.prototype, 'rootElement', {
      configurable: true, enumerable: true,
      get: namedFunction('get rootElement', 0, function (this: Document) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 9) {
          throw new TypeError('Illegal invocation');
        }
        var root = this.documentElement;
        return root && root.localName === 'svg' ? root : null;
      })
    });
  }

