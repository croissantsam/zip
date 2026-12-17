//! The `document` object and its creator methods.
//!
//! See `super` for the feature-module contract.
//!
//! A document is a root of the store, and the store holds one root per
//! document: `document` is the page root and `document.implementation` can
//! make another one. The object of a document is built once per root, with the
//! same own methods, so every document of the page answers the same calls. The
//! getters read the root the property was taken from, and a call reads the
//! root of its receiver.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::support::*;
use super::wrapper;
use super::wrapper::*;
use v8::{
    FunctionCallbackArguments, Local, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::{Namespace, NodeId};

/// The JavaScript side of the document: the `Document` interface, the
/// `ownerDocument` getter and the tree roots.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipDocumentClasses === true) {
    return;
  }
  globalThis.__zipDocumentClasses = true;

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
    value: function (x, y) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'caretRangeFromPoint', {
    value: function (x, y) {
      if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
      var position = globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
      if (position === null) return null;
      var range = this.createRange();
      range.setStart(position.offsetNode, position.offset);
      range.setEnd(position.offsetNode, position.offset);
      return range;
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    value: function (x, y) {
      if (typeof globalThis.__zipSvgElementFromPoint !== 'function') return null;
      return globalThis.__zipSvgElementFromPoint(this, Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(Document.prototype, 'elementsFromPoint', {
    value: function (x, y) {
      if (typeof globalThis.__zipSvgElementsFromPoint !== 'function') return [];
      return globalThis.__zipSvgElementsFromPoint(this, Number(x), Number(y));
    },
    writable: true, configurable: true
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'scrollingElement', {
    get: function () {
      if (this.compatMode === 'BackCompat') return this.body || this.documentElement;
      return this.documentElement || this.body;
    },
    enumerable: true, configurable: true
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'forms', {
    get: function () { return globalThis.__zipDocumentForms(this); },
    configurable: true
  });
  // `document.scripts` is the live collection of the script elements.
  Object.defineProperty(Document.prototype, 'scripts', {
    get: function () { return globalThis.__zipDocumentScripts(this); },
    configurable: true
  });
  // `document.styleSheets` lists the active style sheets of the document.
  Object.defineProperty(Document.prototype, 'styleSheets', {
    get: function () {
      return typeof globalThis.__zipDocumentStyleSheets === 'function'
        ? globalThis.__zipDocumentStyleSheets(this) : [];
    },
    enumerable: true, configurable: true
  });
  var FONT_SETS = new WeakMap();
  var MATH_FONT_REQUESTS = {};
  function fontFamilyKey(family) {
    return String(family).replace(/^[\s"']+|[\s"']+$/g, '').toLowerCase();
  }
  function fontSourceUrl(face) {
    var source = String(face.__zipSource || '');
    var match = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(source);
    if (match === null) return null;
    var raw = (match[1] !== undefined ? match[1] :
      (match[2] !== undefined ? match[2] : match[3])).trim();
    if (raw === '' || raw.slice(0, 5).toLowerCase() === 'data:') return null;
    var doc = face.__zipDocument || globalThis.document;
    var base = doc && (doc.baseURI || doc.URL) || (globalThis.location && globalThis.location.href) || '';
    try { return new URL(raw, base).href; } catch (error) { return raw; }
  }
  function parseLoadedFont(face, buffer) {
    if (typeof globalThis.__zipFontDebugPrint === 'function') {
      globalThis.__zipFontDebugPrint('parse face=' + face.family + ' buffer=' +
        (buffer === null ? 'null' : buffer === undefined ? 'undefined' :
        (buffer.byteLength === undefined ? 'other:' + typeof buffer : 'bytes:' + buffer.byteLength)) +
        ' bridge=' + typeof globalThis.__zipParseMathFont);
    }
    if (buffer === null || buffer === undefined ||
        typeof globalThis.__zipParseMathFont !== 'function') {
      return;
    }
    try {
      var metrics = globalThis.__zipParseMathFont(new Uint8Array(buffer));
      if (metrics === null || metrics === undefined) return;
      if (!globalThis.__zipMathFonts) globalThis.__zipMathFonts = {};
      globalThis.__zipMathFonts[fontFamilyKey(face.family)] = metrics;
      var url = fontSourceUrl(face);
      if (url !== null) MATH_FONT_REQUESTS[url] = Promise.resolve(metrics);
    } catch (error) {}
  }
  // `FontFace` and `FontFaceSet`: the font faces of a document. A face starts
  // unloaded; its `load()` settles after a microtask and asks the host to
  // register the face when a hook exists. The set is iterable, so `loadAllFonts`
  // can map over `document.fonts`.
  function loadFace(face) {
    if (typeof globalThis.__zipFontDebugPrint === 'function') {
      globalThis.__zipFontDebugPrint('loadFace face=' + face.family + ' status=' + face.status);
    }
    if (face.status === 'loaded') return face.loaded;
    if (face.__zipLoading !== undefined) return face.__zipLoading;
    face.status = 'loading';
    face.__zipLoading = new Promise(function (resolve) {
      var settled = false;
      function finish(error) {
        if (settled) return;
        settled = true;
        if (typeof globalThis.__zipFontDebugPrint === 'function') {
          globalThis.__zipFontDebugPrint('finish face=' + face.family + ' error=' + String(error));
        }
        face.status = 'loaded';
        if (typeof globalThis.__zipFontFaceLoaded === 'function') {
          try { globalThis.__zipFontFaceLoaded(face); } catch (error) {}
        }
        if (face.__zipResolveLoaded) face.__zipResolveLoaded(face);
        resolve(face);
      }
      if (face.__zipBuffer) {
        Promise.resolve().then(function () {
          parseLoadedFont(face, face.__zipBuffer);
          finish();
        });
        return;
      }
      var url = fontSourceUrl(face);
      if (url === null || typeof fetch !== 'function') {
        Promise.resolve().then(finish);
        return;
      }
      var pending = MATH_FONT_REQUESTS[url];
      if (pending !== undefined) {
        pending.then(finish, finish);
        return;
      }
      var request;
      try {
        request = fetch(url).then(function (response) {
          if (typeof globalThis.__zipFontDebugPrint === 'function') {
            globalThis.__zipFontDebugPrint('fetch done face=' + face.family + ' ok=' +
              (response && response.ok) + ' status=' + (response && response.status));
          }
          if (!response || !response.ok) throw new Error('font fetch failed');
          return response.arrayBuffer().then(function (buffer) {
            if (typeof globalThis.__zipFontDebugPrint === 'function') {
              globalThis.__zipFontDebugPrint('body face=' + face.family + ' bytes=' +
                (buffer && buffer.byteLength));
            }
            return buffer;
          });
        });
      } catch (error) {
        Promise.resolve().then(finish);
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
  function FontFace(family, source, descriptors) {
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
    } else if (source !== null && typeof source === 'object' &&
        (typeof source.byteLength === 'number' || source instanceof ArrayBuffer)) {
      if (source instanceof ArrayBuffer) buffer = source;
      else if (source.buffer instanceof ArrayBuffer) {
        buffer = new Uint8Array(source.buffer, source.byteOffset || 0, source.byteLength).slice().buffer;
      }
      text = 'url(data:font/woff;base64,)';
    } else {
      throw new TypeError("Failed to construct 'FontFace': source is not a valid source.");
    }
    this.family = name;
    this.__zipSource = text;
    this.__zipBuffer = buffer;
    var desc = descriptors !== null && typeof descriptors === 'object' ? descriptors : {};
    this.style = desc.style !== undefined ? String(desc.style) : 'normal';
    this.weight = desc.weight !== undefined ? String(desc.weight) : 'normal';
    this.stretch = desc.stretch !== undefined ? String(desc.stretch) : 'normal';
    this.unicodeRange = desc.unicodeRange !== undefined ? String(desc.unicodeRange) : 'U+0-10FFFF';
    this.variant = desc.variant !== undefined ? String(desc.variant) : 'normal';
    this.featureSettings = desc.featureSettings !== undefined ? String(desc.featureSettings) : 'normal';
    this.variationSettings = desc.variationSettings !== undefined ? String(desc.variationSettings) : 'normal';
    this.display = desc.display !== undefined ? String(desc.display) : 'auto';
    this.ascentOverride = desc.ascentOverride !== undefined ? String(desc.ascentOverride) : 'normal';
    this.descentOverride = desc.descentOverride !== undefined ? String(desc.descentOverride) : 'normal';
    this.lineGapOverride = desc.lineGapOverride !== undefined ? String(desc.lineGapOverride) : 'normal';
    this.status = 'unloaded';
    this.__zipLoading = undefined;
    var resolveLoaded = null;
    var self = this;
    this.loaded = new Promise(function (resolve) {
      resolveLoaded = resolve;
      if (self.status === 'loaded') resolve(self);
    });
    this.__zipResolveLoaded = resolveLoaded;
  }
  FontFace.prototype.load = function () { return loadFace(this); };
  Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
    value: 'FontFace', configurable: true
  });
  if (typeof globalThis.FontFace !== 'function') globalThis.FontFace = FontFace;
  function FontFaceSet() {
    this.__zipFaces = [];
    this.__zipReady = Promise.resolve(this);
    this.status = 'loaded';
  }
  Object.defineProperty(FontFaceSet.prototype, 'size', {
    get: function () { return this.__zipFaces.length; }, configurable: true
  });
  Object.defineProperty(FontFaceSet.prototype, 'ready', {
    get: function () {
      if (this.__zipFaces.length === 0) return Promise.resolve(this);
      return this.load().then(function () { return this; });
    }, configurable: true
  });
  FontFaceSet.prototype.__zipScanDocument = function (doc) {
    var nodes = doc.querySelectorAll ? doc.querySelectorAll('style') : [];
    for (var index = 0; index < nodes.length; index++) {
      var text = typeof nodes[index].textContent === 'string' ? nodes[index].textContent : '';
      var facePattern = /@font-face\s*\{([^}]*)\}/gi;
      var faceMatch;
      while ((faceMatch = facePattern.exec(text)) !== null) {
        var body = faceMatch[1];
        var familyMatch = /font-family\s*:\s*([^;]+)/i.exec(body);
        var sourceMatch = /src\s*:\s*([^;]+)/i.exec(body);
        if (familyMatch === null || sourceMatch === null) continue;
        var family = familyMatch[1].replace(/^[\s"']+|[\s"']+$/g, '');
        if (family === '') continue;
        var urlMatch = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(sourceMatch[1]);
        if (urlMatch === null) continue;
        var raw = (urlMatch[1] !== undefined ? urlMatch[1] :
          (urlMatch[2] !== undefined ? urlMatch[2] : urlMatch[3])).trim();
        if (raw === '') continue;
        var base = doc.baseURI || doc.URL ||
          (globalThis.location && globalThis.location.href) || '';
        var resolved;
        try { resolved = new URL(raw, base).href; } catch (error) { resolved = raw; }
        for (var old = 0; old < this.__zipFaces.length; old++) {
          if (this.__zipFaces[old].family === family &&
              this.__zipFaces[old].__zipSource === 'url("' + resolved + '")') {
            family = null;
            break;
          }
        }
        if (family === null) continue;
        var face = new FontFace(family, 'url("' + resolved + '")');
        face.__zipDocument = doc;
        this.add(face);
      }
    }
  };
  FontFaceSet.prototype.add = function (face) {
    if (face !== null && typeof face === 'object' && this.__zipFaces.indexOf(face) < 0) {
      this.__zipFaces.push(face);
    }
    return this;
  };
  FontFaceSet.prototype.delete = function (face) {
    var at = this.__zipFaces.indexOf(face);
    if (at < 0) return false;
    this.__zipFaces.splice(at, 1);
    return true;
  };
  FontFaceSet.prototype.has = function (face) { return this.__zipFaces.indexOf(face) >= 0; };
  FontFaceSet.prototype.clear = function () { this.__zipFaces.length = 0; };
  FontFaceSet.prototype.forEach = function (callback, thisArg) {
    var faces = this.__zipFaces.slice();
    for (var index = 0; index < faces.length; index += 1) {
      callback.call(thisArg, faces[index], faces[index], this);
    }
  };
  FontFaceSet.prototype.values = function () { return this.__zipFaces.slice()[Symbol.iterator](); };
  FontFaceSet.prototype.keys = FontFaceSet.prototype.values;
  FontFaceSet.prototype.entries = function () {
    var out = [];
    var faces = this.__zipFaces;
    for (var index = 0; index < faces.length; index += 1) {
      out.push([faces[index], faces[index]]);
    }
    return out[Symbol.iterator]();
  };
  FontFaceSet.prototype[Symbol.iterator] = FontFaceSet.prototype.values;
  FontFaceSet.prototype.load = function () {
    var faces = this.__zipFaces.slice();
    var loads = [];
    for (var index = 0; index < faces.length; index += 1) {
      loads.push(loadFace(faces[index]));
    }
    return Promise.all(loads);
  };
  FontFaceSet.prototype.check = function () { return true; };
  FontFaceSet.prototype.addEventListener = function () {};
  FontFaceSet.prototype.removeEventListener = function () {};
  FontFaceSet.prototype.dispatchEvent = function () { return true; };
  // `document.fonts` is the font face set of the document. Fonts are
  // available as soon as the document loads, so `ready` is resolved.
  Object.defineProperty(Document.prototype, 'fonts', {
    get: function () {
      if (typeof globalThis.__zipFontDebugPrint === 'function') {
        globalThis.__zipFontDebugPrint('document.fonts getter');
      }
      var existing = FONT_SETS.get(this);
      if (existing !== undefined) return existing;
      var faceSet = new FontFaceSet();
      if (typeof faceSet.__zipScanDocument === 'function') faceSet.__zipScanDocument(this);
      FONT_SETS.set(this, faceSet);
      return faceSet;
    },
    enumerable: true, configurable: true
  });
  // `document.images` is the live collection of the image elements.
  Object.defineProperty(Document.prototype, 'images', {
    get: function () {
      return typeof globalThis.__zipDocumentImages === 'function'
        ? globalThis.__zipDocumentImages(this) : null;
    },
    configurable: true
  });
  // `document.links` is the live collection of `a` and `area` elements that
  // hold an `href` attribute.
  Object.defineProperty(Document.prototype, 'links', {
    get: function () {
      return typeof globalThis.__zipDocumentLinks === 'function'
        ? globalThis.__zipDocumentLinks(this) : null;
    },
    configurable: true
  });
  // `document.embeds` and `document.plugins` are the same live collection of
  // the embed elements of the document.
  Object.defineProperty(Document.prototype, 'embeds', {
    get: function () {
      return typeof globalThis.__zipDocumentEmbeds === 'function'
        ? globalThis.__zipDocumentEmbeds(this) : null;
    },
    configurable: true
  });
  Object.defineProperty(Document.prototype, 'plugins', {
    get: function () {
      return typeof globalThis.__zipDocumentEmbeds === 'function'
        ? globalThis.__zipDocumentEmbeds(this) : null;
    },
    configurable: true
  });

  // `document.designMode` is a state of one document: `off` until a script
  // turns it on, and a value other than `on` or `off` is ignored. The command
  // API reads it, and an editing command runs only while it is on.
  var DESIGN_MODE = new WeakMap();
  var COMMANDS = {
    delete: true, forwarddelete: true, inserthtml: true, inserttext: true,
    insertparagraph: true, insertlinebreak: true, undo: true, redo: true,
    selectall: true, bold: true, italic: true, underline: true,
    strikethrough: true, subscript: true, superscript: true, createlink: true,
    unlink: true, formatblock: true, indent: true, outdent: true,
    copy: true, cut: true, paste: true
  };
  Object.defineProperty(Document.prototype, 'designMode', {
    get: function () { return DESIGN_MODE.get(this) === true ? 'on' : 'off'; },
    set: function (value) {
      var text = String(value).toLowerCase();
      if (text === 'on') DESIGN_MODE.set(this, true);
      else if (text === 'off') DESIGN_MODE.set(this, false);
    },
    configurable: true
  });
  globalThis.__zipDesignMode = function (document) {
    return DESIGN_MODE.get(document) === true;
  };
  // The command API belongs to an HTML document alone: another document
  // throws `InvalidStateError`, as the standard says.
  function requireHtmlDocument(document) {
    if (document.contentType !== 'text/html') {
      throw new DOMException(
        'The document is not an HTML document', 'InvalidStateError');
    }
  }
  Document.prototype.queryCommandSupported = function (command) {
    requireHtmlDocument(this);
    return COMMANDS[String(command).toLowerCase()] === true;
  };
  Document.prototype.queryCommandEnabled = function (command) {
    requireHtmlDocument(this);
    var name = String(command).toLowerCase();
    if (COMMANDS[name] !== true) return false;
    if (DESIGN_MODE.get(this) === true) return true;
    return focusedControl(this) !== null;
  };

  // The text control that has the focus of a document, or null. The focus
  // state belongs to `interfaces`, so the read goes through its hook.
  function focusedControl(document) {
    var active = typeof globalThis.__zipActiveElement === 'function'
      ? globalThis.__zipActiveElement(document) : null;
    if (active === null || active === undefined || active === document.body) return null;
    return active.localName === 'input' || active.localName === 'textarea' ? active : null;
  }

  // `execCommand('delete')`: the selection goes, or the character before the
  // caret of a focused text control.
  globalThis.__zipDeleteSelection = function (document) {
    var selection = typeof globalThis.getSelection === 'function'
      ? globalThis.getSelection() : null;
    if (selection === null || selection === undefined) return false;
    if (selection.isCollapsed === true) {
      var control = focusedControl(document);
      if (control === null) return false;
      var value = String(control.value);
      var start = control.selectionStart === null ? value.length : control.selectionStart;
      var end = control.selectionEnd === null ? value.length : control.selectionEnd;
      if (start === end) {
        if (start === 0) return false;
        control.setRangeText('', start - 1, end, 'end');
      } else {
        control.setRangeText('', start, end, 'end');
      }
      return true;
    }
    selection.deleteFromDocument();
    return true;
  };

  // `execCommand('insertHTML')`: a focused text control takes the text of the
  // markup, and a design-mode document takes its nodes at the selection.
  globalThis.__zipInsertHTML = function (document, html) {
    var text = String(html);
    var parsed = null;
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
    var selection = typeof globalThis.getSelection === 'function'
      ? globalThis.getSelection() : null;
    if (selection === null || selection === undefined || selection.rangeCount === 0) return false;
    var body = parsed === null ? null : parsed.body;
    if (body === null) return false;
    var range = selection.getRangeAt(0);
    range.deleteContents();
    var fragment = document.createDocumentFragment();
    while (body.firstChild !== null) fragment.appendChild(body.firstChild);
    range.insertNode(fragment);
    return true;
  };

  // `execCommand('selectAll')`: the value of a focused text control, or the
  // contents of the topmost modal dialog, or the body of the document.
  globalThis.__zipSelectAll = function (document) {
    var control = focusedControl(document);
    if (control !== null) {
      control.select();
      return true;
    }
    var selection = typeof globalThis.getSelection === 'function'
      ? globalThis.getSelection() : null;
    var body = document.body;
    if (selection === null || selection === undefined || body === null) return false;
    var target = body;
    var topLayer = globalThis.__zipDialogTopLayer;
    if (Array.isArray(topLayer)) {
      for (var index = topLayer.length - 1; index >= 0; index--) {
        var dialog = topLayer[index];
        if (dialog !== null && dialog !== undefined && dialog.isConnected === true &&
            dialog.ownerDocument === document && typeof dialog.matches === 'function' &&
            dialog.matches(':modal') === true) {
          target = dialog;
          break;
        }
      }
    }
    var range = document.createRange();
    range.selectNodeContents(target);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  };

  globalThis.Document = Document;
  // The HTML standard keeps HTMLDocument as a legacy alias of Document.
  globalThis.HTMLDocument = Document;

  // An XML document made by `createDocument` has its own interface, and it is
  // the prototype the DOM standard gives it.
  function XMLDocument() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(XMLDocument.prototype, Document.prototype);
  Object.defineProperty(XMLDocument.prototype, Symbol.toStringTag, {
    value: 'XMLDocument', configurable: true
  });
  globalThis.XMLDocument = XMLDocument;

  // A doctype wrapper carries no part of its own, so the three getters read one
  // host function. `Symbol.hasInstance` follows `nodeType`, because a doctype
  // reaches the page through `firstChild` as well as through `document.doctype`.
  function DocumentType() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(DocumentType.prototype, Node.prototype);
  Object.defineProperty(DocumentType.prototype, Symbol.toStringTag, {
    value: 'DocumentType', configurable: true
  });
  ['name', 'publicId', 'systemId'].forEach(function (part) {
    Object.defineProperty(DocumentType.prototype, part, {
      get: function () { return globalThis.__zipDoctypePart(this, part); },
      configurable: true
    });
  });
  Object.defineProperty(DocumentType, Symbol.hasInstance, {
    value: function (value) {
      return typeof value === 'object' && value !== null && value.nodeType === 10;
    },
    configurable: true
  });
  globalThis.DocumentType = DocumentType;

  // The implementation object is shared, so it copies the document that handed
  // it out onto the node it makes. `document.implementation` records it.
  ['createDocumentType', 'createDocument', 'createHTMLDocument'].forEach(function (name) {
    var prototype = DOMImplementation.prototype;
    var original = prototype[name];
    prototype[name] = function () {
      var result = original.apply(this, arguments);
      var owner = this.__zipDocument;
      if (owner !== undefined && result !== null && typeof result === 'object' &&
          result.nodeType === 10) {
        result.__zipOwner = owner;
      }
      return result;
    };
  });

  // The document of a node is the root of its tree. A node that hangs under no
  // document root keeps the document that created it, which the creators below
  // record on the wrapper, and the page document is the last fallback.
  function documentOf(node) {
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
      return globalThis.__zipDocumentObject(current);
    }
    var owner = current === null || current === undefined ? undefined : current.__zipOwner;
    if (owner === undefined) {
      owner = node.__zipOwner;
    }
    return owner === undefined ? globalThis.document : owner;
  }

  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () { return documentOf(this); },
    configurable: true
  });

  // The base URL of a document is the URL of its first HTML `<base>` element
  // with an `href`, resolved against the URL of the document. Without one it
  // is the URL a clone copied from its source, and last the URL of the
  // document itself. An XML `<base>` in no namespace is not an HTML one and
  // does not count.
  var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  function documentHref(document) {
    if (typeof document.getElementsByTagName !== 'function') {
      return null;
    }
    var bases = document.getElementsByTagName('base');
    for (var index = 0; index < bases.length; index++) {
      var element = bases[index];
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

  function resolveHref(href, base) {
    if (typeof URL !== 'function') {
      return null;
    }
    try {
      return new URL(href, base).href;
    } catch (error) {
      return null;
    }
  }

  function documentBaseURL(document) {
    var fallback = typeof document.__zipFallbackBaseURL === 'string'
      ? document.__zipFallbackBaseURL : document.URL;
    var copied = document.__zipBaseURL;
    var baseFallback = typeof copied === 'string' ? copied : fallback;
    if (typeof document.getElementsByTagName === 'function') {
      var bases = document.getElementsByTagName('base');
      for (var index = 0; index < bases.length; index++) {
        var element = bases[index];
        if (element.namespaceURI !== XHTML_NAMESPACE) continue;
        var href = element.getAttribute('href');
        if (href === null || href === undefined) continue;
        var resolved = resolveHref(href, baseFallback);
        if (resolved === null || /^(data|javascript):/i.test(resolved)) {
          return baseFallback;
        }
        var blockedKey = String(href);
        if (element.__zipCSPBlockedBase === blockedKey) continue;
        if (typeof globalThis.__zipCSPAllowFetch === 'function' &&
            typeof globalThis.__zipCSPHasPolicies === 'function' &&
            globalThis.__zipCSPHasPolicies(document) === true &&
            globalThis.__zipCSPAllowFetch(document, 'base-uri', resolved,
              {element: element, blockedURI: resolved}) === false) {
          try { element.__zipCSPBlockedBase = blockedKey; } catch (error) {}
          continue;
        }
        return resolved;
      }
    }
    return baseFallback;
  }

  Object.defineProperty(Node.prototype, 'baseURI', {
    get: function () {
      var document = this.nodeType === 9 ? this : this.ownerDocument;
      return !document ? null : documentBaseURL(document);
    },
    configurable: true
  });

  // The page document is the document of the window. A document a script makes
  // has no browsing context, so its view is null. A document of an `iframe`
  // gets the window of its frame from the frame module, which knows the frame
  // that built it; the hook is absent in a realm without frames.
  Object.defineProperty(Document.prototype, 'defaultView', {
    get: function () {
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
    configurable: true
  });

  // `document.domain` starts as the host of the URL of the document. A write
  // accepts the host or a suffix of it, as the origin relaxation does, and
  // refuses anything else with `SecurityError`.
  function documentHost(document) {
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
    get: function () {
      var stored = this.__zipDomain;
      return typeof stored === 'string' ? stored : documentHost(this);
    },
    set: function (value) {
      var host = documentHost(this);
      var wanted = String(value);
      if (wanted !== host &&
          (host === '' || host.length <= wanted.length ||
           host.slice(host.length - wanted.length - 1) !== '.' + wanted)) {
        throw new DOMException(
          'The domain is not a suffix of the host', 'SecurityError');
      }
      this.__zipDomain = wanted;
    },
    configurable: true
  });

  // `document.referrer` is the address of the page that loaded this one. A
  // document that a host loaded with no referrer answers the empty string.
  Object.defineProperty(Document.prototype, 'referrer', {
    get: function () {
      var noted = this.__zipReferrer;
      return typeof noted === 'string' ? noted : '';
    },
    configurable: true
  });

  // A document cannot go through `Node.prototype.cloneNode`, which copies one
  // node into the tree it already belongs to. The copy of a document is a new
  // document root, so the host builds it.
  // The copy keeps the URL of the source and the base URL the source had when
  // the copy was made. That base URL is a snapshot: a later change to the
  // source leaves it alone, and a `<base>` inserted into the copy wins over it.
  Object.defineProperty(Document.prototype, 'cloneNode', {
    value: function (deep) {
      var copy = globalThis.__zipCloneDocument(this, Boolean(deep));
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
    configurable: true
  });

  // A document has focus only when it has a browsing context. A document made
  // by `createHTMLDocument` has no view, so it reports false.
  Object.defineProperty(Document.prototype, 'hasFocus', {
    value: function () {
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    writable: true,
    configurable: true
  });

  // `Document.parseHTMLUnsafe` parses a full document and lets its declarative
  // shadow roots attach, as the parser of a page does.
  if (typeof Document === 'function' &&
      typeof Document.parseHTMLUnsafe !== 'function') {
    Object.defineProperty(Document, 'parseHTMLUnsafe', {
      value: function (input) {
        var parsed = globalThis.__zipParseHTML(String(input));
        var doc = globalThis.__zipDocumentObject(parsed);
        var url = globalThis.document && typeof globalThis.document.URL === 'string'
          ? globalThis.document.URL : '';
        Object.defineProperty(doc, '__zipDocumentURL', {
          value: url, configurable: true
        });
        doc.__zipAllowDeclarativeShadowRoots = true;
        if (typeof globalThis.__zipAttachDeclarativeShadowRoots === 'function') {
          globalThis.__zipAttachDeclarativeShadowRoots([doc]);
        }
        return doc;
      },
      writable: true,
      configurable: true
    });
  }
})();
"#;

/// Builds the `document` object of the page.
pub(crate) fn document_object<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, Object> {
    let Some(root) = with_session(|session| session.document.root()) else {
        return Object::new(scope);
    };
    document_object_for(scope, root)
}

/// Builds the `document` object of `root`, with every method it needs.
///
/// The wrapper of one node is cached, so a second call for the same root
/// returns the same object.
pub(crate) fn document_object_for<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Local<'s, Object> {
    // The wrapper is cached by node, and the installers below compile their
    // JavaScript, so a second call for the same root must return the cached
    // object without installing anything again. `ownerDocument` reads this on
    // every call, and a test file reads it many times per test.
    let existing = wrapper::cached_node(scope, root)
        .or_else(|| super::super::realm::node_wrapper(scope, root));
    if let Some(existing) = existing
        && is_document_object(scope, existing)
    {
        return existing;
    }
    // The classes and the module hooks belong to the realm, not to one
    // document, and they compile their JavaScript. A second document must not
    // install them again: `dom/common.js` creates two documents per test.
    let realm_installed = realm_surface(scope);
    if !realm_installed {
        install_classes(scope);
        // The methods go onto `Document.prototype` before a module wraps one:
        // `processing` and `attrs` keep the creator they find and call it.
        install_document_methods(scope);
    }
    let document = node_object(scope, root);
    set_prototype_to_document(scope, document, root);
    set_getter_setter(
        scope,
        document,
        "title",
        document_get_title,
        document_set_title,
    );
    set_getter(scope, document, "contentType", document_get_content_type);
    set_getter(scope, document, "location", document_get_location);
    set_getter(scope, document, "compatMode", document_get_compat_mode);
    set_getter(scope, document, "readyState", document_get_ready_state);
    set_getter(scope, document, "characterSet", document_get_character_set);
    set_getter(scope, document, "charset", document_get_character_set);
    set_getter(scope, document, "inputEncoding", document_get_character_set);
    set_getter(scope, document, "URL", document_get_url);
    set_getter(scope, document, "documentURI", document_get_url);
    set_getter_setter(
        scope,
        document,
        "body",
        document_get_body,
        document_set_body,
    );
    set_getter(scope, document, "head", document_get_head);
    set_getter(scope, document, "doctype", document_get_doctype);
    set_getter(
        scope,
        document,
        "documentElement",
        document_get_document_element,
    );
    // The old name of the same getter: `DOMParser` cases of the suite read
    // `rootElement` on a parsed document.
    set_getter(
        scope,
        document,
        "rootElement",
        document_get_document_element,
    );
    install_parent_node(scope, document);
    if !realm_installed {
        let global = scope.get_current_context().global(scope);
        set_function(scope, global, "__zipNewDocument", document_new);
        set_function(scope, global, "__zipDocumentObject", document_of_node);
        set_function(
            scope,
            global,
            "__zipCreateHTMLDocument",
            create_html_document,
        );
        set_function(scope, global, "__zipCreateDocument", create_document);
        set_function(scope, global, "__zipCloneDocument", clone_document);
        set_function(scope, global, "__zipDoctypePart", doctype_part);
        set_function(
            scope,
            global,
            "__zipCreateDocumentType",
            create_document_type,
        );
        // These three compile JavaScript, and what they install belongs to the
        // realm, not to one document.
        super::super::range::install_document(scope, document);
        super::super::iterator::install_document(scope, document);
        super::super::processing::install_document(scope, document);
        mark_realm_surface(scope);
    }
    // These only set functions on the object, so every document gets them.
    super::super::mutation::install_document(scope, document);
    super::super::selection::install_document(scope, document);
    super::super::collections::install_document(scope, document);
    super::super::tokens::install_document(scope, document);
    super::super::attrs::install_document(scope, document);
    super::super::namespaces::install_document(scope, document);
    super::super::interfaces::install_document(scope, document);
    super::super::dataset::install_document(scope, document);
    super::super::order::install_document(scope, document);
    super::super::style::install_document(scope, document);
    super::super::parser::install_document(scope, document);
    set_getter(
        scope,
        document,
        "implementation",
        document_implementation_for,
    );
    super::super::traversal::install_factory(
        scope,
        document,
        "createTreeWalker",
        "__zipCreateTreeWalker",
    );
    super::super::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
    // A doctype also reaches the page through `firstChild`, which builds its
    // wrapper elsewhere, so the wrapper goes into the cache now with the
    // `DocumentType` interface.
    if let Some(doctype) = with_session(|session| session.document.doctype_of(root)).flatten() {
        doctype_object(scope, doctype);
    }
    mark_document_object(scope, document);
    document
}

/// The namespace URI of the HTML elements.
const XHTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// The namespace of an SVG document, which reports `image/svg+xml`.
const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";

/// The name of the property that marks the realm surface as installed.
const REALM_SURFACE: &str = "__zipRealmSurface";

/// The name of the property that marks a wrapper as a built document object.
const DOCUMENT_OBJECT: &str = "__zipDocumentObjectBuilt";

/// Returns whether `object` already carries the document methods.
///
/// A root node can have a plain wrapper, for example the one the parser creates
/// before it hands the root over, so the cache alone does not say that the
/// document object is ready.
fn is_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) -> bool {
    let Some(key) = string(scope, DOCUMENT_OBJECT) else {
        return false;
    };
    object
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks `object` as a built document object.
fn mark_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    if let Some(key) = string(scope, DOCUMENT_OBJECT) {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Returns whether the realm classes and module hooks are already installed.
fn realm_surface(scope: &mut PinScope<'_, '_>) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, REALM_SURFACE) else {
        return false;
    };
    global
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks the realm classes and module hooks as installed.
fn mark_realm_surface(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, REALM_SURFACE) {
        global.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Returns the prototype object of the interface `name` of the realm.
fn interface_prototype<'s>(scope: &mut PinScope<'s, '_>, name: &str) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let constructor = string(scope, name)
        .and_then(|key| global.get(scope, key.into()))?
        .to_object(scope)?;
    string(scope, "prototype")
        .and_then(|key| constructor.get(scope, key.into()))?
        .to_object(scope)
}

/// Runs `body` in the realm of the object `receiver`.
///
/// A method of a frame realm can be called with a document of the page as
/// `this`. The DOM standard creates a node in the realm of its node document,
/// so a creator enters the realm of its receiver: the context in which the
/// document object was made.
fn in_realm_of<'s>(
    scope: &mut PinScope<'s, '_>,
    receiver: Local<'_, Object>,
    body: impl FnOnce(&mut PinScope<'s, '_>),
) {
    match wrapper::realm_of_object(scope, receiver) {
        Some(context) => {
            let scope = &mut v8::ContextScope::new(scope, context);
            body(scope);
        }
        None => body(scope),
    }
}

/// Installs the methods of `Document` on `Document.prototype`.
///
/// A method of the interface lives on the prototype object, as WebIDL says, so
/// a method of a frame realm can be called with a document of the page as
/// `this`. The node it creates then belongs to the realm of that document, not
/// to the realm that runs the method.
fn install_document_methods(scope: &mut PinScope<'_, '_>) {
    let Some(prototype) = interface_prototype(scope, "Document") else {
        return;
    };
    set_function(scope, prototype, "write", document_write);
    set_function(scope, prototype, "writeln", document_writeln);
    set_function(scope, prototype, "open", document_open);
    set_function(scope, prototype, "close", document_close);
    set_function(scope, prototype, "execCommand", document_exec_command);
    set_function(scope, prototype, "createElement", document_create_element);
    set_function(
        scope,
        prototype,
        "createElementNS",
        document_create_element_ns,
    );
    set_function(scope, prototype, "createComment", document_create_comment);
    set_function(scope, prototype, "createTextNode", document_create_text);
    set_function(
        scope,
        prototype,
        "createProcessingInstruction",
        document_create_processing_instruction,
    );
    set_function(
        scope,
        prototype,
        "createCDATASection",
        document_create_cdata_section,
    );
    set_function(
        scope,
        prototype,
        "createDocumentFragment",
        document_create_fragment,
    );
    set_function(scope, prototype, "adoptNode", document_adopt_node);
    set_function(scope, prototype, "importNode", document_import_node);
    set_function(
        scope,
        prototype,
        "getElementById",
        document_get_element_by_id,
    );
    set_function(
        scope,
        prototype,
        "createAttribute",
        document_create_attribute,
    );
    set_function(
        scope,
        prototype,
        "createAttributeNS",
        document_create_attribute_ns,
    );
    install_realm_wrappers(scope);
}

/// Wraps the methods whose result must belong to the realm of their receiver.
///
/// `Node.prototype.cloneNode` and `Range.prototype.cloneContents` build a node,
/// and the DOM standard gives that node to the realm of the node document of
/// the receiver, not to the realm that runs the method.
fn install_realm_wrappers(scope: &mut PinScope<'_, '_>) {
    if let Some(node) = wrapper::prototype_object(scope, "node") {
        set_function(scope, node, "cloneNode", node_clone_in_realm);
    }
    // `Range.prototype.cloneContents` is JavaScript of `range.rs` that reads the
    // `document` of the realm where it was compiled. The original stays under a
    // private name of the prototype, so the wrapper calls the method of the
    // realm that receives the call.
    if let Some(range) = interface_prototype(scope, "Range")
        && let (Some(method), Some(private)) = (
            string(scope, "cloneContents").and_then(|key| range.get(scope, key.into())),
            string(scope, "__zipRealmCloneContents"),
        )
    {
        range.set(scope, private.into(), method);
        set_function(scope, range, "cloneContents", range_clone_contents_in_realm);
    }
}

/// Runs `Node.prototype.cloneNode` in the realm of its node.
fn node_clone_in_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    in_realm_of(scope, arguments.this(), |scope| {
        super::tree::node_clone(scope, arguments, return_value);
    });
}

/// Runs `Range.prototype.cloneContents` in the realm of its range.
fn range_clone_contents_in_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(context) = wrapper::realm_of_object(scope, arguments.this()) else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let Some(range) = interface_prototype(scope, "Range") else {
        return;
    };
    let Some(method) =
        string(scope, "__zipRealmCloneContents").and_then(|key| range.get(scope, key.into()))
    else {
        return;
    };
    let Ok(function) = Local::<v8::Function>::try_from(method) else {
        return;
    };
    if let Some(value) = function.call(scope, arguments.this().into(), &[]) {
        return_value.set(value);
    }
}

/// Calls the factory `global_name` of the realm that runs the method.
fn call_realm_factory(
    scope: &mut PinScope<'_, '_>,
    receiver: Local<'_, Object>,
    global_name: &str,
    args: &[Local<'_, Value>],
    return_value: &mut ReturnValue<'_, Value>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = string(scope, global_name)
        .and_then(|key| global.get(scope, key.into()))
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    if let Some(value) = function.call(scope, receiver.into(), args) {
        return_value.set(value);
    }
}

/// Runs `Document.prototype.createAttribute`.
///
/// The attribute objects live in the JavaScript of `attrs`, so this enters the
/// realm of the document that receives the call and runs the factory of that
/// realm there: an attribute made for a page document by a method of a frame
/// realm is an attribute of the page realm.
fn document_create_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0);
    in_realm_of(scope, arguments.this(), |scope| {
        call_realm_factory(
            scope,
            arguments.this(),
            "__zipCreateAttribute",
            &[name],
            &mut return_value,
        );
    });
}

/// Runs `Document.prototype.createAttributeNS`.
fn document_create_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace = arguments.get(0);
    let qualified = arguments.get(1);
    in_realm_of(scope, arguments.this(), |scope| {
        call_realm_factory(
            scope,
            arguments.this(),
            "__zipCreateAttributeNS",
            &[namespace, qualified],
            &mut return_value,
        );
    });
}

/// Runs the `Document` constructor: a new, empty XML document.
fn document_new(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = with_session_mut(|session| session.document.create_document(false)) else {
        return;
    };
    super::super::realm::note_document_root(scope, root);
    let object = document_object_for(scope, root);
    set_prototype_to(scope, object, "Document");
    return_value.set(object.into());
}

/// Returns the document object of a document wrapper.
fn document_of_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    let is_root = with_session(|session| session.document.is_document_root(node)).unwrap_or(false);
    if !is_root {
        return;
    }
    return_value.set(document_object_for(scope, node).into());
}

/// Runs `DOMImplementation.createHTMLDocument`.
///
/// The document has a doctype, `html`, `head`, an optional `title` in the head
/// and `body`, in that order, as the DOM standard says.
fn create_html_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let given = arguments.length() > 0 && !arguments.get(0).is_undefined();
    let title = given.then(|| arguments.get(0).to_rust_string_lossy(scope));
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let root = with_session_mut(|session| {
            build_html_document(&mut session.document, title.as_deref())
        });
        if let Some(Some(root)) = root {
            super::super::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            give_html_interfaces(scope, root, document);
            return_value.set(document.into());
        }
    });
}

/// Gives the elements of a created HTML document the interface of their tag.
///
/// Only `createElement` gives an interface today, so the four elements the
/// builder makes take theirs here.
fn give_html_interfaces(scope: &mut PinScope<'_, '_>, root: NodeId, document: Local<'_, Object>) {
    for (name, interface) in [
        ("html", "HTMLHtmlElement"),
        ("head", "HTMLHeadElement"),
        ("body", "HTMLBodyElement"),
        ("title", "HTMLTitleElement"),
    ] {
        if let Some(node) = find_below(root, name) {
            let object = node_object(scope, node);
            set_prototype_to(scope, object, interface);
            remember_owner(scope, object, document);
        }
    }
    let doctype = with_session(|session| {
        session.document.node(root).and_then(|node| {
            node.children()
                .iter()
                .copied()
                .find(|child| dom::kind(&session.document, *child) == Some(dom::NodeKind::Doctype))
        })
    })
    .flatten();
    if let Some(doctype) = doctype {
        let object = node_object(scope, doctype);
        remember_owner(scope, object, document);
    }
}

/// Finds the first element with `name` at or below `root`.
fn find_below(root: NodeId, name: &str) -> Option<NodeId> {
    with_session(|session| {
        let mut stack = vec![root];
        while let Some(current) = stack.pop() {
            let Some(node) = session.document.node(current) else {
                continue;
            };
            if session.document.element_name(current) == Some(name) {
                return Some(current);
            }
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
        None
    })
    .flatten()
}

/// Creates an HTML document with `title` in its head.
fn build_html_document(document: &mut zip_dom::Document, title: Option<&str>) -> Option<NodeId> {
    let root = document.create_document(true);
    let doctype = document.create_doctype(zip_dom::Doctype::new("html"));
    document.append_child(root, doctype).ok()?;
    let html = document.create_element("html");
    document.append_child(root, html).ok()?;
    let head = document.create_element("head");
    document.append_child(html, head).ok()?;
    if let Some(title) = title {
        let title_node = document.create_element("title");
        document.append_child(head, title_node).ok()?;
        document.append_text(title_node, title).ok()?;
    }
    let body = document.create_element("body");
    document.append_child(html, body).ok()?;
    Some(root)
}

/// Runs `DOMImplementation.createDocumentType`.
///
/// The doctype is a detached node; `createDocument` attaches it when a caller
/// passes it back.
fn create_document_type(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    // The suite accepts any doctype name except one that holds NUL, ASCII
    // whitespace or `>`, which it reports as an invalid character.
    if name.chars().any(|character| {
        matches!(
            character,
            '\0' | '\t' | '\n' | '\u{000C}' | '\r' | ' ' | '>'
        )
    }) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the doctype name holds an invalid character",
        );
        return;
    }
    let public_id = arguments.get(1).to_rust_string_lossy(scope);
    let system_id = arguments.get(2).to_rust_string_lossy(scope);
    let optional = |value: String| (!value.is_empty()).then(|| value.into_boxed_str());
    let doctype = zip_dom::Doctype::with_ids(
        name.into_boxed_str(),
        optional(public_id),
        optional(system_id),
    );
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_doctype(doctype));
        if let Some(node) = node {
            let object = doctype_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `DOMImplementation.createDocument`.
///
/// The result is an XML document. A qualified name gives it a root element;
/// the third argument, a doctype, is accepted and ignored.
fn create_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // The IDL is `createDocument(optional DOMString namespace, [LegacyNullToEmptyString]
    // DOMString qualifiedName, optional DocumentType? doctype = null)`: the
    // qualified name is required, a `null` name is empty, and `undefined` is
    // the text "undefined", as `String(undefined)` gives.
    if arguments.length() < 2 {
        throw_type_error(scope, "createDocument needs a qualified name");
        return;
    }
    let namespace = argument_string(scope, arguments.get(0)).unwrap_or_default();
    let qualified = if arguments.get(1).is_null() {
        String::new()
    } else {
        arguments.get(1).to_rust_string_lossy(scope)
    };
    let doctype_value = arguments.get(2);
    let doctype = if doctype_value.is_null_or_undefined() {
        None
    } else {
        let node = node_argument(scope, doctype_value);
        let is_doctype = node.is_some_and(|node| {
            with_session(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::Doctype(_)))
            })
            .unwrap_or(false)
        });
        if !is_doctype {
            throw_type_error(scope, "the third argument is not a doctype");
            return;
        }
        node
    };
    let parts = if qualified.is_empty() {
        None
    } else {
        match super::super::namespaces::parse_qualified_name(&namespace, &qualified) {
            Ok(parts) => Some(parts),
            Err(name) => {
                throw_dom_exception(scope, name, "the name is not a valid qualified name");
                return;
            }
        }
    };
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let root = with_session_mut(|session| {
            let document = &mut session.document;
            let root = document.create_document(false);
            // The doctype joins the new document itself; `insert_before` moves it
            // when it already hangs under a root, and the suite asserts identity.
            if let Some(doctype) = doctype {
                dom::insert_before(document, root, doctype, None).ok()?;
            }
            if let Some((prefix, local)) = parts {
                let element = document.create_element_ns(&namespace, prefix.as_deref(), &local);
                document.append_child(root, element).ok()?;
            }
            Some(root)
        });
        if let Some(Some(root)) = root {
            super::super::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            set_prototype_to(scope, document, "XMLDocument");
            // The store only knows HTML and XML, so the creator notes the type it
            // asked for: the namespace gives an XHTML or an SVG document even
            // when the document has no element of its own.
            let content_type = if namespace == XHTML_NAMESPACE {
                "application/xhtml+xml"
            } else if namespace == SVG_NAMESPACE {
                "image/svg+xml"
            } else {
                "application/xml"
            };
            record_content_type(scope, document, content_type);
            return_value.set(document.into());
        }
    });
}

/// Reports whether the XML document at `root` is an XHTML document.
///
/// The store keeps only the HTML and XML kinds, so an XML document whose
/// document element is in the XHTML namespace is an XHTML document, as the
/// content type says. An HTML document answers `true` here too; a caller that
/// needs to tell them apart reads `is_html_document` first.
pub(crate) fn is_xhtml_document(document: &zip_dom::Document, root: NodeId) -> bool {
    document_element_has_namespace(document, root, XHTML_NAMESPACE)
}

/// Returns true when the document element sits in `namespace`.
fn document_element_has_namespace(
    document: &zip_dom::Document,
    root: NodeId,
    namespace: &str,
) -> bool {
    document.document_element_of(root).is_some_and(|element| {
        document.node(element).is_some_and(|node| {
            matches!(node.data(), zip_dom::NodeData::Element(element)
                if element.namespace_uri() == namespace)
        })
    })
}

/// Notes the content type the creator asked for.
///
/// `document.contentType` reads it before the store, because the store knows
/// only HTML and XML: without it a document that holds a `parsererror` element
/// in the XHTML namespace would report itself as XHTML.
pub(crate) fn record_content_type(
    scope: &mut PinScope<'_, '_>,
    document: Local<'_, Object>,
    content_type: &str,
) {
    let (Some(key), Some(value)) = (
        string(scope, "__zipContentType"),
        string(scope, content_type),
    ) else {
        return;
    };
    document.set(scope, key.into(), value.into());
}

/// Runs `Document.prototype.cloneNode`: a new document root, with a copy of
/// every child when `deep` is true.
///
/// The store refuses to clone a document root, so the copy is built here: the
/// new root keeps the HTML or XML kind of the source, and each child goes
/// through the store's clone and then joins the new root. No wrapper is copied,
/// so the copy shares no node with the source.
fn clone_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(source) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let deep = arguments.get(1).boolean_value(scope);
    let copy = with_session_mut(|session| {
        let document = &mut session.document;
        if !document.is_document_root(source) {
            return None;
        }
        let html = document.is_html_document(source);
        let children: Vec<NodeId> = if deep {
            document
                .node(source)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        let root = document.create_document(html);
        for child in children {
            let clone = dom::clone_node(document, child, true).ok()?;
            dom::insert_before(document, root, clone, None).ok()?;
        }
        Some(root)
    });
    if let Some(Some(root)) = copy {
        let source_is_xml = std::cell::Cell::new(false);
        in_realm_of(scope, object, |scope| {
            if let Some(xml) = interface_prototype(scope, "XMLDocument") {
                let xml: Local<'_, Value> = xml.into();
                if object.get_prototype(scope) == Some(xml) {
                    source_is_xml.set(true);
                }
            }
        });
        in_realm_of(scope, object, |scope| {
            super::super::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            if source_is_xml.get() {
                set_prototype_to(scope, document, "XMLDocument");
            }
            return_value.set(document.into());
        });
    }
}

/// Compiles the JavaScript side of the document once per realm.
fn install_classes(scope: &mut PinScope<'_, '_>) {
    let source = v8::String::new(scope, CLASSES);
    let script = source.and_then(|source| v8::Script::compile(scope, source, None));
    if let Some(script) = script {
        script.run(scope);
    }
}

/// Gives a document wrapper the `Document` interface as its prototype.
///
/// Only `DOMImplementation.createDocument` makes a document whose interface is
/// `XMLDocument`, which inherits `Document`; it sets that prototype itself. A
/// document the parser makes is a `Document`, even when it is XML: the
/// `DOMParser` cases assert that such a document is not an `XMLDocument`.
fn set_prototype_to_document(
    scope: &mut PinScope<'_, '_>,
    document: Local<'_, Object>,
    _root: NodeId,
) {
    set_prototype_to(scope, document, "Document");
}

/// Gives `object` the prototype of the global interface called `name`.
pub(crate) fn set_prototype_to(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
) {
    let global = scope.get_current_context().global(scope);
    let Some(interface) = string(scope, name)
        .and_then(|name| global.get(scope, name.into()))
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(prototype) =
        string(scope, "prototype").and_then(|key| interface.get(scope, key.into()))
    else {
        return;
    };
    object.set_prototype(scope, prototype);
}

/// Records the document that created a detached node on its wrapper.
///
/// Ownership follows the tree, so a node that hangs under no root keeps no
/// document of its own. The wrapper remembers the document whose creator made
/// it, and `ownerDocument` reads that when the tree says nothing.
fn remember_owner(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    receiver: Local<'_, Object>,
) {
    let Some(document) = node_from_object(scope, receiver) else {
        return;
    };
    let is_document =
        with_session(|session| session.document.is_document_root(document)).unwrap_or(false);
    if !is_document {
        return;
    }
    if let Some(key) = string(scope, "__zipOwner") {
        object.set(scope, key.into(), receiver.into());
    }
    if let Some(created) = node_from_object(scope, object) {
        super::super::realm::remember_owner_document(created, document);
    }
}

/// Reads a string argument; a null or undefined value gives `None`.
fn argument_string(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<String> {
    if value.is_null_or_undefined() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}

/// Reads one part of a doctype for `DocumentType`.
fn doctype_part(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let part = arguments.get(1).to_rust_string_lossy(scope);
    let value = with_session(|session| {
        let doctype = session.document.node(node)?.data().as_doctype()?;
        Some(match part.as_str() {
            "publicId" => doctype.public_id().unwrap_or("").to_owned(),
            "systemId" => doctype.system_id().unwrap_or("").to_owned(),
            _ => doctype.name().to_owned(),
        })
    })
    .flatten();
    if let Some(value) = value.and_then(|value| string(scope, &value)) {
        return_value.set(value.into());
    }
}

/// Returns the document root of a receiver, with the page root as fallback.
fn root_of_receiver(scope: &PinScope<'_, '_>, receiver: Local<'_, Object>) -> Option<NodeId> {
    let node = node_from_object(scope, receiver);
    let root = node.filter(|node| {
        with_session(|session| session.document.is_document_root(*node)).unwrap_or(false)
    });
    root.or_else(|| with_session(|session| session.page))
}

/// Adds the `ParentNode` queries to a document or fragment wrapper.
pub(crate) fn install_parent_node(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipParentNode") else {
        return;
    };
    let Some(methods) = global
        .get(scope, key.into())
        .and_then(|it| it.to_object(scope))
    else {
        return;
    };
    for name in [
        "querySelector",
        "querySelectorAll",
        "append",
        "prepend",
        "replaceChildren",
        "moveBefore",
    ] {
        let Some(name_key) = string(scope, name) else {
            continue;
        };
        let Some(value) = methods.get(scope, name_key.into()) else {
            continue;
        };
        object.set(scope, name_key.into(), value);
    }
}

/// Runs `document.write`.
///
/// Only the page document has a parser, so a write on another document does
/// nothing.
pub(crate) fn document_write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    document_write_text(scope, arguments, return_value, false);
}

/// Runs `document.writeln`: `document.write` with a newline at the end.
fn document_writeln(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    document_write_text(scope, arguments, return_value, true);
}

/// Runs `document.write` or `document.writeln`.
fn document_write_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
    newline: bool,
) {
    let mut text = String::new();
    for index in 0..arguments.length() {
        let value = arguments.get(index);
        text.push_str(&value.to_rust_string_lossy(scope));
    }
    if newline {
        text.push('\n');
    }
    let bytes = text.len();
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipIgnoreDestructiveWrites") {
        if global
            .get(scope, key.into())
            .is_some_and(|value| value.boolean_value(scope))
        {
            return;
        }
    }
    let page = with_session(|session| session.page);
    let root = root_of_receiver(scope, arguments.this());
    let is_page = root == page;
    let Some(root) = root else {
        return;
    };
    let is_html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !is_html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
        return;
    }
    // A parser script writes into the input stream at its end tag. The parser
    // tokenizes the text after the script, so the tree gets it in its place.
    if is_page && crate::live_parser::capture_parser_write(&text) {
        with_session_mut(|session| {
            session.writes += 1;
            session.bytes += bytes;
        });
        return;
    }

    let receiver = arguments.this();
    let custom_changed = if is_page {
        false
    } else {
        with_session(|session| {
            let document = &session.document;
            let root_body = document.find_element_of(root, "body").unwrap_or(root);
            session
                .write_snapshots
                .get(&root)
                .is_some_and(|snapshot| dom::inner_html(document, root_body) != *snapshot)
        })
        .unwrap_or(false)
    };
    let allow_shadow = is_page
        || receiver
            .to_object(scope)
            .zip(string(scope, "__zipAllowDeclarativeShadowRoots"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope));
    let result = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        if is_page {
            dom::write_html(&mut session.document, root, &text)
        } else if custom_changed {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            dom::write_document_html_incremental(&mut session.document, root, &text)
        } else {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            let full = input.clone();
            dom::write_document_html(&mut session.document, root, &full)
        }
    });

    match result {
        Some(Ok(_)) => {
            if !is_page {
                let snapshot = with_session(|session| {
                    let document = &session.document;
                    let root_body = document.find_element_of(root, "body").unwrap_or(root);
                    dom::inner_html(document, root_body)
                })
                .unwrap_or_default();
                with_session_mut(|session| {
                    session.write_snapshots.insert(root, snapshot);
                });
                let nodes = with_session(|session| {
                    session
                        .document
                        .node(root)
                        .map(|node| node.children().to_vec())
                        .unwrap_or_default()
                })
                .unwrap_or_default();
                crate::custom_elements::upgrade_nodes(scope, &nodes);
                // A document with no browsing context never runs the scripts
                // its parser made, even after a tree moves one into a page.
                crate::connection::mark_subtree(root);
                if let Some(key) = string(scope, "__zipDocumentConnected")
                    && let Some(hook) = global
                        .get(scope, key.into())
                        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
                {
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                    let try_catch = try_catch.init();
                    let _ = hook.call(&try_catch, global.into(), &[receiver.into()]);
                }
                if let Some(key) = string(scope, "__zipRunDocumentScripts")
                    && let Some(hook) = global
                        .get(scope, key.into())
                        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
                {
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                    let try_catch = try_catch.init();
                    hook.call(&try_catch, global.into(), &[receiver.into()]);
                }
            }
            if allow_shadow && let Some(object) = receiver.to_object(scope) {
                crate::shadow::attach_initial_roots(scope, object);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Runs `document.open`.
///
/// Only an HTML document has an input stream to reopen. The nodes go, and a
/// fresh `html`, `head` and `body` take their place, so a write that follows
/// lands in the body as it would after a parser ran. The arguments that name a
/// URL, a name and features are ignored: navigation belongs to the host.
pub(crate) fn document_open(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = root_of_receiver(scope, arguments.this()) else {
        return;
    };
    let html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
        return;
    }
    let cleared = with_session_mut(|session| {
        session.write_inputs.remove(&root);
        session.write_snapshots.remove(&root);
        let document = &mut session.document;
        let children: Vec<NodeId> = document
            .node(root)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            document.remove_child(root, child).ok()?;
        }
        let html = document.create_element("html");
        document.append_child(root, html).ok()?;
        let head = document.create_element("head");
        document.append_child(html, head).ok()?;
        let body = document.create_element("body");
        document.append_child(html, body).ok()?;
        Some(())
    });
    if cleared.is_none() {
        return;
    }
    let receiver = arguments.this();
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipDocumentOpened")
        && let Some(hook) = global
            .get(scope, key.into())
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        hook.call(&try_catch, global.into(), &[receiver.into()]);
    }
    return_value.set(receiver.into());
}

/// Runs `document.close`.
///
/// The harness parses a whole file before a script runs, so the input stream is
/// already closed and every HTML document accepts the call as a no-op. An XML
/// document keeps no input stream and throws, as the standard says.
pub(crate) fn document_close(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = root_of_receiver(scope, arguments.this()) else {
        return;
    };
    let html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
    }
}

/// Runs `document.execCommand`.
///
/// The command API edits a design-mode document. `insertText` and `insertHTML`
/// write at the caret of the focused field through the bindings, which fire
/// `beforeinput` and `input`. `delete` removes the selection, or the character
/// before the caret of a text control, and `selectAll` selects the value of a
/// control or the body of a design-mode document. Every other command reports
/// `false` and changes nothing, as the standard allows for a command that the
/// document cannot run.
pub(crate) fn document_exec_command(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let command = arguments
        .get(0)
        .to_rust_string_lossy(scope)
        .to_ascii_lowercase();
    let document = arguments.this().into();
    let mut done = false;
    match command.as_str() {
        "inserttext" => {
            let text = arguments.get(2).to_rust_string_lossy(scope);
            done = insert_text(scope, document, &text);
        }
        "inserthtml" => {
            let html = arguments.get(2).to_rust_string_lossy(scope);
            done = call_document_helper(scope, document, "__zipInsertHTML", Some(&html));
        }
        "delete" | "forwarddelete" => {
            done = call_document_helper(scope, document, "__zipDeleteSelection", None);
        }
        "selectall" => {
            done = call_document_helper(scope, document, "__zipSelectAll", None);
        }
        _ => {}
    }
    return_value.set(v8::Boolean::new(scope, done).into());
}

/// Calls one JavaScript helper of the document with its text argument.
///
/// The helper lives in the document classes, because the selection and the
/// text state belong to the realm. A missing helper reports `false`.
fn call_document_helper(
    scope: &mut PinScope<'_, '_>,
    document: v8::Local<'_, Value>,
    name: &str,
    text: Option<&str>,
) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, name) else {
        return false;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return false;
    };
    let result = match text {
        Some(text) => {
            let Some(value) = v8::String::new(scope, text) else {
                return false;
            };
            function.call(scope, global.into(), &[document, value.into()])
        }
        None => function.call(scope, global.into(), &[document]),
    };
    result.is_some_and(|value| value.is_true())
}

/// Inserts `text` at the caret of the focused field of a document.
///
/// The two helpers live in JavaScript: the active element belongs to the focus
/// state of `interfaces`, and the insertion belongs to the text state there.
fn insert_text(scope: &mut PinScope<'_, '_>, document: v8::Local<'_, Value>, text: &str) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(active_key) = v8::String::new(scope, "__zipActiveElement") else {
        return false;
    };
    let Some(insert_key) = v8::String::new(scope, "__zipInsertText") else {
        return false;
    };
    let active = global
        .get(scope, active_key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok());
    let insert = global
        .get(scope, insert_key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok());
    let (Some(active), Some(insert)) = (active, insert) else {
        return false;
    };
    let Some(element) = active.call(scope, global.into(), &[document]) else {
        return false;
    };
    let Some(text_value) = v8::String::new(scope, text) else {
        return false;
    };
    insert
        .call(scope, global.into(), &[element, text_value.into()])
        .is_some_and(|value| value.is_true())
}

/// Runs `document.createElement`.
pub(crate) fn document_create_element(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    if !super::super::namespaces::is_valid_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the tag name is not a valid name",
        );
        return;
    }
    let receiver = arguments.this();
    let root = root_of_receiver(scope, receiver);
    // `createElement` gives an HTML element in an HTML document, and also in
    // an XHTML document; only the lowercasing of the name belongs to an HTML
    // document alone. An XML document makes a null-namespace element. A
    // document a creator made notes its type, and that note decides: a
    // `DOMParser` XHTML document holds no `xmlns`, so its element alone would
    // read as XML. A document loaded from a resource takes the type its URL
    // names, which the extension decides.
    enum Kind {
        Html,
        Xhtml,
        Xml,
    }
    let noted = noted_content_type(scope, receiver);
    let kind = match noted.as_deref() {
        Some("text/html") => Some(Kind::Html),
        Some("application/xhtml+xml") => Some(Kind::Xhtml),
        Some(_) => Some(Kind::Xml),
        None => resource_content_type(scope, receiver)
            .map(|content_type| match content_type {
                "text/html" => Kind::Html,
                "application/xhtml+xml" => Kind::Xhtml,
                _ => Kind::Xml,
            })
            .or_else(|| {
                root.and_then(|root| {
                    with_session(|session| {
                        let document = &session.document;
                        if document.is_html_document(root) {
                            Some(Kind::Html)
                        } else if is_xhtml_document(document, root) {
                            Some(Kind::Xhtml)
                        } else {
                            Some(Kind::Xml)
                        }
                    })
                })
                .flatten()
            }),
    }
    .unwrap_or(Kind::Html);
    let html_namespace = matches!(kind, Kind::Html | Kind::Xhtml);
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| match kind {
            Kind::Html => session.document.create_element(&name),
            Kind::Xhtml => session
                .document
                .create_element_ns(XHTML_NAMESPACE, None, &name),
            Kind::Xml => session.document.create_element_ns("", None, &name),
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            super::super::custom_elements::created(
                scope,
                object,
                arguments.get(1),
                receiver,
                html_namespace,
            );
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createElementNS`.
pub(crate) fn document_create_element_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace_value = arguments.get(0);
    let namespace = if namespace_value.is_null_or_undefined() {
        String::new()
    } else {
        namespace_value.to_rust_string_lossy(scope)
    };
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local_name) =
        match super::super::namespaces::parse_qualified_name(&namespace, &qualified) {
            Ok(parts) => parts,
            Err(name) => {
                throw_dom_exception(scope, name, "the name or the namespace is not valid");
                return;
            }
        };
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| {
            session
                .document
                .create_element_ns(&namespace, prefix.as_deref(), &local_name)
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            super::super::custom_elements::created(
                scope,
                object,
                arguments.get(2),
                receiver,
                namespace == XHTML_NAMESPACE,
            );
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createComment`.
pub(crate) fn document_create_comment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_comment(&text));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createTextNode`.
pub(crate) fn document_create_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_text(&text));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createCDATASection`.
///
/// Only an XML document has a CDATA section, and no section can hold the
/// characters that end one.
pub(crate) fn document_create_cdata_section(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.this());
    let html = root
        .and_then(|root| with_session(|session| session.document.is_html_document(root)))
        .unwrap_or(true);
    if html {
        throw_dom_exception(
            scope,
            "NotSupportedError",
            "an HTML document has no CDATA section",
        );
        return;
    }
    let data = arguments.get(0).to_rust_string_lossy(scope);
    // The characters `]]>` cannot appear in a section, because they end it.
    if data.contains("]]>") {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "a CDATA section cannot hold the string \"]]>\"",
        );
        return;
    }
    // The store has a CDATA node kind, so the section reports `nodeType` 4 and
    // the name `#cdata-section`, as the DOM standard says.
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_cdata(&data));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createProcessingInstruction`.
pub(crate) fn document_create_processing_instruction(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let target = arguments.get(0).to_rust_string_lossy(scope);
    let data = arguments.get(1).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| {
            dom::create_processing_instruction(&mut session.document, &target, &data)
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createDocumentFragment`.
pub(crate) fn document_create_fragment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| dom::create_fragment(&mut session.document));
        if let Some(node) = node {
            let object = node_object(scope, node);
            install_parent_node(scope, object);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.adoptNode`.
///
/// Ownership follows the tree in this store, so adopting a node means taking
/// it out of its parent and noting the adopting document on the wrapper. A
/// detached node reports the document that adopted it.
pub(crate) fn document_adopt_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "adoptNode needs a node");
        return;
    };
    let shadow_root = arguments.get(0).to_object(scope).is_some_and(|object| {
        string(scope, "__zipShadowRoot").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_some_and(|value| value.is_true())
        })
    });
    if shadow_root {
        throw_dom_exception(
            scope,
            "HierarchyRequestError",
            "a shadow root cannot be adopted",
        );
        return;
    }
    if with_session(|session| session.document.is_document_root(node)).unwrap_or(false) {
        // The DOM standard says a document cannot be adopted, and reports it as
        // a not-supported error.
        throw_dom_exception(scope, "NotSupportedError", "a document cannot be adopted");
        return;
    }
    let receiver = arguments.this();
    let root = root_of_receiver(scope, receiver);
    let old_document = super::super::realm::node_document_of(node);
    let target_document =
        node_from_object(scope, receiver).and_then(super::super::realm::node_document_of);
    if let (Some(old), Some(target)) = (old_document, target_document)
        && old != target
    {
        super::super::realm::remember_adopted(scope, node, old);
    }
    if root.is_some() {
        with_session_mut(|session| {
            let template_contents = session
                .document
                .node(node)
                .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::TemplateContents));
            if let Some(parent) = session.document.node(node).and_then(|node| node.parent()) {
                // The content fragment of a template hangs below the template
                // only inside the store: adopting the fragment itself leaves
                // the template and its content together.
                if !template_contents {
                    let _ = session.document.remove_child(parent, node);
                }
            }
        });
    }
    // The adopted node leaves its tree, so its new document is the one that
    // adopted it: it notes that document on the wrapper, and a descendant reads
    // it by walking up to this node.
    in_realm_of(scope, receiver, |scope| {
        let object = node_object(scope, node);
        remember_owner(scope, object, receiver);
        // Adopting a template element runs the template adopting steps: every
        // template contents fragment below it follows the target document's
        // template-contents owner document.
        let is_template = with_session(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| element.name() == "template")
        })
        .unwrap_or(false);
        if is_template && let Some(target) = target_document {
            let mut templates = Vec::new();
            with_session(|session| {
                let mut stack = vec![node];
                while let Some(current) = stack.pop() {
                    if let Some(data) = session.document.node(current) {
                        if data
                            .data()
                            .as_element()
                            .is_some_and(|element| element.name() == "template")
                        {
                            templates.push(current);
                        }
                        for child in data.children() {
                            stack.push(*child);
                        }
                    }
                }
                Some(())
            });
            if let Some(inert) = super::super::realm::template_contents_owner(target) {
                let inert_object = document_object_for(scope, inert);
                let contents: Vec<NodeId> = templates
                    .into_iter()
                    .filter_map(|template| {
                        with_session(|session| {
                            session.document.node(template).and_then(|node| {
                                node.children().iter().copied().find(|child| {
                                    dom::kind(&session.document, *child)
                                        == Some(dom::NodeKind::TemplateContents)
                                })
                            })
                        })
                        .flatten()
                    })
                    .collect();
                if let Some(key) = string(scope, "__zipOwner") {
                    for fragment in contents {
                        let wrapper = node_object(scope, fragment);
                        wrapper.set(scope, key.into(), inert_object.into());
                    }
                }
            }
        }
        return_value.set(object.into());
    });
}

/// Runs `document.importNode`.
///
/// The copy belongs to this document and has no parent; the source keeps its
/// place in its own tree.
pub(crate) fn document_import_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "importNode needs a node");
        return;
    };
    if with_session(|session| session.document.is_document_root(node)).unwrap_or(false) {
        throw_dom_exception(scope, "NotSupportedError", "a document cannot be imported");
        return;
    }
    let deep = arguments.get(1).is_true();
    let receiver = arguments.this();
    let copy = with_session_mut(|session| dom::clone_node(&mut session.document, node, deep));
    in_realm_of(scope, receiver, |scope| match copy {
        Some(Ok(copy)) => {
            let doctype = with_session(|session| {
                session
                    .document
                    .node(copy)
                    .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::Doctype(_)))
            })
            .unwrap_or(false);
            let object = if doctype {
                doctype_object(scope, copy)
            } else {
                node_object(scope, copy)
            };
            super::super::shadow::clone_shadow(scope, node, copy);
            super::super::interfaces::copy_clone_state(scope, node, copy);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    });
}

/// Runs `document.getElementById`.
pub(crate) fn document_get_element_by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).to_rust_string_lossy(scope);
    // An empty id matches nothing, even the element that carries `id=""`.
    if id.is_empty() {
        return_value.set(v8::null(scope).into());
        return;
    }
    let root = root_of_receiver(scope, arguments.this());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.find_by_id_of(root, &id),
        _ => dom::find_by_id(&session.document, &id),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.implementation` and records the document on the object.
///
/// The implementation object is one per realm, but a doctype it creates belongs
/// to the document that handed it out, so the object carries that document for
/// `createDocumentType` to copy onto the new node.
fn document_implementation_for(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let receiver = arguments.holder();
    // The object belongs to the realm of the document that hands it out, so a
    // frame document gives a `DOMImplementation` of its own realm.
    let context = node_from_object(scope, receiver)
        .and_then(|node| super::super::realm::context_of_node(scope, node))
        .unwrap_or_else(|| scope.get_current_context());
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(factory) = string(scope, "__zipImplementation")
        .and_then(|key| global.get(scope, key.into()))
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    // The document object is the key, so each document has its own
    // `DOMImplementation` object in the realm.
    let Some(instance) = factory
        .call(scope, global.into(), &[receiver.into()])
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    if let Some(key) = string(scope, "__zipDocument") {
        instance.set(scope, key.into(), receiver.into());
    }
    return_value.set(instance.into());
}

/// Builds the wrapper of a doctype, with the `DocumentType` interface.
fn doctype_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    let object = node_object(scope, node);
    set_prototype_to(scope, object, "DocumentType");
    object
}

/// Reads `document.location`; the store has no `Location`, so it is null.
fn document_get_location(
    _scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::null(_scope).into());
}

/// Reads `document.compatMode`.
///
/// Every document the store makes is standards mode, and a parser notes the
/// mode its parse gives: a parsed HTML text with no doctype is in quirks mode.
fn document_get_compat_mode(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let noted = noted_string(scope, arguments.holder(), "__zipCompatMode")
        .unwrap_or_else(|| String::from("CSS1Compat"));
    if let Some(value) = string(scope, &noted) {
        return_value.set(value.into());
    }
}

/// Reads `document.readyState`.
///
/// A page parses its document before a script runs, and a frame builds its own
/// document before it runs a script, so every document a script can read is
/// already complete.
fn document_get_ready_state(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let state = noted_string(scope, arguments.holder(), "__zipReadyState")
        .unwrap_or_else(|| String::from("complete"));
    if let Some(value) = string(scope, &state) {
        return_value.set(value.into());
    }
}

/// Reads `document.characterSet`, `charset` and `inputEncoding`.
///
/// The name is the canonical one of the label the first `meta` element of the
/// document declares, and UTF-8 when it declares none. The parser decodes every
/// document as UTF-8 today, so a declared legacy encoding names the document
/// but leaves its text alone: the two files of `dom/nodes` that check the name
/// are what reads this.
fn document_get_character_set(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let label = noted_string(scope, arguments.holder(), "__zipCharset")
        .or_else(|| declared_charset(scope, arguments.holder()));
    let name = label
        .as_deref()
        .and_then(zip_net::TextEncoding::canonical_name_of_label)
        .unwrap_or("UTF-8");
    if let Some(value) = string(scope, name) {
        return_value.set(value.into());
    }
}

/// Reads the `charset` label that a document declares.
///
/// A document declares its encoding in the first `meta` element that names one:
/// with `charset`, or with the `charset` parameter of an `http-equiv` of
/// `content-type`. A document that declares none, and an XML document, has no
/// label.
///
/// The HTML standard ends its prescan at 1024 bytes and this walk does not, so a
/// declaration past that point still names the document here.
fn declared_charset(scope: &PinScope<'_, '_>, holder: Local<'_, Object>) -> Option<String> {
    let root = root_of_receiver(scope, holder)?;
    with_session(|session| {
        let document = &session.document;
        let mut stack = vec![root];
        while let Some(node) = stack.pop() {
            if document
                .element_name(node)
                .is_some_and(|name| name.eq_ignore_ascii_case("meta"))
            {
                if let Some(label) = meta_charset(document, node) {
                    return Some(label);
                }
            }
            if let Some(found) = document.node(node) {
                for child in found.children().iter().rev() {
                    stack.push(*child);
                }
            }
        }
        None
    })
    .flatten()
}

/// Returns the label that one `meta` element declares, when it declares one.
fn meta_charset(document: &zip_dom::Document, meta: NodeId) -> Option<String> {
    if let Some(charset) = document.attribute(meta, "charset") {
        let label = charset.trim();
        if !label.is_empty() {
            return Some(label.to_owned());
        }
    }
    if !document
        .attribute(meta, "http-equiv")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("content-type"))
    {
        return None;
    }
    charset_of_content(document.attribute(meta, "content")?)
}

/// Returns the `charset` parameter of a `content` attribute value.
fn charset_of_content(content: &str) -> Option<String> {
    content.split(';').skip(1).find_map(|parameter| {
        let (name, value) = parameter.split_once('=')?;
        if !name.trim().eq_ignore_ascii_case("charset") {
            return None;
        }
        let value = value
            .trim()
            .trim_matches(|character| character == '"' || character == '\'');
        (!value.is_empty()).then(|| value.to_owned())
    })
}

/// Reads `document.URL` and `document.documentURI`.
///
/// A document the store makes is detached from a loader, so its URL is the URL
/// of an empty page. A parser notes the URL its parse inherits instead: a
/// document from `DOMParser` takes the URL of the document that owns the
/// parser.
fn document_get_url(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = noted_string(scope, arguments.holder(), "__zipDocumentURL")
        .unwrap_or_else(|| String::from("about:blank"));
    if let Some(value) = string(scope, &url) {
        return_value.set(value.into());
    }
}

/// Reads a string property that a creator noted on a document object.
fn noted_string(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
    name: &str,
) -> Option<String> {
    let key = string(scope, name)?;
    holder
        .get(scope, key.into())
        .filter(|value| value.is_string())
        .map(|value| value.to_rust_string_lossy(scope))
}

/// Reads the content type a creator noted on the document object.
///
/// `DOMParser` and `createDocument` know the type before the store does, so
/// they note it on the object. A document the parser built has no note.
fn noted_content_type(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> Option<String> {
    string(scope, "__zipContentType")
        .and_then(|key| holder.get(scope, key.into()))
        .filter(|value| value.is_string())
        .map(|value| value.to_rust_string_lossy(scope))
}

/// Returns the content type that the URL of a document names, when the path
/// of its URL ends in an extension with a type of its own.
///
/// The harness serves an XHTML, SVG and XML resource as `application/xml`, so
/// the stored type cannot tell them apart. The path extension is what the
/// parser of a frame already reads to pick its parser, so it decides the type
/// too: `.xhtml` is XHTML, `.svg` is SVG and `.xml` is XML.
fn resource_content_type(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<&'static str> {
    let url = noted_string(scope, holder, "URL")?;
    let path = url.split(['?', '#']).next().unwrap_or(url.as_str());
    let name = path.rsplit('/').next().unwrap_or(path);
    let (_, extension) = name.rsplit_once('.')?;
    if extension.eq_ignore_ascii_case("html") || extension.eq_ignore_ascii_case("htm") {
        Some("text/html")
    } else if extension.eq_ignore_ascii_case("xhtml") {
        Some("application/xhtml+xml")
    } else if extension.eq_ignore_ascii_case("svg") {
        Some("image/svg+xml")
    } else if extension.eq_ignore_ascii_case("xml") {
        Some("application/xml")
    } else if extension.eq_ignore_ascii_case("gif") {
        Some("image/gif")
    } else if extension.eq_ignore_ascii_case("png") {
        Some("image/png")
    } else if extension.eq_ignore_ascii_case("jpg") || extension.eq_ignore_ascii_case("jpeg") {
        Some("image/jpeg")
    } else if extension.eq_ignore_ascii_case("bmp") {
        Some("image/bmp")
    } else if extension.eq_ignore_ascii_case("css") {
        Some("text/css")
    } else if extension.eq_ignore_ascii_case("txt") {
        Some("text/plain")
    } else {
        None
    }
}

/// Reads the content type of one document object.
fn document_content_type(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> String {
    let noted = noted_content_type(scope, holder);
    // A noted type wins, except for plain XML: the namespace of the document
    // element may still make it XHTML or SVG, and a creator notes
    // `application/xml` before it adds that element.
    if let Some(content_type) = noted.as_deref().filter(|noted| *noted != "application/xml") {
        return content_type.to_owned();
    }
    let root = root_of_receiver(scope, holder);
    // A document loaded from a resource reports the type its URL names. The
    // store knows only HTML and XML, and the harness serves XHTML, SVG and XML
    // all as `application/xml`, so the extension decides. A type a creator
    // noted wins over the URL: a `DOMParser` document carries the URL of the
    // page that parsed it.
    if noted.is_none()
        && root.is_some()
        && let Some(content_type) = resource_content_type(scope, holder)
    {
        return content_type.to_owned();
    }
    with_session(|session| {
        let root = root?;
        let document = &session.document;
        let content_type = document.content_type(root)?;
        // An XML document whose element is in the XHTML namespace is an XHTML
        // document. The store only knows HTML and XML.
        if content_type != "application/xml" {
            return Some(content_type.to_owned());
        }
        // A document the creator made from a namespace keeps that namespace in
        // its content type: XHTML reports `application/xhtml+xml` and SVG
        // reports `image/svg+xml`. MathML and an empty namespace stay XML.
        if document_element_has_namespace(document, root, XHTML_NAMESPACE) {
            return Some("application/xhtml+xml".to_owned());
        }
        if document_element_has_namespace(document, root, SVG_NAMESPACE) {
            return Some("image/svg+xml".to_owned());
        }
        Some(content_type.to_owned())
    })
    .flatten()
    .unwrap_or_else(|| "text/html".to_owned())
}

/// Reports whether one document object is an XML document.
pub(crate) fn document_is_xml(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> bool {
    document_content_type(scope, holder) != "text/html"
}

/// Reads `document.contentType`.
pub(crate) fn document_get_content_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let content_type = document_content_type(scope, arguments.holder());
    if let Some(content_type) = string(scope, &content_type) {
        return_value.set(content_type.into());
    }
}

/// Reads `document.title`.
pub(crate) fn document_get_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let title = with_session(|session| {
        root.map(|root| dom::title_of(&session.document, root))
            .unwrap_or_default()
    })
    .unwrap_or_default();
    if let Some(title) = string(scope, &title) {
        return_value.set(title.into());
    }
}

/// Writes `document.title`.
pub(crate) fn document_set_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let title = value.to_rust_string_lossy(scope);
    let Some(root) = root_of_receiver(scope, arguments.holder()) else {
        return;
    };
    let result = with_session_mut(|session| dom::set_title(&mut session.document, root, &title));
    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

/// The document root element that `root` stands for, as `documentElement`.
fn document_element_for(document: &zip_dom::Document, root: Option<NodeId>) -> Option<NodeId> {
    match root {
        Some(root) if root != document.root() => document.document_element_of(root),
        _ => dom::document_element(document),
    }
}

/// Returns `true` when `node` is an HTML element with one of `names`.
fn is_html_element(document: &zip_dom::Document, node: NodeId, names: &[&str]) -> bool {
    document.element_namespace_uri(node) == Some(Namespace::Html.uri())
        && document
            .element_name(node)
            .is_some_and(|local| names.iter().any(|name| local.eq_ignore_ascii_case(name)))
}

/// Returns the first direct child of `parent` that is an HTML element in `names`.
fn first_html_child(
    document: &zip_dom::Document,
    parent: NodeId,
    names: &[&str],
) -> Option<NodeId> {
    document
        .node(parent)?
        .children()
        .iter()
        .copied()
        .find(|child| is_html_element(document, *child, names))
}

/// Returns the body or frameset element of a document, by the `body` getter.
fn body_element_for(document: &zip_dom::Document, root: Option<NodeId>) -> Option<NodeId> {
    let document_element = document_element_for(document, root)?;
    if !is_html_element(document, document_element, &["html"]) {
        return None;
    }
    first_html_child(document, document_element, &["body", "frameset"])
}

/// Reads `document.body`.
pub(crate) fn document_get_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| body_element_for(&session.document, root)).flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Writes `document.body`.
pub(crate) fn document_set_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    enum BodyError {
        Type,
        Hierarchy,
    }
    let Some(root) = root_of_receiver(scope, arguments.holder()) else {
        return;
    };
    let node = value
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object));
    let result = with_session_mut(|session| {
        let Some(node) = node else {
            return Err(BodyError::Type);
        };
        let document = &mut session.document;
        if document.element_namespace_uri(node) != Some(Namespace::Html.uri()) {
            return Err(BodyError::Type);
        }
        if !is_html_element(document, node, &["body", "frameset"]) {
            return Err(BodyError::Hierarchy);
        }
        let Some(document_element) = document_element_for(document, Some(root)) else {
            return Err(BodyError::Hierarchy);
        };
        let old = if is_html_element(document, document_element, &["html"]) {
            first_html_child(document, document_element, &["body", "frameset"])
        } else {
            None
        };
        if old == Some(node) {
            return Ok(());
        }
        match old {
            Some(old) => dom::replace_child(document, document_element, node, old),
            None => dom::insert_before(document, document_element, node, None),
        }
        .map_err(|_| BodyError::Hierarchy)
    });
    match result {
        Some(Err(BodyError::Type)) => {
            throw_type_error(scope, "document.body needs a body or frameset element");
        }
        Some(Err(BodyError::Hierarchy)) => {
            throw_dom_exception(
                scope,
                "HierarchyRequestError",
                "the body cannot be inserted there",
            );
        }
        _ => {}
    }
}

/// Reads `document.head`.
pub(crate) fn document_get_head(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| {
        let document = &session.document;
        let document_element = document_element_for(document, root)?;
        if !is_html_element(document, document_element, &["html"]) {
            return None;
        }
        first_html_child(document, document_element, &["head"])
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.doctype`.
pub(crate) fn document_get_doctype(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.doctype_of(root),
        _ => dom::doctype(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(doctype_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.documentElement`.
pub(crate) fn document_get_document_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.document_element_of(root),
        _ => dom::document_element(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
