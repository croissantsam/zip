// Parsing and selection of the image sources of an `img` element: the `srcset`
// attribute, the `sizes` attribute, the `picture` element and `currentSrc`.
// The image loading itself lives in `connection.rs`; this module only decides
// which URL the element selects.

interface Viewport { width: number; height: number; }
interface CssToken {
  kind: string;
  value?: string;
  number?: number;
  unit?: string;
  name?: string;
  open?: string;
  tokens?: CssToken[];
  raw?: string;
}
interface CssLength { px: number; zero?: boolean; percent?: number; }
interface CalcValue { value: number; unit: string; }
interface SrcsetCandidate {
  url: string;
  width: number | null;
  density: number | null;
  height: number | null;
  fromSrcset?: boolean;
}
interface ImageStyle {
  display?: string;
  getPropertyValue(name: string): string;
  [key: string]: unknown;
}
interface ImageView {
  innerWidth?: number;
  innerHeight?: number;
  getComputedStyle?: (element: unknown) => ImageStyle | null;
}
interface ImageDocument {
  defaultView?: ImageView | null;
  baseURI?: string;
}
interface ImageElement {
  nodeType?: number;
  localName?: string;
  namespaceURI?: string;
  isConnected?: boolean;
  ownerDocument?: ImageDocument | null;
  parentNode?: ImageElement | null;
  parentElement?: ImageElement | null;
  firstChild?: ImageElement | null;
  nextSibling?: ImageElement | null;
  nextElementSibling?: ImageElement | null;
  getAttribute: (name: string) => string | null;
  hasAttribute: (name: string) => boolean;
}
interface TokenPosition { index: number; }
interface MediaResult { valid: boolean; value?: boolean | string | undefined; }

function isAsciiWhitespace(c: unknown) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
}

function asciiLower(text: unknown): string {
  return String(text).replace(/[A-Z]/g, function (c: string) {
    return String.fromCharCode(c.charCodeAt(0) + 32);
  });
}

function trimAsciiWhitespace(text: string): string {
  var start = 0;
  var end = text.length;
  while (start < end && isAsciiWhitespace(text[start])) start++;
  while (end > start && isAsciiWhitespace(text[end - 1])) end--;
  return text.slice(start, end);
}

