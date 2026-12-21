(function () {
  'use strict';

  var INDEX_LIMIT = 4294967295;
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';
  var XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

  interface AttrLike { __zipOwner?: unknown; }
  interface ElementLike extends Element { __zipOwner?: unknown; }
  interface AttrState {
    element: Element | null;
    name: string;
    value: string;
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }
  interface AttrInfo {
    name: string;
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }
  interface NameParts {
    localName: string;
    prefix: string | null;
    namespaceURI: string | null;
  }
  interface RealmBridge {
    __zipAttributeFor?: (element: unknown, row: unknown, delegated?: boolean) => AttrLike | null;
  }
  interface NamedMapTarget { __zipAttrMap?: boolean; }

  var STATE = new WeakMap<object, AttrState>();
  var OWNED = new WeakMap<object, Map<unknown, AttrLike>>();
  var MAPS = new WeakMap<object, object>();
  var ELEMENTS = new WeakMap<object, Element>();
  var ATTR_BRAND = new WeakSet<object>();
  var MAP_BRAND = new WeakSet<object>();
  type AttributeRow = [string, string, string | null | undefined, string, string | null | undefined];
  type AttributeRows = AttributeRow[];

  function rowsOf(element: Element): AttributeRows | null {
    var rows = globalThis.__zipAttributeList(element) as unknown as AttributeRows | null;
    return rows === null ? null : rows;
  }

  // An HTML document lowercases an attribute name; any other document keeps
  // the case it is given.
  function inHtmlDocument(node: Node): boolean {
    var doc = node.nodeType === 9 ? node as Document : node.ownerDocument;
    if (doc === null || doc === undefined || doc.documentElement === null) {
      return false;
    }
    return doc.documentElement.namespaceURI === XHTML_NS;
  }

  // The name methods lowercase their argument only for an element of the HTML
  // namespace inside an HTML document. A foreign element in an HTML document
  // keeps the case of its attribute names.
  function attributeName(element: Element, qualified: string): string {
    if (element.namespaceURI !== XHTML_NS) {
      return qualified;
    }
    return inHtmlDocument(element) ? qualified.toLowerCase() : qualified;
  }

  function requireElement(element: Element): AttributeRows {
    var rows = rowsOf(element);
    if (rows === null) {
      throw new TypeError('Illegal invocation');
    }
    return rows;
  }

  function checkName(name: unknown): string {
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
  function checkNewAttributeName(name: unknown): string {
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

  function isIndex(key: unknown): key is string {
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

  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }
