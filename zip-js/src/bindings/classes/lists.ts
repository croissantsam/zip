      if (node.nodeType === 1) {
        var found = typeof node.getAttributeNS === 'function'
          ? node.getAttributeNS!(null, 'id')
          : node.getAttribute!('id');
        if (found === id) {
          return node;
        }
      }
      if (node.firstChild !== null) {
        node = node.firstChild;
        continue;
      }
      while (node !== null && node !== root && node.nextSibling === null) {
        node = node.parentNode;
      }
      node = node === null || node === root ? null : node.nextSibling;
    }
    return null;
  }

  Object.defineProperty(DocumentFragment.prototype, 'getElementById', {
    value: function getElementById(id: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'getElementById': 1 argument required.");
      }
      return elementByIdIn(this, String(id));
    },
    writable: true, enumerable: true, configurable: true
  });
  Element.prototype = Object.create(Node.prototype);
  Object.defineProperty(Element.prototype, 'constructor', {
    value: Element, writable: true, configurable: true
  });
  // A parsed element keeps `Element.prototype`, so its class string asks the
  // interface of its local name. An element the creators adopted has the
  // interface prototype, whose own tag wins over this getter.
  Object.defineProperty(Element.prototype, Symbol.toStringTag, {
    get: function () {
      if (this === null || typeof this !== 'object') return 'Element';
      if (this.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
          this.namespaceURI !== 'http://www.w3.org/2000/svg') return 'Element';
      var lookup = globalThis.__zipElementInterfaceConstructor;
      if (typeof lookup !== 'function') return 'Element';
      var found = (lookup as (value: unknown) => { name?: unknown } | null)(this);
      return found === null ? 'Element' : String(found.name);
    },
    configurable: true
  });
  // The six child methods are unscopable, so a name in scope never hides them
  // inside a `with` block, as the DOM standard says. A case checks the table
  // and then calls the methods from an `onclick` attribute.
  var UNSCOPABLE = ['before', 'after', 'replaceWith', 'remove', 'prepend', 'append'];
  var unscopables = Object.create(null);
  for (var slot = 0; slot < UNSCOPABLE.length; slot++) {
    unscopables[UNSCOPABLE[slot]!] = true;
  }
  Object.defineProperty(Element.prototype, Symbol.unscopables, {
    value: Object.freeze(unscopables), configurable: true
  });
  Comment.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Comment.prototype, 'constructor', {
    value: Comment, writable: true, configurable: true
  });
  Object.defineProperty(Comment.prototype, Symbol.toStringTag, {
    value: 'Comment', configurable: true
  });
  Text.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Text.prototype, 'constructor', {
    value: Text, writable: true, configurable: true
  });
  Object.defineProperty(Text.prototype, Symbol.toStringTag, {
    value: 'Text', configurable: true
  });
  // A CDATA section is character data with its own node type, and the standard
  // puts it below `Text`, so a section keeps `splitText` and the rest.
  function CDATASection() { throw new TypeError('Illegal constructor'); }
  CDATASection.prototype = Object.create(Text.prototype);
  Object.defineProperty(CDATASection.prototype, 'constructor', {
    value: CDATASection, writable: true, configurable: true
  });
  Object.defineProperty(CDATASection.prototype, Symbol.toStringTag, {
    value: 'CDATASection', configurable: true
  });

  function rememberCharacterData(node: NodeRecord, text: unknown, stored: unknown): void {
    Object.defineProperty(node, '__zipData', {
      value: text, writable: true, enumerable: false, configurable: true
    });
    Object.defineProperty(node, '__zipStored', {
      value: stored, writable: true, enumerable: false, configurable: true
    });
  }
  function characterData(node: NodeRecord): string {
    var stored: unknown = globalThis.__zipNodeRead(node, 'nodeValue');
    if (stored === undefined || stored === null) {
      stored = '';
    }
    if (Object.prototype.hasOwnProperty.call(node, '__zipData') && node.__zipStored === stored) {
      return node.__zipData as string;
    }
    rememberCharacterData(node, stored, stored);
    return stored as string;
  }
  function setCharacterData(node: NodeRecord, text: string): void {
    globalThis.__zipSetData(node, text);
    var stored: unknown = globalThis.__zipNodeRead(node, 'nodeValue');
    rememberCharacterData(node, text, stored === undefined || stored === null ? '' : stored as string);
  }
  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }
  function indexSizeError(): Error {
    return new (DOMException as unknown as new (message: string, name: string) => Error)(
      'The offset is larger than the data length.', 'IndexSizeError'
    );
  }
  function editData(node: NodeRecord, offset: number, count: number, data: string): void {
    var text = characterData(node);
    if (offset > text.length) {
      throw indexSizeError();
    }
    var end = Math.min(offset + count, text.length);
    setCharacterData(node, text.substring(0, offset) + data + text.substring(end));
  }
  function requireArguments(name: string, required: number, given: number): void {
