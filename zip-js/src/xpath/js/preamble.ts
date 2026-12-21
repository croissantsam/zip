// XPath 1.0 over the DOM bindings, and the `XPathResult` object.
//
// The surface is the one `document.evaluate` needs: location paths with the
// child, attribute, self, parent, ancestor, descendant, following, preceding
// and sibling axes, name and node-type tests, positional predicates, unions,
// the `=` comparison of node-sets, and the core functions. Namespaces resolve
// to no prefixed name yet: a test compares the local name.
//
// A node-set is kept in document order after every step, because a predicate
// reads `position()` and `last()`. Nodes of different trees have no order in
// XPath, so the trees take the order in which the walk met them.

(function () {
  'use strict';

  if ((globalThis as unknown as { __zipXPathInstalled: boolean }).__zipXPathInstalled === true) {
    return;
  }
  (globalThis as unknown as { __zipXPathInstalled: boolean }).__zipXPathInstalled = true;

  var TYPES = {
    ANY_TYPE: 0,
    NUMBER_TYPE: 1,
    STRING_TYPE: 2,
    BOOLEAN_TYPE: 3,
    UNORDERED_NODE_ITERATOR_TYPE: 4,
    ORDERED_NODE_ITERATOR_TYPE: 5,
    UNORDERED_NODE_SNAPSHOT_TYPE: 6,
    ORDERED_NODE_SNAPSHOT_TYPE: 7,
    ANY_UNORDERED_NODE_TYPE: 8,
    FIRST_ORDERED_NODE_TYPE: 9
  };

  interface XNode {
    nodeType: number;
    nodeName?: string | undefined;
    localName?: string | null | undefined;
    namespaceURI?: string | null | undefined;
    nodeValue?: string | null | undefined;
    value?: unknown;
    ownerElement?: XNode | null | undefined;
    ownerDocument?: XNode | null | undefined;
    parentNode?: XNode | null | undefined;
    firstChild?: XNode | null | undefined;
    nextSibling?: XNode | null | undefined;
    previousSibling?: XNode | null | undefined;
    attributes?: { length: number; item?: (index: number) => XNode | null; [index: number]: XNode } | null | undefined;
    getAttribute?: (name: string) => string | null;
  }

  interface XToken { t: string; v?: string | number | undefined; }

  interface XTest { k: string; name?: string | undefined; }

  interface XAst {
    k: string;
    l?: XAst | undefined;
    r?: XAst | undefined;
    op?: string | undefined;
    parts?: XAst[] | undefined;
    steps?: XStep[] | undefined;
    test?: XTest | undefined;
    predicates?: XAst[] | undefined;
    expr?: XAst | undefined;
    absolute?: boolean | undefined;
    base?: XAst | null | undefined;
    name?: string | undefined;
    args?: XAst[] | undefined;
    v?: string | number | undefined;
    axis?: string | undefined;
  }

  interface XStep { axis: string; test: XTest; predicates: XAst[]; }

  interface XValue {
    k: string;
    v?: number | string | boolean | undefined;
    items?: XNode[] | undefined;
    type?: number | undefined;
  }

  interface XContext {
    node: XNode;
    position: number;
    size: number;
    document: XNode | null | undefined;
  }

  interface XOrderState {
    indexes: Map<XNode, Map<XNode, number>>;
    roots: Map<XNode, number>;
    nextRoot: number;
  }

  interface XKey { root: number; path: number[]; rank: number; }

  function typeError(message: string): TypeError {
    return new TypeError(message);
  }

