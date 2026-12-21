  // HTMLTemplateElement's declarative shadow root attributes. A parsed element
  // keeps `Element.prototype`, so the accessors also sit there and answer only
  // for a template in the HTML namespace.
  function templateLower(text: unknown): string {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }
  function templateMode(value: unknown): string {
    if (value === null) return '';
    var lower = templateLower(value);
    return lower === OPEN || lower === CLOSED ? lower : '';
  }
  function templateReflect(prototype: object): void {
    if (prototype === null || typeof prototype !== 'object') return;
    Object.defineProperty(prototype, 'shadowRootMode', {
      get: function (this: ShadowElement) {
        if (!isTemplateHost(this)) return undefined;
        return templateMode(this.getAttribute('shadowrootmode'));
      },
      set: function (this: ShadowElement, value: unknown) {
        if (!isTemplateHost(this)) return;
        this.setAttribute('shadowrootmode', String(value));
      },
      enumerable: true, configurable: true
    });
    Object.defineProperty(prototype, 'shadowRootSlotAssignment', {
      get: function (this: ShadowElement) {
        if (!isTemplateHost(this)) return undefined;
        var value = this.getAttribute('shadowrootslotassignment');
        return value !== null && templateLower(value) === 'manual' ? 'manual' : 'named';
      },
      set: function (this: ShadowElement, value: unknown) {
        if (!isTemplateHost(this)) return;
        this.setAttribute('shadowrootslotassignment', String(value));
      },
      enumerable: true, configurable: true
    });
    ([['shadowRootDelegatesFocus', 'shadowrootdelegatesfocus'],
     ['shadowRootClonable', 'shadowrootclonable'],
     ['shadowRootSerializable', 'shadowrootserializable']] as Array<[string, string]>).forEach(function (pair) {
      var idl = pair[0];
      var attr = pair[1];
      Object.defineProperty(prototype, idl, {
        get: function (this: ShadowElement) {
          if (!isTemplateHost(this)) return undefined;
          return this.hasAttribute(attr);
        },
        set: function (this: ShadowElement, value: unknown) {
          if (!isTemplateHost(this)) return;
          if (value) this.setAttribute(attr, '');
          else this.removeAttribute(attr);
        },
        enumerable: true, configurable: true
      });
    });
  }
  function isTemplateHost(element: unknown): boolean {
    var el = element as ShadowElement;
    return element !== null && typeof element === 'object' && el.nodeType === 1 &&
      el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      el.localName === 'template';
  }
  templateReflect(Element.prototype);
  if (typeof globalThis.HTMLTemplateElement === 'function') {
    templateReflect(globalThis.HTMLTemplateElement.prototype);
  }

