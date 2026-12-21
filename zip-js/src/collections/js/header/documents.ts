import { host as zipHost } from 'zip:host';
import type { CollectionNode } from './types';
import { XHTML_NS } from './state';
import { collectionFrom, intrinsic, isHtmlElement } from './collection';
import { descendants } from './queries';

// `document.scripts`: the live collection of the script elements of the
// document. The document module installs the getter.

(zipHost as unknown as { __zipDocumentScripts: unknown }).__zipDocumentScripts = function (
  document: CollectionNode,
) {
  return collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'script' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
};

// `document.images`: the live collection of the image elements of the
// document.
(zipHost as unknown as { __zipDocumentImages: unknown }).__zipDocumentImages = function (
  document: CollectionNode,
) {
  return collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'img' && intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
};

// `document.links`: the live collection of `a` and `area` elements that hold
// an `href` attribute, in tree order.
export var DOCUMENT_LINKS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentLinks: unknown }).__zipDocumentLinks = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_LINKS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'namespaceURI') === XHTML_NS &&
        (intrinsic(element, 'localName') === 'a' || intrinsic(element, 'localName') === 'area') &&
        element.hasAttribute('href')
      );
    });
  });
  DOCUMENT_LINKS.set(document, collection);
  return collection;
};

// `document.embeds` and `document.plugins`: the same live collection of the
// embed elements of the document.
export var DOCUMENT_EMBEDS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentEmbeds: unknown }).__zipDocumentEmbeds = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_EMBEDS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'embed' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
  DOCUMENT_EMBEDS.set(document, collection);
  return collection;
};

// Named properties of a Document: the named elements of the HTML standard.
export var DOCUMENT_NAMED_COLLECTIONS = new WeakMap<object, Map<string, object>>();
export function isNamedElementType(element: CollectionNode): boolean {
  if (!isHtmlElement(element)) {
    return false;
  }
  var local = intrinsic(element, 'localName');
  return (
    local === 'embed' ||
    local === 'form' ||
    local === 'iframe' ||
    local === 'img' ||
    local === 'object'
  );
}
export function isNamedElementWith(element: CollectionNode, name: unknown): boolean {
  if (typeof name !== 'string' || name === '' || !isNamedElementType(element)) {
    return false;
  }
  if (element.getAttribute('name') === name) {
    return true;
  }
  var local = intrinsic(element, 'localName');
  if (local === 'object' && element.getAttribute('id') === name) {
    return true;
  }
  if (local === 'img') {
    var attr = element.getAttribute('name');
    if (attr !== null && attr !== undefined && attr !== '' && element.getAttribute('id') === name) {
      return true;
    }
  }
  return false;
}
export function documentNamedElements(doc: CollectionNode, name: unknown): CollectionNode[] {
  return descendants(doc, function (element) {
    return isNamedElementWith(element, name);
  });
}
export function documentNamedNames(doc: CollectionNode): string[] {
  var names: string[] = [];
  var elements = descendants(doc, isNamedElementType);
  for (var index = 0; index < elements.length; index++) {
    var element = elements[index]!;
    var id = element.getAttribute('id');
    if (id && isNamedElementWith(element, id) && names.indexOf(id) === -1) {
      names.push(id);
    }
    var name = element.getAttribute('name');
    if (name && isNamedElementWith(element, name) && names.indexOf(name) === -1) {
      names.push(name);
    }
  }
  return names;
}
export function documentNamedCollection(doc: CollectionNode, name: string): object {
  var perDocument = DOCUMENT_NAMED_COLLECTIONS.get(doc);
  if (!perDocument) {
    perDocument = new Map<string, object>();
    DOCUMENT_NAMED_COLLECTIONS.set(doc, perDocument);
  }
  var existing = perDocument.get(name);
  if (existing) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return documentNamedElements(doc, name);
  });
  perDocument.set(name, collection);
  return collection;
}
(zipHost as unknown as { __zipDocumentNamedGet: unknown }).__zipDocumentNamedGet = function (
  doc: CollectionNode,
  name: unknown,
) {
  var elements = documentNamedElements(doc, name);
  if (elements.length === 0) {
    return undefined;
  }
  if (elements.length === 1) {
    var element = elements[0]!;
    if (intrinsic(element, 'localName') === 'iframe') {
      var view = element.contentWindow;
      if (view !== null && view !== undefined) {
        return view;
      }
    }
    return element;
  }
  return documentNamedCollection(doc, String(name));
};
(zipHost as unknown as { __zipDocumentNamedHas: unknown }).__zipDocumentNamedHas = function (
  doc: CollectionNode,
  name: unknown,
) {
  return documentNamedElements(doc, name).length > 0;
};
(zipHost as unknown as { __zipDocumentNamedKeys: unknown }).__zipDocumentNamedKeys = function (
  doc: CollectionNode,
) {
  return documentNamedNames(doc);
};
