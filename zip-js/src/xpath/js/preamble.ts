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
    FIRST_ORDERED_NODE_TYPE: 9,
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
    attributes?:
      | { length: number; item?: (index: number) => XNode | null; [index: number]: XNode }
      | null
      | undefined;
    getAttribute?: (name: string) => string | null;
  }

  interface XToken {
    t: string;
    v?: string | number | undefined;
  }

  interface XTest {
    k: string;
    name?: string | undefined;
  }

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

  interface XStep {
    axis: string;
    test: XTest;
    predicates: XAst[];
  }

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

  interface XKey {
    root: number;
    path: number[];
    rank: number;
  }

  function typeError(message: string): TypeError {
    return new TypeError(message);
  }

  // ---- the tree, read through the bindings -------------------------------

  function parentOf(node: XNode): XNode | null {
    if (node.nodeType === 2) {
      var owner = node.ownerElement;
      return owner === undefined ? null : owner;
    }
    var parent = node.parentNode;
    return parent === undefined ? null : parent;
  }

  function childrenOf(node: XNode): XNode[] {
    var out: XNode[] = [];
    if (node.nodeType === 2) {
      return out;
    }
    var child = node.firstChild;
    while (child !== null && child !== undefined) {
      out.push(child);
      child = child.nextSibling;
    }
    return out;
  }

  function attributesOf(node: XNode): XNode[] {
    var out: XNode[] = [];
    if (node.nodeType !== 1) {
      return out;
    }
    var list = node.attributes;
    if (!list) {
      return out;
    }
    for (var index = 0; index < list.length; index += 1) {
      var item = typeof list.item === 'function' ? list.item(index) : list[index];
      if (item !== null && item !== undefined) {
        out.push(item);
      }
    }
    return out;
  }

  function rootOf(node: XNode): XNode {
    var current: XNode = node;
    for (;;) {
      var parent = parentOf(current);
      if (parent === null) {
        return current;
      }
      current = parent;
    }
  }

  function documentOf(node: XNode): XNode {
    if (node.nodeType === 9) {
      return node;
    }
    return node.ownerDocument || node;
  }

  // ---- document order ----------------------------------------------------

  var orderState: XOrderState | null = null;

  function orderStateOf(): XOrderState {
    if (orderState === null) {
      orderState = {
        indexes: new Map<XNode, Map<XNode, number>>(),
        roots: new Map<XNode, number>(),
        nextRoot: 0,
      };
    }
    return orderState;
  }

  function indexInParent(state: XOrderState, node: XNode): number {
    var parent = parentOf(node);
    if (parent === null) {
      return 0;
    }
    var table = state.indexes.get(parent);
    if (table === undefined) {
      table = new Map<XNode, number>();
      var index = 0;
      var child = parent.firstChild;
      while (child !== null && child !== undefined) {
        table.set(child, index);
        index += 1;
        child = child.nextSibling;
      }
      state.indexes.set(parent, table);
    }
    var found = table.get(node);
    return found === undefined ? 0 : found;
  }

  function rootId(state: XOrderState, root: XNode): number {
    var id = state.roots.get(root);
    if (id === undefined) {
      id = state.nextRoot;
      state.nextRoot += 1;
      state.roots.set(root, id);
    }
    return id;
  }

  // An element comes before its attributes, and an attribute before the
  // children of its element: the path of an attribute is the path of its
  // element, so a shorter path sorts first, and the rank orders the attributes
  // of one element.
  function orderKey(node: XNode): XKey {
    var state = orderStateOf();
    var path: number[] = [];
    var rank = 0;
    var current: XNode = node;
    if (node.nodeType === 2) {
      rank = 1;
      var owner = node.ownerElement;
      if (owner !== null && owner !== undefined) {
        current = owner;
      }
    }
    while (current !== null) {
      var parent = parentOf(current);
      if (parent === null) {
        break;
      }
      path.push(indexInParent(state, current));
      current = parent;
    }
    path.reverse();
    return { root: rootId(state, current), path: path, rank: rank };
  }

  function compareKeys(a: XKey, b: XKey): number {
    if (a.root !== b.root) {
      return a.root - b.root;
    }
    var shared = Math.min(a.path.length, b.path.length);
    for (var index = 0; index < shared; index += 1) {
      if (a.path[index] !== b.path[index]) {
        return a.path[index]! - b.path[index]!;
      }
    }
    if (a.path.length !== b.path.length) {
      return a.path.length - b.path.length;
    }
    return a.rank - b.rank;
  }

  function nodeSet(items: XNode[]): XValue {
    var unique: XNode[] = [];
    var seen = new Set<XNode>();
    for (var index = 0; index < items.length; index += 1) {
      var node = items[index];
      if (node && !seen.has(node)) {
        seen.add(node);
        unique.push(node);
      }
    }
    var keys = new Map<XNode, XKey>();
    unique.forEach(function (item) {
      keys.set(item, orderKey(item));
    });
    unique.sort(function (left: XNode, right: XNode) {
      return compareKeys(keys.get(left)!, keys.get(right)!);
    });
    return { k: 'nodes', items: unique };
  }

  // ---- the lexer ---------------------------------------------------------

  function tokenize(source: string): XToken[] {
    var tokens: XToken[] = [];
    var index = 0;
    while (index < source.length) {
      var character = source[index]!;
      if (character === ' ' || character === '\t' || character === '\n' || character === '\r') {
        index += 1;
        continue;
      }
      if (character === '"' || character === "'") {
        var quote = character;
        var start = index + 1;
        index += 1;
        while (index < source.length && source[index] !== quote) {
          index += 1;
        }
        if (index >= source.length) {
          throw typeError('unterminated string');
        }
        tokens.push({ t: 'str', v: source.slice(start, index) });
        index += 1;
        continue;
      }
      if (
        character === '(' ||
        character === ')' ||
        character === '[' ||
        character === ']' ||
        character === '|' ||
        character === '@' ||
        character === ',' ||
        character === '=' ||
        character === '+' ||
        character === '-' ||
        character === '*'
      ) {
        tokens.push({ t: character });
        index += 1;
        continue;
      }
      if (character === '!') {
        if (source[index + 1] === '=') {
          tokens.push({ t: '!=' });
          index += 2;
          continue;
        }
        throw typeError('unexpected "!"');
      }
      if (character === '<' || character === '>') {
        if (source[index + 1] === '=') {
          tokens.push({ t: character + '=' });
          index += 2;
        } else {
          tokens.push({ t: character });
          index += 1;
        }
        continue;
      }
      if (character === '/') {
        if (source[index + 1] === '/') {
          tokens.push({ t: '//' });
          index += 2;
        } else {
          tokens.push({ t: '/' });
          index += 1;
        }
        continue;
      }
      if (character === ':') {
        if (source[index + 1] === ':') {
          tokens.push({ t: '::' });
          index += 2;
          continue;
        }
        throw typeError('unexpected ":"');
      }
      if (character === '.') {
        if (source[index + 1] === '.') {
          tokens.push({ t: '..' });
          index += 2;
        } else if (source[index + 1]! >= '0' && source[index + 1]! <= '9') {
          var numberStart = index;
          index += 1;
          while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
            index += 1;
          }
          tokens.push({ t: 'num', v: Number(source.slice(numberStart, index)) });
        } else {
          tokens.push({ t: '.' });
          index += 1;
        }
        continue;
      }
      if (character >= '0' && character <= '9') {
        var digits = index;
        while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
          index += 1;
        }
        if (source[index] === '.') {
          index += 1;
          while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
            index += 1;
          }
        }
        tokens.push({ t: 'num', v: Number(source.slice(digits, index)) });
        continue;
      }
      if (/[A-Za-z_]/.test(character)) {
        var nameStart = index;
        while (index < source.length && /[A-Za-z0-9_.\-]/.test(source[index]!)) {
          index += 1;
        }
        tokens.push({ t: 'name', v: source.slice(nameStart, index) });
        continue;
      }
      throw typeError('unexpected character "' + character + '"');
    }
    return tokens;
  }

  // ---- the parser --------------------------------------------------------

  function parse(source: string): XAst {
    var tokens = tokenize(source);
    var at = 0;

    function peek(): XToken | null {
      return at < tokens.length ? tokens[at]! : null;
    }

    function next(): XToken | null {
      var token = peek();
      at += 1;
      return token;
    }

    function expect(type: string): XToken {
      var token = next();
      if (token === null || token.t !== type) {
        throw typeError('expected ' + type);
      }
      return token;
    }

    function isName(value: string): boolean {
      var token = peek();
      return token !== null && token.t === 'name' && token.v === value;
    }

    function parseExpr(): XAst {
      return parseOr();
    }

    function parseOr(): XAst {
      var left: XAst = parseAnd();
      while (isName('or')) {
        next();
        left = { k: 'or', l: left, r: parseAnd() };
      }
      return left;
    }

    function parseAnd(): XAst {
      var left: XAst = parseEquality();
      while (isName('and')) {
        next();
        left = { k: 'and', l: left, r: parseEquality() };
      }
      return left;
    }

    function parseEquality(): XAst {
      var left: XAst = parseRelational();
      for (;;) {
        var token = peek();
        if (token === null || (token.t !== '=' && token.t !== '!=')) {
          return left;
        }
        next();
        left = { k: 'compare', op: token.t, l: left, r: parseRelational() };
      }
    }

    function parseRelational(): XAst {
      var left: XAst = parseUnion();
      for (;;) {
        var token = peek();
        if (token === null || ['<', '>', '<=', '>='].indexOf(token.t) < 0) {
          return left;
        }
        next();
        left = { k: 'compare', op: token.t, l: left, r: parseUnion() };
      }
    }

    function parseUnion(): XAst {
      var parts: XAst[] = [parsePath()];
      while (peek() !== null && peek()!.t === '|') {
        next();
        parts.push(parsePath());
      }
      return parts.length === 1 ? parts[0]! : { k: 'union', parts: parts };
    }

    function startsPrimary(): boolean {
      var token = peek();
      if (token === null) {
        return false;
      }
      if (token.t === '(' || token.t === 'str' || token.t === 'num') {
        return true;
      }
      return token.t === 'name' && tokens[at + 1] !== undefined && tokens[at + 1]!.t === '(';
    }

    function parsePath(): XAst {
      var base: XAst | null = null;
      var steps: XStep[] = [];
      var absolute = false;
      if (peek() !== null && (peek()!.t === '/' || peek()!.t === '//')) {
        var leading = next()!.t;
        absolute = true;
        if (leading === '//') {
          steps.push({
            axis: 'descendant-or-self',
            test: { k: 'type', name: 'node' },
            predicates: [],
          });
        }
        steps.push(parseStep());
      } else if (startsPrimary()) {
        base = parsePrimary();
        if (base.k !== 'filter') {
          return base;
        }
      } else {
        steps.push(parseStep());
      }
      for (;;) {
        var token = peek();
        if (token === null || (token.t !== '/' && token.t !== '//')) {
          break;
        }
        next();
        if (token.t === '//') {
          steps.push({
            axis: 'descendant-or-self',
            test: { k: 'type', name: 'node' },
            predicates: [],
          });
        }
        steps.push(parseStep());
      }
      if (
        base === null &&
        !absolute &&
        steps.length === 1 &&
        steps[0]!.axis === 'self' &&
        steps[0]!.predicates.length === 0
      ) {
        return { k: 'path', absolute: false, base: null, steps: steps };
      }
      return { k: 'path', absolute: absolute, base: base, steps: steps };
    }

    function parseStep(): XStep {
      var token = peek();
      if (token === null) {
        throw typeError('expected a step');
      }
      if (token.t === '.') {
        next();
        return { axis: 'self', test: { k: 'type', name: 'node' }, predicates: parsePredicates() };
      }
      if (token.t === '..') {
        next();
        return { axis: 'parent', test: { k: 'type', name: 'node' }, predicates: parsePredicates() };
      }
      var axis = 'child';
      if (token.t === '@') {
        next();
        axis = 'attribute';
      } else if (token.t === 'name' && tokens[at + 1] !== undefined && tokens[at + 1]!.t === '::') {
        axis = token.v as string;
        next();
        next();
      }
      var test = parseNodeTest();
      return { axis: axis, test: test, predicates: parsePredicates() };
    }

    function parseNodeTest(): XTest {
      var token = next();
      if (token === null) {
        throw typeError('expected a node test');
      }
      if (token.t === '*') {
        return { k: 'any' };
      }
      if (token.t === 'name') {
        if (peek() !== null && peek()!.t === '(') {
          next();
          expect(')');
          return { k: 'type', name: token.v as string };
        }
        return { k: 'name', name: token.v as string };
      }
      throw typeError('expected a node test');
    }

    function parsePredicates(): XAst[] {
      var predicates: XAst[] = [];
      while (peek() !== null && peek()!.t === '[') {
        next();
        predicates.push(parseExpr());
        expect(']');
      }
      return predicates;
    }

    function parsePrimary(): XAst {
      var token = next();
      if (token === null) {
        throw typeError('expected an expression');
      }
      if (token.t === '(') {
        var inner: XAst = parseExpr();
        expect(')');
        return { k: 'filter', expr: inner, predicates: parsePredicates() };
      }
      if (token.t === 'str') {
        return { k: 'string', v: token.v };
      }
      if (token.t === 'num') {
        return { k: 'number', v: token.v };
      }
      if (token.t === 'name') {
        expect('(');
        var args: XAst[] = [];
        if (peek() !== null && peek()!.t !== ')') {
          args.push(parseExpr());
          while (peek() !== null && peek()!.t === ',') {
            next();
            args.push(parseExpr());
          }
        }
        expect(')');
        return { k: 'call', name: token.v as string, args: args };
      }
      throw typeError('expected an expression');
    }

    var parsed = parseExpr();
    if (at !== tokens.length) {
      throw typeError('unexpected token after the expression');
    }
    return parsed;
  }

  // ---- evaluation --------------------------------------------------------

  function stringOf(node: XNode): string {
    if (node.nodeType === 2) {
      var attribute = node.value === undefined ? node.nodeValue : node.value;
      return attribute === null || attribute === undefined ? '' : String(attribute);
    }
    if (node.nodeType === 3 || node.nodeType === 4 || node.nodeType === 7 || node.nodeType === 8) {
      return node.nodeValue === null || node.nodeValue === undefined ? '' : String(node.nodeValue);
    }
    var out = '';
    var walk = function (parent: XNode): void {
      var child = parent.firstChild;
      while (child !== null && child !== undefined) {
        if (child.nodeType === 3 || child.nodeType === 4) {
          out += child.nodeValue === null ? '' : String(child.nodeValue);
        } else if (child.nodeType === 1) {
          walk(child);
        }
        child = child.nextSibling;
      }
    };
    walk(node);
    return out;
  }

  function truthOf(value: XValue): boolean {
    if (value.k === 'nodes') {
      return value.items!.length > 0;
    }
    if (value.k === 'string') {
      return (value.v as string).length > 0;
    }
    if (value.k === 'number') {
      return value.v !== 0 && !isNaN(value.v as number);
    }
    return value.v as boolean;
  }

  function stringOfValue(value: XValue): string {
    if (value.k === 'nodes') {
      return value.items!.length === 0 ? '' : stringOf(value.items![0]!);
    }
    if (value.k === 'number') {
      return String(value.v);
    }
    if (value.k === 'boolean') {
      return value.v ? 'true' : 'false';
    }
    return value.v as string;
  }

  function nodesOf(value: XValue): XNode[] {
    if (value.k !== 'nodes') {
      throw typeError('the expression is not a node-set');
    }
    return value.items!;
  }

  function testNode(node: XNode, test: XTest, axis: string): boolean {
    if (test.k === 'any') {
      return axis === 'attribute' ? node.nodeType === 2 : node.nodeType === 1;
    }
    if (test.k === 'name') {
      if (axis === 'attribute') {
        return node.nodeType === 2 && node.localName === test.name;
      }
      return node.nodeType === 1 && node.localName === test.name;
    }
    switch (test.name) {
      case 'text':
        return node.nodeType === 3;
      case 'comment':
        return node.nodeType === 8;
      case 'processing-instruction':
        return node.nodeType === 7;
      case 'node':
        return true;
      default:
        return false;
    }
  }

  function axisNodes(node: XNode, axis: string): XNode[] {
    var out: XNode[] = [];
    var index: number;
    switch (axis) {
      case 'self':
        out.push(node);
        break;
      case 'child':
        return childrenOf(node);
      case 'attribute':
        return attributesOf(node);
      case 'parent': {
        var parent = parentOf(node);
        if (parent !== null) {
          out.push(parent);
        }
        break;
      }
      case 'ancestor': {
        var current = parentOf(node);
        while (current !== null) {
          out.push(current);
          current = parentOf(current);
        }
        break;
      }
      case 'ancestor-or-self': {
        out.push(node);
        var walk = parentOf(node);
        while (walk !== null) {
          out.push(walk);
          walk = parentOf(walk);
        }
        break;
      }
      case 'descendant': {
        var gather = function (parent: XNode): void {
          var child = parent.firstChild;
          while (child !== null && child !== undefined) {
            out.push(child);
            gather(child);
            child = child.nextSibling;
          }
        };
        gather(node);
        break;
      }
      case 'descendant-or-self': {
        out.push(node);
        var descend = function (parent: XNode): void {
          var child = parent.firstChild;
          while (child !== null && child !== undefined) {
            out.push(child);
            descend(child);
            child = child.nextSibling;
          }
        };
        descend(node);
        break;
      }
      case 'following-sibling': {
        var sibling = node.nextSibling;
        while (sibling !== null && sibling !== undefined) {
          out.push(sibling);
          sibling = sibling.nextSibling;
        }
        break;
      }
      case 'preceding-sibling': {
        var previous = node.previousSibling;
        while (previous !== null && previous !== undefined) {
          out.push(previous);
          previous = previous.previousSibling;
        }
        break;
      }
      case 'following':
      case 'preceding': {
        var all: XNode[] = axisNodes(rootOf(node), 'descendant-or-self');
        var position = all.indexOf(node);
        if (position < 0) {
          return out;
        }
        var self = node;
        for (index = 0; index < all.length; index += 1) {
          var candidate = all[index]!;
          var inside = candidate === self;
          var walkUp: XNode | null = candidate;
          while (!inside && walkUp !== null) {
            walkUp = parentOf(walkUp);
            inside = walkUp === self;
          }
          if (inside) {
            continue;
          }
          if (axis === 'following' && index > position) {
            out.push(candidate);
          }
          if (axis === 'preceding' && index < position) {
            out.push(candidate);
          }
        }
        break;
      }
      default:
        break;
    }
    return out;
  }

  function applyPredicates(nodes: XNode[], predicates: XAst[], context: XContext): XNode[] {
    var current = nodes;
    for (var outer = 0; outer < predicates.length; outer += 1) {
      var kept: XNode[] = [];
      var size = current.length;
      for (var index = 0; index < current.length; index += 1) {
        var value = evaluate(predicates[outer]!, {
          node: current[index]!,
          position: index + 1,
          size: size,
          document: context.document,
        });
        if (value.k === 'number') {
          if (value.v === index + 1) {
            kept.push(current[index]!);
          }
        } else if (truthOf(value)) {
          kept.push(current[index]!);
        }
      }
      current = kept;
    }
    return current;
  }

  function idNodes(document: XNode | null | undefined, argument: unknown): XValue {
    if (document === null || document === undefined) {
      return nodeSet([]);
    }
    var wanted = String(argument).split(/\s+/);
    var set = new Set<string>();
    wanted.forEach(function (token: string) {
      if (token.length > 0) {
        set.add(token);
      }
    });
    if (set.size === 0) {
      return nodeSet([]);
    }
    var found: XNode[] = [];
    var walk = function (node: XNode): void {
      if (node.nodeType === 1) {
        var id = node.getAttribute ? node.getAttribute('id') : null;
        if (id !== null && set.has(id)) {
          found.push(node);
        }
      }
      var child = node.firstChild;
      while (child !== null && child !== undefined) {
        walk(child);
        child = child.nextSibling;
      }
    };
    walk(document);
    return nodeSet(found);
  }

  function numbersOf(value: XValue): number {
    if (value.k === 'number') {
      return value.v as number;
    }
    if (value.k === 'boolean') {
      return value.v ? 1 : 0;
    }
    return Number(stringOfValue(value));
  }

  function compareValues(op: string, left: XValue, right: XValue): XValue {
    if (op === '=' || op === '!=') {
      var equal: boolean;
      if (left.k === 'nodes' && right.k === 'nodes') {
        equal = false;
        for (var outer = 0; outer < left.items!.length && !equal; outer += 1) {
          for (var inner = 0; inner < right.items!.length; inner += 1) {
            if (stringOf(left.items![outer]!) === stringOf(right.items![inner]!)) {
              equal = true;
              break;
            }
          }
        }
      } else if (left.k === 'nodes' || right.k === 'nodes') {
        var nodes: XValue = left.k === 'nodes' ? left : right;
        var other: XValue = left.k === 'nodes' ? right : left;
        var wanted = stringOfValue(other);
        equal = false;
        for (var index = 0; index < nodes.items!.length; index += 1) {
          if (stringOf(nodes.items![index]!) === wanted) {
            equal = true;
            break;
          }
        }
      } else if (left.k === 'boolean' || right.k === 'boolean') {
        equal = truthOf(left) === truthOf(right);
      } else if (left.k === 'number' || right.k === 'number') {
        equal = numbersOf(left) === numbersOf(right);
      } else {
        equal = stringOfValue(left) === stringOfValue(right);
      }
      return { k: 'boolean', v: op === '=' ? equal : !equal };
    }
    var a = numbersOf(left);
    var b = numbersOf(right);
    switch (op) {
      case '<':
        return { k: 'boolean', v: a < b };
      case '>':
        return { k: 'boolean', v: a > b };
      case '<=':
        return { k: 'boolean', v: a <= b };
      default:
        return { k: 'boolean', v: a >= b };
    }
  }

  function callFunction(ast: XAst, context: XContext): XValue {
    var name = ast.name!;
    var args = ast.args!;
    var argument = function (index: number): XValue {
      return evaluate(args[index]!, context);
    };
    switch (name) {
      case 'last':
        return { k: 'number', v: context.size };
      case 'position':
        return { k: 'number', v: context.position };
      case 'count':
        return { k: 'number', v: nodesOf(argument(0)).length };
      case 'number':
        return {
          k: 'number',
          v: args.length === 0 ? Number(stringOf(context.node)) : numbersOf(argument(0)),
        };
      case 'sum': {
        var total = 0;
        nodesOf(argument(0)).forEach(function (node: XNode) {
          total += Number(stringOf(node));
        });
        return { k: 'number', v: total };
      }
      case 'string':
        return {
          k: 'string',
          v: args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0)),
        };
      case 'concat': {
        var text = '';
        args.forEach(function (_: XAst, index: number) {
          text += stringOfValue(argument(index));
        });
        return { k: 'string', v: text };
      }
      case 'starts-with':
        return {
          k: 'boolean',
          v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) === 0,
        };
      case 'contains':
        return {
          k: 'boolean',
          v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) >= 0,
        };
      case 'substring-before': {
        var before = stringOfValue(argument(0));
        var mark = before.indexOf(stringOfValue(argument(1)));
        return { k: 'string', v: mark < 0 ? '' : before.slice(0, mark) };
      }
      case 'substring-after': {
        var after = stringOfValue(argument(0));
        var start = after.indexOf(stringOfValue(argument(1)));
        return {
          k: 'string',
          v: start < 0 ? '' : after.slice(start + stringOfValue(argument(1)).length),
        };
      }
      case 'normalize-space': {
        var source = args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0));
        return { k: 'string', v: source.replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ') };
      }
      case 'not':
        return { k: 'boolean', v: !truthOf(argument(0)) };
      case 'true':
        return { k: 'boolean', v: true };
      case 'false':
        return { k: 'boolean', v: false };
      case 'boolean':
        return { k: 'boolean', v: truthOf(argument(0)) };
      case 'id':
        return idNodes(context.document, stringOfValue(argument(0)));
      case 'name':
      case 'local-name': {
        var nodes: XNode[] = args.length === 0 ? [context.node] : nodesOf(argument(0));
        if (nodes.length === 0) {
          return { k: 'string', v: '' };
        }
        var node = nodes[0]!;
        if (name === 'name') {
          return { k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName) };
        }
        if (node.nodeType === 1) {
          return { k: 'string', v: node.localName === null ? '' : String(node.localName) };
        }
        return { k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName) };
      }
      default:
        throw typeError('unsupported function ' + name);
    }
  }

  function applyStep(nodes: XNode[], step: XStep, context: XContext): XNode[] {
    var collected: XNode[] = [];
    for (var index = 0; index < nodes.length; index += 1) {
      var candidates = axisNodes(nodes[index]!, step.axis);
      var matched: XNode[] = [];
      for (var inner = 0; inner < candidates.length; inner += 1) {
        if (testNode(candidates[inner]!, step.test, step.axis)) {
          matched.push(candidates[inner]!);
        }
      }
      if (step.predicates.length > 0) {
        matched = applyPredicates(matched, step.predicates, context);
      }
      for (var kept = 0; kept < matched.length; kept += 1) {
        collected.push(matched[kept]!);
      }
    }
    return nodeSet(collected).items!;
  }

  function evaluate(ast: XAst, context: XContext): XValue {
    switch (ast.k) {
      case 'union': {
        var gathered: XNode[] = [];
        ast.parts!.forEach(function (part: XAst) {
          gathered = gathered.concat(nodesOf(evaluate(part, context)));
        });
        return nodeSet(gathered);
      }
      case 'path': {
        var current: XNode[];
        if (ast.absolute) {
          var root: XNode | null | undefined = context.document;
          if (root === null || root === undefined) {
            root = rootOf(context.node);
          }
          current = [root];
        } else if (ast.base !== null && ast.base !== undefined) {
          current = nodesOf(evaluate(ast.base, context));
        } else {
          current = [context.node];
        }
        for (var index = 0; index < ast.steps!.length; index += 1) {
          current = applyStep(current, ast.steps![index]!, context);
        }
        return { k: 'nodes', items: current };
      }
      case 'filter': {
        var nodes = nodesOf(evaluate(ast.expr!, context));
        return nodeSet(applyPredicates(nodes, ast.predicates!, context));
      }
      case 'call':
        return callFunction(ast, context);
      case 'string':
        return { k: 'string', v: ast.v as string };
      case 'number':
        return { k: 'number', v: ast.v as number };
      case 'or':
        return {
          k: 'boolean',
          v: truthOf(evaluate(ast.l!, context)) || truthOf(evaluate(ast.r!, context)),
        };
      case 'and':
        return {
          k: 'boolean',
          v: truthOf(evaluate(ast.l!, context)) && truthOf(evaluate(ast.r!, context)),
        };
      case 'compare':
        return compareValues(ast.op!, evaluate(ast.l!, context), evaluate(ast.r!, context));
      default:
        throw typeError('unsupported expression');
    }
  }

  // ---- XPathResult -------------------------------------------------------

  interface XPathResultInstance {
    __type: number;
    __value: XValue;
    __cursor: number;
  }

  function XPathResult(this: XPathResultInstance, resultType: number, value: XValue): void {
    this.__type = resultType;
    this.__value = value;
    this.__cursor = 0;
  }

  function define(proto: object, name: string, read: (this: XPathResultInstance) => unknown): void {
    Object.defineProperty(proto, name, { get: read, configurable: true });
  }

  define(XPathResult.prototype, 'resultType', function (this: XPathResultInstance) {
    return this.__type;
  });
  define(XPathResult.prototype, 'numberValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'number') {
      return this.__value.v;
    }
    throw typeError('the result is not a number');
  });
  define(XPathResult.prototype, 'stringValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'string') {
      return this.__value.v;
    }
    throw typeError('the result is not a string');
  });
  define(XPathResult.prototype, 'booleanValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'boolean') {
      return this.__value.v;
    }
    throw typeError('the result is not a boolean');
  });
  define(XPathResult.prototype, 'singleNodeValue', function (this: XPathResultInstance) {
    if (
      this.__type !== TYPES.ANY_UNORDERED_NODE_TYPE &&
      this.__type !== TYPES.FIRST_ORDERED_NODE_TYPE
    ) {
      throw typeError('the result is not a single node');
    }
    var items = this.__value.items!;
    return items.length === 0 ? null : items[0];
  });
  define(XPathResult.prototype, 'snapshotLength', function (this: XPathResultInstance) {
    if (
      this.__type !== TYPES.UNORDERED_NODE_SNAPSHOT_TYPE &&
      this.__type !== TYPES.ORDERED_NODE_SNAPSHOT_TYPE
    ) {
      throw typeError('the result is not a snapshot');
    }
    return this.__value.items!.length;
  });
  Object.defineProperty(XPathResult.prototype, 'snapshotItem', {
    value: function (this: XPathResultInstance, index: number) {
      if (
        this.__type !== TYPES.UNORDERED_NODE_SNAPSHOT_TYPE &&
        this.__type !== TYPES.ORDERED_NODE_SNAPSHOT_TYPE
      ) {
        throw typeError('the result is not a snapshot');
      }
      return this.__value.items![index] === undefined ? null : this.__value.items![index];
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(XPathResult.prototype, 'iterateNext', {
    value: function (this: XPathResultInstance) {
      if (
        this.__type !== TYPES.UNORDERED_NODE_ITERATOR_TYPE &&
        this.__type !== TYPES.ORDERED_NODE_ITERATOR_TYPE
      ) {
        throw typeError('the result is not an iterator');
      }
      if (this.__cursor >= this.__value.items!.length) {
        return null;
      }
      var node = this.__value.items![this.__cursor];
      this.__cursor += 1;
      return node;
    },
    writable: true,
    configurable: true,
  });

  Object.keys(TYPES).forEach(function (name: string) {
    Object.defineProperty(XPathResult, name, {
      value: (TYPES as unknown as Record<string, number>)[name],
      enumerable: true,
    });
    Object.defineProperty(XPathResult.prototype, name, {
      value: (TYPES as unknown as Record<string, number>)[name],
      enumerable: true,
    });
  });
  Object.defineProperty(XPathResult.prototype, 'constructor', {
    value: XPathResult,
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as { XPathResult: unknown }).XPathResult = XPathResult;

  function convert(value: XValue, type: number): XValue {
    if (type === TYPES.ANY_TYPE) {
      if (value.k === 'nodes') {
        return { k: 'nodes', type: TYPES.UNORDERED_NODE_ITERATOR_TYPE, items: value.items };
      }
      return value;
    }
    if (type === TYPES.NUMBER_TYPE) {
      return { k: 'number', v: numbersOf(value) };
    }
    if (type === TYPES.STRING_TYPE) {
      return { k: 'string', v: stringOfValue(value) };
    }
    if (type === TYPES.BOOLEAN_TYPE) {
      return { k: 'boolean', v: truthOf(value) };
    }
    var items = nodesOf(value);
    if (type === TYPES.UNORDERED_NODE_SNAPSHOT_TYPE) {
      return { k: 'nodes', items: items.slice() };
    }
    return { k: 'nodes', items: items };
  }

  function evaluateDocument(
    expression: unknown,
    contextNode: unknown,
    resolver: unknown,
    type: unknown,
    result: unknown,
  ): XPathResultInstance {
    if (contextNode === null || contextNode === undefined) {
      throw typeError('contextNode is required');
    }
    var requested = type === null || type === undefined ? TYPES.ANY_TYPE : Number(type);
    var document = documentOf(contextNode as XNode);
    var parsed = parse(String(expression));
    // The order of the trees is worked out again for each call, because the
    // page may have moved a node since the last one.
    orderState = null;
    var value = evaluate(parsed, {
      node: contextNode as XNode,
      position: 1,
      size: 1,
      document: document,
    });
    var converted = convert(value, requested);
    var reported =
      requested === TYPES.ANY_TYPE && converted.type !== undefined ? converted.type : requested;
    var outcome: XPathResultInstance =
      result instanceof XPathResult
        ? (result as XPathResultInstance)
        : new (XPathResult as unknown as new (
            resultType: number,
            value: XValue,
          ) => XPathResultInstance)(reported, converted);
    outcome.__type = reported;
    outcome.__value = converted;
    outcome.__cursor = 0;
    return outcome;
  }

  globalThis.__zipXPathEvaluate = evaluateDocument;
  globalThis.__zipXPathResult = XPathResult as unknown as (...args: unknown[]) => unknown;
  (globalThis as unknown as { __zipXPathTypes: unknown }).__zipXPathTypes = TYPES;
})();
