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
    value: 'Document',
    configurable: true,
  });
  // `document.caretPositionFromPoint` and `caretRangeFromPoint` read the
  // SVG text layout of the page when a text element is under the point.
  Object.defineProperty(Document.prototype, 'caretPositionFromPoint', {
    value: function (x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'caretRangeFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      var position = globalThis.__zipSvgCaretFromPoint(Number(x), Number(y)) as {
        offsetNode: Node;
        offset: number;
      } | null;
      if (position === null) return null;
      var range = this.createRange();
      range.setStart(position.offsetNode, position.offset);
      range.setEnd(position.offsetNode, position.offset);
      return range;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgElementFromPoint !== 'function') return null;
      return globalThis.__zipSvgElementFromPoint(this, Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'elementsFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof globalThis.__zipSvgElementsFromPoint !== 'function') return [];
      return globalThis.__zipSvgElementsFromPoint(this, Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'scrollingElement', {
    get: function (this: Document) {
      if (this.compatMode === 'BackCompat') return this.body || this.documentElement;
      return this.documentElement || this.body;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'forms', {
    get: function (this: Document) {
      return globalThis.__zipDocumentForms(this);
    },
    configurable: true,
  });
  // `document.scripts` is the live collection of the script elements.
  Object.defineProperty(Document.prototype, 'scripts', {
    get: function (this: Document) {
      return globalThis.__zipDocumentScripts(this);
    },
    configurable: true,
  });
  // `document.all` is the legacy HTMLAllCollection of the document.
  Object.defineProperty(Document.prototype, 'all', {
    get: function (this: Document) {
      return typeof globalThis.__zipDocumentAll === 'function'
        ? globalThis.__zipDocumentAll(this)
        : undefined;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.currentScript` is the script that is running right now, or null.
  Object.defineProperty(Document.prototype, 'currentScript', {
    get: function (this: Document) {
      return typeof globalThis.__zipCurrentScriptOf === 'function'
        ? globalThis.__zipCurrentScriptOf(this)
        : null;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.styleSheets` lists the active style sheets of the document.
  Object.defineProperty(Document.prototype, 'styleSheets', {
    get: function (this: Document) {
      return typeof globalThis.__zipDocumentStyleSheets === 'function'
        ? globalThis.__zipDocumentStyleSheets(this)
        : [];
    },
    enumerable: true,
    configurable: true,
  });

  interface FontFaceRecord {
    family: string;
    style: string;
    weight: string;
    stretch: string;
    unicodeRange: string;
    variant: string;
    featureSettings: string;
    variationSettings: string;
    display: string;
    ascentOverride: string;
    descentOverride: string;
    lineGapOverride: string;
    status: string;
    loaded: Promise<FontFaceRecord>;
    __zipSource: string;
    __zipBuffer: ArrayBuffer | null;
    __zipLoading: Promise<FontFaceRecord> | undefined;
    __zipResolveLoaded: ((face: FontFaceRecord) => void) | null | undefined;
    __zipDocument?: FontDocumentLike;
  }
  interface FontDescriptors {
    style?: unknown;
    weight?: unknown;
    stretch?: unknown;
    unicodeRange?: unknown;
    variant?: unknown;
    featureSettings?: unknown;
    variationSettings?: unknown;
    display?: unknown;
    ascentOverride?: unknown;
    descentOverride?: unknown;
    lineGapOverride?: unknown;
  }
  interface FontDocumentLike {
    querySelectorAll?: (selector: string) => ArrayLike<{ textContent?: string | null }>;
    baseURI?: string;
    URL?: string;
  }
  interface FontFaceSetRecord {
    __zipFaces: FontFaceRecord[];
    __zipReady: Promise<FontFaceSetRecord>;
    status: string;
    __zipScanDocument?: (doc: FontDocumentLike) => void;
    add: (face: FontFaceRecord) => FontFaceSetRecord;
    load: () => Promise<FontFaceRecord[]>;
  }
  var FONT_SETS = new WeakMap<object, FontFaceSetRecord>();
  var MATH_FONT_REQUESTS: Record<string, Promise<unknown>> = {};
  function fontFamilyKey(family: unknown) {
    return String(family)
      .replace(/^[\s"']+|[\s"']+$/g, '')
      .toLowerCase();
  }
  function fontSourceUrl(face: {
    __zipSource?: unknown;
    __zipDocument?: FontDocumentLike;
  }): string | null {
    var source = String(face.__zipSource || '');
    var match = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(source);
    if (match === null) return null;
    var raw = (
      match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3]
    )!.trim();
    if (raw === '' || raw.slice(0, 5).toLowerCase() === 'data:') return null;
    var doc: FontDocumentLike | undefined = face.__zipDocument || globalThis.document;
    var base = ((doc && (doc.baseURI || doc.URL)) ||
      (globalThis.location && globalThis.location.href) ||
      '') as string;
    try {
      return new URL(raw, base).href;
    } catch (error) {
      return raw;
    }
  }
  function parseLoadedFont(face: FontFaceRecord, buffer: ArrayBuffer | null) {
    if (
      buffer === null ||
      buffer === undefined ||
      typeof globalThis.__zipParseMathFont !== 'function'
    ) {
      return;
    }
    try {
      var metrics = globalThis.__zipParseMathFont(new Uint8Array(buffer));
      if (metrics === null || metrics === undefined) return;
      if (!(globalThis as unknown as { __zipMathFonts?: unknown }).__zipMathFonts)
        (globalThis as unknown as { __zipMathFonts: unknown }).__zipMathFonts = {};
      (globalThis as unknown as { __zipMathFonts: Record<string, unknown> }).__zipMathFonts[
        fontFamilyKey(face.family)
      ] = metrics;
      var url = fontSourceUrl(face);
      if (url !== null) MATH_FONT_REQUESTS[url] = Promise.resolve(metrics);
    } catch (error) {}
  }
  // `FontFace` and `FontFaceSet`: the font faces of a document. A face starts
  // unloaded; its `load()` settles after a microtask and asks the host to
  // register the face when a hook exists. The set is iterable, so `loadAllFonts`
  // can map over `document.fonts`.
  function loadFace(face: FontFaceRecord): Promise<FontFaceRecord> {
    if (face.status === 'loaded') return face.loaded;
    if (face.__zipLoading !== undefined) return face.__zipLoading;
    face.status = 'loading';
    face.__zipLoading = new Promise<FontFaceRecord>(function (resolve) {
      var settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        face.status = 'loaded';
        if (typeof globalThis.__zipFontFaceLoaded === 'function') {
          try {
            globalThis.__zipFontFaceLoaded(face);
          } catch (error) {}
        }
        if (face.__zipResolveLoaded) face.__zipResolveLoaded(face);
        resolve(face);
      }
      if (face.__zipBuffer) {
        void Promise.resolve().then(function () {
          parseLoadedFont(face, face.__zipBuffer);
          finish();
        });
        return;
      }
      var url = fontSourceUrl(face);
      if (url === null || typeof fetch !== 'function') {
        void Promise.resolve().then(finish);
        return;
      }
      var pending = MATH_FONT_REQUESTS[url];
      if (pending !== undefined) {
        pending.then(finish, finish);
        return;
      }
      var request: Promise<ArrayBuffer>;
      try {
        request = fetch(url).then(function (response) {
          if (!response || !response.ok) throw new Error('font fetch failed');
          return response.arrayBuffer();
        });
      } catch (error) {
        void Promise.resolve().then(finish);
        return;
      }
      MATH_FONT_REQUESTS[url] = request;
      request.then(function (buffer) {
        parseLoadedFont(face, buffer);
        finish();
      }, finish);
    });
    return face.__zipLoading;
  }
  function FontFace(
    this: FontFaceRecord,
    family: unknown,
    source: unknown,
    descriptors?: FontDescriptors | null,
  ) {
    if (!(this instanceof FontFace)) {
      throw new TypeError("Failed to construct 'FontFace': Please use the 'new' operator.");
    }
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'FontFace': 2 arguments are required.");
    }
    var name = String(family).replace(/^[\s"']+|[\s"']+$/g, '');
    if (name === '') {
      throw new SyntaxError("Failed to construct 'FontFace': family is empty.");
    }
    var text = '';
    var buffer = null;
    if (typeof source === 'string') {
      text = source;
    } else if (
      source !== null &&
      typeof source === 'object' &&
      (typeof (source as { byteLength?: unknown }).byteLength === 'number' ||
        source instanceof ArrayBuffer)
    ) {
      if (source instanceof ArrayBuffer) buffer = source;
      else if ((source as { buffer?: unknown }).buffer instanceof ArrayBuffer) {
        buffer = new Uint8Array(
          (source as { buffer: ArrayBuffer }).buffer,
          (source as { byteOffset?: number }).byteOffset || 0,
          (source as { byteLength: number }).byteLength,
        ).slice().buffer;
      }
      text = 'url(data:font/woff;base64,)';
    } else {
      throw new TypeError("Failed to construct 'FontFace': source is not a valid source.");
    }
    this.family = name;
    this.__zipSource = text;
    this.__zipBuffer = buffer;
    var desc: FontDescriptors =
      descriptors !== null && typeof descriptors === 'object' ? descriptors : {};
    this.style = desc.style !== undefined ? String(desc.style) : 'normal';
    this.weight = desc.weight !== undefined ? String(desc.weight) : 'normal';
    this.stretch = desc.stretch !== undefined ? String(desc.stretch) : 'normal';
    this.unicodeRange = desc.unicodeRange !== undefined ? String(desc.unicodeRange) : 'U+0-10FFFF';
    this.variant = desc.variant !== undefined ? String(desc.variant) : 'normal';
    this.featureSettings =
      desc.featureSettings !== undefined ? String(desc.featureSettings) : 'normal';
    this.variationSettings =
      desc.variationSettings !== undefined ? String(desc.variationSettings) : 'normal';
    this.display = desc.display !== undefined ? String(desc.display) : 'auto';
    this.ascentOverride =
      desc.ascentOverride !== undefined ? String(desc.ascentOverride) : 'normal';
    this.descentOverride =
      desc.descentOverride !== undefined ? String(desc.descentOverride) : 'normal';
    this.lineGapOverride =
      desc.lineGapOverride !== undefined ? String(desc.lineGapOverride) : 'normal';
    this.status = 'unloaded';
    this.__zipLoading = undefined;
    var resolveLoaded: ((face: FontFaceRecord) => void) | null = null;
    var self = this;
    this.loaded = new Promise<FontFaceRecord>(function (resolve) {
      resolveLoaded = resolve;
      if (self.status === 'loaded') resolve(self);
    });
    this.__zipResolveLoaded = resolveLoaded;
  }
  FontFace.prototype.load = function (this: FontFaceRecord) {
    return loadFace(this);
  };
  Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
    value: 'FontFace',
    configurable: true,
  });
  if (typeof globalThis.FontFace !== 'function')
    (globalThis as unknown as { FontFace: unknown }).FontFace = FontFace;
  function FontFaceSet(this: FontFaceSetRecord) {
    this.__zipFaces = [];
    this.__zipReady = Promise.resolve(this);
    this.status = 'loaded';
  }
  Object.defineProperty(FontFaceSet.prototype, 'size', {
    get: function (this: FontFaceSetRecord) {
      return this.__zipFaces.length;
    },
    configurable: true,
  });
  Object.defineProperty(FontFaceSet.prototype, 'ready', {
    get: function (this: FontFaceSetRecord) {
      if (this.__zipFaces.length === 0) return Promise.resolve(this);
      return this.load().then(function (this: FontFaceSetRecord) {
        return this;
      });
    },
    configurable: true,
  });
  FontFaceSet.prototype.__zipScanDocument = function (
    this: FontFaceSetRecord,
    doc: FontDocumentLike,
  ) {
    var nodes = doc.querySelectorAll ? doc.querySelectorAll('style') : [];
    for (var index = 0; index < nodes.length; index++) {
      var text = typeof nodes[index]!.textContent === 'string' ? nodes[index]!.textContent! : '';
      var facePattern = /@font-face\s*\{([^}]*)\}/gi;
      var faceMatch;
      while ((faceMatch = facePattern.exec(text)) !== null) {
        var body = faceMatch[1]!;
        var familyMatch = /font-family\s*:\s*([^;]+)/i.exec(body);
        var sourceMatch = /src\s*:\s*([^;]+)/i.exec(body);
        if (familyMatch === null || sourceMatch === null) continue;
        var family: string | null = familyMatch[1]!.replace(/^[\s"']+|[\s"']+$/g, '');
        if (family === '') continue;
        var urlMatch = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(sourceMatch[1]!);
        if (urlMatch === null) continue;
        var raw = (
          urlMatch[1] !== undefined
            ? urlMatch[1]
            : urlMatch[2] !== undefined
              ? urlMatch[2]
              : urlMatch[3]
        )!.trim();
        if (raw === '') continue;
        var base = (doc.baseURI ||
          doc.URL ||
          (globalThis.location && globalThis.location.href) ||
          '') as string;
        var resolved;
        try {
          resolved = new URL(raw, base).href;
        } catch (error) {
          resolved = raw;
        }
        for (var old = 0; old < this.__zipFaces.length; old++) {
          if (
            this.__zipFaces[old]!.family === family &&
            this.__zipFaces[old]!.__zipSource === 'url("' + resolved + '")'
          ) {
            family = null;
            break;
          }
        }
        if (family === null) continue;
        var face = new (FontFace as unknown as new (
          family: string,
          source: string,
        ) => FontFaceRecord)(family, 'url("' + resolved + '")');
        face.__zipDocument = doc;
        this.add(face);
      }
    }
  };
  FontFaceSet.prototype.add = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    if (face !== null && typeof face === 'object' && this.__zipFaces.indexOf(face) < 0) {
      this.__zipFaces.push(face);
    }
    return this;
  };
  FontFaceSet.prototype.delete = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    var at = this.__zipFaces.indexOf(face);
    if (at < 0) return false;
    this.__zipFaces.splice(at, 1);
    return true;
  };
  FontFaceSet.prototype.has = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    return this.__zipFaces.indexOf(face) >= 0;
  };
  FontFaceSet.prototype.clear = function (this: FontFaceSetRecord) {
    this.__zipFaces.length = 0;
  };
  FontFaceSet.prototype.forEach = function (
    this: FontFaceSetRecord,
    callback: (face: FontFaceRecord, key: FontFaceRecord, set: FontFaceSetRecord) => void,
    thisArg?: unknown,
  ) {
    var faces = this.__zipFaces.slice();
    for (var index = 0; index < faces.length; index += 1) {
      callback.call(thisArg, faces[index]!, faces[index]!, this);
    }
  };
  FontFaceSet.prototype.values = function (this: FontFaceSetRecord) {
    return this.__zipFaces.slice()[Symbol.iterator]();
  };
  FontFaceSet.prototype.keys = FontFaceSet.prototype.values;
  FontFaceSet.prototype.entries = function (this: FontFaceSetRecord) {
    var out: Array<[FontFaceRecord, FontFaceRecord]> = [];
    var faces = this.__zipFaces;
    for (var index = 0; index < faces.length; index += 1) {
      out.push([faces[index]!, faces[index]!]);
    }
    return out[Symbol.iterator]();
  };
  FontFaceSet.prototype[Symbol.iterator] = FontFaceSet.prototype.values;
  FontFaceSet.prototype.load = function (this: FontFaceSetRecord) {
    var faces = this.__zipFaces.slice();
    var loads: Array<Promise<FontFaceRecord>> = [];
    for (var index = 0; index < faces.length; index += 1) {
      loads.push(loadFace(faces[index]!));
    }
    return Promise.all(loads);
  };
  FontFaceSet.prototype.check = function () {
    return true;
  };
  FontFaceSet.prototype.addEventListener = function () {};
  FontFaceSet.prototype.removeEventListener = function () {};
  FontFaceSet.prototype.dispatchEvent = function () {
    return true;
  };
  // `document.fonts` is the font face set of the document. Fonts are
  // available as soon as the document loads, so `ready` is resolved.
  Object.defineProperty(Document.prototype, 'fonts', {
    get: function (this: FontDocumentLike) {
      var existing = FONT_SETS.get(this);
      if (existing !== undefined) {
        if (typeof existing.__zipScanDocument === 'function') existing.__zipScanDocument(this);
        return existing;
      }
      var faceSet = new (FontFaceSet as unknown as new () => FontFaceSetRecord)();
      if (typeof faceSet.__zipScanDocument === 'function') faceSet.__zipScanDocument(this);
      FONT_SETS.set(this, faceSet);
      return faceSet;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.images` is the live collection of the image elements.
  Object.defineProperty(Document.prototype, 'images', {
    get: function () {
      return typeof globalThis.__zipDocumentImages === 'function'
        ? globalThis.__zipDocumentImages(this)
        : null;
    },
    configurable: true,
  });
  // `document.links` is the live collection of `a` and `area` elements that
  // hold an `href` attribute.
  Object.defineProperty(Document.prototype, 'links', {
    get: function () {
      return typeof globalThis.__zipDocumentLinks === 'function'
        ? globalThis.__zipDocumentLinks(this)
        : null;
    },
    configurable: true,
  });
  // `document.embeds` and `document.plugins` are the same live collection of
  // the embed elements of the document.
  Object.defineProperty(Document.prototype, 'embeds', {
    get: function () {
      return typeof globalThis.__zipDocumentEmbeds === 'function'
        ? globalThis.__zipDocumentEmbeds(this)
        : null;
    },
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'plugins', {
    get: function () {
      return typeof globalThis.__zipDocumentEmbeds === 'function'
        ? globalThis.__zipDocumentEmbeds(this)
        : null;
    },
    configurable: true,
  });

  // `document.designMode` is a state of one document: `off` until a script
  // turns it on, and a value other than `on` or `off` is ignored. The command

  // API reads it, and an editing command runs only while it is on.
  var DESIGN_MODE = new WeakMap();
  var COMMANDS: Record<string, boolean> = {
    delete: true,
    forwarddelete: true,
    inserthtml: true,
    inserttext: true,
    insertparagraph: true,
    insertlinebreak: true,
    undo: true,
    redo: true,
    selectall: true,
    bold: true,
    italic: true,
    underline: true,
    strikethrough: true,
    subscript: true,
    superscript: true,
    createlink: true,
    unlink: true,
    formatblock: true,
    indent: true,
    outdent: true,
    copy: true,
    cut: true,
    paste: true,
  };
  Object.defineProperty(Document.prototype, 'designMode', {
    get: function (this: Document) {
      return DESIGN_MODE.get(this) === true ? 'on' : 'off';
    },
    set: function (this: Document, value: unknown) {
      var text = String(value).toLowerCase();
      if (text === 'on') DESIGN_MODE.set(this, true);
      else if (text === 'off') DESIGN_MODE.set(this, false);
    },
    configurable: true,
  });
  globalThis.__zipDesignMode = function (document: Document): boolean {
    return DESIGN_MODE.get(document) === true;
  } as unknown as (...args: unknown[]) => unknown;
  // The command API belongs to an HTML document alone: another document
  // throws `InvalidStateError`, as the standard says.
  function requireHtmlDocument(document: Document): void {
    if (document.contentType !== 'text/html') {
      throw new DOMException('The document is not an HTML document', 'InvalidStateError');
    }
  }
  Document.prototype.queryCommandSupported = function (this: Document, command: unknown) {
    requireHtmlDocument(this);
    return COMMANDS[String(command).toLowerCase()] === true;
  };
  Document.prototype.queryCommandEnabled = function (this: Document, command: unknown) {
    requireHtmlDocument(this);
    var name = String(command).toLowerCase();
    if (COMMANDS[name] !== true) return false;
    if (DESIGN_MODE.get(this) === true) return true;
    return focusedControl(this) !== null;
  };

  // The text control that has the focus of a document, or null. The focus
  // state belongs to `interfaces`, so the read goes through its hook.
  function focusedControl(document: Document):
    | (Element & {
        value?: unknown;
        selectionStart?: number | null;
        selectionEnd?: number | null;
        setRangeText?: (...args: unknown[]) => unknown;
        select?: () => unknown;
      })
    | null {
    var active = (
      typeof globalThis.__zipActiveElement === 'function'
        ? globalThis.__zipActiveElement(document)
        : null
    ) as
      | (Element & {
          value?: unknown;
          selectionStart?: number | null;
          selectionEnd?: number | null;
          setRangeText?: (...args: unknown[]) => unknown;
          select?: () => unknown;
        })
      | null;
    if (active === null || active === undefined || active === document.body) return null;
    return active.localName === 'input' || active.localName === 'textarea' ? active : null;
  }

  // `execCommand('delete')`: the selection goes, or the character before the
  // caret of a focused text control.
  globalThis.__zipDeleteSelection = function (document: Document): boolean {
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    if (selection === null || selection === undefined) return false;
    if (selection.isCollapsed === true) {
      var control = focusedControl(document);
      if (control === null) return false;
      var value = String(control.value);
      var start = control.selectionStart === null ? value.length : control.selectionStart!;
      var end = control.selectionEnd === null ? value.length : control.selectionEnd!;
      if (start === end) {
        if (start === 0) return false;
        control.setRangeText!('', start - 1, end, 'end');
      } else {
        control.setRangeText!('', start, end, 'end');
      }
      return true;
    }
    selection.deleteFromDocument();
    return true;
  } as unknown as (...args: unknown[]) => unknown;

  // `execCommand('insertHTML')`: a focused text control takes the text of the
  // markup, and a design-mode document takes its nodes at the selection.
  globalThis.__zipInsertHTML = function (document: Document, html: unknown): unknown {
    var text = String(html);
    var parsed: Document | null = null;
    try {
      if (typeof globalThis.DOMParser === 'function') {
        parsed = new globalThis.DOMParser().parseFromString(text, 'text/html');
      }
    } catch (error) {
      parsed = null;
    }
    var control = focusedControl(document);
    if (control !== null) {
      var plain = parsed === null || parsed.body === null ? text : parsed.body.textContent;
      return globalThis.__zipInsertText(control, plain === null ? '' : String(plain));
    }
    if (DESIGN_MODE.get(document) !== true) return false;
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    if (selection === null || selection === undefined || selection.rangeCount === 0) return false;
    var body = parsed === null ? null : parsed.body;
    if (body === null) return false;
    var range = selection.getRangeAt(0);
    range.deleteContents();
    var fragment = document.createDocumentFragment();
    while (body.firstChild !== null) fragment.appendChild(body.firstChild);
    range.insertNode(fragment);
    return true;
  } as unknown as (...args: unknown[]) => unknown;

  // `execCommand('selectAll')`: the value of a focused text control, or the
  // contents of the topmost modal dialog, or the body of the document.
  globalThis.__zipSelectAll = function (document: Document): boolean {
    var control = focusedControl(document);
    if (control !== null) {
      control.select!();
      return true;
    }
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    var body = document.body;
    if (selection === null || selection === undefined || body === null) return false;
    var target = body;
    var topLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(topLayer)) {
      for (var index = topLayer.length - 1; index >= 0; index--) {
        var dialog = topLayer[index] as Element | null | undefined;
        if (
          dialog !== null &&
          dialog !== undefined &&
          dialog.isConnected === true &&
          dialog.ownerDocument === document &&
          typeof dialog.matches === 'function' &&
          dialog.matches(':modal') === true
        ) {
          target = dialog as HTMLElement;
          break;
        }
      }
    }
    var range = document.createRange();
    range.selectNodeContents(target);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } as unknown as (...args: unknown[]) => unknown;

  (globalThis as unknown as { Document: unknown }).Document = Document;
  // The HTML standard keeps HTMLDocument as a legacy alias of Document.
  (globalThis as unknown as { HTMLDocument: unknown }).HTMLDocument = Document;

  // An XML document made by `createDocument` has its own interface, and it is
  // the prototype the DOM standard gives it.
  function XMLDocument() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(XMLDocument.prototype, Document.prototype);
  Object.defineProperty(XMLDocument.prototype, Symbol.toStringTag, {
    value: 'XMLDocument',
    configurable: true,
  });
  (globalThis as unknown as { XMLDocument: unknown }).XMLDocument = XMLDocument;

  // A doctype wrapper carries no part of its own, so the three getters read one
  // host function. `Symbol.hasInstance` follows `nodeType`, because a doctype
  // reaches the page through `firstChild` as well as through `document.doctype`.
  function DocumentType() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(DocumentType.prototype, Node.prototype);
  Object.defineProperty(DocumentType.prototype, Symbol.toStringTag, {
    value: 'DocumentType',
    configurable: true,
  });
  ['name', 'publicId', 'systemId'].forEach(function (part) {
    Object.defineProperty(DocumentType.prototype, part, {
      get: function () {
        return globalThis.__zipDoctypePart(this, part);
      },
      configurable: true,
    });
  });
  Object.defineProperty(DocumentType, Symbol.hasInstance, {
    value: function (value: unknown) {
      return (
        typeof value === 'object' &&
        value !== null &&
        (value as { nodeType?: unknown }).nodeType === 10
      );
    },
    configurable: true,
  });
  (globalThis as unknown as { DocumentType: unknown }).DocumentType = DocumentType;

  // The implementation object is shared, so it copies the document that handed
  // it out onto the node it makes. `document.implementation` records it.
  ['createDocumentType', 'createDocument', 'createHTMLDocument'].forEach(function (name: string) {
    var prototype = DOMImplementation.prototype as unknown as Record<
      string,
      (this: { __zipDocument?: unknown }, ...args: unknown[]) => unknown
    >;
    var original = prototype[name]!;
    prototype[name] = function (this: { __zipDocument?: unknown }) {
      var result = original.apply(this, arguments as unknown as unknown[]) as {
        nodeType?: unknown;
        __zipOwner?: unknown;
      } | null;
      var owner = this.__zipDocument;
      if (
        owner !== undefined &&
        result !== null &&
        typeof result === 'object' &&
        result.nodeType === 10
      ) {
        result.__zipOwner = owner;
      }
      return result;
    };
  });

  // The document of a node is the root of its tree. A node that hangs under no
  // document root keeps the document that created it, which the creators below
  // record on the wrapper, and the page document is the last fallback.
  interface DocumentHostNode {
    nodeType: number;
    parentNode: DocumentHostNode | null;
    ownerDocument?: DocumentHostNode | null;
    __zipIsTemplateContents?: unknown;
    __zipOwner?: unknown;
  }
  interface BaseElementLike {
    namespaceURI?: unknown;
    getAttribute: (name: string) => string | null;
    __zipCSPBlockedBase?: unknown;
  }
  interface DocumentHostLike {
    URL: string;
    getElementsByTagName?: (name: string) => ArrayLike<BaseElementLike>;
    __zipFallbackBaseURL?: unknown;
    __zipBaseURL?: unknown;
    __zipDocumentURL?: unknown;
    __zipDomain?: unknown;
    __zipDefaultView?: unknown;
    __zipReferrer?: unknown;
    __zipAllowDeclarativeShadowRoots?: unknown;
    defaultView?: unknown;
  }
  function documentOf(node: DocumentHostNode): DocumentHostNode | null {
    if (node.nodeType === 9) {
      return null;
    }
    // Ownership follows the root of the tree, or the template-contents
    // fragment that holds the node. The creator or `adoptNode` notes that
    // owner on the root, so a child follows the root and not its own creator.
    var current = node;
    while (current !== null && current !== undefined) {
      if (current.__zipIsTemplateContents === true) {
        break;
      }
      var parent = current.parentNode;
      if (parent === null || parent === undefined) {
        break;
      }
      current = parent;
    }
    if (current !== null && current !== undefined && current.nodeType === 9) {
      return globalThis.__zipDocumentObject(current) as DocumentHostNode;
    }
    var owner = (current === null || current === undefined ? undefined : current.__zipOwner) as
      | DocumentHostNode
      | undefined;
    if (owner === undefined) {
      owner = node.__zipOwner as DocumentHostNode | undefined;
    }
    return owner === undefined ? (globalThis.document as unknown as DocumentHostNode) : owner;
  }

  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function (this: DocumentHostNode) {
      return documentOf(this);
    },
    configurable: true,
  });

  // The base URL of a document is the URL of its first HTML `<base>` element
  // with an `href`, resolved against the URL of the document. Without one it
  // is the URL a clone copied from its source, and last the URL of the
  // document itself. An XML `<base>` in no namespace is not an HTML one and
  // does not count.
  var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  function documentHref(document: DocumentHostLike): string | null {
    if (typeof document.getElementsByTagName !== 'function') {
      return null;
    }
    var bases = document.getElementsByTagName('base');
    for (var index = 0; index < bases.length; index++) {
      var element = bases[index]!;
      if (element.namespaceURI !== XHTML_NAMESPACE) {
        continue;
      }
      var href = element.getAttribute('href');
      if (href !== null) {
        return href;
      }
    }
    return null;
  }

  function resolveHref(href: string, base: string): string | null {
    if (typeof URL !== 'function') {
      return null;
    }
    try {
      return new URL(href, base).href;
    } catch (error) {
      return null;
    }
  }

  function documentBaseURL(document: DocumentHostLike): string {
    var fallback = (
      typeof document.__zipFallbackBaseURL === 'string'
        ? document.__zipFallbackBaseURL
        : document.URL
    ) as string;
    var copied = document.__zipBaseURL;
    var baseFallback = typeof copied === 'string' ? copied : fallback;
    if (typeof document.getElementsByTagName === 'function') {
      var bases = document.getElementsByTagName('base');
      for (var index = 0; index < bases.length; index++) {
        var element = bases[index]!;
        if (element.namespaceURI !== XHTML_NAMESPACE) continue;
        var href = element.getAttribute('href');
        if (href === null || href === undefined) continue;
        var resolved = resolveHref(href, baseFallback);
        if (resolved === null || /^(data|javascript):/i.test(resolved)) {
          return baseFallback;
        }
        var blockedKey = String(href);
        if (element.__zipCSPBlockedBase === blockedKey) continue;
        if (
          typeof globalThis.__zipCSPAllowFetch === 'function' &&
          typeof globalThis.__zipCSPHasPolicies === 'function' &&
          (globalThis.__zipCSPHasPolicies(document) as boolean) === true &&
          globalThis.__zipCSPAllowFetch(document, 'base-uri', resolved, {
            element: element,
            blockedURI: resolved,
          }) === false
        ) {
          try {
            element.__zipCSPBlockedBase = blockedKey;
          } catch (error) {}
          continue;
        }
        return resolved;
      }
    }
    return baseFallback;
  }

  Object.defineProperty(Node.prototype, 'baseURI', {
    get: function (this: DocumentHostNode & DocumentHostLike) {
      var document = (this.nodeType === 9 ? this : this.ownerDocument) as
        | DocumentHostLike
        | null
        | undefined;
      return !document ? null : documentBaseURL(document);
    },
    configurable: true,
  });

  // The page document is the document of the window. A document a script makes
  // has no browsing context, so its view is null. A document of an `iframe`
  // gets the window of its frame from the frame module, which knows the frame
  // that built it; the hook is absent in a realm without frames.
  Object.defineProperty(Document.prototype, 'defaultView', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDefaultView;
      if (stored !== null && stored !== undefined) {
        return stored;
      }
      if (this === globalThis.document) {
        return globalThis;
      }
      var read = globalThis.__zipDefaultViewOf;
      return typeof read === 'function' ? read(this) : null;
    },
    configurable: true,
  });

  // `document.domain` starts as the host of the URL of the document. A write
  // accepts the host or a suffix of it, as the origin relaxation does, and
  // refuses anything else with `SecurityError`.
  function documentHost(document: DocumentHostLike): string {
    if (typeof URL !== 'function') {
      return '';
    }
    try {
      return new URL(document.URL).hostname;
    } catch (error) {
      return '';
    }
  }

  Object.defineProperty(Document.prototype, 'domain', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDomain;
      return typeof stored === 'string' ? stored : documentHost(this);
    },
    set: function (this: DocumentHostLike, value: unknown) {
      var host = documentHost(this);
      var wanted = String(value);
      if (
        wanted !== host &&
        (host === '' ||
          host.length <= wanted.length ||
          host.slice(host.length - wanted.length - 1) !== '.' + wanted)
      ) {
        throw new DOMException('The domain is not a suffix of the host', 'SecurityError');
      }
      this.__zipDomain = wanted;
    },
    configurable: true,
  });

  // `document.referrer` is the address of the page that loaded this one. A
  // document that a host loaded with no referrer answers the empty string.
  Object.defineProperty(Document.prototype, 'referrer', {
    get: function (this: DocumentHostLike) {
      var noted = this.__zipReferrer;
      return typeof noted === 'string' ? noted : '';
    },
    configurable: true,
  });

  // A document cannot go through `Node.prototype.cloneNode`, which copies one
  // node into the tree it already belongs to. The copy of a document is a new
  // document root, so the host builds it.
  // The copy keeps the URL of the source and the base URL the source had when
  // the copy was made. That base URL is a snapshot: a later change to the
  // source leaves it alone, and a `<base>` inserted into the copy wins over it.
  Object.defineProperty(Document.prototype, 'cloneNode', {
    value: function (this: DocumentHostLike, deep: unknown) {
      var copy = globalThis.__zipCloneDocument(this, Boolean(deep)) as
        | (DocumentHostLike & {
            __zipDocumentURL?: unknown;
            __zipBaseURL?: unknown;
            __zipFallbackBaseURL?: unknown;
            __zipAllowDeclarativeShadowRoots?: unknown;
          })
        | null;
      if (copy !== null && copy !== undefined) {
        var url = this.__zipDocumentURL;
        if (typeof url === 'string') {
          copy.__zipDocumentURL = url;
        }
        copy.__zipBaseURL = documentBaseURL(this);
        if (typeof this.__zipFallbackBaseURL === 'string') {
          copy.__zipFallbackBaseURL = this.__zipFallbackBaseURL;
        }
        // A clone keeps the declarative shadow root opt-in of its source; the
        // page document, whose parser allows them, passes it on.
        copy.__zipAllowDeclarativeShadowRoots =
          this.__zipAllowDeclarativeShadowRoots === true ||
          (globalThis.document !== undefined && this === globalThis.document);
      }
      return copy;
    },
    writable: true,
    configurable: true,
  });

  // A document has focus only when it has a browsing context. A document made
  // by `createHTMLDocument` has no view, so it reports false.
  Object.defineProperty(Document.prototype, 'hasFocus', {
    value: function (this: DocumentHostLike) {
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    writable: true,
    configurable: true,
  });

  // `Document.parseHTMLUnsafe` parses a full document and lets its declarative
  // shadow roots attach, as the parser of a page does.
  if (
    typeof Document === 'function' &&
    typeof (Document as unknown as { parseHTMLUnsafe?: unknown }).parseHTMLUnsafe !== 'function'
  ) {
    Object.defineProperty(Document, 'parseHTMLUnsafe', {
      value: function (input: unknown) {
        var parsed = globalThis.__zipParseHTML(String(input));
        var doc = globalThis.__zipDocumentObject(parsed) as {
          __zipAllowDeclarativeShadowRoots?: unknown;
        };
        var url =
          globalThis.document && typeof globalThis.document.URL === 'string'
            ? globalThis.document.URL
            : '';
        Object.defineProperty(doc, '__zipDocumentURL', {
          value: url,
          configurable: true,
        });
        doc.__zipAllowDeclarativeShadowRoots = true;
        if (typeof globalThis.__zipAttachDeclarativeShadowRoots === 'function') {
          globalThis.__zipAttachDeclarativeShadowRoots([doc]);
        }
        return doc;
      },
      writable: true,
      configurable: true,
    });
  }
})();
