// Canonical serialization of a CSS `calc()` expression.
//
// The written value keeps its `calc()` wrapper. Pure numeric terms fold, a
// percentage term moves before a length term in a sum, and a literal factor
// moves before a function factor in a product. Explicit parentheses stay, as
// in the computed style of a flex or flex-basis value.

import { fmtNum } from './normalize-length';

type MathToken =
  | { type: 'number'; number: number; unit: string }
  | { type: 'word'; word: string }
  | { type: 'op'; op: string };

type MathNode =
  | { kind: 'num'; value: number; unit: string }
  | { kind: 'call'; name: string; args: MathNode[] }
  | { kind: 'neg'; operand: MathNode }
  | { kind: 'group'; node: MathNode }
  | { kind: 'op'; op: string; left: MathNode; right: MathNode };

function tokenize(source: string): MathToken[] | null {
  var tokens: MathToken[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if ('()+-*/, '.indexOf(ch) !== -1 && ch !== ' ') {
      tokens.push({ type: 'op', op: ch });
      index++;
      continue;
    }
    var numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (numberMatch !== null) {
      index += numberMatch[0].length;
      var unitMatch = /^[a-z%]*/i.exec(source.slice(index));
      var unit = unitMatch === null ? '' : unitMatch[0].toLowerCase();
      index += unit.length;
      tokens.push({ type: 'number', number: Number(numberMatch[0]), unit: unit });
      continue;
    }
    var wordMatch = /^[a-z][a-z0-9-]*/i.exec(source.slice(index));
    if (wordMatch !== null) {
      tokens.push({ type: 'word', word: wordMatch[0].toLowerCase() });
      index += wordMatch[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseNode(tokens: MathToken[]): MathNode | null {
  var position = 0;
  function peek(): MathToken | undefined {
    return tokens[position];
  }
  function isOp(token: MathToken | undefined, op: string): boolean {
    return token !== undefined && token.type === 'op' && token.op === op;
  }
  function sum(): MathNode | null {
    var left = product();
    if (left === null) return null;
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = product();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function product(): MathNode | null {
    var left = unary();
    if (left === null) return null;
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = unary();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function unary(): MathNode | null {
    var token = peek();
    if (isOp(token, '-') || isOp(token, '+')) {
      position++;
      var operand = unary();
      if (operand === null) return null;
      return token !== undefined && (token as { op: string }).op === '-'
        ? { kind: 'neg', operand: operand }
        : operand;
    }
    return primary();
  }
  function primary(): MathNode | null {
    var token = peek();
    if (token === undefined) return null;
    if (token.type === 'number') {
      position++;
      return { kind: 'num', value: token.number, unit: token.unit };
    }
    if (token.type === 'word') {
      position++;
      if (!isOp(peek(), '(')) return null;
      position++;
      var args: MathNode[] = [];
      if (!isOp(peek(), ')')) {
        for (;;) {
          var arg = sum();
          if (arg === null) return null;
          args.push(arg);
          if (isOp(peek(), ',')) {
            position++;
            continue;
          }
          break;
        }
      }
      if (!isOp(peek(), ')')) return null;
      position++;
      return { kind: 'call', name: token.word, args: args };
    }
    if (isOp(token, '(')) {
      position++;
      var inner = sum();
      if (inner === null || !isOp(peek(), ')')) return null;
      position++;
      return { kind: 'group', node: inner };
    }
    return null;
  }
  var node = sum();
  if (node === null || position !== tokens.length) return null;
  return node;
}

function unitCategory(node: MathNode): string {
  if (node.kind === 'num') {
    if (node.unit === '%') return 'percentage';
    if (node.unit !== '') return 'length';
    return 'number';
  }
  if (node.kind === 'neg') return unitCategory(node.operand);
  if (node.kind === 'group') return unitCategory(node.node);
  return 'other';
}

function canonical(node: MathNode): string | null {
  if (node.kind === 'num') {
    if (!isFinite(node.value)) return null;
    return fmtNum(node.value) + node.unit;
  }
  if (node.kind === 'neg') {
    var operand = canonical(node.operand);
    return operand === null ? null : '-' + operand;
  }
  if (node.kind === 'group') {
    var groupInner = canonical(node.node);
    return groupInner === null ? null : '(' + groupInner + ')';
  }
  if (node.kind === 'call') {
    var parts: string[] = [];
    for (var argIndex = 0; argIndex < node.args.length; argIndex++) {
      var part = canonical(node.args[argIndex]!);
      if (part === null) return null;
      parts.push(part);
    }
    return node.name + '(' + parts.join(', ') + ')';
  }
  if (node.op === '/') {
    var leftDiv = canonical(node.left);
    var rightDiv = canonical(node.right);
    if (leftDiv === null || rightDiv === null) return null;
    return leftDiv + ' / ' + rightDiv;
  }
  if (node.op === '*') {
    var factors: MathNode[] = [];
    var collect = function (current: MathNode): void {
      if (current.kind === 'op' && current.op === '*') {
        collect(current.left);
        collect(current.right);
      } else {
        factors.push(current);
      }
    };
    collect(node);
    var ordered = factors.map(function (factor) {
      return { node: factor, text: canonical(factor), category: unitCategory(factor) };
    });
    for (var check = 0; check < ordered.length; check++) {
      if (ordered[check]!.text === null) return null;
    }
    var literals = ordered.filter(function (entry) {
      return entry.node.kind === 'num';
    });
    var others = ordered.filter(function (entry) {
      return entry.node.kind !== 'num';
    });
    return literals
      .concat(others)
      .map(function (entry) {
        return entry.text!;
      })
      .join(' * ');
  }
  // A sum: flatten the chain, fold numeric terms of one unit, and put a
  // percentage term before a length term.
  var terms: Array<{ sign: number; node: MathNode }> = [];
  var flatten = function (current: MathNode, sign: number): void {
    if (current.kind === 'op' && (current.op === '+' || current.op === '-')) {
      flatten(current.left, sign);
      flatten(current.right, current.op === '-' ? -sign : sign);
    } else {
      terms.push({ sign: sign, node: current });
    }
  };
  flatten(node, 1);
  var rendered = terms.map(function (term) {
    return { sign: term.sign, node: term.node, text: canonical(term.node) };
  });
  for (var index = 0; index < rendered.length; index++) {
    if (rendered[index]!.text === null) return null;
  }
  var allNumeric = rendered.every(function (term) {
    return term.node.kind === 'num';
  });
  if (allNumeric) {
    var commonUnit = (rendered[0]!.node as { unit: string }).unit;
    var sameUnit = rendered.every(function (term) {
      return (term.node as { unit: string }).unit === commonUnit;
    });
    if (sameUnit) {
      var total = 0;
      for (var numericIndex = 0; numericIndex < rendered.length; numericIndex++) {
        var numericNode = rendered[numericIndex]!.node as { value: number };
        total += rendered[numericIndex]!.sign * numericNode.value;
      }
      return fmtNum(total) + commonUnit;
    }
  }
  var hasPercentage = rendered.some(function (term) {
    return unitCategory(term.node) === 'percentage';
  });
  var hasLength = rendered.some(function (term) {
    return unitCategory(term.node) === 'length';
  });
  if (hasPercentage && hasLength) {
    var percentages = rendered.filter(function (term) {
      return unitCategory(term.node) === 'percentage';
    });
    var rest = rendered.filter(function (term) {
      return unitCategory(term.node) !== 'percentage';
    });
    rendered = percentages.concat(rest);
  }
  var result = '';
  for (var outIndex = 0; outIndex < rendered.length; outIndex++) {
    var entry = rendered[outIndex]!;
    var negative = entry.sign < 0;
    if (outIndex === 0) {
      result = (negative ? '-' : '') + entry.text!;
    } else {
      result += (negative ? ' - ' : ' + ') + entry.text!;
    }
  }
  return result;
}

/** Returns the canonical serialization of one `calc()` value, or null. */
export function canonicalMathFunction(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 5) !== 'calc(' || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var tokens = tokenize(trimmed.slice(5, -1));
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var inner = canonical(node);
  return inner === null ? null : 'calc(' + inner + ')';
}
