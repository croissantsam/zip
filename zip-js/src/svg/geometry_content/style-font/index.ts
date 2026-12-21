// Entry point of the SVG text layout and image intrinsic bundle. The globals
// and the document hooks are installed in the original order.

import { inheritedFont, styleSnapshot } from './style';
import { notRendered } from './attributes';
import { htmlTextLayout } from './html-layout';
import { textBox, textChars } from './text-layout';
import { rangeClientRect } from './range';
import { imageIntrinsic } from './image';
import { caretPositionFromPoint } from './caret';
import { boxToClient } from './box';

(
  globalThis as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | null }
).__zipSvgHitStyles ??= null;
(globalThis as unknown as { __zipSvgStyleSnapshot: unknown }).__zipSvgStyleSnapshot = styleSnapshot;
(globalThis as unknown as { __zipSvgNotRendered: unknown }).__zipSvgNotRendered = notRendered;
(globalThis as unknown as { __zipSvgHtmlTextLayout: unknown }).__zipSvgHtmlTextLayout =
  htmlTextLayout;
(globalThis as unknown as { __zipSvgHtmlInlineWidth: unknown }).__zipSvgHtmlInlineWidth = function (
  element: Element,
) {
  return htmlTextLayout(element).width;
};
(globalThis as unknown as { __zipSvgCaretFromPoint: unknown }).__zipSvgCaretFromPoint =
  caretPositionFromPoint;
if (globalThis.document && typeof globalThis.document.caretPositionFromPoint !== 'function') {
  try {
    (globalThis.document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint =
      function (x: unknown, y: unknown) {
        return caretPositionFromPoint(Number(x), Number(y));
      };
  } catch (error) {}
}
if (
  typeof globalThis.Document === 'function' &&
  globalThis.Document.prototype &&
  typeof globalThis.Document.prototype.caretPositionFromPoint !== 'function'
) {
  try {
    Object.defineProperty(globalThis.Document.prototype, 'caretPositionFromPoint', {
      configurable: true,
      writable: true,
      value: function (x: unknown, y: unknown) {
        if (typeof globalThis.__zipSvgCaretFromPoint !== 'function') return null;
        return globalThis.__zipSvgCaretFromPoint(Number(x), Number(y));
      },
    });
  } catch (error) {}
}
(globalThis as unknown as { __zipSvgBoxToClient: unknown }).__zipSvgBoxToClient = boxToClient;
(globalThis as unknown as { __zipSvgTextBox: unknown }).__zipSvgTextBox = textBox;
(globalThis as unknown as { __zipSvgTextChars: unknown }).__zipSvgTextChars = textChars;
(globalThis as unknown as { __zipSvgTextFont: unknown }).__zipSvgTextFont = inheritedFont;
(globalThis as unknown as { __zipSvgRangeClientRect: unknown }).__zipSvgRangeClientRect =
  rangeClientRect;
(globalThis as unknown as { __zipSvgImageIntrinsic: unknown }).__zipSvgImageIntrinsic =
  imageIntrinsic;
