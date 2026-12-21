import { parseSrcsetAttribute } from './srcset';
import { selectImageSource } from './select';
import type { ImageElement } from './types';

(globalThis as unknown as Record<string, unknown>)['__zipImageParseSrcset'] = parseSrcsetAttribute;
(globalThis as unknown as Record<string, unknown>)['__zipImageSelectSource'] = selectImageSource;
(globalThis as unknown as Record<string, unknown>)['__zipImageCurrentSrc'] = function (
  node: ImageElement | null | undefined,
) {
  if (node === null || typeof node !== 'object' || node.localName !== 'img') {
    return '';
  }
  if (typeof globalThis.__zipImageStoredCurrentSrc === 'function') {
    var stored = globalThis.__zipImageStoredCurrentSrc(node);
    if (stored !== null && stored !== undefined) return stored;
  }
  var selected = selectImageSource(node);
  return selected === null ? '' : selected.url;
};
(globalThis as unknown as Record<string, unknown>)['__zipImageSourceChanged'] = function (
  node: ImageElement | null | undefined,
): void {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
  if (node.localName === 'image' && node.namespaceURI === 'http://www.w3.org/2000/svg') {
    if (typeof globalThis.__zipImageReload === 'function') {
      globalThis.__zipImageReload(node);
    }
    return;
  }
  var target: ImageElement | null | undefined = node;
  if (node.localName === 'source') {
    target = node.nextElementSibling;
    while (target !== null && target !== undefined && target.localName !== 'img') {
      target = target.nextElementSibling;
    }
    if (target === null || target === undefined) return;
  }
  if (target.localName !== 'img') return;
  if (typeof globalThis.__zipImageReload === 'function') {
    globalThis.__zipImageReload(target);
  }
};

if (globalThis.devicePixelRatio === undefined) {
  Object.defineProperty(globalThis, 'devicePixelRatio', {
    value: 1,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
