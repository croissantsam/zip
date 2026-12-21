  // The reflected attributes of a form control. Each accessor lives on
  // `Element.prototype` and checks the tags that own the property, because a
  // parsed element keeps that prototype.
  function booleanAttribute(name: string, attribute: string, tags: Record<string, boolean> | null) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags![this.localName] !== true) return undefined;
      return this.hasAttribute(attribute);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags![this.localName] !== true) return;
      if (value) this.setAttribute(attribute, '');
      else this.removeAttribute(attribute);
    });
  }

  function stringAttribute(name: string, attribute: string, tags: Record<string, boolean> | null, fallback: unknown) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags![this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      return value === null ? fallback : String(value);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags![this.localName] !== true) return;
      this.setAttribute(attribute, String(value));
    });
  }

  function lengthAttribute(name: string, attribute: string, tags: Record<string, boolean> | null) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags![this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      if (value === null) return -1;
      var match = /^[ \t\n\f\r]*(\d+)/.exec(String(value));
      return match === null ? -1 : Number(match[1]);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags![this.localName] !== true) return;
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

