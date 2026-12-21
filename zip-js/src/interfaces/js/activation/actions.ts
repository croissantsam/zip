  // Interactive content does not forward from its label: a click on a button
  // inside a label leaves the label alone.
  var INTERACTIVE = {
    a: true, audio: true, button: true, details: true, embed: true, iframe: true,
    img: true, input: true, label: true, object: true, select: true,
    textarea: true, video: true
  };

  function interactiveContent(node: El) {
    return node !== null && typeof node === 'object' &&
      typeof node.localName === 'string' && (INTERACTIVE as Record<string, boolean>)[node.localName] === true;
  }

  // A click on the summary of a details, or on the details itself, opens or
  // closes it, and the `toggle` event follows.
  function toggles(element: El) {
    return element.localName === 'details';
  }

  function toggleDetails(element: El) {
    if (plainHas(element, 'open')) element.removeAttribute('open');
    else element.setAttribute('open', '');
  }

  function submitButton(element: El) {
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
  // The SVG `<a>` an SVG `<use>` element instantiates, when its `href` is a
  // local `#id` reference. A click on the `<use>` element follows that link.
  function useLinkAnchor(element: El) {
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
    if (element.localName !== 'a' && element.localName !== 'use') return null;
    if (element.localName !== 'use') return null;
    var href = svgLinkHref(element);
    if (href === null || href.charAt(0) !== '#') return null;
    var id = href.slice(1);
    if (id === '') return null;
    var target = null;
    var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null) as unknown as El;
    if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
      target = root.getElementById(id);
    }
    if ((target === null || target === undefined) && element.ownerDocument &&
        typeof element.ownerDocument.getElementById === 'function') {
      target = element.ownerDocument.getElementById(id);
    }
    if (target === null || target === undefined) return null;
    if (target.namespaceURI !== 'http://www.w3.org/2000/svg' || target.localName !== 'a') {
      return null;
    }
    return target;
  }

  function svgLinkHref(element: El) {
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
    var value = null;
    if (typeof element.getAttribute === 'function') {
      value = element.getAttribute('href');
      if (value === null || value === undefined) {
        value = typeof element.getAttributeNS === 'function'
          ? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') : null;
        if (value === null || value === undefined) value = element.getAttribute('xlink:href');
      }
    }
    if (value === null || value === undefined) return null;
    value = String(value);
    return value === '' ? null : value;
  }

  function followsLink(element: El) {
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
      if (element.localName === 'a') return svgLinkHref(element) !== null;
      if (element.localName === 'use') {
        var anchor = useLinkAnchor(element);
        return anchor !== null && svgLinkHref(anchor as unknown as El) !== null;
      }
      return false;
    }
    if (element.localName !== 'a' && element.localName !== 'area') return false;
    return linkHref(element) !== null;
  }

  // The `href` of a link. The attribute is the usual source. A script can leave
  // an own `href` property on an element of another namespace, and that value
  // counts too; an empty one names no link.
  function linkHref(element: El) {
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
      return svgLinkHref(element);
    }
    var value = plainGet(element, 'href');
    if (value !== null) return String(value);
    if (typeof element['href'] === 'string') {
      return element['href'] === '' ? null : element['href'];
    }
    return null;
  }

  // `href` of a link is its attribute resolved against the base URL of the
  // document (HTML standard). A parsed element keeps `Element.prototype`, so the
  // accessors live there and check the tag, as `form` and `checked` do.
  var SVG_HREF = new WeakMap();
  function svgHrefObject(element: El) {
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

