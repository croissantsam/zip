(function () {
  'use strict';

  interface ConnDocument extends Document {
    __zipReferrerPolicy?: string;
    __zipContentLanguage?: string;
    __zipDefaultStyleTitle?: string;
    __zipCurrentScriptURL?: string;
    __zipCurrentScriptPosition?: unknown;
    __zipLoadEpoch?: number;
    __zipUpgradeInsecureRequests?: boolean;
  }
  interface ConnView {
    eval?: (code: string) => unknown;
    reportError?: (error: unknown) => void;
    frameElement?: ConnNode | null;
    innerHeight?: number;
    getComputedStyle?: (element: ConnNode, pseudo?: string | null) => CSSStyleDeclaration;
    __zipFrameActive?: boolean;
  }
  interface ConnNode {
    nodeType: number;
    localName?: string | null;
    namespaceURI?: string | null;
    isConnected?: boolean;
    ownerDocument?: ConnDocument | null;
    getAttribute(name: string): string | null;
    getAttributeNS(ns: string, name: string): string | null;
    hasAttribute(name: string): boolean;
    childNodes: ArrayLike<ConnNode>;
    data: string;
    parentNode?: ConnNode | null;
    parentElement?: ConnNode | null;
    firstChild?: ConnNode | null;
    nextSibling?: ConnNode | null;
    previousElementSibling?: ConnNode | null;
    getRootNode?(): ConnNode;
    dispatchEvent(event: Event): boolean;
    onload?: unknown;
    content?: unknown;
    __zipParserInserted?: boolean;
    __zipCSPInlinePosition?: unknown;
    __zipCSPBlockedStyleAttr?: unknown;
    __zipCSSOMStyleAttr?: unknown;
    __zipCSPPendingStack?: unknown;
  }
  type ConnectionGlobals = { __zipConnectionClasses?: boolean; __zipScriptImportPolicy?: string; };
  if ((globalThis as unknown as ConnectionGlobals).__zipConnectionClasses === true) {
    return;
  }
  (globalThis as unknown as ConnectionGlobals).__zipConnectionClasses = true;

  var CURRENT_SCRIPT_VALUES = new WeakMap<object, ConnNode | null | undefined>();
  var CURRENT_SCRIPT_FRAMES = new WeakMap<object, Array<{ had: boolean; value: ConnNode | null | undefined }>>();
  var CURRENT_SCRIPT_STACK: Array<ConnDocument | null> = [];
  function enterCurrentScript(node: ConnNode | null | undefined): ConnDocument | null {
    var doc = (node && node.ownerDocument ? node.ownerDocument : globalThis.document) as ConnDocument;
    if (doc === null || doc === undefined) return null;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined) {
      frames = [];
      CURRENT_SCRIPT_FRAMES.set(doc, frames);
    }
    frames.push({ had: CURRENT_SCRIPT_VALUES.has(doc), value: CURRENT_SCRIPT_VALUES.get(doc) });
    var value: ConnNode | null = null;
    try {
      var root = typeof node?.getRootNode === 'function' ? (node as ConnNode).getRootNode!() : doc;
      value = root === doc ? (node as ConnNode) : null;
    } catch (error) {}
    CURRENT_SCRIPT_VALUES.set(doc, value);
    return doc;
  }
  function leaveCurrentScript(doc: ConnDocument | null | undefined): void {
    if (doc === null || doc === undefined) return;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined || frames.length === 0) return;
    var frame = frames.pop()!;
    if (frame.had) CURRENT_SCRIPT_VALUES.set(doc, frame.value);
    else CURRENT_SCRIPT_VALUES.delete(doc);
    if (frames.length === 0) CURRENT_SCRIPT_FRAMES.delete(doc);
  }
  (globalThis as unknown as { __zipEnterCurrentScript: typeof enterCurrentScript }).__zipEnterCurrentScript = enterCurrentScript;
  (globalThis as unknown as { __zipLeaveCurrentScript: typeof leaveCurrentScript }).__zipLeaveCurrentScript = leaveCurrentScript;
  (globalThis as unknown as { __zipCurrentScriptOf: (doc: ConnDocument | null | undefined) => ConnNode | null }).__zipCurrentScriptOf = function (doc: ConnDocument | null | undefined) {
    if (doc === null || doc === undefined) return null;
    var value = CURRENT_SCRIPT_VALUES.get(doc);
    return value === undefined ? null : value;
  };
  (globalThis as unknown as { __zipPushCurrentScript: (node: ConnNode) => void }).__zipPushCurrentScript = function (node: ConnNode) {
    CURRENT_SCRIPT_STACK.push(enterCurrentScript(node));
  };
  (globalThis as unknown as { __zipPopCurrentScript: () => void }).__zipPopCurrentScript = function () {
    leaveCurrentScript(CURRENT_SCRIPT_STACK.pop());
  };

  var XHTML = 'http://www.w3.org/1999/xhtml';
  var SVG = 'http://www.w3.org/2000/svg';
  // External scripts that a DOM write added while the parser was running run
  // after it finishes, so the tree of the page exists when they execute.
  var DEFERRED_EXTERNAL: Array<() => void> = [];
  var PARSING = 0;
  (globalThis as unknown as { __zipBeginParse: () => void }).__zipBeginParse = function () {
    PARSING += 1;
  };
  (globalThis as unknown as { __zipIsParsing: () => boolean }).__zipIsParsing = function () {
    return PARSING > 0;
  };
  (globalThis as unknown as { __zipEndParse: () => void }).__zipEndParse = function () {
    if (PARSING > 0) {
      PARSING -= 1;
    }
    if (PARSING > 0) {
      return;
    }
    while (DEFERRED_EXTERNAL.length > 0) {
      var task = DEFERRED_EXTERNAL.shift()!;
      try {
        task();
      } catch (error) {
        report(error, null);
      }
    }
  };
  // The types of a classic script. A type the list does not name is a data
  // block, and a module waits for the module loader.
  var CLASSIC: Record<string, boolean> = {
    '': true,
    'text/javascript': true,
    'application/javascript': true,
    'application/ecmascript': true,
    'application/x-ecmascript': true,
    'application/x-javascript': true,
    'text/ecmascript': true,
    'text/javascript1.0': true,
    'text/javascript1.1': true,
    'text/javascript1.2': true,
    'text/javascript1.3': true,
    'text/javascript1.4': true,
    'text/javascript1.5': true,
    'text/jscript': true,
    'text/livescript': true,
    'text/x-ecmascript': true,
    'text/x-javascript': true
  };

  // The text of a script element is the text of its own text children. A
  // nested script element keeps its text for itself.
