  // ----- URL parts of a link -----

  var LINKS: Record<string, boolean> = {a: true, area: true};

  function isLink(element: ReflectElement | Element | null | undefined): boolean {
    return element !== null && element !== undefined && typeof element === 'object' && element.nodeType === 1 &&
      element.namespaceURI === XHTML && LINKS[String(element.localName)] === true;
  }

  function linkURL(element: ReflectElement): URL | null {
    var raw = getAttr(element, 'href');
    if (raw === null) return null;
    try {
      if (typeof URL === 'function') return new URL(String(raw), documentBase(element));
    } catch (error) {}
    return null;
  }

  var PARTS = ['protocol', 'username', 'password', 'host', 'hostname', 'port',
               'pathname', 'search', 'hash'];
  PARTS.forEach(function (part: string) {
    var old = Object.getOwnPropertyDescriptor(Element.prototype, part);
    Object.defineProperty(Element.prototype, part, {
      configurable: true,
      get: function (this: Element) {
        if (isLink(this)) {
          var url = linkURL(this);
          if (url === null) return part === 'protocol' ? ':' : '';
          return String((url as unknown as Record<string, string>)[part]);
        }
        if (old !== undefined && typeof old.get === 'function') return old.get.call(this);
        return undefined;
      },
      set: function (this: Element, value: string) {
        if (isLink(this)) {
          var url = linkURL(this);
          if (url === null) return;
          try {
            var next = new URL(String(getAttr(this, 'href')), documentBase(this));
            (next as unknown as Record<string, string>)[part] = String(value);
            writeReflected(this, 'href', next.href);
          } catch (error) {}
          return;
        }
        if (old !== undefined && typeof old.set === 'function') old.set.call(this, value);
      }
    });
  });
  Object.defineProperty(Element.prototype, 'origin', {
    configurable: true,
    get: function (this: Element) {
      if (!isLink(this)) return undefined;
      var url = linkURL(this);
      return url === null ? '' : String(url.origin);
    }
  });

