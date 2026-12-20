  // HTMLTemplateElement's declarative shadow root attributes. A parsed element
  // keeps `Element.prototype`, so the accessors also sit there and answer only
  // for a template in the HTML namespace.
  function templateLower(text) {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }
  function templateMode(value) {
    if (value === null) return '';
    var lower = templateLower(value);
    return lower === OPEN || lower === CLOSED ? lower : '';
  }
  function templateReflect(prototype) {
    if (prototype === null || typeof prototype !== 'object') return;
    Object.defineProperty(prototype, 'shadowRootMode', {
      get: function () {
        if (!isTemplateHost(this)) return undefined;
        return templateMode(this.getAttribute('shadowrootmode'));
      },
      set: function (value) {
        if (!isTemplateHost(this)) return;
        this.setAttribute('shadowrootmode', String(value));
      },
      enumerable: true, configurable: true
    });
    Object.defineProperty(prototype, 'shadowRootSlotAssignment', {
      get: function () {
        if (!isTemplateHost(this)) return undefined;
        var value = this.getAttribute('shadowrootslotassignment');
        return value !== null && templateLower(value) === 'manual' ? 'manual' : 'named';
      },
      set: function (value) {
        if (!isTemplateHost(this)) return;
        this.setAttribute('shadowrootslotassignment', String(value));
      },
      enumerable: true, configurable: true
    });
    [['shadowRootDelegatesFocus', 'shadowrootdelegatesfocus'],
     ['shadowRootClonable', 'shadowrootclonable'],
     ['shadowRootSerializable', 'shadowrootserializable']].forEach(function (pair) {
      var idl = pair[0];
      var attr = pair[1];
      Object.defineProperty(prototype, idl, {
        get: function () {
          if (!isTemplateHost(this)) return undefined;
          return this.hasAttribute(attr);
        },
        set: function (value) {
          if (!isTemplateHost(this)) return;
          if (value) this.setAttribute(attr, '');
          else this.removeAttribute(attr);
        },
        enumerable: true, configurable: true
      });
    });
  }
  function isTemplateHost(element) {
    return element !== null && typeof element === 'object' && element.nodeType === 1 &&
      element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      element.localName === 'template';
  }
  templateReflect(Element.prototype);
  if (typeof globalThis.HTMLTemplateElement === 'function') {
    templateReflect(globalThis.HTMLTemplateElement.prototype);
  }

