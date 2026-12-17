//! Processing instruction attributes.
//!
//! The feature-module contract is in [`super`]. A processing instruction keeps
//! no attribute store: the pseudo-attributes are a view of its `data`, parsed
//! with the XML `PseudoAtts` production of the xml-stylesheet rule. A write
//! rewrites the data, so a clone copies the attributes through the data and the
//! mutation observer sees one `characterData` record. The write goes through the
//! `data` accessor of `CharacterData.prototype` and not through the own accessor
//! of the wrapper, so a live range inside the data collapses to offset 0.
//!
//! The methods live on the `ProcessingInstruction` prototype. An element has
//! its own attribute methods, so it keeps the `Element` behaviour, and other
//! nodes do not expose the processing instruction syntax.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The processing instruction attribute methods of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var prototypes = globalThis.__zipPrototypes;
  var nodeProto = prototypes && prototypes.node;
  if (!nodeProto) {
    throw new Error('cannot find the Node prototype');
  }

  function instruction(node) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 7) {
      throw new TypeError('Illegal invocation');
    }
    return node;
  }

  function dataOf(node) {
    var data = node.nodeValue;
    return data === null || data === undefined ? '' : String(data);
  }

  function isSpace(code) {
    return code === 0x20 || code === 0x09 || code === 0x0A || code === 0x0D;
  }

  // XML's Char production.
  function isChar(code) {
    return code === 0x09 || code === 0x0A || code === 0x0D ||
      (code >= 0x20 && code <= 0xD7FF) ||
      (code >= 0xE000 && code <= 0xFFFD) ||
      (code >= 0x10000 && code <= 0x10FFFF);
  }

  // XML's NameStartChar production.
  function isNameStart(code) {
    return code === 0x3A || code === 0x5F ||
      (code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A) ||
      (code >= 0xC0 && code <= 0xD6) || (code >= 0xD8 && code <= 0xF6) ||
      (code >= 0xF8 && code <= 0x2FF) || (code >= 0x370 && code <= 0x37D) ||
      (code >= 0x37F && code <= 0x1FFF) || (code >= 0x200C && code <= 0x200D) ||
      (code >= 0x2070 && code <= 0x218F) || (code >= 0x2C00 && code <= 0x2FEF) ||
      (code >= 0x3001 && code <= 0xD7FF) || (code >= 0xF900 && code <= 0xFDCF) ||
      (code >= 0xFDF0 && code <= 0xFFFD) || (code >= 0x10000 && code <= 0xEFFFF);
  }

  // XML's NameChar production.
  function isNameChar(code) {
    return isNameStart(code) || code === 0x2D || code === 0x2E ||
      (code >= 0x30 && code <= 0x39) || code === 0xB7 ||
      (code >= 0x300 && code <= 0x36F) || (code >= 0x203F && code <= 0x2040);
  }

  function width(code) {
    return code > 0xFFFF ? 2 : 1;
  }

  function isName(text) {
    if (text.length === 0) {
      return false;
    }
    var first = text.codePointAt(0);
    if (!isNameStart(first)) {
      return false;
    }
    var index = width(first);
    while (index < text.length) {
      var code = text.codePointAt(index);
      if (!isNameChar(code)) {
        return false;
      }
      index += width(code);
    }
    return true;
  }

  function isAllChar(text) {
    var index = 0;
    while (index < text.length) {
      var code = text.codePointAt(index);
      if (!isChar(code)) {
        return false;
      }
      index += width(code);
    }
    return true;
  }

  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

  // Reads one Reference at `start` and returns its text and the index after it.
  function referenceAt(text, start) {
    var end = text.indexOf(';', start + 1);
    if (end < 0) {
      return null;
    }
    var body = text.slice(start + 1, end);
    var value;
    if (body.charAt(0) === '#') {
      var hexadecimal = body.charAt(1) === 'x';
      var digits = body.slice(hexadecimal ? 2 : 1);
      var pattern = hexadecimal ? /^[0-9a-fA-F]+$/ : /^[0-9]+$/;
      if (!pattern.test(digits)) {
        return null;
      }
      var code = parseInt(digits, hexadecimal ? 16 : 10);
      if (!isChar(code)) {
        return null;
      }
      value = String.fromCodePoint(code);
    } else {
      if (!Object.prototype.hasOwnProperty.call(ENTITIES, body)) {
        return null;
      }
      value = ENTITIES[body];
    }
    return { value: value, end: end + 1 };
  }

  // Parses the whole data as PseudoAtts. Returns null on any violation.
  function parseData(data) {
    var attributes = [];
    var seen = Object.create(null);
    var index = 0;
    var length = data.length;
    for (;;) {
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      if (index >= length) {
        return attributes;
      }
      var start = index;
      var first = data.codePointAt(index);
      if (!isNameStart(first)) {
        return null;
      }
      index += width(first);
      while (index < length) {
        var next = data.codePointAt(index);
        if (!isNameChar(next)) {
          break;
        }
        index += width(next);
      }
      var name = data.slice(start, index);
      if (seen[name]) {
        return null;
      }
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      if (index >= length || data.charAt(index) !== '=') {
        return null;
      }
      index += 1;
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      var quote = data.charAt(index);
      if (index >= length || (quote !== '"' && quote !== "'")) {
        return null;
      }
      index += 1;
      var value = '';
      for (;;) {
        if (index >= length) {
          return null;
        }
        var character = data.charAt(index);
        if (character === quote) {
          index += 1;
          break;
        }
        if (character === '<') {
          return null;
        }
        if (character === '&') {
          var reference = referenceAt(data, index);
          if (reference === null) {
            return null;
          }
          value += reference.value;
          index = reference.end;
          continue;
        }
        var code = data.codePointAt(index);
        if (!isChar(code)) {
          return null;
        }
        value += data.slice(index, index + width(code));
        index += width(code);
      }
      seen[name] = true;
      attributes.push([name, value]);
      if (index < length && !isSpace(data.charCodeAt(index))) {
        return null;
      }
    }
  }

  function attributesOf(node) {
    var attributes = parseData(dataOf(node));
    return attributes === null ? [] : attributes;
  }

  function invalidCharacter() {
    return new DOMException(
      'The qualified name or the value of the attribute is not allowed.',
      'InvalidCharacterError'
    );
  }

  function escapeValue(value) {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Writes the whole data as PseudoAtts.
  //
  // A processing instruction wrapper carries its own `data` accessor, which
  // hides the one of `CharacterData.prototype`. The range module wraps that
  // prototype accessor and records a replacement of the whole data there, so
  // a write goes through it: a live range inside the data then collapses to
  // offset 0, as the standard says. The descriptor is read at call time
  // because the range module wraps the accessor after this module installs.
  function write(node, attributes) {
    var parts = [];
    for (var index = 0; index < attributes.length; index += 1) {
      parts.push(attributes[index][0] + '="' + escapeValue(attributes[index][1]) + '"');
    }
    var text = parts.join(' ');
    var data = globalThis.CharacterData &&
      Object.getOwnPropertyDescriptor(globalThis.CharacterData.prototype, 'data');
    if (data && typeof data.set === 'function') {
      data.set.call(node, text);
      return;
    }
    node.data = text;
  }

  function indexOf(attributes, name) {
    for (var index = 0; index < attributes.length; index += 1) {
      if (attributes[index][0] === name) {
        return index;
      }
    }
    return -1;
  }

  // Collected first, then copied onto the ProcessingInstruction prototype
  // once that prototype exists below.
  var attributeMethods = Object.create(null);

  function define(name, value) {
    attributeMethods[name] = value;
  }

  define('getAttribute', function (name) {
    instruction(this);
    var attributes = attributesOf(this);
    var position = indexOf(attributes, String(name));
    return position < 0 ? null : attributes[position][1];
  });

  define('hasAttribute', function (name) {
    instruction(this);
    return indexOf(attributesOf(this), String(name)) >= 0;
  });

  define('getAttributeNames', function () {
    instruction(this);
    return attributesOf(this).map(function (attribute) { return attribute[0]; });
  });

  define('setAttribute', function (name, value) {
    instruction(this);
    var qualified = String(name);
    var text = String(value);
    if (!isName(qualified) || !isAllChar(text)) {
      throw invalidCharacter();
    }
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position < 0) {
      attributes.push([qualified, text]);
    } else {
      attributes[position][1] = text;
    }
    write(this, attributes);
  });

  define('removeAttribute', function (name) {
    instruction(this);
    var qualified = String(name);
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position < 0) {
      return;
    }
    attributes.splice(position, 1);
    write(this, attributes);
  });

  define('toggleAttribute', function (name, force) {
    instruction(this);
    var qualified = String(name);
    if (!isName(qualified)) {
      throw invalidCharacter();
    }
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position >= 0) {
      if (force !== undefined && force) {
        return true;
      }
      attributes.splice(position, 1);
      write(this, attributes);
      return false;
    }
    if (force !== undefined && !force) {
      return false;
    }
    attributes.push([qualified, '']);
    write(this, attributes);
    return true;
  });

  // A processing instruction is character data, so its prototype sits on
  // `CharacterData.prototype` and it inherits `deleteData`, `substringData`
  // and the other data methods, as the standard says. The class also answers
  // `instanceof` through the node type of the value.
  function ProcessingInstruction() {
    throw new TypeError('Illegal constructor');
  }
  var CHARACTER_DATA = globalThis.CharacterData !== undefined &&
    globalThis.CharacterData.prototype !== undefined
    ? globalThis.CharacterData.prototype
    : nodeProto;
  ProcessingInstruction.prototype = Object.create(CHARACTER_DATA);
  for (var methodName in attributeMethods) {
    Object.defineProperty(ProcessingInstruction.prototype, methodName, {
      value: attributeMethods[methodName], writable: true, enumerable: true, configurable: true
    });
  }
  Object.defineProperty(ProcessingInstruction.prototype, 'constructor', {
    value: ProcessingInstruction, writable: true, configurable: true
  });
  Object.defineProperty(ProcessingInstruction.prototype, 'target', {
    get: function () { return instruction(this).nodeName; },
    enumerable: true,
    configurable: true
  });
  // The wrapper builder reads this table, so a node of type 7 now takes this
  // prototype and inherits the character-data methods.
  if (prototypes) {
    prototypes.processingInstruction = ProcessingInstruction.prototype;
  }
  // A stylesheet processing instruction exposes a sheet whose href is the
  // decoded pseudo-attribute value. The object is stable while the data stays.
  var SHEETS = new WeakMap();
  Object.defineProperty(ProcessingInstruction.prototype, 'sheet', {
    get: function () {
      var node = instruction(this);
      if (node.target !== 'xml-stylesheet') {
        return null;
      }
      var attributes = attributesOf(node);
      var position = indexOf(attributes, 'href');
      if (position < 0) {
        return null;
      }
      var href = attributes[position][1];
      var cached = SHEETS.get(node);
      if (cached !== undefined && cached.href === href) {
        return cached.sheet;
      }
      var sheet = { href: href };
      SHEETS.set(node, { href: href, sheet: sheet });
      return sheet;
    },
    enumerable: true,
    configurable: true
  });
  // `hasAttributes` is not a member of `Node` (the historical-features case
  // checks that), but a processing instruction reads its pseudo-attributes
  // with it, as its sibling attribute methods do.
  Object.defineProperty(ProcessingInstruction.prototype, 'hasAttributes', {
    value: function () {
      instruction(this);
      return attributesOf(this).length > 0;
    },
    writable: true,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(ProcessingInstruction.prototype, Symbol.toStringTag, {
    value: 'ProcessingInstruction', configurable: true
  });
  Object.defineProperty(ProcessingInstruction, Symbol.hasInstance, {
    value: function (value) {
      return value !== null && typeof value === 'object' && value.nodeType === 7;
    },
    configurable: true
  });

  globalThis.ProcessingInstruction = ProcessingInstruction;
  globalThis.__zipValidateProcessingInstruction = function (target, data) {
    var name = String(target);
    var text = String(data);
    if (!isName(name) || text.indexOf('?>') >= 0) {
      throw invalidCharacter();
    }
    return [name, text];
  };
})();
"#;

/// Installs the processing instruction attribute methods into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the processing instruction methods".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the processing instruction hooks to the `document` object.
///
/// The attributes are a view of the data, so the creator needs one hook only:
/// the target and the data are validated before the node is made.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let Some(name) = super::bindings::string(scope, "createProcessingInstruction") else {
        return;
    };
    let Some(create) = document.get(scope, name.into()) else {
        return;
    };
    let Some(document_key) = super::bindings::string(scope, "__zipProcessingDocument") else {
        return;
    };
    let Some(create_key) = super::bindings::string(scope, "__zipProcessingCreate") else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    global.set(scope, document_key.into(), document.into());
    global.set(scope, create_key.into(), create);
    if let Some(source) = v8::String::new(scope, WRAPPER) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    global.delete(scope, document_key.into());
    global.delete(scope, create_key.into());
}

/// Wraps the creator so it validates the target and the data.
const WRAPPER: &str = r#"
(function () {
  'use strict';

  var document = globalThis.__zipProcessingDocument;
  var create = globalThis.__zipProcessingCreate;
  if (typeof create !== 'function') {
    return;
  }
  Object.defineProperty(document, 'createProcessingInstruction', {
    value: function (target, data) {
      var checked = globalThis.__zipValidateProcessingInstruction(target, data);
      return create.call(this, checked[0], checked[1]);
    },
    writable: true,
    configurable: true
  });
})();
"#;
