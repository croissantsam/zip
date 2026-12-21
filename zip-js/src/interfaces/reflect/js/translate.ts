  // ----- `translate`: a boolean that reads the attribute and inherits -----

  // The translation mode of an element: its own `translate` attribute when it
  // names `yes` or `no`, otherwise the mode of its parent element; a node
  // that is not an element ends the walk and gives translate-enabled. A
  // shadow root, a fragment and a document are not elements, so the walk
  // stops there and does not cross to the host.
  function translationMode(element: ReflectElement): boolean {
    var node: ReflectElement | null | undefined = element;
    for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
      if (node.nodeType !== 1) break;
      var raw: string | null | undefined = typeof node.getAttribute === 'function'
        ? node.getAttribute('translate') : null;
      if (raw !== null && raw !== undefined) {
        var value = asciiLower(String(raw));
        // The empty string maps to the `yes` state, as the standard says.
        if (value === 'yes' || value === '') return true;
        if (value === 'no') return false;
      }
      node = node.parentNode;
    }
    return true;
  }

  Object.defineProperty(Element.prototype, 'translate', {
    configurable: true,
    enumerable: true,
    get: function (this: Element) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return undefined;
      if (this.namespaceURI !== XHTML) return undefined;
      return translationMode(this);
    },
    set: function (this: Element, value: unknown) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
      if (this.namespaceURI !== XHTML) return;
      writeReflected(this, 'translate', value ? 'yes' : 'no');
    }
  });

