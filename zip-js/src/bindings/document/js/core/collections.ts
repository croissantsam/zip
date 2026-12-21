import { Document } from './document-class';

export function installDocumentCollections(): void {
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
}
