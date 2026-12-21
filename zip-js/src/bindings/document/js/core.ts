(function () {
  'use strict';

  if ((globalThis as unknown as { __zipDocumentClasses?: boolean }).__zipDocumentClasses === true) {
    return;
  }
  (globalThis as unknown as { __zipDocumentClasses: boolean }).__zipDocumentClasses = true;

  function Document() {
    if (new.target === undefined) {
      throw new TypeError("Document is not constructible without 'new'");
    }
    return globalThis.__zipNewDocument();
  }
  Object.setPrototypeOf(Document.prototype, Node.prototype);
  Object.defineProperty(Document.prototype, Symbol.toStringTag, {
    value: 'Document', configurable: true
  });
  // `document.caretPositionFromPoint` and `caretRangeFromPoint` read the
  // SVG text layout of the page when a text element is under the point.
  Object.defineProperty(Document.prototype, 'caretPositionFromPoint', {
    value: function (x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'caretRangeFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      var position = globalThis.__zipSvgCaretFromPoint(Number(x), Number(y)) as { offsetNode: Node; offset: number } | null;
      if (position === null) return null;
      var range = this.createRange();
      range.setStart(position.offsetNode, position.offset);
      range.setEnd(position.offsetNode, position.offset);
      return range;
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgElementFromPoint !== 'function') return null;
      return globalThis.__zipSvgElementFromPoint(this, Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'elementsFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgElementsFromPoint !== 'function') return [];
      return globalThis.__zipSvgElementsFromPoint(this, Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'scrollingElement', {
    get: function (this: Document) {
      if (this.compatMode === 'BackCompat') return this.body || this.documentElement;
      return this.documentElement || this.body;
    },
    enumerable: true, configurable: true
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'forms', {
    get: function (this: Document) { return globalThis.__zipDocumentForms(this); },
    configurable: true
  });
  // `document.scripts` is the live collection of the script elements.
  Object.defineProperty(Document.prototype, 'scripts', {
    get: function (this: Document) { return globalThis.__zipDocumentScripts(this); },
    configurable: true
  });
  // `document.all` is the legacy HTMLAllCollection of the document.
  Object.defineProperty(Document.prototype, 'all', {
    get: function (this: Document) {
      return typeof globalThis.__zipDocumentAll === 'function'
        ? globalThis.__zipDocumentAll(this) : undefined;
    },
    enumerable: true, configurable: true
  });
  // `document.currentScript` is the script that is running right now, or null.
  Object.defineProperty(Document.prototype, 'currentScript', {
    get: function (this: Document) {
      return typeof globalThis.__zipCurrentScriptOf === 'function'
        ? globalThis.__zipCurrentScriptOf(this) : null;
    },
    enumerable: true, configurable: true
  });
  // `document.styleSheets` lists the active style sheets of the document.
  Object.defineProperty(Document.prototype, 'styleSheets', {
    get: function (this: Document) {
      return typeof globalThis.__zipDocumentStyleSheets === 'function'
        ? globalThis.__zipDocumentStyleSheets(this) : [];
    },
    enumerable: true, configurable: true
  });
