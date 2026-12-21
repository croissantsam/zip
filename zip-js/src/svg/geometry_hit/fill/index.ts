import { documentHitTest } from './hit-test';

// The document hit test, shared with the pointer target of the layout.
(
  globalThis as unknown as {
    __zipSvgElementFromPoint: (doc: Document, x: number, y: number) => Element | Document | null;
  }
).__zipSvgElementFromPoint = documentHitTest;
(
  globalThis as unknown as {
    __zipSvgElementsFromPoint: (doc: Document, x: number, y: number) => Array<Element | Document>;
  }
).__zipSvgElementsFromPoint = function (doc: Document, x: number, y: number) {
  var hit = documentHitTest(doc, x, y);
  return hit === null ? [] : [hit];
};
