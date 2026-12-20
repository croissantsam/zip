(function () {
  'use strict';

  var INDEX_LIMIT = 4294967295;
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

  var STATE = new WeakMap();
  var OWNED = new WeakMap();
  var MAPS = new WeakMap();
  var ELEMENTS = new WeakMap();
  var ATTR_BRAND = new WeakSet();
  var MAP_BRAND = new WeakSet();
  type AttributeRow = [unknown, string, unknown, unknown, string];
  type AttributeRows = AttributeRow[];

  function rowsOf(element): AttributeRows | null {
    var rows = globalThis.__zipAttributeList(element) as unknown as AttributeRows | null;
    return rows === null ? null : rows;
  }

  // An HTML document lowercases an attribute name; any other document keeps
  // the case it is given.
  function inHtmlDocument(node) {
    var doc = node.nodeType === 9 ? node : node.ownerDocument;
    if (!doc || doc.documentElement === null) {
      return false;
    }
    return doc.documentElement.namespaceURI === XHTML_NS;
  }

  // The name methods lowercase their argument only for an element of the HTML
  // namespace inside an HTML document. A foreign element in an HTML document
  // keeps the case of its attribute names.
  function attributeName(element, qualified) {
    if (element.namespaceURI !== XHTML_NS) {
      return qualified;
    }
    return inHtmlDocument(element) ? qualified.toLowerCase() : qualified;
  }

  function requireElement(element) {
    var rows = rowsOf(element);
    if (rows === null) {
      throw new TypeError('Illegal invocation');
    }
    return rows;
  }

  function checkName(name) {
    var qualified = String(name);
    if (qualified === '') {
      throw new DOMException(
        "The qualified name provided ('') is empty.", 'InvalidCharacterError'
      );
    }
    return qualified;
  }

  // `createAttribute` checks its name against the attribute rule: every
  // character except a null, an ASCII whitespace, `/`, `>` and `=` is allowed.
  function checkNewAttributeName(name) {
    var qualified = checkName(name);
    for (var index = 0; index < qualified.length; index++) {
      var code = qualified.charCodeAt(index);
      if (code === 0 || code === 0x2F || code === 0x3E || code === 0x3D ||
          code === 9 || code === 10 || code === 12 || code === 13 || code === 32) {
        throw new DOMException(
          "The qualified name provided ('" + qualified +
          "') contains an invalid character.", 'InvalidCharacterError'
        );
      }
    }
    return qualified;
  }

  function isIndex(key) {
    if (typeof key !== 'string') {
      return false;
    }
    var number = Number(key);
    if (!isFinite(number) || Math.floor(number) !== number) {
      return false;
    }
    if (number < 0 || number >= INDEX_LIMIT) {
      return false;
    }
    return String(number) === key;
  }

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

